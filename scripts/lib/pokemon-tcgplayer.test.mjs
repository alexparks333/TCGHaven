// Offline tests for pokemon-tcgplayer.mjs — `npm run test:pokemon-source`.
// Every case is a real one the source report found (names / numbers / prices from TCGplayer and
// pokemon-tcg-data, trimmed to the fields the build reads).
import assert from 'node:assert/strict'
import {
  cleanEnName, namesAgree, productsFromRows, buildPokemonCatalog, resolveIdCollisions, collidingIds,
  isNumberedSet, rarityTier, githubRarity, catalogNumber,
} from './pokemon-tcgplayer.mjs'
import { jpCard } from './pokemon-jp.mjs'

// ── Helpers ─────────────────────────────────────────────────────────────────
let nextProduct = 1000
const row = (groupId, name, extNumber, price = '', subTypeName = 'Normal', extra = {}) => ({
  productId: String(extra.productId ?? nextProduct++), groupId: String(groupId), name, extNumber,
  extRarity: extra.extRarity ?? 'Common', subTypeName, marketPrice: String(price), midPrice: '', lowPrice: '',
  imageUrl: `https://tcgplayer-cdn.tcgplayer.com/product/${extra.productId ?? 1}_200w.jpg`, imageCount: '1',
})
const ghSet = (id, name, extra = {}) => ({ id, name, series: extra.series ?? 'Scarlet & Violet', releaseDate: extra.releaseDate ?? '2024/01/01', total: 0, images: {} })
const ghCard = (set, number, name, setName = set) => ({
  id: `${set}-${number}`, name, set, setName, number: String(number), rarity: 'Common', imageUrl: `gh/${set}/${number}`,
  marketPrice: 0, marketPriceFoil: 0, lowPriceNM: 0, lowPriceNMFoil: 0, variantPrices: {},
})
const group = (groupId, name, extra = {}) => ({ groupId, name, abbreviation: extra.abbreviation ?? '', publishedOn: extra.publishedOn ?? '2024-01-01T00:00:00' })
function build({ ghSets, ghCards, groups, rows, ...rest }) {
  const productsByGroup = new Map(groups.map((g) => [g.groupId, productsFromRows(rows.filter((r) => Number(r.groupId) === g.groupId))]))
  return buildPokemonCatalog({ ghSets, ghCards, groups, productsByGroup, ...rest })
}
const byId = (out) => new Map(out.cards.map((c) => [c.id, c]))

// ── Names ───────────────────────────────────────────────────────────────────
assert.equal(cleanEnName('Masquerain - 003/103'), 'Masquerain')
assert.equal(cleanEnName('Basic Grass Energy - 001'), 'Basic Grass Energy')
assert.equal(cleanEnName('Shiinotic - SM10 (Prerelease) [Staff]'), 'Shiinotic (Prerelease) [Staff]')
assert.equal(cleanEnName('Alolan Sandshrew - 19a/145'), 'Alolan Sandshrew')
assert.equal(cleanEnName('Pikachu (1)'), 'Pikachu')
assert.equal(cleanEnName('Porygon-Z'), 'Porygon-Z')
assert.equal(cleanEnName('Ho-Oh EX'), 'Ho-Oh EX')
for (const [a, b] of [
  ['Bubbly W Energy', 'Bubbly Water Energy'], ['Unit Energy FDY', 'Unit Energy FightingDarknessFairy'],
  ['Exeggutor', 'ナッシー[Exeggutor]'], ['Delta Rainbow Energy', 'δ Rainbow Energy'], ['Umbreon Star', 'Umbreon ★'],
  ['Nidoran F', 'Nidoran ♀'], ['Mewtwo EX', 'Mewtwo-EX'], ['Pikachu (Delta Species)', 'Pikachu δ'],
]) assert.ok(namesAgree(a, b), `${a} = ${b}`)
for (const [a, b] of [['Ivysaur', 'Pikachu δ'], ['Escavalier', 'Antique Cover Fossil'], ['Mew', 'Mewtwo']]) {
  assert.ok(!namesAgree(a, b), `${a} ≠ ${b}`)
}
assert.equal(catalogNumber('011/084'), '11')
assert.equal(catalogNumber('TG01/TG30'), 'TG01')
assert.equal(githubRarity('Holo Rare'), 'Rare Holo')
assert.equal(githubRarity('Illustration Rare'), 'Illustration Rare')
assert.equal(rarityTier('Rare Holo VMAX'), rarityTier('Ultra Rare'))
assert.notEqual(rarityTier('Common'), rarityTier('Uncommon'))

