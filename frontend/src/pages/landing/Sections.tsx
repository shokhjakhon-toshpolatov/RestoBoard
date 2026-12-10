import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, BookOpen, ChevronDown, Package, Send } from 'lucide-react'
import { t } from '../../i18n'
import { KitchenScreen, OrdersInbox, PurchaseScreen, RecipeCard, StockLevels, StockScreen } from './screens'
import type { Step } from './screens'
import Steam from './Steam'
import { DesktopFrame } from './DashboardPreview'

/* ------------------------------------------------------------------ helpers */

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** True while the element is at least partly on screen. */
function useInView<T extends HTMLElement>(threshold = 0.25) {
  const ref = useRef<T>(null)
  const [on, setOn] = useState(false)
  useEffect(() => {
    const el = ref.current; if (!el) return
    const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting), { threshold })
    io.observe(el); return () => io.disconnect()
  }, [threshold])
  return [ref, on] as const
}

/** Plays the three beats of a screen on a loop while it is visible (the last beat holds a little longer). */
function useBeats(active: boolean, ms = 2300): Step {
  const [s, setS] = useState<Step>(0)
  useEffect(() => {
    if (!active) return
    if (reduced()) { setS(2); return }
    const id = window.setTimeout(() => setS(x => ((x + 1) % 3) as Step), s === 2 ? ms * 1.6 : ms)
    return () => window.clearTimeout(id)
  }, [active, s, ms])
  return s
}

