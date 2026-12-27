import test from 'node:test'
import assert from 'node:assert/strict'
import { parseWeeks, formatWeeks, parseSections, parseCourses, parseGrades } from '../../pwa/import.js'

test('parseWeeks and formatWeeks handle ranges, odd, even, and mixed weeks', () => {
  assert.deepEqual(parseWeeks('{第1-4周}'), [1, 2, 3, 4])
  assert.deepEqual(parseWeeks('1-7周(单)'), [1, 3, 5, 7])
  assert.deepEqual(parseWeeks('2-8周(双)'), [2, 4, 6, 8])
  assert.deepEqual(parseWeeks('1-5周(单),6-8周(双)'), [1, 3, 5, 6, 8])
  assert.equal(formatWeeks([1, 2, 3, 4]), '1-4')
  assert.equal(formatWeeks([1, 3, 5, 7]), '1-7(单)')
  assert.equal(formatWeeks([2, 4, 6, 8]), '2-8(双)')
})

test('parseSections supports ranges, comma lists, and zero-padded pairs', () => {
  assert.deepEqual(parseSections('1-2'), [[1, 2]])
  assert.deepEqual(parseSections('3-4,6-7'), [[3, 4], [6, 7]])
  assert.deepEqual(parseSections('0102'), [[1, 2]])
  assert.deepEqual(parseSections('第5节'), [[5, 5]])
})

test('parseCourses supports Zhengfang kbList including nested stringified data and week merging', () => {
  const payload = {
    data: JSON.stringify({
      kbList: [
        { kcmc: '数据结构', xqj: '1', jcs: '1-2', zcd: '1-8周(单)', cdmc: '明科楼 713', xm: '韦国强', xqmc: '东校区' },
        { kcmc: '数据结构', xqj: '1', jcs: '1-2', zcd: '9-15周(单)', cdmc: '明科楼 713', xm: '韦国强', xqmc: '东校区' },
        { kcmc: '大学体育', xqjmc: '星期三', jc: '7-8节', zcd: '2-10周(双)', cdmc: '田径场', xm: '李振华' },
      ],
    }),
  }
  const courses = parseCourses(payload)
  assert.equal(courses.length, 2)
  assert.equal(courses[0].name, '数据结构')
  assert.deepEqual(courses[0].weeks, [1, 3, 5, 7, 9, 11, 13, 15])
  assert.equal(courses[1].dayOfWeek, 3)
  assert.deepEqual(courses[1].weeks, [2, 4, 6, 8, 10])
})

test('parseCourses supports Nishi courses JSON and rejects invalid payloads', () => {
  const res = parseCourses({
    courses: [{ name: '线性代数', place: 'A-203', teacher: '陈立群', dayOfWeek: 2, startPeriod: 1, endPeriod: 2, weeks: [1, 2, 3] }],
  })
  assert.equal(res.length, 1)
  assert.equal(res[0].name, '线性代数')
  assert.throws(() => parseCourses('{bad json'), /JSON/)
  assert.throws(() => parseCourses({ hello: 'world' }), /courses|kbList/)
})

test('parseGrades supports Zhengfang items and tolerates non-numeric gradePoint markers', () => {
  const grades = parseGrades({
    items: [
      { kcmc: '数据结构', cj: '94', xf: '4', jd: '4.4' },
      { kcmc: '大学体育', cj: '通过', xf: '1', jd: '-' },
      { kcmc: '形势与政策', cj: '55', xf: '1', jd: '0' },
    ],
  })
  assert.equal(grades.length, 3)
  assert.equal(grades[0].gradePoint, 4.4)
  assert.equal(grades[1].gradePoint, null)
  assert.equal(grades[2].gradePoint, 0)
})
