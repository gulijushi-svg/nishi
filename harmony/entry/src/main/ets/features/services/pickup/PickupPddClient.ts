// Pinduoduo QR login + Duoduo Station protocol client ported from Android PR #62
// (PddQrClient.kt, PddAdapter.kt). Pure TS, no @kit.* imports.

import { NishiRollout } from '../../../core/NishiRollout'
import {
  CodeTypeCases as NishiCodeTypeCases,
  ExpressStatusCases as NishiExpressStatusCases,
  IdentityCode as NishiIdentityCode,
  PddPickupParsed as NishiPddPickupParsed,
  PlatformCases as NishiPlatformCases,
  parsePddIdentity as nishiParsePddIdentity,
  parsePddPickup as nishiParsePddPickup,
  sanitizePddError as nishiSanitizePddError
} from '../../../generated/NishiPickup'
import type {
  CodeType as NishiCodeType,
  ExpressStatus as NishiExpressStatus,
  Platform as NishiPlatform
} from '../../../generated/NishiPickup'
import {
  PddQrInfo, PddQuizOption, PddQuizQuestion, PickupAntiContent, PickupCredential, PickupCrypto,
  PickupExpressDetail, PickupExpressItem, PickupHttpReply, PickupHttpRequest, PickupIdentityCode,
  PickupPlatformError, PickupTrackPoint, PickupWire, asJsonObj, jsonArr, jsonBool, jsonNum,
  jsonObj, jsonStr, parseChinaDateTimeMs, parseJsonObject, parseSetCookieMap, pickupDelay,
  usablePickupCode
} from './PickupModels'

export const PDD_PROXY_BASE: string = 'https://mobile.yangkeduo.com/proxy/api'
export const PDD_QR_SCENE: string = 'AUTH_LOGIN'
export const PDD_QR_APP_ID: number = 512
export const PDD_KEY_CHARSET: string = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
export const PDD_RSA_N_HEX: string =
  '00B5F32E7F62AC544E16C185366CC4D743A28C6D23D94648862530A1A984090ED6B59C6C8F04C487424' +
  '5F26C9693C8085AE5E36A411D29D769C2210FFEDFE330254812D88C559E9618AE945FD4AD197FE8E4C14' +
  '8B439F3C277E78B38B90058759C8EAC3E67C7A6EB4B3B76650971BCA6B6E41FC74437A4012ECE410D8B0' +
  'AD194C1B5CDD8BED891670274A4F88AAA4438361A384A5CA89EA6DBAB27E7934A5B82EFD5854D1148031' +
  '95572EAC50908C9335A523B81AD0C5AFA8E50C626B403965F2622CF38BDD2246A807B552D7344D6EE1A6' +
  'E30A4E3B3A4A94C6CA76C3A96782639521FF91D3C0C076150F117DEE1E36E0A35E8A50AC1A465686DAD1' +
  'AB7078592C1'
export const PDD_WX_UA: string =
  'Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Version/4.0 Chrome/116.0.0.0 Mobile Safari/537.36 MicroMessenger/8.0.49'

const API_STATION_PACKAGE: string = '/api/express_trackbox/station/package'
const API_ASSISTANT_LIST: string = '/api/express_trackbox/list'
const API_TRACKING_SEARCH: string = '/api/express_trackbox/express/tracking/search'
const API_SHIPPING_TRACK: string = '/api/express/dsd/trackbox/shipping/track'
const API_IDENTIFICATION_CODE: string = '/api/express_trackbox/generate_identification_code'

const PAGE_DELAY_MS: number = 2200
const SOURCE_DELAY_MS: number = 1500
const MIN_REQUEST_GAP_MS: number = 1500
const RATE_LIMIT_BACKOFFS_MS: number[] = [2800, 5500]
const MAIN_TRACK_COOLDOWN_MS: number = 90000

const STATION_ARRIVE_RE: RegExp = /到达\[([^\]]+)\]([^，。\s]{2,25})/
const STATION_DELIVERY_CONTEXT_RE: RegExp = /投递|派送|代收|驿站|放至|存放/
const STATION_BRACKET_RE: RegExp = /【([^】]+)】/
const DESCRIPTION_CODE_RE: RegExp = /(?:取件码|取货码|提货码|取件凭据)[:：\s]*([A-Za-z0-9-]{3,16})(?![A-Za-z0-9*＊-])/

export class PddCheckResult {
  status: string = 'waiting' // 'waiting' | 'expired' | 'ticket'
  ticket: string = ''
}

export class PddAuthResult {
  status: string = 'ok' // 'ok' | 'need_verify'
  credential: PickupCredential | undefined = undefined
  verifyAuthToken: string = ''
}

export class PddPreCk {
  serverTime: number = 0
  salt: string = ''
}

export class PddPickupParsed {
  status: string = 'UNKNOWN'
  code: string = ''
}

function pddPlatformFromNishi(platform: NishiPlatform): string {
  if (platform === NishiPlatformCases.Pdd) return 'pdd'
  if (platform === NishiPlatformCases.Taobao) return 'taobao'
  return 'sf'
}

function pddCodeTypeFromNishi(codeType: NishiCodeType): string {
  if (codeType === NishiCodeTypeCases.Qr) return 'QR'
  if (codeType === NishiCodeTypeCases.ImageUrl) return 'IMAGE_URL'
  return 'BARCODE'
}

