import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Admin, Ai, Public } from '../../api'
import type { CafeSettings } from '../../api'
import ConnectAiModal from '../../components/ConnectAiModal'
import { LocateFixed } from 'lucide-react'
import { locate } from '../../shop/AddressField'
import { Button, Card, Checkbox, Field, Input, NumberInput, QueryState, Switch, TimeSlotPicker, useToast } from '../../components/ui'
import { DAY_KEYS, dayName } from '../../lib/hours'
import { t, usePageTitle } from '../../i18n'

function AiCard() {
  const qc = useQueryClient(); const toast = useToast()
  const st = useQuery({ queryKey: ['ai-status'], queryFn: Ai.status, retry: false })
  const [dlg, setDlg] = useState(false)
  const off = useMutation({
    mutationFn: () => Ai.removeKey(),
    onSuccess: () => { toast(t('settings:ai.disconnected')); void qc.invalidateQueries({ queryKey: ['ai-status'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const d = st.data
  const label = !d?.enabled ? t('settings:ai.off') : d.source === 'env' ? t('settings:ai.env') : t('settings:ai.app')
  return (
    <Card title={t('settings:ai.title')} className="span2"><div className="card-b stack">
      <div className="ai-status"><span className={`dot${d?.enabled ? ' on' : ''}`} /><b>{st.isLoading ? t('settings:ai.checking') : label}</b>
        {d?.key_hint && <code className="muted">{d.key_hint}</code>}</div>
      <p className="muted" style={{ margin: 0 }}>
        {d?.source === 'env' ? t('settings:ai.envNote') : t('settings:ai.note')}
      </p>
      <div className="row">
        <Button variant="primary" disabled={st.isLoading || d?.source === 'env'} onClick={() => setDlg(true)}>{d?.source === 'app' ? t('settings:ai.replace') : t('settings:ai.connect')}</Button>
        <Button disabled={d?.source !== 'app' || off.isPending} title={d?.source === 'env' ? t('settings:ai.disconnectTip') : undefined} onClick={() => off.mutate()}>{t('settings:ai.disconnect')}</Button>
      </div>
      {dlg && <ConnectAiModal replace={d?.source === 'app'} onClose={() => setDlg(false)} />}
    </div></Card>
  )
}

/** QR table orders: pay when ordering, and only from inside the restaurant (location + radius). */
function TablesCard({ s, setS }: { s: CafeSettings; setS: (v: CafeSettings) => void }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const num = (v: string) => { const n = Number(v.replace(',', '.')); return v.trim() === '' || Number.isNaN(n) ? null : n }
  const here = async () => {
    setBusy(true)
    try {
      const c = await locate()
      setS({ ...s, latitude: Number(c.lat.toFixed(6)), longitude: Number(c.lon.toFixed(6)) })
      toast(t('settings:tables.located', { acc: Math.round(c.accuracy ?? 0) }))
    } catch { toast(t('settings:tables.locateFailed'), 'error') } finally { setBusy(false) }
  }
  const on = s.latitude != null && s.longitude != null
  return (
    <Card title={t('settings:tables.title')}><div className="card-b stack">
      <Switch checked={s.dine_in_prepay !== false} onChange={v => setS({ ...s, dine_in_prepay: v })}>{t('settings:tables.prepay')}</Switch>
      <p className="muted" style={{ fontSize: 13 }}>{on ? t('settings:tables.onHint', { r: s.dine_in_radius_m ?? 150 }) : t('settings:tables.offHint')}</p>
      <div className="form-grid">
        <Field label={t('settings:tables.lat')}><Input inputMode="decimal" value={s.latitude ?? ''} onChange={e => setS({ ...s, latitude: num(e.target.value) })} placeholder="41.311100" /></Field>
        <Field label={t('settings:tables.lon')}><Input inputMode="decimal" value={s.longitude ?? ''} onChange={e => setS({ ...s, longitude: num(e.target.value) })} placeholder="69.279700" /></Field>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Button disabled={busy} onClick={() => void here()}><LocateFixed />{busy ? t('settings:tables.locating') : t('settings:tables.here')}</Button>
        {on && <Button onClick={() => setS({ ...s, latitude: null, longitude: null })}>{t('settings:tables.clear')}</Button>}
      </div>
      <Field label={t('settings:tables.radius')}><NumberInput min={30} max={2000} step={10} value={s.dine_in_radius_m ?? 150} onChange={v => setS({ ...s, dine_in_radius_m: Number(v) })} /></Field>
    </div></Card>
  )
}

export default function SettingsPage() {
  usePageTitle(t('settings:title'))
  const q = useQuery({ queryKey: ['settings'], queryFn: Public.settings })
  const [s, setS] = useState<CafeSettings | null>(null)
  const qc = useQueryClient(); const toast = useToast()
  useEffect(() => { if (q.data) setS({ ...q.data, opening_hours: q.data.opening_hours ?? {} }) }, [q.data])
  const save = useMutation({
    mutationFn: () => Admin.saveSettings(s!),
    onSuccess: () => { toast(t('settings:saved')); void qc.invalidateQueries({ queryKey: ['settings'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const hour = (d: string, p: Partial<{ open: string; close: string; closed: boolean }>) =>
    setS(x => x && ({ ...x, opening_hours: { ...x.opening_hours, [d]: { ...{ open: '09:00', close: '22:00' }, ...x.opening_hours[d], ...p } } }))
  return (
    <>
      <QueryState loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        {s && (
          <div className="grid2" style={{ alignItems: 'start' }}>
            <Card title={t('settings:cafe')}><div className="card-b stack">
              <Field label={t('settings:name')}><Input value={s.name} onChange={e => setS({ ...s, name: e.target.value })} /></Field>
              <Field label={t('settings:address')}><Input value={s.address} onChange={e => setS({ ...s, address: e.target.value })} /></Field>
              <Field label={t('settings:phone')}><Input value={s.phone} onChange={e => setS({ ...s, phone: e.target.value })} /></Field>
            </div></Card>
            <Card title={t('settings:online')}><div className="card-b stack">
              <Switch checked={s.online_ordering_enabled} onChange={v => setS({ ...s, online_ordering_enabled: v })}>{t('settings:accept')}</Switch>
              <div className="form-grid">
                <Field label={t('settings:fee', { cur: t('common:currency') })}><NumberInput min={0} step={1000} value={s.delivery_fee} onChange={v => setS({ ...s, delivery_fee: Number(v) })} /></Field>
                <Field label={t('settings:min', { cur: t('common:currency') })}><NumberInput min={0} step={1000} value={s.min_delivery_order} onChange={v => setS({ ...s, min_delivery_order: Number(v) })} /></Field>
              </div>
            </div></Card>
            <TablesCard s={s} setS={setS} />
            <AiCard />
            <Card title={t('settings:hours')} className="span2"><div className="card-b stack" style={{ gap: 10 }}>
              {DAY_KEYS.map(d => {
                const h = s.opening_hours[d] ?? { open: '09:00', close: '22:00' }
                return (
                  <div key={d} className="row">
                    <span style={{ width: 130, fontWeight: 600 }}>{dayName(d)}</span>
                    <TimeSlotPicker style={{ width: 130 }} value={h.open} disabled={h.closed} onChange={v => hour(d, { open: v })} aria-label={t('settings:opens', { day: dayName(d) })} />
                    <span className="muted">{t('settings:to')}</span>
                    <TimeSlotPicker style={{ width: 130 }} value={h.close} disabled={h.closed} onChange={v => hour(d, { close: v })} aria-label={t('settings:closes', { day: dayName(d) })} />
                    <Checkbox checked={!!h.closed} onChange={v => hour(d, { closed: v })}>{t('settings:closed')}</Checkbox>
                  </div>
                )
              })}
            </div></Card>
          </div>
        )}
      </QueryState>
      {s && <div className="save-bar"><Button variant="primary" disabled={!s || save.isPending} onClick={() => save.mutate()}>{save.isPending ? t('common:actions.saving') : t('settings:save')}</Button></div>}
    </>
  )
}
