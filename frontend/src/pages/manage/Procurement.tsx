import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ClipboardCheck, PackageCheck, Plus, Send, Trash2, Wand2 } from 'lucide-react'
import { Admin } from '../../api'
import type { CountLine, Ingredient, PoDetail, PoLineInput, PurchaseOrder, StockCount, Supplier } from '../../api'
import { Button, DataTable, DatePicker, Drawer, EmptyState, Field, IconButton, Input, Modal, NumberInput, PageHeader, Pill, SegmentedControl, Select, Skeleton, Textarea, useToast } from '../../components/ui'
import { dateTime, isoDay, longDate, money, poLabel, PO_TONE, qty, signed, unitName } from '../../lib/format'
import { t, usePageTitle } from '../../i18n'

/* ------------------------------------------------------------------ Suppliers */
export function Suppliers() {
  const q = useQuery({ queryKey: ['suppliers'], queryFn: Admin.suppliers })
  const [edit, setEdit] = useState<Partial<Supplier> | null>(null)
  usePageTitle(t('procurement:sup.title'))
  const [del, setDel] = useState<Supplier | null>(null)
  const [f, setF] = useState({ name: '', phone: '', email: '', notes: '' })
  const qc = useQueryClient(); const toast = useToast()
  const open = (s: Partial<Supplier>) => { setEdit(s); setF({ name: s.name ?? '', phone: s.phone ?? '', email: s.email ?? '', notes: s.notes ?? '' }) }
  const save = useMutation({
    mutationFn: () => Admin.saveSupplier(edit?.id ?? null, { name: f.name.trim(), phone: f.phone.trim() || null, email: f.email.trim() || null, notes: f.notes.trim() || null }),
    onSuccess: () => { toast(t('procurement:sup.saved')); setEdit(null); void qc.invalidateQueries({ queryKey: ['suppliers'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const remove = useMutation({
    mutationFn: (id: number) => Admin.deleteSupplier(id),
    onSuccess: () => { toast(t('procurement:sup.deleted')); setDel(null); void qc.invalidateQueries({ queryKey: ['suppliers'] }) },
    onError: (e: Error) => { toast(e.message, 'error'); setDel(null) },
  })
  return (
    <>
      <PageHeader title={t('procurement:sup.title')}><Button variant="primary" onClick={() => open({})}><Plus />{t('procurement:sup.new')}</Button></PageHeader>
      <DataTable<Supplier> title={t('procurement:sup.title')} rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={s => s.id} onRowClick={open} empty={t('procurement:sup.empty')} search={s => `${s.name} ${s.email ?? ''}`}
        kebab={s => [{ label: t('common:actions.edit'), onClick: () => open(s) }, { label: t('common:actions.delete'), danger: true, onClick: () => setDel(s) }]}
        columns={[
          { key: 'n', header: t('procurement:sup.col.name'), sort: s => s.name, render: s => <b>{s.name}</b> },
          { key: 'p', header: t('procurement:sup.col.phone'), render: s => s.phone || <span className="faint">-</span> },
          { key: 'e', header: t('procurement:sup.col.email'), render: s => s.email || <span className="faint">-</span> },
          { key: 'o', header: t('procurement:sup.col.notes'), render: s => <span className="muted trunc">{s.notes}</span> },
        ]} />
      {edit && (
        <Drawer title={edit.id ? t('procurement:sup.edit', { name: edit.name }) : t('procurement:sup.new')} onClose={() => setEdit(null)}
          footer={<><Button onClick={() => setEdit(null)}>{t('common:actions.cancel')}</Button><Button variant="primary" disabled={!f.name.trim() || save.isPending} onClick={() => save.mutate()}>{t('common:actions.save')}</Button></>}>
          <Field label={t('procurement:sup.name')}><Input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Field>
          <div className="form-grid">
            <Field label={t('procurement:sup.phone')}><Input value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} placeholder="+998 90 000 00 00" /></Field>
            <Field label={t('procurement:sup.email')}><Input type="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></Field>
          </div>
          <Field label={t('procurement:sup.notes')} hint={t('procurement:sup.notesHint')}><Textarea value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></Field>
        </Drawer>
      )}
      {del && (
        <Modal title={t('procurement:sup.delTitle')} onClose={() => setDel(null)} footer={<><Button onClick={() => setDel(null)}>{t('common:actions.keep')}</Button><Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate(del.id)}>{t('common:actions.delete')}</Button></>}>
          <p>{t('procurement:sup.delBody', { name: del.name })}</p>
        </Modal>
      )}
    </>
  )
}

/* ------------------------------------------------------------------ Purchase orders */
const filters = () => [{ value: '', label: t('common:actions.all') }, ...['draft', 'sent', 'partially_received', 'received'].map(v => ({ value: v, label: poLabel(v) }))]

function ReceiveModal({ po, onClose, onDone }: { po: PoDetail; onClose: () => void; onDone: (p: PoDetail) => void }) {
  const toast = useToast()
  const exp0 = isoDay(new Date(Date.now() + 7 * 86400000))
  const [rows, setRows] = useState(() => po.lines.map(l => ({ line_no: l.line_no, q: String(Math.max(0, +(l.qty_purchase_units - l.qty_received).toFixed(3))), exp: exp0 })))
  const m = useMutation({
    mutationFn: () => Admin.poReceive(po.id, rows.filter(r => Number(r.q) > 0).map(r => ({ line_no: r.line_no, qty_received: Number(r.q), expires_on: r.exp }))),
    onSuccess: d => { toast(d.status === 'received' ? t('procurement:po.recvDone') : t('procurement:po.recvPartial')); onDone(d) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const any = rows.some(r => Number(r.q) > 0)
  const upd = (i: number, p: Partial<(typeof rows)[0]>) => setRows(r => r.map((x, j) => j === i ? { ...x, ...p } : x))
  return (
    <Modal wide title={t('procurement:po.recvTitle', { id: po.id })} onClose={onClose}
      footer={<><Button onClick={onClose}>{t('common:actions.cancel')}</Button><Button variant="primary" disabled={!any || m.isPending} onClick={() => m.mutate()}><PackageCheck />{m.isPending ? t('procurement:po.receiving') : t('procurement:po.receiveBtn')}</Button></>}>
      <p className="muted" style={{ marginBottom: 12 }}>{t('procurement:po.recvIntro')}</p>
      <table className="po-lines">
        <thead><tr><th>{t('procurement:po.ing')}</th><th className="num">{t('procurement:po.ordered')}</th><th className="num">{t('procurement:po.alreadyIn')}</th><th style={{ width: 150 }}>{t('procurement:po.receivedNow')}</th><th style={{ width: 170 }}>{t('procurement:po.expiresOn')}</th></tr></thead>
        <tbody>
          {po.lines.map((l, i) => {
            const left = l.qty_purchase_units - l.qty_received
            return (
              <tr key={l.line_no}>
                <td><b>{l.ingredient_name}</b></td>
                <td className="num">{qty(l.qty_purchase_units)} {l.purchase_unit ?? unitName(l.unit)}</td>
                <td className="num">{qty(l.qty_received)}</td>
                <td><NumberInput min={0} max={left} step={1} value={rows[i].q} disabled={left <= 0} onChange={v => upd(i, { q: v })} aria-label={t('procurement:po.aRecv', { name: l.ingredient_name })} /></td>
                <td><DatePicker value={rows[i].exp} min={isoDay(new Date())} onChange={v => upd(i, { exp: v })} disabled={left <= 0} aria-label={t('procurement:po.aExp', { name: l.ingredient_name })} /></td>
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
  const save = useMutation({ mutationFn: () => Admin.savePo(id, body()), onSuccess: d => { toast(t('procurement:po.draftSaved')); refresh(d) }, onError: (e: Error) => toast(e.message, 'error') })
  const send = useMutation({ mutationFn: async () => { if (dirty) await Admin.savePo(id, body()); return Admin.poAction(id, 'send') }, onSuccess: d => { toast(t('procurement:po.sent')); refresh(d) }, onError: (e: Error) => toast(e.message, 'error') })
  const cancel = useMutation({ mutationFn: () => Admin.poAction(id, 'cancel'), onSuccess: d => { toast(t('procurement:po.cancelled')); refresh(d) }, onError: (e: Error) => toast(e.message, 'error') })
  const del = useMutation({ mutationFn: () => Admin.deletePo(id), onSuccess: () => { toast(t('procurement:po.deleted')); void qc.invalidateQueries({ queryKey: ['pos'] }); onClose() }, onError: (e: Error) => toast(e.message, 'error') })
  const draft = po?.status === 'draft'
  const set = (i: number, p: Partial<PoLineInput>) => { setLines(l => l.map((x, j) => j === i ? { ...x, ...p } : x)); setDirty(true) }
  const ingBy = useMemo(() => new Map((ings.data ?? []).map(i => [i.id, i])), [ings.data])
  const total = lines.reduce((a, l) => a + Number(l.qty_purchase_units) * Number(l.unit_cost_per_purchase_unit), 0)
  const addLine = (i: Ingredient) => { setLines(l => [...l, { ingredient_id: i.id, qty_purchase_units: 1, unit_cost_per_purchase_unit: Math.round((i.unit_cost ?? 0) * (i.purchase_unit_factor ?? 1)) }]); setDirty(true) }
  const canReceive = po && (po.status === 'sent' || po.status === 'partially_received')
  return (
    <>
      <Drawer wide title={po ? t('procurement:po.drawerTitle', { id: po.id }) : t('procurement:po.drawerTitleLoading')} onClose={onClose}
        footer={po && (
          <>
            {draft && <Button variant="danger" onClick={() => del.mutate()} disabled={del.isPending}>{t('procurement:po.delete')}</Button>}
            {(po.status === 'sent' || po.status === 'partially_received') && <Button variant="danger" onClick={() => cancel.mutate()} disabled={cancel.isPending}>{t('procurement:po.cancelOrder')}</Button>}
            <span className="spacer" />
            {draft ? <>
              <Button disabled={!dirty || save.isPending} onClick={() => save.mutate()}>{t('procurement:po.saveDraft')}</Button>
              <Button variant="primary" disabled={!lines.some(l => l.ingredient_id && l.qty_purchase_units > 0) || send.isPending} onClick={() => send.mutate()}><Send />{send.isPending ? t('procurement:po.sending') : t('procurement:po.send')}</Button>
            </> : canReceive ? <Button variant="primary" onClick={() => setRecv(true)}><PackageCheck />{t('procurement:po.receive')}</Button> : <Button onClick={onClose}>{t('common:actions.close')}</Button>}
          </>
        )}>
        {q.isLoading && <><Skeleton h={60} /><Skeleton h={200} /></>}
        {q.error && <EmptyState error text={q.error.message} action={<Button size="sm" onClick={() => void q.refetch()}>{t('common:actions.retry')}</Button>} />}
        {po && (
          <>
            <div className="row"><b style={{ fontSize: 18 }}>{po.supplier_name}</b><Pill tone={PO_TONE[po.status]}>{poLabel(po.status)}</Pill><span className="spacer" /><span className="muted">{t('procurement:po.created', { date: dateTime(po.created_at) })}</span></div>
            <div className="kv">
              <Field label={t('procurement:po.expectedDelivery')}>{draft ? <DatePicker clearable value={expected} placeholder={t('procurement:po.noDate')} min={isoDay(new Date())} onChange={v => { setExpected(v); setDirty(true) }} /> : <span>{po.expected_on ? longDate(po.expected_on) : t('procurement:po.noDate')}</span>}</Field>
              <Field label={t('procurement:po.note')}>{draft ? <Input value={note} onChange={e => { setNote(e.target.value); setDirty(true) }} placeholder={t('common:actions.optional')} /> : <span>{po.note || <span className="faint">-</span>}</span>}</Field>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table className="po-lines">
                <thead><tr><th>{t('procurement:po.ing')}</th><th className="num" style={{ width: draft ? 150 : undefined }}>{t('procurement:po.qty')}</th><th className="num" style={{ width: draft ? 160 : undefined }}>{t('procurement:po.costUnit')}</th>{!draft && <th className="num">{t('procurement:po.received')}</th>}<th className="num">{t('procurement:po.lineTotal')}</th>{draft && <th style={{ width: 36 }} />}</tr></thead>
                <tbody>
                  {draft ? lines.map((l, i) => {
                    const ing = ingBy.get(l.ingredient_id)
                    return (
                      <tr key={i}>
                        <td><b>{ing?.name ?? `#${l.ingredient_id}`}</b><div className="faint" style={{ fontSize: 12 }}>{t('procurement:po.per', { unit: ing?.purchase_unit ?? t(`common:units.${ing?.unit}`, { defaultValue: ing?.unit ?? '' }) })}{ing?.purchase_unit_factor && ing.purchase_unit_factor !== 1 ? ` (${qty(ing.purchase_unit_factor)} ${unitName(ing.unit)})` : ''}</div></td>
                        <td><NumberInput min={0} step={1} value={l.qty_purchase_units || ''} onChange={v => set(i, { qty_purchase_units: Number(v) })} aria-label={t('procurement:po.aQty')} /></td>
                        <td><NumberInput min={0} step={500} value={l.unit_cost_per_purchase_unit || ''} onChange={v => set(i, { unit_cost_per_purchase_unit: Number(v) })} aria-label={t('procurement:po.aCost')} /></td>
                        <td className="num">{money(l.qty_purchase_units * l.unit_cost_per_purchase_unit)}</td>
                        <td><IconButton className="sm flat" aria-label={t('procurement:po.aRemove')} onClick={() => { setLines(x => x.filter((_, j) => j !== i)); setDirty(true) }}><Trash2 /></IconButton></td>
                      </tr>
                    )
                  }) : po.lines.map(l => (
                    <tr key={l.line_no}>
                      <td><b>{l.ingredient_name}</b></td>
                      <td className="num">{qty(l.qty_purchase_units)} {l.purchase_unit ?? unitName(l.unit)}</td>
                      <td className="num">{money(l.unit_cost_per_purchase_unit)}</td>
                      <td className="num">{l.qty_received >= l.qty_purchase_units ? <Pill tone="green" plain>{qty(l.qty_received)}</Pill> : l.qty_received > 0 ? <Pill tone="amber" plain>{qty(l.qty_received)} / {qty(l.qty_purchase_units)}</Pill> : <span className="faint">0</span>}</td>
                      <td className="num">{money(l.line_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {draft && !lines.length && <p className="hint" style={{ padding: '10px 8px' }}>{t('procurement:po.noLines')}</p>}
            </div>
            {draft && (
              <Select searchable="auto" placeholder={t('procurement:po.addIng')} value="" onChange={v => { const i = ingBy.get(Number(v)); if (i) addLine(i) }}
                options={(ings.data ?? []).filter(i => !lines.some(l => l.ingredient_id === i.id)).map(i => ({ value: String(i.id), label: i.name, hint: i.is_low ? t('procurement:po.lowHint') : undefined }))} icon={<Plus className="ctl-lead" />} />
            )}
            <div className="sum-row"><span className="muted">{t('procurement:po.total')}</span><b>{money(draft ? total : po.total_cost)}</b></div>
          </>
        )}
      </Drawer>
      {recv && po && <ReceiveModal po={po} onClose={() => setRecv(false)} onDone={d => { setRecv(false); refresh(d) }} />}
    </>
  )
}

export function PurchaseOrders() {
  usePageTitle(t('procurement:po.title'))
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
      <PageHeader title={t('procurement:po.title')}>
        <SegmentedControl aria-label={t('procurement:po.status')} value={status} onChange={setStatus} options={filters()} />
        <span className="spacer" />
        <Button onClick={() => { setSupplier(''); setNewPo(true) }}><Plus />{t('procurement:po.newOrder')}</Button>
        <Button variant="primary" disabled={sugg.isPending} onClick={() => sugg.mutate()}><Wand2 />{sugg.isPending ? t('procurement:po.working') : t('procurement:po.suggest')}</Button>
      </PageHeader>
      <DataTable<PurchaseOrder> title={t('procurement:po.table')} rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={p => p.id} onRowClick={p => setOpenId(p.id)}
        empty={status ? t('procurement:po.emptyStatus') : t('procurement:po.empty')} search={p => `${p.supplier_name} ${p.id}`}
        columns={[
          { key: 'id', header: t('procurement:po.col.po'), sort: p => p.id, render: p => <b>#{p.id}</b> },
          { key: 's', header: t('procurement:po.col.supplier'), sort: p => p.supplier_name, render: p => p.supplier_name },
          { key: 'st', header: t('procurement:po.col.status'), sort: p => p.status, render: p => <Pill tone={PO_TONE[p.status]}>{poLabel(p.status)}</Pill> },
          { key: 'l', header: t('procurement:po.col.lines'), num: true, render: p => p.line_count },
          { key: 'c', header: t('procurement:po.col.created'), sort: p => p.created_at, render: p => dateTime(p.created_at) },
          { key: 'e', header: t('procurement:po.col.expected'), sort: p => p.expected_on ?? '', render: p => p.expected_on ? longDate(p.expected_on) : <span className="faint">-</span> },
          { key: 't', header: t('procurement:po.col.total'), num: true, sort: p => Number(p.total_cost), render: p => <b>{money(p.total_cost)}</b> },
        ]} />
      {openId !== null && <PoDrawer id={openId} onClose={() => setOpenId(null)} />}
      {newPo && (
        <Modal title={t('procurement:po.newTitle')} onClose={() => setNewPo(false)} footer={<><Button onClick={() => setNewPo(false)}>{t('common:actions.cancel')}</Button><Button variant="primary" disabled={!supplier || create.isPending} onClick={() => create.mutate()}>{t('procurement:po.createDraft')}</Button></>}>
          <Field label={t('procurement:po.supplier')}><Select searchable="auto" placeholder={t('procurement:po.chooseSupplier')} value={supplier} onChange={setSupplier} options={(sup.data ?? []).map(s => ({ value: String(s.id), label: s.name }))} /></Field>
        </Modal>
      )}
      {result && (
        <Modal title={t('procurement:po.sugTitle')} onClose={() => setResult(null)} footer={<Button variant="primary" onClick={() => setResult(null)}>{t('common:actions.done')}</Button>}>
          <div className="stack" style={{ gap: 10 }}>
            <p>{result.created ? t('procurement:po.sugCreated', { count: result.created }) : t('procurement:po.sugNone')}</p>
            {result.already.length > 0 && <p className="muted">{t('procurement:po.sugAlready', { names: result.already.join(', ') })}</p>}
            {result.noSupplier.length > 0 && <div className="note-warn">{t('procurement:po.sugNoSup', { names: result.noSupplier.join(', ') })}</div>}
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
    onSuccess: d => { qc.setQueryData(['count', id], d); setConfirm(false); toast(t('procurement:count.appliedToast')); void qc.invalidateQueries({ queryKey: ['counts'] }); void qc.invalidateQueries({ queryKey: ['admin-ings'] }); void qc.invalidateQueries({ queryKey: ['batches'] }); void qc.invalidateQueries({ queryKey: ['movements'] }) },
    onError: (e: Error) => { toast(e.message, 'error'); setConfirm(false) },
  })
  const open = c?.status === 'open'
  const localVar = (l: CountLine): number | null => open ? (vals[l.ingredient_id] === undefined || vals[l.ingredient_id] === '' ? null : Number(vals[l.ingredient_id]) - l.expected_qty) : l.variance
  const counted = c ? c.lines.filter(l => open ? vals[l.ingredient_id] !== undefined && vals[l.ingredient_id] !== '' : l.counted_qty != null).length : 0
  const changed = c ? c.lines.filter(l => (localVar(l) ?? 0) !== 0).length : 0
  return (
    <>
      <PageHeader title={c ? t('procurement:count.sheetTitle', { id: c.id }) : t('procurement:count.sheetLoading')}>
        <Button onClick={onBack}>{t('procurement:count.all')}</Button>
        <span className="spacer" />
        {open && <span className="muted">{saving === 'saving' ? t('procurement:count.saving') : saving === 'saved' ? t('procurement:count.saved') : t('procurement:count.progress', { counted, total: c?.lines.length ?? 0 })}</span>}
        {open && <Button variant="primary" disabled={counted === 0 || apply.isPending} onClick={() => setConfirm(true)}><ClipboardCheck />{t('procurement:count.apply')}</Button>}
        {c && !open && <Pill tone="green">{t('procurement:count.applied', { date: dateTime(c.applied_at) })}</Pill>}
      </PageHeader>
      {c && (
        <div className="count-sum">
          <div><span>{t('procurement:count.sCounted')}</span><b>{counted} / {c.lines.length}</b></div>
          <div><span>{t('procurement:count.sVar')}</span><b>{changed}</b></div>
          <div><span>{t('procurement:count.sShrink')}</span><b className={c.shrink_value < 0 ? 'var-neg' : ''}>{money(c.shrink_value)}</b></div>
          <div><span>{t('procurement:count.sSurplus')}</span><b className={c.surplus_value > 0 ? 'var-pos' : ''}>{money(c.surplus_value)}</b></div>
          <div><span>{t('procurement:count.sNet')}</span><b className={varCls(c.total_variance_value)}>{money(c.total_variance_value)}</b></div>
        </div>
      )}
      <DataTable<CountLine> title={t('procurement:count.sheet')} rows={c?.lines} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={l => l.ingredient_id} search={l => l.ingredient_name} empty={t('procurement:count.noIng')} compact
        filters={[{ label: t('procurement:count.fNot'), test: l => (open ? vals[l.ingredient_id] === undefined || vals[l.ingredient_id] === '' : l.counted_qty == null) }, { label: t('procurement:count.fVar'), test: l => (localVar(l) ?? 0) !== 0 }]}
        columns={[
          { key: 'n', header: t('procurement:count.col.ing'), sort: l => l.ingredient_name, render: l => <b>{l.ingredient_name}</b> },
          { key: 'e', header: t('procurement:count.col.expected'), num: true, sort: l => Number(l.expected_qty), render: l => `${qty(l.expected_qty)} ${unitName(l.unit)}` },
          { key: 'c', header: t('procurement:count.col.counted'), num: true, render: l => open
            ? <div style={{ display: 'flex', justifyContent: 'flex-end' }}><NumberInput className="count-in" min={0} step={1} value={vals[l.ingredient_id] ?? ''} placeholder={unitName(l.unit)} onChange={v => change(l.ingredient_id, v)} aria-label={t('procurement:count.aCounted', { name: l.ingredient_name })} /></div>
            : l.counted_qty != null ? `${qty(l.counted_qty)} ${unitName(l.unit)}` : <span className="faint">-</span> },
          { key: 'v', header: t('procurement:count.col.variance'), num: true, sort: l => localVar(l) ?? 0, render: l => { const v = localVar(l); return <span className={varCls(v)}>{v == null ? '-' : v === 0 ? '0' : `${signed(v)} ${unitName(l.unit)}`}</span> } },
          { key: 'val', header: t('procurement:count.col.value'), num: true, sort: l => Number(l.value ?? 0), render: l => { const v = open ? (l.counted_qty != null && Number(l.counted_qty) === Number(vals[l.ingredient_id]) ? l.value : null) : l.value; return <span className={varCls(v)}>{v == null ? '-' : v === 0 ? '0' : `${v > 0 ? '+' : ''}${money(v)}`}</span> } },
        ]} />
      {confirm && c && (
        <Modal title={t('procurement:count.confirmTitle')} onClose={() => setConfirm(false)} footer={<><Button onClick={() => setConfirm(false)}>{t('procurement:count.keepCounting')}</Button><Button variant="primary" disabled={apply.isPending} onClick={() => apply.mutate()}>{apply.isPending ? t('procurement:count.applying') : t('procurement:count.applyStock')}</Button></>}>
          <div className="stack" style={{ gap: 10 }}>
            <p>{t('procurement:count.confirmBody', { count: counted, counted, changed })}</p>
            <div className="receipt"><div><span>{t('procurement:count.sShrink')}</span><span className="var-neg">{money(c.shrink_value)}</span></div><div><span>{t('procurement:count.sSurplus')}</span><span className="var-pos">{money(c.surplus_value)}</span></div><div className="tot"><span>{t('procurement:count.net')}</span><span>{money(c.total_variance_value)}</span></div></div>
          </div>
        </Modal>
      )}
    </>
  )
}

export function StockCounts() {
  usePageTitle(t('procurement:count.title'))
  const [openId, setOpenId] = useState<number | null>(null)
  const q = useQuery({ queryKey: ['counts'], queryFn: Admin.counts })
  const qc = useQueryClient(); const toast = useToast()
  const start = useMutation({ mutationFn: Admin.startCount, onSuccess: (d: StockCount) => { void qc.invalidateQueries({ queryKey: ['counts'] }); setOpenId(d.id) }, onError: (e: Error) => toast(e.message, 'error') })
  if (openId !== null) return <CountSheet id={openId} onBack={() => setOpenId(null)} />
  const openOne = q.data?.find(c => c.status === 'open')
  return (
    <>
      <PageHeader title={t('procurement:count.title')}>
        {openOne ? <Button variant="primary" onClick={() => setOpenId(openOne.id)}><ClipboardCheck />{t('procurement:count.continue', { id: openOne.id })}</Button> : <Button variant="primary" disabled={start.isPending} onClick={() => start.mutate()}><ClipboardCheck />{start.isPending ? t('procurement:count.starting') : t('procurement:count.start')}</Button>}
      </PageHeader>
      <DataTable title={t('procurement:count.table')} rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={c => c.id} onRowClick={c => setOpenId(c.id)} empty={t('procurement:count.empty')}
        columns={[
          { key: 'id', header: t('procurement:count.cCount'), sort: c => c.id, render: c => <b>#{c.id}</b> },
          { key: 's', header: t('procurement:count.cStatus'), render: c => c.status === 'open' ? <Pill tone="amber">{t('procurement:count.inProgress')}</Pill> : <Pill tone="green">{t('procurement:count.statusApplied')}</Pill> },
          { key: 'p', header: t('procurement:count.cCounted'), num: true, render: c => `${c.counted_count} / ${c.line_count}` },
          { key: 'c', header: t('procurement:count.cStarted'), sort: c => c.created_at, render: c => dateTime(c.created_at) },
          { key: 'a', header: t('procurement:count.cApplied'), render: c => c.applied_at ? dateTime(c.applied_at) : <span className="faint">-</span> },
          { key: 'b', header: t('procurement:count.cBy'), render: c => c.created_by_name ?? '' },
        ]} />
    </>
  )
}
