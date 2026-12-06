import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, Bike, Check, Flag, ChefHat, CircleCheck, CreditCard, HandPlatter, House, Lock, ReceiptText, Store, UserRound, MessageSquareText, Phone, Receipt, Star, Trash2, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Chat as ChatApi, Public } from '../api'
import type { Order } from '../api'
import { useToast } from '../components/ui'
import { useMenu } from '../components/menu/MenuBrowser'
import { getToken } from '../lib/orderTokens'
import { time, tableName } from '../lib/format'
import { t, usePageTitle } from '../i18n'
import { Empty, Head, Round, minsUntil, useConfirm, useContact, useNow, useSettings } from './kit'
import { OrderCard } from './OrderCard'
import { STATUS_ICON } from './Alerts'
import { LiveMap } from './LiveMap'
import { Chat } from './Chat'
import { ComplaintSheet } from './Complaint'
import './shop.css'

type Stage = { label: string; icon: LucideIcon; at?: string | null; approx?: boolean }
/** Four stages: order taken → being prepared → on the way / ready → arrived / served. */
function stagesFor(o: Order): { stages: Stage[]; cur: number } {
  const ch = o.channel ?? 'dine_in'
  const stages: Stage[] = [
    { label: t('shop:track.st_taken'), icon: ReceiptText, at: o.created_at },
    { label: t('shop:track.st_cooking'), icon: ChefHat, at: o.accepted_at },
    ch === 'delivery' ? { label: t('shop:track.st_way_delivery'), icon: Bike }
      : { label: t(`shop:track.st_way_${ch}`), icon: ch === 'pickup' ? Store : HandPlatter, at: o.estimated_ready_at, approx: true },
    { label: t(`shop:track.st_done_${ch}`), icon: ch === 'delivery' ? House : CircleCheck, at: o.served_at },
  ]
  const order: Record<string, number> = ch === 'delivery'
    ? { pending: 0, accepted: 0, preparing: 1, ready: 1, out_for_delivery: 2, served: 3 }
    : { pending: 0, accepted: 0, preparing: 1, ready: 2, out_for_delivery: 2, served: 3 }
  return { stages, cur: order[o.status] ?? 0 }
}

function Stages({ o }: { o: Order }) {
  const { stages, cur } = stagesFor(o)
  const served = o.status === 'served'
  return (
    <ol className="s-stages" style={{ ['--p' as string]: served ? 1 : cur / (stages.length - 1) }}>
      {stages.map((s, i) => {
        const cls = served || i < cur ? 'done' : i === cur ? 'now' : ''
        const show = s.at && (cls === 'done' || (s.approx && cls === 'now'))
        return (
          <li key={i} className={cls} aria-current={cls === 'now' ? 'step' : undefined}>
            <span className="ic"><s.icon /></span>
            <b>{s.label}</b>
            <time>{show ? `${s.approx && cls !== 'done' ? '~' : ''}${time(s.at)}` : ''}</time>
          </li>
        )
      })}
    </ol>
  )
}

