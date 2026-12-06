import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Auth, Public } from '../../api'
import type { Order } from '../../api'
import { useAuth } from '../../auth'
import { dateTime, money, statusLabel } from '../../lib/format'
import { t, usePageTitle } from '../../i18n'
import { saveToken } from '../../lib/orderTokens'
import { ArrowLeft, Repeat } from 'lucide-react'
import { Button, EmptyState, useToast, Field, Input, Pill, Skeleton, statusTone } from '../../components/ui'
import CustomerTop from '../../components/menu/CustomerTop'

export default function Account() {
  const { user, refresh, logout } = useAuth()
  const [reg, setReg] = useState(false)
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [pw, setPw] = useState('')
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const nav = useNavigate(); const toast = useToast()
  // the shop sends guests here with ?next=…; once signed in, take them straight back
  const raw = useSearchParams()[0].get('next')
  const next = raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : null
  useEffect(() => { if (user && next) nav(next, { replace: true }) }, [user, next]) // eslint-disable-line react-hooks/exhaustive-deps
  const [again, setAgain] = useState<number | null>(null)
  const orderAgain = async (o: Order) => {
    setAgain(o.id)
    try {
      const r = await Auth.reorder(o.id, (o as Order & { guest_token?: string }).guest_token)
      const lines: Record<number, number> = {}
      for (const i of r.items) lines[i.menu_id] = i.qty
      if (!r.items.length) { toast(t('customer:account.noneAvailable'), 'error'); return }
      try { localStorage.setItem('cart:online', JSON.stringify({ lines, note: '' })) } catch { /* ignore */ }
      if (r.unavailable.length) toast(t('customer:account.unavailable', { names: r.unavailable.map(u => u.name).join(', ') }), 'warning')
      nav('/online')
    } catch (e) { toast((e as Error).message, 'error') } finally { setAgain(null) }
  }
  usePageTitle(user ? t('customer:account.myOrders') : t('customer:account.signIn'))
  const orders = useQuery({ queryKey: ['my-orders', user?.id], queryFn: Auth.myOrders, enabled: user?.role === 'customer' })
  useQuery({ queryKey: ['settings'], queryFn: Public.settings, retry: false })

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('')
    try { if (reg) await Auth.register(name, email, pw); else await Auth.login(email, pw); refresh() }
    catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }

  return (
    <div className="customer"><div className="c-wrap" style={{ paddingBottom: 40 }}>
      <CustomerTop right={<Link to="/online" className="btn btn-sm"><ArrowLeft />{t('common:actions.menu')}</Link>} />
      {user ? (
        <>
          <h1 className="c-title">{t('customer:account.myOrders')}</h1>
          <div className="row" style={{ padding: '4px 16px 0' }}><span className="muted">{user.name}</span><Button size="sm" onClick={() => void logout()}>{t('customer:account.signOut')}</Button></div>
          {orders.isLoading && <div className="c-pad"><Skeleton h={80} /></div>}
          {orders.error && <p className="err-text c-pad">{orders.error.message}</p>}
          {(orders.data?.length === 0 || user.role !== 'customer') && <EmptyState text={t('customer:account.none')} />}
          <ul className="dishes c-pad">
            {orders.data?.map((o: Order) => (
              <li key={o.id} className="dish" style={{ alignItems: 'center' }}>
                <div className="body">
                  <div className="row"><b>{t('customer:account.order', { id: o.id })}</b><Pill tone={statusTone(o.status)}>{statusLabel(o.status)}</Pill></div>
                  <p>{o.items.map(i => `${i.qty} × ${i.name}`).join(', ')}</p>
                  <div className="foot"><span className="price">{money(o.total)}</span><span className="faint">{dateTime(o.created_at)}</span></div>
                </div>
                <div className="stack" style={{ gap: 6 }}>
                <Button size="sm" variant="primary" disabled={again === o.id} onClick={() => void orderAgain(o)}><Repeat />{t('customer:account.again')}</Button>
                <Link className="btn btn-sm" to={`/online/track/${o.id}`} onClick={() => { const t = (o as Order & { guest_token?: string }).guest_token; if (t) saveToken(o.id, t) }}>{t('customer:account.track')}</Link>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <form className="card c-card stack" onSubmit={submit}>
          <h1 style={{ fontSize: 22, fontWeight: 700 }}>{reg ? t('customer:account.create') : t('customer:account.signIn')}</h1>
          <p className="muted">{t('customer:account.optional')}</p>
          {reg && <Field label={t('customer:account.name')}><Input value={name} onChange={e => setName(e.target.value)} required /></Field>}
          <Field label={t('customer:account.email')}><Input type="email" value={email} onChange={e => setEmail(e.target.value)} required /></Field>
          <Field label={t('customer:account.password')}><Input type="password" value={pw} onChange={e => setPw(e.target.value)} required minLength={reg ? 8 : undefined} /></Field>
          {err && <p className="err-text">{err}</p>}
          <Button variant="primary" size="lg" block type="submit" disabled={busy}>{reg ? t('customer:account.create') : t('customer:account.signIn')}</Button>
          <Button variant="ghost" block onClick={() => setReg(!reg)}>{reg ? t('customer:account.haveAccount') : t('customer:account.create')}</Button>
        </form>
      )}
    </div></div>
  )
}
