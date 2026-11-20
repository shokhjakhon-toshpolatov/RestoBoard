import { Outlet, useLocation } from 'react-router-dom'
import AppShell from '../../components/shell/AppShell'

export default function Shell() {
  const flush = useLocation().pathname.endsWith('/assistant')
  return <AppShell flush={flush}><Outlet /></AppShell>
}
