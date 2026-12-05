import { useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { LayoutGroup, MotionConfig, motion } from 'motion/react'

export type TabItem<K extends string> = { key: K; icon: ReactNode; label: string; badge?: number; dot?: boolean }

/* one spring for everything in the bar, so the circles, the sliding pill and the labels move together */
const spring = { type: 'spring', stiffness: 520, damping: 40, mass: 0.9 } as const

/**
 * Floating bottom tab bar: white round buttons, the active one widens into an accent pill with its label.
 * Width changes are layout-animated (neighbours glide aside) and the accent pill slides between tabs.
 */
export function TabBar<K extends string>({ items, active, onSelect, label, className = '' }: {
  items: TabItem<K>[]; active: K; onSelect: (k: K) => void; label: string; className?: string
}) {
  const group = useId()
  return (
    <MotionConfig transition={spring} reducedMotion="user">
      <LayoutGroup id={group}>
        <nav className={`s-nav ${className}`} aria-label={label}>
          {items.map(x => {
            const on = x.key === active
            return (
              <motion.button layout key={x.key} type="button" className={on ? 'on' : ''} style={{ borderRadius: 999 }}
                onClick={() => onSelect(x.key)} aria-label={x.label} aria-current={on ? 'page' : undefined}>
                {on && <motion.span layoutId="pill" className="s-nav-pill" style={{ borderRadius: 999 }} />}
                <motion.span layout="position" className="s-nav-ic">{x.icon}</motion.span>
                {on && (
                  <motion.span layout="position" className="lb" initial={{ opacity: 0, x: -4 }} animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.18, delay: 0.06 }}>{x.label}</motion.span>
                )}
                {!!x.badge && <motion.i layout="position">{x.badge > 99 ? '99+' : x.badge}</motion.i>}
                {x.dot && <em aria-hidden="true" />}
              </motion.button>
            )
          })}
        </nav>
      </LayoutGroup>
    </MotionConfig>
  )
}

/**
 * Re-mounts its children whenever `page` changes and plays the page-enter animation.
 * `index` is the tab position: moving right slides the page in from the right, moving left from the left;
 * pages outside the tab bar (index -1, e.g. cart or alerts) rise in instead.
 */
export function Page({ page, index, children }: { page: string; index: number; children: ReactNode }) {
  const prev = useRef({ page, index })
  const dir = useRef(0)
  if (prev.current.page !== page) {
    dir.current = index < 0 || prev.current.index < 0 ? 0 : Math.sign(index - prev.current.index)
    prev.current = { page, index }
  }
  return <div key={page} className="s-page" style={{ ['--dir' as string]: dir.current }}>{children}</div>
}
