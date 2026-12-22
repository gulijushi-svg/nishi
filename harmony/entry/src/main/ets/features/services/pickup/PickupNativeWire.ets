import { common } from '@kit.AbilityKit'
import { util } from '@kit.ArkTS'
import { relationalStore } from '@kit.ArkData'
import { fileIo, picker } from '@kit.CoreFileKit'
import { cryptoFramework } from '@kit.CryptoArchitectureKit'
import { image } from '@kit.ImageKit'
import { rcp } from '@kit.RemoteCommunicationKit'
import { generateBarcode, scanCore } from '@kit.ScanKit'
import {
  PickupCredential, PickupCrypto, PickupHttpReply, PickupHttpRequest, PickupPlatformError,
  PickupWire, asJsonObj, jsonNum, jsonObj, jsonStr, parseJsonObject
} from './PickupModels'

const MAX_PICKUP_BODY: number = 4194304
const ALLOWED_PICKUP_HOSTS: string[] = [
  'mcs-mimp-web.sf-express.com',
  'ant.yshoufa.com',
  'login.m.taobao.com',
  'login.taobao.com',
  'passport.taobao.com',
  'h5api.m.taobao.com',
  'h5.m.taobao.com',
  'pages-fast.m.taobao.com',
  'www.taobao.com',
  'm.taobao.com',
  'page.cainiao.com',
  'www.cainiao.com',
  'mobile.yangkeduo.com',
  'api.pinduoduo.com',
  'mdkd.pinduoduo.com',
  'm.pinduoduo.net',
  'www.pinduoduo.com',
  'mobile.pinduoduo.com'
]

