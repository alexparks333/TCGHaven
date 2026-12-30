// Offline tests for the card scanner's matching — `npm run test:scan`.
// Fixtures are real catalog cards (trimmed); the OCR lines are what each card prints, laid out
// where it prints it. lib/scan/scanMatch.ts reads them, lib/scan/decide.ts makes the final call.
import assert from 'node:assert/strict'
import { readClues, matchScan, numKey, nameScore, fold, onePiecePrintedCode, printedName, readSlabLabel, sanitizeCert, ygoKey, type OcrLine, type ScanCatalog } from './scanMatch.ts'
import { decide, trayVerdict } from './decide.ts'

const L = (text: string, y: number, h = 0.03): OcrLine => ({ text, x: 0.05, y, w: 0.6, h })

const pokemon: ScanCatalog = {
  key: 'pokemon',
  cards: [
    { id: 'sv1-199', name: 'Tarountula', number: '199', set: 'sv1' },
    { id: 'sv3-199', name: 'Ninetales', number: '199', set: 'sv3' },
    { id: 'sv3pt5-199', name: 'Charizard ex', number: '199', set: 'sv3pt5' },
    { id: 'sv3pt5-6', name: 'Charizard ex', number: '6', set: 'sv3pt5' },
    { id: 'sv3-125', name: 'Charizard ex', number: '125', set: 'sv3' },
    { id: 'swsh11-5', name: 'Parasect', number: '5', set: 'swsh11' },
    { id: 'swsh11tg-TG05', name: 'Pikachu', number: 'TG05', set: 'swsh11tg' },
    { id: 'swsh10tg-TG05', name: 'Gardevoir', number: 'TG05', set: 'swsh10tg' },
    { id: 'swshp-SWSH123', name: 'Galarian Articuno', number: 'SWSH123', set: 'swshp' },
    { id: 'ex10-B', name: 'Unown', number: 'B', set: 'ex10' },
    { id: 'ex10-G', name: 'Unown', number: 'G', set: 'ex10' },
    { id: 'dp1-66', name: 'Unown [B]', number: '66', set: 'dp1' },
    { id: 'ex10-8', name: 'Swellow', number: '8', set: 'ex10' },
    { id: 'neo4-57', name: 'Unown [C]', number: '57', set: 'neo4' },
    { id: 'dp4-57', name: 'Unown [G]', number: '57', set: 'dp4' },
  ],
  sets: [
    { id: 'sv1', name: 'Scarlet & Violet', total: 258 },
    { id: 'sv3', name: 'Obsidian Flames', total: 230 },
    { id: 'sv3pt5', name: '151', total: 207 },
    { id: 'swsh11', name: 'Lost Origin', total: 217 },
    { id: 'swsh11tg', name: 'Lost Origin Trainer Gallery', total: 30 },
    { id: 'swsh10tg', name: 'Astral Radiance Trainer Gallery', total: 30 },
    { id: 'swshp', name: 'SWSH Black Star Promos', total: 304 },
    { id: 'ex10', name: 'Unseen Forces', total: 115 },
    { id: 'dp1', name: 'Diamond & Pearl', total: 130 },
    { id: 'neo4', name: 'Neo Destiny', total: 113, printedTotal: 105 },   // 105 printed + 8 secret (Shining)
    { id: 'dp4', name: 'Great Encounters', total: 106 },
  ],
}
const pokemonJp: ScanCatalog = {
  key: 'pokemon-jp',
  cards: [
    { id: 'jp-565756', name: 'Pansage', number: '001', set: 'jp-23610', setName: 'SV4K: Ancient Roar' },
    { id: 'jp-1', name: 'Pikachu', number: '001', set: 'jp-9', setName: 'SV1: Scarlet ex' },
  ],
  sets: [{ id: 'jp-23610', name: 'SV4K: Ancient Roar', total: 95 }, { id: 'jp-9', name: 'SV1: Scarlet ex', total: 108 }],
}
const onepiece: ScanCatalog = {
  key: 'onepiece',
  cards: [
    { id: 'OP05-119', name: 'Monkey.D.Luffy', number: '119', set: 'OP05' },
    { id: 'OP05-119_p1', name: 'Monkey.D.Luffy', number: '119', set: 'OP05' },
    { id: 'OP05-119_p3', name: 'Monkey.D.Luffy', number: '119', set: 'PRB01' },
    { id: 'P-001', name: 'Monkey.D.Luffy', number: '001', set: 'P' },
    { id: 'tcg-412113', name: 'Monkey.D.Luffy', number: '001', set: 'ST01' },
    { id: 'OP01-001', name: 'Roronoa Zoro', number: '001', set: 'OP01' },
  ],
}
const lorcana: ScanCatalog = {
  key: 'lorcana',
  cards: [
    { id: 'crd_rapunzel', name: 'Rapunzel - Creative Captor', number: '143', set: '10' },
    { id: 'crd_tui', name: 'Chief Tui - Respected Leader', number: '143', set: '1' },
  ],
}
const riftbound: ScanCatalog = {
  key: 'riftbound',
  cards: [
    { id: 'ogn-048-298', name: 'Meditation', number: '48', setCode: 'OGN', publicCode: 'OGN-048/298' },
    { id: 'sfd-048-221', name: 'Stellacorn Herder', number: '48', setCode: 'SFD', publicCode: 'SFD-048/221' },
  ],
}
const mtg: ScanCatalog = {
  key: 'mtg',
  cards: [
    { id: 'blb-280', name: 'Forest', number: '280', set: 'blb' },
    { id: 'blb-281', name: 'Forest', number: '281', set: 'blb' },
    { id: 'm20-1', name: 'Aerial Assault', number: '1', set: 'm20' },
    { id: 'dmu-1', name: 'Archangel of Wrath', number: '1', set: 'dmu' },
  ],
}
const ALL = [pokemon, pokemonJp, onepiece, lorcana, riftbound, mtg]
const top = (lines: OcrLine[], cats = ALL) => matchScan(readClues(lines), cats)
const ids = (lines: OcrLine[]) => top(lines).map((c) => c.id)

// ── helpers ──
assert.equal(numKey('025'), '25')
assert.equal(numKey('TG05'), 'tg5')
assert.equal(numKey('SWSH123'), 'swsh123')
assert.equal(fold('Pokémon Café'), 'pokemon cafe')
assert.ok(nameScore('Charizard ex', new Set(['charizard', 'ex'])) === 1)
assert.ok(nameScore('Charizard ex', new Set(['charizrd', 'ex'])) > 0.85, 'one OCR slip still counts')
assert.equal(nameScore('Mew', new Set(['new'])), 0, 'short names need an exact read')
assert.equal(onePiecePrintedCode({ id: 'OP05-119_p3', name: '', number: '119', set: 'PRB01' }), 'OP05-119')
assert.equal(onePiecePrintedCode({ id: 'tcg-412113', name: '', number: '001', set: 'ST01' }), 'ST01-001')

