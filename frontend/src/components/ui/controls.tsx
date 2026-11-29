import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { autoUpdate, flip, FloatingPortal, offset, shift, size, useDismiss, useFloating, useInteractions } from '@floating-ui/react'
import { Calendar as CalIcon, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, Minus, Plus, Search } from 'lucide-react'
import { t } from '../../i18n'
import { longDate, monthName, weekdayShort } from '../../lib/format'

/* ---------- shared dropdown positioning ---------- */
function useDropdown(open: boolean, setOpen: (o: boolean) => void, minWidth?: number) {
  const f = useFloating({
    // position with top/left, not transform: the pop-in animation animates transform, which would otherwise
    // override the computed position and make the menu fly in from the screen's corner
    open, onOpenChange: setOpen, placement: 'bottom-start', strategy: 'fixed', whileElementsMounted: autoUpdate, transform: false,
    middleware: [offset(6), flip({ padding: 12, fallbackPlacements: ['top-start'] }), shift({ padding: 12 }),
      size({ padding: 12, apply({ rects, elements, availableHeight }) {
        elements.floating.style.minWidth = `${Math.max(rects.reference.width, minWidth ?? 0)}px`
        elements.floating.style.setProperty('--avail', `${Math.max(180, availableHeight)}px`)
      } })],
  })
  const dismiss = useDismiss(f.context, { escapeKey: false })
  const ix = useInteractions([dismiss])
  // hidden until measured, so the menu never flashes at the screen's corner on its first frame
  const floatingStyles: React.CSSProperties = { ...f.floatingStyles, visibility: f.isPositioned ? undefined : 'hidden' }
  return { ...f, floatingStyles, ix }
}
const stopEsc = (e: React.KeyboardEvent, close: () => void) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() } }

/* ---------- Select / combobox ---------- */
export interface SelectOption { value: string; label: string; hint?: string; disabled?: boolean }
export function Select({ value, onChange, options, placeholder = t('common:ui.select'), searchable, disabled, className = '', style, icon, 'aria-label': ariaLabel, id }: {
  value: string; onChange: (v: string) => void; options: SelectOption[]; placeholder?: string; searchable?: boolean | 'auto'
  disabled?: boolean; className?: string; style?: CSSProperties; icon?: ReactNode; 'aria-label'?: string; id?: string
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const d = useDropdown(open, setOpen)
  const listId = useId()
  const listRef = useRef<HTMLDivElement>(null)
  const typed = useRef({ s: '', t: 0 })
  const isSearch = searchable === 'auto' ? options.length > 10 : !!searchable
  const shown = useMemo(() => (q ? options.filter(o => o.label.toLowerCase().includes(q.toLowerCase())) : options), [options, q])
  const sel = options.find(o => o.value === value)
  const close = () => { setOpen(false); setQ('') }
  const openIt = () => { setQ(''); setActive(Math.max(0, options.findIndex(o => o.value === value))); setOpen(true) }
  const pick = (o?: SelectOption) => { if (!o || o.disabled) return; onChange(o.value); close(); (d.refs.domReference.current as HTMLElement | null)?.focus() }

  useEffect(() => { if (open) listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' }) }, [active, open])
  useEffect(() => { if (open) requestAnimationFrame(() => (isSearch ? listRef.current?.parentElement?.querySelector('input') : listRef.current)?.focus({ preventScroll: true })) }, [open, isSearch])

  const onKey = (e: React.KeyboardEvent) => {
    stopEsc(e, () => { close(); (d.refs.domReference.current as HTMLElement | null)?.focus() })
    const n = shown.length
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(n - 1, a + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)) }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0) }
    else if (e.key === 'End') { e.preventDefault(); setActive(n - 1) }
    else if (e.key === 'Enter') { e.preventDefault(); pick(shown[active]) }
    else if (e.key === 'Tab') close()
    else if (!isSearch && e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
      const t = typed.current; const now = Date.now()
      t.s = now - t.t > 700 ? e.key.toLowerCase() : t.s + e.key.toLowerCase(); t.t = now
      const i = shown.findIndex(o => o.label.toLowerCase().startsWith(t.s)); if (i >= 0) setActive(i)
    }
  }
  const onTrigKey = (e: React.KeyboardEvent) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openIt() }
  }
  return (
    <>
      <button type="button" id={id} ref={d.refs.setReference} disabled={disabled} role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined} aria-label={ariaLabel}
        className={`ctl${open ? ' open' : ''}${sel ? '' : ' empty'} ${className}`} style={style}
        {...d.ix.getReferenceProps({ onClick: () => (open ? close() : openIt()), onKeyDown: onTrigKey })}>
        {icon}<span className="ctl-v">{sel ? sel.label : placeholder}</span><ChevronDown className="ctl-chev" />
      </button>
      {open && (
        <FloatingPortal>
          <div ref={d.refs.setFloating} style={d.floatingStyles} className="ui-pop" {...d.ix.getFloatingProps({ onKeyDown: onKey })}>
            {isSearch && <div className="ui-pop-search"><Search /><input value={q} onChange={e => { setQ(e.target.value); setActive(0) }} placeholder={t('common:ui.search')} aria-label={t('common:ui.searchOptions')} /></div>}
            <div ref={listRef} id={listId} role="listbox" tabIndex={-1} className="ui-list" aria-activedescendant={`${listId}-${active}`}>
              {shown.length === 0 && <div className="ui-none">{t('common:ui.noMatches')}</div>}
              {shown.map((o, i) => (
                <div key={o.value} id={`${listId}-${i}`} data-i={i} role="option" aria-selected={o.value === value} aria-disabled={o.disabled}
                  className={`ui-opt${i === active ? ' act' : ''}${o.value === value ? ' sel' : ''}${o.disabled ? ' dis' : ''}`}
                  onMouseMove={() => setActive(i)} onMouseDown={e => e.preventDefault()} onClick={() => pick(o)}>
                  <span className="ui-opt-l">{o.label}</span>{o.hint && <small>{o.hint}</small>}{o.value === value && <Check />}
                </div>
              ))}
            </div>
          </div>
        </FloatingPortal>
      )}
    </>
  )
}

