import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { BarChart3, Bot, CalendarClock, Paperclip, PackageSearch, Plus, Send, Trash2, UtensilsCrossed, X } from 'lucide-react'
import { Ai } from '../../api'
import type { AiMessage } from '../../api'
import ConnectAiModal from '../../components/ConnectAiModal'
import { Button, IconButton, Modal, SearchInput, Skeleton, useToast } from '../../components/ui'

const PROMPTS = [
  { t: 'Sales report', q: 'Give me a sales report for the last 7 days, with a short comparison to the previous week.', icon: BarChart3, bg: '#DCE8FF', fg: '#2563EB' },
  { t: 'Low stock check', q: 'Which ingredients are low in stock and what should I reorder?', icon: PackageSearch, bg: '#FDE2E2', fg: '#EF4444' },
  { t: 'Expiring this week', q: 'Which batches expire in the next 7 days?', icon: CalendarClock, bg: '#FCE1F3', fg: '#DB2777' },
  { t: 'Top dishes analysis', q: 'Analyse my top selling dishes this month.', icon: UtensilsCrossed, bg: '#DDF6E6', fg: '#16A34A' },
]
const CHIPS = ["Show me today's sales", 'What should I reorder?', 'Which dishes are sold out?']
const MAX = 3000
interface Live { text: string; tool: string | null }

