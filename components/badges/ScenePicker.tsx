'use client'

import { useMemo } from 'react'
import { createPortal } from 'react-dom'
import { Check, Crown, Lock, X } from 'lucide-react'
import { useAuth } from '@/components/auth/AuthProvider'
import { usePremiumAccess } from '@/components/premium/PremiumProvider'
import { APP_OWNER_UIDS } from '@/lib/accountRoles'
import { canUseScene, unlockLabel, type GalleryScene, type SceneAccess } from '@/lib/galleryScenes'
import { useGalleryScenes } from '@/lib/galleryScenesLive'

// Choosing the Pin Museum's scene (2026-11-30) — lib/galleryScenes.ts. Scenes you can't use yet show
// how they unlock; Premium ones open the Premium sheet. Buying a scene on its own comes later.

/** What the signed-in collector has that unlocks scenes. The Owner (and the dev server) gets every scene. */
export function useSceneAccess(): SceneAccess {
  const { user } = useAuth()
  const premium = usePremiumAccess()
  const uid = user?.uid
  return useMemo(() => ({
    premium: premium.unlocked,
    premiumSince: premium.entitlement?.premiumSince ?? null,
    owned: [],
    all: (!!uid && APP_OWNER_UIDS.has(uid)) || process.env.NODE_ENV === 'development',
  }), [premium.unlocked, premium.entitlement?.premiumSince, uid])
}

export function ScenePicker({ current, onPick, onClose }: { current: string; onPick: (id: string) => void; onClose: () => void }) {
  const access = useSceneAccess()
  const { openPremium } = usePremiumAccess()
  // Drafts (still being made, /admin/locations) only for the Owner and the dev server
  const { scenes } = useGalleryScenes()
  const shown = scenes.filter((s) => s.status !== 'draft' || access.all)
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-label="Choose your museum's scene" onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-[#0d1512] text-[#efe2c2] shadow-2xl ring-1 ring-[#d9b46a]/25">
        <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
          <div>
            <div className="pinbook-serif text-[0.6875rem] uppercase tracking-[0.32em] text-[#d9b46a]/70">Your Pin Museum</div>
            <h2 className="pinbook-serif mt-1 text-xl font-bold text-[#f3dc9f]">Choose a scene</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full text-[#efe2c2]/70 hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="grid gap-3 overflow-y-auto px-5 pb-5 sm:grid-cols-2">
          {shown.map((s) => (
            <SceneCard key={s.id} scene={s} current={s.id === current} usable={canUseScene(s, access)}
              onPick={() => onPick(s.id)}
              onLocked={() => { if (s.unlock.some((u) => u.kind !== 'purchase')) openPremium('pin-display') }} />
          ))}
        </div>
      </div>
    </div>,
    document.body,
  )
}

function SceneCard({ scene, current, usable, onPick, onLocked }: { scene: GalleryScene; current: boolean; usable: boolean; onPick: () => void; onLocked: () => void }) {
  const buyOnly = scene.unlock.length > 0 && scene.unlock.every((u) => u.kind === 'purchase')
  return (
    <button type="button" onClick={usable ? onPick : onLocked} disabled={!usable && buyOnly}
      className={`group overflow-hidden rounded-xl text-left ring-1 transition ${current ? 'ring-2 ring-[#d9b46a]' : 'ring-white/10 hover:ring-[#d9b46a]/50'} disabled:cursor-default`}>
      <div className="relative aspect-[16/10]" style={{ background: scene.swatch }}>
        {scene.preview && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={scene.preview} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]" />
        )}
        {current && (
          <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-[#d9b46a] px-2 py-0.5 text-[0.6875rem] font-bold text-[#1b1408]">
            <Check className="h-3 w-3" /> Showing
          </span>
        )}
        {!usable && (
          <span className="absolute inset-0 grid place-items-center bg-black/45">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1 text-xs font-semibold text-[#f3dc9f]">
              {buyOnly ? <Lock className="h-3.5 w-3.5" /> : <Crown className="h-3.5 w-3.5" />} {unlockLabel(scene)}
            </span>
          </span>
        )}
      </div>
      <div className="bg-[#111c17] px-3 py-2.5">
        <div className="pinbook-serif font-bold text-[#f3dc9f]">{scene.name}{scene.status === 'draft' && <span className="ml-2 align-middle rounded bg-white/10 px-1.5 py-0.5 font-sans text-[0.625rem] font-bold uppercase tracking-wide text-[#efe2c2]/70">Draft</span>}</div>
        <div className="mt-0.5 text-xs leading-snug text-[#efe2c2]/65">{scene.blurb}</div>
        {!usable && buyOnly && <div className="mt-1 text-[0.6875rem] text-[#d9b46a]/70">Coming soon</div>}
      </div>
    </button>
  )
}
