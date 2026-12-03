import { useState } from 'react'
import { BadgePercent, Bike, Check, LoaderCircle, NotebookPen, ShoppingBasket, Store, Trash2, X } from 'lucide-react'
import { Public } from '../api'
import type { Category, Channel, MenuItem } from '../api'
import { cartTotals } from '../components/menu/MenuBrowser'
import type { Cart } from '../components/menu/useCart'
import { useToast } from '../components/ui'
import { money } from '../lib/format'
import { t } from '../i18n'
import { Empty, Head, Pic, Round, Stepper, useConfirm } from './kit'
import { usePromo } from './promo'
import type { PromoState } from './promo'
import type { ShopProps } from './ShopApp'

/** Promo-code row: type a code and Apply; once applied it shows the saving (or why it no longer applies). */
export function PromoRow({ cart, channel, promo }: { cart: Cart; channel: Channel; promo: PromoState }) {
  const toast = useToast()
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const apply = async () => {
    const code = draft.trim().toUpperCase()
    if (!code) return
    setBusy(true); setErr('')
    try {
      const r = await Public.checkPromo({ code, channel, items: Object.entries(cart.lines).map(([id, qty]) => ({ menu_id: Number(id), qty })) })
      cart.setPromo(r.code); setDraft('')
      toast(t('shop:promo.applied', { code: r.code, amount: money(r.discount) }))
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  if (cart.promo) {
    return (
      <div className={`s-promo applied ${promo.error ? 'bad' : ''}`}>
        <BadgePercent />
        <span className="pc">
          <b>{cart.promo}</b>
          <small>{promo.checking && !promo.valid ? t('shop:promo.checking') : promo.error || t('shop:promo.saving', { amount: money(promo.discount) })}</small>
        </span>
        <button type="button" className="s-round ghost" onClick={() => cart.setPromo('')} aria-label={t('shop:promo.remove', { code: cart.promo })}><X /></button>
      </div>
    )
  }
  return (
    <>
      <form className="s-promo" onSubmit={e => { e.preventDefault(); void apply() }}>
        <BadgePercent />
        <input value={draft} onChange={e => { setDraft(e.target.value.toUpperCase().replace(/\s/g, '')); setErr('') }} placeholder={t('shop:promo.placeholder')}
          aria-label={t('shop:promo.placeholder')} maxLength={30} autoCapitalize="characters" autoComplete="off" spellCheck={false} />
        <button type="submit" className="s-btn" disabled={!draft.trim() || busy}>{busy ? <LoaderCircle className="spin" /> : t('shop:cart.apply')}</button>
      </form>
      {err && <p className="s-err" style={{ padding: '8px 24px 0', textAlign: 'left' }}>{err}</p>}
    </>
  )
}

export function CartView({ scope, cart, fee, service, mode, checkout, cats, items, onBack, onOpen, onBrowse }: ShopProps & {
  cats: Category[]; items: MenuItem[] | undefined; onBack: () => void; onOpen: (id: number) => void; onBrowse: () => void
}) {
  const { total, lines, count } = cartTotals(cart, items)
  const channel: Channel = scope === 'dine_in' ? 'dine_in' : mode?.value ?? 'pickup'
  const promo = usePromo(cart, channel)
  const [note, setNote] = useState(cart.note)
  const saved = note.trim() === cart.note.trim() && !!cart.note.trim()
  const feeValue = fee?.value ?? 0
  const grand = total - promo.discount + feeValue
  const [ask, dialog] = useConfirm()
  const clearAll = () => ask({ title: t('shop:cart.clearConfirm'), text: t('shop:confirm.clearText'), yes: t('shop:confirm.clearYes'), no: t('shop:confirm.keep') }, () => cart.clear())
  const catName = (i: MenuItem) => cats.find(c => c.id === i.category_id)?.name ?? ''

  return (
    <>
      {dialog}
      <Head title={t('shop:cart.title')} onBack={onBack}
        right={<Round onClick={clearAll} disabled={!lines.length} aria-label={t('shop:cart.clear')} style={!lines.length ? { opacity: .4 } : undefined}><Trash2 /></Round>} />

      {items && lines.length === 0 ? (
        <Empty art={<ShoppingBasket />} title={t('shop:cart.emptyTitle')} text={t('shop:cart.emptyText')} action={<button type="button" className="s-btn sm" onClick={onBrowse}>{t('shop:cart.browse')}</button>} />
      ) : <>
        <div className="s-lines">
          {!items && [0, 1].map(i => <div key={i} className="s-skel" style={{ height: 114 }} />)}
          {lines.map(({ item, qty }) => (
            <article key={item.id} className="s-line">
              <div className="im" onClick={() => onOpen(item.id)}><Pic item={item} cats={cats} /></div>
              <div className="b">
                <h3 onClick={() => onOpen(item.id)}>{item.name}</h3>
                <small>{catName(item) || t('shop:cart.each', { price: money(item.price) })}</small>
                <div className="f">
                  <b>{money(qty * Number(item.price))}</b>
                  <Stepper qty={qty} max={item.available_portions} onChange={n => cart.setQty(item.id, n)} name={item.name} />
                </div>
              </div>
            </article>
          ))}
        </div>

        {mode && (
          <div className="s-mode" role="radiogroup" aria-label={t('shop:cart.orderType')}>
            <button type="button" role="radio" aria-checked={mode.value === 'pickup'} className={mode.value === 'pickup' ? 'on' : ''} onClick={() => mode.set('pickup')}><Store />{t('common:channel.pickup')}</button>
            <button type="button" role="radio" aria-checked={mode.value === 'delivery'} className={mode.value === 'delivery' ? 'on' : ''} onClick={() => mode.set('delivery')}><Bike />{t('common:channel.delivery')}</button>
          </div>
        )}

        <PromoRow cart={cart} channel={channel} promo={promo} />

        <form className="s-promo" onSubmit={e => { e.preventDefault(); cart.setNote(note.trim()) }}>
          <NotebookPen />
          <input value={note} onChange={e => setNote(e.target.value)} placeholder={t('shop:cart.notePh')} aria-label={t('shop:cart.notePh')} maxLength={300} />
          <button type="submit" className="s-btn" disabled={!note.trim() && !cart.note}>{saved ? <><Check />{t('shop:cart.saved')}</> : t('shop:cart.saveNote')}</button>
        </form>

        <div className="s-sum">
          <div><span>{t('shop:cart.subtotal')}</span><span>{money(total)}</span></div>
          {promo.valid && <div className="disc"><span>{t('shop:promo.line', { code: promo.code })}</span><span>−{money(promo.discount)}</span></div>}
          {fee ? <div><span>{fee.label}</span><span>{feeValue ? money(feeValue) : t('shop:cart.free')}</span></div>
            : service ? <div><span>{service.label}</span><span>{service.value}</span></div> : null}
          <div className="tot"><span>{t('shop:cart.total')}</span><span>{money(grand)}</span></div>
        </div>
      </>}

      {lines.length > 0 && (
        <div className="s-cta">
          {checkout.error && <p className="s-err">{checkout.error}</p>}
          {checkout.disabledReason && <p className="s-hint">{checkout.disabledReason}</p>}
          <button type="button" className="s-btn block" disabled={!count || checkout.busy || !!checkout.disabledReason} onClick={checkout.onClick}>
            {checkout.busy ? t('shop:cart.working') : <>{checkout.label}<span className="sep" />{money(grand)}</>}
          </button>
        </div>
      )}
    </>
  )
}
