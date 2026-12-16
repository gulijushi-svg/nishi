import { util } from '@kit.ArkTS'
import { asset } from '@kit.AssetStoreKit'
import { BusinessError } from '@kit.BasicServicesKit'
import { cryptoFramework } from '@kit.CryptoArchitectureKit'
import { rcp } from '@kit.RemoteCommunicationKit'
import {
  MemoryPocketSessionStore, POCKET_MAX_BODY, PocketClient, PocketHttpRequest, PocketHttpReply, PocketSigner,
  PocketWire, pocketCanSend, pocketMessage, pocketXSignWithIv
} from './PocketProtocol'

class PocketHttps implements PocketWire {
  async send(request: PocketHttpRequest): Promise<PocketHttpReply> {
    if (AppStorage.get<boolean>('nishiDemoMode') || !pocketCanSend(request)) throw new Error('PU_REQUEST')
    const policy: rcp.Configuration = {
      transfer: { autoRedirect: false, timeout: { connectMs: 15000, transferMs: 25000 } },
      security: { remoteValidation: 'system' }
    }
    let session: rcp.Session | undefined
    try {
      session = rcp.createSession({ requestConfiguration: policy })
      const headers: rcp.RequestHeaders = { 'accept': 'application/json', 'cache-control': 'no-store' }
      Object.keys(request.headers).forEach((name: string) => { headers[name] = request.headers[name] })
      const input: rcp.Request = request.method === 'POST' ?
        new rcp.Request(request.url, 'POST', headers, request.body) : new rcp.Request(request.url, 'GET', headers)
      const response: rcp.Response = await session.fetch(input)
      if ((response.body?.byteLength ?? 0) > POCKET_MAX_BODY) throw new Error('PU_SIZE')
      return new PocketHttpReply(response.statusCode, response.toString() ?? '')
    } catch {
      throw new Error('PU_NETWORK')
    } finally {
      try { session?.close() } catch { /* Preserve the request outcome. */ }
    }
  }
}

class NativePocketSigner implements PocketSigner {
  async fresh(): Promise<string> {
    try {
      if (canIUse('SystemCapability.Security.CryptoFramework.Rand')) {
        const iv: cryptoFramework.DataBlob = await cryptoFramework.createRandom().generateRandom(16)
        return pocketXSignWithIv(Math.floor(Date.now() / 1000), util.generateRandomUUID().toLowerCase(), Array.from(iv.data))
      }
    } catch {
      throw pocketMessage('设备暂时无法使用安全随机数，请稍后再试')
    }
    throw pocketMessage('这台设备不支持安全随机数')
  }
}

function key(): asset.AssetMap {
  const map: asset.AssetMap = new Map<asset.Tag, asset.Value>()
  map.set(asset.Tag.ALIAS, new util.TextEncoder().encodeInto('nishi.pocket.session.v1'))
  return map
}

function missing(error: BusinessError): boolean {
  return error?.code === 24000002
}

// Serialize restore, login and logout so a delayed disk read cannot undo a logout.
let current: PocketClient | undefined = undefined
let pending: Promise<void> = Promise.resolve()

function publish(client: PocketClient): void {
  current = client
  const snapshot = client.snapshot()
  AppStorage.setOrCreate<string>('nishiPocketDisplayName', snapshot.loggedIn ? snapshot.realname || snapshot.userName || 'PU 同学' : '')
}

export function newPocketClient(): PocketClient {
  return new PocketClient(new PocketHttps(), new NativePocketSigner())
}

async function loadSession(): Promise<void> {
  if (current !== undefined) return
  const query: asset.AssetMap = key()
  query.set(asset.Tag.RETURN_TYPE, asset.ReturnType.ALL)
  query.set(asset.Tag.RETURN_LIMIT, 1)
  const store = new MemoryPocketSessionStore()
  try {
    const rows: asset.AssetMap[] = await asset.query(query)
    const data: asset.Value | undefined = rows[0]?.get(asset.Tag.SECRET)
    if (data instanceof Uint8Array) {
      try { store.save(util.TextDecoder.create('utf-8').decodeToString(data)) } finally { data.fill(0) }
    }
  } catch (error) {
    if (!missing(error as BusinessError)) throw pocketMessage('暂时无法读取本机的 PU 口袋登录状态，请重试')
  }
  publish(new PocketClient(new PocketHttps(), new NativePocketSigner(), store))
}

export async function restorePocket(): Promise<PocketClient> {
  if (AppStorage.get<boolean>('nishiDemoMode')) return newPocketClient()
  pending = pending.catch(() => {}).then(loadSession)
  await pending
  return current ?? newPocketClient()
}

/** Keep only PU's own app session, never the password, SMS code or web credentials. */
export function activatePocket(client: PocketClient): Promise<void> {
  pending = pending.catch(() => {}).then(async () => {
    if (AppStorage.get<boolean>('nishiDemoMode') || !client.snapshot().loggedIn) throw pocketMessage('登录未完成，请重试')
    const bytes: Uint8Array = new util.TextEncoder().encodeInto(client.serializedSession())
    try {
      if (bytes.length > 1024) throw new Error('PU_SIZE')
      const item: asset.AssetMap = key()
      item.set(asset.Tag.SECRET, bytes)
      item.set(asset.Tag.ACCESSIBILITY, asset.Accessibility.DEVICE_FIRST_UNLOCKED)
      item.set(asset.Tag.SYNC_TYPE, asset.SyncType.NEVER)
      item.set(asset.Tag.CONFLICT_RESOLUTION, asset.ConflictResolution.OVERWRITE)
      await asset.add(item)
    } catch {
      throw pocketMessage('登录成功，但无法安全保存登录状态。请检查系统安全存储后重试。')
    } finally { bytes.fill(0) }
    publish(client)
  })
  return pending
}

export function logoutPocket(client: PocketClient): Promise<void> {
  pending = pending.catch(() => {}).then(async () => {
    if (current !== client) return
    try {
      await asset.remove(key())
    } catch (error) {
      if (!missing(error as BusinessError)) throw pocketMessage('无法清除本机的 PU 口袋登录状态，请重试')
    }
    client.logout()
    publish(newPocketClient())
  })
  return pending
}
