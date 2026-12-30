import * as THREE from 'three'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { HOLE_SMOOTH, RELIEF_BUILD_VERSION } from '@/lib/reliefBuild'
import { hasTransparency, whiteToAlpha } from '@/lib/pinArtCutout'
import type { PinBackId } from '@/lib/badges'
import { addBackHardware } from './pinBacks'

// Turns a flat piece of pin art (PNG with transparency — or a picture on a plain white
// background) into a 3D enamel pin, with no hand-made model:
//
//   1. Shape   — the art's outline is traced and extruded into a solid metal body with a bevel.
//   2. Relief  — a height map is estimated from the art (gold filigree and figures stand proud, the
//                painted scene sits recessed, fine detail from local contrast) and a dense grid is
//                displaced by it, so the surface really rises and falls.
//   3. Surface — materials are read from the colours: gold → polished metal, saturated specks →
//                gems (glassy, very glossy), pale cyan → glowing (emissive), the rest → glossy enamel.
//   4. Back    — a brushed back plate in the same outline, ready for the post + clutch.
//
// Everything is computed in the browser from the image (a few hundred ms), so any uploaded art
// gets this treatment automatically.

const N = 1024       // analysis resolution for the height/normal/material maps
const S = N / 512    // blur radii below were tuned at 512 — scale them so the look stays the same
// Relief mesh resolution (GRID × GRID quads): fine on computers, lighter on phones so it stays
// smooth to turn.
const COARSE = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches
const GRID = COARSE ? 320 : 560
// A real relief (HavenRelief): read at the art's full resolution and meshed about twice as densely,
// so the sculpted detail holds up side-on, not just head-on
const HN = 2048
const FINE_GRID = 1100
const COARSE_GRID = 640
const CLEAN_GRID = COARSE ? COARSE_GRID : FINE_GRID
const BODY = 0.035   // metal body thickness
const BEVEL = 0.012
const RELIEF = 0.018 // tallest relief above the body — real pins are shallow (≈⅓ of the body)
// With a real relief map: a die-struck pin's depth (~2% of its width). 0.055 stood taller than the
// whole body — side-on, Jinx was a figurine with smeared walls.
const RELIEF_DEPTH = 0.026
// A real relief's body thickness, front to back (ReliefLook.backing). The default is what the
// bevelled body measured (BODY + both bevels), so every badge saved before the slider keeps its
// size. Keep in step with DEFAULT_RELIEF.backing in lib/reliefStudio.ts.
const BACKING = BODY + 2 * BEVEL

export interface Relief {
  group: THREE.Group
  faceMaterial: THREE.MeshPhysicalMaterial
  backZ: number
  outline: THREE.Shape
}

/** How a real relief is struck: its height (fraction of the pin's width) and how steep a slope
 *  must be to be drawn as plain gold wall (0–1). Set per badge in the Relief Studio. */
export interface ReliefLook {
  /** The mesh's density, 0.1–1 of the full grid (BadgeDef.meshDetail); unset = 1 */
  meshDetail?: number
  depth?: number
  depthScale?: number     // the depth × this (ReliefSettings.depthScale: a piece moved past the top or bottom level); unset = 1
  wall?: number
  lenticular?: string[][] // the Lenticular finish's picture sets, as URLs the browser may load (via badgeAsset)
  tier?: 1 | 3            // which look (setTier): 1 Grayscale, 3 Full; unset = Full
  holeSmooth?: number     // 0–1: how much the art's own holes (its enclosed transparency) are rounded off
  artHoles?: boolean      // cut the art's enclosed transparency out as holes (ReliefSettings.artHoles); unset = no
  metalColor?: string     // the metal of the sides, back and gold walls (hex); unset = the original gold
  metalRough?: number     // its roughness (0–1); unset = as made
  normalStrength?: number // how strongly the normal map tilts the surface (1 = as made, more = deeper detail); unset = 1
  detailSlots?: number[][] // the detail map's slots (lib/reliefStudio.ts detailSlots), when it has one
  backing?: number        // the body's thickness behind the face, as a fraction of the pin's width; unset = BACKING
  // The Studio's Body tab (2026-12-28). Unset = as every pin was before: no hardware, brushed, sharp.
  pinBack?: PinBackId | 'none' // the hardware on the back (pinBacks.ts, as 3D models get)
  hardwareColor?: string  // the pin back's metal (hex); '' = the pin's metal; unset = silver (as it always was)
  hardwareSize?: number   // the pin back's size, 1 = as made
  hardwareX?: number      // where it sits: offset from the middle, fractions of the pin's width (x as seen
                          // from the back, so + is right there: the pin's −x)
  hardwareY?: number
  backFinish?: BackFinish // the back plate: brushed lines, mirror-polished, or a raised pattern
  backHeight?: number     // a raised pattern's height, 0…1 (unset 0.5 — the waffle as it was)
  backScale?: number      // its size, 1 = as made
  backAngle?: number      // its turn, degrees
  backImage?: string      // 'custom': the picture (URL) — its transparency, else its brightness, is the height
  backTile?: boolean      // 'custom': repeated across the back, not once in the middle
  materialUrl?: string    // the kit's material.png (R = metal, G = rough) — used as useMetal / useRough say
  useMetal?: boolean
  useRough?: boolean
  edge?: 'sharp' | 'soft' | 'hard' // the Studio's Straight / Soft bevel (a quarter round from the
  // side wall onto the face) / Hard bevel (a flat chamfer, Blender's one-segment bevel)
  bevel?: number          // the soft edge's width (fraction of the pin's width); unset = SOFT_EDGE
  maps?: number           // 2 = saved since 2026-11-14 (ReliefSettings.maps): a 16-bit depth map, and a normal map with
                          // its strength baked in (normalStrength isn't applied again); unset = 8-bit, the AI's normal map
}

export type BackFinish = 'brushed' | 'polished' | 'waffle' | 'sunburst' | 'rings' | 'diamond' | 'honeycomb' | 'hammered' | 'custom'
/** The finishes with a raised pattern (a bump map, and the Studio's Height / Size / Angle) */
export const RAISED_BACKS: BackFinish[] = ['waffle', 'sunburst', 'rings', 'diamond', 'honeycomb', 'hammered', 'custom']
/** The soft edge's bevel width, as a fraction of the pin's width: unset = SOFT_EDGE (the Studio's
 *  Bevel width slider, up to SOFT_EDGE_MAX — the strip's limits are worked out for the widest) */
export const SOFT_EDGE = 0.004
export const SOFT_EDGE_MAX = 0.03

export { HOLE_SMOOTH }

/** A real relief whose surface can be re-shaped in place — the Relief Studio's live preview. */
export interface LiveRelief extends Relief {
  setHeight(h: Float32Array, size: number, look?: ReliefLook): void
  /** Tints the pixels where mask[i] is set (size²) — the Studio's selected piece; null clears it. */
  setHighlight(mask: Uint8Array | null, size: number): void
  /** Shows a picture on the face in place of the art (the Studio's piece and level views); null = the art. */
  setOverlay(picture: HTMLCanvasElement | null): void
  /** The Lenticular finish's picture sets (each: URLs, left to right), every picture the whole pin
   *  framed like the art. A lenticular pixel's set is in the finish map's blue channel. */
  setLenticular(sets: string[][]): Promise<void>
  /** Which of the badge's two looks (lib/badges.ts badgeTier): 1 Grayscale — no colour, a little
   *  shine, no finishes; 3 Full — as designed. */
  setTier(tier: 1 | 3): void
  /** Each pixel's finish, RGBA (R = FINISHES id in lib/reliefStudio.ts, G/B = its settings), size²;
   *  null = all Auto. Holes are cut when the pin is built (cleanRelief's `holes`), not here. */
  setFinish(finish: Uint8Array | null, size: number): void
  /** The details over the finishes: a map like the finish map (R = slot + 16 × coverage, size²) and
   *  each slot's settings (lib/reliefStudio.ts detailSlots); null = none. */
  setDetails(map: Uint8Array | null, size: number, slots: number[][]): void
  /** How strongly the normal map tilts the surface (ReliefLook.normalStrength) — no re-mesh. */
  setNormalStrength(s: number): void
  /** The face's metalness and roughness from the kit's material.png (PATINA: R = metal, G = rough,
   *  at any size), each on or off; null, or both off = one shiny painted surface, as before. */
  setMaterial(m: { data: Uint8ClampedArray; size: number } | null, metal: boolean, rough: boolean): void
  /** The metal of the sides, back and gold walls (ReliefLook.metalColor / metalRough); no colour = the original gold. */
  setMetal(color?: string, rough?: number): void
}

// Finishes, by id — keep in step with FINISHES in lib/reliefStudio.ts (that's where they're named)
export const FINISH_HOLE = 6

/** `build`: the badge's shape worked out ahead by the Studio (bakeReliefBuild), with the key
 *  (lib/reliefBuild.ts) it must have been made for — pass it only while that matches the badge. */
export async function buildRelief(url: string, maxAnisotropy: number, depthUrl?: string, look?: ReliefLook, finishUrl?: string, detailUrl?: string, build?: { url: string; key: string },
  opts?: { light?: boolean }): Promise<Relief> {
  // Every picture at once (they used to load one after another — a round trip each)
  const wantDetail = !!(depthUrl && detailUrl && look?.detailSlots?.length)
  const wantMaterial = !!(depthUrl && look?.materialUrl && (look.useMetal || look.useRough))
  const [img, baked, depthImg, finishImg, detailImg, materialImg] = await Promise.all([
    loadImage(url),
    depthUrl && build ? loadReliefBuild(build.url, build.key) : null,
    depthUrl ? loadImage(depthUrl) : null,
    depthUrl && finishUrl ? loadImage(finishUrl) : null,
    wantDetail ? loadImage(detailUrl!) : null,
    wantMaterial ? loadImage(look!.materialUrl!) : null,
  ])
  if (!depthUrl || !depthImg) return guessedRelief(img, maxAnisotropy)
  // A real relief height map (HavenRelief / the Relief Studio) is used exactly as made
  const fineHeight = await reliefHeight(depthImg, img, look?.maps === 2) // HN×HN, with its own alpha
  // The Studio's finish map (R = finish id per pixel), when the badge has one
  const finish = finishImg ? readFinish(finishImg, HN) : null
  // `light`: the phone's lighter mesh (also saved in the Studio's build) and a 1024 colour texture —
  // for a pin seen small, like the Pin Museum's, where the fine mesh is a million vertices nobody can
  // see and the texture was shrunk to 1024 straight after anyway (2026-11-30)
  // (Mesh detail: a lighter grid for a small part — made live; the saved build holds only the two
  // standard grids)
  const detail = Math.min(1, Math.max(0.1, look?.meshDetail ?? 1))
  const grid = Math.max(48, Math.round((opts?.light ? COARSE_GRID : CLEAN_GRID) * detail))
  const r = cleanRelief(img, maxAnisotropy, fineHeight.a, HN, grid, baked ? undefined : finishHoles(finish), look?.holeSmooth, !!look?.artHoles, baked ?? undefined, opts?.light ? 1024 : 2048)
  r.setHeight(fineHeight.h, HN, look)
  if (finish) r.setFinish(finish, HN)
  if (detailImg && look?.detailSlots?.length) r.setDetails(readFinish(detailImg, HN), HN, look.detailSlots)
  if (look?.lenticular?.some((s) => s.length)) await r.setLenticular(look.lenticular)
  if (look?.metalColor) r.setMetal(look.metalColor, look.metalRough)
  if (materialImg) {
    const c = document.createElement('canvas')
    c.width = c.height = N
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(materialImg, 0, 0, N, N)
    r.setMaterial({ data: ctx.getImageData(0, 0, N, N).data, size: N }, !!look!.useMetal, !!look!.useRough)
  }
  if (look?.tier === 1) r.setTier(1)
  return r
}

// The finish map's Hole pixels as a mask (HN²), or undefined when it has none
function finishHoles(finish: Uint8Array | null): { mask: Uint8Array; size: number } | undefined {
  if (!finish) return undefined
  const mask = Uint8Array.from({ length: HN * HN }, (_, i) => (finish[i * 4] % 16 === FINISH_HOLE ? 1 : 0))
  return mask.some((v) => v) ? { mask, size: HN } : undefined
}

function readFinish(img: HTMLImageElement, size: number): Uint8Array {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingEnabled = false // ids, not colours: never blend two finishes into a third
  ctx.drawImage(img, 0, 0, size, size)
  return new Uint8Array(ctx.getImageData(0, 0, size, size).data.buffer)
}

/** A real relief's pin: body, back, and a relief surface over the art's cutout (`alpha`, size²)
 *  that setHeight() shapes — as often as it likes, e.g. on every slider move. `holes` (1 = cut
 *  out) goes right through: relief, body and back plate, with the gold skirt lining its edge.
 *  With `artHoles`, transparent areas inside the art (enclosed by the pin, not open to its edge)
 *  are holes too, their edges rounded off by `holeSmooth` (0–1). */
