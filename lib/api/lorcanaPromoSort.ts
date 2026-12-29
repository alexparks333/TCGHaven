// Lorcana promo sort (2026-12-29, the Owner: "properly tidy and put the cards we have for promos in
// their respective groups"). Staff only — Admin Catalog → Lorcana → "Sort promos": a preview, then
// one Apply. Safe to run again: a card already where it belongs isn't touched, so a later run just
// files newly synced promos.
//
// Why it's needed: TCGplayer lumps every Lorcana promo into one group, "Disney Lorcana Promo Cards"
// (~226 cards); lorcast lists the real series (Promo Set 1–4, the Challenge seasons…) but the sync
// keeps TCGplayer's copy of each card, so lorcast's series sets sat empty.
//
// What it does:
//  - Cards in "Disney Lorcana Promo Cards" that lorcast lists in a series (same name + number, one
//    series only) move into that series' set; the Challenge cards lorcast doesn't list yet (the first
//    season's extra prizes, Year 3's foil twins, the whole 26/27 season = "C3") by a hand list below.
//    Anything unsure stays in "Disney Lorcana Promo Cards" — shown in the Cardex as "Other Promos".
//  - Two duplicate sets fold into their twin: "D23 Collection" → "D23 Promos", TCGplayer's
//    "Illumineer's Quest: The Great Hunny Rescue" → lorcast's "Hunny Rescue – Illumineer's Quest".
//  - The Cardex categories: Booster Sets (every numbered set, 1–14…), Special Sets, Lorcana
//    Challenge (one set per season — their numbers restart each season, so never one big set),
//    Promos & Other.
// A card keeps its id, name, number and photo; only its set changes. A TCGplayer card moves through
// its Needs Review record (and counts as accepted); a lorcast card as a hand override (rule 43).
// Never a duplicate: a card whose twin (same name + number) is already in the target set stays put.

import { doc, writeBatch, serverTimestamp, deleteField } from 'firebase/firestore'
import { db } from '../firebase/config'
import { loadCatalog, invalidateCatalogCache } from './catalog'
import { updateSetRegistry, type LorcanaRegistrySet } from './registry'
import { invalidateSetsCache } from './search'
import { setPatch } from '@/scripts/lib/rarity-override.mjs'

const LORCAST = 'https://api.lorcast.com/v0'
const CATCH_ALL = 'Disney Lorcana Promo Cards'

export const CATEGORIES = ['Booster Sets', 'Special Sets', 'Lorcana Challenge', 'Promos & Other'] as const

/** lorcast's promo series that become their own set, by lorcast code → category */
const SERIES: Record<string, (typeof CATEGORIES)[number]> = {
  P1: 'Promos & Other', P2: 'Promos & Other', P3: 'Promos & Other', P4: 'Promos & Other',
  cp: 'Lorcana Challenge', C2: 'Lorcana Challenge',
  DIS: 'Promos & Other', CC1: 'Promos & Other',
}
// Left out on purpose: PD1 / RPH (lorcast's placeholder names — nothing says what they are), D23
// (TCGplayer's "D23 Promos" is the fuller set), Coconut (its own set already).

export const YEAR_4 = 'Lorcana Challenge Year 4'

/**
 * Challenge prizes lorcast doesn't list (yet) — TCGplayer product ids. Researched 2026-12-29:
 * lorcast's set lists, lorcanaplayer.com's 26/27 "Season of Villainy" prizing and tracker.
 */
const HAND: Record<string, string> = {
  // First season ("Challenge Promo", C1): Dragon Fire 1/C1, Let It Go (Top 128), Cinderella, Rapunzel
  'tcg-544498': 'Challenge Promo', 'tcg-544501': 'Challenge Promo', 'tcg-544502': 'Challenge Promo', 'tcg-544503': 'Challenge Promo',
  // Year 3 (C2): the twins of the cards lorcast lists — Pegasus #5, Elsa #6, Mulan #7, Simba #8, and
  // the foils Stand Out #11, Down in New Orleans #12, Tinker Bell #14
  'tcg-686340': 'Lorcana Challenge Year 3', 'tcg-655962': 'Lorcana Challenge Year 3', 'tcg-672467': 'Lorcana Challenge Year 3',
  'tcg-655963': 'Lorcana Challenge Year 3', 'tcg-714566': 'Lorcana Challenge Year 3', 'tcg-715979': 'Lorcana Challenge Year 3',
  'tcg-715981': 'Lorcana Challenge Year 3',
  // Year 4 (C3, 26/27): Mother Knows Best (CCQ) #1/#13, Ursula #2/#14, Be Prepared #3/#15, Gaston #4/#16,
  // Madam Mim #5/#17, Syndrome (Youth Division) #11/#23, the serial-numbered Hades #28/#28/#29
  'tcg-711519': YEAR_4, 'tcg-711520': YEAR_4, 'tcg-734014': YEAR_4, 'tcg-718571': YEAR_4, 'tcg-734009': YEAR_4,
  'tcg-718574': YEAR_4, 'tcg-718584': YEAR_4, 'tcg-733751': YEAR_4, 'tcg-733378': YEAR_4, 'tcg-733373': YEAR_4,
  'tcg-739583': YEAR_4, 'tcg-739584': YEAR_4, 'tcg-729853': YEAR_4, 'tcg-729854': YEAR_4, 'tcg-729855': YEAR_4,
}

