// 拼多多 / 多多驿站服务端客户端（零运行时依赖）
// 移植自 Android PddAdapter.kt / PddQrClient.kt 与 nishi-spec/pickup.nishi。
// 主链路为扫码登录（不踢拼多多 App 下线），不支持手机号+短信登录。
import crypto from 'node:crypto'
import { PddAntiContent, PDD_WX_UA } from './pddAnti.mjs'
import { usablePickupCode } from '../pickup.js'

const PROXY_BASE = 'https://mobile.yangkeduo.com/proxy/api'
const WX_UA = PDD_WX_UA

const QR_SCENE = 'AUTH_LOGIN'
const QR_APP_ID = 512
const QR_EXPIRE_SEC = 120

const API_STATION_PACKAGE = '/api/express_trackbox/station/package'
const API_ASSISTANT_LIST = '/api/express_trackbox/list'
const API_TRACKING_SEARCH = '/api/express_trackbox/express/tracking/search'
const API_SHIPPING_TRACK = '/api/express/dsd/trackbox/shipping/track'
const API_IDENTIFICATION_CODE = '/api/express_trackbox/generate_identification_code'

const STATION_ARRIVE_RE = /到达\[([^\]]+)\]([^，。\s]{2,25})/
const DELIVERY_CONTEXT_RE = /投递|派送|代收|驿站|放至|存放/
const STATION_BRACKET_RE = /【([^】]+)】/
const DESC_CODE_RE = /(?:取件码|取货码|提货码|取件凭据)[:：\s]*([A-Za-z0-9-]{3,16})(?![A-Za-z0-9*＊-])/

const RSA_N_HEX =
  '00B5F32E7F62AC544E16C185366CC4D743A28C6D23D94648862530A1A984090ED6B59C6C8F04C487424' +
  '5F26C9693C8085AE5E36A411D29D769C2210FFEDFE330254812D88C559E9618AE945FD4AD197FE8E4C148B439F3C277E78B38B90058759C8EAC3E67C7A6EB4B3B76650971BCA6B6E41FC74437A4012ECE410D8B0AD194C1B5CDD8BED891670274A4F88AAA4438361A384A5CA89EA6DBAB27E7934A5B82EFD5854D114803195572EAC50908C9335A523B81AD0C5AFA8E50C626B403965F2622CF38BDD2246A807B552D7344D6EE1A6E30A4E3B3A4A94C6CA76C3A96782639521FF91D3C0C076150F117DEE1E36E0A35E8A50AC1A465686DAD1AB7078592C1'
const KEY_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

// ---------- Global rate-limit gate (shared server egress IP) ----------
let gateTail = Promise.resolve()
let lastRequestAtMs = 0
let cooldownUntilMs = 0

const sleep = ms => (ms > 0 ? new Promise(resolve => setTimeout(resolve, ms)) : Promise.resolve())

function enqueueGlobal(fn, minGapMs) {
  const run = gateTail.then(async () => {
    if (minGapMs > 0) {
      const now = Date.now()
      const waitUntil = Math.max(lastRequestAtMs + minGapMs, cooldownUntilMs)
      if (waitUntil > now) await sleep(waitUntil - now)
    }
    try {
      return await fn()
    } finally {
      lastRequestAtMs = Date.now()
    }
  })
  gateTail = run.then(() => undefined, () => undefined)
  return run
}

// Per-pddState cookie jar (kept out of persisted JSON via WeakMap).
const stateCookieJars = new WeakMap()

function getCookieMapForState(pddState) {
  if (!pddState || typeof pddState !== 'object') return new Map()
  let map = stateCookieJars.get(pddState)
  if (!map) {
    map = new Map()
    // Hydrate from persisted cred.cookies after process restart.
    if (pddState.cred && pddState.cred.cookies && typeof pddState.cred.cookies === 'object') {
      for (const [k, v] of Object.entries(pddState.cred.cookies)) if (k && v) map.set(k, String(v))
    }
    stateCookieJars.set(pddState, map)
  }
  return map
}

function persistCookieMapForState(pddState, map) {
  if (pddState && pddState.cred) pddState.cred.cookies = Object.fromEntries(map)
}

function absorbCookies(map, setCookies) {
  for (const raw of setCookies || []) {
    const pair = String(raw || '').split(';')[0].trim()
    const eq = pair.indexOf('=')
    if (eq <= 0) continue
    const k = pair.slice(0, eq).trim()
    const v = pair.slice(eq + 1).trim()
    if (!k) continue
    if (!v || v === 'deleted') map.delete(k)
    else map.set(k, v)
  }
}

function cookieMapToHeader(map) {
  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
}

function extractSetCookies(headers) {
  if (!headers) return []
  if (typeof headers.getSetCookie === 'function') {
    try {
      const arr = headers.getSetCookie()
      if (Array.isArray(arr) && arr.length) return arr
    } catch { /* fallback */ }
  }
  if (typeof headers.get === 'function') {
    const single = headers.get('set-cookie') || headers.get('Set-Cookie')
    if (single) return splitCombinedSetCookie(String(single))
  }
  const raw = headers['set-cookie'] ?? headers['Set-Cookie']
  if (Array.isArray(raw)) return raw.map(String)
  if (raw) return splitCombinedSetCookie(String(raw))
  return []
}

function splitCombinedSetCookie(text) {
  return text.split(/,(?=\s*[A-Za-z0-9_-]+=)/).map(s => s.trim()).filter(Boolean)
}

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

function nonBlankStr(v) {
  if (v === null || v === undefined) return ''
  const s = typeof v === 'string' ? v : (typeof v === 'number' && Number.isFinite(v) ? String(v) : '')
  return s.trim()
}

function strictLong(obj, key) {
  if (!isObj(obj)) return null
  const raw = obj[key]
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw % 1 !== 0 || Math.abs(raw) > 9007199254740991) return null
    return raw
  }
  if (typeof raw === 'string' && /^[+-]?\d+$/.test(raw.trim())) {
    const n = Number(raw.trim())
    return Number.isFinite(n) && Math.abs(n) <= 9007199254740991 ? n : null
  }
  return null
}

function extractGroup(text, re, group) {
  const m = re.exec(String(text || ''))
  return m && m[group] !== undefined ? m[group] : null
}

// ---------- Pure functions (ported from nishi-spec/pickup.nishi) ----------

export function extractPddStation(desc) {
  const s = String(desc || '')
  if (!s.trim()) return null
  const prefix = extractGroup(s, STATION_ARRIVE_RE, 1)
  const suffix = extractGroup(s, STATION_ARRIVE_RE, 2)
  const arrived = (prefix !== null && suffix !== null) ? (prefix + suffix).trim() : ''
  if (arrived) return arrived
  if (!DELIVERY_CONTEXT_RE.test(s)) return null
  const bracketed = (extractGroup(s, STATION_BRACKET_RE, 1) || '').trim()
  return bracketed || null
}

