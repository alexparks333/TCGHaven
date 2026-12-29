// Offline tests for pokemon-variants.mjs + its use in pricing/history — `npm run test:variants`.
// Rows are real TCGplayer (tcgcsv) rows, trimmed to the columns the sync reads.
import assert from 'node:assert/strict'
import {
  classifySubtype, newPriceEntry, addPriceRow, legacyFields, variantPrice, editionsOf, finishesOf,
  defaultEdition, defaultFinish, historyNeedsVariants, keepLastPrices, DISTRUSTED_PRICE,
} from './pokemon-variants.mjs'
import { priceTuple, tupleToFields } from './price-history.mjs'

const build = (rows, opts) => {
  const e = newPriceEntry()
  for (const r of rows) addPriceRow(e, r, opts)
  return legacyFields(e)
}

// ── Subtype classification ──────────────────────────────────────────────────
assert.deepEqual(classifySubtype('Normal'), { edition: 'unlimited', finish: 'normal', weak: false })
assert.deepEqual(classifySubtype('Holofoil'), { edition: 'unlimited', finish: 'holofoil', weak: false })
assert.deepEqual(classifySubtype('Reverse Holofoil'), { edition: 'unlimited', finish: 'reverse', weak: false })
assert.deepEqual(classifySubtype('1st Edition'), { edition: '1st', finish: 'normal', weak: false })
assert.deepEqual(classifySubtype('1st Edition Holofoil'), { edition: '1st', finish: 'holofoil', weak: false })
assert.deepEqual(classifySubtype('Unlimited'), { edition: 'unlimited', finish: 'normal', weak: false })
assert.deepEqual(classifySubtype('Unlimited Holofoil'), { edition: 'unlimited', finish: 'holofoil', weak: false })
assert.deepEqual(classifySubtype('Unlimited Holofoil', { unlimitedIs: 'shadowless' }), { edition: 'shadowless', finish: 'holofoil', weak: false })
assert.equal(classifySubtype('').weak, true)

// ── The bug this fixes: Jungle Snorlax showed its 1st Edition price ─────────
{
  const f = build([
    { name: 'Snorlax (11)', subTypeName: '1st Edition Holofoil', marketPrice: '445.14', lowPrice: '400' },
    { name: 'Snorlax (11)', subTypeName: 'Unlimited Holofoil', marketPrice: '164.03', lowPrice: '150' },
  ])
  assert.equal(f.marketPrice, 164.03, 'default = Unlimited')
  assert.equal(f.marketPriceFoil, 164.03, 'holo price lands in the foil slot too (it used to stay 0)')
  assert.deepEqual(f.variantPrices, { '1st:holofoil': 445.14, 'unlimited:holofoil': 164.03 })
  assert.equal(variantPrice(f.variantPrices, { edition: '1st' }), 445.14)
  assert.equal(variantPrice(f.variantPrices, {}), 164.03)
  assert.deepEqual(editionsOf(f.variantPrices), ['unlimited', '1st'])
  assert.deepEqual(finishesOf(f.variantPrices, '1st'), ['holofoil'])
}

// ── Base Set: Unlimited (group "Base Set") + 1st/Shadowless (group "Base Set (Shadowless)") ──
{
  const e = newPriceEntry()
  addPriceRow(e, { name: 'Pikachu', subTypeName: 'Normal', marketPrice: '11.72' })
  for (const r of [
    { name: 'Pikachu', subTypeName: '1st Edition', marketPrice: '192.77' },
    { name: 'Pikachu', subTypeName: 'Unlimited', marketPrice: '46.49' },
  ]) addPriceRow(e, r, { unlimitedIs: 'shadowless' })
  const f = legacyFields(e)
  assert.equal(f.marketPrice, 11.72)
  assert.deepEqual(f.variantPrices, { 'unlimited:normal': 11.72, '1st:normal': 192.77, 'shadowless:normal': 46.49 })
  assert.deepEqual(editionsOf(f.variantPrices), ['unlimited', 'shadowless', '1st'])
}

