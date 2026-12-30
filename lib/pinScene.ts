import type { BadgeDef } from './badges'

// Layered, animated badges (staff only — the Advanced editor, components/admin/PinSceneEditor.tsx).
// A badge with a `scene` is built in 3D from several pins placed together instead of its own pin.
// Its pins are the badge itself and its own **parts** — pins made just for this badge in the editor's
// Designer tab (art → 3D maps → Relief Studio, like any badge), never shown in a book. Each layer is
// one of those, placed in 3D and moved by keyframes — rotation and translation only, turning round
// the layer's pivot. The badge keeps its own art for everywhere pins show flat (the book, lists).
//
// Units: the pin's (a pin is about 1 wide), +z out of the pin toward the viewer; rotations in degrees
// (so 0 → 360 is one whole turn, and 0 → 720 two). Layers are listed back to front; the first is the
// base, which carries the pin back.

export type Vec3 = [number, number, number]

/** The pin fields a layer is built from */
export const LAYER_ART_FIELDS = [
  'imageUrl', 'depthMapUrl', 'normalMapUrl', 'finishMapUrl', 'materialMapUrl', 'detailMapUrl',
  'relief', 'reliefBuildUrl', 'reliefBuildKey', 'model', 'pinBack', 'modelFrontPositiveZ', 'art', 'meshDetail',
] as const
export type LayerArt = Pick<BadgeDef, (typeof LAYER_ART_FIELDS)[number]>
/** A part's pin: those, plus its HavenRelief kit (so the Relief Studio can reopen it) */
export type PartArt = LayerArt & Pick<BadgeDef, 'reliefKit' | 'reliefInfo'>
export const PART_FIELDS = [...LAYER_ART_FIELDS, 'reliefKit', 'reliefInfo'] as const

/** A pin made only for this badge (the Designer tab) */
export interface ScenePart {
  id: string
  name: string
  art: PartArt
}

/** The six animated numbers of a layer: move X/Y/Z (pin units) and turn X/Y/Z (degrees). Each has
 *  its own keys and curve, like Maya's channels (2026-12-30; before, a key held all six at once). */
export const CHANNELS = ['tx', 'ty', 'tz', 'rx', 'ry', 'rz'] as const
export type Channel = (typeof CHANNELS)[number]
export const CHANNEL_LABEL: Record<Channel, string> = { tx: 'Move X', ty: 'Move Y', tz: 'Move Z', rx: 'Turn X', ry: 'Turn Y', rz: 'Turn Z' }

/** How a curve leaves and enters a key (Maya's tangents):
 *  auto = smooth, never overshooting (flat at peaks and ends); spline = smooth through the neighbours;
 *  linear = straight to the neighbours; flat = level; step = holds until the next key;
 *  free = the handles as dragged (`in` / `out`, value per second) */
export type Tangent = 'auto' | 'spline' | 'linear' | 'flat' | 'step' | 'free'
export const TANGENTS: { id: Exclude<Tangent, 'free'>; label: string; hint: string }[] = [
  { id: 'auto', label: 'Auto', hint: 'Smooth, without overshooting — flat at peaks' },
  { id: 'spline', label: 'Spline', hint: 'Smooth through its neighbours (can overshoot)' },
  { id: 'linear', label: 'Linear', hint: 'Straight lines — a steady speed' },
  { id: 'flat', label: 'Flat', hint: 'Eases in and out of the key' },
  { id: 'step', label: 'Step', hint: 'Holds until the next key, then jumps' },
]

export interface ChanKey {
  t: number        // seconds from the start
  v: number        // the value: pin units (move) or degrees (turn)
  tan?: Tangent    // unset = auto
  in?: number      // free tangents: slope into / out of the key (value per second)
  out?: number
  broken?: boolean // free: the two handles move separately
}
export type Curves = Partial<Record<Channel, ChanKey[]>>

/** A whole-pose key — the format before channels (2026-12-29); read only to convert */
interface OldKey { t: number; pos: Vec3; rot: Vec3; ease?: 'linear' | 'smooth' | 'in' | 'out' | 'hold' }

