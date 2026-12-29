// Offline tests for mtg-printings.mjs — `npm run test:mtg-printings`. Cards are real Scryfall
// cards trimmed to the fields the sync reads.
import assert from 'node:assert/strict'
import { mtgPrintingFields, specialFoilOf, matchSpecialFoils, dropForeignTwins } from './mtg-printings.mjs'

// ── An ordinary printing: the classic pair only, nothing new stored ──
{
  const f = mtgPrintingFields({ finishes: ['nonfoil', 'foil'], prices: { usd: '0.25', usd_foil: '0.60' }, tcgplayer_id: 1 })
  assert.deepEqual(f, { marketPrice: 0.25, marketPriceFoil: 0.6, tcgProductId: 1 })
}

// ── Etched and foil both sold (STA 48): every finish priced, the classic pair unchanged ──
{
  const f = mtgPrintingFields({ finishes: ['nonfoil', 'foil', 'etched'], prices: { usd: '0.40', usd_foil: '0.68', usd_etched: '0.71' }, tcgplayer_id: 7 })
  assert.equal(f.marketPriceFoil, 0.68, 'old foil copies keep the foil price')
  assert.deepEqual(f.variantPrices, { 'unlimited:normal': 0.4, 'unlimited:foil': 0.68, 'unlimited:etched': 0.71 })
  assert.equal('unpricedPrintings' in f, false)
}
// …an etched finish without a sale yet is offered as "no price"
{
  const f = mtgPrintingFields({ finishes: ['foil', 'etched'], prices: { usd_foil: '3' } })
  assert.deepEqual(f.variantPrices, { 'unlimited:foil': 3 })
  assert.deepEqual(f.unpricedPrintings, ['unlimited:etched'])
}

// ── Etched only: labelled, priced as before, its TCGplayer id from tcgplayer_etched_id ──
{
  const f = mtgPrintingFields({ finishes: ['etched'], prices: { usd_etched: '2.10' }, tcgplayer_etched_id: 99 })
  assert.deepEqual(f, { marketPrice: 0, marketPriceFoil: 2.1, tcgProductId: 99, foilLabel: 'Foil Etched' })
}

// ── Shared-number special foil (M3C 224 Brawn): priced from its own TCGplayer product ──
{
  const brawn = { id: 'b', name: 'Brawn', set: 'm3c', collector_number: '224', finishes: ['nonfoil', 'foil'], promo_types: ['ripplefoil'], prices: { usd: '0.76', usd_foil: null }, tcgplayer_id: 553532 }
  assert.equal(specialFoilOf(brawn), 'Ripple Foil')
  assert.equal(specialFoilOf({ ...brawn, prices: { usd: '1', usd_foil: '2' } }), null, 'Scryfall priced it: nothing to do')
  const before = mtgPrintingFields(brawn)
  assert.equal(before.marketPriceFoil, 0)
  assert.deepEqual(before.unpricedPrintings, ['unlimited:foil'], 'no TCGplayer match yet: offered, unpriced')
  const products = {
    23445: [
      { productId: 553532, name: 'Brawn', number: '224', foilPrice: 0 },
      { productId: 553694, name: 'Brawn (Ripple Foil)', number: '224', foilPrice: 2.87 },
      { productId: 1, name: 'Brawny (Ripple Foil)', number: '224', foilPrice: 9 },
    ],
  }
  const found = await matchSpecialFoils([brawn], [{ groupId: 23445, abbreviation: 'M3C' }], async (id) => products[id] ?? [])
  assert.deepEqual(found.get('b'), { price: 2.87, productId: 553694 })
  const f = mtgPrintingFields(brawn, found.get('b'))
  assert.equal(f.marketPriceFoil, 2.87)
  assert.equal(f.foilLabel, 'Ripple Foil')
  assert.deepEqual(f.variantPrices, { 'unlimited:normal': 0.76, 'unlimited:foil': 2.87 })
  assert.equal(f.tcgProductId, 553532, 'the card keeps its own TCGplayer product')
}

// ── Foreign-language twins: Foundations #438 Doubling Season (English $812.44, Japanese unpriced) ──
{
  const cards = [
    { id: 'en438', set: 'fdn', number: '438', lang: 'en' },
    { id: 'ja438', set: 'fdn', number: '438', lang: 'ja' },
    { id: 'ja-only', set: 'p4ed', number: '12', lang: 'ja' },   // a foreign-only printing stays
    { id: 'noLang', set: 'fdn', number: '1' },                  // no lang = English
  ]
  assert.deepEqual(dropForeignTwins(cards).map((c) => c.id), ['en438', 'ja-only', 'noLang'])
  const byId = new Map([['a', 'en'], ['b', 'ja']])
  assert.deepEqual(dropForeignTwins([{ id: 'a', set: 's', number: '1' }, { id: 'b', set: 's', number: '1' }], (c) => byId.get(c.id)).map((c) => c.id), ['a'])
}

console.log('mtg-printings: all tests passed')