// ── Modern finishes ─────────────────────────────────────────────────────────
{
  // a common: normal + reverse
  const c = build([
    { name: 'Rookidee', subTypeName: 'Normal', marketPrice: '0.05' },
    { name: 'Rookidee', subTypeName: 'Reverse Holofoil', marketPrice: '0.25' },
  ])
  assert.equal(c.marketPrice, 0.05)
  assert.equal(c.marketPriceFoil, 0.25)
  assert.equal(historyNeedsVariants(c.variantPrices), false, 'the classic pair already expresses both')
  assert.equal(defaultFinish(c.variantPrices, 'unlimited', true), 'reverse')
  // a holo rare: holo + reverse — the old foil slot could only hold one
  const r = build([
    { name: 'Charizard', subTypeName: 'Holofoil', marketPrice: '899.99' },
    { name: 'Charizard', subTypeName: 'Reverse Holofoil', marketPrice: '4250' },
  ])
  assert.equal(r.marketPriceFoil, 899.99)
  assert.equal(variantPrice(r.variantPrices, { finish: 'reverse' }), 4250)
  assert.equal(historyNeedsVariants(r.variantPrices), true)
}

// ── Variant products never overwrite the plain product ──────────────────────
{
  const f = build([
    { name: 'Charizard', subTypeName: 'Holofoil', marketPrice: '954.65' },
    { name: 'Charizard (Black Dot Error)', subTypeName: 'Holofoil', marketPrice: '12000' },
  ])
  assert.equal(f.marketPrice, 954.65)
  // …but a variant row still fills a printing nothing plain priced
  const g = build([{ name: 'Pikachu (Stamped)', subTypeName: 'Reverse Holofoil', marketPrice: '3' }])
  assert.equal(g.marketPriceFoil, 3)
}

// ── Rows with no subtype: only when nothing else prices the card (old behavior) ──
assert.equal(build([{ name: 'X', subTypeName: '', marketPrice: '2' }]).marketPrice, 2)
assert.equal(build([{ name: 'X', subTypeName: '', marketPrice: '2' }, { name: 'X', subTypeName: 'Normal', marketPrice: '1' }]).marketPrice, 1)
assert.deepEqual(build([]).variantPrices, {})
assert.equal(build([]).marketPrice, 0)

// ── A 1st-Edition-only card defaults to 1st Edition (not $0) ────────────────
{
  const f = build([{ name: 'Y', subTypeName: '1st Edition Holofoil', marketPrice: '50' }])
  assert.equal(defaultEdition(f.variantPrices), '1st')
  assert.equal(f.marketPrice, 50)
}

// ── Price history keeps printings only where needed, and reads them back ─────
{
  const card = { marketPrice: 164.03, marketPriceFoil: 164.03, lowPriceNM: 0, lowPriceNMFoil: 0, variantPrices: { '1st:holofoil': 445.14, 'unlimited:holofoil': 164.03 } }
  const t = priceTuple(card)
  assert.equal(t.length, 5)
  assert.deepEqual(tupleToFields(t).variantPrices, card.variantPrices)
  const plain = priceTuple({ marketPrice: 1, marketPriceFoil: 2, lowPriceNM: 0, lowPriceNMFoil: 0, variantPrices: { 'unlimited:normal': 1, 'unlimited:reverse': 2 } })
  assert.equal(plain.length, 4)
  assert.equal(tupleToFields(plain).variantPrices, undefined)
  assert.equal(tupleToFields([1, 2, 0, 0]).variantPrices, undefined, 'old history days still parse')
}

// ── "Pikachu (1)" / "Drowzee (74a)" are the plain card (a number tag, not a variant): its price
// isn't blocked by — and does block — a real "(…)" variant's row for the same printing ──
{
  const f = build([
    { name: 'Pikachu (Prerelease)', subTypeName: 'Holofoil', marketPrice: '50' },
    { name: 'Pikachu (1)', subTypeName: 'Holofoil', marketPrice: '5' },
    { name: 'Pikachu (Staff)', subTypeName: 'Holofoil', marketPrice: '900' },
  ])
  assert.equal(f.variantPrices['unlimited:holofoil'], 5)
  const d = build([
    { name: 'Drowzee (74a)', subTypeName: 'Normal', marketPrice: '2' },
    { name: 'Drowzee (Stamped)', subTypeName: 'Normal', marketPrice: '40' },
  ])
  assert.equal(d.marketPrice, 2)
}