export default function Assistant() {
  const qc = useQueryClient(); const toast = useToast()
  const [active, setActive] = useState<number | null>(null)
  const [msgs, setMsgs] = useState<AiMessage[]>([])
  const [live, setLive] = useState<Live | null>(null)
  const [text, setText] = useState('')
  const [hq, setHq] = useState('')
  const [confirmAll, setConfirmAll] = useState(false)
  const [connect, setConnect] = useState(false)
  const [pending, setPending] = useState<string | null>(null)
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
    onSuccess: () => { fresh(); setConfirmAll(false); void qc.invalidateQueries({ queryKey: ['ai-convs'] }); toast('Chat history cleared') },
    onError: (e: Error) => toast(e.message, 'error'),
  })

  const send = async (content: string, force = false) => {
    const c = content.trim()
    if (!c || busy || c.length > MAX) return
    if (!enabled && !force) { setPending(c); setConnect(true); return }
    setText(''); setPending(null)
    let id = active
    try { if (id === null) { id = (await Ai.create()).id; setActive(id) } } catch (e) { toast((e as Error).message, 'error'); return }
    setMsgs(m => [...m, { id: -Date.now(), role: 'user', content: c }])
    setLive({ text: '', tool: null })
    let acc = ''
    await Ai.send(id, c, {
      onTool: e => setLive(l => ({ text: l?.text ?? acc, tool: e.label })),
      onDelta: t => { acc += t; setLive({ text: acc, tool: null }) },
      onDone: e => { setMsgs(m => [...m, { id: e.message_id, role: 'assistant', content: acc }]); setLive(null) },
      onError: d => { setLive(null); if (acc) setMsgs(m => [...m, { id: -Date.now(), role: 'assistant', content: acc }]); toast(d, 'error') },
    })
    setLive(l => { if (l && acc) setMsgs(m => [...m, { id: -Date.now(), role: 'assistant', content: acc }]); return null })
    void qc.invalidateQueries({ queryKey: ['ai-convs'] })
  }

  const empty = msgs.length === 0 && !live
  return (
    <div>
      <div className="ai-wrap">
        <section className="card chat-card">
          {status.data && !enabled && (
            <div className="notice quiet"><i /><span>Claude isn't connected yet. Add an API key to start chatting.</span><button type="button" onClick={() => setConnect(true)}>Connect</button></div>
          )}
          <div className="chat-scroll" ref={scroller}>
            {empty ? (
              <div className="welcome">
                <h2>Welcome to Cafe Assistant</h2>
                <p>Ask about sales, stock, expiring batches and orders.</p>
                <div className="prompts">
                  {PROMPTS.map(p => (
                    <button key={p.t} className="prompt" onClick={() => void send(p.q)}>
                      <span className="pt" style={{ background: p.bg, color: p.fg }}><p.icon /></span>{p.t}<Plus className="plus" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {msgs.map(m => m.role === 'user'
                  ? <div key={m.id} className="msg-u">{m.content}</div>
                  : <div key={m.id} className="msg-a"><div className="bot"><Bot /></div><div className="md"><ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown></div></div>)}
                {live && (
                  <div className="msg-a"><div className="bot"><Bot /></div>
                    <div className="md">
                      {live.tool && <div className="tool-line"><span className="spin" />{live.tool}…</div>}
                      {!live.text && !live.tool && <div className="tool-line"><span className="spin" />Thinking…</div>}
                      {live.text && <><ReactMarkdown remarkPlugins={[remarkGfm]}>{live.text}</ReactMarkdown><span className="caret" /></>}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
          <div className="chips">{CHIPS.map(c => <button key={c} className="chip" disabled={busy} onClick={() => void send(c)}>{c}</button>)}</div>
          <div className="composer-wrap">
            <div className="composer"><div style={{ position: 'relative' }}>
              <textarea value={text} rows={1} placeholder="Ask anything…" aria-label="Message" maxLength={MAX}
                onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(text) } }} style={{ paddingRight: 44 }} />
              <IconButton className="send sm flat" aria-label="Send" disabled={busy || !text.trim()} onClick={() => void send(text)}><Send /></IconButton>
              <div className="composer-bar">
                <button className="chip" style={{ padding: '3px 10px', fontSize: 13 }} disabled title="Coming soon"><Paperclip size={14} style={{ verticalAlign: -2 }} /> Attach</button>
                <span className="spacer" /><span>{text.length}/3,000</span>
              </div>
            </div></div>
          </div>
        </section>
        <aside className="card hist">
          <div className="hist-h"><h2>Chat history <small>({convs.data?.length ?? 0})</small></h2>
            <IconButton className="sm flat" aria-label="Clear all" disabled={!convs.data?.length} onClick={() => setConfirmAll(true)}><Trash2 /></IconButton></div>
          <div className="hist-list" style={{ paddingTop: 14 }}>
            <SearchInput value={hq} onChange={setHq} />
            <button className="conv" onClick={fresh} style={{ display: 'flex', alignItems: 'center' }}><div style={{ flex: 1, minWidth: 0 }}><b>New chat</b><span>Ask anything…</span></div><Plus size={18} /></button>
            {convs.isLoading && [0, 1, 2].map(i => <Skeleton key={i} h={52} />)}
            {convs.data?.map(c => (
              <div key={c.id} style={{ position: 'relative' }}>
                <button className={`conv${c.id === active ? ' on' : ''}`} onClick={() => void open(c.id)}><b>{c.title || 'New chat'}</b><span>{c.preview || ' '}</span></button>
                <button className="del" style={{ position: 'absolute', right: 8, top: 8, border: 0, background: 'none', color: 'var(--text-3)', cursor: 'pointer' }} aria-label="Delete conversation" onClick={() => del.mutate(c.id)}><X size={15} /></button>
              </div>
            ))}
          </div>
        </aside>
      </div>
      {connect && <ConnectAiModal onClose={() => setConnect(false)} onConnected={() => { const p = pending; setPending(null); if (p) void send(p, true) }} />}
      {confirmAll && <Modal title="Clear chat history?" onClose={() => setConfirmAll(false)} footer={<><Button onClick={() => setConfirmAll(false)}>Cancel</Button><Button variant="primary" disabled={clear.isPending} onClick={() => clear.mutate()}>Delete all</Button></>}>
        <p className="muted">This permanently deletes all of your Cafe Assistant conversations.</p></Modal>}
    </div>
  )
}
