// Synthetic iOS parity regressions for non-Monday term anchors, 14-day agenda, and LearningTimetable period parsing.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const schedRoot = new URL('../../entry/src/main/ets/features/schedule/', import.meta.url)
const studyRoot = new URL('../../entry/src/main/ets/features/study/', import.meta.url)
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(schedRoot.href) && /^\.\/(?:Schedule|IOSSchedule|CourseEditor)[A-Za-z]+$/.test(specifier)) {
      return next(specifier + '.ts', context)
    }
    if (context.parentURL?.startsWith(studyRoot.href) && /^\.\/[A-Za-z]+$/.test(specifier)) {
      return next(specifier + '.ts', context)
    }
    return next(specifier, context)
  }
})
const m = await import(new URL('ScheduleModel.ts', schedRoot))
const p = await import(new URL('ScheduleParity.ts', schedRoot))
const v = await import(new URL('IOSScheduleVisual.ts', schedRoot))
const t = await import(new URL('ScheduleTermModel.ts', schedRoot))
const { LearningTimetable } = await import(new URL('LearningTimetable.ts', studyRoot))
const { XuexitongClient, XuexitongHttpReply } = await import(new URL('XuexitongClient.ts', studyRoot))
hooks.deregister()

function lesson(name, extras = {}) {
  return Object.assign(new m.Course(), { name, place: '明科1309', weeks: [1, 2] }, extras)
}

test('all 7 termStart weekdays cleanly separate 7-day counting anchor, Monday display anchor, and ISO weekday', () => {
  // 2026-09-07 (Mon) .. 2026-09-13 (Sun)
  for (let startOffset = 0; startOffset < 7; startOffset++) {
    const anchor = p.isoAfter('2026-09-07', startOffset)
    let book = m.setTerm(m.initialSchedule(Date.parse('2026-09-07T08:00:00+08:00')), anchor, 3)
    for (let wd = 1; wd <= 7; wd++) {
      book = m.saveCourse(book, lesson('周' + wd + '课', { day: wd, first: 1, last: 2, weeks: [1, 2] }))
    }
    assert.equal(m.weekStartISO(book, 1), anchor)
    assert.equal(m.weekStartISO(book, 2), p.isoAfter(anchor, 7))
    assert.equal(m.weekDisplayStartISO(book, 1), '2026-09-07')
    assert.equal(m.weekDisplayStartISO(book, 2), '2026-09-14')
    assert.equal(m.dayOfWeek(m.weekDisplayStartISO(book, 1)), 1)
    assert.equal(m.dayOfWeek(m.weekDisplayStartISO(book, 2)), 1)

    // Every day in [anchor, anchor + 6] belongs to week 1 and matches its actual ISO weekday.
    for (let d = 0; d < 7; d++) {
      const iso = p.isoAfter(anchor, d)
      const wd = m.dayOfWeek(iso)
      assert.equal(m.teachingWeek(book, iso), 1, anchor + '+' + d)
      assert.equal(m.teachingDay(book, iso), wd, anchor + '+' + d)
      assert.equal(m.teachingDateFor(book, 1, wd), iso, anchor + '+' + d)
      const single = m.dayPlanForDate(book, iso)
      assert.equal(single.date, iso)
      assert.equal(single.day, wd)
      assert.equal(single.courses[0].name, '周' + wd + '课')
      assert.equal(m.summarize(book, Date.parse(iso + 'T08:15:00+08:00')).title, '周' + wd + '课')
    }
    // Day before anchor is outside term; day +7 transitions to week 2.
    const dayBefore = p.isoAfter(anchor, -1)
    assert.equal(m.teachingWeek(book, dayBefore), 0)
    assert.equal(m.dayPlanForDate(book, dayBefore).courses.length, 0)
    assert.equal(m.teachingWeek(book, p.isoAfter(anchor, 7)), 2)
  }
})

