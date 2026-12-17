// The Relief Studio's maths: a HavenRelief kit (the AI's raw results — tools/havenrelief) plus the
// staff member's settings → the pin's height map. Runs in the browser on every slider move, so
// it's plain array work; the Studio runs it at 1024² while you tweak and at the kit's full 2048²
// when it saves. tools/havenrelief/havenrelief.py's compose() is a simpler version of this (for
// the command line's default pin only).

import { ref, uploadBytes, getDownloadURL, type FirebaseStorage } from 'firebase/storage'
import { pieceHeights } from './reliefLevels'

export interface ReliefSettings {
  mode: 'smooth' | 'stepped'
  levels: number        // stepped: how many flat, evenly spaced heights (2–24)
  levelRule: 'borders' | 'depth' // stepped: how pieces are ranked into levels — by the change across their own
                        // borders (lib/reliefLevels.ts), or by their median depth over the whole pin (reliefs
                        // saved before 2026-11-08, so their per-piece level moves still land where they were)
  off: number[]         // stepped: levels switched off (0 = lowest) — their pieces join the nearest level still on
  soften: number        // 0–1: how soft every step edge is
  detail: number        // 0–1: how much fine sculpted detail rides on top
  depth: number         // relief height as a fraction of the pin's width (die-struck ≈ 0.02–0.03)
  depthScale?: number   // set on save: Composed.scale — the saved height map spans more than the usual
                        // range (a piece moved past the top or bottom level), so the depth is scaled to match
  maps?: 2              // set on save (since 2026-11-14): the depth map is 16-bit (R high byte, G low) and the
                        // normal map is the sculpted shape's own (shapeNormals) with the AI's fine detail, its
                        // strength baked in. Unset (older saves) = an 8-bit depth map and the AI's normal map as is.
  wall: number          // 0–1: how steep a slope must be to be drawn as plain gold wall
  normalStrength: number // how strongly the normal map's fine detail tilts the light (1 = as analyzed; 0–4)
  artHoles: boolean     // "Use transparency channel": the art's transparency inside the pin is cut out as holes
                        // (off: only the outside is cut out — the analysis fills the rest in)
  holeSmooth: number    // 0–1: how much the art's own holes (transparent areas inside the pin) are rounded off (default = HOLE_SMOOTH in pinRelief.ts)
  // Per piece (id → value). pieces: stepped = whole levels up/down, smooth = tenths of the full
  // height. soft: 0–1, how much that piece's edges are smoothed into their surroundings. flat:
  // 0–1, how far the piece is pressed to one even height (its average) — 1 = perfectly flat.
  pieces: Record<string, number>
  soft: Record<string, number>
  flat: Record<string, number>
  flatDefault: number   // 0–1: Flatten for every piece that doesn't set its own
  // The Material tab: each piece's finish (a FINISHES id; unset = Auto) and that finish's settings
  // (piece id → param key → 0–1; unset = the param's default)
  materials: Record<string, number>
  finishOpts: Record<string, Record<string, number>>
  // Details layered over a piece's finish (DETAILS: foil, colour shift, lenticular), each with its own
  // settings (piece id → detail → param key → value; a detail present = on). A piece's Feather
  // (finishOpts.feather) fades its details out at the edge too.
  details: Record<string, LayerDetails>
  // The Material tab's layers: named groups of pieces that share one look (finish, its settings,
  // details). The per-piece materials / finishOpts / details / finishOff above are made from these
  // (withFinishLayers) — the layers are what's edited, the per-piece maps what's drawn and saved.
  finishLayers: FinishLayer[]
  // Global: the metal of the pin's sides, back and gold walls (hex colour, roughness 0–1)
  metalColor: string
  metalRough: number
  // Global: the body's thickness behind the face (fraction of the pin's width) — only the back
  // moves; nothing to do with the relief's own depth. Unset in older saves = DEFAULT_BACKING.
  backing: number
  finishOff: number[]               // layers whose finish is hidden (the eye) — left out when saving too
  names: Record<string, string>     // layer names given in the Studio (unset = "Object 12" / "Area 180")
  // The Lenticular finish's picture sets; each Lenticular layer picks one (finishOpts[id].set)
  lenticularSets: LenticularSet[]
}

export type DetailKind = 'lenticular' | 'fresnel' | 'foil'
export interface FinishLayer {
  id: string
  name: string
  material: number                 // a BASE_FINISH_IDS finish (0 = Auto)
  opts: Record<string, number>     // its settings, plus feather
  details: LayerDetails
  pieces: number[]                 // a piece is in one layer at most
  hidden?: boolean                 // the eye: drawn as Auto while hidden (and left out when saving)
}
/** The pin's metal as made before it could be changed (pinRelief.ts draws it from these). */
export const DEFAULT_METAL = { color: '#d2a44a', rough: 0.3 }
/** The body's thickness every pin had before it could be changed (BACKING in pinRelief.ts). */
export const DEFAULT_BACKING = 0.059
export type LayerDetails = Partial<Record<DetailKind, Record<string, number>>>

export interface LenticularSet {
  name: string
  frames: string[]   // Storage URLs, left to right
  useArt: boolean    // the pin art is picture 1, before frames
}
export const LENTICULAR_MAX_SETS = 8
export const LENTICULAR_MAX_PER_SET = 8
export const LENTICULAR_MAX_TOTAL = 16 // every picture shares one texture; 16 fits on phones too

/** Each set's pictures in order: the pin art first (when the set uses it), then its uploads. */
export const lenticularPictures = (s: ReliefSettings, artUrl: string | undefined): string[][] =>
  s.lenticularSets.map((set) => [...(set.useArt && artUrl ? [artUrl] : []), ...set.frames])

// The finishes a piece can have, by id (the ids are what the finish map's red channel stores —
// never renumber; components/badges/pinRelief.ts's shader reads them). A finish's params (0–1) ride
// in the finish map's green and blue channels, in this order.
// steps: a choice of that many (e.g. 16 seeds) rather than a 0–100% amount; options: a named choice
// (a dropdown), stored as its index
export interface FinishParam { key: string; label: string; def: number; hint?: string; steps?: number; options?: string[] }
export const FOIL_PATTERNS = ['Swirl', 'Perlin', 'Turbulence', 'Cracked Ice', 'Gem Facets', 'Sunburst']
/** The finishes offered for a piece (5, 7 and 8 live on only in old finish maps: they're DETAILS now). */
export const BASE_FINISH_IDS = [0, 1, 2, 4, 3, 6]

