// Offline tests for lib/reviewIds.ts — `npm run test:review-ids`.
import assert from 'node:assert/strict'
import { numberPlacements, reviewId, parseReviewId } from './reviewIds.ts'

type P = { addedAt: string; groupName?: string; setName: string | null; number: string; name: string; reviewNo?: number; cardNo?: number; numberedAt?: string }
const card = (addedAt: string, number: string, groupName = 'Promos', name = `Card ${number}`): P => ({ addedAt, groupName, setName: groupName, number, name })

// Oldest review first; cards by group, then number (numeric)
{
  const ps = [card('2026-12-02', '10'), card('2026-12-01', '2'), card('2026-12-02', '9'), card('2026-12-02', '1', 'Alpha Promos')]
  assert.equal(numberPlacements(ps), true)
  assert.deepEqual(ps.map((p) => [p.reviewNo, p.cardNo]), [[2, 3], [1, 1], [2, 2], [2, 1]])
  assert.equal(numberPlacements(ps), false, 'numbered once — a second pass changes nothing')
}

// A new sync's cards: the next review number; old numbers never move, even after a card changes set
{
  const ps = [card('2026-12-01', '1'), card('2026-12-01', '2')]
  numberPlacements(ps)
  ps[0].setName = 'Somewhere else'
  ps.push(card('2026-12-05', '7'))
  numberPlacements(ps)
  assert.deepEqual(ps.map((p) => [p.reviewNo, p.cardNo]), [[1, 1], [1, 2], [2, 1]])
}

// An ignored card offered again by a later sync: new numbers in that review; the old review's others stay
{
  const ps = [card('2026-12-01', '1'), card('2026-12-01', '2'), card('2026-12-01', '3')]
  numberPlacements(ps)
  ps[1].addedAt = '2026-12-09'   // what the sync does when it offers it again
  ps.push(card('2026-12-09', '5'))
  numberPlacements(ps)
  assert.deepEqual(ps.map((p) => [p.reviewNo, p.cardNo]), [[1, 1], [2, 1], [1, 3], [2, 2]])
}

// A card added to an already-numbered review (rare: a sync re-run with the same addedAt) gets the next number there
{
  const ps = [card('2026-12-01', '1')]
  numberPlacements(ps)
  ps.push(card('2026-12-01', '0'))
  numberPlacements(ps)
  assert.deepEqual(ps.map((p) => [p.reviewNo, p.cardNo]), [[1, 1], [1, 2]])
}

// IDs, both ways
assert.equal(reviewId('yugioh', 7), 'YGO-0007')
assert.equal(reviewId('yugioh', 7, 12), 'YGO-0007-12')
assert.equal(reviewId('pokemon', 12345, 1), 'PKM-12345-1')
assert.deepEqual(parseReviewId('YGO-0007-12'), { game: 'yugioh', reviewNo: 7, cardNo: 12 })
assert.deepEqual(parseReviewId(' ygo-7 '), { game: 'yugioh', reviewNo: 7 })
assert.equal(parseReviewId('XYZ-0001'), null)
assert.equal(parseReviewId('YGO0007'), null)

console.log('review-ids: all tests passed')
