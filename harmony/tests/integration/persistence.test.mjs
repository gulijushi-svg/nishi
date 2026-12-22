// Exercise the actual Stores, Vaults and dashboard models together, using only in-memory I/O.
// This is a host contract test, not an ArkUI simulator, Huawei SDK build or real device test.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { root, useHostKits } from './host-kits.mjs'
import { after, beforeEach, test } from 'node:test'

const context = { filesDir: '/app/private' }
const files = new Map(), durable = new Map(), cache = new Map(), revisions = new Map()
let shortWrite, failFlush
beforeEach(() => {
  for (const map of [files, durable, cache, revisions]) map.clear()
  shortWrite = failFlush = false
})

// Persistence adapters mirror pending vs. committed writes, and allow injecting an I/O failure.
globalThis.AppStorage = { get: key => revisions.get(key), setOrCreate: (key, value) => revisions.set(key, value) }
const memory = {
  fileIo: {
    OpenMode: { CREATE: 1, WRITE_ONLY: 2, TRUNC: 4 },
    async access(path) { return files.has(path) },
    async readText(path) {
      assert.ok(files.has(path))
      return files.get(path)
    },
    async open(path) { files.set(path, ''); return { fd: path } },
    async write(fd, text) {
      const written = shortWrite ? text.slice(0, -1) : text
      files.set(fd, written)
      return Buffer.byteLength(written)
    },
    async fsync() {},
    async close() {},
    async rename(from, to) { files.set(to, files.get(from)); files.delete(from) },
    async unlink(path) { files.delete(path) }
  },
  preferences: {
    async getPreferences(ctx, { name }) {
      assert.equal(ctx, context)
      const keyAt = key => name + ':' + key
      return {
        async get(key, fallback) { return cache.get(keyAt(key)) ?? durable.get(keyAt(key)) ?? fallback },
        async put(key, value) { cache.set(keyAt(key), value) },
        async flush() {
          if (failFlush) { failFlush = false; throw new Error('disk full') }
          for (const [key, value] of cache) durable.set(key, value)
        }
      }
    },
    async removePreferencesFromCache() { cache.clear() }
  }
}

const hooks = useHostKits({
  '@kit.AbilityKit': { common: {} },
  '@kit.BasicServicesKit': { BusinessError: Error },
  '@kit.ArkData': { preferences: memory.preferences },
  '@kit.CoreFileKit': { fileIo: memory.fileIo }
})
const schedule = await import(new URL('features/schedule/ScheduleModel.ts', root))
const { readSchedule, readScheduleSummary, readCourseNames, commitSchedule } =
  await import(new URL('features/schedule/ScheduleStore.ets', root))
const study = await import(new URL('features/study/StudyModel.ets', root))
const { readStudyBook, commitStudyBook } = await import(new URL('features/study/StudyStore.ets', root))
const { homeDay, homeDate } = await import(new URL('ui/HomeModel.ts', root))
const { AcademicTerm } = await import(new URL('features/study/AcademicData.ets', root))
const { academicQuery, fetchAcademic } = await import(new URL('features/study/AcademicFeed.ets', root))
const { findSet, replaceSet, markNotice } = await import(new URL('features/study/AcademicBook.ets', root))
const { readAcademics, saveAcademics } = await import(new URL('features/study/AcademicStore.ets', root))
const { readUpcomingExams } = await import(new URL('features/study/ExamSummary.ets', root))
const { validateQuery } = await import(new URL('features/schedule/PortalProtocol.ts', root))
hooks.deregister()
after(() => { delete globalThis.AppStorage; delete globalThis.nishiTestKits })

const teaching = 'a'.repeat(64)
const secondStudent = 'b'.repeat(64)
const learning = 'c'.repeat(64)
const anonymous = ''
const monday = Date.parse('2026-09-07T08:05:00+08:00')
async function enroll() {
  const first = schedule.setTerm(await readSchedule(context), '2026-09-07', 18)
  const course = Object.assign(new schedule.Course(), { name: '高等数学', place: '明科1309', weeks: [1, 3] })
  return commitSchedule(context, schedule.saveCourse(first, course))
}

test('fresh installation has no fabricated courses or homework and causes no write', async () => {
  const board = homeDay(await readSchedule(context), monday)
  assert.deepEqual([board.title, board.current, board.next], ['暂未添加课表', undefined, undefined])
  assert.deepEqual(await readCourseNames(context), [])
  assert.deepEqual(study.courseNotes(await readStudyBook(context), '高等数学'), [])
  assert.equal(files.size + durable.size + revisions.size, 0)
})

