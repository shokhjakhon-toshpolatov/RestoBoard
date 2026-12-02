import { useEffect, useRef, useState } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { UseInfiniteQueryResult, InfiniteData } from '@tanstack/react-query'
import { ArrowUpToLine, MessageSquareText } from 'lucide-react'
import { Interactions } from '../../api'
import type { ChatListItem, ComplaintRow, ComplaintStatus, OrderCardLite, Paged } from '../../api'
import { Button, DataTable, Drawer, EmptyState, Pill, SearchInput, SegmentedControl, Skeleton, Textarea, useToast } from '../../components/ui'
import type { Tone } from '../../components/ui'
import { channelLabel, dateTime, money, orderCode, statusLabel, tableName } from '../../lib/format'
import { t, usePageTitle } from '../../i18n'
import { ThreadView } from '../../shop/Chat'
import { COMPLAINT_ICON, complaintLabel } from '../../shop/Complaint'
import type { ComplaintCategory } from '../../api'

const PAGE = 30
const STATUS_TONE: Record<ComplaintStatus, Tone> = { open: 'amber', in_progress: 'blue', resolved: 'green', rejected: 'grey' }
const STATUSES: ComplaintStatus[] = ['open', 'in_progress', 'resolved', 'rejected']

function useDebounced<T>(v: T, ms = 300): T {
  const [d, setD] = useState(v)
  useEffect(() => { const h = setTimeout(() => setD(v), ms); return () => clearTimeout(h) }, [v, ms])
  return d
}

/** "Showing n of total" plus automatic loading of the next page when the end of the list scrolls into view. */
function LoadMore<T>({ inf, shown, total }: { inf: UseInfiniteQueryResult<InfiniteData<Paged<T>>>; shown: number; total: number }) {
  const end = useRef<HTMLDivElement>(null)
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = inf
  useEffect(() => {
    const el = end.current
    if (!el || !hasNextPage) return
    const io = new IntersectionObserver(es => { if (es[0].isIntersecting && !isFetchingNextPage) void fetchNextPage() }, { rootMargin: '240px' })
    io.observe(el)
    return () => io.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, shown])
  return (
    <div ref={end} className="int-more">
      <span>{t('interactions:showing', { shown, total })}</span>
      {hasNextPage && <Button size="sm" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>{isFetchingNextPage ? t('common:loading') : t('interactions:more')}</Button>}
      {shown > 12 && <Button size="sm" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}><ArrowUpToLine />{t('interactions:top')}</Button>}
    </div>
  )
}

function flat<T>(d: InfiniteData<Paged<T>> | undefined): T[] | undefined {
  return d?.pages.flatMap(p => p.items)
}
const next = (last: Paged<unknown>, all: Paged<unknown>[]) => { const n = all.reduce((a, p) => a + p.items.length, 0); return n < last.total ? n : undefined }

const guestOf = (name: string | null, phone: string | null) => (
  <div className="stack-sm"><b>{name || t('interactions:anon')}</b>{phone && <span className="muted">{phone}</span>}</div>
)

function CauseChip({ c }: { c: ComplaintCategory }) {
  const I = COMPLAINT_ICON[c]
  return <span className={`int-cat cat-${c}`}><I />{complaintLabel(c)}</span>
}

function OrderBlock({ o }: { o: OrderCardLite }) {
  return (
    <div className="int-order">
      <div className="int-kv"><span>{t('interactions:order')}</span><b>{orderCode(o.id)} · {channelLabel(o.channel)}{o.channel === 'dine_in' && o.table_no ? ` · ${tableName(o.table_no)}` : ''}</b></div>
      <div className="int-kv"><span>{t('interactions:status')}</span><b>{statusLabel(o.status)}</b></div>
      <div className="int-kv"><span>{t('interactions:placed')}</span><b>{dateTime(o.created_at)}</b></div>
      {o.delivery_address && <div className="int-kv"><span>{t('interactions:address')}</span><b style={{ whiteSpace: 'pre-line' }}>{o.delivery_address.split('\n')[0]}</b></div>}
      <ul className="int-items">{o.items.map((l, i) => <li key={i}><b>{l.qty}×</b><span>{l.name}</span><span className="muted">{money(l.qty * l.unit_price)}</span></li>)}</ul>
      <div className="int-kv"><span>{t('interactions:total')}</span><b>{money(o.total)} · {o.paid ? t('interactions:paid') : t('interactions:unpaid')}</b></div>
    </div>
  )
}

