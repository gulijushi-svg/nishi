/**
 * 宿舍电费（完美校园 / 万能校园 wanxiao）只读协议层移植。
 *
 * 来源：iOS NishiCore `ElectricityClient.swift`（1-229）、`ServiceParsers.swift`
 * ElectricityParser（5-172）、`ServiceModels.swift` Electricity（1-99）、
 * `NishiCrypto.swift` ElectricityCrypto（44-118）；Android `data/electricity/ElectricityApi.kt`。
 * 端点/字段/加解密/解析/状态与 iOS 一致；仅协议，无 UI；全部经注入的 ElectricityWire。
 * 没有发过真实请求、没有使用真实账号。
 */

import { NishiRollout } from '../../core/NishiRollout'
import {
  ElectricityRoom as NishiElectricityRoom,
  normalizeAccount as nishiNormalizeAccount,
  parse as nishiElectricityParse
} from '../../generated/NishiElectricity'
import type { ElectricityParseResult as NishiElectricityParseResult } from '../../generated/NishiElectricity'

export const ELECTRICITY_SCHOOL_CODE: string = '510'
export const ELECTRICITY_DEFAULT_BASE: string = 'https://xqh5.17wanxiao.com'
export const ELECTRICITY_DEFAULT_COMMAND: string = 'JBSWaterElecService'
export const ELECTRICITY_ALT_COMMAND: string = 'OWNWaterElecService'
export const ELECTRICITY_SERVLET_PATH: string = '/smartWaterAndElectricityService/SWAEEncryptServlet'
export const ELECTRICITY_FALLBACK_ACCOUNT: string = '00000000'
export const ELECTRICITY_USER_AGENT: string =
  'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/127.0.0.0 Mobile Safari/537.36 Wanxiao/5.8.6'

export class ElectricityError extends Error {
  kind: string = 'server'
  constructor(kind: string, message: string) { super(message); this.name = 'ElectricityError'; this.kind = kind }
}
export function electricityServerError(message: string): ElectricityError { return new ElectricityError('server', message) }
export function electricityNetworkError(): ElectricityError { return new ElectricityError('network', '网络不可用，请稍后再试') }

export function electricityAccountNormalize(raw: string): string {
  return NishiRollout.execute<string>(
    'electricity',
    (): string => {
      const trimmed: string = raw.trim()
      return /^\d{4,32}$/.test(trimmed) ? trimmed : ''
    },
    (): string => nishiNormalizeAccount(raw),
    (a: string, b: string): boolean => a === b
  )
}

export class ElectricityRoom {
  roomName: string = ''
  usedKwh: number = 0
  remainingKwh: number = 0
  isPoweredOn: boolean = false
  roomVerify: string = ''
}

export class ElectricitySnapshot {
  rooms: ElectricityRoom[] = []
  fetchedAt: number = 0
}

/** One of success / notBound / roomNotFound / malformed / unrecognized (same as iOS enum). */
export class ElectricityParseResult {
  kind: string = 'unrecognized'
  snapshot: ElectricitySnapshot | undefined = undefined
  message: string = ''
  constructor(kind: string, snapshot: ElectricitySnapshot | undefined = undefined, message: string = '') {
    this.kind = kind; this.snapshot = snapshot; this.message = message
  }
}

export class ElectricityArea {
  id: number = 0
  name: string = ''
  command: string = ELECTRICITY_DEFAULT_COMMAND
  roomVerify: string = ''
}

export class ElectricityZoneBuilding {
  zone: ElectricityArea = new ElectricityArea()
  building: ElectricityArea = new ElectricityArea()
}

export class ElectricityAccountRoom {
  zoneId: number | undefined = undefined
  buildId: number | undefined = undefined
  floorId: number | undefined = undefined
  roomNum: number = 0
  roomName: string = ''
  roomVerify: string = ''
  command: string = ELECTRICITY_DEFAULT_COMMAND
}

export class ElectricityBindOutcome {
  kind: string = 'unavailable'
  roomName: string = ''
  message: string = ''
  constructor(kind: string, roomName: string = '', message: string = '') { this.kind = kind; this.roomName = roomName; this.message = message }
}

export class ElectricityHttpRequest {
  method: string = 'POST'
  url: string = ''
  headers: Record<string, string> = {}
  body: string = ''
  constructor(method: string, url: string, headers: Record<string, string> = {}, body: string = '') {
    this.method = method; this.url = url; this.headers = headers; this.body = body
  }
}

export class ElectricityHttpReply {
  status: number = 0
  body: string = ''
  constructor(status: number, body: string) { this.status = status; this.body = body }
}

export interface ElectricityWire {
  send(request: ElectricityHttpRequest): Promise<ElectricityHttpReply>
}

// ---------------------------------------------------------------------------
// ElectricityCrypto: requestKey / randomString / AES-128-ECB PKCS7 / Base64
// ---------------------------------------------------------------------------

export class ElectricityCrypto {
  static readonly ALPHABET: string = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'

  /** The 16-byte key: odd digit sum of timestamp → first6 else last6, then + randomStr, first16. */
  static requestKey(timestamp: string, randomStr: string): string {
    let n: number = 0
    for (let i: number = 0; i < timestamp.length; i++) {
      const c: number = timestamp.charCodeAt(i)
      if (c >= 48 && c <= 57) n = (10 * n + (c - 48)) % 8
    }
    const prefix: string = n % 2 === 1 ? timestamp.slice(0, 6) : timestamp.slice(Math.max(0, timestamp.length - 6))
    return (prefix + randomStr).slice(0, 16)
  }