// ── reading the card ──
{
  const c = readClues([L('Charizard ex HP 330', 0.04, 0.05), L('199/165 SIR', 0.93, 0.015)])
  assert.deepEqual(c.fractions, [{ pre: '', num: '199', suf: '', den: 165 }])
  assert.ok(c.pokemonWords)
  assert.equal(c.nameLines[0], 'Charizard ex')
}
{
  // OCR slips inside the number: O for 0, l for 1
  const c = readClues([L('Charizard ex', 0.04, 0.05), L('l99/l65', 0.93, 0.015)])
  assert.deepEqual(c.fractions.map((f) => `${f.num}/${f.den}`), ['199/165'])
}
{
  const c = readClues([L('SV4K 001/095', 0.93, 0.015)])
  assert.ok(c.bottomTokens.includes('SV4K'))
  assert.equal(c.fractions[0].num, '1', 'a set mark followed by a space is not part of the number')
}
assert.deepEqual(readClues([L('OP05-119 SEC', 0.92)]).opCodes, ['OP05-119'])
assert.deepEqual(readClues([L('0P05 - 119', 0.92)]).opCodes, [], 'a zero misread as O is not guessed at')
assert.deepEqual(readClues([L('P-001', 0.92)]).opCodes, ['P-001'])
assert.deepEqual(readClues([L('143/204 • EN • 10', 0.95)]).lorcanaSet, ['10'])
assert.deepEqual(readClues([L('BLB • EN', 0.95)]).mtgSets, ['blb'])

// ── Pokémon: the number picks the set, the name confirms ──
assert.equal(ids([L('Charizard ex HP 330', 0.04, 0.05), L('Weakness', 0.85), L('199/165', 0.93, 0.015)])[0], 'sv3pt5-199')
assert.equal(ids([L('Pikachu HP 60', 0.04, 0.05), L('TG05/TG30', 0.93, 0.015)])[0], 'swsh11tg-TG05', 'Trainer Gallery numbers')
assert.equal(ids([L('Galarian Articuno V', 0.04, 0.05), L('SWSH123', 0.93, 0.015)])[0], 'swshp-SWSH123', 'black-star promos')
// Number unreadable (glare): the name alone still finds every Charizard ex
{
  const r = top([L('Charizard ex HP 330', 0.04, 0.05), L('Retreat', 0.85)])
  assert.deepEqual(r.filter((c) => c.name === 'Charizard ex').length, 3)
}

// ── Pokémon Japanese: number + set mark ──
{
  const r = top([L('ヤナップ HP 70', 0.04, 0.05), L('SV4K 001/095', 0.93, 0.015)])
  assert.equal(r[0].id, 'jp-565756')
  assert.ok(r[0].score > r[1].score)
}

// ── Pokémon Japanese: the name translated (lib/scan/pokemonJaNames.ts) ──
assert.deepEqual(readClues([L('たね リザードンex HP330', 0.04, 0.05)]).jaNames, ['charizard ex'])
assert.deepEqual(readClues([L('ミュウツーGX', 0.04, 0.05)]).jaNames, ['mewtwo gx'], 'the longest name wins (Mewtwo, not Mew)')
assert.deepEqual(readClues([L('1進化 リザード', 0.04, 0.05), L('ヒトカゲから進化', 0.02, 0.02)]).jaNames, ['charmeleon'], '"evolves from" is not the name')
assert.deepEqual(readClues([L('アローラ ロコン', 0.04, 0.05)]).jaNames, ['alolan vulpix'])
assert.deepEqual(readClues([L('ﾋﾟｶﾁｭｳ', 0.04, 0.05)]).jaNames, ['pikachu'], 'half-width katakana')
assert.deepEqual(readClues([L('ピカチュウ', 0.6, 0.03)]).jaNames, [], 'a name low on the card (attack text) is not the card name')
{
  // The number's set total points at the wrong set; the translated name settles it
  const r = top([L('ピカチュウ HP 60', 0.04, 0.05), L('001/095', 0.93, 0.015), L('にげる', 0.85)])
  assert.equal(r[0].id, 'jp-1')
  // No number read at all: the translated name brings the card in
  assert.ok(top([L('ピカチュウ HP 60', 0.04, 0.05), L('にげる', 0.85)]).some((c) => c.id === 'jp-1'))
}

// ── One Piece: the code, reprints included ──
{
  const r = top([L('Monkey.D.Luffy', 0.82, 0.04), L('OP05-119', 0.9, 0.015)])
  const luffys = r.filter((c) => c.score === r[0].score).map((c) => c.id).sort()
  assert.deepEqual(luffys, ['OP05-119', 'OP05-119_p1', 'OP05-119_p3'], 'every printing of the code ties — the picture decides')
  assert.equal(ids([L('Monkey.D.Luffy', 0.82, 0.04), L('ST01-001', 0.9, 0.015)])[0], 'tcg-412113')
  assert.equal(ids([L('Monkey.D.Luffy', 0.82, 0.04), L('P-001', 0.9, 0.015)])[0], 'P-001')
}

// ── Lorcana: number + set number ──
assert.equal(ids([L('Rapunzel', 0.55, 0.04), L('Creative Captor', 0.6), L('143/204 • EN • 10', 0.95, 0.012)])[0], 'crd_rapunzel')
assert.equal(ids([L('Chief Tui', 0.55, 0.04), L('143/204 • EN • 1', 0.95, 0.012)])[0], 'crd_tui')

// ── Riftbound: set code + number/total ──
assert.equal(ids([L('Meditation', 0.55, 0.04), L('OGN • 048/298', 0.95, 0.012)])[0], 'ogn-048-298')
assert.equal(ids([L('SFD • 048/221', 0.95, 0.012)])[0], 'sfd-048-221', 'the total alone tells the sets apart')

// ── Magic: set code + collector number ──
assert.equal(ids([L('Forest', 0.04, 0.04), L('0281 L', 0.93, 0.012), L('BLB • EN', 0.955, 0.012)])[0], 'blb-281')
assert.equal(ids([L('Aerial Assault', 0.04, 0.04), L('001/280 C', 0.93, 0.012), L('M20 • EN', 0.955, 0.012)])[0], 'm20-1')

// ── What real OCR does (from Apple Vision runs on real card images) ──
{
  // A regulation mark glued to the number, an S read for a 5, a Cyrillic а in a set mark
  assert.ok(readClues([L('F091/086 AR', 0.93)]).fractions.some((f) => f.pre === '' && f.num === '91' && f.den === 86))
  assert.ok(readClues([L('F TG0S/TG30 *', 0.93)]).fractions.some((f) => f.pre === 'TG' && f.num === '5' && f.den === 30))
  assert.ok(readClues([L('Sv6а 034/064 U', 0.93)]).bottomTokens.includes('Sv6a'))
  assert.ok(readClues([L('SM 9b', 0.93)]).bottomTokens.includes('SM9b'))
  // One Piece: an O for a 0, the rarity glued on
  assert.deepEqual(readClues([L('OPO4-021 EE O', 0.92)]).opCodes, ['OP04-021'])
  assert.deepEqual(readClues([L('OP17-042E S', 0.92)]).opCodes, ['OP17-042'])
  // Japanese promos number against the promo series
  assert.deepEqual(readClues([L('C) 388/SM-P', 0.93)]).jpPromos, [{ num: '388', mark: 'sm-p' }])
  // Riftbound signatures
  assert.equal(readClues([L('UNL • 226*/219 •', 0.95)]).fractions[0].suf, '*')
}
assert.equal(printedName('Pumpkaboo (Pokemon League) [4th Place]'), 'Pumpkaboo')
assert.equal(printedName('Daybreak Ranger // Nightfall Predator'), 'Daybreak Ranger')
assert.equal(printedName('Mr.3(Galdino) (Alternate Art)'), 'Mr.3(Galdino)', "a name's own brackets stay")

