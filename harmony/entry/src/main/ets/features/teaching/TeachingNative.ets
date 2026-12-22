import { util } from '@kit.ArkTS'
import { asset } from '@kit.AssetStoreKit'
import { BusinessError } from '@kit.BasicServicesKit'
import { cryptoFramework } from '@kit.CryptoArchitectureKit'
import { rcp } from '@kit.RemoteCommunicationKit'
import {
  MAX_SCHOOL_BODY, ORIGIN, TeachingReply, TeachingRequest, TeachingRsa, TeachingStudent, TeachingWire, checkTeachingRequest,
  rcpTeachingFailure, teachingRequestStage, teachingRequestUsesXhr, yesLoginRedirect
} from './TeachingProtocol'

const ALIAS: string = 'nishi.zznu.direct-session.v1'
const MISSING_ASSET: number = 24000002

/** Null transport context outside one bounded fixed-origin request. */
export class SchoolHttps implements TeachingWire {
  async send(request: TeachingRequest): Promise<TeachingReply> {
    checkTeachingRequest(request)
    const stage: string = teachingRequestStage(request)
    const xhr: boolean = teachingRequestUsesXhr(request)
    const headers: rcp.RequestHeaders = {
      'accept': xhr ? 'application/json,text/javascript,*/*;q=0.01' :
        'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'cache-control': 'no-store',
      'user-agent': 'Nishi/1.3.2 (HarmonyOS)'
    }
    if (xhr) headers['X-Requested-With'] = 'XMLHttpRequest'
    if (request.form !== '') headers['content-type'] = 'application/x-www-form-urlencoded'
    if (request.cookie !== '') headers['cookie'] = request.cookie
    if (request.referer !== '') headers['referer'] = ORIGIN + request.referer
    const policy: rcp.Configuration = {
      transfer: { autoRedirect: false, timeout: { connectMs: 15000, transferMs: 25000 } },
      security: { remoteValidation: 'system' }
    }
    const method: rcp.HttpMethod = request.method === 'POST' ? 'POST' : 'GET'
    let session: rcp.Session | undefined = undefined
    try {
      session = rcp.createSession({ requestConfiguration: policy })
      const input: rcp.Request = method === 'POST' ?
        new rcp.Request(ORIGIN + request.path, method, headers, request.form) :
        new rcp.Request(ORIGIN + request.path, method, headers)
      const response: rcp.Response = await session.fetch(input)
      if (response.body !== undefined && response.body.byteLength > MAX_SCHOOL_BODY) {
        throw new Error('NISHI-' + stage + '-SIZE')
      }
      const decoded: string | null = response.toString()
      if (decoded === null && response.body !== undefined && response.body.byteLength > 0 &&
        response.statusCode >= 200 && response.statusCode < 300) throw new Error('NISHI-' + stage + '-RESPONSE')
      const all: rcp.ResponseHeaders | undefined = response.headers
      const out: string[] = []
      const locations: string[] = []
      if (all !== undefined) {
        Object.keys(all).forEach((name: string) => {
          const value: string | string[] | undefined = all[name]
          if (value === undefined) return
          if (name.toLowerCase() === 'set-cookie') {
            if (Array.isArray(value)) value.forEach((part: string) => { out.push(part) })
            else out.push(value)
          } else if (name.toLowerCase() === 'location') {
            if (Array.isArray(value)) value.forEach((part: string) => { locations.push(part) })
            else locations.push(value)
          }
        })
      }
      // Some RCP versions expose the destination only via effectiveUrl. A
      // duplicate or conflicting Location must never fall back to that value.
      if (stage === 'LOGIN' && [301, 302, 303].includes(response.statusCode) && locations.length === 0) {
        const effective: string = response.effectiveUrl?.href ?? ''
        if (yesLoginRedirect(effective)) locations.push(effective)
      }
      const cookies: rcp.ResponseCookie[] | undefined = response.cookies
      if (cookies !== undefined && cookies.length > 0) {
        out.length = 0
        cookies.forEach((cookie: rcp.ResponseCookie) => {
          let header: string = cookie.name + '=' + (cookie.value ?? '')
          if (cookie.domain !== undefined) header += '; Domain=' + cookie.domain
          if (cookie.path !== undefined) header += '; Path=' + cookie.path
          if (cookie.expires !== undefined) header += '; Expires=' + cookie.expires
          if (cookie.maxAge !== undefined) header += '; Max-Age=' + cookie.maxAge
          out.push(header)
        })
      }
      return new TeachingReply(response.statusCode, decoded ?? '', locations.length === 1 ? locations[0] : '', out)
    } catch (error) {
      if (error instanceof Error && (error.message === 'NISHI-' + stage + '-SIZE' ||
        error.message === 'NISHI-' + stage + '-RESPONSE')) throw new Error(error.message)
      // BusinessError.message may contain raw request data. Retain only classified SDK numbers.
      const sdkError: BusinessError | undefined = error as BusinessError | undefined
      const numeric: number = sdkError?.code ?? 0
      throw new Error(rcpTeachingFailure(session === undefined ? 'CLIENT' : stage, numeric))
    } finally {
      if (session !== undefined) {
        try { session.close() } catch { /* Never replace the classified outcome with a cleanup error. */ }
      }
    }
  }
}

