import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import {
  QUERY_LIMIT, WEB_TIMETABLE_URL, fetchCourses, normalizeLearningPage, parseWebTimetableTerm, readTimetableTermScript,
} from '../../entry/src/main/ets/features/schedule/PortalProtocol.ts'
import { initialSchedule, previewAcademicImport } from '../../entry/src/main/ets/features/schedule/ScheduleModel.ts'
import { webScheduleStudent } from '../../entry/src/main/ets/features/teaching/TeachingProtocol.ts'

test('Android portal reads only school term selectors on the exact original timetable URL', () => {
  const window = {}
  const names = []
  const document = { getElementById(id) { names.push(id); return { value: id === 'xnm' ? '2026' : '12' } } }
  const context = { URLSearchParams, document, location: new URL(WEB_TIMETABLE_URL), window, top: window }
  const found = runInNewContext(readTimetableTermScript(), context)
  assert.deepEqual({ ...parseWebTimetableTerm(found) }, { year: 2026, semester: 2 })
  assert.deepEqual(names, ['xnm', 'xqm'])
  context.location = new URL('https://jwgl.zznu.edu.cn/jwglxt/xtgl/login_slogin.html')
  assert.equal(runInNewContext(readTimetableTermScript(), context), 'unavailable')
  context.location = new URL(WEB_TIMETABLE_URL)
  context.top = {}
  assert.equal(runInNewContext(readTimetableTermScript(), context), 'unavailable')
  assert.deepEqual(names, ['xnm', 'xqm'])
  assert.throws(() => parseWebTimetableTerm('2026:13'), /TIMETABLE_TERM_REQUIRED/)
})

test('Android portal accepts only the original timetable POST and never retries an unrecognized shape', async () => {
  const calls = []
  const feed = { active: () => true, async read(query) {
    calls.push(query.path)
    return calls.length === 1 ? '{"wrong":[]}' :
      '{"xnm":2026,"xqm":12,"userName":"must-not-retain","data":{"kbList":[{"kcmc":"样例课程"}]}}'
  } }
  await assert.rejects(fetchCourses(feed, 2026, 2), /INVALID_RESPONSE/)
  assert.equal(calls.length, 1)
  assert.deepEqual(JSON.parse(await fetchCourses(feed, 2026, 2)), {
    xnm: 2026, xqm: 12, kbList: [{ kcmc: '样例课程' }],
  })
  assert.deepEqual(new Set(calls), new Set(['/jwglxt/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N2151']))
})

const lesson = { kcmc: '合成课', xqj: 2, jcs: '1-2', zcd: '1-4' }
const student = 'DEMO-ONLY'

async function readSchedule(payload, semester = 1) {
  let calls = 0
  try {
    return await fetchCourses({
      active: () => true,
      async read() {
        ++calls
        return typeof payload === 'string' ? payload : JSON.stringify(payload)
      },
    }, 2026, semester)
  } finally {
    assert.equal(calls, 1, 'one explicit read, without retries')
  }
}

test('Web timetable carries only course data and the matching student number to the import guard', async () => {
  const book = initialSchedule(Date.UTC(2026, 10, 10))
  for (const [field, block] of [['kbList', 'xsxx'], ['kbxx', 'student'], ['tmp_list', 'studentInfo']]) {
    const data = {
      xnm: '2026', xqm: 3, [block]: { studentId: student, XM: 'PRIVATE', BJMC: '合成班' },
      [field]: [{ ...lesson, phone: 'PRIVATE', comment: 'PRIVATE', student_id: student }],
    }
    for (const shape of [data, { data }, { data: JSON.stringify(data) }, { data: { records: [{ data: JSON.stringify(data) }] } }]) {
      const raw = await readSchedule({ ...shape, userName: 'PRIVATE' })
      assert.deepEqual(JSON.parse(raw), {
        xnm: 2026, xqm: 3, xsxx: { XH_ID: student }, kbList: [{ ...lesson, className: '合成班' }],
      })
      assert.equal(webScheduleStudent(raw), student)
      const preview = previewAcademicImport(book, raw, 2026, 1)
      assert.equal(preview.added, 1)
      assert.equal(preview.data.courses[0].className, '合成班')
      assert.doesNotMatch(JSON.stringify(preview.data), /PRIVATE|DEMO-ONLY/)
    }
  }
  assert.equal(book.courses.length, 0)
})

test('Web timetable normalizes numeric school fields without relaxing manual preview validation', async () => {
  const book = initialSchedule(Date.UTC(2026, 10, 10))
  const raw = await readSchedule({ xsxx: { XH_ID: 12345678 }, xnm: 2026, data: JSON.stringify({
    xqm: '1', kbList: [{ courseName: '合成课', xqjmc: '星期三', classSessions: 4, zc: 7, jxcd: 206 }],
  }) })
  assert.equal(webScheduleStudent(raw), '12345678')
  const [row] = previewAcademicImport(book, raw, 2026, 1).data.courses
  assert.deepEqual([row.name, row.day, row.first, row.last, row.weeks, row.place], ['合成课', 3, 4, 4, [7], '206'])
  const incomplete = await readSchedule({ kbList: [lesson, { ...lesson, zcd: '' }] })
  assert.throws(() => previewAcademicImport(book, incomplete, 2026, 1), /周次/)
  assert.equal(book.courses.length, 0)
})