// Details: effects layered over a piece's finish, any number at once — drawn in this order (the
// pictures first, then their colours shifted, then the foil's ridges over everything)
export const DETAILS: { kind: DetailKind; name: string; short: string; hint: string; params: FinishParam[] }[] = [
  { kind: 'lenticular', name: 'Lenticular', short: 'Lenticular', hint: 'Fades through your pictures as the pin turns left and right', params: [
    { key: 'turn', label: 'Turn range', def: 0.5, hint: 'A small turn ← → a big turn to fade through every picture' },
  ] },
  { kind: 'fresnel', name: 'Color Shift', short: 'Shift', hint: 'Straight on, the colours as they are — tilt the pin and they turn round the colour wheel', params: [
    { key: 'strength', label: 'Colour shift', def: 0.7, hint: 'How far the colours turn when tilted' },
  ] },
  { kind: 'foil', name: 'Pattern Foil', short: 'Foil', hint: 'Microscopic ridges that each catch the light as the pin turns, like a foil card', params: [
    { key: 'shine', label: 'Shine', def: 0.6, hint: 'How strongly the ridges catch the light' },
    { key: 'pattern', label: 'Pattern', def: 0, options: FOIL_PATTERNS, hint: 'The shape the ridges follow' },
    { key: 'noise', label: 'Noise', def: 0.5, hint: 'Straight lines all one way ← → the pattern at full strength' },
    { key: 'seed', label: 'Seed', def: 0, steps: 16, hint: 'A different random layout of the same pattern' },
  ] },
]
export const DETAIL_MAX_SLOTS = 15 // distinct detail combinations per badge (the detail map's 4-bit slot)
export const FINISHES: { id: number; name: string; hint: string; params: FinishParam[]; soon?: boolean }[] = [
  { id: 0, name: 'Auto', hint: 'The art as painted, with a glossy shine — no metal', params: [] },
  { id: 1, name: 'Regular', hint: 'Enamel', params: [{ key: 'rough', label: 'Roughness', def: 0.4, hint: 'Glossy ← → satin' }] },
  { id: 2, name: 'Gold', hint: 'Polished metal, tinted by the art', params: [{ key: 'rough', label: 'Roughness', def: 0.25, hint: 'Mirror ← → brushed' }] },
  { id: 3, name: 'Gemstone', hint: 'Coloured glass over the gold — glossy, glowing from within', params: [
    { key: 'glow', label: 'Inner glow', def: 0.4 },
    { key: 'clear', label: 'Transparency', def: 0.6, hint: 'Solid ← → clear glass showing the gold beneath' },
  ] },
  { id: 4, name: 'Holographic', hint: 'Rainbow foil whose bands sweep across as the pin tilts, like a holo sticker', params: [
    { key: 'rough', label: 'Roughness', def: 0.3, hint: 'Smooth, wide bands ← → bands broken up by the sculpted detail' },
    { key: 'strength', label: 'Rainbow', def: 0.6, hint: 'How strongly the rainbow tints the art' },
  ] },
  { id: 5, name: 'Color Fresnel', hint: 'The art as it is straight on; tilt or turn the pin and its colours shift', params: [{ key: 'strength', label: 'Colour shift', def: 0.7, hint: 'How far the colours turn when tilted' }] },
  { id: 6, name: 'Hole', hint: 'Cut right through the pin — relief, body and back', params: [{ key: 'smooth', label: 'Smooth edge', def: 0.4, hint: 'Rounds off the hole’s ragged bits' }] },
  { id: 7, name: 'Lenticular', hint: 'Fades seamlessly through your pictures as the pin turns left and right', params: [
    { key: 'turn', label: 'Turn range', def: 0.5, hint: 'A small turn ← → a big turn to fade through every picture' },
  ] },
  { id: 8, name: 'Pattern Foil', hint: 'Card foil: microscopic ridges that each catch the light as the pin turns', params: [
    { key: 'shine', label: 'Shine', def: 0.6, hint: 'How deep the ridges are — how strongly they catch the light' },
    { key: 'pattern', label: 'Pattern', def: 0, options: FOIL_PATTERNS, hint: 'Which noise steers the ridges' },
    { key: 'noise', label: 'Noise', def: 0.5, hint: 'Straight lines all one way ← → the pattern at full strength' },
    { key: 'seed', label: 'Seed', def: 0, steps: 16, hint: 'A different random layout of the same pattern' },
  ] },
]
export const FINISH_HOLE = 6

export const DEFAULT_RELIEF: ReliefSettings = {
  mode: 'smooth', levels: 16, levelRule: 'borders', off: [], soften: 0.15, detail: 1, depth: 0.04, wall: 0, normalStrength: 1, artHoles: true, holeSmooth: 0.3, pieces: {}, soft: {}, flat: {}, flatDefault: 1, materials: {}, finishOpts: {}, details: {}, finishLayers: [], metalColor: DEFAULT_METAL.color, metalRough: DEFAULT_METAL.rough, backing: DEFAULT_BACKING, finishOff: [], names: {}, lenticularSets: [{ name: 'Set 1', frames: [], useArt: true }],
}

/** Saved settings from an older Studio filled out with today's defaults (one picture list became
 *  "Set 1" when lenticulars got sets). */
export const reliefSettings = (s?: Partial<ReliefSettings> & { lenticularFrames?: string[]; lenticularArt?: boolean }): ReliefSettings => {
  const { lenticularFrames, lenticularArt, ...rest } = s ?? {}
  const out = { ...DEFAULT_RELIEF, ...rest }
  // a relief saved before "Flatten all pieces" existed wasn't flattened — keep it that way
  if (s && rest.flatDefault === undefined) out.flatDefault = 0
  // nor did one from before "Use transparency channel" get holes from its art
  if (s && rest.artHoles === undefined) out.artHoles = false
  // nor were its levels ranked by borders: keep the old rule, so its per-piece level moves still fit
  if (s && rest.levelRule === undefined) out.levelRule = 'depth'
  // new reliefs start Smooth (since 2026-11-14); a saved one without a mode was made Stepped
  if (s && rest.mode === undefined) out.mode = 'stepped'
  // and with 8 levels (the default before 16, 2026-11-14)
  if (s && rest.levels === undefined) out.levels = 8
  if (!rest.lenticularSets?.length && (lenticularFrames?.length || lenticularArt === false)) {
    out.lenticularSets = [{ name: 'Set 1', frames: lenticularFrames ?? [], useArt: lenticularArt ?? true }]
  }
  // Color Fresnel, Lenticular and Pattern Foil were finishes of their own before details: they
  // become details over Auto (which the shader draws exactly as those finishes looked)
  if (Object.values(out.materials).some((f) => LEGACY_DETAIL[f])) {
    const materials = { ...out.materials }, details = { ...out.details }
    for (const [id, f] of Object.entries(out.materials)) {
      const kind = LEGACY_DETAIL[f]
      if (!kind) continue
      const o = out.finishOpts[id] ?? {}
      const params: Record<string, number> = {}
      for (const p of DETAILS.find((d) => d.kind === kind)!.params) params[p.key] = o[p.key] ?? p.def
      if (kind === 'lenticular') params.set = o.set ?? 0
      details[id] = { ...details[id], [kind]: params }
      delete materials[id]
    }
    out.materials = materials
    out.details = details
  }
  // Before layers, each piece had its own look: pieces that look exactly alike become one layer
  if (!rest.finishLayers) out.finishLayers = layersFromPieces(out)
  return out
}