export function cleanRelief(img: HTMLImageElement, maxAnisotropy: number, alpha: Float32Array, size: number, grid: number,
  holes?: { mask: Uint8Array; size: number }, holeSmooth = HOLE_SMOOTH, artHoles = false, baked?: ReliefBuild,
  /** The colour texture's side: 2048, or 1024 for a pin seen small (buildRelief's `light`) */
  artSize = 2048): LiveRelief {
  const A = artSize
  const { rgba } = readPixels(img, N)
  const artAlpha = alphaOf(rgba)
  // The shape (holes, outline, the face cut to the pin): the Studio's, worked out ahead, or now
  let shape: ReliefShape, mesh: ReliefMesh | undefined = baked?.meshes.find((m) => m.grid === grid)
  if (baked) shape = baked.shape
  else {
    const made = reliefShape(artAlpha, alpha, size, holes, holeSmooth, artHoles)
    shape = made.shape
    mesh = reliefMesh(made.cut, size, grid, outlineShape(shape.outline))
  }
  if (!mesh) mesh = reliefMesh(cutAlpha(alpha, size, shape), size, grid, outlineShape(shape.outline)) // made for another grid
  holes = shape.holes ?? undefined
  const art = { raw: shape.raw }
  const classes = classify(rgba, artAlpha)
  solidifyGold(classes) // metal only in solid gold areas, never flecks

  // The art at full resolution, in its own colours
  const full = document.createElement('canvas')
  full.width = full.height = A
  const fctx = full.getContext('2d')!
  fctx.drawImage(img, 0, 0, A, A)
  if (!hasTransparency(rgba)) whiteToAlpha(fctx) // a picture on white: cut the background out
  bleedEdgeColour(full)
  if (art.raw) {
    // The art's holes made opaque (in their edge colour): the geometry cuts them along a smooth
    // outline, and the texture's own alpha test chopped that edge pixel by pixel into spikes
    const px = fctx.getImageData(0, 0, A, A), k = size / A
    for (let i = 0; i < A * A; i++) if (art.raw[Math.floor(Math.floor(i / A) * k) * size + Math.floor((i % A) * k)]) px.data[i * 4 + 3] = 255
    fctx.putImageData(px, 0, 0)
  }
  {
    // Opaque for a few pixels past the art's edge: the face's mesh is already cut along the smooth
    // outline, and its edge vertices sit right on it, where the art is half see-through — the
    // texture's alpha test then nibbled the rim away pixel by pixel (a pixelated edge on the wall).
    // The colour out there is the edge's own (bleedEdgeColour).
    const px = fctx.getImageData(0, 0, A, A)
    const solid = new Uint8Array(A * A)
    for (let i = 0; i < solid.length; i++) solid[i] = px.data[i * 4 + 3] >= 128 ? 1 : 0
    // (12px at 2048: where the smooth outline bridges a notch in the art it runs up to ~4 height-map
    // pixels outside it, and the face there was cut away — a notch in the rim; 2026-12-28)
    const near = dilate(solid, A, Math.max(2, Math.round(12 * A / 2048)))
    for (let i = 0; i < near.length; i++) if (near[i]) px.data[i * 4 + 3] = 255
    fctx.putImageData(px, 0, 0)
  }
  const colorTex = new THREE.CanvasTexture(full)
  colorTex.colorSpace = THREE.SRGBColorSpace
  colorTex.anisotropy = maxAnisotropy
  const glow = emissiveMap(classes, rgba)
  const glowBase = glow.getContext('2d')!.getImageData(0, 0, N, N)
  const emissiveTex = toTexture(glow)
  emissiveTex.colorSpace = THREE.SRGBColorSpace

  // No normal map of our own: the mesh's normals until the HavenRelief normal map is swapped in
  // (the viewer's normalMapUrl, the Studio's kit), as an object-space map that REPLACES the mesh's
  // normals (a tangent-space map of the same relief on the displaced mesh counted every slope
  // twice: pillowy, liquid-looking).
  const faceMaterial = new THREE.MeshPhysicalMaterial({
    map: colorTex,
    alphaTest: 0.5,
    roughnessMap: toTexture(ormMap(classes, rgba, true)), metalnessMap: null, roughness: 1, metalness: 1,
    emissiveMap: emissiveTex, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.5,
    // Both sides. The relief is one thin sheet: the gold skirt only rises as high as its EDGE, and
    // under the raised art there's nothing (a hollow over the cap). Turned edge-on, you look at the
    // raised parts from below — their back — and drawn front-only they vanished: you saw straight
    // into the pin (the far side of the skirt, the bumps behind). Its back is drawn as solid gold
    // metal (installWallShader: a back face is all wall), so from any angle the pin reads as one
    // cast piece. (2026-11-20 — the "see-through edge" bug.)
    side: THREE.DoubleSide,
  })
  faceMaterial.metalnessMap = faceMaterial.roughnessMap
  const finishUniforms = installWallShader(faceMaterial)

  const group = new THREE.Group()
  const outline = outlineShape(shape.outline)
  // Holes are built like the outside edge: the face's mesh is cut at them and its edge pulled onto
  // their smooth edge (cutHoles), and the side wall (the skirt) runs round them too. The flat body
  // parts — the cap and back plate — are cut per pixel by the hole map (holeDiscard): openings
  // triangulated into them folded over on intricate holes and filled them back in with gold. (The
  // face used to be cut per pixel too, with a separate wall standing in each hole: its edge was
  // never as clean as the outside's — wavy and jagged next to a smooth outline.)
  const holeTex = shape.field && holes ? holeTexture(shape.field, holes.size) : null
  const solid = group.children.length
  const { front, gold, cap, back } = addFlushBody(group, outline)
  let backZ = front - BACKING
  const bodyParts = group.children.slice(solid) as THREE.Mesh[] // cut by the hole map once the skirt has copied gold

  // The height carried a few pixels into the holes before the hole's top edge samples it: a height
  // map is 0 where the art is transparent, and the edge (on the border) caught that 0 at every
  // other point — a saw-toothed wall
  let band: HoleBand | null = shape.band
  let edge: EdgeBand | null = null
  function intoHoles(h: Float32Array, hsize: number): Float32Array {
    if (band?.size !== hsize) band = holeBand(holes!, hsize)
    const out = h.slice(), known = Uint8Array.from(band.hole, (v) => 1 - v) // solid, or filled already
    const bandIdx = band.idx
    for (let j = 0; j < bandIdx.length; j++) out[bandIdx[j]] = 0
    // grown outward from the solid side, a pixel ring per pass
    for (let pass = 0; pass < Math.max(3, Math.round(10 * hsize / 2048)) + 1; pass++) {
      const prev = out.slice(), was = known.slice()
      for (let j = 0; j < bandIdx.length; j++) {
        const i = bandIdx[j]
        if (was[i]) continue
        const x = i % hsize
        let best = 0, n = 0
        for (const q of [x > 0 ? i - 1 : -1, x < hsize - 1 ? i + 1 : -1, i - hsize, i + hsize]) {
          if (q < 0 || q >= h.length || !was[q]) continue
          best += prev[q]; n++
        }
        if (n) { out[i] = best / n; known[i] = 1 }
      }
    }
    return out
  }

  // The relief surface, cut cleanly at the pin's outline: triangles outside it are dropped, rather
  // than sloping down to zero (that slope got stretched edge colour — a ragged silver fringe)
  const face = new THREE.PlaneGeometry(1, 1, grid, grid)
  const pos = face.attributes.position
  const idx = face.index!.array
  if (shape.field && holes) mesh = cutHoles(mesh, pos, idx, shape.field, holes.size, shape.loops, grid)
  const keep = keptIndices(idx, mesh.keep)
  face.setIndex(new THREE.BufferAttribute(keep, 1))
  // Its bounds are the pin's, not the whole square: the grid's unused corners stay in the geometry,
  // and measured with them every pin framed as the full picture, margin and all (PinInspector's fit)
  const usedAt = new Uint8Array(pos.count)
  for (let i = 0; i < keep.length; i++) usedAt[keep[i]] = 1
  const used: number[] = []
  for (let i = 0; i < usedAt.length; i++) if (usedAt[i]) used.push(i)
  const faceBounds = () => {
    const b = new THREE.Box3(), v = new THREE.Vector3()
    for (const i of used) b.expandByPoint(v.fromBufferAttribute(pos, i))
    face.boundingBox = b
  }
  faceBounds()
  const wallAttr = new THREE.BufferAttribute(new Float32Array(pos.count), 1)
  face.setAttribute('wall', wallAttr)
  group.add(new THREE.Mesh(face, faceMaterial))

  // The pin's side: one straight gold wall from the relief's cut edge (reliefMesh's rim) right down
  // to the back, its top on the face's edge vertices, which reliefMesh pulled onto the smooth
  // outline. (It used to stop just inside a bevelled body: the bevel bulged out past the face as a
  // lip, and the line where the two met showed as a seam.)
  const rim = mesh.rim
  const uv = face.attributes.uv
  for (let i = 0; i < mesh.snapV.length; i++) {
    const v = mesh.snapV[i], x = mesh.snapXY[i * 2], y = mesh.snapXY[i * 2 + 1]
    pos.setXY(v, x, y)
    uv.setXY(v, x + 0.5, y + 0.5)
  }
  uv.needsUpdate = true
  const skirtPos = new Float32Array(rim.length * 3)
  rim.forEach((v: number, i: number) => {
    const src = v >= 0 ? v : -1 - v
    skirtPos[i * 3] = pos.getX(src); skirtPos[i * 3 + 1] = pos.getY(src)
    skirtPos[i * 3 + 2] = v >= 0 ? front : backZ
  })
  // Its normals: level (the wall stands straight up, whatever the face's height) and smoothed round
  // the outline, crisp only at real corners — flat per segment, a polished side shows every facet.
  // Each edge's normal is the one its triangles' winding gives (pointing in: the wall is drawn
  // double-sided and the renderer turns it outward for the side you see).
  const edges = rim.length / 6
  const edgeN = new Float32Array(edges * 2)
  const edgesAt = new Map<number, number[]>()
  for (let j = 0; j < edges; j++) {
    const a = rim[j * 6], b = rim[j * 6 + 1]
    const nx = pos.getY(a) - pos.getY(b), ny = pos.getX(b) - pos.getX(a), l = Math.hypot(nx, ny) || 1
    edgeN[j * 2] = nx / l; edgeN[j * 2 + 1] = ny / l
    for (const v of [a, b]) { const at = edgesAt.get(v); if (at) at.push(j); else edgesAt.set(v, [j]) }
  }
  const crease = Math.cos(THREE.MathUtils.degToRad(40))
  const skirtNrm = new Float32Array(rim.length * 3)
  rim.forEach((v: number, i: number) => {
    const j = Math.floor(i / 6)
    let x = 0, y = 0
    for (const k of edgesAt.get(v >= 0 ? v : -1 - v) ?? [j]) {
      if (edgeN[k * 2] * edgeN[j * 2] + edgeN[k * 2 + 1] * edgeN[j * 2 + 1] < crease) continue
      x += edgeN[k * 2]; y += edgeN[k * 2 + 1]
    }
    const l = Math.hypot(x, y) || 1
    skirtNrm[i * 3] = x / l; skirtNrm[i * 3 + 1] = y / l
  })
  const skirt = new THREE.BufferGeometry()
  skirt.setAttribute('position', new THREE.BufferAttribute(skirtPos, 3))
  skirt.setAttribute('normal', new THREE.BufferAttribute(skirtNrm, 3))
  // The face's edge vertices, for setHeight
  const edgeV: number[] = []
  const seen = new Set<number>()
  rim.forEach((v: number) => {
    if (v < 0 || seen.has(v)) return
    seen.add(v)
    edgeV.push(v)
  })
  // Each face vertex's distance to the wall's top line (the rim's segments, as placed), up to a
  // little past the soft edge's largest radius: the round is measured from the edge the wall
  // actually stands on — from the art's own edge, it had a flat ledge where the outline bridges a notch
  const rimDist = new Float32Array(pos.count).fill(Infinity)
  {
    const reachD = SOFT_EDGE_MAX * 1.25, segs: number[] = [], bins = new Map<number, number[]>()
    const binOf = (cx: number, cy: number) => (cx + 4096) * 8192 + (cy + 4096)
    for (let j = 0; j < rim.length / 6; j++) {
      const a = rim[j * 6], b = rim[j * 6 + 1], s0 = segs.length
      segs.push(pos.getX(a), pos.getY(a), pos.getX(b), pos.getY(b))
      const x0 = Math.floor(Math.min(segs[s0], segs[s0 + 2]) / reachD), x1 = Math.floor(Math.max(segs[s0], segs[s0 + 2]) / reachD)
      const y0 = Math.floor(Math.min(segs[s0 + 1], segs[s0 + 3]) / reachD), y1 = Math.floor(Math.max(segs[s0 + 1], segs[s0 + 3]) / reachD)
      for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) { const k = binOf(cx, cy); const l = bins.get(k); if (l) l.push(s0); else bins.set(k, [s0]) }
    }
    for (const i of used) {
      const x = pos.getX(i), y = pos.getY(i), cx = Math.floor(x / reachD), cy = Math.floor(y / reachD)
      let best = reachD * reachD
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) for (const s0 of bins.get(binOf(cx + ox, cy + oy)) ?? []) {
        const ax = segs[s0], ay = segs[s0 + 1], dx = segs[s0 + 2] - ax, dy = segs[s0 + 3] - ay, l2 = dx * dx + dy * dy
        const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0
        const d = (ax + t * dx - x) ** 2 + (ay + t * dy - y) ** 2
        if (d < best) best = d
      }
      if (best < reachD * reachD) rimDist[i] = Math.sqrt(best)
    }
    for (const v of edgeV) rimDist[v] = 0
  }
  // The soft edge: its own strip of rows running parallel to the edge round a quarter circle, from
  // the wall's top (its foot, facing out) to the face (facing up), exact normals — drawn on the face's
  // grid it was crinkled: the steep foot fell across a row of vertices at uneven distances from the
  // edge (2026-12-28). The face tucks just under it (setHeight). bevelFrame: the geometry-only part.
  const bevelF = bevelFrame(rim, (v) => pos.getX(v), (v) => pos.getY(v), SOFT_EDGE_MAX)
  const bevelAt = new Map<number, number>() // face vertex → its place in bevelF
  bevelF.verts.forEach((v, k) => bevelAt.set(v, k))
  const BEVEL_ROWS = 16 // (10 left its top rows ~2 cells apart: their chords sagged under the curve)
  const bevelGeo = new THREE.BufferGeometry()
  const bevelPos = new Float32Array(bevelF.verts.length * (BEVEL_ROWS + 1) * 3)
  const bevelNrm = new Float32Array(bevelPos.length)
  bevelGeo.setAttribute('position', new THREE.BufferAttribute(bevelPos, 3))
  bevelGeo.setAttribute('normal', new THREE.BufferAttribute(bevelNrm, 3))
  {
    const tri: number[] = [], R1 = BEVEL_ROWS + 1
    for (let l = 0; l < bevelF.loops.length; l++) {
      const [start, end] = bevelF.loops[l]
      for (let k = start; k < end; k++) {
        const k2 = k + 1 < end ? k + 1 : start
        for (let row = 0; row < BEVEL_ROWS; row++) {
          const a = k * R1 + row, b = k2 * R1 + row
          tri.push(a, b, b + 1, a, b + 1, a + 1)
        }
      }
    }
    bevelGeo.setIndex(tri)
  }
  // per bevel vertex, set by setHeight: the round's width and height here
  const bevelR = new Float32Array(bevelF.verts.length), bevelH = new Float32Array(bevelF.verts.length) // width, height
  const underBevel = new Uint8Array(pos.count) // face vertices tucked under it
  const bevelIdx = bevelGeo.index!.array
  const underTri = new Int32Array(pos.count).fill(-1), underW = new Float32Array(pos.count * 3)
  let underFor = -1
  // which strip triangle each face vertex near the edge sits under (and where in it), for the
  // strip as setHeight last placed it
  function mapUnder(forR: number) {
    underFor = forR
    underTri.fill(-1)
    const C = 2 / grid, bins = new Map<number, number[]>()
    const key = (x: number, y: number) => Math.floor(x / C) * 100003 + Math.floor(y / C)
    const P = bevelPos
    for (let t = 0; t < bevelIdx.length / 3; t++) {
      const a = bevelIdx[t * 3] * 3, b = bevelIdx[t * 3 + 1] * 3, c = bevelIdx[t * 3 + 2] * 3
      const x0 = Math.floor(Math.min(P[a], P[b], P[c]) / C), x1 = Math.floor(Math.max(P[a], P[b], P[c]) / C)
      const y0 = Math.floor(Math.min(P[a + 1], P[b + 1], P[c + 1]) / C), y1 = Math.floor(Math.max(P[a + 1], P[b + 1], P[c + 1]) / C)
      for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) { const k = cx * 100003 + cy; const l = bins.get(k); if (l) l.push(t); else bins.set(k, [t]) }
    }
    for (const i of used) {
      if (!(rimDist[i] < forR * 1.3)) continue
      const x = pos.getX(i), y = pos.getY(i)
      for (const t of bins.get(key(x, y)) ?? []) {
        const a = bevelIdx[t * 3] * 3, b = bevelIdx[t * 3 + 1] * 3, c = bevelIdx[t * 3 + 2] * 3
        const d = (P[b + 1] - P[c + 1]) * (P[a] - P[c]) + (P[c] - P[b]) * (P[a + 1] - P[c + 1])
        if (Math.abs(d) < 1e-14) continue
        const l1 = ((P[b + 1] - P[c + 1]) * (x - P[c]) + (P[c] - P[b]) * (y - P[c + 1])) / d
        const l2 = ((P[c + 1] - P[a + 1]) * (x - P[c]) + (P[a] - P[c]) * (y - P[c + 1])) / d, l3 = 1 - l1 - l2
        if (l1 < -1e-7 || l2 < -1e-7 || l3 < -1e-7) continue
        underTri[i] = t; underW[i * 3] = l1; underW[i * 3 + 1] = l2; underW[i * 3 + 2] = l3
        break
      }
    }
  }
  const skirtMat = gold.clone()
  skirtMat.side = THREE.DoubleSide
  group.add(new THREE.Mesh(skirt, skirtMat))
  // the soft edge (above), in the wall's metal — drawn a hair in front, so where it meets the face
  // (the same surface at its top) the face can't flicker through
  const bevelMat = skirtMat.clone()
  bevelMat.polygonOffset = true
  bevelMat.polygonOffsetFactor = -1
  bevelMat.polygonOffsetUnits = -1
  const bevel = new THREE.Mesh(bevelGeo, bevelMat)
  bevel.visible = false
  group.add(bevel)
  // The back plate and the cap over it in the wall's own footprint (its bottom edge, holes and all),
  // not the traced outline: the wall stands on the snapped face edge, which cuts inside the outline
  // at corners and stops short of sharp tips — the outline's plate stuck out past it there, a lip
  // round the back of the pin. The hole map still cuts them too (holeDiscard), in case a hole
  // doesn't triangulate cleanly.
  const footprint = rimLoops(rim, pos)
  if (footprint.length) {
    cap.geometry.dispose(); cap.geometry = new THREE.ShapeGeometry(footprint, 1)
    back.geometry.dispose(); back.geometry = backPlateGeometry(footprint)
  }

  if (holeTex) for (const m of bodyParts) for (const mat of ([] as THREE.Material[]).concat(m.material)) holeDiscard(mat, holeTex)

  function setHeight(h: Float32Array, hsize: number, look?: ReliefLook) {
    const depth = (look?.depth ?? RELIEF_DEPTH) * (look?.depthScale ?? 1)
    finishUniforms.normalStrength.value = look?.maps === 2 ? 1 : look?.normalStrength ?? 1
    if (holes) h = intoHoles(h, hsize)
    setBacking(look?.backing ?? BACKING)
    setBody(look)
    // The rim levelled off: the height map slopes away just inside the edge, and the row of
    // vertices behind the edge (each a different distance in) caught that slope — a saw-toothed
    // band of steep triangles, drawn as metal teeth, between the wall and the art (2026-12-28)
    // Soft edge: a quarter-round of radius r rolling the face down into the wall (and drawn as
    // metal, setWalls below) — r the look's bevel width, less on a thin pin. Its rim is level right
    // across the round: the art's carving on it made the round bumpy (8% of it, measured)
    // r: the bevel's width, depth: how far down it rolls (the Studio's two sliders) — a quarter
    // ellipse, never deeper than most of the body's thickness. Where the room narrows the width, the
    // depth narrows with it (same shape, smaller). (Depth tied to width and both capped by the
    // thickness, as they first were, the width slider did nothing on a thin pin.)
    // hard: the same strip with a straight profile — every safeguard of the round (no crossing rows,
    // tapering where narrow, the face tucked under) holds for it unchanged
    const hard = look?.edge === 'hard'
    // the hard profile's drop (× its depth) at s = 1 − t up from the top: straight,
    // but for a fillet ≤ 1½ face cells (≤ 20%) at the crease onto the face, q of the way. (Perfectly sharp,
    // that crease cut across the face's grid and its triangles sank into a groove beside it — seams
    // up to 1.4 cells against the round's 0.2.)
    // (its rows bunch toward the crease, s = (1 − t)², so the fillet is drawn, not one facet)
    const hardQ = (rl: number) => Math.min(0.2, 1.5 / grid / Math.max(rl, 1e-6)), hardS = (t: number) => (1 - t) ** 2
    const hardDrop = (s: number, q: number) => (s > q ? s - q / 2 : (s * s) / (2 * q)) / (1 - q / 2)
    const r = look?.edge === 'soft' || hard ? Math.max(0.001, Math.min(SOFT_EDGE_MAX, look.bevel ?? SOFT_EDGE)) : 0
    const depthB = r // one slider: as wide as deep (a quarter circle / a 45° cut), less only where the wall is short
    if (edge?.size !== hsize) edge = edgeBand(alpha, size, holes, hsize, grid)
    h = levelRim(h, edge, r ? Math.max(edge.core, Math.ceil(r * hsize) + 2) : edge.core) // (+2: the art takes up just past the round)
    const zAt = (x: number, y: number) => front + 0.0008 + sample(h, x + 0.5, 0.5 - y, hsize) * depth
    // Every vertex reads the one levelled field at its own spot — the edge ones too: the levelled rim
    // reaches 8px past the edge (the outline is at most ~4px out). Read differently (the highest of
    // three samples further in) the edge stood a step above the row behind it: slivers all along it.
    for (let i = 0; i < pos.count; i++) pos.setZ(i, zAt(pos.getX(i), pos.getY(i)))
    bevel.visible = r > 0
    underBevel.fill(0)
    if (r) {
      // The round is cut from the face's own height field: at each point, the field there less the
      // quarter circle's drop — the face under it computes the same surface (so nothing pokes
      // through), and its top row IS the field (no step where the art takes over). With one height
      // per ray (the field where it ended), the levelled rim's gentle slope left both, measured.
      // Radius rL: bevelFrame's, no more than r here.
      for (let k = 0; k < bevelF.verts.length; k++) {
        // no deeper than most of the wall there (the body and the relief on it)
        const v = bevelF.verts[k], hCap = 0.85 * (zAt(pos.getX(v), pos.getY(v)) - backZ)
        bevelR[k] = Math.min(r, bevelF.r[k]); bevelH[k] = Math.min(hCap, (depthB * bevelR[k]) / r)
      }
      const R1 = BEVEL_ROWS + 1, e = 0.5 / hsize
      for (let k = 0; k < bevelF.verts.length; k++) {
        const v = bevelF.verts[k], ex = pos.getX(v), ey = pos.getY(v), nx = bevelF.n[k * 2], ny = bevelF.n[k * 2 + 1], rl = bevelR[k], hb = bevelH[k]
        for (let row = 0; row <= BEVEL_ROWS; row++) {
          // the profile: in (1 − c) of the width, down (1 − sn) of the depth; its slope c : sn.
          // Soft: a quarter ellipse. Hard: a straight line, one slope all the way (c = sn = 1 for
          // the normal) — a crisp crease at the wall and at the face.
          const t = row / BEVEL_ROWS, phi = t * Math.PI / 2, q = hard ? hardQ(rl) : 0
          // (hard: lit as one flat face, fillet and all — the crisp highlight line at the crease is
          // what reads as straight; lit through its fillet, a small one looked like the soft bevel)
          const c = hard ? 1 : Math.cos(phi), sn = hard ? 1 : Math.sin(phi)
          const d = hard ? rl * (1 - hardS(t)) : rl * (1 - c), o = (k * R1 + row) * 3, x = ex + nx * d, y = ey + ny * d
          bevelPos[o] = x; bevelPos[o + 1] = y; bevelPos[o + 2] = zAt(x, y) - hb * (hard ? hardDrop(hardS(t), q) : 1 - sn)
          // the normal (soft: out at the foot, up at the top; hard: the chamfer's), tilted by the
          // field's slope — near the top a round's becomes the face's own
          const fx = (zAt(x + e, y) - zAt(x - e, y)) / (2 * e), fy = (zAt(x, y + e) - zAt(x, y - e)) / (2 * e)
          let mx = -nx * hb * c - fx * rl * sn, my = -ny * hb * c - fy * rl * sn, mz = rl * sn
          const ml = Math.hypot(mx, my, mz) || 1
          mx /= ml; my /= ml; mz /= ml
          bevelNrm[o] = mx; bevelNrm[o + 1] = my; bevelNrm[o + 2] = mz
        }
      }
      bevelGeo.attributes.position.needsUpdate = true
      bevelGeo.attributes.normal.needsUpdate = true
      bevelGeo.computeBoundingSphere()
      // The face under the round: each vertex takes the drop of the strip triangle right above it
      // (found once per radius — the strip's footprint only changes with r), so the two are one
      // surface and the art outside the round is never touched; a hair under it (more toward the
      // steep foot), the edge exactly at the foot. (Picked by nearest edge instead, the face dipped
      // a little past the round's end where its size changes along the edge.)
      if (underFor !== r + (hard ? 1 : 0)) mapUnder(r + (hard ? 1 : 0)) // (the footprint's rows differ by profile)
      for (let i = 0; i < pos.count; i++) {
        const tri = underTri[i]
        if (tri < 0) continue
        underBevel[i] = 1
        let drop = 0, u = 0, hb = 0
        for (let c = 0; c < 3; c++) {
          const sv = bevelIdx[tri * 3 + c], w = underW[i * 3 + c], row = sv % (BEVEL_ROWS + 1), k = (sv - row) / (BEVEL_ROWS + 1)
          const t = row / BEVEL_ROWS
          drop += w * bevelH[k] * (hard ? hardDrop(hardS(t), hardQ(bevelR[k])) : 1 - Math.sin(t * Math.PI / 2)); u += w * (1 - row / BEVEL_ROWS); hb += w * bevelH[k]
        }
        pos.setZ(i, zAt(pos.getX(i), pos.getY(i)) - drop - Math.min(0.0012, 0.3 * hb) * u - 0.2 * hb * u ** 4)
      }
      for (let k = 0; k < bevelF.verts.length; k++) {
        const v = bevelF.verts[k]
        pos.setZ(v, zAt(pos.getX(v), pos.getY(v)) - bevelH[k]) // the foot, exactly: the wall's top
        underBevel[v] = 1
      }
    }
    pos.needsUpdate = true
    face.computeVertexNormals()
    face.computeBoundingSphere()
    faceBounds()
    rim.forEach((v: number, i: number) => { if (v >= 0) skirtPos[i * 3 + 2] = pos.getZ(v) })
    skirt.attributes.position.needsUpdate = true
    skirt.computeBoundingSphere()
    setWalls(face, wallAttr, look?.wall ?? 0.35)
    if (r) {
      // under the round (each spot's own radius), metal — should any of it show past the strip
      const a = wallAttr.array as Float32Array
      for (let i = 0; i < pos.count; i++) if (underBevel[i]) a[i] = 1
      wallAttr.needsUpdate = true
    }
  }
  // The body's thickness: the face stays where it is and the back moves — the back plate, the
  // cap over it, and the bottom of the side wall (outside and holes)
  function setBacking(t: number) {
    backZ = front - Math.max(0.0025, t) // the Studio's thinnest is 0.003 (≈5% of the default)
    back.position.z = backZ
    cap.position.z = backZ + 0.0004
    rim.forEach((v: number, i: number) => { if (v < 0) skirtPos[i * 3 + 2] = backZ })
    skirt.attributes.position.needsUpdate = true
    skirt.computeBoundingSphere()
  }
  // The Body tab's back and edge (ReliefLook.pinBack / backFinish / edge): each redone only when it
  // changes — setHeight calls this on every reshape
  let hardware: THREE.Group | null = null, bodyKey = '', backPolished = false
  let metalNow: THREE.Color | null = null, hardwareColor: string | undefined
  let backPatKey = 'brushed|1|0||false', backCanvas: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture } | null = null
  // the hardware's metal: its own colour, '' = the pin's, unset = silver (grey on a Grayscale pin,
  // like the rest).
  function tintHardware() {
    if (!hardware) return
    const c = hardwareColor === undefined ? new THREE.Color(0xcfd2d6) : hardwareColor ? new THREE.Color(hardwareColor) : (metalNow ?? new THREE.Color(0xd2a44a)).clone()
    if (tierNow === 1) { const l = c.r * 0.299 + c.g * 0.587 + c.b * 0.114; c.setRGB(l, l, l) }
    hardware.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined
      if (m && typeof m.userData?.tint === 'number') m.color.copy(c).offsetHSL(0, 0, m.userData.tint)
    })
  }
  const backMat = back.material as THREE.MeshPhysicalMaterial
  const madeBackMap = backMat.map
  function setBody(look?: ReliefLook) {
    const pinBack = look?.pinBack ?? 'none', finish = look?.backFinish ?? 'brushed'
    // size and place: only the hardware's transform (built at the origin, facing out from z = 0)
    if (hardware) {
      hardware.position.set(-(look?.hardwareX ?? 0), look?.hardwareY ?? 0, backZ)
      hardware.scale.setScalar(look?.hardwareSize ?? 1)
    }
    if ((look?.hardwareColor) !== hardwareColor) { hardwareColor = look?.hardwareColor; tintHardware() }
    const key = `${pinBack}|${finish}|${backZ}`
    const was = bodyKey.split('|')
    bodyKey = key
    if (was[0] !== pinBack || was[2] !== String(backZ)) {
      if (hardware) { group.remove(hardware); hardware.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose() } }) }
      hardware = null
      if (pinBack !== 'none') {
        hardware = new THREE.Group(); addBackHardware(hardware, 0, pinBack); group.add(hardware); tintHardware()
        hardware.position.set(-(look?.hardwareX ?? 0), look?.hardwareY ?? 0, backZ)
        hardware.scale.setScalar(look?.hardwareSize ?? 1)
      }
    }
    // the finish: its picture redrawn only when the pattern, size, angle or picture change; its
    // height is only the bump's strength
    const raised = RAISED_BACKS.includes(finish)
    const patKey = `${finish}|${look?.backScale ?? 1}|${look?.backAngle ?? 0}|${look?.backImage ?? ''}|${look?.backTile ?? false}`
    if (patKey !== backPatKey) {
      backPatKey = patKey
      if (finish === 'brushed') backMat.map = madeBackMap
      else {
        backCanvas ??= backPlateCanvas()
        drawBack(backCanvas.ctx, finish, look?.backScale ?? 1, look?.backAngle ?? 0, look?.backTile ?? false, null)
        backCanvas.tex.needsUpdate = true
        backMat.map = backCanvas.tex
        // your own picture: drawn plain at once, then again when it has loaded
        const url = finish === 'custom' ? look?.backImage : undefined
        if (url) {
          const want = patKey, img = new Image()
          img.crossOrigin = 'anonymous'
          img.onload = () => {
            if (backPatKey !== want || !backCanvas) return
            drawBack(backCanvas.ctx, finish, look?.backScale ?? 1, look?.backAngle ?? 0, look?.backTile ?? false, img)
            backCanvas.tex.needsUpdate = true
          }
          img.src = url
        }
      }
      backMat.bumpMap = raised ? backMat.map : null
      backMat.needsUpdate = true
    }
    backMat.bumpScale = 3 * (look?.backHeight ?? 0.5)
    if (backPolished !== (finish === 'polished')) {
      backPolished = finish === 'polished'
      setTier(tierNow) // applies the polish (setTier sets every metal's roughness)
    }
  }
  function setHighlight(mask: Uint8Array | null, msize: number) {
    const img = new ImageData(new Uint8ClampedArray(glowBase.data), N, N)
    if (mask) {
      const k = msize / N
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        if (!mask[Math.floor(y * k) * msize + Math.floor(x * k)]) continue
        const o = (y * N + x) * 4
        img.data[o] = Math.max(img.data[o], 40); img.data[o + 1] = Math.max(img.data[o + 1], 150); img.data[o + 2] = Math.max(img.data[o + 2], 210)
      }
    }
    glow.getContext('2d')!.putImageData(img, 0, 0)
    emissiveTex.needsUpdate = true
  }
  let overlayTex: THREE.CanvasTexture | null = null
  function setOverlay(picture: HTMLCanvasElement | null) {
    overlayTex?.dispose()
    overlayTex = picture ? new THREE.CanvasTexture(picture) : null
    if (overlayTex) overlayTex.colorSpace = THREE.SRGBColorSpace
    faceMaterial.map = overlayTex ?? colorTex
    faceMaterial.needsUpdate = true
  }
  function setFinish(finish: Uint8Array | null, fsize: number) {
    finishUniforms.finishMap.value.dispose()
    if (finish) {
      // rows flipped by hand to match the art's texture (row 0 = the top of the art); a data
      // texture's flipY isn't reliable across browsers
      const row = fsize * 4
      const rows = new Uint8Array(fsize * row)
      for (let y = 0; y < fsize; y++) rows.set(finish.subarray(y * row, (y + 1) * row), (fsize - 1 - y) * row)
      const t = new THREE.DataTexture(rows, fsize, fsize, THREE.RGBAFormat, THREE.UnsignedByteType)
      t.magFilter = t.minFilter = THREE.NearestFilter
      t.needsUpdate = true
      finishUniforms.finishMap.value = t
    } else finishUniforms.finishMap.value = blankFinish()
    finishUniforms.hasFinish.value = finish ? 1 : 0
    let clearGem = false
    if (finish) for (let i = 0; i < finish.length; i += 4) if (finish[i] % 16 === 3 && finish[i + 2] > 0) { clearGem = true; break }
    if ((faceMaterial.transmission > 0) !== clearGem) {
      faceMaterial.transmission = clearGem ? 1 : 0
      faceMaterial.thickness = 0.03
      faceMaterial.ior = 1.55
      faceMaterial.needsUpdate = true
    }
  }
  function setDetails(map: Uint8Array | null, msize: number, slots: number[][]) {
    finishUniforms.detailMap.value.dispose()
    if (map && slots.length) {
      const row = msize * 4
      const rows = new Uint8Array(msize * row)
      for (let y = 0; y < msize; y++) rows.set(map.subarray(y * row, (y + 1) * row), (msize - 1 - y) * row) // as setFinish
      const t = new THREE.DataTexture(rows, msize, msize, THREE.RGBAFormat, THREE.UnsignedByteType)
      t.magFilter = t.minFilter = THREE.NearestFilter
      t.needsUpdate = true
      finishUniforms.detailMap.value = t
      slots.slice(0, DETAIL_SLOTS).forEach((s, i) => { finishUniforms.detA.value[i].set(s[0], s[1], s[2], s[3]); finishUniforms.detB.value[i].set(s[4], s[5], s[6], s[7]) })
    } else finishUniforms.detailMap.value = blankFinish()
    finishUniforms.hasDetails.value = map && slots.length ? 1 : 0
  }
  async function setLenticular(sets: string[][]) {
    finishUniforms.lentAtlas.value.dispose()
    // every set's pictures in one texture; each set remembered as (first picture, how many)
    const urls: string[] = []
    finishUniforms.lentSets.value.forEach((v, i) => {
      const set = (sets[i] ?? []).slice(0, Math.max(0, 16 - urls.length))
      v.set(urls.length, set.length)
      urls.push(...set)
    })
    if (!urls.length) { finishUniforms.lentAtlas.value = blankFinish(); finishUniforms.lentGrid.value.set(1, 1, 0); return }
    const frames = await Promise.all(urls.map(loadImage))
    // all the pictures in one texture, a grid of 1024² cells; each fitted into its cell the way the
    // art was fitted onto its square (centred, keeping its shape)
    const F = 1024, cols = Math.ceil(Math.sqrt(frames.length)), rows = Math.ceil(frames.length / cols)
    const atlas = document.createElement('canvas')
    atlas.width = cols * F; atlas.height = rows * F
    const ctx = atlas.getContext('2d')!
    frames.forEach((im, i) => {
      const k = Math.min(F / im.naturalWidth, F / im.naturalHeight), w = im.naturalWidth * k, h = im.naturalHeight * k
      ctx.drawImage(im, (i % cols) * F + (F - w) / 2, Math.floor(i / cols) * F + (F - h) / 2, w, h)
    })
    const t = new THREE.CanvasTexture(atlas)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = maxAnisotropy
    finishUniforms.lentAtlas.value = t
    finishUniforms.lentGrid.value.set(cols, rows, frames.length)
  }
  // The metal (body, skirt, back) follows the tier too: grey for Grayscale, satin below Full
  const metals: { m: THREE.MeshPhysicalMaterial; color: THREE.Color; roughness: number; clearcoat: number; made: [THREE.Color, number] }[] = []
  group.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined
    if (m && m !== faceMaterial && 'clearcoat' in m && !metals.some((x) => x.m === m)) metals.push({ m, color: m.color.clone(), roughness: m.roughness, clearcoat: m.clearcoat, made: [m.color.clone(), m.roughness] })
  })
  let tierNow: 1 | 3 = 3
  // The metal's colour and roughness (the Studio's Global tab): the sides, skirt and hole walls
  // take it as is, the brushed back a touch lighter and rougher (as the gold always was), the
  // relief's gold walls the same colour. No colour = the metal as made.
  function setMetal(color?: string, rough?: number) {
    // the gold as it always was (lib/reliefStudio.ts DEFAULT_METAL) is the metal as made, exactly
    if (color?.toLowerCase() === '#d2a44a' && (rough ?? 0.3) === 0.3) { color = undefined; rough = undefined }
    const c = color ? new THREE.Color(color) : null
    metalNow = c
    const r = rough ?? 0.3
    for (const e of metals) {
      const back = !!e.m.map
      if (c) { e.color.copy(c); if (back) e.color.offsetHSL(0, 0, 0.03) } else e.color.copy(e.made[0])
      e.roughness = c || rough !== undefined ? Math.min(1, back ? r + 0.12 : r) : e.made[1]
    }
    finishUniforms.wallColor.value.copy(c ?? WALL_GOLD)
    finishUniforms.wallRough.value = c || rough !== undefined ? Math.min(1, r + 0.02) : 0.32
    setTier(tierNow)
  }
  function setTier(tier: 1 | 3) {
    tierNow = tier
    finishUniforms.tierLook.value = tier
    if (tier === 1 && faceMaterial.transmission > 0) { faceMaterial.transmission = 0; faceMaterial.needsUpdate = true }
    for (const { m, color, roughness, clearcoat } of metals) {
      const l = color.r * 0.299 + color.g * 0.587 + color.b * 0.114
      m.color.copy(tier === 1 ? new THREE.Color(l, l, l) : color)
      // Grayscale is polished silver-grey (a little shine, a light clearcoat)
      m.roughness = tier === 1 ? Math.max(roughness, 0.24) : roughness
      // a polished back (setBody) is a mirror, whatever the metal's roughness
      if (m === backMat && backPolished) m.roughness = Math.max(0.05, m.roughness - 0.3)
      m.clearcoat = tier === 1 ? Math.max(clearcoat, 0.55) : clearcoat
    }
    tintHardware()
  }
  // The textures only the shaders hold (not in any material slot, so disposing the materials
  // missed them — every rebuilt pin left its maps on the GPU until the context ran out): freed by
  // whoever disposes the group (disposeRelief)
  group.userData.disposeTextures = () => {
    for (const u of [finishUniforms.finishMap, finishUniforms.detailMap, finishUniforms.lentAtlas]) if (u.value !== blankFinish()) u.value.dispose()
    holeTex?.dispose()
    overlayTex?.dispose()
    backCanvas?.tex.dispose()
  }
  // …and handed out, so a view can scale them down (the Pin Display gallery, PinGallery.tsx)
  group.userData.shaderTextures = () => [finishUniforms.finishMap, finishUniforms.detailMap, finishUniforms.lentAtlas]
    .map((u) => u.value).filter((t) => t !== blankFinish())
  const setNormalStrength = (s: number) => { finishUniforms.normalStrength.value = s }
  // The face's roughness (G) and metalness (B) map, as three.js reads them: from PATINA's map where
  // switched on, else the clean painted surface (roughness 0.22, no metal — ormMap's clean look)
  function setMaterial(m: { data: Uint8ClampedArray; size: number } | null, metal: boolean, rough: boolean) {
    const c = document.createElement('canvas')
    c.width = c.height = N
    const ctx = c.getContext('2d')!
    const img = ctx.createImageData(N, N)
    const use = m && (metal || rough)
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const o = (y * N + x) * 4
      const src = use ? (Math.min(m!.size - 1, Math.floor((y * m!.size) / N)) * m!.size + Math.min(m!.size - 1, Math.floor((x * m!.size) / N))) * 4 : 0
      img.data[o + 1] = use && rough ? Math.max(8, m!.data[src + 1]) : Math.round(0.22 * 255)
      img.data[o + 2] = use && metal ? m!.data[src] : 0
      img.data[o + 3] = 255
    }
    ctx.putImageData(img, 0, 0)
    const old = faceMaterial.roughnessMap
    const tex = toTexture(c)
    faceMaterial.roughnessMap = tex
    faceMaterial.metalnessMap = tex
    faceMaterial.needsUpdate = true
    old?.dispose()
  }
  return { group, faceMaterial, get backZ() { return backZ }, outline, setHeight, setHighlight, setOverlay, setFinish, setDetails, setNormalStrength, setMaterial, setMetal, setLenticular, setTier }
}

