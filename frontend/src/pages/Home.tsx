import { Link } from 'react-router-dom'
import { ThemeIconToggle } from '../theme/ThemeToggle'
import { t, usePageTitle } from '../i18n'
import LangSwitcher from '../i18n/LangSwitcher'
import BrandMark from '../components/BrandMark'
import { ChevronRight, ChefHat, LayoutDashboard, ShoppingBag, Smartphone } from 'lucide-react'

const rows = () => [
  { to: '/online', icon: ShoppingBag, t: t('shell:home.online'), d: t('shell:home.onlineD') },
  { to: '/order?table=1', icon: Smartphone, t: t('shell:home.table'), d: t('shell:home.tableD') },
  { to: '/kitchen', icon: ChefHat, t: t('shell:home.kitchen'), d: t('shell:home.kitchenD') },
  { to: '/manage', icon: LayoutDashboard, t: t('shell:home.manage'), d: t('shell:home.manageD') },
]
export default function Home() {
  usePageTitle(t('common:app.title'), '')
  return (
    <div className="center-page">
      <div className="theme-float" style={{ display: 'flex', gap: 8 }}><LangSwitcher /><ThemeIconToggle /></div>
      <div className="card entry-card">
        <div className="logo" style={{ width: 48, height: 48 }}><BrandMark size={26} /></div>
        <h1 style={{ fontSize: 24, fontWeight: 700, marginTop: 16 }}>{t('common:app.title')}</h1>
        <p className="muted" style={{ marginTop: 4 }}>{t('shell:home.choose')}</p>
        <div className="entry-list">
          {rows().map(r => (
            <Link key={r.to} to={r.to}><div className="tile"><r.icon /></div><div><b>{r.t}</b><div className="d">{r.d}</div></div><span className="spacer" /><ChevronRight size={18} color="var(--text-3)" /></Link>
          ))}
        </div>
        <p className="hint" style={{ marginTop: 18 }}><Link to="/login">{t('shell:home.staffLogin')}</Link></p>
      </div>
    </div>
  )
}
