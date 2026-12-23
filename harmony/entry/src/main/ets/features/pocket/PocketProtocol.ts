/** iOS PocketClient.swift / PocketProtocol.swift. I/O is injected for native and offline use. */
import { NishiRollout } from '../../core/NishiRollout'
import {
  OauthPair as NishiOauthPair,
  PocketActivity as NishiPocketActivity,
  PocketActivityDetail as NishiPocketActivityDetail,
  PocketActivityPage as NishiPocketActivityPage,
  PocketErrorKindCases as NishiPocketErrorKindCases,
  PocketQr as NishiPocketQr,
  PocketSchool as NishiPocketSchool,
  SchoolCodePair as NishiSchoolCodePair,
  academicStudentId as nishiPocketAcademicStudentId,
  activitiesOnDay as nishiPocketActivitiesOnDay,
  checkPocketBody as nishiCheckPocketBody,
  countdownText as nishiPocketCountdownText,
  digUsername as nishiPocketDigUsername,
  extractActivityId as nishiPocketExtractActivityId,
  extractOauth as nishiPocketExtractOauth,
  isPhone as nishiPocketIsPhone,
  isTrustedWebUrl as nishiPocketIsTrustedWebUrl,
  markedDaysInMonth as nishiPocketMarkedDaysInMonth,
  matchZhengzhouNormal as nishiPocketMatchZhengzhouNormal,
  mergeSchoolCodes as nishiPocketMergeSchoolCodes,
  parseActivities as nishiPocketParseActivities,
  parseActivityDetail as nishiPocketParseActivityDetail,
  parseLegacySchoolCodes as nishiPocketParseLegacySchoolCodes,
  parsePocketQr as nishiPocketParseQr,
  parseSchoolList as nishiPocketParseSchoolList,
  plainPocketText as nishiPocketPlainText
} from '../../generated/NishiPocket'
import type { PocketOkCheck as NishiPocketOkCheck } from '../../generated/NishiPocket'
import {
  PocketCreditAttachment as NishiCreditAttachment,
  PocketCreditAuditStep as NishiCreditAuditStep,
  PocketCreditCategory as NishiCreditCategory,
  PocketCreditDetailField as NishiCreditDetailField,
  PocketCreditFormEntry as NishiCreditFormEntry,
  PocketCreditModuleTab as NishiCreditModuleTab,
  PocketCreditOverview as NishiCreditOverview,
  PocketCreditRecord as NishiCreditRecord,
  PocketCreditRecordDetail as NishiCreditRecordDetail,
  PocketCreditRecordPage as NishiCreditRecordPage,
  PocketCreditStatusTabCases as NishiCreditStatusTabCases,
  creditLabel as nishiCreditLabel,
  creditTabs as nishiCreditTabs,
  filterCreditCategories as nishiFilterCreditCategories,
  parseCreditCategories as nishiParseCreditCategories,
  parseCreditOverview as nishiParseCreditOverview,
  parseCreditRecordDetail as nishiParseCreditRecordDetail,
  parseCreditRecords as nishiParseCreditRecords
} from '../../generated/NishiCredit'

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
  contact: string = ''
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

export function pocketCanSend(request: PocketHttpRequest): boolean {
  if (/[\x00-\x20\\#]/.test(request.url)) return false
  if (request.url === POCKET_LEGACY_BASE + '/index.php?app=api&mod=Sitelist&act=getSchools') {
    return request.method === 'GET' && !request.body && !request.headers['Authorization']
  }
  return (request.method === 'GET' || request.method === 'POST') &&
    (request.url.startsWith(POCKET_LUT_BASE + 'uc/') || request.url.startsWith(POCKET_LUT_BASE + 'apis/'))
}

/** X-Sign is a fresh random-IV AES-128-CBC(PKCS7) token. Native crypto is injected. */
export interface PocketSigner {
  fresh(): Promise<string>
}

export class PocketStoredRecord {
  session: PocketSession = new PocketSession()
  studentId: string = ''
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
  return NishiRollout.execute<boolean>(
    'pocket',
    (): boolean => account.length === 11 && account.startsWith('1') && /^[0-9]+$/.test(account),
    (): boolean => nishiPocketIsPhone(account),
    (a: boolean, b: boolean): boolean => a === b
  )
}

/** iOS PocketIdentity.academicStudentId: a phone-like schedule id defers to the teaching account. */
export function pocketAcademicStudentId(scheduleStudentId: string | undefined, teachingAccount: string | undefined): string {
  return NishiRollout.execute<string>(
    'pocket',
    (): string => {
      const fromSchedule: string = (scheduleStudentId ?? '').trim()
      const teaching: string = (teachingAccount ?? '').trim()
      if (fromSchedule !== '' && !pocketIsPhone(fromSchedule)) return fromSchedule
      return teaching
    },
    (): string => nishiPocketAcademicStudentId(scheduleStudentId, teachingAccount),
    (a: string, b: string): boolean => a === b
  )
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

class PocketEnsureOutcome {
  readonly ok: boolean
  readonly errorKind: PocketFailureKind
  readonly errorMessage: string
  readonly json: Record<string, unknown> | undefined

  constructor(
    ok: boolean,
    errorKind: PocketFailureKind = 'message',
    errorMessage: string = '',
    json: Record<string, unknown> | undefined = undefined
  ) {
    this.ok = ok
    this.errorKind = errorKind
    this.errorMessage = errorMessage
    this.json = json
  }
}

function pocketEnsureOutcomesEqual(a: PocketEnsureOutcome, b: PocketEnsureOutcome): boolean {
  if (a.ok !== b.ok) return false
  if (a.ok) return true
  return a.errorKind === b.errorKind && a.errorMessage === b.errorMessage
}

function pocketSchoolListFromNishi(rows: ReadonlyArray<NishiPocketSchool>): PocketSchool[] {
  const out: PocketSchool[] = []
  for (let i: number = 0; i < rows.length; i++) {
    const school: PocketSchool = new PocketSchool()
    school.id = rows[i].id
    school.name = rows[i].name
    school.code = rows[i].code
    out.push(school)
  }
  return out
}

function pocketSchoolListToNishi(rows: PocketSchool[]): NishiPocketSchool[] {
  const out: NishiPocketSchool[] = []
  for (let i: number = 0; i < rows.length; i++) {
    out.push(new NishiPocketSchool(rows[i].id, rows[i].name, rows[i].code))
  }
  return out
}

function pocketSchoolsEqual(a: PocketSchool[], b: PocketSchool[]): boolean {
  if (a.length !== b.length) return false
  for (let i: number = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id || a[i].name !== b[i].name || a[i].code !== b[i].code) return false
  }
  return true
}

function pocketStringRecordEqual(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka: string[] = Object.keys(a)
  const kb: string[] = Object.keys(b)
  if (ka.length !== kb.length) return false
  for (let i: number = 0; i < ka.length; i++) {
    const key: string = ka[i]
    if (a[key] !== b[key]) return false
  }
  return true
}

function pocketActivityFromNishi(src: NishiPocketActivity): PocketActivity {
  const a: PocketActivity = new PocketActivity()
  a.id = src.id
  a.name = src.name
  a.address = src.address
  a.startTime = src.startTime
  a.endTime = src.endTime
  a.statusName = src.statusName
  a.credit = src.credit
  a.puAmount = src.puAmount
  a.joinUserCount = src.joinUserCount
  a.allowUserCount = src.allowUserCount
  return a
}

function pocketActivityToNishi(src: PocketActivity): NishiPocketActivity {
  return new NishiPocketActivity(
    src.id,
    src.name,
    src.address,
    src.startTime,
    src.endTime,
    src.statusName,
    src.credit,
    src.puAmount,
    src.joinUserCount,
    src.allowUserCount
  )
}

function pocketActivitiesEqual(a: PocketActivity[], b: PocketActivity[]): boolean {
  if (a.length !== b.length) return false
  for (let i: number = 0; i < a.length; i++) {
    const x: PocketActivity = a[i]
    const y: PocketActivity = b[i]
    if (
      x.id !== y.id ||
      x.name !== y.name ||
      x.address !== y.address ||
      x.startTime !== y.startTime ||
      x.endTime !== y.endTime ||
      x.statusName !== y.statusName ||
      x.credit !== y.credit ||
      x.puAmount !== y.puAmount ||
      x.joinUserCount !== y.joinUserCount ||
      x.allowUserCount !== y.allowUserCount
    ) {
      return false
    }
  }
  return true
}

function pocketActivityPageEqual(a: PocketPage<PocketActivity>, b: PocketPage<PocketActivity>): boolean {
  return a.count === b.count && a.page === b.page && a.total === b.total && pocketActivitiesEqual(a.items, b.items)
}

/** Mirror of PocketProtocol.pocketEnsureOk: code "0" is success; bad gateway -> transient. */
export function pocketEnsureOk(body: string): Record<string, unknown> {
  const outcome: PocketEnsureOutcome = NishiRollout.execute<PocketEnsureOutcome>(
    'pocket',
    (): PocketEnsureOutcome => {
      let parsed: unknown
      try { parsed = JSON.parse(body) as unknown } catch {
        return new PocketEnsureOutcome(false, 'transient', 'PU 口袋返回了无法识别的数据')
      }
      const json: Record<string, unknown> | undefined = pocketDict(parsed)
      if (!json) return new PocketEnsureOutcome(false, 'transient', 'PU 口袋返回了无法识别的数据')
      const code: string = pocketText(json['code'])
      if (code === '0') return new PocketEnsureOutcome(true, 'message', '', json)
      const message: string = pocketErrorText(json)
      if (pocketIsAuthFailure(json, message)) return new PocketEnsureOutcome(false, 'auth', message)
      return new PocketEnsureOutcome(false, 'message', message)
    },
    (): PocketEnsureOutcome => {
      const checked: NishiPocketOkCheck = nishiCheckPocketBody(body)
      if (checked.kind === 'failed') {
        const errKind: PocketFailureKind = checked.error.kind === NishiPocketErrorKindCases.Auth
          ? 'auth'
          : (checked.error.kind === NishiPocketErrorKindCases.Transient ? 'transient' : 'message')
        return new PocketEnsureOutcome(false, errKind, checked.error.message)
      }
      let parsed: unknown
      try { parsed = JSON.parse(body) as unknown } catch {
        return new PocketEnsureOutcome(false, 'transient', 'PU 口袋返回了无法识别的数据')
      }
      const json: Record<string, unknown> | undefined = pocketDict(parsed)
      if (!json) return new PocketEnsureOutcome(false, 'transient', 'PU 口袋返回了无法识别的数据')
      return new PocketEnsureOutcome(true, 'message', '', json)
    },
    pocketEnsureOutcomesEqual
  )
  if (!outcome.ok || outcome.json === undefined) {
    throw new PocketError(outcome.errorKind, outcome.errorMessage)
  }
  return outcome.json
}

export function pocketParseSchoolList(body: string): PocketSchool[] {
  const json: Record<string, unknown> = pocketEnsureOk(body)
  return NishiRollout.execute<PocketSchool[]>(
    'pocket',
    (): PocketSchool[] => {
      const data: Record<string, unknown> | undefined = pocketDict(json['data'])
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
    },
    (): PocketSchool[] => pocketSchoolListFromNishi(nishiPocketParseSchoolList(body)),
    pocketSchoolsEqual
  )
}

export function pocketParseLegacySchoolCodes(body: string): Record<string, string> {
  return NishiRollout.execute<Record<string, string>>(
    'pocket',
    (): Record<string, string> => {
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
    },
    (): Record<string, string> => {
      const pairs: ReadonlyArray<NishiSchoolCodePair> = nishiPocketParseLegacySchoolCodes(body)
      const codes: Record<string, string> = {}
      for (let i: number = 0; i < pairs.length; i++) {
        codes[pairs[i].name] = pairs[i].code
      }
      return codes
    },
    pocketStringRecordEqual
  )
}

export function pocketMergeSchoolCodes(schools: PocketSchool[], codes: Record<string, string>): PocketSchool[] {
  return NishiRollout.execute<PocketSchool[]>(
    'pocket',
    (): PocketSchool[] => schools.map((school: PocketSchool): PocketSchool => {
      const copy: PocketSchool = new PocketSchool()
      copy.id = school.id; copy.name = school.name
      copy.code = codes[school.name] ?? ''
      return copy
    }),
    (): PocketSchool[] => {
      const codeKeys: string[] = Object.keys(codes)
      const pairs: NishiSchoolCodePair[] = []
      for (let i: number = 0; i < codeKeys.length; i++) {
        pairs.push(new NishiSchoolCodePair(codeKeys[i], codes[codeKeys[i]]))
      }
      return pocketSchoolListFromNishi(nishiPocketMergeSchoolCodes(pocketSchoolListToNishi(schools), pairs))
    },
    pocketSchoolsEqual
  )
}

export function pocketMatchSchool(schools: PocketSchool[]): PocketSchool | undefined {
  return NishiRollout.execute<PocketSchool | undefined>(
    'pocket',
    (): PocketSchool | undefined => {
      for (let i: number = 0; i < schools.length; i++) {
        if (schools[i].name.trim() === POCKET_SCHOOL_NAME) return schools[i]
      }
      return undefined
    },
    (): PocketSchool | undefined => {
      const matched: NishiPocketSchool | undefined = nishiPocketMatchZhengzhouNormal(pocketSchoolListToNishi(schools))
      if (matched === undefined) return undefined
      const out: PocketSchool = new PocketSchool()
      out.id = matched.id
      out.name = matched.name
      out.code = matched.code
      return out
    },
    (a: PocketSchool | undefined, b: PocketSchool | undefined): boolean => {
      if (a === undefined || b === undefined) return a === b
      return a.id === b.id && a.name === b.name && a.code === b.code
    }
  )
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
  return NishiRollout.execute<[string, string] | undefined>(
    'pocket',
    (): [string, string] | undefined => {
      const tokenMatch: RegExpExecArray | null = /"oauth_token"\s*:\s*"([^"]+)"/.exec(body)
      if (tokenMatch === null || tokenMatch[1] === '') return undefined
      const secretMatch: RegExpExecArray | null = /"oauth_token_secret"\s*:\s*"([^"]+)"/.exec(body)
      return [tokenMatch[1], secretMatch === null ? '' : secretMatch[1]]
    },
    (): [string, string] | undefined => {
      const pair: NishiOauthPair | undefined = nishiPocketExtractOauth(body)
      return pair === undefined ? undefined : [pair.token, pair.secret]
    },
    (a: [string, string] | undefined, b: [string, string] | undefined): boolean => {
      if (a === undefined || b === undefined) return a === b
      return a[0] === b[0] && a[1] === b[1]
    }
  )
}

