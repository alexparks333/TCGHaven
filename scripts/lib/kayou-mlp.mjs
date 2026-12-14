// Kayou My Little Pony — the catalog built from Kayou's own US website (kayouofficial.com/en-US),
// the only complete English card list (no TCGplayer category exists — docs/individualgames/mlp-kayou.md).
// Pure: page HTML in, catalog cards out — no network or Firestore. catalog-sync.mjs (downloadMlp)
// fetches and writes. Tests: `npm run test:kayou-mlp`.
//
// One game, `mlp`, two lines told apart by Cardex group:
//  - the My Little Pony Trading Card Game (starter decks SD01, booster sets BP01…), and
//  - Friendship Eternal collectible cards (Moon / Star / Rainbow / Fun Moments editions).
// Each Kayou set page embeds (in its Next.js "flight" data) a `detail` object — title, line, type,
// rarity tiers, product specs with the release month — and one record per card: name, rarity, the
// printed code (`idCode`) and front/back images.
//
// Card ids come from the printed code, cleaned (never Kayou's internal `merch-…` ids, which aren't
// known to be stable): `mlp-bp01-rr02`. A Shining (※) card shares its base card's number but is a
// different, far rarer card → `-s`; a Friendship Eternal parallel (◇) the same → `-p`. Once a card
// exists its id never changes (an existing card keeps what it shows; the sync only adds).

export const MLP_IP_ID = 'ip-v6aaw7y3'   // Kayou's id for the My Little Pony brand

/** The English MLP set pages known on 2026-12-14 (22 sets, 2,909 cards). The sync also checks Kayou's
 *  IP & Collections page for new ones, so a new set needs no code change; this list is the floor. */
export const KNOWN_MLP_SERIES = [
  'series-2nicsllo', 'series-ry03llcx', 'series-27z4pa09', 'series-i9q374dz',   // BP01–BP04
  'series-3n0v86wz',                                                             // Friendships Begin bonus pack
  'series-9blxjfqa', 'series-lopk6pq7', 'series-thjm5ibc', 'series-ycaguxpv', 'series-sg84tlwq', 'series-dqaqwobk', // SD01A–F
  'series-7zzyc8zq', 'series-wusnjcxp', 'series-5r09mbdf', 'series-0m4ou242',   // Moon S1–S4
  'series-nogr2a7b',                                                             // Star S1
  'series-mjrrqnhj', 'series-6j45wgxd',                                          // Rainbow S1–S2
  'series-uwn0xy7l', 'series-bkh5xfg6', 'series-rpfua4fi', 'series-7nthr0lb',   // Fun Moments S1–S4
]

/** Cardex groups (lib/api/tcgplayerGames set types → labels, via TCGPLAYER_GAMES.mlp.setTypeLabels) */
export const MLP_SET_TYPE_LABELS = {
  booster: 'TCG — Booster Sets',
  starter: 'TCG — Starter Decks',
  moon: 'Friendship Eternal — Moon Edition',
  star: 'Friendship Eternal — Star Edition',
  rainbow: 'Friendship Eternal — Rainbow Edition',
  fun: 'Friendship Eternal — Fun Moments',
  other: 'Other',
}

// ── Reading a page ───────────────────────────────────────────────────────────

/** The page's Next.js flight data, joined into one string */
export function flightText(html) {
  const parts = []
  for (const m of String(html ?? '').matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)) {
    try { parts.push(JSON.parse(`"${m[1]}"`)) } catch { /* a chunk that isn't a plain string */ }
  }
  return parts.join('')
}

const str = (s, key) => {
  const m = new RegExp(`"${key}":"((?:[^"\\\\]|\\\\.)*)"`).exec(s)
  return m ? JSON.parse(`"${m[1]}"`) : ''
}

/** A set page → { series, cards } (null when it isn't a set page). `series`: the page's detail. */
export function parseSeriesPage(html) {
  const text = flightText(html)
  const at = text.indexOf('"detail":{')
  if (at < 0) return null
  const head = text.slice(at, text.indexOf('"cards":[', at) > 0 ? text.indexOf('"cards":[', at) : at + 20000)
  const release = /"label":"Release Date","value":"([^"]*)"/.exec(head)?.[1] ?? ''
  const model = /"label":"Model","value":"([^"]*)"/.exec(head)?.[1] ?? ''
  const series = {
    id: str(head, 'id'),
    ipId: str(head, 'ipId'),
    title: str(head, 'title'),
    typeName: str(head, 'seriesTypeName'),          // "Booster Pack", "Friendships Begin", "Moon Edition"…
    line: str(head, 'seriesTypeDescription'),       // "Trading Card Game" | "Friendship Eternal Cards"
    releaseDate: monthToDate(release),
    model,
  }
  const cards = []
  for (const m of text.matchAll(/\{"id":"merch-[^{}]*?"idCode":"[^"]*"[^{}]*\}/g)) {
    let r
    try { r = JSON.parse(m[0]) } catch { continue }
    cards.push({ kayouId: r.id, name: String(r.name ?? '').trim(), rarity: String(r.rarity ?? '').trim(), idCode: String(r.idCode ?? '').trim(), image: r.image ?? '', sortOrder: Number(r.sortOrder) || 0 })
  }
  return { series, cards }
}

