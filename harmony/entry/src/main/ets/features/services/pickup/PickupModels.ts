// Shared pure TypeScript models, transport/crypto contracts, and helpers for Harmony pickup.
// Keep zero @kit.* imports so Node host tests can import this file directly via stripTypeScriptTypes.

import { NishiRollout } from '../../../core/NishiRollout'
import {
  PlatformCases as NishiPlatformCases,
  isCompleteWaybill as nishiIsCompleteWaybill,
  isSfWaybill as nishiIsSfWaybill,
  normalizePlatform as nishiNormalizePlatform,
  platformLabel as nishiPlatformLabel,
  usablePickupCode as nishiUsablePickupCode
} from '../../../generated/NishiPickup'
import type { Platform as NishiPlatform } from '../../../generated/NishiPickup'

export const PICKUP_PLATFORMS: string[] = ['sf', 'taobao', 'pdd']

export class PickupCredential {
  platform: string = ''
  token: string = ''
  extra: Record<string, string> = {}
  capturedAt: number = 0

  constructor(
    platform: string = '',
    token: string = '',
    extra: Record<string, string> = {},
    capturedAt: number = 0
  ) {
    this.platform = platform
    this.token = token
    this.extra = extra
    this.capturedAt = capturedAt
  }
}

export class PickupIdentityCode {
  platform: string = ''
  type: string = 'BARCODE' // 'QR' | 'BARCODE'
  content: string = ''
  expireAt: number = 0

  constructor(platform: string = '', type: string = 'BARCODE', content: string = '', expireAt: number = 0) {
    this.platform = platform
    this.type = type
    this.content = content
    this.expireAt = expireAt
  }
}

export class PickupExpressItem {
  id: string = ''
  platform: string = ''
  station: string = ''
  stationAddress: string = ''
  trackingNo: string = ''
  pickupCode: string = ''
  pickupCodeSource: string = ''
  summary: string = ''
  imageUrl: string = ''
  status: string = 'WAIT_PICKUP' // 'WAIT_PICKUP' | 'IN_TRANSIT' | 'PICKED' | 'TIMEOUT' | 'UNKNOWN'
  arrivedAt: number = 0
  raw: string = ''
}

export class PickupTrackPoint {
  opName: string = ''
  opTime: string = ''
  description: string = ''

  constructor(opName: string = '', opTime: string = '', description: string = '') {
    this.opName = opName
    this.opTime = opTime
    this.description = description
  }
}

export class PickupExpressDetail {
  trackingNo: string = ''
  statusDesc: string = ''
  courier: string = ''
  goodsName: string = ''
  goodsImage: string = ''
  tracks: PickupTrackPoint[] = []
  fromTo: string = ''
  sender: string = ''
  receiver: string = ''
}

export class PickupStationGroup {
  stationName: string = ''
  items: PickupExpressItem[] = []

  constructor(stationName: string = '', items: PickupExpressItem[] = []) {
    this.stationName = stationName
    this.items = items
  }
}

export class PickupGroupedParcels {
  waitGroups: PickupStationGroup[] = []
  transitGroups: PickupStationGroup[] = []
  pickedGroups: PickupStationGroup[] = []
}

export class PickupLoginState {
  platform: string = ''
  loggedIn: boolean = false
  needRelogin: boolean = false
  lastCheckAt: number = 0

  constructor(platform: string = '', loggedIn: boolean = false, needRelogin: boolean = false, lastCheckAt: number = 0) {
    this.platform = platform
    this.loggedIn = loggedIn
    this.needRelogin = needRelogin
    this.lastCheckAt = lastCheckAt
  }
}

export class TbAccountOption {
  uniqId: string = ''
  nick: string = ''
  avatarUrl: string = ''
  mostFrequent: boolean = false
  lastActiveTime: string = ''
}

export class PddQrInfo {
  secretKey: string = ''
  qrContent: string = ''

  constructor(secretKey: string = '', qrContent: string = '') {
    this.secretKey = secretKey
    this.qrContent = qrContent
  }
}

export class PddQuizOption {
  key: string = ''
  value: string = ''

  constructor(key: string = '', value: string = '') {
    this.key = key
    this.value = value
  }
}

export class PddQuizQuestion {
  questionId: number = -1
  desc: string = ''
  style: string = ''
  options: PddQuizOption[] = []
  correctAnswerCnt: number = 1
  questionOrder: number = 0
}