// Code cards and sealed product aren't cards
assert.equal(productsFromRows([row(1, 'Code Card - Pitch Black Booster Pack', '', '', '', { extRarity: 'Code Card' })]).length, 0)
assert.equal(productsFromRows([row(1, 'Delta Reign Booster Box', '', '', '', { extRarity: '' })]).length, 0)

// ── Linking: a Staff copy never prices the card (SM Black Star Promos #SM158) ──
{
  const out = build({
    ghSets: [ghSet('smp', 'SM Black Star Promos')],
    ghCards: [ghCard('smp', 'SM158', 'Charizard')],
    groups: [group(10, 'SM Promos', { abbreviation: 'SMP' })],
    rows: [
      row(10, 'Charizard - SM158 [Staff]', 'SM158', '1250', 'Holofoil', { productId: 2 }),
      row(10, 'Charizard - SM158', 'SM158', '121.95', 'Holofoil', { productId: 1 }),
    ],
  })
  // (matched by TCGplayer's abbreviation, SMP → smp)
  const c = byId(out)
  assert.equal(c.get('smp-SM158').marketPriceFoil, 121.95, 'priced by the plain card, not the $1,250 Staff copy')
  assert.equal(c.get('tcg-2').name, 'Charizard [Staff]', 'the Staff copy is its own card')
  assert.equal(c.get('tcg-2').set, 'smp')
}

// ── Gengar SWSH241: both names have "(Prerelease)" — the fewer qualifiers is the card ──
{
  const out = build({
    ghSets: [ghSet('swshp', 'SWSH Black Star Promos')],
    ghCards: [ghCard('swshp', 'SWSH241', 'Gengar')],
    groups: [group(11, 'SWSH: Sword & Shield Promo Cards')],
    rows: [
      row(11, 'Gengar - SWSH241 (Prerelease) (Staff)', 'SWSH241', '2199.99', 'Holofoil', { productId: 3 }),
      row(11, 'Gengar - SWSH241 (Prerelease)', 'SWSH241', '27.87', 'Holofoil', { productId: 4 }),
    ],
  })
  assert.equal(byId(out).get('swshp-SWSH241').marketPriceFoil, 27.87)
}

// ── Tropical Tidal Wave: the card's own copy is unpriced — it stays unpriced, never takes Staff's ──
{
  const out = build({
    ghSets: [ghSet('np', 'Nintendo Black Star Promos')],
    ghCards: [ghCard('np', 36, 'Tropical Tidal Wave')],
    groups: [group(12, 'Nintendo Promos')],
    rows: [
      row(12, 'Tropical Tidal Wave - 036 (2006 World Championships) [Participation]', '036', '', '', { productId: 5 }),
      row(12, 'Tropical Tidal Wave - 036 (2006 World Championships) [Staff]', '036', '6499.99', 'Normal', { productId: 6 }),
    ],
  })
  const c = byId(out)
  assert.deepEqual(c.get('np-36').variantPrices, {})
  assert.equal(c.get('tcg-6').marketPrice, 6499.99)
}

