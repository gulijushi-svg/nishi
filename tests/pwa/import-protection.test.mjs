import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import {
  ImportRowsError, formatWeeks, parseCourses, parseGrades, parseImportPayload, parseSections, parseWeeks,
} from '../../pwa/import.js'
import { BACKUP, STORAGE_KEY, emptyState, exampleState, readStoredState, restore } from '../../pwa/data.js'
import {
  backupStateForExport, mergeAcademicVaults, normalizeAcademicVault,
} from '../../pwa/server/academicState.mjs'

const course = { name: '线性代数', place: 'A-203', teacher: '陈立群', campus: '东校区', dayOfWeek: 2, startPeriod: 1, endPeriod: 2, weeks: [1, 2, 3] }
const grade = { title: '高等数学', grade: '88', credit: 3, gradePoint: 3.0 }
const sample = exampleState('2027-01-01')
const manual = { ...sample.courses[0], name: '自选课', source: 'manual' }
delete manual.sample
const manualGrade = { title: '手工成绩', grade: '88', credit: 3, gradePoint: 3.0, source: 'manual' }

const zfCourse = { kcmc: '数据结构', xqj: '1', jcs: '1-2', zcd: '1-8周(单)', cdmc: '明科楼 713', xm: '韦国强', xqmc: '东校区' }

function problemsOf(fn) {
  try {
    fn()
  } catch (error) {
    assert.ok(error instanceof ImportRowsError, `expected ImportRowsError, got ${error?.message}`)
    return error
  }
  assert.fail('expected the import to be rejected')
}

test('the strict UI entry classifies bare arrays, nested data, courses, kbList, grades and items', () => {
  const bare = parseImportPayload([{ ...course }])
  assert.equal(bare.kind, 'courses')
  assert.deepEqual(bare.courses, [course])
  assert.equal(parseImportPayload([course]).kind, 'courses')
  assert.equal(parseImportPayload([{ kcmc: '数据结构', xqj: 1, jcs: '1-2', zcd: '1-8周' }]).kind, 'courses')
  const gradeBare = parseImportPayload([{ ...grade }])
  assert.equal(gradeBare.kind, 'grades')
  assert.deepEqual(gradeBare.grades, [{ ...grade, gradePoint: 3 }])

  for (const payload of [
    { grades: [{ ...grade }] },
    { records: [{ title: '高等数学', grade: '88', credit: '3', gradePoint: '3.0' }] },
    { items: [{ kcmc: '数据结构', cj: '94', xf: '4', jd: '4.4' }] },
    [{ title: '形势与政策', grade: '55', credit: 1 }],
  ]) {
    const parsed = parseImportPayload(payload)
    assert.equal(parsed.kind, 'grades', JSON.stringify(payload))
    assert.equal(parsed.grades.length, 1)
    assert.deepEqual(parsed.courses, [])
  }

  const nested = parseImportPayload({ data: { kbList: [zfCourse] } })
  assert.equal(nested.kind, 'courses')
  assert.equal(nested.courses[0].name, '数据结构')
  assert.deepEqual(nested.courses[0].weeks, [1, 3, 5, 7])

  const nestedString = parseImportPayload({ code: '1', data: JSON.stringify({ items: [{ kcmc: '大学体育', cj: '通过', xf: '1', jd: '-' }] }) })
  assert.equal(nestedString.kind, 'grades')
  assert.deepEqual([nestedString.grades[0].grade, nestedString.grades[0].gradePoint], ['通过', null])

  const stringCourses = parseImportPayload(JSON.stringify({ data: JSON.stringify({ courses: [course] }) }))
  assert.equal(stringCourses.kind, 'courses')

  const stringArray = parseImportPayload(JSON.stringify({ data: JSON.stringify([{ title: '英语', grade: '优', credit: 2 }]) }))
  assert.equal(stringArray.kind, 'grades')

  // Format markers inside the JSON are never used to guess the kind.
  const gradeWithCourseWords = parseImportPayload({ grades: [{ title: '数据结构', grade: '未识别到有效课程', credit: 2 }] })
  assert.equal(gradeWithCourseWords.kind, 'grades')
  assert.equal(gradeWithCourseWords.grades[0].grade, '未识别到有效课程')
  const courseNamedGrades = parseImportPayload({ courses: [{ ...course, name: '成绩单解读' }] })
  assert.equal(courseNamedGrades.kind, 'courses')
})

