'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import dynamic from 'next/dynamic'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import {
  X, Check, Loader2, Camera, Copy, Layers3, Globe, LocateFixed, Plus, Trash2, Eye, EyeOff, ChevronUp, ChevronDown, ChevronLeft, ChevronRight, Play, Pause, SkipBack, Repeat, Repeat1, ArrowRightLeft, Maximize2, Move, RotateCw, Crosshair, Diamond, Layers, Sparkles, PenTool, Clapperboard, ImageIcon, ArrowRight,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { badgeArt } from '@/lib/badgeAssets'
import type { BadgeDef } from '@/lib/badges'
import { reliefSettings, type ReliefPart } from '@/lib/reliefStudio'
import { staffStorage } from '@/lib/firebase/staff'
import {
  CHANNELS, CHANNEL_LABEL, DEFAULT_SCENE, MAX_SCENE_LAYERS, MAX_SCENE_PARTS, PART_FIELDS, PART_STATUS, SCENE_LOOPS, SELF, TANGENTS, chanKeyAt, deleteKeys, isAnimated, keyChannels, keyTimes,
  SHAPES, SHAPE_METALS, SHAPE_PREFIX, isBackShape, isLayered, layerSource, moveKeysInTime, newLayer, newPart, partAsBadge, partStatus, pinFields, placeAt, selfToPart, setTangent, shapeOf, unkeyChannels,
  nextKeyTime, sampleLayer, sceneDraft, sceneTime,
  type Channel, type KeyRef, type LayerArt, type PartArt, type PinScene, type SceneLayer, type SceneLoop, type ScenePart, type ShapeLook, type Vec3,
} from '@/lib/pinScene'
import GraphEditor, { CHANNEL_COLOUR, FPS, NumberBox, snapT } from './GraphEditor'
import { buildLayerFrom, disposeObject, geometryStats, makeLayerRig, poseLayerRig, type LayerRig } from '@/components/badges/pin3d'
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage'
import { FileField, ReliefGeneration } from './BadgesAdmin'
import { freshReliefSettings, makeReliefMaps, ReliefMapsError } from './reliefMaps'

const ReliefStudio = dynamic(() => import('./ReliefStudio'), { ssr: false })
const PinInspector = dynamic(() => import('@/components/badges/PinInspector'), { ssr: false })

// Staff portal → a badge → Relief Studio ADV (staff only; it replaced the badge editor's plain Relief
// Studio button, 2026-12-30). Two tabs:
// - Designer: the badge's own pin and its parts — pins made only for it, never in a book. Each takes
//   the same steps (art → 3D maps → Relief Studio). Working on the badge itself changes the real badge
//   (the pin collectors get, and the one its layers show). Every change is saved with the badge at once
//   (making maps costs money: a refresh must never lose them).
// - Animate: the badge's 3D pin built from layers — the badge itself and its parts — placed in a 3D
//   space and animated with keyframes (rotation and translation, turning round each layer's pivot).
// Saved as the badge's `scene` (lib/pinScene.ts); every 3D view plays it (pin3d.ts buildScenePin).
// Staff only: creators keep the simple BadgeMaker.

const R2D = 180 / Math.PI

