import { SUPPORT_EMAIL, SUPPORT_TOPICS, type SupportRequest } from '@/lib/support'

// An email to support@tcghaven.org for each new support report (2026-12-03), sent through Resend's
// HTTP API (no package). Switched on by the server's RESEND_API_KEY (Vercel env — never in the code
// or chat; kept in 1Password). The sender address must be on a domain verified in Resend (DNS).
// Reply-To is the collector's email, so Reply in Outlook answers them. docs/support.md.

const FROM = process.env.SUPPORT_MAIL_FROM || 'TCGHaven Support <noreply@tcghaven.org>'
const SITE = 'https://www.tcghaven.org'

export const supportMailConfigured = () => !!process.env.RESEND_API_KEY

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()

export async function sendSupportEmail(r: SupportRequest): Promise<{ ok: boolean; error?: string }> {
  const key = process.env.RESEND_API_KEY
  if (!key) return { ok: false, error: 'not set up' }
  const topic = r.kind === 'missing-card' ? 'Missing card' : SUPPORT_TOPICS.find((t) => t.id === r.topic)?.label ?? 'Help'
  const gist = r.kind === 'missing-card' ? [r.cardName, r.number, r.setName].filter(Boolean).join(' · ') : r.message
  const subject = `[${topic}] ${oneLine(gist || '(no details)').slice(0, 80)}`
  const rows: [string, string | undefined][] = [
    ['From', `${r.name || '(no name)'} <${r.email}>`],
    ['Topic', topic],
    ['Sent from', r.platform === 'app' ? 'the app' : 'the website'],
    ['Game', r.game], ['Set', r.setName], ['Card', r.cardName], ['Number', r.number], ['Page', r.page],
    ['Pictures', r.photos?.length ? `${r.photos.length} — open the report in the staff portal to see them` : undefined],
    ['Account id', r.uid],
  ]
  const shown = rows.filter((x): x is [string, string] => !!x[1])
  const inbox = `${SITE}/admin/support`
  const text = `${shown.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${r.message || '(no message)'}\n\nReply to this email to answer them.\nStaff portal: ${inbox}`
  const html = `<table style="font:14px -apple-system,Segoe UI,sans-serif;border-collapse:collapse">${shown.map(([k, v]) =>
    `<tr><td style="padding:2px 12px 2px 0;color:#777">${esc(k)}</td><td style="padding:2px 0">${esc(v)}</td></tr>`).join('')}</table>
<div style="font:15px -apple-system,Segoe UI,sans-serif;white-space:pre-wrap;margin:16px 0;padding:12px 14px;background:#f5efe2;border-radius:8px">${esc(r.message || '(no message)')}</div>
<p style="font:13px -apple-system,Segoe UI,sans-serif;color:#777">Reply to this email to answer them. · <a href="${inbox}">Open the Support tab</a></p>`
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: [SUPPORT_EMAIL], reply_to: r.email || undefined, subject, text, html }),
    })
    if (!res.ok) return { ok: false, error: `Resend ${res.status}: ${(await res.text()).slice(0, 200)}` }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }
}
