'use client'

import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

// A number that rolls to its new value like an odometer (2026-12-15, the Owner: the Portfolio's totals
// showed yesterday's numbers, then jumped — now they read as "updating" and roll up or down to today's).
// `value` is the already-formatted text ("$12,345.67", "+4.2%"); every digit is a column that turns to
// its new digit — upward when `direction` is up (the number grew), downward when it fell — while the
// other characters ($ , . % −) stay put. Columns line up from the right, so "$999" → "$1,000" adds a
// column on the left. Reduced motion: no rolling, just the new number.

const DIGIT_H = 1.15 // em — one digit's row height (a little taller than the text, so nothing clips)

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/** One digit column: a strip of 0–9 three times over; it sits in the middle copy at rest, so a roll of
 *  up to 9 steps either way always has digits to show, then snaps back to the middle copy unseen. */
function DigitColumn({ digit, direction }: { digit: number; direction: 'up' | 'down' }) {
  const [pos, setPos] = useState(10 + digit)          // index into the 30-digit strip
  const [animate, setAnimate] = useState(false)
  const last = useRef(digit)

  useEffect(() => {
    if (digit === last.current) return
    const from = last.current
    last.current = digit
    if (prefersReducedMotion()) { setAnimate(false); setPos(10 + digit); return }
    // Up: count forward (7 → 2 goes 7,8,9,0,1,2); down: count backward
    const steps = direction === 'up' ? (digit - from + 10) % 10 : -((from - digit + 10) % 10)
    setAnimate(true)
    setPos((p) => p + steps)
  }, [digit, direction])

  return (
    <span aria-hidden className="relative block overflow-hidden" style={{ height: `${DIGIT_H}em`, width: '0.62em' }}>
      <span
        className="absolute left-0 top-0 flex flex-col"
        style={{
          transform: `translateY(${-pos * DIGIT_H}em)`,
          transition: animate ? 'transform 900ms cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none',
        }}
        onTransitionEnd={() => { setAnimate(false); setPos(10 + last.current) }}
      >
        {Array.from({ length: 30 }, (_, i) => (
          <span key={i} className="block text-center tabular-nums" style={{ height: `${DIGIT_H}em`, lineHeight: `${DIGIT_H}em` }}>{i % 10}</span>
        ))}
      </span>
    </span>
  )
}

export function RollingNumber({ value, direction, updating = false, className }: {
  value: string
  /** which way the number moved — decides the roll; default: compares the digits */
  direction?: 'up' | 'down'
  /** prices are refreshing: the number reads as provisional (dimmed, gently pulsing) */
  updating?: boolean
  className?: string
}) {
  // The roll's direction is worked out as the new value renders, so every digit column already has it
  // when it starts turning (a later state update would reach the columns one change too late)
  const prev = useRef(value)
  const dir = useRef<'up' | 'down'>('up')
  if (value !== prev.current) {
    const num = (s: string) => Number(s.replace(/[^\d.-]/g, '')) || 0
    dir.current = direction ?? (num(value) >= num(prev.current) ? 'up' : 'down')
    prev.current = value
  }

  // Right-aligned: the i-th character from the end keeps its key, so a digit column survives a change in length
  const chars = Array.from(value)
  return (
    // Every character sits in a box of the same height and line height, side by side — a clipped digit
    // column on its own sits higher than the text beside it (its baseline is its bottom edge), which made
    // the digits look stuck halfway through a roll next to the $ , . % (fixed 2026-12-15)
    <span className={cn('inline-flex items-start tabular-nums align-[-0.15em] transition-opacity', updating && 'animate-pulse opacity-60', className)} aria-label={value} style={{ lineHeight: `${DIGIT_H}em`, height: `${DIGIT_H}em` }}>
      {chars.map((ch, i) => {
        const key = chars.length - i
        return /\d/.test(ch)
          ? <DigitColumn key={key} digit={Number(ch)} direction={dir.current} />
          : <span key={`${key}-${ch}`} aria-hidden className="block" style={{ height: `${DIGIT_H}em`, lineHeight: `${DIGIT_H}em` }}>{ch}</span>
      })}
    </span>
  )
}
