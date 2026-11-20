import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Public } from '../../api'
import { ApiError } from '../../api'
import { MenuBrowser, useMenu, cartTotals } from '../../components/menu/MenuBrowser'
import { useCart } from '../../components/menu/useCart'
import { saveToken } from '../../lib/orderTokens'
import CustomerTop from '../../components/menu/CustomerTop'
import TabSheet, { useTab } from './TabSheet'
import { ReceiptText } from 'lucide-react'
import { money } from '../../lib/format'

export default function OrderPage() {
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const token = sp.get('t')
  const tableParam = Number(sp.get('table'))
  const tq = useQuery({ queryKey: ['table', token], queryFn: () => Public.table(token!), enabled: !!token, retry: false })
  const tableNo = token ? tq.data?.table_no : tableParam > 0 ? tableParam : undefined
  const tableLabel = token ? tq.data?.label : tableNo ? `Table ${tableNo}` : undefined
  const [tabOpen, setTabOpen] = useState(false)
  useEffect(() => { if (token && tableNo) { try { localStorage.setItem(`table-token:${tableNo}`, token) } catch { /* ignore */ } } }, [token, tableNo])
  const tabToken = token ?? (tableNo ? (() => { try { return localStorage.getItem(`table-token:${tableNo}`) } catch { return null } })() : null)
  const tab = useTab(tabToken)
  const cart = useCart('dine_in')
  const menu = useMenu()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const settings = useQuery({ queryKey: ['settings'], queryFn: Public.settings, retry: false })

  const place = async () => {
    if (!tableNo) return
    setBusy(true); setError(null)
    try {
      const { count } = cartTotals(cart, menu.data?.items)
      if (!count) throw new Error('Your order is empty')
      const r = await Public.placeOrder({
        channel: 'dine_in', table_no: tableNo, note: cart.note,
        items: Object.entries(cart.lines).map(([id, qty]) => ({ menu_id: Number(id), qty })),
      })
      saveToken(r.order_id, r.guest_token)
      cart.clear()
      nav(`/order/track/${r.order_id}`)
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : 'Could not place the order')
    } finally { setBusy(false) }
  }

  const noTable = !tableNo ? (token && tq.isLoading ? 'Finding your table' : token ? 'This QR code is not recognised. Ask staff.' : 'Open this page from the QR code on your table.') : null

  return (
    <div className="customer"><div className="c-wrap">
      <MenuBrowser
        cart={cart}
        header={<CustomerTop name={settings.data?.name} right={tableLabel ? <button className="table-pill tab-btn" onClick={() => setTabOpen(true)} aria-label="Your table"><ReceiptText />{tableLabel}{tab.data?.session ? ` · ${money(tab.data.session.total)}` : ' · Your tab'}</button> : undefined} />}
        cartAction={{ label: tableNo ? `Place order for table ${tableNo}` : 'Place order', onClick: place, busy, error, disabledReason: noTable }}
      />
      {tabOpen && <TabSheet token={tabToken} label={tableLabel ?? ''} onClose={() => setTabOpen(false)} />}
    </div></div>
  )
}
