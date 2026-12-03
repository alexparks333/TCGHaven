import { collection, doc, documentId, getDoc, getDocs, query, where, type Timestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import { loadCatalogMap } from '@/lib/api/catalog'
import { copyPrice, gradedPrice, type GradingChoice } from '@/lib/pricing'
import { catalogKeyFor, type CatalogKey, type Edition, type Finish, type Game, type Language } from '@/lib/types'
import {
  PRICE_HISTORY_COLLECTION, DAYS_COLLECTION, FIRSTS_COLLECTION, setKeyOf, monthDocId, dayDocId, tupleToFields, decodePriceChunks, gunzip,
} from '@/scripts/lib/price-history.mjs'
import { GRADED_HISTORY_COLLECTION, tupleToGraded } from '@/scripts/lib/graded-history.mjs'
import { GRADED_VARIANTS } from '@/scripts/lib/pricecharting.mjs'
import { gradedPricedKeys, type GradingInput } from '@/lib/api/gradedPrices'

// Server-side reader for the shared price history (format: scripts/lib/price-history.mjs), and for
// slabs priced from PriceCharting, the graded history (scripts/lib/graded-history.mjs) — same
// layout, its own root. A slab whose value today is its graded price gets graded history
// everywhere (baselines, charts, Analytics), so its past and present are the same kind of price.
// Everything a page needs is computed here and only the answer is sent to the browser — a
// phone never downloads the raw history.
//

export interface HistoryItem extends GradingInput {
  key: string       // the caller's id for this row (a user card id) — echoed back in results
  game: Game
  apiId: string     // catalog card id
  isFoil?: boolean
  edition?: Edition     // Pokémon printing — see lib/pricing.ts
  finish?: Finish
  language?: Language   // 'ja' → the Japanese catalog's history (price_history/pokemon-jp)
  added?: string        // YYYY-MM-DD the copy was logged — a graded-priced slab's "first" is its graded price that day
}

export interface PricePoint { date: string; price: number }

type DayEntry = { t: string; p: Record<string, number[]> }

// Which history a read uses: the raw catalog prices, or PriceCharting's graded prices.
interface Store { root: string; sync: (key: CatalogKey) => Promise<number> }
const RAW: Store = { root: PRICE_HISTORY_COLLECTION, sync: (key) => lastSyncMs(key) }
const GRADED: Store = { root: GRADED_HISTORY_COLLECTION, sync: (key) => lastGradedMs(key) }
type MonthDoc = Map<string, DayEntry>   // 'DD' -> that day's entry, parsed

const DAY_MS = 86_400_000

// ── When did this catalog last sync? ──────────────────────────────────────────────────────────
// History only changes when a sync lands (twice a day), so the caches below refresh on that, not on a
// timer. sync_status/{key}.lastGoodAt is stamped by every successful sync (catalog-sync.mjs) — a
// small doc, checked at most every 5 minutes per catalog per server instance.
const SYNC_CHECK_MS = 5 * 60 * 1000
// Backstop for anything not past-and-frozen, should the sync stamp ever be missing.
const MAX_AGE_MS = 6 * 60 * 60 * 1000
const syncChecks = new Map<CatalogKey, { at: number; syncMs: number }>()

async function lastSyncMs(key: CatalogKey): Promise<number> {
  const hit = syncChecks.get(key)
  if (hit && Date.now() - hit.at < SYNC_CHECK_MS) return hit.syncMs
  let syncMs = hit?.syncMs ?? 0
  try {
    const d = (await getDoc(doc(db, 'sync_status', key))).data()
    // Older status docs (before lastGoodAt existed) only have the attempt time.
    syncMs = (d?.lastGoodAt as Timestamp | undefined)?.toMillis() ?? (d?.at ? Date.parse(d.at) : 0)
  } catch { /* keep the last answer */ }
  syncChecks.set(key, { at: Date.now(), syncMs })
  return syncMs
}

// The graded history changes when the daily PriceCharting job writes (graded_prices/{key}.asOf).
const gradedChecks = new Map<CatalogKey, { at: number; syncMs: number }>()
async function lastGradedMs(key: CatalogKey): Promise<number> {
  const hit = gradedChecks.get(key)
  if (hit && Date.now() - hit.at < SYNC_CHECK_MS) return hit.syncMs
  let syncMs = hit?.syncMs ?? 0
  try {
    syncMs = ((await getDoc(doc(db, 'graded_prices', key))).data()?.asOf as Timestamp | undefined)?.toMillis() ?? 0
  } catch { /* keep the last answer */ }
  gradedChecks.set(key, { at: Date.now(), syncMs })
  return syncMs
}

// A cached copy of something that covers up to `endsAt` (the end of its day / month) is final once
// it was fetched comfortably after that moment; otherwise it's good until a newer sync.
const SETTLE_MS = 30 * 60 * 1000
async function stillGood(store: Store, key: CatalogKey, fetchedAt: number, endsAt: number): Promise<boolean> {
  if (fetchedAt > endsAt + SETTLE_MS) return true
  if (Date.now() - fetchedAt > MAX_AGE_MS) return false
  return fetchedAt > await store.sync(key)
}

// ── Month docs (one card's chart, Analytics) ───────────────────────────────────────────────────
// Cached per month doc: a past month is fetched once per server instance and kept; the current
// month is re-read only after a new sync. Every user reads the same docs, so they're shared. LRU,
// capped by size — 13+ months of every set would not fit in a function's memory.
interface MonthEntry { days: MonthDoc | null; fetchedAt: number; size: number }
const monthCache = new Map<string, MonthEntry>()
const MONTH_CACHE_BUDGET = 250_000_000 // ≈ bytes of parsed history held (raw JSON length × 2)
let monthCacheSize = 0

function cacheMonth(cacheKey: string, entry: MonthEntry) {
  const old = monthCache.get(cacheKey)
  if (old) { monthCacheSize -= old.size; monthCache.delete(cacheKey) }
  monthCache.set(cacheKey, entry)
  monthCacheSize += entry.size
  for (const [k, e] of Array.from(monthCache.entries())) {
    if (monthCacheSize <= MONTH_CACHE_BUDGET) break
    monthCache.delete(k)
    monthCacheSize -= e.size
  }
}

function monthsFrom(fromMonth: string, toMonth: string): string[] {
  const out: string[] = []
  let [y, m] = fromMonth.split('-').map(Number)
  for (;;) {
    const s = `${y}-${String(m).padStart(2, '0')}`
    if (s > toMonth) return out
    out.push(s)
    if (++m > 12) { m = 1; y++ }
  }
}

function endOfMonthMs(month: string): number {
  const [y, m] = month.split('-').map(Number)
  return Date.UTC(y, m, 1) - 1 // Date.UTC's month is 0-based, so (y, m) is the next month's start
}

// A day is a JSON string (raw history) or gzipped JSON bytes (graded history).
async function parseMonth(data: Record<string, unknown>): Promise<{ days: MonthDoc; size: number }> {
  const days: MonthDoc = new Map()
  let size = 0
  for (const [dd, stored] of Object.entries((data.days ?? {}) as Record<string, unknown>)) {
    try {
      const raw = typeof stored === 'string' ? stored : await gunzip((stored as { toUint8Array(): Uint8Array }).toUint8Array())
      size += raw.length * 2
      days.set(dd, JSON.parse(raw) as DayEntry)
    } catch { /* skip a malformed day */ }
  }
  return { days, size }
}

// A set's month docs from `fromMonth` to now. Months not cached come in document-id range queries
// (ids are `{setKey}__{YYYY-MM}`), one per contiguous run; a run of one month is a single get().
async function loadSetMonths(store: Store, game: CatalogKey, setKey: string, fromMonth: string): Promise<Map<string, MonthDoc>> {
  const wanted = monthsFrom(fromMonth, new Date().toISOString().slice(0, 7))
  const keyOf = (month: string) => `${store.root}/${game}/${monthDocId(setKey, month)}`
  const missing: string[] = []
  for (const month of wanted) {
    const k = keyOf(month)
    const hit = monthCache.get(k)
    if (!hit || !(await stillGood(store, game, hit.fetchedAt, endOfMonthMs(month)))) missing.push(month)
    else { monthCache.delete(k); monthCache.set(k, hit) } // most recently used goes last (LRU)
  }

  // Missing months in contiguous runs: a run of one is a get(), a longer run one id-range query —
  // never a range across months that are cached (it would re-read everything in between).
  const runs: string[][] = []
  for (const month of missing) {
    const run = runs[runs.length - 1]
    if (run && wanted.indexOf(month) === wanted.indexOf(run[run.length - 1]) + 1) run.push(month)
    else runs.push([month])
  }
  const fetchedAt = Date.now()
  const found = new Map<string, Record<string, unknown>>()
  await Promise.all(runs.map(async (run) => {
    if (run.length === 1) {
      const snap = await getDoc(doc(db, store.root, game, 'months', monthDocId(setKey, run[0])))
      if (snap.exists()) found.set(run[0], snap.data())
      return
    }
    const snap = await getDocs(query(
      collection(db, store.root, game, 'months'),
      where(documentId(), '>=', monthDocId(setKey, run[0])),
      where(documentId(), '<=', monthDocId(setKey, run[run.length - 1])),
    ))
    snap.forEach((d) => found.set(String(d.data().month ?? ''), d.data()))
  }))
  // A month with no doc is cached too (as empty), so it isn't asked for again.
  for (const month of missing) {
    const data = found.get(month)
    const parsed = data ? await parseMonth(data) : null
    cacheMonth(keyOf(month), { days: parsed?.days ?? null, fetchedAt, size: parsed?.size ?? 100 })
  }

  const months = new Map<string, MonthDoc>()
  for (const month of wanted) {
    const days = monthCache.get(keyOf(month))?.days
    if (days) months.set(month, days)
  }
  return months
}

// ── Daily closes (Portfolio baselines) ────────────────────────────────────────────────────────
// price_history/{key}/days/{YYYY-MM-DD}__{n}: every card's price for one day, one compressed file
// per game (price-history.mjs). Portfolio needs four past days, so a server instance holds a
// handful of these instead of months of every set — and past days never change, so they're kept.
type PriceMap = Record<string, number[]>
interface DayFile { t: number; prices: PriceMap }
const dayCache = new Map<string, { file: DayFile; fetchedAt: number }>()
// Days with no file (before a history began, a missed sync) are remembered apart — tiny, and they
// must never push a real (multi-MB) file out of the 60 slots above.
const emptyDays = new Map<string, number>() // cacheKey → fetchedAt
const dayLoading = new Map<string, Promise<DayFile | null>>() // requests at the same moment share one read
const MAX_DAY_FILES = 60
const MAX_EMPTY_DAYS = 2000

async function loadDay(store: Store, key: CatalogKey, day: string): Promise<DayFile | null> {
  const cacheKey = `${store.root}/${key}/${day}`
  const endsAt = Date.parse(`${day}T23:59:59.999Z`)
  const hit = dayCache.get(cacheKey)
  if (hit && await stillGood(store, key, hit.fetchedAt, endsAt)) {
    dayCache.delete(cacheKey); dayCache.set(cacheKey, hit) // most recently used goes last
    return hit.file
  }
  const emptyAt = emptyDays.get(cacheKey)
  if (emptyAt !== undefined && await stillGood(store, key, emptyAt, endsAt)) return null
  let loading = dayLoading.get(cacheKey)
  if (!loading) {
    loading = fetchDay(store, key, day).finally(() => dayLoading.delete(cacheKey))
    dayLoading.set(cacheKey, loading)
  }
  return loading
}

async function fetchDay(store: Store, key: CatalogKey, day: string): Promise<DayFile | null> {
  const cacheKey = `${store.root}/${key}/${day}`
  let decoded: Awaited<ReturnType<typeof decodePriceChunks>>
  try {
    const snap = await getDocs(query(
      collection(db, store.root, key, DAYS_COLLECTION),
      where(documentId(), '>=', dayDocId(day, 0)),
      where(documentId(), '<=', dayDocId(day, '~')),
    ))
    decoded = await decodePriceChunks(snap.docs.map((d) => d.data()))
  } catch (err) {
    // Not cached, so the next request tries again. Portfolio shows no change rather than failing.
    console.error(`Daily prices ${key}/${day} unreadable:`, err)
    return null
  }
  const file = decoded ? { t: Date.parse(decoded.t), prices: decoded.prices as PriceMap } : null
  if (file) {
    emptyDays.delete(cacheKey)
    dayCache.set(cacheKey, { file, fetchedAt: Date.now() })
    while (dayCache.size > MAX_DAY_FILES) dayCache.delete(dayCache.keys().next().value!)
  } else {
    emptyDays.delete(cacheKey); emptyDays.set(cacheKey, Date.now())
    while (emptyDays.size > MAX_EMPTY_DAYS) emptyDays.delete(emptyDays.keys().next().value!)
  }
  return file
}

// Each card's first recorded price (price_history/{key}/firsts) — changes only when a card is new.
const firstsCache = new Map<CatalogKey, { prices: PriceMap; fetchedAt: number }>()

async function loadFirsts(key: CatalogKey): Promise<PriceMap> {
  const hit = firstsCache.get(key)
  if (hit && await stillGood(RAW, key, hit.fetchedAt, Infinity)) return hit.prices
  const decoded = await getDocs(collection(db, PRICE_HISTORY_COLLECTION, key, FIRSTS_COLLECTION))
    .then((snap) => decodePriceChunks(snap.docs.map((d) => d.data())))
    .catch((err) => { console.error(`First prices ${key} unreadable:`, err); return null })
  if (!decoded && !hit) return {} // not cached: try again next request
  const prices = (decoded?.prices ?? hit?.prices ?? {}) as PriceMap
  firstsCache.set(key, { prices, fetchedAt: Date.now() })
  return prices
}

export interface Baseline { d1: number | null; d7: number | null; d30: number | null; d365: number | null; first: number | null }
const BASELINE_WINDOWS = { d1: 1, d7: 7, d30: 30, d365: 365 } as const

// How many days back from a cutoff to look for a card's last price (a day's file can be missing,
// or a card unpriced that day) — the "latest price at or before" the month-doc series gives.
const LOOKBACK_DAYS = 3

// Windows count PUBLICATIONS, not clock hours (2026-12-03). TCGplayer's prices (tcgcsv) come out
// once a day at ~20:05 UTC, and a day's file is that day's LAST sync — a file saved before
// PUBLISH_UTC_HOUR holds the day before's prices (the 16:00 UTC morning run re-saves yesterday's).
// So each file has a "data day", and the 24h baseline is the newest file whose data day is before
// the data day of the prices shown now. Measured from the clock (the old CLOSE_ALLOWANCE rule) the
// 24h baseline was the very prices shown now from ~09:00 to ~21:15 UTC: $0.00 on every card.
const PUBLISH_UTC_HOUR = 20
const dataDayOf = (t: number) => new Date(t - PUBLISH_UTC_HOUR * 60 * 60 * 1000).toISOString().slice(0, 10)
const dayBefore = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * DAY_MS).toISOString().slice(0, 10)

