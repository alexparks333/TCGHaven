'use client'

import { useEffect, useRef } from 'react'
import type { PointerEvent } from 'react'

// The light-catching hover tilt (pin book pins, banner pins): the element tilts toward the mouse while
// a glint follows it. Written straight onto the elements once per frame — it used to be React state,
// which re-rendered the pin (and everything in it) on every mouse move (2026-11-30 perf pass).
// The glint element reads --gx / --gy for its gradient's centre and is shown with opacity.
export function usePointerTilt(deg: number, lift = 3) {
  const tiltRef = useRef<HTMLSpanElement>(null)
  const glintRef = useRef<HTMLSpanElement>(null)
  const pos = useRef<{ x: number; y: number } | null>(null)
  const raf = useRef(0)

  const apply = () => {
    raf.current = 0
    const p = pos.current
    const el = tiltRef.current
    if (el) el.style.transform = p ? `perspective(700px) rotateY(${(p.x - 0.5) * deg}deg) rotateX(${(0.5 - p.y) * deg}deg) translateY(-${lift}px)` : ''
    const g = glintRef.current
    if (g) {
      g.style.opacity = p ? '1' : '0'
      if (p) { g.style.setProperty('--gx', `${p.x * 100}%`); g.style.setProperty('--gy', `${p.y * 100}%`) }
    }
  }
  const schedule = () => { if (!raf.current) raf.current = requestAnimationFrame(apply) }
  useEffect(() => () => cancelAnimationFrame(raf.current), [])

  return {
    tiltRef,
    glintRef,
    move(e: PointerEvent<HTMLElement>) {
      if (e.pointerType !== 'mouse') return
      const r = e.currentTarget.getBoundingClientRect()
      pos.current = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
      schedule()
    },
    leave() { pos.current = null; schedule() },
  }
}
