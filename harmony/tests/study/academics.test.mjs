// Node 24. The pure models, import flow and exam adapter are real .ets code.
// Portal and disk boundaries remain offline doubles; no school login is tested.
import { strict as assert } from 'node:assert'
import { existsSync, readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { test } from 'node:test'
import { compileFunction } from 'node:vm'

const dir = new URL('../../entry/src/main/ets/features/study/', import.meta.url)
const fixtures = new URL('../../../app/src/test/resources/', import.meta.url)
const load = name => readFileSync(new URL(name, fixtures), 'utf8')
const source = ['StudyModel', 'StudyVault', 'StudyStore', 'AcademicData', 'LearningParser', 'AcademicParser',
  'AcademicFeed', 'AcademicBook', 'AcademicStore', 'ExamSummary', 'ParityRoutes']
  .map(name => readFileSync(new URL(name + '.ets', dir), 'utf8'))
  .join('\n').replace(/^import \{[^}]+\} from .+$/gm, '').replace(/^export /gm, '')
const start = compileFunction(stripTypeScriptTypes(source) +
  '\nreturn { AcademicBook, AcademicTerm, academicQuery, schoolClock, schoolTerm, parseAcademic, academicTotals,' +
  ' parseCampusTime, coursework, courseChanges, parseLearningPage, fetchAcademic, fetchWebGrades, replaceSet, clearSet, markNotice, markCoursework,' +
  ' findSet, decodeAcademics, encodeAcademics, importDigest, clearImports, readAcademics, saveAcademics, readUpcomingExams, recentTerms, termCaption, termChip, learningDestination, academicTitle }',
  ['preferences', 'AppStorage'], { filename: 'academics-host.ets' })
const { AcademicBook, AcademicTerm, academicQuery, schoolClock, schoolTerm, parseAcademic, academicTotals,
  parseCampusTime, coursework, courseChanges, parseLearningPage, fetchAcademic, fetchWebGrades, replaceSet, clearSet, markNotice, markCoursework,
  findSet, decodeAcademics, encodeAcademics, importDigest, clearImports, recentTerms, termCaption, termChip, learningDestination, academicTitle } = start(undefined, undefined)
const current = new AcademicTerm(2026, 1)
const now = Date.parse('2026-10-23T15:45:00+08:00')
const raw = value => JSON.stringify(value)
const notices = list => raw({ status: true, notices: { list, lastPage: true } })
const message = (id, text, ref, time = '2026-10-21 10:00') => ({
  id, title: '作业通知', content: text, completeTime: time, createrName: '老师',
  attachment: raw([{ att_web: { title: '练习', url: 'https://example.org/?taskrefId=' + ref + '&token=no', examOrWork: 'work' } }])
})

test('semester selection and Zhengfang query scope; no arbitrary read/write target', () => {
  assert.deepEqual(schoolTerm(new Date("2027-02-03T00:00+08:00")), new AcademicTerm(2026, 1))
  assert.deepEqual(schoolTerm(new Date("2027-03-01T00:00+08:00")), new AcademicTerm(2026, 2))
  assert.deepEqual(schoolTerm(new Date("2027-09-01T00:00+08:00")), new AcademicTerm(2027, 1))
  assert.match(academicQuery('grades', 2026, 1).form, /xnm=2026&xqm=3&/)
  assert.match(academicQuery('exams', 2026, 2).form, /xqm=12&/)
  assert.match(academicQuery('selected', 2026, 3).form, /xkxqm=16$/)
  assert.equal(academicQuery('overview', 2026, 1).method, 'GET')
  assert.equal(academicQuery('notices', 2026, 2).origin, 'https://notice.chaoxing.com')
  assert.throws(() => academicQuery('selectCourse', 2026, 2), /UNSUPPORTED/)
  assert.throws(() => academicQuery('grades', 2026, 0), /INVALID_TERM/)
  assert.throws(() => academicQuery('notices', 2026, 2, 'folder&other=x'), /INVALID_CURSOR/)
})

