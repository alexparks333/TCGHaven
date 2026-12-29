'use client'

import { PrintingTags, LanguageNote } from '@/components/PrintingTags'
import { GradedPriceTag } from '@/components/GradedPriceTag'
import { useState, useMemo, useEffect, useRef, startTransition } from 'react'
import { TrendingUp, TrendingDown, ArrowUpRight, Search, X, Clock, AlertTriangle, SlidersHorizontal, RefreshCw } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useStore, portfolioGames } from '@/lib/store'
import { useShallow } from 'zustand/react/shallow'
import type { PriceStatus } from '@/lib/api/priceStatus'
import { passesSlabFilter, type PortfolioSort } from '@/lib/firebase/preferences'
import { AuthGuard } from '@/components/auth/AuthGuard'
import { cn, formatCurrency, formatPercent, openEbaySearch, cardIdentityKey } from '@/lib/utils'
import { GAME_COLORS, GAME_LABELS, type Game } from '@/lib/types'
import { gainBasis, invested } from '@/lib/entryBaseline'
import dynamic from 'next/dynamic'
import { LogoLoader } from '@/components/LogoLoader'
import { cardImage } from '@/lib/cardImage'
import { CardName } from '@/components/CardName'
import { displayCurrency } from '@/lib/currency'
import { ALL_GAMES } from '@/lib/types'
import { useAuth } from '@/components/auth/AuthProvider'
import { useSoldCards } from '@/lib/soldCards'
import { RollingNumber } from '@/components/RollingNumber'

// The charts library (recharts, ~100 KB) loads with the chart, not with Portfolio — the home page
// (2026-11-30 perf pass). Its placeholder keeps the chart's space so nothing jumps.
const PortfolioPieChart = dynamic(() => import('@/components/portfolio/PortfolioPieChart').then((m) => m.PortfolioPieChart), {
  ssr: false,
  loading: () => <div className="min-h-[18rem]" aria-hidden />,
})


const TIME_LABELS: Record<string, string> = { 'entry': 'Since Entry', '1d': '24H', '7d': '7D', '30d': '30D', '365d': '1Y' }
// `short` is what fits one line on a phone; `label` is shown once there's room for it.
const TIME_FRAME_OPTIONS: { value: 'entry' | '1d' | '7d' | '30d' | '365d'; label: string; short: string }[] = [
  { value: 'entry', label: 'Since Entry', short: 'Entry' },
  { value: '1d', label: '24 Hours', short: '24H' },
  { value: '7d', label: '1 Week', short: '1W' },
  { value: '30d', label: '1 Month', short: '1M' },
  { value: '365d', label: '1 Year', short: '1Y' },
]

// Which shared-history baseline (store.priceBaselines, from /api/price-history) each window uses.
const ROW_STEP = 60
const BASELINE_KEY = { '1d': 'd1', '7d': 'd7', '30d': 'd30', '365d': 'd365' } as const

// "Last seen" Collection Value (2026-12-28, the Owner): opening Portfolio shows, in grey, the value you
// saw last time, then rolls ONCE to today's when the fresh prices are in. Collection Value only — P&L and
// Return are never held: they're always the picked window's (24H, 1W…) numbers from the prices on hand
// (2026-12-29, the Owner: holding them showed −$0.00 / −0.00%). Kept on this device per view (floor,
// games, groups), since each view shows a different value. Older saves also carry pnl / pnlPct: unread.
type SeenTotals = { value: number }
const SEEN_MAX_VIEWS = 30
const seenStorageKey = (uid: string) => `tcghaven:portfolio-seen:${uid}`
function readSeen(uid: string | undefined): Record<string, SeenTotals> {
  if (!uid) return {}
  try { return JSON.parse(localStorage.getItem(seenStorageKey(uid)) ?? '{}') ?? {} } catch { return {} }
}

