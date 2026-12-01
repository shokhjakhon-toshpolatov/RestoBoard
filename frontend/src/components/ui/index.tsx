import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react'
import { Checkbox } from './controls'
export * from './controls'
import { AlertCircle, ArrowUpDown, CheckCircle2, Filter, Inbox, Info, MoreHorizontal, Search, TriangleAlert, UtensilsCrossed, X } from 'lucide-react'
import { t } from '../../i18n'

export function Button({ variant, size, block, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'danger' | 'ghost'; size?: 'sm' | 'lg'; block?: boolean }) {
  const c = ['btn', variant && `btn-${variant}`, size && `btn-${size}`, block && 'btn-block', className].filter(Boolean).join(' ')
  return <button type="button" {...p} className={c} />
}
export function IconButton({ className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...p} className={`icon-btn ${className}`} />
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="lbl">{label}</span>
      {children}
      {error ? <span className="err-text">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </label>
  )
}
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={`input ${p.className ?? ''}`} />
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={`textarea ${p.className ?? ''}`} />
export const SearchInput = ({ value, onChange, placeholder = t('common:ui.search') }: { value: string; onChange: (v: string) => void; placeholder?: string }) => (
  <div className="search-box"><Search /><input className="input" value={value} placeholder={placeholder} aria-label={placeholder} onChange={e => onChange(e.target.value)} /></div>
)

export type Tone = 'amber' | 'green' | 'blue' | 'cyan' | 'teal' | 'red' | 'grey'
export function Pill({ tone = 'grey', children, plain }: { tone?: Tone; children: ReactNode; plain?: boolean }) {
  return <span className={`pill ${tone}${plain ? ' plain' : ''}`}>{children}</span>
}
export const Badge = ({ tone, children }: { tone?: 'green' | 'amber' | 'red' | 'blue'; children: ReactNode }) => <Pill tone={tone ?? 'grey'}>{children}</Pill>
const STATUS_TONE: Record<string, Tone> = { pending: 'amber', accepted: 'blue', preparing: 'blue', ready: 'teal', out_for_delivery: 'cyan', served: 'green', cancelled: 'red' }
export const statusTone = (s: string): Tone => STATUS_TONE[s] ?? 'grey'

export function Skeleton({ w = '100%', h = 16 }: { w?: string | number; h?: number }) { return <div className="skel" style={{ width: w, height: h }} /> }
export function EmptyState({ icon, text, action, error }: { icon?: ReactNode; text: string; action?: ReactNode; error?: boolean }) {
  return <div className={`state${error ? ' error' : ''}`}><div className="ic">{icon ?? (error ? <AlertCircle /> : <Inbox />)}</div><span>{text}</span>{action}</div>
}
export const DishPlaceholder = () => <div className="ph-img"><UtensilsCrossed /></div>

export function Drawer({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <aside className={`drawer${wide ? ' wide' : ''}`} role="dialog" aria-label={title}>
        <div className="drawer-h"><h2>{title}</h2><IconButton className="sm flat" onClick={onClose} aria-label={t('common:actions.close')}><X /></IconButton></div>
        <div className="drawer-b">{children}</div>
        {footer && <div className="drawer-f">{footer}</div>}
      </aside>
    </>
  )
}
export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-label={title}>
        <div className="modal-h"><h2>{title}</h2><IconButton className="sm flat" onClick={onClose} aria-label={t('common:actions.close')}><X /></IconButton></div>
        <div className="modal-b">{children}</div>
        {footer && <div className="modal-f">{footer}</div>}
      </div>
    </>
  )
}

