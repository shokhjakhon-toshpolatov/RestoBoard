import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Check, Clock, Flame, Heart, Leaf, Minus, Plus, Share2, Trash2 } from 'lucide-react'
import type { Category, MenuItem } from '../api'
import type { Cart } from '../components/menu/useCart'
import { useToast } from '../components/ui'
import { tagIcon, tagLabel } from '../components/ops/tags'
import { money } from '../lib/format'
import { t } from '../i18n'
import { Pic, Round, foodFor, isOut } from './kit'
import { FoodIcon } from './icons'

export function Detail({ item, all, cats, cart, fav, onFav, onClose, onOpen, onCart }: {
  item: MenuItem; all: MenuItem[]; cats: Category[]; cart: Cart; fav: boolean
  onFav: () => void; onClose: () => void; onOpen: (id: number) => void; onCart: () => void
}) {
  const toast = useToast()
  const inCart = cart.lines[item.id] ?? 0
  const out = isOut(item)
  const max = Math.max(1, item.available_portions)
  const [qty, setQty] = useState(() => Math.min(inCart || 1, max))
  const [extras, setExtras] = useState<number[]>([])
  const cat = cats.find(c => c.id === item.category_id)
  const food = foodFor(item.name, cat?.name)

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h)
  }, [onClose])

  /** Cheaper dishes from other categories, offered as add-ons. */
  const addons = useMemo(() => all
    .filter(i => i.id !== item.id && !isOut(i) && i.category_id !== item.category_id)
    .sort((a, b) => Number(a.price) - Number(b.price))
    .slice(0, 4), [all, item])

  const extrasTotal = extras.reduce((s, id) => s + Number(addons.find(a => a.id === id)?.price ?? 0), 0)
  const total = qty * Number(item.price) + extrasTotal
  const unchanged = inCart > 0 && inCart === qty && extras.length === 0

  const share = async () => {
    const url = new URL(window.location.href)
    url.searchParams.set('dish', String(item.id))
    try {
      if (navigator.share && window.matchMedia?.('(pointer: coarse)').matches) { await navigator.share({ title: item.name, url: url.toString() }); return }
      await navigator.clipboard.writeText(url.toString()); toast(t('shop:detail.copied'))
    } catch { /* cancelled */ }
  }
  const commit = () => {
    if (unchanged) { onCart(); return }
    cart.setQty(item.id, qty)
    for (const id of extras) {
      const a = addons.find(x => x.id === id)
      if (a) cart.setQty(a.id, Math.min((cart.lines[a.id] ?? 0) + 1, a.available_portions))
    }
    toast(inCart ? t('shop:detail.updated') : t('shop:detail.added', { name: item.name }))
    onClose()
  }
  const remove = () => { cart.setQty(item.id, 0); toast(t('shop:detail.removed', { name: item.name })); onClose() }

  return (
    <div className="shop s-detail" role="dialog" aria-modal="true" aria-label={item.name}>
      <div className="s-screen">
        <div className="s-detail-top">
          <Round onClick={onClose} aria-label={t('shop:a11y.back')}><ArrowLeft /></Round>
          <span className="grow" />
          <Round className={fav ? 'on' : ''} onClick={onFav} aria-pressed={fav} aria-label={fav ? t('shop:a11y.unfav', { name: item.name }) : t('shop:a11y.fav', { name: item.name })}><Heart /></Round>
          <Round onClick={() => void share()} aria-label={t('shop:detail.share')}><Share2 /></Round>
        </div>

        <div className="s-hero">
          <span className="leaf a" aria-hidden="true"><Leaf /></span>
          <div className="plate"><Pic item={item} cats={cats} /></div>
          <span className="leaf b" aria-hidden="true"><Leaf /></span>
        </div>

        <h1>{item.name}</h1>
        <div className="s-by">
          <span className="logo" aria-hidden="true"><FoodIcon kind={food} /></span>
          <span>{cat?.name ?? t('shop:home.other')}</span>
          {!!item.prep_minutes && <><span className="dt" /><span className="st"><Clock style={{ color: 'var(--s-acc)', fill: 'none' }} />{t('shop:card.min', { n: item.prep_minutes })}</span></>}
          <span className="dt" />
          <span className="st"><Flame style={{ color: 'var(--s-flame)', fill: 'var(--s-flame)' }} />{out ? t('shop:card.soldOut') : t('shop:card.left', { count: item.available_portions })}</span>
        </div>
        {item.description && <p className="s-desc">{item.description}</p>}
        {((item.dietary?.length ?? 0) + (item.allergens?.length ?? 0)) > 0 && (
          <div className="s-tags" aria-label={t('common:tags.info')}>
            {item.dietary?.map(x => <span key={x}>{tagIcon(x)}{tagLabel(x)}</span>)}
            {item.allergens?.map(x => <span key={x} className="alg" title={t('common:tags.contains', { tag: tagLabel(x) })}>{tagIcon(x)}{tagLabel(x)}</span>)}
          </div>
        )}

        {!out && addons.length > 0 && <>
          <h2 className="s-h3">{t('shop:detail.extras')}</h2>
          <div className="s-addons">
            {addons.map(a => {
              const on = extras.includes(a.id)
              return (
                <div key={a.id} className="s-addon" role="checkbox" aria-checked={on} tabIndex={0}
                  onClick={() => setExtras(x => on ? x.filter(i => i !== a.id) : [...x, a.id])}
                  onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setExtras(x => on ? x.filter(i => i !== a.id) : [...x, a.id]) } }}>
                  <span className="im" onClick={e => { e.stopPropagation(); onOpen(a.id) }} title={t('shop:a11y.open', { name: a.name })}><Pic item={a} cats={cats} sm /></span>
                  <span className="t"><b>{a.name}</b><small>{t('shop:detail.onePortion')} <em>+{money(a.price)}</em></small></span>
                  <span className={`s-check ${on ? 'on' : ''}`} aria-hidden="true"><Check /></span>
                </div>
              )
            })}
          </div>
        </>}
      </div>

      <div className="s-buybar">
        {out ? <button type="button" className="s-btn block" disabled>{t('shop:card.soldOut')}</button> : <>
          <div className="s-qty">
            {qty <= 1
              ? <button type="button" className="del" disabled={!inCart} onClick={remove} aria-label={t('shop:detail.remove', { name: item.name })}><Trash2 /></button>
              : <button type="button" onClick={() => setQty(q => q - 1)} aria-label={t('shop:a11y.less', { name: item.name })}><Minus /></button>}
            <span aria-live="polite">{qty}</span>
            <button type="button" disabled={qty >= item.available_portions} onClick={() => setQty(q => q + 1)} aria-label={t('shop:a11y.more', { name: item.name })}><Plus /></button>
          </div>
          <button type="button" className="s-btn" onClick={commit}>
            <span className="lbl">{unchanged ? t('shop:detail.viewCart') : inCart ? t('shop:detail.update') : t('shop:detail.addToCart')}</span>
            <span className="sep" /><span>{money(total)}</span>
          </button>
        </>}
      </div>
    </div>
  )
}
