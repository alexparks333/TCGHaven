'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, ChevronDown, Clock, Flag, ImageIcon, Loader2, LifeBuoy, SearchX, Send } from 'lucide-react'
import { cn } from '@/lib/utils'
import { db } from '@/lib/firebase/config'
import {
  loadMySupportRequests, loadSupportMessages, replyToTicket, ticketNumber,
  SUPPORT_LIMITS, ticketLabel, reportReasonLabel, type SupportMessage, type SupportRequest,
} from '@/lib/support'

// The support page's "Your tickets" (2026-12-04): the collector's own reports, split Pending / Completed
// by a toggle. Open one to read the whole conversation — what they sent, every reply from the team — and
// answer on it (app/api/support/reply: saved on the ticket, emailed to support@, reopens a completed one).
// "New reply" until they open it (remembered on this device). ?ticket=<id> (the reply email's link)
// opens that ticket. docs/support.md

type Tab = 'pending' | 'completed'

const topicLabel = (r: SupportRequest) => ticketLabel(r)
const ms = (r: SupportRequest) => r.createdAt?.toMillis?.() ?? Date.now()
const dateOf = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const stamp = (t: number) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const gist = (r: SupportRequest) =>
  r.kind === 'missing-card' ? [r.cardName, r.number, r.setName].filter(Boolean).join(' · ') || r.message
  : r.kind === 'report' ? `${reportReasonLabel(r.reason)}${r.message ? ` — ${r.message}` : ''}` : r.message
const activity = (r: SupportRequest) => Math.max(ms(r), r.lastAt ?? 0)

// Which team replies this device has seen: { ticketId: lastAt }
const SEEN_KEY = 'tcghaven.support.seen'
function readSeen(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '{}') } catch { return {} }
}
function writeSeen(seen: Record<string, number>) {
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)) } catch { /* private window */ }
}

