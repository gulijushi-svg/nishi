// Offline fixtures exercise SwiftUI HomeView behavior, not saved or live user data.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'

const root = new URL('../../entry/src/main/ets/', import.meta.url)
const model = new URL('ui/ios/IOSHomeModel.ts', root)
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === model.href && specifier.startsWith('../../features/schedule/')) {
      return { url: new URL(specifier + '.ts', model).href, shortCircuit: true }
    }
    if (context.parentURL === new URL('features/schedule/ScheduleParity.ts', root).href && specifier === './ScheduleModel') {
      return { url: new URL('features/schedule/ScheduleModel.ts', root).href, shortCircuit: true }
    }
    return next(specifier, context)
  }
})
const { Course, ScheduleData, applyChange, changeFor } = await import(new URL('features/schedule/ScheduleModel.ts', root))
const { makeIOSHome, iosCourseHues, iosDormLabel, iosShortDeadline } = await import(model)
hook.deregister()

function sample() {
  return Object.assign(new ScheduleData(), { termStart: '2026-09-07', termWeeks: 18, nextId: 8 })
}
function lesson(id, name, day, first, last, weeks, place = '明理楼 A-201') {
  return Object.assign(new Course(), { id, name, day, first, last, weeks, place })
}
const nowAt = (time, date = '2026-09-07') => Date.parse(date + 'T' + time + '+08:00')
const read = path => readFileSync(new URL(path, root), 'utf8')

test('home preserves course data while focus progresses, includes start and excludes end', () => {
  const data = sample()
  data.courses = [lesson(1, 'A', 1, 1, 1, [1]), lesson(2, 'B', 1, 2, 2, [1], '')]
  const early = makeIOSHome(data, nowAt('08:09:59'))
  assert.equal(early.focus.course.name, 'A')
  assert.equal(early.focus.active, false)
  assert.equal(early.focus.minutes, 1)
  assert.equal(early.focus.start, '08:10')
  const started = makeIOSHome(data, nowAt('08:10:00'))
  assert.equal(started.focus.active, true)
  assert.equal(started.focus.progress, 0)
  assert.equal(started.focus.minutes, 45)
  const progress = makeIOSHome(data, nowAt('08:40'))
  assert.equal(progress.focus.progress, 2/3)
  const end = makeIOSHome(data, nowAt('08:55'))
  assert.equal(end.focus.course.name, 'B')
  assert.equal(end.focus.minutes, 10)
  assert.equal(end.today.length, 2)
  assert.equal(makeIOSHome(data, nowAt('09:50')).focus, undefined)
})

test('tomorrow is a fallback, never an upcoming class from the remainder of the term', () => {
  const data = sample()
  data.courses = [lesson(1, '明天', 2, 3, 4, [1]), lesson(2, '下个月', 2, 1, 1, [5])]
  const view = makeIOSHome(data, nowAt('22:00'))
  assert.equal(view.focus, undefined)
  assert.equal(view.today.length, 0)
  assert.equal(view.tomorrow.course.name, '明天')
  assert.equal(view.tomorrow.start, '10:10')
  data.courses[0].hidden = true
  assert.equal(makeIOSHome(data, nowAt('22:00')).tomorrow, undefined)
  assert.equal(makeIOSHome(data, nowAt('22:00', '2027-02-01')).tomorrow, undefined)
})

test('no accounts or saved data cannot fabricate an imported class or a current teaching week', () => {
  const data = sample()
  let view = makeIOSHome(data, nowAt('08:00', '2026-09-06'))
  assert.match(view.term, /2026-2027学年 第1学期 · 尚未开学$/)
  assert.deepEqual(view.today, [])
  assert.equal(view.focus, undefined)
  assert.equal(view.tomorrow, undefined)
  view = makeIOSHome(data, nowAt('08:00', '2026-09-07'))
  assert.match(view.term, /第 1 周$/)
  assert.deepEqual(view.today, [])
  assert.equal(view.focus, undefined)
})

