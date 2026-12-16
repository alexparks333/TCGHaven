'use client'

import { PrintingTags, LanguageNote, printingType, printingTypeTone } from '@/components/PrintingTags'
import { GradedPriceTag } from '@/components/GradedPriceTag'
import { useState, useEffect, useMemo, useRef, startTransition } from 'react'
import { Plus, Search, Trash2, Edit2, AlertTriangle, CalendarDays, X, ChevronDown, DollarSign, Check, Filter, ScanLine } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useStore } from '@/lib/store'
import { useShallow } from 'zustand/react/shallow'
import { formatCurrency, openEbaySearch, localDateString, cardIdentityKey, RARITY_LABELS_BY_GAME, cardexHref } from '@/lib/utils'
import { conditionLabel, GAME_COLORS, GAME_LABELS, type Game, type Card, type SoldCard, type SoldVia } from '@/lib/types'
import { CARDEX_RARITY_ORDER } from '@/lib/api/catalog'
import { GamePicker } from '@/components/GamePicker'
import { AddCardDialog } from '@/components/inventory/AddCardDialog'
import { ScanReviewDialog } from '@/components/inventory/ScanReviewDialog'
import { inApp } from '@/lib/nativeApp'
import type { ScannedCard } from '@/lib/scan/scanner'
import { AuthGuard } from '@/components/auth/AuthGuard'
import { useAuth } from '@/components/auth/AuthProvider'
import { removeCard, removeCards, editCard as editCardInFirestore, saveSoldCard, newCardRef } from '@/lib/firebase/db'
import { SOLD_VIA } from '@/lib/sold'
import { saveTrackedGames } from '@/lib/firebase/preferences'
import { cn } from '@/lib/utils'

const RENDER_STEP = 50
import { useScrollLock } from '@/lib/useScrollLock'
import { cardImage } from '@/lib/cardImage'
import { CardName } from '@/components/CardName'
import { displayCurrency, toDisplay, toUSD } from '@/lib/currency'
import { usePremiumAccess } from '@/components/premium/PremiumProvider'
import dynamic from 'next/dynamic'
import { ALL_GAMES } from '@/lib/types'
import { isGameComingSoon } from '@/lib/comingSoon'

// The QR code (and its library) loads only when the dialog opens
const ScanFromPhoneDialog = dynamic(() => import('@/components/inventory/ScanFromPhoneDialog').then((m) => m.ScanFromPhoneDialog), { ssr: false })

const GAMES: Game[] = [...ALL_GAMES]

// Module-level (not component-local) so it survives InventoryPage unmounting/remounting as the
// user switches tabs — see the backfill effect below for why a component-local ref isn't enough.
let backfillRanThisSession = false

function todayISO() {
  return localDateString()
}

function cardDate(card: Card): string {
  const raw = card.createdAt ?? card.purchaseDate ?? ''
  if (!raw) return ''
  // createdAt is a full UTC timestamp (new Date().toISOString()) — must convert to the local
  // calendar day, not slice the UTC date, or "date added" is off by one near the UTC day
  // boundary. purchaseDate is already a bare local YYYY-MM-DD from the date picker, so it's
  // safe to slice as-is.
  return raw.length > 10 ? localDateString(new Date(raw)) : raw.slice(0, 10)
}

// A copy's worth in the totals — valued exactly as Portfolio and the value history value it
// (lib/valueHistory.ts): its live price, or what was paid while it has none (an unpriced copy
// counted as $0 here made Inventory's market total disagree with Portfolio's)
const copyValue = (c: Card) => (c.currentPrice ?? c.purchasePrice) * c.quantity

interface CardGroup {
  key: string
  lots: Card[]         // each Firestore document (separate purchase)
  totalQty: number
  totalPaid: number    // sum of purchasePrice * quantity across all lots
  rep: Card            // representative card (latest lot) for image/name/set display
  currentPrice: number // from any lot that has it
}

