import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Bike, Store } from 'lucide-react'
import { Public } from '../../api'
import { MenuBrowser } from '../../components/menu/MenuBrowser'
import { useCart } from '../../components/menu/useCart'
import { money } from '../../lib/format'
import { useAuth } from '../../auth'
import { useMode } from './mode'
import { t, usePageTitle } from '../../i18n'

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
  const delivery = mode === 'delivery'
  const fee = Number(cfg?.delivery_fee ?? 0)
  const modeLabel = delivery ? t('common:channel.delivery') : t('common:channel.pickup')

  return (
    <div className="customer"><div className="c-wrap">
      <MenuBrowser
        cart={cart}
        place={{
          icon: delivery ? <Bike /> : <Store />,
          label: `${modeLabel} ⇄`,
          onClick: () => setMode(delivery ? 'pickup' : 'delivery'),
          ariaLabel: t('customer:online.switchMode', { mode: modeLabel }),
        }}
        service={delivery
          ? { icon: <Bike />, text: fee ? t('customer:online.deliveryFee', { fee: money(fee) }) : t('customer:online.freeDelivery') }
          : { icon: <Store />, text: t('common:channel.pickup') }}
        track={{ label: t('customer:online.myOrders'), to: '/online/account' }}
        accountLink={{ label: user ? t('customer:online.myOrders') : t('customer:online.signIn'), to: '/online/account' }}
        banner={disabled ? <div className="banner">{t('customer:online.paused')}</div> : undefined}
        cartAction={{
          label: t('customer:online.continue'), onClick: () => nav('/online/checkout'),
          disabledReason: disabled ? t('customer:online.pausedShort') : null,
          fee: delivery ? { label: t('customer:checkout.delivery'), value: fee } : undefined,
        }}
      />
    </div></div>
  )
}
