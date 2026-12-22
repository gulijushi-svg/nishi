// Node 24 host-only fault injection. Native reminder, picker, image and disk
// interfaces are local fakes; no notification or file selection occurs.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { test } from 'node:test'
import { compileFunction } from 'node:vm'

const folder = new URL('../../entry/src/main/ets/features/study/', import.meta.url)
const source = ['StudyModel', 'StudyVault', 'StudyStore', 'StudyReminders', 'StudyPhoto', 'StudyChanges', 'StudyPdf']
  .map(name => readFileSync(new URL(name + '.ets', folder), 'utf8'))
  .join('\n').replace(/^import \{[^}]+\} from .+$/gm, '').replace(/^export /gm, '')
const boot = compileFunction(stripTypeScriptTypes(source) +
  '\nreturn { StudyBook, StudyEntry, copyEntry, decodeBook, encodeBook, alarmText, parseAlarm, ' +
  'validPhotoName, photoRefs, courseNotes, quickCourseAlarm, changeStudyEntry, publishStudyReminder, cancelStudyReminder, pickStudyPhoto, ' +
  'writeStudyPhoto, removeStudyPhoto, buildStudyPdf, saveStudyPdf }',
  ['preferences', 'AppStorage', 'notificationManager', 'reminderAgentManager', 'NOTE_REMINDER_LIMIT',
    'reminderTarget', 'fileIo', 'picker', 'util', 'image', 'photoAccessHelper'], { filename: 'extras-host.ets' })
const { StudyBook, StudyEntry, copyEntry, decodeBook, encodeBook, alarmText,
  parseAlarm, validPhotoName, buildStudyPdf, photoRefs, courseNotes, quickCourseAlarm } = boot()
const future = () => Math.floor(Date.now() / 60000) * 60000 + 3600000
const ctx = { filesDir: '/private' }
const photoName = 'nishi-note-11111111-2222-3333-4444-555555555555.jpg'
const row = (opts = {}) => Object.assign(new StudyEntry(), { body: '私密课程内容', course: '绝不进入通知', ...opts })

function setup() {
  const state = { raw: '', failSave: false, failRead: false, photoIndex: 0, changed: 0, allowed: true, permissionRequests: 0, alarms: [], next: 10,
    failPublication: 0, revoked: [], deleted: [], picked: ['file://media/Photo/123'], data: [], destination: ['out.pdf'] }
  const storage = {
    getPreferences: async () => ({
      get: async () => { if (state.failRead) throw null; return state.raw }, put: async (_, value) => { state.raw = value },
      flush: async () => { if (state.failSave) { state.failSave = false; throw new Error('full') } }
    })
  }
  const notifications = {
    isNotificationEnabled: async () => state.allowed,
    requestEnableNotification: async () => { state.permissionRequests++ }
  }
  const alarms = {
    ReminderType: { REMINDER_TYPE_CALENDAR: 1 },
    getAllValidReminders: async () => state.alarms,
    publishReminder: async request => {
      if (state.failPublication) throw Object.assign(new Error('unavailable'), { code: state.failPublication })
      const id = state.next++
      state.alarms.push({ reminderId: id, reminderReq: request })
      return id
    },
    cancelReminder: async id => {
      state.revoked.push(id)
      state.alarms = state.alarms.filter(r => r.reminderId !== id)
    }
  }
  const io = {
    OpenMode: { READ_ONLY: 0, WRITE_ONLY: 1, CREATE: 64, NOFOLLOW: 100 },
    open: async path => ({ fd: path }),
    close: async () => {},
    stat: async fd => ({ size: fd === 'out.pdf' ? 0 : 1024 }),
    fsync: async () => {},
    write: async (fd, data) => { state.data.push([fd, data]); return data.length ?? data.byteLength },
    unlink: async path => { state.deleted.push(path) }
  }
  const picker = {
    DocumentViewPicker: class { async save() { return state.destination } },
    DocumentSaveOptions: class {}
  }
  const photo = {
    PhotoSelectOptions: class {}, PhotoViewMIMETypes: { IMAGE_TYPE: 'image/*' },
    PhotoViewPicker: class { async select() { return { photoUris: state.picked } } }
  }
  const image = {
    createImageSource: () => ({
      getImageInfo: async () => ({ size: { width: 4800, height: 2400 } }),
      createPixelMap: async opts => { assert.deepEqual(opts.desiredSize, { width: 1280, height: 640 }); return { release() {} } },
      release() {}
    }),
    createImagePacker: () => ({
      packing: async (_, opts) => { assert.equal(opts.format, 'image/jpeg'); return new ArrayBuffer(12) }, release() {}
    })
  }
  const api = boot(storage, { setOrCreate: (_, revision) => { state.changed = revision } },
    notifications, alarms, 8, (_, destination, noteId) => ({ destination, noteId }), io, picker,
        { generateRandomUUID: () => '11111111-2222-3333-4444-' + String(555555555555 + state.photoIndex++) }, image, photo)
  return { state, api }
}

