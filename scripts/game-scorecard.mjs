#!/usr/bin/env node
/**
 * The game scorecard — measured, never guessed. For every catalog (each game, plus Japanese
 * Pokémon) it reads the live catalog snapshot and the PriceCharting meta doc and counts: cards,
 * hidden cards, sets, how many have a live price / a foil price / an image / a TCGplayer product
 * id, where the price comes from (TCGplayer, PriceCharting, staff), hand overrides, the rarities in
 * use, and how many cards PriceCharting gives graded prices for.
 *
 * READ-ONLY: it writes nothing to Firestore. Reads the compressed snapshots (a few docs per game),
 * not the card collections, so it's cheap to run.
 *
 *   npm run game-scorecard                 print the table
 *   npm run game-scorecard -- --write      also rewrite docs/individualgames/scorecard.md
 *   npm run game-scorecard -- --json       print the raw numbers as JSON
 *   npm run game-scorecard -- --only mtg,pokemon-jp
 *
 * docs/individualgames/README.md explains how the case studies use these numbers. Adding a game:
 * add its catalog key to CATALOGS below (and a label) — the same list docs/adding-a-game.md names.
 */
import fs from 'node:fs'

for (const line of fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n')) {
  const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/)
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^"|"$/g, '').replace(/\\\$/g, '$')
}
const { initializeApp } = await import('firebase/app')
const { getFirestore, doc, getDoc } = await import('firebase/firestore')
const { readCompressedSnapshot } = await import('./lib/snapshot-codec.mjs')

// Every catalog key (lib/types.ts CatalogKey) and its label — keep in step with ALL_GAMES
const CATALOGS = [
  ['pokemon', 'Pokémon (English)'],
  ['pokemon-jp', 'Pokémon (Japanese)'],
  ['lorcana', 'Disney Lorcana'],
  ['riftbound', 'Riftbound'],
  ['onepiece', 'One Piece'],
  ['mtg', 'Magic: The Gathering'],
  ['yugioh', 'Yu-Gi-Oh!'],
  ['swu', 'Star Wars: Unlimited'],
  ['gundam', 'Gundam'],
  ['fab', 'Flesh and Blood'],
  ['digimon', 'Digimon'],
  ['palworld', 'Palworld'],
  ['cyberpunk', 'Cyberpunk'],
  ['mlp', 'My Little Pony (Kayou)'],
]

const args = process.argv.slice(2)
const only = (args.find((a) => a.startsWith('--only'))?.split('=')[1] ?? args[args.indexOf('--only') + 1] ?? '')
const wanted = args.includes('--only') || args.some((a) => a.startsWith('--only=')) ? new Set(only.split(',')) : null

const app = initializeApp({
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
}, 'game-scorecard')
const db = getFirestore(app)

const pct = (n, of) => (of ? `${((100 * n) / of).toFixed(of > 1000 ? 1 : 0)}%` : '—')
const livePrice = (c) => {
  const v = Object.values(c.variantPrices ?? {}).filter((x) => typeof x === 'number')
  return Math.max(c.marketPrice ?? 0, c.marketPriceFoil ?? 0, ...v, 0)
}

async function measure(key) {
  const snap = await readCompressedSnapshot(db, key)
  if (!snap) return { key, error: 'no snapshot' }
  const all = snap.cards
  const cards = all.filter((c) => !c.hidden)
  const count = (f) => cards.filter(f).length
  const sources = {}
  // Only priced cards count toward a source; the rest are 'unpriced' (a missing priceSource means TCGplayer)
  for (const c of cards) { const s = livePrice(c) > 0 ? (c.priceSource || 'tcgplayer') : 'unpriced'; sources[s] = (sources[s] ?? 0) + 1 }
  const rarities = {}
  for (const c of cards) { const r = c.rarity || '(none)'; rarities[r] = (rarities[r] ?? 0) + 1 }
  const graded = (await getDoc(doc(db, 'graded_prices', key)).catch(() => null))?.data()
  const meta = (await getDoc(doc(db, 'catalog_meta', key)).catch(() => null))?.data()
  const lastSync = meta?.lastBulkSyncAt?.toDate?.() ?? (typeof meta?.lastBulkSyncAt === 'string' ? new Date(meta.lastBulkSyncAt) : null)
  return {
    key,
    snapshotAsOf: snap.asOf?.toISOString?.() ?? null,
    lastBulkSync: lastSync ? lastSync.toISOString() : null,
    cards: cards.length,
    hidden: all.length - cards.length,
    sets: new Set(cards.map((c) => c.setName || c.set || '')).size,
    priced: count((c) => livePrice(c) > 0),
    foilPriced: count((c) => (c.marketPriceFoil ?? 0) > 0),
    variantPriced: count((c) => c.variantPrices && Object.keys(c.variantPrices).length > 0),
    withImage: count((c) => !!c.imageUrl),
    // image URLs the last sync's image check found broken (catalog_meta.brokenImageIds — capped, so a floor)
    brokenImages: Array.isArray(meta?.brokenImageIds) ? meta.brokenImageIds.length : null,
    withTcgProductId: count((c) => !!c.tcgProductId),
    priceSources: sources,
    rarityOverrides: count((c) => !!c.rarityOverride),
    setOverrides: count((c) => !!c.setOverride),
    rarityCount: Object.keys(rarities).length,
    topRarities: Object.entries(rarities).sort((a, b) => b[1] - a[1]).slice(0, 12),
    gradedMatched: graded ? Number(graded.matched) || 0 : null,
    gradedUpdated: graded?.updatedAt?.toDate?.()?.toISOString?.() ?? null,
  }
}

