// SF Express MIMP H5 + legacy YJY-Auth protocol client ported from Android PR #62
// (SfMimpClient.kt, SfSigner.kt, SfCrypto.kt, SfAdapter.kt). Pure TS, no @kit.* imports.

import { NishiRollout } from '../../../core/NishiRollout'
import {
  PickupCode as NishiPickupCode,
  buildSfIdentityCode as nishiBuildSfIdentityCode,
  parseSfPickup as nishiParseSfPickup
} from '../../../generated/NishiPickup'
import {
  PickupCredential, PickupCrypto, PickupExpressDetail, PickupExpressItem, PickupHttpReply,
  PickupHttpRequest, PickupIdentityCode, PickupPlatformError, PickupTrackPoint, PickupWire,
  asJsonObj, decodeJwtExp, isExpiredSetCookie, jsonArr, jsonBool, jsonNum, jsonObj, jsonStr,
  mergeSetCookies, parseCookieHeader, parseJsonObject, pickupMd5Hex, pickupSha1Bytes,
  usablePickupCode
} from './PickupModels'

export const SF_MIMP_BASE: string = 'https://mcs-mimp-web.sf-express.com'
export const SF_MIMP_ORIGIN: string = SF_MIMP_BASE
export const SF_MIMP_REFERER: string = SF_MIMP_BASE + '/origin/a/mimp-member-right/campusZoneId'
export const SF_MIMP_SECRET: string = 'wwesldfs29aniversaryvdld29'
export const SF_MIMP_SYS_CODE: string = 'MCS-MIMP-CORE'
export const SF_MIMP_CHANNEL: string = 'weixin'
export const SF_MIMP_PLATFORM: string = 'OTHER'
export const SF_MIMP_UA: string =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36'

export const SF_EPOCH_OFFSET: number = 1640010000
export const SF_ACS: string = 'ACS'
const SF_REFRESH_PERIOD_MS: number = 180000

const SF_YSHOUFA_BASE: string = 'https://ant.yshoufa.com'
const SF_YSHOUFA_SECRET: string = 'VMnINXNTHW9ij3Il'
const SF_K_PREFIX: string = 'iYsM5rKhgq2NNoMX'
const SF_PAGE_SIZE: number = 10
const SF_PICKUP_PROBE_PAGES: number = 5

const MIMP_CREATE_IDENTITY_CODE: string =
  SF_MIMP_BASE + '/mcs-mimp/commonPost/~memberManage~studentService~createIdentityCode'
const MIMP_QUERY_WAITTING_WAYBILL: string =
  SF_MIMP_BASE + '/mcs-mimp/commonPost/~memberManage~studentService~queryStudentWaittingWaybill'

const AUTH_EXPIRED_CODES: string[] = [
  '401', '10001', '10002', '100111', 'NOT_LOGIN', 'USER_NOT_LOGIN', 'SESSION_EXPIRED', 'S0001'
]
const AUTH_EXPIRED_KEYWORDS: string[] = [
  '登录', '失效', '超时', '未认证', '会话', 'session', 'login', 'token'
]
const WAYBILL_MISS_CODES: string[] = ['e-mini_1000_B_100', 'e-mini_1000_B_101', 'e-mini_1000_B_102']
const SF_TIME_KEYS: string[] = ['acceptTime', 'opTime', 'time', 'scanTime', 'operTime']
const SF_DESC_KEYS: string[] = ['remark', 'opDesc', 'description', 'content', 'desc', 'opName']

export function sfMimpSignature(ts: number): string {
  return pickupMd5Hex('token=' + SF_MIMP_SECRET + '&timestamp=' + ts.toString() + '&sysCode=' + SF_MIMP_SYS_CODE)
}

export function sfBuildLocalIdentityCode(timeSec: number, staticSeg: string): string {
  return NishiRollout.execute<string>(
    'pickup',
    (): string => (Math.floor(timeSec) - SF_EPOCH_OFFSET).toString() + SF_ACS + staticSeg,
    (): string => nishiBuildSfIdentityCode(Math.floor(timeSec), staticSeg),
    (a: string, b: string): boolean => a === b
  )
}

