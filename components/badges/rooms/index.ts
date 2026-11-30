import type { GalleryScene } from '@/lib/galleryScenes'
import type { RoomMaker } from './types'
import { havenRoom } from './haven'

/** The room for a scene — each one past the Haven Gallery is its own download, fetched when shown.
 *  A scene that fails to load (a broken file, offline) falls back to the Haven Gallery. */
export async function loadRoom(scene: GalleryScene): Promise<RoomMaker> {
  try {
    const src = scene.source
    if (src.kind === 'glb') {
      const { glbRoom } = await import('./glb')
      const maker = glbRoom(src.url)
      await maker.prepare?.()
      return maker
    }
    if (src.room === 'conservatory') return (await import('./conservatory')).conservatoryRoom
  } catch (e) {
    console.warn(`Pin Museum: the "${scene.name}" scene couldn't load — showing the Haven Gallery`, e)
  }
  return havenRoom
}
