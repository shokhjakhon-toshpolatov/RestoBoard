export function saveToken(id: number, token: string) { try { localStorage.setItem(`order-token:${id}`, token) } catch { /* ignore */ } }
export function getToken(id: number): string { try { return localStorage.getItem(`order-token:${id}`) ?? '' } catch { return '' } }