export function sfYshoufaSignedHeaders(
  method: string,
  token: string,
  body: string,
  query: Record<string, string>,
  nonce: string,
  ts: number
): Record<string, string> {
  const fields: Record<string, string> = {
    'METHOD': method.toUpperCase(),
    'X-Ca-Sign-Type': 'MD5',
    'X-Ca-Nonce': nonce,
    'X-Ca-Timestamp': ts.toString(),
    'YJY-Auth': token
  }
  const qKeys: string[] = Object.keys(query)
  for (let i: number = 0; i < qKeys.length; i++) {
    fields[qKeys[i]] = query[qKeys[i]]
  }
  if (body !== '') fields['BODY'] = pickupMd5Hex(body)
  const sortedKeys: string[] = Object.keys(fields).sort()
  const parts: string[] = []
  for (let i: number = 0; i < sortedKeys.length; i++) {
    const k: string = sortedKeys[i]
    const v: string = fields[k]
    if (v !== '') parts.push(k + '=' + v)
  }
  parts.push('key=' + SF_YSHOUFA_SECRET)
  const signature: string = pickupMd5Hex(parts.join('&'))
  return {
    'X-Ca-Sign-Type': 'MD5',
    'X-Ca-Nonce': nonce,
    'X-Ca-Timestamp': ts.toString(),
    'X-Ca-Signature': signature,
    'YJY-Auth': token
  }
}

export async function sfDecryptKv(
  crypto: PickupCrypto,
  k: string,
  v: string
): Promise<string> {
  const digest: Uint8Array = pickupSha1Bytes(SF_K_PREFIX + k)
  const key: Uint8Array = digest.slice(0, 16)
  return await crypto.aesEcbDecryptBase64(v, key)
}

function makeNonce(): string {
  const hex: string = '0123456789abcdef'
  const template: string = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'
  let out: string = ''
  for (let i: number = 0; i < template.length; i++) {
    const ch: string = template.charAt(i)
    if (ch === 'x') out += hex.charAt(Math.floor(Math.random() * 16))
    else if (ch === 'y') out += hex.charAt((Math.floor(Math.random() * 4)) + 8)
    else out += ch
  }
  return out
}

function isCollected(o: Record<string, Object>): boolean {
  return jsonStr(o, 'state') === 'already_out_warehouse' || (jsonNum(o, 'outTime') ?? 0) > 0
}

function isMimpAuthExpired(errCode: string, errMsg: string): boolean {
  if (AUTH_EXPIRED_CODES.indexOf(errCode.toUpperCase()) >= 0) return true
  const lower: string = errMsg.toLowerCase()
  for (let i: number = 0; i < AUTH_EXPIRED_KEYWORDS.length; i++) {
    if (lower.indexOf(AUTH_EXPIRED_KEYWORDS[i]) >= 0) return true
  }
  return errCode === '' && errMsg === ''
}

export function mapSfCampusExpress(o: Record<string, Object>): PickupExpressItem {
  const store: string = jsonStr(o, 'storeName')
  const pickUpCode: string = jsonStr(o, 'pickUpCode')
  const waitingType: string = jsonStr(o, 'waitingPickType')
  const fengchao: boolean = waitingType === '1'
  const item: PickupExpressItem = new PickupExpressItem()
  const rawId: string = [store, pickUpCode, waitingType].join('|')
  item.id = rawId !== '||' ? rawId : 'campus'
  item.platform = 'sf'
  item.station = fengchao ? store + '（丰巢柜）' : store
  item.pickupCode = usablePickupCode(pickUpCode) ? pickUpCode : ''
  const parts: string[] = []
  const orig: string = jsonStr(o, 'originateContacts')
  const dest: string = jsonStr(o, 'destinationContacts')
  if (orig !== '') parts.push('寄 ' + orig)
  if (dest !== '') parts.push('收 ' + dest)
  item.summary = parts.join(' · ')
  item.status = 'WAIT_PICKUP'
  item.raw = JSON.stringify(o)
  return item
}

