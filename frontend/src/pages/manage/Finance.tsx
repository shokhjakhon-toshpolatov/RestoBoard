import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Banknote, Download, Lock, LockOpen, Percent, Plus, Printer, Receipt, Repeat, Scale, TriangleAlert } from 'lucide-react'
import { Admin, Finance as F } from '../../api'
import type { Budget, BudgetLine, Cashup, CashupDay, Expense, ExpenseCategory, ExpenseInput, PaidFrom, Pnl, RecurringCost, RecurringInput } from '../../api'
import KpiCard from '../../components/KpiCard'
import MoneyCalendar from '../../components/charts/MoneyCalendar'
import type { MoneyKind } from '../../components/charts/MoneyCalendar'
import { Button, Card, DataTable, DatePicker, DateRangePicker, Drawer, EmptyState, Field, Input, Modal, NumberInput, PageHeader, Pill, QueryState, SegmentedControl, Select, Skeleton, Switch, useToast } from '../../components/ui'
import type { Tone } from '../../components/ui'
import { downloadCsv } from '../../lib/csv'
import { dateTime, isoDay, money, monthName, pctChange, shortDate } from '../../lib/format'
import { t, usePageTitle } from '../../i18n'

export const CATEGORIES: ExpenseCategory[] = ['rent', 'salaries', 'utilities', 'supplies', 'marketing', 'maintenance', 'taxes', 'other']
const CAT_TONE: Record<ExpenseCategory, Tone> = { rent: 'blue', salaries: 'green', utilities: 'amber', supplies: 'grey', marketing: 'red', maintenance: 'amber', taxes: 'grey', other: 'grey' }
export const catLabel = (c: string) => t(`finance:cat.${c}`)
const num = (v: unknown) => Number(v ?? 0)
const today = () => isoDay(new Date())
const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return isoDay(d) }
const catOptions = () => CATEGORIES.map(c => ({ value: c, label: catLabel(c) }))
const paidOptions = () => [{ value: 'bank' as PaidFrom, label: t('finance:paid.bank') }, { value: 'till' as PaidFrom, label: t('finance:paid.till') }]

/** "+12%" style change between periods; hidden when there is nothing to compare or the jump is meaningless (>999%). */
function Delta({ cur, prev, goodUp = true }: { cur: number; prev: number; goodUp?: boolean }) {
  const p = pctChange(cur, prev)
  if (p === null || !Number.isFinite(p) || Math.abs(p) > 999) return <span className="faint">-</span>
  const good = goodUp ? p >= 0 : p <= 0
  return <span className={p === 0 ? 'faint' : good ? 'var-pos' : 'var-neg'}>{p > 0 ? '+' : ''}{p.toFixed(0)}%</span>
}

// ===================================================================================== overview
type Period = 'month' | 'last' | 'year' | 'custom'
/** [from, to, compare-from, compare-to]: like-for-like comparisons (this month so far vs the same days of last month,
 *  last month vs the month before, this year so far vs the same dates last year); custom compares with the days just before. */
function periodRange(p: Period, custom: [string, string]): [string, string, [string, string] | undefined] {
  const d = new Date(), y = d.getFullYear(), m = d.getMonth(), day = d.getDate()
  const sameDay = (yy: number, mm: number) => new Date(yy, mm, Math.min(day, new Date(yy, mm + 1, 0).getDate()))
  if (p === 'month') return [isoDay(new Date(y, m, 1)), isoDay(d), [isoDay(new Date(y, m - 1, 1)), isoDay(sameDay(y, m - 1))]]
  if (p === 'last') return [isoDay(new Date(y, m - 1, 1)), isoDay(new Date(y, m, 0)), [isoDay(new Date(y, m - 2, 1)), isoDay(new Date(y, m - 1, 0))]]
  if (p === 'year') return [isoDay(new Date(y, 0, 1)), isoDay(d), [isoDay(new Date(y - 1, 0, 1)), isoDay(sameDay(y - 1, m))]]
  return [custom[0], custom[1], undefined]
}

interface Line { key: string; label: string; cur: number; prev: number; budget?: number; kind: 'plus' | 'minus' | 'total' | 'sub'; goodUp?: boolean; note?: string }