// The graded history (scripts/lib/graded-history.mjs) began on this day: a slab logged earlier has
// no graded "first", and those days are never read.
const GRADED_HISTORY_START = '2026-11-18'
// At most this many distinct logged days are looked up per catalog per request (each is a whole
// game's day file) — the newest; older ones fall back to what was paid, as before the history.
const MAX_ADDED_DAYS = 20

// An item's price from a stored tuple — the raw history's tuple through the one pricing rule
// (lib/pricing.ts), or the graded history's through the slab's grade. Null = no price.
type CardFields = { rarity?: string; publicCode?: string }
// `prices` is one day's map (catalog id → tuple); the graded history also keeps a card's other
// versions under "{id}~{version}" (graded-history.mjs).
type PriceOf = (game: Game, item: HistoryItem, prices: PriceMap, card?: CardFields) => number | null
const rawPriceOf: PriceOf = (game, item, prices, card) => {
  const tuple = prices[item.apiId]
  if (!tuple) return null
  const price = copyPrice(game, { ...tupleToFields(tuple), rarity: card?.rarity, publicCode: card?.publicCode }, {
    isFoil: item.isFoil, edition: item.edition, finish: item.finish,
    condition: item.condition, grading: item.gradingCompany ? gradingOfItem(item) : undefined,
  })
  return price > 0 ? price : null
}
const gradingOfItem = (item: HistoryItem): GradingChoice => ({ company: item.gradingCompany, grade: item.grade, tier: item.gradeTier ?? null })
const gradedPriceOf: PriceOf = (game, item, prices) => {
  const tuple = prices[item.apiId]
  if (!tuple) return null
  const gradedVariants: Record<string, { p: Record<string, number> }> = {}
  for (const v of GRADED_VARIANTS) {
    const t = prices[`${item.apiId}~${v}`]
    if (t) gradedVariants[v] = { p: tupleToGraded(t) }
  }
  const price = gradedPrice(game, { graded: tupleToGraded(tuple), gradedVariants }, { isFoil: item.isFoil, edition: item.edition, finish: item.finish, grading: gradingOfItem(item) })
  return price > 0 ? price : null
}

