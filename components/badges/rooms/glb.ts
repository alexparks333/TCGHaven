import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { DEFAULT_LOOK, tieredSpots, type RoomLook, type RoomMaker } from './types'
import { disposeObject } from '../pin3d'

// A Pin Museum scene made in Blender (or any 3D tool) and exported as .glb (2026-11-30).
// docs/pin-museum-scenes.md is the artist's guide; in short:
//   • Empties named PIN_1 … PIN_6 mark the spots, in display order (1–3 the back row, 4–6 the front, as
//     the gallery fills them). Each marks the point the pin's bottom floats at — or, with the scene's
//     custom property `plinths` on, where the gallery's own marble plinth stands.
//   • Every animation in the file plays on a loop, in real time (vines, water, flags, candle flicker).
//   • Its lights (KHR_lights_punctual — Blender's export does this) light the room and the pins; the
//     gallery adds its key light on the pins and a spotlight over each.
//   • The look comes from custom properties on the Blender scene (exported as glTF "extras"):
//     background ("#0a1410"), fog (true/false), exposure, env, bloom ([strength, radius, threshold]),
//     vignette, grain, spotColor ("#ffdfb2"), spotPower, beams, key, plinths.
// Meshopt-compressed files load too (gltfpack -cc); keep a scene's textures small (≤ 2K, KTX2 later).

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : typeof v === 'number' ? v !== 0 : fallback)
function colour(v: unknown, fallback: number): number {
  if (typeof v === 'number') return v
  if (typeof v === 'string' && /^#?[0-9a-f]{6}$/i.test(v.trim())) return parseInt(v.trim().replace('#', ''), 16)
  return fallback
}

/** The scene file's own settings over the gallery's defaults */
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

export function glbRoom(url: string): RoomMaker {
  let gltf: GLTF | null = null
  return {
    async prepare() {
      gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url)
    },
    build({ scene, count, cols, rows, reduced }) {
      if (!gltf) throw new Error('The scene file was not loaded')
      const root = gltf.scene
      const extras = { ...(gltf.scene.userData ?? {}), ...((gltf.scenes?.[0]?.userData as Record<string, unknown>) ?? {}) }
      scene.add(root)
      root.updateMatrixWorld(true)

      // The spots: PIN_1 … in order; any past the file's last one fall back to the gallery's rows
      const marks = new Map<number, THREE.Vector3>()
      root.traverse((o) => {
        const m = /^PIN_(\d+)$/i.exec(o.name.trim())
        if (m) marks.set(Number(m[1]), o.getWorldPosition(new THREE.Vector3()))
      })
      const fallback = tieredSpots(count, cols, rows)
      const spots = Array.from({ length: count }, (_, i) => marks.get(i + 1) ?? fallback[i])
      if (!marks.size) console.warn('Pin Museum scene: no PIN_1 … empties found — using the gallery rows')

      const mixer = new THREE.AnimationMixer(root)
      for (const clip of gltf.animations) mixer.clipAction(clip).play()
      const moving = gltf.animations.length > 0 && !reduced

      return {
        look: lookFrom(extras),
        spots,
        plinths: bool(extras.plinths, false),
        animated: moving,
        update(_t, dt) { if (moving) mixer.update(dt) },
        dispose() { mixer.stopAllAction(); disposeObject(root) },
      }
    },
  }
}

/** What's in a scene file — the staff portal's check before it's uploaded (/admin/locations) */
export interface SceneFileReport {
  pins: number[]          // which PIN_n empties it has
  animations: string[]
  triangles: number
  meshes: number
  lights: number
  biggestTexture: number  // px, the longest side
  textures: number
  settings: Record<string, unknown>
}

export async function inspectSceneFile(data: ArrayBuffer): Promise<SceneFileReport> {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data, '')
  const pins: number[] = []
  let triangles = 0, meshes = 0, lights = 0, biggestTexture = 0
  const textures = new Set<THREE.Texture>()
  gltf.scene.traverse((o) => {
    const m = /^PIN_(\d+)$/i.exec(o.name.trim())
    if (m) pins.push(Number(m[1]))
    if ((o as THREE.Light).isLight) lights++
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    meshes++
    const g = mesh.geometry
    triangles += (g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      for (const v of Object.values(mat)) {
        if (!(v instanceof THREE.Texture) || textures.has(v)) continue
        textures.add(v)
        const img = v.image as { width?: number; height?: number } | undefined
        biggestTexture = Math.max(biggestTexture, img?.width ?? 0, img?.height ?? 0)
      }
    }
  })
  const report: SceneFileReport = {
    pins: pins.sort((a, b) => a - b),
    animations: gltf.animations.map((a) => a.name || 'animation'),
    triangles: Math.round(triangles), meshes, lights, biggestTexture, textures: textures.size,
    settings: { ...(gltf.scene.userData ?? {}) },
  }
  disposeObject(gltf.scene)
  return report
}
