'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Box, Pencil, X } from 'lucide-react'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { pinDrawSize, type BadgeDef } from '@/lib/badges'
import { BadgePin } from './BadgePin'
import { buildPinObject, buildStandIn, disposeObject, prefetchPin, svgToCanvas } from './pin3d'
import { type GalleryLayout } from './galleryLayout'
import { loadRoom } from './rooms'
import type { GalleryScene, SceneLook } from '@/lib/galleryScenes'

/** The look settings that are set, without `plinths` (that one changes the room's build) */
function stripUndefined(l: SceneLook): Partial<RoomLook> {
  const { plinths: _plinths, ...rest } = l
  return Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) as Partial<RoomLook>
}
import { PLINTH_H, PIN_GAP, PIN_SIZE, newPose, type CamPose, type RoomLook, type RoomMaker, type ShotTrack } from './rooms/types'
import { canvasTex, radialTexture, rng } from './rooms/textures'

// The profile's Pin Display as a museum gallery, shot like a film (2026-11-30): a dark room where each
// pin hangs over a black marble plinth in its own spotlight — real lights with soft edges and falloff,
// a soft key light from the right that brings out the relief and the foil, a cool rim light catching every edge, dust drifting through the beams, a soft
// glow on the brightest highlights, a vignette and a little film grain. The camera sits low and close,
// so the pins fill the frame and the plinths fall away below it. Each pin is the same real 3D pin as the
// inspect view (pin3d.ts), swaying gently; hovered, it turns square to you, lifts, and its light comes up.
// The owner's empty spots wait in a dim light with a faint gold +; a free display's Premium spots stand
// dark behind a velvet rope. The collection's name sits over the top-left corner (HTML, not in the scene).
//
// One WebGL canvas for the whole gallery (phones allow only a few). Clicks, hover and keyboard focus go
// through invisible buttons laid over each spot. It draws only while on screen, pauses under the picker /
// inspect view, and holds still for "reduce motion". A click on a pin flies the camera in close to it
// (the other spotlights dim, the pin turns slowly in the key light), with its name, ‹ › to the next pin,
// View in 3D and Change; a click anywhere, Back or Esc flies back out. BadgeShowcase.tsx lays it out (galleryLayout.ts)
// and keeps the flat tiles as the fallback when WebGL isn't available.

export type GallerySpot =
  | { kind: 'pin'; key: string; def: BadgeDef; tier: number; earnedAt?: number; label: string; onInspect: () => void; onChange?: () => void; onClick?: undefined }
  | { kind: 'empty'; key: string; label: string; onClick?: () => void }
  | { kind: 'locked'; key: string; label: string; onClick?: () => void }

const APPEAR_S = 1.4      // a pin rising into its place

interface SpotRig {
  spot: GallerySpot
  index: number
  x: number; y: number; z: number
  base: THREE.Group         // the plinth (kept); what's on it is the spot's content, below
  pinHolder: THREE.Group
  pin: THREE.Object3D | null
  pinScale: number
  pinH: number
  pinW: number
  appear: number            // 0 → 1 as the pin arrives
  hover: number             // eased 0 → 1
  hovered: boolean
  phase: number             // stagger, so the pins don't move in step
  angle: number             // the pin's turn
  sway: number              // its own clock for the sway (paused while hovered)
  light: THREE.SpotLight | null
  lightBase: number
  beam: THREE.ShaderMaterial | null
  shadow: THREE.Mesh | null // the pin's soft shadow on the plinth top
  plus: THREE.Mesh | null   // an empty spot's floating +
  ring: THREE.Mesh | null   // …and its ring on the plinth top
  halo: THREE.MeshBasicMaterial | null // its glow on the wall (back row)
  // The spot's content — the pin (or + and ring), its shadow and its plaque. Swapped on its own when
  // that one spot changes, so placing a pin doesn't rebuild the other pins (2026-11-30).
  content: THREE.Object3D[]
  contentJunk: Array<{ dispose: () => void }>
  gen: number               // bumped on every swap: a pin still building for the old content is dropped
}

