import { verifyAdminRequest } from '@/lib/firebase/verifyAdminRequest'
import { runTcgplayerGameSync } from '@/lib/api/tcgplayerGameRoutes'

export const dynamic = 'force-dynamic'
// Reads ~70 Kayou pages one at a time (Kayou My Little Pony — scripts/lib/kayou-mlp.mjs): ~1 minute.
// The daily job (sync-tcgplayer-games.yml) and `npm run download-cards -- --only mlp` are the reliable paths.
export const maxDuration = 300

// The staff portal's "Sync Card Data" (admin only). Shared with the TCGplayer-sourced games:
// lib/api/tcgplayerGameRoutes.ts (it calls downloadMlp for this game)
export async function POST(request: Request) {
  const unauthorized = await verifyAdminRequest(request)
  if (unauthorized) return unauthorized
  return runTcgplayerGameSync('mlp')
}