// ── The relief's shape, worked out once ──────────────────────────────────────────────────────

// The slow part of building a real relief (seconds) depends only on the art's cut-out, the Studio's
// Hole finish and its hole settings — not on heights, colours or finishes: which pixels are holes,
// their smooth edges, the pin's outline, the face mesh cut to it with its edge pulled onto the
// outline, and the band round each hole that the height is carried into. So the Studio works it out
// once, on "Save relief to badge" (bakeReliefBuild), and the badge keeps it as a small file
// (reliefBuildUrl); the 3D view loads that instead (loadReliefBuild) while its key (reliefBuildKey:
// the art, finish map and hole settings it was made from) still matches. Otherwise — an older badge,
// or the art changed outside the Studio — cleanRelief works it out as it always did.

type Holes = { mask: Uint8Array; size: number }
type HoleBand = { size: number; idx: Int32Array; hole: Uint8Array }

/** The grid-free part: the same for every mesh resolution. */
export interface ReliefShape {
  outline: Float32Array       // the pin's outline (traceOutline), x, y per point
  holes: Holes | null         // every hole: the Hole finish's and the art's own (withArtHoles)
  raw: Uint8Array | null      // the art's own holes as they are (alpha's size²)
  field: Uint8Array | null    // holeField as 0–255 (holes.size²) — the hole texture
  loops: Float32Array[]       // the holes' smooth edges (holeLoops), x, y per point
  band: HoleBand | null       // intoHoles' band, at the height map's size (HN)
}

/** The face mesh at one grid resolution. */
export interface ReliefMesh {
  grid: number
  keep: Uint8Array            // per triangle of the grid's PlaneGeometry: 1 = part of the face
  rim: Int32Array             // the skirt's vertices: a face vertex, or -1 - vertex for its bottom
  snapV: Int32Array           // face edge vertices pulled onto the outline…
  snapXY: Float32Array        // …and where to (x, y each)
}

export interface ReliefBuild { v: number; key: string; shape: ReliefShape; meshes: ReliefMesh[] }

// (The key and version — reliefBuildKey, RELIEF_BUILD_VERSION — are in lib/reliefBuild.ts; bump the
// version when any of the steps below changes what they make.)

/** The Studio, on save: the build for this art (`artUrl`, loadable as the 3D view loads it), its
 *  finish map and hole settings — as a file to upload (gzipped). */
export async function bakeReliefBuild(artUrl: string, finishUrl: string | undefined, holeSmooth: number | undefined, artHoles: boolean | undefined, key: string): Promise<Blob> {
  const img = await loadImage(artUrl)
  const finish = finishUrl ? readFinish(await loadImage(finishUrl), HN) : null
  const { rgba } = readPixels(img, N)
  // exactly as buildRelief → cleanRelief would on the collector's device
  const { shape, cut } = reliefShape(alphaOf(rgba), artAlphaAt(img), HN, finishHoles(finish), holeSmooth ?? HOLE_SMOOTH, !!artHoles)
  if (shape.holes) shape.band = holeBand(shape.holes, HN)
  const outline = outlineShape(shape.outline)
  const meshes = [FINE_GRID, COARSE_GRID].map((g) => reliefMesh(cut, HN, g, outline))
  return packBuild({ v: RELIEF_BUILD_VERSION, key, shape, meshes })
}

// Loaded once per session: reopening a pin skips the download
const builds = new Map<string, Promise<ReliefBuild | null>>()
/** A badge's build, or null if it can't be read or wasn't made for `key` (cleanRelief then works
 *  the shape out itself). */
export function loadReliefBuild(url: string, key: string): Promise<ReliefBuild | null> {
  let p = builds.get(url)
  if (!p) {
    p = unpackBuild(url).catch((e) => { console.warn('Couldn’t read the pin’s saved build — building it here instead:', e); builds.delete(url); return null })
    builds.set(url, p)
  }
  return p.then((b) => (b && b.v === RELIEF_BUILD_VERSION && b.key === key ? b : null))
}

function reliefShape(artAlpha: Float32Array, alpha: Float32Array, size: number, holes: Holes | undefined, holeSmooth: number, artHoles: boolean): { shape: ReliefShape; cut: Float32Array } {
  const art = artHoles ? withArtHoles(holes, alpha, size, holeSmooth) : { holes, fill: null, raw: null }
  const h = art.holes ?? null
  const field = h ? holeField(h.mask, h.size) : null
  const shape: ReliefShape = {
    outline: Float32Array.from(traceOutline(artAlpha).getPoints().flatMap((p) => [p.x, p.y])),
    holes: h,
    raw: art.raw,
    field: field ? Uint8Array.from(field, (v) => Math.min(255, Math.max(0, Math.round(v * 255)))) : null,
    loops: field ? holeLoops(field, h!.size).map((l) => Float32Array.from(l.flatMap((p) => [p.x, p.y]))) : [],
    band: null,
  }
  return { shape, cut: cutAlpha(alpha, size, shape) }
}

// The cut-out the face is cut along: the face runs on across the holes (they're cut from it per
// pixel, by holeTexture), so it's solid there
function cutAlpha(alpha: Float32Array, size: number, shape: ReliefShape): Float32Array {
  const holes = shape.holes
  if (!holes) return alpha
  const k = holes.size / size
  return alpha.map((a, i) => (holes.mask[Math.floor(Math.floor(i / size) * k) * holes.size + Math.floor((i % size) * k)] || shape.raw?.[i] ? 1 : a))
}

function outlineShape(pts: Float32Array): THREE.Shape {
  const v: THREE.Vector2[] = []
  for (let i = 0; i < pts.length; i += 2) v.push(new THREE.Vector2(pts[i], pts[i + 1]))
  return new THREE.Shape(v)
}

// The face mesh at `grid`: the relief surface cut cleanly at the pin's outline (triangles outside
// it dropped, rather than sloping down to zero — that slope got stretched edge colour, a ragged
// silver fringe), and the skirt round its cut edge.
// ── Putting the mesh's cut edge onto a smooth outline (reliefMesh, cutHoles) ──

