import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Shuffle } from 'lucide-react'
import { Admin } from '../../api'
import type { Channel, PromoCode, PromoInput } from '../../api'
import { Button, Checkbox, DataTable, DatePicker, Drawer, Field, Input, Modal, NumberInput, Pill, SegmentedControl, Switch, useToast } from '../../components/ui'
import type { Tone } from '../../components/ui'
import { channelLabel, isoDay, money, shortDate } from '../../lib/format'
import { t, usePageTitle } from '../../i18n'

const CHANNELS: Channel[] = ['dine_in', 'pickup', 'delivery']
const EMPTY: PromoInput = { code: '', kind: 'percent', value: 10, min_order: 0, max_uses: null, starts_on: null, ends_on: null, channels: [...CHANNELS], active: true, once_per_customer: true }

function status(p: PromoCode): { key: string; tone: Tone } {
  const today = isoDay(new Date())
  if (!p.active) return { key: 'off', tone: 'grey' }
  if (p.ends_on && p.ends_on < today) return { key: 'expired', tone: 'red' }
  if (p.starts_on && p.starts_on > today) return { key: 'scheduled', tone: 'blue' }
  if (p.max_uses != null && p.uses >= p.max_uses) return { key: 'usedUp', tone: 'amber' }
  return { key: 'active', tone: 'green' }
}
const valueLabel = (p: Pick<PromoCode, 'kind' | 'value'>) => p.kind === 'percent' ? `${Number(p.value)}%` : money(p.value)
const randomCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('')

