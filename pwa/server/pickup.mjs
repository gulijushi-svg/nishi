// 快递取件后端协议客户端（移植自原生 Android TaobaoLoginClient / TaobaoMtopClient / TaobaoAdapter / CainiaoIdentity）
// 零运行时依赖，纯 Node.js fetch + crypto MD5。
import crypto from 'node:crypto'

const LOGIN_UA = 'Mozilla/5.0 (Linux; Android 6.0; Nexus 5 Build/MRA58N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36'
const TB_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'
const LOGIN_PAGE_URL = 'https://login.m.taobao.com/havanaone/login/login.htm?bizEntrance=taobao_h5&bizName=taobao&loginFrom=wap_tb'
const SEND_SMS_URL = 'https://login.m.taobao.com/havanaone/loginLegacy/sms/sendSms.do?bizEntrance=taobao_h5&bizName=taobao'
const LOGIN_URL = 'https://login.m.taobao.com/havanaone/loginLegacy/sms/login.do?bizEntrance=taobao_h5&bizName=taobao'
const MTOP_GATEWAY = 'https://h5api.m.taobao.com/h5/'
const MTOP_REFERER = 'https://pages-fast.m.taobao.com/'
const H5_REFERER = 'https://h5.m.taobao.com/'
const APP_KEY = '12574478'
const STATION_TYPES = ['XY', 'YZ', 'XN']
const PKG_LIST_KEYS = ['packageList', 'packages', 'pkgList', 'waybillList', 'cabinetPackages', 'packageDTOList', 'mailNoList', 'list']
const LOGIN_CHECK_RE = /https:\/\/passport\.taobao\.com\/iv\/[^"'\s]+havana_iv_token=[A-Za-z0-9\-_]+/
const TB_ACTIONABLE_ERROR_RE = /过期|请重新登录|身份验证|绑定手机|暂无档案|确认授权|授权|过于频繁|限流/
const TB_PARSE_FAILED_RE = /淘宝暂未返回可用数据|淘宝响应格式异常|平台暂未返回可用数据/

// Android TaobaoAdapter swallows only ParseFailed (unsupported station type / non-business parse failure).
// NeedRelogin, NeedActivate, RateLimited and NetworkError always propagate.
function isTaobaoParseFailure(err) {
  if (err?.name === 'ParseFailed' || err?.code === 'PARSE_FAILED' || err?.isParseFailed === true) return true
  const msg = err?.message || ''
  if (TB_ACTIONABLE_ERROR_RE.test(msg)) return false
  return TB_PARSE_FAILED_RE.test(msg) || /站点类型/.test(msg)
}

const ALLOWED_TAOBAO_HOSTS = new Set([
  'login.m.taobao.com',
  'passport.taobao.com',
  'h5api.m.taobao.com',
  'h5.m.taobao.com',
  'm.taobao.com',
  'pages-fast.m.taobao.com',
])

const CARRIER_CODE_MAP = {
  ZTO: '中通快递',
  YTO: '圆通速递',
  STO: '申通快递',
  YUNDA: '韵达快递',
  YD: '韵达快递',
  SF: '顺丰速运',
  JT: '极兔速递',
  JITU: '极兔速递',
  JD: '京东物流',
  EMS: 'EMS',
  POSTB: '中国邮政',
  CP: '中国邮政',
  DBKD: '德邦快递',
  DBL: '德邦快递',
  BEST: '百世快递',
  HTKY: '百世快递',
  CAINIAO: '菜鸟速递',
  TTKDEX: '天天快递',
}

function md5Hex(text) {
  return crypto.createHash('md5').update(String(text), 'utf8').digest('hex')
}

function extractSetCookies(res) {
  if (typeof res.headers?.getSetCookie === 'function') return res.headers.getSetCookie()
  const raw = res.headers?.get?.('set-cookie')
  return raw ? raw.split(/,(?=\s*[A-Za-z0-9_-]+=)/) : []
}

function isAllowedTaobaoUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    if (u.protocol !== 'https:') return false
    const host = u.hostname.toLowerCase()
    return ALLOWED_TAOBAO_HOSTS.has(host) || host.endsWith('.taobao.com') || host.endsWith('.tmall.com')
  } catch {
    return false
  }
}

export class TaobaoCookieStore {
  constructor(initial = {}) {
    this.map = { ...initial }
  }

  store(setCookies = []) {
    for (const line of setCookies) {
      const pair = String(line || '').split(';')[0].trim()
      const eq = pair.indexOf('=')
      if (eq <= 0) continue
      const k = pair.slice(0, eq).trim()
      const v = pair.slice(eq + 1)
      if (!k) continue
      if (v === 'deleted' || !v) delete this.map[k]
      else this.map[k] = v
    }
    return this
  }