/* ---------- SegmentedControl ---------- */
export function SegmentedControl<T extends string>({ value, onChange, options, block, size: sz, 'aria-label': ariaLabel, className = '' }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: string; icon?: ReactNode }[]; block?: boolean; size?: 'sm'; 'aria-label'?: string; className?: string
}) {
  const move = (e: React.KeyboardEvent, i: number) => {
    const k = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!k) return
    e.preventDefault(); const n = options[(i + k + options.length) % options.length]; onChange(n.value)
    ;(e.currentTarget.parentElement?.children[(i + k + options.length) % options.length] as HTMLElement)?.focus()
  }
  return (
    <div className={`segc${block ? ' block' : ''}${sz ? ' ' + sz : ''} ${className}`} role="radiogroup" aria-label={ariaLabel}>
      {options.map((o, i) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} tabIndex={o.value === value ? 0 : -1} className={o.value === value ? 'on' : ''}
          onClick={() => onChange(o.value)} onKeyDown={e => move(e, i)}>{o.icon}{o.label}</button>
      ))}
    </div>
  )
}

/* ---------- Dates ---------- */
const pad = (n: number) => String(n).padStart(2, '0')
export const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const parse = (s?: string) => { if (!s) return null; const [y, m, d] = s.split('-').map(Number); return y ? new Date(y, m - 1, d) : null }
const fmt = (s?: string) => { const d = parse(s); return d ? longDate(s!) : '' }

