import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BACKUP, emptyState, exampleState, withoutSamples, validateTerm, restore,
} from '../../pwa/data.js'

test('exampleState is valid and withoutSamples isolates sample vs personal data', () => {
  const demo = exampleState('2026-10-20')
  assert.equal(demo.demo, true)
  assert.doesNotThrow(() => validateTerm(demo))

  demo.courses.push({
    name: '自选实验', place: '实验楼 201', teacher: '张老师', campus: '',
    dayOfWeek: 1, startPeriod: 5, endPeriod: 6, weeks: [1, 2],
  })
  const clean = withoutSamples(demo)
  assert.equal(clean.demo, false)
  assert.deepEqual(clean.courses.map(c => c.name), ['自选实验'])
  assert.equal(clean.notes.length, 0)
  assert.equal(clean.grades.length, 0)
})

test('validateTerm enforces monday termStart, valid date, week bounds, and non-overlapping periods', () => {
  const state = emptyState()
  assert.doesNotThrow(() => validateTerm(state))
  assert.throws(() => validateTerm({ ...state, termStart: '2026-09-08' }), /周一/)
  assert.throws(() => validateTerm({ ...state, termStart: '2026-02-30' }), /周一/)
  assert.throws(() => validateTerm({ ...state, weekCount: 31 }), /1 到 30/)

  const badPeriods = state.periods.map(p => ({ ...p }))
  badPeriods[1] = { start: '08:40', end: '09:30' }
  assert.throws(() => validateTerm({ ...state, periods: badPeriods }), /重叠/)
})

test('restore round-trips full backup including extended fields and rejects invalid format', () => {
  const state = emptyState()
  state.courses.push({
    name: '编译原理', place: '明科楼 402', teacher: '王教授', campus: '东校区',
    dayOfWeek: 2, startPeriod: 3, endPeriod: 4, weeks: [1, 2, 3, 4],
  })
  state.notes.push({ kind: '作业', course: '编译原理', content: '词法分析器', due: '2026-10-30', done: false })
  state.grades.push({ title: '编译原理', grade: '91', credit: 3.5, gradePoint: 4.1 })
  state.doneTaskKeys.push('task-1')
  state.electricity.threshold = 20

  const restored = restore({ format: BACKUP, ...state })
  assert.equal(restored.courses.length, 1)
  assert.equal(restored.courses[0].name, '编译原理')
  assert.equal(restored.notes[0].content, '词法分析器')
  assert.equal(restored.grades[0].credit, 3.5)
  assert.deepEqual(restored.doneTaskKeys, ['task-1'])
  assert.equal(restored.electricity.threshold, 20)
  assert.equal(restored.showWeekend, true)

  assert.throws(() => restore({ format: 'other' }), /泥石网页版/)
})
