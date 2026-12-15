import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { ROOT_TABS, TabGuard, editorKey, tabAt } from '../../entry/src/main/ets/ui/TabGuard.ts'

test('four original tabs and exact embedded editor ownership', () => {
  assert.deepEqual(ROOT_TABS, ['首页', '日程', '学习', '我的'])
  assert.deepEqual([0, 1, 2, 3, 4].map(id => editorKey(id)),
    ['', 'nishiSchedule', 'nishiStudy', 'nishiProfile', ''])
  for (const key of ['water', 'wash', 'electricity']) assert.equal(editorKey(0, key), 'nishiService')
  for (const key of ['grades', 'exams', 'notices']) assert.equal(editorKey(0, key), 'nishiStudy')
  assert.equal(editorKey(3, 'wash'), 'nishiProfile')
})
test('floating dock selects on cells, clamps drags, and respects RTL', () => {
  assert.deepEqual([0, 80, 160, 240].map(x => tabAt(x, 320)), [0, 1, 2, 3])
  assert.equal(tabAt(-20, 320), 0)
  assert.equal(tabAt(420, 320), 3)
  assert.equal(tabAt(80, 320, true), 2)
  assert.equal(tabAt(20, 0), -1)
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
test('dock implementation has embedded services, sheet for notices, no prototype fifth tab or PU web fallback', () => {
  const source = readFileSync(new URL('../../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8')
  assert.deepEqual([...source.matchAll(/this\.dockTab\((\d), /g)].map(match => Number(match[1])), [0, 1, 2, 3])
  assert.match(source, /ServicesPage\(\{ destination: this\.home, embedded: true \}\)/)
  assert.match(source, /\.bindSheet\(this.showNotices, this.noticeSheet\(\)/)
  assert.match(source, /AppStorage\.setOrCreate<string>\('nishiScheduleHomeDate', date\)/)
  assert.doesNotMatch(source, /pocket:|PocketPage|nishiPendingPocket|nishiPocketVisible|ServicesTab|this\.dockTab\(4/)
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
  assert.match(source, /resolveSetupEntry\(this.setup, this.teachingConnected, saved.courses.length\)/)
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
