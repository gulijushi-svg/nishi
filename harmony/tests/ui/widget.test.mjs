// Exercise the actual Form Kit projection + provider. SDK calls are local doubles;
// this suite cannot verify system scheduling, rendering or real host callbacks.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { after, beforeEach, test } from 'node:test'

const root = new URL('../../entry/src/main/ets/', import.meta.url)
const context = { filesDir: '/private' }
const file = context.filesDir + '/nishi-schedule-v1.json'
const files = new Map()
const pushed = []
const hints = []
const faults = new Map()
const realNow = Date.now
const at = (clock, day = '2026-09-07') => Date.parse(day + 'T' + clock + '+08:00')
Date.now = () => at('08:05')
const api = {
  fileIo: {
    OpenMode: { CREATE: 1, WRITE_ONLY: 2, TRUNC: 4 },
    accessSync: path => files.has(path),
    readTextSync: path => {
      if (!files.has(path)) throw { code: 13900002 }
      return files.get(path)
    },
    openSync: path => ({ fd: path }),
    writeSync(path, value) {
      const saved = value
      files.set(path, saved)
      return Buffer.byteLength(saved)
    },
    fsyncSync() {},
    closeSync() {},
    renameSync(source, path) {
      files.set(path, files.get(source))
      files.delete(source)
    },
    unlinkSync: path => files.delete(path),
    async listFile(path) { return [...files.keys()].map(key => key.slice(path.length + 1)) },
    async access(path) { return files.has(path) },
    async readText(path) { return files.get(path) }
  },
  formProvider: {
    async updateForm(id, data) {
      if (faults.has(id)) throw { code: faults.get(id) }
      pushed.push({ id, data })
    },
    async setFormNextRefreshTime(id, minutes) { hints.push({ id, minutes }) }
  },
  formBindingData: { createFormBindingData: value => structuredClone(value) },
  FormExtensionAbility: class { context = context },
  formInfo: {
    FormParam: { IDENTITY_KEY: 'id', DIMENSION_KEY: 'dimension' },
    FormDimension: { Dimension_2_4: 3 },
    FormState: { READY: 1 }
  }
}
globalThis.nishiWidgetApi = api
const hooks = registerHooks({
  resolve(specifier, ctx, next) {
    if (['@kit.FormKit', '@kit.CoreFileKit', '@kit.AbilityKit', '@kit.BasicServicesKit'].includes(specifier)) {
      return { url: 'nishi-test:widget', shortCircuit: true }
    }
    if (specifier.startsWith('.') && ctx.parentURL?.startsWith(root.href)) {
      for (const ext of ['.ets', '.ts']) {
        const url = new URL(specifier + ext, ctx.parentURL)
        if (url.href.startsWith(root.href) && existsSync(url)) return { url: url.href, shortCircuit: true }
      }
    }
    return next(specifier, ctx)
  },
  load(url, ctx, next) {
    if (url === 'nishi-test:widget') return {
      shortCircuit: true, format: 'module',
      source: 'export const { fileIo, formProvider, formBindingData, formInfo, FormExtensionAbility } = globalThis.nishiWidgetApi; export const common = {}, BusinessError = Error, Want = {}'
    }
    if (!url.startsWith(root.href) || !/\.e?ts$/.test(url)) return next(url, ctx)
    const text = readFileSync(new URL(url), 'utf8')
    const erased = Array.from(text.matchAll(/^export interface (\w+)\b/gm), match => 'export const ' + match[1] + ' = undefined')
    return { shortCircuit: true, format: 'module', source: [stripTypeScriptTypes(text), ...erased].join('\n') }
  }
})
const schedule = await import(new URL('features/schedule/ScheduleModel.ts', root))
const { makeCard, failedCard, formIdentifier } = await import(new URL('widget/WidgetModel.ts', root))
const { localDestination, isRefreshRequest, noteIdFromRoute } = await import(new URL('widget/LaunchModel.ts', root))
const store = await import(new URL('widget/WidgetStore.ets', root))
const { setDemoSchedule } = await import(new URL('features/schedule/ScheduleStore.ets', root))
const { default: EntryFormAbility } = await import(new URL('entryformability/EntryFormAbility.ets', root))
hooks.deregister()
after(() => { Date.now = realNow; delete globalThis.nishiWidgetApi })

