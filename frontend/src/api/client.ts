import { currentLang, t } from '../i18n'

/** Error from the API. `message` is already translated: by stable `code` when we know it, else the English `detail`. */
export class ApiError extends Error {
  status: number
  code?: string
  params?: Record<string, unknown>
  detail: string
  constructor(status: number, detail: string, code?: string, params?: Record<string, unknown>) {
    super(translateError(code, params, detail))
    this.status = status; this.code = code; this.params = params; this.detail = detail
  }
}
export function translateError(code: string | undefined, params: Record<string, unknown> | undefined, detail: string): string {
  if (!code) return detail
  const key = `errors:${code}`
  return t(key, { ...params, defaultValue: '' }) || detail
}

type Query = Record<string, string | number | boolean | null | undefined>

function qs(q?: Query): string {
  if (!q) return ''
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v))
  const s = p.toString()
  return s ? `?${s}` : ''
}

async function request<T>(method: string, path: string, opts: { query?: Query; body?: unknown; raw?: Blob } = {}): Promise<T> {
  // a guest's order token is a secret: it goes in a header, never in the URL (URLs land in logs, history and shared links)
  const { token, ...query } = opts.query ?? {}
  let res: Response
  try {
    res = await fetch(`/api${path}${qs(query)}`, {
      method,
      credentials: 'same-origin',
      headers: { 'Accept-Language': currentLang(), ...(token ? { 'X-Order-Token': String(token) } : {}), ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : opts.raw ? { 'Content-Type': opts.raw.type || 'application/octet-stream' } : {}) },
      body: opts.raw ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    })
  } catch {
    throw new ApiError(0, 'Cannot reach the server', 'network')
  }
  const text = await res.text()
  let data: unknown = null
  if (text) { try { data = JSON.parse(text) } catch { data = text } }
  if (!res.ok) {
    let msg = res.statusText || 'Request failed'
    const body = data as { detail?: unknown; code?: string; params?: Record<string, unknown> } | null
    const d = body?.detail
    if (typeof d === 'string') msg = d
    else if (Array.isArray(d)) msg = d.map((x: { msg?: string }) => x.msg ?? '').filter(Boolean).join('; ') || msg
    throw new ApiError(res.status, msg, body?.code, body?.params)
  }
  return data as T
}

export const api = {
  get: <T,>(path: string, query?: Query) => request<T>('GET', path, { query }),
  post: <T,>(path: string, body?: unknown, query?: Query) => request<T>('POST', path, { body: body ?? {}, query }),
  put: <T,>(path: string, body?: unknown) => request<T>('PUT', path, { body: body ?? {} }),
  patch: <T,>(path: string, body?: unknown) => request<T>('PATCH', path, { body: body ?? {} }),
  del: <T,>(path: string) => request<T>('DELETE', path),
  upload: <T,>(path: string, file: Blob) => request<T>('POST', path, { raw: file }),
}
