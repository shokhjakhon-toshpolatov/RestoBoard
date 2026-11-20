import { useCallback, useEffect, useState } from 'react'

export interface CartState { lines: Record<number, number>; note: string }

export function useCart(scope: string) {
  const key = `cart:${scope}`
  const [state, setState] = useState<CartState>(() => {
    try { const v = localStorage.getItem(key); if (v) return JSON.parse(v) as CartState } catch { /* ignore */ }
    return { lines: {}, note: '' }
  })
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(state)) } catch { /* ignore */ } }, [key, state])
  const setQty = useCallback((id: number, q: number) => {
    setState(s => {
      const lines = { ...s.lines }
      if (q <= 0) delete lines[id]; else lines[id] = q
      return { ...s, lines }
    })
  }, [])
  const setNote = useCallback((note: string) => setState(s => ({ ...s, note })), [])
  const clear = useCallback(() => setState({ lines: {}, note: '' }), [])
  return { ...state, setQty, setNote, clear }
}
export type Cart = ReturnType<typeof useCart>