function mapSfLegacyExpress(o: Record<string, Object>): PickupExpressItem {
  const billCode: string = jsonStr(o, 'billCode')
  const state: string = jsonStr(o, 'state')
  const collected: boolean = isCollected(o)
  const item: PickupExpressItem = new PickupExpressItem()
  item.id = billCode
  item.platform = 'sf'
  item.station = jsonStr(o, 'stationName')
  item.trackingNo = billCode
  const code: string = jsonStr(o, 'pickupCode')
  item.pickupCode = !collected && usablePickupCode(code) && code.toUpperCase() !== billCode.toUpperCase() ? code : ''
  item.status = collected ? 'PICKED' : (state === 'wait_out_warehouse' ? 'WAIT_PICKUP' : 'UNKNOWN')
  item.arrivedAt = jsonNum(o, 'inTime') ?? 0
  item.raw = JSON.stringify(o)
  return item
}

function matchSfPickup(o: Record<string, Object>, requested: string): string {
  return NishiRollout.execute<string>(
    'pickup',
    (): string => {
      if (isCollected(o) || requested === '') return ''
      if (o['billCode'] !== undefined) {
        const no: string = jsonStr(o, 'billCode')
        if (no === '' || no.toUpperCase() !== requested.toUpperCase()) return ''
      }
      const code: string = jsonStr(o, 'pickupCode')
      if (!usablePickupCode(code) || code.toUpperCase() === requested.toUpperCase()) return ''
      return code
    },
    (): string => {
      const parsed: NishiPickupCode | undefined = nishiParseSfPickup(JSON.stringify(o), requested)
      return parsed !== undefined ? parsed.code : ''
    },
    (a: string, b: string): boolean => a === b
  )
}

function findTracks(el: Object | undefined): Record<string, Object>[] {
  if (el === undefined || el === null) return []
  if (Array.isArray(el)) {
    const objs: Record<string, Object>[] = []
    let looksLikeTrack: boolean = false
    for (let i: number = 0; i < el.length; i++) {
      const o: Record<string, Object> | undefined = asJsonObj(el[i] as Object)
      if (o === undefined) continue
      objs.push(o)
      if (!looksLikeTrack) {
        const hasTime: boolean = SF_TIME_KEYS.some((k: string) => jsonStr(o, k) !== '')
        const hasDesc: boolean = SF_DESC_KEYS.some((k: string) => jsonStr(o, k) !== '')
        if (hasTime && hasDesc) looksLikeTrack = true
      }
    }
    if (looksLikeTrack) return objs
    for (let i: number = 0; i < el.length; i++) {
      const nested: Record<string, Object>[] = findTracks(el[i] as Object)
      if (nested.length > 0) return nested
    }
    return []
  }
  const obj: Record<string, Object> | undefined = asJsonObj(el)
  if (obj !== undefined) {
    const keys: string[] = Object.keys(obj)
    for (let i: number = 0; i < keys.length; i++) {
      const nested: Record<string, Object>[] = findTracks(obj[keys[i]])
      if (nested.length > 0) return nested
    }
  }
  return []
}

function firstNonEmpty(o: Record<string, Object>, keys: string[]): string {
  for (let i: number = 0; i < keys.length; i++) {
    const v: string = jsonStr(o, keys[i])
    if (v !== '') return v
  }
  return ''
}

export class PickupSfClient {
  private wire: PickupWire
  private crypto: PickupCrypto
  private onCookieRefreshed?: (oldToken: string, newToken: string) => void

  constructor(
    wire: PickupWire,
    crypto: PickupCrypto,
    onCookieRefreshed?: (oldToken: string, newToken: string) => void
  ) {
    this.wire = wire
    this.crypto = crypto
    this.onCookieRefreshed = onCookieRefreshed
  }