/** Duplicate sets → the twin they fold into */
const FOLD: Record<string, string> = {
  'D23 Collection': 'D23 Promos',
  "Illumineer's Quest: The Great Hunny Rescue": "Hunny Rescue – Illumineer's Quest",
}

const SPECIAL = ['Format Coconut', "Illumineer's Quest: Deep Trouble", "Illumineer's Quest: Palace Heist", "Hunny Rescue – Illumineer's Quest"]
const PROMOS_AFTER_SERIES = ['D23 Promos', 'Disney100 Promos']
/** The Cardex name for a set whose own name reads badly there */
const LABEL: Record<string, string> = {
  [CATCH_ALL]: 'Other Promos',
}

type Card = { id: string; name: string; number?: string; setName?: string; set?: string; setOverride?: unknown; setAuto?: unknown; hidden?: boolean; mergedInto?: string }
type LorcastSet = { code: string; name: string; released_at?: string }
type LorcastCard = { name: string; version?: string | null; collector_number?: string }

export interface PromoMove { id: string; name: string; number: string; from: string; to: string; why: string }
export interface PromoSortPlan {
  moves: PromoMove[]
  kept: Array<{ id: string; name: string; number: string; setName: string; why: string }>
  layout: Array<{ category: string; sets: Array<{ name: string; label?: string; cards: number; isNew?: boolean }> }>
  retired: string[]   // sets left with no cards and no category (they leave the set pickers)
}