  mergeHeader(header = '') {
    for (const seg of String(header || '').split(';')) {
      const eq = seg.indexOf('=')
      if (eq <= 0) continue
      const k = seg.slice(0, eq).trim()
      const v = seg.slice(eq + 1).trim()
      if (k && v) this.map[k] = v
    }
    return this
  }

  get(name) {
    return this.map[name] || ''
  }

  set(name, val) {
    if (val) this.map[name] = val
  }

  header() {
    return Object.entries(this.map).map(([k, v]) => `${k}=${v}`).join('; ')
  }

  toJSON() {
    return { ...this.map }
  }
}

function isValidWaybill(no) {
  const u = String(no || '').trim().toUpperCase()
  return /^[A-Z0-9]{6,24}$/.test(u)
    && u.replace(/\D/g, '').length >= 6
    && !/^(?:86)?1[3-9]\d{9}$/.test(u)
}

function usablePickupCode(code) {
  const s = String(code || '').trim()
  return s.length >= 3 && s.length <= 16
    && /\d/.test(s)
    && /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(s)
    && !/[Xx]{2,}/.test(s)
    && !/^\d{9,}$/.test(s)
}

function parseCnTime(raw) {
  const s = String(raw || '').trim()
  if (!s) return 0
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(s)
  if (!m) return 0
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 8, +m[5], +m[6])
}

function carrierLabel(code) {
  const u = String(code || '').trim().toUpperCase()
  return CARRIER_CODE_MAP[u] || (u ? `${u}快递` : '菜鸟驿站')
}

function parseSmsReply(body) {
  let root
  try { root = JSON.parse(body) } catch { throw new Error('无法识别淘宝登录响应，请稍后重试') }
  if (!root || typeof root !== 'object') throw new Error('无法识别淘宝登录响应')
  const records = [root]
  for (const k of ['content', 'data']) {
    if (root[k] && typeof root[k] === 'object') {
      records.push(root[k])
      if (root[k].data && typeof root[k].data === 'object') records.push(root[k].data)
    }
  }
  const field = key => {
    for (const r of records) {
      const v = r[key]
      if (typeof v === 'string' && v.trim()) return v.trim()
    }
    return ''
  }
  const checkError = () => {
    const msg = field('titleMsg') || field('errorMsg') || field('message')
    const failed = records.some(r => String(r.hasError) === 'true' || String(r.success) === 'false')
      || ['fail', 'error'].includes(field('loginResult'))
      || Boolean(field('errorMsg'))
      || (Boolean(field('titleMsg')) && field('loginResult') !== 'success' && !field('redirectUrl'))
    if (!failed) return
    if (/安全验证|安全校验|人机验证|滑块|风险/.test(msg)) {
      const err = new Error('淘宝要求安全验证，请稍后再试或粘贴已登录的淘宝 Cookie')
      err.code = 'RISK_CHECK'
      throw err
    }
    if (/频繁|次数|上限/.test(msg)) throw new Error('淘宝限制了请求次数，请稍后再试')
    if (/过期|失效/.test(msg)) throw new Error('短信验证码已过期，请重新获取')
    if (/校验码|验证码/.test(msg)) throw new Error('验证码未通过，请核对最近收到的 4 位短信码')
    throw new Error('短信登录未完成授权，请稍后重试')
  }
  return { field, checkError }
}

function objectOf(val) {
  if (!val) return null
  if (typeof val === 'object' && !Array.isArray(val)) return val
  if (typeof val === 'string' && val.length <= 32768) {
    try {
      const p = JSON.parse(val)
      return p && typeof p === 'object' && !Array.isArray(p) ? p : null
    } catch { return null }
  }
  return null
}

function truthyFlag(obj, key) {
  const v = obj?.[key]
  return v === true || v === 1 || String(v).trim().toLowerCase() === 'true' || String(v).trim() === '1'
}

function falsyFlag(obj, key) {
  const v = obj?.[key]
  return v === false || v === 0 || String(v).trim().toLowerCase() === 'false' || String(v).trim() === '0'
}

function missingProfileText(val) {
  const s = String(val || '')
  return /waybill-5026/i.test(s) || s.includes('手淘用户不存在')
}

