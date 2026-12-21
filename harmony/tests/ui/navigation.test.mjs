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
test('flat iOS native dock includes services; Notice Center is pushed in Home, not a fake tab', () => {
  const source = readFileSync(new URL('../../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8')
  assert.deepEqual([...source.matchAll(/this\.dockTab\((\d), /g)].map(match => Number(match[1])), [0, 1, 2, 3, 4])
  assert.match(source, /ServicesPage\(\{ destination: this\.serviceDestination,/)
  assert.match(source, /if \(this\.home === 'notices'\) \{\s*NoticeCenter\(/)
  assert.match(source, /app\.media\.nishi_ios_services_selected/)
  // User's real iOS TabView: edge-to-edge flat bar; no floating glass pill / blur / shadow.
  assert.match(source, /this\.tabContent\(\)\s+if \(!this\.hiddenDock\(\)\) this\.dock\(\)/)
  assert.match(source, /minHeight: 49/)
  assert.doesNotMatch(source.slice(source.indexOf('private tabContent('), source.indexOf('private initialWait(')), /padding\(\{ bottom:/)
  assert.doesNotMatch(source, /\.backdropBlur\(18\)/)
  assert.doesNotMatch(source, /constraintSize\(\{ maxWidth: 650 \}\)\.padding\(4\)\.borderRadius\(34\)/)
  assert.doesNotMatch(source, /nishi_ios_nav_selected/)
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

test('stage changes fade and full-screen hierarchy slides in from the trailing edge', () => {
  const source = readFileSync(new URL('../../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8')
  const profile = readFileSync(new URL('../../entry/src/main/ets/features/profile/ProfilePage.ets', import.meta.url), 'utf8')
  const login = readFileSync(new URL('../../entry/src/main/ets/features/profile/TeachingLoginScreen.ets', import.meta.url), 'utf8')
  const home = readFileSync(new URL('../../entry/src/main/ets/ui/Dashboard.ets', import.meta.url), 'utf8')
  const learning = readFileSync(new URL('../../entry/src/main/ets/ui/ios/IOSLearningHeader.ets', import.meta.url), 'utf8')
  assert.match(source, /private hierarchySlide\(\): TransitionEffect \{[\s\S]{0,280}TransitionEdge\.END/)
  assert.match(source, /private pageFade\(\): TransitionEffect \{[\s\S]{0,160}TransitionEffect\.OPACITY/)
  assert.match(source, /this\.setup\.step === LOGIN_STEP\) \{[\s\S]{0,520}this\.hierarchySlide\(\)/)
  assert.match(source, /this\.preferenceEditor\.length > 0\) \{[\s\S]{0,240}this\.hierarchySlide\(\)/)
  assert.match(source, /if \(!this\.setupReady\) \{[\s\S]{0,180}this\.pageFade\(\)/)
  assert.match(source, /if \(this\.entryStage === 'failed'\) this\.manualScheduleChoice\(\)[\s\S]{0,180}this\.pageFade\(\)/)
  assert.match(source, /PocketPage\(\{ onClose: \(\) => \{ this\.pocketOpen = false \} \}\)[\s\S]{0,120}this\.hierarchySlide\(\)/)
  assert.match(source, /pageTransition\(\)/)
  assert.match(profile, /edgeEffect\(EdgeEffect\.Spring, \{ alwaysEnabled: true \}\)/)
  assert.match(profile, /ServicesPage\(\{ destination: this\.page, embedded: true, active: this\.active \}\)[\s\S]{0,180}this\.hierarchySlide\(\)/)
  assert.match(profile, /\.bindSheet\(this\.profileSheet, this\.profileSheetBody\(\),/)
  assert.match(profile, /this\.teachingSheet\(\)/)
  assert.match(login, /this\.navTitle\(\)\s+Scroll\(\)/)
  assert.match(login, /edgeEffect\(EdgeEffect\.Spring, \{ alwaysEnabled: true \}\)/)
  assert.match(login, /\.bindSheet\(this\.firstRun && this\.web, this\.webSheet\(\), \{[\s\S]{0,220}SheetSize\.LARGE/)
  assert.match(login, /private webCover\(\): TransitionEffect \{[\s\S]{0,280}TransitionEdge\.END/)
  assert.match(login, /if \(!this\.firstRun && this\.web\) \{[\s\S]{0,240}this\.webCover\(\)/)
  assert.match(home, /edgeEffect\(EdgeEffect\.Spring, \{ alwaysEnabled: true \}\)/)
  assert.match(learning, /edgeEffect\(EdgeEffect\.Spring, \{ alwaysEnabled: true \}\)/)
  assert.doesNotMatch(source, /this\.dockTab\(5/)
})

test('Learning notifications stay in the current tab and use the original Notice Center', () => {
  const source = readFileSync(new URL('../../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8')
  assert.match(source, /StudyPage\(\{ pending: this\.pendingStudy, unread: this\.unreadStudy/)
  assert.match(source, /onNotices: \(\) => \{ this\.studyNotice = true \}/)
  assert.match(source, /if \(this\.studyNotice\) \{\s*NoticeCenter\(/)
  assert.match(source, /onClose: \(\) => \{ this\.studyNotice = false \}/)
  assert.match(source, /if \(this\.tab === 2 && this\.studyNotice\) \{\s*this\.studyNotice = false\s*return true/)
})
