/**
 * PU 口袋（第二课堂）只读协议层的最小移植。
 *
 * 来源：iOS NishiCore `PocketClient.swift` / `PocketProtocol.swift` 与 Android
 * `data/pocket/PocketApi.kt` / `PocketProtocol.kt`（两者同一套接口）。
 * 仅协议：登录、短信挑战、activities / activity 的请求与解析。无 UI、无视图状态。
 * 所有网络经注入的 PocketWire；所有 X-Sign 经注入的 PocketSigner；不打印凭据。
 *
 * 真实账号/真实服务调用均未做事；本文件不含任何伪造账号或成功响应。
 */

export const POCKET_SCHOOL_NAME: string = '郑州师范学院'
export const POCKET_USER_AGENT: string = 'client:Android version:7.1.39 Product:Pixel 6 OsVersion:12'
export const POCKET_DEVICE: string = 'app'
export const POCKET_LUT_BASE: string = 'https://apis.pocketuni.net/'
export const POCKET_LEGACY_BASE: string = 'https://pocketuni.net'
export const POCKET_MAX_BODY: number = 1500000

/** iOS PocketSign.key / Android PocketSign.KEY (public app protocol key, not a user secret). */
export const POCKET_SIGN_KEY: number[] = [
  0x79, 0x79, 0x00, 0x13, 0x05, 0x31, 0x02, 0x2b,
  0x0d, 0x11, 0x0b, 0x09, 0x04, 0x1d, 0x3c, 0x0b
]

export type PocketFailureKind = 'message' | 'auth' | 'transient'

/** Mirrors iOS PocketError (.message / .auth / .transient): message text is the user-facing text. */
export class PocketError extends Error {
  kind: PocketFailureKind = 'message'

  constructor(kind: PocketFailureKind, text: string) {
    super(text)
    this.name = 'PocketError'
    this.kind = kind
  }

  get isAuth(): boolean { return this.kind === 'auth' }
  get isTransient(): boolean { return this.kind === 'transient' }
}

export function pocketMessage(text: string): PocketError { return new PocketError('message', text) }
export function pocketAuth(text: string): PocketError { return new PocketError('auth', text) }
export function pocketTransient(text: string): PocketError { return new PocketError('transient', text) }

export function pocketFailureKind(error: unknown): string {
  return error instanceof PocketError ? error.kind : 'unknown'
}

export class PocketSchool {
  id: string = ''
  name: string = ''
  code: string = ''
}

export class PocketSession {
  lutToken: string = ''
  goId: string = ''
  oauthToken: string = ''
  oauthSecret: string = ''
  uid: string = ''
  userName: string = ''
  realname: string = ''
  avatarUrl: string = ''
  schoolGoId: string = ''
  schoolCode: string = ''
  schoolName: string = POCKET_SCHOOL_NAME

  ready(): boolean {
    return this.lutToken !== '' && this.uid !== '' && this.schoolGoId !== '' && this.goId !== '' && this.goId !== '0'
  }
}

export class PocketAccountSnapshot {
  loggedIn: boolean = false
  studentId: string = ''
  realname: string = ''
  userName: string = ''
}

export class PocketSmsChallenge {
  phone: string = ''
  username: string = ''
  sid: string = ''
}

export class PocketActivity {
  id: number = 0
  name: string = ''
  address: string = ''
  startTime: string = ''
  endTime: string = ''
  statusName: string = ''
  credit: string = ''
  puAmount: string = ''
  joinUserCount: string = ''
  allowUserCount: string = ''
}

export class PocketPage<T> {
  items: T[] = []
  count: number = 0
  page: number = 0
  total: number = 0
}

export class PocketActivityDetail {
  id: number = 0
  name: string = ''
  address: string = ''
  startTime: string = ''
  endTime: string = ''
  statusName: string = ''
  credit: string = ''
  content: string = ''
  actionLabel: string = ''
  actionEvent: string = ''
  actionEnabled: boolean = false
  collected: boolean = false
  ruleName: string = ''
  puAmount: string = ''
  signInAddress: string = ''
  signOutAddress: string = ''
  needAudit: boolean = false
  categoryName: string = ''
  levelName: string = ''
  creatorName: string = ''
  joinStartTime: string = ''
  joinEndTime: string = ''
  duration: string = ''
  allowUserCount: string = ''
  joinUserCount: string = ''
  signInUserCount: string = ''
  signOutUserCount: string = ''
  endAtMillis: number = 0
  logoUrl: string = ''
  pictures: string[] = []
  signStartTime: string = ''
  signOutStartTime: string = ''
  signTypeName: string = ''
  signOutRule: string = ''
  newsTitle: string = ''
  newsContent: string = ''
  averageStar: string = ''
  joinScope: string = ''

  /** Keeps the same value used by PocketClient.authed() to decide an auth retry. */
  constructor() {}
}

