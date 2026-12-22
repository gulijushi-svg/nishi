import { common } from '@kit.AbilityKit'
import { ScheduleData } from '../schedule/ScheduleModel'
import { YearTerm, termOf } from '../schedule/ScheduleParity'
import { readSchedule } from '../schedule/ScheduleStore'
import { clearProviderSchedule, replaceAcademicSchedule, replaceFirstTeachingSchedule } from '../schedule/ScheduleTermStore'
import { AcademicData, AcademicTerm, schoolTerm } from '../study/AcademicData'
import { AcademicBook, clearImports, mergeSchoolResults, replaceSet } from '../study/AcademicBook'
import { AcademicFeed, AcademicQuery, fetchAcademic, fetchGradeHistory, fetchLearning, fetchWebGrades } from '../study/AcademicFeed'
import { readAcademics, saveAcademics } from '../study/AcademicStore'
import {
  SchoolHttps, SchoolRsa, SecureTeachingSession, forgetSecureTeaching, persistSecureTeaching,
  readSecureTeaching, teachingOwner
} from './TeachingNative'
import { NativeTimetable, ORIGIN, SchoolCookieJar, TeachingConnection, teachingDiagnosticHelp, webScheduleStudent } from './TeachingProtocol'

let epoch: number = 0
let connection: TeachingConnection | undefined = undefined
let stored: SecureTeachingSession | undefined = undefined
let mutation: Promise<ScheduleData> | undefined = undefined
let reading: boolean = false
let restoring: boolean = false
let initialized: boolean = false
let signingOut: boolean = false
let logoutPending: boolean = false
let vaultQueue: Promise<void> = Promise.resolve()
let academicQueue: Promise<void> = Promise.resolve()

function mutateVault(token: number, duringLogout: boolean, task: () => Promise<void>): Promise<void> {
  const result: Promise<void> = vaultQueue.then(async (): Promise<void> => {
    if (token !== epoch || (signingOut && !duringLogout)) throw new Error('SESSION_CHANGED')
    await task()
  })
  // Chain only settlement; don't let a rejected older action block logout cleanup.
  vaultQueue = result.catch((): void => {})
  return result
}

function credentialCopy(value: SecureTeachingSession): SecureTeachingSession {
  return JSON.parse(JSON.stringify(value)) as SecureTeachingSession
}

function writeVault(record: SecureTeachingSession, token: number, duringLogout: boolean = false): Promise<void> {
  const copy: SecureTeachingSession = credentialCopy(record)
  return mutateVault(token, duringLogout, () => persistSecureTeaching(copy))
}

class NativeAcademicFeed implements AcademicFeed {
  private source: TeachingConnection
  private valid: () => boolean

  constructor(source: TeachingConnection, valid: () => boolean) {
    this.source = source
    this.valid = valid
  }

  active(): boolean {
    return this.valid()
  }

  async read(query: AcademicQuery): Promise<string> {
    if (query.origin !== ORIGIN || !this.active()) throw new Error('SESSION_CHANGED')
    return this.source.academic(query.path, query.method, query.form)
  }
}

function archiveFields(fields: SecureTeachingSession | undefined, active: boolean): void {
  // Never publish cookie/password into reactive storage or page params.
  if (!active) AppStorage.setOrCreate<boolean>('nishiTeachingConnected', false)
  AppStorage.setOrCreate<string>('nishiTeachingIdentity', fields === undefined ? '' : fields.owner)
  AppStorage.setOrCreate<boolean>('nishiTeachingRemembered', fields !== undefined && fields.password !== '')
  AppStorage.setOrCreate<string>('nishiStudentId', fields === undefined ? '' : fields.student.id)
  AppStorage.setOrCreate<string>('nishiStudentName', fields === undefined ? '' : fields.student.name)
  AppStorage.setOrCreate<string>('nishiStudentMajor', fields === undefined ? '' : fields.student.major)
  AppStorage.setOrCreate<string>('nishiStudentGrade', fields === undefined ? '' : fields.student.grade)
  AppStorage.setOrCreate<string>('nishiStudentDepartment', fields === undefined ? '' : fields.student.department)
  AppStorage.setOrCreate<string>('nishiStudentClass', fields === undefined ? '' : fields.student.className)
  if (active) AppStorage.setOrCreate<boolean>('nishiTeachingConnected', true)
}

function publishLogoutPending(value: boolean): void {
  logoutPending = value
  AppStorage.setOrCreate<boolean>('nishiTeachingLogoutPending', value)
}

function guard(token: number): void {
  if (token !== epoch || signingOut) throw new Error('SESSION_CHANGED')
}