test('normal grades (Zhengfang jd "-", numeric 0, level text) and original course formats stay valid', () => {
  const grades = parseImportPayload({
    items: [
      { kcmc: '数据结构', cj: '94', xf: '4', jd: '4.4' },
      { kcmc: '大学体育', cj: '通过', xf: '1', jd: '-' },
      { kcmc: '形势与政策', cj: '55', xf: '1', jd: '0' },
      { kcmc: '程序实践', cj: 0, xf: 2, jd: 0 },
      { kcmc: '劳动教育', cj: '优秀', xf: '0.5', jd: '—' },
    ],
  })
  assert.deepEqual(grades.grades.map(g => g.grade), ['94', '通过', '55', '0', '优秀'])
  assert.deepEqual(grades.grades.map(g => g.gradePoint), [4.4, null, 0, 0, null])
  const mine = parseImportPayload({ grades: [{ title: '实验', grade: 0, credit: 0, gradePoint: 0 }, { title: '论文', grade: '良好', credit: '1.5', gradePoint: '' }] })
  assert.deepEqual(mine.grades.map(g => [g.grade, g.credit, g.gradePoint]), [['0', 0, 0], ['良好', 1.5, null]])

  // The public parsers keep their original lenient compatibility.
  assert.equal(parseCourses({ courses: [course, { name: '缺周次' }] }).length, 1)
  assert.equal(parseCourses({ courses: [{ ...course, startPeriod: '1', endPeriod: '2', dayOfWeek: '2' }, course] }).length, 1)
  assert.equal(parseCourses({ kbList: [{ kcmc: '', xqj: 9, jcs: '1-2' }, zfCourse] }).length, 1)
  assert.deepEqual(parseCourses({ kbList: [zfCourse] })[0].weeks, [1, 3, 5, 7])
  assert.equal(parseGrades({ items: [{ kcmc: '无成绩' }, { kcmc: '数据结构', cj: '94', xf: '4', jd: '4.4' }] }).length, 1)
  assert.equal(parseWeeks('{第1-4周}').length, 4)
  assert.equal(formatWeeks([1, 2, 3]), '1-3')
  assert.deepEqual(parseSections('0102'), [[1, 2]])
})

test('empty lists are rejected and never become a zero-row replacement', () => {
  for (const payload of [{ courses: [] }, { kbList: [] }, { kbxx: [] }, { data: { courses: [] } }, { data: JSON.stringify({ kbList: [] }) }]) {
    assert.throws(() => parseImportPayload(payload), /课程列表为空/, JSON.stringify(payload))
  }
  assert.throws(() => parseImportPayload([]), /空|无法识别/)
  for (const payload of [{ grades: [] }, { records: [] }, { items: [] }, { data: { items: [] } }]) {
    assert.throws(() => parseImportPayload(payload), /空/, JSON.stringify(payload))
  }
  assert.throws(() => parseImportPayload({ hello: 'world' }), /courses|kbList|grades/)
  assert.throws(() => parseImportPayload({ grades: [grade], courses: [course] }), /同时包含/)
})

