import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bike, CircleCheck, Clock, Flag, MessageSquareWarning, PackageMinus, PackageX, Repeat2, ThumbsDown, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Complaints } from '../api'
import type { ComplaintCategory, ComplaintStatus } from '../api'
import { dateTime } from '../lib/format'
import { t } from '../i18n'
import './shop.css'

export const COMPLAINT_ICON: Record<ComplaintCategory, LucideIcon> = {
  not_delivered: PackageX, wrong_order: Repeat2, missing_items: PackageMinus, late: Clock, quality: ThumbsDown, courier: Bike, other: MessageSquareWarning,
}
/** Which problems make sense for which kind of order. */
const FOR: Record<string, ComplaintCategory[]> = {
  delivery: ['not_delivered', 'wrong_order', 'missing_items', 'late', 'quality', 'courier', 'other'],
  pickup: ['wrong_order', 'missing_items', 'late', 'quality', 'other'],
  dine_in: ['wrong_order', 'missing_items', 'late', 'quality', 'other'],
}
const MAX = 1000

/** Translated name of a problem category (the i18n key for "other" is c_else: a key ending in _other would be read as a plural form). */
export const complaintLabel = (c: ComplaintCategory) => t(`shop:complaint.c_${c === 'other' ? 'else' : c}`)
export const complaintStatusKey = (s: ComplaintStatus) => `shop:complaint.st_${s}`

/** "Report a problem" sheet: the guest picks what went wrong and describes it; it lands in the owner's User interactions inbox. */
export function ComplaintSheet({ orderId, token, channel, onClose }: { orderId: number; token?: string; channel: string; onClose: () => void }) {
  const qc = useQueryClient()
  const cats = FOR[channel] ?? FOR.pickup
  const [cat, setCat] = useState<ComplaintCategory | null>(null)
  const [text, setText] = useState('')
  const [sent, setSent] = useState(false)
  const mine = useQuery({ queryKey: ['complaints', orderId], queryFn: () => Complaints.mine(orderId, token), retry: false })
  const file = useMutation({
    mutationFn: () => Complaints.file(orderId, { category: cat!, body: text.trim() }, token),
    onSuccess: () => { setSent(true); setCat(null); setText(''); void qc.invalidateQueries({ queryKey: ['complaints', orderId] }) },
  })
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  const needText = cat === 'other'
  const ready = !!cat && (!needText || text.trim().length >= 3) && !file.isPending

  return createPortal(
    <div className="shop s-scrim s-confirm-wrap s-report-wrap" onClick={onClose}>
      <div className="s-report-sheet" role="dialog" aria-modal="true" aria-label={t('shop:complaint.title')} onClick={e => e.stopPropagation()}>
        <div className="hd">
          <span className="ic"><Flag /></span>
          <div><h3>{t('shop:complaint.title')}</h3><small>{t('shop:complaint.order', { id: orderId })}</small></div>
          <button type="button" className="s-round ghost" onClick={onClose} aria-label={t('shop:chat.back')}><X /></button>
        </div>
        <div className="bd">
          {sent && <p className="s-report-ok" role="status"><CircleCheck />{t('shop:complaint.thanks')}</p>}
          <p className="lbl">{t('shop:complaint.what')}</p>
          <div className="s-rcats" role="radiogroup" aria-label={t('shop:complaint.what')}>
            {cats.map(c => { const I = COMPLAINT_ICON[c]; return (
              <button key={c} type="button" role="radio" aria-checked={cat === c} className={cat === c ? 'on' : ''} onClick={() => { setCat(c); setSent(false) }}><I />{complaintLabel(c)}</button>
            ) })}
          </div>
          <label className="s-field">
            <span>{needText ? t('shop:complaint.describeReq') : t('shop:complaint.describe')}</span>
            <textarea className="s-input" rows={3} maxLength={MAX} value={text} onChange={e => setText(e.target.value)} placeholder={t('shop:complaint.ph')} />
          </label>
          {file.error && <p className="s-err" role="alert" style={{ textAlign: 'left' }}>{(file.error as Error).message}</p>}
          <button type="button" className="s-btn block" disabled={!ready} onClick={() => file.mutate()}>{file.isPending ? t('shop:cart.working') : t('shop:complaint.send')}</button>
          <p className="s-hint" style={{ margin: 0, textAlign: 'left' }}>{t('shop:complaint.note')}</p>

          {!!mine.data?.length && <>
            <p className="lbl" style={{ marginTop: 6 }}>{t('shop:complaint.yours')}</p>
            <ul className="s-report-list">
              {mine.data.map(c => (
                <li key={c.id}>
                  <div className="s-rp-top"><b>{complaintLabel(c.category)}</b><span className={`st ${c.status}`}>{t(complaintStatusKey(c.status))}</span></div>
                  {c.body && <p>{c.body}</p>}
                  {c.admin_note && <p className="reply"><b>{t('shop:complaint.reply')}</b> {c.admin_note}</p>}
                  <small>{dateTime(c.created_at)}</small>
                </li>
              ))}
            </ul>
          </>}
        </div>
      </div>
    </div>, document.body)
}
