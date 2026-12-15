import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { ROOT_TABS, TabGuard, editorKey } from '../../entry/src/main/ets/ui/TabGuard.ts'

test('five original SwiftUI routes and exact editor ownership', () => {
  assert.deepEqual(ROOT_TABS, ['首页', '课表', '学习', '服务', '我的'])
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(id => editorKey(id)),
    ['', 'nishiSchedule', '', 'nishiService', 'nishiProfile', ''])
  assert.equal(editorKey(0, true), 'nishiCourseNote')
  assert.equal(editorKey(0, false), '')
  assert.equal(editorKey(4, true), 'nishiProfile')
})

test('confirmed draft close resumes intended tab once, including reselect', () => {
  const guard = new TabGuard()
  for (let current = 0; current < ROOT_TABS.length; current++) {
    for (let next = 0; next < ROOT_TABS.length; next++) {
      assert.equal(guard.maySwitch(current, next, false), true)
      assert.equal(guard.consume(current), -1)
      assert.equal(guard.maySwitch(current, next, true), false)
      assert.equal(guard.consume(current), next)
      assert.equal(guard.consume(current), -1)
    }
  }
})
test('hardware Back or a replaced destination cannot later replay an outdated tap', () => {
  const guard = new TabGuard()
  guard.maySwitch(0, 2, true)
  assert.equal(guard.consume(1), -1)
  guard.maySwitch(0, 2, true)
  guard.maySwitch(0, 3, true)
  assert.equal(guard.consume(0), 3)
  guard.maySwitch(2, 3, true)
  guard.clear()
  assert.equal(guard.consume(2), -1)
})
test('floating native dock includes services; Notice Center is pushed in Home, not a fake tab', () => {
  const source = readFileSync(new URL('../../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8')
  assert.deepEqual([...source.matchAll(/this\.dockTab\((\d), /g)].map(match => Number(match[1])), [0, 1, 2, 3, 4])
  assert.match(source, /ServicesPage\(\{ destination: this\.serviceDestination,/)
  assert.match(source, /if \(this\.home === 'notices'\) \{\s*NoticeCenter\(/)
  assert.match(source, /app\.media\.nishi_ios_services_selected/)
  assert.match(source, /\.backdropBlur\(18\)/)
  assert.match(source, /this\.guard\.maySwitch\(/)
  assert.match(source, /'nishiStudyNested'/)
  assert.match(source, /'nishiStudyBack'/)
  assert.match(source, /'nishiHomeCourseBack'/)
  assert.doesNotMatch(source, /nishiStudyEditing/)
  assert.doesNotMatch(source, /nishiPendingPocket|nishiPocketVisible|this\.dockTab\(5/)
  // PU 口袋 is a pushed full-screen page from the real home/profile entry, not a sixth tab.
  assert.match(source, /PocketPage\(\{ onClose: \(\) => \{ this\.pocketOpen = false \} \}\)/)
  assert.match(source, /if \(this\.pocketOpen\) \{[\s\S]{0,120}this\.pocketOpen = false/)
})

test('course-note reminder decodes only a safe positive local identifier and no remote payload', async () => {
  const { localDestination, noteIdFromRoute } = await import('../../entry/src/main/ets/widget/LaunchModel.ts')
  assert.equal(localDestination(undefined, 'study', 12), 'courseNote:12')
  assert.equal(noteIdFromRoute('courseNote:12'), 12)
  assert.equal(localDestination(undefined, 'tasks', undefined), 'schedule')
  for (const invalid of [-1, 0, 1.5, '12', Number.MAX_SAFE_INTEGER + 1, {}, null, 'https://invalid.example']) {
    assert.equal(localDestination(undefined, 'study', invalid), 'schedule')
  }
  for (const invalid of ['courseNote:12/34', 'courseNote:0', 'courseNote:01', 'courseNote:-2',
    'courseNote:9007199254740992', 'pocket:https://invalid.example']) {
    assert.equal(noteIdFromRoute(invalid), 0)
  }
})

test('first-run setup cannot bypass the dedicated original login or invent an authenticated state', () => {
  const source = readFileSync(new URL('../../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8')
  assert.match(source, /resolveSetupEntry\(this.setup, this.providerConnected\(\), saved.courses.length\)/)
  assert.match(source, /private providerConnected\(\): boolean \{\s*return this\.teachingConnected \|\| this\.xuexitongConnected\s*\}/)
  assert.match(source, /await this\.persistSetup\(completeSetup\(this\.setup, manualSchedule\)\)/)
  assert.match(source, /TeachingLoginScreen\(\{\s*onDone: \(\) => \{ this\.verifyEntry\(true\) \},\s*onSkip: \(\) => \{ this\.reopenWelcome\(\) \}/)
  assert.doesNotMatch(source, /AppStorage\.setOrCreate<boolean>\('nishiTeachingConnected', true\)/)
})

test('a failed course-cache check still exposes the durable manual path and retains retry', () => {
  const source = readFileSync(new URL('../../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8')
  assert.match(source, /this\.setup\.manualSchedule \? 'main' : 'failed'/)
  assert.match(source, /if \(this\.entryStage === 'failed'\) this\.manualScheduleChoice\(\)/)
  assert.match(source, /if \(entry\) this\.verifyEntry\(true\)/)
})

test('Learning notifications stay in the current tab and use the original Notice Center', () => {
  const source = readFileSync(new URL('../../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8')
  assert.match(source, /StudyPage\(\{ unread: this\.unreadStudy/)
  assert.match(source, /onNotices: \(\) => \{ this\.studyNotice = true \}/)
  assert.match(source, /if \(this\.studyNotice\) \{\s*NoticeCenter\(/)
  assert.match(source, /onClose: \(\) => \{ this\.studyNotice = false \}/)
  assert.match(source, /if \(this\.tab === 2 && this\.studyNotice\) \{\s*this\.studyNotice = false\s*return true/)
})
