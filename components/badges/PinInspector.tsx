'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { X, Lock, Check, Move3d } from 'lucide-react'
import { cn } from '@/lib/utils'
import { badgeTier, nextTier, toNextTier, TIER_NAMES, type BadgeDef } from '@/lib/badges'
import { badgeAsset } from '@/lib/badgeAssets'
import { BadgeCards, BadgeCardsIcon } from './BadgeCards'
import { BadgePin } from './BadgePin'
import { buildRelief, type ReliefLook } from './pinRelief'
import { addBackHardware, type PinBackId } from './pinBacks'
import { applyReliefNormalMap, buildScenePin, buildStandIn, disposeObject, geometryStats, loadPinModel, reliefArgs, svgToCanvas } from './pin3d'
import { pinFields, sceneOf, type LayerArt } from '@/lib/pinScene'
import { PolishingBar } from './pinInspectorLoader'
import { haptic } from '@/lib/nativeApp'

// Inspect a Haven Badge in 3D — drag to turn it over, scroll/pinch to zoom, like the pin inspect
// view in Counter-Strike. Opened by clicking a badge in the pin book. Loaded on demand (three.js
// only downloads when this opens).
//
// The pin is a real 3D model: a badge's `model` (.glb/.gltf, e.g. /badges/origins.glb) when it has
// one, otherwise a stand-in built here from the 2D art — a bevelled gold body, an enamel face
// (the art as its texture; rim reads as metal, the middle as glossy enamel), the star and ribbon
// raised in relief, and a back with an engraved back stamp, a post and a clutch.

// The pin itself is built in pin3d.ts (shared with the profile's Pin Display gallery).

