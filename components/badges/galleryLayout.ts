// The Pin Display gallery's layout (PinGallery.tsx) — its own tiny file so BadgeShowcase can size the
// gallery's space before three.js has loaded (importing PinGallery itself would pull three.js in).

export const GALLERY_SPACING_X = 1.75 // between plinth centres, in scene units

export interface GalleryLayout { cols: number; rows: number; height: number }

/** Columns, rows and canvas height for `count` spots at this width */
export function galleryLayout(count: number, width: number): GalleryLayout {
  const cols = Math.max(1, Math.min(width < 560 ? 2 : 4, count))
  const rows = Math.max(1, Math.ceil(count / cols))
  const sceneW = Math.max(cols, 2.2) * GALLERY_SPACING_X
  const sceneH = rows * 1.75 + 2.2
  const height = Math.round(Math.max(300, Math.min(width < 560 ? 980 : 760, (width * sceneH) / sceneW)))
  return { cols, rows, height }
}
