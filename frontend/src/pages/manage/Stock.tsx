import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { Admin } from '../../api'
import type { Batch, Ingredient, Movement } from '../../api'
import { Button, DataTable, Drawer, Field, Input, PageHeader, NumberInput, DatePicker, Pill, SegmentedControl, Select, useToast } from '../../components/ui'
import { dateTime, isoDay, money, qty } from '../../lib/format'

export function Ingredients() {
  const q = useQuery({ queryKey: ['admin-ings'], queryFn: Admin.ingredients, refetchInterval: 15000 })
  const [edit, setEdit] = useState<Partial<Ingredient> | null>(null)
  const [f, setF] = useState({ name: '', unit: '', low_level: '', purchase_unit: '', factor: '1', supplier: '' })
  const sup = useQuery({ queryKey: ['suppliers'], queryFn: Admin.suppliers })
  const qc = useQueryClient(); const toast = useToast()
  const open = (i: Partial<Ingredient>) => { setEdit(i); setF({ name: i.name ?? '', unit: i.unit ?? '', low_level: i.low_level != null ? String(i.low_level) : '', purchase_unit: i.purchase_unit ?? '', factor: String(i.purchase_unit_factor ?? 1), supplier: i.default_supplier_id ? String(i.default_supplier_id) : '' }) }
  const save = useMutation({
    mutationFn: () => Admin.saveIngredient(edit?.id ?? null, { name: f.name.trim(), unit: f.unit.trim(), low_level: Number(f.low_level || 0), purchase_unit: f.purchase_unit.trim() || null, purchase_unit_factor: Number(f.factor) > 0 ? Number(f.factor) : 1, default_supplier_id: f.supplier ? Number(f.supplier) : null }),
    onSuccess: () => { toast('Ingredient saved'); setEdit(null); void qc.invalidateQueries({ queryKey: ['admin-ings'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  return (
    <>
      <PageHeader title="Inventory"><Button variant="primary" onClick={() => open({})}><Plus />New ingredient</Button></PageHeader>
      <DataTable<Ingredient> title="Ingredients" rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={i => i.id} onRowClick={open} empty="No ingredients yet"
        search={i => i.name} checkboxes filters={[{ label: 'Low stock', test: i => i.is_low }, { label: 'In stock', test: i => !i.is_low }]}
        kebab={i => [{ label: 'Edit', onClick: () => open(i) }]}
        columns={[
          { key: 'n', header: 'Ingredient', sort: i => i.name, render: i => <b>{i.name}</b> },
          { key: 'h', header: 'On hand', num: true, sort: i => Number(i.on_hand), render: i => `${qty(i.on_hand)} ${i.unit}` },
          { key: 'r', header: 'Reserved', num: true, render: i => qty(i.reserved) },
          { key: 'a', header: 'Available', num: true, sort: i => Number(i.available), render: i => <b>{qty(i.available)}</b> },
          { key: 'l', header: 'Low level', num: true, render: i => qty(i.low_level) },
          { key: 'pu', header: 'Purchase unit', render: i => i.purchase_unit ? <span>{i.purchase_unit} <span className="faint">({qty(i.purchase_unit_factor ?? 1)} {i.unit})</span></span> : <span className="faint">-</span> },
          { key: 'sp', header: 'Default supplier', sort: i => i.default_supplier_name ?? '', render: i => i.default_supplier_name ?? <span className="faint">None</span> },
          { key: 'uc', header: 'Cost / unit', num: true, sort: i => Number(i.unit_cost ?? 0), render: i => i.unit_cost != null ? money(Math.round(i.unit_cost * 100) / 100) : <span className="faint">-</span> },
          { key: 's', header: 'Status', sort: i => (i.is_low ? 0 : 1), render: i => i.is_low ? <Pill tone="amber">Low</Pill> : <Pill tone="green">In stock</Pill> },
        ]} />
      {edit && (
        <Drawer title={edit.id ? `Edit ${edit.name}` : 'New ingredient'} onClose={() => setEdit(null)}
          footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" disabled={!f.name.trim() || !f.unit.trim() || save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
          <Field label="Name"><Input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Unit" hint="g, ml, piece"><Input value={f.unit} onChange={e => setF({ ...f, unit: e.target.value })} /></Field>
          <Field label="Low stock level" hint="Flag as low when available falls to this"><NumberInput min={0} step={1} value={f.low_level} onChange={v => setF({ ...f, low_level: v })} /></Field>
          <div className="form-grid">
            <Field label="Purchase unit" hint="How you buy it, e.g. kg, box"><Input value={f.purchase_unit} onChange={e => setF({ ...f, purchase_unit: e.target.value })} placeholder="kg" /></Field>
            <Field label={`Base units per ${f.purchase_unit || 'purchase unit'}`} hint={`e.g. 1000 ${f.unit || 'g'} per kg`}><NumberInput min={0} step={1} value={f.factor} onChange={v => setF({ ...f, factor: v })} /></Field>
          </div>
          <Field label="Default supplier" hint="Used by 'Create from suggestions'"><Select searchable="auto" placeholder="None" value={f.supplier} onChange={v => setF({ ...f, supplier: v })} options={[{ value: '', label: 'None' }, ...(sup.data ?? []).map(s => ({ value: String(s.id), label: s.name }))]} /></Field>
        </Drawer>
      )}
    </>
  )
}

export function Batches() {
  const [exp, setExp] = useState(false)
  const q = useQuery({ queryKey: ['batches', exp], queryFn: () => Admin.batches(exp ? 3 : undefined) })
  const ings = useQuery({ queryKey: ['admin-ings'], queryFn: Admin.ingredients })
  const [recv, setRecv] = useState(false)
  const [waste, setWaste] = useState<Batch | null>(null)
  const [f, setF] = useState({ ingredient_id: '', qty: '', expires_on: isoDay(new Date(Date.now() + 7 * 86400000)) })
  const [w, setW] = useState({ qty: '', note: '' })
  const qc = useQueryClient(); const toast = useToast()
  const done = () => { void qc.invalidateQueries({ queryKey: ['batches'] }); void qc.invalidateQueries({ queryKey: ['admin-ings'] }); void qc.invalidateQueries({ queryKey: ['movements'] }) }
  const receive = useMutation({
    mutationFn: () => Admin.receive({ ingredient_id: Number(f.ingredient_id), received_qty: Number(f.qty), expires_on: f.expires_on }),
    onSuccess: () => { toast('Stock received'); setRecv(false); setF(x => ({ ...x, qty: '' })); done() },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const wasteM = useMutation({
    mutationFn: () => Admin.waste({ batch_id: waste!.id, qty: Number(w.qty), note: w.note }),
    onSuccess: () => { toast('Waste recorded'); setWaste(null); done() },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const today = isoDay(new Date())
  const remaining = (b: Batch) => Number(b.remaining_qty ?? b.on_hand ?? b.received_qty)
  const ingName = (b: Batch) => b.ingredient_name ?? ings.data?.find(i => i.id === b.ingredient_id)?.name ?? `#${b.ingredient_id}`
  const openWaste = (b: Batch) => { setWaste(b); setW({ qty: '', note: '' }) }
  return (
    <>
      <PageHeader title="Batches & waste">
        <SegmentedControl aria-label="Filter" value={exp ? 'exp' : 'all'} onChange={v => setExp(v === 'exp')} options={[{ value: 'all', label: 'All' }, { value: 'exp', label: 'Expiring in 3 days' }]} />
        <Button variant="primary" onClick={() => setRecv(true)}><Plus />Receive stock</Button>
      </PageHeader>
      <DataTable<Batch> title="Batches" rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={b => b.id} empty={exp ? 'No batches expire soon' : 'No batches received yet'}
        search={b => ingName(b)} checkboxes
        filters={[{ label: 'Expired', test: b => b.expires_on < today }, { label: 'Active', test: b => b.expires_on >= today && remaining(b) > 0 }]}
        kebab={b => [{ label: 'Record waste', onClick: () => openWaste(b), danger: true }]}
        columns={[
          { key: 'id', header: 'Batch', sort: b => b.id, render: b => <b>#{b.id}</b> },
          { key: 'i', header: 'Ingredient', sort: ingName, render: ingName },
          { key: 'rc', header: 'Received', num: true, render: b => qty(b.received_qty) },
          { key: 'rm', header: 'Remaining', num: true, sort: remaining, render: b => qty(remaining(b)) },
          { key: 'uc', header: 'Unit cost', num: true, render: b => b.unit_cost != null ? money(Math.round(Number(b.unit_cost) * 100) / 100) : <span className="faint">-</span> },
          { key: 'po', header: 'PO', render: b => b.po_id ? <Pill tone="blue" plain>PO #{b.po_id}</Pill> : <span className="faint">-</span> },
          { key: 'e', header: 'Expires', sort: b => b.expires_on, render: b => b.expires_on < today ? <Pill tone="red">{b.expires_on} expired</Pill> : <span>{b.expires_on}</span> },
        ]} />
      {recv && (
        <Drawer title="Receive stock" onClose={() => setRecv(false)}
          footer={<><Button onClick={() => setRecv(false)}>Cancel</Button><Button variant="primary" disabled={!f.ingredient_id || !(Number(f.qty) > 0) || !f.expires_on || receive.isPending} onClick={() => receive.mutate()}>Receive</Button></>}>
          <Field label="Ingredient"><Select searchable="auto" placeholder="Choose" value={f.ingredient_id} onChange={v => setF({ ...f, ingredient_id: v })} options={(ings.data ?? []).map(i => ({ value: String(i.id), label: `${i.name} (${i.unit})` }))} /></Field>
          <Field label="Quantity"><NumberInput min={0} step={1} value={f.qty} onChange={v => setF({ ...f, qty: v })} /></Field>
          <Field label="Expires on"><DatePicker min={new Date().toISOString().slice(0, 10)} placeholder="Select date" value={f.expires_on} onChange={v => setF({ ...f, expires_on: v })} /></Field>
        </Drawer>
      )}
      {waste && (
        <Drawer title={`Waste from batch #${waste.id}`} onClose={() => setWaste(null)}
          footer={<><Button onClick={() => setWaste(null)}>Cancel</Button><Button variant="primary" disabled={!(Number(w.qty) > 0) || Number(w.qty) > remaining(waste) || wasteM.isPending} onClick={() => wasteM.mutate()}>Record waste</Button></>}>
          <p className="muted">{ingName(waste)} · remaining in batch: <b>{qty(remaining(waste))}</b></p>
          <Field label="Quantity wasted"><NumberInput min={0} step={1} value={w.qty} onChange={v => setW({ ...w, qty: v })} /></Field>
          <Field label="Reason"><Input value={w.note} onChange={e => setW({ ...w, note: e.target.value })} placeholder="Spoiled, dropped, expired" /></Field>
        </Drawer>
      )}
    </>
  )
}

export function Movements() {
  const [ing, setIng] = useState('')
  const ings = useQuery({ queryKey: ['admin-ings'], queryFn: Admin.ingredients })
  const q = useQuery({ queryKey: ['movements', ing], queryFn: () => Admin.movements(ing ? Number(ing) : undefined, 300) })
  const d = (n: number) => <span style={{ color: n < 0 ? 'var(--danger)' : n > 0 ? 'var(--success)' : 'var(--text-3)', fontWeight: 600 }}>{n > 0 ? '+' : ''}{qty(n)}</span>
  const name = (m: Movement) => m.ingredient_name ?? ings.data?.find(i => i.id === m.ingredient_id)?.name ?? `#${m.ingredient_id}`
  return (
    <>
      <PageHeader title="Movements">
        <Select searchable="auto" style={{ width: 240 }} value={ing} onChange={setIng} aria-label="Ingredient" options={[{ value: '', label: 'All ingredients' }, ...(ings.data ?? []).map(i => ({ value: String(i.id), label: i.name }))]} />
      </PageHeader>
      <DataTable<Movement> title="Stock ledger" rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={m => m.id} empty="No movements recorded" search={m => `${name(m)} ${m.reason} ${m.note ?? ''}`}
        columns={[
          { key: 't', header: 'Time', sort: m => m.created_at, render: m => dateTime(m.created_at) },
          { key: 'i', header: 'Ingredient', sort: name, render: m => <b>{name(m)}</b> },
          { key: 'r', header: 'Reason', render: m => <Pill tone="blue" plain>{m.reason}</Pill> },
          { key: 'b', header: 'Batch', render: m => m.batch_id ? `#${m.batch_id}` : '' },
          { key: 'o', header: 'Order', render: m => m.order_id ? `#${m.order_id}` : '' },
          { key: 'h', header: 'On hand', num: true, render: m => d(Number(m.on_hand_delta)) },
          { key: 'rs', header: 'Reserved', num: true, render: m => d(Number(m.reserved_delta)) },
          { key: 'n', header: 'Note', render: m => <span className="muted">{m.note}</span> },
        ]} />
    </>
  )
}