/* ------------------------------------------------------------------ complaints */
function ComplaintDrawer({ id, onClose }: { id: number; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast()
  const q = useQuery({ queryKey: ['complaint', id], queryFn: () => Interactions.complaint(id) })
  const [status, setStatus] = useState<ComplaintStatus>('open')
  const [note, setNote] = useState('')
  useEffect(() => { if (q.data) { setStatus(q.data.status); setNote(q.data.admin_note) } }, [q.data?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = useMutation({
    mutationFn: () => Interactions.update(id, { status, admin_note: note }),
    onSuccess: () => { toast(t('interactions:saved')); void qc.invalidateQueries({ queryKey: ['complaint', id] }); void qc.invalidateQueries({ queryKey: ['complaints-admin'] }); void qc.invalidateQueries({ queryKey: ['interactions-summary'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const d = q.data
  const dirty = !!d && (d.status !== status || d.admin_note !== note.trim())
  return (
    <Drawer title={d ? `${t('interactions:complaint')} #${d.id}` : t('interactions:complaint')} onClose={onClose} wide
      footer={d && <><Button onClick={onClose}>{t('common:actions.close')}</Button><Button variant="primary" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>{t('interactions:save')}</Button></>}>
      {q.error ? <EmptyState error text={(q.error as Error).message} /> : !d ? <div className="stack"><Skeleton h={24} /><Skeleton h={90} /><Skeleton h={160} /></div> : (
        <div className="int-detail">
          <section>
            <div className={`int-cause cat-${d.category}`} role="note">
              <span className="ico">{(() => { const I = COMPLAINT_ICON[d.category]; return <I /> })()}</span>
              <small>{t('interactions:cause')}</small>
              <b>{complaintLabel(d.category)}</b>
            </div>
            <div className="int-head">{guestOf(d.order.customer_name, d.order.customer_phone)}</div>
            <p className="int-body">{d.body || <span className="muted">{t('interactions:noText')}</span>}</p>
            <small className="muted">{t('interactions:filed', { when: dateTime(d.created_at) })}</small>
          </section>
          <section>
            <h3>{t('interactions:resolution')}</h3>
            <SegmentedControl<ComplaintStatus> aria-label={t('interactions:status')} value={status} onChange={setStatus} options={STATUSES.map(s => ({ value: s, label: t(`interactions:st_${s}`) }))} />
            <Textarea rows={3} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} placeholder={t('interactions:notePh')} aria-label={t('interactions:noteLabel')} />
            <small className="muted">{t('interactions:noteHint')}</small>
          </section>
          <section><h3>{t('interactions:order')}</h3><OrderBlock o={d.order} /></section>
          <section>
            <h3>{t('interactions:chatWith', { who: d.order.channel === 'delivery' ? t('shop:chat.courier') : t('shop:chat.restaurant') })} <span className="muted">({d.messages.length})</span></h3>
            {d.messages.length ? <ThreadView messages={d.messages} guest={d.order.customer_name || t('interactions:anon')} channel={d.order.channel} /> : <p className="muted">{t('interactions:noChat')}</p>}
          </section>
        </div>
      )}
    </Drawer>
  )
}

export function Complaints() {
  usePageTitle(t('interactions:complaints.title'))
  const [status, setStatus] = useState<'' | ComplaintStatus>('')
  const [q, setQ] = useState('')
  const dq = useDebounced(q)
  const [sort, setSort] = useState<'desc' | 'asc'>('desc')
  const [open, setOpen] = useState<number | null>(null)
  const inf = useInfiniteQuery({
    queryKey: ['complaints-admin', status, dq, sort],
    queryFn: ({ pageParam }) => Interactions.complaints({ status: status || undefined, q: dq || undefined, sort, limit: PAGE, offset: pageParam }),
    initialPageParam: 0, getNextPageParam: next, refetchInterval: 15000,
  })
  const rows = flat(inf.data)
  const total = inf.data?.pages[0]?.total ?? 0
  return (
    <>
      <DataTable<ComplaintRow> rows={rows} rowKey={r => r.id} loading={inf.isLoading} error={inf.error as Error | null} onRetry={() => void inf.refetch()}
        empty={q || status ? t('interactions:noMatch') : t('interactions:complaints.empty')} onRowClick={r => setOpen(r.id)}
        lead={<>
          <SegmentedControl<'' | ComplaintStatus> aria-label={t('interactions:status')} value={status} onChange={setStatus}
            options={[{ value: '', label: t('common:actions.all') }, ...STATUSES.map(s => ({ value: s as '' | ComplaintStatus, label: t(`interactions:st_${s}`) }))]} />
          <SearchInput value={q} onChange={setQ} placeholder={t('interactions:search')} />
          <SegmentedControl<'desc' | 'asc'> aria-label={t('interactions:sort')} value={sort} onChange={setSort} options={[{ value: 'desc', label: t('interactions:newest') }, { value: 'asc', label: t('interactions:oldest') }]} />
        </>}
        columns={[
          { key: 'date', header: t('interactions:colDate'), render: r => dateTime(r.created_at) },
          { key: 'guest', header: t('interactions:colGuest'), render: r => guestOf(r.customer_name, r.customer_phone) },
          { key: 'order', header: t('interactions:order'), render: r => <>{orderCode(r.order_id)}<span className="muted"> · {channelLabel(r.channel)}</span></> },
          { key: 'type', header: t('interactions:colType'), render: r => <CauseChip c={r.category} /> },
          { key: 'msg', header: t('interactions:colMessage'), render: r => <span className="int-clip">{r.body || '—'}</span> },
          { key: 'chat', header: '', render: r => r.chat_messages ? <span className="muted int-chip"><MessageSquareText />{r.chat_messages}</span> : null },
          { key: 'status', header: t('interactions:status'), render: r => <Pill tone={STATUS_TONE[r.status]}>{t(`interactions:st_${r.status}`)}</Pill> },
        ]}
        footer={rows && rows.length > 0 ? <LoadMore inf={inf} shown={rows.length} total={total} /> : undefined} />
      {open !== null && <ComplaintDrawer id={open} onClose={() => setOpen(null)} />}
    </>
  )
}

/* ------------------------------------------------------------------ chat archive */
function ChatDrawer({ orderId, onClose }: { orderId: number; onClose: () => void }) {
  const q = useQuery({ queryKey: ['chat-archive', orderId], queryFn: () => Interactions.chat(orderId) })
  const d = q.data
  const who = d?.order.channel === 'delivery' ? t('shop:chat.courier') : t('shop:chat.restaurant')
  return (
    <Drawer title={d ? t('interactions:chatWith', { who }) : t('interactions:chats.title')} onClose={onClose} wide footer={<Button onClick={onClose}>{t('common:actions.close')}</Button>}>
      {q.error ? <EmptyState error text={(q.error as Error).message} /> : !d ? <div className="stack"><Skeleton h={24} /><Skeleton h={200} /></div> : (
        <div className="int-detail">
          <section><div className="int-head">{guestOf(d.order.customer_name, d.order.customer_phone)}<Pill tone="grey">{statusLabel(d.order.status)}</Pill></div></section>
          <section>
            <h3>{t('interactions:transcript')} <span className="muted">({d.messages.length})</span></h3>
            <ThreadView messages={d.messages} guest={d.order.customer_name || t('interactions:anon')} channel={d.order.channel} />
          </section>
          {d.complaints.length > 0 && <section>
            <h3>{t('interactions:linkedComplaints')}</h3>
            <ul className="int-linked">{d.complaints.map(c => <li key={c.id}><Pill tone={STATUS_TONE[c.status]}>{t(`interactions:st_${c.status}`)}</Pill><CauseChip c={c.category} /><span className="muted">{c.body}</span></li>)}</ul>
          </section>}
          <section><h3>{t('interactions:order')}</h3><OrderBlock o={d.order} /></section>
        </div>
      )}
    </Drawer>
  )
}

export function ChatArchive() {
  usePageTitle(t('interactions:chats.title'))
  const [q, setQ] = useState('')
  const dq = useDebounced(q)
  const [sort, setSort] = useState<'desc' | 'asc'>('desc')
  const [open, setOpen] = useState<number | null>(null)
  const inf = useInfiniteQuery({
    queryKey: ['chats-admin', dq, sort],
    queryFn: ({ pageParam }) => Interactions.chats({ q: dq || undefined, sort, limit: PAGE, offset: pageParam }),
    initialPageParam: 0, getNextPageParam: next, refetchInterval: 15000,
  })
  const rows = flat(inf.data)
  const total = inf.data?.pages[0]?.total ?? 0
  return (
    <>
      <p className="int-intro">{t('interactions:chats.intro')}</p>
      <DataTable<ChatListItem> rows={rows} rowKey={r => r.order_id} loading={inf.isLoading} error={inf.error as Error | null} onRetry={() => void inf.refetch()}
        empty={q ? t('interactions:noMatch') : t('interactions:chats.empty')} onRowClick={r => setOpen(r.order_id)}
        lead={<>
          <SearchInput value={q} onChange={setQ} placeholder={t('interactions:search')} />
          <SegmentedControl<'desc' | 'asc'> aria-label={t('interactions:sort')} value={sort} onChange={setSort} options={[{ value: 'desc', label: t('interactions:newest') }, { value: 'asc', label: t('interactions:oldest') }]} />
        </>}
        columns={[
          { key: 'last', header: t('interactions:colLast'), render: r => dateTime(r.last_at) },
          { key: 'guest', header: t('interactions:colGuest'), render: r => guestOf(r.customer_name, r.customer_phone) },
          { key: 'order', header: t('interactions:order'), render: r => <>{orderCode(r.order_id)}<span className="muted"> · {channelLabel(r.channel)}</span></> },
          { key: 'n', header: t('interactions:colMessages'), num: true, render: r => r.messages },
          { key: 'prev', header: t('interactions:colLastMsg'), render: r => <span className="int-clip"><span className="muted">{r.last_sender === 'staff' ? (r.channel === 'delivery' ? t('shop:chat.courier') : t('shop:chat.restaurant')) : t('interactions:guest')}: </span>{r.last_body}</span> },
          { key: 'status', header: t('interactions:status'), render: r => <Pill tone="grey">{statusLabel(r.status)}</Pill> },
        ]}
        footer={rows && rows.length > 0 ? <LoadMore inf={inf} shown={rows.length} total={total} /> : undefined} />
      {open !== null && <ChatDrawer orderId={open} onClose={() => setOpen(null)} />}
    </>
  )
}