test('mixed damaged courses are rejected before coercion with totals, original rows and reasons', () => {
  const rows = [
    course,
    { ...course, dayOfWeek: 8 },
    { ...course, place: { room: 'A' } },
    { ...course, dayOfWeek: [2] },
    { ...course, name: '' },
    { ...course, startPeriod: true },
    { ...course, weeks: [true] },
  ]
  const error = problemsOf(() => parseImportPayload({ courses: rows }))
  assert.equal(error.kind, '课程')
  assert.equal(error.total, 7)
  assert.equal(error.invalid, 6)
  assert.deepEqual(error.rows, [2, 3, 4, 5, 6, 7])
  assert.deepEqual(error.problems.map(p => p.index), [2, 3, 4, 5, 6, 7])
  assert.match(error.problems[0].reason, /星期/)
  assert.match(error.problems[1].reason, /教室/)
  assert.match(error.problems[3].reason, /课程名称/)
  assert.match(error.problems[4].reason, /节次/)
  assert.match(error.problems[5].reason, /周次/)
  assert.match(error.message, /共 7 条/)
  assert.match(error.message, /6 条无效/)

  const weeksText = problemsOf(() => parseImportPayload({ courses: [{ ...course, weeksText: 'abc' }] }))
  assert.match(weeksText.problems[0].reason, /周次/)

  const zf = problemsOf(() => parseImportPayload({ kbList: [zfCourse, { ...zfCourse, xqj: 8 }, { ...zfCourse, jcs: [1] }] }))
  assert.deepEqual(zf.problems.map(p => p.index), [2, 3])
  assert.match(zf.problems[0].reason, /星期/)
  assert.match(zf.problems[1].reason, /节次/)
})

test('mixed damaged grades are rejected before coercion with totals, original rows and reasons', () => {
  const rows = [
    grade,
    { title: '对象成绩', grade: { value: 90 }, credit: 2 },
    { title: '负学分', grade: '80', credit: -1 },
    { title: '', grade: '80', credit: 2 },
    { title: '空成绩', grade: '  ', credit: 2 },
    { title: '数组绩点', grade: '80', credit: 2, gradePoint: [3] },
    { title: '布尔成绩', grade: true, credit: 2 },
    { title: null, grade: '80', credit: 2 },
  ]
  const error = problemsOf(() => parseImportPayload({ grades: rows }))
  assert.equal(error.kind, '成绩')
  assert.equal(error.total, 8)
  assert.equal(error.invalid, 7)
  assert.deepEqual(error.problems.map(p => p.index), [2, 3, 4, 5, 6, 7, 8])
  assert.match(error.problems[0].reason, /成绩/)
  assert.match(error.problems[1].reason, /学分/)
  assert.match(error.problems[2].reason, /课程名称/)
  assert.match(error.problems[3].reason, /成绩/)
  assert.match(error.problems[4].reason, /绩点/)
  assert.match(error.problems[5].reason, /成绩/)
  assert.match(error.problems[6].reason, /课程名称/)

  const zf = problemsOf(() => parseImportPayload({ items: [
    { kcmc: '数据结构', cj: '94', xf: '4', jd: '4.4' },
    { kcmc: '坏成绩', cj: { v: 1 }, xf: '4', jd: '4.4' },
    { kcmc: '负学分', cj: '90', xf: '-2', jd: '4' },
    { kcmc: '空值', cj: '', xf: '2', jd: '' },
    { kcmc: '', cj: '90', xf: '2', jd: '4' },
  ] }))
  assert.deepEqual(zf.problems.map(p => p.index), [2, 3, 4, 5])
  assert.match(zf.problems[1].reason, /学分/)
  assert.match(zf.problems[3].reason, /课程名称/)
})

test('backup courses reject array periods, [true] weeks, objects and array grades', () => {
  const hiddenGrade = { title: '数学', grade: '90', credit: 3, gradePoint: null }
  const owner = 'hidden-fixture'
  const pack = academicVault => ({ ...emptyState(), format: BACKUP, teachingAccount: 'fixture-A', academicVault })
  const intact = { courses: [manual], grades: [hiddenGrade] }
  const broken = [
    { courses: [{ ...manual, dayOfWeek: [2] }], grades: [] },
    { courses: [{ ...manual, startPeriod: [1] }], grades: [] },
    { courses: [{ ...manual, endPeriod: [2] }], grades: [] },
    { courses: [{ ...manual, weeks: [true] }], grades: [] },
    { courses: [], grades: [{ ...hiddenGrade, grade: { v: 90 } }] },
    { courses: [], grades: [{ ...hiddenGrade, credit: [3] }] },
  ]
  for (const entry of broken) {
    const backup = pack({ other: intact, [owner]: entry })
    const raw = JSON.stringify(backup)
    assert.throws(() => restore(backup), err => /备份.*损坏/.test(err.message) && !err.message.includes(owner))
    let damaged = false
    const recovered = readStoredState(backup, () => { damaged = true })
    assert.equal(damaged, true)
    assert.deepEqual(recovered.academicVault.other, intact)
    assert.equal(JSON.stringify(backup), raw)
  }
})

