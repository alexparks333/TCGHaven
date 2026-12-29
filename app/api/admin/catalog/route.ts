import { NextResponse } from 'next/server'
import { loadCatalog, loadCatalogMap, sortCatalogCards } from '@/lib/api/catalog'
import { mergedCardOf } from '@/lib/api/mergedCard'
import type { Game } from '@/lib/types'
import { ALL_GAMES } from '@/lib/types'
import { verifyAdminRequest } from '@/lib/firebase/verifyAdminRequest'

export const dynamic = 'force-dynamic'

const GAMES: Game[] = [...ALL_GAMES]

interface CatalogCard {
  id: string
  name: string
  number: string
  set?: string
  setCode?: string
  setName: string
  rarity?: string
  imageUrl: string
  marketPrice?: number
  marketPriceFoil?: number
  hidden?: boolean
  source?: 'scraped' | 'manual'
  mergedInto?: string
}

// Staff fields a collector never sees
const STAFF_ONLY = ['notes', 'manualPriceNote', 'manualPriceAt', 'priceSource', 'rarityAuto', 'rarityOverride', 'setAuto', 'setOverride', 'mergedInto']

// Read-only listing. A staff request (adminFetch) gets every card of the set, hidden ones included,
// so Admin Catalog can show and un-hide them. Anyone else (2026-12-29 — the badge maker's card
// picker reads it too) gets one set's visible cards without staff notes, and never a whole catalog.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const game = searchParams.get('game') as Game | null
  const setName = searchParams.get('set')

  if (!game || !GAMES.includes(game)) {
    return NextResponse.json({ error: 'game must be one of: ' + GAMES.join(', ') }, { status: 400 })
  }
  const staff = !(await verifyAdminRequest(request))

  // `?prefix=tcg-` — only cards whose id starts with it (Needs Review's TCGplayer cards, without
  // sending all ~28k Pokémon cards)
  const prefix = searchParams.get('prefix')
  if (!staff && !setName) return NextResponse.json({ error: 'Sign in to the staff portal to list more than one set' }, { status: 401 })
  const catalog = await loadCatalog<CatalogCard>(game)
  const filtered = catalog.filter((c) => (!setName || c.setName === setName) && (!prefix || c.id.startsWith(prefix)) && (staff || !c.hidden))
  const sorted = sortCatalogCards(filtered)
  const byId = await loadCatalogMap<CatalogCard>(game)

  const cards = sorted.map((c) => {
    const out: Record<string, unknown> = { ...c, isCustom: c.source === 'manual', isHidden: !!c.hidden }
    if (!staff) for (const k of STAFF_ONLY) delete out[k]
    else if (c.mergedInto) out.mergedCard = mergedCardOf(c, byId)
    return out
  })

  return NextResponse.json(cards)
}