test('cross-month and cross-year non-Monday term anchors match iOS mondayAlignedWeekStart and weekCaption', () => {
  // Exact iOS NishiAppShellTests vector: Sunday 2026-12-06 aligns to Monday 2026-11-30.
  assert.equal(m.mondayAlignedISO('2026-12-06'), '2026-11-30')
  const decSun = m.setTerm(m.initialSchedule(Date.parse('2026-12-06T08:00:00+08:00')), '2026-12-06', 4)
  assert.equal(m.weekStartISO(decSun, 1), '2026-12-06')
  assert.equal(m.weekDisplayStartISO(decSun, 1), '2026-11-30')
  assert.equal(v.weekCaption(m.weeklyPlan(decSun, 1, '2026-12-06'), true), '11/30 – 12/6')
  assert.equal(v.weekCaption(m.weeklyPlan(decSun, 1, '2026-12-06'), false), '11/30 – 12/4')
  assert.equal(p.weekDateRange(decSun, 1), '11月30日—12月6日')

  // Cross-year Friday 2027-01-01 aligns display header to Monday 2026-12-28 while counting week 1 from 2027-01-01..2027-01-07.
  let crossYear = m.setTerm(m.initialSchedule(Date.parse('2027-01-01T08:00:00+08:00')), '2027-01-01', 3)
  crossYear = m.saveCourse(crossYear, lesson('元旦周五', { day: 5, first: 1, last: 2, weeks: [1] }))
  crossYear = m.saveCourse(crossYear, lesson('新年周一', { day: 1, first: 3, last: 4, weeks: [1, 2] }))
  assert.equal(m.weekStartISO(crossYear, 1), '2027-01-01')
  assert.equal(m.weekDisplayStartISO(crossYear, 1), '2026-12-28')
  assert.equal(v.weekCaption(m.weeklyPlan(crossYear, 1, '2027-01-01'), true), '12/28 – 1/3')
  assert.equal(m.teachingWeek(crossYear, '2026-12-31'), 0)
  assert.equal(m.teachingWeek(crossYear, '2027-01-01'), 1)
  assert.equal(m.teachingWeek(crossYear, '2027-01-04'), 1) // Monday in week 1
  assert.equal(m.teachingWeek(crossYear, '2027-01-08'), 2) // Friday in week 2
  // Week 1 Monday (2027-01-04) highlights ONLY in week 1, never duplicated in week 2 (whose header date is 2027-01-04).
  const w1 = m.weeklyPlan(crossYear, 1, '2027-01-04')
  const w2 = m.weeklyPlan(crossYear, 2, '2027-01-04')
  assert.equal(w1[0].isToday, true)
  assert.equal(w2.some(d => d.isToday), false)
  // Month calendar and agenda put 元旦周五 on 2027-01-01 and 新年周一 on 2027-01-04 & 2027-01-11.
  const jan = m.monthGrid(crossYear, '2027-01-01').flat()
  assert.equal(jan.find(c => c.date === '2027-01-01').courses[0].name, '元旦周五')
  assert.equal(jan.find(c => c.date === '2027-01-04').courses[0].name, '新年周一')
  assert.equal(jan.find(c => c.date === '2027-01-11').courses[0].name, '新年周一')
  // Dual-timezone UTC midnight boundary (2026-12-31T16:00:00Z === 2027-01-01T00:00:00+08:00).
  assert.equal(m.todayISO(Date.parse('2026-12-31T15:59:59.999Z')), '2026-12-31')
  assert.equal(m.todayISO(Date.parse('2026-12-31T16:00:00.000Z')), '2027-01-01')
  assert.equal(m.summarize(crossYear, Date.parse('2026-12-31T15:59:59.999Z')).status, 'before')
  assert.equal(m.summarize(crossYear, Date.parse('2026-12-31T16:00:00.000Z')).title, '元旦周五')
})

test('schedule overrides, reminders, and searchDate honor ISO weekday on non-Monday term start', () => {
  let book = m.setTerm(m.initialSchedule(Date.parse('2026-09-09T08:00:00+08:00')), '2026-09-09', 3)
  book.reminderLead = 15
  book = m.saveCourse(book, lesson('周一高数', { day: 1, first: 1, last: 2, weeks: [1, 2] }))
  const c = book.courses[0]
  // Before move: week 1 Monday is 2026-09-14 (NOT pre-term 2026-09-07!).
  assert.equal(p.searchDate(book, c, '2026-09-09'), '2026-09-14')
  const move = Object.assign(m.changeFor(c, 1), { targetWeek: 1, day: 4, first: 3, last: 4, place: '调课教室' })
  const shifted = m.applyChange(book, move)
  // Moved week 1 occurrence lands on Thursday 2026-09-10, while week 1 Monday 2026-09-14 is cleared.
  assert.equal(m.dayPlanForDate(shifted, '2026-09-14').courses.length, 0)
  assert.equal(m.dayPlanForDate(shifted, '2026-09-10').courses[0].place, '调课教室')
  const agenda = p.agendaDays(shifted, '2026-09-09')
  assert.equal(agenda.length, 14)
  assert.equal(agenda[1].date, '2026-09-10')
  assert.equal(agenda[1].courses[0].place, '调课教室')
  assert.equal(agenda[5].date, '2026-09-14')
  assert.equal(agenda[5].courses.length, 0)
  // Reminder fires at Thursday 2026-09-10 09:55+08:00 (15 min before 10:10), then Monday 2026-09-21 07:55+08:00.
  const reminders = m.upcomingReminders(shifted, Date.parse('2026-09-09T07:00:00+08:00'), 5)
  assert.equal(reminders.length, 2)
  assert.equal(reminders[0].at, Date.parse('2026-09-10T09:55:00+08:00'))
  assert.match(reminders[0].detail, /调课教室/)
  assert.equal(reminders[1].at, Date.parse('2026-09-21T07:55:00+08:00'))
})

