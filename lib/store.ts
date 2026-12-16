import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { Card, Game, SoldCard } from './types'
import type { PriceStatus } from './api/priceStatus'
import type { GradedSource } from './api/gradedPrices'
import { sharpImageUrl } from './utils'
import type { PortfolioSort, SlabFilter, CardSpin } from './firebase/preferences'
import type { CurrencyCode } from './currency'
import { ALL_GAMES } from './types'

interface TCGStore {
  cards: Card[]
  soldCards: SoldCard[]
  /** soldCards has been read from Firestore this session (it's loaded on first need — lib/soldCards.ts) */
  soldLoaded: boolean
  // Live catalog price per user card id (from app/api/prices/*), laid over each card's
  // currentPrice in memory by withLivePrice() — never written to Firestore. Prices live only in
  // the shared catalog; see components/PriceAutoUpdater.tsx.
  livePrices: Record<string, number>
  // Slabs priced from PriceCharting's sales for their grade (user card id → { key, url }) and
  // whether graded pricing is on at all (server env GRADED_PRICES). components/pricing/
  // GradedPriceTag.tsx shows the source; a graded card missing here is valued raw ("Raw est.").
  gradedSources: Record<string, GradedSource>
  gradedOn: boolean
  // Each card's price at the start of each Portfolio window, from the shared price history
  // (app/api/price-history, mode "baselines"). Keyed by user card id.
  priceBaselines: Record<string, PriceBaseline>
  // Real progress of this session's first price load (live prices per game + window baselines).
  // Portfolio / Analytics stay behind the logo loader until it's complete, so they never flash
  // stale values or a false "no price history" note. Not persisted.
  priceLoad: { done: number; total: number; complete: boolean }
  // Prices are being refreshed right now — the numbers on screen are the last ones saved on this device
  // (or the previous sync's) until it's done. Portfolio shows "Updating prices…" and its totals roll to
  // the fresh values (components/RollingNumber.tsx). Not persisted.
  pricesRefreshing: boolean
  activeGame: Game
  // ISO time of the catalog sync whose prices were last applied to this user's cards (see
  // components/PriceAutoUpdater.tsx) — not a manual-refresh time anymore.
  lastPriceRefresh: string | null
  // Shared price-update health for Portfolio's "Prices updated …" line; not persisted.
  priceStatus: PriceStatus | null
  calcFloor: number
  slabFilter: SlabFilter   // Top Performers: all cards / only slabs / only raw (lib/firebase/preferences.ts)
  showFilters: boolean
  activeGames: Game[]
  // The games this user has chosen to track (Inventory's game tabs + "+" picker). Inventory,
  // Portfolio, and Cardex only ever show these — cards for an untracked game are kept untouched
  // in Firestore, just hidden until the game is tracked again. Loaded from
  // users/{uid}/settings/preferences on login (lib/firebase/preferences.ts); also persisted to
  // localStorage below purely so the first render after a reload doesn't flash the default.
  trackedGames: Game[]
  timeFrame: 'entry' | '1d' | '7d' | '30d' | '365d'
  hiddenGroups: string[]
  // Portfolio's card-list sort and its "include sold" toggle — account-wide like the Filters
  // panel (lib/preferencesSync.ts), so they never reset on a page visit or another device.
  portfolioSort: PortfolioSort
  includeSold: boolean
  // The currency prices are shown in (Settings → Currency, lib/currency.ts); everything is stored
  // in USD. Account-wide (lib/preferencesSync.ts) and persisted below.
  currency: CurrencyCode
  setCurrency: (code: CurrencyCode, fromUser?: boolean) => void
  // How a Cardex card twists as it pops open (Settings → Cardex Settings, lib/firebase/preferences.ts
  // CARD_SPINS). Account-wide (lib/preferencesSync.ts) — not kept on the device: the account's choice
  // arrives with the preferences doc, and every device first stored the old 'full' default.
  cardSpin: CardSpin
  setCardSpin: (spin: CardSpin) => void
  cardUnlocks: { id: string; card: Card }[]

  // Populated by AuthProvider on login
  loadUserCards: (cards: Card[]) => void
  loadUserSoldCards: (cards: SoldCard[]) => void
  clearUserData: () => void

