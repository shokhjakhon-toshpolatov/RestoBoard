import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Check, X } from 'lucide-react'
import { Admin } from '../api'
import { IconButton } from './ui'
import { t } from '../i18n'

const KEY = 'setup-dismissed'

/** First-run guide for a new cafe: shows the order things have to be set up in, hides itself when done or dismissed. */
export default function SetupChecklist() {
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(KEY) === '1' } catch { return false } })
  const cats = useQuery({ queryKey: ['admin-cats'], queryFn: Admin.categories, enabled: !hidden })
  const ings = useQuery({ queryKey: ['admin-ings'], queryFn: Admin.ingredients, enabled: !hidden })
  const menu = useQuery({ queryKey: ['admin-menu'], queryFn: Admin.menu, enabled: !hidden })
  const tables = useQuery({ queryKey: ['admin-tables'], queryFn: Admin.tables, enabled: !hidden })
  if (hidden || !cats.data || !ings.data || !menu.data || !tables.data) return null

  const steps = [
    { done: cats.data.length > 0, to: '/manage/menu', title: t('dashboard:setup.cats'), body: t('dashboard:setup.catsBody') },
    { done: ings.data.length > 0, to: '/manage/ingredients', title: t('dashboard:setup.ings'), body: t('dashboard:setup.ingsBody') },
    { done: menu.data.length > 0 && menu.data.every(d => (d.recipe?.length ?? 0) > 0), to: '/manage/menu', title: t('dashboard:setup.dishes'), body: t('dashboard:setup.dishesBody') },
    { done: ings.data.some(i => Number(i.on_hand) > 0), to: '/manage/batches', title: t('dashboard:setup.stock'), body: t('dashboard:setup.stockBody') },
    { done: tables.data.length > 0, to: '/manage/tables', title: t('dashboard:setup.tables'), body: t('dashboard:setup.tablesBody') },
  ]
  const n = steps.filter(s => s.done).length
  if (n === steps.length) return null
  const next = steps.findIndex(s => !s.done)
  const dismiss = () => { setHidden(true); try { localStorage.setItem(KEY, '1') } catch { /* ignore */ } }
  return (
    <section className="setup" aria-label={t('dashboard:setup.title')}>
      <header>
        <div><h2>{t('dashboard:setup.title')}</h2><span>{t('dashboard:setup.progress', { done: n, total: steps.length })}</span></div>
        <IconButton className="sm flat" onClick={dismiss} aria-label={t('dashboard:setup.hide')}><X /></IconButton>
      </header>
      <div className="setup-bar" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={n}><i style={{ width: `${(n / steps.length) * 100}%` }} /></div>
      <ol>
        {steps.map((s, i) => (
          <li key={i} className={`${s.done ? 'done' : ''}${i === next ? ' next' : ''}`}>
            <span className="dot">{s.done ? <Check /> : i + 1}</span>
            <div><b>{s.title}</b><span>{s.body}</span></div>
            {!s.done && <Link to={s.to} className={`btn btn-sm${i === next ? ' btn-primary' : ''}`}>{t('dashboard:setup.go')}<ArrowRight /></Link>}
          </li>
        ))}
      </ol>
    </section>
  )
}
