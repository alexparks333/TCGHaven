'use client'

import { useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage'
import {
  Plus, Pencil, Trash2, Box, Loader2, Search, X, Upload, Check, Cuboid, BookOpen, AlertTriangle, ImageIcon, Sparkles, CheckCircle2, RotateCcw, Info,
} from 'lucide-react'
import { LogoLoader } from '@/components/LogoLoader'
import { adminFetch } from '@/lib/firebase/authFetch'
import { cn } from '@/lib/utils'
import { badgeAsset } from '@/lib/badgeAssets'
import { staffDb, staffStorage } from '@/lib/firebase/staff'
import { useBadgeCatalog, saveBadgeCatalog } from '@/lib/badgeCatalog'
import { sameValue, mergeEdit } from '@/lib/rebase'
import { DEFAULT_TIERS, TIER_NAMES, looksOn, tierNeed, tierPercents, PIN_BACKS, pinBackOf, pagePin, pinDrawSize, HAVEN_MAX_SCALE, type PinBackId, badgeSlug, badgesInSet, badgeCollections, bookCollection, HAVEN_COLLECTION, chaptersOf, type BadgeCatalog, type BadgeDef, type BadgeSet, type BadgeSlot, type SlotCard, type ReliefInfo } from '@/lib/badges'
import { GAME_LABELS, type Game } from '@/lib/types'
import { BadgePin, BUILT_IN_PIN_ART } from '@/components/badges/BadgePin'
import { BookCover } from '@/components/badges/BadgeLibrary'
import { connectRelief, reliefSettings, legacyReliefInfo, releaseAt, releaseOf, reliefOutdated, HAVENRELIEF_VERSION, RELIEF_PARTS, type ReliefPart } from '@/lib/reliefStudio'
import ChaptersBoard from './ChaptersBoard'
import { freshReliefSettings, makeReliefMaps, ReliefMapsError } from './reliefMaps'
import { SELF, isLayered, pinFields, sceneDraft, selfToPart, type ScenePart } from '@/lib/pinScene'
import CardexCardPicker from './CardexCardPicker'

const PinInspector = dynamic(() => import('@/components/badges/PinInspector'), { ssr: false })
const PinSceneEditor = dynamic(() => import('./PinSceneEditor'), { ssr: false })

// Staff portal → Badges: the pin books (badge sets) and Haven Badges every collector sees. Saved to
// Firestore badge_catalog/main (one doc — lib/badgeCatalog.ts); changes go live for everyone
// immediately. Files (pin art, 3D models, normal maps) upload to Storage under badges/{id}/.

const GAMES: Game[] = ['riftbound', 'pokemon', 'lorcana', 'onepiece', 'mtg', 'yugioh', 'swu', 'gundam', 'fab', 'digimon', 'palworld', 'cyberpunk', 'mlp']

export function BadgesAdmin() {
  const { catalog, loaded } = useBadgeCatalog()
  const [setId, setSetId] = useState<string | null>(null)
  const [editBadge, setEditBadge] = useState<BadgeDef | null>(null)
  const [editSet, setEditSet] = useState<BadgeSet | null>(null)
  const [preview, setPreview] = useState<BadgeDef | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const selected = catalog.sets.find((s) => s.id === setId) ?? catalog.sets[0]
  // `next` is always computed from this render's `catalog` — that's the base the edit is replayed
  // from onto the latest saved catalog (lib/badgeCatalog.ts), so other staff's saves survive.
  async function persist(next: BadgeCatalog) {
    setBusy(true); setError('')
    try { await saveBadgeCatalog(staffDb, catalog, next) } catch (e) {
      console.error(e); setError('Couldn’t save — check you’re signed in as staff and try again.')
      throw e
    } finally { setBusy(false) }
  }

  async function deleteBadge(b: BadgeDef) {
    if (!confirm(`Delete the "${b.name}" badge? Collectors who earned it keep the record, but it won't show anywhere.`)) return
    await persist({ ...catalog, badges: catalog.badges.filter((x) => x.id !== b.id) })
  }

  async function deleteSet(s: BadgeSet) {
    if (badgesInSet(catalog, s.id).length) { setError('Move or delete this book’s badges first.'); return }
    if (!confirm(`Delete the "${s.name}" book?`)) return
    await persist({ ...catalog, sets: catalog.sets.filter((x) => x.id !== s.id) })
    setSetId(null)
  }

  function newBadge(chapter: string): BadgeDef {
    return {
      id: '', set: selected?.id ?? catalog.sets[0]?.id ?? '', page: chapter,
      name: '', description: '', game: selected?.game ?? 'riftbound', slotNoun: 'cards', slots: [], art: 'crest',
    }
  }

  if (!loaded) return <LogoLoader label="Loading badges…" />

  return (
    <div>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-ink">Badges</h1>
          <p className="text-slate-400 text-sm mt-0.5">
            The pin books and Haven Badges collectors earn. Changes go live for everyone as soon as you save.
          </p>
        </div>
      </div>

      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-red-600/40 bg-red-100/20 px-3 py-2 text-sm text-red-600">
          <AlertTriangle size={15} />{error}
        </div>
      )}

      {/* Books */}
      <div className="flex items-center gap-2 flex-wrap mb-5">
        {catalog.sets.map((s) => (
          <button
            key={s.id}
            onClick={() => setSetId(s.id)}
            className={cn(
              'flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-xl border text-sm font-semibold transition-colors',
              selected?.id === s.id ? 'bg-slate-800 border-slate-600 text-ink' : 'border-slate-800 text-slate-400 hover:text-ink',
            )}
          >
            <span className="w-4 h-5 rounded-sm" style={{ background: `linear-gradient(150deg, ${s.cover.from}, ${s.cover.to})` }} />
            {s.name}
            <span className="text-[0.6875rem] text-slate-500">{badgesInSet(catalog, s.id).length}</span>
          </button>
        ))}
        <button onClick={() => setEditSet({ id: '', name: '', subtitle: 'Haven Badges', monogram: '', game: 'riftbound', cover: { from: '#5a4632', to: '#1c140c', accent: '#e8b35a' } })}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-slate-700 text-sm font-semibold text-slate-400 hover:text-ink hover:border-slate-600">
          <Plus size={14} />New book
        </button>
      </div>

      {selected && (
        <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)] items-start">
          {/* The book */}
          <div className="flex flex-col items-center gap-3">
            <div className="relative w-[200px] aspect-[0.71]"><BookCover set={selected} badges={null} /></div>
            <div className="flex gap-2">
              <button onClick={() => setEditSet(selected)} className="btn-secondary !px-3 !py-1.5 !text-xs"><Pencil size={13} />Edit book</button>
              <button onClick={() => deleteSet(selected)} className="btn-secondary !px-3 !py-1.5 !text-xs hover:!text-red-600"><Trash2 size={13} />Delete</button>
            </div>
            <div className="text-[0.6875rem] text-slate-500 text-center">{bookCollection(selected)} · {GAME_LABELS[selected.game]} · id <code>{selected.id}</code></div>
          </div>

          {/* Its chapters, each with its pages of pins */}
          <div>
            <div className="flex items-center mb-3">
              <h2 className="text-lg font-bold text-ink">{selected.name} · chapters</h2>
              <span className="ml-3 text-xs text-slate-500 hidden md:inline">Drag pins to reorder or move them between chapters · click a chapter&rsquo;s name to rename it</span>
            </div>
            <ChaptersBoard
              catalog={catalog}
              set={selected}
              persist={persist}
              onEdit={setEditBadge}
              onNew={(chapter) => setEditBadge(newBadge(chapter))}
              onPreview={setPreview}
              onDelete={deleteBadge}
            />
          </div>
        </div>
      )}

      {busy && <div className="fixed bottom-4 right-4 flex items-center gap-2 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-ink shadow-lg"><Loader2 size={14} className="animate-spin" />Saving…</div>}

      {editBadge && (
        <BadgeEditor
          catalog={catalog}
          initial={editBadge}
          onPreview={setPreview}
          onClose={() => setEditBadge(null)}
          onSaveRelief={async (id, fields) => {
            if (!catalog.badges.some((x) => x.id === id)) return
            await persist({ ...catalog, badges: catalog.badges.map((x) => (x.id === id ? { ...x, ...fields } : x)) })
          }}
          onSaveParts={async (id, parts) => {
            if (!catalog.badges.some((x) => x.id === id)) throw new Error('save the badge first')
            await persist({ ...catalog, badges: catalog.badges.map((x) => (x.id === id ? { ...x, scene: { ...sceneDraft(x.scene), parts } } : x)) })
          }}
          onSave={async (edited, originalId, opened) => {
            const live = originalId ? catalog.badges.find((x) => x.id === originalId) : undefined
            // Someone else may have saved this badge while it was open: keep their changes, apply
            // only the fields changed here — and ask before overwriting a field both changed.
            let b = edited
            if (live && !sameValue(live, opened)) {
              const { merged, clashes } = mergeEdit(opened, edited, live)
              if (clashes.length && !confirm(`Someone else saved changes to this badge while you had it open (${clashes.join(', ')}).\n\nOK = save yours over theirs for those. Cancel = keep editing (their version is in the list behind this window).`)) return false
              b = merged
            }
            const exists = !!live
            const badges = exists ? catalog.badges.map((x) => (x.id === originalId ? b : x)) : [...catalog.badges, b]
            // a chapter typed in the editor joins the book's chapter list (at the end)
            const sets = catalog.sets.map((s) => (s.id === b.set && !chaptersOf(catalog, s.id).includes(b.page) ? { ...s, chapters: [...chaptersOf(catalog, s.id), b.page] } : s))
            await persist({ ...catalog, sets, badges })
            setSetId(b.set)
            setEditBadge(null)
            return b
          }}
        />
      )}
      {editSet && (
        <SetEditor
          catalog={catalog}
          initial={editSet}
          onClose={() => setEditSet(null)}
          onSave={async (edited, originalId) => {
            const live = originalId ? catalog.sets.find((x) => x.id === originalId) : undefined
            let s = edited
            if (live && editSet && !sameValue(live, editSet)) {
              const { merged, clashes } = mergeEdit(editSet, edited, live)
              if (clashes.length && !confirm(`Someone else saved changes to this book while you had it open (${clashes.join(', ')}).\n\nOK = save yours over theirs for those. Cancel = keep editing.`)) return
              s = merged
            }
            const exists = !!live
            const sets = exists ? catalog.sets.map((x) => (x.id === originalId ? s : x)) : [...catalog.sets, s]
            await persist({ ...catalog, sets })
            setSetId(s.id)
            setEditSet(null)
          }}
        />
      )}
      {preview && <PinInspector def={preview} onClose={() => setPreview(null)} />}
    </div>
  )
}

