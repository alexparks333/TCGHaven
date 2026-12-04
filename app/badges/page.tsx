import dynamic from 'next/dynamic'
import { isComingSoon } from '@/lib/comingSoon'
import { ComingSoon } from '@/components/ComingSoon'

const PageContent = dynamic(() => import('@/components/pages/BadgesPage'), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center h-64">
      <div className="text-slate-600 text-sm">Loading…</div>
    </div>
  ),
})

// A wrapper, not `export default PageContent` — see CLAUDE.md quirk #30.
export default function Page() {
  // Still in development on the live site (lib/comingSoon.ts)
  if (isComingSoon('badges')) return <ComingSoon feature="badges" />
  return <PageContent />
}
