import { CampusHttps, ElectricityHttps, readCampusRecord, saveCampusRecord, setNativeDemoMode } from './ServiceNative'
import { WaterClient, WaterWashError, WashClient, waterWashInvalid, waterWashSession } from './WaterWashClient'
import { ElectricityClient, ElectricityError, electricityAccountNormalize, electricityToParitySnapshot } from './ElectricityClient'
import { ElectricityRoom, ElectricitySnapshot, electricityRoomId, resolveElectricityRoom } from './ServiceParityModel'

export const waterClient = new WaterClient(new CampusHttps())
export const washClient = new WashClient(new CampusHttps())
export const electricityClient = new ElectricityClient(new ElectricityHttps())

// Keep bearer tokens and account numbers out of AppStorage, preferences, logs and rendered messages.
class CampusAccount {
  token: string = ''
  generation: number = 0
  authSeq: number = 0
  expired: boolean = false
  expiring: Promise<boolean> | undefined = undefined
  sending: boolean = false
  loggingIn: boolean = false
  smsUntil: number = 0
  smsPhone: string = ''
  smsSeq: number = 0
  pending: Promise<void> = Promise.resolve()
}

const water = new CampusAccount()
const wash = new CampusAccount()
const power = new CampusAccount()
let modeEpoch: number = 0
let modeKnown: boolean = false
let modeDemo: boolean = false
let modeStorageSynced: boolean = false
let restoring: Promise<void> | undefined = undefined
let restoredComplete: boolean = false
let powerData: ElectricitySnapshot | undefined = undefined
let savedWaterDevice: string = ''
let savedElectricityRoomId: string = ''

export function isCampusDemoMode(): boolean {
  const storage = AppStorage.get<boolean>('nishiDemoMode') === true
  if (!modeKnown) return storage
  if (storage === modeDemo) {
    modeStorageSynced = true
    return modeDemo
  }
  return modeStorageSynced ? storage : modeDemo
}

function account(kind: string): CampusAccount {
  if (kind === 'water') return water
  if (kind === 'wash') return wash
  return power
}

function queueStorage(owner: CampusAccount, op: () => Promise<void>): Promise<void> {
  const task = owner.pending.then(op)
  owner.pending = task.catch(() => {})
  return task
}

function bumpRevision(): void {
  const key = 'nishiCampusRevision'
  AppStorage.setOrCreate<number>(key, (AppStorage.get<number>(key) ?? 0) + 1)
}

function publish(kind: string): void {
  const connected = account(kind).token !== ''
  if (kind === 'water') AppStorage.setOrCreate<boolean>('nishiWaterConnected', connected)
  if (kind === 'wash') AppStorage.setOrCreate<boolean>('nishiWashConnected', connected)
  bumpRevision()
}

function syncElectricitySummary(): void {
  const room = resolveElectricityRoom(powerData, savedElectricityRoomId)
  AppStorage.setOrCreate<string>('nishiElectricityRoom', room?.name ?? '')
  AppStorage.setOrCreate<number>('nishiElectricityRemaining', room?.remaining ?? 0)
  AppStorage.setOrCreate<number>('nishiElectricityUpdatedAt', room ? (powerData?.fetchedAt ?? 0) : 0)
  AppStorage.setOrCreate<string>('nishiElectricityRoomId', room ? electricityRoomId(room) : '')
}

/**
 * Mode-switch hook for Index.switchDemo(enabled).
 * Synchronously invalidates all in-flight real/demo campus requests, isolates demo state from real
 * credentials and caches, and restores real account publications/storage when leaving demo mode.
 */
export function campusModeChanged(enabled: boolean): void {
  const storage = AppStorage.get<boolean>('nishiDemoMode') === true
  modeKnown = true
  modeDemo = enabled
  modeStorageSynced = storage === enabled
  setNativeDemoMode(enabled)
  modeEpoch++
  water.generation++
  wash.generation++
  power.generation++
  water.smsSeq++
  water.smsPhone = ''
  wash.smsSeq++
  wash.smsPhone = ''
  if (enabled) {
    restoring = undefined
    bumpRevision()
    return
  }
  publish('water')
  publish('wash')
  syncElectricitySummary()
  publish('electricity')
  if (!restoredComplete) {
    restoring = undefined
    const expectedMode = modeEpoch
    Promise.resolve().then(() => {
      if (expectedMode === modeEpoch && !isCampusDemoMode() && !restoredComplete) {
        restoreCampusServices().catch(() => {})
      }
    })
  }
}

