'use client'

import { useLayoutEffect, useRef } from 'react'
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

const ROLL_MS = 1600   // one roll, start to finish (slowed from 900 ms, 2026-12-15)

/** One digit column: a strip of 0–9 three times over, at rest in the middle copy. Every roll first puts
 *  the strip back on the middle copy at the digit it shows (no animation), then turns up to 9 steps up
 *  or down — so it can never run off the end of the strip and show a blank, even when a roll is
 *  interrupted (a second change mid-roll, the app sent to the background so the roll never "ends"). The
 *  strip is moved directly, not through React state, so the reset and the roll happen in one go. */
function DigitColumn({ digit, direction }: { digit: number; direction: 'up' | 'down' }) {
  const strip = useRef<HTMLSpanElement>(null)
  const shown = useRef(digit)
  const at = (row: number) => `translateY(${-row * DIGIT_H}em)`

  useLayoutEffect(() => {
    const el = strip.current
    const from = shown.current
    if (!el || digit === from) return
    shown.current = digit
    el.style.transition = 'none'
    el.style.transform = at(10 + from)
    if (prefersReducedMotion()) { el.style.transform = at(10 + digit); return }
    void el.offsetHeight   // apply the reset before the roll starts
    // Up: count forward (7 → 2 goes 7,8,9,0,1,2); down: count backward
    const steps = direction === 'up' ? (digit - from + 10) % 10 : -((from - digit + 10) % 10)
    el.style.transition = `transform ${ROLL_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)`
    el.style.transform = at(10 + from + steps)
  }, [digit, direction])

  return (
    <span aria-hidden className="relative block overflow-hidden" style={{ height: `${DIGIT_H}em`, width: '0.62em' }}>
      <span
        ref={strip}
        className="absolute left-0 top-0 flex flex-col"
        style={{ transform: at(10 + digit) }}
        // Back to the middle copy, unseen, once a roll ends
        onTransitionEnd={(e) => { e.currentTarget.style.transition = 'none'; e.currentTarget.style.transform = at(10 + shown.current) }}
      >
        {Array.from({ length: 30 }, (_, i) => (
          <span key={i} className="block text-center tabular-nums" style={{ height: `${DIGIT_H}em`, lineHeight: `${DIGIT_H}em` }}>{i % 10}</span>
        ))}
      </span>
    </span>
  )
}

/** The leading sign (+ / − / none) as its own rolling column (2026-12-15, the Owner: signs roll too). A
 *  strip of [none, +, −] three times over, moved the same way as a digit; the column is as wide as its
 *  sign and narrows to nothing when there is none, in step with the roll. */
const SIGNS = ['', '+', '−'] as const
function SignColumn({ sign, direction }: { sign: string; direction: 'up' | 'down' }) {
  const idx = Math.max(0, SIGNS.indexOf(sign as typeof SIGNS[number]))
  const strip = useRef<HTMLSpanElement>(null)
  const box = useRef<HTMLSpanElement>(null)
  const shown = useRef(idx)
  const at = (row: number) => `translateY(${-row * DIGIT_H}em)`
  const width = (i: number) => (i === 0 ? '0em' : '0.6em')

  useLayoutEffect(() => {
    const el = strip.current, b = box.current
    const from = shown.current
    if (!el || !b || idx === from) return
    shown.current = idx
    el.style.transition = 'none'
    el.style.transform = at(3 + from)
    if (prefersReducedMotion()) { el.style.transform = at(3 + idx); b.style.width = width(idx); return }
    void el.offsetHeight
    const steps = direction === 'up' ? (idx - from + 3) % 3 : -((from - idx + 3) % 3)
    const ease = `${ROLL_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)`
    el.style.transition = `transform ${ease}`
    el.style.transform = at(3 + from + steps)
    b.style.transition = `width ${ease}`
    b.style.width = width(idx)
  }, [idx, direction])

  return (
    <span ref={box} aria-hidden className="relative block overflow-hidden" style={{ height: `${DIGIT_H}em`, width: width(idx) }}>
      <span
        ref={strip}
        className="absolute left-0 top-0 flex flex-col"
        style={{ transform: at(3 + idx) }}
        onTransitionEnd={(e) => { if (e.propertyName !== 'transform') return; e.currentTarget.style.transition = 'none'; e.currentTarget.style.transform = at(3 + shown.current) }}
      >
        {Array.from({ length: 9 }, (_, i) => (
          <span key={i} className="block text-center" style={{ height: `${DIGIT_H}em`, lineHeight: `${DIGIT_H}em`, width: '0.6em' }}>{SIGNS[i % 3] || '\u00a0'}</span>
        ))}
      </span>
    </span>
  )
}

export function RollingNumber({ value, direction, updating = false, className }: {
  value: string
  /** which way the number moved — decides the roll; default: compares the digits */
  direction?: 'up' | 'down'
  /** prices are refreshing: the number shows in stale grey, slowly fading in and out, until the fresh one arrives */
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

  // A leading + / − / - rolls in its own column, always there (empty when there's no sign)
  const signMatch = /^[+\-−]/.exec(value)
  const sign = signMatch ? (signMatch[0] === '+' ? '+' : '−') : ''
  // Right-aligned: the i-th character from the end keeps its key, so a digit column survives a change in length
  const chars = Array.from(signMatch ? value.slice(1) : value)
  return (
    // Every character sits in a box of the same height and line height, side by side — a clipped digit
    // column on its own sits higher than the text beside it (its baseline is its bottom edge), which made
    // the digits look stuck halfway through a roll next to the $ , . % (fixed 2026-12-15)
    <span className={cn('inline-flex items-start tabular-nums align-[-0.15em] transition-colors duration-500', updating && '!text-slate-500 stale-breathe', className)} aria-label={value} style={{ lineHeight: `${DIGIT_H}em`, height: `${DIGIT_H}em` }}>
      <SignColumn sign={sign} direction={dir.current} />
      {chars.map((ch, i) => {
        const key = chars.length - i
        return /\d/.test(ch)
          ? <DigitColumn key={key} digit={Number(ch)} direction={dir.current} />
          : <span key={`${key}-${ch}`} aria-hidden className="block" style={{ height: `${DIGIT_H}em`, lineHeight: `${DIGIT_H}em` }}>{ch}</span>
      })}
    </span>
  )
}
