// 顺丰服务端协议客户端（移植自 Android SfMimpClient.kt / SfAdapter.kt / SfSigner.kt / SfCrypto.kt）
// 双链路：
//   1) MIMP H5 校园通道（mcs-mimp-web.sf-express.com）：极验发码 -> 短信登录 Cookie -> createIdentityCode 静态段 / queryStudentWaittingWaybill 取件码
//   2) 驿收发 YJY 网关（ant.yshoufa.com）：YJY-Auth JWT + X-Ca MD5 签名，searchWaybill / getWaybillInfo / route/detail（含 k/v AES-ECB 解密）
// 零运行时依赖，纯 Node fetch + node:crypto。所有用户态凭据均存于传入的 sfState（plain JSON），实例只保存节流时间戳。

import crypto from 'node:crypto'
import { usablePickupCode, extractSfStaticSeg } from '../pickup.js'

const MIMP_DEFAULT_BASE = 'https://mcs-mimp-web.sf-express.com'
const YJY_DEFAULT_BASE = 'https://ant.yshoufa.com'

const MIMP_SECRET = 'wwesldfs29aniversaryvdld29'
const MIMP_SYS_CODE = 'MCS-MIMP-CORE'
const MIMP_CHANNEL = 'weixin'
const MIMP_PLATFORM = 'OTHER'
const MIMP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36'
const MIMP_PATH_SEND_CODE = '/mcs-mimp/sendValidCode'
const MIMP_PATH_LOGIN = '/mcs-mimp/loginByMobile'
const MIMP_PATH_IDENTITY = '/mcs-mimp/commonPost/~memberManage~studentService~createIdentityCode'
const MIMP_PATH_WAYBILL = '/mcs-mimp/commonPost/~memberManage~studentService~queryStudentWaittingWaybill'

const MIMP_AUTH_EXPIRED_CODES = new Set([
  '401', '10001', '10002', '100111', 'NOT_LOGIN', 'USER_NOT_LOGIN', 'SESSION_EXPIRED', 'S0001',
])
const MIMP_AUTH_EXPIRED_KEYWORDS = [
  '登录', '失效', '超时', '未认证', '会话', 'session', 'login', 'token',
]

const YJY_SECRET_KEY = 'VMnINXNTHW9ij3Il'
const YJY_K_PREFIX = 'iYsM5rKhgq2NNoMX'
const YJY_PATH_LOGIN_USER_INFO = '/e-uc/user/v2/loginUserInfo'
const YJY_PATH_SEARCH_WAYBILL = '/e-mini/mini/searchWaybill'
const YJY_PATH_GET_WAYBILL_INFO = '/e-mini/warehouse/getWaybillInfo'
const YJY_PATH_GET_WAYBILL_PICKUP_CODE_V2 = '/e-mini/warehouse/v2/getWaybillPickupCode'
const YJY_PATH_CREDENTIAL_PERSON = '/e-mini/mini/credentialPerson'
const YJY_PATH_ROUTE_DETAIL = '/e-order/order/mini/route/detail'
const YJY_EXPRESS_BRAND_CODE = 'SF'
const YJY_PAGE_SIZE = 10
const YJY_MAX_PAGES = 5

const YJY_WAYBILL_MISS_CODES = new Set([
  'e-mini_1000_B_100',
  'e-mini_1000_B_101',
  'e-mini_1000_B_102',
])
const YJY_AUTH_EXPIRED_CODES = new Set(['e-mini_200_B_101', '401', '10001', 'NOT_LOGIN'])

const SF_TIME_KEYS = ['acceptTime', 'opTime', 'time', 'scanTime', 'operTime']
const SF_DESC_KEYS = ['remark', 'opDesc', 'description', 'content', 'desc', 'opName']

export class SfError extends Error {
  constructor(message, code = '', httpStatus = 400) {
    super(message)
    this.name = 'SfError'
    this.code = code
    this.httpStatus = httpStatus
    this.sessionExpired = code === 'NEED_LOGIN'
  }
}

function yjyNeedLogin(message = '驿收发登录态已失效，请重新导入凭证') {
  const err = new SfError(message, 'NEED_LOGIN', 401)
  err.fromYjy = true
  return err
}

function md5Hex(text) {
  return crypto.createHash('md5').update(String(text), 'utf8').digest('hex')
}

function shortHash(text) {
  return md5Hex(text).slice(0, 12)
}

function optStr(obj, key) {
  if (!obj || typeof obj !== 'object') return undefined
  const v = obj[key]
  if (typeof v === 'string') return v
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  return undefined
}

function headerGet(headers, name) {
  if (!headers) return ''
  if (typeof headers.get === 'function') return headers.get(name) || ''
  const lower = name.toLowerCase()
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) {
      const val = headers[key]
      return Array.isArray(val) ? val.join(', ') : String(val ?? '')
    }
  }
  return ''
}

function extractSetCookies(headers) {
  if (!headers) return []
  if (typeof headers.getSetCookie === 'function') {
    const arr = headers.getSetCookie()
    if (Array.isArray(arr) && arr.length) return arr
  }
  if (typeof headers.get === 'function') {
    const raw = headers.get('set-cookie')
    return raw ? String(raw).split(/,(?=\s*[A-Za-z0-9_-]+=)/) : []
  }
  const raw = headers['set-cookie'] ?? headers['Set-Cookie']
  if (!raw) return []
  if (Array.isArray(raw)) return raw.map(String)
  return String(raw).split(/,(?=\s*[A-Za-z0-9_-]+=)/)
}

