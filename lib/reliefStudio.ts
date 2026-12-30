// The Relief Studio's maths: a HavenRelief kit (the AI's raw results — tools/havenrelief) plus the
// staff member's settings → the pin's height map. Runs in the browser on every slider move, so
// it's plain array work; the Studio runs it at 1024² while you tweak and at the kit's full 2048²
// when it saves. tools/havenrelief/havenrelief.py's compose() is a simpler version of this (for
// the command line's default pin only).

import { ref, uploadBytes, getDownloadURL, type FirebaseStorage } from 'firebase/storage'
import { pieceHeights } from './reliefLevels'
import { pinBackOf, type PinBackId, type ReliefInfo } from './badges'

export interface ReliefSettings {
  mode: 'smooth' | 'stepped'
  levels: number        // stepped: how many flat, evenly spaced heights (2–24)
  levelRule: 'borders' | 'depth' // stepped: how pieces are ranked into levels — by the change across their own
                        // borders (lib/reliefLevels.ts), or by their median depth over the whole pin (reliefs
                        // saved before 2026-11-08, so their per-piece level moves still land where they were)
  off: number[]         // stepped: levels switched off (0 = lowest) — their pieces join the nearest level still on
  soften: number        // 0–1: how soft every step edge is
  detail: number        // 0–1: how much fine sculpted detail rides on top
  engrave?: number      // Stepped (raw maps): how much of the fine sculpting is cut into the flat tops, 0–1
  stepEdge?: number     // Stepped (raw maps): Smooth edges — how far the walls between tops are rounded, 0 (crisp) – 1
  stepCount?: number    // Stepped's Steps: how many heights the whole pin uses (evenly spaced, lowest top → highest); 0 / unset = every piece its own
  perMode?: Partial<Record<'smooth' | 'stepped', ModeSetup>> // the other mode's own setup, kept while this one is in use (switchMode)
  heightLayers?: HeightLayer[] // the Relief tab's layers: groups of pieces sharing one height (HeightLayer)
  pieceMap?: PieceMap   // the Pieces editor: clean-up of the generated piece map (applyPieceMap)
  depthMap?: DepthMap   // the Depth editor: post-processing of the generated maps into the height (smoothHeight)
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
  // Body tab (2026-12-28): the back's hardware, the back plate's finish and the rim's edge
  // (components/badges/pinRelief.ts setBody). Older saves = 'none' / 'brushed' / 'sharp', as they looked.
  pinBack: PinBackId | 'none'
  hardwareColor: string // the pin back's metal (hex); '' = match the pin's metal
  hardwareSize: number // 1 = as made
  hardwareX: number // offset from the middle, fractions of the pin's width
  hardwareY: number
  backFinish: 'brushed' | 'polished' | 'waffle' | 'sunburst' | 'rings' | 'diamond' | 'honeycomb' | 'hammered' | 'custom'
  backHeight: number // a raised pattern's height, 0…1
  backScale: number // its size, 1 = as made
  backAngle: number // its turn, degrees
  backImage: string // 'custom': the uploaded picture (Storage URL); its transparency, else brightness, is the height
  backTile: boolean // 'custom': repeated, not once in the middle
  useMetal: boolean // the face's metalness from the kit's material map (PATINA), when it has one
  useRough: boolean // …and its roughness
  edge: 'sharp' | 'soft' | 'hard' // Straight / Soft bevel / Hard bevel
  bevel: number // the soft edge's width, fraction of the pin's width (pinRelief SOFT_EDGE…SOFT_EDGE_MAX)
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

/** The Depth editor (the Relief tab's top, and the Depth view): post-processing of the generated maps
 *  into the height — nothing new asked of the models. */
export interface DepthMap {
  mix: number    // the broad shape: 0 = Hi3D only … 1 = PATINA only (kits with patina.png)
  fine: number   // how much of the normals' fine sculpting rides on it, 0–1.5 (1 = matched to the depth models)
  size: number   // where broad ends and fine starts, px at full size (24 = the 2026-12-29 study's)
  grain: number  // smooth out grain: 0–1, a blur up to 3 px
  black: number  // levels: the height that becomes the floor, 0–0.95
  white: number  // …and the top
  mid: number    // midtones: −1 lower … 0 as made … 1 higher
}
// ── Height layers: groups of pieces that share one height ─────────────────────────────────────
// A piece is in one layer at most. Stepped: every piece of a layer gets the same flat top, `step`
// (0 = the pin's lowest top, 1 = its highest; past either end the pin gets deeper — Composed.scale —
// and nothing else moves). Smooth: the layer's pieces are levelled to their shared average (each keeps
// its own sculpting) and pushed up or down by `push` (fraction of the relief's height). Unset = as made.
export interface HeightLayer {
  id: string
  name: string
  pieces: number[]
  step?: number
  push?: number
}

/** Smooth and Stepped each have their own setup: depth, gold walls and height layers. The settings'
 *  own fields always hold the mode in use (so everything that reads them — the live pin included —
 *  is unchanged); the other mode's are kept in `perMode` and swapped in when it's picked. A mode
 *  picked for the first time starts with no height layers and the current depth and gold walls. */
export interface ModeSetup { depth: number; wall: number; heightLayers: HeightLayer[] }
export function switchMode(s: ReliefSettings, mode: 'smooth' | 'stepped'): ReliefSettings {
  const from = s.mode === 'stepped' ? 'stepped' : 'smooth'
  if (from === mode) return s
  const mine: ModeSetup = { depth: s.depth, wall: s.wall, heightLayers: s.heightLayers ?? [] }
  const theirs: ModeSetup = s.perMode?.[mode] ?? { depth: s.depth, wall: s.wall, heightLayers: [] }
  return { ...s, mode, ...theirs, perMode: { ...s.perMode, [from]: mine, [mode]: undefined } }
}

/** Stepped's Steps as a function: a 0..1 height → the nearest of the N even steps (past 0..1 the same
 *  spacing carries on); no Steps set = unchanged */
export function stepSnap(s: Pick<ReliefSettings, 'stepCount'>): (v: number) => number {
  const n = Math.round(s.stepCount ?? 0)
  return n >= 2 ? (v) => Math.round(v * (n - 1)) / (n - 1) : (v) => v
}

/** Where a set of pieces sits as made, as a Stepped `step` (0..1): their tops' average, by area */
export function layerNaturalStep(k: KitArrays, s: ReliefSettings, pieces: number[]): number {
  const smooth = smoothFor(k, s), med = pieceMedians(k, smooth), area = pieceArea(k)
  const { lo, hi } = topsRange(k, med)
  let sum = 0, a = 0
  for (const p of pieces) if (area[p]) { sum += med[p] * area[p]; a += area[p] }
  return a ? (sum / a - lo) / Math.max(hi - lo, 1e-6) : 0.5
}
const areaCache = new WeakMap<KitArrays, { rev: number; area: Float64Array }>()
function pieceArea(k: KitArrays): Float64Array {
  const hit = areaCache.get(k)
  if (hit && hit.rev === piecesRev(k)) return hit.area
  const area = new Float64Array(k.pieceCount + 1)
  for (let i = 0; i < k.pieces.length; i++) if (k.pieces[i]) area[k.pieces[i]]++
  areaCache.set(k, { rev: piecesRev(k), area })
  return area
}
function topsRange(k: KitArrays, med: Float64Array) {
  const area = pieceArea(k)
  let lo = Infinity, hi = -Infinity
  for (let p = 1; p < med.length; p++) if (area[p] > 0) { lo = Math.min(lo, med[p]); hi = Math.max(hi, med[p]) }
  return lo <= hi ? { lo, hi } : { lo: 0, hi: 1 }
}
/** piece id → its layer, for the layers that hold it */
function layerOfPiece(k: KitArrays, layers: HeightLayer[] | undefined): Int32Array | null {
  if (!layers?.some((l) => l.pieces.length)) return null
  const of = new Int32Array(k.pieceCount + 1).fill(-1)
  layers.forEach((l, j) => { for (const p of l.pieces) if (p > 0 && p <= k.pieceCount) of[p] = j })
  return of
}

// ── The Pieces editor: post-processing of the generated piece map ─────────────────────────────
// Both steps keep every piece's id (selections, finish layers and names stay put); a piece that
// ends up with no pixels just isn't there any more. Applied in place on a kit's `pieces` (the map as
// generated is kept aside, so it's always worked out from that, never stacked); sizes are at the
// preview's 1024 and scaled for the full 2048.
export interface PieceMap {
  specks: number   // px² (at 1024): any island of a piece smaller than this joins the pieces around it
  smooth: number   // 0..1: border smoothing — repeated majority votes over each pixel's 3×3 neighbours
}
export const DEFAULT_PIECE_MAP: PieceMap = { specks: 0, smooth: 0 }
const piecesAsMade = new WeakMap<KitArrays, Int32Array>()
const piecesApplied = new WeakMap<KitArrays, string>()
const piecesVersion = new WeakMap<KitArrays, number>()
/** Changes each time a kit's piece map is rewritten (caches of per-piece numbers check it) */
export const piecesRev = (k: KitArrays) => piecesVersion.get(k) ?? 0

/** Sets the kit's piece map to the generated one cleaned with `p`. Returns whether it changed. */
export function applyPieceMap(k: KitArrays, p?: Partial<PieceMap>): boolean {
  const v = { ...DEFAULT_PIECE_MAP, ...p }
  const key = `${v.specks}|${v.smooth}`
  if ((piecesApplied.get(k) ?? `${DEFAULT_PIECE_MAP.specks}|${DEFAULT_PIECE_MAP.smooth}`) === key) return false
  let raw = piecesAsMade.get(k)
  if (!raw) { raw = k.pieces.slice(); piecesAsMade.set(k, raw) }
  const out = raw.slice()
  const sc = k.size / 1024
  if (v.specks > 0) removeSpecks(out, k.size, Math.round(v.specks * sc * sc))
  if (v.smooth > 0) smoothBorders(out, k.size, Math.round(v.smooth * 16 * sc * sc))
  k.pieces.set(out)
  piecesApplied.set(k, key)
  piecesVersion.set(k, piecesRev(k) + 1)
  statsCache.delete(k)
  return true
}

/** Islands (4-connected runs of one piece) under `min` px are refilled from the pieces around them */
function removeSpecks(L: Int32Array, n: number, min: number) {
  const N = n * n, seen = new Uint8Array(N), stack = new Int32Array(N), comp: number[] = []
  const pending = new Uint8Array(N)
  let anyPending = false
  for (let s = 0; s < N; s++) {
    if (seen[s] || !L[s]) continue
    const id = L[s]
    let top = 0
    stack[top++] = s; seen[s] = 1; comp.length = 0
    while (top) {
      const i = stack[--top]
      comp.push(i)
      const x = i % n
      if (x > 0 && !seen[i - 1] && L[i - 1] === id) { seen[i - 1] = 1; stack[top++] = i - 1 }
      if (x < n - 1 && !seen[i + 1] && L[i + 1] === id) { seen[i + 1] = 1; stack[top++] = i + 1 }
      if (i >= n && !seen[i - n] && L[i - n] === id) { seen[i - n] = 1; stack[top++] = i - n }
      if (i < N - n && !seen[i + n] && L[i + n] === id) { seen[i + n] = 1; stack[top++] = i + n }
    }
    if (comp.length < min) { for (const i of comp) pending[i] = 1; anyPending = true }
  }
  if (!anyPending) return
  // grow the kept pieces into the gaps, one ring at a time (each gap pixel takes its nearest kept piece)
  let front: number[] = []
  for (let i = 0; i < N; i++) {
    if (!pending[i]) continue
    const x = i % n
    if ((x > 0 && L[i - 1] && !pending[i - 1]) || (x < n - 1 && L[i + 1] && !pending[i + 1]) ||
        (i >= n && L[i - n] && !pending[i - n]) || (i < N - n && L[i + n] && !pending[i + n])) front.push(i)
  }
  while (front.length) {
    const take: [number, number][] = []
    for (const i of front) {
      if (!pending[i]) continue
      const x = i % n
      const from = x > 0 && L[i - 1] && !pending[i - 1] ? i - 1 : x < n - 1 && L[i + 1] && !pending[i + 1] ? i + 1
        : i >= n && L[i - n] && !pending[i - n] ? i - n : i < N - n && L[i + n] && !pending[i + n] ? i + n : -1
      if (from >= 0) take.push([i, L[from]])
    }
    const next: number[] = []
    for (const [i, id] of take) {
      if (!pending[i]) continue
      L[i] = id; pending[i] = 0
      const x = i % n
      if (x > 0 && pending[i - 1]) next.push(i - 1)
      if (x < n - 1 && pending[i + 1]) next.push(i + 1)
      if (i >= n && pending[i - n]) next.push(i - n)
      if (i < N - n && pending[i + n]) next.push(i + n)
    }
    front = next
  }
}

/** `passes` rounds of a 3×3 majority vote along the borders: jagged, noisy edges round off (like
 *  smoothing a curve), thin slivers thin out. Outside the pin (0) never votes and never changes. */
function smoothBorders(L: Int32Array, n: number, passes: number) {
  let a: Int32Array = L, b: Int32Array = L.slice()
  const ids = new Int32Array(9), counts = new Int32Array(9)
  for (let pass = 0; pass < passes; pass++) {
    let changed = 0
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
      const i = y * n + x, me = a[i]
      b[i] = me
      if (!me || (a[i - 1] === me && a[i + 1] === me && a[i - n] === me && a[i + n] === me && a[i - n - 1] === me && a[i + n + 1] === me)) continue
      let m = 0
      for (let dy = -n; dy <= n; dy += n) for (let dx = -1; dx <= 1; dx++) {
        const id = a[i + dy + dx]
        if (!id) continue
        let j = 0
        while (j < m && ids[j] !== id) j++
        if (j === m) { ids[m] = id; counts[m++] = 0 }
        counts[j]++
      }
      let best = me, bc = 0
      for (let j = 0; j < m; j++) if (counts[j] > bc || (counts[j] === bc && ids[j] === me)) { best = ids[j]; bc = counts[j] }
      if (best !== me) { b[i] = best; changed++ }
    }
    ;[a, b] = [b, a]
    if (!changed) break
  }
  if (a !== L) L.set(a)
}

