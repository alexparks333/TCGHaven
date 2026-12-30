// Server side of the card scanner: OCR lines from the phone → ranked catalog candidates, with
// what the scanner's tray shows (name, set, number, photo, price). Kept light on purpose — every
// scan goes through here; the full Add-Card rows (prices per printing, foil rows) are fetched by
// the review screen only for the cards actually kept. Called by app/api/cards/scan/route.ts.
// Plan: docs/card-scanner.md.

import type { CatalogKey, Game, Language } from '../types'
import { loadVisibleCatalog, invalidateCatalogCache } from '../api/catalog'
import { getPokemonSets } from '../api/pokemon'
import { getMtgSets } from '../api/mtg'
import { getSetsForGame } from '../api/search'
import { ghostPrintings } from '../printings'
import { readClues, matchScan, catalogIndex, printedName, fold, tagBonus, type ScanCandidate, type OcrLine, type ScanCard, type ScanCatalog, type ScanCatalogKey, type SlabLabel } from './scanMatch'
import { pictureSearch, pictureSimilarity, warmPictures, pictureManifest } from './picture'

export interface ScanMatch {
  key: string                 // "catalog:id"
  game: Game
  language?: Language
  id: string
  name: string
  setName: string
  number: string
  imageUrl: string
  price: number               // market price (foil when the card only comes foil)
  score: number
  why: string
  exact: boolean
  named?: boolean             // its whole name was read along the top (decide.ts trayVerdict)
  // How much the scan looks like this card's photo, by the trained picture AI (cosine similarity:
  // a right card ~0.5–0.9 on a real scan) — null when the phone sent no fingerprint or the card
  // isn't in the picture index yet (lib/scan/picture.ts, docs/scanner-ai.md)
  picture: number | null
  // Every printing the card comes in, with its price — the card sheet's Finish row. Pokémon:
  // "edition:finish" keys ("unlimited:reverse"); other games "normal" / "foil".
  printings: Array<{ key: string; label: string; price: number }>
  // The same card is also printed in the same set as a holo / non-holo with the same art: the
  // picture can't choose between them (decide.ts)
  holoTwin?: boolean
  listCopy?: boolean          // The List's reprint of another candidate (decide.ts)
  stamped?: boolean           // a stamped / signed copy of a set's card (decide.ts)
}

const EDITION_LABEL: Record<string, string> = { unlimited: '', shadowless: 'Shadowless', '1st': '1st Edition', limited: 'Limited Edition' }
const FINISH_LABEL: Record<string, string> = { normal: 'Normal', foil: 'Foil', holofoil: 'Holo', reverse: 'Reverse Holo', rainbow: 'Rainbow Foil', cold: 'Cold Foil', etched: 'Foil Etched' }

function printingsOf(card: RawCard, game: Game): ScanMatch['printings'] {
  // Never a printing the card wasn't made in (lib/printings.ts ghostPrintings)
  const ghosts = ghostPrintings(game, card)
  const vp = card.variantPrices && ghosts.length
    ? Object.fromEntries(Object.entries(card.variantPrices).filter(([k]) => !ghosts.includes(k)))
    : card.variantPrices
  if (vp && Object.keys(vp).length) {
    const order = ['unlimited', 'shadowless', '1st', 'limited'], fin = ['normal', 'foil', 'holofoil', 'reverse', 'rainbow', 'cold', 'etched']
    return Object.entries(vp)
      .map(([key, price]) => {
        const [edition, finish] = key.split(':')
        // Yu-Gi-Oh! has editions only (its foil is the rarity): "1st Edition" / "Unlimited" / "Limited Edition"
        const label = game === 'yugioh'
          ? (edition === 'unlimited' ? 'Unlimited' : EDITION_LABEL[edition] ?? edition)
          : [EDITION_LABEL[edition] ?? edition, finish === 'holofoil' && game === 'lorcana' ? 'Holofoil' : finish === 'normal' && game === 'mtg' ? 'Nonfoil' : FINISH_LABEL[finish] ?? finish].filter(Boolean).join(' ')
        return { key, label, price, o: order.indexOf(edition) * 10 + fin.indexOf(finish) }
      })
      .sort((a, b) => a.o - b.o)
      .map(({ key, label, price }) => ({ key, label, price }))
  }
  const regular = card.marketPrice ?? 0, foil = card.marketPriceFoil ?? 0
  const out: ScanMatch['printings'] = []
  if (regular > 0) out.push({ key: 'normal', label: 'Normal', price: regular })
  if (foil > 0 && foil !== regular) out.push({ key: 'foil', label: 'Foil', price: foil })
  return out
}

