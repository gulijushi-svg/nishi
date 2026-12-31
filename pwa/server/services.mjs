import crypto from 'node:crypto'

// 部分校园上游的阿里云 WAF 会拦截境外机房 IP（返回 text/html 405）。
// 配置 NISHI_RELAY_URL + NISHI_RELAY_SECRET 后，仅对这些上游自动经国内中转节点转发，其余请求直连。
export const RELAY_UPSTREAM_HOSTS = /* @__PURE__ */ Object.freeze([
  'xqh5.17wanxiao.com',
  'userapi.qiekj.com',
  'apis.pocketuni.net',
])

export function createServiceFetch(baseFetch = fetch, { relayUrl = '', relaySecret = '' } = {}) {
  return async (input, init = {}) => {
    const rawUrl = typeof input === 'string' ? input : input?.url || String(input)
    let host = ''
    try { host = new URL(rawUrl).hostname.toLowerCase() } catch { /* ignore */ }
    if (!relayUrl || !relaySecret || !RELAY_UPSTREAM_HOSTS.includes(host)) {
      return baseFetch(input, init)
    }
    let bodyText = ''
    if (init?.body !== undefined && init?.body !== null) {
      bodyText = typeof init.body === 'string' ? init.body : Buffer.from(init.body).toString('utf8')
    }
    const relayRes = await baseFetch(relayUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${relaySecret}`,
      },
      body: JSON.stringify({
        url: rawUrl,
        method: init?.method || 'GET',
        headers: init?.headers || {},
        bodyBase64: Buffer.from(bodyText, 'utf8').toString('base64'),
      }),
      signal: init?.signal || AbortSignal.timeout(25_000),
    })
    if (!relayRes.ok) {
      throw new Error(`国内中转节点暂时不可用（HTTP ${relayRes.status}）`)
    }
    const payload = await relayRes.json()
    const bytes = Buffer.from(String(payload.bodyBase64 || ''), 'base64')
    return new Response(bytes, {
      status: Number(payload.status) || 200,
      headers: payload.headers || { 'content-type': 'application/json' },
    })
  }
}

function isWafHtmlBlock(status, text) {
  return status === 405 && /<!doctypehtml|<html|errors\.aliyun\.com/i.test(String(text || '').slice(0, 1500))
}

const UPSTREAM_WAF_MSG = '校园服务上游暂时拦截了当前服务器线路（限制境外服务器 IP），请稍后重试'

// ==================== 1. 宿舍电费（完美校园 xqh5.17wanxiao.com） ====================

const ELEC_SCHOOL = '510'
const ELEC_BASE = 'https://xqh5.17wanxiao.com'
const ELEC_PATH = '/smartWaterAndElectricityService/SWAEEncryptServlet'
const ELEC_CMD = 'JBSWaterElecService'
const ELEC_ALT_CMD = 'OWNWaterElecService'
const ELEC_UA = 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/127.0.0.0 Mobile Safari/537.36 Wanxiao/5.8.6'

export function electricityRequestKey(timestamp, randomStr) {
  let n = 0
  for (let i = 0; i < timestamp.length; i++) {
    const c = timestamp.charCodeAt(i)
    if (c >= 48 && c <= 57) n = (10 * n + (c - 48)) % 8
  }
  const prefix = n % 2 === 1 ? timestamp.slice(0, 6) : timestamp.slice(Math.max(0, timestamp.length - 6))
  return (prefix + randomStr).slice(0, 16)
}

export function electricityEncrypt(plain, key) {
  const cipher = crypto.createCipheriv('aes-128-ecb', Buffer.from(key, 'utf8'), null)
  return Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]).toString('base64')
}

export function electricityDecrypt(b64, key) {
  const decipher = crypto.createDecipheriv('aes-128-ecb', Buffer.from(key, 'utf8'), null)
  return Buffer.concat([decipher.update(Buffer.from(b64, 'base64')), decipher.final()]).toString('utf8')
}

function randomAlnum(len = 10) {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const bytes = crypto.randomBytes(len)
  let out = ''
  for (let i = 0; i < len; i++) out += chars[bytes[i] % chars.length]
  return out
}

function electricityFailed(root) {
  return String(root?.result_).toLowerCase() === 'false'
    || ['result', 'code_', 'code'].some(k => Object.hasOwn(root, k) && String(root[k]).trim() !== '0')
}

function unwrapJsonLayers(raw) {
  let cur = raw
  for (let level = 0; level < 3; level++) {
    for (let i = 0; i < 4 && typeof cur === 'string'; i++) {
      try { cur = JSON.parse(cur) } catch { return null }
    }
    if (!cur || typeof cur !== 'object') return null
    if (electricityFailed(cur) || !Object.hasOwn(cur, 'body') || !cur.body) return cur
    cur = cur.body
  }
  return null
}

export function decryptElectricityEnvelope(rawText) {
  let root
  try { root = JSON.parse(rawText) } catch { return rawText }
  const encrypted = root?.jmData || root?.encryptData
  if (!encrypted) return rawText
  const ts = String(root.timestamp ?? '')
  const rs = String(root.randomStr ?? '')
  if (!ts || !rs) return rawText
  try {
    const clear = electricityDecrypt(encrypted, electricityRequestKey(ts, rs))
    const env = JSON.parse(clear)
    if (env && !electricityFailed(env) && (env.result_ === true || env.result_ === 'true') && env.body !== undefined) {
      return typeof env.body === 'string' ? env.body : JSON.stringify(env.body)
    }
    return clear
  } catch {
    return rawText
  }
}

function electricityText(...values) {
  return values.map(v => String(v ?? '').trim()).find(s => s && s !== 'null') || ''
}

function meterNumber(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return null
  return Number.isFinite(Number(value)) ? Number(value) : null
}

function meterRank(meter) {
  const electric = electricityText(meter.businesstype, meter.businessType) === '0'
  if (electric && !electricityText(meter.devicename, meter.deviceName).includes('空调')) return 0
  return electric || /^5110[12]/.test(electricityText(meter.accode, meter.ecardacccode)) ? 1 : 2
}

function selectMeter(list) {
  if (!Array.isArray(list)) return null
  return list.filter(item => item && typeof item === 'object' && !Array.isArray(item))
    .sort((a, b) => meterRank(a) - meterRank(b))[0]
}

function parseElecRoom(obj) {
  if (!obj || typeof obj !== 'object') return null
  const roomName = electricityText(obj.roomfullname, obj.roomnum, obj.roomname, obj.roomName)
  const detail = selectMeter(obj.detaillist)
  const meter = detail || selectMeter(obj.modlist ?? obj.modList) || obj
  const remainingKwh = meterNumber(meter.odd) ?? (detail ? null : meterNumber(meter.remaining))
  const today = meterNumber(meter.todayuse) ?? (detail ? null : meterNumber(meter.todayUse))
  const usedKwh = Object.hasOwn(meter, 'use') ? meterNumber(meter.use)
    : today ?? meterNumber(meter.used) ?? 0
  if (!roomName || remainingKwh === null || usedKwh === null) return null
  return {
    roomName, remainingKwh, usedKwh,
    isPoweredOn: String(meter.status).trim() === '1',
    roomVerify: electricityText(obj.roomverify, obj.roomVerify),
  }
}

export function parseElectricityRooms(rawText) {
  const payload = unwrapJsonLayers(rawText)
  if (!payload) return { kind: 'malformed', rooms: [] }
  const message = electricityText(payload.message_, payload.message, payload.msg)
  const missing = /(?:学号|账号|帐户|账户).{0,20}(?:查不到|找不到|查无|不存在|未找到|没有|未绑定|有误|错误|无效)|(?:查不到|找不到|查无|不存在|未找到).{0,20}(?:学号|账号|帐户|账户)|(?:未查询到|没有|查询不到).{0,12}(?:房间|宿舍)/s
  const failure = { kind: missing.test(message) ? 'roomNotFound' : 'unrecognized', rooms: [] }
  if (electricityFailed(payload)) return failure
  const rows = Object.hasOwn(payload, 'roomlist') ? payload.roomlist : [payload]
  if (!Array.isArray(rows)) return failure
  if (!rows.length || (!payload.roomlist && String(payload.existflag) === '0' && !payload.detaillist && !payload.modlist)) {
    return { kind: 'notBound', rooms: [] }
  }
  const rooms = rows.map(parseElecRoom)
  return rooms.every(Boolean) ? { kind: 'success', rooms } : failure
}

function parseAreas(rawText, command) {
  const root = unwrapJsonLayers(rawText)
  if (!root || electricityFailed(root)) throw new Error('宿舍列表查询失败，请稍后重试')
  const list = Array.isArray(root) ? root
    : ['data', 'list', 'zonelist', 'buildlist', 'floorlist', 'roomnumlist', 'rows']
      .map(k => root[k]).find(Array.isArray)
  if (!list) throw new Error('宿舍列表返回格式异常')
  const out = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const idVal = ['id', 'value', 'zoneid', 'buildid', 'floorid', 'roomnum', 'room_num']
      .map(k => meterNumber(item[k])).find(Number.isSafeInteger)
    if (idVal === undefined) continue
    out.push({
      id: idVal,
      name: electricityText(item.name, item.label, item.zonename, item.buildname, item.floorname, item.roomname, item.roomfullname, idVal),
      command,
      roomVerify: electricityText(item.roomverify),
    })
  }
  return out
}

function electricityId(value) {
  if ((typeof value !== 'number' && typeof value !== 'string') ||
      !/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value))) {
    throw new Error('宿舍信息无效，请重新选择')
  }
  return Number(value)
}

function checkFunctionResult(action, data) {
  if (data?.ok !== true) return false
  if (action === 'rooms') {
    if (!Array.isArray(data.rooms)) return false
    if (data.kind === 'notBound') return data.rooms.length === 0
    return data.kind === 'success' && data.rooms.length > 0 && data.rooms.every(room =>
      typeof room?.roomName === 'string' && room.roomName.trim() &&
      Number.isFinite(room.remainingKwh) && Number.isFinite(room.usedKwh) &&
      typeof room.isPoweredOn === 'boolean')
  }
  if (action === 'bind') return typeof data.roomName === 'string' && !!data.roomName.trim()
  return Array.isArray(data.items) && data.items.every(item =>
    Number.isSafeInteger(item?.id) && typeof item.name === 'string' && item.name.trim() &&
    (item.command === undefined || item.command === ELEC_CMD || item.command === ELEC_ALT_CMD))
}

export class ElectricityClient {
  constructor(fetchImpl = fetch, {
    functionUrl = process.env.NISHI_ELEC_FUNCTION_URL || '',
    functionToken = process.env.NISHI_ELEC_FUNCTION_TOKEN || '',
  } = {}) {
    this.fetch = fetchImpl
    this.functionUrl = String(functionUrl || '').trim()
    this.functionToken = String(functionToken || '').trim()
  }

  async callFunction(action, payload) {
    const endpoint = URL.canParse(this.functionUrl) ? new URL(this.functionUrl) : null
    if (endpoint?.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.hash
        || this.functionToken.length < 32) {
      throw new Error('电费服务配置不完整，请联系管理员')
    }
    const res = await this.fetch(this.functionUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Nishi-Token': this.functionToken },
      body: JSON.stringify({ action, ...payload }),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    }).catch(() => { throw new Error('电费服务连接失败，请稍后重试') })
    const data = await res.json().catch(() => null)
    if (res.status === 401 || res.status === 403) throw new Error('电费服务认证失败，请联系管理员')
    if (!res.ok || data?.ok === false) {
      throw new Error(data?.ok === false && typeof data.error === 'string' && data.error
        ? data.error.slice(0, 120) : '电费服务暂不可用，请稍后再试')
    }
    if (!checkFunctionResult(action, data)) throw new Error('电费服务返回数据不完整，请稍后再试')
    return data
  }

  async post(method, param, account, command = ELEC_CMD) {
    if (command !== ELEC_CMD && command !== ELEC_ALT_CMD) throw new Error('无效的电费服务类型')
    const acct = /^\d{4,32}$/.test(String(account ?? '').trim()) ? String(account).trim() : '00000000'
    const timestamp = String(Date.now())
    const randomStr = randomAlnum(10)
    const fullParam = { ...param, cmd: method, account: acct, timestamp }
    const envelope = { param: JSON.stringify(fullParam), customercode: ELEC_SCHOOL, method, command }
    const key = electricityRequestKey(timestamp, randomStr)
    const encrypted = electricityEncrypt(JSON.stringify(envelope), key)
    // The live servlet now reads and returns jmData. Older native responses use encryptData.
    const body = new URLSearchParams({ jmData: encrypted, randomStr, timestamp, method }).toString()
    let res
    try {
      res = await this.fetch(ELEC_BASE + ELEC_PATH, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': ELEC_UA,
          Accept: 'application/json, text/plain, */*',
          Origin: ELEC_BASE,
          'X-Requested-With': 'com.newcapec.mobile.ncp',
          Referer: `${ELEC_BASE}/userwaterelecmini/index.html`,
        },
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(15_000),
      })
    } catch {
      throw new Error('宿舍电费服务连接失败，请稍后重试')
    }
    if (res.status === 405) {
      const maybeHtml = await res.text()
      if (isWafHtmlBlock(res.status, maybeHtml)) throw new Error(`宿舍电费服务${UPSTREAM_WAF_MSG}`)
      throw new Error('宿舍电费接口暂时不可用（HTTP 405）')
    }
    if (!res.ok) throw new Error(`宿舍电费接口暂时不可用（HTTP ${res.status}）`)
    const text = (await res.text()).trim()
    if (!text) throw new Error('宿舍电费接口返回为空')
    return decryptElectricityEnvelope(text)
  }

  async fetchRooms(account) {
    const acct = String(account ?? '').trim()
    if (!/^\d{4,32}$/.test(acct)) throw new Error('请输入有效的学号（4–32位数字）')
    if (this.functionUrl) {
      const { kind, rooms } = await this.callFunction('rooms', { account: acct })
      return { kind, rooms }
    }
    const raw = await this.post('getbindroom', { account: acct }, acct)
    const result = parseElectricityRooms(raw)
    if (result.kind === 'roomNotFound') throw new Error('未查询到该学号对应的宿舍，请核对学号或绑定房间')
    if (result.kind !== 'success' && result.kind !== 'notBound') throw new Error('宿舍电费接口返回异常，请稍后重试')
    return result
  }

  async zones(account) {
    if (this.functionUrl) return (await this.callFunction('zones', { account })).items
    return parseAreas(await this.post('getzonelist', {}, account), ELEC_CMD)
  }

  async buildings(account, zoneId) {
    zoneId = electricityId(zoneId)
    if (this.functionUrl) return (await this.callFunction('buildings', { account, zoneId })).items
    // 两套楼栋目录互相独立，并行请求使最慢路径也不超过单次上游超时。
    const results = await Promise.allSettled([ELEC_CMD, ELEC_ALT_CMD].map(async cmd =>
      parseAreas(await this.post('getbuildlist', { zoneid: zoneId }, account, cmd), cmd)))
    const seen = new Set()
    const out = []
    let lastError
    for (const result of results) {
      if (result.status === 'rejected') { lastError = result.reason; continue }
      for (const item of result.value) {
        const k = `${item.id}:${item.command}`
        if (!seen.has(k)) { seen.add(k); out.push(item) }
      }
    }
    if (!out.length && lastError) throw lastError
    return out
  }

  async floors(account, buildId, command = ELEC_CMD) {
    buildId = electricityId(buildId)
    if (this.functionUrl) return (await this.callFunction('floors', { account, buildId, command })).items
    return parseAreas(await this.post('getfloorlist', { buildid: buildId }, account, command), command)
  }

  async rooms(account, floorId, command = ELEC_CMD) {
    floorId = electricityId(floorId)
    if (this.functionUrl) return (await this.callFunction('room-list', { account, floorId, command })).items
    return parseAreas(await this.post('getroomnumlist', { floorid: floorId }, account, command), command)
  }

  async bindRoom(account, { zoneId, buildId, floorId, roomNum, command = ELEC_CMD }) {
    const acct = String(account ?? '').trim()
    if (!/^\d{4,32}$/.test(acct)) throw new Error('请输入有效的学号')
    zoneId = electricityId(zoneId)
    buildId = electricityId(buildId)
    floorId = electricityId(floorId)
    roomNum = electricityId(roomNum)
    if (this.functionUrl) {
      const { roomName } = await this.callFunction('bind', { account: acct, zoneId, buildId, floorId, roomNum, command })
      return { roomName }
    }
    const raw = await this.post('bindroom', {
      zoneid: zoneId, buildid: buildId, floorid: floorId, roomnum: roomNum,
    }, acct, command)
    const root = unwrapJsonLayers(raw)
    if (!root || root.jmData || root.encryptData || !['result', 'code_', 'code'].some(k => Object.hasOwn(root, k))) {
      throw new Error('房间绑定接口暂时不可用')
    }
    if (electricityFailed(root)) {
      throw new Error(String(root.message || root.msg || root.message_ || '绑定失败，请核对房间信息'))
    }
    return { roomName: String(root.roomfullname || '宿舍房间') }
  }
}

// ==================== 2. 校园喝水（慧生活 798 i.ilife798.com） ====================

const WATER_GATEWAY = 'https://i.ilife798.com/api/v1'
const WATER_SALT = 'AbCdEfGhIjKlMnOpQrStUvWxYz12345'

export function waterLoginSign(phone, code) {
  return crypto.createHash('md5').update(`authCode=${code}&un=${phone}${WATER_SALT}`).digest('hex')
}

export function normalizeWaterDeviceId(raw) {
  const text = String(raw ?? '').trim()
  if (!text) return ''
  let decoded = text
  try { decoded = decodeURIComponent(text) } catch { /* keep raw */ }
  const km = /(?:[?&#;,\s{]|^)["']?(?:did|deviceId|device_id|id)["']?\s*(?:=|:)\s*["']?([^&#/},\s"']+)/i.exec(decoded)
  const strong = /^\d{8,32}$/
  const flexible = v => /^[A-Za-z0-9][A-Za-z0-9_-]{5,63}$/.test(v) && /\d/.test(v)
  const markers = ['device', 'devices', 'did', 'bind', 'binding', 'q', 'qr']
  let val = null
  if (km) {
    val = km[1]
  } else if (/^(https?|ilife):\/\//i.test(decoded)) {
    try {
      const u = new URL(decoded)
      const segs = u.pathname.split('/')
        .map(s => { try { return decodeURIComponent(s) } catch { return s } })
        .map(s => s.trim())
        .filter(Boolean)
      if (segs.length) {
        const host = (u.hostname || '').toLowerCase()
        if (host === 'hnkzy.com' || host.endsWith('.hnkzy.com')) {
          val = [...segs].reverse().find(s => strong.test(s)) ?? null
        }
        if (val == null) {
          let markerIdx = -1
          for (let i = segs.length - 1; i >= 0; i--) {
            if (markers.includes(segs[i].toLowerCase())) { markerIdx = i; break }
          }
          if (markerIdx >= 0) {
            for (let i = segs.length - 1; i > markerIdx; i--) {
              if (flexible(segs[i])) { val = segs[i]; break }
            }
          }
        }
        if (val == null && strong.test(segs[segs.length - 1])) val = segs[segs.length - 1]
      }
    } catch { /* fall back to decoded */ }
  }
  return (val ?? decoded).trim().replace(/^["']|["']$/g, '').replace(/^did:/i, '').slice(0, 160).trim()
}

export class WaterSessionExpired extends Error {
  constructor(message = '喝水登录已过期，请重新登录') {
    super(message)
    this.name = 'WaterSessionExpired'
    this.sessionExpired = true
    this.httpStatus = 401
  }
}

export class WaterApiError extends Error {
  constructor(message, code, opts = {}) {
    super(message)
    this.name = 'WaterApiError'
    this.code = Number(code)
    this.httpStatus = opts.httpStatus || 400
  }
}

export const PAYMENT_FALLBACK_CODES = new Set([-82, -88, -20])
export const WATER_START_COOLDOWN_MS = 10_000

function isWaterSessionError(err) {
  const msg = String(err?.message || '')
  return Boolean(err?.sessionExpired) || (err?.code !== -87 && /登录已过期|请重新登录/.test(msg))
}

export class WaterClient {
  constructor(fetchImpl = fetch) {
    this.fetch = fetchImpl
  }

  headers(token = '') {
    const h = {
      ApplicationType: '1,1',
      VersionCode: '3.1.9',
      'User-Agent': 'Android_ilife798_3.1.9',
      'Content-Type': 'application/json',
      'Accept-Language': 'zh-Hans-CN;q=1',
    }
    if (token) h.Authorization = token
    return h
  }

  async jsonReq(path, token = '', body = undefined) {
    let res
    try {
      res = await this.fetch(WATER_GATEWAY + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: this.headers(token),
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      })
    } catch (cause) {
      const err = new Error('连接慧生活798失败，请稍后重试')
      err.isNetworkOrTimeout = true
      if (cause?.name === 'TimeoutError' || cause?.name === 'AbortError') err.timeout = true
      throw err
    }
    if (res.status === 401) throw new WaterSessionExpired()
    if (!res.ok) {
      const err = new Error(`喝水服务暂时不可用（HTTP ${res.status}）`)
      err.httpStatus = res.status
      throw err
    }
    const json = await res.json()
    const code = Number(json?.code)
    if (code === -99 || code === -21) throw new WaterSessionExpired()
    if (code !== 0) {
      const map = {
        '-88': '请先在慧生活798完成代扣签约',
        '-87': '代扣签约已过期，请在慧生活798重新签约',
        '-52': '账户欠费，请充值后使用',
        '-20': '请先在慧生活798绑定一卡通账户',
        '-19': '设备准备中，请稍后再试',
        '-82': '请先在慧生活798完成支付',
      }
      throw new WaterApiError(map[String(code)] || String(json?.msg || `请求失败（${code}）`), code, { httpStatus: 400 })
    }
    return json
  }

  async fetchCaptcha(key) {
    const res = await this.fetch(`${WATER_GATEWAY}/captcha/?s=${encodeURIComponent(key)}&r=${Date.now()}`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) throw new Error('图形验证码获取失败')
    const type = res.headers.get('content-type') || 'image/jpeg'
    const buf = Buffer.from(await res.arrayBuffer())
    if (!buf.length) throw new Error('图形验证码为空')
    return { dataUrl: `data:${type};base64,${buf.toString('base64')}` }
  }

  async sendSmsCode(phone, captcha, key) {
    await this.jsonReq('/acc/login/code', '', { un: phone, authCode: captcha, s: key })
  }

  async login(phone, code) {
    const sign = waterLoginSign(phone, code)
    const res = await this.jsonReq(`/acc/login?sign=${sign}`, '', { authCode: code, un: phone })
    const token = res?.data?.al?.token
    if (!token || token === 'null') throw new Error('登录未返回有效凭据，请重试')
    return { token, phone }
  }

  async fetchDevices(token) {
    const res = await this.jsonReq('/ui/app/master', token)
    if (!res?.data?.account) throw new WaterSessionExpired()
    const favos = Array.isArray(res.data.favos) ? res.data.favos : []
    const seen = new Set()
    return favos.filter(it => it?.id && it.id !== 'null' && !seen.has(it.id) && seen.add(it.id))
      .map(it => ({ id: String(it.id), name: it.name && it.name !== 'null' ? String(it.name) : '饮水设备' }))
  }

  async deviceStatus(token, id) {
    const res = await this.jsonReq(`/ui/app/dev/status?did=${encodeURIComponent(id)}&more=false`, token)
    const dev = res?.data?.device
    if (!dev) throw new Error('设备状态读取失败')
    const reportedId = String(dev.id ?? '').trim()
    if (reportedId && reportedId !== 'null' && reportedId !== String(id)) {
      throw new Error('设备编号不一致，请核对后再试')
    }
    const rawLink = dev.status
    let link = NaN
    if (typeof rawLink === 'number' && Number.isInteger(rawLink)) {
      link = rawLink
    } else if (typeof rawLink === 'string') {
      const s = rawLink.trim()
      if (/^[+-]?\d+$/.test(s)) link = Number(s)
    }
    if (!Number.isSafeInteger(link)) throw new Error('设备链路状态未知')
    const rawGene = Number(dev?.gene?.status ?? 0)
    const gene = Number.isFinite(rawGene) ? rawGene : 0
    return { link, gene, offline: link === 0, disabled: gene === 98, available: link !== 0 && gene === 99 }
  }

  async bindDevice(token, rawId, fromScan = false) {
    const isScan = typeof fromScan === 'object' && fromScan !== null ? Boolean(fromScan.fromScan) : Boolean(fromScan)
    const id = normalizeWaterDeviceId(rawId)
    if (!id) throw new Error('请输入有效的饮水设备编号或二维码内容')
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{5,63}$/.test(id) || !/\d/.test(id)) {
      throw new Error('未识别到有效设备编号，请扫描饮水机二维码')
    }
    let resolved = id
    // 扫码流水号或非纯短数字编号先经 /qr/use 换取真实设备 ID；手动短数字编号直接收藏。
    if (isScan || !/^\d{1,12}$/.test(id)) {
      try {
        const qr = await this.jsonReq(`/qr/use?id=${encodeURIComponent(id)}`, token)
        if (qr?.data?.dev?.id && qr.data.dev.id !== 'null') resolved = String(qr.data.dev.id)
      } catch (err) {
        if (isWaterSessionError(err)) throw err
      }
    }
    await this.jsonReq(`/dev/favo?did=${encodeURIComponent(resolved)}&remove=0`, token)
    return { id: resolved }
  }

  async startDevice(token, id, ptype = 91) {
    await this.jsonReq(`/dev/start?did=${encodeURIComponent(id)}&upgrade=true&ptype=${ptype}&rcp=false`, token)
  }

  /**
   * 与 Android WaterViewModel.startFromWidget 对齐的安全启动协议。
   * 冷却时间戳只保存在当前会话的 sessionWater 上（每个用户独立），绝不挂在共享的 WaterClient 实例上。
   */
  async startDeviceSafe(sessionWater, id, onPersistAttempt, isSessionActive = undefined) {
    if (!sessionWater?.token) throw new WaterSessionExpired('饮水账户已退出，请重新登录并绑定')
    if (sessionWater.startInFlight) {
      throw Object.assign(new Error('饮水操作正在进行，请稍后再试'), { httpStatus: 429, retryAfterSec: 5 })
    }
    // 非枚举属性：仅存在于内存，绝不写入 session JSON（进程中途崩溃也不会留下卡死的标记）。
    Object.defineProperty(sessionWater, 'startInFlight', {
      value: true, writable: true, configurable: true, enumerable: false,
    })

    try {
      const now = Date.now()
      const last = Number(sessionWater.lastControlAttempt || 0)
      if (last && now - last < WATER_START_COOLDOWN_MS) {
        const err = new Error('刚发送过启动请求，请先确认设备状态，避免重复启动')
        err.httpStatus = 429
        err.retryAfterSec = Math.ceil((WATER_START_COOLDOWN_MS - (now - last)) / 1000)
        throw err
      }

      let st
      try {
        st = await this.deviceStatus(sessionWater.token, id)
      } catch (e) {
        if (e?.sessionExpired) throw e
        throw new Error('无法确认饮水机状态，本次未启动，请稍后刷新')
      }
      if (st.offline) throw new Error('设备当前不在线，请稍后再试')
      if (st.disabled) throw new Error('设备已被禁用，请联系管理员')
      if (!st.available) throw new Error('设备忙或状态未知，本次未启动')

      // 预检返回后、扣费指令发出前再次确认会话仍有效（退出登录或切换账号后绝不启动）。
      const assertSessionActive = () => {
        if (typeof isSessionActive === 'function' && !isSessionActive()) {
          throw Object.assign(new Error('饮水登录状态已变化，本次未启动'), { httpStatus: 409 })
        }
      }
      assertSessionActive()

      // 先记录并持久化冷却再发控制指令，超时或重复点击都不能立刻重发。
      sessionWater.lastControlAttempt = Date.now()
      if (typeof onPersistAttempt === 'function') onPersistAttempt(sessionWater.lastControlAttempt)

      const sendStart = ptype => this.jsonReq(
        `/dev/start?did=${encodeURIComponent(id)}&upgrade=true&ptype=${ptype}&rcp=false`,
        sessionWater.token,
      )

      try {
        await sendStart(91)
      } catch (e) {
        if (e?.sessionExpired) throw e
        if (e.isNetworkOrTimeout || !(e instanceof WaterApiError)) {
          throw Object.assign(new Error('启动结果未确认，请先查看设备状态，避免重复启动'), { httpStatus: 502, uncertain: true })
        }
        if (!PAYMENT_FALLBACK_CODES.has(e.code)) throw e
        // A fallback retry is another control command: re-check before sending
        // so a logout/account switch during the first attempt never starts the
        // machine under the replacement account.
        assertSessionActive()
        try {
          await sendStart(21)
        } catch (e2) {
          if (e2?.sessionExpired) throw e2
          if (e2.isNetworkOrTimeout || !(e2 instanceof WaterApiError)) {
            throw Object.assign(new Error('启动结果未确认，请先查看设备状态，避免重复启动'), { httpStatus: 502, uncertain: true })
          }
          throw e
        }
      }

      return { message: '设备已启动，请在饮水机上选择水温并接水', cooldownSec: 10 }
    } finally {
      delete sessionWater.startInFlight
    }
  }
}

// ==================== 3. 校园洗衣（企鹅科技 userapi.qiekj.com） ====================

const WASH_BASE = 'https://userapi.qiekj.com'
const WASH_SECRET = 'nFU9pbG8YQoAe1kFh+E7eyrdlSLglwEJeA0wwHB1j5o='
const WASH_CHANNEL = 'android_app'
const WASH_VERSION = '1.60.3'

export function washSignature(path, token, timestamp) {
  const raw = `appSecret=${WASH_SECRET}&channel=${WASH_CHANNEL}&timestamp=${timestamp}&token=${token}&version=${WASH_VERSION}&${path}`
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex')
}

export function parseWashDeviceInput(raw, manual = true) {
  const text = String(raw ?? '').trim()
  if (!text) return null
  if (manual && /^\d+$/.test(text)) {
    const n = Number(text)
    if (n > 0 && n <= 2147483647) return { kind: 'device', deviceId: n }
  }
  const fields = text.split(/[?&#]/)
  const nqt = fields.find(f => f.toLowerCase().startsWith('nqt='))
  const token = nqt ? decodeURIComponent(nqt.slice(4)) : text
  if (!token || /[\s\x00-\x1f\x7f]/.test(token)) return null
  return { kind: 'scan', token }
}

export class WashClient {
  constructor(fetchImpl = fetch) {
    this.fetch = fetchImpl
  }

  async req(path, params, token = '') {
    const timestamp = String(Date.now())
    const sign = washSignature(path, token, timestamp)
    let res
    try {
      res = await this.fetch(WASH_BASE + path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Authorization: token,
          Version: WASH_VERSION,
          channel: WASH_CHANNEL,
          timestamp,
          sign,
        },
        body: new URLSearchParams(params).toString(),
        signal: AbortSignal.timeout(15_000),
      })
    } catch {
      throw new Error('连接洗衣服务失败，请稍后重试')
    }
    if (res.status === 401 || res.status === 403) throw new Error('洗衣账户登录已失效，请重新登录')
    if (!res.ok) {
      if (isWafHtmlBlock(res.status, await res.text())) throw new Error(`校园洗衣服务${UPSTREAM_WAF_MSG}`)
      throw new Error(`洗衣服务连接失败（HTTP ${res.status}）`)
    }
    const json = await res.json()
    if (Number(json?.code) === 2) throw new Error('洗衣账户登录已失效，请重新登录')
    if (Number(json?.code) !== 0) throw new Error(String(json?.msg || '洗衣服务操作失败'))
    return json?.data
  }

  async sendSmsCode(phone) {
    await this.req('/common/sms/sendCode', [['phone', phone], ['template', 'reg']])
  }

  async login(phone, code) {
    const data = await this.req('/user/reg', [['phone', phone], ['verify', code], ['channel', WASH_CHANNEL]])
    if (!data?.token) throw new Error('洗衣登录返回不完整')
    return { token: String(data.token), phone }
  }

  async home(token) {
    const [info, devices, orders] = await Promise.all([
      this.req('/user/info', [['token', token]], token),
      this.req('/goods/latestUsed', [['categoryCode', '001'], ['token', token]], token).catch(() => []),
      this.req('/order/list', [['page', '1'], ['pageSize', '10'], ['orderStatus', ''], ['token', token]], token).catch(() => ({ items: [] })),
    ])
    return {
      user: { id: String(info?.id || ''), phone: String(info?.phone || ''), balance: String(info?.balance || '0') },
      devices: Array.isArray(devices) ? devices.map(d => ({
        goodsId: Number(d.goodsId) || 0,
        goodsName: String(d.goodsName || '洗衣机'),
        orgName: String(d.orgName || ''),
        workStatus: Number(d.workStatus) || 0,
      })) : [],
      orders: Array.isArray(orders?.items) ? orders.items.map(o => ({
        id: String(o.id || ''),
        orderNo: String(o.orderNo || ''),
        orderStatus: Number(o.orderStatus ?? -1),
        createTime: String(o.createTime || ''),
        payPrice: String(o.payPrice || o.markPrice || ''),
        machineName: String(o.machineName || ''),
        machineFunctionName: String(o.machineFunctionName || ''),
      })) : [],
    }
  }

  async inspectDevice(token, rawInput) {
    const parsed = parseWashDeviceInput(rawInput, true)
    if (!parsed) throw new Error('请输入有效的洗衣机编号或二维码链接')
    let goodsId = parsed.deviceId
    if (parsed.kind === 'scan') {
      const scan = await this.req('/goods/scan/v2', [['NQT', parsed.token], ['token', token]], token)
      goodsId = Number(scan?.id)
      if (!goodsId) throw new Error('未识别到该洗衣设备')
    }
    const [detail, skus] = await Promise.all([
      this.req('/goods/normal/details', [['goodsId', String(goodsId)], ['token', token]], token),
      this.req('/goods/normal/skus', [['goodsId', String(goodsId)], ['token', token]], token),
    ])
    return {
      detail: {
        goodsId: Number(detail?.goodsId || goodsId),
        name: String(detail?.name || '洗衣机'),
        orgName: String(detail?.orgName || ''),
        soldState: Number(detail?.soldState ?? 0),
      },
      skus: Array.isArray(skus) ? skus.map(s => ({
        skuId: Number(s.skuId) || 0,
        name: String(s.name || ''),
        price: String(s.price || ''),
        unit: String(s.unit || ''),
        feature: String(s.feature || ''),
        stockState: Number(s.stockState ?? 1),
      })) : [],
    }
  }

  async createAndPrePay(token, { goodsId, skuId }) {
    const items = JSON.stringify([{ goodsId: Number(goodsId), skuId: Number(skuId), count: 1 }])
    const trade = await this.req('/trade/create', [['promotions', '[]'], ['items', items], ['token', token]], token)
    const orderNo = String(trade?.orderId || trade?.tradeNo || '')
    if (!orderNo) throw new Error('创建洗衣订单失败')
    const pay = await this.req('/pay/unify/prePay', [['orderNo', orderNo], ['payType', '13'], ['token', token]], token)
    return { orderNo, prepayParam: String(pay?.prepayParam || '') }
  }
}

// ==================== 4. PU 口袋第二课堂（apis.pocketuni.net） ====================

const POCKET_BASE = 'https://apis.pocketuni.net/'
const POCKET_UA = 'client:Android version:7.1.39 Product:Pixel 6 OsVersion:12'
const POCKET_KEY = /* @__PURE__ */ Buffer.from([
  0x79, 0x79, 0x00, 0x13, 0x05, 0x31, 0x02, 0x2b,
  0x0d, 0x11, 0x0b, 0x09, 0x04, 0x1d, 0x3c, 0x0b,
])

export function pocketXSign(nowSec = Math.floor(Date.now() / 1000), echo = randomAlnum(8), iv = crypto.randomBytes(16)) {
  const plain = JSON.stringify({ echo, client: 'android', timestamp: String(nowSec) })
  const cipher = crypto.createCipheriv('aes-128-cbc', POCKET_KEY, iv)
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return Buffer.concat([iv, enc]).toString('base64')
}

function pocketEnsureOk(json) {
  if (!json || typeof json !== 'object') throw new Error('PU 口袋返回格式异常')
  const code = String(json.code ?? '')
  const msg = String(json.message || json.msg || '').trim()
  if (code === '401' || msg.includes('Please Login')) throw new Error('PU 口袋登录已过期，请重新登录')
  if (code && code !== '0' && code !== '200' && code !== '00000' && json.status !== 1 && json.status !== true) {
    throw new Error(msg || `PU 口袋请求失败（${code}）`)
  }
  return json
}

export class PocketClient {
  constructor(fetchImpl = fetch) {
    this.fetch = fetchImpl
  }

  async call(method, path, session = null, body = undefined) {
    const headers = { 'User-Agent': POCKET_UA, 'X-Sign': pocketXSign() }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (session?.lutToken) headers.Authorization = `Bearer ${session.lutToken}:${session.goId}`
    let res
    try {
      res = await this.fetch(POCKET_BASE + path.replace(/^\/+/, ''), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      })
    } catch {
      throw new Error('连接 PU 口袋失败，请稍后重试')
    }
    if (res.status === 401) throw new Error('PU 口袋登录已过期，请重新登录')
    if (!res.ok) {
      const bodyText = await res.text()
      if (isWafHtmlBlock(res.status, bodyText) || (res.status === 405 && !bodyText.trim().startsWith('{'))) {
        throw new Error(`PU 口袋服务${UPSTREAM_WAF_MSG}`)
      }
      throw new Error(`PU 口袋服务暂时不可用（HTTP ${res.status}）`)
    }
    const json = await res.json()
    return pocketEnsureOk(json)
  }

  async resolveZznuSchool() {
    const res = await this.fetch(POCKET_BASE + 'uc/school/list', {
      headers: { 'User-Agent': POCKET_UA },
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) {
      if (isWafHtmlBlock(res.status, await res.text().catch(() => '')) || res.status === 405) {
        throw new Error(`PU 口袋服务${UPSTREAM_WAF_MSG}`)
      }
      throw new Error(`PU 口袋服务暂时不可用（HTTP ${res.status}）`)
    }
    const json = await res.json()
    const list = Array.isArray(json?.data) ? json.data : Array.isArray(json?.data?.list) ? json.data.list : []
    const match = list.find(s => String(s?.name || s?.title || '').includes('郑州师范学院'))
    if (!match) throw new Error('PU 口袋学校列表中未找到郑州师范学院')
    return { id: String(match.id ?? match.sid), name: '郑州师范学院' }
  }

  applyLoginResponse(json, schoolId, account) {
    const data = json?.data || {}
    if (data.mobileLogin?.needCheck) {
      return {
        challenge: {
          phone: String(data.mobileLogin.phone || ''),
          username: String(data.mobileLogin.username || account),
          sid: String(data.mobileLogin.sid || schoolId),
        },
      }
    }
    const base = data.baseUserInfo || {}
    const old = data.oldUserInfo?.user_info || {}
    const session = {
      lutToken: String(data.token || ''),
      goId: String(data.sid || schoolId),
      uid: String(base.id || old.uid || ''),
      userName: String(base.username || old.user_name || old.username || account),
      realname: String(base.realname || ''),
      schoolGoId: String(schoolId),
      schoolName: '郑州师范学院',
    }
    if (!session.lutToken || !session.uid) throw new Error('PU 口袋登录未返回完整会话')
    return { session }
  }

  async login(account, password) {
    const id = String(account ?? '').trim()
    if (!id || !password) throw new Error('请输入 PU 口袋账号和密码')
    const school = await this.resolveZznuSchool()
    const sid = Number(school.id)
    const isPhone = /^1\d{10}$/.test(id)
    const payload = isPhone
      ? { sid, device: 'app', phone: id, userName: '', password }
      : { userName: id, password, sid, device: 'app' }
    const json = await this.call('POST', 'uc/user/login', null, payload)
    return this.applyLoginResponse(json, school.id, id)
  }

  async sendVerifyCode(phone) {
    await this.call('POST', 'uc/active/verification/code', null, { phone, codeType: 0 })
  }

  async loginSms({ phone, code, username, sid, account }) {
    const json = await this.call('POST', 'uc/user/login', null, {
      device: 'app', type: 8, sid: Number(sid), userName: username, phone, code,
    })
    return this.applyLoginResponse(json, sid, account || username)
  }

  async overview(session, { kind = '校园活动', title = '', page = 1 } = {}) {
    const [pcInfo, actRes] = await Promise.all([
      this.call('POST', 'apis/user/pc-info', session, {}).catch(() => ({ data: {} })),
      kind === '校园活动'
        ? this.call('POST', 'apis/activity/list', session, { page, limit: 20, ...(title ? { title } : {}) })
        : kind === '我的收藏'
          ? this.call('GET', `apis/activity/collect/list?page=${page}&limit=20`, session)
          : this.call('POST', 'apis/activity/myList/new', session, { type: { 未开始: 1, 进行中: 2, 已结束: 3, 已完结: 4 }[kind] || 1, page, limit: 20 }),
    ])
    const info = pcInfo?.data || {}
    const list = Array.isArray(actRes?.data?.list) ? actRes.data.list
      : Array.isArray(actRes?.data) ? actRes.data : []
    return {
      stats: {
        credit: String(info.credit ?? '--'),
        integrity: String(info.cx ?? '--'),
        beans: String(info.puAmount ?? '--'),
      },
      activities: list.map(a => ({
        id: Number(a.id || a.activityId) || 0,
        name: String(a.name || a.title || ''),
        address: String(a.address || ''),
        startTime: String(a.startTime || a.startTimeText || ''),
        endTime: String(a.endTime || a.endTimeText || ''),
        statusName: String(a.statusName || a.status || ''),
        credit: String(a.credit ?? ''),
        joinUserCount: String(a.joinUserCount ?? a.joinCount ?? ''),
        allowUserCount: String(a.allowUserCount ?? a.limitCount ?? ''),
      })),
    }
  }

  async activityDetail(session, id) {
    const json = await this.call('POST', 'apis/activity/info', session, { id: Number(id) })
    const d = json?.data || {}
    const btn = Array.isArray(d.buttonList) ? d.buttonList[0] : null
    return {
      id: Number(d.id || id),
      name: String(d.name || ''),
      address: String(d.address || ''),
      startTime: String(d.startTime || ''),
      endTime: String(d.endTime || ''),
      statusName: String(d.statusName || ''),
      credit: String(d.credit ?? ''),
      content: String(d.content || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
      actionLabel: String(btn?.name || d.actionLabel || ''),
      actionEvent: String(btn?.event || ''),
      actionEnabled: btn ? btn.disable !== true && btn.enable !== false : false,
      signInAddress: String(d.signInAddress || ''),
      creatorName: String(d.creatorName || ''),
    }
  }

  async perform(session, { id, event, input = '', star = 5 }) {
    const args = { activityId: Number(id) }
    const map = {
      join: ['join', '已报名'],
      cancel: ['cancel', '已取消报名'],
      collect: ['collect/add', '已收藏'],
      cancelCollect: ['collect/del', '已取消收藏'],
      signIn: ['signInGps', '签到成功'],
      signOut: ['signOutGps', '签退成功'],
      evaluate: ['evaluate/add', '已提交评价'],
    }
    const cfg = map[event]
    if (!cfg) throw new Error('不支持的活动操作')
    if (event === 'signIn' || event === 'signOut') {
      if (!String(input).trim()) throw new Error('请填写签到地点')
      args.signInAddress = String(input).trim()
    }
    if (event === 'evaluate') {
      args.star = Number(star) || 5
      args.content = String(input || '').trim()
    }
    const json = await this.call('POST', `apis/activity/${cfg[0]}`, session, args)
    return { message: String(json?.message || cfg[1]) }
  }
}