/** Renders a real app screen at its natural (desktop) width in its own frame, scaled to fit the card. */
function Fit({ width, height, children }: { width: number; height: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [k, setK] = useState(0.5)
  useEffect(() => {
    const el = box.current; if (!el) return
    const ro = new ResizeObserver(([e]) => setK(e.contentRect.width / width))
    ro.observe(el); return () => ro.disconnect()
  }, [width])
  return (
    <div className="bx-fit" ref={box} style={{ height: height * k }} aria-hidden="true">
      <div className="bx-fit-scale" style={{ width, height, transform: `scale(${k})` }}>
        <DesktopFrame width={width} height={height} className="bx-fit-in">{children}</DesktopFrame>
      </div>
    </div>
  )
}

function Head({ title, sub, left }: { title: string; sub?: string; left?: boolean }) {
  return (
    <div className={`lp-head${left ? ' left' : ''}`} data-reveal>
      <h2>{title}</h2>
      {sub && <p>{sub}</p>}
    </div>
  )
}

/* ------------------------------------------------------------------ statement: words light up as you read */

export function Statement() {
  const ref = useRef<HTMLDivElement>(null)
  const a = t('landing:statement.s1').split(' '), b = t('landing:statement.s2').split(' ')
  const total = a.length + b.length
  const [lit, setLit] = useState(reduced() ? total : 0)
  useEffect(() => {
    if (reduced()) return
    let raf = 0
    const read = () => {
      raf = 0
      const el = ref.current; if (!el) return
      const vh = window.innerHeight, r = el.getBoundingClientRect()
      const p = Math.min(1, Math.max(0, (vh * 0.82 - r.top) / (vh * 0.5)))
      const n = Math.round(p * total)
      setLit(o => (o === n ? o : n))
    }
    const on = () => { if (!raf) raf = requestAnimationFrame(read) }
    read(); window.addEventListener('scroll', on, { passive: true }); window.addEventListener('resize', on)
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on); cancelAnimationFrame(raf) }
  }, [total])
  return (
    <section className="lp-sec" id="why">
      <div className="stmt">
        <div className="stmt-meta"><b>{t('landing:statement.meta1')}</b><span>{t('landing:statement.meta2')}</span></div>
        <p ref={ref} className="stmt-text">
          {a.map((w, i) => <span key={`a${i}`} className={i < lit ? 'on' : ''}>{w} </span>)}
          {b.map((w, i) => <span key={`b${i}`} className={`soft${a.length + i < lit ? ' on' : ''}`}>{w} </span>)}
        </p>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ how it works: three soft cards */

function StepCard({ n, icon: Icon, tone, children }: { n: number; icon: typeof Send; tone: string; children: (s: Step) => ReactNode }) {
  const [ref, on] = useInView<HTMLElement>()
  const step = useBeats(on, 2600)
  return (
    <article ref={ref} className={`step-card ${tone}`} data-reveal>
      <div className="step-ui">{children(step)}</div>
      <span className="step-ic"><Icon /></span>
      <h3>{t(`landing:flow.h${n}T`)}</h3>
      <p>{t(`landing:flow.h${n}D`)}</p>
    </article>
  )
}

export function HowItWorks() {
  return (
    <section className="lp-sec" id="workflow">
      <Head title={t('landing:flow.title')} sub={t('landing:flow.sub')} />
      <div className="steps3">
        <StepCard n={1} icon={BookOpen} tone="t1">{s => <Fit width={460} height={440}><RecipeCard step={s} /></Fit>}</StepCard>
        <StepCard n={2} icon={Send} tone="t2">{s => <Fit width={420} height={330}><OrdersInbox step={s} /></Fit>}</StepCard>
        <StepCard n={3} icon={Package} tone="t3">{s => <Fit width={420} height={330}><StockLevels step={s} /></Fit>}</StepCard>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ features bento */

function BentoCard({ k, className, children }: { k: string; className: string; children: (step: Step) => ReactNode }) {
  const [ref, on] = useInView<HTMLElement>()
  const step = useBeats(on)
  return (
    <article ref={ref} className={`bx ${className}`} data-reveal>
      <div className="bx-t"><h3>{t(`landing:feat.${k}T`)}</h3><p>{t(`landing:feat.${k}D`)}</p></div>
      <div className="bx-ui">{children(step)}</div>
    </article>
  )
}

export function FeatureBento() {
  return (
    <section className="lp-sec" id="features">
      <Head title={t('landing:feat.title')} sub={t('landing:feat.sub')} />
      <div className="bento">
        <BentoCard k="b1" className="wide">{s => <Fit width={1120} height={470}><KitchenScreen step={s} /></Fit>}</BentoCard>
        <BentoCard k="b2" className="narrow">{s => <Fit width={760} height={500}><StockScreen step={s} /></Fit>}</BentoCard>
        <BentoCard k="b4" className="full">{s => <Fit width={1120} height={330}><PurchaseScreen step={s} /></Fit>}</BentoCard>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ faq */

export function Faq() {
  const [open, setOpen] = useState(0)
  return (
    <section className="lp-sec" id="faq">
      <Head title={t('landing:faq.title')} sub={t('landing:faq.sub')} />
      <div className="faq-list">
        {[1, 2, 3, 4, 5, 6].map((n, i) => (
          // the reveal lives on a wrapper: React re-renders .faq-i's classes on open/close, which would drop the 'in' mark
          <div key={n} className="faq-wrap" data-reveal style={{ '--d': `${i * 70}ms` } as React.CSSProperties}><div className={`faq-i${open === i ? ' open' : ''}`}>
            <button type="button" id={`faq-q${n}`} aria-expanded={open === i} aria-controls={`faq-a${n}`} onClick={() => setOpen(o => (o === i ? -1 : i))}>
              <span>{t(`landing:faq.q${n}`)}</span><ChevronDown aria-hidden="true" />
            </button>
            <div className="faq-a" id={`faq-a${n}`} role="region" aria-labelledby={`faq-q${n}`}>
              <div><p>{t(`landing:faq.a${n}`)}</p></div>
            </div>
          </div></div>
        ))}
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ final call to action + footer */

export function FinalCta() {
  return (
    <section className="final">
      <Steam amount={0.55} rise={0} className="final-steam" />
      <div className="final-in" data-reveal>
        <h2>{t('landing:final.title')}</h2>
        <p>{t('landing:final.sub')}</p>
        <Link to="/login" className="lp-btn-primary">{t('landing:hero.cta')}<span className="arr"><ArrowRight /></span></Link>
      </div>
    </section>
  )
}

export function SiteFooter({ logo }: { logo: ReactNode }) {
  return (
    <footer className="foot">
      <div className="foot-top">
        <div className="foot-brand">
          <span className="lp-logo dark">{logo}<span>{t('landing:brand')}</span></span>
          <p>{t('landing:foot.tagline')}</p>
        </div>
        <nav className="foot-col" aria-label={t('landing:foot.product')}>
          <b>{t('landing:foot.product')}</b>
          <a href="#why">{t('landing:nav.why')}</a><a href="#workflow">{t('landing:nav.workflow')}</a>
          <a href="#features">{t('landing:nav.features')}</a><a href="#faq">{t('landing:nav.faq')}</a>
        </nav>
        <nav className="foot-col" aria-label={t('landing:foot.start')}>
          <b>{t('landing:foot.start')}</b>
          <Link to="/login">{t('landing:nav.login')}</Link><Link to="/online">{t('shell:login.guestLink')}</Link>
        </nav>
      </div>
      <div className="foot-bot">
        <span>{t('landing:foot.made', { year: new Date().getFullYear() })}</span>
      </div>
    </footer>
  )
}
