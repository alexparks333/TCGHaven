// npm run test:kayou-mlp — the Kayou My Little Pony catalog planner (kayou-mlp.mjs), on small
// hand-made pages shaped like Kayou's (no copies of Kayou's pages in the repo).
import assert from 'node:assert/strict'
import { cleanCode, cardIdOf, numberOf, cleanRarity, monthToDate, setCodeOf, setInfoOf, parseSeriesPage, seriesIdsOf, buildMlpCatalog, MLP_IP_ID,
  tcgKey, feKey, pcCardOf, pcNameOf, matchPriceCharting } from './kayou-mlp.mjs'

// ── Codes ──
assert.deepEqual(cleanCode('BP01-RR02'), { code: 'BP01-RR02', shining: false, parallel: false })
assert.deepEqual(cleanCode('※BP02-SPR26'), { code: 'BP02-SPR26', shining: true, parallel: false })
assert.deepEqual(cleanCode('※RR_※BP03-RR01'), { code: 'BP03-RR01', shining: true, parallel: false }, 'a stray prefix before "_"')
assert.deepEqual(cleanCode('FME03-◇N-020L1'), { code: 'FME03-N-020L1', shining: false, parallel: true })
assert.equal(cleanCode('FME-01-CR-001L5').code, 'FME01-CR-001L5', 'the extra hyphen')
assert.equal(cardIdOf('BP01-RR02'), 'mlp-bp01-rr02')
assert.equal(cardIdOf('※BP01-RR02'), 'mlp-bp01-rr02-s', 'Shining is its own card')
assert.equal(cardIdOf('FME03-◇N-020L1'), 'mlp-fme03-n-020l1-p', 'a parallel is its own card')
assert.equal(cardIdOf('MLPME04-SR-001L2', 'FME04'), 'mlp-fme04-mlpme04-sr-001l2', 'another set’s code carries the set it came in')
assert.equal(numberOf('MLPME03-R-060L1'), 'MLPME03-R-060')
assert.equal(numberOf('BP01-CR12'), 'BP01-CR12')
assert.equal(cleanRarity('※SPR'), 'SPR※')
assert.equal(cleanRarity('SPR※'), 'SPR※')
assert.equal(cleanRarity('◇ZR'), '◇ZR')
assert.equal(monthToDate('March 2026'), '2026-03-01')
assert.equal(monthToDate(''), '')
assert.equal(setCodeOf([{ idCode: 'TK-01' }, { idCode: 'BP04-C01' }, { idCode: '※BP04-RR01' }]), 'BP04', 'tokens don’t name the set')

// ── Set names and groups ──
assert.deepEqual(setInfoOf({ line: 'Trading Card Game', typeName: 'Booster Pack', title: 'Fantasy Wonderland' }), { name: 'Fantasy Wonderland', setType: 'booster', line: 'tcg' })
assert.deepEqual(setInfoOf({ line: 'Trading Card Game', typeName: 'Friendships Begin', title: 'Rarity' }), { name: 'Friendships Begin: Rarity', setType: 'starter', line: 'tcg' })
assert.deepEqual(setInfoOf({ line: 'Friendship Eternal Cards', typeName: 'Moon Edition', title: 'Series 4' }), { name: 'Moon Edition Series 4', setType: 'moon', line: 'fe' })
assert.equal(setInfoOf({ line: 'Friendship Eternal Cards', typeName: 'Fun Moments Edition', title: 'Series 1' }).setType, 'fun')

// ── Reading a page (Next.js flight chunks) ──
const flight = (obj) => `<script>self.__next_f.push([1,${JSON.stringify(obj)}])</script>`
const page = ({ id, title, typeName, line, release = 'March 2026', ipId = MLP_IP_ID, cards }) => flight(
  `5:["$","$L12",null,{"detail":{"id":"${id}","ipId":"${ipId}","title":"${title}","seriesTypeName":"${typeName}","seriesTypeDescription":"${line}",` +
  `"productSpecs":[{"label":"Model","value":"MLP-X"},{"label":"Release Date","value":"${release}"}]},"cards":[` +
  cards.map(([idCode, name, rarity], i) => JSON.stringify({ id: `merch-${id}${i}`, name, rarity, image: `https://img/${id}/${i}.png`, idCode, sortOrder: i + 1 })).join(',') + ']}]')