function cleanPddCodeCandidate(raw) {
  const s = String(raw || '')
  const dropped = s.startsWith('取件码') ? s.slice(3) : s
  return dropped.replace(/^[:： ]+/, '')
}

export function parsePddPickup(input) {
  let doc = input
  if (typeof input === 'string') {
    try { doc = JSON.parse(input) } catch { return null }
  }
  if (!isObj(doc)) return null
  const status = strictLong(doc, 'status_type')
  const label = nonBlankStr(doc.status_type_desc)
  const desc = nonBlankStr(doc.track_desc)
  const station = extractPddStation(desc)

  if (status === 500 || status === 50 ||
    label.includes('已签收') || label.includes('已取') ||
    desc.includes('已取件') || desc.includes('已取出') || desc.includes('本人已签收')) {
    return { code: null, station, status: 'PICKED' }
  }
  if (label.includes('已过期') || label.includes('已退回') || desc.includes('超时退回')) {
    return { code: null, station, status: 'TIMEOUT' }
  }

  const trackingNo = nonBlankStr(doc.tracking_number)
  const candidates = [
    nonBlankStr(doc.pick_code),
    nonBlankStr(doc.pickup_code),
    extractGroup(desc, DESC_CODE_RE, 1) ?? '',
  ].map(cleanPddCodeCandidate)
  const code = candidates.find(c => usablePickupCode(c) && c.toLowerCase() !== trackingNo.toLowerCase()) || null

  if (code !== null || status === 400 || status === 40 ||
    label.includes('待取') || desc.includes('待取') ||
    desc.includes('代收') || desc.includes('驿站') ||
    STATION_ARRIVE_RE.test(desc)) {
    return { code, station, status: 'WAIT_PICKUP' }
  }
  if (status === 200 || status === 20 || status === 300 || status === 30) {
    return { code: null, station, status: 'IN_TRANSIT' }
  }
  return { code: null, station, status: 'UNKNOWN' }
}

export function parsePddIdentity(input, requestedAt) {
  if (!Number.isFinite(requestedAt) || requestedAt < 0 || requestedAt > 9007199168340991) return null
  let doc = input
  if (typeof input === 'string') {
    try { doc = JSON.parse(input) } catch { return null }
  }
  if (!isObj(doc)) return null
  const fields = isObj(doc.result) ? doc.result : doc
  if (!isObj(fields) || typeof fields.identification_code !== 'string') return null
  const code = fields.identification_code.trim()
  if (code.length < 6 || code.length > 80 || code.includes('*') || !/^[!-~]+$/.test(code)) return null
  const expiry = strictLong(fields, 'expire_mills')
  if (expiry === null) return null
  const remaining = expiry >= 1000000000000 ? expiry - requestedAt : expiry
  if (remaining < 1000 || remaining > 86400000) return null
  return { code, content: code, expireAt: requestedAt + remaining, remaining, requestedAt }
}

export function sanitizePddError(rawMsg, errCode) {
  const clean = String(rawMsg ?? '').replace(/\s+/g, ' ').trim()
  const code = String(errCode ?? '').replace(/[^0-9A-Za-z_-]/g, '').slice(0, 20)
  const unsafe = !clean ||
    clean.length > 40 ||
    clean.includes('{') || clean.includes('}') || clean.includes('"') ||
    /https?:\/\//i.test(clean) ||
    /1\d{2}\*{2,6}\d{2,4}/.test(clean) ||
    /1\d{10}/.test(clean) ||
    /\d{7,}/.test(clean) ||
    /token|cookie|uid|uin|access/i.test(clean)
  return unsafe ? `拼多多请求失败（错误码 ${code}）` : `${clean} (${code})`
}

// ---------- Verify crypto (aligned with PddQrClient.kt & page bundle) ----------

export function randomPddKeyIv() {
  const buf = crypto.randomBytes(32)
  let keyStr = ''
  let ivStr = ''
  for (let i = 0; i < 16; i++) keyStr += KEY_CHARSET[buf[i] % KEY_CHARSET.length]
  for (let i = 0; i < 16; i++) ivStr += KEY_CHARSET[buf[i + 16] % KEY_CHARSET.length]
  return { key: Buffer.from(keyStr, 'utf8'), iv: Buffer.from(ivStr, 'utf8') }
}

export function pddAesEncrypt(plain, key, iv) {
  const cipher = crypto.createCipheriv('aes-128-cbc', key, iv)
  return Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]).toString('base64')
}

export function pddAesDecrypt(b64, key, iv) {
  const decipher = crypto.createDecipheriv('aes-128-cbc', key, iv)
  return Buffer.concat([decipher.update(Buffer.from(String(b64), 'base64')), decipher.final()]).toString('utf8')
}

export function pddRsaEncryptB64(plain, publicKeyJwk = null) {
  let jwk = publicKeyJwk
  if (!jwk) {
    const clean = RSA_N_HEX.replace(/^00/, '')
    const modBytes = Buffer.from(clean, 'hex')
    jwk = { kty: 'RSA', n: modBytes.toString('base64url'), e: 'AQAB' }
  }
  const out = crypto.publicEncrypt(
    { key: jwk, format: 'jwk', padding: crypto.constants.RSA_PKCS1_PADDING },
    Buffer.from(String(plain), 'utf8'),
  )
  return out.toString('base64')
}

function pddEncryptBody(params, vat, key, iv) {
  return {
    e: true,
    verify_auth_token: vat,
    content: pddAesEncrypt(JSON.stringify(params), key, iv),
  }
}

function pddDecryptResponse(outer, key, iv) {
  if (!isObj(outer)) return null
  if (outer.e !== true) return outer
  const content = nonBlankStr(outer.content)
  if (!content) return null
  try {
    const parsed = JSON.parse(pddAesDecrypt(content, key, iv))
    return isObj(parsed) ? parsed : null
  } catch {
    return null
  }
}

// ---------- Error type ----------

export class PddError extends Error {
  constructor(message, code = '', httpStatus = 400) {
    super(message)
    this.name = 'PddError'
    this.code = code
    this.httpStatus = httpStatus
    this.sessionExpired = code === 'NEED_LOGIN'
  }
}

function needLoginError() {
  return new PddError('拼多多登录已过期，请重新扫码登录', 'NEED_LOGIN', 401)
}