function Ring({ left, total, done }: { left: number | null; total: number; done?: 'ok' | 'x' }) {
  const r = 27, c = 2 * Math.PI * r
  const frac = left == null ? 1 : Math.max(0.04, Math.min(1, 1 - left / Math.max(total, 1)))
  return (
    <div className={`ring ${done ? 'done' : ''}`}>
      <svg viewBox="0 0 62 62" width="62" height="62" aria-hidden="true">
        <circle cx="31" cy="31" r={r} fill="none" stroke="rgba(255,255,255,.28)" strokeWidth="3" />
        <circle cx="31" cy="31" r={r} fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${c * frac} ${c}`} style={{ transition: 'stroke-dasharray .8s' }} />
      </svg>
      {done ? <b>{done === 'x' ? <X /> : <Check />}</b> : <span><b>{left}</b><small>{t('shop:track.min')}</small></span>}
    </div>
  )
}

const HANDOVER = 5                    // minutes for a courier to collect a ready order
/** Approximately how many more minutes the guest waits: kitchen time, plus (delivery) pickup and the drive. null = nothing to wait for. */
export function waitMinutes(o: Order, travel: number | null | undefined, now: number): number | null {
  const kitchen = ['pending', 'accepted', 'preparing'].includes(o.status)
  if (o.channel !== 'delivery') return kitchen ? minsUntil(o.estimated_ready_at, now) : null
  if (o.status === 'served' || o.status === 'cancelled') return null
  if (travel === undefined) return kitchen ? minsUntil(o.estimated_ready_at, now) : null
  const drive = travel ?? 20                              // the address could not be placed on the map: a typical city drive
  if (kitchen) return (minsUntil(o.estimated_ready_at, now) ?? 0) + HANDOVER + drive
  if (o.status === 'ready') return HANDOVER + drive
  const since = o.dispatched_at ? (now - new Date(o.dispatched_at).getTime()) / 60000 : 0
  return Math.max(1, Math.round(drive - since))
}

export function Tracking({ base }: { base: string }) {
  const { id } = useParams()
  const oid = Number(id)
  const token = getToken(oid)
  const nav = useNavigate(); const qc = useQueryClient(); const toast = useToast()
  const now = useNow(15000)
  const settings = useSettings(); const menu = useMenu()
  const cafe = settings.data?.name ?? t('common:app.name')
  const q = useQuery({
    queryKey: ['order', oid], queryFn: () => Public.order(oid, token), enabled: !!token, retry: false,
    refetchInterval: d => (d.state.data && ['served', 'cancelled'].includes(d.state.data.status) ? false : 4000),
  })
  const o = q.data
  usePageTitle(o ? t('shop:order.id', { id: o.id }) : t('shop:track.title'), settings.data?.name)
  const cancel = useMutation({
    mutationFn: () => Public.cancel(oid, token),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['order', oid] }); toast(t('shop:alerts.cancelledToast', { id: oid })) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const [ask, dialog] = useConfirm()
  const [contact, contactDialog] = useContact()
  const [chatOpen, setChatOpen] = useState(false)
  const [travel, setTravel] = useState<number | null | undefined>(undefined)    // delivery drive time; undefined while the map works it out
  const [reportOpen, setReportOpen] = useState(false)
  const phone = settings.data?.phone?.replace(/[^\d+]/g, '')
  // the call button inside the chat reaches whoever is on the other end: the courier on delivery orders (never the restaurant line), the restaurant on pickup
  const courier = o?.courier ?? null
  const chatPhone = (o?.channel === 'delivery' ? courier?.phone : phone)?.trim()
  // private chat with the courier / restaurant: only for pickup + delivery orders that are still in progress (it is deleted when the order ends)
  const chatLive = !!o && o.channel !== undefined && o.channel !== 'dine_in' && o.status !== 'served' && o.status !== 'cancelled'   // delivery chat = the courier: open from the start, the courier reads it as soon as they take the order
  const unreadQ = useQuery({ queryKey: ['chat-unread', oid], queryFn: () => ChatApi.unread(oid, token), enabled: chatLive && !chatOpen && !!token, refetchInterval: 5000, retry: false })
  const unread = unreadQ.data?.unread ?? 0
  const askCancel = () => ask({ title: t('shop:alerts.cancelConfirm', { id: oid }), yes: t('shop:confirm.cancelYes'), no: t('shop:confirm.keep') }, () => cancel.mutate())

  /* dine-in: the table's QR token (saved when the menu was opened) unlocks waiter / bill buttons */
  const tableToken = (() => { try { return o?.table_no ? localStorage.getItem(`table-token:${o.table_no}`) : null } catch { return null } })()
  const waiter = useMutation({ mutationFn: () => Public.callWaiter(tableToken!), onSuccess: () => toast(t('shop:tab.waiterToast')), onError: (e: Error) => toast(e.message, 'error') })
  const bill = useMutation({ mutationFn: () => Public.requestBill(tableToken!), onSuccess: () => toast(t('shop:tab.billToast')), onError: (e: Error) => toast(e.message, 'error') })

  const back = () => nav(base)
  const head = <>{dialog}{contactDialog}
    {chatOpen && chatLive && o && createPortal(<Chat orderId={oid} token={token} side="customer" channel={o.channel === 'delivery' ? 'delivery' : 'pickup'} cafe={cafe} waiting={o.channel === 'delivery' && !courier}
      onClose={() => { setChatOpen(false); void qc.invalidateQueries({ queryKey: ['chat-unread', oid] }) }} onCall={chatPhone ? () => contact(o.channel === 'delivery' ? 'courier' : 'call', chatPhone) : undefined} />, document.body)}
    {reportOpen && token && o && <ComplaintSheet orderId={oid} token={token} channel={o.channel ?? 'dine_in'} onClose={() => setReportOpen(false)} />}
    <Head title={t('shop:track.title')} onBack={back}
    right={o?.status === 'pending' ? <Round onClick={askCancel} disabled={cancel.isPending} aria-label={t('shop:track.cancel')}><Trash2 /></Round> : undefined} /></>

  if (!token || q.error || (!o && !q.isLoading)) {
    return <div className="shop"><div className="s-screen">{head}
      <Empty art={<Lock />} title={!token ? t('shop:track.otherDevice') : t('shop:track.loadError')} text={q.error?.message}
        action={<button type="button" className="s-btn sm" onClick={() => token ? void q.refetch() : back()}>{token ? t('shop:common.retry') : t('shop:track.toMenu')}</button>} />
    </div></div>
  }
  if (!o) return <div className="shop"><div className="s-screen">{head}<div className="s-pad" style={{ display: 'grid', gap: 14 }}><div className="s-skel" style={{ height: 300 }} /><div className="s-skel" style={{ height: 160 }} /></div></div></div>

  const ch = o.channel ?? 'dine_in'
  const left = waitMinutes(o, travel, now)
  const elapsed = Math.max(0, (now - new Date(o.created_at).getTime()) / 60000)
  const totalMin = left != null ? Math.max(1, Math.round(elapsed + left)) : 1
  const statusKey = o.status === 'ready' ? `ready_${ch}` : o.status
  const footer = [
    o.status === 'pending' && <button key="c" type="button" className="s-btn sm outline" disabled={cancel.isPending} onClick={askCancel}>{t('shop:track.cancel')}</button>,
    ch !== 'dine_in' && !o.paid && o.status !== 'cancelled' && <button key="p" type="button" className="s-btn sm" onClick={() => nav(`${base}/pay/${o.id}`)}><CreditCard />{t('shop:track.payNow')}</button>,
    (o.status === 'served' || o.status === 'cancelled') && <button key="m" type="button" className="s-btn sm" onClick={back}>{t('shop:track.orderMore')}</button>,
  ].filter(Boolean)

  return (
    <div className="shop">
      <div className="s-screen s-track">
        <div className="s-map">
          <LiveMap order={o} restaurantAddress={settings.data?.address} cafeName={cafe} eta={left} onTravel={setTravel} />
          {head}
        </div>
        <div className="s-sheet">
          <div className={`s-status ${o.status === 'cancelled' ? 'cancelled' : ''}`}>
            <Ring left={left} total={totalMin} done={left == null ? (o.status === 'cancelled' ? 'x' : 'ok') : undefined} />
            <div className="t">
              <b>{t(`shop:track.h_${statusKey}`)}</b>
              <small>{t(`shop:track.d_${statusKey}`, { time: time(o.estimated_ready_at) })}</small>
            </div>
            <span className="ill" aria-hidden="true">{(() => { const A = STATUS_ICON[o.status] ?? ReceiptText; return <A /> })()}</span>
          </div>
          <div className="s-panel">
            {ch === 'dine_in' ? (
              <div className="s-person">
                <span className="av" aria-hidden="true"><UserRound /></span>
                <div className="t"><b>{t('shop:track.waiter')}</b><small>{tableName(o.table_no)}</small></div>
                <button type="button" className="act" disabled={!tableToken || bill.isPending} onClick={() => bill.mutate()} aria-label={t('shop:tab.askBill')} title={t('shop:tab.askBill')}><Receipt /></button>
                <button type="button" className="act fill" disabled={!tableToken || waiter.isPending} onClick={() => waiter.mutate()} aria-label={t('shop:tab.call')} title={t('shop:tab.call')}><Bell /></button>
              </div>
            ) : (
              <div className="s-person">
                <span className="av" aria-hidden="true"><Store /></span>
                <div className="t"><b>{cafe}</b><small><Star />{ch === 'delivery' ? t('shop:track.restaurantDelivery') : t('shop:track.restaurantPickup')}</small></div>
                {chatLive && (ch === 'pickup' || !courier) && <button type="button" className="act chat" onClick={() => setChatOpen(true)} aria-label={t('shop:track.message')} title={t('shop:track.message')}><MessageSquareText />{unread > 0 && <i className="badge">{unread > 9 ? '9+' : unread}</i>}</button>}
                {phone && <button type="button" className="act fill" onClick={() => contact('call', phone)} aria-label={t('shop:track.call')} title={t('shop:track.call')}><Phone /></button>}
              </div>
            )}
            {ch === 'delivery' && o.status !== 'cancelled' && (courier ? (
              <div className="s-person courier">
                <span className="av" aria-hidden="true"><Bike /></span>
                <div className="t"><b>{courier.name}</b><small>{t('shop:track.yourCourier')}</small></div>
                {chatLive && <button type="button" className="act chat" onClick={() => setChatOpen(true)} aria-label={t('shop:track.message')} title={t('shop:track.message')}><MessageSquareText />{unread > 0 && <i className="badge">{unread > 9 ? '9+' : unread}</i>}</button>}
                <button type="button" className="act fill" onClick={() => contact('courier', courier.phone)} aria-label={t('shop:track.callCourier')} title={t('shop:track.callCourier')}><Phone /></button>
              </div>
            ) : o.status !== 'served' && <p className="s-hint" style={{ padding: '10px 30px 0' }}>{t('shop:track.courierSoon')}</p>)}
            {ch === 'delivery' && o.delivery_code && (
              <div className="s-dcode"><small>{t('shop:track.codeLabel')}</small><b>{o.delivery_code}</b><span>{t('shop:track.codeHint')}</span></div>
            )}

            {o.status !== 'cancelled' && <Stages o={o} />}
            {o.status !== 'cancelled' && <button type="button" className="s-report-btn" onClick={() => setReportOpen(true)}><Flag />{t('shop:complaint.btn')}</button>}

            <h2 className="s-h3">{t('shop:track.details')}</h2>
            <div style={{ marginTop: -18 }}>
              <OrderCard o={o} cafe={cafe} items={menu.data?.items} cats={menu.data?.categories} now={now} eta={left}
                footer={footer.length ? <>{footer}</> : undefined} />
            </div>
            {o.status === 'accepted' && <p className="s-hint" style={{ padding: '12px 30px 0' }}>{t('shop:track.locked')}</p>}
          </div>
        </div>
      </div>
    </div>
  )
}
