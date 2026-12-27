import {
  handleDirectServiceApi, isDirectServicePath, withLocalServiceAccounts,
} from './directClients'

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

let lastServerAccounts: Record<string, unknown> | undefined

export async function api<T = Record<string, unknown>>(path: string, body?: unknown): Promise<T> {
  // 企鹅洗衣与 PU 口袋：官方接口支持 CORS，直接由当前设备浏览器直连，绕开服务器境外 IP 封锁。
  if (isDirectServicePath(path)) {
    const result = (await handleDirectServiceApi(path, (body ?? {}) as Record<string, unknown>)) as Record<string, unknown>
    result.accounts = withLocalServiceAccounts(lastServerAccounts)
    return result as T
  }

  let res: Response
  try {
    res = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error('网络暂不可用，已保持离线缓存模式')
  }
  const ctype = res.headers.get('content-type') || ''
  if (!ctype.includes('application/json')) {
    throw new Error('未连接到泥石同源后端服务，请通过 npm start 启动')
  }
  const data = await res.json()
  if (!res.ok || data?.ok === false) {
    throw new ApiError(String(data?.error || `请求失败（HTTP ${res.status}）`), res.status)
  }
  if (data?.accounts) {
    lastServerAccounts = withLocalServiceAccounts(data.accounts)
    data.accounts = lastServerAccounts
  }
  return data as T
}