// Stamped copies tie with the plain card on text (the stamp isn't a word) — never a silent pick
{
  const cat: ScanCatalog = {
    key: 'pokemon',
    cards: [
      { id: 'xy1-56', name: 'Pumpkaboo', number: '56', set: 'xy1' },
      { id: 'tcg-230930', name: 'Pumpkaboo (Pokemon League) [4th Place]', number: '56', set: 'xy1' },
    ],
    sets: [{ id: 'xy1', name: 'XY', total: 146 }],
  }
  const r = top([L('Pumpkaboo HP 60', 0.04, 0.05), L('056/146', 0.93, 0.015)], [cat])
  assert.equal(r[0].score, r[1].score)
}
// Riftbound reprints in their own sets print the original code — a close second, not dropped
{
  const cat: ScanCatalog = {
    key: 'riftbound',
    cards: [
      { id: 'sfd-193-221', name: 'Jax, Grandmaster At Arms', number: '193', setCode: 'SFD', publicCode: 'SFD-193/221' },
      { id: 'mtl-684988', name: 'Jax, Grandmaster At Arms (Best Of)', number: '193', setCode: 'MTL', publicCode: 'MTL-193/221' },
    ],
  }
  const r = top([L('Jax', 0.55, 0.04), L('Grandmaster At Arms', 0.6), L('SFD • 193/221', 0.95, 0.012)], [cat])
  assert.equal(r[0].id, 'sfd-193-221')
  assert.ok(r[1].id === 'mtl-684988' && r[0].score - r[1].score < 10, 'the reprint stays close enough that a matching picture means asking')
}
// Found by a name many printings share: only the picture can settle it — a near-exact match
// clearly ahead of the other printings is added; printings that look alike are asked about
{
  const r = top([L('Forest', 0.04, 0.04)], [mtg])
  assert.ok(r.length === 2 && r.every((c) => !c.exact))
  const cands = r.map((c) => ({ key: c.id, score: c.score, exact: c.exact }))
  assert.equal(decide(cands, [0.05, 0.6]).status, 'matched')
  assert.equal(decide(cands, [0.05, 0.07]).status, 'pick')
  assert.equal(decide(cands).status, 'pick')
}
// Japanese promo: number against its promo series
{
  const cat: ScanCatalog = {
    key: 'pokemon-jp',
    cards: [{ id: 'jp-598465', name: 'Rainbow Flower', number: '388', set: 'jp-23881' }, { id: 'jp-x', name: 'Other', number: '388', set: 'jp-1' }],
    sets: [{ id: 'jp-23881', name: 'SM-P: Sun & Moon Promos', total: 413 }, { id: 'jp-1', name: 'S1: Sword', total: 400 }],
  }
  assert.equal(top([L('レインボーフラワー', 0.04, 0.05), L('C) 388/SM-P', 0.93, 0.015)], [cat])[0].id, 'jp-598465')
}

// ── Graded slabs: the label names the card (a real PSA 9 Mew VMAX, read on an iPhone 17 Pro Max) ──
{
  const at = (text: string, x: number, y: number): OcrLine => ({ text, x, y, w: 0.3, h: 0.025 })
  const slabLines = [
    at('2022 POKEMON SWSH', 0.05, 0.02), at('FA/MEW VMAX', 0.05, 0.05), at('LOST ORIGIN', 0.05, 0.08),
    at('#TG30', 0.8, 0.02), at('MINT', 0.82, 0.05), at('9', 0.86, 0.08), at('140713476', 0.72, 0.11),
    at('Gross Fusion Strike', 0.3, 0.7), at('E TGЗОЛTGВО *', 0.1, 0.95),  // the card's own number, garbled by the plastic
  ]
  const label = readSlabLabel(slabLines)
  assert.deepEqual({ ...label, text: undefined }, { company: 'PSA', grade: '9', cert: '140713476', number: 'TG30', game: 'pokemon', text: undefined })
  const cat: ScanCatalog = {
    key: 'pokemon',
    cards: [
      { id: 'swsh11tg-TG30', name: 'Mew VMAX', number: 'TG30', set: 'swsh11tg', setName: 'Lost Origin Trainer Gallery' },
      { id: 'swsh12tg-TG30', name: 'Duraludon VMAX', number: 'TG30', set: 'swsh12tg', setName: 'Silver Tempest Trainer Gallery' },
    ],
    sets: [{ id: 'swsh11tg', name: 'Lost Origin Trainer Gallery', total: 30 }, { id: 'swsh12tg', name: 'Silver Tempest Trainer Gallery', total: 30 }],
  }
  const r = top(slabLines, [cat])
  assert.equal(r[0].id, 'swsh11tg-TG30')
  assert.ok(r[0].score - r[1].score >= 20)
  // An ordinary card is never mistaken for a slab
  assert.equal(readSlabLabel([at('Charizard ex', 0.05, 0.04), at('HP 330', 0.8, 0.04), at('199/165', 0.05, 0.93)]), null)
}

// Riftbound promo mark: "UNL • 156/219 • P" (a real Loyal Poro Nexus promo, read on the phone)
{
  const cat: ScanCatalog = {
    key: 'riftbound',
    cards: [
      { id: 'unl-156-219', name: 'Loyal Poro', number: '156', setCode: 'UNL', setName: 'Unleashed', publicCode: 'UNL-156/219' },
      { id: 'tcg-1', name: 'Loyal Poro (Nexus Promo)', number: '156', setCode: 'UNLN', setName: 'Unleashed Nexus', publicCode: 'UNL-156/219' },
    ],
  }
  const r = top([L('Loyal Poro', 0.5, 0.04), L('UNL • 156/219 • P', 0.95, 0.012)], [cat])
  assert.equal(r[0].id, 'tcg-1')
  assert.equal(top([L('Loyal Poro', 0.5, 0.04), L('UNL • 156/219 • U', 0.95, 0.012)], [cat])[0].id, 'unl-156-219')
}
// Real phone scans: number + name clearly ahead, picture only fair (toploader glare) → accepted
assert.equal(decide([{ key: 'a', score: 100, exact: true }, { key: 'b', score: 48, exact: true }], [0.52, 0.8]).status, 'matched')
// …but a picture that looks like nothing still sends it to the person
assert.equal(decide([{ key: 'a', score: 100, exact: true }, { key: 'b', score: 48, exact: true }], [0.85, 0.9]).status, 'pick')

// Name only + a near-exact picture, clearly ahead: accepted (a real Squirtle with its number unread)
assert.equal(decide([{ key: 'a', score: 65, exact: false }, { key: 'b', score: 65, exact: false }], [0.084, 0.6]).status, 'matched')
// …but name only with an ordinary picture stays a question
assert.equal(decide([{ key: 'a', score: 65, exact: false }, { key: 'b', score: 65, exact: false }], [0.3, 0.6]).status, 'pick')
// A grading label isn't overruled by a poor picture (the card cut from the slab can be off)
assert.equal(decide([{ key: 'a', score: 99, exact: true, trusted: true }], [0.889]).status, 'matched')

