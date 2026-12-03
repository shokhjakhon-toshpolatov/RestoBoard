import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Bell, Bot, ChefHat, ChevronsUpDown, LayoutDashboard, LogOut, Menu, MessagesSquare, Package, Users, PanelLeft, X, BarChart3, Receipt, Settings, BookOpen, Store, Truck, Wallet } from 'lucide-react'
import { Admin, Interactions, Kitchen, Public, Reports, Staff } from '../../api'
import { useAuth } from '../../auth'
import { greeting } from '../../lib/format'
import { t, usePageTitle } from '../../i18n'
import LangSwitcher from '../../i18n/LangSwitcher'
import { Avatar, Popover } from '../ui'
import { ThemeMenu, ThemeOptions } from '../../theme/ThemeToggle'

/** Top-bar title per path: the sidebar section; the tab strip under it names the page. */
const TITLES: Record<string, string> = {
  '/manage': 'titles.dashboard', '/manage/assistant': 'nav.assistant', '/manage/reports': 'nav.reports',
  '/manage/orders': 'nav.orders', '/manage/sessions': 'nav.orders', '/manage/menu': 'nav.menu', '/manage/promos': 'nav.menu', '/manage/interactions': 'nav.interactions', '/manage/staff': 'nav.staff', '/kitchen/stock': 'nav.stockView', '/manage/interactions/chats': 'nav.interactions',
  '/manage/ingredients': 'nav.inventory', '/manage/batches': 'nav.inventory', '/manage/movements': 'nav.inventory', '/manage/stock-counts': 'nav.inventory',
  '/manage/purchase-orders': 'nav.purchaseOrders', '/manage/suppliers': 'nav.purchaseOrders',
  '/manage/finance': 'nav.finance', '/manage/finance/expenses': 'nav.finance', '/manage/finance/cashup': 'nav.finance', '/manage/finance/budgets': 'nav.finance',
  '/manage/settings': 'nav.settings', '/manage/tables': 'nav.settings', '/kitchen': 'titles.kitchen',
}

/** also: other paths that belong to this entry (its hub tabs), so it stays highlighted on them. */
const DRAWER_MQ = '(max-width: 860px)'   // keep in sync with the @media in styles/app.css

interface Item { to: string; icon: typeof Menu; t: string; end?: boolean; badge?: number; also?: string[] }

