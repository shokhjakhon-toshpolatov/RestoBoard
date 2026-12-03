import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Public } from '../api'
import type { Order } from '../api'
import { useToast } from '../components/ui'
import { getToken } from '../lib/orderTokens'
import { ago } from '../lib/format'
import { t } from '../i18n'
import { Empty, Head, noteStamp, readSeen, useConfirm, useNow } from './kit'
import { Bell, Bike, ChefHat, CircleCheck, CircleX, ConciergeBell, CookingPot, ReceiptText } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export const STATUS_ICON: Record<string, LucideIcon> = { pending: ReceiptText, accepted: ChefHat, preparing: CookingPot, ready: ConciergeBell, out_for_delivery: Bike, served: CircleCheck, cancelled: CircleX }

export function noteText(o: Order): string {
  const ch = o.channel ?? 'dine_in'
  if (o.status === 'ready') return t(`shop:alerts.ready_${ch}`, { id: o.id })
  return t(`shop:alerts.${o.status}`, { id: o.id })
}
const stampTime = (o: Order) => o.status === 'served' ? o.served_at ?? o.created_at : o.status === 'pending' ? o.created_at : o.accepted_at ?? o.created_at

export function Alerts({ orders, loading, cafe, trackBase, onBack, onSeen }: { orders: Order[]; loading: boolean; cafe: string; trackBase: string; onBack: () => void; onSeen: () => void }) {
  const nav = useNavigate(); const qc = useQueryClient(); const toast = useToast()
  const now = useNow(30000)
  const [seen] = useState(readSeen)
  const [busy, setBusy] = useState<number | null>(null)
  useEffect(() => { if (orders.length) onSeen() }, [orders, onSeen])
  const [ask, dialog] = useConfirm()
  const cancel = (o: Order) => ask({ title: t('shop:alerts.cancelConfirm', { id: o.id }), yes: t('shop:confirm.cancelYes'), no: t('shop:confirm.keep') }, () => void doCancel(o))
  const doCancel = async (o: Order) => {
    setBusy(o.id)
    try { await Public.cancel(o.id, getToken(o.id)); await qc.invalidateQueries({ queryKey: ['order', o.id] }); toast(t('shop:alerts.cancelledToast', { id: o.id })) }
    catch (e) { toast((e as Error).message, 'error') } finally { setBusy(null) }
  }
  const sorted = [...orders].sort((a, b) => new Date(stampTime(b) ?? 0).getTime() - new Date(stampTime(a) ?? 0).getTime())

  return (
    <>
      {dialog}
      <Head title={t('shop:alerts.title')} onBack={onBack} />
      {loading && !orders.length && <div className="s-notes">{[0, 1].map(i => <div key={i} className="s-skel" style={{ height: 96 }} />)}</div>}
      {!loading && !orders.length && <Empty art={<Bell />} title={t('shop:alerts.emptyTitle')} text={t('shop:alerts.emptyText')} />}
      <div className="s-notes">
        {sorted.map(o => (
          <article key={o.id} className={`s-note ${seen.includes(noteStamp(o)) ? '' : 'unread'}`}>
            <span className={`lg ${o.status === 'served' || o.status === 'ready' ? 'g' : o.status === 'cancelled' ? 'r' : ''}`} aria-hidden="true">{(() => { const A = STATUS_ICON[o.status] ?? ReceiptText; return <A /> })()}</span>
            <div className="b">
              <div className="top">
                <p><b>{cafe}</b> {noteText(o)}</p>
                <time dateTime={stampTime(o) ?? undefined}>{ago(stampTime(o), now)}</time>
              </div>
              <div className="acts">
                {o.status === 'pending' && <button type="button" className="s-btn xs outline" disabled={busy === o.id} onClick={() => cancel(o)}>{t('shop:alerts.cancel')}</button>}
                <button type="button" className="s-btn xs" onClick={() => nav(`${trackBase}/track/${o.id}`)}>{t('shop:alerts.view')}</button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </>
  )
}