export const DEFAULT_DEPTH_MAP: DepthMap = { mix: 0, fine: 1, size: 24, grain: 0, black: 0, white: 1, mid: 0 }
export const DEFAULT_RELIEF: ReliefSettings = {
  mode: 'smooth', engrave: 0.5, stepEdge: 0.3, depthMap: DEFAULT_DEPTH_MAP, pieceMap: DEFAULT_PIECE_MAP, levels: 16, levelRule: 'borders', off: [], soften: 0.15, detail: 1, depth: 0.03, wall: 0, normalStrength: 1, artHoles: true, holeSmooth: 0.3, pieces: {}, soft: {}, flat: {}, flatDefault: 0, materials: {}, finishOpts: {}, details: {}, finishLayers: [], metalColor: DEFAULT_METAL.color, metalRough: DEFAULT_METAL.rough, backing: DEFAULT_BACKING, pinBack: 'none', hardwareColor: '#c9ccd1', hardwareSize: 1, hardwareX: 0, hardwareY: 0, backFinish: 'brushed', backHeight: 0.5, backScale: 1, backAngle: 0, backImage: '', backTile: false, useMetal: true, useRough: true, edge: 'sharp', bevel: 0.004, finishOff: [], names: {}, lenticularSets: [{ name: 'Set 1', frames: [], useArt: true }],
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
  // (Was Stepped for a relief saved without a mode; since the raw-map rebuild, 2026-12-29, every relief
  // without one opens Smooth — the look the Owner wants by default.)
  // and with 8 levels (the default before 16, 2026-11-14)
  if (s && rest.levels === undefined) out.levels = 8
  // new reliefs start with no pin back (the Owner adds one if wanted, 2026-12-30); one saved before
  // the Body tab had the clutch every relief pin was given then — it keeps it
  if (s && rest.pinBack === undefined) out.pinBack = 'classic'
  // a relief saved before the material map was used kept the plain painted surface
  if (s && rest.useMetal === undefined) { out.useMetal = false; out.useRough = false }
  // two posts was removed (2026-12-29): a relief saved with it gets the clutch
  else if (out.pinBack !== 'none') out.pinBack = pinBackOf(out.pinBack)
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
  smooth?: Float32Array // the Smooth relief, 0..1 (smoothHeight) with the default Depth map settings
  patina?: Float32Array // PATINA's height, 0..1 (patina.png) — kits from before 1.4.0 have none
  fine?: Float32Array   // the AI normal map's fine detail only (its x, y tilt minus a blurred copy; 2 per pixel) — laid over
                        // the sculpted shape's own normals (shapeNormals)
}

