import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Clock, Minus, Plus, Search, ShoppingBag, X } from 'lucide-react'
import { Button, DishPlaceholder, EmptyState, Skeleton, Textarea } from '../ui'
import { Public } from '../../api'
import type { MenuItem } from '../../api'
import { money } from '../../lib/format'
import { t } from '../../i18n'
import type { Cart } from './useCart'
import { DishTags } from '../ops/tags'

function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v)
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t) }, [v, ms])
  return d
}

export function useMenu() {
  return useQuery({ queryKey: ['menu'], queryFn: () => Public.menu(), refetchInterval: 30_000 })
}

export function cartTotals(cart: Cart, items: MenuItem[] | undefined) {
  let count = 0, total = 0
  const lines: { item: MenuItem; qty: number }[] = []
  for (const [id, q] of Object.entries(cart.lines)) {
    const item = items?.find(i => i.id === Number(id))
    if (!item) continue
    count += q; total += q * Number(item.price)
    lines.push({ item, qty: q })
  }
  return { count, total, lines }
}

function Stepper({ qty, max, onChange, name }: { qty: number; max: number; onChange: (q: number) => void; name: string }) {
  if (qty === 0) return <button className="add-btn" onClick={() => onChange(1)} aria-label={t('customer:menu.add', { name })}><Plus /></button>
  return (
    <div className="stepper">
      <button onClick={() => onChange(qty - 1)} aria-label={t('customer:menu.removeOne', { name })}><Minus size={14} /></button>
      <span>{qty}</span>
      <button onClick={() => onChange(qty + 1)} disabled={qty >= max} aria-label={t('customer:menu.addOne', { name })}><Plus size={14} /></button>
    </div>
  )
}

export function DishRow({ item, qty, onChange }: { item: MenuItem; qty: number; onChange: (q: number) => void }) {
  const out = !item.active || item.available_portions <= 0
  return (
    <li className={`dish ${out ? 'out' : ''}`}>
      <div className="pic-w">{item.image_url ? <img className="pic" src={item.image_url} alt="" loading="lazy" /> : <DishPlaceholder />}</div>
      <div className="body">
        <h3>{item.name}</h3>
        {item.description && <p>{item.description}</p>}
        <DishTags dietary={item.dietary} allergens={item.allergens} />
        <div className="foot">
          <span className="price">{money(item.price)}</span>
          {!out && !!item.prep_minutes && <span className="eta"><Clock />{t('customer:menu.prep', { n: item.prep_minutes })}</span>}
          {out ? <span className="pill grey plain" style={{ marginLeft: 'auto' }}>{t('customer:menu.soldOut')}</span> : item.available_portions <= 3 ? <span className="few">{t('customer:menu.left', { count: item.available_portions })}</span> : null}
          {!out && <Stepper qty={qty} max={item.available_portions} onChange={onChange} name={item.name} />}
        </div>
      </div>
    </li>
  )
}