// ── Both classic prices of a slot come from one finish: Normal has a market price but no low,
// Holo has a low — the regular low is Normal's (none), not Holo's ──
{
  const f = build([
    { name: 'Eevee', subTypeName: 'Normal', marketPrice: '1', lowPrice: '' },
    { name: 'Eevee', subTypeName: 'Holofoil', marketPrice: '', lowPrice: '20' },
  ])
  assert.equal(f.marketPrice, 1)
  assert.equal(f.lowPriceNM, 0, 'not the Holo low')
  // Holo has only a low: the foil slot is Holo for both (market 0, low 20)
  assert.equal(f.marketPriceFoil, 0)
  assert.equal(f.lowPriceNMFoil, 20)
}

// ── A printing sold but never priced is offered as "no price", not hidden (Base Set 1st Ed Mewtwo) ──
{
  const f = build([
    { name: 'Mewtwo', subTypeName: 'Unlimited Holofoil', marketPrice: '120' },
    { name: 'Mewtwo', subTypeName: '1st Edition Holofoil', marketPrice: '' },
    { name: 'Mewtwo (Prerelease)', subTypeName: 'Holofoil', marketPrice: '' },
  ])
  assert.deepEqual(f.variantPrices, { 'unlimited:holofoil': 120 })
  assert.deepEqual(f.unpricedPrintings, ['1st:holofoil'], 'only the card\'s own rows, never a "(…)" product')
  assert.deepEqual(editionsOf(f.variantPrices), ['unlimited'], 'pricing helpers unchanged')
  assert.deepEqual(editionsOf(f.variantPrices, f.unpricedPrintings), ['unlimited', '1st'])
  assert.deepEqual(finishesOf(f.variantPrices, '1st', f.unpricedPrintings), ['holofoil'])
  assert.equal(defaultEdition(f.variantPrices), 'unlimited', 'default stays a priced printing')
  assert.equal(variantPrice(f.variantPrices, { edition: '1st', finish: 'holofoil' }), 0)
  assert.equal('unpricedPrintings' in build([{ name: 'Pidgey', subTypeName: 'Normal', marketPrice: '0.2' }]), false, 'absent when none')
}

// ── A middle of listings far apart is no price (tcgplayer-price.mjs, 2026-12-29) ──────────────
{
  // Japanese Cosmog SM-P: no sales, listings $90 … $69,420.67 → was priced $34,755.34
  const cosmog = build([{ name: 'Cosmog', subTypeName: 'Normal', marketPrice: '', lowPrice: '90', midPrice: '34755.34', highPrice: '69420.67' }], { ownProduct: true })
  assert.equal(cosmog.marketPrice, 0)
  assert.deepEqual(cosmog.variantPrices, {})
  assert.deepEqual(cosmog.unpricedPrintings, ['unlimited:normal'], 'shown as "no price", not hidden')
  assert.equal(cosmog[DISTRUSTED_PRICE], true)
  // …and the price it had yesterday (made from those listings) doesn't stay
  const old = { marketPrice: 34755.34, marketPriceFoil: 0, lowPriceNM: 90, lowPriceNMFoil: 0, variantPrices: { 'unlimited:normal': 34755.34 } }
  assert.equal(keepLastPrices(cosmog, old).marketPrice, 0)
  // A product with nothing in its rows still keeps its last price (unchanged)
  const empty = build([{ name: 'Pikachu', subTypeName: 'Normal', marketPrice: '', lowPrice: '' }], { ownProduct: true })
  assert.equal(empty[DISTRUSTED_PRICE], undefined)
  assert.equal(keepLastPrices(empty, old).marketPrice, 34755.34)
  // Listings that agree: the middle still stands in (a lone $850 listing; $0.19–$0.45)
  assert.equal(build([{ name: 'X', subTypeName: 'Holofoil', marketPrice: '', lowPrice: '850', midPrice: '850', highPrice: '850' }]).marketPriceFoil, 850)
  assert.equal(build([{ name: 'X', subTypeName: 'Normal', marketPrice: '', lowPrice: '0.19', midPrice: '0.32', highPrice: '0.45' }]).marketPrice, 0.32)
  // A market price is always the price, however the listings look
  assert.equal(build([{ name: 'X', subTypeName: 'Normal', marketPrice: '5.46', lowPrice: '30', midPrice: '30', highPrice: '30' }]).marketPrice, 5.46)
  // One distrusted printing beside a priced one: the card keeps its price, that printing says "no price"
  const two = build([
    { name: 'Regigigas EX', subTypeName: '1st Edition Holofoil', marketPrice: '2.99', lowPrice: '5.99', midPrice: '7', highPrice: '8' },
    { name: 'Regigigas EX', subTypeName: 'Unlimited Holofoil', marketPrice: '', lowPrice: '4.99', midPrice: '5007.25', highPrice: '10009.5' },
  ], { ownProduct: true })
  assert.deepEqual(two.variantPrices, { '1st:holofoil': 2.99 })
  assert.deepEqual(two.unpricedPrintings, ['unlimited:holofoil'])
  assert.equal(two[DISTRUSTED_PRICE], undefined)
}

