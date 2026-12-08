'use client'

import { useEffect, useRef, useState } from 'react'

// Hidden test page (2026-12-07): which kind of scroll area loses touches during a fast fling on iPhone?
// Each mode is a full-screen scroll area; the bar counts touches the page received and taps that
// landed on a row. Not linked anywhere; delete once the scrolling bug is understood.

type Mode = 'plain' | 'images' | 'blur' | 'page' | 'layout'
const ROWS = 400
const MODES: { id: Mode; label: string }[] = [
  { id: 'plain', label: 'A Text' },
  { id: 'images', label: 'B Pictures' },
  { id: 'blur', label: 'C Like app' },
  { id: 'page', label: 'D Whole page' },
  { id: 'layout', label: 'E App layout' },
]

export default function ScrollLab() {
  const [mode, setMode] = useState<Mode>('plain')
  const [touches, setTouches] = useState(0)
  const [taps, setTaps] = useState(0)
  const [last, setLast] = useState<number | null>(null)
  const scrolling = useRef(false)
  const [duringGlide, setDuringGlide] = useState(0)

  useEffect(() => {
    const t = () => { setTouches((n) => n + 1); if (scrolling.current) setDuringGlide((n) => n + 1) }
    window.addEventListener('touchstart', t, { passive: true, capture: true })
    return () => window.removeEventListener('touchstart', t, true)
  }, [])

  // "Is it gliding?": any scroll event in the last 80 ms
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const s = () => { scrolling.current = true; clearTimeout(timer); timer = setTimeout(() => { scrolling.current = false }, 80) }
    window.addEventListener('scroll', s, { passive: true, capture: true })
    return () => window.removeEventListener('scroll', s, true)
  }, [])

  // D: the whole document scrolls (html/body are overflow: hidden in the app's CSS)
  useEffect(() => {
    const el = document.documentElement, body = document.body
    if (mode !== 'page') return
    const old = [el.style.overflow, body.style.overflow, el.style.height, body.style.height]
    el.style.overflow = 'auto'; body.style.overflow = 'visible'; el.style.height = 'auto'; body.style.height = 'auto'
    return () => { [el.style.overflow, body.style.overflow, el.style.height, body.style.height] = old }
  }, [mode])

  const rows = Array.from({ length: ROWS }, (_, i) => (
    <button key={i} type="button" onClick={() => { setTaps((n) => n + 1); setLast(i) }}
      className={'w-full flex items-center gap-3 px-4 py-3 border-b border-[#c4ae83] text-left ' + (mode === 'blur' ? '' : 'bg-[#f3e9d3]') + (last === i ? ' !bg-[#e6c98a]' : '')}>
      {mode !== 'plain' && (
        // eslint-disable-next-line @next/next/no-img-element
        <img loading="lazy" decoding="async" src={`/logo.webp?row=${i}`} alt="" className="w-10 h-14 object-cover rounded bg-[#d6c49f]" />
      )}
      <span className="text-sm text-[#2b2014]">Row {i + 1} — tap me</span>
    </button>
  ))

  const bar = (
    <div className="fixed top-0 inset-x-0 z-50 bg-[#2b2014] text-[#fbf6ea] px-3 pb-2 text-xs" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 6px)' }}>
      <div className="flex gap-1.5 mb-1.5">
        {MODES.map((m) => (
          <button key={m.id} type="button" onClick={() => { setMode(m.id); setTouches(0); setTaps(0); setDuringGlide(0); setLast(null) }}
            className={'flex-1 rounded-md py-1.5 font-bold ' + (mode === m.id ? 'bg-[#fbf6ea] text-[#2b2014]' : 'bg-white/15')}>{m.label}</button>
        ))}
      </div>
      <div className="flex justify-between font-mono">
        <span>touches {touches}</span><span>during glide {duringGlide}</span><span>taps {taps}</span>
      </div>
    </div>
  )

  const top = 'calc(env(safe-area-inset-top) + 72px)'
  if (mode === 'page') return <div style={{ paddingTop: top }}>{bar}{rows}</div>
  // E: the app's own frame (ClientWrapper): a full-height flex row, a column, and <main> as the scroller
  if (mode === 'layout') return (
    <>
      {bar}
      <div className="flex h-dvh overflow-hidden" style={{ paddingTop: top }}>
        <div className="flex-1 flex flex-col overflow-hidden">
          <main className="flex-1 overflow-y-auto overflow-x-hidden overscroll-x-none">
            <div className="max-w-7xl mx-auto w-full px-4 pt-5 pb-[calc(env(safe-area-inset-bottom)+88px)]">{rows}</div>
          </main>
        </div>
      </div>
    </>
  )
  return (
    <>
      {bar}
      <div className="fixed inset-x-0 bottom-0 overflow-y-auto overflow-x-hidden" style={{ top }}>
        {mode === 'blur'
          ? <div className="m-3 card-glass backdrop-blur-sm overflow-hidden">{rows}</div>
          : rows}
      </div>
    </>
  )
}
