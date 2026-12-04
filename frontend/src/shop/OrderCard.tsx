import type { ReactNode } from 'react'
import type { Category, MenuItem, Order } from '../api'
import { isoDay, money, shortDate, statusLabel, time } from '../lib/format'
import { t } from '../i18n'
import { Pic, minsUntil } from './kit'
import { MapPin, NotebookPen, Store } from 'lucide-react'

const LIVE = ['pending', 'accepted', 'preparing']

/** "Order Details" card: restaurant head, accent arrival bar, dish list, totals. */
export function OrderCard({ o, cafe, items, cats, now, onClick, footer, title, compact, eta }: {
  eta?: number | null                  // the tracking page's whole-wait estimate (includes the drive); otherwise kitchen time
  o: Order; cafe: string; items?: MenuItem[]; cats?: Category[]; now: number
  onClick?: () => void; footer?: ReactNode; title?: string; compact?: boolean
}) {
  const left = eta ?? (LIVE.includes(o.status) ? minsUntil(o.estimated_ready_at, now) : null)
  const delivery = o.channel === 'delivery'
  const bar = o.status === 'cancelled' ? null
    : left != null ? { label: delivery ? t('shop:order.arrival') : t('shop:order.readyIn'), value: t('shop:card.min', { n: left }) }
    : o.status === 'ready' ? { label: statusLabel('ready'), value: t('shop:order.now') }
    : o.status === 'out_for_delivery' ? { label: statusLabel('out_for_delivery'), value: t('shop:order.onTheWay') }
    : null
  const grey = !bar ? { label: statusLabel(o.status), value: o.status === 'served' ? time(o.served_at) : '' } : null
  const find = (id?: number) => items?.find(i => i.id === id)
  const shown = compact ? o.items.slice(0, 3) : o.items
  return (
    <article className={`s-od ${onClick ? 'link' : ''}`} onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined}
      onKeyDown={e => { if (onClick && e.key === 'Enter') onClick() }}>
      <div className="s-od-h">
        <span className="lg" aria-hidden="true"><Store /></span>
        <div className="t"><b>{title ?? cafe}</b><small>{t('shop:order.id', { id: o.id })}</small></div>
        <div className="r">{shortDate(isoDay(new Date(o.created_at)))}<small>{time(o.created_at)}</small></div>
      </div>
      {bar && <div className="s-od-bar"><span>{bar.label}</span><span>{bar.value}</span></div>}
      {grey && <div className="s-od-bar grey"><span>{grey.label}</span><span>{grey.value}</span></div>}
      <div className="s-od-items">
        {shown.map((l, i) => {
          const m = find(l.menu_id)
          return (
            <div key={i} className={`s-od-item ${o.status === 'cancelled' ? 'struck' : ''}`}>
              <span className="im"><Pic item={{ name: l.name, image_url: m?.image_url, category_id: m?.category_id }} cats={cats} sm /></span>
              <span className="t"><b>{l.name}</b><small>{t('shop:order.qtyEach', { qty: l.qty, price: money(l.unit_price) })}</small></span>
              <span>{money(l.qty * l.unit_price)}</span>
            </div>
          )
        })}
        {compact && o.items.length > shown.length && <p className="s-hint" style={{ textAlign: 'left', paddingBottom: 6 }}>{t('shop:order.more', { count: o.items.length - shown.length })}</p>}
      </div>
      {!compact && <div className="s-od-tot">
        {!!Number(o.discount) && <div className="disc"><span>{t('shop:promo.line', { code: o.promo_code ?? '' })}</span><span>−{money(o.discount)}</span></div>}
        {!!o.delivery_fee && <div><span>{t('shop:cart.delivery')}</span><span>{money(o.delivery_fee)}</span></div>}
        <div className="tot"><span>{o.paid ? t('shop:order.totalPaid') : t('shop:cart.total')}</span><span>{money(o.total)}</span></div>
      </div>}
      {!compact && o.delivery_address && <p className="s-od-note"><MapPin />{o.delivery_address}</p>}
      {!compact && o.note && <p className="s-od-note"><NotebookPen />{o.note}</p>}
      {footer && <div className="s-od-foot" onClick={e => e.stopPropagation()}>{footer}</div>}
    </article>
  )
}