test('legacy entries migrate without alarm or photo; reject unsafe paths and impossible dates', () => {
  const legacyRow = row({ id: 1, editedAt: 1 })
  delete legacyRow.alarmAt
  delete legacyRow.alarmId
  delete legacyRow.photo
  const legacy = { ...new StudyBook(), nextId: 2, entries: [legacyRow] }
  const saved = decodeBook(JSON.stringify(legacy)).entries[0]
  assert.deepEqual([saved.alarmAt, saved.alarmId, saved.photo], [0, -1, ''])
  assert.equal(validPhotoName(photoName), true)
  assert.equal(validPhotoName('../' + photoName), false)
  legacyRow.photo = '../not-a-local-file'
  assert.throws(() => encodeBook(legacy), /INVALID_NOTEBOOK/)
  assert.equal(alarmText(parseAlarm('2029-12-31 23:59')), '2029-12-31 23:59')
  assert.throws(() => parseAlarm('2026-02-29 10:00'), /INVALID_ALARM/)
  assert.throws(() => parseAlarm('2028-02-29 24:00'), /INVALID_ALARM/)
})

test('plain saves do not prompt; failed permission and quota checks never report success', async () => {
  const { state, api } = setup()
  state.allowed = false
  const plain = await api.changeStudyEntry(ctx, new StudyBook(), row(), false)
  assert.equal(state.permissionRequests, 0)
  await assert.rejects(api.changeStudyEntry(ctx, plain.book, row({ alarmAt: future() }), false), /NOTIFICATIONS_OFF/)
  assert.equal(state.permissionRequests, 1)
  assert.equal(state.changed, 1)
  state.allowed = true
  state.failPublication = 1700001
  await assert.rejects(api.changeStudyEntry(ctx, plain.book, row({ alarmAt: future() }), false), /NOTIFICATIONS_OFF/)
  state.failPublication = 1700002
  const fallback = await api.changeStudyEntry(ctx, plain.book, row({ alarmAt: future() }), false)
  assert.equal(fallback.book.entries.length, 2)
  assert.equal(fallback.book.entries[1].alarmId, -1)
  assert.ok(fallback.book.entries[1].alarmAt > 0)
  assert.match(fallback.warning, /已保存/)
  assert.equal(state.alarms.length, 0)
  await assert.rejects(api.publishStudyReminder(ctx, row({ id: 1, alarmAt: future() })), /REMINDER_LIMIT/)
  state.failPublication = 0
  await assert.rejects(api.publishStudyReminder(ctx, row({ id: 1, alarmAt: Date.now() - 1 })), /PAST_REMINDER/)
})

test('publish, replace, then delete only owned reminders after durable save; lock-screen text is private', async () => {
  const { state, api } = setup()
  const one = await api.changeStudyEntry(ctx, new StudyBook(), row({ alarmAt: future() }), false)
  assert.equal(state.alarms.length, 1)
  const req = state.alarms[0].reminderReq
  assert.deepEqual(req.wantAgent, { destination: 'study', noteId: 1 })
  assert.equal(req.notificationId, 20000)
  assert.doesNotMatch(JSON.stringify(req), /私密课程内容|绝不进入通知/)
  const updated = copyEntry(one.book.entries[0])
  updated.alarmAt += 60000
  const two = await api.changeStudyEntry(ctx, one.book, updated, false)
  assert.deepEqual(state.revoked, [10])
  assert.equal(two.book.entries[0].alarmId, 11)
  assert.equal(state.alarms.length, 1)
  const removed = await api.changeStudyEntry(ctx, two.book, two.book.entries[0], true)
  assert.equal(removed.book.entries.length, 0)
  assert.deepEqual(state.revoked, [10, 11])
  state.alarms.push({ reminderId: 99, reminderReq: { groupId: 'nishi.courses.v1', notificationId: 10000 } })
  await api.cancelStudyReminder(1, 99)
  assert.equal(state.alarms.length, 1)
})

test('eight-note limit is independent of course slots, while a replacement remains possible', async () => {
  const { state, api } = setup()
  for (let i = 1; i <= 8; i++) {
    state.alarms.push({ reminderId: i, reminderReq: { groupId: 'nishi.study.v1.' + i, notificationId: 20000 + i } })
  }
  await assert.rejects(api.publishStudyReminder(ctx, row({ id: 9, alarmAt: future() })), /NOTE_LIMIT/)
  assert.equal(await api.publishStudyReminder(ctx, row({ id: 1, alarmId: 1, alarmAt: future() })), 10)
})

test('failed replacement preserves old alarm, compensates only new alarm and staged photo', async () => {
  const { state, api } = setup()
  const one = await api.changeStudyEntry(ctx, new StudyBook(), row({ alarmAt: future() }), false)
  const updated = copyEntry(one.book.entries[0])
  updated.alarmAt += 60000
  state.failSave = true
  await assert.rejects(api.changeStudyEntry(ctx, one.book, updated, false, await api.pickStudyPhoto()), /SAVE_FAILED/)
  assert.equal(state.alarms[0].reminderId, 10)
  assert.deepEqual(state.revoked, [11])
  assert.deepEqual(state.deleted, ['/private/' + photoName])
  assert.equal(decodeBook(state.raw).entries[0].alarmId, 10)
})