const GAME_CATALOGS: Record<Game, ScanCatalogKey[]> = {
  pokemon: ['pokemon', 'pokemon-jp'],
  lorcana: ['lorcana'],
  riftbound: ['riftbound'],
  onepiece: ['onepiece'],
  mtg: ['mtg'],
  yugioh: ['yugioh'],
  swu: ['swu'],
  gundam: ['gundam'],
  fab: ['fab'],
  digimon: ['digimon'],
  palworld: ['palworld'],
  cyberpunk: ['cyberpunk'],
  mlp: [],   // not scannable yet — no picture index or code reading for Kayou cards (docs/individualgames/mlp-kayou.md §10)
}

type RawCard = ScanCard & { rarity?: string; hidden?: boolean; imageUrl?: string; marketPrice?: number; marketPriceFoil?: number; variantPrices?: Record<string, number> }

// Magic's set sizes and years: before 2014 a card prints "244/249" and "© 2013", no set code
// (scanMatch.ts). Kept for a day, refreshed behind the scans; a scan never waits more than
// MTG_SETS_WAIT_MS for Scryfall — without the list, cards match by set code and name as before.
const MTG_SETS_FRESH_MS = 24 * 60 * 60 * 1000
const MTG_SETS_WAIT_MS = 3000
let mtgSets: { at: number; sets: NonNullable<ScanCatalog['sets']> } | null = null
let mtgSetsLoading: Promise<void> | null = null
async function mtgScanSets(): Promise<NonNullable<ScanCatalog['sets']>> {
  if (!mtgSets || Date.now() - mtgSets.at > MTG_SETS_FRESH_MS) {
    mtgSetsLoading ??= getMtgSets()
      .then((sets) => {
        const sized = sets.filter((s) => s.cardCount > 0)
        if (sized.length) mtgSets = { at: Date.now(), sets: sized.map((s) => ({ id: s.code, name: s.name, total: s.cardCount, ...(s.printedSize && { printedTotal: s.printedSize }), year: parseInt(s.releaseDate, 10) || 0 })) }
      })
      .catch(() => {})
      .finally(() => { mtgSetsLoading = null })
    if (!mtgSets) await Promise.race([mtgSetsLoading, new Promise((r) => setTimeout(r, MTG_SETS_WAIT_MS))])
  }
  return mtgSets?.sets ?? []
}

async function scanCatalog(key: ScanCatalogKey): Promise<ScanCatalog & { cards: RawCard[] }> {
  const cards = await loadVisibleCatalog<RawCard>(key as CatalogKey)
  if (key === 'pokemon') {
    const sets = await getPokemonSets().catch(() => [])
    return { key, cards, sets: sets.map((s) => ({ id: s.id, name: s.name, total: s.total, ...(s.printedTotal && { printedTotal: s.printedTotal }) })) }
  }
  if (key === 'pokemon-jp') {
    const sets = await getSetsForGame('pokemon', 'ja').catch(() => [])
    return { key, cards, sets: sets.map((s) => ({ id: s.code, name: s.name, total: s.cardCount })) }
  }
  if (key === 'mtg') return { key, cards, sets: await mtgScanSets() }
  return { key, cards }
}