function isNeedLogin(err) {
  return Boolean(err && (err.sessionExpired || err.code === 'NEED_LOGIN'))
}

function parseTimeMs(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw < 1e11 ? Math.round(raw * 1000) : Math.round(raw)
  }
  const s = String(raw || '').trim()
  if (!s) return 0
  if (/^\d{10,13}$/.test(s)) {
    const n = Number(s)
    return n < 1e11 ? n * 1000 : n
  }
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/.exec(s)
  if (!m) return 0
  const ts = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime()
  return Number.isFinite(ts) ? ts : 0
}

function cleanCode(code, trackingNo) {
  const c = String(code || '').trim()
  if (!c || !usablePickupCode(c)) return ''
  if (trackingNo && c.toUpperCase() === String(trackingNo).toUpperCase()) return ''
  return c
}

function officialVerifyUrl(vat, secretKey, ticket) {
  return 'https://mobile.yangkeduo.com/psnl_verification.html?VerifyAuthToken=' +
    encodeURIComponent(vat || '') +
    '&secret_key=' + encodeURIComponent(secretKey || '') +
    '&ticket=' + encodeURIComponent(ticket || '') +
    '&from=qr_code_login'
}

// ---------- Client ----------

export class PddServerClient {
  constructor(fetchImpl = fetch, opts = {}) {
    this.fetchImpl = fetchImpl
    this.anti = opts.anti || new PddAntiContent({ fetchImpl })
    this.pageDelayMs = opts.pageDelayMs ?? 2200
    this.sourceDelayMs = opts.sourceDelayMs ?? 1500
    this.minGapMs = opts.minGapMs ?? 600
    this.rateLimitBackoffMs = opts.rateLimitBackoffMs ?? (this.minGapMs === 0 ? 0 : 2800)
    this.timeoutMs = opts.timeoutMs ?? 15000
    this.mainTrackCooldownMs = opts.mainTrackCooldownMs ?? 90000
    this._mainTrackCooldownUntil = 0
    // Test-only override for RSA key-exchange pubkey (default is PDD's production modulus).
    this.verifyPublicKeyJwk = opts.verifyPublicKeyJwk || null
  }

  _requireCred(pddState) {
    const cred = pddState?.cred
    if (!cred?.token) throw new PddError('请先登录拼多多', 'NEED_LOGIN', 401)
    return cred
  }

  _businessHeaders(cred, ac) {
    const extra = cred.extra || {}
    const cookie = cred.cookies && Object.keys(cred.cookies).length
      ? Object.entries(cred.cookies).map(([k, v]) => `${k}=${v}`).join('; ')
      : 'PDDAccessToken=' + cred.token +
        '; pdd_user_id=' + (extra.pdd_user_id || '') +
        '; pdd_user_uin=' + (extra.pdd_user_uin || '')
    return {
      'Content-Type': 'application/json',
      'User-Agent': WX_UA,
      Referer: 'https://mobile.yangkeduo.com/',
      Origin: 'https://mobile.yangkeduo.com',
      'anti-content': ac,
      accesstoken: cred.token,
      Cookie: cookie,
    }
  }

  async _doFetch(url, { method = 'POST', headers = {}, body, timeoutMs = this.timeoutMs } = {}) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const init = { method, headers, redirect: 'manual', signal: controller.signal }
      if (body !== undefined && method !== 'GET' && method !== 'HEAD') init.body = body
      const res = await this.fetchImpl(url, init)
      const httpStatus = Number(res?.status ?? (res?.ok === false ? 500 : 200))
      const setCookies = extractSetCookies(res?.headers)
      const cookies = {}
      const cookieMap = new Map()
      absorbCookies(cookieMap, setCookies)
      for (const [k, v] of cookieMap) cookies[k] = v