function course(id, name, first, last, place = '明科楼1309') {
  return Object.assign(new schedule.Course(), { id, name, first, last, place, weeks: [1, 2], teacher: '教师姓名' })
}
function book() {
  const result = new schedule.ScheduleData()
  result.termStart = '2026-09-07'
  result.termWeeks = 2
  result.nextId = 6
  result.courses = [
    course(1, '数字图像处理', 1, 2),
    course(2, '大学英语', 3, 4, '第3教学楼301'),
    course(3, '体育', 7, 8, '体育馆'),
    course(4, '高等数学', 11, 12),
    Object.assign(course(5, '隐藏课程', 1, 2), { hidden: true })
  ]
  return result
}
beforeEach(() => {
  files.clear()
  files.set(file, JSON.stringify(book()))
  faults.clear()
  hints.length = pushed.length = 0
})


test('iOS NextClassWidget parity: countdown, active class, next-upcoming across long gap, day over and missing timetable', () => {
  const soon = makeCard(book(), at('08:09'), true)
  assert.equal(soon.data.state, '即将上课')
  assert.equal(soon.data.week, 1)
  assert.equal(soon.data.weekdayLabel, '周一')
  assert.equal(soon.data.headerMeta, '第1周 周一')
  assert.equal(soon.data.countdown, '01')
  assert.equal(soon.data.clock, '08:10')
  assert.equal(soon.data.endClock, '09:50')
  assert.equal(soon.data.timeRange, '08:10–09:50')
  assert.equal(soon.data.periodText, '第1–2节')
  assert.equal(soon.data.periodShort, '1-2')
  assert.equal(soon.data.detail, '明科1309')
  assert.equal(soon.data.deadline, at('08:10'))
  assert.equal(soon.data.heading, '今日课程')
  assert.equal(soon.data.rows.length, 4)
  assert.equal(soon.data.rows[1].room, '3教301')
  assert.equal(soon.data.rows[1].period, '3-4')
  assert.equal(soon.data.rows[0].status, 'highlight')
  assert.equal(soon.refreshMinutes, 5)
  const active = makeCard(book(), at('08:20'), false).data
  assert.equal(active.state, '正在上课')
  assert.equal(active.isInProgress, true)
  assert.equal(active.remaining, '90')
  assert.equal(active.timeRange, '08:10–09:50')
  assert.equal(active.periodText, '第1–2节')
  assert.deepEqual(active.rows, [])
  assert.equal(active.detail, '明科1309')
  // Long midday gap while today still has classes: show next upcoming class, never finished class.
  const upcoming = makeCard(book(), at('12:00'), true).data
  assert.equal(upcoming.state, '下一节')
  assert.equal(upcoming.kind, 'countdown')
  assert.equal(upcoming.title, '体育')
  assert.equal(upcoming.detail, '体育馆')
  assert.equal(upcoming.clock, '14:10')
  assert.equal(upcoming.timeRange, '14:10–15:50')
  assert.equal(upcoming.periodText, '第7–8节')
  assert.equal(upcoming.rows[0].status, 'past')
  assert.equal(upcoming.rows[1].status, 'past')
  assert.equal(upcoming.rows[2].status, 'highlight')
  const done = makeCard(book(), at('20:11'), true).data
  assert.equal(done.title, '今天课程已结束')
  assert.equal(done.next, '')
  assert.ok(done.rows.every(row => row.status === 'past'))
  assert.equal(failedCard(at('08:00'), false).data.title, '打开 App 同步课表')
  assert.doesNotMatch(JSON.stringify(soon), /隐藏课程|教师姓名/)
})

