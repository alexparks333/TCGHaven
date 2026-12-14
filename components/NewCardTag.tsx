// The NEW tag on a card tile (lib/newCards.ts — added in the last week): a parchment tag hanging off
// the tile's top-left corner, slightly tilted (the Owner's call 2026-12-13). Place it inside the
// tile's `relative` wrapper but OUTSIDE anything with overflow-hidden, or the corner is clipped.
export function NewCardTag() {
  return (
    <span className="absolute -top-2 -left-2 z-[2] pointer-events-none -rotate-6 rounded-md border border-slate-600 bg-slate-900 px-1.5 py-[3px] text-[0.5625rem] font-black uppercase tracking-wider leading-none text-ink shadow-[0_2px_4px_-1px_rgba(60,35,15,0.35)]">
      New
    </span>
  )
}
