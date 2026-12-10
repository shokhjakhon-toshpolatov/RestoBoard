import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CircleCheck } from 'lucide-react'
import BrandMark from '../../components/BrandMark'
import { Auth } from '../../api'
import { Button, Field, Input } from '../../components/ui'
import { t, usePageTitle } from '../../i18n'
import LangSwitcher from '../../i18n/LangSwitcher'
import { ThemeIconToggle } from '../../theme/ThemeToggle'
import './courier.css'

const PHONE = /^\+?[0-9][0-9 ()-]{6,19}$/

/** Courier sign-up. The phone number is mandatory: the guest and the restaurant call it. The manager approves the account before first sign-in. */
export default function CourierRegister() {
  usePageTitle(t('courier:register.title'))
  const [f, setF] = useState({ name: '', phone: '+998 ', username: '', password: '' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('')
    if (!PHONE.test(f.phone.trim())) { setErr(t('courier:register.badPhone')); return }
    setBusy(true)
    try { await Auth.registerCourier({ ...f, name: f.name.trim(), phone: f.phone.trim(), username: f.username.trim() }); setDone(true) }
    catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="center-page">
      <div className="theme-float" style={{ display: 'flex', gap: 8 }}><LangSwitcher /><ThemeIconToggle /></div>
      {done ? (
        <div className="card auth-card" role="status">
          <div className="logo"><BrandMark size={24} /></div>
          <div className="c-done"><CircleCheck /><h1>{t('courier:register.doneTitle')}</h1><p className="muted">{t('courier:register.doneText')}</p></div>
          <Link className="btn primary lg block" to="/login">{t('courier:register.toLogin')}</Link>
        </div>
      ) : (
        <form className="card auth-card" onSubmit={e => void submit(e)}>
          <div className="logo"><BrandMark size={24} /></div>
          <div><h1>{t('courier:register.title')}</h1><p className="muted">{t('courier:register.intro')}</p></div>
          <Field label={t('courier:register.name')}><Input value={f.name} onChange={set('name')} autoComplete="name" minLength={2} maxLength={80} required autoFocus /></Field>
          <Field label={t('courier:register.phone')} hint={t('courier:register.phoneHint')}><Input type="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" maxLength={30} placeholder="+998 90 123 45 67" required /></Field>
          <Field label={t('courier:register.username')} hint={t('courier:register.usernameHint')}><Input value={f.username} onChange={e => setF({ ...f, username: e.target.value.toLowerCase().replace(/\s/g, '') })} autoComplete="username" autoCapitalize="none" spellCheck={false} minLength={3} maxLength={30} pattern="[a-z0-9][a-z0-9._\-]{2,29}" required /></Field>
          <Field label={t('courier:register.password')}><Input type="password" value={f.password} onChange={set('password')} autoComplete="new-password" minLength={8} maxLength={72} required /></Field>
          {err && <p className="err-text" role="alert">{err}</p>}
          <Button variant="primary" size="lg" block type="submit" disabled={busy}>{busy ? t('courier:register.busy') : t('courier:register.submit')}</Button>
          <p className="hint" style={{ textAlign: 'center' }}><Link to="/login">{t('courier:register.haveAccount')}</Link></p>
        </form>
      )}
    </div>
  )
}
