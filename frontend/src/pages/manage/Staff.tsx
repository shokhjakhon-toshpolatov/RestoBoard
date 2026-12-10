import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, Bike, Check, ChefHat, ConciergeBell, Pencil, Plus, ShieldCheck, UserRoundCheck } from 'lucide-react'
import { Staff as StaffApi } from '../../api'
import type { StaffMember, StaffRole, StaffStatus } from '../../api'
import { Button, DataTable, Field, Input, Modal, Pill, SegmentedControl, Select, useToast } from '../../components/ui'
import type { Tone } from '../../components/ui'
import { useAuth } from '../../auth'
import { t, usePageTitle } from '../../i18n'

const ROLES: StaffRole[] = ['kitchen', 'waiter', 'courier', 'manager']
const STATUS_TONE: Record<StaffStatus, Tone> = { active: 'green', pending: 'amber', blocked: 'red' }
const ROLE_ICON = { kitchen: ChefHat, waiter: ConciergeBell, courier: Bike, manager: ShieldCheck }
const PHONE = /^\+?[0-9][0-9 ()-]{6,19}$/

interface Form { name: string; username: string; phone: string; role: StaffRole; password: string }
const blank: Form = { name: '', username: '', phone: '+998 ', role: 'kitchen', password: '' }

function StaffModal({ member, onClose }: { member: StaffMember | null; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast()
  const [f, setF] = useState<Form>(member ? { name: member.name, username: member.username ?? '', phone: member.phone ?? '', role: member.role, password: '' } : blank)
  const [err, setErr] = useState('')
  const save = useMutation({
    mutationFn: () => member
      ? StaffApi.update(member.id, { name: f.name.trim(), phone: f.phone.trim() || undefined, role: f.role, ...(f.password ? { password: f.password } : {}) })
      : StaffApi.create({ name: f.name.trim(), username: f.username.trim(), phone: f.phone.trim() || undefined, role: f.role, password: f.password }),
    onSuccess: () => { toast(t('staff:saved')); void qc.invalidateQueries({ queryKey: ['staff'] }); void qc.invalidateQueries({ queryKey: ['staff-pending'] }); onClose() },
    onError: (e: Error) => setErr(e.message),
  })
  const phoneNeeded = f.role === 'courier'
  const phoneOk = f.phone.trim() ? PHONE.test(f.phone.trim()) : !phoneNeeded
  const ready = f.name.trim().length >= 2 && phoneOk && (member ? true : /^[a-z0-9][a-z0-9._-]{2,29}$/.test(f.username.trim()) && f.password.length >= 8) && (!f.password || f.password.length >= 8)
  return (
    <Modal title={member ? t('staff:edit') : t('staff:add')} onClose={onClose}
      footer={<><Button onClick={onClose}>{t('common:actions.cancel')}</Button><Button variant="primary" disabled={!ready || save.isPending} onClick={() => { setErr(''); save.mutate() }}>{t('common:actions.save')}</Button></>}>
      <form className="stack" onSubmit={e => { e.preventDefault(); if (ready && !save.isPending) { setErr(''); save.mutate() } }}>
        <Field label={t('staff:name')}><Input value={f.name} maxLength={80} onChange={e => setF({ ...f, name: e.target.value })} autoFocus /></Field>
        {!member && <Field label={t('staff:username')} hint={t('staff:usernameHint')}><Input value={f.username} autoCapitalize="none" spellCheck={false} maxLength={30} placeholder={t('shell:login.usernamePh')} onChange={e => setF({ ...f, username: e.target.value.toLowerCase().replace(/\s/g, '') })} /></Field>}
        <Field label={t('staff:role')}>
          <SegmentedControl<StaffRole> aria-label={t('staff:role')} value={f.role} onChange={role => setF({ ...f, role })} options={ROLES.map(r => ({ value: r, label: t(`staff:r_${r}`) }))} />
        </Field>
        <Field label={t('staff:phone')} hint={phoneNeeded ? t('staff:phoneNeeded') : undefined} error={f.phone.trim() && !phoneOk ? t('staff:phoneBad') : undefined}>
          <Input type="tel" value={f.phone} maxLength={30} placeholder="+998 90 123 45 67" onChange={e => setF({ ...f, phone: e.target.value })} />
        </Field>
        <Field label={member ? t('staff:newPassword') : t('staff:password')} hint={member ? t('staff:newPasswordHint') : t('staff:passwordHint')}>
          <Input type="password" value={f.password} autoComplete="new-password" maxLength={72} onChange={e => setF({ ...f, password: e.target.value })} />
        </Field>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>{t(`staff:access_${f.role}`)}</p>
        {err && <p className="err-text" role="alert">{err}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}

/** Team: approve courier applications, add chefs / couriers / managers, edit phones, block accounts. Owner / manager only. */
export default function StaffPage() {
  usePageTitle(t('staff:title'))
  const { user } = useAuth()
  const qc = useQueryClient(); const toast = useToast()
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const [edit, setEdit] = useState<StaffMember | 'new' | null>(null)
  const list = useQuery({ queryKey: ['staff', role, status], queryFn: () => StaffApi.list({ role: role || undefined, status: status || undefined }), refetchInterval: 15000 })
  const setStatusOf = useMutation({
    mutationFn: (v: { id: number; status: StaffStatus }) => StaffApi.update(v.id, { status: v.status }),
    onSuccess: (_r, v) => { toast(t(`staff:toast_${v.status}`)); void qc.invalidateQueries({ queryKey: ['staff'] }); void qc.invalidateQueries({ queryKey: ['staff-pending'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const rows = list.data?.items
  const pending = list.data?.pending ?? 0
  return (
    <>
      {pending > 0 && <div className="staff-banner" role="status"><UserRoundCheck />{t('staff:pendingBanner', { n: pending })}</div>}
      <DataTable<StaffMember> rows={rows} rowKey={r => r.id} loading={list.isLoading} error={list.error as Error | null} onRetry={() => void list.refetch()}
        empty={t('staff:empty')} onRowClick={r => setEdit(r)} search={r => `${r.name} ${r.username ?? ''} ${r.email ?? ''} ${r.phone ?? ''}`}
        lead={<>
          <SegmentedControl aria-label={t('staff:role')} value={role} onChange={setRole} options={[{ value: '', label: t('common:actions.all') }, ...ROLES.map(r => ({ value: r as string, label: t(`staff:r_${r}`) }))]} />
          <Select style={{ width: 170 }} aria-label={t('staff:status')} value={status} onChange={setStatus}
            options={[{ value: '', label: t('staff:anyStatus') }, ...(['active', 'pending', 'blocked'] as StaffStatus[]).map(s => ({ value: s as string, label: t(`staff:s_${s}`) }))]} />
        </>}
        primary={<Button variant="primary" onClick={() => setEdit('new')}><Plus />{t('staff:add')}</Button>}
        columns={[
          { key: 'name', header: t('staff:name'), sort: r => r.name.toLowerCase(), render: r => <div className="stack-sm"><b>{r.name}</b><span className="muted">{r.username ?? r.email}</span></div> },
          { key: 'role', header: t('staff:role'), render: r => { const I = ROLE_ICON[r.role]; return <span className="staff-role"><I />{t(`staff:r_${r.role}`)}</span> } },
          { key: 'phone', header: t('staff:phone'), render: r => r.phone ? <b className="staff-phone">{r.phone}</b> : <span className="muted">—</span> },
          { key: 'status', header: t('staff:status'), render: r => <Pill tone={STATUS_TONE[r.status]}>{t(`staff:s_${r.status}`)}</Pill> },
          { key: 'work', header: t('staff:deliveries'), num: true, render: r => r.role === 'courier' ? <>{r.delivered}{r.active > 0 && <span className="muted"> · {t('staff:activeNow', { n: r.active })}</span>}</> : <span className="muted">—</span> },
          { key: 'act', header: '', render: r => (
            <div className="staff-acts" onClick={e => e.stopPropagation()}>
              {r.status === 'pending' && <><Button size="sm" variant="primary" disabled={setStatusOf.isPending} onClick={() => setStatusOf.mutate({ id: r.id, status: 'active' })}><Check />{t('staff:approve')}</Button>
                <Button size="sm" disabled={setStatusOf.isPending} onClick={() => setStatusOf.mutate({ id: r.id, status: 'blocked' })}>{t('staff:reject')}</Button></>}
              {r.status === 'active' && r.id !== user?.id && <Button size="sm" disabled={setStatusOf.isPending} onClick={() => setStatusOf.mutate({ id: r.id, status: 'blocked' })}><Ban />{t('staff:block')}</Button>}
              {r.status === 'blocked' && <Button size="sm" disabled={setStatusOf.isPending} onClick={() => setStatusOf.mutate({ id: r.id, status: 'active' })}>{t('staff:unblock')}</Button>}
              <Button size="sm" onClick={() => setEdit(r)} aria-label={t('staff:edit')}><Pencil /></Button>
            </div>
          ) },
        ]} />
      <p className="int-intro" style={{ marginTop: 14 }}>{t('staff:note')}</p>
      {edit && <StaffModal member={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </>
  )
}