  static randomString(length: number, next: () => number = (): number => Math.floor(Math.random() * 36)): string {
    let out: string = ''
    for (let i: number = 0; i < length; i++) out += ElectricityCrypto.ALPHABET[Math.abs(next()) % 36]
    return out
  }

  static encrypt(value: string, key: string): string {
    const keyBytes: number[] = electricityUtf8(key)
    if (keyBytes.length !== 16) throw electricityServerError('电费加密密钥无效')
    return electricityBase64(electricityAesEncryptEcb(electricityUtf8(value), keyBytes))
  }

  static decrypt(value: string, key: string): string {
    const keyBytes: number[] = electricityUtf8(key)
    if (keyBytes.length !== 16) throw electricityServerError('电费解密密钥无效')
    const bytes: number[] | undefined = electricityFromBase64(value)
    if (bytes === undefined || bytes.length === 0 || bytes.length % 16 !== 0) throw electricityServerError('电费响应无法解密')
    return electricityUtf8Decode(electricityAesDecryptEcb(bytes, keyBytes))
  }
}

// --- pure AES-128 (ECB block; padding at mode level) ---

function electricityRotl8(v: number, n: number): number { return ((v << n) | (v >> (8 - n))) & 0xff }
function electricityGfMul(a: number, b: number): number {
  let p: number = 0; let x: number = a & 0xff; let y: number = b & 0xff
  for (let i: number = 0; i < 8; i++) {
    if ((y & 1) !== 0) p ^= x
    const hi: number = x & 0x80
    x = (x << 1) & 0xff
    if (hi !== 0) x ^= 0x1b
    y >>= 1
  }
  return p
}
function electricityGfPow(a: number, n: number): number {
  let result: number = 1; let base: number = a; let e: number = n
  while (e > 0) { if ((e & 1) !== 0) result = electricityGfMul(result, base); base = electricityGfMul(base, base); e >>= 1 }
  return result
}
const ELECTRICITY_SBOX: number[] = ((): number[] => {
  const box: number[] = []
  for (let i: number = 0; i < 256; i++) {
    const inv: number = i === 0 ? 0 : electricityGfPow(i, 254)
    let s: number = inv
    for (let k: number = 1; k <= 4; k++) s ^= electricityRotl8(inv, k)
    box.push((s ^ 0x63) & 0xff)
  }
  return box
})()
const ELECTRICITY_INV_SBOX: number[] = ((): number[] => {
  const box: number[] = new Array(256).fill(0) as number[]
  for (let i: number = 0; i < 256; i++) box[ELECTRICITY_SBOX[i]] = i
  return box
})()

function electricityKeyExpansion(key: number[]): number[] {
  const out: number[] = key.slice(0, 16)
  const rcon: number[] = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36]
  let i: number = 16
  while (out.length < 176) {
    let t: number[] = out.slice(out.length - 4, out.length)
    if (i % 16 === 0) {
      const first: number = t[0]
      t = [ELECTRICITY_SBOX[t[1]] ^ rcon[i / 16 - 1], ELECTRICITY_SBOX[t[2]], ELECTRICITY_SBOX[t[3]], ELECTRICITY_SBOX[first]]
    }
    for (let j: number = 0; j < 4; j++) out.push(out[i - 16 + j] ^ t[j])
    i += 4
  }
  return out
}

function electricityAesEncryptBlock(block: number[], roundKeys: number[]): number[] {
  const s: number[] = block.slice(0, 16)
  for (let i: number = 0; i < 16; i++) s[i] ^= roundKeys[i]
  for (let round: number = 1; round <= 10; round++) {
    for (let i: number = 0; i < 16; i++) s[i] = ELECTRICITY_SBOX[s[i]]
    for (let row: number = 1; row < 4; row++) {
      const v: number[] = [s[row], s[4 + row], s[8 + row], s[12 + row]]
      for (let c: number = 0; c < 4; c++) s[c * 4 + row] = v[(c + row) % 4]
    }
    if (round < 10) {
      for (let c: number = 0; c < 4; c++) {
        const i: number = c * 4
        const a: number = s[i], b: number = s[i + 1], cc: number = s[i + 2], d: number = s[i + 3]
        s[i] = electricityGfMul(a, 2) ^ electricityGfMul(b, 3) ^ cc ^ d
        s[i + 1] = a ^ electricityGfMul(b, 2) ^ electricityGfMul(cc, 3) ^ d
        s[i + 2] = a ^ b ^ electricityGfMul(cc, 2) ^ electricityGfMul(d, 3)
        s[i + 3] = electricityGfMul(a, 3) ^ b ^ cc ^ electricityGfMul(d, 2)
      }
    }
    const offset: number = round * 16
    for (let i: number = 0; i < 16; i++) s[i] ^= roundKeys[offset + i]
  }
  return s
}

