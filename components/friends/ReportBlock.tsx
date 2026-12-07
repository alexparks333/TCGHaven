'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { Ban, CheckCircle2, Flag, Loader2, MoreHorizontal, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { db } from '@/lib/firebase/config'
import { useAuth } from '@/components/auth/AuthProvider'
import { useFriends } from './FriendsProvider'
import { inApp } from '@/lib/nativeApp'
import { REPORT_REASONS, sendSupportRequest, ticketNumber, type ReportReason } from '@/lib/support'

// Report & block another collector (App Store guideline 1.2 — apps where people make profiles must
// let you report them and block them; 2026-12-05). A report is a support ticket of kind 'report'
// (lib/support.ts): staff are emailed and act on it in the Support tab within 24 hours. Blocking is
// lib/firebase/blocks.ts. docs/community-and-badges.md "Report & block".

export interface ReportTarget { uid: string; username: string; displayName: string }

const DETAILS_MAX = 1000

/** The ⋯ next to someone's friend button on their profile: Report, Block / Unblock */
export function ProfileMoreMenu({ target, className }: { target: ReportTarget; className?: string }) {
  const { blocked, block, unblock } = useFriends()
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  // Where the menu floats: it's portalled to <body> (fixed, under the ⋯) so a card with
  // overflow-hidden — the profile header on the phone — can't clip it
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null)
  const isBlocked = blocked.has(target.uid)
  const first = target.displayName.split(' ')[0] || `@${target.username}`

  useEffect(() => {
    if (!open) return
    const place = () => {
      const r = ref.current?.getBoundingClientRect()
      if (r) setPos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) })
    }
    place()
    const close = (e: Event) => {
      const t = e.target as Node
      if (!ref.current?.contains(t) && !menuRef.current?.contains(t)) { setOpen(false); setConfirming(false) }
    }
    const dismiss = () => { setOpen(false); setConfirming(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('touchstart', close)
    window.addEventListener('resize', dismiss)
    window.addEventListener('scroll', place, true)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('touchstart', close)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])

  async function toggleBlock() {
    setBusy(true)
    try { await (isBlocked ? unblock(target.uid) : block(target.uid, target.username)) } catch (e) { console.error(e) }
    setBusy(false); setOpen(false); setConfirming(false)
  }

  return (
    <div ref={ref} className={cn('relative', className)}>
      <button onClick={() => { setOpen(!open); setConfirming(false) }} aria-label={`More options for ${target.displayName}`} aria-expanded={open}
        className="w-9 h-9 flex items-center justify-center rounded-xl border border-slate-700 text-slate-400 hover:text-ink hover:bg-slate-800 transition-colors">
        <MoreHorizontal size={17} />
      </button>
      {open && pos && createPortal(
        <div ref={menuRef} style={{ top: pos.top, right: pos.right }} className="fixed z-[65] w-60 rounded-xl border border-slate-700 bg-slate-950 shadow-xl p-1.5">
          {confirming ? (
            <div className="p-1.5">
              <p className="text-xs text-slate-400 mb-2">
                Block {first}? You’ll stop being friends, neither of you can send the other a friend request, and you won’t see their Haven. They aren’t told.
              </p>
              <div className="flex gap-1.5">
                <button onClick={toggleBlock} disabled={busy} className="flex-1 flex items-center justify-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-red-600 text-white hover:bg-red-500 disabled:opacity-60">
                  {busy && <Loader2 size={12} className="animate-spin" />}Block
                </button>
                <button onClick={() => setConfirming(false)} className="flex-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800">Cancel</button>
              </div>
            </div>
          ) : (
            <>
              <button onClick={() => { setOpen(false); setReporting(true) }} className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-sm text-slate-300 hover:text-ink hover:bg-slate-800">
                <Flag size={14} />Report {first}
              </button>
              <button onClick={() => (isBlocked ? toggleBlock() : setConfirming(true))} disabled={busy}
                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-sm text-slate-300 hover:text-red-600 hover:bg-red-100/20 disabled:opacity-60">
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Ban size={14} />}{isBlocked ? `Unblock ${first}` : `Block ${first}`}
              </button>
            </>
          )}
        </div>,
        document.body,
      )}
      {reporting && <ReportDialog target={target} onClose={() => setReporting(false)} />}
    </div>
  )
}

