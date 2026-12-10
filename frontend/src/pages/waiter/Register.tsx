import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CircleCheck } from 'lucide-react'
import BrandMark from '../../components/BrandMark'
import { Auth } from '../../api'
import { Button, Field, Input } from '../../components/ui'
import { t, usePageTitle } from '../../i18n'
import LangSwitcher from '../../i18n/LangSwitcher'
import { ThemeIconToggle } from '../../theme/ThemeToggle'
import '../courier/courier.css'

const PHONE = /^\+?[0-9][0-9 ()-]{6,19}$/

/** Waiter sign-up. The phone is optional. The manager approves the account before first sign-in. */
export default function WaiterRegister() {
  usePageTitle(t('waiter:register.title'))
  const [f, setF] = useState({ name: '', phone: '', username: '', password: '' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('')
    if (f.phone.trim() && !PHONE.test(f.phone.trim())) { setErr(t('waiter:register.badPhone')); return }
    setBusy(true)
    try { await Auth.registerWaiter({ ...f, name: f.name.trim(), phone: f.phone.trim() || undefined, username: f.username.trim() }); setDone(true) }
    catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="center-page">
      <div className="theme-float" style={{ display: 'flex', gap: 8 }}><LangSwitcher /><ThemeIconToggle /></div>
      {done ? (
        <div className="card auth-card" role="status">
          <div className="logo"><BrandMark size={24} /></div>
          <div className="c-done"><CircleCheck /><h1>{t('waiter:register.doneTitle')}</h1><p className="muted">{t('waiter:register.doneText')}</p></div>
          <Link className="btn primary lg block" to="/login">{t('waiter:register.toLogin')}</Link>
        </div>
      ) : (
        <form className="card auth-card" onSubmit={e => void submit(e)}>
          <div className="logo"><BrandMark size={24} /></div>
          <div><h1>{t('waiter:register.title')}</h1><p className="muted">{t('waiter:register.intro')}</p></div>
          <Field label={t('waiter:register.name')}><Input value={f.name} onChange={set('name')} autoComplete="name" minLength={2} maxLength={80} required autoFocus /></Field>
          <Field label={t('waiter:register.phone')} hint={t('waiter:register.phoneHint')}><Input type="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" maxLength={30} placeholder="+998 90 123 45 67" /></Field>
          <Field label={t('waiter:register.username')} hint={t('waiter:register.usernameHint')}><Input value={f.username} onChange={e => setF({ ...f, username: e.target.value.toLowerCase().replace(/\s/g, '') })} autoComplete="username" autoCapitalize="none" spellCheck={false} minLength={3} maxLength={30} pattern="[a-z0-9][a-z0-9._\-]{2,29}" required /></Field>
          <Field label={t('waiter:register.password')}><Input type="password" value={f.password} onChange={set('password')} autoComplete="new-password" minLength={8} maxLength={72} required /></Field>
          {err && <p className="err-text" role="alert">{err}</p>}
          <Button variant="primary" size="lg" block type="submit" disabled={busy}>{busy ? t('waiter:register.busy') : t('waiter:register.submit')}</Button>
          <p className="hint" style={{ textAlign: 'center' }}><Link to="/login">{t('waiter:register.haveAccount')}</Link></p>
        </form>
      )}
    </div>
  )
}
