import { t } from '../i18n'

// Visible strings for the theme switcher, resolved at read time in the current UI language.
export const THEME_LABELS = {
  get menuTitle() { return t('common:theme.menuTitle') },
  get toggle() { return t('common:theme.toggle') },
  get system() { return t('common:theme.system') },
  get light() { return t('common:theme.light') },
  get dark() { return t('common:theme.dark') },
}