test('course → original home today/next links → typed private course notes, without synthetic task badges', async () => {
  const saved = await enroll()
  const focus = homeDay(await readSchedule(context), monday)
  assert.equal(revisions.get('nishiScheduleRevision'), saved.revision)
  assert.equal(focus.title, '今天有 1 堂课')
  assert.equal(focus.current, undefined)
  assert.deepEqual([focus.next.name, focus.next.date], ['高等数学', '2026-09-07'])
  assert.match(focus.next.detail, /今天.*明科1309/)
  assert.match(homeDate(focus.date, focus.week), /周一.*第 1 周/)
  const active = homeDay(await readSchedule(context), monday + 5 * 60000)
  assert.equal(active.current.name, focus.next.name)
  const [course] = await readCourseNames(context)
  const soon = monday + 86400000
  const later = soon + 3600000
  const data = [
    { course, kind: 'note', body: '补注', alarmAt: later },
    { course, kind: 'task', body: '交习题', alarmAt: soon },
    { course, kind: 'focus', body: '考点', alarmAt: 0 },
    { course: '大学英语', kind: 'note', body: '其他课程资料', alarmAt: soon }
  ]
  let book = await readStudyBook(context)
  for (const [index, row] of data.entries()) {
    const input = Object.assign(new study.StudyEntry(), row)
    study.setPhotoRefs(input, row.kind === 'note' && row.course === course ?
      ['nishi-note-12345678-1234-1234-1234-123456789abc.jpg',
        'nishi-note-22345678-1234-1234-1234-123456789abc.jpg'] : [])
    book = await commitStudyBook(context, study.saveEntry(book, input, monday + index * 60000))
  }
  assert.equal(revisions.get('nishiStudyRevision'), book.revision)
  cache.clear()
  const rows = study.courseNotes(await readStudyBook(context), course)
  assert.deepEqual(rows.map(r => [r.kind, r.body]), [['task', '交习题'], ['note', '补注'], ['focus', '考点']])
  assert.deepEqual(study.photoRefs(rows[1]), [
    'nishi-note-12345678-1234-1234-1234-123456789abc.jpg',
    'nishi-note-22345678-1234-1234-1234-123456789abc.jpg'
  ])
  const done = study.copyEntry(rows[0])
  done.done = true
  done.alarmAt = 0
  done.alarmId = -1
  await commitStudyBook(context, study.saveEntry(await readStudyBook(context), done, monday + 3600000))
  // Android sorts actionable reminders first; non-reminders then sort by most recent edit,
  // so a newly completed item does not automatically go below an older, unreminded note.
  assert.deepEqual(study.courseNotes(await readStudyBook(context), course).map(r => r.kind), ['note', 'task', 'focus'])
  assert.deepEqual(homeDay(await readSchedule(context), monday), focus)
})

test('hiding a course removes it from dashboard and suggestions, not from previous notes', async () => {
  const saved = await enroll()
  const row = Object.assign(new study.StudyEntry(), { kind: 'note', course: saved.courses[0].name, body: '保留本条' })
  await commitStudyBook(context, study.saveEntry(await readStudyBook(context), row))
  const hidden = schedule.copyCourse(saved.courses[0])
  hidden.hidden = true
  await commitSchedule(context, schedule.saveCourse(saved, hidden))
  assert.deepEqual(await readCourseNames(context), [])
  const home = homeDay(await readSchedule(context), monday)
  assert.deepEqual([home.title, home.next], ['今天没有课', undefined])
  assert.deepEqual(study.courseNotes(await readStudyBook(context), '高等数学').map(row => row.body), ['保留本条'])
})

test('partial timetable writes do not invalidate the last saved course or publish a revision', async () => {
  const saved = await enroll()
  shortWrite = true
  await assert.rejects(commitSchedule(context, schedule.deleteCourse(saved, saved.courses[0].id)))
  assert.equal(revisions.get('nishiScheduleRevision'), saved.revision)
  assert.equal(files.size, 1)
  assert.equal((await readScheduleSummary(context, monday)).title, '高等数学')
})

test('a failed preferences flush rolls back a course note and preserves the last committed record', async () => {
  const first = Object.assign(new study.StudyEntry(), { kind: 'note', course: '高等数学', body: '保留记录' })
  const before = await commitStudyBook(context, study.saveEntry(await readStudyBook(context), first))
  const row = Object.assign(new study.StudyEntry(), { kind: 'note', course: '高等数学', body: '不应保存' })
  failFlush = true
  await assert.rejects(commitStudyBook(context, study.saveEntry(before, row)))
  assert.deepEqual(study.courseNotes(await readStudyBook(context), '高等数学').map(note => note.body), ['保留记录'])
  assert.equal(revisions.get('nishiStudyRevision'), before.revision)
  cache.clear()
  assert.deepEqual(await readStudyBook(context), before)
})