export class PickupPlatformError extends Error {
  kind: string = 'parse_failed' // 'need_relogin' | 'need_activate' | 'rate_limited' | 'sign_failed' | 'parse_failed' | 'network'
  platform: string = ''
  requirement: string = '' // '' | 'PROFILE' | 'MOBILE' | 'AUTHORIZATION' | 'VERIFICATION' | 'CHECK_WEB'

  constructor(kind: string, platform: string, message: string, requirement: string = '') {
    super(message)
    this.name = 'PickupPlatformError'
    this.kind = kind
    this.platform = platform
    this.requirement = requirement
  }
}

export class PickupHttpRequest {
  method: string = 'GET'
  url: string = ''
  headers: Record<string, string> = {}
  body: string = ''

  constructor(method: string, url: string, headers: Record<string, string> = {}, body: string = '') {
    this.method = method
    this.url = url
    this.headers = headers
    this.body = body
  }
}

export class PickupHttpReply {
  status: number = 0
  body: string = ''
  setCookies: string[] = []
  location: string = ''

  constructor(status: number, body: string, setCookies: string[] = [], location: string = '') {
    this.status = status
    this.body = body
    this.setCookies = setCookies
    this.location = location
  }
}

export interface PickupWire {
  send(req: PickupHttpRequest): Promise<PickupHttpReply>
}

export interface PickupCrypto {
  rsaEncryptBase64(plain: string, modulusHex: string): Promise<string>
  aesCbcEncryptBase64(plain: string, keyBytes: Uint8Array, ivBytes: Uint8Array): Promise<string>
  aesCbcDecryptBase64(b64: string, keyBytes: Uint8Array, ivBytes: Uint8Array): Promise<string>
  aesEcbDecryptBase64(b64: string, keyBytes: Uint8Array): Promise<string>
  randomBytes(count: number): Promise<Uint8Array>
}

export interface PickupAntiContent {
  generate(): Promise<string>
}

// ---------------------------------------------------------------------------
// UTF-8, MD5, SHA-1 (pure TS, no runtime crypto deps needed)
// ---------------------------------------------------------------------------

export function pickupUtf8Bytes(text: string): number[] {
  const out: number[] = []
  for (let i: number = 0; i < text.length; i++) {
    let code: number = text.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const low: number = text.charCodeAt(i + 1)
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00)
        i++
      }
    }
    if (code < 0x80) out.push(code)
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
  }
  return out
}

function rotl32(v: number, n: number): number {
  return ((v << n) | (v >>> (32 - n))) >>> 0
}

export function pickupMd5Hex(text: string): string {
  const bytes: number[] = pickupUtf8Bytes(text)
  const bitLen: number = bytes.length * 8
  const padded: number[] = bytes.slice()
  padded.push(0x80)
  while (padded.length % 64 !== 56) padded.push(0)
  const hi: number = Math.floor(bitLen / 0x100000000)
  padded.push(
    bitLen & 255, (bitLen >>> 8) & 255, (bitLen >>> 16) & 255, (bitLen >>> 24) & 255,
    hi & 255, (hi >>> 8) & 255, (hi >>> 16) & 255, (hi >>> 24) & 255
  )
  let a0: number = 0x67452301
  let b0: number = 0xefcdab89
  let c0: number = 0x98badcfe
  let d0: number = 0x10325476
  const S: number[] = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
  ]
  const K: number[] = []
  for (let i: number = 0; i < 64; i++) K.push(Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0)
  for (let off: number = 0; off < padded.length; off += 64) {
    const M: number[] = []
    for (let i: number = 0; i < 16; i++) {
      M.push((
        padded[off + i * 4] |
        (padded[off + i * 4 + 1] << 8) |
        (padded[off + i * 4 + 2] << 16) |
        (padded[off + i * 4 + 3] << 24)
      ) >>> 0)
    }
    let A: number = a0
    let B: number = b0
    let C: number = c0
    let D: number = d0
    for (let i: number = 0; i < 64; i++) {
      let F: number = 0
      let g: number = 0
      if (i < 16) { F = (B & C) | ((~B) & D); g = i }
      else if (i < 32) { F = (D & B) | ((~D) & C); g = (5 * i + 1) % 16 }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16 }
      else { F = C ^ (B | (~D)); g = (7 * i) % 16 }
      F = (F + A + K[i] + M[g]) >>> 0
      A = D
      D = C
      C = B
      B = (B + rotl32(F, S[i])) >>> 0
    }
    a0 = (a0 + A) >>> 0
    b0 = (b0 + B) >>> 0
    c0 = (c0 + C) >>> 0
    d0 = (d0 + D) >>> 0
  }
  const le = (v: number): string => {
    let s: string = ''
    for (let i: number = 0; i < 4; i++) s += ((v >>> (i * 8)) & 255).toString(16).padStart(2, '0')
    return s
  }
  return le(a0) + le(b0) + le(c0) + le(d0)
}

