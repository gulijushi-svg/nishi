import { common } from '@kit.AbilityKit'
import { util } from '@kit.ArkTS'
import { asset } from '@kit.AssetStoreKit'
import { BusinessError } from '@kit.BasicServicesKit'
import { rcp } from '@kit.RemoteCommunicationKit'
import { scanBarcode, scanCore } from '@kit.ScanKit'
import {
  ELECTRICITY_DEFAULT_BASE, ELECTRICITY_SERVLET_PATH, ElectricityHttpReply, ElectricityHttpRequest, ElectricityWire
} from './ElectricityClient'
import { ServiceHttpReply, ServiceHttpRequest, ServiceWire, WaterClient } from './WaterWashClient'

let nativeDemoKnown: boolean = false
let nativeDemoEnabled: boolean = false
let nativeDemoSynced: boolean = false
let scanningCode: boolean = false

export function setNativeDemoMode(enabled: boolean): void {
  const storage = AppStorage.get<boolean>('nishiDemoMode') === true
  nativeDemoKnown = true
  nativeDemoEnabled = enabled
  nativeDemoSynced = storage === enabled
}

function isNativeDemoMode(): boolean {
  const storage = AppStorage.get<boolean>('nishiDemoMode') === true
  if (!nativeDemoKnown) return storage
  if (storage === nativeDemoEnabled) {
    nativeDemoSynced = true
    return nativeDemoEnabled
  }
  return nativeDemoSynced ? storage : nativeDemoEnabled
}

async function request(input: ServiceHttpRequest | ElectricityHttpRequest): Promise<ServiceHttpReply> {
  if (isNativeDemoMode()) throw new Error('DEMO_MODE')
  const url: string = input.url
  if (!url.startsWith(WaterClient.DEFAULT_GATEWAY + '/') && !url.startsWith('https://userapi.qiekj.com/') &&
    url !== ELECTRICITY_DEFAULT_BASE + ELECTRICITY_SERVLET_PATH) throw new Error('INVALID_SERVICE')
  const config: rcp.Configuration = {
    transfer: { autoRedirect: false, timeout: { connectMs: 15000, transferMs: 25000 } },
    security: { remoteValidation: 'system' }
  }
  const headers: rcp.RequestHeaders = { 'Cache-Control': 'no-store' }
  Object.keys(input.headers).forEach((key: string) => { headers[key] = input.headers[key] })
  const session: rcp.Session = rcp.createSession({ requestConfiguration: config })
  try {
    const req: rcp.Request = input.method === 'POST' ? new rcp.Request(url, 'POST', headers, input.body) :
      new rcp.Request(url, 'GET', headers)
    const response = await session.fetch(req)
    const body = response.body
    if (body !== undefined && body.byteLength > 2097152) throw new Error('OVERSIZED')
    if (url.startsWith(WaterClient.DEFAULT_GATEWAY + '/captcha/')) {
      if (!body || body.byteLength < 4 || body.byteLength > 262144) throw new Error('INVALID_IMAGE')
      const bytes = new Uint8Array(body)
      let mime: string = ''
      if (bytes[0] === 0x89 && bytes[1] === 0x50) mime = 'png'
      else if (bytes[0] === 0xff && bytes[1] === 0xd8) mime = 'jpeg'
      else if (bytes[0] === 0x47 && bytes[1] === 0x49) mime = 'gif'
      if (mime === '') throw new Error('INVALID_IMAGE')
      return new ServiceHttpReply(response.statusCode,
        'data:image/' + mime + ';base64,' + new util.Base64Helper().encodeToStringSync(bytes))
    }
    return new ServiceHttpReply(response.statusCode, response.toString() ?? '')
  } finally {
    try { session.close() } catch {}
  }
}

export class CampusHttps implements ServiceWire {
  async send(input: ServiceHttpRequest): Promise<ServiceHttpReply> {
    return request(input)
  }
}

export class ElectricityHttps implements ElectricityWire {
  async send(input: ElectricityHttpRequest): Promise<ElectricityHttpReply> {
    const reply = await request(input)
    return new ElectricityHttpReply(reply.status, reply.body)
  }
}

function attrs(kind: string): asset.AssetMap {
  const query: asset.AssetMap = new Map<asset.Tag, asset.Value>()
  query.set(asset.Tag.ALIAS, new util.TextEncoder().encodeInto('nishi.campus.v1.' + kind))
  return query
}

export async function readCampusRecord(kind: string): Promise<string> {
  const query = attrs(kind)
  query.set(asset.Tag.RETURN_TYPE, asset.ReturnType.ALL)
  query.set(asset.Tag.RETURN_LIMIT, 1)
  try {
    const matches = await asset.query(query)
    const bytes = matches[0]?.get(asset.Tag.SECRET)
    if (!(bytes instanceof Uint8Array)) return ''
    try { return util.TextDecoder.create('utf-8').decodeToString(bytes) } finally { bytes.fill(0) }
  } catch (error) {
    if ((error as BusinessError).code === 24000002) return ''
    throw new Error('SECURE_STORE_UNAVAILABLE')
  }
}

export async function saveCampusRecord(kind: string, record: string): Promise<void> {
  const query = attrs(kind)
  if (!record) {
    try { await asset.remove(query) } catch (error) {
      if ((error as BusinessError).code !== 24000002) throw new Error('SECURE_STORE_UNAVAILABLE')
    }
    return
  }
  const bytes = new util.TextEncoder().encodeInto(record)
  try {
    if (bytes.length > 1024) throw new Error('SECURE_STORE_TOO_LARGE')
    query.set(asset.Tag.SECRET, bytes)
    query.set(asset.Tag.ACCESSIBILITY, asset.Accessibility.DEVICE_FIRST_UNLOCKED)
    query.set(asset.Tag.SYNC_TYPE, asset.SyncType.NEVER)
    query.set(asset.Tag.CONFLICT_RESOLUTION, asset.ConflictResolution.OVERWRITE)
    await asset.add(query)
  } catch (error) {
    const message = (error as Error)?.message ?? ''
    if (message.startsWith('SECURE_STORE_')) throw error as Error
    throw new Error('SECURE_STORE_UNAVAILABLE')
  } finally {
    bytes.fill(0)
    query.delete(asset.Tag.SECRET)
  }
}

export async function scanServiceCode(context: common.Context | undefined): Promise<string> {
  if (!context) throw new Error('NO_CONTEXT')
  if (scanningCode) throw new Error('SCAN_IN_PROGRESS')
  scanningCode = true
  try {
    const result = await scanBarcode.startScanForResult(context, {
      scanTypes: [scanCore.ScanType.QR_CODE], enableAlbum: true, enableMultiMode: false
    })
    return (result?.originalValue ?? '').trim()
  } catch (error) {
    if ((error as BusinessError)?.code === 1000500002) throw new Error('SCAN_CANCELLED')
    throw error as Error
  } finally {
    scanningCode = false
  }
}