export class PocketHttpRequest {
  method: string = 'GET'
  url: string = ''
  headers: Record<string, string> = {}
  body: string = ''

  constructor(method: string, url: string, headers: Record<string, string> = {}, body: string = '') {
    this.method = method
    this.url = url
    this.headers = headers
    this.body = body
  }
}

export class PocketHttpReply {
  status: number = 0
  body: string = ''
  constructor(status: number, body: string) { this.status = status; this.body = body }
}

export interface PocketWire {
  send(request: PocketHttpRequest): Promise<PocketHttpReply>
}

/** X-Sign is a fresh random-IV AES-128-CBC(PKCS7) token. Native crypto is injected. */
export interface PocketSigner {
  fresh(): Promise<string>
}

export class PocketStoredRecord {
  session: PocketSession = new PocketSession()
  studentId: string = ''
  password: string = ''
}

/** 内存会话存储接口。默认只存进程内，不写盘、不写日志。 */
export interface PocketSessionStore {
  load(): string
  save(serialized: string): void
  clear(): void
}

export class MemoryPocketSessionStore implements PocketSessionStore {
  private value: string = ''
  load(): string { return this.value }
  save(serialized: string): void { this.value = serialized }
  clear(): void { this.value = '' }
}

export function pocketIsPhone(account: string): boolean {
  return account.length === 11 && account.startsWith('1') && /^[0-9]+$/.test(account)
}

/** iOS PocketIdentity.academicStudentId: a phone-like schedule id defers to the teaching account. */
export function pocketAcademicStudentId(scheduleStudentId: string | undefined, teachingAccount: string | undefined): string {
  const fromSchedule: string = (scheduleStudentId ?? '').trim()
  const teaching: string = (teachingAccount ?? '').trim()
  if (fromSchedule !== '' && !pocketIsPhone(fromSchedule)) return fromSchedule
  return teaching
}

export function pocketText(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number') {
    if (Number.isInteger(value) && Math.abs(value) < 9007199254740991) return String(Math.trunc(value))
    return String(value)
  }
  if (typeof value === 'boolean') return value ? '1' : '0'
  return String(value)
}

export function pocketLong(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value)
  const n: number = Number(pocketText(value))
  return Number.isFinite(n) ? Math.trunc(n) : 0
}