test('legacy backups with text weeks and numbers stay compatible; missing vault lists keep their error', () => {
  const legacy = { name: '旧手填课', dayOfWeek: '3', startPeriod: '2', endPeriod: '4' }
  const backup = {
    ...emptyState(), format: BACKUP,
    academicVault: { other: {
      courses: [{ ...legacy, weeksText: '1-3周' }, { ...legacy, weeks: ['1', '3'] }, { ...legacy, weeks: '1-4周' }],
      grades: [{ title: '数字成绩', grade: 92, credit: '2.0' }, { title: '等级成绩', grade: '合格', credit: 1, gradePoint: '0.0' }],
    } },
  }
  const parsed = restore(backup).academicVault.other
  assert.deepEqual(parsed.courses.map(c => c.weeks), [[1, 2, 3], [1, 3], [1, 2, 3, 4]])
  assert.deepEqual(parsed.grades.map(g => [g.grade, g.credit, g.gradePoint]), [['92', 2, null], ['合格', 1, 0]])
  assert.deepEqual(readStoredState(backup, () => assert.fail('legacy rows are valid')).academicVault.other, parsed)

  const missing = { ...emptyState(), format: BACKUP, academicVault: { 'secret-owner': { courses: [manual] } } }
  assert.throws(() => restore(missing), err => /备份.*损坏/.test(err.message) && !err.message.includes('secret-owner'))
  let damaged = false
  const recovered = readStoredState(missing, () => { damaged = true })
  assert.equal(damaged, true)
  assert.deepEqual(recovered.academicVault['secret-owner'], { courses: [manual], grades: [] })
  assert.deepEqual(recovered.academicVault.other, undefined)
})

test('a same-name hidden account in a backup never replaces the local account; new accounts are added', () => {
  const local = {
    A: { courses: [{ ...course, name: '本机课程', source: 'manual' }], grades: [{ title: '高等数学', grade: '88', credit: 3, gradePoint: 3.0, source: 'manual' }] },
  }
  const incomingWithValue = {
    A: { courses: [{ ...course, name: '旧备份课程', source: 'manual' }], grades: [{ title: '高等数学', grade: '60', credit: 3, gradePoint: 2.0, source: 'manual' }] },
    B: { courses: [{ ...course, name: '新账号课程', source: 'manual' }], grades: [{ title: '大学英语', grade: '75', credit: 2, gradePoint: 2.5, source: 'manual' }] },
  }
  const merged = mergeAcademicVaults(local, incomingWithValue)
  assert.equal(merged.A.grades[0].grade, '88')
  assert.equal(merged.A.courses[0].name, '本机课程')
  assert.equal(merged.B.grades[0].grade, '75')
  assert.deepEqual(Object.keys(merged).sort(), ['A', 'B'])

  // An empty hidden entry for an existing account keeps the local records too.
  const emptyIncoming = normalizeAcademicVault({ A: { courses: [], grades: [] }, C: { courses: [manual], grades: [] } })
  const mergedEmpty = mergeAcademicVaults(local, emptyIncoming)
  assert.equal(mergedEmpty.A.grades[0].grade, '88')
  assert.equal(mergedEmpty.A.courses[0].name, '本机课程')
  assert.deepEqual(mergedEmpty.C.courses.map(c => c.name), [manual.name])
})

