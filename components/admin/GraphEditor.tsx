'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Maximize2, Trash2, Unlink, Link2, Scaling } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  CHANNELS, CHANNEL_LABEL, TANGENTS, channelAt, deleteKeys, isAnimated, keySlopes, setTangent,
  type Channel, type ChanKey, type Curves, type KeyRef, type SceneLayer, type Tangent,
} from '@/lib/pinScene'

// The Graph Editor of Relief Studio ADV's Animate tab (staff only), after Maya's: each channel of the
// picked layer as a curve over time. Select keys (click, Shift-click, drag a box), drag them in time
// and value, drag their tangent handles, set tangents, type a key's exact time / value.

export const FPS = 24 // frames a second (film rate, 2026-12-30; keys are stored in seconds, so older ones keep their times)
export const snapT = (t: number) => Math.round(t * FPS) / FPS

export const CHANNEL_COLOUR: Record<Channel, string> = {
  tx: '#ef4444', ty: '#22c55e', tz: '#3b82f6', rx: '#f472b6', ry: '#a3e635', rz: '#22d3ee',
}

const RULER = 18      // px: the time ruler along the top (scrubs)
const HIT = 7         // px: how near a key or handle counts as on it
const HANDLE = 44     // px: tangent handle length on screen

interface View { t0: number; t1: number; v0: number; v1: number }
interface Norm { mid: number; half: number }

type Drag =
  | { kind: 'scrub' }
  | { kind: 'pan'; x: number; y: number; view: View }
  | { kind: 'box'; x0: number; y0: number; x1: number; y1: number; add: boolean }
  | { kind: 'move'; x: number; y: number; snap: Curves; refs: KeyRef[]; moved: boolean }
  | { kind: 'tangent'; c: Channel; t: number; side: 'in' | 'out' }

/** Round numbers for grid lines: 1, 2, 5 × 10ⁿ near `raw` */
function niceStep(raw: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1e-9))))
  const f = raw / p
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p
}

