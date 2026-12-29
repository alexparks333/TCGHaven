'use client'

import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/components/auth/AuthProvider'
import { useStore } from '@/lib/store'
import { basisEvents, dayTotals, loadValueDays, localDay, saleGain, sumDay, type BasisEvent, type ValueDay } from '@/lib/valueHistory'
import { useSoldCards } from '@/lib/soldCards'
import type { Game } from '@/lib/types'
import { usePremiumAccess } from '@/components/premium/PremiumProvider'

/** value = worth that day; cost = invested (paid + grading fees); basis = the gain basis of what was held
 *  (lib/entryBaseline.ts); gain = value − basis, plus (with `withSales`) what every sale up to that day
 *  made or lost — the Gains & Losses chart */
export interface TimelineDay { day: string; value: number; cost: number; basis: number; gain: number }

/** The collection's value on each past day — for Portfolio Analytics and the Portfolio's
 *  "Over time" chart, so the two can never disagree. Read from the collector's own daily
 *  snapshots (lib/valueHistory.ts: what they actually had that day, not today's cards priced
 *  backwards), under the same filters as the pie chart: the games picked, hidden groups and the
 *  price floor (both read from the store here, as Portfolio does). Today is always the live
 *  inventory, so a card logged a minute ago shows at once and today's value equals the pie chart's
 *  total. `enabled: false` loads nothing (a chart that isn't showing). */
export function usePortfolioTimeline(games: Game[], enabled = true, withSales = false): {
  dailyValues: TimelineDay[]
  ready: boolean
  /** Haven Premium: the value over time is a Premium feature (nothing is loaded) */
  locked: boolean
} {
  const locked = !usePremiumAccess().unlocked
  const { user } = useAuth()
  const uid = user?.uid
  const cards = useStore((s) => s.cards)
  const priceBaselines = useStore((s) => s.priceBaselines)
  const gradedSources = useStore((s) => s.gradedSources)
  const hiddenGroups = useStore((s) => s.hiddenGroups)
  const calcFloor = useStore((s) => s.calcFloor)
  // Gains & Losses counts sales too: the sold cards load only when that chart is showing
  const soldLoaded = useSoldCards(uid, enabled && withSales && !locked)
  const soldCards = useStore((s) => s.soldCards)
  const [loaded, setLoaded] = useState<{ uid: string | null; days: ValueDay[] }>({ uid: null, days: [] })

  useEffect(() => {
    if (!enabled || locked || !uid) return
    let stale = false
    loadValueDays(uid)
      .then((days) => { if (!stale) setLoaded({ uid, days }) })
      .catch(() => { if (!stale) setLoaded({ uid, days: [] }) })
    return () => { stale = true }
  }, [uid, enabled, locked])

  const today = useMemo<ValueDay>(
    () => ({ day: localDay(), totals: dayTotals(cards, priceBaselines, gradedSources, calcFloor) }),
    [cards, priceBaselines, gradedSources, calcFloor],
  )
  const gamesKey = games.join(',')
  const groupsKey = hiddenGroups.join('\u0000')
  const dailyValues = useMemo(() => {
    const filter = { games: gamesKey ? (gamesKey.split(',') as Game[]) : [], hiddenGroups: groupsKey ? groupsKey.split('\u0000') : [], floor: calcFloor }
    // Running totals by day, under the same game / group filters (and, for copies still owned, the floor
    // by today's price): for days saved without a gain basis, each copy's shift from its price the day
    // added to its basis while it was held (lib/valueHistory.ts basisEvents); with `withSales`, each
    // sale's gain from its sold day on
    const counts = (c: { game: Game; group?: string }) => filter.games.includes(c.game) && (!c.group || !filter.hiddenGroups.includes(c.group))
    const events: BasisEvent[] = []
    for (const c of cards) {
      if (!counts(c) || (calcFloor > 0 && (c.currentPrice ?? c.purchasePrice) < calcFloor)) continue
      events.push(...basisEvents(c, priceBaselines, gradedSources))
    }
    if (withSales) {
      for (const c of soldCards) {
        if (!counts(c)) continue
        events.push({ day: c.soldDate, shift: 0, realized: saleGain(c) }, ...basisEvents(c, {}, {}, c.soldDate))
      }
    }
    events.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
    let ei = 0, realized = 0, shift = 0
    const sum = (d: ValueDay): TimelineDay => {
      const x = sumDay(d.totals, filter)
      while (ei < events.length && events[ei].day <= d.day) { realized += events[ei].realized; shift += events[ei].shift; ei++ }
      const basis = x.k ?? x.e + shift
      return { day: d.day, value: x.v, cost: x.c, basis, gain: x.v - basis + realized }
    }
    const past = loaded.days.filter((d) => d.day < today.day).map(sum)
    return cards.length > 0 || past.length === 0 ? [...past, sum(today)] : past
  }, [loaded.days, today, gamesKey, groupsKey, calcFloor, cards, withSales, soldCards, priceBaselines, gradedSources])

  const ready = loaded.uid === uid && !!uid && (!withSales || soldLoaded)
  return { dailyValues: ready ? dailyValues : [], ready: ready || locked, locked }
}