/** The soft edge's frame, from the rim as placed: each rim loop's vertices in order (`loops`:
 *  [start, end) into `verts`), the way in from each (`n`, x y: the edges' inward normals
 *  smoothed along the loop) and how big a round fits there (`r`, up to rMax): a ray
 *  in from the edge stops where it crosses the pin's middle — the round takes 80% of the way
 *  there — then
 *  eroded and smoothed along the loop. */
function bevelFrame(rim: ArrayLike<number>, X: (v: number) => number, Y: (v: number) => number, rMax: number) {
  const loops = rimLoopsOf(rim)
  const verts: number[] = [], spans: [number, number][] = []
  for (const l of loops) { spans.push([verts.length, verts.length + l.length]); for (const v of l) verts.push(v) }
  const n = new Float32Array(verts.length * 2), r = new Float32Array(verts.length)
  // the rim's segments, binned, for the rays
  const reach = rMax * 1.2, segs: number[] = [], bins = new Map<number, number[]>()
  const binOf = (cx: number, cy: number) => (cx + 4096) * 8192 + (cy + 4096)
  for (let j = 0; j < rim.length / 6; j++) {
    const a = rim[j * 6], b = rim[j * 6 + 1], s0 = segs.length
    segs.push(X(a), Y(a), X(b), Y(b))
    for (let cx = Math.floor(Math.min(X(a), X(b)) / reach); cx <= Math.floor(Math.max(X(a), X(b)) / reach); cx++)
      for (let cy = Math.floor(Math.min(Y(a), Y(b)) / reach); cy <= Math.floor(Math.max(Y(a), Y(b)) / reach); cy++) {
        const k = binOf(cx, cy); const l = bins.get(k); if (l) l.push(s0); else bins.set(k, [s0])
      }
  }
  const distToRim = (x: number, y: number) => {
    let best = Infinity
    const cx = Math.floor(x / reach), cy = Math.floor(y / reach)
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) for (const s0 of bins.get(binOf(cx + ox, cy + oy)) ?? []) {
      const ax = segs[s0], ay = segs[s0 + 1], dx = segs[s0 + 2] - ax, dy = segs[s0 + 3] - ay, l2 = dx * dx + dy * dy
      const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0
      best = Math.min(best, (ax + t * dx - x) ** 2 + (ay + t * dy - y) ** 2)
    }
    return Math.sqrt(best)
  }
  for (const [start, end] of spans) {
    const m = end - start
    // each vertex's own direction in (the two edges' inward normals averaged) and its arc length
    const ox = new Float64Array(m), oy = new Float64Array(m), arc = new Float64Array(m + 1)
    for (let q = 0; q < m; q++) {
      const a = verts[start + ((q + m - 1) % m)], v = verts[start + q], b = verts[start + ((q + 1) % m)]
      let n1x = Y(a) - Y(v), n1y = X(v) - X(a); const l1 = Math.hypot(n1x, n1y) || 1
      let n2x = Y(v) - Y(b), n2y = X(b) - X(v); const l2 = Math.hypot(n2x, n2y) || 1
      n1x /= l1; n1y /= l1; n2x /= l2; n2y /= l2
      ox[q] = n1x + n2x; oy[q] = n1y + n2y
      arc[q + 1] = arc[q] + l2
    }
    // smoothed along the loop by arc length (a Gaussian, σ a quarter of the round): the placed edge
    // kinks a few degrees between points under a cell apart, and rows following those directions
    // crossed (121 places on the bee) — the round follows the edge's curve, not its kinks
    const L = arc[m], sigma = rMax * 0.25
    for (let q = 0; q < m; q++) {
      let sx = 0, sy = 0
      for (const dir of [1, -1]) for (let o = dir === 1 ? 0 : 1; o < m; o++) {
        const p = (q + dir * o + m * 4) % m
        let ds = Math.abs(arc[p] - arc[q]); ds = Math.min(ds, L - ds)
        if (ds > 3 * sigma) break
        const w = Math.exp(-(ds * ds) / (2 * sigma * sigma))
        sx += ox[p] * w; sy += oy[p] * w
      }
      const l = Math.hypot(sx, sy) || 1
      n[(start + q) * 2] = sx / l; n[(start + q) * 2 + 1] = sy / l
    }
  }
  // the space in from each vertex
  for (let k = 0; k < verts.length; k++) {
    const x = X(verts[k]), y = Y(verts[k]), nx = n[k * 2], ny = n[k * 2 + 1], step = rMax / 30 // ~a cell: coarser steps cut narrow tips' rounds short
    // room: how far in until going further no longer takes the ray further from the edge — it has
    // crossed the pin's middle (a narrow part's centre line, a tip's spine). (Stopping once nearer
    // the edge than ¾ of the way gone tripped at once on rays leaving a notch at an angle.)
    let room = Infinity, prev = 0
    for (let t = step; t <= rMax * 2.4; t += step) {
      const d = distToRim(x + nx * t, y + ny * t)
      if (d <= prev + step * 0.05) { room = d; break }
      prev = d
    }
    r[k] = Math.min(rMax, 0.8 * room)
  }
  // eroded (no round bigger than its neighbours' room) and smoothed along each loop
  for (const [start, end] of spans) {
    const m = end - start, at = (q: number) => start + ((q % m) + m) % m
    const er = new Float32Array(m)
    for (let q = 0; q < m; q++) { let lo = Infinity; for (let o = -4; o <= 4; o++) lo = Math.min(lo, r[at(q + o)]); er[q] = lo }
    let cur = er
    for (let pass = 0; pass < 6; pass++) {
      const next = new Float32Array(m)
      for (let q = 0; q < m; q++) next[q] = (cur[(q + m - 1) % m] + 2 * cur[q] + cur[(q + 1) % m]) / 4
      cur = next
    }
    for (let q = 0; q < m; q++) r[start + q] = Math.min(cur[q], er[q] * 1.5)
    // and never past where two neighbouring rays in meet (a tight outward curve): the rows would cross
    const lim = new Float32Array(m).fill(Infinity)
    for (let q = 0; q < m; q++) {
      const k = start + q, k2 = start + ((q + 1) % m)
      const ax = X(verts[k]), ay = Y(verts[k]), bx = X(verts[k2]), by = Y(verts[k2])
      const n1x = n[k * 2], n1y = n[k * 2 + 1], n2x = n[k2 * 2], n2y = n[k2 * 2 + 1]
      // a + n1·t = b + n2·u
      const det = n1x * -n2y - n1y * -n2x
      if (Math.abs(det) < 1e-9) continue
      const dx = bx - ax, dy = by - ay
      const t = (dx * -n2y - dy * -n2x) / det, u = (n1x * dy - n1y * dx) / det
      if (t > 0 && u > 0) { const meet = 0.85 * Math.min(t, u); lim[q] = Math.min(lim[q], meet); lim[(q + 1) % m] = Math.min(lim[(q + 1) % m], meet) }
    }
    for (let pass = 0; pass < 3; pass++) {
      for (let q = 0; q < m; q++) r[start + q] = Math.min(r[start + q], lim[q])
      const sm = new Float32Array(m)
      for (let q = 0; q < m; q++) sm[q] = (r[start + (q + m - 1) % m] + 2 * r[start + q] + r[start + (q + 1) % m]) / 4
      for (let q = 0; q < m; q++) r[start + q] = Math.min(r[start + q], sm[q])
    }
    for (let q = 0; q < m; q++) r[start + q] = Math.min(r[start + q], lim[q])
    // and tapering gently: its size changes at most 0.4 × the distance along the edge, both ways
    // round (twice, for the wrap). Where it narrowed fast (33 cells to 17 in a few points, a wide
    // bevel at a narrow part) the narrow part's top stood up inside its neighbour's curve — a fin.
    const len = (q: number) => Math.hypot(X(verts[start + (q + 1) % m]) - X(verts[start + q]), Y(verts[start + (q + 1) % m]) - Y(verts[start + q]))
    for (let lap = 0; lap < 2; lap++) {
      for (let q = 1; q <= m; q++) { const a = start + (q - 1) % m, b = start + q % m; r[b] = Math.min(r[b], r[a] + 0.4 * len((q - 1) % m)) }
      for (let q = m - 1; q >= -1; q--) { const a = start + ((q + 1) % m + m) % m, b = start + ((q % m) + m) % m; r[b] = Math.min(r[b], r[a] + 0.4 * len(((q % m) + m) % m)) }
    }
  }
  return { verts, loops: spans, n, r }
}

/** The rim's top edges (rim: 6 per edge, a b first) as closed loops of face vertices, in order. */
function rimLoopsOf(rim: ArrayLike<number>): number[][] {
  const out = new Map<number, number[]>() // vertex → edges leaving it
  const edges = rim.length / 6
  for (let j = 0; j < edges; j++) { const a = rim[j * 6]; const l = out.get(a); if (l) l.push(j); else out.set(a, [j]) }
  const used = new Uint8Array(edges), loops: number[][] = []
  for (let j0 = 0; j0 < edges; j0++) {
    if (used[j0]) continue
    const loop: number[] = []
    let j = j0
    while (j >= 0 && !used[j]) {
      used[j] = 1
      loop.push(rim[j * 6])
      const next = out.get(rim[j * 6 + 1]) ?? []
      j = next.find((k) => !used[k]) ?? -1
    }
    if (loop.length > 2) loops.push(loop)
  }
  return loops
}

/** Each rim loop's vertices placed on the nearest of `curves` (closed), IN ORDER along it: each
 *  vertex's nearest point gives its position along the curve; those are made to run one way only
 *  (isotonic — the least change that does it), ties spread evenly. So no wall segment can run
 *  backwards or vanish, and every vertex lands on the curve, close to where it was. `reach`: how
 *  far a vertex may be from the curve (a loop mostly further is left alone). */
function placeRim(loops: number[][], at: (v: number) => [number, number], curves: { x: number; y: number }[][], reach: number): Map<number, [number, number]> {
  const segs: { c: number; ax: number; ay: number; dx: number; dy: number; l: number; t0: number }[] = []
  const lengths: number[] = []
  curves.forEach((pts, c) => {
    let t = 0
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], l = Math.hypot(b.x - a.x, b.y - a.y)
      if (l > 0) segs.push({ c, ax: a.x, ay: a.y, dx: b.x - a.x, dy: b.y - a.y, l, t0: t })
      t += l
    }
    lengths.push(t)
  })
  const bins = new Map<number, number[]>()
  const binOf = (cx: number, cy: number) => (cx + 4096) * 8192 + (cy + 4096)
  segs.forEach((g, i) => {
    const x0 = Math.floor(Math.min(g.ax, g.ax + g.dx) / reach), x1 = Math.floor(Math.max(g.ax, g.ax + g.dx) / reach)
    const y0 = Math.floor(Math.min(g.ay, g.ay + g.dy) / reach), y1 = Math.floor(Math.max(g.ay, g.ay + g.dy) / reach)
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) { const k = binOf(cx, cy); const l = bins.get(k); if (l) l.push(i); else bins.set(k, [i]) }
  })
  const nearest = (x: number, y: number) => {
    let bd = reach * reach, best: { c: number; t: number } | null = null
    const cx = Math.floor(x / reach), cy = Math.floor(y / reach)
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) for (const i of bins.get(binOf(cx + ox, cy + oy)) ?? []) {
      const g = segs[i]
      const u = Math.min(1, Math.max(0, ((x - g.ax) * g.dx + (y - g.ay) * g.dy) / (g.l * g.l)))
      const d = (g.ax + u * g.dx - x) ** 2 + (g.ay + u * g.dy - y) ** 2
      if (d < bd) { bd = d; best = { c: g.c, t: g.t0 + u * g.l } }
    }
    return best
  }
  const pointAt = (c: number, t: number): [number, number] => {
    const L = lengths[c]
    t = ((t % L) + L) % L
    // segments of one curve are consecutive and in order: binary search by t0
    let lo = segs.findIndex((g) => g.c === c), hi = lo
    while (hi + 1 < segs.length && segs[hi + 1].c === c) hi++
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (segs[mid].t0 <= t) lo = mid; else hi = mid - 1 }
    const g = segs[lo], u = Math.min(1, Math.max(0, (t - g.t0) / g.l))
    return [g.ax + u * g.dx, g.ay + u * g.dy]
  }
  const out = new Map<number, [number, number]>()
  for (const loop of loops) {
    const m = loop.length
    const hits = loop.map((v) => { const [x, y] = at(v); return nearest(x, y) })
    // the loop's curve: the one most of it is nearest; under half on any curve → leave it be
    const votes = new Map<number, number>()
    for (const h of hits) if (h) votes.set(h.c, (votes.get(h.c) ?? 0) + 1)
    let c = -1, most = 0
    votes.forEach((n, k) => { if (n > most) { most = n; c = k } })
    if (c < 0 || most < m / 2) continue
    const L = lengths[c]
    const known = hits.map((h) => (h && h.c === c ? h.t * 1 : NaN))
    // unwrap into one increasing run (flipped if the loop runs the other way round the curve)
    const wrap = (d: number) => d - L * Math.round(d / L)
    const first = known.findIndex((t) => !isNaN(t))
    let sum = 0, prev = known[first]
    for (let k = 1; k <= m; k++) { const t = known[(first + k) % m]; if (!isNaN(t)) { sum += wrap(t - prev); prev = t } }
    // Only a loop that goes right round its curve (its steps add up to the curve's length) is placed
    // on it. A small loop that just touches a stretch of it — a detached tip of ragged art, out and
    // back, adding up to ~0 — was spread over the rest of the curve below: its last points were
    // flung up to the whole pin away, and the wall and bevel drew a giant triangle across the pin
    // (the Ultimate pin, 2026-12-29: 5 loops, steps of 600–980 cells). Left as cut, a tip's edge is
    // only a hair less smooth.
    if (Math.abs(sum) < 0.5 * L) continue
    const dir = sum >= 0 ? 1 : -1
    const u = new Float64Array(m).fill(NaN)
    u[0] = dir * known[first]; prev = known[first]
    let last = 0 // the latest index with a position
    for (let k = 1; k < m; k++) {
      const t = known[(first + k) % m]
      if (isNaN(t)) continue
      u[k] = u[last] + dir * wrap(t - prev); prev = t; last = k
    }
    // vertices with no point of their own: in between their neighbours
    for (let k = 0; k < m; k++) {
      if (!isNaN(u[k])) continue
      let a = k - 1; while (isNaN(u[a])) a--
      let b = k + 1; while (b < m && isNaN(u[b])) b++
      const ub = b < m ? u[b] : u[0] + L
      for (let q = k; q < b; q++) u[q] = u[a] + ((ub - u[a]) * (q - a)) / (b - a)
      k = b - 1
    }
    // isotonic (pool adjacent violators): the nearest run that never goes back
    const val: number[] = [], wt: number[] = []
    for (let k = 0; k < m; k++) {
      val.push(u[k]); wt.push(1)
      // (ties pooled too: left apart, two vertices sat on one point — a zero-width triangle)
      while (val.length > 1 && val[val.length - 2] >= val[val.length - 1] - 1e-7) {
        const w = wt[wt.length - 2] + wt[wt.length - 1], v = (val[val.length - 2] * wt[wt.length - 2] + val[val.length - 1] * wt[wt.length - 1]) / w
        val.splice(-2, 2, v); wt.splice(-2, 2, w)
      }
    }
    // each pooled block spread evenly over its share of the gap to the next block (no stacked vertices)
    const end = Math.min(val[0] + L, Math.max(val[val.length - 1], u[0] + L - 1e-9))
    let k = 0
    for (let bI = 0; bI < val.length; bI++) {
      const lo = bI === 0 ? val[0] : (val[bI - 1] + val[bI]) / 2
      const hi = bI === val.length - 1 ? (val[bI] + end) / 2 : (val[bI] + val[bI + 1]) / 2
      const n = wt[bI]
      for (let q = 0; q < n; q++, k++) u[k] = n === 1 ? val[bI] : lo + ((hi - lo) * (q + 0.5)) / n
    }
    // and never a point moved far from where it was (a few cells): should any be, the loop is left as cut
    const pts = Array.from({ length: m }, (_, q) => pointAt(c, dir * u[q]))
    if (pts.some((p, q) => { const [x, y] = at(loop[(first + q) % m]); return Math.hypot(p[0] - x, p[1] - y) > 3 * reach })) continue
    for (let q = 0; q < m; q++) out.set(loop[(first + q) % m], pts[q])
  }
  return out
}

/** The face vertices behind the rim (up to a few rows in) eased between the placed rim and the
 *  untouched grid further in — each moved toward the average of its grid neighbours, the rim held
 *  where placeRim put it — so the rows follow the moved edge and no triangle folds over. */
function easeBehindRim(grid: number, keep: Uint8Array, rimV: Set<number>, placed: Map<number, [number, number]>, at: (v: number) => [number, number]): Map<number, [number, number]> {
  const W = grid + 1, used = new Uint8Array(W * W)
  for (let t = 0; t < keep.length; t++) {
    if (!keep[t]) continue
    const q = t >> 1, ix = q % grid, iy = Math.floor(q / grid), a = iy * W + ix, b = a + W
    if (t & 1) { used[b] = used[b + 1] = used[a + 1] = 1 } else { used[a] = used[b] = used[a + 1] = 1 }
  }
  const nb = (v: number) => {
    const x = v % W, out: number[] = []
    if (x > 0 && used[v - 1]) out.push(v - 1)
    if (x < grid && used[v + 1]) out.push(v + 1)
    if (v >= W && used[v - W]) out.push(v - W)
    if (v + W < W * W && used[v + W]) out.push(v + W)
    return out
  }
  // the real mesh's neighbours: the four above plus the diagonal every grid quad is split along
  // (PlaneGeometry: (x, y+1)–(x+1, y)) — easing by the four alone let a vertex slip across a rim
  // edge it is joined to diagonally
  const mesh = (v: number) => {
    const x = v % W, out = nb(v)
    if (x > 0 && v + W - 1 < W * W && used[v + W - 1]) out.push(v + W - 1)
    if (x < grid && v - W + 1 >= 0 && used[v - W + 1]) out.push(v - W + 1)
    return out
  }
  // how far each pin moved decides how many rows follow it
  let far = 0
  placed.forEach(([x, y], v) => { const [gx, gy] = at(v); far = Math.max(far, Math.hypot(x - gx, y - gy) * grid) })
  const rows = Math.min(10, Math.ceil(far) + 3)
  const ring = new Map<number, number>()
  let front = Array.from(rimV)
  for (const v of front) ring.set(v, 0)
  for (let r = 1; r <= rows; r++) {
    const next: number[] = []
    for (const v of front) for (const w of nb(v)) if (!ring.has(w)) { ring.set(w, r); next.push(w) }
    front = next
  }
  const free: number[] = []
  ring.forEach((r, v) => { if (r > 0) free.push(v) })
  // typed arrays from here (Maps of tuples, 200 rounds over ~30k vertices, were slow): each free
  // vertex's neighbours as free indices (≥ 0) or fixed points (−1 − k into fx/fy)
  const local = new Map<number, number>()
  free.forEach((v, k) => local.set(v, k))
  const nbStart = new Int32Array(free.length + 1), nbList: number[] = [], fx: number[] = [], fy: number[] = []
  const fixedAt = new Map<number, number>()
  free.forEach((v, k) => {
    nbStart[k] = nbList.length
    for (const w of mesh(v)) {
      const l = local.get(w)
      if (l !== undefined) { nbList.push(l); continue }
      let f = fixedAt.get(w)
      if (f === undefined) { const p = placed.get(w) ?? at(w); f = fx.length; fx.push(p[0]); fy.push(p[1]); fixedAt.set(w, f) }
      nbList.push(-1 - f)
    }
  })
  nbStart[free.length] = nbList.length
  let px = new Float64Array(free.length), py = new Float64Array(free.length)
  free.forEach((v, k) => { const p = at(v); px[k] = p[0]; py[k] = p[1] })
  let qx = new Float64Array(free.length), qy = new Float64Array(free.length)
  for (let it = 0; it < 200; it++) {
    for (let k = 0; k < free.length; k++) {
      const s0 = nbStart[k], s1 = nbStart[k + 1]
      if (s1 === s0) { qx[k] = px[k]; qy[k] = py[k]; continue }
      let sx = 0, sy = 0
      for (let j = s0; j < s1; j++) { const n = nbList[j]; if (n >= 0) { sx += px[n]; sy += py[n] } else { sx += fx[-1 - n]; sy += fy[-1 - n] } }
      const c = s1 - s0
      qx[k] = px[k] * 0.3 + (sx / c) * 0.7; qy[k] = py[k] * 0.3 + (sy / c) * 0.7
    }
    [px, qx] = [qx, px]; [py, qy] = [qy, py]
  }
  const P = new Map<number, [number, number]>()
  free.forEach((v, k) => P.set(v, [px[k], py[k]]))
  return P
}

