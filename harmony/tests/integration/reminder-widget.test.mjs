// Exercise cross-feature handoffs with a synthetic calendar and an in-memory reminder ledger only.
import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { root, useHostKits } from './host-kits.mjs'

const now = Date.parse('2026-09-07T07:50:00+08:00')
const context = { filesDir: '/private', applicationInfo: { name: 'test.nishi' } }
const storage = new Map(), ledger = new Map()
let book, notifications, nextId, prompts
globalThis.AppStorage = { setOrCreate: (key, value) => storage.set(key, value) }
const hooks = useHostKits({
  '@kit.AbilityKit': { common: {}, Want: {} },
  '@kit.BasicServicesKit': { BusinessError: Error },
  '@kit.CoreFileKit': { fileIo: {
    async access() { return true },
    async readText() { return JSON.stringify(book) },
    accessSync: () => true,
    readTextSync: () => JSON.stringify(book)
  } },
  '@kit.NotificationKit': { notificationManager: {
    async isNotificationEnabled() { return notifications },
    async requestEnableNotification() { prompts++ }
  } },
  '@kit.BackgroundTasksKit': { reminderAgentManager: {
    ReminderType: { REMINDER_TYPE_CALENDAR: 1, REMINDER_TYPE_TIMER: 0 },
    async getAllValidReminders() {
      return Array.from(ledger, ([reminderId, reminderReq]) => ({ reminderId, reminderReq }))
    },
    async cancelReminder(id) { assert.ok(ledger.delete(id)) },
    async publishReminder(request) { ledger.set(++nextId, request); return nextId }
  } }
})
const schedule = await import(new URL('features/schedule/ScheduleModel.ts', root))
const { readScheduleSnapshot, readScheduleSummary } = await import(new URL('features/schedule/ScheduleStore.ets', root))
const { publishStudyReminder, cancelStudyReminder } =
  await import(new URL('features/study/StudyReminders.ets', root))
const { StudyEntry } = await import(new URL('features/study/StudyModel.ets', root))
const { makeCard } = await import(new URL('widget/WidgetModel.ts', root))
const { NOTE_REMINDER_LIMIT } = await import(new URL('shared/ReminderPolicy.ets', root))
const { noteIdFromRoute } = await import(new URL('widget/LaunchModel.ts', root))
const { routeFormWant } = await import(new URL('widget/FormRoute.ets', root))
hooks.deregister()
after(() => { delete globalThis.AppStorage; delete globalThis.nishiTestKits })
beforeEach(t => {
  t.mock.method(Date, 'now', () => now)
  notifications = true
  nextId = prompts = 0
  storage.clear()
  ledger.clear()
  const first = schedule.setTerm(schedule.initialSchedule(now), '2026-09-07', 18)
  const row = Object.assign(new schedule.Course(), {
    name: '高等数学', place: '理科楼201', teacher: '测试老师', weeks: [1], last: 1
  })
  book = schedule.saveCourse(first, row)
})

test('The home and both widget sizes use the same edited period and no system reminder is scheduled', async () => {
  const starts = book.starts.slice()
  starts[0] = 495
  book = schedule.setPreferences(book, starts, book.ends, false, -1)
  const next = await readScheduleSummary(context, now)
  const card = makeCard(readScheduleSnapshot(context), now, true).data
  assert.equal(card.title, next.title)
  assert.equal(card.clock, '08:15')
  assert.ok(next.time.startsWith(card.clock))
  assert.doesNotMatch(JSON.stringify(card), /测试老师/)
  const compact = makeCard(readScheduleSnapshot(context), now, false).data
  assert.deepEqual(compact.rows, [])
  assert.doesNotMatch(JSON.stringify(compact), /测试老师/)
  routeFormWant({ parameters: { params: '{"nishiRoute":"schedule"}' } })
  assert.equal(storage.get('nishiLaunchRoute'), 'schedule')
  assert.equal(ledger.size, 0)
  assert.equal(prompts, 0)
})

test('Cancelling a single timetable occurrence updates the card without creating or canceling reminders', async () => {
  ledger.set(80, { notificationId: 20001, title: '课程笔记' })
  const change = schedule.changeFor(book.courses[0], 1)
  change.cancelled = true
  book = schedule.applyChange(book, change)
  assert.equal((await readScheduleSummary(context, now)).todayCount, 0)
  assert.doesNotMatch(JSON.stringify(makeCard(readScheduleSnapshot(context), now, true)), /高等数学/)
  assert.deepEqual([...ledger.keys()], [80])
})

test('Opening a timetable card never prompts; a rejected explicit note reminder does not schedule', async () => {
  notifications = false
  routeFormWant({ parameters: { params: '{"nishiRoute":"schedule"}' } })
  assert.equal(prompts, 0)
  const row = Object.assign(new StudyEntry(), {
    id: 1, kind: 'note', body: '私人笔记', course: '私人课程', alarmAt: now + 3600000
  })
  await assert.rejects(publishStudyReminder(context, row), /NOTIFICATIONS_OFF/)
  assert.equal(prompts, 1)
  assert.equal(ledger.size, 0)
})

test('A note reminder opens the local learning route without transmitting the note as input', async () => {
  const row = Object.assign(new StudyEntry(), {
    id: 1, kind: 'note', body: '私人笔记', course: '私人课程', alarmAt: now + 3600000
  })
  const id = await publishStudyReminder(context, row)
  const request = ledger.get(id)
  assert.doesNotMatch(JSON.stringify(request.wantAgent), /私人笔记|私人课程/)
  assert.deepEqual(request.wantAgent.parameters, { nishiReminder: 'study', nishiCourseNoteId: row.id })
  routeFormWant({ parameters: request.wantAgent.parameters })
  assert.equal(noteIdFromRoute(storage.get('nishiLaunchRoute')), row.id)
})

test('Note reminder quota leaves one slot to replace; removing a stale ID cannot delete another note', async () => {
  assert.equal(NOTE_REMINDER_LIMIT, 29)
  const reminders = []
  for (let i = 1; i <= NOTE_REMINDER_LIMIT; i++) {
    const row = Object.assign(new StudyEntry(), {
      id: i, kind: 'note', body: '私人笔记', course: '私人课程', alarmAt: now + i * 3600000
    })
    row.alarmId = await publishStudyReminder(context, row)
    reminders.push(row)
  }
  assert.equal(ledger.size, 29)
  const first = reminders[0]
  await assert.rejects(publishStudyReminder(context, Object.assign(new StudyEntry(), {
    id: NOTE_REMINDER_LIMIT + 1, kind: 'note', alarmAt: now + 9 * 3600000
  })), /NOTE_LIMIT/)
  first.alarmAt += 120000
  const replacement = await publishStudyReminder(context, first)
  assert.equal(ledger.size, 30)
  assert.equal(new Set([...ledger.values()].map(req => req.notificationId)).size, 30)
  await cancelStudyReminder(first.id + 1, first.alarmId)
  assert.ok(ledger.has(first.alarmId))
  await cancelStudyReminder(first.id, first.alarmId)
  assert.equal(ledger.size, 29)
  assert.ok(ledger.has(replacement))
})