function checkCainiaoAccess(response) {
  const outer = objectOf(response?.data)
  const data = objectOf(outer?.data)
  const model = objectOf((data || outer)?.model)
  const records = [response, outer, data, model].filter(Boolean)
  if (records.some(r => truthyFlag(r, 'needLogin'))) throw new Error('淘宝登录态已过期，请重新登录')
  if (records.some(r => truthyFlag(r, 'needBindPhone'))) throw new Error('请在淘宝/菜鸟官方页面绑定手机号后再试')
  if (records.some(r => truthyFlag(r, 'needVerify'))) throw new Error('请在淘宝/菜鸟官方页面完成身份验证')
  if (records.some(r => ['errorCode', 'code', 'errorMsg', 'errorMessage', 'message'].some(k => missingProfileText(r[k])))) {
    throw new Error('菜鸟驿站暂无档案，请先在淘宝或菜鸟打开一次驿站页')
  }
  if (records.some(r => truthyFlag(r, 'needAuth'))) throw new Error('请在淘宝/菜鸟官方页面确认授权')
  if (records.some(r => falsyFlag(r, 'success') || falsyFlag(r, 'isSuccess'))) {
    throw new Error('平台暂未返回可用数据，请稍后重试')
  }
  return { outer, data, model }
}

function parseMultiAccounts(html) {
  const out = []
  const re = /\{[^{}]*(?:\{[^{}]*\})?[^{}]*\}/g
  let m
  while ((m = re.exec(html)) !== null) {
    const chunk = m[0]
    if (!chunk.includes('"uniqId"')) continue
    const pick = k => {
      const mm = new RegExp(`"${k}"\\s*:\\s*"([^"]*)"`).exec(chunk)
      return mm ? mm[1].replace(/\\\//g, '/') : ''
    }
    const uniqId = pick('uniqId')
    if (!uniqId) continue
    out.push({
      uniqId,
      nick: pick('taobaoNick') || '淘宝账号',
      avatarUrl: pick('imageUrl'),
      mostFrequent: /"isMostFrequently"\s*:\s*true/.test(chunk),
      lastActiveTime: pick('lastActiveTime'),
    })
  }
  const retM = /"returnUrl"\s*:\s*"([^"]+)"/.exec(html)
  const returnUrl = retM ? retM[1].replace(/\\\//g, '/') : ''
  return { accounts: out, returnUrl }
}

function decodeTrackNick(raw = '') {
  if (!raw) return ''
  try {
    return decodeURIComponent(raw.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))))
  } catch {
    return raw
  }
}

export class TaobaoPickupClient {
  constructor(fetchImpl = fetch) {
    this.fetchImpl = fetchImpl
  }

  commonFields(csrf, cookies) {
    return {
      isIframe: 'false',
      banThirdPartyCookie: 'false',
      documentReferer: '',
      defaultView: 'sms',
      ua: '',
      umidGetStatusVal: '',
      screenPixel: '399x683',
      navlanguage: 'zh-CN',
      navUserAgent: LOGIN_UA,
      navPlatform: 'Linux armv8l',
      hitRSA2048Gray: 'true',
      bizEntrance: 'taobao_h5',
      bizName: 'taobao',
      _csrf: csrf,
      lang: 'zh_CN',
      umidToken: '',
      umidTag: 'NOT_INIT',
      weiBoMpBridge: '',
      jsVersion: '0.10.37',
      deviceId: cookies.get('cna') || '',
      pageTraceId: `215046e1${Date.now()}a324ad`,
    }
  }

  async httpGet(url, cookieHeader, referer, ua = TB_UA, redirect = 'manual') {
    if (!isAllowedTaobaoUrl(url)) throw new Error('淘宝请求地址不受支持')
    const headers = { 'User-Agent': ua, Referer: referer }
    if (cookieHeader) headers.Cookie = cookieHeader
    const res = await this.fetchImpl(url, {
      method: 'GET',
      headers,
      redirect,
      signal: AbortSignal.timeout(15000),
    })
    return {
      status: res.status,
      body: await res.text(),
      setCookies: extractSetCookies(res),
      location: res.headers.get('location') || '',
    }
  }

  async httpPostForm(url, fields, cookieHeader, referer, origin, ua = LOGIN_UA) {
    if (!isAllowedTaobaoUrl(url)) throw new Error('淘宝登录地址不受支持')
    const body = new URLSearchParams(fields).toString()
    const headers = {
      'User-Agent': ua,
      Referer: referer,
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    }
    if (origin) headers.Origin = origin
    if (cookieHeader) headers.Cookie = cookieHeader
    const res = await this.fetchImpl(url, {
      method: 'POST',
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    })
    return {
      status: res.status,
      body: await res.text(),
      setCookies: extractSetCookies(res),
      location: res.headers.get('location') || '',
    }
  }

