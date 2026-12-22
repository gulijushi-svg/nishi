import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const root = new URL('../../entry/src/main/ets/features/schedule/', import.meta.url)
const source = name => readFileSync(new URL(name + '.ets', root), 'utf8')
const hooks = registerHooks({
  resolve(spec, ctx, next) {
    if (ctx.parentURL?.startsWith(root.href) && spec.startsWith('./')) return next(spec + '.ts', ctx)
    return next(spec, ctx)
  }
})
const m = await import(new URL('ScheduleModel.ts', root))
const { courseDraft, saveCustomCourse } = await import(new URL('CourseEditorModel.ts', root))
hooks.deregister()
const initial = () => m.initialSchedule(Date.parse('2026-09-07T00:00:00+08:00'))

test('Custom course form uses the iOS defaults and caps the default end at the active term length', () => {
  const book = initial()
  const draft = courseDraft(book, new m.Course())
  assert.deepEqual({ ...draft }, {
    name: '', place: '', teacher: '', day: 1, first: 1, last: 2, from: 1, through: 16, parity: 0
  })
  assert.equal(courseDraft(m.setTerm(book, book.termStart, 3), new m.Course()).through, 3)
  assert.throws(() => saveCustomCourse(book, new m.Course(), draft), /课程名称/)
})

test('Create, persist, reopen and edit a weekend class across odd and even weeks without duplicating it', () => {
  const book = initial()
  const original = new m.Course()
  const odd = Object.assign(courseDraft(book, original), {
    name: '  实验课  ', teacher: ' 教师 ', place: ' 实验室 ', day: 7,
    first: 11, last: 13, from: 2, through: 10, parity: 1
  })
  const created = m.decodeSchedule(JSON.stringify(saveCustomCourse(book, original, odd)))
  assert.equal(book.courses.length, 0)
  const saved = created.courses[0]
  assert.deepEqual(saved.weeks, [3, 5, 7, 9])
  assert.equal(saved.name, '实验课')
  assert.equal(saved.teacher, '教师')
  assert.equal(saved.place, '实验室')
  assert.equal(m.weeklyPlan(created, 2, book.termStart)[6].courses.length, 0)
  assert.equal(m.weeklyPlan(created, 3, book.termStart)[6].courses.length, 1)
  const editing = courseDraft(created, saved)
  assert.equal(editing.parity, 1)
  assert.equal(editing.from, 2)
  assert.equal(editing.through, 10)
  editing.parity = 2
  editing.place = '新教室'
  const updated = saveCustomCourse(created, saved, editing)
  assert.equal(updated.courses.length, 1)
  assert.equal(updated.courses[0].id, saved.id)
  assert.deepEqual(updated.courses[0].weeks, [2, 4, 6, 8, 10])
  assert.equal(updated.courses[0].place, '新教室')
  assert.equal(saved.place, '实验室')
  assert.equal(courseDraft(updated, updated.courses[0]).parity, 2)
})

test('No invalid parity range, provider record or malformed period can be saved through the manual form', () => {
  const book = initial()
  const original = new m.Course()
  const draft = Object.assign(courseDraft(book, original), { name: '英语', from: 4, through: 4, parity: 1 })
  assert.throws(() => saveCustomCourse(book, original, draft), /单双周/)
  draft.parity = 0
  draft.first = 3
  assert.throws(() => saveCustomCourse(book, original, draft), /结束节次/)
  const imported = m.saveCourse(book, Object.assign(new m.Course(), { name: '教务课', source: 'teaching', weeks: [1] }))
  assert.throws(() => saveCustomCourse(imported, imported.courses[0], draft), /只能编辑自定义课程/)
  const wrongSource = Object.assign(new m.Course(), { id: imported.courses[0].id })
  assert.throws(() => saveCustomCourse(imported, wrongSource, draft), /只能编辑自定义课程/)
})

