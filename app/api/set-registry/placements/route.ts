import { NextResponse } from 'next/server'
import { doc, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import { RegistryRejection, type RiftboundPlacement } from '@/lib/api/registry'
import { updateReviewSide, loadReviewSide, loadReviewSets, isReviewGame, numberPlacements, type ReviewGame, type ReviewSetInfo } from '@/lib/api/review'
import { loadCatalog, invalidateCatalogCache } from '@/lib/api/catalog'
import { ensureAdminAuth } from '@/lib/firebase/adminAuth'
import { verifyAdminRequest } from '@/lib/firebase/verifyAdminRequest'
import { GAME_LABELS } from '@/lib/types'

export const dynamic = 'force-dynamic'

// Staff review of the TCGplayer products a Riftbound sync placed on its own (Needs Review page) —
// see discoverRiftboundProducts() in scripts/lib/catalog-sync.mjs.
//
// POST { changes: [{ productId, setName?, reviewed?, denied?, displayName? }] }
//   setName      — move the card to that set
//   denied       — true: hide it and never add it back on a sync; false: recover it (into setName
//                  if given, else where it was before it was denied), back in the review queue
//   ignored      — true: not sure yet — hidden for now, offered again by the next sync (in that
//                  sync's batch); false: undo that. Accepting / moving / denying clears it.
//   displayName  — the name the website shows ('' = back to the name built from TCGplayer's)
//   image        — 'tcgplayer' | 'riot' | 'none' | 'auto' (TCGplayer's photo if any, else Riot's)
//   reviewed     — mark checked
// Also { completeReview: at } / { reopenReview: at } — file a sync's review (by its addedAt) under
// Completed on Needs Review, or bring it back. `changes` may be empty then.
// Every change applies to the catalog card (`tcg-{productId}`) right away, so it doesn't wait for
// the next sync, which then keeps it.

// Same naming as placementDefaultName() in catalog-sync.mjs (duplicated across the runtime
// boundary on purpose, like the other shared helpers there).
// Lorcana's and Pokémon's promo cards keep the sync's name as-is
function defaultName(tcgplayerName: string, game: ReviewGame = 'riftbound'): string {
  if (game !== 'riftbound') return tcgplayerName
  const base = tcgplayerName.replace(/\s*\([^)]*\)/g, '').trim()
  const parens = Array.from(tcgplayerName.matchAll(/\(([^)]*)\)/g)).map((m) => m[1].trim()).filter(Boolean)
  return `${base} (${parens.join(', ') || 'Promo'})`
}

interface Change {
  productId: number
  setName?: string | null
  reviewed?: boolean
  denied?: boolean
  ignored?: boolean
  displayName?: string
  image?: 'tcgplayer' | 'riot' | 'none' | 'auto'
}

const tcgPhotoUrl = (productId: number) => `https://tcgplayer-cdn.tcgplayer.com/product/${productId}_in_1000x1000.jpg`

// TCGplayer's photo for a product, or '' if it hasn't photographed it (the URL 403s).
async function tcgPhotoIfAny(productId: number): Promise<string> {
  try {
    const res = await fetch(tcgPhotoUrl(productId), { method: 'HEAD', headers: { 'User-Agent': 'TCGHaven/1.0' } })
    return res.ok ? tcgPhotoUrl(productId) : ''
  } catch {
    return ''
  }
}

// Riot's gallery art for the card a placement is a printing of: same collector code ("013/298").
async function riotArt(publicCode: string | undefined): Promise<string> {
  const code = (publicCode ?? '').split('-').slice(1).join('-')
  if (!code) return ''
  const all = await loadCatalog<{ id: string; publicCode?: string; imageUrl?: string }>('riftbound')
  return all.find((c) => !c.id.startsWith('tcg-') && (c.publicCode ?? '').split('-').slice(1).join('-') === code)?.imageUrl ?? ''
}

// Games whose promo cards go through Needs Review: Riftbound (discoverRiftboundProducts); Lorcana,
// Pokémon, One Piece, Yu-Gi-Oh! and the TCGplayer engine's games (reviewTcgplayerPromos) —
// lib/api/review.ts says where each one's review is stored.
// `game` defaults to riftbound.

