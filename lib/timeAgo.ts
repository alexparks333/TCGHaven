/** How long ago, worded the same everywhere in the app (2026-11-30 — there were five versions):
 *  "just now", "5 minutes ago", "3 hours ago", "2 days ago", then the date ("Nov 30, 2026").
 *  Takes a time in ms or an ISO string; '' for none. */
export function timeAgo(at: number | string | undefined | null, now = Date.now()): string {
  const ms = typeof at === 'string' ? Date.parse(at) : at ?? 0
  if (!ms || Number.isNaN(ms)) return ''
  const s = Math.max(0, Math.round((now - ms) / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`
  const d = Math.round(h / 24)
  if (d < 30) return `${d} day${d === 1 ? '' : 's'} ago`
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}