/** userName resolved for phone logins (iOS pocketDigUsername: data can be an object or a list). */
export function pocketDigUsername(body: string): string {
  return NishiRollout.execute<string>(
    'pocket',
    (): string => {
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
    },
    (): string => nishiPocketDigUsername(body),
    (a: string, b: string): boolean => a === b
  )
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
  return NishiRollout.execute<PocketPage<PocketActivity>>(
    'pocket',
    (): PocketPage<PocketActivity> => {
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
    },
    (): PocketPage<PocketActivity> => {
      const gen: NishiPocketActivityPage = nishiPocketParseActivities(body, 0)
      const page: PocketPage<PocketActivity> = new PocketPage<PocketActivity>()
      for (let i: number = 0; i < gen.items.length; i++) {
        page.items.push(pocketActivityFromNishi(gen.items[i]))
      }
      page.count = gen.count
      page.page = gen.page
      page.total = gen.total
      return page
    },
    pocketActivityPageEqual
  )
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
  return NishiRollout.execute<string>(
    'pocket',
    (): string => raw.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim(),
    (): string => nishiPocketPlainText(raw),
    (a: string, b: string): boolean => a === b
  )
}

export function pocketNonZero(value: string): boolean {
  const trimmed: string = value.trim()
  return trimmed !== '' && trimmed !== '0' && trimmed !== '0.0' && trimmed !== '0.00'
}

export function pocketShortTime(raw: string): string {
  const text: string = raw.trim()
  if (text.length === 19 && text.endsWith(':00')) return text.slice(0, 16)
  return text
}

export function pocketTimeRange(start: string, end: string): string {
  const s: string = pocketShortTime(start)
  const e: string = pocketShortTime(end)
  if (!s) return e
  if (!e) return s
  if (s.length >= 16 && e.length >= 16 && s.slice(0, 10) === e.slice(0, 10)) return s + ' – ' + e.slice(11)
  if (s.length >= 5 && e.length >= 5 && s.slice(0, 5) === e.slice(0, 5)) return s + ' – ' + e.slice(5)
  return s + ' – ' + e
}

export function pocketCountdownText(endAtMillis: number, nowMillis: number): string {
  return NishiRollout.execute<string>(
    'pocket',
    (): string => {
      if (!Number.isFinite(endAtMillis) || endAtMillis <= 0) return ''
      const diff: number = endAtMillis - nowMillis
      if (diff <= 0) return '活动已结束'
      const total: number = Math.floor(diff / 1000)
      const days: number = Math.floor(total / 86400)
      const hours: number = Math.floor((total % 86400) / 3600)
      const minutes: number = Math.floor((total % 3600) / 60)
      const seconds: number = total % 60
      const two = (v: number): string => (v < 10 ? '0' : '') + v.toString()
      return days.toString() + '天 ' + two(hours) + ':' + two(minutes) + ':' + two(seconds)
    },
    (): string => {
      if (!Number.isFinite(endAtMillis) || endAtMillis <= 0) return ''
      return nishiPocketCountdownText(endAtMillis, nowMillis)
    },
    (a: string, b: string): boolean => a === b
  )
}

export type PocketStatusTone = 'green' | 'accent' | 'orange' | 'tertiary' | 'indigo'

export function pocketStatusTone(status: string): PocketStatusTone {
  if (status.includes('进行') || status.includes('签到')) return 'green'
  if (status.includes('未开始') || status.includes('报名')) return 'accent'
  if (status.includes('审核') || status.includes('待')) return 'orange'
  if (status.includes('结束') || status.includes('完结') || status.includes('取消')) return 'tertiary'
  return 'indigo'
}

function pocketMediaUrl(raw: string): string {
  const trimmed: string = raw.trim()
  if (!trimmed.startsWith('https://') && !trimmed.startsWith('http://')) return ''
  return trimmed.replace('://img.pocketuni.net//', '://img.pocketuni.net/')
}

function pocketImageUrls(raw: string): string[] {
  const out: string[] = []
  const regex = /<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi
  let match: RegExpExecArray | null = regex.exec(raw)
  while (match !== null) {
    const url: string = pocketMediaUrl(match[1])
    if (url) out.push(url)
    match = regex.exec(raw)
  }
  return out
}

function pocketAmount(value: unknown): string {
  const text: string = pocketText(value).trim()
  return pocketNonZero(text) ? text : ''
}

function pocketPhone(raw: string): string {
  const text: string = raw.trim()
  return /\d/.test(text) ? text : ''
}

function pocketNamedList(value: unknown, allowPureYear: boolean = false): string {
  if (!Array.isArray(value)) return ''
  const names: string[] = []
  for (let i: number = 0; i < value.length; i++) {
    const item: unknown = value[i]
    let rawName: string = ''
    const obj: Record<string, unknown> | undefined = pocketDict(item)
    if (obj) rawName = (pocketText(obj['name']).trim() || pocketText(obj['title']).trim())
    else if (typeof item === 'string') rawName = item.trim()
    else if (allowPureYear && typeof item === 'number') rawName = pocketText(item).trim()
    else continue
    if (!rawName || rawName === '全部') continue
    let formatted: string = rawName
    if (/^\d+$/.test(rawName)) {
      const year: number = Number(rawName)
      if (!allowPureYear || year < 2000 || year > 2099) continue
      formatted = year.toString() + '级'
    }
    if (!names.includes(formatted)) names.push(formatted)
  }
  return names.join('、')
}

function pocketTime(raw: string): number {
  return Date.parse(raw.trim().replace(' ', 'T') + '+08:00')
}
function pocketActivityDetailFromNishi(src: NishiPocketActivityDetail): PocketActivityDetail {
  const d: PocketActivityDetail = new PocketActivityDetail()
  d.id = src.id
  d.name = src.name
  d.address = src.address
  d.startTime = src.startTime
  d.endTime = src.endTime
  d.statusName = src.statusName
  d.credit = src.credit
  d.content = src.content
  d.actionLabel = src.actionLabel
  d.actionEvent = src.actionEvent
  d.actionEnabled = src.actionEnabled
  d.collected = src.collected
  d.ruleName = src.ruleName
  d.puAmount = src.puAmount
  d.signInAddress = src.signInAddress
  d.signOutAddress = src.signOutAddress
  d.needAudit = src.needAudit
  d.categoryName = src.categoryName
  d.levelName = src.levelName
  d.creatorName = src.creatorName
  d.joinStartTime = src.joinStartTime
  d.joinEndTime = src.joinEndTime
  d.duration = src.duration
  d.allowUserCount = src.allowUserCount
  d.joinUserCount = src.joinUserCount
  d.signInUserCount = src.signInUserCount
  d.signOutUserCount = src.signOutUserCount
  d.endAtMillis = src.endAtMillis
  d.logoUrl = src.logoUrl
  d.pictures = src.pictures.slice()
  d.signStartTime = src.signStartTime
  d.signOutStartTime = src.signOutStartTime
  d.signTypeName = src.signTypeName
  d.signOutRule = src.signOutRule
  d.newsTitle = src.newsTitle
  d.newsContent = src.newsContent
  d.averageStar = src.averageStar
  d.joinScope = src.joinScope
  d.contact = src.contact
  return d
}

