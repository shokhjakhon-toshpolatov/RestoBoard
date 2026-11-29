import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { Admin } from '../../api'
import type { Batch, Ingredient, Movement } from '../../api'
import { Button, DataTable, Drawer, Field, Input, Modal, NumberInput, DatePicker, Pill, SegmentedControl, Select, useToast } from '../../components/ui'
import { dateTime, isoDay, longDate, money, qty, unitName } from '../../lib/format'
import { t, usePageTitle } from '../../i18n'
import TranslationFields, { cleanTranslations } from '../../i18n/TranslationFields'
import type { Translations } from '../../api'

export function Ingredients() {
  const q = useQuery({ queryKey: ['admin-ings'], queryFn: Admin.ingredients, refetchInterval: 15000 })
  const [edit, setEdit] = useState<Partial<Ingredient> | null>(null)
  usePageTitle(t('stock:ing.title'))
  const [f, setF] = useState({ name: '', unit: '', low_level: '', purchase_unit: '', factor: '1', supplier: '' })
  const [tr, setTr] = useState<Translations>({})
  const [del, setDel] = useState<Ingredient | null>(null)
  const sup = useQuery({ queryKey: ['suppliers'], queryFn: Admin.suppliers })
  const qc = useQueryClient(); const toast = useToast()
  const open = (i: Partial<Ingredient>) => { setEdit(i); setTr(i.translations ?? {}); setF({ name: i.name_en ?? i.name ?? '', unit: i.unit ?? '', low_level: i.low_level != null ? String(i.low_level) : '', purchase_unit: i.purchase_unit ?? '', factor: String(i.purchase_unit_factor ?? 1), supplier: i.default_supplier_id ? String(i.default_supplier_id) : '' }) }
  const save = useMutation({
    mutationFn: () => Admin.saveIngredient(edit?.id ?? null, { name: f.name.trim(), unit: f.unit.trim(), low_level: Number(f.low_level || 0), purchase_unit: f.purchase_unit.trim() || null, purchase_unit_factor: Number(f.factor) > 0 ? Number(f.factor) : 1, default_supplier_id: f.supplier ? Number(f.supplier) : null, translations: cleanTranslations(tr) }),
    onSuccess: () => { toast(t('stock:ing.saved')); setEdit(null); void qc.invalidateQueries({ queryKey: ['admin-ings'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const remove = useMutation({
    mutationFn: (id: number) => Admin.deleteIngredient(id),
    onSuccess: () => { toast(t('stock:ing.deleted')); setDel(null); void qc.invalidateQueries({ queryKey: ['admin-ings'] }) },
    onError: (e: Error) => { toast(e.message, 'error'); setDel(null) },
  })
  return (
    <>
      <DataTable<Ingredient> primary={<Button variant="primary" onClick={() => open({})}><Plus />{t('stock:ing.new')}</Button>} rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={i => i.id} onRowClick={open} empty={t('stock:ing.empty')}
        search={i => i.name} filters={[{ label: t('stock:ing.fLow'), test: i => i.is_low }, { label: t('stock:ing.fIn'), test: i => !i.is_low }]}
        kebab={i => [{ label: t('common:actions.edit'), onClick: () => open(i) }, { label: t('common:actions.delete'), danger: true, onClick: () => setDel(i) }]}
        columns={[
          { key: 'n', header: t('stock:ing.col.name'), sort: i => i.name, render: i => <b>{i.name}</b> },
          { key: 'h', header: t('stock:ing.col.onHand'), num: true, sort: i => Number(i.on_hand), render: i => `${qty(i.on_hand)} ${unitName(i.unit)}` },
          { key: 'r', header: t('stock:ing.col.reserved'), num: true, render: i => qty(i.reserved) },
          { key: 'a', header: t('stock:ing.col.available'), num: true, sort: i => Number(i.available), render: i => <b>{qty(i.available)}</b> },
          { key: 'l', header: t('stock:ing.col.low'), num: true, render: i => qty(i.low_level) },
          { key: 'pu', header: t('stock:ing.col.pu'), render: i => i.purchase_unit ? <span>{i.purchase_unit} <span className="faint">({qty(i.purchase_unit_factor ?? 1)} {unitName(i.unit)})</span></span> : <span className="faint">-</span> },
          { key: 'sp', header: t('stock:ing.col.supplier'), sort: i => i.default_supplier_name ?? '', render: i => i.default_supplier_name ?? <span className="faint">{t('common:actions.none')}</span> },
          { key: 'uc', header: t('stock:ing.col.cost'), num: true, sort: i => Number(i.unit_cost ?? 0), render: i => i.unit_cost != null ? money(Math.round(i.unit_cost * 100) / 100) : <span className="faint">-</span> },
          { key: 's', header: t('stock:ing.col.status'), sort: i => (i.is_low ? 0 : 1), render: i => i.is_low ? <Pill tone="amber">{t('stock:ing.sLow')}</Pill> : <Pill tone="green">{t('stock:ing.sIn')}</Pill> },
        ]} />
      {del && (
        <Modal title={t('stock:ing.delTitle', { name: del.name })} onClose={() => setDel(null)} footer={<><Button onClick={() => setDel(null)}>{t('common:actions.keep')}</Button><Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate(del.id)}>{t('common:actions.delete')}</Button></>}>
          <p>{t('stock:ing.delBody')}</p>
        </Modal>
      )}
      {edit && (
        <Drawer title={edit.id ? t('stock:ing.edit', { name: edit.name }) : t('stock:ing.new')} onClose={() => setEdit(null)}
          footer={<><Button onClick={() => setEdit(null)}>{t('common:actions.cancel')}</Button><Button variant="primary" disabled={!f.name.trim() || !f.unit.trim() || save.isPending} onClick={() => save.mutate()}>{t('common:actions.save')}</Button></>}>
          <TranslationFields keys={['name']} en={f} onEn={(_, v) => setF({ ...f, name: v })} tr={tr} onTr={(l, k, v) => setTr(x => ({ ...x, [l]: { ...x[l], [k]: v } }))} />
          <Field label={t('stock:ing.unit')} hint={t('stock:ing.unitHint')}><Input value={f.unit} onChange={e => setF({ ...f, unit: e.target.value })} /></Field>
          <Field label={t('stock:ing.lowLevel')} hint={t('stock:ing.lowHint')}><NumberInput min={0} step={1} value={f.low_level} onChange={v => setF({ ...f, low_level: v })} /></Field>
          <div className="form-grid">
            <Field label={t('stock:ing.purchaseUnit')} hint={t('stock:ing.purchaseHint')}><Input value={f.purchase_unit} onChange={e => setF({ ...f, purchase_unit: e.target.value })} /* i18n-ignore */ placeholder="kg" /></Field>
            <Field label={t('stock:ing.perUnit', { unit: f.purchase_unit || t('stock:ing.perUnitDefault') })} hint={t('stock:ing.perHint', { unit: f.unit || 'g' })}><NumberInput min={0} step={1} value={f.factor} onChange={v => setF({ ...f, factor: v })} /></Field>
          </div>
          <Field label={t('stock:ing.defSupplier')} hint={t('stock:ing.defHint')}><Select searchable="auto" placeholder={t('common:actions.none')} value={f.supplier} onChange={v => setF({ ...f, supplier: v })} options={[{ value: '', label: t('common:actions.none') }, ...(sup.data ?? []).map(s => ({ value: String(s.id), label: s.name }))]} /></Field>
        </Drawer>
      )}
    </>
  )
}

export function Batches() {
  usePageTitle(t('stock:batch.title'))
  const [exp, setExp] = useState(false)
  const q = useQuery({ queryKey: ['batches', exp], queryFn: () => Admin.batches(exp ? 3 : undefined) })
  const ings = useQuery({ queryKey: ['admin-ings'], queryFn: Admin.ingredients })
  const [recv, setRecv] = useState(false)
  const [waste, setWaste] = useState<Batch | null>(null)
  const [f, setF] = useState({ ingredient_id: '', qty: '', expires_on: isoDay(new Date(Date.now() + 7 * 86400000)), cost: '' })
  const [w, setW] = useState({ qty: '', note: '' })
  const qc = useQueryClient(); const toast = useToast()
  const done = () => { void qc.invalidateQueries({ queryKey: ['batches'] }); void qc.invalidateQueries({ queryKey: ['admin-ings'] }); void qc.invalidateQueries({ queryKey: ['movements'] }) }
  const receive = useMutation({
    mutationFn: () => Admin.receive({ ingredient_id: Number(f.ingredient_id), received_qty: Number(f.qty), expires_on: f.expires_on, unit_cost: Number(f.cost) > 0 && Number(f.qty) > 0 ? Number(f.cost) / Number(f.qty) : null }),
    onSuccess: () => { toast(t('stock:batch.received')); setRecv(false); setF(x => ({ ...x, qty: '', cost: '' })); done() },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const wasteM = useMutation({
    mutationFn: () => Admin.waste({ batch_id: waste!.id, qty: Number(w.qty), note: w.note }),
    onSuccess: () => { toast(t('stock:batch.wasteSaved')); setWaste(null); done() },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const today = isoDay(new Date())
  const remaining = (b: Batch) => Number(b.remaining_qty ?? b.on_hand ?? b.received_qty)
  const ingName = (b: Batch) => b.ingredient_name ?? ings.data?.find(i => i.id === b.ingredient_id)?.name ?? `#${b.ingredient_id}`
  const openWaste = (b: Batch) => { setWaste(b); setW({ qty: '', note: '' }) }
  return (
    <>
      <DataTable<Batch> lead={<SegmentedControl aria-label={t('stock:batch.filterAria')} value={exp ? 'exp' : 'all'} onChange={v => setExp(v === 'exp')} options={[{ value: 'all', label: t('common:actions.all') }, { value: 'exp', label: t('stock:batch.expiring') }]} />} primary={<Button variant="primary" onClick={() => setRecv(true)}><Plus />{t('stock:batch.receive')}</Button>} rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={b => b.id} empty={exp ? t('stock:batch.emptyExp') : t('stock:batch.empty')}
        search={b => ingName(b)}
        filters={[{ label: t('stock:batch.fExpired'), test: b => b.expires_on < today }, { label: t('stock:batch.fActive'), test: b => b.expires_on >= today && remaining(b) > 0 }]}
        kebab={b => [{ label: t('stock:batch.recordWaste'), onClick: () => openWaste(b), danger: true }]}
        columns={[
          { key: 'id', header: t('stock:batch.col.batch'), sort: b => b.id, render: b => <b>#{b.id}</b> },
          { key: 'i', header: t('stock:batch.col.ing'), sort: ingName, render: ingName },
          { key: 'rc', header: t('stock:batch.col.received'), num: true, render: b => qty(b.received_qty) },
          { key: 'rm', header: t('stock:batch.col.remaining'), num: true, sort: remaining, render: b => qty(remaining(b)) },
          { key: 'uc', header: t('stock:batch.col.cost'), num: true, render: b => b.unit_cost != null ? money(Math.round(Number(b.unit_cost) * 100) / 100) : <span className="faint">-</span> },
          { key: 'po', header: t('stock:batch.col.po'), render: b => b.po_id ? <Pill tone="blue" plain>{t('stock:batch.po', { id: b.po_id })}</Pill> : <span className="faint">-</span> },
          { key: 'e', header: t('stock:batch.col.expires'), sort: b => b.expires_on, render: b => b.expires_on < today ? <Pill tone="red">{t('stock:batch.expired', { date: longDate(b.expires_on) })}</Pill> : <span>{longDate(b.expires_on)}</span> },
        ]} />
      {recv && (
        <Drawer title={t('stock:batch.receive')} onClose={() => setRecv(false)}
          footer={<><Button onClick={() => setRecv(false)}>{t('common:actions.cancel')}</Button><Button variant="primary" disabled={!f.ingredient_id || !(Number(f.qty) > 0) || !f.expires_on || receive.isPending} onClick={() => receive.mutate()}>{t('stock:batch.receiveBtn')}</Button></>}>
          <Field label={t('stock:batch.ingredient')}><Select searchable="auto" placeholder={t('stock:batch.choose')} value={f.ingredient_id} onChange={v => setF({ ...f, ingredient_id: v })} options={(ings.data ?? []).map(i => ({ value: String(i.id), label: `${i.name} (${unitName(i.unit)})` }))} /></Field>
          <Field label={t('stock:batch.qty')}><NumberInput min={0} step={1} value={f.qty} onChange={v => setF({ ...f, qty: v })} /></Field>
          <Field label={t('stock:batch.totalCost', { cur: t('common:currency') })} hint={Number(f.cost) > 0 && Number(f.qty) > 0 ? t('stock:batch.perUnit', { cost: money(Math.round((Number(f.cost) / Number(f.qty)) * 100) / 100), unit: unitName(ings.data?.find(i => String(i.id) === f.ingredient_id)?.unit ?? '') }) : t('stock:batch.costHint')}><NumberInput min={0} step={1000} value={f.cost} onChange={v => setF({ ...f, cost: v })} /></Field>
          <Field label={t('stock:batch.expiresOn')}><DatePicker min={new Date().toISOString().slice(0, 10)} placeholder={t('common:ui.selectDate')} value={f.expires_on} onChange={v => setF({ ...f, expires_on: v })} /></Field>
        </Drawer>
      )}
      {waste && (
        <Drawer title={t('stock:batch.wasteTitle', { id: waste.id })} onClose={() => setWaste(null)}
          footer={<><Button onClick={() => setWaste(null)}>{t('common:actions.cancel')}</Button><Button variant="primary" disabled={!(Number(w.qty) > 0) || Number(w.qty) > remaining(waste) || wasteM.isPending} onClick={() => wasteM.mutate()}>{t('stock:batch.recordWaste')}</Button></>}>
          <p className="muted">{t('stock:batch.wasteInfo', { name: ingName(waste), qty: qty(remaining(waste)) })}</p>
          <Field label={t('stock:batch.wasted')}><NumberInput min={0} step={1} value={w.qty} onChange={v => setW({ ...w, qty: v })} /></Field>
          <Field label={t('stock:batch.reason')}><Input value={w.note} onChange={e => setW({ ...w, note: e.target.value })} placeholder={t('stock:batch.reasonPh')} /></Field>
        </Drawer>
      )}
    </>
  )
}

export function Movements() {
  usePageTitle(t('stock:mov.title'))
  const [ing, setIng] = useState('')
  const ings = useQuery({ queryKey: ['admin-ings'], queryFn: Admin.ingredients })
  const q = useQuery({ queryKey: ['movements', ing], queryFn: () => Admin.movements(ing ? Number(ing) : undefined, 300) })
  const d = (n: number) => <span style={{ color: n < 0 ? 'var(--danger)' : n > 0 ? 'var(--success)' : 'var(--text-3)', fontWeight: 600 }}>{n > 0 ? '+' : ''}{qty(n)}</span>
  const name = (m: Movement) => m.ingredient_name ?? ings.data?.find(i => i.id === m.ingredient_id)?.name ?? `#${m.ingredient_id}`
  return (
    <>
      <DataTable<Movement> lead={<Select searchable="auto" style={{ width: 240 }} value={ing} onChange={setIng} aria-label={t('stock:mov.ingredient')} options={[{ value: '', label: t('stock:mov.all') }, ...(ings.data ?? []).map(i => ({ value: String(i.id), label: i.name }))]} />} rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={m => m.id} empty={t('stock:mov.empty')} search={m => `${name(m)} ${m.reason} ${m.note ?? ''}`}
        columns={[
          { key: 't', header: t('stock:mov.col.time'), sort: m => m.created_at, render: m => dateTime(m.created_at) },
          { key: 'i', header: t('stock:mov.col.ing'), sort: name, render: m => <b>{name(m)}</b> },
          { key: 'r', header: t('stock:mov.col.reason'), render: m => <Pill tone="blue" plain>{t(`stock:mov.reason.${m.reason}`, { defaultValue: m.reason })}</Pill> },
          { key: 'b', header: t('stock:mov.col.batch'), render: m => m.batch_id ? `#${m.batch_id}` : '' },
          { key: 'o', header: t('stock:mov.col.order'), render: m => m.order_id ? `#${m.order_id}` : '' },
          { key: 'h', header: t('stock:mov.col.onHand'), num: true, render: m => d(Number(m.on_hand_delta)) },
          { key: 'rs', header: t('stock:mov.col.reserved'), num: true, render: m => d(Number(m.reserved_delta)) },
          { key: 'n', header: t('stock:mov.col.note'), render: m => <span className="muted">{m.note}</span> },
        ]} />
    </>
  )
}
