import { useCallback, useEffect, useRef, useState } from 'react'

/** Staff alerts in the browser: a short chime, a vibration on phones and a system notification.
 *  Browsers allow sound and notifications only after the person has tapped something, so the app shows a
 *  "Turn on alerts" button once; the choice is remembered on this device. Alerts reach a waiter while the app
 *  is open, also in a background tab; they cannot wake a closed browser (that needs Web Push). */

const KEY = 'staff-alerts'
let ctx: AudioContext | null = null

function audio(): AudioContext | null {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return null
    ctx = ctx ?? new AC()
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  } catch { return null }
}

/** Two rising notes, about half a second. */
export function chime() {
  const a = audio(); if (!a) return
  const now = a.currentTime
  for (const [i, f] of [880, 1320].entries()) {
    const o = a.createOscillator(); const g = a.createGain()
    o.type = 'sine'; o.frequency.value = f
    g.gain.setValueAtTime(0.0001, now + i * 0.18)
    g.gain.exponentialRampToValueAtTime(0.35, now + i * 0.18 + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.18 + 0.32)
    o.connect(g).connect(a.destination); o.start(now + i * 0.18); o.stop(now + i * 0.18 + 0.35)
  }
}

const canNotify = () => typeof window !== 'undefined' && 'Notification' in window

function readOn(): boolean { try { return localStorage.getItem(KEY) === 'on' } catch { return false } }
function writeOn(v: boolean) { try { localStorage.setItem(KEY, v ? 'on' : 'off') } catch { /* private mode: in memory only */ } }

export interface Alert { key: string; title: string; body: string }

/** Fires `alerts` that were not in the previous list (the first list only seeds what counts as already seen). */
export function useStaffAlerts(alerts: Alert[] | undefined, badgeTitle: string) {
  const [on, setOn] = useState(readOn)
  const seen = useRef<Set<string> | null>(null)

  const enable = useCallback(async () => {
    audio()                                                    // unlock sound inside the tap
    if (canNotify() && Notification.permission === 'default') { try { await Notification.requestPermission() } catch { /* old Safari */ } }
    writeOn(true); setOn(true); chime()
  }, [])
  const disable = useCallback(() => { writeOn(false); setOn(false) }, [])

  useEffect(() => {
    if (!alerts) return
    const keys = new Set(alerts.map(a => a.key))
    if (seen.current) {
      const fresh = alerts.filter(a => !seen.current!.has(a.key))
      if (fresh.length && on) {
        chime()
        try { navigator.vibrate?.([220, 120, 220]) } catch { /* not a phone */ }
        if (canNotify() && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
          for (const a of fresh.slice(0, 3)) {
            try { new Notification(a.title, { body: a.body, tag: a.key, icon: '/favicon.svg' }) } catch { /* Android Chrome needs a service worker */ }
          }
        }
      }
    }
    seen.current = keys
  }, [alerts, on])

  // "(2) Waiter": the open calls in the tab title, visible from other tabs
  const n = alerts?.length ?? 0
  useEffect(() => { document.title = n ? `(${n}) ${badgeTitle}` : badgeTitle }, [n, badgeTitle])

  const blocked = canNotify() && Notification.permission === 'denied'
  return { on, enable, disable, blocked }
}
