import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { root, useHostKits } from './host-kits.mjs'

const memory = new Map(), state = new Map()
const context = {}
globalThis.AppStorage = { get: k => state.get(k), setOrCreate: (k, v) => state.set(k, v) }
const hooks = useHostKits({
  '@kit.AbilityKit': { common: {} },
  '@kit.ArkData': { preferences: {
    async getPreferences(_ctx, { name }) {
      return {
        async get(key, empty) { return memory.get(name + key) ?? empty },
        async put(key, value) { memory.set(name + key, value) },
        async flush() {}
      }
    }
  } },
  '@kit.ArkTS': { util: {} },
  '@kit.BasicServicesKit': { BusinessError: Error },
  '@kit.BackgroundTasksKit': { reminderAgentManager: {} },
  '@kit.CoreFileKit': { fileIo: {}, fileUri: {} },
  '@kit.ImageKit': { image: {} },
  '@kit.MediaLibraryKit': { photoAccessHelper: {} },
  '@kit.NotificationKit': { notificationManager: {} }
})
const load = name => import(new URL('features/study/' + name + '.ets', root))
const { readAcademics, setDemoAcademics, DEMO_OWNER, saveAcademics } = await load('AcademicStore')
const { demoAcademics, demoNotebook } = await load('DemoStudy')
const { markNotice, findSet, clearImports, replaceSet } = await load('AcademicBook')
const { academicTotals } = await load('AcademicParser')
const { schoolTerm } = await load('AcademicData')
const { studyPlan, creditCategories, preferredGradeTerm } = await load('LearningSummary')
const { readStudyBook, setDemoNotebook } = await load('StudyStore')
const { changeStudyEntry } = await load('StudyChanges')
const { StudyEntry, copyEntry } = await load('StudyModel')
hooks.deregister()
after(() => { delete globalThis.AppStorage; delete globalThis.nishiTestKits })
const time = Date.parse('2026-12-15T10:00:00+08:00')
const term = schoolTerm(new Date(time))

test('iOS grade totals, category credits and cumulative plan are distinct and include ordinal marks', () => {
  const book = demoAcademics(time)
  const grades = findSet(book, 'grades', term)
  const stats = academicTotals(grades.rows)
  assert.equal(stats.gpa, '3.97')
  assert.equal(+stats.average, 89.72)
  assert.equal(Number(stats.average).toFixed(1), '89.7')
  assert.equal(stats.credits, 19.5)
  assert.equal(stats.passed, 7)
  const groups = creditCategories(grades.rows)
  assert.equal(groups.reduce((n, g) => n + g.credits, 0), stats.credits)
  assert.equal(groups.reduce((n, g) => n + g.count, 0), grades.rows.length)
  assert.ok(groups.every((g, i) => i === 0 || groups[i - 1].credits >= g.credits))
  assert.equal(studyPlan(grades).headline, '')
  const plan = studyPlan(findSet(book, 'overview', term))
  assert.equal(plan.headline, '方案绩点 3.92 · 已获 78.5 / 160.0 学分')
  assert.equal(plan.detail, '已通过 24 门 · 未通过 0 门')
  assert.deepEqual(preferredGradeTerm(book.sets.slice().reverse(), term), term)
  assert.deepEqual(preferredGradeTerm(book.sets.slice().reverse(), { year: 2028, semester: 1 }), term)
  assert.deepEqual(preferredGradeTerm([], term), term)
})

test('local notice actions, cache clearing and returning to demo cannot touch live data or revive a stale edit', async () => {
  const live = 'c'.repeat(64)
  const data = demoAcademics(time)
  const liveBook = await saveAcademics(context, replaceSet(await readAcademics(context, live), data.sets[0]), live)
  const before = [...memory]
  setDemoAcademics(data)
  const preview = await readAcademics(context, DEMO_OWNER)
  const inbox = findSet(preview, 'notices', term)
  assert.equal(inbox.rows.filter(row => row.unread).length, 3)
  const read = await saveAcademics(context, markNotice(preview, 'notices', '', 'readAll'), DEMO_OWNER)
  assert.equal(findSet(read, 'notices', term).rows.some(row => row.unread), false)
  const cleared = await saveAcademics(context, clearImports(read), DEMO_OWNER)
  assert.equal(cleared.sets.length, 0)
  setDemoAcademics()
  await assert.rejects(saveAcademics(context, clearImports(cleared), DEMO_OWNER), /STALE_SET/)
  setDemoAcademics(data)
  await assert.rejects(saveAcademics(context, clearImports(cleared), DEMO_OWNER), /STALE_SET/)
  assert.equal(findSet(await readAcademics(context, DEMO_OWNER), 'notices', term).rows.filter(r => r.unread).length, 3)
  setDemoAcademics()
  assert.deepEqual([...memory], before)
  assert.deepEqual(await readAcademics(context, live), liveBook)
})

test('changing a demo task does not create a real alarm, photo or notebook and stale edits are rejected', async () => {
  const row = Object.assign(new StudyEntry(), { course: '线性代数', body: '真实笔记', kind: 'note' })
  const { book: live } = await changeStudyEntry(context, await readStudyBook(context), row, false)
  const before = [...memory]
  setDemoNotebook(demoNotebook(time))
  const preview = await readStudyBook(context)
  const task = copyEntry(preview.entries.find(item => item.kind === 'task'))
  task.alarmAt = Date.now() + 3600000
  await assert.rejects(changeStudyEntry(context, preview, task, false, 'demo://invalid'), /PHOTO_SAVE_FAILED/)
  const result = await changeStudyEntry(context, preview, task, false)
  assert.match(result.warning, /不会发送系统提醒/)
  await assert.rejects(changeStudyEntry(context, live, row, false), /STALE_BOOK/)
  setDemoNotebook()
  await assert.rejects(changeStudyEntry(context, result.book, task, true), /STALE_BOOK/)
  assert.deepEqual([...memory], before)
  assert.deepEqual((await readStudyBook(context)).entries, live.entries)
})