/** The layer that is the badge's own pin */
export const SELF = 'self'

export interface SceneLayer {
  id: string
  name: string
  part: string    // SELF (the badge's own pin) or one of its parts' ids
  pos: Vec3       // where it sits while it has no keys
  rot: Vec3
  scale: number
  pivot: Vec3     // the point it turns round, in its own units (0,0,0 = its centre)
  /** Each channel's keys, sorted by t. A channel without keys stays at its still value (pos / rot). */
  curves: Curves
  hidden?: boolean
  /** A shape's metal (SHAPES): its colour and roughness; unset = the shape's own */
  look?: ShapeLook
}

export interface ShapeLook { color?: string; rough?: number }
/** The metals a shape can be in one click */
export const SHAPE_METALS: { label: string; color: string }[] = [
  { label: 'Gold', color: '#d6a646' },
  { label: 'Rose gold', color: '#e0a48c' },
  { label: 'Silver', color: '#cfd2d6' },
  { label: 'Copper', color: '#c9794c' },
  { label: 'Bronze', color: '#a8773f' },
  { label: 'Black', color: '#46474c' },
]

export type SceneLoop = 'loop' | 'pingpong' | 'once'
export const SCENE_LOOPS: { id: SceneLoop; label: string }[] = [
  { id: 'loop', label: 'Loop' },
  { id: 'pingpong', label: 'Back and forth' },
  { id: 'once', label: 'Play once' },
]

export interface PinScene {
  v: 2
  parts: ScenePart[]
  layers: SceneLayer[]
  duration: number // seconds, the length of one play
  loop: SceneLoop
}

export const MAX_SCENE_LAYERS = 8
export const MAX_SCENE_PARTS = 12
export const DEFAULT_SCENE: PinScene = { v: 2, parts: [], layers: [], duration: 6, loop: 'loop' }

const newId = () => Math.random().toString(36).slice(2, 10)

/** A new, empty part */
export function newPart(n: number): ScenePart {
  return { id: newId(), name: `Part ${n}`, art: {} as PartArt }
}

/** A new layer showing a pin (SELF or a part), a little in front of `z` */
export function newLayer(part: string, name: string, z = 0): SceneLayer {
  return { id: newId(), name, part, pos: [0, 0, z], rot: [0, 0, 0], scale: 1, pivot: [0, 0, 0], curves: {} }
}

/** Just a badge's pin fields (its own pin, as the SELF layer) */
export function pinFields(b: Partial<BadgeDef>): PartArt {
  const out = {} as Record<string, unknown>
  for (const k of PART_FIELDS) if (b[k] !== undefined) out[k] = b[k]
  return out as PartArt
}

/** A part dressed as a badge, for the Relief Studio and the 3D preview: the badge's other fields
 *  with the part's pin in place of the badge's own (never a mix of the two) */
export function partAsBadge(b: BadgeDef, p: ScenePart): BadgeDef {
  const out = { ...b } as Record<string, unknown>
  for (const k of PART_FIELDS) delete out[k]
  delete out.scene
  return { ...(out as unknown as BadgeDef), ...p.art, id: `${b.id}~${p.id}`, name: p.name, art: b.art }
}

/** Where a part is up to: its next step in the Designer */
export type PartStatus = 'art' | 'maps' | 'shape' | 'ready'
export function partStatus(a: PartArt): PartStatus {
  if (!a.imageUrl && !a.model) return 'art'
  if (a.model || a.depthMapUrl) return 'ready'
  return a.reliefKit ? 'shape' : 'maps'
}
export const PART_STATUS: Record<PartStatus, string> = {
  art: 'Needs art', maps: 'Needs 3D maps', shape: 'Needs shaping', ready: 'Ready',
}

