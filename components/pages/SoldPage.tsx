'use client'

import { useState, useMemo } from 'react'
import { RotateCcw, Banknote, Pencil, Search, X, TrendingUp, TrendingDown } from 'lucide-react'
import { useStore } from '@/lib/store'
import { useShallow } from 'zustand/react/shallow'
import { formatCurrency, openEbaySearch, cn } from '@/lib/utils'
import { conditionLabel, GAME_COLORS, GAME_LABELS, ALL_GAMES, type Game, type SoldCard, type SoldVia } from '@/lib/types'
import { AuthGuard } from '@/components/auth/AuthGuard'
import { useAuth } from '@/components/auth/AuthProvider'
import { saveSoldCard, deleteSoldCard, saveCard } from '@/lib/firebase/db'
import { cardImage } from '@/lib/cardImage'
import { CardName } from '@/components/CardName'
import { PrintingTags } from '@/components/PrintingTags'
import { GamePicker } from '@/components/GamePicker'
import { LogoLoader } from '@/components/LogoLoader'
import { useSoldCards } from '@/lib/soldCards'
import { displayCurrency, toDisplay, toUSD } from '@/lib/currency'
import { SOLD_VIA, soldViaLabel, saleMoney, soldTotals, startOf, localDay, monthlyKept, type TimeFilter } from '@/lib/sold'
import { SalesChart } from '@/components/sold/SalesChart'

// The Sold page (reworked 2026-12-16 — the Owner: "this sold page has not been worked on in a long time").
// Every number on it follows the filters above it (time + game, "All games" by default — the page no
// longer shares Inventory's selected game, which left the list empty under totals for every game).
// The money rules live in lib/sold.ts: profit only counts sales with a price paid.

type GameFilter = Game | 'all'
type SortKey = 'newest' | 'oldest' | 'soldFor' | 'profit' | 'loss'

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'newest', label: 'Newest' },
  { key: 'oldest', label: 'Oldest' },
  { key: 'soldFor', label: 'Highest sale' },
  { key: 'profit', label: 'Most profit' },
  { key: 'loss', label: 'Least profit' },
]

const TIME_FILTERS: { key: TimeFilter; label: string; short: string }[] = [
  { key: 'today', label: 'Today', short: 'Today' },
  { key: 'week', label: 'This Week', short: 'Week' },
  { key: 'month', label: 'This Month', short: 'Month' },
  { key: 'year', label: 'This Year', short: 'Year' },
  { key: 'all', label: 'All Time', short: 'All' },
]

const signed = (n: number) => `${n >= 0 ? '+' : ''}${formatCurrency(n)}`
const tone = (n: number | null) => (n === null ? 'text-slate-500' : n >= 0 ? 'text-emerald-600' : 'text-red-600')
const dayLabel = (ymd: string) => localDay(ymd).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