test('wrapped grades: official zero suppresses fallback, withheld points remain null', () => {
  const data = parseAcademic(raw({ xnm: '2025', xqm: '12', data: raw({ items: [
    { kcmc: '高数', cj: '５５', xf: '2', jd: 0, xm: '不要保存姓名' },
    { KCMC: '英语', CJ: '60分', XF: 2 }, { kcmc: '体育', cj: '优秀', xf: 1 }
  ] }) }), 'grades', current)
  assert.deepEqual([data.year, data.semester, data.fallback, data.rows[0].point, data.rows[1].point], [2025, 2, false, '0', ''])
  assert.equal(raw(data).includes('不要保存姓名'), false)
  assert.deepEqual({ ...academicTotals(data.rows) }, { credits: 5, passed: 2, average: '57.50', gpa: '0.00' })
})

test('fallback GPA excludes letter grades and withheld scores', () => {
  const data = parseAcademic(raw({ rows: [{ courseName: 'A', grade: '85.5', credit: 2 },
    { title: 'B', score: 50, credit: 1 }, { title: 'C', score: '优秀', credit: 1 },
    { title: 'D', score: '未录入', credit: 1 }] }), 'grades', current)
  assert.equal(data.fallback, true)
  assert.deepEqual(data.rows.map(r => r.point), ['3.55', '0', '', ''])
  assert.equal(academicTotals(data.rows).average, '73.67')
  assert.equal(academicTotals(data.rows).gpa, '2.37')
  assert.equal(parseAcademic('{"items":[]}', 'grades', current).rows.length, 0)
  assert.equal(academicTotals([]).gpa, '—')
})

test('HTML grouped headers and aliases; login or error pages never become empty data', () => {
  const html = '<table><tr><th rowspan="2">课程<br>名称</th><th colspan="2">成绩</th><th rowspan="2">学分</th></tr>' +
    '<tr><th>成绩</th><th>绩点</th></tr><tr><td><b>测试</b></td><td>９０</td><td>4</td><td>3</td></tr></table>'
  const r = parseAcademic(html, 'grades', current).rows[0]
  assert.deepEqual([r.title, r.credit, r.point, r.grade], ['测试', '3', '4', '90'])
  assert.throws(() => parseAcademic('<html><input type="password"></html>', 'grades'), /SESSION_REQUIRED/)
  assert.throws(() => parseAcademic('<p>暂不可用</p>', 'grades'), /NO_GRADE_TABLE/)
  assert.throws(() => parseAcademic('{"msg":"failed"}', 'grades'), /MISSING_ITEMS/)
  assert.throws(() => parseAcademic('{"items":[{}]}', 'grades'), /MISSING_TITLE/)
})

test('exams, selected courses, blocks, notices, study overview use supported fields only', () => {
  const exam = parseAcademic(raw({ items: [{ kcmc: '高数', kssj: '2026年12月25日 9:00-11:30', cdmc: '图书楼', zwh: 13 }] }), 'exams')
  assert.equal(exam.rows[0].time, '2026-12-25 09:00–11:30')
  assert.equal(exam.rows[0].seat, '13')
  assert.equal(parseAcademic('[{"kcmc":"声乐","jxdd":"礼堂"}]', 'selected').rows[0].place, '礼堂')
  assert.equal(parseAcademic('{"tmpList":[{"kcmc":"课","jxbrl":"100","yxzrs":55}]}', 'blocks').rows[0].detail, '已选 55 / 容量 100')
  const news = parseAcademic(raw({ items: [{ xxbt: '教学通知', xxnr: '<b>调课</b>：明天', cjsj: '2026-10-22' }] }), 'news')
  assert.equal(news.rows[0].category, '调课')
  const over = parseAcademic('<p>学号 123456</p>平均学分绩点：3.56 要求学分 140 获得学分 52 未通过 2 门 通过 10 门', 'overview')
  assert.deepEqual(over.rows.map(r => r.detail), ['3.56', '140', '52', '10', '2'])
  assert.throws(() => parseAcademic('<p>学号 123456</p>', 'overview'), /NO_OVERVIEW/)
})

