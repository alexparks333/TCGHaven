'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage'
import { ArrowDown, ArrowUp, Camera, Check, Crown, FileBox, ImageUp, Loader2, Plus, Save, Trash2, Undo2, Upload, AlertTriangle, CheckCircle2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { staffDb, staffStorage } from '@/lib/firebase/staff'
import { useBadgeCatalog } from '@/lib/badgeCatalog'
import { useGalleryScenes, saveGalleryScenes } from '@/lib/galleryScenesLive'
import { DEFAULT_SCENE, GALLERY_SCENES, unlockLabel, type GalleryScene, type SceneUnlock } from '@/lib/galleryScenes'
import { sameValue } from '@/lib/rebase'
import { galleryLayout } from '@/components/badges/galleryLayout'
import type { GallerySpot } from '@/components/badges/PinGallery'
import type { SceneFileReport } from '@/components/badges/rooms/glb'

// Staff portal → 3D → Locations (2026-11-30): the Pin Museum's scenes — where collectors stand their
// pins. Name, describe, order, publish (Live / Draft), set how each unlocks and its price, upload a
// scene made in Blender (.glb — checked before it uploads), and take its picker picture from the live
// preview. Saved to gallery_scenes/main; collectors' apps pick changes up at once. docs/pin-museum-scenes.md.

const PinGallery = dynamic(() => import('@/components/badges/PinGallery'), { ssr: false })

// The phone budget (docs/pin-museum-scenes.md) — past these the check warns
const BUDGET = { triangles: 150_000, texture: 2048, lights: 4, mb: 40 }

export function LocationsAdmin() {
  const { scenes, loaded } = useGalleryScenes(staffDb)
  const [selectedId, setSelectedId] = useState<string>(DEFAULT_SCENE)
  const [draft, setDraft] = useState<GalleryScene | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const selected = scenes.find((s) => s.id === selectedId) ?? scenes[0]
  // The editor works on a copy; a different scene (or a save landing) starts it again
  useEffect(() => { setDraft(selected ? structuredClone(selected) : null) }, [selected])
  const dirty = !!draft && !!selected && !sameValue(draft, selected)

  async function save(next: GalleryScene[], what: string) {
    setBusy(what); setError(null)
    try { await saveGalleryScenes(staffDb, scenes, next) } catch (e) { setError(`Couldn’t save: ${(e as Error).message}`) }
    setBusy(null)
  }
  const saveDraft = () => draft && save(scenes.map((s) => (s.id === draft.id ? draft : s)), 'save')
  function move(id: string, by: number) {
    const i = scenes.findIndex((s) => s.id === id), j = i + by
    if (i < 0 || j < 0 || j >= scenes.length) return
    const next = [...scenes];[next[i], next[j]] = [next[j], next[i]]
    void save(next, 'order')
  }
  async function addScene(name: string) {
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'scene'
    let id = base
    for (let n = 2; scenes.some((s) => s.id === id); n++) id = `${base}-${n}`
    const scene: GalleryScene = {
      id, name: name.trim().slice(0, 60), blurb: '', status: 'draft',
      swatch: 'radial-gradient(circle at 50% 30%, #4a4a4a 0%, #1a1a1a 60%, #0a0a0a 100%)',
      source: { kind: 'glb', url: '' }, unlock: [{ kind: 'premium' }],
    }
    await save([...scenes, scene], 'add')
    setSelectedId(id)
    setAdding(false)
  }
  async function removeScene(id: string) {
    await save(scenes.filter((s) => s.id !== id), 'delete')
    setSelectedId(DEFAULT_SCENE)
  }

  return (
    <div className="max-w-7xl">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink">Locations</h1>
          <p className="text-slate-400 text-sm mt-0.5">The Pin Museum’s scenes — where collectors stand their pins. Changes reach everyone’s app as soon as you save.</p>
        </div>
        <button onClick={() => setAdding((v) => !v)} className="btn-primary"><Plus size={16} />New scene</button>
      </div>

      {adding && <NewScene busy={busy === 'add'} onAdd={addScene} onCancel={() => setAdding(false)} />}
      {error && <p className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
        {/* The scenes, in the order the picker shows them */}
        <div className="space-y-2">
          {scenes.map((s, i) => (
            <div key={s.id} className={cn('flex items-center gap-3 rounded-xl border p-2 pr-1 transition-colors',
              s.id === selected?.id ? 'border-[#8a6a3c] bg-white/60' : 'border-slate-800 bg-slate-900/40 hover:bg-white/40')}>
              <button type="button" onClick={() => setSelectedId(s.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                <div className="relative h-12 w-[76px] shrink-0 overflow-hidden rounded-lg" style={{ background: s.swatch }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {s.preview && <img src={s.preview} alt="" className="absolute inset-0 h-full w-full object-cover" />}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-ink">{s.name}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[0.6875rem] text-slate-500">
                    <StatusChip scene={s} />
                    <span className="truncate">{unlockLabel(s)}</span>
                  </div>
                </div>
              </button>
              <div className="flex flex-col">
                <button type="button" aria-label="Move up" disabled={i === 0 || !!busy} onClick={() => move(s.id, -1)} className="rounded p-1 text-slate-500 hover:bg-slate-800 disabled:opacity-30"><ArrowUp size={14} /></button>
                <button type="button" aria-label="Move down" disabled={i === scenes.length - 1 || !!busy} onClick={() => move(s.id, 1)} className="rounded p-1 text-slate-500 hover:bg-slate-800 disabled:opacity-30"><ArrowDown size={14} /></button>
              </div>
            </div>
          ))}
          {!loaded && <div className="flex items-center gap-2 px-2 text-xs text-slate-500"><Loader2 size={12} className="animate-spin" />Loading saved scenes…</div>}
        </div>

        {draft && (
          <SceneEditor
            key={draft.id}
            draft={draft}
            setDraft={setDraft}
            dirty={dirty}
            busy={busy}
            onSave={saveDraft}
            onDiscard={() => selected && setDraft(structuredClone(selected))}
            onDelete={() => removeScene(draft.id)}
          />
        )}
      </div>
    </div>
  )
}

function StatusChip({ scene }: { scene: GalleryScene }) {
  const draft = scene.status === 'draft'
  return (
    <span className={cn('rounded px-1.5 py-px text-[0.625rem] font-bold uppercase tracking-wide',
      draft ? 'bg-slate-800 text-slate-400' : 'bg-emerald-100 text-emerald-700')}>{draft ? 'Draft' : 'Live'}</span>
  )
}

function NewScene({ busy, onAdd, onCancel }: { busy: boolean; onAdd: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) onAdd(name) }} className="card-glass mb-6 flex flex-wrap items-end gap-3 p-4">
      <label className="min-w-[240px] flex-1">
        <span className="text-xs font-semibold text-slate-500">Name</span>
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. The Sunken Library"
          className="mt-1 w-full rounded-xl border border-slate-700 bg-white px-3 py-2 text-sm text-ink" />
      </label>
      <button type="submit" disabled={busy || !name.trim()} className="btn-primary">{busy ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}Add as a draft</button>
      <button type="button" onClick={onCancel} className="btn-secondary">Cancel</button>
      <p className="basis-full text-xs text-slate-500">It starts as a Draft (only the Owner can pick it) with Premium to unlock. Upload its Blender scene file next.</p>
    </form>
  )
}

function SceneEditor({ draft, setDraft, dirty, busy, onSave, onDiscard, onDelete }: {
  draft: GalleryScene
  setDraft: (s: GalleryScene) => void
  dirty: boolean
  busy: string | null
  onSave: () => void
  onDiscard: () => void
  onDelete: () => void
}) {
  const isDefault = draft.id === DEFAULT_SCENE
  const builtIn = GALLERY_SCENES.some((s) => s.id === draft.id)
  const set = (patch: Partial<GalleryScene>) => setDraft({ ...draft, ...patch })
  const snapshotRef = useRef<(() => Promise<Blob | null>) | null>(null)
  const [picBusy, setPicBusy] = useState(false)
  const [picError, setPicError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  async function uploadPreview(blob: Blob, ext: string) {
    const r = ref(staffStorage, `scenes/${draft.id}/preview-${Date.now()}.${ext}`)
    await uploadBytes(r, blob, { contentType: blob.type || `image/${ext}`, cacheControl: 'public, max-age=31536000, immutable' })
    set({ preview: await getDownloadURL(r) })
  }
  async function capture() {
    setPicBusy(true); setPicError(null)
    try {
      const blob = await snapshotRef.current?.()
      if (!blob) throw new Error('The preview isn’t ready yet')
      await uploadPreview(blob, 'webp')
    } catch (e) { setPicError((e as Error).message) }
    setPicBusy(false)
  }
  async function pickPicture(file: File | undefined) {
    if (!file) return
    setPicBusy(true); setPicError(null)
    try { await uploadPreview(file, file.name.split('.').pop()?.toLowerCase() || 'webp') } catch (e) { setPicError((e as Error).message) }
    setPicBusy(false)
  }

  return (
    <div className="min-w-0 space-y-5">
      <ScenePreview scene={draft} snapshotRef={snapshotRef} />

      <div className="card-glass space-y-5 p-5">
        {/* Name, words, publish */}
        <div className="grid gap-4 md:grid-cols-[1fr_auto]">
          <label className="block">
            <span className="text-xs font-semibold text-slate-500">Name</span>
            <input value={draft.name} onChange={(e) => set({ name: e.target.value.slice(0, 60) })}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-white px-3 py-2 text-sm text-ink" />
          </label>
          <div>
            <span className="text-xs font-semibold text-slate-500">Shown to collectors</span>
            <div className="mt-1 flex rounded-xl border border-slate-700 bg-white p-0.5 text-sm">
              {(['live', 'draft'] as const).map((st) => (
                <button key={st} type="button" disabled={isDefault && st === 'draft'} onClick={() => set({ status: st })}
                  className={cn('rounded-lg px-3 py-1.5 font-medium capitalize disabled:opacity-40', (draft.status ?? 'live') === st ? 'bg-[#2b2014] text-white' : 'text-slate-500')}>
                  {st === 'live' ? 'Live' : 'Draft'}
                </button>
              ))}
            </div>
          </div>
        </div>
        <label className="block">
          <span className="text-xs font-semibold text-slate-500">Description (under its picture in the picker)</span>
          <textarea value={draft.blurb} onChange={(e) => set({ blurb: e.target.value.slice(0, 200) })} rows={2}
            className="mt-1 w-full rounded-xl border border-slate-700 bg-white px-3 py-2 text-sm text-ink" />
        </label>

        {/* How it unlocks, and its price */}
        <UnlockEditor scene={draft} locked={isDefault} onChange={(unlock) => set({ unlock })} />

        {/* The scene itself */}
        <div>
          <div className="text-xs font-semibold text-slate-500">The scene</div>
          {draft.source.kind === 'code'
            ? <p className="mt-1 text-sm text-slate-400">Built in code — <code className="text-xs">components/badges/rooms/{draft.source.room}.ts</code>. Its look changes with a code update.</p>
            : <SceneFile scene={draft} onUploaded={(url) => set({ source: { kind: 'glb', url } })} />}
        </div>

        {/* The picker's picture */}
        <div>
          <div className="text-xs font-semibold text-slate-500">Picture in the picker</div>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <div className="relative h-20 w-32 overflow-hidden rounded-lg ring-1 ring-slate-700" style={{ background: draft.swatch }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {draft.preview && <img src={draft.preview} alt="" className="absolute inset-0 h-full w-full object-cover" />}
            </div>
            <button type="button" onClick={capture} disabled={picBusy} className="btn-secondary">
              {picBusy ? <Loader2 size={15} className="animate-spin" /> : <Camera size={15} />}Take it from the preview
            </button>
            <label className="btn-secondary cursor-pointer">
              <ImageUp size={15} />Upload a picture
              <input type="file" accept="image/webp,image/png,image/jpeg" className="hidden" onChange={(e) => pickPicture(e.target.files?.[0])} />
            </label>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">Frame the preview the way you like it (hover or click a pin), then take the picture. 16:10 works best.</p>
          {picError && <p className="mt-1 text-xs text-red-600">{picError}</p>}
        </div>

        {/* Save */}
        <div className="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-4">
          <button type="button" onClick={onSave} disabled={!dirty || !!busy} className="btn-primary disabled:opacity-45 disabled:cursor-not-allowed">
            {busy === 'save' ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}Save
          </button>
          <button type="button" onClick={onDiscard} disabled={!dirty || !!busy} className="btn-secondary disabled:opacity-45 disabled:cursor-not-allowed"><Undo2 size={15} />Discard changes</button>
          {dirty ? <span className="text-xs text-amber-700">Unsaved changes</span> : <span className="flex items-center gap-1 text-xs text-slate-500"><Check size={13} />Saved</span>}
          {!builtIn && (
            <div className="ml-auto flex items-center gap-2">
              {confirmDelete ? (
                <>
                  <span className="text-xs text-red-700">Remove “{draft.name}” from the list? Collectors using it go back to the Haven Gallery. Its files stay in Storage.</span>
                  <button type="button" onClick={onDelete} disabled={!!busy} className="rounded-xl bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-500">Remove</button>
                  <button type="button" onClick={() => setConfirmDelete(false)} className="btn-secondary">Keep</button>
                </>
              ) : (
                <button type="button" onClick={() => setConfirmDelete(true)} className="flex items-center gap-1.5 text-xs font-semibold text-red-600 hover:text-red-500"><Trash2 size={14} />Remove scene</button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ── How a scene unlocks (any one is enough) ─────────────────────────────────────────────────────────
function UnlockEditor({ scene, locked, onChange }: { scene: GalleryScene; locked: boolean; onChange: (u: SceneUnlock[]) => void }) {
  const has = (k: SceneUnlock['kind']) => scene.unlock.find((u) => u.kind === k)
  const tenure = has('tenure') as Extract<SceneUnlock, { kind: 'tenure' }> | undefined
  const buy = has('purchase') as Extract<SceneUnlock, { kind: 'purchase' }> | undefined
  const toggle = (k: SceneUnlock['kind'], on: boolean, make: () => SceneUnlock) =>
    onChange(on ? [...scene.unlock.filter((u) => u.kind !== k), make()] : scene.unlock.filter((u) => u.kind !== k))
  const replace = (u: SceneUnlock) => onChange(scene.unlock.map((x) => (x.kind === u.kind ? u : x)))
  if (locked) return <p className="text-sm text-slate-400"><span className="text-xs font-semibold text-slate-500">Unlocks:</span> the default scene — always included with the Pin Museum.</p>
  return (
    <div>
      <div className="text-xs font-semibold text-slate-500">Unlocks with <span className="font-normal">(any one of these; none ticked = included with the museum)</span></div>
      <div className="mt-2 grid gap-2 md:grid-cols-3">
        <Option on={!!has('premium')} onToggle={(on) => toggle('premium', on, () => ({ kind: 'premium' }))} icon={<Crown size={14} />} title="Haven Premium" hint="Any active Premium" />
        <Option on={!!tenure} onToggle={(on) => toggle('tenure', on, () => ({ kind: 'tenure', months: 3 }))} icon={<Crown size={14} />} title="Time with Premium"
          hint={tenure ? undefined : 'After months of Premium'}>
          {tenure && (
            <span className="flex items-center gap-1.5 text-xs text-slate-500">After
              <input type="number" min={1} max={60} value={tenure.months} onChange={(e) => replace({ kind: 'tenure', months: Math.max(1, Math.min(60, Number(e.target.value) || 1)) })}
                className="w-14 rounded-lg border border-slate-700 bg-white px-2 py-1 text-sm text-ink" /> months
            </span>
          )}
        </Option>
        <Option on={!!buy} onToggle={(on) => toggle('purchase', on, () => ({ kind: 'purchase', usd: 2.99, productId: `scene_${scene.id.replace(/-/g, '_')}` }))} icon={<span className="text-xs font-bold">$</span>} title="Buy on its own"
          hint={buy ? undefined : 'A one-off price'}>
          {buy && (
            <span className="flex items-center gap-1.5 text-xs text-slate-500">$
              <input type="number" min={0.99} max={99.99} step={0.5} value={buy.usd} onChange={(e) => replace({ ...buy, usd: Math.max(0.99, Math.min(99.99, Math.round((Number(e.target.value) || 0.99) * 100) / 100)) })}
                className="w-20 rounded-lg border border-slate-700 bg-white px-2 py-1 text-sm text-ink" />
            </span>
          )}
        </Option>
      </div>
      {buy && <p className="mt-1.5 text-xs text-slate-500">Buying isn’t switched on yet — collectors see the price and “Coming soon”. Store product id: <code>{buy.productId}</code> (the one to create in App Store Connect / Google Play / Stripe).</p>}
      {tenure && <p className="mt-1.5 text-xs text-slate-500">Time with Premium needs the server to record when each collector’s Premium began — until then only the Owner can use it.</p>}
    </div>
  )
}

function Option({ on, onToggle, icon, title, hint, children }: { on: boolean; onToggle: (on: boolean) => void; icon: React.ReactNode; title: string; hint?: string; children?: React.ReactNode }) {
  return (
    <div className={cn('rounded-xl border p-3 transition-colors', on ? 'border-[#8a6a3c] bg-white/70' : 'border-slate-800 bg-slate-900/40')}>
      <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
        <input type="checkbox" checked={on} onChange={(e) => onToggle(e.target.checked)} className="accent-[#6b4a2a]" />
        <span className="text-[#8a6a3c]">{icon}</span>{title}
      </label>
      {hint && <div className="mt-1 pl-6 text-xs text-slate-500">{hint}</div>}
      {children && <div className="mt-2 pl-6">{children}</div>}
    </div>
  )
}

// ── The scene file: checked in the browser, then uploaded ───────────────────────────────────────────
function SceneFile({ scene, onUploaded }: { scene: GalleryScene; onUploaded: (url: string) => void }) {
  const [state, setState] = useState<{ name: string; mb: number; report?: SceneFileReport; error?: string; uploading?: boolean; data?: ArrayBuffer } | null>(null)
  const url = scene.source.kind === 'glb' ? scene.source.url : ''

  async function pick(file: File | undefined) {
    if (!file) return
    const mb = file.size / 1024 / 1024
    setState({ name: file.name, mb })
    try {
      const data = await file.arrayBuffer()
      const { inspectSceneFile } = await import('@/components/badges/rooms/glb')
      setState({ name: file.name, mb, report: await inspectSceneFile(data.slice(0)), data })
    } catch (e) {
      setState({ name: file.name, mb, error: `This doesn’t read as a .glb scene: ${(e as Error).message}` })
    }
  }
  async function upload() {
    if (!state?.data) return
    setState({ ...state, uploading: true, error: undefined })
    try {
      const r = ref(staffStorage, `scenes/${scene.id}/scene-${Date.now()}.glb`)
      await uploadBytes(r, new Blob([state.data], { type: 'model/gltf-binary' }), { contentType: 'model/gltf-binary', cacheControl: 'public, max-age=31536000, immutable' })
      onUploaded(await getDownloadURL(r))
      setState(null)
    } catch (e) {
      setState({ ...state, uploading: false, error: `Upload failed: ${(e as Error).message}` })
    }
  }

  const checks = state?.report ? fileChecks(state.report, state.mb) : []
  const blocking = checks.some((c) => c.level === 'bad')
  return (
    <div className="mt-2 space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className={cn('inline-flex items-center gap-1.5 text-sm', url ? 'text-ink' : 'text-slate-500')}>
          <FileBox size={15} />{url ? 'Scene file uploaded' : 'No scene file yet — the preview shows the Haven Gallery'}
        </span>
        <label className="btn-secondary cursor-pointer">
          <Upload size={15} />{url ? 'Replace .glb' : 'Choose .glb'}
          <input type="file" accept=".glb,model/gltf-binary" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
        </label>
      </div>
      {state && (
        <div className="rounded-xl border border-slate-800 bg-white/50 p-3">
          <div className="text-sm font-semibold text-ink">{state.name} <span className="font-normal text-slate-500">· {state.mb.toFixed(1)} MB</span></div>
          {!state.report && !state.error && <div className="mt-2 flex items-center gap-2 text-xs text-slate-500"><Loader2 size={12} className="animate-spin" />Reading the file…</div>}
          {state.error && <p className="mt-2 text-xs text-red-600">{state.error}</p>}
          {checks.length > 0 && (
            <ul className="mt-2 space-y-1">
              {checks.map((c) => (
                <li key={c.text} className={cn('flex items-start gap-2 text-xs', c.level === 'ok' ? 'text-emerald-700' : c.level === 'warn' ? 'text-amber-700' : 'text-red-600')}>
                  {c.level === 'ok' ? <CheckCircle2 size={14} className="mt-px shrink-0" /> : <AlertTriangle size={14} className="mt-px shrink-0" />}{c.text}
                </li>
              ))}
            </ul>
          )}
          {state.report && (
            <div className="mt-3 flex items-center gap-3">
              <button type="button" onClick={upload} disabled={blocking || state.uploading} className="btn-primary">
                {state.uploading ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}Upload and preview
              </button>
              <span className="text-xs text-slate-500">{blocking ? 'Fix the red items in Blender first.' : 'Then Save to publish it.'}</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function fileChecks(r: SceneFileReport, mb: number): Array<{ level: 'ok' | 'warn' | 'bad'; text: string }> {
  const out: Array<{ level: 'ok' | 'warn' | 'bad'; text: string }> = []
  const want = [1, 2, 3, 4, 5, 6]
  const missing = want.filter((n) => !r.pins.includes(n))
  out.push(missing.length === 0 ? { level: 'ok', text: 'All six pin spots (PIN_1 … PIN_6)' }
    : missing.length === 6 ? { level: 'bad', text: 'No pin spots — add empties named PIN_1 … PIN_6' }
      : { level: 'warn', text: `Missing ${missing.map((n) => `PIN_${n}`).join(', ')} — those pins fall back to the gallery's rows` })
  out.push({ level: r.triangles > BUDGET.triangles * 2 ? 'bad' : r.triangles > BUDGET.triangles ? 'warn' : 'ok', text: `${r.triangles.toLocaleString()} triangles (aim under ${BUDGET.triangles.toLocaleString()})` })
  out.push({ level: r.biggestTexture > BUDGET.texture * 2 ? 'bad' : r.biggestTexture > BUDGET.texture ? 'warn' : 'ok', text: r.textures ? `${r.textures} textures, the largest ${r.biggestTexture} px (aim ≤ ${BUDGET.texture})` : 'No textures' })
  out.push({ level: r.lights > BUDGET.lights ? 'warn' : 'ok', text: `${r.lights} lights (aim ≤ ${BUDGET.lights} — bake the rest)` })
  out.push({ level: 'ok', text: r.animations.length ? `${r.animations.length} animation${r.animations.length === 1 ? '' : 's'} — they loop: ${r.animations.slice(0, 4).join(', ')}${r.animations.length > 4 ? '…' : ''}` : 'No animations (a still scene)' })
  out.push({ level: mb > BUDGET.mb ? 'bad' : mb > BUDGET.mb / 2 ? 'warn' : 'ok', text: `${mb.toFixed(1)} MB (aim under ${BUDGET.mb / 2} — compress with gltfpack -cc)` })
  const keys = Object.keys(r.settings).filter((k) => !k.startsWith('_'))
  out.push({ level: 'ok', text: keys.length ? `Look settings: ${keys.join(', ')}` : 'No look settings — the gallery defaults' })
  return out
}

// ── The live preview: the real Pin Museum, with six pins from the badge catalog ─────────────────────
function ScenePreview({ scene, snapshotRef }: { scene: GalleryScene; snapshotRef: React.MutableRefObject<(() => Promise<Blob | null>) | null> }) {
  const { catalog } = useBadgeCatalog()
  const padRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = padRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const spots: GallerySpot[] = useMemo(() => catalog.badges.filter((b) => b.imageUrl || b.model).slice(0, 6).map((def, i) => ({
    kind: 'pin', key: `${i}-${def.id}`, def, tier: 3, earnedAt: Date.now(), label: `${def.name} — take a closer look`, onInspect: () => {},
  })), [catalog.badges])
  const layout = galleryLayout(spots.length || 6, width)
  // a scene with no file yet previews as the default room
  const shown = scene.source.kind === 'glb' && !scene.source.url ? { ...scene, source: GALLERY_SCENES[0].source } : scene
  return (
    <div ref={padRef} className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0b120f]">
      {width > 0 && spots.length > 0 && (
        <PinGallery spots={spots} scene={shown} ownerTitle="Preview" layout={layout} onFail={() => {}} snapshotRef={snapshotRef} />
      )}
      <div className="border-t border-[#c99a3c]/20 px-4 py-2 text-[0.75rem] text-[#e9d6a6]/70">Live preview with six pins from the badge catalog — click a pin for its close-up.</div>
    </div>
  )
}
