import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, Check, Frown, QrCode, Receipt, ReceiptText, UtensilsCrossed } from 'lucide-react'
import { Auth, Public } from '../api'
import type { MyTab, Order } from '../api'
import { useMenu, cartTotals } from '../components/menu/MenuBrowser'
import { useCart } from '../components/menu/useCart'
import { useToast } from '../components/ui'
import { useTab } from '../pages/order/TabSheet'
import { useMode } from '../pages/online/mode'
import { useAuth } from '../auth'
import { saveToken } from '../lib/orderTokens'
import { money, tableName, time } from '../lib/format'
import { t, usePageTitle } from '../i18n'
import { Empty, useDeviceOrders, useNow, useSettings, useShopNav } from './kit'
import { OrderCard } from './OrderCard'
import { ShopApp } from './ShopApp'
import { usePromo } from './promo'
import { TableGate } from './TableGate'
import { LocationPicker, clearCurrent, loadAddress, loadCurrent, saveAddress, shortAddress } from './LocationPicker'
import type { DeliveryAddress } from './LocationPicker'

/* ================= dine-in (QR on the table) ================= */

function TableTab({ token, label }: { token: string | null; label: string }) {
  const qc = useQueryClient(); const toast = useToast(); const nav = useNavigate()
  const now = useNow(); const menu = useMenu(); const cafe = useSettings().data?.name ?? t('common:app.name')
  const q = useTab(token, true, true)
  const s = q.data?.session
  const done = (d: MyTab) => qc.setQueryData(['tab', token], d)
  const bill = useMutation({ mutationFn: () => Public.requestBill(token!), onSuccess: d => { done(d); toast(t('shop:tab.billToast')) }, onError: (e: Error) => toast(e.message, 'error') })
  const waiter = useMutation({ mutationFn: () => Public.callWaiter(token!), onSuccess: d => { done(d); toast(t('shop:tab.waiterToast')) }, onError: (e: Error) => toast(e.message, 'error') })
  const billAsked = s?.status === 'bill_requested'
  const calling = !!s?.waiter_called_at
  const rounds = s?.orders ?? []
  return (
    <>
      <header className="s-head left"><h1>{t('shop:tab.title')}</h1></header>
      {!token && <Empty art={<QrCode />} title={t('shop:tab.scanTitle')} text={t('shop:tab.scan')} />}
      {token && q.isLoading && <div className="s-pad" style={{ display: 'grid', gap: 14 }}><div className="s-skel" style={{ height: 80 }} /><div className="s-skel" style={{ height: 200 }} /></div>}
      {q.error && <Empty art={<Frown />} title={q.error.message} action={<button type="button" className="s-btn sm" onClick={() => void q.refetch()}>{t('shop:common.retry')}</button>} />}
      {token && q.data && <>
        <div className="s-person" style={{ marginTop: 4 }}>
          <span className="av" aria-hidden="true"><UtensilsCrossed /></span>
          <div className="t"><b>{label}</b><small>{s ? t('shop:tab.opened', { time: time(s.opened_at) }) : t('shop:tab.noOrders')}</small></div>
          <button type="button" className={`act ${billAsked ? 'fill' : ''}`} disabled={!s || bill.isPending || billAsked} onClick={() => bill.mutate()} aria-label={billAsked ? t('shop:tab.billAsked') : t('shop:tab.askBill')} title={billAsked ? t('shop:tab.billAsked') : t('shop:tab.askBill')}>{billAsked ? <Check /> : <Receipt />}</button>
          <button type="button" className="act fill" disabled={waiter.isPending || calling} onClick={() => waiter.mutate()} aria-label={calling ? t('shop:tab.coming') : t('shop:tab.call')} title={calling ? t('shop:tab.coming') : t('shop:tab.call')}>{calling ? <Check /> : <Bell />}</button>
        </div>
        {(calling || billAsked) && <p className="s-hint" style={{ padding: '10px 24px 0' }}>{[calling && t('shop:tab.coming'), billAsked && t('shop:tab.billHint')].filter(Boolean).join(' · ')}</p>}
        {s && <div className="s-sum"><div className="tot"><span>{t('shop:tab.running')}</span><span>{money(s.total)}</span></div></div>}
        {!s && <Empty art={<ReceiptText />} title={t('shop:tab.nothing')} />}
        {rounds.map((o, i) => (
          <OrderCard key={o.id} o={o} cafe={cafe} title={t('shop:tab.round', { n: i + 1 })} items={menu.data?.items} cats={menu.data?.categories} now={now} onClick={() => nav(`/order/track/${o.id}`)} compact />
        ))}
      </>}
    </>
  )
}