export default function SoldPage() {
  const { soldCards, removeSoldCard, updateSoldCard, addCard, trackedGames } = useStore(useShallow((s) => ({
    soldCards: s.soldCards, removeSoldCard: s.removeSoldCard, updateSoldCard: s.updateSoldCard, addCard: s.addCard, trackedGames: s.trackedGames,
  })))
  const { user } = useAuth()
  const soldLoaded = useSoldCards(user?.uid) // read on first visit, not on every app open
  const [timeFilter, setTimeFilter] = useState<TimeFilter>('all')
  const [gameFilter, setGameFilter] = useState<GameFilter>('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('newest')
  const [editing, setEditing] = useState<SoldCard | null>(null)
  const [restoring, setRestoring] = useState<SoldCard | null>(null)
  const [busy, setBusy] = useState(false)

  // Sales in the time window (every game) — the game bubbles' counts
  const inWindow = useMemo(() => {
    const cutoff = startOf(timeFilter)
    return cutoff ? soldCards.filter((c) => localDay(c.soldDate) >= cutoff) : soldCards
  }, [soldCards, timeFilter])
  // …and in the chosen game: the tiles, chart, highlights and list
  const inView = useMemo(() => (gameFilter === 'all' ? inWindow : inWindow.filter((c) => c.game === gameFilter)), [inWindow, gameFilter])
  const totals = useMemo(() => soldTotals(inView), [inView])

  const gameCounts = useMemo(() => {
    const counts = {} as Record<Game, number>
    for (const c of inWindow) counts[c.game] = (counts[c.game] ?? 0) + (c.quantity || 1)
    return counts
  }, [inWindow])
  const soldGames = useMemo(() => new Set(soldCards.map((c) => c.game)), [soldCards])

  // The chart: by month for a year or all time (shorter windows have too few months to chart)
  const months = useMemo(() => (timeFilter === 'all' || timeFilter === 'year' ? monthlyKept(inView, 12) : []), [inView, timeFilter])

  // Best and worst flips — sales with a known cost only
  const flips = useMemo(() => {
    const known = inView.map((c) => ({ c, p: saleMoney(c).profit })).filter((x): x is { c: SoldCard; p: number } => x.p !== null)
    const best = [...known].filter((x) => x.p > 0).sort((a, b) => b.p - a.p).slice(0, 3)
    const worst = [...known].filter((x) => x.p < 0).sort((a, b) => a.p - b.p).slice(0, 3)
    return { best, worst }
  }, [inView])

  // By game — only when looking at every game and more than one has sales
  const byGame = useMemo(() => {
    if (gameFilter !== 'all') return []
    const map = new Map<Game, SoldCard[]>()
    for (const c of inView) map.set(c.game, [...(map.get(c.game) ?? []), c])
    if (map.size < 2) return []
    return Array.from(map.entries(), ([game, list]) => ({ game, ...soldTotals(list) })).sort((a, b) => b.kept - a.kept)
  }, [inView, gameFilter])

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    const rows = q ? inView.filter((c) => `${c.name} ${c.set} ${c.number} ${c.soldNote ?? ''}`.toLowerCase().includes(q)) : [...inView]
    const profit = (c: SoldCard) => saleMoney(c).profit
    const by: Record<SortKey, (a: SoldCard, b: SoldCard) => number> = {
      newest: (a, b) => b.soldDate.localeCompare(a.soldDate) || b.soldAt.localeCompare(a.soldAt),
      oldest: (a, b) => a.soldDate.localeCompare(b.soldDate) || a.soldAt.localeCompare(b.soldAt),
      soldFor: (a, b) => b.soldPrice - a.soldPrice,
      // unknown profit sorts last either way
      profit: (a, b) => (profit(b) ?? -Infinity) - (profit(a) ?? -Infinity),
      loss: (a, b) => (profit(a) ?? Infinity) - (profit(b) ?? Infinity),
    }
    return rows.sort(by[sort])
  }, [inView, query, sort])

  async function restore(card: SoldCard) {
    if (!user) return
    setBusy(true)
    try {
      const { soldDate: _sd, soldPrice: _sp, soldAt: _sa, soldVia: _sv, fees: _f, soldNote: _sn, id, ...cardData } = card
      addCard({ id, ...cardData })
      removeSoldCard(id)
      await saveCard(user.uid, id, cardData)
      await deleteSoldCard(user.uid, id)
      setRestoring(null)
    } catch (err) {
      console.error('Failed to restore card:', err)
    } finally {
      setBusy(false)
    }
  }

  async function saveEdit(card: SoldCard, updates: Pick<SoldCard, 'soldPrice' | 'soldDate'> & { soldVia?: SoldVia; fees?: number; soldNote?: string }) {
    if (!user) return
    setBusy(true)
    try {
      // The whole sale is rewritten, so a cleared fee / place / note goes away
      const { id, soldVia: _sv, fees: _f, soldNote: _sn, ...rest } = card
      const next: SoldCard = { id, ...rest, ...updates }
      const { id: _id, ...doc } = next
      await saveSoldCard(user.uid, id, doc)
      updateSoldCard(id, { ...updates, soldVia: updates.soldVia, fees: updates.fees, soldNote: updates.soldNote })
      setEditing(null)
    } catch (err) {
      console.error('Failed to save the sale:', err)
    } finally {
      setBusy(false)
    }
  }

  const gameName = gameFilter === 'all' ? '' : GAME_LABELS[gameFilter]

  return (
    <AuthGuard>
      {!soldLoaded ? <LogoLoader label="Loading your sold cards…" /> : <div>
        <div className="mb-5">
          <h1 className="text-2xl font-bold text-ink">Sold</h1>
          <p className="text-slate-400 text-sm mt-0.5">
            {totals.cards} card{totals.cards === 1 ? '' : 's'} sold{gameName ? ` · ${gameName}` : ''} · {formatCurrency(totals.soldFor)}
          </p>
        </div>

        {/* Filters: time, then game — everything below follows both */}
        <div className="flex gap-1.5 wide:gap-2 mb-3">
          {TIME_FILTERS.map(({ key, label, short }) => (
            <button key={key} onClick={() => setTimeFilter(key)}
              className={cn('flex-1 wide:flex-none px-2 wide:px-3 py-1.5 rounded-full text-xs font-medium transition-all whitespace-nowrap',
                timeFilter === key ? 'bg-violet-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-ink hover:bg-slate-700')}>
              <span className="wide:hidden">{short}</span>
              <span className="hidden wide:inline">{label}</span>
            </button>
          ))}
        </div>
        <GamePicker<GameFilter>
          options={[
            { id: 'all' as GameFilter, label: 'All games', color: '#8a5d36', count: inWindow.reduce((n, c) => n + (c.quantity || 1), 0) },
            ...ALL_GAMES.filter((g) => trackedGames.includes(g) || soldGames.has(g)).map((game) => ({
              id: game as GameFilter, label: GAME_LABELS[game], shortLabel: game === 'mtg' ? 'Magic' : undefined, color: GAME_COLORS[game], count: gameCounts[game] ?? 0,
            })),
          ]}
          active={gameFilter}
          onSelect={setGameFilter}
        />

        {/* Tiles */}
        <div className="grid grid-cols-2 wide:grid-cols-4 gap-2 wide:gap-3 mt-4 mb-5">
          <Tile label="Sold for" value={formatCurrency(totals.soldFor)} />
          <Tile label="You kept" value={formatCurrency(totals.kept)} note={totals.fees > 0 ? `${formatCurrency(totals.fees)} in fees` : 'after fees'} />
          <Tile label="Profit" value={totals.cards - totals.unknownCostCards > 0 ? signed(totals.profit) : '—'} valueClass={totals.cards - totals.unknownCostCards > 0 ? tone(totals.profit) : 'text-slate-500'}
            note={totals.unknownCostCards > 0 ? `${totals.unknownCostCards} card${totals.unknownCostCards === 1 ? '' : 's'} with no price paid not counted` : 'on what you paid'} />
          <Tile label="Cards sold" value={String(totals.cards)} note={totals.cards > 0 ? `${formatCurrency(totals.kept / totals.cards)} kept per card` : undefined} />
        </div>

        <SalesChart data={months} />

        {/* Highlights */}
        {(flips.best.length > 0 || flips.worst.length > 0 || byGame.length > 0) && (
          <div className="grid wide:grid-cols-2 gap-3 mb-5">
            {(flips.best.length > 0 || flips.worst.length > 0) && (
              <div className="card-glass p-4">
                {flips.best.length > 0 && <FlipList title="Best flips" icon={<TrendingUp size={14} className="text-emerald-600" />} rows={flips.best} />}
                {flips.worst.length > 0 && <div className={flips.best.length ? 'mt-4' : ''}><FlipList title="Biggest losses" icon={<TrendingDown size={14} className="text-red-600" />} rows={flips.worst} /></div>}
              </div>
            )}
            {byGame.length > 0 && (
              <div className="card-glass p-4">
                <h2 className="text-sm font-semibold text-ink mb-2">By game</h2>
                <ul className="flex flex-col gap-1.5">
                  {byGame.map((g) => (
                    <li key={g.game} className="flex items-center gap-2 text-sm">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: GAME_COLORS[g.game] }} />
                      <button onClick={() => setGameFilter(g.game)} className="text-ink hover:underline truncate text-left flex-1">{GAME_LABELS[g.game]}</button>
                      <span className="text-slate-500 text-xs tabular-nums">{g.cards} card{g.cards === 1 ? '' : 's'}</span>
                      <span className="text-ink font-medium tabular-nums w-20 text-right">{formatCurrency(g.kept)}</span>
                      <span className={cn('text-xs font-medium tabular-nums w-20 text-right', g.cards - g.unknownCostCards > 0 ? tone(g.profit) : 'text-slate-400')}>
                        {g.cards - g.unknownCostCards > 0 ? signed(g.profit) : '—'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Search + sort */}
        {inView.length > 0 && (
          <div className="flex gap-2 mb-3">
            <div className="relative flex-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search sold cards" className="input-field !py-2 pl-8 pr-8 text-sm" />
              {query && <button onClick={() => setQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-500" aria-label="Clear search"><X size={14} /></button>}
            </div>
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="input-field !w-auto !py-2 text-sm" aria-label="Sort">
              {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>
        )}

        {/* The list */}
        {list.length === 0 ? (
          <div className="card-glass flex flex-col items-center justify-center py-16 text-center px-6">
            <Banknote size={36} className="text-slate-600 mb-3" />
            <div className="text-slate-400 font-medium">
              {soldCards.length === 0 ? 'No sold cards yet' : query ? `Nothing matches “${query.trim()}”` : `No ${gameName ? `${gameName} ` : ''}cards sold ${TIME_FILTERS.find((t) => t.key === timeFilter)!.label.toLowerCase().replace('all time', 'yet')}`}
            </div>
            <div className="text-slate-600 text-sm mt-1">
              {soldCards.length === 0 ? 'Cards you sell from Inventory will appear here.' : (
                <button onClick={() => { setGameFilter('all'); setTimeFilter('all'); setQuery('') }} className="text-violet-600 hover:underline">Show every sale</button>
              )}
            </div>
          </div>
        ) : (
          <div className="card-glass">
            <div className="hidden wide:grid grid-cols-[2.2fr_1fr_1fr_1fr_1fr_88px] gap-4 px-5 py-3 border-b border-slate-800 text-xs font-semibold text-slate-500 uppercase tracking-wide">
              <span>Card</span><span>Sold</span><span>Paid</span><span>Sold for</span><span>Profit</span><span></span>
            </div>
            {list.map((card) => <SoldRow key={card.id} card={card} onEdit={() => setEditing(card)} onRestore={() => setRestoring(card)} />)}
          </div>
        )}

        {editing && <EditSaleDialog card={editing} busy={busy} onClose={() => setEditing(null)} onSave={(u) => saveEdit(editing, u)} />}
        {restoring && (
          <Modal onClose={() => setRestoring(null)}>
            <h2 className="text-lg font-bold text-ink mb-1">Put back in Inventory?</h2>
            <p className="text-sm text-slate-400 mb-5">
              {restoring.quantity > 1 ? `${restoring.quantity}× ` : ''}<CardName name={restoring.name} /> goes back to your Inventory and this sale ({formatCurrency(restoring.soldPrice)} on {dayLabel(restoring.soldDate)}) is removed.
            </p>
            <div className="flex gap-3">
              <button onClick={() => setRestoring(null)} className="btn-secondary flex-1 justify-center">Cancel</button>
              <button onClick={() => restore(restoring)} disabled={busy} className="btn-primary flex-1 justify-center disabled:opacity-50">{busy ? 'Restoring…' : 'Restore'}</button>
            </div>
          </Modal>
        )}
      </div>}
    </AuthGuard>
  )
}

function Tile({ label, value, note, valueClass = 'text-ink' }: { label: string; value: string; note?: string; valueClass?: string }) {
  return (
    <div className="card-glass px-3 py-3 wide:px-4 wide:py-4 min-w-0">
      <div className="text-[0.625rem] text-slate-500 uppercase tracking-wide mb-1 truncate">{label}</div>
      <div className={cn('text-base wide:text-xl font-bold truncate tabular-nums', valueClass)}>{value}</div>
      {note && <div className="text-[0.6875rem] text-slate-500 mt-0.5 leading-snug">{note}</div>}
    </div>
  )
}

function FlipList({ title, icon, rows }: { title: string; icon: React.ReactNode; rows: { c: SoldCard; p: number }[] }) {
  return (
    <div>
      <h2 className="flex items-center gap-1.5 text-sm font-semibold text-ink mb-2">{icon}{title}</h2>
      <ul className="flex flex-col gap-2">
        {rows.map(({ c, p }) => (
          <li key={c.id} className="flex items-center gap-2.5 min-w-0">
            {c.imageUrl ? <img src={cardImage(c.imageUrl, 'thumb')} alt="" className="w-7 h-10 object-contain rounded shrink-0" /> : <div className="w-7 h-10 rounded bg-slate-800 shrink-0" />}
            <div className="min-w-0 flex-1">
              <div className="text-sm text-ink truncate"><CardName name={c.name} /></div>
              <div className="text-[0.6875rem] text-slate-500 truncate">paid {formatCurrency(saleMoney(c).cost ?? 0)} · sold {formatCurrency(c.soldPrice)}</div>
            </div>
            <span className={cn('text-sm font-semibold tabular-nums', tone(p))}>{signed(p)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function SoldRow({ card, onEdit, onRestore }: { card: SoldCard; onEdit: () => void; onRestore: () => void }) {
  const m = saleMoney(card)
  const via = soldViaLabel(card.soldVia)
  return (
    <div
      className="relative grid grid-cols-[1fr_auto] wide:grid-cols-[2.2fr_1fr_1fr_1fr_1fr_88px] items-center gap-x-3 gap-y-1 wide:gap-4 px-4 wide:px-5 py-3.5 wide:py-4 border-b border-slate-800/50 last:border-0 hover:bg-slate-800/20 transition-colors"
      onClick={(e) => { if (e.ctrlKey || e.metaKey) openEbaySearch(card) }}
      title="⌘/Ctrl+Click to search eBay sold listings"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="relative shrink-0">
          {card.imageUrl ? (
            <img src={cardImage(card.imageUrl, 'thumb')} alt={card.name} className="w-11 h-[3.75rem] wide:w-10 wide:h-14 object-contain rounded-md" />
          ) : (
            <div className="w-11 h-[3.75rem] wide:w-10 wide:h-14 rounded-md bg-slate-800 flex items-center justify-center text-xs text-slate-600">#{card.number}</div>
          )}
          {card.quantity > 1 && <span className="absolute -top-1.5 -right-2 min-w-[1.125rem] text-center text-[0.5625rem] font-bold leading-none px-1 py-[0.1875rem] rounded-full bg-violet-700 text-white ring-2 ring-slate-900">×{card.quantity}</span>}
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-semibold text-ink text-[0.9375rem] wide:text-sm truncate"><CardName name={card.name} /></span>
            <PrintingTags card={card} className="shrink-0" />
          </div>
          <div className="text-xs text-slate-500 truncate">
            {card.set}{card.number ? ` · #${card.number}` : ''} · {conditionLabel(card)}
          </div>
          <div className="wide:hidden text-[0.6875rem] text-slate-500 mt-0.5 truncate">
            {dayLabel(card.soldDate)}{via ? ` · ${via}` : ''}{m.cost !== null ? ` · paid ${formatCurrency(m.cost)}` : ''}
          </div>
          {card.soldNote && <div className="text-[0.6875rem] text-slate-500 italic mt-0.5 truncate">“{card.soldNote}”</div>}
        </div>
      </div>

      <div className="hidden wide:flex flex-col text-sm text-slate-300">
        <span>{dayLabel(card.soldDate)}</span>
        {via && <span className="text-[0.6875rem] text-slate-500">{via}</span>}
      </div>
      <div className="hidden wide:flex items-center text-sm text-slate-300">{m.cost !== null ? formatCurrency(m.cost) : <span className="text-slate-500">—</span>}</div>

      {/* Sold for (fees under it); on a phone the profit sits under it too */}
      <div className="flex flex-col items-end wide:items-start self-end wide:self-auto">
        <span className="text-[0.9375rem] wide:text-sm text-ink font-semibold wide:font-medium tabular-nums">{formatCurrency(m.soldFor)}</span>
        {m.fees > 0 && <span className="text-[0.6875rem] text-slate-500 tabular-nums">−{formatCurrency(m.fees)} fees</span>}
        <span className={cn('wide:hidden text-xs font-medium tabular-nums', tone(m.profit))}>{m.profit === null ? 'no price paid' : signed(m.profit)}</span>
      </div>
      <div className={cn('hidden wide:flex items-center text-sm font-semibold tabular-nums', tone(m.profit))}>
        {m.profit === null ? <span className="text-xs font-normal text-slate-500">no price paid</span> : signed(m.profit)}
      </div>

      <div className="col-start-2 row-start-1 wide:col-start-auto wide:row-start-auto self-start wide:self-auto flex items-center justify-end gap-0.5 -mr-1.5 wide:mr-0">
        <button onClick={(e) => { e.stopPropagation(); onEdit() }} title="Edit sale" aria-label="Edit sale" className="p-1.5 rounded-lg text-slate-500 hover:text-violet-600 hover:bg-violet-100/30 transition-colors">
          <Pencil size={14} />
        </button>
        <button onClick={(e) => { e.stopPropagation(); onRestore() }} title="Put back in Inventory" aria-label="Put back in Inventory" className="p-1.5 rounded-lg text-slate-500 hover:text-violet-600 hover:bg-violet-100/30 transition-colors">
          <RotateCcw size={14} />
        </button>
      </div>
    </div>
  )
}

function Modal({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm touch-none" onClick={onClose} />
      <div className="relative w-full max-w-sm card-glass rounded-2xl p-5 md:p-6 shadow-2xl max-h-[92dvh] overflow-y-auto overscroll-contain">{children}</div>
    </div>
  )
}

/** Fix a sale: its price, fees, date, where it sold, its note (amounts typed in the collector's currency) */
function EditSaleDialog({ card, busy, onClose, onSave }: {
  card: SoldCard; busy: boolean; onClose: () => void
  onSave: (u: Pick<SoldCard, 'soldPrice' | 'soldDate'> & { soldVia?: SoldVia; fees?: number; soldNote?: string }) => void
}) {
  const round = (n: number) => String(Math.round(toDisplay(n) * 100) / 100)
  const [price, setPrice] = useState(round(card.soldPrice))
  const [fees, setFees] = useState(card.fees ? round(card.fees) : '')
  const [date, setDate] = useState(card.soldDate)
  const [via, setVia] = useState<SoldVia | undefined>(card.soldVia)
  const [note, setNote] = useState(card.soldNote ?? '')
  const ok = parseFloat(price) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date)
  const cur = displayCurrency().code
  return (
    <Modal onClose={onClose}>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-bold text-ink">Edit sale</h2>
        <button onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:text-ink" aria-label="Close"><X size={18} /></button>
      </div>
      <div className="text-sm text-ink font-medium mb-4 truncate">{card.quantity > 1 ? `${card.quantity}× ` : ''}<CardName name={card.name} /></div>
      <div className="grid grid-cols-2 gap-3 mb-3">
        <div>
          <label className="field-label">Sold for ({cur}){card.quantity > 1 ? ' · total' : ''}</label>
          <input type="number" min={0} step={0.01} value={price} onChange={(e) => setPrice(e.target.value)} className="input-field" />
        </div>
        <div>
          <label className="field-label">Fees & shipping ({cur})</label>
          <input type="number" min={0} step={0.01} value={fees} onChange={(e) => setFees(e.target.value)} className="input-field" placeholder="0.00" />
        </div>
      </div>
      <div className="mb-3">
        <label className="field-label">Date sold</label>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input-field" />
      </div>
      <div className="mb-3">
        <label className="field-label">Sold on</label>
        <div className="flex flex-wrap gap-1.5">
          {SOLD_VIA.map((o) => (
            <button key={o.id} type="button" onClick={() => setVia(via === o.id ? undefined : o.id)}
              className={cn('px-2.5 py-1 rounded-full text-xs font-medium border transition-colors', via === o.id ? 'bg-violet-600 border-violet-500 text-white' : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-ink')}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
      <div className="mb-5">
        <label className="field-label">Note</label>
        <input type="text" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} className="input-field" />
      </div>
      <div className="flex gap-3">
        <button onClick={onClose} className="btn-secondary flex-1 justify-center">Cancel</button>
        <button
          disabled={!ok || busy}
          onClick={() => {
            const f = toUSD(parseFloat(fees) || 0)
            onSave({ soldPrice: toUSD(parseFloat(price) || 0), soldDate: date, soldVia: via, fees: f > 0 ? f : undefined, soldNote: note.trim() || undefined })
          }}
          className="btn-primary flex-1 justify-center disabled:opacity-50"
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </Modal>
  )
}