function failureCode(error: Error): string {
  return error.message
}

async function safeVault(record: SecureTeachingSession, token: number): Promise<void> {
  try {
    await writeVault(record, token)
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'SECURE_STORE_TOO_LARGE' || record.jar === '') {
      throw new Error('SECURE_STORE_UNAVAILABLE')
    }
    // Never truncate or downgrade to plaintext. Only remembered password and
    // verified profile metadata are retained when the session exceeds the secure item limit.
    record.jar = ''
    await writeVault(record, token)
  }
}

async function clearSchoolCache(context: common.Context, owner: string): Promise<void> {
  if (owner === '') return
  const cache: AcademicBook = await readAcademics(context, owner)
  if (cache.sets.length > 0) await saveAcademics(context, clearImports(cache), owner)
}

async function finishLocalLogout(context: common.Context, record: SecureTeachingSession | undefined): Promise<void> {
  if (record !== undefined) {
    record.state = 'clearing'
    record.password = ''
    record.jar = ''
    await writeVault(record, epoch, true)
  }
  await clearProviderSchedule(context, 'teaching')
  if (record !== undefined) await clearSchoolCache(context, record.owner)
  await mutateVault(epoch, true, () => forgetSecureTeaching())
  stored = undefined
  archiveFields(undefined, false)
  publishLogoutPending(false)
}

// The vault and the active schedule use different storage APIs. A process
// interrupted between their two atomic writes must never attach a previous
// anonymous timetable to the new account on the next launch.
async function boundSession(context: common.Context, token: number): Promise<SecureTeachingSession | undefined> {
  const current = await readSecureTeaching()
  guard(token)
  if (!current || current.state === 'clearing' || current.teachingGeneration === undefined) return current
  if (AppStorage.get<boolean>('nishiDemoMode')) throw new Error('SESSION_CHANGED')
  const active = await readSchedule(context)
  guard(token)
  if (AppStorage.get<boolean>('nishiDemoMode')) throw new Error('SESSION_CHANGED')
  if (current.teachingGeneration === active.teachingGeneration) return current
  if (current.teachingGeneration !== active.teachingGeneration + 1) throw new Error('SCHEDULE_OWNER_CHANGED')
  // The first schedule commit did not run. Only discard the uncommitted record.
  await mutateVault(token, false, () => forgetSecureTeaching())
  guard(token)
  return undefined
}

export async function restoreTeaching(context: common.Context): Promise<void> {
  if (initialized || restoring || mutation !== undefined || signingOut || logoutPending) return
  restoring = true
  const token: number = ++epoch
  try {
    await vaultQueue
    const before: SecureTeachingSession | undefined = await boundSession(context, token)
    guard(token)
    if (before === undefined) { initialized = true; return }
    if (before.state === 'clearing') {
      signingOut = true
      archiveFields(undefined, false)
      publishLogoutPending(true)
      try { await finishLocalLogout(context, before) } finally { signingOut = false }
      initialized = true
      return
    }
    stored = before
    archiveFields(before, false)
    initialized = true
    if (before.jar === '') return
    const candidate: TeachingConnection = new TeachingConnection(new SchoolHttps(), new SchoolRsa(),
      (): boolean => token === epoch && !signingOut, SchoolCookieJar.load(before.jar))
    const term: AcademicTerm = schoolTerm()
    // An encrypted cookie is not evidence that the school still authenticates this account.
    await candidate.loginSchedule(before.account, term.year, term.semester)
    guard(token)
    connection = candidate
    archiveFields(before, true)
  } catch (error) {
    if (token === epoch && !signingOut) {
      connection = undefined
      archiveFields(logoutPending ? undefined : stored, false)
      if (!logoutPending && error instanceof Error && error.message === 'SESSION_EXPIRED' && stored !== undefined) {
        stored.jar = ''
        try { await writeVault(stored, token) } catch { /* no plaintext fallback */ }
      }
    }
  } finally {
    restoring = false
  }
}

function persistGrade(context: common.Context, owner: string, data: AcademicData, token: number): Promise<void> {
  return persistResults(context, owner, [data], token)
}

function persistResults(context: common.Context, owner: string, results: AcademicData[], token: number): Promise<void> {
  const pending: Promise<void> = academicQueue.then(async (): Promise<void> => {
    guard(token)
    const before: AcademicBook = await readAcademics(context, owner)
    guard(token)
    const next = results.length === 1 && results[0].kind !== 'grades' ?
      replaceSet(before, results[0]) : mergeSchoolResults(before, results)
    await saveAcademics(context, next, owner)
    guard(token)
  })
  academicQueue = pending.catch((): void => {})
  return pending
}

