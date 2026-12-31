import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  applyExamSyncResult,
  applyTeachingAccountSwitch,
  canApplyTeachingResponse,
  inferPreviousTeachingAccount,
  isManualRecord,
  isSyncedRecord,
  mergeSyncedWithManual,
  normalizeAcademicVault,
} from '../../pwa/academicState.js'
import { DEFAULT_PERIODS } from '../../pwa/calendar.js'
import { restore } from '../../pwa/data.js'

const course = (name, extra = {}) => ({
  name, place: 'A101', teacher: '', campus: '东校区', dayOfWeek: 1, startPeriod: 1, endPeriod: 2, weeks: [1], ...extra,
})
const grade = (title, extra = {}) => ({ title, grade: '90', credit: 2, gradePoint: 3.5, ...extra })
const exams = () => [1, 2, 3].map(day => ({
  course: `考试${day}`, time: `2027-01-0${day}(09:00-11:00)`, place: `A10${day}`, campus: '', seat: String(day), examName: '期末',
}))
const stateA = () => ({
  teachingAccount: '20240001',
  studentName: '甲同学',
  academicVault: {},
  courses: [
    course('手工课程甲', { source: 'manual' }),
    course('教务课程甲', { source: 'teaching' }),
  ],
  grades: [
    grade('手工成绩甲', { source: 'manual' }),
    grade('教务成绩甲', { source: 'teaching' }),
  ],
  exams: exams(),
  electricity: {
    account: '20240001',
    rooms: [{ roomName: '甲宿舍', remainingKwh: 12, usedKwh: 3, isPoweredOn: true }],
    fetchedAt: 123456,
    threshold: 25,
  },
  teachingTerm: { xnm: 2026, term: 1 },
  termStart: '2026-09-07',
  weekCount: 18,
  periods: [],
  notes: [],
  notices: { tasks: [], changes: [], notices: [], syncedAt: 0 },
  parcels: [],
  doneTaskKeys: [],
  starredWater: '',
  starredWash: [],
  showWeekend: true,
  demo: false,
  onboarded: true,
})

test('account switch hides A identity/electricity and excludes synced records from vault', () => {
  const before = stateA()
  const snapshot = structuredClone(before)
  const tr = applyTeachingAccountSwitch({
    state: before,
    fromAccount: '20240001',
    toAccount: '20240002',
    studentName: '',
  })
  assert.equal(tr.accountChanged, true)
  assert.equal(tr.teachingAccount, '20240002')
  assert.equal(tr.studentName, '', 'previous student name must not survive account switch')
  assert.equal(tr.electricity.account, '20240002')
  assert.deepEqual(tr.electricity.rooms, [], 'previous dorm rooms must be cleared')
  assert.equal(tr.electricity.fetchedAt, 0)
  assert.equal(tr.electricity.threshold, 25, 'identity-free electricity threshold is preserved')
  assert.deepEqual(tr.courses, [])
  assert.deepEqual(tr.grades, [])
  assert.deepEqual(tr.exams, [], 'another account exams must not be shown')
  assert.equal(tr.teachingTerm, undefined)
  assert.deepEqual(
    tr.vault['20240001'].courses.map(c => c.name),
    ['手工课程甲'],
    'only manual records are vaulted for A; synced teaching records are not replayed later',
  )
  assert.deepEqual(tr.vault['20240001'].grades.map(g => g.title), ['手工成绩甲'])
  assert.deepEqual(before, snapshot, 'source state must not be mutated by a transition')
  const persisted = JSON.stringify(tr)
  assert.ok(!persisted.includes('甲同学'), 'persisted state must not retain A student name')
  assert.ok(!persisted.includes('甲宿舍'), 'persisted state must not retain A dorm room')
})

test('manual courses and grades survive A -> B -> A and remain isolated per account', () => {
  const a = stateA()
  const toB = applyTeachingAccountSwitch({
    state: a,
    fromAccount: '20240001',
    toAccount: '20240002',
    incomingCourses: [course('教务课程乙', { source: 'teaching' })],
    studentName: '乙同学',
  })
  assert.deepEqual(toB.courses.map(c => c.name), ['教务课程乙'])
  assert.deepEqual(toB.grades, [], 'B cannot see A manual or synced grades')
  assert.equal(toB.studentName, '乙同学')

  const stateB = {
    ...a,
    ...toB,
    courses: [...toB.courses, course('手工课程乙', { source: 'manual' })],
    grades: [grade('手工成绩乙', { source: 'manual' })],
  }
  const backA = applyTeachingAccountSwitch({
    state: stateB,
    fromAccount: '20240002',
    toAccount: '20240001',
    studentName: '甲同学',
  })
  assert.deepEqual(backA.courses.map(c => c.name), ['手工课程甲'], 'A manual course restored without old synced rows')
  assert.deepEqual(backA.grades.map(g => g.title), ['手工成绩甲'], 'A manual grade restored')
  assert.equal(backA.vault['20240001'].courses[0].source, 'manual')
  assert.deepEqual(backA.vault['20240002'].courses.map(c => c.name), ['手工课程乙'])
  assert.deepEqual(backA.vault['20240002'].grades.map(g => g.title), ['手工成绩乙'])
  assert.deepEqual(backA.exams, [])
  assert.equal(backA.electricity.account, '20240001')
  assert.equal(backA.electricity.threshold, 25)
})

