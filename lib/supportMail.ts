import { SUPPORT_EMAIL, ticketLabel, reportReasonLabel, ticketNumber, type SupportRequest } from '@/lib/support'

// Two emails for each new support report (2026-12-03, redesigned 2026-12-04), sent through Resend's HTTP
// API (no package). Switched on by the server's RESEND_API_KEY (Vercel env — never in the code or chat;
// kept in 1Password). Sender addresses must be on a domain verified in Resend (DNS). docs/support.md.
//  - sendSupportEmail: to support@tcghaven.org — Reply-To is the collector, so Reply in Outlook answers them.
//  - sendSupportReceipt: to the collector — "thank you for your ticket", Reply-To support@.

const FROM = process.env.SUPPORT_MAIL_FROM || 'TCGHaven Support <noreply@tcghaven.org>'
const RECEIPT_FROM = process.env.SUPPORT_RECEIPT_FROM || 'TCG Haven Support <support@tcghaven.org>'
const SITE = 'https://www.tcghaven.org'
// The team works on US Pacific time; every email names the zone
const TIME_ZONE = 'America/Los_Angeles'

export const supportMailConfigured = () => !!process.env.RESEND_API_KEY

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()

const topicOf = (r: SupportRequest) => ticketLabel(r)

function sentAt(r: SupportRequest): string {
  const t = (r.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? Date.now()
  return new Date(t).toLocaleString('en-US', {
    timeZone: TIME_ZONE, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  })
}

// ── Shared look: a parchment card, the topic as a pill, the message highlighted ────────────────────────
const FONT = `-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif`
const C = { ink: '#2b2118', muted: '#7a6a58', line: '#e4d8c3', page: '#f4eee3', card: '#fffdf8', accent: '#6d28d9', quote: '#f3ead8', bar: '#b08d57' }

function shell(inner: string, preheader: string): string {
  return `<!doctype html><html><body style="margin:0;padding:0;background:${C.page}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page};padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:${C.card};border:1px solid ${C.line};border-radius:12px;font-family:${FONT};color:${C.ink}">
${inner}
</table>
<p style="font:12px ${FONT};color:${C.muted};margin:14px 0 0">TCG Haven · <a href="${SITE}" style="color:${C.muted}">tcghaven.org</a></p>
</td></tr></table></body></html>`
}

const pill = (text: string) =>
  `<span style="display:inline-block;padding:3px 10px;border-radius:999px;background:#ede4fb;color:${C.accent};font:700 11px ${FONT};letter-spacing:.06em;text-transform:uppercase">${esc(text)}</span>`

const quote = (msg: string) =>
  `<div style="margin:0;padding:14px 16px;background:${C.quote};border-left:4px solid ${C.bar};border-radius:6px;font:15px/1.55 ${FONT};color:${C.ink};white-space:pre-wrap">${esc(msg)}</div>`

const detailRows = (rows: [string, string][]) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="font:14px ${FONT};border-collapse:collapse">${rows.map(([k, v]) =>
    `<tr><td style="padding:3px 16px 3px 0;color:${C.muted};white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:3px 0">${esc(v)}</td></tr>`).join('')}</table>`

async function send(payload: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  const key = process.env.RESEND_API_KEY
  if (!key) return { ok: false, error: 'not set up' }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!res.ok) return { ok: false, error: `Resend ${res.status}: ${(await res.text()).slice(0, 200)}` }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }
}

// ── To the support inbox ───────────────────────────────────────────────────────────────────────────────
export async function sendSupportEmail(r: SupportRequest): Promise<{ ok: boolean; error?: string }> {
  const topic = topicOf(r)
  const ticket = ticketNumber(r.id)
  const name = r.name || '(no name)'
  const when = sentAt(r)
  const message = r.message || '(no message)'
  const gist = r.kind === 'missing-card' ? [r.cardName, r.number, r.setName].filter(Boolean).join(' · ')
    : r.kind === 'report' ? `${reportReasonLabel(r.reason)}${r.message ? ` — ${r.message}` : ''}` : r.message
  const subject = `[${topic}] ${ticket} · ${name} — ${oneLine(gist || '(no details)').slice(0, 70)}`
  const details = ([
    ['Ticket', ticket],
    ['Email', r.email],
    ['Sent', when],
    ['Sent from', r.platform === 'app' ? 'the app' : 'the website'],
    ['Reported', r.kind === 'report' ? `@${r.reportedUsername ?? '?'} — ${SITE}/u/${r.reportedUsername ?? ''} (account id ${r.reportedUid})` : undefined],
    ['Reason', r.kind === 'report' ? reportReasonLabel(r.reason) : undefined],
    ['Act on it', r.kind === 'report' ? `${SITE}/admin/accounts?find=${encodeURIComponent(r.reportedUsername ?? '')} — within 24 hours` : undefined],
    ['Game', r.game], ['Set', r.setName], ['Card', r.cardName], ['Number', r.number], ['Page', r.page],
    ['Pictures', r.photos?.length ? `${r.photos.length} — open the report in the staff portal to see them` : undefined],
    ['Account id', r.uid],
  ] as [string, string | undefined][]).filter((x): x is [string, string] => !!x[1])
  const inbox = `${SITE}/admin/support`

  const text = [`${topic} — ${ticket}`, `From: ${name} <${r.email}>`, `Sent: ${when}`, '', 'Message:', message, '',
    ...details.map(([k, v]) => `${k}: ${v}`), '', 'Answer in the staff Support tab so it shows on their ticket:', inbox].join('\n')

  const html = shell(`
<tr><td style="padding:22px 24px 0">${pill(topic)} <span style="font:600 13px ${FONT};color:${C.muted};margin-left:6px">${esc(ticket)}</span></td></tr>
<tr><td style="padding:10px 24px 0">
  <div style="font:700 20px ${FONT};color:${C.ink}">${esc(name)}</div>
  <div style="font:14px ${FONT};color:${C.muted};margin-top:2px">${esc(r.email)} · ${esc(when)}</div>
</td></tr>
<tr><td style="padding:18px 24px 0">
  <div style="font:700 11px ${FONT};letter-spacing:.06em;text-transform:uppercase;color:${C.muted};margin-bottom:6px">Message</div>
  ${quote(message)}
</td></tr>
<tr><td style="padding:18px 24px 0"><div style="border-top:1px solid ${C.line};padding-top:14px">${detailRows(details)}</div></td></tr>
<tr><td style="padding:18px 24px 22px">
  <a href="${inbox}" style="display:inline-block;background:${C.accent};color:#fff;text-decoration:none;font:600 14px ${FONT};padding:9px 16px;border-radius:8px">Open the Support tab</a>
  <div style="font:13px ${FONT};color:${C.muted};margin-top:10px">Answer there so the reply shows on their ticket (an Outlook reply only reaches their inbox).</div>
</td></tr>`, `${name}: ${oneLine(message).slice(0, 120)}`)

  return send({ from: FROM, to: [SUPPORT_EMAIL], reply_to: r.email || undefined, subject, text, html })
}

// ── To the collector: "thank you for your ticket" ──────────────────────────────────────────────────────
// `to` is the account's verified sign-in email (the route checks), never the editable address on the
// report — otherwise the form could send our email to anyone.
export async function sendSupportReceipt(r: SupportRequest, to: string): Promise<{ ok: boolean; error?: string }> {
  const topic = topicOf(r)
  const ticket = ticketNumber(r.id)
  const first = (r.name || '').trim().split(/\s+/)[0]
  const hi = first ? `Hi ${first},` : 'Hi there,'
  const message = r.message || ''
  const missing = r.kind === 'missing-card'
  const lead = missing
    ? 'Thank you for telling us about a missing card. We’re looking into it and will add it to the catalog as soon as possible.'
    : r.kind === 'report'
    ? `Thank you for your report${r.reportedUsername ? ` about @${r.reportedUsername}` : ''}. Our team reviews every report within 24 hours and will take action if it breaks our Terms of Use. You can also block them from their profile.`
    : 'Thank you for your ticket. We’re reviewing it and will get back to you as soon as possible.'
  const replyNote = r.email && r.email.toLowerCase() !== to.toLowerCase() ? ` We’ll reply to ${r.email}.` : ''
  const card = missing ? [r.cardName, r.number, r.setName].filter(Boolean).join(' · ') : ''
  const subject = `We’ve got your message — Ticket ${ticket}`

  const text = [hi, '', lead + replyNote, '', `Ticket: ${ticket}`, `Topic: ${topic}`, `Sent: ${sentAt(r)}`,
    ...(card ? [`Card: ${card}`] : []), ...(message ? ['', 'Your message:', message] : []), '',
    'If you have anything to add, just reply to this email and keep the ticket number in the subject.', '',
    'Best,', 'The TCG Haven Team'].join('\n')

  const html = shell(`
<tr><td style="padding:24px 24px 0">
  <div style="font:700 20px ${FONT};color:${C.ink}">Thanks — we’ve got it</div>
  <div style="margin-top:6px">${pill(topic)} <span style="font:600 13px ${FONT};color:${C.muted};margin-left:6px">Ticket ${esc(ticket)}</span></div>
</td></tr>
<tr><td style="padding:18px 24px 0;font:15px/1.6 ${FONT};color:${C.ink}">
  <p style="margin:0 0 10px">${esc(hi)}</p>
  <p style="margin:0">${esc(lead + replyNote)}</p>
</td></tr>
${card ? `<tr><td style="padding:14px 24px 0">${detailRows([['Card', card]])}</td></tr>` : ''}
${message ? `<tr><td style="padding:16px 24px 0">
  <div style="font:700 11px ${FONT};letter-spacing:.06em;text-transform:uppercase;color:${C.muted};margin-bottom:6px">Your message</div>
  ${quote(message)}
</td></tr>` : ''}
<tr><td style="padding:18px 24px 24px;font:15px/1.6 ${FONT};color:${C.ink}">
  <p style="margin:0 0 14px;font-size:13px;color:${C.muted}">Anything to add? Just reply to this email.</p>
  <p style="margin:0">Best,<br><strong>The TCG Haven Team</strong></p>
</td></tr>`, `${lead} Ticket ${ticket}.`)

  return send({ from: RECEIPT_FROM, to: [to], reply_to: SUPPORT_EMAIL, subject, text, html })
}

// ── Replies on a ticket (app/api/support/reply) ────────────────────────────────────────────────────────
const ticketLink = (id: string) => `${SITE}/support?ticket=${encodeURIComponent(id)}`

/** The team answered: to the collector (the address they asked us to reply to), with a link to the ticket */
export async function sendTeamReplyEmail(r: SupportRequest, body: string, closed: boolean): Promise<{ ok: boolean; error?: string }> {
  if (!r.email) return { ok: false, error: 'no address' }
  const ticket = ticketNumber(r.id)
  const first = (r.name || '').trim().split(/\s+/)[0]
  const hi = first ? `Hi ${first},` : 'Hi there,'
  const link = ticketLink(r.id)
  const status = closed ? 'We’ve marked this ticket completed. If you still need help, reply and it opens again.' : ''
  const subject = `Re: Ticket ${ticket} — ${topicOf(r)}`
  const text = [hi, '', body, '', ...(status ? [status, ''] : []), `See the whole conversation: ${link}`, '',
    'Best,', 'The TCG Haven Team'].join('\n')
  const html = shell(`
<tr><td style="padding:22px 24px 0">${pill(topicOf(r))} <span style="font:600 13px ${FONT};color:${C.muted};margin-left:6px">Ticket ${esc(ticket)}</span>
  ${closed ? `<span style="display:inline-block;margin-left:6px;padding:3px 10px;border-radius:999px;background:#dcfce7;color:#15803d;font:700 11px ${FONT};letter-spacing:.06em;text-transform:uppercase">Completed</span>` : ''}</td></tr>
<tr><td style="padding:16px 24px 0;font:15px/1.6 ${FONT};color:${C.ink}"><p style="margin:0">${esc(hi)}</p></td></tr>
<tr><td style="padding:12px 24px 0">
  <div style="font:700 11px ${FONT};letter-spacing:.06em;text-transform:uppercase;color:${C.muted};margin-bottom:6px">Reply from the TCG Haven Team</div>
  ${quote(body)}
</td></tr>
${status ? `<tr><td style="padding:12px 24px 0;font:14px ${FONT};color:${C.muted}">${esc(status)}</td></tr>` : ''}
<tr><td style="padding:18px 24px 0">
  <a href="${link}" style="display:inline-block;background:${C.accent};color:#fff;text-decoration:none;font:600 14px ${FONT};padding:9px 16px;border-radius:8px">View your ticket</a>
  <span style="font:13px ${FONT};color:${C.muted};margin-left:10px">or just reply to this email.</span>
</td></tr>
<tr><td style="padding:18px 24px 24px;font:15px/1.6 ${FONT};color:${C.ink}"><p style="margin:0">Best,<br><strong>The TCG Haven Team</strong></p></td></tr>`,
  `${oneLine(body).slice(0, 120)}`)
  return send({ from: RECEIPT_FROM, to: [r.email], reply_to: SUPPORT_EMAIL, subject, text, html })
}

/** The collector answered on their ticket (from /support): to support@, Reply-To them */
export async function sendCollectorReplyEmail(r: SupportRequest, body: string): Promise<{ ok: boolean; error?: string }> {
  const ticket = ticketNumber(r.id)
  const name = r.name || '(no name)'
  const inbox = `${SITE}/admin/support`
  const subject = `[Reply] ${ticket} · ${name} — ${oneLine(body).slice(0, 70)}`
  const text = [`${name} replied on ticket ${ticket} (${topicOf(r)})`, `Email: ${r.email}`, '', body, '',
    'Answer in the staff Support tab so it shows on their ticket:', inbox].join('\n')
  const html = shell(`
<tr><td style="padding:22px 24px 0">${pill('Reply')} <span style="font:600 13px ${FONT};color:${C.muted};margin-left:6px">${esc(ticket)} · ${esc(topicOf(r))}</span></td></tr>
<tr><td style="padding:10px 24px 0">
  <div style="font:700 20px ${FONT};color:${C.ink}">${esc(name)}</div>
  <div style="font:14px ${FONT};color:${C.muted};margin-top:2px">${esc(r.email)} · ${esc(sentAt({ ...r, createdAt: undefined }))}</div>
</td></tr>
<tr><td style="padding:16px 24px 0">${quote(body)}</td></tr>
<tr><td style="padding:18px 24px 22px">
  <a href="${inbox}" style="display:inline-block;background:${C.accent};color:#fff;text-decoration:none;font:600 14px ${FONT};padding:9px 16px;border-radius:8px">Answer in the Support tab</a>
  <div style="font:13px ${FONT};color:${C.muted};margin-top:10px">Answers sent from the Support tab show on their ticket; an Outlook reply only reaches their inbox.</div>
</td></tr>`, `${name}: ${oneLine(body).slice(0, 120)}`)
  return send({ from: FROM, to: [SUPPORT_EMAIL], reply_to: r.email || undefined, subject, text, html })
}

// ── Team alerts (lib/priceAlarm.ts): a plain note to support@ from the site itself ─────────────────────

/** A short alert for the team: a headline, a few lines, and a button to where it's fixed */
export async function sendTeamAlertEmail(a: { tag: string; subject: string; headline: string; lines: string[]; link: string; linkLabel: string }): Promise<{ ok: boolean; error?: string }> {
  const text = [a.headline, '', ...a.lines, '', `${a.linkLabel}: ${a.link}`].join('\n')
  const html = shell(`
<tr><td style="padding:22px 24px 0">${pill(a.tag)}</td></tr>
<tr><td style="padding:10px 24px 0;font:700 20px ${FONT};color:${C.ink}">${esc(a.headline)}</td></tr>
<tr><td style="padding:12px 24px 0;font:15px/1.6 ${FONT};color:${C.ink}">${a.lines.map((l) => `<p style="margin:0 0 6px">${esc(l)}</p>`).join('')}</td></tr>
<tr><td style="padding:14px 24px 22px">
  <a href="${a.link}" style="display:inline-block;background:${C.accent};color:#fff;text-decoration:none;font:600 14px ${FONT};padding:9px 16px;border-radius:8px">${esc(a.linkLabel)}</a>
</td></tr>`, a.headline)
  return send({ from: FROM, to: [SUPPORT_EMAIL], subject: a.subject, text, html })
}

// ── Password reset (lib/passwordReset.ts): to the collector, from TCG Haven, link to /auth-action ──────

const RESET_FROM = process.env.RESET_MAIL_FROM || 'TCG Haven <noreply@tcghaven.org>'

/** "Reset your password": a short note and one button (the link works once, for about an hour) */
export async function sendPasswordResetMail(to: string, link: string): Promise<{ ok: boolean; error?: string }> {
  const subject = 'Reset your TCG Haven password'
  const text = ['Hi,', '', 'Tap the link below to choose a new password for your TCG Haven account:', link, '',
    'The link works once and expires in about an hour.', 'If you didn’t ask for this, you can ignore this email — your password stays the same.', '',
    'The TCG Haven Team'].join('\n')
  const html = shell(`
<tr><td style="padding:22px 24px 0">${pill('Password reset')}</td></tr>
<tr><td style="padding:12px 24px 0;font:700 20px ${FONT};color:${C.ink}">Choose a new password</td></tr>
<tr><td style="padding:10px 24px 0;font:15px/1.6 ${FONT};color:${C.ink}">
  <p style="margin:0">Tap the button to choose a new password for your TCG Haven account.</p>
</td></tr>
<tr><td style="padding:18px 24px 0">
  <a href="${link}" style="display:inline-block;background:#7a5230;color:#fff;text-decoration:none;font:600 15px ${FONT};padding:11px 20px;border-radius:10px">Reset password</a>
</td></tr>
<tr><td style="padding:16px 24px 22px;font:13px/1.55 ${FONT};color:${C.muted}">
  <p style="margin:0">The link works once and expires in about an hour. If you didn’t ask for this, ignore this email — your password stays the same.</p>
</td></tr>`, 'Choose a new password for your TCG Haven account')
  return send({ from: RESET_FROM, to: [to], reply_to: SUPPORT_EMAIL, subject, text, html })
}
