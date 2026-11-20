import { useState } from 'react'

export type Mode = 'pickup' | 'delivery'
export function useMode(): [Mode, (m: Mode) => void] {
  const [m, setM] = useState<Mode>(() => { try { return localStorage.getItem('online-mode') === 'delivery' ? 'delivery' : 'pickup' } catch { return 'pickup' } })
  return [m, (v: Mode) => { setM(v); try { localStorage.setItem('online-mode', v) } catch { /* ignore */ } }]
}