function electricityAesDecryptBlock(block: number[], roundKeys: number[]): number[] {
  const s: number[] = block.slice(0, 16)
  for (let i: number = 0; i < 16; i++) s[i] ^= roundKeys[160 + i]
  for (let round: number = 9; round >= 0; round--) {
    for (let row: number = 1; row < 4; row++) {
      const v: number[] = [s[row], s[4 + row], s[8 + row], s[12 + row]]
      for (let c: number = 0; c < 4; c++) s[c * 4 + row] = v[(c + 4 - row) % 4]
    }
    for (let i: number = 0; i < 16; i++) s[i] = ELECTRICITY_INV_SBOX[s[i]]
    const offset: number = round * 16
    for (let i: number = 0; i < 16; i++) s[i] ^= roundKeys[offset + i]
    if (round > 0) {
      for (let c: number = 0; c < 4; c++) {
        const i: number = c * 4
        const a: number = s[i], b: number = s[i + 1], cc: number = s[i + 2], d: number = s[i + 3]
        s[i] = electricityGfMul(a, 14) ^ electricityGfMul(b, 11) ^ electricityGfMul(cc, 13) ^ electricityGfMul(d, 9)
        s[i + 1] = electricityGfMul(a, 9) ^ electricityGfMul(b, 14) ^ electricityGfMul(cc, 11) ^ electricityGfMul(d, 13)
        s[i + 2] = electricityGfMul(a, 13) ^ electricityGfMul(b, 9) ^ electricityGfMul(cc, 14) ^ electricityGfMul(d, 11)
        s[i + 3] = electricityGfMul(a, 11) ^ electricityGfMul(b, 13) ^ electricityGfMul(cc, 9) ^ electricityGfMul(d, 14)
      }
    }
  }
  return s
}

function electricityAesEncryptEcb(input: number[], key: number[]): number[] {
  const pad: number = 16 - (input.length % 16)
  const bytes: number[] = input.slice()
  for (let i: number = 0; i < pad; i++) bytes.push(pad)
  const ks: number[] = electricityKeyExpansion(key)
  const out: number[] = []
  for (let off: number = 0; off < bytes.length; off += 16) {
    const block: number[] = bytes.slice(off, off + 16)
    const e: number[] = electricityAesEncryptBlock(block, ks)
    for (let i: number = 0; i < 16; i++) out.push(e[i])
  }
  return out
}

function electricityAesDecryptEcb(input: number[], key: number[]): number[] {
  const ks: number[] = electricityKeyExpansion(key)
  let out: number[] = []
  for (let off: number = 0; off < input.length; off += 16) {
    const d: number[] = electricityAesDecryptBlock(input.slice(off, off + 16), ks)
    for (let i: number = 0; i < 16; i++) out.push(d[i])
  }
  const pad: number = out.length > 0 ? out[out.length - 1] : 0
  if (pad < 1 || pad > 16 || pad > out.length) throw electricityServerError('电费响应无法解密')
  for (let i: number = 0; i < pad; i++) if (out[out.length - 1 - i] !== pad) throw electricityServerError('电费响应无法解密')
  out = out.slice(0, out.length - pad)
  return out
}

export function electricityUtf8(text: string): number[] {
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

export function electricityUtf8Decode(bytes: number[]): string {
  let out: string = ''
  for (let i: number = 0; i < bytes.length;) {
    const b: number = bytes[i]
    if (b < 0x80) { out += String.fromCharCode(b); i++ }
    else if (b < 0xe0) { out += String.fromCharCode(((b & 31) << 6) | (bytes[i + 1] & 63)); i += 2 }
    else if (b < 0xf0) { out += String.fromCharCode(((b & 15) << 12) | ((bytes[i + 1] & 63) << 6) | (bytes[i + 2] & 63)); i += 3 }
    else { const cp: number = ((b & 7) << 18) | ((bytes[i + 1] & 63) << 12) | ((bytes[i + 2] & 63) << 6) | (bytes[i + 3] & 63); out += String.fromCodePoint(cp); i += 4 }
  }
  return out
}

const ELECTRICITY_B64: string = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
export function electricityBase64(bytes: number[]): string {
  let out: string = ''
  for (let i: number = 0; i < bytes.length; i += 3) {
    const a: number = bytes[i] & 255; const b: number = i + 1 < bytes.length ? bytes[i + 1] & 255 : 0; const c: number = i + 2 < bytes.length ? bytes[i + 2] & 255 : 0
    out += ELECTRICITY_B64[a >> 2] + ELECTRICITY_B64[((a & 3) << 4) | (b >> 4)]
    out += i + 1 < bytes.length ? ELECTRICITY_B64[((b & 15) << 2) | (c >> 6)] : '='
    out += i + 2 < bytes.length ? ELECTRICITY_B64[c & 63] : '='
  }
  return out
}
export function electricityFromBase64(text: string): number[] | undefined {
  const clean: string = text.replace(/\s+/g, '')
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 === 1) return undefined
  const out: number[] = []
  for (let i: number = 0; i < clean.length; i += 4) {
    const a: number = ELECTRICITY_B64.indexOf(clean[i]); const b: number = ELECTRICITY_B64.indexOf(clean[i + 1])
    const c: number = clean[i + 2] === '=' || clean[i + 2] === undefined ? -1 : ELECTRICITY_B64.indexOf(clean[i + 2])
    const d: number = clean[i + 3] === '=' || clean[i + 3] === undefined ? -1 : ELECTRICITY_B64.indexOf(clean[i + 3])
    if (a < 0 || b < 0) return undefined
    out.push(((a << 2) | (b >> 4)) & 255)
    if (c >= 0) out.push((((b & 15) << 4) | (c >> 2)) & 255)
    if (d >= 0) out.push((((c & 3) << 6) | d) & 255)
  }
  return out
}

// ---------------------------------------------------------------------------
// ElectricityParser port (ServiceParsers.swift 5-172)
// ---------------------------------------------------------------------------