function layersFromPieces(s: ReliefSettings): FinishLayer[] {
  const byLook = new Map<string, FinishLayer>()
  const ids = new Set([...Object.keys(s.materials), ...Object.keys(s.details)])
  for (const id of Array.from(ids).sort((a, b) => Number(a) - Number(b))) {
    const material = s.materials[id] ?? 0, opts = s.finishOpts[id] ?? {}, details = s.details[id] ?? {}
    if (!material && !Object.keys(details).length) continue
    const hidden = s.finishOff.includes(Number(id))
    const key = JSON.stringify([material, opts, details, hidden])
    const layer = byLook.get(key)
    if (layer) { layer.pieces.push(Number(id)); continue }
    byLook.set(key, { id: `l${byLook.size + 1}`, name: '', material, opts: { ...opts }, details: JSON.parse(JSON.stringify(details)), pieces: [Number(id)], ...(hidden && { hidden }) })
  }
  // named after their look ("Holographic + Foil"), numbered when two share a name
  const seen: Record<string, number> = {}
  return Array.from(byLook.values()).map((l) => {
    const base = layerLook(l)
    seen[base] = (seen[base] ?? 0) + 1
    return { ...l, name: seen[base] > 1 ? `${base} ${seen[base]}` : base }
  })
}

/** A layer's look in a few words: "Holographic + Foil", "Shift", "Auto". */
export function layerLook(l: Pick<FinishLayer, 'material' | 'details'>): string {
  const parts = [...(l.material > 0 || !Object.keys(l.details).length ? [FINISHES.find((f) => f.id === l.material)?.name ?? ''] : []),
    ...DETAILS.filter((d) => l.details[d.kind]).map((d) => d.short)]
  return parts.join(' + ')
}

/** The settings with these layers, and the per-piece looks made from them. */
export function withFinishLayers(s: ReliefSettings, finishLayers: FinishLayer[]): ReliefSettings {
  const materials: ReliefSettings['materials'] = {}, finishOpts: ReliefSettings['finishOpts'] = {}, details: ReliefSettings['details'] = {}
  const finishOff: number[] = []
  for (const l of finishLayers) for (const p of l.pieces) {
    if (l.material) materials[p] = l.material
    if (Object.keys(l.opts).length) finishOpts[p] = { ...l.opts }
    if (Object.keys(l.details).length) details[p] = JSON.parse(JSON.stringify(l.details))
    if (l.hidden) finishOff.push(p)
  }
  return { ...s, finishLayers, materials, finishOpts, details, finishOff }
}
const LEGACY_DETAIL: Record<number, DetailKind> = { 5: 'fresnel', 7: 'lenticular', 8: 'foil' }

export interface KitArrays {
  size: number
  alpha: Float32Array   // 0..1 — the pin's cutout
  layers: Float32Array  // 0..1 depth inside the cutout
  detail: Float32Array  // -1..1 fine detail
  pieces: Int32Array    // piece id per pixel, 0 = outside the pin
  pieceCount: number
  objects: number       // ids 1..objects are the analysis's pieces; the rest are gaps split here (older kits only)
  heights?: Float64Array // per piece id: its height for stepping by borders (pieceHeights), worked out once at full size
  fine?: Float32Array   // the AI normal map's fine detail only (its x, y tilt minus a blurred copy; 2 per pixel) — laid over
                        // the sculpted shape's own normals (shapeNormals)
}

export interface ReliefKit {
  full: KitArrays       // 2048² — what saving bakes from
  preview: KitArrays    // 1024² — what the live preview uses
  art: Blob             // art.webp
  normal: Blob          // normal.png
  files: Record<string, Blob>  // every kit file, for saving the kit with the badge
}

export const KIT_FILES = ['art.webp', 'layers.png', 'detail.png', 'normal.png', 'pieces.png'] as const

// ── Loading a kit ───────────────────────────────────────────────────────────────────────────

async function pixels(blob: Blob, at?: number): Promise<{ data: Uint8ClampedArray; size: number }> {
  // No colour management or premultiplying: the kit's PNGs carry numbers, not colours
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const size = at ?? bmp.width
  const c = new OffscreenCanvas(size, size)
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bmp, 0, 0, size, size)
  return { data: ctx.getImageData(0, 0, size, size).data, size }
}

// The AI normal map's fine detail: its tilt (x, y) less a blurred copy of it. The broad shape it
// also describes is the original picture's, not the sculpted one — shapeNormals uses the sculpted
// shape for that and lays only this on top. 0 outside the pin.
function fineDetail(normal: Uint8ClampedArray, alpha: Float32Array, size: number): Float32Array {
  const n = size * size
  const nx = new Float32Array(n), ny = new Float32Array(n)
  for (let i = 0; i < n; i++) { nx[i] = normal[i * 4] / 127.5 - 1; ny[i] = normal[i * 4 + 1] / 127.5 - 1 }
  const r = 8 * (size / 2048)
  const lx = blur(nx, size, r), ly = blur(ny, size, r)
  const fine = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) if (alpha[i] >= 0.5) { fine[i * 2] = nx[i] - lx[i]; fine[i * 2 + 1] = ny[i] - ly[i] }
  return fine
}

/** A kit from its files (as the HavenRelief server returns them, or re-downloaded from Storage). */
export async function loadKit(files: Record<string, Blob>): Promise<ReliefKit> {
  const [art, layers, detail, pieces] = await Promise.all([files['art.webp'], files['layers.png'], files['detail.png'], files['pieces.png']].map((b) => pixels(b)))
  const size = layers.size, n = size * size
  const normal = await pixels(files['normal.png'], size)
  const full: KitArrays = { size, alpha: new Float32Array(n), layers: new Float32Array(n), detail: new Float32Array(n), pieces: new Int32Array(n), pieceCount: 0, objects: 0 }
  for (let i = 0; i < n; i++) {
    const o = i * 4
    full.alpha[i] = art.data[o + 3] / 255
    full.layers[i] = (layers.data[o] * 256 + layers.data[o + 1]) / 65535   // 16 bits in R (high) + G (low)
    full.detail[i] = ((detail.data[o] * 256 + detail.data[o + 1]) / 65535) * 2 - 1
    const p = full.alpha[i] >= 0.5 ? pieces.data[o] + pieces.data[o + 1] * 256 + pieces.data[o + 2] * 65536 : 0
    full.pieces[i] = p
    if (p > full.pieceCount) full.pieceCount = p
  }
  full.objects = full.pieceCount
  full.fine = fineDetail(normal.data, full.alpha, size)
  splitGaps(full)
  // once, at full size, and shared with the preview: the levels you tweak are the levels saved
  full.heights = pieceHeights(full)
  return { full, preview: half(full), art: files['art.webp'], normal: files['normal.png'], files }
}

