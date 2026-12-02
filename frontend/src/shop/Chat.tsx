import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Bike, Check, CheckCheck, Lock, MessageCircleMore, Phone, SendHorizontal, Store, UserRound } from 'lucide-react'
import { Chat as ChatApi } from '../api'
import type { ChatMessage, ChatThread } from '../api'
import { currentLang, t } from '../i18n'
import './shop.css'

const MAX = 1000
const dayKey = (iso: string) => new Date(iso).toDateString()
const hm = (iso: string) => new Date(iso).toLocaleTimeString(currentLang(), { hour: '2-digit', minute: '2-digit' })
function dayLabel(iso: string) {
  const d = new Date(iso), now = new Date(), y = new Date(now.getTime() - 86400000)
  if (d.toDateString() === now.toDateString()) return t('shop:chat.today')
  if (d.toDateString() === y.toDateString()) return t('shop:chat.yesterday')
  return d.toLocaleDateString(currentLang(), { day: 'numeric', month: 'long' })
}

type Row = { sep?: string; m?: ChatMessage; first?: boolean; last?: boolean }
/** Messages -> render rows: day separators, and first / last flags so consecutive bubbles of one sender group together. */
export function chatRows(msgs: ChatMessage[]): Row[] {
  const rows: Row[] = []
  msgs.forEach((m, i) => {
    const p = msgs[i - 1], n = msgs[i + 1]
    if (!p || dayKey(p.created_at) !== dayKey(m.created_at)) rows.push({ sep: dayLabel(m.created_at) })
    rows.push({ m, first: !p || p.sender !== m.sender || dayKey(p.created_at) !== dayKey(m.created_at), last: !n || n.sender !== m.sender || dayKey(n.created_at) !== dayKey(m.created_at) })
  })
  return rows
}

/** Read-only transcript for the owner's archive: the guest on the left, the restaurant / courier on the right. */
export function ThreadView({ messages, guest, channel }: { messages: ChatMessage[]; guest: string; channel: string }) {
  const staffName = channel === 'delivery' ? t('shop:chat.courier') : t('shop:chat.restaurant')
  return (
    <div className="shop s-thread" role="log">
      {chatRows(messages).map((r, i) => r.sep
        ? <div key={`s${i}`} className="s-chat-day"><span>{r.sep}</span></div>
        : (
          <div key={r.m!.id} className={`s-msg ${r.m!.sender === 'staff' ? 'mine' : 'theirs'} ${r.first ? 'first' : ''} ${r.last ? 'last' : ''}`}>
            <div className="bub">
              {r.first && <span className="who">{r.m!.sender === 'staff' ? staffName : guest}</span>}
              <span className="tx">{r.m!.body}</span>
              <span className="meta"><time dateTime={r.m!.created_at}>{hm(r.m!.created_at)}</time></span>
            </div>
          </div>
        ))}
    </div>
  )
}

/**
 * Messaging-app style chat for one order, between the guest and the restaurant's staff (shown as "Courier" on delivery orders).
 * Full screen on phones, a centred column on desktop. Polls every 3 s; messages disappear for good when the order is finished.
 * `token` = the guest's order token; staff omit it (their login cookie is used).
 */