// e-Card era Pokémon: the number alone ("95a"), no "/total" — a real Aquapolis Mr. Mime
{
  const cat: ScanCatalog = {
    key: 'pokemon',
    cards: [
      { id: 'ecard2-95', name: 'Mr. Mime', number: '95', set: 'ecard2' },
      { id: 'tcg-87590', name: 'Mr. Mime', number: '095a', set: 'tcg-1' },
      { id: 'tcg-87591', name: 'Mr. Mime', number: '095b', set: 'tcg-1' },
    ],
    sets: [{ id: 'ecard2', name: 'Aquapolis', total: 182 }],
  }
  const r = top([L('Mr. Mime', 0.04, 0.05), L('50 HP', 0.04, 0.03), L('ID: C-22-b', 0.12), L('© 2002 Pokémon / Nintendo', 0.95, 0.012), L('95a', 0.93, 0.015)], [cat])
  // The letter isn't trusted (a real 95b was read as "95a"): every version ties, to be picked
  assert.deepEqual(r.map((c) => c.id).sort(), ['ecard2-95', 'tcg-87590', 'tcg-87591'])
  assert.ok(r.every((c) => c.exact && c.score === r[0].score))
}

// A clearly read name is a requirement: a misread number ("43/101" on a FireRed & LeafGreen
// Jigglypuff, 65/112) must not land on another card (it matched Baltoy on the phone)
{
  const cat: ScanCatalog = {
    key: 'pokemon',
    cards: [
      { id: 'ex4-43', name: 'Baltoy', number: '43', set: 'ex4' },
      { id: 'ex6-65', name: 'Jigglypuff', number: '65', set: 'ex6' },
      { id: 'base2-54', name: 'Jigglypuff', number: '54', set: 'base2' },
      { id: 'tcg-x', name: 'Genesect EX (Andrew Estrada)', number: '11', set: 'tcg-1' },
    ],
    sets: [{ id: 'ex4', name: 'Team Magma vs Team Aqua', total: 97 }, { id: 'ex6', name: 'FireRed & LeafGreen', total: 116 }, { id: 'base2', name: 'Jungle', total: 64 }],
  }
  const r = top([L('Jigglypuff', 0.04, 0.05), L('50 HP', 0.04, 0.036), L('Sleepy Song', 0.5), L('43/101', 0.93, 0.015)], [cat])
  assert.ok(r.slice(0, 2).every((c) => c.name === 'Jigglypuff'), 'the Jigglypuffs come first')
  const baltoy = r.find((c) => c.id === 'ex4-43')
  assert.ok(!baltoy || (!baltoy.exact && baltoy.score < r[0].score), 'the wrong name never wins or auto-adds')
  // A name read with letters wrong still counts, when one name is clearly closest
  assert.ok(top([L('Jggypulf', 0.0, 0.05), L('43/101', 0.93, 0.015)], [cat]).slice(0, 2).every((c) => c.name === 'Jigglypuff'))
  // A name inside the card's name is the same card ("Genesect" on Genesect EX); "TRAINER" isn't a name
  assert.equal(top([L('Genesect', 0.04, 0.05), L('11/101', 0.93, 0.015)], [cat])[0]?.id, 'tcg-x')
  assert.ok(!readClues([L('TRAINER', 0.03, 0.04)]).topLines.some(() => false))
}

// ── Yu-Gi-Oh!: the set code under the artwork, the name along the top (real MAMS / LAVD cards) ──
{
  const ygo: ScanCatalog = {
    key: 'yugioh',
    cards: [
      { id: 'tcg-731469', name: 'Blue-Eyes White Dragon, the White Phantom Beast', number: 'MAMS-EN001', set: 'MAMS' },
      { id: 'tcg-731470', name: 'Blue-Eyes White Dragon, the White Phantom Beast', number: 'MAMS-EN001', set: 'MAMS' },
      { id: 'tcg-731471', name: 'Blue-Eyes White Dragon, the White Phantom Beast', number: 'MAMS-EN001', set: 'MAMS' },
      { id: 'tcg-731472', name: 'Deep-Eyes White Dragon, the Blue Abyss', number: 'MAMS-EN002', set: 'MAMS' },
      { id: 'tcg-708276', name: 'Performapal Odd-Eyes Dissolver', number: 'LAVD-ENO09', set: 'LAVD' },
      { id: 'tcg-1', name: 'Blue-Eyes White Dragon', number: 'LOB-001', set: 'LOB' },
    ],
  }
  assert.equal(ygoKey('LAVD-ENO09'), 'LAVD-EN009', 'TCGplayer typed an O for a 0')
  const lines = [
    L('Blue-Eyes White Dragon, the White Phantom Beast', 0.04, 0.045), L('LIGHT', 0.04, 0.03),
    L('MAMS-EN001', 0.71, 0.015), L('[Dragon/Effect]', 0.75), L('ATK/3000 DEF/2500', 0.9), L('89631139', 0.95, 0.012),
  ]
  const c = readClues(lines)
  assert.deepEqual(c.ygoCodes, ['MAMS-EN001'])
  assert.ok(c.yugiohWords)
  const r = top(lines, [...ALL, ygo])
  const firsts = r.filter((x) => x.score === r[0].score).map((x) => x.id).sort()
  assert.deepEqual(firsts, ['tcg-731469', 'tcg-731470', 'tcg-731471'], 'the rarity versions of MAMS-EN001 tie — the picture or the person picks')
  // An O for a 0 on the card, and the old code style
  assert.equal(top([L('Performapal Odd-Eyes Dissolver', 0.04, 0.045), L('LAVD-ENO09', 0.7, 0.015)], [ygo])[0].id, 'tcg-708276')
  assert.equal(top([L('Blue-Eyes White Dragon', 0.04, 0.045), L('LOB-001', 0.7, 0.015), L('ATK/3000 DEF/2500', 0.9)], [...ALL, ygo])[0].id, 'tcg-1')
  // A wrong code read off a clearly named card doesn't win against the name
  const wrong = top([L('Deep-Eyes White Dragon, the Blue Abyss', 0.04, 0.045), L('MAMS-EN001', 0.7, 0.015)], [ygo])
  assert.equal(wrong[0].name, 'Deep-Eyes White Dragon, the Blue Abyss')
  // "LIGHT" along the top isn't a name
  assert.ok(!readClues([L('LIGHT', 0.03, 0.03)]).topLines.every((t) => t === 'nothing'))
}

