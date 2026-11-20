export default function Sparkbars({ values, h = 56 }: { values: number[]; h?: number }) {
  const v = values.slice(-9)
  const max = Math.max(1, ...v)
  const bw = 3, gap = 4
  const w = v.length * (bw + gap) - gap
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      {v.map((x, i) => { const bh = Math.max(6, (x / max) * h); return <rect key={i} x={i * (bw + gap)} y={h - bh} width={bw} height={bh} rx={1.5} fill="var(--chart-spark)" /> })}
    </svg>
  )
}