export function Chat({ orderId, token, side, channel, cafe, onClose, onCall, waiting }: {
  orderId: number; token?: string; side: 'customer' | 'staff'; channel: 'pickup' | 'delivery'; cafe: string; onClose: () => void; onCall?: () => void
  waiting?: boolean                       // delivery with no courier yet: the guest can already write, the courier reads it once they take the order
}) {
  const qc = useQueryClient()
  const key = ['chat', orderId, side]
  const q = useQuery({ queryKey: key, queryFn: () => ChatApi.list(orderId, token), refetchInterval: 3000, refetchIntervalInBackground: false, retry: false })
  const send = useMutation({
    mutationFn: (body: string) => ChatApi.send(orderId, body, token),
    onMutate: async body => {                                   // show it at once, the server copy replaces it on the next refresh
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<ChatThread>(key)
      if (prev) qc.setQueryData<ChatThread>(key, { ...prev, messages: [...prev.messages, { id: -Date.now(), sender: side, body, created_at: new Date().toISOString(), read: false }] })
      return { prev }
    },
    onError: (_e, body, ctx) => { if (ctx?.prev) qc.setQueryData(key, ctx.prev); setText(body); setErr(true) },
    onSettled: () => void qc.invalidateQueries({ queryKey: key }),
  })
  const [text, setText] = useState('')
  const [err, setErr] = useState(false)
  const [fly, setFly] = useState(false)               // plays the paper-plane animation on the send button
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const stick = useRef(true)
  const msgs = q.data?.messages ?? []
  const open = q.data?.open ?? true

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  useEffect(() => { input.current?.focus({ preventScroll: true }) }, [])
  // keep the newest message in view, unless the reader scrolled up to look at older ones
  useLayoutEffect(() => { const el = box.current; if (el && stick.current) el.scrollTop = el.scrollHeight }, [msgs.length, open])
  useLayoutEffect(() => { const el = input.current; if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 112)}px` } }, [text])

  const submit = (body = text) => {
    const v = body.trim()
    if (!v || !open || send.isPending) return
    setText(''); setErr(false); stick.current = true
    send.mutate(v)
    setFly(false); requestAnimationFrame(() => setFly(true))   // restart the animation even on rapid sends
    input.current?.focus({ preventScroll: true })
  }
  const them = side === 'customer'
  const Av = them ? (channel === 'delivery' ? Bike : Store) : UserRound
  const title = side === 'staff' ? t('shop:chat.guest') : channel === 'delivery' ? t('shop:chat.courier') : t('shop:chat.restaurant')
  const quick = (side === 'customer' ? ['q_here', 'q_call', 'q_door', 'q_where'] : ['q_way', 'q_outside', 'q_come', 'q_cant']).map(k => ({ k, text: t(`shop:chat.${k}`) }))

  const rows = chatRows(msgs)

  return (
    <div className="shop s-chat" role="dialog" aria-modal="true" aria-label={title}>
      <header className="s-chat-head">
        <button type="button" className="s-round ghost" onClick={onClose} aria-label={t('shop:chat.back')}><ArrowLeft /></button>
        <span className="av" aria-hidden="true"><Av /></span>
        <div className="who"><b>{title}</b><small>{side === 'staff' ? t('shop:chat.orderNo', { id: orderId }) : cafe}</small></div>
        {onCall && <button type="button" className="s-round ghost" onClick={onCall} aria-label={t('shop:track.call')}><Phone /></button>}
      </header>

      <div className="s-chat-body" ref={box} onScroll={e => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80 }}>
        <p className="s-chat-note"><Lock />{t(side === 'staff' ? 'shop:chat.privacy_staff' : channel === 'delivery' ? 'shop:chat.privacy_courier' : 'shop:chat.privacy_restaurant')}</p>
        {waiting && <p className="s-chat-note wait"><Bike />{t('shop:chat.waitingCourier')}</p>}
        {q.isLoading && <div className="s-chat-state"><span className="s-skel" style={{ width: 160, height: 36, borderRadius: 18 }} /></div>}
        {q.error && <div className="s-chat-state"><p>{(q.error as Error).message}</p><button type="button" className="s-btn sm" onClick={() => void q.refetch()}>{t('shop:common.retry')}</button></div>}
        {!q.isLoading && !q.error && msgs.length === 0 && (
          <div className="s-chat-state"><span className="big"><MessageCircleMore /></span><b>{side === 'staff' ? t('shop:chat.emptyStaff') : t('shop:chat.empty', { who: title.toLowerCase() })}</b><p>{t('shop:chat.emptyHint')}</p></div>
        )}
        {rows.map((r, i) => r.sep
          ? <div key={`s${i}`} className="s-chat-day"><span>{r.sep}</span></div>
          : (() => {
              const m = r.m!, mine = m.sender === side
              return (
                <div key={m.id} className={`s-msg ${mine ? 'mine' : 'theirs'} ${r.first ? 'first' : ''} ${r.last ? 'last' : ''}`}>
                  <div className="bub">
                    <span className="tx">{m.body}</span>
                    <span className="meta"><time dateTime={m.created_at}>{hm(m.created_at)}</time>{mine && (m.id < 0 ? <i className="pending" /> : m.read ? <CheckCheck className="seen" /> : <Check />)}</span>
                  </div>
                </div>
              )
            })())}
      </div>

      {open ? (
        <footer className="s-chat-foot">
          {err && <p className="s-err" role="alert">{t('shop:chat.failed')}</p>}
          <div className="quick" role="group" aria-label={t('shop:chat.quick')}>
            {quick.map(x => <button key={x.k} type="button" onClick={() => submit(x.text)}>{x.text}</button>)}
          </div>
          <form className="comp" onSubmit={e => { e.preventDefault(); submit() }}>
            <textarea ref={input} rows={1} value={text} maxLength={MAX} placeholder={t('shop:chat.placeholder')} aria-label={t('shop:chat.placeholder')}
              onChange={e => setText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit() } }} />
            <button type="submit" className={`s-send ${fly ? 'fly' : ''}`} onAnimationEnd={e => { if (e.animationName === 's-plane') setFly(false) }} disabled={!text.trim() || send.isPending} aria-label={t('shop:chat.send')}><SendHorizontal /></button>
          </form>
          {text.length > MAX - 120 && <small className="s-cnt">{text.length}/{MAX}</small>}
        </footer>
      ) : (
        <footer className="s-chat-foot ended"><Lock />{t('shop:chat.ended')}</footer>
      )}
    </div>
  )
}