function der(tag: number, body: number[]): number[] {
  if (body.length < 128) return [tag, body.length].concat(body)
  if (body.length < 256) return [tag, 129, body.length].concat(body)
  return [tag, 130, body.length >> 8, body.length & 255].concat(body)
}
function integer(bytes: Uint8Array): number[] {
  const body: number[] = Array.from(bytes)
  while (body.length > 1 && body[0] === 0) body.shift()
  if ((body[0] & 128) !== 0) body.unshift(0)
  return der(2, body)
}

/** Only encrypts the user-supplied password under the public key returned by the
 * original secure school connection. No homemade RSA or credential obfuscation. */
export class SchoolRsa implements TeachingRsa {
  async encrypt(password: string, modulus: string, exponent: string): Promise<string> {
    const base64: util.Base64Helper = new util.Base64Helper()
    const n: Uint8Array = base64.decodeSync(modulus)
    const e: Uint8Array = base64.decodeSync(exponent)
    let lead: number = 0
    while (lead < n.length && n[lead] === 0) lead++
    const width: number = n.length - lead
    if (![128, 256, 384, 512].includes(width) || e.length < 1 || e.length > 8 ||
      (e[e.length - 1] & 1) === 0 || (n[n.length - 1] & 1) === 0) throw new Error('KEY_UNAVAILABLE')
    const pub: number[] = der(48, integer(n).concat(integer(e)))
    const algo: number[] = [48, 13, 6, 9, 42, 134, 72, 134, 247, 13, 1, 1, 1, 5, 0]
    const spki: number[] = der(48, algo.concat(der(3, [0].concat(pub))))
    const bytes: Uint8Array = new util.TextEncoder().encodeInto(password)
    try {
      if (bytes.length < 1 || bytes.length > width - 11) throw new Error('INVALID_INPUT')
      const name: string = 'RSA' + width * 8
      const spec: cryptoFramework.DataBlob = { data: new Uint8Array(spki) }
      const pair: cryptoFramework.KeyPair = await cryptoFramework.createAsyKeyGenerator(name).convertKey(spec, null)
      const cipher: cryptoFramework.Cipher = cryptoFramework.createCipher(name + '|PKCS1')
      await cipher.init(cryptoFramework.CryptoMode.ENCRYPT_MODE, pair.pubKey, null)
      const data: cryptoFramework.DataBlob = { data: bytes }
      const encrypted: cryptoFramework.DataBlob = await cipher.doFinal(data)
      return base64.encodeToStringSync(encrypted.data)
    } finally {
      bytes.fill(0)
    }
  }
}

