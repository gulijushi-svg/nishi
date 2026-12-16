// Synthetic NextClassWidget.swift parity regressions for WidgetModel and TimetableCard.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { after, test } from 'node:test'

const root = new URL('../../entry/src/main/ets/', import.meta.url)
const storage = new Map()
globalThis.AppStorage = { get: key => storage.get(key), setOrCreate: (key, value) => storage.set(key, value) }

const hooks = registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === '@kit.AbilityKit') return { url: 'nishi-test:ability', shortCircuit: true }
    if (specifier.startsWith('.') && ctx.parentURL?.startsWith(root.href)) {
      const url = new URL(specifier + '.ts', ctx.parentURL)
      return { url: url.href, shortCircuit: true }
    }
    return next(specifier, ctx)
  },
  load(url, ctx, next) {
    if (url === 'nishi-test:ability') return { shortCircuit: true, format: 'module', source: 'export const Want = {}' }
    if (url.startsWith(root.href) && url.endsWith('.ets')) {
      return { shortCircuit: true, format: 'module', source: stripTypeScriptTypes(readFileSync(new URL(url), 'utf8')) }
    }
    return next(url, ctx)
  }
})
const m = await import(new URL('features/schedule/ScheduleModel.ts', root))
const { makeCard, failedCard } = await import(new URL('widget/WidgetModel.ts', root))
const { routeFormWant } = await import(new URL('widget/FormRoute.ets', root))
hooks.deregister()
after(() => { delete globalThis.AppStorage })

const at = (clock, day = '2026-09-07') => Date.parse(day + 'T' + clock + '+08:00')
function lesson(id, name, day, first, last, weeks, place = '明科楼713') {
  return Object.assign(new m.Course(), { id, name, day, first, last, weeks, place, teacher: '私密教师' })
}
function makeBook(termStart = '2026-09-07', termWeeks = 4, courses = []) {
  const b = new m.ScheduleData()
  b.termStart = termStart
  b.termWeeks = termWeeks
  b.courses = courses
  b.nextId = courses.length + 1
  return b
}

test('ongoing class and next upcoming class show exact week, weekday, period range, start/end times and single-period format', () => {
  const b = makeBook('2026-09-07', 16, [
    lesson(1, '高等数学', 1, 1, 2, [1, 2], '明理楼 A-102'),
    lesson(2, '形势与政策', 1, 5, 5, [1], '明理楼 C-101'),
    lesson(3, '数据结构', 1, 11, 13, [1], '明科楼 713')
  ])
  // Ongoing class 1 (08:10-09:50)
  const ongoing = makeCard(b, at('08:40'), true).data
  assert.equal(ongoing.state, '正在上课')
  assert.equal(ongoing.isInProgress, true)
  assert.equal(ongoing.week, 1)
  assert.equal(ongoing.weekdayLabel, '周一')
  assert.equal(ongoing.headerMeta, '第1周 周一')
  assert.equal(ongoing.title, '高等数学')
  assert.equal(ongoing.clock, '08:10')
  assert.equal(ongoing.endClock, '09:50')
  assert.equal(ongoing.timeRange, '08:10–09:50')
  assert.equal(ongoing.periodText, '第1–2节')
  assert.equal(ongoing.periodShort, '1-2')
  assert.equal(ongoing.rows[1].period, '5')
  assert.equal(ongoing.rows[1].timeRange, '12:20–13:05')

  // Long break (10:00) after class 1 ended at 09:50, before single-period class 2 at 12:20: MUST show upcoming class 2!
  const midBreak = makeCard(b, at('10:00'), true).data
  assert.equal(midBreak.state, '下一节')
  assert.equal(midBreak.isInProgress, false)
  assert.equal(midBreak.title, '形势与政策')
  assert.equal(midBreak.timeRange, '12:20–13:05')
  assert.equal(midBreak.periodText, '第5节')
  assert.equal(midBreak.periodShort, '5')
  assert.equal(midBreak.rows[0].status, 'past')
  assert.equal(midBreak.rows[1].status, 'highlight')
  assert.equal(midBreak.rows[2].status, 'upcoming')
})

