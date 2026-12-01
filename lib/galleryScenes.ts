// Pin Museum scenes (2026-11-30): the room the Pin Museum's pins stand in — the Haven Gallery by
// default, and more to collect: with Haven Premium, after staying with Premium a while, or bought one
// by one (buying comes later; the rules are here already). Plain data and rules only — no three.js —
// so the profile and the Premium sheet can use it without loading the 3D code.
//
// A scene is made one of two ways (docs/pin-museum-scenes.md):
//   • 'code' — built in three.js (components/badges/rooms/), for effects a file can't carry
//   • 'glb'  — a scene file made in Blender (or any 3D tool) and exported as .glb: its animations play
//     in real time, its lights light the pins, and empties named PIN_1 … PIN_6 mark where they stand.

export type SceneUnlock =
  /** Free with any active Haven Premium */
  | { kind: 'premium' }
  /** After this many months of Haven Premium (counted from `premiumSince` on the entitlement) */
  | { kind: 'tenure'; months: number }
  /** Bought on its own — Stripe on the web, Apple / Google in the apps (not built yet) */
  | { kind: 'purchase'; usd: number; productId: string }

export type SceneSource =
  | { kind: 'code'; room: 'haven' | 'conservatory' }
  | { kind: 'glb'; url: string }

/** A scene's look, tuned in Locations over the room's own (components/badges/rooms/types.ts RoomLook).
 *  Colours are 0xRRGGBB numbers. */
export interface SceneLook {
  background?: number
  fog?: boolean
  exposure?: number
  env?: number
  bloom?: [number, number, number]
  vignette?: number
  grain?: number
  spotColor?: number
  spotPower?: number
  beams?: boolean
  key?: number
  /** The gallery's marble plinths under the pins (a scene file without its own pedestals) */
  plinths?: boolean
}

export interface GalleryScene {
  id: string
  name: string
  blurb: string
  /** A still of the scene for the picker (16:10, under public/scenes/ or a Storage URL) */
  preview?: string
  /** The picker's backdrop while the preview loads, or without one (CSS background) */
  swatch: string
  source: SceneSource
  /** Any one of these unlocks it; empty = everyone with the Pin Museum */
  unlock: SceneUnlock[]
  /** 'draft': staff are still working on it — only the Owner (and the dev server) can pick it */
  status?: 'live' | 'draft'
  /** Its look, tuned in Locations (over the room's own) */
  look?: SceneLook
}

export const DEFAULT_SCENE = 'haven-gallery'

export const GALLERY_SCENES: GalleryScene[] = [
  {
    id: 'haven-gallery',
    name: 'The Haven Gallery',
    blurb: 'Black marble plinths under warm spotlights, in a dark green gallery.',
    preview: '/scenes/haven-gallery.webp',
    swatch: 'radial-gradient(circle at 50% 30%, #6b5226 0%, #1a2a22 45%, #070d0b 100%)',
    source: { kind: 'code', room: 'haven' },
    unlock: [],
  },
  {
    id: 'conservatory',
    name: 'The Overgrown Conservatory',
    blurb: 'An old glasshouse at dusk — vines swaying from the roof, fireflies drifting between the pins.',
    preview: '/scenes/conservatory.webp',
    swatch: 'radial-gradient(circle at 50% 25%, #e7a96b 0%, #3f5f4a 40%, #0c1712 100%)',
    source: { kind: 'code', room: 'conservatory' },
    unlock: [{ kind: 'premium' }],
  },
]

/** The scene with this id in `list` (the live list — lib/galleryScenesLive.ts), else the default */
export function sceneById(id: string | undefined | null, list: GalleryScene[] = GALLERY_SCENES): GalleryScene {
  return list.find((s) => s.id === id) ?? list.find((s) => s.id === DEFAULT_SCENE) ?? GALLERY_SCENES[0]
}

/** The saved list (gallery_scenes/main, edited at /admin/locations) over the built-in scenes. A scene
 *  built in code always keeps its code-side source (a stale doc can't point it elsewhere), and one added
 *  in code but not saved yet is appended. The default scene is always live and included. */
export function mergeScenes(stored: GalleryScene[] | undefined | null): GalleryScene[] {
  if (!Array.isArray(stored) || !stored.length) return GALLERY_SCENES
  const builtIn = new Map(GALLERY_SCENES.map((s) => [s.id, s]))
  const out = stored
    .filter((s) => s && typeof s.id === 'string' && s.source && (s.source.kind === 'glb' || builtIn.has(s.id)))
    .map((s) => {
      const code = builtIn.get(s.id)
      const merged = code ? { ...s, source: code.source } : s
      return s.id === DEFAULT_SCENE ? { ...merged, status: 'live' as const, unlock: [] } : merged
    })
  for (const s of GALLERY_SCENES) if (!out.some((x) => x.id === s.id)) out.push(s)
  return out
}

/** What the viewer has that unlocks scenes */
export interface SceneAccess {
  /** Haven Premium right now (or the launch switch is off: everything open) */
  premium: boolean
  /** When their Premium began (ms), for tenure scenes — null until the server records it */
  premiumSince: number | null
  /** Scene ids bought */
  owned: string[]
  /** The Owner (and the dev server): every scene, to try them */
  all?: boolean
}

const MONTH = 30.44 * 24 * 60 * 60 * 1000

export function premiumMonths(a: SceneAccess, now = Date.now()): number {
  return a.premium && a.premiumSince ? Math.max(0, Math.floor((now - a.premiumSince) / MONTH)) : 0
}

export function canUseScene(s: GalleryScene, a: SceneAccess, now = Date.now()): boolean {
  if (a.all || !s.unlock.length || a.owned.includes(s.id)) return true
  return s.unlock.some((u) =>
    u.kind === 'premium' ? a.premium
      : u.kind === 'tenure' ? premiumMonths(a, now) >= u.months
        : false) // 'purchase': only by owning it, above
}

/** How it unlocks, for the picker ("With Haven Premium", "After 3 months of Premium", "$4.99") */
export function unlockLabel(s: GalleryScene): string {
  if (!s.unlock.length) return 'Included'
  return s.unlock.map((u) =>
    u.kind === 'premium' ? 'With Haven Premium'
      : u.kind === 'tenure' ? `After ${u.months} ${u.months === 1 ? 'month' : 'months'} of Premium`
        : `$${u.usd.toFixed(2)}`).join(' · or ')
}