function pocketActivityDetailsEqual(a: PocketActivityDetail, b: PocketActivityDetail): boolean {
  if (
    a.id !== b.id || a.name !== b.name || a.address !== b.address ||
    a.startTime !== b.startTime || a.endTime !== b.endTime || a.statusName !== b.statusName ||
    a.credit !== b.credit || a.content !== b.content || a.actionLabel !== b.actionLabel ||
    a.actionEvent !== b.actionEvent || a.actionEnabled !== b.actionEnabled ||
    a.collected !== b.collected || a.ruleName !== b.ruleName || a.puAmount !== b.puAmount ||
    a.signInAddress !== b.signInAddress || a.signOutAddress !== b.signOutAddress ||
    a.needAudit !== b.needAudit || a.categoryName !== b.categoryName || a.levelName !== b.levelName ||
    a.creatorName !== b.creatorName || a.joinStartTime !== b.joinStartTime || a.joinEndTime !== b.joinEndTime ||
    a.duration !== b.duration || a.allowUserCount !== b.allowUserCount || a.joinUserCount !== b.joinUserCount ||
    a.signInUserCount !== b.signInUserCount || a.signOutUserCount !== b.signOutUserCount ||
    a.endAtMillis !== b.endAtMillis || a.logoUrl !== b.logoUrl ||
    a.signStartTime !== b.signStartTime || a.signOutStartTime !== b.signOutStartTime ||
    a.signTypeName !== b.signTypeName || a.signOutRule !== b.signOutRule ||
    a.newsTitle !== b.newsTitle || a.newsContent !== b.newsContent ||
    a.averageStar !== b.averageStar || a.joinScope !== b.joinScope || a.contact !== b.contact ||
    a.pictures.length !== b.pictures.length
  ) {
    return false
  }
  for (let i: number = 0; i < a.pictures.length; i++) {
    if (a.pictures[i] !== b.pictures[i]) return false
  }
  return true
}

function pocketParseActivityDetailNative(json: Record<string, unknown>, nowMillis: number): PocketActivityDetail {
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
  const rawDescription: string = pocketText(base['description'])
  const rawContent: string = pocketText(base['content'])
  const description: string = pocketPlainText(rawDescription)
  const content: string = pocketPlainText(rawContent)
  d.content = description.length >= content.length ? description : content
  d.logoUrl = pocketMediaUrl(pocketText(base['logo']).trim() || pocketText(base['cover']).trim())
  const seenPics: Set<string> = new Set<string>()
  const allPics: string[] = pocketImageUrls(rawDescription).concat(pocketImageUrls(rawContent))
  for (let i: number = 0; i < allPics.length; i++) {
    const pic: string = allPics[i]
    if (pic !== d.logoUrl && !seenPics.has(pic)) { seenPics.add(pic); d.pictures.push(pic) }
  }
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
  d.puAmount = pocketAmount(base['puAmount'])
  d.contact = combine([pocketText(base['contact']), pocketPhone(pocketText(base['contactPhone']))])
  d.signStartTime = pocketText(base['signStartTime']); d.signOutStartTime = pocketText(base['signOutStartTime'])
  d.creatorName = pocketText(base['creatorName']) || pocketText(base['sponsor']) || pocketText(pocketDict(base['szDetail'])?.['sponsor'])
  d.signInAddress = pocketText(base['signInAddress']) || pocketText(base['signPlace'])
  const radius = pocketLong(base['signRadius'])
  if (d.signInAddress && radius > 0) d.signInAddress += '（' + radius + '米内）'
  d.signTypeName = ['', '扫码签到', '定位签到'][pocketLong(base['signType'])] ?? ''
  if (pocketText(base['needSignOut'])) d.signOutRule = pocketFlag(base['needSignOut']) ? '需要签退' : '无需签退'
  const news = pocketDict(data['newsInfo'])
  d.newsTitle = pocketText(news?.['title'])
  d.newsContent = pocketPlainText(pocketText(news?.['content']))
  d.averageStar = pocketAmount(pocketDict(data['evaluateInfo'])?.['averageStar'])
  d.joinScope = combine([
    pocketNamedList(base['allowCollege']),
    pocketNamedList(base['allowYear'], true),
    pocketNamedList(base['allowTribe'])
  ])
  d.endAtMillis = pocketTime(d.endTime) || 0
  const minutes = Math.trunc((d.endAtMillis - pocketTime(d.startTime)) / 60000)
  if (minutes > 0) d.duration = (minutes >= 60 ? Math.floor(minutes / 60) + '小时' : '') + (minutes % 60 ? minutes % 60 + '分' : '')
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
    if (nowMillis < pocketTime(d.joinStartTime)) d.actionLabel = '报名未开始'
    else if (nowMillis > pocketTime(d.joinEndTime)) d.actionLabel = '报名已结束'
    else if (Number(d.allowUserCount) > 0 && Number(d.joinUserCount) >= Number(d.allowUserCount)) d.actionLabel = '名额已满'
    else { d.actionLabel = '我要报名'; d.actionEvent = 'join'; d.actionEnabled = true }
  } else {
    const fallback: string = buttons.length > 1 ? pocketText(buttons[1]['name']) : ''
    d.actionLabel = fallback.trim() !== '' ? fallback : '报名未开始'; d.actionEvent = ''; d.actionEnabled = false
  }
  return d
}

export function pocketParseActivityDetail(body: string, nowMillis: number = Date.now()): PocketActivityDetail {
  const json: Record<string, unknown> = pocketEnsureOk(body)
  return NishiRollout.execute<PocketActivityDetail>(
    'pocket',
    (): PocketActivityDetail => pocketParseActivityDetailNative(json, nowMillis),
    (): PocketActivityDetail => {
      const gen: NishiPocketActivityDetail | undefined = nishiPocketParseActivityDetail(body, nowMillis)
      return gen !== undefined ? pocketActivityDetailFromNishi(gen) : pocketParseActivityDetailNative(json, nowMillis)
    },
    pocketActivityDetailsEqual
  )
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

export const POCKET_MINE: string[] = ['未开始', '进行中', '待审核', '已结束', '已完结']
export const POCKET_TODOS: string[] = ['待签到', '待签退', '待评价']
export const POCKET_CREDIT: string[] = ['待审核', '已通过', '已驳回']
export const POCKET_SERVICES: string[] = ['学分认定', '活动案例', '青年资讯', '问卷调查']

export function pocketServiceUrl(name: string): string {
  switch (name) {
    case '学分认定': return 'https://mobile.pocketuni.net/applyNew/#/'
    case '活动案例': return 'https://mobile.pocketuni.net/activity/#/event'
    case '青年资讯': return 'https://mobile.pocketuni.net/general/#/news/list'
    case '问卷调查': return 'https://mobile.pocketuni.net/applyNew/#/questionnaire'
    default: return ''
  }
}

export class PocketStats {
  credit: string = ''
  integrity: string = ''
  beans: string = ''
  todos: string[] = ['--', '--', '--']
}

export class PocketEntry {
  key: string = ''
  id: number = 0
  title: string = ''
  time: string = ''
  subtitle: string = ''
  content: string = ''
  unread: boolean = false
}

export class PocketTribe {
  id: number = 0
  name: string = ''
  meta: string = ''
  intro: string = ''
  action: string = ''
}

export class PocketScan {
  kind: string = ''
  raw: string = ''
  uid: string = ''
  timestamp: number = 0
  name: string = ''
  activityId: number = 0
  url: string = ''
}

export class PocketScanSelectionResult {
  selectedId: number = 0
  invalidated: boolean = false
  activity?: PocketActivity
}

/** Keeps an explicit selection locked across refreshes; never silently switches to another activity. */
export function reconcilePocketScanSelection(
  previousId: number,
  activities: PocketActivity[],
  hadExplicitSelection: boolean = false
): PocketScanSelectionResult {
  const out = new PocketScanSelectionResult()
  if (previousId > 0) {
    const kept: PocketActivity | undefined = activities.find((item: PocketActivity) => item.id === previousId)
    if (kept !== undefined) {
      out.selectedId = kept.id
      out.activity = kept
      out.invalidated = false
    } else {
      out.selectedId = 0
      out.invalidated = true
    }
    return out
  }
  if (!hadExplicitSelection && activities.length === 1) {
    out.selectedId = activities[0].id
    out.activity = activities[0]
  }
  return out
}

function pocketScanFromNishi(qr: NishiPocketQr): PocketScan {
  const code: PocketScan = new PocketScan()
  code.kind = qr.kind
  code.raw = qr.raw
  code.uid = qr.uid
  code.name = qr.name
  code.timestamp = qr.timestamp ?? 0
  code.activityId = qr.activityId ?? 0
  code.url = qr.url
  return code
}

function pocketScansEqual(a: PocketScan, b: PocketScan): boolean {
  return a.kind === b.kind &&
    a.raw === b.raw &&
    a.uid === b.uid &&
    a.name === b.name &&
    a.timestamp === b.timestamp &&
    a.activityId === b.activityId &&
    a.url === b.url
}

export function pocketIsTrustedWebUrl(raw: string): boolean {
  return NishiRollout.execute<boolean>(
    'pocket',
    (): boolean => {
      const text: string = raw.trim()
      if (!text || /[\x00-\x20\\]/.test(text)) return false
      const match: RegExpExecArray | null = /^https:\/\/([^\/:?#@]+)(?:[\/?#]|$)/i.exec(text)
      if (!match) return false
      const host: string = match[1].toLowerCase().replace(/\.+$/, '')
      return host === 'pocketuni.net' || host.endsWith('.pocketuni.net')
    },
    (): boolean => nishiPocketIsTrustedWebUrl(raw),
    (a: boolean, b: boolean): boolean => a === b
  )
}

export function pocketScan(raw: string): PocketScan {
  return NishiRollout.execute<PocketScan>(
    'pocket',
    (): PocketScan => {
      const code: PocketScan = new PocketScan()
      const trimmed: string = raw.trim()
      if (!trimmed) return code
      code.raw = trimmed
      const userMatch: RegExpExecArray | null = /^xyhui:\/\/user\/(\d+)(?:\/(\d{10})(?:\/(.*))?)?$/.exec(trimmed)
      if (userMatch) {
        code.kind = 'user'
        code.uid = userMatch[1]
        code.timestamp = userMatch[2] ? Number(userMatch[2]) : 0
        try { code.name = decodeURIComponent(userMatch[3] ?? '') } catch { code.name = userMatch[3] ?? '' }
        return code
      }
      const eventMatch: RegExpExecArray | null = /^xyhui:\/\/(activity|event)\/(\d+)(?:\/(\d+))?(?:[/?#]|$)/i.exec(trimmed)
      if (eventMatch) {
        code.kind = eventMatch[1].toLowerCase()
        code.activityId = linkId(eventMatch[2])
        code.timestamp = eventMatch[3] ? Number(eventMatch[3]) : 0
        return code
      }
      if (/^https?:\/\//i.test(trimmed)) {
        code.kind = 'url'
        code.url = trimmed
        code.activityId = pocketSharedActivity(trimmed)
        return code
      }
      code.kind = 'text'
      code.activityId = pocketSharedActivity(trimmed)
      return code
    },
    (): PocketScan => pocketScanFromNishi(nishiPocketParseQr(raw)),
    pocketScansEqual
  )
}

function pocketBase64DecodeUtf8(raw: string): string {
  const compact: string = raw.trim().replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/')
  if (!compact) return ''
  const bytes: number[] = []
  let buffer: number = 0
  let bits: number = 0
  for (let i: number = 0; i < compact.length; i++) {
    const ch: string = compact[i]
    if (ch === '=') break
    const idx: number = POCKET_B64.indexOf(ch)
    if (idx < 0) return ''
    buffer = (buffer << 6) | idx
    bits += 6
    if (bits >= 8) {
      bits -= 8
      bytes.push((buffer >> bits) & 0xff)
    }
  }
  let out: string = ''
  for (let i: number = 0; i < bytes.length; i++) {
    const b: number = bytes[i]
    if (b < 0x80) out += String.fromCharCode(b)
    else if ((b & 0xe0) === 0xc0 && i + 1 < bytes.length) {
      out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[++i] & 0x3f))
    } else if ((b & 0xf0) === 0xe0 && i + 2 < bytes.length) {
      out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[++i] & 0x3f) << 6) | (bytes[++i] & 0x3f))
    } else {
      return ''
    }
  }
  return out
}

