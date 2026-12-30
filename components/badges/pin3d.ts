import * as THREE from 'three'
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { PIN_SILHOUETTE, PIN_STAR, PIN_RIBBON } from './BadgePin'
import { buildRelief, disposeRelief, loadReliefBuild, type ReliefLook } from './pinRelief'
import { addBackHardware, assemblePin, type PinBackId } from './pinBacks'
import { badgeAsset } from '@/lib/badgeAssets'
import { reliefBuildKey } from '@/lib/reliefBuild'
import { detailSlots, lenticularPictures, reliefSettings } from '@/lib/reliefStudio'
import type { BadgeDef } from '@/lib/badges'
import { layerSource, pinFields, sampleLayer, sceneMoves, sceneOf, sceneTime, type LayerArt, type LayerSource, type PinScene, type SceneLayer, type ShapeKind, type ShapeLook, type Vec3 } from '@/lib/pinScene'

// A Haven Badge as a real 3D object — shared by the inspect view (PinInspector.tsx) and the profile's
// Pin Display gallery (PinGallery.tsx), so both show exactly the same pin:
// - a badge's own `model` (.glb/.gltf) with a standard Haven pin back,
// - else a relief built from its uploaded art (the Relief Studio's saved build, finish and normal maps),
// - else a stand-in built from its 2D SVG art (a bevelled gold body with an enamel face).

const TEX_W = 1000
const TEX_H = 1120 // the art's 100 × 112 viewBox

/** A badge's model, assembled with its pin back. Pins are shipped meshopt-compressed. */
export async function loadPinModel(url: string, back?: PinBackId, frontPositiveZ?: boolean, onProgress?: (fraction: number) => void): Promise<THREE.Group> {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url, (e) => {
    // Size unknown (e.g. an older cached copy without it): ease toward full by bytes received
    onProgress?.(e.lengthComputable && e.total ? e.loaded / e.total : 1 - Math.exp(-e.loaded / 8e6))
  })
  onProgress?.(1)
  await new Promise((r) => setTimeout(r, 0)) // let a progress bar paint before the heavy assembly
  // Front half of the model + a standard Haven pin back (pinBacks.ts)
  return assemblePin(gltf.scene, back, frontPositiveZ)
}

/** The relief look's arguments for a badge, as the inspect view builds it (tier 1 = the Grayscale look) */
export function reliefArgs(def: LayerArt, tier: number) {
  const key = reliefBuildKey(def.imageUrl!, def.finishMapUrl, def.relief?.holeSmooth, def.relief?.artHoles)
  const build = def.reliefBuildUrl && def.reliefBuildKey === key ? { url: badgeAsset(def.reliefBuildUrl)!, key } : undefined
  const look: ReliefLook = {
    ...def.relief,
    meshDetail: def.meshDetail,
    tier: tier === 1 ? (1 as const) : undefined,
    lenticular: def.relief ? lenticularPictures(reliefSettings(def.relief), def.imageUrl!).map((set) => set.map((u) => badgeAsset(u)!)) : undefined,
    detailSlots: def.relief && def.detailMapUrl ? detailSlots(reliefSettings(def.relief)).slots : undefined,
    backImage: def.relief?.backImage ? badgeAsset(def.relief.backImage) : undefined,
    // the pin back is the Studio's choice only (None = none). A pin without Studio settings keeps the
    // clutch every relief pin had before the Body tab (reliefSettings() gives an old relief the same).
    pinBack: def.relief ? reliefSettings(def.relief).pinBack : 'classic',
    materialUrl: def.materialMapUrl ? badgeAsset(def.materialMapUrl) : undefined,
  }
  return { url: badgeAsset(def.imageUrl)!, depthUrl: badgeAsset(def.depthMapUrl), look, finishUrl: badgeAsset(def.finishMapUrl), detailUrl: badgeAsset(def.detailMapUrl), build }
}

/** HavenRelief's object-space normal map, laid on a relief's face (it REPLACES the displaced mesh's
 *  normals rather than tilting them a second time) */
export function applyReliefNormalMap(mat: THREE.MeshPhysicalMaterial, tex: THREE.Texture) {
  mat.normalMap = tex
  mat.normalMapType = THREE.ObjectSpaceNormalMap
  mat.needsUpdate = true
}

// Pictures already asked for (prefetchPin) — kept so the browser holds them until they're used
const prefetched = new Map<string, HTMLImageElement>()

/** Start downloading everything a pin is built from, without building it — so a row of pins (the
 *  Pin Museum) downloads all at once while the first one is still being built. Same CORS mode as the
 *  builder's own loads, so they come straight from the browser's cache. */
