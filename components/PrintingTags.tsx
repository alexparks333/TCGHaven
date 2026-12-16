import type { Card } from '@/lib/types'

// Small tags for what makes a copy a specific printing — a Pokémon edition other than Unlimited,
// a Reverse Holo, a Japanese card. Shown next to a card's name wherever inventory rows appear, so
// two rows of the same card (a 1st Edition and an Unlimited copy are separate rows) can be told
// apart at a glance. Same tag style as the Riftbound "Nexus" tag beside it.
// A copy's language when it isn't English — small (LanguageNote), not a tag beside
// the name: the tags are for the printing (Reverse Holo, 1st Ed…), the Owner's call 2026-11-24. A small line
// under the card's text (below its group), never under the picture — that shrank the thumbnail.
const LANGUAGE_NAMES: Record<string, string> = { ja: 'Japanese' }

export function LanguageNote({ language, className = '' }: { language?: string; className?: string }) {
  const name = language && language !== 'en' ? LANGUAGE_NAMES[language] ?? language.toUpperCase() : ''
  if (!name) return null
  return <div className={`mt-0.5 text-[0.625rem] font-semibold text-slate-500 ${className}`}>{name}</div>
}

/** Inventory's "Type" column (2026-12-10, the Owner's call): Regular, Foil or Reverse Holo — plus
 *  Flesh and Blood's Rainbow / Cold Foil. Pokémon's holofoil is "Foil" here too. */
export function printingType(card: Pick<Card, 'finish' | 'isFoil'>): string {
  if (card.finish === 'reverse') return 'Reverse Holo'
  if (card.finish === 'rainbow') return 'Rainbow Foil'
  if (card.finish === 'cold') return 'Cold Foil'
  if (card.finish === 'etched') return 'Foil Etched'   // Magic
  if (card.finish === 'holofoil' || card.finish === 'foil' || (!card.finish && card.isFoil)) return 'Foil'
  return 'Regular'
}

/** The Type column's text colour: Regular stays the column grey; each foil gets the colour of its
 *  old tag (Reverse Holo violet, Cold Foil sky) and plain Foil gold, so they stand out. */
export function printingTypeTone(type: string): string {
  if (type === 'Reverse Holo' || type === 'Rainbow Foil') return 'text-violet-600 font-semibold'
  if (type === 'Cold Foil' || type === 'Foil Etched') return 'text-sky-700 font-semibold'
  if (type === 'Foil') return 'text-amber-700 font-semibold'
  return 'text-slate-300'
}

/** `finishClassName`: extra classes for the finish tags only (Reverse Holo, Rainbow / Cold Foil) —
 *  Inventory hides them on desktop, where its Type column says it instead. */
export function PrintingTags({ card, className = '', finishClassName = '' }: { card: Pick<Card, 'edition' | 'finish' | 'language'>; className?: string; finishClassName?: string }) {
  const tags: { label: string; tone: string; finish?: boolean }[] = []
  if (card.edition === '1st') tags.push({ label: '1st Ed', tone: 'bg-amber-500/20 text-amber-700 border-amber-500/40' })
  if (card.edition === 'limited') tags.push({ label: 'Limited Ed', tone: 'bg-amber-500/20 text-amber-700 border-amber-500/40' })
  if (card.edition === 'shadowless') tags.push({ label: 'Shadowless', tone: 'bg-amber-500/20 text-amber-700 border-amber-500/40' })
  if (card.finish === 'reverse') tags.push({ label: 'Reverse Holo', tone: 'bg-violet-500/15 text-violet-600 border-violet-500/30', finish: true })
  // Flesh and Blood's foils (its editions use the 1st Ed tag above)
  if (card.finish === 'rainbow') tags.push({ label: 'Rainbow Foil', tone: 'bg-violet-500/15 text-violet-600 border-violet-500/30', finish: true })
  if (card.finish === 'cold') tags.push({ label: 'Cold Foil', tone: 'bg-sky-500/15 text-sky-700 border-sky-500/30', finish: true })
  // Magic's Foil Etched (2026-12-16)
  if (card.finish === 'etched') tags.push({ label: 'Foil Etched', tone: 'bg-sky-500/15 text-sky-700 border-sky-500/30', finish: true })
  if (!tags.length) return null
  return (
    <>
      {tags.map((t) => (
        <span key={t.label} className={`text-[0.625rem] font-bold uppercase px-1.5 py-0.5 rounded border ${t.tone} ${className} ${t.finish ? finishClassName : ''}`}>
          {t.label}
        </span>
      ))}
    </>
  )
}
