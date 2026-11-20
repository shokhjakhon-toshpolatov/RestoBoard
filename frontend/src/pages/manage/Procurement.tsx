import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ClipboardCheck, PackageCheck, Plus, Send, Trash2, Wand2 } from 'lucide-react'
import { Admin } from '../../api'
import type { CountLine, Ingredient, PoDetail, PoLineInput, PurchaseOrder, StockCount, Supplier } from '../../api'
import { Button, DataTable, DatePicker, Drawer, EmptyState, Field, IconButton, Input, Modal, NumberInput, PageHeader, Pill, SegmentedControl, Select, Skeleton, Textarea, useToast } from '../../components/ui'
import { dateTime, isoDay, money, PO_LABEL, PO_TONE, qty, signed } from '../../lib/format'

/* ------------------------------------------------------------------ Suppliers */
export function Suppliers() {
  const q = useQuery({ queryKey: ['suppliers'], queryFn: Admin.suppliers })
  const [edit, setEdit] = useState<Partial<Supplier> | null>(null)
  const [del, setDel] = useState<Supplier | null>(null)
  const [f, setF] = useState({ name: '', phone: '', email: '', notes: '' })
  const qc = useQueryClient(); const toast = useToast()
  const open = (s: Partial<Supplier>) => { setEdit(s); setF({ name: s.name ?? '', phone: s.phone ?? '', email: s.email ?? '', notes: s.notes ?? '' }) }
  const save = useMutation({
    mutationFn: () => Admin.saveSupplier(edit?.id ?? null, { name: f.name.trim(), phone: f.phone.trim() || null, email: f.email.trim() || null, notes: f.notes.trim() || null }),
    onSuccess: () => { toast('Supplier saved'); setEdit(null); void qc.invalidateQueries({ queryKey: ['suppliers'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const remove = useMutation({
    mutationFn: (id: number) => Admin.deleteSupplier(id),
    onSuccess: () => { toast('Supplier deleted'); setDel(null); void qc.invalidateQueries({ queryKey: ['suppliers'] }) },
    onError: (e: Error) => { toast(e.message, 'error'); setDel(null) },
  })
  return (
    <>
      <PageHeader title="Suppliers"><Button variant="primary" onClick={() => open({})}><Plus />New supplier</Button></PageHeader>
      <DataTable<Supplier> title="Suppliers" rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={s => s.id} onRowClick={open} empty="No suppliers yet. Add one to start creating purchase orders." search={s => `${s.name} ${s.email ?? ''}`}
        kebab={s => [{ label: 'Edit', onClick: () => open(s) }, { label: 'Delete', danger: true, onClick: () => setDel(s) }]}
        columns={[
          { key: 'n', header: 'Supplier', sort: s => s.name, render: s => <b>{s.name}</b> },
          { key: 'p', header: 'Phone', render: s => s.phone || <span className="faint">-</span> },
          { key: 'e', header: 'Email', render: s => s.email || <span className="faint">-</span> },
          { key: 'o', header: 'Notes', render: s => <span className="muted trunc">{s.notes}</span> },
        ]} />
      {edit && (
        <Drawer title={edit.id ? `Edit ${edit.name}` : 'New supplier'} onClose={() => setEdit(null)}
          footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" disabled={!f.name.trim() || save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
          <Field label="Name"><Input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Field>
          <div className="form-grid">
            <Field label="Phone"><Input value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} placeholder="+998 90 000 00 00" /></Field>
            <Field label="Email"><Input type="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></Field>
          </div>
          <Field label="Notes" hint="Delivery windows, minimum order, what they supply"><Textarea value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></Field>
        </Drawer>
      )}
      {del && (
        <Modal title="Delete supplier" onClose={() => setDel(null)} footer={<><Button onClick={() => setDel(null)}>Keep</Button><Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate(del.id)}>Delete</Button></>}>
          <p>Delete <b>{del.name}</b>? Suppliers that have purchase orders cannot be deleted.</p>
        </Modal>
      )}
    </>
  )
}

/* ------------------------------------------------------------------ Purchase orders */
const FILTERS = [{ value: '', label: 'All' }, { value: 'draft', label: 'Draft' }, { value: 'sent', label: 'Sent' }, { value: 'partially_received', label: 'Partly received' }, { value: 'received', label: 'Received' }]

function ReceiveModal({ po, onClose, onDone }: { po: PoDetail; onClose: () => void; onDone: (p: PoDetail) => void }) {
  const toast = useToast()
  const exp0 = isoDay(new Date(Date.now() + 7 * 86400000))
  const [rows, setRows] = useState(() => po.lines.map(l => ({ line_no: l.line_no, q: String(Math.max(0, +(l.qty_purchase_units - l.qty_received).toFixed(3))), exp: exp0 })))
  const m = useMutation({
    mutationFn: () => Admin.poReceive(po.id, rows.filter(r => Number(r.q) > 0).map(r => ({ line_no: r.line_no, qty_received: Number(r.q), expires_on: r.exp }))),
    onSuccess: d => { toast(d.status === 'received' ? 'Order fully received' : 'Partial receipt saved'); onDone(d) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const any = rows.some(r => Number(r.q) > 0)
  const upd = (i: number, p: Partial<(typeof rows)[0]>) => setRows(r => r.map((x, j) => j === i ? { ...x, ...p } : x))
  return (
    <Modal wide title={`Receive goods, PO #${po.id}`} onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!any || m.isPending} onClick={() => m.mutate()}><PackageCheck />{m.isPending ? 'Receiving' : 'Receive'}</Button></>}>
      <p className="muted" style={{ marginBottom: 12 }}>Enter what actually arrived, in purchase units. Each line becomes a stock batch. Leave a line at 0 to receive it later.</p>
      <table className="po-lines">
        <thead><tr><th>Ingredient</th><th className="num">Ordered</th><th className="num">Already in</th><th style={{ width: 150 }}>Received now</th><th style={{ width: 170 }}>Expires on</th></tr></thead>
        <tbody>
          {po.lines.map((l, i) => {
            const left = l.qty_purchase_units - l.qty_received
            return (
              <tr key={l.line_no}>
                <td><b>{l.ingredient_name}</b></td>
                <td className="num">{qty(l.qty_purchase_units)} {l.purchase_unit ?? l.unit}</td>
                <td className="num">{qty(l.qty_received)}</td>
                <td><NumberInput min={0} max={left} step={1} value={rows[i].q} disabled={left <= 0} onChange={v => upd(i, { q: v })} aria-label={`Received ${l.ingredient_name}`} /></td>
                <td><DatePicker value={rows[i].exp} min={isoDay(new Date())} onChange={v => upd(i, { exp: v })} disabled={left <= 0} aria-label={`Expiry ${l.ingredient_name}`} /></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </Modal>
  )
}

function PoDrawer({ id, onClose }: { id: number; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast()
  const q = useQuery({ queryKey: ['po', id], queryFn: () => Admin.po(id) })
  const ings = useQuery({ queryKey: ['admin-ings'], queryFn: Admin.ingredients })
  const [lines, setLines] = useState<PoLineInput[]>([])
  const [expected, setExpected] = useState(''); const [note, setNote] = useState('')
  const [recv, setRecv] = useState(false); const [dirty, setDirty] = useState(false)
  const po = q.data
  const seeded = useRef(false)
  const seed = (p: PoDetail) => { setLines(p.lines.map(l => ({ ingredient_id: l.ingredient_id, qty_purchase_units: l.qty_purchase_units, unit_cost_per_purchase_unit: l.unit_cost_per_purchase_unit }))); setExpected(p.expected_on ?? ''); setNote(p.note ?? ''); setDirty(false) }
  useEffect(() => { if (po && !seeded.current) { seed(po); seeded.current = true } }, [po])
  const refresh = (d: PoDetail) => { qc.setQueryData(['po', id], d); seed(d); void qc.invalidateQueries({ queryKey: ['pos'] }); void qc.invalidateQueries({ queryKey: ['batches'] }); void qc.invalidateQueries({ queryKey: ['admin-ings'] }) }
  const body = () => ({ expected_on: expected || null, note, lines: lines.filter(l => l.ingredient_id && l.qty_purchase_units > 0) })
  const save = useMutation({ mutationFn: () => Admin.savePo(id, body()), onSuccess: d => { toast('Draft saved'); refresh(d) }, onError: (e: Error) => toast(e.message, 'error') })
  const send = useMutation({ mutationFn: async () => { if (dirty) await Admin.savePo(id, body()); return Admin.poAction(id, 'send') }, onSuccess: d => { toast('Purchase order sent'); refresh(d) }, onError: (e: Error) => toast(e.message, 'error') })
  const cancel = useMutation({ mutationFn: () => Admin.poAction(id, 'cancel'), onSuccess: d => { toast('Purchase order cancelled'); refresh(d) }, onError: (e: Error) => toast(e.message, 'error') })
  const del = useMutation({ mutationFn: () => Admin.deletePo(id), onSuccess: () => { toast('Purchase order deleted'); void qc.invalidateQueries({ queryKey: ['pos'] }); onClose() }, onError: (e: Error) => toast(e.message, 'error') })
  const draft = po?.status === 'draft'
  const set = (i: number, p: Partial<PoLineInput>) => { setLines(l => l.map((x, j) => j === i ? { ...x, ...p } : x)); setDirty(true) }
  const ingBy = useMemo(() => new Map((ings.data ?? []).map(i => [i.id, i])), [ings.data])
  const total = lines.reduce((a, l) => a + Number(l.qty_purchase_units) * Number(l.unit_cost_per_purchase_unit), 0)
  const addLine = (i: Ingredient) => { setLines(l => [...l, { ingredient_id: i.id, qty_purchase_units: 1, unit_cost_per_purchase_unit: Math.round((i.unit_cost ?? 0) * (i.purchase_unit_factor ?? 1)) }]); setDirty(true) }
  const canReceive = po && (po.status === 'sent' || po.status === 'partially_received')
  return (
    <>
      <Drawer wide title={po ? `Purchase order #${po.id}` : 'Purchase order'} onClose={onClose}
        footer={po && (
          <>
            {draft && <Button variant="danger" onClick={() => del.mutate()} disabled={del.isPending}>Delete</Button>}
            {(po.status === 'sent' || po.status === 'partially_received') && <Button variant="danger" onClick={() => cancel.mutate()} disabled={cancel.isPending}>Cancel order</Button>}
            <span className="spacer" />
            {draft ? <>
              <Button disabled={!dirty || save.isPending} onClick={() => save.mutate()}>Save draft</Button>
              <Button variant="primary" disabled={!lines.some(l => l.ingredient_id && l.qty_purchase_units > 0) || send.isPending} onClick={() => send.mutate()}><Send />{send.isPending ? 'Sending' : 'Send to supplier'}</Button>
            </> : canReceive ? <Button variant="primary" onClick={() => setRecv(true)}><PackageCheck />Receive goods</Button> : <Button onClick={onClose}>Close</Button>}
          </>
        )}>
        {q.isLoading && <><Skeleton h={60} /><Skeleton h={200} /></>}
        {q.error && <EmptyState error text={q.error.message} action={<Button size="sm" onClick={() => void q.refetch()}>Retry</Button>} />}
        {po && (
          <>
            <div className="row"><b style={{ fontSize: 18 }}>{po.supplier_name}</b><Pill tone={PO_TONE[po.status]}>{PO_LABEL[po.status]}</Pill><span className="spacer" /><span className="muted">Created {dateTime(po.created_at)}</span></div>
            <div className="kv">
              <Field label="Expected delivery">{draft ? <DatePicker clearable value={expected} placeholder="No date" min={isoDay(new Date())} onChange={v => { setExpected(v); setDirty(true) }} /> : <span>{po.expected_on ?? 'No date'}</span>}</Field>
              <Field label="Note">{draft ? <Input value={note} onChange={e => { setNote(e.target.value); setDirty(true) }} placeholder="Optional" /> : <span>{po.note || <span className="faint">-</span>}</span>}</Field>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table className="po-lines">
                <thead><tr><th>Ingredient</th><th className="num" style={{ width: draft ? 150 : undefined }}>Qty</th><th className="num" style={{ width: draft ? 160 : undefined }}>Cost / unit</th>{!draft && <th className="num">Received</th>}<th className="num">Line total</th>{draft && <th style={{ width: 36 }} />}</tr></thead>
                <tbody>
                  {draft ? lines.map((l, i) => {
                    const ing = ingBy.get(l.ingredient_id)
                    return (
                      <tr key={i}>
                        <td><b>{ing?.name ?? `#${l.ingredient_id}`}</b><div className="faint" style={{ fontSize: 12 }}>per {ing?.purchase_unit ?? ing?.unit}{ing?.purchase_unit_factor && ing.purchase_unit_factor !== 1 ? ` (${qty(ing.purchase_unit_factor)} ${ing.unit})` : ''}</div></td>
                        <td><NumberInput min={0} step={1} value={l.qty_purchase_units || ''} onChange={v => set(i, { qty_purchase_units: Number(v) })} aria-label="Quantity" /></td>
                        <td><NumberInput min={0} step={500} value={l.unit_cost_per_purchase_unit || ''} onChange={v => set(i, { unit_cost_per_purchase_unit: Number(v) })} aria-label="Unit cost" /></td>
                        <td className="num">{money(l.qty_purchase_units * l.unit_cost_per_purchase_unit)}</td>
                        <td><IconButton className="sm flat" aria-label="Remove line" onClick={() => { setLines(x => x.filter((_, j) => j !== i)); setDirty(true) }}><Trash2 /></IconButton></td>
                      </tr>
                    )
                  }) : po.lines.map(l => (
                    <tr key={l.line_no}>
                      <td><b>{l.ingredient_name}</b></td>
                      <td className="num">{qty(l.qty_purchase_units)} {l.purchase_unit ?? l.unit}</td>
                      <td className="num">{money(l.unit_cost_per_purchase_unit)}</td>
                      <td className="num">{l.qty_received >= l.qty_purchase_units ? <Pill tone="green" plain>{qty(l.qty_received)}</Pill> : l.qty_received > 0 ? <Pill tone="amber" plain>{qty(l.qty_received)} / {qty(l.qty_purchase_units)}</Pill> : <span className="faint">0</span>}</td>
                      <td className="num">{money(l.line_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {draft && !lines.length && <p className="hint" style={{ padding: '10px 8px' }}>No lines yet. Add ingredients to order.</p>}
            </div>
            {draft && (
              <Select searchable="auto" placeholder="Add ingredient" value="" onChange={v => { const i = ingBy.get(Number(v)); if (i) addLine(i) }}
                options={(ings.data ?? []).filter(i => !lines.some(l => l.ingredient_id === i.id)).map(i => ({ value: String(i.id), label: i.name, hint: i.is_low ? 'low stock' : undefined }))} icon={<Plus className="ctl-lead" />} />
            )}
            <div className="sum-row"><span className="muted">Total</span><b>{money(draft ? total : po.total_cost)}</b></div>
          </>
        )}
      </Drawer>
      {recv && po && <ReceiveModal po={po} onClose={() => setRecv(false)} onDone={d => { setRecv(false); refresh(d) }} />}
    </>
  )
}

export function PurchaseOrders() {
  const [status, setStatus] = useState('')
  const q = useQuery({ queryKey: ['pos', status], queryFn: () => Admin.pos(status || undefined), refetchInterval: 20000 })
  const sup = useQuery({ queryKey: ['suppliers'], queryFn: Admin.suppliers })
  const [openId, setOpenId] = useState<number | null>(null)
  const [newPo, setNewPo] = useState(false); const [supplier, setSupplier] = useState('')
  const [result, setResult] = useState<{ created: number; noSupplier: string[]; already: string[] } | null>(null)
  const qc = useQueryClient(); const toast = useToast()
  const sugg = useMutation({
    mutationFn: Admin.poFromSuggestions,
    onSuccess: r => { void qc.invalidateQueries({ queryKey: ['pos'] }); setResult({ created: r.created.length, noSupplier: r.skipped_no_supplier, already: r.skipped_already_ordered }); if (r.created.length === 1) setOpenId(r.created[0].id) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const create = useMutation({
    mutationFn: () => Admin.createPo({ supplier_id: Number(supplier), lines: [] }),
    onSuccess: d => { setNewPo(false); void qc.invalidateQueries({ queryKey: ['pos'] }); setOpenId(d.id) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  return (
    <>
      <PageHeader title="Purchase orders">
        <SegmentedControl aria-label="Status" value={status} onChange={setStatus} options={FILTERS} />
        <span className="spacer" />
        <Button onClick={() => { setSupplier(''); setNewPo(true) }}><Plus />New order</Button>
        <Button variant="primary" disabled={sugg.isPending} onClick={() => sugg.mutate()}><Wand2 />{sugg.isPending ? 'Working' : 'Create from suggestions'}</Button>
      </PageHeader>
      <DataTable<PurchaseOrder> title="Orders to suppliers" rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={p => p.id} onRowClick={p => setOpenId(p.id)}
        empty={status ? 'No purchase orders with this status' : 'No purchase orders yet. Use "Create from suggestions" to draft orders for low-stock ingredients.'} search={p => `${p.supplier_name} ${p.id}`}
        columns={[
          { key: 'id', header: 'PO', sort: p => p.id, render: p => <b>#{p.id}</b> },
          { key: 's', header: 'Supplier', sort: p => p.supplier_name, render: p => p.supplier_name },
          { key: 'st', header: 'Status', sort: p => p.status, render: p => <Pill tone={PO_TONE[p.status]}>{PO_LABEL[p.status]}</Pill> },
          { key: 'l', header: 'Lines', num: true, render: p => p.line_count },
          { key: 'c', header: 'Created', sort: p => p.created_at, render: p => dateTime(p.created_at) },
          { key: 'e', header: 'Expected', sort: p => p.expected_on ?? '', render: p => p.expected_on ?? <span className="faint">-</span> },
          { key: 't', header: 'Total', num: true, sort: p => Number(p.total_cost), render: p => <b>{money(p.total_cost)}</b> },
        ]} />
      {openId !== null && <PoDrawer id={openId} onClose={() => setOpenId(null)} />}
      {newPo && (
        <Modal title="New purchase order" onClose={() => setNewPo(false)} footer={<><Button onClick={() => setNewPo(false)}>Cancel</Button><Button variant="primary" disabled={!supplier || create.isPending} onClick={() => create.mutate()}>Create draft</Button></>}>
          <Field label="Supplier"><Select searchable="auto" placeholder="Choose supplier" value={supplier} onChange={setSupplier} options={(sup.data ?? []).map(s => ({ value: String(s.id), label: s.name }))} /></Field>
        </Modal>
      )}
      {result && (
        <Modal title="Suggested orders" onClose={() => setResult(null)} footer={<Button variant="primary" onClick={() => setResult(null)}>Done</Button>}>
          <div className="stack" style={{ gap: 10 }}>
            <p>{result.created ? <><b>{result.created}</b> draft {result.created === 1 ? 'order' : 'orders'} created from low-stock ingredients. Review and send them.</> : 'No new orders were needed.'}</p>
            {result.already.length > 0 && <p className="muted">Already on an open order: {result.already.join(', ')}</p>}
            {result.noSupplier.length > 0 && <div className="note-warn">No default supplier set for: {result.noSupplier.join(', ')}. Set one on the ingredient to include it.</div>}
          </div>
        </Modal>
      )}
    </>
  )
}

/* ------------------------------------------------------------------ Stock counts */
const varCls = (v: number | null) => v == null || v === 0 ? 'var-zero' : v < 0 ? 'var-neg' : 'var-pos'

function CountSheet({ id, onBack }: { id: number; onBack: () => void }) {
  const qc = useQueryClient(); const toast = useToast()
  const q = useQuery({ queryKey: ['count', id], queryFn: () => Admin.count(id) })
  const [vals, setVals] = useState<Record<number, string>>({})
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [confirm, setConfirm] = useState(false)
  const seeded = useRef(false); const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const c = q.data
  useEffect(() => { if (c && !seeded.current) { setVals(Object.fromEntries(c.lines.filter(l => l.counted_qty != null).map(l => [l.ingredient_id, String(l.counted_qty)]))); seeded.current = true } }, [c])
  const payload = (v: Record<number, string>) => c!.lines.map(l => ({ ingredient_id: l.ingredient_id, counted_qty: v[l.ingredient_id] === undefined || v[l.ingredient_id] === '' ? null : Number(v[l.ingredient_id]) }))
  const saveM = useMutation({ mutationFn: (v: Record<number, string>) => Admin.saveCountLines(id, payload(v)), onSuccess: d => { qc.setQueryData(['count', id], d); setSaving('saved'); void qc.invalidateQueries({ queryKey: ['counts'] }) }, onError: (e: Error) => { toast(e.message, 'error'); setSaving('idle') } })
  const change = (ing: number, v: string) => {
    const nv = { ...vals, [ing]: v }; setVals(nv); setSaving('saving')
    clearTimeout(timer.current); timer.current = setTimeout(() => saveM.mutate(nv), 700)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  const apply = useMutation({
    mutationFn: async () => { clearTimeout(timer.current); await Admin.saveCountLines(id, payload(vals)); return Admin.applyCount(id) },
    onSuccess: d => { qc.setQueryData(['count', id], d); setConfirm(false); toast('Count applied to stock'); void qc.invalidateQueries({ queryKey: ['counts'] }); void qc.invalidateQueries({ queryKey: ['admin-ings'] }); void qc.invalidateQueries({ queryKey: ['batches'] }); void qc.invalidateQueries({ queryKey: ['movements'] }) },
    onError: (e: Error) => { toast(e.message, 'error'); setConfirm(false) },
  })
  const open = c?.status === 'open'
  const localVar = (l: CountLine): number | null => open ? (vals[l.ingredient_id] === undefined || vals[l.ingredient_id] === '' ? null : Number(vals[l.ingredient_id]) - l.expected_qty) : l.variance
  const counted = c ? c.lines.filter(l => open ? vals[l.ingredient_id] !== undefined && vals[l.ingredient_id] !== '' : l.counted_qty != null).length : 0
  const changed = c ? c.lines.filter(l => (localVar(l) ?? 0) !== 0).length : 0
  return (
    <>
      <PageHeader title={c ? `Count #${c.id}` : 'Stock count'}>
        <Button onClick={onBack}>All counts</Button>
        <span className="spacer" />
        {open && <span className="muted">{saving === 'saving' ? 'Saving' : saving === 'saved' ? 'All changes saved' : `${counted} of ${c?.lines.length ?? 0} counted`}</span>}
        {open && <Button variant="primary" disabled={counted === 0 || apply.isPending} onClick={() => setConfirm(true)}><ClipboardCheck />Apply count</Button>}
        {c && !open && <Pill tone="green">Applied {dateTime(c.applied_at)}</Pill>}
      </PageHeader>
      {c && (
        <div className="count-sum">
          <div><span>Counted</span><b>{counted} / {c.lines.length}</b></div>
          <div><span>Lines with variance</span><b>{changed}</b></div>
          <div><span>Shrinkage</span><b className={c.shrink_value < 0 ? 'var-neg' : ''}>{money(c.shrink_value)}</b></div>
          <div><span>Surplus</span><b className={c.surplus_value > 0 ? 'var-pos' : ''}>{money(c.surplus_value)}</b></div>
          <div><span>Net variance value</span><b className={varCls(c.total_variance_value)}>{money(c.total_variance_value)}</b></div>
        </div>
      )}
      <DataTable<CountLine> title="Count sheet" rows={c?.lines} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={l => l.ingredient_id} search={l => l.ingredient_name} empty="No ingredients in this count" compact
        filters={[{ label: 'Not counted', test: l => (open ? vals[l.ingredient_id] === undefined || vals[l.ingredient_id] === '' : l.counted_qty == null) }, { label: 'With variance', test: l => (localVar(l) ?? 0) !== 0 }]}
        columns={[
          { key: 'n', header: 'Ingredient', sort: l => l.ingredient_name, render: l => <b>{l.ingredient_name}</b> },
          { key: 'e', header: 'Expected', num: true, sort: l => Number(l.expected_qty), render: l => `${qty(l.expected_qty)} ${l.unit}` },
          { key: 'c', header: 'Counted', num: true, render: l => open
            ? <div style={{ display: 'flex', justifyContent: 'flex-end' }}><NumberInput className="count-in" min={0} step={1} value={vals[l.ingredient_id] ?? ''} placeholder={l.unit} onChange={v => change(l.ingredient_id, v)} aria-label={`Counted ${l.ingredient_name}`} /></div>
            : l.counted_qty != null ? `${qty(l.counted_qty)} ${l.unit}` : <span className="faint">-</span> },
          { key: 'v', header: 'Variance', num: true, sort: l => localVar(l) ?? 0, render: l => { const v = localVar(l); return <span className={varCls(v)}>{v == null ? '-' : v === 0 ? '0' : `${signed(v)} ${l.unit}`}</span> } },
          { key: 'val', header: 'Value', num: true, sort: l => Number(l.value ?? 0), render: l => { const v = open ? (l.counted_qty != null && Number(l.counted_qty) === Number(vals[l.ingredient_id]) ? l.value : null) : l.value; return <span className={varCls(v)}>{v == null ? '-' : v === 0 ? '0' : `${v > 0 ? '+' : ''}${money(v)}`}</span> } },
        ]} />
      {confirm && c && (
        <Modal title="Apply this count?" onClose={() => setConfirm(false)} footer={<><Button onClick={() => setConfirm(false)}>Keep counting</Button><Button variant="primary" disabled={apply.isPending} onClick={() => apply.mutate()}>{apply.isPending ? 'Applying' : 'Apply to stock'}</Button></>}>
          <div className="stack" style={{ gap: 10 }}>
            <p>Stock on hand will be adjusted for <b>{counted}</b> counted ingredients ({changed} with a difference). Uncounted lines stay as they are. This cannot be undone.</p>
            <div className="receipt"><div><span>Shrinkage</span><span className="var-neg">{money(c.shrink_value)}</span></div><div><span>Surplus</span><span className="var-pos">{money(c.surplus_value)}</span></div><div className="tot"><span>Net</span><span>{money(c.total_variance_value)}</span></div></div>
          </div>
        </Modal>
      )}
    </>
  )
}

export function StockCounts() {
  const [openId, setOpenId] = useState<number | null>(null)
  const q = useQuery({ queryKey: ['counts'], queryFn: Admin.counts })
  const qc = useQueryClient(); const toast = useToast()
  const start = useMutation({ mutationFn: Admin.startCount, onSuccess: (d: StockCount) => { void qc.invalidateQueries({ queryKey: ['counts'] }); setOpenId(d.id) }, onError: (e: Error) => toast(e.message, 'error') })
  if (openId !== null) return <CountSheet id={openId} onBack={() => setOpenId(null)} />
  const openOne = q.data?.find(c => c.status === 'open')
  return (
    <>
      <PageHeader title="Stock counts">
        {openOne ? <Button variant="primary" onClick={() => setOpenId(openOne.id)}><ClipboardCheck />Continue count #{openOne.id}</Button> : <Button variant="primary" disabled={start.isPending} onClick={() => start.mutate()}><ClipboardCheck />{start.isPending ? 'Starting' : 'Start count'}</Button>}
      </PageHeader>
      <DataTable title="Counts" rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={c => c.id} onRowClick={c => setOpenId(c.id)} empty="No counts yet. Start one to compare shelf stock with the system."
        columns={[
          { key: 'id', header: 'Count', sort: c => c.id, render: c => <b>#{c.id}</b> },
          { key: 's', header: 'Status', render: c => c.status === 'open' ? <Pill tone="amber">In progress</Pill> : <Pill tone="green">Applied</Pill> },
          { key: 'p', header: 'Counted', num: true, render: c => `${c.counted_count} / ${c.line_count}` },
          { key: 'c', header: 'Started', sort: c => c.created_at, render: c => dateTime(c.created_at) },
          { key: 'a', header: 'Applied', render: c => c.applied_at ? dateTime(c.applied_at) : <span className="faint">-</span> },
          { key: 'b', header: 'By', render: c => c.created_by_name ?? '' },
        ]} />
    </>
  )
}
