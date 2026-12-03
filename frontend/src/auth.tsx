import { createContext, useContext, useEffect } from 'react'
import type { ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Navigate } from 'react-router-dom'
import { Auth, hasSessionHint, setSessionHint } from './api'
import type { Role, User } from './api'
import { currentLang, setLang, t } from './i18n'

interface AuthState { user: User | null; loading: boolean; refresh: () => void; logout: () => Promise<void> }
const Ctx = createContext<AuthState>({ user: null, loading: true, refresh: () => {}, logout: async () => {} })
export const useAuth = () => useContext(Ctx)

let syncedUserId: number | null = null

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['me'], queryFn: () => hasSessionHint() ? Auth.me().then(r => r.user).catch(() => { setSessionHint(false); return null }) : Promise.resolve(null), staleTime: 60_000, retry: false })
  const u = q.data
  // a saved account language wins over the browser's; accounts without one adopt the current language
  // Applied once per signed-in user per page load, so remounts or refetches of `me`
  // (e.g. while navigating) can never pull the UI back to a stale saved language.
  useEffect(() => {
    if (!u || syncedUserId === u.id) return
    syncedUserId = u.id
    if (u.locale && u.locale !== currentLang()) { void setLang(u.locale).then(() => qc.invalidateQueries()) }
    else if (!u.locale) void Auth.setLocale(currentLang()).catch(() => {})
  }, [u?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const value: AuthState = {
    user: q.data ?? null,
    loading: q.isLoading,
    refresh: () => { void qc.invalidateQueries({ queryKey: ['me'] }) },
    logout: async () => { await Auth.logout().catch(() => {}); qc.setQueryData(['me'], null); qc.removeQueries({ predicate: x => x.queryKey[0] !== 'me' }) },
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function homeFor(role: Role): string { return role === 'manager' ? '/manage' : role === 'kitchen' ? '/kitchen' : role === 'courier' ? '/courier' : '/online/account' }

export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <div className="state">{t('common:loading')}</div>
  if (!user || !roles.includes(user.role)) return <Navigate to="/login" replace />
  return <>{children}</>
}
