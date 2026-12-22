// Taobao & Cainiao MTOP + H5 SMS login protocol client ported from Android PR #62
// (MtH5Signer.kt, TaobaoMtopClient.kt, TaobaoHttp.kt, TaobaoLoginClient.kt, CainiaoIdentity.kt, TaobaoAdapter.kt).
// Pure TS, no @kit.* imports.

import {
  PickupCredential, PickupExpressDetail, PickupExpressItem, PickupHttpReply,
  PickupHttpRequest, PickupIdentityCode, PickupPlatformError, PickupTrackPoint, PickupWire,
  TbAccountOption, asJsonObj, extractSetCookieValue, formatCookieHeader, isCompleteWaybill,
  jsonArr, jsonBool, jsonNum, jsonObj, jsonStr, parseChinaDateTimeMs, parseCookieHeader,
  parseJsonObject, pickupMd5Hex, usablePickupCode
} from './PickupModels'

export const TB_MTOP_APP_KEY: string = '12574478'
export const TB_MTOP_GATEWAY: string = 'https://h5api.m.taobao.com/h5/'
export const TB_MTOP_REFERER: string = 'https://pages-fast.m.taobao.com/'
export const TB_H5_REFERER: string = 'https://h5.m.taobao.com/'
export const TB_LOGIN_URL_BASE: string = 'https://login.m.taobao.com/login.htm'
const TB_SMS_LOGIN_PAGE: string =
  'https://login.m.taobao.com/havanaone/login/login.htm?bizEntrance=taobao_h5&bizName=taobao&loginFrom=wap_tb'
const TB_SEND_SMS_URL: string =
  'https://login.m.taobao.com/havanaone/loginLegacy/sms/sendSms.do?bizEntrance=taobao_h5&bizName=taobao'
const TB_SUBMIT_SMS_URL: string =
  'https://login.m.taobao.com/havanaone/loginLegacy/sms/login.do?bizEntrance=taobao_h5&bizName=taobao'

const TB_DESKTOP_UA: string =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'
const TB_LOGIN_UA: string =
  'Mozilla/5.0 (Linux; Android 6.0; Nexus 5 Build/MRA58N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36'

const API_IDENTITY_MESSAGE: string = 'mtop.cainiao.pickup.identity.getIdentityMessage'
const API_CAINIAO_OUTBOUND: string = 'mtop.cainiao.nbpickup.identitycode.get'
const API_QUERY_MULTI_STATION_PACKAGES: string = 'mtop.cainiao.pickup.search.queryMultiStationPackages'
const API_MULTI_ONE_SEARCH: string = 'mtop.cainiao.pickup.search.multiOneSearch'
const API_LOGIC_DETAIL: string = 'mtop.cainiao.pickup.query.logicdetail'
const API_ALIVE_PROBE: string = 'mtop.cainiao.pickup.search.getTimeStamp'