export interface ReliefKit {
  full: KitArrays       // 2048² — what saving bakes from
  preview: KitArrays    // 1024² — what the live preview uses
  art: Blob             // art.webp
  normal: Blob          // normal.png
  material?: Blob       // material.png (PATINA: R = metalness, G = roughness) — kits from before it have none
  files: Record<string, Blob>  // every kit file, for saving the kit with the badge
}

export const KIT_FILES = ['art.webp', 'layers.png', 'detail.png', 'normal.png', 'pieces.png'] as const
/** Kit files only newer kits have: loaded and saved when there, never required */
export const OPTIONAL_KIT_FILES = ['material.png', 'patina.png', 'kit.json'] as const

/** The kit's metalness (R) and roughness (G) at `size`, or null when it has no material.png */
export async function kitMaterial(kit: ReliefKit, size = 1024): Promise<{ data: Uint8ClampedArray; size: number } | null> {
  return kit.material ? pixels(kit.material, size) : null
}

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

// A gaussian of `sigma` px, near enough: two box blurs of the radius with the same spread
function gauss(src: Float32Array, size: number, sigma: number): Float32Array {
  return blur(src, size, Math.max(1, Math.round((Math.sqrt(6 * sigma * sigma + 1) - 1) / 2)))
}
// …inside the pin only: what's outside doesn't bleed in at the edge
function maskedGauss(src: Float32Array, m: Float32Array, size: number, sigma: number): Float32Array {
  const n = size * size, a = new Float32Array(n)
  for (let i = 0; i < n; i++) a[i] = src[i] * m[i]
  const num = gauss(a, size, sigma), den = gauss(m, size, sigma)
  for (let i = 0; i < n; i++) num[i] = den[i] > 1e-3 ? num[i] / den[i] : 0
  return num
}

/** The Smooth relief (2026-12-29 depth study, eleven models on three pins): the depth models give
 *  the broad shape — Hi3D's layers, with PATINA's height when the kit has it (patina.png) — and the
 *  normals every detail finer than 24 px (detail.png, the normals integrated). Each alone falls short:
 *  Hi3D holds ~512 px of real detail in ~200 terraced heights (grainy, and soft slopes between parts
 *  became cliffs the art smeared down); PATINA is crisp but 8-bit; integrated normals drift broadly.
 *  The fine part is scaled to agree with the broad one where both are good (3–32 px). Against the old
 *  0.62·layers + 0.6·detail: 27–59% less grain, a quarter to half fewer cliffs. 0..1 inside the pin. */
