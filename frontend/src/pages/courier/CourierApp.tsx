import { lazy, Suspense, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Banknote, Bike, Check, CircleCheck, Clock, Copy, History, ListTodo, LogOut, MapPin, MessageSquareText, Navigation, PackageCheck,
  PackageSearch, Phone, Route as RouteIcon, Undo2, UserRound, Wallet,
} from 'lucide-react'
import { Courier } from '../../api'
import type { CourierCard, LatLon } from '../../api'
import { useAuth } from '../../auth'
import { useToast } from '../../components/ui'
import { dateTime, longDate, money, orderCode, time } from '../../lib/format'
import { t, usePageTitle } from '../../i18n'
import LangSwitcher from '../../i18n/LangSwitcher'
import { ThemeIconToggle } from '../../theme/ThemeToggle'
import { Chat } from '../../shop/Chat'
import { Empty, useConfirm, useContact } from '../../shop/kit'
import { Page, TabBar } from '../../shop/TabBar'
import { dist, geocode, streetOnly } from './geo'
import '../../shop/shop.css'
import './courier.css'

const Navigator = lazy(() => import('./Navigator'))
const Earnings = lazy(() => import('./Earnings'))

type Tab = 'available' | 'mine' | 'earnings' | 'history'
const COURIER_TABS: [Tab, typeof Wallet][] = [['available', PackageSearch], ['mine', ListTodo], ['earnings', Wallet], ['history', History]]
type Step = 'claim' | 'release' | 'pickup' | 'deliver'
const TASHKENT: LatLon = { lat: 41.3111, lon: 69.2797 }
const ROAD = 1.3                                 // straight line → rough road distance

/** "≈ 4.5 km": the trip length before the road route is known. */
const km = (m: number) => t('courier:card.km', { v: (Math.round(m * ROAD / 100) / 10).toLocaleString() })

