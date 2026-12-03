import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bike, Check, CircleCheck, Clock, Copy, LogOut, MapPin, MessageSquareText, PackageCheck, Phone, Banknote, Undo2, UserRound } from 'lucide-react'
import { Courier } from '../../api'
import type { CourierCard } from '../../api'
import { useAuth } from '../../auth'
import { useToast } from '../../components/ui'
import { dateTime, money, orderCode, time } from '../../lib/format'
import { t, usePageTitle } from '../../i18n'
import LangSwitcher from '../../i18n/LangSwitcher'
import { ThemeIconToggle } from '../../theme/ThemeToggle'
import { Chat } from '../../shop/Chat'
import { Empty, useConfirm, useContact } from '../../shop/kit'
import '../../shop/shop.css'
import './courier.css'

type Tab = 'available' | 'mine' | 'history'
type Step = 'claim' | 'release' | 'pickup' | 'deliver'

/** The courier's own app: ready deliveries to take, the ones they carry (with the guest's phone, address and chat), and a short history. */
export default function CourierApp() {
  usePageTitle(t('courier:title'))
  const { user, logout } = useAuth()
  const nav = useNavigate(); const qc = useQueryClient(); const toast = useToast()
  const [tab, setTab] = useState<Tab>('available')
  const [chatFor, setChatFor] = useState<CourierCard | null>(null)
  const [ask, confirmDialog] = useConfirm()
  const [contact, contactDialog] = useContact()
  const board = useQuery({ queryKey: ['courier-board'], queryFn: Courier.board, refetchInterval: 5000, retry: false })
  const act = useMutation({
    mutationFn: (v: { id: number; step: Step }) => Courier[v.step](v.id),
    onSuccess: (_r, v) => { toast(t(`courier:toast.${v.step}`)); if (v.step === 'claim') setTab('mine') },
    onError: (e: Error) => toast(e.message, 'error'),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['courier-board'] }),
  })
  const b = board.data
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); toast(t('courier:card.copied')) } catch { /* the text stays on screen */ } }

  const giveBack = (c: CourierCard) => ask({ title: t('courier:confirm.giveBackTitle'), text: t('courier:confirm.giveBackText'), yes: t('courier:card.giveBack'), no: t('courier:confirm.keep'), icon: <Undo2 /> }, () => act.mutate({ id: c.id, step: 'release' }))
  const handOver = (c: CourierCard) => ask({
    title: t('courier:confirm.deliverTitle'), text: c.paid ? t('courier:confirm.deliverPaid') : t('courier:confirm.deliverCash', { amount: money(c.total) }),
    yes: t('courier:card.deliver'), no: t('courier:confirm.notYet'), icon: <PackageCheck />, tone: 'ok',
  }, () => act.mutate({ id: c.id, step: 'deliver' }))

  const list = b ? b[tab] : undefined
  return (
    <div className="shop c-app">
      {confirmDialog}{contactDialog}
      {chatFor && createPortal(<Chat orderId={chatFor.id} side="staff" channel="delivery" cafe="" onClose={() => { setChatFor(null); void qc.invalidateQueries({ queryKey: ['courier-board'] }) }}
        onCall={chatFor.customer_phone ? () => contact('guest', chatFor.customer_phone!) : undefined} />, document.body)}

      <header className="c-head">
        <span className="av" aria-hidden="true"><Bike /></span>
        <div className="who"><b>{user?.name}</b><small>{b?.me.phone ?? user?.phone}</small></div>
        <LangSwitcher /><ThemeIconToggle />
        <button type="button" className="s-round ghost" onClick={() => void logout().then(() => nav('/login'))} aria-label={t('courier:signOut')} title={t('courier:signOut')}><LogOut /></button>
      </header>

      <div className="c-stats">
        <div><b>{b?.stats.today ?? '–'}</b><span>{t('courier:stats.today')}</span></div>
        <div><b>{b?.stats.total ?? '–'}</b><span>{t('courier:stats.total')}</span></div>
        <div><b>{b?.mine.length ?? '–'}</b><span>{t('courier:stats.active')}</span></div>
      </div>

      <nav className="c-tabs" role="tablist" aria-label={t('courier:title')}>
        {(['available', 'mine', 'history'] as Tab[]).map(k => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {t(`courier:tabs.${k}`)}{k !== 'history' && !!b?.[k].length && <i>{b[k].length}</i>}
            {k === 'mine' && !!b?.mine.some(c => c.unread) && <em aria-hidden="true" />}
          </button>
        ))}
      </nav>

      <main className="c-list">
        {board.error && <Empty art={<Bike />} title={(board.error as Error).message} text="" action={<button type="button" className="s-btn sm" onClick={() => void board.refetch()}>{t('shop:common.retry')}</button>} />}
        {!board.error && !b && [0, 1].map(i => <div key={i} className="s-skel" style={{ height: 150 }} />)}
        {b && list?.length === 0 && <Empty art={<Bike />} title={t(`courier:${tab}.empty`)} text={t(`courier:${tab}.hint`)} />}
        {list?.map(c => (
          <article key={c.id} className={`c-card ${tab}`}>
            <div className="top">
              <b>{orderCode(c.id)}</b>
              {tab === 'history' ? <span className="chip ok"><CircleCheck />{t('courier:card.done')}</span>
                : c.status === 'out_for_delivery' ? <span className="chip way"><Bike />{t('courier:card.onTheWay')}</span>
                  : tab === 'mine' ? <span className="chip wait"><Clock />{t('courier:card.waiting')}</span>
                    : <span className="chip wait"><Clock />{t('courier:card.readyAt', { time: time(c.ready_at) })}</span>}
            </div>

            {tab === 'available' && <p className="area"><MapPin />{c.area || '—'}</p>}
            {tab !== 'available' && (
              <div className="guest">
                <span className="av" aria-hidden="true"><UserRound /></span>
                <div><b>{c.customer_name}</b>{tab === 'history' ? <small>{c.served_at ? dateTime(c.served_at) : ''}</small> : <small>{c.customer_phone}</small>}</div>
              </div>
            )}
            {tab === 'mine' && (
              <>
                <p className="area"><MapPin />{c.address}</p>
                <div className="row">
                  {c.map_link && <a className="s-btn sm light" href={c.map_link} target="_blank" rel="noreferrer"><MapPin />{t('courier:card.map')}</a>}
                  <button type="button" className="s-btn sm light" onClick={() => void copy(c.address ?? '')}><Copy />{t('courier:card.copyAddr')}</button>
                </div>
                {c.note && <p className="note"><b>{t('courier:card.note')}:</b> {c.note}</p>}
              </>
            )}

            <p className="items">{c.items.map(i => `${i.qty}× ${i.name}`).join(', ')}</p>
            <div className="sum">
              <span>{t('courier:card.items', { n: c.items.reduce((a, i) => a + i.qty, 0) })}</span>
              <b>{money(c.total)}</b>
            </div>
            {tab === 'mine' && (c.paid
              ? <p className="pay paid"><Check />{t('courier:card.paid')}</p>
              : <p className="pay cash"><Banknote />{t('courier:card.collect', { amount: money(c.total) })}</p>)}

            {tab === 'available' && <button type="button" className="s-btn block" disabled={act.isPending} onClick={() => act.mutate({ id: c.id, step: 'claim' })}>{t('courier:card.take')}</button>}
            {tab === 'mine' && (
              <>
                <div className="row two">
                  <button type="button" className="s-btn light chat" onClick={() => setChatFor(c)}><MessageSquareText />{t('courier:card.chat')}{!!c.unread && <i>{c.unread}</i>}</button>
                  <button type="button" className="s-btn light" onClick={() => contact('guest', c.customer_phone ?? '')} disabled={!c.customer_phone}><Phone />{t('courier:card.call')}</button>
                </div>
                {c.status === 'ready'
                  ? <div className="row two"><button type="button" className="s-btn light" disabled={act.isPending} onClick={() => giveBack(c)}><Undo2 />{t('courier:card.giveBack')}</button>
                    <button type="button" className="s-btn" disabled={act.isPending} onClick={() => act.mutate({ id: c.id, step: 'pickup' })}>{t('courier:card.pickup')}</button></div>
                  : <button type="button" className="s-btn block done" disabled={act.isPending} onClick={() => handOver(c)}><PackageCheck />{t('courier:card.deliver')}</button>}
              </>
            )}
          </article>
        ))}
      </main>
    </div>
  )
}
