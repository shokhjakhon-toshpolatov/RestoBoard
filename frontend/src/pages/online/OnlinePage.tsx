import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Clock, MapPin, Phone, Store, Bike, User } from 'lucide-react'
import { Public } from '../../api'
import { MenuBrowser } from '../../components/menu/MenuBrowser'
import { useCart } from '../../components/menu/useCart'
import { todayLabel } from '../../lib/hours'
import { useAuth } from '../../auth'
import { useMode } from './mode'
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
  const disabled = cfg && !cfg.online_ordering_enabled

  return (
    <div className="customer"><div className="c-wrap">
      <MenuBrowser
        cart={cart}
        header={(
          <>
            <CustomerTop name={cfg?.name} right={<Link to="/online/account" className="btn btn-sm"><User />{user ? 'My orders' : 'Sign in'}</Link>} />
            {cfg && (
              <div className="c-info">
                <span><Clock />{todayLabel(cfg.opening_hours)}</span>
                {cfg.address && <span><MapPin />{cfg.address}</span>}
                {cfg.phone && <span><Phone />{cfg.phone}</span>}
              </div>
            )}
            <div className="c-pad">
              <div className="seg" role="group" aria-label="Order type">
                <button className={mode === 'pickup' ? 'on' : ''} onClick={() => setMode('pickup')}><Store />Pickup</button>
                <button className={mode === 'delivery' ? 'on' : ''} onClick={() => setMode('delivery')}><Bike />Delivery</button>
              </div>
            </div>
            {disabled && <div className="banner">Online ordering is paused right now. You can still browse the menu.</div>}
          </>
        )}
        cartAction={{ label: 'Continue to checkout', onClick: () => nav('/online/checkout'), disabledReason: disabled ? 'Online ordering is paused right now.' : null }}
      />
    </div></div>
  )
}
