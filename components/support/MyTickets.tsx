'use client'

import { useEffect, useState } from 'react'
import { ChevronDown, Loader2, SearchX, LifeBuoy } from 'lucide-react'
import { cn } from '@/lib/utils'
import { db } from '@/lib/firebase/config'
import { loadMySupportRequests, ticketNumber, SUPPORT_TOPICS, type SupportRequest } from '@/lib/support'

// The support page's "Your tickets": the collector's own reports, newest first, Pending (open) or
// Completed (done — staff mark it in the Support tab). Tap one to see what was sent. docs/support.md

const topicLabel = (r: SupportRequest) =>
  r.kind === 'missing-card' ? 'Missing card' : SUPPORT_TOPICS.find((t) => t.id === r.topic)?.label ?? 'Help'
const when = (r: SupportRequest) =>
  r.createdAt?.toDate?.().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) ?? 'Just now'
const gist = (r: SupportRequest) =>
  r.kind === 'missing-card' ? [r.cardName, r.number, r.setName].filter(Boolean).join(' · ') || r.message : r.message

/** `refresh` changes after a new report is sent, so it shows up at once */
export function MyTickets({ uid, refresh }: { uid: string; refresh?: string }) {
  const [rows, setRows] = useState<SupportRequest[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    setFailed(false)
    loadMySupportRequests(db, uid)
      .then((r) => { if (live) setRows(r) })
      .catch((e) => { console.error(e); if (live) { setFailed(true); setRows([]) } })
    return () => { live = false }
  }, [uid, refresh])

  if (rows && !rows.length && !failed) return null

  return (
    <section className="mt-8">
      <h2 className="text-sm font-bold text-ink mb-3">Your tickets</h2>
      {!rows ? (
        <div className="py-6 flex justify-center"><Loader2 size={18} className="animate-spin text-slate-500" /></div>
      ) : failed ? (
        <p className="text-xs text-slate-500">Couldn’t load your tickets — try again later.</p>
      ) : (
        <div className="card-glass divide-y divide-slate-800">
          {rows.map((r) => {
            const done = r.status === 'done'
            const expanded = open === r.id
            const Icon = r.kind === 'missing-card' ? SearchX : LifeBuoy
            return (
              <div key={r.id}>
                <button
                  onClick={() => setOpen(expanded ? null : r.id)}
                  aria-expanded={expanded}
                  className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-slate-900/50 transition-colors"
                >
                  <Icon size={16} className="text-slate-500 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-semibold text-ink">{ticketNumber(r.id)}</span>
                      <span className="text-xs text-slate-500">{topicLabel(r)} · {when(r)}</span>
                    </div>
                    {!expanded && <p className="text-sm text-slate-400 truncate mt-0.5">{gist(r) || '(no details)'}</p>}
                  </div>
                  <span className={cn('shrink-0 text-[0.6875rem] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full',
                    done ? 'bg-emerald-600/15 text-emerald-700' : 'bg-amber-500/15 text-amber-700')}>
                    {done ? 'Completed' : 'Pending'}
                  </span>
                  <ChevronDown size={15} className={cn('text-slate-500 shrink-0 transition-transform', expanded && 'rotate-180')} />
                </button>
                {expanded && (
                  <div className="px-4 pb-4 pl-11 text-sm">
                    {r.kind === 'missing-card' && (r.cardName || r.setName) && (
                      <p className="text-ink font-semibold">{[r.cardName, r.number, r.setName].filter(Boolean).join(' · ')}</p>
                    )}
                    {r.message && <p className="text-slate-400 whitespace-pre-wrap break-words mt-1">{r.message}</p>}
                    {!!r.photos?.length && <p className="text-xs text-slate-500 mt-2">{r.photos.length} picture{r.photos.length === 1 ? '' : 's'} attached</p>}
                    <p className="text-xs text-slate-500 mt-2">
                      {done ? 'We’ve finished with this one. Still need help? Send another above, or reply to our email.' : `We’re reviewing it — we’ll reply to ${r.email}.`}
                    </p>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
