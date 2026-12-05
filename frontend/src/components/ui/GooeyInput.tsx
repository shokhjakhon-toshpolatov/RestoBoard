/* Gooey search input.
   Port of Aceternity UI "Gooey Input" (https://ui.aceternity.com/components/gooey-input) with the same
   SVG goo filter, spring transition and variants. Tailwind classes became plain CSS in gooey-input.css
   (themed with --gooey-* custom properties). Additions:
   - `overlay`: closed, it is a round icon button that sits in a toolbar (header) like any other button;
     opened, it grows leftwards over the toolbar up to `overlayLeft` px from the toolbar's left edge.
     The toolbar must be position: relative. While it is open the root has the class `open`, so the toolbar
     can fade what sits underneath with :has(.gooey.open).
   - expandedWidth="fill" grows the open field to the container width.
   - The goo filter is only applied while the open/close animation runs. At rest the field is drawn without it,
     so its corners and focus ring stay crisp (the blur + alpha threshold erodes thin edges).
   - A drop shadow (--gooey-shadow) drawn outside the goo filter, and Escape to close. */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { ChangeEvent, KeyboardEvent } from 'react'
import { motion } from 'motion/react'
import './gooey-input.css'

export function GooeyFilter({ filterId, blur }: { filterId: string; blur: number }) {
  return (
    <svg className="gooey-svg" aria-hidden>
      <defs>
        <filter id={filterId} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur in="SourceGraphic" stdDeviation={blur} result="blur" />
          <feColorMatrix in="blur" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -10" result="goo" />
          <feComposite in="SourceGraphic" in2="goo" operator="atop" />
        </filter>
      </defs>
    </svg>
  )
}

function SearchIcon({ layoutId }: { layoutId: string }) {
  return (
    <motion.svg layoutId={layoutId} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} className="gooey-icon" aria-hidden>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </motion.svg>
  )
}

export const gooeyTransition = { duration: 0.4, type: 'spring' as const, bounce: 0.25 }
const transition = gooeyTransition

const iconBubbleVariants = {
  collapsed: { scale: 0, opacity: 0 },
  expanded: { scale: 1, opacity: 1 },
}

export interface GooeyInputProps {
  placeholder?: string
  className?: string
  /** Collapsed control width in px (ignored with `overlay`: it is a circle) */
  collapsedWidth?: number
  /** Expanded control width in px, or 'fill' to take the container width minus the offset */
  expandedWidth?: number | 'fill'
  /** Horizontal offset when expanded (px), aligns detached bubble */
  expandedOffset?: number
  /** Gaussian blur amount for the gooey SVG filter */
  gooeyBlur?: number
  /** Round icon button that opens over its toolbar (see the header comment) */
  overlay?: boolean
  /** With `overlay`: where the open field starts, in px from the toolbar's left edge */
  overlayLeft?: number
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  onOpenChange?: (open: boolean) => void
  disabled?: boolean
  'aria-label'?: string
}

