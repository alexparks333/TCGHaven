'use client'

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { pinDrawSize, type BadgeDef } from '@/lib/badges'
import { BadgePin } from './BadgePin'
import { buildPinObject, buildStandIn, disposeObject, svgToCanvas } from './pin3d'
import { GALLERY_SPACING_X, type GalleryLayout } from './galleryLayout'

// The profile's Pin Display as a small museum gallery (2026-11-30) — a real 3D room drawn with three.js:
// a deep green gallery wall with the collection's name in gilt, a dark polished wood floor, and one
// marble plinth per spot, each with its own spotlight (a soft beam, a pool of light on the plinth and a
// wash on the wall), a brass plaque engraved with the pin's name and when it was earned, and the pin
// itself — the same real 3D pin as the inspect view (pin3d.ts) — floating over it, turning slowly.
// Rows stand on stepped platforms, back rows higher, so every pin is seen. The owner's empty spots
// glow with a gold ring ("Add a pin"); a free display's Premium spots stand dimmed behind a velvet rope.
//
// One WebGL canvas for the whole gallery (phones allow only a few). Clicks, hover and keyboard focus go
// through invisible buttons laid over each spot (so it's accessible and works like the rest of the
// page). It draws only while on screen, pauses under the picker / inspect view, and holds still for
// "reduce motion". BadgeShowcase.tsx lays it out (columns, rows, height) and keeps the flat tiles as
// the fallback when WebGL isn't available.

export type GallerySpot =
  | { kind: 'pin'; key: string; def: BadgeDef; tier: number; earnedAt?: number; label: string; onClick: () => void }
  | { kind: 'empty'; key: string; label: string; onClick?: () => void }
  | { kind: 'locked'; key: string; label: string; onClick?: () => void }

// ── Scene measurements (1 unit ≈ one pin across) ───────────────────────────────────────────────────
const SPACING_X = GALLERY_SPACING_X
const ROW_DEPTH = 2.05   // each row further back…
const STEP_H = 1.2      // …and this much higher, so the back row clears the front row's pins
const PLINTH_H = 1.06
const PIN_GAP = 0.16     // between the plinth top and the pin's lowest point
const WALL_COLOR = 0x1f3a33

interface SpotRig {
  spot: GallerySpot
  x: number; y: number; z: number
  pinHolder: THREE.Group
  pin: THREE.Object3D | null
  pinH: number
  appear: number            // 0 → 1 as the pin arrives
  hover: number             // eased 0 → 1
  hovered: boolean
  phase: number             // stagger, so the pins don't move in step
  angle: number             // the pin's turn
  sway: number              // its own clock for the sway (paused while hovered)
  shadow: THREE.Mesh | null // the pin's shadow on the plinth top
  glow: THREE.Material[]    // light materials that brighten on hover
  ring: THREE.Mesh | null   // an empty spot's gold ring
  plus: THREE.Mesh | null   // …and its floating +
}

export default function PinGallery({ spots, ownerTitle, layout, paused, onFail }: {
  spots: GallerySpot[]
  /** "Alex's Pin Collection" — set in gilt on the wall */
  ownerTitle: string
  layout: GalleryLayout
  /** The picker or inspect view is open on top: stop drawing */
  paused?: boolean
  /** WebGL isn't available — BadgeShowcase shows the flat tiles instead */
  onFail: () => void
}) {
  const mountRef = useRef<HTMLDivElement>(null)
  const artRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<Stage | null>(null)
  const [rects, setRects] = useState<Array<{ left: number; top: number; width: number; height: number }>>([])
  const [focused, setFocused] = useState<number | null>(null)

  const spotsKey = spots.map((s) => `${s.kind}:${s.kind === 'pin' ? `${s.def.id}/${s.tier}` : ''}:${s.label}`).join('|')
  const spotsRef = useRef(spots)
  spotsRef.current = spots

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return
    let stage: Stage
    try {
      stage = createStage(mount, spotsRef.current, ownerTitle, layout, artRef.current, setRects)
    } catch (e) {
      console.error('Pin gallery: no WebGL', e)
      onFail()
      return
    }
    stageRef.current = stage
    return () => { stage.dispose(); stageRef.current = null }
    // Rebuilt when the spots, title or layout change; click handlers are read live from spotsRef
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotsKey, ownerTitle, layout.cols, layout.rows, layout.height])

  useEffect(() => { stageRef.current?.setPaused(!!paused) }, [paused])

  return (
    <div className="relative w-full select-none" style={{ height: layout.height }}>
      <div ref={mountRef} className="absolute inset-0" />
      {/* the 2D art of each pin, for pins with no picture or model (their 3D stand-in's face) */}
      <div ref={artRef} className="absolute -left-[9999px] top-0" aria-hidden>
        {spots.map((s, i) => s.kind === 'pin' ? <div key={s.key} data-spot={i}><BadgePin art={s.def.art} size={100} /></div> : null)}
      </div>
      {/* one invisible button over each spot: click, hover and keyboard focus */}
      {rects.map((r, i) => {
        const s = spots[i]
        if (!s || !s.onClick) return null
        return (
          <button
            key={s.key}
            type="button"
            aria-label={s.label}
            title={s.label}
            onClick={() => spotsRef.current[i]?.onClick?.()}
            onPointerEnter={(e) => { if (e.pointerType === 'mouse') stageRef.current?.hover(i, true) }}
            onPointerLeave={() => stageRef.current?.hover(i, false)}
            onFocus={() => { setFocused(i); stageRef.current?.hover(i, true) }}
            onBlur={() => { setFocused(null); stageRef.current?.hover(i, false) }}
            className="absolute rounded-xl outline-none cursor-pointer"
            style={{
              left: r.left, top: r.top, width: r.width, height: r.height,
              boxShadow: focused === i ? '0 0 0 2px rgba(201,154,60,0.9)' : undefined,
            }}
          />
        )
      })}
    </div>
  )
}

// ── The three.js stage ──────────────────────────────────────────────────────────────────────────────

