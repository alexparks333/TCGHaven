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
export function reliefArgs(def: BadgeDef, tier: number) {
  const key = reliefBuildKey(def.imageUrl!, def.finishMapUrl, def.relief?.holeSmooth, def.relief?.artHoles)
  const build = def.reliefBuildUrl && def.reliefBuildKey === key ? { url: badgeAsset(def.reliefBuildUrl)!, key } : undefined
  const look: ReliefLook = {
    ...def.relief,
    tier: tier === 1 ? (1 as const) : undefined,
    lenticular: def.relief ? lenticularPictures(reliefSettings(def.relief), def.imageUrl!).map((set) => set.map((u) => badgeAsset(u)!)) : undefined,
    detailSlots: def.relief && def.detailMapUrl ? detailSlots(reliefSettings(def.relief)).slots : undefined,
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
  if (def.model) return loadPinModel(badgeAsset(def.model)!, def.pinBack, def.modelFrontPositiveZ)
  if (def.imageUrl) {
    const a = reliefArgs(def, tier)
    // the normal map loads alongside the relief's own pictures, not after them
    const normal = def.normalMapUrl ? new THREE.TextureLoader().setCrossOrigin('anonymous').loadAsync(badgeAsset(def.normalMapUrl)!) : null
    normal?.catch(() => {}) // (awaited below; this only stops an early failure counting as unhandled)
    const r = await buildRelief(a.url, maxAnisotropy, a.depthUrl, a.look, a.finishUrl, a.detailUrl, a.build, opts)
    addBackHardware(r.group, r.backZ)
    if (normal) applyReliefNormalMap(r.faceMaterial, await normal)
    return r.group
  }
  if (!svg) throw new Error('No art for this pin')
  return buildStandIn(await svgToCanvas(svg)).group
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
