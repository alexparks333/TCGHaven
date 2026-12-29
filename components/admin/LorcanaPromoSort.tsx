'use client'

import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, ChevronDown, ChevronRight, Loader2 } from 'lucide-react'
import { adminFetch } from '@/lib/firebase/authFetch'
import { StaffModal } from '@/components/admin/StaffModal'
import type { PromoSortPlan } from '@/lib/api/lorcanaPromoSort'

// Admin Catalog → Lorcana → "Sort promos" (lib/api/lorcanaPromoSort.ts): shows the plan — where every
// promo card goes and how the Cardex categories end up — then applies it in one click. Running it
// again later only files promos that arrived since.
export function LorcanaPromoSort({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [plan, setPlan] = useState<PromoSortPlan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    adminFetch('/api/admin/catalog/lorcana-promos')
      .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`); setPlan(d) })
      .catch((e) => setError((e as Error).message))
  }, [])

  async function apply() {
    setBusy(true)
    setError(null)
    try {
      const r = await adminFetch('/api/admin/catalog/lorcana-promos', { method: 'POST' })
      const d = await r.json().catch(() => ({ error: `The server didn't answer properly (HTTP ${r.status})` }))
      if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`)
      setDone(`Done — ${d.moved} card${d.moved === 1 ? '' : 's'} sorted into their sets, and the Cardex categories are tidy.`)
      onDone()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const movesTo = (set: string) => (plan?.moves ?? []).filter((m) => m.to === set)

  return (
    <StaffModal onClose={onClose} className="max-w-2xl">
      <div className="p-5 space-y-4 text-sm">
        <div>
          <h2 className="text-lg font-bold text-ink">Sort Lorcana promos</h2>
          <p className="text-slate-500 mt-1">
            Puts each promo card in its real series and tidies the Cardex into four categories. Every card keeps its
            name, number and photo — only the set it&apos;s filed under changes, and syncs keep it there.
          </p>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-100/60 px-3 py-2 font-medium text-red-800">
            <AlertCircle size={16} className="shrink-0 mt-0.5" /> <span>{error}</span>
          </div>
        )}
        {done && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 font-medium text-emerald-800">
            <CheckCircle2 size={16} className="shrink-0 mt-0.5" /> <span>{done}</span>
          </div>
        )}
        {!plan && !error && <div className="flex items-center gap-2 text-slate-500"><Loader2 size={16} className="animate-spin" /> Working out the plan…</div>}

        {plan && !done && (
          <>
            <div className="rounded-xl bg-violet-50 border border-violet-200 px-3 py-2 text-violet-900 font-medium">
              {plan.moves.length === 0 ? 'Everything is already sorted — nothing to move.' : `${plan.moves.length} card${plan.moves.length === 1 ? '' : 's'} will move. Here's how the Cardex will look:`}
            </div>
            <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-1">
              {plan.layout.map((g) => (
                <div key={g.category}>
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1">{g.category}</div>
                  <ul className="space-y-0.5">
                    {g.sets.map((s) => {
                      const incoming = movesTo(s.name)
                      return (
                        <li key={s.name}>
                          <button
                            className="flex w-full items-center gap-1.5 text-left hover:text-ink disabled:cursor-default"
                            disabled={!incoming.length}
                            onClick={() => setOpen((o) => (o === s.name ? null : s.name))}
                          >
                            {incoming.length ? (open === s.name ? <ChevronDown size={13} /> : <ChevronRight size={13} />) : <span className="w-[13px]" />}
                            <span className="text-ink">{s.label ?? s.name}</span>
                            {s.isNew && <span className="text-[0.625rem] font-bold px-1.5 py-0.5 rounded-full bg-violet-600 text-white">NEW</span>}
                            <span className="text-slate-400">· {s.cards} card{s.cards === 1 ? '' : 's'}</span>
                            {incoming.length > 0 && <span className="text-violet-700 font-semibold">+{incoming.length}</span>}
                          </button>
                          {open === s.name && (
                            <ul className="ml-6 mt-1 mb-2 text-xs text-slate-600 space-y-0.5">
                              {incoming.map((m) => <li key={m.id}>#{m.number || '—'} {m.name} <span className="text-slate-400">— {m.why}</span></li>)}
                            </ul>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
              {plan.kept.length > 0 && (
                <div className="text-xs text-slate-500">
                  <div className="font-bold uppercase tracking-wide mb-1">Left where they are ({plan.kept.length})</div>
                  <ul className="space-y-0.5">
                    {plan.kept.map((k) => <li key={k.id}>#{k.number || '—'} {k.name} ({k.setName}) — {k.why}</li>)}
                  </ul>
                </div>
              )}
            </div>
          </>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="px-3 py-2 rounded-lg text-slate-500 hover:text-ink">{done ? 'Close' : 'Cancel'}</button>
          {plan && !done && plan.moves.length > 0 && (
            <button onClick={apply} disabled={busy} className="px-4 py-2 rounded-lg font-semibold bg-violet-600 text-white disabled:opacity-50 flex items-center gap-1.5">
              {busy && <Loader2 size={14} className="animate-spin" />} Sort {plan.moves.length} cards
            </button>
          )}
        </div>
      </div>
    </StaffModal>
  )
}
