// 企鹅洗衣与 PU 口袋的浏览器直连客户端。
// 这两个上游官方接口支持 CORS（放行本站 Origin），且会拦截境外机房 IP；
// 直接由同学手机浏览器（国内网络）直连官方服务器，既绕开境外 IP 封锁，也不把 token 存到第三方服务器。

const WASH_BASE = 'https://userapi.qiekj.com'
const WASH_SECRET = 'nFU9pbG8YQoAe1kFh+E7eyrdlSLglwEJeA0wwHB1j5o='
const WASH_CHANNEL = 'android_app'
const WASH_VERSION = '1.60.3'
const POCKET_BASE = 'https://apis.pocketuni.net/'

const WASH_STORE_KEY = 'nishi.wash.direct.v1'
const POCKET_STORE_KEY = 'nishi.pocket.direct.v1'

export interface WashLocalSession { token: string; phone: string }
export interface PocketLocalSession {
  session: {
    lutToken: string; goId: string; uid: string; userName: string
    realname: string; schoolGoId: string; schoolName: string
  } | null
  studentId: string
  pendingChallenge: { phone: string; username: string; sid: string } | null
}

function storageGet(key: string): string | null {
  try { return globalThis.localStorage?.getItem(key) ?? null } catch { return null }
}
function storageSet(key: string, value: string | null) {
  try {
    if (value === null) globalThis.localStorage?.removeItem(key)
    else globalThis.localStorage?.setItem(key, value)
  } catch { /* ignore */ }
}

export function getWashSession(): WashLocalSession | null {
  try {
    const raw = storageGet(WASH_STORE_KEY)
    const v = raw ? JSON.parse(raw) : null
    return v?.token ? { token: String(v.token), phone: String(v.phone || '') } : null
  } catch { return null }
}
export function setWashSession(v: WashLocalSession | null) {
  storageSet(WASH_STORE_KEY, v ? JSON.stringify(v) : null)
}
export function getPocketLocal(): PocketLocalSession | null {
  try {
    return JSON.parse(storageGet(POCKET_STORE_KEY) || 'null')
  } catch { return null }
}
export function setPocketLocal(v: PocketLocalSession | null) {
  storageSet(POCKET_STORE_KEY, v ? JSON.stringify(v) : null)
}

export function localServiceAccounts() {
  const w = getWashSession()
  const p = getPocketLocal()
  return {
    wash: w ? { connected: true, phone: w.phone } : { connected: false },
    pocket: p?.session?.lutToken
      ? { connected: true, studentId: p.studentId, realname: p.session.realname || '', userName: p.session.userName || '' }
      : { connected: false },
  }
}

export function withLocalServiceAccounts<T extends Record<string, unknown>>(accounts: T | undefined): T {
  const base = accounts || ({ teaching: { connected: false }, xuexitong: { connected: false }, water: { connected: false } } as unknown as T)
  return { ...base, ...localServiceAccounts() } as T
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('')
}

export async function washDirectSignature(path: string, token: string, timestamp: string): Promise<string> {
  return sha256Hex(`appSecret=${WASH_SECRET}&channel=${WASH_CHANNEL}&timestamp=${timestamp}&token=${token}&version=${WASH_VERSION}&${path}`)
}

export function isWashDeviceFree(ws: number): boolean {
  return Number(ws) === 10 || Number(ws) === 1
}

/** 品类码归一：3 / '3' / '03' -> '03'，与 Android normalizeWashCategory 一致。 */
export function normalizeWashCategory(code: unknown): string {
  const raw = String(code ?? '').trim()
  if (!raw) return ''
  return /^\d+$/.test(raw) ? String(Number(raw)).padStart(2, '0') : raw
}

/** 02 烘干机、03 吹风机按分钟计费，其余按次。 */
export function isTimedWashCategory(code: unknown): boolean {
  const c = normalizeWashCategory(code)
  return c === '02' || c === '03'
}

function jsonFlagOrNull(value: unknown): boolean | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'boolean') return value
  if (typeof value === 'number' && Number.isFinite(value)) return value !== 0
  if (typeof value === 'string') {
    const s = value.trim().toLowerCase()
    if (s === '1' || s === 'true' || s === 'yes') return true
    if (s === '0' || s === 'false' || s === 'no') return false
  }
  return null
}