function reliefMesh(cut: Float32Array, size: number, grid: number, outline: THREE.Shape): ReliefMesh {
  const face = new THREE.PlaneGeometry(1, 1, grid, grid)
  const pos = face.attributes.position
  const idx = face.index!.array
  const inside = (vi: number) => sample(cut, pos.getX(vi) + 0.5, 0.5 - pos.getY(vi), size) > 0.5
  const keepTri = new Uint8Array(idx.length / 3)
  const insideAt = new Uint8Array(pos.count)
  for (let v = 0; v < pos.count; v++) insideAt[v] = inside(v) ? 1 : 0
  let kept: number[] = [] // the kept triangles (grid triangle numbers)
  for (let t = 0; t < idx.length; t += 3) {
    if (insideAt[idx[t]] && insideAt[idx[t + 1]] && insideAt[idx[t + 2]]) { keepTri[t / 3] = 1; kept.push(t / 3) }
  }
  // A gold skirt from the relief's cut edge down into the body: without it the edge floats above
  // the body's top wherever the relief there is raised, and you see straight through the gap.
  // Edges counted in a typed array: on the grid every edge is vertex p (the lower) plus one of three
  // steps — right (1), down (W) or the quads' diagonal (W − 1). (A Map of 3 million edges was most
  // of the build's time.)
  const W = grid + 1
  const edgeId = (a: number, b: number) => { const p = a < b ? a : b, d = a < b ? b - a : a - b; return p * 3 + (d === 1 ? 0 : d === W ? 1 : 2) }
  const edgeUse = new Uint8Array(pos.count * 3)
  const tally = (t: number, by: number) => {
    const o = t * 3
    edgeUse[edgeId(idx[o], idx[o + 1])] += by; edgeUse[edgeId(idx[o + 1], idx[o + 2])] += by; edgeUse[edgeId(idx[o + 2], idx[o])] += by
  }
  for (const t of kept) tally(t, 1)
  // The staircase's ears trimmed: a triangle with two (or three) edges on the cut is a step's
  // corner, all its corners on the rim — put on the smooth outline they fell in a line or crossed
  // and the triangle folded over. Dropped, the cut runs straight across the step instead. Twice:
  // dropping one can leave the triangle behind it an ear.
  for (let pass = 0; pass < 2; pass++) {
    const drop: number[] = []
    for (const t of kept) {
      const o = t * 3
      const open = (edgeUse[edgeId(idx[o], idx[o + 1])] === 1 ? 1 : 0) + (edgeUse[edgeId(idx[o + 1], idx[o + 2])] === 1 ? 1 : 0) + (edgeUse[edgeId(idx[o + 2], idx[o])] === 1 ? 1 : 0)
      if (open >= 2) drop.push(t)
    }
    if (!drop.length) break
    for (const t of drop) { keepTri[t] = 0; tally(t, 255) } // (255 = −1 in a byte)
    kept = kept.filter((t) => keepTri[t])
  }
  const rim: number[] = [] // face vertex per skirt vertex (top ones), -1 = bottom
  for (const t of kept) for (let e = 0; e < 3; e++) {
    const a = idx[t * 3 + e], b = idx[t * 3 + ((e + 1) % 3)]
    if (edgeUse[edgeId(a, b)] === 1) rim.push(a, b, -1 - b, a, -1 - b, -1 - a)
  }
  // The cut edge follows the mesh grid in little steps; its vertices go onto the smooth outline the
  // body is built from, so the skirt is one clean wall — not a staircase. In order along the outline
  // (placeRim), and the rows behind them eased to follow (easeBehindRim): snapped one by one to the
  // nearest point, neighbours landed out of order (wall segments running backwards) and up to 3½
  // cells from where they started, past the vertices behind them — triangles folded over, drawn as
  // metal teeth along the edge (measured on a bee pin: 1,920 folded, 41 reversed; 2026-12-28).
  const gridXY = (v: number) => [pos.getX(v), pos.getY(v)] as [number, number]
  const loops = rimLoopsOf(rim)
  const placed = placeRim(loops, gridXY, [outline.getPoints()], 8 / grid)
  // Openings inside the cut (see-through pockets in the art) aren't on the outline: they follow
  // their own smooth line, traced from the cut (they kept the raw pixel staircase before)
  const inner = loops.filter((l) => !placed.has(l[0]))
  if (inner.length) placeRim(inner, gridXY, holeLoops(cut, size, 12, 1.5, 3), 8 / grid).forEach((p, v) => placed.set(v, p))
  const eased = easeBehindRim(grid, keepTri, new Set(rim.filter((v) => v >= 0)), placed, gridXY)
  const snapV: number[] = [], snapXY: number[] = []
  placed.forEach(([x, y], v) => { snapV.push(v); snapXY.push(x, y) })
  eased.forEach(([x, y], v) => { snapV.push(v); snapXY.push(x, y) })
  face.dispose()
  return { grid, keep: keepTri, rim: Int32Array.from(rim), snapV: Int32Array.from(snapV), snapXY: Float32Array.from(snapXY) }
}

// The face cut at the holes too, exactly as reliefMesh cuts it at the outline: every triangle
// touching a hole dropped, the new edge added to the rim (so the side wall runs round it) and its
// vertices pulled onto the hole's smooth edge (its loop, lightly smoothed — traced from pixels it
// wobbles). Worked out on load, not stored in the saved build, so every badge saved before gets it
// without being saved again. `pos`: the grid's positions before any snapping; `field`: holeField as
// 0–255 (fsize²). A new mesh — `mesh` may be a saved build's, shared between views.
function cutHoles(mesh: ReliefMesh, pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, idx: ArrayLike<number>,
  field: Uint8Array, fsize: number, loops: Float32Array[], grid: number): ReliefMesh {
  const holeAt = (x: number, y: number) => {
    const fx = Math.min(fsize - 1, Math.max(0, Math.floor((x + 0.5) * fsize)))
    const fy = Math.min(fsize - 1, Math.max(0, Math.floor((0.5 - y) * fsize)))
    return field[fy * fsize + fx] > 127
  }
  const inHole = new Uint8Array(pos.count)
  for (let v = 0; v < pos.count; v++) inHole[v] = holeAt(pos.getX(v), pos.getY(v)) ? 1 : 0
  const keep = mesh.keep.slice()
  let gone = 0                              // triangles dropped
  const near = new Uint8Array(pos.count)    // their vertices
  for (let t = 0; t < keep.length; t++) {
    if (!keep[t]) continue
    const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2]
    // a vertex in the hole, or its middle (a hole thinner than a grid cell can slip between the
    // vertices — and the grid is coarser in the Studio than in the 3D view, so it showed in one only)
    if (!inHole[a] && !inHole[b] && !inHole[c]
      && !holeAt((pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3, (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3)) continue
    keep[t] = 0
    gone++
    near[a] = near[b] = near[c] = 1
  }
  if (!gone) return mesh
  // The rim again from what's kept — the outline's and the holes' alike, every edge a kept triangle
  // doesn't share, in its winding — after the holes' staircase ears are trimmed as reliefMesh trims
  // the outline's (left in, they folded over on the smooth hole line). Edges counted on the grid's
  // own numbering, as there.
  const W = grid + 1
  const edgeId = (a: number, b: number) => { const p = a < b ? a : b, d = a < b ? b - a : a - b; return p * 3 + (d === 1 ? 0 : d === W ? 1 : 2) }
  const edgeUse = new Uint8Array(pos.count * 3)
  let kept: number[] = []
  for (let t = 0; t < keep.length; t++) if (keep[t]) kept.push(t)
  const tally = (t: number, by: number) => {
    const o = t * 3
    edgeUse[edgeId(idx[o], idx[o + 1])] += by; edgeUse[edgeId(idx[o + 1], idx[o + 2])] += by; edgeUse[edgeId(idx[o + 2], idx[o])] += by
  }
  for (const t of kept) tally(t, 1)
  for (let pass = 0; pass < 2; pass++) {
    const drop: number[] = []
    for (const t of kept) {
      const o = t * 3
      if (!near[idx[o]] && !near[idx[o + 1]] && !near[idx[o + 2]]) continue // only at the holes (the outline's are done)
      const open = (edgeUse[edgeId(idx[o], idx[o + 1])] === 1 ? 1 : 0) + (edgeUse[edgeId(idx[o + 1], idx[o + 2])] === 1 ? 1 : 0) + (edgeUse[edgeId(idx[o + 2], idx[o])] === 1 ? 1 : 0)
      if (open >= 2) drop.push(t)
    }
    if (!drop.length) break
    for (const t of drop) { keep[t] = 0; tally(t, 255); const o = t * 3; near[idx[o]] = near[idx[o + 1]] = near[idx[o + 2]] = 1 }
    kept = kept.filter((t) => keep[t])
  }
  const rim: number[] = []
  const fresh = new Set<number>()
  const outerRim = new Set<number>()
  for (let j = 0; j < mesh.rim.length; j++) if (mesh.rim[j] >= 0) outerRim.add(mesh.rim[j])
  for (const t of kept) for (let e = 0; e < 3; e++) {
    const a = idx[t * 3 + e], b = idx[t * 3 + ((e + 1) % 3)]
    if (edgeUse[edgeId(a, b)] !== 1) continue
    rim.push(a, b, -1 - b, a, -1 - b, -1 - a)
    if (!outerRim.has(a)) fresh.add(a)
    if (!outerRim.has(b)) fresh.add(b)
  }
  // …placed in order along the holes' smoothed loops and the rows behind eased to follow, as
  // reliefMesh does the outline (placeRim, easeBehindRim: snapped one by one they folded over)
  const curves: { x: number; y: number }[][] = []
  for (const loop of loops) {
    const n = loop.length / 2
    let pts = Array.from({ length: n }, (_, i) => [loop[i * 2], loop[i * 2 + 1]])
    for (let pass = 0; pass < 2; pass++) {
      pts = pts.map((p, i) => {
        const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n]
        return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4]
      })
    }
    curves.push(pts.map(([x, y]) => ({ x, y })))
  }
  const gridXY = (v: number) => [pos.getX(v), pos.getY(v)] as [number, number]
  const placed = new Map<number, [number, number]>()
  mesh.snapV.forEach((v, i) => { if (outerRim.has(v)) placed.set(v, [mesh.snapXY[i * 2], mesh.snapXY[i * 2 + 1]]) })
  // the holes' own loops (a hole that runs into the outline joins its loop: its new part is left
  // on the grid there)
  const holeRims = rimLoopsOf(rim).filter((l) => l.every((v) => !outerRim.has(v)))
  placeRim(holeRims, gridXY, curves, 8 / grid).forEach((p, v) => placed.set(v, p))
  const allRim = new Set<number>()
  for (const v of rim) if (v >= 0) allRim.add(v)
  const eased = easeBehindRim(grid, keep, allRim, placed, gridXY)
  const snapV: number[] = [], snapXY: number[] = []
  placed.forEach(([x, y], v) => { if (allRim.has(v)) { snapV.push(v); snapXY.push(x, y) } })
  eased.forEach(([x, y], v) => { snapV.push(v); snapXY.push(x, y) })
  return { grid, keep, rim: Int32Array.from(rim), snapV: Int32Array.from(snapV), snapXY: Float32Array.from(snapXY) }
}

// The rim's edges (a → b, the face's winding) chained into closed loops at the face's (snapped)
// positions, as shapes: the loops running anticlockwise are outsides, the clockwise ones holes, each
// hole put in the outside that holds it
function rimLoops(rim: Int32Array, pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.Shape[] {
  const next = new Map<number, number[]>()
  for (let j = 0; j < rim.length; j += 6) {
    const out = next.get(rim[j])
    if (out) out.push(rim[j + 1]); else next.set(rim[j], [rim[j + 1]])
  }
  const outsides: THREE.Vector2[][] = [], holes: THREE.Vector2[][] = []
  next.forEach((_, start) => {
    while (next.get(start)!.length) {
      const pts: THREE.Vector2[] = []
      let v = start
      for (let guard = 0; guard <= rim.length; guard++) {
        const out = next.get(v)
        if (!out?.length) break
        pts.push(new THREE.Vector2(pos.getX(v), pos.getY(v)))
        v = out.pop()!
        if (v === start) break
      }
      if (v !== start || pts.length < 3) continue
      const area = THREE.ShapeUtils.area(pts)
      if (area > 0) outsides.push(pts); else if (area < 0) holes.push(pts)
    }
  })
  const inside = (p: THREE.Vector2, poly: THREE.Vector2[]) => {
    let c = false
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j]
      if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c
    }
    return c
  }
  const shapes = outsides.map((pts) => new THREE.Shape(pts))
  for (const h of holes) {
    const s = shapes.length === 1 ? 0 : outsides.findIndex((o) => inside(h[0], o))
    if (s >= 0) shapes[s].holes.push(new THREE.Path(h))
  }
  return shapes
}

// The grid's index, only the triangles `keepTri` keeps
function keptIndices(idx: ArrayLike<number>, keepTri: Uint8Array): Uint32Array {
  let n = 0
  for (let t = 0; t < keepTri.length; t++) n += keepTri[t]
  const out = new Uint32Array(n * 3)
  for (let t = 0, o = 0; t < keepTri.length; t++) {
    if (!keepTri[t]) continue
    out[o++] = idx[t * 3]; out[o++] = idx[t * 3 + 1]; out[o++] = idx[t * 3 + 2]
  }
  return out
}

// The height carried a few pixels into the holes before the hole's top edge samples it: a height
// map is 0 where the art is transparent, and the edge (on the border) caught that 0 at every
// other point — a saw-toothed wall. The band: the hole pixels near solid ones, at `hsize`.
function holeBand(hm: Holes, hsize: number): HoleBand {
  const k = hm.size / hsize
  let holeAt: Uint8Array = new Uint8Array(hsize * hsize)
  for (let i = 0; i < holeAt.length; i++) holeAt[i] = hm.mask[Math.floor(Math.floor(i / hsize) * k) * hm.size + Math.floor((i % hsize) * k)]
  // a little past the edge too: the height map falls away just inside a cutout's edge, and that
  // drop showed as a fringe of gold wall teeth along it
  holeAt = dilate(holeAt, hsize, Math.max(1, Math.round(3 * hsize / 2048)))
  const hole = (x: number, y: number) => holeAt[y * hsize + x] === 1
  const r = Math.max(3, Math.round(10 * hsize / 2048)), idx: number[] = []
  for (let y = 0; y < hsize; y++) for (let x = 0; x < hsize; x++) {
    if (!hole(x, y)) continue
    near: for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const nx = x + dx, ny = y + dy
      if (nx >= 0 && ny >= 0 && nx < hsize && ny < hsize && !hole(nx, ny)) { idx.push(y * hsize + x); break near }
    }
  }
  return { size: hsize, idx: Int32Array.from(idx), hole: holeAt }
}

// The pin's edge, at a height map's size: how far in from the edge each solid pixel is (chamfer
// distance in pixels, capped), and the pixels near it. setHeight levels the height off across a
// band just inside the edge and rounds the soft edge from it. Outline and holes alike.
type EdgeBand = { size: number; dist: Float32Array; near: Int32Array; core: number }
function edgeBand(alpha: Float32Array, asize: number, hm: Holes | undefined, hsize: number, grid: number): EdgeBand {
  const k = asize / hsize, hk = hm ? hm.size / hsize : 0
  const n = hsize * hsize, solid = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const y = Math.floor(i / hsize), x = i % hsize
    solid[i] = alpha[Math.floor(y * k) * asize + Math.floor(x * k)] >= 0.5 && !(hm && hm.mask[Math.floor(y * hk) * hm.size + Math.floor(x * hk)]) ? 1 : 0
  }
  // level band: 1½ cells of the face's mesh, so the row of vertices behind the edge sits on it too
  const core = Math.max(3, Math.round(1.5 * hsize / grid))
  const widest = Math.max(core, Math.ceil(SOFT_EDGE_MAX * hsize) + 2)
  const cap = widest + Math.max(3, Math.round(widest * 0.6)) + 1
  const BIG = 1e6, d = new Float32Array(n)
  for (let i = 0; i < n; i++) d[i] = solid[i] ? BIG : 0
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= hsize || y >= hsize ? 0 : d[y * hsize + x])
  for (let y = 0; y < hsize; y++) for (let x = 0; x < hsize; x++) {
    const i = y * hsize + x
    if (!d[i]) continue
    d[i] = Math.min(d[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.414, at(x + 1, y - 1) + 1.414)
  }
  for (let y = hsize - 1; y >= 0; y--) for (let x = hsize - 1; x >= 0; x--) {
    const i = y * hsize + x
    if (!d[i]) continue
    d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.414, at(x - 1, y + 1) + 1.414)
  }
  // near: solid within the cap (and levelRim's blend past it), and a few empty pixels just outside
  // (the edge samples reach them)
  // (8px at 1024: the outline can bridge a notch up to ~4px outside the art, and its face is there)
  const out = dilate(solid, hsize, Math.max(3, Math.round(8 * hsize / 1024))), near: number[] = []
  for (let i = 0; i < n; i++) if ((solid[i] && d[i] <= cap) || (!solid[i] && out[i])) near.push(i)
  return { size: hsize, dist: d, near: Int32Array.from(near), core }
}

// The rim levelled off: the height inside the edge band (closer than edge.core to the edge) and just
// outside it replaced by a smooth average of the art's height on a ring a little further in —
// normalized convolution, blur(h · ring) / blur(ring) — eased back into the art (an S-curve over 60%
// of the band, 3px at least). Smooth by
// construction, thin tips included. (Grown outward a pixel ring a pass, as it first was, each pixel
// took whichever neighbour reached it first: patchy heights, spikes on the wall's top; 2026-12-28.)
function levelRim(h: Float32Array, e: EdgeBand, core = e.core): Float32Array {
  const out = h.slice(), dist = e.dist, hs = e.size, n = h.length
  const ring = new Float32Array(n), hRing = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const d = dist[i]
    if (d >= core && d <= core + 4) { ring[i] = 1; hRing[i] = h[i] }
  }
  const r = core + 3, blend = Math.max(3, Math.round(core * 0.6))
  const A = boxBlur(hRing, hs, r, 3), B = boxBlur(ring, hs, r, 3)
  const idx = e.near
  for (let j = 0; j < idx.length; j++) {
    const i = idx[j], w = B[i]
    if (w < 1e-4) continue // nowhere near the art (keeps its own)
    const rim = A[i] / w, d = dist[i]
    // back into the art over a distance that grows with the band (an S-curve): a fixed 3px made a
    // cliff where the art just inside sits well off the rim's average (a groove: 4 cells in one,
    // right at the soft edge's top, measured)
    const t = Math.min(1, Math.max(0, (d - core) / blend))
    out[i] = rim + (h[i] - rim) * t * t * (3 - 2 * t)
  }
  return out
}

/** `passes` box blurs of radius r (≈ a Gaussian), separable running sums; edges clamp. */
function boxBlur(src: Float32Array, size: number, r: number, passes: number): Float32Array {
  let a = Float32Array.from(src), b = new Float32Array(src.length)
  const k = 1 / (2 * r + 1)
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < size; y++) { // rows
      const o = y * size
      let acc = 0
      for (let x = -r; x <= r; x++) acc += a[o + Math.min(size - 1, Math.max(0, x))]
      for (let x = 0; x < size; x++) {
        b[o + x] = acc * k
        acc += a[o + Math.min(size - 1, x + r + 1)] - a[o + Math.max(0, x - r)]
      }
    }
    for (let x = 0; x < size; x++) { // columns
      let acc = 0
      for (let y = -r; y <= r; y++) acc += b[Math.min(size - 1, Math.max(0, y)) * size + x]
      for (let y = 0; y < size; y++) {
        a[y * size + x] = acc * k
        acc += b[Math.min(size - 1, y + r + 1) * size + x] - b[Math.max(0, y - r) * size + x]
      }
    }
  }
  b = a
  return b
}

// The build file: [header length (u32)] [header JSON] [each typed array, 4-byte aligned], gzipped.
// The header is the build with every typed array swapped for { $: its number, t: its type }.
const ARRAY_TYPES = { u8: Uint8Array, i32: Int32Array, u32: Uint32Array, f32: Float32Array } as const
type ArrayType = keyof typeof ARRAY_TYPES