export function pickupSha1Bytes(text: string): Uint8Array {
  const bytes: number[] = pickupUtf8Bytes(text)
  const bitLen: number = bytes.length * 8
  const padded: number[] = bytes.slice()
  padded.push(0x80)
  while (padded.length % 64 !== 56) padded.push(0)
  const hi: number = Math.floor(bitLen / 0x100000000)
  padded.push(
    (hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255,
    (bitLen >>> 24) & 255, (bitLen >>> 16) & 255, (bitLen >>> 8) & 255, bitLen & 255
  )
  let h0: number = 0x67452301
  let h1: number = 0xefcdab89
  let h2: number = 0x98badcfe
  let h3: number = 0x10325476
  let h4: number = 0xc3d2e1f0
  const w: number[] = new Array<number>(80).fill(0)
  for (let off: number = 0; off < padded.length; off += 64) {
    for (let i: number = 0; i < 16; i++) {
      w[i] = ((padded[off + i * 4] << 24) | (padded[off + i * 4 + 1] << 16) |
        (padded[off + i * 4 + 2] << 8) | padded[off + i * 4 + 3]) >>> 0
    }
    for (let i: number = 16; i < 80; i++) {
      w[i] = rotl32(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1)
    }
    let a: number = h0
    let b: number = h1
    let c: number = h2
    let d: number = h3
    let e: number = h4
    for (let i: number = 0; i < 80; i++) {
      let f: number = 0
      let k: number = 0
      if (i < 20) { f = (b & c) | ((~b) & d); k = 0x5a827999 }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1 }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc }
      else { f = b ^ c ^ d; k = 0xca62c1d6 }
      const temp: number = (rotl32(a, 5) + f + e + k + w[i]) >>> 0
      e = d
      d = c
      c = rotl32(b, 30)
      b = a
      a = temp
    }
    h0 = (h0 + a) >>> 0
    h1 = (h1 + b) >>> 0
    h2 = (h2 + c) >>> 0
    h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0
  }
  const out: Uint8Array = new Uint8Array(20)
  const words: number[] = [h0, h1, h2, h3, h4]
  for (let i: number = 0; i < 5; i++) {
    out[i * 4] = (words[i] >>> 24) & 255
    out[i * 4 + 1] = (words[i] >>> 16) & 255
    out[i * 4 + 2] = (words[i] >>> 8) & 255
    out[i * 4 + 3] = words[i] & 255
  }
  return out
}

// ---------------------------------------------------------------------------
// Cookie helpers
// ---------------------------------------------------------------------------

export function isExpiredSetCookie(sc: string): boolean {
  const parts: string[] = sc.split(';')
  for (let i: number = 1; i < parts.length; i++) {
    const attr: string = parts[i].trim()
    if (attr.toLowerCase().startsWith('max-age=')) {
      const val: number = Number(attr.slice(8).trim())
      if (Number.isFinite(val) && val <= 0) return true
    }
    if (attr.toLowerCase().startsWith('expires=') && attr.indexOf('1970') >= 0) {
      return true
    }
  }
  return false
}

export function parseCookieHeader(header: string): Record<string, string> {
  const out: Record<string, string> = {}
  if (!header) return out
  const parts: string[] = header.split(';')
  for (let i: number = 0; i < parts.length; i++) {
    const seg: string = parts[i]
    const eq: number = seg.indexOf('=')
    if (eq <= 0) continue
    const name: string = seg.slice(0, eq).trim()
    if (name !== '') out[name] = seg.slice(eq + 1).trim()
  }
  return out
}

export function formatCookieHeader(map: Record<string, string>): string {
  const keys: string[] = Object.keys(map)
  const parts: string[] = []
  for (let i: number = 0; i < keys.length; i++) {
    const k: string = keys[i]
    const v: string = map[k]
    if (k !== '' && v !== undefined && v !== '') parts.push(k + '=' + v)
  }
  return parts.join('; ')
}