function pddStatusFromNishi(status: NishiExpressStatus): string {
  if (status === NishiExpressStatusCases.WaitPickup) return 'WAIT_PICKUP'
  if (status === NishiExpressStatusCases.InTransit) return 'IN_TRANSIT'
  if (status === NishiExpressStatusCases.Picked) return 'PICKED'
  if (status === NishiExpressStatusCases.Timeout) return 'TIMEOUT'
  return 'UNKNOWN'
}

function pddIdentityEqual(a: PickupIdentityCode | undefined, b: PickupIdentityCode | undefined): boolean {
  if (a === undefined || b === undefined) return a === b
  return a.platform === b.platform && a.type === b.type && a.content === b.content && a.expireAt === b.expireAt
}

function pddPickupEqual(a: PddPickupParsed, b: PddPickupParsed): boolean {
  return a.status === b.status && a.code === b.code
}

export function pddSanitizeError(rawMsg: string, errCode: string): string {
  return NishiRollout.execute<string>(
    'pickup',
    (): string => {
      const clean: string = rawMsg.replace(/\s+/g, ' ').trim()
      const unsafe: boolean = clean === '' || clean.length > 40 ||
        clean.indexOf('{') >= 0 || clean.indexOf('}') >= 0 || clean.indexOf('"') >= 0 ||
        /https?:\/\//i.test(clean) || /1\d{2}\*{2,6}\d{2,4}/.test(clean) ||
        /1\d{10}/.test(clean) || /\d{7,}/.test(clean) ||
        /token|cookie|uid|uin|access/i.test(clean)
      return unsafe ? '拼多多请求失败（错误码 ' + errCode + '）' : clean + ' (' + errCode + ')'
    },
    (): string => nishiSanitizePddError(rawMsg, errCode),
    (a: string, b: string): boolean => a === b
  )
}

export function pddParseIdentity(result: Record<string, Object> | undefined, requestedAt: number): PickupIdentityCode {
  const parsed: PickupIdentityCode | undefined = NishiRollout.execute<PickupIdentityCode | undefined>(
    'pickup',
    (): PickupIdentityCode | undefined => {
      if (result === undefined) return undefined
      const rawCode: Object | undefined = result['identification_code']
      const code: string = typeof rawCode === 'string' ? rawCode.trim() : ''
      if (code.length < 6 || code.length > 80 || /[^!-~]/.test(code) || code.indexOf('*') >= 0) {
        return undefined
      }
      const expiry: number | undefined = jsonNum(result, 'expire_mills')
      if (expiry === undefined || requestedAt < 0) return undefined
      const remaining: number = expiry >= 1000000000000 ? expiry - requestedAt : expiry
      if (remaining < 1000 || remaining > 86400000) return undefined
      return new PickupIdentityCode('pdd', 'BARCODE', code, requestedAt + Math.floor(remaining))
    },
    (): PickupIdentityCode | undefined => {
      if (result === undefined) return undefined
      const gen: NishiIdentityCode | undefined = nishiParsePddIdentity(JSON.stringify(result), requestedAt)
      if (gen === undefined) return undefined
      return new PickupIdentityCode(
        pddPlatformFromNishi(gen.platform),
        pddCodeTypeFromNishi(gen.type),
        gen.content,
        gen.expireAt ?? 0
      )
    },
    pddIdentityEqual
  )
  if (parsed === undefined) {
    throw new PickupPlatformError('parse_failed', 'pdd', '拼多多未返回有效身份码，请重新获取')
  }
  return parsed
}

export function pddParsePickup(item: Record<string, Object>): PddPickupParsed {
  return NishiRollout.execute<PddPickupParsed>(
    'pickup',
    (): PddPickupParsed => {
      const out: PddPickupParsed = new PddPickupParsed()
      const status: number | undefined = jsonNum(item, 'status_type')
      const label: string = jsonStr(item, 'status_type_desc')
      const desc: string = jsonStr(item, 'track_desc')
      if (status === 500 || status === 50 || label.indexOf('已签收') >= 0 || label.indexOf('已取') >= 0 ||
        desc.indexOf('已取件') >= 0 || desc.indexOf('已取出') >= 0 || desc.indexOf('本人已签收') >= 0) {
        out.status = 'PICKED'
        return out
      }
      if (label.indexOf('已过期') >= 0 || label.indexOf('已退回') >= 0 || desc.indexOf('超时退回') >= 0) {
        out.status = 'TIMEOUT'
        return out
      }
      const trackingNo: string = jsonStr(item, 'tracking_number').toUpperCase()
      const descMatch: RegExpMatchArray | null = desc.match(DESCRIPTION_CODE_RE)
      const candidates: string[] = [
        jsonStr(item, 'pick_code'),
        jsonStr(item, 'pickup_code'),
        descMatch !== null && descMatch[1] !== undefined ? descMatch[1] : ''
      ]
      for (let i: number = 0; i < candidates.length; i++) {
        const cleaned: string = candidates[i].replace(/^取件码/, '').replace(/^[:：\s]+/, '').trim()
        if (usablePickupCode(cleaned) && cleaned.toUpperCase() !== trackingNo) {
          out.code = cleaned
          break
        }
      }
      if (out.code !== '' || status === 400 || status === 40 || label.indexOf('待取') >= 0 ||
        desc.indexOf('待取') >= 0 || desc.indexOf('代收') >= 0 || desc.indexOf('驿站') >= 0 ||
        STATION_ARRIVE_RE.test(desc)) {
        out.status = 'WAIT_PICKUP'
      } else if (status === 200 || status === 20 || status === 300 || status === 30) {
        out.status = 'IN_TRANSIT'
      } else {
        out.status = 'UNKNOWN'
      }
      return out
    },
    (): PddPickupParsed => {
      const gen: NishiPddPickupParsed | undefined = nishiParsePddPickup(JSON.stringify(item))
      const out: PddPickupParsed = new PddPickupParsed()
      if (gen === undefined) return out
      out.status = pddStatusFromNishi(gen.status)
      out.code = gen.code ?? ''
      return out
    },
    pddPickupEqual
  )
}

