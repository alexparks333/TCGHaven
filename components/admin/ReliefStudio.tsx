'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { ref, uploadBytes, getDownloadURL, type FirebaseStorage } from 'firebase/storage'
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Eye, EyeOff, Info, Loader2, Minus, Plus, Redo2, RotateCcw, Sparkles, Trash2, Undo2, X } from 'lucide-react'
import { ReliefAnalyzing, type AnalyzingKind } from './ReliefAnalyzing'
import { cn } from '@/lib/utils'
import { badgeAsset } from '@/lib/badgeAssets'
import { staffStorage } from '@/lib/firebase/staff'
import { PIN_BACKS, type BadgeDef, type PinBackId } from '@/lib/badges'
import {
  BASE_FINISH_IDS, DETAILS, FINISHES, FINISH_HOLE, LENTICULAR_MAX_PER_SET, LENTICULAR_MAX_SETS, LENTICULAR_MAX_TOTAL, reliefServerUrl, lenticularPictures,
  DEFAULT_METAL, DEFAULT_BACKING, DEFAULT_RELIEF, DEFAULT_DEPTH_MAP, type DepthMap, DEFAULT_PIECE_MAP, type PieceMap, applyPieceMap, type HeightLayer, layerNaturalStep, stepSnap, switchMode, LEVEL_REACH, layerLook, withFinishLayers, type FinishLayer,
  type DetailKind, type LenticularSet, analyzeArt, recalculateNormals, compose, fineStrength, reliefInfoOf, detailMap, finishMap, finishPng, heightPng, normalPng, shapeNormals, loadKit, kitMaterial, openKit, reliefIsLocal, reliefServerUp, reliefSettings, saveKit,
  type Composed, type ReliefKit, type ReliefSettings, type ReliefPipeline,
} from '@/lib/reliefStudio'
import { HOLE_SMOOTH, RAISED_BACKS, SOFT_EDGE_MAX, bakeReliefBuild, cleanRelief, disposeRelief, type LiveRelief } from '@/components/badges/pinRelief'
import { reliefBuildKey } from '@/lib/reliefBuild'

// Staff portal → Badges → edit badge → Relief Studio. Uploading pin art in the editor already sent
// it to the HavenRelief analysis server (tools/havenrelief/server.py — the GPU PC for now, a cloud
// GPU later) and saved the kit of raw AI results with the badge, so this opens straight onto the
// controls; everything here is live in the browser: smooth or stepped, levels (each can be
// switched off), softness, depth, detail, metal walls, and per piece (click one on the pin) raise /
// lower / flatten / smooth edges; and on the Finish tab, each piece's finish (gold, gemstone,
// holo, lenticular… or a hole right through the pin). "Use this relief" bakes the height and finish
// maps and hands the badge editor its new imageUrl / depthMapUrl / normalMapUrl / finishMapUrl / detailMapUrl /
// reliefKit / relief — saved with the badge.

// The pin's mesh: as fine as the collector's 3D view on a computer (pinRelief.ts FINE_GRID) — at
// 512 the Studio showed a coarser pin than the one saved
const PREVIEW_GRID = 1100
// The Relief section is being rebuilt on the raw maps (2026-12-29): only Smooth / Stepped, Depth and
// Engraving show; the old shaping controls (levels, soften, detail, metal walls, hole edges, per-piece
// raise / flatten / smooth) wait behind this until they're wired onto the new maps
const OLD_SHAPE: boolean = false
// depthScale and maps are outputs — set when the relief is saved — never part of the settings being
// edited, the draft or the unsaved-changes check (they made a freshly saved badge look unsaved, and
// "restored" a draft that wasn't)
function withoutDepthScale(s: ReliefSettings): ReliefSettings {
  const { depthScale: _, maps: _m, ...rest } = s
  return rest
}
type View = 'art' | 'pieces' | 'depth' | 'wire' | 'normals' | 'metal' | 'rough'
type Material = { data: Uint8ClampedArray; size: number }
// The panel's tabs, in the order a pin is made: its body, the sculpt, the finishes, the fine detail
type Tab = 'body' | 'relief' | 'finish' | 'details'
const TABS: [Tab, string][] = [['body', 'Body'], ['relief', 'Relief'], ['finish', 'Finish'], ['details', 'Details']]
// Level colours, lowest → highest (the levels list)
const LEVEL_COLORS = ['#3b4cc0', '#2f8fd8', '#25b8a6', '#7cc54a', '#e3c735', '#f08a2c', '#e0453a', '#c2307f']
// Level r of `total`: spread evenly along those colours (lowest blue, highest magenta), blended
// between them past 8 levels (up to 24) so no two levels share a colour
function levelRgb(r: number, total: number): [number, number, number] {
  const t = total > 1 ? (Math.min(r, total - 1) / (total - 1)) * (LEVEL_COLORS.length - 1) : 0
  const a = Math.floor(t), b = Math.min(LEVEL_COLORS.length - 1, a + 1), f = t - a
  const rgb = (h: string) => [1, 3, 5].map((o) => parseInt(h.slice(o, o + 2), 16))
  const ca = rgb(LEVEL_COLORS[a]), cb = rgb(LEVEL_COLORS[b])
  return [0, 1, 2].map((j) => Math.round(ca[j] + (cb[j] - ca[j]) * f)) as [number, number, number]
}
const levelColor = (r: number, total: number) => `rgb(${levelRgb(r, total).join(',')})`

