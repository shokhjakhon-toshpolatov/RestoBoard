import i18n from 'i18next'
import { initReactI18next, useTranslation } from 'react-i18next'
import { useEffect } from 'react'

export type Lang = 'uz' | 'ru' | 'en'
export const LANGS: Lang[] = ['uz', 'ru', 'en']
/** Short labels for the switcher and full names for its menu. */
export const LANG_SHORT: Record<Lang, string> = { uz: "O'z", ru: 'Ру', en: 'En' }
export const LANG_NAME: Record<Lang, string> = { uz: "O'zbekcha", ru: 'Русский', en: 'English' }
export const LOCALE_TAG: Record<Lang, string> = { uz: 'uz-UZ', ru: 'ru-RU', en: 'en-GB' }
const KEY = 'lang'

// every namespace file src/i18n/<lang>/<ns>.json is bundled eagerly (a few KB each)
const files = import.meta.glob('./*/*.json', { eager: true, import: 'default' }) as Record<string, Record<string, unknown>>
const resources: Record<string, Record<string, Record<string, unknown>>> = {}
for (const [path, json] of Object.entries(files)) {
  const [, lng, file] = path.split('/')
  ;(resources[lng] ??= {})[file.replace('.json', '')] = json
}
export const NAMESPACES = Object.keys(resources.en ?? {})

const isLang = (v: unknown): v is Lang => v === 'uz' || v === 'ru' || v === 'en'

/** Saved choice, then browser language, then Uzbek. */
export function detectLang(): Lang {
  try { const s = localStorage.getItem(KEY); if (isLang(s)) return s } catch { /* ignore */ }
  for (const l of navigator.languages ?? [navigator.language]) {
    const p = l?.toLowerCase().split('-')[0]
    if (isLang(p)) return p
  }
  return 'uz'
}

void i18n.use(initReactI18next).init({
  resources, lng: detectLang(), fallbackLng: 'en', ns: NAMESPACES, defaultNS: 'common',
  interpolation: { escapeValue: false }, returnNull: false,
})
document.documentElement.lang = i18n.language

export const t = i18n.t.bind(i18n)
export const currentLang = (): Lang => (isLang(i18n.language) ? i18n.language : 'uz')
export const localeTag = () => LOCALE_TAG[currentLang()]

/** Change the UI language (persisted in localStorage; callers sync it to the user account). */
export async function setLang(l: Lang): Promise<void> {
  try { localStorage.setItem(KEY, l) } catch { /* ignore */ }
  document.documentElement.lang = l
  await i18n.changeLanguage(l)
}
export function useLang(): Lang {
  useTranslation()
  return currentLang()
}
/** Sets document.title to "<page> · <cafe>" (page = already-translated string). */
export function usePageTitle(page: string | undefined, cafe?: string) {
  const lng = useLang()
  useEffect(() => {
    document.title = [page, cafe ?? t('common:app.name')].filter(Boolean).join(' · ')
  }, [page, cafe, lng])
}
export default i18n