test('agendaDays enforces 14-day window across term boundaries, vacation, deep-links and rest days', () => {
  let book = m.setTerm(m.initialSchedule(Date.parse('2026-09-07T08:00:00+08:00')), '2026-09-07', 2)
  book = m.saveCourse(book, lesson('高数', { day: 1, weeks: [1, 2] }))
  // Crossing term end (2026-09-14..2026-09-20 is week 2, 2026-09-21+ is vacation).
  const crossEnd = p.agendaDays(book, '2026-09-14', p.AGENDA_DAYS, '2026-09-14')
  assert.equal(crossEnd.length, 14)
  assert.equal(crossEnd[0].date, '2026-09-14')
  assert.equal(crossEnd[0].isToday, true)
  assert.equal(crossEnd[0].courses[0].name, '高数')
  assert.equal(crossEnd[1].courses.length, 0) // Rest day inside term
  assert.equal(crossEnd[7].date, '2026-09-21') // First vacation day: NEVER repeats week 1
  assert.equal(crossEnd[7].courses.length, 0)
  assert.equal(crossEnd[13].date, '2026-09-27')
  // Deep-link to specific date preserves anchor as days[0] while keeping isToday on real today.
  const deepLink = p.agendaDays(book, '2026-09-10', p.AGENDA_DAYS, '2026-09-14')
  assert.equal(deepLink.length, 14)
  assert.equal(deepLink[0].date, '2026-09-10')
  assert.equal(deepLink[0].isToday, false)
  assert.equal(deepLink[4].date, '2026-09-14')
  assert.equal(deepLink[4].isToday, true)
  // Invalid anchor returns empty list safely.
  assert.deepEqual(p.agendaDays(book, '2026-02-30'), [])
})

test('LearningTimetable preserves sparse/out-of-order periods by original number and keeps existing bells on missing slots', () => {
  const base = m.setTerm(m.initialSchedule(Date.parse('2026-09-07T08:00:00+08:00')), '2026-09-07', 18)
  const customStarts = base.starts.slice()
  const customEnds = base.ends.slice()
  // User customized period 2 and period 4.
  customStarts[1] = 9 * 60 + 2
  customEnds[1] = 9 * 60 + 47
  customStarts[3] = 11 * 60 + 3
  customEnds[3] = 11 * 60 + 48
  const current = m.setPreferences(base, customStarts, customEnds, true, -1)

  const schedule = {
    schoolYear: '2026-2027',
    semester: '第1学期',
    userName: '示例',
    className: '软件1班',
    firstWeekDate: Date.parse('2026-09-09T00:00:00+08:00'),
    currentWeek: 1,
    maxWeek: 20,
    // Missing periods 2, 4..10, 12; out-of-order; plus anomalous period 0, 14, and bad clock.
    sectionTimes: [
      { period: 11, startHour: 18, startMinute: 20, endHour: 19, endMinute: 5 },
      { period: 0, startHour: 7, startMinute: 0, endHour: 7, endMinute: 45 },
      { period: 3, startHour: 10, startMinute: 5, endHour: 10, endMinute: 50 },
      { period: 1, startHour: 8, startMinute: 0, endHour: 8, endMinute: 45 },
      { period: 13, startHour: 20, startMinute: 15, endHour: 21, endMinute: 0 },
      { period: 14, startHour: 21, startMinute: 10, endHour: 21, endMinute: 55 },
      { period: 5, startHour: 14, startMinute: 0, endHour: 13, endMinute: 0 }, // reversed end <= start
      { period: 6, startHour: 25, startMinute: 0, endHour: 26, endMinute: 0 }  // invalid hour
    ],
    blocks: [
      { name: '数据结构', place: '明科713', teacher: '张老师', dayOfWeek: 3, startPeriod: 1, endPeriod: 2, weeks: [1, 2, 3], weeksText: '1-3', lessonId: 'L1' }
    ]
  }
  const timetable = new LearningTimetable(schedule, 2026, 1)
  assert.equal(timetable.lessonTimeConfigArray.length, 13)
  assert.equal(timetable.lessonTimeConfigArray[0], '08:00-08:45')
  assert.equal(timetable.lessonTimeConfigArray[1], '')
  assert.equal(timetable.lessonTimeConfigArray[2], '10:05-10:50')
  assert.equal(timetable.lessonTimeConfigArray[10], '18:20-19:05')
  assert.equal(timetable.lessonTimeConfigArray[12], '20:15-21:00')

  const imported = t.replaceFromProvider(current, JSON.stringify(timetable), 2026, 1, 'learning')
  assert.equal(imported.courses.length, 1)
  assert.equal(imported.courses[0].name, '数据结构')
  assert.equal(imported.termStart, '2026-09-09')
  assert.equal(imported.termWeeks, 20)
  // Overridden periods: 1, 3, 11, 13.
  assert.equal(m.periodStart(1, imported), '08:00')
  assert.equal(m.periodEnd(1, imported), '08:45')
  assert.equal(m.periodStart(3, imported), '10:05')
  assert.equal(m.periodEnd(3, imported), '10:50')
  assert.equal(m.periodStart(11, imported), '18:20')
  assert.equal(m.periodEnd(11, imported), '19:05')
  assert.equal(m.periodStart(13, imported), '20:15')
  assert.equal(m.periodEnd(13, imported), '21:00')
  // Missing periods keep current schedule's custom & default bell times!
  assert.equal(m.periodStart(2, imported), '09:02')
  assert.equal(m.periodEnd(2, imported), '09:47')
  assert.equal(m.periodStart(4, imported), '11:03')
  assert.equal(m.periodEnd(4, imported), '11:48')
  assert.equal(m.periodStart(5, imported), '12:20')
})