export function preferredWaterDevice(): string { return savedWaterDevice }
export function preferredElectricityRoomId(): string { return savedElectricityRoomId }

export async function selectWaterDevice(id: string): Promise<void> {
  if (!water.token || water.expired || isCampusDemoMode()) return
  const mode = modeEpoch
  const generation = water.generation
  const authSeq = water.authSeq
  let written = false
  await queueStorage(water, async (): Promise<void> => {
    if (isCampusDemoMode() || mode !== modeEpoch || generation !== water.generation || authSeq !== water.authSeq) return
    await saveCampusRecord('waterDevice', id)
    written = true
  })
  if (written && !isCampusDemoMode() && mode === modeEpoch && generation === water.generation && authSeq === water.authSeq) {
    savedWaterDevice = id
  }
}

export function selectedElectricity(room: ElectricityRoom | undefined): void {
  if (isCampusDemoMode()) return
  if (room !== undefined) {
    const roomId = electricityRoomId(room)
    savedElectricityRoomId = roomId
    if (power.token !== '') {
      const mode = modeEpoch
      const authSeq = power.authSeq
      queueStorage(power, async (): Promise<void> => {
        if (!isCampusDemoMode() && mode === modeEpoch && authSeq === power.authSeq && savedElectricityRoomId === roomId) {
          await saveCampusRecord('electricityRoom', roomId)
        }
      }).catch(() => {})
    }
  }
  AppStorage.setOrCreate<string>('nishiElectricityRoom', room?.name ?? '')
  AppStorage.setOrCreate<number>('nishiElectricityRemaining', room?.remaining ?? 0)
  AppStorage.setOrCreate<number>('nishiElectricityUpdatedAt', room ? (powerData?.fetchedAt ?? 0) : 0)
  AppStorage.setOrCreate<string>('nishiElectricityRoomId', room ? electricityRoomId(room) : '')
  publish('electricity')
}

export function serviceActive(kind: string): boolean { return account(kind).token !== '' }
export function serviceGeneration(kind: string): number { return account(kind).generation }
export function electricityAccount(): string { return power.token }
export function electricityData(): ElectricitySnapshot | undefined { return powerData }
export function verifiedSmsPhone(kind: string): string { return isCampusDemoMode() ? '' : account(kind).smsPhone }

export function clearCampusSmsBinding(kind: string): void {
  const owner = account(kind)
  owner.smsSeq++
  owner.smsPhone = ''
}

export function clearElectricityCache(): void {
  if (isCampusDemoMode()) {
    AppStorage.setOrCreate<boolean>('nishiDemoCacheCleared', true)
    bumpRevision()
    return
  }
  power.generation++
  powerData = undefined
  // Preserve bound account ID (power.token) and selected/bound room ID (savedElectricityRoomId).
  syncElectricitySummary()
  publish('electricity')
}

export async function logoutCampus(kind: string): Promise<void> {
  if (isCampusDemoMode()) throw new Error('DEMO_MODE')
  const owner = account(kind)
  const authSeq = ++owner.authSeq
  owner.generation++
  owner.expiring = undefined
  owner.smsSeq++
  owner.smsPhone = ''
  await queueStorage(owner, async (): Promise<void> => {
    if (authSeq !== owner.authSeq) return
    if (kind === 'water') await saveCampusRecord('waterDevice', '')
    if (kind === 'electricity') await saveCampusRecord('electricityRoom', '')
    await saveCampusRecord(kind, '')
  })
  if (authSeq !== owner.authSeq) return
  owner.token = ''
  owner.expired = false
  if (kind === 'water') savedWaterDevice = ''
  if (kind === 'electricity') {
    savedElectricityRoomId = ''
    powerData = undefined
    syncElectricitySummary()
  }
  publish(kind)
}