export default function PinGallery({ spots, ownerTitle, layout, paused, onFail, scene, snapshotRef }: {
  spots: GallerySpot[]
  /** The room the pins stand in (lib/galleryScenes.ts) */
  scene: GalleryScene
  /** Staff portal (Locations): set to a function that takes a still of the gallery (WebP, no title) */
  snapshotRef?: React.MutableRefObject<(() => Promise<Blob | null>) | null>
  /** "Alex's Pin Collection" — over the gallery's top-left corner */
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
  // The opening's loading screen: the pins being built (null before the stage starts)
  const [load, setLoad] = useState<GalleryLoad | null>(null)
  const ready = !!load?.ready
  // The pin the camera has flown in to (a click on a pin), or null: the whole gallery
  const [closeUp, setCloseUp] = useState<number | null>(null)

  // The room (plinths, lights, camera) is rebuilt only when the layout changes; what stands on each
  // plinth is swapped spot by spot (setSpots), so placing or moving a pin touches only those spots
  const structureKey = `${scene.id}:${scene.source.kind === 'glb' ? scene.source.url : ''}:${scene.look?.plinths ?? ''}:${scene.look?.beams ?? ''}|${layout.cols}|${layout.rows}|${layout.height}|${spots.map((s) => (s.kind === 'locked' ? 'L' : 'o')).join('')}`
  const contentKey = spots.map(spotContentKey).join('|')
  const spotsRef = useRef(spots)
  spotsRef.current = spots

  // The look (Locations' sliders) changes live; plinths and beams rebuild the room
  const lookRef = useRef(scene.look)
  lookRef.current = scene.look
  const lookKey = JSON.stringify(scene.look ?? {})
  useEffect(() => { stageRef.current?.setLook(lookRef.current ?? {}) }, [lookKey])
  const pausedRef = useRef(!!paused)
  pausedRef.current = !!paused

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return
    let stage: Stage | null = null
    let gone = false
    setLoad(null)
    setCloseUp(null)
    // The scene's room first (a scene file downloads here, behind the loading screen), then the stage
    void loadRoom(scene).then((maker) => {
      if (gone) return
      try {
        stage = createStage(mount, spotsRef.current, layout, artRef.current, setRects, setLoad, maker, lookRef.current)
      } catch (e) {
        console.error('Pin gallery: no WebGL', e)
        onFail()
        return
      }
      stage.setPaused(pausedRef.current)
      stageRef.current = stage
      if (snapshotRef) snapshotRef.current = () => stage?.snapshot() ?? Promise.resolve(null)
    })
    return () => { gone = true; stage?.dispose(); stageRef.current = null; if (snapshotRef) snapshotRef.current = null }
    // Rebuilt only when the scene or layout changes; click handlers are read live from spotsRef
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structureKey])

  // A pin placed, moved or taken off: just those spots
  useEffect(() => { stageRef.current?.setSpots(spotsRef.current) }, [contentKey])

  useEffect(() => { stageRef.current?.setPaused(!!paused) }, [paused])

  // The close-up: the camera flies to the pin, and back. Gone if that spot no longer holds a pin.
  const pinSpots = spots.map((s, i) => (s.kind === 'pin' ? i : -1)).filter((i) => i >= 0)
  const shownCloseUp = closeUp !== null && spots[closeUp]?.kind === 'pin' ? closeUp : null
  useEffect(() => { stageRef.current?.focus(shownCloseUp) }, [shownCloseUp, structureKey])
  const step = (by: number) => {
    if (shownCloseUp === null || !pinSpots.length) return
    const at = pinSpots.indexOf(shownCloseUp)
    setCloseUp(pinSpots[(at + by + pinSpots.length) % pinSpots.length])
  }
  const stepRef = useRef(step)
  stepRef.current = step
  useEffect(() => {
    if (shownCloseUp === null || paused) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCloseUp(null)
      else if (e.key === 'ArrowRight') stepRef.current(1)
      else if (e.key === 'ArrowLeft') stepRef.current(-1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shownCloseUp, paused])
  const close = shownCloseUp !== null ? spots[shownCloseUp] : null

  return (
    <div className="relative w-full select-none overflow-hidden" style={{ height: layout.height, background: '#070d0b' }}>
      <div ref={mountRef} className="absolute inset-0" />
      {/* the collection's name, like a film's title card */}
      <div className={`pointer-events-none absolute left-0 top-0 p-[clamp(14px,2.4vw,26px)] transition-opacity duration-500 ${shownCloseUp !== null ? 'opacity-0' : 'opacity-100'}`}>
        <div className="pinbook-serif text-[clamp(0.5625rem,1vw,0.6875rem)] uppercase tracking-[0.42em] text-[#d9b46a]/65">{scene.name}</div>
        <div className="pinbook-serif mt-1 text-[clamp(1.05rem,2.3vw,1.75rem)] font-bold leading-tight bg-gradient-to-b from-[#f7e0a0] via-[#d6a84c] to-[#a87a2c] bg-clip-text text-transparent [filter:drop-shadow(0_2px_6px_rgba(0,0,0,0.6))]">
          {ownerTitle}
        </div>
      </div>
      {/* the 2D art of each pin, for pins with no picture or model (their 3D stand-in's face) */}
      <div ref={artRef} className="absolute -left-[9999px] top-0" aria-hidden>
        {spots.map((s, i) => s.kind === 'pin' ? <div key={s.key} data-spot={i}><BadgePin art={s.def.art} size={100} /></div> : null)}
      </div>
      {/* one invisible button over each spot: click, hover and keyboard focus */}
      {/* The loading screen: every pin built and on the GPU before the show starts, so the lights coming
          up and the pins rising in run smoothly (the spinner and bar are CSS, so they keep moving while
          a pin is being built) */}
      <div aria-hidden={ready} className={`absolute inset-0 grid place-items-center transition-opacity duration-700 ${ready ? 'pointer-events-none opacity-0' : 'opacity-100'}`} style={{ background: '#070d0b' }}>
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="h-9 w-9 animate-spin rounded-full border-2 border-[#d9b46a]/20 border-t-[#d9b46a]" />
          <div className="pinbook-serif text-[0.6875rem] uppercase tracking-[0.36em] text-[#d9b46a]/75">Lighting the gallery</div>
          <div className="h-[3px] w-40 overflow-hidden rounded-full bg-[#d9b46a]/15">
            <div className="h-full w-full origin-left rounded-full bg-[#d9b46a]/80 transition-transform duration-300 ease-out"
              style={{ transform: `scaleX(${load && load.total ? Math.max(0.06, load.done / load.total) : 0.06})` }} />
          </div>
        </div>
      </div>
      {ready && shownCloseUp === null && rects.map((r, i) => {
        const s = spots[i]
        if (!s || (s.kind !== 'pin' && !s.onClick)) return null
        return (
          <button
            key={s.key}
            type="button"
            aria-label={s.label}
            title={s.label}
            onClick={() => {
              const now = spotsRef.current[i]
              if (now?.kind === 'pin') { setFocused(null); stageRef.current?.hover(i, false); setCloseUp(i) } else now?.onClick?.()
            }}
            onPointerEnter={(e) => { if (e.pointerType === 'mouse') stageRef.current?.hover(i, true) }}
            onPointerLeave={() => stageRef.current?.hover(i, false)}
            onFocus={() => { setFocused(i); stageRef.current?.hover(i, true) }}
            onBlur={() => { setFocused(null); stageRef.current?.hover(i, false) }}
            className="absolute rounded-xl outline-none cursor-pointer"
            style={{
              left: r.left, top: r.top, width: r.width, height: r.height,
              boxShadow: focused === i ? '0 0 0 2px rgba(217,180,106,0.85)' : undefined,
            }}
          />
        )
      })}
      {/* The close-up: click anywhere (or Esc) to fly back out; ‹ › (or the arrow keys) to the next pin */}
      {close?.kind === 'pin' && (
        <>
          <button type="button" aria-label="Back to the whole gallery" onClick={() => setCloseUp(null)} className="absolute inset-0 cursor-zoom-out" />
          <button type="button" onClick={() => setCloseUp(null)}
            className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-black/45 px-3 py-1.5 text-xs font-semibold text-[#f1dfb6] ring-1 ring-[#d9b46a]/30 backdrop-blur-sm hover:bg-black/65 animate-[galleryFade_0.5s_ease-out_0.35s_both]">
            <X className="h-3.5 w-3.5" /> Back
          </button>
          <div key={close.key} className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center p-[clamp(10px,2vw,20px)] animate-[galleryFade_0.6s_ease-out_0.45s_both]">
            <div className="pointer-events-auto flex max-w-full items-center gap-1 rounded-2xl bg-black/55 p-1.5 ring-1 ring-[#d9b46a]/25 backdrop-blur-md">
              {pinSpots.length > 1 && (
                <button type="button" aria-label="Previous pin" onClick={() => step(-1)} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[#f1dfb6] hover:bg-white/10">
                  <ChevronLeft className="h-5 w-5" />
                </button>
              )}
              <div className="min-w-0 px-2 text-center">
                <div className="pinbook-serif truncate text-sm font-bold text-[#f3dc9f] sm:text-base">{close.def.name}</div>
                <div className="whitespace-nowrap text-[0.6875rem] uppercase tracking-[0.2em] text-[#d9b46a]/70">
                  {close.earnedAt ? `Earned ${new Date(close.earnedAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}` : 'Haven Badge'}
                </div>
              </div>
              <button type="button" onClick={close.onInspect} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#d9b46a]/15 px-3 text-xs font-semibold text-[#f3dc9f] hover:bg-[#d9b46a]/25">
                <Box className="h-4 w-4" /> <span className="hidden sm:inline">View in 3D</span>
              </button>
              {close.onChange && (
                <button type="button" onClick={close.onChange} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-[#f1dfb6]/85 hover:bg-white/10">
                  <Pencil className="h-4 w-4" /> <span className="hidden sm:inline">Change</span>
                </button>
              )}
              {pinSpots.length > 1 && (
                <button type="button" aria-label="Next pin" onClick={() => step(1)} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[#f1dfb6] hover:bg-white/10">
                  <ChevronRight className="h-5 w-5" />
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}

// ── The three.js stage ──────────────────────────────────────────────────────────────────────────────

/** What stands on a plinth — two spots with the same key look the same */
function spotContentKey(s: GallerySpot) {
  return s.kind === 'pin' ? `pin:${s.def.id}/${s.tier}/${s.earnedAt ?? ''}` : s.kind
}

/** The opening: every pin is built and sent to the GPU behind the loading screen first, then the lights
 *  come up and the pins rise in — nothing heavy runs during that animation, so it's smooth */
type GalleryLoad = { done: number; total: number; ready: boolean }

interface Stage {
  setSpots: (spots: GallerySpot[]) => void
  /** Fly the camera in to this spot's pin, or back out to the whole gallery (null) */
  focus: (i: number | null) => void
  hover: (i: number, on: boolean) => void
  setPaused: (p: boolean) => void
  /** Locations' look sliders, live */
  setLook: (l: SceneLook) => void
  /** A still of the frame, as WebP */
  snapshot: () => Promise<Blob | null>
  dispose: () => void
}

const COARSE = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches
const REDUCED = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

// Before the glow: a polished pin's hottest glints can overflow the half-float frame to infinity, and
// the glow's blur then smeared that (as NaN) over the whole picture — it came out black. Clamped here.
const ClampShader = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0);
      gl_FragColor = vec4(clamp(c.rgb, 0.0, 12.0), c.a);
    }`,
}

// The last touch, over the finished frame: a vignette and a fine, moving film grain
const FilmShader = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null }, time: { value: 0 }, vignette: { value: 0.62 }, grain: { value: 0.035 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time; uniform float vignette; uniform float grain;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 d = (vUv - 0.5) * vec2(1.15, 1.0);
      float v = smoothstep(0.92, 0.28, length(d));
      c.rgb *= mix(1.0 - vignette, 1.0, v);
      c.rgb += (hash(vUv * 1000.0 + fract(time) * 17.0) - 0.5) * grain;
      gl_FragColor = c;
    }`,
}

function createStage(
  mount: HTMLDivElement,
  spots: GallerySpot[],
  layout: GalleryLayout,
  artHost: HTMLDivElement | null,
  onRects: (r: Array<{ left: number; top: number; width: number; height: number }>) => void,
  onLoad: (l: GalleryLoad) => void,
  maker: RoomMaker,
  lookOverride?: SceneLook,
): Stage {
  const dpr = Math.min(window.devicePixelRatio, COARSE ? 1.5 : 2)
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' })
  renderer.setPixelRatio(dpr)
  renderer.setSize(mount.clientWidth, mount.clientHeight)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.outputColorSpace = THREE.SRGBColorSpace
  // No shadow maps: each shadow-casting spotlight takes a texture slot in every lit material, and with
  // the relief pins' own maps eight of them went past the GPU's 16 (the pins failed to draw). Each pin
  // casts a soft painted shadow on its plinth instead.
  renderer.domElement.style.display = 'block'
  mount.appendChild(renderer.domElement)
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy())

  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  // A little studio reflection for the brass, the black marble and the pins' metal
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04, 0.1, 100, { size: 256 }).texture
  scene.environment = envTex

  const disposables: Array<{ dispose: () => void }> = [envTex, pmrem]
  const track = <T extends { dispose: () => void }>(x: T) => { disposables.push(x); return x }

  // ── Light: the pins' main light is a soft key from the right, low and to the front, in every room:
  // it rakes across the relief so the sculpting reads, and the foil catches it as each pin sways —
  // rather than a hot spot from straight above (too harsh, 2026-11-30). A faint fill from the left keeps
  // the shadow side from going black. The room adds its own (rims, sky, candles…).
  const key = new THREE.DirectionalLight(0xfff0dc, 1.6)
  key.position.set(6, 2.6, 4.5)
  const fill = new THREE.DirectionalLight(0xc8d4ff, 0.28)
  fill.position.set(-5, 1.5, 4)
  scene.add(key, fill)

  // ── The room (lib/galleryScenes.ts → ./rooms): everything around the pins, and the look ──────────
  const { cols, rows } = layout
  const room = maker.build({ scene, renderer, aniso, track, count: spots.length, cols, rows,
    locked: spots.map((s) => s.kind === 'locked'), coarse: COARSE, reduced: REDUCED })
  // The scene's look: the room's own, with Locations' sliders over it (scene.look)
  const roomLook: RoomLook = { ...room.look, ...stripUndefined(lookOverride ?? {}) }
  const plinths = lookOverride?.plinths ?? room.plinths
  renderer.toneMappingExposure = roomLook.exposure
  renderer.setClearColor(roomLook.background)
  scene.background = new THREE.Color(roomLook.background)
  if (roomLook.fog) scene.fog = new THREE.Fog(roomLook.background, 9, 24)
  scene.environmentIntensity = roomLook.env
  key.intensity = roomLook.key
  key.visible = !room.ownsKey // a scene file with its own LIGHT_KEY
  // How high a pin floats over its spot: on a plinth, or (a room with its own pedestals) right at it
  const LIFT = plinths ? PLINTH_H + PIN_GAP : 0
  const rigs: SpotRig[] = spots.map((spot, i) => {
    const at = room.spots[i] ?? new THREE.Vector3(i * 1.6, 0, 0)
    return {
      spot,
      index: i,
      base: new THREE.Group(),
      x: at.x,
      y: at.y,
      z: at.z,
      pinHolder: new THREE.Group(),
      pin: null, pinScale: 1, pinH: PIN_SIZE * 0.9, pinW: PIN_SIZE * 0.9, appear: 0, hover: 0, hovered: false,
      phase: i * 1.37, angle: 0, sway: 0,
      light: null, lightBase: 0, beam: null, shadow: null, plus: null, ring: null, halo: null,
      content: [], contentJunk: [], gen: 0,
    }
  })

  // ── Shared textures ─────────────────────────────────────────────────────────────────────────────
  const shadowTex = track(radialTexture([[0, 'rgba(0,0,0,0.85)'], [0.5, 'rgba(0,0,0,0.35)'], [1, 'rgba(0,0,0,0)']]))
  const marbleTex = track(blackMarbleTexture())
  marbleTex.anisotropy = aniso

  const brass = track(new THREE.MeshStandardMaterial({ color: 0xc59a45, metalness: 1, roughness: 0.26 }))
  // ── Plinths and their lights ───────────────────────────────────────────────────────────────────
  const marble = room.plinthMaterials?.body ?? track(new THREE.MeshPhysicalMaterial({ map: marbleTex, roughness: 0.2, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.12, envMapIntensity: 0.9 }))
  const trimMat = room.plinthMaterials?.trim ?? brass
  const baseGeo = track(new RoundedBoxGeometry(0.86, 0.1, 0.86, 3, 0.02))
  const shaftGeo = track(new RoundedBoxGeometry(0.72, PLINTH_H - 0.1 - 0.07, 0.72, 3, 0.018))
  const capGeo = track(new RoundedBoxGeometry(0.84, 0.07, 0.84, 3, 0.018))
  const trimGeo = track(new THREE.BoxGeometry(0.74, 0.014, 0.74))
  const beamGeo = track(new THREE.CylinderGeometry(0.03, 0.5, 1, 36, 1, true))
  beamGeo.translate(0, -0.5, 0) // hangs from its top
  const quad = track(new THREE.PlaneGeometry(1, 1))
  const down = new THREE.Vector3(0, -1, 0)

  for (const r of rigs) {
    const locked = r.spot.kind === 'locked'
    const g = r.base
    g.position.set(r.x, r.y, r.z)
    // which way the pin faces (a scene file's PIN_n null)
    const turn = room.spotTurns?.[r.index]
    if (turn) g.quaternion.copy(turn)
    scene.add(g)
    g.updateMatrixWorld(true)
    if (plinths) {
      const base = new THREE.Mesh(baseGeo, marble); base.position.y = 0.05
      const shaft = new THREE.Mesh(shaftGeo, marble); shaft.position.y = 0.1 + (PLINTH_H - 0.17) / 2
      const cap = new THREE.Mesh(capGeo, marble); cap.position.y = PLINTH_H - 0.035
      const trim = new THREE.Mesh(trimGeo, trimMat); trim.position.y = PLINTH_H - 0.075
      g.add(base, shaft, cap, trim)
    }

    r.pinHolder.position.y = LIFT
    g.add(r.pinHolder)

    if (!locked && !room.litSpots?.[r.index]) {
      // The spotlight: high in front (of the way the pin faces), aimed at where the pin floats
      const aim = g.localToWorld(new THREE.Vector3(0, LIFT + PIN_SIZE * 0.42, 0))
      const from = g.localToWorld(new THREE.Vector3(r.x * 0.05, LIFT + PIN_SIZE * 0.42 + 3.2, 1.7))
      // (its strength, and the beam's, are set by what stands on the plinth — dressSpot)
      const light = new THREE.SpotLight(roomLook.spotColor, 0, 5.2, 0.3, 0.8, 2) // reaches its own pin, not the row behind
      light.position.copy(from)
      light.target.position.copy(aim)
      scene.add(light, light.target)
      r.light = light
      // the beam you can see in the haze
      if (roomLook.beams) {
        const beamMat = track(beamMaterial(roomLook.spotColor, 0.07))
        const beam = new THREE.Mesh(beamGeo, beamMat)
        const dir = aim.clone().sub(from)
        const len = dir.length() + 0.9
        beam.position.copy(from)
        beam.quaternion.setFromUnitVectors(down, dir.normalize())
        beam.scale.set(1, len, 1)
        scene.add(beam)
        r.beam = beamMat
      }
    }
    r.halo = room.halos?.[r.index] ?? null

    if (locked && plinths) g.add(velvetRope(brass, track))
  }

  // ── What stands on each plinth: built per spot, and swapped on its own when that spot changes ──
  const ringTex = track(ringTexture())
  const plusTex = track(plusTexture())
  const plaqueGeo = track(new THREE.PlaneGeometry(0.54, 0.54 / 2.6))
  const fontReady = engravedFont()
  // Pins taken off a plinth during a swap, kept for a moment in case they're moving to another spot
  const spare = new Map<string, { wrap: THREE.Object3D; scale: number; h: number; w: number }>()

  function undressSpot(r: SpotRig) {
    r.gen++
    for (const o of r.content) o.removeFromParent()
    r.content = []
    r.contentJunk.forEach((d) => d.dispose())
    r.contentJunk = []
    if (r.pin) {
      r.pin.removeFromParent()
      const s = r.spot
      if (s.kind === 'pin' && r.appear >= 1) spare.set(`${s.def.id}/${s.tier}`, { wrap: r.pin, scale: r.pinScale, h: r.pinH, w: r.pinW })
      else disposeObject(r.pin)
    }
    r.pin = null; r.shadow = null; r.plus = null; r.ring = null
    r.pinScale = 1; r.pinH = PIN_SIZE * 0.9; r.pinW = PIN_SIZE * 0.9; r.appear = 0
  }

  function dressSpot(r: SpotRig) {
    const gen = r.gen
    const s = r.spot
    const junk = <T extends { dispose: () => void }>(x: T) => { r.contentJunk.push(x); return x }
    const empty = s.kind === 'empty'
    r.lightBase = roomLook.spotPower * (empty ? 0.32 : 1)
    if (r.beam) r.beam.userData.base = empty ? 0.03 : 0.07
    if (r.halo) r.halo.opacity = empty ? 0.035 : 0.09

    if (s.kind === 'pin' && plinths) {
      const sh = new THREE.Mesh(quad, junk(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0, depthWrite: false })))
      sh.rotation.x = -Math.PI / 2
      sh.position.y = PLINTH_H + 0.004
      r.base.add(sh)
      r.content.push(sh)
      r.shadow = sh
    }
    if (s.kind === 'pin') {
      // moving from another spot: the pin already built there, no rebuild
      const moved = spare.get(`${s.def.id}/${s.tier}`)
      if (moved) {
        spare.delete(`${s.def.id}/${s.tier}`)
        r.pin = moved.wrap; r.pinScale = moved.scale; r.pinH = moved.h; r.pinW = moved.w; r.appear = 0.0001
        r.pinHolder.add(moved.wrap)
      } else queuePin(r)
    } else if (empty) {
      // an empty spot: a faint gold ring on the plinth top and a + floating where a pin would be
      const ring = new THREE.Mesh(quad, junk(new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false })))
      ring.rotation.x = -Math.PI / 2
      ring.scale.set(0.62, 0.62, 1)
      ring.position.y = LIFT - PIN_GAP + 0.005
      ring.visible = plinths
      r.base.add(ring)
      r.ring = ring
      const plus = new THREE.Mesh(quad, junk(new THREE.MeshBasicMaterial({ map: plusTex, transparent: true, opacity: 0.45, depthWrite: false, toneMapped: false })))
      plus.scale.set(0.44, 0.44, 1)
      plus.position.y = 0.5
      r.pinHolder.add(plus)
      r.plus = plus
      r.content.push(ring, plus)
    }

    // A brass plaque on the plinth's front, engraved (drawn once the engraved font is in)
    if (plinths) fontReady.then((font) => {
      if (disposed || r.gen !== gen) return
      const text = s.kind === 'pin'
        ? { name: s.def.name, sub: s.earnedAt ? `Earned ${new Date(s.earnedAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}` : 'Haven Badge', crown: false }
        : empty ? { name: 'Add a pin', sub: 'Empty spot', crown: false } : { name: 'Premium spot', sub: 'Haven Premium', crown: true }
      const tex = junk(plaqueTexture(text.name, text.sub, font, text.crown))
      tex.anisotropy = aniso
      const plaque = new THREE.Mesh(plaqueGeo, junk(new THREE.MeshStandardMaterial({ map: tex, metalness: 0.8, roughness: 0.34, envMapIntensity: 1.3 })))
      plaque.position.set(0, PLINTH_H * 0.6, 0.36 + 0.004)
      r.base.add(plaque)
      r.content.push(plaque)
      invalidate()
    })
  }

  // ── Camera: low and close, the pins filling the frame, the plinths falling away below ───────────
  const camera = new THREE.PerspectiveCamera(COARSE ? 32 : 28, mount.clientWidth / mount.clientHeight, 0.1, 60)
  const keyPoints: THREE.Vector3[] = []
  // the lowest part of a spot to keep in frame: the plinth's plaque, or just under a floating pin
  const FOOT = plinths ? PLINTH_H * 0.42 : -0.15
  for (const r of rigs) {
    const top = r.y + LIFT + PIN_SIZE * 1.12
    keyPoints.push(new THREE.Vector3(r.x - 0.7, top, r.z), new THREE.Vector3(r.x + 0.7, top, r.z),
      new THREE.Vector3(r.x - 0.45, r.y + FOOT, r.z + 0.4), new THREE.Vector3(r.x + 0.45, r.y + FOOT, r.z + 0.4))
  }
  // ── The camera, as poses: where it is, which way it looks, its lens. Without a scene file's cameras it
  // frames the spots itself (fit); with them (rooms/glb.ts) it follows CAM_MAIN, opens on CAM_INTRO, and
  // flies each CAM_PIN_n forwards in and backwards out. A click on a pin flies in; a click anywhere, out.
  const shots = room.shots
  const autoHome = newPose()         // the whole gallery, framed by fit()
  const UP = new THREE.Vector3(0, 1, 0), m4 = new THREE.Matrix4(), tmpV = new THREE.Vector3()
  function lookPose(out: CamPose, pos: THREE.Vector3, target: THREE.Vector3, fov: number) {
    out.pos.copy(pos)
    out.quat.setFromRotationMatrix(m4.lookAt(pos, target, UP))
    out.fov = fov
    out.focus = pos.distanceTo(target)
    out.fstop = 0
    return out
  }
  function mixPose(out: CamPose, a: CamPose, b: CamPose, w: number) {
    out.pos.lerpVectors(a.pos, b.pos, w)
    out.quat.slerpQuaternions(a.quat, b.quat, w)
    out.fov = a.fov + (b.fov - a.fov) * w
    out.focus = a.focus + (b.focus - a.focus) * w
    out.fstop = a.fstop + (b.fstop - a.fstop) * w
    return out
  }
  const copyPose = (out: CamPose, a: CamPose) => mixPose(out, a, a, 0)
  let focusAt: number | null = null
  let focusAmt = 0                  // eased 0 → 1: the other spotlights dim while one pin is close up
  let shotAspect: number | null = null
  const CLOSE_DIR = new THREE.Vector3(0, Math.sin(THREE.MathUtils.degToRad(6)), Math.cos(THREE.MathUtils.degToRad(6)))
  const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
  const smooth = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x) }
  const BASE_FOV = COARSE ? 32 : 28

  /** The overview, now (CAM_MAIN loops on the gallery's clock) */
  let mainT = 0
  function mainPose(out: CamPose) {
    if (shots?.main) { shots.main.sample(shots.main.duration > 0 ? mainT % shots.main.duration : 0, out); shotAspect = shots.main.aspect }
    else { copyPose(out, autoHome); shotAspect = null }
    return out
  }
  /** Close up on spot i, settled: its CAM_PIN's last frame, or framed by the gallery */
  function pinPose(out: CamPose, i: number) {
    const shot = shots?.pins[i]
    if (shot) { shot.sample(shot.duration, out); shotAspect = shot.aspect; return out }
    const r = rigs[i]
    // the pin fills ~60% of the frame, a touch above centre (the name bar sits below it)
    const tanV = Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2))
    const d = Math.max(r.pinH / 0.6 / 2 / tanV, r.pinW / 0.6 / 2 / (tanV * camera.aspect))
    const target = r.base.localToWorld(tmpV.set(0, LIFT + r.pinH * 0.5 + 0.08 - r.pinH * 0.1, 0)).clone()
    const dir = CLOSE_DIR.clone().applyQuaternion(r.base.quaternion)
    shotAspect = null
    return lookPose(out, target.clone().addScaledVector(dir, d), target, BASE_FOV)
  }

  // What the camera is doing: the opening shot, a flight, or holding (the overview or a close-up)
  type Flight = { to: number | null; from: number | null; start: CamPose; t: number; track: ShotTrack | null }
  let flight: Flight | null = null
  let intro: { t: number } | null = null
  const pose = newPose(), pa = newPose(), pb = newPose()
  const BLEND_IN = 0.45, BLEND_OUT = 0.6, GLIDE = 1.15, INTRO_HANDOFF = 0.9
  function flightLength(f: Flight) {
    if (REDUCED) return 0
    if (!f.track || f.track.duration <= 0) return GLIDE
    return f.to !== null ? f.track.duration : f.track.duration + BLEND_OUT
  }
  /** Where the camera is this frame */
  function currentPose(out: CamPose) {
    if (intro && shots?.intro) {
      const d = shots.intro.duration
      if (intro.t < d) { shots.intro.sample(intro.t, out); shotAspect = shots.intro.aspect; return out }
      shots.intro.sample(d, pa)
      return mixPose(out, pa, mainPose(pb), smooth((intro.t - d) / INTRO_HANDOFF))
    }
    const f = flight
    if (f) {
      const tr = f.track
      if (tr && tr.duration > 0) {
        if (f.to !== null) {
          // flying in along CAM_PIN_n, eased in from wherever the camera was
          tr.sample(Math.min(f.t, tr.duration), pa)
          shotAspect = tr.aspect
          return mixPose(out, f.start, pa, smooth(f.t / BLEND_IN))
        }
        // flying out: CAM_PIN_n backwards, then settling onto the overview
        if (f.t < tr.duration) {
          tr.sample(tr.duration - f.t, pa)
          shotAspect = tr.aspect
          return mixPose(out, f.start, pa, smooth(f.t / 0.25))
        }
        tr.sample(0, pa)
        return mixPose(out, pa, mainPose(pb), smooth((f.t - tr.duration) / BLEND_OUT))
      }
      // no baked move: a smooth glide
      const target = f.to !== null ? pinPose(pb, f.to) : mainPose(pb)
      return mixPose(out, f.start, target, easeInOut(Math.min(1, f.t / GLIDE)))
    }
    return focusAt !== null ? pinPose(out, focusAt) : mainPose(out)
  }
  let lastFov = -1
  /** Put the camera on this frame's pose (a narrower screen than the shot was framed for keeps its width) */
  function updateCamera(dt: number): boolean {
    let moving = false
    if (intro) {
      intro.t += dt
      moving = true
      if (!shots?.intro || intro.t >= shots.intro.duration + INTRO_HANDOFF) { intro = null; reportRects() }
    }
    if (flight) {
      flight.t += dt
      moving = true
      if (flight.t >= flightLength(flight)) {
        const home = flight.to === null
        flight = null
        if (home) reportRects()
      }
    }
    if (shots?.main && shots.main.duration > 0 && focusAt === null) { mainT += dt; moving = true }
    currentPose(pose)
    camera.position.copy(pose.pos)
    camera.quaternion.copy(pose.quat)
    let fov = pose.fov
    if (shotAspect && camera.aspect < shotAspect) {
      const h = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fov) / 2) * shotAspect)
      fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(h / 2) / camera.aspect))
    }
    if (Math.abs(fov - lastFov) > 1e-3) { camera.fov = fov; camera.updateProjectionMatrix(); lastFov = fov }
    camera.updateMatrixWorld()
    if (bokeh) {
      // depth of field from the lens null: focus on the pin unless the lens says where
      const on = pose.fstop > 0
      bokeh.enabled = on
      if (on) {
        const pinAt = focusAt !== null ? rigs[focusAt]?.base.getWorldPosition(tmpV) : null
        const focusDist = pose.focus > 0 ? pose.focus : pinAt ? camera.position.distanceTo(pinAt) : 6
        const fmm = 12 / Math.tan(THREE.MathUtils.degToRad(pose.fov) / 2)
        ;(bokeh.uniforms as Record<string, { value: number }>).focus.value = focusDist
        ;(bokeh.uniforms as Record<string, { value: number }>).aperture.value = Math.min(0.03, (fmm / 1000) ** 2 / (pose.fstop * Math.max(0.5, focusDist)) / 0.024)
      }
    }
    // an overview that moves: the click areas follow it, a few times a second
    if (moving && !flight && !intro && focusAt === null) { rectsClock += dt; if (rectsClock > 0.25) { rectsClock = 0; reportRects() } }
    return moving
  }
  let rectsClock = 0
  function focus(i: number | null) {
    if (i === focusAt || (i !== null && !rigs[i])) return
    const start = currentPose(newPose())
    const from = focusAt
    // a baked flight only from the overview in, or from a close-up out — pin to pin is a straight glide
    const track = i !== null ? (from === null ? shots?.pins[i] ?? null : null) : from !== null ? shots?.pins[from] ?? null : null
    flight = { to: i, from, start, t: 0, track }
    intro = null
    focusAt = i
    if (i !== null) for (const r of rigs) r.hovered = false
    room.onFocus?.(i)
    invalidate()
  }

  // room at the top for the title card
  const TOP = 0.7, BOTTOM = -1.0, SIDE = 0.97
  const fit = () => {
    const w = mount.clientWidth, h = mount.clientHeight
    camera.aspect = w / h
    camera.fov = BASE_FOV
    camera.updateProjectionMatrix()
    const pitch = THREE.MathUtils.degToRad(10)
    const dir = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch))
    const target = new THREE.Box3().setFromPoints(keyPoints).getCenter(new THREE.Vector3())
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
    const fits = (m: ReturnType<typeof measure>) => m.minX >= -SIDE && m.maxX <= SIDE && m.minY >= BOTTOM && m.maxY <= TOP
    const nearest = () => { let lo = 1.5, hi = 60; for (let k = 0; k < 32; k++) { const mid = (lo + hi) / 2; if (fits(measure(mid))) hi = mid; else lo = mid } return hi }
    // nudge the aim so the content sits between TOP and BOTTOM, then come as close as it allows
    for (let pass = 0; pass < 4; pass++) {
      const d = nearest()
      const m = measure(d)
      const off = (m.minY + m.maxY) / 2 - (TOP + BOTTOM) / 2
      target.y += off * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * d
    }
    const dist = nearest()
    measure(dist)
    lookPose(autoHome, camera.position, target, BASE_FOV)
    camera.fov = BASE_FOV; camera.updateProjectionMatrix(); lastFov = -1
    updateCamera(0)
    // the haze starts just behind the front row however far the camera had to stand back
    const fog = scene.fog as THREE.Fog | null // (a room may have none)
    // (with the scene's own overview camera: measured from there)
    const fogDist = shots?.main ? Math.max(2, mainPose(newPose()).pos.distanceTo(new THREE.Box3().setFromPoints(keyPoints).getCenter(new THREE.Vector3()))) : dist
    if (fog) { fog.near = fogDist * 1.0; fog.far = fogDist * 2.6 }
    reportRects()
  }

  // The screen box of each spot (its pin and the top of its plinth) for the click buttons over it
  function reportRects() {
    if (focusAt !== null || flight || intro) return // the buttons are hidden in a close-up; sent once home again
    const w = mount.clientWidth, h = mount.clientHeight
    const v = new THREE.Vector3()
    onRects(rigs.map((r) => {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
      const top = LIFT + r.pinH + 0.04
      for (const [dx, dy, dz] of [[-0.45, FOOT, 0.4], [0.45, FOOT, 0.4], [-0.62, top, 0], [0.62, top, 0]]) {
        v.set(r.x + dx, r.y + dy, r.z + dz).project(camera)
        const sx = (v.x + 1) / 2 * w, sy = (1 - v.y) / 2 * h
        minX = Math.min(minX, sx); maxX = Math.max(maxX, sx); minY = Math.min(minY, sy); maxY = Math.max(maxY, sy)
      }
      return { left: minX, top: Math.max(0, minY), width: maxX - minX, height: Math.min(h, maxY) - Math.max(0, minY) }
    }))
  }

  // ── Post: a soft glow on the brightest highlights, then the vignette and grain ──────────────────
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: COARSE ? 2 : 4 })
  const composer = new EffectComposer(renderer, rt)
  composer.setPixelRatio(dpr)
  composer.setSize(mount.clientWidth, mount.clientHeight)
  composer.addPass(new RenderPass(scene, camera))
  // Depth of field — only for a scene whose lens nulls give an f-stop, and not on phones (it draws the
  // scene a second time)
  const bokeh = shots?.dof && !COARSE ? new BokehPass(scene, camera, { focus: 6, aperture: 0, maxblur: 0.012 }) : null
  if (bokeh) { bokeh.enabled = false; composer.addPass(bokeh) }
  const clampPass = new ShaderPass(ClampShader)
  composer.addPass(clampPass)
  const bloom = new UnrealBloomPass(new THREE.Vector2(mount.clientWidth / 2, mount.clientHeight / 2), ...roomLook.bloom)
  composer.addPass(bloom)
  composer.addPass(new OutputPass())
  const film = new ShaderPass(FilmShader)
  film.uniforms.vignette.value = roomLook.vignette
  film.uniforms.grain.value = roomLook.grain
  composer.addPass(film)

  // ── The pins: built one at a time, front row first ─────────────────────────────────────────────
  let disposed = false
  const queue: Array<{ r: SpotRig; gen: number }> = []
  let building = false
  function queuePin(r: SpotRig) {
    if (r.spot.kind === 'pin') prefetchPin(r.spot.def, r.spot.tier) // its pictures start downloading now
    queue.push({ r, gen: r.gen })
    if (!building) void buildPins()
  }
  // The opening's progress: the pins to build before the gallery shows
  let ready = false
  const firstTotal = rigs.filter((r) => r.spot.kind === 'pin').length
  let firstDone = 0
  async function buildPins() {
    building = true
    while (queue.length && !disposed) {
      queue.sort((a, b) => b.r.z - a.r.z || a.r.x - b.r.x)
      const { r, gen } = queue.shift()!
      const s = r.spot
      if (!ready) onLoad({ done: Math.min(firstTotal, firstDone++), total: firstTotal, ready: false })
      if (r.gen !== gen || s.kind !== 'pin') continue // changed again before its turn
      const svg = artHost?.querySelector(`[data-spot="${r.index}"] svg`) as SVGSVGElement | null
      let obj: THREE.Object3D | null = null
      try {
        // the lighter mesh: at a plinth's distance the fine one is a million vertices nobody sees
        obj = await buildPinObject(s.def, s.tier, aniso, svg, { light: true })
      } catch (e) {
        console.warn(`Pin gallery: ${s.def.id} couldn't be built in 3D — showing its stand-in`, e)
        try { if (svg) obj = buildStandIn(await svgToCanvas(svg)).group } catch { /* nothing to show */ }
      }
      if (!obj) continue
      // gone, or this spot changed again while it was building
      if (disposed || r.gen !== gen) { disposeObject(obj); continue }
      shrinkTextures(obj, COARSE ? 512 : 1024)
      // No see-through clear gems here: three.js's transmission pass came out black on these pins at
      // random in a room like this, and it costs a whole extra render of the scene every frame. At a
      // plinth's distance they read the same; the inspect view keeps the real glass.
      obj.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (!mesh.isMesh) return
        const m = mesh.material as THREE.MeshPhysicalMaterial
        if (m && 'transmission' in m && m.transmission > 0) { m.transmission = 0; m.needsUpdate = true }
      })
      // centred, and sized like the pin book (each badge's Display size, pinDrawSize)
      const box = new THREE.Box3().setFromObject(obj)
      const size = box.getSize(new THREE.Vector3())
      const centre = box.getCenter(new THREE.Vector3())
      const k = (PIN_SIZE * Math.min(1.2, pinDrawSize(s.def, 1))) / Math.max(size.x, size.y, 0.01)
      const wrap = new THREE.Group()
      obj.position.sub(centre)
      wrap.add(obj)
      r.pinScale = k
      wrap.scale.setScalar(0.0001)
      r.pinH = size.y * k
      r.pinW = size.x * k
      wrap.position.y = r.pinH / 2
      // a layered badge that moves (lib/pinScene.ts): posed every frame (frame())
      if (obj.userData.moves) wrap.userData.animate = obj.userData.animate
      r.pin = wrap
      r.pinHolder.add(wrap)
      if (!ready) {
        r.appear = 0 // shown in the opening, all together (reveal)
        await new Promise((res) => setTimeout(res, 0)) // let the loading screen update
        continue
      }
      // a pin placed later: onto the GPU now, so its first frames rising in don't stutter
      warm(wrap)
      r.appear = 0.0001
      reportRects()
      invalidate()
    }
    building = false
    if (!ready && !disposed) await reveal()
  }

  // Shaders compiled and every texture and mesh sent to the GPU, while nothing is moving
  function warm(obj?: THREE.Object3D) {
    renderer.compile(scene, camera)
    const seen = new Set<THREE.Texture>()
    const send = (t: unknown) => { if (t instanceof THREE.Texture && !seen.has(t)) { seen.add(t); renderer.initTexture(t) } }
    ;(obj ?? scene).traverse((o) => {
      const mats = (o as THREE.Mesh).material
      for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) Object.values(m).forEach(send)
      ;((o.userData.shaderTextures as (() => THREE.Texture[]) | undefined)?.() ?? []).forEach(send)
    })
    composer.render() // draws every mesh once (the pins still tiny): their geometry goes up now too
  }

  async function reveal() {
    warm()
    // one more frame for the GPU to catch up, then the show: the lights come up and the pins rise
    // in one after another, front row first
    await new Promise((res) => requestAnimationFrame(() => res(null)))
    if (disposed) return
    ready = true
    const showing = rigs.filter((r) => r.pin).sort((a, b) => b.z - a.z || a.x - b.x)
    showing.forEach((r, k) => { r.appear = REDUCED ? 1 : -(0.35 + k * 0.14) / APPEAR_S })
    onLoad({ done: firstTotal, total: firstTotal, ready: true })
    // the scene's own opening: its INTRO_ animations, and the CAM_INTRO shot
    room.onReveal?.()
    if (shots?.intro && !REDUCED) intro = { t: 0 }
    reportRects()
    clock.getDelta()
    invalidate()
  }

  function setSpots(next: GallerySpot[]) {
    const changed = rigs.filter((r) => next[r.index] && spotContentKey(next[r.index]) !== spotContentKey(r.spot))
    // take everything that changed off first (as it was), so a pin moving between two of them is reused
    for (const r of changed) undressSpot(r)
    for (const r of rigs) if (next[r.index]) r.spot = next[r.index]
    if (!changed.length) return
    for (const r of changed) dressSpot(r)
    for (const p of Array.from(spare.values())) disposeObject(p.wrap)
    spare.clear()
    reportRects()
    invalidate()
  }
  for (const r of rigs) dressSpot(r)

  // ── Animation ──────────────────────────────────────────────────────────────────────────────────
  const clock = new THREE.Clock()
  let raf = 0
  let onScreen = true
  let paused = false
  let settle = 2
  function invalidate() { settle = Math.max(settle, 2); kick() }
  // eases in from a standstill and out to one — no jump on the first frame (smootherstep)
  const easeInOut5 = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
  const lightsUp = { v: 0 } // the room's lights fade up when it first shows (after the loading screen)

  function frame() {
    raf = 0
    if (disposed || paused || !onScreen || !ready) return // (the loading screen is over it until ready)
    const dt = Math.min(clock.getDelta(), 0.05)
    const t = clock.elapsedTime
    let busy = !REDUCED
    if (lightsUp.v < 1) { lightsUp.v = REDUCED ? 1 : Math.min(1, lightsUp.v + dt / 1.4); busy = true }
    const up = lightsUp.v * lightsUp.v * (3 - 2 * lightsUp.v)
    // the camera: the opening shot, a flight in to a pin or back out, or a moving overview
    if (updateCamera(dt)) busy = true
    const wantFocus = focusAt === null ? 0 : 1
    focusAmt += (wantFocus - focusAmt) * Math.min(1, dt * 3)
    if (Math.abs(wantFocus - focusAmt) > 0.002) busy = true
    for (const r of rigs) {
      const close = focusAt === r.index
      const lit = r.hovered || close
      r.hover += ((lit ? 1 : 0) - r.hover) * Math.min(1, dt * 7)
      if (Math.abs((lit ? 1 : 0) - r.hover) > 0.002) busy = true
      const dim = close ? 1 : 1 - focusAmt * 0.65
      if (r.light) r.light.intensity = r.lightBase * up * (1 + r.hover * 0.6) * dim
      if (r.beam) r.beam.uniforms.opacity.value = (r.beam.userData.base ??= r.beam.uniforms.opacity.value) * up * (1 + r.hover * 0.8) * dim
      if (r.pin) {
        if (r.pin.userData.animate && !REDUCED) { r.pin.userData.animate(t); busy = true }
        if (r.appear < 1) { r.appear = Math.min(1, r.appear + dt / APPEAR_S); busy = true }
        // rising in: growing from nothing and up from a little lower, easing in from a standstill and
        // out to a stop — it used to start at 60% size, a visible pop on its first frame
        const shown = Math.max(0, r.appear)
        const a = REDUCED ? 1 : easeInOut5(shown)
        // swaying slowly side to side, its face always toward you; hovered, it turns square to you
        r.sway += dt * (r.hovered && !close ? 0 : 1)
        // close up, it turns slowly side to side so the foil catches the key light
        const want = REDUCED ? (close ? 0 : -0.28) : close ? Math.sin(t * 0.55) * 0.32 : r.hovered ? 0 : Math.sin(r.sway * (Math.PI * 2 / 10) + r.phase) * 0.55
        r.angle += (want - r.angle) * Math.min(1, dt * (r.hovered ? 5 : 3))
        const bob = REDUCED ? 0 : Math.sin(t * (Math.PI * 2 / 5) + r.phase) * 0.035
        const lift = bob + r.hover * 0.08 + (1 - easeInOut5(shown)) * -0.3
        r.pin.rotation.y = r.angle
        r.pin.position.y = r.pinH / 2 + lift
        r.pin.scale.setScalar(r.pinScale * Math.max(0.0001, a))
        if (r.shadow) {
          const height = PIN_GAP + lift + 0.05
          const s = 0.7 * (1.05 - height * 0.9)
          r.shadow.scale.set(s, s * 0.8, 1)
          ;(r.shadow.material as THREE.MeshBasicMaterial).opacity = 0.6 * Math.min(1, shown * 2) * (1.15 - height)
        }
      }
      if (r.plus) {
        r.plus.position.y = 0.5 + (REDUCED ? 0 : Math.sin(t * (Math.PI * 2 / 5) + r.phase) * 0.04) + r.hover * 0.05
        ;(r.plus.material as THREE.MeshBasicMaterial).opacity = (0.4 + r.hover * 0.5) * up
      }
      if (r.ring) {
        ;(r.ring.material as THREE.MeshBasicMaterial).opacity = ((REDUCED ? 0.4 : 0.34 + Math.sin(t * 2 + r.phase) * 0.1) + r.hover * 0.35) * up
        if (!REDUCED) r.ring.rotation.z = t * 0.12
      }
    }
    // the room's own motion: dust, vines, fireflies, a scene file's animations
    room.update?.(t, dt)
    if (room.animated) busy = true
    film.uniforms.time.value = t
    composer.render()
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
    composer.setSize(mount.clientWidth, mount.clientHeight)
    fit()
    invalidate()
  })
  ro.observe(mount)
  fit()
  invalidate()
  if (!building) void reveal() // no pins to build: straight to the show

  return {
    setSpots,
    focus,
    setLook(l) {
      const look: RoomLook = { ...room.look, ...stripUndefined(l) }
      renderer.toneMappingExposure = look.exposure
      renderer.setClearColor(look.background)
      ;(scene.background as THREE.Color).set(look.background)
      if (scene.fog) (scene.fog as THREE.Fog).color.set(look.background)
      scene.environmentIntensity = look.env
      key.intensity = look.key
      bloom.strength = look.bloom[0]; bloom.radius = look.bloom[1]; bloom.threshold = look.bloom[2]
      film.uniforms.vignette.value = look.vignette
      film.uniforms.grain.value = look.grain
      for (const r of rigs) {
        if (r.light) { r.light.color.set(look.spotColor); r.lightBase = look.spotPower * (r.spot.kind === 'empty' ? 0.32 : 1) }
      }
      invalidate()
    },
    snapshot() {
      // drawn and read in the same task, so the frame is still there to copy
      composer.render()
      return new Promise((res) => renderer.domElement.toBlob((b) => res(b), 'image/webp', 0.84))
    },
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
      room.dispose?.()
      for (const r of rigs) {
        if (r.pin) disposeObject(r.pin)
        r.contentJunk.forEach((d) => d.dispose())
      }
      disposables.forEach((d) => d.dispose())
      bloom.dispose()
      film.dispose()
      clampPass.dispose()
      composer.dispose()
      rt.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    },
  }
}