function pocketDict(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function pocketList(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return []
  const out: Record<string, unknown>[] = []
  for (let i: number = 0; i < value.length; i++) {
    const item: Record<string, unknown> | undefined = pocketDict(value[i])
    if (item) out.push(item)
  }
  return out
}

export function pocketFlag(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  const s: string = pocketText(value).toLowerCase()
  return s === '1' || s === 'true'
}

function pocketErrorText(json: Record<string, unknown>): string {
  const code: string = pocketText(json['code'])
  let message: string = pocketText(json['message']).trim()
  if (message === '') message = pocketText(json['msg']).trim()
  if (code === '401' || message.includes('Please Login')) return '登录已过期，请重新输入密码'
  if (message !== '') return message
  if (code !== '') return '请求失败（' + code + '）'
  return 'PU 口袋暂时不可用'
}

function pocketIsAuthFailure(json: Record<string, unknown>, message: string): boolean {
  const code: string = pocketText(json['code'])
  return code === '401' || message.includes('登录已过期') || (code === '00001' && message.includes('认证'))
}

/** Mirror of PocketProtocol.pocketEnsureOk: code "0" is success; bad gateway -> transient. */
export function pocketEnsureOk(body: string): Record<string, unknown> {
  let parsed: unknown
  try { parsed = JSON.parse(body) as unknown } catch { throw pocketTransient('PU 口袋返回了无法识别的数据') }
  const json: Record<string, unknown> | undefined = pocketDict(parsed)
  if (!json) throw pocketTransient('PU 口袋返回了无法识别的数据')
  const code: string = pocketText(json['code'])
  if (code === '0') return json
  const message: string = pocketErrorText(json)
  if (pocketIsAuthFailure(json, message)) throw pocketAuth(message)
  throw pocketMessage(message)
}

export function pocketParseSchoolList(body: string): PocketSchool[] {
  const data: Record<string, unknown> | undefined = pocketDict(pocketEnsureOk(body)['data'])
  const list: Record<string, unknown>[] = pocketList(data === undefined ? undefined : data['list'])
  const out: PocketSchool[] = []
  for (let i: number = 0; i < list.length; i++) {
    const name: string = pocketText(list[i]['name']).trim()
    const id: string = pocketText(list[i]['id']).trim()
    if (name === '' || id === '') continue
    const school: PocketSchool = new PocketSchool()
    school.id = id; school.name = name
    out.push(school)
  }
  return out
}

export function pocketParseLegacySchoolCodes(body: string): Record<string, string> {
  const trimmed: string = body.trim()
  if (trimmed === '') return {}
  let raw: unknown
  try { raw = JSON.parse(trimmed) as unknown } catch { return {} }
  let array: unknown[] | undefined
  if (Array.isArray(raw)) array = raw
  else {
    const obj: Record<string, unknown> | undefined = pocketDict(raw)
    if (obj) {
      if (Array.isArray(obj['content'])) array = obj['content'] as unknown[]
      else {
        const data: Record<string, unknown> | undefined = pocketDict(obj['data'])
        if (data && Array.isArray(data['list'])) array = data['list'] as unknown[]
      }
    }
  }
  if (!array) return {}
  const codes: Record<string, string> = {}
  for (let i: number = 0; i < array.length; i++) {
    const item: Record<string, unknown> | undefined = pocketDict(array[i])
    if (!item) continue
    const name: string = pocketText(item['name']).trim()
    const code: string = pocketText(item['school']).trim()
    if (name !== '' && code !== '') codes[name] = code
  }
  return codes
}

export function pocketMergeSchoolCodes(schools: PocketSchool[], codes: Record<string, string>): PocketSchool[] {
  return schools.map((school: PocketSchool): PocketSchool => {
    const copy: PocketSchool = new PocketSchool()
    copy.id = school.id; copy.name = school.name
    copy.code = codes[school.name] ?? ''
    return copy
  })
}

export function pocketMatchSchool(schools: PocketSchool[]): PocketSchool | undefined {
  for (let i: number = 0; i < schools.length; i++) {
    if (schools[i].name.trim() === POCKET_SCHOOL_NAME) return schools[i]
  }
  return undefined
}

/** Exact field sets of iOS pocketLoginBody / Android loginBody. */
export function pocketLoginBody(account: string, password: string, sid: number, resolvedUserName: string = ''): Record<string, unknown> {
  if (pocketIsPhone(account)) {
    return { sid: sid, device: POCKET_DEVICE, phone: account, userName: resolvedUserName, password: password }
  }
  return { userName: account, password: password, sid: sid, device: POCKET_DEVICE }
}

/** Exact field set of iOS loginSms. */
export function pocketSmsLoginBody(phone: string, code: string, userName: string, sid: number): Record<string, unknown> {
  return { device: POCKET_DEVICE, type: 8, sid: sid, userName: userName, phone: phone, code: code }
}

/** Mutates `session` exactly like iOS pocketApplyLogin; returns a SMS challenge when required. */
export function pocketApplyLogin(session: PocketSession, body: string): PocketSmsChallenge | undefined {
  const json: Record<string, unknown> = pocketEnsureOk(body)
  const data: Record<string, unknown> = pocketDict(json['data']) ?? {}
  const mobile: Record<string, unknown> | undefined = pocketDict(data['mobileLogin'])
  if (mobile && Object.keys(mobile).length > 0 && pocketFlag(mobile['needCheck'])) {
    const challenge: PocketSmsChallenge = new PocketSmsChallenge()
    challenge.phone = pocketText(mobile['phone'])
    challenge.username = pocketText(mobile['username'])
    challenge.sid = pocketText(mobile['sid']) !== '' ? pocketText(mobile['sid']) : session.schoolGoId
    return challenge
  }
  session.lutToken = pocketText(data['token'])
  const sid: string = pocketText(data['sid']).trim()
  session.goId = sid !== '' ? sid : session.schoolGoId
  const old: Record<string, unknown> = pocketDict(data['oldUserInfo']) ?? {}
  session.oauthToken = pocketText(old['oauth_token'])
  session.oauthSecret = pocketText(old['oauth_token_secret'])
  const base: Record<string, unknown> = pocketDict(data['baseUserInfo']) ?? {}
  const avatar: Record<string, unknown> | undefined = pocketDict(base['avatar'])
  session.avatarUrl = avatar ? pocketText(avatar['url']) : ''
  session.realname = pocketText(base['realname'])
  session.uid = pocketText(base['id'])
  session.userName = pocketText(base['username'])
  if (session.uid === '' || session.userName === '') {
    const info: Record<string, unknown> = pocketDict(old['user_info']) ?? {}
    if (session.uid === '') session.uid = pocketText(info['uid'])
    if (session.userName === '') session.userName = pocketText(info['user_name']) !== '' ? pocketText(info['user_name']) : pocketText(info['username'])
  }
  if (session.uid === '') throw pocketMessage('登录成功但没有返回用户信息')
  if (session.goId === '' || session.goId === '0') throw pocketMessage('登录成功但没有学校编号')
  return undefined
}

/** Extract oauth_token / oauth_token_secret from the legacy login response (regex, like iOS/Android). */
export function pocketExtractOauth(body: string): [string, string] | undefined {
  const tokenMatch: RegExpExecArray | null = /"oauth_token"\s*:\s*"([^"]+)"/.exec(body)
  if (tokenMatch === null || tokenMatch[1] === '') return undefined
  const secretMatch: RegExpExecArray | null = /"oauth_token_secret"\s*:\s*"([^"]+)"/.exec(body)
  return [tokenMatch[1], secretMatch === null ? '' : secretMatch[1]]
}