export async function clearCampusServices(): Promise<void> {
  if (isCampusDemoMode()) throw new Error('DEMO_MODE')
  const errors: Error[] = []
  await Promise.all(['water', 'wash', 'electricity'].map(async (kind: string): Promise<void> => {
    try {
      await logoutCampus(kind)
    } catch (error) {
      errors.push(error as Error)
    }
  }))
  if (errors.length > 0) throw errors[0]
}

async function runExpire(kind: string, owner: CampusAccount, nextAuthSeq: number): Promise<boolean> {
  try {
    try {
      await queueStorage(owner, async (): Promise<void> => {
        if (owner.authSeq !== nextAuthSeq) return
        await saveCampusRecord(kind, '')
      })
    } catch {
      return false
    }
    if (owner.authSeq !== nextAuthSeq) return false
    owner.token = ''
    owner.expired = false
    publish(kind)
    return true
  } finally {
    if (owner.authSeq === nextAuthSeq) owner.expiring = undefined
  }
}

async function expireSession(kind: string, expectedToken: string, expectedAuthSeq: number): Promise<boolean> {
  const owner = account(kind)
  if (owner.expiring !== undefined && owner.token === expectedToken) return owner.expiring
  if (isCampusDemoMode() || owner.authSeq !== expectedAuthSeq || owner.token !== expectedToken) return false
  const nextAuthSeq = ++owner.authSeq
  owner.generation++
  owner.expired = true
  owner.smsSeq++
  owner.smsPhone = ''
  const task: Promise<boolean> = runExpire(kind, owner, nextAuthSeq)
  owner.expiring = task
  return task
}

async function restoreOne(kind: string): Promise<boolean> {
  const owner = account(kind)
  if (isCampusDemoMode()) return false
  if (owner.token !== '') return true
  const mode = modeEpoch
  const generation = owner.generation
  const authSeq = owner.authSeq
  const stillRestoring = (): boolean =>
    !isCampusDemoMode() && mode === modeEpoch && generation === owner.generation && authSeq === owner.authSeq && owner.token === ''
  try {
    const value = await readCampusRecord(kind)
    if (!stillRestoring()) return false
    if (!value || /[\r\n]/.test(value)) return true
    if (kind === 'water') {
      const selected = await readCampusRecord('waterDevice').catch(() => '')
      if (!stillRestoring()) return false
      savedWaterDevice = selected
    } else if (kind === 'electricity') {
      const roomId = await readCampusRecord('electricityRoom').catch(() => '')
      if (!stillRestoring()) return false
      savedElectricityRoomId = roomId.trim()
    }
    const normalized = kind === 'electricity' ? electricityAccountNormalize(value) : value
    if (normalized === '') return true
    owner.token = normalized
    owner.expired = false
    publish(kind)
    if (kind === 'electricity') {
      await lookupElectricity(owner.token, savedElectricityRoomId, false).catch(() => {})
    }
    return true
  } catch {
    // Missing assets return ''; unavailable storage remains retryable.
    return false
  }
}

async function runRestore(startMode: number): Promise<void> {
  try {
    const results: boolean[] = await Promise.all([restoreOne('water'), restoreOne('wash'), restoreOne('electricity')])
    if (startMode === modeEpoch && !isCampusDemoMode() && results.every((ok: boolean): boolean => ok)) {
      restoredComplete = true
    }
  } finally {
    if (startMode === modeEpoch) restoring = undefined
  }
}

export async function restoreCampusServices(): Promise<void> {
  if (isCampusDemoMode() || restoredComplete) return
  if (!restoring) {
    restoring = runRestore(modeEpoch)
  }
  await restoring
}

export function smsRemaining(kind: string): number {
  return Math.max(0, Math.ceil((account(kind).smsUntil - Date.now()) / 1000))
}

