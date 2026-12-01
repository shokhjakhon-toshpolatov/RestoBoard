import { useId } from 'react'

/** The RestoBoard mark: the eight-point star from the first landing page (two rounded squares, one turned 45°)
 *  with a round hole in the middle. The hole is cut out with a mask, so the background shows through on any
 *  surface. Drawn in currentColor; the same drawing is in public/favicon.svg. Placeholder until a final logo. */
export default function BrandMark({ size = 30, className }: { size?: number; className?: string }) {
  const id = 'rb-' + useId().replace(/[^a-zA-Z0-9]/g, '')
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={`brand-mark${className ? ` ${className}` : ''}`} aria-hidden="true">
      <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
        <rect width="32" height="32" fill="#fff" />
        <circle cx="16" cy="16" r="4.2" fill="#000" />
      </mask>
      <g mask={`url(#${id})`} fill="currentColor">
        <rect x="6" y="6" width="20" height="20" rx="2.5" />
        <rect x="6" y="6" width="20" height="20" rx="2.5" transform="rotate(45 16 16)" />
      </g>
    </svg>
  )
}