export async function cacheVerifiedWebGrade(context: common.Context, data: AcademicData,
  expectedOwner: string, provenStudent: string): Promise<boolean> {
  if (signingOut || logoutPending || stored === undefined || data.kind !== 'grades' || provenStudent === '' ||
    stored.account !== provenStudent || expectedOwner !== stored.owner) return false
  const token: number = epoch
  await persistGrade(context, expectedOwner, data, token)
  return token === epoch && !signingOut
}

export async function loginTeaching(context: common.Context, account: string, password: string,
  remember: boolean): Promise<ScheduleData> {
  if (logoutPending) throw new Error('LOGOUT_PENDING')
  if (mutation !== undefined || restoring || signingOut || reading) throw new Error('BUSY')
  const pending: Promise<ScheduleData> = performLogin(context, account.trim(), password, remember)
  mutation = pending
  try { return await pending } finally { if (mutation === pending) mutation = undefined }
}

async function performLogin(context: common.Context, account: string, password: string,
  remember: boolean): Promise<ScheduleData> {
  // Keep the verified same-account connection until the replacement commits.
  // A different-account/invalid attempt must not disturb the active owner.
  let token: number = epoch
  await vaultQueue
  const original: SecureTeachingSession | undefined = await boundSession(context, token)
  guard(token)
  if (original !== undefined && original.state === 'clearing') throw new Error('LOGOUT_PENDING')
  if (original !== undefined && original.account !== account) throw new Error('SWITCH_NEEDS_LOGOUT')
  const secret: string = password !== '' ? password : (original === undefined ? '' : original.password)
  const candidate: TeachingConnection = new TeachingConnection(new SchoolHttps(), new SchoolRsa(),
    (): boolean => token === epoch && !signingOut)
  const term: AcademicTerm = schoolTerm()
  await candidate.authenticate(account, secret)
  // First login follows the school's selected term. Later manual sync keeps the term the user picked.
  const observed: NativeTimetable = await candidate.loginSchedule(account, term.year, term.semester, true)
  guard(token)
  const selected: AcademicTerm = new AcademicTerm(observed.year, observed.semester)
  // As on iOS, a missing grade report is optional. An explicit expiry or
  // owner conflict invalidates the whole attempt before any local write.
  let grades: AcademicData[] = []
  try {
    const feed: NativeAcademicFeed = new NativeAcademicFeed(candidate, (): boolean => token === epoch && !signingOut)
    grades = await fetchGradeHistory(feed, selected, account)
  } catch (error) {
    const code = error instanceof Error ? error.message : ''
    if (['SESSION_CHANGED', 'SESSION_EXPIRED', 'SESSION_REQUIRED', 'OWNER_MISMATCH'].includes(code)) {
      throw new Error(code)
    }
  }
  guard(token)
  const entry: SecureTeachingSession = new SecureTeachingSession()
  entry.account = account
  entry.student = observed.student
  entry.owner = await teachingOwner(account)
  guard(token)
  entry.password = remember ? secret : ''
  entry.jar = candidate.cookies()
  if (original !== undefined && original.owner !== entry.owner) throw new Error('OWNER_MISMATCH')
  if (AppStorage.get<boolean>('nishiDemoMode')) throw new Error('SESSION_CHANGED')
  const before: ScheduleData = await readSchedule(context)
  guard(token)
  if (original === undefined && observed.payload === '' && before.courses.some(c => c.source === 'teaching')) {
    throw new Error('SCHEDULE_EMPTY')
  }
  entry.teachingGeneration = original === undefined ? before.teachingGeneration + 1 : original.teachingGeneration
  await safeVault(entry, token)
  let schedule: ScheduleData
  try {
    guard(token)
    if (AppStorage.get<boolean>('nishiDemoMode')) throw new Error('SESSION_CHANGED')
    if (original === undefined) {
      schedule = await replaceFirstTeachingSchedule(context, observed.payload, selected.year, selected.semester,
        entry.teachingGeneration)
    } else if (observed.payload === '') {
      schedule = before
    } else {
      schedule = await replaceAcademicSchedule(context, observed.payload, selected.year, selected.semester, 'teaching')
    }
  } catch (error) {
    if (token === epoch && !signingOut) {
      if (original !== undefined) await writeVault(original, token)
      else await mutateVault(token, false, () => forgetSecureTeaching())
    }
    throw new Error(error instanceof Error ? failureCode(error) : 'UNAVAILABLE')
  }
  guard(token)
  token = ++epoch
  stored = entry
  connection = candidate
  initialized = true
  archiveFields(entry, true)
  if (grades.length > 0) {
    try { await persistResults(context, entry.owner, grades, token) } catch { guard(token) }
  }
  guard(token)
  return schedule
}

