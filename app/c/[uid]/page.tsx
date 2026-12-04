'use client'

import dynamic from 'next/dynamic'
import { isComingSoon } from '@/lib/comingSoon'
import { ComingSoon } from '@/components/ComingSoon'

const CommunityPage = dynamic(() => import('@/components/pages/CommunityPage'), { ssr: false })

// /c/{creatorUid} — a community's page (docs/creators.md "Communities")
export default function Page({ params }: { params: { uid: string } }) {
  // Still in development on the live site (lib/comingSoon.ts)
  if (isComingSoon('communities')) return <ComingSoon feature="communities" />
  return <CommunityPage uid={decodeURIComponent(params.uid)} />
}