// ── Built-in shapes: ready-made 3D pieces a layer can be instead of a pin (no art, nothing to make) ──
export const SHAPE_PREFIX = 'shape:'
export type ShapeKind = 'hinge' | 'hinge-barrel' | 'back-classic' | 'back-safety' | 'back-magnet'
export const SHAPES: { id: ShapeKind; label: string; hint: string }[] = [
  { id: 'hinge', label: 'Hinge', hint: 'A locket hinge: a barrel of knuckles with a leaf each side. Put a layer’s pivot on its barrel to swing it open.' },
  { id: 'hinge-barrel', label: 'Hinge barrel', hint: 'Just the knuckles and pin — for a hinge whose leaves are part of the art' },
  { id: 'back-classic', label: 'Clutch back', hint: 'A post and butterfly clutch — goes on the back of the pin' },
  { id: 'back-safety', label: 'Safety pin back', hint: 'A safety-pin bar — goes on the back of the pin' },
  { id: 'back-magnet', label: 'Magnet back', hint: 'A round magnet — goes on the back of the pin' },
]
/** A pin back shape (placed behind the layers when added) */
export const isBackShape = (k: ShapeKind | null) => !!k && k.startsWith('back-')
/** The shape a layer is, if it's one (its `part` is "shape:<kind>") */
export function shapeOf(part: string): ShapeKind | null {
  if (!part.startsWith(SHAPE_PREFIX)) return null
  const k = part.slice(SHAPE_PREFIX.length) as ShapeKind
  return SHAPES.some((s) => s.id === k) ? k : null
}

/** Is the badge's 3D pin made in Relief Studio ADV (its Pin Art then only the book's picture)? */
export function isLayered(b: Pick<BadgeDef, 'pinMode' | 'scene'>): boolean {
  return b.pinMode ? b.pinMode === 'layered' : !!b.scene?.layers?.length
}

/** What a layer is built from: a pin's art, a built-in shape, or nothing (its part gone or unfinished) */
export type LayerSource = { art: LayerArt } | { shape: ShapeKind; look?: ShapeLook }
export function layerSource(s: PinScene, l: SceneLayer, self: LayerArt): LayerSource | null {
  const shape = shapeOf(l.part)
  if (shape) return l.look ? { shape, look: l.look } : { shape }
  const art = layerArt(s, l, self)
  return art ? { art } : null
}

/** The badge's own pin copied into a new part, and every layer that showed it (SELF) switched to the
 *  part — before the book art changes under them (its maps stay with the part, nothing bought again) */
export function selfToPart(s: PinScene, self: PartArt, name = 'Main pin'): { scene: PinScene; part: ScenePart } {
  const part: ScenePart = { id: newId(), name, art: JSON.parse(JSON.stringify(self)) }
  return { part, scene: { ...s, parts: [...s.parts, part], layers: s.layers.map((l) => (l.part === SELF ? { ...l, part: part.id } : l)) } }
}

/** The pin a layer shows: the badge's own (`self`) or its part's; null = the part is gone or not ready */
export function layerArt(s: PinScene, l: SceneLayer, self: LayerArt): LayerArt | null {
  if (l.part === SELF) return self.imageUrl || self.model ? self : null
  const p = s.parts.find((x) => x.id === l.part)
  return p && partStatus(p.art) === 'ready' ? p.art : null
}