export default function ReliefStudio({ badge, onApply, onClose, storage = staffStorage, folder, connect, backTo }: {
  badge: BadgeDef
  onApply: (patch: Partial<BadgeDef>) => void | Promise<void>
  onClose: () => void
  /** Where its files go: the staff portal's Storage and badges/{id} by default; the Creator Studio
   *  passes the collector app's Storage and creators/{uid}/badges/{id} (docs/creators.md) */
  storage?: FirebaseStorage
  folder?: string
  /** Staff (the admin badge editor): connects to the HavenRelief server as the Studio opens
   *  (lib/reliefStudio.ts connectRelief; null when ready, else what's wrong), and nothing is analyzed
   *  until they ask. Unset (the Creator Studio): already connected, and a badge without a kit is
   *  analyzed as the Studio opens. */
  connect?: () => Promise<string | null>
  /** Opened from another screen (Relief Studio ADV): its name, for a "Back to …" button over the panel
   *  (closing returns there; unsaved work stays in this badge's draft, as with the close button) */
  backTo?: string
}) {
  const fileFolder = folder ?? `badges/${badge.id || 'new'}`
  const mountRef = useRef<HTMLDivElement>(null)
  const stage = useRef<Stage | null>(null)
  // Unsaved work from an earlier visit (this computer) wins over what the badge has saved — but only
  // work on this same art: a new picture (or another new badge) starts fresh
  const [base] = useState(() => draftBase(badge))
  const [draft] = useState(() => readDraft(badge.id, base, badge.reliefKit?.['art.webp']))
  const restored = !!draft && (draft.kit['art.webp'] !== badge.reliefKit?.['art.webp'] || JSON.stringify(withoutDepthScale(reliefSettings(draft.settings))) !== JSON.stringify(withoutDepthScale(reliefSettings(badge.relief))))
  const [kitUrls, setKitUrls] = useState<Record<string, string> | null>(restored ? draft!.kit : badge.reliefKit ?? null)
  const [kit, setKit] = useState<ReliefKit | null>(null)
  const [settings, setSettings] = useState<ReliefSettings>(() => withoutDepthScale(reliefSettings(restored ? draft!.settings : badge.relief)))
  const [showRestored, setShowRestored] = useState(restored)
  const [composed, setComposed] = useState<Composed | null>(null)
  const [selected, setSelected] = useState(0) // the layer last clicked — the one the panels show
  const [others, setOthers] = useState<number[]>([]) // more layers picked with Ctrl/Cmd or Shift
  const selection = selected ? [selected, ...others.filter((x) => x !== selected)] : []
  const anchor = useRef(0) // where a Shift-click range starts
  /** A click on a layer (row or pin): plain = just it; Ctrl/Cmd = add/remove it; Shift = the range
   *  of rows from the last click to it (`order` = the rows as shown). */
  function pick(id: number, e?: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }, order?: number[]) {
    if (!id) { setSelected(0); setOthers([]); return }
    if (e?.shiftKey && order && anchor.current && order.includes(anchor.current) && order.includes(id)) {
      const a = order.indexOf(anchor.current), b = order.indexOf(id)
      const range = order.slice(Math.min(a, b), Math.max(a, b) + 1)
      setOthers(Array.from(new Set([...selection, ...range])).filter((x) => x !== id))
      setSelected(id)
      return
    }
    if (e?.ctrlKey || e?.metaKey || e?.shiftKey) {
      if (selection.includes(id)) {
        const rest = selection.filter((x) => x !== id)
        setSelected(rest[0] ?? 0); setOthers(rest.slice(1))
      } else { setOthers(selection); setSelected(id) }
      anchor.current = id
      return
    }
    setSelected(id); setOthers([]); anchor.current = id
  }
  const [tab, setTab] = useState<Tab>('relief')
  // PATINA's metalness / roughness (the kit's material.png, newer kits only), read once per kit
  const [material, setKitMaterial] = useState<Material | null>(null)
  // the Normals switch is a preview only; Metal and Rough are the relief's own (saved): useMetal / useRough
  const [showNormals, setShowNormals] = useState(true)
  const fx = { normals: showNormals, metal: settings.useMetal, rough: settings.useRough }
  const [view, setView] = useState<View>('art')
  // Details shows the normal map on the pin, leaving it goes back to the art. (Nothing in the panel
  // turns the camera: only the view buttons and the user do.)
  const openTab = (t: Tab) => {
    setTab(t)
    if (t === 'details') setView('normals')
    else if (view === 'normals') setView('art')
  }
  const [showSelection, setShowSelection] = useState(true) // the selected piece's tint (H)
  const [hoverPieces, setHoverPieces] = useState<number[]>([]) // a layer row under the mouse — its pieces lit up on the pin
  const [layers, setLayers] = useState<Layer[]>([]) // every piece, with a thumbnail (the layer rows show their first piece's)
  const [original, setOriginal] = useState(false) // the Finish tab's Finished / Original: the active layer without its look
  // The Finish tab's layer being edited (settings.finishLayers)
  const [activeHeight, setActiveHeight] = useState<string | null>(null)
  const [activeLayer, setActiveLayer] = useState<string | null>(null)
  const cur = settings.finishLayers.find((l) => l.id === activeLayer) ?? null
  const [status, setStatus] = useState<string | null>(null) // what it's busy doing
  const busyRef = useRef(false)
  busyRef.current = !!status
  const [aiRun, setAiRun] = useState<{ kind: AnalyzingKind; startedAt: number } | null>(null) // the AI at work: the friendly loading screen
  // TEMPORARY (2026-12-17): the same art through the new (fal) and old (SAM + Marigold) pipelines, switched
  // in the 3D view to compare. Neither kit is saved until "Save relief to badge" saves the one shown.
  const [pipelines, setPipelines] = useState<{ new: ReliefKit; old: ReliefKit; showing: ReliefPipeline } | null>(null)
  const [error, setError] = useState('')
  const [server, setServer] = useState<boolean | null>(null)
  const [serverProblem, setServerProblem] = useState('') // the hosted server's trouble (a local one shows how to start it)
  async function checkServer() {
    setServer(null); setServerProblem('')
    if (!connect) return setServer(await reliefServerUp())
    const problem = await connect()
    setServer(!problem)
    if (problem && problem !== 'offline-local') setServerProblem(problem === 'not-set-up' ? 'HavenRelief isn’t set up on this site (HAVENRELIEF_URL / HAVENRELIEF_SECRET in Vercel)' : problem)
  }
  const [quality, setQuality] = useState<'fast' | 'normal' | 'high'>('high')
  const fileInput = useRef<HTMLInputElement>(null)
  const set = (p: Partial<ReliefSettings>) => setSettings((s) => ({ ...s, ...p }))

  // Undo / redo (Ctrl/⌘+Z; Ctrl+X, Ctrl+Y or Ctrl+Shift+Z): the settings and the selection as they
  // were, one step per change — a slider drag or a brush stroke settles into a single step after a
  // short pause
  type Step = { settings: ReliefSettings; selected: number; others: number[] }
  const now = useMemo<Step>(() => ({ settings, selected, others }), [settings, selected, others])
  const history = useRef<{ past: Step[]; future: Step[]; committed: Step | null; timer: number; restoring: boolean }>(
    { past: [], future: [], committed: null, timer: 0, restoring: false })
  useEffect(() => {
    const h = history.current
    if (!h.committed) { h.committed = now; return }
    if (h.restoring) { h.restoring = false; h.committed = now; return }
    window.clearTimeout(h.timer)
    h.timer = window.setTimeout(() => {
      if (h.committed === now) return
      h.past.push(h.committed!)
      if (h.past.length > 100) h.past.shift()
      h.future = []
      h.committed = now
    }, 350)
  }, [now])
  const undoRedo = useRef((redo: boolean) => {})
  undoRedo.current = (redo: boolean) => {
    const h = history.current
    // a change still settling counts as a step of its own first
    if (h.timer && h.committed !== now) { window.clearTimeout(h.timer); h.past.push(h.committed!); h.future = []; h.committed = now }
    const from = redo ? h.future : h.past, to = redo ? h.past : h.future
    const next = from.pop()
    if (!next) return
    to.push(now)
    h.restoring = true
    setSettings(next.settings)
    setSelected(next.selected)
    setOthers(next.others)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement && e.target.type !== 'range' && e.target.type !== 'checkbox'
      const field = typing || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement
      // Esc steps back one thing at a time — out of a text box, then the selection, then the Studio
      // (it used to close the Studio at once, mid-rename or with pieces picked)
      if (e.key === 'Escape') {
        if (busyRef.current) return // never mid-save or mid-analysis
        if (field) (e.target as HTMLElement).blur()
        else if (selectedRef.current) pickRef.current(0)
        else onClose()
        return
      }
      // 1–4: the camera views
      if (!field && !e.ctrlKey && !e.metaKey && !e.altKey && ['1', '2', '3', '4'].includes(e.key)) {
        stage.current?.look((['front', 'angle', 'side', 'back'] as const)[Number(e.key) - 1])
      }
      if ((e.ctrlKey || e.metaKey) && !typing) {
        const k = e.key.toLowerCase()
        if (k === 'z' && !e.shiftKey) { e.preventDefault(); undoRedo.current(false) }
        else if (k === 'y' || k === 'x' || (k === 'z' && e.shiftKey)) { e.preventDefault(); undoRedo.current(true) }
      }
      if ((e.key === 'h' || e.key === 'H') && !field) setShowSelection((v) => !v)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Open the badge's kit (usually instant — kits are cached); a badge without one is analyzed now
  useEffect(() => {
    let gone = false
    // Staff: connect, but nothing is analyzed until they ask
    if (connect) checkServer()
    else reliefServerUp().then((up) => {
      if (gone) return
      setServer(up)
      if (!kitUrls && up && badge.imageUrl) analyze()
    })
    if (kitUrls) {
      setStatus('Opening the relief kit…')
      openKit(kitUrls, (u) => badgeAsset(u)!)
        .then((k) => { if (!gone) setKit(k) })
        .catch((e) => { if (!gone) setError(String(e.message ?? e)) })
        .finally(() => { if (!gone) setStatus(null) })
    }
    return () => { gone = true }
    // once, when the Studio opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Every change is kept on this computer until it's saved with the badge — closing the Studio or
  // a page reload never loses a relief
  useEffect(() => { if (kitUrls) writeDraft(badge.id, { kit: kitUrls, settings, base }) }, [badge.id, kitUrls, settings, base])
  function discardDraft() {
    clearDraft(badge.id)
    setShowRestored(false)
    setSettings(withoutDepthScale(reliefSettings(badge.relief)))
    if (badge.reliefKit && badge.reliefKit['art.webp'] !== kitUrls?.['art.webp']) {
      setKitUrls(badge.reliefKit)
      openKit(badge.reliefKit, (u) => badgeAsset(u)!).then(setKit).catch((e) => setError(String(e.message ?? e)))
    }
  }

  const pickRef = useRef(pick)
  pickRef.current = pick

  // The selection brush: hold Tab over the pin and the cursor becomes a circle; click and drag to
  // paint — every piece it passes over joins the selection (with Alt held: leaves it). Scroll or
  // [ ] while holding Tab resizes it. Turning the pin (and click-to-pick) pause while Tab is down.
  const [brush, setBrush] = useState<{ on: boolean; x: number; y: number; r: number; inside: boolean }>({ on: false, x: 0, y: 0, r: 28, inside: false })
  const brushRef = useRef(brush)
  brushRef.current = brush
  const selectionRef = useRef<number[]>([])
  selectionRef.current = selection
  const selectedRef = useRef(0)
  selectedRef.current = selected
  function brushPaint(x: number, y: number, erase: boolean) {
    if (!kit || !stage.current) return
    const hit = stage.current.brushPick(kit, x, y, brushRef.current.r)
    if (!hit.length) return
    const sel = new Set(selectionRef.current)
    const before = sel.size
    let changed = false
    for (const id of hit) {
      if (erase ? sel.delete(id) : !sel.has(id) && (sel.add(id), true)) changed = true
    }
    if (!changed && sel.size === before) return
    const all = Array.from(sel)
    if (!all.length) { setSelected(0); setOthers([]); return }
    const primary = sel.has(selectedRef.current) ? selectedRef.current : all[0]
    setSelected(primary)
    setOthers(all.filter((x) => x !== primary))
    selectionRef.current = [primary, ...all.filter((x) => x !== primary)]
    selectedRef.current = primary
  }
  useEffect(() => {
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement && !['range', 'checkbox'].includes(e.target.type) || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && !typing(e)) {
        e.preventDefault() // not focus-hopping while it's the brush key
        if (!brushRef.current.on) { setBrush((b) => ({ ...b, on: true })); stage.current?.setTurning(false) }
      }
      if (brushRef.current.on && (e.key === '[' || e.key === ']')) setBrush((b) => ({ ...b, r: Math.min(160, Math.max(6, b.r * (e.key === ']' ? 1.2 : 1 / 1.2))) }))
    }
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Tab') { setBrush((b) => ({ ...b, on: false })); stage.current?.setTurning(true) }
    }
    const blur = () => { setBrush((b) => ({ ...b, on: false })); stage.current?.setTurning(true) }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur) }
  }, [])

  // The 3D stage lives as long as the Studio; the pin on it is hidden while it's being built
  const [pinShown, setPinShown] = useState(false)
  useEffect(() => {
    const s = createStage(mountRef.current!, (id, e) => pickRef.current(id, e), setPinShown)
    stage.current = s
    return () => { s.dispose(); stage.current = null }
  }, [])

  // A new kit: a new pin on the stage
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!kit || !stage.current) return
    let gone = false
    setReady(false)
    const url = URL.createObjectURL(kit.art)
    stage.current.load(kit, url)
      .then(() => { if (!gone) setReady(true) })
      .catch((e) => { if (!gone) setError('Couldn’t show the relief — ' + (e instanceof Error ? e.message : String(e))) })
    return () => { gone = true; URL.revokeObjectURL(url) }
  }, [kit])
  useEffect(() => {
    let gone = false
    setKitMaterial(null)
    if (kit) void kitMaterial(kit).then((m) => { if (!gone) setKitMaterial(m) })
    return () => { gone = true }
  }, [kit])

  const mapView = view === 'depth' || view === 'pieces' // the right panel is that map's own editor
  // The Pieces editor: the preview's piece map cleaned in place (the full size is cleaned on save);
  // everything drawn from the pieces is redone when it changes
  const pieceMapKey = JSON.stringify(settings.pieceMap ?? null)
  const [piecesTick, setPiecesTick] = useState(0)
  useEffect(() => {
    if (kit && applyPieceMap(kit.preview, settings.pieceMap)) setPiecesTick((t) => t + 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kit, pieceMapKey])
  // Shape settings re-run compose; depth/wall only re-mesh
  const shapeKey = JSON.stringify([piecesTick, settings.stepCount ?? 0, settings.heightLayers ?? null, settings.mode, settings.engrave, settings.stepEdge, settings.depthMap, settings.levels, settings.levelRule, settings.off, settings.soften, settings.detail, settings.pieces, settings.soft, settings.flat, settings.flatDefault])
  useEffect(() => {
    if (!kit || !ready) return
    const t = setTimeout(() => setComposed(stage.current?.update(kit, settings) ?? null), 30)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kit, ready, shapeKey])
  useEffect(() => {
    if (kit && ready) stage.current?.relook(settings)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kit, ready, settings.depth, settings.wall, settings.backing, settings.pinBack, settings.backFinish, settings.edge, settings.bevel, settings.hardwareColor, settings.hardwareSize, settings.hardwareX, settings.hardwareY, settings.backHeight, settings.backScale, settings.backAngle, settings.backImage, settings.backTile])
  useEffect(() => { if (kit && ready) stage.current?.normalStrength(settings.normalStrength) }, [kit, ready, settings.normalStrength])
  useEffect(() => {
    if (kit && ready) stage.current?.highlight(kit, hoverPieces.length ? hoverPieces : showSelection ? selection : [])
    // selection is derived from selected + others
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kit, ready, selected, others, showSelection, hoverPieces, piecesTick])
  // …and Highlight off lifts the view's picture too: the real render, its tab's On / Off switch still there
  useEffect(() => { if (kit && ready) stage.current?.overlay(showSelection) }, [kit, ready, showSelection])
  useEffect(() => {
    if (!kit) return
    let gone = false
    buildLayers(kit).then((l) => { if (!gone) setLayers(l) })
    return () => { gone = true }
  }, [kit, piecesTick])
  useEffect(() => { setOriginal(false) }, [activeLayer])
  // Clicking a piece of the pin that's in a layer opens that layer
  useEffect(() => {
    const l = tab === 'finish' && selected ? settings.finishLayers.find((x) => x.pieces.includes(selected)) : null
    if (l) setActiveLayer(l.id)
    // only when the clicked piece changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected])
  // The Body tab's metal
  useEffect(() => { if (kit && ready) stage.current?.metal(settings.metalColor, settings.metalRough) }, [kit, ready, settings.metalColor, settings.metalRough])
  const artUrl = kitUrls?.['art.webp']
  useEffect(() => {
    if (kit && ready) stage.current?.lenticular(lenticularPictures(settings, artUrl).map((set) => set.map((u) => badgeAsset(u)!)))
    // only the pictures matter here, not the rest of the settings
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kit, ready, settings.lenticularSets, artUrl])

  // The Lenticular finish's picture sets (each layer picks one); pictures upload straight away
  const frameInput = useRef<HTMLInputElement>(null)
  const [uploadingFrames, setUploadingFrames] = useState(false)
  const lentSetIndex = Math.min(settings.lenticularSets.length - 1, Math.max(0, cur?.details.lenticular?.set ?? 0))
  const lentSet = settings.lenticularSets[lentSetIndex]
  const lentTotal = lenticularPictures(settings, artUrl).reduce((n, s) => n + s.length, 0)
  const setLentSet = (i: number, patch: Partial<LenticularSet>) =>
    setSettings((s) => ({ ...s, lenticularSets: s.lenticularSets.map((x, j) => (j === i ? { ...x, ...patch } : x)) }))
  const chooseLentSet = (i: number) => setDetailParam('lenticular', 'set', i)
  function newLentSet() {
    const i = settings.lenticularSets.length
    setSettings((s) => ({ ...s, lenticularSets: [...s.lenticularSets, { name: `Set ${i + 1}`, frames: [], useArt: false }] }))
    setDetailParam('lenticular', 'set', i)
  }
  function deleteLentSet(i: number) {
    // layers on it fall back to the first set; layers on later sets keep theirs (renumbered)
    setSettings((s) => withFinishLayers({ ...s, lenticularSets: s.lenticularSets.filter((_, j) => j !== i) }, s.finishLayers.map((l) => {
      const v = l.details.lenticular?.set ?? 0
      return l.details.lenticular ? { ...l, details: { ...l.details, lenticular: { ...l.details.lenticular, set: v === i ? 0 : v > i ? v - 1 : v } } } : l
    })))
  }
  // The back's own picture (Back finish → Your own): uploaded beside the lenticular frames
  const backInput = useRef<HTMLInputElement>(null)
  const [uploadingBack, setUploadingBack] = useState(false)
  async function uploadBack(f?: File) {
    if (!f) return
    setUploadingBack(true); setError('')
    try {
      const r = ref(storage, `${fileFolder}/back-${Date.now()}.${(f.name.split('.').pop() || 'png').toLowerCase()}`)
      await uploadBytes(r, f, { contentType: f.type || 'image/png' })
      const backImage = await getDownloadURL(r)
      setSettings((s) => ({ ...s, backImage }))
    } catch (e) {
      setError('Couldn’t upload the picture — ' + (e instanceof Error ? e.message : String(e)))
    } finally {
      setUploadingBack(false)
      if (backInput.current) backInput.current.value = ''
    }
  }
  async function addFrames(files: FileList | null) {
    if (!files?.length) return
    const room = Math.min(LENTICULAR_MAX_PER_SET - (lentSet.frames.length + (lentSet.useArt && artUrl ? 1 : 0)), LENTICULAR_MAX_TOTAL - lentTotal)
    if (room <= 0) return
    const target = lentSetIndex
    setUploadingFrames(true); setError('')
    try {
      const stamp = Date.now()
      const urls = await Promise.all(Array.from(files).slice(0, room).map(async (f, i) => {
        const r = ref(storage, `${fileFolder}/lenticular-${stamp}-${i}.${(f.name.split('.').pop() || 'png').toLowerCase()}`)
        await uploadBytes(r, f, { contentType: f.type || 'image/png' })
        return getDownloadURL(r)
      }))
      setSettings((s) => ({ ...s, lenticularSets: s.lenticularSets.map((x, j) => (j === target ? { ...x, frames: [...x.frames, ...urls] } : x)) }))
    } catch (e) {
      setError('Couldn’t upload the pictures — ' + (e instanceof Error ? e.message : String(e)))
    } finally {
      setUploadingFrames(false)
      if (frameInput.current) frameInput.current.value = ''
    }
  }
  const moveFrame = (i: number, d: number) => {
    const f = [...lentSet.frames]
    ;[f[i], f[i + d]] = [f[i + d], f[i]]
    setLentSet(lentSetIndex, { frames: f })
  }
  const materialsKey = JSON.stringify([piecesTick, settings.materials, settings.finishOpts, settings.details, settings.finishOff, settings.holeSmooth, settings.artHoles, original && cur?.pieces])
  useEffect(() => {
    if (!kit || !ready) return
    // a short pause: changing a hole rebuilds the pin, so a dragged slider rebuilds once, not per tick
    const shown = activeMaterials(settings)
    const compared = original ? cur?.pieces ?? [] : []
    for (const id of compared) delete shown[id]
    // details too, minus the hidden ones (and the selection, while comparing with the original)
    const detailed = detailMap(kit.preview, { ...settings, finishOff: [...settings.finishOff, ...compared] })
    const t = setTimeout(() => stage.current?.finishes(kit, shown, settings.finishOpts, settings.holeSmooth, settings.artHoles, detailed), original ? 0 : 150)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kit, ready, materialsKey])
  useEffect(() => {
    if (kit && ready && composed) stage.current?.paint(kit, view, composed)
  }, [kit, ready, view, composed, settings.mode, material])
  // The view bar's switches: what the normals, metalness and roughness maps do to the pin, each on
  // or off — to see each one's effect (a preview only: nothing saved)
  useEffect(() => { if (kit && ready) stage.current?.effects(material, { normals: showNormals, metal: settings.useMetal, rough: settings.useRough }) }, [kit, ready, material, showNormals, settings.useMetal, settings.useRough])

  async function artBlob(): Promise<Blob> {
    const picked = fileInput.current?.files?.[0]
    if (picked) return picked
    if (!badge.imageUrl) throw new Error('Choose the pin art first.')
    const r = await fetch(badgeAsset(badge.imageUrl)!)
    if (!r.ok) throw new Error('Couldn’t download the pin art.')
    return r.blob()
  }

  async function analyze() {
    setError('')
    try {
      const art = await artBlob()
      setStatus(`Analyzing on ${new URL(reliefServerUrl()).host}…`)
      setAiRun({ kind: 'analyze', startedAt: Date.now() })
      const k = await loadKit(await analyzeArt(art, quality, settings.artHoles))
      setKit(k); setSelected(0); setOthers([]); setPipelines(null)
      setSettings(freshPieces) // piece ids belong to one analysis
      // saved straight away, so the analysis survives whatever happens next
      setStatus('Saving the kit…')
      setKitUrls(await saveKit(storage, fileFolder, k))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setStatus(null); setAiRun(null) }
  }

  // Piece edits (raises, finishes, names…) are by piece id, and ids belong to one analysis
  const freshPieces = (s: ReliefSettings): ReliefSettings =>
    ({ ...s, levelRule: 'borders', flatDefault: DEFAULT_RELIEF.flatDefault, pieces: {}, soft: {}, flat: {}, materials: {}, finishOpts: {}, details: {}, finishLayers: [], finishOff: [], names: {}, off: [] })

  // TEMPORARY: both pipelines on this art at once (each cached by the server), then the switch in the 3D view
  async function comparePipelines() {
    setError('')
    try {
      const art = await artBlob()
      setStatus('Running the new and the old pipeline…')
      setAiRun({ kind: 'analyze', startedAt: Date.now() })
      const [fresh, old] = await Promise.all((['new', 'old'] as const).map(async (p) => loadKit(await analyzeArt(art, quality, settings.artHoles, p))))
      setPipelines({ new: fresh, old, showing: 'new' })
      setKit(fresh); setSelected(0); setOthers([]); setKitUrls(null)
      setSettings(freshPieces)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setStatus(null); setAiRun(null) }
  }
  function showPipeline(which: ReliefPipeline) {
    if (!pipelines || pipelines.showing === which) return
    setPipelines({ ...pipelines, showing: which })
    setKit(pipelines[which]); setSelected(0); setOthers([]); setKitUrls(null) // "Save relief" uploads the kit shown
    setSettings(freshPieces)
  }

  // "Recalculate Normals": the same pin, new normal.png and detail.png — saved with the kit at once
  async function recalcNormals() {
    if (!kit) return
    setError('')
    try {
      setStatus(`Recalculating the normals on ${new URL(reliefServerUrl()).host}…`)
      setAiRun({ kind: 'normals', startedAt: Date.now() })
      const k = await loadKit({ ...kit.files, ...(await recalculateNormals(kit.art, 'high')) })
      setKit(k)
      setStatus('Saving the kit…')
      setKitUrls(await saveKit(storage, fileFolder, k))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setStatus(null); setAiRun(null) }
  }

  async function apply() {
    if (!kit) return
    setError('')
    try {
      setStatus('Baking the full-size relief…')
      await new Promise((r) => setTimeout(r, 30)) // let the status paint before the heavy work
      applyPieceMap(kit.full, settings.pieceMap)
      const full = compose(kit.full, settings)
      const height = await heightPng(full.h, kit.full.size)
      // (with the badge: how much the depth is scaled for pieces moved past the top or bottom level)
      const depthScale = full.scale > 1 ? full.scale : undefined
      setStatus('Uploading…')
      const reliefKit = kitUrls ?? await saveKit(storage, fileFolder, kit)
      const stamp = Date.now()
      const put = async (name: string, blob: Blob) => {
        const r = ref(storage, `${fileFolder}/${name}-${stamp}.png`)
        await uploadBytes(r, blob, { contentType: 'image/png' })
        return getDownloadURL(r)
      }
      const finish = finishMap(kit.full, activeMaterials(settings), settings.finishOpts)
      const detailed = detailMap(kit.full, settings)
      const imageUrl = reliefKit['art.webp']
      const depthMapUrl = await put('depth', height)
      // The normal map from the sculpted shape (at the depth it's saved with), the AI's fine detail on top
      const normalMapUrl = await put('normal', await normalPng(shapeNormals(kit.full, full.h, settings.depth * full.scale, fineStrength(settings, kit.full)), kit.full.size))
      const finishMapUrl = finish ? await put('finish', await finishPng(finish.map, kit.full.size)) : undefined
      const detailMapUrl = detailed ? await put('detail', await finishPng(detailed.map, kit.full.size)) : undefined
      // PATINA's metalness / roughness, when the relief uses either (the view bar's Metal / Rough)
      const materialMapUrl = kit.material && (settings.useMetal || settings.useRough) ? await put('material', kit.material) : undefined
      // The pin's shape, worked out once here so the 3D view doesn't have to (pinRelief.ts
      // bakeReliefBuild) — from the files just saved, loaded as the 3D view loads them
      setStatus('Building the 3D pin…')
      const buildKey = reliefBuildKey(imageUrl, finishMapUrl, settings.holeSmooth, settings.artHoles)
      const build = await bakeReliefBuild(badgeAsset(imageUrl)!, badgeAsset(finishMapUrl), settings.holeSmooth, settings.artHoles, buildKey)
      const buildRef = ref(storage, `${fileFolder}/build-${stamp}.bin`)
      await uploadBytes(buildRef, build, { contentType: 'application/octet-stream' })
      setStatus('Saving the badge…')
      await onApply({
        imageUrl, normalMapUrl, depthMapUrl, finishMapUrl, detailMapUrl, materialMapUrl,
        reliefKit, relief: { ...settings, ...(depthScale && { depthScale }), maps: 2 },
        // what made the kit (its kit.json), so the badge editor shows it — kept as it was for a kit without one
        reliefInfo: (await reliefInfoOf(kit.files)) ?? badge.reliefInfo,
        reliefBuildUrl: await getDownloadURL(buildRef), reliefBuildKey: buildKey,
      })
      onClose()
    } catch (e) {
      console.error(e)
      setError('Couldn’t save the relief — ' + (e instanceof Error ? e.message : String(e)))
    } finally { setStatus(null) }
  }

  // Anything not yet saved with the badge (the settings, or a new analysis)
  const unsaved = useMemo(() => kitUrls?.['art.webp'] !== badge.reliefKit?.['art.webp']
    || JSON.stringify(settings) !== JSON.stringify(withoutDepthScale(reliefSettings(badge.relief))), [settings, kitUrls, badge])
  const stepped = settings.mode === 'stepped'
  const offset = settings.pieces[selected] ?? 0
  const soft = settings.soft[selected] ?? 0
  const flat = settings.flat[selected] ?? settings.flatDefault
  const defaultName = (id: number) => (kit && id > kit.preview.objects ? `Area ${id}` : `Object ${id}`)
  const setPiece = (key: 'pieces' | 'soft' | 'flat', value: number) => {
    const next: Record<string, number> = { ...settings[key] }
    // Flatten's "nothing set" means the all-pieces default, so a piece keeps an explicit 0 when that
    // default isn't 0; everything else's "nothing set" is 0
    const unset = key === 'flat' ? settings.flatDefault : 0
    for (const id of selection) { next[id] = value; if (value === unset) delete next[id] }
    set({ [key]: next })
  }
  // ── The Relief tab's height layers: groups of pieces sharing one height (settings.heightLayers) ──
  const heightLayers = settings.heightLayers ?? []
  const stepsN = Math.round(settings.stepCount ?? 0), snapStep = stepSnap(settings)
  const editHeightLayers = (fn: (ls: HeightLayer[]) => HeightLayer[]) => setSettings((s) => ({ ...s, heightLayers: fn(s.heightLayers ?? []) }))
  const withoutH = (ls: HeightLayer[], ps: number[]) => ls.map((l) => ({ ...l, pieces: l.pieces.filter((p) => !ps.includes(p)) }))
  function newHeightLayer() {
    const id = `h${Date.now().toString(36)}`
    let n = heightLayers.length + 1
    while (heightLayers.some((l) => l.name === `Height ${n}`)) n++
    editHeightLayers((ls) => [...withoutH(ls, selection), { id, name: `Height ${n}`, pieces: [...selection] }])
    setActiveHeight(id)
  }
  const addToHeightLayer = (id: string) => editHeightLayers((ls) => withoutH(ls, selection).map((l) => (l.id === id ? { ...l, pieces: [...l.pieces, ...selection] } : l)))
  const setHeightLayer = (id: string, patch: Partial<HeightLayer>) => editHeightLayers((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)))
  const pickHeightLayer = (l: HeightLayer) => {
    setActiveHeight(activeHeight === l.id ? null : l.id)
    if (l.pieces.length) { setSelected(l.pieces[0]); setOthers(l.pieces.slice(1)); anchor.current = l.pieces[0] }
  }
  // ── The Finish tab's layers: groups of pieces sharing one look (settings.finishLayers) ──
  const finishLayers = settings.finishLayers
  const finish = cur?.material ?? 0
  const finishDef = FINISHES.find((f) => f.id === finish)
  const layerOf = (piece: number) => finishLayers.find((l) => l.pieces.includes(piece)) ?? null
  const editLayers = (fn: (ls: FinishLayer[]) => FinishLayer[]) => setSettings((s) => withFinishLayers(s, fn(s.finishLayers)))
  const editCur = (fn: (l: FinishLayer) => FinishLayer) => { if (cur) editLayers((ls) => ls.map((l) => (l.id === cur.id ? fn({ ...l }) : l))) }
  const setMaterial = (m: number) => { setOriginal(false); editCur((l) => ({ ...l, material: m })) }
  /** One finish setting (a param, or feather) on the active layer. */
  const setOpt = (key: string, value: number) => editCur((l) => ({ ...l, opts: { ...l.opts, [key]: value } }))
  const detailState = (kind: DetailKind): 'on' | 'off' => (cur?.details[kind] ? 'on' : 'off')
  const detailValue = (kind: DetailKind, key: string) =>
    cur?.details[kind]?.[key] ?? DETAILS.find((d) => d.kind === kind)!.params.find((p) => p.key === key)?.def ?? 0
  const toggleDetail = (kind: DetailKind, on: boolean) => {
    setOriginal(false)
    editCur((l) => { const d = { ...l.details }; if (on) d[kind] = d[kind] ?? {}; else delete d[kind]; return { ...l, details: d } })
  }
  /** One detail setting on the active layer. */
  function setDetailParam(kind: DetailKind, key: string, value: number) {
    editCur((l) => (l.details[kind] ? { ...l, details: { ...l.details, [kind]: { ...l.details[kind], [key]: value } } } : l))
  }
  // Pieces go in one layer at most: putting them in one takes them out of any other
  const without = (ls: FinishLayer[], ps: number[]) => ls.map((l) => ({ ...l, pieces: l.pieces.filter((p) => !ps.includes(p)) }))
  function newLayer() {
    const id = `l${Date.now().toString(36)}`
    let n = finishLayers.length + 1
    while (finishLayers.some((l) => l.name === `Layer ${n}`)) n++
    editLayers((ls) => [...without(ls, selection), { id, name: `Layer ${n}`, material: 0, opts: {}, details: {}, pieces: [...selection] }])
    setActiveLayer(id)
  }
  const addToLayer = (id: string) => editLayers((ls) => without(ls, selection).map((l) => (l.id === id ? { ...l, pieces: [...l.pieces, ...selection] } : l)))
  const takeOutOfLayers = () => editLayers((ls) => without(ls, selection))
  const deleteLayer = (id: string) => { editLayers((ls) => ls.filter((l) => l.id !== id)); if (activeLayer === id) setActiveLayer(null) }
  const renameLayer = (id: string, name: string) => editLayers((ls) => ls.map((l) => (l.id === id ? { ...l, name } : l)))
  const toggleLayerHidden = (id: string) => editLayers((ls) => ls.map((l) => (l.id === id ? { ...l, hidden: l.hidden ? undefined : true } : l)))
  const moved = Object.keys(settings.pieces).length + Object.keys(settings.soft).length + Object.keys(settings.flat).length
  const toggleLevel = (r: number) => set({ off: settings.off.includes(r) ? settings.off.filter((x) => x !== r) : [...settings.off, r] })
  const pieceLevel = composed && selected ? composed.level[selected] : -1
  // The raise/lower range is what this piece can reach: stepped, from LEVEL_REACH levels below the
  // lowest to LEVEL_REACH above the highest (capped at the top level, a piece already there
  // couldn't go any higher)
  const natural = composed && selected && composed.natural[selected] >= 0 ? composed.natural[selected] : 0
  const levelCount = composed?.levelCount ?? settings.levels
  const range = stepped
    ? { min: -natural - LEVEL_REACH, max: Math.max(0, levelCount - 1 - natural) + LEVEL_REACH }
    : { min: -10, max: 10 }
  const levelName = (l: number) => (l >= levelCount ? `${l - levelCount + 1} above the highest level` : l < 0 ? `${-l} below the lowest level` : `Level ${l + 1} of ${levelCount}`)
  // Raise / lower. Stepped, with several pieces selected, they all go to the same level — the one
  // the slider shows — and move up and down together (each keeping its own place in the order,
  // they were moved as a stack)
  const setRaise = (value: number) => {
    if (!stepped || !composed || selection.length < 2) return setPiece('pieces', value)
    const target = natural + value
    const next: Record<string, number> = { ...settings.pieces }
    for (const id of selection) {
      const own = composed.natural[id]
      if (own < 0) continue
      if (target - own) next[id] = target - own; else delete next[id]
    }
    set({ pieces: next })
  }
  const clampOffset = (v: number) => Math.min(range.max, Math.max(range.min, stepped ? Math.round(v) : Math.round(v * 10) / 10))

  return createPortal(
    <div className="fixed inset-0 z-[100] flex bg-[#0f0d0b] text-slate-200" role="dialog" aria-label="Relief Studio">
      <div className="relative flex-1 min-w-0">
        <div ref={mountRef} className={cn('absolute inset-0', brush.on && brush.inside && 'cursor-none')}
          onMouseMove={(e) => {
            // The brush circle only follows the pointer while the brush is on — moving it with the brush off
            // re-rendered the whole Studio on every mouse move (2026-11-30)
            if (!brushRef.current.on) { if (!brushRef.current.inside) setBrush((b) => ({ ...b, inside: true })); return }
            const r = e.currentTarget.getBoundingClientRect()
            setBrush((b) => ({ ...b, x: e.clientX - r.left, y: e.clientY - r.top, inside: true }))
            if (brushRef.current.on && e.buttons & 1) brushPaint(e.clientX, e.clientY, e.altKey)
          }}
          onMouseDown={(e) => { if (brushRef.current.on && e.button === 0) brushPaint(e.clientX, e.clientY, e.altKey) }}
          onMouseLeave={() => setBrush((b) => ({ ...b, inside: false }))}
          onWheel={(e) => { if (brushRef.current.on) setBrush((b) => ({ ...b, r: Math.min(160, Math.max(6, b.r * (e.deltaY < 0 ? 1.12 : 1 / 1.12))) })) }} />
        {brush.on && brush.inside && (
          <div className="absolute pointer-events-none rounded-full border-2 border-amber-400 bg-amber-400/10 shadow-[0_0_0_1px_rgba(0,0,0,0.6)]"
            style={{ left: brush.x - brush.r, top: brush.y - brush.r, width: brush.r * 2, height: brush.r * 2 }} />
        )}
        {kit && pipelines && (
          <div className="absolute top-3 left-3 flex flex-col gap-1">
            <div className="flex gap-1 p-1 rounded-xl bg-black/60 backdrop-blur ring-1 ring-amber-400/60" aria-label="Pipeline">
              {(['new', 'old'] as const).map((p) => (
                <button key={p} onClick={() => showPipeline(p)} title={p === 'new' ? 'fal: Nano Banana 3 + Hi3D' : 'SAM 2.1 + Marigold (the cloud GPU)'}
                  className={cn('px-3 py-1 rounded-lg text-xs font-semibold', pipelines.showing === p ? 'bg-amber-400 text-black' : 'text-slate-300 hover:text-white')}>
                  {p === 'new' ? 'New pipeline' : 'Old pipeline'}
                </button>
              ))}
            </div>
            <span className="text-[0.625rem] text-slate-400 px-1">Comparing · {pipelines[pipelines.showing].full.pieceCount} pieces · piece edits reset on switch</span>
          </div>
        )}
        {kit && brush.on && <p className="absolute top-14 left-0 right-0 text-center text-[0.6875rem] text-amber-300 pointer-events-none">Click and drag to paint the selection · hold Alt to erase · scroll or [ ] to resize</p>}
        {kit && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 flex gap-1 p-1 rounded-xl bg-black/50 backdrop-blur">
            {([['art', 'Art'], ['pieces', 'Pieces'], ['depth', 'Depth'], ['wire', 'Wireframe'], ['normals', 'Normals'], ['metal', 'Metallic'], ['rough', 'Roughness']] as const).map(([v, label]) => (
              <button key={v} onClick={() => setView(v)} disabled={(v === 'metal' || v === 'rough') && !material}
                title={(v === 'metal' || v === 'rough') && !material ? 'This kit has no material map — re-analyze the art to make one'
                  : v === 'depth' ? 'The height map the pin is shaped from — white is high' : v === 'wire' ? "The pin's mesh — zoom in to see its triangles" : undefined}
                className={cn('px-3 py-1 rounded-lg text-xs font-semibold disabled:opacity-30', view === v ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white')}>{label}</button>
            ))}
            <span className="w-px my-1 bg-white/15" />
            {/* the shown map's own switch: is it on the pin? (only while Normals, Metallic or Roughness is shown) */}
            {(view === 'normals' || view === 'metal' || view === 'rough') && (() => {
              const k = view === 'normals' ? 'normals' : view, on = fx[k]
              const flip = () => (k === 'normals' ? setShowNormals((v) => !v) : set(k === 'metal' ? { useMetal: !settings.useMetal } : { useRough: !settings.useRough }))
              return (<>
                <button type="button" role="switch" aria-checked={on} onClick={flip}
                  title={`${view === 'normals' ? 'The normal map' : view === 'metal' ? 'The metalness map' : 'The roughness map'} on the pin — ${on ? 'on' : 'off'}`}
                  className="flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-semibold text-slate-300 hover:text-white">
                  <span className={cn('relative inline-block w-7 h-4 rounded-full transition-colors', on ? 'bg-amber-500' : 'bg-white/20')}>
                    <span className={cn('absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all', on ? 'left-3.5' : 'left-0.5')} />
                  </span>
                  {on ? 'On' : 'Off'}
                </button>
                <span className="w-px my-1 bg-white/15" />
              </>)
            })()}
            <button onClick={() => setShowSelection((v) => !v)} title="Highlight (H): the view's picture and the selected piece — off shows the real render"
              className={cn('px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5', showSelection ? 'text-white' : 'text-slate-500 hover:text-white')}>
              {showSelection ? <Eye size={13} /> : <EyeOff size={13} />}Highlight
            </button>
          </div>
        )}
        {kit && (
          <div className="absolute bottom-9 left-1/2 -translate-x-1/2 flex gap-1 p-1 rounded-xl bg-black/50 backdrop-blur" aria-label="Camera">
            {([['front', 'Front', '1'], ['angle', 'Angle', '2'], ['side', 'Side', '3'], ['back', 'Back', '4']] as const).map(([v, label, key]) => (
              <button key={v} onClick={() => stage.current?.look(v)} title={`Look from the ${label.toLowerCase()} (${key})`}
                className="px-3 py-1 rounded-lg text-xs font-semibold text-slate-400 hover:text-white hover:bg-white/10">{label}</button>
            ))}
          </div>
        )}
        {kit && ready && !pinShown && !status && !aiRun && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="flex items-center gap-2 text-sm text-slate-400"><Loader2 size={16} className="animate-spin" />Building the 3D pin…</div>
          </div>
        )}
        {!kit && !status && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            {connect ? (
              <div className="flex flex-col items-center gap-3 pointer-events-auto max-w-sm text-center">
                <p className="text-sm text-slate-400">This pin has no 3D maps yet.</p>
                <button type="button" onClick={analyze} disabled={!server} className="btn-secondary justify-center text-xs disabled:opacity-60">
                  {server === null ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}Generate 3D maps
                </button>
                {server === false && reliefIsLocal() && <LocalHelp />}
                {serverProblem && <p className="text-[0.6875rem] text-amber-500">{serverProblem}</p>}
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2 max-w-xs text-center pointer-events-auto"><p className="text-sm text-slate-500">{server === false ? 'The analysis server isn’t running — start it to analyze this art.' : 'Waiting for the pin art’s analysis…'}</p>{server === false && reliefIsLocal() && <LocalHelp />}</div>
            )}
          </div>
        )}
        {kit && <p className="absolute bottom-3 left-0 right-0 text-center text-[0.6875rem] text-slate-500 pointer-events-none">Drag to turn · scroll to zoom · click to select (Shift for more) · Tab to paint · Esc to clear</p>}
        {aiRun && <ReliefAnalyzing kind={aiRun.kind} startedAt={aiRun.startedAt} artUrl={badgeAsset(badge.imageUrl)} saving={status === 'Saving the kit…'} />}
        {status && !aiRun && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/40">
            <div className="flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin" />{status}</div>
          </div>
        )}
      </div>

      <aside className="w-[408px] shrink-0 border-l border-slate-800 bg-slate-900 flex flex-col">
        {backTo && (
          <button onClick={onClose} disabled={!!status} title="Your unsaved changes here are kept as a draft"
            className="flex items-center gap-2 px-4 py-2 border-b border-slate-800 text-xs font-semibold text-slate-400 hover:text-ink hover:bg-slate-800/60 disabled:opacity-40">
            <ArrowLeft size={14} />Back to {backTo}
          </button>
        )}
        <div className="flex items-center px-4 py-3 border-b border-slate-800">
          <h2 className="font-bold text-ink">Relief Studio</h2>
          <span className="ml-2 text-xs text-slate-500 truncate">{badge.name}</span>
          <button onClick={() => undoRedo.current(false)} disabled={!kit} title="Undo (Ctrl+Z)" aria-label="Undo" className="ml-auto w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-ink hover:bg-slate-800 disabled:opacity-30"><Undo2 size={16} /></button>
          <button onClick={() => undoRedo.current(true)} disabled={!kit} title="Redo (Ctrl+Y)" aria-label="Redo" className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-ink hover:bg-slate-800 disabled:opacity-30"><Redo2 size={16} /></button>
          <button onClick={onClose} disabled={!!status} aria-label={backTo ? `Back to ${backTo}` : 'Close'} title={backTo ? `Back to ${backTo}` : undefined} className="disabled:opacity-30 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-ink hover:bg-slate-800"><X size={18} /></button>
        </div>
        {/* The panel follows the view picker: the Depth view opens the Depth map's own editor (its
            post-processing); every other view shows the tabs */}
        {mapView ? (
          <div className="flex items-center gap-2 m-3 mb-0 rounded-xl bg-slate-800 px-3 py-2">
            <span className="text-xs font-semibold text-ink">{view === 'depth' ? 'Depth map' : 'Pieces'}</span>
            <span className="text-[0.6875rem] text-slate-400">post-processing the generated map</span>
            <button type="button" onClick={() => setView('art')} className="ml-auto rounded-md px-2 py-0.5 text-[0.6875rem] text-slate-300 hover:bg-slate-700">Back to Art</button>
          </div>
        ) : (
          <div className="grid grid-cols-4 gap-1 m-3 mb-0 p-1 rounded-xl bg-slate-800">
            {TABS.map(([t, label]) => (
              <button key={t} onClick={() => openTab(t)} className={cn('py-1.5 rounded-lg text-xs font-semibold', tab === t ? 'bg-slate-600 text-ink' : 'text-slate-400')}>{label}</button>
            ))}
          </div>
        )}

        <div className={cn('flex-1 min-h-0 p-4 flex flex-col gap-5 overflow-y-auto', status && 'pointer-events-none opacity-60')} aria-busy={!!status}>
          {showRestored && (
            <div className="rounded-xl border border-amber-700/50 bg-amber-900/20 p-3 text-xs text-amber-200 flex items-center gap-2">
              Restored your unsaved changes.
              <button onClick={discardDraft} className="ml-auto underline">Discard</button>
            </div>
          )}
          {view === 'pieces' && (kit
            ? <PieceMapEditor value={settings.pieceMap} kit={kit} tick={piecesTick} onChange={(pieceMap) => set({ pieceMap })} />
            : <p className="text-xs text-slate-500">Loading the maps…</p>)}
          {view === 'depth' && (kit?.preview.smooth
            ? <DepthMapEditor value={settings.depthMap} hasPatina={!!kit.preview.patina} onChange={(depthMap) => set({ depthMap })} />
            : <p className="text-xs text-slate-500">{kit ? 'This pin’s maps are from before the Depth editor — generate them again (badge editor → 3D maps) to edit its depth map.' : 'Loading the maps…'}</p>)}
          {!mapView && tab === 'relief' && (
            <fieldset disabled={!kit} className={cn('flex flex-col gap-4', !kit && 'opacity-40')}>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-800">
                {(['smooth', 'stepped'] as const).map((m) => (
                  <button key={m} onClick={() => setSettings((s) => switchMode(s, m))} className={cn('py-1.5 rounded-lg text-xs font-semibold capitalize', settings.mode === m ? 'bg-slate-600 text-ink' : 'text-slate-400')}>{m}</button>
                ))}
              </div>
              {OLD_SHAPE && stepped && (
                <>
                  <Slider label="Levels" value={settings.levels} min={2} max={24} step={1} fmt={(v) => String(v)} onChange={(levels) => set({ levels, off: settings.off.filter((r) => r < levels) })}
                    def={DEFAULT_RELIEF.levels} hint="Few ← → many" />
                  {settings.levelRule === 'depth' && (
                    <div className="rounded-xl border border-amber-700/50 bg-amber-900/20 p-3 text-xs text-amber-200 flex flex-col gap-2">
                      This relief ranks its levels the old way, by each piece&apos;s depth over the whole pin.
                      <button onClick={() => set({ levelRule: 'borders', pieces: {}, off: [] })} className="btn-secondary !py-1.5 text-xs self-start">Rank by borders instead</button>
                      <span className="text-[0.6875rem] text-amber-200/70">Usually far better: each piece is ranked against the pieces around it. Clears this relief&apos;s per-piece level moves.</span>
                    </div>
                  )}
                  {composed && composed.rankArea.length > 0 && (
                    <div className="flex flex-col gap-1">
                      {Array.from(composed.rankArea, (_, r) => r).reverse().map((r) => {
                        const off = settings.off.includes(r)
                        // every piece the analysis put on this level, to move or finish together
                        const onLevel = () => Array.from(composed.rank, (x, p) => (x === r ? p : 0)).filter((p) => p > 0)
                        return (
                          <div key={r} className={cn('flex items-center gap-2 px-2 py-1 rounded-lg text-xs hover:bg-slate-800', off && 'opacity-45')}>
                            <span className="w-3 h-3 rounded-sm" style={{ background: levelColor(r, composed.rankArea.length) }} />
                            <span className={cn(off && 'line-through')}>Level {r + 1}{r === 0 ? ' · lowest' : r === composed.rankArea.length - 1 ? ' · highest' : ''}</span>
                            <span className="ml-auto tabular-nums text-slate-500">{Math.round(composed.rankArea[r] * 100)}%</span>
                            <button type="button" onClick={() => { const ps = onLevel(); if (ps.length) { setSelected(ps[0]); setOthers(ps.slice(1)); anchor.current = ps[0] } }}
                              title="Select every piece on this level" className="px-1.5 rounded text-[0.6875rem] text-slate-400 hover:text-ink hover:bg-slate-700">Select</button>
                            <button type="button" onClick={() => toggleLevel(r)} title={off ? 'Switch this level on' : 'Switch this level off'} aria-label={off ? 'Switch on' : 'Switch off'} className="text-slate-400 hover:text-ink">
                              {off ? <EyeOff size={13} /> : <Eye size={13} />}
                            </button>
                          </div>
                        )
                      })}
                      <span className="text-[0.6875rem] text-slate-500">A level switched off joins the nearest one.</span>
                    </div>
                  )}
                </>
              )}
              {stepped && kit?.preview.smooth && (<>
                <Slider label="Steps" value={settings.stepCount ?? 0} min={0} max={40} step={1} fmt={(v) => (v >= 2 ? `${v} steps` : 'Every piece')} onChange={(v) => set({ stepCount: v < 2 ? 0 : v })}
                  def={0} hint="Every piece its own height ← → fewer, bolder steps" />
                <Slider label="Engraving" value={settings.engrave ?? DEFAULT_RELIEF.engrave ?? 0} min={0} max={1} step={0.01} fmt={(v) => (v > 0 ? `${Math.round(v * 100)}%` : 'Off')} onChange={(engrave) => set({ engrave })}
                  def={DEFAULT_RELIEF.engrave} hint="Flat tops ← → the sculpt cut into them" />
              </>)}
              {stepped && kit?.preview.smooth && (
                <Slider label="Smooth edges" value={settings.stepEdge ?? DEFAULT_RELIEF.stepEdge ?? 0} min={0} max={1} step={0.01} fmt={(v) => (v > 0 ? `${Math.round(v * 100)}%` : 'Crisp')} onChange={(stepEdge) => set({ stepEdge })}
                  def={DEFAULT_RELIEF.stepEdge} hint="Sharp walls ← → rounded over" />
              )}
              {OLD_SHAPE && <Slider label="Soften steps" value={settings.soften} min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(soften) => set({ soften })}
                def={DEFAULT_RELIEF.soften} hint="Sharp ← → rounded" />}
              <Slider label="Depth" value={settings.depth} min={0.008} max={0.06} step={0.001} fmt={(v) => `${(v * 100).toFixed(1)}%`} onChange={(depth) => set({ depth })}
                def={DEFAULT_RELIEF.depth} hint="Shallow ← → deep" />
              <Slider label="Gold walls" value={settings.wall} min={0} max={0.7} step={0.01} fmt={(v) => (v > 0 ? `${Math.round((v / 0.7) * 100)}%` : 'Off')} onChange={(wall) => set({ wall })}
                def={DEFAULT_RELIEF.wall} hint="Art down every slope ← → gold on gentler slopes too" />
              <p className="-mt-2 text-[0.6875rem] leading-snug text-slate-500">The art is printed straight on, so steep slopes smear it into streaks — Gold walls strikes them in plain metal (the Body tab&apos;s), like a real die-struck pin.</p>
              {kit && (
                <div className="flex flex-col gap-2 rounded-xl border border-slate-800 p-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-300">Height layers</span>
                    <span className="text-[0.6875rem] text-slate-500">{settings.mode === 'stepped' ? 'one step each' : 'more or less depth'}</span>
                  </div>
                  <p className="text-[0.6875rem] leading-snug text-slate-500">Pick pieces on the pin (Shift for more, hold Tab to paint), then put them in a layer — everything in a layer gets the same height{settings.mode === 'stepped' ? '' : ' (each piece keeps its own sculpting)'}.</p>
                  {heightLayers.map((l) => {
                    const on = activeHeight === l.id
                    const nat = layerNaturalStep(kit.preview, settings, l.pieces)
                    return (
                      <div key={l.id} onMouseEnter={() => setHoverPieces(l.pieces)} onMouseLeave={() => setHoverPieces([])}
                        className={cn('flex flex-col gap-2 rounded-lg border p-2', on ? 'border-amber-500/60 bg-slate-800/40' : 'border-slate-800')}>
                        <div className="flex items-center gap-2">
                          <button type="button" onClick={() => pickHeightLayer(l)} title="Select its pieces" className="min-w-0 flex-1 text-left">
                            <input value={l.name} onClick={(e) => e.stopPropagation()} onChange={(e) => setHeightLayer(l.id, { name: e.target.value })}
                              className="w-full truncate bg-transparent text-xs font-semibold text-ink outline-none" aria-label="Layer name" />
                            <span className="block text-[0.6875rem] text-slate-500">{l.pieces.length} piece{l.pieces.length === 1 ? '' : 's'}{on ? ' · selected' : ' · click to select'}</span>
                          </button>
                          {selection.length > 0 && <button type="button" onClick={() => addToHeightLayer(l.id)} className="rounded-md px-2 py-0.5 text-[0.6875rem] text-slate-300 hover:bg-slate-700">+ {selection.length}</button>}
                          <button type="button" onClick={() => { editHeightLayers((ls) => ls.filter((x) => x.id !== l.id)); if (on) setActiveHeight(null) }} aria-label="Delete layer" title="Delete layer (its pieces go back to as made)"
                            className="w-6 h-6 flex items-center justify-center rounded text-slate-500 hover:text-ink hover:bg-slate-800"><X size={13} /></button>
                        </div>
                        {settings.mode === 'stepped'
                          ? <Slider label="Step height" value={snapStep(l.step ?? nat)} min={-0.25} max={1.25} step={stepsN >= 2 ? 1 / (stepsN - 1) : 0.01}
                              fmt={(x) => (l.step === undefined ? 'As made' : stepsN >= 2 ? `step ${Math.round(x * (stepsN - 1)) + 1} of ${stepsN}` : `${Math.round(x * 100)}%`)}
                              onChange={(step) => setHeightLayer(l.id, { step: snapStep(step) })}
                              def={snapStep(nat)} hint="Lowest step ← → highest (past them the pin gets deeper)" />
                          : <Slider label="Depth" value={l.push ?? 0} min={-0.5} max={0.5} step={0.01} fmt={(x) => (x === 0 ? 'Level' : x > 0 ? `+${Math.round(x * 100)}%` : `−${Math.round(-x * 100)}%`)} onChange={(push) => setHeightLayer(l.id, { push })}
                              def={0} hint="Pushed in ← → raised" />}
                      </div>
                    )
                  })}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={newHeightLayer} disabled={!selection.length}
                      className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40">
                      New layer{selection.length ? ` from ${selection.length} piece${selection.length === 1 ? '' : 's'}` : ' — pick pieces first'}
                    </button>
                    {selection.some((p) => heightLayers.some((l) => l.pieces.includes(p))) && (
                      <button type="button" onClick={() => editHeightLayers((ls) => withoutH(ls, selection))} className="rounded-lg px-3 py-1.5 text-xs text-slate-400 hover:bg-slate-800">Take out of layers</button>
                    )}
                  </div>
                </div>
              )}
              {OLD_SHAPE && (<>
              <Slider label="Sculpt detail" value={settings.detail} min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(detail) => set({ detail })}
                def={DEFAULT_RELIEF.detail} hint="Plain ← → detailed" />
              {settings.artHoles && <Slider label="Hole edges" value={settings.holeSmooth} min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(holeSmooth) => set({ holeSmooth })}
                def={DEFAULT_RELIEF.holeSmooth} hint="Ragged ← → smooth" />}
              </>)}
              {SHAPE_KEYS.some((key) => JSON.stringify(settings[key]) !== JSON.stringify(DEFAULT_RELIEF[key])) && (
                <button type="button" onClick={() => set(Object.fromEntries(SHAPE_KEYS.map((key) => [key, DEFAULT_RELIEF[key]])) as Partial<ReliefSettings>)}
                  className="self-start text-[0.6875rem] text-slate-400 underline"><RotateCcw size={11} className="inline mr-1" />Back to the default shape</button>
              )}

              {OLD_SHAPE && <div className="flex flex-col gap-2 rounded-xl border border-slate-800 p-3">
                <span className="text-xs font-semibold text-slate-300">
                  {selection.length > 1 ? `${selection.length} pieces — changes apply to all` : selected ? `Piece #${selected}` : 'No piece selected'}
                  {selected > 0 && kit && <span className="font-normal text-slate-500"> · {selected <= kit.preview.objects ? 'object' : 'area between objects'}{stepped && composed && selected && composed.natural[selected] >= 0 ? ` · ${levelName(pieceLevel).toLowerCase()}` : ''}</span>}
                </span>
                {selected ? (
                  <>
                    <div>
                      <span className="flex items-center text-xs font-semibold text-slate-300">
                        Raise / lower
                        <button type="button" onClick={() => setRaise(clampOffset(offset - (stepped ? 1 : 0.1)))} disabled={offset <= range.min} title="Lower" aria-label="Lower"
                          className="ml-auto mr-1 w-6 h-6 flex items-center justify-center rounded-md bg-slate-800 text-slate-300 hover:bg-slate-700 disabled:opacity-30"><Minus size={12} /></button>
                        <button type="button" onClick={() => setRaise(clampOffset(offset + (stepped ? 1 : 0.1)))} disabled={offset >= range.max} title="Raise" aria-label="Raise"
                          className="mr-1 w-6 h-6 flex items-center justify-center rounded-md bg-slate-800 text-slate-300 hover:bg-slate-700 disabled:opacity-30"><Plus size={12} /></button>
                        <input type="number" value={offset} step={stepped ? 1 : 0.1} min={range.min} max={range.max}
                          onChange={(e) => setRaise(clampOffset(Number(e.target.value) || 0))}
                          className="w-16 rounded-md bg-slate-800 px-2 py-0.5 text-right tabular-nums text-slate-200" aria-label="Raise or lower, 0 = as analyzed" />
                      </span>
                      <input type="range" min={range.min} max={range.max} step={stepped ? 1 : 0.1} value={offset}
                        onChange={(e) => setRaise(Number(e.target.value))} className="w-full accent-amber-500" />
                      <span className="block text-[0.6875rem] text-slate-500">
                        {stepped ? (composed && composed.natural[selected] >= 0 ? levelName(pieceLevel) : 'Not on a level') : 'In tenths of the height'} · 0 = as analyzed
                        {stepped && selection.length > 1 && ' · moves all selected'}
                      </span>
                    </div>
                    <Slider label="Flatten" value={flat} min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setPiece('flat', v)}
                      def={settings.flatDefault} hint="As sculpted ← → flat" />
                    <Slider label="Smooth edges" value={soft} min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setPiece('soft', v)}
                      def={0} hint="Crisp ← → blended" />
                  </>
                ) : (
                  <span className="text-[0.6875rem] text-slate-500">Click part of the pin to shape just that piece.</span>
                )}
                {moved > 0 && <button onClick={() => set({ pieces: {}, soft: {}, flat: {} })} className="text-[0.6875rem] text-slate-400 underline self-start"><RotateCcw size={11} className="inline mr-1" />Reset every piece</button>}
              </div>}

              <details className="rounded-xl border border-slate-800 p-3 text-xs">
                <summary className="cursor-pointer font-semibold text-slate-300">Re-analyze the art</summary>
                <div className="flex flex-col gap-2 mt-2">
                  <div className="flex items-center gap-2">
                    <span className={cn('w-2 h-2 rounded-full', server === null ? 'bg-slate-600' : server ? 'bg-emerald-500' : 'bg-red-500')} />
                    {server === null ? 'Checking the analysis server…' : server ? `HavenRelief ready (${new URL(reliefServerUrl()).host})` : 'Analysis server not running'}
                    {server === false && <button onClick={checkServer} className="ml-auto underline text-slate-400">Retry</button>}
                  </div>
                  {serverProblem && <p className="text-[0.6875rem] leading-snug text-amber-500">{serverProblem}</p>}
                  {server === false && reliefIsLocal() && <LocalHelp />}
                  <input ref={fileInput} type="file" accept="image/png,image/webp,image/jpeg" className="file:mr-2 file:rounded-lg file:border-0 file:bg-slate-800 file:px-2 file:py-1 file:text-slate-300" />
                  <div className="flex gap-2">
                    <select value={quality} onChange={(e) => setQuality(e.target.value as typeof quality)} className="input-field !py-1.5 text-xs flex-1">
                      <option value="fast">Fast (draft)</option>
                      <option value="normal">Normal</option>
                      <option value="high">High (best detail)</option>
                    </select>
                    <button onClick={analyze} disabled={!server || !!status} className="btn-secondary !py-1.5 text-xs disabled:opacity-50"><Sparkles size={14} />Analyze</button>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-300" title="On: see-through areas inside the art become holes. Off: only the outside is cut. Analyze again after changing it.">
                    <input type="checkbox" checked={settings.artHoles} onChange={(e) => set({ artHoles: e.target.checked })} />
                    Use transparency as holes
                  </label>
                  <span className="text-[0.6875rem] text-slate-500">Analyzing starts the pieces over.</span>
                  {reliefIsLocal() && (
                    <div className="flex flex-col gap-1.5 rounded-lg border border-amber-500/40 p-2">
                      <button onClick={comparePipelines} disabled={!server || !!status} className="btn-secondary justify-center !py-1.5 text-xs disabled:opacity-50">
                        <Sparkles size={14} />Compare new vs old pipeline
                      </button>
                      <span className="text-[0.6875rem] leading-snug text-slate-500">Temporary: a New / Old switch in the 3D view. This computer only.</span>
                    </div>
                  )}
                </div>
              </details>
            </fieldset>
          )}

          {!mapView && tab === 'details' && (
            <fieldset disabled={!kit} className={cn('flex flex-col gap-4', !kit && 'opacity-40')}>
              <p className="text-[0.6875rem] leading-snug text-slate-500" title="Blue faces you, red leans right, green leans up">
                How the surface catches the light — shown as colours while this tab is open.
              </p>
              <Slider label="Shading detail" value={settings.normalStrength} min={0} max={4} step={0.05} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(normalStrength) => set({ normalStrength })}
                def={DEFAULT_RELIEF.normalStrength} hint="None ← → exaggerated" />
              <div className="flex flex-col gap-2 rounded-xl border border-slate-800 p-3">
                <span className="text-xs font-semibold text-slate-300">Recalculate Normals</span>
                <span className="text-[0.6875rem] leading-snug text-slate-500">If the shading looks weak or wrong. Shape and finishes stay. About a minute.</span>
                <button onClick={recalcNormals} disabled={!server || !!status} className="btn-secondary justify-center text-xs disabled:opacity-50">
                  <Sparkles size={14} />Recalculate Normals
                </button>
                {server === false && <span className="text-[0.6875rem] text-amber-500">The relief server isn’t running.</span>}
              </div>
            </fieldset>
          )}

          {!mapView && tab === 'body' && (
            <fieldset disabled={!kit} className={cn('flex flex-col gap-4', !kit && 'opacity-40')}>
              <Section title="Metal" sub="sides, back and walls">
                <MetalChips label="Metal" value={settings.metalColor} onChange={(metalColor) => set({ metalColor })} store="reliefStudio.customMetal" />
                <Slider label="Roughness" value={settings.metalRough} min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(metalRough) => set({ metalRough })}
                  def={DEFAULT_METAL.rough} hint="Mirror ← → satin" />
              </Section>
              <Section title="Shape" sub="the pin’s body">
                <Slider label="Thickness" value={settings.backing} min={0.003} max={0.15} step={0.0005} fmt={(v) => `${Math.round((v / DEFAULT_BACKING) * 100)}%`}
                  onChange={(backing) => set({ backing })}
                  def={DEFAULT_BACKING} mark="Standard" hint="Thin ← → thick" />
                <Choice label="Edge" value={settings.edge} options={[['sharp', 'Straight'], ['soft', 'Soft bevel'], ['hard', 'Hard bevel']]}
                  onChange={(edge) => set({ edge })} />
                {settings.edge !== 'sharp' && (
                  <Slider label="Bevel" value={settings.bevel} min={0.001} max={SOFT_EDGE_MAX} step={0.0001} curve={2}
                    fmt={(v) => `${(v * 100).toFixed(1)}%`} onChange={(bevel) => set({ bevel })}
                    def={DEFAULT_RELIEF.bevel} hint="Small ← → large" />
                )}
              </Section>
              <Section title="Back" sub="what’s behind the pin">
                <Choice label="Pin back" value={settings.pinBack} options={[['none', 'None'], ...PIN_BACKS.map((pb) => [pb.id, pb.label] as [PinBackId, string])]}
                  onChange={(pinBack) => set({ pinBack })} />
                {settings.pinBack !== 'none' && (<>
                  <div className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-slate-300">Pin back colour</span>
                    <MetalChips label="Pin back colour" value={settings.hardwareColor} onChange={(hardwareColor) => set({ hardwareColor })} store="reliefStudio.customHardware" match="Match pin" />
                  </div>
                  <Slider label="Size" value={settings.hardwareSize} min={0.5} max={2} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`}
                    onChange={(hardwareSize) => set({ hardwareSize })} def={DEFAULT_RELIEF.hardwareSize} hint="Small ← → big" />
                  <Slider label="Across" value={settings.hardwareX} min={-0.35} max={0.35} step={0.005} fmt={(v) => `${Math.round(v * 100)}`}
                    onChange={(hardwareX) => set({ hardwareX })} def={0} mark="Middle" hint="Left ← → right" />
                  <Slider label="Up / down" value={settings.hardwareY} min={-0.35} max={0.35} step={0.005} fmt={(v) => `${Math.round(v * 100)}`}
                    onChange={(hardwareY) => set({ hardwareY })} def={0} mark="Middle" hint="Down ← → up" />
                </>)}
                <Choice label="Back finish" value={settings.backFinish} cols={3} onChange={(backFinish) => set({ backFinish })}
                  options={[['brushed', 'Brushed'], ['polished', 'Polished'], ['waffle', 'Waffle'], ['sunburst', 'Sunburst'], ['rings', 'Rings'],
                    ['diamond', 'Diamond'], ['honeycomb', 'Honeycomb'], ['hammered', 'Hammered'], ['custom', 'Your own']]} />
                {settings.backFinish === 'custom' && (
                  <div className="flex items-center gap-2">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a Storage upload, shown as is */}
                    {settings.backImage && <img src={badgeAsset(settings.backImage)} alt="" className="w-10 h-10 rounded border border-slate-700 bg-slate-900 object-contain" />}
                    <button type="button" onClick={() => backInput.current?.click()} disabled={uploadingBack}
                      className="flex-1 rounded-lg border border-slate-700 px-2 py-1.5 text-xs font-semibold text-slate-300 hover:border-slate-500 disabled:opacity-50">
                      {uploadingBack ? 'Uploading…' : settings.backImage ? 'Change picture' : 'Upload a picture'}
                    </button>
                    <input ref={backInput} type="file" accept="image/*" className="hidden" onChange={(e) => void uploadBack(e.target.files?.[0])} />
                  </div>
                )}
                {settings.backFinish === 'custom' && (
                  <p className="text-[0.625rem] text-slate-500">Solid parts of a transparent picture stand up; otherwise light stands up and dark sinks in.</p>
                )}
                {settings.backFinish === 'custom' && settings.backImage && (
                  <Choice label="Repeat" value={settings.backTile ? 'tile' : 'once'} options={[['once', 'Once'], ['tile', 'Tiled']]}
                    onChange={(v) => set({ backTile: v === 'tile' })} />
                )}
                {RAISED_BACKS.includes(settings.backFinish) && (<>
                  <Slider label="Height" value={settings.backHeight} min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`}
                    onChange={(backHeight) => set({ backHeight })} def={DEFAULT_RELIEF.backHeight} hint="Flat ← → deep" />
                  <Slider label="Size" value={settings.backScale} min={0.4} max={3} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`}
                    onChange={(backScale) => set({ backScale })} def={DEFAULT_RELIEF.backScale} hint="Fine ← → bold" />
                  <Slider label="Angle" value={settings.backAngle} min={0} max={180} step={1} fmt={(v) => `${Math.round(v)}°`}
                    onChange={(backAngle) => set({ backAngle })} def={DEFAULT_RELIEF.backAngle} hint="Turn the pattern" />
                </>)}
              </Section>
            </fieldset>
          )}

          {!mapView && tab === 'finish' && (
            <fieldset disabled={!kit} className={cn('flex flex-col gap-4', !kit && 'opacity-40')}>
              {/* 1 · pick pieces of the pin, put them in a layer */}
              <section className="flex flex-col gap-2 rounded-xl border border-slate-800 p-3">
                <div className="flex items-baseline gap-2">
                  <span className="text-[0.6875rem] font-bold uppercase tracking-wider text-slate-300">Picked</span>
                  <span className="text-[0.6875rem] text-slate-500">{selection.length ? `${selection.length} piece${selection.length > 1 ? 's' : ''} of the pin` : 'nothing yet'}</span>
                  {selection.length > 0 && <button onClick={() => pick(0)} className="ml-auto text-[0.6875rem] text-slate-400 underline">Clear</button>}
                </div>
                {selection.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button onClick={newLayer} className="btn-secondary !py-1 text-xs"><Plus size={13} />New layer</button>
                    {cur && <button onClick={() => addToLayer(cur.id)} className="btn-secondary !py-1 text-xs max-w-full truncate">Add to “{cur.name || layerLook(cur)}”</button>}
                    {selection.some((p) => layerOf(p)) && <button onClick={takeOutOfLayers} className="text-[0.6875rem] text-slate-400 underline">Take out of layers</button>}
                  </div>
                ) : (
                  <span className="text-[0.6875rem] leading-snug text-slate-500">Pick pieces (Shift-click, or hold Tab and drag), then make them a layer. A layer shares one look.</span>
                )}
              </section>

              {/* 2 · the layers */}
              <section className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <span className="field-label !mb-0">Layers</span>
                  <span className="text-[0.6875rem] text-slate-500">{finishLayers.length}</span>
                  <button onClick={newLayer} className="ml-auto inline-flex items-center gap-1 text-[0.6875rem] text-slate-400 hover:text-ink"><Plus size={12} />{selection.length ? 'New from picked' : 'New layer'}</button>
                </div>
                <div className="rounded-xl border border-slate-800 divide-y divide-slate-800" onMouseLeave={() => setHoverPieces([])}>
                  {finishLayers.map((l) => {
                    const on = l.id === activeLayer
                    return (
                      <div key={l.id} onClick={() => setActiveLayer(on ? null : l.id)} onMouseEnter={() => setHoverPieces(l.pieces)}
                        className={cn('flex items-center gap-2 px-2 py-1.5 cursor-pointer select-none', on ? 'bg-amber-500/25' : 'hover:bg-slate-800')}>
                        <button onClick={(e) => { e.stopPropagation(); toggleLayerHidden(l.id) }} aria-label={l.hidden ? 'Show layer' : 'Hide layer'} className="w-5 shrink-0 flex justify-center text-slate-300 hover:text-ink">
                          {l.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
                        </button>
                        <span className="relative w-8 h-8 shrink-0 rounded-md ring-1 ring-black/30" style={{ background: FINISH_SWATCH[l.material] ?? FINISH_SWATCH[0] }}>
                          {DETAILS.filter((d) => l.details[d.kind]).map((d, i) => (
                            <span key={d.kind} className="absolute bottom-0.5 w-2.5 h-2.5 rounded-full ring-1 ring-black/40" style={{ right: 2 + i * 7, background: DETAIL_SWATCH[d.kind] }} />
                          ))}
                        </span>
                        <span className={cn('flex-1 min-w-0', l.hidden && 'opacity-50')}>
                          <span className="block truncate text-xs font-semibold text-ink">{l.name || layerLook(l)}</span>
                          <span className="block truncate text-[0.6875rem] text-slate-500">{layerLook(l)} · {l.pieces.length} piece{l.pieces.length === 1 ? '' : 's'}</span>
                        </span>
                        {selection.length > 0 && (
                          <button onClick={(e) => { e.stopPropagation(); addToLayer(l.id) }} title="Add the picked pieces to this layer"
                            className="shrink-0 w-6 h-6 flex items-center justify-center rounded-md text-slate-400 hover:text-ink hover:bg-slate-700"><Plus size={13} /></button>
                        )}
                        <button onClick={(e) => { e.stopPropagation(); deleteLayer(l.id) }} aria-label="Delete layer" title="Delete the layer — its pieces go back to Auto"
                          className="shrink-0 w-6 h-6 flex items-center justify-center rounded-md text-slate-500 hover:text-red-500 hover:bg-slate-700"><Trash2 size={13} /></button>
                      </div>
                    )
                  })}
                  {!finishLayers.length && <p className="p-3 text-[0.6875rem] text-slate-500">No layers yet — pick pieces of the pin and make one.</p>}
                </div>
              </section>

              {/* 3 · the open layer's look */}
              {cur ? (
                <section className="flex flex-col gap-3">
                  <div className="flex items-center gap-2">
                    <input value={cur.name} placeholder={layerLook(cur)} onChange={(e) => renameLayer(cur.id, e.target.value)} aria-label="Layer name"
                      className="flex-1 min-w-0 bg-transparent text-sm font-semibold text-ink placeholder:text-slate-400 outline-none border-b border-slate-700 focus:border-slate-500" />
                    {cur.pieces.length > 0 && (
                      <button onClick={() => { setSelected(cur.pieces[0]); setOthers(cur.pieces.slice(1)); anchor.current = cur.pieces[0] }}
                        title="Select this layer's pieces on the pin — e.g. to raise them together on the Relief tab" className="text-[0.6875rem] text-slate-400 underline shrink-0">Select pieces</button>
                    )}
                    <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-slate-800 text-xs" role="group" aria-label="Compare">
                      {([false, true] as const).map((o) => (
                        <button key={String(o)} onClick={() => setOriginal(o)}
                          className={cn('px-2 py-1 rounded-md font-semibold', original === o ? 'bg-slate-600 text-ink' : 'text-slate-400')}>{o ? 'Original' : 'Finished'}</button>
                      ))}
                    </div>
                  </div>
                  {/* 1 · the finish: what the surface is */}
                  <div className="flex flex-col gap-2.5 rounded-xl border border-slate-800 p-3">
                    <div className="flex items-baseline gap-2">
                      <span className="text-[0.6875rem] font-bold uppercase tracking-wider text-slate-300">Finish</span>
                      <span className="text-[0.6875rem] text-slate-500">what the surface is made of</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Finish">
                      {BASE_FINISH_IDS.map((fid) => {
                        const f = FINISHES.find((x) => x.id === fid)!
                        const on = finish === fid
                        return (
                          <button key={fid} role="radio" aria-checked={on} title={f.hint} onClick={() => setMaterial(fid)}
                            className={cn('flex flex-col items-center gap-1 rounded-lg border p-1.5 text-[0.6875rem] font-semibold transition-colors',
                              on ? 'border-amber-500 bg-amber-500/15 text-ink' : 'border-slate-800 text-slate-400 hover:border-slate-600 hover:text-slate-200')}>
                            <span className="w-full h-7 rounded-md ring-1 ring-black/30" style={{ background: FINISH_SWATCH[fid] }} />
                            {f.name}
                          </button>
                        )
                      })}
                    </div>
                    <span className="text-[0.6875rem] text-slate-500">{finishDef?.hint}</span>
                    {finishDef?.params.map((prm) => prm.options ? (
                      <label key={prm.key} className="block">
                        <span className="text-xs font-semibold text-slate-300">{prm.label}</span>
                        <select value={Math.round(cur.opts[prm.key] ?? prm.def)} onChange={(e) => setOpt(prm.key, Number(e.target.value))}
                          className="input-field !py-1.5 text-sm mt-1">
                          {prm.options.map((o, i) => <option key={o} value={i}>{o}</option>)}
                        </select>
                        {prm.hint && <span className="block text-[0.6875rem] text-slate-500 mt-0.5">{prm.hint}</span>}
                      </label>
                    ) : (
                      <Slider key={prm.key} label={prm.label} value={cur.opts[prm.key] ?? prm.def} min={0} max={1} def={prm.def}
                        step={prm.steps ? 1 / (prm.steps - 1) : 0.01} hint={prm.hint}
                        fmt={(v) => (prm.steps ? `${Math.round(v * (prm.steps - 1)) + 1} of ${prm.steps}` : `${Math.round(v * 100)}%`)}
                        onChange={(v) => setOpt(prm.key, v)} />
                    ))}
                  </div>

                  {/* 2 · details: effects layered on top of the finish, any mix */}
                  <div className={cn('flex flex-col gap-2 rounded-xl border border-slate-800 p-3', finish === FINISH_HOLE && 'opacity-40 pointer-events-none')}>
                    <div className="flex items-baseline gap-2">
                      <span className="text-[0.6875rem] font-bold uppercase tracking-wider text-slate-300">Details</span>
                      <span className="text-[0.6875rem] text-slate-500">{finish === FINISH_HOLE ? 'a hole has none' : 'effects on top of the finish — mix any'}</span>
                    </div>
                    {[...DETAILS].reverse().map((d) => {
                      const st = detailState(d.kind)
                      return (
                        <div key={d.kind} className={cn('rounded-lg border transition-colors', st !== 'off' ? 'border-amber-500/50 bg-amber-500/[0.06]' : 'border-slate-800')}>
                          <button onClick={() => toggleDetail(d.kind, st !== 'on')} role="switch" aria-checked={st === 'on'} className="w-full flex items-center gap-2.5 p-2 text-left">
                            <span className="w-8 h-8 shrink-0 rounded-md ring-1 ring-black/30" style={{ background: DETAIL_SWATCH[d.kind] }} />
                            <span className="flex-1 min-w-0">
                              <span className="block text-xs font-semibold text-ink">{d.name}</span>
                              <span className="block text-[0.6875rem] leading-snug text-slate-500">{d.hint}</span>
                            </span>
                            <span className={cn('relative w-8 h-[18px] shrink-0 rounded-full transition-colors', st === 'on' ? 'bg-amber-500' : 'bg-slate-700')}>
                              <span className={cn('absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white shadow transition-all', st === 'on' ? 'left-[16px]' : 'left-[2px]')} />
                            </span>
                          </button>
                          {st !== 'off' && (
                            <div className="flex flex-col gap-2 px-2 pb-2.5">
                              {d.params.map((prm) => prm.options ? (
                                <label key={prm.key} className="block">
                                  <span className="text-xs font-semibold text-slate-300">{prm.label}</span>
                                  <select value={Math.round(detailValue(d.kind, prm.key))} onChange={(e) => setDetailParam(d.kind, prm.key, Number(e.target.value))}
                                    className="input-field !py-1.5 text-sm mt-1">
                                    {prm.options.map((o, i) => <option key={o} value={i}>{o}</option>)}
                                  </select>
                                  {prm.hint && <span className="block text-[0.6875rem] text-slate-500 mt-0.5">{prm.hint}</span>}
                                </label>
                              ) : (
                                <Slider key={prm.key} label={prm.label} value={detailValue(d.kind, prm.key)} min={0} max={1} def={prm.def}
                                  step={prm.steps ? 1 / (prm.steps - 1) : 0.01} hint={prm.hint}
                                  fmt={(v) => (prm.steps ? `${Math.round(v * (prm.steps - 1)) + 1} of ${prm.steps}` : `${Math.round(v * 100)}%`)}
                                  onChange={(v) => setDetailParam(d.kind, prm.key, v)} />
                              ))}
                              {d.kind === 'lenticular' && lentSet && (
                        <div className="flex flex-col gap-1.5">
                          <span className="text-xs font-semibold text-slate-300">Picture set</span>
                          <select value={lentSetIndex} aria-label="Picture set" className="input-field !py-1.5 text-sm"
                            onChange={(e) => (e.target.value === 'new' ? newLentSet() : chooseLentSet(Number(e.target.value)))}>
                            {settings.lenticularSets.map((s, i) => <option key={i} value={i}>{s.name || `Set ${i + 1}`}</option>)}
                            {settings.lenticularSets.length < LENTICULAR_MAX_SETS && <option value="new">＋ New set</option>}
                          </select>
                          <div className="flex items-center gap-2">
                            <input value={lentSet.name} onChange={(e) => setLentSet(lentSetIndex, { name: e.target.value })} placeholder={`Set ${lentSetIndex + 1}`}
                              className="flex-1 min-w-0 bg-transparent text-xs text-ink outline-none border-b border-slate-700 focus:border-slate-500" aria-label="Set name" />
                            {settings.lenticularSets.length > 1 && (
                              <button onClick={() => deleteLentSet(lentSetIndex)} className="text-[0.6875rem] text-slate-400 hover:text-red-500 underline">Delete set</button>
                            )}
                          </div>
                          <span className="text-[0.6875rem] text-slate-500">{lenticularPictures(settings, artUrl)[lentSetIndex].length} of {LENTICULAR_MAX_PER_SET} pictures, left to right · {lentTotal} of {LENTICULAR_MAX_TOTAL} across all sets</span>
                          <label className="flex items-center gap-2 text-xs text-slate-300">
                            <input type="checkbox" checked={lentSet.useArt} onChange={(e) => setLentSet(lentSetIndex, { useArt: e.target.checked })} className="accent-amber-500" />
                            Use pin art as picture 1
                          </label>
                          <div className="grid grid-cols-4 gap-1.5">
                            {lentSet.useArt && artUrl && (
                              <div className="relative">
                                {/* eslint-disable-next-line @next/next/no-img-element -- a small preview */}
                                <img src={badgeAsset(artUrl)} alt="Picture 1: the pin art" className="w-full aspect-square rounded bg-black/40 object-contain ring-1 ring-amber-500/60" />
                                <span className="absolute top-0.5 left-1 text-[0.625rem] font-bold text-white drop-shadow">1</span>
                                <span className="absolute inset-x-0 bottom-0 text-center text-[0.5625rem] font-semibold text-white bg-black/50 rounded-b">Pin art</span>
                              </div>
                            )}
                            {lentSet.frames.map((u, i) => (
                              <div key={u} className="relative group">
                                {/* eslint-disable-next-line @next/next/no-img-element -- a small preview */}
                                <img src={badgeAsset(u)} alt={`Picture ${i + 1}`} className="w-full aspect-square rounded bg-black/40 object-contain" />
                                <span className="absolute top-0.5 left-1 text-[0.625rem] font-bold text-white drop-shadow">{i + 1 + (lentSet.useArt && artUrl ? 1 : 0)}</span>
                                <div className="absolute inset-x-0 bottom-0 hidden group-hover:flex justify-between p-0.5 bg-black/50 rounded-b text-white">
                                  <button onClick={() => moveFrame(i, -1)} disabled={i === 0} aria-label="Move left" className="disabled:opacity-30"><ChevronLeft size={12} /></button>
                                  <button onClick={() => setLentSet(lentSetIndex, { frames: lentSet.frames.filter((_, j) => j !== i) })} aria-label="Remove"><X size={12} /></button>
                                  <button onClick={() => moveFrame(i, 1)} disabled={i === lentSet.frames.length - 1} aria-label="Move right" className="disabled:opacity-30"><ChevronRight size={12} /></button>
                                </div>
                              </div>
                            ))}
                            {lenticularPictures(settings, artUrl)[lentSetIndex].length < LENTICULAR_MAX_PER_SET && lentTotal < LENTICULAR_MAX_TOTAL && (
                              <button onClick={() => frameInput.current?.click()} disabled={uploadingFrames} aria-label="Add pictures"
                                className="aspect-square rounded border border-dashed border-slate-600 flex items-center justify-center text-slate-400 hover:text-ink">
                                {uploadingFrames ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
                              </button>
                            )}
                          </div>
                          <input ref={frameInput} type="file" accept="image/png,image/webp,image/jpeg" multiple hidden onChange={(e) => addFrames(e.target.files)} />
                          <span className="text-[0.6875rem] text-slate-500">Each picture is the whole pin, framed like the art.</span>
                        </div>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>

                  {finish !== FINISH_HOLE && (
                    <Slider label="Feather edges" value={cur.opts.feather ?? 0} min={0} max={1} step={0.01}
                      fmt={(v) => `${Math.round(v * 100)}%`} def={0} hint="Sharp ← → feathered"
                      onChange={(v) => setOpt('feather', v)} />
                  )}
                </section>
              ) : finishLayers.length > 0 && (
                <p className="text-[0.6875rem] text-slate-500">Click a layer to edit its look.</p>
              )}
            </fieldset>
          )}
        </div>

        <div className="px-4 py-3 border-t border-slate-800 flex flex-col gap-2">
          {error && <span className="text-xs text-red-500">{error}</span>}
          {badge.model && <span className="text-[0.6875rem] text-amber-500">This badge has a 3D model, which the viewer shows instead of a relief. Remove it in the editor.</span>}
          <button onClick={apply} disabled={!kit || !!status} className="btn-primary justify-center disabled:opacity-50"><Check size={15} />Save relief to badge</button>
          <span className="text-[0.6875rem] text-slate-500 text-center">
            {kit && unsaved ? <><span className="text-amber-400">● Unsaved</span> · </> : null}
            Goes live for everyone when saved.
          </span>
        </div>
      </aside>
    </div>,
    document.body,
  )
}

// The Body tab's metal presets (`feel`: the chip's tooltip)
const METALS = [
  { name: 'Gold', color: '#d2a44a', feel: 'Warm and classic' }, { name: 'Silver', color: '#c9ccd1', feel: 'Bright and cool' },
  { name: 'Rose gold', color: '#d89b84', feel: 'Soft and warm' }, { name: 'Copper', color: '#c27a4a', feel: 'Rich and earthy' },
  { name: 'Black nickel', color: '#3a3a3e', feel: 'Dark and modern' }, { name: 'Bronze', color: '#8a6a3c', feel: 'Aged and antique' },
  { name: 'Gunmetal', color: '#5b6068', feel: 'Deep steel grey' },
]

/** The metal colour chips (the Body tab's Metal and Pin back colour): the presets, an optional
 *  "match" chip (value '') and a Custom chip that keeps the last colour picked on this computer —
 *  back on a preset and then Custom again returns to it in one click; only a click while on it
 *  opens the picker. */
function MetalChips({ label, value, onChange, store, match }: { label: string; value: string; onChange: (v: string) => void; store: string; match?: string }) {
  const isPreset = (v: string) => v === '' ? !!match : METALS.some((m) => m.color === v.toLowerCase())
  const [saved, setSaved] = useState<string | null>(() => {
    if (!isPreset(value)) return value
    try { return localStorage.getItem(store) } catch { return null }
  })
  useEffect(() => { try { if (saved) localStorage.setItem(store, saved) } catch { /* private mode */ } }, [saved, store])
  const input = useRef<HTMLInputElement>(null)
  const chip = (on: boolean) => cn('relative flex flex-col items-center gap-1 rounded-lg border p-1.5 text-[0.625rem] font-semibold leading-tight',
    on ? 'border-amber-500 bg-amber-500/15 text-ink' : 'border-slate-800 text-slate-400 hover:border-slate-600 hover:text-slate-200')
  const custom = !isPreset(value), swatch = custom ? value : saved
  return (
    <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label={label}>
      {match && (
        <button type="button" role="radio" aria-checked={value === ''} title="The same metal as the pin" onClick={() => onChange('')} className={chip(value === '')}>
          <span className="w-6 h-6 rounded-full ring-1 ring-black/20 border-2 border-dashed border-slate-500" />
          {match}
        </button>
      )}
      {METALS.map((m) => (
        <button key={m.color} type="button" role="radio" aria-checked={value.toLowerCase() === m.color} title={m.feel} onClick={() => onChange(m.color)} className={chip(value.toLowerCase() === m.color)}>
          <span className="w-6 h-6 rounded-full ring-1 ring-black/20" style={{ background: m.color }} />
          {m.name}
        </button>
      ))}
      <button type="button" role="radio" aria-checked={custom} title={custom || !saved ? 'Pick any colour' : 'Your colour — click again to change it'}
        onClick={() => (custom || !saved ? input.current?.click() : onChange(saved))} className={chip(custom)}>
        <span className="w-6 h-6 rounded-full ring-1 ring-black/20" style={{ background: swatch ?? 'conic-gradient(#d2a44a, #c9ccd1, #d89b84, #c27a4a, #3a3a3e, #8a6a3c, #d2a44a)' }} />
        Custom
        <input ref={input} type="color" value={swatch ?? (value || '#d2a44a')} tabIndex={-1} aria-hidden
          onChange={(e) => { setSaved(e.target.value); onChange(e.target.value) }} className="absolute inset-0 w-full h-full opacity-0 pointer-events-none" />
      </button>
    </div>
  )
}

/** A panel section: a short title, a few words saying what it's for, then its controls. */
function Section({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-800 p-3">
      <div className="flex items-baseline gap-2">
        <span className="text-[0.6875rem] font-bold uppercase tracking-wider text-slate-300">{title}</span>
        {sub && <span className="text-[0.6875rem] text-slate-500">{sub}</span>}
      </div>
      {children}
    </div>
  )
}

// Little previews for the Finish tab's finish tiles and detail switches
const FINISH_SWATCH: Record<number, string> = {
  0: 'linear-gradient(135deg, #6d5d4b, #b9a385 55%, #8a7660)',
  1: 'radial-gradient(circle at 28% 30%, rgba(255,255,255,0.75) 0 10%, transparent 24%), linear-gradient(135deg, #c0394f, #7e1f33)',
  2: 'linear-gradient(135deg, #7a5618 0%, #f6d97c 38%, #a8792a 55%, #ffe9a8 75%, #8f6620 100%)',
  3: 'radial-gradient(circle at 32% 28%, rgba(255,255,255,0.9) 0 6%, transparent 18%), radial-gradient(circle at 50% 60%, #5fe3b4, #0d6a50 70%)',
  4: 'linear-gradient(120deg, #ff9ad5, #9af7ff 30%, #fff79a 55%, #b79aff 80%, #ff9ad5)',
  6: 'repeating-conic-gradient(#2a2622 0 25%, #4a443d 0 50%) 50% / 10px 10px',
}
const DETAIL_SWATCH: Record<DetailKind, string> = {
  lenticular: 'repeating-linear-gradient(90deg, #c2416f 0 4px, #3f6fd1 4px 8px)',
  fresnel: 'conic-gradient(#ff5a5a, #ffd23f, #5aff8a, #3fd2ff, #8a5aff, #ff5ad2, #ff5a5a)',
  foil: 'repeating-linear-gradient(62deg, #f2efe8 0 1.5px, #8c8a86 1.5px 3.5px), linear-gradient(135deg, #ccc, #777)',
}

/** Every slider in the Studio: its value as a number, a notch at its default and one reset (↺, shown
 *  once it's moved off it). A hint written "A ← → B" labels the two ends; any other hint is the ⓘ
 *  tooltip. `onStart`: the first move of a drag (e.g. turning the pin to where it shows). */
// The Depth editor: post-processing of the generated maps into the height (lib/reliefStudio.ts
// smoothHeight) — the broad shape's source, the normals' fine detail, grain, levels. Smooth shows it
// as it is; Stepped's flat tops follow it. Opened from the Depth view too (it's the Relief tab's top).
function PieceMapEditor({ value, kit, tick, onChange }: {
  value?: Partial<PieceMap>; kit: ReliefKit; tick: number; onChange: (v: PieceMap) => void
}) {
  const v = { ...DEFAULT_PIECE_MAP, ...value }
  const put = (p: Partial<PieceMap>) => onChange({ ...v, ...p })
  const changed = JSON.stringify(v) !== JSON.stringify(DEFAULT_PIECE_MAP)
  const count = useMemo(() => {
    const seen = new Uint8Array(kit.preview.pieceCount + 1)
    let c = 0
    const ps = kit.preview.pieces
    for (let i = 0; i < ps.length; i++) { const p = ps[i]; if (p && !seen[p]) { seen[p] = 1; c++ } }
    return c
    // tick: the map was rewritten in place
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kit, tick])
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[0.6875rem] leading-snug text-slate-500">Cleans the piece map on the left — Stepped&apos;s flat tops, the finishes and selecting all follow it. Pieces keep their names, finishes and layers. {count} pieces now.</p>
      <Slider label="Clean up specks" value={v.specks} min={0} max={1500} step={5} curve={2} fmt={(x) => (x > 0 ? `under ${Math.round(x)} px` : 'Off')} onChange={(specks) => put({ specks })}
        def={DEFAULT_PIECE_MAP.specks} hint="As made ← → bigger bits join their neighbours" />
      <Slider label="Smooth borders" value={v.smooth} min={0} max={1} step={0.01} fmt={(x) => (x > 0 ? `${Math.round(x * 100)}%` : 'Off')} onChange={(smooth) => put({ smooth })}
        def={DEFAULT_PIECE_MAP.smooth} hint="As made ← → rounder, calmer edges" />
      <p className="text-[0.6875rem] leading-snug text-slate-500">To soften the height where pieces meet, use Smooth edges under Relief → Stepped.</p>
      {changed && <button type="button" onClick={() => onChange(DEFAULT_PIECE_MAP)} className="self-start text-[0.6875rem] text-slate-400 underline"><RotateCcw size={11} className="inline mr-1" />Pieces as generated</button>}
    </div>
  )
}

function DepthMapEditor({ value, hasPatina, onChange }: {
  value?: Partial<DepthMap>; hasPatina: boolean; onChange: (v: DepthMap) => void
}) {
  const v = { ...DEFAULT_DEPTH_MAP, ...value }
  const put = (p: Partial<DepthMap>) => onChange({ ...v, ...p })
  const pct = (x: number) => `${Math.round(x * 100)}%`
  const changed = JSON.stringify(v) !== JSON.stringify(DEFAULT_DEPTH_MAP)
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[0.6875rem] leading-snug text-slate-500">The map on the left is what you&apos;re shaping: Smooth uses it as it is, Stepped&apos;s flat tops follow it. Highlight off shows the pin itself.</p>
      {hasPatina && <Slider label="Broad shape" value={v.mix} min={0} max={1} step={0.01} fmt={(x) => (x <= 0 ? 'Hi3D' : x >= 1 ? 'PATINA' : `${pct(1 - x)} / ${pct(x)}`)} onChange={(mix) => put({ mix })}
        def={DEFAULT_DEPTH_MAP.mix} hint="Hi3D ← → PATINA" />}
      <Slider label="Fine detail" value={v.fine} min={0} max={1.5} step={0.01} fmt={pct} onChange={(fine) => put({ fine })}
        def={DEFAULT_DEPTH_MAP.fine} hint="Broad shape only ← → more sculpting" />
      <Slider label="Detail size" value={v.size} min={6} max={80} step={1} fmt={(x) => `${Math.round(x)} px`} onChange={(size) => put({ size })}
        def={DEFAULT_DEPTH_MAP.size} hint="Only the finest ← → bigger shapes from the normals" />
      <Slider label="Smooth out grain" value={v.grain} min={0} max={1} step={0.01} fmt={(x) => (x > 0 ? pct(x) : 'Off')} onChange={(grain) => put({ grain })}
        def={DEFAULT_DEPTH_MAP.grain} hint="As made ← → smoothed" />
      <div className="flex flex-col gap-2 rounded-lg bg-slate-800/40 p-2">
        <span className="text-[0.6875rem] font-semibold text-slate-400">Levels</span>
        <Slider label="Floor" value={v.black} min={0} max={0.6} step={0.01} fmt={(x) => (x > 0 ? pct(x) : 'As made')} onChange={(black) => put({ black: Math.min(black, v.white - 0.05) })}
          def={DEFAULT_DEPTH_MAP.black} hint="Everything this low or lower goes flat" />
        <Slider label="Top" value={v.white} min={0.4} max={1} step={0.01} fmt={(x) => (x < 1 ? pct(x) : 'As made')} onChange={(white) => put({ white: Math.max(white, v.black + 0.05) })}
          def={DEFAULT_DEPTH_MAP.white} hint="Everything this high or higher is the top" />
        <Slider label="Midtones" value={v.mid} min={-1} max={1} step={0.01} fmt={(x) => (x === 0 ? 'As made' : x > 0 ? `+${pct(x)}` : `−${pct(-x)}`)} onChange={(mid) => put({ mid })}
          def={DEFAULT_DEPTH_MAP.mid} hint="Lower ← → higher" />
      </div>
      {changed && <button type="button" onClick={() => onChange(DEFAULT_DEPTH_MAP)} className="self-start text-[0.6875rem] text-slate-400 underline"><RotateCcw size={11} className="inline mr-1" />Depth map as generated</button>}
    </div>
  )
}

function Slider({ label, value, min, max, step, fmt, onChange, hint, def, mark, onStart, curve = 1 }: {
  label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void
  hint?: string; def?: number; mark?: string; onStart?: () => void
  /** > 1 spreads the small values over more of the track: value = min + (max − min) × position^curve */
  curve?: number
}) {
  const toPos = (v: number) => Math.pow(Math.min(1, Math.max(0, (v - min) / (max - min))), 1 / curve)
  const fromPos = (p: number) => { const v = min + (max - min) * Math.pow(p, curve); return Math.round(v / step) * step }
  const ends = hint?.includes('←') && hint.includes('→') ? hint.split(/\s*←\s*→\s*/) : null
  const info = ends ? undefined : hint
  const moved = def !== undefined && Math.abs(value - def) > step / 2
  const at = def === undefined ? null : toPos(def) * 100
  return (
    <div className="block">
      <span className="flex items-center gap-1 text-xs font-semibold text-slate-300">
        {label}
        {info && <span title={info} className="cursor-help text-slate-500"><Info size={11} /></span>}
        <span className="ml-auto tabular-nums text-slate-400">{fmt(value)}</span>
        <button type="button" onClick={() => def !== undefined && onChange(def)} title={`Reset to ${def === undefined ? '' : fmt(def)}`} aria-label={`Reset ${label}`}
          className={cn('w-5 h-5 flex items-center justify-center rounded text-slate-400 hover:text-ink hover:bg-slate-800', !moved && 'invisible')}><RotateCcw size={11} /></button>
      </span>
      <span className="relative block">
        <input type="range" min={curve === 1 ? min : 0} max={curve === 1 ? max : 1} step={curve === 1 ? step : 0.001} value={curve === 1 ? value : toPos(value)} aria-label={label}
          onPointerDown={onStart} onChange={(e) => onChange(curve === 1 ? Number(e.target.value) : fromPos(Number(e.target.value)))} className="w-full accent-amber-500" />
        {at !== null && at > 0 && at < 100 && (
          <span aria-hidden className="pointer-events-none absolute -bottom-0.5 h-1.5 w-px bg-slate-500" style={{ left: `calc(${at}% + ${(0.5 - at / 100) * 16}px)` }} />
        )}
      </span>
      {(ends || mark) && (
        <span className="relative flex text-[0.625rem] text-slate-500">
          {ends && <span>{ends[0]}</span>}
          {mark && at !== null && <span className="absolute -translate-x-1/2" style={{ left: `calc(${at}% + ${(0.5 - at / 100) * 16}px)` }}>{mark}</span>}
          {ends && <span className="ml-auto">{ends[1]}</span>}
        </span>
      )}
    </div>
  )
}

/** A row of choices, one on (the Body tab's edge, pin back and back finish). */
function Choice<T extends string>({ label, value, options, onChange, cols }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void; cols?: number }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-semibold text-slate-300">{label}</span>
      <div className={cn('gap-1 rounded-lg bg-slate-800 p-0.5', cols ? 'grid' : 'flex')} style={cols ? { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` } : undefined} role="radiogroup" aria-label={label}>
        {options.map(([v, text]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
            className={cn('flex-1 rounded-md px-1.5 py-1 text-[0.6875rem] font-semibold', value === v ? 'bg-slate-600 text-ink' : 'text-slate-400 hover:text-slate-200')}>{text}</button>
        ))}
      </div>
    </div>
  )
}