function Month({ month, onMonth, nav, value, from, to, hover, onHover, min, max, onPick, focusIso, onFocusIso }: {
  month: Date; onMonth: (d: Date) => void; nav: 'both' | 'prev' | 'next' | 'none'; value?: string; from?: string; to?: string; hover?: string
  onHover?: (s?: string) => void; min?: string; max?: string; onPick: (s: string) => void; focusIso: string; onFocusIso: (s: string) => void
}) {
  const y = month.getFullYear(), m = month.getMonth()
  const lead = (new Date(y, m, 1).getDay() + 6) % 7
  const days = new Date(y, m + 1, 0).getDate()
  const cells = Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, i) => i - lead + 1)
  const today = toISO(new Date())
  const lo = from && (to || hover) ? [from, to || hover!].sort() : null
  const key = (e: React.KeyboardEvent, iso: string) => {
    const dd = parse(iso)!; const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    if (step[e.key]) { e.preventDefault(); e.stopPropagation(); dd.setDate(dd.getDate() + step[e.key]); onFocusIso(toISO(dd)) }
  }
  return (
    <div className="cal-m">
      <div className="cal-h">
        {nav === 'both' || nav === 'prev' ? <button type="button" className="cal-nav" aria-label={t('common:ui.prevMonth')} onClick={() => onMonth(new Date(y, m - 1, 1))}><ChevronLeft /></button> : <span className="cal-nav" />}
        <b>{monthName(m, y)} {y}</b>
        {nav === 'both' || nav === 'next' ? <button type="button" className="cal-nav" aria-label={t('common:ui.nextMonth')} onClick={() => onMonth(new Date(y, m + 1, 1))}><ChevronRight /></button> : <span className="cal-nav" />}
      </div>
      <div className="cal-g" role="grid">
        {[0, 1, 2, 3, 4, 5, 6].map(w => <span key={w} className="cal-w">{weekdayShort(w).slice(0, 2)}</span>)}
        {cells.map((n, i) => {
          if (n < 1 || n > days) return <span key={i} />
          const iso = `${y}-${pad(m + 1)}-${pad(n)}`
          const dis = (min && iso < min) || (max && iso > max)
          const edge = iso === value || iso === from || iso === to
          const inR = lo && iso > lo[0] && iso < lo[1]
          return (
            <button key={i} type="button" disabled={!!dis} data-iso={iso} tabIndex={iso === focusIso ? 0 : -1}
              className={`cal-d${iso === today ? ' today' : ''}${edge ? ' sel' : ''}${inR ? ' inr' : ''}${lo && iso === lo[0] ? ' rs' : ''}${lo && iso === lo[1] ? ' re' : ''}`}
              onClick={() => onPick(iso)} onMouseEnter={() => onHover?.(iso)} onKeyDown={e => key(e, iso)}>{n}</button>
          )
        })}
      </div>
    </div>
  )
}
function useCalFocus(open: boolean, ref: React.RefObject<HTMLElement>, focusIso: string) {
  useEffect(() => { if (open) requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>(`[data-iso="${focusIso}"]:not(:disabled)`)?.focus({ preventScroll: true })) }, [focusIso, open, ref])
}
function clamp(iso: string, min?: string, max?: string) { return min && iso < min ? min : max && iso > max ? max : iso }

export function DatePicker({ value, onChange, min, max, placeholder = t('common:ui.selectDate'), disabled, className = '', style, 'aria-label': ariaLabel, clearable }: {
  value: string; onChange: (v: string) => void; min?: string; max?: string; placeholder?: string; disabled?: boolean; className?: string; style?: CSSProperties; 'aria-label'?: string; clearable?: boolean
}) {
  const [open, setOpen] = useState(false)
  const d = useDropdown(open, setOpen, 300)
  const base = clamp(value || toISO(new Date()), min, max)
  const [month, setMonth] = useState(() => parse(base)!)
  const [focusIso, setFocusIso] = useState(base)
  const ref = useRef<HTMLDivElement>(null)
  useCalFocus(open, ref, focusIso)
  const openIt = () => { const b = clamp(value || toISO(new Date()), min, max); setFocusIso(b); setMonth(parse(b)!); setOpen(true) }
  const onFocusIso = (s: string) => { const c = clamp(s, min, max); setFocusIso(c); const p = parse(c)!; if (p.getMonth() !== month.getMonth() || p.getFullYear() !== month.getFullYear()) setMonth(new Date(p.getFullYear(), p.getMonth(), 1)) }
  return (
    <>
      <button type="button" ref={d.refs.setReference} disabled={disabled} aria-haspopup="dialog" aria-expanded={open} aria-label={ariaLabel}
        className={`ctl${open ? ' open' : ''}${value ? '' : ' empty'} ${className}`} style={style} {...d.ix.getReferenceProps({ onClick: () => (open ? setOpen(false) : openIt()) })}>
        <CalIcon className="ctl-lead" /><span className="ctl-v">{value ? fmt(value) : placeholder}</span>
      </button>
      {open && (
        <FloatingPortal>
          <div ref={d.refs.setFloating} style={d.floatingStyles} className="ui-pop cal" role="dialog" aria-label={t('common:ui.chooseDate')} {...d.ix.getFloatingProps({ onKeyDown: e => stopEsc(e, () => setOpen(false)) })}>
            <div ref={ref}>
              <Month month={month} onMonth={setMonth} nav="both" value={value} min={min} max={max} focusIso={focusIso} onFocusIso={onFocusIso} onPick={s => { onChange(s); setOpen(false) }} />
            </div>
            <div className="cal-f">
              <button type="button" onClick={() => { const t = clamp(toISO(new Date()), min, max); onChange(t); setOpen(false) }}>{t('common:ui.today')}</button>
              {clearable && value && <button type="button" onClick={() => { onChange(''); setOpen(false) }}>{t('common:ui.clear')}</button>}
            </div>
          </div>
        </FloatingPortal>
      )}
    </>
  )
}

