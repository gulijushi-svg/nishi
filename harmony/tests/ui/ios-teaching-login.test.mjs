import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const ets = new URL('../../entry/src/main/ets/', import.meta.url)
const read = name => readFileSync(new URL(name, ets), 'utf8')
const entry = read('features/profile/TeachingLoginScreen.ets')
const form = read('features/teaching/NativeTeachingForm.ets')
const index = read('pages/Index.ets')
const profile = read('features/profile/ProfilePage.ets')
const swift = name => readFileSync(new URL('../../../ios/NishiApp/Features/' + name, import.meta.url), 'utf8')

test('first run follows the actual iOS AuthEntryView structure and title, with an honest Harmony-only manual path', () => {
  const ios = swift('Auth/AuthEntryView.swift')
  for (const copy of ['登录泥石', '泥石', '学习通', '教务系统', '再看一遍引导']) {
    assert.ok(ios.includes(copy), 'reference missing: ' + copy)
    assert.ok(entry.includes(copy), 'port missing: ' + copy)
  }
  assert.ok(entry.includes('第三方课表与校园生活助手（非学校官方）'), 'port missing non-official subtitle')
  assert.ok(!entry.includes('郑州师范学院课程表与校园生活助手'), 'port must not imply official university affiliation')
  assert.match(ios, /\.pickerStyle\(\.segmented\)/)
  assert.match(entry, /if \(this.firstRun\) this.entryIntro\(\)/)
  assert.match(entry, /await xuexitongSignIn\(this\.xxtAccount, this\.xxtPassword, ctx\)/)
  assert.doesNotMatch(entry, /当前鸿蒙版暂未接通学习通/)
  assert.doesNotMatch(entry, /offlineLearningForm|使用学习通登录/)
  assert.match(entry, /Button\('免登录体验离线演示模式'\)[\s\S]{0,360}this\.onDemo\(\)/)
  assert.match(index, /onManual: \(\) => \{ this\.finishWelcome\(true\) \}/)
  assert.match(entry, /if \(this\.firstRun\) this\.entryAlternatives\(\)/)
  assert.doesNotMatch(index, /setOrCreate<boolean>\('nishiTeachingConnected', true\)/)
})

test('Profile login is the actual iOS modal pattern, with symmetric back and a distinct header', () => {
  const ios = swift('Profile/ProfileEntryView.swift')
  assert.match(ios, /\.sheet\(isPresented: \$showAcademic\)/)
  assert.ok(ios.includes('.navigationTitle("教务登录")'))
  assert.match(ios, /Button\("关闭"\) \{ showAcademic = false \}/)
  assert.match(profile, /TeachingLoginScreen\(\{ firstRun: false, modalBack: this\.nativeFormBack/)
  assert.match(entry, /this\.firstRun \? '登录泥石' : '教务登录'/)
  assert.match(entry, /this\.firstRun \? 24 : 20/)
  assert.match(profile, /if \(this\.nativeFormBusy\) return[\s\S]{0,140}if \(this\.nativeFormPortal\) this\.nativeFormBack\+\+/)
  assert.match(entry, /@Prop @Watch\('closeWeb'\) modalBack: number/)
})

test('the native shared rounded fields retain the system password eye, input progression and a scrollable safe layout', () => {
  const ios = swift('Auth/AcademicWebLoginView.swift')
  assert.match(ios, /TextField\("学号"/)
  assert.match(ios, /SecureField\("教务密码"/)
  assert.match(form, /placeholder: '学号'/)
  assert.match(form, /\.type\(InputType\.Password\)\.showPasswordIcon\(true\)/)
  assert.match(form, /requestFocus\('nishi-teaching-secret'\)/)
  assert.match(form, /\.onSubmit\(\(\) => this\.submitTeachingForm\(\)\)/)
  assert.ok((form.match(/minHeight: 44/g) ?? []).length >= 5)
  assert.match(entry, /this\.navTitle\(\)\s+Scroll\(\)/)
  assert.doesNotMatch(entry, /\.expandSafeArea\(/)
  assert.doesNotMatch(form, /Text\('教务账号登录'\)|\.backgroundColor\(\$r\('app\.color\.nishi_surface'\)\)/)
})

test('appearance does not bypass native submit, logout pending, web import ownership, or secure storage', () => {
  assert.match(form, /if \(!this\.usable\(\) \|\| this\.busy \|\| this\.webBusy\) return/)
  assert.match(form, /await loginTeaching\(ctx, this\.account, this\.secret, this\.remember\)/)
  assert.match(form, /finally \{\s*this\.secret = ''/)
  assert.match(form, /redactOnLogout\(\): void[\s\S]{0,180}this\.secret = ''/)
  assert.match(entry, /this\.working\(\) \|\| this\.logoutPending\) return/)
  assert.match(entry, /await importTeachingWebSchedule\(ctx, payload, year, term\)/)
  assert.match(entry, /这不会登录原生教务账户/)
  assert.match(index, /if \(this\.teachingLoginWorking\) return true/)
  for (const code of ['setOrCreate<string>(\'nishiTeachingSecret\'', 'console.log', 'localStorage']) {
    assert.ok(!form.includes(code), code)
  }
})

test('primary login action has accessible white contrast in both system appearances', () => {
  for (const theme of ['base', 'dark']) {
    const encoded = readFileSync(new URL('../../entry/src/main/resources/' + theme + '/element/nishi_ios.json', import.meta.url), 'utf8')
    const data = JSON.parse(encoded).color.find(token => token.name === 'nishi_ios_login_button')
    const gray = data.value.slice(1).match(/../g).map(x => parseInt(x, 16) / 255)
      .reduce((sum, x, i) => sum + [0.2126, 0.7152, 0.0722][i] * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4), 0)
    assert.ok(1.05 / (gray + 0.05) >= 4.5, theme)
  }
})