export function prefetchPin(def: BadgeDef, tier: number) {
  if (def.model || !def.imageUrl) return
  const a = reliefArgs(def, tier)
  for (const url of [a.url, a.depthUrl, a.finishUrl, a.detailUrl, badgeAsset(def.normalMapUrl)]) {
    if (!url || prefetched.has(url)) continue
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.src = url
    prefetched.set(url, img)
    if (prefetched.size > 60) prefetched.delete(prefetched.keys().next().value!)
  }
  if (a.depthUrl && a.build) void loadReliefBuild(a.build.url, a.build.key)
}

/** The whole pin for a badge, whichever way it's made (see the top of this file). `svg` is the
 *  badge's 2D art (a rendered <BadgePin art size={100}/>), used only when it has no model or picture. */
export async function buildPinObject(def: BadgeDef, tier: number, maxAnisotropy: number, svg?: SVGSVGElement | null,
  opts?: { light?: boolean }): Promise<THREE.Object3D> {
  const scene = sceneOf(def.scene)
  if (scene) return (await buildScenePin(scene, pinFields(def), tier, maxAnisotropy, opts)).group
  if (def.model) return loadPinModel(badgeAsset(def.model)!, def.pinBack, def.modelFrontPositiveZ)
  if (def.imageUrl) {
    const a = reliefArgs(def, tier)
    // the normal map loads alongside the relief's own pictures, not after them
    const normal = def.normalMapUrl ? new THREE.TextureLoader().setCrossOrigin('anonymous').loadAsync(badgeAsset(def.normalMapUrl)!) : null
    normal?.catch(() => {}) // (awaited below; this only stops an early failure counting as unhandled)
    const r = await buildRelief(a.url, maxAnisotropy, a.depthUrl, a.look, a.finishUrl, a.detailUrl, a.build, opts)
    if (normal) applyReliefNormalMap(r.faceMaterial, await normal)
    return r.group
  }
  if (!svg) throw new Error('No art for this pin')
  return buildStandIn(await svgToCanvas(svg)).group
}

// ── Layered, animated pins (lib/pinScene.ts) ──────────────────────────────────────────────────

/** One layer's pin: its relief (or model), with the pin back only on the base */
export async function buildLayerPin(art: LayerArt, base: boolean, tier: number, maxAnisotropy: number, opts?: { light?: boolean }): Promise<THREE.Object3D> {
  if (art.model) {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(badgeAsset(art.model)!)
    return base ? assemblePin(gltf.scene, art.pinBack, art.modelFrontPositiveZ) : gltf.scene
  }
  if (!art.imageUrl) throw new Error('This layer has no art')
  const a = reliefArgs(art, tier)
  const look = base ? a.look : { ...a.look, pinBack: 'none' as const }
  const normal = art.normalMapUrl ? new THREE.TextureLoader().setCrossOrigin('anonymous').loadAsync(badgeAsset(art.normalMapUrl)!) : null
  normal?.catch(() => {})
  const r = await buildRelief(a.url, maxAnisotropy, a.depthUrl, look, a.finishUrl, a.detailUrl, a.build, opts)
  if (normal) applyReliefNormalMap(r.faceMaterial, await normal)
  return r.group
}

/** A layer's two holders: `outer` is placed and turned (at the layer's place + its pivot), `inner`
 *  shifts the pin back by the pivot — so it turns round the pivot, not its centre */
export interface LayerRig { outer: THREE.Group; inner: THREE.Group }

/** A layer from what it's made of: a pin (buildLayerPin) or a built-in shape */
export async function buildLayerFrom(src: LayerSource, base: boolean, tier: number, maxAnisotropy: number, opts?: { light?: boolean }): Promise<THREE.Object3D> {
  if (!('shape' in src)) return buildLayerPin(src.art, base, tier, maxAnisotropy, opts)
  const g = buildShape(src.shape)
  if (src.look) lookShape(g, src.look)
  return g
}

/** A shape's chosen metal: every part takes the colour (a part's own shade kept, `userData.tint`) and the
 *  roughness (a brushed part a little rougher than a polished one, as made) */
export function lookShape(g: THREE.Object3D, look: ShapeLook) {
  const seen = new Set<THREE.Material>()
  g.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined
    if (!m || seen.has(m) || !('roughness' in m)) return
    seen.add(m)
    const shade = typeof m.userData.tint === 'number' ? m.userData.tint : 0
    if (look.color) m.color.set(look.color).offsetHSL(0, 0, shade)
    if (look.rough !== undefined) m.roughness = Math.min(1, Math.max(0.02, look.rough + (shade < 0 ? 0.16 : 0)))
  })
}

