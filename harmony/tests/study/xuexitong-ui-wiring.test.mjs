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
  assert.match(login, /import \{ xuexitongSignIn, xuexitongSignOut \} from '\.\.\/study\/XuexitongSession'/)
  assert.match(login, /await xuexitongSignIn\(this\.xxtAccount, this\.xxtPassword\)/)
  // Credentials are only handed to the protocol layer; no synthetic logged-in state is written here.
  assert.doesNotMatch(login, /setOrCreate<boolean>\('nishiXuexitongConnected', true\)/)
  assert.doesNotMatch(login, /当前鸿蒙版暂未接通学习通/)
  const form = login.slice(login.indexOf('private xuexitongForm()'), login.indexOf('private credentialContent()'))
  assert.match(form, /TextInput\(\{ text: this\.xxtAccount/)
  assert.match(form, /onChange\(\(value: string\) => \{ this\.xxtAccount = value \}\)/)
  assert.match(form, /onChange\(\(value: string\) => \{ this\.xxtPassword = value \}\)/)
  assert.doesNotMatch(form, /\.enabled\(false\)/)
  assert.match(form, /\.enabled\(!this\.working\(\)\)\.onClick\(\(\) => this\.submitXuexitong\(\)\)/)
  assert.match(login, /this\.feedback = xuexitongHelp\(code\)/)
})

test('a verified Xuexitong session satisfies the login gate and feeds the notice loader', () => {
  assert.match(index, /@StorageProp\('nishiXuexitongConnected'\) @Watch\('xuexitongChanged'\) xuexitongConnected: boolean/)
  assert.match(index, /private providerConnected\(\): boolean \{\s*return this\.teachingConnected \|\| this\.xuexitongConnected\s*\}/)
  assert.match(index, /resolveSetupEntry\(this\.setup, this\.providerConnected\(\), saved\.courses\.length\)/)
  // Both NoticeCenter instances get a real loader; NoticeCenter itself requires connected+owner.
  assert.equal((index.match(/loadNotices: \(\) => this\.xuexitongNotices\(\)/g) ?? []).length, 2)
  assert.match(index, /return await loadXuexitongSessionNotices\(2\)/)
  assert.match(notice, /this\.connected && this\.loadNotices !== undefined && this\.owner !== ''/)
  assert.match(notice, /xuexitongHelp\(code\)/)
})

test('only a server-confirmed login marks the session connected; logout clears it', () => {
  const signIn = session.slice(session.indexOf('export async function xuexitongSignIn'), session.indexOf('export function xuexitongSignOut'))
  const loginAt = signIn.indexOf('await client.login(name, password)')
  const connectedAt = signIn.indexOf("setOrCreate<boolean>('nishiXuexitongConnected', true)")
  assert.ok(loginAt >= 0 && connectedAt > loginAt, 'connected flag must be set after login resolves')
  assert.doesNotMatch(signIn, /catch\s*\([^)]*\)\s*\{[^}]*nishiXuexitongConnected/)
  assert.match(session, /AppStorage\.setOrCreate<boolean>\('nishiXuexitongConnected', false\)/)
  assert.match(session, /throw new Error\('SESSION_REQUIRED'\)/)
})

test('profile -> 学习通账户 opens the real login screen instead of the old not-connected hint', () => {
  assert.match(index, /onService: \(target: string\) => \{\s*if \(target === 'xuexitong'\) this\.xuexitongLoginOpen = true\s*\}/)
  assert.match(index, /this\.xuexitongLoginOpen\) \{\s*TeachingLoginScreen\(\{ firstRun: false, learningOnly: true,/)
  assert.match(index, /if \(this\.xuexitongLoginOpen\) \{\s*if \(this\.teachingLoginWorking\) return true\s*this\.xuexitongLoginOpen = false\s*return true\s*\}/)
})