const require = createRequire(new URL('../../pwa/package.json', import.meta.url))
const { JSDOM, VirtualConsole } = require('jsdom')
const { buildSync } = require('esbuild')
const app = buildSync({
  absWorkingDir: fileURLToPath(new URL('../../pwa/', import.meta.url)),
  entryPoints: ['src/main.tsx'],
  bundle: true, write: false, platform: 'browser', format: 'iife',
  jsx: 'automatic', jsxImportSource: 'preact',
  loader: { '.css': 'empty', '.png': 'empty', '.webp': 'empty' },
  define: { 'import.meta.env.PROD': 'false' },
}).outputFiles[0].text

function mount(t, raw, { route = 'study' } = {}) {
  const errors = []
  const console = new VirtualConsole()
  console.on('jsdomError', error => errors.push(error.cause || error))
  const { window: w } = new JSDOM('<div id="app"></div>', {
    url: 'https://pwa.test/#' + route, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console,
  })
  t.after(() => {
    w.close()
    assert.deepEqual(errors.map(e => e.stack), [])
  })
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  w.scrollTo = w.HTMLElement.prototype.scrollTo = () => {}
  w.TextEncoder = TextEncoder
  w.fetch = async () => Response.json({ ok: true, accounts: { teaching: { connected: false }, xuexitong: { connected: false }, water: { connected: false }, wash: { connected: false }, pocket: { connected: false } } })
  w.localStorage.setItem(STORAGE_KEY, raw)
  const wait = async fn => {
    const deadline = Date.now() + 4000
    while (Date.now() < deadline) {
      if (errors.length) throw errors[0]
      const result = fn()
      if (result) return result
      await delay(10)
    }
    assert.fail('Timed out waiting for ' + fn.toString())
  }
  const button = label => [...w.document.querySelectorAll('button')].find(el => el.textContent.includes(label))
  const click = async label => {
    const el = await wait(() => button(label))
    el.click()
    await delay(0)
  }
  let keepAlive
  const interval = w.setInterval.bind(w)
  w.setInterval = (fn, ms, ...args) => {
    if (ms === 15 * 60_000) keepAlive = fn
    return interval(fn, ms, ...args)
  }
  w.eval(app)
  return { w, wait, button, click, keepAlive: () => keepAlive, raw: () => w.localStorage.getItem(STORAGE_KEY) }
}

async function paste(ui, value) {
  if (!ui.w.document.querySelector('#cs-import-json')) await ui.click('粘贴 JSON 文本')
  const el = await ui.wait(() => ui.w.document.querySelector('#cs-import-json'))
  el.value = typeof value === 'string' ? value : JSON.stringify(value)
  el.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  await ui.click('解析并导入')
}