test('Tomorrow fallback only shows genuine tomorrow classes; free days never label later days as tomorrow', () => {
  const before = makeCard(book(), at('23:55', '2026-09-06'), true)
  assert.equal(before.data.state, '明日')
  assert.equal(before.data.kind, 'tomorrow')
  assert.equal(before.data.title, '数字图像处理')
  assert.equal(before.data.timeRange, '08:10–09:50')
  assert.equal(before.data.periodText, '第1–2节')
  assert.equal(before.data.heading, '明日课程')
  assert.match(before.data.next, /^明天 08:10/)
  assert.equal(before.refreshMinutes, 5)
  // Tuesday 2026-09-08: tomorrow Wednesday has NO classes (next class is Monday 2026-09-14).
  const free = makeCard(book(), at('11:00', '2026-09-08'), true)
  assert.equal(free.data.state, '今日无课')
  assert.equal(free.data.title, '好好休息')
  assert.equal(free.data.heading, '今日课程')
  assert.equal(free.data.next, '')
  assert.equal(free.data.rows.length, 0)
  assert.doesNotMatch(JSON.stringify(free.data), /明天|明日/)
  const after = makeCard(book(), at('08:00', '2026-09-21'), true)
  assert.equal(after.data.title, '假期中')
  assert.equal(after.data.next, '')
  assert.equal(after.data.rows.length, 0)
})

test('A midweek term anchor uses 7-day week counting and actual ISO weekday for today and tomorrow', () => {
  const b = schedule.setTerm(book(), '2026-09-09', 2)
  b.courses.push(Object.assign(course(6, '周三实验', 1, 2, '明科楼713'), { day: 3 }))
  b.nextId = 7
  const wed = at('08:00', '2026-09-09')
  const today = makeCard(b, wed, true).data
  assert.equal(today.title, '周三实验')
  assert.equal(today.title, schedule.summarize(b, wed).title)
  assert.equal(today.week, 1)
  assert.equal(today.weekdayLabel, '周三')
  assert.equal(today.count, 1)
  assert.equal(today.timeRange, '08:10–09:50')
  const eve = makeCard(b, at('20:00', '2026-09-08'), true).data
  assert.equal(eve.state, '明日')
  assert.equal(eve.title, '周三实验')
  assert.match(eve.next, /^明天 08:10/)
  // Thursday 2026-09-10: Friday has NO classes -> never label Monday 2026-09-14 as tomorrow.
  const thu = makeCard(b, at('20:00', '2026-09-10'), true).data
  assert.equal(thu.state, '今日无课')
  assert.equal(thu.next, '')
  // Monday 2026-09-14 is still teaching week 1 (offset 5 < 7) and ISO Monday (day = 1).
  const mon = makeCard(b, at('08:00', '2026-09-14'), true).data
  assert.equal(mon.week, 1)
  assert.equal(mon.weekdayLabel, '周一')
  assert.equal(mon.title, '数字图像处理')
  assert.equal(mon.count, 4)
})

test('Edited periods, moved and cancelled occurrences use source timetable computations', () => {
  const initial = book()
  initial.starts[0] = 475
  const moved = schedule.changeFor(initial.courses[0], 1)
  moved.day = 2
  moved.place = '新教室'
  const shifted = schedule.applyChange(initial, moved)
  assert.equal(makeCard(shifted, at('08:10'), true).data.title, '大学英语')
  const tuesday = makeCard(shifted, at('08:10', '2026-09-08'), true)
  assert.equal(tuesday.data.clock, '07:55')
  assert.equal(tuesday.data.timeRange, '07:55–09:50')
  assert.equal(tuesday.data.periodText, '第1–2节')
  assert.equal(tuesday.data.detail, '新教室')
  moved.cancelled = true
  const cancelled = schedule.applyChange(shifted, moved)
  const free = makeCard(cancelled, at('08:10', '2026-09-08'), true).data
  assert.equal(free.state, '今日无课')
  assert.equal(free.title, '好好休息')
  assert.equal(free.next, '')
})