export function smoothHeight(k: KitArrays, patina?: Float32Array, p: DepthMap = DEFAULT_DEPTH_MAP): Float32Array {
  const { size, alpha, layers, detail } = k
  const n = size * size, sc = size / 2048
  const m = new Float32Array(n)
  for (let i = 0; i < n; i++) m[i] = alpha[i] >= 0.5 ? 1 : 0
  const w = patina ? clamp(p.mix, 0, 1) : 0
  const broad = w > 0 ? Float32Array.from(layers, (v, i) => v * (1 - w) + patina![i] * w) : layers
  const g = (a: Float32Array, s: number) => maskedGauss(a, m, size, s * sc)
  // the gain: least squares of the normals' band against the depth models' band, inside the pin
  const zb3 = g(detail, 3), zb32 = g(detail, 32), bb3 = g(broad, 3), bb32 = g(broad, 32)
  let num = 0, den = 0
  for (let i = 0; i < n; i++) if (m[i]) { const z = zb3[i] - zb32[i], b = bb3[i] - bb32[i]; num += z * b; den += z * z }
  const gain = (den > 0 ? num / den : 0) * p.fine
  const cut = clamp(p.size, 4, 96)
  const bC = g(broad, cut), zC = g(detail, cut)
  let h: Float32Array = new Float32Array(n)
  for (let i = 0; i < n; i++) h[i] = m[i] ? bC[i] + gain * (detail[i] - zC[i]) : 0
  // grain smoothed out: up to a 3 px blur at full size, inside the pin
  if (p.grain > 0) h = maskedGauss(h, m, size, Math.max(0.3, p.grain * 3 * sc))
  // 0..1 over the pin, the outermost 0.5% each end clipped (a stray spike shouldn't flatten the rest)
  const inside: number[] = []
  for (let i = 0; i < n; i += 7) if (m[i]) inside.push(h[i])
  inside.sort((a, b) => a - b)
  const lo = inside[Math.floor(inside.length * 0.005)] ?? 0, hi = inside[Math.floor(inside.length * 0.995)] ?? 1
  const span = Math.max(hi - lo, 1e-6)
  // then levels, as in a photo editor: black and white points, and the midtones raised or lowered
  const bp = clamp(p.black, 0, 0.95), wp = Math.max(bp + 0.02, clamp(p.white, 0.05, 1)), gamma = Math.pow(2, -clamp(p.mid, -1, 1))
  for (let i = 0; i < n; i++) h[i] = m[i] ? Math.pow(clamp(((h[i] - lo) / span - bp) / (wp - bp), 0, 1), gamma) : 0
  return h
}

const depthMapOf = (s: Pick<ReliefSettings, 'depthMap'>): DepthMap => ({ ...DEFAULT_DEPTH_MAP, ...s.depthMap })

// The Smooth relief for these Depth map settings: the kit's own (made at load) for the defaults, else
// worked out and kept for the last settings asked (a slider drag asks for many)
const smoothCache = new WeakMap<KitArrays, { key: string; h: Float32Array }>()
function smoothFor(k: KitArrays, s: Pick<ReliefSettings, 'depthMap'>): Float32Array {
  const p = depthMapOf(s), key = JSON.stringify(p)
  if (key === JSON.stringify(DEFAULT_DEPTH_MAP) && k.smooth) return k.smooth
  const hit = smoothCache.get(k)
  if (hit?.key === key) return hit.h
  const h = smoothHeight(k, k.patina, p)
  smoothCache.set(k, { key, h })
  return h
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
  let patina: Float32Array | undefined
  if (files['patina.png']) {
    const pt = await pixels(files['patina.png'], size)
    patina = new Float32Array(n)
    for (let i = 0; i < n; i++) patina[i] = (pt.data[i * 4] * 256 + pt.data[i * 4 + 1]) / 65535
  }
  full.patina = patina
  full.smooth = smoothHeight(full, patina)
  splitGaps(full)
  // once, at full size, and shared with the preview: the levels you tweak are the levels saved
  full.heights = pieceHeights(full)
  return { full, preview: half(full), art: files['art.webp'], normal: files['normal.png'], material: files['material.png'], files }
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
    if (k.smooth) (out.smooth ??= new Float32Array(n))[i] = (k.smooth[a] + k.smooth[a + 1] + k.smooth[b] + k.smooth[b + 1]) / 4
    if (k.patina) (out.patina ??= new Float32Array(n))[i] = (k.patina[a] + k.patina[a + 1] + k.patina[b] + k.patina[b + 1]) / 4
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
    const optional = OPTIONAL_KIT_FILES.filter((name) => urls[name]).map(async (name) => {
      const r = await fetch(fetchUrl(urls[name])).catch(() => null)
      return r?.ok ? [name, await r.blob()] as const : null
    })
    hit = Promise.all([...KIT_FILES.map(async (name) => {
      if (!urls[name]) throw new Error(`the saved kit is missing ${name}`)
      const r = await fetch(fetchUrl(urls[name]))
      if (!r.ok) throw new Error(`couldn't download ${name}`)
      return [name, await r.blob()] as const
    }), ...optional]).then((pairs) => {
      const files: Record<string, Blob> = {}
      for (const p of pairs) if (p) files[p[0]] = p[1]
      return loadKit(files)
    })
    hit.catch(() => kitCache.delete(key))
    kitCache.set(key, hit)
  }
  return hit
}

/** Uploads a kit's files to Storage under {folder}/kit-{time}/ — badges/{badgeId} for staff
 *  badges, creators/{uid}/badges/{badgeId} for a creator's (docs/creators.md); returns name → URL. */