async function packBuild(b: ReliefBuild): Promise<Blob> {
  const arrays: ArrayBufferView[] = []
  const body = JSON.stringify(b, (_k, v) => {
    if (!ArrayBuffer.isView(v)) return v
    const t = (Object.keys(ARRAY_TYPES) as ArrayType[]).find((k) => v instanceof ARRAY_TYPES[k])
    if (!t) throw new Error('unexpected array in the build')
    arrays.push(v)
    return { $: arrays.length - 1, t }
  })
  const header = new TextEncoder().encode(JSON.stringify({ body, lens: arrays.map((a) => a.byteLength) }))
  const parts: BlobPart[] = [new Uint32Array([header.length]), header]
  let at = 4 + header.length
  for (const a of arrays) {
    const pad = (4 - (at % 4)) % 4
    if (pad) parts.push(new Uint8Array(pad))
    parts.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength) as Uint8Array<ArrayBuffer>)
    at += pad + a.byteLength
  }
  const zipped = new Blob(parts).stream().pipeThrough(new CompressionStream('gzip'))
  return new Response(zipped).blob()
}

async function unpackBuild(url: string): Promise<ReliefBuild> {
  if (typeof DecompressionStream === 'undefined') throw new Error('this browser can’t unzip it')
  const res = await fetch(url)
  if (!res.ok || !res.body) throw new Error(`download failed (${res.status})`)
  const buf = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const hl = new DataView(buf).getUint32(0, true)
  const { body, lens } = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))) as { body: string; lens: number[] }
  const offsets: number[] = []
  let at = 4 + hl
  for (const len of lens) { at += (4 - (at % 4)) % 4; offsets.push(at); at += len }
  return JSON.parse(body, (_k, v) => {
    if (!v || typeof v !== 'object' || typeof v.$ !== 'number') return v
    const T = ARRAY_TYPES[v.t as ArrayType]
    return new T(buf, offsets[v.$], lens[v.$] / T.BYTES_PER_ELEMENT)
  }) as ReliefBuild
}

// The art's own holes (transparent areas the pin encloses: everything transparent that a flood
// from the border can't reach), from the cutout at full size (`alpha`, an²) — rounded off by
// `smooth` (a blurred mask cut at half, as the Studio's Hole finish does: the raw pixel edge traced
// as a ragged, stair-stepped wall) — merged into `holes` at the larger of the two sizes. `fill`
// (an²): transparent pixels the smoothing gave back to the face; `raw` (an²): the art's holes as they
// are. Unchanged/null without holes.
function withArtHoles(holes: { mask: Uint8Array; size: number } | undefined, alpha: Float32Array, an: number, smooth: number): { holes?: { mask: Uint8Array; size: number }; fill: Uint8Array | null; raw: Uint8Array | null } {
  const n = an * an
  const open = new Uint8Array(n) // transparent and reachable from the border
  const stack: number[] = []
  for (let i = 0; i < an; i++) for (const q of [i, n - an + i, i * an, i * an + an - 1]) if (alpha[q] <= 0.5 && !open[q]) { open[q] = 1; stack.push(q) }
  while (stack.length) {
    const q = stack.pop()!
    const x = q % an
    for (const r of [x > 0 ? q - 1 : -1, x < an - 1 ? q + 1 : -1, q >= an ? q - an : -1, q < n - an ? q + an : -1]) {
      if (r >= 0 && alpha[r] <= 0.5 && !open[r]) { open[r] = 1; stack.push(r) }
    }
  }
  let any = false
  const raw = new Float32Array(n)
  for (let i = 0; i < n; i++) if (alpha[i] <= 0.5 && !open[i]) { raw[i] = 1; any = true }
  if (!any) return { holes, fill: null, raw: null }
  const soft = blur(raw, Math.max(1, smooth * 24 * an / 2048), an)
  const size = Math.max(an, holes?.size ?? 0)
  const mask = new Uint8Array(size * size)
  const ka = an / size, kh = holes ? holes.size / size : 0
  for (let i = 0; i < mask.length; i++) {
    const y = Math.floor(i / size), x = i % size
    mask[i] = (soft[Math.floor(y * ka) * an + Math.floor(x * ka)] >= 0.5 ? 1 : 0) || (holes ? holes.mask[Math.floor(y * kh) * holes.size + Math.floor(x * kh)] : 0)
  }
  const fill = Uint8Array.from(raw, (v, i) => (v && soft[i] < 0.5 ? 1 : 0))
  return { holes: { mask, size }, fill, raw: Uint8Array.from(raw) }
}

// A hole mask as a smooth field (the mask lightly blurred) — its 0.5 line is the hole's edge, both
// for the face (holeTexture: cut per screen pixel) and the wall (holeLoops: traced between pixels),
// so the two always meet. Pixel-traced outlines and a face cut by whole mesh triangles never quite
// lined up: saw teeth and spikes all along the edge.
function holeField(mask: Uint8Array, size: number, grow = 0): Float32Array {
  if (grow > 0) mask = dilate(mask, size, grow)
  return blur(Float32Array.from(mask), Math.max(1, 1.5 * size / 2048), size)
}

// The body and back plate cut along the hole map (holeTexture) per pixel, as the face is: their
// x, y is the face's, so the map's coordinate is the position + 0.5
function holeDiscard(mat: THREE.Material, map: THREE.Texture) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.holeMap = { value: map }
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vHoleUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHoleUv = position.xy + 0.5;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D holeMap;\nvarying vec2 vHoleUv;')
      .replace('void main() {', 'void main() {\nif (texture2D(holeMap, vHoleUv).r > 0.5) discard;')
  }
  mat.customProgramCacheKey = () => 'hole-discard'
  mat.needsUpdate = true
}

// `field`: holeField as 0–255 (ReliefShape.field)
function holeTexture(field: Uint8Array, size: number): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(size, size)
  for (let i = 0; i < field.length; i++) { const v = field[i]; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255 }
  ctx.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.minFilter = THREE.LinearFilter // no mipmaps: a far-off pin's holes mustn't swell or close
  t.generateMipmaps = false
  return t
}

// The field's 0.5 line as closed loops in the pin's coordinates (marching squares, interpolated
// between pixels, one point per `step` px, then `smooth` passes of neighbour averaging), loops
// smaller than `minArea` px² left out. Pixel p sits at the face's texture coordinate (p + 0.5) / size,
// as the art's pixels do.
function holeLoops(field: Float32Array, size: number, minArea = 12, step = 1.5, smooth = 0): THREE.Vector2[][] {
  const iso = 0.5
  const at = (x: number, y: number) => field[y * size + x]
  // edge ids: horizontal (x,y)–(x+1,y) = 2·i, vertical (x,y)–(x,y+1) = 2·i + 1
  const H = (x: number, y: number) => (y * size + x) * 2, V = (x: number, y: number) => (y * size + x) * 2 + 1
  const point = (e: number): [number, number] => {
    const i = e >> 1, x = i % size, y = (i - x) / size
    const a = at(x, y), b = e & 1 ? at(x, y + 1) : at(x + 1, y)
    const t = Math.min(1, Math.max(0, (iso - a) / (b - a || 1e-6)))
    return e & 1 ? [x, y + t] : [x + t, y]
  }
  const link = new Map<number, number[]>()
  const join = (a: number, b: number) => {
    const la = link.get(a); if (la) la.push(b); else link.set(a, [b])
    const lb = link.get(b); if (lb) lb.push(a); else link.set(b, [a])
  }
  for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
    const tl = at(x, y) > iso, tr = at(x + 1, y) > iso, br = at(x + 1, y + 1) > iso, bl = at(x, y + 1) > iso
    const c = (tl ? 8 : 0) | (tr ? 4 : 0) | (br ? 2 : 0) | (bl ? 1 : 0)
    if (c === 0 || c === 15) continue
    const T = H(x, y), R = V(x + 1, y), B = H(x, y + 1), L = V(x, y)
    switch (c) {
      case 1: case 14: join(L, B); break
      case 2: case 13: join(B, R); break
      case 3: case 12: join(L, R); break
      case 4: case 11: join(T, R); break
      case 6: case 9: join(T, B); break
      case 7: case 8: join(L, T); break
      case 5: case 10: { // a saddle: settled by the cell's middle
        const mid = (at(x, y) + at(x + 1, y) + at(x + 1, y + 1) + at(x, y + 1)) / 4 > iso
        if ((c === 5) === mid) { join(L, T); join(B, R) } else { join(L, B); join(T, R) }
      }
    }
  }
  const loops: THREE.Vector2[][] = []
  const used = new Set<number>()
  for (const start of Array.from(link.keys())) {
    if (used.has(start)) continue
    const pts: [number, number][] = []
    let prev = -1, cur = start
    while (cur !== undefined && !used.has(cur)) {
      used.add(cur)
      pts.push(point(cur))
      const next = link.get(cur)!.find((e) => e !== prev && !used.has(e))
      prev = cur
      cur = next!
    }
    if (pts.length < 3) continue
    let area = 0
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1] }
    if (Math.abs(area) / 2 < minArea) continue
    let kept: [number, number][] = []
    let lx = Infinity, ly = Infinity
    for (const [px, py] of pts) {
      if ((px - lx) ** 2 + (py - ly) ** 2 < step * step) continue
      lx = px; ly = py
      kept.push([px, py])
    }
    for (let pass = 0; pass < smooth; pass++) {
      kept = kept.map((p, i) => {
        const a = kept[(i + kept.length - 1) % kept.length], b = kept[(i + 1) % kept.length]
        return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4]
      })
    }
    if (kept.length >= 3) loops.push(kept.map(([px, py]) => new THREE.Vector2((px + 0.5) / size - 0.5, 0.5 - (py + 0.5) / size)))
  }
  return loops
}

function dilate(mask: Uint8Array, size: number, r: number): Uint8Array {
  const out = new Uint8Array(mask.length)
  const tmp = new Uint8Array(mask.length)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let on = 0
    for (let d = -r; d <= r && !on; d++) { const xx = x + d; if (xx >= 0 && xx < size) on = mask[y * size + xx] }
    tmp[y * size + x] = on
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let on = 0
    for (let d = -r; d <= r && !on; d++) { const yy = y + d; if (yy >= 0 && yy < size) on = tmp[yy * size + x] }
    out[y * size + x] = on
  }
  return out
}

/** Frees what a relief pin's shaders hold beyond its materials (call before disposing its meshes). */
export function disposeRelief(group: THREE.Object3D) {
  group.traverse((o) => { (o.userData.disposeTextures as (() => void) | undefined)?.() })
}

let blank: THREE.DataTexture | null = null
function blankFinish() {
  if (!blank) { blank = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType); blank.needsUpdate = true }
  return blank
}

// No real relief: the old stand-in, with shape and detail guessed from the art's colours.
function guessedRelief(img: HTMLImageElement, maxAnisotropy: number): Relief {
  const { rgba } = readPixels(img, N)
  const alpha = alphaOf(rgba)
  const classes = classify(rgba, alpha)
  // The mesh only carries the broad shape (raised gold, recessed scene); the fine detail — filigree,
  // fur, lettering — lives in the normal map. Putting fine detail in the mesh made it spiky (a grid
  // can't hold detail finer than its own spacing).
  const { macro, fine } = heightMap(rgba, alpha, classes)

  const full = document.createElement('canvas')
  full.width = full.height = 1024
  const fctx = full.getContext('2d')!
  fctx.drawImage(img, 0, 0, 1024, 1024)
  if (!hasTransparency(rgba)) whiteToAlpha(fctx)
  bleedEdgeColour(full)
  delightGold(full, classes)
  const colorTex = new THREE.CanvasTexture(full)
  colorTex.colorSpace = THREE.SRGBColorSpace
  colorTex.anisotropy = maxAnisotropy
  const ormTex = toTexture(ormMap(classes, rgba))
  const emissiveTex = toTexture(emissiveMap(classes, rgba))
  emissiveTex.colorSpace = THREE.SRGBColorSpace

  const faceMaterial = new THREE.MeshPhysicalMaterial({
    map: colorTex,
    alphaTest: 0.5,
    normalMap: toTexture(normalMap(fine, 4 * S)),
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: ormTex, metalnessMap: ormTex, roughness: 1, metalness: 1,
    emissiveMap: emissiveTex, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.9,
    // A light clear coat only — a heavy one lays untinted glare over the gold and washes it out
    clearcoat: 0.18, clearcoatRoughness: 0.2,
    side: THREE.FrontSide,
  })

  const group = new THREE.Group()
  const outline = traceOutline(alpha)
  const { front, backZ } = addBodyAndBack(group, outline)
  const face = new THREE.PlaneGeometry(1, 1, GRID, GRID)
  const pos = face.attributes.position
  for (let i = 0; i < pos.count; i++) pos.setZ(i, front + 0.0008 + sample(macro, pos.getX(i) + 0.5, 0.5 - pos.getY(i)) * RELIEF)
  face.computeVertexNormals()
  group.add(new THREE.Mesh(face, faceMaterial))
  return { group, faceMaterial, backZ, outline }
}

// The bevelled metal body and the brushed back plate, in the pin's outline
function addBodyAndBack(group: THREE.Group, outline: THREE.Shape) {
  const gold = new THREE.MeshPhysicalMaterial({ color: 0xd2a44a, metalness: 1, roughness: 0.3, clearcoat: 0.25 })
  // Smooth normals round the sides and bevel (crisp only at real corners, like the star points):
  // the extrusion's own normals are one per outline segment, so the polished side showed every
  // segment as a facet
  const bodyGeo = toCreasedNormals(new THREE.ExtrudeGeometry(outline, { depth: BODY, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: 0.006, bevelSegments: 5, curveSegments: 8 }), THREE.MathUtils.degToRad(40))
  group.add(new THREE.Mesh(bodyGeo, gold))
  const back = new THREE.Mesh(backPlateGeometry(outline), new THREE.MeshPhysicalMaterial({ map: brushedBack(), metalness: 1, roughness: 0.42, color: 0xd9b25e }))
  back.position.z = -BEVEL - 0.0004
  group.add(back)
  return { front: BODY + BEVEL, backZ: -BEVEL, gold }
}

// A real relief's body (cleanRelief): no bevel and no sides of its own — the side wall is the
// relief's skirt, run straight down to the back. A cap facing forward just inside the back plate
// (only seen through a clear gem or a stray edge pixel of the face), and the brushed back plate.
// The face sits at the same height as on the bevelled body. setBacking places the two.
function addFlushBody(group: THREE.Group, outline: THREE.Shape) {
  const gold = new THREE.MeshPhysicalMaterial({ color: 0xd2a44a, metalness: 1, roughness: 0.3, clearcoat: 0.25 })
  const cap = new THREE.Mesh(new THREE.ShapeGeometry(outline), gold)
  const back = new THREE.Mesh(backPlateGeometry(outline), new THREE.MeshPhysicalMaterial({ map: brushedBack(), metalness: 1, roughness: 0.42, color: 0xd9b25e }))
  group.add(cap, back)
  return { front: BODY + BEVEL, gold, cap, back }
}

// The art is projected straight on, so a steep wall of the relief has no colour of its own (one
// row of pixels smeared down it) and the normal map, made head-on, says it faces forward. Walls
// are struck metal instead: plain gold, lit by the mesh's real (sideways) normal. `wall` (0–1) is
// where that starts: the |normal.z| below which a slope begins turning to gold. 0 = off: the art
// runs down every slope (the Studio's default since 2026-11-14).
// Since 2026-12-29 ("Gold walls") the steepness is cleaned up on the grid before it's used: specks a
// vertex or two wide (the engraving's little bumps) are dropped, and what's left is feathered, so
// the gold follows the real walls in clean bands instead of a noisy spatter.
function setWalls(face: THREE.BufferGeometry, attr: THREE.BufferAttribute, wall: number) {
  const n = face.attributes.normal
  const a = attr.array as Float32Array
  if (wall <= 0) { a.fill(0); attr.needsUpdate = true; return }
  for (let i = 0; i < n.count; i++) {
    const t = Math.min(1, Math.max(0, (Math.abs(n.getZ(i)) - wall) / 0.4))
    a[i] = 1 - t * t * (3 - 2 * t) // 1 where the surface is steep, 0 where it faces forward
  }
  const w = Math.round(Math.sqrt(n.count))
  if (w * w === n.count) {
    // the face is the (grid + 1)² plane: open (erode, then dilate) to drop specks, then feather —
    // each a 3-wide pass along the rows, then the columns
    const tmp = new Float32Array(a.length)
    const run = (src: Float32Array, dst: Float32Array, step: number, op: 0 | 1 | 2) => {
      for (let line = 0; line < w; line++) for (let k = 0; k < w; k++) {
        const i = step === 1 ? line * w + k : k * w + line
        const b = k > 0 ? src[i - step] : src[i], c = src[i], d = k < w - 1 ? src[i + step] : src[i]
        dst[i] = op === 0 ? Math.min(b, c, d) : op === 1 ? Math.max(b, c, d) : (b + c + d) / 3
      }
    }
    for (const op of [0, 1, 2, 2] as const) { run(a, tmp, 1, op); run(tmp, a, w, op) }
  }
  attr.needsUpdate = true
}