  async sendValidCode(phone: string, gt: Record<string, string>): Promise<void> {
    const payload: Record<string, Object> = {
      'sendMobile': phone,
      'captcha_args': {
        'lot_number': gt['lot_number'] ?? '',
        'captcha_output': gt['captcha_output'] ?? '',
        'pass_token': gt['pass_token'] ?? '',
        'gen_time': gt['gen_time'] ?? ''
      }
    }
    const env: Record<string, Object> = await this.execMimp(
      this.mimpPost('/mcs-mimp/sendValidCode', JSON.stringify(payload), '')
    )
    this.checkMimpBiz(env, '发送验证码失败')
  }

  async loginByMobile(phone: string, smsCode: string, nowMs: number = Date.now()): Promise<PickupCredential> {
    const body: string = JSON.stringify({
      'channel': 'WEIXIN',
      'mobile': phone,
      'validCode': smsCode,
      'from': 'weixin'
    })
    const req: PickupHttpRequest = this.mimpPost('/mcs-mimp/loginByMobile', body, '')
    const reply: PickupHttpReply = await this.sendSafe(req)
    this.checkMimpHttp(reply)
    const env: Record<string, Object> = this.parseObject(reply.body)
    this.checkMimpBiz(env, '登录失败')

    const cookies: Record<string, string> = {}
    for (let i: number = 0; i < reply.setCookies.length; i++) {
      const sc: string = reply.setCookies[i]
      if (isExpiredSetCookie(sc)) continue
      const kv: string = sc.split(';')[0]
      const eq: number = kv.indexOf('=')
      if (eq > 0) {
        const k: string = kv.slice(0, eq).trim()
        const v: string = kv.slice(eq + 1).trim()
        if (k !== '' && v !== '') cookies[k] = v
      }
    }
    const keys: string[] = Object.keys(cookies)
    const hasSession: boolean = cookies['sessionId'] !== undefined ||
      cookies['JSESSIONID'] !== undefined || cookies['_login_user_id_'] !== undefined
    if (!hasSession) {
      throw new PickupPlatformError('parse_failed', 'sf', '登录失败：响应未携带 MIMP 会话 Cookie')
    }
    const parts: string[] = []
    for (let i: number = 0; i < keys.length; i++) {
      parts.push(keys[i] + '=' + cookies[keys[i]])
    }
    const cookieHeader: string = parts.join('; ')
    const extra: Record<string, string> = { 'mobile': phone, 'mimp': '1' }
    try {
      const seg: string = await this.mintStaticSeg(cookieHeader)
      if (seg.length === 10) extra['staticSeg'] = seg
    } catch {
      // Static segment will be fetched lazily on first identity code request.
    }
    return new PickupCredential('sf', cookieHeader, extra, nowMs)
  }

  loginWithToken(token: string, nowMs: number = Date.now()): PickupCredential {
    const clean: string = token.trim()
    const exp: number | undefined = decodeJwtExp(clean)
    const extra: Record<string, string> = {}
    if (exp !== undefined) extra['exp'] = Math.floor(exp).toString()
    return new PickupCredential('sf', clean, extra, nowMs)
  }

  async mintStaticSeg(cookieHeader: string): Promise<string> {
    const code: string = await this.createIdentityCode(cookieHeader)
    const idx: number = code.indexOf(SF_ACS)
    const seg: string = idx >= 0 ? code.slice(idx + SF_ACS.length) : ''
    if (seg.length !== 10) {
      throw new PickupPlatformError('parse_failed', 'sf', '身份码结构异常：缺少 10 位静态段')
    }
    return seg
  }

  async checkAlive(cred: PickupCredential, nowMs: number = Date.now()): Promise<boolean> {
    if (cred.extra['mimp'] === '1') {
      if (cred.token.trim() === '') return false
      try {
        await this.queryStudentWaittingWaybill(cred.token)
        return true
      } catch (err) {
        if (err instanceof PickupPlatformError && err.kind === 'need_relogin') return false
        throw err as Error
      }
    }
    const expRaw: string = cred.extra['exp'] ?? ''
    if (expRaw !== '') {
      const expSec: number = Number(expRaw)
      if (Number.isFinite(expSec) && Math.floor(nowMs / 1000) >= expSec) return false
    }
    try {
      const env: Record<string, Object> = await this.callLegacy(cred.token, 'GET', '/e-uc/user/v2/loginUserInfo', '', {})
      return jsonBool(env, 'success') === true || jsonStr(env, 'code') === '200'
    } catch (err) {
      if (err instanceof PickupPlatformError && err.kind === 'need_relogin') return false
      throw err as Error
    }
  }