export function DineInShop() {
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const shopNav = useShopNav()
  const token = sp.get('t')
  const tableParam = Number(sp.get('table'))
  const tq = useQuery({ queryKey: ['table', token], queryFn: () => Public.table(token!), enabled: !!token, retry: false })
  const tableNo = token ? tq.data?.table_no : tableParam > 0 ? tableParam : undefined
  const tableLabel = token ? (tq.data ? tableName(tq.data.table_no, tq.data.label) : undefined) : tableNo ? tableName(tableNo) : undefined
  useEffect(() => { if (token && tableNo) { try { localStorage.setItem(`table-token:${tableNo}`, token) } catch { /* ignore */ } } }, [token, tableNo])
  const tabToken = token ?? (tableNo ? (() => { try { return localStorage.getItem(`table-token:${tableNo}`) } catch { return null } })() : null)
  const cart = useCart('dine_in')
  const promo = usePromo(cart, 'dine_in')
  const menu = useMenu()
  const settings = useSettings()
  const [error, setError] = useState<string | null>(null)
  usePageTitle(tableLabel ? `${t('customer:order.title')} · ${tableLabel}` : t('customer:order.title'), settings.data?.name)

  const [gate, setGate] = useState(false)
  const { count, total } = cartTotals(cart, menu.data?.items)
  const body = { channel: 'dine_in' as const, table_no: tableNo, note: cart.note, promo_code: promo.send, items: Object.entries(cart.lines).map(([id, qty]) => ({ menu_id: Number(id), qty })) }
  /** Place order → centred pop-up: location check (when set) + payment (when prepay is on), then the order. */
  const place = () => {
    setError(null)
    if (!tableNo) return
    if (!count) { setError(t('customer:order.empty')); return }
    if (!tabToken) { setError(t('customer:order.openFromQr')); return }
    setGate(true)
  }
  const noTable = !tableNo ? (token && tq.isLoading ? t('customer:order.finding') : token ? t('customer:order.unknown') : t('customer:order.openFromQr')) : null
  const qs = sp.toString().replace(/(^|&)(view|dish)=[^&]*/g, '').replace(/^&/, '')

  return (
    <>
    <ShopApp
      scope="dine_in" cart={cart}
      hello={t('shop:home.hello')} helloPlace={tableLabel}
      onHelloClick={tableLabel ? () => shopNav.go('orders') : undefined}
      service={tableLabel ? { label: t('shop:cart.table'), value: tableLabel } : undefined}
      checkout={{ label: t('shop:cart.placeOrder'), onClick: place, error, disabledReason: noTable }}
      ordersView={<TableTab token={tabToken} label={tableLabel ?? ''} />}
      trackBase="/order" classicLink={`/v1/order${qs ? `?${qs}` : ''}`}
    />
    {gate && tabToken && (
      <div className="shop">
        <TableGate settings={settings.data} tableToken={tabToken} body={body} total={total - promo.discount}
          onClose={() => setGate(false)}
          onPlaced={r => { saveToken(r.order_id, r.guest_token); cart.clear(); setGate(false); nav(`/order/track/${r.order_id}`) }} />
      </div>
    )}
    </>
  )
}

/* ================= online (pickup / delivery) ================= */

