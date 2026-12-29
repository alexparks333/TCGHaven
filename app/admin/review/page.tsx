'use client'

import { useEffect, useState } from 'react'
import { NeedsReviewCard } from '@/components/admin/NeedsReview'
import { PlacementsReview, type ReviewGame } from '@/components/admin/PlacementsReview'
import { GAME_COLORS, GAME_LABELS } from '@/lib/types'
import { cn } from '@/lib/utils'

// Every game with Needs Review (lib/api/review.ts REVIEW_GAMES), one at a time from the tabs — a
// board per game stacked down the page stopped working at 11 games (2026-12-28). Each tab shows how
// many reviews are still open (2026-12-29, the Owner: reviews, not cards) — the same ones the board
// lists above Completed; the first game with some opens first.
const GAMES: ReviewGame[] = ['riftbound', 'lorcana', 'pokemon', 'onepiece', 'yugioh', 'swu', 'gundam', 'fab', 'digimon', 'palworld', 'cyberpunk']
const REGISTRY_GAMES: ReviewGame[] = ['riftbound', 'lorcana']

type Waiting = { addedAt: string; reviewed?: boolean; denied?: boolean; ignored?: boolean }
type Side = { placements?: Waiting[]; completedReviews?: Array<{ at: string }> }
/** Open reviews: a sync's batch not filed under Completed (or with a card back in the queue) — as the board's isFiled() */
function openReviews(side: Side | null | undefined): number {
  const filed = new Set((side?.completedReviews ?? []).map((c) => c.at))
  const batches = new Map<string, Waiting[]>()
  for (const p of side?.placements ?? []) batches.set(p.addedAt, [...(batches.get(p.addedAt) ?? []), p])
  return Array.from(batches).filter(([at, list]) => !(filed.has(at) && list.every((p) => p.reviewed || p.denied || p.ignored))).length
}

async function loadCounts(): Promise<Partial<Record<ReviewGame, number>>> {
  const fresh = `fresh=${Date.now()}`
  const [registry, ...own] = await Promise.all([
    fetch(`/api/set-registry?${fresh}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ...GAMES.filter((g) => !REGISTRY_GAMES.includes(g)).map((g) =>
      fetch(`/api/set-registry/placements?game=${g}&${fresh}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)),
  ])
  const counts: Partial<Record<ReviewGame, number>> = {}
  for (const g of REGISTRY_GAMES) if (registry?.[g]) counts[g] = openReviews(registry[g])
  GAMES.filter((g) => !REGISTRY_GAMES.includes(g)).forEach((g, i) => { if (own[i]) counts[g] = openReviews(own[i]) })
  return counts
}

export default function Page() {
  const [game, setGame] = useState<ReviewGame | null>(null)
  const [counts, setCounts] = useState<Partial<Record<ReviewGame, number>>>({})

  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get('game') as ReviewGame | null
    if (asked && GAMES.includes(asked)) setGame(asked)
    loadCounts().then((c) => {
      setCounts(c)
      setGame((g) => g ?? GAMES.find((x) => (c[x] ?? 0) > 0) ?? GAMES[0])
    }).catch(() => setGame((g) => g ?? GAMES[0]))
    // Counts follow decisions made on the board when you come back to the tab
    const onFocus = () => { loadCounts().then(setCounts).catch(() => {}) }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [])

  const pick = (g: ReviewGame) => {
    setGame(g)
    const url = new URL(window.location.href)
    url.searchParams.set('game', g)
    window.history.replaceState(null, '', url)
  }

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-2xl font-bold text-ink">Needs Review</h1>
        <p className="text-slate-400 text-sm mt-0.5">Sets and cards a sync found on its own, waiting for someone to confirm them.</p>
      </div>
      <div className="flex flex-wrap gap-1.5 mb-5" role="tablist">
        {GAMES.map((g) => {
          const n = counts[g]
          const active = g === game
          return (
            <button
              key={g}
              role="tab"
              aria-selected={active}
              onClick={() => pick(g)}
              className={cn(
                'flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl border transition-colors',
                active ? 'text-white border-transparent' : 'border-slate-800 text-slate-400 hover:text-ink hover:border-slate-700',
              )}
              style={active ? { background: GAME_COLORS[g] } : undefined}
            >
              {GAME_LABELS[g]}
              {n !== undefined && n > 0 && (
                <span title={`${n} open review${n === 1 ? '' : 's'}`} className={cn('text-[0.625rem] font-bold px-1.5 py-0.5 rounded-full leading-none', active ? 'bg-white/25 text-white' : 'bg-violet-600 text-white')}>{n}</span>
              )}
            </button>
          )
        })}
      </div>
      <div className="space-y-6">
        {game && <PlacementsReview key={game} game={game} />}
        <div className="max-w-3xl">
          <NeedsReviewCard />
        </div>
      </div>
    </div>
  )
}
