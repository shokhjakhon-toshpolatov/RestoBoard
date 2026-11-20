import { useState } from 'react'
import type { ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Bell, Bot, ChefHat, ChevronsUpDown, Globe, LayoutDashboard, LogOut, Menu, Package, PanelLeft, QrCode, BarChart3, Receipt, Settings, BookOpen, Layers, ScrollText, Store, ConciergeBell, Truck, ClipboardList, ClipboardCheck } from 'lucide-react'
import { Admin, Kitchen, Public, Reports } from '../../api'
import { useAuth } from '../../auth'
import { greeting } from '../../lib/format'
import { t, usePageTitle } from '../../i18n'
import LangSwitcher from '../../i18n/LangSwitcher'
import { Avatar, Popover } from '../ui'
import { ThemeMenu, ThemeOptions } from '../../theme/ThemeToggle'

const TITLES: Record<string, string> = { '/manage': 'titles.dashboard', '/manage/orders': 'nav.orders', '/manage/menu': 'nav.menu', '/manage/ingredients': 'nav.inventory', '/manage/batches': 'nav.batches', '/manage/movements': 'titles.movements', '/manage/reports': 'nav.reports', '/manage/tables': 'titles.tables', '/manage/assistant': 'nav.assistant', '/manage/settings': 'nav.settings', '/manage/sessions': 'nav.sessions', '/manage/suppliers': 'nav.suppliers', '/manage/purchase-orders': 'nav.purchaseOrders', '/manage/stock-counts': 'nav.stockCounts', '/kitchen': 'titles.kitchen' }

interface Item { to: string; icon: typeof Menu; t: string; end?: boolean; badge?: number; manager?: boolean }

export default function AppShell({ children, defaultCollapsed = false, flush = false }: { children: ReactNode; defaultCollapsed?: boolean; flush?: boolean }) {
  const { user, logout } = useAuth()
  const nav = useNavigate()
  const loc = useLocation()
  const isManager = user?.role === 'manager'
  const [collapsed, setCollapsed] = useState(() => { try { const v = localStorage.getItem('side-collapsed'); return v === null ? defaultCollapsed : v === '1' } catch { return defaultCollapsed } })
  const [open, setOpen] = useState(false)
  const settings = useQuery({ queryKey: ['settings'], queryFn: Public.settings, retry: false })
  const low = useQuery({ queryKey: ['low'], queryFn: Reports.lowStock, enabled: isManager, refetchInterval: 30000 })
  const board = useQuery({ queryKey: ['kitchen'], queryFn: Kitchen.queue, refetchInterval: 5000 })
  const active = board.data ? board.data.pending.length + board.data.queue.length + board.data.preparing.length : 0
  const sess = useQuery({ queryKey: ['sessions', 'active'], queryFn: () => Admin.sessions('active'), enabled: isManager, refetchInterval: 10000 })
  const lowN = low.data?.length ?? 0
  const sessN = sess.data?.length ?? 0
  const toggle = () => setCollapsed(c => { try { localStorage.setItem('side-collapsed', c ? '0' : '1') } catch { /* ignore */ } return !c })
  const cafe = settings.data?.name ?? t('common:app.name')

  const sections: { label: string; items: Item[] }[] = isManager ? [
    { label: t('shell:nav.overview'), items: [{ to: '/manage', icon: LayoutDashboard, t: t('shell:nav.dashboard'), end: true }, { to: '/manage/reports', icon: BarChart3, t: t('shell:nav.reports') }, { to: '/manage/assistant', icon: Bot, t: t('shell:nav.assistant') }] },
    { label: t('shell:nav.operations'), items: [{ to: '/manage/orders', icon: Receipt, t: t('shell:nav.orders'), badge: active }, { to: '/manage/sessions', icon: ConciergeBell, t: t('shell:nav.sessions'), badge: sessN },
      { to: '/manage/menu', icon: BookOpen, t: t('shell:nav.menu') }, { to: '/kitchen', icon: ChefHat, t: t('shell:nav.kitchen') }] },
    { label: t('shell:nav.stock'), items: [{ to: '/manage/ingredients', icon: Package, t: t('shell:nav.inventory'), badge: lowN }, { to: '/manage/batches', icon: Layers, t: t('shell:nav.batches') }, { to: '/manage/movements', icon: ScrollText, t: t('shell:nav.movements') }, { to: '/manage/suppliers', icon: Truck, t: t('shell:nav.suppliers') }, { to: '/manage/purchase-orders', icon: ClipboardList, t: t('shell:nav.purchaseOrders') }, { to: '/manage/stock-counts', icon: ClipboardCheck, t: t('shell:nav.stockCounts') }] },
    { label: t('shell:nav.channels'), items: [{ to: '/manage/tables', icon: QrCode, t: t('shell:nav.tables') }, { to: '/online', icon: Globe, t: t('shell:nav.online') }, { to: '/manage/settings', icon: Settings, t: t('shell:nav.settings') }] },
  ] : [{ label: t('shell:nav.operations'), items: [{ to: '/kitchen', icon: ChefHat, t: t('shell:nav.kitchen'), badge: active }] }]

  const doLogout = () => void logout().then(() => nav('/login'))
  const title = t(`shell:${TITLES[loc.pathname] ?? 'nav.dashboard'}`)
  usePageTitle(title, cafe)
  return (
    <div className={`app${collapsed ? ' collapsed' : ''}${open ? ' open' : ''}`}>
      {open && <div className="overlay" style={{ zIndex: 80 }} onClick={() => setOpen(false)} />}
      <nav className="side" aria-label={t('shell:nav.main')} onClick={() => setOpen(false)}>
        <div className="brand">
          <div className="logo"><Store /></div><b>{cafe}</b>
          <button className="collapse-btn" onClick={e => { e.stopPropagation(); toggle() }} aria-label={t('shell:nav.collapse')}><PanelLeft /></button>
        </div>
        <div className="nav-groups">
          {sections.map(sec => (
            <div key={sec.label} className="nav-group">
              <div className="nav-sec">{sec.label}</div>
              {sec.items.map(i => (
                <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => `nav${isActive ? ' active' : ''}`} title={i.t}>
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
          <h2>{title}</h2><div className="spacer" />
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
        </header>
        <div className={`content${flush ? ' flush' : ''}`} key={loc.pathname}>{children}</div>
      </div>
    </div>
  )
}