  // Local state mutations (caller is responsible for Firestore sync)
  addCard: (card: Card) => void
  updateCard: (id: string, updates: Partial<Card>) => void
  deleteCard: (id: string) => void
  addSoldCard: (card: SoldCard) => void
  removeSoldCard: (id: string) => void
  updateSoldCard: (id: string, updates: Partial<SoldCard>) => void
  setActiveGame: (game: Game) => void
  applyLivePrices: (prices: Record<string, number>) => void
  setGradedSources: (sources: Record<string, GradedSource>, on: boolean) => void
  setPriceBaselines: (baselines: Record<string, PriceBaseline>) => void
  setPriceLoad: (load: { done: number; total: number; complete: boolean }) => void
  setPricesRefreshing: (on: boolean) => void
  setLastPriceRefresh: (date: string) => void
  setPriceStatus: (status: PriceStatus | null) => void
  setCalcFloor: (v: number) => void
  setSlabFilter: (v: SlabFilter) => void
  setShowFilters: (v: boolean) => void
  setActiveGames: (games: Game[]) => void
  setTrackedGames: (games: Game[]) => void
  // The account's saved tracked games arriving (sign-in / another device) — unlike
  // setTrackedGames, never touches the Portfolio game filter.
  applyAccountTrackedGames: (games: Game[]) => void
  setPortfolioSort: (sort: PortfolioSort) => void
  setIncludeSold: (v: boolean) => void
  setTimeFrame: (frame: 'entry' | '1d' | '7d' | '30d' | '365d') => void
  toggleHiddenGroup: (group: string) => void
  pushCardUnlock: (card: Card) => void
  dismissCardUnlock: (id: string) => void
}

export const DEFAULT_TRACKED_GAMES: Game[] = ['riftbound']

export interface PriceBaseline {
  d1: number | null
  d7: number | null
  d30: number | null
  d365: number | null
  first: number | null   // earliest recorded price
}

// A catalog-priced card shows the live catalog price; one with no catalog match (no apiId) keeps
// its own stored price. (The old per-card "Manual 🔒" price is retired and ignored.)
export function withLivePrice(card: Card, prices: Record<string, number>): Card {
  // Every card passes through here on its way into the store, so it's also where a saved
  // thumbnail-size image is swapped for the full-size one (lib/utils.ts sharpImageUrl).
  const sharp = sharpImageUrl(card.imageUrl)
  if (sharp !== card.imageUrl) card = { ...card, imageUrl: sharp }
  if (!card.apiId) return card
  const live = prices[card.id]
  return live != null && live !== card.currentPrice ? { ...card, currentPrice: live } : card
}

// Which games Portfolio actually counts: the Filters panel's game toggles, narrowed to the games
// this user tracks. Falls back to every tracked game if that intersection is empty (e.g. the
// filter only had a now-untracked game switched on), so Portfolio never silently shows nothing.
export function portfolioGames(activeGames: Game[], trackedGames: Game[]): Game[] {
  const both = trackedGames.filter((g) => activeGames.includes(g))
  return both.length > 0 ? both : trackedGames
}