/** `refresh` changes after a new report is sent, so it shows up at once */
export function MyTickets({ uid, refresh }: { uid: string; refresh?: string }) {
  const [rows, setRows] = useState<SupportRequest[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [tab, setTab] = useState<Tab>('pending')
  const [open, setOpen] = useState<string | null>(null)
  const [seen, setSeen] = useState<Record<string, number>>({})
  const linked = useRef<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await loadMySupportRequests(db, uid)
      setRows(r.sort((a, b) => activity(b) - activity(a)))
      setFailed(false)
    } catch (e) {
      console.error(e); setFailed(true); setRows((x) => x ?? [])
    }
  }, [uid])

  useEffect(() => { setSeen(readSeen()); linked.current = new URLSearchParams(window.location.search).get('ticket') }, [])
  useEffect(() => { void load() }, [load, refresh])

  // Opened from the reply email (?ticket=…): show that ticket, on its tab, scrolled to
  useEffect(() => {
    const id = linked.current
    if (!id || !rows) return
    const r = rows.find((x) => x.id === id)
    linked.current = null
    if (!r) return
    setTab(r.status === 'done' ? 'completed' : 'pending')
    setOpen(id)
    setTimeout(() => document.getElementById(`ticket-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150)
  }, [rows])

  const isNew = (r: SupportRequest) => r.lastFrom === 'team' && (r.lastAt ?? 0) > (seen[r.id] ?? 0)
  function toggle(r: SupportRequest) {
    const next = open === r.id ? null : r.id
    setOpen(next)
    if (next && r.lastAt) {
      const s = { ...readSeen(), [r.id]: r.lastAt }
      writeSeen(s); setSeen(s)
    }
  }

  if (rows && !rows.length && !failed) return null
  const pending = (rows ?? []).filter((r) => r.status !== 'done')
  const completed = (rows ?? []).filter((r) => r.status === 'done')
  const shown = tab === 'pending' ? pending : completed
  const newCount = pending.filter(isNew).length

  return (
    <section className="mt-10" aria-labelledby="your-tickets">
      <div className="flex items-end justify-between gap-3 flex-wrap mb-3">
        <div>
          <h2 id="your-tickets" className="text-lg font-bold text-ink">Your tickets</h2>
          <p className="text-xs text-slate-500 mt-0.5">Everything you’ve sent us, and our replies.</p>
        </div>
        <div className="flex items-center rounded-full border border-slate-700 bg-slate-900 p-1" role="tablist">
          {([['pending', 'Pending', pending.length, Clock], ['completed', 'Completed', completed.length, CheckCircle2]] as const).map(([v, l, n, Icon]) => (
            <button key={v} role="tab" aria-selected={tab === v} onClick={() => { setTab(v); setOpen(null) }}
              className={cn('relative flex items-center gap-1.5 text-sm font-semibold px-4 py-1.5 rounded-full transition-colors',
                tab === v ? 'bg-slate-800 text-ink shadow-sm' : 'text-slate-500 hover:text-ink')}>
              <Icon size={14} />{l}
              <span className={cn('text-[0.6875rem] font-bold min-w-[1.25rem] px-1.5 rounded-full', tab === v ? 'bg-slate-700 text-ink' : 'bg-slate-800 text-slate-500')}>{n}</span>
              {v === 'pending' && newCount > 0 && <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-violet-600 ring-2 ring-slate-900" aria-label={`${newCount} new`} />}
            </button>
          ))}
        </div>
      </div>

      {!rows ? (
        <div className="card-glass py-10 flex justify-center"><Loader2 size={18} className="animate-spin text-slate-500" /></div>
      ) : failed ? (
        <div className="card-glass py-8 text-center text-sm text-slate-500">Couldn’t load your tickets — try again later.</div>
      ) : shown.length === 0 ? (
        <div className="card-glass py-10 text-center text-sm text-slate-500">
          {tab === 'pending' ? 'Nothing pending — every ticket is completed.' : 'No completed tickets yet.'}
        </div>
      ) : (
        <div className="space-y-3">
          {shown.map((r) => (
            <TicketCard key={r.id} r={r} expanded={open === r.id} isNew={isNew(r)} onToggle={() => toggle(r)}
              onReplied={async (reopened) => { await load(); if (reopened) setTab('pending') }} />
          ))}
        </div>
      )}
    </section>
  )
}

function StatusPill({ r }: { r: SupportRequest }) {
  const done = r.status === 'done'
  const waiting = !done && r.lastFrom === 'team'
  return (
    <span className={cn('inline-flex items-center gap-1 shrink-0 text-[0.6875rem] font-bold uppercase tracking-wide px-2.5 py-1 rounded-full',
      done ? 'bg-emerald-600/15 text-emerald-700' : waiting ? 'bg-violet-600/15 text-violet-700' : 'bg-amber-500/15 text-amber-700')}>
      {done ? <CheckCircle2 size={12} /> : <Clock size={12} />}
      {done ? 'Completed' : waiting ? 'Replied' : 'Pending'}
    </span>
  )
}

function TicketCard({ r, expanded, isNew, onToggle, onReplied }: {
  r: SupportRequest; expanded: boolean; isNew: boolean; onToggle: () => void; onReplied: (reopened: boolean) => Promise<void>
}) {
  const Icon = r.kind === 'missing-card' ? SearchX : r.kind === 'report' ? Flag : LifeBuoy
  const replies = r.replyCount ?? 0
  return (
    <div id={`ticket-${r.id}`} className={cn('card-glass overflow-hidden scroll-mt-20 transition-shadow', expanded && 'ring-1 ring-slate-600')}>
      <button onClick={onToggle} aria-expanded={expanded} className="w-full text-left px-4 py-3.5 flex items-center gap-3 hover:bg-slate-900/40 transition-colors">
        <div className="w-9 h-9 rounded-xl bg-slate-800 flex items-center justify-center shrink-0"><Icon size={17} className="text-slate-400" /></div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-sm font-bold text-ink">{ticketNumber(r.id)}</span>
            <span className="text-xs text-slate-500">{topicLabel(r)} · opened {dateOf(ms(r))}</span>
            {isNew && <span className="text-[0.625rem] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-violet-600 text-white">New reply</span>}
          </div>
          <p className="text-sm text-slate-400 truncate mt-0.5">{gist(r) || '(no details)'}</p>
        </div>
        {replies > 0 && <span className="hidden sm:inline text-xs text-slate-500 shrink-0">{replies} repl{replies === 1 ? 'y' : 'ies'}</span>}
        <StatusPill r={r} />
        <ChevronDown size={16} className={cn('text-slate-500 shrink-0 transition-transform', expanded && 'rotate-180')} />
      </button>
      {expanded && <Thread r={r} onReplied={onReplied} />}
    </div>
  )
}

function Bubble({ team, name, at, children }: { team: boolean; name: string; at?: number; children: React.ReactNode }) {
  return (
    <div className={cn('flex gap-2.5', !team && 'flex-row-reverse')}>
      <div className={cn('w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-[0.6875rem] font-bold',
        team ? 'bg-violet-600 text-white' : 'bg-slate-700 text-ink')}>
        {team ? 'TH' : (name.trim()[0] || 'Y').toUpperCase()}
      </div>
      <div className={cn('max-w-[85%] min-w-0', !team && 'text-right')}>
        <div className="text-[0.6875rem] text-slate-500 mb-1">
          <span className="font-semibold text-slate-400">{team ? 'TCG Haven Team' : 'You'}</span>{at ? ` · ${stamp(at)}` : ''}
        </div>
        <div className={cn('inline-block text-left rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap break-words',
          team ? 'bg-violet-600/10 border border-violet-600/20 text-ink rounded-tl-sm' : 'bg-slate-800 text-ink rounded-tr-sm')}>
          {children}
        </div>
      </div>
    </div>
  )
}

function Thread({ r, onReplied }: { r: SupportRequest; onReplied: (reopened: boolean) => Promise<void> }) {
  const [msgs, setMsgs] = useState<SupportMessage[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const done = r.status === 'done'

  const load = useCallback(() => {
    loadSupportMessages(db, r.id).then(setMsgs).catch((e) => { console.error(e); setFailed(true); setMsgs([]) })
  }, [r.id])
  useEffect(() => { load() }, [load, r.replyCount])

  async function send() {
    if (!text.trim()) return
    setSending(true); setError('')
    try {
      await replyToTicket(r.id, text, 'collector')
      setText('')
      load()
      await onReplied(done)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="border-t border-slate-800 bg-slate-950/30">
      <div className="px-4 py-4 space-y-4">
        <Bubble team={false} name={r.name} at={ms(r)}>
          {r.kind === 'missing-card' && (r.cardName || r.setName) && (
            <div className="font-semibold mb-1">{[r.cardName, r.number, r.setName].filter(Boolean).join(' · ')}</div>
          )}
          {r.message || <span className="text-slate-500">(no message)</span>}
          {!!r.photos?.length && (
            <div className="mt-2 flex items-center gap-1 text-xs text-slate-500"><ImageIcon size={12} />{r.photos.length} picture{r.photos.length === 1 ? '' : 's'} attached</div>
          )}
        </Bubble>

        {msgs === null ? (
          <div className="flex justify-center py-2"><Loader2 size={16} className="animate-spin text-slate-500" /></div>
        ) : failed ? (
          <p className="text-xs text-slate-500 text-center">Couldn’t load the replies.</p>
        ) : msgs.length === 0 ? (
          <p className="text-xs text-slate-500 text-center">No reply yet — we’ll answer here and by email at <span className="text-ink">{r.email}</span>.</p>
        ) : (
          msgs.map((m) => (
            <Bubble key={m.id} team={m.from === 'team'} name={m.name} at={m.createdAt?.toMillis?.()}>{m.body}</Bubble>
          ))
        )}

        {done && (
          <div className="flex items-center gap-2 justify-center text-xs text-emerald-700">
            <CheckCircle2 size={14} />Completed — reply below if you still need help, and it opens again.
          </div>
        )}
      </div>

      <form onSubmit={(e) => { e.preventDefault(); void send() }} className="border-t border-slate-800 px-4 py-3 flex items-end gap-2">
        <textarea
          value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={SUPPORT_LIMITS.message}
          placeholder={done ? 'Still need help? Reply to reopen this ticket…' : 'Add a reply…'}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send() } }}
          className="flex-1 resize-y min-h-[2.75rem] bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-sm text-ink placeholder-slate-500 focus:outline-none focus:border-violet-600"
        />
        <button type="submit" disabled={!text.trim() || sending} className="btn-primary disabled:opacity-50 shrink-0">
          {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}Send
        </button>
      </form>
      {error && <p className="px-4 pb-3 text-xs text-red-600">{error}</p>}
    </div>
  )
}
