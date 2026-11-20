import { Link } from 'react-router-dom'
import { ChevronRight, ChefHat, LayoutDashboard, ShoppingBag, Smartphone, Store } from 'lucide-react'

const rows = [
  { to: '/online', icon: ShoppingBag, t: 'Online ordering', d: 'Pickup or delivery for customers' },
  { to: '/order?table=1', icon: Smartphone, t: 'Table demo: Table 1', d: 'What a guest sees after scanning the table QR code' },
  { to: '/kitchen', icon: ChefHat, t: 'Kitchen board', d: 'Staff sign-in required' },
  { to: '/manage', icon: LayoutDashboard, t: 'Manager dashboard', d: 'Orders, menu, stock and reports. Staff sign-in required' },
]
export default function Home() {
  return (
    <div className="center-page">
      <div className="card entry-card">
        <div className="logo" style={{ width: 48, height: 48 }}><Store /></div>
        <h1 style={{ fontSize: 24, fontWeight: 700, marginTop: 16 }}>Cafe order and stock management</h1>
        <p className="muted" style={{ marginTop: 4 }}>Choose where you want to go.</p>
        <div className="entry-list">
          {rows.map(r => (
            <Link key={r.to} to={r.to}><div className="tile"><r.icon /></div><div><b>{r.t}</b><div className="d">{r.d}</div></div><span className="spacer" /><ChevronRight size={18} color="var(--text-3)" /></Link>
          ))}
        </div>
        <p className="hint" style={{ marginTop: 18 }}><Link to="/login">Staff login</Link></p>
      </div>
    </div>
  )
}
