import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Banknote, Bell, BellOff, BellRing, Check, ConciergeBell, CreditCard, HandPlatter, LayoutGrid, LogOut, Receipt, UtensilsCrossed } from 'lucide-react'
import { Waiter } from '../../api'
import type { Order, WaiterCall, WaiterTable } from '../../api'
import { useAuth } from '../../auth'
import { useToast } from '../../components/ui'
import { money, orderCode, time } from '../../lib/format'
import { useStaffAlerts } from '../../lib/alerts'
import type { Alert } from '../../lib/alerts'
import { t } from '../../i18n'
import LangSwitcher from '../../i18n/LangSwitcher'
import { ThemeIconToggle } from '../../theme/ThemeToggle'
import { Empty } from '../../shop/kit'
import { Page, TabBar } from '../../shop/TabBar'
import '../../shop/shop.css'
import '../courier/courier.css'
import './waiter.css'

type Tab = 'calls' | 'serve' | 'tables'
const TABS: [Tab, typeof Bell][] = [['calls', BellRing], ['serve', HandPlatter], ['tables', LayoutGrid]]

const callKey = (c: WaiterCall) => `${c.kind}:${c.session_id}:${c.at}`

/** The waiter's app: guests calling a waiter or asking for the bill, dishes ready to carry out, and the tables they look after. */
export default function WaiterApp() {
  const { user, logout } = useAuth()
  const nav = useNavigate(); const qc = useQueryClient(); const toast = useToast()
  const [tab, setTab] = useState<Tab>('calls')
  const [payFor, setPayFor] = useState<number | null>(null)
  const board = useQuery({ queryKey: ['waiter-board'], queryFn: Waiter.board, refetchInterval: 4000, refetchIntervalInBackground: true, retry: false })
  const b = board.data

  // a ready dish is an alert too: the waiter should carry it out while it is hot
  const alerts = useMemo<Alert[] | undefined>(() => b && [
    ...b.calls.map(c => ({ key: callKey(c), title: c.label, body: c.kind === 'bill' ? t('waiter:alert.bill') : t('waiter:alert.waiter') })),
    ...b.serve.map(o => ({ key: `serve:${o.id}`, title: o.table_no ? t('waiter:table', { n: o.table_no }) : orderCode(o.id), body: t('waiter:alert.ready') })),
  ], [b])
  const alert = useStaffAlerts(alerts, t('waiter:title'))

  const act = useMutation({
    mutationFn: async (v: { kind: 'ack' | 'served' | 'take' | 'release' | 'pay'; id: number; method?: 'cash' | 'card' }) => {
      if (v.kind === 'ack') return Waiter.ack(v.id)
      if (v.kind === 'served') return Waiter.served(v.id)
      if (v.kind === 'take') return Waiter.take(v.id)
      if (v.kind === 'release') return Waiter.release(v.id)
      return Waiter.pay(v.id, v.method!)
    },
    onSuccess: (_r, v) => { toast(t(`waiter:toast.${v.kind}`)); if (v.kind === 'pay') setPayFor(null) },
    onError: (e: Error) => toast(e.message, 'error'),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['waiter-board'] }),
  })

  const mine = b?.tables.filter(x => x.mine) ?? []
  const counts: Record<Tab, number | undefined> = { calls: b?.calls.length, serve: b?.serve.length, tables: mine.length || undefined }

  const payButtons = (sessionId: number) => payFor === sessionId
    ? <div className="row two">
        <button type="button" className="s-btn light" disabled={act.isPending} onClick={() => act.mutate({ kind: 'pay', id: sessionId, method: 'cash' })}><Banknote />{t('waiter:cash')}</button>
        <button type="button" className="s-btn light" disabled={act.isPending} onClick={() => act.mutate({ kind: 'pay', id: sessionId, method: 'card' })}><CreditCard />{t('waiter:card')}</button>
      </div>
    : <button type="button" className="s-btn block" onClick={() => setPayFor(sessionId)}><Receipt />{t('waiter:takePayment')}</button>

  const callCard = (c: WaiterCall) => (
    <article key={callKey(c)} className={`c-card w-call ${c.kind}`}>
      <div className="hd">
        <b className="w-table">{c.label}</b>
        <span className={`chip ${c.kind === 'bill' ? 'way' : 'wait'}`}>{c.kind === 'bill' ? <Receipt /> : <ConciergeBell />}{t(`waiter:kind.${c.kind}`)}</span>
        <span className="w-when">{time(c.at)}</span>
      </div>
      {!c.mine && <p className="w-open">{t('waiter:openTable')}</p>}
      {c.kind === 'bill'
        ? <><div className="sum"><span>{t('waiter:toPay')}</span><b>{money(c.total ?? 0)}</b></div>{payButtons(c.session_id)}</>
        : <button type="button" className="s-btn block done" disabled={act.isPending} onClick={() => act.mutate({ kind: 'ack', id: c.session_id })}><Check />{t('waiter:onMyWay')}</button>}
    </article>
  )

  const serveCard = (o: Order) => (
    <article key={o.id} className="c-card">
      <div className="hd">
        <b className="w-table">{o.table_no ? t('waiter:table', { n: o.table_no }) : '—'}</b>
        <span className="chip way"><UtensilsCrossed />{t('waiter:ready')}</span>
        <span className="w-when">{orderCode(o.id)}</span>
      </div>
      <p className="items">{o.items.map(i => `${i.qty}× ${i.name}`).join(', ')}</p>
      {o.note && <p className="note"><b>{t('waiter:note')}:</b> {o.note}</p>}
      <button type="button" className="s-btn block done" disabled={act.isPending} onClick={() => act.mutate({ kind: 'served', id: o.id })}><HandPlatter />{t('waiter:served')}</button>
    </article>
  )

  const tableCard = (x: WaiterTable) => {
    const s = x.session
    return (
      <article key={x.table_no} className={`w-tbl${x.mine ? ' mine' : ''}${x.taken_by ? ' other' : ''}`}>
        <div className="top">
          <b>{x.label}</b>
          {s?.waiter_called_at && <span className="w-dot" title={t('waiter:kind.waiter')}><ConciergeBell /></span>}
          {s?.status === 'bill_requested' && <span className="w-dot bill" title={t('waiter:kind.bill')}><Receipt /></span>}
        </div>
        <small>{s ? t('waiter:tab', { amount: money(s.unpaid_total), n: s.orders.filter(o => o.status !== 'cancelled').length }) : t('waiter:free')}</small>
        {x.taken_by ? <small className="who">{t('waiter:takenBy', { name: x.taken_by })}</small>
          : x.mine ? <button type="button" className="s-btn xs light" disabled={act.isPending} onClick={() => act.mutate({ kind: 'release', id: x.table_no })}>{t('waiter:release')}</button>
            : <button type="button" className="s-btn xs" disabled={act.isPending} onClick={() => act.mutate({ kind: 'take', id: x.table_no })}>{t('waiter:take')}</button>}
        {x.mine && s && s.all_served && Number(s.unpaid_total) > 0 && <div className="pay">{payButtons(s.id)}</div>}
      </article>
    )
  }

  return (
    <div className="shop c-app w-app">
      <header className="c-head">
        <span className="av" aria-hidden="true"><ConciergeBell /></span>
        <div className="who"><b>{user?.name}</b><small>{t('waiter:myTables', { count: mine.length })}</small></div>
        <button type="button" className={`s-round${alert.on ? '' : ' ghost'}`} onClick={() => (alert.on ? alert.disable() : void alert.enable())}
          aria-pressed={alert.on} aria-label={alert.on ? t('waiter:alertsOff') : t('waiter:alertsOn')} title={alert.on ? t('waiter:alertsOff') : t('waiter:alertsOn')}>
          {alert.on ? <BellRing /> : <BellOff />}
        </button>
        <LangSwitcher /><ThemeIconToggle />
        <button type="button" className="s-round ghost" onClick={() => void logout().then(() => nav('/login'))} aria-label={t('waiter:signOut')} title={t('waiter:signOut')}><LogOut /></button>
      </header>

      {!alert.on && (
        <button type="button" className="w-enable" onClick={() => void alert.enable()}>
          <BellRing /><span><b>{t('waiter:enableTitle')}</b><small>{t('waiter:enableText')}</small></span>
        </button>
      )}
      {alert.on && alert.blocked && <p className="w-warn">{t('waiter:blocked')}</p>}

      <Page page={tab} index={TABS.findIndex(([k]) => k === tab)}>
        <main className="c-list">
          <h1 className="c-title">{t(`waiter:tabs.${tab}`)}</h1>
          {board.error && <Empty art={<ConciergeBell />} title={(board.error as Error).message} action={<button type="button" className="s-btn sm" onClick={() => void board.refetch()}>{t('shop:common.retry')}</button>} />}
          {!board.error && !b && [0, 1].map(i => <div key={i} className="s-skel" style={{ height: 130 }} />)}
          {b && tab === 'calls' && (b.calls.length ? b.calls.map(callCard) : <Empty art={<BellRing />} title={t('waiter:calls.empty')} text={t('waiter:calls.hint')} />)}
          {b && tab === 'serve' && (b.serve.length ? b.serve.map(serveCard) : <Empty art={<HandPlatter />} title={t('waiter:serve.empty')} text={t('waiter:serve.hint')} />)}
          {b && tab === 'tables' && <>
            <p className="w-help">{t('waiter:tables.hint')}</p>
            <div className="w-grid">{b.tables.map(tableCard)}</div>
          </>}
        </main>
      </Page>

      <TabBar className="c-nav" label={t('waiter:title')} active={tab} onSelect={k => { setTab(k); window.scrollTo({ top: 0 }) }}
        items={TABS.map(([k, I]) => ({ key: k, icon: <I />, label: t(`waiter:tabs.${k}`), badge: k === 'tables' ? undefined : counts[k] || undefined }))} />
    </div>
  )
}