function isDeletionCookie(parts) {
  for (const rawAttr of parts) {
    const attr = rawAttr.trim()
    if (/^Max-Age=/i.test(attr)) {
      const n = Number(attr.slice(attr.indexOf('=') + 1).trim())
      if (Number.isFinite(n) && n <= 0) return true
    }
    if (/^Expires=/i.test(attr) && attr.includes('1970')) return true
  }
  return false
}

/**
 * 纯函数：合并 Set-Cookie 到已有 Cookie 请求头字符串。
 * Max-Age<=0 或 Expires 含 1970 的删除指令会从结果中移除对应 Cookie 名。
 */
export function mergeSetCookies(existingHeader, setCookies) {
  const map = new Map()
  for (const part of String(existingHeader || '').split(';')) {
    const eq = part.indexOf('=')
    if (eq <= 0) continue
    const k = part.slice(0, eq).trim()
    const v = part.slice(eq + 1).trim()
    if (k && v) map.set(k, v)
  }
  const list = Array.isArray(setCookies) ? setCookies : (setCookies ? [setCookies] : [])
  for (const raw of list.slice(0, 128)) {
    if (typeof raw !== 'string' || !raw || raw.length > 8192 || /[\r\n\0]/.test(raw)) continue
    const parts = raw.split(';')
    const kv = (parts.shift() || '').trim()
    const eq = kv.indexOf('=')
    if (eq <= 0) continue
    const k = kv.slice(0, eq).trim()
    const v = kv.slice(eq + 1).trim()
    if (!k) continue
    if (isDeletionCookie(parts)) {
      map.delete(k)
      continue
    }
    map.set(k, v)
  }
  return Array.from(map.entries()).map(([k, v]) => `${k}=${v}`).join('; ')
}

function setCookiesHaveSession(setCookies) {
  for (const raw of setCookies) {
    const parts = String(raw).split(';')
    if (isDeletionCookie(parts)) continue
    const kv = parts[0].trim()
    const eq = kv.indexOf('=')
    if (eq <= 0) continue
    const k = kv.slice(0, eq).trim()
    const v = kv.slice(eq + 1).trim()
    if (v && (k === 'sessionId' || k === 'JSESSIONID' || k === '_login_user_id_' || k === '_login_mobile_')) {
      return true
    }
  }
  return false
}

function headerHasSessionCookie(header) {
  return setCookiesHaveSession(String(header || '').split(';').filter(Boolean))
}

function isLoginLocation(loc) {
  if (!loc) return false
  try {
    const u = new URL(loc, 'https://placeholder.invalid')
    return u.pathname.toLowerCase().includes('login') || /login/i.test(loc)
  } catch {
    return /login/i.test(String(loc))
  }
}

async function readBodyText(res) {
  if (typeof res?.text === 'function') return String(await res.text() ?? '')
  if (typeof res?.json === 'function') {
    try { return JSON.stringify(await res.json()) } catch { return '' }
  }
  return ''
}

function parseJsonObject(text, what) {
  if (!text || !text.trim()) throw new SfError(`${what}返回空响应体`, 'EMPTY_RESPONSE', 502)
  let val
  try { val = JSON.parse(text) } catch { throw new SfError(`${what}响应非 JSON`, 'PARSE_FAILED', 502) }
  if (!val || typeof val !== 'object' || Array.isArray(val)) {
    throw new SfError(`${what}响应非 JSON 对象`, 'PARSE_FAILED', 502)
  }
  return val
}

function decryptKvEnvelope(env) {
  if (!env || typeof env !== 'object' || Array.isArray(env)) {
    throw new SfError('驿收发响应信封非 JSON 对象', 'PARSE_FAILED', 502)
  }
  const k = optStr(env, 'k')
  const v = optStr(env, 'v')
  if (k === undefined || v === undefined) return env
  try {
    const digest = crypto.createHash('sha1').update(YJY_K_PREFIX + k, 'utf8').digest()
    const key = digest.subarray(0, 16)
    const decipher = crypto.createDecipheriv('aes-128-ecb', key, null)
    const plain = Buffer.concat([decipher.update(Buffer.from(v, 'base64')), decipher.final()]).toString('utf8')
    return parseJsonObject(plain, '驿收发')
  } catch (e) {
    if (e instanceof SfError) throw e
    throw new SfError('驿收发响应 AES 解密失败', 'PARSE_FAILED', 502)
  }
}

function parseJwtPayload(token) {
  try {
    const parts = String(token || '').split('.')
    if (parts.length < 2) return null
    const obj = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
    return obj && typeof obj === 'object' ? obj : null
  } catch {
    return null
  }
}

