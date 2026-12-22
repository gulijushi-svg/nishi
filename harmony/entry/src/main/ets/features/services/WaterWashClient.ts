/**
 * 校园饮水（ilife798）+ 校园洗衣（qiekj）只读协议层最小移植。
 * 来源：iOS NishiCore `WaterWashClients.swift`（1-276）、`NishiCrypto.swift` WaterCrypto/WashCrypto、
 * `ServiceModels.swift` Water/Wash、`WashTrade.swift` WashDeviceInput、`ServiceParsers.swift` DeviceIdParser；
 * Android 对应 data/water/Wash。
 * 纯协议：无 UI，全部经注入的 ServiceWire；没有真实请求、没有真实账号。
 */

export class WaterWashError extends Error {
  kind: string = 'server'
  constructor(kind: string, message: string) { super(message); this.name = 'WaterWashError'; this.kind = kind }
}
export function waterWashServer(message: string): WaterWashError { return new WaterWashError('server', message) }
export function waterWashNetwork(message: string = '网络异常'): WaterWashError { return new WaterWashError('network', message) }
export function waterWashSession(message: string): WaterWashError { return new WaterWashError('session', message) }
export function waterWashInvalid(message: string): WaterWashError { return new WaterWashError('input', message) }

export class ServiceHttpRequest {
  method: string = 'GET'
  url: string = ''
  headers: Record<string, string> = {}
  body: string = ''
  constructor(method: string, url: string, headers: Record<string, string> = {}, body: string = '') {
    this.method = method; this.url = url; this.headers = headers; this.body = body
  }
}
export class ServiceHttpReply {
  status: number = 0
  body: string = ''
  constructor(status: number, body: string) { this.status = status; this.body = body }
}
export interface ServiceWire { send(request: ServiceHttpRequest): Promise<ServiceHttpReply> }

// ---------------------------------------------------------------------------
// Crypto (pure): Water MD5 sign, Wash SHA-256 sign
// ---------------------------------------------------------------------------

export function waterWashUtf8(text: string): number[] {
  const out: number[] = []
  for (let i: number = 0; i < text.length; i++) {
    let code: number = text.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const low: number = text.charCodeAt(i + 1)
      if (low >= 0xdc00 && low <= 0xdfff) { code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00); i++ }
    }
    if (code < 0x80) out.push(code)
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
  }
  return out
}

function rotl32(v: number, n: number): number { return ((v << n) | (v >>> (32 - n))) >>> 0 }
function rotr32(v: number, n: number): number { return ((v >>> n) | (v << (32 - n))) >>> 0 }

function md5Hex(text: string): string {
  const bytes: number[] = waterWashUtf8(text)
  const bitLen: number = bytes.length * 8
  const padded: number[] = bytes.slice(); padded.push(0x80)
  while (padded.length % 64 !== 56) padded.push(0)
  padded.push(bitLen & 255, (bitLen >>> 8) & 255, (bitLen >>> 16) & 255, (bitLen >>> 24) & 255, 0, 0, 0, 0)
  let a0: number = 0x67452301, b0: number = 0xefcdab89, c0: number = 0x98badcfe, d0: number = 0x10325476
  const S: number[] = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22, 5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20, 4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23, 6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21]
  const K: number[] = []
  for (let i: number = 0; i < 64; i++) K.push(Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0)
  for (let off: number = 0; off < padded.length; off += 64) {
    const M: number[] = []
    for (let i: number = 0; i < 16; i++) M.push((padded[off + i * 4] | (padded[off + i * 4 + 1] << 8) | (padded[off + i * 4 + 2] << 16) | (padded[off + i * 4 + 3] << 24)) >>> 0)
    let A: number = a0, B: number = b0, C: number = c0, D: number = d0
    for (let i: number = 0; i < 64; i++) {
      let F: number; let g: number
      if (i < 16) { F = (B & C) | ((~B) & D); g = i }
      else if (i < 32) { F = (D & B) | ((~D) & C); g = (5 * i + 1) % 16 }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16 }
      else { F = C ^ (B | (~D)); g = (7 * i) % 16 }
      F = (F + A + K[i] + M[g]) >>> 0
      A = D; D = C; C = B; B = (B + rotl32(F, S[i])) >>> 0
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0
  }
  const le = (v: number): string => { let s = ''; for (let i = 0; i < 4; i++) s += ((v >>> (i * 8)) & 255).toString(16).padStart(2, '0'); return s }
  return le(a0) + le(b0) + le(c0) + le(d0)
}

