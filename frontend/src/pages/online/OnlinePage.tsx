import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Clock, MapPin, Phone, Store, Bike, User } from 'lucide-react'
import { Public } from '../../api'
import { SegmentedControl } from '../../components/ui'
import { MenuBrowser } from '../../components/menu/MenuBrowser'
import { useCart } from '../../components/menu/useCart'
import { todayLabel } from '../../lib/hours'
import { useAuth } from '../../auth'
import { useMode } from './mode'
import { t, usePageTitle } from '../../i18n'
import CustomerTop from '../../components/menu/CustomerTop'

export function useSettings() {
  return useQuery({ queryKey: ['settings'], queryFn: Public.settings, retry: false })
}

export default function OnlinePage() {
  const s = useSettings()
  const nav = useNavigate()
  const cart = useCart('online')
  const { user } = useAuth()
  const [mode, setMode] = useMode()
  const cfg = s.data
  usePageTitle(t('customer:online.title'), cfg?.name)
  const disabled = cfg && !cfg.online_ordering_enabled

  return (
    <div className="customer"><div className="c-wrap">
      <MenuBrowser
        cart={cart}
        header={(
          <>
            <CustomerTop name={cfg?.name} right={<Link to="/online/account" className="btn btn-sm"><User />{user ? t('customer:online.myOrders') : t('customer:online.signIn')}</Link>} />
            {cfg && (
              <div className="c-info">
                <span><Clock />{todayLabel(cfg.opening_hours)}</span>
                {cfg.address && <span><MapPin />{cfg.address}</span>}
                {cfg.phone && <span><Phone />{cfg.phone}</span>}
              </div>
            )}
            <div className="c-pad">
              <SegmentedControl block aria-label={t('customer:online.orderType')} value={mode} onChange={setMode} options={[{ value: 'pickup', label: t('common:channel.pickup'), icon: <Store /> }, { value: 'delivery', label: t('common:channel.delivery'), icon: <Bike /> }]} />
            </div>
            {disabled && <div className="banner">{t('customer:online.paused')}</div>}
          </>
        )}
        cartAction={{ label: t('customer:online.continue'), onClick: () => nav('/online/checkout'), disabledReason: disabled ? t('customer:online.pausedShort') : null }}
      />
    </div></div>
  )
}