// ── The TCGplayer-sourced games: each one's printed code (real cards from the catalogs) ──
{
  const gundam: ScanCatalog = { key: 'gundam', cards: [
    { id: 'tcg-g1', name: 'Hamma-Hamma', number: 'GD06-020', set: 'GD06' },
    { id: 'tcg-g2', name: 'Hamma-Hamma', number: 'GD06-020', set: 'GD06' },   // its R+ parallel
    { id: 'tcg-g3', name: 'Wing Gundam', number: 'ST02-001', set: 'ST02' },
  ] }
  const digimon: ScanCatalog = { key: 'digimon', cards: [
    { id: 'tcg-d1', name: 'GraceNovamon', number: 'BT25-103', set: 'BT-25' },
    { id: 'tcg-d2', name: 'Agumon', number: 'ST1-01', set: 'ST-1' },
  ] }
  const palworld: ScanCatalog = { key: 'palworld', cards: [
    { id: 'tcg-p1', name: 'Digtoise - Seismic Drillback', number: 'EBP01-050', set: 'BP01' },
    { id: 'tcg-p2', name: 'Digtoise - Seismic Drillback', number: 'EBP01-050SP', set: 'BP01' },
    { id: 'tcg-p3', name: 'Fine Bed', number: 'EBP02-090', set: 'BP02' },
  ] }
  const fab: ScanCatalog = { key: 'fab', cards: [
    { id: 'tcg-f1', name: 'Chains of Eminence', number: 'ARC162', set: 'ARC' },
    { id: 'tcg-f2', name: 'Rising Energy (Red)', number: 'MPG001', set: 'MPG' },
    { id: 'tcg-f3', name: 'Anothos // Bravo', number: 'WTR040 // WTR001', set: 'WTR' },
  ] }
  const swu: ScanCatalog = { key: 'swu', cards: [
    { id: 'tcg-s1', name: 'Han Solo - I Got a Really Good Feeling', number: '17/264', set: 'LAW' },
    { id: 'tcg-s2', name: 'Orbiting K-Wing', number: '017', set: 'JTL' },
  ] }
  const games = [gundam, digimon, palworld, fab, swu]
  assert.equal(top([L('Wing Gundam', 0.04, 0.045), L('ST02-001', 0.94, 0.02)], games)[0].id, 'tcg-g3')
  const hh = top([L('Hamma-Hamma', 0.04, 0.045), L('GD06-020', 0.94, 0.02)], games)
  assert.deepEqual(hh.filter((x) => x.score === hh[0].score).map((x) => x.id).sort(), ['tcg-g1', 'tcg-g2'], 'a parallel ties with its base — the picture picks')
  assert.equal(top([L('GraceNovamon', 0.04, 0.045), L('BT25-103', 0.94, 0.02)], games)[0].id, 'tcg-d1')
  assert.deepEqual(readClues([L('ST1-01', 0.94, 0.02)]).ygoCodes, ['ST1-01'], 'Digimon starter: two-digit number')
  assert.equal(top([L('Agumon', 0.04, 0.045), L('ST1-01', 0.94, 0.02)], games)[0].id, 'tcg-d2')
  const dig = top([L('Digtoise', 0.04, 0.045), L('Seismic Drillback', 0.09, 0.03), L('EBP01-050', 0.94, 0.02)], games)
  assert.deepEqual(dig.filter((x) => x.score === dig[0].score).map((x) => x.id).sort(), ['tcg-p1', 'tcg-p2'], 'the SP version is found by its base code')
  assert.deepEqual(readClues([L('ARC162', 0.94, 0.02)]).fabCodes, ['ARC162'])
  assert.equal(top([L('Chains of Eminence', 0.04, 0.045), L('ARC162', 0.94, 0.02)], games)[0].id, 'tcg-f1')
  assert.equal(top([L('Anothos', 0.04, 0.045), L('WTR040', 0.94, 0.02)], games)[0].id, 'tcg-f3', 'either side of a double-sided number')
  // Star Wars: the set code and the number together; the same number in another set loses
  const han = top([L('Han Solo', 0.04, 0.045), L('I Got a Really Good Feeling', 0.09, 0.03), L('LAW', 0.94, 0.02), L('017/264', 0.94, 0.02)], games)
  assert.equal(han[0].id, 'tcg-s1')
}

// ── Nothing readable → nothing guessed ──
assert.deepEqual(top([L('the', 0.5)]), [])

// ── decide(): text + picture (distances on the scale measured in decide.ts) ──
{
  const cands = [{ key: 'a', score: 90 }, { key: 'b', score: 90 }, { key: 'c', score: 90 }]
  // A tie on text (One Piece parallels); the picture is clearly closest to b
  const d = decide(cands, [0.55, 0.13, 0.48])
  assert.equal(d.ranked[0].key, 'b')
  assert.equal(d.status, 'matched')
  // Same-art look-alikes: pictures too close to call → the person picks
  assert.equal(decide(cands, [0.14, 0.13, 0.15]).status, 'pick')
  // The scan looks like none of them (wrong card read?) → no picture points, a pick
  assert.equal(decide(cands, [0.9, 0.75, 0.95]).status, 'pick')
  // No pictures compared → a tie stays a pick
  assert.equal(decide(cands).status, 'pick')
  // The picture never overturns a clear text win
  assert.equal(decide([{ key: 'x', score: 95 }, { key: 'y', score: 40 }], [0.5, 0.1]).ranked[0].key, 'x')
  // One candidate: a close picture confirms it, a very different one sends it to the person
  assert.equal(decide([{ key: 'x', score: 62 }], [0.15]).status, 'matched')
  assert.equal(decide([{ key: 'x', score: 80 }], [0.85]).status, 'pick')
  assert.equal(decide([{ key: 'x', score: 95 }]).status, 'matched')
  assert.equal(decide([{ key: 'x', score: 45 }]).status, 'pick')
  assert.equal(decide([]).status, 'none')
  // A clear text winner whose picture looks like nothing at all → asked, not added
  assert.equal(decide([{ key: 'x', score: 95 }, { key: 'y', score: 40 }], [0.82, 0.9]).status, 'pick')
}

// ── Slab cert numbers: OCR slips cleaned up, the barcode preferred ──
{
  assert.equal(sanitizeCert('Cert #14O7I3476'), '140713476')
  assert.equal(sanitizeCert('140 713 476'), '140713476')
  assert.equal(sanitizeCert('S0O12B45'), '50012845')
  assert.equal(sanitizeCert('https://www.psacard.com/cert/140713476'), '140713476')
  assert.equal(sanitizeCert('https://www.cgccards.com/certlookup/4123456001/'), '4123456001')
  assert.equal(sanitizeCert('4123456-001'), '4123456001')
  assert.equal(sanitizeCert('A1234567', 'TAG'), 'A1234567')
  assert.equal(sanitizeCert('2022'), '', 'a year is not a cert')
  assert.equal(sanitizeCert('MEW VMAX'), '')
  const psa = (cert: string) => [L('2022 POKEMON SWSH', 0.02), L('#TG30', 0.02), L('FA/MEW VMAX', 0.05), L('MINT', 0.05), L('LOST ORIGIN', 0.08), L('9', 0.08), L(cert, 0.11)]
  assert.equal(readSlabLabel(psa('14O713476'))?.cert, '140713476', 'O read for 0 in the printed cert')
  assert.equal(readSlabLabel(psa('CERT # 140713476'))?.cert, '140713476')
  // The barcode beats a misread printed number, and counts as the cert tell-tale on its own
  assert.equal(readSlabLabel(psa('140713478'), ['140713476'])?.cert, '140713476')
  assert.equal(readSlabLabel([L('#TG30', 0.02), L('FA/MEW VMAX', 0.05), L('GEM MT 10', 0.05)], ['https://www.psacard.com/cert/140713476'])?.cert, '140713476')
}

