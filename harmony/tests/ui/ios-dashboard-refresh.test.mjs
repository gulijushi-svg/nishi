// Synthetic tests for Dashboard.ets ArkUI V1 reactivity, clock/date refresh, and click target freshness.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import test from 'node:test'
import { compileFunction } from 'node:vm'

const root = new URL('../../entry/src/main/ets/', import.meta.url)
const modelUrl = new URL('ui/ios/IOSHomeModel.ts', root)
const learningUrl = new URL('features/study/LearningParser.ets', root)
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === modelUrl.href && specifier.startsWith('../../features/schedule/')) {
      return { url: new URL(specifier + '.ts', modelUrl).href, shortCircuit: true }
    }
    if (context.parentURL === new URL('features/schedule/ScheduleParity.ts', root).href && specifier === './ScheduleModel') {
      return { url: new URL('features/schedule/ScheduleModel.ts', root).href, shortCircuit: true }
    }
    if (context.parentURL === learningUrl.href && specifier === './AcademicData') {
      return { url: new URL('features/study/AcademicData.ets', root).href, shortCircuit: true }
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (url.endsWith('.ets')) {
      let raw = readFileSync(fileURLToPath(url), 'utf8')
      if (url.endsWith('LearningParser.ets')) raw = raw.replace('AcademicRecord, SchoolFields,', 'AcademicRecord,')
      return {
        format: 'module',
        shortCircuit: true,
        source: stripTypeScriptTypes(raw)
      }
    }
    return next(url, context)
  }
})
const { Course, ScheduleData, applyChange, changeFor, copyCourse, initialSchedule, todayISO } =
  await import(new URL('features/schedule/ScheduleModel.ts', root))
const { IOSHomeCourse, IOSHomeDay, makeIOSHome } = await import(modelUrl)
const { AcademicRecord } = await import(new URL('features/study/AcademicData.ets', root))
const { coursework, courseChanges } = await import(learningUrl)
hook.deregister()

const dashboardSource = readFileSync(new URL('ui/Dashboard.ets', root), 'utf8').replaceAll('\r\n', '\n')

function extractMethods(source, startMarker, endMarker) {
  const i = source.indexOf(startMarker)
  const j = source.indexOf(endMarker, i + startMarker.length)
  assert.ok(i >= 0 && j > i, `failed to slice ${startMarker} .. ${endMarker}`)
  return source.slice(i, j)
}

function buildDashboardHarness(deps = {}) {
  const logicPart =
    extractMethods(dashboardSource, '  private clearClock(): void {', '  private async hideCourse(') + '\n' +
    extractMethods(dashboardSource, '  private stacked(): boolean {', '  @Builder\n  private focusMetadata()')

  class AcademicBook { constructor() { this.sets = []; this.doneTaskKeys = [] } }
  class AcademicData { constructor() { this.rows = []; this.kind = '' } }

  const env = {
    todayISO,
    makeIOSHome,
    IOSHomeDay,
    IOSHomeCourse,
    Course,
    ScheduleData,
    copyCourse,
    initialSchedule,
    AcademicBook,
    AcademicData,
    DEMO_OWNER: 'offline-demo',
    readSchedule: deps.readSchedule ?? (async () => initialSchedule()),
    readAcademics: deps.readAcademics ?? (async () => new AcademicBook()),
    academicTotals: () => ({ gpa: '3.50' }),
    coursework,
    courseChanges,
    AppStorage: {
      map: new Map(),
      setOrCreate(k, v) { this.map.set(k, v) },
      get(k) { return this.map.get(k) }
    },
    setTimeout: deps.setTimeout ?? (() => 99),
    clearTimeout: deps.clearTimeout ?? (() => {})
  }
  const instance = compileFunction(
    stripTypeScriptTypes('class DashboardTestHost {\n' + logicPart + '\n}\n') + '\nreturn new DashboardTestHost()',
    Object.keys(env)
  )(...Object.values(env))

  const pendingCounts = []
  Object.assign(instance, {
    visible: true,
    active: true,
    demo: false,
    demoCleared: false,
    textScale: 1,
    viewWidth: 400,
    scheduleRevision: 0,
    academicRevision: 0,
    realTeachingIdentity: 'owner-t',
    realNoticeIdentity: 'owner-n',
    homeDay: new IOSHomeDay(),
    book: initialSchedule(),
    scheduleError: false,
    clockKey: '',
    lastDayKey: '',
    gpa: '--',
    gradeTerm: '暂无成绩',
    tasks: [],
    noticeRows: [],
    doneTaskKeys: [],
    change: undefined,
    opened: false,
    selected: new Course(),
    detailBusy: false,
    detailError: '',
    scheduleTicket: 0,
    academicTicket: 0,
    clock: -1,
    notesEditing: false,
    getUIContext: () => ({ getHostContext: () => ({}) }),
    onPending: n => pendingCounts.push(n),
    onUnread: () => {},
    pendingCounts
  })
  return instance
}

