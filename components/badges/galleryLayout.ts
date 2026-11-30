// The Pin Display gallery's layout (PinGallery.tsx) — its own tiny file so BadgeShowcase can size the
// gallery's space before three.js has loaded (importing PinGallery itself would pull three.js in).

export const GALLERY_SPACING_X = 1.6 // between plinth centres, in scene units

export interface GalleryLayout { cols: number; rows: number; height: number }

/** Columns, rows and canvas height for `count` spots at this width */
export function galleryLayout(count: number, width: number): GalleryLayout {
  // 6 spots: two rows of three (phones: three rows of two)
  const cols = Math.max(1, Math.min(width < 560 ? 2 : 3, count))
  const rows = Math.max(1, Math.ceil(count / cols))
  const sceneW = Math.max(cols, 2.2) * GALLERY_SPACING_X
  const sceneH = rows * 1.5 + 0.6
  const height = Math.round(Math.max(340, Math.min(width < 560 ? 900 : 720, (width * sceneH) / sceneW)))
  return { cols, rows, height }
}
