import { Check, Globe } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { Popover } from '../components/ui'
import { Auth } from '../api'
import { useAuth } from '../auth'
import { LANGS, LANG_NAME, LANG_SHORT, setLang, t, useLang } from './index'
import type { Lang } from './index'

/** Custom language dropdown ("O'z / Ру / En"). Persists to localStorage and, when signed in, to the account. */
/** Switch language: persists locally and, when signed in, to the account; refetches lists. */
export function usePickLang() {
  const lang = useLang()
  const qc = useQueryClient()
  const { user } = useAuth()
  const pick = async (l: Lang) => {
    if (l === lang) return
    await setLang(l)
    if (user) {
      // keep the cached account in step so nothing re-applies the old language
      qc.setQueryData(['me'], (prev: typeof user | null | undefined) => prev ? { ...prev, locale: l } : prev)
      await Auth.setLocale(l).catch(() => {})
    }
    void qc.invalidateQueries({ predicate: x => x.queryKey[0] !== 'me' })   // refetch lists in the new language
  }
  return { lang, pick }
}

export default function LangSwitcher({ align }: { align?: 'left' }) {
  const { lang, pick } = usePickLang()
  return (
    <Popover align={align} trigger={(open, tg) => (
      <button type="button" className="btn btn-sm lang-btn" onClick={tg} aria-haspopup="listbox" aria-expanded={open} aria-label={t('common:language.label')} title={t('common:language.label')}>
        <Globe />{LANG_SHORT[lang]}
      </button>
    )}>
      {close => <>
        <div className="ph">{t('common:language.label')}</div>
        {LANGS.map(l => <button key={l} type="button" role="option" aria-selected={l === lang} className={l === lang ? 'on' : ''} onClick={() => { close(); void pick(l) }}>
          <b style={{ width: 22 }}>{LANG_SHORT[l]}</b>{LANG_NAME[l]}{l === lang && <Check style={{ marginLeft: 'auto' }} />}
        </button>)}
      </>}
    </Popover>
  )
}