const bp01 = parseSeriesPage(page({ id: 'series-aaaaaaaa', title: 'Fantasy Wonderland', typeName: 'Booster Pack', line: 'Trading Card Game', cards: [
  ['BP01-RR02', 'Fluttershy', 'RR'], ['※BP01-RR02', 'Fluttershy', 'RR※'], ['BP01-C01', 'Apple', 'C']] }))
assert.equal(bp01.series.title, 'Fantasy Wonderland')
assert.equal(bp01.series.releaseDate, '2026-03-01')
assert.equal(bp01.cards.length, 3)
const bp02 = parseSeriesPage(page({ id: 'series-bbbbbbbb', title: 'Discord!!!', typeName: 'Booster Pack', line: 'Trading Card Game', release: '', cards: [
  ['BP02-C01', '', 'C'], ['※BP01-RR02', '', 'GR※']] }))
const deckA = parseSeriesPage(page({ id: 'series-cccccccc', title: 'Twilight Sparkle', typeName: 'Friendships Begin', line: 'Trading Card Game', cards: [
  ['SD01A-C01', 'Book', 'C'], ['SD01-ER01', 'Golden Oak Library', 'ER']] }))
const bonus = parseSeriesPage(page({ id: 'series-dddddddd', title: 'Bonus Pack', typeName: 'Friendships Begin', line: 'Trading Card Game', cards: [
  ['SD01-ER01', 'Golden Oak Library', 'ER'], ['SD01-ER03', 'Sugarcube Corner', 'ER']] }))
const deckE = parseSeriesPage(page({ id: 'series-eeeeeeee', title: 'Rainbow Dash', typeName: 'Friendships Begin', line: 'Trading Card Game', cards: [
  ['SD01E-C01', 'Cloud', 'C'], ['SD01-ER03', 'Cloudominium', 'ER']] }))
const moon4 = parseSeriesPage(page({ id: 'series-ffffffff', title: 'Series 4', typeName: 'Moon Edition', line: 'Friendship Eternal Cards', release: 'October 2026', cards: [
  ['MLPME04-SR-001L2', 'Twilight Sparkle', 'SR'], ['MLPME04-◇ZR-001L5', 'Princess Chaos', '◇ZR']] }))
const fun4 = parseSeriesPage(page({ id: 'series-gggggggg', title: 'Series 4', typeName: 'Fun Moments Edition', line: 'Friendship Eternal Cards', cards: [
  ['FME04-N-001L1', 'Party', 'N'], ['FME04-N-002L1', 'Picnic', 'N'], ['MLPME04-SR-001L2', 'Twilight Sparkle', 'SR']] }))
const other = parseSeriesPage(page({ id: 'series-hhhhhhhh', title: 'Zombie', typeName: 'Booster', line: 'Trading Card Game', ipId: 'ip-other000', cards: [['X-1', 'Zed', 'C']] }))
assert.deepEqual(seriesIdsOf(flight('{"id":"series-aaaaaaaa"},{"id":"series-bbbbbbbb"},"series-aaaaaaaa"')), ['series-aaaaaaaa', 'series-bbbbbbbb'])

// ── The catalog ──
const { cards, sets, report } = buildMlpCatalog([bp02, fun4, bp01, deckA, bonus, deckE, moon4, other])
const byId = new Map(cards.map((c) => [c.id, c]))
assert.equal(report.pages, 7, 'other brands skipped')
assert.equal(sets.length, 7)
assert.equal(sets.find((s) => s.code === 'BP02').releaseDate, '2026-06-01', 'fallback month')
assert.equal(byId.get('mlp-bp01-rr02-s').variant, 'Shining')
assert.equal(byId.get('mlp-bp01-rr02-s').rarity, 'RR※')
assert.equal(byId.get('mlp-bp01-rr02-s').number, 'BP01-RR02')
// A shared starter-deck land is one card, in the set its code names (the bonus pack), whichever page came first
assert.equal(byId.get('mlp-sd01-er01').set, 'SD01')
assert.equal(cards.filter((c) => c.name === 'Golden Oak Library').length, 1)
assert.equal(report.sharedTcgCards, 1)
// The same code on a different card is its own card
assert.equal(byId.get('mlp-sd01-er03').name, 'Sugarcube Corner')
assert.equal(byId.get('mlp-sd01e-sd01-er03').name, 'Cloudominium')
assert.equal(byId.get('mlp-sd01e-sd01-er03').set, 'SD01E')
// Nameless records show under their code, flagged — and a nameless card with another set's code is never merged
assert.equal(byId.get('mlp-bp02-c01').name, 'BP02-C01')
assert.equal(byId.get('mlp-bp02-c01').needsName, true)
assert.equal(byId.get('mlp-bp02-bp01-rr02-s').set, 'BP02')
// Friendship Eternal: another edition's code is a different printing
assert.equal(byId.get('mlp-mlpme04-sr-001l2').set, 'MLPME04')
assert.equal(byId.get('mlp-fme04-mlpme04-sr-001l2').set, 'FME04')
assert.equal(byId.get('mlp-mlpme04-zr-001l5-p').variant, 'Parallel')
assert.deepEqual(report.duplicates, [])
for (const c of cards) assert.match(c.id, /^mlp-[a-z0-9-]+$/, `id ${c.id}`)

