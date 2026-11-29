import { useQuery } from '@tanstack/react-query'
import { Public } from '../api'
import type { Channel } from '../api'
import type { Cart } from '../components/menu/useCart'

/** Re-checks the cart's promo code whenever the cart or order type changes (minimum order, channel rules…). */
export function usePromo(cart: Cart, channel: Channel) {
  const items = Object.entries(cart.lines).map(([id, qty]) => ({ menu_id: Number(id), qty }))
  const code = cart.promo ?? ''
  const q = useQuery({
    queryKey: ['promo', code, channel, items],
    queryFn: () => Public.checkPromo({ code, channel, items }),
    enabled: !!code && items.length > 0, retry: false, staleTime: 30_000, placeholderData: undefined,
  })
  const valid = !!code && !!q.data && !q.error
  return {
    code, valid, checking: q.isFetching,
    discount: valid ? Number(q.data!.discount) : 0,
    info: valid ? q.data! : null,
    error: code && q.error ? q.error.message : '',
    /** Code to send with the order: only when it currently applies. */
    send: valid ? code : undefined,
  }
}
export type PromoState = ReturnType<typeof usePromo>