function eText(dict: Record<string, unknown>, key: string): string {
  const raw: unknown = dict[key]
  if (raw === undefined || raw === null) return ''
  if (typeof raw === 'string') { const t: string = raw.trim(); return t === 'null' ? '' : t }
  if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw)
  return ''
}
function eFirstText(dict: Record<string, unknown>, keys: string[]): string {
  for (let i: number = 0; i < keys.length; i++) { const t: string = eText(dict, keys[i]); if (t !== '') return t }
  return ''
}
function eNumber(dict: Record<string, unknown>, key: string): number | undefined {
  const raw: unknown = dict[key]
  if (raw === undefined || raw === null) return undefined
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw
  if (typeof raw === 'string' && raw.trim() !== '') { const n: number = Number(raw.trim()); if (Number.isFinite(n)) return n }
  return undefined
}
function eDict(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}
function eArr(value: unknown): unknown[] | undefined { return Array.isArray(value) ? value as unknown[] : undefined }

function eIsRoomNotFound(message: string): boolean {
  return /(?:学号|账号|帐户|账户).{0,20}(?:查不到|找不到|查无|不存在|未找到|没有|未绑定|有误|错误|无效)|(?:查不到|找不到|查无|不存在|未找到).{0,20}(?:学号|账号|帐户|账户)|(?:未查询到|没有|查询不到).{0,12}(?:房间|宿舍)/.test(message)
}
function eUnrecognizedOrNotFound(message: string): ElectricityParseResult {
  return eIsRoomNotFound(message) ? new ElectricityParseResult('roomNotFound', undefined, message) : new ElectricityParseResult('unrecognized', undefined, message)
}
function eIsPoweredOn(status: unknown): boolean {
  if (typeof status === 'number') return status === 1
  if (typeof status === 'string') return status.trim() === '1'
  return false
}
function eSelectElectricMeter(array: unknown[] | undefined): Record<string, unknown> | undefined {
  if (array === undefined || array.length === 0) return undefined
  const items: Record<string, unknown>[] = []
  for (let i: number = 0; i < array.length; i++) { const item: Record<string, unknown> | undefined = eDict(array[i]); if (item) items.push(item) }
  if (items.length === 0) return undefined
  for (let i: number = 0; i < items.length; i++) {
    const it: Record<string, unknown> = items[i]
    const bt: string = eText(it, 'businesstype') !== '' ? eText(it, 'businesstype') : eText(it, 'businessType')
    const dev: string = eText(it, 'devicename') !== '' ? eText(it, 'devicename') : eText(it, 'deviceName')
    if (bt === '0' && !dev.includes('空调')) return it
  }
  for (let i: number = 0; i < items.length; i++) {
    const it: Record<string, unknown> = items[i]
    const bt: string = eText(it, 'businesstype') !== '' ? eText(it, 'businesstype') : eText(it, 'businessType')
    const acc: string = eText(it, 'accode') !== '' ? eText(it, 'accode') : eText(it, 'ecardacccode')
    if (bt === '0' || acc.startsWith('51101') || acc.startsWith('51102')) return it
  }
  return items[0]
}
function eParseRoom(room: Record<string, unknown>): ElectricityRoom | undefined {
  const name: string = eText(room, 'roomfullname') !== '' ? eText(room, 'roomfullname') : eText(room, 'roomnum')
  if (name === '') return undefined
  const details: unknown[] | undefined = eArr(room['detaillist'])
  const detail: Record<string, unknown> | undefined = eSelectElectricMeter(details)
  if (detail !== undefined) {
    let used: number
    if (detail['use'] !== undefined) { const u: number | undefined = eNumber(detail, 'use'); if (u === undefined) return undefined; used = u }
    else used = eNumber(detail, 'todayuse') ?? 0
    const remaining: number | undefined = eNumber(detail, 'odd')
    if (remaining === undefined) return undefined
    const out: ElectricityRoom = new ElectricityRoom()
    out.roomName = name; out.usedKwh = used; out.remainingKwh = remaining; out.isPoweredOn = eIsPoweredOn(detail['status']); out.roomVerify = eText(room, 'roomverify')
    return out
  }
  const mods: unknown[] | undefined = eArr(room['modlist']) ?? eArr(room['modList'])
  const mod: Record<string, unknown> | undefined = eSelectElectricMeter(mods)
  if (mod !== undefined) {
    let used: number
    if (mod['use'] !== undefined) { const u: number | undefined = eNumber(mod, 'use'); if (u === undefined) return undefined; used = u }
    else used = eNumber(mod, 'todayuse') ?? eNumber(mod, 'todayUse') ?? 0
    const remaining: number | undefined = eNumber(mod, 'odd') ?? eNumber(mod, 'remaining')
    if (remaining === undefined) return undefined
    const out: ElectricityRoom = new ElectricityRoom()
    out.roomName = name; out.usedKwh = used; out.remainingKwh = remaining; out.isPoweredOn = eIsPoweredOn(mod['status']); out.roomVerify = eText(room, 'roomverify')
    return out
  }
  return undefined
}

function eDecodeDocument(raw: string): unknown {
  let currentText: string = raw
  for (let i: number = 0; i < 4; i++) {
    let obj: unknown
    try { obj = JSON.parse(currentText) as unknown } catch { return undefined }
    if (typeof obj === 'string') { currentText = obj; continue }
    return obj
  }
  return undefined
}