/** A built-in shape (lib/pinScene.ts SHAPES), in pin units, in the pins' gold. The hinge's barrel
 *  runs up the Y axis through the origin, so a layer turning round its centre turns round the barrel. */
export function buildShape(kind: ShapeKind): THREE.Group {
  const g = new THREE.Group()
  g.userData.shape = kind
  // a pin back: the standard hardware, its mounting face at z = 0, sticking out toward −z
  if (kind.startsWith('back-')) { addBackHardware(g, 0, kind.slice(5)); return g }
  const gold = new THREE.MeshPhysicalMaterial({ color: 0xd6a646, metalness: 1, roughness: 0.28, clearcoat: 0.3 })
  const L = 0.3, R = 0.024, N = 5, GAP = 0.005, B = 0.004
  const seg = (L - GAP * (N - 1)) / N
  // a knuckle: a short tube with rounded ends (lathe profile), round the Y axis
  const knuckle = (h: number, r: number) => {
    const pts: THREE.Vector2[] = [new THREE.Vector2(0, -h / 2)]
    for (let i = 0; i <= 6; i++) { const a = (-Math.PI / 2) + (i / 6) * (Math.PI / 2); pts.push(new THREE.Vector2(r - B + Math.cos(a) * B, -h / 2 + B + Math.sin(a) * B)) }
    for (let i = 0; i <= 6; i++) { const a = (i / 6) * (Math.PI / 2); pts.push(new THREE.Vector2(r - B + Math.cos(a) * B, h / 2 - B + Math.sin(a) * B)) }
    pts.push(new THREE.Vector2(0, h / 2))
    return new THREE.LatheGeometry(pts, 40)
  }
  for (let i = 0; i < N; i++) {
    const m = new THREE.Mesh(knuckle(seg, R), gold)
    m.position.y = -L / 2 + seg / 2 + i * (seg + GAP)
    g.add(m)
  }
  // the pin through it, showing in the gaps and as a domed cap at each end
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(R * 0.45, R * 0.45, L, 24), gold))
  for (const y of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(R * 0.5, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), gold)
    cap.position.y = y * L / 2
    if (y < 0) cap.rotation.x = Math.PI
    g.add(cap)
  }
  if (kind === 'hinge') {
    // a leaf each side: a thin rounded plate with two rivets
    const W = 0.1, T = 0.012
    const plate = new THREE.Shape()
    const r = 0.012, hw = W / 2, hh = (L * 0.94) / 2
    plate.moveTo(-hw + r, -hh); plate.lineTo(hw - r, -hh); plate.quadraticCurveTo(hw, -hh, hw, -hh + r)
    plate.lineTo(hw, hh - r); plate.quadraticCurveTo(hw, hh, hw - r, hh); plate.lineTo(-hw + r, hh)
    plate.quadraticCurveTo(-hw, hh, -hw, hh - r); plate.lineTo(-hw, -hh + r); plate.quadraticCurveTo(-hw, -hh, -hw + r, -hh)
    const leafGeo = new THREE.ExtrudeGeometry(plate, { depth: T, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2, curveSegments: 8 })
    leafGeo.translate(0, 0, -T / 2)
    for (const side of [-1, 1]) {
      const leaf = new THREE.Mesh(leafGeo, gold)
      leaf.position.x = side * (W / 2 + R * 0.55)
      g.add(leaf)
      for (const y of [-0.08, 0.08]) {
        const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.009, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), gold)
        rivet.rotation.x = Math.PI / 2
        rivet.position.set(side * (W / 2 + R * 0.55 + 0.012), y, T / 2 + 0.002)
        g.add(rivet)
      }
    }
  }
  return g
}

/** How heavy an object is to draw: its triangles and vertices */
export function geometryStats(obj: THREE.Object3D): { triangles: number; vertices: number } {
  let triangles = 0, vertices = 0
  obj.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || !m.geometry) return
    const pos = m.geometry.attributes.position
    if (!pos) return
    vertices += pos.count
    triangles += (m.geometry.index ? m.geometry.index.count : pos.count) / 3
  })
  return { triangles: Math.round(triangles), vertices }
}

export function makeLayerRig(): LayerRig {
  const outer = new THREE.Group(), inner = new THREE.Group()
  // Z turns first, round the layer's own face (a gear spins on its face however it's tilted), then Y
  // round its upright, then X tilts it — R = Rx·Ry·Rz (2026-12-30; was ZYX, never live)
  outer.rotation.order = 'XYZ'
  outer.add(inner)
  return { outer, inner }
}

