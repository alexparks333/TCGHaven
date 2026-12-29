#!/usr/bin/env node
/**
 * Look up a Needs Review ID for the research agent (docs/needs-review-research.md). Read-only.
 *
 *   npm run review -- YGO-0007          every card in Yu-Gi-Oh!'s review #7
 *   npm run review -- YGO-0007-12       just card #12 of it
 *   npm run review -- YGO-0007 --sets   …plus every set the card can go in, by Cardex group
 *   npm run review -- YGO --sets        just the game's sets (no review)
 *   npm run review -- YGO-0007 --json   machine-readable
 *   --base http://localhost:3000        read through the dev server instead of www.tcghaven.org
 *
 * Reads the same API the staff board does (GET /api/set-registry/placements), so the IDs, sets and
 * groups are exactly what staff see. A review the board hasn't opened yet is numbered by that read.
 */

const PREFIX = {
  riftbound: 'RB', lorcana: 'LOR', pokemon: 'PKM', onepiece: 'OP', yugioh: 'YGO',
  swu: 'SWU', gundam: 'GUN', fab: 'FAB', digimon: 'DGM', palworld: 'PAL', cyberpunk: 'CP',
}  // = REVIEW_PREFIX in lib/reviewIds.ts
const CASE_STUDY = {
  riftbound: 'riftbound', lorcana: 'lorcana', pokemon: 'pokemon', onepiece: 'onepiece', yugioh: 'yugioh',
  swu: 'swu', gundam: 'gundam', fab: 'fab', digimon: 'digimon', palworld: 'palworld', cyberpunk: 'cyberpunk',
}

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined }
const base = (opt('--base') ?? 'https://www.tcghaven.org').replace(/\/$/, '')
const idArg = args.find((a) => !a.startsWith('--') && a !== opt('--base'))

const m = /^([a-z]+)(?:-(\d+)(?:-(\d+))?)?$/i.exec(idArg ?? '')
const game = m && Object.keys(PREFIX).find((g) => PREFIX[g] === m[1].toUpperCase())
if (!game) {
  console.error(`Usage: npm run review -- <ID> [--sets] [--json]   e.g. YGO-0007 or YGO-0007-12\nGames: ${Object.entries(PREFIX).map(([g, p]) => `${p} = ${g}`).join(', ')}`)
  process.exit(2)
}
const reviewNo = m[2] ? Number(m[2]) : null
const cardNo = m[3] ? Number(m[3]) : null
const id = (r, c) => `${PREFIX[game]}-${String(r).padStart(4, '0')}${c != null ? `-${c}` : ''}`

const res = await fetch(`${base}/api/set-registry/placements?game=${game}&fresh=${Date.now()}`, { headers: { 'User-Agent': 'TCGHaven-review-lookup/1.0' } })
if (!res.ok) { console.error(`${base}: HTTP ${res.status}`); process.exit(1) }
const data = await res.json()
let sets = data.sets
if (!sets) {
  // Riftbound / Lorcana: their sets live on the registry
  const reg = await fetch(`${base}/api/set-registry?fresh=${Date.now()}`).then((r) => r.json())
  sets = (reg?.[game]?.sets ?? []).map((s) => ({ setName: s.setName, code: s.setCode ?? s.code ?? null, cardexGroup: s.cardexGroup ?? 'Other' }))
}

const numbered = (p) => p.reviewNo != null && p.cardNo != null && p.numberedAt === p.addedAt
const status = (p) => p.denied ? 'denied' : p.ignored ? 'ignored (offered again next sync)' : p.reviewed ? 'accepted' : 'waiting'
let cards = []
if (reviewNo != null) {
  cards = data.placements.filter((p) => numbered(p) && p.reviewNo === reviewNo && (cardNo == null || p.cardNo === cardNo))
    .sort((a, b) => a.cardNo - b.cardNo)
  if (!cards.length) { console.error(`No ${cardNo != null ? 'card' : 'review'} ${id(reviewNo, cardNo)}.`); process.exit(1) }
}
const filed = reviewNo != null && (data.completedReviews ?? []).some((c) => c.at === cards[0].addedAt)

const out = {
  game, caseStudy: `docs/individualgames/${CASE_STUDY[game]}.md`,
  review: reviewNo != null ? { id: id(reviewNo), syncAt: cards[0].addedAt, completed: filed } : null,
  cards: cards.map((p) => ({
    id: id(p.reviewNo, p.cardNo), status: status(p),
    tcgplayerName: p.name, number: p.number, tcgplayerGroup: p.groupName ?? null,
    nowIn: p.denied ? null : p.setName, wasIn: p.denied ? p.previousSetName ?? null : undefined,
    shownAs: p.displayName ?? undefined,
    tcgplayer: `https://www.tcgplayer.com/product/${p.productId}`,
    photo: `https://tcgplayer-cdn.tcgplayer.com/product/${p.productId}_in_1000x1000.jpg`,
  })),
  sets: flag('--sets') || reviewNo == null ? sets : undefined,
}

if (flag('--json')) { console.log(JSON.stringify(out, null, 2)); process.exit(0) }

console.log(`Game: ${game} · case study: ${out.caseStudy}`)
if (out.review) console.log(`Review ${out.review.id} · sync ${out.review.syncAt}${filed ? ' · completed' : ''} · ${cards.length} card(s)\n`)
for (const c of out.cards) {
  console.log(`${c.id}  [${c.status}]  ${c.tcgplayerName}  #${c.number}`)
  console.log(`   TCGplayer group: ${c.tcgplayerGroup ?? '—'} · now in: ${c.nowIn ?? (c.wasIn ? `(denied; was ${c.wasIn})` : '— couldn’t place')}${c.shownAs ? ` · shown as "${c.shownAs}"` : ''}`)
  console.log(`   ${c.tcgplayer}`)
}
if (out.sets) {
  const groups = new Map()
  for (const s of out.sets) groups.set(s.cardexGroup ?? 'Other', [...(groups.get(s.cardexGroup ?? 'Other') ?? []), s])
  console.log(`\nSets a card can go in (${out.sets.length}), by Cardex group:`)
  for (const [g, list] of groups) console.log(`\n  ${g} (${list.length}):\n${list.map((s) => `    - ${s.setName}${s.code ? ` [${s.code}]` : ''}`).join('\n')}`)
}