function eParsePayload(payload: Record<string, unknown>, fetchedAt: number, message: string): ElectricityParseResult {
  if (Object.prototype.hasOwnProperty.call(payload, 'roomlist')) {
    const list: unknown[] | undefined = eArr(payload['roomlist'])
    if (list === undefined) return eUnrecognizedOrNotFound(message)
    if (list.length === 0) return new ElectricityParseResult('notBound', undefined, message)
    const rooms: ElectricityRoom[] = []
    for (let i: number = 0; i < list.length; i++) {
      const d: Record<string, unknown> | undefined = eDict(list[i])
      if (!d) return eUnrecognizedOrNotFound(message)
      const room: ElectricityRoom | undefined = eParseRoom(d)
      if (room === undefined) return eUnrecognizedOrNotFound(message)
      rooms.push(room)
    }
    const snap: ElectricitySnapshot = new ElectricitySnapshot(); snap.rooms = rooms; snap.fetchedAt = fetchedAt
    return new ElectricityParseResult('success', snap, message)
  }
  if (eText(payload, 'existflag') === '0' && payload['detaillist'] === undefined && payload['modlist'] === undefined) {
    return new ElectricityParseResult('notBound', undefined, message)
  }
  const room: ElectricityRoom | undefined = eParseRoom(payload)
  if (room === undefined) return eUnrecognizedOrNotFound(message)
  const snap: ElectricitySnapshot = new ElectricitySnapshot(); snap.rooms = [room]; snap.fetchedAt = fetchedAt
  return new ElectricityParseResult('success', snap, message)
}

function eParseRoot(root: unknown, fetchedAt: number): ElectricityParseResult {
  let current: unknown = root
  let outerMessage: string = ''
  for (let i: number = 0; i < 3; i++) {
    const dict: Record<string, unknown> | undefined = eDict(current)
    if (!dict) return new ElectricityParseResult('unrecognized')
    const msg: string = eFirstText(dict, ['message_', 'message', 'msg'])
    if (msg !== '') outerMessage = msg
    const body: unknown = dict['body']
    if (body === undefined) return eParsePayload(dict, fetchedAt, outerMessage)
    if (eDict(body) !== undefined) { current = body; continue }
    if (typeof body === 'string') {
      if (body.trim() === '' && eIsRoomNotFound(outerMessage)) return new ElectricityParseResult('roomNotFound', undefined, outerMessage)
      const decoded: unknown = eDecodeDocument(body)
      if (decoded === undefined) return new ElectricityParseResult('malformed')
      current = decoded; continue
    }
    return eUnrecognizedOrNotFound(outerMessage)
  }
  return new ElectricityParseResult('unrecognized')
}

function electricityFromNishi(res: NishiElectricityParseResult): ElectricityParseResult {
  if (res.kind !== 'success') {
    return new ElectricityParseResult(res.kind)
  }
  const rooms: ElectricityRoom[] = []
  const srcRooms: ReadonlyArray<NishiElectricityRoom> = res.snapshot.rooms
  for (let i: number = 0; i < srcRooms.length; i++) {
    const src: NishiElectricityRoom = srcRooms[i]
    const room: ElectricityRoom = new ElectricityRoom()
    room.roomName = src.roomName
    room.usedKwh = src.usedKwh
    room.remainingKwh = src.remainingKwh
    room.isPoweredOn = src.isPoweredOn
    room.roomVerify = src.roomVerify
    rooms.push(room)
  }
  const snap: ElectricitySnapshot = new ElectricitySnapshot()
  snap.rooms = rooms
  snap.fetchedAt = res.snapshot.fetchedAt
  return new ElectricityParseResult('success', snap)
}

function electricityParseResultsEqual(a: ElectricityParseResult, b: ElectricityParseResult): boolean {
  if (a.kind !== b.kind) {
    return false
  }
  if (a.kind !== 'success') {
    return true
  }
  if (a.snapshot === undefined || b.snapshot === undefined) {
    return a.snapshot === b.snapshot
  }
  if (a.snapshot.fetchedAt !== b.snapshot.fetchedAt) {
    return false
  }
  if (a.snapshot.rooms.length !== b.snapshot.rooms.length) {
    return false
  }
  for (let i: number = 0; i < a.snapshot.rooms.length; i++) {
    const ra: ElectricityRoom = a.snapshot.rooms[i]
    const rb: ElectricityRoom = b.snapshot.rooms[i]
    if (
      ra.roomName !== rb.roomName ||
      ra.usedKwh !== rb.usedKwh ||
      ra.remainingKwh !== rb.remainingKwh ||
      ra.isPoweredOn !== rb.isPoweredOn ||
      ra.roomVerify !== rb.roomVerify
    ) {
      return false
    }
  }
  return true
}

export function electricityParse(raw: string, fetchedAt: number = Date.now()): ElectricityParseResult {
  return NishiRollout.execute<ElectricityParseResult>(
    'electricity',
    (): ElectricityParseResult => {
      const doc: unknown = eDecodeDocument(raw)
      if (doc === undefined) return new ElectricityParseResult('malformed')
      return eParseRoot(doc, fetchedAt)
    },
    (): ElectricityParseResult => electricityFromNishi(nishiElectricityParse(raw, fetchedAt)),
    electricityParseResultsEqual
  )
}

export function electricityParseJsonObject(root: Record<string, unknown>, fetchedAt: number = Date.now()): ElectricityParseResult {
  return eParseRoot(root, fetchedAt)
}

// ---------------------------------------------------------------------------
// Response envelope decrypt + area/bind parser
// ---------------------------------------------------------------------------