test('same-account sync replaces only synced rows and keeps manual records in place', () => {
  const state = stateA()
  const merged = applyTeachingAccountSwitch({
    state,
    fromAccount: '20240001',
    toAccount: '20240001',
    incomingCourses: [course('新教务课程甲', { source: 'teaching' })],
    studentName: '甲同学',
  })
  assert.equal(merged.accountChanged, false)
  assert.deepEqual(merged.courses.map(c => c.name), ['手工课程甲', '新教务课程甲'])
  assert.equal(merged.courses[0].source, 'manual')
  assert.equal(merged.courses[1].source, 'teaching')
  assert.equal(merged.courses.some(c => c.name === '教务课程甲'), false)
  assert.deepEqual(merged.grades.map(g => g.title), ['手工成绩甲', '教务成绩甲'], 'grades untouched on timetable sync')
  assert.equal(merged.electricity.account, '20240001')
  assert.equal(merged.studentName, '甲同学')
  assert.deepEqual(merged.exams, state.exams)

  const gradeMerge = mergeSyncedWithManual(
    [grade('手工成绩甲', { source: 'manual' }), grade('旧教务成绩', { source: 'teaching' })],
    [grade('新教务成绩1'), grade('新教务成绩2')],
  )
  assert.deepEqual(gradeMerge.map(g => g.title), ['手工成绩甲', '新教务成绩1', '新教务成绩2'])
  assert.equal(gradeMerge[0].source, 'manual')
  assert.equal(gradeMerge[1].source, 'teaching')
})

test('first login adopts existing manual records and merges incoming synced rows', () => {
  const offline = {
    ...stateA(),
    teachingAccount: '',
    studentName: '',
    teachingTerm: undefined,
    exams: [],
    electricity: {
      account: '99990000',
      rooms: [{ roomName: '旧手动电费房间', remainingKwh: 5, usedKwh: 1, isPoweredOn: true }],
      fetchedAt: 999,
      threshold: 30,
    },
    courses: [course('离线手工课程', { source: 'manual' }), course('离线旧导入', { source: 'manual' })],
    grades: [grade('离线手工成绩', { source: 'manual' })],
  }
  const tr = applyTeachingAccountSwitch({
    state: offline,
    fromAccount: '',
    toAccount: '20240003',
    incomingCourses: [course('教务课程丙', { source: 'teaching' })],
    studentName: '丙同学',
  })
  assert.equal(tr.accountChanged, false)
  assert.deepEqual(tr.courses.map(c => c.name), ['离线手工课程', '离线旧导入', '教务课程丙'])
  assert.deepEqual(tr.grades.map(g => g.title), ['离线手工成绩'])
  assert.deepEqual(tr.vault['20240003'].courses.map(c => c.name), ['离线手工课程', '离线旧导入'])
  assert.equal(tr.studentName, '丙同学')
  assert.equal(tr.electricity.account, '20240003')
  assert.deepEqual(tr.electricity.rooms, [])
  assert.equal(tr.electricity.threshold, 30)
  assert.equal(inferPreviousTeachingAccount(offline, ''), '', 'pure offline manual data has no previous teaching account')
})

test('legacy unmarked snapshot with teaching evidence uses local electricity account as previous identity', () => {
  const legacy = {
    ...stateA(),
    teachingAccount: '',
    electricity: { ...stateA().electricity, account: '20240001' },
  }
  assert.equal(inferPreviousTeachingAccount(legacy, ''), '20240001')
  const switched = applyTeachingAccountSwitch({
    state: legacy,
    fromAccount: '',
    toAccount: '20240002',
    studentName: '',
  })
  assert.equal(switched.accountChanged, true)
  assert.equal(switched.studentName, '')
  assert.deepEqual(switched.courses, [])
  assert.deepEqual(switched.electricity.rooms, [])
  assert.equal(switched.electricity.threshold, 25)
  assert.deepEqual(switched.vault['20240001'].courses.map(c => c.name), ['手工课程甲'])
})