test('corrupted storage is not silently replaced by an empty book and unrelated areas remain readable', async () => {
  const saved = await enroll()
  const [path] = files.keys()
  files.set(path, '{broken')
  await assert.rejects(readScheduleSummary(context, monday))
  await assert.rejects(commitSchedule(context, saved))
  assert.equal(files.get(path), '{broken')
  const note = Object.assign(new study.StudyEntry(), { kind: 'note', course: '高等数学', body: '保留记录' })
  const notebook = await commitStudyBook(context, study.saveEntry(await readStudyBook(context), note))
  assert.equal(study.courseNotes(await readStudyBook(context), '高等数学').length, 1)
  cache.clear()
  const [key] = durable.keys()
  durable.set(key, '{broken')
  await assert.rejects(readStudyBook(context))
  await assert.rejects(commitStudyBook(context, study.saveEntry(notebook, note)))
  assert.equal(durable.get(key), '{broken')
})

test('academic tools and timetable Web scope agree on each supported read query', () => {
  for (const kind of ['grades', 'gradesBackup', 'exams', 'news', 'selected', 'overview', 'notices']) {
    for (const semester of [1, 2, 3]) {
      const query = academicQuery(kind, 2026, semester)
      assert.doesNotThrow(() => validateQuery(query), kind)
    }
  }
})

test('verified academic exam data never crosses accounts, terms, or the private course notebook', async () => {
  const note = Object.assign(new study.StudyEntry(), { kind: 'note', body: '手写笔记' })
  const saved = await commitStudyBook(context, study.saveEntry(await readStudyBook(context), note))
  const term = new AcademicTerm(2026, 1)
  let semester = '3'
  const feed = {
    active: () => true,
    async read(query) {
      validateQuery(query)
      return JSON.stringify({
        xnm: '2026', xqm: semester, xsxx: { XH_ID: 'unused-student-profile' },
        items: [{ kcmc: '高等数学', kssj: '2026-12-31 09:00-11:00', cdmc: '明理201' }]
      })
    }
  }
  const payload = await fetchAcademic(feed, 'exams', term)
  const draft = replaceSet(await readAcademics(context, teaching), payload)
  assert.deepEqual(await readUpcomingExams(context, teaching), [])
  const stored = await saveAcademics(context, draft, teaching)
  await saveAcademics(context, replaceSet(await readAcademics(context), payload))
  cache.clear()
  assert.deepEqual(await readUpcomingExams(context, anonymous), [])
  assert.deepEqual(await readUpcomingExams(context, secondStudent), [])
  const [exam] = await readUpcomingExams(context, teaching)
  assert.deepEqual([exam.date, exam.title, exam.time], ['2026-12-31', '高等数学', '09:00–11:00'])
  assert.equal(findSet(stored, 'exams', term).rows.length, 1)
  assert.equal(findSet(stored, 'exams', new AcademicTerm(2026, 2)), undefined)
  assert.doesNotMatch(JSON.stringify([...durable.values()]), /unused-student-profile/)
  semester = '12'
  await assert.rejects(fetchAcademic(feed, 'exams', term), /TERM_MISMATCH/)
  assert.deepEqual(await readStudyBook(context), saved)
  assert.deepEqual(await readAcademics(context, teaching), stored)
  assert.equal(stored.revision, 1)
  assert.equal(revisions.get('nishiAcademicRevision'), 2, 'two owner writes each notify observers')
})

test('school-session changes and invalid owners cannot create an authenticated dataset', async () => {
  let active = true
  const feed = {
    active: () => active,
    async read(query) {
      validateQuery(query)
      active = false
      return JSON.stringify({ items: [{ kcmc: '过期结果', cj: '95', xf: '2' }] })
    }
  }
  await assert.rejects(fetchAcademic(feed, 'grades', new AcademicTerm(2026, 1)), /SESSION_CHANGED/)
  assert.equal((await readAcademics(context, teaching)).sets.length, 0)
  await assert.rejects(saveAcademics(context, await readAcademics(context, anonymous), anonymous), /SESSION_REQUIRED/)
  assert.equal(durable.size, 0)
})

