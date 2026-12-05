'use client'

import Link from 'next/link'
import { cn } from '@/lib/utils'

// "Visit Haven" in the logo's look: a parchment door-plate (walnut on hover) with an engraved hairline frame, the logo's
// stone arch + wooden door (with its violet keystone gem) as the icon, and ivy creeping over two
// corners. Flat parchment style — solid colours and line-work, no gradients or glow. On hover the
// door swings open onto the garden and the ivy stirs.

const LEAF = 'M0 0 C2.2 -2.6 5.6 -2.8 7.4 0 C5.6 2.8 2.2 2.6 0 0 Z'

// Ivy wrapping one corner: up the left edge, over the corner and along the top (rotate 180° for the
// opposite corner). Leaves alternate out over the parchment and in over the wood.
function Ivy({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 24" width="40" height="24" fill="none" overflow="visible" aria-hidden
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

// The logo in miniature: a stone arch of rune-cut blocks with the violet gem as its keystone, ivy
// on the stones, and a carved wooden door standing half open onto a sunlit garden path.
function ArchDoor() {
  return (
    <svg viewBox="0 0 24 24" width="23" height="23" fill="none" overflow="visible" aria-hidden className="shrink-0 -my-1">
      {/* the garden and its path, through the doorway */}
      <path d="M6.5 22 V12 A5.5 5.5 0 0 1 17.5 12 V22 Z" fill="#86a552" />
      <path d="M11.2 22 C12 20 13.6 19 13.4 17 C13.3 15.6 14.4 14.6 14.6 13.4" stroke="#e6dba2" strokeWidth="1.1" strokeLinecap="round" />
      <path d="M15.4 9.6 C16.2 10.4 16.6 11.6 16.4 13 M7.6 15 C8.4 14 8.6 12.6 8.2 11.4" stroke="#5f7d3a" strokeWidth="0.7" strokeLinecap="round" />
      {/* the carved door — stands half open, swings wide on hover */}
      <g className="origin-[6.5px_15px] transition-transform duration-300 ease-out group-hover:[transform:scaleX(0.45)]">
        <path d="M6.5 22 V12 A5.5 5.5 0 0 1 13.6 6.74 V22 Z" fill="#9a6334" stroke="#3a2412" strokeWidth="0.6" strokeLinejoin="round" />
        <path d="M13.6 6.74 H14.5 V22 H13.6" fill="#5e3a1c" />
        <path d="M10.3 21.4 V13.5 M10.3 17 C8.8 16.2 8.2 14.8 8.6 13.3 M10.3 15.6 C11.8 14.8 12.4 13.4 12 12 M10.3 13.8 C10.1 12 9.6 10.4 10.4 8.8 M8.6 13.3 C8.1 12.8 8 12 8.4 11.4" stroke="#5e3a1c" strokeWidth="0.65" strokeLinecap="round" />
        <path d="M6.5 13.6 H8.3 M6.5 19.4 H8.3" stroke="#2a1a0c" strokeWidth="0.9" strokeLinecap="round" />
      </g>
      {/* the stone arch, block by block */}
      <path d="M2 22 V12 A10 10 0 0 1 22 12 V22 H17.5 V12 A5.5 5.5 0 0 0 6.5 12 V22 Z" fill="#c8bea6" stroke="#3a2412" strokeWidth="0.7" strokeLinejoin="round" />
      <path d="M7.24 9.25 L3.34 7 M10.58 6.69 L9.41 2.34 M13.42 6.69 L14.59 2.34 M16.76 9.25 L20.66 7 M2 16.6 H6.5 M17.5 16.6 H22 M2 12.2 H6.5 M17.5 12.2 H22" stroke="#3a2412" strokeWidth="0.55" />
      {/* runes cut in the stones */}
      <path d="M5.4 8.6 L5.4 10.6 M5.4 9.2 L6.2 8.7 M18.4 8.4 L18.9 10.3 L18.1 9.8 M3.6 19 L4.7 18.4 L4.7 20 Z M19.6 19.6 L20.6 18.6 L20.6 20.2" stroke="#7d7360" strokeWidth="0.5" strokeLinecap="round" strokeLinejoin="round" />
      {/* the keystone gem */}
      <path d="M12 1.6 L13.6 4.2 L12 6.7 L10.4 4.2 Z" fill="#c76bd6" stroke="#3a2412" strokeWidth="0.55" strokeLinejoin="round" />
      <path d="M12 1.6 L12 6.7 M10.4 4.2 H13.6" stroke="#f0c9f5" strokeWidth="0.35" />
      {/* ivy over the stones */}
      <g fill="#6f8f45" stroke="#3f5a28" strokeWidth="0.35">
        <path d={LEAF} transform="translate(1.6 10.5) scale(0.42) rotate(-60)" />
        <path d={LEAF} transform="translate(2.6 8) scale(0.38) rotate(-20)" />
        <path d={LEAF} transform="translate(4.4 5.2) scale(0.42) rotate(-100)" />
        <path d={LEAF} transform="translate(1.4 14.5) scale(0.38) rotate(200)" />
        <path d={LEAF} transform="translate(20.2 5.6) scale(0.4) rotate(-40)" />
        <path d={LEAF} transform="translate(22.3 9.5) scale(0.4) rotate(30)" />
      </g>
      {/* the ground */}
      <path d="M0.8 22.4 H23.2" stroke="#55703a" strokeWidth="1.1" strokeLinecap="round" />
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
        // a shade darker than the page's parchment; dark walnut on hover
        'bg-[#e2d1aa] hover:bg-[#6e4a2c] text-[#5a3a20] hover:text-[#f6ecd6] border border-[#a8875c] hover:border-[#4a301b] transition-colors',
        className,
      )}
    >
      {/* engraved inner frame */}
      <span aria-hidden className="absolute inset-[3px] rounded-[7px] border border-[#a8875c]/45 group-hover:border-[#e8d3a8]/35 transition-colors pointer-events-none" />
      <Ivy className="-top-[5px] -left-[5px] origin-[4px_23px] group-hover:-rotate-3" />
      <Ivy className="-bottom-[5px] -right-[5px] rotate-180 group-hover:rotate-[177deg]" />
      <ArchDoor />
      <span className="relative pinbook-serif text-[0.6875rem] font-bold uppercase tracking-[0.12em] leading-none pt-px">
        Visit Haven
      </span>
    </Link>
  )
}