// ── decide() with the picture AI (similarities; thresholds from 57 real scans, decide.ts top) ──
{
  const tie = [{ key: 'paras-a', score: 80, exact: true }, { key: 'paras-b', score: 80, exact: true }]
  // Same-name printings the text can't separate: a small picture lead (real Paras scans were
  // wrong by up to 0.10) is asked about; a clear one is added
  assert.equal(decide(tie, undefined, [0.62, 0.53]).status, 'pick')
  const clear = decide(tie, undefined, [0.75, 0.55])
  assert.equal(clear.status, 'matched')
  assert.equal(clear.ranked[0].key, 'paras-a')
  assert.equal(decide(tie, undefined, [0.55, 0.75]).ranked[0].key, 'paras-b')
  // A clear text answer the picture clearly disagrees with (another card 0.15+ more alike) → asked
  const veto = [{ key: 'read', score: 95, exact: true }, { key: 'looks', score: 0, exact: false }]
  assert.equal(decide(veto, undefined, [0.35, 0.78]).status, 'pick')
  assert.equal(decide(veto, undefined, [0.35, 0.78]).ranked[0].key, 'read') // the picture never overturns the text's order on its own
  // …but a near miss is no veto (the right card was beaten by up to 0.13 on real scans)
  assert.equal(decide(veto, undefined, [0.62, 0.7]).status, 'matched')
  // Picture only — no text found the card: offered, never added
  const pic = decide([{ key: 'p1', score: 0, exact: false }, { key: 'p2', score: 0, exact: false }], undefined, [0.9, 0.5])
  assert.equal(pic.status, 'pick')
  assert.equal(pic.ranked[0].key, 'p1')
  assert.equal(decide([{ key: 'p1', score: 0, exact: false }], undefined, [0.95]).status, 'pick')
  assert.equal(decide([{ key: 'p1', score: 0, exact: false }], undefined, [0.3]).status, 'none')
  // Found by a name many printings share: the picture names it only with a big lead
  const named = [{ key: 'n1', score: 60, exact: false }, { key: 'n2', score: 60, exact: false }]
  assert.equal(decide(named, undefined, [0.8, 0.55]).status, 'matched')
  assert.equal(decide(named, undefined, [0.68, 0.6]).status, 'pick')
  // A card too new for the picture index (no similarity) → the tile comparison decides as before
  assert.equal(decide(tie, [0.05, 0.6], [null, 0.7]).status, 'matched')
  assert.equal(decide(tie, [0.05, 0.6], [null, 0.7]).ranked[0].key, 'paras-a')
  // A real Unown B scan (2026-11-10): "B/28" read as "28"; the name brings in 40+ Unowns, the
  // picture clearly picks Unown B (the server gives it the name's score) → added
  const unown = decide([
    { key: 'unown-h', score: 75, exact: true }, { key: 'unown-c', score: 65, exact: false },
    { key: 'unown-b', score: 65, exact: false }, { key: 'jp-unown', score: 0, exact: false },
  ], undefined, [0.18, 0.2, 0.67, 0.47])
  assert.equal(unown.ranked[0].key, 'unown-b')
  assert.equal(unown.status, 'matched')
  // …but with the picture only a little more sure, it's asked
  assert.equal(decide([{ key: 'unown-h', score: 75, exact: true }, { key: 'unown-b', score: 65, exact: false }, { key: 'unown-c', score: 65, exact: false }], undefined, [0.5, 0.62, 0.55]).status, 'pick')
  // A graded slab's label is trusted over the picture
  assert.equal(decide([{ key: 'slab', score: 99, exact: true, trusted: true }, { key: 'other', score: 0, exact: false }], undefined, [0.3, 0.8]).status, 'matched')
}

// Unseen Forces' Unowns print a letter for their number: "B/28" (2026-11-13 — the owner's Unown B
// read "B/28" clearly and nothing was found). Read as the letter, or as a look-alike digit ("8/28")
{
  const unownLines = (num: string) => [L('Unown', 0.03), L('60 HP', 0.03), L('Shuffle', 0.55), L('Hidden Power', 0.75), L('©2005 Pokémon/Nintendo', 0.95), L(num, 0.95)]
  assert.equal(ids(unownLines('B/28 *'))[0], 'ex10-B')
  assert.equal(top(unownLines('B/28 *'))[0].exact, true)
  assert.equal(ids(unownLines('8/28 *'))[0], 'ex10-B')       // B read as 8 — still ahead of Swellow #8
  assert.equal(ids(unownLines('G/28'))[0], 'ex10-G')
  assert.ok(ids(unownLines('8/28')).indexOf('ex10-8') !== 0)
  // A clean letter number is decisive like any number: the owner's holo Unown B (2026-11-13, the AI
  // only 0.26 alike under foil shine, another Unown 0.45) scored 89 and was asked — now added
  assert.ok(top(unownLines('B/28 *'))[0].score >= 90)
  assert.equal(decide([{ key: 'b', score: top(unownLines('B/28 *'))[0].score, exact: true }, { key: 'j', score: 65, exact: false }, { key: 'pic', score: 65, exact: false }], undefined, [0.26, 0.26, 0.45]).status, 'matched')

  // A real Neo Destiny Unown [C] scan (2026-11-13): the name is just "Unown", the letter is in the
  // text, and "57/105" is Neo Destiny's printed size (113 with its secret rares) — it used to tie
  // with Great Encounters' Unown [G] #57/106
  const neoUnown = [L('Unown', 0.03), L('40 HP', 0.03), L('Symbol Pokémon. Length: 1\' 8", Weight: 11 lbs.', 0.3), L('Pokémon Power:', 0.35),
    L("as Unown [C] is your Active Pokémon, whenever your opponent's", 0.4), L('Hidden Power', 0.6), L('57/105', 0.95)]
  assert.equal(ids(neoUnown)[0], 'neo4-57')
  assert.ok(top(neoUnown)[0].score - top(neoUnown)[1].score >= 15, 'the letter and the set size settle it')
  assert.equal(ids(neoUnown.filter((l) => !l.text.includes('[C]')))[0], 'neo4-57') // the size alone still puts it first
  assert.equal(ids([L('Unown', 0.03), L('as Unown [G] is your Active Pokémon', 0.4), L('57/106', 0.95)])[0], 'dp4-57')
}

// From a 109-card scanning session (2026-11-13)
{
  // Name read, the picture clearly picks one of that name's printings (0.72 vs 0.45): added — an
  // unrelated old card the picture brought in (text 0, 0.64) is no longer counted against the lead
  const hit = decide([
    { key: 'lee-22', score: 65, exact: false }, { key: 'lee-7', score: 65, exact: false }, { key: 'lookalike', score: 0, exact: false },
  ], undefined, [0.72, 0.45, 0.64])
  assert.equal(hit.ranked[0].key, 'lee-22')
  assert.equal(hit.status, 'matched')
  // …but never between a holo and a non-holo of one card in one set (same art): a real Fossil holo
  // Hitmonlee 7/62 scored 0.72 for the non-holo #22 — asked, not added as the wrong card
  assert.equal(decide([
    { key: 'base3-22', score: 65, exact: false, holoTwin: true },
    { key: 'base3-7', score: 65, exact: false, holoTwin: true },
    { key: 'lc-13', score: 65, exact: false },
  ], undefined, [0.72, 0.45, 0.42]).status, 'pick')
  // …and a look-alike clearly more like the scan still stops it
  assert.notEqual(decide([
    { key: 'lee-22', score: 65, exact: false }, { key: 'lee-7', score: 65, exact: false }, { key: 'lookalike', score: 0, exact: false },
  ], undefined, [0.62, 0.40, 0.85]).status, 'matched')
  // A clearly read name with no number (old Japanese holo Muk, text 75, AI 0.51) is asked about,
  // not dropped; a loose word (65, nothing else) still is
  assert.equal(trayVerdict('pick', { exact: false, score: 75 }, null, 0.51), 'pick')
  assert.equal(trayVerdict('pick', { exact: false, score: 65 }, null, 0.40), 'reject')
  // わるい = Dark: Rocket Gang's わるいマタドガス is Dark Weezing, not Weezing
  assert.deepEqual(readClues([L('わるいマタドガス', 0.05, 0.05), L('LV.24', 0.05, 0.03), L('HP60', 0.05, 0.03)]).jaNames, ['dark weezing'])
  assert.deepEqual(readClues([L('カスミのコダック', 0.05, 0.05)]).jaNames, ["misty's psyduck"].map(fold))
}