      let env = null
      let text = ''
      try {
        if (res && typeof res.text === 'function') {
          text = await res.text()
          try { env = JSON.parse(text) } catch { env = null }
        } else if (res && typeof res.json === 'function') {
          env = await res.json()
          text = JSON.stringify(env ?? null)
        }
      } catch {
        env = null
      }
      if (env !== null && !isObj(env)) env = null
      const ok = res?.ok !== undefined ? Boolean(res.ok && httpStatus >= 200 && httpStatus < 300) : (httpStatus >= 200 && httpStatus < 300)
      return { httpStatus, ok, env, text, cookies, setCookies }
    } catch (err) {
      if (err instanceof PddError) throw err
      throw new PddError('网络连接异常，请稍后重试', 'NETWORK', 502)
    } finally {
      clearTimeout(timer)
    }
  }

  async _getAnti() {
    try {
      return String(await this.anti.generate())
    } catch {
      throw new PddError('拼多多安全校验初始化失败，请重试', 'ANTI_FAILED', 502)
    }
  }

  // Login / verification POST to PROXY_BASE + api + '?pdduid=0'.
  async _postLoginRaw(apiPath, bodyObj, pddState, { bodyAntiContent = true, referer = 'https://mobile.yangkeduo.com/login.html' } = {}) {
    const targetOrState = isObj(pddState) ? pddState : null
    const ac = await this._getAnti()
    const payload = bodyAntiContent ? { ...bodyObj, anti_content: ac } : { ...bodyObj }
    const jar = getCookieMapForState(targetOrState)
    const headers = {
      'Content-Type': 'application/json;charset=UTF-8',
      'User-Agent': WX_UA,
      Referer: referer,
      Origin: 'https://mobile.yangkeduo.com',
      'anti-content': ac,
    }
    if (jar.size) headers.Cookie = cookieMapToHeader(jar)
    const url = PROXY_BASE + apiPath + (apiPath.includes('?') ? '&' : '?') + 'pdduid=0'
    const r = await enqueueGlobal(
      () => this._doFetch(url, { method: 'POST', headers, body: JSON.stringify(payload) }),
      this.minGapMs,
    )
    absorbCookies(jar, r.setCookies)
    persistCookieMapForState(targetOrState, jar)
    if (isObj(r.env) && String(r.env.error_code ?? '') === '40001') throw needLoginError()
    return { ...r, ac }
  }

  async _postBusiness(cred, apiPath, bodyObj) {
    const once = async () => {
      const ac = await this._getAnti()
      const headers = this._businessHeaders(cred, ac)
      const url = PROXY_BASE + apiPath + '?pdduid=0'
      return this._doFetch(url, { method: 'POST', headers, body: JSON.stringify(bodyObj || {}) })
    }
    const gap = this.minGapMs
    let r = await enqueueGlobal(once, gap)
    const errCodeOf = x => (isObj(x.env) && x.env.error_code !== undefined && x.env.error_code !== null ? String(x.env.error_code) : '')
    if (errCodeOf(r) === '40001') throw needLoginError()

    if (errCodeOf(r) === '54001') {
      if (this.rateLimitBackoffMs > 0) {
        cooldownUntilMs = Date.now() + this.rateLimitBackoffMs
        await sleep(this.rateLimitBackoffMs)
      }
      r = await enqueueGlobal(once, gap)
      if (errCodeOf(r) === '40001') throw needLoginError()
      if (errCodeOf(r) === '54001') {
        throw new PddError('查询太频繁，请稍后重试', 'RATE_LIMIT', 429)
      }
    }

    const errCode = errCodeOf(r)
    if (errCode && errCode !== '0') {
      const rawMsg = isObj(r.env) ? (r.env.error_msg || r.env.error_message || '') : ''
      throw new PddError(sanitizePddError(rawMsg, errCode), 'PDD_' + errCode, r.ok ? 400 : r.httpStatus)
    }
    if (!r.ok) {
      throw new PddError(`拼多多网络请求异常（HTTP ${r.httpStatus}），请稍后重试`, 'NETWORK_HTTP', r.httpStatus || 502)
    }
    if (!isObj(r.env)) {
      throw new PddError('拼多多响应格式异常，请稍后重试', 'BAD_RESPONSE', 502)
    }
    return r.env
  }

  // ---------- QR login ----------

  async startQr(pddState) {
    const target = isObj(pddState) ? pddState : { cred: null, pendingQr: null }
    const r = await this._postLoginRaw('/api/cupid/query_qr_code', {
      pdd_biz_scene: QR_SCENE,
      scene_data: { app_id: QR_APP_ID },
    }, target)

    const env = r.env || {}
    const inner = isObj(env.result) ? env.result : (isObj(env.data) ? env.data : {})
    const secretKey = nonBlankStr(env.secret_key) || nonBlankStr(inner.secret_key)
    const qrContent = (typeof env.data === 'string' ? env.data.trim() : '') ||
      nonBlankStr(env.qr_content) ||
      nonBlankStr(inner.data) ||
      nonBlankStr(inner.qr_content) ||
      nonBlankStr(inner.qr_url) ||
      (typeof env.result === 'string' ? env.result.trim() : '')

    if (!secretKey || !qrContent) {
      const errCode = env.error_code !== undefined && env.error_code !== null ? String(env.error_code) : ''
      const msg = errCode && errCode !== '0'
        ? sanitizePddError(env.error_msg, errCode)
        : '获取拼多多登录二维码失败，请重试'
      throw new PddError(msg, 'QR_FAILED', r.ok ? 400 : r.httpStatus)
    }

    const createdAt = Date.now()
    target.pendingQr = { secretKey, qrContent, createdAt, status: 'waiting' }
    if (!('cred' in target)) target.cred = null
    const out = { qrContent, createdAt, expireInSec: QR_EXPIRE_SEC }
    if (target !== pddState) out.pddState = target
    return out
  }

  async pollQr(pddState) {
    const pending = pddState?.pendingQr
    if (!isObj(pending) || !pending.secretKey) return { status: 'waiting' }
    if (pending.status === 'expired') return { status: 'expired' }

    const r = await this._postLoginRaw('/api/cupid/login/check_qr_code', {
      secret_key: pending.secretKey,
      pdd_biz_scene: QR_SCENE,
    }, pddState)
    const env = r.env || {}
    const errCode = env.error_code !== undefined && env.error_code !== null ? String(env.error_code) : ''
    const ticket = nonBlankStr(env.ticket) || nonBlankStr(env.result?.ticket)

    if (!ticket) {
      if (errCode === '60020') {
        pending.status = 'expired'
        return { status: 'expired' }
      }
      // Keep an already-established verify session alive across 60022 polls.
      if (pending.ticket && pending.vat && isObj(pending.verify)) {
        return this._verifyResultFromPending(pending)
      }
      return { status: 'waiting' }
    }

    pending.ticket = ticket
    pending.status = 'confirmed'
    const res = await this._authTicketFlow(pddState, ticket, pending.secretKey, null, null)
    if (res.ok) return { status: 'connected' }

    if (res.needVerify && res.vat) {
      pending.vat = res.vat
      pending.status = 'verify'
      const verifyRes = await this._beginSecondVerify(pddState, res.vat, pending.secretKey, ticket)
      return verifyRes
    }

    if (res.httpStatus === 401) throw needLoginError()
    throw new PddError(res.message || '拼多多登录确认失败，请重新扫码', 'AUTH_TICKET_FAILED', res.httpStatus || 400)
  }

  _verifyResultFromPending(pending) {
    if (pending.verify?.kind === 'text') {
      return { status: 'verify', verifyKind: 'text', message: '需要短信二次验证，请输入收到的验证码' }
    }
    return {
      status: 'verify',
      verifyKind: 'official',
      officialUrl: officialVerifyUrl(pending.vat, pending.secretKey, pending.ticket),
      message: '拼多多要求安全滑块验证，请在官方页面完成后点击继续登录',
    }
  }

  async _authTicketFlow(pddState, ticket, secretKey, vat, status) {
    const body = { ticket, secret_key: secretKey, add_cookie: true }
    if (vat) body.verify_auth_token = vat
    if (status !== undefined && status !== null) body.status = status
    const r = await this._postLoginRaw('/api/sigerus/auth/ticket', body, pddState)
    const env = r.env || {}
    const errCode = env.error_code !== undefined && env.error_code !== null ? String(env.error_code) : ''

    const jar = getCookieMapForState(pddState)
    let token = r.cookies.PDDAccessToken || ''
    if (!token) {
      for (const [k, v] of jar) {
        if (k.toLowerCase() === 'pddaccesstoken' && v) { token = v; break }
      }
    }
    if (!token) token = nonBlankStr(env.access_token) || nonBlankStr(env.result?.access_token)

    if (token) {
      const cookieVal = name => r.cookies[name] || jar.get(name) || ''
      const pddUserId = cookieVal('pdd_user_id') || nonBlankStr(env.uid) || nonBlankStr(env.result?.uid)
      const pddUin = cookieVal('pdd_user_uin') || cookieVal('pdd_uin') || nonBlankStr(env.uin) || nonBlankStr(env.result?.uin)
      pddState.cred = {
        token,
        extra: { pdd_user_id: pddUserId, pdd_uin: pddUin },
        capturedAt: Date.now(),
        cookies: { ...Object.fromEntries(jar), PDDAccessToken: token, pdd_user_id: pddUserId, pdd_user_uin: pddUin },
      }
      pddState.pendingQr = null
      return { ok: true, token }
    }

    if (errCode === '54002') {
      const vatNew = nonBlankStr(env.verify_auth_token) || nonBlankStr(env.result?.verify_auth_token)
      if (vatNew) return { ok: false, needVerify: true, vat: vatNew }
    }
    return {
      ok: false,
      needVerify: false,
      httpStatus: r.ok ? 400 : r.httpStatus,
      message: errCode && errCode !== '0'
        ? sanitizePddError(env.error_msg, errCode)
        : '登录凭据兑换失败，请重新扫码',
    }
  }

  async _freshVatOrCurrent(pddState, ticket, secretKey, fallbackVat) {
    try {
      const again = await this._authTicketFlow(pddState, ticket, secretKey, null, null)
      if (again?.ok) return { ok: true, vat: fallbackVat }
      if (again?.needVerify && again?.vat) return { ok: false, vat: again.vat }
    } catch { /* network/upstream failure: keep original vat */ }
    return { ok: false, vat: fallbackVat }
  }

  async _beginSecondVerify(pddState, vat, secretKey, ticket) {
    const pending = pddState.pendingQr
    const enterOfficial = async () => {
      const fresh = await this._freshVatOrCurrent(pddState, ticket, secretKey, vat)
      if (fresh.ok) return { status: 'connected' }
      if (pending && pddState.pendingQr) {
        pending.vat = fresh.vat
        pending.verify = { kind: 'official', vat: fresh.vat }
      }
      return {
        status: 'verify',
        verifyKind: 'official',
        officialUrl: officialVerifyUrl(fresh.vat, secretKey, ticket),
        message: '拼多多要求安全滑块验证，请在官方页面完成后点击继续登录',
      }
    }

    let pre
    try {
      pre = await this._vcPreCk(vat, pddState)
    } catch {
      pre = null
    }
    if (!pre?.salt) return enterOfficial()

    let type = -1
    try {
      type = await this._obtainCaptcha(vat, pre.salt, pre.key, pre.iv, pddState)
    } catch {
      type = -1
    }

    if (type === 1 || type === 2 || type === 3) {
      if (pending) {
        pending.verify = {
          kind: 'text',
          type,
          salt: pre.salt,
          keyHex: pre.key.toString('hex'),
          ivHex: pre.iv.toString('hex'),
        }
      }
      return {
        status: 'verify',
        verifyKind: 'text',
        message: '需要短信二次验证，请输入收到的验证码',
      }
    }

    // Slider / puzzle / gesture / quiz etc. are NOT cracked automatically.
    return enterOfficial()
  }

  async _vcPreCk(vat, pddState) {
    const { key, iv } = randomPddKeyIv()
    const ac = await this._getAnti()
    // _postLoginRaw adds header anti-content; body carries encrypted params with anti_content.
    const params = { anti_content: ac, sdk_type: 1, client_time: Date.now() }
    const body = {
      e: true,
      verify_auth_token: vat,
      content: pddAesEncrypt(JSON.stringify(params), key, iv),
      a: pddRsaEncryptB64(key.toString('utf8'), this.verifyPublicKeyJwk),
      v: pddRsaEncryptB64(iv.toString('utf8'), this.verifyPublicKeyJwk),
    }
    const r = await this._postPhantom('/api/phantom/vc_pre_ck', body, pddState, ac)
    const data = pddDecryptResponse(r.env, key, iv)
    if (!data || data.success === false) return null
    const salt = nonBlankStr(data.salt)
    if (!salt) return null
    return { key, iv, salt }
  }

  async _postPhantom(apiPath, bodyObj, pddState, ac) {
    const jar = getCookieMapForState(pddState)
    const headers = {
      'Content-Type': 'application/json;charset=UTF-8',
      'User-Agent': WX_UA,
      Referer: 'https://mobile.yangkeduo.com/psnl_verification.html?VerifyAuthToken=' + encodeURIComponent(bodyObj.verify_auth_token || ''),
      Origin: 'https://mobile.yangkeduo.com',
      'anti-content': ac,
    }
    if (jar.size) headers.Cookie = cookieMapToHeader(jar)
    const r = await enqueueGlobal(
      () => this._doFetch(PROXY_BASE + apiPath + '?pdduid=0', { method: 'POST', headers, body: JSON.stringify(bodyObj) }),
      this.minGapMs,
    )
    absorbCookies(jar, r.setCookies)
    if (isObj(r.env) && String(r.env.error_code ?? '') === '40001') throw needLoginError()
    return r
  }

  async _obtainCaptcha(vat, salt, key, iv, pddState) {
    const ac = await this._getAnti()
    const params = { anti_content: ac, verify_auth_token: vat, captcha_collect: '', salt, wp: false }
    const body = pddEncryptBody(params, vat, key, iv)
    const r = await this._postPhantom('/api/phantom/obtain_captcha', body, pddState, ac)
    const data = pddDecryptResponse(r.env, key, iv)
    if (!data || Number(data.code ?? -1) !== 0) return -1
    return Number(data.type ?? -1)
  }

  async _userVerify(vat, salt, code, key, iv, pddState) {
    const ac = await this._getAnti()
    const params = { anti_content: ac, verify_auth_token: vat, salt, captcha_collect: '', verify_code: code }
    const body = pddEncryptBody(params, vat, key, iv)
    const r = await this._postPhantom('/api/phantom/user_verify', body, pddState, ac)
    const data = pddDecryptResponse(r.env, key, iv)
    return Boolean(data && Number(data.code ?? -1) === 0)
  }

  async submitVerifySms(pddState, code) {
    const cleanCode = String(code || '').trim()
    if (!/^\d{4,8}$/.test(cleanCode)) throw new PddError('请输入正确的短信验证码', 'INVALID_CODE', 400)
    const pending = pddState?.pendingQr
    const verify = pending?.verify
    if (!pending?.secretKey || !pending?.ticket || !pending?.vat || verify?.kind !== 'text' || !verify.salt || !verify.keyHex || !verify.ivHex) {
      throw new PddError('验证会话已失效，请重新扫码登录', 'VERIFY_EXPIRED', 400)
    }
    const key = Buffer.from(verify.keyHex, 'hex')
    const iv = Buffer.from(verify.ivHex, 'hex')
    const ok = await this._userVerify(pending.vat, verify.salt, cleanCode, key, iv, pddState)
    if (!ok) throw new PddError('短信验证码错误或已过期，请重试', 'VERIFY_FAILED', 400)

    const res = await this._authTicketFlow(pddState, pending.ticket, pending.secretKey, pending.vat, 1)
    if (res.ok) return { connected: true }
    if (res.needVerify && res.vat && pddState.pendingQr) {
      pending.vat = res.vat
      pending.status = 'verify'
      return await this._beginSecondVerify(pddState, res.vat, pending.secretKey, pending.ticket)
    }
    return { connected: false, message: res.message || '' }
  }

  async retryOfficialVerify(pddState) {
    const pending = pddState?.pendingQr
    const ticket = pending?.ticket || ''
    const secretKey = pending?.secretKey || ''
    const vat = pending?.vat || pending?.verify?.vat || ''
    if (!ticket || !secretKey) {
      return { connected: false, officialUrl: '', message: '登录状态已失效，请重新扫码' }
    }
    const res = await this._authTicketFlow(pddState, ticket, secretKey, vat || null, 1)
    if (res.ok) return { connected: true }
    if (res.needVerify && res.vat && pddState.pendingQr) pddState.pendingQr.vat = res.vat
    const urlVat = (res.needVerify && res.vat) ? res.vat : vat
    return {
      connected: false,
      officialUrl: officialVerifyUrl(urlVat, secretKey, ticket),
      message: res.message || '',
    }
  }

  // ---------- Business parcels ----------

  _mapStatusFields(pddStatus, rawT) {
    if (pddStatus === 'PICKED') {
      return { status: '已签收', statusText: nonBlankStr(rawT.status_type_desc) || '已签收' }
    }
    if (pddStatus === 'TIMEOUT') {
      return { status: '已签收', statusText: '已超时/退回' }
    }
    if (pddStatus === 'IN_TRANSIT' || pddStatus === 'UNKNOWN') {
      return { status: '待取件', transit: true }
    }
    return { status: '待取件' }
  }

  _buildItem(t, { stationName = '', stationAddress = '', fallbackReceivedAt = 0, forcedStatus = '' } = {}) {
    const trackingNo = nonBlankStr(t.tracking_number).toUpperCase()
    const parsed = parsePddPickup(t) || { code: null, station: null, status: 'UNKNOWN' }
    const pddStatus = forcedStatus || parsed.status
    const statusFields = this._mapStatusFields(pddStatus, t)
    const item = {
      id: 'pdd-' + trackingNo,
      source: 'pdd',
      trackingNo,
      code: (pddStatus === 'PICKED' || pddStatus === 'TIMEOUT') ? '' : cleanCode(parsed.code, trackingNo),
      station: parsed.station || stationName || nonBlankStr(t.company_name) || nonBlankStr(t.station_name) || '多多驿站',
      stationAddress: stationAddress || '',
      carrier: nonBlankStr(t.shipping_name) || '快递',
      summary: nonBlankStr(t.goods_name),
      receivedAt: parseTimeMs(t.operation_time) || fallbackReceivedAt || Date.now(),
      status: statusFields.status,
      rawMeta: {
        stationId: '',
        stationType: '',
        cpCode: String(t.shipping_id || ''),
        shippingId: String(t.shipping_id || ''),
        shippingName: String(t.shipping_name || ''),
        orderSn: String(t.order_sn || ''),
      },
    }
    if (statusFields.statusText) item.statusText = statusFields.statusText
    if (statusFields.transit) item.transit = true
    return { item, rawStatus: pddStatus, hasArrived: Boolean(parseTimeMs(t.operation_time)) }
  }

  _mergeStationInto(entry, t, stationName, stationAddress) {
    const { item, rawStatus: reported } = this._buildItem(t, { stationName, stationAddress })
    const stCode = item.code
    const mergedStatus = (entry.rawStatus === 'PICKED' || reported === 'PICKED')
      ? 'PICKED'
      : ((entry.rawStatus === 'TIMEOUT' || reported === 'TIMEOUT') ? 'TIMEOUT' : 'WAIT_PICKUP')

    entry.rawStatus = mergedStatus
    const prev = entry.item
    const statusFields = this._mapStatusFields(mergedStatus, t)
    prev.status = statusFields.status
    if (statusFields.statusText) prev.statusText = mergedStatus === 'PICKED' ? (prev.statusText || statusFields.statusText) : statusFields.statusText
    else delete prev.statusText
    if (statusFields.transit) prev.transit = true
    else delete prev.transit

    prev.code = mergedStatus === 'WAIT_PICKUP' ? (prev.code || stCode || '') : ''
    prev.station = stationName || prev.station || '多多驿站'
    prev.stationAddress = prev.stationAddress || stationAddress || ''
    if (!entry.hasArrived) {
      const ts = parseTimeMs(t.operation_time)
      if (ts) { prev.receivedAt = ts; entry.hasArrived = true }
    }
    prev.summary = prev.summary || nonBlankStr(t.goods_name) || nonBlankStr(t.shipping_name) || ''
    if (!prev.carrier || prev.carrier === '快递') prev.carrier = nonBlankStr(t.shipping_name) || prev.carrier || '快递'
    if (!prev.rawMeta.shippingId && t.shipping_id) {
      prev.rawMeta.shippingId = String(t.shipping_id)
      prev.rawMeta.cpCode = String(t.shipping_id)
    }
    if (!prev.rawMeta.shippingName && t.shipping_name) prev.rawMeta.shippingName = String(t.shipping_name)
    if (!prev.rawMeta.orderSn && t.order_sn) prev.rawMeta.orderSn = String(t.order_sn)
  }

  async _readParcels(cred, requestedNo = null) {
    const out = []
    const byNo = new Map()
    const wantNo = requestedNo ? String(requestedNo).trim().toUpperCase() : null
    let assistantErr = null
    let stationErr = null
    let rateLimitedWithResults = false

    // Source 1: 快递助手 (phone-number aggregated across stations)
    try {
      const pages = wantNo ? 5 : 3
      for (let page = 0; page < pages; page++) {
        const offset = page * 20
        const env = await this._postBusiness(cred, API_ASSISTANT_LIST, {
          offset,
          count: 20,
          channel: 'express',
          entry_source: 'assistant_search',
          status_type: 0,
          query_type: 0,
        }, { isList: true })
        const rawList = env?.result?.track_info_list
        const list = Array.isArray(rawList) ? rawList : []
        let pageHasUnpicked = false

        for (const t of list) {
          if (!isObj(t)) continue
          const trackingNo = nonBlankStr(t.tracking_number).toUpperCase()
          // status 100 (待发货) rows carry empty tracking_number and have no logistics yet.
          if (!trackingNo) continue
          if (wantNo && trackingNo !== wantNo) continue
          const parsed = parsePddPickup(t)
          if ((parsed?.status || 'UNKNOWN') !== 'PICKED') pageHasUnpicked = true
          if (byNo.has(trackingNo)) {
            const entry = byNo.get(trackingNo)
            // Enrich metadata missing from earlier duplicate rows.
            if (!entry.item.rawMeta.shippingId && t.shipping_id) {
              entry.item.rawMeta.shippingId = String(t.shipping_id)
              entry.item.rawMeta.cpCode = String(t.shipping_id)
            }
            if (!entry.item.rawMeta.orderSn && t.order_sn) entry.item.rawMeta.orderSn = String(t.order_sn)
            continue
          }
          const entry = this._buildItem(t, {
            stationName: nonBlankStr(t.company_name) || nonBlankStr(t.station_name) || '',
          })
          byNo.set(trackingNo, entry)
          out.push(entry.item)
        }

        if (wantNo && out.length > 0) {
          const match = out[0]
          if (match.status === '已签收' || match.code) break
          break
        }
        if (list.length < 20 || (!wantNo && offset > 0 && !pageHasUnpicked)) break
        if (page + 1 < pages) await sleep(this.pageDelayMs)
      }
    } catch (err) {
      if (isNeedLogin(err)) throw err
      if (err?.code === 'RATE_LIMIT' && out.length > 0) {
        rateLimitedWithResults = true
      } else {
        assistantErr = err
      }
    }

    if (rateLimitedWithResults) return out

    await sleep(this.sourceDelayMs)

    // Source 2: 多多驿站 in-station reality
    try {
      const env = await this._postBusiness(cred, API_STATION_PACKAGE, { entry_source: 'WX' }, { isList: true })
      const result = env?.result
      if (isObj(result)) {
        if (Array.isArray(result.combine_list)) {
          for (const st of result.combine_list) {
            if (!isObj(st)) continue
            const stationName = nonBlankStr(st.company_name) || nonBlankStr(st.address) || '多多驿站'
            const stationAddress = nonBlankStr(st.address)
            const tracks = Array.isArray(st.combine_track_list) ? st.combine_track_list : []
            for (const t of tracks) {
              if (!isObj(t)) continue
              const trackingNo = nonBlankStr(t.tracking_number).toUpperCase()
              if (!trackingNo) continue
              if (wantNo && trackingNo !== wantNo) continue
              const exist = byNo.get(trackingNo)
              if (exist) this._mergeStationInto(exist, t, stationName, stationAddress)
              else {
                const entry = this._buildItem(t, { stationName, stationAddress })
                byNo.set(trackingNo, entry)
                out.push(entry.item)
              }
            }
          }
        }
        for (const key of ['package_list', 'station_package_list', 'wait_pick_list']) {
          const arr = Array.isArray(result[key]) ? result[key] : []
          for (const t of arr) {
            if (!isObj(t)) continue
            const trackingNo = nonBlankStr(t.tracking_number).toUpperCase()
            if (!trackingNo) continue
            if (wantNo && trackingNo !== wantNo) continue
            const stationName = nonBlankStr(t.company_name) || nonBlankStr(t.station_name) || nonBlankStr(t.address) || '多多驿站'
            const stationAddress = nonBlankStr(t.address)
            const exist = byNo.get(trackingNo)
            if (exist) this._mergeStationInto(exist, t, stationName, stationAddress)
            else {
              const entry = this._buildItem(t, { stationName, stationAddress })
              byNo.set(trackingNo, entry)
              out.push(entry.item)
            }
          }
        }
      }
    } catch (err) {
      if (isNeedLogin(err)) throw err
      stationErr = err
    }

    if (!out.length || (wantNo && !out.some(x => x.code))) {
      const err = assistantErr || stationErr
      if (err) throw err
    }
    return out
  }

  async fetchPackages(pddState) {
    const cred = this._requireCred(pddState)
    return this._readParcels(cred, null)
  }

  async searchWaybill(pddState, trackingNo) {
    const cred = this._requireCred(pddState)
    const no = String(trackingNo || '').trim().toUpperCase()
    if (!no) return null

    let searchRows = []
    try {
      const env = await this._postBusiness(cred, API_TRACKING_SEARCH, { tracking_number: no }, { isList: true })
      const r = env?.result
      const pools = []
      if (Array.isArray(r)) pools.push(r)
      if (isObj(r)) {
        for (const key of ['track_info_list', 'package_list', 'list', 'items']) {
          if (Array.isArray(r[key])) pools.push(r[key])
        }
        pools.push([r])
      }
      if (isObj(env?.data) && Array.isArray(env.data.list)) pools.push(env.data.list)

      const seen = new Set()
      for (const pool of pools) {
        for (const raw of pool) {
          if (!isObj(raw)) continue
          const rowNo = nonBlankStr(raw.tracking_number || raw.waybill_no || raw.mail_no).toUpperCase() || no
          if (rowNo !== no || seen.has(rowNo)) continue
          seen.add(rowNo)
          const row = { ...raw, tracking_number: rowNo }
          const hasMeaningful = Boolean(
            nonBlankStr(raw.tracking_number || raw.waybill_no || raw.mail_no) ||
            nonBlankStr(raw.pick_code) || nonBlankStr(raw.pickup_code) ||
            nonBlankStr(raw.shipping_id) || nonBlankStr(raw.goods_name) ||
            nonBlankStr(raw.track_desc) || raw.status_type !== undefined,
          )
          if (hasMeaningful) searchRows.push(row)
        }
      }
    } catch (err) {
      if (isNeedLogin(err)) throw err
    }

    let metaItem = null
    if (searchRows.length) {
      const row = searchRows[0]
      const stationName = nonBlankStr(row.company_name) || nonBlankStr(row.station_name) || ''
      const item = this._buildItem(row, {
        stationName: nonBlankStr(row.station_name) || stationName,
        stationAddress: nonBlankStr(row.address) || '',
      }).item
      if (row.shipping_id) {
        item.rawMeta.shippingId = String(row.shipping_id)
        item.rawMeta.cpCode = String(row.shipping_id)
      }
      if (row.shipping_name) {
        item.rawMeta.shippingName = String(row.shipping_name)
        item.carrier = String(row.shipping_name)
      }
      const jump = nonBlankStr(row.jump_url)
      const m = /order_sn=([^&]+)/.exec(jump)
      if (m) {
        try { item.rawMeta.orderSn = decodeURIComponent(m[1]) } catch { item.rawMeta.orderSn = m[1] }
      }
      metaItem = item
    }

    let listItems = null
    try {
      listItems = await this._readParcels(cred, no)
    } catch (err) {
      if (isNeedLogin(err)) throw err
    }
    const match = Array.isArray(listItems) ? (listItems.find(x => x.trackingNo.toUpperCase() === no) || null) : null
    if (match) {
      if (metaItem) {
        if (!match.rawMeta.shippingId && metaItem.rawMeta.shippingId) {
          match.rawMeta.shippingId = metaItem.rawMeta.shippingId
          match.rawMeta.cpCode = metaItem.rawMeta.cpCode
        }
        if (!match.rawMeta.shippingName && metaItem.rawMeta.shippingName) {
          match.rawMeta.shippingName = metaItem.rawMeta.shippingName
          if (!match.carrier || match.carrier === '快递') match.carrier = metaItem.rawMeta.shippingName
        }
        if (!match.rawMeta.orderSn && metaItem.rawMeta.orderSn) match.rawMeta.orderSn = metaItem.rawMeta.orderSn
      }
      return match
    }
    return metaItem
  }

  async _getMainSiteTrack(cred, no, shippingId, sourceType) {
    if (Date.now() < this._mainTrackCooldownUntil) return null
    try {
      const ac = await this._getAnti()
      const headers = this._businessHeaders(cred, ac)
      const qs = '?tracking_number=' + encodeURIComponent(no) +
        '&entry_source=9' +
        '&shipping_id=' + encodeURIComponent(shippingId || '') +
        '&source_type=' + encodeURIComponent(sourceType || '6')
      const r = await enqueueGlobal(
        () => this._doFetch(PROXY_BASE + '/api/express/shipping/track' + qs, { method: 'GET', headers }),
        this.minGapMs,
      )
      if (!r.ok || !isObj(r.env)) return null
      const ec = r.env.error_code !== undefined && r.env.error_code !== null ? String(r.env.error_code) : ''
      if (ec === '40001') throw needLoginError()
      if (ec === '54001') {
        this._mainTrackCooldownUntil = Date.now() + this.mainTrackCooldownMs
        return null
      }
      if (ec && ec !== '0') return null
      return r.env
    } catch (err) {
      if (isNeedLogin(err)) throw err
      return null
    }
  }

  async fetchDetail(pddState, itemOrBody = {}) {
    const cred = this._requireCred(pddState)
    const body = isObj(itemOrBody) ? itemOrBody : { trackingNo: itemOrBody }
    const meta = isObj(body.rawMeta) ? body.rawMeta : {}
    const no = nonBlankStr(body.trackingNo || body.tracking_number).toUpperCase()
    if (!no) throw new PddError('缺少运单号，无法查询物流轨迹', 'BAD_REQUEST', 400)

    let shippingId = nonBlankStr(meta.shippingId || meta.cpCode || body.shippingId || body.shipping_id || body.cpCode)
    let shippingName = nonBlankStr(meta.shippingName || body.shippingName || body.shipping_name || '')
    if (!shippingName && body.carrier && body.carrier !== '快递') shippingName = nonBlankStr(body.carrier)
    let orderSn = nonBlankStr(meta.orderSn || body.orderSn || body.order_sn)
    const sourceType = nonBlankStr(meta.sourceType || body.sourceType || body.source_type || '6') || '6'
    const statusDescHint = nonBlankStr(body.statusText || body.status_type_desc || '')

    if (!shippingId || !shippingName || !orderSn) {
      try {
        const env = await this._postBusiness(cred, API_TRACKING_SEARCH, { tracking_number: no }, { isList: true })
        const r0 = Array.isArray(env?.result) ? env.result[0] : env?.result
        const r = isObj(r0) ? (isObj(r0.shipping_info) ? { ...r0, ...r0.shipping_info } : r0) : {}
        if (!shippingId) shippingId = nonBlankStr(r.shipping_id)
        if (!shippingName) shippingName = nonBlankStr(r.shipping_name)
        if (!orderSn) {
          const jump = nonBlankStr(r.jump_url)
          const m = /order_sn=([^&]+)/.exec(jump)
          if (m) { try { orderSn = decodeURIComponent(m[1]) } catch { orderSn = m[1] } }
        }
      } catch (err) {
        if (isNeedLogin(err)) throw err
      }
    }

    let shipping = null
    const mainEnv = await this._getMainSiteTrack(cred, no, shippingId, sourceType)
    if (isObj(mainEnv?.shipping)) shipping = mainEnv.shipping

    if (!shipping) {
      try {
        const env = await this._postBusiness(cred, API_SHIPPING_TRACK, {
          order_sn: orderSn,
          shipping_id: shippingId,
          shipping_name: shippingName,
          tracking_number: no,
          source_type: sourceType,
          entry_source: 9,
          partial_shipment_period: '',
        })
        if (isObj(env?.shipping)) shipping = env.shipping
      } catch (err) {
        if (isNeedLogin(err)) throw err
      }
    }

    const rawTraces = Array.isArray(shipping?.traces) ? shipping.traces : []
    const tracks = rawTraces.filter(isObj).map(trace => ({
      opName: nonBlankStr(trace.statusTag) || nonBlankStr(trace.desc) || nonBlankStr(trace.op_name) || '物流更新',
      opTime: nonBlankStr(trace.time) || nonBlankStr(trace.op_time) || nonBlankStr(trace.scan_time) || '',
      description: nonBlankStr(trace.info) || nonBlankStr(trace.description) || '',
    }))

    if (!shippingName) shippingName = nonBlankStr(shipping?.shipping_name)
    const shippingStatus = Number(shipping?.shipping_status)
    let statusDesc = statusDescHint
    if (!statusDesc) {
      if (shippingStatus === 20 || shippingStatus === 200) statusDesc = '运输中'
      else if (shippingStatus === 400 || shippingStatus === 40) statusDesc = '待取件'
      else if (shippingStatus === 500 || shippingStatus === 50) statusDesc = '已签收'
      else statusDesc = ''
    }

    return {
      trackingNo: no,
      statusDesc,
      receiver: '',
      courier: shippingName || '拼多多快递',
      tracks,
    }
  }

  async fetchIdentity(pddState) {
    const cred = this._requireCred(pddState)
    const requestedAt = Date.now()
    const env = await this._postBusiness(cred, API_IDENTIFICATION_CODE, { entry_source: 'DD' })
    const parsed = parsePddIdentity(env, requestedAt)
    if (!parsed) throw new PddError('拼多多未返回有效身份码，请重新获取', 'IDENTITY_INVALID', 502)
    return {
      type: 'barcode',
      kind: 'pdd',
      label: '多多驿站出库身份码',
      content: parsed.content,
      expireAt: requestedAt + parsed.remaining,
      issuedAt: requestedAt,
    }
  }
}

export { PROXY_BASE as PDD_PROXY_BASE, WX_UA as PDD_USER_AGENT, RSA_N_HEX as PDD_RSA_N_HEX }