// ── Modal shell ─────────────────────────────────────────────────────────────────────────────

// `side`: shown beside the modal on its right on a wide screen (the modal itself stays centred)
// `wide`: half as wide again (the badge editor, 2026-12-29 — room for the relief's parts)
function Modal({ title, onClose, children, footer, side, wide }: { title: string; onClose: () => void; children: React.ReactNode; footer: React.ReactNode; side?: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className={cn('relative w-full', wide ? 'max-w-[72rem]' : 'max-w-3xl')}>
        <div className="max-h-[92dvh] card-glass bg-slate-900 rounded-2xl flex flex-col overflow-hidden">
          <div className="flex items-center px-5 py-4 border-b border-slate-800">
            <h2 className="text-lg font-bold text-ink">{title}</h2>
            <button onClick={onClose} aria-label="Close" className="ml-auto w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-ink hover:bg-slate-800"><X size={18} /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-5">{children}</div>
          <div className="px-5 py-3 border-t border-slate-800 flex items-center gap-2 justify-end">{footer}</div>
        </div>
        {/* only where the space right of the centred modal is wide enough (≥ ~300px) */}
        {side && (
          <div className={cn('hidden absolute left-full top-1/2 -translate-y-1/2 ml-5', wide ? 'min-[1800px]:block' : 'min-[1400px]:block')} style={{ width: `min(440px, calc((100vw - ${wide ? 72 : 48}rem) / 2 - 2.5rem))` }}>
            {side}
          </div>
        )}
      </div>
    </div>
  )
}

// The pin's 3D maps in the badge editor: whether there are any, which HavenRelief version made them
// and when, each part's model and time — and making them again, all of them or only the parts ticked
// (the rest reused from the HavenRelief server's store of model answers: free on the computer that
// made them, bought again on another).
export function ReliefGeneration({ badge, job, redo, setRedo, onGenerate }: {
  badge: BadgeDef; job: { state: string; msg?: string } | null; redo: ReliefPart[]; setRedo: (r: ReliefPart[]) => void; onGenerate: (redo: ReliefPart[]) => void
}) {
  // a kit from before versions were recorded: dated by when it was saved (estimated)
  const info = badge.reliefInfo ?? (badge.reliefKit ? legacyReliefInfo(badge.reliefKit) : undefined), running = job?.state === 'running'
  const when = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—')
  const old = info && reliefOutdated(info.version)
  const cost = RELIEF_PARTS.filter((p) => redo.includes(p.id)).reduce((a, p) => a + p.cost, 0)
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-slate-800 p-3">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-slate-600">3D maps</span>
        {running ? <span className="ml-auto inline-flex items-center gap-1 text-[0.6875rem] text-slate-500"><Loader2 size={12} className="animate-spin" />{job?.msg ?? 'Generating…'}</span>
          : badge.reliefKit ? <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[0.6875rem] font-semibold text-emerald-600"><CheckCircle2 size={12} />Generated</span>
          : <span className="ml-auto text-[0.6875rem] text-slate-500">Not generated yet</span>}
      </div>
      {badge.reliefKit && (info ? (
        <div className="text-[0.6875rem] leading-snug text-slate-500">
          <span className="font-semibold text-slate-600">HavenRelief {info.version}</span> ({info.rev}) · {when(info.madeAt)}{typeof info.cost === 'number' && !info.estimated && <> · ~${info.cost.toFixed(2)}</>}
          {info.estimated && <span className="block">Worked out from when the kit was saved — versions weren&apos;t recorded yet.</span>}
          {old ? <span className="block text-amber-600">Older maps than {HAVENRELIEF_VERSION} makes — generate again to update them.</span>
            : info.version !== HAVENRELIEF_VERSION && <span className="block">Current maps ({HAVENRELIEF_VERSION} only changed the tools around them).</span>}
        </div>
      ) : (
        <span className="text-[0.6875rem] leading-snug text-slate-500">Made before versions were recorded, and when isn&apos;t known. Generate again to record it.</span>
      ))}
      {badge.reliefKit && (
        <div className="flex flex-col">
          <span className="text-[0.6875rem] text-slate-500 mb-1">Tick a part to make just it again:</span>
          {RELIEF_PARTS.map((p) => {
            const made = info?.parts?.[p.id]
            const on = redo.includes(p.id)
            return (
              <label key={p.id} className={cn('flex items-center gap-2 rounded-lg px-1.5 py-1 text-xs hover:bg-slate-800/60', !made && info && 'opacity-60')}>
                <input type="checkbox" checked={on} disabled={running} onChange={() => setRedo(on ? redo.filter((r) => r !== p.id) : [...redo, p.id])} />
                <span className="font-semibold text-slate-600 w-16 shrink-0">{p.label}</span>
                <span className="min-w-0 flex-1 truncate text-slate-500" title={p.model}>{p.model}</span>
                <span className="shrink-0 tabular-nums text-[0.6875rem] text-slate-500">
                  {made && info ? `v${info.version}` : info ? 'not used' : ''}{made?.redone ? ' · redone' : ''}
                </span>
                <PartInfo part={p} made={made} kit={info} when={when} />
              </label>
            )
          })}
        </div>
      )}
      <div className="flex gap-2">
        {badge.reliefKit && (
          <button type="button" onClick={() => onGenerate(redo)} disabled={running || !redo.length}
            className="btn-secondary flex-1 justify-center text-xs !px-2 disabled:opacity-50" title="Asks the models again for the ticked parts only; the rest are reused">
            <RotateCcw size={14} />{redo.length ? `Redo ${redo.length} part${redo.length > 1 ? 's' : ''} · ~$${cost.toFixed(2)}` : 'Redo ticked parts'}
          </button>
        )}
        <button type="button" onClick={() => onGenerate([])} disabled={running}
          className="btn-secondary flex-1 justify-center text-xs !px-2 disabled:opacity-60"
          title={badge.reliefKit ? 'Makes the kit again with the current version, reusing every model answer this server already has' : undefined}>
          {running ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          {badge.reliefKit ? (old || !info ? `Update to ${HAVENRELIEF_VERSION}` : 'Generate again') : 'Generate 3D maps'}
        </button>
      </div>
      <span className="text-[0.6875rem] text-slate-500 leading-snug">
        HavenRelief {HAVENRELIEF_VERSION} on fal.ai — about $0.60 and 2&frac34; minutes for a whole pin. Generate again reuses every answer the server already has (free when nothing changed);
        a redo asks the models again for the ticked parts only. On a different computer the unticked parts are bought again. Redoing resets the pieces&apos; edits.
      </span>
    </div>
  )
}