export default function InventoryPage() {
  const {
    cards, deleteCard, addSoldCard, activeGame, setActiveGame, updateCard,
    trackedGames, setTrackedGames,
  } = useStore(useShallow((s) => ({ cards: s.cards, deleteCard: s.deleteCard, addSoldCard: s.addSoldCard, activeGame: s.activeGame, setActiveGame: s.setActiveGame, updateCard: s.updateCard, trackedGames: s.trackedGames, setTrackedGames: s.setTrackedGames })))
  const { user, dataLoading } = useAuth()
  const router = useRouter()
  // Mac keyboards say ⌘ for the recently-sold click (read after the first render, so server and browser agree)
  const [isMac, setIsMac] = useState(false)
  useEffect(() => { setIsMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) }, [])
  const [search, setSearch] = useState('')
  const [showGamePicker, setShowGamePicker] = useState(false)
  const gamePickerRef = useRef<HTMLDivElement>(null)
  const [showAdd, setShowAdd] = useState(false)
  // The card scanner is iPhone-app only (docs/card-scanner.md) — known after mount, so the server render
  // and the first client render agree
  const [canScan, setCanScan] = useState(false)
  const { openPremium } = usePremiumAccess()
  useEffect(() => { setCanScan(inApp()) }, [])
  // Wake the scanner's matching server while the page is open (usually already done as the app
  // opened — the same warm-up is reused), so the first scanned card doesn't wait for it to load
  // the catalogs (~14 s cold; ~0.3 s a card once warm)
  useEffect(() => {
    if (!canScan || trackedGames.length === 0) return
    import('@/lib/scan/scanner').then((m) => m.warmServer(trackedGames)).catch(() => {})
  }, [canScan, trackedGames])
  const [scanned, setScanned] = useState<ScannedCard[] | null>(null)
  async function startScan() {
    try {
      const { scanCards, scanLimitHit } = await import('@/lib/scan/scanner')
      const cards = await scanCards(trackedGames.length ? trackedGames : [activeGame])
      if (cards.length) setScanned(cards)
      // Ran out of this month's free scans (Haven Premium) → the Premium sheet
      else if (scanLimitHit()) openPremium('scan-limit')
    } catch (err) {
      console.error('Card scanner failed:', err)
      setSaveError('The card scanner couldn’t start. Update the TCGHaven app and try again.')
    }
  }
  const [saveError, setSaveError] = useState<string | null>(null)
  // Opened from the website's "Scan with your phone" QR code (/inventory?scan=1): start the scanner
  // once the collection has loaded (it decides which games are scanned)
  const [scanLink, setScanLink] = useState(false)
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('scan') !== '1') return
    window.history.replaceState(null, '', '/inventory')
    setScanLink(true)
  }, [])
  useEffect(() => {
    if (!scanLink || !canScan || !user || dataLoading) return
    setScanLink(false)
    startScan()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanLink, canScan, user, dataLoading])
  // On the website: the Scan button shows a QR code that opens the scanner on the phone
  const [showPhoneScan, setShowPhoneScan] = useState(false)
  const [dateFilter, setDateFilter] = useState<string>('')
  const [selectedRarities, setSelectedRarities] = useState<Set<string>>(new Set())
  const [showRarityFilter, setShowRarityFilter] = useState(false)
  const rarityFilterRef = useRef<HTMLDivElement>(null)
  const [sellCard, setSellCard] = useState<Card | null>(null)
  useScrollLock(sellCard !== null)
  const [salePrice, setSalePrice] = useState('')
  const [saleDate, setSaleDate] = useState(todayISO)
  // How many of the lot are sold (a lot of 3 can sell 1 — the rest stay in Inventory), where, the
  // fees + shipping paid, a note (2026-12-16). salePriceTyped: the price was typed, so changing the
  // quantity no longer refills it.
  const [sellQty, setSellQty] = useState(1)
  const [sellVia, setSellVia] = useState<SoldVia | undefined>(undefined)
  const [sellFees, setSellFees] = useState('')
  const [sellNote, setSellNote] = useState('')
  const [salePriceTyped, setSalePriceTyped] = useState(false)
  const [sellError, setSellError] = useState<string | null>(null)
  const [isSelling, setIsSelling] = useState(false)
  const [soldCelebration, setSoldCelebration] = useState<string | null>(null)
  const celebTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The hold-to-sell fill is drawn straight onto its element each frame (a transform), not through
  // state — state re-rendered this whole page 60 times a second during the hold (2026-11-30)
  const holdFillRef = useRef<HTMLDivElement>(null)
  const setHoldProgress = (pct: number) => {
    const el = holdFillRef.current
    if (el) el.style.transform = `scaleX(${pct / 100})`
  }
  const holdRafRef = useRef<number | null>(null)
  const holdStartRef = useRef<number | null>(null)
  const holdFiredRef = useRef(false)

  // Background: fill in missing rarity (used by the rarity filter below) for cards that need it,
  // from the catalog. Rarity was never captured before AddCardDialog started storing it, so this
  // is what makes the rarity filter actually work on cards added before that. Also
  // re-syncs a card still carrying the stale pre-rename 'Showcase' rarity value (Alt
  // Art/Overnumbered used to be flattened into it). Runs once per browser session, after the
  // Firestore load finishes — running earlier would see an empty store and never retry.
  //
  // The "once" guard MUST live outside the component (see `backfillRanThisSession` above), not
  // in a useRef: cards with no catalog match at all never leave `needsBackfill` (nothing to write, so `updateCard` never fires to shrink
  // it). A component-local ref resets every time InventoryPage remounts — i.e. every time you
  // navigate away and back — so on a large collection with any such cards, simply revisiting
  // this tab re-fired the *entire* unresolved batch as one uncapped `Promise.all`, hundreds of
  // parallel fetches deep, saturating the dev server and freezing the tab for anyone navigating
  // elsewhere while it ran. Concurrency is also now capped for the same reason in miniature.
  useEffect(() => {
    if (!user || dataLoading || backfillRanThisSession) return
    const uid = user.uid
    // 'Showcase' is a stale pre-rename rarity value (Alt Art/Overnumbered used to be flattened
    // into it) — treat it the same as missing so a card still carrying it self-heals here too,
    // not just via the Settings repair tool.
    // Rarity only — prices are never written onto cards anymore; they come live from the catalog
    // (components/PriceAutoUpdater.tsx).
    const needsBackfill = cards.filter((c) => c.name && (!c.rarity || c.rarity === 'Showcase'))
    if (!needsBackfill.length) return
    backfillRanThisSession = true
    let cancelled = false
    async function backfill(card: Card) {
      if (cancelled) return
      try {
        const res = await fetch(`/api/cards/search?game=${card.game}&q=${encodeURIComponent(card.name)}`)
        if (!res.ok) return
        const results = await res.json()
        const match =
          results.find((r: { id: string }) => r.id === card.apiId) ??
          results.find((r: { number: string; set: string }) => r.number === card.number && r.set === card.setCode) ??
          results.find((r: { name: string }) => r.name === card.name)
        if (!match) return
        const updates: Partial<Card> = {}
        if ((!card.rarity || card.rarity === 'Showcase') && match.rarity && match.rarity !== card.rarity) updates.rarity = match.rarity
        if (Object.keys(updates).length > 0 && !cancelled) {
          updateCard(card.id, updates)
          editCardInFirestore(uid, card.id, updates).catch(() => {})
        }
      } catch { /* ignore individual failures */ }
    }
    // Bounded worker pool instead of Promise.all(needsBackfill.map(...)) — a large collection
    // (thousands of cards) would otherwise fire that many concurrent requests in one burst.
    // Kept below the browser's per-host connection limit (6 in Chrome) so this background sweep
    // never fully occupies the connection pool — otherwise every other tab's own page-load fetch
    // (Cardex, Pack Analysis, Admin, Settings, Sold all fetch their own data on mount) queues
    // behind it and that tab looks frozen until a connection frees up.
    const CONCURRENCY = 3
    let idx = 0
    async function worker() {
      while (idx < needsBackfill.length) {
        if (cancelled) return
        await backfill(needsBackfill[idx++])
      }
    }
    Promise.all(Array.from({ length: Math.min(CONCURRENCY, needsBackfill.length) }, worker))
    return () => { cancelled = true }
  // `cards` deliberately excluded: this only needs the snapshot present once dataLoading flips
  // false (by then AuthProvider's initial Firestore load has already populated it). Depending on
  // `cards` here would re-fire on every single write this same effect makes — cancelling every
  // other in-flight lookup mid-backfill, so only a handful of cards would ever actually get filled in.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, dataLoading])
  const [editCard, setEditCard] = useState<Card | null>(null)
  const [expandedKey, setExpandedKey] = useState<string | null>(null)

  // Opened from the Cardex zoom's edit button (/inventory?card={id}): that copy's game, its name in
  // the search, its row opened if it has several lots — then scrolled to and lit up for a moment,
  // so it can be edited or deleted here (the Cardex never deletes)
  const [focusCardId, setFocusCardId] = useState<string | null>(null)
  const [litKey, setLitKey] = useState<string | null>(null)
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('card')
    if (!id) return
    window.history.replaceState(null, '', '/inventory')
    setFocusCardId(id)
  }, [])
  useEffect(() => {
    if (!focusCardId || dataLoading) return
    const card = cards.find((c) => c.id === focusCardId)
    // On a fresh page load the collection can still be empty here — wait for it rather than give
    // up (opening the link directly landed on the wrong tab, 2026-11-19); a card that isn't in a
    // loaded collection (deleted since) just leaves the page as it is
    if (!card && cards.length === 0) return
    setFocusCardId(null)
    if (!card) return
    setActiveGame(card.game)
    setSearch(card.name)
    setDateFilter('')
    setSelectedRarities(new Set())
    const key = cardIdentityKey(card)
    if (cards.filter((c) => cardIdentityKey(c) === key).length > 1) setExpandedKey(key)
    setLitKey(key)
    // after the filtered list renders
    setTimeout(() => document.getElementById(`inv-row-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 120)
    setTimeout(() => setLitKey(null), 2600)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusCardId, dataLoading, cards])

  function openSell(card: Card) {
    setSellCard(card)
    const qty = Math.max(1, card.quantity || 1)
    setSellQty(qty)   // the whole lot, as before — fewer with the − button
    setSalePrice(suggestedSalePrice(card, qty))
    setSalePriceTyped(false)
    setSellVia(undefined)
    setSellFees('')
    setSellNote('')
    setSaleDate(todayISO())
    setHoldProgress(0)
    setSellError(null)
    setIsSelling(false)
  }

  // The sale price box starts on the cards' value (market, else what was paid) × how many — the
  // price is the total for the lot, in the collector's currency
  function suggestedSalePrice(card: Card, qty: number): string {
    const each = card.currentPrice || card.purchasePrice || 0
    return each > 0 ? String(Math.round(toDisplay(each * qty) * 100) / 100) : ''
  }

  function changeSellQty(qty: number) {
    if (!sellCard) return
    const q = Math.min(Math.max(1, qty), Math.max(1, sellCard.quantity || 1))
    setSellQty(q)
    if (!salePriceTyped) setSalePrice(suggestedSalePrice(sellCard, q))
  }

  function startHold() {
    if (!sellCard || !(parseFloat(salePrice) > 0)) return
    holdStartRef.current = Date.now()
    holdFiredRef.current = false
    function tick() {
      if (!holdStartRef.current) return
      const elapsed = Date.now() - holdStartRef.current
      const progress = Math.min((elapsed / 1000) * 100, 100)
      setHoldProgress(progress)
      if (progress >= 100 && !holdFiredRef.current) {
        holdFiredRef.current = true
        handleSold()
      } else if (progress < 100) {
        holdRafRef.current = requestAnimationFrame(tick)
      }
    }
    holdRafRef.current = requestAnimationFrame(tick)
  }

  function cancelHold() {
    if (holdRafRef.current) cancelAnimationFrame(holdRafRef.current)
    holdStartRef.current = null
    holdRafRef.current = null
    if (!holdFiredRef.current) setHoldProgress(0)
  }

  async function handleSold() {
    if (!user || !sellCard) return
    setIsSelling(true)
    setSellError(null)
    const soldAt = new Date().toISOString()
    const lotQty = Math.max(1, sellCard.quantity || 1)
    const qty = Math.min(Math.max(1, sellQty), lotQty)
    const partial = qty < lotQty
    const fees = toUSD(parseFloat(sellFees) || 0)
    // Part of a lot: the sold cards get their own id, the rest stay in Inventory under the old one
    const soldId = partial ? newCardRef(user.uid).id : sellCard.id
    const soldCard: SoldCard = {
      ...sellCard,
      id: soldId,
      quantity: qty,
      soldDate: saleDate,
      soldPrice: toUSD(parseFloat(salePrice) || 0), // stored in USD
      soldAt,
      ...(sellVia && { soldVia: sellVia }),
      ...(fees > 0 && { fees }),
      ...(sellNote.trim() && { soldNote: sellNote.trim() }),
    }
    const { id: _soldId, ...soldCardData } = soldCard
    const cardId = sellCard.id

    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('timeout')), 10000)
    )

    try {
      await Promise.race([saveSoldCard(user.uid, soldId, soldCardData), timeout])
      if (partial) await Promise.race([editCardInFirestore(user.uid, cardId, { quantity: lotQty - qty }), timeout])
      else await Promise.race([removeCard(user.uid, cardId), timeout])
      // Both writes confirmed — now update local state
      addSoldCard(soldCard)
      if (partial) updateCard(cardId, { quantity: lotQty - qty })
      else deleteCard(cardId)
      setSellCard(null)
      setHoldProgress(0)
      // Celebration overlay
      if (celebTimerRef.current) clearTimeout(celebTimerRef.current)
      setSoldCelebration(soldCard.name)
      celebTimerRef.current = setTimeout(() => setSoldCelebration(null), 1300)
    } catch (err) {
      console.error('Sale failed:', err)
      const code = (err as { code?: string })?.code
      const isTimeout = (err as Error)?.message === 'timeout'
      const msg = isTimeout
        ? 'Sale timed out — Firestore is not responding. Your card is still in inventory. Check your connection or Firebase quota.'
        : code === 'resource-exhausted'
        ? 'Sale failed: daily Firestore quota exceeded. Try again tomorrow or upgrade your Firebase plan.'
        : code === 'permission-denied'
        ? 'Sale failed: Firestore rules need to allow the soldCards collection. Update your Firebase security rules.'
        : `Sale failed: ${code ?? 'unknown error'}. Your card is still in inventory.`
      setSellError(msg)
      setHoldProgress(0)
      holdFiredRef.current = false
    } finally {
      setIsSelling(false)
    }
  }

  // Cards visible in the table: game tab + search + date filter + rarity filter
  const filtered = useMemo(
    () => {
      const q = search.toLowerCase() // once, not twice per card
      return cards
        .filter(
          (c) =>
            c.game === activeGame &&
            (q === '' ||
              c.name.toLowerCase().includes(q) ||
              c.set.toLowerCase().includes(q)) &&
            (dateFilter === '' || cardDate(c) === dateFilter) &&
            (selectedRarities.size === 0 || (c.rarity ? selectedRarities.has(c.rarity) : false))
        )
        .sort((a, b) => (b.createdAt ?? b.purchaseDate ?? '').localeCompare(a.createdAt ?? a.purchaseDate ?? ''))
    },
    [cards, activeGame, search, dateFilter, selectedRarities]
  )

  // Rarity options for the filter popover — scoped to the active game tab only (not further
  // narrowed by search/date), so picking a rarity doesn't make the option list shift under you.
  const availableRarities = useMemo(() => {
    const set = new Set<string>()
    for (const c of cards) { if (c.game === activeGame && c.rarity) set.add(c.rarity) }
    return Array.from(set).sort((a, b) => (CARDEX_RARITY_ORDER[a] ?? 50) - (CARDEX_RARITY_ORDER[b] ?? 50))
  }, [cards, activeGame])

  // Close the rarity popover on outside click
  useEffect(() => {
    if (!showRarityFilter) return
    function onClick(e: MouseEvent) {
      if (rarityFilterRef.current && !rarityFilterRef.current.contains(e.target as Node)) setShowRarityFilter(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [showRarityFilter])

  // When no date filter: group duplicate cards into a single row.
  // When date filter active: show individual lots so the session view is accurate.
  const grouped = useMemo<CardGroup[] | null>(() => {
    if (dateFilter) return null  // individual-lot view when filtering by date
    const map = new Map<string, Card[]>()
    for (const card of filtered) {
      const key = cardIdentityKey(card)
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(card)
    }
    return Array.from(map.entries()).map(([key, lots]) => {
      // sort lots newest-first so rep is the latest purchase
      const sorted = [...lots].sort((a, b) => cardDate(b).localeCompare(cardDate(a)))
      const totalQty = lots.reduce((s, c) => s + c.quantity, 0)
      const totalPaid = lots.reduce((s, c) => s + c.purchasePrice * c.quantity, 0)
      const priced = lots.find((c) => (c.currentPrice ?? 0) > 0)
      return {
        key,
        lots: sorted,
        totalQty,
        totalPaid,
        rep: sorted[0],
        currentPrice: priced?.currentPrice ?? 0,
      }
    })
  }, [filtered, dateFilter])

  // Rows are drawn a screenful at a time — drawing every row (900+) on open froze the page for
  // ~0.4s on each visit. More are added as the end of the list scrolls into view.
  const [renderLimit, setRenderLimit] = useState(RENDER_STEP)
  const moreRef = useRef<HTMLDivElement>(null)
  useEffect(() => { setRenderLimit(RENDER_STEP) }, [activeGame, search, dateFilter, selectedRarities])
  useEffect(() => {
    const el = moreRef.current
    if (!el) return
    // The next rows are built as a background update (startTransition): React stops to handle a touch
    // part-way through. Built in one go, a batch froze the page mid-fling on iPhone — a swipe to stop
    // or reverse did nothing until the glide ended (2026-12-07). One step per batch, not two.
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) startTransition(() => setRenderLimit((n) => n + RENDER_STEP))
    }, { rootMargin: '1200px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [renderLimit, grouped, filtered])

  // Session summary: ALL games on the selected date
  const sessionCards = useMemo(
    () => (dateFilter ? cards.filter((c) => cardDate(c) === dateFilter) : []),
    [cards, dateFilter]
  )

  const session = useMemo(() => {
    if (!sessionCards.length) return null
    const paid = sessionCards.reduce((s, c) => s + c.purchasePrice * c.quantity, 0)
    const market = sessionCards.reduce((s, c) => s + copyValue(c), 0)
    const byGame = GAMES.map((game) => {
      const gc = sessionCards.filter((c) => c.game === game)
      return {
        game,
        count: gc.reduce((s, c) => s + c.quantity, 0),
        market: gc.reduce((s, c) => s + copyValue(c), 0),
      }
    }).filter((g) => g.count > 0)
    return { count: sessionCards.reduce((s, c) => s + c.quantity, 0), paid, market, byGame }
  }, [sessionCards])

  const { totalMarket, displayCount } = useMemo(() => ({
    totalMarket: filtered.reduce((s, c) => s + copyValue(c), 0),
    displayCount: grouped
      ? grouped.reduce((s, g) => s + g.totalQty, 0)
      : filtered.reduce((s, c) => s + c.quantity, 0),
  }), [filtered, grouped])

  const gameCounts = useMemo(() => {
    const counts = { pokemon: 0, lorcana: 0, riftbound: 0, onepiece: 0, mtg: 0 } as Record<Game, number>
    for (const c of cards) counts[c.game] = (counts[c.game] || 0) + 1
    return counts
  }, [cards])

  // Only tracked games get a tab — if the shared activeGame (also driven by the Sold page's
  // tabs) points at an untracked one, land on the first tracked game instead.
  useEffect(() => {
    if (!trackedGames.includes(activeGame)) setActiveGame(trackedGames[0])
  }, [trackedGames, activeGame, setActiveGame])

  useEffect(() => {
    if (!showGamePicker) return
    function onClick(e: MouseEvent) {
      if (gamePickerRef.current && !gamePickerRef.current.contains(e.target as Node)) setShowGamePicker(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [showGamePicker])

  // Tracking/untracking a game only changes which tabs show — it never touches the cards
  // themselves, so untracking Pokemon and re-adding it later brings every card right back.
  function updateTrackedGames(next: Game[]) {
    setTrackedGames(next)
    if (user) saveTrackedGames(user.uid, next).catch((err) => console.error('Failed to save tracked games:', err))
  }

  function trackGame(game: Game) {
    updateTrackedGames([...trackedGames, game])
    setActiveGame(game)
    setShowGamePicker(false)
  }

  function untrackGame(game: Game) {
    if (trackedGames.length <= 1) return
    updateTrackedGames(trackedGames.filter((g) => g !== game))
  }

  // A game still in development (Kayou My Little Pony) isn't offered on the live site (lib/comingSoon.ts)
  const untrackedGames = GAMES.filter((g) => !trackedGames.includes(g) && !isGameComingSoon(g))

  // Every delete asks first (2026-12-07: a single card went with one tap — on a phone the trash icon
  // sits next to Edit, so a missed thumb deleted a card with no way back)
  async function handleDelete(card: Card) {
    if (!user) return
    if (!window.confirm(`Delete ${card.name}${card.quantity > 1 ? ` (×${card.quantity})` : ''} from your inventory? This can't be undone.`)) return
    deleteCard(card.id)
    await removeCard(user.uid, card.id)
  }

  // Deletes every lot in a grouped row at once (e.g. 9x Defy bought across separate lots) —
  // one click from the collapsed row, no need to expand and delete each lot individually.
  async function handleDeleteGroup(lots: Card[]) {
    if (!user) return
    const totalQty = lots.reduce((s, c) => s + c.quantity, 0)
    if (lots.length > 1) {
      if (!window.confirm(`Delete all ${lots.length} lots (×${totalQty} total) of this card? This can't be undone.`)) return
    } else if (lots[0] && !window.confirm(`Delete ${lots[0].name}${totalQty > 1 ? ` (×${totalQty})` : ''} from your inventory? This can't be undone.`)) return
    const ids = lots.map((l) => l.id)
    ids.forEach((id) => deleteCard(id))
    await removeCards(user.uid, ids)
  }

  return (
    <AuthGuard>
      <div>
        {saveError && (
          <div className="mb-4 flex items-center gap-3 bg-red-100/50 border border-red-300 rounded-xl px-4 py-3 text-sm text-red-700">
            <AlertTriangle size={16} className="text-red-600 flex-shrink-0" />
            <span>{saveError}</span>
            <button onClick={() => setSaveError(null)} className="ml-auto text-red-500 hover:text-red-700">✕</button>
          </div>
        )}
        <div className="mb-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-bold text-ink">Inventory</h1>
            <div className="flex items-center gap-2 shrink-0">
              {/* The click shortcuts, like the Cardex's (computers only), left of Scan */}
              <div className="hidden lg:flex mr-1 items-center gap-4 rounded-full border border-slate-800 bg-slate-950/50 pl-1.5 pr-4 py-1 text-xs whitespace-nowrap">
                <span className="flex items-center gap-1.5"><kbd className="cardex-kbd">Shift</kbd><span className="text-slate-500">+ click</span><span className="font-semibold text-ink">See in Cardex</span></span>
                <span className="w-px h-4 bg-slate-700" />
                <span className="flex items-center gap-1.5"><kbd className="cardex-kbd">{isMac ? '⌘ Cmd' : 'Ctrl'}</kbd><span className="text-slate-500">+ click</span><span className="font-semibold text-ink">Recently sold</span></span>
              </div>
              {/* In the app: the camera. On the website: a QR code that opens the scanner on the phone */}
              <button onClick={canScan ? startScan : () => setShowPhoneScan(true)} className="btn-secondary whitespace-nowrap !bg-slate-950 hover:!bg-slate-900 border border-slate-700 !text-ink shadow-sm">
                <ScanLine size={16} />
                Scan
              </button>
              <button onClick={() => setShowAdd(true)} className="btn-primary whitespace-nowrap">
                <Plus size={16} />
                Add Card
              </button>
            </div>
          </div>
          {/* Its own line under the buttons, so it never gets squeezed into two */}
          <p className="text-slate-400 text-sm mt-1 whitespace-nowrap">
            {displayCount} cards
            {totalMarket > 0 && <> · market {formatCurrency(totalMarket)}</>}
          </p>
        </div>

        {/* Game bubbles — only the games this user tracks. Phone: the "+" menu adds and removes them.
            Desktop: the "+" adds (shown only while there's a game left to add), a hover × removes. */}
        <GamePicker
          options={trackedGames.map((game) => ({
            id: game,
            label: GAME_LABELS[game],
            shortLabel: game === 'mtg' ? 'Magic' : undefined,
            color: GAME_COLORS[game],
            count: gameCounts[game],
            remove: trackedGames.length > 1
              ? { title: `Stop tracking ${GAME_LABELS[game]} — your cards are kept, just hidden`, onClick: () => untrackGame(game) }
              : undefined,
          }))}
          active={activeGame}
          onSelect={setActiveGame}
          trailing={
            <div className={cn('relative shrink-0', untrackedGames.length === 0 && 'md:hidden')} ref={gamePickerRef}>
              <button
                onClick={() => setShowGamePicker((v) => !v)}
                title="Manage games"
                aria-label="Manage games"
                aria-expanded={showGamePicker}
                className={cn(
                  'w-9 h-9 md:w-[2.375rem] md:h-[2.375rem] rounded-xl border-2 border-dashed flex items-center justify-center transition-colors',
                  showGamePicker
                    ? 'border-slate-400 text-ink'
                    : 'border-slate-700 text-slate-500 hover:border-slate-500 hover:text-slate-300'
                )}
              >
                <Plus size={16} />
              </button>
              {showGamePicker && (
                <div className="absolute right-0 md:right-auto md:left-0 top-full mt-2 z-30 w-64 md:w-60 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-1.5">
                  <div className="md:hidden px-2.5 pt-1.5 pb-2 text-[0.6875rem] font-semibold uppercase tracking-wide text-slate-500">Your games</div>
                  {trackedGames.map((game) => (
                    <div key={game} className="md:hidden flex items-center justify-between gap-2 pl-2.5 pr-1 py-1 text-sm text-slate-300">
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: GAME_COLORS[game] }} />
                        <span className="truncate">{GAME_LABELS[game]}</span>
                      </span>
                      {trackedGames.length > 1 && (
                        <button
                          onClick={() => untrackGame(game)}
                          title={`Stop tracking ${GAME_LABELS[game]} — your cards are kept, just hidden`}
                          aria-label={`Stop tracking ${GAME_LABELS[game]}`}
                          className="shrink-0 p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-100/30 transition-colors"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                  {untrackedGames.length > 0 && (
                    <>
                      <div className="px-2.5 pt-3 md:pt-1.5 pb-2 text-[0.6875rem] font-semibold uppercase tracking-wide text-slate-500">Track another game</div>
                      {untrackedGames.map((game) => (
                        <button
                          key={game}
                          onClick={() => trackGame(game)}
                          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-sm text-slate-300 hover:bg-slate-800 hover:text-ink transition-colors"
                        >
                          <span className="flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: GAME_COLORS[game] }} />
                            {GAME_LABELS[game]}
                          </span>
                          {gameCounts[game] > 0 && <span className="text-xs text-slate-500">{gameCounts[game]} cards</span>}
                        </button>
                      ))}
                    </>
                  )}
                  <div className="md:hidden px-2.5 pt-2 pb-1.5 text-[0.6875rem] text-slate-500">Removing a game keeps its cards, just hidden.</div>
                </div>
              )}
            </div>
          }
        />

        {/* Search + Date filter — search gets its own full-width row on phones (a sideways one too). From here to the card lists, wide: (tailwind.config.ts) not md:, so a sideways phone keeps the phone's layout */}
        <div className="flex flex-wrap wide:flex-nowrap gap-2 mb-4">
          <div className="relative w-full wide:w-auto wide:flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              placeholder="Search cards or sets…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-9 pr-4 py-2.5 text-sm text-ink placeholder-slate-500 focus:outline-none focus:border-slate-600"
            />
          </div>
          <div className="relative" ref={rarityFilterRef}>
            <button
              onClick={() => setShowRarityFilter((v) => !v)}
              className={cn(
                'flex items-center gap-1.5 h-full px-3 py-2.5 rounded-xl text-sm border transition-colors',
                selectedRarities.size > 0
                  ? 'bg-violet-600/20 border-violet-400 text-violet-700'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-ink hover:bg-slate-800',
              )}
              title="Filter by rarity"
            >
              <Filter size={14} />
              {selectedRarities.size > 0 ? `Rarity (${selectedRarities.size})` : 'Rarity'}
            </button>
            {showRarityFilter && (
              <div className="absolute top-full left-0 mt-1 z-30 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-2 w-48 max-h-72 overflow-y-auto">
                {availableRarities.length === 0 ? (
                  <div className="text-xs text-slate-500 px-2 py-1.5">No rarity data yet</div>
                ) : (
                  <>
                    {availableRarities.map((r) => (
                      <label key={r} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-800 cursor-pointer text-sm text-slate-200">
                        <input
                          type="checkbox"
                          checked={selectedRarities.has(r)}
                          onChange={() => setSelectedRarities((prev) => {
                            const next = new Set(prev)
                            if (next.has(r)) next.delete(r); else next.add(r)
                            return next
                          })}
                          className="accent-violet-500"
                        />
                        {RARITY_LABELS_BY_GAME[activeGame]?.[r] ?? r.replace('_', ' ')}
                      </label>
                    ))}
                    {selectedRarities.size > 0 && (
                      <button
                        onClick={() => setSelectedRarities(new Set())}
                        className="w-full text-left text-xs text-slate-500 hover:text-ink px-2 py-1.5 mt-1 border-t border-slate-800"
                      >
                        Clear
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
          {/* No day picked: a calendar bubble (an empty date box drew as a long empty bar on a phone,
              2026-11-20) — tapping it opens the date picker. A day picked: the date box with its ✕. */}
          {!dateFilter ? (
            <label
              title="Show the cards you added on one day"
              className="relative shrink-0 w-[2.625rem] h-[2.625rem] flex items-center justify-center bg-slate-900 border border-slate-800 rounded-xl text-slate-500 hover:text-ink hover:border-slate-600 cursor-pointer transition-colors"
            >
              <CalendarDays size={16} className="pointer-events-none" />
              <input
                type="date"
                value=""
                max={todayISO()}
                aria-label="Show the cards you added on one day"
                onChange={(e) => setDateFilter(e.target.value)}
                // the picker opens on a click anywhere on it (a computer's browser opens it only from its own icon)
                onClick={(e) => { try { e.currentTarget.showPicker?.() } catch { /* not allowed here */ } }}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              />
            </label>
          ) : (
          <div className="relative flex items-center">
            <CalendarDays size={14} className="absolute left-3 text-slate-500 pointer-events-none z-10" />
            <input
              type="date"
              value={dateFilter}
              max={todayISO()}
              onChange={(e) => setDateFilter(e.target.value)}
              className="bg-slate-900 border border-slate-800 rounded-xl pl-9 py-2.5 text-sm text-ink focus:outline-none focus:border-slate-600 w-[10.625rem] cursor-pointer [&::-webkit-calendar-picker-indicator]:invert [&::-webkit-calendar-picker-indicator]:opacity-50 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:hover:opacity-100"
              style={{ paddingRight: '1.5rem' }}
            />
            <button
              onClick={() => setDateFilter('')}
              aria-label="Show every day again"
              className="absolute right-2 text-slate-500 hover:text-ink z-10"
            >
              <X size={13} />
            </button>
          </div>
          )}
        </div>

        {/* Session summary — shown when a date is selected */}
        {session && (
          <div className="mb-6 rounded-2xl border border-violet-300/40 bg-violet-100/30 px-5 py-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold uppercase tracking-wide text-violet-600">
                Session · {dateFilter}
              </span>
              <span className="text-xs text-slate-500">{session.count} cards logged</span>
            </div>
            {/* Phone: smaller figures, cut short rather than spilling into the next column ($1,234.56 didn't fit) */}
            <div className="grid grid-cols-3 gap-3 sm:gap-4 mb-3">
              <div>
                <div className="text-[0.625rem] text-slate-500 uppercase tracking-wide mb-0.5">Market Value</div>
                <div className="text-base sm:text-xl font-bold text-ink truncate tabular-nums">{formatCurrency(session.market)}</div>
              </div>
              <div>
                <div className="text-[0.625rem] text-slate-500 uppercase tracking-wide mb-0.5">Paid</div>
                <div className="text-base sm:text-xl font-bold text-ink truncate tabular-nums">{formatCurrency(session.paid)}</div>
              </div>
              <div>
                <div className="text-[0.625rem] text-slate-500 uppercase tracking-wide mb-0.5">Gain / Loss</div>
                <div className={`text-base sm:text-xl font-bold truncate tabular-nums ${session.market - session.paid >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                  {session.market - session.paid >= 0 ? '+' : ''}{formatCurrency(session.market - session.paid)}
                </div>
              </div>
            </div>
            {session.byGame.length > 0 && (
              <div className="flex gap-3 flex-wrap">
                {session.byGame.map(({ game, count, market }) => (
                  <div
                    key={game}
                    className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full"
                    style={{ backgroundColor: GAME_COLORS[game] + '18', color: GAME_COLORS[game] }}
                  >
                    <span className="font-bold">{GAME_LABELS[game]}</span>
                    <span className="opacity-70">·</span>
                    <span>{count} cards</span>
                    {market > 0 && <><span className="opacity-70">·</span><span>{formatCurrency(market)}</span></>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Cards Table */}
        {filtered.length === 0 ? (
          <div className="card-glass flex flex-col items-center justify-center py-20 text-center">
            <div className="text-4xl mb-3">🃏</div>
            <div className="text-slate-400 font-medium">No cards yet</div>
            <div className="text-slate-600 text-sm mt-1">
              {search ? 'No results for your search.' : `Add your first ${GAME_LABELS[activeGame]} card to get started.`}
            </div>
            {!search && (
              <button onClick={() => setShowAdd(true)} className="btn-primary mt-4">
                <Plus size={14} /> Add Card
              </button>
            )}
          </div>
        ) : grouped ? (
          /* ── Grouped view (no date filter) ── */
          <div className="card-glass">
            <div className="hidden wide:grid grid-cols-[2fr_1fr_1fr_1fr_1fr_1fr_80px] gap-4 px-5 py-3 border-b border-slate-800 text-xs font-semibold text-slate-500 uppercase tracking-wide">
              <span>Card</span><span>Type</span><span>Set</span><span>Condition</span><span>Qty</span><span>Market</span><span></span>
            </div>

            {grouped.slice(0, renderLimit).map((group) => {
              const { key, lots, totalQty, totalPaid: gPaid, rep, currentPrice } = group
              const hasMarket = currentPrice > 0
              const marketTotal = hasMarket ? currentPrice * totalQty : null
              const pnl = hasMarket ? marketTotal! - gPaid : null
              const isExpanded = expandedKey === key
              const multiLot = lots.length > 1

              return (
                <div key={key} id={`inv-row-${key}`} className={cn('border-b border-slate-800/50 last:border-0 transition-colors duration-700', litKey === key && 'inv-row-lit')}>
                  {/* Main row */}
                  <div
                    className="relative grid grid-cols-[1fr_auto] wide:grid-cols-[2fr_1fr_1fr_1fr_1fr_1fr_80px] items-center wide:items-stretch gap-x-3 gap-y-1 wide:gap-4 px-4 wide:px-5 py-2.5 wide:py-2 hover:bg-slate-800/20 transition-colors cursor-pointer"
                    onClick={(e) => {
                      if (e.ctrlKey || e.metaKey) { openEbaySearch(rep); return }
                      if (e.shiftKey) { router.push(cardexHref(rep)); return }
                      router.push(`/portfolio/${lots[0].id}`)
                    }}
                    title="Click to view card detail · Shift+Click to see it in the Cardex · ⌘/Ctrl+Click to search recently sold listings"
                  >
                    <div className="flex items-center gap-3 min-w-0 row-span-2 wide:row-span-1">
                      <div className="relative shrink-0">
                        {rep.imageUrl ? (
                          <img loading="lazy" decoding="async" src={cardImage(rep.imageUrl, 'thumb')} alt={rep.name} className="w-[2.875rem] h-16 wide:w-[3.25rem] wide:h-[4.5rem] object-contain rounded-md" />
                        ) : (
                          <div className="w-[2.875rem] h-16 wide:w-[3.25rem] wide:h-[4.5rem] rounded-md bg-slate-800 flex items-center justify-center text-xs text-slate-600">#{rep.number}</div>
                        )}
                        {/* Phone only (desktop has a Qty column): on the thumbnail's corner so a long name can't wrap it */}
                        {totalQty > 1 && <span className="wide:hidden absolute -top-1.5 -right-2 min-w-[1.125rem] text-center text-[0.5625rem] font-bold leading-none px-1 py-[0.1875rem] rounded-full bg-violet-700 text-white ring-2 ring-slate-900">×{totalQty}</span>}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-ink text-[0.9375rem] wide:text-sm"><CardName name={rep.name} /></span>
                          {rep.nexus && (
                            <span className="text-[0.625rem] font-bold uppercase px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-600 border border-blue-500/30">
                              Nexus
                            </span>
                          )}
                          <PrintingTags card={rep} finishClassName="wide:hidden" />
                        </div>
                        {/* Phone: "Set ✨ · $X ea", matching Portfolio's rows; desktop: number + foil + "$X ea" (set/qty have columns) */}
                        <div className="wide:hidden text-xs text-slate-500">
                          {rep.set}{hasMarket && <> · {formatCurrency(currentPrice)} ea</>}
                        </div>
                        <div className="hidden wide:block text-xs text-slate-500">#{rep.number}{hasMarket && <> · {formatCurrency(currentPrice)} ea</>}</div>
                        {hasMarket && <GradedPriceTag card={rep} className="mt-1" />}
                        {rep.group && <div className="text-[0.625rem] text-violet-600/70 mt-0.5">{rep.group}</div>}
                        <LanguageNote language={rep.language} />
                      </div>
                    </div>
                    {/* Type (Regular / Foil / Reverse Holo) right of the name — 2026-12-10; the finish tag beside the name is phone-only now */}
                    <div className={cn('text-sm hidden wide:flex items-center', printingTypeTone(printingType(rep)))}>{printingType(rep)}</div>
                    <div className="text-sm text-slate-300 hidden wide:flex items-center">{rep.set}</div>
                    <div className="text-sm text-slate-300 hidden wide:flex items-center">
                      {/* lots of a graded card share its grade (cardIdentityKey groups by it), so the slab label never "varies" */}
                      {multiLot && !rep.gradingCompany ? <span className="text-slate-500 text-xs">varies</span> : conditionLabel(rep)}
                    </div>
                    <div className="text-sm font-semibold text-ink hidden wide:flex items-center">×{totalQty}</div>
                    <div className="flex flex-col justify-end wide:justify-center items-end wide:items-start self-end wide:self-auto">
                      {marketTotal !== null ? (
                        <>
                          <span className="text-[0.9375rem] wide:text-sm text-ink font-semibold wide:font-medium">{formatCurrency(marketTotal)}</span>
                          {pnl !== null && (
                            <span className={`text-xs font-medium wide:font-normal ${pnl >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                              {pnl >= 0 ? '+' : ''}{formatCurrency(pnl)}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-sm text-slate-600">—</span>
                      )}
                    </div>
                    {/* Pull-out sell tab — single-lot only (multi-lot sells per expanded row) */}
                    {!multiLot && (
                      <button
                        onClick={(e) => { e.stopPropagation(); openSell(lots[0]) }}
                        title="Sell"
                        className="absolute top-1/2 -translate-y-1/2 -right-6 w-6 h-10 rounded-r-xl bg-emerald-200 hover:bg-emerald-500 hidden wide:flex items-center justify-center text-emerald-600 hover:text-white shadow-lg transition-all z-10 opacity-70 hover:opacity-100"
                      >
                        <DollarSign size={13} strokeWidth={2.5} />
                      </button>
                    )}
                    <div className="col-start-2 wide:col-start-auto self-start wide:self-auto flex items-center gap-1 wide:gap-2 justify-end -mr-2.5 wide:mr-0" onClick={(e) => e.stopPropagation()}>
                      {!multiLot && (
                        <button onClick={() => openSell(lots[0])} title="Sell" className="wide:hidden p-2.5 wide:p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-100/40">
                          <DollarSign size={14} />
                        </button>
                      )}
                      {!multiLot && (
                        <button
                          onClick={() => setEditCard(lots[0])}
                          className="p-2.5 wide:p-1.5 rounded-lg text-slate-500 hover:text-ink hover:bg-slate-700 transition-colors"
                        >
                          <Edit2 size={14} />
                        </button>
                      )}
                      {multiLot && (
                        <button
                          onClick={() => setExpandedKey(isExpanded ? null : key)}
                          title="Expand to edit or delete individual lots"
                          className="p-2.5 wide:p-1.5 rounded-lg text-slate-500 hover:text-ink hover:bg-slate-700 transition-colors"
                        >
                          <ChevronDown size={14} className={cn('transition-transform', isExpanded && 'rotate-180')} />
                        </button>
                      )}
                      <button
                        onClick={() => handleDeleteGroup(lots)}
                        title={multiLot ? `Delete all ${lots.length} lots at once` : 'Delete'}
                        className="p-2.5 wide:p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-100/30 transition-colors"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  {/* Expanded lots */}
                  {isExpanded && multiLot && (
                    <div className="bg-slate-900/50 border-t border-slate-800/50 px-3 wide:px-5 pb-2">
                      {lots.map((lot, i) => (
                        <div
                          key={lot.id}
                          onClick={(e) => {
                            if ((e.target as HTMLElement).closest('button')) return
                            if (e.ctrlKey || e.metaKey) { openEbaySearch(lot); return }
                            if (e.shiftKey) { router.push(cardexHref(lot)); return }
                            router.push(`/portfolio/${lot.id}`)
                          }}
                          className="relative flex items-center gap-4 py-2.5 border-b border-slate-800/40 last:border-0 hover:bg-slate-800/20 cursor-pointer rounded transition-colors"
                        >
                          <div className="w-1 h-1 rounded-full bg-slate-700 ml-2 flex-shrink-0" />
                          <div className="flex-1 text-xs text-slate-400 flex flex-wrap items-center gap-3">
                            <span className="text-slate-200 font-medium">
                              Lot {i + 1}
                            </span>
                            <span className="text-slate-500">·</span>
                            <span>
                              <span className="text-slate-500">Date</span>{' '}
                              <span className="text-slate-300">{lot.purchaseDate || cardDate(lot) || '—'}</span>
                            </span>
                            <span className="text-slate-500">·</span>
                            <span>
                              <span className="text-slate-500">Qty</span>{' '}
                              <span className="text-slate-300">×{lot.quantity}</span>
                            </span>
                            <span className="text-slate-500">·</span>
                            <span>
                              <span className="text-slate-500">Paid</span>{' '}
                              <span className="text-slate-300">{formatCurrency(lot.purchasePrice)}/ea</span>
                            </span>
                            <span className="text-slate-500">·</span>
                            <span className="text-slate-400">{conditionLabel(lot)}</span>
                          </div>
                          {/* Pull-out sell tab */}
                          <button
                            onClick={(e) => { e.stopPropagation(); openSell(lot) }}
                            title="Sell"
                            className="absolute top-1/2 -translate-y-1/2 -right-6 w-6 h-8 rounded-r-xl bg-emerald-200 hover:bg-emerald-500 hidden wide:flex items-center justify-center text-emerald-600 hover:text-white shadow-lg transition-all z-10 opacity-70 hover:opacity-100"
                          >
                            <DollarSign size={12} strokeWidth={2.5} />
                          </button>
                          <div className="flex items-center gap-1.5 flex-shrink-0">
                            <button onClick={() => openSell(lot)} title="Sell" className="wide:hidden p-2.5 wide:p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-100/40">
                              <DollarSign size={13} />
                            </button>
                            <button
                              onClick={() => setEditCard(lot)}
                              className="p-2.5 wide:p-1.5 rounded-lg text-slate-600 hover:text-ink hover:bg-slate-700 transition-colors"
                            >
                              <Edit2 size={13} />
                            </button>
                            <button
                              onClick={() => handleDelete(lot)}
                              className="p-2.5 wide:p-1.5 rounded-lg text-slate-600 hover:text-red-600 hover:bg-red-100/30 transition-colors"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
            {grouped.length > renderLimit && <div ref={moreRef} className="h-12" aria-hidden />}
          </div>
        ) : (
          /* ── Individual-lot view (date filter active) ── */
          <div className="card-glass">
            <div className="hidden wide:grid grid-cols-[2fr_1fr_1fr_1fr_1fr_1fr_80px] gap-4 px-5 py-3 border-b border-slate-800 text-xs font-semibold text-slate-500 uppercase tracking-wide">
              <span>Card</span><span>Type</span><span>Set</span><span>Condition</span><span>Qty</span><span>Market</span><span></span>
            </div>

            {filtered.slice(0, renderLimit).map((card) => {
              const hasMarket = (card.currentPrice ?? 0) > 0
              const marketTotal = hasMarket ? card.currentPrice! * card.quantity : null
              const pnl = hasMarket ? marketTotal! - card.purchasePrice * card.quantity : null
              return (
                <div
                  key={card.id}
                  onClick={(e) => {
                    if (e.ctrlKey || e.metaKey) { openEbaySearch(card); return }
                    if (e.shiftKey) { router.push(cardexHref(card)); return }
                    router.push(`/portfolio/${card.id}`)
                  }}
                  title="Click to view card detail · Shift+Click to see it in the Cardex · ⌘/Ctrl+Click to search recently sold listings"
                  className="relative grid grid-cols-[1fr_auto] wide:grid-cols-[2fr_1fr_1fr_1fr_1fr_1fr_80px] items-center wide:items-stretch gap-x-3 gap-y-1 wide:gap-4 px-4 wide:px-5 py-2.5 wide:py-2 border-b border-slate-800/50 last:border-0 hover:bg-slate-800/20 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0 row-span-2 wide:row-span-1">
                    <div className="relative shrink-0">
                      {card.imageUrl ? (
                        <img loading="lazy" decoding="async" src={cardImage(card.imageUrl, 'thumb')} alt={card.name} className="w-[2.875rem] h-16 wide:w-[3.25rem] wide:h-[4.5rem] object-contain rounded-md" />
                      ) : (
                        <div className="w-[2.875rem] h-16 wide:w-[3.25rem] wide:h-[4.5rem] rounded-md bg-slate-800 flex items-center justify-center text-xs text-slate-600">#{card.number}</div>
                      )}
                      {card.quantity > 1 && <span className="wide:hidden absolute -top-1.5 -right-2 min-w-[1.125rem] text-center text-[0.5625rem] font-bold leading-none px-1 py-[0.1875rem] rounded-full bg-violet-700 text-white ring-2 ring-slate-900">×{card.quantity}</span>}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-ink text-[0.9375rem] wide:text-sm"><CardName name={card.name} /></span>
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
                        <PrintingTags card={card} finishClassName="wide:hidden" />
                      </div>
                      <div className="wide:hidden text-xs text-slate-500">
                        {card.set}{hasMarket && <> · {formatCurrency(card.currentPrice!)} ea</>}
                      </div>
                      <div className="hidden wide:block text-xs text-slate-500">#{card.number}{hasMarket && <> · {formatCurrency(card.currentPrice!)} ea</>}</div>
                      {hasMarket && <GradedPriceTag card={card} className="mt-1" />}
                      {card.group && <div className="text-[0.625rem] text-violet-600/70 mt-0.5">{card.group}</div>}
                      <LanguageNote language={card.language} />
                    </div>
                  </div>
                  <div className={cn('text-sm hidden wide:flex items-center', printingTypeTone(printingType(card)))}>{printingType(card)}</div>
                  <div className="text-sm text-slate-300 hidden wide:flex items-center">{card.set}</div>
                  <div className="text-sm text-slate-300 hidden wide:flex items-center">{conditionLabel(card)}</div>
                  <div className="text-sm text-slate-300 hidden wide:flex items-center">×{card.quantity}</div>
                  <div className="flex flex-col justify-end wide:justify-center items-end wide:items-start self-end wide:self-auto">
                    {marketTotal !== null ? (
                      <>
                        <span className="text-[0.9375rem] wide:text-sm text-ink font-semibold wide:font-medium">{formatCurrency(marketTotal)}</span>
                        {pnl !== null && (
                          <span className={`text-xs font-medium wide:font-normal ${pnl >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                            {pnl >= 0 ? '+' : ''}{formatCurrency(pnl)}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-sm text-slate-600">—</span>
                    )}
                  </div>
                  {/* Pull-out sell tab */}
                  <button
                    onClick={(e) => { e.stopPropagation(); openSell(card) }}
                    title="Sell"
                    className="absolute top-1/2 -translate-y-1/2 -right-6 w-6 h-10 rounded-r-xl bg-emerald-200 hover:bg-emerald-500 hidden wide:flex items-center justify-center text-emerald-600 hover:text-white shadow-lg transition-all z-10 opacity-70 hover:opacity-100"
                  >
                    <DollarSign size={13} strokeWidth={2.5} />
                  </button>
                  <div className="col-start-2 wide:col-start-auto self-start wide:self-auto flex items-center gap-1 wide:gap-2 justify-end -mr-2.5 wide:mr-0" onClick={(e) => e.stopPropagation()}>
                    <button onClick={() => openSell(card)} title="Sell" className="wide:hidden p-2.5 wide:p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-100/40">
                      <DollarSign size={14} />
                    </button>
                    <button onClick={() => setEditCard(card)} className="p-2.5 wide:p-1.5 rounded-lg text-slate-500 hover:text-ink hover:bg-slate-700 transition-colors">
                      <Edit2 size={14} />
                    </button>
                    <button onClick={() => handleDelete(card)} className="p-2.5 wide:p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-100/30 transition-colors">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              )
            })}
            {filtered.length > renderLimit && <div ref={moreRef} className="h-12" aria-hidden />}
          </div>
        )}

        {(showAdd || editCard) && (
          <AddCardDialog
            defaultGame={activeGame}
            editCard={editCard ?? undefined}
            onClose={() => { setShowAdd(false); setEditCard(null) }}
            onSaveError={(msg) => setSaveError(msg)}
          />
        )}

        {scanned && <ScanReviewDialog scanned={scanned} onClose={() => setScanned(null)} />}
        {showPhoneScan && <ScanFromPhoneDialog onClose={() => setShowPhoneScan(false)} />}

        {/* ── Sell Card Modal ── */}
        {sellCard && (() => {
          const lotQty = Math.max(1, sellCard.quantity || 1)
          const paid = sellCard.purchasePrice * sellQty       // for the cards being sold
          const market = (sellCard.currentPrice ?? 0) * sellQty
          const salePriceNum = toUSD(parseFloat(salePrice) || 0) // USD, like paid
          const feesNum = toUSD(parseFloat(sellFees) || 0)
          // Profit = what's kept after fees − what they cost; unknown with no price paid (lib/sold.ts)
          const pnl = salePriceNum > 0 && sellCard.purchasePrice > 0 ? salePriceNum - feesNum - paid : null
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <div className="absolute inset-0 bg-black/60 backdrop-blur-sm touch-none" onClick={() => setSellCard(null)} />
              <div className="relative w-full max-w-sm card-glass rounded-2xl p-5 md:p-6 shadow-2xl max-h-[92dvh] overflow-y-auto overflow-x-hidden overscroll-contain">

                {/* Header */}
                <div className="flex items-center justify-between mb-5">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-emerald-500/20 flex items-center justify-center">
                      <DollarSign size={14} className="text-emerald-600" />
                    </div>
                    <h2 className="text-lg font-bold text-ink">Sell Card</h2>
                  </div>
                  <button onClick={() => setSellCard(null)} className="p-1.5 rounded-lg text-slate-500 hover:text-ink hover:bg-slate-700 transition-colors">
                    <X size={18} />
                  </button>
                </div>

                {/* Card preview */}
                <div className="flex items-center gap-3 mb-5 p-3 bg-slate-800/60 rounded-xl border border-slate-700/40">
                  {sellCard.imageUrl ? (
                    <img loading="lazy" decoding="async" src={cardImage(sellCard.imageUrl, 'thumb')} alt={sellCard.name} className="w-12 h-[4.1875rem] object-contain rounded-lg flex-shrink-0" />
                  ) : (
                    <div className="w-12 h-[4.1875rem] bg-slate-700 rounded-lg flex items-center justify-center text-xs text-slate-500 flex-shrink-0">#{sellCard.number}</div>
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-ink text-sm truncate"><CardName name={sellCard.name} /></div>
                    <div className="text-xs text-slate-400 mt-0.5">{sellCard.set} · #{sellCard.number}</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {conditionLabel(sellCard)}
                    </div>
                  </div>
                </div>

                {/* How many — only for a lot of more than one */}
                {lotQty > 1 && (
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <div>
                      <div className="field-label !mb-0">How many</div>
                      <div className="text-[0.6875rem] text-slate-500">{sellQty < lotQty ? `${lotQty - sellQty} stay in your Inventory` : `all ${lotQty}`}</div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => changeSellQty(sellQty - 1)} disabled={sellQty <= 1} className="w-8 h-8 rounded-lg border border-slate-700 text-ink disabled:opacity-30" aria-label="One fewer">−</button>
                      <span className="w-12 text-center font-semibold text-ink tabular-nums">{sellQty} / {lotQty}</span>
                      <button type="button" onClick={() => changeSellQty(sellQty + 1)} disabled={sellQty >= lotQty} className="w-8 h-8 rounded-lg border border-slate-700 text-ink disabled:opacity-30" aria-label="One more">+</button>
                    </div>
                  </div>
                )}

                {/* Paid / Market value */}
                <div className="grid grid-cols-2 gap-2 mb-4">
                  <div className="bg-slate-800/40 rounded-xl p-3 border border-slate-700/30">
                    <div className="text-slate-500 text-[0.625rem] uppercase tracking-wide mb-1">You Paid</div>
                    <div className="text-ink font-semibold text-sm">{sellCard.purchasePrice > 0 ? formatCurrency(paid) : '—'}</div>
                  </div>
                  <div className="bg-slate-800/40 rounded-xl p-3 border border-slate-700/30">
                    <div className="text-slate-500 text-[0.625rem] uppercase tracking-wide mb-1">Market Value</div>
                    <div className="text-ink font-semibold text-sm">{market > 0 ? formatCurrency(market) : '—'}</div>
                    {market > 0 && <GradedPriceTag card={sellCard} className="mt-1" />}
                  </div>
                </div>

                {/* Sale Price */}
                <div className="mb-3">
                  <label className="field-label">Sale Price ({displayCurrency().code}){sellQty > 1 ? ` · total for ${sellQty}` : ''}</label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={salePrice}
                    onChange={(e) => { setSalePrice(e.target.value); setSalePriceTyped(true) }}
                    className="input-field"
                    placeholder="0.00"
                    autoFocus
                  />
                </div>

                {/* Fees + shipping (optional) */}
                <div className="mb-3">
                  <label className="field-label">Fees & shipping ({displayCurrency().code}) · optional</label>
                  <input type="number" min={0} step={0.01} value={sellFees} onChange={(e) => setSellFees(e.target.value)} className="input-field" placeholder="0.00" />
                  {salePriceNum > 0 && (
                    <div className={`mt-1.5 text-xs font-medium ${pnl === null ? 'text-slate-500' : pnl >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                      {pnl === null
                        ? `You keep ${formatCurrency(salePriceNum - feesNum)} · no price paid, so no profit figure`
                        : `You keep ${formatCurrency(salePriceNum - feesNum)} · ${pnl >= 0 ? '+' : ''}${formatCurrency(pnl)} profit`}
                    </div>
                  )}
                </div>

                {/* Sold on (optional) */}
                <div className="mb-3">
                  <label className="field-label">Sold on · optional</label>
                  <div className="flex flex-wrap gap-1.5">
                    {SOLD_VIA.map((o) => (
                      <button key={o.id} type="button" onClick={() => setSellVia(sellVia === o.id ? undefined : o.id)}
                        className={cn('px-2.5 py-1 rounded-full text-xs font-medium border transition-colors', sellVia === o.id ? 'bg-violet-600 border-violet-500 text-white' : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-ink')}>
                        {o.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Date Sold */}
                <div className="mb-3">
                  <label className="field-label">Date Sold</label>
                  <input
                    type="date"
                    value={saleDate}
                    onChange={(e) => setSaleDate(e.target.value)}
                    className="input-field cursor-pointer [&::-webkit-calendar-picker-indicator]:invert [&::-webkit-calendar-picker-indicator]:opacity-50"
                  />
                </div>

                {/* Note (optional) */}
                <div className="mb-5">
                  <label className="field-label">Note · optional</label>
                  <input type="text" value={sellNote} onChange={(e) => setSellNote(e.target.value)} maxLength={200} className="input-field" placeholder="e.g. Sold to Sam at the Saturday show" />
                </div>

                {/* Error */}
                {sellError && (
                  <div className="mb-4 flex items-start gap-2 bg-red-100/50 border border-red-300 rounded-xl px-3 py-2.5 text-xs text-red-700">
                    <AlertTriangle size={13} className="text-red-600 flex-shrink-0 mt-0.5" />
                    <span>{sellError}</span>
                  </div>
                )}

                {/* Buttons */}
                <div className="flex gap-3">
                  <button
                    onClick={() => { setSellCard(null); setHoldProgress(0); holdFiredRef.current = false }}
                    className="btn-secondary flex-1 justify-center"
                  >
                    Cancel
                  </button>
                  <button
                    onMouseDown={startHold}
                    onMouseUp={cancelHold}
                    onMouseLeave={cancelHold}
                    onTouchStart={startHold}
                    onTouchEnd={cancelHold}
                    disabled={!(parseFloat(salePrice) > 0) || isSelling}
                    className="relative flex-1 py-2.5 px-4 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold rounded-xl flex items-center justify-center gap-2 text-sm overflow-hidden select-none cursor-pointer"
                  >
                    <div
                      ref={holdFillRef}
                      className="absolute inset-0 origin-left bg-emerald-400/30 pointer-events-none"
                      style={{ transform: 'scaleX(0)' }}
                    />
                    <DollarSign size={14} className="relative z-10" />
                    <span className="relative z-10">{isSelling ? 'SAVING…' : 'HOLD TO SELL'}</span>
                  </button>
                </div>

              </div>
            </div>
          )
        })()}
        {/* SOLD celebration overlay */}
        {soldCelebration && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center pointer-events-none sold-overlay-fade">
            <div className="flex flex-col items-center gap-5">
              <div className="sold-icon relative">
                {/* glow ring */}
                <div className="absolute inset-0 rounded-full bg-emerald-400/30 scale-125 blur-xl" />
                <div className="relative w-28 h-28 rounded-full bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center shadow-2xl shadow-emerald-500/60">
                  <Check size={56} className="text-ink" strokeWidth={3} />
                </div>
              </div>
              <div className="sold-text flex flex-col items-center gap-1">
                <span className="text-5xl font-black text-ink tracking-widest drop-shadow-lg">SOLD!</span>
                <span className="text-slate-300 text-sm font-medium max-w-[13.75rem] text-center truncate">{soldCelebration}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </AuthGuard>
  )
}