function catalogsFor(games: Game[]) {
  return Array.from(new Set(games.flatMap((g) => GAME_CATALOGS[g] ?? [])))
}

export function cleanLines(raw: unknown): OcrLine[] {
  if (!Array.isArray(raw)) return []
  const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(1, v)) : 0)
  return raw.slice(0, 240).flatMap((l) => {
    const text = typeof l?.text === 'string' ? l.text.slice(0, 200) : ''
    return text.trim() ? [{ text, x: num(l.x), y: num(l.y), w: num(l.w), h: num(l.h) }] : []
  })
}

/** Loads the catalogs and builds their lookups — the scanner calls this as it opens, so the first
 *  card doesn't wait for a cold server */
export async function warmScanner(games: Game[]): Promise<void> {
  const keys = catalogsFor(games)
  const [catalogs] = await Promise.all([loadCatalogsChecked(keys), warmPictures(keys)])
  for (const c of catalogs) catalogIndex(c)
}

/** The server can't answer a scan properly right now — the route answers 503 "busy" and the phone
 *  tries again, rather than guessing from a catalog that's missing cards */
export class ScannerUnavailable extends Error {}

// A loaded catalog must have at least this share of the cards its picture index holds (the index
// is every visible card with a photo, so a healthy catalog has as many or more)
const CATALOG_FLOOR = 0.8

/** The catalogs a scan is matched against, checked first: one that came back empty or far too
 *  small (a failed read on a cold server) is loaded again, and if it's still short the scan is
 *  refused. On 2026-11-13 servers that had lost the English Pokémon catalog answered clearly read
 *  Jigglypuff and Dark Vileplume scans with Japanese and Magic cards. */
async function loadCatalogsChecked(keys: ScanCatalogKey[]) {
  const manifest = await pictureManifest().catch(() => null)
  const short = (c: { key: ScanCatalogKey; cards: unknown[] }) =>
    c.cards.length < Math.max(1, Math.floor((manifest?.catalogs[c.key]?.count ?? 0) * CATALOG_FLOOR))
  let catalogs = await Promise.all(keys.map(scanCatalog))
  const bad = catalogs.filter(short)
  if (bad.length === 0) return catalogs
  console.warn(`Scanner: catalog too small, loading again — ${bad.map((c) => `${c.key} ${c.cards.length}`).join(', ')}`)
  for (const c of bad) invalidateCatalogCache(c.key as CatalogKey)
  catalogs = await Promise.all(keys.map(scanCatalog))
  const still = catalogs.filter(short)
  if (still.length) throw new ScannerUnavailable(`catalog too small: ${still.map((c) => `${c.key} ${c.cards.length}`).join(', ')}`)
  return catalogs
}

/** "Unown [B]" and "Unown" are the same printed name */
const baseName = (name: string) => fold(printedName(name))

// Cards the picture search brings in that the text didn't find: how many, and how alike they must
// be to be worth offering (a right card scores ~0.5–0.9 on a real scan; docs/scanner-ai.md)
const PICTURE_HITS = 8
const PICTURE_WAIT_MS = 3000
const PICTURE_HIT_MIN = 0.42

/** A graded slab's label, when the scan was of one — the review screen fills in the grade */
export type ScanSlab = Pick<SlabLabel, 'company' | 'grade' | 'cert'>

/** What the phone's barcode reader found (a graded slab's label: the cert, as a number or a link) */
export function cleanBarcodes(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((b): b is string => typeof b === 'string' && b.length > 0).slice(0, 6).map((b) => b.slice(0, 200)) : []
}