test('the import UI accepts normal grades and courses, blocks empty lists and lists invalid rows', async t => {
  const local = { ...emptyState(), onboarded: true, courses: [manual], grades: [manualGrade] }
  const ui = mount(t, JSON.stringify(local), { route: 'profile' })
  await ui.wait(() => ui.raw())
  await ui.click('导入课表、成绩或备份')

  // Grades that used to be misread as a course list.
  await paste(ui, { grades: [{ ...grade, gradePoint: 3.0 }] })
  await ui.wait(() => ui.button('确认替换'))
  await ui.click('确认替换')
  await ui.wait(() => JSON.parse(ui.raw()).grades[0].title === '高等数学')
  assert.equal(JSON.parse(ui.raw()).grades.length, 1)
  assert.deepEqual(JSON.parse(ui.raw()).courses, [manual])

  await ui.click('导入课表、成绩或备份')
  await paste(ui, { data: JSON.stringify({ items: [{ kcmc: '大学体育', cj: '通过', xf: '1', jd: '-' }] }) })
  await ui.wait(() => ui.button('确认替换'))
  await ui.click('确认替换')
  await ui.wait(() => JSON.parse(ui.raw()).grades[0].title === '大学体育')
  assert.equal(JSON.parse(ui.raw()).grades[0].gradePoint, null)

  // Empty lists never offer a zero-row replacement.
  const snapshot = ui.raw()
  for (const payload of [{ courses: [] }, { kbList: [] }, { records: [] }]) {
    await ui.click('导入课表、成绩或备份')
    const expected = payload.kbList ? /课程列表为空/ : payload.courses ? /课程列表为空/ : /成绩列表为空/
    await paste(ui, payload)
    await ui.wait(() => expected.test(ui.w.document.querySelector('.cs-import .cs-error')?.textContent || ''))
    assert.equal(ui.button('确认替换'), undefined)
    assert.equal(ui.raw(), snapshot)
  }

  // Mixed damaged grades: total, invalid count, original rows and reasons; nothing changes.
  await ui.click('导入课表、成绩或备份')
  await paste(ui, { grades: [grade, { title: '对象成绩', grade: { v: 90 }, credit: 2 }, { title: '负学分', grade: '80', credit: -1 }] })
  const box = await ui.wait(() => ui.w.document.querySelector('.cs-import-problems'))
  const text = box.textContent
  assert.match(text, /共 3 条/)
  assert.match(text, /其中 2 条无效/)
  assert.match(text, /第 2 条：/)
  assert.match(text, /第 3 条：/)
  assert.match(text, /学分/)
  assert.equal(ui.button('确认替换'), undefined)
  assert.equal(ui.raw(), snapshot)

  // Fixing the rows in the same textarea succeeds afterwards.
  const fixed = { grades: [grade, { title: '修正成绩', grade: '80', credit: 2 }] }
  const el = ui.w.document.querySelector('#cs-import-json')
  el.value = JSON.stringify(fixed)
  el.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  await ui.click('解析并导入')
  await ui.wait(() => ui.button('确认替换'))
  await ui.click('确认替换')
  await ui.wait(() => JSON.parse(ui.raw()).grades.length === 2)
  const snapshotAfterFix = ui.raw()

  // Mixed damaged courses report their own rows as well.
  await ui.click('导入课表、成绩或备份')
  await paste(ui, { courses: [course, { ...course, dayOfWeek: 8 }, { ...course, place: { room: 'A' } }] })
  const courseBox = await ui.wait(() => ui.w.document.querySelector('.cs-import-problems'))
  assert.match(courseBox.textContent, /课程共 3 条/)
  assert.match(courseBox.textContent, /其中 2 条无效/)
  assert.match(courseBox.textContent, /第 2 条：星期/)
  assert.match(courseBox.textContent, /第 3 条：教室/)
  assert.equal(ui.button('确认替换'), undefined)
  assert.equal(ui.raw(), snapshotAfterFix)
})

test('full backups reject malformed current records before any replacement', () => {
  const pack = { ...emptyState(), format: BACKUP, grades: [grade], courses: [course] }
  for (const key of ['title', 'grade', 'credit', 'gradePoint']) {
    assert.throws(() => restore({ ...pack, grades: [{ ...grade, [key]: {} }] }), /成绩/)
  }
  for (const key of ['dayOfWeek', 'startPeriod', 'endPeriod', 'campus', 'teacher', 'place', 'weeks']) {
    assert.throws(() => restore({ ...pack, courses: [{ ...course, [key]: key === 'weeks' ? [true] : [2] }] }), /课程/)
  }
  assert.equal(parseImportPayload([{ kcmc: '数据结构', cj: 0, jd: '-', xf: 3 }]).grades[0].grade, '0')
  assert.throws(() => parseImportPayload({ items: [{ kcmc: '数据结构', cj: 90, jd: {} }] }), ImportRowsError)
})