test('home uses configured periods, exceptions and midweek term anchors with actual ISO weekdays', () => {
  const data = sample()
  data.termStart = '2026-09-09' // Wednesday
  data.starts[0] = 8 * 60 + 5
  data.ends[0] = 8 * 60 + 42
  data.courses = [
    lesson(1, '开学首日', 3, 1, 1, [1]),
    lesson(2, '调课', 4, 3, 4, [1]),
    lesson(3, '跨周一课', 1, 1, 2, [1])
  ]
  const early = makeIOSHome(data, nowAt('08:04', '2026-09-09'))
  assert.equal(early.focus.course.name, '开学首日')
  assert.equal(early.focus.minutes, 1)
  assert.equal(early.focus.start, '08:05')
  assert.equal(early.focus.end, '08:42')
  // Monday 2026-09-14 is still week 1 (day offset 5 from Wed 2026-09-09) and uses ISO weekday 1.
  const nextMon = makeIOSHome(data, nowAt('08:00', '2026-09-14'))
  assert.match(nextMon.term, /第 1 周$/)
  assert.equal(nextMon.focus.course.name, '跨周一课')
  const change = changeFor(data.courses[1], 1)
  change.day = 5
  change.place = '新教室'
  const moved = applyChange(data, change)
  assert.equal(makeIOSHome(moved, nowAt('08:40', '2026-09-09')).tomorrow, undefined)
  assert.equal(makeIOSHome(moved, nowAt('08:40', '2026-09-10')).tomorrow.course.place, '新教室')
})

test('iOS palette owns stable hues, reuses only non-overlapping colors, and excludes hidden courses', () => {
  const records = [lesson(1, 'A', 1, 1, 1, [1]), lesson(2, 'B', 1, 1, 1, [1]), lesson(3, 'C', 1, 4, 5, [2])]
  records.push(Object.assign(lesson(4, 'D', 1, 1, 1, [1]), { hidden: true }))
  const colors = iosCourseHues(records)
  assert.equal(colors.get('A'), 0)
  assert.equal(colors.get('B'), 1)
  assert.equal(colors.get('C'), 0)
  assert.equal(colors.get('D'), undefined)
  assert.deepEqual(iosCourseHues(records.slice().reverse()), colors)
})

test('iOS copy formats only real room names and shows a China local task deadline', () => {
  assert.equal(iosDormLabel('东校区_12号楼_3层_301房间'), '12号楼 · 301')
  assert.equal(iosDormLabel('301房间'), '301室')
  assert.equal(iosDormLabel(''), '')
  assert.equal(iosShortDeadline(Date.parse('2026-09-07T16:05:00Z')), '9月8日 00:05')
})

test('the root dashboard reproduces original group headlines, real metric routes, and the real PU entry', () => {
  const ui = read('ui/Dashboard.ets')
  const shell = read('pages/Index.ets')
  assert.deepEqual([...ui.matchAll(/this\.metric\('([^']+)', '([^']+)'/g)].map(match => match.slice(1, 3)),
    [['learning','平均绩点'],['services','宿舍余电'],['notices','待办提醒']])
  for (const text of ['泥石','今日课程','动态与待办']) assert.ok(ui.includes(text), text)
  assert.match(ui, /this\.openCourse\(this\.homeDay\.focus\)/)
  assert.match(ui, /IOSCourseDetail\(/)
  assert.match(ui, /this\.open\('notices'\)/)
  assert.match(ui, /row\.unread && !row\.archived/)
  assert.match(ui, /!done\.has\(task\.key\)/)
  assert.match(shell, /index === 2 && this\.unreadStudy > 0/)
  assert.doesNotMatch(shell, /index === (0|1|3|4) && this\.unreadStudy/)
  const pocket = ui.slice(ui.indexOf('private pocket()'), ui.indexOf('private courseSheet()'))
  assert.match(pocket, /this\.open\('pocket'\)/)
  assert.match(pocket, /nishi_ios_arrow/)
  assert.doesNotMatch(pocket, /当前版本暂不可用/)
  assert.doesNotMatch(ui, /本机计时|扫码收藏|余电手记|常用工具|郑师校园助手|this\.shortcut\(/)
})