export async function sendCampusSms(kind: string, phone: string, imageCode: string, key: string): Promise<void> {
  if (isCampusDemoMode()) throw new Error('DEMO_MODE')
  if (!['water', 'wash'].includes(kind)) throw new Error('INVALID_SMS')
  const owner = account(kind)
  if (owner.sending) throw waterWashInvalid('正在发送验证码，请稍候')
  if (smsRemaining(kind) > 0) throw waterWashInvalid('请稍后再重新获取验证码')
  if (!/^1\d{10}$/.test(phone)) throw waterWashInvalid('请输入 11 位手机号')
  const trimmedCode = imageCode.trim()
  const trimmedKey = key.trim()
  if (kind === 'water' && (trimmedCode === '' || trimmedKey === '')) {
    throw waterWashInvalid('请先获取并填写图形验证码')
  }
  const mode = modeEpoch
  const generation = owner.generation
  const smsSeq = ++owner.smsSeq
  owner.smsPhone = ''
  owner.sending = true
  try {
    if (kind === 'wash') await washClient.sendSmsCode(phone)
    else await waterClient.sendSmsCode(phone, trimmedCode, trimmedKey)
    owner.smsUntil = Date.now() + 60000
    if (isCampusDemoMode() || mode !== modeEpoch || generation !== owner.generation) return
    if (smsSeq !== owner.smsSeq) {
      throw waterWashInvalid('手机号已更改，请重新获取验证码')
    }
    owner.smsPhone = phone
  } finally {
    owner.sending = false
  }
}

export async function loginCampus(kind: string, phone: string, code: string, current: () => boolean): Promise<void> {
  if (isCampusDemoMode()) throw new Error('DEMO_MODE')
  const trimmedCode = code.trim()
  if (!['water', 'wash'].includes(kind) || !/^1\d{10}$/.test(phone) || !/^\d{4,8}$/.test(trimmedCode)) {
    throw waterWashInvalid('请输入有效的手机号和短信验证码')
  }
  const owner = account(kind)
  if (owner.loggingIn) throw waterWashInvalid('正在登录，请稍候')
  if (kind === 'water' && owner.smsPhone !== phone) {
    throw waterWashInvalid('请先获取短信验证码')
  }
  const mode = modeEpoch
  const authSeq = ++owner.authSeq
  const generation = ++owner.generation
  owner.expiring = undefined
  const isStillCurrent = (): boolean =>
    current() && !isCampusDemoMode() && mode === modeEpoch && authSeq === owner.authSeq && generation === owner.generation
  owner.loggingIn = true
  try {
    const token = kind === 'wash' ? await washClient.login(phone, trimmedCode) : await waterClient.login(phone, trimmedCode)
    if (!isStillCurrent()) return
    if (!token.trim() || token === 'null' || /[\r\n]/.test(token)) throw new Error('INVALID_TOKEN')
    if (kind === 'wash') await washClient.validateSession(token)
    else await waterClient.fetchDevices(token)
    if (!isStillCurrent()) return
    let wrote = false
    await queueStorage(owner, async (): Promise<void> => {
      if (!isStillCurrent()) return
      await saveCampusRecord(kind, token)
      wrote = true
    })
    if (!wrote || authSeq !== owner.authSeq) return
    if (!isStillCurrent()) {
      try {
        await queueStorage(owner, async (): Promise<void> => {
          if (authSeq === owner.authSeq) await saveCampusRecord(kind, '')
        })
        return
      } catch {
        // Rollback failed while disk holds the validated token; keep memory consistent with disk.
      }
    }
    owner.token = token
    owner.expired = false
    owner.smsPhone = ''
    owner.smsSeq++
    publish(kind)
  } finally {
    owner.loggingIn = false
  }
}

export async function withCampusAccount<T>(kind: string, block: (token: string) => Promise<T>): Promise<T> {
  if (isCampusDemoMode()) throw new Error('DEMO_MODE')
  const owner = account(kind)
  if (!owner.token) throw new Error('SESSION_REQUIRED')
  if (owner.expired) {
    const cleaned = await expireSession(kind, owner.token, owner.authSeq)
    throw waterWashSession(cleaned ? '登录已过期，请重新登录' : '登录已过期，清理本机凭据失败，请重试')
  }
  const mode = modeEpoch
  const generation = owner.generation
  const authSeq = owner.authSeq
  const token = owner.token
  const stillSame = (): boolean =>
    !isCampusDemoMode() && mode === modeEpoch && generation === owner.generation && authSeq === owner.authSeq && owner.token === token
  try {
    const result = await block(token)
    if (!stillSame()) throw new Error('ACCOUNT_CHANGED')
    return result
  } catch (error) {
    if (!stillSame()) throw new Error('ACCOUNT_CHANGED')
    if (error instanceof WaterWashError && error.kind === 'session') {
      const cleaned = await expireSession(kind, token, authSeq)
      if (!cleaned) throw waterWashSession('登录已过期，清理本机凭据失败，请重试')
    }
    throw error as Error
  }
}