function extractStation(desc: string): string {
  if (desc === '') return ''
  const m = desc.match(STATION_ARRIVE_RE)
  if (m !== null && m[1] !== undefined && m[2] !== undefined) return (m[1] + m[2]).trim()
  if (STATION_DELIVERY_CONTEXT_RE.test(desc)) {
    const b = desc.match(STATION_BRACKET_RE)
    if (b !== null && b[1] !== undefined) return b[1].trim()
  }
  return ''
}

function asciiToBytes(s: string): Uint8Array {
  const out: Uint8Array = new Uint8Array(s.length)
  for (let i: number = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff
  return out
}

export class PickupPddClient {
  private wire: PickupWire
  private crypto: PickupCrypto
  private antiContent: PickupAntiContent
  private pageDelayMs: number
  private sourceDelayMs: number
  private minRequestGapMs: number
  private backoffMs: number[]
  private sessionKey: Uint8Array | undefined = undefined
  private sessionIv: Uint8Array | undefined = undefined
  private gate: Promise<void> = Promise.resolve()
  private lastRequestAtMs: number = 0
  private rateLimitCooldownUntilMs: number = 0
  private mainTrackCooldownUntilMs: number = 0

  constructor(
    wire: PickupWire,
    crypto: PickupCrypto,
    antiContent: PickupAntiContent,
    pageDelayMs: number = PAGE_DELAY_MS,
    sourceDelayMs: number = SOURCE_DELAY_MS,
    minRequestGapMs: number = MIN_REQUEST_GAP_MS,
    backoffMs: number[] = RATE_LIMIT_BACKOFFS_MS
  ) {
    this.wire = wire
    this.crypto = crypto
    this.antiContent = antiContent
    this.pageDelayMs = pageDelayMs
    this.sourceDelayMs = sourceDelayMs
    this.minRequestGapMs = minRequestGapMs
    this.backoffMs = backoffMs
  }

  // ---------- QR Login Flow (PddQrClient.kt) ----------

  async genQr(): Promise<PddQrInfo> {
    const ac: string = await this.generateAnti()
    const body: string = JSON.stringify({
      'pdd_biz_scene': PDD_QR_SCENE,
      'anti_content': ac,
      'scene_data': { 'app_id': PDD_QR_APP_ID }
    })
    const reply: PickupHttpReply = await this.postQr('api/cupid/query_qr_code', body, ac)
    const env: Record<string, Object> | undefined = parseJsonObject(reply.body)
    const secretKey: string = jsonStr(env, 'secret_key')
    const qrContent: string = jsonStr(env, 'data')
    if (secretKey === '' || qrContent === '') {
      throw new PickupPlatformError('parse_failed', 'pdd', '无法生成拼多多登录二维码，请重试')
    }
    return new PddQrInfo(secretKey, qrContent)
  }

  async checkQr(secretKey: string): Promise<PddCheckResult> {
    const ac: string = await this.generateAnti()
    const body: string = JSON.stringify({
      'secret_key': secretKey,
      'anti_content': ac,
      'pdd_biz_scene': PDD_QR_SCENE
    })
    const reply: PickupHttpReply = await this.postQr('api/cupid/login/check_qr_code', body, ac)
    const env: Record<string, Object> | undefined = parseJsonObject(reply.body)
    const out: PddCheckResult = new PddCheckResult()
    if (env === undefined) return out
    const ticket: string = jsonStr(env, 'ticket')
    if (ticket !== '') {
      out.status = 'ticket'
      out.ticket = ticket
      return out
    }
    if (jsonStr(env, 'error_code') === '60020') {
      out.status = 'expired'
      return out
    }
    return out
  }

  async authTicket(
    ticket: string,
    secretKey: string,
    vat: string = '',
    status: number = 0,
    nowMs: number = Date.now()
  ): Promise<PddAuthResult> {
    const ac: string = await this.generateAnti()
    const payload: Record<string, Object> = {
      'ticket': ticket,
      'secret_key': secretKey,
      'add_cookie': true,
      'anti_content': ac
    }
    if (vat !== '') payload['verify_auth_token'] = vat
    if (status > 0) payload['status'] = status
    const reply: PickupHttpReply = await this.postQr('api/sigerus/auth/ticket', JSON.stringify(payload), ac)
    const cookies: Record<string, string> = parseSetCookieMap(reply.setCookies)
    const token: string = cookies['PDDAccessToken'] ?? ''
    const out: PddAuthResult = new PddAuthResult()
    if (token !== '') {
      const extra: Record<string, string> = {}
      if (cookies['pdd_user_id'] !== undefined) extra['pdd_user_id'] = cookies['pdd_user_id']
      if (cookies['pdd_user_uin'] !== undefined) extra['pdd_uin'] = cookies['pdd_user_uin']
      out.status = 'ok'
      out.credential = new PickupCredential('pdd', token, extra, nowMs)
      return out
    }
    const env: Record<string, Object> | undefined = parseJsonObject(reply.body)
    const errCode: string = jsonStr(env, 'error_code')
    if (errCode === '54002') {
      const vatNew: string = jsonStr(env, 'verify_auth_token')
      if (vatNew !== '') {
        out.status = 'need_verify'
        out.verifyAuthToken = vatNew
        return out
      }
    }
    throw new PickupPlatformError('parse_failed', 'pdd', pddSanitizeError(jsonStr(env, 'error_msg'), errCode || 'auth'))
  }

  async vcPreCk(vat: string): Promise<PddPreCk> {
    const ac: string = await this.generateAnti()
    const keyStr: string = await this.randomKey16()
    const ivStr: string = await this.randomKey16()
    const keyBytes: Uint8Array = asciiToBytes(keyStr)
    const ivBytes: Uint8Array = asciiToBytes(ivStr)
    this.sessionKey = keyBytes
    this.sessionIv = ivBytes
    const params: string = JSON.stringify({
      'anti_content': ac,
      'sdk_type': 1,
      'client_time': Date.now()
    })
    const body: string = JSON.stringify({
      'e': true,
      'verify_auth_token': vat,
      'content': await this.crypto.aesCbcEncryptBase64(params, keyBytes, ivBytes),
      'a': await this.crypto.rsaEncryptBase64(keyStr, PDD_RSA_N_HEX),
      'v': await this.crypto.rsaEncryptBase64(ivStr, PDD_RSA_N_HEX)
    })
    const reply: PickupHttpReply = await this.postQr('api/phantom/vc_pre_ck', body, ac)
    const outer: Record<string, Object> | undefined = parseJsonObject(reply.body)
    if (outer === undefined) throw new PickupPlatformError('parse_failed', 'pdd', 'vc_pre_ck 响应非 JSON')
    const data: Record<string, Object> | undefined = await this.decryptEnvelope(outer, keyBytes, ivBytes)
    if (data === undefined) throw new PickupPlatformError('parse_failed', 'pdd', 'vc_pre_ck 解密失败')
    const pre: PddPreCk = new PddPreCk()
    pre.serverTime = jsonNum(data, 'server_time') ?? 0
    pre.salt = jsonStr(data, 'salt')
    return pre
  }

  async obtainCaptcha(vat: string, salt: string): Promise<number> {
    if (this.sessionKey === undefined || this.sessionIv === undefined) {
      throw new PickupPlatformError('parse_failed', 'pdd', '会话密钥缺失，须先 vcPreCk')
    }
    const ac: string = await this.generateAnti()
    const params: string = JSON.stringify({
      'anti_content': ac,
      'verify_auth_token': vat,
      'captcha_collect': '',
      'salt': salt,
      'wp': false
    })
    const body: string = JSON.stringify({
      'e': true,
      'verify_auth_token': vat,
      'content': await this.crypto.aesCbcEncryptBase64(params, this.sessionKey, this.sessionIv)
    })
    const reply: PickupHttpReply = await this.postQr('api/phantom/obtain_captcha', body, ac)
    const outer: Record<string, Object> | undefined = parseJsonObject(reply.body)
    if (outer === undefined) return -1
    const data: Record<string, Object> | undefined = await this.decryptEnvelope(outer, this.sessionKey, this.sessionIv)
    if (data === undefined || (jsonNum(data, 'code') ?? -1) !== 0) return -1
    return jsonNum(data, 'type') ?? -1
  }

  async userVerify(vat: string, salt: string, code: string): Promise<boolean> {
    if (this.sessionKey === undefined || this.sessionIv === undefined) {
      throw new PickupPlatformError('parse_failed', 'pdd', '会话密钥缺失，须先 vcPreCk')
    }
    const ac: string = await this.generateAnti()
    const params: string = JSON.stringify({
      'anti_content': ac,
      'verify_auth_token': vat,
      'salt': salt,
      'captcha_collect': '',
      'verify_code': code
    })
    const body: string = JSON.stringify({
      'e': true,
      'verify_auth_token': vat,
      'content': await this.crypto.aesCbcEncryptBase64(params, this.sessionKey, this.sessionIv)
    })
    const reply: PickupHttpReply = await this.postQr('api/phantom/user_verify', body, ac)
    const outer: Record<string, Object> | undefined = parseJsonObject(reply.body)
    if (outer === undefined) return false
    const data: Record<string, Object> | undefined = await this.decryptEnvelope(outer, this.sessionKey, this.sessionIv)
    return data !== undefined && (jsonNum(data, 'code') ?? -1) === 0
  }

  async challengeCaptcha(vat: string, salt: string): Promise<PddQuizQuestion | undefined> {
    if (this.sessionKey === undefined || this.sessionIv === undefined) {
      throw new PickupPlatformError('parse_failed', 'pdd', '会话密钥缺失，须先 vcPreCk')
    }
    const ac: string = await this.generateAnti()
    const params: string = JSON.stringify({
      'anti_content': ac,
      'verify_auth_token': vat,
      'salt': salt
    })
    const body: string = JSON.stringify({
      'e': true,
      'verify_auth_token': vat,
      'content': await this.crypto.aesCbcEncryptBase64(params, this.sessionKey, this.sessionIv)
    })
    const reply: PickupHttpReply = await this.postQr('api/phantom/challenge_captcha', body, ac)
    const outer: Record<string, Object> | undefined = parseJsonObject(reply.body)
    if (outer === undefined) return undefined
    const data: Record<string, Object> | undefined =
      (await this.decryptEnvelope(outer, this.sessionKey, this.sessionIv)) ?? outer
    if ((jsonNum(data, 'code') ?? -1) !== 0) return undefined
    const optsObj: Record<string, Object> | undefined = jsonObj(data, 'options')
    if (optsObj === undefined) return undefined
    const q: PddQuizQuestion = new PddQuizQuestion()
    q.questionId = jsonNum(data, 'question_id') ?? -1
    q.desc = jsonStr(data, 'question_desc')
    q.style = jsonStr(data, 'question_style')
    q.correctAnswerCnt = Math.max(1, jsonNum(data, 'correct_answer_cnt') ?? 1)
    q.questionOrder = jsonNum(data, 'question_order') ?? 0
    const keys: string[] = Object.keys(optsObj)
    for (let i: number = 0; i < keys.length; i++) {
      q.options.push(new PddQuizOption(keys[i], jsonStr(optsObj, keys[i])))
    }
    return q
  }

  async challengeVerify(
    vat: string,
    salt: string,
    questionId: number,
    optionKeys: string[],
    questionOrderNumber: number
  ): Promise<number> {
    const ac: string = await this.generateAnti()
    const body: string = JSON.stringify({
      'anti_content': ac,
      'verify_auth_token': vat,
      'useNativeAntiToken': true,
      'salt': salt,
      'question_id': questionId,
      'user_options': optionKeys,
      'question_order_number': questionOrderNumber
    })
    const reply: PickupHttpReply = await this.postQr('api/phantom/challenge_verify', body, ac)
    const env: Record<string, Object> | undefined = parseJsonObject(reply.body)
    return jsonNum(env, 'code') ?? -1
  }

  verifyPageUrl(vat: string, secretKey: string, ticket: string): string {
    return 'https://mobile.yangkeduo.com/psnl_verification.html' +
      '?VerifyAuthToken=' + encodeURIComponent(vat) +
      '&secret_key=' + encodeURIComponent(secretKey) +
      '&ticket=' + encodeURIComponent(ticket) +
      '&from=qr_code_login'
  }

  // ---------- Adapter Data Flow (PddAdapter.kt) ----------

  async checkAlive(cred: PickupCredential): Promise<boolean> {
    try {
      const env: Record<string, Object> = await this.postApi(cred, API_STATION_PACKAGE, '{}')
      return jsonStr(env, 'error_code') !== '40001'
    } catch (err) {
      if (err instanceof PickupPlatformError && err.kind === 'need_relogin') return false
      throw err as Error
    }
  }

  async fetchIdentityCode(cred: PickupCredential, nowMs: number = Date.now()): Promise<PickupIdentityCode> {
    const env: Record<string, Object> = await this.postApi(cred, API_IDENTIFICATION_CODE, '{"entry_source":"DD"}')
    return pddParseIdentity(jsonObj(env, 'result'), nowMs)
  }

  async fetchExpressList(cred: PickupCredential): Promise<PickupExpressItem[]> {
    return await this.readParcels(cred, '')
  }

  async fetchPickupCode(cred: PickupCredential, trackingNo: string): Promise<string> {
    const no: string = trackingNo.trim().toUpperCase()
    if (no === '') return ''
    const items: PickupExpressItem[] = await this.readParcels(cred, no)
    for (let i: number = 0; i < items.length; i++) {
      if (items[i].trackingNo === no && items[i].status === 'WAIT_PICKUP') return items[i].pickupCode
    }
    return ''
  }

  async fetchDetail(cred: PickupCredential, item: PickupExpressItem): Promise<PickupExpressDetail | undefined> {
    const no: string = item.trackingNo
    if (no === '') return undefined
    const raw: Record<string, Object> | undefined = item.raw !== '' ? parseJsonObject(item.raw) : undefined
    let shippingId: string = jsonStr(raw, 'shipping_id')
    let shippingName: string = jsonStr(raw, 'shipping_name')
    const picUrl: string = jsonStr(raw, 'pic_url') || item.imageUrl
    let orderSn: string = jsonStr(raw, 'order_sn')
    const sourceType: string = jsonStr(raw, 'source_type') || '6'

    if (shippingId === '' || shippingName === '' || orderSn === '') {
      try {
        const res: Record<string, Object> | undefined = jsonObj(
          await this.postApi(cred, API_TRACKING_SEARCH, JSON.stringify({ 'tracking_number': no })),
          'result'
        )
        if (shippingId === '') shippingId = jsonStr(res, 'shipping_id')
        if (shippingName === '') shippingName = jsonStr(res, 'shipping_name')
        if (orderSn === '') {
          const jump: string = jsonStr(res, 'jump_url')
          const m = jump.match(/order_sn=([^&]+)/)
          if (m !== null && m[1] !== undefined) {
            try { orderSn = decodeURIComponent(m[1]) } catch { orderSn = m[1] }
          }
        }
      } catch {
        // Continue with available fields.
      }
    }

    let shippingStatus: number | undefined = undefined
    const tracks: PickupTrackPoint[] = []
    try {
      let env: Record<string, Object> | undefined = Date.now() < this.mainTrackCooldownUntilMs
        ? undefined
        : await this.getMainSiteTrack(cred, no, shippingId, sourceType)
      if (env !== undefined && jsonStr(env, 'error_code') === '54001') {
        this.mainTrackCooldownUntilMs = Date.now() + MAIN_TRACK_COOLDOWN_MS
        env = undefined
      }
      let shipping: Record<string, Object> | undefined = jsonObj(env, 'shipping')
      if (shipping === undefined) {
        const body: string = JSON.stringify({
          'order_sn': orderSn,
          'shipping_id': shippingId,
          'shipping_name': shippingName,
          'tracking_number': no,
          'source_type': sourceType,
          'entry_source': 9,
          'partial_shipment_period': ''
        })
        shipping = jsonObj(await this.postApi(cred, API_SHIPPING_TRACK, body), 'shipping')
      }
      shippingStatus = jsonNum(shipping, 'shipping_status')
      if (shippingName === '') shippingName = jsonStr(shipping, 'shipping_name')
      const traces: Object[] = jsonArr(shipping, 'traces')
      for (let i: number = 0; i < traces.length; i++) {
        const t: Record<string, Object> | undefined = asJsonObj(traces[i])
        if (t === undefined) continue
        tracks.push(new PickupTrackPoint(
          jsonStr(t, 'statusTag') || jsonStr(t, 'desc') || jsonStr(t, 'op_name'),
          jsonStr(t, 'time') || jsonStr(t, 'op_time') || jsonStr(t, 'scan_time'),
          jsonStr(t, 'info')
        ))
      }
    } catch {
      // Return partial metadata if available.
    }
    if (tracks.length === 0 && picUrl === '' && shippingName === '') return undefined
    const detail: PickupExpressDetail = new PickupExpressDetail()
    detail.trackingNo = no
    let statusDesc: string = jsonStr(raw, 'status_type_desc')
    if (statusDesc === '') {
      if (shippingStatus === 20 || shippingStatus === 200) statusDesc = '运输中'
      else if (shippingStatus === 40 || shippingStatus === 400) statusDesc = '待取件'
      else if (shippingStatus === 50 || shippingStatus === 500) statusDesc = '已签收'
    }
    detail.statusDesc = statusDesc
    detail.courier = shippingName
    detail.goodsName = item.summary
    detail.goodsImage = picUrl
    detail.tracks = tracks
    return detail
  }

  private async readParcels(cred: PickupCredential, requestedNo: string): Promise<PickupExpressItem[]> {
    const out: PickupExpressItem[] = []
    let assistantErr: Error | undefined = undefined
    let stationErr: Error | undefined = undefined
    // ① 快递助手
    try {
      const pages: number = requestedNo === '' ? 3 : 5
      for (let page: number = 0; page < pages; page++) {
        const offset: number = page * 20
        const body: string = JSON.stringify({
          'offset': offset, 'count': 20, 'channel': 'express',
          'entry_source': 'assistant_search', 'status_type': 0, 'query_type': 0
        })
        const env: Record<string, Object> = await this.postApi(cred, API_ASSISTANT_LIST, body)
        const list: Object[] = jsonArr(jsonObj(env, 'result'), 'track_info_list')
        let pageHasUnpicked: boolean = false
        for (let i: number = 0; i < list.length; i++) {
          const t: Record<string, Object> | undefined = asJsonObj(list[i])
          if (t === undefined) continue
          const no: string = jsonStr(t, 'tracking_number').toUpperCase()
          if (no === '') continue
          if (requestedNo !== '' && no !== requestedNo) continue
          if (out.some((it: PickupExpressItem) => it.trackingNo === no)) continue
          const parsed: PddPickupParsed = pddParsePickup(t)
          if (parsed.status !== 'PICKED') pageHasUnpicked = true
          const item: PickupExpressItem = new PickupExpressItem()
          item.id = no
          item.platform = 'pdd'
          item.station = extractStation(jsonStr(t, 'track_desc')) || jsonStr(t, 'status_type_desc') || '拼多多快递'
          item.trackingNo = no
          item.pickupCode = parsed.code
          item.summary = jsonStr(t, 'goods_name') || jsonStr(t, 'shipping_name')
          item.imageUrl = jsonStr(t, 'pic_url')
          item.status = parsed.status
          item.raw = JSON.stringify(t)
          out.push(item)
        }
        if (requestedNo !== '' && out.length > 0) {
          const match: PickupExpressItem = out[0]
          if (match.status === 'PICKED' || match.status === 'TIMEOUT' || match.pickupCode !== '') return out
          break
        }
        if (list.length < 20 || (requestedNo === '' && offset > 0 && !pageHasUnpicked)) break
        if (page + 1 < pages && this.pageDelayMs > 0) await pickupDelay(this.pageDelayMs)
      }
    } catch (err) {
      if (err instanceof PickupPlatformError && err.kind === 'rate_limited') {
        if (out.length === 0) throw err
        return out
      }
      if (err instanceof PickupPlatformError && err.kind === 'need_relogin') throw err
      assistantErr = err as Error
    }
    if (this.sourceDelayMs > 0) await pickupDelay(this.sourceDelayMs)
    // ② 多多驿站
    try {
      const env: Record<string, Object> = await this.postApi(cred, API_STATION_PACKAGE, '{"entry_source":"WX"}')
      const result: Record<string, Object> | undefined = jsonObj(env, 'result')
      if (result !== undefined) {
        const combine: Object[] = jsonArr(result, 'combine_list')
        for (let i: number = 0; i < combine.length; i++) {
          const st: Record<string, Object> | undefined = asJsonObj(combine[i])
          if (st === undefined) continue
          const stName: string = jsonStr(st, 'company_name') || jsonStr(st, 'address') || '多多驿站'
          const stAddr: string = jsonStr(st, 'address')
          const list: Object[] = jsonArr(st, 'combine_track_list')
          for (let j: number = 0; j < list.length; j++) {
            const t: Record<string, Object> | undefined = asJsonObj(list[j])
            if (t === undefined) continue
            const no: string = jsonStr(t, 'tracking_number').toUpperCase()
            if (no === '' || (requestedNo !== '' && no !== requestedNo)) continue
            this.mergeStationPackage(out, t, no, stName, stAddr)
          }
        }
        const flatKeys: string[] = ['package_list', 'station_package_list', 'wait_pick_list']
        for (let k: number = 0; k < flatKeys.length; k++) {
          const list: Object[] = jsonArr(result, flatKeys[k])
          for (let i: number = 0; i < list.length; i++) {
            const t: Record<string, Object> | undefined = asJsonObj(list[i])
            if (t === undefined) continue
            const no: string = jsonStr(t, 'tracking_number').toUpperCase()
            if (no === '' || (requestedNo !== '' && no !== requestedNo)) continue
            const stName: string = jsonStr(t, 'company_name') || jsonStr(t, 'station_name') || jsonStr(t, 'address') || '多多驿站'
            this.mergeStationPackage(out, t, no, stName, jsonStr(t, 'address'))
          }
        }
      }
    } catch (err) {
      if (err instanceof PickupPlatformError && err.kind === 'need_relogin') throw err
      stationErr = err as Error
    }
    if (out.length === 0 || (requestedNo !== '' && !out.some((it: PickupExpressItem) => it.pickupCode !== ''))) {
      const err: Error | undefined = assistantErr ?? stationErr
      if (err !== undefined) throw err
    }
    return out
  }

  private mergeStationPackage(
    out: PickupExpressItem[],
    t: Record<string, Object>,
    trackingNo: string,
    stationName: string,
    stationAddress: string
  ): void {
    const idx: number = out.findIndex((it: PickupExpressItem) => it.trackingNo === trackingNo)
    const parsed: PddPickupParsed = pddParsePickup(t)
    const exist: PickupExpressItem | undefined = idx >= 0 ? out[idx] : undefined
    const status: string = (exist !== undefined && exist.status === 'PICKED') || parsed.status === 'PICKED' ? 'PICKED' :
      ((exist !== undefined && exist.status === 'TIMEOUT') || parsed.status === 'TIMEOUT' ? 'TIMEOUT' : 'WAIT_PICKUP')
    if (exist !== undefined) {
      exist.pickupCode = status === 'WAIT_PICKUP' ? (exist.pickupCode !== '' ? exist.pickupCode : parsed.code) : ''
      exist.station = stationName
      if (exist.stationAddress === '') exist.stationAddress = stationAddress
      if (exist.arrivedAt <= 0) exist.arrivedAt = parseChinaDateTimeMs(jsonStr(t, 'operation_time'))
      exist.status = status
      if (exist.summary === '') exist.summary = jsonStr(t, 'shipping_name')
      if (exist.imageUrl === '') exist.imageUrl = jsonStr(t, 'pic_url')
      return
    }
    const item: PickupExpressItem = new PickupExpressItem()
    item.id = trackingNo
    item.platform = 'pdd'
    item.station = stationName
    item.stationAddress = stationAddress
    item.trackingNo = trackingNo
    item.pickupCode = status === 'WAIT_PICKUP' ? parsed.code : ''
    item.summary = jsonStr(t, 'shipping_name')
    item.imageUrl = jsonStr(t, 'pic_url')
    item.status = status
    item.arrivedAt = parseChinaDateTimeMs(jsonStr(t, 'operation_time'))
    item.raw = JSON.stringify(t)
    out.push(item)
  }

  private runSerialized<T>(fn: () => Promise<T>): Promise<T> {
    const next: Promise<T> = this.gate.then(fn, fn)
    this.gate = next.then(() => {}, () => {})
    return next
  }

  private async postApi(cred: PickupCredential, api: string, body: string): Promise<Record<string, Object>> {
    let env: Record<string, Object> = await this.postApiOnce(cred, api, body)
    if (jsonStr(env, 'error_code') !== '54001') return env
    for (let i: number = 0; i < this.backoffMs.length; i++) {
      const wait: number = this.backoffMs[i]
      this.rateLimitCooldownUntilMs = Date.now() + wait
      if (wait > 0) await pickupDelay(wait)
      env = await this.postApiOnce(cred, api, body)
      if (jsonStr(env, 'error_code') !== '54001') return env
    }
    throw new PickupPlatformError('rate_limited', 'pdd', '请求过于频繁，请稍后再试')
  }

  private postApiOnce(cred: PickupCredential, api: string, body: string): Promise<Record<string, Object>> {
    return this.runSerialized(async (): Promise<Record<string, Object>> => {
      const now: number = Date.now()
      const waitUntil: number = Math.max(this.lastRequestAtMs + this.minRequestGapMs, this.rateLimitCooldownUntilMs)
      if (waitUntil > now) await pickupDelay(waitUntil - now)
      const ac: string = await this.generateAnti()
      let cookieHeader: string = 'PDDAccessToken=' + cred.token
      const uid: string = cred.extra['pdd_user_id'] ?? ''
      const uin: string = cred.extra['pdd_uin'] ?? ''
      if (uid !== '') cookieHeader += '; pdd_user_id=' + uid
      if (uin !== '') cookieHeader += '; pdd_user_uin=' + uin
      const headers: Record<string, string> = {
        'User-Agent': PDD_WX_UA,
        'Referer': 'https://mobile.yangkeduo.com/',
        'Origin': 'https://mobile.yangkeduo.com',
        'Content-Type': 'application/json;charset=UTF-8',
        'anti-content': ac,
        'accesstoken': cred.token,
        'Cookie': cookieHeader
      }
      let reply: PickupHttpReply
      try {
        reply = await this.wire.send(new PickupHttpRequest('POST', PDD_PROXY_BASE + api, headers, body))
      } catch (err) {
        this.lastRequestAtMs = Date.now()
        if (err instanceof PickupPlatformError) throw err
        throw new PickupPlatformError('network', 'pdd', '无法连接拼多多服务，请检查网络后重试')
      }
      this.lastRequestAtMs = Date.now()
      const env: Record<string, Object> | undefined = parseJsonObject(reply.body)
      if (env === undefined) {
        if (reply.status < 200 || reply.status >= 300) {
          throw new PickupPlatformError('network', 'pdd', 'HTTP ' + reply.status.toString())
        }
        throw new PickupPlatformError('parse_failed', 'pdd', '响应非 JSON')
      }
      const errCode: string = jsonStr(env, 'error_code')
      if (errCode === '40001') throw new PickupPlatformError('need_relogin', 'pdd', '登录态失效')
      if (errCode === '54001') return env
      if (errCode !== '' && errCode !== '0') {
        throw new PickupPlatformError('parse_failed', 'pdd', pddSanitizeError(jsonStr(env, 'error_msg'), errCode))
      }
      if (reply.status < 200 || reply.status >= 300) {
        throw new PickupPlatformError('network', 'pdd', 'HTTP ' + reply.status.toString())
      }
      return env
    })
  }

  private getMainSiteTrack(
    cred: PickupCredential,
    no: string,
    shippingId: string,
    sourceType: string
  ): Promise<Record<string, Object> | undefined> {
    return this.runSerialized(async (): Promise<Record<string, Object> | undefined> => {
      let ac: string = ''
      try { ac = await this.generateAnti() } catch { return undefined }
      let qs: string = '?tracking_number=' + encodeURIComponent(no) + '&entry_source=9'
      if (shippingId !== '') qs += '&shipping_id=' + encodeURIComponent(shippingId)
      if (sourceType !== '') qs += '&source_type=' + encodeURIComponent(sourceType)
      try {
        const reply: PickupHttpReply = await this.wire.send(new PickupHttpRequest(
          'GET', PDD_PROXY_BASE + '/api/express/shipping/track' + qs,
          { 'anti-content': ac, 'accesstoken': cred.token }, ''
        ))
        if (reply.status < 200 || reply.status >= 300) return undefined
        return parseJsonObject(reply.body)
      } catch {
        return undefined
      }
    })
  }

  private async postQr(api: string, body: string, ac: string): Promise<PickupHttpReply> {
    const headers: Record<string, string> = {
      'anti-content': ac,
      'Referer': 'https://mobile.yangkeduo.com/login.html',
      'Content-Type': 'application/json;charset=UTF-8'
    }
    try {
      return await this.wire.send(new PickupHttpRequest('POST', PDD_PROXY_BASE + '/' + api + '?pdduid=0', headers, body))
    } catch (err) {
      if (err instanceof PickupPlatformError) throw err
      throw new PickupPlatformError('network', 'pdd', '无法连接拼多多服务，请检查网络后重试')
    }
  }

  private async generateAnti(): Promise<string> {
    try {
      return await this.antiContent.generate()
    } catch (err) {
      const msg: string = err instanceof Error ? err.message : '未知错误'
      throw new PickupPlatformError('parse_failed', 'pdd', '拼多多安全校验初始化失败：' + msg)
    }
  }

  private async decryptEnvelope(
    outer: Record<string, Object>,
    keyBytes: Uint8Array,
    ivBytes: Uint8Array
  ): Promise<Record<string, Object> | undefined> {
    if (jsonBool(outer, 'e') !== true) return outer
    const content: string = jsonStr(outer, 'content')
    if (content === '') return undefined
    try {
      const plain: string = await this.crypto.aesCbcDecryptBase64(content, keyBytes, ivBytes)
      return parseJsonObject(plain)
    } catch {
      return undefined
    }
  }

  private async randomKey16(): Promise<string> {
    const rnd: Uint8Array = await this.crypto.randomBytes(16)
    let out: string = ''
    for (let i: number = 0; i < 16; i++) {
      out += PDD_KEY_CHARSET.charAt(rnd[i] % PDD_KEY_CHARSET.length)
    }
    return out
  }
}
