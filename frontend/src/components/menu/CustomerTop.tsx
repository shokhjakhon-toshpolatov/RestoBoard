import type { ReactNode } from 'react'
import { Store } from 'lucide-react'
import { ThemeIconToggle } from '../../theme/ThemeToggle'
import LangSwitcher from '../../i18n/LangSwitcher'
import { t } from '../../i18n'

export default function CustomerTop({ name, right }: { name?: string; right?: ReactNode }) {
  return <header className="c-top"><div className="logo"><Store /></div><b>{name ?? t('common:app.name')}</b><span className="spacer" />{right}<LangSwitcher /><ThemeIconToggle /></header>
}
