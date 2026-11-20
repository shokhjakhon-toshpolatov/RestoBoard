import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Admin, Ai, Public } from '../../api'
import type { CafeSettings } from '../../api'
import ConnectAiModal from '../../components/ConnectAiModal'
import { Button, Card, Checkbox, Field, Input, NumberInput, PageHeader, QueryState, Switch, TimeSlotPicker, useToast } from '../../components/ui'
import { DAY_KEYS, DAY_NAMES } from '../../lib/hours'

function AiCard() {
  const qc = useQueryClient(); const toast = useToast()
  const st = useQuery({ queryKey: ['ai-status'], queryFn: Ai.status, retry: false })
  const [dlg, setDlg] = useState(false)
  const off = useMutation({
    mutationFn: () => Ai.removeKey(),
    onSuccess: () => { toast('Assistant disconnected'); void qc.invalidateQueries({ queryKey: ['ai-status'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const d = st.data
  const label = !d?.enabled ? 'Not connected' : d.source === 'env' ? 'Connected via server environment' : 'Connected via app'
  return (
    <Card title="AI assistant" className="span2"><div className="card-b stack">
      <div className="ai-status"><span className={`dot${d?.enabled ? ' on' : ''}`} /><b>{st.isLoading ? 'Checking…' : label}</b>
        {d?.key_hint && <code className="muted">{d.key_hint}</code>}</div>
      <p className="muted" style={{ margin: 0 }}>
        {d?.source === 'env' ? 'The key comes from the ANTHROPIC_API_KEY environment variable on the server, so it can only be changed there.'
          : 'Cafe Assistant answers questions about sales and stock using your Anthropic API key. It is stored on the server and never shown in full.'}
      </p>
      <div className="row">
        <Button variant="primary" disabled={st.isLoading || d?.source === 'env'} onClick={() => setDlg(true)}>{d?.source === 'app' ? 'Replace key' : 'Connect Claude'}</Button>
        <Button disabled={d?.source !== 'app' || off.isPending} title={d?.source === 'env' ? 'Set by the server environment; remove it there' : undefined} onClick={() => off.mutate()}>Disconnect</Button>
      </div>
      {dlg && <ConnectAiModal replace={d?.source === 'app'} onClose={() => setDlg(false)} />}
    </div></Card>
  )
}

export default function SettingsPage() {
  const q = useQuery({ queryKey: ['settings'], queryFn: Public.settings })
  const [s, setS] = useState<CafeSettings | null>(null)
  const qc = useQueryClient(); const toast = useToast()
  useEffect(() => { if (q.data) setS({ ...q.data, opening_hours: q.data.opening_hours ?? {} }) }, [q.data])
  const save = useMutation({
    mutationFn: () => Admin.saveSettings(s!),
    onSuccess: () => { toast('Settings saved'); void qc.invalidateQueries({ queryKey: ['settings'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const hour = (d: string, p: Partial<{ open: string; close: string; closed: boolean }>) =>
    setS(x => x && ({ ...x, opening_hours: { ...x.opening_hours, [d]: { ...{ open: '09:00', close: '22:00' }, ...x.opening_hours[d], ...p } } }))
  return (
    <>
      <PageHeader title="Settings"><Button variant="primary" disabled={!s || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving' : 'Save changes'}</Button></PageHeader>
      <QueryState loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        {s && (
          <div className="grid2" style={{ alignItems: 'start' }}>
            <Card title="Cafe"><div className="card-b stack">
              <Field label="Name"><Input value={s.name} onChange={e => setS({ ...s, name: e.target.value })} /></Field>
              <Field label="Address"><Input value={s.address} onChange={e => setS({ ...s, address: e.target.value })} /></Field>
              <Field label="Phone"><Input value={s.phone} onChange={e => setS({ ...s, phone: e.target.value })} /></Field>
            </div></Card>
            <Card title="Online ordering"><div className="card-b stack">
              <Switch checked={s.online_ordering_enabled} onChange={v => setS({ ...s, online_ordering_enabled: v })}>Accept pickup and delivery orders</Switch>
              <div className="form-grid">
                <Field label="Delivery fee (so'm)"><NumberInput min={0} step={1000} value={s.delivery_fee} onChange={v => setS({ ...s, delivery_fee: Number(v) })} /></Field>
                <Field label="Minimum delivery order (so'm)"><NumberInput min={0} step={1000} value={s.min_delivery_order} onChange={v => setS({ ...s, min_delivery_order: Number(v) })} /></Field>
              </div>
            </div></Card>
            <AiCard />
            <Card title="Opening hours" className="span2"><div className="card-b stack" style={{ gap: 10 }}>
              {DAY_KEYS.map(d => {
                const h = s.opening_hours[d] ?? { open: '09:00', close: '22:00' }
                return (
                  <div key={d} className="row">
                    <span style={{ width: 110, fontWeight: 600 }}>{DAY_NAMES[d]}</span>
                    <TimeSlotPicker style={{ width: 130 }} value={h.open} disabled={h.closed} onChange={v => hour(d, { open: v })} aria-label={`${DAY_NAMES[d]} opens`} />
                    <span className="muted">to</span>
                    <TimeSlotPicker style={{ width: 130 }} value={h.close} disabled={h.closed} onChange={v => hour(d, { close: v })} aria-label={`${DAY_NAMES[d]} closes`} />
                    <Checkbox checked={!!h.closed} onChange={v => hour(d, { closed: v })}>Closed</Checkbox>
                  </div>
                )
              })}
            </div></Card>
          </div>
        )}
      </QueryState>
    </>
  )
}
