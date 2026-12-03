import { Suspense } from 'react'
import type { ReactNode } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { Admin, Interactions, Reports } from '../../api'
import { t, useLang } from '../../i18n'

interface Tab { to: string; label: string; badge?: number }

/**
 * One sidebar entry, several pages: a tab strip above the page that is open. Every page keeps its own URL,
 * so links and bookmarks to e.g. /manage/batches still work.
 */
function Hub({ tabs, label, extra }: { tabs: Tab[]; label: string; extra?: ReactNode }) {
  return (
    <>
      <nav className="hub-tabs" aria-label={label}>
        {tabs.map(x => (
          <NavLink key={x.to} to={x.to} end className={({ isActive }) => `hub-tab${isActive ? ' on' : ''}`}>
            {x.label}{!!x.badge && <span className="badge-n">{x.badge}</span>}
          </NavLink>
        ))}
        {extra && <><span className="spacer" />{extra}</>}
      </nav>
      <Suspense fallback={<div className="content-loading" aria-busy="true" />}><Outlet /></Suspense>
    </>
  )
}

export function OrdersHub() {
  useLang()
  const sess = useQuery({ queryKey: ['sessions', 'active'], queryFn: () => Admin.sessions('active'), refetchInterval: 10000 })
  return <Hub label={t('shell:nav.orders')} tabs={[
    { to: '/manage/orders', label: t('shell:tabs.allOrders') },
    { to: '/manage/sessions', label: t('shell:nav.sessions'), badge: sess.data?.length },
  ]} />
}

export function InteractionsHub() {
  useLang()
  const s = useQuery({ queryKey: ['interactions-summary'], queryFn: Interactions.summary, refetchInterval: 15000 })
  return <Hub label={t('shell:nav.interactions')} tabs={[
    { to: '/manage/interactions', label: t('shell:nav.complaints'), badge: s.data?.open },
    { to: '/manage/interactions/chats', label: t('shell:nav.chatArchive') },
  ]} />
}

export function MenuHub() {
  useLang()
  return <Hub label={t('shell:nav.menu')} tabs={[
    { to: '/manage/menu', label: t('shell:tabs.dishes') },
    { to: '/manage/promos', label: t('shell:nav.promos') },
  ]} />
}

export function InventoryHub() {
  useLang()
  const low = useQuery({ queryKey: ['low'], queryFn: Reports.lowStock, refetchInterval: 30000 })
  return <Hub label={t('shell:nav.inventory')} tabs={[
    { to: '/manage/ingredients', label: t('shell:nav.inventory'), badge: low.data?.length },
    { to: '/manage/batches', label: t('shell:nav.batches') },
    { to: '/manage/movements', label: t('shell:nav.movements') },
    { to: '/manage/stock-counts', label: t('shell:nav.stockCounts') },
  ]} />
}

export function PurchasingHub() {
  useLang()
  return <Hub label={t('shell:nav.purchaseOrders')} tabs={[
    { to: '/manage/purchase-orders', label: t('shell:tabs.purchaseOrders') },
    { to: '/manage/suppliers', label: t('shell:nav.suppliers') },
  ]} />
}

export function FinanceHub() {
  useLang()
  return <Hub label={t('shell:nav.finance')} tabs={[
    { to: '/manage/finance', label: t('shell:tabs.financeOverview') },
    { to: '/manage/finance/expenses', label: t('shell:tabs.expenses') },
    { to: '/manage/finance/cashup', label: t('shell:tabs.cashup') },
    { to: '/manage/finance/budgets', label: t('shell:tabs.budgets') },
  ]} />
}

export function SettingsHub() {
  useLang()
  return <Hub label={t('shell:nav.settings')} tabs={[
    { to: '/manage/settings', label: t('shell:tabs.general') },
    { to: '/manage/tables', label: t('shell:nav.tables') },
  ]} extra={<a className="hub-link" href="/online" target="_blank" rel="noreferrer">{t('shell:nav.online')}<ExternalLink /></a>} />
}
