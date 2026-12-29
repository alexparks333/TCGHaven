'use client'

import { PrintingTags, LanguageNote } from '@/components/PrintingTags'
import { GradedPriceNote, PriceChartingCredit, gradedLabel } from '@/components/GradedPriceTag'
import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { ArrowLeft, BookOpen, TrendingUp, TrendingDown, Loader2, Pencil } from 'lucide-react'
import { AddCardDialog } from '@/components/inventory/AddCardDialog'
import { useStore } from '@/lib/store'
import { useShallow } from 'zustand/react/shallow'
import { AuthGuard } from '@/components/auth/AuthGuard'
import { formatCurrency, formatPercent, formatDate, localDateString, openEbaySearch, cardexHref } from '@/lib/utils'
import { conditionLabel, GAME_LABELS, GAME_COLORS } from '@/lib/types'
import { gainBasis, gradingFeeOf, invested } from '@/lib/entryBaseline'
import dynamic from 'next/dynamic'
import { authFetch } from '@/lib/firebase/authFetch'
import { usePremiumAccess } from '@/components/premium/PremiumProvider'
import { PremiumLock } from '@/components/premium/PremiumLock'
import { cardImage } from '@/lib/cardImage'
import { CardName } from '@/components/CardName'

// recharts loads with the chart, not the page (2026-11-30 perf pass); the placeholder keeps its 260px
const PriceHistoryChart = dynamic(() => import('@/components/portfolio/PriceHistoryChart').then((m) => m.PriceHistoryChart), {
  ssr: false,
  loading: () => <div className="h-[260px]" aria-hidden />,
})

type Range = '30d' | '90d' | '1y' | 'all'

