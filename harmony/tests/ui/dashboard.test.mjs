// Behavior mirrors HomeSummaryTest + AgendaLogic; all classes are test-only fixtures.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'

const root = new URL('../../entry/src/main/', import.meta.url)
const homeUrl = new URL('ets/ui/HomeModel.ts', root)
const scheduleUrl = new URL('ets/features/schedule/ScheduleModel.ts', root)
const hook = registerHooks({
  resolve(specifier, ctx, next) {
    if (ctx.parentURL === homeUrl.href && specifier === '../features/schedule/ScheduleModel') {
      return { url: scheduleUrl.href, shortCircuit: true }
    }
    return next(specifier, ctx)
  }
})
const { Course, ScheduleData, applyChange, changeFor } = await import(scheduleUrl.href)
const { greeting, homeDate, homeDayTitle, homeDay, homeShortcutColumns } = await import(homeUrl.href)
hook.deregister()

function sample() {
  const data = new ScheduleData()
  data.termStart = '2026-09-07'
  data.termWeeks = 18
  data.nextId = 7
  return data
}
function lesson(id, name, day, first, last, weeks, place = '明理楼 A-201') {
  return Object.assign(new Course(), { id, name, day, first, last, weeks, place })
}
const at = (time, date = '2026-09-07') => Date.parse(date + 'T' + time + '+08:00')

test('pinned home copy distinguishes unsynced, syncing and a class-free day', () => {
  assert.equal(homeDayTitle(0, false, false), '暂未添加课表')
  assert.equal(homeDayTitle(0, false, true), '正在同步课表')
  assert.equal(homeDayTitle(0, true, true), '今天没有课')
  assert.equal(homeDayTitle(3, true, false), '今天有 3 堂课')
  const view = homeDay(sample(), at('08:00'))
  assert.equal(view.title, '暂未添加课表')
  assert.equal(view.current, undefined)
  assert.equal(view.next, undefined)
})

test('Home current class and next class coexist as separate route dates', () => {
  const data = sample()
  data.courses = [lesson(1, '高等数学（上）', 1, 1, 2, [1, 2]), lesson(2, '大学英语', 2, 3, 4, [1, 2])]
  const now = homeDay(data, at('08:10'))
  assert.equal(now.title, '今天有 1 堂课')
  assert.equal(now.date, '2026-09-07')
  assert.equal(now.current.name, '高等数学（上）')
  assert.equal(now.current.detail, '今天 · 08:10–09:50 · 明理楼 A-201')
  assert.equal(now.next.date, '2026-09-08')
  assert.equal(now.next.detail, '明天 · 10:10–11:50 · 明理楼 A-201')
  assert.equal(homeDay(data, at('09:50')).current, undefined)
})

test('start included, end excluded; an already-started course cannot be the next class', () => {
  const data = sample()
  data.courses = [lesson(1, 'A', 1, 1, 1, [1]), lesson(2, 'B', 1, 2, 2, [1], '')]
  assert.equal(homeDay(data, at('08:09:59')).next.name, 'A')
  const running = homeDay(data, at('08:10:00'))
  assert.equal(running.current.name, 'A')
  assert.equal(running.next.name, 'B')
  assert.equal(running.next.detail, '今天 · 09:05–09:50')
  const gap = homeDay(data, at('08:55:00'))
  assert.equal(gap.current, undefined)
  assert.equal(gap.next.name, 'B')
  const last = homeDay(data, at('09:05:00'))
  assert.equal(last.current.name, 'B')
  assert.equal(last.next, undefined)
})

test('actual next class scans the term beyond seven days; hidden courses do not count', () => {
  const data = sample()
  data.courses = [
    Object.assign(lesson(1, '隐藏', 1, 1, 1, [1, 2]), { hidden: true }),
    lesson(2, '正常课程', 2, 1, 1, [5])
  ]
  const view = homeDay(data, at('08:00'))
  assert.equal(view.title, '今天没有课')
  assert.equal(view.next.date, '2026-10-06')
  assert.equal(view.next.name, '正常课程')
  assert.match(view.next.detail, /^10月6日 ·/)
  assert.equal(homeDay(data, at('08:00', '2027-02-01')).next, undefined)
})

test('same slot uses pinned Compose ordering and actual marked exceptions', () => {
  const data = sample()
  data.courses = [lesson(1, 'Z', 1, 1, 2, [1]), lesson(2, 'A', 1, 1, 2, [1])]
  assert.equal(homeDay(data, at('08:00')).next.name, 'A')
  assert.equal(homeDay(data, at('08:15')).current.name, 'A')
  const change = changeFor(data.courses[1], 1)
  change.day = 2
  change.place = '新教室'
  const moved = applyChange(data, change)
  assert.equal(homeDay(moved, at('08:15')).current.name, 'Z')
  assert.equal(homeDay(moved, at('08:15')).next.detail, '明天 · 08:10–09:50 · 新教室')
})

test('source greeting/font breakpoints and week indicator are unchanged', () => {
  assert.equal(greeting(at('04:59')), '晚上好')
  assert.equal(greeting(at('05:00')), '早上好')
  assert.equal(greeting(at('11:00')), '中午好')
  assert.equal(greeting(at('14:00')), '下午好')
  assert.equal(greeting(at('18:00')), '晚上好')
  assert.equal(homeDate('2026-12-06', 7), '12月6日 · 周日 · 第 7 周')
  assert.equal(homeDate('2026-12-07', 0), '12月7日 · 周一')
  for (const [width, scale, expected] of [[281,1,1],[282,1,2],[500,1.5,1],[350,1.2,2],[295,1.2,1],[600,1.2,2]]) {
    assert.equal(homeShortcutColumns(width, scale), expected)
  }
})

test('home source keeps the original six shortcuts, no old preview flows, selected-date actions', () => {
  const ui = readFileSync(new URL('ets/ui/Dashboard.ets', root), 'utf8')
  assert.deepEqual([...ui.matchAll(/this\.shortcut\('([^']+)', '([^']+)'/g)].map(match => match[2]),
    ['成绩', '考试', '喝水', '洗衣', '电费', '学习通'])
  assert.match(ui, /this\.open\('agenda', this\.day\.date\)/)
  assert.match(ui, /this\.open\('agenda', this\.day\.next\.date\)/)
  assert.match(ui, /Text\('PU 口袋'\)/)
  assert.doesNotMatch(ui, /本机计时|扫码收藏|余电手记|暂时读不到课表|PocketPage|正在读取课表|看课表|看通知|常用工具|郑师校园助手/)
})

test('a term anchored midweek uses actual planner dates, not a civil weekday index', () => {
  const data = sample()
  data.termStart = '2026-09-09'
  data.courses = [lesson(1, '开学首日安排', 1, 1, 1, [1])]
  const view = homeDay(data, at('08:00', '2026-09-09'))
  assert.equal(view.title, '今天有 1 堂课')
  assert.equal(view.next.date, '2026-09-09')
  assert.equal(view.next.name, '开学首日安排')
  assert.equal(homeDate(view.date, view.week), '9月9日 · 周三 · 第 1 周')
})
