/**
 * The RestoBoard mark: a bold "R" whose bowl has a round counter (a plate seen from above).
 * One colour (currentColor) with the counter cut out, so it sits on any background; legible down to 16px.
 * The same path is in public/favicon.svg.
 */
export const BRAND_PATH = 'M9 3h6.5a8.5 8.5 0 0 1 4.2 15.9L26 29h-7l-5-9.5h-2V26a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3Z M15.5 7.4a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7Z'

export default function BrandMark({ size = 30, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={`brand-mark${className ? ` ${className}` : ''}`} aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d={BRAND_PATH} />
    </svg>
  )
}
