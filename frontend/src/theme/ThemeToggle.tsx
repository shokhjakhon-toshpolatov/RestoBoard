import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { THEME_LABELS } from './labels'
import { useTheme } from './theme'
import type { ThemeMode } from './theme'

const OPTS: { m: ThemeMode; icon: typeof Sun }[] = [
  { m: 'system', icon: Monitor },
  { m: 'light', icon: Sun },
  { m: 'dark', icon: Moon },
]

/** Staff top bar: one tap flips light <-> dark. "System" lives only in the account menu (settings). */
export function ThemeMenu() {
  const { resolved, setMode } = useTheme()
  const label = resolved === 'dark' ? THEME_LABELS.light : THEME_LABELS.dark
  return <button className="icon-btn" onClick={() => setMode(resolved === 'dark' ? 'light' : 'dark')} aria-label={label} title={label}>{resolved === 'dark' ? <Sun /> : <Moon />}</button>
}

/** Inline list of the three modes (for the user menu). */
export function ThemeOptions({ onDone }: { onDone?: () => void }) {
  const { mode, setMode } = useTheme()
  return <>
    <div className="ph">{THEME_LABELS.menuTitle}</div>
    {OPTS.map(o => <button key={o.m} className={mode === o.m ? 'on' : ''} onClick={() => { setMode(o.m); onDone?.() }}><o.icon />{THEME_LABELS[o.m]}{mode === o.m && <Check className="theme-check" />}</button>)}
  </>
}

/** Customer pages: small icon toggle cycling System -> Light -> Dark. */
export function ThemeIconToggle() {
  const { resolved, setMode } = useTheme()
  const label = resolved === 'dark' ? THEME_LABELS.light : THEME_LABELS.dark
  return <button className="icon-btn theme-ico" onClick={() => setMode(resolved === 'dark' ? 'light' : 'dark')} aria-label={label} title={label}>{resolved === 'dark' ? <Sun /> : <Moon />}</button>
}