export function DateRangePicker({ from, to, onChange, min, max, className = '', style, 'aria-label': ariaLabel }: {
  from: string; to: string; onChange: (from: string, to: string) => void; min?: string; max?: string; className?: string; style?: CSSProperties; 'aria-label'?: string
}) {
  const [open, setOpen] = useState(false)
  const d = useDropdown(open, setOpen, 300)
  const [month, setMonth] = useState(() => parse(to || toISO(new Date()))!)
  const [pending, setPending] = useState<string>('') // start chosen, waiting for end
  const [hover, setHover] = useState<string>()
  const [focusIso, setFocusIso] = useState(to || toISO(new Date()))
  const ref = useRef<HTMLDivElement>(null)
  useCalFocus(open, ref, focusIso)
  const left = new Date(month.getFullYear(), month.getMonth() - 1, 1)
  const openIt = () => { setPending(''); setHover(undefined); const f = to || toISO(new Date()); setFocusIso(f); setMonth(parse(f)!); setOpen(true) }
  const pick = (s: string) => {
    if (!pending) { setPending(s); return }
    const [a, b] = [pending, s].sort(); onChange(a, b); setOpen(false)
  }
  const preset = (days: number) => { const t = new Date(); const f = new Date(); f.setDate(t.getDate() - days + 1); onChange(toISO(f), toISO(t)); setOpen(false) }
  const onFocusIso = (s: string) => { const c = clamp(s, min, max); setFocusIso(c); const p = parse(c)!; const l = month.getFullYear() * 12 + month.getMonth(); const v = p.getFullYear() * 12 + p.getMonth(); if (v > l) setMonth(new Date(p.getFullYear(), p.getMonth(), 1)); else if (v < l - 1) setMonth(new Date(p.getFullYear(), p.getMonth() + 1, 1)) }
  const label = from && to ? `${fmt(from)} – ${fmt(to)}` : t('common:ui.selectRange')
  return (
    <>
      <button type="button" ref={d.refs.setReference} aria-haspopup="dialog" aria-expanded={open} aria-label={ariaLabel}
        className={`ctl${open ? ' open' : ''} ${className}`} style={style} {...d.ix.getReferenceProps({ onClick: () => (open ? setOpen(false) : openIt()) })}>
        <CalIcon className="ctl-lead" /><span className="ctl-v">{label}</span>
      </button>
      {open && (
        <FloatingPortal>
          <div ref={d.refs.setFloating} style={d.floatingStyles} className="ui-pop cal range" role="dialog" aria-label={t('common:ui.chooseRange')} {...d.ix.getFloatingProps({ onKeyDown: e => stopEsc(e, () => setOpen(false)) })}>
            <div className="cal-2" ref={ref} onMouseLeave={() => setHover(undefined)}>
              <Month month={left} onMonth={m => setMonth(new Date(m.getFullYear(), m.getMonth() + 1, 1))} nav="prev" from={pending || from} to={pending ? undefined : to} hover={pending ? hover : undefined} onHover={setHover} min={min} max={max} onPick={pick} focusIso={focusIso} onFocusIso={onFocusIso} />
              <Month month={month} onMonth={setMonth} nav="next" from={pending || from} to={pending ? undefined : to} hover={pending ? hover : undefined} onHover={setHover} min={min} max={max} onPick={pick} focusIso={focusIso} onFocusIso={onFocusIso} />
            </div>
            <div className="cal-f">
              <button type="button" onClick={() => preset(7)}>{t('common:ui.last7')}</button>
              <button type="button" onClick={() => preset(30)}>{t('common:ui.last30')}</button>
              <button type="button" onClick={() => preset(90)}>{t('common:ui.last90')}</button>
              {pending && <span className="cal-hint">{t('common:ui.pickEnd')}</span>}
            </div>
          </div>
        </FloatingPortal>
      )}
    </>
  )
}