export async function saveKit(storage: FirebaseStorage, folder: string, kit: ReliefKit): Promise<Record<string, string>> {
  const stamp = Date.now()
  // + the raw model answers bought for it (raw-{job}.npz) — kept with the pin so a later generation
  // reuses them from any computer (keptAnswers)
  const names = [...KIT_FILES, ...OPTIONAL_KIT_FILES.filter((name) => kit.files[name]), ...Object.keys(kit.files).filter(isRawFile)]
  const urls = await Promise.all(names.map(async (name) => {
    const r = ref(storage, `${folder}/kit-${stamp}/${name}`)
    await uploadBytes(r, kit.files[name], { contentType: kit.files[name].type || 'image/png' })
    return getDownloadURL(r)
  }))
  const out = Object.fromEntries(names.map((name, i) => [name, urls[i]]))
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
  // a height layer moved past the range as made: the same, measured against that range
  if ('refSpan' in r && typeof r.refSpan === 'number' && r.refSpan > 0) scale = Math.max(scale, (hi - lo) / r.refSpan)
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
  // The height is built in two parts: `base`, one value per piece (its level, or its move up or
  // down), and `cont`, the continuous surface (the AI's layers and fine detail). Only the stepped
  // part is softened — softening the whole height split at the pieces' borders left a crack along
  // every border (2026-12-28: hundreds of cracks across a 645-piece bee).
  const base = new Float32Array(n), cont = new Float32Array(n)
  if (k.smooth) return rawMaps(k, s, level, rank, natural)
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
    const sd = s.detail * 0.3
    // (natural, not level: a level can be below 0 now — a piece sunk under the lowest)
    for (let i = 0; i < n; i++) if (pieces[i] && natural[pieces[i]] >= 0) base[i] = (1 - sd) * level[pieces[i]] / span
    for (const p of ids) if (level[p] < 0 || level[p] > levelCount - 1) outside = true
    for (let i = 0; i < n; i++) cont[i] = sd * detail[i]
  } else {
    for (let i = 0; i < n; i++) { base[i] = (s.pieces[pieces[i]] ?? 0) * 0.1; cont[i] = 0.62 * layers[i] + s.detail * 0.6 * detail[i] }
  }
  // Flatten: a piece's continuous surface pressed toward its own average (1 = perfectly flat). What
  // it's pressed to joins the stepped part; what's left of the surface stays continuous. Then only
  // the stepped part is smoothed (Soften steps, then each piece's Smooth edges) — flattening after
  // smoothing let a flat piece wipe its own smoothed edge out. Every piece fully flat = exactly the
  // old result (the steps were each piece's average height then too).
  const P1 = k.pieceCount + 1
  const flat = new Float32Array(P1)
  for (let p = 1; p < P1; p++) flat[p] = clamp(s.flat[p] ?? s.flatDefault, 0, 1)
  const sum = new Float64Array(P1), cnt = new Float64Array(P1)
  for (let i = 0; i < n; i++) { const p = pieces[i]; if (flat[p]) { sum[p] += cont[i]; cnt[p]++ } }
  let steps: Float32Array = new Float32Array(n)
  let stepped = false
  for (let i = 0; i < n; i++) {
    const p = pieces[i], f = flat[p]
    steps[i] = base[i] + (f && cnt[p] ? f * (sum[p] / cnt[p]) : 0)
    if (steps[i]) stepped = true
    cont[i] *= 1 - f
  }
  if (stepped || Object.keys(s.soft).length) {
    steps = blur(steps, size, Math.max(0.5, s.soften * 16 * sc))
    steps = softenPieces(steps, k, s)
  }
  const h = new Float32Array(n)
  for (let i = 0; i < n; i++) h[i] = steps[i] + cont[i]
  let lo = Infinity, hi = -Infinity
  for (let i = 0; i < n; i++) if (alpha[i] >= 0.5) { if (h[i] < lo) lo = h[i]; if (h[i] > hi) hi = h[i] }
  return { h, lo, hi, outside, level, levelCount, live: liveLevels, rank, natural, rankArea }
}

// The Relief section rebuilt on the raw maps (2026-12-29; the old controls come back onto these later):
//   Smooth  — the Smooth relief as made (smoothHeight): soft, bulged, every sculpted detail
//   Stepped — the die-struck look: every piece one flat top at the median height of the Smooth relief
//             under it, walls left crisp (a pixel at full size), and `engrave` of the Smooth relief's
//             fine sculpting (under ~6 px) cut into the tops. Flat tops snapped to a few levels merged
//             parts (the bee's wings into its body); tilted tops read as broken slabs — both dropped.
const medianCache = new WeakMap<Float32Array, { rev: number; med: Float64Array }>()
function pieceMedians(k: KitArrays, smooth: Float32Array): Float64Array {
  const hit = medianCache.get(smooth)
  if (hit && hit.rev === piecesRev(k)) return hit.med
  const { pieces } = k, P = k.pieceCount + 1
  const hist = new Uint32Array(P * 256), area = new Float64Array(P)
  for (let i = 0; i < pieces.length; i++) { const p = pieces[i]; if (p) { hist[p * 256 + Math.min(255, Math.floor(smooth[i] * 256))]++; area[p]++ } }
  const med = new Float64Array(P)
  for (let p = 1; p < P; p++) {
    let acc = 0
    for (let b = 0; b < 256; b++) { acc += hist[p * 256 + b]; if (acc >= area[p] / 2) { med[p] = (b + 0.5) / 256; break } }
  }
  medianCache.set(smooth, { rev: piecesRev(k), med })
  return med
}
function rawMaps(k: KitArrays, s: ReliefSettings, level: Int32Array, rank: Int32Array, natural: Int32Array) {
  const { size, alpha, pieces } = k, smooth = smoothFor(k, s)
  const n = size * size
  let h: Float32Array
  if (s.mode === 'stepped') {
    const med0 = pieceMedians(k, smooth)
    // height layers: every piece of a layer on the layer's own top
    const of = layerOfPiece(k, s.heightLayers)
    const { lo: tlo, hi: thi } = topsRange(k, med0)
    let med = med0
    // Steps: every top snapped to one of N even heights (a layer's own step too)
    const snap = stepSnap(s)
    if (of || snap) {
      med = Float64Array.from(med0)
      const steps = (s.heightLayers ?? []).map((l) => snap(l.step ?? layerNaturalStep(k, s, l.pieces)))
      for (let p = 1; p < med.length; p++) med[p] = tlo + (of && of[p] >= 0 ? steps[of[p]] : snap((med0[p] - tlo) / Math.max(thi - tlo, 1e-6))) * (thi - tlo)
    }
    const tops = new Float32Array(n)
    for (let i = 0; i < n; i++) tops[i] = pieces[i] ? med[pieces[i]] : smooth[i]
    // the walls between tops: crisp (a pixel at full size, none at the preview's half size), or with
    // Smooth edges rounded over up to ~14 px each side at full size — tops stay flat away from their edges
    const edge = s.stepEdge ?? DEFAULT_RELIEF.stepEdge ?? 0
    h = edge > 0 ? roundWalls(tops, k, edge * 14 * (size / 2048)) : size >= 2048 ? blur(tops, size, 1) : tops
    // the sculpting cut in: the Smooth relief's detail under ~12 px (at 6 px it was too slight to see),
    // isolated — it fades out toward the walls (they keep their shape), averages out to nothing on each
    // piece (no piece rises or sinks), and the pin's height range is fixed with room for the most
    // engraving (moving the slider never rescales the rest)
    const e = s.engrave ?? 0
    const eng = engraving(k, smooth, Math.max(6, (s.stepEdge ?? 0) * 14) * (size / 2048))
    let lo = Infinity, hi = -Infinity
    for (let i = 0; i < n; i++) if (alpha[i] >= 0.5) { if (h[i] < lo) lo = h[i]; if (h[i] > hi) hi = h[i] }
    if (e > 0) for (let i = 0; i < n; i++) h[i] += e * eng.d[i]
    // the range as made (the natural tops' span) stays the reference: a layer moved past it makes the
    // pin deeper (scale) instead of squashing everything else
    const natLo = Math.min(tlo, ...(of ? [] : [lo])), natHi = Math.max(thi, ...(of ? [] : [hi]))
    const refSpan = (natHi - natLo) + eng.up + eng.down
    lo = Math.min(lo, natLo) - eng.down; hi = Math.max(hi, natHi) + eng.up
    return { h, lo, hi, refSpan, outside: false, level, levelCount: 0, live: [] as number[], rank, natural, rankArea: new Float64Array(0) }
  } else {
    h = Float32Array.from(smooth)
    let lo = Infinity, hi = -Infinity
    for (let i = 0; i < n; i++) if (alpha[i] >= 0.5) { if (h[i] < lo) lo = h[i]; if (h[i] > hi) hi = h[i] }
    const of = layerOfPiece(k, s.heightLayers)
    let refSpan: number | undefined
    if (of) {
      // each layer: its pieces levelled to their shared average, then pushed — as a per-piece offset,
      // eased in over a few px so the layer's edge isn't a cliff
      const med = pieceMedians(k, smooth), area = pieceArea(k), layers = s.heightLayers!
      const avg = layers.map((l) => { let sm = 0, a = 0; for (const p of l.pieces) if (area[p]) { sm += med[p] * area[p]; a += area[p] } return a ? sm / a : 0 })
      const off = new Float32Array(n), inLayer = new Float32Array(n)
      for (let i = 0; i < n; i++) { const p = pieces[i]; if (p && of[p] >= 0) { const j = of[p]; off[i] = avg[j] - med[p] + (layers[j].push ?? 0) * (hi - lo); inLayer[i] = 1 } }
      // only inside the layers: smoothed among their own pieces, eased in from 0 at a layer's edge over
      // ~6 px, so nothing outside moves
      const r = 3 * (size / 2048) + 0.5
      const soft = maskedGauss(off, inLayer, size, r), edge = gauss(inLayer, size, 2 * r)
      const nlo = lo, nhi = hi
      for (let i = 0; i < n; i++) if (inLayer[i]) { const t = clamp((edge[i] - 0.5) * 2, 0, 1); h[i] += soft[i] * t * t * (3 - 2 * t) }
      refSpan = nhi - nlo
      for (let i = 0; i < n; i++) if (alpha[i] >= 0.5) { if (h[i] < lo) lo = h[i]; if (h[i] > hi) hi = h[i] }
      lo = Math.min(lo, nlo); hi = Math.max(hi, nhi)
    }
    return { h, lo, hi, refSpan, outside: false, level, levelCount: 0, live: [] as number[], rank, natural, rankArea: new Float64Array(0) }
  }
}