/** Why you're reporting them, any details, and (ticked by default) block them too */
export function ReportDialog({ target, onClose }: { target: ReportTarget; onClose: () => void }) {
  const { user } = useAuth()
  const { me, blocked, block } = useFriends()
  const [reason, setReason] = useState<ReportReason | null>(null)
  const [details, setDetails] = useState('')
  const [alsoBlock, setAlsoBlock] = useState(!blocked.has(target.uid))
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState<string | null>(null) // ticket id
  const [error, setError] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  async function send() {
    if (!user || !reason || sending) return
    setSending(true); setError('')
    try {
      const id = await sendSupportRequest(db, {
        kind: 'report', uid: user.uid, email: user.email ?? '', name: me?.displayName ?? user.displayName ?? '',
        message: details.slice(0, DETAILS_MAX), platform: inApp() ? 'app' : 'web',
        reportedUid: target.uid, reportedUsername: target.username, reason,
      })
      if (alsoBlock && !blocked.has(target.uid)) await block(target.uid, target.username).catch((e) => console.error('Block failed:', e))
      setSent(id)
    } catch (e) {
      console.error(e)
      setError('Couldn’t send the report. Please try again in a moment.')
    } finally {
      setSending(false)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end md:items-center justify-center md:p-4">
      <div className="add-card-backdrop absolute inset-0 bg-black/60 backdrop-blur-sm touch-none" onClick={onClose} />
      <div role="dialog" aria-label={`Report @${target.username}`}
        className="add-card-panel relative w-full md:max-w-[27.5rem] card-glass bg-slate-900 rounded-t-3xl md:rounded-2xl overflow-hidden max-h-[calc(100dvh-env(safe-area-inset-top)-0.75rem)] md:max-h-[calc(100dvh-2rem)] overflow-y-auto"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="md:hidden mx-auto mt-2 mb-1 w-10 h-1 rounded-full bg-slate-700" />
        <div className="px-5 pt-3 md:pt-5 pb-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-ink truncate">Report @{target.username}</h2>
            <button onClick={onClose} aria-label="Close" className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-ink hover:bg-slate-800"><X size={18} /></button>
          </div>
          {sent ? (
            <div className="flex flex-col gap-3">
              <p className="flex gap-2 text-sm text-slate-300">
                <CheckCircle2 size={18} className="shrink-0 text-emerald-600 mt-0.5" />
                <span>Thank you — your report is ticket <b className="text-ink font-mono">{ticketNumber(sent)}</b>. Our team reviews every report within 24 hours. You can follow it under “Your tickets” on the <Link href="/support" onClick={onClose} className="underline underline-offset-2">Support page</Link>.</span>
              </p>
              {alsoBlock && <p className="text-xs text-slate-500">You’ve also blocked @{target.username}.</p>}
              <button onClick={onClose} className="btn-primary justify-center">Done</button>
            </div>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); send() }} className="flex flex-col gap-3">
              <p className="text-xs text-slate-400">What’s wrong? Reports are private — {target.displayName || `@${target.username}`} isn’t told who sent it.</p>
              <div className="flex flex-col gap-1.5">
                {REPORT_REASONS.map((r) => (
                  <label key={r.id} className={cn('flex items-center gap-2.5 rounded-xl border px-3 py-2 text-sm cursor-pointer transition-colors',
                    reason === r.id ? 'border-red-600 bg-red-100/10 text-ink' : 'border-slate-700 text-slate-300 hover:border-slate-500')}>
                    <input type="radio" name="reason" checked={reason === r.id} onChange={() => setReason(r.id)} className="accent-red-600" />{r.label}
                  </label>
                ))}
              </div>
              <label className="text-xs text-slate-400">
                Anything else we should know? <span className="text-slate-500">(optional)</span>
                <textarea value={details} onChange={(e) => setDetails(e.target.value.slice(0, DETAILS_MAX))} rows={3}
                  className="mt-1 w-full bg-slate-950 border border-slate-700 focus:border-red-600 rounded-xl px-3 py-2 text-sm text-ink outline-none resize-none" />
              </label>
              {!blocked.has(target.uid) && (
                <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={alsoBlock} onChange={(e) => setAlsoBlock(e.target.checked)} className="accent-red-600" />
                  Also block @{target.username}
                </label>
              )}
              {error && <p className="text-xs text-red-600">{error}</p>}
              <button type="submit" disabled={!reason || sending}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl bg-red-600 text-white font-semibold text-sm hover:bg-red-500 transition-colors disabled:opacity-40">
                {sending ? <Loader2 size={16} className="animate-spin" /> : <Flag size={16} />}Send report
              </button>
            </form>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** In place of a blocked collector's Haven */
export function BlockedNotice({ target }: { target: ReportTarget }) {
  const { unblock } = useFriends()
  const [busy, setBusy] = useState(false)
  const [reporting, setReporting] = useState(false)
  return (
    <div className="max-w-lg mx-auto card-glass p-8 text-center flex flex-col items-center gap-3 mt-6">
      <div className="w-14 h-14 rounded-2xl bg-red-600/10 border border-red-600/20 flex items-center justify-center"><Ban size={26} className="text-red-600" /></div>
      <h1 className="text-xl font-bold text-ink">You blocked @{target.username}</h1>
      <p className="text-sm text-slate-400">You won’t see their Haven, and neither of you can send the other a friend request. They aren’t told.</p>
      <div className="flex gap-2 mt-2">
        <button onClick={async () => { setBusy(true); try { await unblock(target.uid) } finally { setBusy(false) } }} disabled={busy} className="btn-secondary">
          {busy && <Loader2 size={14} className="animate-spin" />}Unblock
        </button>
        <button onClick={() => setReporting(true)} className="btn-secondary"><Flag size={14} />Report</button>
      </div>
      {reporting && <ReportDialog target={target} onClose={() => setReporting(false)} />}
    </div>
  )
}
