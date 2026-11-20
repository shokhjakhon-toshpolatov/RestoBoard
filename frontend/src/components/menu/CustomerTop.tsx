import type { ReactNode } from 'react'
import { Store } from 'lucide-react'

export default function CustomerTop({ name, right }: { name?: string; right?: ReactNode }) {
  return <header className="c-top"><div className="logo"><Store /></div><b>{name ?? 'Cafe'}</b><span className="spacer" />{right}</header>
}