  async fetchIdentityCode(cred: PickupCredential, nowMs: number = Date.now()): Promise<PickupIdentityCode> {
    const seg: string = cred.extra['staticSeg'] ?? ''
    if (seg.length === 10) {
      return new PickupIdentityCode(
        'sf', 'BARCODE', sfBuildLocalIdentityCode(Math.floor(nowMs / 1000), seg), nowMs + SF_REFRESH_PERIOD_MS
      )
    }
    if (cred.extra['mimp'] === '1' && cred.token !== '') {
      const content: string = await this.createIdentityCode(cred.token)
      return new PickupIdentityCode('sf', 'BARCODE', content, nowMs + SF_REFRESH_PERIOD_MS)
    }
    const env: Record<string, Object> = await this.callLegacy(cred.token, 'POST', '/e-mini/mini/credentialPerson', '{}', {})
    const data: string = jsonStr(this.requireLegacyDataObj(env), 'data')
    if (data === '') throw new PickupPlatformError('parse_failed', 'sf', 'credentialPerson 响应缺 data')
    return new PickupIdentityCode('sf', 'BARCODE', data, nowMs + SF_REFRESH_PERIOD_MS)
  }

  async fetchExpressList(cred: PickupCredential): Promise<PickupExpressItem[]> {
    if (cred.extra['mimp'] === '1' && cred.token !== '') {
      const arr: Object[] = await this.queryStudentWaittingWaybill(cred.token)
      const out: PickupExpressItem[] = []
      for (let i: number = 0; i < arr.length; i++) {
        const obj: Record<string, Object> | undefined = asJsonObj(arr[i])
        if (obj !== undefined) out.push(mapSfCampusExpress(obj))
      }
      return out
    }
    const body: string = JSON.stringify({ 'pageNum': 1, 'pageSize': SF_PAGE_SIZE, 'scanFlag': false })
    const env: Record<string, Object> = await this.callLegacy(cred.token, 'POST', '/e-mini/mini/searchWaybill', body, {})
    const data: Record<string, Object> | undefined = jsonObj(this.requireLegacyDataObj(env), 'data')
    const records: Object[] = jsonArr(data, 'records')
    const out: PickupExpressItem[] = []
    for (let i: number = 0; i < records.length; i++) {
      const obj: Record<string, Object> | undefined = asJsonObj(records[i])
      if (obj !== undefined) out.push(mapSfLegacyExpress(obj))
    }
    return out
  }

  async fetchPickupCode(cred: PickupCredential, expressId: string): Promise<string> {
    if (expressId === '' || cred.extra['mimp'] === '1') return ''
    const stationIds: string[] = []
    for (let page: number = 1; page <= SF_PICKUP_PROBE_PAGES; page++) {
      const body: string = JSON.stringify({ 'pageNum': page, 'pageSize': SF_PAGE_SIZE, 'scanFlag': false })
      const env: Record<string, Object> = await this.callLegacy(cred.token, 'POST', '/e-mini/mini/searchWaybill', body, {})
      const records: Object[] = jsonArr(jsonObj(this.requireLegacyDataObj(env), 'data'), 'records')
      if (records.length === 0) break
      for (let i: number = 0; i < records.length; i++) {
        const o: Record<string, Object> | undefined = asJsonObj(records[i])
        if (o === undefined) continue
        const sid: string = jsonStr(o, 'stationId')
        if (sid !== '' && stationIds.indexOf(sid) < 0) stationIds.push(sid)
        if (jsonStr(o, 'billCode').toUpperCase() === expressId.toUpperCase()) {
          if (isCollected(o)) return ''
          const hit: string = matchSfPickup(o, expressId)
          if (hit !== '') return hit
        }
      }
    }
    for (let i: number = 0; i < stationIds.length; i++) {
      const body: string = JSON.stringify({ 'billCode': expressId, 'stationId': stationIds[i] })
      const env: Record<string, Object> = await this.callLegacy(cred.token, 'POST', '/e-mini/warehouse/getWaybillInfo', body, {})
      if (WAYBILL_MISS_CODES.indexOf(jsonStr(env, 'code')) >= 0) continue
      const data: Record<string, Object> | undefined = jsonObj(this.requireLegacyDataObj(env), 'data')
      if (data === undefined) continue
      const hit: string = matchSfPickup(data, expressId)
      if (hit !== '') return hit
    }
    return ''
  }

