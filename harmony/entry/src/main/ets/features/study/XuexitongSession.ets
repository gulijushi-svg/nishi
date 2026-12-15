import { AcademicData } from './AcademicData'
import { XuexitongClient, xuexitongSha256Prefix } from './XuexitongClient'
import { XuexitongAes, XuexitongHttps } from './XuexitongNative'
import { loadXuexitongNotices } from './XuexitongNoticeAdapter'

/**
 * Process-memory Xuexitong session. Deliberately NOT persisted:
 * after the app process ends the user must log in again. No password is stored.
 */
let activeClient: XuexitongClient | undefined = undefined
let activeAccount: string = ''

export function xuexitongSessionClient(): XuexitongClient | undefined {
  return activeClient
}

export function xuexitongSessionAccount(): string {
  return activeAccount
}

/** Stable non-secret local owner for the cached AcademicBook. Must be 32-64 hex (AcademicStore.verifiedOwner). */
export function xuexitongSessionIdentity(account: string): string {
  return xuexitongSha256Prefix('nishi.xuexitong.v1:' + account.trim().toLowerCase())
}

/**
 * Call XuexitongClient.login with the real transport and AES cipher.
 * Only a server-confirmed success updates the in-memory session and AppStorage.
 */
export async function xuexitongSignIn(account: string, password: string): Promise<void> {
  const name: string = account.trim()
  const client: XuexitongClient = new XuexitongClient(new XuexitongHttps(), new XuexitongAes())
  await client.login(name, password)
  activeClient = client
  activeAccount = name
  // Identity first, then connected: NoticeCenter reload runs with both present.
  AppStorage.setOrCreate<string>('nishiXuexitongIdentity', xuexitongSessionIdentity(name))
  AppStorage.setOrCreate<string>('nishiXuexitongAccount', name)
  AppStorage.setOrCreate<boolean>('nishiXuexitongConnected', true)
  const revision: number = AppStorage.get<number>('nishiAcademicRevision') ?? 0
  AppStorage.setOrCreate<number>('nishiAcademicRevision', revision + 1)
}

/** Logout or account switch: drop the in-memory client and its visible owner. */
export function xuexitongSignOut(): void {
  activeClient = undefined
  activeAccount = ''
  AppStorage.setOrCreate<string>('nishiXuexitongIdentity', '')
  AppStorage.setOrCreate<string>('nishiXuexitongAccount', '')
  AppStorage.setOrCreate<boolean>('nishiXuexitongConnected', false)
}

/** The only data source for NoticeCenter.loadNotices; exists only for a live connected session. */
export async function loadXuexitongSessionNotices(maxPages: number = 2): Promise<AcademicData> {
  const client: XuexitongClient | undefined = activeClient
  if (client === undefined || (AppStorage.get<boolean>('nishiXuexitongConnected') ?? false) !== true) {
    throw new Error('SESSION_REQUIRED')
  }
  return await loadXuexitongNotices(client, maxPages)
}
