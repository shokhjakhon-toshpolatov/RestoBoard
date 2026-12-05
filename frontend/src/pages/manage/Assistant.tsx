import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import ReactMarkdown from 'react-markdown'
import type { Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { BarChart3, Bot, CalendarClock, Download, FileSpreadsheet, FileText, PackageSearch, Plus, Send, Trash2, UtensilsCrossed, X } from 'lucide-react'
import { Ai } from '../../api'
import type { AiFile, AiMessage } from '../../api'
import { Button, IconButton, Modal, SearchInput, Skeleton, useToast } from '../../components/ui'
import { t, usePageTitle } from '../../i18n'

const PROMPTS = () => [
  { t: t('assistant:prompts.sales'), q: t('assistant:prompts.salesQ'), icon: BarChart3, bg: 'var(--ic-blue-bg)', fg: 'var(--ic-blue-fg)' },
  { t: t('assistant:prompts.low'), q: t('assistant:prompts.lowQ'), icon: PackageSearch, bg: 'var(--ic-red-bg)', fg: 'var(--ic-red-fg)' },
  { t: t('assistant:prompts.exp'), q: t('assistant:prompts.expQ'), icon: CalendarClock, bg: 'var(--ic-pink-bg)', fg: 'var(--ic-pink-fg)' },
  { t: t('assistant:prompts.top'), q: t('assistant:prompts.topQ'), icon: UtensilsCrossed, bg: 'var(--ic-green-bg)', fg: 'var(--ic-green-fg)' },
]
const CHIPS = () => [t('assistant:chips.report'), t('assistant:chips.today'), t('assistant:chips.reorder'), t('assistant:chips.soldOut')]
const MAX = 3000
const DESIGNS = ['modern', 'classic', 'minimal'] as const
interface Live { text: string; tool: string | null; files: AiFile[] }

/** The reply is model output, possibly influenced by text customers typed: never let it load an image or open another site. */
const SAFE_MD: Components = { img: () => null, a: ({ children }) => <span>{children}</span> }
const Md = ({ text }: { text: string }) => <ReactMarkdown remarkPlugins={[remarkGfm]} components={SAFE_MD}>{text}</ReactMarkdown>

const size = (n: number) => n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`
function Files({ files }: { files?: AiFile[] }) {
  if (!files?.length) return null
  return (
    <ul className="ai-files">
      {files.map(f => (
        <li key={f.id}>
          <a href={`/api/ai/files/${f.id}`} download={f.name}>
            <span className={`ico ${f.format}`}>{f.format === 'xlsx' || f.format === 'csv' ? <FileSpreadsheet /> : <FileText />}</span>
            <span className="nm"><b>{f.name}</b><small>{f.format.toUpperCase()} · {size(f.size)}</small></span>
            <Download className="dl" aria-label={t('assistant:download')} />
          </a>
        </li>
      ))}
    </ul>
  )
}

export default function Assistant() {
  const qc = useQueryClient(); const toast = useToast()
  usePageTitle(t('shell:nav.assistant'))
  const [active, setActive] = useState<number | null>(null)
  const [msgs, setMsgs] = useState<AiMessage[]>([])
  const [live, setLive] = useState<Live | null>(null)
  const [text, setText] = useState('')
  const [hq, setHq] = useState('')
  const [confirmAll, setConfirmAll] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const status = useQuery({ queryKey: ['ai-status'], queryFn: Ai.status, retry: false })
  const convs = useQuery({ queryKey: ['ai-convs', hq], queryFn: () => Ai.list(hq || undefined), retry: false })
  const enabled = status.data?.enabled === true
  const busy = live !== null

  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight }) }, [msgs, live])

  const open = async (id: number) => {
    setActive(id); setLive(null)
    try { const c = await Ai.get(id); setMsgs(c.messages) } catch (e) { toast((e as Error).message, 'error') }
  }
  const fresh = () => { setActive(null); setMsgs([]); setLive(null) }
  const del = useMutation({
    mutationFn: (id: number) => Ai.remove(id),
    onSuccess: (_, id) => { if (id === active) fresh(); void qc.invalidateQueries({ queryKey: ['ai-convs'] }) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const clear = useMutation({
    mutationFn: () => Ai.clear(),
    onSuccess: () => { fresh(); setConfirmAll(false); void qc.invalidateQueries({ queryKey: ['ai-convs'] }); toast(t('assistant:cleared')) },
    onError: (e: Error) => toast(e.message, 'error'),
  })

  const send = async (content: string) => {
    const c = content.trim()
    if (!c || busy || c.length > MAX) return
    if (status.data && !enabled) { toast(t('errors:ai_not_configured'), 'error'); return }
    setText('')
    let id = active
    try { if (id === null) { id = (await Ai.create()).id; setActive(id) } } catch (e) { toast((e as Error).message, 'error'); return }
    setMsgs(m => [...m, { id: -Date.now(), role: 'user', content: c }])
    setLive({ text: '', tool: null, files: [] })
    let acc = ''
    const files: AiFile[] = []
    let finished = false
    const finish = (mid: number) => {
      if (finished) return
      finished = true
      if (acc || files.length) setMsgs(m => [...m, { id: mid, role: 'assistant', content: acc, files: [...files] }])
      setLive(null)
    }
    await Ai.send(id, c, {
      onTool: e => setLive({ text: acc, tool: e.label, files: [...files] }),
      onDelta: d => { acc += d; setLive({ text: acc, tool: null, files: [...files] }) },
      onFile: f => { files.push(f); setLive({ text: acc, tool: null, files: [...files] }) },
      onDone: e => finish(e.message_id),
      onError: d => { finish(-Date.now()); toast(d, 'error') },
    })
    finish(-Date.now())
    void qc.invalidateQueries({ queryKey: ['ai-convs'] })
  }

  const empty = msgs.length === 0 && !live
  return (
    <div>
      <div className="ai-wrap">
        <section className="card chat-card">
          <div className="chat-scroll" ref={scroller}>
            {empty ? (
              <div className="welcome">
                <h2>{t('assistant:welcome')}</h2>
                <p>{t('assistant:welcomeSub')}</p>
                <div className="prompts">
                  {PROMPTS().map(p => (
                    <button key={p.t} className="prompt" onClick={() => void send(p.q)}>
                      <span className="pt" style={{ background: p.bg, color: p.fg }}><p.icon /></span>{p.t}<Plus className="plus" />
                    </button>
                  ))}
                </div>
                <h3 className="ai-designs-h">{t('assistant:designs.title')}</h3>
                <div className="ai-designs">
                  {DESIGNS.map(d => (
                    <button key={d} type="button" className={`ai-design ${d}`} onClick={() => void send(t('assistant:designs.ask', { design: d }))}>
                      <span className="page" aria-hidden="true"><i /><em /><em /><em /></span>
                      <b>{t(`assistant:designs.${d}`)}</b><small>{t(`assistant:designs.${d}Sub`)}</small>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {msgs.map(m => m.role === 'user'
                  ? <div key={m.id} className="msg-u">{m.content}</div>
                  : <div key={m.id} className="msg-a"><div className="bot"><Bot /></div><div className="md"><Md text={m.content} /><Files files={m.files} /></div></div>)}
                {live && (
                  <div className="msg-a"><div className="bot"><Bot /></div>
                    <div className="md">
                      {live.tool && <div className="tool-line"><span className="spin" />{live.tool}…</div>}
                      {!live.text && !live.tool && <div className="tool-line"><span className="spin" />{t('assistant:thinking')}</div>}
                      {live.text && <><Md text={live.text} /><span className="caret" /></>}
                      <Files files={live.files} />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
          <div className="chips">{CHIPS().map(c => <button key={c} className="chip" disabled={busy} onClick={() => void send(c)}>{c}</button>)}</div>
          <div className="composer-wrap">
            <div className="composer"><div style={{ position: 'relative' }}>
              <textarea value={text} rows={1} placeholder={t('assistant:ask')} aria-label={t('assistant:message')} maxLength={MAX}
                onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(text) } }} style={{ paddingRight: 44 }} />
              <IconButton className="send sm flat" aria-label={t('assistant:send')} disabled={busy || !text.trim()} onClick={() => void send(text)}><Send /></IconButton>
              <div className="composer-bar">
                <span className="faint">{status.data?.enabled ? status.data.model : ''}</span>
                <span className="spacer" /><span>{t('assistant:counter', { n: text.length })}</span>
              </div>
            </div></div>
          </div>
        </section>
        <aside className="card hist">
          <div className="hist-h"><h2>{t('assistant:history')} <small>({convs.data?.length ?? 0})</small></h2>
            <IconButton className="sm flat" aria-label={t('assistant:clearAll')} disabled={!convs.data?.length} onClick={() => setConfirmAll(true)}><Trash2 /></IconButton></div>
          <div className="hist-list" style={{ paddingTop: 14 }}>
            <SearchInput value={hq} onChange={setHq} />
            <button className="conv" onClick={fresh} style={{ display: 'flex', alignItems: 'center' }}><div style={{ flex: 1, minWidth: 0 }}><b>{t('assistant:newChat')}</b><span>{t('assistant:ask')}</span></div><Plus size={18} /></button>
            {convs.isLoading && [0, 1, 2].map(i => <Skeleton key={i} h={52} />)}
            {convs.data?.map(c => (
              <div key={c.id} style={{ position: 'relative' }}>
                <button className={`conv${c.id === active ? ' on' : ''}`} onClick={() => void open(c.id)}><b>{c.title || t('assistant:newChat')}</b><span>{c.preview || ' '}</span></button>
                <button className="del" style={{ position: 'absolute', right: 8, top: 8, border: 0, background: 'none', color: 'var(--text-3)', cursor: 'pointer' }} aria-label={t('assistant:deleteConv')} onClick={() => del.mutate(c.id)}><X size={15} /></button>
              </div>
            ))}
          </div>
        </aside>
      </div>
      {confirmAll && <Modal title={t('assistant:clearTitle')} onClose={() => setConfirmAll(false)} footer={<><Button onClick={() => setConfirmAll(false)}>{t('common:actions.cancel')}</Button><Button variant="primary" disabled={clear.isPending} onClick={() => clear.mutate()}>{t('assistant:deleteAll')}</Button></>}>
        <p className="muted">{t('assistant:clearBody')}</p></Modal>}
    </div>
  )
}
