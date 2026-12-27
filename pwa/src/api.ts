import {
  handleDirectServiceApi, isDirectServicePath, withLocalServiceAccounts,
} from './directClients'
import type { AccountsSummary } from './types'

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly extra?: Record<string, unknown>) {
    super(message)
  }
}

let lastServerAccounts: AccountsSummary | undefined
let pickupRevision = 0
const PICKUP_CHANGE = 'nishi.pwa.pickup.change'
const disconnected = { taobao: { connected: false } }

// The SMS endpoint also calls its list of pending choices "accounts".
// Only actual session summaries may update the shared service cache.
export function isAccountSummary(value: unknown): value is AccountsSummary {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const a = value as Partial<AccountsSummary>
  return typeof a.teaching?.connected === 'boolean'
    && typeof a.xuexitong?.connected === 'boolean' && typeof a.water?.connected === 'boolean'
}

function isPickupApi(path: string) {
  return path.startsWith('/api/pickup/')
}

function announcePickupChange(connected: boolean) {
  pickupRevision++
  // Notify other tabs using only a one-time marker. Expiry must not trigger
  // another bootstrap + failing sync loop between open tabs.
  try {
    const marker = (connected ? 'login:' : 'reset:') + crypto.randomUUID()
    localStorage.setItem(PICKUP_CHANGE, marker)
  } catch { /* storage unavailable */ }
}

export function watchPickupSession(onChange: (pickup: AccountsSummary['pickup']) => void) {
  const reset = () => {
    pickupRevision++
    if (lastServerAccounts) lastServerAccounts = { ...lastServerAccounts, pickup: disconnected }
    onChange(disconnected)
  }
  const refresh = () => {
    reset()
    api<{ accounts: AccountsSummary }>('/api/bootstrap')
      .then(res => onChange(res.accounts.pickup))
      .catch(() => { /* stay signed out while offline */ })
  }
  const storage = (event: StorageEvent) => {
    if (event.key === null) reset()
    if (event.key !== PICKUP_CHANGE) return
    if (event.newValue?.startsWith('login:')) refresh()
    else reset()
  }
  const shown = (event: PageTransitionEvent) => { if (event.persisted) refresh() }
  window.addEventListener('storage', storage)
  window.addEventListener('pageshow', shown)
  window.addEventListener('nishi:pickup-expired', reset)
  return () => {
    window.removeEventListener('storage', storage)
    window.removeEventListener('pageshow', shown)
    window.removeEventListener('nishi:pickup-expired', reset)
  }
}

export async function api<T = Record<string, unknown>>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  // 企鹅洗衣与 PU 口袋：官方接口支持 CORS，直接由当前设备浏览器直连，绕开服务器境外 IP 封锁。
  if (isDirectServicePath(path)) {
    try {
      const result = (await handleDirectServiceApi(path, (body ?? {}) as Record<string, unknown>)) as Record<string, unknown>
      result.accounts = withLocalServiceAccounts(lastServerAccounts && { ...lastServerAccounts })
      return result as T
    } catch (err) {
      const status = (err as { status?: number })?.status
      if (status === 401 && lastServerAccounts) {
        if (path.startsWith('/api/wash/')) lastServerAccounts = { ...lastServerAccounts, wash: { connected: false } }
        if (path.startsWith('/api/pocket/')) lastServerAccounts = { ...lastServerAccounts, pocket: { connected: false } }
      }
      throw err
    }
  }

  const revision = pickupRevision
  const pickupRequest = path.startsWith('/api/pickup/taobao/')
  const anyPickupRequest = isPickupApi(path)
  let res: Response
  try {
    res = await fetch(path, {
      signal,
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err
    throw new Error('网络暂不可用，已保持离线缓存模式')
  }
  const ctype = res.headers.get('content-type') || ''
  if (!ctype.includes('application/json')) {
    throw new Error('未连接到泥石同源后端服务，请通过 npm start 启动')
  }
  const data = await res.json()
  if (anyPickupRequest && revision !== pickupRevision) {
    throw new ApiError('快递账号已更换，请重试', 409)
  }
  if (!res.ok || data?.ok === false) {
    if (pickupRequest && res.status === 401 && lastServerAccounts?.pickup?.taobao?.connected) {
      window.dispatchEvent(new Event('nishi:pickup-expired'))
      announcePickupChange(false)
    }
    // Structured session expiry for secondary pickup platforms: drop just that platform's session cache.
    if (!pickupRequest && anyPickupRequest && res.status === 401) {
      if (lastServerAccounts?.pickup) {
        const next = { ...lastServerAccounts.pickup }
        if (path.startsWith('/api/pickup/sf/') && next.sf) next.sf = { connected: false }
        if (path.startsWith('/api/pickup/pdd/') && next.pdd) next.pdd = { connected: false }
        lastServerAccounts = { ...lastServerAccounts, pickup: next }
      }
    }
    throw new ApiError(
      String(data?.error || `请求失败（HTTP ${res.status}）`),
      res.status,
      data?.code ? String(data.code) : undefined,
      data && typeof data === 'object' ? data as Record<string, unknown> : undefined,
    )
  }
  if (!data?.needsAccountSelect && isAccountSummary(data?.accounts)) {
    // An earlier bootstrap/keepalive must not undo a later logout.
    if (revision !== pickupRevision) data.accounts.pickup = lastServerAccounts?.pickup ?? disconnected
    if (pickupRequest && (path.endsWith('/logout') || data.accounts.pickup?.taobao?.connected === true)) {
      announcePickupChange(data.accounts.pickup?.taobao?.connected === true)
    }
    lastServerAccounts = withLocalServiceAccounts({ ...data.accounts })
    data.accounts = lastServerAccounts
  }
  return data as T
}