/** Every series id linked from Kayou's IP & Collections page */
export function seriesIdsOf(html) {
  return [...new Set([...flightText(html).matchAll(/series-[a-z0-9]{8}/g)].map((m) => m[0]))]
}

const MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 }
/** "March 2026" → "2026-03-01" ('' when unreadable) */
/** Release months a set page doesn't give (approximate — for ordering the set list only) */
export const RELEASE_FALLBACK = { BP02: '2026-06-01' }

export function monthToDate(s) {
  const m = /([a-z]+)\s+(\d{4})/i.exec(String(s ?? ''))
  const month = m && MONTHS[m[1].toLowerCase()]
  return month ? `${m[2]}-${String(month).padStart(2, '0')}-01` : ''
}

// ── Codes, ids and sets ──────────────────────────────────────────────────────

/** A printed code → { code, shining, parallel }. Cleans Kayou's quirks: "※BP02-SPR26" (Shining),
 *  "FME03-◇N-020L1" (parallel), "※RR_※BP03-RR01" (a stray prefix), "FME-01-CR-001L5" (an extra hyphen). */
export function cleanCode(idCode) {
  let s = String(idCode ?? '').trim()
  if (s.includes('_')) s = s.slice(s.lastIndexOf('_') + 1)
  const shining = s.includes('※')
  const parallel = s.includes('◇')
  s = s.replace(/[※◇\s]/g, '').replace(/^([A-Z]+)-(\d{2})-/, '$1$2-').toUpperCase()
  return { code: s, shining, parallel }
}

/** The printed number shown on a card: the code without Friendship Eternal's rarity-level suffix */
export const numberOf = (code) => code.replace(/L\d$/, '')

/** The catalog id: `mlp-{code}` (+ `-s` Shining, `-p` parallel) — decided once, never changes.
 *  `inSet`: a Friendship Eternal card printed with ANOTHER set's code (Fun Moments S4 reprints Moon
 *  cards in a new treatment, same code — a different card) also carries the set it came in:
 *  `mlp-fme04-mlpme04-sr-001l2`. */
export function cardIdOf(idCode, inSet = '') {
  const { code, shining, parallel } = cleanCode(idCode)
  return `mlp-${inSet ? `${inSet.toLowerCase()}-` : ''}${code.toLowerCase()}${shining ? '-s' : ''}${parallel ? '-p' : ''}`
}

/** The set code a printed code names ("MLPME03-R-001L1" → "MLPME03", "TK-07" → "TK") */
export const prefixOf = (idCode) => cleanCode(idCode).code.split('-')[0]

/** Rarity as one spelling: Kayou writes Shining both "SPR※" and "※SPR" → "SPR※" */
export function cleanRarity(r) {
  const s = String(r ?? '').trim()
  return s.includes('※') ? `${s.replace(/※/g, '')}※` : s
}

