import { useState } from 'react'
import type { ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Bell, Bot, ChefHat, ChevronsUpDown, Globe, LayoutDashboard, LogOut, Menu, Package, PanelLeft, QrCode, BarChart3, Receipt, Settings, BookOpen, Layers, ScrollText, Store, ConciergeBell, Truck, ClipboardList, ClipboardCheck } from 'lucide-react'
import { Admin, Kitchen, Public, Reports } from '../../api'
import { useAuth } from '../../auth'
import { greeting } from '../../lib/format'
import { Avatar, Popover } from '../ui'

const TITLES: Record<string, string> = { '/manage': 'Manager Dashboard', '/manage/orders': 'Orders', '/manage/menu': 'Menu', '/manage/ingredients': 'Inventory', '/manage/batches': 'Batches & waste', '/manage/movements': 'Stock movements', '/manage/reports': 'Reports', '/manage/tables': 'Dine-in / QR tables', '/manage/assistant': 'Cafe Assistant', '/manage/settings': 'Settings', '/manage/sessions': 'Tables & bills', '/manage/suppliers': 'Suppliers', '/manage/purchase-orders': 'Purchase orders', '/manage/stock-counts': 'Stock counts', '/kitchen': 'Kitchen Dashboard' }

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
  const cafe = settings.data?.name ?? 'Cafe'

  const sections: { label: string; items: Item[] }[] = isManager ? [
    { label: 'Overview', items: [{ to: '/manage', icon: LayoutDashboard, t: 'Dashboard', end: true }, { to: '/manage/reports', icon: BarChart3, t: 'Reports' }, { to: '/manage/assistant', icon: Bot, t: 'Cafe Assistant' }] },
    { label: 'Operations', items: [{ to: '/manage/orders', icon: Receipt, t: 'Orders', badge: active }, { to: '/manage/sessions', icon: ConciergeBell, t: 'Tables & bills', badge: sessN },
      { to: '/manage/menu', icon: BookOpen, t: 'Menu' }, { to: '/kitchen', icon: ChefHat, t: 'Kitchen' }] },
    { label: 'Stock', items: [{ to: '/manage/ingredients', icon: Package, t: 'Inventory', badge: lowN }, { to: '/manage/batches', icon: Layers, t: 'Batches & waste' }, { to: '/manage/movements', icon: ScrollText, t: 'Movements' }, { to: '/manage/suppliers', icon: Truck, t: 'Suppliers' }, { to: '/manage/purchase-orders', icon: ClipboardList, t: 'Purchase orders' }, { to: '/manage/stock-counts', icon: ClipboardCheck, t: 'Stock counts' }] },
    { label: 'Channels', items: [{ to: '/manage/tables', icon: QrCode, t: 'Dine-in / QR tables' }, { to: '/online', icon: Globe, t: 'Online orders' }, { to: '/manage/settings', icon: Settings, t: 'Settings' }] },
  ] : [{ label: 'Operations', items: [{ to: '/kitchen', icon: ChefHat, t: 'Kitchen', badge: active }] }]

  const doLogout = () => void logout().then(() => nav('/login'))
  const title = TITLES[loc.pathname] ?? 'Dashboard'
  return (
    <div className={`app${collapsed ? ' collapsed' : ''}${open ? ' open' : ''}`}>
      {open && <div className="overlay" style={{ zIndex: 80 }} onClick={() => setOpen(false)} />}
      <nav className="side" aria-label="Main" onClick={() => setOpen(false)}>
        <div className="brand">
          <div className="logo"><Store /></div><b>{cafe}</b>
          <button className="collapse-btn" onClick={e => { e.stopPropagation(); toggle() }} aria-label="Collapse sidebar"><PanelLeft /></button>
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
        <Popover up trigger={(_, t) => (
          <button className="user-card" onClick={e => { e.stopPropagation(); t() }}>
            <Avatar name={user?.name} />
            <div className="txt"><b>{user?.name}</b><small>{user?.role === 'manager' ? 'Owner' : 'Kitchen'}</small></div><ChevronsUpDown />
          </button>
        )}>
          {close => <button className="red" onClick={() => { close(); doLogout() }}><LogOut />Logout</button>}
        </Popover>
      </nav>
      <div className="main">
        <header className="top">
          <button className="icon-btn menu-btn" onClick={() => setOpen(true)} aria-label="Menu"><Menu /></button>
          <h2>{title}</h2><div className="spacer" />
          <span className="greet">{greeting()}, {user?.name}</span>
          <Popover trigger={(_, t) => <button className="icon-btn" onClick={t} aria-label="Notifications"><Bell />{(lowN > 0 || active > 0) && <span className="dot-red" />}</button>}>
            {close => <>
              <div className="ph">Notifications</div>
              {active > 0 && <button onClick={() => { close(); nav('/kitchen') }}><ChefHat />{active} active order{active > 1 ? 's' : ''} in the kitchen</button>}
              {lowN > 0 && <button onClick={() => { close(); nav('/manage/ingredients') }}><Package />{lowN} ingredients low in stock</button>}
              {!active && !lowN && <div style={{ padding: '8px 12px', color: 'var(--text-2)' }}>You are all caught up.</div>}
            </>}
          </Popover>
        </header>
        <div className={`content${flush ? ' flush' : ''}`} key={loc.pathname}>{children}</div>
      </div>
    </div>
  )
}