// One part's "i": hover (or focus) — every part belongs to its kit's generation (that version put it
// together); the model's answer in it may have been reused from an earlier one (free), or asked fresh
function PartInfo({ part, made, kit, when }: {
  part: typeof RELIEF_PARTS[number]; made?: { model: string; madeAt: string; redone?: boolean }; kit?: ReliefInfo; when: (iso?: string) => string
}) {
  const r = kit ? releaseOf(kit.version) : undefined
  // an answer more than 10 minutes older than the kit came from the server's store, not this generation
  const reused = !!(made && kit && !kit.estimated && Date.parse(kit.madeAt) - Date.parse(made.madeAt) > 10 * 60_000)
  return (
    <span className="group relative shrink-0" tabIndex={0} onClick={(e) => e.preventDefault()}>
      <Info size={13} className="text-slate-400 group-hover:text-slate-600" aria-label={`About ${part.label}`} />
      <span className="pointer-events-none invisible absolute right-0 bottom-full z-20 mb-1.5 w-64 rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-[0.6875rem] leading-snug text-slate-500 shadow-lg group-hover:visible group-focus:visible">
        <span className="block font-semibold text-slate-600">{part.label} · {made?.model ?? part.model}</span>
        {made && kit ? (
          <>
            <span className="block">Part of the HavenRelief <b className="text-slate-600">{kit.version}</b> ({kit.rev}) generation, {when(kit.madeAt)}{kit.estimated && ' — estimated'}</span>
            {made.redone ? <span className="block">Redone on its own in this generation.</span>
              : reused ? <span className="block">The model&apos;s answer was reused from {when(made.madeAt)} (first made under {releaseAt(made.madeAt).version}) — no charge.</span>
              : !kit.estimated && <span className="block">Asked fresh for this generation.</span>}
            {r && <span className="block mt-1">{kit.version}: {r.what}</span>}
          </>
        ) : <span className="block">Not part of this kit{part.id === 'outline' ? ' — only art on white needs an outline' : ''}.</span>}
      </span>
    </span>
  )
}

// The badge editor's preview: the book page this badge is on, as the pin book draws it — a page the
// book's shape (the book is 1.42 wide per spread, so a page is 0.71), its 2 × 3 spots in the same
// place (BadgeBook PinPage), each pin sized by the book's own rule (pagePin) and drawn at its Display
// size the way the book draws it (pinDrawSize: TCG Haven's stop at 100% there). The page holds this
// badge with the other badges of its chapter, in book order — so its size reads against theirs.
const PAGE_ASPECT = 0.71

// The editor's rule-of-thirds square: one spot of the book, close up. A 100% pin fills it as it fills
// its spot in the book (the spot is 1.25 × the pin wide — BadgeSpot), drawn by the book's own rule
// (pinDrawSize, up to 150%), so its size reads the same here as on the page — and against other
// badges' on the same grid. (It was a fixed 80px pin in a 240px square: a third of it, while the
// same pin filled its spot in the book.) A pin bigger than the square is cropped.
function SpotSquare({ badge }: { badge: BadgeDef }) {
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  const [w, setW] = useState(240)
  useEffect(() => {
    if (!box) return
    const fit = () => setW(box.clientWidth)
    const ro = new ResizeObserver(fit)
    ro.observe(box)
    fit()
    return () => ro.disconnect()
  }, [box])
  const spotPin = w / 1.25
  return (
    <div ref={setBox} className="relative w-full max-w-[240px] mx-auto aspect-square rounded-2xl bg-[#181513] overflow-hidden flex items-center justify-center">
      <span className="absolute inset-y-0 left-1/3 w-px bg-white/15 pointer-events-none" aria-hidden />
      <span className="absolute inset-y-0 left-2/3 w-px bg-white/15 pointer-events-none" aria-hidden />
      <span className="absolute inset-x-0 top-1/3 h-px bg-white/15 pointer-events-none" aria-hidden />
      <span className="absolute inset-x-0 top-2/3 h-px bg-white/15 pointer-events-none" aria-hidden />
      <span className="relative shrink-0 [&>img]:max-w-none"><BadgePin art={badge.art} imageUrl={badge.imageUrl} size={pinDrawSize(badge, spotPin)} /></span>
    </div>
  )
}
function BookPagePreview({ catalog, badge, large }: { catalog: BadgeCatalog; badge: BadgeDef; large?: boolean }) {
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  const [w, setW] = useState(220)
  useEffect(() => {
    if (!box) return
    const fit = () => setW(box.clientWidth)
    const ro = new ResizeObserver(fit)
    ro.observe(box)
    fit()
    return () => ro.disconnect()
  }, [box])
  const pin = pagePin(w, w / PAGE_ASPECT)
  // its chapter's badges, this one in its place (or last, when new or just moved here)
  const chapter = catalog.badges.filter((x) => x.set === badge.set && x.page === badge.page && x.id !== badge.id)
  const at = catalog.badges.filter((x) => x.set === badge.set && x.page === badge.page).findIndex((x) => x.id === badge.id)
  const all = [...chapter]
  all.splice(at >= 0 ? at : all.length, 0, badge)
  const me = all.indexOf(badge)
  const spots = all.slice(me - (me % 6), me - (me % 6) + 6)
  return (
    <div ref={setBox} className={cn('relative mx-auto rounded-xl overflow-hidden shadow-inner', !large && 'w-full max-w-[260px]')}
      // large: as wide as it's given, unless the screen's height is the tighter (it stays a page shape)
      style={{ aspectRatio: String(PAGE_ASPECT), background: 'radial-gradient(ellipse at center, #2a221c 0%, #1a1511 100%)', ...(large && { width: `min(100%, calc((92dvh - 7rem) * ${PAGE_ASPECT}))` }) }}>
      <div className="absolute inset-[3%] rounded-lg border border-[#c9a45c]/40 pointer-events-none" />
      <p className="absolute inset-x-0 top-[5%] text-center pinbook-serif font-bold uppercase tracking-[0.2em] text-[#d8b46a] truncate px-[10%]" style={{ fontSize: Math.max(10, pin * 0.13) }}>{badge.page || 'Chapter'}</p>
      <div className="absolute inset-x-[7%] top-[13%] bottom-[5%] grid grid-cols-2 grid-rows-3 place-items-center">
        {Array.from({ length: 6 }, (_, i) => {
          const d = spots[i]
          if (!d) return <span key={i} className="rounded-full border border-dashed border-white/10" style={{ width: pin * 0.7, height: pin * 0.7 }} />
          const mine = d === badge
          const size = pinDrawSize(d, pin)
          return (
            <span key={d.id + i} className="relative flex flex-col items-center" style={{ width: pin * 1.25 }}>
              <span className={cn('relative flex items-center justify-center rounded-lg', mine && 'ring-1 ring-amber-400/70 ring-offset-2 ring-offset-transparent')} style={{ width: pin, height: pin * 1.12 }}>
                <span className={cn('flex shrink-0 items-center justify-center [&>img]:max-w-none', !mine && 'opacity-60')} style={{ width: size, height: size * 1.12 }}>
                  <BadgePin art={d.art} imageUrl={d.imageUrl} size={size} />
                </span>
              </span>
              <span className={cn('mt-0.5 max-w-full truncate rounded px-1 font-bold uppercase tracking-wider', mine ? 'bg-[#d8b46a] text-[#1c1206]' : 'bg-[#d8b46a]/50 text-[#1c1206]/80')} style={{ fontSize: Math.max(7, pin * 0.08) }}>{d.name || 'New badge'}</span>
            </span>
          )
        })}
      </div>
    </div>
  )
}

