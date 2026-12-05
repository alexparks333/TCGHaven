'use client'

import Link from 'next/link'
import { cn } from '@/lib/utils'

// "Visit Haven" in the logo's look: a walnut door-plate with an engraved hairline frame, the logo's
// stone arch + wooden door (with its violet keystone gem) as the icon, and ivy creeping over two
// corners. Flat parchment style — solid colours and line-work, no gradients or glow. On hover the
// door swings open onto the garden and the ivy stirs.

const LEAF = 'M0 0 C2.2 -2.6 5.6 -2.8 7.4 0 C5.6 2.8 2.2 2.6 0 0 Z'

// Ivy wrapping one corner: up the left edge, over the corner and along the top (rotate 180° for the
// opposite corner). Leaves alternate out over the parchment and in over the wood.
function Ivy({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 24" width="40" height="24" fill="none" aria-hidden
      className={cn('absolute pointer-events-none transition-transform duration-500 ease-out', className)}>
      <path d="M4 23 C2.5 15 3 8.5 8 5.5 C13 2.5 22 4.5 38 3" stroke="#55703a" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M8 5.5 C7 3 8 1.5 10 1" stroke="#55703a" strokeWidth="0.9" strokeLinecap="round" />
      <g fill="#6f8f45" stroke="#45602d" strokeWidth="0.5">
        <path d={LEAF} transform="translate(3.4 18) rotate(200)" />
        <path d={LEAF} transform="translate(3.2 12) rotate(-20)" />
        <path d={LEAF} transform="translate(10 1) rotate(-150)" />
        <path d={LEAF} transform="translate(16 4) rotate(-80)" />
        <path d={LEAF} transform="translate(24 4) rotate(60)" />
        <path d={LEAF} transform="translate(31 3.4) rotate(-70)" />
      </g>
      <g fill="#8aa85a">
        <circle cx="13" cy="5" r="0.9" />
        <circle cx="38" cy="3" r="0.9" />
      </g>
    </svg>
  )
}

function ArchDoor() {
  return (
    <svg viewBox="0 0 20 22" width="17" height="19" fill="none" aria-hidden className="shrink-0">
      {/* the garden beyond the door */}
      <path d="M6 21 V10.5 A4 4 0 0 1 14 10.5 V21 Z" fill="#7f9b4e" />
      {/* the wooden door — swings open on hover */}
      <g className="origin-[6px_15px] transition-transform duration-300 ease-out group-hover:[transform:scaleX(0.35)]">
        <path d="M6 21 V10.5 A4 4 0 0 1 14 10.5 V21 Z" fill="#a8743f" stroke="#f3e9d3" strokeWidth="0.6" />
        <path d="M8.7 21 V7.4 M11.3 21 V7.4" stroke="#7a4f27" strokeWidth="0.6" />
        <circle cx="12.6" cy="15.5" r="0.6" fill="#f3e9d3" />
      </g>
      {/* the stone arch, its stones and the keystone gem */}
      <path d="M3 21 V10 A7 7 0 0 1 17 10 V21" stroke="#f3e9d3" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M3 14.5 H4.6 M15.4 14.5 H17 M4.4 6.3 L5.6 7.4 M15.6 6.3 L14.4 7.4" stroke="#f3e9d3" strokeWidth="0.8" strokeLinecap="round" />
      <path d="M10 1.2 L11.7 3.4 L10 5.6 L8.3 3.4 Z" fill="#a46ad0" stroke="#f3e9d3" strokeWidth="0.6" />
      <path d="M1.5 21 H18.5" stroke="#f3e9d3" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  )
}

export function VisitHavenButton({ href, onClick, className }: { href: string; onClick?: () => void; className?: string }) {
  return (
    <Link
      href={href}
      onClick={onClick}
      className={cn(
        'group relative shrink-0 inline-flex items-center gap-2 pl-2.5 pr-3.5 py-1.5 rounded-[10px]',
        'bg-[#6e4a2c] hover:bg-[#5c3c22] text-[#f6ecd6] border border-[#4a301b] transition-colors',
        className,
      )}
    >
      {/* engraved inner frame */}
      <span aria-hidden className="absolute inset-[3px] rounded-[7px] border border-[#e8d3a8]/35 pointer-events-none" />
      <Ivy className="-top-[5px] -left-[5px] origin-[4px_23px] group-hover:-rotate-3" />
      <Ivy className="-bottom-[5px] -right-[5px] rotate-180 group-hover:rotate-[177deg]" />
      <ArchDoor />
      <span className="relative pinbook-serif text-[0.6875rem] font-bold uppercase tracking-[0.12em] leading-none pt-px">
        Visit Haven
      </span>
    </Link>
  )
}
