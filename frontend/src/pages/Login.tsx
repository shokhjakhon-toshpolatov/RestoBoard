import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Store } from 'lucide-react'
import { Auth } from '../api'
import { homeFor, useAuth } from '../auth'
import { Button, Field, Input } from '../components/ui'

export default function Login() {
  const nav = useNavigate()
  const { user, refresh } = useAuth()
  const [email, setEmail] = useState(''); const [pw, setPw] = useState('')
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  if (user && user.role !== 'customer') return <Navigate to={homeFor(user.role)} replace />
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('')
    try { const r = await Auth.login(email, pw); refresh(); nav(homeFor(r.user.role), { replace: true }) }
    catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="center-page">
      <form className="card auth-card" onSubmit={submit}>
        <div className="logo"><Store /></div>
        <div><h1>Staff sign in</h1><p className="muted">Welcome back. Sign in to manage the cafe.</p></div>
        <Field label="Email"><Input type="email" value={email} onChange={e => setEmail(e.target.value)} autoFocus required /></Field>
        <Field label="Password"><Input type="password" value={pw} onChange={e => setPw(e.target.value)} required /></Field>
        {err && <p className="err-text">{err}</p>}
        <Button variant="primary" size="lg" block type="submit" disabled={busy}>{busy ? 'Signing in' : 'Sign in'}</Button>
        <p className="hint" style={{ textAlign: 'center' }}><Link to="/">Back to start</Link></p>
      </form>
    </div>
  )
}