/** userName resolved for phone logins (iOS pocketDigUsername: data can be an object or a list). */
export function pocketDigUsername(body: string): string {
  let parsed: unknown
  try { parsed = JSON.parse(body) as unknown } catch { return '' }
  const root: Record<string, unknown> | undefined = pocketDict(parsed)
  if (!root) return ''
  const data: unknown = root['data']
  let map: Record<string, unknown> | undefined
  if (Array.isArray(data)) map = pocketDict((data as unknown[])[0])
  else map = pocketDict(data)
  if (!map) return ''
  const keys: string[] = ['username', 'userName', 'user_name']
  for (let i: number = 0; i < keys.length; i++) {
    const value: string = pocketText(map[keys[i]]).trim()
    if (value !== '') return value
  }
  return ''
}

function pocketPageMeta(data: Record<string, unknown>): [number, number, number] {
  const info: Record<string, unknown> = pocketDict(data['pageInfo']) ?? {}
  return [pocketLong(info['count']), pocketLong(info['page']), pocketLong(info['total'])]
}

function pocketActivityFromItem(item: Record<string, unknown>): PocketActivity | undefined {
  const id: number = pocketLong(item['id']) !== 0 ? pocketLong(item['id']) : pocketLong(item['activityId'])
  if (id === 0) return undefined
  const a: PocketActivity = new PocketActivity()
  a.id = id
  a.name = pocketText(item['name']).trim() !== '' ? pocketText(item['name']) : '活动'
  a.address = pocketText(item['address'])
  a.startTime = pocketText(item['startTime'])
  a.endTime = pocketText(item['endTime'])
  a.statusName = pocketText(item['statusName'])
  a.credit = pocketText(item['credit'])
  a.puAmount = pocketText(item['puAmount'])
  a.joinUserCount = pocketText(item['joinUserCount'])
  a.allowUserCount = pocketText(item['allowUserCount'])
  return a
}

/** iOS pocketParseActivities / Android parseActivities: pageInfo + list; items without id skipped. */
export function pocketParseActivities(body: string): PocketPage<PocketActivity> {
  const json: Record<string, unknown> = pocketEnsureOk(body)
  const data: Record<string, unknown> = pocketDict(json['data']) ?? {}
  const page: PocketPage<PocketActivity> = new PocketPage<PocketActivity>()
  const raw: Record<string, unknown>[] = pocketList(data['list'])
  for (let i: number = 0; i < raw.length; i++) {
    const item: PocketActivity | undefined = pocketActivityFromItem(raw[i])
    if (item) page.items.push(item)
  }
  const meta: [number, number, number] = pocketPageMeta(data)
  page.count = meta[0]; page.page = meta[1]; page.total = meta[2]
  return page
}

export function pocketButtonList(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return pocketList(value)
  const obj: Record<string, unknown> | undefined = pocketDict(value)
  if (!obj) return []
  const keys: string[] = Object.keys(obj).sort((a: string, b: string): number => {
    const ai: number = Number(a); const bi: number = Number(b)
    const av: number = Number.isFinite(ai) ? ai : Number.MAX_SAFE_INTEGER
    const bv: number = Number.isFinite(bi) ? bi : Number.MAX_SAFE_INTEGER
    return av - bv
  })
  const out: Record<string, unknown>[] = []
  for (let i: number = 0; i < keys.length; i++) {
    const item: Record<string, unknown> | undefined = pocketDict(obj[keys[i]])
    if (item) out.push(item)
  }
  return out
}

export function pocketPlainText(raw: string): string {
  return raw.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim()
}

