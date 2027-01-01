import {
  getWashSession, handleDirectServiceApi, isDirectServicePath, withLocalServiceAccounts,
} from './directClients'
import type { AccountsSummary } from './types'

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly extra?: Record<string, unknown>) {
    super(message)
  }
}

let lastServerAccounts: AccountsSummary | undefined
let pickupRevision = 0
let teachingRevision = 0
const PICKUP_CHANGE = 'nishi.pwa.pickup.change'
const SERVICE_ACCOUNTS_EVENT = 'nishi:service-accounts'
const disconnected = { taobao: { connected: false } }
type PickupListener = (pickup: AccountsSummary['pickup']) => void
const pickupListeners = new Set<PickupListener>()

// The SMS endpoint also calls its list of pending choices "accounts".
// Only actual session summaries may update the shared service cache.
export function isAccountSummary(value: unknown): value is AccountsSummary {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const a = value as Partial<AccountsSummary>
  return typeof a.teaching?.connected === 'boolean'
    && typeof a.xuexitong?.connected === 'boolean' && typeof a.water?.connected === 'boolean'
}

function isPickupApi(path: string) {
  return path.startsWith('/api/pickup/') || path.startsWith('/api/campus/pickup/')
}

function currentServiceAccounts(): AccountsSummary {
  const base: AccountsSummary = lastServerAccounts ? { ...lastServerAccounts } : {
    teaching: { connected: false }, xuexitong: { connected: false }, water: { connected: false },
    wash: { connected: false }, pocket: { connected: false }, pickup: disconnected,
  }
  return withLocalServiceAccounts({ ...base }) as AccountsSummary
}

// CustomEvent detail is a complete AccountsSummary (server cache + local wash/pocket sessions).
// Listeners in App.tsx should simply call setAccounts(event.detail).
function notifyServiceAccounts() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(SERVICE_ACCOUNTS_EVENT, { detail: currentServiceAccounts() }))
}