// Black marble with fine grey and gold veins
function blackMarbleTexture() {
  const S = 512
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')!
  const rand = rng(17)
  ctx.fillStyle = '#121212'
  ctx.fillRect(0, 0, S, S)
  for (let i = 0; i < 60; i++) {
    const x = rand() * S, y = rand() * S, r = 30 + rand() * 110
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, rand() > 0.5 ? 'rgba(40,40,42,0.5)' : 'rgba(6,6,6,0.5)')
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
        const nx = x + (rand() - 0.5) * 80, ny = y + 18 + rand() * 50
        ctx.quadraticCurveTo(x + (rand() - 0.5) * 60, (y + ny) / 2, nx, ny)
        x = nx; y = ny
      }
      ctx.stroke()
    }
  }
  ctx.filter = 'blur(1.4px)'
  vein('rgba(150,150,150,0.16)', 2.4, 6)
  ctx.filter = 'blur(0.5px)'
  vein('rgba(190,190,190,0.2)', 0.7, 9)
  vein('rgba(196,150,70,0.32)', 0.9, 5)
  ctx.filter = 'none'
  return canvasTex(c)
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
        // invisible near the lamp (so a front-row beam never veils the row behind), strongest just above the pin
        float fall = smoothstep(0.35, 0.8, vY) * smoothstep(1.0, 0.86, vY);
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