/** Stepped's Smooth edges: only a band along the walls where two pieces meet is rounded over (up to
 *  `reach` px each side); every piece's middle stays exactly its flat top — a piece narrower than two
 *  bands keeps a flat core of half its width. The pin's outline isn't a wall here. */
function roundWalls(tops: Float32Array, k: KitArrays, reach: number): Float32Array {
  const { size: n, pieces: P, alpha } = k, N = n * n
  if (reach < 0.5) return tops
  const soft = maskedGauss(tops, alpha, n, Math.max(0.5, reach / 2))
  const w = wallWeight(k, reach)
  const h = Float32Array.from(tops)
  for (let i = 0; i < N; i++) if (P[i] && w[i] < 0.999) h[i] = soft[i] * (1 - w[i]) + tops[i] * w[i]
  return h
}

/** How much of a piece's own surface each pixel keeps: 0 at a wall between pieces → 1 from `reach` px
 *  in (never more than half the piece's width, so it keeps a middle), lightly blurred so the pixel
 *  steps of the distances don't ripple. */
function wallWeight(k: KitArrays, reach: number): Float32Array {
  const { size: n, pieces: P } = k, N = n * n
  const { d, deepest } = wallDistance(k)
  let w: Float32Array = new Float32Array(N).fill(1)
  for (let i = 0; i < N; i++) {
    const p = P[i]
    if (!p || d[i] >= 1e8) continue
    const band = Math.min(reach, 0.5 * deepest[p])
    if (band <= 0 || d[i] >= band) continue
    const t = d[i] / band
    w[i] = t * t * (3 - 2 * t)
  }
  w = gauss(w, n, Math.max(1, reach / 6))
  return w
}

/** Stepped's Engraving: the Smooth relief's fine detail, faded out at the walls, with each piece's
 *  average taken out; `up` / `down`: room kept above and below for it at full strength (99.5th
 *  percentile; past that it's clipped) */
const engraveCache = new WeakMap<Float32Array, { rev: number; reach: number; d: Float32Array; up: number; down: number }>()
function engraving(k: KitArrays, smooth: Float32Array, reach: number) {
  const hit = engraveCache.get(smooth)
  if (hit && hit.rev === piecesRev(k) && hit.reach === reach) return hit
  const { size: n, pieces: P, alpha } = k, N = n * n
  const low = gauss(smooth, n, 12 * (n / 2048)), w = wallWeight(k, reach)
  const d = new Float32Array(N), sum = new Float64Array(k.pieceCount + 1), area = new Float64Array(k.pieceCount + 1)
  for (let i = 0; i < N; i++) { const p = P[i]; if (!p) continue; d[i] = (smooth[i] - low[i]) * w[i]; sum[p] += d[i]; area[p]++ }
  const ups: number[] = [], downs: number[] = []
  for (let i = 0; i < N; i++) {
    const p = P[i]; if (!p) continue
    d[i] -= sum[p] / area[p]
    if (alpha[i] >= 0.5 && (i & 7) === 0) (d[i] > 0 ? ups : downs).push(Math.abs(d[i]))
  }
  const pct = (a: number[]) => { if (!a.length) return 0; a.sort((x, y) => x - y); return a[Math.floor(a.length * 0.995)] ?? a[a.length - 1] }
  const out = { rev: piecesRev(k), reach, d, up: pct(ups), down: pct(downs) }
  engraveCache.set(smooth, out)
  return out
}

/** Distance to the nearest wall between two pieces (two-pass chamfer, px) and each piece's deepest
 *  point — per kit, redone when its piece map changes */