// From a Magic deck (2026-12-29): cards before mid-2014 print no set code
{
  const old: ScanCatalog = {
    key: 'mtg',
    cards: [
      { id: 'm14-244', name: 'Mountain', number: '244', set: 'm14' }, { id: 'm13-244', name: 'Mountain', number: '244', set: 'm13' },
      { id: 'm10-244', name: 'Mountain', number: '244', set: 'm10' }, { id: 'm14-52', name: 'Divination', number: '52', set: 'm14' },
      { id: 'm13-47', name: 'Divination', number: '47', set: 'm13' },
      { id: 'ori-262', name: 'Swamp', number: '262', set: 'ori' }, { id: 'bfz-262', name: 'Swamp', number: '262', set: 'bfz' },
      { id: 'dka-146', name: 'Chalice of Life // Chalice of Death', number: '146', set: 'dka' }, { id: 'inr-471', name: 'Chalice of Life // Chalice of Death', number: '471', set: 'inr' },
    ],
    sets: [
      { id: 'm14', name: 'Magic 2014', total: 249, year: 2013 }, { id: 'm13', name: 'Magic 2013', total: 249, year: 2012 }, { id: 'm10', name: 'Magic 2010', total: 249, year: 2009 },
      { id: 'ori', name: 'Magic Origins', total: 288, printedTotal: 272, year: 2015 }, { id: 'bfz', name: 'Battle for Zendikar', total: 299, printedTotal: 274, year: 2015 },
      { id: 'dka', name: 'Dark Ascension', total: 158, year: 2012 }, { id: 'inr', name: 'Innistrad Remastered', total: 491, printedTotal: 287, year: 2025 },
    ],
  }
  const read = (...ls: OcrLine[]) => matchScan(readClues(ls), [old])
  // The number, the set's size and the year name the printing (M10–M14 are all 249 cards)
  const m = read(L('Mountain', 0.05, 0.04), L('™ & © 2013 Wizards of the Coast 244/249', 0.93))
  assert.equal(m[0].id, 'm14-244')
  assert.equal(m[0].exact, true)
  assert.ok(m[0].score - m[1].score >= 10)
  assert.equal(read(L('Divination', 0.05, 0.04), L('™ & © 2013 Wizands of the Coast 52/249', 0.9))[0].id, 'm14-52')
  // A last digit lost: "146a/15" for 146a/158, with the year
  const c = read(L('Chalice of Life', 0.05, 0.04), L('TM & © 1993-2012 Wizards of the Coast LLC 146a/15', 0.95))
  assert.equal(c[0].id, 'dka-146')
  assert.equal(c[0].exact, true)
  // A set of exactly the size read beats a near miss of the same year (272 vs 274)
  const s = read(L('Swamp', 0.05, 0.04), L('262/272 L', 0.92), L('© 2015 Wizards of the Coast', 0.94))
  assert.equal(s[0].id, 'ori-262')
  assert.equal(s.some((x) => x.id === 'bfz-262' && x.exact), false)
  // The number alone never names a card whose name wasn't read
  assert.equal(read(L('Something Else', 0.05, 0.04), L('© 2013 Wizards of the Coast 244/249', 0.93)).some((x) => x.exact), false)
  // One stray character isn't a Japanese card; a Japanese name is
  assert.equal(readClues([L("Pharika's Chosen", 0.05, 0.04), L('山', 0.5)]).japanese, false)
  assert.equal(readClues([L('ピッピ', 0.05, 0.05)]).japanese, true)
  // A whole name read along the top is asked about when the picture is fairly alike, else dropped
  assert.equal(trayVerdict('pick', { exact: false, score: 59, named: true }, null, 0.45), 'pick')
  assert.equal(trayVerdict('pick', { exact: false, score: 59, named: true }, null, 0.35), 'reject')
  // A same-name card the number rules out (text 59) doesn't cancel the picture's lead over the tie…
  assert.equal(decide([{ key: 'm14', score: 100, exact: true }, { key: 'ths', score: 100, exact: true }, { key: 'm13', score: 59, exact: false }], undefined, [0.86, 0.33, 0.89]).status, 'matched')
  // …but the picture never adds a card whose text comes second (1st Edition Machamp vs Shadowless)
  assert.equal(decide([{ key: 'base-8', score: 93, exact: true }, { key: 'shadowless', score: 89, exact: true }, { key: 'other', score: 65, exact: false }], undefined, [0.41, 0.62, 0.55]).status, 'pick')
}