/* ---------- Time ---------- */
export function slotRange(from = '00:00', to = '23:45', step = 15): string[] {
  const [fh, fm] = from.split(':').map(Number), [th, tm] = to.split(':').map(Number); const out: string[] = []
  for (let m = fh * 60 + fm; m <= th * 60 + tm; m += step) out.push(`${pad(Math.floor(m / 60))}:${pad(m % 60)}`)
  return out
}
export function TimeSlotPicker({ value, onChange, slots, from, to, step = 15, leading, labelPrefix = '', disabled, className = '', style, 'aria-label': ariaLabel }: {
  value: string; onChange: (v: string) => void; slots?: string[]; from?: string; to?: string; step?: number; leading?: SelectOption[]; labelPrefix?: string
  disabled?: boolean; className?: string; style?: CSSProperties; 'aria-label'?: string
}) {
  const base = slots ?? slotRange(from, to, step)
  const list = base.includes(value) || !value || (leading ?? []).some(l => l.value === value) ? base : [value, ...base]
  const options = [...(leading ?? []), ...list.map(t => ({ value: t, label: labelPrefix + t }))]
  return <Select value={value} onChange={onChange} options={options} icon={<Clock className="ctl-lead" />} placeholder={t('common:ui.selectTime')} disabled={disabled} className={className} style={style} aria-label={ariaLabel} />
}

/* ---------- NumberInput ---------- */
export function NumberInput({ value, onChange, min, max, step = 1, placeholder, disabled, className = '', style, 'aria-label': ariaLabel, id }: {
  value: string | number; onChange: (v: string) => void; min?: number; max?: number; step?: number; placeholder?: string; disabled?: boolean
  className?: string; style?: CSSProperties; 'aria-label'?: string; id?: string
}) {
  const cur = Number(value) || 0
  const dec = Math.max(0, (String(step).split('.')[1] ?? '').length)
  const bump = (dir: 1 | -1) => {
    let n = Number((cur + dir * step).toFixed(dec))
    if (min !== undefined) n = Math.max(min, n); if (max !== undefined) n = Math.min(max, n)
    onChange(String(n))
  }
  return (
    <div className={`numin ${className}`} style={style}>
      <input id={id} className="num-in" type="text" inputMode="decimal" value={value} placeholder={placeholder} disabled={disabled} aria-label={ariaLabel}
        onChange={e => { const v = e.target.value.replace(',', '.'); if (/^\d*\.?\d*$/.test(v)) onChange(v) }}
        onKeyDown={e => { if (e.key === 'ArrowUp') { e.preventDefault(); bump(1) } else if (e.key === 'ArrowDown') { e.preventDefault(); bump(-1) } }} />
      <button type="button" tabIndex={-1} aria-label={t('common:ui.decrease')} disabled={disabled || (min !== undefined && cur <= min)} onClick={() => bump(-1)}><Minus /></button>
      <button type="button" tabIndex={-1} aria-label={t('common:ui.increase')} disabled={disabled || (max !== undefined && cur >= max)} onClick={() => bump(1)}><Plus /></button>
    </div>
  )
}

/* ---------- Checkbox / Radio / Switch (native input kept, visually hidden) ---------- */
export function Checkbox({ checked, onChange, children, disabled, 'aria-label': ariaLabel, className = '' }: { checked: boolean; onChange: (v: boolean) => void; children?: ReactNode; disabled?: boolean; 'aria-label'?: string; className?: string }) {
  return (
    <label className={`cbx${disabled ? ' dis' : ''} ${className}`}>
      <input type="checkbox" checked={checked} disabled={disabled} aria-label={ariaLabel} onChange={e => onChange(e.target.checked)} />
      <span className="cbx-box"><Check /></span>{children != null && <span className="cbx-t">{children}</span>}
    </label>
  )
}
export function Radio({ checked, onChange, name, children, disabled }: { checked: boolean; onChange: () => void; name?: string; children?: ReactNode; disabled?: boolean }) {
  return (
    <label className={`cbx rad${disabled ? ' dis' : ''}`}>
      <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onChange} />
      <span className="cbx-box"><i /></span>{children != null && <span className="cbx-t">{children}</span>}
    </label>
  )
}
export function Switch({ checked, onChange, children, disabled, 'aria-label': ariaLabel }: { checked: boolean; onChange: (v: boolean) => void; children?: ReactNode; disabled?: boolean; 'aria-label'?: string }) {
  return (
    <label className={`cbx sw${disabled ? ' dis' : ''}`}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} aria-label={ariaLabel} onChange={e => onChange(e.target.checked)} />
      <span className="sw-track"><i /></span>{children != null && <span className="cbx-t">{children}</span>}
    </label>
  )
}