  async fetchPickupCodeWithSuffix(cred: PickupCredential, billCode: string, mobileSuffix: string): Promise<string> {
    if (cred.extra['mimp'] === '1' || billCode === '' || mobileSuffix.length !== 4) return ''
    const stationIds: string[] = []
    for (let page: number = 1; page <= 2; page++) {
      const body: string = JSON.stringify({ 'pageNum': page, 'pageSize': SF_PAGE_SIZE, 'scanFlag': false })
      const env: Record<string, Object> = await this.callLegacy(cred.token, 'POST', '/e-mini/mini/searchWaybill', body, {})
      const records: Object[] = jsonArr(jsonObj(this.requireLegacyDataObj(env), 'data'), 'records')
      if (records.length === 0) break
      for (let i: number = 0; i < records.length; i++) {
        const o: Record<string, Object> | undefined = asJsonObj(records[i])
        if (o === undefined) continue
        if (jsonStr(o, 'billCode').toUpperCase() === billCode.toUpperCase() && isCollected(o)) return ''
        const sid: string = jsonStr(o, 'stationId')
        if (sid !== '' && stationIds.indexOf(sid) < 0) stationIds.push(sid)
      }
    }
    for (let i: number = 0; i < stationIds.length; i++) {
      const body: string = JSON.stringify({
        'billCode': billCode, 'mobileSuffix': mobileSuffix, 'stationId': stationIds[i]
      })
      const env: Record<string, Object> = await this.callLegacy(
        cred.token, 'POST', '/e-mini/warehouse/v2/getWaybillPickupCode', body, {}
      )
      if (WAYBILL_MISS_CODES.indexOf(jsonStr(env, 'code')) >= 0) continue
      const data: Record<string, Object> | undefined = jsonObj(this.requireLegacyDataObj(env), 'data')
      if (data === undefined) continue
      const hit: string = matchSfPickup(data, billCode)
      if (hit !== '') return hit
    }
    return ''
  }

  async fetchDetail(cred: PickupCredential, item: PickupExpressItem): Promise<PickupExpressDetail | undefined> {
    if (cred.extra['mimp'] === '1' || item.trackingNo === '') return undefined
    try {
      const env: Record<string, Object> = await this.callLegacy(
        cred.token, 'GET', '/e-order/order/mini/route/detail', '',
        { 'billCode': item.trackingNo, 'expressBrandCode': 'SF' }
      )
      const data: Object | undefined = this.requireLegacyDataObj(env)['data']
      const nodes: Record<string, Object>[] = findTracks(data)
      if (nodes.length === 0) return undefined
      const detail: PickupExpressDetail = new PickupExpressDetail()
      detail.trackingNo = item.trackingNo
      detail.courier = '顺丰速运'
      detail.goodsName = item.summary
      for (let i: number = 0; i < nodes.length; i++) {
        const o: Record<string, Object> = nodes[i]
        detail.tracks.push(new PickupTrackPoint(
          firstNonEmpty(o, ['opName', 'status']),
          firstNonEmpty(o, ['acceptTime', 'opTime', 'time']),
          firstNonEmpty(o, ['remark', 'opDesc', 'description', 'content'])
        ))
      }
      return detail
    } catch {
      return undefined
    }
  }

