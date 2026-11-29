import { useCallback, useEffect, useState } from 'react'

/** promo: the code the customer applied (checked again by the server when the order is placed). */
export interface CartState { lines: Record<number, number>; note: string; promo?: string }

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
  const setPromo = useCallback((promo: string) => setState(s => ({ ...s, promo: promo || undefined })), [])
  // write through immediately: callers usually navigate away right after clearing, before the effect above would run
  const clear = useCallback(() => {
    const empty = { lines: {}, note: '' }
    try { localStorage.setItem(key, JSON.stringify(empty)) } catch { /* ignore */ }
    setState(empty)
  }, [key])
  return { ...state, setQty, setNote, setPromo, clear }
}
export type Cart = ReturnType<typeof useCart>