/** iOS ElectricityClient.decryptEnvelope (131-153): decrypt if shape fits, then unwrap result_/body. */
export function electricityDecryptEnvelope(raw: string): string {
  let root: Record<string, unknown> | undefined
  try { root = eDict(JSON.parse(raw) as unknown) } catch { return raw }
  if (!root) return raw
  const encrypted: string = typeof root['encryptData'] === 'string' ? root['encryptData'] as string : ''
  if (encrypted === '') return raw
  const ts: string = typeof root['timestamp'] === 'string' ? root['timestamp'] as string : (typeof root['timestamp'] === 'number' ? String(root['timestamp']) : '')
  const rs: string = typeof root['randomStr'] === 'string' ? root['randomStr'] as string : ''
  if (ts === '' || rs === '') return raw
  let clear: string
  try { clear = ElectricityCrypto.decrypt(encrypted, ElectricityCrypto.requestKey(ts, rs)) } catch { return raw }
  let env: Record<string, unknown> | undefined
  try { env = eDict(JSON.parse(clear) as unknown) } catch { return clear }
  if (!env) return clear
  const r: unknown = env['result_']
  if (!(r === 'true' || r === true)) return clear
  const body: unknown = env['body']
  if (typeof body === 'string') return body
  if (eDict(body) !== undefined) return JSON.stringify(body)
  return clear
}

/** iOS ElectricityClient.unwrap (182-207). */
export function electricityUnwrap(raw: string): Record<string, unknown> | undefined {
  let current: unknown
  try { current = JSON.parse(raw) as unknown } catch { return undefined }
  for (let i: number = 0; i < 3; i++) {
    if (typeof current === 'string') {
      try { current = JSON.parse(current) as unknown } catch { return undefined }
    } else if (eDict(current) !== undefined) {
      const dict: Record<string, unknown> = current as Record<string, unknown>
      const r: unknown = dict['result_']
      if (r === false || (typeof r === 'string' && r.toLowerCase() === 'false')) return dict
      const bs: unknown = dict['body']
      if (typeof bs === 'string' && bs !== '') { try { current = JSON.parse(bs) as unknown } catch { return undefined } }
      else if (eDict(bs) !== undefined) current = bs
      else if (Array.isArray(bs)) return { data: bs }
      else return dict
    } else if (Array.isArray(current)) return { data: current }
    else return undefined
  }
  return eDict(current)
}

function eIntVal(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value)
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value.trim()))) return Math.trunc(Number(value.trim()))
  return undefined
}
function eStrVal(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  const s: string = typeof value === 'string' ? value.trim() : String(value).trim()
  return s === '' || s === 'null' ? undefined : s
}

export function electricityParseAreas(raw: string, command: string): ElectricityArea[] {
  const root: Record<string, unknown> | undefined = electricityUnwrap(raw)
  if (!root) return []
  const keys: string[] = ['data', 'list', 'zonelist', 'buildlist', 'floorlist', 'roomnumlist', 'rows']
  let arr: unknown[] | undefined
  for (let i: number = 0; i < keys.length; i++) {
    const candidate: unknown[] | undefined = eArr(root[keys[i]])
    if (candidate !== undefined) { arr = candidate; break }
  }
  if (arr === undefined) return []
  const out: ElectricityArea[] = []
  for (let i: number = 0; i < arr.length; i++) {
    const item: Record<string, unknown> | undefined = eDict(arr[i])
    if (!item) continue
    const idKeys: string[] = ['id', 'value', 'zoneid', 'buildid', 'floorid', 'roomnum', 'room_num']
    let id: number | undefined = undefined
    for (let k: number = 0; k < idKeys.length; k++) { const v: number | undefined = eIntVal(item[idKeys[k]]); if (v !== undefined) { id = v; break } }
    if (id === undefined) continue
    const nameKeys: string[] = ['name', 'label', 'zonename', 'buildname', 'floorname', 'roomname', 'roomfullname']
    let name: string = ''
    for (let k: number = 0; k < nameKeys.length; k++) { const v: string | undefined = eStrVal(item[nameKeys[k]]); if (v !== undefined && v !== '') { name = v; break } }
    const area: ElectricityArea = new ElectricityArea()
    area.id = id; area.name = name === '' ? String(id) : name; area.command = command
    area.roomVerify = eStrVal(item['roomverify']) ?? ''
    out.push(area)
  }
  return out
}

export function electricityParseBind(raw: string): ElectricityBindOutcome {
  const root: Record<string, unknown> | undefined = electricityUnwrap(raw)
  if (!root || root['encryptData'] !== undefined) return new ElectricityBindOutcome('unavailable')
  const code: number | undefined = eIntVal(root['result']) !== undefined ? eIntVal(root['result']) : eIntVal(root['code_'])
  let msg: string = eStrVal(root['message']) ?? eStrVal(root['msg']) ?? eStrVal(root['message_']) ?? ''
  if (code !== undefined && code !== 0) return new ElectricityBindOutcome('failed', '', msg === '' ? '绑定失败，请检查房间信息' : msg)
  const res: unknown = root['result_']
  if (res === false || (typeof res === 'string' && res.toLowerCase() === 'false')) return new ElectricityBindOutcome('failed', '', msg === '' ? '绑定失败，请检查房间信息' : msg)
  if (code === undefined && res !== true && res !== 'true' && !eStrVal(root['roomfullname'])) {
    return new ElectricityBindOutcome('unavailable')
  }
  return new ElectricityBindOutcome('success', eStrVal(root['roomfullname']) ?? '房间', '')
}