/** The courier's own app: deliveries to take, the ones they carry (with navigation, the guest's phone and chat), earnings and history. */
export default function CourierApp() {
  usePageTitle(t('courier:title'))
  const { user, logout } = useAuth()
  const nav = useNavigate(); const qc = useQueryClient(); const toast = useToast()
  const [tab, setTab] = useState<Tab>('available')
  const [chatFor, setChatFor] = useState<number | null>(null)
  const [navFor, setNavFor] = useState<number | null>(null)
  const [ask, confirmDialog] = useConfirm()
  const [contact, contactDialog] = useContact()
  const board = useQuery({ queryKey: ['courier-board'], queryFn: Courier.board, refetchInterval: 5000, retry: false })
  const b = board.data
  // the restaurant on the map: its saved location, else its address looked up once
  const cafeQ = useQuery({
    queryKey: ['courier-cafe', b?.cafe?.address], enabled: !!b, staleTime: Infinity,
    queryFn: async (): Promise<LatLon> => b?.cafe?.lat != null && b.cafe.lon != null ? { lat: b.cafe.lat, lon: b.cafe.lon }
      : (await geocode(streetOnly(b?.cafe?.address ?? '')).catch(() => null)) ?? TASHKENT,
  })
  const cafe = useMemo(() => cafeQ.data ?? null, [cafeQ.data])
  const act = useMutation({
    mutationFn: (v: { id: number; step: Step; code?: string }) => v.step === 'deliver' ? Courier.deliver(v.id, v.code) : Courier[v.step](v.id),
    onSuccess: (_r, v) => {
      toast(t(`courier:toast.${v.step}`))
      if (v.step === 'claim') setTab('mine')
      if (v.step === 'deliver') { setNavFor(null); void qc.invalidateQueries({ queryKey: ['courier-earnings'] }) }
    },
    onError: (e: Error) => toast(e.message, 'error'),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['courier-board'] }),
  })
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); toast(t('courier:card.copied')) } catch { /* the text stays on screen */ } }

  const giveBack = (c: CourierCard) => ask({ title: t('courier:confirm.giveBackTitle'), text: t('courier:confirm.giveBackText'), yes: t('courier:card.giveBack'), no: t('courier:confirm.keep'), icon: <Undo2 /> }, () => act.mutate({ id: c.id, step: 'release' }))
  const handOver = (c: CourierCard) => ask({
    title: t('courier:confirm.deliverTitle'), text: c.paid ? t('courier:confirm.deliverPaid') : t('courier:confirm.deliverCash', { amount: money(c.total) }),
    yes: t('courier:card.deliver'), no: t('courier:confirm.notYet'), icon: <PackageCheck />, tone: 'ok', codeLabel: t('courier:confirm.codeLabel'),
  }, code => act.mutate({ id: c.id, step: 'deliver', code }))

  const chatCard = b?.mine.find(c => c.id === chatFor) ?? null
  const navCard = b?.mine.find(c => c.id === navFor) ?? null
  const cashOnHand = b?.mine.filter(c => !c.paid && c.status === 'out_for_delivery').reduce((a, c) => a + Number(c.total), 0) ?? 0
  const list = b && tab !== 'earnings' ? b[tab] : undefined
  const days = useMemo(() => {                       // history grouped by day, with what each day earned
    const out: { day: string; cards: CourierCard[]; earned: number }[] = []
    for (const c of b?.history ?? []) {
      const day = (c.served_at ?? c.created_at).slice(0, 10)
      const g = out[out.length - 1]?.day === day ? out[out.length - 1] : (out.push({ day, cards: [], earned: 0 }), out[out.length - 1])
      g.cards.push(c); g.earned += Number(c.delivery_fee)
    }
    return out
  }, [b?.history])

  const card = (c: CourierCard) => (
    <article key={c.id} className={`c-card ${tab}`}>
      <div className="hd">
        <b>{orderCode(c.id)}</b>
        {c.status === 'out_for_delivery' ? <span className="chip way"><Bike />{t('courier:card.onTheWay')}</span>
          : tab === 'mine' ? <span className="chip wait"><Clock />{t('courier:card.waiting')}</span>
            : <span className="chip wait"><Clock />{t('courier:card.readyAt', { time: time(c.ready_at) })}</span>}
        <span className="fee" title={t('courier:card.youEarn')}>+{money(c.delivery_fee)}</span>
      </div>

      {tab === 'available' && (
        <div className="trip">
          <span className="dot a" aria-hidden="true" /><span className="lbl">{b?.cafe?.name}</span>
          <span className="line" aria-hidden="true" />
          <span className="dot b" aria-hidden="true" /><span className="lbl">{c.area || '—'}</span>
          {c.approx && cafe && <span className="len"><RouteIcon />{km(dist(cafe, c.approx))}</span>}
        </div>
      )}
      {tab === 'mine' && (
        <>
          <div className="guest">
            <span className="av" aria-hidden="true"><UserRound /></span>
            <div><b>{c.customer_name}</b><small>{c.customer_phone}</small></div>
            <button type="button" className="s-round" onClick={() => contact('guest', c.customer_phone ?? '')} disabled={!c.customer_phone} aria-label={t('courier:card.call')} title={t('courier:card.call')}><Phone /></button>
            <button type="button" className="s-round chat" onClick={() => setChatFor(c.id)} aria-label={t('courier:card.chat')} title={t('courier:card.chat')}><MessageSquareText />{!!c.unread && <i>{c.unread}</i>}</button>
          </div>
          <p className="area"><MapPin /><span>{c.address}{c.dest && cafe && <small> · {km(dist(cafe, c.dest))}</small>}{!c.dest && <em className="nopin">{t('courier:card.noPin')}</em>}</span>
            <button type="button" className="copy" onClick={() => void copy(c.address ?? '')} aria-label={t('courier:card.copyAddr')} title={t('courier:card.copyAddr')}><Copy /></button></p>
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
          <button type="button" className="s-btn block navi" disabled={!cafe} onClick={() => setNavFor(c.id)}>
            <Navigation />{c.status === 'ready' ? t('courier:card.navCafe') : t('courier:card.navCustomer')}
          </button>
          {c.status === 'ready'
            ? <div className="row two"><button type="button" className="s-btn light" disabled={act.isPending} onClick={() => giveBack(c)}><Undo2 />{t('courier:card.giveBack')}</button>
              <button type="button" className="s-btn light" disabled={act.isPending} onClick={() => act.mutate({ id: c.id, step: 'pickup' })}><PackageCheck />{t('courier:card.pickup')}</button></div>
            : <button type="button" className="s-btn block done" disabled={act.isPending} onClick={() => handOver(c)}><PackageCheck />{t('courier:card.deliver')}</button>}
        </>
      )}
    </article>
  )

  return (
    <div className="shop c-app">
      {confirmDialog}{contactDialog}
      {navCard && cafe && createPortal(
        <Suspense fallback={<div className="shop cn" />}>
          <Navigator card={navCard} cafe={cafe} busy={act.isPending} onClose={() => setNavFor(null)}
            onCall={() => contact('guest', navCard.customer_phone ?? '')} onChat={() => setChatFor(navCard.id)}
            onPickup={() => act.mutate({ id: navCard.id, step: 'pickup' })} onDeliver={() => handOver(navCard)} />
        </Suspense>, document.body)}
      {/* after the navigator, so the chat opens on top of it */}
      {chatCard && createPortal(<Chat orderId={chatCard.id} side="staff" channel="delivery" cafe="" onClose={() => { setChatFor(null); void qc.invalidateQueries({ queryKey: ['courier-board'] }) }}
        onCall={chatCard.customer_phone ? () => contact('guest', chatCard.customer_phone!) : undefined} />, document.body)}

      <header className="c-head">
        <span className="av" aria-hidden="true"><Bike /></span>
        <div className="who"><b>{user?.name}</b><small>{b?.me.phone ?? user?.phone}</small></div>
        <LangSwitcher /><ThemeIconToggle />
        <button type="button" className="s-round ghost" onClick={() => void logout().then(() => nav('/login'))} aria-label={t('courier:signOut')} title={t('courier:signOut')}><LogOut /></button>
      </header>

      <Page page={tab} index={COURIER_TABS.findIndex(([k]) => k === tab)}>
      {tab !== 'earnings' && (
        <button type="button" className="c-today" onClick={() => setTab('earnings')}>
          <div className="main"><small>{t('courier:stats.earnedToday')}</small><b>{b ? money(b.stats.earned_today) : '–'}</b></div>
          <div className="mini"><b>{b?.stats.today ?? '–'}</b><span>{t('courier:stats.today')}</span></div>
          <div className="mini"><b>{b?.mine.length ?? '–'}</b><span>{t('courier:stats.active')}</span></div>
          {cashOnHand > 0 && <p className="cash"><Banknote />{t('courier:stats.cashOnWay', { amount: money(cashOnHand) })}</p>}
        </button>
      )}

      <main className="c-list">
        {tab === 'earnings' ? <Suspense fallback={<div className="s-skel" style={{ height: 300 }} />}><Earnings /></Suspense> : <>
          <h1 className="c-title">{t(`courier:tabs.${tab}`)}</h1>
          {board.error && <Empty art={<Bike />} title={(board.error as Error).message} text="" action={<button type="button" className="s-btn sm" onClick={() => void board.refetch()}>{t('shop:common.retry')}</button>} />}
          {!board.error && !b && [0, 1].map(i => <div key={i} className="s-skel" style={{ height: 150 }} />)}
          {b && list?.length === 0 && <Empty art={<Bike />} title={t(`courier:${tab}.empty`)} text={t(`courier:${tab}.hint`)} />}
          {tab === 'history' ? days.map(g => (
            <section key={g.day} className="c-day">
              <header><b>{longDate(g.day)}</b><span>{t('courier:history.dayTotal', { n: g.cards.length, amount: money(g.earned) })}</span></header>
              {g.cards.map(c => (
                <div key={c.id} className="c-row">
                  <span className="ok" aria-hidden="true"><CircleCheck /></span>
                  <div><b>{orderCode(c.id)} · {c.customer_name}</b><small>{c.served_at ? dateTime(c.served_at) : ''} · {money(c.total)}</small></div>
                  <span className="fee">+{money(c.delivery_fee)}</span>
                </div>
              ))}
            </section>
          )) : list?.map(card)}
        </>}
      </main>
      </Page>

      <TabBar className="c-nav" label={t('courier:title')} active={tab} onSelect={k => { setTab(k); window.scrollTo({ top: 0 }) }}
        items={COURIER_TABS.map(([k, I]) => ({ key: k, icon: <I />, label: t(`courier:tabs.${k}`),
          badge: k === 'available' || k === 'mine' ? b?.[k].length : undefined, dot: k === 'mine' && !!b?.mine.some(c => c.unread) }))} />
    </div>
  )
}