function notifyPickupListeners() {
  const pickup = lastServerAccounts?.pickup ?? disconnected
  for (const listener of pickupListeners) {
    try { listener(pickup) } catch { /* isolate listener failures */ }
  }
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
  pickupListeners.add(onChange)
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
    pickupListeners.delete(onChange)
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
      const prevWater = lastServerAccounts?.water?.connected === true
      const prevWash = lastServerAccounts?.wash?.connected === true
      const prevPocket = lastServerAccounts?.pocket?.connected === true
      const merged = withLocalServiceAccounts(lastServerAccounts && { ...lastServerAccounts })
      if (lastServerAccounts) lastServerAccounts = merged
      result.accounts = merged
      if (path.startsWith('/api/wash/') || path.startsWith('/api/pocket/')) {
        const changed = (merged.water?.connected === true) !== prevWater
          || (merged.wash?.connected === true) !== prevWash
          || (merged.pocket?.connected === true) !== prevPocket
        if (changed) {
          if (!lastServerAccounts) lastServerAccounts = merged
          notifyServiceAccounts()
        }
      }
      return result as T
    } catch (err) {
      const status = (err as { status?: number })?.status
      if (status === 401 && lastServerAccounts) {
        const failedWashToken = (err as { washToken?: string })?.washToken
        const currentWashToken = getWashSession()?.token
        const staleWash401 = Boolean(failedWashToken && currentWashToken && failedWashToken !== currentWashToken)
        let changed = false
        if (path.startsWith('/api/wash/') && !staleWash401) {
          lastServerAccounts = { ...lastServerAccounts, wash: { connected: false } }
          changed = true
        }
        if (path.startsWith('/api/pocket/')) {
          lastServerAccounts = { ...lastServerAccounts, pocket: { connected: false } }
          changed = true
        }
        if (changed) notifyServiceAccounts()
      }
      throw err
    }
  }

  const revision = pickupRevision
  const teachingAtStart = teachingRevision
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
  // Many service responses contain a snapshot of every account. Do not let
  // an old snapshot revive a teaching session after a logout or switch.
  const teachingChange = path === '/api/teaching/login' || path === '/api/teaching/logout'
  const staleTeaching = teachingAtStart !== teachingRevision && !teachingChange
  if (staleTeaching && isAccountSummary(data?.accounts)) {
    data.accounts.teaching = lastServerAccounts?.teaching ?? { connected: false }
  }
  if (!res.ok || data?.ok === false) {
    if (path.startsWith('/api/water/') && res.status === 401) {
      const serverWater = data?.accounts?.water
      const water = serverWater && typeof serverWater.connected === 'boolean'
        ? serverWater
        : { connected: false }
      lastServerAccounts = lastServerAccounts
        ? { ...lastServerAccounts, water }
        : {
            teaching: { connected: false }, xuexitong: { connected: false }, wash: { connected: false },
            pocket: { connected: false }, water, pickup: disconnected,
          }
      notifyServiceAccounts()
    }
    // Structured session expiry for secondary pickup platforms: update only that platform's session cache.
    if (!pickupRequest && anyPickupRequest && res.status === 401) {
      if (isAccountSummary(data?.accounts)) {
        lastServerAccounts = {
          ...data.accounts,
          pickup: { ...(lastServerAccounts?.pickup || {}), ...(data.accounts.pickup || {}) },
        }
      } else if (lastServerAccounts?.pickup) {
        const next = { ...lastServerAccounts.pickup }
        if (path === '/api/campus/pickup/identity?provider=cainiao') next.taobao = { connected: false }
        if (path === '/api/campus/pickup/identity?provider=pdd') next.pdd = { connected: false }
        if (path.startsWith('/api/pickup/sf/')) {
          const serverSf = data?.accounts?.pickup?.sf
          if (serverSf && typeof serverSf.connected === 'boolean') next.sf = serverSf
        }
        if (path.startsWith('/api/pickup/pdd/')) {
          const serverPdd = data?.accounts?.pickup?.pdd
          next.pdd = serverPdd && typeof serverPdd.connected === 'boolean' ? serverPdd : { connected: false }
        }
        lastServerAccounts = { ...lastServerAccounts, pickup: next }
      }
      notifyPickupListeners()
    }
    if (pickupRequest && res.status === 401) {
      if (isAccountSummary(data?.accounts)) {
        lastServerAccounts = {
          ...(lastServerAccounts || {} as AccountsSummary),
          ...data.accounts,
          pickup: { ...(lastServerAccounts?.pickup || {}), ...(data.accounts.pickup || {}) },
        }
        notifyPickupListeners()
      }
      const isStoredSessionEndpoint = path.includes('/api/pickup/taobao/packages')
        || path.includes('/api/pickup/taobao/identity')
        || path.includes('/api/pickup/taobao/detail')
        || path.includes('/api/pickup/taobao/search')
      const serverTaobao = data?.accounts?.pickup?.taobao
      const taobaoDisconnected = serverTaobao
        ? serverTaobao.connected === false
        : Boolean(lastServerAccounts?.pickup?.taobao?.connected)
      if (isStoredSessionEndpoint && taobaoDisconnected) {
        window.dispatchEvent(new Event('nishi:pickup-expired'))
        announcePickupChange(false)
      }
    }
    throw new ApiError(
      String(data?.error || `请求失败（HTTP ${res.status}）`),
      res.status,
      data?.code ? String(data.code) : undefined,
      data && typeof data === 'object' ? data as Record<string, unknown> : undefined,
    )
  }
  if (teachingChange && isAccountSummary(data?.accounts)) teachingRevision++
  if (!staleTeaching && path === '/api/teaching/keepalive' && data?.alive === false) {
    teachingRevision++
    if (lastServerAccounts) lastServerAccounts = { ...lastServerAccounts, teaching: { connected: false } }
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
