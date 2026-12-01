import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { NAMES, camKey, roleOf } from './glb'
import { disposeObject } from '../pin3d'

// The scene file check (staff portal → Locations, 2026-11-30): run in the browser on a .glb before it
// uploads. It reads the file twice — its raw glTF JSON (exact names, duplicates, extensions, where the
// bytes go) and through the same loader the museum uses (triangles, draws, texture memory, what each
// name turned into) — and reports what it recognised (the naming in rooms/glb.ts), what must be fixed,
// and what would make it faster. Budgets: docs/pin-museum-scenes.md.

export type CheckLevel = 'ok' | 'info' | 'warn' | 'bad'
export interface CheckItem { level: CheckLevel; text: string; fix?: string }
export interface SceneCheck {
  recognised: CheckItem[]
  problems: CheckItem[]
  speed: CheckItem[]
  /** Bytes in the file by kind */
  size: { textures: number; geometry: number; animation: number; other: number; total: number }
  blocking: boolean
}

export const BUDGET = {
  phoneTriangles: 150_000, desktopTriangles: 500_000, draws: 150, textureSide: 2048,
  gpuTextureMB: 200, liveLights: 4, fileMB: 20, maxFileMB: 60, flightS: 4, introS: 10,
}

type Json = Record<string, any> // the raw glTF JSON — read defensively below

/** The glTF JSON inside a .glb */
function readGlbJson(data: ArrayBuffer): Json {
  const v = new DataView(data)
  if (data.byteLength < 20 || v.getUint32(0, true) !== 0x46546c67) throw new Error('This isn’t a glTF Binary file — export as .glb (glTF Binary), not .gltf')
  const len = v.getUint32(12, true)
  if (v.getUint32(16, true) !== 0x4e4f534a) throw new Error('The .glb has no JSON chunk')
  return JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, len)))
}

const MB = (b: number) => b / 1024 / 1024
const list = (xs: Array<string | number>, max = 6) => xs.slice(0, max).join(', ') + (xs.length > max ? ` and ${xs.length - max} more` : '')

/** "cam pin 1" / "Pin3" / "CAM-Main" → the name it was probably meant to be */
function suggest(name: string): string | null {
  const n = name.trim().toUpperCase().replace(/[\s\-.]+/g, '_')
  const tries: Array<[RegExp, (m: RegExpExecArray) => string]> = [
    [/^CAM_?PIN_?0*(\d+)_?LENS$/, (m) => `CAM_PIN_${m[1]}_LENS`],
    [/^CAM_?(MAIN|INTRO)_?LENS$/, (m) => `CAM_${m[1]}_LENS`],
    [/^CAM_?PIN_?0*(\d+)$/, (m) => `CAM_PIN_${m[1]}`],
    [/^CAM_?(MAIN|INTRO)$/, (m) => `CAM_${m[1]}`],
    [/^PIN_?LIGHT_?0*(\d+)$/, (m) => `PINLIGHT_${m[1]}`],
    [/^PIN_?0*(\d+)$/, (m) => `PIN_${m[1]}`],
    [/^(KEY_?LIGHT|LIGHT_?KEY)$/, () => 'LIGHT_KEY'],
    [/^FOCUS_?PIN_?0*(\d+)_?(.*)$/, (m) => `FOCUS_PIN_${m[1]}_${m[2] || 'name'}`],
  ]
  for (const [re, make] of tries) { const m = re.exec(n); if (m) return make(m) }
  return null
}
const strict = (n: string) => NAMES.pin.test(n) || NAMES.cam.test(n) || NAMES.lens.test(n) || NAMES.key.test(n) || NAMES.pinLight.test(n) || NAMES.intro.test(n) || NAMES.focus.test(n)