test('system picker stores a private JPEG copy only; removing image never deletes original media', async () => {
  const { state, api } = setup()
  const saved = await api.changeStudyEntry(ctx, new StudyBook(), row(), false, await api.pickStudyPhoto())
  assert.equal(saved.book.entries[0].photo, photoName)
  assert.doesNotMatch(state.raw, /file:\/\/media/)
  await api.changeStudyEntry(ctx, saved.book, saved.book.entries[0], true)
  assert.deepEqual(state.deleted, ['/private/' + photoName])
  state.picked = ['https://example.org/a.jpg']
  await assert.rejects(api.pickStudyPhoto(), /INVALID_PHOTO/)
  assert.equal(await api.removeStudyPhoto(ctx, '../path'), false)
})

test('multipage report byte offsets are valid; user text is never interpreted as PDF operators', async () => {
  const lines = Array.from({ length: 64 }, (_, i) => '英语 ' + i + '  /JS (test)')
  const pdf = buildStudyPdf('泥石 · 成绩', '2026 秋季', lines)
  assert.match(pdf, /\/Count 3 /)
  assert.doesNotMatch(pdf, /\/JS|\/JavaScript/)
  const start = Number(/startxref\n(\d+)/.exec(pdf)[1])
  assert.equal(pdf.slice(start, start + 4), 'xref')
  const offsets = [...pdf.matchAll(/^(\d{10}) 00000 n /gm)]
  offsets.forEach((match, i) => assert.ok(pdf.slice(Number(match[1])).startsWith((i + 1) + ' 0 obj\n')))
  const { state, api } = setup()
  assert.equal(await api.saveStudyPdf(ctx, '成绩', '测试', lines), true)
  assert.equal(state.data.length, 1)
  state.destination = []
  assert.equal(await api.saveStudyPdf(ctx, '成绩', '测试', lines), false)
  state.destination = ['existing.pdf']
  await assert.rejects(api.saveStudyPdf(ctx, '成绩', '测试', lines), /FILE_EXISTS/)
  assert.equal(state.data.length, 1)
})

test('all original course note kinds use the local numeric detail route', async () => {
  const { api, state } = setup()
  for (const kind of ['focus', 'note', 'task']) {
    await api.publishStudyReminder(ctx, row({ kind, alarmAt: future(), id: state.next }))
  }
  assert.deepEqual(state.alarms.map(a => a.reminderReq.wantAgent), [{ destination: 'study', noteId: 10 },
    { destination: 'study', noteId: 11 }, { destination: 'study', noteId: 12 }])
})

test('Android course notes allow attachment-only cards, multiple images, and exact course grouping', async () => {
  const { state, api } = setup()
  const source = new StudyBook()
  const images = ['file://media/Photo/123', 'file://media/Photo/456']
  const saved = await api.changeStudyEntry(ctx, source, row({ kind: 'focus', body: '', course: '数据结构' }), false, '', images)
  const note = saved.book.entries[0]
  assert.equal(note.body, '')
  assert.equal(photoRefs(note).length, 2)
  assert.equal(courseNotes(saved.book, '数据结构').length, 1)
  assert.equal(courseNotes(saved.book, '结构').length, 0)
  assert.doesNotMatch(state.raw, /file:\/\/media/)
  state.failRead = true
  await assert.rejects(api.changeStudyEntry(ctx, saved.book, note, false, 'file://media/Photo/789'), /SAVE_FAILED/)
  assert.equal(state.deleted.length, 1)
  assert.equal(photoRefs(decodeBook(state.raw).entries[0]).length, 2)
  state.failRead = false
  await api.changeStudyEntry(ctx, saved.book, note, true)
  assert.equal(state.deleted.length, 3)
})

test('Android marks notes and exam focus done while keeping the selected reminder time', async () => {
  const { state, api } = setup()
  const one = await api.changeStudyEntry(ctx, new StudyBook(), row({ kind: 'focus', alarmAt: future() }), false)
  const note = copyEntry(one.book.entries[0])
  note.done = true
  note.alarmId = -1
  const two = await api.changeStudyEntry(ctx, one.book, note, false)
  assert.equal(two.book.entries[0].alarmAt, note.alarmAt)
  assert.deepEqual(state.revoked, [10])
  const reopened = copyEntry(two.book.entries[0])
  reopened.done = false
  await api.changeStudyEntry(ctx, two.book, reopened, false)
  assert.equal(state.alarms[0].reminderId, 11)
})

test('quick course reminders follow the same local clock and week boundary as Android', () => {
  const sun = new Date(2026, 11, 13, 22, 15)
  const mondayEight = new Date(2026, 11, 14, 8)
  assert.equal(quickCourseAlarm(0, sun.getTime()), new Date(2026, 11, 14, 20).getTime())
  assert.equal(quickCourseAlarm(1, sun.getTime()), mondayEight.getTime())
  assert.equal(quickCourseAlarm(2, sun.getTime()), new Date(2026, 11, 15, 8).getTime())
  assert.equal(quickCourseAlarm(3, sun.getTime()), new Date(2026, 11, 20, 20).getTime())
})
