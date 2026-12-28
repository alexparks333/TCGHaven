'use client'

import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useAuth } from '@/components/auth/AuthProvider'
import { useStore } from '@/lib/store'
import { useShallow } from 'zustand/react/shallow'
import { authFetch } from '@/lib/firebase/authFetch'
import { loadPriceStatus } from '@/lib/api/priceStatus'
import { doc, getDoc, type Timestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import { catalogKeyFor } from '@/lib/types'
import type { Card, Game } from '@/lib/types'
import type { GradedSource } from '@/lib/api/gradedPrices'
import { ALL_GAMES } from '@/lib/types'

// Prices live ONLY in the shared catalog (refreshed twice a day by the scheduled sync) — nothing is
// ever copied onto a user's own cards anymore. This (mounted once in ClientWrapper, renders
// nothing) just reads:
//
//  1. Live prices for the user's cards, from app/api/prices/* — in-memory catalog lookups on the
//     server, so zero Firestore reads — laid over each card in memory (store.applyLivePrices).
//  2. Each card's price at the start of each Portfolio window (24h/7d/30d/365d ago), from the
//     shared price history via app/api/price-history ("baselines").
//  3. The shared price-update status for Portfolio's "Prices updated …" line.
//
// It reloads when the catalog has synced since the last load, when the set of owned cards
// changes, every CHECK_EVERY_MS, and when the tab comes back.

const CHECK_EVERY_MS = 15 * 60 * 1000

// Per-game batch price endpoints — in-memory catalog lookups server-side, no live external fetch.
const PRICE_ROUTES: Record<Game, { url: string; payload: (c: Card) => object }> = {
  // edition/finish pick the exact printing; language 'ja' prices from the Japanese catalog
  pokemon:   { url: '/api/prices/pokemon',   payload: (c) => ({ id: c.id, apiId: c.apiId, isFoil: c.isFoil, edition: c.edition, finish: c.finish, language: c.language }) },
  lorcana:   { url: '/api/prices/lorcana',   payload: (c) => ({ id: c.id, apiId: c.apiId, isFoil: c.isFoil, edition: c.edition, finish: c.finish }) },
  riftbound: { url: '/api/prices/riftbound', payload: (c) => ({ id: c.id, apiId: c.apiId, isFoil: c.isFoil, edition: c.edition, finish: c.finish }) },
  // (Lorcana / Riftbound / Magic: finish picks the exact printing — Cold Foil / Holofoil / Foil Etched)
  // No isFoil — a One Piece "Parallel" print is its own catalog id, not a foil toggle of the
  // base card (see app/api/prices/onepiece/route.ts).
  onepiece:  { url: '/api/prices/onepiece',  payload: (c) => ({ id: c.id, apiId: c.apiId }) },
  mtg:       { url: '/api/prices/mtg',       payload: (c) => ({ id: c.id, apiId: c.apiId, isFoil: c.isFoil, edition: c.edition, finish: c.finish }) },
  // edition picks the exact printing (1st Edition / Unlimited / Limited)
  yugioh:    { url: '/api/prices/yugioh',    payload: (c) => ({ id: c.id, apiId: c.apiId, isFoil: c.isFoil, edition: c.edition, finish: c.finish }) },
  // The TCGplayer-sourced games (lib/api/tcgplayerGameRoutes.ts); Flesh and Blood uses edition + finish
  swu:       { url: '/api/prices/swu',       payload: (c) => ({ id: c.id, apiId: c.apiId, isFoil: c.isFoil }) },
  gundam:    { url: '/api/prices/gundam',    payload: (c) => ({ id: c.id, apiId: c.apiId, isFoil: c.isFoil }) },
  fab:       { url: '/api/prices/fab',       payload: (c) => ({ id: c.id, apiId: c.apiId, isFoil: c.isFoil, edition: c.edition, finish: c.finish }) },
  digimon:   { url: '/api/prices/digimon',   payload: (c) => ({ id: c.id, apiId: c.apiId, isFoil: c.isFoil }) },
  palworld:  { url: '/api/prices/palworld',  payload: (c) => ({ id: c.id, apiId: c.apiId, isFoil: c.isFoil }) },
  cyberpunk: { url: '/api/prices/cyberpunk', payload: (c) => ({ id: c.id, apiId: c.apiId, isFoil: c.isFoil }) },
  mlp: { url: '/api/prices/mlp', payload: (c) => ({ id: c.id, apiId: c.apiId, isFoil: c.isFoil }) },
}

// A graded card's slab, sent with every game's payload: the routes price it from PriceCharting's
// sales for its grade when there are any (lib/api/gradedPrices.ts — off unless GRADED_PRICES=on).
// withSources: the routes also say which slabs got a PriceCharting price ({ prices, graded, gradedOn }).
const slab = (c: Card) => (c.gradingCompany ? { gradingCompany: c.gradingCompany, grade: c.grade, gradeTier: c.gradeTier } : { condition: c.condition })
const priceBody = (game: Game, cards: Card[]) =>
  JSON.stringify({ withSources: true, cards: cards.map((c) => ({ ...PRICE_ROUTES[game].payload(c), ...slab(c) })) })

interface PriceReply { prices: Record<string, number>; graded: Record<string, GradedSource>; gradedOn: boolean }
interface SavedPrices { prices: Record<string, number>; baselines: never; graded?: Record<string, GradedSource>; gradedOn?: boolean }

// Everything that decides a card's price — a change to any of these reloads prices.
const priceKey = (c: Card) => `${c.id}:${c.apiId}:${c.isFoil ? 1 : 0}:${c.edition ?? ''}:${c.finish ?? ''}:${c.language ?? ''}:${c.gradingCompany ?? ''}:${c.grade ?? ''}:${c.gradeTier ?? ''}:${c.condition ?? ''}`

// The last successful load, saved per account on this device (see the first-load note in check())
const savedKey = (uid: string) => `tcghaven-prices:${uid}`
function readSavedPrices(uid: string): SavedPrices | null {
  try {
    const raw = localStorage.getItem(savedKey(uid))
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}
function savePrices(uid: string, data: { prices: Record<string, number>; baselines: unknown; graded: Record<string, GradedSource>; gradedOn: boolean }) {
  try { localStorage.setItem(savedKey(uid), JSON.stringify({ ...data, at: Date.now() })) } catch { /* full or blocked: fine */ }
}

// When the daily PriceCharting job last wrote graded prices for the catalogs your slabs are in
// (graded_prices/{key}.asOf) — it runs at 10:30 UTC, apart from the catalog syncs, so a slab's new
// graded price must trigger a reload of its own. 0 = no slabs, or unknown.
async function latestGradedAt(cards: Card[]): Promise<number> {
  const keys = Array.from(new Set(cards.filter((c) => c.gradingCompany && c.apiId).map((c) => catalogKeyFor(c.game, c.language))))
  const times = await Promise.all(keys.map((k) => getDoc(doc(db, 'graded_prices', k))
    .then((d) => (d.data()?.asOf as Timestamp | undefined)?.toMillis() ?? 0).catch(() => 0)))
  return Math.max(0, ...times)
}
// The server re-reads graded prices at most every 30 minutes, so a load this soon after the job
// can still get yesterday's — that load doesn't count as having the new ones.
const GRADED_SETTLE_MS = 35 * 60 * 1000

/** Today's prices for many cards at once — a friend's whole shared Cardex, whose copies carry no
 *  prices. One request per game, in parallel, through the same price routes as your own cards, so a
 *  friend's slab gets its grade's PriceCharting price (graded = its source, for the credit).
 *  Null when every request failed. */
export async function fetchCardPrices(cards: Card[]): Promise<{ prices: Record<string, number>; graded: Record<string, GradedSource>; gradedOn: boolean } | null> {
  const priced = cards.filter((c) => c.apiId && PRICE_ROUTES[c.game])
  const games = Array.from(new Set(priced.map((c) => c.game)))
  const out = { prices: {} as Record<string, number>, graded: {} as Record<string, GradedSource>, gradedOn: false }
  let answered = games.length === 0
  await Promise.all(games.map(async (game) => {
    try {
      const res = await authFetch(PRICE_ROUTES[game].url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: priceBody(game, priced.filter((c) => c.game === game)),
      })
      if (!res.ok) return
      const reply = (await res.json()) as PriceReply
      Object.assign(out.prices, reply.prices)
      Object.assign(out.graded, reply.graded)
      out.gradedOn ||= reply.gradedOn
      answered = true
    } catch { /* that game stays unpriced */ }
  }))
  return answered ? out : null
}

/** Today's price of one card (the shared catalog's, through the same price routes) — for a friend's
 *  card in the profile's zoom view, whose shared copy carries no prices. price 0 when unknown. A slab
 *  is priced from PriceCharting's sales for its grade when there are any; `source` is then set, and
 *  the caller must show the PriceCharting credit with the price (PriceChartingCredit). */
export async function fetchCardPrice(
  card: Card, slab?: { company: string; grade?: string; tier?: 'pristine' | 'black' | null },
): Promise<{ price: number; source?: GradedSource }> {
  if (!card.apiId) return { price: 0 }
  const { url } = PRICE_ROUTES[card.game]
  const withSlab: Card = slab?.company
    ? { ...card, gradingCompany: slab.company, grade: slab.grade, gradeTier: slab.tier ?? undefined }
    : card
  try {
    const res = await authFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: priceBody(card.game, [withSlab]) })
    if (!res.ok) return { price: 0 }
    const reply = (await res.json()) as PriceReply
    return { price: reply.prices?.[card.id] ?? 0, source: reply.graded?.[card.id] }
  } catch {
    return { price: 0 }
  }
}

