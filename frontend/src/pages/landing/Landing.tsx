import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { t, usePageTitle } from '../../i18n'
import LangSwitcher from '../../i18n/LangSwitcher'
import { ThemeIconToggle } from '../../theme/ThemeToggle'
import BrandMark from '../../components/BrandMark'
import DashboardPreview from './DashboardPreview'
import { Faq, FeatureBento, FinalCta, HowItWorks, SiteFooter, Statement } from './Sections'
import Steam from './Steam'
import Lenis from 'lenis'
import 'lenis/dist/lenis.css'
import '../../styles/landing.css'

/** Eight-point star, the mark used for the logo and as the tile motif. */
/** Splits a line into word spans so each word can rise in on its own beat (--i = running word index). */
function Words({ text, from }: { text: string; from: number }) {
  const w = text.split(' ')
  return <>{w.map((x, i) => <span key={i}><span className="w" style={{ '--i': from + i } as React.CSSProperties}>{x}</span>{i < w.length - 1 ? ' ' : ''}</span>)}</>
}

/** Smooth, momentum-style scrolling on the landing page only (off for reduced motion). In-page links glide too. */
function useSmoothScroll() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const lenis = new Lenis({ lerp: 0.09, wheelMultiplier: 1, anchors: { offset: -88 } })
    let id = requestAnimationFrame(function raf(time) { lenis.raf(time); id = requestAnimationFrame(raf) })
    return () => { cancelAnimationFrame(id); lenis.destroy() }
  }, [])
}

/** Fade elements with [data-reveal] in as they scroll into view. */
function useReveal() {
  useEffect(() => {
    const els = document.querySelectorAll<HTMLElement>('[data-reveal]')
    if (!('IntersectionObserver' in window)) { els.forEach(e => e.classList.add('in')); return }
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target) } }), { rootMargin: '0px 0px -10% 0px' })
    els.forEach(e => io.observe(e))
    return () => io.disconnect()
  }, [])
}

/** Dashboard starts tilted back and flattens as the page scrolls. Writes the transform straight onto the
 *  frame (a composited layer), so scrolling never restyles or repaints the dashboard inside it. */
function useTilt(ref: React.RefObject<HTMLDivElement>) {
  useEffect(() => {
    const frame = ref.current?.querySelector<HTMLElement>('.lp-frame')
    if (!frame || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let raf = 0, last = -1
    const draw = () => {
      raf = 0
      const p = Math.min(1, window.scrollY / (window.innerHeight * 0.6))
      const deg = Math.round((1 - p) * 10 * 20) / 20
      if (deg !== last) { last = deg; frame.style.transform = `rotateX(${deg}deg)` }
    }
    const on = () => { if (!raf) raf = requestAnimationFrame(draw) }
    draw(); window.addEventListener('scroll', on, { passive: true })
    return () => { window.removeEventListener('scroll', on); cancelAnimationFrame(raf) }
  }, [ref])
}

/** Header: flat at the top, a floating glass pill once the page scrolls; dark text as soon as the
 *  (light) dashboard reaches the bar, not only after the whole hero. */
function useNavState(stage: React.RefObject<HTMLElement>) {
  const [st, setSt] = useState({ float: false, onLight: false })
  useEffect(() => {
    const on = () => {
      const y = window.scrollY, top = stage.current?.getBoundingClientRect().top
      const next = { float: y > 24, onLight: top !== undefined && top < 64 }
      setSt(p => (p.float === next.float && p.onLight === next.onLight ? p : next))
    }
    on(); window.addEventListener('scroll', on, { passive: true }); window.addEventListener('resize', on)
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on) }
  }, [stage])
  return st
}

/**
 * The glass behind the nav links is one element. Over the hero it hugs the links; once the page scrolls it
 * stretches outward to wrap the logo and buttons (and shrinks back on the way up). Both end rects are read
 * live every frame, because the bar's own width is animating in CSS at the same time.
 */