// ── The 3D stage (same studio lighting as the collector's 3D view, PinInspector.tsx) ────────

interface Stage {
  load(kit: ReliefKit, artUrl: string): Promise<void>
  update(kit: ReliefKit, s: ReliefSettings): Composed | null
  relook(s: ReliefSettings): void
  normalStrength(s: number): void
  metal(color: string, rough: number): void
  /** The view bar's switches: the normal map, and the kit's metalness / roughness (when it has them), on the face */
  effects(material: Material | null, on: { normals: boolean; metal: boolean; rough: boolean }): void
  highlight(kit: ReliefKit, pieces: number[]): void
  /** Highlight on / off: the view's picture over the pin, or the plain render under it */
  overlay(on: boolean): void
  paint(kit: ReliefKit, view: View, c: Composed): void
  finishes(kit: ReliefKit, materials: Record<string, number>, opts: Record<string, Record<string, number>>, holeSmooth: number, artHoles: boolean,
    details: { map: Uint8Array; slots: number[][] } | null): void
  lenticular(sets: string[][]): void
  /** Every piece under a circle of `radiusPx` screen pixels around (clientX, clientY). */
  brushPick(kit: ReliefKit, clientX: number, clientY: number, radiusPx: number): number[]
  setTurning(on: boolean): void
  /** Turns the camera to look from the front, at an angle, from the side or from behind (framing the pin again). */
  look(from: 'front' | 'angle' | 'side' | 'back'): void
  dispose(): void
}