  private async createIdentityCode(cookieHeader: string): Promise<string> {
    const env: Record<string, Object> = await this.execMimp(
      this.mimpPostUrl(MIMP_CREATE_IDENTITY_CODE, '{}', cookieHeader, SF_MIMP_REFERER), cookieHeader
    )
    const code: string = jsonStr(env, 'obj')
    if (jsonBool(env, 'success') === true && code !== '') return code
    const errCode: string = jsonStr(env, 'errorCode')
    const errMsg: string = jsonStr(env, 'errorMessage') || jsonStr(env, 'message')
    if (isMimpAuthExpired(errCode, errMsg)) throw new PickupPlatformError('need_relogin', 'sf', '登录态失效')
    throw new PickupPlatformError('parse_failed', 'sf', '顺丰身份码获取失败：' + (errMsg || errCode))
  }

  private async queryStudentWaittingWaybill(cookieHeader: string): Promise<Object[]> {
    const env: Record<string, Object> = await this.execMimp(
      this.mimpPostUrl(MIMP_QUERY_WAITTING_WAYBILL, '{}', cookieHeader, SF_MIMP_REFERER), cookieHeader
    )
    if (jsonBool(env, 'success') === true) return jsonArr(env, 'obj')
    const errCode: string = jsonStr(env, 'errorCode')
    const errMsg: string = jsonStr(env, 'errorMessage') || jsonStr(env, 'message')
    if (isMimpAuthExpired(errCode, errMsg)) throw new PickupPlatformError('need_relogin', 'sf', '登录态失效')
    throw new PickupPlatformError('parse_failed', 'sf', '顺丰查询失败：' + (errMsg || errCode))
  }

  private mimpPost(apiPath: string, body: string, cookieHeader: string): PickupHttpRequest {
    return this.mimpPostUrl(SF_MIMP_BASE + apiPath, body, cookieHeader, SF_MIMP_BASE + '/login')
  }

  private mimpPostUrl(url: string, body: string, cookieHeader: string, referer: string): PickupHttpRequest {
    const ts: number = Date.now()
    const headers: Record<string, string> = {
      'User-Agent': SF_MIMP_UA,
      'Accept': 'application/json, text/plain, */*',
      'Content-Type': 'application/json;charset=UTF-8',
      'timestamp': ts.toString(),
      'signature': sfMimpSignature(ts),
      'sysCode': SF_MIMP_SYS_CODE,
      'channel': SF_MIMP_CHANNEL,
      'platform': SF_MIMP_PLATFORM,
      'Origin': SF_MIMP_ORIGIN,
      'Referer': referer
    }
    if (cookieHeader !== '') headers['Cookie'] = cookieHeader
    return new PickupHttpRequest('POST', url, headers, body)
  }

  private checkMimpHttp(reply: PickupHttpReply): void {
    const loginRedirect: boolean = reply.status >= 300 && reply.status < 400 &&
      reply.location.toLowerCase().indexOf('login') >= 0
    if (reply.status === 401 || loginRedirect) {
      throw new PickupPlatformError('need_relogin', 'sf', '登录态失效')
    }
    if (reply.status < 200 || reply.status >= 300) {
      throw new PickupPlatformError('network', 'sf', '网络请求失败（HTTP ' + reply.status.toString() + '）')
    }
    if (reply.body.trimStart().startsWith('<')) {
      throw new PickupPlatformError('need_relogin', 'sf', '登录态失效')
    }
  }

  private checkMimpBiz(env: Record<string, Object>, what: string): void {
    const errCode: string = jsonStr(env, 'errorCode')
    if (errCode !== '' && errCode !== 'null') {
      const msg: string = jsonStr(env, 'errorMessage') || jsonStr(env, 'message') || errCode
      throw new PickupPlatformError('parse_failed', 'sf', what + '：' + msg)
    }
    if (jsonBool(env, 'success') === false) {
      const msg: string = jsonStr(env, 'errorMessage') || jsonStr(env, 'message') || '未知错误'
      throw new PickupPlatformError('parse_failed', 'sf', what + '：' + msg)
    }
  }