export function GooeyInput({
  placeholder = 'Type to search...',
  className = '',
  collapsedWidth = 115,
  expandedWidth = 200,
  expandedOffset = 50,
  gooeyBlur = 5,
  overlay = false,
  overlayLeft = 16,
  value: valueProp,
  defaultValue = '',
  onValueChange,
  onOpenChange,
  disabled = false,
  'aria-label': ariaLabel,
}: GooeyInputProps) {
  const safeId = useId().replace(/:/g, '')
  const filterId = `gooey-filter-${safeId}`
  const iconLayoutId = `gooey-input-icon-${safeId}`
  const inputLayoutId = `gooey-input-field-${safeId}`

  const rootRef = useRef<HTMLDivElement>(null)
  const slotRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const prevExpandedRef = useRef(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue)

  const isControlled = valueProp !== undefined
  const searchText = isControlled ? valueProp : uncontrolledValue

  // overlay: place the root over the toolbar, from overlayLeft to the right edge of the button slot
  const [box, setBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null)
  // fill: track the container width
  const [rootW, setRootW] = useState(0)
  useLayoutEffect(() => {
    const root = rootRef.current, slot = slotRef.current
    if (!root) return
    const read = () => {
      if (overlay && slot) {
        const right = slot.offsetLeft + slot.offsetWidth
        const b = { top: slot.offsetTop, left: overlayLeft, width: Math.max(right - overlayLeft, slot.offsetWidth), height: slot.offsetHeight }
        setBox(b); setRootW(b.width)
      } else setRootW(root.clientWidth)
    }
    const ro = new ResizeObserver(read)
    ro.observe(overlay && slot?.offsetParent ? slot.offsetParent : root)
    read()
    return () => ro.disconnect()
  }, [overlay, overlayLeft])

  const fill = overlay || expandedWidth === 'fill'
  const closedW = overlay ? box?.height ?? 40 : collapsedWidth
  const openW = fill ? Math.max(rootW - expandedOffset, 0) || '100%' : expandedWidth

  // goo filter only while the open/close animation runs
  const [gooing, setGooing] = useState(false)

  const setSearchText = useCallback((next: string) => {
    if (!isControlled) setUncontrolledValue(next)
    onValueChange?.(next)
  }, [isControlled, onValueChange])

  const setExpanded = useCallback((next: boolean) => {
    setGooing(true)
    setIsExpanded(next)
    onOpenChange?.(next)
  }, [onOpenChange])

  useEffect(() => {
    if (isExpanded) inputRef.current?.focus()
    else if (prevExpandedRef.current) setSearchText('')
    prevExpandedRef.current = isExpanded
  }, [isExpanded, setSearchText])

  const buttonVariants = useMemo(() => ({
    collapsed: { width: closedW, marginLeft: 0 },
    expanded: { width: openW, marginLeft: expandedOffset },
  }), [closedW, openW, expandedOffset])

  const handleExpand = useCallback(() => { if (!disabled) setExpanded(true) }, [disabled, setExpanded])
  const handleChange = useCallback((e: ChangeEvent<HTMLInputElement>) => setSearchText(e.target.value), [setSearchText])
  const handleBlur = useCallback(() => { if (!searchText) setExpanded(false) }, [searchText, setExpanded])
  const handleKey = useCallback((e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') { e.stopPropagation(); setExpanded(false); inputRef.current?.blur() }
  }, [setExpanded])

  const state = isExpanded ? 'expanded' : 'collapsed'
  const rootStyle: CSSProperties | undefined = overlay
    ? { position: 'absolute', ...(box ?? { top: 0, right: 0, height: 'var(--gooey-h)' }) }
    : undefined
  const cls = ['gooey', isExpanded && 'open', gooing && 'goo', fill && !overlay && 'fill', overlay && 'gooey-overlay', className].filter(Boolean).join(' ')

  const control = (
    <div ref={rootRef} className={cls} style={rootStyle} role="search">
      <GooeyFilter filterId={filterId} blur={gooeyBlur} />

      <div className="gooey-wrap" style={{ filter: `${gooing ? `url(#${filterId})` : ''} var(--gooey-shadow, )` }}>
        <motion.div className="gooey-row" variants={buttonVariants} initial="collapsed" animate={state} transition={transition}
          onAnimationComplete={() => setGooing(false)}>
          {/* The original is a <button> with the input inside it. A button can't hold an input in valid HTML
              (Firefox won't let you type), so this is a div that acts as a button while collapsed. */}
          <div
            className="gooey-trigger gooey-surface"
            role={isExpanded ? undefined : 'button'}
            tabIndex={isExpanded || disabled ? undefined : 0}
            aria-label={isExpanded ? undefined : ariaLabel ?? placeholder}
            aria-disabled={disabled || undefined}
            onClick={handleExpand}
            onKeyDown={e => { if (!isExpanded && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); handleExpand() } }}
          >
            {!isExpanded ? <SearchIcon layoutId={iconLayoutId} /> : null}
            <motion.input
              layoutId={inputLayoutId}
              ref={inputRef}
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              value={searchText}
              onChange={handleChange}
              onBlur={handleBlur}
              onKeyDown={handleKey}
              disabled={disabled || !isExpanded}
              tabIndex={isExpanded ? undefined : -1}
              placeholder={placeholder}
              aria-label={ariaLabel ?? placeholder}
              className="gooey-input"
            />
          </div>
        </motion.div>

        <motion.div className="gooey-bubble" variants={iconBubbleVariants} initial="collapsed" animate={state} transition={transition}>
          <div className="gooey-bubble-surface gooey-surface">
            <SearchIcon layoutId={iconLayoutId} />
          </div>
        </motion.div>
      </div>
    </div>
  )

  if (!overlay) return control
  // the slot keeps the button's place in the toolbar's flex row; the control is positioned over the toolbar
  return <><div ref={slotRef} className={`gooey gooey-slot ${className}`} aria-hidden />{control}</>
}