/** A bounded core of iOS pocketParseActivityDetail: identity, times, action/button logic. */
export function pocketParseActivityDetail(body: string, nowMillis: number = Date.now()): PocketActivityDetail {
  const json: Record<string, unknown> = pocketEnsureOk(body)
  const data: Record<string, unknown> = pocketDict(json['data']) ?? {}
  const base: Record<string, unknown> = pocketDict(data['baseInfo']) ?? data
  const userStatus: Record<string, unknown> = pocketDict(data['userStatus']) ?? {}
  const joinInfo: Record<string, unknown> = pocketDict(data['joinInfo']) ?? {}
  const joinState: Record<string, unknown> = pocketDict(data['joinStatus']) ?? {}
  const buttons: Record<string, unknown>[] = pocketButtonList(data['buttonInfo'])
  let collectEvent: string = ''
  let actionName: string = ''
  let actionEvent: string | undefined = undefined
  for (let i: number = 0; i < buttons.length; i++) {
    const event: string = pocketText(buttons[i]['event'])
    if (event === 'collect' || event === 'cancelCollect') collectEvent = event
    else if (actionEvent === undefined) { actionEvent = event; actionName = pocketText(buttons[i]['name']) }
  }
  const hasJoin: boolean = pocketText(userStatus['hasJoin']) === '1'
  const hasSignIn: boolean = pocketText(userStatus['hasSignIn']) === '1'
  const hasSignOut: boolean = pocketText(userStatus['hasSignOut']) === '1'
  const statusCode: number = pocketLong(joinState['joinStatus'])
  const d: PocketActivityDetail = new PocketActivityDetail()
  d.id = pocketLong(base['id']) !== 0 ? pocketLong(base['id']) : pocketLong(data['id'])
  d.name = pocketText(base['name']).trim() !== '' ? pocketText(base['name']) : '活动'
  d.address = pocketText(base['address'])
  d.startTime = pocketText(base['startTime']); d.endTime = pocketText(base['endTime'])
  d.statusName = pocketText(base['statusName']); d.credit = pocketText(base['credit'])
  const description: string = pocketPlainText(pocketText(base['description']))
  const content: string = pocketPlainText(pocketText(base['content']))
  d.content = description.length >= content.length ? description : content
  d.collected = collectEvent === 'cancelCollect'
  d.ruleName = pocketText(joinState['ruleName'])
  d.joinStartTime = pocketText(base['joinStartTime']); d.joinEndTime = pocketText(base['joinEndTime'])
  d.allowUserCount = pocketText(base['allowUserCount']) !== '' ? pocketText(base['allowUserCount']) : '0'
  d.joinUserCount = pocketText(base['joinUserCount']) !== '' ? pocketText(base['joinUserCount']) : '0'
  d.signInUserCount = pocketText(base['signInUserCount']) !== '' ? pocketText(base['signInUserCount']) : '0'
  d.signOutUserCount = pocketText(base['signOutUserCount']) !== '' ? pocketText(base['signOutUserCount']) : '0'
  d.levelName = pocketText(base['levelName']); d.categoryName = pocketText(base['categoryName'])
  d.needAudit = pocketText(base['joinType']) === '2'
  d.signOutAddress = pocketText(base['signOutAddress'])
  d.puAmount = pocketText(base['puAmount'])
  d.signStartTime = pocketText(base['signStartTime']); d.signOutStartTime = pocketText(base['signOutStartTime'])
  d.pictures = []
  if (actionEvent !== undefined) {
    const enabled: boolean = actionEvent !== ''
    d.actionLabel = actionName.trim() !== '' ? actionName : (enabled ? '确定' : '暂不可操作')
    d.actionEvent = actionEvent; d.actionEnabled = enabled
  } else if (hasJoin) {
    let label: string = '已报名'
    if (statusCode === 1) label = '已报名 · 审核中'
    else if (statusCode === 3) label = '已报名 · 签到流程中'
    else if (hasSignOut) label = '已报名 · 已签退'
    else if (hasSignIn) label = '已报名 · 已签到'
    d.actionLabel = label; d.actionEvent = ''; d.actionEnabled = false
  } else if (pocketText(joinInfo['event']) === 'join') {
    d.actionLabel = '我要报名'; d.actionEvent = 'join'; d.actionEnabled = true
  } else {
    const fallback: string = buttons.length > 1 ? pocketText(buttons[1]['name']) : ''
    d.actionLabel = fallback.trim() !== '' ? fallback : '报名未开始'; d.actionEvent = ''; d.actionEnabled = false
  }
  return d
}

// ---------------------------------------------------------------------------
// X-Sign: AES-128-CBC/PKCS7 over {"echo":"...","client":"android","timestamp":"..."}
// iv (16 bytes) || ciphertext, then base64. Pure implementation so tests are deterministic.
// ---------------------------------------------------------------------------

function pocketRotl8(v: number, n: number): number { return ((v << n) | (v >> (8 - n))) & 0xff }

function pocketGfMul(a: number, b: number): number {
  let p: number = 0
  let x: number = a & 0xff
  let y: number = b & 0xff
  for (let i: number = 0; i < 8; i++) {
    if ((y & 1) !== 0) p ^= x
    const hi: number = x & 0x80
    x = (x << 1) & 0xff
    if (hi !== 0) x ^= 0x1b
    y >>= 1
  }
  return p
}

function pocketGfPow(a: number, n: number): number {
  let result: number = 1
  let base: number = a
  let e: number = n
  while (e > 0) {
    if ((e & 1) !== 0) result = pocketGfMul(result, base)
    base = pocketGfMul(base, base)
    e >>= 1
  }
  return result
}

const POCKET_SBOX: number[] = ((): number[] => {
  const box: number[] = []
  for (let i: number = 0; i < 256; i++) {
    const inv: number = i === 0 ? 0 : pocketGfPow(i, 254)
    let s: number = inv
    for (let k: number = 1; k <= 4; k++) s ^= pocketRotl8(inv, k)
    box.push((s ^ 0x63) & 0xff)
  }
  return box
})()

