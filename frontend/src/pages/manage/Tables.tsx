import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Printer } from 'lucide-react'
import qrcode from 'qrcode-generator'
import { Admin } from '../../api'
import type { DiningTable } from '../../api'
import { Button, DataTable, Drawer, Field, Input, Modal, NumberInput, useToast } from '../../components/ui'
import { t, usePageTitle } from '../../i18n'
import { tableName } from '../../lib/format'

const urlFor = (t: DiningTable) => `${window.location.origin}/order/?t=${encodeURIComponent(t.qr_token)}`

function Qr({ text, size = 4 }: { text: string; size?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const q = qrcode(0, 'M'); q.addData(text); q.make()
    if (ref.current) ref.current.innerHTML = q.createSvgTag({ cellSize: size, margin: 2, scalable: true })
  }, [text, size])
  return <div ref={ref} style={{ width: size * 40, maxWidth: '100%', background: '#fff', lineHeight: 0 }} />
}

export default function TablesPage() {
  usePageTitle(t('ops:tables.title'))
  const q = useQuery({ queryKey: ['admin-tables'], queryFn: Admin.tables })
  const [add, setAdd] = useState(false)
  const [show, setShow] = useState<DiningTable | null>(null)
  const [f, setF] = useState({ table_no: '', label: '' })
  const [edit, setEdit] = useState<DiningTable | null>(null)
  const [del, setDel] = useState<DiningTable | null>(null)
  const [rotate, setRotate] = useState<DiningTable | null>(null)
  const qc = useQueryClient(); const toast = useToast()
  // a new QR code stops the old one working (e.g. one a past guest photographed); the new one has to be printed
  const rotateQr = useMutation({
    mutationFn: (no: number) => Admin.rotateTableQr(no),
    onSuccess: tb => { toast(t('ops:tables.qrRotated')); setRotate(null); setShow(tb); void qc.invalidateQueries({ queryKey: ['admin-tables'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const create = useMutation({
    mutationFn: () => Admin.createTable({ table_no: Number(f.table_no), label: f.label.trim() || `Table ${f.table_no}` }),
    onSuccess: () => { toast(t('ops:tables.created')); setAdd(false); setF({ table_no: '', label: '' }); void qc.invalidateQueries({ queryKey: ['admin-tables'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const rename = useMutation({
    mutationFn: () => Admin.updateTable(edit!.table_no, { label: f.label.trim() }),
    onSuccess: () => { toast(t('ops:tables.saved')); setEdit(null); void qc.invalidateQueries({ queryKey: ['admin-tables'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const remove = useMutation({
    mutationFn: (no: number) => Admin.deleteTable(no),
    onSuccess: () => { toast(t('ops:tables.deleted')); setDel(null); void qc.invalidateQueries({ queryKey: ['admin-tables'] }) },
    onError: (e: Error) => { toast(e.message, 'error'); setDel(null) },
  })
  const next = (q.data?.reduce((m, t) => Math.max(m, t.table_no), 0) ?? 0) + 1
  const print = () => {
    const w = window.open('', '_blank'); if (!w || !q.data) return
    const t_ = t
    const cards = q.data.map(tb => { const c = qrcode(0, 'M'); c.addData(urlFor(tb)); c.make(); return `<div class="c">${c.createSvgTag({ cellSize: 6, margin: 2, scalable: true })}<h2>${tableName(tb.table_no, tb.label).replace(/</g, '&lt;')}</h2><p>${t_('ops:tables.scan')}</p></div>` }).join('')
    w.document.write(`<title>${t_('ops:tables.printTitle')}</title><style>body{font-family:Georgia,serif;margin:16px}.g{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.c{border:1px solid #000;padding:16px;text-align:center;break-inside:avoid}.c svg{width:100%;height:auto}h2{margin:8px 0 0}p{margin:2px 0 0;font:12px sans-serif}</style><div class="g">${cards}</div><script>onload=()=>print()</script>`)
    w.document.close()
  }
  return (
    <>
      <DataTable<DiningTable> primary={<><Button onClick={print} disabled={!q.data?.length}><Printer />{t('ops:tables.printAll')}</Button>
        <Button variant="primary" onClick={() => { setF({ table_no: String(next), label: '' }); setAdd(true) }}><Plus />{t('ops:tables.new')}</Button></>} search={tb => `${tb.table_no} ${tb.label}`} kebab={tb => [{ label: t('ops:tables.showQr'), onClick: () => setShow(tb) }, { label: t('ops:tables.rename'), onClick: () => { setF({ table_no: String(tb.table_no), label: tb.label }); setEdit(tb) } }, { label: t('ops:tables.newQr'), onClick: () => setRotate(tb) }, { label: t('common:actions.delete'), danger: true, onClick: () => setDel(tb) }]} rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={t => t.table_no} onRowClick={setShow} empty={t('ops:tables.empty')}
        columns={[
          { key: 'n', header: t('ops:tables.no'), render: t => <b>{t.table_no}</b> },
          { key: 'l', header: t('ops:tables.label'), render: t => tableName(t.table_no, t.label) },
          { key: 'u', header: t('ops:tables.link'), render: t => <span className="muted">{urlFor(t)}</span> },
        ]} />
      {add && (
        <Drawer title={t('ops:tables.new')} onClose={() => setAdd(false)} footer={<><Button onClick={() => setAdd(false)}>{t('common:actions.cancel')}</Button><Button variant="primary" disabled={!(Number(f.table_no) > 0) || create.isPending} onClick={() => create.mutate()}>{t('common:actions.create')}</Button></>}>
          <Field label={t('ops:tables.number')}><NumberInput min={1} value={f.table_no} onChange={v => setF({ ...f, table_no: v })} /></Field>
          <Field label={t('ops:tables.label')} hint={t('ops:tables.labelHint')}><Input value={f.label} onChange={e => setF({ ...f, label: e.target.value })} /></Field>
        </Drawer>
      )}
      {edit && (
        <Drawer title={t('ops:tables.renameTitle', { name: tableName(edit.table_no, edit.label) })} onClose={() => setEdit(null)} footer={<><Button onClick={() => setEdit(null)}>{t('common:actions.cancel')}</Button><Button variant="primary" disabled={rename.isPending} onClick={() => rename.mutate()}>{t('common:actions.save')}</Button></>}>
          <Field label={t('ops:tables.label')} hint={t('ops:tables.renameHint')}><Input value={f.label} onChange={e => setF({ ...f, label: e.target.value })} /></Field>
        </Drawer>
      )}
      {del && (
        <Modal title={t('ops:tables.delTitle', { name: tableName(del.table_no, del.label) })} onClose={() => setDel(null)} footer={<><Button onClick={() => setDel(null)}>{t('common:actions.keep')}</Button><Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate(del.table_no)}>{t('common:actions.delete')}</Button></>}>
          <p>{t('ops:tables.delBody')}</p>
        </Modal>
      )}
      {rotate && (
        <Modal title={t('ops:tables.newQrTitle', { name: tableName(rotate.table_no, rotate.label) })} onClose={() => setRotate(null)} footer={<><Button onClick={() => setRotate(null)}>{t('common:actions.cancel')}</Button><Button variant="danger" disabled={rotateQr.isPending} onClick={() => rotateQr.mutate(rotate.table_no)}>{t('ops:tables.newQr')}</Button></>}>
          <p>{t('ops:tables.newQrBody')}</p>
        </Modal>
      )}
      {show && (
        <Drawer title={tableName(show.table_no, show.label)} onClose={() => setShow(null)} footer={<Button onClick={() => window.print()}><Printer />{t('common:actions.print')}</Button>}>
          <Qr text={urlFor(show)} size={7} />
          <p className="muted" style={{ wordBreak: 'break-all' }}>{urlFor(show)}</p>
        </Drawer>
      )}
    </>
  )
}
