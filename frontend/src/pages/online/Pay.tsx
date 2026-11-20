import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Public } from '../../api'
import { getToken } from '../../lib/orderTokens'
import { money } from '../../lib/format'
import { Button, Field, Input } from '../../components/ui'
import { t, usePageTitle } from '../../i18n'
import CustomerTop from '../../components/menu/CustomerTop'

export default function Pay() {
  const id = Number(useParams().id); const token = getToken(id); const nav = useNavigate()
  const o = useQuery({ queryKey: ['order', id], queryFn: () => Public.order(id, token), enabled: !!token })
  usePageTitle(t('customer:pay.pageTitle'))
  const [card, setCard] = useState('4242 4242 4242 4242'); const [exp, setExp] = useState('12/30'); const [cvc, setCvc] = useState('123')
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('')
    try { await Public.payMock(id, token); nav(`/online/track/${id}`, { replace: true }) }
    catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="customer"><div className="c-wrap" style={{ paddingBottom: 40 }}>
      <CustomerTop />
      <div className="banner">{t('customer:pay.demo')}</div>
      <h1 className="c-title">{t('customer:pay.title', { id })}</h1>
      <form className="card c-card stack" onSubmit={submit}>
        <Field label={t('customer:pay.card')}><Input value={card} onChange={e => setCard(e.target.value)} inputMode="numeric" /></Field>
        <div className="form-grid">
          <Field label={t('customer:pay.expiry')}><Input value={exp} onChange={e => setExp(e.target.value)} /></Field>
          <Field label={t('customer:pay.cvc')}><Input value={cvc} onChange={e => setCvc(e.target.value)} inputMode="numeric" /></Field>
        </div>
        {err && <p className="err-text">{err}</p>}
        <Button variant="primary" size="lg" block type="submit" disabled={busy || !token}>{busy ? t('customer:pay.processing') : t('customer:pay.pay', { amount: o.data ? money(o.data.total) : '' })}</Button>
        <Link className="btn btn-lg btn-block" to={`/online/track/${id}`}>{t('customer:pay.later')}</Link>
      </form>
    </div></div>
  )
}
