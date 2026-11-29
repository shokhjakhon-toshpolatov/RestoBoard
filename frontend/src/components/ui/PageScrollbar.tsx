import { useEffect, useRef } from 'react'

/**
 * The page's scrollbar, drawn as an overlay: a 3px periwinkle hairline floating at the right edge.
 *
 * The native page scrollbar is hidden (app.css). Styled, it becomes a solid gutter painted from the page
 * background that lags the theme fade, so the whole right edge flickered on a theme switch; unstyled, it's the
 * stock bar. This one takes no width and isn't part of the page background, so neither problem applies.
 *
 * Shows while scrolling, fades out after a moment, and can be dragged while visible (it widens under the
 * pointer); hidden, it lets clicks through to the page. Hidden when the page doesn't scroll. Positioned with transforms only.
 */
export default function PageScrollbar() {
  const track = useRef<HTMLDivElement>(null)
  const thumb = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const tr = track.current, th = thumb.current; if (!tr || !th) return
    const root = document.documentElement
    let raf = 0, hide = 0, drag: { y: number; top: number } | null = null
    let thumbH = 0, maxTop = 0, maxScroll = 0

    const layout = () => {
      raf = 0
      const vh = window.innerHeight, sh = root.scrollHeight
      maxScroll = Math.max(0, sh - vh)
      tr.classList.toggle('off', maxScroll < 2)
      if (maxScroll < 2) return
      const inset = 4, avail = vh - inset * 2
      thumbH = Math.max(36, Math.round(avail * vh / sh))
      maxTop = avail - thumbH
      th.style.height = `${thumbH}px`
      th.style.transform = `translateY(${inset + Math.round(maxTop * (window.scrollY / maxScroll))}px)`
    }
    const schedule = () => { if (!raf) raf = requestAnimationFrame(layout) }
    const show = () => {
      tr.classList.add('on'); window.clearTimeout(hide)
      hide = window.setTimeout(() => { if (!drag && !th.matches(':hover')) tr.classList.remove('on') }, 900)
    }
    const onScroll = () => { schedule(); show() }

    const down = (e: PointerEvent) => {
      if (e.button !== 0) return
      e.preventDefault()
      drag = { y: e.clientY, top: th.getBoundingClientRect().top - 4 }
      th.setPointerCapture(e.pointerId); tr.classList.add('drag', 'on')
    }
    const move = (e: PointerEvent) => {
      if (!drag) return
      const top = Math.min(maxTop, Math.max(0, drag.top + e.clientY - drag.y))
      window.scrollTo({ top: maxTop ? top / maxTop * maxScroll : 0 })
    }
    const up = (e: PointerEvent) => {
      if (!drag) return
      drag = null; tr.classList.remove('drag'); th.releasePointerCapture(e.pointerId); show()
    }

    root.classList.add('page-sb')
    layout()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', schedule)
    const ro = new ResizeObserver(schedule); ro.observe(document.body)
    th.addEventListener('pointerdown', down); th.addEventListener('pointermove', move)
    th.addEventListener('pointerup', up); th.addEventListener('pointercancel', up)
    th.addEventListener('pointerenter', show)
    return () => {
      root.classList.remove('page-sb')
      cancelAnimationFrame(raf); window.clearTimeout(hide); ro.disconnect()
      window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', schedule)
      th.removeEventListener('pointerdown', down); th.removeEventListener('pointermove', move)
      th.removeEventListener('pointerup', up); th.removeEventListener('pointercancel', up)
      th.removeEventListener('pointerenter', show)
    }
  }, [])

  return <div ref={track} className="page-sb-track off" aria-hidden="true"><div ref={thumb} className="page-sb-thumb" /></div>
}