function isAllowedPickupUrl(raw: string): boolean {
  if (raw.indexOf('\\') >= 0) return false
  const m = raw.match(/^https:\/\/([^\/?#:@]+)(?::443)?(?:[\/?#]|$)/i)
  if (m === null || m[1] === undefined) return false
  const host: string = m[1].toLowerCase()
  if (ALLOWED_PICKUP_HOSTS.indexOf(host) >= 0) return true
  return host.endsWith('.taobao.com') || host.endsWith('.cainiao.com')
}

function platformFromUrl(raw: string): string {
  if (raw.indexOf('sf-express.com') >= 0 || raw.indexOf('yshoufa.com') >= 0) return 'sf'
  if (raw.indexOf('pinduoduo.') >= 0 || raw.indexOf('yangkeduo.') >= 0) return 'pdd'
  return 'taobao'
}

export class PickupHttps implements PickupWire {
  async send(request: PickupHttpRequest): Promise<PickupHttpReply> {
    if (!isAllowedPickupUrl(request.url)) {
      throw new PickupPlatformError('parse_failed', platformFromUrl(request.url), '已阻止非官方快递请求')
    }
    const policy: rcp.Configuration = {
      transfer: { autoRedirect: false, timeout: { connectMs: 15000, transferMs: 25000 } },
      security: { remoteValidation: 'system' }
    }
    let session: rcp.Session | undefined = undefined
    try {
      session = rcp.createSession({ requestConfiguration: policy })
      const headers: rcp.RequestHeaders = { 'Cache-Control': 'no-store' }
      const keys: string[] = Object.keys(request.headers)
      for (let i: number = 0; i < keys.length; i++) {
        headers[keys[i]] = request.headers[keys[i]]
      }
      const method: rcp.HttpMethod = request.method === 'POST' ? 'POST' : 'GET'
      const input: rcp.Request = method === 'POST'
        ? new rcp.Request(request.url, method, headers, request.body)
        : new rcp.Request(request.url, method, headers)
      const response: rcp.Response = await session.fetch(input)
      if (response.body !== undefined && response.body.byteLength > MAX_PICKUP_BODY) {
        throw new PickupPlatformError('parse_failed', platformFromUrl(request.url), '平台响应过大')
      }
      const body: string = response.toString() ?? ''
      const setCookies: string[] = []
      let location: string = ''
      const all: rcp.ResponseHeaders | undefined = response.headers
      if (all !== undefined) {
        const hKeys: string[] = Object.keys(all)
        for (let i: number = 0; i < hKeys.length; i++) {
          const name: string = hKeys[i]
          const value: string | string[] | undefined = all[name]
          if (value === undefined) continue
          const lower: string = name.toLowerCase()
          if (lower === 'set-cookie') {
            if (Array.isArray(value)) {
              for (let j: number = 0; j < value.length; j++) setCookies.push(value[j])
            } else {
              setCookies.push(value)
            }
          } else if (lower === 'location') {
            if (Array.isArray(value) && value.length === 1) location = value[0]
            else if (typeof value === 'string') location = value
          }
        }
      }
      const cookies: rcp.ResponseCookie[] | undefined = response.cookies
      if (cookies !== undefined && cookies.length > 0) {
        for (let i: number = 0; i < cookies.length; i++) {
          const c: rcp.ResponseCookie = cookies[i]
          let line: string = c.name + '=' + (c.value ?? '')
          if (c.domain !== undefined) line += '; Domain=' + c.domain
          if (c.path !== undefined) line += '; Path=' + c.path
          if (c.expires !== undefined) line += '; Expires=' + c.expires
          if (c.maxAge !== undefined) line += '; Max-Age=' + c.maxAge.toString()
          if (c.httpOnly === true) line += '; HttpOnly'
          if (c.isSecure === true) line += '; Secure'
          setCookies.push(line)
        }
      }
      return new PickupHttpReply(response.statusCode, body, setCookies, location)
    } catch (err) {
      if (err instanceof PickupPlatformError) throw err
      throw new PickupPlatformError('network', platformFromUrl(request.url), '网络连接失败，请稍后重试')
    } finally {
      if (session !== undefined) {
        try { session.close() } catch { /* ignore */ }
      }
    }
  }
}

function derEncode(tag: number, body: number[]): number[] {
  if (body.length < 128) return [tag, body.length].concat(body)
  if (body.length < 256) return [tag, 129, body.length].concat(body)
  return [tag, 130, (body.length >> 8) & 255, body.length & 255].concat(body)
}

function derInteger(bytes: Uint8Array): number[] {
  const body: number[] = Array.from(bytes)
  while (body.length > 1 && body[0] === 0) body.shift()
  if ((body[0] & 128) !== 0) body.unshift(0)
  return derEncode(2, body)
}

function hexToUint8(hex: string): Uint8Array {
  let clean: string = hex.trim()
  if (clean.length % 2 !== 0) clean = '0' + clean
  if (clean.startsWith('00') && clean.length > 512) clean = clean.slice(2)
  const len: number = clean.length / 2
  const out: Uint8Array = new Uint8Array(len)
  for (let i: number = 0; i < len; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) & 0xff
  }
  return out
}

export class PickupNativeCrypto implements PickupCrypto {
  async rsaEncryptBase64(plain: string, modulusHex: string): Promise<string> {
    const n: Uint8Array = hexToUint8(modulusHex)
    const e: Uint8Array = new Uint8Array([0x01, 0x00, 0x01])
    const pub: number[] = derEncode(48, derInteger(n).concat(derInteger(e)))
    const algo: number[] = [48, 13, 6, 9, 42, 134, 72, 134, 247, 13, 1, 1, 1, 5, 0]
    const spki: number[] = derEncode(48, algo.concat(derEncode(3, [0].concat(pub))))
    const input: Uint8Array = new util.TextEncoder().encodeInto(plain)
    try {
      const pair: cryptoFramework.KeyPair = await cryptoFramework.createAsyKeyGenerator('RSA2048')
        .convertKey({ data: new Uint8Array(spki) }, null)
      const cipher: cryptoFramework.Cipher = cryptoFramework.createCipher('RSA2048|PKCS1')
      await cipher.init(cryptoFramework.CryptoMode.ENCRYPT_MODE, pair.pubKey, null)
      const enc: cryptoFramework.DataBlob = await cipher.doFinal({ data: input })
      return new util.Base64Helper().encodeToStringSync(enc.data)
    } finally {
      input.fill(0)
    }
  }

  async aesCbcEncryptBase64(plain: string, keyBytes: Uint8Array, ivBytes: Uint8Array): Promise<string> {
    const input: Uint8Array = new util.TextEncoder().encodeInto(plain)
    try {
      const symKey: cryptoFramework.SymKey = await cryptoFramework.createSymKeyGenerator('AES128')
        .convertKey({ data: keyBytes })
      const cipher: cryptoFramework.Cipher = cryptoFramework.createCipher('AES128|CBC|PKCS7')
      const iv: cryptoFramework.IvParamsSpec = { algName: 'IvParamsSpec', iv: { data: ivBytes } }
      await cipher.init(cryptoFramework.CryptoMode.ENCRYPT_MODE, symKey, iv)
      const enc: cryptoFramework.DataBlob = await cipher.doFinal({ data: input })
      return new util.Base64Helper().encodeToStringSync(enc.data)
    } finally {
      input.fill(0)
    }
  }

  async aesCbcDecryptBase64(b64: string, keyBytes: Uint8Array, ivBytes: Uint8Array): Promise<string> {
    const helper: util.Base64Helper = new util.Base64Helper()
    const raw: Uint8Array = helper.decodeSync(b64)
    const symKey: cryptoFramework.SymKey = await cryptoFramework.createSymKeyGenerator('AES128')
      .convertKey({ data: keyBytes })
    const cipher: cryptoFramework.Cipher = cryptoFramework.createCipher('AES128|CBC|PKCS7')
    const iv: cryptoFramework.IvParamsSpec = { algName: 'IvParamsSpec', iv: { data: ivBytes } }
    await cipher.init(cryptoFramework.CryptoMode.DECRYPT_MODE, symKey, iv)
    const dec: cryptoFramework.DataBlob = await cipher.doFinal({ data: raw })
    return util.TextDecoder.create('utf-8').decodeToString(dec.data)
  }

  async aesEcbDecryptBase64(b64: string, keyBytes: Uint8Array): Promise<string> {
    const helper: util.Base64Helper = new util.Base64Helper()
    const raw: Uint8Array = helper.decodeSync(b64)
    const symKey: cryptoFramework.SymKey = await cryptoFramework.createSymKeyGenerator('AES128')
      .convertKey({ data: keyBytes })
    const cipher: cryptoFramework.Cipher = cryptoFramework.createCipher('AES128|ECB|PKCS7')
    await cipher.init(cryptoFramework.CryptoMode.DECRYPT_MODE, symKey, null)
    const dec: cryptoFramework.DataBlob = await cipher.doFinal({ data: raw })
    return util.TextDecoder.create('utf-8').decodeToString(dec.data)
  }

  async randomBytes(count: number): Promise<Uint8Array> {
    const blob: cryptoFramework.DataBlob = await cryptoFramework.createRandom().generateRandom(count)
    return blob.data
  }
}

export class PickupDbSnapshot {
  credentials: Record<string, PickupCredential> = {}
  pickedIds: string[] = []
  deletedIds: string[] = []
  trackedNos: string[] = []
  crossLookup: boolean = false
  pickupChannels: Record<string, string> = {}
}

let dbPending: Promise<void> = Promise.resolve()

function enqueueDb<T>(task: () => Promise<T>): Promise<T> {
  const result: Promise<T> = dbPending.then(task, task)
  dbPending = result.then(() => {}, () => {})
  return result
}

async function openPickupDb(context: common.Context): Promise<relationalStore.RdbStore> {
  const db: relationalStore.RdbStore = await relationalStore.getRdbStore(context, {
    name: 'nishi_pickup_creds.db',
    securityLevel: relationalStore.SecurityLevel.S3,
    encrypt: true
  })
  await db.executeSql('CREATE TABLE IF NOT EXISTS pickup_state (id INTEGER PRIMARY KEY, payload TEXT NOT NULL)')
  return db
}

function parseSnapshot(raw: string): PickupDbSnapshot {
  const snap: PickupDbSnapshot = new PickupDbSnapshot()
  const obj: Record<string, Object> | undefined = parseJsonObject(raw)
  if (obj === undefined) return snap
  const credsObj: Record<string, Object> | undefined = jsonObj(obj, 'credentials')
  if (credsObj !== undefined) {
    const keys: string[] = Object.keys(credsObj)
    for (let i: number = 0; i < keys.length; i++) {
      const p: string = keys[i]
      const cObj: Record<string, Object> | undefined = asJsonObj(credsObj[p])
      if (cObj === undefined) continue
      const token: string = jsonStr(cObj, 'token')
      if (token === '') continue
      const extraObj: Record<string, Object> | undefined = jsonObj(cObj, 'extra')
      const extra: Record<string, string> = {}
      if (extraObj !== undefined) {
        const eKeys: string[] = Object.keys(extraObj)
        for (let j: number = 0; j < eKeys.length; j++) {
          extra[eKeys[j]] = jsonStr(extraObj, eKeys[j])
        }
      }
      snap.credentials[p] = new PickupCredential(p, token, extra, jsonNum(cObj, 'capturedAt') ?? 0)
    }
  }
  const readList = (field: string): string[] => {
    const val: Object | undefined = obj[field]
    if (!Array.isArray(val)) return []
    const out: string[] = []
    for (let i: number = 0; i < val.length; i++) {
      if (typeof val[i] === 'string' && (val[i] as string) !== '') out.push(val[i] as string)
    }
    return out
  }
  snap.pickedIds = readList('pickedIds')
  snap.deletedIds = readList('deletedIds')
  snap.trackedNos = readList('trackedNos')
  snap.crossLookup = obj['crossLookup'] === true
  const chObj: Record<string, Object> | undefined = jsonObj(obj, 'pickupChannels')
  if (chObj !== undefined) {
    const chKeys: string[] = Object.keys(chObj)
    for (let i: number = 0; i < chKeys.length; i++) {
      const val: string = jsonStr(chObj, chKeys[i])
      if (val !== '') snap.pickupChannels[chKeys[i]] = val
    }
  }
  return snap
}

export function loadPickupSnapshot(context: common.Context): Promise<PickupDbSnapshot> {
  return enqueueDb(async (): Promise<PickupDbSnapshot> => {
    const db: relationalStore.RdbStore = await openPickupDb(context)
    try {
      const rs = await db.querySql('SELECT payload FROM pickup_state WHERE id = 1')
      let raw: string = ''
      try {
        if (rs.goToFirstRow()) raw = rs.getString(0)
      } finally {
        rs.close()
      }
      return parseSnapshot(raw)
    } finally {
      await db.close()
    }
  })
}

export function savePickupSnapshot(context: common.Context, snap: PickupDbSnapshot): Promise<void> {
  return enqueueDb(async (): Promise<void> => {
    const db: relationalStore.RdbStore = await openPickupDb(context)
    try {
      const payload: string = JSON.stringify({
        'credentials': snap.credentials,
        'pickedIds': snap.pickedIds.slice(0, 200),
        'deletedIds': snap.deletedIds.slice(0, 300),
        'trackedNos': snap.trackedNos.slice(0, 100),
        'crossLookup': snap.crossLookup,
        'pickupChannels': snap.pickupChannels
      })
      await db.executeSql('INSERT OR REPLACE INTO pickup_state (id, payload) VALUES (1, ?)', [payload])
    } finally {
      await db.close()
    }
  })
}

export async function savePickupQrPng(context: common.Context, content: string): Promise<string> {
  let pixels: image.PixelMap | undefined = undefined
  let packer: image.ImagePacker | undefined = undefined
  try {
    pixels = await generateBarcode.createBarcode(content, {
      scanType: scanCore.ScanType.QR_CODE,
      width: 640,
      height: 640,
      margin: 2
    })
    packer = image.createImagePacker()
    const buffer: ArrayBuffer = await packer.packing(pixels, { format: 'image/png', quality: 100 })
    const options: picker.DocumentSaveOptions = new picker.DocumentSaveOptions()
    options.newFileNames = ['pdd_login_QR.png']
    const destinations: string[] = await new picker.DocumentViewPicker(context).save(options)
    if (destinations.length === 0) return 'cancelled'
    const file: fileIo.File = await fileIo.open(
      destinations[0],
      fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC
    )
    try {
      await fileIo.write(file.fd, buffer)
      await fileIo.fsync(file.fd)
    } finally {
      await fileIo.close(file)
    }
    return 'saved'
  } catch {
    return 'failed'
  } finally {
    if (packer !== undefined) {
      try { await packer.release() } catch { /* ignore */ }
    }
    if (pixels !== undefined) {
      try { await pixels.release() } catch { /* ignore */ }
    }
  }
}
