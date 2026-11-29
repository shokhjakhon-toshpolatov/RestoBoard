import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Public } from '../../api'
import { ApiError } from '../../api'
import { MenuBrowser, useMenu, cartTotals } from '../../components/menu/MenuBrowser'
import { useCart } from '../../components/menu/useCart'
import { saveToken } from '../../lib/orderTokens'
import TabSheet, { useTab } from './TabSheet'
import { Armchair, BellRing, UtensilsCrossed } from 'lucide-react'
import { useToast } from '../../components/ui'
import { money, tableName } from '../../lib/format'
import { t, usePageTitle } from '../../i18n'

export default function OrderPage() {
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const token = sp.get('t')
  const tableParam = Number(sp.get('table'))
  const tq = useQuery({ queryKey: ['table', token], queryFn: () => Public.table(token!), enabled: !!token, retry: false })
  const tableNo = token ? tq.data?.table_no : tableParam > 0 ? tableParam : undefined
  const tableLabel = token ? (tq.data ? tableName(tq.data.table_no, tq.data.label) : undefined) : tableNo ? t('customer:order.table', { n: tableNo }) : undefined
  const [tabOpen, setTabOpen] = useState(false)
  useEffect(() => { if (token && tableNo) { try { localStorage.setItem(`table-token:${tableNo}`, token) } catch { /* ignore */ } } }, [token, tableNo])
  const tabToken = token ?? (tableNo ? (() => { try { return localStorage.getItem(`table-token:${tableNo}`) } catch { return null } })() : null)
  const tab = useTab(tabToken)
  const cart = useCart('dine_in')
  const menu = useMenu()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const settings = useQuery({ queryKey: ['settings'], queryFn: Public.settings, retry: false })
  const toast = useToast()
  const callWaiter = async () => {
    if (!tabToken) { setTabOpen(true); return }
    try { await Public.callWaiter(tabToken); void tab.refetch(); toast(t('customer:tab.waiterToast')) }
    catch (e) { toast(e instanceof Error ? e.message : t('customer:order.couldNot'), 'error') }
  }

  usePageTitle(tableLabel ? `${t('customer:order.title')} · ${tableLabel}` : t('customer:order.title'), settings.data?.name)
  const place = async () => {
    if (!tableNo) return
    setBusy(true); setError(null)
    try {
      const { count } = cartTotals(cart, menu.data?.items)
      if (!count) throw new Error(t('customer:order.empty'))
      const r = await Public.placeOrder({
        channel: 'dine_in', table_no: tableNo, note: cart.note,
        items: Object.entries(cart.lines).map(([id, qty]) => ({ menu_id: Number(id), qty })),
      })
      saveToken(r.order_id, r.guest_token)
      cart.clear()
      nav(`/order/track/${r.order_id}`)
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : t('customer:order.couldNot'))
    } finally { setBusy(false) }
  }

  const noTable = !tableNo ? (token && tq.isLoading ? t('customer:order.finding') : token ? t('customer:order.unknown') : t('customer:order.openFromQr')) : null

  return (
    <div className="customer"><div className="c-wrap">
      <MenuBrowser
        cart={cart}
        place={{
          icon: <Armchair />,
          label: tableLabel ? `${tableLabel} · ${tab.data?.session ? money(tab.data.session.total) : t('customer:order.tab')}` : t('customer:menu.welcome'),
          onClick: tableLabel ? () => setTabOpen(true) : undefined,
          ariaLabel: t('customer:order.tabAria'),
        }}
        service={{ icon: <UtensilsCrossed />, text: tableLabel ?? t('common:channel.dine_in') }}
        track={{ label: t('customer:order.tabAria'), onClick: () => setTabOpen(true) }}
        headerExtra={tableLabel ? <button className="c-round" onClick={() => void callWaiter()} aria-label={t('customer:tab.call')} title={t('customer:tab.call')}><BellRing /></button> : undefined}
        cartAction={{ label: tableNo ? t('customer:order.placeFor', { n: tableNo }) : t('customer:order.place'), onClick: place, busy, error, disabledReason: noTable }}
      />
      {tabOpen && <TabSheet token={tabToken} label={tableLabel ?? ''} onClose={() => setTabOpen(false)} />}
    </div></div>
  )
}