// The areas no Segment Anything object covers (often the frame and the backdrop behind it joined
// together) become pieces too, so every part of the pin can be selected, moved or smoothed: split
// into connected areas of one depth band (8 bands), specks folded into a neighbour.
export function splitGaps(k: KitArrays) {
  const { size, pieces, alpha } = k
  const n = size * size
  const d4 = blur(k.layers, size, 4 * (size / 2048))
  const band = new Int8Array(n).fill(-1)
  for (let i = 0; i < n; i++) if (!pieces[i] && alpha[i] >= 0.5) band[i] = Math.min(7, (d4[i] * 8) | 0)
  // connected areas of one band (union-find, 4-connected)
  const parent = new Int32Array(n).fill(-1)
  const find = (i: number) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i] } return i }
  for (let i = 0; i < n; i++) {
    if (band[i] < 0) continue
    parent[i] = i
    const x = i % size
    if (x > 0 && band[i - 1] === band[i]) parent[find(i)] = find(i - 1)
    if (i >= size && band[i - size] === band[i]) parent[find(i)] = find(i - size)
  }
  const area = new Map<number, number>()
  for (let i = 0; i < n; i++) if (band[i] >= 0) { const r = find(i); area.set(r, (area.get(r) ?? 0) + 1) }
  const minArea = n * 0.0002
  const id = new Map<number, number>()
  let next = k.pieceCount
  for (let i = 0; i < n; i++) {
    if (band[i] < 0) continue
    const r = find(i)
    if ((area.get(r) ?? 0) < minArea) continue // a speck: filled from its neighbours below
    if (!id.has(r)) id.set(r, ++next)
    pieces[i] = id.get(r)!
  }
  // specks take a neighbouring piece's id
  for (let pass = 0, left = true; left && pass < 200; pass++) {
    left = false
    for (let i = 0; i < n; i++) {
      if (pieces[i] || alpha[i] < 0.5) continue
      const x = i % size
      const nb = (x > 0 && pieces[i - 1]) || (x < size - 1 && pieces[i + 1]) || (i >= size && pieces[i - size]) || (i < n - size && pieces[i + size])
      if (nb) pieces[i] = nb
      else left = true
    }
  }
  k.pieceCount = next
}

function half(k: KitArrays): KitArrays {
  const s = k.size >> 1, n = s * s
  const out: KitArrays = { size: s, alpha: new Float32Array(n), layers: new Float32Array(n), detail: new Float32Array(n), pieces: new Int32Array(n), pieceCount: k.pieceCount, objects: k.objects, heights: k.heights }
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const a = 2 * y * k.size + 2 * x, b = a + k.size, i = y * s + x
    out.alpha[i] = (k.alpha[a] + k.alpha[a + 1] + k.alpha[b] + k.alpha[b + 1]) / 4
    out.layers[i] = (k.layers[a] + k.layers[a + 1] + k.layers[b] + k.layers[b + 1]) / 4
    out.detail[i] = (k.detail[a] + k.detail[a + 1] + k.detail[b] + k.detail[b + 1]) / 4
    out.pieces[i] = out.alpha[i] >= 0.5 ? (k.pieces[a] || k.pieces[a + 1] || k.pieces[b] || k.pieces[b + 1]) : 0
  }
  if (k.fine) {
    const f = k.fine, fine = new Float32Array(n * 2)
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const a = 2 * y * k.size + 2 * x, b = a + k.size, i = y * s + x
      for (let c = 0; c < 2; c++) fine[i * 2 + c] = (f[a * 2 + c] + f[(a + 1) * 2 + c] + f[b * 2 + c] + f[(b + 1) * 2 + c]) / 4
    }
    out.fine = fine
  }
  return out
}

// Kits already opened this session (by their art.webp URL), so the Studio opens instantly
const kitCache = new Map<string, Promise<ReliefKit>>()

/** A saved kit (file name → URL); `fetchUrl` maps a Storage URL to one the browser may read. */
export function openKit(urls: Record<string, string>, fetchUrl: (u: string) => string): Promise<ReliefKit> {
  const key = urls['art.webp']
  let hit = kitCache.get(key)
  if (!hit) {
    hit = Promise.all(KIT_FILES.map(async (name) => {
      if (!urls[name]) throw new Error(`the saved kit is missing ${name}`)
      const r = await fetch(fetchUrl(urls[name]))
      if (!r.ok) throw new Error(`couldn't download ${name}`)
      return [name, await r.blob()] as const
    })).then((pairs) => loadKit(Object.fromEntries(pairs)))
    hit.catch(() => kitCache.delete(key))
    kitCache.set(key, hit)
  }
  return hit
}

/** Uploads a kit's files to Storage under {folder}/kit-{time}/ — badges/{badgeId} for staff
 *  badges, creators/{uid}/badges/{badgeId} for a creator's (docs/creators.md); returns name → URL. */
export async function saveKit(storage: FirebaseStorage, folder: string, kit: ReliefKit): Promise<Record<string, string>> {
  const stamp = Date.now()
  const urls = await Promise.all(KIT_FILES.map(async (name) => {
    const r = ref(storage, `${folder}/kit-${stamp}/${name}`)
    await uploadBytes(r, kit.files[name], { contentType: kit.files[name].type || 'image/png' })
    return getDownloadURL(r)
  }))
  const out = Object.fromEntries(KIT_FILES.map((name, i) => [name, urls[i]]))
  kitCache.set(out['art.webp'], Promise.resolve(kit))
  return out
}

// ── Settings → height ───────────────────────────────────────────────────────────────────────

export interface Composed {
  h: Float32Array          // the pin's height, 0..1 (0 outside the cutout)
  level: Int32Array        // stepped: each piece's final level (0 = lowest), -1 for none
  levelCount: number       // stepped: how many levels are on
  live: number[]           // stepped: the original levels still on, lowest first (final level i = live[i])
  rank: Int32Array         // stepped: each piece's level before any are switched off or moved
  natural: Int32Array      // stepped: each piece's level among the levels still on, before it's moved
  rankArea: Float64Array   // stepped: how much of the pin each original level covers (0..1)
  scale: number            // what the depth is multiplied by (ReliefSettings.depthScale): over 1 when a piece is moved past the top or bottom level
}

/** The pin for these settings. */
export function compose(k: KitArrays, s: ReliefSettings): Composed {
  const r = composeRaw(k, s)
  const { alpha } = k, h = r.h
  // 0..1 over the pin
  const { lo, hi } = r
  let scale = 1
  // A stepped piece moved past the highest level (or below the lowest) stretches the pin's height
  // range. The map is still 0..1, so the depth is scaled by how much taller the range now is than
  // the same pin with every piece kept within the levels — every other piece stays as tall as it
  // was. Within the levels (every relief saved before this) nothing changes: scale 1.
  if (r.outside) {
    const top = r.levelCount - 1
    const pieces: Record<string, number> = {}
    r.natural.forEach((nat, p) => { if (nat >= 0) pieces[p] = Math.min(top, Math.max(0, r.level[p])) - nat })
    const ref = composeRaw(k, { ...s, pieces })
    scale = Math.max(1, (hi - lo) / Math.max(ref.hi - ref.lo, 1e-6))
  }
  const span = Math.max(hi - lo, 1e-6)
  for (let i = 0; i < h.length; i++) h[i] = alpha[i] >= 0.5 ? clamp((h[i] - lo) / span, 0, 1) : 0
  return { h, level: r.level, levelCount: r.levelCount, live: r.live, rank: r.rank, natural: r.natural, rankArea: r.rankArea, scale }
}