interface Stage {
  hover: (i: number, on: boolean) => void
  setPaused: (p: boolean) => void
  dispose: () => void
}

const COARSE = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches
const REDUCED = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function createStage(
  mount: HTMLDivElement,
  spots: GallerySpot[],
  ownerTitle: string,
  layout: GalleryLayout,
  artHost: HTMLDivElement | null,
  onRects: (r: Array<{ left: number; top: number; width: number; height: number }>) => void,
): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, COARSE ? 1.5 : 2))
  renderer.setSize(mount.clientWidth, mount.clientHeight)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.setClearColor(WALL_COLOR)
  renderer.domElement.style.display = 'block'
  mount.appendChild(renderer.domElement)
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy())

  const scene = new THREE.Scene()
  scene.fog = new THREE.Fog(0x0d1a16, 20, 48)
  const pmrem = new THREE.PMREMGenerator(renderer)
  // A small studio reflection for the brass and the pins' metal (the pins' own look comes from the lights)
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04, 0.1, 100, { size: 256 }).texture
  scene.environment = envTex
  scene.environmentIntensity = 0.3

  const disposables: Array<{ dispose: () => void }> = [envTex, pmrem]
  const track = <T extends { dispose: () => void }>(x: T) => { disposables.push(x); return x }

  // ── Lights: warm gallery light from the front and above, a cool rim behind for the pins' edges ──
  scene.add(new THREE.HemisphereLight(0xfff0d8, 0x24180e, 0.55))
  const key = new THREE.DirectionalLight(0xffe6c0, 2.4)
  key.position.set(-3, 7, 6)
  const rim = new THREE.DirectionalLight(0xa9c4ff, 1.3)
  rim.position.set(3, 3, -5)
  const fill = new THREE.DirectionalLight(0xc9d6ff, 0.3)
  fill.position.set(4, 1, 4)
  scene.add(key, rim, fill)

  // ── Layout ─────────────────────────────────────────────────────────────────────────────────────
  const { cols, rows } = layout
  const backZ = -(rows - 1) * ROW_DEPTH
  const wallZ = backZ - 1.55
  const roomW = Math.max(cols, 2.2) * SPACING_X + 5
  const rigs: SpotRig[] = spots.map((spot, i) => {
    const row = Math.floor(i / cols)               // 0 = the back row
    const inRow = Math.min(cols, spots.length - row * cols)
    const col = i - row * cols
    const depth = rows - 1 - row                   // 0 = the front row
    return {
      spot,
      x: (col - (inRow - 1) / 2) * SPACING_X,
      y: depth * STEP_H,
      z: -depth * ROW_DEPTH,
      pinHolder: new THREE.Group(),
      pin: null, pinH: 0.8, appear: 0, hover: 0, hovered: false,
      phase: i * 1.37, angle: 0, sway: 0,
      shadow: null, glow: [], ring: null, plus: null,
    }
  })

  // ── Shared textures ─────────────────────────────────────────────────────────────────────────────
  const glowTex = track(radialTexture([[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,0.45)'], [1, 'rgba(255,255,255,0)']]))
  const shadowTex = track(radialTexture([[0, 'rgba(0,0,0,0.85)'], [0.5, 'rgba(0,0,0,0.35)'], [1, 'rgba(0,0,0,0)']]))
  const marbleTex = track(marbleTexture())
  marbleTex.anisotropy = aniso

  // ── The room ───────────────────────────────────────────────────────────────────────────────────
  // Floor: dark polished walnut planks running toward you
  const floorTex = track(woodTexture())
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping
  floorTex.repeat.set(roomW / 3.2, 30 / 3.2)
  floorTex.anisotropy = aniso
  const floorMat = track(new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.62, metalness: 0, envMapIntensity: 0.2 }))
  const floor = new THREE.Mesh(track(new THREE.PlaneGeometry(roomW + 10, 30)), floorMat)
  floor.rotation.x = -Math.PI / 2
  floor.position.set(0, 0, wallZ + 15)
  scene.add(floor)

  // Wall: deep green plaster, darker toward the top (vertex colours over the plaster texture)
  const wallTex = track(plasterTexture())
  wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping
  wallTex.repeat.set((roomW + 10) / 4, 3)
  const wallGeo = track(new THREE.PlaneGeometry(roomW + 10, 12, 1, 12))
  const wc = new Float32Array(wallGeo.attributes.position.count * 3)
  for (let i = 0; i < wallGeo.attributes.position.count; i++) {
    const t = (wallGeo.attributes.position.getY(i) + 6) / 12 // 0 bottom → 1 top
    const v = 1 - 0.62 * Math.pow(t, 0.9)
    wc[i * 3] = wc[i * 3 + 1] = wc[i * 3 + 2] = v
  }
  wallGeo.setAttribute('color', new THREE.BufferAttribute(wc, 3))
  const wall = new THREE.Mesh(wallGeo, track(new THREE.MeshStandardMaterial({ color: WALL_COLOR, map: wallTex, vertexColors: true, roughness: 0.95 })))
  wall.position.set(0, 6, wallZ)
  scene.add(wall)

  // Skirting board with a brass line along it
  const brass = track(new THREE.MeshStandardMaterial({ color: 0xc59a45, metalness: 1, roughness: 0.28 }))
  const darkWood = track(new THREE.MeshStandardMaterial({ color: 0x1c120b, roughness: 0.5 }))
  const skirt = new THREE.Mesh(track(new THREE.BoxGeometry(roomW + 10, 0.32, 0.08)), darkWood)
  skirt.position.set(0, 0.16, wallZ + 0.04)
  const skirtLine = new THREE.Mesh(track(new THREE.BoxGeometry(roomW + 10, 0.018, 0.02)), brass)
  skirtLine.position.set(0, 0.33, wallZ + 0.08)
  scene.add(skirt, skirtLine)

  // Stepped platforms for the back rows, in the same walnut, each with brass nosing
  const stepTop = track(new THREE.MeshStandardMaterial({ map: floorTex, color: 0xb9a898, roughness: 0.55, envMapIntensity: 0.2 }))
  const riser = track(new THREE.MeshStandardMaterial({ color: 0x24170e, roughness: 0.6 }))
  const stepMat = [riser, riser, stepTop, riser, riser, riser] // the walnut floor on top, plain dark wood on its sides
  const stepW = cols * SPACING_X + 1.1
  for (let d = 1; d < rows; d++) {
    const front = -d * ROW_DEPTH + ROW_DEPTH / 2
    const depthLen = front - wallZ
    const h = d * STEP_H
    const step = new THREE.Mesh(track(new THREE.BoxGeometry(stepW, h, depthLen)), stepMat)
    step.position.set(0, h / 2, (front + wallZ) / 2)
    const nose = new THREE.Mesh(track(new THREE.BoxGeometry(stepW + 0.02, 0.035, 0.04)), brass)
    nose.position.set(0, h - 0.0175, front + 0.005)
    // the riser's shadow on the step below
    const ao = new THREE.Mesh(track(new THREE.PlaneGeometry(stepW, 0.6)), track(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.35, depthWrite: false })))
    ao.rotation.x = -Math.PI / 2
    ao.position.set(0, (d - 1) * STEP_H + 0.004, front + 0.22)
    ao.scale.set(1, 1, 1)
    scene.add(step, nose, ao)
  }

  // ── The exhibition title, in gilt on the wall ──────────────────────────────────────────────────
  const titleW = Math.min(Math.max(cols, 2.2) * SPACING_X * 0.92, 6.4)
  const topPinY = (rows - 1) * STEP_H + PLINTH_H + PIN_GAP + 1.2
  const titleMat = track(new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0 }))
  const title = new THREE.Mesh(track(new THREE.PlaneGeometry(titleW, titleW / 4.4)), titleMat)
  const titleY = topPinY + 0.45 + titleW / 8.8
  title.position.set(0, titleY, wallZ + 0.01)
  scene.add(title)
  engravedFont().then((font) => {
    if (disposed) return
    titleMat.map = track(titleTexture(ownerTitle, font))
    titleMat.opacity = 1
    titleMat.needsUpdate = true
    // the plaques too, now the engraved face is ready
    for (const r of rigs) addPlaque(r, font)
    invalidate()
  })
  // A soft light on the title from above
  const titleWash = new THREE.Mesh(track(new THREE.PlaneGeometry(titleW * 1.5, titleW * 0.55)),
    track(new THREE.MeshBasicMaterial({ map: glowTex, color: 0xffe3b0, transparent: true, opacity: 0.11, blending: THREE.AdditiveBlending, depthWrite: false })))
  titleWash.position.set(0, titleY + 0.05, wallZ + 0.005)
  scene.add(titleWash)

  // ── Plinths, lights and plaques ────────────────────────────────────────────────────────────────
  const marble = track(new THREE.MeshStandardMaterial({ map: marbleTex, roughness: 0.32, metalness: 0, envMapIntensity: 0.6 }))
  const marbleDim = track(new THREE.MeshStandardMaterial({ map: marbleTex, color: 0x9c9a95, roughness: 0.4, envMapIntensity: 0.3 }))
  const baseGeo = track(new RoundedBoxGeometry(0.94, 0.12, 0.94, 3, 0.025))
  const shaftGeo = track(new RoundedBoxGeometry(0.78, PLINTH_H - 0.12 - 0.08, 0.78, 3, 0.02))
  const capGeo = track(new RoundedBoxGeometry(0.9, 0.08, 0.9, 3, 0.02))
  const trimGeo = track(new THREE.BoxGeometry(0.8, 0.016, 0.8))
  const beamGeo = track(new THREE.CylinderGeometry(0.07, 0.6, 1, 32, 1, true))
  beamGeo.translate(0, -0.5, 0) // hangs from its top
  const poolGeo = track(new THREE.PlaneGeometry(1, 1))

  for (const r of rigs) {
    const locked = r.spot.kind === 'locked'
    const g = new THREE.Group()
    g.position.set(r.x, r.y, r.z)
    scene.add(g)
    const mat = locked ? marbleDim : marble
    const base = new THREE.Mesh(baseGeo, mat); base.position.y = 0.06
    const shaft = new THREE.Mesh(shaftGeo, mat); shaft.position.y = 0.12 + (PLINTH_H - 0.2) / 2
    const cap = new THREE.Mesh(capGeo, mat); cap.position.y = PLINTH_H - 0.04
    const trim = new THREE.Mesh(trimGeo, brass); trim.position.y = PLINTH_H - 0.085
    g.add(base, shaft, cap, trim)

    // contact shadow on the floor
    const contact = new THREE.Mesh(poolGeo, track(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.75, depthWrite: false })))
    contact.rotation.x = -Math.PI / 2
    contact.scale.set(1.7, 1.7, 1)
    contact.position.y = 0.003
    g.add(contact)

    if (!locked) {
      // the spotlight: a faint beam from above, a pool on the plinth top, a pool on the floor in front
      const beamMat = track(beamMaterial(0xffe2b0, 0.075))
      const beam = new THREE.Mesh(beamGeo, beamMat)
      const beamTop = 4.6
      beam.position.y = PLINTH_H + beamTop
      beam.scale.set(1, beamTop, 1)
      g.add(beam)
      const topPool = new THREE.Mesh(poolGeo, track(new THREE.MeshBasicMaterial({ map: glowTex, color: 0xffd9a0, transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false })))
      topPool.rotation.x = -Math.PI / 2
      topPool.scale.set(0.9, 0.9, 1)
      topPool.position.y = PLINTH_H + 0.002
      const floorPool = new THREE.Mesh(poolGeo, track(new THREE.MeshBasicMaterial({ map: glowTex, color: 0xffd9a0, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false })))
      floorPool.rotation.x = -Math.PI / 2
      floorPool.scale.set(2.2, 1.5, 1)
      floorPool.position.set(0, 0.006, 0.55)
      g.add(topPool, floorPool)
      r.glow.push(beamMat, topPool.material as THREE.Material, floorPool.material as THREE.Material)
    }

    // a wash of light on the wall behind the back row
    if (r.z === backZ) {
      const wash = new THREE.Mesh(poolGeo, track(new THREE.MeshBasicMaterial({ map: glowTex, color: 0xffd9a8, transparent: true, opacity: locked ? 0.03 : 0.085, blending: THREE.AdditiveBlending, depthWrite: false })))
      wash.scale.set(1.9, 3.4, 1)
      wash.position.set(r.x, r.y + PLINTH_H + 0.9, wallZ + 0.004)
      scene.add(wash)
    }

    r.pinHolder.position.y = PLINTH_H + PIN_GAP
    g.add(r.pinHolder)

    if (r.spot.kind === 'pin') {
      // the pin's shadow on the plinth top
      const sh = new THREE.Mesh(poolGeo, track(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0, depthWrite: false })))
      sh.rotation.x = -Math.PI / 2
      sh.position.y = PLINTH_H + 0.004
      g.add(sh)
      r.shadow = sh
    } else if (r.spot.kind === 'empty') {
      // an empty spot: a gold dashed ring with a + on the plinth top, gently pulsing
      const ring = new THREE.Mesh(poolGeo, track(new THREE.MeshBasicMaterial({ map: track(ringTexture()), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })))
      ring.rotation.x = -Math.PI / 2
      ring.scale.set(0.8, 0.8, 1)
      ring.position.y = PLINTH_H + 0.005
      g.add(ring)
      r.ring = ring
      // and a gold + floating where a pin would be, facing you
      const plus = new THREE.Mesh(poolGeo, track(new THREE.MeshBasicMaterial({ map: track(plusTexture()), transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false })))
      plus.scale.set(0.62, 0.62, 1)
      plus.position.y = 0.45
      r.pinHolder.add(plus)
      r.plus = plus
      r.glow.push(plus.material as THREE.Material)
      r.glow.push(ring.material as THREE.Material)
    } else {
      // a Premium spot: a velvet rope on two brass posts across its front
      g.add(velvetRope(brass, track))
    }
  }

  // A brass plaque on each plinth's front, engraved (drawn once the engraved font is in)
  function addPlaque(r: SpotRig, font: string) {
    const text = r.spot.kind === 'pin'
      ? { name: r.spot.def.name, sub: r.spot.earnedAt ? `Earned ${new Date(r.spot.earnedAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}` : 'Haven Badge' }
      : r.spot.kind === 'empty' ? { name: 'Add a pin', sub: 'Empty spot' } : { name: 'Premium spot', sub: 'Haven Premium', crown: true }
    const tex = track(plaqueTexture(text.name, text.sub, font, 'crown' in text))
    tex.anisotropy = aniso
    const plaque = new THREE.Mesh(track(new THREE.PlaneGeometry(0.58, 0.58 / 2.6)),
      track(new THREE.MeshStandardMaterial({ map: tex, metalness: 0.75, roughness: 0.38, envMapIntensity: 1.2, color: r.spot.kind === 'locked' ? 0x9a9080 : 0xffffff })))
    plaque.position.set(r.x, r.y + PLINTH_H * 0.6, r.z + 0.39 + 0.004)
    scene.add(plaque)
  }

  // ── Camera: framed so every plinth, pin and the title fit, looking slightly down ──────────────
  const camera = new THREE.PerspectiveCamera(COARSE ? 26 : 23, mount.clientWidth / mount.clientHeight, 0.1, 80)
  const keyPoints: THREE.Vector3[] = []
  for (const r of rigs) {
    keyPoints.push(new THREE.Vector3(r.x - 0.6, r.y, r.z + 0.55), new THREE.Vector3(r.x + 0.6, r.y, r.z + 0.55),
      new THREE.Vector3(r.x - 0.6, r.y + PLINTH_H + PIN_GAP + 1.25, r.z), new THREE.Vector3(r.x + 0.6, r.y + PLINTH_H + PIN_GAP + 1.25, r.z))
  }
  keyPoints.push(new THREE.Vector3(-titleW / 2, titleY + titleW / 8.8 + 0.12, wallZ), new THREE.Vector3(titleW / 2, titleY + titleW / 8.8 + 0.12, wallZ))
  keyPoints.push(new THREE.Vector3(0, 0, 1.05)) // a strip of floor in front of the first row
  const fit = () => {
    const w = mount.clientWidth, h = mount.clientHeight
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    const dir = new THREE.Vector3(0, Math.sin(THREE.MathUtils.degToRad(19)), Math.cos(THREE.MathUtils.degToRad(19)))
    const box = new THREE.Box3().setFromPoints(keyPoints)
    const target = box.getCenter(new THREE.Vector3())
    const v = new THREE.Vector3()
    const measure = (d: number) => {
      camera.position.copy(target).addScaledVector(dir, d)
      camera.lookAt(target)
      camera.updateMatrixWorld()
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
      for (const p of keyPoints) {
        v.copy(p).project(camera)
        minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x); minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y)
      }
      return { minX, maxX, minY, maxY }
    }
    // centre it vertically, then find the nearest distance where everything fits
    for (let pass = 0; pass < 3; pass++) {
      let lo = 2, hi = 80
      for (let k = 0; k < 30; k++) {
        const mid = (lo + hi) / 2
        const m = measure(mid)
        if (m.minX < -0.93 || m.maxX > 0.93 || m.minY < -0.9 || m.maxY > 0.9) lo = mid; else hi = mid
      }
      const m = measure(hi)
      // shift the target so the content sits centred in the frame
      const shiftY = ((m.minY + m.maxY) / 2) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * hi
      target.y += shiftY
    }
    const final = (() => { let lo = 2, hi = 80; for (let k = 0; k < 30; k++) { const mid = (lo + hi) / 2; const m = measure(mid); if (m.minX < -0.93 || m.maxX > 0.93 || m.minY < -0.9 || m.maxY > 0.9) lo = mid; else hi = mid } return hi })()
    measure(final)
    reportRects()
  }

  // The screen box of each spot (plinth and pin) for the click buttons over it
  function reportRects() {
    const w = mount.clientWidth, h = mount.clientHeight
    const v = new THREE.Vector3()
    onRects(rigs.map((r) => {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
      for (const [dx, dy, dz] of [[-0.5, 0, 0.5], [0.5, 0, 0.5], [-0.55, PLINTH_H + PIN_GAP + r.pinH + 0.05, 0], [0.55, PLINTH_H + PIN_GAP + r.pinH + 0.05, 0]]) {
        v.set(r.x + dx, r.y + dy, r.z + dz).project(camera)
        const sx = (v.x + 1) / 2 * w, sy = (1 - v.y) / 2 * h
        minX = Math.min(minX, sx); maxX = Math.max(maxX, sx); minY = Math.min(minY, sy); maxY = Math.max(maxY, sy)
      }
      return { left: minX, top: minY, width: maxX - minX, height: maxY - minY }
    }))
  }

  // ── The pins: built one at a time, front row first ─────────────────────────────────────────────
  let disposed = false
  const order = rigs.filter((r) => r.spot.kind === 'pin').sort((a, b) => b.z - a.z || a.x - b.x)
  ;(async () => {
    for (const r of order) {
      if (disposed) return
      const s = r.spot as Extract<GallerySpot, { kind: 'pin' }>
      const svg = artHost?.querySelector(`[data-spot="${spots.indexOf(s)}"] svg`) as SVGSVGElement | null
      let obj: THREE.Object3D | null = null
      try {
        obj = await buildPinObject(s.def, s.tier, aniso, svg)
      } catch (e) {
        console.warn(`Pin gallery: ${s.def.id} couldn't be built in 3D — showing its stand-in`, e)
        try { if (svg) obj = buildStandIn(await svgToCanvas(svg)).group } catch { /* nothing to show */ }
      }
      if (!obj) continue
      if (disposed) { disposeObject(obj); return }
      shrinkTextures(obj, COARSE ? 512 : 1024)
      // No see-through clear gems here: three.js's transmission pass came out black on these pins at
      // random in a room this size, and it costs a whole extra render of the scene every frame. At a
      // plinth's distance they read the same; the inspect view keeps the real glass.
      obj.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined
        if (m && 'transmission' in m && m.transmission > 0) { m.transmission = 0; m.needsUpdate = true }
      })
      // centred, and sized like the pin book (each badge's Display size, pinDrawSize)
      const box = new THREE.Box3().setFromObject(obj)
      const size = box.getSize(new THREE.Vector3())
      const centre = box.getCenter(new THREE.Vector3())
      const target = 1.02 * Math.min(1.3, pinDrawSize(s.def, 1))
      const k = target / Math.max(size.x, size.y, 0.01)
      const wrap = new THREE.Group()
      obj.position.sub(centre)
      wrap.add(obj)
      wrap.scale.setScalar(k)
      r.pinH = size.y * k
      wrap.position.y = r.pinH / 2
      r.pin = wrap
      r.pinHolder.add(wrap)
      r.appear = 0.0001
      renderer.compile(scene, camera)
      reportRects()
      invalidate()
      await new Promise((res) => setTimeout(res, 60)) // let a frame through between pins
    }
  })()

  // ── Animation ──────────────────────────────────────────────────────────────────────────────────
  const clock = new THREE.Clock()
  let raf = 0
  let onScreen = true
  let paused = false
  let settle = 2
  function invalidate() { settle = Math.max(settle, 2); kick() }
  const easeOutBack = (t: number) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2)

  function frame() {
    raf = 0
    if (disposed || paused || !onScreen) return
    const dt = Math.min(clock.getDelta(), 0.05)
    const t = clock.elapsedTime
    let busy = !REDUCED
    for (const r of rigs) {
      r.hover += ((r.hovered ? 1 : 0) - r.hover) * Math.min(1, dt * 7)
      if (Math.abs((r.hovered ? 1 : 0) - r.hover) > 0.002) busy = true
      if (r.pin) {
        if (r.appear < 1) { r.appear = Math.min(1, r.appear + dt / 0.9); busy = true }
        const a = REDUCED ? 1 : easeOutBack(r.appear)
        // swaying slowly side to side (its face always toward you — a full turn showed mostly the dark
        // backs); hovered, it eases round to face you square
        r.sway += dt * (r.hovered ? 0 : 1)
        const want = REDUCED ? -0.3 : r.hovered ? 0 : Math.sin(r.sway * (Math.PI * 2 / 9) + r.phase) * 0.62
        r.angle += (want - r.angle) * Math.min(1, dt * (r.hovered ? 5 : 3))
        const bob = REDUCED ? 0 : Math.sin(t * (Math.PI * 2 / 4.6) + r.phase) * 0.045
        const lift = bob + r.hover * 0.1 + (1 - Math.min(1, r.appear * 1.4)) * -0.25
        r.pin.rotation.y = r.angle
        r.pin.position.y = r.pinH / 2 + lift
        r.pin.scale.setScalar((r.pin.userData.k ??= r.pin.scale.x) * Math.max(0.0001, a))
        if (r.shadow) {
          const height = PIN_GAP + lift + 0.05
          const s = 0.75 * (1.05 - height * 0.9)
          r.shadow.scale.set(s, s * 0.8, 1)
          ;(r.shadow.material as THREE.MeshBasicMaterial).opacity = 0.55 * Math.min(1, r.appear * 2) * (1.15 - height)
        }
      }
      if (r.ring) {
        const m = r.ring.material as THREE.MeshBasicMaterial
        m.opacity = (REDUCED ? 0.75 : 0.62 + Math.sin(t * 2.1 + r.phase) * 0.18) + r.hover * 0.25
        if (!REDUCED) r.ring.rotation.z = t * 0.15
      }
      if (r.plus) {
        r.plus.position.y = 0.45 + (REDUCED ? 0 : Math.sin(t * (Math.PI * 2 / 4.6) + r.phase) * 0.05) + r.hover * 0.06
        ;(r.plus.material as THREE.MeshBasicMaterial).opacity = 0.75 + r.hover * 0.25
      }
      if (r.spot.kind === 'pin') r.glow.forEach((m) => {
        const u = (m as THREE.ShaderMaterial).uniforms?.opacity
        const base: number = (m.userData.base ??= u ? u.value : m.opacity)
        const v = base * (1 + r.hover * (u ? 0.9 : 0.6))
        if (u) u.value = v; else m.opacity = v
      })
    }
    renderer.render(scene, camera)
    if (settle > 0) settle--
    if (busy || settle > 0) raf = requestAnimationFrame(frame)
  }
  function kick() {
    if (!raf && !disposed && !paused && onScreen) { clock.getDelta(); raf = requestAnimationFrame(frame) }
  }

  const io = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; if (onScreen) invalidate() })
  io.observe(mount)
  const onVis = () => { if (!document.hidden) invalidate() }
  document.addEventListener('visibilitychange', onVis)
  const ro = new ResizeObserver(() => {
    renderer.setSize(mount.clientWidth, mount.clientHeight)
    fit()
    invalidate()
  })
  ro.observe(mount)
  fit()
  invalidate()

  return {
    hover(i, on) {
      const r = rigs[i]
      if (!r) return
      r.hovered = on
      invalidate()
    },
    setPaused(p) {
      paused = p
      if (p) { cancelAnimationFrame(raf); raf = 0 } else invalidate()
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(raf)
      io.disconnect()
      ro.disconnect()
      document.removeEventListener('visibilitychange', onVis)
      for (const r of rigs) if (r.pin) disposeObject(r.pin)
      disposables.forEach((d) => d.dispose())
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    },
  }
}