test('anomalous LearningTimetable metadata (bad date, year, maxWeek, colliding bells) never discards valid courses', async () => {
  const current = m.setTerm(m.initialSchedule(Date.parse('2026-09-07T08:00:00+08:00')), '2026-09-07', 18)
  // End-to-end from XuexitongClient.fetchFullSchedule with bad middle bell + colliding period 3 + bogus firstWeekDate=1.
  const payload = {
    result: 1,
    data: {
      curriculum: {
        schoolYear: '1999',
        semester: '第99学期',
        userName: '示例',
        className: '软件\n1班',
        firstWeekDate: 1, // 1970 — anomalous!
        currentWeek: 1,
        maxWeek: 1,
        // Period 1 valid (08:00-08:45), period 2 bad, period 3 collides with kept period 2 (09:05-09:50), period 7 valid (14:00-14:45).
        lessonTimeConfigArray: ['08:00-08:45', 'bad', '08:50-09:35', '', '', '', '14:00-14:45']
      },
      lessonArray: [
        { lessonId: 'A', name: '操作系统', location: '明科502', teacherName: '李老师', dayOfWeek: 2, beginNumber: 1, length: 2, weeks: '1-8' }
      ]
    }
  }
  const wire = { async send() { return new XuexitongHttpReply(200, JSON.stringify(payload)) } }
  const cipher = { async encrypt(s) { return s } }
  const full = await new XuexitongClient(wire, cipher).fetchFullSchedule()
  const timetable = new LearningTimetable(full, 2026, 1)
  assert.equal(timetable.xnm, 2026)
  assert.equal(timetable.xqm, 3)
  assert.equal(timetable.firstWeekDate, 0)
  const imported = t.replaceFromProvider(current, JSON.stringify(timetable), 2026, 1, 'learning')
  assert.equal(imported.courses.length, 1)
  assert.equal(imported.courses[0].name, '操作系统')
  assert.equal(imported.termStart, '2026-09-07') // preserved!
  assert.equal(m.periodStart(1, imported), '08:00') // valid override applied
  assert.equal(m.periodStart(2, imported), '09:05') // missing period kept
  assert.equal(m.periodStart(3, imported), '10:10') // colliding period 3 skipped safely
  assert.equal(m.periodStart(7, imported), '14:00') // later valid period 7 still applied!
})

test('UI guards retain week-grid click handling, month calendar revision keys, and normal/deep-link agenda entry', () => {
  const week = readFileSync(new URL('ScheduleWeek.ets', schedRoot), 'utf8')
  const agenda = readFileSync(new URL('ScheduleAgenda.ets', schedRoot), 'utf8')
  const page = readFileSync(new URL('SchedulePage.ets', schedRoot), 'utf8')
  assert.match(week, /\.hitTestBehavior\(this\.arranging \? HitTestMode\.None : HitTestMode\.Default\)/)
  assert.doesNotMatch(week, /GestureMask\.IgnoreInternal/)
  assert.match(agenda, /this\.anchor\.slice\(0, 7\) \+ ':' \+ this\.book\.revision \+ ':' \+ row\.toString\(\)/)
  assert.match(page, /if \(mode === '日程'\)\s*\{\s*this\.today = todayISO\(\)\s*this\.goList\(this\.today\)/)
  assert.match(page, /private homeIntent\(\): void[\s\S]*this\.goList\(target\)/)
})
