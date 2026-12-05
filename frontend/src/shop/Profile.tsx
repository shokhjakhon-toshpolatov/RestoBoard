import { Link } from 'react-router-dom'
import { ChevronRight, Clock, Globe, Hand, LayoutTemplate, LogOut, MapPin, Monitor, Moon, Phone, Sun, SunMoon, UserRound } from 'lucide-react'
import { useAuth } from '../auth'
import { LANGS, LANG_NAME, t } from '../i18n'
import { usePickLang } from '../i18n/LangSwitcher'
import { useTheme } from '../theme/theme'
import type { ThemeMode } from '../theme/theme'
import { THEME_LABELS } from '../theme/labels'
import { todayLabel } from '../lib/hours'
import { useContact, useSettings } from './kit'

const THEMES: { m: ThemeMode; icon: JSX.Element }[] = [{ m: 'system', icon: <Monitor /> }, { m: 'light', icon: <Sun /> }, { m: 'dark', icon: <Moon /> }]

export function Profile({ signInTo, classicLink }: { signInTo?: string; classicLink: string }) {
  const { user, logout } = useAuth()
  const { lang, pick } = usePickLang()
  const { mode, setMode } = useTheme()
  const s = useSettings().data
  const [contact, contactDialog] = useContact()
  return (
    <>
      {contactDialog}
      <header className="s-head left"><h1>{t('shop:profile.title')}</h1></header>
      <div className="s-form">
        <div className="s-person" style={{ margin: 0 }}>
          <span className="av" aria-hidden="true">{user ? <UserRound /> : <Hand />}</span>
          <div className="t"><b>{user?.name ?? t('shop:profile.guest')}</b><small>{user ? t('shop:profile.signedIn') : t('shop:profile.guestHint')}</small></div>
          {!user && signInTo && <Link className="s-btn xs" to={signInTo}>{t('shop:profile.signIn')}</Link>}
        </div>

        <div className="s-group">
          <h3>{t('shop:profile.prefs')}</h3>
          <div className="s-row"><Globe /><span className="grow">{t('common:language.label')}</span></div>
          <div className="s-seg" role="radiogroup" aria-label={t('common:language.label')} style={{ marginBottom: 12 }}>
            {LANGS.map(l => <button key={l} type="button" role="radio" aria-checked={l === lang} className={l === lang ? 'on' : ''} onClick={() => void pick(l)}>{LANG_NAME[l]}</button>)}
          </div>
          <div className="s-row"><SunMoon /><span className="grow">{THEME_LABELS.menuTitle}</span></div>
          <div className="s-seg" role="radiogroup" aria-label={THEME_LABELS.menuTitle} style={{ marginBottom: 12 }}>
            {THEMES.map(o => <button key={o.m} type="button" role="radio" aria-checked={mode === o.m} className={mode === o.m ? 'on' : ''} onClick={() => setMode(o.m)}>{o.icon}{THEME_LABELS[o.m]}</button>)}
          </div>
        </div>

        {s && (
          <div className="s-group">
            <h3>{s.name}</h3>
            <div className="s-row"><Clock /><span className="grow">{todayLabel(s.opening_hours)}</span></div>
            {s.address && <div className="s-row"><MapPin /><span className="grow">{s.address}</span></div>}
            {s.phone && <div className="s-row"><Phone /><span className="grow"><button type="button" className="s-link" onClick={() => contact('call', s.phone!)}>{s.phone}</button></span></div>}
          </div>
        )}

        <div className="s-group">
          <Link to={classicLink} className="s-row" style={{ color: 'inherit', textDecoration: 'none' }}><LayoutTemplate /><span className="grow">{t('shop:profile.classic')}</span><ChevronRight style={{ color: 'var(--s-muted)' }} /></Link>
          {user && <button type="button" className="s-row" onClick={() => void logout()} style={{ color: 'inherit', background: 'none', border: 0, width: '100%', font: 'inherit', textAlign: 'start', cursor: 'pointer' }}><LogOut /><span className="grow">{t('shop:profile.signOut')}</span></button>}
        </div>
      </div>
    </>
  )
}
