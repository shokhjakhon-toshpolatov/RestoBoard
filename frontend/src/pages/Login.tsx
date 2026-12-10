import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Bike, ChefHat, ConciergeBell, Eye, EyeOff, LayoutDashboard } from 'lucide-react'
import BrandMark from '../components/BrandMark'
import { Auth } from '../api'
import { ApiError } from '../api/client'
import { homeFor, safeReturn, useAuth } from '../auth'
import { Button, Field, Input } from '../components/ui'
import { Checkbox } from '../components/ui/controls'
import { t, usePageTitle } from '../i18n'
import LangSwitcher from '../i18n/LangSwitcher'
import { ThemeIconToggle } from '../theme/ThemeToggle'

const fmtWait = (s: number) => s >= 60 ? `${Math.ceil(s / 60)} min` : `${s} s`

export default function Login() {
  const nav = useNavigate(); const qc = useQueryClient(); const loc = useLocation()
  const { user } = useAuth()
  const [login, setLogin] = useState(''); const [pw, setPw] = useState('')
  const [show, setShow] = useState(false); const [caps, setCaps] = useState(false)
  const [remember, setRemember] = useState(false); const [forgot, setForgot] = useState(false)
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const [lockUntil, setLockUntil] = useState(0); const [now, setNow] = useState(() => Date.now())
  usePageTitle(t('shell:login.title'))

  const wait = Math.max(0, Math.ceil((lockUntil - now) / 1000))
  useEffect(() => {
    if (!lockUntil) return
    const id = setInterval(() => { setNow(Date.now()); if (Date.now() >= lockUntil) { setLockUntil(0); setErr('') } }, 1000)
    return () => clearInterval(id)
  }, [lockUntil])

  const from = (loc.state as { from?: unknown } | null)?.from
  if (user && user.role !== 'customer') return <Navigate to={safeReturn(user.role, from) ?? homeFor(user.role)} replace />

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy || wait > 0) return
    setBusy(true); setErr('')
    try {
      const r = await Auth.login(login.trim().toLowerCase(), pw, remember)
      // put the new user in the cache before navigating, so the route guard never sees a stale signed-out state
      qc.setQueryData(['me'], r.user)
      qc.removeQueries({ predicate: x => x.queryKey[0] !== 'me' })
      nav(safeReturn(r.user.role, from) ?? homeFor(r.user.role), { replace: true })
    } catch (x) {
      const ae = x as ApiError
      const retry = Number(ae.params?.retry_after)
      if (ae.status === 429 && retry > 0) { setLockUntil(Date.now() + retry * 1000); setNow(Date.now()) }
      setErr(ae.message); setPw('')
    } finally { setBusy(false) }
  }
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState?.('CapsLock') ?? false)

  return (
    <div className="login-page">
      <div className="theme-float" style={{ display: 'flex', gap: 8 }}><LangSwitcher /><ThemeIconToggle /></div>
      <div className="login-shell">
        <aside className="login-side">
          <Link to="/" className="login-brand"><BrandMark size={28} /><span>{t('landing:brand')}</span></Link>
          <div className="login-side-copy">
            <h2>{t('shell:login.sideTitle')}</h2>
            <p>{t('shell:login.sideText')}</p>
            <ul>
              <li><LayoutDashboard size={18} />{t('shell:login.p1')}</li>
              <li><ChefHat size={18} />{t('shell:login.p2')}</li>
              <li><ConciergeBell size={18} />{t('shell:login.p4')}</li>
              <li><Bike size={18} />{t('shell:login.p3')}</li>
            </ul>
          </div>
          <Link to="/" className="login-back"><ArrowLeft size={16} />{t('shell:login.back')}</Link>
        </aside>

        <form className="login-form" onSubmit={submit}>
          <Link to="/" className="login-brand mobile"><BrandMark size={24} /><span>{t('landing:brand')}</span></Link>
          <div>
            <h1>{t('shell:login.title')}</h1>
            <p className="muted">{t('shell:login.welcome')}</p>
          </div>
          <Field label={t('shell:login.username')}>
            <Input type="text" name="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              placeholder={t('shell:login.usernamePh')} value={login} onChange={e => setLogin(e.target.value)} autoFocus required maxLength={200} />
          </Field>
          <Field label={t('shell:login.password')}>
            <div className="pw-wrap">
              <Input type={show ? 'text' : 'password'} name="password" autoComplete="current-password" value={pw} maxLength={200}
                onChange={e => setPw(e.target.value)} onKeyDown={onKey} onKeyUp={onKey} onBlur={() => setCaps(false)} required />
              <button type="button" className="pw-eye" onClick={() => setShow(s => !s)}
                aria-label={show ? t('shell:login.hide') : t('shell:login.show')} title={show ? t('shell:login.hide') : t('shell:login.show')}>
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {caps && <span className="hint warn-text">{t('shell:login.caps')}</span>}
          </Field>

          <div className="login-row">
            <Checkbox checked={remember} onChange={setRemember}>{t('shell:login.remember')}</Checkbox>
            <button type="button" className="link-btn" onClick={() => setForgot(f => !f)} aria-expanded={forgot}>{t('shell:login.forgot')}</button>
          </div>
          {remember && <p className="hint" style={{ marginTop: -8 }}>{t('shell:login.rememberHint')}</p>}
          {forgot && <p className="login-note">{t('shell:login.forgotText')}</p>}

          {err && <p className="err-text" role="alert">{err}{wait > 0 && <> {t('shell:login.lockedIn', { time: fmtWait(wait) })}</>}</p>}
          <Button variant="primary" size="lg" block type="submit" disabled={busy || wait > 0}>{busy ? t('shell:login.busy') : t('shell:login.submit')}</Button>

          <div className="login-foot">
            <span>{t('shell:login.guest')} <Link to="/online">{t('shell:login.guestLink')}</Link></span>
            <span className="login-apply"><Link to="/courier/register">{t('courier:register.link')}</Link><Link to="/waiter/register">{t('waiter:register.link')}</Link></span>
          </div>
        </form>
      </div>
    </div>
  )
}