function yjySignedHeaders(method, token, bodyStr, query, nonce, ts) {
  const fields = new Map([
    ['METHOD', String(method).toUpperCase()],
    ['X-Ca-Sign-Type', 'MD5'],
    ['X-Ca-Nonce', nonce],
    ['X-Ca-Timestamp', String(ts)],
    ['YJY-Auth', token],
  ])
  if (query && typeof query === 'object') {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null) fields.set(k, String(v))
    }
  }
  if (bodyStr !== undefined && bodyStr !== null && bodyStr !== '') {
    fields.set('BODY', md5Hex(bodyStr))
  }
  const keys = Array.from(fields.keys()).sort()
  let toSign = ''
  for (const k of keys) {
    const v = fields.get(k)
    if (v !== undefined && v !== null && String(v) !== '') {
      toSign += `${k}=${v}&`
    }
  }
  toSign += `key=${YJY_SECRET_KEY}`
  return {
    headers: {
      'X-Ca-Sign-Type': 'MD5',
      'X-Ca-Nonce': nonce,
      'X-Ca-Timestamp': String(ts),
      'X-Ca-Signature': md5Hex(toSign),
      'YJY-Auth': token,
    },
    stringToSign: toSign,
  }
}

function isYjyCollected(o) {
  const state = String(o?.state ?? '')
  const outTime = Number(o?.outTime || 0)
  return state === 'already_out_warehouse' || (Number.isFinite(outTime) && outTime > 0)
}

function toMs(value, fallback) {
  const n = Number(value)
  if (Number.isFinite(n) && n > 0) return n < 1e12 ? Math.round(n * 1000) : Math.round(n)
  return fallback
}

function findTracks(el) {
  if (Array.isArray(el)) {
    const objs = el.filter(x => x && typeof x === 'object' && !Array.isArray(x))
    const hit = objs.some(o =>
      SF_TIME_KEYS.some(k => optStr(o, k) !== undefined) &&
      SF_DESC_KEYS.some(k => optStr(o, k) !== undefined))
    if (hit) return objs
    for (const child of el) {
      const found = findTracks(child)
      if (found.length) return found
    }
    return []
  }
  if (el && typeof el === 'object') {
    for (const value of Object.values(el)) {
      const found = findTracks(value)
      if (found.length) return found
    }
  }
  return []
}

export class SfServerClient {
  constructor(fetchImpl = fetch, opts = {}) {
    this.fetch = typeof fetchImpl === 'function' ? fetchImpl : fetch
    this.mimpBase = String(opts.mimpBase || MIMP_DEFAULT_BASE).replace(/\/+$/, '')
    this.yjyBase = String(opts.yjyBase || YJY_DEFAULT_BASE).replace(/\/+$/, '')
    this.yjyMinIntervalMs = Math.max(0, Number(opts.yjyMinIntervalMs ?? 1200) || 0)
    this.now = typeof opts.now === 'function' ? opts.now : () => Date.now()
    this.randomUUID = typeof opts.randomUUID === 'function' ? opts.randomUUID : () => crypto.randomUUID()
    this._yjyChain = Promise.resolve()
    this._lastYjyAt = 0
  }

  // ==================== MIMP 链路 ====================

  _mimpHeaders(sfState, referer, withCookie = true) {
    const ts = Math.floor(this.now())
    const signature = md5Hex(`token=${MIMP_SECRET}&timestamp=${ts}&sysCode=${MIMP_SYS_CODE}`)
    const headers = {
      'User-Agent': MIMP_UA,
      Accept: 'application/json, text/plain, */*',
      'Content-Type': 'application/json;charset=UTF-8',
      timestamp: String(ts),
      signature,
      sysCode: MIMP_SYS_CODE,
      channel: MIMP_CHANNEL,
      platform: MIMP_PLATFORM,
      Origin: this.mimpBase,
      Referer: referer,
    }
    const cookie = String(sfState?.mimpCookieHeader || '').trim()
    if (withCookie && cookie) headers.Cookie = cookie
    return headers
  }

  async _mimpPost(sfState, apiPath, bodyObj, referer, withCookie = true) {
    const url = `${this.mimpBase}${apiPath}`
    const body = JSON.stringify(bodyObj || {})
    let res
    try {
      res = await this.fetch(url, {
        method: 'POST',
        headers: this._mimpHeaders(sfState, referer, withCookie),
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(20000),
      })
    } catch (e) {
      if (e instanceof SfError) throw e
      throw new SfError('顺丰 MIMP 网络请求失败或超时', 'NETWORK_ERROR', 502)
    }

    const setCookies = extractSetCookies(res?.headers)
    if (sfState && setCookies.length) {
      sfState.mimpCookieHeader = mergeSetCookies(sfState.mimpCookieHeader || '', setCookies)
    }

    const status = Number(res?.status ?? 200)
    const location = headerGet(res?.headers, 'location')
    if (status === 401) {
      throw new SfError('顺丰登录态已失效，请重新登录', 'NEED_LOGIN', 401)
    }
    if (status >= 300 && status < 400) {
      if (isLoginLocation(location)) throw new SfError('顺丰登录态已失效，请重新登录', 'NEED_LOGIN', 401)
      throw new SfError(`顺丰请求异常重定向 (HTTP ${status})`, 'UPSTREAM_HTTP', 502)
    }
    if (status < 200 || status >= 300 || res?.ok === false) {
      throw new SfError(`顺丰服务异常 (HTTP ${status})`, 'UPSTREAM_HTTP', 502)
    }

    const text = await readBodyText(res)
    if (text.trimStart().startsWith('<')) {
      throw new SfError('顺丰会话已失效，返回登录页面', 'NEED_LOGIN', 401)
    }
    return { env: parseJsonObject(text, '顺丰'), setCookies }
  }