// ── Pieces ──────────────────────────────────────────────────────────────────────────────────────────

// A velvet rope across a plinth's front, on two brass posts
function velvetRope(brass: THREE.Material, track: <T extends { dispose: () => void }>(x: T) => T): THREE.Group {
  const g = new THREE.Group()
  const postGeo = track(new THREE.CylinderGeometry(0.022, 0.026, 0.78, 16))
  const baseGeo = track(new THREE.CylinderGeometry(0.1, 0.12, 0.035, 24))
  const ballGeo = track(new THREE.SphereGeometry(0.045, 20, 14))
  const z = 0.78
  for (const x of [-0.62, 0.62]) {
    const post = new THREE.Mesh(postGeo, brass); post.position.set(x, 0.035 + 0.39, z)
    const base = new THREE.Mesh(baseGeo, brass); base.position.set(x, 0.0175, z)
    const ball = new THREE.Mesh(ballGeo, brass); ball.position.set(x, 0.035 + 0.78 + 0.03, z)
    g.add(post, base, ball)
  }
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.6, 0.76, z), new THREE.Vector3(-0.3, 0.6, z + 0.01), new THREE.Vector3(0, 0.56, z + 0.015),
    new THREE.Vector3(0.3, 0.6, z + 0.01), new THREE.Vector3(0.6, 0.76, z),
  ])
  const rope = new THREE.Mesh(track(new THREE.TubeGeometry(curve, 48, 0.026, 12, false)),
    track(new THREE.MeshPhysicalMaterial({ color: 0x6e0f1c, roughness: 0.7, sheen: 1, sheenRoughness: 0.45, sheenColor: new THREE.Color(0xff6a7e) })))
  g.add(rope)
  return g
}

