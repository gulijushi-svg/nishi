import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import {
  WEB_TIMETABLE_URL, fetchCourses, normalizeLearningPage, parseWebTimetableTerm, readTimetableTermScript,
} from '../../entry/src/main/ets/features/schedule/PortalProtocol.ts'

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