/** A page's set code: the commonest code prefix among its cards ("BP01", "SD01A", "MLPME04") */
export function setCodeOf(cards) {
  const counts = new Map()
  for (const c of cards) {
    const prefix = cleanCode(c.idCode).code.split('-')[0]
    if (prefix && prefix !== 'TK' && prefix !== 'PR') counts.set(prefix, (counts.get(prefix) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
}

/** The set's name and Cardex group from the page detail */
export function setInfoOf(series) {
  const tcg = /trading card game/i.test(series.line)
  if (tcg) {
    if (/booster/i.test(series.typeName)) return { name: series.title, setType: 'booster', line: 'tcg' }
    return { name: `${series.typeName}: ${series.title}`, setType: 'starter', line: 'tcg' }   // "Friendships Begin: Rarity"
  }
  const edition = /moon/i.test(series.typeName) ? 'moon' : /star/i.test(series.typeName) ? 'star'
    : /rainbow/i.test(series.typeName) ? 'rainbow' : /fun moments/i.test(series.typeName) ? 'fun' : 'other'
  return { name: `${series.typeName} ${series.title}`, setType: edition, line: 'fe' }   // "Moon Edition Series 4"
}

// ── The catalog ──────────────────────────────────────────────────────────────

/**
 * Parsed pages (parseSeriesPage results; non-MLP ones are skipped) + the cards already in Firestore
 * (`existing`, id → doc) → { cards, sets, report }. A card already in Firestore keeps its name, set
 * and number (collectors may have logged it); only its picture is filled in if it had none.
 */
export function buildMlpCatalog(pages, { existing = new Map() } = {}) {
  const cards = new Map()
  const sets = []
  const report = { pages: 0, cards: 0, newCards: 0, existingCards: 0, sharedTcgCards: 0, codeClashes: [], noName: [], duplicates: [] }
  const mlpPages = pages.filter((p) => p?.series && p.series.ipId === MLP_IP_ID && p.cards.length)
  const infoOf = new Map(mlpPages.map((p) => [p, { ...setInfoOf(p.series), code: setCodeOf(p.cards) }]))
  const setCodes = new Set([...infoOf.values()].map((i) => i.code))
  for (const page of mlpPages) {
    const info = infoOf.get(page)
    report.pages++
    sets.push({ id: page.series.id, code: info.code, name: info.name, releaseDate: page.series.releaseDate || RELEASE_FALLBACK[info.code] || '', cardCount: page.cards.length, setType: info.setType, line: info.line, model: page.series.model })
  }
  // Two passes: every card printed with its own set's code first, then the ones printed with another
  // set's code — so a TCG card listed in two products (a starter-deck land also in the Bonus Pack, a
  // Fantasy Wonderland card in Discord!!!) belongs to the set its code names, whichever page is read first.
  const entries = []
  for (const own of [true, false]) {
    for (const page of mlpPages) {
      const info = infoOf.get(page)
      for (const c of page.cards) if ((prefixOf(c.idCode) === info.code) === own) entries.push({ page, info, c })
    }
  }
  for (const { page, info, c } of entries) {
    {
      // Kayou's listing leaves some names blank — all of Discord!!! on 2026-12-14. Shown under the
      // printed code meanwhile (the picture says which card it is); `needsName` marks them, and a name
      // staff set in Admin Catalog, or Kayou's own once it appears, is kept (below).
      const nameless = !c.name
      if (nameless) report.noName.push(`${c.idCode} in ${info.name}`)
      const prefix = prefixOf(c.idCode)
      const foreign = prefix !== info.code
      // TCG: the same printed code with the same name is the same playable card — kept once, in the
      // set its code names. Friendship Eternal: another set's code in a different edition is a
      // different printing.
      let id = cardIdOf(c.idCode, foreign && info.line === 'fe' ? info.code : '')
      const { code: printed, shining, parallel } = cleanCode(c.idCode)
      if (cards.has(id)) {
        // (a nameless one never: Discord!!!'s own Shining Gold Rares are listed under Fantasy Wonderland's
        // codes — different cards, checked by eye 2026-12-14)
        if (info.line === 'tcg' && !nameless && cards.get(id).name === c.name) { report.sharedTcgCards++; continue }
        // The same code on a different card (the Rainbow Dash deck's Cloudominium is printed SD01-ER03,
        // Sugarcube Corner's code) — its own card, carrying the set it came in
        id = cardIdOf(c.idCode, info.code)
        if (cards.has(id)) { report.duplicates.push(`${id} (${c.idCode} in ${info.name})`); continue }
        report.codeClashes.push(`${c.idCode}: ${c.name} in ${info.name}`)
      }
      const owner = foreign && info.line === 'tcg' && setCodes.has(prefix) && id === cardIdOf(c.idCode) ? [...infoOf.values()].find((i) => i.code === prefix) : info
      const fresh = {
        id,
        name: c.name || numberOf(printed),
        ...(nameless ? { needsName: true } : {}),
        number: numberOf(printed),
        set: owner.code,
        setName: owner.name,
        rarity: cleanRarity(c.rarity),
        ...(shining ? { variant: 'Shining' } : parallel ? { variant: 'Parallel' } : {}),
        imageUrl: c.image,
        line: info.line,
        kayouId: c.idCode,
        kayouSeries: page.series.id,
        marketPrice: 0,
        marketPriceFoil: 0,
      }
      const old = existing.get(id)
      if (old) {
        report.existingCards++
        // Keeps what collectors see: name / set / number / rarity stay as first written
        // …except a placeholder name (needsName) gives way to Kayou's real one when it turns up
        const name = old.needsName && !nameless ? fresh.name : old.name ?? fresh.name
        cards.set(id, { ...fresh, name, needsName: Boolean(old.needsName && nameless), number: old.number ?? fresh.number, set: old.set ?? fresh.set, setName: old.setName ?? fresh.setName, rarity: old.rarity ?? fresh.rarity, imageUrl: old.imageUrl || fresh.imageUrl })
      } else {
        report.newCards++
        cards.set(id, fresh)
      }
    }
  }
  report.cards = cards.size
  return { cards: [...cards.values()], sets, report }
}