export default function AppShell({ children, defaultCollapsed = false, flush = false }: { children: ReactNode; defaultCollapsed?: boolean; flush?: boolean }) {
  const { user, logout } = useAuth()
  const nav = useNavigate()
  const loc = useLocation()
  const isManager = user?.role === 'manager'
  const [collapsed, setCollapsed] = useState(() => { try { const v = localStorage.getItem('side-collapsed'); return v === null ? defaultCollapsed : v === '1' } catch { return defaultCollapsed } })
  const [open, setOpen] = useState(false)
  // phones/tablets: the sidebar is a slide-in drawer, so it is never the narrow icon rail and its button closes it
  const [drawer, setDrawer] = useState(() => window.matchMedia(DRAWER_MQ).matches)
  useEffect(() => {
    const mq = window.matchMedia(DRAWER_MQ); const on = () => { setDrawer(mq.matches); if (!mq.matches) setOpen(false) }
    mq.addEventListener('change', on); return () => mq.removeEventListener('change', on)
  }, [])
  const settings = useQuery({ queryKey: ['settings'], queryFn: Public.settings, retry: false })
  const low = useQuery({ queryKey: ['low'], queryFn: Reports.lowStock, enabled: isManager, refetchInterval: 30000 })
  const board = useQuery({ queryKey: ['kitchen'], queryFn: Kitchen.queue, refetchInterval: 5000 })
  const active = board.data ? board.data.pending.length + board.data.queue.length + board.data.preparing.length : 0
  const sess = useQuery({ queryKey: ['sessions', 'active'], queryFn: () => Admin.sessions('active'), enabled: isManager, refetchInterval: 10000 })
  const inter = useQuery({ queryKey: ['interactions-summary'], queryFn: Interactions.summary, enabled: isManager, refetchInterval: 15000 })
  const staffQ = useQuery({ queryKey: ['staff-pending'], queryFn: Staff.pending, enabled: isManager, refetchInterval: 15000 })
  const kstock = useQuery({ queryKey: ['kitchen-stock'], queryFn: Kitchen.stock, enabled: !isManager, refetchInterval: 30000 })    // a chef's own read-only stock view
  const lowN = low.data?.length ?? 0
  const sessN = sess.data?.length ?? 0
  const toggle = () => setCollapsed(c => { try { localStorage.setItem('side-collapsed', c ? '0' : '1') } catch { /* ignore */ } return !c })
  const cafe = settings.data?.name ?? t('common:app.name')

  const sections: { label: string; items: Item[] }[] = isManager ? [
    { label: t('shell:nav.overview'), items: [{ to: '/manage', icon: LayoutDashboard, t: t('shell:nav.dashboard'), end: true }, { to: '/manage/assistant', icon: Bot, t: t('shell:nav.assistant') }] },
    { label: t('shell:nav.operations'), items: [
      { to: '/manage/orders', icon: Receipt, t: t('shell:nav.orders'), badge: active + sessN, also: ['/manage/sessions'] },
      { to: '/kitchen', icon: ChefHat, t: t('shell:nav.kitchen') },
      { to: '/manage/interactions', icon: MessagesSquare, t: t('shell:nav.interactions'), badge: inter.data?.open, also: ['/manage/interactions/chats'] },
      { to: '/manage/menu', icon: BookOpen, t: t('shell:nav.menu'), also: ['/manage/promos'] }] },
    { label: t('shell:nav.stock'), items: [
      { to: '/manage/ingredients', icon: Package, t: t('shell:nav.inventory'), badge: lowN, also: ['/manage/batches', '/manage/movements', '/manage/stock-counts'] },
      { to: '/manage/purchase-orders', icon: Truck, t: t('shell:nav.purchaseOrders'), also: ['/manage/suppliers'] }] },
    { label: t('shell:nav.money'), items: [
      { to: '/manage/finance', icon: Wallet, t: t('shell:nav.finance') },
      { to: '/manage/reports', icon: BarChart3, t: t('shell:nav.reports') }] },
    { label: t('shell:nav.setup'), items: [
      { to: '/manage/staff', icon: Users, t: t('shell:nav.staff'), badge: staffQ.data?.pending },
      { to: '/manage/settings', icon: Settings, t: t('shell:nav.settings'), also: ['/manage/tables'] }] },
  ] : [{ label: t('shell:nav.operations'), items: [
    { to: '/kitchen', icon: ChefHat, t: t('shell:nav.kitchen'), badge: active },
    { to: '/kitchen/stock', icon: Package, t: t('shell:nav.stockView'), badge: kstock.data?.ingredients.filter(i => i.is_low).length }] }]

  const doLogout = () => void logout().then(() => nav('/login'))
  const title = t(`shell:${TITLES[loc.pathname] ?? 'nav.dashboard'}`)
  usePageTitle(title, cafe)
  return (
    <div className={`app${collapsed && !drawer ? ' collapsed' : ''}${open ? ' open' : ''}`}>
      {open && <div className="overlay" style={{ zIndex: 80 }} onClick={() => setOpen(false)} />}
      <nav className="side" aria-label={t('shell:nav.main')} onClick={() => setOpen(false)}>
        <div className="brand">
          <div className="logo"><Store /></div><b>{cafe}</b>
          {drawer
            ? <button className="collapse-btn" onClick={() => setOpen(false)} aria-label={t('common:actions.close')}><X /></button>
            : <button className="collapse-btn" onClick={e => { e.stopPropagation(); toggle() }} aria-label={t('shell:nav.collapse')}><PanelLeft /></button>}
        </div>
        <div className="nav-groups">
          {sections.map(sec => (
            <div key={sec.label} className="nav-group">
              <div className="nav-sec">{sec.label}</div>
              {sec.items.map(i => (
                <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => `nav${isActive || i.also?.includes(loc.pathname) ? ' active' : ''}`} title={i.t}>
                  <i.icon /><span className="t">{i.t}</span>{!!i.badge && <span className="badge-n">{i.badge}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </div>
        <Popover up trigger={(_, tg) => (
          <button className="user-card" onClick={e => { e.stopPropagation(); tg() }}>
            <Avatar name={user?.name} />
            <div className="txt"><b>{user?.name}</b><small>{user?.role === 'manager' ? t('shell:role.manager') : t('shell:role.kitchen')}</small></div><ChevronsUpDown />
          </button>
        )}>
          {close => <><ThemeOptions onDone={close} /><button className="red" onClick={() => { close(); doLogout() }}><LogOut />{t('shell:logout')}</button></>}
        </Popover>
      </nav>
      <div className="main">
        <header className="top">
          <button className="icon-btn menu-btn" onClick={() => setOpen(true)} aria-label={t('shell:menuBtn')}><Menu /></button>
          <h1>{title}</h1>
          <div className="spacer" />
          <div className="top-end">
          <span className="greet">{t('shell:greet', { greeting: greeting(), name: user?.name })}</span>
          <LangSwitcher />
          <ThemeMenu />
          <Popover trigger={(_, tg) => <button className="icon-btn" onClick={tg} aria-label={t('shell:notifications.title')}><Bell />{(lowN > 0 || active > 0) && <span className="dot-red" />}</button>}>
            {close => <>
              <div className="ph">{t('shell:notifications.title')}</div>
              {active > 0 && <button onClick={() => { close(); nav('/kitchen') }}><ChefHat />{t('shell:notifications.activeOrders', { count: active })}</button>}
              {lowN > 0 && <button onClick={() => { close(); nav('/manage/ingredients') }}><Package />{t('shell:notifications.lowStock', { count: lowN })}</button>}
              {!active && !lowN && <div style={{ padding: '8px 12px', color: 'var(--text-2)' }}>{t('shell:notifications.caughtUp')}</div>}
            </>}
          </Popover>
          </div>
        </header>
        <div className={`content${flush ? ' flush' : ''}`} key={loc.pathname}>{children}</div>
      </div>
    </div>
  )
}