function parseWashExtAttr(extAttr: unknown): Record<string, any> | null {
  if (!extAttr) return null
  if (typeof extAttr === 'object' && !Array.isArray(extAttr)) return extAttr as Record<string, any>
  if (typeof extAttr !== 'string' || !extAttr.trim()) return null
  try {
    const parsed = JSON.parse(extAttr)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch { return null }
}

export interface WashTimeTier { minutes: number; price: string; enabled: boolean }

function parseWashTimeTiers(extAttr: unknown): WashTimeTier[] {
  const root = parseWashExtAttr(extAttr)
  if (!root || !Array.isArray(root.perPrice)) return []
  const tiers: WashTimeTier[] = []
  for (const row of root.perPrice) {
    if (!row || typeof row !== 'object') continue
    const minutes = Number(row.time)
    if (!Number.isInteger(minutes) || minutes <= 0) continue
    if (row.price === null || row.price === undefined) continue
    const price = String(row.price).trim()
    if (!price) continue
    tiers.push({ minutes, price, enabled: jsonFlagOrNull(row.status) !== false })
  }
  return tiers.sort((a, b) => b.minutes - a.minutes)
}

export function parseWashDeviceInput(raw: string, manual = true) {
  const text = String(raw ?? '').trim()
  if (!text) return null
  if (manual && /^\d+$/.test(text)) {
    const n = Number(text)
    if (n > 0 && n <= 2147483647) return { kind: 'device' as const, deviceId: n }
  }
  const matches = [...text.matchAll(/(?:^|[?&#])nqt=([^&#]*)/gi)]
  let token: string
  if (matches.length === 1) {
    // 二维码里的 '+' 是令牌字符本身，不能按表单编码转成空格。
    try { token = decodeURIComponent(matches[0][1].replace(/\+/g, '%2B')) } catch { return null }
  } else if (matches.length > 1 || text.includes('://') || text.includes('?') || text.includes('#')) {
    return null
  } else {
    token = text
  }
  if (!token || /[\s\x00-\x1f\x7f\uFFFD]/.test(token)) return null
  return { kind: 'scan' as const, token }
}

export async function washReq(path: string, params: (string | number)[][], token = ''): Promise<any> {
  const timestamp = String(Date.now())
  const sign = await washDirectSignature(path, token, timestamp)
  const form = new URLSearchParams()
  for (const [k, v] of params) form.append(String(k), String(v))
  let res: Response
  try {
    res = await fetch(WASH_BASE + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Authorization: token,
        Version: WASH_VERSION,
        channel: WASH_CHANNEL,
        timestamp,
        sign,
      },
      body: form.toString(),
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw new Error('网络连接洗衣服务失败，请检查网络后重试')
  }
  if (res.status === 401 || res.status === 403) {
    setWashSession(null)
    throw Object.assign(new Error('洗衣账户登录已失效，请重新登录'), { status: 401 })
  }
  if (!res.ok) throw new Error(`洗衣服务连接失败（HTTP ${res.status}）`)
  const json = await res.json()
  if (Number(json?.code) === 2) {
    setWashSession(null)
    throw Object.assign(new Error('洗衣账户登录已失效，请重新登录'), { status: 401 })
  }
  if (Number(json?.code) !== 0) {
    const code = Number(json?.code)
    const rawMsg = String(json?.msg || json?.message || '').trim()
    if (code === 2128) {
      throw Object.assign(
        new Error('你有一笔待支付的洗衣订单还没处理，请先到「历史订单」里完成付款或取消订单后再下单'),
        { code, data: json?.data },
      )
    }
    throw Object.assign(new Error(rawMsg || `洗衣服务操作失败（${code}）`), { code, data: json?.data })
  }
  return json?.data
}

export async function washHome(token: string) {
  const [info, devices, orders] = await Promise.all([
    washReq('/user/info', [['token', token]], token),
    washReq('/goods/latestUsed', [['categoryCode', '001'], ['token', token]], token).catch(() => []),
    washReq('/order/list', [['page', '1'], ['pageSize', '10'], ['orderStatus', ''], ['token', token]], token).catch(() => ({ items: [] })),
  ])
  return {
    user: { id: String(info?.id || ''), phone: String(info?.phone || ''), balance: String(info?.balance || '0') },
    devices: Array.isArray(devices) ? devices.map((d: any) => ({
      goodsId: Number(d.goodsId) || 0,
      goodsName: String(d.goodsName || '洗衣机'),
      orgName: String(d.orgName || ''),
      workStatus: Number(d.workStatus) || 0,
    })) : [],
    orders: Array.isArray(orders?.items) ? orders.items.map((o: any) => ({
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

export interface WashOfficialAddon {
  goodsId: string
  skuId: string
  name: string
  price: string
  feature: string
  description: string
  copies: number
  copyCount: number
}

/** 与 Android WashTrade.kt supportsWashAddons() 一致。 */
export function supportsWashAddons(sku: { name?: string; attach?: number } | null | undefined): boolean {
  if (!sku) return false
  if (Number(sku.attach || 0) !== 0) return true
  const name = String(sku.name || '')
  return Boolean(name) && !name.includes('桶自洁') && !name.includes('单脱水')
}

/** 与 Android WashRepository.fetchAddons 一致：过滤未配置项、按 goodsId:skuId 去重、份数取 description 里的「N份」。 */
export function parseWashOfficialAddons(list: unknown): WashOfficialAddon[] {
  if (!Array.isArray(list)) return []
  const seen = new Set<string>()
  const out: WashOfficialAddon[] = []
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, any>
    const goodsId = String(r.goodsId ?? '').trim()
    const skuId = String(r.skuId ?? '').trim()
    const name = String(r.name ?? '').trim()
    if (!goodsId || !skuId || !name) continue
    const key = `${goodsId}:${skuId}`
    if (seen.has(key)) continue
    seen.add(key)
    const copies = Math.max(1, Number(r.copies) || 1)
    const match = /(\d+)\s*份/.exec(String(r.description ?? ''))
    const parsedCount = match ? Number(match[1]) : 0
    out.push({
      goodsId,
      skuId,
      name,
      price: String(r.price ?? '0'),
      feature: String(r.feature ?? ''),
      description: String(r.description ?? ''),
      copies,
      copyCount: parsedCount > 0 ? parsedCount : copies,
    })
  }
  return out
}

function mapWashSku(s: any) {
  const name = String(s?.name || '')
  const unit = String(s?.unit || '')
  const feature = String(s?.feature || '')
  const stockState = s?.stockState === null || s?.stockState === undefined ? null : Number(s.stockState)
  const extRoot = parseWashExtAttr(s?.extAttr)
  const scanFlag = jsonFlagOrNull(s?.scanAvailable ?? extRoot?.scanAvailable)
  const portAvailable = (stockState === null ? true : stockState === 1) && scanFlag !== false
  const isAddon = /消毒|洗衣液|洗衣粉|柔顺|除菌|护理/i.test(`${name} ${feature} ${unit}`)
  return {
    skuId: Number(s?.skuId) || 0,
    name,
    price: String(s?.price ?? ''),
    unit,
    feature,
    stockState,
    portAvailable,
    timeTiers: parseWashTimeTiers(s?.extAttr),
    isAddon,
    attach: Number(s?.attach) || 0,
  }
}

async function washInspect(token: string, input: string) {
  const parsed = parseWashDeviceInput(input, true)
  if (!parsed) throw new Error('请输入有效的洗衣机编号或二维码链接')
  let goodsId = parsed.kind === 'device' ? parsed.deviceId : undefined
  let scanCategoryCode: unknown
  if (parsed.kind === 'scan') {
    const scan = await washReq('/goods/scan/v2', [['NQT', parsed.token], ['token', token]], token)
    goodsId = Number(scan?.id)
    if (!goodsId) throw new Error('未识别到该洗衣设备')
    scanCategoryCode = scan?.categoryCode
  }
  const [detail, skus, attachList] = await Promise.all([
    washReq('/goods/normal/details', [['goodsId', String(goodsId)], ['token', token]], token),
    washReq('/goods/normal/skus', [['goodsId', String(goodsId)], ['token', token]], token),
    washReq('/goods/attachList/v3', [['goodsId', String(goodsId)], ['token', token]], token).catch(() => []),
  ])
  const categoryCode = normalizeWashCategory(detail?.categoryCode) || normalizeWashCategory(scanCategoryCode) || '00'
  return {
    detail: {
      goodsId: Number(detail?.goodsId || goodsId),
      name: String(detail?.name || '洗衣机'),
      orgName: String(detail?.orgName || ''),
      soldState: Number(detail?.soldState ?? 0),
      categoryCode,
      orgId: String(detail?.orgId || ''),
    },
    skus: Array.isArray(skus) ? skus.map(mapWashSku) : [],
    addons: parseWashOfficialAddons(attachList),
  }
}

async function washPrepay(token: string, orderNo: string, again = false) {
  const params: (string | number)[][] = [['orderNo', orderNo], ['payType', '13']]
  if (again) params.push(['againFlag', '1'])
  params.push(['token', token])
  const pay = await washReq('/pay/unify/prePay', params, token)
  const prepayParam = String(pay?.prepayParam || '')
  if (!prepayParam) throw new Error('未获取到支付宝支付参数，请稍后重试')
  return { prepayParam }
}

async function washOrder(token: string, body: {
  goodsId: number | string
  skuId: number | string
  minutes?: number | string | null
  categoryCode?: string | number | null
  orgId?: string | number | null
  skuName?: string
  addonSkuIds?: (number | string)[]
  officialAddonSkuIds?: (string | number)[]
}) {
  const { goodsId, skuId } = body || ({} as typeof body)
  const categoryCode = normalizeWashCategory(body?.categoryCode)
  const minutes = body?.minutes
  const timed = isTimedWashCategory(categoryCode) || Boolean(minutes)
  let quantity = '1'
  let promotions = '[]'
  if (timed) {
    const m = Number(minutes)
    if (!Number.isInteger(m) || m <= 0) throw new Error('请选择时长')
    quantity = String(m)
  } else if (body?.orgId) {
    promotions = JSON.stringify([{
      assetId: '0', oldPromotionId: '3482', orgId: String(body.orgId), promotionId: '0', promotionType: '4',
    }])
  }

  const requestedSkuAddons = Array.isArray(body?.addonSkuIds) ? body.addonSkuIds.map(v => Number(v)).filter(n => Number.isInteger(n) && n > 0) : []
  const requestedOfficialAddons = Array.isArray(body?.officialAddonSkuIds) ? body.officialAddonSkuIds.map(v => String(v).trim()).filter(Boolean) : []
  const items: Record<string, string>[] = [{
    goodsId: String(goodsId), skuId: String(skuId), amount: quantity, num: quantity, soldType: '1',
  }]

  // 加购严格对齐 Android：只有非计时单且当前模式支持加购时才放进 items，并由服务端重新拉取官方加购表校验，绝不盲信客户端价格/份数。
  if (!timed && (requestedSkuAddons.length || requestedOfficialAddons.length)) {
    const rawSkus = await washReq('/goods/normal/skus', [['goodsId', String(goodsId)], ['token', token]], token).catch(() => [])
    const allSkus = Array.isArray(rawSkus) ? rawSkus.map(mapWashSku) : []
    const primarySku = allSkus.find(s => s.skuId === Number(skuId)) || { name: String(body?.skuName || ''), attach: 0 }
    if (supportsWashAddons(primarySku)) {
      const attachList = requestedOfficialAddons.length
        ? await washReq('/goods/attachList/v3', [['goodsId', String(goodsId)], ['token', token]], token).catch(() => [])
        : []
      const addedKeys = new Set<string>()
      for (const addonId of requestedSkuAddons) {
        const addon = allSkus.find(s => s.isAddon && s.skuId === addonId && s.skuId !== Number(skuId))
        if (!addon || (addon.stockState !== null && addon.stockState !== 1)) continue
        const key = `sku:${addon.skuId}`
        if (addedKeys.has(key)) continue
        addedKeys.add(key)
        items.push({ goodsId: String(goodsId), skuId: String(addon.skuId), amount: '1', num: '1', soldType: '1' })
      }
      const official = parseWashOfficialAddons(attachList)
      for (const addonSku of requestedOfficialAddons) {
        const addon = official.find(a => a.skuId === addonSku)
        if (!addon) continue
        const key = `${addon.goodsId}:${addon.skuId}`
        if (addedKeys.has(key)) continue
        addedKeys.add(key)
        items.push({ goodsId: addon.goodsId, skuId: addon.skuId, amount: String(addon.copyCount), num: '1', soldType: '1' })
      }
    }
  }

  const trade = await washReq('/trade/create', [['promotions', promotions], ['items', JSON.stringify(items)], ['token', token]], token)
  const orderNo = String(trade?.orderId || trade?.tradeNo || '')
  if (!orderNo) throw new Error('创建洗衣订单失败')
  const { prepayParam } = await washPrepay(token, orderNo)
  return {
    orderNo,
    orderId: String(trade?.orderId || ''),
    tradeNo: String(trade?.tradeNo || ''),
    prepayParam,
  }
}

// ---------------- PU 口袋（浏览器直连不发送自定义 X-Sign/User-Agent，官方接口已验证放行） ----------------

function throwPocketExpired(): never {
  setPocketLocal(null)
  throw Object.assign(new Error('PU 口袋登录已过期，请重新登录'), { status: 401 })
}

function pocketEnsureOk(json: any) {
  if (!json || typeof json !== 'object') throw new Error('PU 口袋返回格式异常')
  const code = String(json.code ?? '')
  const msg = String(json.message || json.msg || '').trim()
  if (code === '401' || msg.includes('Please Login')) throwPocketExpired()
  if (code && code !== '0' && code !== '200' && code !== '00000' && json.status !== 1 && json.status !== true) {
    throw new Error(msg || `PU 口袋请求失败（${code}）`)
  }
  return json
}

async function pocketCall(method: string, path: string, session: PocketLocalSession['session'], body?: unknown) {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (session?.lutToken) headers.Authorization = `Bearer ${session.lutToken}:${session.goId}`
  let res: Response
  try {
    res = await fetch(POCKET_BASE + path.replace(/^\/+/, ''), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw new Error('连接 PU 口袋失败，请稍后重试')
  }
  if (res.status === 401) throwPocketExpired()
  if (!res.ok) throw new Error(`PU 口袋服务暂时不可用（HTTP ${res.status}）`)
  return pocketEnsureOk(await res.json())
}

async function pocketSchoolId(): Promise<string> {
  const res = await fetch(POCKET_BASE + 'uc/school/list?name=%E9%83%91%E5%B7%9E%E5%B8%88%E8%8C%83%E5%AD%A6%E9%99%A2', {
    signal: AbortSignal.timeout(15_000),
  })
  const json = await res.json()
  const list = Array.isArray(json?.data?.list) ? json.data.list : Array.isArray(json?.data) ? json.data : []
  const match = list.find((s: any) => String(s?.name || '').includes('郑州师范学院'))
    || list.find((s: any) => String(s?.short || '') === 'zzsfxy')
  if (!match) throw new Error('PU 口袋学校列表中未找到郑州师范学院')
  return String(match.id ?? match.sid)
}

function applyPocketLogin(json: any, schoolId: string, account: string) {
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

async function pocketLogin(account: string, password: string) {
  const id = String(account || '').trim()
  if (!id || !password) throw new Error('请输入 PU 口袋账号和密码')
  const schoolId = await pocketSchoolId()
  const sid = Number(schoolId)
  const payload = /^1\d{10}$/.test(id)
    ? { sid, device: 'app', phone: id, userName: '', password }
    : { userName: id, password, sid, device: 'app' }
  const json = await pocketCall('POST', 'uc/user/login', null, payload)
  return applyPocketLogin(json, schoolId, id)
}

function toPocketSummary(p: PocketLocalSession): any {
  return p.session?.lutToken
    ? { connected: true, studentId: p.studentId, realname: p.session.realname || '', userName: p.session.userName || '' }
    : { connected: false }
}

export interface ParsedPocketQr {
  kind: 'user' | 'activity' | 'event' | 'url' | 'text'
  raw: string
  uid: string
  name: string
  timestamp: number | null
  activityId: number | null
  url: string
}

export function parsePocketQr(raw: string): ParsedPocketQr {
  const trimmed = String(raw || '').trim()
  if (trimmed.startsWith('xyhui://user/')) {
    const rest = trimmed.slice(13)
    const parts = rest.split('/')
    const uid = parts[0] || ''
    const ts = parts[1] && /^\d+$/.test(parts[1]) ? Number(parts[1]) : null
    const rawName = parts.slice(2).join('/')
    let name = rawName
    try { name = decodeURIComponent(rawName) } catch { /* keep raw */ }
    return { kind: 'user', raw: trimmed, uid, name, timestamp: ts, activityId: null, url: '' }
  }
  if (trimmed.startsWith('xyhui://')) {
    const parts = trimmed.slice(8).split('/')
    const head = parts[0] === 'activity' ? 'activity' : 'event'
    const id = parts[1] && /^\d+$/.test(parts[1]) ? Number(parts[1]) : null
    const ts = parts[2] && /^\d+$/.test(parts[2]) ? Number(parts[2]) : null
    return { kind: head, raw: trimmed, uid: '', name: '', timestamp: ts, activityId: id, url: '' }
  }
  const actMatch = /[?&#]activityId=(\d+)/i.exec(trimmed)
  if (actMatch) {
    return { kind: 'activity', raw: trimmed, uid: '', name: '', timestamp: null, activityId: Number(actMatch[1]), url: trimmed }
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return { kind: 'url', raw: trimmed, uid: '', name: '', timestamp: null, activityId: null, url: trimmed }
  }
  return { kind: 'text', raw: trimmed, uid: '', name: '', timestamp: null, activityId: null, url: '' }
}

function mapPocketActivity(a: any) {
  return {
    id: Number(a?.id || a?.activityId) || 0,
    name: String(a?.name || a?.title || ''),
    address: String(a?.address || ''),
    startTime: String(a?.startTime || a?.startTimeText || ''),
    endTime: String(a?.endTime || a?.endTimeText || ''),
    statusName: String(a?.statusName || a?.status || ''),
    credit: String(a?.credit ?? ''),
    puAmount: String(a?.puAmount ?? ''),
    joinUserCount: String(a?.joinUserCount ?? a?.joinCount ?? ''),
    allowUserCount: String(a?.allowUserCount ?? a?.limitCount ?? ''),
  }
}

function extractPocketList(res: any): any[] {
  if (Array.isArray(res?.data?.list)) return res.data.list
  if (Array.isArray(res?.data)) return res.data
  return []
}

function extractTodoTotal(res: any): number {
  const d = res?.data
  if (typeof d?.total === 'number') return d.total
  if (typeof d?.count === 'number') return d.count
  return extractPocketList(res).length
}

function stripHtml(raw: unknown): string {
  return String(raw || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
}

export async function handleDirectServiceApi<T = Record<string, unknown>>(path: string, body: any = {}): Promise<T> {
  try {
    switch (path) {
      case '/api/wash/sms': {
        await washReq('/common/sms/sendCode', [['phone', String(body.phone || '')], ['template', 'reg']])
        return { ok: true } as T
      }
      case '/api/wash/login': {
        const data = await washReq('/user/reg', [['phone', String(body.phone || '')], ['verify', String(body.code || '')], ['channel', WASH_CHANNEL]])
        if (!data?.token) throw new Error('洗衣登录返回不完整')
        const sess = { token: String(data.token), phone: String(body.phone || '') }
        setWashSession(sess)
        const home = await washHome(sess.token).catch(() => null)
        return { ok: true, data: home } as T
      }
      case '/api/wash/logout': {
        setWashSession(null)
        return { ok: true } as T
      }
      case '/api/wash/home': {
        const sess = getWashSession()
        if (!sess) throw Object.assign(new Error('请先登录校园洗衣账号'), { status: 401 })
        return { ok: true, ...(await washHome(sess.token)) } as T
      }
      case '/api/wash/inspect': {
        const sess = getWashSession()
        if (!sess) throw Object.assign(new Error('请先登录校园洗衣账号'), { status: 401 })
        return { ok: true, ...(await washInspect(sess.token, String(body.input || ''))) } as T
      }
      case '/api/wash/order': {
        const sess = getWashSession()
        if (!sess) throw Object.assign(new Error('请先登录校园洗衣账号'), { status: 401 })
        return { ok: true, ...(await washOrder(sess.token, body)) } as T
      }
      case '/api/wash/prepay': {
        const sess = getWashSession()
        if (!sess) throw Object.assign(new Error('请先登录校园洗衣账号'), { status: 401 })
        const orderNo = String(body.orderNo || '').trim()
        if (!orderNo) throw new Error('缺少订单号')
        return { ok: true, orderNo, ...(await washPrepay(sess.token, orderNo, true)) } as T
      }
      case '/api/wash/cancel': {
        const sess = getWashSession()
        if (!sess) throw Object.assign(new Error('请先登录校园洗衣账号'), { status: 401 })
        const orderId = String(body.orderId || body.orderNo || '').trim()
        if (!orderId) throw new Error('缺少订单号')
        await washReq('/order/cancel', [['orderId', orderId], ['token', sess.token]], sess.token)
        return { ok: true } as T
      }

      case '/api/pocket/login': {
        const outcome = await pocketLogin(String(body.account || ''), String(body.password || ''))
        if (outcome.challenge) {
          setPocketLocal({ session: null, studentId: String(body.account || '').trim(), pendingChallenge: outcome.challenge })
          return { ok: true, needsSms: true, challenge: outcome.challenge } as T
        }
        const local: PocketLocalSession = { session: outcome.session!, studentId: String(body.account || '').trim(), pendingChallenge: null }
        setPocketLocal(local)
        return { ok: true, needsSms: false, accounts: withLocalServiceAccounts({} as any), pocketSummary: toPocketSummary(local) } as T
      }
      case '/api/pocket/sms-send': {
        const local = getPocketLocal()
        const target = String(body.phone || local?.pendingChallenge?.phone || '')
        if (!target) throw new Error('没有可用于验证的手机号')
        await pocketCall('POST', 'uc/active/verification/code', null, { phone: target, codeType: 0 })
        return { ok: true } as T
      }
      case '/api/pocket/sms-login': {
        const local = getPocketLocal()
        const ch = local?.pendingChallenge
        if (!local || !ch) throw new Error('请先输入 PU 口袋账号和密码')
        const json = await pocketCall('POST', 'uc/user/login', null, {
          device: 'app', type: 8, sid: Number(ch.sid), userName: ch.username, phone: ch.phone, code: String(body.code || ''),
        })
        const outcome = applyPocketLogin(json, ch.sid, local.studentId)
        if (!outcome.session) throw new Error('短信验证未通过，请重试')
        setPocketLocal({ session: outcome.session, studentId: local.studentId, pendingChallenge: null })
        return { ok: true } as T
      }
      case '/api/pocket/logout': {
        setPocketLocal(null)
        return { ok: true } as T
      }
      case '/api/pocket/overview': {
        const sess = getPocketLocal()?.session
        if (!sess) throw Object.assign(new Error('请先登录 PU 口袋账号'), { status: 401 })
        const kind = String(body.kind || '校园活动')
        const page = Number(body.page) || 1
        const todoKindMap: Record<string, string> = { 待签到: 'signInTodo', 待签退: 'signOutTodo', 待评价: 'evaluate' }
        const listReq = kind === '校园活动'
          ? pocketCall('POST', 'apis/activity/list', sess, { page, limit: 20, ...(body.title ? { title: String(body.title) } : {}) })
          : kind === '我的收藏'
            ? pocketCall('GET', `apis/activity/collect/list?page=${page}&limit=20`, sess)
            : todoKindMap[kind]
              ? pocketCall('POST', `apis/todo/${todoKindMap[kind]}`, sess, { page, limit: 20 })
              : pocketCall('POST', 'apis/activity/myList/new', sess, { type: ({ 未开始: 1, 进行中: 2, 已结束: 3, 已完结: 4 } as Record<string, number>)[kind] || 1, page, limit: 20 })

        const [pcInfo, actRes, signInRes, signOutRes, evalRes] = await Promise.all([
          pocketCall('POST', 'apis/user/pc-info', sess, {}).catch(() => ({ data: {} })),
          listReq,
          pocketCall('POST', 'apis/todo/signInTodo', sess, { page: 1, limit: 1 }).catch(() => null),
          pocketCall('POST', 'apis/todo/signOutTodo', sess, { page: 1, limit: 1 }).catch(() => null),
          pocketCall('POST', 'apis/todo/evaluate', sess, { page: 1, limit: 1 }).catch(() => null),
        ])
        const info = pcInfo?.data || {}
        const list = extractPocketList(actRes)
        return {
          ok: true,
          profile: { uid: sess.uid, realname: sess.realname || sess.userName, userName: sess.userName, schoolName: sess.schoolName },
          stats: {
            credit: String(info.credit ?? '--'),
            integrity: String(info.cx ?? '--'),
            beans: String(info.puAmount ?? '--'),
            signInTodo: signInRes ? extractTodoTotal(signInRes) : 0,
            signOutTodo: signOutRes ? extractTodoTotal(signOutRes) : 0,
            evaluateTodo: evalRes ? extractTodoTotal(evalRes) : 0,
          },
          activities: list.map(mapPocketActivity),
        } as T
      }
      case '/api/pocket/calendar': {
        const sess = getPocketLocal()?.session
        if (!sess) throw Object.assign(new Error('请先登录 PU 口袋账号'), { status: 401 })
        const year = Number(body.year) || new Date().getFullYear()
        const month = Number(body.month) || (new Date().getMonth() + 1)
        const startSec = Math.floor(Date.UTC(year, month - 1, 1, -8, 0, 0) / 1000)
        const endSec = Math.floor(Date.UTC(year, month, 1, -8, 0, 0) / 1000) - 1
        const actRes = await pocketCall('POST', 'apis/activity/list', sess, {
          page: 1, limit: 100, startTime: startSec, endTime: endSec,
        })
        return { ok: true, activities: extractPocketList(actRes).map(mapPocketActivity) } as T
      }
      case '/api/pocket/tribes': {
        const sess = getPocketLocal()?.session
        if (!sess) throw Object.assign(new Error('请先登录 PU 口袋账号'), { status: 401 })
        const reqBody: Record<string, unknown> = { page: Number(body.page) || 1, limit: 20 }
        if (String(body.title || '').trim()) reqBody.title = String(body.title).trim()
        const res = await pocketCall('POST', 'apis/tribe/list', sess, reqBody)
        const list = extractPocketList(res)
        return {
          ok: true,
          tribes: list.map((t: any) => ({
            id: Number(t.id || t.tribeId || t.tribeID) || 0,
            name: String(t.name || t.title || ''),
            category: String(t.categoryName || t.typeName || t.catName || ''),
            memberCount: String(t.memberCount ?? t.userCount ?? t.joinCount ?? ''),
            summary: stripHtml(t.intro || t.description || t.desc || ''),
            joined: Boolean(t.isJoin || t.joined || Number(t.joinStatus) === 1),
          })),
        } as T
      }
      case '/api/pocket/tribe-detail': {
        const sess = getPocketLocal()?.session
        if (!sess) throw Object.assign(new Error('请先登录 PU 口袋账号'), { status: 401 })
        const id = Number(body.id)
        const [infoRes, joinRes] = await Promise.all([
          pocketCall('POST', 'apis/tribe/info', sess, { tribeID: id }),
          pocketCall('POST', 'apis/tribe/joinInfo', sess, { tribeId: id }).catch(() => null),
        ])
        const d = infoRes?.data || {}
        const j = joinRes?.data || {}
        return {
          ok: true,
          tribe: {
            id: Number(d.id || id),
            name: String(d.name || d.title || ''),
            category: String(d.categoryName || d.typeName || ''),
            memberCount: String(d.memberCount ?? d.userCount ?? ''),
            summary: stripHtml(d.intro || d.description || d.content || ''),
            leader: String(d.adminName || d.creatorName || ''),
            joinStatus: Number(j.status ?? d.joinStatus ?? (d.isJoin ? 1 : 0)),
            joinStatusText: String(j.statusName || d.joinStatusName || (d.isJoin ? '已加入' : '未加入')),
          },
        } as T
      }
      case '/api/pocket/tribe-action': {
        const sess = getPocketLocal()?.session
        if (!sess) throw Object.assign(new Error('请先登录 PU 口袋账号'), { status: 401 })
        const id = Number(body.id)
        if (body.event === 'join') {
          await pocketCall('POST', 'apis/tribe/join', sess, {
            tribeID: id, reason: String(body.reason || '通过泥石申请加入').trim() || '通过泥石申请加入',
            hobby: '', joinMsg: '', allowAdjust: 1,
          })
          return { ok: true, message: '已提交加入部落申请' } as T
        }
        if (body.event === 'cancel') {
          await pocketCall('POST', 'apis/tribe/cancel', sess, { tribeId: id })
          return { ok: true, message: '已取消加入申请' } as T
        }
        if (body.event === 'exit') {
          await pocketCall('GET', `apis/tribe/exit/${id}`, sess)
          return { ok: true, message: '已退出该部落' } as T
        }
        throw new Error('不支持的部落操作')
      }
      case '/api/pocket/messages': {
        const sess = getPocketLocal()?.session
        if (!sess) throw Object.assign(new Error('请先登录 PU 口袋账号'), { status: 401 })
        const page = Number(body.page) || 1
        const [sysRes, schoolRes] = await Promise.all([
          pocketCall('POST', 'apis/msg/notify/list', sess, { page, limit: 20 }).catch(() => null),
          pocketCall('POST', 'apis/msg/list', sess, { page, limit: 20 }).catch(() => null),
        ])
        const mapMsg = (m: any, kind: string) => ({
          id: `${kind}:${m.id || m.msgId || Math.random()}`,
          kind,
          title: String(m.title || m.typeName || (kind === '系统' ? '系统提醒' : '校园消息')),
          content: stripHtml(m.content || m.desc || m.message || ''),
          time: String(m.createTime || m.ctime || m.time || ''),
          activityId: Number(m.activityId || m.relationId || 0) || null,
        })
        const items = [
          ...extractPocketList(sysRes).map(m => mapMsg(m, '系统')),
          ...extractPocketList(schoolRes).map(m => mapMsg(m, '校园')),
        ].sort((a, b) => b.time.localeCompare(a.time))
        return { ok: true, messages: items } as T
      }
      case '/api/pocket/can-sign': {
        const sess = getPocketLocal()?.session
        if (!sess) throw Object.assign(new Error('请先登录 PU 口袋账号'), { status: 401 })
        const res = await pocketCall('GET', 'apis/activity/canSignList', sess).catch(() => null)
        return { ok: true, activities: extractPocketList(res).map(mapPocketActivity) } as T
      }
      case '/api/pocket/activity': {
        const sess = getPocketLocal()?.session
        if (!sess) throw Object.assign(new Error('请先登录 PU 口袋账号'), { status: 401 })
        const id = Number(body.id)
        const [json, signRes, newsRes] = await Promise.all([
          pocketCall('POST', 'apis/activity/info', sess, { id }),
          pocketCall('POST', 'apis/activity/sign/result', sess, { activityId: id }).catch(() => null),
          pocketCall('POST', 'apis/activity/news/list', sess, { activityId: id, page: 1, limit: 10 }).catch(() => null),
        ])
        const d = json?.data || {}
        const sr = signRes?.data || {}
        const btn = Array.isArray(d.buttonList) ? d.buttonList[0] : null
        return {
          ok: true,
          detail: {
            id: Number(d.id || id), name: String(d.name || ''), address: String(d.address || ''),
            startTime: String(d.startTime || ''), endTime: String(d.endTime || ''),
            statusName: String(d.statusName || ''), credit: String(d.credit ?? ''),
            puAmount: String(d.puAmount ?? ''),
            joinUserCount: String(d.joinUserCount ?? ''),
            allowUserCount: String(d.allowUserCount ?? ''),
            content: stripHtml(d.content || ''),
            actionLabel: String(btn?.name || d.actionLabel || ''), actionEvent: String(btn?.event || ''),
            actionEnabled: btn ? btn.disable !== true && btn.enable !== false : false,
            signInAddress: String(d.signInAddress || ''), creatorName: String(d.creatorName || ''),
            signRecord: {
              signInTime: String(sr.signInTime || sr.inTime || ''),
              signOutTime: String(sr.signOutTime || sr.outTime || ''),
              statusText: String(sr.statusName || sr.msg || ''),
            },
            notices: extractPocketList(newsRes).map((n: any) => ({
              id: Number(n.id) || 0,
              title: String(n.title || '活动公告'),
              content: stripHtml(n.content || n.desc || ''),
              time: String(n.createTime || n.ctime || ''),
            })),
          },
        } as T
      }
      case '/api/pocket/action': {
        const sess = getPocketLocal()?.session
        if (!sess) throw Object.assign(new Error('请先登录 PU 口袋账号'), { status: 401 })
        const map: Record<string, [string, string]> = {
          join: ['join', '已报名'], cancel: ['cancel', '已取消报名'],
          cancelApply: ['cancel/apply', '已提交取消申请'],
          collect: ['collect/add', '已收藏'], cancelCollect: ['collect/del', '已取消收藏'],
          signIn: ['signInGps', '签到成功'], signOut: ['signOutGps', '签退成功'],
          scanSignIn: ['signIn', '扫码签到成功'], scanSignOut: ['signOut', '扫码签退成功'],
          evaluate: ['evaluate/add', '已提交评价'],
        }
        const cfg = map[body.event]
        if (!cfg) throw new Error('不支持的活动操作')
        const args: Record<string, unknown> = { activityId: Number(body.id) }
        if (body.event === 'signIn' || body.event === 'signOut') {
          if (!String(body.input || '').trim()) throw new Error('请填写签到地点')
          args.signInAddress = String(body.input).trim()
        }
        if (body.event === 'cancelApply') {
          args.reason = String(body.input || '个人时间冲突').trim() || '个人时间冲突'
        }
        if (body.event === 'scanSignIn' || body.event === 'scanSignOut') {
          if (!String(body.mid || '').trim()) throw new Error('缺少学生身份编号')
          args.mid = String(body.mid).trim()
        }
        if (body.event === 'evaluate') { args.star = Number(body.star) || 5; args.content = String(body.input || '').trim() }
        const json = await pocketCall('POST', `apis/activity/${cfg[0]}`, sess, args)
        return { ok: true, message: String(json?.message || cfg[1]) } as T
      }
      default:
        throw new Error(`未实现的本地接口 ${path}`)
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : '请求失败'
    // 登录态失效时同步清理本地缓存，让界面准确显示未连接
    if (msg.includes('洗衣账户登录已失效')) setWashSession(null)
    if (msg.includes('PU 口袋登录已过期')) {
      const p = getPocketLocal()
      if (p?.session) setPocketLocal({ ...p, session: null })
    }
    throw Object.assign(err instanceof Error ? err : new Error(msg), { status: /过期|失效|请先登录/.test(msg) ? 401 : (err as any)?.status || 400 })
  }
}

export function isDirectServicePath(path: string): boolean {
  return path.startsWith('/api/wash/') || path.startsWith('/api/pocket/')
}
