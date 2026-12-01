import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { DEFAULT_LOOK, tieredSpots, type CamPose, type RoomLook, type RoomMaker, type RoomShots, type ShotTrack } from './types'
import { disposeObject } from '../pin3d'

// A Pin Museum scene made in Houdini, Blender or Maya and exported as .glb (2026-11-30). Everything is
// driven by the NAMES of things in the scene — docs/pin-museum-scenes.md is the artist's guide, and the
// staff portal's Locations page hands out a starter scene with every name in use (./starterScene.ts):
//
//   PIN_1 … PIN_6            nulls: where each pin floats (its bottom), facing the null's −Z… +Z front
//   CAM_MAIN                 the overview camera (animated = it loops)
//   CAM_INTRO                the opening shot, played once, then hands over to CAM_MAIN
//   CAM_PIN_n                the close-up flight to pin n: played forwards in, backwards out
//   CAM_…_LENS               a null beside a camera: translate X = focal length (mm, 36 × 24 mm sensor),
//                            Y = f-stop (0 = no depth of field), Z = focus distance (0 = on the pin).
//                            glTF can't animate a lens; a null's translation always exports.
//   LIGHT_KEY                replaces the gallery's key light on the pins
//   PINLIGHT_n               replaces spot n's spotlight
//   INTRO_…                  animation that plays once as the gallery opens
//   FOCUS_PIN_n_…            animation that plays while pin n is in close-up (reverses on the way out)
//   …_desktop                left out on phones
//   anything else animated   loops forever
// Names are matched without caring about case; a camera or light may sit inside a null of that name.
// The look (background, fog, glow…) is set in Locations (scene.look), not in the file.