export class WaterCrypto {
  static readonly SIGN_SALT: string = 'AbCdEfGhIjKlMnOpQrStUvWxYz12345'
  static loginSign(phone: string, code: string): string {
    return md5Hex('authCode=' + code + '&un=' + phone + WaterCrypto.SIGN_SALT)
  }
}

export function waterWashSha256Hex(text: string): string {
  const bytes: number[] = waterWashUtf8(text)
  const K: number[] = [
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ]
  const H: number[] = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]
  const bitLen: number = bytes.length * 8
  const padded: number[] = bytes.slice(); padded.push(0x80)
  while (padded.length % 64 !== 56) padded.push(0)
  const hi: number = Math.floor(bitLen / 0x100000000)
  padded.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255, (bitLen >>> 24) & 255, (bitLen >>> 16) & 255, (bitLen >>> 8) & 255, bitLen & 255)
  const w: number[] = new Array(64).fill(0) as number[]
  for (let off: number = 0; off < padded.length; off += 64) {
    for (let i: number = 0; i < 16; i++) w[i] = ((padded[off + i * 4] << 24) | (padded[off + i * 4 + 1] << 16) | (padded[off + i * 4 + 2] << 8) | padded[off + i * 4 + 3]) >>> 0
    for (let i: number = 16; i < 64; i++) {
      const s0: number = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1: number = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let a: number = H[0], b: number = H[1], c: number = H[2], d: number = H[3], e: number = H[4], f: number = H[5], g: number = H[6], h: number = H[7]
    for (let i: number = 0; i < 64; i++) {
      const S1: number = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25)
      const ch: number = (e & f) ^ ((~e) & g)
      const t1: number = (h + S1 + ch + K[i] + w[i]) >>> 0
      const S0: number = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22)
      const maj: number = (a & b) ^ (a & c) ^ (b & c)
      const t2: number = (S0 + maj) >>> 0
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0
  }
  let out: string = ''
  for (let i: number = 0; i < 8; i++) out += (H[i] >>> 0).toString(16).padStart(8, '0')
  return out
}

export class WashCrypto {
  static readonly APP_SECRET: string = 'nFU9pbG8YQoAe1kFh+E7eyrdlSLglwEJeA0wwHB1j5o='
  static readonly CHANNEL: string = 'android_app'
  static readonly VERSION: string = '1.60.3'
  static signature(path: string, token: string, timestamp: string): string {
    const raw: string = 'appSecret=' + WashCrypto.APP_SECRET + '&channel=' + WashCrypto.CHANNEL + '&timestamp=' + timestamp +
      '&token=' + token + '&version=' + WashCrypto.VERSION + '&' + path
    return waterWashSha256Hex(raw)
  }
}

