// Needs Review IDs — pure, no Firebase (the board, the review route and the tests all use it).
import type { ReviewGame } from './api/review'

// ── Review IDs ──────────────────────────────────────────────────────────────
// Every sync's review and every card in it has an ID staff can quote to the research agent
// (docs/needs-review-research.md): `YGO-0007` is Yu-Gi-Oh!'s 7th review, `YGO-0007-12` its 12th card.
// Reviews count up per game in the order the syncs found them; cards count up within their review in
// the order the board first showed them (by TCGplayer group, then number). Saved on the placement
// (reviewNo / cardNo / numberedAt) the first time the review is read after the sync, never reused.

export const REVIEW_PREFIX: Record<ReviewGame, string> = {
  riftbound: 'RB', lorcana: 'LOR', pokemon: 'PKM', onepiece: 'OP', yugioh: 'YGO',
  swu: 'SWU', gundam: 'GUN', fab: 'FAB', digimon: 'DGM', palworld: 'PAL', cyberpunk: 'CP',
}

export function reviewId(game: ReviewGame, reviewNo: number, cardNo?: number): string {
  return `${REVIEW_PREFIX[game]}-${String(reviewNo).padStart(4, '0')}${cardNo != null ? `-${cardNo}` : ''}`
}

type Numberable = {
  addedAt: string; reviewNo?: number; cardNo?: number; numberedAt?: string
  groupName?: string; setName: string | null; number: string; name: string
}
const isNumbered = (p: Numberable) => p.reviewNo != null && p.cardNo != null && p.numberedAt === p.addedAt

/** Gives every placement without an ID (new from a sync, or offered again in a later review) its
 *  numbers, in place. Returns whether anything changed. Pure — tests: lib/reviewIds.test.mts (npm run test:review-ids) */
export function numberPlacements(placements: Numberable[]): boolean {
  if (placements.every(isNumbered)) return false
  const batchNo = new Map<string, number>()
  for (const p of placements) if (isNumbered(p)) batchNo.set(p.addedAt, p.reviewNo!)
  let next = Math.max(0, ...placements.map((p) => p.reviewNo ?? 0)) + 1
  const ats = Array.from(new Set(placements.filter((p) => !isNumbered(p)).map((p) => p.addedAt))).sort()
  for (const at of ats) {
    if (!batchNo.has(at)) batchNo.set(at, next++)
    const inBatch = placements.filter((p) => p.addedAt === at)
    let card = Math.max(0, ...inBatch.filter(isNumbered).map((p) => p.cardNo!)) + 1
    const fresh = inBatch.filter((p) => !isNumbered(p)).sort((a, b) =>
      (a.groupName ?? a.setName ?? '').localeCompare(b.groupName ?? b.setName ?? '')
      || a.number.localeCompare(b.number, undefined, { numeric: true })
      || a.name.localeCompare(b.name))
    for (const p of fresh) Object.assign(p, { reviewNo: batchNo.get(at), cardNo: card++, numberedAt: at })
  }
  return true
}

/** `YGO-0007` / `ygo-7-12` → its game and numbers (case and zero padding don't matter); null if it isn't one */
export function parseReviewId(id: string): { game: ReviewGame; reviewNo: number; cardNo?: number } | null {
  const m = /^\s*([a-z]+)-(\d+)(?:-(\d+))?\s*$/i.exec(id)
  if (!m) return null
  const game = (Object.keys(REVIEW_PREFIX) as ReviewGame[]).find((g) => REVIEW_PREFIX[g] === m[1].toUpperCase())
  if (!game) return null
  return { game, reviewNo: Number(m[2]), ...(m[3] ? { cardNo: Number(m[3]) } : {}) }
}