const wallCache = new WeakMap<KitArrays, { rev: number; d: Float32Array; deepest: Float32Array }>()
function wallDistance(k: KitArrays) {
  const hit = wallCache.get(k)
  if (hit && hit.rev === piecesRev(k)) return hit
  const { size: n, pieces: P } = k, N = n * n
  const d = new Float32Array(N).fill(1e9)
  for (let i = 0; i < N; i++) {
    const p = P[i]
    if (!p) continue
    const x = i % n
    if ((x > 0 && P[i - 1] && P[i - 1] !== p) || (x < n - 1 && P[i + 1] && P[i + 1] !== p) ||
        (i >= n && P[i - n] && P[i - n] !== p) || (i < N - n && P[i + n] && P[i + n] !== p)) d[i] = 0.5
  }
  const D = Math.SQRT2
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x
    let v = d[i]
    if (x > 0) v = Math.min(v, d[i - 1] + 1)
    if (y > 0) { v = Math.min(v, d[i - n] + 1); if (x > 0) v = Math.min(v, d[i - n - 1] + D); if (x < n - 1) v = Math.min(v, d[i - n + 1] + D) }
    d[i] = v
  }
  for (let y = n - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--) {
    const i = y * n + x
    let v = d[i]
    if (x < n - 1) v = Math.min(v, d[i + 1] + 1)
    if (y < n - 1) { v = Math.min(v, d[i + n] + 1); if (x < n - 1) v = Math.min(v, d[i + n + 1] + D); if (x > 0) v = Math.min(v, d[i + n - 1] + D) }
    d[i] = v
  }
  const deepest = new Float32Array(k.pieceCount + 1)
  for (let i = 0; i < N; i++) { const p = P[i]; if (p && d[i] < 1e8 && d[i] > deepest[p]) deepest[p] = d[i] }
  const out = { rev: piecesRev(k), d, deepest }
  wallCache.set(k, out)
  return out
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
/** How strongly the AI normal map's fine detail is laid over the shape's own shading (shapeNormals):
 *  "Shading detail", and in Stepped (raw maps) also Engraving — at 0 the flat tops shade flat. (With
 *  the fine detail always on, the tops looked fully engraved whatever the slider said, 2026-12-29.) */
export function fineStrength(s: Pick<ReliefSettings, 'mode' | 'engrave' | 'normalStrength'>, k?: KitArrays): number {
  return s.normalStrength * (s.mode === 'stepped' && (!k || k.smooth) ? s.engrave ?? DEFAULT_RELIEF.engrave ?? 0 : 1)
}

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

// ── The analysis server (tools/havenrelief/server.py — the fal pipeline: no GPU, any machine) ──────

export const RELIEF_SERVER = process.env.NEXT_PUBLIC_HAVENRELIEF_URL || 'http://127.0.0.1:7861'

// Where analyses go and the ticket that lets this person use it: set by connectRelief().
let endpoint = { url: RELIEF_SERVER, ticket: '' }
export function setReliefEndpoint(url: string, ticket = '') { endpoint = { url: url.replace(/\/$/, ''), ticket } }
export const reliefServerUrl = () => endpoint.url
/** True when analyses go to server.py on this computer (the only one that answers the TEMPORARY
 *  New / Old pipeline comparison) */
export const reliefIsLocal = () => endpoint.url === RELIEF_SERVER.replace(/\/$/, '')
const ticketHeaders = (): Record<string, string> => (endpoint.ticket ? { 'X-Relief-Ticket': endpoint.ticket } : {})
const onLocalhost = () => typeof location !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1')

/** Points the analyses at the one HavenRelief server and checks it answers. There's no choice to
 *  make: every server runs the same fal pipeline (2026-12-17). On localhost it's server.py on this
 *  computer; on the live site it's the hosted one, from the site's /api/relief/ticket
 *  (`ticketFrom`, asked as this person: { url, ticket }, url null when none is set up —
 *  docs/creators.md "The 3D maker's GPU"). The local server gets the ticket too (it checks one only
 *  when it has HAVENRELIEF_SECRET set). Resolves to null when ready, else what's wrong:
 *  'offline-local' = server.py isn't running here, 'not-set-up' = no hosted server on this site. */
export async function connectRelief(ticketFrom: () => Promise<Response>): Promise<string | null> {
  let url: string | null = null, ticket = '', problem = ''
  try {
    const res = await ticketFrom()
    if (res.ok) {
      const body = (await res.json()) as { url?: string | null; ticket?: string }
      url = body.url ?? null
      ticket = body.ticket ?? ''
    } else problem = `the site refused a ticket (${res.status})`
  } catch (e) {
    problem = 'couldn’t ask the site for a ticket — ' + (e instanceof Error ? e.message : String(e))
  }
  if (onLocalhost()) {
    setReliefEndpoint(RELIEF_SERVER, ticket)
    return (await reliefServerUp()) ? null : 'offline-local'
  }
  if (problem) return problem
  if (!url) return 'not-set-up'
  setReliefEndpoint(url, ticket)
  return (await reliefServerUp()) ? null : 'HavenRelief didn’t answer — try again in a moment'
}

export async function reliefServerUp(): Promise<boolean> {
  try {
    const r = await fetch(`${endpoint.url}/health`, { signal: AbortSignal.timeout(endpoint.ticket ? 15000 : 4000), headers: ticketHeaders() })
    return r.ok
  } catch { return false }
}

/** Sends the art to the analysis server; resolves to the kit's files. useAlpha: false = ignore the
 *  art's transparency (cut out only the white around the pin). */
