'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, ExternalLink, Flag, Loader2, Mail, MessageSquare, RefreshCw, RotateCcw, SearchX, LifeBuoy, Send, Smartphone, Monitor, UserCog } from 'lucide-react'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import { staffDb } from '@/lib/firebase/staff'
import { GAME_LABELS } from '@/lib/types'
import { loadSupportMessages, loadSupportRequests, replyToTicket, setSupportStatus, supportPhotoUrl, ticketNumber, ticketLabel, reportReasonLabel, SUPPORT_LIMITS, type SupportMessage, type SupportRequest, type SupportStatus } from '@/lib/support'

// The staff portal's Support tab: what collectors sent from /support (lib/support.ts) — missing
// cards to add to the catalog, and help / bug reports to answer. Answer in the conversation under each
// one (app/api/support/reply — saved on the ticket, shown on the collector's /support, emailed to them);
// "Send & complete" closes it in the same step. Newest activity first. docs/support.md

type Show = 'open' | 'done' | 'all'
type Kind = 'all' | 'missing-card' | 'general' | 'report'

const when = (r: SupportRequest) => r.createdAt?.toDate?.().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) ?? 'just now'

export function SupportInbox() {
  const [rows, setRows] = useState<SupportRequest[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [show, setShow] = useState<Show>('open')
  const [kind, setKind] = useState<Kind>('all')
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(() => {
    setError(null)
    loadSupportRequests(staffDb).then(setRows).catch((e) => { console.error(e); setError('Couldn’t load support reports.'); setRows([]) })
  }, [])
  useEffect(() => { load() }, [load])

  async function mark(r: SupportRequest, status: SupportStatus) {
    setBusy(r.id)
    try {
      await setSupportStatus(staffDb, r.id, status)
      setRows((rs) => rs?.map((x) => (x.id === r.id ? { ...x, status } : x)) ?? rs)
    } catch (e) {
      console.error(e)
      setError('Couldn’t update that report.')
    } finally {
      setBusy(null)
    }
  }

  const shown = useMemo(() => (rows ?? []).filter((r) =>
    (show === 'all' || r.status === show) && (kind === 'all' || r.kind === kind))
    .sort((a, b) => Math.max(b.lastAt ?? 0, b.createdAt?.toMillis?.() ?? 0) - Math.max(a.lastAt ?? 0, a.createdAt?.toMillis?.() ?? 0)), [rows, show, kind])
  const openCount = (rows ?? []).filter((r) => r.status === 'open').length

  const pill = (on: boolean) => cn('text-xs font-medium px-3 py-1 rounded-full transition-colors', on ? 'bg-slate-800 text-ink' : 'text-slate-500 hover:text-ink')

  return (
    <div>
      <div className="mb-5 flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-ink">Support</h1>
          <p className="text-slate-400 text-sm mt-0.5">Missing cards and help requests from /support{rows ? ` · ${openCount} open` : ''}.</p>
        </div>
        <button onClick={load} className="btn-secondary"><RefreshCw size={14} />Refresh</button>
      </div>

      <div className="flex items-center gap-3 flex-wrap mb-4">
        <div className="flex items-center rounded-full border border-slate-700 p-0.5">
          {([['open', 'Open'], ['done', 'Done'], ['all', 'All']] as const).map(([v, l]) => <button key={v} onClick={() => setShow(v)} className={pill(show === v)}>{l}</button>)}
        </div>
        <div className="flex items-center rounded-full border border-slate-700 p-0.5">
          {([['all', 'Everything'], ['missing-card', 'Missing cards'], ['general', 'Help'], ['report', 'Reports']] as const).map(([v, l]) => <button key={v} onClick={() => setKind(v)} className={pill(kind === v)}>{l}</button>)}
        </div>
      </div>

      {error && <p className="text-sm text-red-600 mb-3">{error}</p>}
      {rows === null ? (
        <div className="py-16 flex justify-center"><Loader2 className="animate-spin text-slate-500" /></div>
      ) : shown.length === 0 ? (
        <div className="card-glass py-14 text-center text-sm text-slate-500">Nothing here{show === 'open' ? ' — all caught up' : ''}.</div>
      ) : (
        <div className="space-y-3">
          {shown.map((r) => {
            const missing = r.kind === 'missing-card'
            const report = r.kind === 'report'
            const subject = encodeURIComponent(missing ? `Your missing card report ${ticketNumber(r.id)}: ${r.cardName ?? ''}` : `Re: ${ticketLabel(r)} ${ticketNumber(r.id)} — TCGHaven support`)
            return (
              <div key={r.id} className={cn('card-glass p-4', r.status === 'done' && 'opacity-60')}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={cn('inline-flex items-center gap-1 text-[0.6875rem] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full', missing ? 'bg-amber-500/15 text-amber-700' : report ? 'bg-red-600/15 text-red-700' : 'bg-violet-600/15 text-violet-700')}>
                        {missing ? <SearchX size={11} /> : report ? <Flag size={11} /> : <LifeBuoy size={11} />}{ticketLabel(r)}
                      </span>
                      {r.status === 'done' && <span className="text-[0.6875rem] font-bold uppercase tracking-wide text-emerald-700">Done</span>}
                      {r.status !== 'done' && r.lastFrom === 'collector' && <span className="text-[0.6875rem] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-red-500/15 text-red-700">They replied</span>}
                      {r.status !== 'done' && r.lastFrom === 'team' && <span className="text-[0.6875rem] font-bold uppercase tracking-wide text-slate-500">Answered</span>}
                      <span className="text-xs font-mono font-semibold text-slate-600 select-all">{ticketNumber(r.id)}</span>
                      <span className="text-xs text-slate-500">{when(r)}</span>
                      <span className="text-slate-600" title={r.platform === 'app' ? 'From the app' : 'From the website'}>{r.platform === 'app' ? <Smartphone size={12} /> : <Monitor size={12} />}</span>
                    </div>
                    {missing ? (
                      <div className="mt-2 text-sm text-ink">
                        <span className="font-semibold">{r.cardName}</span>
                        {r.number && <span className="text-slate-500"> · #{r.number}</span>}
                        <span className="text-slate-500"> · {r.game ? GAME_LABELS[r.game] ?? r.game : 'game not given'}{r.setName ? ` · ${r.setName}` : ''}</span>
                      </div>
                    ) : report ? (
                      // A reported collector: look at them, then act in Accounts (ban, remove photo) — within 24 hours
                      <div className="mt-2 text-sm text-ink">
                        <span className="font-semibold">{reportReasonLabel(r.reason)}</span>
                        <span className="text-slate-500"> · @{r.reportedUsername ?? '?'}</span>
                        <div className="mt-1.5 flex flex-wrap gap-2">
                          {r.reportedUsername && (
                            <a href={`/u/${r.reportedUsername}`} target="_blank" rel="noreferrer" className="btn-secondary !py-1 !text-xs"><ExternalLink size={12} />View their profile</a>
                          )}
                          <Link href={`/admin/accounts?find=${encodeURIComponent(r.reportedUsername ?? '')}`} className="btn-secondary !py-1 !text-xs"><UserCog size={12} />Act in Accounts</Link>
                        </div>
                      </div>
                    ) : null}
                    {r.message && <p className="mt-2 text-sm text-slate-300 whitespace-pre-wrap break-words">{r.message}</p>}
                    {!!r.photos?.length && <ReportPhotos paths={r.photos} />}
                    <div className="mt-2 text-xs text-slate-500">
                      From <span className="text-ink font-medium">{r.name || 'a collector'}</span>
                      {' · '}<a href={`mailto:${r.email}?subject=${subject}`} className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-ink"><Mail size={11} />{r.email}</a>
                      {r.page && <> · from {r.page}</>}
                    </div>
                    <StaffThread r={r} onChanged={load} />
                  </div>
                  <button
                    onClick={() => mark(r, r.status === 'done' ? 'open' : 'done')}
                    disabled={busy === r.id}
                    className="shrink-0 btn-secondary"
                  >
                    {busy === r.id ? <Loader2 size={14} className="animate-spin" /> : r.status === 'done' ? <RotateCcw size={14} /> : <Check size={14} />}
                    {r.status === 'done' ? 'Reopen' : 'Mark done'}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** A report's pictures (only staff can open them — storage.rules support/): tap one for full size */
function ReportPhotos({ paths }: { paths: string[] }) {
  const [urls, setUrls] = useState<(string | null)[]>([])
  useEffect(() => {
    let live = true
    Promise.all(paths.map((p) => supportPhotoUrl(p).catch(() => null))).then((u) => { if (live) setUrls(u) })
    return () => { live = false }
  }, [paths])
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {paths.map((p, i) => urls[i] ? (
        <a key={p} href={urls[i]!} target="_blank" rel="noreferrer" className="block w-20 h-20 rounded-lg overflow-hidden border border-slate-800 hover:border-slate-600">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={urls[i]!} alt={`Photo ${i + 1}`} className="w-full h-full object-cover" />
        </a>
      ) : (
        <div key={p} className="w-20 h-20 rounded-lg border border-slate-800 bg-slate-950 flex items-center justify-center text-slate-600">
          {urls.length ? <span className="text-[0.625rem]">missing</span> : <Loader2 size={14} className="animate-spin" />}
        </div>
      ))}
    </div>
  )
}

/** The conversation under a report, and the team's reply box. Replies are saved on the ticket (the
 *  collector sees them on /support) and emailed to them. */
function StaffThread({ r, onChanged }: { r: SupportRequest; onChanged: () => void }) {
  const [open, setOpen] = useState(false)
  const [msgs, setMsgs] = useState<SupportMessage[] | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<'' | 'send' | 'close'>('')
  const [error, setError] = useState('')
  const count = r.replyCount ?? 0

  const load = useCallback(() => {
    loadSupportMessages(staffDb, r.id).then(setMsgs).catch((e) => { console.error(e); setError('Couldn’t load the conversation.'); setMsgs([]) })
  }, [r.id])
  useEffect(() => { if (open) load() }, [open, load, r.replyCount])

  async function send(close: boolean) {
    if (!text.trim()) return
    setBusy(close ? 'close' : 'send'); setError('')
    try {
      await replyToTicket(r.id, text, 'team', close)
      setText('')
      load()
      onChanged()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 hover:text-violet-600">
        <MessageSquare size={13} />{count ? `Conversation (${count})` : 'Reply'}
      </button>
    )
  }
  return (
    <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/40">
      <div className="p-3 space-y-2.5 max-h-96 overflow-y-auto">
        {msgs === null ? (
          <div className="flex justify-center py-2"><Loader2 size={14} className="animate-spin text-slate-500" /></div>
        ) : msgs.length === 0 ? (
          <p className="text-xs text-slate-500">No replies yet.</p>
        ) : msgs.map((m) => (
          <div key={m.id} className={cn('rounded-lg px-3 py-2 text-sm', m.from === 'team' ? 'bg-violet-600/10 border border-violet-600/20' : 'bg-slate-800')}>
            <div className="text-[0.6875rem] text-slate-500 mb-0.5">
              <span className="font-semibold text-slate-400">{m.from === 'team' ? 'TCG Haven Team' : m.name}</span>
              {m.createdAt ? ` · ${m.createdAt.toDate().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}
            </div>
            <div className="text-ink whitespace-pre-wrap break-words">{m.body}</div>
          </div>
        ))}
      </div>
      <div className="border-t border-slate-800 p-3">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={SUPPORT_LIMITS.message}
          placeholder={`Reply to ${r.name || 'them'} — shown on their ticket and emailed to ${r.email}`}
          className="w-full resize-y bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-sm text-ink placeholder-slate-500 focus:outline-none focus:border-violet-600" />
        {error && <p className="text-xs text-red-600 mt-1">{error}</p>}
        <div className="mt-2 flex items-center justify-end gap-2 flex-wrap">
          <button onClick={() => setOpen(false)} className="text-xs text-slate-500 hover:text-ink mr-auto">Hide</button>
          <button onClick={() => send(true)} disabled={!text.trim() || !!busy} className="btn-secondary disabled:opacity-50">
            {busy === 'close' ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}Send &amp; complete
          </button>
          <button onClick={() => send(false)} disabled={!text.trim() || !!busy} className="btn-primary disabled:opacity-50">
            {busy === 'send' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}Send reply
          </button>
        </div>
      </div>
    </div>
  )
}