function makeBook() {
  const b = Object.assign(new ScheduleData(), { termStart: '2026-09-07', termWeeks: 18, revision: 1, nextId: 5 })
  const mon1 = Object.assign(new Course(), {
    id: 1, name: '数据结构', teacher: '张老师', place: '明理楼 101', day: 1, first: 1, last: 1, weeks: [1]
  })
  const mon2 = Object.assign(new Course(), {
    id: 2, name: '高等数学', teacher: '李老师', place: '博学楼 202', day: 1, first: 2, last: 2, weeks: [1]
  })
  const tue1 = Object.assign(new Course(), {
    id: 3, name: '大学英语', teacher: '王老师', place: '外语楼 305', day: 2, first: 1, last: 2, weeks: [1]
  })
  b.courses = [mon1, mon2, tue1]
  return b
}

function makeWorkNotice(key, title, deadlineStr) {
  const row = new AcademicRecord()
  row.key = key
  row.group = 'work:id:' + key
  row.taskKind = 'work'
  row.title = title
  row.course = '数据结构'
  row.detail = '作业名称：' + title + '\n截止时间：' + deadlineStr
  row.publishedAt = Date.parse('2026-09-06T08:00:00+08:00')
  row.archived = false
  return row
}

const chinaMs = iso => Date.parse(iso + '+08:00')

test('Dashboard applyClockTick refreshes countdown, class status, midnight date rollover, and task urgency/expiry', () => {
  const host = buildDashboardHarness()
  host.book = makeBook()
  host.noticeRows = [makeWorkNotice('hw1', '链表实验', '2026-09-08 09:00:00')]

  // Before first class: 08:05 CST -> 5 min until class; deadline is >24h away -> 开放中
  host.applyClockTick(chinaMs('2026-09-07T08:05:00'))
  assert.equal(host.lastDayKey, '2026-09-07')
  assert.equal(host.homeDay.focus.course.name, '数据结构')
  assert.equal(host.homeDay.focus.active, false)
  assert.equal(host.homeDay.focus.minutes, 5)
  assert.equal(host.tasks.length, 1)
  assert.equal(host.tasks[0].status, '开放中')
  const openKey = host.taskPreviewKey(host.tasks[0], 0)

  // Minute tick into class start: 08:10 CST -> in-class, 45 min left
  host.applyClockTick(chinaMs('2026-09-07T08:10:00'))
  assert.equal(host.homeDay.focus.active, true)
  assert.equal(host.homeDay.focus.minutes, 45)
  assert.equal(host.homeDay.focus.progress, 0)

  // Tick into 24h urgent window (09:05 CST on Sep 7, deadline Sep 8 09:00): status flips to 24 小时内截止
  host.applyClockTick(chinaMs('2026-09-07T09:05:00'))
  assert.equal(host.homeDay.focus.course.name, '高等数学')
  assert.equal(host.homeDay.focus.active, true)
  assert.equal(host.tasks.length, 1)
  assert.equal(host.tasks[0].status, '24 小时内截止')
  assert.notEqual(host.taskPreviewKey(host.tasks[0], 0), openKey)

  // Midnight rollover in China civil time (works identically under UTC and Asia/Shanghai)
  host.applyClockTick(chinaMs('2026-09-08T00:00:00'))
  assert.equal(host.lastDayKey, '2026-09-08')
  assert.equal(host.homeDay.today.length, 1)
  assert.equal(host.homeDay.today[0].course.name, '大学英语')
  assert.equal(host.homeDay.focus.course.name, '大学英语')
  assert.equal(host.tasks.length, 1)

  // After task deadline passes (09:01 CST): overdue task drops from pending list and notifies onPending(0)
  host.applyClockTick(chinaMs('2026-09-08T09:01:00'))
  assert.equal(host.tasks.length, 0)
  assert.equal(host.pendingCounts.at(-1), 0)
})