export async function checkSceneFile(data: ArrayBuffer): Promise<SceneCheck> {
  const recognised: CheckItem[] = [], problems: CheckItem[] = [], speed: CheckItem[] = []
  const json = readGlbJson(data)
  const used: string[] = json.extensionsUsed ?? []
  const nodes: Json[] = json.nodes ?? []
  const rawNames = nodes.map((n) => String(n.name ?? '').trim()).filter(Boolean)

  // ── Formats the museum can't read yet ──
  if (used.includes('KHR_draco_mesh_compression')) problems.push({ level: 'bad', text: 'Draco-compressed meshes aren’t supported', fix: 'Export without Draco and compress with gltfpack -cc (meshopt) instead' })
  if (used.includes('KHR_texture_basisu')) problems.push({ level: 'bad', text: 'KTX2 / Basis textures aren’t supported yet', fix: 'Use JPEG, PNG or WebP textures for now' })
  if ((json.buffers ?? []).some((b: Json) => b.uri) || (json.images ?? []).some((i: Json) => i.uri)) problems.push({ level: 'bad', text: 'Some data or textures are separate files, not inside the .glb', fix: 'Export as glTF Binary with textures embedded' })
  if (used.includes('KHR_animation_pointer')) problems.push({ level: 'warn', text: 'The file animates camera or material settings directly (KHR_animation_pointer) — the museum doesn’t read that', fix: 'Animate the lens with a CAM_…_LENS null (X = focal mm, Y = f-stop, Z = focus)' })
  if ((json.cameras ?? []).some((c: Json) => c.type === 'orthographic')) problems.push({ level: 'warn', text: 'An orthographic camera — only perspective cameras are used' })

  // ── Duplicate museum names (the loader would quietly rename the second) ──
  const seen = new Map<string, number>()
  for (const n of rawNames) if (strict(n)) seen.set(n.toUpperCase(), (seen.get(n.toUpperCase()) ?? 0) + 1)
  const dupes = Array.from(seen).filter(([, c]) => c > 1).map(([n]) => n)
  if (dupes.length) problems.push({ level: 'bad', text: `Used twice: ${list(dupes)}`, fix: 'Each museum name must be on one node only' })
  // ── Near-misses: names that look like ours but don't match ──
  const misses = rawNames.filter((n) => !strict(n) && !NAMES.desktop.test(n) && /^(pin|cam|light|key|focus|intro)/i.test(n))
    .map((n) => ({ n, s: suggest(n) })).filter((x) => x.s && x.s !== x.n)
  for (const { n, s } of misses.slice(0, 8)) problems.push({ level: 'warn', text: `“${n}” looks like a museum name but doesn’t match`, fix: `Did you mean ${s}?` })

  // ── Load it as the museum would ──
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data.slice(0), '')
  const root = gltf.scene
  root.updateMatrixWorld(true)

  // Pins
  const pinNodes = new Map<number, THREE.Object3D>()
  root.traverse((o) => { const m = NAMES.pin.exec(o.name.trim()); if (m && !pinNodes.has(Number(m[1]))) pinNodes.set(Number(m[1]), o) })
  const pinNums = Array.from(pinNodes.keys()).sort((a, b) => a - b)
  const missingPins = [1, 2, 3, 4, 5, 6].filter((n) => !pinNodes.has(n))
  if (pinNums.length) {
    const turned = pinNums.filter((n) => !pinNodes.get(n)!.getWorldQuaternion(new THREE.Quaternion()).equals(new THREE.Quaternion()))
    recognised.push({ level: 'ok', text: `Pin spots: ${list(pinNums.map((n) => `PIN_${n}`))}${turned.length ? ` — ${turned.length} turned to face their own way` : ''}` })
  }
  if (missingPins.length === 6) problems.push({ level: 'bad', text: 'No pin spots', fix: 'Add nulls named PIN_1 … PIN_6 where the pins should float' })
  else if (missingPins.length) problems.push({ level: 'warn', text: `Missing ${list(missingPins.map((n) => `PIN_${n}`))}`, fix: 'Those pins fall back to the gallery’s own rows — add the nulls' })
  const extraPins = pinNums.filter((n) => n > 6)
  if (extraPins.length) problems.push({ level: 'info', text: `${list(extraPins.map((n) => `PIN_${n}`))} — the museum shows 6 pins, these are ignored` })

  // Animation, split as the museum splits it
  const roleTime = new Map<string, number>()
  const animatedLoops = new Set<string>()
  const lensAnimated = new Set<string>()
  let constantTracks = 0, keyframes = 0
  for (const clip of gltf.animations) {
    for (const t of clip.tracks) {
      const { nodeName } = THREE.PropertyBinding.parseTrackName(t.name)
      const target = root.getObjectByName(nodeName) ?? null
      const role = roleOf(target, root)
      const end = t.times.length ? t.times[t.times.length - 1] : 0
      roleTime.set(role, Math.max(roleTime.get(role) ?? 0, end))
      if (role === 'loop' && target) animatedLoops.add(target.name)
      if (target && NAMES.lens.test(target.name.trim())) lensAnimated.add(target.name.trim().toUpperCase())
      keyframes += t.times.length
      const size = t.getValueSize(), v = t.values
      let still = true
      for (let i = size; i < v.length && still; i++) if (Math.abs(v[i] - v[i % size]) > 1e-6) still = false
      if (still && t.times.length > 2) constantTracks++
    }
  }

  // Cameras and their lenses
  const cams = new Map<string, THREE.Object3D>(), lenses = new Map<string, THREE.Object3D>()
  root.traverse((o) => {
    const n = o.name.trim(); let m: RegExpExecArray | null
    if ((m = NAMES.lens.exec(n))) lenses.set(camKey(m), o)
    else if ((m = NAMES.cam.exec(n)) && !cams.has(camKey(m))) cams.set(camKey(m), o)
  })
  const camOf = (o: THREE.Object3D) => { let c: THREE.PerspectiveCamera | null = null; o.traverse((x) => { if (!c && (x as THREE.PerspectiveCamera).isPerspectiveCamera) c = x as THREE.PerspectiveCamera }); return c as THREE.PerspectiveCamera | null }
  const lensText = (key: string, cam: THREE.PerspectiveCamera) => {
    const l = lenses.get(key)
    if (!l) return `${Math.round(12 / Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2))} mm (from the camera)`
    const parts = [`${Math.round(l.position.x)} mm`]
    if (l.position.y > 0) parts.push(`f/${l.position.y.toFixed(1)}`)
    if (lensAnimated.has(`CAM_${key}_LENS`)) parts.push('animated')
    return `lens null: ${parts.join(', ')}`
  }
  for (const [key, node] of Array.from(cams)) {
    const cam = camOf(node)
    if (!cam) { problems.push({ level: 'bad', text: `CAM_${key} has no camera in it`, fix: 'Name the camera itself (or the null it sits in) CAM_…' }); continue }
    const len = roleTime.get(`cam:${key}`) ?? 0
    const what = key === 'MAIN' ? 'The overview' : key === 'INTRO' ? 'The opening shot' : `Close-up flight for pin ${key.slice(4)}`
    recognised.push({ level: 'ok', text: `CAM_${key} — ${what}: ${len > 0 ? `${len.toFixed(1)} s${key === 'MAIN' ? ' loop' : ''}` : 'a still camera'}, ${lensText(key, cam)}` })
    if (key.startsWith('PIN_') && len > BUDGET.flightS) problems.push({ level: 'warn', text: `CAM_${key}’s flight is ${len.toFixed(1)} s`, fix: 'Flights over ~4 s feel slow — collectors click through pins; 1.5–3 s reads best' })
    if (key === 'INTRO' && len > BUDGET.introS) problems.push({ level: 'warn', text: `The opening shot is ${len.toFixed(1)} s`, fix: 'It plays every time the museum opens — keep it under ~10 s' })
    if (key.startsWith('PIN_') && len === 0) problems.push({ level: 'info', text: `CAM_${key} is still — the camera glides to it (bake a move to fly a path)` })
    const l = lenses.get(key)
    if (l && l.position.x > 0 && l.position.x < 5) problems.push({ level: 'warn', text: `CAM_${key}_LENS X is ${l.position.x.toFixed(2)}`, fix: 'X is the focal length in millimetres, e.g. 35' })
  }
  for (const key of Array.from(lenses.keys())) if (!cams.has(key)) problems.push({ level: 'warn', text: `CAM_${key}_LENS has no CAM_${key} beside it` })
  if (!cams.has('MAIN')) problems.push({ level: 'info', text: 'No CAM_MAIN — the gallery frames the pins itself' })
  const flights = pinNums.filter((n) => n <= 6 && !cams.has(`PIN_${n}`))
  if (cams.size && flights.length) problems.push({ level: 'info', text: `No CAM_PIN for ${list(flights.map((n) => `pin ${n}`))} — the gallery’s own close-up is used` })
  if (Array.from(lenses.values()).some((l) => l.position.y > 0)) recognised.push({ level: 'ok', text: 'Depth of field on (a lens has an f-stop) — computers only' })

  // Lights
  const lightNames: string[] = []
  let live = 0, dirs = 0
  root.traverse((o) => {
    const l = o as THREE.Light
    if (!l.isLight) return
    if ((l as THREE.DirectionalLight).isDirectionalLight) dirs++; else live++
    lightNames.push(o.name.trim() || (o.parent?.name ?? ''))
  })
  const hasKey = rawNames.some((n) => NAMES.key.test(n))
  const pinLights = rawNames.map((n) => NAMES.pinLight.exec(n)).filter(Boolean).map((m) => Number(m![1]))
  if (hasKey) recognised.push({ level: 'ok', text: 'LIGHT_KEY — your key light on the pins (the gallery’s is off)' })
  if (pinLights.length) recognised.push({ level: 'ok', text: `Pin lights: ${list(pinLights.map((n) => `PINLIGHT_${n}`))} (the gallery’s spotlight is off there)` })
  if (lightNames.length) recognised.push({ level: 'info', text: `${lightNames.length} light${lightNames.length === 1 ? '' : 's'} in the file: ${list(lightNames.filter(Boolean))}` })

  // Animation roles
  const intro = roleTime.get('intro')
  if (intro) recognised.push({ level: 'ok', text: `INTRO_ animation — plays once as the museum opens (${intro.toFixed(1)} s)` })
  const focusPins = Array.from(roleTime.keys()).filter((r) => r.startsWith('focus:')).map((r) => Number(r.slice(6))).sort((a, b) => a - b)
  if (focusPins.length) recognised.push({ level: 'ok', text: `FOCUS_ animations for ${list(focusPins.map((n) => `pin ${n}`))} — play in the close-up, reverse on the way out` })
  if (animatedLoops.size) recognised.push({ level: 'ok', text: `${animatedLoops.size} animated object${animatedLoops.size === 1 ? '' : 's'} looping: ${list(Array.from(animatedLoops))}` })
  const desktopOnly = rawNames.filter((n) => NAMES.desktop.test(n))
  if (desktopOnly.length) recognised.push({ level: 'ok', text: `${desktopOnly.length} left out on phones (…_desktop): ${list(desktopOnly)}` })

  // ── Cost ──
  let triangles = 0, draws = 0, transparent = 0, doubleSided = 0, phoneTriangles = 0
  const textures = new Map<THREE.Texture, number>()
  const materials = new Set<THREE.Material>()
  let skinnedJoints = 0
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const g = mesh.geometry
    const tris = (g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3
    triangles += tris
    let hiddenOnPhone = false
    for (let x: THREE.Object3D | null = o; x; x = x.parent) if (NAMES.desktop.test(x.name.trim())) hiddenOnPhone = true
    if (!hiddenOnPhone) phoneTriangles += tris
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    draws += Math.max(1, g.groups.length || mats.length)
    for (const m of mats) {
      materials.add(m)
      for (const v of Object.values(m)) {
        if (!(v instanceof THREE.Texture) || textures.has(v)) continue
        const img = v.image as { width?: number; height?: number } | undefined
        textures.set(v, Math.max(img?.width ?? 0, img?.height ?? 0) * Math.min(img?.width ?? 0, img?.height ?? 0))
      }
    }
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) skinnedJoints = Math.max(skinnedJoints, (mesh as THREE.SkinnedMesh).skeleton.bones.length)
  })
  for (const m of Array.from(materials)) { if (m.transparent) transparent++; if (m.side === THREE.DoubleSide) doubleSided++ }
  const gpuMB = MB(Array.from(textures.values()).reduce((a, px) => a + px * 4 * 1.33, 0))
  const bigTextures = Array.from(textures.keys()).filter((t) => { const i = t.image as { width?: number; height?: number }; return Math.max(i?.width ?? 0, i?.height ?? 0) > BUDGET.textureSide })

  const tri = Math.round(triangles), ptri = Math.round(phoneTriangles)
  speed.push({ level: tri > BUDGET.desktopTriangles * 2 ? 'bad' : tri > BUDGET.desktopTriangles ? 'warn' : 'ok', text: `${tri.toLocaleString()} triangles on computers (aim under ${BUDGET.desktopTriangles.toLocaleString()})`, fix: tri > BUDGET.desktopTriangles ? 'Decimate background geometry; use normal maps for small detail' : undefined })
  speed.push({ level: ptri > BUDGET.phoneTriangles * 2 ? 'warn' : ptri > BUDGET.phoneTriangles ? 'warn' : 'ok', text: `${ptri.toLocaleString()} triangles on phones (aim under ${BUDGET.phoneTriangles.toLocaleString()})`, fix: ptri > BUDGET.phoneTriangles ? 'Name heavy extras …_desktop so phones skip them' : undefined })
  speed.push({ level: draws > BUDGET.draws * 2 ? 'bad' : draws > BUDGET.draws ? 'warn' : 'ok', text: `${draws} draws (objects × materials — aim under ${BUDGET.draws})`, fix: draws > BUDGET.draws ? 'Merge static objects that share a material; instance repeated ones' : undefined })
  speed.push({ level: gpuMB > BUDGET.gpuTextureMB * 2 ? 'bad' : gpuMB > BUDGET.gpuTextureMB ? 'warn' : 'ok', text: `${textures.size} textures, ~${Math.round(gpuMB)} MB of graphics memory (aim under ${BUDGET.gpuTextureMB})`, fix: gpuMB > BUDGET.gpuTextureMB ? 'Atlas small textures together; 2K at most' : undefined })
  if (bigTextures.length) speed.push({ level: 'warn', text: `${bigTextures.length} texture${bigTextures.length === 1 ? ' is' : 's are'} over ${BUDGET.textureSide} px`, fix: 'Scale them to 2048 — a 4K texture is ~90 MB on the graphics card' })
  speed.push({ level: live > BUDGET.liveLights ? 'warn' : 'ok', text: `${live} point/spot light${live === 1 ? '' : 's'} + ${dirs} sun light${dirs === 1 ? '' : 's'} (aim ≤ ${BUDGET.liveLights} point/spot)`, fix: live > BUDGET.liveLights ? 'Every live light costs on every surface — bake the room’s lighting into its textures' : undefined })
  if (transparent > 8) speed.push({ level: 'warn', text: `${transparent} see-through materials`, fix: 'Layered transparency is slow on phones — use alpha-clip (Mask) for leaves and cut-outs' })
  if (used.includes('KHR_materials_transmission')) speed.push({ level: 'warn', text: 'Glass with transmission — it draws the scene an extra time', fix: 'Use plain transparency for glass, or keep it to one small object' })
  if (skinnedJoints > 80) speed.push({ level: 'warn', text: `A rig with ${skinnedJoints} bones`, fix: 'Bake simple motion to object transforms, or simplify the rig' })
  if (constantTracks > 0) speed.push({ level: 'info', text: `${constantTracks} animation channel${constantTracks === 1 ? '' : 's'} never move`, fix: 'Remove unchanging keys before export (smaller file)' })

  // ── Where the bytes go ──
  const views: Json[] = json.bufferViews ?? []
  const viewBytes = (i: number | undefined) => (i === undefined ? 0 : views[i]?.extensions?.EXT_meshopt_compression?.byteLength ?? views[i]?.byteLength ?? 0)
  const accessors: Json[] = json.accessors ?? []
  const counted = new Set<number>()
  const take = (i: number | undefined) => { if (i === undefined || counted.has(i)) return 0; counted.add(i); return viewBytes(i) }
  let texBytes = 0, geoBytes = 0, animBytes = 0
  for (const img of json.images ?? []) texBytes += take(img.bufferView)
  for (const mesh of json.meshes ?? []) for (const p of mesh.primitives ?? []) {
    for (const a of Object.values(p.attributes ?? {}) as number[]) geoBytes += take(accessors[a]?.bufferView)
    if (p.indices !== undefined) geoBytes += take(accessors[p.indices]?.bufferView)
    for (const t of p.targets ?? []) for (const a of Object.values(t) as number[]) geoBytes += take(accessors[a]?.bufferView)
  }
  for (const an of json.animations ?? []) for (const sm of an.samplers ?? []) { animBytes += take(accessors[sm.input]?.bufferView); animBytes += take(accessors[sm.output]?.bufferView) }
  const total = data.byteLength
  const size = { textures: texBytes, geometry: geoBytes, animation: animBytes, other: Math.max(0, total - texBytes - geoBytes - animBytes), total }
  const fileMB = MB(total)
  speed.unshift({ level: fileMB > BUDGET.maxFileMB ? 'bad' : fileMB > BUDGET.fileMB ? 'warn' : 'ok', text: `${fileMB.toFixed(1)} MB to download (aim under ${BUDGET.fileMB}; ${BUDGET.maxFileMB} at most)`, fix: fileMB > BUDGET.fileMB ? 'gltfpack -cc compresses meshes and animation; JPEG/WebP for colour textures' : undefined })
  if (!used.includes('EXT_meshopt_compression') && MB(geoBytes + animBytes) > 4) speed.push({ level: 'warn', text: `Meshes and animation aren’t compressed (${MB(geoBytes + animBytes).toFixed(1)} MB)`, fix: 'Run gltfpack -cc on the export — usually 3–5× smaller' })
  if (animBytes > total * 0.3 && MB(animBytes) > 2) speed.push({ level: 'warn', text: `Animation is ${Math.round((animBytes / total) * 100)}% of the file (${keyframes.toLocaleString()} keys)`, fix: 'Bake at fewer frames, or only the objects that move' })
  const pngBytes = (json.images ?? []).filter((i: Json) => i.mimeType === 'image/png').reduce((a: number, i: Json) => a + viewBytes(i.bufferView), 0)
  if (MB(pngBytes) > 4) speed.push({ level: 'info', text: `${MB(pngBytes).toFixed(1)} MB of PNG textures`, fix: 'JPEG or WebP is far smaller for colour maps (keep PNG for alpha)' })

  disposeObject(root)
  const blocking = [...problems, ...speed].some((c) => c.level === 'bad')
  return { recognised, problems, speed, size, blocking }
}