const D2R = Math.PI / 180
/** Put a layer's rig where it is at that place and turn */
export function poseLayerRig(rig: LayerRig, l: SceneLayer, pos: Vec3, rot: Vec3) {
  const s = l.scale
  rig.outer.position.set(pos[0] + l.pivot[0] * s, pos[1] + l.pivot[1] * s, pos[2] + l.pivot[2] * s)
  rig.outer.rotation.set(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R)
  rig.outer.scale.setScalar(s)
  rig.inner.position.set(-l.pivot[0], -l.pivot[1], -l.pivot[2])
  rig.outer.visible = !l.hidden
}

export interface ScenePin {
  group: THREE.Group
  /** Pose every layer at playing time t (seconds since it started) */
  animate: (t: number) => void
  moves: boolean
}

/** A badge's scene as one 3D object (`self` = the badge's own pin fields, for its SELF layers). Its
 *  `userData.animate(t)` poses it (the viewers call it every frame while `userData.moves`). A layer
 *  that fails to build, or whose part is gone or unfinished, is left out rather than losing the pin. */
export async function buildScenePin(scene: PinScene, self: LayerArt, tier: number, maxAnisotropy: number, opts?: { light?: boolean }): Promise<ScenePin> {
  const group = new THREE.Group()
  const rigs = scene.layers.map(() => makeLayerRig())
  const built = await Promise.allSettled(scene.layers.map((l, i) => {
    const src = layerSource(scene, l, self)
    return src ? buildLayerFrom(src, i === 0, tier, maxAnisotropy, opts) : Promise.reject(new Error('its pin isn’t ready'))
  }))
  built.forEach((b, i) => {
    if (b.status === 'rejected') { console.warn(`Pin layer "${scene.layers[i].name}" didn't build:`, b.reason); return }
    rigs[i].inner.add(b.value)
    group.add(rigs[i].outer)
  })
  if (!group.children.length) throw new Error('None of the layers could be built')
  const animate = (t: number) => {
    const at = sceneTime(scene, t)
    scene.layers.forEach((l, i) => { const p = sampleLayer(l, at); poseLayerRig(rigs[i], l, p.pos, p.rot) })
  }
  animate(0)
  const moves = sceneMoves(scene)
  group.userData.animate = animate
  group.userData.moves = moves
  return { group, animate, moves }
}

// ── The stand-in pin ────────────────────────────────────────────────────────────────────────

// An SVG path (in the art's 100 × 112 units) → a three.js shape centred on the origin, 1 unit = 100.
function pathShape(d: string, scale = 1): THREE.Shape[] {
  const data = new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 112"><path d="${d}"/></svg>`)
  return data.paths.flatMap((p) => SVGLoader.createShapes(p)).map((shape) => {
    const pts = shape.getPoints(32).map((v) => new THREE.Vector2(((v.x - 50) * scale) / 100, ((56 - v.y) * scale) / 100))
    return new THREE.Shape(pts)
  })
}

// Map a flat geometry's xy (pin units) onto the art texture.
function artUVs(geo: THREE.BufferGeometry) {
  const pos = geo.attributes.position, uv = geo.attributes.uv
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) + 0.5, (pos.getY(i) + 0.56) / 1.12)
  uv.needsUpdate = true
}

