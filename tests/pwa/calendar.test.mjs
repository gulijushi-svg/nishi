import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_PERIODS, dateKey, addDays, weekday, monday, defaultTerm, weekOf, coursesOn, nextCourse, courseGroups,
} from '../../pwa/calendar.js'

test('DEFAULT_PERIODS matches native 13 ZZNU periods', () => {
  assert.equal(DEFAULT_PERIODS.length, 13)
  assert.deepEqual(DEFAULT_PERIODS[0], { start: '08:10', end: '08:55' })
  assert.deepEqual(DEFAULT_PERIODS[12], { start: '20:20', end: '21:05' })
  for (let i = 1; i < DEFAULT_PERIODS.length; i++) {
    assert.ok(DEFAULT_PERIODS[i].start >= DEFAULT_PERIODS[i - 1].end)
    assert.ok(DEFAULT_PERIODS[i].end > DEFAULT_PERIODS[i].start)
  }
})

test('date helpers handle leap years, weekdays, and monday calculation', () => {
  assert.equal(addDays('2024-02-28', 1), '2024-02-29')
  assert.equal(addDays('2026-02-30', 0), '2026-03-02')
  assert.equal(weekday('2026-09-07'), 1)
  assert.equal(weekday('2026-09-13'), 7)
  assert.equal(monday('2026-09-13'), '2026-09-07')
  assert.equal(dateKey(new Date(2026, 8, 7)), '2026-09-07')
})

test('defaultTerm follows TermCalculator autumn/winter/spring rules', () => {
  const autumn = defaultTerm('2026-09-15')
  assert.equal(autumn.termStart, '2026-09-07')
  assert.equal(weekday(autumn.termStart), 1)
  assert.equal(autumn.weekCount, 18)

  const winter = defaultTerm('2027-01-20')
  assert.equal(winter.termStart, '2026-09-07')

  const spring = defaultTerm('2027-03-10')
  assert.equal(spring.termStart, '2027-03-01')
  assert.equal(weekday(spring.termStart), 1)
})

test('weekOf returns <= 0 before term start and > weekCount after end', () => {
  assert.equal(weekOf('2026-09-07', '2026-09-06'), 0)
  assert.equal(weekOf('2026-09-07', '2026-09-07'), 1)
  assert.equal(weekOf('2026-09-07', '2026-09-14'), 2)
})

test('coursesOn and nextCourse handle active, upcoming, future day, and ended term', () => {
  const state = {
    termStart: '2026-09-07',
    weekCount: 16,
    periods: DEFAULT_PERIODS,
    courses: [
      { name: '数据结构', place: '明科楼 713', teacher: '韦国强', campus: '', dayOfWeek: 1, startPeriod: 3, endPeriod: 4, weeks: [1, 2] },
      { name: '高等数学', place: '明理楼 A-201', teacher: '陈立群', campus: '', dayOfWeek: 1, startPeriod: 1, endPeriod: 2, weeks: [1] },
      { name: '大学英语', place: '明理楼 B-305', teacher: '黄晓梅', campus: '', dayOfWeek: 3, startPeriod: 1, endPeriod: 2, weeks: [1] },
    ],
  }

  const monW1 = coursesOn(state, '2026-09-07')
  assert.deepEqual(monW1.map(c => c.name), ['高等数学', '数据结构'])

  // 08:10 start inclusive -> active, 100 minutes left until 09:50
  const active = nextCourse(state, new Date(2026, 8, 7, 8, 10))
  assert.equal(active.course.name, '高等数学')
  assert.equal(active.status, 'active')
  assert.equal(active.minutes, 100)

  // 09:50 end exclusive -> next is 数据结构 starting at 10:10 (20 minutes away)
  const upcoming = nextCourse(state, new Date(2026, 8, 7, 9, 50))
  assert.equal(upcoming.course.name, '数据结构')
  assert.equal(upcoming.status, 'upcoming')
  assert.equal(upcoming.minutes, 20)

  // Monday evening -> next is Wednesday 大学英语
  const future = nextCourse(state, new Date(2026, 8, 7, 20, 0))
  assert.equal(future.course.name, '大学英语')
  assert.equal(future.date, '2026-09-09')
  assert.equal(future.status, 'upcoming')

  // After term end -> null
  assert.equal(nextCourse(state, new Date(2027, 2, 1, 8, 0)), null)
})

test('overlapping periods share one selectable group without hiding adjacent courses', () => {
  const courses = [[1, 2], [1, 2], [2, 4], [4, 5], [6, 7], [9, 10]]
    .map(([startPeriod, endPeriod]) => Object.freeze({ startPeriod, endPeriod }))
  const groups = courseGroups(courses)
  assert.deepEqual(groups.map(g => [g.startPeriod, g.endPeriod, g.items.length]),
    [[1, 5, 4], [6, 7, 1], [9, 10, 1]])
  assert.deepEqual(groups.flatMap(g => g.items), courses)
  assert.equal(groups[0].items[0], courses[0])
  assert.deepEqual(courseGroups([]), [])
})
