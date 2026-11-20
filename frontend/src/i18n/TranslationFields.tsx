import { useState } from 'react'
import { Field, Input, SegmentedControl, Textarea } from '../components/ui'
import type { Translations } from '../api'
import { LANG_SHORT, t } from './index'
import type { Lang } from './index'

type Key = 'name' | 'description'
const TABS: Lang[] = ['en', 'uz', 'ru']

/** En / O'z / Ру tabs for the name (and optionally description) of a menu item, category or ingredient.
 *  English is the base value; uz / ru are optional overrides (empty = falls back to English). */
export default function TranslationFields({ keys, en, onEn, tr, onTr }: {
  keys: Key[]; en: Partial<Record<Key, string>>; onEn: (k: Key, v: string) => void
  tr: Translations; onTr: (lang: 'uz' | 'ru', k: Key, v: string) => void
}) {
  const [tab, setTab] = useState<Lang>('en')
  return (
    <div className="stack" style={{ gap: 12 }}>
      <SegmentedControl size="sm" aria-label={t('common:langTabs.label')} value={tab} onChange={setTab} options={TABS.map(l => ({ value: l, label: LANG_SHORT[l] }))} />
      {keys.map(k => {
        const label = t(k === 'name' ? 'menu:f.name' : 'menu:f.description')
        const val = tab === 'en' ? en[k] ?? '' : tr[tab]?.[k] ?? ''
        const set = (v: string) => (tab === 'en' ? onEn(k, v) : onTr(tab, k, v))
        const ph = tab === 'en' ? undefined : en[k] || undefined
        return (
          <Field key={k} label={`${label} (${LANG_SHORT[tab]})`} hint={tab === 'en' ? undefined : t('common:langTabs.fallback')}>
            {k === 'name' ? <Input value={val} placeholder={ph} onChange={e => set(e.target.value)} /> : <Textarea value={val} placeholder={ph} onChange={e => set(e.target.value)} />}
          </Field>
        )
      })}
    </div>
  )
}
export function cleanTranslations(tr: Translations): Translations {
  const out: Translations = {}
  for (const l of ['uz', 'ru'] as const) out[l] = { ...(tr[l] ?? {}) }   // empty strings are sent so the server clears them
  return out
}