function useGlassMorph(float: boolean, bar: React.RefObject<HTMLElement>, links: React.RefObject<HTMLElement>, glass: React.RefObject<HTMLElement>) {
  const p = useRef(float ? 1 : 0)
  const apply = () => {
    const b = bar.current, l = links.current, g = glass.current
    if (!b || !g || !l) return
    const B = b.getBoundingClientRect(), L = l.getBoundingClientRect()
    const hidden = L.width === 0   // links are hidden on narrow screens: grow from the centre instead
    const from = hidden ? { x: B.width / 2, y: 0, w: 0, h: B.height } : { x: L.left - B.left, y: L.top - B.top, w: L.width, h: L.height }
    const k = p.current, mix = (a: number, z: number) => a + (z - a) * k
    g.style.left = `${mix(from.x, 0)}px`; g.style.top = `${mix(from.y, 0)}px`
    g.style.width = `${mix(from.w, B.width)}px`; g.style.height = `${mix(from.h, B.height)}px`
    g.style.borderRadius = `${mix(14, 18)}px`
    // fade with the shape, not on a separate timer: smoothstep keeps it solid while it's still wide and lets it
    // dissolve as it settles onto the links, reaching 0 exactly when the shrink ends. The blur thins out with it
    // so nothing pops at the end.
    const o = k * k * (3 - 2 * k)
    g.style.opacity = o.toFixed(3)
    const f = o > 0.001 ? `blur(${(18 * o).toFixed(1)}px) saturate(${(1 + 0.4 * o).toFixed(2)})` : 'none'
    g.style.backdropFilter = f; g.style.setProperty('-webkit-backdrop-filter', f)
  }
  useLayoutEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const p0 = p.current, target = float ? 1 : 0
    // in: quick to grow (ease-out). Out: a slower, softer ease-in-out so the fade can be seen.
    const dur = float ? 600 : 750
    const ease = float ? (x: number) => 1 - Math.pow(1 - x, 3) : (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)
    let raf = 0, t0 = -1
    const tick = (now: number) => {
      if (t0 < 0) t0 = now   // time from the first frame: a frame's timestamp can predate performance.now()
      const x = Math.min(1, Math.max(0, (now - t0) / dur))
      p.current = reduce ? target : p0 + (target - p0) * ease(x)
      apply()
      if (x < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick); apply()
    return () => cancelAnimationFrame(raf)
  }, [float])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const ro = new ResizeObserver(() => apply())
    if (bar.current) ro.observe(bar.current)
    if (links.current) ro.observe(links.current)
    window.addEventListener('resize', apply)
    return () => { ro.disconnect(); window.removeEventListener('resize', apply) }
  }, [])   // eslint-disable-line react-hooks/exhaustive-deps
}

export default function Landing() {
  usePageTitle(t('landing:hero.title'), t('landing:brand'))
  const heroLines = t('landing:hero.h').split('\n')   // the line break is part of the copy, so every language breaks in the same place
  const tilt = useRef<HTMLDivElement>(null)
  useReveal(); useTilt(tilt); useSmoothScroll()
  const { float, onLight } = useNavState(tilt)
  const bar = useRef<HTMLDivElement>(null), links = useRef<HTMLElement>(null), glass = useRef<HTMLSpanElement>(null)
  useGlassMorph(float, bar, links, glass)


  return (
    <div className="lp">
      <header className={`lp-nav${float ? ' float' : ''}${onLight ? ' on-light' : ''}`}>
        <div className="lp-nav-in" ref={bar}>
          <span className="lp-nav-glass" ref={glass} aria-hidden="true" />
          <Link to="/" className="lp-logo"><BrandMark /><span>{t('landing:brand')}</span></Link>
          <nav className="lp-links" ref={links} aria-label={t('landing:nav.label')}>
            <a href="#why">{t('landing:nav.why')}</a>
            <a href="#workflow">{t('landing:nav.workflow')}</a>
            <a href="#features">{t('landing:nav.features')}</a>
            <a href="#faq">{t('landing:nav.faq')}</a>
          </nav>
          <div className="lp-nav-end">
            <span className="lp-glass-tools"><LangSwitcher /><ThemeIconToggle /></span>
            <Link to="/start" className="lp-btn-solid">{t('landing:nav.start')}</Link>
            <Link to="/login" className="lp-btn-line">{t('landing:nav.signin')}</Link>
          </div>
        </div>
      </header>
      <section className="lp-hero">
        <div className="lp-sky" aria-hidden="true"><Steam amount={1} rise={0.25} /><span className="lp-sun" /></div>

        <div className="lp-copy">
          <h1>{heroLines.map((line, i) => <span key={i} className="ln"><Words text={line} from={heroLines.slice(0, i).reduce((n, l) => n + l.split(' ').length, 0)} /></span>)}</h1>
          <p>{t('landing:hero.sub')}</p>
          <div className="lp-ctas">
            <Link to="/start" className="lp-btn-primary">{t('landing:hero.cta')}<span className="arr"><ArrowRight /></span></Link>
            <a href="#workflow" className="lp-btn-ghost">{t('landing:hero.how')}</a>
          </div>
        </div>

        <div className="lp-stage" ref={tilt}>
          <div className="lp-frame"><DashboardPreview /></div>
        </div>
      </section>

      <Statement />
      <HowItWorks />
      <FeatureBento />
      <Faq />
      <FinalCta />
      <SiteFooter logo={<BrandMark size={24} />} />
    </div>
  )
}
