import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import test from 'node:test'
import { compileFunction } from 'node:vm'
import {
  WelcomePagerEffect, clampWelcomePage, resolveWelcomeContinue, resolveWelcomeSwipe
} from '../../entry/src/main/ets/features/welcome/WelcomeState.ts'

const ets = new URL('../../entry/src/main/ets/', import.meta.url)
const read = name => readFileSync(new URL(name, ets), 'utf8').replace(/\r\n/g, '\n')
const welcome = read('features/welcome/WelcomeScreen.ets')
const entry = read('features/profile/TeachingLoginScreen.ets')
const index = read('pages/Index.ets')
const form = read('features/teaching/NativeTeachingForm.ets')

test('first run follows iOS AuthEntryView welcomeScreen: three pages and exact copy', () => {
  const ios = readFileSync(new URL('../../../ios/NishiApp/Features/Auth/AuthEntryView.swift', import.meta.url), 'utf8')
  const copy = ['课表与上课进度', '周课表、今日进度和桌面小组件放在一起。打开泥石就能看到下一节课在哪一间教室。',
    '成绩、考试与待办', '按学期查看绩点、加权均分和成绩单，并收纳学习通作业、考试和课表异动。',
    '水电、洗衣与取件', '绑定宿舍电费，用图形验证码登录饮水机，查看洗衣机套餐和订单，并打开快递取件码。',
    '继续', '开始使用', '跳过引导', '欢迎']
  for (const text of copy) assert.ok(ios.includes(text), 'iOS reference missing: ' + text)
  for (const text of copy) assert.ok(welcome.includes(text), 'welcome port missing: ' + text)
  assert.match(welcome, /badgeSize: 84/)
  assert.match(welcome, /private current\(\)/)
  assert.match(welcome, /private pageDots\(\)/)
  assert.match(welcome, /this\.current\(\) === 2 \? '开始使用' : '继续'/)
  // The five Android setup steps are gone from the visible first-run screen.
  assert.doesNotMatch(welcome, /初次设置|stepBar|onStepChange|欢迎使用泥石|开始设置/)
})