  _mimpBizCheck(env, what, authEndpoint = false) {
    const errCode = (optStr(env, 'errorCode') ?? '').trim()
    const errMsg = (optStr(env, 'errorMessage') ?? optStr(env, 'message') ?? '').trim()
    const hasErrCode = errCode !== '' && errCode !== 'null'
    if (hasErrCode || env.success === false) {
      const upper = errCode.toUpperCase()
      const keywordHit = MIMP_AUTH_EXPIRED_KEYWORDS.some(k => errMsg.toLowerCase().includes(k.toLowerCase()))
      const authExpired = authEndpoint
        ? (MIMP_AUTH_EXPIRED_CODES.has(upper) || keywordHit || (!errCode && !errMsg))
        : errCode === '401'
      if (authExpired) throw new SfError(errMsg || '顺丰登录态已失效，请重新登录', 'NEED_LOGIN', 401)
      const detail = errMsg || errCode || '未知错误'
      throw new SfError(`${what}：${detail}`, errCode || 'BIZ_ERROR', 400)
    }
  }

  async sendSmsCode(sfState, phone, captcha) {
    const mobile = String(phone ?? '').trim()
    if (!mobile) throw new SfError('手机号不能为空', 'BAD_REQUEST', 400)
    if (!captcha || typeof captcha !== 'object') {
      throw new SfError('缺少极验四件套，请先完成滑块验证', 'CAPTCHA_REQUIRED', 400)
    }
    const g = {
      lot_number: String(captcha.lot_number ?? ''),
      captcha_output: String(captcha.captcha_output ?? ''),
      pass_token: String(captcha.pass_token ?? ''),
      gen_time: String(captcha.gen_time ?? ''),
    }
    if (!Object.values(g).some(v => v.trim())) {
      throw new SfError('缺少极验四件套，请先完成滑块验证', 'CAPTCHA_REQUIRED', 400)
    }
    const { env } = await this._mimpPost(sfState, MIMP_PATH_SEND_CODE, {
      sendMobile: mobile,
      captcha_args: g,
    }, `${this.mimpBase}/login`)
    this._mimpBizCheck(env, '发送验证码失败', false)
    return { ok: true }
  }

  async loginByMobile(sfState, phone, smsCode) {
    if (!sfState || typeof sfState !== 'object') throw new SfError('会话状态无效', 'BAD_REQUEST', 400)
    const mobile = String(phone ?? '').trim()
    const code = String(smsCode ?? '').trim()
    if (!mobile || !code) throw new SfError('手机号或验证码不能为空', 'BAD_REQUEST', 400)
    const { env, setCookies } = await this._mimpPost(sfState, MIMP_PATH_LOGIN, {
      channel: 'WEIXIN',
      mobile,
      validCode: code,
      from: 'weixin',
    }, `${this.mimpBase}/login`)
    this._mimpBizCheck(env, '登录失败', false)
    if (!setCookiesHaveSession(setCookies) && !headerHasSessionCookie(sfState.mimpCookieHeader)) {
      throw new SfError('登录失败：响应未携带 MIMP 会话 Cookie', 'NO_SESSION_COOKIE', 400)
    }
    sfState.phone = mobile
    let staticSeg = null
    try {
      staticSeg = (await this.refreshIdentity(sfState)).staticSeg || null
    } catch {
      // 静态段 mint 失败不阻断登录（SfAdapter.kt:131-137），后续 refreshIdentity 可重试
      sfState.staticSeg = undefined
    }
    return { phone: sfState.phone, staticSeg }
  }

  async refreshIdentity(sfState) {
    if (!sfState || typeof sfState !== 'object' || !sfState.mimpCookieHeader) {
      throw new SfError('顺丰登录态已失效，请重新登录', 'NEED_LOGIN', 401)
    }
    const { env } = await this._mimpPost(
      sfState,
      MIMP_PATH_IDENTITY,
      {},
      `${this.mimpBase}/origin/a/mimp-member-right/campusZoneId`,
    )
    const code = String(optStr(env, 'obj') ?? '').trim()
    if (env.success === true && code) {
      const staticSeg = extractSfStaticSeg(code)
      if (!staticSeg) {
        throw new SfError('身份码结构异常：缺少 10 位静态段', 'PARSE_FAILED', 502)
      }
      sfState.staticSeg = staticSeg
      return {
        staticSeg,
        mimpOnline: Boolean(sfState.mimpCookieHeader),
        identityCode: code,
      }
    }
    this._mimpBizCheck(env, '顺丰身份码获取失败', true)
    const errCode = (optStr(env, 'errorCode') ?? '').trim()
    const errMsg = (optStr(env, 'errorMessage') ?? optStr(env, 'message') ?? '').trim()
    const keywordHit = MIMP_AUTH_EXPIRED_KEYWORDS.some(k => errMsg.toLowerCase().includes(k.toLowerCase()))
    if (MIMP_AUTH_EXPIRED_CODES.has(errCode.toUpperCase()) || keywordHit || (!errCode && !errMsg)) {
      throw new SfError('顺丰登录态已失效，请重新登录', 'NEED_LOGIN', 401)
    }
    throw new SfError(`顺丰身份码获取失败：${errMsg || errCode || '未知错误'}`, errCode || 'BIZ_ERROR', 400)
  }

