import { useCallback, useEffect, useState } from 'react'

export type ThemeMode = 'system' | 'light' | 'dark'
const KEY = 'theme-mode'

export function readMode(): ThemeMode {
  try { const v = localStorage.getItem(KEY); if (v === 'light' || v === 'dark' || v === 'system') return v } catch { /* ignore */ }
  return 'system'
}
const mq = () => window.matchMedia('(prefers-color-scheme: dark)')
export const resolve = (m: ThemeMode): 'light' | 'dark' => (m === 'system' ? (mq().matches ? 'dark' : 'light') : m)

function apply(m: ThemeMode, animate: boolean) {
  const el = document.documentElement
  if (animate) { el.classList.add('theme-switching'); window.setTimeout(() => el.classList.remove('theme-switching'), 250) }
  el.setAttribute('data-theme', resolve(m))
  el.setAttribute('data-theme-mode', m)
}

export function useTheme() {
  const [mode, setModeState] = useState<ThemeMode>(readMode)
  const [resolved, setResolved] = useState<'light' | 'dark'>(() => resolve(readMode()))
  const setMode = useCallback((m: ThemeMode) => {
    try { localStorage.setItem(KEY, m) } catch { /* ignore */ }
    setModeState(m); apply(m, true); setResolved(resolve(m)); window.dispatchEvent(new Event('theme-change'))
  }, [])
  useEffect(() => {
    const sync = () => { const m = readMode(); setModeState(m); setResolved(resolve(m)) }
    const onSys = () => { if (readMode() === 'system') { apply('system', true); sync() } }
    const q = mq(); q.addEventListener('change', onSys)
    window.addEventListener('theme-change', sync); window.addEventListener('storage', sync)
    return () => { q.removeEventListener('change', onSys); window.removeEventListener('theme-change', sync); window.removeEventListener('storage', sync) }
  }, [])
  return { mode, resolved, setMode }
}