export class CookieMergeResult {
  merged: string = ''
  changed: boolean = false

  constructor(merged: string = '', changed: boolean = false) {
    this.merged = merged
    this.changed = changed
  }
}

export function mergeSetCookies(existingHeader: string, setCookies: string[]): CookieMergeResult {
  if (setCookies.length === 0) return new CookieMergeResult(existingHeader, false)
  const map: Record<string, string> = parseCookieHeader(existingHeader)
  let changed: boolean = false
  for (let i: number = 0; i < setCookies.length; i++) {
    const sc: string = setCookies[i]
    if (isExpiredSetCookie(sc)) continue
    const kv: string = sc.split(';')[0]
    const eq: number = kv.indexOf('=')
    if (eq <= 0) continue
    const k: string = kv.slice(0, eq).trim()
    const v: string = kv.slice(eq + 1).trim()
    if (k !== '' && v !== '' && v !== 'deleted' && map[k] !== v) {
      map[k] = v
      changed = true
    }
  }
  return new CookieMergeResult(formatCookieHeader(map), changed)
}

export function extractSetCookieValue(setCookies: string[], name: string): string {
  for (let i: number = 0; i < setCookies.length; i++) {
    const pair: string = setCookies[i].split(';')[0].trim()
    if (pair.startsWith(name + '=')) {
      const v: string = pair.slice(name.length + 1).trim()
      if (v !== '' && v !== 'deleted') return v
    }
  }
  return ''
}

export function parseSetCookieMap(setCookies: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (let i: number = 0; i < setCookies.length; i++) {
    if (isExpiredSetCookie(setCookies[i])) continue
    const pair: string = setCookies[i].split(';')[0].trim()
    const eq: number = pair.indexOf('=')
    if (eq <= 0) continue
    const k: string = pair.slice(0, eq).trim()
    const v: string = pair.slice(eq + 1).trim()
    if (k !== '' && v !== '' && v !== 'deleted') out[k] = v
  }
  return out
}

// ---------------------------------------------------------------------------
// Safe JSON helpers for strict ArkTS
// ---------------------------------------------------------------------------

export function parseJsonObject(raw: string): Record<string, Object> | undefined {
  if (!raw || raw.trim() === '') return undefined
  try {
    const parsed: Object = JSON.parse(raw) as Object
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, Object>
    }
  } catch {
    return undefined
  }
  return undefined
}

export function jsonObj(obj: Record<string, Object> | undefined, key: string): Record<string, Object> | undefined {
  if (obj === undefined) return undefined
  const val: Object | undefined = obj[key]
  if (val !== null && val !== undefined && typeof val === 'object' && !Array.isArray(val)) {
    return val as Record<string, Object>
  }
  return undefined
}

export function jsonArr(obj: Record<string, Object> | undefined, key: string): Object[] {
  if (obj === undefined) return []
  const val: Object | undefined = obj[key]
  return Array.isArray(val) ? (val as Object[]) : []
}

export function jsonStr(obj: Record<string, Object> | undefined, key: string): string {
  if (obj === undefined) return ''
  const val: Object | undefined = obj[key]
  if (val === null || val === undefined) return ''
  if (typeof val === 'string') return val.trim()
  if (typeof val === 'number' || typeof val === 'boolean') return String(val)
  return ''
}

export function jsonRawStr(obj: Record<string, Object> | undefined, key: string): string {
  if (obj === undefined) return ''
  const val: Object | undefined = obj[key]
  if (val === null || val === undefined) return ''
  if (typeof val === 'string') return val
  if (typeof val === 'number' || typeof val === 'boolean') return String(val)
  return ''
}

export function jsonNum(obj: Record<string, Object> | undefined, key: string): number | undefined {
  if (obj === undefined) return undefined
  const val: Object | undefined = obj[key]
  if (typeof val === 'number' && Number.isFinite(val)) return val
  if (typeof val === 'string' && val.trim() !== '') {
    const n: number = Number(val.trim())
    if (Number.isFinite(n)) return n
  }
  return undefined
}