function createStage(mount: HTMLDivElement, onPick: (piece: number, e: PointerEvent) => void, onShown: (shown: boolean) => void): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(mount.clientWidth, mount.clientHeight)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.85
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.setClearColor(0x15120f)
  mount.appendChild(renderer.domElement)
  // If the graphics card drops the 3D view (out of memory, a driver reset), say so rather than
  // leaving an empty stage — the work itself is kept in the draft. Not for our own dispose():
  // its forceContextLoss() fires this too, and in development React mounts the stage twice, so
  // every Studio opened with a false "lost" note over the working second stage (2026-12-17).
  const onContextLost = () => {
    console.error('Relief Studio: the WebGL context was lost')
    const note = document.createElement('div')
    note.className = 'absolute inset-0 flex items-center justify-center p-8 text-center text-sm text-amber-300'
    note.textContent = 'The 3D view lost its graphics context. Close and reopen the Relief Studio — your unsaved changes are kept.'
    mount.appendChild(note)
  }
  renderer.domElement.addEventListener('webglcontextlost', onContextLost)

  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04, 0.1, 100, { size: 1024 }).texture
  scene.environment = envTex
  scene.environmentIntensity = 0.32
  const key = new THREE.DirectionalLight(0xffe9c4, 3.2)
  key.position.set(-2.6, 3, 1.6)
  const rim = new THREE.DirectionalLight(0xa9c4ff, 1.6)
  rim.position.set(2.5, 1.2, -2.5)
  const fill = new THREE.DirectionalLight(0xc9d6ff, 0.35)
  fill.position.set(2.5, -1.5, 2)
  const backKey = new THREE.DirectionalLight(0xffe2b0, 1.8)
  backKey.position.set(-2, 2.5, -2.5)
  scene.add(key, rim, fill, backKey, new THREE.AmbientLight(0xffffff, 0.05))

  const camera = new THREE.PerspectiveCamera(30, mount.clientWidth / mount.clientHeight, 0.05, 50)
  camera.position.set(0.35, 0.15, 1)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.minDistance = 0.4
  controls.maxDistance = 6
  // Frame the 1-wide pin to fill ~85% of the view's shorter side, keeping the current angle
  const fitLength = () => 1.05 / (0.85 * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(1, camera.aspect))
  const fit = () => {
    camera.position.setLength(fitLength())
    controls.update()
  }
  // The view buttons' swing in progress (look()); the user grabbing the pin ends it
  let swing: { q: THREE.Quaternion; fromDir: THREE.Vector3; len0: number; len1: number; target0: THREE.Vector3; t0: number } | null = null
  const SWING_MS = 700
  fit()

  // The pin on the stage and everything last applied to it — a hole rebuilds the pin (it changes
  // the body's shape), and the rebuilt one gets all of it back
  let relief: LiveRelief | null = null
  let faceMesh: THREE.Mesh | null = null
  let kitRef: ReliefKit | null = null
  let art: HTMLImageElement | null = null
  // The pin's normal map, made here from the shape on screen (lib/reliefStudio.ts shapeNormals —
  // what saving bakes at full size), redrawn whenever the shape, depth or normal strength changes
  const shapeCanvas = document.createElement('canvas')
  const shapeCtx = shapeCanvas.getContext('2d')!
  let normalTex: THREE.CanvasTexture | null = null
  let lastH: { h: Float32Array; size: number; scale: number } | null = null
  let lastLook: ReliefSettings | null = null
  let lastHighlight: Uint8Array | null = null
  let lastOverlay: HTMLCanvasElement | null = null
  let lastFinish: Uint8Array | null = null
  let lastDetails: { map: Uint8Array; slots: number[][] } | null = null
  let lastMetal: [string, number] | null = null
  let lastFx: { material: Material | null; normals: boolean; metal: boolean; rough: boolean } = { material: null, normals: true, metal: true, rough: true }
  function applyFx() {
    if (!relief) return
    relief.setMaterial(lastFx.material, lastFx.metal, lastFx.rough)
    relief.faceMaterial.normalMap = lastFx.normals ? normalTex : null
    relief.faceMaterial.needsUpdate = true
  }
  // a map as a grey picture: one channel of the material (0 = metal, 1 = roughness)
  function materialPicture(ch: 0 | 1): HTMLCanvasElement | null {
    const m = lastFx.material
    if (!m) return null
    const c = document.createElement('canvas')
    c.width = c.height = m.size
    const ctx = c.getContext('2d')!
    const img = ctx.createImageData(m.size, m.size)
    for (let i = 0; i < m.size * m.size; i++) { const v = m.data[i * 4 + ch]; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255 }
    ctx.putImageData(img, 0, 0)
    return c
  }
  let lastFrames: string[][] = []
  let holeKey = ''
  let holeSmooth = HOLE_SMOOTH
  let artHoles = false
  // As the Studio opens, the pin is built flat and without its holes, then shaped (update), then
  // rebuilt with its holes (finishes) — all of it on screen, it looked broken. It stays hidden until
  // both have happened once.
  let needHeight = false, needFinish = false
  let loads = 0 // load()'s latest ticket
  const reveal = () => { if (relief && !needHeight && !needFinish && !relief.group.visible) { relief.group.visible = true; onShown(true) } }

  // The Normals view: the pin's normal map itself, as colours (red = tilted right, green = up)
  function normalsPicture(): HTMLCanvasElement | null {
    if (!normalTex) return null
    const c = document.createElement('canvas')
    c.width = c.height = 1024
    c.getContext('2d')!.drawImage(shapeCanvas, 0, 0, 1024, 1024)
    return c
  }
  // The look handed to the pin: its normal map's strength is baked in (shapeNormals), like a saved one's
  const looked = (s: ReliefSettings, scale: number) => ({ ...s, depthScale: scale, maps: 2 as const, backImage: s.backImage ? badgeAsset(s.backImage) : undefined })
  function reshade() {
    if (!normalTex || !lastH || !lastLook || !kitRef) return
    const k = kitRef.preview
    if (lastH.size !== k.size) return
    shapeCtx.putImageData(new ImageData(shapeNormals(k, lastH.h, lastLook.depth * lastH.scale, fineStrength(lastLook, k)), k.size, k.size), 0, 0)
    normalTex.needsUpdate = true
    if (shownView === 'normals') { lastOverlay = normalsPicture(); relief?.setOverlay(overlayOn ? lastOverlay : null) }
  }
  let shownView: View = 'art'
  // Highlight off: the view's picture (pieces, normals, a map) is lifted off — the real render shows
  let overlayOn = true
  // The Wireframe view: every mesh of the pin drawn again as lines, sharing its geometry (so a
  // reshape moves the lines too), over the plain clay picture
  const wireMat = new THREE.MeshBasicMaterial({ color: 0x8fdcff, wireframe: true, transparent: true, opacity: 0.45, depthWrite: false })
  function wire(on: boolean) {
    if (!relief) return
    const meshes: THREE.Mesh[] = []
    relief.group.traverse((o) => { if ((o as THREE.Mesh).isMesh && !o.userData.wire) meshes.push(o as THREE.Mesh) })
    for (const m of meshes) {
      let w = m.children.find((c) => c.userData.wire) as THREE.Mesh | undefined
      if (on && !w) { w = new THREE.Mesh(m.geometry, wireMat); w.userData.wire = true; w.renderOrder = 2; m.add(w) }
      if (w) { w.visible = on; if (on && w.geometry !== m.geometry) w.geometry = m.geometry }
    }
  }

  function build(kit: ReliefKit, holes?: Uint8Array) {
    if (relief) { scene.remove(relief.group); dispose(relief.group, normalTex) }
    const k = kit.preview
    relief = cleanRelief(art!, renderer.capabilities.getMaxAnisotropy(), k.alpha, k.size, PREVIEW_GRID, holes ? { mask: holes, size: k.size } : undefined, holeSmooth, artHoles)
    relief.faceMaterial.normalMap = normalTex
    relief.faceMaterial.normalMapType = THREE.ObjectSpaceNormalMap
    relief.faceMaterial.needsUpdate = true
    faceMesh = null
    relief.group.traverse((o) => { if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).material === relief!.faceMaterial) faceMesh = o as THREE.Mesh })
    relief.group.visible = !needHeight && !needFinish
    scene.add(relief.group)
    if (lastH && lastLook) relief.setHeight(lastH.h, lastH.size, looked(lastLook, lastH.scale))
    relief.setHighlight(lastHighlight, k.size)
    relief.setOverlay(overlayOn ? lastOverlay : null)
    wire(overlayOn && shownView === 'wire')
    relief.setFinish(lastFinish, k.size)
    relief.setDetails(lastDetails?.map ?? null, k.size, lastDetails?.slots ?? [])
    if (lastMetal) relief.setMetal(...lastMetal)
    if (lastFrames.some((f) => f.length)) relief.setLenticular(lastFrames)
    applyFx()
  }

  const ro = new ResizeObserver(() => {
    renderer.setSize(mount.clientWidth, mount.clientHeight)
    camera.aspect = mount.clientWidth / mount.clientHeight
    camera.updateProjectionMatrix()
    fit()
    invalidate()
  })
  ro.observe(mount)

  // A click (not a drag) on the pin picks the piece under it
  const ray = new THREE.Raycaster()
  let down: { x: number; y: number } | null = null
  const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY } }
  const onUp = (e: PointerEvent) => {
    // (not while the brush is out — Tab pauses turning, and its clicks paint instead)
    if (!down || !controls.enabled || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || !faceMesh || !kitRef) return
    const r = renderer.domElement.getBoundingClientRect()
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera)
    const hit = ray.intersectObject(faceMesh)[0]
    if (!hit?.uv) return onPick(0, e)
    const k = kitRef.preview
    const x = Math.min(k.size - 1, Math.floor(hit.uv.x * k.size)), y = Math.min(k.size - 1, Math.floor((1 - hit.uv.y) * k.size))
    onPick(k.pieces[y * k.size + x], e)
  }
  renderer.domElement.addEventListener('pointerdown', onDown)
  renderer.domElement.addEventListener('pointerup', onUp)

  // A screen circle → the pieces under it: where the centre hits the pin, then a disc of the
  // matching size on the pin's surface (screen radius × the pin's size per pixel at that depth)
  function brushPick(kit: ReliefKit, clientX: number, clientY: number, radiusPx: number): number[] {
    if (!faceMesh || kitRef !== kit) return []
    const r = renderer.domElement.getBoundingClientRect()
    ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), camera)
    const hit = ray.intersectObject(faceMesh)[0]
    if (!hit?.uv) return []
    const perPx = (2 * hit.distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / r.height
    const k = kit.preview
    const rad = Math.max(1, radiusPx * perPx * k.size)
    const cx = hit.uv.x * k.size, cy = (1 - hit.uv.y) * k.size
    const found = new Set<number>()
    const step = Math.max(1, rad / 24)
    for (let dy = -rad; dy <= rad; dy += step) for (let dx = -rad; dx <= rad; dx += step) {
      if (dx * dx + dy * dy > rad * rad) continue
      const x = Math.floor(cx + dx), y = Math.floor(cy + dy)
      if (x < 0 || y < 0 || x >= k.size || y >= k.size) continue
      const p = k.pieces[y * k.size + x]
      if (p) found.add(p)
    }
    return Array.from(found)
  }

  // Draw only when something changes (2026-11-30 perf pass): while the view turns or settles, and for a
  // second after any stage call, resize or pointer action (every edit comes through the stage's
  // methods — wrapped below). A still pin no longer redraws 60 times a second.
  let settle = 60
  const invalidate = () => { settle = 60 }
  controls.addEventListener('change', invalidate)
  controls.addEventListener('start', () => { swing = null })
  renderer.domElement.addEventListener('pointermove', invalidate, { passive: true })
  let raf = 0
  const tick = () => {
    raf = requestAnimationFrame(tick)
    if (swing) {
      const t = Math.min(1, (performance.now() - swing.t0) / SWING_MS)
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2 // ease in and out
      const dir = swing.fromDir.clone().applyQuaternion(new THREE.Quaternion().slerp(swing.q, e))
      controls.target.lerpVectors(swing.target0, new THREE.Vector3(), e)
      camera.position.copy(controls.target).addScaledVector(dir, swing.len0 + (swing.len1 - swing.len0) * e)
      if (t >= 1) swing = null
      invalidate()
    }
    const moved = controls.update()
    if (!moved && settle <= 0) return
    if (settle > 0) settle--
    renderer.render(scene, camera)
  }
  tick()

  const api: Stage = {
    async load(kit, artUrl) {
      // Only the latest load counts: a new kit arriving (Recalculate Normals, a re-analysis) while an
      // older one is still loading used to leave the older one on the stage, and every change
      // after it was ignored as being for the wrong kit
      const ticket = ++loads
      const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = artUrl })
      if (ticket !== loads) return
      art = img
      normalTex?.dispose()
      shapeCanvas.width = shapeCanvas.height = kit.preview.size
      // flat (facing out) until the first shape arrives — the pin is hidden till then anyway
      shapeCtx.fillStyle = 'rgb(128,128,255)'
      shapeCtx.fillRect(0, 0, kit.preview.size, kit.preview.size)
      normalTex = new THREE.CanvasTexture(shapeCanvas)
      lastH = null; lastHighlight = null; lastOverlay = null; lastFinish = null; holeKey = ''
      needHeight = needFinish = true
      onShown(false)
      kitRef = kit
      build(kit)
    },
    update(kit, s) {
      if (!relief || kitRef !== kit) return null
      const c = compose(kit.preview, s)
      lastH = { h: c.h, size: kit.preview.size, scale: c.scale }
      lastLook = s
      relief.setHeight(c.h, kit.preview.size, looked(s, c.scale))
      wire(overlayOn && shownView === 'wire') // the walls may be new meshes
      reshade()
      needHeight = false
      reveal()
      return c
    },
    relook(s) {
      // (a new depth tilts every slope more or less: the normals are redrawn too)
      const depthChanged = lastLook?.depth !== s.depth
      lastLook = s
      if (relief && lastH) { relief.setHeight(lastH.h, lastH.size, looked(s, lastH.scale)); wire(overlayOn && shownView === 'wire') }
      if (depthChanged) reshade()
    },
    highlight(kit, pieces) {
      if (!relief || kitRef !== kit) return
      const k = kit.preview
      const on = new Set(pieces)
      lastHighlight = pieces.length ? Uint8Array.from(k.pieces, (p) => (on.has(p) ? 1 : 0)) : null
      relief.setHighlight(lastHighlight, k.size)
    },
    normalStrength(s) {
      if (!lastLook || lastLook.normalStrength === s) return
      lastLook = { ...lastLook, normalStrength: s }
      reshade()
    },
    metal(color, rough) { lastMetal = [color, rough]; relief?.setMetal(color, rough) },
    effects(material, on) {
      lastFx = { material, ...on }
      applyFx()
      if (shownView === 'metal' || shownView === 'rough') { lastOverlay = materialPicture(shownView === 'metal' ? 0 : 1); relief?.setOverlay(overlayOn ? lastOverlay : null) }
    },
    paint(kit, view, c) {
      if (!relief || kitRef !== kit) return
      shownView = view
      lastOverlay = view === 'art' ? null
        : view === 'pieces' ? piecesPicture(kit) : view === 'normals' ? normalsPicture()
        : view === 'metal' ? materialPicture(0) : view === 'rough' ? materialPicture(1)
        : view === 'wire' ? clayPicture(kit) : depthPicture(kit, c)
      relief.setOverlay(overlayOn ? lastOverlay : null)
      wire(overlayOn && view === 'wire')
    },
    overlay(on) {
      overlayOn = on
      relief?.setOverlay(on ? lastOverlay : null)
      wire(on && shownView === 'wire')
    },
    finishes(kit, materials, opts, smooth, cutArt, details) {
      if (!relief || kitRef !== kit) return
      const k = kit.preview
      const f = finishMap(k, materials, opts)
      lastFinish = f?.map ?? null
      lastDetails = details
      // the pin is rebuilt only when the holes change (which, or how smoothed) — the body's shape does
      const holes = JSON.stringify([smooth, cutArt, Object.entries(materials).filter(([, x]) => x === FINISH_HOLE).map(([id]) => [id, opts[id]?.smooth]).sort()])
      if (holes !== holeKey) {
        holeKey = holes
        holeSmooth = smooth
        artHoles = cutArt
        build(kit, f?.holes ?? undefined)
      } else {
        relief.setFinish(lastFinish, k.size)
        relief.setDetails(details?.map ?? null, k.size, details?.slots ?? [])
      }
      needFinish = false
      reveal()
    },
    lenticular(sets) {
      if (JSON.stringify(sets) === JSON.stringify(lastFrames)) return
      lastFrames = sets
      relief?.setLenticular(sets)
    },
    brushPick,
    setTurning(on) { controls.enabled = on },
    look(from) {
      // A swing, not a jump: round to the new side over ~0.7s, the distance easing to the fitted one
      const d = { front: [0, 0, 1], angle: [0.35, 0.15, 1], side: [1, 0.08, 0.02], back: [0, 0, -1] }[from]
      const to = new THREE.Vector3(d[0], d[1], d[2]).normalize()
      const at = camera.position.clone().sub(controls.target)
      const fromDir = at.clone().normalize()
      // straight round the back (front ↔ back): turn about the vertical, not some arbitrary axis
      const q = fromDir.dot(to) < -0.999 ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI) : new THREE.Quaternion().setFromUnitVectors(fromDir, to)
      swing = { q, fromDir, len0: at.length(), len1: fitLength(), target0: controls.target.clone(), t0: performance.now() }
      invalidate()
    },
    dispose() {
      cancelAnimationFrame(raf)
      ro.disconnect()
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointerup', onUp)
      if (relief) dispose(relief.group)
      normalTex?.dispose()
      controls.dispose()
      envTex.dispose()
      pmrem.dispose()
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost) // (ours on purpose, not a failure)
      renderer.dispose()
      renderer.forceContextLoss() // give the GPU context back now, not whenever it's collected
      renderer.domElement.remove()
    },
  }
  // Every stage call can change what's on screen: redraw after it (and again when an async one finishes)
  for (const k of Object.keys(api) as Array<keyof Stage>) {
    const fn = api[k] as (...a: unknown[]) => unknown
    if (typeof fn !== 'function' || k === 'dispose') continue
    ;(api as unknown as Record<string, unknown>)[k] = (...a: unknown[]) => {
      invalidate()
      const r = fn(...a)
      if (r instanceof Promise) r.finally(invalidate).catch(() => {})
      return r
    }
  }
  return api
}