const v3 = (v: unknown, d: Vec3): Vec3 => (Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number') ? (v as Vec3) : d)

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const TANGENT_IDS = new Set<Tangent>(['auto', 'spline', 'linear', 'flat', 'step', 'free'])

/** A channel's keys made tidy: numbers checked, sorted, one key per time */
function cleanKeys(ks: unknown): ChanKey[] {
  if (!Array.isArray(ks)) return []
  const out: ChanKey[] = []
  for (const k of ks as Partial<ChanKey>[]) {
    if (!k || typeof k.t !== 'number' || typeof k.v !== 'number' || !Number.isFinite(k.t) || !Number.isFinite(k.v)) continue
    const c: ChanKey = { t: k.t, v: k.v }
    if (k.tan && TANGENT_IDS.has(k.tan) && k.tan !== 'auto') c.tan = k.tan
    if (c.tan === 'free') { c.in = num(k.in, 0); c.out = num(k.out, c.in); if (k.broken) c.broken = true }
    out.push(c)
  }
  out.sort((a, b) => a.t - b.t)
  return out.filter((k, i) => i === 0 || Math.abs(k.t - out[i - 1].t) > 1e-6)
}

/** Old whole-pose keys → a curve per channel (each key on all six, its ease as the tangent) */
function curvesFromOldKeys(keys: OldKey[]): Curves {
  const tan = (e: OldKey['ease']): Tangent | undefined => (e === 'linear' ? 'linear' : e === 'hold' ? 'step' : e === 'smooth' || !e ? 'flat' : undefined)
  const out: Curves = {}
  CHANNELS.forEach((c, i) => {
    const ks = keys.map((k) => { const v = i < 3 ? k.pos[i] : k.rot[i - 3]; const t = tan(k.ease); return t ? { t: k.t, v, tan: t } : { t: k.t, v } })
    if (ks.length) out[c] = cleanKeys(ks)
  })
  return out
}

/** A saved scene as the editor works on it (missing fields filled, keys sorted, old keys converted)
 *  — even with no layers */
export function sceneDraft(s?: Partial<PinScene> | { v?: number } | null): PinScene {
  const x = (s ?? {}) as Partial<PinScene>
  return {
    v: 2,
    parts: Array.isArray(x.parts) ? x.parts.map((p) => ({ ...p, art: p.art ?? ({} as PartArt) })) : [],
    duration: Math.max(0.1, Number(x.duration) || DEFAULT_SCENE.duration),
    loop: x.loop === 'pingpong' || x.loop === 'once' ? x.loop : 'loop',
    layers: (Array.isArray(x.layers) ? x.layers : []).slice(0, MAX_SCENE_LAYERS)
      .filter((l) => typeof l.part === 'string') // (layers from before parts, 2026-12-29, copied other badges — dropped)
      .map((l) => {
        const old = (l as unknown as { keys?: OldKey[] }).keys
        const raw: Curves = l.curves && typeof l.curves === 'object' ? l.curves
          : Array.isArray(old) ? curvesFromOldKeys(old.map((k) => ({ ...k, pos: v3(k.pos, [0, 0, 0]), rot: v3(k.rot, [0, 0, 0]) }))) : {}
        const curves: Curves = {}
        for (const c of CHANNELS) { const ks = cleanKeys(raw[c]); if (ks.length) curves[c] = ks }
        const { keys: _drop, ...rest } = l as SceneLayer & { keys?: unknown }
        void _drop
        return {
          ...rest,
          pos: v3(l.pos, [0, 0, 0]), rot: v3(l.rot, [0, 0, 0]), pivot: v3(l.pivot, [0, 0, 0]),
          scale: Number(l.scale) > 0 ? Number(l.scale) : 1,
          curves,
        }
      }),
  }
}

/** A saved scene as one to play: null when it has no layers (the badge shows its own pin) */
export function sceneOf(s?: Partial<PinScene> | null): PinScene | null {
  const d = sceneDraft(s)
  return d.layers.length ? d : null
}

/** Does anything move? (A scene with no keys is drawn once, like any pin.) */
export function sceneMoves(s: PinScene | null): boolean {
  return !!s && s.layers.some((l) => !l.hidden && CHANNELS.some((c) => (l.curves[c]?.length ?? 0) > 1))
}

/** Playing time → the time inside one play, as the loop setting plays it */
export function sceneTime(s: PinScene, t: number): number {
  const d = s.duration
  if (s.loop === 'once') return Math.min(Math.max(t, 0), d)
  if (s.loop === 'pingpong') { const p = ((t % (2 * d)) + 2 * d) % (2 * d); return p <= d ? p : 2 * d - p }
  return ((t % d) + d) % d
}

// ── Curves ──

/** A key's slopes into and out of it (value per second), from its tangent and its neighbours */
export function keySlopes(ks: ChanKey[], i: number): { in: number; out: number } {
  const k = ks[i], a = ks[i - 1], b = ks[i + 1]
  const tan = k.tan ?? 'auto'
  if (tan === 'free') return { in: k.in ?? 0, out: k.out ?? k.in ?? 0 }
  if (tan === 'flat' || tan === 'step') return { in: 0, out: 0 }
  const left = a ? (k.v - a.v) / Math.max(1e-6, k.t - a.t) : null
  const right = b ? (b.v - k.v) / Math.max(1e-6, b.t - k.t) : null
  if (tan === 'linear') return { in: left ?? right ?? 0, out: right ?? left ?? 0 }
  if (left === null || right === null) {
    // the ends: auto lies flat; spline follows its one neighbour
    const m = tan === 'auto' ? 0 : left ?? right ?? 0
    return { in: m, out: m }
  }
  let m = (b.v - a.v) / Math.max(1e-6, b.t - a.t)
  if (tan === 'auto') {
    // flat at a peak or a level stretch; otherwise no steeper than keeps it from overshooting
    if (left * right <= 0) m = 0
    else m = Math.sign(m) * Math.min(Math.abs(m), 3 * Math.abs(left), 3 * Math.abs(right))
  }
  return { in: m, out: m }
}

/** A curve's value at time t: before the first key the first key's value, after the last the last's;
 *  between two, the Hermite curve their slopes make (a step key holds) */
export function curveAt(ks: ChanKey[], t: number): number {
  if (t <= ks[0].t) return ks[0].v
  const n = ks.length - 1
  if (t >= ks[n].t) return ks[n].v
  let i = 0
  while (i < n - 1 && t >= ks[i + 1].t) i++
  const a = ks[i], b = ks[i + 1]
  if ((a.tan ?? 'auto') === 'step') return a.v
  const h = Math.max(1e-6, b.t - a.t), s = (t - a.t) / h
  const m0 = keySlopes(ks, i).out * h, m1 = keySlopes(ks, i + 1).in * h
  const s2 = s * s, s3 = s2 * s
  return (2 * s3 - 3 * s2 + 1) * a.v + (s3 - 2 * s2 + s) * m0 + (-2 * s3 + 3 * s2) * b.v + (s3 - s2) * m1
}

/** A channel's still value (when it has no keys) */
export const stillValue = (l: SceneLayer, c: Channel) => { const i = CHANNELS.indexOf(c); return i < 3 ? l.pos[i] : l.rot[i - 3] }

/** One channel's value at time t */
export function channelAt(l: SceneLayer, c: Channel, t: number): number {
  const ks = l.curves[c]
  return ks?.length ? curveAt(ks, t) : stillValue(l, c)
}

/** Where a layer is at time t (inside one play), every channel from its own curve */
export function sampleLayer(l: SceneLayer, t: number): { pos: Vec3; rot: Vec3 } {
  const v = CHANNELS.map((c) => channelAt(l, c, t))
  return { pos: [v[0], v[1], v[2]], rot: [v[3], v[4], v[5]] }
}

const SAME_T = 1e-4 // keys this close are at the same time (keys may sit between frames: a typed time)
/** The index of a channel's key at time t, or -1 */
export function chanKeyAt(l: SceneLayer, c: Channel, t: number): number {
  return l.curves[c]?.findIndex((k) => Math.abs(k.t - t) < SAME_T) ?? -1
}
/** Every time any of a layer's channels has a key (sorted) */
export function keyTimes(l: SceneLayer, channels: readonly Channel[] = CHANNELS): number[] {
  const ts = channels.flatMap((c) => (l.curves[c] ?? []).map((k) => k.t)).sort((a, b) => a - b)
  return ts.filter((t, i) => i === 0 || t - ts[i - 1] > 1e-6)
}
export const isAnimated = (l: SceneLayer, c: Channel) => (l.curves[c]?.length ?? 0) > 0

/** A curve with a key set at t (changed if there is one, else added — its tangent auto) */
function withKey(ks: ChanKey[] | undefined, t: number, v: number): ChanKey[] {
  const list = ks ?? []
  const i = list.findIndex((k) => Math.abs(k.t - t) < SAME_T)
  if (i >= 0) return list.map((k, j) => (j === i ? { ...k, v } : k))
  return [...list, { t, v }].sort((a, b) => a.t - b.t)
}

/** Set channels to values at time t (the handle, the number boxes): a channel with keys gets a key
 *  there (auto-key); one without just changes its still value */
export function setChannels(l: SceneLayer, t: number, vals: Partial<Record<Channel, number>>): SceneLayer {
  const curves: Curves = { ...l.curves }
  const pos = [...l.pos] as Vec3, rot = [...l.rot] as Vec3
  for (const c of CHANNELS) {
    const v = vals[c]
    if (v === undefined) continue
    if (curves[c]?.length) { if (Math.abs(curveAt(curves[c]!, t) - v) > 1e-9 || chanKeyAt(l, c, t) >= 0) curves[c] = withKey(curves[c], t, v) }
    else { const i = CHANNELS.indexOf(c); if (i < 3) pos[i] = v; else rot[i - 3] = v }
  }
  return { ...l, pos, rot, curves }
}
/** setChannels from a whole place (pos + rot) */
export function placeAt(l: SceneLayer, t: number, pos: Vec3, rot: Vec3): SceneLayer {
  const vals: Partial<Record<Channel, number>> = {}
  const now = sampleLayer(l, t)
  CHANNELS.forEach((c, i) => { const v = i < 3 ? pos[i] : rot[i - 3]; const was = i < 3 ? now.pos[i] : now.rot[i - 3]; if (Math.abs(v - was) > 1e-9) vals[c] = v })
  return setChannels(l, t, vals)
}

/** Key channels at time t where they are now (S keys all six) */
export function keyChannels(l: SceneLayer, t: number, channels: readonly Channel[] = CHANNELS): SceneLayer {
  const curves: Curves = { ...l.curves }
  for (const c of channels) curves[c] = withKey(curves[c], t, channelAt(l, c, t))
  return { ...l, curves }
}

/** Take channels' keys at time t away. A channel left with no keys stays where it was at t. */
export function unkeyChannels(l: SceneLayer, t: number, channels: readonly Channel[] = CHANNELS): SceneLayer {
  const curves: Curves = { ...l.curves }
  const pos = [...l.pos] as Vec3, rot = [...l.rot] as Vec3
  for (const c of channels) {
    const ks = curves[c]
    if (!ks) continue
    const left = ks.filter((k) => Math.abs(k.t - t) >= SAME_T)
    if (left.length) { curves[c] = left; continue }
    const i = CHANNELS.indexOf(c), v = curveAt(ks, t)
    if (i < 3) pos[i] = v; else rot[i - 3] = v
    delete curves[c]
  }
  return { ...l, pos, rot, curves }
}

/** Move every key at time `from` (on these channels) to `to` — refused (unchanged) if one would land
 *  on another key */
export function moveKeysInTime(l: SceneLayer, from: number, to: number, channels: readonly Channel[] = CHANNELS): SceneLayer {
  for (const c of channels) {
    const ks = l.curves[c] ?? []
    if (ks.some((k) => Math.abs(k.t - from) < SAME_T) && ks.some((k) => Math.abs(k.t - to) < SAME_T && Math.abs(k.t - from) >= SAME_T)) return l
  }
  const curves: Curves = { ...l.curves }
  for (const c of channels) {
    const ks = curves[c]
    if (ks) curves[c] = ks.map((k) => (Math.abs(k.t - from) < SAME_T ? { ...k, t: to } : k)).sort((a, b) => a.t - b.t)
  }
  return { ...l, curves }
}

/** A key, named by its channel and time (selections in the timeline and the Graph Editor) */
export interface KeyRef { c: Channel; t: number }
const isRef = (r: KeyRef, c: Channel, k: ChanKey) => r.c === c && Math.abs(r.t - k.t) < 1e-6

/** Set the tangent of some keys (free keeps their current slopes, so the curve doesn't jump) */
export function setTangent(l: SceneLayer, refs: KeyRef[], tan: Tangent | 'break' | 'unify'): SceneLayer {
  const curves: Curves = { ...l.curves }
  for (const c of CHANNELS) {
    const ks = curves[c]
    if (!ks || !refs.some((r) => r.c === c)) continue
    curves[c] = ks.map((k, i) => {
      if (!refs.some((r) => isRef(r, c, k))) return k
      if (tan === 'break' || tan === 'unify') {
        const s = keySlopes(ks, i)
        return tan === 'break' ? { ...k, tan: 'free' as const, in: s.in, out: s.out, broken: true } : { ...k, tan: 'free' as const, in: s.out, out: s.out, broken: undefined }
      }
      const { in: _i, out: _o, broken: _b, ...rest } = k
      void _i; void _o; void _b
      return tan === 'auto' ? { t: rest.t, v: rest.v } : { ...rest, tan }
    })
  }
  return { ...l, curves }
}

/** Delete some keys (a channel left with none keeps the value it had at its last key) */
export function deleteKeys(l: SceneLayer, refs: KeyRef[]): SceneLayer {
  let out = l
  for (const r of refs) out = unkeyChannels(out, r.t, [r.c])
  return out
}

/** One-click motions (the Animate tab's Quick motion): keys on one channel across one play, made
 *  from where the layer is at the start — editable like any keys afterwards */
export type QuickMotion = 'spin' | 'flip' | 'sway' | 'bob'
export const QUICK_MOTIONS: { id: QuickMotion; label: string; hint: string; channel: Channel }[] = [
  { id: 'spin', label: 'Spin', hint: 'One whole turn on its face (Turn Z), steady — a gear', channel: 'rz' },
  { id: 'flip', label: 'Flip', hint: 'One whole turn round its upright (Turn Y), steady', channel: 'ry' },
  { id: 'sway', label: 'Sway', hint: 'Rocks side to side (Turn Z ±8°), easing', channel: 'rz' },
  { id: 'bob', label: 'Bob', hint: 'Floats up and down a little (Move Y), easing', channel: 'ty' },
]
export function quickMotion(l: SceneLayer, kind: QuickMotion, duration: number): SceneLayer {
  const m = QUICK_MOTIONS.find((x) => x.id === kind)!
  const v0 = channelAt(l, m.channel, 0)
  const d = Math.round(duration * 24) / 24, half = Math.round((duration / 2) * 24) / 24
  const ks: ChanKey[] =
    kind === 'spin' ? [{ t: 0, v: v0, tan: 'linear' }, { t: d, v: v0 - 360, tan: 'linear' }]
    : kind === 'flip' ? [{ t: 0, v: v0, tan: 'linear' }, { t: d, v: v0 + 360, tan: 'linear' }]
    : kind === 'sway' ? [{ t: 0, v: v0 - 8, tan: 'flat' }, { t: half, v: v0 + 8, tan: 'flat' }, { t: d, v: v0 - 8, tan: 'flat' }]
    : [{ t: 0, v: v0, tan: 'flat' }, { t: half, v: v0 + 0.04, tan: 'flat' }, { t: d, v: v0, tan: 'flat' }]
  return { ...l, curves: { ...l.curves, [m.channel]: ks } }
}

/** The key times of a layer before / after t (for the timeline's previous / next key) */
export function nextKeyTime(l: SceneLayer | null, layers: SceneLayer[], t: number, dir: 1 | -1): number | null {
  const times = (l ? [l] : layers).flatMap((x) => keyTimes(x))
  const pick = dir > 0 ? times.filter((x) => x > t + 1e-4).sort((a, b) => a - b)[0] : times.filter((x) => x < t - 1e-4).sort((a, b) => b - a)[0]
  return pick ?? null
}
