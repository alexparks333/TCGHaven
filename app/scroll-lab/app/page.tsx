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
  const [off, setOff] = useState<string[]>([])
  useEffect(() => { try { setOff((localStorage.getItem('scroll-lab-off') ?? '').split(',').filter(Boolean)) } catch { /* no storage */ } }, [])
  const flip = (k: string) => {
    const next = off.includes(k) ? off.filter((x) => x !== k) : [...off, k]
    try { localStorage.setItem('scroll-lab-off', next.join(',')) } catch { /* no storage */ }
    location.reload()
  }
  const GROUPS: [string, string][] = [['nav', 'Tab bar'], ['header', 'Header'], ['workers', 'Helpers'], ['popups', 'Pop-ups']]
  return (
    <div>
      <div className="sticky top-0 z-10 bg-[#2b2014] text-[#fbf6ea] rounded-lg px-3 py-2 text-xs mb-3">
        <div className="font-mono flex justify-between"><span>F In the app</span><span>touches {touches}</span><span>taps {taps}</span></div>
        <div className="mt-2 grid grid-cols-4 gap-1.5">
          {GROUPS.map(([k, label]) => (
            <button key={k} type="button" onClick={() => flip(k)}
              className={'rounded-md py-1.5 font-bold ' + (off.includes(k) ? 'bg-red-700 text-white line-through' : 'bg-white/15')}>{label}</button>
          ))}
        </div>
        <div className="mt-1 text-[0.625rem] opacity-70">Tap a group to switch it OFF (crossed out) — the page reloads.</div>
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