export async function lookupElectricity(
  input: string,
  preferredRoomId: string = '',
  persistAccount: boolean = true
): Promise<string> {
  if (isCampusDemoMode()) throw new Error('DEMO_MODE')
  const id = electricityAccountNormalize(input)
  if (!id) return '请输入 4–32 位数字户号'
  const mode = modeEpoch
  const authSeq = ++power.authSeq
  const generation = ++power.generation
  const stillCurrent = (): boolean =>
    !isCampusDemoMode() && mode === modeEpoch && generation === power.generation && authSeq === power.authSeq
  try {
    const result = await electricityClient.fetchRooms(id)
    if (generation !== power.generation) return ''
    if (!stillCurrent()) return ''
    const data = electricityToParitySnapshot(result)
    if (!data && result.kind !== 'notBound' && result.kind !== 'roomNotFound') return '电费数据暂时无法识别'
    if (persistAccount) {
      let wrote = false
      await queueStorage(power, async (): Promise<void> => {
        if (!stillCurrent()) return
        await saveCampusRecord('electricity', id)
        wrote = true
      })
      if (!wrote || !stillCurrent()) return ''
    }
    const accountChanged = power.token !== '' && power.token !== id
    power.token = id
    power.expired = false
    const snapshot = new ElectricitySnapshot()
    snapshot.fetchedAt = data?.fetchedAt ?? 0
    snapshot.offline = false
    snapshot.rooms = (data?.rooms ?? []).map(row => {
      const room = new ElectricityRoom()
      room.name = row.name
      room.remaining = row.remaining
      room.used = row.used
      room.power = row.power
      room.verify = row.verify
      return room
    })
    powerData = snapshot
    const desiredRoomId = preferredRoomId.trim() !== '' ? preferredRoomId.trim() :
      (accountChanged ? '' : savedElectricityRoomId)
    const resolved = resolveElectricityRoom(snapshot, desiredRoomId)
    if (resolved !== undefined) {
      const nextRoomId = electricityRoomId(resolved)
      if (nextRoomId !== savedElectricityRoomId) {
        savedElectricityRoomId = nextRoomId
        queueStorage(power, async (): Promise<void> => {
          if (stillCurrent() && savedElectricityRoomId === nextRoomId) await saveCampusRecord('electricityRoom', nextRoomId)
        }).catch(() => {})
      }
    } else if (accountChanged) {
      savedElectricityRoomId = ''
      queueStorage(power, async (): Promise<void> => {
        if (stillCurrent()) await saveCampusRecord('electricityRoom', '')
      }).catch(() => {})
    }
    syncElectricitySummary()
    publish('electricity')
    if (result.kind === 'roomNotFound') return '没有找到房间'
    if (!snapshot.rooms.length) return '这个户号还没有绑定房间'
    return '已更新 ' + snapshot.rooms.length + ' 间宿舍的电量'
  } catch (error) {
    if (stillCurrent() && id === power.token && powerData) {
      const cached = new ElectricitySnapshot()
      cached.fetchedAt = powerData.fetchedAt
      cached.rooms = powerData.rooms.slice()
      powerData = cached
      powerData.offline = true
      syncElectricitySummary()
      publish('electricity')
    }
    throw error as Error
  }
}

export function serviceError(error: Error): string {
  if (error instanceof WaterWashError || error instanceof ElectricityError) {
    if (error.kind === 'network') return '网络异常，请稍后重试'
    const message = error.message.trim()
    if (message.length > 0 && message.length <= 80 && !/[\x00-\x1f]|\d{6}|https?:|token|authorization/i.test(message)) {
      return message
    }
  }
  if (error.message.startsWith('SECURE_STORE')) return '本机安全存储暂时不可用，请重试'
  return '服务暂时不可用，请稍后再试'
}