test('only attachment-backed assignments count; exact deadline wins over newer reminder', () => {
  const data = parseLearningPage(notices([
    message(1, '课程名称：数学<br>作业名称：练习<br>截止时间：2026-10-24 12:00<script>alert(1)</script>', 'x'),
    message(2, '你的作业还有3小时就要结束', 'x', '2026-10-22 12:00'),
    { id: 3, title: '老师说作业', content: '不是任务', isread: '1' }
  ]), now)
  assert.equal(data.rows.length, 3)
  assert.equal(data.rows[2].unread, false)
  assert.equal(raw(data).includes('token=no'), false)
  assert.equal(raw(data).includes('alert'), false)
  const tasks = coursework(data.rows, now)
  assert.equal(tasks.length, 1)
  const t = tasks[0]
  assert.deepEqual([t.reminders, t.course, t.status, t.estimated, t.notSubmitted, schoolClock(t.deadline)],
    [2, '数学', '24 小时内截止', false, false, '2026-10-24 12:00'])
})

test('estimated deadlines, new-year short dates, Shanghai time and invalid clocks', () => {
  const page = parseLearningPage(notices([message(1, '仍未提交；还有39个小时57分就要结束', 123, '2026-12-31 20:00')]))
  const task = coursework(page.rows, now)[0]
  assert.equal(task.estimated, true)
  assert.equal(task.notSubmitted, true)
  assert.equal(schoolClock(task.deadline), '2027-01-02 11:57')
  const ref = parseCampusTime('2026-12-30 12:00')
  assert.equal(schoolClock(parseCampusTime('01-02 12:00', ref, true)), '2027-01-02 12:00')
  assert.equal(parseCampusTime('2026-02-29 15:30'), 0)
  assert.equal(parseCampusTime('2026-12-31 29:30'), 0)
  assert.equal(parseCampusTime('2026-10-23 15:45'), now)
})

test('paging deduplicates cursors, rejects malformed envelopes, aborts on account change', async () => {
  let count = 0
  const feed = { active: () => true, read: async () => {
    count++
    return raw({ status: true, notices: { list: [{ id: 'one', title: '公告' }], lastGetId: 'again' } })
  } }
  assert.equal((await fetchAcademic(feed, 'notices', current)).rows.length, 1)
  assert.equal(count, 2)
  assert.throws(() => parseLearningPage('{"status":true,"notices":{}}'), /INVALID_ROWS/)
  assert.throws(() => parseLearningPage('{"status":false,"msg":"登录失效"}'), /SESSION_REQUIRED/)
  let active = true
  await assert.rejects(fetchAcademic({ active: () => active, read: async () => { active = false; return notices([]) } },
    'notices', current), /SESSION_CHANGED/)
  await assert.rejects(fetchAcademic({ active: () => true, read: async () => '{"xnm":2025,"items":[]}' },
    'grades', current), /TERM_MISMATCH/)
})

test('notice archives and reads are local; semester history and opt-in merge', () => {
  const data = parseAcademic(notices([{ id: 'a', title: '第一条' }]), 'notices')
  const book = replaceSet(new AcademicBook(), data)
  const archived = markNotice(book, 'notices', data.rows[0].key, 'archive')
  assert.equal(book.sets[0].rows[0].archived, false)
  assert.equal(archived.sets[0].rows[0].unread, false)
  const next = parseAcademic(notices([{ id: 'b', title: '第二条' }]), 'notices')
  assert.equal(replaceSet(archived, next).sets[0].rows.length, 1)
  assert.equal(replaceSet(archived, next, true).sets[0].rows.length, 2)
  const restored = markNotice(archived, 'notices', data.rows[0].key, 'restore')
  assert.equal(restored.sets[0].rows[0].archived, false)
  let saved = replaceSet(archived, parseAcademic('{"items":[]}', 'grades', current))
  saved = replaceSet(saved, parseAcademic('{"items":[]}', 'grades', new AcademicTerm(2025, 2)))
  assert.equal(saved.sets.length, 3)
  assert.equal(findSet(saved, 'grades', current).year, 2026)
  assert.equal(clearSet(saved, data).sets.length, 2)
  assert.deepEqual(decodeAcademics(encodeAcademics(saved)), JSON.parse(raw(saved)))
  assert.throws(() => decodeAcademics('{"schema":2,"sets":[]}'), /INVALID_ACADEMICS/)
})