/** Slabs valued at PriceCharting's graded price today read the graded history; everything else
 *  (raw cards, and slabs with no graded price, shown as "Raw est.") the raw history. */
async function splitByStore(items: HistoryItem[], gradedOk: boolean): Promise<{ raw: HistoryItem[]; graded: HistoryItem[] }> {
  // Graded prices not allowed for this caller (Haven Premium, lib/api/gradedPrices.ts gradedAllowed):
  // every slab reads the raw history, keeping its grading — copyPrice() then values it as a slab
  // with no graded price (the Near Mint price, no condition discount), exactly as the live price
  // routes do. Never strip the grading: that made it a raw copy and applied its condition's
  // discount, while today's price didn't — a fake gain on every baseline and chart.
  if (!gradedOk) return { raw: items, graded: [] }
  const gradedKeys = await gradedPricedKeys(items)
  return { raw: items.filter((i) => !gradedKeys.has(i.key)), graded: items.filter((i) => gradedKeys.has(i.key)) }
}

function byCatalogOf(items: HistoryItem[]): Map<CatalogKey, { game: Game; items: HistoryItem[] }> {
  const out = new Map<CatalogKey, { game: Game; items: HistoryItem[] }>()
  for (const it of items) {
    const key = catalogKeyFor(it.game, it.language)
    if (!out.has(key)) out.set(key, { game: it.game, items: [] })
    out.get(key)!.items.push(it)
  }
  return out
}