export function buildStandIn(faceCanvas: HTMLCanvasElement) {
  const group = new THREE.Group()
  const gold = new THREE.MeshPhysicalMaterial({ color: 0xd6a646, metalness: 1, roughness: 0.26, clearcoat: 0.3 })

  // Body: the silhouette extruded with a rounded bevel. Front face sits at z = 0.07.
  const DEPTH = 0.05, BEVEL = 0.02
  const bodyGeo = new THREE.ExtrudeGeometry(pathShape(PIN_SILHOUETTE), { depth: DEPTH, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: 0.014, bevelSegments: 6, curveSegments: 24 })
  group.add(new THREE.Mesh(bodyGeo, gold))
  const FRONT = DEPTH + BEVEL

  // Enamel face: the art as colour; the outer band is metal, the middle glossy enamel.
  const faceTex = new THREE.CanvasTexture(faceCanvas)
  faceTex.colorSpace = THREE.SRGBColorSpace
  const orm = materialMaps()
  const faceMat = new THREE.MeshPhysicalMaterial({
    map: faceTex, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1,
    bumpMap: heightMap(), bumpScale: 3,
    clearcoat: 0.8, clearcoatRoughness: 0.08,
  })
  const faceGeo = new THREE.ShapeGeometry(pathShape(PIN_SILHOUETTE), 24)
  artUVs(faceGeo)
  const face = new THREE.Mesh(faceGeo, faceMat)
  face.position.z = FRONT + 0.0004
  group.add(face)

  // Raised relief: star + ribbon, their tops printed with the same art (so the ribbon keeps its text).
  const reliefMat = new THREE.MeshPhysicalMaterial({ map: faceTex, metalness: 1, roughness: 0.22, clearcoat: 0.5 })
  for (const d of [PIN_STAR, PIN_RIBBON]) {
    const geo = new THREE.ExtrudeGeometry(pathShape(d), { depth: 0.012, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.004, bevelSegments: 3 })
    artUVs(geo)
    const m = new THREE.Mesh(geo, [reliefMat, gold])
    m.position.z = FRONT
    group.add(m)
  }

  // Back: brushed plate with an engraved back stamp, a post and a butterfly clutch.
  const backGeo = new THREE.ShapeGeometry(pathShape(PIN_SILHOUETTE, 0.94), 24)
  artUVs(backGeo)
  const back = new THREE.Mesh(backGeo, new THREE.MeshPhysicalMaterial({ map: backStamp(), metalness: 1, roughness: 0.42, color: 0xd9b25e }))
  back.rotation.y = Math.PI
  back.position.z = -BEVEL - 0.0004
  group.add(back)

  addBackHardware(group, -BEVEL)

  return {
    group,
    setFace(tex: THREE.Texture) { faceMat.map = tex; reliefMat.map = tex; faceMat.needsUpdate = true; reliefMat.needsUpdate = true },
    setNormal(tex: THREE.Texture) { faceMat.normalMap = tex; faceMat.bumpMap = null; faceMat.needsUpdate = true },
  }
}

// The pin post and butterfly clutch on the back, below `backZ`.

// Draw a path (art units) onto a canvas the size of the art texture.
function drawPath(ctx: CanvasRenderingContext2D, d: string, fill: string, scale = 1) {
  ctx.save()
  ctx.scale(TEX_W / 100, TEX_H / 112)
  ctx.translate(50, 56)
  ctx.scale(scale, scale)
  ctx.translate(-50, -56)
  ctx.fillStyle = fill
  ctx.fill(new Path2D(d))
  ctx.restore()
}

function canvas() {
  const c = document.createElement('canvas')
  c.width = TEX_W
  c.height = TEX_H
  return c
}

// Roughness (green) + metalness (blue): the outer band and the inner ring are polished metal, the
// enamel is glossy and non-metallic.
function materialMaps() {
  const c = canvas()
  const ctx = c.getContext('2d')!
  ctx.fillStyle = 'rgb(0,70,255)'
  ctx.fillRect(0, 0, TEX_W, TEX_H)
  drawPath(ctx, PIN_SILHOUETTE, 'rgb(0,30,0)', 0.86)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.NoColorSpace
  return t
}

// Height for the bump map: the rim stands proud of the recessed enamel.
function heightMap() {
  const c = canvas()
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, TEX_W, TEX_H)
  drawPath(ctx, PIN_SILHOUETTE, '#9a9a9a', 0.86)
  ctx.filter = 'blur(3px)'
  ctx.drawImage(c, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.NoColorSpace
  return t
}

// The back of the pin: brushed metal with "TCG HAVEN" stamped in.
function backStamp() {
  const c = canvas()
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#b8b8b8'
  ctx.fillRect(0, 0, TEX_W, TEX_H)
  for (let y = 0; y < TEX_H; y += 3) {
    ctx.fillStyle = `rgba(255,255,255,${0.04 + Math.random() * 0.08})`
    ctx.fillRect(0, y, TEX_W, 1)
  }
  ctx.fillStyle = 'rgba(40,30,15,0.55)'
  ctx.textAlign = 'center'
  ctx.font = '900 64px Inter, system-ui, sans-serif'
  ctx.fillText('TCG HAVEN', TEX_W / 2, TEX_H * 0.36)
  ctx.font = '700 34px Inter, system-ui, sans-serif'
  ctx.fillText('HAVEN BADGES · OFFICIAL PIN', TEX_W / 2, TEX_H * 0.36 + 56)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

// Render the badge's 2D SVG art into a canvas (the stand-in's face texture).
export async function svgToCanvas(svg: SVGSVGElement): Promise<HTMLCanvasElement> {
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('width', String(TEX_W))
  clone.setAttribute('height', String(TEX_H))
  clone.removeAttribute('style')
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const c = canvas()
    c.getContext('2d')!.drawImage(img, 0, 0, TEX_W, TEX_H)
    return c
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function disposeObject(obj: THREE.Object3D) {
  disposeRelief(obj)
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.geometry.dispose()
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const m of mats) {
      for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose()
      m.dispose()
    }
  })
}
