import { common } from '@kit.AbilityKit'
import { AcademicData, schoolTerm } from './AcademicData'
import { clearImports, replaceSet } from './AcademicBook'
import { readAcademics, saveAcademics } from './AcademicStore'
import { LearningTimetable } from './LearningTimetable'
import { clearProviderSchedule, replaceAcademicSchedule } from '../schedule/ScheduleTermStore'
import { XuexitongClient, xuexitongSha256Prefix, XUEXITONG_SESSION_EXPIRED,
  XUEXITONG_NOTICE_ORIGIN, XUEXITONG_NOTICE_PATH } from './XuexitongClient'
import { XuexitongAes, XuexitongHttps } from './XuexitongNative'
import { loadXuexitongNotices } from './XuexitongNoticeAdapter'
import { SavedLearning, disconnectLearning, forgetLearning, readLearning, saveLearning } from './LearningSessionStore'

let activeClient: XuexitongClient | undefined = undefined
let profile: SavedLearning = new SavedLearning()
let epoch: number = 0
let initialized: boolean = false
let restoring: boolean = false
let changing: boolean = false
let queue: Promise<void> = Promise.resolve()

export function xuexitongSessionClient(): XuexitongClient | undefined {
  return AppStorage.get<boolean>('nishiDemoMode') ? undefined : activeClient
}

export function xuexitongSessionAccount(): string {
  return AppStorage.get<boolean>('nishiDemoMode') ? '' : profile.account
}

export function xuexitongSessionIdentity(account: string): string {
  return xuexitongSha256Prefix('nishi.xuexitong.v1:' + account.trim().toLowerCase())
}

function current(token: number): boolean {
  return token === epoch && !AppStorage.get<boolean>('nishiDemoMode')
}

function guard(token: number): void {
  if (!current(token)) throw new Error('SESSION_CHANGED')
}

function store(token: number, action: () => Promise<void>): Promise<void> {
  const update = queue.then(async (): Promise<void> => {
    guard(token)
    await action()
  })
  queue = update.catch(() => {})
  return update
}

function publishProfile(record: SavedLearning): void {
  profile = record
  AppStorage.setOrCreate<string>('nishiXuexitongIdentity', record.owner)
  AppStorage.setOrCreate<string>('nishiXuexitongAccount', record.account)
  AppStorage.setOrCreate<string>('nishiLearningName', record.student)
  AppStorage.setOrCreate<string>('nishiLearningClass', record.group)
  AppStorage.setOrCreate<boolean>('nishiLearningLogoutPending', record.clearing)
}

function disconnected(): void {
  activeClient = undefined
  AppStorage.setOrCreate<boolean>('nishiXuexitongConnected', false)
}

async function expire(token: number): Promise<void> {
  if (!current(token) || !profile.owner) return
  disconnected()
  const owner = profile.owner
  try {
    await store(token, () => disconnectLearning(owner, false))
  } catch {
    if (current(token)) AppStorage.setOrCreate<boolean>('nishiLearningPersistent', false)
  }
}

async function remember(client: XuexitongClient, token: number): Promise<void> {
  guard(token)
  const data = new SavedLearning()
  data.owner = profile.owner
  data.account = profile.account
  data.student = profile.student
  data.group = profile.group
  data.session = client.cookies()
  let saved: boolean = false
  try {
    if (data.session !== '[]') {
      await store(token, () => saveLearning(data))
      saved = true
    }
  } catch { /* A verified, in-memory connection can still be used. */ }
  data.session = ''
  guard(token)
  AppStorage.setOrCreate<boolean>('nishiLearningPersistent', saved)
}

async function clearLearning(context: common.Context, token: number): Promise<void> {
  const owner = profile.owner
  if (!owner) return
  disconnected()
  profile.clearing = true
  publishProfile(profile)
  await store(token, () => disconnectLearning(owner, true))
  guard(token)
  await clearProviderSchedule(context, 'learning')
  guard(token)
  const previous = await readAcademics(context, owner)
  guard(token)
  await saveAcademics(context, clearImports(previous), owner)
  await store(token, () => forgetLearning())
  guard(token)
  publishProfile(new SavedLearning())
  AppStorage.setOrCreate<boolean>('nishiLearningPersistent', true)
}