function OnlineOrders() {
  const device = useDeviceOrders('online')
  const nav = useNavigate()
  const { user } = useAuth()
  // signed-in customers also see orders placed from other devices; ones placed here are already in `device`
  const mine = useQuery({ queryKey: ['my-orders', user?.id], queryFn: Auth.myOrders, enabled: user?.role === 'customer' })
  const seen = new Set(device.orders.map(o => o.id))
  const orders = [...device.orders, ...(mine.data ?? []).filter(o => !seen.has(o.id))]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
  const loading = device.loading || mine.isLoading
  const open = (o: Order) => {
    const tok = (o as Order & { guest_token?: string }).guest_token
    if (tok) saveToken(o.id, tok)
    nav(`/online/track/${o.id}`)
  }
  const now = useNow(); const menu = useMenu(); const cafe = useSettings().data?.name ?? t('common:app.name')
  return (
    <>
      <header className="s-head left"><h1>{t('shop:orders.title')}</h1></header>
      {loading && !orders.length && <div className="s-pad" style={{ display: 'grid', gap: 14 }}><div className="s-skel" style={{ height: 200 }} /></div>}
      {!loading && !orders.length && <Empty art={<ReceiptText />} title={t('shop:orders.emptyTitle')} text={t('shop:orders.emptyText')} />}
      {orders.map(o => <OrderCard key={o.id} o={o} cafe={cafe} items={menu.data?.items} cats={menu.data?.categories} now={now} onClick={() => open(o)} compact />)}
      {!user && (
        <p className="s-hint" style={{ padding: '18px 24px 0' }}>
          <Link to={`/online/account?next=${encodeURIComponent('/online?view=orders')}`} style={{ color: 'var(--s-acc)' }}>{t('shop:orders.signIn')}</Link>
        </p>
      )}
    </>
  )
}

export function OnlineShop() {
  const s = useSettings()
  const nav = useNavigate()
  const cart = useCart('online')
  const { user } = useAuth()
  const [mode, setMode] = useMode()
  const cfg = s.data
  usePageTitle(t('customer:online.title'), cfg?.name)
  const paused = cfg && !cfg.online_ordering_enabled
  const fee = Number(cfg?.delivery_fee ?? 0)
  // delivery: ask where first (auto-detected map), like delivery apps do; remembered on this device
  // every time delivery is chosen we ask where the guest is today; the last address is only offered as a one-tap suggestion inside the picker
  const [addr, setAddr] = useState<DeliveryAddress | null>(loadCurrent)
  const [picking, setPicking] = useState(() => mode === 'delivery' && !loadCurrent())
  useEffect(() => {
    if (mode === 'delivery') { if (!addr) setPicking(true) } else { clearCurrent(); setAddr(null) }
  }, [mode]) // eslint-disable-line react-hooks/exhaustive-deps
  const delivery = mode === 'delivery'
  return (
    <>
    {picking && <LocationPicker initial={addr} previous={loadAddress()} onClose={() => { setPicking(false); if (!addr) setMode('pickup') }}
      onDone={a => { saveAddress(a); setAddr(a); setPicking(false) }} />}
    <ShopApp
      scope="online" cart={cart}
      hello={delivery ? t('shop:addr.deliverTo') : user ? t('shop:home.helloName', { name: user.name.split(' ')[0] }) : t('shop:home.hello')}
      helloPlace={delivery ? (addr ? shortAddress(addr) : t('shop:addr.add')) : undefined}
      onHelloClick={delivery ? () => setPicking(true) : undefined}
      mode={{ value: mode, set: setMode }}
      fee={mode === 'delivery' ? { label: t('shop:cart.delivery'), value: fee } : undefined}
      service={{ label: t('shop:cart.orderType'), value: t('common:channel.pickup') }}
      notice={paused ? <p className="s-paused">{t('customer:online.paused')}</p> : undefined}
      checkout={{ label: t('shop:cart.checkout'), onClick: () => nav('/online/checkout', { state: { fromCart: true } }), disabledReason: paused ? t('customer:online.pausedShort') : null }}
      ordersView={<OnlineOrders />}
      trackBase="/online"
      signInTo={`/online/account?next=${encodeURIComponent('/online?view=profile')}`}
      classicLink="/v1/online"
    />
    </>
  )
}