// ── Black Bolt: no plain reverse holo, so the patterns still price "Reverse Holo" (as before) ──
// ── Prismatic-style: the plain card HAS a reverse holo — the pattern never overrides it ──
{
  const out = build({
    ghSets: [ghSet('zsv10pt5', 'Black Bolt'), ghSet('sv8pt5', 'Prismatic Evolutions')],
    ghCards: [ghCard('zsv10pt5', 61, 'Klink', 'Black Bolt'), ghCard('sv8pt5', 1, 'Exeggcute', 'Prismatic Evolutions')],
    groups: [group(13, 'SV: Black Bolt'), group(14, 'SV: Prismatic Evolutions')],
    rows: [
      row(13, 'Klink - 061/086', '061/086', '0.10', 'Normal', { productId: 7 }),
      row(13, 'Klink (Poke Ball Pattern)', '061/086', '0.40', 'Reverse Holofoil', { productId: 8 }),
      row(13, 'Klink (Master Ball Pattern)', '061/086', '3.00', 'Reverse Holofoil', { productId: 9 }),
      row(14, 'Exeggcute - 001/131', '001/131', '0.05', 'Normal', { productId: 10 }),
      row(14, 'Exeggcute - 001/131', '001/131', '0.20', 'Reverse Holofoil', { productId: 10 }),
      row(14, 'Exeggcute (Poke Ball Pattern)', '001/131', '1.50', 'Reverse Holofoil', { productId: 11 }),
    ],
  })
  const c = byId(out)
  assert.deepEqual(c.get('zsv10pt5-61').variantPrices, { 'unlimited:normal': 0.1, 'unlimited:reverse': 0.4 }, 'lowest-id pattern fills the missing finish')
  assert.equal(c.get('tcg-8').name, 'Klink (Poke Ball Pattern)')
  assert.equal(c.get('tcg-9').setName, 'Black Bolt')
  assert.deepEqual(c.get('sv8pt5-1').variantPrices, { 'unlimited:normal': 0.05, 'unlimited:reverse': 0.2 })
  assert.equal(c.get('tcg-11').marketPriceFoil, 1.5)
}

// ── Patterns filed as "Holofoil" (Prismatic Evolutions, Black Bolt) are still reverse holos: never a
//    phantom "Holo" on a plain common (Eevee 074, 2026-12-16) ──
{
  const out = build({
    ghSets: [ghSet('sv8pt5', 'Prismatic Evolutions'), ghSet('zsv10pt5', 'Black Bolt')],
    ghCards: [ghCard('sv8pt5', 74, 'Eevee', 'Prismatic Evolutions'), ghCard('zsv10pt5', 62, 'Klang', 'Black Bolt')],
    groups: [group(14, 'SV: Prismatic Evolutions'), group(13, 'SV: Black Bolt')],
    rows: [
      row(14, 'Eevee - 074/131', '074/131', '0.28', 'Normal', { productId: 20 }),
      row(14, 'Eevee - 074/131', '074/131', '0.29', 'Reverse Holofoil', { productId: 20 }),
      row(14, 'Eevee (Poke Ball Pattern)', '074/131', '1.33', 'Holofoil', { productId: 21 }),
      row(13, 'Klang - 062/086', '062/086', '0.10', 'Normal', { productId: 22 }),
      row(13, 'Klang (Poke Ball Pattern)', '062/086', '0.45', 'Holofoil', { productId: 23 }),
    ],
  })
  const c = byId(out)
  assert.deepEqual(c.get('sv8pt5-74').variantPrices, { 'unlimited:normal': 0.28, 'unlimited:reverse': 0.29 }, 'no phantom Holo')
  assert.deepEqual(c.get('zsv10pt5-62').variantPrices, { 'unlimited:normal': 0.1, 'unlimited:reverse': 0.45 }, 'a Holofoil-filed pattern fills Reverse Holo')
  assert.equal(c.get('tcg-21').marketPriceFoil, 1.33, 'the pattern is still its own card')
}

// ── Same number, different Pokémon: never linked (Nintendo promos #35) ──
{
  const out = build({
    ghSets: [ghSet('np', 'Nintendo Black Star Promos')],
    ghCards: [ghCard('np', 35, 'Pikachu δ')],
    groups: [group(12, 'Nintendo Promos')],
    rows: [row(12, 'Ivysaur - 35/100 (Prerelease)', '35/100', '20', 'Normal', { productId: 12 })],
  })
  assert.deepEqual(byId(out).get('np-35').variantPrices, {})
  assert.equal(out.report.numberOnlyRejected.length, 1)
}