export function jsonBool(obj: Record<string, Object> | undefined, key: string): boolean | undefined {
  if (obj === undefined) return undefined
  const val: Object | undefined = obj[key]
  if (typeof val === 'boolean') return val
  if (typeof val === 'string') {
    const lower: string = val.trim().toLowerCase()
    if (lower === 'true' || lower === '1') return true
    if (lower === 'false' || lower === '0') return false
  }
  if (typeof val === 'number') {
    if (val === 1) return true
    if (val === 0) return false
  }
  return undefined
}

export function asJsonObj(val: Object | undefined): Record<string, Object> | undefined {
  if (val !== null && val !== undefined && typeof val === 'object' && !Array.isArray(val)) {
    return val as Record<string, Object>
  }
  return undefined
}

// ---------------------------------------------------------------------------
// Shared domain validation & formatting helpers
// ---------------------------------------------------------------------------

export function usablePickupCode(code: string): boolean {
  return NishiRollout.execute<boolean>(
    'pickup',
    (): boolean => {
      const s: string = code.trim()
      return s.length >= 3 && s.length <= 16 && /\d/.test(s) &&
        /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(s) && !/[Xx]{2,}/.test(s) && !/^\d{9,}$/.test(s)
    },
    (): boolean => nishiUsablePickupCode(code),
    (a: boolean, b: boolean): boolean => a === b
  )
}

export function isCompleteWaybill(no: string): boolean {
  return NishiRollout.execute<boolean>(
    'pickup',
    (): boolean => {
      const s: string = no.trim().toUpperCase()
      return /^[A-Z0-9]{6,24}$/.test(s) && s.replace(/\D/g, '').length >= 6 && !/^(?:86)?1[3-9]\d{9}$/.test(s)
    },
    (): boolean => nishiIsCompleteWaybill(no),
    (a: boolean, b: boolean): boolean => a === b
  )
}

export function isSfWaybill(no: string): boolean {
  return NishiRollout.execute<boolean>(
    'pickup',
    (): boolean => /^SF\d{12,15}$/.test(no.trim().toUpperCase()),
    (): boolean => nishiIsSfWaybill(no),
    (a: boolean, b: boolean): boolean => a === b
  )
}

export function isValidChinaMobile(phone: string): boolean {
  return phone.length === 11 && phone.startsWith('1') && /^\d{11}$/.test(phone)
}

export function taobaoMobileSuffix(phone: string): string {
  const clean: string = phone.trim()
  return isValidChinaMobile(clean) ? clean.slice(clean.length - 4) : ''
}

export function parseChinaDateTimeMs(raw: string): number {
  const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?$/)
  if (m === null) return 0
  const sec: string = m[6] ?? '00'
  const iso: string = m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':' + sec + '+08:00'
  const ms: number = Date.parse(iso)
  return Number.isFinite(ms) ? ms : 0
}

export function pickupPlatformLabel(platform: string): string {
  return NishiRollout.execute<string>(
    'pickup',
    (): string => {
      if (platform === 'pdd') return '拼多多'
      if (platform === 'taobao' || platform === 'cainiao') return '淘宝'
      return '顺丰'
    },
    (): string => {
      const normalized: NishiPlatform | undefined = platform === 'cainiao'
        ? NishiPlatformCases.Taobao
        : nishiNormalizePlatform(platform)
      return nishiPlatformLabel(normalized ?? NishiPlatformCases.Sf)
    },
    (a: string, b: string): boolean => a === b
  )
}

export function pickupItemKey(item: PickupExpressItem): string {
  return item.platform + '|' + (item.trackingNo !== '' ? item.trackingNo : item.id)
}

export function stationRequirementShortLabel(requirement: string): string {
  if (requirement === 'PROFILE') return '暂无档案'
  if (requirement === 'MOBILE') return '待绑手机'
  if (requirement === 'VERIFICATION') return '待验证'
  if (requirement === 'AUTHORIZATION') return '待授权'
  if (requirement === 'CHECK_WEB') return '看网页'
  return ''
}

export function stationRequirementTitle(requirement: string, entry: string): string {
  if (requirement === 'MOBILE') return '请绑定本人收件手机号'
  if (requirement === 'PROFILE') return entry === 'taobao' ? '淘宝暂未查到驿站档案' : '菜鸟暂未查到驿站档案'
  if (requirement === 'CHECK_WEB') return '请在菜鸟网页查看出库码'
  if (requirement === 'VERIFICATION') return '菜鸟要求验证当前账号'
  if (requirement === 'AUTHORIZATION') return '请先确认菜鸟取件授权'
  return entry === 'cainiao' ? '菜鸟出库码' : pickupPlatformLabel(entry) + '身份码'
}