export class SecureTeachingSession {
  schema: number = 1
  state: string = 'active'
  // A first login and its active timetable must belong to the same local generation.
  teachingGeneration?: number
  account: string = ''
  owner: string = ''
  password: string = ''
  jar: string = ''
  student: TeachingStudent = new TeachingStudent()
}

function valid(value: SecureTeachingSession): boolean {
  return value !== null && value.schema === 1 && ['active','clearing'].includes(value.state) &&
    /^[0-9a-f]{64}$/.test(value.owner) && /^[A-Za-z0-9._-]{4,48}$/.test(value.account) &&
    (value.teachingGeneration === undefined || (Number.isSafeInteger(value.teachingGeneration) && value.teachingGeneration > 0)) &&
    typeof value.password === 'string' && value.password.length <= 192 &&
    typeof value.jar === 'string' && value.jar.length <= 4096 && value.student !== undefined && value.student !== null &&
    value.student.id === value.account && (value.state !== 'clearing' || (value.password === '' && value.jar === ''))
}

function attrs(): asset.AssetMap {
  const map: asset.AssetMap = new Map<asset.Tag, asset.Value>()
  map.set(asset.Tag.ALIAS, new util.TextEncoder().encodeInto(ALIAS))
  return map
}

function missing(error: BusinessError): boolean {
  return error !== undefined && error !== null && error.code === MISSING_ASSET
}

export async function readSecureTeaching(): Promise<SecureTeachingSession | undefined> {
  const query: asset.AssetMap = attrs()
  query.set(asset.Tag.RETURN_TYPE, asset.ReturnType.ALL)
  query.set(asset.Tag.RETURN_LIMIT, 1)
  let found: asset.AssetMap[]
  try {
    found = await asset.query(query)
  } catch (error) {
    if (missing(error as BusinessError)) return undefined
    throw new Error('SECURE_STORE_UNAVAILABLE')
  }
  if (found.length === 0) return undefined
  const raw: asset.Value | undefined = found[0].get(asset.Tag.SECRET)
  if (!(raw instanceof Uint8Array) || raw.length < 1 || raw.length > 1024) throw new Error('SECURE_STORE_INVALID')
  try {
    const text: string = util.TextDecoder.create('utf-8').decodeToString(raw)
    const value: SecureTeachingSession = JSON.parse(text) as SecureTeachingSession
    if (!valid(value)) throw new Error('SECURE_STORE_INVALID')
    return value
  } finally {
    raw.fill(0)
  }
}

export async function persistSecureTeaching(record: SecureTeachingSession): Promise<void> {
  if (!valid(record)) throw new Error('SECURE_STORE_INVALID')
  const query: asset.AssetMap = attrs()
  const bytes: Uint8Array = new util.TextEncoder().encodeInto(JSON.stringify(record))
  try {
    if (bytes.length > 1024) throw new Error('SECURE_STORE_TOO_LARGE')
    query.set(asset.Tag.SECRET, bytes)
    query.set(asset.Tag.ACCESSIBILITY, asset.Accessibility.DEVICE_FIRST_UNLOCKED)
    query.set(asset.Tag.SYNC_TYPE, asset.SyncType.NEVER)
    query.set(asset.Tag.CONFLICT_RESOLUTION, asset.ConflictResolution.OVERWRITE)
    await asset.add(query)
  } finally {
    bytes.fill(0)
    query.delete(asset.Tag.SECRET)
  }
}

export async function forgetSecureTeaching(): Promise<void> {
  try { await asset.remove(attrs()) } catch (error) {
    if (!missing(error as BusinessError)) throw new Error('SECURE_STORE_UNAVAILABLE')
  }
}

export async function teachingOwner(account: string): Promise<string> {
  const hash: cryptoFramework.Md = cryptoFramework.createMd('SHA256')
  await hash.update({ data: new util.TextEncoder().encodeInto('nishi.zznu.teaching.v1\u0000' + account) })
  const result: cryptoFramework.DataBlob = await hash.digest()
  return Array.from(result.data).map((value: number): string => value.toString(16).padStart(2, '0')).join('')
}