  async _queryMimpWaybills(sfState) {
    const { env } = await this._mimpPost(
      sfState,
      MIMP_PATH_WAYBILL,
      {},
      `${this.mimpBase}/origin/a/mimp-member-right/campusZoneId`,
    )
    if (env.success === true) return Array.isArray(env.obj) ? env.obj : []
    this._mimpBizCheck(env, '顺丰查询失败', true)
    const errCode = (optStr(env, 'errorCode') ?? '').trim()
    const errMsg = (optStr(env, 'errorMessage') ?? optStr(env, 'message') ?? '').trim()
    const keywordHit = MIMP_AUTH_EXPIRED_KEYWORDS.some(k => errMsg.toLowerCase().includes(k.toLowerCase()))
    if (MIMP_AUTH_EXPIRED_CODES.has(errCode.toUpperCase()) || keywordHit || (!errCode && !errMsg)) {
      throw new SfError('顺丰登录态已失效，请重新登录', 'NEED_LOGIN', 401)
    }
    throw new SfError(`顺丰查询失败：${errMsg || errCode || '未知错误'}`, errCode || 'BIZ_ERROR', 400)
  }

  // ==================== 驿收发 YJY 链路 ====================

  async _throttleYjy() {
    const task = this._yjyChain.then(async () => {
      if (this.yjyMinIntervalMs > 0) {
        const wait = this._lastYjyAt + this.yjyMinIntervalMs - Date.now()
        if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait))
      }
      this._lastYjyAt = Date.now()
    })
    this._yjyChain = task.catch(() => {})
    return task
  }

  async _yjyRequest(token, method, path, bodyObj = null, query = {}) {
    await this._throttleYjy()
    const methodUpper = method.toUpperCase()
    const bodyStr = bodyObj !== null && bodyObj !== undefined ? JSON.stringify(bodyObj) : null
    const nonce = String(this.randomUUID())
    const ts = Math.floor(this.now())
    const { headers } = yjySignedHeaders(methodUpper, token, bodyStr, query, nonce, ts)

    let url = `${this.yjyBase}${path}`
    if (query && Object.keys(query).length) {
      const params = new URLSearchParams()
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null) params.append(k, String(v))
      }
      url += `?${params.toString()}`
    }

    const reqHeaders = { ...headers, Accept: 'application/json, text/plain, */*' }
    const init = {
      method: methodUpper,
      headers: reqHeaders,
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    }
    if (bodyStr !== null) {
      reqHeaders['Content-Type'] = 'application/json;charset=UTF-8'
      init.body = bodyStr
    }

    let res
    try {
      res = await this.fetch(url, init)
    } catch (e) {
      if (e instanceof SfError) throw e
      throw new SfError('驿收发网络请求失败或超时', 'NETWORK_ERROR', 502)
    }

    const status = Number(res?.status ?? 200)
    if (status === 401) throw yjyNeedLogin()
    if (status >= 300 && status < 400) {
      if (isLoginLocation(headerGet(res?.headers, 'location'))) {
        throw yjyNeedLogin()
      }
      throw new SfError(`驿收发请求异常重定向 (HTTP ${status})`, 'UPSTREAM_HTTP', 502)
    }
    if (status === 400) {
      throw new SfError('驿收发网关 400：请检查系统时间/签名', 'SIGN_FAILED', 400)
    }
    if (status < 200 || status >= 300 || res?.ok === false) {
      throw new SfError(`驿收发服务异常 (HTTP ${status})`, 'UPSTREAM_HTTP', 502)
    }

    const text = await readBodyText(res)
    if (text.trimStart().startsWith('<')) {
      throw yjyNeedLogin('驿收发会话已失效，返回 HTML 页面')
    }
    const rawEnv = parseJsonObject(text, '驿收发')
    return decryptKvEnvelope(rawEnv)
  }

  _yjyRequireData(env) {
    if (env && (env.success === true || optStr(env, 'code') === '200')) {
      return env.data === undefined || env.data === null ? null : env.data
    }
    const code = optStr(env, 'code') || String(env?.code ?? '')
    const msg = optStr(env, 'msg') || optStr(env, 'message') || ''
    if (YJY_AUTH_EXPIRED_CODES.has(code)) {
      throw yjyNeedLogin()
    }
    throw new SfError(
      msg ? `业务失败 ${code} ${msg}`.replace(/\s+/g, ' ').trim() : `业务失败 ${code || '未知'}`,
      code || 'BIZ_ERROR',
      400,
    )
  }

  async _yjyCall(sfState, method, path, bodyObj = null, query = {}) {
    const token = String(sfState?.yjyToken || '').trim()
    if (!token) throw yjyNeedLogin('驿收发凭证缺失')
    const env = await this._yjyRequest(token, method, path, bodyObj, query)
    return { env, data: this._yjyRequireData(env) }
  }

  async loginYjy(sfState, yjyToken) {
    if (!sfState || typeof sfState !== 'object') throw new SfError('会话状态无效', 'BAD_REQUEST', 400)
    let token = typeof yjyToken === 'string' ? yjyToken.trim() : ''
    token = token.replace(/^YJY-Auth:\s*/i, '').replace(/^Bearer\s+/i, '').trim()
    // 支持误粘贴整行 "YJY-Auth: xxx" 或带引号形式
    if ((token.startsWith('"') && token.endsWith('"')) || (token.startsWith("'") && token.endsWith("'"))) {
      token = token.slice(1, -1).trim()
    }
    if (!token) throw yjyNeedLogin('驿收发凭证无效或已过期')
    const payload = parseJwtPayload(token)
    if (payload && typeof payload.exp === 'number' && payload.exp > 0 && Math.floor(Date.now() / 1000) >= payload.exp) {
      throw yjyNeedLogin('驿收发凭证无效或已过期')
    }
    try {
      const env = await this._yjyRequest(token, 'GET', YJY_PATH_LOGIN_USER_INFO, null, {})
      this._yjyRequireData(env)
    } catch (e) {
      if (e instanceof SfError && (e.code === 'NEED_LOGIN' || e.httpStatus === 401)) {
        e.message = '驿收发凭证无效或已过期'
        e.fromYjy = true
      }
      throw e
    }
    sfState.yjyToken = token
    return { ok: true }
  }

  async fetchYjyIdentity(sfState) {
    try {
      const { data } = await this._yjyCall(sfState, 'POST', YJY_PATH_CREDENTIAL_PERSON, {})
      const content = (typeof data === 'string' || (typeof data === 'number' && Number.isFinite(data)))
        ? String(data).trim()
        : ''
      if (!content) throw new SfError('驿收发身份码响应缺 data', 'PARSE_FAILED', 502)
      const seg = extractSfStaticSeg(content)
      return {
        content,
        identityCode: content,
        staticSeg: seg || null,
        type: 'barcode',
        mimpOnline: Boolean(sfState?.mimpCookieHeader),
      }
    } catch (err) {
      if (err?.sessionExpired || err?.httpStatus === 401) {
        err.fromYjy = true
      }
      throw err
    }
  }

  _mapYjyRecord(o) {
    if (!o || typeof o !== 'object') return null
    const billCode = String(o.billCode ?? '').trim()
    if (!billCode) return null
    const picked = isYjyCollected(o)
    const rawCode = String(o.pickupCode ?? '').trim()
    const code = (!picked && usablePickupCode(rawCode) && rawCode.toLowerCase() !== billCode.toLowerCase()) ? rawCode : ''
    const state = o.state != null ? String(o.state).trim() : ''
    const station = String(o.stationName || '顺丰驿站').trim() || '顺丰驿站'
    const stationAddress = String(o.stationAddress || o.address || '').trim()
    const item = {
      id: 'sf-yjy-' + billCode,
      source: 'sf',
      code,
      carrier: '顺丰速运',
      station,
      stationAddress,
      trackingNo: billCode,
      receivedAt: toMs(o.inTime, Date.now()),
      status: picked ? '已签收' : '待取件',
      rawMeta: {
        stationId: String(o.stationId ?? ''),
        stationType: 'YJY',
        cpCode: 'SF',
      },
    }
    // 对齐 Android SfAdapter.mapExpress：非 wait_out_warehouse 归入运输中；
    // 仅当 state 字段缺失/为空且存在真实取件码时兜底视为待取件（不标 transit）。
    const atStation = state === 'wait_out_warehouse' || (!state && Boolean(code))
    if (!picked && !atStation) item.transit = true
    return item
  }

  _mapMimpRecord(o, index) {
    if (!o || typeof o !== 'object') return null
    const store = String(o.storeName || '').trim()
    const rawCode = String(o.pickUpCode ?? '').trim()
    const code = usablePickupCode(rawCode) ? rawCode : ''
    const station = store || '顺丰驿站'
    const stationAddress = String(o.address || o.stationAddress || '').trim()
    const originate = optStr(o, 'originateContacts')
    const destination = optStr(o, 'destinationContacts')
    const summaryParts = []
    if (originate) summaryParts.push(`寄 ${originate}`)
    if (destination) summaryParts.push(`收 ${destination}`)
    const item = {
      id: 'sf-mimp-' + shortHash(`${station}${code}${index}`),
      source: 'sf',
      code,
      carrier: '顺丰速运',
      station,
      stationAddress,
      trackingNo: '',
      receivedAt: toMs(o.arrivalTime ?? o.inTime ?? o.arriveTime ?? o.createTime, Date.now()),
      status: '待取件',
      rawMeta: {
        stationId: '',
        stationType: '',
        cpCode: 'SF',
        mimp: true,
      },
    }
    if (summaryParts.length) item.summary = summaryParts.join(' · ')
    return item
  }

  _mergeParcelList(list) {
    const out = []
    for (const item of list) {
      if (!item) continue
      const idx = out.findIndex(ex => {
        if (item.trackingNo && ex.trackingNo && item.trackingNo.toUpperCase() === ex.trackingNo.toUpperCase()) return true
        if (item.code && ex.code && item.code === ex.code && item.station === ex.station) return true
        return false
      })
      if (idx === -1) {
        out.push(item)
        continue
      }
      const prev = out[idx]
      const preferTracking = item.trackingNo ? item : prev
      const other = preferTracking === item ? prev : item
      const picked = item.status === '已签收' || prev.status === '已签收'
      const merged = {
        ...preferTracking,
        id: preferTracking.id,
        code: picked ? '' : (item.code || prev.code || ''),
        station: preferTracking.station || other.station,
        stationAddress: preferTracking.stationAddress || other.stationAddress || '',
        trackingNo: item.trackingNo || prev.trackingNo || '',
        receivedAt: Math.min(item.receivedAt || Date.now(), prev.receivedAt || Date.now()),
        status: picked ? '已签收' : '待取件',
        rawMeta: {
          stationId: preferTracking.rawMeta?.stationId || other.rawMeta?.stationId || '',
          stationType: preferTracking.rawMeta?.stationId ? preferTracking.rawMeta.stationType : (other.rawMeta?.stationType || preferTracking.rawMeta?.stationType || ''),
          cpCode: 'SF',
          ...(item.rawMeta?.mimp || prev.rawMeta?.mimp ? { mimp: true } : {}),
        },
      }
      if (!picked && (item.transit || prev.transit)) merged.transit = true
      else delete merged.transit
      out[idx] = merged
    }
    return out
  }

  async fetchPackages(sfState) {
    const st = sfState && typeof sfState === 'object' ? sfState : {}
    const collected = []
    const channelStatus = {
      mimpAttempted: Boolean(st.mimpCookieHeader),
      mimpOk: false,
      mimpAuthFailed: false,
      yjyAttempted: Boolean(st.yjyToken),
      yjyOk: false,
      yjyAuthFailed: false,
      clearedMimp: false,
      clearedYjy: false,
    }
    const isAuthError = (err) => Boolean(err?.sessionExpired || err?.httpStatus === 401)
    let attempted = 0
    let failed = 0
    let firstErr = null
    let authErr = null
    const noteFailure = (err) => {
      failed++
      if (!firstErr) firstErr = err
      if (isAuthError(err)) {
        if (!authErr || (authErr.fromYjy && !err.fromYjy)) authErr = err
      }
    }
    if (channelStatus.mimpAttempted) {
      attempted++
      try {
        const rows = await this._queryMimpWaybills(st)
        rows.forEach((row, i) => {
          const item = this._mapMimpRecord(row, i)
          if (item) collected.push(item)
        })
        channelStatus.mimpOk = true
      } catch (err) {
        noteFailure(err)
        if (isAuthError(err)) {
          channelStatus.mimpAuthFailed = true
          st.mimpCookieHeader = undefined
          channelStatus.clearedMimp = true
        }
      }
    }
    if (channelStatus.yjyAttempted) {
      attempted++
      try {
        for (let page = 1; page <= YJY_MAX_PAGES; page++) {
          const { data } = await this._yjyCall(st, 'POST', YJY_PATH_SEARCH_WAYBILL, {
            pageNum: page,
            pageSize: YJY_PAGE_SIZE,
            scanFlag: false,
          })
          const records = Array.isArray(data?.records) ? data.records : []
          if (!records.length) break
          for (const rec of records) {
            const item = this._mapYjyRecord(rec)
            if (item) collected.push(item)
          }
          const totalPages = Number(data?.pages || 0)
          if (totalPages > 0 && page >= totalPages) break
        }
        channelStatus.yjyOk = true
      } catch (err) {
        noteFailure(err)
        if (isAuthError(err)) {
          channelStatus.yjyAuthFailed = true
          st.yjyToken = undefined
          channelStatus.clearedYjy = true
        }
      }
    }
    if (attempted > 0 && failed === attempted) throw (authErr || firstErr)
    const failedSources = []
    if (channelStatus.mimpAttempted && !channelStatus.mimpOk) failedSources.push('mimp')
    if (channelStatus.yjyAttempted && !channelStatus.yjyOk) failedSources.push('yjy')
    const result = this._mergeParcelList(collected)
    Object.defineProperty(result, 'channelStatus', { value: channelStatus, enumerable: false, configurable: true })
    Object.defineProperty(result, 'failedSources', { value: failedSources, enumerable: false, configurable: true })
    return result
  }

  _applyPickupFromInfo(item, data, billCode) {
    if (!data || typeof data !== 'object') return false
    if ('billCode' in data) {
      const no = String(data.billCode ?? '').trim()
      if (no && no.toUpperCase() !== billCode.toUpperCase()) return false
    }
    const picked = isYjyCollected(data) || item?.status === '已签收'
    const rawCode = String(data.pickupCode ?? '').trim()
    const code = (!picked && usablePickupCode(rawCode) && rawCode.toLowerCase() !== billCode.toLowerCase()) ? rawCode : ''
    if (item) {
      if (code) item.code = code
      if (data.stationName) item.station = String(data.stationName).trim() || item.station
      if (data.stationId !== undefined && data.stationId !== null) {
        item.rawMeta.stationId = String(data.stationId)
      }
      return true
    }
    return Boolean(code)
  }

  async searchWaybill(sfState, trackingNo) {
    const st = sfState && typeof sfState === 'object' ? sfState : {}
    const no = String(trackingNo || '').trim()
    if (!st.yjyToken || !no) return null

    let foundItem = null
    const stationIds = new Set()
    for (let page = 1; page <= YJY_MAX_PAGES; page++) {
      const { data } = await this._yjyCall(st, 'POST', YJY_PATH_SEARCH_WAYBILL, {
        pageNum: page,
        pageSize: YJY_PAGE_SIZE,
        scanFlag: false,
      })
      const records = Array.isArray(data?.records) ? data.records : []
      if (!records.length) break
      for (const rec of records) {
        if (!rec || typeof rec !== 'object') continue
        if (rec.stationId !== undefined && rec.stationId !== null && String(rec.stationId) !== '') {
          stationIds.add(String(rec.stationId))
        }
        if (String(rec.billCode ?? '').toUpperCase() === no.toUpperCase()) {
          if (isYjyCollected(rec)) return this._mapYjyRecord(rec)
          const mapped = this._mapYjyRecord(rec)
          if (mapped && mapped.code) return mapped
          if (mapped && !foundItem) foundItem = mapped
        }
      }
      const totalPages = Number(data?.pages || 0)
      if (totalPages > 0 && page >= totalPages) break
    }

    for (const sid of stationIds) {
      try {
        const { data } = await this._yjyCall(st, 'POST', YJY_PATH_GET_WAYBILL_INFO, {
          billCode: no,
          stationId: sid,
        })
        if (data && typeof data === 'object') {
          if (foundItem) {
            this._applyPickupFromInfo(foundItem, data, no)
            return foundItem
          }
          if (isYjyCollected(data)) {
            return {
              id: 'sf-yjy-' + no,
              source: 'sf',
              code: '',
              carrier: '顺丰速运',
              station: String(data.stationName || '顺丰驿站').trim() || '顺丰驿站',
              stationAddress: String(data.stationAddress || '').trim(),
              trackingNo: no,
              receivedAt: toMs(data.inTime, Date.now()),
              status: '已签收',
              rawMeta: { stationId: String(data.stationId || sid || ''), stationType: 'YJY', cpCode: 'SF' },
            }
          }
          if (this._applyPickupFromInfo(null, data, no)) {
            const rawCode = String(data.pickupCode || '').trim()
            return {
              id: 'sf-yjy-' + no,
              source: 'sf',
              code: rawCode,
              carrier: '顺丰速运',
              station: String(data.stationName || '顺丰驿站').trim() || '顺丰驿站',
              stationAddress: String(data.stationAddress || '').trim(),
              trackingNo: no,
              receivedAt: toMs(data.inTime, Date.now()),
              status: '待取件',
              rawMeta: { stationId: String(data.stationId || sid || ''), stationType: 'YJY', cpCode: 'SF' },
            }
          }
        }
      } catch (e) {
        if (e instanceof SfError && (e.sessionExpired || e.httpStatus === 401)) {
          e.fromYjy = true
          throw e
        }
        if (e instanceof SfError && YJY_WAYBILL_MISS_CODES.has(e.code)) continue
        continue
      }
    }
    return foundItem || null
  }

  async fetchDetail(sfState, trackingNo) {
    if (!sfState?.yjyToken) {
      throw new SfError(
        '当前为顺丰校园通道会话，仅支持取件码与身份码；导入驿收发凭证后可查看完整物流轨迹',
        'NO_YJY',
        400,
      )
    }
    const billCode = String(trackingNo || '').trim()
    if (!billCode) throw new SfError('运单号不能为空', 'BAD_REQUEST', 400)
    const { env, data } = await this._yjyCall(
      sfState,
      'GET',
      YJY_PATH_ROUTE_DETAIL,
      null,
      { billCode, expressBrandCode: YJY_EXPRESS_BRAND_CODE },
    )
    const nodes = findTracks(data !== undefined && data !== null ? data : env)
    const tracks = nodes.map(o => ({
      opName: optStr(o, 'opName') ?? optStr(o, 'status') ?? '',
      opTime: optStr(o, 'acceptTime') ?? optStr(o, 'opTime') ?? optStr(o, 'time') ?? optStr(o, 'scanTime') ?? optStr(o, 'operTime') ?? '',
      description: optStr(o, 'remark') ?? optStr(o, 'opDesc') ?? optStr(o, 'description') ?? optStr(o, 'content') ?? optStr(o, 'desc') ?? '',
    }))
    const infoObj = data && typeof data === 'object' && !Array.isArray(data) ? data : {}
    const statusDesc = optStr(infoObj, 'statusDesc')
      ?? optStr(infoObj, 'statusName')
      ?? optStr(infoObj, 'statusText')
      ?? (typeof infoObj.status === 'string' ? infoObj.status : undefined)
      ?? tracks[0]?.description
      ?? tracks[0]?.opName
      ?? ''
    return {
      trackingNo: billCode,
      statusDesc,
      receiver: '',
      courier: '顺丰速运',
      tracks,
    }
  }
}
