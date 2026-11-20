import type { ReactNode } from 'react'
import { TrendingDown, TrendingUp } from 'lucide-react'
import Sparkbars from './charts/Sparkbars'
import { Skeleton } from './ui'
import { t } from '../i18n'

export function TrendPill({ pct }: { pct: number | null | undefined }) {
  if (pct === null || pct === undefined) return <span className="kpi-trend flat">{t('shell:kpi.na')}</span>
  const up = pct >= 0
  return <span className={`kpi-trend ${up ? 'up' : 'down'}`}>{up ? '+' : '-'}{Math.abs(pct).toFixed(2)}%{up ? <TrendingUp /> : <TrendingDown />}</span>
}

export default function KpiCard({ icon, label, value, pct, spark, warn, action, note }: { icon: ReactNode; label: string; value: string | null; pct?: number | null; spark?: number[]; warn?: boolean; action?: ReactNode; note?: string }) {
  return (
    <div className="kpi">
      <div className="kpi-top">{icon}<span className="lbl">{label}</span>{action}</div>
      <div className="kpi-row">
        <div>
          {value === null ? <Skeleton w={120} h={28} /> : <div className={`val${warn ? ' warn' : ''}`}>{value}</div>}
          {pct !== undefined ? <TrendPill pct={pct} /> : note ? <span className="kpi-note">{note}</span> : null}
        </div>
        {spark && spark.length > 1 && <Sparkbars values={spark} />}
      </div>
    </div>
  )
}
