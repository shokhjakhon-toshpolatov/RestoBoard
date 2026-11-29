import type { ReactNode } from 'react'
import { Store } from 'lucide-react'
import { ThemeIconToggle } from '../../theme/ThemeToggle'
import LangSwitcher from '../../i18n/LangSwitcher'
import { t } from '../../i18n'

export default function CustomerTop({ name, right, sub, icon }: { name?: string; right?: ReactNode; sub?: string; icon?: ReactNode }) {
  return (
    <header className="c-top">
      <span className="c-top-ic">{icon ?? <Store />}</span>
      <div className="c-top-t">
        <small>{sub ?? t('customer:menu.welcome')}</small>
        <b>{name ?? t('common:app.name')}</b>
      </div>
      {right}
      <LangSwitcher />
      <ThemeIconToggle />
    </header>
  )
}