export const useStore = create<TCGStore>()(
  persist(
    (set) => ({
  cards: [],
  soldCards: [],
  soldLoaded: false,
  livePrices: {},
  gradedSources: {},
  gradedOn: false,
  priceBaselines: {},
  priceLoad: { done: 0, total: 0, complete: false },
  pricesRefreshing: false,
  activeGame: 'pokemon',
  lastPriceRefresh: null,
  priceStatus: null,
  calcFloor: 0,
  slabFilter: 'all',
  showFilters: false,
  activeGames: [...ALL_GAMES],
  trackedGames: DEFAULT_TRACKED_GAMES,
  timeFrame: 'entry' as const,
  hiddenGroups: [] as string[],
  portfolioSort: 'pnl' as PortfolioSort,
  includeSold: false,
  currency: 'USD',
  setCurrency: (currency) => set({ currency }),
  // 1 twist for everyone until they pick otherwise (the Owner's call, 2026-11-24)
  cardSpin: 'one' as CardSpin,
  setCardSpin: (cardSpin) => set({ cardSpin }),
  cardUnlocks: [] as { id: string; card: Card }[],

  loadUserCards: (cards) => set((state) => ({ cards: cards.map((c) => withLivePrice(c, state.livePrices)) })),
  loadUserSoldCards: (soldCards) => set({ soldLoaded: true, soldCards: soldCards.map((c) => ({ ...c, imageUrl: sharpImageUrl(c.imageUrl) })) }),
  clearUserData: () => set({ cards: [], soldCards: [], soldLoaded: false, livePrices: {}, gradedSources: {}, gradedOn: false, priceBaselines: {}, priceLoad: { done: 0, total: 0, complete: false }, lastPriceRefresh: null, cardUnlocks: [], trackedGames: DEFAULT_TRACKED_GAMES }),

  addCard: (card) =>
    set((state) => ({ cards: [...state.cards, withLivePrice(card, state.livePrices)] })),

  // A change to what the card is (its grade, printing or catalog card) makes its live price and
  // PriceCharting source stale — they'd show the old grade's price and credit until the reload the
  // change triggers (PriceAutoUpdater) answers. So they're dropped and the saved price shows.
  updateCard: (id, updates) =>
    set((state) => {
      const identity = (['apiId', 'isFoil', 'edition', 'finish', 'language', 'gradingCompany', 'grade', 'gradeTier', 'condition'] as const)
        .some((k) => k in updates && updates[k] !== state.cards.find((c) => c.id === id)?.[k])
      if (!identity) return { cards: state.cards.map((c) => (c.id === id ? withLivePrice({ ...c, ...updates }, state.livePrices) : c)) }
      const { [id]: _price, ...livePrices } = state.livePrices
      const { [id]: _source, ...gradedSources } = state.gradedSources
      return { livePrices, gradedSources, cards: state.cards.map((c) => (c.id === id ? { ...c, ...updates } : c)) }
    }),

  deleteCard: (id) =>
    set((state) => ({ cards: state.cards.filter((c) => c.id !== id) })),

  addSoldCard: (card) =>
    set((state) => ({ soldCards: [{ ...card, imageUrl: sharpImageUrl(card.imageUrl) }, ...state.soldCards] })),

  removeSoldCard: (id) =>
    set((state) => ({ soldCards: state.soldCards.filter((c) => c.id !== id) })),

  updateSoldCard: (id, updates) =>
    set((state) => ({ soldCards: state.soldCards.map((c) => (c.id === id ? { ...c, ...updates } : c)) })),

  setActiveGame: (game) => set({ activeGame: game }),

  applyLivePrices: (prices) =>
    set((state) => {
      // withLivePrice keeps an unchanged card the same object — when none changed, keep the same
      // array too, so nothing that watches `cards` (cache write, badges, Cardex share, totals) re-runs
      let changed = false
      const cards = state.cards.map((c) => { const n = withLivePrice(c, prices); if (n !== c) changed = true; return n })
      return changed ? { livePrices: prices, cards } : { livePrices: prices }
    }),

  setGradedSources: (gradedSources, gradedOn) => set({ gradedSources, gradedOn }),
  setPriceBaselines: (priceBaselines) => set({ priceBaselines }),
  setPriceLoad: (priceLoad) => set({ priceLoad }),
  setPricesRefreshing: (pricesRefreshing) => set({ pricesRefreshing }),

  setLastPriceRefresh: (date) => set({ lastPriceRefresh: date }),
  setPriceStatus: (status) => set({ priceStatus: status }),

  // Queued rather than a single value — a fast burst of "first copy" adds (e.g. logging a whole
  // box unboxing) shouldn't clobber earlier unlocks before the user's seen them. CardUnlockToast
  // shows only the front of the queue at a time.
  pushCardUnlock: (card) =>
    set((state) => ({ cardUnlocks: [...state.cardUnlocks, { id: `${card.id}-${Date.now()}`, card }] })),

  dismissCardUnlock: (id) =>
    set((state) => ({ cardUnlocks: state.cardUnlocks.filter((u) => u.id !== id) })),

  setCalcFloor: (v) => set({ calcFloor: v }),
  setSlabFilter: (v) => set({ slabFilter: v }),
  setShowFilters: (v) => set({ showFilters: v }),
  setActiveGames: (games) => set({ activeGames: games }),
  // A game the user newly tracks (Inventory's "+") also gets switched on in Portfolio's game
  // filter — otherwise a game toggled off there long ago would look tracked but show nothing.
  // Only for that click: loading the account's games uses applyAccountTrackedGames, or every
  // sign-in on a fresh device would switch filtered-out games back on (and save that).
  setTrackedGames: (games) =>
    set((state) => ({
      trackedGames: games,
      activeGames: Array.from(new Set([...state.activeGames, ...games.filter((g) => !state.trackedGames.includes(g))])),
    })),
  applyAccountTrackedGames: (games) => set({ trackedGames: games }),
  setPortfolioSort: (portfolioSort) => set({ portfolioSort }),
  setIncludeSold: (includeSold) => set({ includeSold }),
  setTimeFrame: (frame) => set({ timeFrame: frame }),
  toggleHiddenGroup: (group) =>
    set((state) => ({
      hiddenGroups: state.hiddenGroups.includes(group)
        ? state.hiddenGroups.filter((g) => g !== group)
        : [...state.hiddenGroups, group],
    })),
    }),
    {
      name: 'tcghaven-filters',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        calcFloor: state.calcFloor,
        slabFilter: state.slabFilter,
        activeGames: state.activeGames,
        trackedGames: state.trackedGames,
        timeFrame: state.timeFrame,
        hiddenGroups: state.hiddenGroups,
        portfolioSort: state.portfolioSort,
        includeSold: state.includeSold,
        currency: state.currency,
        lastPriceRefresh: state.lastPriceRefresh,
      }),
      // A device that opened the app on 2026-11-24 stored cardSpin 'full' (the old default) — never
      // bring that back; the account's own choice comes from the preferences doc (preferencesSync)
      merge: (persisted, current) => {
        const { cardSpin: _old, ...rest } = (persisted ?? {}) as Partial<TCGStore>
        void _old
        return { ...current, ...rest }
      },
    }
  )
)
