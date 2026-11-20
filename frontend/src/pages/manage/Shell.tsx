import { Suspense, useEffect } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import AppShell from '../../components/shell/AppShell'

// Warm every manager page chunk once the shell is up, so switching sections
// never waits on a network fetch for code.
const PAGE_CHUNKS = import.meta.glob('./*.tsx')

function ContentFallback() {
  return <div className="content-loading" aria-busy="true" />
}

export default function Shell() {
  const flush = useLocation().pathname.endsWith('/assistant')
  useEffect(() => {
    const idle = (window as any).requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 200))
    idle(() => Object.values(PAGE_CHUNKS).forEach(load => load()))
  }, [])
  // Suspense lives inside the shell: only the content area waits, the sidebar and top bar stay put.
  return (
    <AppShell flush={flush}>
      <Suspense fallback={<ContentFallback />}>
        <Outlet />
      </Suspense>
    </AppShell>
  )
}