export function stationRequirementInstruction(requirement: string, entry: string): string {
  if (requirement === 'PROFILE') {
    return entry === 'taobao'
      ? '淘宝身份码和菜鸟出库码分开查询。你可以直接切到菜鸟查看。'
      : '请在菜鸟官方网页核对收件账号。如果网页已出码，可直接出示。'
  }
  if (requirement === 'MOBILE') return '在官方网页核对本人收件手机号，按提示完成绑定。'
  if (requirement === 'VERIFICATION') return '请在官方网页核对收件账号。已认证且能看到出库码时，可直接出示。'
  if (requirement === 'AUTHORIZATION') return '请在官方网页核对收件手机号，按提示确认取件授权。'
  if (requirement === 'CHECK_WEB') return '泥石暂时无法确认认证状态。网页已出码时可直接使用，无需重复绑定。'
  return '请在官方页面确认取件授权。'
}

export function groupExpressItems(
  items: PickupExpressItem[],
  localPickedIds: string[],
  deletedIds: string[]
): PickupGroupedParcels {
  const byNo: Record<string, PickupExpressItem> = {}
  const order: string[] = []
  for (let i: number = 0; i < items.length; i++) {
    const raw: PickupExpressItem = items[i]
    const key: string = pickupItemKey(raw)
    if (deletedIds.indexOf(key) >= 0) continue
    const dedupKey: string = raw.trackingNo !== '' ? 'no:' + raw.trackingNo.toUpperCase() : key
    const existing: PickupExpressItem | undefined = byNo[dedupKey]
    if (existing === undefined) {
      const copy: PickupExpressItem = copyExpressItem(raw)
      if (localPickedIds.indexOf(key) >= 0 && copy.status !== 'PICKED') {
        copy.status = 'PICKED'
        copy.pickupCode = ''
      }
      byNo[dedupKey] = copy
      order.push(dedupKey)
    } else {
      const merged: PickupExpressItem = mergeCrossPlatformItem(existing, raw)
      if (localPickedIds.indexOf(pickupItemKey(merged)) >= 0 || localPickedIds.indexOf(key) >= 0) {
        merged.status = 'PICKED'
        merged.pickupCode = ''
      }
      byNo[dedupKey] = merged
    }
  }
  const waitMap: Record<string, PickupExpressItem[]> = {}
  const waitOrder: string[] = []
  const transitMap: Record<string, PickupExpressItem[]> = {}
  const transitOrder: string[] = []
  const pickedMap: Record<string, PickupExpressItem[]> = {}
  const pickedOrder: string[] = []

  const pushTo = (map: Record<string, PickupExpressItem[]>, keys: string[], item: PickupExpressItem): void => {
    const station: string = item.station !== '' ? item.station : pickupPlatformLabel(item.platform) + '快递'
    if (map[station] === undefined) {
      map[station] = []
      keys.push(station)
    }
    map[station].push(item)
  }

  for (let i: number = 0; i < order.length; i++) {
    const item: PickupExpressItem = byNo[order[i]]
    if (item.status === 'WAIT_PICKUP') pushTo(waitMap, waitOrder, item)
    else if (item.status === 'PICKED' || item.status === 'TIMEOUT') pushTo(pickedMap, pickedOrder, item)
    else pushTo(transitMap, transitOrder, item)
  }

  const out: PickupGroupedParcels = new PickupGroupedParcels()
  for (let i: number = 0; i < waitOrder.length; i++) {
    out.waitGroups.push(new PickupStationGroup(waitOrder[i], waitMap[waitOrder[i]]))
  }
  for (let i: number = 0; i < transitOrder.length; i++) {
    out.transitGroups.push(new PickupStationGroup(transitOrder[i], transitMap[transitOrder[i]]))
  }
  for (let i: number = 0; i < pickedOrder.length; i++) {
    out.pickedGroups.push(new PickupStationGroup(pickedOrder[i], pickedMap[pickedOrder[i]]))
  }
  return out
}