async function markTeachingExpired(token: number): Promise<void> {
  if (token !== epoch || signingOut) return
  connection = undefined
  epoch++
  archiveFields(stored, false)
  if (stored !== undefined) {
    stored.jar = ''
    try { await writeVault(stored, epoch) } catch { /* fail closed, stop this session */ }
  }
}

// Serialize full learning refreshes so a rapid term change cannot race an earlier cache write.
let hubQueue: Promise<void> = Promise.resolve()

export function syncTeachingHub(context: common.Context, term: AcademicTerm, manual: boolean,
  current: () => boolean): Promise<string[]> {
  const token = epoch
  const pending = hubQueue.then(async (): Promise<string[]> => {
    const valid = (): boolean => token === epoch && !signingOut && !AppStorage.get<boolean>('nishiDemoMode') && current()
    if (!valid()) throw new Error('SESSION_CHANGED')
    if (mutation !== undefined) await mutation
    if (!valid()) throw new Error('SESSION_CHANGED')
    if (reading || restoring) throw new Error('BUSY')
    if (!connection || !stored || logoutPending) throw new Error('SESSION_REQUIRED')
    const feed = new NativeAcademicFeed(connection, valid)
    const owner = stored.owner
    const account = stored.account
    reading = true
    try {
      const cache = await readAcademics(context, owner)
      if (!valid()) throw new Error('SESSION_CHANGED')
      const bulk = manual || !cache.sets.some((set: AcademicData): boolean => set.kind === 'grades' && set.rows.length > 0)
      const result = await fetchLearning(feed, term, account, bulk)
      if (!valid()) throw new Error('SESSION_CHANGED')
      if (result.results.length > 0) await persistResults(context, owner, result.results, token)
      return result.failed
    } catch (error) {
      const code = error instanceof Error ? failureCode(error) : 'UNAVAILABLE'
      if (code === 'SESSION_EXPIRED' || code === 'SESSION_REQUIRED' || code === 'OWNER_MISMATCH') {
        await markTeachingExpired(token)
      }
      throw new Error(code)
    } finally { reading = false }
  })
  hubQueue = pending.then((): void => {}).catch((): void => {})
  return pending
}

export async function readTeachingAcademic(context: common.Context, scope: string, term: AcademicTerm): Promise<AcademicData> {
  if (logoutPending) throw new Error('LOGOUT_PENDING')
  if (reading || mutation !== undefined || restoring) throw new Error('BUSY')
  if (connection === undefined || stored === undefined || signingOut) throw new Error('SESSION_REQUIRED')
  const token: number = epoch
  const source: TeachingConnection = connection
  const owner: string = stored.owner
  const feed: NativeAcademicFeed = new NativeAcademicFeed(source, (): boolean => token === epoch && !signingOut)
  reading = true
  try {
    const data: AcademicData = scope === 'grades' ? await fetchWebGrades(feed, term) : await fetchAcademic(feed, scope, term)
    guard(token)
    if (scope === 'grades' || scope === 'exams') {
      try { await persistGrade(context, owner, data, token) } catch {
        guard(token)
        // A cache write error cannot turn a verified read into an unverified result.
      }
    }
    return data
  } catch (error) {
    const code: string = error instanceof Error ? failureCode(error) : 'UNAVAILABLE'
    if (code === 'SESSION_EXPIRED' || code === 'SESSION_REQUIRED' || code === 'OWNER_MISMATCH') {
      await markTeachingExpired(token)
    }
    throw new Error(code)
  } finally {
    reading = false
  }
}

export async function importTeachingWebSchedule(context: common.Context, raw: string, year: number,
  term: number): Promise<ScheduleData> {
  if (logoutPending) throw new Error('LOGOUT_PENDING')
  if (mutation !== undefined || restoring || signingOut || reading) throw new Error('BUSY')
  const pending: Promise<ScheduleData> = guardedWebImport(context, raw, year, term)
  mutation = pending
  try { return await pending } finally { if (mutation === pending) mutation = undefined }
}

async function guardedWebImport(context: common.Context, raw: string, year: number, term: number): Promise<ScheduleData> {
  const token: number = epoch
  await vaultQueue
  const verified: SecureTeachingSession | undefined = await boundSession(context, token)
  guard(token)
  if (verified !== undefined) {
    if (verified.state === 'clearing') throw new Error('LOGOUT_PENDING')
    const webOwner: string = webScheduleStudent(raw)
    if (webOwner === '' || webOwner !== verified.account) throw new Error('WEB_OWNER_MISMATCH')
  }
  // Anonymous original Web imports remain local. They never mark native login.
  return await replaceAcademicSchedule(context, raw, year, term, 'teaching')
}

