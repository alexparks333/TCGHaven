'use client'

import { Award, Crown, Sparkles, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { DevFeature } from '@/lib/comingSoon'

// What collectors see in place of a feature still in development (lib/comingSoon.ts): what it is and
// what it will do, so someone trying the app understands it's on the way, not broken.

const COPY: Record<DevFeature, { icon: typeof Award; title: string; lead: string; points: string[] }> = {
  badges: {
    icon: Award,
    title: 'Haven Badges',
    lead: 'Collect cards, earn pins. Every set you complete will unlock a badge for your pin book.',
    points: [
      'Pin books for every game — each badge fills in as you collect its cards',
      'Grayscale, then full colour as you get closer to finishing a set',
      'Show your favourite pins on your profile for friends to see',
    ],
  },
  communities: {
    icon: Users,
    title: 'Communities',
    lead: 'A home for your local card shop, league or collecting group, right inside TCG Haven.',
    points: [
      'Join your shop’s or group’s community from its own page',
      'Read its posts and notes from the people who run it',
      'Earn its own community badges as you collect',
    ],
  },
  // no prices here — they show once Premium is on sale (lib/comingSoon.ts)
  premium: {
    icon: Crown,
    title: 'Haven Premium',
    lead: 'Extra tools for serious collectors. Everything you use today stays free.',
    points: [
      'Unlimited card scans',
      'Price history for every card',
      'Your portfolio over time, with profit and analytics',
    ],
  },
  // Kayou My Little Pony — not offered as a game on the live site yet; this panel is for completeness
  mlp: {
    icon: Sparkles,
    title: 'My Little Pony',
    lead: 'Kayou’s My Little Pony cards — the Trading Card Game and Friendship Eternal — are on the way.',
    points: [
      'Every English set, with pictures',
      'Track your pony cards next to your other games',
    ],
  },
}

export function SoonTag({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center text-[0.5625rem] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700', className)}>
      Soon
    </span>
  )
}

/** `page`: a whole page's worth (the Badges page, a community link). `inline`: inside a tab or card. */
export function ComingSoon({ feature, variant = 'page' }: { feature: DevFeature; variant?: 'page' | 'inline' }) {
  const { icon: Icon, title, lead, points } = COPY[feature]
  const page = variant === 'page'
  return (
    <div className={cn('flex justify-center', page ? 'py-10 md:py-16 px-1' : 'py-6')}>
      <div className={cn('w-full text-center', page ? 'max-w-lg card-glass p-8 md:p-10' : 'max-w-md')}>
        <div className="mx-auto w-16 h-16 rounded-2xl bg-violet-600/10 border border-violet-600/20 flex items-center justify-center">
          <Icon size={30} className="text-violet-600" />
        </div>
        <span className="mt-5 inline-flex items-center gap-1.5 text-[0.6875rem] font-bold uppercase tracking-[0.14em] px-3 py-1 rounded-full bg-amber-500/15 text-amber-700">
          <Sparkles size={12} />Coming soon
        </span>
        <h2 className={cn('font-bold text-ink mt-3', page ? 'text-2xl' : 'text-xl')}>{title}</h2>
        <p className="text-sm text-slate-400 mt-2 leading-relaxed">{lead}</p>
        <ul className="mt-5 space-y-2.5 text-left inline-block">
          {points.map((p) => (
            <li key={p} className="flex items-start gap-2.5 text-sm text-slate-300">
              <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-violet-600 shrink-0" />{p}
            </li>
          ))}
        </ul>
        <p className="text-xs text-slate-500 mt-6">We’re putting the finishing touches on it — it’ll appear here when it’s ready.</p>
      </div>
    </div>
  )
}