export default function PromosPage() {
  usePageTitle(t('promos:title'))
  const q = useQuery({ queryKey: ['admin-promos'], queryFn: Admin.promos, staleTime: 0, refetchOnMount: 'always' })
  const qc = useQueryClient(); const toast = useToast()
  const [form, setForm] = useState<{ id: number | null; v: PromoInput } | null>(null)
  const [del, setDel] = useState<PromoCode | null>(null)
  const refresh = () => void qc.invalidateQueries({ queryKey: ['admin-promos'] })

  const save = useMutation({
    mutationFn: (f: { id: number | null; v: PromoInput }) => Admin.savePromo(f.id, f.v),
    onSuccess: (_, f) => { toast(f.id ? t('promos:saved') : t('promos:created')); setForm(null); refresh() },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const toggle = useMutation({
    mutationFn: (p: PromoCode) => Admin.savePromo(p.id, { code: p.code, kind: p.kind, value: p.value, min_order: p.min_order, max_uses: p.max_uses, starts_on: p.starts_on, ends_on: p.ends_on, channels: p.channels, active: !p.active, once_per_customer: p.once_per_customer }),
    onSuccess: p => { toast(p.active ? t('promos:turnedOn', { code: p.code }) : t('promos:turnedOff', { code: p.code })); refresh() },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const remove = useMutation({
    mutationFn: (id: number) => Admin.deletePromo(id),
    onSuccess: () => { toast(t('promos:deleted')); setDel(null); refresh() },
    onError: (e: Error) => { toast(e.message, 'error'); setDel(null) },
  })

  const f = form?.v
  const set = (p: Partial<PromoInput>) => setForm(x => x && ({ ...x, v: { ...x.v, ...p } }))
  const invalid = !f || !/^[A-Z0-9_-]{3,30}$/.test(f.code) || !(Number(f.value) > 0) || (f.kind === 'percent' && Number(f.value) > 100)
    || !f.channels.length || (!!f.starts_on && !!f.ends_on && f.starts_on > f.ends_on)

  return (
    <>
      <DataTable<PromoCode> primary={<Button variant="primary" onClick={() => setForm({ id: null, v: { ...EMPTY, code: randomCode() } })}><Plus />{t('promos:new')}</Button>} rows={q.data} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={p => p.id}
        empty={t('promos:empty')} search={p => p.code}
        onRowClick={p => setForm({ id: p.id, v: { code: p.code, kind: p.kind, value: Number(p.value), min_order: Number(p.min_order), max_uses: p.max_uses, starts_on: p.starts_on, ends_on: p.ends_on, channels: p.channels, active: p.active, once_per_customer: p.once_per_customer } })}
        filters={[{ label: t('promos:status.active'), test: p => status(p).key === 'active' }, { label: t('promos:status.off'), test: p => !p.active }]}
        kebab={p => [
          { label: t('common:actions.edit'), onClick: () => setForm({ id: p.id, v: { code: p.code, kind: p.kind, value: Number(p.value), min_order: Number(p.min_order), max_uses: p.max_uses, starts_on: p.starts_on, ends_on: p.ends_on, channels: p.channels, active: p.active, once_per_customer: p.once_per_customer } }) },
          { label: p.active ? t('promos:turnOff') : t('promos:turnOn'), onClick: () => toggle.mutate(p) },
          { label: t('common:actions.delete'), danger: true, onClick: () => setDel(p) },
        ]}
        columns={[
          { key: 'code', header: t('promos:code'), render: p => <b style={{ fontFamily: 'ui-monospace, monospace', letterSpacing: '.04em' }}>{p.code}</b>, sort: p => p.code },
          { key: 'value', header: t('promos:discount'), render: p => valueLabel(p) },
          { key: 'min', header: t('promos:minOrder'), num: true, render: p => Number(p.min_order) ? money(p.min_order) : <span className="muted">{t('promos:none')}</span> },
          { key: 'uses', header: t('promos:uses'), num: true, render: p => p.max_uses != null ? `${p.uses} / ${p.max_uses}` : String(p.uses), sort: p => p.uses },
          { key: 'given', header: t('promos:given'), num: true, render: p => money(p.discount_given), sort: p => Number(p.discount_given) },
          { key: 'dates', header: t('promos:valid'), render: p => p.starts_on || p.ends_on
              ? `${p.starts_on ? shortDate(p.starts_on) : '…'} – ${p.ends_on ? shortDate(p.ends_on) : '…'}` : <span className="muted">{t('promos:always')}</span> },
          { key: 'ch', header: t('promos:channels'), render: p => p.channels.length === 3 ? <span className="muted">{t('promos:allChannels')}</span> : p.channels.map(channelLabel).join(', ') },
          { key: 'st', header: t('promos:statusLabel'), render: p => { const s = status(p); return <Pill tone={s.tone}>{t(`promos:status.${s.key}`)}</Pill> } },
        ]} />

      {form && f && (
        <Drawer title={form.id ? t('promos:editTitle', { code: f.code }) : t('promos:new')} onClose={() => setForm(null)}
          footer={<><Button onClick={() => setForm(null)}>{t('common:actions.cancel')}</Button><Button variant="primary" disabled={invalid || save.isPending} onClick={() => save.mutate(form)}>{form.id ? t('common:actions.save') : t('common:actions.create')}</Button></>}>
          <Field label={t('promos:code')} hint={t('promos:codeHint')}>
            <div className="row" style={{ gap: 8 }}>
              <Input value={f.code} onChange={e => set({ code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 30) })} style={{ flex: 1, fontFamily: 'ui-monospace, monospace', letterSpacing: '.04em' }} />
              <Button onClick={() => set({ code: randomCode() })} title={t('promos:generate')} aria-label={t('promos:generate')}><Shuffle /></Button>
            </div>
          </Field>
          <Field label={t('promos:type')}>
            <SegmentedControl block value={f.kind} onChange={k => set({ kind: k, value: k === 'percent' ? Math.min(Number(f.value) || 10, 100) : Number(f.value) > 100 ? Number(f.value) : 10000 })}
              options={[{ value: 'percent', label: t('promos:percent') }, { value: 'amount', label: t('promos:amount', { cur: t('common:currency') }) }]} aria-label={t('promos:type')} />
          </Field>
          <div className="form-grid">
            <Field label={f.kind === 'percent' ? t('promos:percentValue') : t('promos:amountValue', { cur: t('common:currency') })}>
              <NumberInput min={1} max={f.kind === 'percent' ? 100 : undefined} step={f.kind === 'percent' ? 5 : 1000} value={f.value} onChange={v => set({ value: Number(v) })} />
            </Field>
            <Field label={t('promos:minOrderField', { cur: t('common:currency') })} hint={t('promos:minHint')}>
              <NumberInput min={0} step={10000} value={f.min_order} onChange={v => set({ min_order: Number(v) || 0 })} />
            </Field>
          </div>
          <Field label={t('promos:maxUses')} hint={t('promos:maxUsesHint')}>
            <NumberInput min={1} value={f.max_uses ?? ''} placeholder={t('promos:unlimited')} onChange={v => set({ max_uses: v === '' || !Number(v) ? null : Number(v) })} />
          </Field>
          <div className="form-grid">
            <Field label={t('promos:startsOn')}><DatePicker clearable value={f.starts_on ?? ''} onChange={v => set({ starts_on: v || null })} placeholder={t('promos:fromNow')} /></Field>
            <Field label={t('promos:endsOn')}><DatePicker clearable value={f.ends_on ?? ''} min={f.starts_on ?? undefined} onChange={v => set({ ends_on: v || null })} placeholder={t('promos:noEnd')} /></Field>
          </div>
          <Field label={t('promos:channels')}>
            <div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>
              {CHANNELS.map(c => <Checkbox key={c} checked={f.channels.includes(c)} onChange={on => set({ channels: on ? CHANNELS.filter(x => x === c || f.channels.includes(x)) : f.channels.filter(x => x !== c) })}>{channelLabel(c)}</Checkbox>)}
            </div>
          </Field>
          <Switch checked={f.once_per_customer} onChange={v => set({ once_per_customer: v })}>{t('promos:oncePerCustomer')}</Switch>
          <Switch checked={f.active} onChange={v => set({ active: v })}>{t('promos:activeSwitch')}</Switch>
          <p className="muted" style={{ margin: 0 }}>{t('promos:preview', { value: valueLabel(f), min: Number(f.min_order) ? money(f.min_order) : t('promos:none') })}</p>
        </Drawer>
      )}

      {del && (
        <Modal title={t('promos:delTitle', { code: del.code })} onClose={() => setDel(null)}
          footer={<><Button onClick={() => setDel(null)}>{t('common:actions.keep')}</Button>
            {del.uses > 0 || Number(del.discount_given) > 0
              ? <Button variant="primary" disabled={!del.active || toggle.isPending} onClick={() => { toggle.mutate(del); setDel(null) }}>{t('promos:turnOff')}</Button>
              : <Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate(del.id)}>{t('common:actions.delete')}</Button>}</>}>
          <p>{del.uses > 0 ? t('promos:delUsed') : t('promos:delBody')}</p>
        </Modal>
      )}
    </>
  )
}
