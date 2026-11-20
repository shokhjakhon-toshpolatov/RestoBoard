import type { ReactNode } from 'react'
import { Asterisk, Bean, Egg, Fish, Flame, Leaf, Milk, Moon, Nut, Shell, Sprout, Wheat } from 'lucide-react'

export const ALLERGENS = ['gluten', 'dairy', 'nuts', 'egg', 'soy', 'fish', 'shellfish', 'sesame'] as const
export const DIETARY = ['vegetarian', 'vegan', 'spicy', 'halal'] as const
const ICON: Record<string, ReactNode> = {
  gluten: <Wheat />, dairy: <Milk />, nuts: <Nut />, egg: <Egg />, soy: <Bean />, fish: <Fish />, shellfish: <Shell />, sesame: <Asterisk />,
  vegetarian: <Leaf />, vegan: <Sprout />, spicy: <Flame />, halal: <Moon />,
}
export const tagLabel = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
export const tagIcon = (t: string) => ICON[t]

/** Small pills with a Lucide icon. Dietary = green-ish, allergens = amber. */
export function DishTags({ allergens, dietary, max }: { allergens?: string[]; dietary?: string[]; max?: number }) {
  const all = [...(dietary ?? []).map(t => ({ t, k: 'diet' })), ...(allergens ?? []).map(t => ({ t, k: 'alg' }))]
  if (!all.length) return null
  const shown = max ? all.slice(0, max) : all
  const rest = all.length - shown.length
  return (
    <div className="tags" aria-label="Dietary and allergen information">
      {shown.map(x => <span key={x.k + x.t} className={`tag ${x.k}`} title={x.k === 'alg' ? `Contains ${x.t}` : x.t}>{ICON[x.t]}{tagLabel(x.t)}</span>)}
      {rest > 0 && <span className="tag more">+{rest}</span>}
    </div>
  )
}

/** Multi-select chips (toggle). */
export function MultiChips({ options, value, onChange, tone, 'aria-label': ariaLabel }: { options: readonly string[]; value: string[]; onChange: (v: string[]) => void; tone: 'diet' | 'alg'; 'aria-label'?: string }) {
  return (
    <div className="mchips" role="group" aria-label={ariaLabel}>
      {options.map(o => {
        const on = value.includes(o)
        return <button key={o} type="button" aria-pressed={on} className={`mchip ${tone}${on ? ' on' : ''}`} onClick={() => onChange(on ? value.filter(x => x !== o) : [...value, o])}>{ICON[o]}{tagLabel(o)}</button>
      })}
    </div>
  )
}