/** Each item's price 24h / 7d / 30d / 1y ago, and its first recorded price — Portfolio's P&L. A
 *  graded-priced slab's come from the graded history, and its "first" is its graded price on the
 *  day it was logged (`added`, up to LOOKBACK_DAYS later if that day is missing): the price saved
 *  when it was added is TCGplayer's ungraded one, and "what was paid" is $0 when left empty — the
 *  whole slab showed as gain (2026-11-20). None that day (logged before the graded history began
 *  on 2026-11-18) → null, and Portfolio falls back to what was paid. */
export async function loadBaselines(items: HistoryItem[], now = Date.now(), gradedOk = true): Promise<Record<string, Baseline>> {
  const { raw, graded } = await splitByStore(items, gradedOk)
  const [a, b] = await Promise.all([baselinesFrom(RAW, rawPriceOf, raw, now), baselinesFrom(GRADED, gradedPriceOf, graded, now)])
  return { ...a, ...b }
}

async function baselinesFrom(store: Store, priceOf: PriceOf, items: HistoryItem[], now: number): Promise<Record<string, Baseline>> {
  const out: Record<string, Baseline> = {}
  // Each catalog (game) at the same time — they share nothing (2026-11-30: were one after another)
  await Promise.all(Array.from(byCatalogOf(items).entries()).map(async ([key, { game, items: gameItems }]) => {
    const byId = await loadCatalogMap<{ id: string; rarity?: string; publicCode?: string }>(key)

    // Per window: the day files at or before its cutoff, newest first — an earlier day only while some
    // item still has no price (multi-MB files: the earlier days were read even when the first day
    // priced everything, and pushed other people's days out of the cache). Same answer as before.
    // The data day of the prices shown now: the newest file's (today's, else yesterday's)
    const today = new Date(now).toISOString().slice(0, 10)
    const latest = (await loadDay(store, key, today)) ?? (await loadDay(store, key, dayBefore(today, 1)))
    const shownDay = dataDayOf(latest ? Math.min(latest.t, now) : now)
    const windows = await Promise.all((Object.keys(BASELINE_WINDOWS) as (keyof typeof BASELINE_WINDOWS)[]).map(async (name) => {
      const target = dayBefore(shownDay, BASELINE_WINDOWS[name])
      const files: DayFile[] = []
      let unpriced = gameItems
      // A file holding `target`'s prices is dated target (saved after the publish) or target + 1
      // (saved before it); then back LOOKBACK_DAYS for a card unpriced that day
      for (let back = -1; back < LOOKBACK_DAYS && unpriced.length; back++) {
        const file = await loadDay(store, key, dayBefore(target, back))
        if (file && file.t <= now && dataDayOf(file.t) <= target) {
          files.push(file)
          unpriced = unpriced.filter((it) => priceOf(game, it, file.prices, byId.get(it.apiId)) === null)
        }
      }
      return { name, files }
    }))
    const firsts = store === RAW ? await loadFirsts(key) : {}
    // Graded: the day files on and just after each slab's logged day — only days since the graded
    // history began, the newest MAX_ADDED_DAYS distinct ones, and a later day only while some slab
    // logged that day still has no price (usually one file per day).
    const addedFiles = new Map<string, DayFile[]>()
    if (store !== RAW) {
      const byAdded = new Map<string, HistoryItem[]>()
      for (const it of gameItems) {
        if (!it.added || !/^\d{4}-\d{2}-\d{2}$/.test(it.added) || it.added < GRADED_HISTORY_START) continue
        byAdded.set(it.added, [...(byAdded.get(it.added) ?? []), it])
      }
      const days = Array.from(byAdded.keys()).sort().reverse().slice(0, MAX_ADDED_DAYS)
      await Promise.all(days.map(async (day) => {
        const files: DayFile[] = []
        let unpriced = byAdded.get(day)!
        for (let ahead = 0; ahead < LOOKBACK_DAYS && unpriced.length; ahead++) {
          const at = Date.parse(`${day}T00:00:00Z`) + ahead * DAY_MS
          if (at > now) break
          const file = await loadDay(store, key, new Date(at).toISOString().slice(0, 10))
          if (!file) continue
          files.push(file)
          unpriced = unpriced.filter((it) => priceOf(game, it, file.prices, byId.get(it.apiId)) === null)
        }
        addedFiles.set(day, files)
      }))
    }

    for (const item of gameItems) {
      const card = byId.get(item.apiId)
      let first: number | null = null
      if (store === RAW) first = priceOf(game, item, firsts, card)
      else for (const file of addedFiles.get(item.added ?? '') ?? []) {
        const price = priceOf(game, item, file.prices, card)
        if (price !== null) { first = price; break }
      }
      const b: Baseline = { d1: null, d7: null, d30: null, d365: null, first }
      for (const { name, files } of windows) {
        for (const file of files) {
          const price = priceOf(game, item, file.prices, card)
          if (price !== null) { b[name] = price; break }
        }
      }
      out[item.key] = b
    }
  }))
  return out
}

