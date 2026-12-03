import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Package } from 'lucide-react'
import { Kitchen } from '../api'
import type { ExpiringBatch, KitchenStockRow } from '../api'
import AppShell from '../components/shell/AppShell'
import { DataTable, Pill } from '../components/ui'
import { t, usePageTitle } from '../i18n'
import { shortDate } from '../lib/format'

const qty = (n: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n)

/** What a chef needs from the stock room, read-only: what is free to cook with, what is running low, and what expires soon. */
export default function KitchenStock() {
  usePageTitle(t('ops:stock.title'))
  const q = useQuery({ queryKey: ['kitchen-stock'], queryFn: Kitchen.stock, refetchInterval: 15000 })
  const low = q.data?.ingredients.filter(i => i.is_low).length ?? 0
  return (
    <AppShell>
      <div className="stack" style={{ gap: 20 }}>
        <p className="int-intro" style={{ margin: 0 }}>{t('ops:stock.intro')}</p>
        {!!q.data?.expiring.length && (
          <section className="card">
            <div className="card-h"><h2><AlertTriangle />{t('ops:stock.expiring')}</h2></div>
            <DataTable<ExpiringBatch> compact rows={q.data.expiring} rowKey={b => b.batch_id}
              columns={[
                { key: 'n', header: t('ops:stock.ingredient'), render: b => b.name },
                { key: 'q', header: t('ops:stock.onHand'), num: true, render: b => `${qty(b.on_hand)} ${b.unit}` },
                { key: 'e', header: t('ops:stock.expires'), render: b => <Pill tone={b.expired ? 'red' : 'amber'}>{b.expired ? t('ops:stock.expired') : shortDate(b.expires_on)}</Pill> },
              ]} />
          </section>
        )}
        <DataTable<KitchenStockRow> rows={q.data?.ingredients} rowKey={r => r.ingredient_id} loading={q.isLoading} error={q.error as Error | null} onRetry={() => void q.refetch()}
          title={t('ops:stock.title')} actions={low ? <Pill tone="red">{t('ops:stock.lowCount', { n: low })}</Pill> : undefined}
          search={r => r.name} empty={t('ops:stock.empty')}
          columns={[
            { key: 'name', header: t('ops:stock.ingredient'), sort: r => r.name.toLowerCase(), render: r => <><Package className="muted" style={{ width: 14, height: 14, marginRight: 6, verticalAlign: -2 }} />{r.name}</> },
            { key: 'free', header: t('ops:stock.free'), num: true, sort: r => Number(r.available), render: r => <b>{qty(r.available)} {r.unit}</b> },
            { key: 'res', header: t('ops:stock.reserved'), num: true, render: r => `${qty(r.reserved)} ${r.unit}` },
            { key: 'on', header: t('ops:stock.onHand'), num: true, render: r => `${qty(r.on_hand)} ${r.unit}` },
            { key: 'st', header: '', render: r => r.is_low ? <Pill tone="red">{t('ops:stock.low')}</Pill> : r.expired_qty > 0 ? <Pill tone="amber">{t('ops:stock.hasExpired')}</Pill> : null },
          ]} />
      </div>
    </AppShell>
  )
}
