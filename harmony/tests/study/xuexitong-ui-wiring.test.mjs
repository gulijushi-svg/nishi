// Static wiring checks for the Xuexitong protocol layer -> UI integration (task-12).
// These assert code structure only; real login/notice behavior still needs a real account.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const root = new URL('../../entry/src/main/ets/', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8').replaceAll('\r\n', '\n')
const login = read('features/profile/TeachingLoginScreen.ets')
const index = read('pages/Index.ets')
const notice = read('features/study/NoticeCenter.ets')
const session = read('features/study/XuexitongSession.ets')

test('the learning tab is a real, submittable Xuexitong form, not a disabled placeholder', () => {
  assert.match(login, /import \{ xuexitongHelp \} from '\.\.\/study\/XuexitongClient'/)
  assert.match(login, /import \{ xuexitongSignIn \} from '\.\.\/study\/XuexitongSession'/)
  assert.match(login, /await xuexitongSignIn\(this\.xxtAccount, this\.xxtPassword, ctx\)/)
  // Credentials are only handed to the protocol layer; no synthetic logged-in state is written here.
  assert.doesNotMatch(login, /setOrCreate<boolean>\('nishiXuexitongConnected', true\)/)
  assert.doesNotMatch(login, /当前鸿蒙版暂未接通学习通/)
  const form = login.slice(login.indexOf('private xuexitongForm()'), login.indexOf('private credentialContent()'))
  assert.match(form, /TextInput\(\{ text: this\.xxtAccount/)
  assert.match(form, /onChange\(\(value: string\) => \{ this\.xxtAccount = value \}\)/)
  assert.match(form, /onChange\(\(value: string\) => \{ this\.xxtPassword = value \}\)/)
  assert.doesNotMatch(form, /\.enabled\(false\)/)
  assert.match(form, /\.enabled\(!this\.working\(\) && this\.xxtAccount\.trim\(\) !== '' && this\.xxtPassword !== ''\)\s*\.onClick\(\(\) => this\.submitXuexitong\(\)\)/)
  assert.match(login, /this\.feedback = xuexitongHelp\(code\)/)
})

test('a verified Xuexitong session satisfies the login gate and feeds the notice loader', () => {
  assert.match(index, /@StorageProp\('nishiXuexitongConnected'\) @Watch\('xuexitongChanged'\) xuexitongConnected: boolean/)
  assert.match(index, /private providerConnected\(\): boolean \{\s*return this\.teachingConnected \|\| this\.xuexitongConnected\s*\}/)
  assert.match(index, /resolveSetupEntry\(this\.setup, this\.providerConnected\(\), saved\.courses\.length\)/)
  // Both NoticeCenter instances get a real loader; NoticeCenter itself requires connected+owner.
  assert.equal((index.match(/loadNotices: \(\) => this\.xuexitongNotices\(\)/g) ?? []).length, 2)
  assert.match(index, /return await loadXuexitongSessionNotices\(2\)/)
  assert.match(notice, /this\.connected\(\) && this\.loadNotices !== undefined && this\.owner\(\) !== ''/)
  assert.match(notice, /xuexitongHelp\(code\)/)
})

test('only a server-confirmed login marks the session connected; logout clears it', () => {
  const signIn = session.slice(session.indexOf('export async function xuexitongSignIn'), session.indexOf('export async function xuexitongSignOut'))
  const loginAt = signIn.indexOf('await client.login(name, password)')
  const connectedAt = signIn.indexOf("setOrCreate<boolean>('nishiXuexitongConnected', true)")
  assert.ok(loginAt >= 0 && connectedAt > loginAt, 'connected flag must be set after login resolves')
  assert.doesNotMatch(signIn, /catch\s*\([^)]*\)\s*\{[^}]*nishiXuexitongConnected/)
  assert.match(session, /AppStorage\.setOrCreate<boolean>\('nishiXuexitongConnected', false\)/)
  assert.match(session, /throw new Error\('SESSION_REQUIRED'\)/)
})

test('Profile opens the iOS sync sheet and guards logout and dismissal', () => {
  const profile = read('features/profile/ProfilePage.ets')
  assert.match(profile, /'同步学习通课表与通知'[\s\S]{0,90}this\.presentLogin\(learning\)/)
  assert.match(profile, /learningOnly: this\.learningForm/)
  assert.match(profile, /await xuexitongSignOut\(ctx\)/)
  assert.match(profile, /if \(this\.nativeFormBusy\) return/)
  assert.match(session, /await client\.login[\s\S]*await client\.fetchFullSchedule\(\)[\s\S]*await replaceAcademicSchedule[\s\S]*await loadXuexitongNotices[\s\S]*await saveAcademics/)
  assert.match(session, /await clearProviderSchedule\(context, 'learning'\)/)
})
