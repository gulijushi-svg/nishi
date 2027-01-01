import assert from 'node:assert/strict'
import test from 'node:test'
import { fieldLabel, mergeStateWrite } from '../../pwa/stateSync.js'

const grade = title => ({ title, grade: '88', credit: 2, gradePoint: 3.5, source: 'manual' })
const exam = course => ({ course, time: '2027-01-04 09:00-11:00', place: 'A101', campus: '', seat: '5', examName: '' })

test('different fields changed in two tabs merge without losing either write', () => {
  const base = { grades: [], weekCount: 18, termStart: '2026-09-07', exams: [] }
  const local = { ...base, grades: [grade('刚导入')] }
  const remote = { ...base, weekCount: 22, termStart: '2026-08-31' }
  const { merged, conflicts } = mergeStateWrite(base, local, remote)
  assert.deepEqual(conflicts, [])
  assert.deepEqual(merged.grades.map(row => row.title), ['刚导入'])
  assert.equal(merged.weekCount, 22)
  assert.equal(merged.termStart, '2026-08-31')
})

test('a delayed exam response keeps another tab freshly imported grades', () => {
  const base = { grades: [], exams: [] }
  const local = { grades: [grade('刚导入')], exams: [] }
  const remote = { grades: [grade('刚导入')], exams: [exam('模拟考试')] }
  const { merged, conflicts } = mergeStateWrite(base, local, remote)
  assert.deepEqual(conflicts, [])
  assert.deepEqual(merged.grades.map(row => row.title), ['刚导入'])
  assert.deepEqual(merged.exams.map(row => row.course), ['模拟考试'])
})

test('the same field changed differently asks for a choice and honors it', () => {
  const base = { grades: [], courses: [] }
  const local = { grades: [grade('本页')], courses: [] }
  const remote = { grades: [grade('另一页')], courses: [] }
  const pending = mergeStateWrite(base, local, remote)
  assert.deepEqual(pending.conflicts, ['grades'])
  assert.deepEqual(pending.merged.grades.map(row => row.title), ['本页'])
  assert.equal(fieldLabel('grades'), '成绩')

  const keepLocal = mergeStateWrite(base, local, remote, { grades: 'local' })
  assert.deepEqual(keepLocal.conflicts, [])
  assert.deepEqual(keepLocal.merged.grades.map(row => row.title), ['本页'])
  const useRemote = mergeStateWrite(base, local, remote, { grades: 'remote' })
  assert.deepEqual(useRemote.conflicts, [])
  assert.deepEqual(useRemote.merged.grades.map(row => row.title), ['另一页'])
})

test('a locally removed optional field is not resurrected by an unchanged remote snapshot', () => {
  const base = { teachingTerm: { xnm: 2026, term: 1 }, courses: [] }
  const local = { courses: [] }
  const remote = { teachingTerm: { xnm: 2026, term: 1 }, courses: [] }
  const { merged, conflicts } = mergeStateWrite(base, local, remote)
  assert.deepEqual(conflicts, [])
  assert.equal('teachingTerm' in merged, false)
})

test('a previously refreshed exam list and its timestamp are indivisible during concurrent writes', () => {
  const base = { grades: [], exams: [exam('原考试')], examsSyncedAt: 55 }
  const local = { grades: [grade('新成绩')], exams: [exam('延迟到达')], examsSyncedAt: 90 }
  for (const exams of [[], base.exams, [exam('另一页已刷新')]]) {
    const remote = { ...base, exams, examsSyncedAt: 85 }
    const { merged, conflicts } = mergeStateWrite(base, local, remote)
    assert.deepEqual(conflicts, [])
    assert.deepEqual(merged, { ...remote, grades: local.grades })
  }
  assert.deepEqual(mergeStateWrite(base, local, base).merged, local)
})