test('when tomorrow has no classes, never label a class 2..7 days away as tomorrow', () => {
  // Only Monday (day=1) and Friday (day=5) have classes.
  const b = makeBook('2026-09-07', 4, [
    lesson(1, '周一课', 1, 1, 2, [1, 2]),
    lesson(2, '周五课', 5, 3, 4, [1, 2])
  ])
  // Monday night (2026-09-07 21:30): Tuesday has NO classes -> dayOver, NO "明天"/"明日"!
  const monNight = makeCard(b, at('21:30', '2026-09-07'), true).data
  assert.equal(monNight.state, '课程已结束')
  assert.equal(monNight.next, '')
  assert.doesNotMatch(JSON.stringify(monNight), /明天|明日|周五课/)

  // Tuesday midday (2026-09-08): Wednesday has NO classes -> idle, NO "明天"/"明日"!
  const tue = makeCard(b, at('11:00', '2026-09-08'), true).data
  assert.equal(tue.state, '今日无课')
  assert.equal(tue.title, '好好休息')
  assert.equal(tue.heading, '今日课程')
  assert.equal(tue.rows.length, 0)
  assert.doesNotMatch(JSON.stringify(tue), /明天|明日|周五课/)

  // Wednesday (2026-09-09): Thursday has NO classes (Friday is +2 days) -> NO "明天"/"明日"!
  const wed = makeCard(b, at('15:00', '2026-09-09'), true).data
  assert.equal(wed.state, '今日无课')
  assert.equal(wed.next, '')
  assert.doesNotMatch(JSON.stringify(wed), /明天|明日|周五课/)

  // Thursday (2026-09-10): Friday IS tomorrow (+1 day) -> MUST show Friday class as "明日"!
  const thu = makeCard(b, at('15:00', '2026-09-10'), true).data
  assert.equal(thu.state, '明日')
  assert.equal(thu.kind, 'tomorrow')
  assert.equal(thu.title, '周五课')
  assert.equal(thu.timeRange, '10:10–11:50')
  assert.equal(thu.periodText, '第3–4节')
  assert.equal(thu.heading, '明日课程')
  assert.equal(thu.rows.length, 1)

  // Friday night (2026-09-11 21:00): Saturday has NO classes -> dayOver with Friday's finished row, NO "明天"!
  const friNight = makeCard(b, at('21:00', '2026-09-11'), true).data
  assert.equal(friNight.state, '课程已结束')
  assert.equal(friNight.next, '')
  assert.equal(friNight.rows.length, 1)
  assert.equal(friNight.rows[0].status, 'past')
  assert.doesNotMatch(JSON.stringify(friNight), /明天|明日|周一课/)
})

test('widget respects non-Monday anchors, cross-year UTC/Shanghai boundaries, overrides, and odd/even weeks', () => {
  // Term starts Friday 2027-01-01; odd-week Monday class and even-week Tuesday class.
  let b = makeBook('2027-01-01', 4, [
    lesson(1, '单周周一', 1, 1, 2, [1, 3]),
    lesson(2, '双周周二', 2, 3, 4, [2, 4])
  ])
  // UTC 2027-01-03T16:00:00Z === Shanghai 2027-01-04 00:00:00+08:00 (Monday of teaching week 1!).
  const monStart = makeCard(b, Date.parse('2027-01-03T16:00:00Z'), true).data
  assert.equal(monStart.week, 1)
  assert.equal(monStart.weekdayLabel, '周一')
  assert.equal(monStart.title, '单周周一')
  // One millisecond earlier is Sunday 2027-01-03 23:59:59.999+08:00 -> tomorrow IS Monday 2027-01-04!
  const sunEve = makeCard(b, Date.parse('2027-01-03T15:59:59.999Z'), true).data
  assert.equal(sunEve.week, 1)
  assert.equal(sunEve.weekdayLabel, '周日')
  assert.equal(sunEve.state, '明日')
  assert.equal(sunEve.title, '单周周一')

  // Monday 2027-01-11 is week 2 (even): 单周周一 is absent, tomorrow Tuesday 2027-01-12 has 双周周二!
  const w2Mon = makeCard(b, at('09:00', '2027-01-11'), true).data
  assert.equal(w2Mon.week, 2)
  assert.equal(w2Mon.state, '明日')
  assert.equal(w2Mon.title, '双周周二')
  assert.equal(w2Mon.timeRange, '10:10–11:50')

  // Move 双周周二 (week 2) to Wednesday 2027-01-13 (which is STILL week 2: 2027-01-08..2027-01-14) with custom room.
  const move = Object.assign(m.changeFor(b.courses[1], 2), { targetWeek: 2, day: 3, first: 7, last: 8, place: '新实验楼202' })
  b = m.applyChange(b, move)
  // Now Monday 2027-01-11 has NO tomorrow class on Tuesday!
  const afterMoveMon = makeCard(b, at('09:00', '2027-01-11'), true).data
  assert.equal(afterMoveMon.state, '今日无课')
  assert.equal(afterMoveMon.next, '')
  assert.doesNotMatch(JSON.stringify(afterMoveMon), /明天|明日/)
  // Tuesday 2027-01-12 sees the moved Wednesday class as tomorrow!
  const afterMoveTue = makeCard(b, at('15:00', '2027-01-12'), true).data
  assert.equal(afterMoveTue.state, '明日')
  assert.equal(afterMoveTue.title, '双周周二')
  assert.equal(afterMoveTue.detail, '新实验202')
  assert.equal(afterMoveTue.timeRange, '14:10–15:50')
  assert.equal(afterMoveTue.periodText, '第7–8节')
})

test('TimetableCard renders week header, time range, period text, and preserves schedule deep-link routing', () => {
  const card = readFileSync(new URL('widget/TimetableCard.ets', root), 'utf8')
  for (const prop of ["@LocalStorageProp('headerMeta')", "@LocalStorageProp('timeRange')", "@LocalStorageProp('periodText')"]) {
    assert.ok(card.includes(prop), prop)
  }
  assert.match(card, /this\.scheduleLine\(\)/)
  assert.match(card, /postCardAction\(this,\s*\{\s*action:\s*'router',\s*abilityName:\s*'EntryAbility',\s*params:\s*\{\s*nishiRoute:\s*'schedule'\s*\}\s*\}\)/)
  assert.doesNotMatch(card, /private number\(value: string/)
  // Verify card tap deep-link routes to schedule without leaking anything else.
  storage.clear()
  routeFormWant({ parameters: { params: JSON.stringify({ nishiRoute: 'schedule' }) } })
  assert.equal(storage.get('nishiLaunchRoute'), 'schedule')
  assert.equal(failedCard(at('08:00'), true).data.weekdayLabel, '周一')
})