  async startSmsLogin(phone) {
    const mobile = String(phone || '').trim()
    if (!/^1\d{10}$/.test(mobile)) throw new Error('请输入 11 位中国大陆手机号')
    const cookies = new TaobaoCookieStore()
    const page = await this.httpGet(LOGIN_PAGE_URL, '', LOGIN_PAGE_URL, LOGIN_UA, 'follow')
    cookies.store(page.setCookies)
    if (page.status < 200 || page.status >= 300) throw new Error(`淘宝登录页暂时不可用（HTTP ${page.status}）`)
    const csrf = (/"csrfId":"([0-9a-f]+)"/.exec(page.body)?.[1])
      || (/_csrf["'=:\s]+([0-9a-f]{32})/.exec(page.body)?.[1])
      || ''
    if (!csrf) throw new Error('未能初始化淘宝登录令牌，请稍后重试')

    const smsResp = await this.httpPostForm(
      SEND_SMS_URL,
      {
        ...this.commonFields(csrf, cookies),
        phoneCode: '86',
        loginId: mobile,
        loginId2: '',
        countryCode: 'CN',
        codeLength: '4',
      },
      cookies.header(),
      LOGIN_PAGE_URL,
      'https://login.m.taobao.com',
      LOGIN_UA,
    )
    cookies.store(smsResp.setCookies)
    if (smsResp.status === 429) throw new Error('淘宝限制了请求次数，请稍后再试')
    if (smsResp.status < 200 || smsResp.status >= 300) throw new Error(`发送验证码失败（HTTP ${smsResp.status}）`)

    const reply = parseSmsReply(smsResp.body)
    reply.checkError()
    const smsToken = reply.field('smsToken')
    if (!smsToken) throw new Error('无法识别淘宝短信响应，请稍后重试')

    return {
      phone: mobile,
      csrf,
      smsToken,
      cookies: cookies.toJSON(),
      selectReturnUrl: '',
      pendingAccounts: [],
      createdAt: Date.now(),
    }
  }

  async followLoginPages(startUrl, cookies) {
    let url = startUrl
    const visited = new Set()
    for (let i = 0; i < 6; i++) {
      if (visited.has(url)) return { risk: true, url }
      visited.add(url)
      if (!isAllowedTaobaoUrl(url)) return { risk: true, url }
      if (url.split('?')[0].includes('/iv/verify_modes')) return { risk: true, url }
      const resp = await this.httpGet(url, cookies.header(), LOGIN_PAGE_URL, LOGIN_UA, 'manual')
      cookies.store(resp.setCookies)
      if (resp.status >= 300 && resp.status < 400) {
        if (!resp.location) throw new Error('短信登录未完成授权')
        url = new URL(resp.location, url).toString()
        continue
      }
      if (resp.status < 200 || resp.status >= 300) return { risk: true, url }
      if (resp.body.includes('window.ivModel') || resp.body.includes('list_strategy_tpl') || resp.body.includes('/iv/verify_modes')) {
        return { risk: true, url }
      }
      const nextIv = LOGIN_CHECK_RE.exec(resp.body)?.[0]
      if (!nextIv) return { risk: false }
      url = new URL(nextIv, url).toString()
    }
    return { risk: true, url }
  }

  buildCred(cookies, phone = '') {
    const cookie2 = cookies.get('cookie2')
    const unb = cookies.get('unb')
    if (!cookie2 || !unb) throw new Error('本次登录未获取完整会话，请重新验证')
    return {
      cookieHeader: cookies.header(),
      unb,
      mh5Tk: cookies.get('_m_h5_tk') || '',
      tracknick: decodeTrackNick(cookies.get('tracknick') || ''),
      mobile: phone || cookies.get('mobile') || '',
      capturedAt: Date.now(),
    }
  }

  async completeSmsLogin(pending, smsCode) {
    if (!pending?.smsToken || !pending?.csrf) throw new Error('本次登录已过期，请重新获取验证码')
    const code = String(smsCode || '').trim()
    if (!/^\d{4}$/.test(code)) throw new Error('请输入收到的 4 位数字验证码')
    const cookies = new TaobaoCookieStore(pending.cookies || {})
    const resp = await this.httpPostForm(
      LOGIN_URL,
      {
        ...this.commonFields(pending.csrf, cookies),
        loginId: pending.phone,
        loginId2: '',
        phoneCode: '86',
        countryCode: 'CN',
        smsCode: code,
        smsToken: pending.smsToken,
        keepLogin: 'false',
        contextToken: '',
      },
      cookies.header(),
      LOGIN_PAGE_URL,
      'https://login.m.taobao.com',
      LOGIN_UA,
    )
    cookies.store(resp.setCookies)
    if (resp.status === 429) throw new Error('淘宝限制了请求次数，请稍后再试')

    let nextUrl = ''
    if (resp.status >= 300 && resp.status < 400) {
      nextUrl = resp.location
      if (!nextUrl) throw new Error('短信登录未完成授权')
    } else if (resp.status >= 200 && resp.status < 300) {
      const reply = parseSmsReply(resp.body)
      reply.checkError()
      nextUrl = reply.field('redirectUrl')
      if (!nextUrl && reply.field('loginResult') !== 'success' && reply.field('hasError') !== 'false' && reply.field('success') !== 'true') {
        throw new Error('无法识别淘宝登录响应')
      }
    } else {
      throw new Error(`淘宝登录接口异常（HTTP ${resp.status}）`)
    }

    if (nextUrl) {
      const resolved = new URL(nextUrl, LOGIN_URL).toString()
      if (!isAllowedTaobaoUrl(resolved)) {
        return { status: 'risk', message: '淘宝触发安全验证，可在下方粘贴官方 Cookie 或稍后重试' }
      }
      if (resolved.split('?')[0].endsWith('/multiAccountSelect.htm')) {
        const page = await this.httpGet(resolved, cookies.header(), LOGIN_PAGE_URL, LOGIN_UA, 'follow')
        cookies.store(page.setCookies)
        const parsed = parseMultiAccounts(page.body)
        if (!parsed.accounts.length || !parsed.returnUrl) {
          return { status: 'risk', message: '该手机号绑定了多个淘宝账号，未能读取账号列表，请稍后重试' }
        }
        return {
          status: 'select',
          accounts: parsed.accounts,
          pending: {
            ...pending,
            cookies: cookies.toJSON(),
            selectReturnUrl: parsed.returnUrl,
            pendingAccounts: parsed.accounts,
          },
        }
      }
      const followed = await this.followLoginPages(resolved, cookies)
      if (followed.risk) {
        return { status: 'risk', message: '淘宝触发安全风控验证，建议稍后再试或使用 Cookie 导入' }
      }
    }

    const cred = this.buildCred(cookies, pending.phone)
    await this.checkAlive(cred)
    return { status: 'done', cred }
  }

  async selectAccount(pending, uniqId) {
    const id = String(uniqId || '').trim()
    if (!pending?.selectReturnUrl || !pending.pendingAccounts?.some(a => a.uniqId === id)) {
      throw new Error('账号选择会话已过期，请重新发送验证码')
    }
    const cookies = new TaobaoCookieStore(pending.cookies || {})
    const resolved = new URL(pending.selectReturnUrl, LOGIN_PAGE_URL)
    resolved.searchParams.set('uniqId', id)
    const followed = await this.followLoginPages(resolved.toString(), cookies)
    if (followed.risk) {
      return { status: 'risk', message: '淘宝触发安全风控验证，建议稍后再试或使用 Cookie 导入' }
    }
    const cred = this.buildCred(cookies, pending.phone)
    await this.checkAlive(cred)
    return { status: 'done', cred }
  }

  async verifyImportedCookie(rawCookie) {
    const cleaned = String(rawCookie || '').trim().replace(/^cookie\s*:\s*/i, '')
    if (!cleaned || cleaned.length > 16384 || /[\r\n\0]/.test(cleaned)) {
      throw new Error('Cookie 格式不正确')
    }
    const cookies = new TaobaoCookieStore().mergeHeader(cleaned)
    if (!cookies.get('cookie2') || !cookies.get('unb')) {
      throw new Error('Cookie 缺少必要登录字段（cookie2 / unb）')
    }
    const cred = this.buildCred(cookies, '')
    await this.checkAlive(cred)
    return cred
  }

  async mtopRequest(cred, api, version, dataObj, referer = MTOP_REFERER) {
    const dataStr = typeof dataObj === 'string' ? dataObj : JSON.stringify(dataObj || {})
    let retried = false
    while (true) {
      const store = new TaobaoCookieStore().mergeHeader(cred.cookieHeader || '')
      const curTk = cred.mh5Tk || store.get('_m_h5_tk') || ''
      const token = curTk.split('_')[0] || ''
      const t = String(Date.now())
      const sign = md5Hex(`${token}&${t}&${APP_KEY}&${dataStr}`)
      const qs = new URLSearchParams({
        jsv: '2.7.4',
        appKey: APP_KEY,
        t,
        sign,
        api,
        v: version,
        needLogin: 'true',
        type: 'originaljson',
        dataType: 'json',
        data: dataStr,
      })
      const url = `${MTOP_GATEWAY}${api.toLowerCase()}/${version.toLowerCase()}/?${qs.toString()}`
      const resp = await this.httpGet(url, store.header(), referer, TB_UA, 'manual')
      if (resp.status === 429) throw new Error('淘宝接口限流，请稍后再试')
      if (resp.status < 200 || resp.status >= 300) throw new Error(`淘宝网关异常（HTTP ${resp.status}）`)

      store.store(resp.setCookies)
      const freshTk = store.get('_m_h5_tk')
      if (freshTk) {
        cred.mh5Tk = freshTk
        cred.cookieHeader = store.header()
      }

      let json
      try { json = JSON.parse(resp.body) } catch { throw new Error('淘宝响应格式异常') }
      const ret = Array.isArray(json?.ret) ? String(json.ret[0] || '') : ''
      if (ret.startsWith('SUCCESS')) return json
      if (/TOKEN_EMPTY|TOKEN_EXPIRED|TOKEN_EXOIRED/.test(ret)) {
        if (retried) throw new Error('淘宝登录态已过期，请重新登录')
        retried = true
        if (!freshTk) cred.mh5Tk = ''
        continue
      }
      if (ret.includes('SESSION_EXPIRED')) throw new Error('淘宝登录态已过期，请重新登录')
      if (ret.includes('LIMIT')) throw new Error('请求过于频繁，请稍后再试')
      if (missingProfileText(ret)) throw new Error('菜鸟驿站暂无档案，请先在淘宝或菜鸟打开一次驿站页')
      throw new Error('淘宝暂未返回可用数据，请稍后重试')
    }
  }

  async checkAlive(cred) {
    const json = await this.mtopRequest(cred, 'mtop.cainiao.pickup.search.getTimeStamp', '1.0', {})
    checkCainiaoAccess(json)
    return true
  }

  async fetchTaobaoIdentity(cred) {
    const requestedAt = Date.now()
    const json = await this.mtopRequest(cred, 'mtop.cainiao.pickup.identity.getIdentityMessage', '1.0', {})
    const { data } = checkCainiaoAccess(json)
    const value = typeof data?.identityCode === 'string' ? data.identityCode.trim() : ''
    if (value.length < 6 || value.length > 512 || /[^!-~]|\*/.test(value)) {
      throw new Error('未获取到有效的淘宝取件身份码')
    }
    return {
      kind: 'taobao',
      label: '淘宝取件身份码',
      type: 'qr',
      content: value,
      expireAt: requestedAt + 180_000,
    }
  }

  async fetchCainiaoOutbound(cred) {
    const requestedAt = Date.now()
    const json = await this.mtopRequest(
      cred,
      'mtop.cainiao.nbpickup.identitycode.get',
      '1.0',
      { appName: 'GUOGUO', verifyVersion: 'V2' },
      H5_REFERER,
    )
    const { model } = checkCainiaoAccess(json)
    if (!model) throw new Error('菜鸟驿站暂未返回出库码')
    const code = typeof model.identityCode === 'string' ? model.identityCode.trim() : ''
    const rawTtl = model.expireTime
    const ttlText = (typeof rawTtl === 'string' || typeof rawTtl === 'number') ? String(rawTtl).trim() : ''
    const sec = /^\+\d+$/.test(ttlText) ? Number(ttlText.slice(1)) : (/^\d+$/.test(ttlText) ? Number(ttlText) : NaN)
    const validTtl = Number.isSafeInteger(sec) && sec >= 1 && sec <= 86400
    const uncertain = ['certificated', 'weakCertificated', 'xnCertificated'].every(key => falsyFlag(model, key))
    if (uncertain && (!validTtl || !/^[A-Z]{2}[A-Za-z0-9]{8,62}$/.test(code))) {
      throw new Error('泥石暂时无法确认认证状态，请在菜鸟网页查看出库码（网页已出码时可直接使用，无需重复绑定）')
    }
    if (!validTtl || !/^[A-Za-z0-9_-]{6,80}$/.test(code) || !/\d/.test(code)) {
      throw new Error('菜鸟出库码暂不可用，请在菜鸟官方页面确认')
    }
    return {
      kind: 'cainiao',
      label: '菜鸟驿站出库码',
      type: 'barcode',
      content: code,
      expireAt: requestedAt + sec * 1000,
    }
  }

  mapStationItem(pkg, stationName, stationAddress) {
    const no = String(pkg?.waybillNo || '').trim().toUpperCase()
    if (!isValidWaybill(no)) return null
    const st = String(pkg?.status ?? '')
    const picked = (st && st !== '3')
      || (pkg?.signTime && String(pkg.signTime) !== '0')
      || ['true', '1'].includes(String(pkg?.pickedWaybill))
    const rawCode = String(pkg?.pickupCode || '').trim()
    const code = (!picked && usablePickupCode(rawCode) && rawCode.toLowerCase() !== no.toLowerCase()) ? rawCode : ''
    const cp = String(pkg?.upCpCode || pkg?.cpCode || '').trim()
    return {
      id: `tb:${no}`,
      source: 'taobao',
      trackingNo: no,
      code,
      station: String(pkg?.stationName || stationName || '菜鸟驿站').trim(),
      stationAddress: String(pkg?.stationAddress || stationAddress || '').trim(),
      carrier: carrierLabel(cp),
      status: picked ? '已签收' : '待取件',
      receivedAt: parseCnTime(pkg?.collectionTime) || Date.now(),
      rawMeta: {
        stationId: String(pkg?.stationId || ''),
        stationType: String(pkg?.stationType || 'YZ'),
        cpCode: cp,
      },
    }
  }

  mergeItem(a, b) {
    const main = a.code ? a : b
    const other = main === a ? b : a
    const picked = a.status === '已签收' || b.status === '已签收'
    return {
      ...main,
      code: picked ? '' : (main.code || other.code),
      station: main.station || other.station,
      stationAddress: main.stationAddress || other.stationAddress,
      carrier: main.carrier !== '菜鸟驿站' ? main.carrier : other.carrier,
      status: picked ? '已签收' : '待取件',
      receivedAt: Math.min(a.receivedAt || Date.now(), b.receivedAt || Date.now()),
      rawMeta: main.rawMeta?.stationId ? main.rawMeta : other.rawMeta,
    }
  }

  async fetchStationPage(cred, stationType, pageNo) {
    const json = await this.mtopRequest(
      cred,
      'mtop.cainiao.pickup.search.queryMultiStationPackages',
      '1.0',
      { stationType, pageNo, pageSize: 20 },
    )
    checkCainiaoAccess(json)
    const assemble = json?.data?.data?.stationPackageAssembleList
    if (!Array.isArray(assemble)) return []
    const out = []
    for (const st of assemble) {
      if (!st || typeof st !== 'object') continue
      const meta = st.stationMessageDTO || {}
      const stationName = meta.stationName || meta.name || st.stationName || '菜鸟驿站'
      const stationAddress = meta.stationAddress || meta.address || ''
      let pkgs = []
      if (Array.isArray(st.groupList)) {
        for (const g of st.groupList) {
          if (Array.isArray(g?.certainPickupWaybillList)) pkgs.push(...g.certainPickupWaybillList)
        }
      } else {
        for (const k of PKG_LIST_KEYS) {
          if (Array.isArray(st[k]) && st[k].length) { pkgs = st[k]; break }
        }
      }
      for (const pkg of pkgs) {
        const mapped = this.mapStationItem(pkg, stationName, stationAddress)
        if (mapped) out.push(mapped)
      }
    }
    return out
  }

  async fetchPackages(cred) {
    const byNo = new Map()
    let lastErr = null
    for (const stType of STATION_TYPES) {
      try {
        for (let page = 1; page <= 3; page++) {
          const batch = await this.fetchStationPage(cred, stType, page)
          let added = false
          for (const item of batch) {
            const prev = byNo.get(item.trackingNo)
            if (!prev) { byNo.set(item.trackingNo, item); added = true }
            else byNo.set(item.trackingNo, this.mergeItem(prev, item))
          }
          if (!batch.length || !added) break
        }
      } catch (err) {
        if (/过期|请重新登录|绑定手机|身份验证|暂无档案|限流/.test(err?.message || '')) throw err
        lastErr = err
      }
    }
    if (!byNo.size && lastErr) throw lastErr
    return [...byNo.values()].sort((a, b) => {
      if (a.status !== b.status) return a.status === '待取件' ? -1 : 1
      return (b.receivedAt || 0) - (a.receivedAt || 0)
    })
  }

  async findInStationList(cred, no, stationTypes, { rethrowAuth = false } = {}) {
    let fallback = null
    for (const stType of stationTypes) {
      const seen = new Set()
      try {
        for (let page = 1; page <= 5; page++) {
          const batch = await this.fetchStationPage(cred, stType, page)
          if (!batch.length) break
          let addedNew = false
          for (const item of batch) {
            if (!seen.has(item.trackingNo)) { seen.add(item.trackingNo); addedNew = true }
          }
          const hits = batch.filter(it => it.trackingNo === no)
          let hit = null
          for (const h of hits) hit = hit ? this.mergeItem(hit, h) : h
          if (hit) {
            if (hit.status === '已签收' || hit.code) return hit
            fallback = fallback || hit
            break
          }
          if (!addedNew) break
        }
      } catch (err) {
        // Swallow only ParseFailed-equivalent / unsupported station-type errors (Android parity).
        // rethrowAuth is retained for call-site compatibility; auth/rate-limit errors always propagate.
        if (!isTaobaoParseFailure(err)) throw err
        continue
      }
    }
    return fallback
  }

  // Lookup waybill via multiOneSearch; fall back to station lists when search misses
  // the parcel or returns a code-less / masked 待取件 hit (Android lookupWaybill parity).
  async searchWaybill(cred, rawNo) {
    const no = String(rawNo || '').trim().toUpperCase()
    if (!isValidWaybill(no)) throw new Error('请输入完整的快递运单号（6–24 位字母数字）')
    let match = null
    let rawStationType = ''
    try {
      const ts = Date.now()
      const rand = crypto.randomBytes(6).toString('hex')
      const json = await this.mtopRequest(
        cred,
        'mtop.cainiao.pickup.search.multiOneSearch',
        '1.0',
        {
          searchValue: no,
          stationType: 'XN',
          source: 'DEFAULT',
          traceId: `${ts}-${rand}`,
          stationCode: 'POINT_0',
          searchKey: `ST_${ts}_POINT_0_${Math.floor(Math.random() * 1000)}`,
        },
      )
      checkCainiaoAccess(json)
      const resps = json?.data?.data?.pkgResultResps
      if (Array.isArray(resps)) {
        for (const st of resps) {
          const name = st?.stationName || '菜鸟驿站'
          const addr = st?.stationAddress || ''
          for (const pkg of (st?.certainPickupWaybillList || [])) {
            if (String(pkg?.waybillNo || '').trim().toUpperCase() !== no) continue
            const pkgSt = String(pkg?.stationType || '').trim()
            if (!rawStationType && STATION_TYPES.includes(pkgSt)) rawStationType = pkgSt
            const item = this.mapStationItem(pkg, name, addr)
            if (item) match = match ? this.mergeItem(match, item) : item
          }
        }
      }
    } catch (err) {
      // Android lookupWaybill catches ParseFailed from multiOneSearch and falls back to station lists.
      // NetworkError (non-ParseFailed) and auth/activation/rate-limit errors must not be swallowed as ParseFailed.
      if (!isTaobaoParseFailure(err)) throw err
    }
    if (!match) {
      const listHit = await this.findInStationList(cred, no, STATION_TYPES, { rethrowAuth: true })
      return listHit || null
    }
    if (match.status === '待取件' && !match.code) {
      let listHit = null
      try {
        listHit = await this.findInStationList(cred, no, rawStationType ? [rawStationType] : STATION_TYPES)
      } catch (err) {
        // Actionable auth/bind/profile/rate-limit errors surface instead of returning a misleading codeless card.
        if (TB_ACTIONABLE_ERROR_RE.test(err?.message || '')) throw err
      }
      return listHit ? this.mergeItem(match, listHit) : match
    }
    return match
  }

  async fetchDetail(cred, { trackingNo, stationId, stationType = 'YZ', cpCode }) {
    const no = String(trackingNo || '').trim().toUpperCase()
    if (!isValidWaybill(no) || !stationId || !cpCode) {
      throw new Error('该包裹缺少站点元数据，暂无法拉取详细轨迹')
    }
    const json = await this.mtopRequest(
      cred,
      'mtop.cainiao.pickup.query.logicdetail',
      '1.0',
      { stationId: String(stationId), stationType: String(stationType || 'YZ'), mailNo: no, cpCode: String(cpCode), bizVersion: '3.6' },
    )
    checkCainiaoAccess(json)
    const inner = json?.data?.data || {}
    const basic = inner.pkgBasicInfo || {}
    const tracks = Array.isArray(inner.pkgLogicDetailList)
      ? inner.pkgLogicDetailList.map(n => ({
        opName: String(n?.currentStatus || ''),
        opTime: String(n?.timeNode || ''),
        description: String(n?.traceDesc || ''),
      })).filter(t => t.opName || t.description)
      : []
    return {
      trackingNo: no,
      statusDesc: String(basic.pkgStatus || basic.signTimeDesc || ''),
      receiver: String(basic.name || ''),
      courier: carrierLabel(cpCode),
      tracks,
    }
  }
}