// The Pieces view: every piece its own colour (objects bright, the areas between them muted), with
// dark outlines between pieces
function piecesPicture(kit: ReliefKit): HTMLCanvasElement {
  const k = kit.preview
  const colors = new Map<number, [number, number, number]>()
  const rgb = (p: number) => {
    let c = colors.get(p)
    if (!c) { c = hsl((p * 137.508) % 360, p <= k.objects ? 0.7 : 0.25, p <= k.objects ? 0.58 : 0.42); colors.set(p, c) }
    return c
  }
  return picture(k, (i, x, y) => {
    const p = k.pieces[i]
    const edge = (x > 0 && k.pieces[i - 1] !== p) || (y > 0 && k.pieces[i - k.size] !== p)
    return edge ? [20, 18, 16] : rgb(p)
  })
}

// The Depth view: the height the pin is shaped from right now (smooth or stepped, every piece
// edit in), as a depth map — black the lowest point of the face, white the highest
function depthPicture(kit: ReliefKit, c: Composed): HTMLCanvasElement {
  const k = kit.preview
  let lo = Infinity, hi = -Infinity
  for (let i = 0; i < c.h.length; i++) if (k.alpha[i] >= 0.5) { lo = Math.min(lo, c.h[i]); hi = Math.max(hi, c.h[i]) }
  const span = hi > lo ? hi - lo : 1
  return picture(k, (i) => {
    const v = Math.round(((c.h[i] - lo) / span) * 255)
    return [v, v, v]
  })
}