test('A queued widget refresh only publishes the real snapshot while the foreground app is in demo mode', async () => {
  const extension = new EntryFormAbility()
  extension.onAddForm({ parameters: { id: '57', dimension: 3 } })
  setDemoSchedule(true)
  try {
    const result = await store.refreshCards(context)
    assert.equal(result.updated, 1)
    assert.equal(pushed.at(-1).data.title, '数字图像处理')
    assert.doesNotMatch(JSON.stringify(pushed.at(-1)), /高等数学（上）|数据结构/)
  } finally {
    setDemoSchedule(false)
  }
})

test('Independent providers update and restore the matching shape and remove stale registrations', async () => {
  const extension = new EntryFormAbility()
  const id = '1234567890123456789'
  const first = extension.onAddForm({ parameters: { id, dimension: 3 } })
  assert.equal(first.wide, true)
  assert.equal(first.detail, '明科1309')
  assert.deepEqual(hints[0], { id, minutes: 5 })
  assert.equal(extension.onAddForm({ parameters: { id: '7', dimension: 2 } }).wide, false)
  assert.equal((await store.refreshCards(context)).updated, 2)
  assert.deepEqual(pushed.map(row => row.data.wide), [true, false])
  extension.onRemoveForm('7')
  assert.equal((await store.refreshCards(context)).updated, 1)
  extension.onRemoveForm(id)
  assert.equal((await store.refreshCards(context)).updated, 0)
})

test('A broken timetable does not retain old payloads; transient form errors are retriable', async () => {
  store.addCard(context, '11', false)
  store.addCard(context, '12', true)
  faults.set('11', 16501001)
  faults.set('12', 16500050)
  assert.equal((await store.refreshCards(context)).failed, 2)
  faults.clear()
  files.set(file, 'broken')
  assert.equal((await store.refreshCards(context)).updated, 1)
  assert.equal(pushed[0].id, '12')
  assert.doesNotMatch(JSON.stringify(pushed[0].data), /数字图像处理|明科/)
})

test('The system receives only real, bounded form IDs and known local routing', () => {
  assert.equal(formIdentifier('1234567890123456789'), '1234567890123456789')
  assert.equal(formIdentifier('9223372036854775807'), '9223372036854775807')
  for (const value of ['9223372036854775808', '0', '7/8', '1.pending', '.', '', -2, {}, undefined, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(formIdentifier(value), '')
  }
  assert.equal(localDestination(undefined, 'schedule'), 'schedule')
  assert.equal(localDestination(undefined, 'study', 42), 'courseNote:42')
  assert.equal(noteIdFromRoute(localDestination(undefined, 'study', 42)), 42)
  for (const invalid of ['42', -42, null, 1.2, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(localDestination(undefined, 'study', invalid), 'schedule')
  }
  for (const invalid of ['courseNote:42abc', 'courseNote:0', 'courseNote:042', 'courseNote:9007199254740992']) {
    assert.equal(noteIdFromRoute(invalid), 0)
  }
  assert.equal(localDestination('{"nishiRoute":"schedule"}', undefined), 'schedule')
  for (const invalid of ['null', 'not-json', '{"nishiRoute":"study"}', '{"nishiRoute":"tasks"}', 'x'.repeat(1025), '[]']) {
    assert.equal(localDestination(invalid, 'https://example.invalid'), '')
    assert.equal(isRefreshRequest(invalid), false)
  }
})

test('Form Kit surfaces the two names/order/sizes of the Android 1.3.2 course widgets', () => {
  const config = JSON.parse(readFileSync(new URL('../resources/base/profile/form_config.json', root), 'utf8'))
  const names = JSON.parse(readFileSync(new URL('../resources/base/element/nishi_widget.json', root), 'utf8'))
  const labels = new Map(names.string.map(({ name, value }) => [name, value]))
  assert.deepEqual(config.forms.map(form => form.supportDimensions), [['2*2'], ['2*4']])
  assert.deepEqual(config.forms.map(form => labels.get(form.displayName.slice(8))), ['下一节课', '下一节课 · 今日概览'])
  const ui = readFileSync(new URL('widget/TimetableCard.ets', root), 'utf8')
  assert.doesNotMatch(ui, /刷新课表|桌面显示内容/)
})