function pnlLines(p: Pnl): Line[] {
  const L: Line[] = [
    { key: 'sales', label: t('finance:pnl.sales'), cur: num(p.sales), prev: num(p.prev.sales), kind: 'plus' },
    { key: 'disc', label: t('finance:pnl.discounts'), cur: num(p.discounts), prev: num(p.prev.discounts), kind: 'minus', goodUp: false },
    { key: 'deliv', label: t('finance:pnl.delivery'), cur: num(p.delivery_fees), prev: num(p.prev.delivery_fees), kind: 'plus' },
    { key: 'rev', label: t('finance:pnl.revenue'), cur: num(p.revenue), prev: num(p.prev.revenue), budget: p.budgets.revenue, kind: 'total' },
    { key: 'cogs', label: t('finance:pnl.cogs'), cur: num(p.cogs), prev: num(p.prev.cogs), kind: 'minus', goodUp: false, note: p.food_cost_pct != null ? t('finance:pnl.foodCost', { pct: p.food_cost_pct }) : undefined },
    { key: 'gross', label: t('finance:pnl.gross'), cur: num(p.gross_profit), prev: num(p.prev.gross_profit), kind: 'total' },
    { key: 'waste', label: t('finance:pnl.waste'), cur: num(p.waste), prev: num(p.prev.waste), kind: 'minus', goodUp: false },
  ]
  if (num(p.count_variance) || num(p.prev.count_variance)) L.push({ key: 'var', label: t('finance:pnl.countVariance'), cur: num(p.count_variance), prev: num(p.prev.count_variance), kind: 'minus', goodUp: false })
  L.push({ key: 'opex', label: t('finance:pnl.opex'), cur: num(p.expenses_total), prev: num(p.prev.expenses_total), kind: 'minus', goodUp: false })
  for (const c of CATEGORIES) {
    const cur = num(p.expenses[c]), prev = num(p.prev.expenses[c]), budget = p.budgets[c]
    if (cur || prev || budget) L.push({ key: c, label: catLabel(c), cur, prev, budget, kind: 'sub', goodUp: false })
  }
  L.push({ key: 'net', label: t('finance:pnl.net'), cur: num(p.net_profit), prev: num(p.prev.net_profit), kind: 'total', note: p.net_margin_pct != null ? t('finance:pnl.margin', { pct: p.net_margin_pct }) : undefined })
  return L
}