// A tier percentage: typed freely and only applied (clamped to 1–100, the others kept in order)
// on Enter or leaving the box — applied per keystroke, clearing the box on the way to "100" made
// it 1 for a moment and dragged the tiers below it down to 1
function TierPercent({ value, disabled, max = 100, onCommit }: { value: number; disabled?: boolean; max?: number; onCommit: (v: number) => void }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const commit = () => {
    const v = Math.min(max, Math.max(1, Math.round(Number(text))))
    if (!Number.isFinite(v) || text.trim() === '') return setText(String(value))
    setText(String(v))
    if (v !== value) onCommit(v)
  }
  return (
    <input type="number" min={1} max={max} value={text} disabled={disabled} className="input-field !py-1.5 text-sm"
      onChange={(e) => setText(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit() } }} />
  )
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="block text-[0.6875rem] text-slate-500 mt-1">{hint}</span>}
    </label>
  )
}

// ── Badge editor ────────────────────────────────────────────────────────────────────────────

function BadgeEditor({ catalog, initial, onClose, onSave, onPreview, onSaveRelief, onSaveParts }: {
  catalog: BadgeCatalog
  initial: BadgeDef
  onClose: () => void
  // a finished generation's relief fields, written onto the saved badge at once (the editor stays open):
  // without it, new maps lived only in the open editor and a refresh lost them (2026-12-29)
  onSaveRelief: (id: string, fields: Partial<BadgeDef>) => Promise<void>
  // the layered-badge Designer's parts, written into the saved badge's scene at once (its saved layers kept)
  onSaveParts: (id: string, parts: ScenePart[]) => Promise<void>
  // opened = the badge as this editor opened it (to tell this person's changes from others')
  onSave: (b: BadgeDef, originalId: string, opened: BadgeDef) => Promise<BadgeDef | false>
  onPreview: (b: BadgeDef) => void
}) {
  const isNew = !initial.id
  const [b, setB] = useState<BadgeDef>(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const book = catalog.sets.find((s) => s.id === b.set)
  const chaptersInBook = chaptersOf(catalog, b.set)
  const [newChapter, setNewChapter] = useState(!!initial.page && !chaptersOf(catalog, initial.set).includes(initial.page))
  const id = isNew ? badgeSlug(b.name) : b.id
  const patch = (p: Partial<BadgeDef>) => setB((x) => ({ ...x, ...p }))
  const badgeNow = b
  const [sceneEditor, setSceneEditor] = useState(false) // Advanced: layers & motion (staff only)
  const layered = isLayered(b)
  // The pin art's analysis for the Relief Studio (its 3D maps) runs when staff ask for it, on the one
  // HavenRelief server (lib/reliefStudio.ts connectRelief: this computer's on localhost, else the
  // hosted one — all the fal pipeline, no GPU choice). Never by itself on upload (owner's ask, 2026-11-14).
  const [reliefJob, setReliefJob] = useState<{ state: 'running' | 'done' | 'offline' | 'error'; msg?: string } | null>(null)
  const [redo, setRedo] = useState<ReliefPart[]>([]) // the parts ticked to make again
  const latestArt = useRef(b.imageUrl)
  latestArt.current = b.imageUrl
  const ticket = () => adminFetch('/api/relief/ticket', { method: 'POST' })
  async function autoAnalyze(artUrl: string, useAlpha = reliefSettings(b.relief).artHoles, redo: ReliefPart[] = []) {
    setReliefJob({ state: 'running', msg: redo.length ? `Redoing ${redo.join(', ')}…` : undefined })
    try {
      // the answers kept with this badge's kit (Storage) are reused from any computer; only the ticked
      // parts and anything missing are bought (reliefMaps.ts)
      const { reliefKit, reliefInfo } = await makeReliefMaps({ artUrl, folder: `badges/${id || 'new'}`, storage: staffStorage, ticket, prev: b, useAlpha, redo })
      // piece edits belong to one analysis — keep the rest of the settings
      const fresh = (r: BadgeDef['relief']) => freshReliefSettings(r, useAlpha)
      // (only if the art is still the one analyzed — new art uploaded meanwhile mustn't get the old art's kit)
      if (latestArt.current !== artUrl) return setReliefJob(null)
      setB((x) => (x.imageUrl !== artUrl ? x : { ...x, reliefKit, reliefInfo, relief: fresh(x.relief) }))
      // and kept: written onto the saved badge now (a new badge, not saved yet, keeps it till Save badge)
      if (!isNew) {
        try { await onSaveRelief(id, { reliefKit, reliefInfo, relief: fresh(b.relief) }) } catch {
          return setReliefJob({ state: 'error', msg: 'Made the maps, but couldn’t save them to the badge — press Save badge to keep them.' })
        }
      }
      setReliefJob({ state: 'done', msg: isNew ? 'Save the badge to keep these maps.' : undefined })
      setRedo([])
    } catch (e) {
      if (e instanceof ReliefMapsError && e.offline) return setReliefJob({ state: 'offline' })
      setReliefJob({ state: 'error', msg: e instanceof Error ? e.message : String(e) })
    }
  }

  /** Saves the badge; what went wrong, or '' when it saved. */
  async function save(override?: BadgeDef): Promise<string> {
    const b = override ?? badgeNow
    setError('')
    const fail = (msg: string) => { setError(msg); return msg }
    if (!b.name.trim()) return fail('Give the badge a name.')
    if (!b.set) return fail('Pick a book.')
    if (!b.page.trim()) return fail('Pick a chapter (or start a new one).')
    if (isNew && catalog.badges.some((x) => x.id === id)) return fail(`A badge with the id "${id}" already exists — change the name.`)
    setSaving(true)
    try {
      await onSave({ ...b, id, game: book?.game ?? b.game, name: b.name.trim(), page: b.page.trim() }, initial.id, initial)
    } catch {
      return fail('Couldn’t save.')
    } finally {
      setSaving(false)
    }
    return ''
  }

  return (
    <Modal
      title={isNew ? 'New badge' : `Edit · ${initial.name}`}
      onClose={onClose}
      wide
      side={
        <div className="card-glass bg-slate-900 rounded-2xl p-4 flex flex-col gap-2">
          <p className="text-xs font-semibold text-slate-600">In the book</p>
          <BookPagePreview catalog={catalog} badge={{ ...b, id: id || '__new' }} large />
          <p className="text-[0.6875rem] text-slate-500 leading-snug">Its page, drawn to the book&rsquo;s own sizes, with the chapter&rsquo;s other badges.</p>
        </div>
      }
      footer={<>
        <button onClick={() => onPreview({ ...b, id: id || 'preview' })} className="btn-secondary mr-auto"><Cuboid size={15} />Preview in 3D</button>
        {error && <span className="text-xs text-red-600 mr-2">{error}</span>}
        <button onClick={onClose} className="btn-secondary">Cancel</button>
        <button onClick={() => save()} disabled={saving} className="btn-primary disabled:opacity-60">{saving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}Save badge</button>
      </>}
    >
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex flex-col gap-4">
          <Field label="Name" hint={isNew ? `id: ${id || '—'} (set from the name; can't change later)` : `id: ${b.id}`}>
            <input className="input-field" value={b.name} onChange={(e) => patch({ name: e.target.value })} placeholder="Origins Overnumbered" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Book">
              <select className="input-field" value={b.set} onChange={(e) => patch({ set: e.target.value })}>
                {catalog.sets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Chapter" hint="The chapter of the book it's pinned in.">
              {newChapter || !chaptersInBook.length ? (
                <div className="flex gap-1.5">
                  <input className="input-field" autoFocus value={b.page} onChange={(e) => patch({ page: e.target.value })} placeholder="New chapter name" />
                  {chaptersInBook.length > 0 && <button type="button" onClick={() => { setNewChapter(false); patch({ page: chaptersInBook[0] }) }} className="btn-secondary !px-2" title="Pick an existing chapter"><X size={14} /></button>}
                </div>
              ) : (
                <select className="input-field" value={b.page} onChange={(e) => { if (e.target.value === '__new') { setNewChapter(true); patch({ page: '' }) } else patch({ page: e.target.value }) }}>
                  {!b.page && <option value="">Pick a chapter…</option>}
                  {chaptersInBook.map((c) => <option key={c} value={c}>{c}</option>)}
                  <option value="__new">＋ New chapter…</option>
                </select>
              )}
            </Field>
          </div>
          <Field label="How to earn it" hint="Shown when collectors hover the pin.">
            <textarea className="input-field resize-none" rows={2} value={b.description} onChange={(e) => patch({ description: e.target.value })}
              placeholder="Collect the Overnumbered or Signature printing of every Legend in Riftbound: Origins." />
          </Field>
          <Field label="What each slot is called" hint={`Progress reads like "3 / ${b.slots.length || 12} ${b.slotNoun || 'cards'}".`}>
            <input className="input-field" value={b.slotNoun} onChange={(e) => patch({ slotNoun: e.target.value })} placeholder="Legends" />
          </Field>

          {/* Not a Field: that's a <label>, and a click anywhere in it would press the first button */}
          <div className="block">
            <span className="field-label">Tiers</span>
            {/* Percentage ↔ Amount: switching to Amount starts from what the percentages give today;
                switching back drops the amounts (the percentages were kept all along) */}
            <div className="flex gap-1 mb-2">
              {(['Percentage', 'Amount'] as const).map((m) => {
                const active = (m === 'Amount') === !!b.tierCounts
                return (
                  <button key={m} type="button" onClick={(e) => {
                    e.preventDefault()
                    if (active) return
                    if (m === 'Percentage') return patch({ tierCounts: undefined })
                    const n = Math.max(1, b.slots.length)
                    patch({ tierCounts: [tierNeed(b, 1, n) || 1, tierNeed(b, 3, n) || 1] })
                  }}
                    className={cn('px-2.5 py-1 rounded-lg text-[0.6875rem] font-semibold border', active ? 'bg-amber-500/20 border-amber-500/60 text-ink' : 'border-slate-800 text-slate-500')}>
                    {m}
                  </button>
                )
              })}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {([1, 3] as const).map((t, i) => {
                const counts = b.tierCounts
                const tiers = counts ?? tierPercents(b)
                const on = looksOn(b).includes(t)
                return (
                  <div key={t} className="block">
                    <label className="flex items-center gap-1.5 text-[0.6875rem] text-slate-500 mb-0.5"
                      title={t === 3 ? 'Full is always on' : on ? 'Skip the Grayscale look' : 'Use the Grayscale look'}>
                      <input type="checkbox" checked={on} disabled={t === 3}
                        onChange={(e) => patch({ tiersOff: e.target.checked ? undefined : [1] })} />
                      {TIER_NAMES[t]}
                    </label>
                    <div className={cn('flex items-center gap-1', !on && 'opacity-40')}>
                      <TierPercent value={counts ? Math.min(tiers[i], Math.max(1, b.slots.length)) : tiers[i]} disabled={!on} max={counts ? Math.max(1, b.slots.length) : 100}
                        onCommit={(v) => {
                          const next = [...tiers] as [number, number]
                          next[i] = v
                          // keep them in order: Grayscale ≤ Full
                          if (i === 0) next[1] = Math.max(next[1], v)
                          else next[0] = Math.min(next[0], v)
                          if (counts) patch({ tierCounts: next })
                          else patch({ tiers: next.join() === DEFAULT_TIERS.join() ? undefined : next })
                        }} />
                      <span className="text-xs text-slate-500 whitespace-nowrap">{counts ? `/ ${b.slots.length}` : '%'}</span>
                    </div>
                  </div>
                )
              })}
            </div>
            <span className="block text-[0.6875rem] text-slate-500 mt-1">
              {b.tierCounts
                ? `How many of the badge's ${b.slots.length} ${b.slotNoun || 'cards'} a collector needs for each look of the pin — it follows their current progress. It can't be more than the badge's ${b.slots.length}, and it stays put when you add cards later. Untick Grayscale to skip it: the pin stays a hole until Full.`
                : 'How much of the badge a collector needs for each look of the pin — it follows their current progress. Set Full to 100 for a badge that has to be completed. Untick Grayscale to skip it: the pin stays a hole until Full.'}
            </span>
          </div>

          <SlotsEditor game={book?.game ?? b.game} slots={b.slots} onChange={(slots) => patch({ slots })} />
        </div>

        {/* Look */}
        <div className="flex flex-col gap-3">
          <SpotSquare badge={b} />
          {/* The page of the book this badge lands on, drawn to the book's own rules — big, beside the
              editor on a wide screen (Modal's `side`); here, small, when there's no room beside it */}
          <div className="min-[1400px]:hidden flex flex-col gap-1">
            <BookPagePreview catalog={catalog} badge={{ ...b, id: id || '__new' }} />
            <p className="text-[0.6875rem] text-slate-500 leading-snug text-center">How it sits on its page in the book.</p>
          </div>
          <label className="block">
            <span className="flex items-center text-xs font-semibold text-slate-600">
              Display size
              {(b.displayScale ?? 1) !== 1 && <button type="button" onClick={() => patch({ displayScale: undefined })} className="ml-2 text-[0.6875rem] font-semibold text-slate-500 underline">Back to 100%</button>}
              <span className="ml-auto tabular-nums text-slate-500">{Math.round((b.displayScale ?? 1) * 100)}%</span>
            </span>
            {/* 100% = the pin fills its spot in the book; up to 150% there (HAVEN_MAX_SCALE) */}
            <input type="range" min={0.3} max={HAVEN_MAX_SCALE} step={0.01} value={Math.min(HAVEN_MAX_SCALE, b.displayScale ?? 1)} className="w-full accent-amber-600"
              onChange={(e) => { const v = Number(e.target.value); patch({ displayScale: Math.abs(v - 1) < 0.005 ? undefined : v }) }} />
            <span className="block text-[0.6875rem] text-slate-500 leading-snug">How big the pin shows in the book, on the shelf and in lists — 100% fills its spot in the book. Evens out art that&rsquo;s framed bigger or smaller than the rest.</span>
          </label>
          <FileField label={layered ? 'Pin art (the book’s picture)' : 'Pin art'} accept="image/png,image/webp,image/jpeg" badgeId={id || 'new'} kind="art" value={b.imageUrl}
            onChange={(imageUrl) => {
              if (layered) {
                // Layered: just the book's picture. The badge's own pin (its maps cost money) is kept
                // as a part first when it has one, and layers that showed it switch to that part.
                setB((x) => {
                  const own = pinFields(x)
                  const hasPin = !!(own.reliefKit || own.depthMapUrl || own.model)
                  let scene = x.scene
                  const usesSelf = !!x.scene?.layers?.some((l) => l.part === SELF)
                  if (hasPin || usesSelf) {
                    const kept = selfToPart(sceneDraft(x.scene), own, 'Main pin (earlier art)')
                    scene = kept.scene
                  }
                  return { ...x, scene, imageUrl, reliefKit: undefined, reliefInfo: undefined, depthMapUrl: undefined, normalMapUrl: undefined, finishMapUrl: undefined, detailMapUrl: undefined, materialMapUrl: undefined, reliefBuildUrl: undefined, reliefBuildKey: undefined }
                })
                return
              }
              setB((x) => ({ ...x, imageUrl, reliefKit: undefined, reliefInfo: undefined, depthMapUrl: undefined, normalMapUrl: undefined, finishMapUrl: undefined, detailMapUrl: undefined, materialMapUrl: undefined, reliefBuildUrl: undefined, reliefBuildKey: undefined })); setReliefJob(null) /* the old kit and 3D maps were made from the old art */
            }}
            note={reliefJob?.state === 'running'
              ? <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2 py-0.5 text-[0.6875rem] font-semibold text-slate-300"><Loader2 size={12} className="animate-spin" />Analyzing…</span>
              : !layered && b.reliefKit && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[0.6875rem] font-semibold text-emerald-600"><CheckCircle2 size={12} />Relief ready</span>} />
          {/* How the 3D pin is made: from this art (Simple), or built from parts in Relief Studio ADV */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-slate-400">3D pin</span>
            <div className="flex rounded-xl border border-slate-700 bg-slate-950 p-0.5 text-xs">
              {([['art', 'From this art', 'Maps and the Relief Studio work on the Pin Art'], ['layered', 'Layered', 'Built from parts in Relief Studio ADV — the Pin Art is only the book’s picture']] as const).map(([m, label, hint]) => (
                <button key={m} type="button" title={hint} onClick={() => patch({ pinMode: m })}
                  className={cn('flex-1 rounded-lg px-2 py-1.5 font-semibold', (layered ? 'layered' : 'art') === m ? 'bg-amber-500 text-black' : 'text-slate-400 hover:text-ink')}>{label}</button>
              ))}
            </div>
          </div>
          {layered ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-[0.6875rem] text-slate-500 leading-snug flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-ink">{b.scene?.layers?.length ? `${b.scene.layers.length} layer${b.scene.layers.length === 1 ? '' : 's'}, ${b.scene.parts?.length ?? 0} part${(b.scene.parts?.length ?? 0) === 1 ? '' : 's'}` : 'No layers yet'}</span>
              The 3D pin is built in Relief Studio ADV from this badge&rsquo;s parts. The Pin Art above only shows in the book and lists &mdash; changing it never touches the 3D. In ADV you can make the book picture from the 3D pin.
            </div>
          ) : (
            <>
              <label className="-mt-1 flex items-start gap-2 text-xs text-slate-600" title="On: transparent areas inside the art become holes in the pin. Off: only the outside is cut out.">
                <input type="checkbox" className="mt-0.5" checked={reliefSettings(b.relief).artHoles}
                  onChange={(e) => {
                    const artHoles = e.target.checked
                    setB((x) => ({ ...x, relief: { ...reliefSettings(x.relief), artHoles } }))
                  }} />
                <span>Use transparency channel<span className="block text-[0.6875rem] text-slate-500">Transparent areas inside the art become holes. Off: only the outside is cut out. Generate again after changing it.</span></span>
              </label>
              {b.imageUrl && <ReliefGeneration badge={b} job={reliefJob} redo={redo} setRedo={setRedo}
                onGenerate={(parts) => autoAnalyze(b.imageUrl!, undefined, parts)} />}
            </>
          )}
          {!b.imageUrl && (
            <Field label="Built-in art">
              <select className="input-field" value={b.art} onChange={(e) => patch({ art: e.target.value })}>
                {BUILT_IN_PIN_ART.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </Field>
          )}
          {!layered && <FileField label="3D model (.glb)" accept=".glb,.gltf" badgeId={id || 'new'} kind="model" value={b.model} onChange={(model) => patch({ model })} icon={<Box size={13} />} />}
          {!layered && b.model && <ModelFront badge={b} badgeId={id || 'new'} patch={patch} />}
          {!layered && b.model && (
            <Field label="Pin back">
              <select className="input-field" value={pinBackOf(b.pinBack)} onChange={(e) => patch({ pinBack: e.target.value as PinBackId })}>
                {PIN_BACKS.map((pb) => <option key={pb.id} value={pb.id}>{pb.label}</option>)}
              </select>
            </Field>
          )}
          {/* Relief Studio ADV (staff only): the badge's pin, its parts and their motion in one place
              (PinSceneEditor.tsx) — it replaced the plain Relief Studio button here, 2026-12-30 */}
          <button type="button" onClick={() => setSceneEditor(true)} disabled={isNew || reliefJob?.state === 'running'} title={isNew ? 'Save the badge first — everything made in the Studio is saved with it' : undefined} className="btn-secondary justify-center text-xs disabled:opacity-60">
            {reliefJob?.state === 'running' ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
            {reliefJob?.state === 'running' ? 'Analyzing…' : b.scene?.layers?.length ? `Relief Studio ADV · ${b.scene.layers.length} layer${b.scene.layers.length === 1 ? '' : 's'}` : 'Relief Studio ADV'}
          </button>
          {isNew && <span className="text-[0.6875rem] text-slate-500 -mt-1">Save the badge first, then open the Studio.</span>}
          {reliefJob && reliefJob.state !== 'running' && (
            <span className={cn('text-[0.6875rem] leading-snug -mt-1', reliefJob.state === 'done' ? 'text-emerald-600' : 'text-amber-600')}>
              {reliefJob.state === 'done' ? (reliefJob.msg ?? 'Maps made and saved to the badge — the Studio opens straight onto them.')
                : reliefJob.state === 'offline' ? <>HavenRelief isn&rsquo;t running on this computer. Start it from the repo: <code>cd tools/havenrelief</code> then <code>.venv/bin/python server.py</code> (Windows: <code>.venv\Scripts\python server.py</code>). No GPU needed.</>
                : reliefJob.msg?.startsWith('Made the maps') ? reliefJob.msg : `Analysis failed: ${reliefJob.msg}`}
            </span>
          )}
          {reliefJob?.state === 'running' && <span className="text-[0.6875rem] text-slate-500 -mt-1">About 2&frac12; minutes — keep this editor open.</span>}
          {sceneEditor && <PinSceneEditor badge={b} onClose={() => setSceneEditor(false)}
            connect={() => connectRelief(ticket)} ticket={ticket}
            // the layers and motion: written onto the saved badge (this editor stays open, like generated maps)
            onApply={async (scene) => { await onSaveRelief(id, { scene }); setB((x) => ({ ...x, scene })) }}
            onSaveParts={async (parts) => { await onSaveParts(id, parts); setB((x) => ({ ...x, scene: { ...sceneDraft(x.scene), parts } })) }}
            // the badge's own pin, worked on in the Designer: written onto the saved badge and into this editor
            onSaveBadge={async (fields) => { await onSaveRelief(id, fields); setB((x) => ({ ...x, ...fields })) }} />}
          {/* the pin's normal and depth maps come from the Relief Studio ("Save relief to badge") */}
          {!layered && <p className="text-[0.6875rem] text-slate-500 leading-snug">
            With a 3D model, that&rsquo;s what the 3D view shows. Without one, the pin is built from the art — shape it in the Relief Studio.
          </p>}
        </div>
      </div>
    </Modal>
  )
}

// A badge with a 3D model: which side is the front, and the pin book's picture.
// Meshy mirrors the front onto the back and isn't consistent about which side is the real one, so
// both sides are rendered for staff to pick from (and, when the badge has its uploaded art, the
// one matching the art is picked automatically). The book's picture is a straight-on render of the
// chosen side, remade whenever the side changes, so the book shows exactly the 3D pin.
// (components/badges/pinSnapshot.ts — loaded on demand.) Generated pictures are saved as
// picture-*.png, uploaded art as art-*.png, so the art can still be told apart for matching.
const isUploadedArt = (url?: string) => !!url && /%2Fart-\d+\./.test(url)

function ModelFront({ badge, badgeId, patch }: { badge: BadgeDef; badgeId: string; patch: (p: Partial<BadgeDef>) => void }) {
  const [sides, setSides] = useState<string[] | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState('')
  const guessed = useRef('')
  const front = badge.modelFrontPositiveZ ? 1 : 0
  const art = isUploadedArt(badge.imageUrl) ? badge.imageUrl : undefined

  async function makePicture(frontPositiveZ: boolean) {
    setStatus('Making the book picture…'); setError('')
    try {
      const { renderPinFront } = await import('@/components/badges/pinSnapshot')
      const png = await renderPinFront(badgeAsset(badge.model)!, { back: badge.pinBack, frontPositiveZ })
      const r = ref(staffStorage, `badges/${badgeId}/picture-${Date.now()}.png`)
      await uploadBytes(r, png, { contentType: 'image/png' })
      patch({ modelFrontPositiveZ: frontPositiveZ, imageUrl: await getDownloadURL(r) })
    } catch (e) {
      console.error(e); setError('Couldn’t make the picture')
    } finally { setStatus(null) }
  }

  // Render both sides whenever the model changes; with uploaded art, pick the matching side
  useEffect(() => {
    if (!badge.model) return
    let live = true
    setSides(null); setStatus('Checking both sides…'); setError('')
    ;(async () => {
      try {
        const { renderPinSides, guessFront } = await import('@/components/badges/pinSnapshot')
        const blobs = await renderPinSides(badgeAsset(badge.model)!, badge.pinBack)
        if (!live) return
        setSides(blobs.map((b) => URL.createObjectURL(b)))
        const key = `${badge.model}|${art}`
        if (art && guessed.current !== key) {
          guessed.current = key
          setStatus('Matching to the art…')
          const pick = await guessFront(blobs, badgeAsset(art)!)
          if (!live) return
          await makePicture(pick === 1)
        } else setStatus(null)
      } catch (e) {
        console.error(e); if (live) { setError('Couldn’t render the model'); setStatus(null) }
      }
    })()
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [badge.model, badge.pinBack, art])

  return (
    <div>
      <span className="field-label">Front of the pin</span>
      <div className="grid grid-cols-2 gap-2">
        {[0, 1].map((i) => (
          <button key={i} type="button" disabled={!sides || status !== null}
            onClick={() => makePicture(i === 1)}
            className={cn('relative aspect-square rounded-xl border-2 bg-[#1b1611] overflow-hidden transition-colors disabled:cursor-default',
              front === i ? 'border-emerald-600' : 'border-transparent hover:border-slate-500')}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a local blob render */}
            {sides ? <img src={sides[i]} alt={`Side ${i === 0 ? 'A' : 'B'}`} className="w-full h-full object-contain p-1.5" />
              : <Loader2 size={16} className="animate-spin text-slate-500 absolute inset-0 m-auto" />}
            {front === i && <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center"><Check size={12} /></span>}
          </button>
        ))}
      </div>
      <p className="text-[0.6875rem] text-slate-500 mt-1.5 leading-snug">
        {status ?? 'Pick the side that matches your art (not mirrored). The book picture is made from it.'}
      </p>
      <button type="button" onClick={() => makePicture(front === 1)} disabled={status !== null}
        className="mt-1.5 w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-700 text-[0.6875rem] font-semibold text-slate-400 hover:text-ink hover:border-slate-600 disabled:opacity-60">
        <ImageIcon size={12} />Remake book picture
      </button>
      {error && <div className="text-[0.6875rem] text-red-600 mt-1">{error}</div>}
    </div>
  )
}

// Upload a badge file to Storage (badges/{id}/{kind}-{time}.{ext}) and hand back its URL.
export function FileField({ label, accept, badgeId, kind, value, onChange, icon, note }: {
  label: string; accept: string; badgeId: string; kind: string; value?: string; onChange: (url: string | undefined) => void; icon?: React.ReactNode
  note?: React.ReactNode // shown beside the label (Pin art: the Relief Studio's status)
}) {
  const input = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<string | null>(null) // what it's doing, while busy
  const [error, setError] = useState('')
  const busy = status !== null
  async function upload(picked: File) {
    setError('')
    let file: Blob = picked
    const ext = (picked.name.split('.').pop() || 'bin').toLowerCase()
    try {
      // A 3D model is compressed here first (same mesh — lib/pinOptimize.ts): raw Meshy files are
      // 30MB+, over the 25MB limit and slow for every collector who opens the pin
      if (ext === 'glb') {
        setStatus('Compressing…')
        const { compressPinModel } = await import('@/lib/pinOptimize')
        const labels = { reading: 'Reading model…', mesh: 'Compressing mesh…', textures: 'Compressing textures…', packing: 'Packing…' }
        file = await compressPinModel(picked, (step) => setStatus(labels[step]))
      }
    } catch (e) {
      console.error(e); setError('Couldn’t compress that model — is it a valid .glb?'); setStatus(null)
      return
    }
    // Storage rules cap badge files at 25MB (storage.rules) — say so instead of a vague failure
    if (file.size > 25 * 1024 * 1024) {
      setError(`Too big: ${(file.size / 1048576).toFixed(1)}MB${file !== picked ? ' after compressing' : ''} (max 25MB)`)
      setStatus(null)
      return
    }
    setStatus('Uploading…')
    try {
      const r = ref(staffStorage, `badges/${badgeId}/${kind}-${Date.now()}.${ext}`)
      const type = picked.type || (ext === 'glb' ? 'model/gltf-binary' : ext === 'gltf' ? 'model/gltf+json' : 'application/octet-stream')
      await uploadBytes(r, file, { contentType: type })
      onChange(await getDownloadURL(r))
    } catch (e) {
      console.error(e); setError('Upload failed')
    } finally { setStatus(null) }
  }
  return (
    <div>
      <div className="flex items-center gap-2"><span className="field-label">{label}</span>{note && <span className="ml-auto -mt-1">{note}</span>}</div>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => input.current?.click()} disabled={busy}
          className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-slate-700 text-xs font-semibold text-slate-400 hover:text-ink hover:border-slate-600 disabled:opacity-60">
          {busy ? <Loader2 size={13} className="animate-spin" /> : value ? <Check size={13} className="text-emerald-600" /> : (icon ?? <Upload size={13} />)}
          {status ?? (value ? 'Replace' : 'Upload')}
        </button>
        {value && <button type="button" onClick={() => onChange(undefined)} title="Remove" className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:text-red-600 hover:bg-slate-800"><X size={14} /></button>}
      </div>
      {error && <div className="text-[0.6875rem] text-red-600 mt-1">{error}</div>}
      <input ref={input} type="file" accept={accept} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = '' }} />
    </div>
  )
}

// A book's cover picture: upload a photo/render of the cover on a plain light background — the
// background is removed in the browser (lib/coverCutout.ts) before it's uploaded.
function CoverImageField({ bookId, value, onChange }: { bookId: string; value?: string; onChange: (url: string | undefined) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState('')
  async function upload(file: File) {
    setError('')
    try {
      setStatus('Removing background…')
      const { cutOutCover } = await import('@/lib/coverCutout')
      const blob = await cutOutCover(file)
      setStatus('Uploading…')
      const r = ref(staffStorage, `badges/book-${bookId}/cover-${Date.now()}.webp`)
      await uploadBytes(r, blob, { contentType: 'image/webp' })
      onChange(await getDownloadURL(r))
    } catch (e) {
      console.error(e); setError('Couldn’t use that image')
    } finally { setStatus(null) }
  }
  return (
    <div className="w-[200px]">
      <div className="flex gap-1.5">
        <button type="button" onClick={() => input.current?.click()} disabled={status !== null}
          className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-slate-700 text-xs font-semibold text-slate-400 hover:text-ink disabled:opacity-60">
          {status ? <Loader2 size={13} className="animate-spin" /> : <ImageIcon size={13} />}
          {status ?? (value ? 'Replace cover image' : 'Cover image')}
        </button>
        {value && <button type="button" onClick={() => onChange(undefined)} title="Use the plain leather cover" className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:text-red-600 hover:bg-slate-800"><X size={14} /></button>}
      </div>
      <p className="text-[0.625rem] text-slate-500 mt-1 leading-snug">A picture of the cover on a plain light background — the background is removed for you.</p>
      {error && <div className="text-[0.6875rem] text-red-600 mt-1">{error}</div>}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = '' }} />
    </div>
  )
}

// ── Requirements: slots, each filled by owning any of its cards ────────────────────────────

function SlotsEditor({ game, slots, onChange }: { game: Game; slots: BadgeSlot[]; onChange: (s: BadgeSlot[]) => void }) {
  const update = (i: number, p: Partial<BadgeSlot>) => onChange(slots.map((s, j) => (j === i ? { ...s, ...p } : s)))
  // The Cardex picker: 'new' = each picked card becomes a slot; a number = add the picked cards
  // to that slot (more cards that fill it)
  const [picking, setPicking] = useState<'new' | number | null>(null)
  function addPicked(add: BadgeSlot[]) {
    if (picking === 'new' || picking === null) return onChange([...slots, ...add])
    const s = slots[picking]
    const cards = [...(s.cards ?? [])]
    const ids = [...s.cardIds]
    for (const c of add.flatMap((x) => x.cards ?? [])) if (!ids.includes(c.id)) { ids.push(c.id); cards.push(c) }
    update(picking, { cardIds: ids, cards, label: s.label || add[0]?.label || '' })
  }
  return (
    <div>
      <div className="flex items-center mb-1.5">
        <span className="field-label !mb-0">Requirements · {slots.length} {slots.length === 1 ? 'slot' : 'slots'}</span>
      </div>
      <button onClick={() => setPicking('new')} className="btn-primary !px-3 !py-1.5 !text-xs mb-2"><Plus size={13} />Pick from the Cardex</button>
      {picking !== null && (
        <CardexCardPicker
          game={game}
          title={picking === 'new' ? undefined : `Add cards to “${slots[picking]?.label || `slot ${picking + 1}`}”`}
          addLabel={picking === 'new' ? undefined : (n) => `Add ${n || ''} to this slot`}
          onAdd={addPicked}
          onClose={() => setPicking(null)}
        />
      )}
      <div className="flex flex-col gap-2">
        {slots.map((s, i) => (
          <div key={i} className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-[0.6875rem] font-bold text-slate-500 w-5">{i + 1}.</span>
              <input className="input-field !py-1 !text-sm" value={s.label} onChange={(e) => update(i, { label: e.target.value })} placeholder="Slot name, e.g. Lee Sin" />
              <button onClick={() => onChange(slots.filter((_, j) => j !== i))} title="Remove slot" className="w-8 h-8 shrink-0 flex items-center justify-center rounded-lg text-slate-500 hover:text-red-600 hover:bg-slate-800"><Trash2 size={14} /></button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 mb-2">
              {s.cardIds.map((id, k) => {
                const info = s.cards?.find((c) => c.id === id)
                return (
                  <span key={id} className="contents">
                  {k > 0 && <span className="text-[0.625rem] font-bold uppercase text-slate-500">or</span>}
                  <span className="flex items-center gap-1.5 pl-1 pr-1.5 py-1 rounded-lg bg-slate-800 text-xs text-ink">
                    {info?.imageUrl
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={info.imageUrl} alt="" className="w-5 h-7 object-cover rounded-sm" />
                      : <span className="w-5 h-7 rounded-sm bg-slate-700" />}
                    <span className="max-w-[160px] truncate">{info ? `${info.name}${info.number ? ` #${info.number}` : ''}` : id}</span>
                    <button onClick={() => update(i, { cardIds: s.cardIds.filter((x) => x !== id), cards: s.cards?.filter((c) => c.id !== id) })} className="text-slate-500 hover:text-red-600"><X size={12} /></button>
                  </span>
                  </span>
                )
              })}
              {!s.cardIds.length && <span className="text-[0.6875rem] text-amber-700">No cards yet — search below.</span>}
              <button onClick={() => setPicking(i)} title="Pick more cards from the Cardex that also fill this slot"
                className="flex items-center gap-1 px-2 py-1 rounded-lg border border-dashed border-slate-700 text-[0.6875rem] font-semibold text-slate-400 hover:text-ink">
                <Plus size={11} />Add cards
              </button>
            </div>
            <CardSearch game={game} exclude={s.cardIds} placeholder="Or search for a card to add to this slot" onPick={(c) => update(i, { cardIds: [...s.cardIds, c.id], cards: [...(s.cards ?? []), c] })} />
          </div>
        ))}
      </div>
      <button onClick={() => onChange([...slots, { label: '', cardIds: [], cards: [] }])} className="mt-2 flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-slate-700 text-xs font-semibold text-slate-400 hover:text-ink">
        <Plus size={13} />Add slot
      </button>
    </div>
  )
}

function CardSearch({ game, exclude, onPick, placeholder }: { game: Game; exclude: string[]; onPick: (c: SlotCard) => void; placeholder?: string }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<SlotCard[]>([])
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return }
    let live = true
    setLoading(true)
    const t = setTimeout(() => {
      fetch(`/api/admin/catalog/search?game=${game}&q=${encodeURIComponent(q)}`)
        .then((r) => r.json())
        .then((rows: SlotCard[]) => { if (live) setResults(Array.isArray(rows) ? rows.slice(0, 12) : []) })
        .catch(() => { if (live) setResults([]) })
        .finally(() => { if (live) setLoading(false) })
    }, 250)
    return () => { live = false; clearTimeout(t) }
  }, [q, game])
  return (
    <div>
      <div className="relative">
        <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
        <input className="input-field !py-1.5 !pl-7 !text-xs" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder ?? `Add a card — search ${GAME_LABELS[game]} by name or number`} />
        {loading && <Loader2 size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 animate-spin text-slate-500" />}
      </div>
      {results.length > 0 && (
        <div className="mt-1.5 max-h-56 overflow-y-auto rounded-lg border border-slate-800 divide-y divide-slate-800">
          {results.map((c) => {
            const added = exclude.includes(c.id)
            return (
              <button key={c.id} disabled={added} onClick={() => onPick({ id: c.id, name: c.name, setName: c.setName, number: c.number, imageUrl: c.imageUrl })}
                className="w-full flex items-center gap-2 px-2 py-1.5 text-left hover:bg-slate-800/60 disabled:opacity-50">
                {c.imageUrl
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={c.imageUrl} alt="" className="w-6 h-8 object-cover rounded-sm" />
                  : <span className="w-6 h-8 rounded-sm bg-slate-700" />}
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold text-ink truncate">{c.name}</span>
                  <span className="block text-[0.625rem] text-slate-500 truncate">{c.setName} · #{c.number} · <code>{c.id}</code></span>
                </span>
                {added ? <Check size={13} className="text-emerald-600" /> : <Plus size={13} className="text-slate-500" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ── Book editor ─────────────────────────────────────────────────────────────────────────────

function SetEditor({ catalog, initial, onClose, onSave }: {
  catalog: BadgeCatalog
  initial: BadgeSet
  onClose: () => void
  onSave: (s: BadgeSet, originalId: string) => Promise<void>
}) {
  const isNew = !initial.id
  const [s, setS] = useState<BadgeSet>(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const id = isNew ? badgeSlug(s.name) : s.id
  const patch = (p: Partial<BadgeSet>) => setS((x) => ({ ...x, ...p }))
  const color = (k: keyof BadgeSet['cover'], v: string) => setS((x) => ({ ...x, cover: { ...x.cover, [k]: v } }))

  async function save() {
    setError('')
    if (!s.name.trim()) return setError('Give the book a name.')
    if (isNew && catalog.sets.some((x) => x.id === id)) return setError(`A book with the id "${id}" already exists.`)
    setSaving(true)
    try {
      await onSave({ ...s, id, name: s.name.trim(), monogram: (s.monogram || s.name.trim()[0] || '?').toUpperCase().slice(0, 3) }, initial.id)
    } catch { setError('Couldn’t save.') } finally { setSaving(false) }
  }

  return (
    <Modal
      title={isNew ? 'New pin book' : `Edit · ${initial.name}`}
      onClose={onClose}
      footer={<>
        {error && <span className="text-xs text-red-600 mr-2">{error}</span>}
        <button onClick={onClose} className="btn-secondary">Cancel</button>
        <button onClick={save} disabled={saving} className="btn-primary disabled:opacity-60">{saving ? <Loader2 size={15} className="animate-spin" /> : <BookOpen size={15} />}Save book</button>
      </>}
    >
      <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_200px]">
        <div className="flex flex-col gap-4">
          <Field label="Name" hint={isNew ? `id: ${id || '—'}` : `id: ${s.id}`}>
            <input className="input-field" value={s.name} onChange={(e) => patch({ name: e.target.value })} placeholder="Riftbound" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Small line above the name"><input className="input-field" value={s.subtitle} onChange={(e) => patch({ subtitle: e.target.value })} /></Field>
            {!s.coverImage && <Field label="Monogram" hint="Shown on the cover until it has badges."><input className="input-field" maxLength={3} value={s.monogram} onChange={(e) => patch({ monogram: e.target.value })} placeholder="R" /></Field>}
          </div>
          <Field label="Collection" hint="Which shelf the book is on (the Badges page's dropdown). Leave empty for Haven Badges.">
            <input
              className="input-field"
              list="badge-collections"
              value={s.collection ?? ''}
              onChange={(e) => patch({ collection: e.target.value || undefined })}
              placeholder={HAVEN_COLLECTION}
            />
            <datalist id="badge-collections">
              {badgeCollections(catalog.sets).map((c) => <option key={c} value={c} />)}
            </datalist>
          </Field>
          <Field label="Game" hint="Card searches for this book's badges use this game.">
            <select className="input-field" value={s.game} onChange={(e) => patch({ game: e.target.value as Game })}>
              {GAMES.map((g) => <option key={g} value={g}>{GAME_LABELS[g]}</option>)}
            </select>
          </Field>
          {/* With a cover picture these only tint the chapter tabs, the shelf's progress bar and the
              small title line; without one they're the leather cover itself */}
          {s.coverImage && <p className="text-[0.6875rem] text-slate-500 -mb-2">Book colours — for the chapter tabs, the progress bar under the book and the small title line.</p>}
          <div className="grid grid-cols-3 gap-3">
            {(['from', 'to', 'accent'] as const).map((k) => (
              <Field key={k} label={k === 'from' ? (s.coverImage ? 'Tabs (light)' : 'Leather (light)') : k === 'to' ? (s.coverImage ? 'Tabs (dark)' : 'Leather (dark)') : 'Gold accent'}>
                <input type="color" className="w-full h-10 rounded-lg border border-slate-800 bg-transparent cursor-pointer" value={s.cover[k]} onChange={(e) => color(k, e.target.value)} />
              </Field>
            ))}
          </div>
        </div>
        <div className="flex flex-col items-center gap-3">
          <div className="relative w-[200px] aspect-[0.71]"><BookCover set={{ ...s, id: id || 'preview', name: s.name || 'Book name' }} badges={null} /></div>
          <CoverImageField bookId={id || 'new'} value={s.coverImage} onChange={(coverImage) => patch({ coverImage })} />
        </div>
      </div>
    </Modal>
  )
}
