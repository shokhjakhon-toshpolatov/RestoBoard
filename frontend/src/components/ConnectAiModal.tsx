import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Eye, EyeOff, ExternalLink } from 'lucide-react'
import { Ai } from '../api'
import { Button, Modal, useToast } from './ui'

/** "Connect Claude" dialog: paste an Anthropic API key, verified and stored server-side. */
export default function ConnectAiModal({ replace, onClose, onConnected }: { replace?: boolean; onClose: () => void; onConnected?: () => void }) {
  const qc = useQueryClient(); const toast = useToast()
  const [key, setKey] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const submit = async () => {
    if (!key.trim() || busy) return
    setBusy(true); setErr('')
    try {
      await Ai.setKey(key.trim())
      await qc.invalidateQueries({ queryKey: ['ai-status'] })
      toast('Assistant connected')
      onClose(); onConnected?.()
    } catch (e) { setErr((e as Error).message); setBusy(false) }
  }
  return (
    <Modal title={replace ? 'Replace Claude key' : 'Connect Claude'} onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!key.trim() || busy} onClick={() => void submit()}>{busy ? 'Verifying…' : 'Save and connect'}</Button></>}>
      <form className="stack" onSubmit={e => { e.preventDefault(); void submit() }}>
        <p className="muted" style={{ margin: 0 }}>Cafe Assistant uses your own Anthropic API key. It is checked once (this costs nothing), stored on the server and never shown in full again.</p>
        <a className="link-out" href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener noreferrer">Get a key at console.anthropic.com <ExternalLink size={14} /></a>
        <label className="field">
          <span className="lbl">API key</span>
          <div className={`secret${err ? ' bad' : ''}`}>
            <input autoFocus value={key} type={show ? 'text' : 'password'} placeholder="sk-ant-…" autoComplete="off" spellCheck={false}
              aria-label="API key" aria-invalid={!!err} onChange={e => { setKey(e.target.value); setErr('') }} />
            <button type="button" className="secret-eye" aria-label={show ? 'Hide key' : 'Show key'} onClick={() => setShow(s => !s)}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button>
          </div>
          {err && <span className="err-text" role="alert">{err}</span>}
        </label>
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