export default function PinSceneEditor({ badge, onClose, onApply, onSaveParts, onSaveBadge, connect, ticket }: {
  badge: BadgeDef
  onClose: () => void
  /** Save the scene with the badge (its layers, motion and parts) */
  onApply: (scene: PinScene) => Promise<void>
  /** Save just the parts onto the saved badge (its saved layers untouched) — after every part change */
  onSaveParts: (parts: ScenePart[]) => Promise<void>
  /** Save the badge's own pin fields onto the saved badge (the Designer working on the badge itself) */
  onSaveBadge: (fields: Partial<BadgeDef>) => Promise<void>
  connect: () => Promise<string | null>
  ticket: () => Promise<Response>
}) {
  const [tab, setTab] = useState<'design' | 'animate'>(() => (sceneDraft(badge.scene).layers.length ? 'animate' : 'design'))
  const [scene, setScene] = useState<PinScene>(() => sceneDraft(badge.scene))
  const [sel, setSel] = useState<string | null>(() => sceneDraft(badge.scene).layers[0]?.id ?? null)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [tool, setTool] = useState<'move' | 'turn' | 'pivot'>('move')
  const [global, setGlobal] = useState(false) // Global: Move / Turn take every layer at once
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [building, setBuilding] = useState<string[]>([]) // layer ids whose pins are being built
  const [picking, setPicking] = useState(false) // the Add layer picker open
  const [dirty, setDirty] = useState(false)
  // the selected keys (timeline + Graph Editor), always of one layer — only shown while it's the picked one
  const [keySelOf, setKeySelOf] = useState<{ layer: string | null; refs: KeyRef[] }>({ layer: null, refs: [] })
  const [graph, setGraph] = useState(false) // the Graph Editor in place of the timeline's tracks

  const mountRef = useRef<HTMLDivElement>(null)
  const stage = useRef<EditorStage | null>(null)
  const sceneRef = useRef(scene)
  sceneRef.current = scene
  const timeRef = useRef(time)
  timeRef.current = time
  const self = useMemo(() => pinFields(badge), [badge])

  const layer = scene.layers.find((l) => l.id === sel) ?? null
  const keySel = keySelOf.layer === sel ? keySelOf.refs : []
  const setKeySel = (refs: KeyRef[]) => setKeySelOf({ layer: sel, refs })
  // Undo / redo (⌘Z / ⇧⌘Z) of the Animate tab's edits: a step per edit, except a run of quick ones
  // (a drag, typing) is one step. Parts aren't in it — they're saved as they change.
  const history = useRef<{ past: PinScene[]; future: PinScene[]; at: number }>({ past: [], future: [], at: 0 })
  const edit = (fn: (s: PinScene) => PinScene) => {
    const h = history.current, now = performance.now()
    if (now - h.at > 500) { h.past.push(sceneRef.current); if (h.past.length > 100) h.past.shift() }
    h.at = now
    h.future = []
    setScene(fn); setDirty(true)
  }
  const undo = (back: boolean) => {
    const h = history.current
    const from = back ? h.past : h.future, to = back ? h.future : h.past
    const s = from.pop()
    if (!s) return
    to.push(sceneRef.current)
    h.at = 0
    // (undo never brings back old parts: they're kept as saved)
    setScene({ ...s, parts: sceneRef.current.parts }); setDirty(true)
    if (sel && !s.layers.some((l) => l.id === sel)) setSel(null)
  }
  const editLayer = (id: string, fn: (l: SceneLayer) => SceneLayer) => edit((s) => ({ ...s, layers: s.layers.map((l) => (l.id === id ? fn(l) : l)) }))

  // ── Parts (Designer) ──
  const layered = isLayered(badge)
  // Layered: the Book art card, the parts, and the badge's own pin only while older layers still show it
  const selfInUse = scene.layers.some((l) => l.part === SELF) || !!badge.scene?.layers?.some((l) => l.part === SELF)
  const [partSel, setPartSel] = useState<string | null>(() => (isLayered(badge) ? BOOK : SELF)) // SELF = the badge's own pin; BOOK = the book art (Layered)
  const [stats, setStats] = useState<{ triangles: number; vertices: number } | null>(null) // the Designer preview's geometry
  const [detailDraft, setDetailDraft] = useState<number | null>(null) // Mesh detail while its slider is held
  const [bookBusy, setBookBusy] = useState('')
  const [sceneStats, setSceneStats] = useState<{ triangles: number; vertices: number } | null>(null) // the Animate view's
  const [partError, setPartError] = useState('')
  const [jobs, setJobs] = useState<Record<string, { state: 'running' | 'done' | 'offline' | 'error'; msg?: string }>>({})
  const [redo, setRedo] = useState<ReliefPart[]>([])
  const [studioFor, setStudioFor] = useState<string | null>(null)
  const part = scene.parts.find((p) => p.id === partSel) ?? null
  useEffect(() => { setStats(null); setDetailDraft(null) }, [partSel])
  // What the Designer is working on: the badge itself or one of its parts — the same steps for both
  const target: Target | null = partSel === SELF
    ? { id: SELF, name: badge.name || 'This badge', art: self, isSelf: true }
    : part ? { id: part.id, name: part.name, art: part.art, isSelf: false } : null
  /** Change the parts and save them with the badge at once */
  async function commitParts(fn: (parts: ScenePart[]) => ScenePart[]) {
    const parts = fn(sceneRef.current.parts)
    sceneRef.current = { ...sceneRef.current, parts }
    setScene((s) => ({ ...s, parts }))
    setPartError('')
    try { await onSaveParts(JSON.parse(JSON.stringify(parts))) } catch (e) {
      setPartError('Couldn’t save the parts with the badge — ' + (e instanceof Error ? e.message : String(e)))
      throw e
    }
  }
  const commitPart = (id: string, fn: (p: ScenePart) => ScenePart) => commitParts((ps) => ps.map((p) => (p.id === id ? fn(p) : p)))
  /** Change a target's pin and save it at once: the badge's own fields, or the part's */
  async function commitArt(id: string, fn: (a: PartArt) => PartArt) {
    if (id !== SELF) return commitPart(id, (p) => ({ ...p, art: fn(p.art) }))
    const next = fn(pinFields(badge))
    // every pin field set or cleared (undefined is dropped on save), so nothing of the old pin lingers
    const fields = Object.fromEntries(PART_FIELDS.map((k) => [k, next[k]])) as Partial<BadgeDef>
    if (!next.imageUrl && !next.model) fields.art = badge.art // built-in art stays
    setPartError('')
    try { await onSaveBadge(fields) } catch (e) {
      setPartError('Couldn’t save the badge — ' + (e instanceof Error ? e.message : String(e)))
      throw e
    }
  }

  /** Layered: a new book picture. The badge's own pin (its maps cost money), when it has one or older
   *  layers show it, is kept as a part first, and those layers switch to it — saved at once. */
  async function replaceBookArt(imageUrl: string | undefined) {
    const own = pinFields(badge)
    const hasPin = !!(own.reliefKit || own.depthMapUrl || own.model)
    const savedSelf = !!badge.scene?.layers?.some((l) => l.part === SELF)
    if (hasPin || selfInUse) {
      const { part: kept } = selfToPart(sceneRef.current, own, 'Main pin (earlier art)')
      await commitParts((ps) => [...ps, kept])
      setScene((s) => ({ ...s, layers: s.layers.map((l) => (l.part === SELF ? { ...l, part: kept.id } : l)) }))
      if (savedSelf) {
        const saved = sceneDraft(badge.scene)
        await onApply(JSON.parse(JSON.stringify({ ...saved, parts: sceneRef.current.parts, layers: saved.layers.map((l) => (l.part === SELF ? { ...l, part: kept.id } : l)) })))
      }
    }
    const fields = Object.fromEntries(PART_FIELDS.filter((k) => k !== 'art').map((k) => [k, undefined])) as Partial<BadgeDef>
    fields.imageUrl = imageUrl
    await onSaveBadge(fields)
  }

  /** A new part starting from the book art (and any maps the badge already has — nothing bought twice) */
  function startFromBook() {
    if (scene.parts.length >= MAX_SCENE_PARTS) return
    const { part: p } = selfToPart(sceneRef.current, pinFields(badge), 'From the book art')
    void commitParts((ps) => [...ps, p]).catch(() => {})
    setPartSel(p.id)
  }

  /** The book picture made from the 3D: the layers from the front at the playhead, background clear */
  async function makeBookArt() {
    if (!stage.current || !scene.layers.length) return
    if (badge.imageUrl && !confirm('Replace the book picture with the 3D pin, seen from the front at the playhead?')) return
    setBookBusy('Rendering…')
    try {
      const url = stage.current.snapshot(1024)
      if (!url) throw new Error('Nothing to render yet — the layers are still building')
      const blob = await (await fetch(url)).blob()
      setBookBusy('Uploading…')
      const r = ref(staffStorage, `badges/${badge.id}/art-3d-${Date.now()}.png`)
      await uploadBytes(r, blob, { contentType: 'image/png' })
      await replaceBookArt(await getDownloadURL(r))
      setBookBusy('')
    } catch (e) {
      setBookBusy('')
      setPartError('Couldn’t make the book picture — ' + (e instanceof Error ? e.message : String(e)))
    }
  }

  async function setMode(m: 'art' | 'layered') {
    setPartError('')
    try { await onSaveBadge({ pinMode: m }) } catch (e) { setPartError('Couldn’t save — ' + (e instanceof Error ? e.message : String(e))) }
    setPartSel(m === 'layered' ? BOOK : SELF)
  }

  /** Every layer moved, keys and all, so the pin's middle (as posed now) sits on the spin point — where
   *  the badge viewer turns it */
  function centreOnSpin() {
    const m = stage.current?.middle()
    if (!m) return
    const d = m.map((v) => -Math.round(v * 1e4) / 1e4) as Vec3
    if (d.every((v) => Math.abs(v) < 1e-4)) return
    const ch = ['tx', 'ty', 'tz'] as const
    edit((s) => ({
      ...s,
      layers: s.layers.map((l) => {
        const curves = { ...l.curves }
        ch.forEach((c, i) => { if (curves[c]) curves[c] = curves[c]!.map((k) => ({ ...k, v: Math.round((k.v + d[i]) * 1e4) / 1e4 })) })
        return { ...l, pos: l.pos.map((v, i) => Math.round((v + d[i]) * 1e4) / 1e4) as Vec3, curves }
      }),
    }))
  }

  function addPart() {
    if (scene.parts.length >= MAX_SCENE_PARTS) return
    const p = newPart(scene.parts.length + 1)
    void commitParts((ps) => [...ps, p]).catch(() => {})
    setPartSel(p.id)
  }

  function deletePart(p: ScenePart) {
    const used = scene.layers.filter((l) => l.part === p.id)
    if (!confirm(`Delete the part "${p.name}"?${used.length ? ` It's in ${used.length} layer${used.length === 1 ? '' : 's'}, which ${used.length === 1 ? 'goes' : 'go'} too.` : ''}\n\nIts 3D maps can't be brought back — you'd make them again (and pay for it).`)) return
    void commitParts((ps) => ps.filter((x) => x.id !== p.id)).catch(() => {})
    if (used.length) edit((s) => ({ ...s, layers: s.layers.filter((l) => l.part !== p.id) }))
    setPartSel(null)
  }

  // the latest art of each target, to tell whether it changed while its maps were being made
  const artNow = useRef<Record<string, string | undefined>>({})
  artNow.current = Object.fromEntries([[SELF, self.imageUrl], ...scene.parts.map((p) => [p.id, p.art.imageUrl])])
  async function makeMaps(p: Target, parts: ReliefPart[]) {
    const artUrl = p.art.imageUrl
    if (!artUrl) return
    setJobs((j) => ({ ...j, [p.id]: { state: 'running', msg: parts.length ? `Redoing ${parts.join(', ')}…` : undefined } }))
    try {
      const useAlpha = reliefSettings(p.art.relief).artHoles
      const { reliefKit, reliefInfo } = await makeReliefMaps({ artUrl, folder: targetFolder(badge, p.id), storage: staffStorage, ticket, prev: p.art, useAlpha, redo: parts })
      // (only if the art is still the one analyzed)
      if (artNow.current[p.id] !== artUrl) return setJobs((j) => ({ ...j, [p.id]: { state: 'error', msg: 'The art changed while its maps were being made — make them again.' } }))
      await commitArt(p.id, (a) => ({ ...a, reliefKit, reliefInfo, relief: freshReliefSettings(a.relief, useAlpha) }))
      setJobs((j) => ({ ...j, [p.id]: { state: 'done', msg: 'Maps made and saved — now shape it in the Relief Studio.' } }))
      setRedo([])
    } catch (e) {
      if (e instanceof ReliefMapsError && e.offline) return setJobs((j) => ({ ...j, [p.id]: { state: 'offline' } }))
      setJobs((j) => ({ ...j, [p.id]: { state: 'error', msg: e instanceof Error ? e.message : String(e) } }))
    }
  }

  // The parts a layer can show: this badge and its parts (finished ones; the rest listed, greyed)
  const choices = useMemo(() => [
    // (Layered: the badge's own pin only while older layers use it — its Pin Art is the book's picture)
    ...(!layered || selfInUse ? [{ id: SELF, name: `${badge.name || 'This badge'} (this badge)`, ready: !!(self.imageUrl || self.model), status: self.imageUrl || self.model ? '' : 'no art yet' }] : []),
    ...scene.parts.map((p) => { const st = partStatus(p.art); return { id: p.id, name: p.name, ready: st === 'ready', status: st === 'ready' ? '' : PART_STATUS[st].toLowerCase() } }),
  ], [badge.name, self, scene.parts, layered, selfInUse])
  const thumbOf = (l: SceneLayer) => (shapeOf(l.part) ? l.part : l.part === SELF ? self.imageUrl : scene.parts.find((p) => p.id === l.part)?.art.imageUrl)

  // ── The 3D stage (Animate), made once ──
  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return
    const st = createEditorStage(mount, {
      onPick: (id) => setSel(id),
      onBuilding: setBuilding,
      // a drag on the move/turn handle: the layer's place at the playhead (a key, when it has keys)
      onPlace: (id, pos, rot) => editLayer(id, (l) => placeAt(l, Math.round(timeRef.current * 1e5) / 1e5, pos, rot)),
      onPlaceAll: (moves) => {
        const t = Math.round(timeRef.current * 1e5) / 1e5
        edit((s) => ({ ...s, layers: s.layers.map((l) => (moves[l.id] ? placeAt(l, t, moves[l.id].pos, moves[l.id].rot) : l)) }))
      },
      onPivot: (id, pivot) => editLayer(id, (l) => movePivot(l, pivot)),
      onStats: setSceneStats,
    })
    stage.current = st
    return () => { st.dispose(); stage.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Layers built / removed as the list changes; posed at the playhead
  useEffect(() => { stage.current?.sync(scene, time, self) }, [scene, time, self])
  useEffect(() => { stage.current?.select(playing || tab !== 'animate' ? null : sel, tool, global && !playing && tab === 'animate') }, [sel, tool, global, playing, scene, tab])
  useEffect(() => { if (tab !== 'animate') setPlaying(false) }, [tab])

  // Playing: the stage keeps time and reports it back
  useEffect(() => {
    if (!playing) return
    const start = performance.now() - timeRef.current * 1000
    let raf = 0
    const step = () => {
      const s = sceneRef.current
      const t = (performance.now() - start) / 1000
      if (s.loop === 'once' && t >= s.duration) { setTime(s.duration); setPlaying(false); return }
      setTime(sceneTime(s, t) === s.duration && s.loop === 'loop' ? 0 : s.loop === 'pingpong' ? t % (2 * s.duration) : sceneTime(s, t))
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [playing])
  // (back-and-forth keeps counting up to twice the length; the playhead shows where in one play that is)
  const shownTime = scene.loop === 'pingpong' ? sceneTime(scene, time) : Math.min(time, scene.duration)

  // Escape closes (after asking, with unsaved changes); in Animate, space plays / pauses
  useEffect(() => {
    if (studioFor) return // the Relief Studio has the keys while it's open
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement
      if (e.key === 'Escape') { e.stopImmediatePropagation(); if (typing) (e.target as HTMLElement).blur(); else close() }
      if (tab !== 'animate') return
      if (e.key === ' ' && !typing) { e.preventDefault(); setPlaying((p) => !p) }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); undo(!e.shiftKey) }
      else if (e.key === 'Shift') stage.current?.snap(true)
      else if (!typing && e.key === 'f') stage.current?.view('frame')
      else if ((e.target as HTMLElement)?.closest?.('[data-graph]') && (e.key === 'f' || e.key === 'F' || e.key === 'Delete' || e.key === 'Backspace')) return // the Graph Editor's own
      else if (!typing && (e.key === 's' || e.key === 'S') && !e.metaKey && !e.ctrlKey && layer) { e.preventDefault(); editLayer(layer.id, (l) => keyChannels(l, t)) }
      else if (!typing && (e.key === 'g' || e.key === 'G') && !e.metaKey && !e.ctrlKey) setGraph((g) => !g)
      else if (!typing && (e.key === 'Delete' || e.key === 'Backspace') && layer && keySel.length) { e.preventDefault(); editLayer(layer.id, (l) => deleteKeys(l, keySel)); setKeySel([]) }
      else if (!typing && (e.key === ',' || e.key === '.')) jumpKey(e.key === '.' ? 1 : -1)
      else if (!typing && !playing && (e.key === 'w' || e.key === 'e' || e.key === 'r')) { setTool(e.key === 'w' ? 'move' : e.key === 'e' ? 'turn' : 'pivot'); if (e.key === 'r') setGlobal(false) }
    }
    const onUp = (e: KeyboardEvent) => { if (e.key === 'Shift') stage.current?.snap(false) }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onUp, true)
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('keyup', onUp, true) }
  })

  function close() {
    if (dirty && !confirm('Close? Your layer and motion changes aren’t saved. (Parts are already saved.)')) return
    onClose()
  }

  function addLayer(id: string) {
    const sh = shapeOf(id)
    const c = sh ? { id, name: SHAPES.find((x) => x.id === sh)!.label, ready: true } : choices.find((x) => x.id === id)
    if (!c?.ready || scene.layers.length >= MAX_SCENE_LAYERS) return
    // each new layer a little in front of the last, so it doesn't sink into it
    // (a pin back goes behind the rearmost layer instead, facing back)
    const z = isBackShape(sh) ? (scene.layers.length ? Math.min(...scene.layers.map((l) => l.pos[2])) - 0.03 : -0.03)
      : scene.layers.length ? Math.max(...scene.layers.map((l) => l.pos[2])) + 0.06 : 0
    const l = newLayer(c.id, c.id === SELF ? badge.name || 'This badge' : c.name, z)
    edit((s) => ({ ...s, layers: [...s.layers, l] }))
    setSel(l.id)
    setPicking(false)
    setTimeout(() => stage.current?.view('frame'), 400) // once it's built, everything in view
  }

  function removeLayer(l: SceneLayer) {
    if (!confirm(`Take the "${l.name}" layer out? (Nothing is saved until you press Save — the part itself stays in the Designer.)`)) return
    edit((s) => ({ ...s, layers: s.layers.filter((x) => x.id !== l.id) }))
    if (sel === l.id) setSel(null)
  }

  function moveLayer(i: number, d: -1 | 1) {
    edit((s) => {
      const layers = [...s.layers]
      const j = i + d
      if (j < 0 || j >= layers.length) return s
      ;[layers[i], layers[j]] = [layers[j], layers[i]]
      return { ...s, layers }
    })
  }

  async function save(clearLayers = false) {
    if (clearLayers && !confirm('Take every layer away? The badge goes back to its own pin in 3D. Its parts stay in the Designer.')) return
    setSaving(true); setError('')
    try {
      const next = clearLayers ? { ...sceneRef.current, layers: [] } : sceneRef.current
      await onApply(JSON.parse(JSON.stringify(next)))
      if (clearLayers) { setScene(next); setSel(null) }
      setDirty(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setSaving(false) }
  }

  const t = Math.round(shownTime * 1e5) / 1e5 // (exact: a typed time can be a fraction of a frame)
  const now = layer ? sampleLayer(layer, t) : null
  const keysHere = layer ? CHANNELS.filter((c) => chanKeyAt(layer, c, t) >= 0) : []
  /** A channel's key state at the playhead: keyed here, animated (keys elsewhere), or not animated */
  const keyState = (c: Channel): 'key' | 'anim' | 'none' => (!layer ? 'none' : chanKeyAt(layer, c, t) >= 0 ? 'key' : isAnimated(layer, c) ? 'anim' : 'none')
  /** Key or unkey one channel at the playhead */
  const toggleKey = (c: Channel) => layer && editLayer(layer.id, (l) => (chanKeyAt(l, c, t) >= 0 ? unkeyChannels(l, t, [c]) : keyChannels(l, t, [c])))
  /** Key (or, when all are keyed, unkey) a row of channels */
  const toggleRow = (cs: Channel[]) => layer && editLayer(layer.id, (l) => (cs.every((c) => chanKeyAt(l, c, t) >= 0) ? unkeyChannels(l, t, cs) : keyChannels(l, t, cs)))
  const setPlace = (pos: Vec3, rot: Vec3) => layer && editLayer(layer.id, (l) => placeAt(l, t, pos, rot))
  /** The playhead to the picked layer's previous / next key (every layer's, with none picked) */
  const jumpKey = (dir: 1 | -1) => { const k = nextKeyTime(layer, scene.layers, t, dir); if (k !== null) { setPlaying(false); setTime(k) } }
  const studioTarget: Target | null = studioFor === SELF
    ? { id: SELF, name: badge.name, art: self, isSelf: true }
    : (() => { const p = scene.parts.find((x) => x.id === studioFor); return p ? { id: p.id, name: p.name, art: p.art, isSelf: false } : null })()
  // a target dressed as a badge (the Relief Studio and the 3D preview): the badge's own pin without its layers
  const asBadge = (t: Target) => (t.isSelf ? { ...badge, scene: undefined } : partAsBadge(badge, scene.parts.find((p) => p.id === t.id)!))

  return createPortal(
    <div className="fixed inset-0 z-[100] flex flex-col bg-[#0f0d0b] text-ink" role="dialog" aria-label="Relief Studio ADV">
      {/* Top bar: which tab, and saving */}
      <header className="shrink-0 flex items-center gap-4 border-b border-slate-800 bg-slate-900 px-4 py-2">
        <div className="min-w-0">
          <div className="text-sm font-bold text-ink truncate">Relief Studio ADV · {badge.name || 'New badge'}</div>
          <div className="text-[0.6875rem] text-slate-500">The badge&rsquo;s pin, its parts, and how they move. Its art still shows flat in the book.</div>
        </div>
        <div className="mx-auto flex rounded-xl border border-slate-700 bg-slate-950 p-0.5">
          {([['design', PenTool, 'Designer', 'The badge and its parts'], ['animate', Clapperboard, 'Animate', 'Place and move them']] as const).map(([id, Icon, label, sub]) => (
            <button key={id} onClick={() => setTab(id)}
              className={cn('flex items-center gap-2 px-4 py-1.5 rounded-lg text-left', tab === id ? 'bg-amber-500 text-black' : 'text-slate-400 hover:text-ink')}>
              <Icon size={15} />
              <span className="flex flex-col leading-tight"><span className="text-xs font-bold">{label}</span><span className={cn('text-[0.625rem]', tab === id ? 'text-black/70' : 'text-slate-500')}>{sub}</span></span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {error && <span className="text-xs text-red-600 max-w-[16rem] truncate" title={error}>{error}</span>}
          <span className="text-[0.625rem] text-slate-500 text-right leading-tight hidden xl:block">{tab === 'design' ? 'Saves as you go' : dirty ? 'Unsaved layer changes' : 'All saved'}</span>
          <button onClick={close} className="btn-secondary !py-1.5 !text-xs">{dirty ? 'Cancel' : 'Close'}</button>
          <button onClick={() => save()} disabled={saving || !dirty} title="Save the layers and motion with the badge (live at once)" className="btn-primary !py-1.5 !text-xs disabled:opacity-50">{saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}Save</button>
          <button onClick={close} aria-label="Close" className="w-8 h-8 rounded-full hover:bg-slate-800 flex items-center justify-center"><X size={17} /></button>
        </div>
      </header>

      {/* ── Designer: this badge's parts ── */}
      {tab === 'design' && (
        <div className="flex-1 min-h-0 flex">
          <aside className="w-[260px] shrink-0 border-r border-slate-800 bg-slate-900 overflow-y-auto p-3 flex flex-col gap-2">
            {/* how the 3D pin is made — the same switch as the badge editor's */}
            <div className="flex rounded-xl border border-slate-700 bg-slate-950 p-0.5 text-[0.6875rem] mb-1">
              {([['art', 'From the art'], ['layered', 'Layered']] as const).map(([m, label]) => (
                <button key={m} onClick={() => { if ((layered ? 'layered' : 'art') !== m) void setMode(m) }}
                  title={m === 'art' ? 'The 3D pin is made from the Pin Art (the Simple way)' : 'The 3D pin is built from parts here; the Pin Art is only the book’s picture'}
                  className={cn('flex-1 rounded-lg px-2 py-1 font-semibold', (layered ? 'layered' : 'art') === m ? 'bg-amber-500 text-black' : 'text-slate-400 hover:text-ink')}>{label}</button>
              ))}
            </div>
            {layered ? (
              <>
                <div className="text-xs font-semibold text-slate-400 px-1">In the book</div>
                <button onClick={() => setPartSel(BOOK)} title="The picture the book and lists show — not part of the 3D pin"
                  className={cn('flex items-center gap-2 rounded-lg border px-2 py-2 text-left', partSel === BOOK ? 'border-amber-600 bg-amber-500/15' : 'border-slate-800 hover:border-slate-700')}>
                  <Thumb url={self.imageUrl} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold truncate">Book art</div>
                    <span className="text-[0.625rem] text-slate-500">{self.imageUrl ? 'The flat picture' : 'None yet'}</span>
                  </div>
                </button>
                {selfInUse && (
                  <button onClick={() => setPartSel(SELF)} title="The badge's own pin — older layers still show it"
                    className={cn('flex items-center gap-2 rounded-lg border px-2 py-2 text-left', partSel === SELF ? 'border-amber-600 bg-amber-500/15' : 'border-slate-800 hover:border-slate-700')}>
                    <Thumb url={self.imageUrl} />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold truncate">The badge&rsquo;s own pin</div>
                      <span className="text-[0.625rem] text-amber-700">Older layers show it</span>
                    </div>
                  </button>
                )}
              </>
            ) : (
              <>
                <div className="text-xs font-semibold text-slate-400 px-1">The badge</div>
                <button onClick={() => setPartSel(SELF)} title="The badge's own pin — the one collectors get"
                  className={cn('flex items-center gap-2 rounded-lg border px-2 py-2 text-left', partSel === SELF ? 'border-amber-600 bg-amber-500/15' : 'border-slate-800 hover:border-slate-700')}>
                  <Thumb url={self.imageUrl} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold truncate">{badge.name || 'This badge'}</div>
                    <StatusChip status={partStatus(self)} running={jobs[SELF]?.state === 'running'} />
                  </div>
                </button>
              </>
            )}
            <div className="text-xs font-semibold text-slate-400 px-1 mt-2">{layered ? 'Parts — the 3D pin' : 'Its parts'}</div>
            {scene.parts.map((p) => {
              const st = partStatus(p.art)
              return (
                <button key={p.id} onClick={() => setPartSel(p.id)}
                  className={cn('flex items-center gap-2 rounded-lg border px-2 py-2 text-left', partSel === p.id ? 'border-amber-600 bg-amber-500/15' : 'border-slate-800 hover:border-slate-700')}>
                  <Thumb url={p.art.imageUrl} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold truncate">{p.name}</div>
                    <StatusChip status={st} running={jobs[p.id]?.state === 'running'} />
                  </div>
                </button>
              )
            })}
            {scene.parts.length < MAX_SCENE_PARTS
              ? <button onClick={addPart} className="flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-700 px-2 py-2.5 text-xs font-semibold text-slate-400 hover:text-ink hover:border-slate-600"><Plus size={14} />New part</button>
              : <p className="text-[0.6875rem] text-slate-500 px-1">{MAX_SCENE_PARTS} parts at most.</p>}
            <p className="text-[0.6875rem] text-slate-500 leading-snug px-1 mt-2">
              {layered
                ? 'Every piece of the 3D pin is a part — the main pin, a gear, a banner — each from its own art (it can be cleaner than the book picture). Parts never show in a book.'
                : 'Parts belong to this badge only — they never show in a book or in another badge. Make one for each piece you want to move separately (a gear, a tree, a banner). Without parts, this is simply the badge’s Relief Studio.'}
            </p>
          </aside>

          {partSel === BOOK && layered ? (
            <>
              <div className="relative flex-1 min-w-0 flex items-center justify-center">
                {self.imageUrl
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={badgeArt(self.imageUrl, 1080)} alt="" className="max-w-[60%] max-h-[75%] object-contain" />
                  : <div className="text-center text-sm text-white/45"><ImageIcon className="mx-auto mb-2 text-white/30" size={30} />No book picture yet.</div>}
                <div className="absolute top-3 left-3 rounded-lg bg-black/55 px-2.5 py-1 text-[0.6875rem] text-white/70">How it shows in the book &mdash; flat</div>
              </div>
              <aside className="w-[360px] shrink-0 border-l border-slate-800 bg-slate-900 overflow-y-auto p-4 flex flex-col gap-4">
                <div>
                  <div className="text-base font-bold text-ink">Book art</div>
                  <p className="text-[0.6875rem] text-slate-500 leading-snug mt-0.5">The picture the book, the shelf and lists show. It isn&rsquo;t part of the 3D pin &mdash; changing it never touches the parts or layers.</p>
                </div>
                <FileField label="Upload a picture" accept="image/png,image/webp,image/jpeg" badgeId={badge.id} kind="art" value={self.imageUrl}
                  onChange={(url) => { void replaceBookArt(url).catch((e) => setPartError(String(e))) }} />
                <div className="flex flex-col gap-1.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                  <button onClick={() => void makeBookArt()} disabled={!scene.layers.length || !!bookBusy || building.length > 0} className="btn-secondary justify-center !text-xs disabled:opacity-50">
                    {bookBusy ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}{bookBusy || 'Make book art from the 3D'}
                  </button>
                  <p className="text-[0.6875rem] text-slate-500 leading-snug">
                    {scene.layers.length
                      ? <>The layers seen from the front, background clear, at the playhead (frame {+(time * FPS).toFixed(2)} &mdash; set it in Animate). So the book matches the 3D pin.</>
                      : 'Add layers in Animate first.'}
                  </p>
                </div>
                <div className="flex flex-col gap-1.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                  <button onClick={startFromBook} disabled={!self.imageUrl || scene.parts.length >= MAX_SCENE_PARTS} className="btn-secondary justify-center !text-xs disabled:opacity-50"><Copy size={14} />Start a part from the book art</button>
                  <p className="text-[0.6875rem] text-slate-500 leading-snug">When the book picture is a good start for the 3D: a new part with a copy of it{self.reliefKit ? ' and its 3D maps (nothing is bought twice)' : ''}. After that the two are separate.</p>
                </div>
                {partError && <p className="text-xs text-red-600">{partError}</p>}
              </aside>
            </>
          ) : target ? (
            <>
              {/* its 3D pin, once it's shaped */}
              <div className="relative flex-1 min-w-0">
                {partStatus(target.art) === 'ready' && (
                  // geometry, and Mesh detail: a lighter mesh for a small part
                  <div className="absolute top-3 right-3 z-10 w-60 rounded-xl bg-black/60 p-3 text-[0.6875rem] text-white/75 backdrop-blur-sm">
                    <div className="flex items-center gap-1.5 font-semibold text-white/90"><Layers3 size={13} />Geometry</div>
                    <div className="mt-1 grid grid-cols-2 gap-x-2 tabular-nums">
                      <span className="text-white/50">Triangles</span><span className="text-right">{stats ? stats.triangles.toLocaleString() : '…'}</span>
                      <span className="text-white/50">Vertices</span><span className="text-right">{stats ? stats.vertices.toLocaleString() : '…'}</span>
                    </div>
                    {!target.art.model && (
                      <label className="mt-2.5 block">
                        <span className="flex items-center text-white/60">Mesh detail<span className="ml-auto tabular-nums text-white/90">{Math.round((detailDraft ?? target.art.meshDetail ?? 1) * 100)}%</span></span>
                        <input type="range" min={0.1} max={1} step={0.05} value={detailDraft ?? target.art.meshDetail ?? 1} className="w-full accent-amber-500"
                          onChange={(e) => setDetailDraft(Number(e.target.value))}
                          onPointerUp={() => { const v = detailDraft; if (v === null) return; void commitArt(target.id, (a) => ({ ...a, meshDetail: v >= 0.999 ? undefined : v })).catch(() => {}) }}
                          onKeyUp={() => { const v = detailDraft; if (v === null) return; void commitArt(target.id, (a) => ({ ...a, meshDetail: v >= 0.999 ? undefined : v })).catch(() => {}) }} />
                        <span className="block text-[0.625rem] text-white/45 leading-snug">Lighter for small parts nobody sees up close. Saved at once; every 3D view uses it.</span>
                      </label>
                    )}
                  </div>
                )}
                {partStatus(target.art) === 'ready'
                  ? <PinInspector key={target.id + JSON.stringify(target.art)} def={asBadge(target)} embedded onClose={() => {}} onStats={setStats} />
                  : (
                    <div className="absolute inset-0 flex items-center justify-center">
                      {target.art.imageUrl
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={badgeArt(target.art.imageUrl, 1080)} alt="" className="max-w-[60%] max-h-[70%] object-contain opacity-90" />
                        : <div className="text-center text-sm text-white/45"><ImageIcon className="mx-auto mb-2 text-white/30" size={30} />Upload {target.isSelf ? 'the badge’s' : 'this part’s'} art on the right.</div>}
                    </div>
                  )}
              </div>
              <aside className="w-[360px] shrink-0 border-l border-slate-800 bg-slate-900 overflow-y-auto p-4 flex flex-col gap-4">
                {target.isSelf ? (
                  <div>
                    <div className="text-base font-bold text-ink truncate">{target.name}</div>
                    <p className="text-[0.6875rem] text-slate-500 leading-snug mt-0.5">The badge itself — the pin collectors get, and the one its layers show. Changes here save to the badge at once. (Its name, cards and book are in the badge editor.)</p>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <input key={target.id} defaultValue={target.name} aria-label="Part name"
                      onBlur={(e) => { const name = e.target.value.trim() || target.name; if (name !== target.name) void commitPart(target.id, (x) => ({ ...x, name })).catch(() => {}) }}
                      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                      className="flex-1 min-w-0 bg-transparent text-base font-bold text-ink outline-none focus:bg-slate-950 rounded px-1" />
                    <button onClick={() => part && deletePart(part)} title="Delete this part" className="text-slate-400 hover:text-red-600"><Trash2 size={15} /></button>
                  </div>
                )}
                <Step n={1} title="Art" done={!!target.art.imageUrl}>
                  <FileField label={target.isSelf ? 'Pin art' : 'Part art (PNG with transparency)'} accept="image/png,image/webp,image/jpeg" badgeId={target.isSelf ? badge.id : `${badge.id}/parts/${target.id}`} kind="art" value={target.art.imageUrl}
                    // new art starts it over: its maps and shape belong to the old picture
                    onChange={(imageUrl) => {
                      if (target.isSelf && target.art.reliefKit && !confirm('Replace the badge’s art? Its 3D maps and shape were made from the old picture, so they’re cleared — you’d make them again.')) return
                      setJobs((j) => ({ ...j, [target.id]: undefined as never }))
                      void commitArt(target.id, (a) => (imageUrl ? { imageUrl, relief: a.relief } as PartArt : { relief: a.relief } as PartArt)).catch(() => {})
                    }} />
                  <p className="text-[0.6875rem] text-slate-500 leading-snug">{target.isSelf ? 'Also the picture in the book.' : 'Just this piece, cut out. Where it’s see-through, the layers behind show.'}</p>
                </Step>
                <Step n={2} title="3D maps" done={!!target.art.reliefKit} off={!target.art.imageUrl}>
                  {target.art.imageUrl ? (
                    <>
                      <label className="flex items-start gap-2 text-xs text-slate-600" title="On: transparent areas inside the art become holes in the pin. Off: only the outside is cut out.">
                        <input type="checkbox" className="mt-0.5" checked={reliefSettings(target.art.relief).artHoles}
                          onChange={(e) => { const artHoles = e.target.checked; void commitArt(target.id, (a) => ({ ...a, relief: { ...reliefSettings(a.relief), artHoles } })).catch(() => {}) }} />
                        <span>Use transparency channel<span className="block text-[0.6875rem] text-slate-500">Transparent areas inside the art become holes. Make the maps again after changing it.</span></span>
                      </label>
                      <ReliefGeneration badge={asBadge(target)} job={jobs[target.id] ?? null} redo={redo} setRedo={setRedo} onGenerate={(ps) => makeMaps(target, ps)} />
                    </>
                  ) : <p className="text-[0.6875rem] text-slate-500">Upload its art first.</p>}
                  {jobs[target.id]?.state === 'offline' && <p className="text-[0.6875rem] text-amber-600 leading-snug">HavenRelief isn&rsquo;t running on this computer. Start it: <code>cd tools/havenrelief</code> then <code>.venv/bin/python server.py</code>.</p>}
                  {jobs[target.id]?.state === 'error' && <p className="text-[0.6875rem] text-amber-600 leading-snug">{jobs[target.id]?.msg}</p>}
                  {jobs[target.id]?.state === 'done' && <p className="text-[0.6875rem] text-emerald-600 leading-snug">{jobs[target.id]?.msg}</p>}
                  {jobs[target.id]?.state === 'running' && <p className="text-[0.6875rem] text-slate-500">About 2&frac12; minutes — keep this open.</p>}
                </Step>
                <Step n={3} title="Shape" done={partStatus(target.art) === 'ready'} off={!target.art.reliefKit}>
                  <button onClick={() => setStudioFor(target.id)} disabled={!target.art.reliefKit || jobs[target.id]?.state === 'running'} className="btn-secondary justify-center !text-xs disabled:opacity-50"><Sparkles size={14} />{partStatus(target.art) === 'ready' ? 'Reshape in the Relief Studio' : 'Shape it in the Relief Studio'}</button>
                  <p className="text-[0.6875rem] text-slate-500 leading-snug">Depth, steps, finishes — then &ldquo;Save relief&rdquo; there.{target.isSelf ? ' That’s the badge’s pin from then on.' : ' It’s ready for a layer after that.'}</p>
                </Step>
                {partStatus(target.art) === 'ready' && (
                  <button onClick={() => { setTab('animate'); addLayer(target.id) }} className="btn-secondary justify-center !text-xs"><ArrowRight size={14} />Add it as a layer in Animate</button>
                )}
                {partError && <p className="text-xs text-red-600">{partError}</p>}
              </aside>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center">
              <div className="text-center text-sm text-white/50 max-w-sm">
                <PenTool className="mx-auto mb-3 text-white/30" size={30} />
                Pick the badge or a part on the left.
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Animate: layers and motion (kept mounted, so the 3D space isn't rebuilt each switch) ── */}
      <div className={cn('flex-1 min-h-0 flex flex-col', tab !== 'animate' && 'hidden')}>
      <div className="flex-1 min-h-0 flex">
        {/* The 3D space */}
        <div className="relative flex-1 min-w-0">
          <div ref={mountRef} className="absolute inset-0" />
          {/* tools, top left */}
          <div className="absolute top-3 left-3 flex gap-0.5 rounded-xl bg-black/55 p-1 backdrop-blur-sm">
            {([['move', Move, 'Move', 'W'], ['turn', RotateCw, 'Turn', 'E'], ['pivot', Crosshair, 'Pivot', 'R']] as const).map(([id, Icon, label, k]) => (
              <button key={id} onClick={() => { setTool(id); if (id === 'pivot') setGlobal(false) }} title={`${label} (${k})`} disabled={playing}
                className={cn('flex items-center gap-1.5 pl-2.5 pr-2 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-40 transition-colors', tool === id ? 'bg-amber-500 text-black' : 'text-white/75 hover:bg-white/10')}>
                <Icon size={14} />{label}<kbd className={cn('ml-0.5 text-[0.5625rem] font-mono px-1 rounded', tool === id ? 'bg-black/15' : 'bg-white/10 text-white/50')}>{k}</kbd>
              </button>
            ))}
            <span className="w-px my-1 mx-0.5 bg-white/15" />
            <button onClick={() => { setGlobal((g) => !g); if (tool === 'pivot') setTool('move') }} disabled={playing || !scene.layers.length}
              title="Global: Move and Turn take every layer at once, round their middle — each layer's own numbers change"
              className={cn('flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-40 transition-colors', global ? 'bg-sky-500 text-black' : 'text-white/75 hover:bg-white/10')}>
              <span className={cn('w-3 h-3 rounded-[3px] border flex items-center justify-center', global ? 'border-black/50 bg-black/15' : 'border-white/40')}>{global && <Check size={9} strokeWidth={3} />}</span>
              <Globe size={14} />Global
            </button>
            <button onClick={centreOnSpin} disabled={playing || !scene.layers.length || building.length > 0}
              title="Move every layer (keys too) so the pin's middle sits on the spin point — the dashed blue line the badge viewer turns it round"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white/75 hover:bg-white/10 disabled:opacity-40">
              <LocateFixed size={14} />Centre
            </button>
          </div>
          {/* camera, top right */}
          <div className="absolute top-3 right-3 flex gap-0.5 rounded-xl bg-black/55 p-1 backdrop-blur-sm text-xs font-semibold">
            {(['front', 'angle', 'side', 'back'] as const).map((v) => (
              <button key={v} onClick={() => stage.current?.view(v)} className="px-2.5 py-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 capitalize">{v}</button>
            ))}
            <span className="w-px my-1 bg-white/15" />
            <button onClick={() => stage.current?.view('frame')} title="Fit every layer in view (F)" className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10"><Maximize2 size={12} />Frame</button>
            {layered && (
              <>
                <span className="w-px my-1 bg-white/15" />
                <button onClick={() => void makeBookArt()} disabled={!scene.layers.length || !!bookBusy || building.length > 0} title="Make the book picture from the 3D: from the front, at the playhead, background clear"
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 disabled:opacity-40">{bookBusy ? <Loader2 size={12} className="animate-spin" /> : <Camera size={12} />}{bookBusy || 'Book art'}</button>
              </>
            )}
          </div>
          {partError && tab === 'animate' && (
            <div className="absolute top-14 right-3 max-w-sm flex items-start gap-2 rounded-lg bg-red-950/80 px-3 py-2 text-[0.6875rem] text-red-100">
              <span className="flex-1">{partError}</span>
              <button onClick={() => setPartError('')} aria-label="Dismiss" className="text-red-200 hover:text-white"><X size={12} /></button>
            </div>
          )}
          {!scene.layers.length && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="text-center max-w-xs">
                <Layers className="mx-auto mb-3 text-white/30" size={32} />
                <div className="text-sm font-semibold text-white/70">No layers yet</div>
                <div className="mt-1 text-xs text-white/45 leading-relaxed">Add this badge or one of its parts from <b className="text-white/65">Layers</b> on the right. The first layer is the base and carries the pin back.</div>
              </div>
            </div>
          )}
          {/* what the tool does, bottom centre */}
          {layer && !playing && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 rounded-full bg-black/60 pl-3 pr-3.5 py-1.5 text-[0.6875rem] text-white/70 backdrop-blur-sm whitespace-nowrap pointer-events-none">
              <span className="font-semibold text-white/90">{layer.name}</span>
              <span className="text-white/35">·</span>
              {global ? <>Global: {tool === 'turn' ? 'drag a ring to turn every layer round their middle' : 'drag an arrow or square to move every layer together'}</>
                : tool === 'move' ? 'Drag an arrow to move along it, a square to slide in that plane'
                : tool === 'turn' ? <>Drag a ring: <b className="text-red-400">X</b> <b className="text-green-400">Y</b> <b className="text-sky-400">Z</b> each turns its own axis</>
                : 'Drag the dot to set the point it turns round'}
              <span className="text-white/35">·</span>Shift snaps
            </div>
          )}
          {building.length > 0 && (
            <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-lg bg-black/60 px-3 py-1.5 text-xs text-white/75">
              <Loader2 size={13} className="animate-spin" />Building {building.length === 1 ? 'a layer' : `${building.length} layers`}…
            </div>
          )}
          <div className="absolute bottom-3 right-[100px] text-[0.625rem] text-white/30 text-right pointer-events-none leading-relaxed">
            {sceneStats && sceneStats.triangles > 0 && <div className="tabular-nums text-white/45">{sceneStats.triangles.toLocaleString()} triangles · {sceneStats.vertices.toLocaleString()} vertices</div>}
            Drag: orbit · right-drag: pan · scroll: zoom
          </div>
        </div>

        {/* Layers and the picked one's inspector */}
        <aside className="w-[340px] shrink-0 border-l border-slate-800 bg-slate-900 overflow-y-auto flex flex-col">
          <section className="p-4 flex flex-col gap-1.5">
            <div className="flex items-center mb-1">
              <h3 className="text-[0.6875rem] font-bold uppercase tracking-wider text-slate-500">Layers</h3>
              <span className="ml-1.5 text-[0.625rem] text-slate-500 tabular-nums">{scene.layers.length}/{MAX_SCENE_LAYERS}</span>
              <span className="ml-2 text-[0.625rem] text-slate-500">back → front</span>
              {scene.layers.length < MAX_SCENE_LAYERS && (
                <button onClick={() => setPicking((p) => !p)} className={cn('ml-auto flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold', picking ? 'bg-amber-500 text-black' : 'text-amber-800 hover:bg-amber-500/15')}>
                  {picking ? <X size={13} /> : <Plus size={13} />}{picking ? 'Done' : 'Add'}
                </button>
              )}
            </div>
            {picking && (
              <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-2 mb-1">
                {choices.map((c) => (
                  <button key={c.id} onClick={() => addLayer(c.id)} disabled={!c.ready} title={c.ready ? `Add ${c.name} as a layer` : `${c.name} — ${c.status}`}
                    className="group flex flex-col items-center gap-1 rounded-lg p-1.5 hover:bg-amber-500/15 disabled:opacity-40 disabled:hover:bg-transparent">
                    <div className="relative">
                      <Thumb url={c.id === SELF ? self.imageUrl : scene.parts.find((p) => p.id === c.id)?.art.imageUrl} />
                      {c.ready && <span className="absolute -right-1 -bottom-1 w-4 h-4 rounded-full bg-amber-500 text-black flex items-center justify-center opacity-0 group-hover:opacity-100"><Plus size={10} /></span>}
                    </div>
                    <span className="text-[0.625rem] leading-tight text-center line-clamp-2">{c.id === SELF ? badge.name || 'This badge' : c.name}</span>
                    {!c.ready && <span className="text-[0.5625rem] text-amber-700 -mt-0.5">{c.status}</span>}
                  </button>
                ))}
                <button onClick={() => setTab('design')} className="flex flex-col items-center justify-center gap-1 rounded-lg p-1.5 border border-dashed border-slate-700 text-slate-500 hover:text-ink hover:border-slate-600">
                  <PenTool size={16} /><span className="text-[0.625rem] leading-tight text-center">New part in the Designer</span>
                </button>
                <div className="col-span-3 mt-1 pt-1.5 border-t border-slate-800 text-[0.625rem] font-bold uppercase tracking-wider text-slate-500 px-0.5">Shapes</div>
                {SHAPES.map((sh) => (
                  <button key={sh.id} onClick={() => addLayer(SHAPE_PREFIX + sh.id)} title={sh.hint}
                    className="group flex flex-col items-center gap-1 rounded-lg p-1.5 hover:bg-amber-500/15">
                    <Thumb url={SHAPE_PREFIX + sh.id} />
                    <span className="text-[0.625rem] leading-tight text-center">{sh.label}</span>
                  </button>
                ))}
              </div>
            )}
            {scene.layers.map((l, i) => {
              const missing = !layerSource(scene, l, self)
              return (
                <div key={l.id} onClick={() => setSel(l.id)}
                  className={cn('group flex items-center gap-2 rounded-xl border px-2 py-1.5 cursor-pointer transition-colors', sel === l.id ? 'border-amber-600 bg-amber-500/15' : 'border-transparent hover:bg-slate-800/60', l.hidden && 'opacity-50')}>
                  <Thumb url={thumbOf(l)} small />
                  <div className="flex-1 min-w-0">
                    <input value={l.name} onChange={(e) => editLayer(l.id, (x) => ({ ...x, name: e.target.value }))} onClick={(e) => e.stopPropagation()}
                      className="w-full bg-transparent text-sm font-semibold text-ink outline-none focus:bg-slate-950 rounded px-1 -mx-1" />
                    <div className="flex items-center gap-1.5 text-[0.625rem] text-slate-500">
                      {i === 0 && <span title="The first layer carries the pin back">Base</span>}
                      {missing && <span className="text-amber-700" title="Its part was deleted or isn't shaped yet">Not ready</span>}
                      {keyTimes(l).length > 0 ? <span className="flex items-center gap-0.5 text-amber-700"><Diamond size={8} />{CHANNELS.filter((c) => isAnimated(l, c)).length} animated</span> : <span>Still</span>}
                    </div>
                  </div>
                  <div className="flex items-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <button title="Further back" onClick={(e) => { e.stopPropagation(); moveLayer(i, -1) }} disabled={i === 0} className="p-0.5 text-slate-400 hover:text-ink disabled:opacity-25"><ChevronUp size={14} /></button>
                    <button title="Further forward" onClick={(e) => { e.stopPropagation(); moveLayer(i, 1) }} disabled={i === scene.layers.length - 1} className="p-0.5 text-slate-400 hover:text-ink disabled:opacity-25"><ChevronDown size={14} /></button>
                  </div>
                  <button title={l.hidden ? 'Show' : 'Hide'} onClick={(e) => { e.stopPropagation(); editLayer(l.id, (x) => ({ ...x, hidden: !x.hidden })) }} className="p-0.5 text-slate-400 hover:text-ink">{l.hidden ? <EyeOff size={14} /> : <Eye size={14} />}</button>
                </div>
              )
            })}
          </section>

          {layer && now && (
            <section className="border-t border-slate-800 p-4 flex flex-col gap-4">
              <div className="flex items-center gap-2">
                <Thumb url={thumbOf(layer)} small />
                <div className="text-sm font-bold flex-1 truncate">{layer.name}</div>
                <button onClick={() => removeLayer(layer)} title="Take this layer out" className="p-1 text-slate-400 hover:text-red-600"><Trash2 size={14} /></button>
              </div>

              {/* keys at the playhead: all six channels at once (S), or each on its own below */}
              <div className={cn('flex items-center gap-1 rounded-xl border p-1', keysHere.length ? 'border-amber-600 bg-amber-500/15' : 'border-slate-800 bg-slate-950')}>
                <button onClick={() => jumpKey(-1)} title="Previous key (,)" className="p-1.5 rounded-lg text-slate-500 hover:text-ink hover:bg-slate-800"><ChevronLeft size={14} /></button>
                {keysHere.length === CHANNELS.length ? (
                  <span className="flex-1 flex items-center gap-1.5 pl-1 text-xs font-semibold"><Diamond size={13} className="fill-amber-500 text-amber-700" />All keyed at frame {+(t * FPS).toFixed(2)}</span>
                ) : (
                  <button onClick={() => editLayer(layer.id, (l) => keyChannels(l, t))} title="Key every channel here (S)"
                    className="flex-1 flex items-center justify-center gap-1.5 rounded-lg py-1 text-xs font-semibold text-amber-800 hover:bg-amber-500/15">
                    <Diamond size={13} />Key all at frame {+(t * FPS).toFixed(2)}<kbd className="ml-0.5 text-[0.5625rem] font-mono px-1 rounded bg-amber-500/20">S</kbd>
                  </button>
                )}
                {keysHere.length > 0 && (
                  <button onClick={() => editLayer(layer.id, (l) => unkeyChannels(l, t))} title={`Delete the ${keysHere.length} key${keysHere.length === 1 ? '' : 's'} here`}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-slate-800"><Trash2 size={13} /></button>
                )}
                <button onClick={() => jumpKey(1)} title="Next key (.)" className="p-1.5 rounded-lg text-slate-500 hover:text-ink hover:bg-slate-800"><ChevronRight size={14} /></button>
              </div>
              <p className="text-[0.6875rem] text-slate-500 leading-snug -mt-2">
                Click a letter (or its <Diamond size={9} className="inline -mt-0.5" />) to key just that number here, again to take the key off.
                A number with keys gets a key wherever you change it; one without just moves.
              </p>

              <div className="flex flex-col gap-2">
                <h3 className="text-[0.6875rem] font-bold uppercase tracking-wider text-slate-500">Transform</h3>
                <Vec3Field label="Move" value={now.pos} step={0.005} decimals={3} onChange={(pos) => setPlace(pos, now.rot)}
                  keys={(['tx', 'ty', 'tz'] as const).map(keyState)} onKey={(i) => toggleKey((['tx', 'ty', 'tz'] as const)[i])} onKeyRow={() => toggleRow(['tx', 'ty', 'tz'])} />
                <Vec3Field label="Turn°" value={now.rot} step={0.5} decimals={1} onChange={(rot) => setPlace(now.pos, rot)}
                  keys={(['rx', 'ry', 'rz'] as const).map(keyState)} onKey={(i) => toggleKey((['rx', 'ry', 'rz'] as const)[i])} onKeyRow={() => toggleRow(['rx', 'ry', 'rz'])} />
                <Vec3Field label="Pivot" value={layer.pivot} step={0.005} decimals={3} onChange={(p) => editLayer(layer.id, (l) => movePivot(l, p))}
                  extra={<button onClick={() => editLayer(layer.id, (l) => movePivot(l, [0, 0, 0]))} title="Back to its centre" className="p-1 text-slate-400 hover:text-ink"><Crosshair size={12} /></button>} />
                <label className="flex items-center gap-2 text-xs">
                  <span className="w-11 text-slate-500 font-semibold">Size</span>
                  <input type="range" min={0.1} max={2} step={0.01} value={layer.scale} onChange={(e) => editLayer(layer.id, (l) => ({ ...l, scale: Number(e.target.value) }))} className="flex-1 accent-amber-600" />
                  <span className="w-9 text-right tabular-nums text-slate-500">{layer.scale.toFixed(2)}</span>
                </label>
                <p className="text-[0.625rem] text-slate-500 leading-snug">Drag a letter left or right to change its number (Shift = faster, Alt = finer). Gold = a key here, gold outline = keys elsewhere. The pivot (the point it turns round) and Size don&rsquo;t animate.</p>
              </div>
              {shapeOf(layer.part) && (() => {
                const look = layer.look ?? {}
                const shapeDefault = isBackShape(shapeOf(layer.part)) ? '#cfd2d6' : '#d6a646'
                const colour = look.color ?? shapeDefault
                const rough = look.rough ?? (isBackShape(shapeOf(layer.part)) ? 0.22 : 0.28)
                const setLook = (p: Partial<ShapeLook>) => editLayer(layer.id, (l) => ({ ...l, look: { ...l.look, ...p } }))
                return (
                  <div className="space-y-2.5 pt-3 border-t border-slate-800">
                    <h3 className="text-[0.6875rem] font-bold uppercase tracking-wider text-slate-500">Metal</h3>
                    <div className="grid grid-cols-3 gap-1.5">
                      {SHAPE_METALS.map((m) => (
                        <button key={m.label} onClick={() => setLook({ color: m.color })}
                          className={cn('flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[0.6875rem] text-left', colour.toLowerCase() === m.color ? 'border-amber-600 bg-amber-500/15 font-semibold' : 'border-slate-800 hover:border-slate-700')}>
                          <span className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/20" style={{ background: m.color }} />{m.label}
                        </button>
                      ))}
                    </div>
                    <label className="flex items-center gap-2 text-xs">
                      <span className="w-16 text-slate-500 font-semibold">Colour</span>
                      <input type="color" value={colour} onChange={(e) => setLook({ color: e.target.value })} className="h-7 w-10 rounded border border-slate-700 bg-transparent cursor-pointer" />
                      <span className="tabular-nums text-slate-500">{colour}</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs">
                      <span className="w-16 text-slate-500 font-semibold">Roughness</span>
                      <input type="range" min={0} max={1} step={0.01} value={rough} onChange={(e) => setLook({ rough: Number(e.target.value) })} className="flex-1 accent-amber-600" />
                      <span className="w-9 text-right tabular-nums text-slate-500">{rough.toFixed(2)}</span>
                    </label>
                    <p className="text-[0.625rem] text-slate-500 leading-snug">0 = mirror polish, 1 = matte.{layer.look ? <> <button onClick={() => editLayer(layer.id, (l) => { const { look: _l, ...rest } = l; void _l; return rest })} className="underline hover:text-ink">Back to its own metal</button></> : null}</p>
                  </div>
                )
              })()}

            </section>
          )}

          {badge.scene?.layers?.length ? (
            <div className="mt-auto border-t border-slate-800 p-4">
              <button onClick={() => save(true)} disabled={saving} className="text-[0.6875rem] text-slate-500 hover:text-red-600 underline">Remove all layers</button>
              <span className="text-[0.625rem] text-slate-500"> — back to the badge&rsquo;s own pin in 3D (parts are kept)</span>
            </div>
          ) : null}
        </aside>
      </div>

      {/* The timeline */}
      <Timeline scene={scene} time={shownTime} playing={playing} sel={sel} thumbOf={thumbOf}
        keySel={keySel} onKeySel={(id, refs) => { setSel(id); setKeySelOf({ layer: id, refs }) }}
        graph={graph} onGraph={setGraph}
        onTime={(v) => { setPlaying(false); setTime(v) }}
        onPlay={() => setPlaying((p) => !p)}
        onRewind={() => { setPlaying(false); setTime(0) }}
        onJump={jumpKey}
        onSelect={setSel}
        onScene={(fn) => edit(fn)}
        onLayer={editLayer}
      />
      </div>

      {studioTarget && (
        <ReliefStudio badge={asBadge(studioTarget)} folder={targetFolder(badge, studioTarget.id)} connect={connect} backTo="Relief Studio ADV"
          onClose={() => setStudioFor(null)}
          // the Studio's result is the badge's (or the part's) pin — saved with the badge straight away
          onApply={async (p) => { await commitArt(studioTarget.id, (a) => pinFields({ ...a, ...p })) }} />
      )}
    </div>,
    document.body,
  )
}

/** A hinge, drawn (the built-in shapes' picture) */
function HingeIcon({ barrel, small }: { barrel?: boolean; small?: boolean }) {
  const s = small ? 18 : 26
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round">
      {[3, 7.6, 12.2, 16.8].map((y, i) => <rect key={i} x={10} y={y} width={4} height={3.6} rx={1.2} fill={i % 2 ? 'currentColor' : 'none'} />)}
      {!barrel && <><rect x={2.5} y={4} width={7} height={16} rx={1.5} /><rect x={14.5} y={4} width={7} height={16} rx={1.5} /></>}
    </svg>
  )
}

/** A pin back, drawn (the back shapes' picture) */
function BackIcon({ kind, small }: { kind: string; small?: boolean }) {
  const s = small ? 18 : 26
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      {kind === 'magnet' ? <><circle cx={12} cy={12} r={8} /><circle cx={12} cy={12} r={4} /></>
        : kind === 'safety' ? <><path d="M4 9h15a2.5 2.5 0 0 1 0 5H8" /><circle cx={5.5} cy={14} r={1.5} /><path d="M4 9v5" /></>
        : <><path d="M12 12c-3-5-8-5-8 0s5 5 8 0c3 5 8 5 8 0s-5-5-8 0z" /><circle cx={12} cy={12} r={1.6} fill="currentColor" /></>}
    </svg>
  )
}

/** The Designer's Book art card (Layered): the badge's Pin Art as the book's picture, not a 3D pin */
const BOOK = 'book'

/** What the Designer works on: the badge's own pin (SELF) or a part */
interface Target { id: string; name: string; art: PartArt; isSelf: boolean }

/** Where a target's files go in Storage: the badge's own folder, or its part's */
const targetFolder = (b: BadgeDef, id: string) => (id === SELF ? `badges/${b.id}` : `badges/${b.id}/parts/${id}`)

function Thumb({ url, small }: { url?: string; small?: boolean }) {
  const size = small ? 'w-7 h-7' : 'w-10 h-10'
  if (url?.startsWith(SHAPE_PREFIX)) return <div className={cn(size, 'rounded bg-amber-500/15 shrink-0 flex items-center justify-center text-amber-700')}>{url.includes('back-') ? <BackIcon kind={url.split('back-')[1]} small={small} /> : <HingeIcon barrel={url.endsWith('barrel')} small={small} />}</div>
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={badgeArt(url, 96)} alt="" className={cn(size, 'object-contain shrink-0')} /> : <div className={cn(size, 'rounded bg-slate-800 shrink-0 flex items-center justify-center text-slate-600')}><ImageIcon size={small ? 12 : 15} /></div>
}

function StatusChip({ status, running }: { status: ReturnType<typeof partStatus>; running?: boolean }) {
  if (running) return <span className="text-[0.625rem] text-slate-500 flex items-center gap-1"><Loader2 size={9} className="animate-spin" />Making 3D maps…</span>
  return <span className={cn('text-[0.625rem] font-semibold', status === 'ready' ? 'text-emerald-600' : 'text-amber-700')}>{PART_STATUS[status]}</span>
}

function Step({ n, title, done, off, children }: { n: number; title: string; done?: boolean; off?: boolean; children: React.ReactNode }) {
  return (
    <section className={cn('flex flex-col gap-2 border-t border-slate-800 pt-3', off && 'opacity-55')}>
      <div className="flex items-center gap-2 text-xs font-bold">
        <span className={cn('w-5 h-5 rounded-full flex items-center justify-center text-[0.625rem]', done ? 'bg-emerald-600 text-white' : 'border border-slate-600 text-slate-500')}>{done ? <Check size={11} /> : n}</span>
        {title}
      </div>
      {children}
    </section>
  )
}

/** Move a layer's pivot without moving the layer: its position makes up for the new turning point —
 *  at each move key (by the turn there), and in its still place (by the turn at the start) */
function movePivot(l: SceneLayer, pivot: Vec3): SceneLayer {
  const fix = (pos: Vec3, rot: Vec3): Vec3 => {
    const d = new THREE.Vector3(l.pivot[0] - pivot[0], l.pivot[1] - pivot[1], l.pivot[2] - pivot[2]).multiplyScalar(l.scale)
    const turned = d.clone().applyEuler(new THREE.Euler(rot[0] / R2D, rot[1] / R2D, rot[2] / R2D, 'XYZ'))
    // world = pos + S·c + R·S·(p − c): keeping it, pos' = pos + (I − R)·S·(c − c')
    return [pos[0] + d.x - turned.x, pos[1] + d.y - turned.y, pos[2] + d.z - turned.z].map((v) => Math.round(v * 1e5) / 1e5) as Vec3
  }
  const at = (t: number) => { const p = sampleLayer(l, t); return fix(p.pos, p.rot) }
  const curves = { ...l.curves }
  const pos = [...l.pos] as Vec3
  ;(['tx', 'ty', 'tz'] as const).forEach((c, i) => {
    const ks = l.curves[c]
    if (ks?.length) curves[c] = ks.map((k) => ({ ...k, v: at(k.t)[i] }))
    else pos[i] = at(0)[i]
  })
  return { ...l, pivot, pos, curves }
}

/** Three numbers with their axis letters: type, or drag a letter left / right to scrub the number
 *  (Shift ×10, Alt ÷10) — the way 3D programs do it. With `keys`: click a letter (or its diamond) to key
 *  or unkey that one number at the playhead; the label keys the row. */
function Vec3Field({ label, value, step, decimals, unit, onChange, extra, keys, onKey, onKeyRow }: {
  label: string; value: Vec3; step: number; decimals: number; unit?: string; onChange: (v: Vec3) => void; extra?: React.ReactNode
  keys?: ('key' | 'anim' | 'none')[]; onKey?: (i: number) => void; onKeyRow?: () => void
}) {
  const axes = ['X', 'Y', 'Z']
  const colours = ['text-red-600 bg-red-500/10', 'text-green-700 bg-green-500/10', 'text-sky-700 bg-sky-500/10']
  const scrub = useRef<{ i: number; x: number; from: number; moved: boolean } | null>(null)
  const set = (i: number, n: number) => { const next = [...value] as Vec3; next[i] = Number(n.toFixed(decimals)); onChange(next) }
  const allKeyed = keys?.every((k) => k === 'key')
  return (
    <div className="flex items-center gap-1.5 text-xs">
      {onKeyRow ? (
        <button onClick={onKeyRow} title={allKeyed ? `Take the ${label} keys here off` : `Key ${label} X, Y and Z here`}
          className="w-11 shrink-0 flex items-center gap-1 text-left text-slate-500 font-semibold hover:text-ink">
          {label}<Diamond size={8} className={cn(allKeyed ? 'fill-amber-500 text-amber-700' : keys?.some((k) => k !== 'none') ? 'text-amber-700' : 'text-slate-600')} />
        </button>
      ) : <span className="w-11 text-slate-500 font-semibold shrink-0">{label}</span>}
      {value.map((v, i) => {
        const k = keys?.[i] ?? 'none'
        return (
          <div key={i} className={cn('flex items-stretch flex-1 min-w-0 rounded-lg border overflow-hidden focus-within:border-amber-600',
            k === 'key' ? 'border-amber-600 bg-amber-400/25' : k === 'anim' ? 'border-amber-600/50 bg-amber-400/10' : 'border-slate-800 bg-slate-950')}>
            <span title={onKey ? 'Click: key / unkey this number here · drag: change it' : 'Drag left / right'}
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); scrub.current = { i, x: e.clientX, from: v, moved: false } }}
              onPointerMove={(e) => {
                const g = scrub.current
                if (!g || g.i !== i) return
                if (!g.moved && Math.abs(e.clientX - g.x) < 3) return
                g.moved = true
                const m = e.shiftKey ? 10 : e.altKey ? 0.1 : 1
                set(i, g.from + ((e.clientX - g.x) / 2) * step * m)
              }}
              onPointerUp={() => { const g = scrub.current; scrub.current = null; if (g && !g.moved && onKey) onKey(i) }}
              className={cn('w-5 shrink-0 flex items-center justify-center text-[0.625rem] font-bold cursor-ew-resize select-none',
                k === 'key' ? 'bg-amber-500 text-black' : colours[i])}>{axes[i]}</span>
            <NumberBox value={Number(v.toFixed(decimals))} step={step} onChange={(n) => set(i, n)} />
            {unit && <span className="flex items-center text-[0.625rem] text-slate-500">{unit}</span>}
            {onKey && (
              <button onClick={() => onKey(i)} title={k === 'key' ? 'Take this key off' : 'Key this number here'} className="px-1 flex items-center">
                <Diamond size={9} className={cn(k === 'key' ? 'fill-amber-500 text-amber-700' : k === 'anim' ? 'text-amber-700' : 'text-slate-500 hover:text-amber-700')} />
              </button>
            )}
          </div>
        )
      })}
      {extra}
    </div>
  )
}

/** The length of one play: typed freely (a draft), used on Enter or leaving the box, kept 0.5–60 s.
 *  ↑ / ↓ step by half a second. */
function DurationField({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    const n = Number(draft)
    if (draft.trim() && Number.isFinite(n)) onChange(Math.min(60, Math.max(0.5, Math.round(n * 10) / 10)))
    setDraft(null)
  }
  return (
    <label className="flex items-center gap-0.5 text-slate-500" title="How long one play lasts (0.5–60 s) — type a number, Enter to use it">
      <input type="text" inputMode="decimal" value={draft ?? String(value)}
        onFocus={(e) => { setDraft(String(value)); e.currentTarget.select() }}
        onChange={(e) => setDraft(e.target.value.replace(/[^0-9.]/g, ''))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.currentTarget.blur() }
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            const n = Math.min(60, Math.max(0.5, (Number(draft ?? value) || value) + (e.key === 'ArrowUp' ? 0.5 : -0.5)))
            setDraft(String(n)); onChange(n)
          }
        }}
        className="w-12 bg-transparent border-b border-dashed border-slate-600 focus:border-amber-600 focus:bg-slate-950 rounded-t text-ink tabular-nums outline-none text-center" />s
    </label>
  )
}