export function PriceAutoUpdater() {
  const { user, dataLoading } = useAuth()
  const { cards, trackedGames, setLastPriceRefresh, setPriceStatus, applyLivePrices, setGradedSources, setPriceBaselines, setPriceLoad, setPricesRefreshing } = useStore(useShallow((s) => ({ cards: s.cards, trackedGames: s.trackedGames, setLastPriceRefresh: s.setLastPriceRefresh, setPriceStatus: s.setPriceStatus, applyLivePrices: s.applyLivePrices, setGradedSources: s.setGradedSources, setPriceBaselines: s.setPriceBaselines, setPriceLoad: s.setPriceLoad, setPricesRefreshing: s.setPricesRefreshing })))

  // Latest values for the timer/visibility callbacks without re-subscribing every render.
  const latest = useRef({ cards, trackedGames })
  latest.current = { cards, trackedGames }
  const running = useRef(false)
  // A check asked for while one is running (a slab added or edited mid-load) runs right after it —
  // dropping it left the new card on its old price until the 15-minute timer.
  const again = useRef(false)
  const checkRef = useRef<() => void>(() => {})
  // What the last successful load was based on — reload only when one of these changes.
  const loadedFor = useRef<{ syncAt: number; cardsKey: string; gradedAt: number } | null>(null)

  // Only cards priced from the catalog take part; unmatched cards keep their own.
  const cardsKey = useMemo(() => cards.filter((c) => c.apiId).map(priceKey).sort().join('|'), [cards])

  const check = useCallback(async () => {
    if (!user) return
    if (running.current) { again.current = true; return }
    running.current = true
    try {
      const { cards, trackedGames } = latest.current
      const eligible = cards.filter((c) => c.apiId)
      const key = eligible.map(priceKey).sort().join('|')
      const prev = loadedFor.current
      const statusPromise = loadPriceStatus(trackedGames)
      const gradedAtPromise = latestGradedAt(eligible)

      // Opening the app: show the prices and baselines saved on this device last time straight
      // away, then refresh them in the background (no loader) — the fresh load can take seconds on
      // a phone (each is real server work), and yesterday's numbers are a fine first paint.
      if (!prev && !useStore.getState().priceLoad.complete) {
        const saved = readSavedPrices(user.uid)
        if (saved) {
          applyLivePrices(saved.prices)
          setGradedSources(saved.graded ?? {}, saved.gradedOn ?? false)
          setPriceBaselines(saved.baselines)
          setPriceLoad({ done: 1, total: 1, complete: true })
          // …marked as provisional until the fresh prices are in (Portfolio: "Updating prices…")
          setPricesRefreshing(true)
        }
      }

      // Later background checks: look at the (cheap) status first and only reload prices if a new
      // sync landed or the owned cards changed. The first load of a session doesn't wait — status,
      // live prices and baselines all go out at once (they don't depend on each other).
      if (prev) {
        const status = await statusPromise
        setPriceStatus(status)
        const gradedAt = await gradedAtPromise
        if (prev.syncAt === (status.latestSyncAt?.getTime() ?? 0) && prev.cardsKey === key && prev.gradedAt >= gradedAt) return
      }

      // Real progress for the logo loader on Portfolio/Analytics: one step per game's live prices,
      // plus one for the window baselines. Only reported on the session's first load — later
      // background reloads update prices in place without hiding the page again.
      const firstLoad = !useStore.getState().priceLoad.complete
      // Fetching fresh prices now — whatever is on screen is the last known (Portfolio rolls to the new)
      setPricesRefreshing(true)
      const gamesToLoad = ALL_GAMES.filter((g) => eligible.some((c) => c.game === g))
      const total = gamesToLoad.length + 1
      let done = 0
      const step = () => { done += 1; if (firstLoad) setPriceLoad({ done, total, complete: false }) }
      if (firstLoad) setPriceLoad({ done: 0, total, complete: false })

      let failed = false
      const fresh = { prices: {} as Record<string, number>, baselines: null as unknown, graded: {} as Record<string, GradedSource>, gradedOn: false }

      // 1. Live prices (cheap server lookups), one request per game, in parallel — plus which slabs
      //    were priced from PriceCharting (shown by GradedPriceTag with the citation link).
      const pricesTask = (async () => {
        const prices: Record<string, number> = {}
        const graded: Record<string, GradedSource> = {}
        let gradedOn = false
        let anyAnswered = false
        const failedGames = new Set<Game>()
        await Promise.all(gamesToLoad.map(async (game) => {
          const { url } = PRICE_ROUTES[game]
          try {
            const res = await authFetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: priceBody(game, eligible.filter((c) => c.game === game)),
            })
            if (!res.ok) { failed = true; failedGames.add(game); return }
            const reply = (await res.json()) as PriceReply
            Object.assign(prices, reply.prices)
            Object.assign(graded, reply.graded)
            gradedOn ||= reply.gradedOn
            anyAnswered = true
          } catch {
            failed = true
            failedGames.add(game)
          } finally {
            step()
          }
        }))
        // A game whose prices didn't come back keeps its cards' last prices (withLivePrice) — so its
        // slabs keep their last sources too, or a graded price would show as "Raw est."
        const before = useStore.getState()
        for (const c of eligible) {
          if (failedGames.has(c.game) && before.gradedSources[c.id]) graded[c.id] = before.gradedSources[c.id]
          if (failedGames.has(c.game) && before.livePrices[c.id] != null) prices[c.id] = before.livePrices[c.id]
        }
        if (!anyAnswered) gradedOn = before.gradedOn
        Object.assign(fresh, { prices, graded, gradedOn })
      })()

      // 2. Window baselines from the shared history — at the same time as the live prices.
      const baselinesTask = (async () => {
        try {
          const res = await authFetch('/api/price-history', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode: 'baselines',
              // Slabs send their grade: one valued at PriceCharting's graded price gets graded baselines
              items: eligible.map((c) => ({ key: c.id, game: c.game, apiId: c.apiId, isFoil: c.isFoil, edition: c.edition, finish: c.finish, language: c.language, gradingCompany: c.gradingCompany, grade: c.grade, gradeTier: c.gradeTier ?? undefined, condition: c.condition, added: (c.createdAt ?? c.purchaseDate ?? '').slice(0, 10) || undefined })),
            }),
          })
          if (res.ok) fresh.baselines = await res.json()
          else failed = true
        } catch {
          failed = true
        } finally {
          step()
        }
      })()

      const [status] = await Promise.all([statusPromise, pricesTask, baselinesTask])
      // Everything lands in one go, and the "updating" grey ends with it (2026-12-28, the Owner: on
      // opening the app the Portfolio's totals rolled twice — once when the live prices came back, again
      // when the window baselines did, which moves P&L and Return). Held until both are in, the totals
      // roll once, from yesterday's numbers straight to today's.
      applyLivePrices(fresh.prices)
      setGradedSources(fresh.graded, fresh.gradedOn)
      if (fresh.baselines) setPriceBaselines(fresh.baselines as Parameters<typeof setPriceBaselines>[0])
      setPriceStatus(status)
      setPricesRefreshing(false)

      // Only remember this load as complete if everything came back; otherwise the next check
      // retries instead of leaving some cards on stale data.
      if (!failed) {
        const gradedAt = await gradedAtPromise
        loadedFor.current = {
          syncAt: status.latestSyncAt?.getTime() ?? 0, cardsKey: key,
          // Too soon after the job: the server may still have served the old graded prices — retry
          gradedAt: Date.now() - gradedAt > GRADED_SETTLE_MS ? gradedAt : (prev?.gradedAt ?? 0),
        }
        if (status.latestSyncAt) setLastPriceRefresh(status.latestSyncAt.toISOString())
        savePrices(user.uid, fresh)
      }
    } catch (err) {
      console.error('Loading prices failed:', err)
    } finally {
      running.current = false
      setPricesRefreshing(false)
      if (again.current) { again.current = false; setTimeout(() => checkRef.current(), 0) }
      // Release the pages even if part of it failed — they show whatever loaded (and Portfolio's
      // status line says so) rather than staying stuck behind the loader.
      if (!useStore.getState().priceLoad.complete) {
        const { total } = useStore.getState().priceLoad
        setPriceLoad({ done: total, total, complete: true })
      }
    }
  }, [user, setPriceStatus, applyLivePrices, setGradedSources, setPriceBaselines, setLastPriceRefresh, setPriceLoad, setPricesRefreshing])

  checkRef.current = check

  // After sign-in + data load, when owned cards / tracked games change, on a timer,
  // and when the tab comes back into view.
  useEffect(() => {
    if (!user || dataLoading) return
    // Coming back to the app checks again — but not if it checked under a minute ago (the iPhone app
    // comes to the front often; each check is a status read per tracked game), and the timer skips
    // while the app is hidden (2026-11-30 perf pass)
    let lastAt = Date.now()
    const run = () => { lastAt = Date.now(); check() }
    run()
    const timer = setInterval(() => { if (document.visibilityState !== 'hidden') run() }, CHECK_EVERY_MS)
    const onVisible = () => { if (document.visibilityState === 'visible' && Date.now() - lastAt > 60_000) run() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [user, dataLoading, check, trackedGames, cardsKey])

  // A different user signing in on this device starts fresh.
  useEffect(() => { loadedFor.current = null }, [user?.uid])

  return null
}