test('restoring a legacy backup keeps the local grade 88, adds new accounts, and exports without other accounts', () => {
  const local = {
    ...emptyState(), onboarded: true, teachingAccount: 'fixture-A',
    courses: [{ ...course, name: '本机课程', source: 'manual' }],
    grades: [{ title: '高等数学', grade: '88', credit: 3, gradePoint: 3.0, source: 'manual' }],
    academicVault: { 'hidden-other': { courses: [manual], grades: [{ title: '其他账号成绩', grade: '70', credit: 1, gradePoint: 1 }] } },
  }
  const backup = {
    ...emptyState(), format: BACKUP, teachingAccount: 'fixture-A',
    courses: [course], grades: [grade],
    academicVault: {
      'fixture-A': { courses: [], grades: [{ title: '高等数学', grade: '60', credit: 3, gradePoint: 2.0, source: 'manual' }] },
      'hidden-other': { courses: [], grades: [] },
      'hidden-new': { courses: [{ ...course, name: '补入课程', source: 'manual' }], grades: [] },
    },
  }
  const restored = restore(backup)
  const merged = mergeAcademicVaults(local.academicVault, restored.academicVault)
  assert.equal(merged['fixture-A'].grades[0].grade, '60', 'a new account from the backup is added')
  assert.equal(merged['hidden-other'].grades[0].grade, '70', 'same-name hidden account keeps its local records')
  assert.deepEqual(merged['hidden-other'].courses.map(c => c.name), [manual.name])
  assert.deepEqual(merged['hidden-new'].courses.map(c => c.name), ['补入课程'])

  // The current account's visible grade is what the restore keeps locally.
  const localCurrent = { ...local, academicVault: { 'fixture-A': { courses: [], grades: [{ title: '高等数学', grade: '88', credit: 3, gradePoint: 3.0, source: 'manual' }] } } }
  const mergedCurrent = mergeAcademicVaults(localCurrent.academicVault, restore({
    ...backup, academicVault: { 'fixture-A': { courses: [], grades: [{ title: '高等数学', grade: '60', credit: 3, gradePoint: 2.0, source: 'manual' }] } },
  }).academicVault)
  assert.equal(mergedCurrent['fixture-A'].grades[0].grade, '88')
  const exported = backupStateForExport({ ...restored, academicVault: merged })
  const json = JSON.stringify(exported)
  assert.equal('academicVault' in exported, false)
  for (const secret of ['hidden-other', 'hidden-new', '其他账号成绩', '补入课程']) assert.equal(json.includes(secret), false, secret)
})

test('the import sheet blocks a damaged vault before confirmation and keeps the original error wording', async t => {
  const owner = 'hidden-fixture'
  const intact = { courses: [manual], grades: [{ title: '数学', grade: '90', credit: 3, gradePoint: null }] }
  const local = { ...emptyState(), onboarded: true, courses: [manual], grades: [manualGrade], academicVault: { [owner]: intact } }
  const ui = mount(t, JSON.stringify(local), { route: 'profile' })
  await ui.wait(() => JSON.parse(ui.raw()).academicVault?.[owner])
  await ui.click('导入课表、成绩或备份')
  const before = ui.raw()
  for (const entry of [{ courses: [{ ...manual, dayOfWeek: [2] }], grades: [] }, { courses: [], grades: [{ title: '数学', grade: { v: 1 }, credit: 3 }] }, { courses: [manual] }]) {
    await paste(ui, { ...emptyState(), format: BACKUP, teachingAccount: 'fixture-A', academicVault: { [owner]: entry } })
    const error = await ui.wait(() => ui.w.document.querySelector('.cs-error'))
    assert.match(error.textContent, /备份.*损坏/)
    assert.equal(error.textContent.includes(owner), false)
    assert.equal(ui.button('确认替换'), undefined)
    assert.equal(ui.raw(), before)
  }
  await paste(ui, { ...emptyState(), format: BACKUP, teachingAccount: 'fixture-A', academicVault: { B: intact } })
  await ui.click('确认替换')
  await ui.wait(() => JSON.parse(ui.raw()).academicVault?.B)
  const saved = JSON.parse(ui.raw())
  assert.deepEqual(saved.academicVault[owner], intact)
  assert.deepEqual(saved.academicVault.B, intact)
})

test('the import sheet uses the strict entry instead of matching error text', () => {
  const source = fs.readFileSync(new URL('../../pwa/src/views/CourseSheets.tsx', import.meta.url), 'utf8')
  assert.match(source, /parseImportPayload\(parsed\)/)
  assert.equal(/parseCourses\(parsed\)|parseGrades\(parsed\)/.test(source), false)
  assert.equal(/courseError\.message/.test(source), false)
})
