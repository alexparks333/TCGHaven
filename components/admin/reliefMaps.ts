import type { FirebaseStorage } from 'firebase/storage'
import { badgeAsset } from '@/lib/badgeAssets'
import type { BadgeDef } from '@/lib/badges'
import { analyzeArt, connectRelief, keptAnswers, loadKit, reliefInfoOf, reliefSettings, saveKit, withKeptAnswers, type ReliefPart } from '@/lib/reliefStudio'

// Make a picture's 3D maps on the HavenRelief server and keep them in Storage — what the staff badge
// editor's "Generate" does (BadgesAdmin.tsx), shared with the layered-badge Designer's parts
// (PinSceneEditor.tsx). Answers already kept with the old kit are reused; only `redo` and anything
// missing are bought.

export class ReliefMapsError extends Error {
  /** HavenRelief isn't running on this computer (localhost) */
  offline: boolean
  constructor(msg: string, offline = false) { super(msg); this.offline = offline }
}

export async function makeReliefMaps({ artUrl, folder, storage, ticket, prev, useAlpha, redo = [] }: {
  artUrl: string
  folder: string                 // Storage folder for the kit, e.g. badges/{id}
  storage: FirebaseStorage
  ticket: () => Promise<Response> // the staff portal's /api/relief/ticket
  prev: Pick<BadgeDef, 'reliefKit' | 'reliefInfo'>
  useAlpha: boolean
  redo?: ReliefPart[]
}): Promise<Required<Pick<BadgeDef, 'reliefKit'>> & Pick<BadgeDef, 'reliefInfo'>> {
  const problem = await connectRelief(ticket)
  if (problem === 'offline-local') throw new ReliefMapsError('HavenRelief isn’t running on this computer', true)
  if (problem) throw new ReliefMapsError(problem === 'not-set-up' ? 'HavenRelief isn’t set up on this site (HAVENRELIEF_URL / HAVENRELIEF_SECRET in Vercel)' : problem)
  const r = await fetch(badgeAsset(artUrl)!)
  if (!r.ok) throw new ReliefMapsError('couldn’t read the art back')
  const reuse = keptAnswers(prev.reliefKit, prev.reliefInfo, redo)
  const files = await analyzeArt(await r.blob(), 'high', useAlpha, 'new', redo, reuse)
  const kit = await loadKit(files)
  const reliefInfo = await reliefInfoOf(files)
  const reliefKit = withKeptAnswers(await saveKit(storage, folder, kit), prev.reliefKit, reuse)
  return { reliefKit, reliefInfo }
}

/** A new analysis's settings: the old ones kept, except what belongs to one analysis (its pieces,
 *  names, finishes and details) */
export function freshReliefSettings(r: BadgeDef['relief'], useAlpha: boolean): BadgeDef['relief'] {
  return { ...reliefSettings(r), artHoles: useAlpha, levelRule: 'borders' as const, pieces: {}, soft: {}, flat: {}, names: {}, off: [], materials: {}, finishOpts: {}, details: {}, finishOff: [], finishLayers: [] }
}
