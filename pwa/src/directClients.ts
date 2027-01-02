// 企鹅洗衣与 PU 口袋的浏览器直连客户端。
// 这两个上游官方接口支持 CORS（放行本站 Origin），且会拦截境外机房 IP；
// 直接由同学手机浏览器（国内网络）直连官方服务器，既绕开境外 IP 封锁，也不把 token 存到第三方服务器。

import { activityId, extractPocketActivityId } from './pocket/links.ts'
import {
  activityRows, pageInfo, plainText, pocketDetail, pocketList, pocketMembers, pocketNotices, pocketSignRecord,
} from './pocket/protocol.ts'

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
  // 与 Android WashModels 一致：10 = 空闲；其余值按使用中处理。
  return Number(ws) === 10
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
  const expireWashSession = () => {
    // 只清理本次失败请求使用的 token：避免旧请求覆盖新登录会话，也避免短信/登录请求(token='')误清已有会话。
    if (token && getWashSession()?.token === token) setWashSession(null)
    return Object.assign(new Error('洗衣账户登录已失效，请重新登录'), { status: 401, washToken: token })
  }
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
    throw Object.assign(new Error('网络连接洗衣服务失败，请检查网络后重试'), { uncertain: true })
  }
  if (res.status === 401 || res.status === 403) throw expireWashSession()
  if (!res.ok) throw Object.assign(new Error(`洗衣服务连接失败（HTTP ${res.status}）`), { uncertain: true })
  let json: any
  try {
    json = await res.json()
  } catch {
    throw Object.assign(new Error('洗衣服务返回异常，请稍后重试'), { uncertain: true })
  }
  const code = json?.code === undefined || json?.code === null || json?.code === '' ? NaN : Number(json.code)
  const rawMsg = String(json?.msg || json?.message || '').trim()
  if (code === 2 || code === 401) throw expireWashSession()
  if (code !== 0) {
    // 对齐 Android 1.3.5 WashRepository.looksAuthError：排除验证码/优惠券与非登录态前缀，
    // 避免「优惠券已过期」「支付链接已失效」「订单已过期」「二维码已失效」等业务错误误杀会话。
    const looksAuthError = token !== '' && code !== 2128
      && !rawMsg.includes('验证码') && !rawMsg.includes('优惠券')
      && !/^(订单|优惠券|二维码|支付链接|活动)/.test(rawMsg)
      && (rawMsg.includes('登录') || /token/i.test(rawMsg) || rawMsg.includes('认证') || rawMsg.includes('过期'))
    if (looksAuthError) throw expireWashSession()
    if (code === 2128) {
      throw Object.assign(
        new Error('你有一笔待支付的洗衣订单还没处理，请先到「历史订单」里完成付款或取消订单后再下单'),
        { code, data: json?.data },
      )
    }
    throw Object.assign(new Error(rawMsg || `洗衣服务操作失败（${Number.isFinite(code) ? code : '未知'}）`), { code: Number.isFinite(code) ? code : json?.code, data: json?.data })
  }
  return json?.data
}

function mapWashOrderRow(o: any) {
  return {
    id: String(o?.id || ''),
    orderNo: String(o?.orderNo || ''),
    orderStatus: Number(o?.orderStatus ?? -1),
    createTime: String(o?.createTime || ''),
    payPrice: String(o?.payPrice || o?.markPrice || ''),
    machineName: String(o?.machineName || ''),
    machineFunctionName: String(o?.machineFunctionName || ''),
  }
}

export async function washOrders(token: string, page = 1, pageSize = 20) {
  const p = Number.isFinite(Number(page)) && Number(page) > 0 ? Math.floor(Number(page)) : 1
  const size = Number.isFinite(Number(pageSize)) && Number(pageSize) > 0 ? Math.floor(Number(pageSize)) : 20
  const data = await washReq('/order/list', [['page', String(p)], ['pageSize', String(size)], ['orderStatus', ''], ['token', token]], token)
  const items = Array.isArray(data?.items) ? data.items : []
  return {
    orders: items.map(mapWashOrderRow),
    orderHasMore: items.length >= size,
  }
}

