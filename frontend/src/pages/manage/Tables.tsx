import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Printer } from 'lucide-react'
import qrcode from 'qrcode-generator'
import { Admin } from '../../api'
import type { DiningTable } from '../../api'
import { Button, DataTable, Drawer, Field, Input, PageHeader, useToast } from '../../components/ui'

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
  const q = useQuery({ queryKey: ['admin-tables'], queryFn: Admin.tables })
  const [add, setAdd] = useState(false)
  const [show, setShow] = useState<DiningTable | null>(null)
  const [f, setF] = useState({ table_no: '', label: '' })
  const qc = useQueryClient(); const toast = useToast()
  const create = useMutation({
    mutationFn: () => Admin.createTable({ table_no: Number(f.table_no), label: f.label.trim() || `Table ${f.table_no}` }),
    onSuccess: () => { toast('Table created'); setAdd(false); setF({ table_no: '', label: '' }); void qc.invalidateQueries({ queryKey: ['admin-tables'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const next = (q.data?.reduce((m, t) => Math.max(m, t.table_no), 0) ?? 0) + 1
  const print = () => {
    const w = window.open('', '_blank'); if (!w || !q.data) return
    const cards = q.data.map(t => { const c = qrcode(0, 'M'); c.addData(urlFor(t)); c.make(); return `<div class="c">${c.createSvgTag({ cellSize: 6, margin: 2, scalable: true })}<h2>${t.label.replace(/</g, '&lt;')}</h2><p>Scan to order</p></div>` }).join('')
    w.document.write(`<title>Table QR codes</title><style>body{font-family:Georgia,serif;margin:16px}.g{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.c{border:1px solid #000;padding:16px;text-align:center;break-inside:avoid}.c svg{width:100%;height:auto}h2{margin:8px 0 0}p{margin:2px 0 0;font:12px sans-serif}</style><div class="g">${cards}</div><script>onload=()=>print()</script>`)
    w.document.close()
  }
  return (
    <>
      <PageHeader title="Tables">
        <Button onClick={print} disabled={!q.data?.length}><Printer />Print all QR codes</Button>
        <Button variant="primary" onClick={() => { setF({ table_no: String(next), label: '' }); setAdd(true) }}><Plus />New table</Button>
      </PageHeader>
      <DataTable<DiningTable> title="Dining tables" search={t => `${t.table_no} ${t.label}`} kebab={t => [{ label: 'Show QR code', onClick: () => setShow(t) }]} rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={t => t.table_no} onRowClick={setShow} empty="No tables yet"
        columns={[
          { key: 'n', header: 'No.', render: t => <b>{t.table_no}</b> },
          { key: 'l', header: 'Label', render: t => t.label },
          { key: 'u', header: 'Ordering link', render: t => <span className="muted">{urlFor(t)}</span> },
        ]} />
      {add && (
        <Drawer title="New table" onClose={() => setAdd(false)} footer={<><Button onClick={() => setAdd(false)}>Cancel</Button><Button variant="primary" disabled={!(Number(f.table_no) > 0) || create.isPending} onClick={() => create.mutate()}>Create</Button></>}>
          <Field label="Table number"><Input type="number" min={1} value={f.table_no} onChange={e => setF({ ...f, table_no: e.target.value })} /></Field>
          <Field label="Label" hint="Optional. Defaults to Table N"><Input value={f.label} onChange={e => setF({ ...f, label: e.target.value })} /></Field>
        </Drawer>
      )}
      {show && (
        <Drawer title={show.label} onClose={() => setShow(null)} footer={<Button onClick={() => window.print()}><Printer />Print</Button>}>
          <Qr text={urlFor(show)} size={7} />
          <p className="muted" style={{ wordBreak: 'break-all' }}>{urlFor(show)}</p>
        </Drawer>
      )}
    </>
  )
}
