import { useLayoutEffect, useState } from 'preact/hooks'
import { api, ApiError } from './api'
import { encodeCode128Modules } from '../pickup.js'

export type Provider = 'cainiao' | 'pdd'
type Identity = { kind: Provider; type: 'barcode'; content: string; expireAt: number }

// The inline and expanded views share this one short-lived value. Never put it in AppState.
export function usePickupIdentity(provider: Provider, enabled: boolean, session: AbortSignal) {
  const [identity, setIdentity] = useState<Identity | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useLayoutEffect(() => {
    let timer: number | undefined
    let request: AbortController | undefined
    const clear = () => {
      window.clearTimeout(timer)
      request?.abort()
      request = undefined
      setIdentity(null)
      setError('')
    }
    const load = async () => {
      clear()
      if (!enabled || session.aborted || document.hidden) return
      const controller = request = new AbortController()
      const current = () => !controller.signal.aborted && !session.aborted
      try {
        const { identity: code } = await api<{identity: Identity}>(
          `/api/campus/pickup/identity?provider=${provider}`, undefined, controller.signal,
        )
        if (!current()) return
        const ttl = code?.expireAt - Date.now()
        if (code?.kind !== provider || code.type !== 'barcode' || !Number.isFinite(ttl) || ttl < 1000
            || typeof code.content !== 'string' || !encodeCode128Modules(code.content).length) {
          throw new Error('身份码暂不可用，请重新获取')
        }
        setIdentity(code)
        timer = window.setTimeout(load, Math.min(ttl, 2147483647))
      } catch (err) {
        if (!current()) return
        setError(err instanceof ApiError && err.status === 409 ? '账号已切换，请重新获取'
          : err instanceof Error ? err.message : '暂时无法获取身份码')
      }
    }
    const resume = () => { if (!request) void load() }
    const visibility = () => { if (document.hidden) clear(); else void load() }
    clear()
    if (!enabled || session.aborted) return
    void load()
    session.addEventListener('abort', clear)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', clear)
    window.addEventListener('pageshow', resume)
    return () => {
      session.removeEventListener('abort', clear)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', clear)
      window.removeEventListener('pageshow', resume)
      clear()
    }
  }, [provider, enabled, session, attempt])
  const code = enabled && !session.aborted && identity?.kind === provider && identity.expireAt > Date.now()
    ? identity.content : ''
  return { code, error, refresh: () => setAttempt(n => n + 1) }
}