// An existing card keeps what collectors see; a placeholder name gives way to Kayou's real one
const existing = new Map([
  ['mlp-bp01-c01', { name: 'Apple (renamed by staff)', number: 'BP01-C01', set: 'BP01', setName: 'Fantasy Wonderland', rarity: 'C', imageUrl: 'https://img/old.png' }],
  ['mlp-bp01-rr02', { name: 'BP01-RR02', needsName: true, number: 'BP01-RR02', set: 'BP01', setName: 'Fantasy Wonderland', rarity: 'RR', imageUrl: '' }],
])
const again = new Map(buildMlpCatalog([bp01], { existing }).cards.map((c) => [c.id, c]))
assert.equal(again.get('mlp-bp01-c01').name, 'Apple (renamed by staff)')
assert.equal(again.get('mlp-bp01-c01').imageUrl, 'https://img/old.png')
assert.equal(again.get('mlp-bp01-rr02').name, 'Fluttershy', 'the real name replaces the placeholder')
assert.equal(again.get('mlp-bp01-rr02').needsName, false)
assert.equal(again.get('mlp-bp01-rr02').imageUrl, 'https://img/series-aaaaaaaa/0.png', 'a missing picture is filled in')

// ── PriceCharting ──
assert.equal(tcgKey('SD01D-SPR03'), 'SD01D-SPR3')
assert.equal(tcgKey('*BP04-RR04'), 'BP4-RR4', 'zeros dropped on both sides alike')
assert.equal(tcgKey('TK-07'), 'TK-7')
assert.equal(tcgKey('SD01-ER09', 'day'), 'SD1-ER9-DAY')
assert.equal(tcgKey('SD01-ER09-DAY'), 'SD1-ER9-DAY', 'our Day/Night numbers carry the version already')
assert.equal(feKey('LSR-9'), 'LSR-9')
assert.equal(feKey('MLPME02-LSR-009'), 'LSR-9')
assert.equal(feKey('MLPME04-◇ZR-001L5'), '◇ZR-1')
assert.deepEqual(pcCardOf('Applejack #*BP04-RR04'), { number: 'BP04-RR04', shining: true, version: '', tag: '' })
assert.equal(pcCardOf('Applejack [Shining] #BP02-CR10').shining, true)
assert.equal(pcCardOf('Found Scroll [Full Art] #BP01-SPR21').shining, true, 'Fantasy Wonderland calls its Shining events Full Art')
assert.equal(pcCardOf('Ponyville Street [Day] #SD01-ER09').version, 'day')
assert.equal(pcNameOf('Rainbow Dash Fan Club [Shining Sapphire Rare] #BP02-SPR16'), 'Rainbow Dash Fan Club')
{
  const ours = [
    { id: 'mlp-bp04-rr04', set: 'BP04', number: 'BP04-RR04', name: 'Applejack' },
    { id: 'mlp-bp04-rr04-s', set: 'BP04', number: 'BP04-RR04', name: 'Applejack', variant: 'Shining' },
    { id: 'mlp-sd01-er09', set: 'SD01', number: 'SD01-ER09', name: 'Ponyville Street' },
    { id: 'mlp-sd01-er09-day-s', set: 'SD01', number: 'SD01-ER09-DAY', name: 'Ponyville Street', variant: 'Shining' },
    { id: 'mlp-tk-07', set: 'BP04', number: 'TK-07', name: "Rarity's Present" },
    { id: 'mlp-bp02-cr10-s', set: 'BP02', number: 'BP02-CR10', name: 'BP02-CR10', variant: 'Shining', needsName: true },
    { id: 'mlp-sd01-er03', set: 'SD01', number: 'SD01-ER03', name: 'Sugarcube Corner' },
    { id: 'mlp-sd01e-sd01-er03', set: 'SD01E', number: 'SD01-ER03', name: 'Cloudominium' },
    { id: 'mlp-mlpme02-lsr-009l4', set: 'MLPME02', number: 'MLPME02-LSR-009', name: 'Apple Bloom' },
    { id: 'mlp-mlpme04-zr-001l5', set: 'MLPME04', number: 'MLPME04-ZR-001', name: 'Pinkie Pie' },
    { id: 'mlp-mlpme04-zr-001l5-p', set: 'MLPME04', number: 'MLPME04-ZR-001', name: 'Pinkie Pie', variant: 'Parallel' },
    { id: 'mlp-fme04-mlpme04-sr-001l2', set: 'FME04', number: 'MLPME04-SR-001', name: 'Twilight Sparkle' },
  ]
  const row = (id, con, name, price = '$5.00') => ({ id, 'console-name': con, 'product-name': name, 'loose-price': price })
  const rows = [
    row('1', 'My Little Pony: Warm Hearth', 'Applejack #BP04-RR04'),
    row('2', 'My Little Pony: Warm Hearth', 'Applejack #*BP04-RR04', '$120.00'),
    row('3', 'My Little Pony: Friendships Begin', 'Ponyville Street [Day] #SD01-ER09'),
    row('4', 'My Little Pony: Warm Hearth', "Rarity's Present #TK-07"),
    row('5', 'My Little Pony: Token Cards', "Rarity's Gift #TK-07"),
    row('6', 'My Little Pony: Discord Edition', 'Applejack [Shining] #BP02-CR10', '$41.00'),
    row('7', 'My Little Pony: Rainbow Dash Deck', 'Cloudominium #SD01-ER03'),
    row('8', '2025 Kayou My Little Pony Friendship Eternal Moon Edition Series 2', 'Apple Bloom #LSR-9'),
    row('9', '2026 Kayou My Little Pony Friendship Eternal Moon Edition Series 4', 'Pinkie Pie #MLPME04-ZR-001L5'),
    row('10', '2026 Kayou My Little Pony Friendship Eternal Moon Edition Series 4', 'Pinkie Pie #MLPME04-◇ZR-001L5', '$124.60'),
    row('11', 'My Little Pony: Nightmare Night', 'Unknown Card #BP03-C99'),
    row('12', 'One Piece: Romance Dawn', 'Luffy #OP01-001'),
    row('13', 'My Little Pony: Warm Hearth', 'Applejack (second listing) #BP04-RR04'),
  ]
  const { links, names, report } = matchPriceCharting(ours, rows)
  assert.equal(links['mlp-bp04-rr04-s'], '2', 'the * row is the Shining card')
  assert.equal(links['mlp-bp04-rr04'], undefined, 'a card two rows claim is left out')
  assert.equal(links['mlp-sd01-er09-day-s'], '3', 'a Day version matches our only Day card')
  assert.equal(links['mlp-tk-07'], '4', 'PriceCharting’s Gift tokens never claim our Present')
  assert.equal(links['mlp-bp02-cr10-s'], '6')
  assert.equal(names['mlp-bp02-cr10-s'], 'Applejack', 'PriceCharting names a card Kayou left nameless')
  assert.equal(links['mlp-sd01e-sd01-er03'], '7', 'a clashing code: the card from PriceCharting’s own set')
  assert.equal(links['mlp-mlpme02-lsr-009l4'], '8')
  assert.equal(links['mlp-mlpme04-zr-001l5'], '9')
  assert.equal(links['mlp-mlpme04-zr-001l5-p'], '10', 'the ◇ parallel')
  assert.equal(Object.values(links).includes('12'), false, 'other games ignored')
  assert.equal(links['mlp-fme04-mlpme04-sr-001l2'], undefined)
  assert.ok(report.noCard >= 1)
  // …and a nameless card takes PriceCharting's name in the catalog build
  const named = buildMlpCatalog([bp02], { names: { 'mlp-bp02-c01': 'Party Cannon' } }).cards.find((c) => c.id === 'mlp-bp02-c01')
  assert.equal(named.name, 'Party Cannon')
  assert.equal(named.needsName, true, 'still waiting for Kayou’s own name')
}

console.log('kayou-mlp: all tests passed')