/** `redo`: parts to ask the models for afresh — the rest are reused (RELIEF_PARTS) */
export async function analyzeArt(art: Blob, quality: 'fast' | 'normal' | 'high' = 'high', useAlpha = true, pipeline: ReliefPipeline = 'new', redo: readonly ReliefPart[] = [],
  /** answers kept with the pin (keptAnswers): reused, not bought */
  reuse: Record<string, { url: string; made_at: string }> = {}): Promise<Record<string, Blob>> {
  return serverFiles(`analyze?quality=${quality}&alpha=${useAlpha ? 1 : 0}${pipeline === 'old' ? '&engine=old' : ''}${redo.length ? `&redo=${redo.join(',')}` : ''}`, art,
    Object.keys(reuse).length ? { 'X-Relief-Reuse': JSON.stringify(reuse) } : {})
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

/** Every HavenRelief release (MAJOR.MINOR.PATCH — MINOR with each analysis revision, PATCH when the
 *  maps don't change) and when it went live (UTC): a kit, or one part of it, made before versions were
 *  recorded (2026-12-29) is dated by when it was made. The last is the current one — keep it in step
 *  with tools/havenrelief/havenrelief.py HAVENRELIEF_VERSION. */
export const RELIEF_RELEASES = [
  { version: '0.9.0', rev: 'gpu', from: '2026-01-01T00:00:00Z', what: 'The cloud-GPU pipeline (SAM 2.1 + Marigold)' },
  { version: '1.0.0', rev: 'fal1', from: '2026-12-17T00:00:00Z', what: 'All on fal.ai: Hi3D depth, Nano Banana 3 normals, BiRefNet outline, PATINA material' },
  { version: '1.1.0', rev: 'fal2', from: '2026-12-28T20:09:00Z', what: 'Pieces split where the colour jumps' },
  { version: '1.2.0', rev: 'fal3', from: '2026-12-29T15:58:00Z', what: 'Pieces cut where the sculpt changes' },
  { version: '1.3.0', rev: 'fal4', from: '2026-12-29T16:49:00Z', what: 'Pieces grouped by SAM 2 part masks + named objects' },
  { version: '1.4.0', rev: 'fal5', from: '2026-12-29T18:06:00Z', what: 'PATINA height (the Smooth relief\'s second broad shape)' },
  { version: '1.4.1', rev: 'fal6', from: '2026-12-29T18:40:00Z', what: 'Versions recorded; redo one part at a time; piece borders snapped onto the art\'s colour edges' },
] as const
export const HAVENRELIEF_VERSION = RELIEF_RELEASES[RELIEF_RELEASES.length - 1].version

/** The release that was live at `iso` */
export function releaseAt(iso: string) {
  let r: typeof RELIEF_RELEASES[number] = RELIEF_RELEASES[0]
  for (const x of RELIEF_RELEASES) if (iso >= x.from) r = x
  return r
}
export function releaseOf(version: string) { return RELIEF_RELEASES.find((r) => r.version === version) }
/** Whether a kit of `version` makes different maps from the current one (MAJOR.MINOR differ) */
export function reliefOutdated(version: string): boolean {
  const mm = (v: string) => v.split('.').slice(0, 2).join('.')
  return mm(version) !== mm(HAVENRELIEF_VERSION)
}

/** What made a kit saved before versions were recorded, worked out from its files: when it was saved
 *  (its Storage folder, kit-{time}) gives the release; one with patina.png is 1.4.0 or later. */
export function legacyReliefInfo(kit: Record<string, string>): ReliefInfo | undefined {
  const t = /kit-(\d{12,})/.exec(decodeURIComponent(kit['art.webp'] ?? ''))?.[1]
  if (!t) return undefined
  const madeAt = new Date(Number(t)).toISOString()
  let r = releaseAt(madeAt)
  if (kit['patina.png'] && r.version < '1.4.0') r = releaseOf('1.4.0')!
  if (!kit['patina.png'] && r.version >= '1.4.0') r = releaseOf('1.3.0')!
  const parts: NonNullable<ReliefInfo['parts']> = {}
  for (const p of RELIEF_PARTS) {
    if (p.id === 'material' && !kit['material.png']) continue
    if (p.id === 'outline') continue // unknown: only art on white has one
    parts[p.id] = { model: p.model, madeAt }
  }
  return { version: r.version, rev: r.rev, madeAt, parts, estimated: true }
}

/** The kit's parts the staff portal can redo one at a time (the server's fal_engine.PARTS): each
 *  one's models and about what a redo costs. Unticked parts are reused from the server's store of
 *  model answers — free, on the computer that made them. */
export const RELIEF_PARTS = [
  { id: 'depth', label: 'Depth', model: 'Hi3D', cost: 0.2 },
  { id: 'normals', label: 'Normals', model: 'Nano Banana 3', cost: 0.15 },
  { id: 'material', label: 'Material', model: 'PATINA', cost: 0.12 },
  { id: 'pieces', label: 'Pieces', model: 'SAM 2 + Haiku + Moondream 3', cost: 0.06 },
  { id: 'outline', label: 'Outline', model: 'BiRefNet v2 (art on white only)', cost: 0.01 },
] as const
export type ReliefPart = typeof RELIEF_PARTS[number]['id']

/** A kit's info (lib/badges.ts ReliefInfo) from its kit.json (the server's meta), or undefined for
 *  a server from before versions were kept */
export function reliefInfoOf(files: Record<string, Blob>): Promise<ReliefInfo | undefined> {
  const f = files['kit.json']
  if (!f) return Promise.resolve(undefined)
  return f.text().then((t) => {
    const m = JSON.parse(t)
    if (!m.relief_version) return undefined
    const parts: NonNullable<ReliefInfo['parts']> = {}
    for (const [k, v] of Object.entries((m.parts ?? {}) as Record<string, { model: string; made_at: string; redone?: boolean }>)) parts[k] = { model: v.model, madeAt: v.made_at, ...(v.redone ? { redone: true } : {}) }
    return { version: m.relief_version, rev: m.rev, madeAt: m.made_at, cost: m.ai?.cost ?? 0, parts }
  }).catch(() => undefined)
}

// ── The raw model answers, kept with the pin ─────────────────────────────────────────────────
// Each generation's answers from the models (Hi3D's depth, the normals, PATINA, the SAM 2 and object
// masks, BiRefNet's outline) come back as raw-{job}.npz — their pixels, fal's own links expire in
// days — and are saved in Storage with the kit. A later generation sends their URLs; the server
// reuses them (if made from the very same picture) and buys only what's ticked or missing.
export const isRawFile = (name: string) => /^raw-[a-z]+\.npz$/.test(name)
const RAW_JOB_PART: Record<string, ReliefPart> = { outline: 'outline', height: 'depth', normals: 'normals', material: 'material', parts: 'pieces', objects: 'pieces' }

/** The answers a badge's kit has kept (its raw-*.npz URLs), for analyzeArt's `reuse` — leaving out
 *  the parts to redo. `info` gives each one's time. */
export function keptAnswers(kit: Record<string, string> | undefined, info: ReliefInfo | undefined, redo: readonly ReliefPart[] = []): Record<string, { url: string; made_at: string }> {
  const out: Record<string, { url: string; made_at: string }> = {}
  for (const [name, url] of Object.entries(kit ?? {})) {
    if (!isRawFile(name)) continue
    const job = name.slice(4, -4), part = RAW_JOB_PART[job]
    if (!part || redo.includes(part)) continue
    out[job] = { url, made_at: (info?.parts?.[part]?.madeAt ?? info?.madeAt ?? new Date().toISOString()).replace(/\.\d+Z$/, 'Z') }
  }
  return out
}

/** A new kit's URLs plus the old kit's kept answers it reused (they stay where they are in Storage) */
export function withKeptAnswers(fresh: Record<string, string>, old: Record<string, string> | undefined, reused: Record<string, unknown>): Record<string, string> {
  const out = { ...fresh }
  for (const job of Object.keys(reused)) { const name = `raw-${job}.npz`; if (!out[name] && old?.[name]) out[name] = old[name] }
  return out
}

async function serverFiles(path: string, art: Blob, extra: Record<string, string> = {}): Promise<Record<string, Blob>> {
  let r = await fetch(`${endpoint.url}/${path}`, { method: 'POST', body: art, headers: { ...ticketHeaders(), ...extra } })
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
    files[name] = new Blob([bytes], { type: name.endsWith('.webp') ? 'image/webp' : isRawFile(name) ? 'application/octet-stream' : 'image/png' })
  }
  // what made it (version, times, each part's model) — kept with the kit (reliefInfoOf)
  if (body.meta) files['kit.json'] = new Blob([JSON.stringify(body.meta)], { type: 'application/json' })
  return files
}