// compose() before the height is scaled to 0..1: the height, its lowest and highest point on the
// pin, and whether any stepped piece was moved outside the levels
function composeRaw(k: KitArrays, s: ReliefSettings) {
  const { size, alpha, layers, detail, pieces } = k
  const n = size * size, sc = size / 2048
  const P = k.pieceCount + 1
  const level = new Int32Array(P).fill(-1), rank = new Int32Array(P).fill(-1), natural = new Int32Array(P).fill(-1)
  let rankArea = new Float64Array(0), levelCount = 0, liveLevels: number[] = [], outside = false
  let h: Float32Array = new Float32Array(n)
  if (s.mode === 'stepped' && s.levels >= 2) {
    const L = Math.round(s.levels)
    const stats = pieceStats(k)
    const area = stats.area
    // each piece's height: from its borders (lib/reliefLevels.ts), or for older reliefs its median depth
    const med = s.levelRule === 'depth' || !k.heights ? stats.med : k.heights
    // levels: area-weighted 1-D k-means over the pieces' heights
    const ids = Array.from({ length: P }, (_, p) => p).filter((p) => p > 0 && area[p] > 0)
    const sorted = ids.map((p) => med[p]).sort((a, b) => a - b)
    let c = Array.from({ length: L }, (_, j) => sorted[Math.min(sorted.length - 1, Math.floor(((j + 0.5) / L) * sorted.length))] ?? j / (L - 1))
    const nearest = (v: number) => { let best = 0; for (let j = 1; j < L; j++) if (Math.abs(v - c[j]) < Math.abs(v - c[best])) best = j; return best }
    for (let it = 0; it < 50; it++) {
      const sum = new Float64Array(L), w = new Float64Array(L)
      for (const p of ids) { const j = nearest(med[p]); sum[j] += med[p] * area[p]; w[j] += area[p] }
      c = c.map((v, j) => (w[j] ? sum[j] / w[j] : v))
    }
    const order = new Int32Array(L)
    c.map((v, j) => [v, j] as const).sort((a, b) => a[0] - b[0]).forEach(([, j], r) => { order[j] = r })
    // levels switched off fold into the nearest level still on (the lower one on a tie); the ones
    // left are re-spaced evenly
    const on = Array.from({ length: L }, (_, r) => r).filter((r) => !s.off.includes(r))
    const live = on.length ? on : [0]
    const toLive = (r: number) => live.reduce((best, e, i) => (Math.abs(e - r) < Math.abs(live[best] - r) ? i : best), 0)
    levelCount = live.length
    liveLevels = live
    rankArea = new Float64Array(L)
    let total = 0
    for (const p of ids) {
      rank[p] = order[nearest(med[p])]
      natural[p] = toLive(rank[p])
      // a piece can be raised above the highest level or sunk below the lowest, up to LEVEL_REACH
      level[p] = clamp(natural[p] + Math.round(s.pieces[p] ?? 0), -LEVEL_REACH, levelCount - 1 + LEVEL_REACH)
      rankArea[rank[p]] += area[p]
      total += area[p]
    }
    for (let r = 0; r < L; r++) rankArea[r] /= total || 1
    const span = Math.max(1, levelCount - 1)
    // (natural, not level: a level can be below 0 now — a piece sunk under the lowest)
    for (let i = 0; i < n; i++) if (pieces[i] && natural[pieces[i]] >= 0) h[i] = level[pieces[i]] / span
    for (const p of ids) if (level[p] < 0 || level[p] > levelCount - 1) outside = true
    const sd = s.detail * 0.3
    for (let i = 0; i < n; i++) h[i] = (1 - sd) * h[i] + sd * detail[i]
  } else {
    for (let i = 0; i < n; i++) h[i] = 0.62 * layers[i] + (s.pieces[pieces[i]] ?? 0) * 0.1 + s.detail * 0.6 * detail[i]
  }
  // Flatten first, then smooth the steps between pieces: smoothing before flattening let a flat
  // piece wipe its own smoothed edge out (and with every piece flat, every edge). The steps are
  // each piece's average height (a piecewise-flat field); only that is softened (Soften steps,
  // then each piece's Smooth edges) — the detail within pieces rides on top untouched.
  h = flattenPieces(h, k, s)
  const P1 = k.pieceCount + 1
  const sum = new Float64Array(P1), cnt = new Float64Array(P1)
  for (let i = 0; i < n; i++) { sum[pieces[i]] += h[i]; cnt[pieces[i]]++ }
  let steps: Float32Array = new Float32Array(n)
  for (let i = 0; i < n; i++) steps[i] = cnt[pieces[i]] ? sum[pieces[i]] / cnt[pieces[i]] : 0
  const within = new Float32Array(n)
  for (let i = 0; i < n; i++) within[i] = h[i] - steps[i]
  steps = blur(steps, size, Math.max(0.5, s.soften * 16 * sc))
  steps = softenPieces(steps, k, s)
  for (let i = 0; i < n; i++) h[i] = steps[i] + within[i]
  let lo = Infinity, hi = -Infinity
  for (let i = 0; i < n; i++) if (alpha[i] >= 0.5) { if (h[i] < lo) lo = h[i]; if (h[i] > hi) hi = h[i] }
  return { h, lo, hi, outside, level, levelCount, live: liveLevels, rank, natural, rankArea }
}

/** How many levels past the highest (and below the lowest) a stepped piece can be moved. */
export const LEVEL_REACH = 4

// A piece's "Smooth edges": its edges eased into whatever is around them — the height blurred
// (wider for more smoothing) and blended in over the piece and a band around it
function softenPieces(h: Float32Array, k: KitArrays, s: ReliefSettings): Float32Array {
  const { size, pieces } = k
  const n = size * size, sc = size / 2048
  for (const [id, amt] of Object.entries(s.soft)) {
    if (!(amt > 0)) continue
    const p = Number(id)
    const r = Math.max(1, amt * 80 * sc)
    const ind = new Float32Array(n)
    for (let i = 0; i < n; i++) if (pieces[i] === p) ind[i] = 1
    const w = blur(ind, size, r)
    const hb = blur(h, size, r)
    // full strength all along the piece's edge (a thin part's blurred mask is weak — smoothing only
    // half-applied there), fading out well outside it
    for (let i = 0; i < n; i++) if (w[i] > 0) { const t = Math.min(1, w[i] * 8); h[i] = h[i] * (1 - t) + hb[i] * t }
  }
  return h
}

// A piece's "Flatten": pressed toward one even height — the average of its own pixels
function flattenPieces(h: Float32Array, k: KitArrays, s: ReliefSettings): Float32Array {
  const flat = new Float32Array(k.pieceCount + 1)
  let any = false
  for (let p = 1; p <= k.pieceCount; p++) {
    const amt = Math.min(1, s.flat[p] ?? s.flatDefault)
    if (amt > 0) { flat[p] = amt; any = true }
  }
  if (!any) return h
  const sum = new Float64Array(k.pieceCount + 1), cnt = new Float64Array(k.pieceCount + 1)
  for (let i = 0; i < h.length; i++) { const p = k.pieces[i]; if (flat[p]) { sum[p] += h[i]; cnt[p]++ } }
  for (let i = 0; i < h.length; i++) {
    const p = k.pieces[i], f = flat[p]
    if (f && cnt[p]) h[i] = h[i] * (1 - f) + (sum[p] / cnt[p]) * f
  }
  return h
}

