import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'

// The starter scene (staff portal → Locations → "Download starter scene", 2026-11-30): a small rotunda
// with every name the museum reads in use and working, to open in Houdini, Blender or Maya and build a
// new scene on. Made here with three.js and exported as .glb, so it always matches the naming in
// rooms/glb.ts. 1 unit ≈ one pin across; Y up; the museum looks toward −Z.

const FPS = 24
const lensFov = (mm: number) => THREE.MathUtils.radToDeg(2 * Math.atan(12 / mm)) // 36 × 24 mm sensor

function camera(name: string, mm: number) {
  const c = new THREE.PerspectiveCamera(lensFov(mm), 16 / 9, 0.05, 80)
  c.name = name
  return c
}
function lens(name: string, mm: number, fstop = 0, focus = 0) {
  const o = new THREE.Object3D()
  o.name = name
  o.position.set(mm, fstop, focus)
  return o
}
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

/** A camera move baked to keys: position along a curve, always looking at `look(t)` */
function bakeMove(name: string, seconds: number, at: (t: number) => THREE.Vector3, look: (t: number) => THREE.Vector3) {
  const n = Math.max(2, Math.round(seconds * FPS) + 1)
  const times: number[] = [], pos: number[] = [], rot: number[] = []
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0)
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1)
    const p = at(t)
    q.setFromRotationMatrix(m.lookAt(p, look(t), up))
    times.push(t * seconds); pos.push(p.x, p.y, p.z); rot.push(q.x, q.y, q.z, q.w)
  }
  return [new THREE.VectorKeyframeTrack(`${name}.position`, times, pos), new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, times, rot)]
}
/** A lens null's keys: focal mm, f-stop and focus over the move */
function bakeLens(name: string, seconds: number, at: (t: number) => [number, number, number]) {
  const n = Math.max(2, Math.round(seconds * FPS) + 1)
  const times: number[] = [], v: number[] = []
  for (let i = 0; i < n; i++) { const t = i / (n - 1); times.push(t * seconds); v.push(...at(t)) }
  return new THREE.VectorKeyframeTrack(`${name}.position`, times, v)
}
function bezier(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) {
  const curve = new THREE.CubicBezierCurve3(a, b, c, d)
  return (t: number) => curve.getPoint(t)
}

