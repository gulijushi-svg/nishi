import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { IOSGradePoint, iosGradeBars } from '../../entry/src/main/ets/ui/ios/IOSGradeTrend.ts'
const p = (year, semester, gpa) => new IOSGradePoint(year, semester, gpa)
const from = name => readFileSync(new URL('../../entry/src/main/ets/' + name, import.meta.url), 'utf8')

test('real iOS GPA chart requires two valid distinct terms', () => {
  assert.deepEqual(iosGradeBars([]), [])
  assert.deepEqual(iosGradeBars([p(2025,1,3.15)]), [])
  assert.deepEqual(iosGradeBars([p(2025,1,3.15), p(2025,1,3.55), p(2025,2,NaN)]), [])
})

test('projected bars sort chronologically, floor at 8, use a scale at least 4, and never invent a data point', () => {
  const rows = iosGradeBars([p(2026,1,3.97), p(2025,3,0), p(2025,2,3.85), p(2025,9,8), p(2025,1,Infinity)])
  assert.deepEqual(rows.map(row => [row.label, row.value, row.height]), [
    ['25-2','3.85', 88 * 3.85 / 4], ['25-3','0.00', 8], ['26-1','3.97', 88 * 3.97 / 4]
  ])
  const extended = iosGradeBars([p(2026,1,4.5), p(2025,2,4)])
  assert.deepEqual(extended.map(row => row.height), [88 * 4 / 4.5, 88])
})

test('owner-isolated Learning renders navigation title, horizontal badges, stats, overview and trend in original order', () => {
  const ui = from('ui/ios/IOSLearningHeader.ets')
  const body = ui.slice(ui.indexOf('  build()'))
  let at = -1
  for (const step of ['this.learningToolbar()', "IOSLargeTitle({ title: '学习' })", 'this.notices()',
    'this.schoolHeader()', 'this.statsFirst()', 'this.segments()', 'this.overview()', 'this.trend()']) {
    const now = body.indexOf(step)
    assert.ok(now > at, step)
    at = now
  }
  const study = from('features/study/StudyPage.ets')
  assert.match(study, /await readAcademics\(context, owner\)[\s\S]{0,160}owner !== this\.owner/)
  assert.match(study, /this\.gradeHistory = iosGradeBars/)
  assert.match(study, /private ownerChanged\(\): void \{\s*this\.grades = new AcademicData\(\)\s*this\.gradeHistory = \[\]/)
})

test('embedded grade display adds original search and empty states without changing export or Web actions', () => {
  const panel = from('features/study/AcademicPanel.ets')
  assert.match(panel, /ForEach\(this\.matchingGrades\(\)/)
  assert.match(panel, /\[row\.title, row\.owner\]/)
  assert.match(panel, /placeholder: '搜索课程或老师'/)
  assert.match(panel, /this\.categoryChart\(\)/)
  assert.match(panel, /this\.iosGradeEmpty\(\)/)
  assert.match(panel, /await saveStudyPdf/)
  assert.match(panel, /this\.portalResult\(data, student\)/)
})