test('Chaoxing unread count belongs to the iOS learning tab badge, not the course focus card', async () => {
  const timetable = await enroll()
  const term = new AcademicTerm(2026, 1)
  const original = homeDay(timetable, monday)
  const dashboard = readFileSync(new URL('ui/Dashboard.ets', root), 'utf8')
  const index = readFileSync(new URL('pages/Index.ets', root), 'utf8')
  const focus = dashboard.split('private focus()')[1]?.split('@Builder')[0]
  assert.ok(focus)
  assert.doesNotMatch(focus, /this\.unread|通知|notice/i)
  assert.match(index, /index === 2 && this\.unreadStudy > 0/)
  const feed = {
    active: () => true,
    async read(query) {
      validateQuery(query)
      assert.equal(query.origin, 'https://notice.chaoxing.com')
      return JSON.stringify({ status: true, notices: { lastPage: true, list: [
        { id: 'old', title: '旧公告', completeTime: '2026-09-06 19:00' },
        { id: 'new', title: '课表更新', content: '正文仅在通知中心', completeTime: '2026-09-07 07:01' },
        { id: 'seen', title: '已读公告', completeTime: '2026-09-07 07:02', isread: 1 }
      ] } })
    }
  }
  const unread = async owner => {
    cache.clear()
    const items = findSet(await readAcademics(context, owner), 'notices', term)?.rows ?? []
    return items.filter(row => row.unread && !row.archived).length
  }
  const fetched = await fetchAcademic(feed, 'notices', term)
  assert.equal(await unread(learning), 0)
  const saved = await saveAcademics(context,
    replaceSet(await readAcademics(context, learning), fetched), learning)
  assert.equal(await unread(learning), 2)
  for (const owner of [teaching, secondStudent, anonymous, undefined]) assert.equal(await unread(owner), 0)
  assert.deepEqual(homeDay(await readSchedule(context), monday), original)
  const latest = findSet(saved, 'notices', term).rows.find(row => row.title === '课表更新')
  const archived = await saveAcademics(context, markNotice(saved, 'notices', latest.key, 'archive'), learning)
  assert.equal(await unread(learning), 1)
  const refreshed = await saveAcademics(context, replaceSet(archived, fetched, true), learning)
  assert.equal(await unread(learning), 1)
  await saveAcademics(context, markNotice(refreshed, 'notices', '', 'readAll'), learning)
  assert.equal(await unread(learning), 0)
  assert.deepEqual(homeDay(await readSchedule(context), monday), original)
})

test('a stale academic preview or failed flush cannot replace a more recent confirmed result', async () => {
  const term = new AcademicTerm(2026, 1)
  const data = async title => fetchAcademic({
    active: () => true,
    async read(query) {
      validateQuery(query)
      return JSON.stringify({ items: [{ kcmc: title, kssj: '2026-12-31 09:00-11:00' }] })
    }
  }, 'exams', term)
  const original = await readAcademics(context, teaching)
  const stale = replaceSet(original, await data('旧预览'))
  const saved = await saveAcademics(context, replaceSet(original, await data('已确认')), teaching)
  await assert.rejects(saveAcademics(context, stale, teaching), /STALE_SET/)
  failFlush = true
  await assert.rejects(saveAcademics(context, replaceSet(saved, await data('写盘失败')), teaching))
  cache.clear()
  assert.equal(revisions.get('nishiAcademicRevision'), saved.revision)
  assert.deepEqual(await readAcademics(context, teaching), saved)
  assert.equal((await readUpcomingExams(context, teaching))[0].title, '已确认')
})

test('an interrupted second notice page cannot replace a previous dataset or block a separate exam import', async () => {
  const term = new AcademicTerm(2026, 1)
  const stored = await fetchAcademic({
    active: () => true,
    async read() {
      return JSON.stringify({ status: true, notices: { lastPage: true, list: [{ id: 'old', title: '保留记录' }] } })
    }
  }, 'notices', term)
  const first = await saveAcademics(context, replaceSet(await readAcademics(context, learning), stored), learning)
  let active = true, pages = 0
  const pending = fetchAcademic({
    active: () => active,
    async read(query) {
      validateQuery(query)
      pages++
      if (pages === 1) {
        return JSON.stringify({ status: true, notices: {
          lastGetId: 'nextpage', list: [{ id: 'new', title: '尚未读完' }]
        } })
      }
      assert.match(query.form, /lastValue=nextpage/)
      active = false
      return JSON.stringify({ status: true, notices: { lastPage: true, list: [{ id: 'expired', title: '旧账号' }] } })
    }
  }, 'notices', term)
  const valid = fetchAcademic({
    active: () => true,
    async read(query) {
      validateQuery(query)
      return JSON.stringify({ items: [{ kcmc: '单独考试', kssj: '2026-12-31 09:00-11:00' }] })
    }
  }, 'exams', term)
  const [, exam] = await Promise.all([assert.rejects(pending, /SESSION_CHANGED/), valid])
  assert.equal(pages, 2)
  assert.deepEqual(await readAcademics(context, learning), first)
  await saveAcademics(context, replaceSet(await readAcademics(context, teaching), exam), teaching)
  cache.clear()
  const reloaded = await readAcademics(context, learning)
  const school = await readAcademics(context, teaching)
  assert.equal(findSet(reloaded, 'notices', term).rows[0].title, '保留记录')
  assert.equal(findSet(reloaded, 'exams', term), undefined)
  assert.equal(findSet(school, 'notices', term), undefined)
  assert.equal(findSet(school, 'exams', term).rows[0].title, '单独考试')
  assert.doesNotMatch(JSON.stringify([...durable.values()]), /尚未读完|旧账号/)
})