test('exam summaries deduplicate without inventing dates; stale writes cannot erase exams', async () => {
  const keys = new Map()
  const revisions = []
  const prefs = { getPreferences: async (_, {name}) => ({
    get: async (key, fallback) => keys.get(name + key) ?? fallback,
    put: async (key, next) => { keys.set(name + key, next) },
    flush: async () => {}
  }) }
  const api = start(prefs, { get: key => revisions.findLast(item => item[0] === key)?.[1], setOrCreate: (key, value) => revisions.push([key, value]) })
  const source = raw({ items: [{ kcmc: '英语', kssj: '2026-12-20 10:00-12:00', cdmc: 'B101' },
    { kcmc: '英语', kssj: '2026-12-20 10:00-12:00', cdmc: 'B101' }, { kcmc: '语文', kssj: '时间待定' }] })
  const snapshot = replaceSet(new AcademicBook(), parseAcademic(source, 'exams'))
  const owner = 'a'.repeat(32)
  const other = 'b'.repeat(32)
  await api.saveAcademics({}, snapshot) // Legacy preview, must not leak into the new agenda.
  assert.deepEqual(await api.readUpcomingExams({}), [])
  assert.deepEqual(await api.readUpcomingExams({}, other), [])
  await api.saveAcademics({}, snapshot, owner)
  await assert.rejects(api.saveAcademics({}, snapshot, owner), /STALE_SET/)
  await assert.rejects(api.saveAcademics({}, snapshot, 'student-id-raw'), /SESSION_REQUIRED/)
  assert.deepEqual(revisions, [['nishiAcademicRevision', 1], ['nishiAcademicRevision', 2]])
  const exams = await api.readUpcomingExams({}, owner)
  assert.equal(exams.length, 1)
  assert.deepEqual({ ...exams[0] }, { date: '2026-12-20', time: '10:00–12:00', place: 'B101', title: '英语' })
})

test('Android GradeParser four synthetic HTML fixtures retain weighted averages and empty rows',
  { skip: !existsSync(new URL('grades/zfn_grades.html', fixtures)) }, () => {
    const get = file => parseAcademic(load('grades/' + file + '_grades.html'), 'grades')
    const standard = get('zfn')
    assert.equal(standard.rows.length, 4)
    assert.equal(standard.rows[0].point, '4.2')
    assert.equal(standard.rows[0].grade, '92')
    assert.equal(standard.rows[2].grade, '')
    const fallback = get('fallback')
    assert.equal(fallback.rows.length, 6)
    assert.equal(academicTotals(fallback.rows).average, '72.80')
    assert.equal(academicTotals(fallback.rows).gpa, '2.10')
    assert.equal(academicTotals(get('letter').rows).passed, 5)
    assert.equal(get('empty').rows.length, 0)
  })

test('Android synthetic corpus: 13 notices → 6 tasks, two long exams, five changes',
  { skip: !existsSync(new URL('xuexitong-notices.json', fixtures)) }, () => {
    const data = parseLearningPage(load('xuexitong-notices.json'), now)
    assert.equal(data.rows.length, 13)
    const tasks = coursework(data.rows, now)
    assert.equal(tasks.length, 6)
    assert.deepEqual(tasks.filter(t => t.kind === 'work').map(t => t.title), ['第一章作业', '上机实验作业2', '第五章作业', '第二章作业'])
    assert.equal(tasks.filter(t => t.longWindow).length, 2)
    const changes = courseChanges(data.rows)
    assert.equal(changes.length, 5)
    assert.deepEqual(changes.map(c => c.kind), ['调课', '调课', '互调', '停课', '请核对课表'])
    assert.equal(changes[0].date, '2026-09-23')
    assert.equal(changes[0].place, '示例楼A101')
    assert.equal(changes[1].date, '2026-10-17')
    assert.equal(changes[0].start, 3)
    assert.equal(changes[0].end, 5)
  })

