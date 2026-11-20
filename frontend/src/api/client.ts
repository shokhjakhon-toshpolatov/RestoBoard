export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

type Query = Record<string, string | number | boolean | null | undefined>

function qs(q?: Query): string {
  if (!q) return ''
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v))
  const s = p.toString()
  return s ? `?${s}` : ''
}

async function request<T>(method: string, path: string, opts: { query?: Query; body?: unknown } = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}${qs(opts.query)}`, {
      method,
      credentials: 'same-origin',
      headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'Cannot reach the server')
  }
  const text = await res.text()
  let data: unknown = null
  if (text) { try { data = JSON.parse(text) } catch { data = text } }
  if (!res.ok) {
    let msg = res.statusText || 'Request failed'
    const d = (data as { detail?: unknown } | null)?.detail
    if (typeof d === 'string') msg = d
    else if (Array.isArray(d)) msg = d.map((x: { msg?: string }) => x.msg ?? '').filter(Boolean).join('; ') || msg
    throw new ApiError(res.status, msg)
  }
  return data as T
}

export const api = {
  get: <T,>(path: string, query?: Query) => request<T>('GET', path, { query }),
  post: <T,>(path: string, body?: unknown, query?: Query) => request<T>('POST', path, { body: body ?? {}, query }),
  put: <T,>(path: string, body?: unknown) => request<T>('PUT', path, { body: body ?? {} }),
  del: <T,>(path: string) => request<T>('DELETE', path),
}