export default function PortfolioPage() {
  const {
    cards, priceBaselines, gradedSources, priceStatus, priceLoad, pricesRefreshing,
    soldCards, calcFloor, slabFilter, setSlabFilter, activeGames: filterGames, trackedGames, timeFrame, setTimeFrame,
    hiddenGroups, portfolioSort: sort, setPortfolioSort: setSort, includeSold, setIncludeSold,
    showFilters, setShowFilters,
  } = useStore(useShallow((s) => ({ cards: s.cards, priceBaselines: s.priceBaselines, gradedSources: s.gradedSources, priceStatus: s.priceStatus, priceLoad: s.priceLoad, pricesRefreshing: s.pricesRefreshing, soldCards: s.soldCards, calcFloor: s.calcFloor, slabFilter: s.slabFilter, setSlabFilter: s.setSlabFilter, activeGames: s.activeGames, trackedGames: s.trackedGames, timeFrame: s.timeFrame, setTimeFrame: s.setTimeFrame, hiddenGroups: s.hiddenGroups, portfolioSort: s.portfolioSort, setPortfolioSort: s.setPortfolioSort, includeSold: s.includeSold, setIncludeSold: s.setIncludeSold, showFilters: s.showFilters, setShowFilters: s.setShowFilters })))
  // sold cards load only when they count here ("include sold") — lib/soldCards.ts
  const uid = useAuth().user?.uid
  useSoldCards(uid, includeSold)
  // Only games the user tracks (Inventory's game tabs) count toward anything on this page — see
  // portfolioGames() in lib/store.ts.
  const activeGames = useMemo(() => portfolioGames(filterGames, trackedGames), [filterGames, trackedGames])
  const [cardSearch, setCardSearch] = useState('')

  const totalSoldRevenue = useMemo(
    () => soldCards.filter((c) => activeGames.includes(c.game) && (!c.group || !hiddenGroups.includes(c.group))).reduce((s, c) => s + c.soldPrice, 0),
    [soldCards, activeGames, hiddenGroups],
  )

  // All cards enriched + sorted (respects activeGames filter)
  const enriched = useMemo(() => {
    const baselineKey = timeFrame !== 'entry' ? BASELINE_KEY[timeFrame] : null

    return cards
      .filter((c) => activeGames.includes(c.game) && (!c.group || !hiddenGroups.includes(c.group)))
      .map((c) => {
        // An unpriced copy is valued at what was paid — the one rule for every total (Inventory's
        // copyValue, lib/valueHistory.ts)
        const currentPrice = c.currentPrice ?? c.purchasePrice
        const currentVal = currentPrice * c.quantity
        // Money actually spent: what was paid + grading fees (lib/entryBaseline.ts — the one money rule)
        const cost = invested(c)

        let pnl: number
        let pnlPct: number
        let hasPeriodData: boolean
        let periodStartVal: number  // value at period start (for correct total % denominator)

        // A slab valued at PriceCharting's graded price: its 24h–1y windows use the graded history
        // (the baselines come back graded for these slabs) — "—" until that history reaches back
        // far enough; since added is its graded price the day it was logged (lib/entryBaseline.ts).
        if (timeFrame === 'entry') {
          // Since added: measured from the gain basis — what was paid (nothing paid: the price the
          // day it was added) plus grading fees (lib/entryBaseline.ts, one rule with the charts);
          // unknown → no gain shown, never the whole value
          const baseline = gainBasis(c, priceBaselines, gradedSources)
          if (baseline !== null) {
            pnl = (currentPrice - baseline) * c.quantity
            pnlPct = baseline > 0 ? ((currentPrice - baseline) / baseline) * 100 : 0
            periodStartVal = baseline * c.quantity
            hasPeriodData = true
          } else {
            pnl = 0
            pnlPct = 0
            periodStartVal = cost
            hasPeriodData = false
          }
        } else if (baselineKey) {
          // The card's shared-history price at the start of the window. No fallback to a later
          // point (that would fake a 0% change): no price that far back → no data for this window.
          const baseline = priceBaselines[c.id]?.[baselineKey] ?? null
          if (baseline !== null) {
            pnl = (currentPrice - baseline) * c.quantity
            pnlPct = baseline > 0 ? ((currentPrice - baseline) / baseline) * 100 : 0
            periodStartVal = baseline * c.quantity
            hasPeriodData = true
          } else {
            pnl = 0
            pnlPct = 0
            periodStartVal = cost
            hasPeriodData = false
          }
        } else {
          pnl = currentVal - cost
          pnlPct = cost > 0 ? (pnl / cost) * 100 : 0
          periodStartVal = cost
          hasPeriodData = true
        }

        return { ...c, currentPrice, currentVal, cost, pnl, pnlPct, hasPeriodData, periodStartVal }
      })
      .sort((a, b) => {
        if (sort === 'pnl')        return b.pnl - a.pnl
        if (sort === 'pnlAsc')     return a.pnl - b.pnl
        if (sort === 'pnlPct')     return b.pnlPct - a.pnlPct
        if (sort === 'pnlPctAsc')  return a.pnlPct - b.pnlPct
        if (sort === 'value')      return b.currentVal - a.currentVal
        if (sort === 'valueAsc')   return a.currentVal - b.currentVal
        if (sort === 'nameDesc')   return b.name.localeCompare(a.name)
        return a.name.localeCompare(b.name)
      })
  }, [cards, sort, activeGames, timeFrame, priceBaselines, gradedSources, hiddenGroups])

  // Apply calculation floor
  const filtered = useMemo(() => {
    if (!calcFloor) return enriched
    return enriched.filter((c) => (c.currentPrice ?? c.purchasePrice) >= calcFloor)
  }, [enriched, calcFloor])

  const hiddenCount = enriched.length - filtered.length

  // Same card added in separate sessions (different Firestore documents/"lots", e.g. different
  // purchase dates or prices) is combined into one displayed row here — each underlying lot is
  // left untouched, this only affects what's shown. Mirrors InventoryPage's grouping so the two
  // pages agree on what counts as "the same card." Totals above still operate on individual
  // lots, so their numbers are unaffected — grouping only changes row display. Grouped from
  // `filtered` (not the search-filtered list) so Top Performers — which reads this directly,
  // unlike the All Cards table below — isn't affected by whatever the user typed into the All
  // Cards search box.
  const groupedRows = useMemo(() => {
    const groups = new Map<string, typeof filtered>()
    for (const card of filtered) {
      const key = cardIdentityKey(card)
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(card)
    }
    const merged = Array.from(groups.values()).map((lots) => {
      // latest lot (by date added) is the representative for display fields (image, badges, etc.)
      const rep = [...lots].sort((a, b) =>
        (b.createdAt ?? b.purchaseDate ?? '').localeCompare(a.createdAt ?? a.purchaseDate ?? '')
      )[0]
      const quantity = lots.reduce((s, c) => s + c.quantity, 0)
      const cost = lots.reduce((s, c) => s + c.cost, 0)
      const currentVal = lots.reduce((s, c) => s + c.currentVal, 0)
      const pnl = lots.reduce((s, c) => s + c.pnl, 0)
      const periodStartVal = lots.reduce((s, c) => s + c.periodStartVal, 0)
      const hasPeriodData = lots.some((c) => c.hasPeriodData)
      const pnlPct = periodStartVal > 0 ? (pnl / periodStartVal) * 100 : 0
      const currentPrice = quantity > 0 ? currentVal / quantity : rep.currentPrice
      return { ...rep, quantity, cost, currentVal, pnl, pnlPct, hasPeriodData, periodStartVal, currentPrice }
    })
    return merged.sort((a, b) => {
      if (sort === 'pnl')        return b.pnl - a.pnl
      if (sort === 'pnlAsc')     return a.pnl - b.pnl
      if (sort === 'pnlPct')     return b.pnlPct - a.pnlPct
      if (sort === 'pnlPctAsc')  return a.pnlPct - b.pnlPct
      if (sort === 'value')      return b.currentVal - a.currentVal
      if (sort === 'valueAsc')   return a.currentVal - b.currentVal
      if (sort === 'nameDesc')   return b.name.localeCompare(a.name)
      return a.name.localeCompare(b.name)
    })
  }, [filtered, sort])

  // All Cards' own game picker ("All Games" or one game), like Top Performers' — this list only
  const [listGame, setListGame] = useState<Game | 'all'>('all')
  const displayRows = useMemo(() => {
    const q = cardSearch.trim().toLowerCase()
    return groupedRows.filter((c) =>
      (listGame === 'all' || c.game === listGame) &&
      (!q || c.name.toLowerCase().includes(q) || c.set.toLowerCase().includes(q))
    )
  }, [groupedRows, cardSearch, listGame])

  // Rows drawn a screenful at a time, more as the end scrolls near (as Inventory does) — drawing every
  // row of a big collection on open was slow. Totals come from `filtered`, never from the drawn rows.
  const [renderLimit, setRenderLimit] = useState(ROW_STEP)
  const moreRef = useRef<HTMLDivElement>(null)
  useEffect(() => { setRenderLimit(ROW_STEP) }, [cardSearch, listGame, sort])
  useEffect(() => {
    const el = moreRef.current
    if (!el) return
    // The next rows are built as a background update (startTransition): React stops to handle a touch
    // part-way through. Built in one go, a batch froze the page mid-fling on iPhone — a swipe to stop
    // or reverse did nothing until the glide ended (2026-12-07). One step per batch, not two.
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) startTransition(() => setRenderLimit((n) => n + ROW_STEP))
    }, { rootMargin: '1200px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [renderLimit, displayRows])

  // Totals: for a time period, only count cards that have period data
  const totals = useMemo(() => {
    const value = filtered.reduce((s, c) => s + c.currentVal, 0)
    const cardCost = filtered.reduce((s, c) => s + c.cost, 0)
    const adjustedCost = cardCost - (includeSold ? totalSoldRevenue : 0)

    let pnl: number
    let pnlPct: number

    if (timeFrame !== 'entry') {
      // 1D / 7D / 30D — only count cards that have a genuine price from before the window
      const periodCards = filtered.filter((c) => c.hasPeriodData)
      pnl = periodCards.reduce((s, c) => s + c.pnl, 0)
      // Use the period-start value as denominator so % return is relative to where we were
      const periodBase = periodCards.reduce((s, c) => s + c.periodStartVal, 0)
      pnlPct = periodBase > 0 ? (pnl / periodBase) * 100 : 0
    } else {
      pnl = filtered.reduce((s, c) => s + c.pnl, 0)
      // periodStartVal for 'entry' = gain basis × qty (lib/entryBaseline.ts gainBasis)
      const entryBase = filtered.reduce((s, c) => s + c.periodStartVal, 0)
      pnlPct = entryBase > 0 ? (pnl / entryBase) * 100 : 0
    }

    return { value, cardCost, adjustedCost, pnl, pnlPct }
  }, [filtered, includeSold, totalSoldRevenue, timeFrame])

  // Replaying the price update (tap the "Prices updated …" chip — 2026-12-15): the totals jump away,
  // look "Updating…" for a moment, then roll back to the real numbers — so the roll can be seen on a day
  // prices haven't changed. Taps take turns: one flips P&L and Return to the other side (a gain shown as
  // a loss, or the reverse) so the + / − rolls too; the next keeps the sign with a different amount.
  // Nothing is saved; it's only what's shown.
  const [demo, setDemo] = useState<{ value: number; pnl: number; pnlPct: number } | null>(null)
  const demoUpdating = demo !== null
  const demoTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const demoFlip = useRef(false)
  useEffect(() => () => { if (demoTimer.current) clearTimeout(demoTimer.current) }, [])
  const replayRoll = () => {
    if (demoTimer.current) clearTimeout(demoTimer.current)
    demoFlip.current = !demoFlip.current
    const jitter = 0.02 + Math.random() * 0.04            // 2–6% of the collection's value
    const sign = totals.pnl >= 0 ? 1 : -1
    const shift = Math.max(Math.abs(totals.pnl), totals.value * 0.01) + totals.value * jitter
    const pnl = demoFlip.current ? -sign * shift : sign * (Math.abs(totals.pnl) + totals.value * jitter)
    const base = totals.value - totals.pnl                 // what the P&L is measured against
    setDemo({ value: base + pnl, pnl, pnlPct: base > 0 ? (pnl / base) * 100 : 0 })
    demoTimer.current = setTimeout(() => setDemo(null), 2600)
  }

  // Last seen → today's, in one roll. While prices are refreshing (or for a moment when the page first
  // shows numbers that differ from last time), the tiles hold the last-seen numbers in grey; whatever
  // lands in between (cached prices, live prices, baselines) doesn't move them. When the hold ends they
  // roll once to the live totals.
  const viewKey = `v|${calcFloor}|${[...activeGames].sort().join(',')}|${[...hiddenGroups].sort().join(',')}`
  const seen = useRef<Record<string, SeenTotals> | null>(null)
  if (seen.current === null && uid) seen.current = readSeen(uid)
  const lastSeen = seen.current?.[viewKey] ?? null
  const differsFromSeen = lastSeen !== null && formatCurrency(lastSeen.value) !== formatCurrency(totals.value)
  const [settling, setSettling] = useState(true)
  useEffect(() => {
    if (!priceLoad.complete || !settling) return
    const t = setTimeout(() => setSettling(false), 700)
    return () => clearTimeout(t)
  }, [priceLoad.complete, settling])
  const holding = lastSeen !== null && (pricesRefreshing || (settling && differsFromSeen))
  // Remember what's on screen whenever it's the real, settled numbers
  useEffect(() => {
    if (!uid || holding || demo !== null || !priceLoad.complete) return
    const map = seen.current ?? {}
    const prev = map[viewKey]
    if (prev && prev.value === totals.value) return
    delete map[viewKey]   // re-added last: the most recently seen views are the ones kept
    map[viewKey] = { value: totals.value }
    const keys = Object.keys(map)
    for (const k of keys.slice(0, Math.max(0, keys.length - SEEN_MAX_VIEWS))) delete map[k]
    seen.current = map
    try { localStorage.setItem(seenStorageKey(uid), JSON.stringify(map)) } catch { /* full or blocked: fine */ }
  }, [uid, holding, demo, priceLoad.complete, viewKey, totals.value])

  // Only Collection Value takes the last-seen number; P&L and Return always show the window's own
  const shown = demo !== null ? { ...totals, ...demo } : holding && lastSeen ? { ...totals, value: lastSeen.value } : totals
  const pnlStale = pricesRefreshing || demoUpdating
  const staleLook = pnlStale || holding


  // By-game breakdown — respects floor + activeGames but always shows selected games
  const byGame = useMemo(() => {
    return [...ALL_GAMES]
      .filter((g) => activeGames.includes(g))
      .map((game) => {
        const gc = cards.filter(
          (c) =>
            c.game === game &&
            (!c.group || !hiddenGroups.includes(c.group)) &&
            (calcFloor === 0 || (c.currentPrice ?? c.purchasePrice) >= calcFloor),
        )
        const value = gc.reduce((s, c) => s + (c.currentPrice ?? c.purchasePrice) * c.quantity, 0)
        return { name: GAME_LABELS[game], value, color: GAME_COLORS[game], count: gc.length, game }
      })
  }, [cards, calcFloor, activeGames, hiddenGroups])

  // Top Performers' game picker: "All Games" or one game the collection has cards in. Works
  // together with the time frame (groupedRows already carries the window's P&L).
  const [performerGame, setPerformerGame] = useState<Game | 'all'>('all')
  const performerGames = useMemo(() => byGame.filter((g) => g.count > 0), [byGame])
  const shownGame = performerGame !== 'all' && performerGames.some((g) => g.game === performerGame) ? performerGame : 'all'
  const shownListGame = listGame !== 'all' && performerGames.some((g) => g.game === listGame) ? listGame : 'all'
  // The picked game has no cards here any more (untracked, filtered out): back to All Games
  useEffect(() => { if (listGame !== shownListGame) setListGame('all') }, [listGame, shownListGame])
  // …and with All Cards / Graded / Raw — only Top Performers: a slab moves by tens or hundreds of
  // dollars a day and would crowd every raw card out of the list. The rest of the page counts all.
  const performerRows = useMemo(
    () => groupedRows.filter((c) => (shownGame === 'all' || c.game === shownGame) && passesSlabFilter(c, slabFilter)),
    [groupedRows, shownGame, slabFilter],
  )

  const router = useRouter()
  const periodLabel = TIME_LABELS[timeFrame]
  const showHistoryNote = timeFrame !== 'entry'
  const periodCardCount = filtered.filter((c) => c.hasPeriodData).length
  // A window no card has a price that far back for (2026-12-17, the Owner: "1 Year" showed $0.00 and an
  // empty Top Performers with no word why). Daily prices are only kept since late November 2026, so a
  // window longer than that has nothing to compare with yet — say so, and point at the longest window
  // that does have history.
  const windowHasHistory = (tf: typeof timeFrame) => tf === 'entry' || Object.values(priceBaselines).some((b) => b?.[BASELINE_KEY[tf]] != null)
  const noWindowHistory = showHistoryNote && periodCardCount === 0
  const windowAgo = { entry: '', '1d': '24 hours', '7d': 'a week', '30d': 'a month', '365d': 'a year' }[timeFrame]
  const longestWithHistory = (['30d', '7d', '1d'] as const).find((tf) => windowHasHistory(tf))
  const tryInstead = longestWithHistory ? TIME_FRAME_OPTIONS.find((o) => o.value === longestWithHistory)!.label : 'Since Entry'
  const noHistoryText = `No prices from ${windowAgo} ago yet — TCG Haven saves every card's price once a day, so ${TIME_FRAME_OPTIONS.find((o) => o.value === timeFrame)!.label} fills in by itself as that history builds up. Try ${tryInstead} for now.`

  // Same logo loader every page uses, held until this session's prices and window baselines have
  // actually arrived (components/PriceAutoUpdater.tsx) — so the page never shows stale values or
  // a false "no price history" note that fills in a second later.
  if (!priceLoad.complete) {
    return (
      <AuthGuard>
        <LogoLoader label="Loading prices…" progress={priceLoad.total > 0 ? { done: priceLoad.done, total: priceLoad.total } : undefined} />
      </AuthGuard>
    )
  }

  // Sort — orders Top Performers and the All Cards list alike, so it sits above both: on a computer
  // on the right of the Time Frame row; on a phone under the charts, just above Top Performers
  // (2026-11-20 — under the Time Frame it sat far from the lists it sorts)
  const sortControl = (place: string) => (
        <label className={cn('flex items-center gap-2 shrink-0', place)}>
          <span className="whitespace-nowrap text-xs text-slate-500 uppercase tracking-wide font-semibold">Sort</span>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as PortfolioSort)}
            className="bg-slate-900 border border-slate-700 rounded-xl pl-4 pr-9 py-2 text-sm font-medium text-ink shadow-[0_2px_4px_rgba(90,60,20,0.12)] hover:border-slate-600 focus:outline-none focus:border-violet-500/60 cursor-pointer"
          >
              <optgroup label="P&amp;L $">
                <option value="pnl">Best P&amp;L $</option>
                <option value="pnlAsc">Worst P&amp;L $</option>
              </optgroup>
              <optgroup label="P&amp;L %">
                <option value="pnlPct">Best P&amp;L %</option>
                <option value="pnlPctAsc">Worst P&amp;L %</option>
              </optgroup>
              <optgroup label="Value">
                <option value="value">Highest Value</option>
                <option value="valueAsc">Lowest Value</option>
              </optgroup>
              <optgroup label="Name">
                <option value="name">Name A → Z</option>
                <option value="nameDesc">Name Z → A</option>
              </optgroup>
          </select>
        </label>
  )

  return (
    <AuthGuard>
      <div>

        {/* Header — stacks on phones so the update status doesn't crush the title */}
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between mb-4 md:mb-6">
          {/* On desktop this row dissolves (md:contents) so Filters lands far right, after the status */}
          <div className="flex items-start justify-between gap-3 md:contents">
            <div className="min-w-0 md:mr-auto flex flex-col items-start gap-1">
              <h1 className="text-2xl font-bold text-ink">Portfolio</h1>
              {/* Phone: the update status on its own line under the title, one line high whatever it says —
                  beside the title, "Checking prices…" fit but "Prices updated today 8:01 AM" wrapped below
                  and pushed the page down (2026-12-15) */}
              <div className="md:hidden h-5 flex items-center"><PriceUpdateStatus status={priceStatus} refreshing={pricesRefreshing || demoUpdating} onReplay={replayRoll} compact /></div>
            </div>
            {/* Opens the FilterPanel above the page (ClientWrapper) */}
            <button
              onClick={() => setShowFilters(!showFilters)}
              // A real button in the same colour as the cards around it: a soft shadow that lifts on hover; filled when the panel is open
              className={`md:order-last shrink-0 flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border text-[0.8125rem] font-semibold transition-all active:translate-y-px ${
                showFilters
                  ? 'bg-violet-600 border-violet-600 text-white shadow-inner'
                  : 'bg-slate-900/70 border-slate-800 text-ink shadow-[0_2px_4px_rgba(90,60,20,0.18)] hover:shadow-[0_4px_8px_rgba(90,60,20,0.22)] hover:border-slate-700 hover:-translate-y-px'
              }`}
              aria-expanded={showFilters}
            >
              <SlidersHorizontal size={15} />
              Filters
              {calcFloor > 0 && <span className={`text-[0.5625rem] font-bold px-1.5 py-0.5 rounded-full leading-none ${showFilters ? 'bg-white text-violet-700' : 'bg-violet-600 text-white'}`}>ON</span>}
            </button>
          </div>
          <div className="hidden md:flex items-center gap-2">
            <PriceUpdateStatus status={priceStatus} refreshing={pricesRefreshing || demoUpdating} onReplay={replayRoll} />
          </div>
        </div>

        {/* Stat tiles */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4 mb-8">
          <div
            className="stat-card cursor-pointer hover:ring-1 hover:ring-violet-500/50 transition-all"
            onClick={() => router.push('/portfolio/analytics?metric=value')}
          >
            <span className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Collection Value</span>
            <span className="text-2xl md:text-3xl font-bold text-ink"><RollingNumber value={formatCurrency(shown.value)} updating={staleLook} /><span className="ml-1 align-baseline text-xs font-semibold uppercase tracking-wide text-slate-500">{displayCurrency().code}</span></span>
            {calcFloor > 0 && <span className="text-[0.625rem] text-slate-600">floor {formatCurrency(calcFloor)}</span>}
          </div>
          <div
            className="stat-card cursor-pointer hover:ring-1 hover:ring-violet-500/50 transition-all"
            onClick={() => router.push('/portfolio/analytics?metric=cost')}
          >
            <div className="flex items-center gap-2 mb-1">
              <span className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Total Invested</span>
              {timeFrame === 'entry' && (
                <button
                  onClick={(e) => { e.stopPropagation(); setIncludeSold(!includeSold) }}
                  title={includeSold ? 'Click to remove sold proceeds' : 'Click to subtract sold proceeds from cost basis'}
                  className={`text-[0.625rem] font-bold px-2 py-0.5 rounded-full border transition-all ${
                    includeSold
                      ? 'bg-emerald-600 border-emerald-500 text-white'
                      : 'bg-slate-800 border-slate-700 text-slate-500 hover:text-slate-300 hover:border-slate-600'
                  }`}
                >
                  - sold
                </button>
              )}
            </div>
            <span className="text-xl md:text-2xl font-bold text-ink"><RollingNumber value={formatCurrency(totals.adjustedCost)} /></span>
            {includeSold && totalSoldRevenue > 0 && timeFrame === 'entry' && (
              <span className="text-[0.6875rem] text-slate-500 mt-0.5">
                cards {formatCurrency(totals.cardCost)} · sold -{formatCurrency(totalSoldRevenue)}
              </span>
            )}
          </div>
          <div
            className="stat-card cursor-pointer hover:ring-1 hover:ring-violet-500/50 transition-all"
            onClick={() => router.push('/portfolio/analytics?metric=pnl')}
          >
            <span className="text-xs text-slate-500 uppercase tracking-wide font-semibold">
              {periodLabel} P&L
            </span>
            {noWindowHistory
              ? <span className="text-xl md:text-2xl font-bold text-slate-500">—</span>
              : <span className={`text-xl md:text-2xl font-bold ${shown.pnl >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                  <RollingNumber value={`${shown.pnl > 0 ? '+' : ''}${formatCurrency(shown.pnl)}`} updating={pnlStale} />
                </span>}
            {showHistoryNote
              ? <span className="text-[0.625rem] text-slate-500">{noWindowHistory ? `No prices from ${windowAgo} ago yet` : `${periodCardCount} card${periodCardCount !== 1 ? 's' : ''} w/ history`}</span>
              : (totals.pnl >= 0 ? <TrendingUp size={14} className="text-emerald-500" /> : <TrendingDown size={14} className="text-red-500" />)
            }
          </div>
          <div
            className="stat-card cursor-pointer hover:ring-1 hover:ring-violet-500/50 transition-all"
            onClick={() => router.push('/portfolio/analytics?metric=return')}
          >
            <span className="text-xs text-slate-500 uppercase tracking-wide font-semibold">
              {periodLabel} Return
            </span>
            {noWindowHistory
              ? <span className="text-xl md:text-2xl font-bold text-slate-500">—</span>
              : <span className={`text-xl md:text-2xl font-bold ${shown.pnlPct >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                  <RollingNumber value={formatPercent(shown.pnlPct)} updating={pnlStale} />
                </span>}
            {showHistoryNote && (
              <span className="text-[0.625rem] text-slate-500">
                {noWindowHistory ? `No prices from ${windowAgo} ago yet` : `${periodCardCount} card${periodCardCount !== 1 ? 's' : ''} w/ history`}
              </span>
            )}
          </div>
        </div>

        {/* Time frame — drives Top Performers' per-card P&L below; Collection Value above is
            never affected, since that's just current market value with no time dimension. */}
        <div className="flex flex-col lg:flex-row lg:items-center phoneland:flex-row phoneland:items-center gap-3 mb-4">
        <div className="flex items-center gap-1.5 lg:gap-2 min-w-0 lg:flex-1 phoneland:flex-1">
          <span className="shrink-0 whitespace-nowrap text-xs text-slate-500 uppercase tracking-wide font-semibold mr-1">Time Frame</span>
          {TIME_FRAME_OPTIONS.map(({ value, label, short }) => (
            <button
              key={value}
              onClick={() => setTimeFrame(value)}
              aria-label={label}
              title={windowHasHistory(value) ? undefined : `Not enough price history for ${label} yet`}
              className={`flex-1 min-w-0 lg:flex-none whitespace-nowrap text-xs px-1 lg:px-3 py-1.5 rounded-full border font-medium transition-all ${
                timeFrame === value
                  ? 'bg-violet-600/20 border-violet-500/40 text-violet-700'
                  : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200 hover:border-slate-600'
              } ${windowHasHistory(value) ? '' : 'border-dashed opacity-70'}`}
            >
              <span className="lg:hidden">{short}</span>
              <span className="hidden lg:inline">{label}</span>
            </button>
          ))}
        </div>
        {sortControl('hidden lg:flex phoneland:flex')}
        </div>
        {noWindowHistory && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-400/50 bg-amber-100/40 px-3 py-2.5 text-xs text-amber-800">
            <Clock size={14} className="shrink-0 mt-0.5" />
            <span>
              {noHistoryText}{' '}
              <button onClick={() => setTimeFrame(longestWithHistory ?? 'entry')} className="font-semibold underline underline-offset-2">Show {tryInstead}</button>
            </span>
          </div>
        )}

        {/* Circle chart: the collection's value by game (it replaced the By Game cards, 2026-11-15) —
            beside Top Performers on wide screens and on a phone turned sideways (phoneland), above
            it on a phone held upright */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(15rem,1fr)_2fr] phoneland:grid-cols-[minmax(14rem,1fr)_1.6fr] gap-4 mb-8">
        <div className="card-glass p-6 flex flex-col">
          {byGame.some((g) => g.value > 0)
            ? <PortfolioPieChart data={byGame.filter((g) => g.value > 0)} games={activeGames} />
            : <>
                <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wide mb-4">Value by Game</h3>
                <div className="text-center text-slate-600 py-10 text-sm">No cards yet</div>
              </>}
        </div>
        {sortControl('lg:hidden phoneland:hidden justify-self-end')}
        <div className="card-glass p-6 min-w-0">
          <div className="flex items-start justify-between gap-3 mb-4">
            <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wide">
              Top Performers
              {showHistoryNote && <span className="ml-2 text-[0.625rem] text-violet-600 font-normal normal-case">{periodLabel} change</span>}
              {calcFloor > 0 && <span className="ml-2 text-[0.625rem] text-slate-600 font-normal normal-case">≥ {formatCurrency(calcFloor)}</span>}
            </h3>
            {/* Phone: the game picker stacks under the toggle (side by side it ran off the screen) */}
            {/* …and on a sideways phone too, where Top Performers shares the width with the chart */}
            <div className="shrink-0 flex flex-col items-end gap-2 sm:flex-row sm:items-center sm:flex-wrap sm:justify-end phoneland:flex-col phoneland:items-end">
            {/* All Cards / Graded / Raw */}
            <div role="radiogroup" aria-label="Top performers: which cards" className="flex items-center rounded-full border border-slate-700 bg-slate-900 p-0.5">
              {([['all', 'All Cards'], ['graded', 'Graded'], ['raw', 'Raw']] as const).map(([value, label]) => (
                <button
                  key={value}
                  role="radio"
                  aria-checked={slabFilter === value}
                  onClick={() => setSlabFilter(value)}
                  className={`text-xs font-medium px-2.5 py-1 rounded-full transition-colors ${slabFilter === value ? 'bg-violet-600/20 text-violet-700' : 'text-slate-500 hover:text-ink'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {performerGames.length > 0 && (
              <select
                value={shownGame}
                onChange={(e) => setPerformerGame(e.target.value as Game | 'all')}
                aria-label="Show top performers for"
                className="shrink-0 text-xs font-medium bg-slate-900 border border-slate-700 text-slate-300 rounded-full pl-3 pr-7 py-1.5 focus:outline-none focus:border-violet-500/60"
              >
                <option value="all">All Games</option>
                {performerGames.map((g) => <option key={g.game} value={g.game}>{g.name}</option>)}
              </select>
            )}
            </div>
          </div>
          <div className="flex flex-col gap-3">
            {performerRows.filter((c) => c.hasPeriodData).slice(0, 5).map((c) => (
              <div key={c.id}
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey) { openEbaySearch(c); return }
                  router.push(`/portfolio/${c.id}`)
                }}
                title="Click to view card · ⌘/Ctrl+Click to search eBay sold listings"
                className="flex items-center gap-3 hover:bg-slate-800/40 rounded-xl p-2 -mx-2 transition-colors group cursor-pointer"
              >
                {c.imageUrl ? (
                  <img loading="lazy" decoding="async" src={cardImage(c.imageUrl, 'thumb')} alt={c.name} className="w-[2.875rem] h-16 md:w-[3.25rem] md:h-[4.5rem] object-contain rounded-md" />
                ) : (
                  <div className="w-[2.875rem] h-16 md:w-[3.25rem] md:h-[4.5rem] bg-slate-800 rounded-md flex items-center justify-center text-xs text-slate-600">#{c.number}</div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-medium text-ink text-sm truncate"><CardName name={c.name} /></span>
                    {c.quantity > 1 && (
                      <span className="text-[0.625rem] font-bold px-1.5 py-0.5 rounded bg-slate-700/80 text-slate-300 border border-slate-600/50 shrink-0">
                        ×{c.quantity}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 truncate">
                    {GAME_LABELS[c.game]} · {c.set} · {formatCurrency(c.currentPrice)} ea
                  </div>
                  <GradedPriceTag card={c} className="mt-0.5" />
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-medium text-ink">{formatCurrency(c.currentVal)}</div>
                  <div className={`text-xs font-medium ${c.pnl >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                    {c.pnl >= 0 ? '+' : ''}{formatCurrency(c.pnl)}
                  </div>
                </div>
                <ArrowUpRight size={14} className="text-slate-600 group-hover:text-slate-400 transition-colors" />
              </div>
            ))}
            {performerRows.length === 0 && (
              <div className="text-center text-slate-600 py-8 text-sm">
                {calcFloor > 0
                  ? `No cards above ${formatCurrency(calcFloor)}. Lower your calculation floor.`
                  : 'Add cards to your inventory to see them here.'}
              </div>
            )}
            {showHistoryNote && performerRows.filter((c) => c.hasPeriodData).length === 0 && performerRows.length > 0 && (
              <div className="text-center text-slate-600 py-8 text-sm">
                {noHistoryText}
              </div>
            )}
          </div>
        </div>

        </div>

        {/* All Cards table */}
        <div className="card-glass overflow-hidden">
          <div className="flex flex-col gap-3 px-5 py-4 border-b border-slate-800">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap min-w-0">
                <h3 className="text-sm font-semibold text-ink">All Cards</h3>
                {hiddenCount > 0 && (
                  <span className="text-[0.625rem] font-bold px-2 py-0.5 rounded-full bg-amber-200/40 text-amber-600 border border-amber-300/40">
                    {hiddenCount} hidden
                  </span>
                )}
                {cardSearch && (
                  <span className="text-[0.625rem] font-bold px-2 py-0.5 rounded-full bg-violet-200/40 text-violet-600 border border-violet-300/40">
                    {displayRows.length} result{displayRows.length !== 1 ? 's' : ''}
                  </span>
                )}
              </div>
              {/* The list's game picker (same look as Top Performers') */}
              {performerGames.length > 0 && (
                <select
                  value={shownListGame}
                  onChange={(e) => setListGame(e.target.value as Game | 'all')}
                  aria-label="Show cards for"
                  className="shrink-0 text-xs font-medium bg-slate-900 border border-slate-700 text-slate-300 rounded-full pl-3 pr-7 py-1.5 focus:outline-none focus:border-violet-500/60"
                >
                  <option value="all">All Games</option>
                  {performerGames.map((g) => <option key={g.game} value={g.game}>{g.name}</option>)}
                </select>
              )}
            </div>
            {/* Search box */}
            <div className="relative">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
              <input
                type="text"
                placeholder="Search by name or set…"
                value={cardSearch}
                onChange={(e) => setCardSearch(e.target.value)}
                className="w-full bg-slate-900 border border-slate-800 rounded-lg pl-8 pr-8 py-1.5 text-xs text-ink placeholder-slate-600 focus:outline-none focus:border-violet-500 transition-colors"
              />
              {cardSearch && (
                <button onClick={() => setCardSearch('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-ink transition-colors">
                  <X size={12} />
                </button>
              )}
            </div>
          </div>

          {showHistoryNote && periodCardCount === 0 && displayRows.length > 0 && (
            <div className="px-5 py-3 bg-slate-900/60 border-b border-slate-800 text-xs text-slate-500 flex items-center gap-2">
              <span className="text-amber-600">⚠</span>
              {noHistoryText}
            </div>
          )}
          <div className="hidden md:grid grid-cols-[2fr_1fr_1fr_1fr_40px] gap-4 px-5 py-3 border-b border-slate-800 text-xs font-semibold text-slate-500 uppercase tracking-wide">
            <span>Card</span>
            <span>Game</span>
            <span>Cost</span>
            <span>Value · {periodLabel} P&L</span>
            <span></span>
          </div>

          {displayRows.slice(0, renderLimit).map((card) => (
            <div
              key={card.id}
              onClick={(e) => {
                if (e.ctrlKey || e.metaKey) { openEbaySearch(card); return }
                router.push(`/portfolio/${card.id}`)
              }}
              title="Click to view card · ⌘/Ctrl+Click to search eBay sold listings"
              className="grid grid-cols-[1fr_auto] items-center md:grid-cols-[2fr_1fr_1fr_1fr_40px] gap-3 md:gap-4 px-4 md:px-5 py-2.5 md:py-2 border-b border-slate-800/50 last:border-0 hover:bg-slate-800/20 transition-colors group cursor-pointer"
            >
              <div className="flex items-center gap-3">
                {/* On phones the ×N badge sits on the thumbnail's corner, so a long name can't push it
                    onto its own line; on the web it stays next to the name. */}
                <div className="relative shrink-0">
                  {card.imageUrl
                    ? <img loading="lazy" decoding="async" src={cardImage(card.imageUrl, 'thumb')} alt={card.name} className="w-[2.875rem] h-16 md:w-[3.25rem] md:h-[4.5rem] object-contain rounded-md" />
                    : <div className="w-[2.875rem] h-16 md:w-[3.25rem] md:h-[4.5rem] bg-slate-800 rounded-md flex items-center justify-center text-xs text-slate-600">{card.number || '?'}</div>
                  }
                  {card.quantity > 1 && <span className="md:hidden absolute -top-1.5 -right-2 min-w-[1.125rem] text-center text-[0.5625rem] font-bold leading-none px-1 py-[0.1875rem] rounded-full bg-violet-700 text-white ring-2 ring-slate-900">×{card.quantity}</span>}
                </div>
                <div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-semibold text-ink text-sm"><CardName name={card.name} /></span>
                    {card.quantity > 1 && (
                      <span className="hidden md:inline text-[0.625rem] font-bold px-1.5 py-0.5 rounded bg-slate-700/80 text-slate-300 border border-slate-600/50">
                        ×{card.quantity}
                      </span>
                    )}
                    {card.group && (
                      <span className="text-[0.625rem] font-bold px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-600 border border-violet-500/20">
                        {card.group}
                      </span>
                    )}
                    {card.gradingCompany && (
                      <span className="text-[0.625rem] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-600 border border-amber-500/30">
                        {card.gradingCompany}{card.grade ? ` ${card.grade}` : ''}
                      </span>
                    )}
                    {card.nexus && (
                      <span className="text-[0.625rem] font-bold uppercase px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-600 border border-blue-500/30">
                        Nexus
                      </span>
                    )}
                    <PrintingTags card={card} />
                  </div>
                  <div className="text-xs text-slate-500">
                    {card.set}
                    {' · '}{formatCurrency(card.currentPrice)} ea
                  </div>
                  <LanguageNote language={card.language} />
                  <GradedPriceTag card={card} className="mt-1" />
                </div>
              </div>
              <div className="hidden md:flex items-center">
                <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: GAME_COLORS[card.game] + '22', color: GAME_COLORS[card.game] }}>{GAME_LABELS[card.game]}</span>
              </div>
              <div className="hidden md:flex text-sm text-slate-300 items-center">{formatCurrency(card.cost)}</div>
              {/* Value with the $ gained/lost over the selected window underneath — the same price
                  block Inventory uses, on phones and the web alike. On phones the columns either side
                  are hidden, leaving just the card and this. */}
              <div className="text-right md:text-left md:flex md:flex-col md:justify-center">
                <div className="text-sm text-ink font-semibold">{formatCurrency(card.currentVal)}</div>
                <div className={`text-xs font-medium ${
                  periodLabel && !card.hasPeriodData ? 'text-slate-600' : card.pnl >= 0 ? 'text-emerald-600' : 'text-red-600'
                }`}>
                  {periodLabel && !card.hasPeriodData ? '—' : `${card.pnl >= 0 ? '+' : ''}${formatCurrency(card.pnl)}`}
                </div>
              </div>
              <div className="hidden md:flex items-center justify-end"><ArrowUpRight size={14} className="text-slate-600 group-hover:text-slate-400 transition-colors" /></div>
            </div>
          ))}

          {displayRows.length > renderLimit && <div ref={moreRef} className="h-12" aria-hidden />}
          {displayRows.length === 0 && (
            <div className="text-center text-slate-600 py-16 text-sm">
              {cardSearch
                ? `No cards match "${cardSearch}".`
                : listGame !== 'all'
                ? `No ${GAME_LABELS[listGame]} cards here.`
                : calcFloor > 0
                ? `No cards above ${formatCurrency(calcFloor)}. Lower your calculation floor or turn off the filter.`
                : 'No cards in portfolio. Add cards in the Inventory section.'}
            </div>
          )}
        </div>
      </div>
    </AuthGuard>
  )
}

// Replaces the old manual "Refresh Prices" button: everyone's prices come from the same
// scheduled catalog sync (twice a day — see components/PriceAutoUpdater.tsx), so this just says when
// that last happened, and turns into a warning if the latest scheduled update didn't go through
// (failed, or overdue) so a broken sync can't go unnoticed. See lib/api/priceStatus.ts.
function PriceUpdateStatus({ status, refreshing, onReplay, compact }: { status: PriceStatus | null; refreshing?: boolean; onReplay?: () => void; compact?: boolean }) {
  const when = status?.updatedAt ? formatUpdatedAt(status.updatedAt) : null
  // compact: the phone's copy beside the title — smaller text, icon and padding, shorter words
  const size = compact ? 'gap-1 text-[0.625rem] rounded-md px-1.5 py-0.5' : 'gap-1.5 text-[0.6875rem] rounded-lg px-2.5 py-1.5'
  const icon = compact ? 11 : 13
  // Fresh prices on their way: the totals show the last known ones and roll to the new (2026-12-15)
  if (refreshing) {
    return (
      <div className={`flex items-center whitespace-nowrap text-slate-500 bg-slate-800/60 border border-slate-700/50 ${size}`} role="status">
        <RefreshCw size={icon} className="shrink-0 animate-spin" />
        <span className="truncate stale-breathe">Updating prices…</span>
      </div>
    )
  }
  if (status?.failed) {
    return (
      <div
        className={`flex items-center font-semibold text-red-700 bg-red-100/60 border border-red-300 ${size}`}
        title={`Latest scheduled price update didn't go through for: ${status.failedGames.join(', ')}`}
      >
        <AlertTriangle size={icon} className="shrink-0" />
        <span>Price update failed{when ? ` — showing prices from ${when}` : ''}</span>
      </div>
    )
  }
  // Tapping it replays the price update (the totals roll), for seeing it when prices haven't changed
  return (
    <button type="button" onClick={onReplay} title="Tap to replay the price update" className={`flex items-center whitespace-nowrap text-slate-400 bg-slate-800/60 border border-slate-700/50 ${size}`}>
      <Clock size={icon} className="shrink-0" />
      <span className="truncate">{status === null ? 'Checking prices…' : when ? `Prices updated ${when}` : 'Prices not synced yet'}</span>
    </button>
  )
}

function formatUpdatedAt(d: Date): string {
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const today = new Date()
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return `today ${time}`
  if (d.toDateString() === yesterday.toDateString()) return `yesterday ${time}`
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`
}
