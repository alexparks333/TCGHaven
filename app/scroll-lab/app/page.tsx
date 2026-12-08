'use client'

import { useEffect, useState } from 'react'

// Hidden test (2026-12-07): the same rows as /scroll-lab, but inside the real app — its header, tab bar,
// providers and background work all running. If these miss swipes and /scroll-lab doesn't, the cause
// is in the app shell, not the page. Delete with /scroll-lab.
export default function ScrollLabInApp() {
  const [touches, setTouches] = useState(0)
  const [taps, setTaps] = useState(0)
  const [last, setLast] = useState<number | null>(null)
  useEffect(() => {
    const t = () => setTouches((n) => n + 1)
    window.addEventListener('touchstart', t, { passive: true, capture: true })
    return () => window.removeEventListener('touchstart', t, true)
  }, [])
  return (
    <div>
      <div className="sticky top-0 z-10 bg-[#2b2014] text-[#fbf6ea] rounded-lg px-3 py-2 text-xs font-mono flex justify-between mb-3">
        <span>F In the app</span><span>touches {touches}</span><span>taps {taps}</span>
      </div>
      {Array.from({ length: 400 }, (_, i) => (
        <button key={i} type="button" onClick={() => { setTaps((n) => n + 1); setLast(i) }}
          className={'w-full flex items-center gap-3 px-4 py-3 border-b border-[#c4ae83] text-left bg-[#f3e9d3]' + (last === i ? ' !bg-[#e6c98a]' : '')}>
          <span className="text-sm text-[#2b2014]">Row {i + 1} — tap me</span>
        </button>
      ))}
    </div>
  )
}