export function useOutside(onOut: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onOut() }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  })
  return ref
}
export function Popover({ trigger, children, align, up }: { trigger: (open: boolean, toggle: () => void) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left'; up?: boolean }) {
  const [open, setOpen] = useState(false)
  const ref = useOutside(() => setOpen(false))
  return (
    <div className="rel" ref={ref}>
      {trigger(open, () => setOpen(o => !o))}
      {open && <div className="popover" style={{ ...(align === 'left' ? { left: 0, right: 'auto' } : null), ...(up ? { top: 'auto', bottom: 'calc(100% + 8px)', left: 0, right: 0 } : null) }}>{children(() => setOpen(false))}</div>}
    </div>
  )
}
export function Kebab({ items }: { items: { label: string; onClick: () => void; danger?: boolean }[] }) {
  return (
    <Popover trigger={(_, tg) => <IconButton className="sm flat" aria-label={t('common:table.rowActions')} onClick={e => { e.stopPropagation(); tg() }}><MoreHorizontal /></IconButton>}>
      {close => items.map(i => <button key={i.label} className={i.danger ? 'red' : ''} onClick={e => { e.stopPropagation(); close(); i.onClick() }}>{i.label}</button>)}
    </Popover>
  )
}

export interface Column<T> { key: string; header: string; num?: boolean; render: (row: T) => ReactNode; width?: string; sort?: (row: T) => string | number }
export interface FilterOption<T> { label: string; test: (row: T) => boolean }
export function DataTable<T>({ rows, columns, rowKey, loading, error, empty = t('common:table.nothing'), onRowClick, onRetry, title, actions, lead, primary, search, filters, checkboxes, kebab, footer, compact }: {
  rows: T[] | undefined; columns: Column<T>[]; rowKey: (r: T) => string | number
  loading?: boolean; error?: Error | null; empty?: string; onRowClick?: (r: T) => void; onRetry?: () => void
  title?: string; actions?: ReactNode
  /** Left side of the toolbar: view filters (segmented controls, selects). */
  lead?: ReactNode
  /** Far right of the toolbar: the page's main buttons ("+ New …"). */
  primary?: ReactNode
  search?: (r: T) => string; filters?: FilterOption<T>[]; checkboxes?: boolean
  kebab?: (r: T) => { label: string; onClick: () => void; danger?: boolean }[]; footer?: ReactNode; compact?: boolean
}) {
  const [q, setQ] = useState(''); const [fi, setFi] = useState(-1); const [sk, setSk] = useState<string>(''); const [dir, setDir] = useState<1 | -1>(1)
  const [sel, setSel] = useState<Set<string | number>>(new Set())
  const sortable = columns.filter(c => c.sort)
  const shown = useMemo(() => {
    let r = rows ?? []
    if (q && search) r = r.filter(x => search(x).toLowerCase().includes(q.toLowerCase()))
    if (fi >= 0 && filters) r = r.filter(filters[fi].test)
    const col = columns.find(c => c.key === sk)
    if (col?.sort) { const f = col.sort; r = [...r].sort((a, b) => { const x = f(a), y = f(b); return (x < y ? -1 : x > y ? 1 : 0) * dir }) }
    return r
  }, [rows, q, fi, filters, sk, dir, columns, search])
  const hasBar = !!(title || actions || lead || primary || search || filters || sortable.length)
  const allSel = shown.length > 0 && shown.every(r => sel.has(rowKey(r)))
  let body: ReactNode
  if (error) body = <EmptyState error text={error.message} action={onRetry && <Button size="sm" onClick={onRetry}>{t('common:actions.retry')}</Button>} />
  else if (loading || !rows) body = <div className="stack" style={{ padding: '4px 20px 20px' }}>{[0, 1, 2, 3, 4].map(i => <Skeleton key={i} h={20} w={`${96 - i * 6}%`} />)}</div>
  else if (!shown.length) body = <EmptyState text={q || fi >= 0 ? t('common:table.noResults') : empty} />
  else body = (
    <div className="tbl-wrap">
      <table className={`tbl${compact ? ' compact' : ''}`}>
        <thead><tr>
          {checkboxes && <th className="chk"><Checkbox checked={allSel} aria-label={t('common:table.selectAll')} onChange={() => setSel(allSel ? new Set() : new Set(shown.map(rowKey)))} /></th>}
          {columns.map(c => <th key={c.key} className={`${c.num ? 'num' : ''} ${c.sort ? 'sortable' : ''}`} style={{ width: c.width }} onClick={c.sort ? () => { if (sk === c.key) setDir(d => (d === 1 ? -1 : 1)); else { setSk(c.key); setDir(1) } } : undefined}>{c.header}{sk === c.key ? (dir === 1 ? ' ↑' : ' ↓') : ''}</th>)}
          {kebab && <th className="act" />}
        </tr></thead>
        <tbody>
          {shown.map(r => {
            const k = rowKey(r)
            return (
              <tr key={k} className={`${onRowClick ? 'click' : ''} ${sel.has(k) ? 'sel' : ''}`} onClick={onRowClick ? () => onRowClick(r) : undefined}>
                {checkboxes && <td className="chk" onClick={e => e.stopPropagation()}><Checkbox aria-label={t('common:table.selectRow')} checked={sel.has(k)} onChange={() => setSel(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })} /></td>}
                {columns.map(c => <td key={c.key} className={c.num ? 'num' : ''}>{c.render(r)}</td>)}
                {kebab && <td className="act"><Kebab items={kebab(r)} /></td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
  return (
    <div className="card" style={{ overflow: 'visible' }}>
      {hasBar && (
        <div className="tbl-toolbar">
          {title && <h2 className="card-title">{title}</h2>}
          {lead && <div className="tbl-lead">{lead}</div>}
          {search && <SearchInput value={q} onChange={setQ} />}
          {filters && (
            <Popover align="left" trigger={(_, tg) => <Button onClick={tg}><Filter />{fi >= 0 ? filters[fi].label : t('common:table.filter')}</Button>}>
              {close => <>
                <button onClick={() => { setFi(-1); close() }}>{t('common:actions.all')}</button>
                {filters.map((f, i) => <button key={f.label} onClick={() => { setFi(i); close() }}>{f.label}</button>)}
              </>}
            </Popover>
          )}
          {sortable.length > 0 && (
            <Popover align="left" trigger={(_, tg) => <Button onClick={tg}><ArrowUpDown />{t('common:table.sortBy')}</Button>}>
              {close => <>{sortable.map(c => <button key={c.key} onClick={() => { if (sk === c.key) setDir(d => (d === 1 ? -1 : 1)); else { setSk(c.key); setDir(1) } close() }}>{c.header}{sk === c.key ? (dir === 1 ? ' ↑' : ' ↓') : ''}</button>)}</>}
            </Popover>
          )}
          <div className="spacer" />
          {actions}
          {primary && <div className="tbl-primary">{primary}</div>}
        </div>
      )}
      {body}
      {footer && <div className="tbl-foot">{footer}</div>}
    </div>
  )
}

export function QueryState({ loading, error, onRetry, children }: { loading?: boolean; error?: Error | null; onRetry?: () => void; children: ReactNode }) {
  if (error) return <EmptyState error text={error.message} action={onRetry && <Button size="sm" onClick={onRetry}>{t('common:actions.retry')}</Button>} />
  if (loading) return <div className="stack" style={{ padding: 20 }}>{[0, 1, 2].map(i => <Skeleton key={i} h={20} w={`${90 - i * 15}%`} />)}</div>
  return <>{children}</>
}

export type ToastKind = 'success' | 'info' | 'warning' | 'error'
interface ToastItem { id: number; msg: string; kind: ToastKind; leaving?: boolean; n: number }
const TOAST_ICON = { success: CheckCircle2, info: Info, warning: TriangleAlert, error: AlertCircle }
const TOAST_MS = { success: 3500, info: 4500, warning: 6000, error: 7000 }
/** The toast body; also used as a static picture on the landing page. */
export function ToastCard({ kind, msg, className = '', onClose, ms }: { kind: ToastKind; msg: ReactNode; className?: string; onClose?: () => void; ms?: number }) {
  const Icon = TOAST_ICON[kind]
  return (
    <div className={`toast ${kind} ${className}`} role={kind === 'error' ? 'alert' : 'status'}>
      <span className="toast-ic"><Icon /></span>
      <span className="toast-msg">{msg}</span>
      {onClose && <button type="button" className="toast-x" aria-label={t('common:actions.close')} onClick={onClose}><X /></button>}
      {ms != null && <span className="toast-bar" style={{ animationDuration: `${ms}ms` }} onAnimationEnd={onClose} />}
    </div>
  )
}
const ToastCtx = createContext<(msg: string, kind?: ToastKind) => void>(() => {})
/** toast(msg) confirms something worked; pass 'info' for news, 'warning' for heads-ups, 'error' for failures. */
export const useToast = () => useContext(ToastCtx)
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const push = useCallback((msg: string, kind: ToastKind = 'success') => {
    setItems(x => {
      const same = x.find(i => i.msg === msg && i.kind === kind && !i.leaving)
      if (same) return x.map(i => i === same ? { ...i, n: i.n + 1 } : i)          // repeat: restart its timer, don't stack
      return [...x, { id: Date.now() + Math.random(), msg, kind, n: 0 }].slice(-4)
    })
  }, [])
  const close = (id: number) => setItems(x => x.map(i => i.id === id ? { ...i, leaving: true } : i))
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map(i => (
          <div key={i.id} className={`toast-slot${i.leaving ? ' leaving' : ''}`}
            onAnimationEnd={e => { if (i.leaving && e.target === e.currentTarget) setItems(x => x.filter(y => y.id !== i.id)) }}>
            <ToastCard key={i.n} kind={i.kind} msg={i.msg} ms={Math.min(12000, TOAST_MS[i.kind] + i.msg.length * 25)} onClose={() => close(i.id)} />
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

// The shell's top bar is the page header: its title is the page's h1, and a page's
// actions (tabs, filters, buttons) are portalled into this slot.
/**
 * Page-level controls for pages WITHOUT a data table (view tabs, a date range). The page name lives in the shell's top
 * bar only, so this renders no title. Pages with a table put their filters / main buttons in DataTable `lead` / `primary`.
 */
export function PageHeader({ children }: { title?: string; children?: ReactNode }) {
  return children ? <div className="page-bar">{children}</div> : null
}
export function Card({ title, right, children, className = '' }: { title?: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{title && <div className="card-h"><h2>{title}</h2><div className="spacer" />{right}</div>}{children}</section>
}
export function Avatar({ name }: { name?: string }) {
  const i = (name ?? '?').split(/\s+/).map(s => s[0]).slice(0, 2).join('').toUpperCase()
  return <div className="avatar">{i}</div>
}
