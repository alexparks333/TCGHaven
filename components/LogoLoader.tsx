// The one loading state used everywhere in the app — the TCGHaven logo + wordmark with a short
// label underneath. Deliberately the same everywhere (full-page data load, Cardex sets, a set's
// cards, Pack Analysis prices, ...) so a user never sees a blank/$0/"0 cards" screen and
// wonders whether their collection was lost. The logo is animated (cards flying out of the
// doorway); rebuild it with `node scripts/logo-animation.mjs "<AE render folder>"`.
//
// `progress` is optional and must be REAL — a count of things that have actually finished
// (Firestore reads, images), never a timer. Loads with nothing honest to count (a single fast
// request) just omit it rather than faking a bar.
export interface LoaderProgress {
  done: number
  total: number
  unit?: string // e.g. "images" → "120 of 347 images"
}

export function LogoLoader({
  label = 'Loading your collection…',
  fullScreen = false,
  progress,
}: {
  label?: string
  fullScreen?: boolean
  progress?: LoaderProgress
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={
        fullScreen
          // Pinned to the visible screen, not laid out in the page: inside the app shell it would sit
          // below the phone header, and min-h-screen (100vh) is taller than an iPhone's visible
          // area — the logo ended up near the bottom. pointer-events-none keeps the header/nav usable.
          ? 'fixed inset-0 flex flex-col items-center justify-center gap-4 px-4 pointer-events-none'
          : 'flex flex-col items-center justify-center py-24 gap-4'
      }
    >
      <div className="flex items-center gap-2">
        {/* The animated doorway (public/logo-anim.webp, built by scripts/logo-animation.mjs from the
            After Effects render); the still logo for anyone who has asked for reduced motion */}
        <picture>
          <source media="(prefers-reduced-motion: reduce)" srcSet="/logo.webp" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-anim.webp" alt="" className="w-24 h-24 object-contain" />
        </picture>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-text.webp" alt="TCGHaven" className="w-48 h-auto object-contain" />
      </div>
      <p className="text-slate-500 text-sm">{label}</p>
      {progress && <LoadingBar progress={progress} className="w-64" />}
    </div>
  )
}

// The bar on its own — also used inline (e.g. above the Cardex grid while card art loads).
// The width transition only smooths the jump between two real values; it never moves on its own.
export function LoadingBar({ progress, className = '' }: { progress: LoaderProgress; className?: string }) {
  const pct = progress.total > 0 ? Math.min(100, (progress.done / progress.total) * 100) : 0
  return (
    <div className={className}>
      <div
        className="h-1.5 rounded-full bg-slate-800 overflow-hidden"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.done}
      >
        <div className="h-full rounded-full bg-violet-700 transition-[width] duration-300 ease-out" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-1.5 text-center text-[0.6875rem] text-slate-500 tabular-nums">
        {progress.done} of {progress.total}{progress.unit ? ` ${progress.unit}` : ''}
      </div>
    </div>
  )
}