// ── Promo numbering drift: GitHub's #105 is TCGplayer's #125 — linked by unique name instead ──
{
  const out = build({
    ghSets: [ghSet('svp', 'Scarlet & Violet Black Star Promos')],
    ghCards: [ghCard('svp', 105, 'Armarouge ex'), ghCard('svp', 1, 'Sprigatito')],
    groups: [group(15, 'SV: Scarlet & Violet Promo Cards', { abbreviation: 'SVP' })],
    rows: [
      row(15, 'Sprigatito - 001', '001', '1', 'Holofoil', { productId: 13 }),
      row(15, 'Armarouge ex - 125', '125', '4.5', 'Holofoil', { productId: 14 }),
      row(15, 'Mew ex - 105', '105', '9', 'Holofoil', { productId: 15 }),
    ],
  })
  const c = byId(out)
  assert.equal(c.get('svp-105').marketPriceFoil, 4.5)
  assert.ok(!c.has('tcg-14'), 'not also a new card')
  assert.equal(c.get('tcg-15').name, 'Mew ex')
}

// ── A GitHub card TCGplayer files in a promo group (Best of Game in "Best of Promos") ──
{
  const out = build({
    ghSets: [ghSet('bp', 'Best of Game')],
    ghCards: [ghCard('bp', 1, 'Electabuzz', 'Best of Game')],
    groups: [group(16, 'Best of Promos')],
    rows: [
      row(16, 'Electabuzz - 1', '001/009', '12', 'Normal', { productId: 16 }),
      row(16, 'Electabuzz - 1 [Winner]', '001/009', '80', 'Normal', { productId: 17 }),
    ],
  })
  const c = byId(out)
  assert.equal(c.get('bp-1').marketPrice, 12)
  assert.ok(!c.has('tcg-16'))
  assert.equal(c.get('tcg-17')._review, true, 'the Winner stamp is a promo for Needs Review')
}

// ── A new numbered set GitHub doesn't have (Delta Reign) — added whole, never reviewed ──
const deltaRows = Array.from({ length: 25 }, (_, i) => row(24831, `Card ${i + 1} - ${String(i + 1).padStart(3, '0')}/103`, `${String(i + 1).padStart(3, '0')}/103`, '0.25', 'Normal', { productId: 5000 + i }))
{
  const groups = [group(24831, 'ME06: Delta Reign', { publishedOn: '2026-11-06T00:00:00' })]
  const out = build({ ghSets: [ghSet('me5', 'Pitch Black', { series: 'Mega Evolution' })], ghCards: [], groups, rows: deltaRows })
  const set = out.sets.find((s) => s.id === 'tcg-24831')
  assert.equal(set.name, 'Delta Reign')
  assert.equal(set.series, 'Mega Evolution')
  assert.equal(set.tcgplayerGroupId, 24831)
  assert.equal(out.placements.length, 0)
  assert.equal(out.cards.filter((c) => c.set === 'tcg-24831').length, 25)
  assert.ok(out.cards.every((c) => !c._review))
  assert.ok(isNumberedSet(groups[0], productsFromRows(deltaRows)))
  assert.ok(!isNumberedSet(group(1, 'Prize Pack Series Cards'), productsFromRows(deltaRows)), 'promo groups never count as a set')

  // …then GitHub catches up (me6, same name): ours stays, GitHub's set is left out — no duplicate
  const later = build({
    ghSets: [ghSet('me5', 'Pitch Black'), ghSet('me6', 'Delta Reign', { series: 'Mega Evolution' })],
    ghCards: Array.from({ length: 25 }, (_, i) => ghCard('me6', i + 1, `Card ${i + 1}`, 'Delta Reign')),
    groups, rows: deltaRows, previousSets: [ghSet('me5', 'Pitch Black'), set],
  })
  assert.ok(later.cards.every((c) => c.set !== 'me6'), 'no me6 cards')
  assert.ok(!later.sets.some((s) => s.id === 'me6'))
  assert.equal(later.cards.filter((c) => c.set === 'tcg-24831').length, 25)
  assert.deepEqual(later.report.shadowedGithubSets, ['me6'])
}

// ── GitHub's file for a set failed to download: its TCGplayer products are NOT built as new cards ──
{
  const out = build({
    ghSets: [ghSet('sv7', 'Stellar Crown')], ghCards: [],
    groups: [group(20, 'SV07: Stellar Crown')],
    rows: Array.from({ length: 30 }, (_, i) => row(20, `Card ${i}`, `${i + 1}/142`, '1')),
    unavailableSetIds: new Set(['sv7']),
  })
  assert.equal(out.cards.length, 0)
  assert.equal(out.report.skippedGroups.length, 1)
}