  private async execMimp(req: PickupHttpRequest, currentCookieHeader: string = ''): Promise<Record<string, Object>> {
    const reply: PickupHttpReply = await this.sendSafe(req)
    this.checkMimpHttp(reply)
    const env: Record<string, Object> = this.parseObject(reply.body)
    if (currentCookieHeader !== '' && jsonBool(env, 'success') === true && reply.setCookies.length > 0) {
      const res = mergeSetCookies(currentCookieHeader, reply.setCookies)
      if (res.changed && this.onCookieRefreshed !== undefined) {
        this.onCookieRefreshed(currentCookieHeader, res.merged)
      }
    }
    return env
  }

  private async callLegacy(
    token: string,
    method: string,
    path: string,
    body: string,
    query: Record<string, string>
  ): Promise<Record<string, Object>> {
    const headers: Record<string, string> = sfYshoufaSignedHeaders(
      method, token, body, query, makeNonce(), Date.now()
    )
    if (body !== '') headers['Content-Type'] = 'application/json;charset=UTF-8'
    let url: string = SF_YSHOUFA_BASE + path
    const qKeys: string[] = Object.keys(query)
    if (qKeys.length > 0) {
      const qs: string[] = []
      for (let i: number = 0; i < qKeys.length; i++) {
        qs.push(encodeURIComponent(qKeys[i]) + '=' + encodeURIComponent(query[qKeys[i]]))
      }
      url += '?' + qs.join('&')
    }
    const reply: PickupHttpReply = await this.sendSafe(new PickupHttpRequest(method, url, headers, body))
    if (reply.status === 401) throw new PickupPlatformError('need_relogin', 'sf', '登录态失效')
    if (reply.status === 400) {
      throw new PickupPlatformError('sign_failed', 'sf', '网关 400：请检查系统时间/签名')
    }
    if (reply.status < 200 || reply.status >= 300) {
      throw new PickupPlatformError('network', 'sf', 'HTTP ' + reply.status.toString())
    }
    const raw: Record<string, Object> = this.parseObject(reply.body)
    const k: string = jsonStr(raw, 'k')
    const v: string = jsonStr(raw, 'v')
    if (k !== '' && v !== '') {
      const plain: string = await sfDecryptKv(this.crypto, k, v)
      return this.parseObject(plain)
    }
    return raw
  }

  private requireLegacyDataObj(env: Record<string, Object>): Record<string, Object> {
    if (jsonBool(env, 'success') === true || jsonStr(env, 'code') === '200') {
      return env
    }
    const code: string = jsonStr(env, 'code')
    if (code === 'e-mini_200_B_101') throw new PickupPlatformError('need_relogin', 'sf', '登录态失效')
    const msg: string = jsonStr(env, 'msg')
    throw new PickupPlatformError('parse_failed', 'sf', msg === '' ? '业务失败 ' + code : '业务失败 ' + code + ' ' + msg)
  }

  private parseObject(body: string): Record<string, Object> {
    if (body.trim() === '') throw new PickupPlatformError('parse_failed', 'sf', '空响应体')
    const obj: Record<string, Object> | undefined = parseJsonObject(body)
    if (obj === undefined) throw new PickupPlatformError('parse_failed', 'sf', '响应非 JSON 对象')
    return obj
  }

  private async sendSafe(req: PickupHttpRequest): Promise<PickupHttpReply> {
    try {
      return await this.wire.send(req)
    } catch (err) {
      if (err instanceof PickupPlatformError) throw err
      throw new PickupPlatformError('network', 'sf', '无法连接顺丰服务，请检查网络')
    }
  }
}

export function extractSfSessionCookies(header: string): string {
  const map: Record<string, string> = parseCookieHeader(header)
  if (map['_login_user_id_'] === undefined && map['sessionId'] === undefined) return ''
  return header.trim()
}
