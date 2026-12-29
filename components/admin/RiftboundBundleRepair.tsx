'use client'

import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react'
import { adminFetch } from '@/lib/firebase/authFetch'
import { StaffModal } from '@/components/admin/StaffModal'
import type { BundleRepairPlan } from '@/lib/api/riftboundBundleRepair'

// Admin Catalog → Riftbound → "Fix Bundles" (lib/api/riftboundBundleRepair.ts): shows each
// "Bundles" duplicate and the original card it merges into, with the price change, then applies it.
export function RiftboundBundleRepair({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [plan, setPlan] = useState<BundleRepairPlan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)

  useEffect(() => {
    adminFetch('/api/admin/catalog/riftbound-bundles')
      .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`); setPlan(d) })
      .catch((e) => setError((e as Error).message))
  }, [])

  async function apply() {
    setBusy(true)
    setError(null)
    try {
      const r = await adminFetch('/api/admin/catalog/riftbound-bundles', { method: 'POST' })
      const d = await r.json().catch(() => ({ error: `The server didn't answer properly (HTTP ${r.status})` }))
      if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`)
      setDone(`Done — ${d.merged} duplicate${d.merged === 1 ? '' : 's'} merged. The Bundles set is gone, and the original cards are priced live from TCGplayer again. Collectors who logged a duplicate are moved over the next time they open the app.`)
      onDone()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const bySet = new Map<string, BundleRepairPlan['pairs']>()
  for (const p of plan?.pairs ?? []) bySet.set(p.keepSet, [...(bySet.get(p.keepSet) ?? []), p])
  const money = (n: number) => (n > 0 ? `$${n.toFixed(2)}` : '—')

  return (
    <StaffModal onClose={onClose} className="max-w-2xl">
      <div className="p-5 space-y-4 text-sm">
        <div>
          <h2 className="text-lg font-bold text-ink">Fix the Bundles set</h2>
          <p className="text-slate-500 mt-1">
            TCGplayer moved the T1, K/DA, Worlds Bundle and Secret Garden cards into one new group, so the sync made a
            &ldquo;Bundles&rdquo; set of duplicates and your original cards stopped getting prices. This keeps your originals as
            the one card each — priced live again — and merges every duplicate into its original. Nothing is deleted.
          </p>
        </div>
        {error && <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-100/60 px-3 py-2 font-medium text-red-800"><AlertCircle size={16} className="shrink-0 mt-0.5" /> <span>{error}</span></div>}
        {done && <div className="flex items-start gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 font-medium text-emerald-800"><CheckCircle2 size={16} className="shrink-0 mt-0.5" /> <span>{done}</span></div>}
        {!plan && !error && <div className="flex items-center gap-2 text-slate-500"><Loader2 size={16} className="animate-spin" /> Working out the plan…</div>}
        {plan && !done && (
          <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-1">
            {Array.from(bySet).map(([set, pairs]) => (
              <div key={set}>
                <div className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1">{set} · {pairs.length}</div>
                <ul className="space-y-0.5 text-xs">
                  {pairs.map((p) => (
                    <li key={p.dupId} className="flex justify-between gap-3">
                      <span className="text-ink">{p.keepName}</span>
                      <span className="text-slate-500 whitespace-nowrap">{money(p.oldPrice)} → <span className="font-semibold text-ink">{money(p.newPrice || p.oldPrice)}</span></span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {plan.unmatched.length > 0 && <div className="text-xs text-red-700">No original found for: {plan.unmatched.map((u) => u.name).join(', ')} — nothing will be changed until that&apos;s sorted.</div>}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="px-3 py-2 rounded-lg text-slate-500 hover:text-ink">{done ? 'Close' : 'Cancel'}</button>
          {plan && !done && plan.pairs.length > 0 && !plan.unmatched.length && (
            <button onClick={apply} disabled={busy} className="px-4 py-2 rounded-lg font-semibold bg-violet-600 text-white disabled:opacity-50 flex items-center gap-1.5">
              {busy && <Loader2 size={14} className="animate-spin" />} Merge {plan.pairs.length} duplicates
            </button>
          )}
        </div>
      </div>
    </StaffModal>
  )
}