test('Dashboard course click always targets latest revised or projected course, never a stale closure', () => {
  const host = buildDashboardHarness()
  const book = makeBook()
  host.book = book
  host.applyClockTick(chinaMs('2026-09-07T08:00:00'))
  const oldKey = host.todayCourseKey(host.homeDay.today[0], 0)

  // Simulate editing classroom and teacher in schedule revision 2
  const revised = makeBook()
  revised.revision = 2
  revised.courses[0].place = '新实验楼 509'
  revised.courses[0].teacher = '陈教授'
  host.book = revised
  host.scheduleRevision = 2
  host.applyClockTick(chinaMs('2026-09-07T08:00:00'))

  const newKey = host.todayCourseKey(host.homeDay.today[0], 0)
  assert.notEqual(newKey, oldKey, 'ForEach key must change when place/teacher/revision change')

  // Clicking row 0 opens the updated course, not a stale copy
  host.openTodayCourse(0, 1)
  assert.equal(host.opened, true)
  assert.equal(host.selected.place, '新实验楼 509')
  assert.equal(host.selected.teacher, '陈教授')

  // Even while detail is open, an external book revision syncs selected course
  revised.courses[0].place = '逸夫楼 808'
  host.syncSelectedCourse()
  assert.equal(host.selected.place, '逸夫楼 808')

  // Projected schedule change (negative id) opens the adjusted occurrence
  const change = changeFor(revised.courses[2], 1)
  change.day = 1
  change.first = 5
  change.last = 6
  change.place = '调课教室 B-402'
  host.book = applyChange(revised, change)
  host.applyClockTick(chinaMs('2026-09-07T08:00:00'))
  const projectedIdx = host.homeDay.today.findIndex(item => item.course.id < 0)
  assert.ok(projectedIdx >= 0)
  host.openTodayCourse(projectedIdx, host.homeDay.today[projectedIdx].course.id)
  assert.equal(host.selected.place, '调课教室 B-402')
  assert.equal(host.selected.first, 5)
})

test('Dashboard demo toggle closes course sheet, clears stale data, and refreshes schedule and academics', async () => {
  let scheduleReads = 0
  let academicReads = 0
  const host = buildDashboardHarness({
    readSchedule: async () => { scheduleReads++; return makeBook() },
    readAcademics: async () => { academicReads++; return { sets: [], doneTaskKeys: [] } }
  })
  host.opened = true
  host.gpa = '3.95'
  host.tasks = [{ key: 'old' }]
  host.demo = true
  host.demoChanged()
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(host.opened, false)
  assert.equal(host.gpa, '--')
  assert.equal(host.tasks.length, 0)
  assert.ok(scheduleReads >= 1)
  assert.ok(academicReads >= 2)
})

test('Dashboard.ets avoids ArkUI V1 pass-by-value dynamic @Builder bugs and preserves flat bottom tab spacing', () => {
  for (const staleBuilder of ['private metadata(value:', 'private classStatus(value:', 'private classTime(value:',
    'private courseText(value:', 'private period(value:', 'private taskPreview(value:', 'private taskStatus(value:']) {
    assert.equal(dashboardSource.includes(staleBuilder), false, 'stale pass-by-value builder still present: ' + staleBuilder)
  }
  assert.match(dashboardSource, /@StorageProp\('nishiDemoMode'\) @Watch\('demoChanged'\)/)
  assert.match(dashboardSource, /@StorageProp\('nishiDemoCacheCleared'\) @Watch\('demoCacheChanged'\)/)
  assert.match(dashboardSource, /private focusClassStatus\(\)/)
  assert.match(dashboardSource, /private focusClassTime\(\)/)
  assert.match(dashboardSource, /private focusMetadata\(\)/)
  assert.match(dashboardSource, /this\.openTodayCourse\(index, value\.course\.id\)/)
  assert.match(dashboardSource, /this\.todayCourseKey\(value, index\)/)
  assert.match(dashboardSource, /this\.taskPreviewKey\(value, index\)/)
  assert.match(dashboardSource, /this\.tasks\.length > 0 \? '学习通待办' : '暂无待办'/)
  // Preserve shared 49vp bottom tab bar layout (no duplicate bottom padding added to Dashboard).
  assert.match(dashboardSource, /\.padding\(\{ left: 16, right: 16, top: 48, bottom: 16 \}\)/)
})