test('legacy unmarked records count as manual; demo samples and synced rows are not vaulted', () => {
  assert.equal(isManualRecord(course('旧版手工课程')), true)
  assert.equal(isManualRecord(course('演示课程', { sample: true })), false)
  assert.equal(isSyncedRecord(course('教务课程', { source: 'teaching' })), true)
  const vault = normalizeAcademicVault({
    A: {
      courses: [
        course('手工', { source: 'manual' }),
        course('旧版手工'),
        course('教务', { source: 'teaching' }),
        course('演示', { sample: true }),
      ],
      grades: [
        grade('手工成绩', { source: 'manual' }),
        grade('教务成绩', { source: 'teaching' }),
      ],
    },
  })
  assert.deepEqual(vault.A.courses.map(c => c.name), ['手工', '旧版手工'])
  assert.equal(vault.A.courses[0].source, 'manual', 'explicit manual provenance must be preserved')
  assert.equal(vault.A.courses[1].source, undefined, 'legacy unmarked rows must stay deduplicable, not become explicit manual')
  assert.deepEqual(vault.A.grades.map(g => g.title), ['手工成绩'])
})

test('exam cache changes only on explicit successful arrays; failures keep all cached rows', () => {
  const cached = { exams: exams() }
  for (const outcome of [
    { success: false },
    { success: true, exams: null },
    { success: true, exams: 'bad' },
    { success: true, exams: { items: exams() } },
    { success: false, exams: [] },
    { success: true, exams: [exams()[0]], partial: true },
    { success: true, exams: [exams()[0]], complete: false },
  ]) {
    const result = applyExamSyncResult(cached, outcome)
    assert.equal(result.changed, false)
    assert.equal(result.state, cached)
    assert.equal(result.state.exams.length, 3)
  }
  const cleared = applyExamSyncResult(cached, { success: true, exams: [] })
  assert.equal(cleared.changed, true)
  assert.deepEqual(cleared.state.exams, [])
  const full = applyExamSyncResult(cached, { success: true, exams: [exams()[0], exams()[1]] })
  assert.equal(full.changed, true)
  assert.deepEqual(full.state.exams.map(e => e.course), ['考试1', '考试2'])
})

test('late responses from another account or older generation are rejected', () => {
  const base = { requestEpoch: 4, currentEpoch: 4, requestAccount: '20240001', currentAccount: '20240001', connected: true }
  assert.equal(canApplyTeachingResponse(base), true)
  assert.equal(canApplyTeachingResponse({ ...base, currentEpoch: 5 }), false, 'logout/login increments epoch')
  assert.equal(canApplyTeachingResponse({ ...base, currentAccount: '20240002' }), false, 'account changed')
  assert.equal(canApplyTeachingResponse({ ...base, connected: false }), false, 'logged out')
})

test('backup restore preserves manual/teaching sources so later sync replaces only synced rows', () => {
  const original = stateA()
  const backup = {
    format: 'nishi-pwa/1',
    ...original,
    periods: DEFAULT_PERIODS,
    academicVault: {
      '20240001': {
        courses: [course('金库手工课程', { source: 'manual' })],
        grades: [grade('金库手工成绩', { source: 'manual' })],
      },
    },
  }
  const restored = restore(backup)
  assert.deepEqual(
    restored.courses.map(c => [c.name, c.source]),
    [['手工课程甲', 'manual'], ['教务课程甲', 'teaching']],
    'restore must not strip source markers',
  )
  assert.deepEqual(
    restored.grades.map(g => [g.title, g.source]),
    [['手工成绩甲', 'manual'], ['教务成绩甲', 'teaching']],
  )
  assert.deepEqual(restored.academicVault['20240001'].courses.map(c => c.name), ['金库手工课程'])
  assert.deepEqual(restored.academicVault['20240001'].grades.map(g => g.title), ['金库手工成绩'])

  const synced = applyTeachingAccountSwitch({
    state: restored,
    fromAccount: '20240001',
    toAccount: '20240001',
    incomingCourses: [course('新教务课程', { source: 'teaching' })],
    incomingGrades: [grade('新教务成绩')],
    studentName: '甲同学',
  })
  assert.deepEqual(synced.courses.map(c => [c.name, c.source]), [
    ['手工课程甲', 'manual'],
    ['新教务课程', 'teaching'],
  ])
  assert.deepEqual(synced.grades.map(g => [g.title, g.source]), [
    ['手工成绩甲', 'manual'],
    ['新教务成绩', 'teaching'],
  ])
})

test('App wiring uses teaching-evidence-aware previous-account inference for bootstrap and login', () => {
  const source = fs.readFileSync(new URL('../../pwa/src/App.tsx', import.meta.url), 'utf8')
  assert.match(source, /inferPreviousTeachingAccount[\s\S]*from '\.\.\/academicState\.js'/)
  assert.match(source, /const cachedAccount = inferPreviousTeachingAccount\(stateRef\.current, ''\)/)
  assert.match(source, /const previousAccount = inferPreviousTeachingAccount\(/)
  assert.ok((source.match(/inferPreviousTeachingAccount\(/g) || []).length >= 2)
  assert.ok(!/const cachedAccount = stateRef\.current\.teachingAccount \|\| stateRef\.current\.electricity\.account/.test(source))
  assert.ok(!/const previousAccount = stateRef\.current\.teachingAccount\s*\n\s*\|\| stateRef\.current\.electricity\.account/.test(source))
})