export async function washHome(token: string) {
  const [info, devicesRes, ordersRes] = await Promise.all([
    washReq('/user/info', [['token', token]], token),
    washReq('/goods/latestUsed', [['categoryCode', '001'], ['token', token]], token).catch((err: any) => {
      if (err?.status === 401) throw err
      return { __loadError: String(err?.message || '设备列表加载失败') }
    }),
    washOrders(token, 1, 20).catch((err: any) => {
      if (err?.status === 401) throw err
      return { __loadError: String(err?.message || '订单列表加载失败') }
    }),
  ])
  const devicesFailed = Boolean(devicesRes && !Array.isArray(devicesRes) && '__loadError' in (devicesRes as object))
  const ordersFailed = Boolean(ordersRes && !('orders' in (ordersRes as object)))
  const rawDevices = !devicesFailed && Array.isArray(devicesRes) ? devicesRes : []
  return {
    user: { id: String(info?.id || ''), phone: String(info?.phone || ''), balance: String(info?.balance || '0') },
    devices: rawDevices.map((d: any) => ({
      goodsId: Number(d.goodsId) || 0,
      goodsName: String(d.goodsName || '洗衣机'),
      orgName: String(d.orgName || ''),
      workStatus: Number(d.workStatus) || 0,
    })),
    devicesError: devicesFailed ? String((devicesRes as any).__loadError) : null,
    devicesLoaded: !devicesFailed,
    orders: !ordersFailed ? (ordersRes as { orders: ReturnType<typeof mapWashOrderRow>[] }).orders : [],
    ordersError: ordersFailed ? String((ordersRes as any).__loadError) : null,
    ordersLoaded: !ordersFailed,
    orderHasMore: !ordersFailed ? Boolean((ordersRes as { orderHasMore: boolean }).orderHasMore) : false,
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
    washReq('/goods/attachList/v3', [['goodsId', String(goodsId)], ['token', token]], token).catch((err: any) => {
      if (err?.status === 401) throw err
      return []
    }),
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

// ---------------- 待核对洗衣订单本地账本（与 Android WashTradeJournal 对齐） ----------------

const WASH_PENDING_TRADE_KEY = 'nishi.wash.pendingTrade.v1'
const WASH_PENDING_TRADE_PREFIX = 'nishi.wash.pendingTrade.v1.'

export interface PendingWashTradeRecord {
  id: string
  phoneKey: string
  device: string
  references: string[]
  createdAt: number
  stage: 'reserved' | 'created'
}

export type WashReconcileOutcome = 'RESOLVED' | 'MATCHED_PENDING' | 'UNMATCHED'

function washJournalPhoneKey(): string {
  const sess = getWashSession()
  const seed = sess?.phone || sess?.token || ''
  // FNV-1a 32-bit 同步哈希：按手机号绑定账户，token 轮换不影响恢复，也不落盘明文手机号/token。
  let h = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

function washJournalStorageKey(phoneKey = washJournalPhoneKey()): string {
  return WASH_PENDING_TRADE_PREFIX + phoneKey
}

function newWashJournalId(): string {
  try {
    if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID()
  } catch { /* ignore */ }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function normalizePendingWashRecord(v: any): PendingWashTradeRecord | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  if (typeof v.id !== 'string' || !v.id) return null
  if (typeof v.phoneKey !== 'string' || !v.phoneKey) return null
  if (!Array.isArray(v.references)) return null
  if (v.stage !== 'reserved' && v.stage !== 'created') return null
  return {
    id: v.id,
    phoneKey: v.phoneKey,
    device: String(v.device ?? ''),
    references: v.references.map((r: unknown) => String(r).trim()).filter(Boolean),
    createdAt: Number(v.createdAt) || 0,
    stage: v.stage,
  }
}

function parseWashJournalAtKey(ls: Storage, key: string): { record: PendingWashTradeRecord | null; unavailable: boolean } {
  const raw = ls.getItem(key)
  if (raw === null) return { record: null, unavailable: false }
  const parsed = normalizePendingWashRecord(JSON.parse(raw))
  if (!parsed) return { record: null, unavailable: true }
  return { record: parsed, unavailable: false }
}

/** 将旧的单一全局 key 迁移到按账户隔离的 key；损坏的旧数据原样保留但绝不阻塞当前账户。 */
function migrateLegacyWashJournal(ls: Storage, accountKey: string, phoneKey: string) {
  try {
    const legacyRaw = ls.getItem(WASH_PENDING_TRADE_KEY)
    if (legacyRaw === null) return
    const rec = normalizePendingWashRecord(JSON.parse(legacyRaw))
    if (!rec) return
    if (rec.phoneKey === phoneKey) {
      if (ls.getItem(accountKey) === null) {
        ls.setItem(accountKey, JSON.stringify(rec))
        ls.removeItem(WASH_PENDING_TRADE_KEY)
      }
    } else {
      const otherKey = washJournalStorageKey(rec.phoneKey)
      if (ls.getItem(otherKey) === null) {
        ls.setItem(otherKey, JSON.stringify(rec))
        ls.removeItem(WASH_PENDING_TRADE_KEY)
      }
    }
  } catch { /* 迁移失败不影响当前账户 key 的读取 */ }
}

function readWashJournalRaw(): { record: PendingWashTradeRecord | null; unavailable: boolean } {
  try {
    const ls = globalThis.localStorage
    if (!ls) return { record: null, unavailable: true }
    const phoneKey = washJournalPhoneKey()
    const key = washJournalStorageKey(phoneKey)
    migrateLegacyWashJournal(ls, key, phoneKey)
    return parseWashJournalAtKey(ls, key)
  } catch {
    return { record: null, unavailable: true }
  }
}

function writeWashJournalRaw(record: PendingWashTradeRecord | null) {
  // 故意不用吞异常的 storageSet：落盘失败必须阻止下单（对齐 Android writeFailurePreventsTradeCreation）。
  const ls = globalThis.localStorage
  if (!ls) throw new Error('无法保存待核对订单记录，已暂停下单')
  const key = washJournalStorageKey(record?.phoneKey || washJournalPhoneKey())
  if (record === null) ls.removeItem(key)
  else ls.setItem(key, JSON.stringify(record))
  try {
    const verify = parseWashJournalAtKey(ls, key)
    if (verify.unavailable || (record === null ? verify.record !== null : verify.record?.id !== record.id)) {
      throw new Error('无法保存待核对订单记录，已暂停下单')
    }
  } catch (e) {
    if (e instanceof Error && e.message.includes('无法保存待核对订单记录')) throw e
    throw new Error('无法保存待核对订单记录，已暂停下单')
  }
}

export function getPendingWashTrade(): { record: PendingWashTradeRecord | null; unavailable: boolean } {
  const { record, unavailable } = readWashJournalRaw()
  if (unavailable || !record) return { record: null, unavailable }
  if (record.phoneKey !== washJournalPhoneKey()) return { record: null, unavailable: false }
  return { record, unavailable: false }
}

function reserveWashTrade(device: string | number): PendingWashTradeRecord {
  // 同步临界区：先读后写之间无 await，同标签页内原子执行；跨标签页先落盘者胜出。
  const existing = readWashJournalRaw()
  if (existing.unavailable) throw new Error('无法安全读取待核对订单记录，已暂停下单')
  if (existing.record) {
    throw new Error('存在上一笔待核对订单，请先核对历史订单后再下单')
  }
  const record: PendingWashTradeRecord = {
    id: newWashJournalId(),
    phoneKey: washJournalPhoneKey(),
    device: String(device),
    references: [],
    createdAt: Date.now(),
    stage: 'reserved',
  }
  writeWashJournalRaw(record)
  return record
}

function attachWashTrade(reservation: PendingWashTradeRecord, references: string[]): PendingWashTradeRecord {
  const current = readWashJournalRaw()
  if (current.unavailable || !current.record || current.record.id !== reservation.id) {
    throw new Error('待核对订单记录已变化，请先核对历史订单')
  }
  const refs = [...new Set(references.map(s => String(s).trim()).filter(Boolean))]
  if (!refs.length) throw new Error('订单编号未确认')
  const updated: PendingWashTradeRecord = { ...current.record, references: refs, stage: 'created' }
  writeWashJournalRaw(updated)
  return updated
}

function releaseWashTrade(expectedId: string): boolean {
  const current = readWashJournalRaw()
  if (current.unavailable || !current.record || current.record.id !== expectedId) return false
  writeWashJournalRaw(null)
  return true
}

function isWashResolvedStatus(status: unknown): boolean {
  return [1, 2, 3, 4].includes(Number(status))
}

export interface WashReconcileResult {
  rows: ReturnType<typeof mapWashOrderRow>[]
  matched: ReturnType<typeof mapWashOrderRow>[]
  outcome: WashReconcileOutcome
  resolved: boolean
  released: boolean
  canConfirmMissing: boolean
  unavailable: boolean
}

export async function reconcilePendingWashTrade(): Promise<WashReconcileResult> {
  const pending = getPendingWashTrade()
  if (pending.unavailable) {
    const sess = getWashSession()
    if (!sess) throw Object.assign(new Error('请先登录校园洗衣账号'), { status: 401 })
    // 账本损坏时仍拉取实时订单列表供 UI 展示核对，但绝不自动释放或允许一键解除。
    let rows: ReturnType<typeof mapWashOrderRow>[]
    try {
      rows = (await washOrders(sess.token, 1, 20)).orders
    } catch (err) {
      if ((err as any)?.status === 401) throw err
      return { rows: [], matched: [], outcome: 'UNMATCHED', resolved: false, released: false, canConfirmMissing: false, unavailable: true }
    }
    return { rows, matched: [], outcome: 'UNMATCHED', resolved: false, released: false, canConfirmMissing: false, unavailable: true }
  }
  if (!pending.record) {
    return { rows: [], matched: [], outcome: 'UNMATCHED', resolved: false, released: false, canConfirmMissing: false, unavailable: false }
  }
  const sess = getWashSession()
  if (!sess) throw Object.assign(new Error('请先登录校园洗衣账号'), { status: 401 })
  const record = pending.record

  let rows: ReturnType<typeof mapWashOrderRow>[]
  try {
    // 直连 /order/list（不经 washHome 缓存/降级），取 20 条与 Android 一致；绝不调用 /trade/create 或 prePay。
    rows = (await washOrders(sess.token, 1, 20)).orders
  } catch (err) {
    if ((err as any)?.status === 401) throw err
    return { rows: [], matched: [], outcome: 'UNMATCHED', resolved: false, released: false, canConfirmMissing: false, unavailable: true }
  }

  const refs = record.references.map(r => String(r).trim()).filter(Boolean)
  const matches = (o: { id?: unknown; orderNo?: unknown } | null | undefined): boolean => Boolean(
    o && ((o.id && refs.includes(String(o.id).trim())) || (o.orderNo && refs.includes(String(o.orderNo).trim()))),
  )
  const matched = rows.filter(o => matches(o))
  let outcome: WashReconcileOutcome = 'UNMATCHED'
  if (matched.length > 0) {
    outcome = matched.every(o => isWashResolvedStatus(o.orderStatus)) ? 'RESOLVED' : 'MATCHED_PENDING'
  } else if (refs.length > 0) {
    // 对齐 origin/main WashPendingReconcile.kt：列表未命中时遍历全部 references 回查 /order/detail。
    let sawMatchedPending = false
    for (const ref of record.references) {
      let detail: any
      try {
        detail = await washReq('/order/detail', [['orderId', ref], ['token', sess.token]], sess.token)
      } catch (err) {
        if ((err as any)?.status === 401) throw err
        continue
      }
      if (detail && matches(detail)) {
        const lineItems = Array.isArray(detail.lineItems) ? detail.lineItems : null
        const deviceMatches = !lineItems || lineItems.length === 0
          || lineItems.some((it: any) => String(it?.goodsId ?? '') === String(record.device))
        if (isWashResolvedStatus(detail.orderStatus) && deviceMatches) {
          outcome = 'RESOLVED'
          break
        }
        sawMatchedPending = true
      }
    }
    if (outcome !== 'RESOLVED') outcome = sawMatchedPending ? 'MATCHED_PENDING' : 'UNMATCHED'
  }

  let released = false
  if (outcome === 'RESOLVED' && getWashSession()?.token === sess.token) {
    try { released = releaseWashTrade(record.id) } catch { released = false }
  }
  const canConfirmMissing = outcome !== 'MATCHED_PENDING'
    && record.references.length === 0
    && rows.every(o => isWashResolvedStatus(o.orderStatus))

  return {
    rows,
    matched,
    outcome,
    resolved: outcome === 'RESOLVED',
    released,
    canConfirmMissing,
    unavailable: false,
  }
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
  const goodsNum = Number(goodsId)
  const skuNum = Number(skuId)
  if (!Number.isInteger(goodsNum) || goodsNum <= 0 || !Number.isInteger(skuNum) || skuNum <= 0) {
    throw new Error('设备或套餐参数无效')
  }
  // 已有待核对记录时在任何上游请求前快速失败（原子占位仍在 /trade/create 前的 reserveWashTrade 完成）。
  const priorJournal = getPendingWashTrade()
  if (priorJournal.unavailable) throw new Error('无法安全读取待核对订单记录，已暂停下单')
  if (priorJournal.record) throw new Error('存在上一笔待核对订单，请先核对历史订单后再下单')

  // 下单前重新拉取上游详情与 SKU，主 SKU/时长/品类/orgId 绝不盲信客户端；拉取失败直接关闭下单。
  let freshDetail: any
  let rawSkus: any
  try {
    ;[freshDetail, rawSkus] = await Promise.all([
      washReq('/goods/normal/details', [['goodsId', String(goodsId)], ['token', token]], token),
      washReq('/goods/normal/skus', [['goodsId', String(goodsId)], ['token', token]], token),
    ])
  } catch (err) {
    if ((err as any)?.status === 401) throw err
    throw Object.assign(new Error('设备信息获取失败，请稍后重试'), { uncertain: Boolean((err as any)?.uncertain) })
  }

  const allSkus = Array.isArray(rawSkus) ? rawSkus.map(mapWashSku) : []
  const primarySku = allSkus.find(s => s.skuId === skuNum)
  if (!primarySku || primarySku.isAddon) throw new Error('设备或套餐已变化，请重新选择')

  const categoryCode = normalizeWashCategory(freshDetail?.categoryCode)
  const timed = primarySku.timeTiers.length > 0 || isTimedWashCategory(categoryCode)
  let quantity = '1'
  let promotions = '[]'
  if (timed) {
    if (!primarySku.portAvailable) throw new Error('这个出风口暂不可用')
    const m = Number(body?.minutes)
    if (!Number.isInteger(m) || m <= 0) throw new Error('请选择时长')
    if (!primarySku.timeTiers.some(t => t.minutes === m && t.enabled)) throw new Error('请选择能用的时长')
    quantity = String(m)
  } else {
    const rawOrgId = freshDetail?.orgId
    const orgId = rawOrgId !== undefined && rawOrgId !== null ? String(rawOrgId) : ''
    if (orgId) {
      promotions = JSON.stringify([{
        assetId: '0', oldPromotionId: '3482', orgId, promotionId: '0', promotionType: '4',
      }])
    }
  }

  const requestedSkuAddons = Array.isArray(body?.addonSkuIds) ? body.addonSkuIds.map(v => Number(v)).filter(n => Number.isInteger(n) && n > 0) : []
  const requestedOfficialAddons = Array.isArray(body?.officialAddonSkuIds) ? body.officialAddonSkuIds.map(v => String(v).trim()).filter(Boolean) : []
  const items: Record<string, string>[] = [{
    goodsId: String(goodsId), skuId: String(skuId), amount: quantity, num: quantity, soldType: '1',
  }]

  // 加购严格对齐 Android：只有非计时单且当前 SKU 支持加购时才放进 items。
  // 官方加购必须在 reserveWashTrade 之前完成拉取与校验：401 或所选加购缺失绝不静默降级成无加购下单。
  if (!timed && (requestedSkuAddons.length || requestedOfficialAddons.length) && supportsWashAddons(primarySku)) {
    let official: WashOfficialAddon[] = []
    if (requestedOfficialAddons.length) {
      let attachList: unknown
      try {
        attachList = await washReq('/goods/attachList/v3', [['goodsId', String(goodsId)], ['token', token]], token)
      } catch (err) {
        if ((err as any)?.status === 401) throw err
        throw new Error('洗护用品信息获取失败，请重试或取消勾选后下单')
      }
      official = parseWashOfficialAddons(attachList)
      for (const addonSku of requestedOfficialAddons) {
        if (!official.some(a => a.skuId === addonSku)) {
          throw new Error('所选洗护用品已失效，请刷新后重新选择')
        }
      }
    }
    const addedKeys = new Set<string>()
    for (const addonId of requestedSkuAddons) {
      const addon = allSkus.find(s => s.isAddon && s.skuId === addonId && s.skuId !== skuNum)
      if (!addon || (addon.stockState !== null && addon.stockState !== 1)) continue
      const key = `sku:${addon.skuId}`
      if (addedKeys.has(key)) continue
      addedKeys.add(key)
      items.push({ goodsId: String(goodsId), skuId: String(addon.skuId), amount: '1', num: '1', soldType: '1' })
    }
    for (const addonSku of requestedOfficialAddons) {
      const addon = official.find(a => a.skuId === addonSku)
      if (!addon) continue
      const key = `${addon.goodsId}:${addon.skuId}`
      if (addedKeys.has(key)) continue
      addedKeys.add(key)
      items.push({ goodsId: addon.goodsId, skuId: addon.skuId, amount: String(addon.copyCount), num: '1', soldType: '1' })
    }
  }

  // 所有本地校验通过后才登记待核对记录（在任何上游请求前拦截重复下单）；
  // 注意 reserveWashTrade 同步执行，确保双标签页并发时第二个请求在 /trade/create 前失败。
  const reservation = reserveWashTrade(String(goodsNum))
  let created = false
  let orderId = ''
  let tradeNo = ''
  let orderNo = ''
  try {
    const trade = await washReq('/trade/create', [['promotions', promotions], ['items', JSON.stringify(items)], ['token', token]], token)
    created = true
    orderId = String(trade?.orderId || '')
    tradeNo = String(trade?.tradeNo || '')
    orderNo = String(trade?.orderId || trade?.tradeNo || '')
    const refs = [...new Set([orderId.trim(), tradeNo.trim()].filter(Boolean))]
    if (!orderNo || !refs.length) {
      throw Object.assign(new Error('创建洗衣订单失败，请先核对历史订单'), { uncertain: true })
    }
    // 先记录订单引用再请求支付参数：prePay 失败也能凭 orderNo 走历史订单「去支付」。
    attachWashTrade(reservation, refs)
    const { prepayParam } = await washPrepay(token, orderNo)
    // 正常返回 prepayParam 时不立即释放 journal：待 /order/list 显示 orderStatus in 1..3 后由 reconcile 自动释放，
    // 这样支付未完成或结果未知期间仍禁止再开新单，避免重复付款。
    return {
      orderNo,
      orderId,
      tradeNo,
      prepayParam,
    }
  } catch (err) {
    const e = err instanceof Error ? err : new Error(String(err))
    if (created) {
      // create 已成功但 prePay 失败：抛出携带 orderNo/orderCreated 的错误，绝不自动重试 /trade/create。
      // 订单列表核对前保留账本，防止重复下单。
      throw Object.assign(e, { orderNo, orderId, orderCreated: true })
    }
    // 显式服务端业务拒绝（非 uncertain 且带业务 code）：上游未创建订单，释放占位避免 phantom 锁死账户。
    // 网络/超时/5xx/JSON 解析失败（uncertain=true）保留 reserved 账本供 reconcile 核对。
    const errCode = (err as any)?.code
    const hasExplicitCode = errCode !== undefined && errCode !== null && errCode !== ''
    if (!created && hasExplicitCode && !(err as any)?.uncertain) {
      try { releaseWashTrade(reservation.id) } catch { /* 释放失败时保留账本，仍可人工核对 */ }
    }
    throw e
  }
}

// ---------------- PU 口袋（浏览器直连不发送自定义 X-Sign/User-Agent，官方接口已验证放行） ----------------

function throwPocketExpired(session: PocketLocalSession['session']): never {
  if (session && getPocketLocal()?.session?.lutToken !== session.lutToken) {
    throw Object.assign(new Error('PU 账号已切换，请刷新页面'), { status: 409 })
  }
  if (session) setPocketLocal(null)
  throw Object.assign(new Error('PU 口袋登录已过期，请重新登录'), { status: 401 })
}

function pocketEnsureOk(json: any, session: PocketLocalSession['session']) {
  if (!json || typeof json !== 'object') throw new Error('PU 口袋返回格式异常')
  const code = String(json.code ?? '')
  const msg = String(json.message || json.msg || '').trim()
  if (code === '401' || msg.includes('Please Login') || msg.includes('登录已过期') || (code === '00001' && msg.includes('认证'))) {
    throwPocketExpired(session)
  }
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
  if (res.status === 401) throwPocketExpired(session)
  if (!res.ok) throw new Error(`PU 口袋服务暂时不可用（HTTP ${res.status}）`)
  const result = await res.json()
  if (session && getPocketLocal()?.session?.lutToken !== session.lutToken) {
    throw Object.assign(new Error('PU 账号已切换，请刷新页面'), { status: 409 })
  }
  return pocketEnsureOk(result, session)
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
  const id = extractPocketActivityId(trimmed, globalThis.location?.origin)
  if (id) {
    const code = /^xyhui:\/\/(activity|event)\/\d+\/(\d+)/i.exec(trimmed)
    const kind = /^xyhui:\/\/event\//i.test(trimmed) ? 'event' : 'activity'
    return {
      kind, raw: trimmed, uid: '', name: '', timestamp: code ? Number(code[2]) : null,
      activityId: id, url: /^https?:\/\//i.test(trimmed) ? trimmed : '',
    }
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return { kind: 'url', raw: trimmed, uid: '', name: '', timestamp: null, activityId: null, url: trimmed }
  }
  return { kind: 'text', raw: trimmed, uid: '', name: '', timestamp: null, activityId: null, url: '' }
}

function pocketId(value: unknown) {
  const id = activityId(value)
  if (!id) throw new Error('无效的 PU 编号')
  return id
}

function extractTodoTotal(res: any) {
  return pageInfo(res, 1, 1).total ?? pocketList(res).length
}

// Optional panels may be unavailable for this account. Authentication failures
// must still reach the caller and must never be rendered as an empty list.
function optionalPocket(err: unknown): null {
  const status = (err as { status?: number })?.status
  if (status === 401 || status === 409) throw err
  return null
}

export async function handleDirectServiceApi<T = Record<string, unknown>>(path: string, body: any = {}): Promise<T> {
  try {
    if (path.startsWith('/api/pocket/credit/')) {
      const sess = getPocketLocal()?.session
      if (!sess) throw Object.assign(new Error('请先登录 PU 口袋账号'), { status: 401 })
      const { pocketCredit } = await import('./pocket/creditApi.ts')
      return await pocketCredit(path, body, (method, endpoint, payload) => {
        if (getPocketLocal()?.session?.lutToken !== sess.lutToken) throw new Error('账号已切换，已停止操作')
        return pocketCall(method, endpoint, sess, payload)
      }, optionalPocket) as T
    }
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
      case '/api/wash/orders': {
        const sess = getWashSession()
        if (!sess) throw Object.assign(new Error('请先登录校园洗衣账号'), { status: 401 })
        const page = Number(body?.page)
        return { ok: true, ...(await washOrders(sess.token, Number.isFinite(page) && page > 0 ? Math.floor(page) : 1, 20)) } as T
      }
      case '/api/wash/reconcile': {
        const sess = getWashSession()
        if (!sess) throw Object.assign(new Error('请先登录校园洗衣账号'), { status: 401 })
        return { ok: true, ...(await reconcilePendingWashTrade()) } as T
      }
      case '/api/wash/release-pending': {
        const sess = getWashSession()
        if (!sess) throw Object.assign(new Error('请先登录校园洗衣账号'), { status: 401 })
        const current = getPendingWashTrade()
        if (current.unavailable) {
          // 损坏账本仅在用户显式 confirm + clearUnreadable、实时订单全部终态且会话未变时清除当前账户 key。
          if (body?.confirm !== true || body?.clearUnreadable !== true) return { ok: true, released: false } as T
          const beforeSess = getWashSession()
          let rows: ReturnType<typeof mapWashOrderRow>[]
          try {
            rows = (await washOrders(sess.token, 1, 20)).orders
          } catch (err) {
            if ((err as any)?.status === 401) throw err
            return { ok: true, released: false } as T
          }
          if (rows.some(o => !isWashResolvedStatus(o.orderStatus))) return { ok: true, released: false } as T
          const afterSess = getWashSession()
          if (!beforeSess || !afterSess || beforeSess.token !== afterSess.token || beforeSess.phone !== afterSess.phone) {
            return { ok: true, released: false } as T
          }
          try {
            globalThis.localStorage?.removeItem(washJournalStorageKey(washJournalPhoneKey()))
          } catch {
            return { ok: true, released: false } as T
          }
          return { ok: true, released: true } as T
        }
        if (!current.record) return { ok: true, released: false } as T
        const rec = current.record
        if (body?.confirm !== true) return { ok: true, released: false } as T
        if (body?.expectedId !== undefined && body?.expectedId !== null && String(body.expectedId) !== rec.id) {
          return { ok: true, released: false } as T
        }
        if (rec.references.length !== 0) return { ok: true, released: false } as T
        // 释放前必须实时复核上游订单列表：拉取失败或存在待支付(orderStatus===0)订单都绝不释放。
        let rows: ReturnType<typeof mapWashOrderRow>[]
        try {
          rows = (await washOrders(sess.token, 1, 20)).orders
        } catch (err) {
          if ((err as any)?.status === 401) throw err
          return { ok: true, released: false } as T
        }
        if (rows.some(o => !isWashResolvedStatus(o.orderStatus))) return { ok: true, released: false } as T
        // 二次确认账本与会话未被其他请求变更。
        const latestSess = getWashSession()
        if (!latestSess || latestSess.token !== sess.token || latestSess.phone !== sess.phone) {
          return { ok: true, released: false } as T
        }
        const latest = getPendingWashTrade()
        if (latest.unavailable || !latest.record || latest.record.id !== rec.id || latest.record.references.length !== 0) {
          return { ok: true, released: false } as T
        }
        let released = false
        try { released = releaseWashTrade(rec.id) } catch { released = false }
        return { ok: true, released } as T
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
        const page = activityId(body.page) ?? 1
        const todoKindMap: Record<string, string> = { 待签到: 'signInTodo', 待签退: 'signOutTodo', 待评价: 'evaluate' }
        const listReq = body.statsOnly ? Promise.resolve(null) : kind === '校园活动'
          ? pocketCall('POST', 'apis/activity/list', sess, { page, limit: 20, ...(body.title ? { title: String(body.title) } : {}) })
          : kind === '我的收藏'
            ? pocketCall('GET', `apis/activity/collect/list?page=${page}&limit=20`, sess)
            : todoKindMap[kind]
              ? pocketCall('POST', `apis/todo/${todoKindMap[kind]}`, sess, { page, limit: 20 })
              : pocketCall('POST', 'apis/activity/myList/new', sess, { type: ({ 未开始: 1, 进行中: 2, 已结束: 3, 已完结: 4 } as Record<string, number>)[kind] || 1, page, limit: 20 })

        if (page > 1 || body.listOnly) {
          const res = await listReq
          return { ok: true, activities: activityRows(res), ...pageInfo(res, page) } as T
        }
        const [pcInfo, actRes, signInRes, signOutRes, evalRes] = await Promise.all([
          pocketCall('POST', 'apis/user/pc-info', sess, {}).catch(optionalPocket),
          listReq,
          pocketCall('POST', 'apis/todo/signInTodo', sess, { page: 1, limit: 1 }).catch(optionalPocket),
          pocketCall('POST', 'apis/todo/signOutTodo', sess, { page: 1, limit: 1 }).catch(optionalPocket),
          pocketCall('POST', 'apis/todo/evaluate', sess, { page: 1, limit: 1 }).catch(optionalPocket),
        ])
        const info = pcInfo?.data || {}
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
          activities: activityRows(actRes), ...pageInfo(actRes, page),
        } as T
      }
      case '/api/pocket/calendar': {
        const sess = getPocketLocal()?.session
        if (!sess) throw Object.assign(new Error('请先登录 PU 口袋账号'), { status: 401 })
        const year = Number(body.year) || new Date().getFullYear()
        const month = Number(body.month) || (new Date().getMonth() + 1)
        const startSec = Math.floor(Date.UTC(year, month - 1, 1, -8, 0, 0) / 1000)
        const endSec = Math.floor(Date.UTC(year, month, 1, -8, 0, 0) / 1000) - 1
        const page = activityId(body.page) ?? 1
        const actRes = await pocketCall('POST', 'apis/activity/list', sess, {
          page, limit: 100, startTime: startSec, endTime: endSec, my: body.mine ? 1 : 0,
        })
        return { ok: true, activities: activityRows(actRes), ...pageInfo(actRes, page, 100) } as T
      }
      case '/api/pocket/tribes': {
        const sess = getPocketLocal()?.session
        if (!sess) throw Object.assign(new Error('请先登录 PU 口袋账号'), { status: 401 })
        const page = activityId(body.page) ?? 1
        const reqBody: Record<string, unknown> = { page, limit: 20 }
        if (String(body.title || '').trim()) reqBody.title = String(body.title).trim()
        const res = await pocketCall('POST', 'apis/tribe/list', sess, reqBody)
        const list = pocketList(res)
        return {
          ok: true,
          ...pageInfo(res, page),
          tribes: list.map(t => ({
            id: activityId(t.id || t.tribeId || t.tribeID),
            college: String(t.college || ''), activityCount: String(t.activeNum ?? ''),
            name: String(t.name || t.title || ''),
            category: String(t.categoryName || t.typeName || t.catName || ''),
            memberCount: String(t.memberCount ?? t.userCount ?? t.joinCount ?? ''),
            summary: plainText(t.intro || t.description || t.desc || ''),
            joined: Number(t.isJoin) === 1 || Number(t.joined) === 1 || Number(t.joinStatus) === 3,
          })).filter(t => t.id),
        } as T
      }
      case '/api/pocket/tribe-detail': {
        const sess = getPocketLocal()?.session
        if (!sess) throw Object.assign(new Error('请先登录 PU 口袋账号'), { status: 401 })
        const id = pocketId(body.id)
        const [infoRes, joinRes] = await Promise.all([
          pocketCall('POST', 'apis/tribe/info', sess, { tribeID: id }),
          pocketCall('POST', 'apis/tribe/joinInfo', sess, { tribeId: id }).catch(optionalPocket),
        ])
        const d = infoRes?.data || {}
        const member = Number(d.joinStatus) === 3 || Number(d.isJoin) === 1 || Number(d.joined) === 1
        const pending = !member && joinRes?.data && typeof joinRes.data === 'object' && !Array.isArray(joinRes.data)
        if (d.id && activityId(d.id) !== id) throw new Error('部落编号不一致，请重新打开')
        return {
          ok: true,
          tribe: {
            id: Number(d.id || id),
            name: String(d.name || d.title || ''),
            category: String(d.categoryName || d.typeName || ''),
            memberCount: String(d.memberCount ?? d.userCount ?? ''),
            college: String(d.college || ''), activityCount: String(d.activeNum ?? ''),
            summary: plainText(d.intro || d.description || d.content || d.remark || ''),
            leader: String(d.adminName || d.creatorName || ''),
            joinStatus: member ? 'member' : pending ? 'pending' : 'new',
            joinStatusText: member ? '已加入' : pending ? '申请中' : '未加入',
          },
        } as T
      }
      case '/api/pocket/tribe-action': {
        const sess = getPocketLocal()?.session
        if (!sess) throw Object.assign(new Error('请先登录 PU 口袋账号'), { status: 401 })
        const id = pocketId(body.id)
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
        const page = activityId(body.page) ?? 1
        const [sysRes, schoolRes] = await Promise.all([
          pocketCall('POST', 'apis/msg/notify/list', sess, { page, limit: 20 }).catch(optionalPocket),
          pocketCall('POST', 'apis/msg/list', sess, { page, limit: 20 }).catch(optionalPocket),
        ])
        if (!sysRes && !schoolRes) throw new Error('消息暂时不可用，请稍后刷新')
        const mapMsg = (m: any, kind: string) => {
          const time = String(m.updatedAt || m.createdAt || m.createTime || m.ctime || m.time || '')
          const title = String(m.title || m.typeName || (kind === '系统' ? '系统提醒' : '校园消息'))
          return {
            id: kind + ':' + (m.id || m.msgId || [m.code, title, time].join(':')), kind, title, time,
            content: plainText(m.content || m.shortX || m.desc || m.message), unread: Number(m.isRead) === 1,
            activityId: activityId(m.activityId || m.relationId),
          }
        }
        const messages = [
          ...pocketList(sysRes).map(m => mapMsg(m, '系统')),
          ...pocketList(schoolRes).map(m => mapMsg(m, '校园')),
        ].sort((a, b) => b.time.localeCompare(a.time))
        return {
          ok: true, messages, more: pageInfo(sysRes, page).more || pageInfo(schoolRes, page).more,
          partial: !sysRes || !schoolRes,
        } as T
      }
      case '/api/pocket/can-sign': {
        const sess = getPocketLocal()?.session
        if (!sess) throw Object.assign(new Error('请先登录 PU 口袋账号'), { status: 401 })
        const res = await pocketCall('GET', 'apis/activity/canSignList', sess)
        return { ok: true, activities: activityRows(res) } as T
      }
      case '/api/pocket/members':
      case '/api/pocket/notices':
      case '/api/pocket/sign-record': {
        const sess = getPocketLocal()?.session
        if (!sess) throw Object.assign(new Error('请先登录 PU 口袋账号'), { status: 401 })
        const activityIdValue = pocketId(body.id)
        if (path === '/api/pocket/sign-record') {
          const res = await pocketCall('POST', 'apis/activity/sign/result', sess, { activityId: activityIdValue })
          return { ok: true, record: pocketSignRecord(res.data || {}) } as T
        }
        const page = activityId(body.page) ?? 1
        const members = path === '/api/pocket/members'
        const res = await pocketCall('POST', members ? 'apis/activity/member' : 'apis/activity/news/list', sess, {
          activityId: activityIdValue, page, limit: 20,
        })
        return { ok: true, items: members ? pocketMembers(res) : pocketNotices(res), ...pageInfo(res, page) } as T
      }
      case '/api/pocket/activity': {
        const sess = getPocketLocal()?.session
        if (!sess) throw Object.assign(new Error('请先登录 PU 口袋账号'), { status: 401 })
        const id = pocketId(body.id)
        const json = await pocketCall('POST', 'apis/activity/info', sess, { id })
        const detail = pocketDetail(json.data, id)
        // Opening a link must not wait for optional, sometimes restricted, subpages.
        if (body.summaryOnly) return { ok: true, detail } as T
        const [signRes, newsRes] = await Promise.all([
          pocketCall('POST', 'apis/activity/sign/result', sess, { activityId: id }).catch(optionalPocket),
          pocketCall('POST', 'apis/activity/news/list', sess, { activityId: id, page: 1, limit: 20 }).catch(optionalPocket),
        ])
        return { ok: true, detail: {
          ...detail, signRecord: pocketSignRecord(signRes?.data || {}), notices: pocketNotices(newsRes),
        } } as T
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
        const cfg = Object.hasOwn(map, body.event) ? map[body.event] : undefined
        if (!cfg) throw new Error('不支持的活动操作')
        const args: Record<string, unknown> = { activityId: pocketId(body.id) }
        if (body.event === 'signIn' || body.event === 'signOut') {
          if (!String(body.input || '').trim()) throw new Error('请填写签到地点')
          args.signInAddress = String(body.input).trim()
        }
        if (body.event === 'cancelApply') {
          if (!String(body.input || '').trim()) throw new Error('请填写取消原因')
          args.reason = String(body.input).trim()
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
    const hasWashToken = Boolean(err && typeof err === 'object' && 'washToken' in (err as any))
    const failedWashToken = (err as any)?.washToken
    // 登录态失效时同步清理本地缓存：必须匹配失败请求的 token，避免旧会话响应或短信/登录(token='')误删当前 token。
    if (msg.includes('洗衣账户登录已失效')) {
      if (hasWashToken) {
        if (failedWashToken && getWashSession()?.token === failedWashToken) setWashSession(null)
      } else if ((err as any)?.status === 401) {
        setWashSession(null)
      }
    }
    const explicitStatus = Number((err as any)?.status)
    const status = explicitStatus > 0
      ? explicitStatus
      : (/洗衣账户登录已失效|请先登录校园洗衣账号|PU 口袋登录已过期/.test(msg) ? 401 : 400)
    throw Object.assign(err instanceof Error ? err : new Error(msg), { status })
  }
}

export function isDirectServicePath(path: string): boolean {
  return path.startsWith('/api/wash/') || path.startsWith('/api/pocket/')
}