// An unlocked device may restore its own local profile offline. A protected record
// alone does not mark the provider connected. Verify it with a normal read first.
export async function restoreXuexitong(context: common.Context): Promise<void> {
  if (changing || restoring || initialized || AppStorage.get<boolean>('nishiDemoMode')) return
  const token = ++epoch
  restoring = true
  try {
    await queue
    const record = await readLearning()
    guard(token)
    if (!record) { initialized = true; return }
    const session = record.session
    record.session = ''
    const identityOK = record.account !== '' && xuexitongSessionIdentity(record.account) === record.owner
    if (!identityOK) { record.account = ''; record.student = ''; record.group = '' }
    publishProfile(record)
    if (record.clearing) {
      await clearLearning(context, token)
      initialized = true
      return
    }
    const client = new XuexitongClient(new XuexitongHttps(), new XuexitongAes())
    try {
      if (!identityOK || !session) throw new Error(XUEXITONG_SESSION_EXPIRED)
      client.seedCookies(session)
      if (!client.cookieHeader(XUEXITONG_NOTICE_ORIGIN + XUEXITONG_NOTICE_PATH)) throw new Error(XUEXITONG_SESSION_EXPIRED)
    } catch {
      initialized = true
      await expire(token)
      return
    }
    await client.fetchNotices(1)
    guard(token)
    if (session !== client.cookies()) await remember(client, token)
    guard(token)
    initialized = true
    activeClient = client
    AppStorage.setOrCreate<boolean>('nishiXuexitongConnected', true)
  } catch (error) {
    if (!current(token)) return
    if (error instanceof Error && error.message === XUEXITONG_SESSION_EXPIRED) {
      initialized = true
      await expire(token)
    } else if (error instanceof Error && error.message === 'SECURE_STORE_INVALID') {
      try { await store(token, () => forgetLearning()) } catch { /* Retry on the next foreground event. */ }
    }
  } finally { restoring = false }
}

export function suspendLearningRequests(): void {
  epoch++
}

export async function xuexitongSignIn(account: string, password: string, context: common.Context): Promise<boolean> {
  if (changing || AppStorage.get<boolean>('nishiDemoMode')) throw new Error('SESSION_REQUIRED')
  const token = ++epoch
  changing = true
  try {
    const name = account.trim()
    const owner = xuexitongSessionIdentity(name)
    const client = new XuexitongClient(new XuexitongHttps(), new XuexitongAes())
    await client.login(name, password)
    guard(token)
    const target = schoolTerm()
    const schedule = await client.fetchFullSchedule()
    guard(token)
    const data = new LearningTimetable(schedule, target.year, target.semester)
    if (!initialized && !profile.owner) {
      await queue
      const saved = await readLearning()
      guard(token)
      if (saved) { saved.session = ''; publishProfile(saved) }
    }
    if (profile.clearing || (profile.owner && profile.owner !== owner)) await clearLearning(context, token)
    guard(token)
    try {
      await replaceAcademicSchedule(context, JSON.stringify(data), target.year, target.semester, 'learning')
    } catch {
      throw new Error('XUEXITONG_SAVE')
    }
    guard(token)
    initialized = true
    const info = new SavedLearning()
    info.owner = owner
    info.account = name
    info.student = schedule.userName
    info.group = schedule.className
    publishProfile(info)
    activeClient = client
    let noticesSaved = false
    // Notice outages must not undo a successful schedule import.
    try {
      const notices = await loadXuexitongNotices(client, 2)
      guard(token)
      const cache = await readAcademics(context, owner)
      guard(token)
      await saveAcademics(context, replaceSet(cache, notices, true), owner)
      noticesSaved = true
    } catch (error) {
      guard(token)
      if (error instanceof Error && error.message === XUEXITONG_SESSION_EXPIRED) {
        await expire(token)
        throw new Error(XUEXITONG_SESSION_EXPIRED)
      }
    }
    await remember(client, token)
    guard(token)
    AppStorage.setOrCreate<boolean>('nishiXuexitongConnected', true)
    return noticesSaved
  } finally { changing = false }
}

export async function xuexitongSignOut(context: common.Context): Promise<void> {
  if (changing || AppStorage.get<boolean>('nishiDemoMode')) throw new Error('SESSION_REQUIRED')
  changing = true
  const token = ++epoch
  try {
    await clearLearning(context, token)
    initialized = true
  } finally { changing = false }
}

export async function loadXuexitongSessionNotices(maxPages: number = 2): Promise<AcademicData> {
  const client = xuexitongSessionClient()
  if (changing || client === undefined || !AppStorage.get<boolean>('nishiXuexitongConnected')) {
    throw new Error('SESSION_REQUIRED')
  }
  const token = epoch
  const before = client.cookies()
  try {
    const data = await loadXuexitongNotices(client, maxPages)
    guard(token)
    if (client.cookies() !== before) await remember(client, token)
    guard(token)
    return data
  } catch (error) {
    guard(token)
    if (error instanceof Error && error.message === XUEXITONG_SESSION_EXPIRED) await expire(token)
    throw error instanceof Error ? error : new Error('XUEXITONG_SERVICE')
  }
}