function pocketKeyExpansion(key: number[]): number[] {
  const out: number[] = key.slice(0, 16)
  const rcon: number[] = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36]
  let i: number = 16
  while (out.length < 176) {
    let t: number[] = out.slice(out.length - 4, out.length)
    if (i % 16 === 0) {
      const first: number = t[0]
      t = [POCKET_SBOX[t[1]] ^ rcon[i / 16 - 1], POCKET_SBOX[t[2]], POCKET_SBOX[t[3]], POCKET_SBOX[first]]
    }
    for (let j: number = 0; j < 4; j++) out.push(out[i - 16 + j] ^ t[j])
    i += 4
  }
  return out
}

function pocketAesEncryptBlock(block: number[], roundKeys: number[]): number[] {
  const s: number[] = block.slice(0, 16)
  for (let i: number = 0; i < 16; i++) s[i] ^= roundKeys[i]
  for (let round: number = 1; round <= 10; round++) {
    for (let i: number = 0; i < 16; i++) s[i] = POCKET_SBOX[s[i]]
    // shift rows: state is column-major (index = col*4 + row)
    for (let row: number = 1; row < 4; row++) {
      const rowValues: number[] = [s[row], s[4 + row], s[8 + row], s[12 + row]]
      for (let c: number = 0; c < 4; c++) s[c * 4 + row] = rowValues[(c + row) % 4]
    }
    if (round < 10) {
      for (let c: number = 0; c < 4; c++) {
        const i: number = c * 4
        const a: number = s[i], b: number = s[i + 1], cc: number = s[i + 2], d: number = s[i + 3]
        s[i] = pocketGfMul(a, 2) ^ pocketGfMul(b, 3) ^ cc ^ d
        s[i + 1] = a ^ pocketGfMul(b, 2) ^ pocketGfMul(cc, 3) ^ d
        s[i + 2] = a ^ b ^ pocketGfMul(cc, 2) ^ pocketGfMul(d, 3)
        s[i + 3] = pocketGfMul(a, 3) ^ b ^ cc ^ pocketGfMul(d, 2)
      }
    }
    const offset: number = round * 16
    for (let i: number = 0; i < 16; i++) s[i] ^= roundKeys[offset + i]
  }
  return s
}

