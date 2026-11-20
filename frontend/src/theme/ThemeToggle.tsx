import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { Popover } from '../components/ui'
import { THEME_LABELS } from './labels'
import { useTheme } from './theme'
import type { ThemeMode } from './theme'

const OPTS: { m: ThemeMode; icon: typeof Sun }[] = [
  { m: 'system', icon: Monitor },
  { m: 'light', icon: Sun },
  { m: 'dark', icon: Moon },
]

/** Staff top bar: icon button opening a custom popover menu (System / Light / Dark). */
export function ThemeMenu() {
  const { mode, resolved, setMode } = useTheme()
  return (
    <Popover trigger={(_, t) => <button className="icon-btn" onClick={t} aria-label={THEME_LABELS.toggle} title={THEME_LABELS.toggle}>{resolved === 'dark' ? <Moon /> : <Sun />}</button>}>
      {close => <>
        <div className="ph">{THEME_LABELS.menuTitle}</div>
        {OPTS.map(o => <button key={o.m} className={mode === o.m ? 'on' : ''} onClick={() => { setMode(o.m); close() }}><o.icon />{THEME_LABELS[o.m]}{mode === o.m && <Check className="theme-check" />}</button>)}
      </>}
    </Popover>
  )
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
  const { mode, resolved, setMode } = useTheme()
  const next: ThemeMode = mode === 'system' ? 'light' : mode === 'light' ? 'dark' : 'system'
  const label = `${THEME_LABELS.toggle}: ${THEME_LABELS[mode]}`
  return <button className="icon-btn theme-ico" onClick={() => setMode(next)} aria-label={label} title={label}>{mode === 'system' ? <Monitor /> : resolved === 'dark' ? <Moon /> : <Sun />}</button>
}