export async function makeStarterScene(): Promise<Blob> {
  const root = new THREE.Scene()
  root.name = 'TCGHaven_Pin_Museum_Starter'
  root.userData = { about: 'TCGHaven Pin Museum starter scene — every museum name in use. Guide: docs/pin-museum-scenes.md' }
  const clips: THREE.AnimationClip[] = []
  const mat = (color: number, rough = 0.6, metal = 0) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal })

  // ── The room: a stone floor, a curved back wall, an arch to fly through ──
  const floor = new THREE.Mesh(new THREE.CircleGeometry(9, 64), mat(0x2b2a33, 0.8))
  floor.name = 'Floor'
  floor.rotation.x = -Math.PI / 2
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 7, 64, 1, true, Math.PI * 0.55, Math.PI * 0.9), mat(0x1f3a3a, 0.9))
  wall.name = 'Wall'
  wall.position.y = 3.5
  wall.material.side = THREE.DoubleSide
  // a proscenium arch framing the view — every flight passes through it
  const arch = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.12, 16, 72, Math.PI), mat(0xc9a24a, 0.3, 1))
  arch.name = 'Arch'
  arch.position.set(0, 0, 2.6)
  root.add(floor, wall, arch)

  // ── Six pedestals and the PIN_n nulls on them, each turned to face the overview camera ──
  const mainPos = new THREE.Vector3(0, 3.0, 6.4), mainLook = new THREE.Vector3(0, 2.15, -2.2)
  const MAIN_MM = 40
  const spots: THREE.Vector3[] = []
  // two rows on a gentle curve: the back row stands tall enough to clear the front row's pins
  const rowsSpec: Array<{ h: number; xs: number[]; z: number }> = [
    { h: 2.45, xs: [-2.0, 0, 2.0], z: -3.4 }, // back row: PIN_1–3
    { h: 0.95, xs: [-2.0, 0, 2.0], z: -0.9 }, // front row: PIN_4–6
  ]
  let n = 0
  for (const row of rowsSpec) {
    for (const x of row.xs) {
      n++
      const z = row.z + Math.abs(x) * 0.3
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.46, row.h, 32), mat(0xe8e2d6, 0.35))
      ped.name = `Pedestal_${n}`
      ped.position.set(x, row.h / 2, z)
      const pin = new THREE.Object3D()
      pin.name = `PIN_${n}`
      pin.position.set(x, row.h + 0.12, z)
      pin.lookAt(mainPos.x, pin.position.y, mainPos.z) // +Z toward the camera: the pin faces it
      root.add(ped, pin)
      spots.push(pin.position.clone().add(new THREE.Vector3(0, 0.62, 0))) // the pin's middle
    }
  }

  // ── Something that loops: an orrery turning slowly overhead ──
  const orrery = new THREE.Group()
  orrery.name = 'Orrery'
  orrery.position.set(0, 4.6, -1.6)
  for (const [r, tilt] of [[1.4, 0.3], [1.0, -0.5], [0.6, 0.9]] as const) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.03, 8, 64), mat(0xd8b25a, 0.25, 1))
    ring.rotation.x = Math.PI / 2 + tilt
    orrery.add(ring)
  }
  root.add(orrery)
  clips.push(new THREE.AnimationClip('Orrery_turn', 16, [new THREE.QuaternionKeyframeTrack('Orrery.quaternion', [0, 8, 16], [
    ...new THREE.Quaternion().toArray(),
    ...new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI).toArray(),
    ...new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI * 2 - 1e-4).toArray(),
  ])]))

  // ── INTRO_: a curtain that rises once as the museum opens ──
  const curtain = new THREE.Mesh(new THREE.PlaneGeometry(14, 7), mat(0x6e1420, 0.95))
  curtain.name = 'INTRO_Curtain'
  curtain.position.set(0, 3.5, 3.2)
  root.add(curtain)
  clips.push(new THREE.AnimationClip('INTRO_curtain_rise', 3.2, [new THREE.VectorKeyframeTrack('INTRO_Curtain.position', [0, 0.6, 3.2], [0, 3.5, 3.2, 0, 3.5, 3.2, 0, 11.5, 3.2])]))

  // ── FOCUS_PIN_3_: a halo that opens behind pin 3 while it's close up ──
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.025, 8, 64), new THREE.MeshStandardMaterial({ color: 0xffe3a0, emissive: 0xffc860, emissiveIntensity: 1.5 }))
  halo.name = 'FOCUS_PIN_3_Halo'
  halo.position.copy(spots[2]).add(new THREE.Vector3(0, 0, -0.5))
  halo.scale.setScalar(0.001)
  root.add(halo)
  clips.push(new THREE.AnimationClip('FOCUS_PIN_3_halo_open', 1.2, [new THREE.VectorKeyframeTrack('FOCUS_PIN_3_Halo.scale', [0, 1.2], [0.001, 0.001, 0.001, 1, 1, 1])]))

  // ── …_desktop: extra columns that phones leave out ──
  const columns = new THREE.Group()
  columns.name = 'Columns_desktop'
  for (const x of [-4.6, 4.6]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 6, 24), mat(0xd9d2c3, 0.4))
    col.position.set(x, 3, -0.8)
    columns.add(col)
  }
  root.add(columns)

  // ── Lights: LIGHT_KEY on the pins, PINLIGHT_1 over pin 1, a warm lamp in the orrery ──
  const key = new THREE.DirectionalLight(0xfff0dc, 2.2)
  key.name = 'LIGHT_KEY'
  key.position.set(6, 3, 5)
  key.add(key.target); key.target.position.set(0, 0, -1)
  key.lookAt(0, 1.5, 0)
  const spot = new THREE.SpotLight(0xffd9a8, 30, 7, 0.35, 0.7, 2)
  spot.name = 'PINLIGHT_1'
  spot.position.copy(spots[0]).add(new THREE.Vector3(0.3, 3, 1.4))
  spot.add(spot.target); spot.target.position.set(0, 0, -1)
  spot.lookAt(spots[0])
  const lamp = new THREE.PointLight(0xffb060, 6, 6, 2)
  lamp.name = 'Orrery_lamp'
  lamp.position.set(0, 4.6, -1.6)
  root.add(key, spot, lamp)

  // ── CAM_MAIN: the overview, drifting slowly on a 16 s loop (40 mm) ──
  const main = camera('CAM_MAIN', MAIN_MM)
  root.add(main, lens('CAM_MAIN_LENS', MAIN_MM))
  const mainAt = (t: number) => mainPos.clone().add(new THREE.Vector3(Math.sin(t * Math.PI * 2) * 0.45, Math.sin(t * Math.PI * 4) * 0.12, 0))
  clips.push(new THREE.AnimationClip('CAM_MAIN_drift', 16, bakeMove('CAM_MAIN', 16, mainAt, () => mainLook)))
  main.position.copy(mainAt(0)); main.lookAt(mainLook)

  // ── CAM_INTRO: a swoop down from high above onto the overview, 24 → 40 mm ──
  const intro = camera('CAM_INTRO', 24)
  root.add(intro, lens('CAM_INTRO_LENS', 24))
  const introPath = bezier(new THREE.Vector3(0, 9, 16), new THREE.Vector3(6, 7, 12), new THREE.Vector3(-1.5, 3.4, 10), mainAt(0))
  const introLook = (t: number) => new THREE.Vector3(0, 0.4, -2).lerp(mainLook, easeInOut(t))
  clips.push(new THREE.AnimationClip('CAM_INTRO_swoop', 4.5, [
    ...bakeMove('CAM_INTRO', 4.5, (t) => introPath(easeInOut(t)), introLook),
    bakeLens('CAM_INTRO_LENS', 4.5, (t) => [24 + (MAIN_MM - 24) * easeInOut(t), 0, 0]),
  ]))
  intro.position.copy(introPath(0)); intro.lookAt(introLook(0))

  // ── CAM_PIN_1 … 6: a flight from the overview to each pin, 40 → 55 mm, f/2.8 focused on the pin,
  // swinging in through the arch. The museum plays them backwards to fly out.
  for (let i = 0; i < 6; i++) {
    const name = `CAM_PIN_${i + 1}`
    const target = spots[i]
    const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(root.getObjectByName(`PIN_${i + 1}`)!.quaternion)
    const end = target.clone().addScaledVector(facing, 3.9).add(new THREE.Vector3(0, 0.12, 0))
    const start = mainAt(0)
    // through the arch's opening, swinging out to the side the pin is on
    const through = new THREE.Vector3(target.x * 0.6 + (i === 1 ? 0 : Math.sign(target.x || 1) * 0.5), 1.6 + (i < 3 ? 0.5 : 0), arch.position.z)
    const path = bezier(start, start.clone().lerp(through, 0.7), through.clone().lerp(end, 0.4), end)
    const look = (t: number) => mainLook.clone().lerp(target, easeInOut(Math.min(1, t * 1.6)))
    const seconds = i === 1 ? 2.8 : 2.2
    const cam = camera(name, MAIN_MM)
    cam.position.copy(start); cam.lookAt(mainLook)
    root.add(cam, lens(`${name}_LENS`, MAIN_MM, 2.8, start.distanceTo(target)))
    clips.push(new THREE.AnimationClip(`${name}_flight`, seconds, [
      ...bakeMove(name, seconds, (t) => path(easeInOut(t)), look),
      bakeLens(`${name}_LENS`, seconds, (t) => { const e = easeInOut(t); const p = path(e); return [MAIN_MM + 15 * e, 2.8, p.distanceTo(target)] }),
    ]))
  }

  const glb = await new GLTFExporter().parseAsync(root, { binary: true, animations: clips, onlyVisible: false }) as ArrayBuffer
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose() } })
  return new Blob([glb], { type: 'model/gltf-binary' })
}