// What depends only on the kit, worked out once per kit: each piece's median depth (from a 256-bin
// histogram) and area
const statsCache = new WeakMap<KitArrays, { med: Float64Array; area: Float64Array }>()
function pieceStats(k: KitArrays) {
  const hit = statsCache.get(k)
  if (hit) return hit
  const { size, layers, pieces } = k
  const n = size * size
  const d = blur(layers, size, 2 * (size / 2048))
  const P = k.pieceCount + 1
  const hist = new Uint32Array(P * 256), area = new Float64Array(P)
  for (let i = 0; i < n; i++) {
    const p = pieces[i]
    if (!p) continue
    hist[p * 256 + Math.min(255, (d[i] * 256) | 0)]++
    area[p]++
  }
  const med = new Float64Array(P)
  for (let p = 1; p < P; p++) {
    if (!area[p]) continue
    let acc = 0, b = 0
    for (; b < 256; b++) { acc += hist[p * 256 + b]; if (acc >= area[p] / 2) break }
    med[p] = (b + 0.5) / 256
  }
  const stats = { med, area }
  statsCache.set(k, stats)
  return stats
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

/** Separable box blur applied twice (≈ gaussian), any radius ≥ 0.5 px. */
function blur(src: Float32Array, size: number, radius: number): Float32Array {
  const r = Math.max(1, Math.round(radius))
  let a = src
  for (let pass = 0; pass < 2; pass++) {
    const b = new Float32Array(size * size)
    for (let y = 0; y < size; y++) {
      const row = y * size
      let acc = 0
      for (let x = -r; x <= r; x++) acc += a[row + clamp(x, 0, size - 1)]
      for (let x = 0; x < size; x++) {
        b[row + x] = acc / (2 * r + 1)
        acc += a[row + Math.min(size - 1, x + r + 1)] - a[row + Math.max(0, x - r)]
      }
    }
    const c = new Float32Array(size * size)
    for (let x = 0; x < size; x++) {
      let acc = 0
      for (let y = -r; y <= r; y++) acc += b[clamp(y, 0, size - 1) * size + x]
      for (let y = 0; y < size; y++) {
        c[y * size + x] = acc / (2 * r + 1)
        acc += b[Math.min(size - 1, y + r + 1) * size + x] - b[Math.max(0, y - r) * size + x]
      }
    }
    a = c
  }
  return a
}

// ── Finishes ────────────────────────────────────────────────────────────────────────────────

export interface Finishes {
  // RGBA per pixel: R = finish id (0–15) + 16 × coverage (0–15: how much of the finish shows —
  // under 15 where a layer's edge is feathered), G/B = its first/second param (0–255). Coverage rides in R
  // rather than alpha because a PNG's alpha gets premultiplied, which would scramble the ids.
  map: Uint8Array
  holes: Uint8Array | null  // 1 = cut out (holes already smoothed), or null for none
}

/** Each pixel's finish and settings from the pieces' materials, or null when every piece is Auto.
 *  Holes are smoothed here (each by its own "Smooth edge"), so the cut, the body's opening and the
 *  saved map all follow the same rounded shape rather than the piece's ragged edge. */
export function finishMap(k: KitArrays, materials: Record<string, number>, opts: Record<string, Record<string, number>> = {}): Finishes | null {
  const P = k.pieceCount + 1
  const fin = new Uint8Array(P), g = new Uint8Array(P), b = new Uint8Array(P)
  const feather = new Float32Array(P)
  const holeIds: number[] = []
  for (const [id, f] of Object.entries(materials)) {
    const p = Number(id)
    if (!(f > 0) || p > k.pieceCount) continue
    const def = FINISHES.find((x) => x.id === f)
    if (!def || def.soon) continue
    fin[p] = f
    const v = (i: number) => (def.params[i] ? Math.round(255 * (opts[id]?.[def.params[i].key] ?? def.params[i].def)) : 0)
    g[p] = v(0)
    b[p] = f === 7 ? Math.min(LENTICULAR_MAX_SETS - 1, Math.max(0, Math.round(opts[id]?.set ?? 0)))
      : f === 8 ? Math.round(15 * (opts[id]?.noise ?? 0.5)) + 16 * Math.min(15, Math.round(opts[id]?.pattern ?? 0)) // low 4 bits noise, high 4 pattern
      : v(1)
    // the foil's shine (16 steps) and seed (16) share the green channel
    if (f === 8) g[p] = Math.round(15 * (opts[id]?.shine ?? 0.6)) + 16 * Math.round(15 * (opts[id]?.seed ?? 0))
    feather[p] = opts[id]?.feather ?? 0
    if (f === FINISH_HOLE) holeIds.push(p)
  }
  if (!fin.some((f) => f)) return null
  const n = k.size * k.size, sc = k.size / 2048
  let holes: Uint8Array | null = null
  if (holeIds.length) {
    holes = new Uint8Array(n)
    for (const p of holeIds) {
      const ind = new Float32Array(n)
      for (let i = 0; i < n; i++) if (k.pieces[i] === p) ind[i] = 1
      const soft = blur(ind, k.size, Math.max(1, (g[p] / 255) * 40 * sc))
      for (let i = 0; i < n; i++) if (soft[i] >= 0.5 && k.alpha[i] >= 0.5) holes[i] = 1
    }
  }
  // Each pixel takes the finish of the layer that covers it most: a layer's own pixels fully,
  // unless its edges are feathered — then it fades from full inside to nothing outside across its
  // edge (a blurred mask, like feathering a selection), spilling a little onto unfinished neighbours
  const map = new Uint8Array(n * 4)
  const cover = new Float32Array(n)
  const put = (i: number, p: number, c: number) => {
    if (c <= cover[i]) return
    const o = i * 4
    cover[i] = c
    map[o] = fin[p] + 16 * Math.round(c * 15); map[o + 1] = g[p]; map[o + 2] = b[p]
  }
  for (let i = 0; i < n; i++) {
    const p = k.pieces[i]
    if (holes?.[i]) { map[i * 4] = FINISH_HOLE + 16 * 15; cover[i] = 2; continue }
    if (fin[p] && fin[p] !== FINISH_HOLE && !(feather[p] > 0)) put(i, p, 1)
  }
  for (let p = 1; p < P; p++) {
    if (!fin[p] || fin[p] === FINISH_HOLE || !(feather[p] > 0)) continue
    const ind = new Float32Array(n)
    for (let i = 0; i < n; i++) if (k.pieces[i] === p) ind[i] = 1
    const w = blur(ind, k.size, Math.max(1, feather[p] * 28 * sc))
    for (let i = 0; i < n; i++) if (w[i] > 0.02 && k.alpha[i] >= 0.5) put(i, p, Math.min(1, w[i]))
  }
  closeSlivers(k, map, cover)
  return { map, holes }
}

// Where two Segment Anything objects meet there's often a strip a pixel or two wide that belongs
// to a third object underneath (the frame, the figure) — left unfinished, it drew the original art
// as a thin line along the seams. Each finish (same finish and settings) has its narrow gaps closed
// (dilate then erode, ~2px): enclosed slivers take that finish, outer edges don't move.
function closeSlivers(k: KitArrays, map: Uint8Array, cover: Float32Array) {
  const n = k.size * k.size, r = Math.max(1, Math.round(2 * k.size / 2048))
  const keys = new Set<number>()
  for (let i = 0; i < n; i++) if (cover[i] === 1 && map[i * 4] % 16) keys.add(map[i * 4] * 65536 + map[i * 4 + 1] * 256 + map[i * 4 + 2])
  for (const key of Array.from(keys)) {
    const m = new Float32Array(n)
    for (let i = 0; i < n; i++) if (cover[i] === 1 && map[i * 4] * 65536 + map[i * 4 + 1] * 256 + map[i * 4 + 2] === key) m[i] = 1
    const grown = blur(m, k.size, r)
    for (let i = 0; i < n; i++) grown[i] = grown[i] > 0.001 ? 1 : 0
    const closed = blur(grown, k.size, r)
    for (let i = 0; i < n; i++) {
      if (closed[i] < 0.999 || m[i] || cover[i] >= 1 || k.alpha[i] < 0.5) continue
      map[i * 4] = key >> 16; map[i * 4 + 1] = (key >> 8) & 255; map[i * 4 + 2] = key & 255
      cover[i] = 1
    }
  }
}

/** The badge's distinct detail combinations — each a slot of 8 numbers for the shader (lenticular
 *  turn or −1, its picture set, colour shift or −1, foil shine or −1; foil noise, pattern, seed, 0)
 *  — and which slot (1-based) each piece uses. Worked out from the settings alone, the same way
 *  in the Studio and the collector's viewer, so the saved detail map's slot numbers always match. */
export function detailSlots(s: ReliefSettings): { slots: number[][]; byPiece: Record<string, number> } {
  const slots: number[][] = [], keys: string[] = [], byPiece: Record<string, number> = {}
  const q = (v: number) => Math.round(v * 15) / 15 // the foil's settings go in 16 steps, as they always did
  for (const id of Object.keys(s.details).sort((a, b) => Number(a) - Number(b))) {
    const d = s.details[id]
    if (s.finishOff.includes(Number(id)) || s.materials[id] === FINISH_HOLE || !d || !(d.lenticular || d.fresnel || d.foil)) continue
    const val = (kind: DetailKind, key: string) => d[kind]?.[key] ?? DETAILS.find((x) => x.kind === kind)!.params.find((p) => p.key === key)!.def
    const slot = [
      d.lenticular ? val('lenticular', 'turn') : -1, d.lenticular ? Math.min(LENTICULAR_MAX_SETS - 1, Math.max(0, Math.round(d.lenticular.set ?? 0))) : 0,
      d.fresnel ? Math.round(val('fresnel', 'strength') * 255) / 255 : -1, d.foil ? q(val('foil', 'shine')) : -1,
      d.foil ? q(val('foil', 'noise')) : 0, d.foil ? Math.min(15, Math.round(val('foil', 'pattern'))) : 0, d.foil ? Math.round(val('foil', 'seed') * 15) : 0, 0,
    ]
    const key = slot.join(',')
    let n = keys.indexOf(key)
    if (n < 0) {
      if (slots.length >= DETAIL_MAX_SLOTS) continue
      keys.push(key); slots.push(slot); n = slots.length - 1
    }
    byPiece[id] = n + 1
  }
  return { slots, byPiece }
}

/** Each pixel's details as a map like the finish map: R = slot (detailSlots) + 16 × coverage, G/B
 *  unused — or null when no piece has any. Feathered and sliver-closed just as finishes are. */
export function detailMap(k: KitArrays, s: ReliefSettings): { map: Uint8Array; slots: number[][] } | null {
  const { slots, byPiece } = detailSlots(s)
  if (!slots.length) return null
  const P = k.pieceCount + 1
  const code = new Uint8Array(P), feather = new Float32Array(P)
  for (const [id, n] of Object.entries(byPiece)) {
    const p = Number(id)
    if (p > k.pieceCount) continue
    code[p] = n
    feather[p] = s.finishOpts[id]?.feather ?? 0
  }
  const n = k.size * k.size, sc = k.size / 2048
  const map = new Uint8Array(n * 4)
  const cover = new Float32Array(n)
  const put = (i: number, p: number, c: number) => {
    if (c <= cover[i]) return
    cover[i] = c
    map[i * 4] = code[p] + 16 * Math.round(c * 15)
  }
  for (let i = 0; i < n; i++) { const p = k.pieces[i]; if (code[p] && !(feather[p] > 0)) put(i, p, 1) }
  for (let p = 1; p < P; p++) {
    if (!code[p] || !(feather[p] > 0)) continue
    const ind = new Float32Array(n)
    for (let i = 0; i < n; i++) if (k.pieces[i] === p) ind[i] = 1
    const w = blur(ind, k.size, Math.max(1, feather[p] * 28 * sc))
    for (let i = 0; i < n; i++) if (w[i] > 0.02 && k.alpha[i] >= 0.5) put(i, p, Math.min(1, w[i]))
  }
  closeSlivers(k, map, cover)
  return { map, slots }
}

/** A finish map as the PNG the badge's finishMapUrl holds (R = finish id, G/B = its settings). */
export async function finishPng(f: Uint8Array, size: number): Promise<Blob> {
  const c = new OffscreenCanvas(size, size)
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(size, size)
  for (let i = 0; i < size * size; i++) {
    img.data[i * 4] = f[i * 4]; img.data[i * 4 + 1] = f[i * 4 + 1]; img.data[i * 4 + 2] = f[i * 4 + 2]; img.data[i * 4 + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return c.convertToBlob({ type: 'image/png' })
}

// ── Saving ──────────────────────────────────────────────────────────────────────────────────

/** A height map as the PNG the badge's "Depth map" holds: 16 bits, R the high byte and G the low
 *  (B = R, so it still looks like a grey height map). Saved with `maps: 2`. 8 bits (every save
 *  before 2026-11-14) was only 256 heights: gentle slopes rose in visible stair-steps. Anything
 *  reading only R still gets the 8-bit map. */
export async function heightPng(h: Float32Array, size: number): Promise<Blob> {
  const c = new OffscreenCanvas(size, size)
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(size, size)
  for (let i = 0; i < size * size; i++) {
    const v = Math.round(clamp(h[i], 0, 1) * 65535)
    img.data[i * 4] = img.data[i * 4 + 2] = v >> 8
    img.data[i * 4 + 1] = v & 255
    img.data[i * 4 + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return c.convertToBlob({ type: 'image/png' })
}

/** The pin's normals (object space, RGBA size², as a normal map stores them: x right, y up, z out
 *  of the pin, each (n + 1) / 2): the sculpted shape's own — from the height map `h` (0..1) at
 *  `depth` (the pin's width = 1) — with the AI normal map's fine detail (KitArrays.fine) laid on
 *  top at `strength`. The AI's map alone described the original picture: the steps, raises and
 *  softening made in the Studio changed the pin's outline side-on but never how it caught the light. */
export function shapeNormals(k: KitArrays, h: Float32Array, depth: number, strength: number): Uint8ClampedArray<ArrayBuffer> {
  const { size, alpha, fine } = k
  const out = new Uint8ClampedArray(size * size * 4)
  const s = depth * size // a height step of 1 over one pixel, in the pin's units
  const inside = (i: number) => alpha[i] >= 0.5
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, o = i * 4
    let nx = 0, ny = 0, nz = 1
    if (inside(i)) {
      // slopes from the neighbours inside the pin (one-sided at its edge — the 0 outside isn't a slope)
      const l = x > 0 && inside(i - 1), r = x < size - 1 && inside(i + 1)
      const u = y > 0 && inside(i - size), d = y < size - 1 && inside(i + size)
      const dx = l && r ? (h[i + 1] - h[i - 1]) / 2 : r ? h[i + 1] - h[i] : l ? h[i] - h[i - 1] : 0
      const dRow = u && d ? (h[i + size] - h[i - size]) / 2 : d ? h[i + size] - h[i] : u ? h[i] - h[i - size] : 0
      // image rows run down, the pin's y up
      nx = -dx * s; ny = dRow * s
      if (fine) { nx += fine[i * 2] * strength; ny += fine[i * 2 + 1] * strength }
      const len = Math.hypot(nx, ny, 1)
      nx /= len; ny /= len; nz = 1 / len
    }
    out[o] = Math.round((nx + 1) * 127.5)
    out[o + 1] = Math.round((ny + 1) * 127.5)
    out[o + 2] = Math.round((nz + 1) * 127.5)
    out[o + 3] = 255
  }
  return out
}

/** A normal map (shapeNormals) as a PNG. */
export async function normalPng(rgba: Uint8ClampedArray<ArrayBuffer>, size: number): Promise<Blob> {
  const c = new OffscreenCanvas(size, size)
  const ctx = c.getContext('2d')!
  ctx.putImageData(new ImageData(rgba, size, size), 0, 0)
  return c.convertToBlob({ type: 'image/png' })
}

// ── The analysis server (tools/havenrelief/server.py — this PC now, a cloud GPU later) ──────

export const RELIEF_SERVER = process.env.NEXT_PUBLIC_HAVENRELIEF_URL || 'http://127.0.0.1:7861'

// Where analyses go and the ticket that lets this person use it. Staff use RELIEF_SERVER (this PC);
// the Creator Studio asks /api/relief/ticket first (a Creator's own, time-limited ticket for the
// hosted GPU — docs/creators.md "The 3D maker's GPU") and sets it here.
let endpoint = { url: RELIEF_SERVER, ticket: '' }
export function setReliefEndpoint(url: string, ticket = '') { endpoint = { url: url.replace(/\/$/, ''), ticket } }
export const reliefServerUrl = () => endpoint.url
const ticketHeaders = (): Record<string, string> => (endpoint.ticket ? { 'X-Relief-Ticket': endpoint.ticket } : {})

/** Where the AI runs. Staff choose (the admin badge editor and its Relief Studio): their own GPU —
 *  HavenRelief's server.py on this computer — or the cloud GPU Creators always use (Modal). */
export type ReliefGpu = 'local' | 'cloud'
export const RELIEF_GPU_LABEL: Record<ReliefGpu, string> = { local: 'Start Relief Studio On Local', cloud: 'Generate Relief Studio On Cloud' }

/** Points the analyses at the chosen GPU and checks it answers. `ticketFrom` asks the site's
 *  /api/relief/ticket as this person ({ url, ticket } — url null when no cloud GPU is set up). The
 *  local server gets the ticket too: it checks one only when it has HAVENRELIEF_SECRET set.
 *  Resolves to null when ready, or what's wrong ('offline-local' = server.py isn't running here). */
export async function connectRelief(where: ReliefGpu, ticketFrom: () => Promise<Response>): Promise<string | null> {
  let cloudUrl: string | null = null, ticket = ''
  try {
    const res = await ticketFrom()
    if (res.ok) {
      const body = (await res.json()) as { url?: string | null; ticket?: string }
      cloudUrl = body.url ?? null
      ticket = body.ticket ?? ''
    } else if (where === 'cloud') return `the site refused a cloud ticket (${res.status})`
  } catch (e) {
    if (where === 'cloud') return 'couldn’t ask the site for a cloud ticket — ' + (e instanceof Error ? e.message : String(e))
  }
  if (where === 'cloud') {
    if (!cloudUrl) return 'the cloud GPU isn’t set up on this site (HAVENRELIEF_URL / HAVENRELIEF_SECRET in Vercel)'
    setReliefEndpoint(cloudUrl, ticket)
  } else setReliefEndpoint(RELIEF_SERVER, ticket)
  if (await reliefServerUp()) return null
  return where === 'local' ? 'offline-local' : 'the cloud GPU didn’t answer — try again in a moment'
}

export async function reliefServerUp(): Promise<boolean> {
  try {
    const r = await fetch(`${endpoint.url}/health`, { signal: AbortSignal.timeout(endpoint.ticket ? 15000 : 4000), headers: ticketHeaders() })
    return r.ok
  } catch { return false }
}

/** Sends the art to the analysis server; resolves to the kit's files. useAlpha: false = ignore the
 *  art's transparency (cut out only the white around the pin). */
export async function analyzeArt(art: Blob, quality: 'fast' | 'normal' | 'high' = 'high', useAlpha = true, pipeline: ReliefPipeline = 'new'): Promise<Record<string, Blob>> {
  return serverFiles(`analyze?quality=${quality}&alpha=${useAlpha ? 1 : 0}${pipeline === 'old' ? '&engine=old' : ''}`, art)
}

/** TEMPORARY (2026-12-17): the Studio's New / Old switch, to see how far the fal pipeline beats the
 *  old SAM 2.1 + Marigold one. Only this PC's server.py answers 'old' (it fetches it from the cloud
 *  GPU as deployed before the switch). Remove with the switch once the comparison is done. */
export type ReliefPipeline = 'new' | 'old'

/** Just the normals again (and the fine detail made from them) for a kit's art.webp — the kit's
 *  new normal.png and detail.png; its pieces and layers stay as they are. */
export async function recalculateNormals(kitArt: Blob, quality: 'fast' | 'normal' | 'high' = 'high'): Promise<Record<string, Blob>> {
  return serverFiles(`normals?quality=${quality}`, kitArt)
}

async function serverFiles(path: string, art: Blob): Promise<Record<string, Blob>> {
  let r = await fetch(`${endpoint.url}/${path}`, { method: 'POST', body: art, headers: ticketHeaders() })
  let body = await r.json().catch(() => ({ error: `server replied ${r.status}` }))
  // The cloud GPU (tools/havenrelief/modal_app.py) answers new art with a job, since a web request
  // there may last only 150 s: ask after it until it's done (each ask waits up to ~25 s itself).
  // The PC's server.py answers directly, so this is skipped there.
  for (const started = Date.now(); r.status === 202 && body.job; ) {
    if (Date.now() - started > 25 * 60_000) throw new Error('the 3D maker took too long — try again')
    await new Promise((res) => setTimeout(res, 2000))
    r = await fetch(`${endpoint.url}/job/${encodeURIComponent(body.job)}`, { headers: ticketHeaders() })
    const next = await r.json().catch(() => ({ error: `server replied ${r.status}` }))
    body = r.status === 202 ? { ...next, job: body.job } : next
  }
  if (!r.ok) throw new Error(body.error || `server replied ${r.status}`)
  const files: Record<string, Blob> = {}
  for (const [name, b64] of Object.entries(body.files as Record<string, string>)) {
    const bin = atob(b64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    files[name] = new Blob([bytes], { type: name.endsWith('.webp') ? 'image/webp' : 'image/png' })
  }
  return files
}