function queryParam(raw: string, key: string): string {
  for (const part of raw.split('&')) {
    const eq = part.indexOf('=')
    if (eq > 0 && part.slice(0, eq).toLowerCase() === key.toLowerCase()) {
      try { return decodeURIComponent(part.slice(eq + 1)) } catch { return '' }
    }
  }
  return ''
}

function linkId(raw: string): number {
  return /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : 0
}

function pocketSharedActivityNative(raw: string, depth: number): number {
  if (depth > 2) return 0
  const urls: string[] = raw.slice(0, 4096).match(/(?:https?|puapp|nishi|xyhui):\/\/[^\s<>"，。！；？]+/gi) ?? []
  for (let i: number = 0; i < urls.length; i++) {
    const url: string = urls[i].replace(/[.,;!?)]+$/, '')
    const direct: RegExpExecArray | null = /^(?:nishi:\/\/pocket\/|xyhui:\/\/)(?:activity|event)\/(\d+)(?:[/?#]|$)/i.exec(url)
    if (direct && linkId(direct[1])) return linkId(direct[1])
    const page: RegExpExecArray | null = /^(?:https?:\/\/h5\.pocketuni\.net(?:\/[^#]*)?#?\/share\/activityDetail\/?|nishi:\/\/pocket(?:\/[^?]*)?|puapp:\/\/pocketuni\.net(?:\/share)?\/?)\?([^#]*)$/i.exec(url)
    if (!page) continue
    if (/^puapp:/i.test(url)) {
      const ext: string = queryParam(page[1], 'ExtPar')
      if (ext) {
        try {
          const info: Record<string, unknown> | undefined = pocketDict(JSON.parse(ext))
          if (info && (!info['redirect_type'] || info['redirect_type'] === 'event')) {
            const relation: number = linkId(pocketText(info['relation_id'])) || pocketSharedActivityNative(pocketText(info['redirect_url']), depth + 1)
            if (relation) return relation
          }
        } catch { /* Try param / direct ID. */ }
      }
      const param: string = queryParam(page[1], 'param')
      if (param) {
        const decoded: string = pocketBase64DecodeUtf8(param)
        if (decoded) {
          try {
            const info: Record<string, unknown> | undefined = pocketDict(JSON.parse(decoded))
            const nested: number = info ? pocketSharedActivityNative(pocketText(info['url']), depth + 1) : 0
            if (nested) return nested
          } catch { /* Try direct ID. */ }
        }
      }
    }
    const id: number = linkId(queryParam(page[1], 'activityId'))
    if (id) return id
  }
  return 0
}

/** Only extract an ID. User input is never opened as a URL or used as a network origin. */
export function pocketSharedActivity(raw: string, depth: number = 0): number {
  if (depth > 0) return pocketSharedActivityNative(raw, depth)
  return NishiRollout.execute<number>(
    'pocket',
    (): number => pocketSharedActivityNative(raw, 0),
    (): number => nishiPocketExtractActivityId(raw) ?? 0,
    (a: number, b: number): boolean => a === b
  )
}

export class PocketCalendarDate {
  year: number = 2026
  month: number = 1
  day: number = 1

  constructor(year: number = 2026, month: number = 1, day: number = 1) {
    this.year = year
    this.month = month
    this.day = day
  }
}

export function pocketShanghaiToday(nowMillis: number = Date.now()): PocketCalendarDate {
  const d = new Date(nowMillis + 28800000)
  return new PocketCalendarDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

export function pocketShiftMonth(year: number, month: number, delta: number, today: PocketCalendarDate): PocketCalendarDate {
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1))
  const nextYear: number = shifted.getUTCFullYear()
  const nextMonth: number = shifted.getUTCMonth() + 1
  const nextDay: number = nextYear === today.year && nextMonth === today.month ? today.day : 1
  return new PocketCalendarDate(nextYear, nextMonth, nextDay)
}

export function pocketMonthGrid(year: number, month: number): number[] {
  const start = Date.UTC(year, month - 1, 1)
  const end = Date.UTC(year, month, 1)
  const offset: number = (new Date(start).getUTCDay() + 6) % 7
  const daysInMonth: number = Math.round((end - start) / 86400000)
  const result: number[] = []
  for (let i: number = 0; i < offset; i++) result.push(0)
  for (let d: number = 1; d <= daysInMonth; d++) result.push(d)
  return result
}

function pocketDatePrefix(year: number, month: number, day: number): string {
  const mm: string = (month < 10 ? '0' : '') + month.toString()
  if (day <= 0) return year.toString() + '-' + mm + '-'
  const dd: string = (day < 10 ? '0' : '') + day.toString()
  return year.toString() + '-' + mm + '-' + dd
}

function pocketNumberSetEqual(a: Set<number>, b: Set<number>): boolean {
  if (a.size !== b.size) return false
  const items: number[] = Array.from(a)
  for (let i: number = 0; i < items.length; i++) {
    if (!b.has(items[i])) return false
  }
  return true
}

export function pocketMarkedDays(items: PocketActivity[], year: number, month: number): Set<number> {
  return NishiRollout.execute<Set<number>>(
    'pocket',
    (): Set<number> => {
      const prefix: string = pocketDatePrefix(year, month, 0)
      const days: Set<number> = new Set<number>()
      for (let i: number = 0; i < items.length; i++) {
        const start: string = items[i].startTime
        if (start.startsWith(prefix) && start.length >= 10) {
          const day: number = Number(start.slice(8, 10))
          if (Number.isInteger(day) && day >= 1 && day <= 31) days.add(day)
        }
      }
      return days
    },
    (): Set<number> => {
      const converted: NishiPocketActivity[] = []
      for (let i: number = 0; i < items.length; i++) {
        converted.push(pocketActivityToNishi(items[i]))
      }
      const genDays: ReadonlyArray<number> = nishiPocketMarkedDaysInMonth(converted, year, month)
      const out: Set<number> = new Set<number>()
      for (let i: number = 0; i < genDays.length; i++) {
        out.add(genDays[i])
      }
      return out
    },
    pocketNumberSetEqual
  )
}

export function pocketActivitiesOnDay(items: PocketActivity[], year: number, month: number, day: number): PocketActivity[] {
  return NishiRollout.execute<PocketActivity[]>(
    'pocket',
    (): PocketActivity[] => {
      if (day <= 0) return items.slice()
      const key: string = pocketDatePrefix(year, month, day)
      return items.filter((item: PocketActivity): boolean => item.startTime.startsWith(key))
    },
    (): PocketActivity[] => {
      if (day <= 0) return items.slice()
      const converted: NishiPocketActivity[] = []
      for (let i: number = 0; i < items.length; i++) {
        converted.push(pocketActivityToNishi(items[i]))
      }
      const matched: ReadonlyArray<NishiPocketActivity> = nishiPocketActivitiesOnDay(converted, year, month, day)
      const out: PocketActivity[] = []
      for (let i: number = 0; i < matched.length; i++) {
        out.push(pocketActivityFromNishi(matched[i]))
      }
      return out
    },
    pocketActivitiesEqual
  )
}

export class PocketCreditModuleTab {
  code: number = 0
  title: string = ''
  constructor(code: number = 0, title: string = '') { this.code = code; this.title = title }
}

export class PocketCreditOverview {
  creditName: string = '素拓学分'
  laborCreditName: string = '劳动学分'
  laborName: string = '劳动教育'
  laborNameShort: string = '劳动'
  hasLabor: boolean = false
  hasYoungMarx: boolean = false
  realname: string = ''
  username: string = ''
}

function creditOverviewToNishi(overview: PocketCreditOverview): NishiCreditOverview {
  return new NishiCreditOverview(
    overview.creditName,
    overview.laborCreditName,
    overview.laborName,
    overview.laborNameShort,
    overview.hasLabor,
    overview.hasYoungMarx,
    overview.realname,
    overview.username
  )
}

function creditOverviewFromNishi(src: NishiCreditOverview): PocketCreditOverview {
  const out: PocketCreditOverview = new PocketCreditOverview()
  out.creditName = src.creditName
  out.laborCreditName = src.laborCreditName
  out.laborName = src.laborName
  out.laborNameShort = src.laborNameShort
  out.hasLabor = src.hasLabor
  out.hasYoungMarx = src.hasYoungMarx
  out.realname = src.realname
  out.username = src.username
  return out
}

function creditOverviewsEqual(a: PocketCreditOverview, b: PocketCreditOverview): boolean {
  return a.creditName === b.creditName &&
    a.laborCreditName === b.laborCreditName &&
    a.laborName === b.laborName &&
    a.laborNameShort === b.laborNameShort &&
    a.hasLabor === b.hasLabor &&
    a.hasYoungMarx === b.hasYoungMarx &&
    a.realname === b.realname &&
    a.username === b.username
}

function creditTabsEqual(a: PocketCreditModuleTab[], b: PocketCreditModuleTab[]): boolean {
  if (a.length !== b.length) return false
  for (let i: number = 0; i < a.length; i++) {
    if (a[i].code !== b[i].code || a[i].title !== b[i].title) return false
  }
  return true
}

export function pocketCreditTabs(overview: PocketCreditOverview): PocketCreditModuleTab[] {
  return NishiRollout.execute<PocketCreditModuleTab[]>(
    'credit',
    (): PocketCreditModuleTab[] => {
      const tabs: PocketCreditModuleTab[] = [new PocketCreditModuleTab(0, '二课类')]
      if (overview.hasLabor) {
        const short: string = overview.laborNameShort.trim() || '劳动'
        tabs.push(new PocketCreditModuleTab(1, short + '类'))
      }
      if (overview.hasYoungMarx) tabs.push(new PocketCreditModuleTab(3, '青马类'))
      return tabs
    },
    (): PocketCreditModuleTab[] => {
      const gen: ReadonlyArray<NishiCreditModuleTab> = nishiCreditTabs(creditOverviewToNishi(overview))
      const out: PocketCreditModuleTab[] = []
      for (let i: number = 0; i < gen.length; i++) {
        out.push(new PocketCreditModuleTab(gen[i].code, gen[i].title))
      }
      return out
    },
    creditTabsEqual
  )
}

export function pocketCreditLabel(overview: PocketCreditOverview, puType: number): string {
  return NishiRollout.execute<string>(
    'credit',
    (): string => {
      if (puType === 1) return overview.laborCreditName.trim() || '劳动学分'
      if (puType === 2) return '双创实践学分'
      return overview.creditName.trim() || '素拓学分'
    },
    (): string => nishiCreditLabel(creditOverviewToNishi(overview), puType),
    (a: string, b: string): boolean => a === b
  )
}

export class PocketCreditFormEntry {
  id: number = 0
  name: string = ''
  subtitle: string = ''
}

export class PocketCreditCategory {
  id: number = 0
  name: string = ''
  children: PocketCreditCategory[] = []
  forms: PocketCreditFormEntry[] = []
}

export class PocketCreditRecord {
  id: number = 0
  formId: number = 0
  name: string = ''
  categoryName: string = ''
  subCategoryName: string = ''
  formName: string = ''
  belongPath: string = ''
  puType: number = 0
  createdAt: string = ''
  auditor: string = ''
  auditor2: string = ''
  rejectReason: string = ''
  credit: string = ''
  isVolunteerMinutes: boolean = false
  volunteerMinutes: string = ''
  semesterName: string = ''
  limitNote: string = ''
}

export class PocketCreditAttachment {
  id: number = 0
  name: string = ''
  url: string = ''
}

export class PocketCreditDetailField {
  id: string = ''
  title: string = ''
  valueText: string = ''
  attachments: PocketCreditAttachment[] = []
}

export class PocketCreditAuditStep {
  id: string = ''
  auditorName: string = ''
  statusName: string = ''
  stepName: string = ''
  time: string = ''
  reason: string = ''
}

export class PocketCreditRecordDetail {
  id: number = 0
  formId: number = 0
  statusCode: number = 1
  statusLabel: string = '待审核'
  name: string = ''
  belongPath: string = ''
  createdAt: string = ''
  semesterLabel: string = '实践或获奖时间'
  semesterValue: string = ''
  isVolunteerMinutes: boolean = false
  ymName: string = ''
  fields: PocketCreditDetailField[] = []
  auditSteps: PocketCreditAuditStep[] = []
}

function creditCategoryFromNishi(src: NishiCreditCategory): PocketCreditCategory {
  const cat: PocketCreditCategory = new PocketCreditCategory()
  cat.id = src.id
  cat.name = src.name
  for (let i: number = 0; i < src.forms.length; i++) {
    const f: PocketCreditFormEntry = new PocketCreditFormEntry()
    f.id = src.forms[i].id
    f.name = src.forms[i].name
    f.subtitle = src.forms[i].subtitle
    cat.forms.push(f)
  }
  for (let i: number = 0; i < src.children.length; i++) {
    cat.children.push(creditCategoryFromNishi(src.children[i]))
  }
  return cat
}

function creditCategoryToNishi(src: PocketCreditCategory): NishiCreditCategory {
  const forms: NishiCreditFormEntry[] = []
  for (let i: number = 0; i < src.forms.length; i++) {
    forms.push(new NishiCreditFormEntry(src.forms[i].id, src.forms[i].name, src.forms[i].subtitle))
  }
  const children: NishiCreditCategory[] = []
  for (let i: number = 0; i < src.children.length; i++) {
    children.push(creditCategoryToNishi(src.children[i]))
  }
  return new NishiCreditCategory(src.id, src.name, children, forms)
}

function creditCategoryEqual(a: PocketCreditCategory, b: PocketCreditCategory): boolean {
  if (a.id !== b.id || a.name !== b.name || a.forms.length !== b.forms.length || a.children.length !== b.children.length) {
    return false
  }
  for (let i: number = 0; i < a.forms.length; i++) {
    if (
      a.forms[i].id !== b.forms[i].id ||
      a.forms[i].name !== b.forms[i].name ||
      a.forms[i].subtitle !== b.forms[i].subtitle
    ) {
      return false
    }
  }
  for (let i: number = 0; i < a.children.length; i++) {
    if (!creditCategoryEqual(a.children[i], b.children[i])) return false
  }
  return true
}

function creditCategoriesEqual(a: PocketCreditCategory[], b: PocketCreditCategory[]): boolean {
  if (a.length !== b.length) return false
  for (let i: number = 0; i < a.length; i++) {
    if (!creditCategoryEqual(a[i], b[i])) return false
  }
  return true
}

function creditRecordFromNishi(src: NishiCreditRecord): PocketCreditRecord {
  const rec: PocketCreditRecord = new PocketCreditRecord()
  rec.id = src.id
  rec.formId = src.formId
  rec.name = src.name
  rec.categoryName = src.categoryName
  rec.subCategoryName = src.subCategoryName
  rec.formName = src.formName
  rec.belongPath = src.belongPath
  rec.puType = src.puType
  rec.createdAt = src.createdAt
  rec.auditor = src.auditor
  rec.auditor2 = src.auditor2
  rec.rejectReason = src.rejectReason
  rec.credit = src.credit
  rec.isVolunteerMinutes = src.isVolunteerMinutes
  rec.volunteerMinutes = src.volunteerMinutes
  rec.semesterName = src.semesterName
  rec.limitNote = src.limitNote
  return rec
}

function creditRecordPageEqual(a: PocketPage<PocketCreditRecord>, b: PocketPage<PocketCreditRecord>): boolean {
  if (a.count !== b.count || a.page !== b.page || a.total !== b.total || a.items.length !== b.items.length) {
    return false
  }
  for (let i: number = 0; i < a.items.length; i++) {
    const x: PocketCreditRecord = a.items[i]
    const y: PocketCreditRecord = b.items[i]
    if (
      x.id !== y.id || x.formId !== y.formId || x.name !== y.name ||
      x.categoryName !== y.categoryName || x.subCategoryName !== y.subCategoryName ||
      x.formName !== y.formName || x.belongPath !== y.belongPath || x.puType !== y.puType ||
      x.createdAt !== y.createdAt || x.auditor !== y.auditor || x.auditor2 !== y.auditor2 ||
      x.rejectReason !== y.rejectReason || x.credit !== y.credit ||
      x.isVolunteerMinutes !== y.isVolunteerMinutes || x.volunteerMinutes !== y.volunteerMinutes ||
      x.semesterName !== y.semesterName || x.limitNote !== y.limitNote
    ) {
      return false
    }
  }
  return true
}

function creditRecordDetailFromNishi(src: NishiCreditRecordDetail): PocketCreditRecordDetail {
  const d: PocketCreditRecordDetail = new PocketCreditRecordDetail()
  d.id = src.id
  d.formId = src.formId
  if (src.status === NishiCreditStatusTabCases.Approved) {
    d.statusCode = 2
    d.statusLabel = '已通过'
  } else if (src.status === NishiCreditStatusTabCases.Rejected) {
    d.statusCode = 3
    d.statusLabel = '已驳回'
  } else {
    d.statusCode = 1
    d.statusLabel = '待审核'
  }
  d.name = src.name.trim() !== '' ? src.name : '未命名申请'
  d.belongPath = src.belongPath
  d.createdAt = src.createdAt
  d.isVolunteerMinutes = src.isVolunteerMinutes
  d.semesterLabel = src.isVolunteerMinutes ? '志愿服务时长' : src.semesterLabel
  d.semesterValue = src.semesterValue
  d.ymName = src.ymName
  for (let i: number = 0; i < src.fields.length; i++) {
    const sf: NishiCreditDetailField = src.fields[i]
    const f: PocketCreditDetailField = new PocketCreditDetailField()
    f.id = sf.id
    f.title = sf.title
    f.valueText = sf.valueText
    for (let j: number = 0; j < sf.attachments.length; j++) {
      const sa: NishiCreditAttachment = sf.attachments[j]
      const a: PocketCreditAttachment = new PocketCreditAttachment()
      a.id = sa.id
      a.name = sa.name
      a.url = sa.url
      f.attachments.push(a)
    }
    d.fields.push(f)
  }
  for (let i: number = 0; i < src.auditSteps.length; i++) {
    const ss: NishiCreditAuditStep = src.auditSteps[i]
    const step: PocketCreditAuditStep = new PocketCreditAuditStep()
    step.id = ss.id
    step.auditorName = ss.auditorName
    step.statusName = ss.statusName
    step.stepName = ss.stepName
    step.time = ss.time
    step.reason = ss.reason
    d.auditSteps.push(step)
  }
  return d
}

function creditRecordDetailsEqual(a: PocketCreditRecordDetail, b: PocketCreditRecordDetail): boolean {
  if (
    a.id !== b.id || a.formId !== b.formId || a.statusCode !== b.statusCode ||
    a.statusLabel !== b.statusLabel || a.name !== b.name || a.belongPath !== b.belongPath ||
    a.createdAt !== b.createdAt || a.semesterLabel !== b.semesterLabel ||
    a.semesterValue !== b.semesterValue || a.isVolunteerMinutes !== b.isVolunteerMinutes ||
    a.ymName !== b.ymName || a.fields.length !== b.fields.length ||
    a.auditSteps.length !== b.auditSteps.length
  ) {
    return false
  }
  for (let i: number = 0; i < a.fields.length; i++) {
    const fa: PocketCreditDetailField = a.fields[i]
    const fb: PocketCreditDetailField = b.fields[i]
    if (fa.title !== fb.title || fa.valueText !== fb.valueText || fa.attachments.length !== fb.attachments.length) {
      return false
    }
    for (let j: number = 0; j < fa.attachments.length; j++) {
      if (
        fa.attachments[j].id !== fb.attachments[j].id ||
        fa.attachments[j].name !== fb.attachments[j].name ||
        fa.attachments[j].url !== fb.attachments[j].url
      ) {
        return false
      }
    }
  }
  for (let i: number = 0; i < a.auditSteps.length; i++) {
    const sa: PocketCreditAuditStep = a.auditSteps[i]
    const sb: PocketCreditAuditStep = b.auditSteps[i]
    if (
      sa.auditorName !== sb.auditorName || sa.statusName !== sb.statusName ||
      sa.stepName !== sb.stepName || sa.time !== sb.time || sa.reason !== sb.reason
    ) {
      return false
    }
  }
  return true
}

export function pocketParseCreditOverview(infoBody: string, moduleBody: string = ''): PocketCreditOverview {
  return NishiRollout.execute<PocketCreditOverview>(
    'credit',
    (): PocketCreditOverview => {
      const out: PocketCreditOverview = new PocketCreditOverview()
      if (infoBody) {
        try {
          const json: Record<string, unknown> = pocketEnsureOk(infoBody)
          const data: Record<string, unknown> | undefined = pocketDict(json['data'])
          if (data) {
            if (pocketText(data['creditName']).trim()) out.creditName = pocketText(data['creditName']).trim()
            if (pocketText(data['laborCreditName']).trim()) out.laborCreditName = pocketText(data['laborCreditName']).trim()
            if (pocketText(data['laborName']).trim()) out.laborName = pocketText(data['laborName']).trim()
            if (pocketText(data['laborNameShort']).trim()) out.laborNameShort = pocketText(data['laborNameShort']).trim()
            out.realname = pocketText(data['realname']).trim()
            out.username = pocketText(data['username']).trim()
          }
        } catch { /* fallback defaults */ }
      }
      if (moduleBody) {
        try {
          const json: Record<string, unknown> = pocketEnsureOk(moduleBody)
          const data: Record<string, unknown> | undefined = pocketDict(json['data'])
          const list: Record<string, unknown>[] = pocketList(data?.['list'])
          for (let i: number = 0; i < list.length; i++) {
            const short: string = pocketText(list[i]['short']).trim()
            const enabled: boolean = pocketLong(list[i]['status']) === 1
            if (short === 'labor') out.hasLabor = enabled
            if (short === 'young_marx') out.hasYoungMarx = enabled
          }
        } catch { /* module list optional */ }
      }
      return out
    },
    (): PocketCreditOverview => creditOverviewFromNishi(nishiParseCreditOverview(infoBody, moduleBody)),
    creditOverviewsEqual
  )
}

function parseCreditCategoryNode(node: Record<string, unknown>): PocketCreditCategory | undefined {
  const cat: PocketCreditCategory = new PocketCreditCategory()
  cat.id = pocketLong(node['id'])
  cat.name = pocketPlainText(pocketText(node['name'])) || '未命名分类'
  const rawForms: Record<string, unknown>[] = pocketList(node['formList'])
  for (let i: number = 0; i < rawForms.length; i++) {
    const formId: number = pocketLong(rawForms[i]['id'])
    if (formId === 0) continue
    const form: PocketCreditFormEntry = new PocketCreditFormEntry()
    form.id = formId
    form.name = pocketPlainText(pocketText(rawForms[i]['name'])) || '申请表'
    form.subtitle = pocketPlainText(pocketText(rawForms[i]['title']))
    cat.forms.push(form)
  }
  const rawChildren: Record<string, unknown>[] = pocketList(node['children'])
  for (let i: number = 0; i < rawChildren.length; i++) {
    const child: PocketCreditCategory | undefined = parseCreditCategoryNode(rawChildren[i])
    if (child !== undefined) cat.children.push(child)
  }
  return cat.forms.length > 0 || cat.children.length > 0 ? cat : undefined
}

export function pocketParseCreditCategories(body: string): PocketCreditCategory[] {
  const json: Record<string, unknown> = pocketEnsureOk(body)
  return NishiRollout.execute<PocketCreditCategory[]>(
    'credit',
    (): PocketCreditCategory[] => {
      const data: Record<string, unknown> = pocketDict(json['data']) ?? {}
      const list: Record<string, unknown>[] = pocketList(data['list'])
      const out: PocketCreditCategory[] = []
      for (let i: number = 0; i < list.length; i++) {
        const parsed: PocketCreditCategory | undefined = parseCreditCategoryNode(list[i])
        if (parsed !== undefined) out.push(parsed)
      }
      return out
    },
    (): PocketCreditCategory[] => {
      const gen: ReadonlyArray<NishiCreditCategory> = nishiParseCreditCategories(body)
      const out: PocketCreditCategory[] = []
      for (let i: number = 0; i < gen.length; i++) {
        out.push(creditCategoryFromNishi(gen[i]))
      }
      return out
    },
    creditCategoriesEqual
  )
}

function filterSingleCreditCategory(cat: PocketCreditCategory, lower: string): PocketCreditCategory | undefined {
  if (cat.name.toLowerCase().includes(lower)) return cat
  const matchedForms: PocketCreditFormEntry[] = cat.forms.filter((f: PocketCreditFormEntry): boolean =>
    f.name.toLowerCase().includes(lower) || f.subtitle.toLowerCase().includes(lower))
  const matchedChildren: PocketCreditCategory[] = []
  for (let i: number = 0; i < cat.children.length; i++) {
    const next: PocketCreditCategory | undefined = filterSingleCreditCategory(cat.children[i], lower)
    if (next !== undefined) matchedChildren.push(next)
  }
  if (matchedForms.length === 0 && matchedChildren.length === 0) return undefined
  const filtered: PocketCreditCategory = new PocketCreditCategory()
  filtered.id = cat.id
  filtered.name = cat.name
  filtered.forms = matchedForms
  filtered.children = matchedChildren
  return filtered
}

export function filterPocketCreditCategories(categories: PocketCreditCategory[], keyword: string): PocketCreditCategory[] {
  return NishiRollout.execute<PocketCreditCategory[]>(
    'credit',
    (): PocketCreditCategory[] => {
      const lower: string = keyword.trim().toLowerCase()
      if (!lower) return categories
      const out: PocketCreditCategory[] = []
      for (let i: number = 0; i < categories.length; i++) {
        const matched: PocketCreditCategory | undefined = filterSingleCreditCategory(categories[i], lower)
        if (matched !== undefined) out.push(matched)
      }
      return out
    },
    (): PocketCreditCategory[] => {
      const converted: NishiCreditCategory[] = []
      for (let i: number = 0; i < categories.length; i++) {
        converted.push(creditCategoryToNishi(categories[i]))
      }
      const gen: ReadonlyArray<NishiCreditCategory> = nishiFilterCreditCategories(converted, keyword)
      const out: PocketCreditCategory[] = []
      for (let i: number = 0; i < gen.length; i++) {
        out.push(creditCategoryFromNishi(gen[i]))
      }
      return out
    },
    creditCategoriesEqual
  )
}

export function pocketParseCreditRecords(body: string): PocketPage<PocketCreditRecord> {
  const json: Record<string, unknown> = pocketEnsureOk(body)
  return NishiRollout.execute<PocketPage<PocketCreditRecord>>(
    'credit',
    (): PocketPage<PocketCreditRecord> => {
      const data: Record<string, unknown> = pocketDict(json['data']) ?? {}
      const out: PocketPage<PocketCreditRecord> = new PocketPage<PocketCreditRecord>()
      const list: Record<string, unknown>[] = pocketList(data['list'])
      for (let i: number = 0; i < list.length; i++) {
        const raw: Record<string, unknown> = list[i]
        const id: number = pocketLong(raw['id'])
        if (id === 0) continue
        const rec: PocketCreditRecord = new PocketCreditRecord()
        rec.id = id
        rec.formId = pocketLong(raw['formId'])
        rec.name = pocketText(raw['name']).trim()
        rec.categoryName = pocketPlainText(pocketText(raw['categoryName']))
        rec.subCategoryName = pocketPlainText(pocketText(raw['subCategoryName']))
        rec.formName = pocketPlainText(pocketText(raw['formName']))
        rec.belongPath = [rec.categoryName, rec.subCategoryName, rec.formName].filter((s: string): boolean => s.length > 0).join('-')
        rec.puType = pocketLong(raw['puType'])
        rec.createdAt = pocketText(raw['createdAt'])
        rec.auditor = pocketText(raw['auditor'])
        rec.auditor2 = pocketText(raw['auditor2'])
        rec.rejectReason = pocketText(raw['deleteReason'])
        rec.credit = pocketText(raw['credit'])
        rec.isVolunteerMinutes = pocketLong(raw['isZyfw']) === 1
        rec.volunteerMinutes = pocketText(raw['zyfw'])
        rec.semesterName = pocketText(raw['semName'])
        rec.limitNote = pocketText(raw['limitStr'])
        out.items.push(rec)
      }
      const meta: [number, number, number] = pocketPageMeta(data)
      out.count = meta[0]; out.page = meta[1]; out.total = meta[2]
      return out
    },
    (): PocketPage<PocketCreditRecord> => {
      const gen: NishiCreditRecordPage = nishiParseCreditRecords(body, 0)
      const out: PocketPage<PocketCreditRecord> = new PocketPage<PocketCreditRecord>()
      for (let i: number = 0; i < gen.items.length; i++) {
        out.items.push(creditRecordFromNishi(gen.items[i]))
      }
      out.count = gen.count
      out.page = gen.page
      out.total = gen.total
      return out
    },
    creditRecordPageEqual
  )
}

export function mergePocketCreditRecords(old: PocketCreditRecord[], incoming: PocketCreditRecord[]): PocketCreditRecord[] {
  const seen = new Set<number>()
  return old.concat(incoming).filter((item: PocketCreditRecord) => {
    if (seen.has(item.id)) return false
    seen.add(item.id)
    return true
  })
}

function creditFormatEpoch(seconds: number, withTime: boolean): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return ''
  const d = new Date(seconds * 1000 + 28800000)
  const two = (v: number): string => (v < 10 ? '0' : '') + v.toString()
  const datePart: string = d.getUTCFullYear().toString() + '-' + two(d.getUTCMonth() + 1) + '-' + two(d.getUTCDate())
  return withTime ? datePart + ' ' + two(d.getUTCHours()) + ':' + two(d.getUTCMinutes()) : datePart
}

function parseCreditAttachments(value: unknown): PocketCreditAttachment[] {
  const list: Record<string, unknown>[] = pocketList(value)
  const out: PocketCreditAttachment[] = []
  for (let i: number = 0; i < list.length; i++) {
    const att = new PocketCreditAttachment()
    att.id = pocketLong(list[i]['id']) || pocketLong(list[i]['attachId'])
    att.name = pocketText(list[i]['name']).trim() || pocketText(list[i]['fileName']).trim() || '附件'
    att.url = pocketMediaUrl(pocketText(list[i]['url']) || pocketText(list[i]['path']))
    out.push(att)
  }
  return out
}

function pocketParseCreditRecordDetailNative(json: Record<string, unknown>, fallbackFormId: number): PocketCreditRecordDetail {
  const data: Record<string, unknown> = pocketDict(json['data']) ?? {}
  const d: PocketCreditRecordDetail = new PocketCreditRecordDetail()
  d.id = pocketLong(data['id'])
  d.formId = pocketLong(data['formId']) || fallbackFormId
  const rawStatus: number = pocketLong(data['status'])
  if (rawStatus === 1) { d.statusCode = 2; d.statusLabel = '已通过' }
  else if (rawStatus === -1) { d.statusCode = 3; d.statusLabel = '已驳回' }
  else { d.statusCode = 1; d.statusLabel = '待审核' }
  d.name = pocketText(data['name']).trim() || '未命名申请'
  d.belongPath = [
    pocketPlainText(pocketText(data['categoryName'])),
    pocketPlainText(pocketText(data['subCategoryName'])),
    pocketPlainText(pocketText(data['formName']))
  ].filter((s: string): boolean => s.length > 0).join('-')
  d.createdAt = pocketText(data['createdAt'])
  d.isVolunteerMinutes = pocketLong(data['isZyfw']) === 1
  const semName: string = pocketText(data['semName'])
  const zyfw: string = pocketText(data['zyfw'])
  d.semesterLabel = d.isVolunteerMinutes ? '志愿服务时长' : '实践或获奖时间'
  d.semesterValue = d.isVolunteerMinutes ? (semName + zyfw + '(分钟)') : semName
  d.ymName = pocketLong(data['ymID']) !== 0 ? pocketText(data['ymName']) : ''
  const rawOpts: Record<string, unknown>[] = pocketList(data['formOpt'])
  for (let i: number = 0; i < rawOpts.length; i++) {
    const opt: Record<string, unknown> = rawOpts[i]
    const fieldType: number = pocketLong(opt['type'])
    const fieldName: string = pocketText(opt['name'])
    const rawValue: string = pocketText(opt['value']).trim()
    const credit: string = pocketText(opt['credit']).trim()
    const rawRange: unknown = opt['timeRange']
    const range: number[] = Array.isArray(rawRange) ? (rawRange as unknown[]).map((v: unknown): number => pocketLong(v)) : []
    let valueText: string = rawValue
    if (fieldType === 5 && !rawValue && range.length >= 2) {
      valueText = creditFormatEpoch(range[0], true) + ' ~ ' + creditFormatEpoch(range[1], true)
    } else if (fieldType === 6 && !rawValue && range.length >= 1) {
      valueText = creditFormatEpoch(range[0], false)
    } else if (fieldType === 3 && pocketNonZero(credit)) {
      valueText = rawValue ? rawValue + '（' + credit + '）' : '(' + credit + ')'
    }
    const f: PocketCreditDetailField = new PocketCreditDetailField()
    f.id = i.toString() + ':' + pocketLong(opt['id']).toString() + ':' + fieldName
    f.title = fieldName
    f.valueText = valueText
    f.attachments = parseCreditAttachments(opt['attachInfo'])
    d.fields.push(f)
  }
  const rawAudits: Record<string, unknown>[] = pocketList(data['auditList']).length > 0 ?
    pocketList(data['auditList']) : pocketList(data['auditInfo'])
  for (let i: number = 0; i < rawAudits.length; i++) {
    const a: Record<string, unknown> = rawAudits[i]
    const step: PocketCreditAuditStep = new PocketCreditAuditStep()
    step.id = i.toString() + ':' + pocketText(a['auditorName']) + ':' + pocketText(a['time'])
    step.auditorName = pocketText(a['auditorName']) || pocketText(a['auditor']) || pocketText(a['realname'])
    step.statusName = pocketText(a['statusName']) || pocketText(a['status'])
    step.stepName = pocketText(a['stepName']) || pocketText(a['title'])
    step.time = pocketText(a['time']) || pocketText(a['auditTime']) || pocketText(a['updatedAt'])
    step.reason = pocketText(a['reason']) || pocketText(a['remark']) || pocketText(a['deleteReason'])
    if (step.auditorName || step.statusName || step.stepName || step.reason) d.auditSteps.push(step)
  }
  return d
}

export function pocketParseCreditRecordDetail(body: string, fallbackFormId: number = 0): PocketCreditRecordDetail {
  const json: Record<string, unknown> = pocketEnsureOk(body)
  return NishiRollout.execute<PocketCreditRecordDetail>(
    'credit',
    (): PocketCreditRecordDetail => pocketParseCreditRecordDetailNative(json, fallbackFormId),
    (): PocketCreditRecordDetail => {
      const gen: NishiCreditRecordDetail | undefined = nishiParseCreditRecordDetail(body, fallbackFormId)
      return gen !== undefined ? creditRecordDetailFromNishi(gen) : pocketParseCreditRecordDetailNative(json, fallbackFormId)
    },
    creditRecordDetailsEqual
  )
}

function validId(id: number): number {
  if (!Number.isSafeInteger(id) || id < 1) throw pocketMessage('编号无效')
  return id
}

function pocketData(body: string): Record<string, unknown> {
  const data = pocketDict(pocketEnsureOk(body)['data'])
  if (!data) throw pocketTransient('PU 口袋返回了无法识别的数据')
  return data
}

function todoPath(kind: string): string {
  const index = POCKET_TODOS.indexOf(kind)
  if (index === -1) throw pocketMessage('未识别的活动分类')
  return 'apis/todo/' + ['signInTodo', 'signOutTodo', 'evaluate'][index]
}

function combine(parts: string[]): string {
  return parts.filter((v: string) => v.trim().length > 0).join(' · ')
}

export function pocketMore<T>(batch: PocketPage<T>, loaded: number, limit: number = 20): boolean {
  return batch.items.length > 0 && (batch.count > 0 ? loaded < batch.count : batch.items.length >= limit)
}

export function mergePocketEntries(old: PocketEntry[], incoming: PocketEntry[]): PocketEntry[] {
  const seen = new Set<string>()
  return old.concat(incoming).filter((item: PocketEntry) => {
    if (seen.has(item.key)) return false
    seen.add(item.key)
    return true
  })
}

export function mergePocketActivities(old: PocketActivity[], incoming: PocketActivity[]): PocketActivity[] {
  const seen = new Set<number>()
  return old.concat(incoming).filter((item: PocketActivity) => {
    if (seen.has(item.id)) return false
    seen.add(item.id)
    return true
  })
}

function pocketEntries(kind: string, data: Record<string, unknown>): PocketPage<PocketEntry> {
  const out = new PocketPage<PocketEntry>()
  const school = kind === '校内通知' ? pocketList(data['msgList']) : []
  const list = school.length ? school : pocketList(data['list'])
  for (let index = 0; index < list.length; index++) {
    const raw = list[index]
    const field = (name: string): string => pocketText(raw[name]).trim()
    const entry = new PocketEntry()
    entry.id = pocketLong(raw['id'])
    entry.time = field('createdAt')
    entry.content = pocketPlainText(field('content'))
    if (kind === '二课部落') {
      if (!entry.id) continue
      entry.title = field('name') || '部落'
      entry.subtitle = combine([field('typeName'), field('college'), field('activeNum') ? '活跃度 ' + field('activeNum') : ''])
    } else if (kind === '活动公告') {
      const author = pocketDict(raw['creater'])
      entry.title = field('title') || '公告'
      entry.subtitle = author ? pocketText(author['realname']) || pocketText(author['name']) : field('creater') || field('realname')
    } else if (kind === '活动成员') {
      entry.id = pocketLong(raw['uid']) || entry.id
      entry.title = field('realname') || '同学'
      entry.subtitle = combine([field('class'), field('major') || field('college'), field('level'), field('signName')])
    } else if (kind === '学分认定') {
      if (!entry.id) continue
      entry.title = field('name') || pocketPlainText(field('formName')) || '学分认定'
      entry.subtitle = combine([field('semName'), pocketPlainText(field('categoryName')), pocketPlainText(field('subCategoryName'))])
      entry.content = combine([field('credit') ? field('credit') + ' 学分' : '', field('auditor'), field('auditor2'),
        field('deleteReason'), field('limitStr')])
    } else {
      entry.title = field('title') || kind
      entry.subtitle = kind
      entry.time = field('updatedAt') || entry.time
      entry.content = entry.content || pocketPlainText(field('shortX'))
      entry.unread = field('isRead') === '1'
    }
    entry.key = kind + ':' + (entry.id || field('code') + ':' + entry.time + ':' + entry.title)
    out.items.push(entry)
  }
  const meta = pocketPageMeta(data)
  out.count = meta[0]; out.page = meta[1]; out.total = meta[2]
  return out
}

function signRecords(data: Record<string, unknown>): PocketPage<PocketEntry> {
  const out = new PocketPage<PocketEntry>()
  for (const step of ['In', 'Out']) {
    const entry = new PocketEntry()
    entry.key = step
    entry.title = step === 'In' ? '签到' : '签退'
    entry.subtitle = pocketFlag(data['isSign' + step]) ? '已完成' : '未完成'
    entry.time = pocketText(data['sign' + step + 'Time'])
    entry.content = combine([pocketText(data['sign' + step + 'Address']), pocketText(data['sign' + step + 'Remark'])])
    out.items.push(entry)
  }
  if (pocketFlag(data['isMidSign'])) {
    for (const item of pocketList(data['midSignList'])) {
      const entry = new PocketEntry()
      entry.key = String(out.items.length)
      entry.title = pocketText(item['name']) || pocketText(item['title']) || pocketText(item['remark']) || '中途签到'
      entry.time = pocketText(item['createdAt']) || pocketText(item['time'])
      entry.content = pocketText(item['address'])
      out.items.push(entry)
    }
  }
  if (pocketFlag(data['multiSign'])) {
    const entry = new PocketEntry()
    entry.key = 'multiSign'
    entry.title = '多次签到'
    const done: string = pocketText(data['multiSignOkCount']) || '0'
    const total: string = pocketText(data['multiSignCount']) || '0'
    entry.subtitle = done + ' / ' + total
    out.items.push(entry)
  }
  return out
}

export interface PocketClientOptions {
  lutBase?: string
  legacyBase?: string
  schoolName?: string
}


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
    if (status === 401) throw pocketAuth('登录已过期，请重新输入密码')
    if (status < 200 || (status >= 300 && status < 400) || status >= 500) throw pocketTransient('PU 口袋服务暂时不可用（' + status + '）')
    if (status >= 400) {
      pocketEnsureOk(text)
      throw pocketMessage('请求失败（' + status + '）')
    }
    if (text === '') {
      throw pocketTransient('PU 口袋没有返回数据（' + status + '）')
    }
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

  serializedSession(): string {
    const s = this.record.session
    const session = { lutToken: s.lutToken, goId: s.goId, uid: s.uid, schoolGoId: s.schoolGoId,
      userName: s.userName, realname: s.realname, schoolCode: s.schoolCode, schoolName: s.schoolName }
    return JSON.stringify({ session: session, studentId: this.record.studentId })
  }

  private storeRecord(session: PocketSession, studentId: string): void {
    session.oauthToken = ''
    session.oauthSecret = ''
    this.record.session = session
    this.record.studentId = studentId
    this.pendingSchool = undefined
    this.store.save(this.serializedSession())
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
    if (!candidate.ready()) throw pocketMessage('登录未完成，请重试')
    this.storeRecord(candidate, id)
    return undefined
  }

  async loginSms(phone: string, code: string, username: string, sid: string, account: string): Promise<void> {
    if (code.trim() === '') throw pocketMessage('请输入短信验证码')
    const school: PocketSchool = this.pendingSchool !== undefined ? this.pendingSchool : await this.resolveSchool()
    const candidate: PocketSession = new PocketSession()
    candidate.schoolName = POCKET_SCHOOL_NAME; candidate.schoolGoId = school.id; candidate.schoolCode = school.code
    const schoolId: number = Number(sid === '' ? candidate.schoolGoId : sid)
    const challenge: PocketSmsChallenge | undefined = pocketApplyLogin(candidate,
      await this.postJson(candidate, 'uc/user/login', pocketSmsLoginBody(phone, code, username, Number.isFinite(schoolId) ? schoolId : 0)))
    if (challenge !== undefined) throw pocketMessage('需要再次短信验证')
    const trimmed: string = account.trim()
    if (!candidate.ready()) throw pocketMessage('登录未完成，请重试')
    this.storeRecord(candidate, trimmed)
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
    const detail = pocketParseActivityDetail(await this.read('apis/activity/info', { id: validId(id) }))
    if (detail.id !== id) throw pocketMessage('未能读取该活动')
    return detail
  }

  private async read(path: string, body?: Record<string, unknown>): Promise<string> {
    const s = this.record.session
    if (!s.ready()) throw pocketAuth('登录已过期，请重新输入密码')
    return body === undefined ? this.getLut(s, path) : this.postJson(s, path, body)
  }

  async activityList(kind: string, page: number, title: string = ''): Promise<PocketPage<PocketActivity>> {
    if (kind === '校园活动') return this.activities(page, title)
    const index = POCKET_MINE.indexOf(kind)
    if (index >= 0) {
      const type = [1, 2, 5, 3, 4][index]
      return pocketParseActivities(await this.read('apis/activity/myList/new', { type: type, page: page, limit: 20 }))
    }
    if (kind === '我的收藏') return pocketParseActivities(await this.read('apis/activity/collect/list?page=' + page + '&limit=20'))
    if (kind === '扫码签到') return pocketParseActivities(await this.read('apis/activity/canSignList'))
    return pocketParseActivities(await this.read(todoPath(kind), { page: page, limit: 20 }))
  }

  async monthActivities(year: number, month: number, mine: boolean): Promise<PocketActivity[]> {
    const start = Date.UTC(year, month - 1, 1, -8) / 1000
    const end = Date.UTC(year, month, 1, -8) / 1000 - 1
    return pocketParseActivities(await this.read('apis/activity/list',
      { page: 1, limit: 100, startTime: start, endTime: end, my: mine ? 1 : 0 })).items
  }

  async stats(): Promise<PocketStats> {
    const data = pocketData(await this.read('apis/user/pc-info', {}))
    const out = new PocketStats()
    out.credit = pocketText(data['credit'])
    out.integrity = pocketText(data['cx'])
    out.beans = pocketText(data['puAmount'])
    out.todos = await Promise.all(POCKET_TODOS.map(async (kind: string): Promise<string> => {
      try {
        const todo = pocketData(await this.read(todoPath(kind), { page: 1, limit: 1 }))
        return pocketText(pocketDict(todo['pageInfo'])?.['count']) || String(pocketList(todo['list']).length)
      } catch (e) {
        if (e instanceof PocketError && e.isAuth) throw e
        return '--'
      }
    }))
    return out
  }

  async entries(kind: string, page: number, id: number = 0, title: string = ''): Promise<PocketPage<PocketEntry>> {
    const args: Record<string, unknown> = { page: page, limit: 20 }
    let path: string
    if (kind === '二课部落') {
      if (title.trim()) args['title'] = title.trim()
      path = 'apis/tribe/list'
    } else if (kind === '活动公告' || kind === '活动成员') {
      args['activityId'] = validId(id)
      path = kind === '活动公告' ? 'apis/activity/news/list' : 'apis/activity/member'
    } else if (kind === '学分认定') {
      if (id < 1 || id > 3) throw pocketMessage('请选择审核状态')
      args['type'] = id
      args['limit'] = 10
      path = 'apis/apply/myList'
    } else if (kind === '签到记录') {
      return signRecords(pocketData(await this.read('apis/activity/sign/result', { activityId: validId(id) })))
    } else if (kind === '消息') {
      const merged = new PocketPage<PocketEntry>()
      for (const source of ['系统通知', '校内通知']) {
        try {
          const data = pocketData(await this.read(source === '系统通知' ? 'apis/msg/notify/list' : 'apis/msg/list', args))
          const batch = pocketEntries(source, data)
          merged.items = mergePocketEntries(merged.items, batch.items)
          if (pocketMore(batch, (page - 1) * 20 + batch.items.length)) merged.total = page + 1
        } catch (error) {
          if (error instanceof PocketError && error.isAuth) throw error
          if (source === '校内通知' && merged.page === 0) throw error
          continue
        }
        merged.page = page
      }
      merged.items.sort((a, b) => b.time.localeCompare(a.time))
      return merged
    } else throw pocketMessage('未识别的页面')
    return pocketEntries(kind, pocketData(await this.read(path, args)))
  }

  async tribe(id: number): Promise<PocketTribe> {
    const data = pocketData(await this.read('apis/tribe/info', { tribeID: validId(id) }))
    const out = new PocketTribe()
    out.id = pocketLong(data['id'])
    if (out.id !== id) throw pocketMessage('未能读取该部落')
    out.name = pocketText(data['name']) || '部落'
    out.meta = combine([pocketText(data['typeName']), pocketText(data['college'])])
    out.intro = pocketPlainText(pocketText(data['intro']) || pocketText(data['description']) ||
      pocketText(data['content']) || pocketText(data['remark']))
    if (pocketText(data['joinStatus']) === '3') out.action = '退出部落'
    else {
      try {
        const reply = pocketEnsureOk(await this.read('apis/tribe/joinInfo', { tribeId: id }))
        out.action = pocketDict(reply['data']) ? '取消申请' : '申请加入'
      } catch (e) {
        if (!(e instanceof PocketError) || e.isAuth || e.isTransient) throw e
        out.action = '申请加入'
      }
    }
    return out
  }

  async changeTribe(id: number, action: string): Promise<void> {
    validId(id)
    if (action === '申请加入') {
      pocketEnsureOk(await this.read('apis/tribe/join',
        { tribeID: id, reason: '通过泥石申请加入', hobby: '', joinMsg: '', allowAdjust: 1 }))
    } else if (action === '取消申请') pocketEnsureOk(await this.read('apis/tribe/cancel', { tribeId: id }))
    else if (action === '退出部落') pocketEnsureOk(await this.read('apis/tribe/exit/' + id))
    else throw pocketMessage('这个操作暂时不能在泥石里完成')
  }

  async perform(id: number, event: string, input: string = '', star: number = 5): Promise<string> {
    const args: Record<string, unknown> = { activityId: validId(id) }
    let path = ''
    let success = ''
    switch (event) {
      case 'join': path = 'join'; success = '已报名'; break
      case 'cancel': path = 'cancel'; success = '已取消报名'; break
      case 'cancel_apply':
        path = 'cancel/apply'; success = '已取消申请'; args['reason'] = input.trim(); break
      case 'collect': path = 'collect/add'; success = '已收藏'; break
      case 'cancelCollect': path = 'collect/del'; success = '已取消收藏'; break
      case 'signIn':
      case 'signOut':
        if (!input.trim()) throw pocketMessage('请先获取或填写签到地点')
        path = event + 'Gps'; args['signInAddress'] = input.trim()
        success = event === 'signOut' ? '签退成功' : '签到成功'
        break
      case 'evaluate':
        if (!Number.isInteger(star) || star < 1 || star > 5) throw pocketMessage('请选择评分')
        path = 'evaluate/add'; success = '已提交评价'; args['star'] = star; args['content'] = input.trim()
        break
      default: throw pocketMessage('这个操作暂时不能在泥石里完成')
    }
    const reply = pocketEnsureOk(await this.read('apis/activity/' + path, args))
    return pocketText(reply['message']) || success
  }

  async scanSign(id: number, code: PocketScan, signOut: boolean): Promise<string> {
    if (!code.uid || !code.timestamp || Math.abs(Math.floor(Date.now() / 1000) - code.timestamp) > 30) {
      throw pocketMessage('二维码已超过 30 秒，请让同学刷新后再扫')
    }
    const reply = pocketEnsureOk(await this.read(signOut ? 'apis/activity/signOut' : 'apis/activity/signIn',
      { activityId: validId(id), mid: code.uid }))
    return pocketText(reply['message']) || (signOut ? '签退成功' : '签到成功')
  }

  async creditOverview(): Promise<PocketCreditOverview> {
    const infoBody: string = await this.read('uc/user/infocurr')
    pocketEnsureOk(infoBody)
    let moduleBody: string = ''
    try {
      moduleBody = await this.read('apis/mapping/module', {})
    } catch (e) {
      if (e instanceof PocketError && e.isAuth) throw e
      moduleBody = ''
    }
    return pocketParseCreditOverview(infoBody, moduleBody)
  }

  async creditCategories(puType: number): Promise<PocketCreditCategory[]> {
    const code: number = Number.isInteger(puType) && puType >= 0 ? puType : 0
    return pocketParseCreditCategories(await this.read('apis/apply/list?puType=' + code.toString()))
  }

  async creditRecords(type: number, page: number): Promise<PocketPage<PocketCreditRecord>> {
    if (!Number.isInteger(type) || type < 1 || type > 3) throw pocketMessage('请选择审核状态')
    return pocketParseCreditRecords(await this.read('apis/apply/myList', { type: type, page: page, limit: 10 }))
  }

  async creditRecordDetail(id: number, formId: number = 0): Promise<PocketCreditRecordDetail> {
    return pocketParseCreditRecordDetail(await this.read('apis/apply/detail', { id: validId(id) }), formId)
  }

  async deleteCreditRecord(id: number): Promise<void> {
    pocketEnsureOk(await this.read('apis/apply/del', { id: validId(id) }))
  }
}

/** Default random IV generator shape for a future native signer (caller supplies actual bytes). */
export function pocketFreshIv(random16: number[]): number[] {
  if (random16.length !== 16) throw new Error('POCKET_SIGN_IV')
  return random16.slice(0, 16)
}