const results = []
for (const [key, label] of CATALOGS) {
  if (wanted && !wanted.has(key)) continue
  process.stderr.write(`Measuring ${label}…\n`)
  try { results.push({ label, ...(await measure(key)) }) } catch (e) { results.push({ label, key, error: e.message }) }
}

if (args.includes('--json')) { console.log(JSON.stringify(results, null, 2)); process.exit(0) }

const today = new Date().toISOString().slice(0, 10)
const rows = results.map((r) => r.error
  ? `| ${r.label} | — | ${r.error} | | | | | |`
  : `| ${r.label} | ${r.cards.toLocaleString()} | ${r.sets.toLocaleString()} | ${pct(r.priced, r.cards)} | ${pct(r.withImage - (r.brokenImages ?? 0), r.cards)} | ${pct(r.withTcgProductId, r.cards)} | ${r.gradedMatched === null ? '—' : r.gradedMatched.toLocaleString()} | ${Object.entries(r.priceSources).filter(([s]) => s !== 'tcgplayer').map(([s, n]) => `${s} ${n}`).join(', ') || '—'} |`)
const table = [
  '| Catalog | Cards | Sets | Live price | Working image | TCGplayer id | PriceCharting graded | Price not from TCGplayer / unpriced |',
  '|---|---:|---:|---:|---:|---:|---:|---|',
  ...rows,
].join('\n')
console.log(table)

if (args.includes('--write')) {
  const detail = results.filter((r) => !r.error).map((r) => [
    `### ${r.label} (\`${r.key}\`)`,
    '',
    `- Cards ${r.cards.toLocaleString()} shown, ${r.hidden.toLocaleString()} hidden · ${r.sets.toLocaleString()} sets · snapshot ${r.snapshotAsOf?.slice(0, 16) ?? '—'}${r.lastBulkSync ? ` · last full sync ${r.lastBulkSync.slice(0, 16)}` : ''}`,
    `- Live price ${r.priced.toLocaleString()} (${pct(r.priced, r.cards)}) · foil price ${r.foilPriced.toLocaleString()} · printing prices (variantPrices) ${r.variantPriced.toLocaleString()}`,
    `- Image URL ${r.withImage.toLocaleString()} (${pct(r.withImage, r.cards)}), known broken ${r.brokenImages ?? 'not tracked'} · TCGplayer product id ${r.withTcgProductId.toLocaleString()} (${pct(r.withTcgProductId, r.cards)})`,
    `- Price source: ${Object.entries(r.priceSources).map(([s, n]) => `${s} ${n.toLocaleString()}`).join(' · ')}`,
    `- Hand overrides: rarity ${r.rarityOverrides} · set ${r.setOverrides}`,
    `- PriceCharting graded prices: ${r.gradedMatched === null ? 'none (no graded_prices doc)' : `${r.gradedMatched.toLocaleString()} cards`}`,
    `- Rarities (${r.rarityCount}): ${r.topRarities.map(([n, c]) => `${n} ${c.toLocaleString()}`).join(' · ')}${r.rarityCount > 12 ? ' …' : ''}`,
    '',
  ].join('\n')).join('\n')
  const md = `# Game scorecard — measured ${today}

**Generated by \`npm run game-scorecard -- --write\` (scripts/game-scorecard.mjs) — don't edit by hand; re-run it.**
Read-only counts from the live catalog snapshots and \`graded_prices/{catalog}\`. Each game's case study
(\`docs/individualgames/{game}.md\`) quotes these numbers with the date; re-run before trusting them.

- **Live price** — a card with a TCGplayer market price (normal, foil or any printing) or a PriceCharting / staff price above $0.
- **Working image** — has an image URL that the last sync's image check didn't find broken (\`catalog_meta/{game}.brokenImageIds\`; a card whose TCGplayer photo is a generic placeholder still counts — see the game's case study).
- **TCGplayer id** — \`tcgProductId\` saved on the card (what PriceCharting matches on).
- **PriceCharting graded** — cards with PriceCharting graded prices (\`graded_prices/{catalog}.matched\`).
- **Price not from TCGplayer / unpriced** — \`unpriced\` = no live price at all; the others are cards whose price comes from somewhere else (\`priceSource\`: \`manual\` = staff, \`pricecharting\` = PriceCharting ungraded, \`tcgplayer-backup\` = TCGplayer's price via a backup API, \`cardmarket\` = Cardmarket EUR→USD shown as Est. — scripts/lib/price-fallback.mjs).

${table}

## Detail

${detail}`
  fs.writeFileSync(new URL('../docs/individualgames/scorecard.md', import.meta.url), md)
  process.stderr.write('Wrote docs/individualgames/scorecard.md\n')
}
process.exit(0)