// ── A group's CSV failed: that set's GitHub cards are left out (keep today's prices, not $0) ──
{
  const out = build({
    ghSets: [ghSet('sv7', 'Stellar Crown')], ghCards: [ghCard('sv7', 1, 'Bulbasaur')],
    groups: [group(20, 'SV07: Stellar Crown')], rows: [],
    failedGroupIds: new Set([20]),
  })
  assert.equal(out.cards.length, 0)
  assert.deepEqual(out.report.stalePriceSets, ['sv7'])
}

// ── Base Set (Shadowless) only prices editions — never makes cards ──
{
  const out = build({
    ghSets: [ghSet('base1', 'Base')], ghCards: [ghCard('base1', 4, 'Charizard', 'Base')],
    groups: [group(30, 'Base Set'), group(31, 'Base Set (Shadowless)')],
    rows: [
      row(30, 'Charizard', '004/102', '400', 'Holofoil', { productId: 40 }),
      row(31, 'Charizard', '004/102', '9000', '1st Edition Holofoil', { productId: 41 }),
      row(31, 'Charizard', '004/102', '1500', 'Unlimited Holofoil', { productId: 41 }),
    ],
  })
  const c = byId(out)
  assert.deepEqual(c.get('base1-4').variantPrices, { 'unlimited:holofoil': 400, '1st:holofoil': 9000, 'shadowless:holofoil': 1500 })
  assert.ok(!c.has('tcg-41'))
}

// ── Wizards promo Pikachu (1): the plain card beats the misprint ──
{
  const out = build({
    ghSets: [ghSet('basep', 'Wizards Black Star Promos')], ghCards: [ghCard('basep', 1, 'Pikachu')],
    groups: [group(1418, 'WoTC Promo')],
    rows: [
      row(1418, 'Pikachu (1) (Misprint)', '01/53', '', '', { productId: 88065 }),
      row(1418, 'Pikachu (1)', '01/53', '42.76', 'Normal', { productId: 121772 }),
    ],
  })
  const c = byId(out)
  assert.equal(c.get('basep-1').marketPrice, 42.76)
  assert.equal(c.get('tcg-88065').name, 'Pikachu (Misprint)')
}

// ── GitHub cards sharing a number: the one the catalog shows keeps the id ──
{
  const cards = [
    { id: 'me55c-11', _ghId: 'me55c-11', name: 'Metagross' },
    { id: 'me55c-11', _ghId: 'me55c-11g', name: 'Genesect-EX' },
    { id: 'cel25c-15', _ghId: 'cel25c-15_A1', name: 'Venusaur' },
    { id: 'cel25c-15', _ghId: 'cel25c-15_A3', name: "Rocket's Zapdos" },
    { id: 'sv1-1', _ghId: 'sv1-1', name: 'Pineco' },
  ]
  assert.deepEqual(collidingIds(cards), ['me55c-11', 'cel25c-15'])
  resolveIdCollisions(cards, new Map([['me55c-11', 'Genesect-EX'], ['cel25c-15', "Rocket's Zapdos"]]))
  assert.deepEqual(cards.map((c) => c.id), ['me55c-11_metagross', 'me55c-11', 'cel25c-15_A1', 'cel25c-15', 'sv1-1'])
  assert.ok(cards.every((c) => !('_ghId' in c)))
}

// ── A group no name rule matches is matched by what's in it (no duplicate set) ──
{
  const ghCards = Array.from({ length: 10 }, (_, i) => ghCard('xy1', i + 1, `Mon ${i + 1}`, 'XY'))
  const out = build({
    ghSets: [ghSet('xy1', 'XY')], ghCards,
    groups: [group(50, 'Kalos Starter Set Renamed')],
    rows: ghCards.map((c, i) => row(50, `Mon ${i + 1}`, `${i + 1}/146`, '1', 'Normal', { productId: 6000 + i })),
  })
  assert.equal(out.report.contentMatched.length, 1)
  assert.ok(out.cards.every((c) => !c.id.startsWith('tcg-')))
}