export default function CardDetailPage() {
  const { cardId } = useParams<{ cardId: string }>()
  const router = useRouter()
  const { cards, priceBaselines, gradedSources } = useStore(useShallow((s) => ({ cards: s.cards, priceBaselines: s.priceBaselines, gradedSources: s.gradedSources })))
  const [range, setRange] = useState<Range>('all')

  const card = cards.find((c) => c.id === cardId)
  // Edit this entry — the same window as Inventory's Edit (AddCardDialog saves it; the page follows the store)
  const [editing, setEditing] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  // Deleted from the Edit window: back to Portfolio, not a "Card not found" page
  const hadCard = useRef(false)
  useEffect(() => {
    if (card) hadCard.current = true
    else if (hadCard.current) router.replace('/portfolio')
  }, [card, router])
  // A slab valued at PriceCharting's graded price: the server answers with its grade's graded
  // history (lib/api/priceHistory.ts), so the chart is that grade's price, credited to PriceCharting.
  const gradedSource = useStore((s) => (card && s.gradedOn ? s.gradedSources[card.id] : undefined))
  const gradedPriced = Boolean(gradedSource)

  // This card's daily prices from the shared, catalog-level history (app/api/price-history) —
  // the same history every owner of this card sees. Unmatched cards have none.
  const [history, setHistory] = useState<{ date: string; price: number }[]>([])
  // Whether the history answer is in (even an empty one) — the chart's "Entered" card waits for the real line
  const [historyIn, setHistoryIn] = useState(false)
  // Haven Premium: price history is a Premium feature (the server refuses it too)
  const historyLocked = !usePremiumAccess().unlocked
  useEffect(() => {
    setHistoryIn(false)
    if (!card?.apiId || historyLocked) { setHistory([]); setHistoryIn(true); return }
    let stale = false
    authFetch('/api/price-history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'series', days: 1500, items: [{ key: card.id, game: card.game, apiId: card.apiId, isFoil: card.isFoil, edition: card.edition, finish: card.finish, language: card.language, gradingCompany: card.gradingCompany, grade: card.grade, gradeTier: card.gradeTier ?? undefined, condition: card.condition }] }),
    })
      .then((r) => (r.ok ? r.json() : {}))
      .then((data: Record<string, { date: string; price: number }[]>) => { if (!stale) { setHistory(data[card.id] ?? []); setHistoryIn(true) } })
      .catch(() => { if (!stale) setHistoryIn(true) })
    return () => { stale = true }
  }, [card?.id, card?.apiId, card?.game, card?.isFoil, card?.edition, card?.finish, card?.language, card?.gradingCompany, card?.grade, card?.gradeTier, card?.condition, gradedPriced, historyLocked])

  const chartData = useMemo(() => {
    if (!card) return []
    const now = new Date()
    const cutoff = new Date(
      range === '30d' ? now.getTime() - 30 * 86400000
        : range === '90d' ? now.getTime() - 90 * 86400000
        : range === '1y' ? now.getTime() - 365 * 86400000
        : 0
    )
    const points = history.filter((p) => new Date(p.date) >= cutoff)
    // End the line on today's live price (prices update during the day; history is per day).
    if (points.length > 0 && card.currentPrice != null && points[points.length - 1].date.slice(0, 10) !== new Date().toISOString().slice(0, 10)) {
      points.push({ date: new Date().toISOString(), price: card.currentPrice })
    }
    if (points.length === 0) {
      return [
        { date: card.purchaseDate, price: card.purchasePrice },
        { date: localDateString(), price: card.currentPrice ?? card.purchasePrice },
      ]
    }
    return points
  }, [history, range, card])

  if (!card) {
    return (
      <AuthGuard>
        <div className="text-center py-20">
          <div className="text-slate-400">Card not found.</div>
          <button onClick={() => router.back()} className="btn-secondary mt-4">
            <ArrowLeft size={14} /> Back
          </button>
        </div>
      </AuthGuard>
    )
  }

  const currentVal = (card.currentPrice ?? card.purchasePrice) * card.quantity
  // The one money rule (lib/entryBaseline.ts): invested = paid + grading fees; the gain is measured from
  // what was paid (nothing paid: the price the day it was added) plus grading fees
  const cost = invested(card)
  const fee = gradingFeeOf(card)
  const basis = (gainBasis(card, priceBaselines, gradedSources) ?? (card.currentPrice ?? card.purchasePrice)) * card.quantity
  const pnl = currentVal - basis
  const pnlPct = basis > 0 ? (pnl / basis) * 100 : 0
  // Opens this card's set in the Cardex and goes to the card there (CardexPage's ?card= effect).
  // Japanese Pokémon has its own Cardex tab.
  const cardexLink = cardexHref(card)

  return (
    <AuthGuard>
      <div>
        <button onClick={() => router.back()} className="flex items-center gap-1.5 text-slate-400 hover:text-ink text-sm mb-6 transition-colors">
          <ArrowLeft size={14} /> Back to Portfolio
        </button>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
          <div
            className="card-glass relative p-6 flex gap-5 cursor-pointer"
            onClick={(e) => { if (e.ctrlKey || e.metaKey) openEbaySearch(card) }}
            title="⌘/Ctrl+Click to search eBay sold listings"
          >
            {/* Edit this entry (condition, price paid, date, quantity, group…) — Inventory's Edit window */}
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); setSaveError(null); setEditing(true) }}
              aria-label="Edit this card's entry"
              title="Edit entry"
              className="absolute top-3 right-3 w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:text-ink hover:bg-slate-800 transition-colors"
            >
              <Pencil size={15} />
            </button>
            {card.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={cardImage(card.imageUrl, 'grid')} alt={card.name} width={112} height={160} className="w-28 h-40 object-contain rounded-xl" />
            ) : (
              <div className="w-28 h-40 bg-slate-800 rounded-xl flex items-center justify-center text-2xl text-slate-600">🃏</div>
            )}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold px-2 py-0.5 rounded-full w-fit" style={{ backgroundColor: GAME_COLORS[card.game] + '22', color: GAME_COLORS[card.game] }}>
                {GAME_LABELS[card.game]}
              </span>
              <h1 className="text-xl font-bold text-ink"><CardName name={card.name} /></h1>
              {card.nexus && (
                <span className="text-[0.625rem] font-bold uppercase px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-600 border border-blue-500/30 w-fit">
                  Nexus
                </span>
              )}
              <PrintingTags card={card} className="w-fit" />
              <div className="text-sm text-slate-400">{card.set}</div>
              <LanguageNote language={card.language} className="!mt-0 !text-xs" />
              <div className="text-xs text-slate-500">#{card.number}</div>
              <div className="text-xs text-slate-500">{conditionLabel(card)}</div>
              <div className="text-xs text-slate-500">Qty: {card.quantity}</div>
              <div className="text-xs text-slate-500">Entered: {formatDate(card.purchaseDate)}</div>
              <Link
                href={cardexLink}
                onClick={(e) => e.stopPropagation()}
                className="btn-secondary w-fit max-w-full mt-1 whitespace-nowrap px-3 sm:px-4"
              >
                <BookOpen size={14} /> View in Cardex
              </Link>
            </div>
          </div>

          <div className="lg:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="stat-card">
              <span className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Current Value</span>
              <span className="text-2xl font-bold text-ink">{formatCurrency(currentVal)}</span>
              <span className="text-xs text-slate-500">{formatCurrency(card.currentPrice ?? card.purchasePrice)} each</span>
              <GradedPriceNote card={card} />
            </div>
            <div className="stat-card">
              <span className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Invested</span>
              <span className="text-2xl font-bold text-ink">{formatCurrency(cost)}</span>
              <span className="text-xs text-slate-500">
                {fee > 0 ? `${formatCurrency(card.purchasePrice * card.quantity)} paid + ${formatCurrency(fee)} grading` : `${formatCurrency(card.purchasePrice)} each`}
              </span>
              {!(card.purchasePrice > 0) && <span className="text-[0.625rem] text-slate-500">nothing paid: gains count from its price the day you added it</span>}
            </div>
            <div className="stat-card">
              <span className="text-xs text-slate-500 uppercase tracking-wide font-semibold">P&amp;L</span>
              <span className={`text-2xl font-bold ${pnl >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                {pnl >= 0 ? '+' : ''}{formatCurrency(pnl)}
              </span>
              {pnl >= 0 ? <TrendingUp size={14} className="text-emerald-500" /> : <TrendingDown size={14} className="text-red-500" />}
            </div>
            <div className="stat-card">
              <span className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Return</span>
              <span className={`text-2xl font-bold ${pnlPct >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                {formatPercent(pnlPct)}
              </span>
            </div>
          </div>
        </div>

        <div className="card-glass p-6">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-sm font-semibold text-ink">{gradedSource ? `${gradedLabel(gradedSource.key)} Price History` : 'Price History'}</h2>
              {gradedSource && (
                <PriceChartingCredit label={gradedLabel(gradedSource.key)} url={gradedSource.url} className="mt-0.5" />
              )}
            </div>
            <div className="flex gap-1.5">
              {(['30d', '90d', '1y', 'all'] as Range[]).map((r) => (
                <button
                  key={r}
                  onClick={() => setRange(r)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${range === r ? 'bg-violet-600 text-white' : 'bg-slate-900 text-slate-400 hover:text-white hover:bg-slate-800'}`}
                >
                  {r === 'all' ? 'All' : r.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          {historyLocked
            ? <PremiumLock reason="graded" title="Price history" sub="See how this card’s price has moved, by day, with Haven Premium." />
            // Nothing is drawn until the history answer is in — then the real line is drawn once (2026-11-27:
            // a straight placeholder line from your entry to today was drawn first, then reshaped). The
            // two-point line is only for a card with no recorded history at all.
            : !historyIn
            ? <div className="h-[260px] flex items-center justify-center gap-2 text-sm text-slate-500"><Loader2 size={15} className="animate-spin" />Loading price history…</div>
            : <PriceHistoryChart data={chartData} color={GAME_COLORS[card.game]}
                // the day you got it — your purchase date, else when you added it to TCG Haven
                gotIt={(card.purchaseDate || card.createdAt) ? { date: card.purchaseDate || card.createdAt!, title: `Entered — ${formatDate(card.purchaseDate || card.createdAt!)}` } : undefined} />}
          <div className="text-center text-xs text-slate-600 mt-3">
            {!historyIn ? '\u00a0' : chartData.length <= 2
              ? (gradedSource ? 'Graded price history started 19 Nov 2026 and builds up each day.' : 'Price history builds up automatically as prices update each day.')
              : `${chartData.length} data points`}
          </div>
        </div>
        {saveError && <p className="text-xs text-red-600 mt-3">{saveError}</p>}
        {editing && (
          <AddCardDialog
            defaultGame={card.game}
            editCard={card}
            onClose={() => setEditing(false)}
            onSaveError={(msg) => setSaveError(msg)}
          />
        )}
      </div>
    </AuthGuard>
  )
}