// ── English Pokémon: a 1st Edition / Shadowless price below Unlimited isn't believed ─────────────
{
  const rows = [
    { name: 'Charizard', subTypeName: 'Unlimited Holofoil', marketPrice: '1632.93' },  // Base Set (Shadowless): Shadowless
    { name: 'Charizard', subTypeName: '1st Edition Holofoil', marketPrice: '500' },
  ]
  const en = newPriceEntry({ earlyPrintsWorthMore: true })
  for (const r of rows) addPriceRow(en, r, { unlimitedIs: 'shadowless' })
  addPriceRow(en, { name: 'Charizard', subTypeName: 'Holofoil', marketPrice: '1047.87' })
  const f = legacyFields(en)
  assert.deepEqual(f.variantPrices, { 'shadowless:holofoil': 1632.93, 'unlimited:holofoil': 1047.87 })
  assert.deepEqual(f.unpricedPrintings, ['1st:holofoil'])
  // Japanese (and anything not asking for it): 1st Edition can be the cheaper print — left alone
  const jp = build([
    { name: 'Kabuto', subTypeName: '1st Edition', marketPrice: '21.14' },
    { name: 'Kabuto', subTypeName: 'Unlimited', marketPrice: '49.99' },
  ])
  assert.deepEqual(jp.variantPrices, { '1st:normal': 21.14, 'unlimited:normal': 49.99 })
  // A 1st Edition worth more stays (Jungle Snorlax)
  const sn = newPriceEntry({ earlyPrintsWorthMore: true })
  addPriceRow(sn, { name: 'Snorlax', subTypeName: '1st Edition Holofoil', marketPrice: '445.14' })
  addPriceRow(sn, { name: 'Snorlax', subTypeName: 'Unlimited Holofoil', marketPrice: '164.03' })
  assert.deepEqual(legacyFields(sn).variantPrices, { '1st:holofoil': 445.14, 'unlimited:holofoil': 164.03 })
  // Cheap prints close together are noise, not a stale sale — kept (Gym Heroes Celadon City Gym, Fire Energy)
  const gym = newPriceEntry({ earlyPrintsWorthMore: true })
  addPriceRow(gym, { name: 'Celadon City Gym', subTypeName: '1st Edition', marketPrice: '2.53' })
  addPriceRow(gym, { name: 'Celadon City Gym', subTypeName: 'Unlimited', marketPrice: '2.62' })
  assert.deepEqual(legacyFields(gym).variantPrices, { '1st:normal': 2.53, 'unlimited:normal': 2.62 })
  // …and close-but-pricey ones too (Neo Destiny Dark Scizor $169.69 vs $192.46: 88%)
  const sc = newPriceEntry({ earlyPrintsWorthMore: true })
  addPriceRow(sc, { name: 'Dark Scizor', subTypeName: '1st Edition Holofoil', marketPrice: '169.69' })
  addPriceRow(sc, { name: 'Dark Scizor', subTypeName: 'Unlimited Holofoil', marketPrice: '192.46' })
  assert.equal(Object.keys(legacyFields(sc).variantPrices).length, 2)
}

console.log('pokemon-variants: all tests passed')