function PnlStatement({ p }: { p: Pnl }) {
  const lines = pnlLines(p)
  const hasBudget = lines.some(l => l.budget)
  const sign = (l: Line) => l.kind === 'minus' ? '−' : l.kind === 'plus' && l.key !== 'sales' ? '+' : ''
  return (
    <div className="tbl-wrap">
      <table className="tbl pnl">
        <thead><tr><th>{t('finance:pnl.line')}</th><th className="num">{t('finance:pnl.thisPeriod')}</th><th className="num">{t('finance:pnl.previous')}</th><th className="num">{t('finance:pnl.change')}</th>{hasBudget && <th className="num">{t('finance:pnl.budget')}</th>}</tr></thead>
        <tbody>
          {lines.map(l => (
            <tr key={l.key} className={`pnl-${l.kind}${l.key === 'net' ? (l.cur < 0 ? ' pnl-loss' : ' pnl-profit') : ''}`}>
              <td><span className="pnl-sign">{sign(l)}</span>{l.label}{l.note && <span className="pnl-note">{l.note}</span>}</td>
              <td className="num">{money(l.cur)}</td>
              <td className="num muted">{money(l.prev)}</td>
              <td className="num"><Delta cur={l.cur} prev={l.prev} goodUp={l.goodUp ?? true} /></td>
              {hasBudget && <td className="num">{l.budget ? <BudgetCell actual={l.cur} budget={num(l.budget)} income={l.key === 'rev'} /> : <span className="faint">-</span>}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function BudgetCell({ actual, budget, income }: { actual: number; budget: number; income?: boolean }) {
  const pct = budget ? Math.round(actual / budget * 100) : 0
  const bad = income ? pct < 100 : pct > 100
  return <span title={money(budget)}><span className="muted">{money(budget)}</span> <span className={bad ? 'var-neg' : 'var-pos'}>{pct}%</span></span>
}

function Breakdown({ p }: { p: Pnl }) {
  const exp = CATEGORIES.map(c => ({ key: c, label: catLabel(c), v: num(p.expenses[c]) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v)
  const sup = p.stock_by_supplier.map(s => ({ key: String(s.supplier_id), label: s.name || t('finance:noSupplier'), v: num(s.amount) }))
  const Bars = ({ rows, total }: { rows: { key: string; label: string; v: number }[]; total: number }) => (
    <div className="bars">
      {rows.map(r => (
        <div className="bar-row" key={r.key}>
          <div className="bar-top"><span>{r.label}</span><b>{money(r.v)}</b></div>
          <div className="bar-track"><i style={{ width: `${total ? Math.max(2, r.v / total * 100) : 0}%` }} /></div>
        </div>
      ))}
    </div>
  )
  return (
    <Card title={t('finance:where.title')}>
      <div className="where">
        <div className="where-sum"><span>{t('finance:where.cashOut')}</span><b>{money(p.cash_out)}</b></div>
        <div className="where-cols">
          <div>
            <h3>{t('finance:where.expenses')} <span className="muted">{money(p.expenses_total)}</span></h3>
            {exp.length ? <Bars rows={exp} total={num(p.expenses_total)} /> : <p className="hint">{t('finance:where.noExpenses')}</p>}
          </div>
          <div>
            <h3>{t('finance:where.stock')} <span className="muted">{money(p.stock_purchases)}</span></h3>
            {sup.length ? <Bars rows={sup} total={num(p.stock_purchases)} /> : <p className="hint">{t('finance:where.noStock')}</p>}
          </div>
        </div>
      </div>
    </Card>
  )
}

function exportPnl(p: Pnl) {
  const lines = pnlLines(p)
  downloadCsv(`pnl_${p.from}_${p.to}.csv`, [t('finance:pnl.line'), `${p.from} – ${p.to}`, `${p.prev_from} – ${p.prev_to}`, t('finance:pnl.budget')],
    lines.map(l => [l.label, l.cur, l.prev, l.budget ?? '']))
}

export function FinanceOverview() {
  usePageTitle(t('shell:nav.finance'))
  const [period, setPeriod] = useState<Period>('month')
  const [custom, setCustom] = useState<[string, string]>([addDays(today(), -29), today()])
  const [from, to, prev] = periodRange(period, custom)
  const q = useQuery({ queryKey: ['pnl', from, to, prev?.join()], queryFn: () => F.pnl(from, to, prev) })
  const p = q.data
  const costs = p ? num(p.cogs) + num(p.waste) + num(p.count_variance) + num(p.expenses_total) : 0
  const prevCosts = p ? num(p.prev.cogs) + num(p.prev.waste) + num(p.prev.count_variance) + num(p.prev.expenses_total) : 0
  const vs = (cur: number, prev: number) => { const x = pctChange(cur, prev); return x === null || Math.abs(x) > 999 ? null : x }
  return (
    <>
      <PageHeader>
        <SegmentedControl aria-label={t('finance:period.label')} value={period} onChange={setPeriod} options={[
          { value: 'month', label: t('finance:period.month') }, { value: 'last', label: t('finance:period.last') },
          { value: 'year', label: t('finance:period.year') }, { value: 'custom', label: t('finance:period.custom') }]} />
        {period === 'custom' && <DateRangePicker style={{ width: 280 }} aria-label={t('finance:period.custom')} max={today()} from={custom[0]} to={custom[1]} onChange={(a, b) => setCustom([a, b])} />}
        <span className="spacer" />
        <Button disabled={!p} onClick={() => p && exportPnl(p)}><Download />{t('finance:exportCsv')}</Button>
        <Button onClick={() => window.print()}><Printer />{t('finance:print')}</Button>
      </PageHeader>
      <div className="print-only print-title">{t('finance:pnl.title')} · {shortDate(from)} – {shortDate(to)}</div>
      <div className="kpis">
        <KpiCard icon={<Banknote />} label={t('finance:kpi.revenue')} value={p ? money(p.revenue) : null} pct={p ? vs(num(p.revenue), num(p.prev.revenue)) : undefined} />
        <KpiCard icon={<Receipt />} label={t('finance:kpi.costs')} value={p ? money(costs) : null} note={p ? t('finance:kpi.costsNote', { prev: money(prevCosts) }) : undefined} />
        <KpiCard icon={<Scale />} label={t('finance:kpi.net')} value={p ? money(p.net_profit) : null} warn={!!p && num(p.net_profit) < 0} pct={p ? vs(num(p.net_profit), num(p.prev.net_profit)) : undefined} />
        <KpiCard icon={<Percent />} label={t('finance:kpi.margin')} value={p ? (p.net_margin_pct == null ? '-' : `${p.net_margin_pct}%`) : null} note={p?.food_cost_pct != null ? t('finance:pnl.foodCost', { pct: p.food_cost_pct }) : undefined} />
      </div>
      <div className="stack" style={{ gap: 16, marginBottom: 16 }}>
        <Card title={t('finance:pnl.title')} right={p && <span className="muted" style={{ fontSize: 13 }}>{t('finance:pnl.vs', { from: shortDate(p.prev_from), to: shortDate(p.prev_to) })}</span>}>
          <QueryState loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>{p && <PnlStatement p={p} />}</QueryState>
          <p className="hint" style={{ padding: '0 24px 20px', margin: 0 }}>{t('finance:pnl.explain')}</p>
        </Card>
        {p ? <Breakdown p={p} /> : <Card title={t('finance:where.title')}><div style={{ padding: 24 }}><Skeleton h={240} /></div></Card>}
      </div>
      <CalendarCard />
    </>
  )
}

function CalendarCard() {
  const thisYear = new Date().getFullYear()
  const [year, setYear] = useState(String(thisYear))
  const [kind, setKind] = useState<MoneyKind>('earned')
  const q = useQuery({ queryKey: ['money', year], queryFn: () => F.calendar(Number(year)) })
  return (
    <Card title={t('finance:calendar.title')} className="no-print" right={<>
      <SegmentedControl aria-label={t('finance:calendar.show')} value={kind} onChange={setKind} options={[{ value: 'earned', label: t('finance:calendar.earned') }, { value: 'spent', label: t('finance:calendar.spent') }]} />
      <Select aria-label={t('finance:calendar.year')} style={{ width: 110 }} value={year} onChange={setYear} options={Array.from({ length: 5 }, (_, i) => ({ value: String(thisYear - i), label: String(thisYear - i) }))} />
    </>}>
      {q.error ? <EmptyState error text={q.error.message} /> : <MoneyCalendar data={q.data} kind={kind} />}
      {!!q.data?.uncosted_receipts && <p className="hint" style={{ padding: '0 24px 20px', margin: 0 }}>{t('finance:calendar.uncosted', { count: q.data.uncosted_receipts })}</p>}
    </Card>
  )
}

// ===================================================================================== expenses
const EMPTY_EXPENSE = (): ExpenseInput => ({ spent_on: today(), category: 'supplies', amount: 0, description: '', paid_from: 'bank', supplier_id: null })
const EMPTY_RECURRING = (): RecurringInput => ({ name: '', category: 'rent', amount: 0, day_of_month: 1, paid_from: 'bank', active: true, starts_on: null })

export function FinanceExpenses() {
  usePageTitle(t('finance:exp.title'))
  const qc = useQueryClient(); const toast = useToast()
  const [range, setRange] = useState<[string, string]>([addDays(today(), -89), today()])
  const [cat, setCat] = useState('')
  const q = useQuery({ queryKey: ['expenses', range, cat], queryFn: () => F.expenses({ from: range[0], to: range[1], category: cat || undefined }) })
  const sup = useQuery({ queryKey: ['suppliers'], queryFn: Admin.suppliers })
  const rec = useQuery({ queryKey: ['recurring'], queryFn: F.recurring })
  const [form, setForm] = useState<{ id: number | null; v: ExpenseInput; recurring: boolean } | null>(null)
  const [recForm, setRecForm] = useState<{ id: number | null; v: RecurringInput } | null>(null)
  const [del, setDel] = useState<Expense | null>(null)
  const refresh = () => ['expenses', 'recurring', 'pnl', 'money', 'cashup'].forEach(k => void qc.invalidateQueries({ queryKey: [k] }))
  const onError = (e: Error) => toast(e.message, 'error')
  const save = useMutation({ mutationFn: (f: { id: number | null; v: ExpenseInput }) => F.saveExpense(f.id, f.v), onSuccess: (_, f) => { toast(f.id ? t('finance:exp.saved') : t('finance:exp.added')); setForm(null); refresh() }, onError })
  const remove = useMutation({ mutationFn: (id: number) => F.deleteExpense(id), onSuccess: () => { toast(t('finance:exp.deleted')); setDel(null); refresh() }, onError })
  const saveRec = useMutation({ mutationFn: (f: { id: number | null; v: RecurringInput }) => F.saveRecurring(f.id, f.v), onSuccess: (_, f) => { toast(f.id ? t('finance:rec.saved') : t('finance:rec.added')); setRecForm(null); setForm(null); refresh() }, onError })
  const removeRec = useMutation({ mutationFn: (id: number) => F.deleteRecurring(id), onSuccess: () => { toast(t('finance:rec.deleted')); setRecForm(null); refresh() }, onError })

  const rows = q.data
  const total = rows?.reduce((a, e) => a + num(e.amount), 0) ?? 0
  const f = form?.v
  const set = (p: Partial<ExpenseInput>) => setForm(x => x && ({ ...x, v: { ...x.v, ...p } }))
  const rf = recForm?.v
  const setR = (p: Partial<RecurringInput>) => setRecForm(x => x && ({ ...x, v: { ...x.v, ...p } }))
  const supOptions = [{ value: '', label: t('finance:exp.noSupplier') }, ...(sup.data ?? []).map(s => ({ value: String(s.id), label: s.name }))]
  const edit = (e: Expense) => setForm({ id: e.id, recurring: false, v: { spent_on: e.spent_on, category: e.category, amount: num(e.amount), description: e.description, paid_from: e.paid_from, supplier_id: e.supplier_id } })
  const exportRows = () => rows && downloadCsv(`expenses_${range[0]}_${range[1]}.csv`,
    [t('finance:exp.date'), t('finance:exp.category'), t('finance:exp.description'), t('finance:exp.paidFrom'), t('finance:exp.supplier'), t('finance:exp.amount')],
    rows.map(e => [e.spent_on, catLabel(e.category), e.description, t(`finance:paid.${e.paid_from}`), e.supplier_name ?? '', num(e.amount)]))

  return (
    <div className="stack" style={{ gap: 16 }}>
      <DataTable<Expense> rows={rows} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={e => e.id}
        empty={t('finance:exp.empty')} search={e => `${e.description} ${catLabel(e.category)} ${e.supplier_name ?? ''}`} onRowClick={edit}
        lead={<>
          <DateRangePicker style={{ width: 280 }} aria-label={t('finance:exp.range')} max={today()} from={range[0]} to={range[1]} onChange={(a, b) => setRange([a, b])} />
          <Select aria-label={t('finance:exp.category')} style={{ width: 170 }} value={cat} onChange={setCat} options={[{ value: '', label: t('finance:exp.allCategories') }, ...catOptions()]} />
        </>}
        primary={<><Button disabled={!rows?.length} onClick={exportRows}><Download />{t('finance:exportCsv')}</Button><Button variant="primary" onClick={() => setForm({ id: null, v: EMPTY_EXPENSE(), recurring: false })}><Plus />{t('finance:exp.add')}</Button></>}
        kebab={e => [{ label: t('common:actions.edit'), onClick: () => edit(e) }, { label: t('common:actions.delete'), danger: true, onClick: () => setDel(e) }]}
        footer={rows?.length ? <div className="tbl-total"><span>{t('finance:exp.total', { count: rows.length })}</span><b>{money(total)}</b></div> : undefined}
        columns={[
          { key: 'd', header: t('finance:exp.date'), sort: e => e.spent_on, render: e => shortDate(e.spent_on) },
          { key: 'c', header: t('finance:exp.category'), sort: e => e.category, render: e => <Pill tone={CAT_TONE[e.category]}>{catLabel(e.category)}</Pill> },
          { key: 'n', header: t('finance:exp.description'), render: e => <span className="row" style={{ gap: 6 }}>{e.description || <span className="faint">-</span>}{e.template_id && <Repeat className="ico-faint" aria-label={t('finance:rec.badge')} />}</span> },
          { key: 'p', header: t('finance:exp.paidFrom'), render: e => t(`finance:paid.${e.paid_from}`) },
          { key: 's', header: t('finance:exp.supplier'), render: e => e.supplier_name ?? <span className="faint">-</span> },
          { key: 'a', header: t('finance:exp.amount'), num: true, sort: e => num(e.amount), render: e => <b>{money(e.amount)}</b> },
        ]} />

      <DataTable<RecurringCost> title={t('finance:rec.title')} rows={rec.data} loading={rec.isLoading} error={rec.error} rowKey={r => r.id} compact empty={t('finance:rec.empty')}
        primary={<Button onClick={() => setRecForm({ id: null, v: EMPTY_RECURRING() })}><Plus />{t('finance:rec.add')}</Button>}
        onRowClick={r => setRecForm({ id: r.id, v: { name: r.name, category: r.category, amount: num(r.amount), day_of_month: r.day_of_month, paid_from: r.paid_from, active: r.active, starts_on: null } })}
        columns={[
          { key: 'n', header: t('finance:rec.name'), render: r => <b>{r.name}</b> },
          { key: 'c', header: t('finance:exp.category'), render: r => <Pill tone={CAT_TONE[r.category]}>{catLabel(r.category)}</Pill> },
          { key: 'd', header: t('finance:rec.when'), render: r => t('finance:rec.everyMonth', { day: r.day_of_month }) },
          { key: 'p', header: t('finance:exp.paidFrom'), render: r => t(`finance:paid.${r.paid_from}`) },
          { key: 's', header: t('finance:rec.status'), render: r => <Pill tone={r.active ? 'green' : 'grey'}>{r.active ? t('finance:rec.on') : t('finance:rec.paused')}</Pill> },
          { key: 'a', header: t('finance:exp.amount'), num: true, render: r => <b>{money(r.amount)}</b> },
        ]} />
      <p className="hint" style={{ margin: '-6px 4px 0' }}>{t('finance:rec.explain')}</p>

      {form && f && (
        <Drawer title={form.id ? t('finance:exp.edit') : t('finance:exp.add')} onClose={() => setForm(null)}
          footer={<><Button onClick={() => setForm(null)}>{t('common:actions.cancel')}</Button>
            <Button variant="primary" disabled={!(f.amount > 0) || save.isPending || saveRec.isPending} onClick={() => form.recurring
              ? saveRec.mutate({ id: null, v: { name: f.description.trim() || catLabel(f.category), category: f.category, amount: f.amount, day_of_month: Math.min(28, Number(f.spent_on.slice(8, 10))), paid_from: f.paid_from, active: true, starts_on: f.spent_on } })
              : save.mutate(form)}>{form.id ? t('common:actions.save') : t('finance:exp.add')}</Button></>}>
          <div className="form-grid">
            <Field label={t('finance:exp.amountField', { cur: t('common:currency') })}><NumberInput min={0} step={10000} value={f.amount || ''} onChange={v => set({ amount: Number(v) || 0 })} /></Field>
            <Field label={t('finance:exp.date')}><DatePicker value={f.spent_on} max={today()} onChange={v => set({ spent_on: v })} /></Field>
          </div>
          <Field label={t('finance:exp.category')}><Select value={f.category} onChange={v => set({ category: v as ExpenseCategory })} options={catOptions()} /></Field>
          <Field label={t('finance:exp.description')}><Input value={f.description} maxLength={160} placeholder={t('finance:exp.descriptionPh')} onChange={e => set({ description: e.target.value })} /></Field>
          <Field label={t('finance:exp.paidFrom')} hint={t('finance:exp.paidHint')}><SegmentedControl block value={f.paid_from} onChange={v => set({ paid_from: v })} options={paidOptions()} aria-label={t('finance:exp.paidFrom')} /></Field>
          <Field label={t('finance:exp.supplier')}><Select searchable="auto" value={f.supplier_id ? String(f.supplier_id) : ''} onChange={v => set({ supplier_id: v ? Number(v) : null })} options={supOptions} /></Field>
          {!form.id && <Switch checked={form.recurring} onChange={v => setForm(x => x && ({ ...x, recurring: v }))}>{t('finance:exp.makeRecurring')}</Switch>}
          {form.recurring && <p className="hint" style={{ margin: 0 }}>{t('finance:exp.recurringHint', { day: Math.min(28, Number(f.spent_on.slice(8, 10))) })}</p>}
        </Drawer>
      )}

      {recForm && rf && (
        <Drawer title={recForm.id ? t('finance:rec.edit') : t('finance:rec.add')} onClose={() => setRecForm(null)}
          footer={<>{recForm.id && <Button variant="danger" disabled={removeRec.isPending} onClick={() => removeRec.mutate(recForm.id!)}>{t('finance:rec.stop')}</Button>}<span className="spacer" />
            <Button onClick={() => setRecForm(null)}>{t('common:actions.cancel')}</Button>
            <Button variant="primary" disabled={!rf.name.trim() || !(rf.amount > 0) || saveRec.isPending} onClick={() => saveRec.mutate(recForm)}>{recForm.id ? t('common:actions.save') : t('common:actions.create')}</Button></>}>
          <Field label={t('finance:rec.name')}><Input value={rf.name} maxLength={80} placeholder={t('finance:rec.namePh')} onChange={e => setR({ name: e.target.value })} /></Field>
          <div className="form-grid">
            <Field label={t('finance:exp.amountField', { cur: t('common:currency') })}><NumberInput min={0} step={100000} value={rf.amount || ''} onChange={v => setR({ amount: Number(v) || 0 })} /></Field>
            <Field label={t('finance:rec.day')} hint={t('finance:rec.dayHint')}><NumberInput min={1} max={28} value={rf.day_of_month} onChange={v => setR({ day_of_month: Math.max(1, Math.min(28, Number(v) || 1)) })} /></Field>
          </div>
          <Field label={t('finance:exp.category')}><Select value={rf.category} onChange={v => setR({ category: v as ExpenseCategory })} options={catOptions()} /></Field>
          <Field label={t('finance:exp.paidFrom')}><SegmentedControl block value={rf.paid_from} onChange={v => setR({ paid_from: v })} options={paidOptions()} aria-label={t('finance:exp.paidFrom')} /></Field>
          {!recForm.id && <Field label={t('finance:rec.startsOn')} hint={t('finance:rec.startsHint')}><DatePicker clearable value={rf.starts_on ?? ''} onChange={v => setR({ starts_on: v || null })} placeholder={t('finance:rec.thisMonth')} /></Field>}
          <Switch checked={rf.active} onChange={v => setR({ active: v })}>{t('finance:rec.activeSwitch')}</Switch>
          {recForm.id && <p className="hint" style={{ margin: 0 }}>{t('finance:rec.editHint')}</p>}
        </Drawer>
      )}

      {del && (
        <Modal title={t('finance:exp.delTitle')} onClose={() => setDel(null)}
          footer={<><Button onClick={() => setDel(null)}>{t('common:actions.keep')}</Button><Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate(del.id)}>{t('common:actions.delete')}</Button></>}>
          <p>{t('finance:exp.delBody', { what: del.description || catLabel(del.category), amount: money(del.amount), date: shortDate(del.spent_on) })}</p>
          {del.template_id && <p className="hint">{t('finance:exp.delRecurring')}</p>}
        </Modal>
      )}
    </div>
  )
}

// ===================================================================================== cash-up
const methodLabel = (m: string) => t(`finance:method.${m}`)

function DrawerForm({ c, day }: { c: Cashup; day: string }) {
  const qc = useQueryClient(); const toast = useToast()
  const closed = c.counted_cash !== null
  const [float, setFloat] = useState(String(num(c.opening_float) || ''))
  const [counted, setCounted] = useState(closed ? String(num(c.counted_cash)) : '')
  const [note, setNote] = useState(c.note)
  const cash = num(c.methods.find(m => m.method === 'cash')?.amount)
  const expected = (Number(float) || 0) + cash - num(c.till_total)
  const diff = counted === '' ? null : Number(counted) - expected
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['cashup'] }); void qc.invalidateQueries({ queryKey: ['cashup-history'] }) }
  const close = useMutation({ mutationFn: () => F.closeDay(day, { opening_float: Number(float) || 0, counted_cash: Number(counted), note }), onSuccess: () => { toast(t('finance:cash.closedToast')); refresh() }, onError: (e: Error) => toast(e.message, 'error') })
  const reopen = useMutation({ mutationFn: () => F.reopenDay(day), onSuccess: () => { toast(t('finance:cash.reopenedToast')); refresh() }, onError: (e: Error) => toast(e.message, 'error') })
  const Row = ({ label, v, sign, strong }: { label: string; v: number; sign?: string; strong?: boolean }) => (
    <div className={`cash-row${strong ? ' strong' : ''}`}><span><span className="pnl-sign">{sign}</span>{label}</span><b>{money(v)}</b></div>
  )
  return (
    <Card title={t('finance:cash.drawer')} right={closed ? <Pill tone="green"><Lock />{t('finance:cash.closed')}</Pill> : <Pill tone="amber">{t('finance:cash.open')}</Pill>}>
      <div className="cash-body">
        <Field label={t('finance:cash.float', { cur: t('common:currency') })} hint={t('finance:cash.floatHint')}><NumberInput min={0} step={50000} value={float} disabled={closed} onChange={setFloat} /></Field>
        <div className="cash-calc">
          <Row label={t('finance:cash.floatShort')} v={Number(float) || 0} />
          <Row label={t('finance:cash.cashSales')} v={cash} sign="+" />
          <Row label={t('finance:cash.paidOut')} v={num(c.till_total)} sign="−" />
          {c.till_expenses.map(e => <div className="cash-sub" key={e.id}><span>{e.description || catLabel(e.category)}</span><span>{money(e.amount)}</span></div>)}
          <Row label={t('finance:cash.expected')} v={expected} sign="=" strong />
        </div>
        <Field label={t('finance:cash.counted', { cur: t('common:currency') })}><NumberInput min={0} step={1000} value={counted} disabled={closed} placeholder={t('finance:cash.countedPh')} onChange={setCounted} /></Field>
        {diff !== null && (
          <div className={`cash-diff ${Math.abs(diff) < 1 ? 'ok' : diff < 0 ? 'short' : 'over'}`}>
            {Math.abs(diff) < 1 ? t('finance:cash.balanced') : diff < 0 ? t('finance:cash.short', { amount: money(-diff) }) : t('finance:cash.over', { amount: money(diff) })}
          </div>
        )}
        <Field label={t('finance:cash.note')}><Input value={note} disabled={closed} maxLength={500} placeholder={t('finance:cash.notePh')} onChange={e => setNote(e.target.value)} /></Field>
        {closed
          ? <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <span className="hint">{t('finance:cash.closedBy', { name: c.counted_by ?? '-', when: c.counted_at ? dateTime(c.counted_at) : '' })}</span>
              <Button disabled={reopen.isPending} onClick={() => reopen.mutate()}><LockOpen />{t('finance:cash.reopen')}</Button>
            </div>
          : <Button variant="primary" block disabled={counted === '' || close.isPending} onClick={() => close.mutate()}><Lock />{t('finance:cash.close')}</Button>}
      </div>
    </Card>
  )
}

export function FinanceCashup() {
  usePageTitle(t('finance:cash.title'))
  const [day, setDay] = useState(today())
  const q = useQuery({ queryKey: ['cashup', day], queryFn: () => F.cashup(day), refetchInterval: day === today() ? 30000 : false })
  const hist = useQuery({ queryKey: ['cashup-history'], queryFn: () => F.cashupHistory(30) })
  const c = q.data
  const exportHist = () => hist.data && downloadCsv('cashup.csv',
    [t('finance:cash.day'), methodLabel('cash'), methodLabel('card'), methodLabel('online_mock'), t('finance:cash.total'), t('finance:cash.paidOut'), t('finance:cash.expected'), t('finance:cash.countedShort'), t('finance:cash.variance')],
    hist.data.map(h => [h.day, num(h.cash), num(h.card), num(h.online), num(h.total), num(h.till_total), num(h.expected_cash), h.counted_cash ?? '', h.variance ?? '']))
  const varianceCell = (v: number | null) => v === null ? <span className="faint">{t('finance:cash.notClosed')}</span> : <b className={Math.abs(num(v)) < 1 ? 'var-pos' : 'var-neg'}>{num(v) > 0 ? '+' : ''}{money(v)}</b>
  return (
    <>
      <PageHeader>
        <DatePicker style={{ width: 220 }} aria-label={t('finance:cash.day')} value={day} max={today()} onChange={v => setDay(v || today())} />
        {day !== today() && <Button onClick={() => setDay(today())}>{t('finance:cash.today')}</Button>}
      </PageHeader>
      <QueryState loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        {c && (
          <div className="fin-grid cash-grid">
            <Card title={t('finance:cash.takings')}>
              <div className="cash-body">
                {c.methods.map(m => (
                  <div className="cash-method" key={m.method}>
                    <div><b>{methodLabel(m.method)}</b><span className="hint">{t('finance:cash.orders', { count: m.orders })}</span></div>
                    <b>{money(m.amount)}</b>
                  </div>
                ))}
                <div className="cash-row strong"><span>{t('finance:cash.total')}</span><b>{money(c.total)}</b></div>
                <div className="cash-sub"><span>{t('finance:cash.discounts')}</span><span>{money(c.discounts)}</span></div>
                <div className="cash-sub"><span>{t('finance:cash.deliveryFees')}</span><span>{money(c.delivery_fees)}</span></div>
                {c.unpaid_orders > 0 && <div className="notice-inline warn"><TriangleAlert />{t('finance:cash.unpaid', { count: c.unpaid_orders, amount: money(c.unpaid_amount) })}</div>}
              </div>
            </Card>
            <DrawerForm key={`${day}-${c.counted_at ?? 'open'}`} c={c} day={day} />
          </div>
        )}
      </QueryState>
      <DataTable<CashupDay> title={t('finance:cash.history')} rows={hist.data} loading={hist.isLoading} error={hist.error} rowKey={h => h.day} compact empty={t('finance:cash.historyEmpty')}
        onRowClick={h => setDay(h.day.slice(0, 10))}
        primary={<Button disabled={!hist.data?.length} onClick={exportHist}><Download />{t('finance:exportCsv')}</Button>}
        columns={[
          { key: 'd', header: t('finance:cash.day'), sort: h => h.day, render: h => <b>{shortDate(h.day)}</b> },
          { key: 'c', header: methodLabel('cash'), num: true, render: h => money(h.cash) },
          { key: 'k', header: methodLabel('card'), num: true, render: h => money(h.card) },
          { key: 'o', header: methodLabel('online_mock'), num: true, render: h => money(h.online) },
          { key: 't', header: t('finance:cash.total'), num: true, sort: h => num(h.total), render: h => <b>{money(h.total)}</b> },
          { key: 'e', header: t('finance:cash.expected'), num: true, render: h => money(h.expected_cash) },
          { key: 'n', header: t('finance:cash.countedShort'), num: true, render: h => h.counted_cash === null ? <span className="faint">-</span> : money(h.counted_cash) },
          { key: 'v', header: t('finance:cash.variance'), num: true, sort: h => num(h.variance), render: h => varianceCell(h.variance) },
        ]} />
    </>
  )
}

// ===================================================================================== budgets
const BUDGET_ORDER: BudgetLine[] = ['revenue', 'stock', ...CATEGORIES]

export function FinanceBudgets() {
  usePageTitle(t('finance:bud.title'))
  const qc = useQueryClient(); const toast = useToast()
  const b = useQuery({ queryKey: ['budgets'], queryFn: F.budgets })
  const now = new Date()
  const from = isoDay(new Date(now.getFullYear(), now.getMonth(), 1)), to = isoDay(now)
  const p = useQuery({ queryKey: ['pnl', from, to], queryFn: () => F.pnl(from, to) })
  const [draft, setDraft] = useState<Record<string, string> | null>(null)
  const values = useMemo(() => draft ?? Object.fromEntries((b.data ?? []).map(x => [x.category, x.monthly_amount ? String(num(x.monthly_amount)) : ''])), [draft, b.data])
  const save = useMutation({
    mutationFn: () => F.saveBudgets(BUDGET_ORDER.map(c => ({ category: c, monthly_amount: values[c] ? Number(values[c]) : null }) as Budget)),
    onSuccess: () => { toast(t('finance:bud.saved')); setDraft(null); ['budgets', 'pnl', 'money'].forEach(k => void qc.invalidateQueries({ queryKey: [k] })) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const actual = (c: BudgetLine) => !p.data ? null : c === 'revenue' ? num(p.data.revenue) : c === 'stock' ? num(p.data.stock_purchases) : num(p.data.expenses[c])
  const daysIn = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  const elapsed = now.getDate() / daysIn          // share of the month gone: the pace line on each bar
  const label = (c: BudgetLine) => c === 'revenue' ? t('finance:bud.revenue') : c === 'stock' ? t('finance:bud.stock') : catLabel(c)
  const totalSpend = BUDGET_ORDER.filter(c => c !== 'revenue').reduce((a, c) => a + (Number(values[c]) || 0), 0)
  return (
    <div className="stack" style={{ gap: 16 }}>
      <Card title={t('finance:bud.card', { month: monthName(now.getMonth(), now.getFullYear()) })} right={<>
        {draft && <Button onClick={() => setDraft(null)}>{t('common:actions.cancel')}</Button>}
        <Button variant="primary" disabled={!draft || save.isPending} onClick={() => save.mutate()}>{t('common:actions.save')}</Button></>}>
        <QueryState loading={b.isLoading} error={b.error} onRetry={() => void b.refetch()}>
          <div className="bud-list">
            {BUDGET_ORDER.map(c => {
              const a = actual(c), v = Number(values[c]) || 0
              const pct = v && a !== null ? a / v * 100 : 0
              const bad = c === 'revenue' ? pct / 100 < elapsed - 0.1 : pct > 100
              return (
                <div className={`bud-row${c === 'stock' ? ' gap-after' : ''}`} key={c}>
                  <div className="bud-name"><b>{label(c)}</b>{c === 'revenue' && <span className="hint">{t('finance:bud.target')}</span>}</div>
                  <NumberInput aria-label={label(c)} min={0} step={100000} value={values[c] ?? ''} placeholder={t('finance:bud.none')} onChange={x => setDraft({ ...values, [c]: x })} />
                  <div className="bud-bar">
                    {v ? <>
                      <div className="bar-track"><i className={bad ? 'bad' : ''} style={{ width: `${Math.min(100, pct)}%` }} /><span className="pace" style={{ left: `${elapsed * 100}%` }} /></div>
                      <span className="hint">{a === null ? '' : t('finance:bud.progress', { actual: money(a), pct: Math.round(pct) })}</span>
                    </> : <span className="hint">{a ? t('finance:bud.spentNoBudget', { actual: money(a) }) : ''}</span>}
                  </div>
                </div>
              )
            })}
          </div>
          <div className="bud-foot"><span>{t('finance:bud.totalSpend')}</span><b>{money(totalSpend)}</b></div>
        </QueryState>
      </Card>
      <p className="hint" style={{ margin: '-6px 4px 0' }}>{t('finance:bud.explain')}</p>
    </div>
  )
}