export const NAMES = {
  pin: /^PIN_0*(\d+)$/i,
  cam: /^CAM_(MAIN|INTRO|PIN_0*(\d+))$/i,
  lens: /^CAM_(MAIN|INTRO|PIN_0*(\d+))_LENS$/i,
  key: /^LIGHT_KEY$/i,
  pinLight: /^PINLIGHT_0*(\d+)$/i,
  intro: /^INTRO_/i,
  focus: /^FOCUS_PIN_0*(\d+)_/i,
  desktop: /_desktop$/i,
}
/** CAM_MAIN / CAM_INTRO / CAM_PIN_3 → 'MAIN' / 'INTRO' / 'PIN_3' */
export const camKey = (m: RegExpExecArray) => (m[2] ? `PIN_${Number(m[2])}` : m[1].toUpperCase())

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : typeof v === 'number' ? v !== 0 : fallback)
function colour(v: unknown, fallback: number): number {
  if (typeof v === 'number') return v
  if (typeof v === 'string' && /^#?[0-9a-f]{6}$/i.test(v.trim())) return parseInt(v.trim().replace('#', ''), 16)
  return fallback
}

/** The file's own settings, if it has any (custom properties → glTF extras); Locations' look wins over these */
function lookFrom(extras: Record<string, unknown>): RoomLook {
  const d = DEFAULT_LOOK
  const bloom = Array.isArray(extras.bloom) && extras.bloom.length === 3 ? extras.bloom.map((x, i) => num(x, d.bloom[i])) as [number, number, number] : d.bloom
  return {
    background: colour(extras.background, d.background),
    fog: bool(extras.fog, false),
    exposure: num(extras.exposure, d.exposure),
    env: num(extras.env, d.env),
    bloom,
    vignette: num(extras.vignette, d.vignette),
    grain: num(extras.grain, d.grain),
    spotColor: colour(extras.spotColor, d.spotColor),
    spotPower: num(extras.spotPower, d.spotPower),
    beams: bool(extras.beams, false),
    key: num(extras.key, d.key),
  }
}

/** The object itself, or the first inside it that passes — a camera or light may sit in a null of that name */
function findIn<T extends THREE.Object3D>(o: THREE.Object3D, test: (x: THREE.Object3D) => boolean): T | null {
  let found: THREE.Object3D | null = null
  o.traverse((x) => { if (!found && test(x)) found = x })
  return found as T | null
}

/** What part of the scene an object belongs to, by its own name or a parent's */
export function roleOf(o: THREE.Object3D | null, root: THREE.Object3D): string {
  for (let x = o; x && x !== root; x = x.parent) {
    const n = x.name.trim()
    let m: RegExpExecArray | null
    if ((m = NAMES.lens.exec(n))) return `cam:${camKey(m)}`
    if ((m = NAMES.cam.exec(n))) return `cam:${camKey(m)}`
    if (NAMES.intro.test(n)) return 'intro'
    if ((m = NAMES.focus.exec(n))) return `focus:${Number(m[1])}`
  }
  return 'loop'
}

export function glbRoom(url: string): RoomMaker {
  let gltf: GLTF | null = null
  return {
    async prepare() {
      gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url)
    },
    build({ scene, count, cols, rows, coarse, reduced }) {
      if (!gltf) throw new Error('The scene file was not loaded')
      const root = gltf.scene
      const extras = { ...(gltf.scene.userData ?? {}) }
      scene.add(root)

      // Phones leave out anything named …_desktop
      if (coarse) root.traverse((o) => { if (NAMES.desktop.test(o.name.trim())) o.visible = false })

      // ── Every animation, split by what it moves: cameras, the intro, each close-up, the rest loops ──
      const byRole = new Map<string, THREE.KeyframeTrack[]>()
      const loopByObject = new Map<THREE.Object3D, THREE.KeyframeTrack[]>()
      for (const clip of gltf.animations) {
        for (const track of clip.tracks) {
          const { nodeName } = THREE.PropertyBinding.parseTrackName(track.name)
          const target = root.getObjectByName(nodeName) ?? null
          const role = roleOf(target, root)
          if (role === 'loop' && target) {
            loopByObject.set(target, [...(loopByObject.get(target) ?? []), track])
          } else {
            byRole.set(role, [...(byRole.get(role) ?? []), track])
          }
        }
      }
      // Loops: each object on its own length, so a 4 s flicker and a 30 s drift both loop cleanly
      const loopMixer = new THREE.AnimationMixer(root)
      for (const [o, tracks] of Array.from(loopByObject)) loopMixer.clipAction(new THREE.AnimationClip(`loop:${o.name}`, -1, tracks)).play()
      // Once-only animations (the intro; each close-up), held at their first frame until their cue
      const onceMixer = new THREE.AnimationMixer(root)
      const once = (role: string) => {
        const tracks = byRole.get(role)
        if (!tracks?.length) return null
        const a = onceMixer.clipAction(new THREE.AnimationClip(role, -1, tracks))
        a.setLoop(THREE.LoopOnce, 1)
        a.clampWhenFinished = true
        a.play()
        a.paused = true
        return a
      }
      const introAction = once('intro')
      const focusActions = new Map<number, THREE.AnimationAction>()
      byRole.forEach((_, role) => {
        const m = /^focus:(\d+)$/.exec(role)
        if (m) { const a = once(role); if (a) focusActions.set(Number(m[1]), a) }
      })
      onceMixer.update(0)

      // ── Cameras: CAM_MAIN, CAM_INTRO, CAM_PIN_n, each with its own timeline and optional _LENS null ──
      const camNodes = new Map<string, THREE.Object3D>(), lensNodes = new Map<string, THREE.Object3D>()
      root.traverse((o) => {
        const n = o.name.trim()
        let m: RegExpExecArray | null
        if ((m = NAMES.lens.exec(n))) lensNodes.set(camKey(m), o)
        else if ((m = NAMES.cam.exec(n)) && !camNodes.has(camKey(m))) camNodes.set(camKey(m), o)
      })
      let dof = false
      const shotFor = (key: string): ShotTrack | undefined => {
        const node = camNodes.get(key)
        const cam = node ? findIn<THREE.PerspectiveCamera>(node, (x) => (x as THREE.PerspectiveCamera).isPerspectiveCamera) : null
        if (!node || !cam) return undefined
        const lens = lensNodes.get(key) ?? null
        const tracks = byRole.get(`cam:${key}`) ?? []
        const mixer = new THREE.AnimationMixer(root)
        let duration = 0
        if (tracks.length) {
          const clip = new THREE.AnimationClip(`cam:${key}`, -1, tracks)
          duration = clip.duration
          mixer.clipAction(clip).play() // LoopRepeat, sampled with setTime below — never runs on its own
        }
        if (lens && lens.position.y > 0) dof = true
        const fovOf = () => (lens && lens.position.x > 1 ? THREE.MathUtils.radToDeg(2 * Math.atan(12 / lens.position.x)) : cam.fov)
        return {
          duration,
          aspect: cam.aspect && cam.aspect !== 1 ? cam.aspect : null,
          sample(t: number, out: CamPose) {
            if (duration > 0) mixer.setTime(Math.min(Math.max(0, t), duration - 1e-4))
            cam.updateWorldMatrix(true, false)
            cam.getWorldPosition(out.pos)
            cam.getWorldQuaternion(out.quat)
            out.fov = fovOf()
            if (lens) { lens.updateWorldMatrix(true, false); if (lens.position.y > 0) dof = true }
            out.fstop = lens ? Math.max(0, lens.position.y) : 0
            out.focus = lens ? Math.max(0, lens.position.z) : 0
          },
        }
      }
      const pins = Array.from({ length: count }, (_, i) => shotFor(`PIN_${i + 1}`))
      const shots: RoomShots = { main: shotFor('MAIN'), intro: shotFor('INTRO'), pins, dof: false }
      shots.dof = dof

      // ── Spots: PIN_1 … in order (any past the file's last fall back to the gallery's rows), and their facing ──
      root.updateMatrixWorld(true)
      const marks = new Map<number, THREE.Object3D>()
      root.traverse((o) => { const m = NAMES.pin.exec(o.name.trim()); if (m && !marks.has(Number(m[1]))) marks.set(Number(m[1]), o) })
      const fallback = tieredSpots(count, cols, rows)
      const spots = Array.from({ length: count }, (_, i) => marks.get(i + 1)?.getWorldPosition(new THREE.Vector3()) ?? fallback[i])
      const spotTurns = Array.from({ length: count }, (_, i) => marks.get(i + 1)?.getWorldQuaternion(new THREE.Quaternion()) ?? null)
      if (!marks.size) console.warn('Pin Museum scene: no PIN_1 … nulls found — using the gallery rows')

      // ── Lights the scene brings for the pins ──
      let ownsKey = false
      const litSpots = Array.from({ length: count }, () => false)
      root.traverse((o) => {
        const n = o.name.trim()
        const isLight = !!findIn(o, (x) => (x as THREE.Light).isLight)
        if (!isLight) return
        if (NAMES.key.test(n)) ownsKey = true
        const m = NAMES.pinLight.exec(n)
        if (m && Number(m[1]) <= count) litSpots[Number(m[1]) - 1] = true
      })

      let focused: number | null = null
      return {
        look: lookFrom(extras),
        spots,
        spotTurns,
        plinths: bool(extras.plinths, false),
        animated: !reduced,
        shots,
        ownsKey,
        litSpots,
        onReveal() { if (introAction) { introAction.paused = false } },
        onFocus(i) {
          const was = focused === null ? undefined : focusActions.get(focused + 1)
          const now = i === null ? undefined : focusActions.get(i + 1)
          if (was && was !== now) { was.timeScale = -1; was.paused = false }
          if (now) { now.timeScale = 1; now.paused = false }
          focused = i
        },
        update(_t, dt) {
          if (reduced) return
          loopMixer.update(dt)
          onceMixer.update(dt)
        },
        dispose() { loopMixer.stopAllAction(); onceMixer.stopAllAction(); disposeObject(root) },
      }
    },
  }
}