// Finishes (the Relief Studio's Material tab), read per pixel from finishMap — R = which + 16 ×
// coverage (0–15, under 15 on feathered edges: every effect blends in by it), G/B = its settings (0–1) — always on top of the art's own colours: 1 regular enamel (G roughness),
// 2 gold (G roughness), 3 gemstone (G inner glow, B transparency: real light transmission — coloured
// glass over the gold body beneath, like translucent enamel), 4 holo (G
// roughness, B rainbow: holographic foil — smooth rainbow bands that sweep as the pin tilts), 5 color fresnel (G strength: the art as it is straight on; tilted, its colours turn round the wheel),
// 6 hole (cut out; also cut from the geometry), 7 lenticular (G turn range, B picture set: that
// set's pictures, in lentAtlas, fading seamlessly one into the next as it turns), 8 pattern foil (G shine + seed, B noise + pattern:
// microscopic ridges tilting the surface, their direction swirling with noise). 0 = Auto.
const FINISH_GLSL = {
  head: `
uniform sampler2D finishMap;
uniform float hasFinish;
uniform sampler2D lentAtlas;
uniform vec3 lentGrid; // the lenticular pictures' grid: columns, rows, how many
uniform vec2 lentSets[8]; // each lenticular set: its first picture in the grid, how many
uniform float tierLook;   // 1 Grayscale, 3 Full (the badge's tier)
uniform float normalStrength; // the normal map's tilt, scaled (1 = as made)
uniform vec3 wallColor;       // the metal of the relief's steep walls (the pin's metal)
uniform float wallRough;
uniform sampler2D detailMap; // details over the finishes: R = slot + 16 × coverage
uniform float hasDetails;
uniform vec4 detA[15];    // per slot: lenticular turn (−1 off), its picture set, colour shift (−1 off), foil shine (−1 off)
uniform vec4 detB[15];    // per slot: foil noise, pattern, seed
varying float vWall;
varying vec3 vFoilT;
varying vec3 vFoilB;
varying vec3 vPinN; // the whole pin's facing (not the sculpted surface's) — tilt effects change as one
float foilHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// gradient (Perlin) noise, about −0.7..0.7
vec2 foilGrad(vec2 i) { float a = foilHash(i) * 6.2832; return vec2(cos(a), sin(a)); }
float foilPerlin(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(dot(foilGrad(i), f), dot(foilGrad(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0)), u.x),
             mix(dot(foilGrad(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0)), dot(foilGrad(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0)), u.x), u.y);
}
// Worley: the nearest of one random point per cell
vec2 foilCell(vec2 p) {
  vec2 i = floor(p), best = vec2(0.0);
  float bd = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = i + vec2(float(x), float(y));
    vec2 pt = c + vec2(foilHash(c), foilHash(c + 7.13));
    float d = dot(pt - p, pt - p);
    if (d < bd) { bd = d; best = pt; }
  }
  return best;
}
float foilNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(foilHash(i), foilHash(i + vec2(1.0, 0.0)), f.x), mix(foilHash(i + vec2(0.0, 1.0)), foilHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// colours turned round the colour wheel (a rotation about the grey axis)
vec3 hueRotate(vec3 c, float a) {
  const vec3 k = vec3(0.57735);
  float ca = cos(a);
  return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca);
}`,
  read: `
vec4 finTex = hasFinish > 0.5 ? texture2D(finishMap, vMapUv) : vec4(0.0);
float finV = floor(finTex.r * 255.0 + 0.5);
float fin = tierLook < 2.5 ? 0.0 : mod(finV, 16.0); // which finish (none below the Full tier)
float finCov = floor(finV / 16.0) / 15.0; // how much of it shows (feathered edges fade it out)
float finA = finTex.g, finB = finTex.b;
// The details on this pixel. An old finish map's Color Fresnel / Lenticular / Pattern Foil (5, 7,
// 8: finishes before details existed) is read as Auto with that detail — the same look.
float dLent = -1.0, dSet = 0.0, dFres = -1.0, dShine = -1.0, dNoise = 0.0, dPat = 0.0, dSeed = 0.0, dCov = 0.0;
if (fin > 4.5 && fin < 5.5) { dFres = finA; dCov = finCov; fin = 0.0; }
else if (fin > 6.5 && fin < 7.5) { dLent = finA; dSet = floor(finB * 255.0 + 0.5); dCov = finCov; fin = 0.0; }
else if (fin > 7.5 && fin < 8.5) {
  float fg = floor(finA * 255.0 + 0.5), fb = floor(finB * 255.0 + 0.5);
  dShine = mod(fg, 16.0) / 15.0; dSeed = floor(fg / 16.0); dNoise = mod(fb, 16.0) / 15.0; dPat = floor(fb / 16.0);
  dCov = finCov; fin = 0.0;
}
if (hasDetails > 0.5 && tierLook > 2.5) {
  float dv = floor(texture2D(detailMap, vMapUv).r * 255.0 + 0.5);
  int slot = int(mod(dv, 16.0)) - 1;
  if (slot >= 0) {
    vec4 a = detA[slot], b = detB[slot];
    dLent = a.x; dSet = a.y; dFres = a.z; dShine = a.w; dNoise = b.x; dPat = b.y; dSeed = b.z;
    dCov = floor(dv / 16.0) / 15.0;
  }
}
// (holes aren't cut by this map: its nearest-pixel ids would cut a stair-step — the smooth
// holeMap does it, before this)
diffuseColor.rgb = mix(diffuseColor.rgb, wallColor, vWall);
if (tierLook < 1.5) diffuseColor.rgb = vec3(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)));`,
  surface: `
if (fin > 0.5) {
  float m0 = metalnessFactor, r0 = roughnessFactor;
  if (fin < 1.5) { metalnessFactor = 0.0; roughnessFactor = mix(0.08, 0.85, finA); }
  else if (fin < 2.5) { metalnessFactor = 1.0; roughnessFactor = mix(0.04, 0.6, finA); }
  else if (fin < 3.5) { metalnessFactor = 0.0; roughnessFactor = 0.03; }
  else if (fin < 4.5) { metalnessFactor = 0.85; roughnessFactor = mix(0.04, 0.55, finA); }
  else if (fin > 7.5) { metalnessFactor = 0.6; roughnessFactor = 0.1; }
  else { metalnessFactor = 0.25; roughnessFactor = 0.12; }
  metalnessFactor = mix(m0, metalnessFactor, finCov);
  roughnessFactor = mix(r0, roughnessFactor, finCov);
}
if (fin < 0.5 && dCov > 0.0) {
  // details over Auto: the surface the old finishes had — part-metal and glossy (foil more metal,
  // so the art's colours stay bright under its glints)
  metalnessFactor = mix(metalnessFactor, dShine >= 0.0 ? 0.6 : 0.25, dCov);
  roughnessFactor = mix(roughnessFactor, dShine >= 0.0 ? 0.1 : 0.12, dCov);
}
metalnessFactor = mix(metalnessFactor, 1.0, vWall);
roughnessFactor = mix(roughnessFactor, wallRough, vWall);
if (tierLook < 1.5) { roughnessFactor = max(roughnessFactor, 0.24); metalnessFactor *= 0.95; }`,
  look: `
if (fin > 2.5 && vWall < 0.99) {
  vec3 dBase = diffuseColor.rgb, eBase = totalEmissiveRadiance;
  float face = 1.0 - vWall;
  float ndv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
  if (fin < 3.5) {
    float fres = pow(1.0 - ndv, 3.0);
    totalEmissiveRadiance += diffuseColor.rgb * (0.1 + finA * 0.5 + finA * 1.2 * fres) * face;
    diffuseColor.rgb *= mix(1.0, 0.55, face);
  } else if (fin < 4.5) {
    // holographic foil, like a holo sticker: smooth rainbow bands that sweep across as the pin
    // tilts (their phase follows the reflected view, plus a gentle diagonal across the pin),
    // tinting the art — most where it's light, as foil shows through pale ink. Rough foil follows
    // the sculpted detail (bands break up over hair and folds); smooth foil only the broad shape.
    vec3 nH = normalize(mix(nonPerturbedNormal, normal, finA));
    vec3 rv = reflect(-normalize(vViewPosition), nH);
    float t = rv.x * 0.9 + rv.y * 0.6 + (vMapUv.x - vMapUv.y) * 0.8;
    vec3 rb = 0.5 + 0.5 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67)));
    float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
    float amt = finB * face * (0.35 + 0.65 * smoothstep(0.15, 0.8, lum));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * rb * 1.7, amt);
    totalEmissiveRadiance += rb * 0.08 * amt;
  }
  diffuseColor.rgb = mix(dBase, diffuseColor.rgb, finCov);
  totalEmissiveRadiance = mix(eBase, totalEmissiveRadiance, finCov);
}
// Details over whatever finish is below (any mix at once): the lenticular pictures, then their
// colours shifted, then the foil's ridges over everything — each blended by its own coverage
if (dCov > 0.0 && vWall < 0.99) {
  vec3 dBase = diffuseColor.rgb, eBase = totalEmissiveRadiance;
  float face = 1.0 - vWall;
  if (dLent >= 0.0 && lentGrid.z > 0.5) {
    // lenticular: turning the pin left/right fades through the pictures — fully turned one way =
    // the first, the other way = the last (dLent: how far a turn that is). Seamless and gradual: each
    // neighbouring pair blends evenly across its whole share of the turn, eased at the ends, with
    // no lens lines (any ridge pattern showed as lines, and a hold-then-switch felt like a snap),
    // driven by the whole pin's tilt — the sculpted surface's own tilt varies pixel to pixel, and
    // mid-fade that showed as a pattern. dSet: which picture set this layer uses.
    vec2 lset = lentSets[int(clamp(dSet, 0.0, 7.0))];
    float n = max(lset.y, 1.0);
    vec3 nG = normalize(vPinN);
    float pos = clamp(nG.x / mix(0.25, 1.0, dLent) * 0.5 + 0.5, 0.0, 1.0) * (n - 1.0);
    float l0 = min(floor(pos), n - 1.0);
    float t = smoothstep(0.0, 1.0, pos - l0);
    float i0 = lset.x + l0, i1 = lset.x + min(l0 + 1.0, n - 1.0);
    vec2 cell0 = vec2(mod(i0, lentGrid.x), floor(i0 / lentGrid.x)), cell1 = vec2(mod(i1, lentGrid.x), floor(i1 / lentGrid.x));
    vec3 pic0 = texture2D(lentAtlas, vec2((cell0.x + vMapUv.x) / lentGrid.x, (lentGrid.y - 1.0 - cell0.y + vMapUv.y) / lentGrid.y)).rgb;
    vec3 pic1 = texture2D(lentAtlas, vec2((cell1.x + vMapUv.x) / lentGrid.x, (lentGrid.y - 1.0 - cell1.y + vMapUv.y) / lentGrid.y)).rgb;
    if (lset.y > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, mix(pic0, pic1, t), face);
  }
  if (dFres >= 0.0) {
    // color fresnel: straight on, the art exactly as it is; tilted, its colours turn round the
    // colour wheel — further the more it's tilted, and which way it's tilted picks the direction.
    // From the whole pin's tilt (not its sculpted surface), so the piece changes colour as one.
    vec3 nG = normalize(vPinN);
    float tilt = 1.0 - clamp(dot(nG, normalize(vViewPosition)), 0.0, 1.0);
    float amt = smoothstep(0.02, 0.4, tilt) * dFres * face;
    float side = atan(nG.y, nG.x);
    diffuseColor.rgb = hueRotate(diffuseColor.rgb, amt * 3.14159 * (1.0 + 0.6 * sin(side)));
  }
  if (dShine >= 0.0) {
    // pattern foil: microscopic parallel ridges whose slopes tilt the surface back and forth, so
    // thin lines of light run across it as it turns. Noise swirls their direction across the
    // piece (0 = all one way, like brushed metal). Ridges far finer than a screen pixel would only
    // shimmer, so they fade with distance (fwidth) and sharpen up close.
    // dShine, dSeed (0–15), dNoise and dPat — the pattern that steers the ridges: 0 swirl (value noise), 1 perlin, 2 turbulence (folded perlin: creases),
    // 3 cracked ice (Worley cells, straight ridges per shard), 4 gem facets (rings round each
    // Worley cell's centre), 5 sunburst (radiating from the pin's middle). Noise 0 = straight lines.
    float fShine = dShine, fNoise = dNoise, fType = dPat;
    vec2 seed = dSeed * vec2(17.31, 9.73);
    vec2 q = vMapUv * 5.0 + seed;
    vec2 straight = vec2(cos(0.6), sin(0.6));
    float ph;
    vec2 dir;
    if (fType < 3.5) {
      float ang;
      if (fType < 0.5) ang = 6.2832 * foilNoise(q) + 2.5 * foilNoise(q * 3.8);
      else if (fType < 1.5) ang = 6.2832 * (foilPerlin(q) + 0.5 * foilPerlin(q * 2.1));
      else if (fType < 2.5) ang = 6.2832 * (abs(foilPerlin(q)) + 0.5 * abs(foilPerlin(q * 2.1)) + 0.25 * abs(foilPerlin(q * 4.3)));
      else ang = 6.2832 * foilHash(foilCell(q * 2.0));
      ang = mix(0.6, ang, fNoise);
      dir = vec2(cos(ang), sin(ang));
      ph = dot(vMapUv * 900.0, dir);
    } else {
      vec2 d;
      if (fType < 4.5) { vec2 p8 = vMapUv * 8.0 + seed; d = p8 - foilCell(p8); ph = length(d) * 112.0; }
      else { d = vMapUv - 0.5; ph = atan(d.y, d.x) * 320.0; d = vec2(-d.y, d.x); }
      dir = normalize(d + 1e-5);
      ph = mix(dot(vMapUv * 900.0, straight), ph, fNoise);
      dir = normalize(mix(straight, dir, fNoise) + 1e-5);
    }
    float aa = clamp(2.2 - fwidth(ph) * 0.5, 0.0, 1.0);
    vec2 g = dir * cos(ph) * mix(0.1, 0.55, fShine) * aa * face;
    vec3 nFoil = normalize(normal + vFoilT * g.x + vFoilB * g.y);
    normal = normalize(mix(normal, nFoil, dCov));
    // part-metal so the art's colours stay bright, plus thin glints along the ridge crests that
    // run across the foil as the ridges' tilt toward the viewer changes
    float glint = pow(clamp(dot(nFoil, normalize(vec3(-0.35, 0.45, 0.82))), 0.0, 1.0), 22.0) * mix(0.35, 1.4, fShine) * aa;
    vec3 fBase = diffuseColor.rgb;
    totalEmissiveRadiance += (fBase * 0.18 + mix(fBase, vec3(1.0, 0.95, 0.85), 0.6) * glint) * face;
  }
  diffuseColor.rgb = mix(dBase, diffuseColor.rgb, dCov);
  totalEmissiveRadiance = mix(eBase, totalEmissiveRadiance, dCov);
}`,
}

const DETAIL_SLOTS = 15 // = DETAIL_MAX_SLOTS in lib/reliefStudio.ts
const WALL_GOLD = new THREE.Color(0.62, 0.40, 0.12) // the relief's steep walls, as struck gold (linear)

function installWallShader(mat: THREE.MeshPhysicalMaterial) {
  const uniforms = {
    finishMap: { value: blankFinish() as THREE.Texture }, hasFinish: { value: 0 },
    lentAtlas: { value: blankFinish() as THREE.Texture }, lentGrid: { value: new THREE.Vector3(1, 1, 0) },
    lentSets: { value: Array.from({ length: 8 }, () => new THREE.Vector2(0, 0)) },
    tierLook: { value: 3 },
    holeMap: { value: blankFinish() as THREE.Texture }, hasHoles: { value: 0 },
    normalStrength: { value: 1 },
    wallColor: { value: WALL_GOLD.clone() }, wallRough: { value: 0.32 },
    detailMap: { value: blankFinish() as THREE.Texture }, hasDetails: { value: 0 },
    detA: { value: Array.from({ length: DETAIL_SLOTS }, () => new THREE.Vector4(-1, 0, -1, -1)) },
    detB: { value: Array.from({ length: DETAIL_SLOTS }, () => new THREE.Vector4()) },
  }
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms)
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float wall;\nvarying float vWall;\nvarying vec3 vFoilT;\nvarying vec3 vFoilB;\nvarying vec3 vPinN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWall = wall;\nvFoilT = normalize(normalMatrix * vec3(1.0, 0.0, 0.0));\nvFoilB = normalize(normalMatrix * vec3(0.0, 1.0, 0.0));\nvPinN = normalize(normalMatrix * vec3(0.0, 0.0, 1.0));')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>' + FINISH_GLSL.head + '\nuniform sampler2D holeMap;\nuniform float hasHoles;')
      // holes: cut along the hole field's smooth 0.5 line (holeField), per pixel
      .replace('#include <map_fragment>', '#include <map_fragment>\nif (hasHoles > 0.5 && texture2D(holeMap, vMapUv).r > 0.5) discard;' + FINISH_GLSL.read)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>' + FINISH_GLSL.surface)
      // the normal map's strength: up to 1, blended in over the mesh's own normals (0 = the mesh
      // alone); past 1, the map's own tilt (away from the pin's facing) is exaggerated — not its
      // difference from the mesh, which amplified the mesh's detail backwards
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalStrength <= 1.0 ? normalize(mix(nonPerturbedNormal, normal, normalStrength)) : normalize(normalize(vPinN) + (normal - normalize(vPinN)) * normalStrength);\nnormal = normalize(mix(normal, nonPerturbedNormal, vWall));')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + FINISH_GLSL.look)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (tierLook < 1.5) totalEmissiveRadiance = vec3(dot(totalEmissiveRadiance, vec3(0.299, 0.587, 0.114)));')
      .replace('#include <transmission_fragment>', THREE.ShaderChunk.transmission_fragment.replace(
        'material.transmission = transmission;',
        'material.transmission = transmission * ((fin > 2.5 && fin < 3.5) ? finB * finCov * (1.0 - vWall) : 0.0);'))
  }
  // A back face (the relief's underside, seen edge-on — the face is drawn double-sided, buildRelief)
  // is all wall: solid gold, no art, no finish. vWall is read-only in a fragment shader, so every use
  // reads pinWall instead.
  const compile = mat.onBeforeCompile
  mat.onBeforeCompile = (s, r) => {
    compile.call(mat, s, r)
    s.fragmentShader = s.fragmentShader
      .replace(/\bvWall\b/g, 'pinWall')
      .replace('varying float pinWall;', 'varying float vWall;')
      .replace('void main() {', 'void main() {\nfloat pinWall = gl_FrontFacing ? vWall : 1.0;')
  }
  mat.customProgramCacheKey = () => 'relief-walls-finish-2sided'
  return uniforms
}

// ── Reading the art ─────────────────────────────────────────────────────────────────────────

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not load the art'))
    img.src = url
  })
}

function readPixels(img: HTMLImageElement, size: number) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img, 0, 0, size, size)
  const data = ctx.getImageData(0, 0, size, size).data
  if (!hasTransparency(data)) {
    whiteToAlpha(ctx)
    return { rgba: ctx.getImageData(0, 0, size, size).data }
  }
  return { rgba: data }
}

// Transparent pixels in a PNG still carry a colour (often the white the art was cut from). Texture
// filtering blends neighbouring pixels, so at the outline that hidden white leaks in as a pale band.
// Fill the transparent area with the edge's own colours (a heavy blur of the art, composited
// underneath) while keeping the alpha exactly as it was.
function bleedEdgeColour(c: HTMLCanvasElement) {
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  const original = ctx.getImageData(0, 0, c.width, c.height)
  const tmp = document.createElement('canvas')
  tmp.width = c.width; tmp.height = c.height
  const t = tmp.getContext('2d')!
  for (const r of [24, 12, 6, 3]) { t.filter = `blur(${r}px)`; t.drawImage(c, 0, 0) }
  t.filter = 'none'
  t.drawImage(c, 0, 0)
  const bled = t.getImageData(0, 0, c.width, c.height)
  for (let i = 3; i < bled.data.length; i += 4) {
    const a = original.data[i]
    if (a > 250) { bled.data[i - 3] = original.data[i - 3]; bled.data[i - 2] = original.data[i - 2]; bled.data[i - 1] = original.data[i - 1] }
    bled.data[i] = a
  }
  ctx.putImageData(bled, 0, 0)
}

// Art like this has its lighting painted in — bright highlights, dark shadows on the metal. Under
// real lights those double up (a polished rim that's painted near-white reflects as white). Pull the
// gold toward a true gold tone, keeping a little of the painted shading for depth; the relief and
// the scene's lights then supply the real shine.
function delightGold(c: HTMLCanvasElement, k: Uint8Array) {
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  const img = ctx.getImageData(0, 0, c.width, c.height)
  const d = img.data, s = c.width / N
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    const ki = k[Math.min(N - 1, (y / s) | 0) * N + Math.min(N - 1, (x / s) | 0)]
    if (ki !== Kind.Gold) continue
    const o = (y * c.width + x) * 4
    const lum = (0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2]) / 255
    const shade = 0.62 + 0.45 * (lum - 0.5)
    const target = [216 * shade, 163 * shade, 66 * shade]
    const mix = 0.6
    d[o] = d[o] * (1 - mix) + target[0] * mix
    d[o + 1] = d[o + 1] * (1 - mix) + target[1] * mix
    d[o + 2] = d[o + 2] * (1 - mix) + target[2] * mix
  }
  ctx.putImageData(img, 0, 0)
}

function alphaOf(rgba: Uint8ClampedArray): Float32Array {
  const a = new Float32Array(N * N)
  for (let i = 0; i < a.length; i++) a[i] = rgba[i * 4 + 3] / 255
  return a
}

const enum Kind { None, Gold, Gem, Glow, Scene, Paint }

function hsv(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn
  let h = 0
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6
    else if (mx === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return [h, mx ? d / mx : 0, mx / 255]
}

// What each pixel is made of, from its colour. Gems are small, strongly saturated specks that
// aren't gold; glow is pale, bright cyan/blue (lightning, magic); scene is the greens of a painted
// background; everything else is painted enamel.
// Gold decided by neighbourhood, not per pixel: fur, skin and wood often share gold's hue, and the
// scattered pixels that passed the colour test became mirror-polished flecks (dark specks on
// Teemo's face). Smoothing the gold mask keeps the solid gold frame and drops the flecks.
function solidifyGold(k: Uint8Array) {
  const g = blur(Float32Array.from(k, (c) => (c === Kind.Gold ? 1 : 0)), 2.5 * S)
  for (let i = 0; i < k.length; i++) {
    if (k[i] === Kind.Gold && g[i] < 0.6) k[i] = Kind.Paint
    else if (k[i] === Kind.Paint && g[i] > 0.85) k[i] = Kind.Gold // fill pinholes in the gold
  }
}

function classify(rgba: Uint8ClampedArray, alpha: Float32Array): Uint8Array {
  const k = new Uint8Array(N * N)
  const sat = new Uint8Array(N * N)
  const nearEdge = blur(alpha, 14 * S)
  for (let i = 0; i < N * N; i++) {
    if (alpha[i] < 0.5) { k[i] = Kind.None; continue }
    const [h, s, v] = hsv(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2])
    if (h >= 28 && h <= 58 && s > 0.32 && v > 0.3) k[i] = Kind.Gold
    // Pale bands along the outline: painted-in highlights on the metal rim, or the coin's side
    // drawn in perspective (AI art often does this) — they're gold, not white paint
    else if (s < 0.38 && v > 0.55 && nearEdge[i] < 0.985) k[i] = Kind.Gold
    else if (h >= 175 && h <= 225 && s > 0.15 && s < 0.85 && v > 0.72) k[i] = Kind.Glow
    else if (h > 70 && h < 165 && s > 0.3) k[i] = Kind.Scene
    else k[i] = Kind.Paint
    if (s > 0.55 && v > 0.25 && k[i] !== Kind.Gold) sat[i] = 1
  }
  // Gems: small connected blobs of strong saturation, set into gold.
  const seen = new Uint8Array(N * N)
  const maxArea = N * N * 0.0012
  for (let i = 0; i < N * N; i++) {
    if (!sat[i] || seen[i]) continue
    const blob: number[] = []
    const stack = [i]
    seen[i] = 1
    let touchesGold = false
    while (stack.length && blob.length <= maxArea) {
      const p = stack.pop()!
      blob.push(p)
      const x = p % N, y = (p / N) | 0
      for (const q of [x > 0 ? p - 1 : -1, x < N - 1 ? p + 1 : -1, y > 0 ? p - N : -1, y < N - 1 ? p + N : -1]) {
        if (q < 0) continue
        if (k[q] === Kind.Gold) touchesGold = true
        if (sat[q] && !seen[q]) { seen[q] = 1; stack.push(q) }
      }
    }
    if (blob.length <= maxArea && blob.length > 4 && touchesGold) for (const p of blob) k[p] = Kind.Gem
  }
  return k
}

