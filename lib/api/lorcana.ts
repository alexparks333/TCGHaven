import { loadVisibleCatalog } from './catalog'
import { rankCards } from './cardSearch'
import { searchOptionsFor } from './searchTerms'
import { getLorcanaRegistrySets } from './registry'

const BASE = 'https://api.lorcast.com/v0'

export interface LorcanaCard {
  id: string
  name: string
  version?: string
  collector_number: string
  rarity: string
  set: { id: string; name: string; code: string }
  image_uris?: { digital?: { small?: string; normal?: string; large?: string } }
  prices?: { usd?: number; usd_foil?: number | null }
  /** Normal / Cold Foil / Holofoil, only on cards TCGplayer prices a Holofoil for (the Lorcana sync) */
  variantPrices?: Record<string, number>
}

export interface LorcanaSet {
  id: string
  code: string
  name: string
  card_count?: number
  released_at?: string
  source?: string
}

// ── Static catalog search (built by npm run download-cards) ──────────────────

interface LorcanaCatalogCard {
  id: string
  name: string
  set: string
  setName: string
  number: string
  rarity: string
  imageUrl: string
  marketPrice: number
  marketPriceFoil: number
  variantPrices?: Record<string, number>
  hidden?: boolean
}

// `onlyId` skips ranking and returns just that catalog card (the Cardex's "add this card").
export async function searchLorcanaCards(query: string, onlyId?: string): Promise<LorcanaCard[]> {
  if (!query.trim()) return []
  const catalog = await loadVisibleCatalog<LorcanaCatalogCard>('lorcana')
  if (catalog.length > 0) {
    const ranked = onlyId ? catalog.filter((c) => c.id === onlyId) : rankCards(catalog, query, searchOptionsFor('lorcana'))
    return ranked
      .map((c) => {
        const [name, ...versionParts] = c.name.split(' - ')
        return {
          id: c.id,
          name,
          version: versionParts.length > 0 ? versionParts.join(' - ') : undefined,
          collector_number: c.number,
          rarity: c.rarity ?? '',
          set: { id: '', code: c.set, name: c.setName },
          image_uris: { digital: { small: c.imageUrl } },
          prices: { usd: c.marketPrice, usd_foil: c.marketPriceFoil },
          ...(c.variantPrices && { variantPrices: c.variantPrices }),
        }
      })
  }
  // Fallback: live API
  try {
    const res = await fetch(`${BASE}/cards/search?q=${encodeURIComponent(query)}&page_size=20`, { cache: 'no-store' })
    if (!res.ok) return []
    const data = await res.json()
    return data.results ?? data ?? []
  } catch {
    return []
  }
}

export async function getLorcanaSets(): Promise<LorcanaSet[]> {
  let sets: LorcanaSet[]
  try {
    // no-store: Next's data cache otherwise keeps this for a YEAR — new sets (Hyperia City) never
    // appeared. getSetsForGame() already caches the result in memory.
    const res = await fetch(`${BASE}/sets`, { cache: 'no-store' })
    if (!res.ok) sets = await getRegistryLorcanaSets()
    else {
      const data = await res.json()
      const results = data.results ?? data ?? []
      sets = results.length > 0 ? results : await getRegistryLorcanaSets()
    }
  } catch {
    sets = await getRegistryLorcanaSets()
  }
  // Sets created via the Admin Catalog page ("source": "manual" in the registry) don't
  // exist on lorcast at all, so the live /sets call above will never include them — merge them
  // in here regardless of which branch above ran, or they'd never appear in the set picker.
  const registrySets = await getLorcanaRegistrySets()
  // A release date staff set in the Admin Catalog wins over lorcast's — before this, the edit
  // "saved" and then reverted on the next load because lorcast's date was always used.
  const registryDate = new Map(registrySets.filter((s) => s.releaseDate).map((s) => [s.setName, s.releaseDate!]))
  sets = sets.map((x) => (registryDate.has(x.name) ? { ...x, released_at: registryDate.get(x.name) } : x))
  const manualOnly = registrySets.filter(
    (s) => s.source === 'manual' && !sets.some((x) => x.name === s.setName),
  )
  if (manualOnly.length > 0) {
    sets = [...sets, ...manualOnly.map((s) => ({
      id: s.lorcastId ?? '', code: s.code ?? '', name: s.setName, released_at: s.releaseDate ?? undefined, source: s.source,
    }))]
  }
  return sets
}

// Fallback when the live lorcast /sets API is unreachable — sourced from the registry
// (Firestore registry/main doc, kept up to date by Admin Catalog's "Sync Card Data" feature)
// instead of a hardcoded array. LORCANA_SETS_MINIMAL_FALLBACK only covers the
// extremely unlikely case where the registry file itself is missing.
async function getRegistryLorcanaSets(): Promise<LorcanaSet[]> {
  const sets = await getLorcanaRegistrySets()
  if (sets.length === 0) return LORCANA_SETS_MINIMAL_FALLBACK
  return sets.map((s) => ({
    id: s.lorcastId ?? '',
    code: s.code ?? '',
    name: s.setName,
    released_at: s.releaseDate ?? undefined,
    source: s.source,
  }))
}

const LORCANA_SETS_MINIMAL_FALLBACK: LorcanaSet[] = [
  { id: '1', code: 'TFC', name: 'The First Chapter', released_at: '2023-08-18' },
  { id: '2', code: 'ROF', name: 'Rise of the Floodborn', released_at: '2023-11-17' },
  { id: '3', code: 'ITI', name: 'Into the Inklands', released_at: '2024-02-23' },
]
