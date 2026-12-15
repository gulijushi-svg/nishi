import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const ets = new URL('../../entry/src/main/ets/', import.meta.url)
const welcome = readFileSync(new URL('features/welcome/WelcomeScreen.ets', ets), 'utf8')
const form = readFileSync(new URL('features/teaching/NativeTeachingForm.ets', ets), 'utf8')

test('welcome academic step embeds the real credential form and removes the inert placeholder', () => {
  assert.match(welcome, /import \{ NativeTeachingForm \} from '\.\.\/teaching\/NativeTeachingForm'/)
  assert.match(welcome, /NativeTeachingForm\(\{\s*onActivity: \(active: boolean\) => \{ this\.loginBusy = active \},\s*onSuccess: \(_schedule: ScheduleData\) => \{ this\.onStepChange\(2\) \}/)
  assert.match(form, /await loginTeaching\(ctx, this\.account, this\.secret, this\.remember\)/)
  assert.match(form, /if \(!this\.usable\(\) \|\| this\.busy \|\| this\.webBusy\) return/)
  assert.doesNotMatch(welcome, /inactiveLoginField/)
  assert.doesNotMatch(welcome, /未接通教务账号登录/)
  assert.doesNotMatch(welcome, /\.enabled\(false\)/)
  assert.doesNotMatch(welcome, /academicAvailable && !this\.academicBusy/)
  assert.doesNotMatch(welcome, /nishiTeachingConnected/)
})

test('embedded academic login blocks wizard navigation until the verified form reports inactivity', () => {
  assert.match(welcome, /private academicWorking\(\): boolean \{\s*return this\.academicBusy \|\| this\.loginBusy\s*\}/)
  assert.match(welcome, /if \(this\.saving \|\| this\.academicWorking\(\)\) return/)
  assert.equal((welcome.match(/!this\.saving && !this\.academicWorking\(\)/g) ?? []).length, 2)
  assert.match(welcome, /onActivity: \(active: boolean\) => \{ this\.loginBusy = active \}/)
  assert.match(welcome, /onSuccess: \(_schedule: ScheduleData\) => \{ this\.onStepChange\(2\) \}/)
  // The success transition only follows the real form callback; the step machine is unchanged.
  assert.match(welcome, /if \(this\.academicReady\) \{/)
  assert.match(welcome, /if \(this\.safeStep\(\) === 1\) this\.teaching\(\)/)
  assert.match(welcome, /\['欢迎', '教务', '服务', '偏好', '完成'\]/)
})