// GET ?game=pokemon — a game's review, for the Needs Review board, with every card's review ID
// (numbered here the first time a sync's cards are read). Games off the registry (Pokémon, One
// Piece, Yu-Gi-Oh!, the TCGplayer games) also list the sets a card can be placed in.
export async function GET(request: Request) {
  const game = new URL(request.url).searchParams.get('game')
  if (!isReviewGame(game)) return NextResponse.json({ error: 'game must be a game with Needs Review (lib/api/review.ts REVIEW_GAMES)' }, { status: 400 })
  let [side, sets] = await Promise.all([loadReviewSide(game), loadReviewSets(game)])
  // Review IDs (YGO-0007-12): a sync's new cards get theirs the first time the review is read —
  // saved on the latest copy, so they're the same for everyone and never change (lib/api/review.ts)
  // Best effort: the review still loads (without IDs) if numbering can't be saved right now
  let numberingError: string | undefined
  // Only a staff request saves the numbers — an anonymous read (npm run review) never makes this
  // server sign in and write
  const staff = !(await verifyAdminRequest(request))
  if (staff && numberPlacements(structuredClone(side.placements))) {
    try {
      await ensureAdminAuth()
      await updateReviewSide(game, (s) => { numberPlacements(s.placements) })
      side = await loadReviewSide(game)
    } catch (e) {
      numberingError = (e as Error).message
      console.error(`Numbering ${game}'s review failed:`, e)
    }
  }
  return NextResponse.json({ ...side, ...(sets ? { sets } : {}), ...(numberingError ? { numberingError } : {}) }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: Request) {
  const unauthorized = await verifyAdminRequest(request)
  if (unauthorized) return unauthorized

  const body = await request.json().catch(() => null)
  const game: ReviewGame = isReviewGame(body?.game) ? body.game : 'riftbound'
  const completeReview = typeof body?.completeReview === 'string' ? body.completeReview : null
  const reopenReview = typeof body?.reopenReview === 'string' ? body.reopenReview : null
  const changes = Array.isArray(body?.changes) ? (body.changes as Change[]) : completeReview || reopenReview ? [] : null
  if (!changes || changes.some((c) => typeof c?.productId !== 'number')) {
    return NextResponse.json({ error: 'Expected { changes: [{ productId: number, setName?, reviewed?, denied?, displayName? }] }' }, { status: 400 })
  }

  // This server signs in as the sync account to write (ADMIN_EMAIL / ADMIN_PASSWORD). If it can't —
  // e.g. a dev server whose .env.local has old credentials — say so plainly: nothing is saved
  try { await ensureAdminAuth() } catch (e) { return signInFailed(e) }
  type SetInfo = ReviewSetInfo
  // Sets kept off the registry (Pokémon, One Piece, Yu-Gi-Oh!, the TCGplayer engine's games) — read before the transaction (it must not fetch)
  const ownSets = (await loadReviewSets(game)) ?? undefined
  type Touched = { placement: RiftboundPlacement; moved: boolean; renamed: boolean; image: Change['image'] }
  // On the latest registry, in a transaction: two staff deciding cards at the same moment (or a
  // sync adding new ones meanwhile) both land, instead of the last save undoing the other's.
  // Re-run from scratch if the doc changed underneath, so everything is rebuilt in here.
  let applied: { touched: Map<number, Touched>; setByName: Map<string, SetInfo>; placements: RiftboundPlacement[]; completed: Array<{ at: string; completedAt: string }> }
  try {
    applied = await updateReviewSide(game, (side, sets) => {
      const placements = side.placements ?? []
      const setByName = new Map(sets.map((s) => [s.setName, s]))
      const touched = new Map<number, Touched>()
      const mark = (p: RiftboundPlacement, what: 'moved' | 'renamed') => {
        const t = touched.get(p.productId) ?? { placement: p, moved: false, renamed: false, image: undefined }
        t[what] = true
        touched.set(p.productId, t)
      }

      for (const change of changes) {
        const p = placements.find((x) => x.productId === change.productId)
        if (!p) throw new RegistryRejection(`No placement for TCGplayer product ${change.productId}`, 404)
        const decisionBefore = `${p.reviewed}|${!!p.denied}|${!!p.ignored}|${p.setName}`
        if (typeof change.setName === 'string' && !setByName.has(change.setName)) {
          throw new RegistryRejection(`No ${GAME_LABELS[game]} set named "${change.setName}"`, 404)
        }

        if (change.ignored === true && !p.ignored) {
          p.ignored = true
          p.reviewed = false
          mark(p, 'moved')
        } else if (p.ignored && (change.ignored === false || change.reviewed === true || change.setName !== undefined || change.denied !== undefined)) {
          p.ignored = false
          mark(p, 'moved')
        }

        if (change.denied === true && !p.denied) {
          p.previousSetName = p.setName
          p.setName = null
          p.denied = true
          p.reviewed = true
          p.auto = false
          mark(p, 'moved')
        } else if (change.denied === false && (p.denied || p.setName === null)) {
          // (setName null without `denied` = left out before Deny existed, or the sync couldn't place it)
          p.denied = false
          p.setName = change.setName !== undefined ? change.setName : p.previousSetName ?? null
          delete p.previousSetName
          p.reviewed = false
          p.auto = false
          mark(p, 'moved')
        } else if (change.setName !== undefined && change.setName !== p.setName) {
          p.setName = change.setName
          p.denied = false
          p.auto = false
          mark(p, 'moved')
        }

        if (change.displayName !== undefined) {
          const name = change.displayName.trim()
          if (name && name !== defaultName(p.name, game)) p.displayName = name
          else delete p.displayName
          mark(p, 'renamed')
        }
        if (change.image !== undefined) {
          if (change.image === 'auto') delete p.image
          else p.image = change.image
          const t = touched.get(p.productId) ?? { placement: p, moved: false, renamed: false, image: undefined }
          t.image = change.image
          touched.set(p.productId, t)
        }
        if (change.reviewed !== undefined) p.reviewed = change.reviewed
        // When staff last decided on it (accept / ignore / deny / move) — the Reviewed tab's order.
        // Back in the review queue = no decision.
        if (!p.reviewed && !p.denied && !p.ignored) delete p.decidedAt
        else if (`${p.reviewed}|${!!p.denied}|${!!p.ignored}|${p.setName}` !== decisionBefore) p.decidedAt = new Date().toISOString()
      }
      side.placements = placements

      let completed = side.completedReviews ?? []
      if (completeReview) {
        const open = placements.filter((p) => p.addedAt === completeReview && !p.reviewed && !p.denied && !p.ignored)
        if (open.length) throw new RegistryRejection(`${open.length} card${open.length === 1 ? ' is' : 's are'} still waiting for a decision`, 409)
        completed = [...completed.filter((c) => c.at !== completeReview), { at: completeReview, completedAt: new Date().toISOString() }]
      }
      if (reopenReview) completed = completed.filter((c) => c.at !== reopenReview)
      side.completedReviews = completed
      return { touched, setByName, placements, completed }
    }, { sets: ownSets })
  } catch (e) {
    if (e instanceof RegistryRejection) return NextResponse.json({ error: e.message }, { status: e.status })
    throw e
  }
  const { touched, setByName, placements, completed } = applied

  // Apply to the catalog cards now. One the sync hasn't built yet is created by the next sync.
  let changedCards = 0
  const images: Record<number, string> = {}
  for (const { placement: p, moved, renamed, image } of Array.from(touched.values())) {
    const ref = doc(db, 'catalog', game, 'cards', `tcg-${p.productId}`)
    const snap = await getDoc(ref)
    if (!snap.exists()) continue
    const set = p.setName ? setByName.get(p.setName) : null
    const patch: Record<string, unknown> = { updatedAt: serverTimestamp() }
    if (moved) {
      if (set && !p.ignored) {
        Object.assign(patch, { setName: set.setName, hidden: false })
        // Riftbound cards carry their set's code and a placement rarity; Lorcana promos keep theirs;
        // a Pokémon card's `set` is its set's id
        if (game === 'riftbound') Object.assign(patch, { setCode: set.setCode, rarity: set.tcgplayerOnly ? set.tcgplayerRarity || 'Event Promo' : 'Promo' })
        if (game === 'pokemon' && set.id) patch.set = set.id
      }
      else patch.hidden = true
    }
    if (renamed) patch.name = p.displayName ?? defaultName(p.name, game)
    if (image !== undefined) {
      const publicCode = snap.data().publicCode as string | undefined
      patch.imageUrl = image === 'none' ? ''
        : image === 'tcgplayer' ? await tcgPhotoIfAny(p.productId)
        : image === 'riot' ? (game === 'riftbound' ? await riotArt(publicCode) : '')
        : (await tcgPhotoIfAny(p.productId)) || (game === 'riftbound' ? await riotArt(publicCode) : '')
      images[p.productId] = patch.imageUrl as string
    }
    await updateDoc(ref, patch)
    changedCards++
  }
  // No snapshot rebuild here (it reads every card — that's what made each click take seconds):
  // the edits carry updatedAt, so every server's catalog cache picks them up through its normal
  // delta pull; this server's is just dropped so it reloads now. The next sync rewrites the snapshot.
  if (changedCards > 0) invalidateCatalogCache(game)

  return NextResponse.json({ ok: true, placements, completedReviews: completed, changedCards, images })
}

function signInFailed(e: unknown) {
  console.error('Needs Review: this server could not sign in to save:', e)
  return NextResponse.json({
    error: `Nothing was saved — this server couldn't sign in to the database (${(e as Error).message}). On a dev server, check ADMIN_EMAIL / ADMIN_PASSWORD in .env.local; the live site is unaffected.`,
  }, { status: 503 })
}
