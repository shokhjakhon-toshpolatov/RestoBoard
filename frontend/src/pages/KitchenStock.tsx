import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Kitchen } from '../api'
import type { ExpiringBatch, KitchenStockRow } from '../api'
import AppShell from '../components/shell/AppShell'
import { DataTable, Pill, SegmentedControl } from '../components/ui'
import { t, usePageTitle } from '../i18n'
import { qty, shortDate, unitName } from '../lib/format'

type View = 'all' | 'low' | 'expiring'
const amount = (n: number, unit: string) => `${qty(n)} ${unitName(unit)}`

/** What a chef needs from the stock room, read-only: what is free to cook with, what is running low, and what expires soon.
 *  One list at a time, so a long list of expiring batches never buries the stock itself. */
export default function KitchenStock() {
  usePageTitle(t('ops:stock.title'))
  const [view, setView] = useState<View>('all')
  const q = useQuery({ queryKey: ['kitchen-stock'], queryFn: Kitchen.stock, refetchInterval: 15000 })
  const ings = q.data?.ingredients
  const low = ings?.filter(i => i.is_low).length ?? 0
  const expiring = q.data?.expiring.length ?? 0
  const state = { loading: q.isLoading, error: q.error as Error | null, onRetry: () => void q.refetch() }
  const tabs = (
    <SegmentedControl<View> aria-label={t('ops:stock.title')} value={view} onChange={setView} options={[
      { value: 'all', label: t('common:actions.all') },
      { value: 'low', label: t('ops:stock.lowCount', { n: low }) },
      { value: 'expiring', label: t('ops:stock.expiringCount', { n: expiring }) },
    ]} />
  )
  return (
    <AppShell>
      <p className="int-intro">{t('ops:stock.intro')}</p>
      {view === 'expiring' ? (
        <DataTable<ExpiringBatch> key="expiring" {...state} lead={tabs} rows={q.data?.expiring} rowKey={b => b.batch_id}
          search={b => b.name} empty={t('ops:stock.nothingExpiring')}
          columns={[
            { key: 'n', header: t('ops:stock.ingredient'), sort: b => b.name.toLowerCase(), render: b => <b>{b.name}</b> },
            { key: 'q', header: t('ops:stock.onHand'), num: true, render: b => amount(b.on_hand, b.unit) },
            { key: 'e', header: t('ops:stock.expires'), sort: b => b.expires_on, render: b => <Pill tone={b.expired ? 'red' : 'amber'}>{b.expired ? `${t('ops:stock.expired')} · ${shortDate(b.expires_on)}` : shortDate(b.expires_on)}</Pill> },
          ]} />
      ) : (
        <DataTable<KitchenStockRow> key="stock" {...state} lead={tabs} rows={view === 'low' ? ings?.filter(i => i.is_low) : ings} rowKey={r => r.ingredient_id}
          search={r => r.name} empty={view === 'low' ? t('ops:stock.nothingLow') : t('ops:stock.empty')}
          columns={[
            { key: 'name', header: t('ops:stock.ingredient'), sort: r => r.name.toLowerCase(), render: r => <b>{r.name}</b> },
            { key: 'free', header: t('ops:stock.free'), num: true, sort: r => Number(r.available), render: r => <b>{amount(r.available, r.unit)}</b> },
            { key: 'res', header: t('ops:stock.reserved'), num: true, render: r => amount(r.reserved, r.unit) },
            { key: 'on', header: t('ops:stock.onHand'), num: true, render: r => amount(r.on_hand, r.unit) },
            { key: 'st', header: '', render: r => r.is_low ? <Pill tone="red">{t('ops:stock.low')}</Pill> : Number(r.expired_qty) > 0 ? <Pill tone="amber">{t('ops:stock.hasExpired')}</Pill> : null },
          ]} />
      )}
    </AppShell>
  )
}