function copyExpressItem(src: PickupExpressItem): PickupExpressItem {
  const c: PickupExpressItem = new PickupExpressItem()
  c.id = src.id
  c.platform = src.platform
  c.station = src.station
  c.stationAddress = src.stationAddress
  c.trackingNo = src.trackingNo
  c.pickupCode = src.pickupCode
  c.pickupCodeSource = src.pickupCodeSource
  c.summary = src.summary
  c.imageUrl = src.imageUrl
  c.status = src.status
  c.arrivedAt = src.arrivedAt
  c.raw = src.raw
  return c
}

function mergeCrossPlatformItem(a: PickupExpressItem, b: PickupExpressItem): PickupExpressItem {
  const aRank: number = a.status === 'PICKED' || a.status === 'TIMEOUT' ? 3 : (a.status === 'WAIT_PICKUP' ? 2 : 1)
  const bRank: number = b.status === 'PICKED' || b.status === 'TIMEOUT' ? 3 : (b.status === 'WAIT_PICKUP' ? 2 : 1)
  const primary: PickupExpressItem = bRank > aRank ? b : a
  const other: PickupExpressItem = primary === a ? b : a
  const merged: PickupExpressItem = copyExpressItem(primary)
  merged.status = aRank >= bRank ? a.status : b.status
  if (merged.status === 'PICKED' || merged.status === 'TIMEOUT') {
    merged.pickupCode = ''
    merged.pickupCodeSource = ''
  } else if (merged.pickupCode === '' && other.pickupCode !== '') {
    merged.pickupCode = other.pickupCode
    merged.pickupCodeSource = other.platform
  }
  if (merged.station === '') merged.station = other.station
  if (merged.stationAddress === '') merged.stationAddress = other.stationAddress
  if (merged.summary === '') merged.summary = other.summary
  if (merged.imageUrl === '') merged.imageUrl = other.imageUrl
  if (merged.arrivedAt <= 0 && other.arrivedAt > 0) merged.arrivedAt = other.arrivedAt
  return merged
}

export function formatRemainRefresh(seconds: number): string {
  if (seconds <= 0) return ''
  const m: number = Math.floor(seconds / 60)
  const s: number = seconds % 60
  return m.toString() + ':' + (s < 10 ? '0' : '') + s.toString() + ' 后刷新'
}

export function base64UrlToString(b64url: string): string {
  const alphabet: string = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  let clean: string = b64url.replace(/-/g, '+').replace(/_/g, '/')
  while (clean.length % 4 !== 0) clean += '='
  const bytes: number[] = []
  for (let i: number = 0; i < clean.length; i += 4) {
    const c1: number = alphabet.indexOf(clean.charAt(i))
    const c2: number = alphabet.indexOf(clean.charAt(i + 1))
    const c3: number = clean.charAt(i + 2) === '=' ? -1 : alphabet.indexOf(clean.charAt(i + 2))
    const c4: number = clean.charAt(i + 3) === '=' ? -1 : alphabet.indexOf(clean.charAt(i + 3))
    if (c1 < 0 || c2 < 0) break
    bytes.push(((c1 << 2) | (c2 >> 4)) & 255)
    if (c3 >= 0) bytes.push((((c2 & 15) << 4) | (c3 >> 2)) & 255)
    if (c4 >= 0) bytes.push((((c3 & 3) << 6) | c4) & 255)
  }
  // UTF-8 decode bytes manually (no TextDecoder dependency in pure TS)
  let out: string = ''
  let i: number = 0
  while (i < bytes.length) {
    const b: number = bytes[i++]
    if (b < 0x80) out += String.fromCharCode(b)
    else if ((b & 0xe0) === 0xc0 && i < bytes.length) {
      out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++] & 0x3f))
    } else if ((b & 0xf0) === 0xe0 && i + 1 < bytes.length) {
      out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f))
    } else if ((b & 0xf8) === 0xf0 && i + 2 < bytes.length) {
      const cp: number = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) |
        ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f)
      const adj: number = cp - 0x10000
      out += String.fromCharCode(0xd800 + (adj >> 10), 0xdc00 + (adj & 0x3ff))
    }
  }
  return out
}

export function decodeJwtExp(token: string): number | undefined {
  const parts: string[] = token.split('.')
  if (parts.length < 2) return undefined
  const payload: Record<string, Object> | undefined = parseJsonObject(base64UrlToString(parts[1]))
  return jsonNum(payload, 'exp')
}

export function pickupDelay(ms: number): Promise<void> {
  return new Promise<void>((resolve: () => void) => {
    setTimeout(resolve, ms)
  })
}
