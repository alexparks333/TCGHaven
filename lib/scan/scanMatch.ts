// The card scanner's text matcher: what the phone read off a card (Apple Vision OCR, in the
// iPhone app's native scanner — ios/App/App/CardScanner.swift) → which catalog cards it can be.
// Plan and research: docs/card-scanner.md.
//
// Every game prints an identifier at the bottom of the card, and that's what pins down the exact
// printing (the picture alone confuses reprints of the same art):
//
//   Pokémon (EN)   "025/198", "TG05/TG30", "SWSH123" (black-star promo)
//   Pokémon (JP)   "001/066" + the set mark ("SV4K", "M6a") — the catalog's set names start with it
//   One Piece      "OP05-119", "ST01-012", "P-001" — reprints (The Best, Super Pre-Release…) keep
//                  the original code, so it's read from the card id, not the set it's sold in
//   Lorcana        "143/204 • EN • 10" — number / total • language • set number
//   Riftbound      "OGN • 048/298"
//   Magic          "0280" + "BLB • EN" (modern) or "123/264" + "M20 • EN"
//
// The name (fuzzy, OCR-tolerant) confirms it, and is the fallback when no code could be read.
// Candidates that still tie (One Piece parallels share a code and name; Pokémon reprints share a
// number) are separated by the native picture comparison — lib/scan/decide.ts combines the two.
//
// Self-contained (no imports) so `npm run test:scan` runs it straight under Node.

export interface OcrLine {
  text: string
  // Position on the flattened, upright card, 0–1 from the top-left
  x: number
  y: number
  w: number
  h: number
}

export interface ScanCard {
  id: string
  name: string
  number: string
  set?: string
  setName?: string
  setCode?: string
  publicCode?: string
}

// (".ts" spelled out: the scan tests run this file directly in Node — tsconfig allowImportingTsExtensions)
import { POKEMON_JA_NAMES } from './pokemonJaNames.ts'

export type ScanCatalogKey = 'pokemon' | 'pokemon-jp' | 'lorcana' | 'riftbound' | 'onepiece' | 'mtg' | 'yugioh'
  | 'swu' | 'gundam' | 'fab' | 'digimon' | 'palworld' | 'cyberpunk'

export interface ScanCatalog {
  key: ScanCatalogKey
  cards: ScanCard[]
  // Pokémon sets (EN: id + total incl. secret rares; JP: id + name "SV4K: Ancient Roar")
  sets?: Array<{ id: string; name: string; total?: number; printedTotal?: number; year?: number }>
}

export interface ScanCandidate {
  catalog: ScanCatalogKey
  id: string
  name: string
  score: number   // 0–100 from the text alone
  why: string     // what matched — for the tray and for debugging
  // An identifier was read (number, code), or the name belongs to one card only. False = found by
  // a name many printings share — never added without asking.
  exact: boolean
  named?: boolean // its whole name was read along the top (decide.ts trayVerdict: asked about, not dropped)
}

export interface ScanClues {
  fractions: Array<{ pre: string; num: string; suf: string; den: number }>
  letterNums: Array<{ letter: string; den: number; read: boolean }> // Unown "B/28" — a letter for a number (read: printed as a letter, not a look-alike digit)
  promos: string[]            // Pokémon black-star numbers: "SWSH123", "SM60"
  starPromo: Array<{ set: string; num: string }> // "SVP 085" → svp / 85
  opCodes: string[]           // "OP05-119", "P-001"
  ygoCodes: string[]          // dash codes (ygoKey): Yu-Gi-Oh! "MAMS-EN001", Gundam "GD01-118", Digimon "BT26-066" / "ST1-01", Palworld "EBP01-001"
  fabCodes: string[]          // Flesh and Blood: "WTR040", "MON155"
  jpPromos: Array<{ num: string; mark: string }> // "388/SM-P" → 388 in the "SM-P" promo set
  lorcanaSet: string[]        // "• EN • 10" → "10"
  mtgSets: string[]           // "BLB • EN" → "blb"
  bottomTokens: string[]      // short words near the bottom (set codes, Japanese set marks)
  bottomNumbers: string[]     // bare numbers near the bottom (MTG collector numbers)
  loneNumbers: string[]       // a number alone on its line low on the card ("95a" on e-Card era Pokémon)
  nameLines: string[]         // the biggest text — most likely the card name
  topLines: string[]          // text along the top edge, where Pokémon and Magic print the name
  words: Set<string>          // every folded word read, for name matching
  tags: Set<string>           // a name with a bracketed letter in the card's text, "unown:C" ("as long as Unown [C] is…")
  japanese: boolean
  jaNames: string[]           // a Japanese card's Pokémon name, translated ("リザードンex" → "charizard ex"), folded
  pokemonWords: boolean       // "HP", "Weakness", "Retreat" — printed on every Pokémon card
  slab: SlabLabel | null      // a graded card's label (PSA / CGC / BGS / SGC), when one was read
  riftboundPromo: boolean     // "156/219 • P" — the promo mark after a Riftbound number
  glued: Array<{ num: string; suf: string; den: number }> // "104/1140" (a rarity mark read as a digit), "69132" (the slash lost): only with the set's size and the name
  lines: Set<string>          // every whole line read, folded
  highLines: Set<string>      // …the ones in the top quarter (a pile shows the card behind's name above)
  cutSizes: number[]          // "/272": a set size whose number was cut off or unread
  years: number[]             // Magic's copyright line: "© 2013 Wizards of the Coast"
  yugiohWords: boolean        // "ATK/", "DEF/", "[Spell Card]" — printed on Yu-Gi-Oh! cards only
}

/** What a grading company's label says. PSA's, for example:
 *    2022 POKEMON SWSH        #TG30
 *    FA/MEW VMAX              MINT
 *    LOST ORIGIN              9
 *                             140713476        */
export interface SlabLabel {
  company: 'PSA' | 'CGC' | 'BGS' | 'SGC' | ''
  grade: string        // "9", "10", "8.5", "Authentic"
  cert: string
  number: string       // "TG30"
  game: ScanCatalogKey | null
  text: string[]       // the label's other lines: name, set, variant ("FA/MEW VMAX", "LOST ORIGIN")
}

// ── Text helpers ────────────────────────────────────────────────────────────