export default function GraphEditor({ layer, duration, time, sel, onSel, onTime, onLayer }: {
  layer: SceneLayer
  duration: number
  time: number
  sel: KeyRef[]
  onSel: (refs: KeyRef[]) => void
  onTime: (t: number) => void
  onLayer: (fn: (l: SceneLayer) => SceneLayer) => void
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 600, h: 240 })
  const [solo, setSolo] = useState<Channel[] | null>(null) // null: the animated channels (all, if none)
  const [normalize, setNormalize] = useState(false)
  const [view, setView] = useState<View | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  dragRef.current = drag

  const animated = CHANNELS.filter((c) => isAnimated(layer, c))
  const shown: Channel[] = solo ?? (animated.length ? animated : [...CHANNELS])

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: Math.max(50, el.clientWidth), h: Math.max(50, el.clientHeight) }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // each channel's scale when normalized: its own range to −1 … 1
  const norms = useMemo(() => {
    const out = {} as Record<Channel, Norm>
    for (const c of CHANNELS) {
      const ks = layer.curves[c]
      let lo = Infinity, hi = -Infinity
      if (ks?.length) {
        const a = ks[0].t, b = ks[ks.length - 1].t
        for (let i = 0; i <= 200; i++) { const v = channelAt(layer, c, a + ((b - a) * i) / 200); lo = Math.min(lo, v); hi = Math.max(hi, v) }
      } else { lo = hi = channelAt(layer, c, 0) }
      out[c] = { mid: (lo + hi) / 2, half: Math.max((hi - lo) / 2, 1e-6) === 1e-6 ? 1 : (hi - lo) / 2 }
    }
    return out
  }, [layer])
  const disp = (c: Channel, v: number) => (normalize ? (v - norms[c].mid) / norms[c].half : v)
  const valScale = (c: Channel) => (normalize ? norms[c].half : 1)

  /** The view that fits the shown curves (and the play's length) */
  function fit(only?: KeyRef[]): View {
    let t0 = 0, t1 = duration, lo = Infinity, hi = -Infinity
    const chans = only?.length ? Array.from(new Set(only.map((r) => r.c))) : shown
    if (only?.length) { t0 = Math.min(...only.map((r) => r.t)); t1 = Math.max(...only.map((r) => r.t)) }
    for (const c of chans) {
      const ks = layer.curves[c]
      if (!only?.length && ks?.length) { t0 = Math.min(t0, ks[0].t); t1 = Math.max(t1, ks[ks.length - 1].t) }
      const a = t0, b = t1
      for (let i = 0; i <= 120; i++) { const v = disp(c, channelAt(layer, c, a + ((b - a) * i) / 120)); lo = Math.min(lo, v); hi = Math.max(hi, v) }
    }
    if (!Number.isFinite(lo)) { lo = -1; hi = 1 }
    if (hi - lo < 1e-6) { const pad = Math.max(Math.abs(lo) * 0.2, chans.some((c) => c[0] === 'r') && !normalize ? 10 : 0.1); lo -= pad; hi += pad }
    if (t1 - t0 < 1e-6) { t0 -= 0.5; t1 += 0.5 }
    const tp = (t1 - t0) * 0.05, vp = (hi - lo) * 0.14
    return { t0: t0 - tp, t1: t1 + tp, v0: lo - vp, v1: hi + vp }
  }
  // fit when the layer, the shown channels or normalize change
  const fitKey = `${layer.id}|${shown.join()}|${normalize}`
  const lastFit = useRef('')
  useEffect(() => {
    if (lastFit.current === fitKey) return
    lastFit.current = fitKey
    setView(fit())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey])

  const v = view ?? fit()
  const W = size.w, H = size.h
  const plotH = H - RULER
  const X = (t: number) => ((t - v.t0) / (v.t1 - v.t0)) * W
  const Y = (d: number) => RULER + plotH - ((d - v.v0) / (v.v1 - v.v0)) * plotH
  const T = (x: number) => v.t0 + (x / W) * (v.t1 - v.t0)
  const D = (y: number) => v.v0 + ((RULER + plotH - y) / plotH) * (v.v1 - v.v0)
  const pxPerSec = W / (v.t1 - v.t0), pxPerVal = plotH / (v.v1 - v.v0)

  const isSel = (c: Channel, k: ChanKey) => sel.some((r) => r.c === c && Math.abs(r.t - k.t) < 1e-6)

  /** Where a key's tangent handles are on screen */
  function handles(c: Channel, ks: ChanKey[], i: number) {
    const s = keySlopes(ks, i)
    const k = ks[i]
    const px = X(k.t), py = Y(disp(c, k.v))
    const dir = (m: number) => { const dx = pxPerSec, dy = -(m / valScale(c)) * pxPerVal; const n = Math.hypot(dx, dy) || 1; return [(dx / n) * HANDLE, (dy / n) * HANDLE] }
    const [ix, iy] = dir(s.in), [ox, oy] = dir(s.out)
    const first = i === 0, last = i === ks.length - 1, step = (k.tan ?? 'auto') === 'step'
    return { px, py, in: first ? null : { x: px - ix, y: py - iy }, out: last || step ? null : { x: px + ox, y: py + oy } }
  }

  function local(e: React.PointerEvent | React.WheelEvent | React.MouseEvent) {
    const r = wrap.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  function hitKey(x: number, y: number): KeyRef | null {
    let best: KeyRef | null = null, bd = HIT
    for (const c of shown) for (const k of layer.curves[c] ?? []) {
      const d = Math.hypot(X(k.t) - x, Y(disp(c, k.v)) - y)
      if (d <= bd) { bd = d; best = { c, t: k.t } }
    }
    return best
  }
  function hitHandle(x: number, y: number): { c: Channel; t: number; side: 'in' | 'out' } | null {
    for (const r of sel) {
      if (!shown.includes(r.c)) continue
      const ks = layer.curves[r.c] ?? []
      const i = ks.findIndex((k) => Math.abs(k.t - r.t) < 1e-6)
      if (i < 0) continue
      const h = handles(r.c, ks, i)
      if (h.out && Math.hypot(h.out.x - x, h.out.y - y) <= HIT) return { c: r.c, t: r.t, side: 'out' }
      if (h.in && Math.hypot(h.in.x - x, h.in.y - y) <= HIT) return { c: r.c, t: r.t, side: 'in' }
    }
    return null
  }

  /** Moved keys: from the curves when the drag began, every selected key by dt / dv (display units) */
  function moved(snap: Curves, refs: KeyRef[], dt: number, dv: number): Curves {
    const out: Curves = { ...snap }
    for (const c of CHANNELS) {
      const ks = snap[c]
      if (!ks || !refs.some((r) => r.c === c)) continue
      const mine = (k: ChanKey) => refs.some((r) => r.c === c && Math.abs(r.t - k.t) < 1e-6)
      const moving = ks.filter(mine).map((k) => ({ ...k, t: Math.max(0, snapT(k.t + dt)), v: k.v + dv * valScale(c) }))
      const staying = ks.filter((k) => !mine(k) && !moving.some((m) => Math.abs(m.t - k.t) < 1e-6))
      out[c] = [...staying, ...moving].sort((a, b) => a.t - b.t)
    }
    return out
  }

  function onDown(e: React.PointerEvent) {
    const { x, y } = local(e)
    wrap.current!.focus({ preventScroll: true })
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    if (e.button === 1 || e.button === 2 || e.altKey) return setDrag({ kind: 'pan', x, y, view: v })
    if (y < RULER) { onTime(Math.min(duration, Math.max(0, snapT(T(x))))); return setDrag({ kind: 'scrub' }) }
    const h = hitHandle(x, y)
    if (h) return setDrag({ kind: 'tangent', ...h })
    const k = hitKey(x, y)
    if (k) {
      const already = sel.some((r) => r.c === k.c && Math.abs(r.t - k.t) < 1e-6)
      let refs = sel
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        refs = already ? sel.filter((r) => !(r.c === k.c && Math.abs(r.t - k.t) < 1e-6)) : [...sel, k]
        onSel(refs)
        if (already) return
      } else if (!already) { refs = [k]; onSel(refs) }
      return setDrag({ kind: 'move', x, y, snap: layer.curves, refs, moved: false })
    }
    setDrag({ kind: 'box', x0: x, y0: y, x1: x, y1: y, add: e.shiftKey || e.metaKey || e.ctrlKey })
  }

  function onMove(e: React.PointerEvent) {
    const g = dragRef.current
    if (!g) return
    const { x, y } = local(e)
    if (g.kind === 'scrub') onTime(Math.min(duration, Math.max(0, snapT(T(x)))))
    else if (g.kind === 'pan') {
      const dt = ((x - g.x) / W) * (g.view.t1 - g.view.t0), dv = ((y - g.y) / plotH) * (g.view.v1 - g.view.v0)
      setView({ t0: g.view.t0 - dt, t1: g.view.t1 - dt, v0: g.view.v0 + dv, v1: g.view.v1 + dv })
    } else if (g.kind === 'box') setDrag({ ...g, x1: x, y1: y })
    else if (g.kind === 'move') {
      let dx = x - g.x, dy = y - g.y
      if (!g.moved && Math.hypot(dx, dy) < 3) return
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0 }
      const dt = dx / pxPerSec, dv = -dy / pxPerVal
      const sdt = snapT(dt)
      onLayer((l) => ({ ...l, curves: moved(g.snap, g.refs, dt, dv) }))
      onSel(g.refs.map((r) => ({ c: r.c, t: Math.max(0, snapT(r.t + sdt)) })))
      if (!g.moved) setDrag({ ...g, moved: true })
    } else if (g.kind === 'tangent') {
      const ks = layer.curves[g.c] ?? []
      const i = ks.findIndex((k) => Math.abs(k.t - g.t) < 1e-6)
      if (i < 0) return
      const k = ks[i]
      let dx = x - X(k.t)
      const dy = y - Y(disp(g.c, k.v))
      // a handle stays on its own side of the key
      if (g.side === 'out') dx = Math.max(dx, 2); else dx = Math.min(dx, -2)
      const slope = (-dy / pxPerVal) * valScale(g.c) / (dx / pxPerSec)
      onLayer((l) => {
        const cur = l.curves[g.c]
        if (!cur) return l
        return {
          ...l, curves: {
            ...l.curves, [g.c]: cur.map((kk, j) => {
              if (j !== i) return kk
              const s = keySlopes(cur, j)
              const both = !kk.broken
              return { ...kk, tan: 'free' as Tangent, in: g.side === 'in' || both ? slope : s.in, out: g.side === 'out' || both ? slope : s.out }
            }),
          },
        }
      })
    }
  }

  function onUp() {
    const g = dragRef.current
    if (g?.kind === 'box') {
      const [xa, xb] = [Math.min(g.x0, g.x1), Math.max(g.x0, g.x1)], [ya, yb] = [Math.min(g.y0, g.y1), Math.max(g.y0, g.y1)]
      const inside: KeyRef[] = []
      if (xb - xa > 2 || yb - ya > 2) {
        for (const c of shown) for (const k of layer.curves[c] ?? []) {
          const px = X(k.t), py = Y(disp(c, k.v))
          if (px >= xa && px <= xb && py >= ya && py <= yb) inside.push({ c, t: k.t })
        }
      }
      onSel(g.add ? [...sel, ...inside.filter((r) => !sel.some((s) => s.c === r.c && Math.abs(s.t - r.t) < 1e-6))] : inside)
    }
    setDrag(null)
  }

  function onWheel(e: React.WheelEvent) {
    const { x, y } = local(e)
    const f = Math.exp(e.deltaY * 0.0015)
    const ta = T(x), va = D(y)
    const zt = !e.altKey, zv = !e.shiftKey
    setView({
      t0: zt ? ta - (ta - v.t0) * f : v.t0, t1: zt ? ta + (v.t1 - ta) * f : v.t1,
      v0: zv ? va - (va - v.v0) * f : v.v0, v1: zv ? va + (v.v1 - va) * f : v.v1,
    })
  }

  /** Double-click on (or near) a curve adds a key there */
  function onDouble(e: React.MouseEvent) {
    const { x, y } = local(e)
    if (y < RULER) return
    const t = Math.max(0, snapT(T(x)))
    let best: Channel | null = shown.length === 1 ? shown[0] : null, bd = 10
    for (const c of shown) { const d = Math.abs(Y(disp(c, channelAt(layer, c, t))) - y); if (d < bd) { bd = d; best = c } }
    if (!best) return
    const c = best
    onLayer((l) => {
      const ks = l.curves[c] ?? []
      if (ks.some((k) => Math.abs(k.t - t) < 1e-6)) return l
      const val = channelAt(l, c, t)
      return { ...l, curves: { ...l.curves, [c]: [...ks, { t, v: val }].sort((a, b) => a.t - b.t) } }
    })
    onSel([{ c, t }])
  }

  function onKey(e: React.KeyboardEvent) {
    const typing = e.target instanceof HTMLInputElement
    if (typing) return
    if (e.key === 'f' || e.key === 'F') { e.preventDefault(); e.stopPropagation(); setView(fit(sel.length > 1 ? sel : undefined)) }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) { e.preventDefault(); e.stopPropagation(); onLayer((l) => deleteKeys(l, sel)); onSel([]) }
    else if ((e.metaKey || e.ctrlKey) && e.key === 'a') { e.preventDefault(); onSel(shown.flatMap((c) => (layer.curves[c] ?? []).map((k) => ({ c, t: k.t })))) }
  }

  // ── drawing ──
  const tStep = niceStep((v.t1 - v.t0) / Math.max(1, W / 70))
  const vStep = niceStep((v.v1 - v.v0) / Math.max(1, plotH / 36))
  const tTicks: number[] = []
  for (let t = Math.ceil(v.t0 / tStep) * tStep; t <= v.t1; t += tStep) tTicks.push(Number(t.toFixed(6)))
  const vTicks: number[] = []
  for (let d = Math.ceil(v.v0 / vStep) * vStep; d <= v.v1; d += vStep) vTicks.push(Number(d.toFixed(6)))
  const fmt = (n: number, step: number) => (step >= 1 ? n.toFixed(0) : n.toFixed(Math.min(4, Math.ceil(-Math.log10(step)))))

  function curvePath(c: Channel): { main: string; ends: string } {
    const ks = layer.curves[c]
    const pts = (a: number, b: number) => {
      const xs: string[] = []
      const xa = Math.max(0, X(a)), xb = Math.min(W, X(b))
      for (let px = xa; px <= xb + 0.01; px += 2) xs.push(`${px.toFixed(1)},${Y(disp(c, channelAt(layer, c, T(px)))).toFixed(1)}`)
      return xs.length ? 'M' + xs.join('L') : ''
    }
    if (!ks?.length) return { main: '', ends: pts(v.t0, v.t1) }
    const a = ks[0].t, b = ks[ks.length - 1].t
    return { main: pts(a, b), ends: [pts(v.t0, a), pts(b, v.t1)].join(' ') }
  }

  const one = sel.length === 1 ? sel[0] : null
  const oneKey = one ? layer.curves[one.c]?.find((k) => Math.abs(k.t - one.t) < 1e-6) : undefined
  const selTan = (() => {
    const tans = sel.map((r) => layer.curves[r.c]?.find((k) => Math.abs(k.t - r.t) < 1e-6)?.tan ?? 'auto')
    return tans.length && tans.every((x) => x === tans[0]) ? tans[0] : null
  })()
  const anyBroken = sel.some((r) => layer.curves[r.c]?.find((k) => Math.abs(k.t - r.t) < 1e-6)?.broken)

  return (
    <div className="flex h-full min-h-0">
      {/* channels */}
      <div className="w-44 shrink-0 border-r border-slate-800 flex flex-col py-1.5 overflow-y-auto">
        <div className="flex items-center px-3 pb-1">
          <span className="text-[0.625rem] font-bold uppercase tracking-wider text-slate-500">Channels</span>
          {solo && <button onClick={() => setSolo(null)} className="ml-auto text-[0.625rem] text-amber-800 hover:underline">Animated</button>}
        </div>
        {CHANNELS.map((c) => {
          const on = shown.includes(c)
          const n = layer.curves[c]?.length ?? 0
          return (
            <button key={c} title="Click: show only this · Shift/⌘-click: add or take away"
              onClick={(e) => {
                if (e.shiftKey || e.metaKey || e.ctrlKey) { const base = shown; setSolo(base.includes(c) ? base.filter((x) => x !== c) : [...base, c]) }
                else setSolo([c])
              }}
              className={cn('flex items-center gap-2 px-3 py-1 text-xs text-left', on ? 'text-ink' : 'text-slate-500 hover:text-ink', on && 'bg-amber-500/10')}>
              <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: on ? CHANNEL_COLOUR[c] : 'transparent', border: `1.5px solid ${CHANNEL_COLOUR[c]}` }} />
              <span className="flex-1">{CHANNEL_LABEL[c]}</span>
              {n > 0 && <span className="text-[0.5625rem] text-slate-500 tabular-nums">{n}</span>}
            </button>
          )
        })}
        <p className="mt-auto px-3 pt-2 text-[0.5625rem] leading-snug text-slate-500">
          Drag keys · Shift locks the direction · drag a box to select · double-click a curve to add a key · F frames · Del deletes · scroll zooms (Shift: time, Alt: value) · Alt-drag pans
        </p>
      </div>

      <div className="flex-1 min-w-0 flex flex-col">
        {/* tools */}
        <div className="shrink-0 flex items-center gap-1.5 px-2 py-1 border-b border-slate-800 text-xs">
          <div className="flex rounded-md bg-slate-950 border border-slate-800 p-0.5">
            {TANGENTS.map((o) => (
              <button key={o.id} title={`${o.label} — ${o.hint}`} disabled={!sel.length}
                onClick={() => onLayer((l) => setTangent(l, sel, o.id))}
                className={cn('px-2 py-0.5 rounded text-[0.6875rem] font-semibold disabled:opacity-35', selTan === o.id ? 'bg-amber-500 text-black' : 'text-slate-400 hover:text-ink')}>{o.label}</button>
            ))}
          </div>
          <button title={anyBroken ? 'Unify: the two handles move together' : 'Break: move each handle on its own'} disabled={!sel.length}
            onClick={() => onLayer((l) => setTangent(l, sel, anyBroken ? 'unify' : 'break'))}
            className={cn('flex items-center gap-1 px-2 py-1 rounded-md border border-slate-800 disabled:opacity-35', anyBroken ? 'text-amber-800' : 'text-slate-400 hover:text-ink')}>
            {anyBroken ? <Link2 size={12} /> : <Unlink size={12} />}{anyBroken ? 'Unify' : 'Break'}
          </button>
          {selTan === 'free' && <span className="text-[0.625rem] text-slate-500">Free (handles moved)</span>}
          <div className="w-px h-4 bg-slate-800 mx-1" />
          {oneKey && one ? (
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-sm" style={{ background: CHANNEL_COLOUR[one.c] }} />
              <span className="text-slate-500">{CHANNEL_LABEL[one.c]}</span>
              <label className="flex items-center gap-1 text-slate-500">Time
                <span className="w-14 rounded border border-slate-800 bg-slate-950"><NumberBox value={Number(oneKey.t.toFixed(3))} step={1 / FPS}
                  onChange={(n) => {
                    const to = Math.max(0, Math.round(n * 1e5) / 1e5) // typed: may be between frames
                    if ((layer.curves[one.c] ?? []).some((k) => Math.abs(k.t - to) < 1e-6 && Math.abs(k.t - one.t) > 1e-6)) return
                    onLayer((l) => ({ ...l, curves: { ...l.curves, [one.c]: (l.curves[one.c] ?? []).map((k) => (Math.abs(k.t - one.t) < 1e-6 ? { ...k, t: to } : k)).sort((a, b) => a.t - b.t) } }))
                    onSel([{ c: one.c, t: to }])
                  }} /></span>s
              </label>
              <label className="flex items-center gap-1 text-slate-500">Value
                <span className="w-16 rounded border border-slate-800 bg-slate-950"><NumberBox value={Number(oneKey.v.toFixed(one.c[0] === 'r' ? 2 : 4))} step={one.c[0] === 'r' ? 1 : 0.005}
                  onChange={(n) => onLayer((l) => ({ ...l, curves: { ...l.curves, [one.c]: (l.curves[one.c] ?? []).map((k) => (Math.abs(k.t - one.t) < 1e-6 ? { ...k, v: n } : k)) } }))} /></span>
                {one.c[0] === 'r' ? '°' : ''}
              </label>
            </div>
          ) : <span className="text-[0.625rem] text-slate-500">{sel.length ? `${sel.length} keys selected` : 'No keys selected'}</span>}
          <div className="flex-1" />
          <button onClick={() => setNormalize((n) => !n)} title="Show every curve in its own range, −1 to 1 (for move and turn together)"
            className={cn('flex items-center gap-1 px-2 py-1 rounded-md border border-slate-800', normalize ? 'bg-amber-500 text-black border-amber-600' : 'text-slate-400 hover:text-ink')}><Scaling size={12} />Normalize</button>
          <button onClick={() => setView(fit(sel.length > 1 ? sel : undefined))} title="Frame (F): the curves, or the selected keys" className="flex items-center gap-1 px-2 py-1 rounded-md border border-slate-800 text-slate-400 hover:text-ink"><Maximize2 size={12} />Frame</button>
          <button onClick={() => { onLayer((l) => deleteKeys(l, sel)); onSel([]) }} disabled={!sel.length} title="Delete the selected keys (Del)" className="p-1.5 rounded-md border border-slate-800 text-slate-400 hover:text-red-600 disabled:opacity-35"><Trash2 size={12} /></button>
        </div>

        {/* the graph */}
        <div ref={wrap} tabIndex={0} data-graph
          className={cn('relative flex-1 min-h-0 bg-[#1a1714] outline-none overflow-hidden', drag?.kind === 'pan' ? 'cursor-grabbing' : 'cursor-default')}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          onWheel={onWheel} onDoubleClick={onDouble} onKeyDown={onKey} onContextMenu={(e) => e.preventDefault()}>
          <svg width={W} height={H} className="absolute inset-0 select-none">
            {/* outside the play: darker */}
            <rect x={0} y={RULER} width={Math.max(0, X(0))} height={plotH} fill="rgba(0,0,0,0.35)" />
            <rect x={X(duration)} y={RULER} width={Math.max(0, W - X(duration))} height={plotH} fill="rgba(0,0,0,0.35)" />
            {/* grid */}
            {vTicks.map((d) => (
              <g key={`v${d}`}>
                <line x1={0} x2={W} y1={Y(d)} y2={Y(d)} stroke={Math.abs(d) < 1e-9 ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.06)'} />
                <text x={4} y={Y(d) - 3} fontSize={9} fill="rgba(255,255,255,0.35)">{fmt(d, vStep)}</text>
              </g>
            ))}
            {tTicks.map((t) => <line key={`t${t}`} x1={X(t)} x2={X(t)} y1={RULER} y2={H} stroke="rgba(255,255,255,0.06)" />)}
            {/* ruler */}
            <rect x={0} y={0} width={W} height={RULER} fill="rgba(255,255,255,0.05)" />
            {tTicks.map((t) => (
              <g key={`r${t}`}>
                <line x1={X(t)} x2={X(t)} y1={RULER - 5} y2={RULER} stroke="rgba(255,255,255,0.3)" />
                <text x={X(t) + 3} y={11} fontSize={9} fill="rgba(255,255,255,0.45)">{fmt(t, tStep)}s</text>
              </g>
            ))}
            {/* curves */}
            {shown.map((c) => {
              const p = curvePath(c)
              return (
                <g key={c}>
                  {p.ends && <path d={p.ends} fill="none" stroke={CHANNEL_COLOUR[c]} strokeOpacity={0.45} strokeWidth={1.25} strokeDasharray="3 4" />}
                  {p.main && <path d={p.main} fill="none" stroke={CHANNEL_COLOUR[c]} strokeWidth={1.75} />}
                </g>
              )
            })}
            {/* tangent handles of the selected keys */}
            {sel.map((r) => {
              if (!shown.includes(r.c)) return null
              const ks = layer.curves[r.c] ?? []
              const i = ks.findIndex((k) => Math.abs(k.t - r.t) < 1e-6)
              if (i < 0) return null
              const h = handles(r.c, ks, i)
              const col = ks[i].broken ? '#fbbf24' : '#e5e7eb'
              return (
                <g key={`h${r.c}${r.t}`}>
                  {h.in && <><line x1={h.px} y1={h.py} x2={h.in.x} y2={h.in.y} stroke={col} strokeOpacity={0.7} /><circle cx={h.in.x} cy={h.in.y} r={3.5} fill="#1a1714" stroke={col} strokeWidth={1.5} /></>}
                  {h.out && <><line x1={h.px} y1={h.py} x2={h.out.x} y2={h.out.y} stroke={col} strokeOpacity={0.7} /><circle cx={h.out.x} cy={h.out.y} r={3.5} fill="#1a1714" stroke={col} strokeWidth={1.5} /></>}
                </g>
              )
            })}
            {/* keys */}
            {shown.map((c) => (layer.curves[c] ?? []).map((k) => {
              const on = isSel(c, k)
              const px = X(k.t), py = Y(disp(c, k.v))
              return on
                ? <rect key={`k${c}${k.t}`} x={px - 4.5} y={py - 4.5} width={9} height={9} fill="#fde047" stroke="#1a1714" strokeWidth={1.5} />
                : <rect key={`k${c}${k.t}`} x={px - 3.5} y={py - 3.5} width={7} height={7} fill="#1a1714" stroke={CHANNEL_COLOUR[c]} strokeWidth={1.75} />
            }))}
            {/* playhead */}
            <line x1={X(time)} x2={X(time)} y1={0} y2={H} stroke="#f59e0b" strokeWidth={1.5} />
            <rect x={X(time) - 15} y={1} width={30} height={RULER - 3} rx={3} fill="#f59e0b" />
            <text x={X(time)} y={12} fontSize={9} fontWeight={700} fill="#000" textAnchor="middle">{time.toFixed(2)}</text>
            {/* box select */}
            {drag?.kind === 'box' && (
              <rect x={Math.min(drag.x0, drag.x1)} y={Math.min(drag.y0, drag.y1)} width={Math.abs(drag.x1 - drag.x0)} height={Math.abs(drag.y1 - drag.y0)}
                fill="rgba(245,158,11,0.08)" stroke="#f59e0b" strokeDasharray="4 3" />
            )}
          </svg>
          {!animated.length && (
            <div className="absolute inset-x-0 bottom-3 text-center text-[0.6875rem] text-white/45 pointer-events-none">
              No keys on this layer yet — click an X / Y / Z letter (or press S) to key it, or double-click a line here.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** A number typed freely: while the box has focus it keeps what's typed (empty, "-", "1." are fine)
 *  and the value follows whenever the text is a number; leaving it shows the value again.
 *  ↑ / ↓ step (Shift ×10). */
export function NumberBox({ value, step, onChange }: { value: number; step: number; onChange: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input type="text" inputMode="decimal" value={draft ?? String(value)}
      onFocus={(e) => { setDraft(String(value)); e.currentTarget.select() }}
      onBlur={() => setDraft(null)}
      onChange={(e) => {
        const t = e.target.value.replace(/[^0-9.\-]/g, '')
        setDraft(t)
        const n = Number(t)
        if (t.trim() !== '' && t !== '-' && t !== '.' && Number.isFinite(n)) onChange(n)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          const base = Number(draft ?? value)
          const n = Number(((Number.isFinite(base) ? base : value) + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)).toFixed(4))
          setDraft(String(n)); onChange(n)
        }
      }}
      className="w-full min-w-0 bg-transparent px-1.5 py-1 text-ink tabular-nums outline-none" />
  )
}
