import { doc, getDoc, setDoc, type Timestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import { ensureAdminAuth } from '@/lib/firebase/adminAuth'
import { ALL_GAMES, GAME_LABELS, type Game } from '@/lib/types'
import { loadPriceStatus } from '@/lib/api/priceStatus'
import { sendTeamAlertEmail, supportMailConfigured } from '@/lib/supportMail'

// The price-stall alarm (2026-12-06). Prices reach every collector only through the scheduled syncs
// (Vercel Cron + GitHub Actions); when one stops — a failed run, a dead scheduler, an expired secret
// — collectors only saw a small "update failed" line on Portfolio and the team heard nothing. Once a
// day (app/api/cron/price-alarm, vercel.json) this runs the same check that line uses
// (loadPriceStatus: last attempt failed, or no successful sync for ~2 missed runs) over every game,
// and emails support@ while any game is behind — every day until it's fixed — then once more when
// they've all caught up. Its memory is sync_status/price-alarm { failing, at }. docs/catalog.md.

const SITE = 'https://www.tcghaven.org'
const STATE = () => doc(db, 'sync_status', 'price-alarm')
const TIME_ZONE = 'America/Los_Angeles'

const when = (d: Date | null) => d
  ? d.toLocaleString('en-US', { timeZone: TIME_ZONE, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
  : 'never'

export interface PriceAlarmResult { failing: Game[]; emailed: 'alarm' | 'recovered' | null; emailError?: string }

export async function runPriceAlarm(): Promise<PriceAlarmResult> {
  const status = await loadPriceStatus([...ALL_GAMES])
  const failing = status.failedGames

  await ensureAdminAuth()
  const before = ((await getDoc(STATE())).data()?.failing as Game[] | undefined) ?? []

  let emailed: PriceAlarmResult['emailed'] = null
  let emailError: string | undefined
  if (failing.length > 0 || before.length > 0) {
    let mail: Parameters<typeof sendTeamAlertEmail>[0]
    if (failing.length > 0) {
      const lines = await Promise.all(failing.map(async (game) => {
        const s = (await getDoc(doc(db, 'sync_status', game))).data()
        const lastGood = (s?.lastGoodAt as Timestamp | undefined)?.toDate() ?? null
        const error = s?.ok === false && s?.error ? ` Last attempt failed: ${String(s.error).slice(0, 160)}` : ''
        return `${GAME_LABELS[game]} — last good price update ${when(lastGood)}.${error}`
      }))
      const names = failing.map((g) => GAME_LABELS[g]).join(', ')
      mail = {
        tag: 'Prices stalled',
        subject: `[Alert] Card prices stopped updating: ${names}`,
        headline: failing.length === 1 ? `${names} prices have stopped updating` : `${failing.length} games’ prices have stopped updating`,
        lines: [
          ...lines,
          'Collectors see “update failed” on Portfolio until it’s fixed. Run the sync from the staff portal (Sync tab), or `npm run download-cards` on the Mac, and check the GitHub Actions / Vercel Cron logs. This email repeats daily until every game is caught up.',
        ],
        link: `${SITE}/admin/sync`, linkLabel: 'Open the Sync tab',
      }
      emailed = 'alarm'
    } else {
      mail = {
        tag: 'Prices OK',
        subject: '[OK] Card prices are updating again',
        headline: 'Every game’s prices are up to date again',
        lines: [`Caught up: ${before.map((g) => GAME_LABELS[g] ?? g).join(', ')}.`],
        link: `${SITE}/admin/sync`, linkLabel: 'Open the Sync tab',
      }
      emailed = 'recovered'
    }
    if (supportMailConfigured()) {
      const sent = await sendTeamAlertEmail(mail)
      if (!sent.ok) { emailError = sent.error; emailed = null }
    } else {
      emailError = 'RESEND_API_KEY not set'; emailed = null
    }
  }

  // Remember what was failing only once the team's been told, so a lost email is retried tomorrow
  if (emailed || failing.length === 0) {
    await setDoc(STATE(), { failing, at: new Date().toISOString() }, { merge: true })
  }
  return { failing, emailed, ...(emailError ? { emailError } : {}) }
}