test('exam range never confuses a hyphen in its starting date with a range separator', () => {
  const make = content => ({ id: '1', title: '考试通知', content, timeText: '2026-12-12 14:30', attachmentKind: 'exam' })
  const full = parseLearningPage(raw([make('考试时间：2026-12-17 09:00 至 2026-12-17 11:30')]))
  assert.equal(schoolClock(coursework(full.rows, now)[0].deadline), '2026-12-17 11:30')
  const short = parseLearningPage(raw([make('考试时间：2026-12-17 09:00 - 01-05 23:59')]))
  assert.equal(schoolClock(coursework(short.rows, now)[0].deadline), '2027-01-05 23:59')
  const announcement = parseLearningPage(notices([{ title: '课程公告', content: '请先登录学校官网' }]))
  assert.equal(announcement.rows.length, 1)
})

test('import digest excludes archived messages; full clear is scoped and revisioned', () => {
  const first = replaceSet(new AcademicBook(), parseAcademic(notices([{ id: '1', title: '作业' }, { id: '2', title: '调课' }]), 'notices', current, now))
  const next = markNotice(first, 'notices', first.sets[0].rows[0].key, 'archive')
  const prior = replaceSet(next, parseAcademic('{"items":[{"kcmc":"数学","cj":85}]}', 'grades', current, now))
  assert.deepEqual({ ...importDigest(prior) }, { totalSets: 2, gradeCount: 1, examCount: 0, unread: 1, noticeCount: 1, lastImported: now })
  const cleared = clearImports(prior)
  assert.equal(cleared.revision, prior.revision + 1)
  assert.equal(cleared.sets.length, 0)
  assert.equal(prior.sets.length, 2)
})

test('Android 1.3.2 learning/tool routes cannot reveal old manual grades, tasks or note pages', () => {
  assert.deepEqual(['grades', 'overview', 'exams', 'news', 'selected', 'blocks', 'export'].map(academicTitle),
    ['成绩', '学业生涯', '考试信息', '通知消息', '已选课程', '板块课', '导出 PDF'])
  assert.equal(learningDestination('news'), 'news')
  for (const path of ['tasks', 'note', 'notes', 'notices', 'manual', 'https://example.org']) {
    assert.equal(learningDestination(path), '')
  }
  const times = recentTerms(current, current, [new AcademicTerm(2026, 1), new AcademicTerm(2021, 2)])
  assert.equal(times.length, 11)
  assert.equal(termCaption(times[0]), '2026-2027学年 第1学期')
  assert.deepEqual(times.slice(0, 3).map(termChip), ['26-27 第1学期', '25-26 夏季', '25-26 第2学期'])
})

test('Android grade Web fallback only queries the two original POST paths and rejects changed terms', async () => {
  const called = []
  const grades = await fetchWebGrades({ active: () => true, async read(query) {
    called.push(query.origin + query.path)
    if (called.length === 1) return '{broken'
    return raw({ xnm: '2026', xqm: '3', items: [{ kcmc: '原版成绩', cj: 88, xf: 2 }] })
  }}, current)
  assert.equal(grades.rows[0].title, '原版成绩')
  assert.deepEqual(called, [
    'https://jwgl.zznu.edu.cn/jwglxt/cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005',
    'https://jwgl.zznu.edu.cn/jwglxt/cjcx/cjcx_cxDgXscj.html?doType=query&gnmkdm=N305005'
  ])
  let count = 0
  await assert.rejects(fetchWebGrades({ active: () => true, async read() {
    count++
    return raw({ xnm: '2026', xqm: '12', items: [] })
  }}, current), /TERM_MISMATCH/)
  assert.equal(count, 1)
})

test('only Android notice actions are persisted locally and carried across same-owner refreshes', () => {
  const original = parseAcademic(notices([{ id: 'first', title: '第一条' }, { id: 'second', title: '第二条' }]), 'notices')
  const saved = replaceSet(new AcademicBook(), original)
  const completed = markCoursework(saved, '作业-1', true)
  const marked = markNotice(completed, 'notices', original.rows[0].key, 'read')
  const archived = markNotice(marked, 'notices', '', 'archiveRead')
  const refresh = replaceSet(archived, original, true)
  assert.deepEqual(refresh.doneTaskKeys, ['作业-1'])
  assert.deepEqual(refresh.sets[0].rows.map(row => [row.archived, row.unread]), [[true, false], [false, true]])
  assert.deepEqual(markCoursework(refresh, '作业-1', false).doneTaskKeys, [])
  assert.deepEqual(clearImports(refresh).doneTaskKeys, [])
})