export function fold(s: string): string {
  return String(s ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’‘`ʼ´]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** "025" → "25", "TG05" → "tg5", "4a" → "4a" — same key on both sides of a comparison */
export function numKey(s: string | undefined): string {
  return fold(String(s ?? '').split('/')[0]).replace(/\d+/g, (d) => String(parseInt(d, 10))).replace(/ /g, '')
}

// OCR slips inside a card number: O for 0, l / I / | for 1, S for 5. Only applied to the digit
// part of something already shaped like "123/456", so real letters elsewhere are left alone.
const DIGITISH = '[0-9OoIlS|]'
function toDigits(s: string): string {
  return s.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/S/g, '5')
}

// Cyrillic / Greek letters Vision sometimes reads in place of Latin ones ("Sv6а" with a Cyrillic а)
const HOMOGLYPHS: Record<string, string> = {
  'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x', 'к': 'k', 'м': 'm', 'т': 't', 'в': 'b', 'н': 'h',
  'А': 'A', 'В': 'B', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O', 'Р': 'P', 'С': 'C', 'Т': 'T', 'Х': 'X', 'У': 'Y',
  'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I', 'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T', 'Υ': 'Y', 'Χ': 'X',
  // …and digits: Cyrillic З for 3 ("TGЗ0/TG30" — read off a real Mew VMAX), б for 6, Ч for 4, О for 0
  'З': '3', 'з': '3', 'б': '6', 'Б': '6', 'Ч': '4', 'І': 'I', 'і': 'i', 'Ѕ': 'S', 'ѕ': 's', 'Ј': 'J', 'ј': 'j', 'Ү': 'Y',
  '•': '•', '・': '•', '／': '/',
}
function latin(s: string): string {
  let out = ''
  for (const ch of s) out += HOMOGLYPHS[ch] ?? ch
  return out
}

function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let rowMin = i
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      rowMin = Math.min(rowMin, cur[j])
    }
    if (rowMin > max) return max + 1
    prev = cur
  }
  return prev[b.length]
}

/** The name as printed on the card: catalog suffixes for stamps and variants aren't
 *  ("Pumpkaboo (Pokemon League) [4th Place]" → "Pumpkaboo", "Yone (Signature)" → "Yone",
 *  "Daybreak Ranger // Nightfall Predator" → "Daybreak Ranger"). A name's own brackets stay:
 *  One Piece's "Mr.3(Galdino)" has no space before them. */
export function printedName(name: string): string {
  return name.split(' // ')[0].replace(/\s+[([][^)\]]*[)\]]/g, '').trim() || name
}

/** "Unown [C]" read in the text: +12 for that letter's card, −12 for another letter's (0 when the
 *  card has no bracketed letter, or none was read) */
export function tagBonus(name: string, clues: Pick<ScanClues, 'tags'>): number {
  const tag = /\s\[([A-Za-z!?])\]/.exec(name.split(' // ')[0])
  if (!tag || !clues.tags.size) return 0
  const base = fold(printedName(name))
  if (clues.tags.has(`${base}:${tag[1].toUpperCase()}`)) return 12
  return Array.from(clues.tags).some((t) => t.startsWith(`${base}:`)) ? -12 : 0
}

/** How much of a card name was read on the card, 0–1 (OCR slips of a letter or two allowed) */
export function nameScore(name: string, words: Set<string>): number {
  const tokens = fold(name).split(' ').filter((t) => t.length >= 2)
  if (tokens.length === 0) return 0
  let got = 0
  for (const t of tokens) {
    if (words.has(t)) { got += 1; continue }
    if (t.length < 4) continue
    const max = t.length >= 7 ? 2 : 1
    for (const w of Array.from(words)) {
      if (editDistance(t, w, max) <= max) { got += 0.8; break }
    }
  }
  return got / tokens.length
}

const HP_NOISE = /\b(?:hp\s?\d{2,3}|\d{2,3}\s?hp|basic|stage\s?[12]|mega|evolves from.*)\b/gi

// ── Reading the clues off the OCR lines ─────────────────────────────────────

// "025/198", "TG05/TG30", "F091/086" (a regulation mark glued on), "226*/219" (Riftbound signature)
// Digits OCR reads in place of a letter printed as a card number
const LETTER_LOOKALIKES: Record<string, string[]> = { '8': ['B'], '0': ['O', 'D', 'Q'], '1': ['I', 'L'], '5': ['S'], '2': ['Z'], '6': ['G'], '4': ['A'], '7': ['T'] }
const FRACTION = new RegExp(`(?:^|[^A-Za-z0-9])([A-Z]{0,4}?)(${DIGITISH}{1,3})([a-z*]?)\\s?\\/\\s?(?:[A-Z]{0,4})\\s?(${DIGITISH}{2,3})(?![0-9])`, 'g')

export function readClues(lines: OcrLine[], barcodes?: string[]): ScanClues {
  const clues: ScanClues = {
    fractions: [], letterNums: [], promos: [], starPromo: [], opCodes: [], ygoCodes: [], fabCodes: [], jpPromos: [], lorcanaSet: [], mtgSets: [], loneNumbers: [],
    bottomTokens: [], bottomNumbers: [], nameLines: [], words: new Set(), tags: new Set(), japanese: false, jaNames: [], pokemonWords: false, slab: null, riftboundPromo: false, topLines: [], yugiohWords: false, years: [], cutSizes: [], glued: [], lines: new Set(), highLines: new Set(),
  }
  const add = <T>(arr: T[], v: T, same: (a: T) => boolean) => { if (!arr.some(same)) arr.push(v) }

  // One or two stray characters are a misread, not a Japanese card: a "山" read off Pharika's Chosen
  // switched off its name check and it came back as Dedenne (2026-12-29). Real ones read 8+.
  clues.japanese = lines.reduce((n, l) => n + (String(l.text ?? '').match(/[\u3040-\u30ff\u4e00-\u9faf\uff66-\uff9f]/g)?.length ?? 0), 0) >= 3

  for (const line of lines) {
    const raw = String(line.text ?? '').slice(0, 200)
    const text = latin(raw)
    for (const w of fold(text).split(' ')) if (w) clues.words.add(w)
    clues.lines.add(fold(text))
    if (line.y < 0.25) clues.highLines.add(fold(text))
    if (line.y > 0.8) {
      const glue = (num: string, suf: string, den: string) => {
        const g = { num: String(parseInt(num, 10)), suf, den: parseInt(den, 10) }
        if (g.den >= 20 && g.num !== '0') add(clues.glued, g, (o) => o.num === g.num && o.suf === g.suf && o.den === g.den)
      }
      for (const m of Array.from(text.matchAll(/(?<!\d)(\d{1,3})([a-z]?)\s?\/\s?(\d{2,3})\d(?!\d)/g))) glue(m[1], m[2], m[3])
      for (const m of Array.from(text.matchAll(/(?<![\d/])(\d{5,6})(?![\d/])/g))) for (const at of [2, 3]) if (m[1].length - at >= 2 && m[1].length - at <= 3) glue(m[1].slice(0, at), '', m[1].slice(at))
    }
    // Old Unowns print only "Unown" as the name; the letter is in the text ("Unown [C]", or "(C]")
    for (const m of Array.from(text.matchAll(/([A-Za-z][A-Za-z'-]+)\s?[[(]\s?([A-Z!?])\s?[\])]/g))) clues.tags.add(`${fold(m[1])}:${m[2]}`)

    for (const m of Array.from(text.matchAll(FRACTION))) {
      const digits = toDigits(m[2]), den = parseInt(toDigits(m[4]), 10)
      // At least one real digit on each side — "SOS/OIL" is not a card number
      if (!/\d/.test(m[2]) || !/\d/.test(m[4]) || !den) continue
      const num = String(parseInt(digits, 10))
      const pre = m[1], suf = m[3] ?? ''
      add(clues.fractions, { pre, num, suf, den }, (o) => o.pre === pre && o.num === num && o.suf === suf && o.den === den)
      // A single letter in front is usually the regulation mark, not part of the number
      if (pre.length === 1) add(clues.fractions, { pre: '', num, suf, den }, (o) => o.pre === '' && o.num === num && o.suf === suf && o.den === den)
    }
    // A letter for a number: Unseen Forces' Unowns print "B/28". OCR reads the B as itself or as
    // "8" (and other letters as look-alike digits) — both are kept; a look-alike counts for less
    for (const m of Array.from(text.matchAll(/(?:^|[^A-Za-z0-9])([A-Z0-9])\s?\/\s?(\d{2})(?![0-9])/g))) {
      const den = parseInt(m[2], 10)
      const letters = /[A-Z]/.test(m[1]) ? [m[1]] : (LETTER_LOOKALIKES[m[1]] ?? [])
      for (const letter of letters) {
        const read = letter === m[1]
        add(clues.letterNums, { letter, den, read }, (o) => o.letter === letter && o.den === den && (o.read || !read))
      }
    }
    if (/\d{2,3}\s?\/\s?\d{2,3}\s?[•·]\s?P\b/.test(text)) clues.riftboundPromo = true
    // Japanese promos: "388/SM-P", "010/PCG-P", "004/BW-P"
    for (const m of Array.from(text.matchAll(/(\d{3})\s?\/\s?([A-Za-z]{1,4}-?P)\b/g))) {
      const jp = { num: String(parseInt(m[1], 10)), mark: m[2].toLowerCase() }
      add(clues.jpPromos, jp, (o) => o.num === jp.num && o.mark === jp.mark)
    }
    for (const m of Array.from(text.matchAll(/\b(SWSH|SM|XY|BW|DP|HGSS)\s?(\d{1,3})\b/g))) {
      const p = `${m[1]}${parseInt(m[2], 10)}`
      add(clues.promos, p, (o) => o === p)
    }
    for (const m of Array.from(text.matchAll(/\b(SVP|MEP)\b\D{0,6}(\d{1,3})\b/g))) {
      const s = { set: m[1].toLowerCase(), num: String(parseInt(m[2], 10)) }
      add(clues.starPromo, s, (o) => o.set === s.set && o.num === s.num)
    }
    // Yu-Gi-Oh!: "MAMS-EN001", "LOB-001", "LOB-E001", "DB1-EN001" — anywhere on the card (it sits
    // under the artwork, not along the bottom); an O read (or typed by TCGplayer) for a 0 is a 0
    for (const m of Array.from(text.toUpperCase().matchAll(/\b([A-Z0-9]{2,5})\s?-\s?([A-Z]{0,2}?)([0-9O]{3})(?![0-9])/g))) {
      if (!/[A-Z]/.test(m[1]) || !/\d/.test(m[3].replace(/O/g, ''))) continue
      const c = ygoKey(`${m[1]}-${m[2]}${m[3]}`)
      add(clues.ygoCodes, c, (o) => o === c)
    }
    // Digimon starter decks print a two-digit number: "ST1-01", "ST17-12"
    for (const m of Array.from(text.toUpperCase().matchAll(/\b([A-Z]{2,3}[0-9]{1,2})\s?-\s?([0-9O]{2})(?![0-9])/g))) {
      if (!/\d/.test(m[2].replace(/O/g, ''))) continue
      const c = ygoKey(`${m[1]}-${m[2]}`)
      add(clues.ygoCodes, c, (o) => o === c)
    }
    // Flesh and Blood: three letters + three digits, "WTR040", "MON155" (O read for 0 allowed)
    for (const m of Array.from(text.toUpperCase().matchAll(/\b([A-Z]{3})\s?([0-9O]{3})\b/g))) {
      if (!/\d/.test(m[2])) continue
      const c = `${m[1]}${m[2].replace(/O/g, '0')}`
      add(clues.fabCodes, c, (o) => o === c)
    }
    if (/\b(ATK|DEF)\s?\//i.test(text) || /\[(spell|trap) card\]/i.test(text)) clues.yugiohWords = true
    // "OP05-119", "OPO4-021" (O for 0), "OP17-042E" (the rarity glued on)
    for (const m of Array.from(text.toUpperCase().matchAll(/\b(OP|ST|EB|PRB|GC)\s?([0-9O]{2})\s?[-–—]\s?([0-9O]{3})/g))) {
      if (!/\d/.test(m[2] + m[3])) continue
      const c = `${m[1]}${m[2].replace(/O/g, '0')}-${m[3].replace(/O/g, '0')}`
      add(clues.opCodes, c, (o) => o === c)
    }
    for (const m of Array.from(text.toUpperCase().matchAll(/(?:^|[^A-Z0-9])P\s?[-–—]\s?(\d{3})(?![0-9])/g))) {
      const c = `P-${m[1]}`
      add(clues.opCodes, c, (o) => o === c)
    }
    for (const m of Array.from(text.matchAll(/\b(EN|FR|DE|IT|JA|ZH|ES)\s?[•·.*-]?\s?(\d{1,2})\b/g))) {
      const s = String(parseInt(m[2], 10))
      add(clues.lorcanaSet, s, (o) => o === s)
    }
    // ("ORI -EN", "DDP: EN", "KTK - EN", "DDP EN": the dot is misread or lost; "OGWIEN": read as a letter)
    for (const m of [...Array.from(text.replace(/İ/g, 'I').matchAll(/\b([A-Z0-9]{3,5})(?:\s?[•·*.:+–—-]\s?|\s)(EN|JP|JA|FR|DE|IT|ES|PT|KO|RU|ZHS|ZHT|PH)\b/g)),
      ...Array.from(text.matchAll(/\b([A-Z][A-Z0-9]{2})[Il|1](EN)\b/g))]) {
      const s = m[1].toLowerCase()
      add(clues.mtgSets, s, (o) => o === s)
    }
    // e-Card era Pokémon print the number on its own ("95a"), no "/total"
    // (a damage number like "40" can sit alone low on a card too — so only right at the bottom
    // edge, or with a version letter)
    const lone = text.trim().match(/^(\d{1,3})([a-z]?)$/)
    if (lone && (line.y >= 0.9 || lone[2])) {
      const n = `${parseInt(lone[1], 10)}${lone[2] ?? ''}`
      add(clues.loneNumbers, n, (o) => o === n)
    }
    if (line.y + line.h >= 0.8) {
      // the copyright line's (last) year — only beside something like "Wizards of the Coast"
      if (/w\w{0,3}[rz]\w*|coa|cou|goa|cea/i.test(text)) {
        const ys = Array.from(text.matchAll(/(?<!\d)((?:19|20)\d{2})(?!\d)/g)).map((m) => +m[1]).filter((y) => y >= 1993 && y <= 2030)
        if (ys.length) add(clues.years, Math.max(...ys), (o) => o === Math.max(...ys))
      }
      // Set codes and marks: "OGN", "BLB", "SV4K", "SM2+", "M6a" — also "SM 9b" read as two words,
      // and "s1la" (S11a with a 1 read as l)
      const parts = text.split(/[\s•·*|/]+/).map((p) => p.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9+]+$/g, '')).filter(Boolean)
      const tokens = [...parts]
      for (let i = 0; i + 1 < parts.length; i++) {
        if (/^[A-Za-z]{1,3}$/.test(parts[i]) && /^\d/.test(parts[i + 1])) tokens.push(parts[i] + parts[i + 1])
      }
      for (const t of tokens) {
        if (!/^[A-Za-z]{1,4}[\dl]{0,2}[a-zA-Z+]?$/.test(t)) continue
        for (const v of [t, t.slice(0, 1) + t.slice(1).replace(/l(?=\d|[a-z]?$)/g, '1')]) add(clues.bottomTokens, v, (o) => o === v)
      }
      for (const m of Array.from(text.matchAll(/(?:^|[^0-9\s])\s*\/\s?(\d{2,3})(?!\d)/g))) add(clues.cutSizes, parseInt(m[1], 10), (o) => o === parseInt(m[1], 10))
      // (never the end of a cut-off year: "5 Wizards of the Coast" made Kabira Vindicator 4/80 card 5)
      for (const m of Array.from(text.replace(/\d+\s+W\w*[rz]\w*/gi, ' ').matchAll(/(?:^|[^0-9/])(\d{1,4})([a-z]?)(?![0-9/])/g))) {
        const n = `${parseInt(m[1], 10)}${m[2] ?? ''}`
        add(clues.bottomNumbers, n, (o) => o === n)
      }
    }
  }

  clues.slab = readSlabLabel(lines, barcodes)
  clues.pokemonWords = ['hp', 'weakness', 'resistance', 'retreat', 'trainer', 'pokemon'].some((w) => clues.words.has(w))
    || lines.some((l) => /弱点|抵抗力|にげる/.test(l.text))
  // The name: the biggest text, or anything along the top edge (Pokémon and Magic print it there)
  const named = lines.filter((l) => /[A-Za-z\u3040-\u30ff\u4e00-\u9faf]{2,}/.test(l.text))
  const picks = [...named].sort((a, b) => b.h - a.h).slice(0, 6)
  for (const l of named) if (l.y < 0.12 && !picks.includes(l)) picks.push(l)
  clues.topLines = named.filter((l) => l.y < 0.15).sort((a, b) => b.h - a.h).slice(0, 4)
    .map((l) => latin(l.text).replace(HP_NOISE, ' ').replace(/\s+/g, ' ').trim())
  clues.nameLines = picks
    .map((l) => latin(l.text).replace(HP_NOISE, ' ').replace(/\s+/g, ' ').trim())
    .filter((t) => t.length >= 2)
  if (clues.japanese) {
    clues.jaNames = japaneseNames(lines)
    for (const n of clues.jaNames) for (const w of n.split(' ')) clues.words.add(w)
  }
  return clues
}

// ── Japanese Pokémon names ──────────────────────────────────────────────────
// A Japanese card prints its name in katakana ("リザードンex"); the catalog lists Japanese cards
// under English names. Every Pokémon's Japanese name is known (lib/scan/pokemonJaNames.ts), so the
// name along the top is translated and then matched exactly like an English card's.

const JA_NAMES = Object.keys(POKEMON_JA_NAMES).sort((a, b) => b.length - a.length)
// Printed before the Pokémon's name: regional forms, Mega, Team Rocket's…
// わるい = Dark (Rocket Gang's "Dark Weezing" was read as plain Weezing, 2026-11-13), ひかる = Shining,
// and the Gym sets' and ADV sets' owners
const JA_PREFIX: Array<[string, string]> = [['ロケット団の', "Team Rocket's"], ['アクア団の', "Team Aqua's"], ['マグマ団の', "Team Magma's"],
  ['わるい', 'Dark'], ['ひかる', 'Shining'],
  ['タケシの', "Brock's"], ['カスミの', "Misty's"], ['マチスの', "Lt. Surge's"], ['エリカの', "Erika's"], ['ナツメの', "Sabrina's"],
  ['キョウの', "Koga's"], ['カツラの', "Blaine's"], ['サカキの', "Giovanni's"],
  ['アローラ', 'Alolan'], ['ガラル', 'Galarian'], ['ヒスイ', 'Hisuian'], ['パルデア', 'Paldean'], ['メガ', 'Mega']]
// After it: the card's mechanic, in Latin letters
const JA_SUFFIX = /^\s*(ex|EX|GX|V|VMAX|VSTAR|V-UNION|BREAK|LV\.?X|δ|☆|◇|プリズムスター)(?![A-Za-z])/

function japaneseNames(lines: OcrLine[]): string[] {
  // The name is printed along the top (the attack text below can mention other Pokémon; "ヒトカゲから
  // 進化" — evolves from Charmander — sits up there too, and is skipped)
  const top = lines.filter((l) => l.y < 0.2).sort((a, b) => b.h - a.h)
  const found: string[] = []
  for (const line of top) {
    // Full-width / half-width forms alike, and the long-vowel mark OCR reads as a dash or 一
    const text = String(line.text ?? '').normalize('NFKC').replace(/(?<=[ァ-ヴ])[一ー―‐－-](?=[ァ-ヴ]|$|\s|e|E|G|V)/g, 'ー')
    const taken: Array<[number, number]> = []
    for (const ja of JA_NAMES) {
      if (ja.length <= 2 && text.trim() !== ja) continue // ピィ, パモ, ボチ only as the whole line
      for (let at = text.indexOf(ja); at >= 0; at = text.indexOf(ja, at + 1)) {
        const end = at + ja.length
        if (taken.some(([a, b]) => at < b && end > a)) continue
        // Part of a longer katakana word that isn't a Pokémon (e.g. inside a move's name)
        if (/[ァ-ヴー]/.test(text[end] ?? '')) continue
        if (text.startsWith('から', end)) continue
        taken.push([at, end])
        const before = text.slice(0, at).trimEnd()
        const prefix = JA_PREFIX.find(([p]) => before.endsWith(p))?.[1]
        const suffix = text.slice(end).match(JA_SUFFIX)?.[1]
        const en = [prefix, POKEMON_JA_NAMES[ja], suffix && suffix !== 'プリズムスター' ? suffix : ''].filter(Boolean).join(' ')
        const f = fold(en)
        if (f && !found.includes(f)) found.push(f)
      }
    }
    if (found.length) break // the biggest line with a Pokémon's name is the card's name
  }
  return found
}

// ── Graded slabs ────────────────────────────────────────────────────────────

const GRADE_WORDS = /^(GEM\s?MT|GEM\s?MINT|PRISTINE|MINT\+?|NM-MT\+?|NM\+?|EX-MT\+?|EX\+?|VG-EX\+?|VG\+?|GOOD\+?|FAIR|PR|POOR|AUTHENTIC|AUTH)\b/i

/** A grading company's label along the top of a slab: the card number ("#TG30"), the grade and
 *  the cert number, plus the name/set lines. Null when the lines don't look like a label. */
/** A slab's certification number as printed or encoded, cleaned up: "Cert #14O7I3476" → "140713476".
 *  OCR look-alikes inside the number become digits (O/Q/D → 0, I/l/| → 1, S → 5, B → 8, Z → 2); a
 *  label word, "#", spaces and dashes go; a cert lookup link ("psacard.com/cert/140713476") gives its
 *  number. TAG's start with one letter, kept. '' when it isn't a cert (7–10 digits). */
export function sanitizeCert(raw: string, company?: string): string {
  let s = String(raw ?? '').trim()
  const link = s.match(/cert(?:lookup|-code-lookup)?\/(?:[^/]*\/)?([A-Za-z]?[0-9-]{6,14})/i) ?? s.match(/[?&](?:cert|certno|id)=([A-Za-z]?[0-9-]{6,14})/i)
  if (link) s = link[1]
  s = s.toUpperCase().replace(/^(?:CERT(?:IFICATION)?|NO\.?|NUMBER|#|:|\s)+/g, '').replace(/[\s\-.#:]/g, '')
  const tag = String(company ?? '').toUpperCase() === 'TAG' && /^[A-Z]/.test(s) ? s[0] : ''
  const body = (tag ? s.slice(1) : s).replace(/[OQD]/g, '0').replace(/[IL|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2')
  return /^\d{7,10}$/.test(body) ? tag + body : ''
}

/** A cert number from what a slab label's barcode / QR code says (the most reliable source) */
function certFromBarcodes(barcodes: string[] | undefined, company: string): string {
  for (const b of barcodes ?? []) {
    const c = sanitizeCert(b, company) || sanitizeCert((b.match(/\d{7,10}/) ?? [''])[0], company)
    if (c) return c
  }
  return ''
}

export function readSlabLabel(lines: OcrLine[], barcodes?: string[]): SlabLabel | null {
  const top = lines.filter((l) => l.y < 0.3).map((l) => ({ ...l, text: latin(l.text).trim() }))
  const numLine = top.find((l) => /^#\s?[A-Z]{0,4}[0-9OIl]{1,4}[a-z]?$/i.test(l.text))
  // The cert: a line that is (after cleaning up OCR slips) a 7–10 digit number, or ends with one
  // ("CERT # 14O713476"); never the card's "#number" line. The barcode, when read, beats it.
  const certLine = top.filter((l) => l !== numLine).map((l) => ({ l, c: sanitizeCert(l.text) || sanitizeCert((l.text.match(/[0-9OIlSB]{7,10}\s*$/) ?? [''])[0]) }))
    .filter((x) => x.c && /\d{5}/.test(x.l.text.replace(/\s/g, '')))
    .sort((a, b) => b.l.y - a.l.y || b.l.x - a.l.x)[0]
  const barcodeCert = certFromBarcodes(barcodes, '')
  const gradeIdx = top.findIndex((l) => GRADE_WORDS.test(l.text))
  // Two of the three tell-tales — a "#number", a cert (printed or in the barcode), a grade word
  if ([numLine, certLine ?? (barcodeCert || undefined), gradeIdx >= 0 ? 1 : undefined].filter(Boolean).length < 2) return null

  let grade = ''
  if (gradeIdx >= 0) {
    const inline = top[gradeIdx].text.match(/(\d{1,2}(?:\.5)?)\s*$/)
    if (inline) grade = inline[1]
    else {
      // The number usually sits on its own line just below the grade word
      const below = top.filter((l) => /^\d{1,2}(\.5)?$/.test(l.text) && Math.abs(l.x - top[gradeIdx].x) < 0.15 && l.y > top[gradeIdx].y)
        .sort((a, b) => a.y - b.y)[0]
      if (below) grade = below.text
    }
    if (/^AUTH/i.test(top[gradeIdx].text)) grade = 'Authentic'
  }
  const all = top.map((l) => l.text).join(' ').toUpperCase()
  const company: SlabLabel['company'] = /\bCGC\b/.test(all) ? 'CGC' : /\bBGS\b|BECKETT/.test(all) ? 'BGS' : /\bSGC\b/.test(all) ? 'SGC' : 'PSA'
  const game: ScanCatalogKey | null = /POKEMON JAPANESE|JAPANESE/.test(all) ? 'pokemon-jp' : /POKEMON|POKÉMON/.test(all) ? 'pokemon'
    : /ONE PIECE/.test(all) ? 'onepiece' : /LORCANA/.test(all) ? 'lorcana' : /MAGIC|MTG/.test(all) ? 'mtg' : /RIFTBOUND/.test(all) ? 'riftbound' : null
  const number = numLine ? toDigitsAfterPrefix(numLine.text.replace(/^#\s?/, '')) : ''
  const used = new Set([numLine, certLine?.l, gradeIdx >= 0 ? top[gradeIdx] : undefined].filter(Boolean))
  const text = top.filter((l) => !used.has(l) && !/^\d{1,2}(\.5)?$/.test(l.text) && /[A-Za-z]{2,}/.test(l.text))
    .map((l) => l.text.replace(/^\d{4}\s+/, '').replace(/^(FA|SA|AA|RH|HOLO|REV\.? FOIL)\//i, ''))
  const cert = certFromBarcodes(barcodes, company) || (certLine ? sanitizeCert(certLine.c, company) || certLine.c : '')
  return { company, grade, cert, number, game, text }
}

/** "TG3O" → "TG30": the letters in front stay, O / I / l after them are digits */
function toDigitsAfterPrefix(s: string): string {
  const m = s.match(/^([A-Za-z]*?)([0-9OIl]+)([a-z]?)$/)
  return m ? m[1] + m[2].replace(/O/g, '0').replace(/[Il]/g, '1') + m[3] : s
}

// ── Candidates ──────────────────────────────────────────────────────────────

/** A Yu-Gi-Oh! set code as an index key: upper-case, O → 0 in the digits ("LAVD-ENO09" → "LAVD-EN009") */
export function ygoKey(code: string): string {
  const m = String(code ?? '').toUpperCase().replace(/\s+/g, '').match(/^([A-Z0-9]+)-([A-Z]{0,2}?)([0-9O]+)([A-Z]?)$/)
  return m ? `${m[1]}-${m[2]}${m[3].replace(/O/g, '0')}${m[4]}` : String(code ?? '').toUpperCase()
}

/** The code printed on a One Piece card. Reprints keep their original code: apitcg ids carry it
 *  ("OP01-006_p2" sold in PRB01 still says OP01-006); TCGplayer-only cards use set + number. */
export function onePiecePrintedCode(c: ScanCard): string {
  const m = c.id.match(/^([A-Z]{1,3}\d{0,2}-\d{3})(?:_p\d+)?$/)
  if (m) return m[1]
  return c.set === 'P' ? `P-${c.number}` : `${c.set}-${c.number}`
}

/** "SV4K: Ancient Roar" → "sv4k", "DPt-P Promotional cards" → "dpt-p" (Japanese set marks) */
function jpSetMark(setName: string): string | null {
  const m = setName.match(/^([A-Za-z0-9+-]{1,8}):/) ?? setName.match(/^([A-Za-z0-9+]{1,5}-P)\b/)
  return m ? m[1].toLowerCase() : null
}

function riftboundParts(publicCode: string | undefined) {
  const m = String(publicCode ?? '').match(/^([A-Z]+)-(\d+)([a-z*]?)\/(\d+)/)
  return m ? { set: m[1], num: String(parseInt(m[2], 10)) + m[3], den: parseInt(m[4], 10) } : null
}

type RbParts = NonNullable<ReturnType<typeof riftboundParts>>

// Lookups built once per catalog and reused: a scan only touches the cards whose number, code or
// name it read — never the whole catalog (160k cards across the games; looping over all of them
// took 1.5–2 s per scan on Vercel). Rebuilt when the catalog or its set list changes size, and
// every 10 minutes so price and photo updates from the syncs come through.
interface CatIndex {
  byId: Map<string, ScanCard>
  byNum: Map<string, ScanCard[]>     // numKey(card.number)
  byOpCode: Map<string, ScanCard[]>  // One Piece printed code
  byYgoCode: Map<string, ScanCard[]> // dash code (ygoKey) — Yu-Gi-Oh!, Gundam, Digimon, Palworld
  byFabCode: Map<string, ScanCard[]> // Flesh and Blood code, each side of a double-sided card
  bySet: Map<string, ScanCard[]>
  rb: Map<string, Array<{ c: ScanCard; p: RbParts }>> // Riftbound "num/den"
  names: Map<string, ScanCard[]>     // folded name (and printed name) → cards
  marks: Map<string, Set<string>>    // Japanese set mark → set ids
  totals: Map<string, number>        // set id → card count
  years: Map<string, number>         // set id → release year (Magic)
  printed: Map<string, number>       // set id → the size printed on its cards, when it's smaller (no secret rares)
}
const indexCache = new Map<string, { sig: string; at: number; index: CatIndex }>()
const INDEX_TTL_MS = 10 * 60 * 1000
const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]) }

export function catalogIndex(cat: ScanCatalog): CatIndex {
  const sig = `${cat.cards.length}|${cat.cards[0]?.id}|${cat.cards[cat.cards.length - 1]?.id}|${cat.sets?.length ?? 0}`
  const hit = indexCache.get(cat.key)
  if (hit && hit.sig === sig && Date.now() - hit.at < INDEX_TTL_MS) return hit.index
  const index: CatIndex = { byId: new Map(), byNum: new Map(), byOpCode: new Map(), byYgoCode: new Map(), byFabCode: new Map(), bySet: new Map(), rb: new Map(), names: new Map(), marks: new Map(), totals: new Map(), printed: new Map(), years: new Map() }
  for (const c of cat.cards) {
    index.byId.set(c.id, c)
    const k = numKey(c.number)
    if (k) push(index.byNum, k, c)
    if (c.set) push(index.bySet, String(c.set), c)
    if (cat.key === 'onepiece') push(index.byOpCode, onePiecePrintedCode(c), c)
    if (cat.key === 'yugioh') push(index.byYgoCode, ygoKey(c.number), c)
    if (DASH_CODE_GAMES.has(cat.key) && c.number) {
      // Palworld's special versions add letters ("EBP01-095SP") — the base code finds them too
      for (const k of Array.from(new Set([ygoKey(c.number), ygoKey(c.number.replace(/[A-Z]+$/, ''))]))) push(index.byYgoCode, k, c)
    }
    if (cat.key === 'fab' && c.number) {
      for (const part of c.number.toUpperCase().split(/\s*\/\/\s*/)) if (/^[A-Z]{3}\d{3}$/.test(part)) push(index.byFabCode, part, c)
    }
    if (cat.key === 'riftbound') {
      const p = riftboundParts(c.publicCode)
      if (p) push(index.rb, `${numKey(p.num)}/${p.den}`, { c, p })
    }
    // Lorcana names are "Elsa - Snow Queen"; the card prints the two parts on separate lines, so
    // the first part alone is a key too
    const keys = new Set([fold(c.name), fold(printedName(c.name))])
    if (cat.key === 'lorcana' && c.name.includes(' - ')) keys.add(fold(c.name.split(' - ')[0]))
    for (const nk of Array.from(keys)) if (nk) push(index.names, nk, c)
  }
  for (const st of cat.sets ?? []) {
    index.totals.set(st.id, st.total ?? 0)
    if (st.year) index.years.set(st.id, st.year)
    if (st.printedTotal) index.printed.set(st.id, st.printedTotal)
    const mk = jpSetMark(st.name)
    if (!mk) continue
    if (!index.marks.has(mk)) index.marks.set(mk, new Set())
    index.marks.get(mk)!.add(st.id)
  }
  indexCache.set(cat.key, { sig, at: Date.now(), index })
  return index
}

// Enough that the right card survives a crowd of same-number look-alikes (Japanese cards share
// numbers across hundreds of sets) — the picture comparison sorts them out
const MAX_CANDIDATES = 40
const NAME_WEIGHT = 35

// Which game the card looks like from its layout text alone (several can be true; none = no hint)
function gameHints(clues: ScanClues, catalogs: ScanCatalog[]): Set<string> {
  const hints = new Set<string>()
  if (clues.pokemonWords) { hints.add('pokemon'); hints.add('pokemon-jp') }
  if (clues.opCodes.length) hints.add('onepiece')
  if (clues.yugiohWords) hints.add('yugioh')
  // "143/204 • EN • 10" — only Lorcana prints a set number after the language
  if (clues.lorcanaSet.length && clues.fractions.some((f) => !f.pre)) hints.add('lorcana')
  const mtg = catalogs.find((c) => c.key === 'mtg')
  if (mtg && clues.mtgSets.some((st) => catalogIndex(mtg).bySet.has(st))) hints.add('mtg')
  return hints
}

// Games whose name is printed along the top edge — where a clearly read name is reliable
const NAME_ON_TOP = new Set<ScanCatalogKey>(['pokemon', 'mtg', 'yugioh', 'fab'])

// Games whose printed number is a dash code read anywhere on the card (clues.ygoCodes)
const DASH_CODE_GAMES = new Set<ScanCatalogKey>(['gundam', 'digimon', 'palworld'])

/** Card names read clearly along the top of the card: a top line that IS a catalog name (allowing
 *  trailing HP / stage noise like "Magikarp 22"). Folded. */
// Words printed along the top of cards that aren't the card's name (and happen to be card names
// in some catalog — Magic has a card called "Trainer")
const NOT_A_NAME = new Set(['trainer', 'trainers', 'energy', 'basic', 'item', 'supporter', 'stadium', 'pokemon', 'stage', 'tool',
  'pokemon tool', 'special energy', 'basic energy', 'technical machine', 'not tournament legal', 'ace spec',
  // Yu-Gi-Oh!'s attribute icons read as words along the top
  'dark', 'light', 'earth', 'water', 'fire', 'wind', 'divine', 'spell', 'trap'])

const HEADERS = ['stage', 'basic', 'trainer', 'supporter', 'energy']
const BASIC_ENERGY = /^(grass|fire|water|lightning|psychic|fighting|darkness|metal|fairy) energy$/

function strongNames(clues: ScanClues, catalogs: ScanCatalog[]): Set<string> {
  const out = new Set<string>()
  // A Japanese card prints its name in Japanese; the catalog's names are English — use the
  // translation (a Japanese trainer or energy card has none: no name to require)
  if (clues.japanese) {
    for (const n of clues.jaNames) out.add(n)
    return out
  }
  for (const line of clues.topLines) {
    if (NOT_A_NAME.has(fold(line))) continue
    const tokens = fold(line).split(' ').filter(Boolean)
    for (const cat of catalogs) {
      if (!NAME_ON_TOP.has(cat.key)) continue
      const names = catalogIndex(cat).names
      let found = false
      for (let n = Math.min(tokens.length, 8); n >= 1; n--) {
        const key = tokens.slice(0, n).join(' ')
        const rest = tokens.slice(n)
        if (key.length >= 3 && !NOT_A_NAME.has(key) && names.has(key) && rest.every((t) => /^\d+$/.test(t) || t.length <= 2)) { out.add(key); found = true; break }
      }
      // A name with a few letters misread ("Jggypulf" for Jigglypuff): the one catalog name close
      // enough to the first word(s), and clearly closer than any other
      // (a card's own header misread — "STABE2" for STAGE 2 — is no name: it became Magic's "Stab")
      const header = tokens[0] && HEADERS.some((h) => editDistance(tokens[0].replace(/\d+$/, ''), h, h.length >= 7 ? 2 : 1) <= (h.length >= 7 ? 2 : 1))
      if (!found && !header && tokens[0] && tokens[0].length >= 5) {
        const guess = tokens.filter((t) => !/^\d+$/.test(t) && t !== 'hp').join(' ')
        const max = Math.round(guess.length * 0.35)
        let bestName = '', bestD = max + 1, second = max + 1
        for (const name of Array.from(names.keys())) {
          if (Math.abs(name.length - guess.length) > max) continue
          const d = editDistance(guess, name, max)
          if (d < bestD) { second = bestD; bestD = d; bestName = name } else if (d < second) second = d
        }
        if (bestName && bestD <= max && second > bestD && !NOT_A_NAME.has(bestName)) out.add(bestName)
      }
    }
  }
  return out
}

export function matchScan(clues: ScanClues, catalogs: ScanCatalog[]): ScanCandidate[] {
  const best = new Map<string, ScanCandidate>()
  const hints = gameHints(clues, catalogs)
  // The name, when it was read clearly, is a requirement, not a bonus: a card with the right
  // number and the wrong name (a misread "65/112" landing on another card) must not win. Seen on
  // the phone: Jigglypuff scans matched to Baltoy / Shuppet / Growlithe by misread numbers.
  const named = strongNames(clues, catalogs)
  const offer = (catalog: ScanCatalogKey, c: ScanCard, codeScore: number, why: string, exact = true, sized = false) => {
    // Stamps and variant suffixes aren't printed as words, so they mustn't count against a card:
    // a League-stamped copy ties with the plain one on text, and the picture (or the person) decides
    const printed = printedName(c.name)
    // Riftbound legends are "Master Yi, Wuju Bladesman" in some sets and just "Wuju Bladesman" in
    // others — the title alone is enough
    const ns = catalog === 'riftbound' && printed.includes(', ')
      ? Math.max(nameScore(printed, clues.words), nameScore(printed.split(', ').slice(1).join(', '), clues.words))
      : nameScore(printed, clues.words)
    let score = codeScore + ns * NAME_WEIGHT
    let wrongName = false
    // (Japanese cards are listed under English names, so an English name read off a card with no
    // Japanese on it rules them out too)
    const checkName = NAME_ON_TOP.has(catalog) || (catalog === 'pokemon-jp' && (!clues.japanese || clues.jaNames.length > 0))
    // The same name, or one inside the other ("Genesect" read on "Genesect EX") — else it's another card
    const own = fold(printed).split(' ')
    const sameName = Array.from(named).some((n) => {
      const t = n.split(' ')
      return t.every((w) => own.includes(w)) || own.every((w) => t.includes(w))
    })
    // …or the same name with a few letters misread, judged on the whole name — sharing most words
    // isn't enough ("Deep-Eyes White Dragon, the Blue Abyss" vs "Blue-Eyes White Dragon, the White
    // Phantom Beast" share 6 of 8)
    const whole = fold(printed)
    const nearlySame = Array.from(named).some((n) => {
      const max = Math.max(1, Math.round(n.length * 0.15))
      return editDistance(whole, n, max) <= max
    })
    // In a pile the card behind shows its name above this one's: with the number and set size
    // right, a name on its own line in the top quarter is enough
    if (named.size && checkName && !sameName && !nearlySame && !(sized && clues.highLines.has(whole))) {
      score -= 40
      wrongName = true
    }
    if (hints.size) score += hints.has(catalog) ? 6 : -12
    score += tagBonus(c.name, clues)
    // Japanese text on the card → the Japanese catalog; none at all → probably not Japanese
    if (catalog === 'pokemon-jp') score += clues.japanese ? 10 : -15
    else if (clues.japanese && catalog === 'pokemon') score -= 15
    score = Math.max(0, Math.min(100, Math.round(score)))
    const key = `${catalog}:${c.id}`
    const prev = best.get(key)
    const reason = ns >= 0.75 ? `${why} + name` : why
    const isExact = exact && !wrongName
    const why2 = wrongName ? `${reason} · name differs` : reason
    if (!prev || prev.score < score) best.set(key, { catalog, id: c.id, name: c.name, score, why: why2, exact: isExact || (!!prev?.exact && !wrongName) })
    else if (isExact && !prev.exact) prev.exact = true
    if (named.has(whole)) best.get(key)!.named = true
  }

  // A graded slab's label names the card outright: number + set (+ name)
  if (clues.slab?.number) {
    const label = clues.slab
    const labelWords = new Set(label.text.flatMap((t) => fold(t).split(' ')).filter(Boolean))
    for (const cat of catalogs) {
      if (label.game && cat.key !== label.game && !(label.game === 'pokemon' && cat.key === 'pokemon-jp')) continue
      for (const c of catalogIndex(cat).byNum.get(numKey(label.number)) ?? []) {
        // The label's set line ("LOST ORIGIN") against the card's set name
        const setHit = nameScore(String(c.setName ?? ''), labelWords)
        offer(cat.key, c, 45 + setHit * 25, `${label.company} label #${label.number}${setHit >= 0.75 ? ' + set' : ''}`)
      }
    }
  }

  for (const cat of catalogs) {
    const ix = catalogIndex(cat)

    if (cat.key === 'pokemon') {
      for (const f of clues.fractions) {
        for (const c of ix.byNum.get(numKey(`${f.pre}${f.num}${f.suf}`)) ?? []) {
          let sc = 38
          const total = ix.totals.get(c.set ?? '') ?? 0
          // "/105" on a Neo Destiny card: its printed size, not the 113 with its secret rares
          const exactSize = f.den === total || f.den === ix.printed.get(c.set ?? '')
          if (total) {
            if (f.den <= total) sc += f.pre === '' && exactSize ? 14 : 10
            else if (f.den > total + 5) sc -= 20
          }
          // Old basic energies print only "ENERGY", never "Fighting Energy": number and set size are
          // all there is, so it's asked about, not dropped
          if (exactSize && !f.pre && !named.size && !clues.words.has('hp') && BASIC_ENERGY.test(fold(c.name))) sc += 10
          // A size that only fits with the secret rares counted isn't the one printed on the cards (Dark
          // Explorers prints /108, has 111): asked about — Aerodactyl GL 55/111 misread as 53/111 was
          // added as Dark Explorers' Aerodactyl when the picture AI wasn't there to object
          const printed = ix.printed.get(c.set ?? '')
          const unprinted = !f.pre && !!printed && f.den !== printed && f.den === total
          offer('pokemon', c, sc, `number ${f.pre}${f.num}/${f.den}`, !unprinted, exactSize && !unprinted)
        }
      }
      for (const g of clues.glued) {
        for (const c of ix.byNum.get(numKey(`${g.num}${g.suf}`)) ?? []) {
          if (g.den !== ix.totals.get(c.set ?? '') && g.den !== ix.printed.get(c.set ?? '')) continue
          const n = fold(printedName(c.name))
          if (named.has(n) || clues.lines.has(n)) offer('pokemon', c, 52, `number ${g.num}/${g.den}`, true, true)
        }
      }
      for (const p of clues.promos) for (const c of ix.byNum.get(numKey(p)) ?? []) offer('pokemon', c, 55, `promo ${c.number}`)
      // Only cards whose number really is a letter (Unseen Forces' Unowns): read as a letter it counts
      // the same as "number/total" (52); from a look-alike digit ("8/28" for B/28) the name has to back it up
      for (const f of clues.letterNums) {
        for (const c of ix.byNum.get(numKey(f.letter)) ?? []) {
          if (!/^[A-Z]$/.test(String(c.number ?? ''))) continue
          offer('pokemon', c, f.read ? 52 : 36, `number ${f.letter}/${f.den}${f.read ? '' : '?'}`)
        }
      }
      // A number alone low on the card: weaker than "number/total", so the name has to agree. Its
      // letter ("95a" / "95b") is tiny and often misread (a real 95b read as "95a" and "956"), so
      // every version of the number counts the same — the picture or the person picks
      for (const n of clues.loneNumbers) {
        const base = numKey(n).replace(/[a-z]$/, '')
        for (const k of [base, ...'abcd'.split('').map((l) => base + l)]) {
          for (const c of ix.byNum.get(k) ?? []) offer('pokemon', c, 34, `number ${base}${k === base ? '' : '?'}`)
        }
      }
      for (const p of clues.starPromo) {
        for (const c of ix.byNum.get(p.num) ?? []) if (c.set === p.set) offer('pokemon', c, 55, `promo ${p.set.toUpperCase()} ${p.num}`)
      }
    }

    if (cat.key === 'pokemon-jp') {
      const seenSets = new Set<string>()
      for (const t of clues.bottomTokens) for (const id of Array.from(ix.marks.get(t.toLowerCase()) ?? [])) seenSets.add(id)
      for (const p of clues.jpPromos) {
        for (const c of ix.byNum.get(p.num) ?? []) {
          if (ix.marks.get(p.mark)?.has(c.set ?? '')) offer('pokemon-jp', c, 60, `promo ${p.num}/${p.mark.toUpperCase()}`)
        }
      }
      for (const f of clues.fractions) {
        for (const c of ix.byNum.get(numKey(`${f.pre}${f.num}${f.suf}`)) ?? []) {
          const setHit = seenSets.has(c.set ?? '')
          const total = ix.totals.get(c.set ?? '') ?? 0
          // Japanese sets count their secret rares in the total too, so the printed number can be
          // lower — but never higher
          const fit = !total ? 0 : f.den === total ? 12 : f.den < total ? 6 : f.den > total + 5 ? -20 : 0
          offer('pokemon-jp', c, (setHit ? 58 : 30) + fit, setHit ? `set mark + number ${f.num}/${f.den}` : `number ${f.num}/${f.den}`)
        }
      }
    }

    if (cat.key === 'yugioh') {
      // The set code names the card; its rarity versions (Ultra / Starlight / Extended Art…) share
      // it and tie — the picture or the person picks
      for (const code of clues.ygoCodes) for (const c of ix.byYgoCode.get(code) ?? []) offer('yugioh', c, 60, `code ${code}`)
    }

    // Gundam "GD01-118", Digimon "BT26-066", Palworld "EBP01-001": the code names the card; its
    // versions (parallels, alternate arts) share it and tie — the picture or the person picks
    if (DASH_CODE_GAMES.has(cat.key)) {
      for (const code of clues.ygoCodes) for (const c of ix.byYgoCode.get(code) ?? []) offer(cat.key, c, 60, `code ${code}`)
    }

    if (cat.key === 'fab') {
      for (const code of clues.fabCodes) for (const c of ix.byFabCode.get(code) ?? []) offer('fab', c, 60, `code ${code}`)
    }

    // Star Wars: Unlimited prints its number with the set code ("SOR" … "010/252"): both together
    // name the card; a number alone is in every set, so it needs the code
    if (cat.key === 'swu') {
      const tokens = new Set(clues.bottomTokens.map((t) => t.toUpperCase()))
      const read = [...clues.bottomNumbers, ...clues.fractions.map((f) => `${f.num}${f.suf}`)].map(numKey)
      for (const set of Array.from(tokens)) {
        for (const c of ix.bySet.get(set) ?? []) {
          const n = numKey(String(c.number).split('/')[0])
          // Another game's card name read clearly along the top, and not this one's: a stray code and
          // number ("Sor", "272" off Magic's Terra Stomper) don't make it Star Wars
          const other = named.size > 0 && nameScore(printedName(c.name), clues.words) < 0.5
          if (read.includes(n)) offer('swu', c, other ? 30 : 60, `${set} ${n}`, !other)
        }
      }
    }

    if (cat.key === 'onepiece') {
      for (const code of clues.opCodes) for (const c of ix.byOpCode.get(code) ?? []) offer('onepiece', c, 60, `code ${code}`)
    }

    if (cat.key === 'lorcana') {
      for (const f of clues.fractions) {
        if (f.pre) continue
        for (const c of ix.byNum.get(numKey(`${f.num}${f.suf}`)) ?? []) {
          const setHit = clues.lorcanaSet.includes(String(c.set ?? ''))
          offer('lorcana', c, setHit ? 62 : 28, setHit ? `number ${f.num}/${f.den} set ${c.set}` : `number ${f.num}/${f.den}`)
        }
      }
    }

    if (cat.key === 'riftbound') {
      const tokens = new Set(clues.bottomTokens.map((t) => t.toUpperCase()))
      for (const f of clues.fractions) {
        const group = ix.rb.get(`${numKey(`${f.num}${f.suf}`)}/${f.den}`) ?? []
        for (const { c, p } of group) {
          const setHit = tokens.has(p.set) || f.pre === p.set
          // Reprints in their own sets (Metal "Best Of", Judge, Nexus promos) still print the
          // original card's code ("SFD • 193/221" on an MTL-193/221 card): a close second to the
          // original, for the picture or the person to decide
          const reprint = !setHit && group.some((o) => o.p.set !== p.set && tokens.has(o.p.set))
          // "226*/219": the star marks the Signature printing — when it's read, it decides
          const star = f.suf === '*' ? (p.num.endsWith('*') ? 10 : -10) : 0
          // "UNL • 156/219 • P": the P marks a promo printing
          const promo = clues.riftboundPromo ? (/promo/i.test(c.name) || /promo|nexus|judge/i.test(String(c.setName ?? '')) ? 8 : -8) : 0
          offer('riftbound', c, (setHit ? 65 : reprint ? 59 : 40) + star + promo, `${setHit ? p.set + ' ' : reprint ? 'reprint of ' : ''}${f.num}${f.suf}/${f.den}`)
        }
      }
    }

    if (cat.key === 'mtg') {
      // Before M15 (2014) Magic printed no set code: "244/249" and "© 2013" name the set instead.
      // Only ever with the card's name read too — many sets share a size (M10–M14 are all 249)
      for (const f of [...clues.fractions, ...clues.glued.map((g) => ({ ...g, pre: '', glued: true }))]) {
        if (f.pre) continue
        for (const c of ix.byNum.get(numKey(f.num)) ?? []) {
          const size = ix.printed.get(c.set ?? '') ?? ix.totals.get(c.set ?? '') ?? 0
          const full = String(size), den = String(f.den)
          const exactSize = f.den === size
          // a last digit lost or misread ("146a/15" for /158)
          const nearSize = !exactSize && full.length === 3 && (full.startsWith(den) && den.length === 2 || den.length === 3 && full.slice(0, 2) === den.slice(0, 2))
          // (a repaired number — clues.glued — only with the set's exact size)
          if (!exactSize && (!nearSize || 'glued' in f)) continue
          // the set code was read: it already names the set
          if (clues.mtgSets.some((s) => ix.bySet.has(s)) && !clues.mtgSets.includes(String(c.set))) continue
          if (!named.has(fold(printedName(c.name)))) continue
          const year = ix.years.get(c.set ?? '') ?? 0
          const sameYear = clues.years.includes(year)
          if (clues.years.length && !clues.years.some((y) => Math.abs(y - year) <= 1)) continue
          if (nearSize && !sameYear) continue
          // a set of exactly the size read, with this name and number, beats a near miss
          if (nearSize && (ix.byNum.get(numKey(f.num)) ?? []).some((o) => (ix.printed.get(o.set ?? '') ?? ix.totals.get(o.set ?? '')) === f.den && fold(o.name) === fold(c.name))) continue
          offer('mtg', c, (exactSize ? 50 : 42) + (sameYear ? 15 : 0), `number ${f.num}/${f.den}${sameYear ? ` © ${year}` : ''}`)
        }
      }
      const tokenSets = new Set(clues.bottomTokens.map((t) => t.toLowerCase()))
      const sets = new Set(clues.mtgSets)
      // The number unread or misread, but the name is clear and something else names the set: its
      // code, or its size with the year ("80/249 © 2013" for Child of Night 89/249) or with a code
      // one letter off ("DOP • EN", "/080"). Below a number that fits, so that always wins; a name the
      // set has several of (basic lands) ties, and the picture picks
      const sizes = new Set([...clues.cutSizes, ...clues.fractions.filter((f) => !f.pre).map((f) => f.den), ...clues.bottomNumbers.filter((n) => /^\d{3}$/.test(n)).map(Number)])
      const knownCode = clues.mtgSets.some((s) => ix.bySet.has(s))
      const nameCards = new Set([...Array.from(named), ...Array.from(clues.highLines)].flatMap((n) => (n.length >= 3 && !NOT_A_NAME.has(n) ? ix.names.get(n) ?? [] : [])))
      for (const c of Array.from(nameCards)) {
        const set = String(c.set ?? '')
        const size = ix.printed.get(set) ?? ix.totals.get(set) ?? 0
        const near = clues.mtgSets.some((s) => s.length === set.length && editDistance(s, set, 1) <= 1)
        if (sets.has(set)) offer('mtg', c, 40, `set ${set.toUpperCase()}`, false)
        else if (!knownCode && size >= 20 && sizes.has(size) && (clues.years.includes(ix.years.get(set) ?? 0) || near)) offer('mtg', c, 40, `/${size}${near ? ` ${set.toUpperCase()}?` : ` © ${ix.years.get(set)}`}`, false)
      }
      // The name half cut off ("ran Warleader"), the code one letter off, number and size right
      if (!knownCode) for (const f of clues.fractions) for (const c of f.pre ? [] : ix.byNum.get(numKey(f.num)) ?? []) {
        const set = String(c.set ?? '')
        if (f.den !== (ix.printed.get(set) ?? ix.totals.get(set))) continue
        if (!clues.mtgSets.some((s) => s.length === set.length && editDistance(s, set, 1) <= 1)) continue
        if (nameScore(printedName(c.name), clues.words) >= 0.5) offer('mtg', c, 60, `${set.toUpperCase()}? ${f.num}/${f.den}`)
      }
      // "176a/264" (a double-faced card's front) is collector number 176 in the catalog
      const read = [...clues.bottomNumbers, ...clues.fractions.map((f) => `${f.num}${f.suf}`)]
      const numbers = new Set([...read, ...read.map((n) => n.replace(/[a-z*]$/, ''))].map(numKey))
      for (const set of Array.from(new Set([...Array.from(sets), ...Array.from(tokenSets)]))) {
        const strongSet = sets.has(set)
        // "004/080" with the set's own size: that's the number, not some other digit low on the card
        // (the "5+" of a level-up box)
        const own = clues.fractions.filter((f) => f.den === (ix.printed.get(set) ?? ix.totals.get(set)))
        const fits = own.length ? new Set(own.flatMap((f) => [`${f.num}${f.suf}`, f.num]).map(numKey)) : numbers
        for (const c of ix.bySet.get(set) ?? []) {
          if (fits.has(numKey(c.number))) offer('mtg', c, strongSet ? 65 : 50, `${set.toUpperCase()} ${c.number}`)
          else offer('mtg', c, strongSet ? 15 : 5, `set ${set.toUpperCase()}`)
        }
        // A stamped promo ("MH3" card, collector number "222s", set "pmh3") looks the same as the
        // set's own card except for a small stamp — offered as a close second, for the person to pick
        for (const c of ix.bySet.get(`p${set}`) ?? []) {
          if (numbers.has(numKey(c.number).replace(/[sp]$/, ''))) offer('mtg', c, strongSet ? 50 : 38, `${set.toUpperCase()} ${c.number} promo`)
        }
      }
    }
  }

  // No identifier read (glare over the corner, an old card without one) — or a name read clearly
  // that the number's cards don't carry: the name brings its own cards in
  const codeBest = Math.max(0, ...Array.from(best.values()).filter((c) => !c.why.startsWith('set ')).map((c) => c.score))
  // (a number can be misread onto another printing — "64/112" for 65/112 — so a clearly read
  // name always brings in all its cards, and the picture picks among them)
  if (codeBest < 55 || named.size > 0) {
    for (const cat of catalogs) {
      // The Japanese catalog's names are English: only a translated name brings its cards in
      if (cat.key === 'pokemon-jp' && !clues.jaNames.length) continue
      const index = catalogIndex(cat).names
      // A name recognised along the top (possibly from a misread like "Jggypulf"): all its cards
      for (const n of Array.from(named)) {
        let hits = index.get(n)
        // A translated Japanese name without its mechanic read ("Charizard" for "Charizard ex"):
        // every card of that Pokémon — the number or the picture picks among them
        if (!hits && cat.key === 'pokemon-jp') {
          hits = Array.from(index.entries()).filter(([k]) => k.startsWith(`${n} `)).flatMap(([, cs]) => cs)
          if (!hits.length) hits = undefined
        }
        if (hits) for (const c of hits.slice(0, 24)) offer(cat.key, c, hits.length === 1 ? 32 : 24, cat.key === 'pokemon-jp' ? 'name (translated)' : 'name', hits.length === 1)
      }
      if (cat.key === 'pokemon-jp') continue // its other lines are Japanese — nothing to look up
      for (const line of clues.nameLines) {
        const tokens = fold(line).split(' ').filter(Boolean)
        for (let n = Math.min(tokens.length, 8); n >= 1; n--) {
          const hits = index.get(tokens.slice(0, n).join(' '))
          if (!hits) continue
          // A name shared by many printings (a basic land, a common Pokémon) can't be told
          // apart by name — keep a handful; the set code or the picture has to decide. A name
          // that's only the start of a longer line ("Sacrifice a creature…") is a weaker sign.
          const whole = n === tokens.length
          for (const c of hits.slice(0, 24)) offer(cat.key, c, (hits.length === 1 ? 32 : 24) - (whole ? 0 : 12), 'name', hits.length === 1)
          break
        }
      }
    }
  }

  return Array.from(best.values()).sort((a, b) => b.score - a.score).slice(0, MAX_CANDIDATES)
}