// ---------------------------------------------------------------------------
// ElectricityClient
// ---------------------------------------------------------------------------

export interface ElectricityClientOptions {
  baseUrl?: string
  command?: string
  now?: () => number
  randomString?: () => string
}

export class ElectricityClient {
  private wire: ElectricityWire
  private baseUrl: string
  private command: string
  private now: () => number
  private randomString: () => string

  constructor(wire: ElectricityWire, options: ElectricityClientOptions = {}) {
    this.wire = wire
    this.baseUrl = (options.baseUrl ?? ELECTRICITY_DEFAULT_BASE).replace(/\/+$/, '')
    this.command = options.command ?? ELECTRICITY_DEFAULT_COMMAND
    this.now = options.now ?? ((): number => Date.now())
    this.randomString = options.randomString ?? ((): string => ElectricityCrypto.randomString(10))
  }

  private timestamp17(): string {
    const d: Date = new Date(this.now() + 8 * 3600 * 1000)
    const p2 = (n: number): string => n < 10 ? '0' + n : String(n)
    return d.getUTCFullYear().toString() + p2(d.getUTCMonth() + 1) + p2(d.getUTCDate()) +
      p2(d.getUTCHours()) + p2(d.getUTCMinutes()) + p2(d.getUTCSeconds()) + '000'
  }

  /** iOS ElectricityClient.post (78-129). */
  private async post(method: string, param: Record<string, unknown>, account: string, command: string = this.command,
    preserveTimestamp: boolean = false): Promise<string> {
    const timestamp: string = String(Math.trunc(this.now()))
    const randomStr: string = this.randomString()
    const fullParam: Record<string, unknown> = {}
    Object.keys(param).forEach((k: string) => { fullParam[k] = param[k] })
    fullParam['cmd'] = method
    fullParam['account'] = account
    if (!preserveTimestamp || fullParam['timestamp'] === undefined) fullParam['timestamp'] = timestamp
    const paramStr: string = JSON.stringify(fullParam)
    const envelope: Record<string, unknown> = { param: paramStr, customercode: ELECTRICITY_SCHOOL_CODE, method: method, command: command }
    const envStr: string = JSON.stringify(envelope)
    const key: string = ElectricityCrypto.requestKey(timestamp, randomStr)
    const encrypted: string = ElectricityCrypto.encrypt(envStr, key)
    let body: string = ''
    const pairs: [string, string][] = [['encryptData', encrypted], ['randomStr', randomStr], ['timestamp', timestamp], ['method', method]]
    for (let i: number = 0; i < pairs.length; i++) {
      if (i > 0) body += '&'
      body += pairs[i][0] + '=' + formEncodeValue(pairs[i][1])
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'User-Agent': ELECTRICITY_USER_AGENT,
      'Accept': 'application/json, text/plain, */*',
      'Origin': ELECTRICITY_DEFAULT_BASE,
      'X-Requested-With': 'com.newcapec.mobile.ncp',
      'Referer': 'https://xqh5.17wanxiao.com/userwaterelecmini/index.html'
    }
    let reply: ElectricityHttpReply
    try { reply = await this.wire.send(new ElectricityHttpRequest('POST', this.baseUrl + ELECTRICITY_SERVLET_PATH, headers, body)) }
    catch { throw electricityNetworkError() }
    if (reply.status < 200 || reply.status > 299) throw electricityServerError('宿舍电费接口暂时不可用')
    const raw: string = reply.body.trim()
    if (raw === '') throw electricityServerError('宿舍电费接口返回为空')
    return electricityDecryptEnvelope(raw)
  }

  async fetchRooms(account: string): Promise<ElectricityParseResult> {
    const raw: string = await this.post('getbindroom', { account: account }, account)
    return electricityParse(raw)
  }

  async roomDetail(account: string, roomVerify: string): Promise<ElectricityParseResult> {
    const acct: string = account === '' ? ELECTRICITY_FALLBACK_ACCOUNT : account
    const raw: string = await this.post('h5_getstuindexpage', { roomverify: roomVerify, timestamp: this.timestamp17() }, acct, this.command, true)
    return electricityParse(raw)
  }

  async zones(account: string): Promise<ElectricityArea[]> {
    const acct: string = account === '' ? ELECTRICITY_FALLBACK_ACCOUNT : account
    const raw: string = await this.post('getzonelist', {}, acct)
    return electricityParseAreas(raw, this.command)
  }

  async buildings(account: string, zoneId: number, command: string = this.command): Promise<ElectricityArea[]> {
    const acct: string = account === '' ? ELECTRICITY_FALLBACK_ACCOUNT : account
    const raw: string = await this.post('getbuildlist', { zoneid: zoneId }, acct, command)
    return electricityParseAreas(raw, command)
  }

  async floors(account: string, buildId: number, command: string = this.command): Promise<ElectricityArea[]> {
    const acct: string = account === '' ? ELECTRICITY_FALLBACK_ACCOUNT : account
    const raw: string = await this.post('getfloorlist', { buildid: buildId }, acct, command)
    return electricityParseAreas(raw, command)
  }

  async rooms(account: string, floorId: number, command: string = this.command): Promise<ElectricityArea[]> {
    const acct: string = account === '' ? ELECTRICITY_FALLBACK_ACCOUNT : account
    const raw: string = await this.post('getroomnumlist', { floorid: floorId }, acct, command)
    return electricityParseAreas(raw, command)
  }