export async function matchScannedCard(lines: OcrLine[], games: Game[], fingerprints: Float32Array[] = [], barcodes: string[] = []): Promise<{ candidates: ScanMatch[]; slab: ScanSlab | null }> {
  const keys = catalogsFor(games)
  // A fresh server has no picture indexes yet: they load alongside the catalogs (which the scan
  // waits for anyway), plus a little longer — runs of scans used to go without the AI after every
  // new server (2026-11-13). Never more than PICTURE_WAIT_MS past the catalogs.
  const pictures = fingerprints.length ? warmPictures(keys) : null
  const catalogs = await loadCatalogsChecked(keys)
  if (pictures) await Promise.race([pictures, new Promise((r) => setTimeout(r, PICTURE_WAIT_MS))])
  let hits: ReturnType<typeof pictureSearch> = []
  try { hits = pictureSearch(fingerprints, keys, PICTURE_HITS) } catch { /* no picture search this time */ }
  const clues = readClues(lines, barcodes)
  const slab = clues.slab ? { company: clues.slab.company, grade: clues.slab.grade, cert: clues.slab.cert } : null
  const found = lines.length ? matchScan(clues, catalogs) : []
  // The picture's look-alikes the text didn't bring in (an old card with no number, a Japanese
  // name, glare over the code) — offered, never added without asking (exact: false)
  const have = new Set(found.map((c) => `${c.catalog}:${c.id}`))
  // A name read off the card that many printings share (24+ Unowns) brings in only some of them;
  // a picture find with that same name gets the name's text score — it's one of those cards, and
  // decide.ts's "name + clear picture" rule can then name it (a real Unown B scan, 2026-11-10)
  // (the name's score without its own card's letter bonus — "Unown [C]" read in the text must not
  // carry over to a picture find that's Unown [Z]: each gets its own, tagBonus)
  const nameScore = new Map<string, number>()
  for (const c of found) {
    const k = baseName(c.name), sc = c.score - tagBonus(c.name, clues)
    if (!c.exact && c.why.startsWith('name') && (nameScore.get(k) ?? -1) < sc) nameScore.set(k, sc)
  }
  for (const h of hits) {
    if (h.similarity < PICTURE_HIT_MIN || have.has(`${h.catalog}:${h.id}`)) continue
    const cat = catalogs.find((x) => x.key === h.catalog)
    const card = cat && (catalogIndex(cat).byId.get(h.id) as RawCard | undefined)
    if (!card) continue // hidden or gone from the catalog since it was fingerprinted
    // One digit of the number misread ("53/111" for Aerodactyl GL 55/111): the picture is sure, and
    // the name read, the set's size and every other digit fit
    if (h.catalog === 'pokemon' && h.similarity >= 0.7) {
      const ix = catalogIndex(cat!), size = [ix.totals.get(card.set ?? ''), ix.printed.get(card.set ?? '')]
      const own = baseName(card.name).split(' '), num = String(card.number).replace(/^0+/, '')
      const f = clues.fractions.find((x) => !x.pre && size.includes(x.den) && x.num !== num && x.num.length === num.length && num.length >= 2 && Array.from(num).filter((d, i) => d !== x.num[i]).length === 1)
      const nameFits = clues.topLines.some((l) => { const w = fold(l).split(' ')[0]; return w.length >= 4 && w === own[0] })
      if (f && nameFits) {
        found.push({ catalog: h.catalog, id: h.id, name: card.name, score: 95, why: `number ${num}/${f.den} (read ${f.num}) + picture`, exact: true })
        have.add(`${h.catalog}:${h.id}`)
        continue
      }
    }
    const named = nameScore.get(baseName(card.name))
    const wholeName = found.some((c) => c.named && baseName(c.name) === baseName(card.name))
    found.push(named !== undefined
      ? { catalog: h.catalog, id: h.id, name: card.name, score: Math.max(0, Math.min(100, named + tagBonus(card.name, clues))), why: 'name + picture', exact: false, ...(wholeName && { named: true }) }
      : { catalog: h.catalog, id: h.id, name: card.name, score: 0, why: 'picture', exact: false })
    have.add(`${h.catalog}:${h.id}`)
  }
  // Holo twins: one card printed as a holo and again as a non-holo with the same art in one set
  // (Jungle, Fossil, Team Rocket…) — the picture can't tell them apart, only the number can
  // (decide.ts). Marked when both are candidates: same name, same set, one "Holo" rarity, one not.
  const holoTwin = new Set<string>()
  {
    const groups = new Map<string, Array<{ key: string; holo: boolean }>>()
    for (const c of found) {
      const cat = catalogs.find((x) => x.key === c.catalog)
      const card = cat && (catalogIndex(cat).byId.get(c.id) as (RawCard & { rarity?: string }) | undefined)
      if (!card?.set) continue
      const g = `${c.catalog}|${card.set}|${baseName(c.name)}`
      groups.set(g, [...(groups.get(g) ?? []), { key: `${c.catalog}:${c.id}`, holo: /holo/i.test(String(card.rarity ?? '')) }])
    }
    for (const g of Array.from(groups.values())) if (g.some((x) => x.holo) && g.some((x) => !x.holo)) for (const x of g) holoTwin.add(x.key)
  }
  // Stamped / signed copies (League, World Championship decks, Prize Pack): same number and art as
  // the set's own card, a few words in brackets apart
  const stamped = new Set<string>()
  for (const c of found) {
    const card = catalogIndex(catalogs.find((x) => x.key === c.catalog)!).byId.get(c.id) as RawCard | undefined
    if (c.catalog === 'pokemon' && /world championship|league|prize pack/i.test(String(card?.setName ?? ''))) stamped.add(`${c.catalog}:${c.id}`)
  }
  // The List reprints a card with its own number ("M14-196"), the same but for a tiny symbol: the
  // original comes first (as it already does when its number is read)
  const listCopy = new Set<string>()
  for (const c of found) {
    const m = c.catalog === 'mtg' ? /^([A-Z0-9]{3,5})-(.+)$/.exec(String(catalogIndex(catalogs.find((x) => x.key === 'mtg')!).byId.get(c.id)?.number ?? '')) : null
    if (m && found.some((o) => { const k = o.catalog === 'mtg' && catalogIndex(catalogs.find((x) => x.key === 'mtg')!).byId.get(o.id); return !!k && k.set === m[1].toLowerCase() && String(k.number) === m[2] })) listCopy.add(`${c.catalog}:${c.id}`)
  }
  let sims: Array<number | null> = found.map(() => null)
  try { sims = pictureSimilarity(fingerprints, found.map((c) => ({ catalog: c.catalog, id: c.id }))) } catch { /* text only */ }
  return { slab, candidates: found.flatMap((c, i) => {
    const cat = catalogs.find((x) => x.key === c.catalog)
    const card = cat && (catalogIndex(cat).byId.get(c.id) as RawCard | undefined)
    if (!card) return []
    const regular = card.marketPrice ?? 0, foil = card.marketPriceFoil ?? 0
    return [{
      key: `${c.catalog}:${c.id}`,
      game: c.catalog === 'pokemon-jp' ? 'pokemon' as Game : c.catalog,
      ...(c.catalog === 'pokemon-jp' && { language: 'ja' as Language }),
      id: c.id,
      name: c.name,
      setName: String(card.setName ?? ''),
      number: String(card.number ?? ''),
      imageUrl: card.imageUrl ?? '',
      price: regular > 0 ? regular : foil,
      score: c.score,
      why: c.why,
      exact: c.exact,
      ...(c.named && { named: true }),
      picture: sims[i] === null ? null : Math.round(sims[i]! * 1000) / 1000,
      printings: printingsOf(card, c.catalog === 'pokemon-jp' ? 'pokemon' : c.catalog),
      ...(listCopy.has(`${c.catalog}:${c.id}`) && { listCopy: true }),
      ...(stamped.has(`${c.catalog}:${c.id}`) && { stamped: true }),
      ...(holoTwin.has(`${c.catalog}:${c.id}`) && { holoTwin: true }),
    }]
  }) }
}
