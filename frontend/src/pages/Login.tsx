import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import BrandMark from '../components/BrandMark'
import { Auth } from '../api'
import { homeFor, useAuth } from '../auth'
import { Button, Field, Input } from '../components/ui'
import { t, usePageTitle } from '../i18n'
import LangSwitcher from '../i18n/LangSwitcher'
import { ThemeIconToggle } from '../theme/ThemeToggle'

export default function Login() {
  const nav = useNavigate(); const qc = useQueryClient()
  const { user } = useAuth()
  const [email, setEmail] = useState(''); const [pw, setPw] = useState('')
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  usePageTitle(t('shell:login.title'))
  if (user && user.role !== 'customer') return <Navigate to={homeFor(user.role)} replace />
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('')
    try {
      const r = await Auth.login(email, pw)
      // put the new user in the cache before navigating, so the route guard never sees a stale signed-out state
      qc.setQueryData(['me'], r.user)
      qc.removeQueries({ predicate: x => x.queryKey[0] !== 'me' })
      nav(homeFor(r.user.role), { replace: true })
    }
    catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="center-page">
      <div className="theme-float" style={{ display: 'flex', gap: 8 }}><LangSwitcher /><ThemeIconToggle /></div>
      <form className="card auth-card" onSubmit={submit}>
        <div className="logo"><BrandMark size={24} /></div>
        <div><h1>{t('shell:login.title')}</h1><p className="muted">{t('shell:login.welcome')}</p></div>
        <Field label={t('shell:login.email')}><Input type="email" value={email} onChange={e => setEmail(e.target.value)} autoFocus required /></Field>
        <Field label={t('shell:login.password')}><Input type="password" value={pw} onChange={e => setPw(e.target.value)} required /></Field>
        {err && <p className="err-text">{err}</p>}
        <Button variant="primary" size="lg" block type="submit" disabled={busy}>{busy ? t('shell:login.busy') : t('shell:login.submit')}</Button>
        <p className="hint" style={{ textAlign: 'center' }}><Link to="/courier/register">{t('courier:register.link')}</Link></p>
        <p className="hint" style={{ textAlign: 'center' }}><Link to="/start">{t('shell:login.back')}</Link></p>
      </form>
    </div>
  )
}