export function MenuBrowser({ cart, cartAction, header }: {
  cart: Cart
  header?: ReactNode
  cartAction: { label: string; onClick: () => void; busy?: boolean; error?: string | null; disabledReason?: string | null; extra?: ReactNode }
}) {
  const menu = useMenu()
  const [q, setQ] = useState('')
  const dq = useDebounced(q.trim(), 150)
  const search = useQuery({ queryKey: ['menu', 'q', dq], queryFn: () => Public.menu(dq), enabled: dq.length > 0 })
  const [sheet, setSheet] = useState(false)
  const [activeCat, setActiveCat] = useState<number | null>(null)
  const sectionRefs = useRef<Record<number, HTMLElement | null>>({})

  const all = menu.data?.items
  const visible = dq ? search.data?.items : all
  const cats = menu.data?.categories ?? []
  const groups = useMemo(() => {
    const items = (visible ?? []).filter(i => i.active)
    const out = cats.map(c => ({ c, items: items.filter(i => i.category_id === c.id) })).filter(g => g.items.length)
    const rest = items.filter(i => !cats.some(c => c.id === i.category_id))
    if (rest.length) out.push({ c: { id: -1, name: t('customer:menu.other') }, items: rest })
    return out
  }, [visible, cats])

  useEffect(() => {
    if (dq || !groups.length) return
    const obs = new IntersectionObserver(es => {
      const hit = es.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
      if (hit) setActiveCat(Number((hit.target as HTMLElement).dataset.cat))
    }, { rootMargin: '-120px 0px -70% 0px' })
    Object.values(sectionRefs.current).forEach(el => el && obs.observe(el))
    return () => obs.disconnect()
  }, [groups, dq])

  const { count, total, lines } = cartTotals(cart, all)
  const jump = (id: number) => { setActiveCat(id); sectionRefs.current[id]?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }

  return (
    <>
      {header}
      <div className="c-pad">
        <div className="c-search">
          <Search className="s" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={t('customer:menu.search')} aria-label={t('customer:menu.search')} />
          {q && <button onClick={() => setQ('')} aria-label={t('customer:menu.clearSearch')}><X size={16} /></button>}
        </div>
      </div>
      {!dq && groups.length > 1 && (
        <nav className="cats" aria-label={t('customer:menu.categories')}>
          {groups.map(g => <button key={g.c.id} className={activeCat === g.c.id ? 'on' : ''} onClick={() => jump(g.c.id)}>{g.c.name}</button>)}
        </nav>
      )}
      {dq && <div style={{ height: 12 }} />}
      <main>
        {(menu.isLoading || (dq && search.isLoading)) && <div className="stack c-pad">{[0, 1, 2, 3].map(i => <Skeleton key={i} h={128} />)}</div>}
        {(menu.error || search.error) && <EmptyState error text={t('customer:menu.loadError')} action={<Button onClick={() => void menu.refetch()}>{t('common:actions.tryAgain')}</Button>} />}
        {!menu.isLoading && !menu.error && groups.length === 0 && <EmptyState text={dq ? t('customer:menu.noMatch', { q: dq }) : t('customer:menu.empty')} />}
        {groups.map(g => (
          <section key={g.c.id} data-cat={g.c.id} ref={el => { sectionRefs.current[g.c.id] = el }} className="c-sec">
            <h2>{g.c.name}</h2>
            <ul className="dishes">{g.items.map(i => <DishRow key={i.id} item={i} qty={cart.lines[i.id] ?? 0} onChange={n => cart.setQty(i.id, n)} />)}</ul>
          </section>
        ))}
      </main>

      {count > 0 && !sheet && (
        <button className="cart-bar" onClick={() => setSheet(true)}>
          <ShoppingBag />
          <span>{t('customer:menu.items', { count })} · {money(total)}</span>
          <span className="spacer" />
          <span>{t('customer:menu.viewCart')}</span><ArrowRight />
        </button>
      )}

      {sheet && (
        <>
          <div className="overlay" onClick={() => setSheet(false)} />
          <div className="sheet" role="dialog" aria-label={t('customer:menu.yourOrder')}>
            <div className="sheet-h"><h2>{t('customer:menu.yourCart')}</h2><button className="icon-btn sm flat" onClick={() => setSheet(false)} aria-label={t('common:actions.close')}><X /></button></div>
            <div className="sheet-b">
              {lines.length === 0 && <p className="muted">{t('customer:menu.cartEmpty')}</p>}
              {lines.map(({ item, qty }) => (
                <div className="cl" key={item.id}>
                  {item.image_url ? <img src={item.image_url} alt="" /> : <DishPlaceholder />}
                  <div className="n">{item.name}<small>{money(qty * Number(item.price))}</small></div>
                  <Stepper qty={qty} max={item.available_portions} onChange={n => cart.setQty(item.id, n)} name={item.name} />
                </div>
              ))}
              <label className="field"><span className="lbl">{t('customer:menu.note')}</span>
                <Textarea value={cart.note} onChange={e => cart.setNote(e.target.value)} rows={2} placeholder={t('customer:menu.notePh')} maxLength={300} />
              </label>
              {cartAction.extra}
            </div>
            <div className="sheet-f">
              <div className="sum"><span>{t('customer:menu.total')}</span><span>{money(total)}</span></div>
              {cartAction.error && <p className="err-text">{cartAction.error}</p>}
              {cartAction.disabledReason && <p className="hint">{cartAction.disabledReason}</p>}
              <Button variant="primary" size="lg" block disabled={count === 0 || cartAction.busy || !!cartAction.disabledReason} onClick={cartAction.onClick}>
                {cartAction.busy ? t('customer:menu.working') : cartAction.label}
              </Button>
            </div>
          </div>
        </>
      )}
    </>
  )
}