  async bindRoom(account: string, zoneId: number, buildId: number, floorId: number, roomNum: number,
    command: string = this.command): Promise<ElectricityBindOutcome> {
    const raw: string = await this.post('bindroom', { zoneid: zoneId, buildid: buildId, floorid: floorId, roomnum: roomNum }, account, command)
    return electricityParseBind(raw)
  }
}

function formEncodeValue(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c: string): string => '%' + c.charCodeAt(0).toString(16).toUpperCase())
}

/** iOS ElectricityBuildingSearch normalize/matches — small match helper for binding UI. */
export function electricityBuildingNormalize(text: string): string {
  if (text.trim() === '') return ''
  let s: string = text.toLowerCase()
  const digits: Record<string, string> = { '零': '0', '〇': '0', '一': '1', '壹': '1', '二': '2', '两': '2', '贰': '2', '三': '3', '叁': '3', '四': '4', '肆': '4', '五': '5', '伍': '5', '六': '6', '陆': '6', '七': '7', '柒': '7', '八': '8', '捌': '8', '九': '9', '玖': '9' }
  s = s.replace(/二十/g, '20').replace(/十([一二三四五六七八九])/g, (_m: string, a: string): string => '1' + (digits[a] ?? '0'))
    .replace(/([二三四五六七八九])十([一二三四五六七八九])/g, (_m: string, a: string, b: string): string => (digits[a] ?? '0') + (digits[b] ?? '0'))
    .replace(/([二三四五六七八九])十/g, (_m: string, a: string): string => (digits[a] ?? '0') + '0').replace(/十/g, '10')
  s = s.replace(/[零〇一壹二两贰三叁四肆五伍六陆七柒八捌九玖]/g, (c: string): string => digits[c] ?? c)
  for (const token of ['校区', '学生公寓', '公寓楼', '宿舍楼', '公寓', '宿舍']) s = s.split(token).join(token === '校区' ? '区' : '')
  s = s.replace(/[\s_\-·()（）]+/g, '').replace(/第(?=\d)/g, '').replace(/(\d+)(?:号楼|号栋|号|栋|楼|#)+/g, '$1#')
  return s
}
export function electricityBuildingMatches(query: string, zoneName: string, buildName: string): boolean {
  const q: string = electricityBuildingNormalize(query)
  if (q === '') return true
  let combined: string = electricityBuildingNormalize(zoneName + ' ' + buildName)
  if (combined.includes(q)) return true
  let expanded: string = combined
  if (zoneName.includes('怡馨') || buildName.includes('怡馨') || zoneName.includes('西') || buildName.includes('西')) expanded += '西区怡馨'
  if (zoneName.includes('尚德') || buildName.includes('尚德') || zoneName.includes('东') || buildName.includes('东')) expanded += '东区尚德'
  return expanded.includes(q)
}

/**
 * Adapter to the existing ElectricityParity.ets view model (ServiceParityModel.ts):
 * ElectricityRoom { name, remaining, used, power, verify } and ElectricitySnapshot {rooms,fetchedAt,offline}.
 * Only a successful parsed snapshot becomes one; no data is invented for errors.
 */
export class ElectricityParityRoom {
  name: string = ''
  remaining: number = 0
  used: number = 0
  power: string = ''
  verify: string = ''
}

export class ElectricityParitySnapshot {
  rooms: ElectricityParityRoom[] = []
  fetchedAt: number = 0
  offline: boolean = false
}

export function electricityToParitySnapshot(result: ElectricityParseResult, offline: boolean = false): ElectricityParitySnapshot | undefined {
  if (result.kind !== 'success' || result.snapshot === undefined) return undefined
  const out: ElectricityParitySnapshot = new ElectricityParitySnapshot()
  out.fetchedAt = result.snapshot.fetchedAt
  out.offline = offline
  for (let i: number = 0; i < result.snapshot.rooms.length; i++) {
    const src: ElectricityRoom = result.snapshot.rooms[i]
    const room: ElectricityParityRoom = new ElectricityParityRoom()
    room.name = src.roomName
    room.remaining = src.remainingKwh
    room.used = src.usedKwh
    room.power = src.isPoweredOn ? '供电' : '断电'
    room.verify = src.roomVerify
    out.rooms.push(room)
  }
  return out
}

export class ElectricitySearch {
  buildings: ElectricityZoneBuilding[] = []
  skippedZone: boolean = false
}

// Each zone may use a different backend. Keep the command with the selection for floor, room and binding calls.
export async function searchElectricity(client: ElectricityClient, input: string, query: string,
  active: () => boolean): Promise<ElectricitySearch> {
  const result = new ElectricitySearch()
  const account = electricityAccountNormalize(input)
  const seen = new Set<string>()
  const zones = await client.zones(account)
  for (const zone of zones) {
    const primary = zone.command || ELECTRICITY_DEFAULT_COMMAND
    const commands = primary === ELECTRICITY_ALT_COMMAND ? [primary] : [primary, ELECTRICITY_ALT_COMMAND]
    for (const command of commands) {
      if (!active()) return result
      try {
        const buildings = await client.buildings(account, zone.id, command)
        for (const building of buildings) {
          const key = zone.id + '-' + building.id + '-' + building.command
          if (seen.has(key) || !electricityBuildingMatches(query, zone.name, building.name)) continue
          seen.add(key)
          const item = new ElectricityZoneBuilding()
          item.zone = zone
          item.building = building
          result.buildings.push(item)
        }
      } catch { result.skippedZone = true }
    }
  }
  return result
}