// ── A group failed whose products price a GitHub card of ANOTHER set (pass C — Best of Game in
// "Best of Promos"): that card is left out (keeps today's prices), not written at $0 ──
{
  const out = build({
    ghSets: [ghSet('bp', 'Best of Game'), ghSet('sv7', 'Stellar Crown')],
    ghCards: [ghCard('bp', 1, 'Electabuzz', 'Best of Game'), ghCard('sv7', 1, 'Bulbasaur', 'Stellar Crown')],
    groups: [group(16, 'Best of Promos'), group(20, 'SV07: Stellar Crown')],
    rows: [row(20, 'Bulbasaur - 001/142', '001/142', '0.2', 'Normal', { productId: 21 })],
    failedGroupIds: new Set([16]),
  })
  const c = byId(out)
  assert.ok(!c.has('bp-1'), 'bp-1 keeps its current prices')
  assert.equal(c.get('sv7-1').marketPrice, 0.2)
  assert.deepEqual(out.report.stalePriceCards, ['bp-1'])
}

// ── A GitHub set file failed: a product in another group that could be one of its cards (pass C)
// is held back — never built as a permanent tcg- duplicate ──
{
  const out = build({
    ghSets: [ghSet('bp', 'Best of Game'), ghSet('sv7', 'Stellar Crown')],
    ghCards: [ghCard('sv7', 1, 'Bulbasaur', 'Stellar Crown')], // bp's file failed
    groups: [group(16, 'Best of Promos'), group(20, 'SV07: Stellar Crown')],
    rows: [
      row(16, 'Electabuzz - 1', '001/009', '12', 'Normal', { productId: 16 }),
      row(20, 'Bulbasaur - 001/142', '001/142', '0.2', 'Normal', { productId: 21 }),
    ],
    unavailableSetIds: new Set(['bp']),
  })
  const c = byId(out)
  assert.ok(!c.has('tcg-16'), 'no tcg- duplicate of bp-1')
  assert.equal(c.get('sv7-1').marketPrice, 0.2, 'linked cards still priced')
  assert.deepEqual(out.report.heldBackProducts.map((x) => x.product), [16])
}

// ── A tcg- / jp- product with no price today keeps its last price (when the caller passes the
// catalog's current cards) ──
{
  const rows = [
    row(16, 'Electabuzz - 1', '001/009', '12', 'Normal', { productId: 16 }),
    row(16, 'Electabuzz - 1 [Winner]', '001/009', '', 'Normal', { productId: 17 }),
  ]
  const args = { ghSets: [ghSet('bp', 'Best of Game')], ghCards: [ghCard('bp', 1, 'Electabuzz', 'Best of Game')], groups: [group(16, 'Best of Promos')], rows }
  assert.equal(byId(build(args)).get('tcg-17').marketPrice, 0, 'no existing card: nothing to keep')
  const old = { id: 'tcg-17', marketPrice: 80, marketPriceFoil: 0, lowPriceNM: 70, lowPriceNMFoil: 0, variantPrices: { 'unlimited:normal': 80 } }
  const kept = byId(build({ ...args, existing: new Map([['tcg-17', old]]) })).get('tcg-17')
  assert.equal(kept.marketPrice, 80)
  assert.equal(kept.lowPriceNM, 70)
  assert.deepEqual(kept.variantPrices, { 'unlimited:normal': 80 })
  // priced today: today's price wins
  const priced = rows.map((r) => (r.productId === '17' ? { ...r, marketPrice: '90' } : r))
  assert.equal(byId(build({ ...args, rows: priced, existing: new Map([['tcg-17', old]]) })).get('tcg-17').marketPrice, 90)

  const jpRows = [{ productId: '5', name: 'Pikachu', extNumber: '001/100', extRarity: 'C', subTypeName: 'Normal', marketPrice: '', lowPrice: '' }]
  const jpOld = { marketPrice: 3, marketPriceFoil: 0, lowPriceNM: 2, lowPriceNMFoil: 0, variantPrices: { 'unlimited:normal': 3 } }
  assert.equal(jpCard({ groupId: 9, name: 'SV1' }, jpRows).marketPrice, 0)
  assert.equal(jpCard({ groupId: 9, name: 'SV1' }, jpRows, jpOld).marketPrice, 3)
  assert.equal(jpCard({ groupId: 9, name: 'SV1' }, [{ ...jpRows[0], marketPrice: '4' }], jpOld).marketPrice, 4)
}

console.log('pokemon-tcgplayer: all tests passed')