// The Wireframe view's pin: plain clay, so the lines read
function clayPicture(kit: ReliefKit): HTMLCanvasElement {
  return picture(kit.preview, () => [92, 88, 84])
}

function picture(k: ReliefKit['preview'], color: (i: number, x: number, y: number) => [number, number, number]): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = k.size
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(k.size, k.size)
  for (let y = 0; y < k.size; y++) for (let x = 0; x < k.size; x++) {
    const i = y * k.size + x, o = i * 4
    const [r, g, b] = color(i, x, y)
    img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b
    img.data[o + 3] = k.alpha[i] >= 0.5 ? 255 : 0
  }
  ctx.putImageData(img, 0, 0)
  return c
}

function hsl(h: number, s: number, l: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
  }
  return [f(0), f(8), f(4)]
}

function dispose(obj: THREE.Object3D, keep?: THREE.Texture | null) {
  disposeRelief(obj)
  obj.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    m.geometry.dispose()
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture && v !== keep) v.dispose()
      mat.dispose()
    }
  })
}

// Unsaved Studio work per badge, kept in this browser until the badge is saved with it
// base: the badge's picture and saved kit when the work began — a draft is only offered back while
// the badge still has them (drafts from before `base` existed: while it has the draft's own kit)
interface Draft { kit: Record<string, string>; settings: Partial<ReliefSettings>; base?: string }
const draftKey = (badgeId: string) => `tcghaven-relief-draft:${badgeId || 'new'}`
const draftBase = (badge: BadgeDef) => `${badge.imageUrl ?? ''}|${badge.reliefKit?.['art.webp'] ?? ''}`
function readDraft(badgeId: string, base: string, savedArt: string | undefined): Draft | null {
  try {
    const d: Draft | null = JSON.parse(localStorage.getItem(draftKey(badgeId)) || 'null')
    if (!d?.kit?.['art.webp']) return null
    return (d.base !== undefined ? d.base === base : d.kit['art.webp'] === savedArt) ? d : null
  } catch { return null }
}
function writeDraft(badgeId: string, d: Draft) {
  try { localStorage.setItem(draftKey(badgeId), JSON.stringify(d)) } catch { /* storage full or blocked: nothing to do */ }
}
function clearDraft(badgeId: string) {
  try { localStorage.removeItem(draftKey(badgeId)) } catch { /* blocked */ }
}