const LOOP_ICON: Record<SceneLoop, typeof Repeat> = { loop: Repeat, pingpong: ArrowRightLeft, once: Repeat1 }

function Timeline({ scene, time, playing, sel, thumbOf, keySel, onKeySel, graph, onGraph, onTime, onPlay, onRewind, onJump, onSelect, onScene, onLayer }: {
  scene: PinScene
  time: number
  playing: boolean
  sel: string | null
  thumbOf: (l: SceneLayer) => string | undefined
  keySel: KeyRef[]
  onKeySel: (layer: string, refs: KeyRef[]) => void
  graph: boolean
  onGraph: (on: boolean) => void
  onTime: (t: number) => void
  onPlay: () => void
  onRewind: () => void
  onJump: (dir: 1 | -1) => void
  onSelect: (id: string) => void
  onScene: (fn: (s: PinScene) => PinScene) => void
  onLayer: (id: string, fn: (l: SceneLayer) => SceneLayer) => void
}) {
  const d = scene.duration
  const trackRef = useRef<HTMLDivElement>(null)
  const timeAt = (clientX: number) => {
    const r = trackRef.current!.getBoundingClientRect()
    return snapT(Math.min(d, Math.max(0, ((clientX - r.left) / r.width) * d)))
  }
  const [open, setOpen] = useState<Record<string, boolean>>({}) // layers showing a row per channel
  const [graphH, setGraphH] = useState(280)
  // dragging keys along a track (all of a time's keys, or one channel's), or scrubbing
  const drag = useRef<{ layer: string; from: number; chans: Channel[] } | null>(null)
  const scrubbing = useRef(false)
  const pct = (t: number) => `${(Math.min(t, d) / d) * 100}%`
  const tickStep = d <= 4 ? 0.5 : d <= 20 ? 1 : 5
  const loopIdx = SCENE_LOOPS.findIndex((o) => o.id === scene.loop)
  const LoopIcon = LOOP_ICON[scene.loop]
  const layer = scene.layers.find((l) => l.id === sel) ?? null
  const selTan = (() => {
    if (!layer || !keySel.length) return null
    const tans = keySel.map((r) => layer.curves[r.c]?.find((k) => Math.abs(k.t - r.t) < 1e-6)?.tan ?? 'auto')
    return tans.every((x) => x === tans[0]) ? tans[0] : null
  })()
  const isPicked = (lid: string, c: Channel | null, t: number) => sel === lid && keySel.some((r) => Math.abs(r.t - t) < 1e-6 && (c === null || r.c === c))

  /** One row of key diamonds: a layer's summary (c = null, every channel) or one channel */
  // (a render function, not a component: a component made inside would be rebuilt each change, dropping a drag)
  function keyRow(l: SceneLayer, c: Channel | null) {
    const chans: Channel[] = c ? [c] : CHANNELS.filter((x) => isAnimated(l, x))
    const times = keyTimes(l, chans)
    const on = sel === l.id
    return (
      <div className={cn('relative flex-1 rounded-md transition-colors', c ? 'h-5' : 'h-6', on ? (c ? 'bg-amber-500/5' : 'bg-amber-500/10 ring-1 ring-amber-600/40') : 'bg-slate-950')}
        onPointerDown={(e) => {
          if (e.target !== e.currentTarget) return
          e.currentTarget.setPointerCapture(e.pointerId)
          scrubbing.current = true
          onSelect(l.id); onTime(timeAt(e.clientX)); onKeySel(l.id, [])
        }}
        onPointerMove={(e) => {
          if (scrubbing.current) { if (e.buttons & 1) onTime(timeAt(e.clientX)); return }
          const g = drag.current
          if (!g || g.layer !== l.id || !(e.buttons & 1)) return
          const to = timeAt(e.clientX)
          if (Math.abs(to - g.from) < 1e-6) return
          const next = moveKeysInTime(l, g.from, to, g.chans)
          if (next === l) return // would land on another key
          onLayer(l.id, () => next)
          drag.current = { ...g, from: to }
          onKeySel(l.id, g.chans.filter((x) => chanKeyAt(next, x, to) >= 0).map((x) => ({ c: x, t: to })))
          onTime(to)
        }}
        onPointerUp={() => { drag.current = null; scrubbing.current = false }}
        onPointerCancel={() => { drag.current = null; scrubbing.current = false }}>
        {/* the stretches between keys (a step holds: dashed) */}
        {times.slice(0, -1).map((t, i) => {
          const step = c && (l.curves[c]?.find((k) => Math.abs(k.t - t) < 1e-6)?.tan === 'step')
          return <div key={t} className={cn('absolute top-1/2 -translate-y-1/2 pointer-events-none', step ? 'h-0 border-t border-dashed border-amber-700/60' : 'h-1 rounded-full bg-amber-500/30')}
            style={{ left: pct(t), width: `calc(${pct(times[i + 1])} - ${pct(t)})`, ...(c && !step ? { background: CHANNEL_COLOUR[c] + '55' } : {}) }} />
        })}
        {times.map((t) => {
          const picked = isPicked(l.id, c, t)
          const here = chans.filter((x) => chanKeyAt(l, x, t) >= 0)
          return (
            <button key={t} title={`${t.toFixed(2)}s · ${here.map((x) => CHANNEL_LABEL[x]).join(', ')} — click to pick (Shift adds), drag to move`}
              onPointerDown={(e) => {
                e.stopPropagation()
                ;(e.currentTarget.parentElement as HTMLElement).setPointerCapture(e.pointerId)
                const refs = here.map((x) => ({ c: x, t }))
                const base = sel === l.id && (e.shiftKey || e.metaKey) ? keySel.filter((r) => !refs.some((q) => q.c === r.c && Math.abs(q.t - r.t) < 1e-6)) : []
                onKeySel(l.id, [...base, ...refs])
                drag.current = { layer: l.id, from: t, chans: here }
                onTime(t)
              }}
              className={cn('absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rotate-45 border transition-transform hover:scale-125',
                picked ? 'w-3.5 h-3.5 bg-amber-200 border-amber-800 ring-2 ring-amber-500/60' : c ? 'w-2.5 h-2.5 border-black/40' : 'w-3 h-3 bg-amber-500 border-amber-800', t > d && 'opacity-30')}
              style={{ left: pct(t), ...(c && !picked ? { background: CHANNEL_COLOUR[c] } : {}) }} />
          )
        })}
        {!times.length && on && !c && <span className="absolute inset-0 flex items-center pl-2 text-[0.625rem] text-slate-500 pointer-events-none">No keys — it stays still. Click an X / Y / Z letter to key one number, or press S to key them all.</span>}
      </div>
    )
  }

  return (
    <div className="shrink-0 border-t border-slate-800 bg-slate-900 select-none">
      {/* transport */}
      <div className="flex items-center gap-2 px-4 py-2 text-xs border-b border-slate-800/70">
        <div className="flex items-center gap-0.5 rounded-full bg-slate-950 border border-slate-800 p-0.5">
          <button onClick={onRewind} title="To the start" className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-ink hover:bg-slate-800"><SkipBack size={13} /></button>
          <button onClick={() => onJump(-1)} title="Previous key (,)" className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-ink hover:bg-slate-800"><ChevronLeft size={14} /></button>
          <button onClick={onPlay} title="Play / pause (space)" className="w-9 h-9 rounded-full bg-amber-500 text-black flex items-center justify-center shadow-sm hover:bg-amber-400">{playing ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />}</button>
          <button onClick={() => onJump(1)} title="Next key (.)" className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-ink hover:bg-slate-800"><ChevronRight size={14} /></button>
          <button onClick={() => onScene((s) => ({ ...s, loop: SCENE_LOOPS[(loopIdx + 1) % SCENE_LOOPS.length].id }))} title={`${SCENE_LOOPS[loopIdx]?.label} — click to change`}
            className="w-7 h-7 rounded-full flex items-center justify-center text-amber-700 hover:bg-slate-800"><LoopIcon size={13} /></button>
        </div>
        <label className="flex items-center gap-1 text-slate-500" title="The frame the playhead is on (24 a second) — type one, fractions too (0.45 = 45/100 of the way into the first frame); ↑ ↓ a frame">
          Frame
          <span className="w-16 rounded-md border border-slate-700 bg-slate-950 focus-within:border-amber-600 font-semibold">
            <NumberBox value={Number((time * FPS).toFixed(2))} step={1} onChange={(f) => onTime(Math.min(d, Math.max(0, f / FPS)))} />
          </span>
        </label>
        <span className="tabular-nums text-ink w-14 text-right">{time.toFixed(3)}s</span>
        <span className="text-slate-500">/</span>
        <DurationField value={d} onChange={(v) => onScene((s) => ({ ...s, duration: v }))} />
        <span className="text-slate-500 ml-1">{SCENE_LOOPS[loopIdx]?.label}</span>
        <div className="flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 ml-3">
          {([[false, 'Timeline'], [true, 'Graph Editor']] as const).map(([g, label]) => (
            <button key={label} onClick={() => onGraph(g)} title={g ? 'Each number as a curve: edit keys and tangents (G)' : 'Keys along time (G)'}
              className={cn('px-2.5 py-1 rounded-md text-[0.6875rem] font-semibold', graph === g ? 'bg-amber-500 text-black' : 'text-slate-400 hover:text-ink')}>{label}</button>
          ))}
        </div>
        <div className="flex-1" />
        {layer && keySel.length > 0 && !graph ? (
          <div className="flex items-center gap-1.5 rounded-lg border border-amber-600/60 bg-amber-500/10 pl-2.5 pr-1 py-0.5">
            <Diamond size={11} className="fill-amber-500 text-amber-700" />
            <span className="font-semibold">{keySel.length} key{keySel.length === 1 ? '' : 's'}</span>
            <div className="flex rounded-md bg-slate-950 border border-slate-800 p-0.5">
              {TANGENTS.map((o) => (
                <button key={o.id} title={`${o.label} — ${o.hint}`} onClick={() => onLayer(layer.id, (l) => setTangent(l, keySel, o.id))}
                  className={cn('px-1.5 py-0.5 rounded text-[0.625rem] font-semibold', selTan === o.id ? 'bg-amber-500 text-black' : 'text-slate-400 hover:text-ink')}>{o.label}</button>
              ))}
            </div>
            <button onClick={() => { onLayer(layer.id, (l) => deleteKeys(l, keySel)); onKeySel(layer.id, []) }} title="Delete these keys (Del)" className="p-1 rounded text-slate-500 hover:text-red-600"><Trash2 size={12} /></button>
            <button onClick={() => onKeySel(layer.id, [])} title="Done" className="p-1 rounded text-slate-500 hover:text-ink"><X size={12} /></button>
          </div>
        ) : !graph ? <span className="text-[0.625rem] text-slate-500">Drag a track to scrub · click a key to pick it · drag a key to move it · ▸ shows each number</span> : null}
      </div>

      {graph ? (
        <div className="relative" style={{ height: graphH }}>
          {/* drag the top edge to make it taller */}
          <div className="absolute -top-1 inset-x-0 h-2 cursor-ns-resize z-10"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); (e.currentTarget as HTMLElement).dataset.y = String(e.clientY); (e.currentTarget as HTMLElement).dataset.h = String(graphH) }}
            onPointerMove={(e) => { const el = e.currentTarget as HTMLElement; if (!(e.buttons & 1) || !el.dataset.y) return; setGraphH(Math.min(window.innerHeight * 0.7, Math.max(160, Number(el.dataset.h) - (e.clientY - Number(el.dataset.y))))) }}
            onPointerUp={(e) => { delete (e.currentTarget as HTMLElement).dataset.y }} />
          {layer ? (
            <GraphEditor layer={layer} duration={d} time={time} sel={keySel} onSel={(refs) => onKeySel(layer.id, refs)} onTime={onTime} onLayer={(fn) => onLayer(layer.id, fn)} />
          ) : <div className="h-full flex items-center justify-center text-xs text-slate-500">Pick a layer to see its curves.</div>}
        </div>
      ) : (
        <div className="px-4 pb-2.5 pt-1">
          <div className="flex">
            <div className="w-44 shrink-0" />
            <div ref={trackRef} className="relative flex-1 h-6 cursor-ew-resize"
              onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); onTime(timeAt(e.clientX)) }}
              onPointerMove={(e) => { if (e.buttons & 1) onTime(timeAt(e.clientX)) }}>
              {Array.from({ length: Math.floor(d / tickStep) + 1 }, (_, i) => {
                const s = i * tickStep
                const whole = Math.abs(s - Math.round(s)) < 1e-6
                return <div key={i} className={cn('absolute bottom-0 border-l', whole ? 'h-3 border-slate-600' : 'h-1.5 border-slate-700')} style={{ left: pct(s) }}>
                  {whole && <span className="absolute -top-3 left-1 text-[0.5625rem] text-slate-500 tabular-nums">{s}s</span>}
                </div>
              })}
              <div className="absolute top-0 bottom-0 pointer-events-none" style={{ left: pct(time) }}>
                <div className="absolute -translate-x-1/2 bottom-0 w-3 h-3.5 rounded-t-sm rounded-b-[3px] bg-amber-500 shadow-sm [clip-path:polygon(0_0,100%_0,100%_60%,50%_100%,0_60%)]" />
              </div>
            </div>
          </div>
          <div className="relative max-h-52 overflow-y-auto">
            {scene.layers.map((l) => {
              const on = sel === l.id
              const chans = CHANNELS.filter((c) => isAnimated(l, c))
              return (
                <div key={l.id}>
                  <div className="flex items-center h-8">
                    <div className={cn('w-44 shrink-0 flex items-center gap-1.5 pr-2 text-xs', l.hidden && 'opacity-50')}>
                      <button onClick={() => setOpen((o) => ({ ...o, [l.id]: !o[l.id] }))} disabled={!chans.length} title="Show each number's keys"
                        className="w-4 text-slate-500 hover:text-ink disabled:opacity-20">{open[l.id] ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</button>
                      <button onClick={() => onSelect(l.id)} className={cn('flex items-center gap-2 min-w-0 text-left', on ? 'text-ink font-semibold' : 'text-slate-500 hover:text-ink')}>
                        <Thumb url={thumbOf(l)} small /><span className="truncate">{l.name}</span>
                      </button>
                    </div>
                    {keyRow(l, null)}
                  </div>
                  {open[l.id] && chans.map((c) => (
                    <div key={c} className="flex items-center h-6">
                      <div className="w-44 shrink-0 flex items-center gap-1.5 pl-6 pr-2 text-[0.6875rem] text-slate-500">
                        <span className="w-2 h-2 rounded-sm" style={{ background: CHANNEL_COLOUR[c] }} />{CHANNEL_LABEL[c]}
                      </div>
                      {keyRow(l, c)}
                    </div>
                  ))}
                </div>
              )
            })}
            {scene.layers.length > 0 && (
              <div className="absolute top-0 bottom-0 left-44 right-0 pointer-events-none">
                <div className="absolute top-0 bottom-0 w-0.5 -translate-x-1/2 bg-amber-500" style={{ left: pct(time) }} />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// ── The editor's 3D stage ───────────────────────────────────────────────────────────────────

type CameraView = 'front' | 'angle' | 'side' | 'back'

/** A turn as X / Y / Z degrees (order XYZ) that reads on from where it started: of the two angle sets
 *  that make the same turn, each wound by whole turns, the one nearest "started + the ring's angle on its
 *  own axis" — so turning everything 200° round Y reads Y 200, not X 180 · Y −20 · Z 180 */
function nearestEuler(q: THREE.Quaternion, start: Vec3, axis: number, deg: number): Vec3 {
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ')
  const a: Vec3 = [e.x * R2D, e.y * R2D, e.z * R2D]
  const b: Vec3 = [a[0] + 180, 180 - a[1], a[2] + 180]
  const aim = [...start] as Vec3
  aim[axis] += deg
  const wind = (c: Vec3) => c.map((v, k) => v + 360 * Math.round((aim[k] - v) / 360)) as Vec3
  const ca = wind(a), cb = wind(b)
  const dist = (c: Vec3) => c.reduce((t, v, k) => t + Math.abs(v - aim[k]), 0)
  return (dist(ca) <= dist(cb) ? ca : cb).map((v) => Math.round(v * 100) / 100) as Vec3
}

interface EditorStage {
  sync: (scene: PinScene, t: number, self: LayerArt) => void
  select: (id: string | null, tool: 'move' | 'turn' | 'pivot', global?: boolean) => void
  /** Glide the camera to a view, or fit every layer in */
  view: (v: CameraView | 'frame') => void
  /** The layers from the front at the current pose, background clear, as a PNG data URL ('' = nothing built) */
  snapshot: (size: number) => string
  /** The middle of every layer as posed now (null = nothing built yet) */
  middle: () => Vec3 | null
  /** Shift held: moves in 0.01 steps, turns in 15° */
  snap: (on: boolean) => void
  dispose: () => void
}

function createEditorStage(mount: HTMLDivElement, cb: {
  onPick: (id: string | null) => void
  onBuilding: (ids: string[]) => void
  onPlace: (id: string, pos: Vec3, rot: Vec3) => void
  onPlaceAll: (moves: Record<string, { pos: Vec3; rot: Vec3 }>) => void
  onPivot: (id: string, pivot: Vec3) => void
  onStats: (s: { triangles: number; vertices: number }) => void
}): EditorStage {
  // (alpha: the book-art snapshot is rendered with a clear background)
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(mount.clientWidth, mount.clientHeight)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.85
  renderer.outputColorSpace = THREE.SRGBColorSpace
  const BG = 0x15120f
  renderer.setClearColor(BG, 1)
  mount.appendChild(renderer.domElement)
  const maxAniso = renderer.capabilities.getMaxAnisotropy()

  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environment = envTex
  scene.environmentIntensity = 0.32
  const key = new THREE.DirectionalLight(0xffe9c4, 3.2); key.position.set(-2.6, 3, 1.6)
  const rim = new THREE.DirectionalLight(0xa9c4ff, 1.6); rim.position.set(2.5, 1.2, -2.5)
  const fill = new THREE.DirectionalLight(0xc9d6ff, 0.35); fill.position.set(2.5, -1.5, 2)
  const backKey = new THREE.DirectionalLight(0xffe2b0, 1.8); backKey.position.set(-2, 2.5, -2.5)
  scene.add(key, rim, fill, backKey, new THREE.AmbientLight(0xffffff, 0.05))
  const grid = new THREE.GridHelper(2, 20, 0x5a4a35, 0x2c241b)
  grid.rotation.x = Math.PI / 2
  grid.position.z = -0.15
  scene.add(grid)
  // The spin axis: the badge viewer turns the pin round the origin's up line (it never re-centres it) —
  // a faint dashed line with a small ring where the pin's middle belongs
  const spinAxis = new THREE.Group()
  {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -0.75, 0), new THREE.Vector3(0, 0.75, 0)])
    const line = new THREE.Line(g, new THREE.LineDashedMaterial({ color: 0x4fb3ff, dashSize: 0.03, gapSize: 0.02, transparent: true, opacity: 0.55, depthTest: false }))
    line.computeLineDistances()
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.022, 0.03, 32), new THREE.MeshBasicMaterial({ color: 0x4fb3ff, transparent: true, opacity: 0.7, depthTest: false, side: THREE.DoubleSide }))
    line.renderOrder = ring.renderOrder = 9
    spinAxis.add(line, ring)
  }
  scene.add(spinAxis)

  const camera = new THREE.PerspectiveCamera(30, mount.clientWidth / mount.clientHeight, 0.02, 50)
  camera.position.set(0.9, 0.5, 2.6)
  const orbit = new OrbitControls(camera, renderer.domElement)
  orbit.enableDamping = true
  orbit.dampingFactor = 0.1

  const gizmo = new TransformControls(camera, renderer.domElement)
  gizmo.setSize(1.1)
  gizmo.showXYZE = false
  // The turn handle keeps only its three axis rings: each turns one rotation channel (a drag adds its
  // angle to that channel — see objectChange). Its screen-facing ring ('E') and free trackball ('XYZE')
  // have no single channel, so they're taken out (three.js has no switch for 'E' alone).
  const internal = (gizmo as unknown as { _gizmo?: { gizmo?: Record<string, THREE.Object3D>; picker?: Record<string, THREE.Object3D> } })._gizmo
  for (const set of [internal?.gizmo?.rotate, internal?.picker?.rotate]) {
    set?.children.filter((c) => c.name === 'E' || c.name === 'XYZE').forEach((c) => set.remove(c))
  }
  scene.add(gizmo.getHelper())
  // the pivot: a small marker the handle drags (the layer follows only on letting go)
  const pivotMark = new THREE.Mesh(new THREE.SphereGeometry(0.018, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffb020, depthTest: false }))
  pivotMark.renderOrder = 10
  pivotMark.visible = false
  scene.add(pivotMark)
  // The turn handle sits on a stand-in turned by the layer's X and Y but not its Z (the face spin, which
  // is applied first): its Z ring is then exactly the face spin and its Y ring exactly Y. Its X ring is
  // X exactly while Y is 0, near it otherwise — the angle always goes to that one number.
  const turnHandle = new THREE.Object3D()
  scene.add(turnHandle)
  function placeTurnHandle() {
    const l = current.layers.find((x) => x.id === selected)
    const e = selected ? layers.get(selected) : null
    if (!l || !e) return
    turnHandle.position.copy(e.rig.outer.position)
    turnHandle.rotation.set(e.rig.outer.rotation.x, e.rig.outer.rotation.y, 0, 'XYZ')
  }

  const root = new THREE.Group()
  scene.add(root)
  // each layer: its rig, the pin in it, and what the pin was built from
  const layers = new Map<string, { rig: LayerRig; obj: THREE.Object3D | null; key: string; gen: number }>()
  let current: PinScene = { ...DEFAULT_SCENE }
  let selected: string | null = null
  let tool: 'move' | 'turn' | 'pivot' = 'move'
  let dragging = false
  let dragStart: { pos: Vec3; rot: Vec3 } | null = null
  // Global: the handle sits in the middle of every layer; a drag moves / turns them all from where they
  // were when it began
  let globalOn = false
  const globalHandle = new THREE.Object3D()
  scene.add(globalHandle)
  let globalStart: { at: THREE.Vector3; q: THREE.Quaternion; layers: { l: SceneLayer; pos: Vec3; rot: Vec3 }[] } | null = null
  function placeGlobalHandle() {
    if (dragging) return
    const box = new THREE.Box3()
    for (const e of Array.from(layers.values())) if (e.obj) box.expandByObject(e.rig.outer)
    globalHandle.position.copy(box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3()))
    globalHandle.quaternion.identity()
  }
  const busy = new Set<string>()
  // the camera gliding to a view (Front / Angle / Side / Back, or framing the layers)
  let camGoal: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null
  orbit.addEventListener('start', () => { camGoal = null })

  function sync(s: PinScene, t: number, self: LayerArt) {
    current = s
    const ids = new Set(s.layers.map((l) => l.id))
    for (const [id, e] of Array.from(layers)) {
      if (ids.has(id)) continue
      root.remove(e.rig.outer)
      if (e.obj) disposeObject(e.obj)
      layers.delete(id)
      busy.delete(id)
      reportStats()
    }
    s.layers.forEach((l, i) => {
      const src = layerSource(s, l, self) // null: its part was deleted or isn't ready — shown empty
      const k = JSON.stringify(src) + (i === 0 ? '|base' : '')
      let e = layers.get(l.id)
      if (!e) {
        e = { rig: makeLayerRig(), obj: null, key: '', gen: 0 }
        e.rig.outer.userData.layerId = l.id
        layers.set(l.id, e)
        root.add(e.rig.outer)
      }
      if (e.key !== k) {
        e.key = k
        const gen = ++e.gen
        const entry = e
        if (!src) {
          if (e.obj) { e.rig.inner.remove(e.obj); disposeObject(e.obj); e.obj = null }
          reportStats()
          return
        }
        busy.add(l.id); cb.onBuilding(Array.from(busy))
        buildLayerFrom(src, i === 0, 3, maxAniso)
          .then((obj) => {
            if (gen !== entry.gen || !layers.has(l.id)) { disposeObject(obj); return }
            if (entry.obj) { entry.rig.inner.remove(entry.obj); disposeObject(entry.obj) }
            entry.obj = obj
            entry.rig.inner.add(obj)
            reportStats()
          })
          .catch((err) => console.warn(`Layer "${l.name}" didn't build:`, err))
          .finally(() => { if (gen === entry.gen) { busy.delete(l.id); cb.onBuilding(Array.from(busy)) } })
      }
    })
    if (!dragging) pose(t)
  }

  function reportStats() {
    let triangles = 0, vertices = 0
    for (const e of Array.from(layers.values())) if (e.obj) { const g = geometryStats(e.obj); triangles += g.triangles; vertices += g.vertices }
    cb.onStats({ triangles, vertices })
  }

  function pose(t: number) {
    for (const l of current.layers) {
      const e = layers.get(l.id)
      if (!e) continue
      const p = sampleLayer(l, t)
      poseLayerRig(e.rig, l, p.pos, p.rot)
    }
    placePivotMark()
    if (globalOn) placeGlobalHandle()
    else if (tool === 'turn') placeTurnHandle()
  }

  function placePivotMark() {
    const l = current.layers.find((x) => x.id === selected)
    const e = selected ? layers.get(selected) : null
    pivotMark.visible = !!(l && e && tool === 'pivot')
    if (!l || !e || dragging) return
    e.rig.outer.updateWorldMatrix(true, false)
    pivotMark.position.copy(e.rig.outer.getWorldPosition(new THREE.Vector3()))
  }

  function select(id: string | null, t: 'move' | 'turn' | 'pivot', g = false) {
    selected = id
    tool = t
    globalOn = g && t !== 'pivot'
    if (globalOn) {
      if (!current.layers.length) { gizmo.detach(); return }
      pivotMark.visible = false
      placeGlobalHandle()
      gizmo.setMode(t === 'turn' ? 'rotate' : 'translate'); gizmo.setSpace('world'); gizmo.attach(globalHandle)
      return
    }
    const e = id ? layers.get(id) : null
    if (!e) { gizmo.detach(); pivotMark.visible = false; return }
    if (t === 'pivot') { placePivotMark(); gizmo.setMode('translate'); gizmo.setSpace('world'); gizmo.attach(pivotMark) }
    else if (t === 'turn') { placeTurnHandle(); gizmo.setMode('rotate'); gizmo.setSpace('local'); gizmo.attach(turnHandle) }
    else { gizmo.setMode('translate'); gizmo.setSpace('world'); gizmo.attach(e.rig.outer) }
  }

  gizmo.addEventListener('dragging-changed', (ev) => {
    dragging = !!ev.value
    orbit.enabled = !dragging
    if (globalOn) {
      globalStart = dragging ? {
        at: globalHandle.position.clone(), q: globalHandle.quaternion.clone(),
        layers: current.layers.map((l) => { const p = sampleLayer(l, poseT); return { l, pos: [...p.pos] as Vec3, rot: [...p.rot] as Vec3 } }),
      } : null
      if (!dragging) placeGlobalHandle()
      return
    }
    const l = current.layers.find((x) => x.id === selected)
    const e = selected ? layers.get(selected) : null
    if (!l || !e) return
    if (dragging) { const p = sampleLayer(l, poseT); dragStart = { pos: [...p.pos] as Vec3, rot: [...p.rot] as Vec3 } } else { dragStart = null; if (tool === 'turn') placeTurnHandle() }
    if (!dragging && tool === 'pivot') {
      // the marker's place in the layer's own units
      e.rig.inner.updateWorldMatrix(true, false)
      const p = e.rig.inner.worldToLocal(pivotMark.position.clone())
      cb.onPivot(l.id, [p.x, p.y, p.z].map((v) => Math.round(v * 1000) / 1000) as Vec3)
    }
  })
  let poseT = 0
  gizmo.addEventListener('objectChange', () => {
    if (globalOn) { if (globalStart) moveAll(globalStart); return }
    if (tool === 'pivot' || !dragStart) return
    const l = current.layers.find((x) => x.id === selected)
    const e = selected ? layers.get(selected) : null
    if (!l || !e) return
    const o = e.rig.outer
    const s = l.scale
    let pos = dragStart.pos, rot = dragStart.rot
    if (tool === 'move') {
      pos = [o.position.x - l.pivot[0] * s, o.position.y - l.pivot[1] * s, o.position.z - l.pivot[2] * s].map((v) => Math.round(v * 1e4) / 1e4) as Vec3
    } else {
      // A ring adds the angle it was turned to its own channel. Reading the angles back out of the
      // handle's orientation instead flipped past 90° (Y 100° came back as X 180, Y 80, Z 180 — the
      // same pose, other numbers: 2026-12-30)
      const i = ['X', 'Y', 'Z'].indexOf(gizmo.axis ?? '')
      if (i < 0) return
      rot = [...dragStart.rot] as Vec3
      rot[i] = Math.round((dragStart.rot[i] + (gizmo as unknown as { rotationAngle: number }).rotationAngle * R2D) * 100) / 100
      poseLayerRig(e.rig, l, pos, rot) // shown as the channels say, not as the handle turned it
    }
    cb.onPlace(l.id, pos, rot)
  })
  /** Global drag: every layer moved by the handle's shift, or turned round the handle by its turn */
  function moveAll(g: NonNullable<typeof globalStart>) {
    const moves: Record<string, { pos: Vec3; rot: Vec3 }> = {}
    const r4 = (v: number) => Math.round(v * 1e4) / 1e4
    if (tool === 'move') {
      const d = globalHandle.position.clone().sub(g.at)
      for (const x of g.layers) moves[x.l.id] = { pos: [r4(x.pos[0] + d.x), r4(x.pos[1] + d.y), r4(x.pos[2] + d.z)], rot: x.rot }
    } else {
      const i = ['X', 'Y', 'Z'].indexOf(gizmo.axis ?? '')
      if (i < 0) return
      const angle = (gizmo as unknown as { rotationAngle: number }).rotationAngle
      const axis = new THREE.Vector3(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0)
      const dq = new THREE.Quaternion().setFromAxisAngle(axis, angle)
      for (const x of g.layers) {
        const s = x.l.scale
        // the point the layer turns round (its pivot), swung round the handle; its turn = dq · its own
        const piv = new THREE.Vector3(...x.l.pivot).multiplyScalar(s)
        const P = new THREE.Vector3(...x.pos).add(piv).sub(g.at).applyQuaternion(dq).add(g.at)
        const pos = P.sub(piv)
        const q = dq.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...x.rot.map((v) => v / R2D) as Vec3, 'XYZ')))
        moves[x.l.id] = { pos: [r4(pos.x), r4(pos.y), r4(pos.z)], rot: nearestEuler(q, x.rot, i, angle * R2D) }
      }
    }
    for (const x of g.layers) { const e = layers.get(x.l.id); if (e) poseLayerRig(e.rig, x.l, moves[x.l.id].pos, moves[x.l.id].rot) }
    cb.onPlaceAll(moves)
  }
  const syncAt = (s: PinScene, t: number, self: LayerArt) => { poseT = t; sync(s, t, self) }

  // a click (not a drag) on a layer picks it
  let down: { x: number; y: number } | null = null
  const ray = new THREE.Raycaster()
  const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY } }
  const onUp = (e: PointerEvent) => {
    if (!down || dragging || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return
    const r = renderer.domElement.getBoundingClientRect()
    // a click on the axes widget's ends: look along that axis
    const axis = axisAt(e.clientX - r.left, e.clientY - r.top)
    if (axis) { viewAlong(axis); return }
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera)
    const hit = ray.intersectObject(root, true)[0]
    let o: THREE.Object3D | null = hit?.object ?? null
    while (o && !o.userData.layerId) o = o.parent
    if (o) cb.onPick(o.userData.layerId)
  }
  renderer.domElement.addEventListener('pointerdown', onDown)
  renderer.domElement.addEventListener('pointerup', onUp)

  const ro = new ResizeObserver(() => {
    renderer.setSize(mount.clientWidth, mount.clientHeight)
    camera.aspect = mount.clientWidth / Math.max(1, mount.clientHeight)
    camera.updateProjectionMatrix()
  })
  ro.observe(mount)

  let raf = 0
  const tick = () => {
    raf = requestAnimationFrame(tick)
    if (camGoal) {
      camera.position.lerp(camGoal.pos, 0.16)
      orbit.target.lerp(camGoal.target, 0.16)
      if (camera.position.distanceTo(camGoal.pos) < 1e-3) camGoal = null
    }
    orbit.update()
    renderer.render(scene, camera)
    drawAxes()
  }

  // ── The axes widget (bottom right): X / Y / Z as the camera sees them; click an end to look along it ──
  const AX = 76, AX_PAD = 10 // its size and margin, in CSS px
  const axScene = new THREE.Scene()
  const axCam = new THREE.OrthographicCamera(-1.55, 1.55, 1.55, -1.55, 0.1, 10)
  axCam.position.set(0, 0, 4)
  const axes = new THREE.Group()
  axScene.add(axes)
  const axisEnds: { obj: THREE.Object3D; dir: THREE.Vector3 }[] = []
  const label = (text: string, colour: string, solid: boolean) => {
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const ctx = c.getContext('2d')!
    ctx.beginPath(); ctx.arc(32, 32, 26, 0, Math.PI * 2)
    if (solid) { ctx.fillStyle = colour; ctx.fill() } else { ctx.strokeStyle = colour; ctx.globalAlpha = 0.7; ctx.lineWidth = 5; ctx.stroke() }
    if (text) { ctx.globalAlpha = 1; ctx.fillStyle = '#111'; ctx.font = 'bold 34px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 32, 34) }
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    return new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, toneMapped: false }))
  }
  ;([[new THREE.Vector3(1, 0, 0), '#ef4444', 'X'], [new THREE.Vector3(0, 1, 0), '#22c55e', 'Y'], [new THREE.Vector3(0, 0, 1), '#3b82f6', 'Z']] as const).forEach(([dir, colour, name]) => {
    const line = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1, 8), new THREE.MeshBasicMaterial({ color: colour, toneMapped: false }))
    line.position.copy(dir).multiplyScalar(0.5)
    line.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
    axes.add(line)
    const tip = label(name, colour, true)
    tip.position.copy(dir).multiplyScalar(1.12); tip.scale.setScalar(0.62)
    axes.add(tip)
    axisEnds.push({ obj: tip, dir: dir.clone() })
    const neg = label('', colour, false)
    neg.position.copy(dir).multiplyScalar(-1.0); neg.scale.setScalar(0.4)
    axes.add(neg)
    axisEnds.push({ obj: neg, dir: dir.clone().negate() })
  })
  function drawAxes() {
    const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight
    axes.quaternion.copy(camera.quaternion).invert()
    renderer.autoClear = false
    renderer.clearDepth()
    renderer.setScissorTest(true)
    renderer.setScissor(w - AX - AX_PAD, AX_PAD, AX, AX)
    renderer.setViewport(w - AX - AX_PAD, AX_PAD, AX, AX)
    renderer.render(axScene, axCam)
    renderer.setScissorTest(false)
    renderer.setViewport(0, 0, w, h)
    renderer.autoClear = true
  }
  /** Which axis end is under a point of the view (CSS px from its top left), if any */
  function axisAt(x: number, y: number): THREE.Vector3 | null {
    const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight
    const left = w - AX - AX_PAD, top = h - AX - AX_PAD
    if (x < left || x > left + AX || y < top || y > top + AX) return null
    axes.updateMatrixWorld()
    let best: THREE.Vector3 | null = null, bd = 13
    for (const e of axisEnds) {
      const p = e.obj.getWorldPosition(new THREE.Vector3()).project(axCam)
      const d = Math.hypot(left + ((p.x + 1) / 2) * AX - x, top + ((1 - p.y) / 2) * AX - y)
      if (d < bd) { bd = d; best = e.dir }
    }
    return best
  }
  /** Look along an axis (from its + end toward the middle), keeping the distance */
  function viewAlong(dir: THREE.Vector3) {
    const target = orbit.target.clone()
    const dist = camera.position.distanceTo(target)
    // (straight up or down: nudged a hair so the orbit keeps its upright)
    const d = Math.abs(dir.y) > 0.99 ? new THREE.Vector3(0, dir.y, 0.001).normalize() : dir.clone()
    camGoal = { pos: target.clone().add(d.multiplyScalar(dist)), target }
  }
  tick()

  const VIEWS: Record<CameraView, THREE.Vector3> = {
    front: new THREE.Vector3(0, 0, 1), angle: new THREE.Vector3(0.5, 0.28, 1), side: new THREE.Vector3(1, 0.04, 0), back: new THREE.Vector3(0, 0, -1),
  }
  /** Glide to a view, keeping how far away it is; `frame` = fit every layer in, from the same side */
  function view(v: CameraView | 'frame') {
    const target = orbit.target.clone()
    let dist = camera.position.distanceTo(target)
    let dir = camera.position.clone().sub(target).normalize()
    if (v === 'frame') {
      const box = new THREE.Box3().setFromObject(root)
      if (!box.isEmpty()) {
        box.getCenter(target)
        const size = box.getSize(new THREE.Vector3())
        dist = (Math.max(size.x, size.y, size.z * 1.5) / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.35
      }
    } else dir = VIEWS[v].clone().normalize()
    camGoal = { pos: target.clone().add(dir.multiplyScalar(dist)), target }
  }

  function snapshot(size: number): string {
    const box = new THREE.Box3()
    root.children.forEach((c) => { if (c.visible) box.expandByObject(c) })
    if (box.isEmpty()) return ''
    const helper = gizmo.getHelper()
    const hide = [grid, helper, pivotMark, spinAxis] as THREE.Object3D[]
    const was = hide.map((o) => o.visible)
    hide.forEach((o) => { o.visible = false })
    const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3())
    const fov = 18
    const cam = new THREE.PerspectiveCamera(fov, 1, 0.01, 60)
    const half = (Math.max(sz.x, sz.y) / 2) * 1.04
    cam.position.set(c.x, c.y, c.z + sz.z / 2 + half / Math.tan(THREE.MathUtils.degToRad(fov / 2)))
    cam.lookAt(c)
    const prev = renderer.getSize(new THREE.Vector2()), ratio = renderer.getPixelRatio()
    renderer.setPixelRatio(1)
    renderer.setSize(size, size, false)
    renderer.setClearColor(0x000000, 0)
    renderer.render(scene, cam)
    const url = renderer.domElement.toDataURL('image/png') // (read straight after drawing, before the page shows the frame)
    renderer.setClearColor(BG, 1)
    renderer.setPixelRatio(ratio)
    renderer.setSize(prev.x, prev.y, false)
    hide.forEach((o, i) => { o.visible = was[i] })
    renderer.render(scene, camera)
    return url
  }

  function middle(): Vec3 | null {
    const box = new THREE.Box3()
    for (const e of Array.from(layers.values())) if (e.obj && e.rig.outer.visible) box.expandByObject(e.rig.outer)
    if (box.isEmpty()) return null
    const c = box.getCenter(new THREE.Vector3())
    return [c.x, c.y, c.z]
  }

  return {
    sync: syncAt,
    select,
    view,
    snapshot,
    middle,
    snap(on) {
      gizmo.setTranslationSnap(on ? 0.01 : null)
      gizmo.setRotationSnap(on ? THREE.MathUtils.degToRad(15) : null)
    },
    dispose() {
      cancelAnimationFrame(raf)
      ro.disconnect()
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointerup', onUp)
      gizmo.detach(); gizmo.dispose()
      orbit.dispose()
      for (const e of Array.from(layers.values())) if (e.obj) disposeObject(e.obj)
      envTex.dispose(); pmrem.dispose()
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove()
    },
  }
}