// A soft cone of light: brightest at the top and along its middle, fading at the edges and the bottom
function beamMaterial(color: number, opacity: number) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, opacity: { value: opacity } },
    vertexShader: `
      varying float vY; varying vec3 vN; varying vec3 vV;
      void main() {
        vY = -position.y; // 0 at the top, 1 at the bottom
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 color; uniform float opacity;
      varying float vY; varying vec3 vN; varying vec3 vV;
      void main() {
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.0);
        float fall = smoothstep(1.0, 0.55, vY) * (0.35 + 0.65 * (1.0 - vY));
        gl_FragColor = vec4(color, opacity * edge * fall);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  })
}

// Downscale a pin's big textures — the relief's are 2048² (its lenticular atlas up to 4096²), and on a
// plinth across the room they never need that: eight full-size pins ran a GPU out of memory (pins came
// out black). Pictures are resampled smoothly; data maps (finish ids, detail slots) nearest-pixel, as
// they're sampled.
function shrinkTextures(obj: THREE.Object3D, max: number) {
  const seen = new Set<THREE.Texture>()
  const shrink = (v: THREE.Texture) => {
    if (seen.has(v)) return
    seen.add(v)
    if ((v as THREE.DataTexture).isDataTexture) {
      const img = v.image as { data: Uint8Array; width: number; height: number } | undefined
      if (!img?.data || !(img.data instanceof Uint8Array) || Math.max(img.width, img.height) <= max) return
      const f = Math.ceil(Math.max(img.width, img.height) / max)
      const w = Math.floor(img.width / f), h = Math.floor(img.height / f)
      const out = new Uint8Array(w * h * 4)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const src = ((y * f) * img.width + x * f) * 4, dst = (y * w + x) * 4
        out[dst] = img.data[src]; out[dst + 1] = img.data[src + 1]; out[dst + 2] = img.data[src + 2]; out[dst + 3] = img.data[src + 3]
      }
      v.image = { data: out, width: w, height: h }
      v.needsUpdate = true
      return
    }
    const img = v.image as (HTMLImageElement | HTMLCanvasElement | ImageBitmap | undefined)
    const w = img && ('naturalWidth' in img ? img.naturalWidth : img.width)
    const h = img && ('naturalHeight' in img ? img.naturalHeight : img.height)
    if (!img || !w || !h || Math.max(w, h) <= max) return
    const s = max / Math.max(w, h)
    const c = document.createElement('canvas')
    c.width = Math.round(w * s); c.height = Math.round(h * s)
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img as CanvasImageSource, 0, 0, c.width, c.height)
    v.image = c
    v.needsUpdate = true
  }
  obj.traverse((o) => {
    ;((o.userData.shaderTextures as (() => THREE.Texture[]) | undefined)?.() ?? []).forEach(shrink)
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      for (const v of Object.values(m)) if (v instanceof THREE.Texture) shrink(v)
    }
  })
}

/** The engraved face (Cinzel, the pin books' lettering), loaded so the canvas can draw with it */
async function engravedFont(): Promise<string> {
  const fam = getComputedStyle(document.body).getPropertyValue('--font-engraved').trim() || 'Georgia, serif'
  try { await Promise.all([document.fonts.load(`700 80px ${fam}`), document.fonts.load(`500 80px ${fam}`)]) } catch { /* fallback face */ }
  return fam
}

function canvasTex(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  return t
}

function radialTexture(stops: Array<[number, string]>) {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128)
  for (const [o, col] of stops) g.addColorStop(o, col)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 256, 256)
  return canvasTex(c)
}

// A seeded random, so every visit draws the same marble and wood
function rng(seed: number) {
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 }
}

// Cream marble with soft grey and faint gold veins
function marbleTexture() {
  const S = 512
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')!
  const rand = rng(7)
  ctx.fillStyle = '#efe7d6'
  ctx.fillRect(0, 0, S, S)
  for (let i = 0; i < 70; i++) {
    const x = rand() * S, y = rand() * S, r = 20 + rand() * 90
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, rand() > 0.6 ? 'rgba(220,211,194,0.22)' : 'rgba(255,252,244,0.45)')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }
  const vein = (color: string, width: number, n: number) => {
    for (let i = 0; i < n; i++) {
      ctx.strokeStyle = color
      ctx.lineWidth = width * (0.5 + rand())
      ctx.beginPath()
      let x = rand() * S, y = -20
      ctx.moveTo(x, y)
      while (y < S + 20) {
        const nx = x + (rand() - 0.5) * 70, ny = y + 20 + rand() * 50
        ctx.quadraticCurveTo(x + (rand() - 0.5) * 50, (y + ny) / 2, nx, ny)
        x = nx; y = ny
      }
      ctx.stroke()
    }
  }
  ctx.filter = 'blur(1.5px)'
  vein('rgba(120,112,100,0.28)', 2.2, 7)
  ctx.filter = 'blur(0.6px)'
  vein('rgba(110,100,88,0.35)', 0.8, 10)
  vein('rgba(176,138,64,0.28)', 0.9, 4)
  ctx.filter = 'none'
  return canvasTex(c)
}

// Dark polished walnut planks with grain and seams
function woodTexture() {
  const S = 1024
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')!
  const rand = rng(31)
  const planks = 6
  const pw = S / planks
  for (let p = 0; p < planks; p++) {
    // each plank in two lengths, ends staggered
    const cut = (0.25 + rand() * 0.5) * S
    for (const [y0, y1] of [[0, cut], [cut, S]]) {
      const tone = 34 + rand() * 18
      ctx.fillStyle = `rgb(${tone + 22},${tone + 6},${tone - 8})`
      ctx.fillRect(p * pw, y0, pw, y1 - y0)
      // grain
      for (let i = 0; i < 26; i++) {
        const gx = p * pw + rand() * pw
        ctx.strokeStyle = rand() > 0.5 ? `rgba(20,10,4,${0.12 + rand() * 0.18})` : `rgba(120,80,48,${0.06 + rand() * 0.1})`
        ctx.lineWidth = 0.6 + rand() * 1.6
        ctx.beginPath()
        ctx.moveTo(gx, y0)
        for (let y = y0; y < y1; y += 40) ctx.lineTo(gx + Math.sin(y * 0.01 + i) * 3 + (rand() - 0.5) * 2, y)
        ctx.lineTo(gx, y1)
        ctx.stroke()
      }
      // the seam at the plank's end
      ctx.fillStyle = 'rgba(8,4,2,0.7)'
      ctx.fillRect(p * pw, y0, pw, 2)
    }
    ctx.fillStyle = 'rgba(8,4,2,0.75)'
    ctx.fillRect(p * pw, 0, 2, S)
  }
  return canvasTex(c)
}

// Soft plaster noise (tinted green by the wall's material colour)
function plasterTexture() {
  const S = 256
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(S, S)
  const rand = rng(3)
  for (let i = 0; i < S * S; i++) {
    const v = 218 + rand() * 37
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v
    img.data[i * 4 + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  ctx.filter = 'blur(1.2px)'
  ctx.drawImage(c, 0, 0)
  return canvasTex(c)
}

// An empty spot's ring: a dashed gold circle with a + in the middle
function ringTexture() {
  const S = 256
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')!
  ctx.strokeStyle = '#e6b45a'
  ctx.lineWidth = 5
  ctx.setLineDash([16, 12])
  ctx.beginPath()
  ctx.arc(S / 2, S / 2, S / 2 - 12, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.lineWidth = 7
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(S / 2 - 26, S / 2); ctx.lineTo(S / 2 + 26, S / 2)
  ctx.moveTo(S / 2, S / 2 - 26); ctx.lineTo(S / 2, S / 2 + 26)
  ctx.stroke()
  return canvasTex(c)
}

// The floating + over an empty plinth: a soft gold glow with a crisp + in it
function plusTexture() {
  const S = 256
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  g.addColorStop(0, 'rgba(230,180,90,0.28)'); g.addColorStop(0.7, 'rgba(230,180,90,0.06)'); g.addColorStop(1, 'rgba(230,180,90,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, S, S)
  ctx.strokeStyle = '#e9b95c'
  ctx.lineWidth = 10
  ctx.beginPath()
  ctx.arc(S / 2, S / 2, 78, 0, Math.PI * 2)
  ctx.setLineDash([14, 11])
  ctx.stroke()
  ctx.setLineDash([])
  ctx.lineWidth = 12
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(S / 2 - 46, S / 2); ctx.lineTo(S / 2 + 46, S / 2)
  ctx.moveTo(S / 2, S / 2 - 46); ctx.lineTo(S / 2, S / 2 + 46)
  ctx.stroke()
  return canvasTex(c)
}

// Fit text into a width by shrinking its size
function fitFont(ctx: CanvasRenderingContext2D, text: string, weight: number, family: string, size: number, maxW: number, spacing = 0) {
  for (let s = size; s > 10; s -= 2) {
    ctx.font = `${weight} ${s}px ${family}`
    if (ctx.measureText(text).width + spacing * text.length <= maxW) return s
  }
  return 10
}

function drawSpaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number) {
  // centred, letter-spaced
  const widths = Array.from(text).map((ch) => ctx.measureText(ch).width)
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (text.length - 1)
  let cx = x - total / 2
  ;Array.from(text).forEach((ch, i) => { ctx.fillText(ch, cx + widths[i] / 2, y); cx += widths[i] + spacing })
}

// The exhibition title in gilt: a small letter-spaced line, the collection's name, a rule with a diamond
function titleTexture(ownerTitle: string, font: string) {
  const W = 2048, H = Math.round(2048 / 4.4)
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const ctx = c.getContext('2d')!
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const gilt = (y0: number, y1: number) => {
    const g = ctx.createLinearGradient(0, y0, 0, y1)
    g.addColorStop(0, '#f6dc94'); g.addColorStop(0.45, '#d4a64a'); g.addColorStop(0.55, '#b9862e'); g.addColorStop(1, '#e8c26e')
    return g
  }
  // small line
  ctx.font = `500 50px ${font}`
  ctx.fillStyle = 'rgba(232,196,120,0.85)'
  drawSpaced(ctx, 'THE HAVEN GALLERY', W / 2, H * 0.17, 18)
  // the name
  const size = fitFont(ctx, ownerTitle, 700, font, 196, W * 0.94)
  ctx.font = `700 ${size}px ${font}`
  const y = H * 0.55
  ctx.fillStyle = 'rgba(0,0,0,0.45)'
  ctx.fillText(ownerTitle, W / 2 + 4, y + 6) // cut into the wall
  ctx.fillStyle = gilt(y - size / 2, y + size / 2)
  ctx.fillText(ownerTitle, W / 2, y)
  // the rule and diamond
  const ry = H * 0.9
  ctx.strokeStyle = 'rgba(214,170,84,0.8)'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(W * 0.3, ry); ctx.lineTo(W / 2 - 26, ry)
  ctx.moveTo(W / 2 + 26, ry); ctx.lineTo(W * 0.7, ry)
  ctx.stroke()
  ctx.fillStyle = '#d9ad55'
  ctx.beginPath()
  ctx.moveTo(W / 2, ry - 14); ctx.lineTo(W / 2 + 14, ry); ctx.lineTo(W / 2, ry + 14); ctx.lineTo(W / 2 - 14, ry)
  ctx.closePath()
  ctx.fill()
  const t = canvasTex(c)
  t.anisotropy = 4
  return t
}

// A brass plaque, engraved: the name in the pin books' lettering, a small line under it
function plaqueTexture(name: string, sub: string, font: string, crown: boolean) {
  const W = 780, H = 300
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const ctx = c.getContext('2d')!
  // brushed brass
  const g = ctx.createLinearGradient(0, 0, W, H)
  g.addColorStop(0, '#e9c87a'); g.addColorStop(0.5, '#c79a45'); g.addColorStop(1, '#a87a2c')
  ctx.fillStyle = g
  const r = 26
  ctx.beginPath()
  ctx.roundRect(0, 0, W, H, r)
  ctx.fill()
  const rand = rng(11)
  for (let i = 0; i < 260; i++) {
    ctx.strokeStyle = rand() > 0.5 ? 'rgba(255,240,200,0.07)' : 'rgba(90,60,20,0.06)'
    const y = rand() * H
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y + (rand() - 0.5) * 4); ctx.stroke()
  }
  // bevelled edge and an inner engraved border
  ctx.lineWidth = 8
  ctx.strokeStyle = 'rgba(255,236,180,0.55)'
  ctx.beginPath(); ctx.roundRect(4, 4, W - 8, H - 8, r - 4); ctx.stroke()
  ctx.lineWidth = 3
  ctx.strokeStyle = 'rgba(70,46,14,0.55)'
  ctx.beginPath(); ctx.roundRect(22, 22, W - 44, H - 44, r - 12); ctx.stroke()
  // engraved text: dark, with a light edge below
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const engrave = (text: string, x: number, y: number, spaced = 0) => {
    ctx.fillStyle = 'rgba(255,240,200,0.55)'
    spaced ? drawSpaced(ctx, text, x, y + 2, spaced) : ctx.fillText(text, x, y + 2)
    ctx.fillStyle = '#3a2810'
    spaced ? drawSpaced(ctx, text, x, y, spaced) : ctx.fillText(text, x, y)
  }
  let nameY = H * 0.44
  if (crown) {
    drawCrown(ctx, W / 2, H * 0.27, 30)
    nameY = H * 0.53
  }
  const upper = name.toUpperCase()
  const size = fitFont(ctx, upper, 700, font, crown ? 62 : 74, W - 110, 4)
  ctx.font = `700 ${size}px ${font}`
  engrave(upper, W / 2, nameY, 4)
  ctx.font = `600 34px Inter, system-ui, sans-serif`
  engrave(sub.toUpperCase(), W / 2, crown ? H * 0.78 : H * 0.72, 6)
  return canvasTex(c)
}

function drawCrown(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.fillStyle = '#3a2810'
  ctx.beginPath()
  ctx.moveTo(-s, s * 0.6)
  ctx.lineTo(-s, -s * 0.35)
  ctx.lineTo(-s * 0.45, s * 0.1)
  ctx.lineTo(0, -s * 0.7)
  ctx.lineTo(s * 0.45, s * 0.1)
  ctx.lineTo(s, -s * 0.35)
  ctx.lineTo(s, s * 0.6)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}