// The Finish tab's layers: one per piece, with a thumbnail of that piece cut from the art
interface Layer { id: number; area: number; thumb: string }
async function buildLayers(kit: ReliefKit): Promise<Layer[]> {
  const k = kit.preview
  const bmp = await createImageBitmap(kit.art, { resizeWidth: k.size, resizeHeight: k.size })
  const c = new OffscreenCanvas(k.size, k.size)
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bmp, 0, 0)
  const art = ctx.getImageData(0, 0, k.size, k.size).data
  const P = k.pieceCount + 1
  const box = Array.from({ length: P }, () => [k.size, k.size, -1, -1])
  const area = new Int32Array(P)
  for (let y = 0; y < k.size; y++) for (let x = 0; x < k.size; x++) {
    const p = k.pieces[y * k.size + x]
    if (!p) continue
    area[p]++
    const b = box[p]
    if (x < b[0]) b[0] = x
    if (y < b[1]) b[1] = y
    if (x > b[2]) b[2] = x
    if (y > b[3]) b[3] = y
  }
  const T = 48
  const thumb = document.createElement('canvas')
  thumb.width = thumb.height = T
  const tctx = thumb.getContext('2d')!
  const out: Layer[] = []
  for (let p = 1; p < P; p++) {
    if (!area[p]) continue
    const [x0, y0, x1, y1] = box[p]
    const w = x1 - x0 + 1, h = y1 - y0 + 1
    const crop = new ImageData(w, h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y0 + y) * k.size + x0 + x
      if (k.pieces[i] !== p) continue
      const o = (y * w + x) * 4
      crop.data[o] = art[i * 4]; crop.data[o + 1] = art[i * 4 + 1]; crop.data[o + 2] = art[i * 4 + 2]; crop.data[o + 3] = 255
    }
    const cc = new OffscreenCanvas(w, h)
    cc.getContext('2d')!.putImageData(crop, 0, 0)
    const sc = Math.min(T / w, T / h)
    tctx.clearRect(0, 0, T, T)
    tctx.drawImage(cc, (T - w * sc) / 2, (T - h * sc) / 2, w * sc, h * sc)
    out.push({ id: p, area: area[p], thumb: thumb.toDataURL() })
  }
  return out
}

/** The materials actually applied: every layer's finish except the hidden ones (the eye). */
function activeMaterials(s: ReliefSettings): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [id, f] of Object.entries(s.materials)) if (!s.finishOff.includes(Number(id))) out[id] = f
  return out
}

// The Relief tab's "Back to the default shape": the sculpted shape only — finishes, materials,
// metal, backing and holes are left as they are
const SHAPE_KEYS = ['mode', 'engrave', 'stepEdge', 'depthMap', 'pieceMap', 'levels', 'off', 'soften', 'detail', 'depth', 'wall', 'normalStrength', 'pieces', 'soft', 'flat', 'flatDefault'] as const satisfies readonly (keyof ReliefSettings)[]

function LocalHelp() {
  return (
    <p className="text-[0.6875rem] leading-snug text-slate-500">
      HavenRelief isn&rsquo;t running on this computer. Start it from the repo (no GPU needed — it runs on fal.ai):{' '}
      <code className="text-slate-300">cd tools/havenrelief</code> then <code className="text-slate-300">.venv/bin/python server.py</code>{' '}
      (Windows: <code className="text-slate-300">.venv\Scripts\python server.py</code>).
    </p>
  )
}