function wwFormEncode(pairs: [string, string][]): string {
  const enc = (v: string): string => encodeURIComponent(v).replace(/[!'()*]/g, (c: string): string => '%' + c.charCodeAt(0).toString(16).toUpperCase())
  return pairs.map((p: [string, string]): string => enc(p[0]) + '=' + enc(p[1])).join('&')
}

// ---------------------------------------------------------------------------
// Water client (ilife798)
// ---------------------------------------------------------------------------

export class WaterDevice { id: string = ''; name: string = '' }
export class WaterDeviceStatus {
  link: number = 0
  gene: number = 0
  get offline(): boolean { return this.link === 0 }
  get disabled(): boolean { return this.gene === 98 }
  get available(): boolean { return this.link !== 0 && this.gene === 99 }
}

export class WaterClient {
  static readonly DEFAULT_GATEWAY: string = 'https://i.ilife798.com/api/v1'
  private wire: ServiceWire
  private gateway: string
  private now: () => number

  constructor(wire: ServiceWire, gateway: string = WaterClient.DEFAULT_GATEWAY, now: () => number = (): number => Date.now()) {
    this.wire = wire
    this.gateway = gateway.replace(/\/+$/, '')
    this.now = now
  }

  private buildRequest(path: string, token: string, body: Record<string, unknown> | undefined): ServiceHttpRequest {
    const headers: Record<string, string> = {
      'ApplicationType': '1,1', 'VersionCode': '3.1.9', 'User-Agent': 'Android_ilife798_3.1.9',
      'Content-Type': 'application/json', 'Accept-Language': 'zh-Hans-CN;q=1'
    }
    if (token !== '') headers['Authorization'] = token
    return new ServiceHttpRequest(body === undefined ? 'GET' : 'POST', this.gateway + path, headers, body === undefined ? '' : JSON.stringify(body))
  }

  private async jsonRequest(path: string, token: string, body: Record<string, unknown> | undefined): Promise<Record<string, unknown>> {
    let reply: ServiceHttpReply
    try { reply = await this.wire.send(this.buildRequest(path, token, body)) } catch { throw waterWashNetwork('网络异常') }
    if (reply.status === 401) throw waterWashSession('喝水登录已过期，请重新登录')
    if (reply.status < 200 || reply.status > 299) throw waterWashServer('服务暂时不可用（' + reply.status + '）')
    let json: Record<string, unknown>
    try { const p: unknown = JSON.parse(reply.body); if (typeof p !== 'object' || p === null || Array.isArray(p)) throw new Error('x'); json = p as Record<string, unknown> } catch { throw waterWashServer('服务返回格式异常') }
    const code: number = typeof json['code'] === 'number' ? json['code'] as number : -2147483648
    if (code === -99) throw waterWashSession('喝水登录已过期，请重新登录')
    if (code === -21) throw waterWashSession('设备登录未被接受，请重新登录')
    if (code !== 0) {
      let msg: string
      switch (code) {
        case -88: msg = '请先在慧生活798完成代扣签约'; break
        case -87: msg = '代扣签约已过期，请在慧生活798重新签约'; break
        case -52: msg = '账户欠费，请充值后使用'; break
        case -20: msg = '请先在慧生活798绑定一卡通账户'; break
        case -19: msg = '设备准备中，请稍后再试'; break
        case -82: msg = '请先在慧生活798完成支付'; break
        default: { const m: string = typeof json['msg'] === 'string' ? json['msg'] as string : ''; msg = m === '' ? '请求失败（' + code + '）' : m }
      }
      throw waterWashServer(msg)
    }
    return json
  }

  async fetchCaptcha(key: string): Promise<string> {
    const path: string = '/captcha/?s=' + encodeURIComponent(key) + '&r=' + String(Math.trunc(this.now()))
    let reply: ServiceHttpReply
    try { reply = await this.wire.send(this.buildRequest(path, '', undefined)) } catch { throw waterWashNetwork('网络异常') }
    if (reply.status < 200 || reply.status > 299 || reply.body === '') throw waterWashServer('图形验证码获取失败')
    return reply.body
  }

  async sendSmsCode(phone: string, captcha: string, key: string): Promise<void> {
    await this.jsonRequest('/acc/login/code', '', { un: phone, authCode: captcha, s: key })
  }

  async login(phone: string, code: string): Promise<string> {
    const sign: string = WaterCrypto.loginSign(phone, code)
    const res: Record<string, unknown> = await this.jsonRequest('/acc/login?sign=' + sign, '', { authCode: code, un: phone })
    const data: Record<string, unknown> | undefined = typeof res['data'] === 'object' && res['data'] !== null ? res['data'] as Record<string, unknown> : undefined
    const al: Record<string, unknown> | undefined = data && typeof data['al'] === 'object' && data['al'] !== null ? data['al'] as Record<string, unknown> : undefined
    const token: unknown = al ? al['token'] : undefined
    if (typeof token === 'string' && token !== '' && token !== 'null') return token
    throw waterWashServer('登录未返回有效凭据，请重试')
  }

  async fetchDevices(token: string): Promise<WaterDevice[]> {
    const res: Record<string, unknown> = await this.jsonRequest('/ui/app/master', token, undefined)
    const data: unknown = res['data']
    if (typeof data !== 'object' || data === null || Array.isArray(data) || (data as Record<string, unknown>)['account'] === undefined) throw waterWashSession('喝水登录已过期，请重新登录')
    const d: Record<string, unknown> = data as Record<string, unknown>
    const favos: unknown[] = Array.isArray(d['favos']) ? d['favos'] as unknown[] : []
    const out: WaterDevice[] = []; const seen: Set<string> = new Set<string>()
    for (let i: number = 0; i < favos.length; i++) {
      const item: unknown = favos[i]
      if (typeof item !== 'object' || item === null) continue
      const it: Record<string, unknown> = item as Record<string, unknown>
      const id: string = typeof it['id'] === 'string' ? it['id'] as string : ''
      if (id === '' || id === 'null' || seen.has(id)) continue
      seen.add(id)
      const rawName: string = typeof it['name'] === 'string' ? it['name'] as string : ''
      const dev: WaterDevice = new WaterDevice(); dev.id = id; dev.name = (rawName === '' || rawName === 'null') ? '饮水设备' : rawName
      out.push(dev)
    }
    return out
  }

  async deviceStatus(token: string, id: string): Promise<WaterDeviceStatus> {
    const res: Record<string, unknown> = await this.jsonRequest('/ui/app/dev/status?did=' + encodeURIComponent(id) + '&more=false', token, undefined)
    const data: unknown = res['data']
    const dev: Record<string, unknown> | undefined = (typeof data === 'object' && data !== null) ? (data as Record<string, unknown>)['device'] as Record<string, unknown> : undefined
    if (!dev || typeof dev !== 'object') throw waterWashServer('设备状态读取失败')
    const rawId: unknown = dev['id']
    if (rawId !== undefined && rawId !== null) {
      const reported: string = String(rawId).trim()
      if (reported !== '' && reported !== 'null' && reported !== id) throw waterWashServer('设备编号不一致，请核对后再试')
    }
    const rawLink: unknown = dev['status']
    if (rawLink === undefined || rawLink === null || !Number.isFinite(Number(rawLink))) throw waterWashServer('设备链路状态未知')
    const geneObj: unknown = dev['gene']
    const rawGene: unknown = (typeof geneObj === 'object' && geneObj !== null) ? (geneObj as Record<string, unknown>)['status'] : undefined
    const out: WaterDeviceStatus = new WaterDeviceStatus()
    out.link = Number(rawLink); out.gene = rawGene === undefined ? 0 : Number(rawGene) || 0
    return out
  }

  async startDevice(token: string, id: string, payType: number = 91): Promise<void> {
    await this.jsonRequest('/dev/start?did=' + encodeURIComponent(id) + '&upgrade=true&ptype=' + payType + '&rcp=false', token, undefined)
  }

  async bindDevice(token: string, rawId: string): Promise<void> {
    const normalized: string = DeviceIdParser.normalize(rawId)
    if (normalized === '') throw waterWashInvalid('无效设备编号')
    let resolved: string = normalized
    try {
      const res: Record<string, unknown> = await this.jsonRequest('/qr/use?id=' + encodeURIComponent(normalized), token, undefined)
      const data: unknown = res['data']
      const dev: unknown = (typeof data === 'object' && data !== null) ? (data as Record<string, unknown>)['dev'] : undefined
      if (typeof dev === 'object' && dev !== null) {
        const cand: unknown = (dev as Record<string, unknown>)['id']
        if (typeof cand === 'string' && cand !== '' && cand !== 'null') resolved = cand
      }
    } catch (error) {
      // A direct equipment number may not have a QR mapping. Never bind after session expiry.
      if (error instanceof WaterWashError && error.kind === 'session') throw error
    }
    await this.jsonRequest('/dev/favo?did=' + encodeURIComponent(resolved) + '&remove=0', token, undefined)
  }
}

// ---------------------------------------------------------------------------
// Wash client (qiekj)
// ---------------------------------------------------------------------------

export class WashUserInfo { id: string = ''; phone: string = ''; balance: string = '' }
export class WashDevice {
  goodsId: number = 0
  goodsName: string = ''
  orgId: number = 0
  orgName: string = ''
  workStatus: number = 0
  shopId: string = ''
}
export class WashGoodsScan { id: string = ''; categoryCode: string = ''; categoryName: string = ''; type: string = '' }
export class WashGoodsDetail { goodsId: number = 0; name: string = ''; categoryCode: string = ''; orgId: number = 0; orgName: string = ''; shopId: string = ''; soldState: number = 0 }
export class WashTier { time: number = 0; price: string = ''; enabled: boolean = false }
export class WashSku {
  skuId: number = 0
  name: string = ''
  feature: string = ''
  price: string = ''
  unit: string = ''
  stockState: number = 1
  attach: number = 0
  scanAvailable: boolean = true
  tiers: WashTier[] = []
}
export class WashAddon {
  goodsId: string = ''
  skuId: string = ''
  name: string = ''
  price: string = ''
  copies: number = 1
  feature: string = ''
  description: string = ''
}
export class WashOrder {
  id: string = ''
  orderNo: string = ''
  orderStatus: number = -1
  markMinutes: number = 0
  markPrice: string = ''
  createTime: string = ''
  payPrice: string = ''
  machineName: string = ''
  machineFunctionName: string = ''
}
export class WashOrderPage { total: number = 0; items: WashOrder[] = [] }
export class WashLine {
  goodsId: number = 0
  skuId: number = 0
  skuName: string = ''
  realPrice: string = ''
}
export class WashOrderDetail extends WashOrder {
  completeTime: string = ''
  finishTime: string = ''
  lineItems: WashLine[] = []
}

function wsStr(v: unknown): string {
  return typeof v === 'string' ? v.trim() : (typeof v === 'number' && Number.isFinite(v) ? String(v) : '')
}
function wsFlag(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  const text = wsStr(value).toLowerCase()
  if (['1', 'true', 'yes'].includes(text)) return true
  if (['0', 'false', 'no'].includes(text)) return false
  return undefined
}
function wsObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function wsSku(raw: unknown): WashSku {
  const src = wsObject(raw)
  const mode = new WashSku()
  mode.skuId = wsNum(src['skuId'])
  mode.name = wsStr(src['name'])
  mode.price = wsStr(src['price'])
  mode.unit = wsStr(src['unit'])
  mode.feature = wsStr(src['feature'])
  mode.attach = wsNum(src['attach'])
  if (src['stockState'] != null) mode.stockState = wsNum(src['stockState'])
  let extension = src['extAttr']
  if (typeof extension === 'string') {
    try { extension = JSON.parse(extension) } catch { extension = undefined }
  }
  const ext = wsObject(extension)
  mode.scanAvailable = wsFlag(src['scanAvailable']) ?? wsFlag(ext['scanAvailable']) ?? true
  const entries = ext['perPrice']
  if (Array.isArray(entries)) {
    for (const item of entries) {
      const row = wsObject(item)
      const tier = new WashTier()
      tier.time = wsNum(row['time'])
      tier.price = wsStr(row['price'])
      tier.enabled = wsFlag(row['status']) !== false
      if (Number.isSafeInteger(tier.time) && tier.time > 0 && tier.price !== '') mode.tiers.push(tier)
    }
    mode.tiers.sort((a: WashTier, b: WashTier) => b.time - a.time)
  }
  return mode
}

function wsOrder(row: WashOrder, src: Record<string, unknown>): void {
  row.id = wsStr(src['id'])
  row.orderNo = wsStr(src['orderNo'])
  row.orderStatus = /^\d+$/.test(wsStr(src['orderStatus'])) ? wsNum(src['orderStatus']) : -1
  row.createTime = wsStr(src['createTime'])
  row.markMinutes = wsNum(src['markMinutes'])
  row.payPrice = wsStr(src['payPrice'])
  row.markPrice = wsStr(src['markPrice'])
  row.machineName = wsStr(src['machineName'])
  row.machineFunctionName = wsStr(src['machineFunctionName'])
}
function wsNum(v: unknown): number { const n = Number(v); return Number.isFinite(n) ? n : 0 }

export class WashClient {
  private wire: ServiceWire
  private baseUrl: string
  private now: () => number

  constructor(wire: ServiceWire, baseUrl: string = 'https://userapi.qiekj.com', now: () => number = (): number => Date.now()) {
    this.wire = wire; this.baseUrl = baseUrl.replace(/\/+$/, ''); this.now = now
  }

  private async request(path: string, params: [string, string][], token: string): Promise<Record<string, unknown>> {
    const timestamp: string = String(Math.trunc(this.now()))
    const sign: string = WashCrypto.signature(path, token, timestamp)
    const headers: Record<string, string> = {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'Authorization': token,
      'Version': WashCrypto.VERSION, 'channel': WashCrypto.CHANNEL, 'timestamp': timestamp, 'sign': sign
    }
    const req: ServiceHttpRequest = new ServiceHttpRequest('POST', this.baseUrl + path, headers, wwFormEncode(params))
    let reply: ServiceHttpReply
    try { reply = await this.wire.send(req) } catch { throw waterWashNetwork('网络异常') }
    if (reply.status === 401 || reply.status === 403) throw waterWashSession('洗衣账户登录已失效，请重新登录')
    if (reply.status < 200 || reply.status > 299) throw waterWashServer('洗衣服务连接失败（' + reply.status + '）')
    let wrapper: Record<string, unknown>
    try { const p: unknown = JSON.parse(reply.body); if (typeof p !== 'object' || p === null || Array.isArray(p)) throw new Error('x'); wrapper = p as Record<string, unknown> } catch { throw waterWashServer('洗衣服务返回无法读取的数据') }
    const code: number = wsNum(wrapper['code'])
    if (code === 2) throw waterWashSession('洗衣账户登录已失效，请重新登录')
    if (code !== 0) {
      const msg: string = wsStr(wrapper['msg']) === '' ? '操作失败' : wsStr(wrapper['msg'])
      if (msg.includes('登录') || msg.toLowerCase().includes('token') || msg.includes('认证') || msg.includes('过期')) throw waterWashSession('洗衣账户登录已失效，请重新登录')
      throw waterWashServer(msg)
    }
    return wrapper
  }

  private async dataOf(path: string, params: [string, string][], token: string): Promise<unknown> {
    const wrapper: Record<string, unknown> = await this.request(path, params, token)
    if (wrapper['data'] === undefined || wrapper['data'] === null) throw waterWashServer('返回数据为空')
    return wrapper['data']
  }

  async sendSmsCode(phone: string): Promise<void> {
    await this.request('/common/sms/sendCode', [['phone', phone], ['template', 'reg']], '')
  }

  async login(phone: string, code: string): Promise<string> {
    const data: unknown = await this.dataOf('/user/reg', [['phone', phone], ['verify', code], ['channel', WashCrypto.CHANNEL]], '')
    const d: Record<string, unknown> = typeof data === 'object' && data !== null ? data as Record<string, unknown> : {}
    const token: string = wsStr(d['token'])
    if (token === '') throw waterWashServer('登录返回信息不完整')
    return token
  }

  async validateSession(token: string): Promise<WashUserInfo> {
    const data: unknown = await this.dataOf('/user/info', [['token', token]], token)
    const d: Record<string, unknown> = typeof data === 'object' && data !== null ? data as Record<string, unknown> : {}
    const out: WashUserInfo = new WashUserInfo(); out.id = wsStr(d['id']); out.phone = wsStr(d['phone']); out.balance = wsStr(d['balance']); return out
  }

  async latestUsed(token: string): Promise<WashDevice[]> {
    const data: unknown = await this.dataOf('/goods/latestUsed', [['categoryCode', '001'], ['token', token]], token)
    if (!Array.isArray(data)) return []
    const out: WashDevice[] = []
    for (let i: number = 0; i < data.length; i++) {
      const it: Record<string, unknown> = (data[i] as Record<string, unknown>) ?? {}
      const d: WashDevice = new WashDevice()
      d.goodsId = wsNum(it['goodsId']); d.goodsName = wsStr(it['goodsName']); d.orgId = wsNum(it['orgId']); d.orgName = wsStr(it['orgName']); d.workStatus = wsNum(it['workStatus']); d.shopId = wsStr(it['shopId'])
      out.push(d)
    }
    return out
  }

  async goodsDetails(token: string, goodsId: number): Promise<WashGoodsDetail> {
    const data: unknown = await this.dataOf('/goods/normal/details', [['goodsId', String(goodsId)], ['token', token]], token)
    const it: Record<string, unknown> = typeof data === 'object' && data !== null ? data as Record<string, unknown> : {}
    const d: WashGoodsDetail = new WashGoodsDetail(); d.goodsId = wsNum(it['goodsId']); d.name = wsStr(it['name']); d.categoryCode = wsStr(it['categoryCode']); d.orgId = wsNum(it['orgId']); d.orgName = wsStr(it['orgName']); d.shopId = wsStr(it['shopId']); d.soldState = wsNum(it['soldState']); return d
  }

  async goodsSkus(token: string, goodsId: number): Promise<WashSku[]> {
    const data: unknown = await this.dataOf('/goods/normal/skus', [['goodsId', String(goodsId)], ['token', token]], token)
    if (!Array.isArray(data)) return []
    return data.map(wsSku)
  }

  async attachList(token: string, goodsId: number): Promise<WashAddon[]> {
    const data: unknown = await this.dataOf('/goods/attachList/v3', [['goodsId', String(goodsId)], ['token', token]], token)
    if (!Array.isArray(data)) return []
    return data.map((raw: unknown): WashAddon => {
      const it = wsObject(raw)
      const addon = new WashAddon()
      addon.goodsId = wsStr(it['goodsId'])
      addon.skuId = wsStr(it['skuId'])
      addon.name = wsStr(it['name'])
      addon.price = wsStr(it['price'])
      addon.copies = wsNum(it['copies']) || 1
      addon.feature = wsStr(it['feature'])
      addon.description = wsStr(it['description'])
      return addon
    })
  }

  async goodsScan(token: string, code: string): Promise<WashGoodsScan> {
    const data: unknown = await this.dataOf('/goods/scan/v2', [['NQT', code], ['token', token]], token)
    const it: Record<string, unknown> = typeof data === 'object' && data !== null ? data as Record<string, unknown> : {}
    const s: WashGoodsScan = new WashGoodsScan(); s.id = wsStr(it['id']); s.categoryCode = wsStr(it['categoryCode']); s.categoryName = wsStr(it['categoryName']); s.type = wsStr(it['type']); return s
  }

  async createTrade(token: string, promotions: string, items: string): Promise<Record<string, unknown>> {
    const data: unknown = await this.dataOf('/trade/create', [['promotions', promotions], ['items', items], ['token', token]], token)
    return typeof data === 'object' && data !== null ? data as Record<string, unknown> : {}
  }

  async prePay(token: string, orderNo: string, payType: number): Promise<Record<string, unknown>> {
    const data: unknown = await this.dataOf('/pay/unify/prePay', [['orderNo', orderNo], ['payType', String(payType)], ['token', token]], token)
    return typeof data === 'object' && data !== null ? data as Record<string, unknown> : {}
  }

  async createOrder(token: string, promotions: string, items: string): Promise<string> {
    const trade = await this.createTrade(token, promotions, items)
    return wsStr(trade['orderId']) || wsStr(trade['tradeNo'])
  }

  async preparePayment(token: string, orderNo: string): Promise<string> {
    const payment = await this.prePay(token, orderNo, 13)
    return wsStr(payment['prepayParam'])
  }

  async orderList(token: string, page: number, pageSize: number = 20): Promise<WashOrderPage> {
    const data: unknown = await this.dataOf('/order/list', [['page', String(page)], ['pageSize', String(pageSize)], ['orderStatus', ''], ['token', token]], token)
    const it: Record<string, unknown> = typeof data === 'object' && data !== null ? data as Record<string, unknown> : {}
    const out: WashOrderPage = new WashOrderPage(); out.total = wsNum(it['total'])
    const rows: unknown[] = Array.isArray(it['items']) ? it['items'] as unknown[] : []
    if (!Array.isArray(it['items'])) throw waterWashServer('未取得订单列表，请重试')
    out.items = rows.map((raw: unknown): WashOrder => {
      const item = new WashOrder()
      wsOrder(item, wsObject(raw))
      return item
    })
    return out
  }

  async orderDetail(token: string, orderId: string): Promise<WashOrderDetail> {
    const data: unknown = await this.dataOf('/order/detail', [['orderId', orderId], ['token', token]], token)
    const it: Record<string, unknown> = typeof data === 'object' && data !== null ? data as Record<string, unknown> : {}
    const detail = new WashOrderDetail()
    wsOrder(detail, it)
    detail.completeTime = wsStr(it['completeTime'])
    detail.finishTime = wsStr(it['finishTime'])
    const rows = it['lineItems']
    if (Array.isArray(rows)) detail.lineItems = rows.map((raw: unknown): WashLine => {
      const row = wsObject(raw)
      const line = new WashLine()
      line.goodsId = wsNum(row['goodsId'])
      line.skuId = wsNum(row['skuId'])
      line.skuName = wsStr(row['skuName'])
      line.realPrice = wsStr(row['realPrice'])
      return line
    })
    if (detail.orderNo !== orderId && detail.id !== orderId) throw waterWashServer('订单编号不一致，请刷新核对')
    return detail
  }
}

// ---------------------------------------------------------------------------
// WashDeviceInput / DeviceIdParser (minimal port)
// ---------------------------------------------------------------------------

export class WashDeviceInput {
  kind: string = 'scan' // 'device' | 'scan'
  deviceId: number = 0
  token: string = ''
}

/** iOS WashDeviceInput.parse: only manual pure digits become a device id; scanned digits stay NQT. */
export function washDeviceInputParse(raw: string, manual: boolean): WashDeviceInput | undefined {
  const text: string = raw.trim()
  if (text === '') return undefined
  if (manual && /^[0-9]+$/.test(text)) {
    const n: number = Number(text)
    if (n > 0 && n <= 2147483647) { const out: WashDeviceInput = new WashDeviceInput(); out.kind = 'device'; out.deviceId = n; return out }
    return undefined
  }
  const fields: string[] = text.split(/[?&#]/)
  const values: string[] = fields.filter((f: string): boolean => f.slice(0, 4).toLowerCase() === 'nqt=')
  let token: string
  if (values.length > 0) {
    if (values.length !== 1) return undefined
    try { token = decodeURIComponent(values[0].slice(4)) } catch { return undefined }
  } else {
    if (text.includes('://') || text.includes('?') || text.includes('#')) return undefined
    token = text
  }
  if (token === '' || token.includes('\uFFFD') || /[\s\x00-\x1f\x7f]/.test(token)) return undefined
  const out: WashDeviceInput = new WashDeviceInput(); out.kind = 'scan'; out.token = token; return out
}

export class DeviceIdParser {
  static normalize(raw: string): string {
    const input: string = raw.trim()
    if (input === '') return ''
    let decoded: string = input
    try { decoded = decodeURIComponent(input) } catch { decoded = input }
    const keyPattern: RegExp = /(?:[?&#;,\s{]|^)["']?(?:did|deviceId|device_id|id)["']?\s*(?:=|:)\s*["']?([^&#/,\s"']+)/
    const km: RegExpExecArray | null = keyPattern.exec(decoded)
    let value: string = km !== null ? km[1] : decoded
    if (km === null && /^https?:\/\//i.test(decoded)) {
      const m: RegExpExecArray | null = /^(?:https?):\/\/[^\/]+(\/[^?#]*)/i.exec(decoded)
      const segs: string[] = m === null ? [] : m[1].split('/').filter((s: string): boolean => s !== '')
      if (segs.length > 0) value = segs[segs.length - 1]
    }
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
    if (value.startsWith('did:') || value.startsWith('DID:')) value = value.slice(4)
    return value.slice(0, 160).trim()
  }
}
