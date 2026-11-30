// Dev server only: the Dev panel's "Preview badge progress" — every badge as if that % of it were
// collected (so each tier's look can be checked in the books). Stored as the % ('' = off; the old
// "show all as earned" '1' reads as 100). Its own tiny file so the Dev panel (in every page's layout)
// doesn't pull the badge books into every page's code (2026-11-30 perf pass).
export const DEV_ALL_BADGES_KEY = 'tcghaven-dev-all-badges'
export const DEV_ALL_BADGES_EVENT = 'tcghaven-dev-all-badges'
export function readDevBadgePct(): number | null {
  try {
    const v = localStorage.getItem(DEV_ALL_BADGES_KEY)
    if (v === '1') return 100
    if (!v || v === '0' || v === 'off') return null
    const n = Number(v)
    return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null
  } catch { return null }
}