test('Web timetable skips blank or null placeholders and keeps iOS class aliases within import limits', async () => {
  for (const alias of ['BJMC', 'bjmc', 'bj', 'className', 'class_name']) {
    const raw = await readSchedule({
      studentInfo: { XH_ID: ' null ', XH: '   ', [alias]: ' 合成班 ' },
      kbList: [{ ...lesson, kcmc: '   ', kcm: ' null ', courseName: ' 合成课 ' }],
    })
    assert.equal(webScheduleStudent(raw), '')
    assert.deepEqual(JSON.parse(raw), {
      kbList: [{ courseName: '合成课', xqj: 2, jcs: '1-2', zcd: '1-4', className: '合成班' }],
    })
  }
  const xsxx = { BJMC: '班'.repeat(65) }
  await assert.rejects(readSchedule({ xsxx, kbList: [lesson] }), { message: 'INVALID_RESPONSE' })
})

test('Web timetable rejects explicit partial, nested, row-level or malformed term conflicts', async () => {
  for (const payload of [
    { xnm: 2025, kbList: [lesson] }, { xqm: 12, kbList: [lesson] },
    { data: { xnm: 2025, xqm: 12, kbList: [lesson] } },
    { xnm: 2026, xqm: 3, data: JSON.stringify({ xnm: 2025, tmp_list: [lesson] }) },
    { data: [{ xqm: 2, schedule: { kbxx: [lesson] } }] },
    { kbList: [lesson, { ...lesson, XQM: 16 }] }, { xnm: '2026x', kbList: [lesson] },
    { xqm: true, kbList: [lesson] }, { xqm: [3], kbList: [lesson] },
  ]) await assert.rejects(readSchedule(payload), { message: 'TERM_MISMATCH' })
  for (const [semester, xqm] of [[1, 3], [2, 12], [3, 16], [2, 2]]) {
    const raw = await readSchedule({ data: { xnm: 2026, xqm, kbList: [lesson] } }, semester)
    assert.equal(JSON.parse(raw).xqm, [3, 12, 16][semester - 1])
  }
})

test('Web timetable never resolves contradictory owner evidence or promotes a course or sibling ID', async () => {
  const xsxx = { XH_ID: student }
  const other = { XH: 'DEMO-OTHER' }
  for (const payload of [
    { xsxx, data: { xsxx: other, kbList: [lesson] } },
    { xsxx, data: JSON.stringify({ studentInfo: other, kbxx: [lesson] }) },
    { xsxx: { ...xsxx, ...other }, tmp_list: [lesson] },
    { xsxx, kbList: [lesson, { ...lesson, student: other }] },
    { data: [{ xsxx, kbList: [lesson] }, { xsxx: other, kbList: [lesson] }] },
    { xsxx: { XH: 'DEMO\nOTHER' }, kbList: [lesson] },
    { xsxx: { XH: '\nDEMO-ONLY' }, kbList: [lesson] },
  ]) await assert.rejects(readSchedule(payload), { message: 'WEB_OWNER_MISMATCH' })
  const raw = await readSchedule({ profile: { xsxx }, data: { kbList: [{ ...lesson, studentId: student }] } })
  assert.equal(webScheduleStudent(raw), '')
  assert.deepEqual(JSON.parse(raw), { kbList: [lesson] })
})

test('Web timetable keeps bounds, rejects ambiguous branches and classifies malformed results', async () => {
  for (const payload of [
    '{', { data: '{bad' }, { data: 'null' }, { kbList: [] }, { kbList: [null] },
    { kbList: Array(301).fill(lesson) }, { data: [{ kbList: [lesson] }, { kbList: [lesson] }] },
    { data: { data: { data: { data: { data: { data: { kbList: [lesson] } } } } } } },
    { kbList: [lesson], extra: 'x'.repeat(QUERY_LIMIT) },
  ]) await assert.rejects(readSchedule(payload), { message: 'INVALID_RESPONSE' })
  await assert.rejects(readSchedule({ data: '<html>login</html>' }), { message: 'SESSION_REQUIRED' })
  let active = true
  await assert.rejects(fetchCourses({
    active: () => active,
    async read() { active = false; return JSON.stringify({ kbList: [lesson] }) },
  }, 2026, 1), { message: 'SESSION_CHANGED' })
})

test('Chaoxing projection keeps valid Android term/class/bell metadata but never copies account metadata', () => {
  const curriculum = {
    schoolYear: '2026-2027', semester: '第2学期', class_name: '合成课堂A', firstWeekDate: 1803801600000,
    currentWeek: 1, maxWeek: 18, userName: 'PRIVATE_SYNTHETIC_ACCOUNT',
    lessonTimeConfigArray: Array.from({ length: 13 }, (_, i) => (i + 6) + ':10–' + (i + 6) + ':55'),
  }
  const page = () => JSON.stringify({ result: 1, data: { curriculum, lessonArray: [
    { name: '合成课程', dayOfWeek: 1, beginNumber: 1, length: 2 },
  ] } })
  const valid = normalizeLearningPage(page())
  const output = JSON.parse(valid)
  assert.equal(output.xnm, 2026)
  assert.equal(output.xqm, 12)
  assert.equal(output.firstWeekDate, curriculum.firstWeekDate)
  assert.equal(output.kbList[0].className, curriculum.class_name)
  assert.equal(output.lessonTimeConfigArray[0], '06:10-06:55')
  assert.equal(output.lessonTimeConfigArray.length, 13)
  assert.doesNotMatch(valid, /PRIVATE_SYNTHETIC_ACCOUNT/)
  curriculum.lessonTimeConfigArray[5] = '06:90-06:11'
  assert.equal(JSON.parse(normalizeLearningPage(page())).lessonTimeConfigArray, undefined)
})