const norm = (s: string) => s.toLowerCase().replace(/\s*\([^)]*\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
const num = (s: string | undefined) => String(s ?? '').match(/^\d+/)?.[0] ?? ''
const key = (name: string, number: string | undefined) => `${norm(name)}|${num(number)}`

async function lorcast<T>(path: string): Promise<T> {
  const res = await fetch(`${LORCAST}${path}`, { cache: 'no-store', headers: { 'User-Agent': 'TCGHaven/1.0 (catalog sync)' } })
  if (!res.ok) throw new Error(`lorcast ${path}: HTTP ${res.status}`)
  return res.json() as Promise<T>
}

export async function planLorcanaPromoSort(): Promise<PromoSortPlan> {
  const sets = ((await lorcast<{ results?: LorcastSet[] }>('/sets')).results ?? [])
  const nameOf = new Map(sets.map((s) => [s.code, s.name]))
  const boosters = sets.filter((s) => /^\d+$/.test(s.code)).sort((a, b) => Number(a.code) - Number(b.code)).map((s) => s.name)

  // lorcast's series lists → name+number → the set (only a card in exactly one series counts)
  const seriesOf = new Map<string, Set<string>>()
  for (const code of Object.keys(SERIES)) {
    const setName = nameOf.get(code)
    if (!setName) continue
    const cards = (await lorcast<{ results?: LorcastCard[] }>(`/cards/search?q=set:${encodeURIComponent(code)}`)).results ?? []
    for (const c of cards) {
      const k = key(c.version ? `${c.name} - ${c.version}` : c.name, c.collector_number)
      seriesOf.set(k, new Set([...Array.from(seriesOf.get(k) ?? []), setName]))
    }
  }

  // Visible cards only: a hidden one (staff hid, denied or merged it) is never moved — moving it
  // through its review record would bring it back — and never blocks a move as a "twin"
  const catalog = (await loadCatalog<Card>('lorcana')).filter((c) => !c.hidden && !c.mergedInto)
  const inSet = new Map<string, Set<string>>() // setName → name+number keys already there
  for (const c of catalog) {
    const s = c.setName ?? ''
    if (!inSet.has(s)) inSet.set(s, new Set())
    inSet.get(s)!.add(key(c.name, c.number))
  }

  const moves: PromoMove[] = []
  const kept: PromoSortPlan['kept'] = []
  for (const c of catalog) {
    const from = c.setName ?? ''
    let to: string | null = null
    let why = ''
    if (from === CATCH_ALL || HAND[c.id]) {
      if (HAND[c.id]) { to = HAND[c.id]; why = 'Challenge prize (researched)' }
      else {
        const hits = Array.from(seriesOf.get(key(c.name, c.number)) ?? [])
        if (hits.length === 1) { to = hits[0]; why = `lorcast lists it in ${hits[0]}` }
        else if (hits.length > 1) kept.push({ id: c.id, name: c.name, number: c.number ?? '', setName: from, why: `in more than one series (${hits.join(', ')})` })
      }
    } else if (FOLD[from]) { to = FOLD[from]; why = `"${from}" is a duplicate of "${FOLD[from]}"` }
    if (!to || to === from) continue
    if (inSet.get(to)?.has(key(c.name, c.number))) {
      kept.push({ id: c.id, name: c.name, number: c.number ?? '', setName: from, why: `already in ${to}` })
      continue
    }
    moves.push({ id: c.id, name: c.name, number: c.number ?? '', from, to, why })
  }

  // Card counts after the moves
  const count = new Map<string, number>()
  for (const c of catalog) count.set(c.setName ?? '', (count.get(c.setName ?? '') ?? 0) + 1)
  for (const m of moves) { count.set(m.from, (count.get(m.from) ?? 1) - 1); count.set(m.to, (count.get(m.to) ?? 0) + 1) }

  const seriesNames = (cat: string) => Object.entries(SERIES).filter(([, c]) => c === cat).map(([code]) => nameOf.get(code)).filter((n): n is string => !!n)
  const promos = [...seriesNames('Promos & Other').filter((n) => n.startsWith('Promo Set')), ...PROMOS_AFTER_SERIES,
    ...seriesNames('Promos & Other').filter((n) => !n.startsWith('Promo Set')), CATCH_ALL]
  const entry = (name: string, isNew = false) => ({ name, cards: count.get(name) ?? 0, ...(LABEL[name] ? { label: LABEL[name] } : {}), ...(isNew ? { isNew } : {}) })
  const layout = [
    { category: 'Booster Sets', sets: boosters.map((n) => entry(n)) },
    { category: 'Special Sets', sets: SPECIAL.map((n) => entry(n)) },
    { category: 'Lorcana Challenge', sets: [...seriesNames('Lorcana Challenge').map((n) => entry(n)), entry(YEAR_4, !catalog.some((c) => c.setName === YEAR_4))] },
    { category: 'Promos & Other', sets: promos.map((n) => entry(n)) },
  ].map((g) => ({ ...g, sets: g.sets.filter((s) => s.cards > 0 || s.name === YEAR_4) }))

  return { moves, kept, layout, retired: Object.keys(FOLD).filter((n) => (count.get(n) ?? 0) === 0) }
}

export async function applyLorcanaPromoSort(plan: PromoSortPlan): Promise<{ moved: number; viaReview: number }> {
  const codeOf = new Map<string, string>()
  for (const s of ((await lorcast<{ results?: LorcastSet[] }>('/sets')).results ?? [])) codeOf.set(s.name, s.code)
  codeOf.set(YEAR_4, 'C3')
  const now = new Date().toISOString()

  // 1. The registry, in one transaction: categories, each set's category and Cardex order, and the
  //    Needs Review record of every TCGplayer card that moves
  const viaReview = await updateSetRegistry((registry) => {
    const side = registry.lorcana
    const others = side.groupOrder.filter((g) => !(CATEGORIES as readonly string[]).includes(g))
    side.groupOrder = [...CATEGORIES, ...others]
    const byName = new Map(side.sets.map((s) => [s.setName, s]))
    const ordered: LorcanaRegistrySet[] = []
    for (const g of plan.layout) {
      for (const s of g.sets) {
        let e = byName.get(s.name)
        if (!e) {
          e = { setName: s.name, code: codeOf.get(s.name) ?? null, lorcastId: null, releaseDate: null, cardexGroup: null,
            needsReview: false, source: s.name === YEAR_4 ? 'manual' : 'lorcast' }
          byName.set(s.name, e)
        }
        e.cardexGroup = g.category
        if (s.label) e.cardexLabel = s.label
        ordered.push(e)
      }
    }
    for (const name of plan.retired) { const e = byName.get(name); if (e) e.cardexGroup = null }
    const placed = new Set(ordered.map((e) => e.setName))
    side.sets = [...ordered, ...side.sets.filter((s) => !placed.has(s.setName))]

    const ids = new Set<string>()
    const byProduct = new Map((side.placements ?? []).map((p) => [`tcg-${p.productId}`, p]))
    for (const m of plan.moves) {
      const p = byProduct.get(m.id)
      if (!p || p.denied || p.ignored) continue // a staff decision is never undone here
      Object.assign(p, { setName: m.to, reviewed: true, auto: false, decidedAt: now })
      ids.add(m.id)
    }
    return ids
  })

  // 2. The cards
  const catalog = new Map((await loadCatalog<Card>('lorcana')).map((c) => [c.id, c]))
  for (let i = 0; i < plan.moves.length; i += 400) {
    const batch = writeBatch(db)
    for (const m of plan.moves.slice(i, i + 400)) {
      const card = catalog.get(m.id)
      if (!card) continue
      const ref = doc(db, 'catalog', 'lorcana', 'cards', m.id)
      if (viaReview.has(m.id)) {
        // Its Needs Review record now says where it goes (the sync follows it)
        batch.update(ref, { setName: m.to, setOverride: deleteField(), setAuto: deleteField(), updatedAt: serverTimestamp() })
      } else {
        const code = codeOf.get(m.to)
        const fix = setPatch(card, { setName: m.to, ...(code ? { set: code } : {}) })
        batch.update(ref, { ...fix, setOverride: fix.setOverride ?? deleteField(), setAuto: fix.setAuto ?? deleteField(), updatedAt: serverTimestamp() })
      }
    }
    await batch.commit()
  }
  invalidateCatalogCache('lorcana')
  invalidateSetsCache('lorcana')
  return { moved: plan.moves.length, viaReview: viaReview.size }
}