// Daily price points for each item from `from` until now, priced with the same rule every price
// display uses (lib/pricing.ts) — so history and today's prices are always comparable. A
// graded-priced slab's points are its grade's graded prices.
// A request may touch at most this many distinct sets (each = a month doc per month asked for), and
// reads SET_CONCURRENCY sets at a time — so one big collection can't fan out thousands of reads at once.
export const MAX_SERIES_SETS = 400
const SET_CONCURRENCY = 8

/** Thrown when a request asks for more sets than MAX_SERIES_SETS (the route answers 413). */
export class TooManySetsError extends Error {}

export async function loadPriceSeries(
  items: HistoryItem[],
  from: Date,
  gradedOk = true,
): Promise<Map<string, PricePoint[]>> {
  const { raw, graded } = await splitByStore(items, gradedOk)
  const [a, b] = await Promise.all([seriesFrom(RAW, rawPriceOf, raw, from), seriesFrom(GRADED, gradedPriceOf, graded, from)])
  b.forEach((points, key) => a.set(key, points))
  return a
}

async function seriesFrom(store: Store, priceOf: PriceOf, items: HistoryItem[], from: Date): Promise<Map<string, PricePoint[]>> {
  const result = new Map<string, PricePoint[]>()
  const fromMonth = from.toISOString().slice(0, 7)
  const fromMs = from.getTime()

  // Grouped by catalog (Japanese Pokémon has its own catalog and history), priced by game.
  for (const [catalogKey, { game, items: gameItems }] of Array.from(byCatalogOf(items).entries())) {
    const byId = await loadCatalogMap<{ id: string; rarity?: string; publicCode?: string; set?: string; setCode?: string; setName?: string }>(catalogKey)

    // Group by set so each month doc is loaded once per set.
    const bySet = new Map<string, { item: HistoryItem; card: CardFields }[]>()
    for (const item of gameItems) {
      const card = byId.get(item.apiId)
      if (!card) continue
      const key = setKeyOf(card) as string
      if (!bySet.has(key)) bySet.set(key, [])
      bySet.get(key)!.push({ item, card: { rarity: card.rarity, publicCode: card.publicCode } })
    }

    if (bySet.size > MAX_SERIES_SETS) throw new TooManySetsError(`${bySet.size} sets`)
    await eachLimited(Array.from(bySet.entries()), SET_CONCURRENCY, async ([setKey, rows]) => {
      const monthDocs = await loadSetMonths(store, catalogKey, setKey, fromMonth)
      for (const monthDoc of Array.from(monthDocs.values())) {
        for (const entry of Array.from(monthDoc.values())) {
          if (new Date(entry.t).getTime() < fromMs) continue
          for (const { item, card } of rows) {
            const price = priceOf(game, item, entry.p, card)
            if (price === null) continue
            if (!result.has(item.key)) result.set(item.key, [])
            result.get(item.key)!.push({ date: entry.t, price })
          }
        }
      }
    })
  }

  result.forEach((points) => points.sort((a, b) => a.date.localeCompare(b.date)))
  return result
}

// Runs `fn` over `list`, at most `limit` at a time.
async function eachLimited<T>(list: T[], limit: number, fn: (x: T) => Promise<void>): Promise<void> {
  let next = 0
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (next < list.length) await fn(list[next++])
  }))
}

