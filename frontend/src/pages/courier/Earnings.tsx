import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Banknote, Coins, PackageCheck, Wallet } from 'lucide-react'
import { Courier } from '../../api'
import { t } from '../../i18n'
import { money, shortDate } from '../../lib/format'

type Period = 'today' | 'week' | 'month' | 'all'

/** What the courier earned (the delivery fee of every order they delivered): totals per period and a day-by-day chart. */
export default function Earnings() {
  const [period, setPeriod] = useState<Period>('week')
  const [days, setDays] = useState(30)
  const [hover, setHover] = useState<number | null>(null)
  const q = useQuery({ queryKey: ['courier-earnings', days], queryFn: () => Courier.earnings(days), refetchInterval: 30_000 })
  const d = q.data
  const p = d?.periods[period]
  const max = Math.max(1, ...(d?.daily.map(x => x.earned) ?? [0]))
  const best = d?.daily.reduce((a, x) => x.earned > a.earned ? x : a, d.daily[0])
  const shown = hover != null ? d?.daily[hover] : null

  return (
    <div className="ce">
      <div className="ce-seg" role="tablist" aria-label={t('courier:earn.period')}>
        {(['today', 'week', 'month', 'all'] as Period[]).map(k => (
          <button key={k} type="button" role="tab" aria-selected={period === k} className={period === k ? 'on' : ''} onClick={() => setPeriod(k)}>{t(`courier:earn.p.${k}`)}</button>
        ))}
      </div>

      <section className="ce-hero">
        <span className="ic" aria-hidden="true"><Wallet /></span>
        <small>{t('courier:earn.earned')}</small>
        <b>{p ? money(p.earned) : '–'}</b>
        <span>{t('courier:earn.rule')}</span>
      </section>

      <div className="ce-tiles">
        <div><PackageCheck /><b>{p?.deliveries ?? '–'}</b><span>{t('courier:earn.deliveries')}</span></div>
        <div><Coins /><b>{p && p.deliveries ? money(Number(p.earned) / p.deliveries) : '–'}</b><span>{t('courier:earn.avg')}</span></div>
        <div><Banknote /><b>{p ? money(p.cash) : '–'}</b><span>{t('courier:earn.cash')}</span></div>
      </div>

      <section className="ce-chart">
        <header>
          <div><h2>{t('courier:earn.byDay')}</h2>
            <small>{shown ? `${shortDate(shown.day)} · ${money(shown.earned)} · ${t('courier:earn.nDeliveries', { count: shown.deliveries })}`
              : best && Number(best.earned) > 0 ? t('courier:earn.best', { day: shortDate(best.day), amount: money(best.earned) }) : t('courier:earn.none')}</small></div>
          <div className="ce-seg sm" role="tablist" aria-label={t('courier:earn.range')}>
            {[7, 30].map(n => <button key={n} type="button" role="tab" aria-selected={days === n} className={days === n ? 'on' : ''} onClick={() => { setDays(n); setHover(null) }}>{t('courier:earn.days', { n })}</button>)}
          </div>
        </header>
        <div className="bars" role="img" aria-label={t('courier:earn.byDay')} onMouseLeave={() => setHover(null)} style={{ ['--n' as string]: d?.daily.length ?? days }}>
          <span className="grid" aria-hidden="true"><i>{money(max)}</i></span>
          {d?.daily.map((x, i) => (
            <button key={x.day} type="button" className={`bar${hover === i ? ' on' : ''}${i === d.daily.length - 1 ? ' today' : ''}`}
              onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onClick={() => setHover(h => h === i ? null : i)}
              aria-label={`${shortDate(x.day)}: ${money(x.earned)}, ${t('courier:earn.nDeliveries', { count: x.deliveries })}`}>
              <span style={{ height: `${(Number(x.earned) / max) * 100}%` }} />
            </button>
          ))}
          {!d && <span className="s-skel" style={{ position: 'absolute', inset: 0 }} />}
        </div>
        {d && <div className="axis" aria-hidden="true"><span>{shortDate(d.daily[0].day)}</span><span>{shortDate(d.daily[Math.floor(d.daily.length / 2)].day)}</span><span>{t('courier:earn.p.today')}</span></div>}
      </section>
    </div>
  )
}