// From two Pokémon decks (2026-12-29)
{
  const deck: ScanCatalog = {
    key: 'pokemon',
    cards: [
      { id: 'bw1-104', name: 'Switch', number: '104', set: 'bw1' }, { id: 'bw7-135', name: 'Switch', number: '135', set: 'bw7' },
      { id: 'base1-97', name: 'Fighting Energy', number: '97', set: 'base1' }, { id: 'base1-96', name: 'Double Colorless Energy', number: '96', set: 'base1' },
      { id: 'hgss4-97', name: 'Mew', number: '97', set: 'hgss4' },
      { id: 'gym1-69', name: "Brock's Onix", number: '69', set: 'gym1' },
      { id: 'bw10-47', name: 'Machop', number: '47', set: 'bw10' }, { id: 'xy6-36', name: 'Gligar', number: '36', set: 'xy6' },
      { id: 'bw10-50', name: 'Machamp', number: '50', set: 'bw10' },
    ],
    sets: [
      { id: 'bw1', name: 'Black & White', total: 115, printedTotal: 114 }, { id: 'bw7', name: 'Boundaries Crossed', total: 153, printedTotal: 149 },
      { id: 'base1', name: 'Base', total: 102 }, { id: 'hgss4', name: 'HS—Triumphant', total: 103, printedTotal: 102 }, { id: 'gym1', name: 'Gym Heroes', total: 132 },
      { id: 'bw10', name: 'Plasma Blast', total: 105, printedTotal: 101 }, { id: 'xy6', name: 'Roaring Skies', total: 110, printedTotal: 108 },
    ],
  }
  const magic: ScanCatalog = { key: 'mtg', cards: [{ id: 'fdn-71', name: 'Stab', number: '71', set: 'fdn' }] }
  const read = (...ls: OcrLine[]) => matchScan(readClues(ls), [deck, magic])
  // The rarity mark read as one more digit
  const sw = read(L('TRAINER', 0.03, 0.03), L('Switch', 0.08, 0.04), L('104/1140', 0.95))
  assert.equal(sw[0].id, 'bw1-104')
  assert.equal(sw[0].exact, true)
  // The slash lost; without the name read, it means nothing
  assert.equal(read(L("Brock's Onix", 0.05, 0.04), L('69132', 0.95))[0].exact, true)
  assert.equal(read(L('Something', 0.05, 0.04), L('69132', 0.95)).some((c) => c.id === 'gym1-69' && c.exact), false)
  // An old special energy prints its name in the middle of the card
  const dce = read(L('ENERGY', 0.05, 0.06), L('Double Colorless Energy', 0.75, 0.03), L('96/1029', 0.95))
  assert.equal(dce[0].id, 'base1-96')
  assert.equal(dce[0].exact, true)
  // An old basic energy prints only "ENERGY": asked about, not dropped
  const en = read(L('KENGROY', 0.05, 0.06), L('97/102', 0.95))
  assert.equal(en[0].id, 'base1-97')
  assert.equal(trayVerdict('pick', en[0], null, 0.2), 'pick')
  // In a pile, the card behind shows its name above this one's
  const pile = read(L('Gligar', 0.06, 0.04), L('Machop', 0.16, 0.036), L('47/101', 0.95))
  assert.equal(pile[0].id, 'bw10-47')
  assert.equal(pile[0].exact, true)
  // "STAGE 2" misread as "STABE2" isn't Magic's "Stab"
  const ma = read(L('STABE2', 0.06, 0.03), L('acha', 0.07, 0.03), L('50/101', 0.95))
  assert.equal(ma[0].id, 'bw10-50')
  assert.equal(ma[0].why.includes('name differs'), false)

  // A size only the secret rares add up to isn't printed on any card: never added on its own
  assert.equal(read(L('Switch', 0.05, 0.04), L('104/115', 0.95)).find((c) => c.id === 'bw1-104')?.exact, false)

  // Same art, a number the card's own rules out: not a rival, however alike
  assert.equal(decide([{ key: 'kss-38', name: 'Switch', score: 93, exact: true }, { key: 'tk-4', name: 'Switch (Noivern)', score: 65, exact: false }], undefined, [0.57, 0.79]).status, 'matched')
  // …another card's art that's far more alike still stops it
  assert.equal(decide([{ key: 'kss-38', name: 'Switch', score: 93, exact: true }, { key: 'x', name: 'Pikachu', score: 0, exact: false }], undefined, [0.57, 0.79]).status, 'pick')
  // A stamped copy the picture likes clearly less than the plain card doesn't hold it up; one it
  // likes about as much, or more, does
  const copy = (a: number, b: number) => decide([{ key: 'plain', name: 'Muscle Band', score: 93, exact: true }, { key: 'league', name: 'Muscle Band - (Pokemon League)', score: 89, exact: true, stamped: true }], undefined, [a, b]).status
  assert.equal(copy(0.58, 0.48), 'matched')
  assert.equal(copy(0.58, 0.54), 'pick')
  assert.equal(copy(0.56, 0.66), 'pick')
}

// From two more Magic decks (2026-12-29)
{
  const magic: ScanCatalog = {
    key: 'mtg',
    cards: [
      { id: 'zen-187', name: 'Terra Stomper', number: '187', set: 'zen' }, { id: 'ori-201', name: 'Titanic Growth', number: '201', set: 'ori' }, { id: 'ori-288', name: 'Terra Stomper', number: '288', set: 'ori' },
      { id: 'm15-284', name: 'Terra Stomper', number: '284', set: 'm15' }, { id: 'm14-89', name: 'Child of Night', number: '89', set: 'm14' },
      { id: 'm10-88', name: 'Child of Night', number: '88', set: 'm10' }, { id: 'ddp-4', name: 'Kabira Vindicator', number: '4', set: 'ddp' },
      { id: 'ddp-5', name: 'Knight of Cliffhaven', number: '5', set: 'ddp' }, { id: 'ddp-27', name: 'Veteran Warleader', number: '27', set: 'ddp' },
      { id: 'ddp-35', name: 'Plains', number: '35', set: 'ddp' }, { id: 'ddp-36', name: 'Plains', number: '36', set: 'ddp' }, { id: 'zen-230', name: 'Plains', number: '230', set: 'zen' },
    ],
    sets: [
      { id: 'ori', name: 'Magic Origins', total: 288, printedTotal: 272, year: 2015 }, { id: 'm15', name: 'Magic 2015', total: 284, printedTotal: 269, year: 2014 },
      { id: 'm14', name: 'Magic 2014', total: 249, printedTotal: 249, year: 2013 }, { id: 'm10', name: 'Magic 2010', total: 249, printedTotal: 249, year: 2009 },
      { id: 'ddp', name: 'Duel Decks: Zendikar vs. Eldrazi', total: 80, year: 2015 }, { id: 'zen', name: 'Zendikar', total: 249, printedTotal: 249, year: 2009 },
    ],
  }
  const swu: ScanCatalog = { key: 'swu', cards: [{ id: 'sor-272', name: 'Chirrut Imwe', number: '272', set: 'SOR' }] }
  const read = (...ls: OcrLine[]) => matchScan(readClues(ls), [magic, swu])
  // The dot between set code and language misread
  for (const code of ['ORI -EN', 'OR\u0130\u2022EN', 'ORI: EN']) assert.equal(read(L('Titanic Growth', 0.05, 0.04), L('201/272 C', 0.93), L(code, 0.95))[0].score, 100, code)
  // The number cut off: its set size and year name the set, and a stray "Sor" doesn't make it Star Wars
  const stomper = read(L('Terra Stomper', 0.05, 0.04), L('/272 R', 0.92), L('2015 Wizards of the Coast', 0.93), L('Sor', 0.97))
  assert.equal(stomper[0].id, 'ori-288')
  assert.ok(stomper[0].score > stomper[1].score)
  assert.equal(stomper[0].exact, false)
  // The number misread: the set is still right, but it is never sure on its own
  const child = read(L('Child of Night', 0.05, 0.04), L('2013 Wizards of the Coast 80/249', 0.95))
  assert.equal(child[0].id, 'm14-89')
  assert.equal(child[0].exact, false)
  // The end of a cut-off year isn't the card's number
  assert.notEqual(read(L('DDP \u2022 EN', 0.95), L('5 Wizards of the Coast', 0.95), L('G04/080 U', 0.93))[0]?.id, 'ddp-5')
  // Half the name, a set code one letter off, number and size right
  assert.equal(read(L('ran Warleader', 0.05, 0.04), L('027/080 R', 0.93), L('DOP \u2022 EN', 0.95))[0].id, 'ddp-27')
  // A basic land with only its set read: that set's lands tie, for the picture to settle
  const land = read(L('Plains', 0.05, 0.04), L('DDP \u2022 EN', 0.95))
  assert.deepEqual(land.slice(0, 2).map((c) => c.id).sort(), ['ddp-35', 'ddp-36'])
  assert.equal(land[0].score, land[1].score)

  // The List's reprint (its number is the original's) gives way to the original, not to another card
  const list = (name: string) => decide([{ key: 'm14', name: 'Sporemound', score: 59, exact: false }, { key: 'list', name, score: 59, exact: false, listCopy: true }], undefined, [0.837, 0.842])
  assert.equal(list('Sporemound').ranked[0].key, 'm14')
  assert.equal(list('Sporemound').status, 'matched')
  assert.equal(list('Another Card').status, 'pick')
}

console.log('scan matching: all tests passed')
