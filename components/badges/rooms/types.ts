import * as THREE from 'three'
import { GALLERY_SPACING_X } from '../galleryLayout'

// A Pin Museum room (2026-11-30): everything around the pins — the floor, walls, the scene's own lights
// and anything that moves (dust, vines, fireflies, a GLB's animations). PinGallery.tsx owns the rest and
// keeps it the same in every room: the pins and what happens to them (building, the loading screen and
// reveal, hover, the close-up camera), their key light, the spotlights over them, the plinths and
// plaques (unless the room brings its own pedestals), the camera and the film look.
// lib/galleryScenes.ts lists the scenes; ./index.ts makes a room for one.

// ── Scene measurements (1 unit ≈ one pin across) — the same in every room ─────────────────────────
export const SPACING_X = GALLERY_SPACING_X
export const ROW_DEPTH = 1.75   // each row further back…
export const STEP_H = 1.5       // …and this much higher, so the back row stands clear above the front row's pins
export const PLINTH_H = 0.9
export const PIN_GAP = 0.12     // between the plinth top and the pin's lowest point
export const PIN_SIZE = 1.36    // a pin's longer side, at Display size 1

export interface RoomLook {
  /** The colour the room falls away into (clear colour and fog) */
  background: number
  /** Haze that starts just behind the front row (scaled with the camera's distance); off for open scenes */
  fog: boolean
  exposure: number
  /** How much the studio reflection lights things (brass, marble, the pins' metal) */
  env: number
  /** The glow on the brightest highlights: strength, radius, threshold */
  bloom: [number, number, number]
  vignette: number
  grain: number
  /** Each pin's overhead spotlight: colour, strength (candela), and whether its beam shows in the haze */
  spotColor: number
  spotPower: number
  beams: boolean
  /** The pins' key light from the right (strength) — keep it near 1.6 so pins look alike everywhere */
  key: number
}

export const DEFAULT_LOOK: RoomLook = {
  background: 0x070d0b, fog: true, exposure: 0.98, env: 0.16, bloom: [0.1, 0.5, 1.05], vignette: 0.62, grain: 0.035,
  spotColor: 0xffdfb2, spotPower: 16, beams: true, key: 1.6,
}

export interface RoomContext {
  scene: THREE.Scene
  renderer: THREE.WebGLRenderer
  aniso: number
  /** Register something to dispose with the gallery */
  track: <T extends { dispose: () => void }>(x: T) => T
  /** How many spots, and the grid PinGallery's layout gives them (2–3 across, back row first) */
  count: number
  cols: number
  rows: number
  locked: boolean[]
  coarse: boolean
  reduced: boolean
}

export interface Room {
  look: RoomLook
  /** Where each spot stands: its plinth's foot — or, with `plinths: false`, the point the pin floats over */
  spots: THREE.Vector3[]
  /** The gallery's marble plinths and brass plaques under the pins (false: the room has its own pedestals) */
  plinths: boolean
  /** The plinths' stone and trim, when the room wants its own (default: black marble and brass) */
  plinthMaterials?: { body: THREE.Material; trim: THREE.Material }
  /** A glow behind spot i (the Haven room's wall halos); PinGallery dims it for an empty spot */
  halos?: Array<THREE.MeshBasicMaterial | null>
  /** Every frame while the gallery draws. `animated`: the room always moves, so keep drawing */
  update?: (t: number, dt: number) => void
  animated: boolean
  dispose?: () => void
  // ── A scene file's own direction (rooms/glb.ts — the naming in docs/pin-museum-scenes.md) ──────────
  /** Its cameras: the overview, an opening shot, and a close-up flight per spot */
  shots?: RoomShots
  /** Which way each spot's pin faces (its PIN_n null's rotation); null = toward the front */
  spotTurns?: Array<THREE.Quaternion | null>
  /** It has its own key light (LIGHT_KEY): the gallery's is switched off */
  ownsKey?: boolean
  /** Spots it lights itself (PINLIGHT_n): the gallery adds no spotlight there */
  litSpots?: boolean[]
  /** A spot's close-up began (its index) or ended (null) — FOCUS_PIN_n_ animations */
  onFocus?: (i: number | null) => void
  /** The loading screen lifted — INTRO_ animations */
  onReveal?: () => void
}

/** Where a camera is and what it sees: its lens's vertical field of view (degrees), and depth of field
 *  (focus distance in scene units, 0 = on the pin; f-stop, 0 = none) */
export interface CamPose { pos: THREE.Vector3; quat: THREE.Quaternion; fov: number; focus: number; fstop: number }
export const newPose = (): CamPose => ({ pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 28, focus: 0, fstop: 0 })

/** A camera move from the scene file, sampled at any time (0 … duration; a still camera has 0) */
export interface ShotTrack {
  duration: number
  /** The width ÷ height it was framed for — narrower screens keep its width */
  aspect: number | null
  sample: (t: number, out: CamPose) => void
}

export interface RoomShots {
  /** CAM_MAIN — the overview (loops if animated) */
  main?: ShotTrack
  /** CAM_INTRO — plays once as the gallery opens, then hands over to the overview */
  intro?: ShotTrack
  /** CAM_PIN_n — the flight in to spot n-1 (played backwards to fly out) */
  pins: Array<ShotTrack | undefined>
  /** Some lens has an f-stop: depth of field is on */
  dof: boolean
}

export interface RoomMaker {
  /** Whatever must load first (a GLB file) — runs behind the loading screen */
  prepare?: () => Promise<void>
  build: (ctx: RoomContext) => Room
}

/** The gallery's stepped rows: `cols` across, each row further back and higher, back row first */
export function tieredSpots(count: number, cols: number, rows: number): THREE.Vector3[] {
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / cols)               // 0 = the back row
    const inRow = Math.min(cols, count - row * cols)
    const col = i - row * cols
    const depth = rows - 1 - row                   // 0 = the front row
    return new THREE.Vector3((col - (inRow - 1) / 2) * SPACING_X, depth * STEP_H, -depth * ROW_DEPTH)
  })
}