const STATION_TYPES: string[] = ['XY', 'YZ', 'XN']
const PKG_LIST_KEYS: string[] = [
  'packageList', 'packages', 'pkgList', 'waybillList', 'cabinetPackages',
  'packageDTOList', 'mailNoList', 'list'
]
const ISSUED_STATION_CODE: RegExp = /^[A-Z]{2}[A-Za-z0-9]{8,62}$/
const VALID_BARCODE: RegExp = /^[A-Za-z0-9_-]{6,80}$/
const LOGIN_CHECK_URL_RE: RegExp = /https:\/\/passport\.taobao\.com\/iv\/[^"'\s]+havana_iv_token=[A-Za-z0-9\-_]+/

export function mtH5Sign(token: string, t: string, appKey: string, data: string): string {
  return pickupMd5Hex(token + '&' + t + '&' + appKey + '&' + data)
}

export function extractMh5Token(cookieValue: string): string {
  if (!cookieValue) return ''
  const idx: number = cookieValue.indexOf('_')
  return idx >= 0 ? cookieValue.slice(0, idx) : cookieValue
}

function acceptsTaobaoUrl(raw: string): boolean {
  const m = raw.match(/^https:\/\/([^\/?#:@]+)(?::443)?(?:[\/?#]|$)/i)
  if (m === null || m[1] === undefined) return false
  const host: string = m[1].toLowerCase()
  return host === 'taobao.com' || host.endsWith('.taobao.com')
}

function resolveHttpsUrl(base: string, next: string): string {
  if (next.startsWith('https://')) return next
  const originMatch = base.match(/^(https:\/\/[^\/?#]+)/i)
  if (originMatch === null) return ''
  const origin: string = originMatch[1]
  if (next.startsWith('//')) return 'https:' + next
  if (next.startsWith('/')) return origin + next
  const basePath: string = base.split('?')[0].split('#')[0]
  const slash: number = basePath.lastIndexOf('/')
  return (slash >= 'https://'.length ? basePath.slice(0, slash + 1) : origin + '/') + next
}

function formEncode(pairs: [string, string][]): string {
  const out: string[] = []
  for (let i: number = 0; i < pairs.length; i++) {
    out.push(encodeURIComponent(pairs[i][0]) + '=' + encodeURIComponent(pairs[i][1]))
  }
  return out.join('&')
}

function missingCainiaoProfile(val: string): boolean {
  return val.toLowerCase().indexOf('waybill-5026') >= 0 || val.indexOf('手淘用户不存在') >= 0
}

function nestedObject(val: Object | undefined): Record<string, Object> | undefined {
  if (val === undefined || val === null) return undefined
  if (typeof val === 'string' && val.length <= 32768) {
    return parseJsonObject(val)
  }
  return asJsonObj(val)
}

function recordRequires(rec: Record<string, Object>, field: string): boolean {
  const s: string = jsonStr(rec, field).toLowerCase()
  return s === 'true' || s === '1'
}

function recordDenies(rec: Record<string, Object>, field: string): boolean {
  const s: string = jsonStr(rec, field).toLowerCase()
  return s === 'false' || s === '0'
}

function requireCainiaoAuthorized(records: Record<string, Object>[]): void {
  for (let i: number = 0; i < records.length; i++) {
    if (recordRequires(records[i], 'needLogin')) {
      throw new PickupPlatformError('need_relogin', 'taobao', '登录态失效')
    }
  }
  let requirement: string = ''
  if (records.some((r: Record<string, Object>) => recordRequires(r, 'needBindPhone'))) {
    requirement = 'MOBILE'
  } else if (records.some((r: Record<string, Object>) => recordRequires(r, 'needVerify'))) {
    requirement = 'VERIFICATION'
  } else if (records.some((r: Record<string, Object>) => {
    const fields: string[] = ['errorCode', 'code', 'errorMsg', 'errorMessage', 'message']
    return fields.some((f: string) => missingCainiaoProfile(jsonStr(r, f)))
  })) {
    requirement = 'PROFILE'
  } else if (records.some((r: Record<string, Object>) => recordRequires(r, 'needAuth'))) {
    requirement = 'AUTHORIZATION'
  }
  if (requirement !== '') {
    throw new PickupPlatformError('need_activate', 'taobao', '请在官方页面确认', requirement)
  }
  if (records.some((r: Record<string, Object>) => recordDenies(r, 'success') || recordDenies(r, 'isSuccess'))) {
    throw new PickupPlatformError('parse_failed', 'taobao', '平台未返回可用的取件身份码')
  }
}

export function cainiaoCheckAccess(response: Record<string, Object>): void {
  const outer: Record<string, Object> | undefined = nestedObject(response['data'])
  const data: Record<string, Object> | undefined = nestedObject(outer !== undefined ? outer['data'] : undefined)
  const modelSource: Record<string, Object> | undefined = data !== undefined ? data : outer
  const model: Record<string, Object> | undefined = nestedObject(modelSource !== undefined ? modelSource['model'] : undefined)
  const recs: Record<string, Object>[] = [response]
  if (outer !== undefined) recs.push(outer)
  if (data !== undefined) recs.push(data)
  if (model !== undefined) recs.push(model)
  requireCainiaoAuthorized(recs)
}

export function cainiaoParseTaobaoIdentity(response: Record<string, Object>, requestedAt: number): PickupIdentityCode {
  const outer: Record<string, Object> | undefined = nestedObject(response['data'])
  const data: Record<string, Object> | undefined = nestedObject(outer !== undefined ? outer['data'] : undefined)
  const model: Record<string, Object> | undefined = nestedObject(data !== undefined ? data['model'] : undefined)
  const recs: Record<string, Object>[] = [response]
  if (outer !== undefined) recs.push(outer)
  if (data !== undefined) recs.push(data)
  if (model !== undefined) recs.push(model)
  requireCainiaoAuthorized(recs)
  const rawVal: Object | undefined = data !== undefined ? data['identityCode'] : undefined
  const value: string = typeof rawVal === 'string' ? rawVal.trim() : ''
  if (value.length < 6 || value.length > 512 || /[^!-~]/.test(value) || value.indexOf('*') >= 0) {
    throw new PickupPlatformError('parse_failed', 'taobao', '平台未返回可用的取件身份码')
  }
  return new PickupIdentityCode('taobao', 'QR', value, requestedAt + 180000)
}

export function cainiaoParseOutbound(response: Record<string, Object>, requestedAt: number): PickupIdentityCode {
  const outer: Record<string, Object> | undefined = nestedObject(response['data'])
  const data: Record<string, Object> | undefined = nestedObject(outer !== undefined ? outer['data'] : undefined) ?? outer
  const model: Record<string, Object> | undefined = nestedObject(data !== undefined ? data['model'] : undefined)
  const recs: Record<string, Object>[] = [response]
  if (outer !== undefined) recs.push(outer)
  if (data !== undefined) recs.push(data)
  if (model !== undefined) recs.push(model)
  requireCainiaoAuthorized(recs)
  if (model === undefined) {
    throw new PickupPlatformError('parse_failed', 'taobao', '平台未返回可用的取件身份码')
  }
  const uncertain: boolean = recordDenies(model, 'certificated') &&
    recordDenies(model, 'weakCertificated') && recordDenies(model, 'xnCertificated')
  const rawCode: Object | undefined = model['identityCode']
  const code: string = typeof rawCode === 'string' ? rawCode.trim() : ''
  const expSec: number | undefined = jsonNum(model, 'expireTime')
  const validSec: boolean = expSec !== undefined && expSec >= 1 && expSec <= 86400
  if (uncertain && (!validSec || !ISSUED_STATION_CODE.test(code))) {
    throw new PickupPlatformError('need_activate', 'taobao', '请以菜鸟官方网页为准', 'CHECK_WEB')
  }
  if (!validSec || expSec === undefined || !VALID_BARCODE.test(code) || !/\d/.test(code)) {
    throw new PickupPlatformError('parse_failed', 'taobao', '平台未返回可用的取件身份码')
  }
  return new PickupIdentityCode('taobao', 'BARCODE', code, requestedAt + Math.floor(expSec) * 1000)
}

export class TaobaoSmsLoginResult {
  status: string = 'done' // 'done' | 'need_select' | 'risk_check'
  credential: PickupCredential | undefined = undefined
  accounts: TbAccountOption[] = []
  riskUrl: string = ''
}

class TaobaoCookieJar {
  private map: Record<string, string> = {}

  storeSetCookies(lines: string[]): void {
    for (let i: number = 0; i < lines.length; i++) {
      const pair: string = lines[i].split(';')[0].trim()
      const eq: number = pair.indexOf('=')
      if (eq <= 0) continue
      const name: string = pair.slice(0, eq).trim()
      const value: string = pair.slice(eq + 1)
      if (value === 'deleted' || value === '') {
        const next: Record<string, string> = {}
        const keys: string[] = Object.keys(this.map)
        for (let k: number = 0; k < keys.length; k++) {
          if (keys[k] !== name) next[keys[k]] = this.map[keys[k]]
        }
        this.map = next
      } else this.map[name] = value
    }
  }

  mergeHeader(header: string): void {
    const parsed: Record<string, string> = parseCookieHeader(header)
    const keys: string[] = Object.keys(parsed)
    for (let i: number = 0; i < keys.length; i++) {
      this.map[keys[i]] = parsed[keys[i]]
    }
  }

  header(): string {
    return formatCookieHeader(this.map)
  }

  get(name: string): string {
    return this.map[name] ?? ''
  }

  toRecord(): Record<string, string> {
    return this.map
  }
}

class TkEntry {
  tk: string = ''
  enc: string = ''
  constructor(tk: string, enc: string) {
    this.tk = tk
    this.enc = enc
  }
}

function parseSmsReply(body: string): Record<string, Object>[] {
  const root: Record<string, Object> | undefined = parseJsonObject(body)
  if (root === undefined) {
    throw new PickupPlatformError('parse_failed', 'taobao', '无法识别淘宝登录响应，请改用网页登录')
  }
  const records: Record<string, Object>[] = [root]
  const fields: string[] = ['content', 'data']
  for (let i: number = 0; i < fields.length; i++) {
    const obj: Record<string, Object> | undefined = jsonObj(root, fields[i])
    if (obj === undefined) continue
    records.push(obj)
    const inner: Record<string, Object> | undefined = jsonObj(obj, 'data')
    if (inner !== undefined) records.push(inner)
  }
  return records
}

function replyField(records: Record<string, Object>[], key: string): string {
  for (let i: number = 0; i < records.length; i++) {
    const v: string = jsonStr(records[i], key)
    if (v !== '') return v
  }
  return ''
}

function checkSmsReplyError(records: Record<string, Object>[]): void {
  const message: string = replyField(records, 'titleMsg') ||
    replyField(records, 'errorMsg') || replyField(records, 'message')
  const hasFlagFail: boolean = records.some((r: Record<string, Object>) =>
    jsonStr(r, 'hasError') === 'true' || jsonStr(r, 'success') === 'false'
  )
  const loginResult: string = replyField(records, 'loginResult')
  const failed: boolean = hasFlagFail || loginResult === 'fail' || loginResult === 'error' ||
    replyField(records, 'errorMsg') !== '' ||
    (replyField(records, 'titleMsg') !== '' && loginResult !== 'success' && replyField(records, 'redirectUrl') === '')
  if (!failed) return
  if (['安全验证', '安全校验', '人机验证', '滑块', '风险'].some((k: string) => message.indexOf(k) >= 0)) {
    throw new PickupPlatformError('parse_failed', 'taobao', '请通过淘宝网页登录完成安全验证')
  }
  if (['频繁', '次数', '上限'].some((k: string) => message.indexOf(k) >= 0)) {
    throw new PickupPlatformError('rate_limited', 'taobao', '淘宝限制了请求次数，请稍后再试')
  }
  if (message.indexOf('过期') >= 0 || message.indexOf('失效') >= 0) {
    throw new PickupPlatformError('parse_failed', 'taobao', '短信验证码已过期，请重新获取')
  }
  if (message.indexOf('校验码') >= 0 || message.indexOf('验证码') >= 0) {
    throw new PickupPlatformError('parse_failed', 'taobao', '验证码未通过，请核对最近收到的短信')
  }
  throw new PickupPlatformError('parse_failed', 'taobao', '短信登录未完成授权，请改用淘宝网页登录')
}

function makeTraceSuffix(): string {
  const chars: string = '0123456789abcdef'
  let out: string = ''
  for (let i: number = 0; i < 12; i++) out += chars.charAt(Math.floor(Math.random() * 16))
  return out
}

export class PickupTaobaoClient {
  private wire: PickupWire
  private tkCache: Record<string, TkEntry> = {}
  private loginJar: TaobaoCookieJar | undefined = undefined
  private csrf: string = ''
  private smsToken: string = ''
  private pendingPhone: string = ''
  private pendingAccounts: TbAccountOption[] = []
  private selectReturnUrl: string = ''

  constructor(wire: PickupWire) {
    this.wire = wire
  }

  hasPendingSms(): boolean {
    return this.loginJar !== undefined
  }

  loginCookieHeader(): string {
    return this.loginJar !== undefined ? this.loginJar.header() : ''
  }

  discardPendingLogin(): void {
    this.loginJar = undefined
    this.csrf = ''
    this.smsToken = ''
    this.pendingPhone = ''
    this.pendingAccounts = []
    this.selectReturnUrl = ''
  }

  async checkAlive(cred: PickupCredential): Promise<boolean> {
    try {
      const res: Record<string, Object> = await this.mtopRequest(cred, API_ALIVE_PROBE, '1.0', '{}', TB_MTOP_REFERER)
      cainiaoCheckAccess(res)
      return true
    } catch (err) {
      if (err instanceof PickupPlatformError && err.kind === 'need_relogin') return false
      throw err as Error
    }
  }

  async completeWebViewLogin(cookieHeader: string, nowMs: number = Date.now()): Promise<PickupCredential> {
    this.discardPendingLogin()
    const map: Record<string, string> = parseCookieHeader(cookieHeader)
    return await this.verifyAndBuild(map, map['mobile'] ?? '', nowMs)
  }

  async sendSmsCode(phone: string): Promise<void> {
    this.discardPendingLogin()
    const jar: TaobaoCookieJar = new TaobaoCookieJar()
    this.loginJar = jar
    const pageReply: PickupHttpReply = await this.tbGet(TB_SMS_LOGIN_PAGE, jar.header(), TB_SMS_LOGIN_PAGE, TB_LOGIN_UA)
    jar.storeSetCookies(pageReply.setCookies)
    if (pageReply.status < 200 || pageReply.status >= 300) {
      throw new PickupPlatformError('network', 'taobao', '登录页 HTTP ' + pageReply.status.toString())
    }
    const csrfMatch = pageReply.body.match(/"csrfId":"([0-9a-f]+)"/) ??
      pageReply.body.match(/_csrf["'=:\s]+([0-9a-f]{32})/)
    if (csrfMatch === null || csrfMatch[1] === undefined) {
      throw new PickupPlatformError('parse_failed', 'taobao', '无法识别淘宝登录响应，请改用网页登录')
    }
    this.csrf = csrfMatch[1]
    const pairs: [string, string][] = this.commonSmsFields(jar)
    pairs.push(['phoneCode', '86'], ['loginId', phone], ['loginId2', ''], ['countryCode', 'CN'], ['codeLength', '4'])
    const reply: PickupHttpReply = await this.tbPost(TB_SEND_SMS_URL, formEncode(pairs), jar.header(), TB_SMS_LOGIN_PAGE, 'https://login.m.taobao.com', TB_LOGIN_UA)
    jar.storeSetCookies(reply.setCookies)
    if (reply.status === 429) throw new PickupPlatformError('rate_limited', 'taobao', '淘宝限制了请求次数，请稍后再试')
    if (reply.status < 200 || reply.status >= 300) {
      throw new PickupPlatformError('network', 'taobao', '登录接口 HTTP ' + reply.status.toString())
    }
    const recs: Record<string, Object>[] = parseSmsReply(reply.body)
    checkSmsReplyError(recs)
    const token: string = replyField(recs, 'smsToken')
    if (token === '') throw new PickupPlatformError('parse_failed', 'taobao', '无法识别淘宝登录响应，请改用网页登录')
    this.smsToken = token
  }

  async smsLogin(phone: string, smsCode: string, nowMs: number = Date.now()): Promise<TaobaoSmsLoginResult> {
    if (this.loginJar === undefined || this.smsToken === '') {
      throw new PickupPlatformError('parse_failed', 'taobao', '本次登录已过期，请重新登录')
    }
    if (!/^\d{4}$/.test(smsCode)) {
      throw new PickupPlatformError('parse_failed', 'taobao', '请输入收到的 4 位数字验证码')
    }
    this.pendingPhone = phone
    const jar: TaobaoCookieJar = this.loginJar
    const pairs: [string, string][] = this.commonSmsFields(jar)
    pairs.push(
      ['loginId', phone], ['loginId2', ''], ['phoneCode', '86'], ['countryCode', 'CN'],
      ['smsCode', smsCode], ['smsToken', this.smsToken], ['keepLogin', 'false'], ['contextToken', '']
    )
    const reply: PickupHttpReply = await this.tbPost(TB_SUBMIT_SMS_URL, formEncode(pairs), jar.header(), TB_SMS_LOGIN_PAGE, 'https://login.m.taobao.com', TB_LOGIN_UA)
    jar.storeSetCookies(reply.setCookies)
    if (reply.status === 429) throw new PickupPlatformError('rate_limited', 'taobao', '淘宝限制了请求次数，请稍后再试')
    if ((reply.status < 200 || reply.status >= 300) && !(reply.status >= 300 && reply.status < 400)) {
      throw new PickupPlatformError('network', 'taobao', '登录接口 HTTP ' + reply.status.toString())
    }
    let next: string = ''
    if (reply.status >= 300 && reply.status < 400) {
      if (reply.location === '') throw new PickupPlatformError('parse_failed', 'taobao', '短信登录未完成授权，请改用淘宝网页登录')
      next = reply.location
    } else {
      const recs: Record<string, Object>[] = parseSmsReply(reply.body)
      checkSmsReplyError(recs)
      next = replyField(recs, 'redirectUrl')
      if (next === '' && replyField(recs, 'loginResult') !== 'success' &&
        replyField(recs, 'hasError') !== 'false' && replyField(recs, 'success') !== 'true') {
        throw new PickupPlatformError('parse_failed', 'taobao', '无法识别淘宝登录响应，请改用网页登录')
      }
    }
    const result: TaobaoSmsLoginResult = new TaobaoSmsLoginResult()
    if (next !== '') {
      const resolved: string = this.resolveTaobaoPage(TB_SUBMIT_SMS_URL, next)
      if (resolved.split('?')[0].endsWith('/multiAccountSelect.htm')) {
        await this.parseAccountSelectPage(resolved, jar)
        result.status = 'need_select'
        result.accounts = this.pendingAccounts
        return result
      }
      const riskUrl: string = await this.followLoginPages(resolved, jar)
      if (riskUrl !== '') {
        result.status = 'risk_check'
        result.riskUrl = riskUrl
        return result
      }
    }
    result.status = 'done'
    result.credential = await this.verifyAndBuild(jar.toRecord(), phone, nowMs)
    return result
  }

  async selectAccount(uniqId: string, nowMs: number = Date.now()): Promise<TaobaoSmsLoginResult> {
    if (this.loginJar === undefined || this.selectReturnUrl === '' ||
      !this.pendingAccounts.some((a: TbAccountOption) => a.uniqId === uniqId)) {
      throw new PickupPlatformError('parse_failed', 'taobao', '本次登录已过期，请重新登录')
    }
    const jar: TaobaoCookieJar = this.loginJar
    const base: string = this.resolveTaobaoPage(TB_SMS_LOGIN_PAGE, this.selectReturnUrl)
    const sep: string = base.indexOf('?') >= 0 ? '&' : '?'
    const riskUrl: string = await this.followLoginPages(base + sep + 'uniqId=' + encodeURIComponent(uniqId), jar)
    const result: TaobaoSmsLoginResult = new TaobaoSmsLoginResult()
    if (riskUrl !== '') {
      result.status = 'risk_check'
      result.riskUrl = riskUrl
      return result
    }
    const phone: string = this.pendingPhone
    result.status = 'done'
    result.credential = await this.verifyAndBuild(jar.toRecord(), phone, nowMs)
    return result
  }

  async completeRiskCheck(webviewCookieHeader: string, nowMs: number = Date.now()): Promise<PickupCredential> {
    if (this.loginJar === undefined) {
      throw new PickupPlatformError('parse_failed', 'taobao', '登录会话已失效，请重新发送验证码')
    }
    const phone: string = this.pendingPhone
    this.loginJar.mergeHeader(webviewCookieHeader)
    return await this.verifyAndBuild(this.loginJar.toRecord(), phone, nowMs)
  }

  async fetchIdentityCode(cred: PickupCredential, nowMs: number = Date.now()): Promise<PickupIdentityCode> {
    const res: Record<string, Object> = await this.mtopRequest(cred, API_IDENTITY_MESSAGE, '1.0', '{}', TB_MTOP_REFERER)
    return cainiaoParseTaobaoIdentity(res, nowMs)
  }

  async fetchCainiaoOutbound(cred: PickupCredential, nowMs: number = Date.now()): Promise<PickupIdentityCode> {
    const res: Record<string, Object> = await this.mtopRequest(
      cred, API_CAINIAO_OUTBOUND, '1.0', '{"appName":"GUOGUO","verifyVersion":"V2"}', TB_H5_REFERER
    )
    return cainiaoParseOutbound(res, nowMs)
  }

  async fetchExpressList(cred: PickupCredential): Promise<PickupExpressItem[]> {
    const byNo: Record<string, PickupExpressItem> = {}
    const order: string[] = []
    let lastErr: Error | undefined = undefined
    for (let t: number = 0; t < STATION_TYPES.length; t++) {
      const stationType: string = STATION_TYPES[t]
      try {
        for (let p: number = 1; p <= 3; p++) {
          const batch: PickupExpressItem[] = await this.fetchStationPage(cred, stationType, p)
          let addedNew: boolean = false
          for (let i: number = 0; i < batch.length; i++) {
            const item: PickupExpressItem = batch[i]
            if (item.trackingNo === '') continue
            const prev: PickupExpressItem | undefined = byNo[item.trackingNo]
            if (prev === undefined) {
              byNo[item.trackingNo] = item
              order.push(item.trackingNo)
              addedNew = true
            } else {
              byNo[item.trackingNo] = this.mergeStationItem(prev, item)
            }
          }
          if (batch.length === 0 || !addedNew) break
        }
      } catch (err) {
        if (err instanceof PickupPlatformError &&
          (err.kind === 'need_relogin' || err.kind === 'need_activate')) throw err
        if (err instanceof PickupPlatformError && err.kind === 'rate_limited') {
          if (order.length === 0) throw err
          break
        }
        lastErr = err as Error
      }
    }
    if (order.length === 0 && lastErr !== undefined) throw lastErr
    const out: PickupExpressItem[] = []
    for (let i: number = 0; i < order.length; i++) out.push(byNo[order[i]])
    return out
  }

  async lookupWaybill(cred: PickupCredential, expressId: string, listChecked: boolean = false): Promise<PickupExpressItem | undefined> {
    if (!isCompleteWaybill(expressId)) return undefined
    const no: string = expressId.trim().toUpperCase()
    const listHit: PickupExpressItem | undefined = listChecked ? undefined : await this.findInStationList(cred, no, STATION_TYPES)
    if (listHit !== undefined && (listHit.status === 'PICKED' || listHit.pickupCode !== '')) return listHit
    let hitItem: PickupExpressItem | undefined = undefined
    let hitType: string = ''
    try {
      const ts: number = Date.now()
      const data: string = JSON.stringify({
        'searchValue': no,
        'stationType': 'XN',
        'source': 'DEFAULT',
        'traceId': ts.toString() + '-' + makeTraceSuffix(),
        'stationCode': 'POINT_0',
        'searchKey': 'ST_' + ts.toString() + '_POINT_0_' + Math.floor(Math.random() * 1000).toString()
      })
      const json: Record<string, Object> = await this.mtopRequest(cred, API_MULTI_ONE_SEARCH, '1.0', data, TB_MTOP_REFERER)
      cainiaoCheckAccess(json)
      const responses: Object[] = jsonArr(jsonObj(jsonObj(json, 'data'), 'data'), 'pkgResultResps')
      for (let i: number = 0; i < responses.length; i++) {
        const station: Record<string, Object> | undefined = asJsonObj(responses[i])
        if (station === undefined) continue
        const name: string = jsonStr(station, 'stationName') || '菜鸟驿站'
        const addr: string = jsonStr(station, 'stationAddress')
        const pkgs: Object[] = jsonArr(station, 'certainPickupWaybillList')
        for (let j: number = 0; j < pkgs.length; j++) {
          const pkg: Record<string, Object> | undefined = asJsonObj(pkgs[j])
          if (pkg === undefined || jsonStr(pkg, 'waybillNo').toUpperCase() !== no) continue
          const mapped: PickupExpressItem | undefined = this.mapStationItem(pkg, name, addr)
          if (mapped === undefined) continue
          hitItem = hitItem === undefined ? mapped : this.mergeStationItem(hitItem, mapped)
          const st: string = jsonStr(pkg, 'stationType')
          if (hitType === '' && STATION_TYPES.indexOf(st) >= 0) hitType = st
        }
      }
    } catch (err) {
      if (err instanceof PickupPlatformError && err.kind !== 'parse_failed') throw err as Error
      return listHit
    }
    if (hitItem === undefined) return listHit
    if (hitItem.status !== 'WAIT_PICKUP' || hitItem.pickupCode !== '' || hitType === '') return hitItem
    return (await this.findInStationList(cred, no, [hitType])) ?? hitItem
  }

  async fetchPickupCode(cred: PickupCredential, expressId: string): Promise<string> {
    const item: PickupExpressItem | undefined = await this.lookupWaybill(cred, expressId, false)
    if (item === undefined || item.status !== 'WAIT_PICKUP') return ''
    return item.pickupCode
  }

  async fetchDetail(cred: PickupCredential, item: PickupExpressItem): Promise<PickupExpressDetail | undefined> {
    if (item.trackingNo === '' || item.raw === '') return undefined
    const raw: Record<string, Object> | undefined = parseJsonObject(item.raw)
    if (raw === undefined) return undefined
    const stationId: string = jsonStr(raw, 'stationId')
    const cpCode: string = jsonStr(raw, 'upCpCode')
    if (stationId === '' || cpCode === '') return undefined
    const stationType: string = jsonStr(raw, 'stationType') || 'YZ'
    const data: string = JSON.stringify({
      'stationId': stationId, 'stationType': stationType, 'mailNo': item.trackingNo,
      'cpCode': cpCode, 'bizVersion': '3.6'
    })
    const json: Record<string, Object> = await this.mtopRequest(cred, API_LOGIC_DETAIL, '1.0', data, TB_MTOP_REFERER)
    cainiaoCheckAccess(json)
    const inner: Record<string, Object> | undefined = jsonObj(jsonObj(json, 'data'), 'data')
    if (inner === undefined) return undefined
    const basic: Record<string, Object> | undefined = jsonObj(inner, 'pkgBasicInfo')
    const rawTracks: Object[] = jsonArr(inner, 'pkgLogicDetailList')
    const detail: PickupExpressDetail = new PickupExpressDetail()
    detail.trackingNo = item.trackingNo
    detail.statusDesc = jsonStr(basic, 'pkgStatus') || jsonStr(basic, 'signTimeDesc')
    detail.courier = cpCode || jsonStr(raw, 'cpCode')
    detail.goodsName = item.summary
    detail.goodsImage = jsonStr(raw, 'inStorePicUrl') || item.imageUrl
    detail.receiver = jsonStr(basic, 'name')
    for (let i: number = 0; i < rawTracks.length; i++) {
      const n: Record<string, Object> | undefined = asJsonObj(rawTracks[i])
      if (n === undefined) continue
      detail.tracks.push(new PickupTrackPoint(
        jsonStr(n, 'currentStatus'),
        jsonStr(n, 'timeNode'),
        jsonStr(n, 'traceDesc')
      ))
    }
    if (detail.tracks.length === 0 && basic === undefined) return undefined
    return detail
  }

  async mtopRequest(
    cred: PickupCredential,
    api: string,
    version: string,
    data: string,
    referer: string
  ): Promise<Record<string, Object>> {
    const cacheKey: string = cred.capturedAt.toString()
    let retried: boolean = false
    while (true) {
      const cached: TkEntry | undefined = this.tkCache[cacheKey]
      const baseCookies: Record<string, string> = parseCookieHeader(cred.token)
      const tkRaw: string = cached !== undefined ? cached.tk : (baseCookies['_m_h5_tk'] ?? '')
      const token: string = extractMh5Token(tkRaw)
      const t: string = Date.now().toString()
      const sign: string = mtH5Sign(token, t, TB_MTOP_APP_KEY, data)
      const url: string = TB_MTOP_GATEWAY + api.toLowerCase() + '/' + version.toLowerCase() + '/' +
        '?jsv=2.7.4&appKey=' + TB_MTOP_APP_KEY + '&t=' + t + '&sign=' + sign +
        '&api=' + encodeURIComponent(api) + '&v=' + encodeURIComponent(version) +
        '&needLogin=true&type=originaljson&dataType=json&data=' + encodeURIComponent(data)
      if (cached !== undefined && cached.tk !== '') {
        baseCookies['_m_h5_tk'] = cached.tk
        if (cached.enc !== '') baseCookies['_m_h5_tk_enc'] = cached.enc
      }
      const reply: PickupHttpReply = await this.tbGet(url, formatCookieHeader(baseCookies), referer, TB_DESKTOP_UA)
      if (reply.status === 429) throw new PickupPlatformError('rate_limited', 'taobao', '请求过于频繁')
      if (reply.status < 200 || reply.status >= 300) {
        throw new PickupPlatformError('network', 'taobao', 'mtop 网关 HTTP ' + reply.status.toString())
      }
      const newTk: string = extractSetCookieValue(reply.setCookies, '_m_h5_tk')
      const newEnc: string = extractSetCookieValue(reply.setCookies, '_m_h5_tk_enc')
      if (newTk !== '') this.tkCache[cacheKey] = new TkEntry(newTk, newEnc)
      const obj: Record<string, Object> | undefined = parseJsonObject(reply.body)
      if (obj === undefined) throw new PickupPlatformError('parse_failed', 'taobao', 'mtop 响应非 JSON')
      const retArr: Object[] = jsonArr(obj, 'ret')
      const ret: string = retArr.length > 0 && typeof retArr[0] === 'string' ? (retArr[0] as string) : ''
      if (ret.startsWith('SUCCESS')) return obj
      if (ret.indexOf('TOKEN_EMPTY') >= 0 || ret.indexOf('TOKEN_EXPIRED') >= 0 || ret.indexOf('TOKEN_EXOIRED') >= 0) {
        if (retried) throw new PickupPlatformError('need_relogin', 'taobao', '登录态失效')
        retried = true
        if (newTk === '') {
          const nextTk: Record<string, TkEntry> = {}
          const tkKeys: string[] = Object.keys(this.tkCache)
          for (let k: number = 0; k < tkKeys.length; k++) {
            if (tkKeys[k] !== cacheKey) nextTk[tkKeys[k]] = this.tkCache[tkKeys[k]]
          }
          this.tkCache = nextTk
        }
        continue
      }
      if (ret.indexOf('SESSION_EXPIRED') >= 0) throw new PickupPlatformError('need_relogin', 'taobao', '登录态失效')
      if (ret.indexOf('LIMIT') >= 0) throw new PickupPlatformError('rate_limited', 'taobao', '请求过于频繁')
      if (missingCainiaoProfile(ret)) {
        throw new PickupPlatformError('need_activate', 'taobao', '菜鸟驿站暂无档案', 'PROFILE')
      }
      throw new PickupPlatformError('parse_failed', 'taobao', '平台暂未提供可用数据')
    }
  }

  private async verifyAndBuild(cookies: Record<string, string>, phone: string, nowMs: number): Promise<PickupCredential> {
    this.discardPendingLogin()
    const cookie2: string = cookies['cookie2'] ?? ''
    const unb: string = cookies['unb'] ?? ''
    if (cookie2 === '' || unb === '') {
      throw new PickupPlatformError('need_relogin', 'taobao', '本次登录已过期，请重新登录')
    }
    const extra: Record<string, string> = {
      'unb': unb,
      '_m_h5_tk': cookies['_m_h5_tk'] ?? '',
      'tracknick': cookies['tracknick'] ?? '',
      'mobile': phone
    }
    const candidate: PickupCredential = new PickupCredential('taobao', formatCookieHeader(cookies), extra, nowMs)
    const alive: boolean = await this.checkAlive(candidate)
    if (!alive) throw new PickupPlatformError('need_relogin', 'taobao', '本次登录已过期，请重新登录')
    return candidate
  }

  private async fetchStationPage(cred: PickupCredential, stationType: string, page: number): Promise<PickupExpressItem[]> {
    const data: string = JSON.stringify({ 'stationType': stationType, 'pageNo': page, 'pageSize': 20 })
    const json: Record<string, Object> = await this.mtopRequest(cred, API_QUERY_MULTI_STATION_PACKAGES, '1.0', data, TB_MTOP_REFERER)
    cainiaoCheckAccess(json)
    const assemble: Object[] = jsonArr(jsonObj(jsonObj(json, 'data'), 'data'), 'stationPackageAssembleList')
    const out: PickupExpressItem[] = []
    for (let i: number = 0; i < assemble.length; i++) {
      const station: Record<string, Object> | undefined = asJsonObj(assemble[i])
      if (station === undefined) continue
      const meta: Record<string, Object> | undefined = jsonObj(station, 'stationMessageDTO')
      const stationName: string = jsonStr(meta, 'stationName') || jsonStr(meta, 'name') || jsonStr(station, 'stationName') || '菜鸟驿站'
      const stationAddress: string = jsonStr(meta, 'stationAddress') || jsonStr(meta, 'address')
      const pkgs: Object[] = this.collectPackages(station)
      for (let j: number = 0; j < pkgs.length; j++) {
        const pkg: Record<string, Object> | undefined = asJsonObj(pkgs[j])
        if (pkg === undefined) continue
        const mapped: PickupExpressItem | undefined = this.mapStationItem(pkg, stationName, stationAddress)
        if (mapped !== undefined) out.push(mapped)
      }
    }
    return out
  }

  private collectPackages(station: Record<string, Object>): Object[] {
    const groups: Object[] = jsonArr(station, 'groupList')
    if (groups.length > 0) {
      const out: Object[] = []
      for (let i: number = 0; i < groups.length; i++) {
        const g: Record<string, Object> | undefined = asJsonObj(groups[i])
        const list: Object[] = jsonArr(g, 'certainPickupWaybillList')
        for (let j: number = 0; j < list.length; j++) out.push(list[j])
      }
      return out
    }
    for (let i: number = 0; i < PKG_LIST_KEYS.length; i++) {
      const list: Object[] = jsonArr(station, PKG_LIST_KEYS[i])
      if (list.length > 0) return list
    }
    return []
  }

  private mapStationItem(pkg: Record<string, Object>, stationName: string, stationAddress: string): PickupExpressItem | undefined {
    const no: string = jsonStr(pkg, 'waybillNo').toUpperCase()
    if (!isCompleteWaybill(no)) return undefined
    const status: string = jsonStr(pkg, 'status')
    const signTime: string = jsonStr(pkg, 'signTime')
    const pickedFlag: string = jsonStr(pkg, 'pickedWaybill')
    const picked: boolean = (status !== '' && status !== '3') ||
      (signTime !== '' && signTime !== '0') || pickedFlag === 'true' || pickedFlag === '1'
    const rawCode: string = jsonStr(pkg, 'pickupCode')
    const item: PickupExpressItem = new PickupExpressItem()
    item.id = no
    item.platform = 'taobao'
    item.station = jsonStr(pkg, 'stationName') || stationName
    item.stationAddress = jsonStr(pkg, 'stationAddress') || stationAddress
    item.trackingNo = no
    item.pickupCode = !picked && usablePickupCode(rawCode) && rawCode.toUpperCase() !== no ? rawCode : ''
    const cp: string = jsonStr(pkg, 'upCpCode')
    item.summary = cp !== '' ? '承运：' + cp : ''
    item.imageUrl = jsonStr(pkg, 'inStorePicUrl') || jsonStr(pkg, 'picUrl')
    item.status = picked ? 'PICKED' : 'WAIT_PICKUP'
    item.arrivedAt = parseChinaDateTimeMs(jsonStr(pkg, 'collectionTime'))
    item.raw = JSON.stringify(pkg)
    return item
  }

  private mergeStationItem(a: PickupExpressItem, b: PickupExpressItem): PickupExpressItem {
    const main: PickupExpressItem = a.pickupCode !== '' ? a : b
    const other: PickupExpressItem = main === a ? b : a
    const picked: boolean = a.status === 'PICKED' || b.status === 'PICKED'
    const out: PickupExpressItem = new PickupExpressItem()
    out.id = main.id
    out.platform = main.platform
    out.station = main.station !== '' ? main.station : other.station
    out.stationAddress = main.stationAddress !== '' ? main.stationAddress : other.stationAddress
    out.trackingNo = main.trackingNo
    out.pickupCode = picked ? '' : (main.pickupCode !== '' ? main.pickupCode : other.pickupCode)
    out.summary = main.summary !== '' ? main.summary : other.summary
    out.imageUrl = main.imageUrl !== '' ? main.imageUrl : other.imageUrl
    out.status = picked ? 'PICKED' : 'WAIT_PICKUP'
    if (main.arrivedAt > 0 && other.arrivedAt > 0) out.arrivedAt = Math.min(main.arrivedAt, other.arrivedAt)
    else out.arrivedAt = main.arrivedAt > 0 ? main.arrivedAt : other.arrivedAt
    out.raw = main.raw
    return out
  }

  private async findInStationList(cred: PickupCredential, no: string, types: string[]): Promise<PickupExpressItem | undefined> {
    let fallback: PickupExpressItem | undefined = undefined
    for (let t: number = 0; t < types.length; t++) {
      try {
        const seen: Record<string, boolean> = {}
        for (let p: number = 1; p <= 5; p++) {
          const batch: PickupExpressItem[] = await this.fetchStationPage(cred, types[t], p)
          if (batch.length === 0) break
          let hit: PickupExpressItem | undefined = undefined
          let newCount: number = 0
          for (let i: number = 0; i < batch.length; i++) {
            const it: PickupExpressItem = batch[i]
            if (it.trackingNo !== '' && !seen[it.trackingNo]) {
              seen[it.trackingNo] = true
              newCount++
            }
            if (it.trackingNo.toUpperCase() === no) {
              hit = hit === undefined ? it : this.mergeStationItem(hit, it)
            }
          }
          if (hit !== undefined) {
            if (hit.status === 'PICKED' || hit.pickupCode !== '') return hit
            if (fallback === undefined) fallback = hit
            break
          }
          if (newCount === 0) break
        }
      } catch (err) {
        if (err instanceof PickupPlatformError && err.kind !== 'parse_failed') throw err as Error
      }
    }
    return fallback
  }

  private resolveTaobaoPage(base: string, next: string): string {
    const resolved: string = resolveHttpsUrl(base, next)
    if (resolved === '' || !acceptsTaobaoUrl(resolved)) {
      throw new PickupPlatformError('parse_failed', 'taobao', '请通过淘宝网页登录完成安全验证')
    }
    return resolved
  }

  private async followLoginPages(start: string, jar: TaobaoCookieJar): Promise<string> {
    let url: string = start
    const visited: string[] = []
    for (let step: number = 0; step < 5; step++) {
      if (visited.indexOf(url) >= 0) {
        throw new PickupPlatformError('parse_failed', 'taobao', '请通过淘宝网页登录完成安全验证')
      }
      visited.push(url)
      if (url.split('?')[0].indexOf('/iv/verify_modes') >= 0) return url
      const reply: PickupHttpReply = await this.tbGet(url, jar.header(), TB_SMS_LOGIN_PAGE, TB_LOGIN_UA)
      jar.storeSetCookies(reply.setCookies)
      if (reply.status >= 300 && reply.status < 400) {
        if (reply.location === '') {
          throw new PickupPlatformError('parse_failed', 'taobao', '短信登录未完成授权，请改用淘宝网页登录')
        }
        url = this.resolveTaobaoPage(url, reply.location)
        continue
      }
      if (reply.status < 200 || reply.status >= 300) {
        throw new PickupPlatformError('parse_failed', 'taobao', '请通过淘宝网页登录完成安全验证')
      }
      if (reply.body.indexOf('window.ivModel') >= 0 || reply.body.indexOf('list_strategy_tpl') >= 0 ||
        reply.body.indexOf('/iv/verify_modes') >= 0) {
        return url
      }
      const nextMatch = reply.body.match(LOGIN_CHECK_URL_RE)
      if (nextMatch === null) return ''
      url = this.resolveTaobaoPage(url, nextMatch[0])
    }
    throw new PickupPlatformError('parse_failed', 'taobao', '请通过淘宝网页登录完成安全验证')
  }

  private async parseAccountSelectPage(selectUrl: string, jar: TaobaoCookieJar): Promise<void> {
    const reply: PickupHttpReply = await this.tbGet(selectUrl, jar.header(), TB_SMS_LOGIN_PAGE, TB_LOGIN_UA)
    jar.storeSetCookies(reply.setCookies)
    if (reply.status < 200 || reply.status >= 300) {
      throw new PickupPlatformError('network', 'taobao', '登录页 HTTP ' + reply.status.toString())
    }
    const page: string = reply.body
    const accounts: TbAccountOption[] = []
    const objRe: RegExp = /\{[^{}]*(?:\{[^{}]*\})?[^{}]*\}/g
    let match: RegExpExecArray | null = objRe.exec(page)
    while (match !== null) {
      const chunk: string = match[0]
      if (chunk.indexOf('"uniqId"') >= 0) {
        const uniqId: string = this.extractJsonField(chunk, 'uniqId')
        if (uniqId !== '') {
          const opt: TbAccountOption = new TbAccountOption()
          opt.uniqId = uniqId
          opt.nick = this.extractJsonField(chunk, 'taobaoNick')
          opt.avatarUrl = this.extractJsonField(chunk, 'imageUrl')
          opt.mostFrequent = /"isMostFrequently"\s*:\s*true/.test(chunk)
          opt.lastActiveTime = this.extractJsonField(chunk, 'lastActiveTime')
          accounts.push(opt)
        }
      }
      match = objRe.exec(page)
    }
    const retMatch = page.match(/"returnUrl"\s*:\s*"([^"]+)"/)
    if (accounts.length === 0 || retMatch === null || retMatch[1] === undefined) {
      throw new PickupPlatformError('parse_failed', 'taobao', '请通过淘宝网页登录选择账号')
    }
    this.selectReturnUrl = retMatch[1].replace(/\\\//g, '/')
    this.pendingAccounts = accounts
  }

  private extractJsonField(chunk: string, key: string): string {
    const re: RegExp = new RegExp('"' + key + '"\\s*:\\s*"([^"]*)"')
    const m = chunk.match(re)
    return m !== null && m[1] !== undefined ? m[1].replace(/\\\//g, '/') : ''
  }

  private commonSmsFields(jar: TaobaoCookieJar): [string, string][] {
    return [
      ['isIframe', 'false'],
      ['banThirdPartyCookie', 'false'],
      ['documentReferer', ''],
      ['defaultView', 'sms'],
      ['ua', ''],
      ['umidGetStatusVal', ''],
      ['screenPixel', '399x683'],
      ['navlanguage', 'zh-CN'],
      ['navUserAgent', TB_LOGIN_UA],
      ['navPlatform', 'Linux armv8l'],
      ['hitRSA2048Gray', 'true'],
      ['bizEntrance', 'taobao_h5'],
      ['bizName', 'taobao'],
      ['_csrf', this.csrf],
      ['lang', 'zh_CN'],
      ['umidToken', ''],
      ['umidTag', 'NOT_INIT'],
      ['weiBoMpBridge', ''],
      ['jsVersion', '0.10.37'],
      ['deviceId', jar.get('cna')],
      ['pageTraceId', '215046e1' + Date.now().toString() + 'a324ad']
    ]
  }

  private async tbGet(url: string, cookie: string, referer: string, ua: string): Promise<PickupHttpReply> {
    const headers: Record<string, string> = { 'User-Agent': ua, 'Referer': referer }
    if (cookie !== '') headers['Cookie'] = cookie
    try {
      return await this.wire.send(new PickupHttpRequest('GET', url, headers, ''))
    } catch (err) {
      if (err instanceof PickupPlatformError) throw err
      throw new PickupPlatformError('network', 'taobao', '无法连接淘宝服务，请检查网络后重试')
    }
  }

  private async tbPost(
    url: string,
    body: string,
    cookie: string,
    referer: string,
    origin: string,
    ua: string
  ): Promise<PickupHttpReply> {
    const headers: Record<string, string> = {
      'User-Agent': ua,
      'Referer': referer,
      'Origin': origin,
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'
    }
    if (cookie !== '') headers['Cookie'] = cookie
    try {
      return await this.wire.send(new PickupHttpRequest('POST', url, headers, body))
    } catch (err) {
      if (err instanceof PickupPlatformError) throw err
      throw new PickupPlatformError('network', 'taobao', '无法连接淘宝服务，请检查网络后重试')
    }
  }
}