export async function syncTeaching(context: common.Context): Promise<ScheduleData> {
  if (logoutPending) throw new Error('LOGOUT_PENDING')
  if (mutation !== undefined || restoring || signingOut || reading) throw new Error('BUSY')
  const pending: Promise<ScheduleData> = performSync(context)
  mutation = pending
  try { return await pending } finally { if (mutation === pending) mutation = undefined }
}

async function performSync(context: common.Context): Promise<ScheduleData> {
  if (connection === undefined || stored === undefined || signingOut) throw new Error('SESSION_REQUIRED')
  const token: number = epoch
  const current: SecureTeachingSession = stored
  const source: TeachingConnection = connection
  try {
    const term: YearTerm = termOf(await readSchedule(context))
    guard(token)
    const response: NativeTimetable = await source.ownedSchedule(current.account, term.year, term.term)
    guard(token)
    return await replaceAcademicSchedule(context, response.payload, term.year, term.term, 'teaching', true)
  } catch (error) {
    const code: string = error instanceof Error ? failureCode(error) : 'UNAVAILABLE'
    if (code === 'SESSION_EXPIRED' || code === 'SESSION_REQUIRED' || code === 'OWNER_MISMATCH') {
      await markTeachingExpired(token)
    }
    throw new Error(code)
  }
}

export async function signOutTeaching(context: common.Context): Promise<void> {
  if (signingOut) throw new Error('BUSY')
  signingOut = true
  epoch++
  connection = undefined
  // Explicit exit must conceal identity and all owner-keyed caches before
  // any queued IO. The private record/vault stays available for the purge.
  archiveFields(undefined, false)
  publishLogoutPending(true)
  try {
    const pending: Promise<ScheduleData> | undefined = mutation
    if (pending !== undefined) try { await pending } catch { /* cancelled or already failed */ }
    await vaultQueue
    await academicQueue
    const secure: SecureTeachingSession | undefined = await readSecureTeaching()
    await finishLocalLogout(context, secure ?? stored)
    initialized = true
  } finally {
    signingOut = false
  }
}

export function teachingHelp(code: string): string {
  const diagnostic: string = teachingDiagnosticHelp(code)
  if (diagnostic !== '') return diagnostic
  switch (code) {
    case 'INVALID_INPUT': return '请输入学号和密码'
    case 'BAD_CREDENTIALS': return '用户名或密码不正确'
    case 'ACCOUNT_LOCKED': return '教务账户已锁定，请到学校教务系统处理后再试'
    case 'USER_CHALLENGE': return '教务要求额外验证。请由你在学校官网完成验证，再决定是否使用原版网页登录导入。'
    case 'LOGIN_PAGE_UNSUPPORTED': return '教务登录形式已变化，直连没有提交账号或密码'
    case 'SWITCH_NEEDS_LOGOUT': return '请先退出当前用户，再登录其他学号'
    case 'LOGOUT_PENDING': return '上次退出尚未完成，请先在个人账户完成退出'
    case 'SESSION_REQUIRED':
    case 'SESSION_EXPIRED': return '教务登录状态已失效，请重新登录'
    case 'TERM_MISMATCH': return '教务返回的学期不一致，原课表未修改'
    case 'TERM_CHANGED': return '同步时学期已切换，当前课表未改变；请在目标学期重新同步'
    case 'OWNER_MISMATCH': return '无法确认教务会话与当前学号一致，原课表未修改'
    case 'WEB_OWNER_MISMATCH': return '网页课表未能核对为当前学号，原课表未修改。更换账户请先退出。'
    case 'SCHEDULE_EMPTY': return '教务暂未发布课表，已保留原有课表，请稍后再试'
    case 'SCHEDULE_OWNER_CHANGED': return '无法核对本地课表与教务账户，原有课表已保留'
    case 'SCHEDULE_WRITE_FAILED': return '课表保存失败，请检查设备剩余空间后重试'
    case 'SCHEDULE_INVALID': return '没有读到有效课表，原课表未修改'
    case 'SECURE_STORE_UNAVAILABLE': return '系统安全存储不可用，未保留凭据，请解锁设备后重试'
    case 'RATE_LIMITED': return '教务请求过多，请稍后重试'
    case 'BUSY': return '正在处理教务请求，请稍候'
    case 'SESSION_CHANGED': return '教务账户操作已取消或变更'
    default: return '教务操作未完成，请稍后重试。'
  }
}