export default function PinInspector({ def, earnedAt, progress, onClose, mystery = false, embedded = false, cardsFor, onStats }: {
  def: BadgeDef
  /** Show the card-and-i button (bottom right): the badge's cards (BadgeCards) — whose they are
   *  decides whether owned ones are marked */
  cardsFor?: { isMe: boolean }
  earnedAt?: number
  progress?: [number, number]
  onClose: () => void
  /** Just the turnable pin, filling its parent (no full-screen overlay, name or close button) —
   *  the Creator Studio's badge maker shows the creator's 3D pin this way */
  embedded?: boolean
  /** Not earned yet: the pin is shown as a pitch-black mystery shape — you can turn it over and
   *  see its silhouette against the light, but none of its design */
  mystery?: boolean
  /** Told the built pin's triangles and vertices (Relief Studio ADV's geometry readout) */
  onStats?: (s: { triangles: number; vertices: number }) => void
}) {
  // Which look: the collector's tier from their progress; no progress (the staff portal's preview) = Full
  const tier = progress ? badgeTier(def, progress) : 3
  const [cardsOpen, setCardsOpen] = useState(false)
  const cardsOpenRef = useRef(false)
  cardsOpenRef.current = cardsOpen
  const mountRef = useRef<HTMLDivElement>(null)
  const artRef = useRef<HTMLDivElement>(null)
  const api = useRef<StageApi | null>(null)
  const onStatsRef = useRef(onStats)
  onStatsRef.current = onStats
  const [loading, setLoading] = useState(true)
  // 0–1 while the pin is fetched and built; the pin stays hidden until it's completely ready, so
  // it never flashes up half-built
  const [prog, setProg] = useState(0)
  const [error, setError] = useState('')

  useEffect(() => { if (!embedded) haptic('light') }, [embedded]) // the pin lifted out of the book (iPhone app)

  useEffect(() => {
    if (embedded) return
    // Escape closes just this viewer — caught first (capture) and stopped, so a dialog underneath
    // (e.g. the staff portal's badge editor) doesn't close too.
    // With its card list open, Escape is the list's (it closes first; this viewer stays)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !cardsOpenRef.current) { e.stopImmediatePropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey, true); document.body.style.overflow = prev }
  }, [onClose, embedded])

  // Build the 3D stage once the (hidden) 2D art has rendered — its SVG becomes the face texture.
  useEffect(() => {
    const mount = mountRef.current
    const svg = artRef.current?.querySelector('svg')
    if (!mount || !svg) return
    let disposed = false
    let stage: StageApi | null = null
    svgToCanvas(svg).then((faceCanvas) => {
      if (disposed) return
      stage = createStage(mount, faceCanvas, def.displayScale ?? 1)
      api.current = stage
      const done = async () => {
        if (disposed || !stage) return
        if (mystery) stage.blackout()
        onStatsRef.current?.(stage.stats())
        setProg(0.97)
        await stage.warm() // compile shaders + draw a frame while still hidden
        if (disposed) return
        setProg(1)
        setLoading(false)
        stage.spin()
      }
      const scene = sceneOf(def.scene)
      if (scene) {
        // A layered badge (staff's Advanced editor): its layers' pins, placed and animated
        setProg(0.3)
        stage.useScene(scene, pinFields(def), tier).then(done)
          .catch((e) => { setError(`Couldn't build the layered pin: ${e.message}`); setLoading(false) })
      } else if (def.model) {
        // The real pin: download (most of the bar), then assemble it with its back
        stage.loadModel(badgeAsset(def.model)!, def.pinBack, def.modelFrontPositiveZ, (f) => { if (!disposed) setProg(0.05 + f * 0.8) })
          .then(done)
          .catch((e) => { setError(`Couldn't load the 3D pin: ${e.message}`); setLoading(false) })
      } else if (def.imageUrl) {
        // No model: a relief built from the uploaded art — its shape from the Studio's saved build
        // while that was made from this art, finish map and hole settings
        setProg(0.3)
        const a = reliefArgs(def, tier)
        stage.useRelief(a.url, a.depthUrl, a.look, a.finishUrl, a.detailUrl, a.build)
          .then(() => (def.normalMapUrl ? stage?.setNormalMap(badgeAsset(def.normalMapUrl)!) : undefined))
          .then(done)
          .catch((e) => { setError(`Couldn't build the pin from the art: ${e.message}`); setLoading(false) })
      } else {
        done()
      }
    }).catch((e) => { setError(String(e)); setLoading(false) })
    return () => { disposed = true; stage?.dispose(); api.current = null }
    // Rebuilt only when what the pin is made of changes (reliefArgs reads just these fields)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def.model, def.imageUrl, def.normalMapUrl, def.depthMapUrl, def.relief, def.finishMapUrl, def.detailMapUrl, def.materialMapUrl, def.reliefBuildUrl, def.reliefBuildKey, def.pinBack, def.modelFrontPositiveZ, def.displayScale, def.scene, def.meshDetail, mystery, tier])

  const [have, total] = progress ?? [0, def.slots.length]

  if (embedded) {
    return (
      <div className="absolute inset-0">{/* fills its parent (which must be positioned and sized) */}
        <div ref={artRef} className="absolute -left-[9999px] top-0" aria-hidden><BadgePin art={def.art} size={100} /></div>
        <div ref={mountRef}
          className={cn('absolute inset-0 cursor-grab active:cursor-grabbing [&>canvas]:transition-opacity [&>canvas]:duration-500', loading ? '[&>canvas]:opacity-0' : '[&>canvas]:opacity-100')}>
          {loading && !error && <PolishingBar value={prog} />}
        </div>
        {error && <p className="absolute bottom-2 inset-x-0 text-center text-xs text-red-300">{error}</p>}
      </div>
    )
  }

  return createPortal(
    // The blur lives on this outermost layer: an ancestor that fades in (opacity) cuts a child's
    // backdrop-filter off from the page, so a blur on an inner layer would show the page sharp.
    <div className="fixed inset-0 z-[90] flex flex-col pin-inspector-in backdrop-blur-xl" role="dialog" aria-label={`${tier === 0 ? 'A locked badge' : def.name} — 3D view`}>
      {/* The page behind, frosted: blurred and dimmed (darker toward the edges) so the pin and the
          cream text stay readable over the light parchment */}
      <div
        className="absolute inset-0"
        style={{ background: 'radial-gradient(ellipse at center, rgba(28,20,12,0.42) 0%, rgba(18,13,8,0.72) 75%)' }}
        onClick={onClose}
      />

      {/* Hidden 2D art → the stand-in's face texture */}
      <div ref={artRef} className="absolute -left-[9999px] top-0" aria-hidden><BadgePin art={def.art} size={100} /></div>

      {/* Below the iPhone's status bar (the page runs under it — viewportFit cover), else it sat on the battery */}
      <button onClick={onClose} aria-label="Close" className="absolute top-[calc(env(safe-area-inset-top,0px)+12px)] right-4 z-10 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center">
        <X size={20} />
      </button>

      {/* The pin */}
      <div
        ref={mountRef}
        className={cn('relative flex-1 min-h-0 cursor-grab active:cursor-grabbing [&>canvas]:transition-opacity [&>canvas]:duration-500', loading ? '[&>canvas]:opacity-0' : '[&>canvas]:opacity-100')}
      >
        {loading && !error && <PolishingBar value={prog} />}
      </div>

      {/* Name + status. A sideways phone (phoneland): one compact line over the bottom edge, so the
          pin gets the whole screen and sits centred (stacked, the text took half the short screen and
          pushed the pin up — 2026-11-20); the hint and description are left out there */}
      <div className="relative pointer-events-none pb-[calc(env(safe-area-inset-bottom)+20px)] px-5 text-center phoneland:absolute phoneland:inset-x-0 phoneland:bottom-0 phoneland:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="inline-flex items-center gap-1.5 text-[0.6875rem] text-white/45 mb-2 phoneland:hidden"><Move3d size={13} />Drag to turn it over · scroll to zoom</div>
        <div className="phoneland:flex phoneland:items-baseline phoneland:justify-center phoneland:gap-3">
        {/* Not unlocked yet (no Grayscale or Full look): the name stays "? ? ?", as on its nameplate */}
        <div className={cn('text-2xl phoneland:text-lg font-black tracking-tight', tier === 0 ? 'text-white/45 tracking-[0.2em]' : 'text-[#fbe9c4]')}>{tier === 0 ? '? ? ?' : def.name}</div>
        <div className={cn('mt-1 phoneland:mt-0 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider', tier ? 'text-emerald-400' : 'text-white/50')}>
          {tier
            ? <><Check size={13} />{TIER_NAMES[tier]}{progress ? ` · ${have} / ${total} ${def.slotNoun}` : ''}</>
            : <><Lock size={13} />Not earned yet · {have} / {total} {def.slotNoun}</>}
        </div>
        </div>
        {progress && tier > 0 && tier < 3 && (
          <div className="mt-1 text-xs font-semibold text-white/55 phoneland:hidden">{toNextTier(def, progress)} more {def.slotNoun} for the {TIER_NAMES[nextTier(def, progress)]} pin</div>
        )}
        <p className="mt-2 text-sm text-white/60 max-w-md mx-auto phoneland:hidden">{def.description}</p>
        {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
      </div>

      {/* Its cards: the card-and-i button, bottom right beside the info (BadgeCards opens over this) */}
      {cardsFor && def.slots.length > 0 && (
        <button
          onClick={() => setCardsOpen(true)}
          aria-label={tier === 0 ? 'See the cards for this badge' : `See the cards for ${def.name}`}
          title="See its cards"
          className="absolute z-10 right-4 bottom-[calc(env(safe-area-inset-bottom)+20px)] phoneland:bottom-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center gap-1.5 pl-2 pr-3 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white/85 text-xs font-semibold"
        >
          <BadgeCardsIcon size={20} />Cards
        </button>
      )}
      {cardsOpen && cardsFor && <BadgeCards def={def} isMe={cardsFor.isMe} nameHidden={tier === 0} onClose={() => setCardsOpen(false)} />}

    </div>,
    document.body,
  )
}

// ── The three.js stage ──────────────────────────────────────────────────────────────────────

interface StageApi {
  loadModel: (url: string, back?: PinBackId, frontPositiveZ?: boolean, onProgress?: (fraction: number) => void) => Promise<void>
  warm: () => Promise<void>
  blackout: () => void
  useRelief: (url: string, depthUrl?: string, look?: ReliefLook, finishUrl?: string, detailUrl?: string, build?: { url: string; key: string }) => Promise<void>
  setFaceImage: (url: string) => Promise<void>
  setNormalMap: (url: string) => Promise<void>
  useScene: (scene: NonNullable<ReturnType<typeof sceneOf>>, self: LayerArt, tier: number) => Promise<void>
  /** The pin shown now: its triangles and vertices */
  stats: () => { triangles: number; vertices: number }
  reset: () => void
  /** Start the slow turn, from face-on — when the pin first shows */
  spin: () => void
  dispose: () => void
}

// The studio's reflections, sharp enough that polished gold doesn't mirror its pixels as little
// staircase blocks (three.js's default 256 did); phones get a lighter one
const ENV_SIZE = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches ? 512 : 1024

function createStage(mount: HTMLDivElement, faceCanvas: HTMLCanvasElement, displayScale = 1): StageApi {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(mount.clientWidth, mount.clientHeight)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.85
  renderer.outputColorSpace = THREE.SRGBColorSpace
  mount.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04, 0.1, 100, { size: ENV_SIZE }).texture
  scene.environment = envTex
  // Dramatic, not flat: only a little all-round studio reflection (a lot of it lights the front
  // evenly and reads overexposed); the shape comes from a strong low key light instead
  scene.environmentIntensity = 0.32

  const camera = new THREE.PerspectiveCamera(30, mount.clientWidth / mount.clientHeight, 0.05, 50)
  camera.position.set(0, 0, 3.1) // refined by fit() once the pin is in

  // Key: warm, strong, raking in from the upper left so every ridge gets a hot edge and every
  // recess a shadow. Rim: cool, from behind, outlines the edge as it turns. A faint fill keeps
  // the shadow side from going black.
  const key = new THREE.DirectionalLight(0xffe9c4, 3.2)
  key.position.set(-2.6, 3, 1.6)
  const rim = new THREE.DirectionalLight(0xa9c4ff, 1.6)
  rim.position.set(2.5, 1.2, -2.5)
  const fill = new THREE.DirectionalLight(0xc9d6ff, 0.35)
  fill.position.set(2.5, -1.5, 2)
  // The back faces away from the key; with so little studio reflection its brushed metal would
  // go black, so a softer warm light comes from behind too
  const backKey = new THREE.DirectionalLight(0xffe2b0, 1.8)
  backKey.position.set(-2, 2.5, -2.5)
  scene.add(key, rim, fill, backKey, new THREE.AmbientLight(0xffffff, 0.05))

  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.enablePan = false
  controls.minDistance = 1.3
  controls.maxDistance = 6
  // The slow turn starts only once the pin is on screen (spin(), when loading is done): running from
  // the start, it turned behind the "Polishing badge" bar and the pin appeared side-on or backwards
  // (2026-11-20)
  controls.autoRotate = false
  controls.autoRotateSpeed = 1.6
  // Turned or zoomed by hand (even while it loads): no more auto-turn, and spin() leaves it be
  let handled = false
  controls.addEventListener('start', () => { handled = true; controls.autoRotate = false })

  const holder = new THREE.Group()
  scene.add(holder)
  let standIn = buildStandIn(faceCanvas)
  holder.add(standIn.group)
  let current: THREE.Object3D = standIn.group
  let reliefMat: THREE.MeshPhysicalMaterial | null = null

  // Frame the pin so it fills most of the view (FILL of the shorter side) on any screen, keeping
  // whatever angle it's being viewed from; zoom limits follow. The badge's Display size scales
  // that, as it does the flat pins — never past the edges of the view.
  const FILL = Math.min(0.97, 0.84 * displayScale)
  const fit = () => {
    const size = new THREE.Box3().setFromObject(current).getSize(new THREE.Vector3())
    const extent = Math.max(size.x, size.y, 0.01)
    const view = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(1, camera.aspect)
    // A sideways phone (wide and short): a little smaller, so the name line over the bottom edge
    // clears it and the pin stays centred
    const fill = camera.aspect > 1.3 && mount.clientHeight < 500 ? FILL * 0.86 : FILL
    const d = extent / (fill * view)
    camera.position.setLength(d)
    controls.minDistance = d * 0.45
    controls.maxDistance = d * 2.2
    controls.update()
  }
  const resize = () => {
    const w = mount.clientWidth, h = mount.clientHeight
    renderer.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    fit()
    invalidate()
  }
  const ro = new ResizeObserver(resize)
  ro.observe(mount)

  // Draw only when something changes (2026-11-30 perf pass): while it turns (auto-turn, or the
  // controls' damping still settling), and for a few frames after anything else changes (a new pin,
  // a texture, a resize). A still pin costs nothing — it used to redraw 60 times a second for as long
  // as the view was open. An embedded stage scrolled off screen doesn't draw either.
  let settle = 30
  const invalidate = () => { settle = 30 }
  controls.addEventListener('change', invalidate)
  let onScreen = true
  const io = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; if (onScreen) invalidate() })
  io.observe(mount)
  let raf = 0
  // A layered badge that moves (lib/pinScene.ts) is drawn every frame while on screen, posed by the
  // time since it showed
  const clock = new THREE.Clock()
  let animate: ((t: number) => void) | null = null
  const tick = () => {
    raf = requestAnimationFrame(tick)
    if (!onScreen) return
    const moved = controls.update()
    if (animate) animate(clock.getElapsedTime())
    else if (!moved && !controls.autoRotate && settle <= 0) return
    if (settle > 0) settle--
    renderer.render(scene, camera)
  }
  tick()

  const texLoader = new THREE.TextureLoader()
  texLoader.setCrossOrigin('anonymous')
  const loadTex = (url: string) => texLoader.loadAsync(url)

  function show(obj: THREE.Object3D) {
    // (held at its first frame for "reduce motion", like the slow turn)
    animate = obj.userData.moves && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? obj.userData.animate : null
    clock.start()
    holder.remove(current)
    if (current !== standIn.group) disposeObject(current)
    holder.add(obj)
    current = obj
    fit()
    invalidate()
  }

  return {
    async loadModel(url, back, frontPositiveZ, onProgress) {
      show(await loadPinModel(url, back, frontPositiveZ, onProgress))
    },
    async setFaceImage(url) {
      const tex = await loadTex(url)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy()
      standIn.setFace(tex)
      show(standIn.group)
    },
    // The mystery look: every surface pitch black and unlit — a pure silhouette you can turn over
    // (its outline changes as it rotates) but with no design, colour, shading or glow to read
    blackout() {
      // Both sides, like the materials it replaces: the relief is a single sheet, and drawn front-only
      // its raised parts vanished edge-on — you saw into the pin (pinRelief.ts, 2026-11-20)
      const ink = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide })
      current.traverse((o) => {
        const m = o as THREE.Mesh
        if (!m.isMesh) return
        const old = Array.isArray(m.material) ? m.material : [m.material]
        old.forEach((x) => {
          // the replaced materials' textures too — disposing a material doesn't free its maps,
          // and disposeObject later only finds `ink`
          Object.values(x).forEach((v) => { if (v instanceof THREE.Texture) v.dispose() })
          x.dispose()
        })
        m.material = ink
      })
      invalidate()
    },
    async warm() {
      renderer.compile(scene, camera)
      renderer.render(scene, camera)
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    },
    async useRelief(url, depthUrl, look, finishUrl, detailUrl, build) {
      const r = await buildRelief(url, renderer.capabilities.getMaxAnisotropy(), depthUrl, look, finishUrl, detailUrl, build)
      reliefMat = r.faceMaterial
      show(r.group)
    },
    async useScene(scene, self, tier) {
      const pin = await buildScenePin(scene, self, tier, renderer.capabilities.getMaxAnisotropy())
      show(pin.group)
    },
    stats: () => geometryStats(current),
    async setNormalMap(url) {
      const tex = await loadTex(url)
      if (reliefMat && current !== standIn.group) {
        // HavenRelief's normals are object space (x right, y up, z out of the pin): they replace
        // the displaced mesh's normals rather than tilting them a second time
        applyReliefNormalMap(reliefMat, tex)
        invalidate()
        return
      }
      standIn.setNormal(tex)
      show(standIn.group)
    },
    reset() {
      holder.remove(current)
      if (current !== standIn.group) disposeObject(current)
      disposeObject(standIn.group)
      standIn = buildStandIn(faceCanvas)
      holder.add(standIn.group)
      current = standIn.group
      controls.reset()
      handled = false
      controls.autoRotate = false // spin() starts it once the new pin is showing
      invalidate()
    },
    spin() {
      if (handled) return // already being turned by hand — don't snap it back
      controls.reset() // face on
      fit()
      // still for "reduce motion" — it can be turned by hand
      controls.autoRotate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
      invalidate()
    },
    dispose() {
      cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
      controls.dispose()
      // the stand-in too when a model or relief replaced it (it's no longer in `holder`)
      if (current !== standIn.group) disposeObject(standIn.group)
      disposeObject(holder)
      envTex.dispose()
      pmrem.dispose()
      renderer.dispose()
      renderer.forceContextLoss() // give the GPU context back now, not whenever it's collected
      renderer.domElement.remove()
    },
  }
}