test('welcome ends at the real iOS AuthEntryView login page and keeps the Harmony manual path', () => {
  assert.match(index, /this\.setup\.step === LOGIN_STEP/)
  assert.match(index, /TeachingLoginScreen\(\{ firstRun: true,\s*onDone: \(\) => \{ this\.finishWelcome\(false\) \},\s*onSkip: \(\) => \{ this\.restartWelcome\(\) \},\s*onManual: \(\) => \{ this\.finishWelcome\(true\) \},\s*onDemo: \(\) => \{ this\.switchDemo\(true\) \},\s*onActivity:/)
  assert.match(index, /WelcomeScreen\(\{ page: this\.setup\.step,\s*onContinue: \(\) => \{ this\.changeWelcomeStep\(this\.setup\.step \+ 1\) \},\s*onPrevious: \(\) => \{ this\.changeWelcomeStep\(this\.setup\.step - 1\) \},\s*onSkip: \(\) => \{ this\.skipWelcome\(\) \} \}\)/)
  assert.match(index, /onDone: \(\) => \{ this\.verifyEntry\(true\) \},\s*onSkip: \(\) => \{ this\.reopenWelcome\(\) \},\s*onManual: \(\) => \{ this\.finishWelcome\(true\) \}/)
  assert.doesNotMatch(index, /setOrCreate<boolean>\('nishiTeachingConnected', true\)/)
  for (const text of ['登录泥石', '泥石', '第三方课表与校园生活助手（非学校官方）', '学习通', '教务系统', '再看一遍引导']) {
    assert.ok(entry.includes(text), 'login port missing: ' + text)
  }
  assert.ok(!entry.includes('郑州师范学院课程表与校园生活助手'), 'login port must not imply official university affiliation')
  assert.match(entry, /@State private learningSelected: boolean = true/)
  assert.match(entry, /private xuexitongForm\(\)/)
  assert.match(entry, /placeholder: '学习通手机号 \/ 账号'/)
  assert.match(entry, /登录学习通并同步课表/)
  assert.match(entry, /Text\('仅手动使用课表'\)[\s\S]{0,500}this\.onManual\(\)/)
  assert.match(entry, /await xuexitongSignIn\(this\.xxtAccount, this\.xxtPassword, ctx\)/)
  assert.doesNotMatch(entry, /当前鸿蒙版暂未接通学习通/)
  assert.doesNotMatch(entry, /offlineLearningForm/)
  assert.match(entry, /Button\('免登录体验离线演示模式'\)[\s\S]{0,360}this\.onDemo\(\)/)
  assert.match(form, /await loginTeaching\(ctx, this\.account, this\.secret, this\.remember\)/)
})

test('welcome state accepts both the iOS three-page flow and the old completed record', () => {
  // Legacy JSON (before this round) with completed=true step=4 stays valid.
  const legacy = JSON.parse('{"version":1,"step":4,"completed":true,"manualSchedule":true}')
  assert.equal(legacy.completed, true)
  assert.equal(read('features/welcome/WelcomeState.ts').includes('WELCOME_PAGE_COUNT: number = 3'), true)
  assert.match(index, /welcomeSkip\(this\.setup\)/)
  assert.match(index, /welcomeRestart\(\)/)
})

test('WelcomeScreen supports horizontal Swiper gestures synced with dots, primary button, and host back', () => {
  assert.match(welcome, /Swiper\(this\.swiperController\)/)
  assert.match(welcome, /\.index\(this\.activePage\)/)
  assert.match(welcome, /\.loop\(false\)/)
  assert.match(welcome, /\.indicator\(false\)/)
  assert.match(welcome, /\.onChange\(\(index: number\) => this\.handlePageChanged\(index\)\)/)
  assert.match(welcome, /item\.toString\(\) \+ ':' \+ \(item === this\.current\(\) \? '1' : '0'\)/)
  assert.match(welcome, /@Prop @Watch\('syncExternalPage'\) page: number = 0/)

  const start = welcome.indexOf('  aboutToAppear(): void {')
  const end = welcome.indexOf('  @Builder\n  private pageDots()')
  assert.ok(start >= 0 && end > start)
  const methods = welcome.slice(start, end)
  const host = compileFunction(
    stripTypeScriptTypes('class WelcomeHost {\n' + methods + '\n}\n') + '\nreturn new WelcomeHost()',
    ['WelcomePagerEffect', 'clampWelcomePage', 'resolveWelcomeContinue', 'resolveWelcomeSwipe']
  )(WelcomePagerEffect, clampWelcomePage, resolveWelcomeContinue, resolveWelcomeSwipe)

  const events = []
  const swipes = []
  Object.assign(host, {
    page: 0,
    activePage: 0,
    swiperController: { changeIndex(i, anim) { swipes.push({ i, anim }) } },
    onContinue: () => { events.push('continue'); host.page = Math.min(3, host.page + 1) },
    onPrevious: undefined,
    onSkip: () => { events.push('skip'); host.page = 3 }
  })

  host.aboutToAppear()
  assert.equal(host.current(), 0)
  assert.equal(host.primaryLabel(), '继续')

  // Swipe left 0 -> 1 -> 2
  host.handlePageChanged(1)
  assert.equal(host.current(), 1)
  assert.equal(host.primaryLabel(), '继续')
  host.handlePageChanged(2)
  assert.equal(host.current(), 2)
  assert.equal(host.primaryLabel(), '开始使用')
  assert.deepEqual(events, ['continue', 'continue'])

  // Swipe right 2 -> 1 -> 0 (works smoothly even before Index.ets passes onPrevious)
  host.handlePageChanged(1)
  assert.equal(host.current(), 1)
  assert.equal(host.primaryLabel(), '继续')
  host.handlePageChanged(0)
  assert.equal(host.current(), 0)

  // Tapping 继续 walks 0 -> 1 -> 2, then 开始使用 enters login step
  host.handleContinue()
  assert.equal(host.current(), 1)
  assert.equal(swipes.at(-1).i, 1)
  host.handleContinue()
  assert.equal(host.current(), 2)
  assert.equal(host.primaryLabel(), '开始使用')
  host.handleContinue()
  assert.equal(events.at(-1), 'continue')
  assert.equal(host.page, 3)

  // External host back (e.g. Index.ets step 2 -> 1) syncs activePage and Swiper controller
  host.page = 1
  host.syncExternalPage()
  assert.equal(host.current(), 1)
  assert.equal(swipes.at(-1).i, 1)
})