export function pocketUtf8(text: string): number[] {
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

const POCKET_B64: string = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

export function pocketBase64(bytes: number[]): string {
  let out: string = ''
  for (let i: number = 0; i < bytes.length; i += 3) {
    const a: number = bytes[i] & 0xff
    const b: number = i + 1 < bytes.length ? bytes[i + 1] & 0xff : 0
    const c: number = i + 2 < bytes.length ? bytes[i + 2] & 0xff : 0
    out += POCKET_B64[a >> 2] + POCKET_B64[((a & 3) << 4) | (b >> 4)]
    out += i + 1 < bytes.length ? POCKET_B64[((b & 15) << 2) | (c >> 6)] : '='
    out += i + 2 < bytes.length ? POCKET_B64[c & 63] : '='
  }
  return out
}

export function pocketXSignWithIv(epochSeconds: number, echo: string, iv: number[]): string {
  if (iv.length !== 16) throw new Error('POCKET_SIGN_IV')
  const plain: string = '{"echo":"' + echo + '","client":"android","timestamp":"' + epochSeconds + '"}'
  const bytes: number[] = pocketUtf8(plain)
  const pad: number = 16 - (bytes.length % 16)
  for (let i: number = 0; i < pad; i++) bytes.push(pad)
  const ks: number[] = pocketKeyExpansion(POCKET_SIGN_KEY)
  const out: number[] = iv.slice(0, 16)
  let prev: number[] = iv.slice(0, 16)
  for (let off: number = 0; off < bytes.length; off += 16) {
    const block: number[] = []
    for (let j: number = 0; j < 16; j++) block.push(bytes[off + j] ^ prev[j])
    const encrypted: number[] = pocketAesEncryptBlock(block, ks)
    for (let j: number = 0; j < 16; j++) out.push(encrypted[j])
    prev = encrypted
  }
  return pocketBase64(out)
}

export function pocketSignPlaintext(epochSeconds: number, echo: string): string {
  return '{"echo":"' + echo + '","client":"android","timestamp":"' + epochSeconds + '"}'
}

export interface PocketClientOptions {
  lutBase?: string
  legacyBase?: string
  schoolName?: string
}

/** PU 口袋最小客户端：login / loginSms / sendVerifyCode / activities / activity。 */
export class PocketClient {
  private wire: PocketWire
  private signer: PocketSigner
  private store: PocketSessionStore
  private lutBase: string
  private legacyBase: string
  private record: PocketStoredRecord = new PocketStoredRecord()
  private pendingSchool: PocketSchool | undefined = undefined

  constructor(wire: PocketWire, signer: PocketSigner, store: PocketSessionStore = new MemoryPocketSessionStore(), options: PocketClientOptions = {}) {
    this.wire = wire
    this.signer = signer
    this.store = store
    this.lutBase = (options.lutBase ?? POCKET_LUT_BASE).replace(/\/+$/, '') + '/'
    this.legacyBase = (options.legacyBase ?? POCKET_LEGACY_BASE).replace(/\/+$/, '')
    const saved: string = store.load()
    if (saved !== '') {
      try {
        const parsed: Record<string, unknown> = JSON.parse(saved) as Record<string, unknown>
        const session: PocketSession = new PocketSession()
        const s: Record<string, unknown> = pocketDict(parsed['session']) ?? {}
        const keys: (keyof PocketSession)[] = ['lutToken', 'goId', 'oauthToken', 'oauthSecret', 'uid', 'userName', 'realname', 'avatarUrl', 'schoolGoId', 'schoolCode', 'schoolName']
        for (let i: number = 0; i < keys.length; i++) (session as unknown as Record<string, unknown>)[keys[i] as string] = pocketText(s[keys[i] as string])
        this.record.session = session
        this.record.studentId = pocketText(parsed['studentId'])
        this.record.password = pocketText(parsed['password'])
      } catch { this.record = new PocketStoredRecord() }
    }
  }

  snapshot(): PocketAccountSnapshot {
    const out: PocketAccountSnapshot = new PocketAccountSnapshot()
    out.loggedIn = this.record.session.ready()
    out.studentId = this.record.studentId
    out.realname = this.record.session.realname
    out.userName = this.record.session.userName
    return out
  }

  session(): PocketSession { return this.record.session }
  bindStudent(_studentId: string): void { /* only prefill hint; never logs out a different PU account */ }

  private async sign(): Promise<string> { return await this.signer.fresh() }

  private async call(request: PocketHttpRequest): Promise<string> {
    let reply: PocketHttpReply
    try { reply = await this.wire.send(request) } catch { throw pocketTransient('网络不可用，请稍后再试') }
    const status: number = reply ? reply.status : 0
    const text: string = reply ? (reply.body ?? '') : ''
    if (text === '') {
      if (status === 401) throw pocketAuth('登录已过期，请重新输入密码')
      throw pocketTransient('PU 口袋没有返回数据（' + status + '）')
    }
    if (status >= 500 && !text.trim().startsWith('{')) throw pocketTransient('PU 口袋服务暂时不可用（' + status + '）')
    return text
  }

  private async plainGet(url: string): Promise<string> {
    return await this.call(new PocketHttpRequest('GET', url, { 'User-Agent': POCKET_USER_AGENT }))
  }

  private async postJson(session: PocketSession, path: string, body: Record<string, unknown>): Promise<string> {
    const headers: Record<string, string> = {
      'User-Agent': POCKET_USER_AGENT,
      'Content-Type': 'application/json',
      'X-Sign': await this.sign()
    }
    if (session.lutToken !== '') headers['Authorization'] = 'Bearer ' + session.lutToken + ':' + session.goId
    return await this.call(new PocketHttpRequest('POST', this.lutBase + path.replace(/^\/+/, ''), headers, JSON.stringify(body)))
  }

  private async getLut(session: PocketSession, path: string): Promise<string> {
    const headers: Record<string, string> = { 'User-Agent': POCKET_USER_AGENT, 'X-Sign': await this.sign() }
    if (session.lutToken !== '') headers['Authorization'] = 'Bearer ' + session.lutToken + ':' + session.goId
    return await this.call(new PocketHttpRequest('GET', this.lutBase + path.replace(/^\/+/, ''), headers))
  }

  private async resolveSchool(): Promise<PocketSchool> {
    const schoolsBody: string = await this.plainGet(this.lutBase + 'uc/school/list')
    const schools: PocketSchool[] = pocketParseSchoolList(schoolsBody)
    let codes: Record<string, string> = {}
    try {
      const legacyBody: string = await this.plainGet(this.legacyBase + '/index.php?app=api&mod=Sitelist&act=getSchools')
      codes = pocketParseLegacySchoolCodes(legacyBody)
    } catch { codes = {} }
    const school: PocketSchool | undefined = pocketMatchSchool(pocketMergeSchoolCodes(schools, codes))
    if (school === undefined) throw pocketMessage('学校列表里没有郑州师范学院，暂时无法登录')
    return school
  }

  private async legacyLogin(account: string, password: string): Promise<[string, string] | undefined> {
    try {
      const headers: Record<string, string> = {
        'User-Agent': POCKET_USER_AGENT,
        'X-Sign': await this.sign(),
        'Content-Type': 'application/x-www-form-urlencoded'
      }
      const encoded: string = 'email=' + encodeURIComponent(account) + '&password=' + encodeURIComponent(password) + '&client=1'
      const body: string = await this.call(new PocketHttpRequest('POST', this.legacyBase + '/index.php?app=api&mod=Sitelist&act=login', headers, encoded))
      return pocketExtractOauth(body)
    } catch { return undefined }
  }

  private async fillLegacyOauth(session: PocketSession, account: string, password: string): Promise<void> {
    if (session.oauthToken === '' || session.oauthSecret === '') {
      const pair: [string, string] | undefined = await this.legacyLogin(account, password)
      if (pair !== undefined) { session.oauthToken = pair[0]; session.oauthSecret = pair[1] }
    }
  }

  private storeRecord(session: PocketSession, studentId: string, password: string): void {
    this.record = new PocketStoredRecord()
    this.record.session = session
    this.record.studentId = studentId
    this.record.password = password
    this.pendingSchool = undefined
    this.store.save(JSON.stringify({ session: session, studentId: studentId, password: password }))
  }

  logout(): void {
    this.record = new PocketStoredRecord()
    this.pendingSchool = undefined
    this.store.clear()
  }

  /** Returns challenge when the account requires SMS verification; otherwise undefined on success. */
  async login(account: string, password: string): Promise<PocketSmsChallenge | undefined> {
    const id: string = account.trim()
    if (id === '') throw pocketMessage('请填写 PU 口袋账号')
    if (password.trim() === '') throw pocketMessage('请输入 PU 口袋密码')
    const school: PocketSchool = await this.resolveSchool()
    const candidate: PocketSession = new PocketSession()
    candidate.schoolName = POCKET_SCHOOL_NAME; candidate.schoolGoId = school.id; candidate.schoolCode = school.code
    const sid: number = Number(school.id)
    if (!Number.isFinite(sid)) throw pocketMessage('郑州师范学院的学校编号无效')
    let body: Record<string, unknown>
    if (pocketIsPhone(id)) {
      let resolved: string = ''
      try {
        const phoneBody: string = await this.postJson(candidate, 'uc/active/phone', { phone: id, sid: sid })
        resolved = pocketDigUsername(phoneBody)
      } catch { resolved = '' }
      body = pocketLoginBody(id, password, sid, resolved)
    } else {
      body = pocketLoginBody(id, password, sid)
    }
    const challenge: PocketSmsChallenge | undefined = pocketApplyLogin(candidate, await this.postJson(candidate, 'uc/user/login', body))
    if (challenge !== undefined) { this.pendingSchool = school; return challenge }
    await this.fillLegacyOauth(candidate, id, password)
    if (!candidate.ready()) throw pocketMessage('登录未完成，请重试')
    this.storeRecord(candidate, id, password)
    return undefined
  }

  async loginSms(phone: string, code: string, username: string, sid: string, account: string, password: string): Promise<void> {
    if (code.trim() === '') throw pocketMessage('请输入短信验证码')
    const school: PocketSchool = this.pendingSchool !== undefined ? this.pendingSchool : await this.resolveSchool()
    const candidate: PocketSession = new PocketSession()
    candidate.schoolName = POCKET_SCHOOL_NAME; candidate.schoolGoId = school.id; candidate.schoolCode = school.code
    const schoolId: number = Number(sid === '' ? candidate.schoolGoId : sid)
    const challenge: PocketSmsChallenge | undefined = pocketApplyLogin(candidate,
      await this.postJson(candidate, 'uc/user/login', pocketSmsLoginBody(phone, code, username, Number.isFinite(schoolId) ? schoolId : 0)))
    if (challenge !== undefined) throw pocketMessage('需要再次短信验证')
    const trimmed: string = account.trim()
    if (trimmed !== '' && password !== '') await this.fillLegacyOauth(candidate, trimmed, password)
    if (!candidate.ready()) throw pocketMessage('登录未完成，请重试')
    this.storeRecord(candidate, trimmed, password)
  }

  async sendVerifyCode(phone: string): Promise<void> {
    if (phone.trim() === '') throw pocketMessage('没有可用于验证的手机号')
    pocketEnsureOk(await this.postJson(this.record.session, 'uc/active/verification/code', { phone: phone, codeType: 0 }))
  }

  async activities(page: number, title: string = ''): Promise<PocketPage<PocketActivity>> {
    if (!this.record.session.ready()) throw pocketAuth('登录已过期，请重新输入密码')
    const body: Record<string, unknown> = { page: page, limit: 20 }
    if (title !== '') body['title'] = title
    return pocketParseActivities(await this.postJson(this.record.session, 'apis/activity/list', body))
  }

  async activity(id: number): Promise<PocketActivityDetail> {
    if (!this.record.session.ready()) throw pocketAuth('登录已过期，请重新输入密码')
    return pocketParseActivityDetail(await this.postJson(this.record.session, 'apis/activity/info', { id: id }))
  }
}

/** Default random IV generator shape for a future native signer (caller supplies actual bytes). */
export function pocketFreshIv(random16: number[]): number[] {
  if (random16.length !== 16) throw new Error('POCKET_SIGN_IV')
  return random16.slice(0, 16)
}
