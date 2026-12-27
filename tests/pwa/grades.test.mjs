import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeGrade, summarizeGrades } from '../../pwa/grades.js'

test('normalizeGrade validates fields and allows zero or null gradePoint', () => {
  assert.deepEqual(
    normalizeGrade({ title: ' 高等数学 ', grade: '88', credit: '5', gradePoint: '3.8' }),
    { title: '高等数学', grade: '88', credit: 5, gradePoint: 3.8 },
  )
  assert.deepEqual(
    normalizeGrade({ title: '大学体育', grade: '通过', credit: 1, gradePoint: '' }),
    { title: '大学体育', grade: '通过', credit: 1, gradePoint: null },
  )
  assert.equal(normalizeGrade({ title: '挂科课', grade: '52', credit: 2, gradePoint: 0 }).gradePoint, 0)
  assert.throws(() => normalizeGrade({ title: '', grade: '80', credit: 2, gradePoint: 3 }), /课程名称/)
  assert.throws(() => normalizeGrade({ title: '物理', grade: '80', credit: -1, gradePoint: 3 }), /学分/)
})

test('summarizeGrades weights average and gpa by credit and handles 0 gpa & text grades', () => {
  const summary = summarizeGrades([
    { title: '高等数学', grade: '90', credit: 4, gradePoint: 4.0 },
    { title: '数据结构', grade: '80分', credit: 2, gradePoint: 3.0 },
    { title: '重修课', grade: '50', credit: 2, gradePoint: 0 },
    { title: '大学体育', grade: '通过', credit: 1, gradePoint: null },
  ])
  assert.equal(summary.credits, 9)
  // Weighted average = (90*4 + 80*2 + 50*2) / (4+2+2) = 620 / 8 = 77.5
  assert.equal(summary.average, 77.5)
  // Weighted GPA includes official 0, excludes null = (4.0*4 + 3.0*2 + 0*2) / 8 = 22 / 8 = 2.75
  assert.equal(summary.gpa, 2.75)
  // Passed: 高等数学 (90), 数据结构 (80), 大学体育 (通过) = 3
  assert.equal(summary.passed, 3)
})