// ── Height, normals, materials ──────────────────────────────────────────────────────────────

function blur(src: Float32Array, radius: number, size = N): Float32Array {
  // Separable box blur, applied twice (≈ gaussian)
  const r = Math.max(1, Math.round(radius))
  let a = src, b = new Float32Array(size * size)
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < size; y++) {
      let acc = 0
      for (let x = -r; x <= r; x++) acc += a[y * size + Math.min(size - 1, Math.max(0, x))]
      for (let x = 0; x < size; x++) {
        b[y * size + x] = acc / (2 * r + 1)
        acc += a[y * size + Math.min(size - 1, x + r + 1)] - a[y * size + Math.max(0, x - r)]
      }
    }
    const c = new Float32Array(size * size)
    for (let x = 0; x < size; x++) {
      let acc = 0
      for (let y = -r; y <= r; y++) acc += b[Math.min(size - 1, Math.max(0, y)) * size + x]
      for (let y = 0; y < size; y++) {
        c[y * size + x] = acc / (2 * r + 1)
        acc += b[Math.min(size - 1, y + r + 1) * size + x] - b[Math.max(0, y - r) * size + x]
      }
    }
    a = c
    b = new Float32Array(size * size)
  }
  return a
}

function heightMap(rgba: Uint8ClampedArray, alpha: Float32Array, k: Uint8Array): { macro: Float32Array; fine: Float32Array } {
  const lum = new Float32Array(N * N)
  for (let i = 0; i < N * N; i++) lum[i] = (0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2]) / 255
  const lumSoft = blur(lum, 6 * S)
  const base = new Float32Array(N * N)
  for (let i = 0; i < N * N; i++) {
    base[i] = k[i] === Kind.Gold ? 0.62 : k[i] === Kind.Gem ? 0.7 : k[i] === Kind.Scene ? 0.18 : k[i] === Kind.Glow ? 0.55 : k[i] === Kind.Paint ? 0.48 : 0
  }
  // Wide enough that a speckle of mis-classified pixels can't poke a spike out of the surface
  const baseSoft = blur(base, 4 * S)
  // Rounded edge: the relief eases down to the body over a wide band at the outline, so there's
  // no steep wall there (a steep wall stretches the rim's pale highlight into a white band)
  const edge = blur(alpha, 12 * S)
  const toneRaw = new Float32Array(N * N)
  for (let i = 0; i < N * N; i++) toneRaw[i] = k[i] === Kind.Gold ? (lum[i] - 0.5) * 0.3 : 0 // bright gold sits higher
  const tone = blur(toneRaw, 3 * S)
  const macro = new Float32Array(N * N)
  const fine = new Float32Array(N * N)
  for (let i = 0; i < N * N; i++) {
    if (alpha[i] < 0.02) continue
    const t = Math.min(1, Math.max(0, (edge[i] - 0.5) * 2))
    const e = t * t * (3 - 2 * t) // smoothstep
    macro[i] = Math.max(0, Math.min(1, baseSoft[i] + tone[i])) * e
    // Fine detail only (the mesh already has the broad slopes): filigree, fur, folds, plus the
    // crisp class edges the mesh's softened version doesn't have
    fine[i] = ((lum[i] - lumSoft[i]) * 0.5 + (base[i] - baseSoft[i]) * 0.35) * e
  }
  return { macro: blur(macro, 2 * S), fine: blur(fine, 0.6) }
}

// A HavenRelief height map (white = high), used exactly as made: zero outside the art's cutout.
// The badge's depth map at HN². `wide`: a 16-bit map (R high byte, G low — lib/reliefStudio.ts
// heightPng, `maps: 2`), read exactly (no colour management) at its own size and only then resized,
// as numbers — drawn straight to HN, the canvas would blend the low bytes into nonsense.
async function reliefHeight(img: HTMLImageElement, art: HTMLImageElement, wide = false): Promise<{ h: Float32Array; a: Float32Array }> {
  const a = artAlphaAt(art)
  const h = new Float32Array(HN * HN)
  if (!wide) {
    const d = readSquare(img)
    for (let i = 0; i < HN * HN; i++) h[i] = a[i] < 0.02 ? 0 : d[i * 4] / 255
    return { h, a }
  }
  const bmp = await createImageBitmap(img, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const w = bmp.width, ht = bmp.height
  const c = document.createElement('canvas')
  c.width = w; c.height = ht
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bmp, 0, 0)
  bmp.close()
  const d = ctx.getImageData(0, 0, w, ht).data
  const src = new Float32Array(w * ht)
  for (let i = 0; i < w * ht; i++) src[i] = (d[i * 4] * 256 + d[i * 4 + 1]) / 65535
  for (let y = 0; y < HN; y++) for (let x = 0; x < HN; x++) {
    const i = y * HN + x
    if (a[i] < 0.02) continue
    if (w === HN && ht === HN) { h[i] = src[i]; continue }
    // bilinear, pixel centres lined up
    const fx = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / HN - 0.5)), fy = Math.min(ht - 1, Math.max(0, ((y + 0.5) * ht) / HN - 0.5))
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(ht - 1, y0 + 1), tx = fx - x0, ty = fy - y0
    const top = src[y0 * w + x0] * (1 - tx) + src[y0 * w + x1] * tx, bot = src[y1 * w + x0] * (1 - tx) + src[y1 * w + x1] * tx
    h[i] = top * (1 - ty) + bot * ty
  }
  return { h, a }
}

// The art's cut-out at HN² — what reliefHeight gives the relief as its alpha (and the build is made from)
function artAlphaAt(art: HTMLImageElement): Float32Array {
  const ad = readSquare(art), a = new Float32Array(HN * HN)
  for (let i = 0; i < HN * HN; i++) a[i] = ad[i * 4 + 3] / 255
  return a
}

function readSquare(im: HTMLImageElement): Uint8ClampedArray {
  const c = document.createElement('canvas')
  c.width = c.height = HN
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(im, 0, 0, HN, HN)
  return ctx.getImageData(0, 0, HN, HN).data
}

function normalMap(h: Float32Array, strength: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = N
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(N, N)
  const at = (x: number, y: number) => h[Math.min(N - 1, Math.max(0, y)) * N + Math.min(N - 1, Math.max(0, x))]
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1))
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1))
    let nx = -dx * strength, ny = dy * strength, nz = 1
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l
    const o = (y * N + x) * 4
    img.data[o] = (nx * 0.5 + 0.5) * 255
    img.data[o + 1] = (ny * 0.5 + 0.5) * 255
    img.data[o + 2] = (nz * 0.5 + 0.5) * 255
    img.data[o + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return c
}

// Roughness in green, metalness in blue (three.js convention).
function ormMap(k: Uint8Array, rgba: Uint8ClampedArray, clean = false): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = N
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(N, N)
  for (let i = 0; i < N * N; i++) {
    const lum = (rgba[i * 4] + rgba[i * 4 + 1] + rgba[i * 4 + 2]) / 765
    let rough = 0.4, metal = 0
    // clean (a real relief, Auto finish): one shiny painted surface — no guessed metal (detected
    // gold came out patchy, dark gold art turning murky olive as metal)
    if (clean) rough = 0.22
    else if (k[i] === Kind.Gold) { metal = 1; rough = clean ? 0.3 : 0.38 - lum * 0.22 }  // brighter gold = more polished (clean: even polish, no mottling)
    else if (k[i] === Kind.Gem) { rough = 0.04 }
    else if (k[i] === Kind.Glow) { rough = 0.18 }
    else if (k[i] === Kind.Scene) { rough = 0.5 }
    else if (k[i] === Kind.Paint) { rough = 0.45 }
    img.data[i * 4] = 0
    img.data[i * 4 + 1] = Math.round(Math.max(0.03, rough) * 255)
    img.data[i * 4 + 2] = Math.round(metal * 255)
    img.data[i * 4 + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return c
}

// Glow: lightning/magic keep their own colour as light; gems get a faint inner fire.
function emissiveMap(k: Uint8Array, rgba: Uint8ClampedArray): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = N
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(N, N)
  for (let i = 0; i < N * N; i++) {
    const f = k[i] === Kind.Glow ? 0.55 : k[i] === Kind.Gem ? 0.25 : 0
    img.data[i * 4] = rgba[i * 4] * f
    img.data[i * 4 + 1] = rgba[i * 4 + 1] * f
    img.data[i * 4 + 2] = rgba[i * 4 + 2] * f
    img.data[i * 4 + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  // soften into a bloom-ish halo
  ctx.filter = `blur(${1.5 * S}px)`
  ctx.drawImage(c, 0, 0)
  return c
}

function toTexture(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.NoColorSpace
  return t
}

function sample(h: Float32Array, u: number, v: number, size = N): number {
  const x = Math.min(size - 1, Math.max(0, u * (size - 1))), y = Math.min(size - 1, Math.max(0, v * (size - 1)))
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(size - 1, x0 + 1), y1 = Math.min(size - 1, y0 + 1)
  const fx = x - x0, fy = y - y0
  const a = h[y0 * size + x0] * (1 - fx) + h[y0 * size + x1] * fx
  const b = h[y1 * size + x0] * (1 - fx) + h[y1 * size + x1] * fx
  return a * (1 - fy) + b * fy
}

// ── Outline → shape ─────────────────────────────────────────────────────────────────────────

// Trace the outer edge of the opaque area (Moore-neighbour tracing on a coarser grid), simplify it,
// and return it as a shape in the art's unit square (x right, y up, centred).
export function traceOutline(alpha: Float32Array, size = N, smoothPasses?: number): THREE.Shape {
  // Traced at up to 1024 (512 left stair-steps that caught the light down the polished side)
  const M = Math.min(1024, size), step = size / M
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < M && y < M && alpha[Math.floor(y * step) * size + Math.floor(x * step)] > 0.5
  // Start: first solid pixel scanning from the top-left
  let sx = -1, sy = -1
  outer: for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) if (solid(x, y)) { sx = x; sy = y; break outer }
  if (sx < 0) return circleShape()
  const dirs = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]
  const pts: [number, number][] = [[sx, sy]]
  let cx = sx, cy = sy, dir = 7
  for (let guard = 0; guard < M * M; guard++) {
    let found = false
    for (let k = 0; k < 8; k++) {
      const d = (dir + 6 + k) % 8 // start searching from the left of the incoming direction
      const nx = cx + dirs[d][0], ny = cy + dirs[d][1]
      if (solid(nx, ny)) { cx = nx; cy = ny; dir = d; found = true; break }
    }
    if (!found) break
    if (cx === sx && cy === sy) break
    pts.push([cx, cy])
  }
  // Simplify: keep a point every ~2 grid units, then smooth lightly
  const simple: [number, number][] = []
  for (let i = 0; i < pts.length; i += 2) simple.push(pts[i])
  // Several smoothing passes: pixel stair-steps left in the outline catch the light as stripes
  // down the polished side wall
  let smooth = simple
  for (let pass = 0; pass < (smoothPasses ?? 6 * (M / 512)); pass++) {
    const prev = smooth
    smooth = prev.map((p, i) => {
      const a = prev[(i - 1 + prev.length) % prev.length], b = prev[(i + 1) % prev.length]
      return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4] as [number, number]
    })
  }
  const shape = new THREE.Shape(smooth.map(([x, y]) => new THREE.Vector2((x + 0.5) / M - 0.5, 0.5 - (y + 0.5) / M)))
  return shape
}

function circleShape() {
  const s = new THREE.Shape()
  s.absarc(0, 0, 0.48, 0, Math.PI * 2, false)
  return s
}

/** A flat back plate in the pin's outline, facing −z. Not made by turning a front-facing shape
 *  around — that mirrors it left-to-right, so it wouldn't line up with an asymmetric pin. The UVs
 *  are mirrored instead, so the back stamp reads correctly from behind. */
export function backPlateGeometry(outline: THREE.Shape | THREE.Shape[]): THREE.BufferGeometry {
  const geo = new THREE.ShapeGeometry(outline, 12)
  const idx = geo.index!
  for (let i = 0; i < idx.count; i += 3) { const b = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, b) }
  const pos = geo.attributes.position, nrm = geo.attributes.normal, uv = geo.attributes.uv
  for (let i = 0; i < pos.count; i++) { nrm.setXYZ(i, 0, 0, -1); uv.setXY(i, 0.5 - pos.getX(i), pos.getY(i) + 0.5) }
  return geo
}

// The back plate's other finishes (ReliefLook.backFinish): one canvas per pin, its picture and its
// bump map at once (light = raised) — polished = the stamp on a clean plate; the patterns those of
// die-struck and engraved pin backs, under the stamp in a plain panel. Drawn as seen from the back.
function backPlateCanvas() {
  const c = document.createElement('canvas')
  c.width = c.height = 1024
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return { ctx: c.getContext('2d', { willReadFrequently: true })!, tex }
}

// a fixed sequence of "random" numbers, so the hammered dents are the same every time
const seeded = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }

function drawBack(ctx: CanvasRenderingContext2D, finish: BackFinish, scale: number, angle: number, tile: boolean, img: HTMLImageElement | null) {
  const S = 1024
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = finish === 'polished' ? '#c4c4c4' : '#9a9a9a'
  ctx.fillRect(0, 0, S, S)
  if (finish !== 'polished') {
    ctx.translate(S / 2, S / 2)
    ctx.rotate((angle * Math.PI) / 180)
    const R = S * 0.75 // reaches every corner at any angle
    const hi = '#d0d0d0'
    if (finish === 'waffle') {
      const cell = 32 * scale, gap = 5 * scale
      ctx.fillStyle = hi
      for (let y = -R; y < R; y += cell) for (let x = -R; x < R; x += cell) ctx.fillRect(x + gap, y + gap, cell - 2 * gap, cell - 2 * gap)
    } else if (finish === 'sunburst') {
      // fine rays from the middle, alternately raised
      const n = Math.max(24, Math.round(180 / scale) * 2)
      ctx.fillStyle = hi
      for (let i = 0; i < n; i += 2) {
        const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R * 1.5, a0, a1); ctx.closePath(); ctx.fill()
      }
    } else if (finish === 'rings') {
      // engine-turned rings, each a soft raised ridge
      const step = 12 * scale
      for (let r = step; r < R * 1.5; r += step) {
        ctx.strokeStyle = '#b8b8b8'; ctx.lineWidth = step * 0.75
        ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke()
        ctx.strokeStyle = hi; ctx.lineWidth = step * 0.45
        ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke()
      }
    } else if (finish === 'diamond') {
      // knurling: little pyramids on a diagonal grid, stepped up to a point
      ctx.rotate(Math.PI / 4)
      const cell = 22 * scale
      for (let y = -R * 1.5; y < R * 1.5; y += cell) for (let x = -R * 1.5; x < R * 1.5; x += cell) {
        for (let k = 0; k < 5; k++) {
          const inset = cell * (0.06 + k * 0.09), v = 0x9a + k * 14
          ctx.fillStyle = `rgb(${v},${v},${v})`
          ctx.fillRect(x + inset, y + inset, cell - 2 * inset, cell - 2 * inset)
        }
      }
    } else if (finish === 'honeycomb') {
      const r = 20 * scale, w = Math.sqrt(3) * r, gap = 0.82
      ctx.fillStyle = hi
      for (let row = 0, y = -R; y < R; row++, y += r * 1.5) for (let x = -R + (row % 2 ? w / 2 : 0); x < R; x += w) {
        ctx.beginPath()
        for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * Math.PI) / 3; ctx.lineTo(x + Math.cos(a) * r * gap, y + Math.sin(a) * r * gap) }
        ctx.closePath(); ctx.fill()
      }
    } else if (finish === 'hammered') {
      // overlapping soft dents (dark = sunk), with light rims between them
      const rnd = seeded(7)
      ctx.fillStyle = '#b6b6b6'
      ctx.fillRect(-R, -R, 2 * R, 2 * R)
      const n = Math.round(900 / (scale * scale))
      for (let i = 0; i < n; i++) {
        const x = (rnd() * 2 - 1) * R, y = (rnd() * 2 - 1) * R, rr = (18 + rnd() * 26) * scale
        const g = ctx.createRadialGradient(x, y, 0, x, y, rr)
        g.addColorStop(0, 'rgba(120,120,120,0.55)'); g.addColorStop(0.7, 'rgba(150,150,150,0.25)'); g.addColorStop(1, 'rgba(210,210,210,0)')
        ctx.fillStyle = g
        ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.fill()
      }
    } else if (finish === 'custom' && img) {
      // your own picture as height: its transparency if it has any, else its brightness
      const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height
      const t = document.createElement('canvas'), fit = Math.min(1, 1024 / Math.max(w, h))
      t.width = Math.max(1, Math.round(w * fit)); t.height = Math.max(1, Math.round(h * fit))
      const tc = t.getContext('2d')!
      tc.drawImage(img, 0, 0, t.width, t.height)
      const px = tc.getImageData(0, 0, t.width, t.height)
      let clear = 0
      for (let i = 3; i < px.data.length; i += 4) if (px.data[i] < 250) clear++
      const byAlpha = clear > px.data.length / 4 * 0.01
      for (let i = 0; i < px.data.length; i += 4) {
        const d = px.data
        const v = byAlpha ? d[i + 3] / 255 : (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255
        const g = Math.round(0x9a + v * (0xd8 - 0x9a))
        d[i] = d[i + 1] = d[i + 2] = g; d[i + 3] = byAlpha ? 255 * v : 255
      }
      tc.putImageData(px, 0, 0)
      // Size 1: the picture fills the back once (or a tile a quarter of it, repeated)
      const big = (tile ? S / 4 : S) * scale, k = big / Math.max(t.width, t.height), dw = t.width * k, dh = t.height * k
      if (tile) { for (let y = -R; y < R; y += dh) for (let x = -R; x < R; x += dw) ctx.drawImage(t, x, y, dw, dh) }
      else ctx.drawImage(t, -dw / 2, -dh / 2, dw, dh)
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    // the stamp's plain panel (your own picture keeps the whole back)
    if (finish !== 'custom') { ctx.fillStyle = '#b4b4b4'; ctx.fillRect(232, 410, 560, 150) }
  }
  ctx.fillStyle = 'rgba(40,30,15,0.55)'
  ctx.textAlign = 'center'
  ctx.font = '900 70px Inter, system-ui, sans-serif'
  ctx.fillText('TCG HAVEN', 512, 470)
  ctx.font = '700 36px Inter, system-ui, sans-serif'
  ctx.fillText('HAVEN BADGES · OFFICIAL PIN', 512, 530)
  ctx.restore()
}

export function brushedBack() {
  const c = document.createElement('canvas')
  c.width = c.height = 1024
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#b8b8b8'
  ctx.fillRect(0, 0, 1024, 1024)
  for (let y = 0; y < 1024; y += 3) {
    ctx.fillStyle = `rgba(255,255,255,${0.04 + Math.random() * 0.08})`
    ctx.fillRect(0, y, 1024, 1)
  }
  ctx.fillStyle = 'rgba(40,30,15,0.55)'
  ctx.textAlign = 'center'
  ctx.font = '900 70px Inter, system-ui, sans-serif'
  ctx.fillText('TCG HAVEN', 512, 470)
  ctx.font = '700 36px Inter, system-ui, sans-serif'
  ctx.fillText('HAVEN BADGES · OFFICIAL PIN', 512, 530)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
