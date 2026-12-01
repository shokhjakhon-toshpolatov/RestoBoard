import { useEffect, useRef, useState } from 'react'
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
      // two thresholds, so stopping right at the edge can't make the pill flicker on and off
      setSt(p => {
        const next = { float: p.float ? y > 8 : y > 40, onLight: top !== undefined && top < 64 }
        return p.float === next.float && p.onLight === next.onLight ? p : next
      })
    }
    on(); window.addEventListener('scroll', on, { passive: true }); window.addEventListener('resize', on)
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on) }
  }, [stage])
  return st
}

export default function Landing() {
  usePageTitle(t('landing:hero.title'), t('landing:brand'))
  const heroLines = t('landing:hero.h').split('\n')   // the line break is part of the copy, so every language breaks in the same place
  const tilt = useRef<HTMLDivElement>(null)
  useReveal(); useTilt(tilt); useSmoothScroll()
  const { float, onLight } = useNavState(tilt)


  return (
    <div className="lp">
      <header className={`lp-nav${float ? ' float' : ''}${onLight ? ' on-light' : ''}`}>
        <div className="lp-nav-in">
          <span className="lp-nav-glass" aria-hidden="true" />
          <Link to="/" className="lp-logo"><BrandMark /><span>{t('landing:brand')}</span></Link>
          <nav className="lp-links" aria-label={t('landing:nav.label')}>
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