test('A metadata-only edit preserves hidden state, irregular weeks and weeks beyond a shortened term', () => {
  const book = m.saveCourse(initial(), Object.assign(new m.Course(), {
    name: '调研', hidden: true, weeks: [1, 3, 8, 12, 17]
  }))
  const short = m.setTerm(book, book.termStart, 4)
  const original = short.courses[0]
  const draft = courseDraft(short, original)
  draft.name = '课外调研'
  const changed = saveCustomCourse(short, original, draft)
  assert.equal(changed.courses[0].hidden, true)
  assert.deepEqual(changed.courses[0].weeks, original.weeks)
  assert.equal(m.deleteCourse(changed, original.id).courses.length, 0)
})

test('Term and period settings keep their header outside the scroll view and use iOS actions', () => {
  const settings = source('SchedulePreferences')
  const reference = readFileSync(new URL('../../../ios/NishiApp/Features/Profile/TermAndPeriodViews.swift', import.meta.url), 'utf8')
  for (const label of ['学年', '第 3 学期', '开学与周数', '填入该学期推荐开学周一', '今天所在周', '恢复默认作息', '作息时间']) {
    assert.ok(reference.includes(label) && settings.includes(label), label)
  }
  assert.match(settings, /this\.header\(\)[\s\S]*Scroll\(this\.scroller\)[\s\S]*\.align\(Alignment\.Top\)/)
  assert.match(settings, /ForEach\(PERIODS,[\s\S]*this\.clockRow\(n, true\)[\s\S]*this\.clockRow\(n, false\)/)
  assert.match(settings, /showTimePickerDialog\([\s\S]*useMilitaryTime: true/)
  assert.match(settings, /selectScheduleTerm\(context, this\.book, this\.year, this\.semester/)
  assert.match(settings, /defaultStart\(this\.year, this\.semester\)/)
})

test('The iOS menu has three primary items and the shared manual editor is reachable from every entry', () => {
  const page = source('SchedulePage')
  const menu = page.slice(page.indexOf('private actionMenu('), page.indexOf('private titleToolbar('))
  assert.equal((menu.match(/MenuItem\(/g) ?? []).length, 3)
  for (const label of ['隐藏周末列', '已隐藏课程', '导出本周课表 PDF']) assert.ok(menu.includes(label))
  assert.match(page, /\.bindMenu\(this\.weekMenu\(\)\)/)
  assert.match(page, /private openAdd\(\): void \{\s*this\.showSheet\('add'\)\s*\}/)
  for (const name of ['SchedulePage', 'SchedulePreferences', 'IOSCourseDetail']) {
    assert.match(source(name), /IOSCourseEditor\(\{/)
  }
  const detail = source('IOSCourseDetail')
  assert.match(detail, /this\.course\.source === 'manual'[\s\S]*编辑自定义课程[\s\S]*删除自定义课程/)
})

test('A single odd occurrence keeps its full editor range, inconsistent metadata never invents courses', () => {
  const base = initial()
  const draft = Object.assign(courseDraft(base, new m.Course()), { name: '选修', from: 1, through: 2, parity: 1 })
  const saved = saveCustomCourse(base, new m.Course(), draft)
  const decoded = m.decodeSchedule(JSON.stringify(saved))
  const reopened = courseDraft(decoded, decoded.courses[0])
  assert.equal(reopened.through, 2)
  assert.equal(reopened.parity, 1)
  reopened.parity = 2
  assert.deepEqual(saveCustomCourse(decoded, decoded.courses[0], reopened).courses[0].weeks, [2])
  saved.courses[0].weeks = [4, 7, 9]
  const legacy = m.decodeSchedule(JSON.stringify(saved))
  const fresh = courseDraft(legacy, legacy.courses[0])
  assert.equal(fresh.from, 4)
  assert.equal(fresh.through, 9)
  assert.deepEqual(saveCustomCourse(legacy, legacy.courses[0], fresh).courses[0].weeks, [4, 7, 9])
})
