import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { readFileSync } from 'node:fs'

const root = new URL('../../entry/src/main/ets/features/schedule/', import.meta.url)
const resources = new URL('../../entry/src/main/resources/', import.meta.url)
const hooks = registerHooks({ resolve(specifier, context, next) {
  return next(context.parentURL?.startsWith(root.href) && /^\.\/Schedule[A-Za-z]+$/.test(specifier) ?
    specifier + '.ts' : specifier, context)
} })
const visual = await import(new URL('IOSScheduleVisual.ts', root))
const model = await import(new URL('ScheduleModel.ts', root))
const parity = await import(new URL('ScheduleParity.ts', root))
hooks.deregister()
const now = Date.parse('2026-09-07T08:10:00+08:00')
const book = model.initialSchedule(now)
const course = (name, extras = {}) => Object.assign(new model.Course(), { name, weeks: [1] }, extras)
const source = name => readFileSync(new URL(name + '.ets', root), 'utf8')
const resource = (theme, name) => Object.fromEntries(JSON.parse(readFileSync(new URL(theme + '/element/' +
  name + '.json', resources), 'utf8')).color.map(({ name, value }) => [name, value]))

test('iOS canonical mode order and weekday-aware date captions', () => {
  assert.deepEqual(visual.IOS_MODE_LABELS, ['周表','日程','月历'])
  assert.deepEqual(visual.IOS_SCHEDULE_MODES, ['周课表','日程','月历'])
  assert.equal(visual.weekCaption(model.weeklyPlan(book,1,'2026-09-07'), true),'9/7 – 9/13')
  assert.equal(visual.weekCaption(model.weeklyPlan(book,1,'2026-09-07'), false),'9/7 – 9/11')
  assert.equal(visual.weekCaption([], false), '')
  const cross = model.setTerm(book,'2026-12-28',18)
  assert.equal(visual.weekCaption(model.weeklyPlan(cross,1,cross.termStart), true),'12/28 – 1/3')
  assert.equal(visual.displayWeekFilename(18), '第 18 周课表')
})

test('adapted native Week and Month layout budget at 320/360/412vp and 100–200% fonts', () => {
  for (const width of [320,360,412]) {
    let prev
    for (const scale of [1,1.25,1.5,2]) {
      const m = visual.iosScheduleMetrics(width, scale)
      assert.ok(m.row >= 58 * scale)
      assert.ok(m.editingRow >= 64 * scale)
      assert.ok(m.monthDateWidth * 7 + 84 <= width)
      assert.ok(m.weekDateWidth * 7 + 32 + m.weekRail <= width)
      assert.ok(m.monthFont * scale * 1.18 <= m.monthDateWidth)
      assert.ok(m.weekDateFont * scale * 1.18 <= m.weekDateWidth)
      assert.ok(m.monthDate > m.monthFont * scale * 1.3)
      assert.ok(m.weekDate > m.weekDateFont * scale * 1.3)
      if (prev) {
        assert.ok(m.row > prev.row)
        assert.ok(m.dayHeader > prev.dayHeader)
        assert.ok(m.segment > prev.segment)
      }
      prev = m
      assert.equal(m.compactToolbar, width < 365 || scale > 1.24)
    }
  }
})

test('SwiftUI measured schedule colors and all 120 palette resources match HSV math', () => {
  assert.equal(resource('base', 'ios_schedule_color').nishi_ios_sched_canvas, '#F2F2F7')
  assert.equal(visual.iosCoursePalette(0, false).box, '#f5bfbf')
  for (const theme of ['base', 'dark']) {
    const colors = resource(theme, 'ios_course_color')
    assert.equal(Object.keys(colors).length, 60)
    for (let i=0; i<12; i++) {
      const paint = visual.iosCoursePalette(i, theme === 'dark')
      for (const field of ['box','title','body','border','dot']) {
        assert.equal(colors['nishi_ios_sched_pal_' + field + '_' + i].toLowerCase(), paint[field].toLowerCase())
      }
    }
  }
  const a = course('A')
  const b = course('B',{weeks:[2]})
  const c = course('C',{weeks:[1,2]})
  const hidden = course('隐藏课程',{hidden:true})
  const one = visual.iosPaletteMap([a,b,c,hidden],false)
  assert.equal(one.size, 3)
  assert.equal(one.get('A').index, one.get('B').index)
  assert.notEqual(one.get('A').index, one.get('C').index)
  assert.deepEqual(one, visual.iosPaletteMap([hidden,c,a,b],false))
})

test('minute indicator interpolates in a class and snaps while in school breaks', () => {
  assert.equal(visual.currentMinutes(now), 8 * 60 + 10)
  assert.equal(visual.currentMinutes(Date.parse('2026-09-07T00:00:00+08:00')), 0)
  const first = book.starts[0], last = book.ends[0]
  assert.equal(visual.indicatorOffset(book,first-1,58), -1)
  assert.equal(visual.indicatorOffset(book,first,58), 0)
  assert.equal(visual.indicatorOffset(book,(first+last)/2,58),29)
  assert.equal(visual.indicatorOffset(book,last,58),58)
  assert.equal(visual.indicatorOffset(book,book.starts[1]-1,58),58)
  assert.equal(visual.indicatorOffset(book,book.ends.at(-1)+1,58),-1)
  assert.equal(visual.indicatorOffset(book,book.starts[1],116),116)
})

test('week picker highlights the exact eventual buildCourses weeks; no parity false-selection', () => {
  for (const [from,through,paritySelection] of [[1,18,0],[2,8,1],[2,8,2],[8,8,1],[30,30,2]]) {
    const draft = Object.assign(new parity.ArrangeDraft(), { from, through, parity: paritySelection })
    assert.deepEqual(Array.from({ length: 30 }, (_,i)=>i+1).filter(w=>visual.selectedArrangeWeek(w,from,through,
      paritySelection)), parity.choiceWeeks(draft))
  }
})

test('production agenda Lazy datasource preserves 1096 date IDs and updates changed reused keys', () => {
  // Run the production datasource in Node with a fake ArkUI listener, not fake UI rendering.
  const agenda = source('ScheduleAgenda')
  const body = agenda.slice(agenda.indexOf('export class IOSAgendaRows'), agenda.indexOf('\n@Component'))
    .replace('export class','class')
  const factory = new Function('iosDayRowFingerprint', stripTypeScriptTypes(body) + '\nreturn IOSAgendaRows')
  const agendaRows = new (factory(visual.iosDayRowFingerprint))()
  const stream = []
  const listener = { onDataReloaded: () => stream.push('reload'), onDataChange: i => stream.push(i) }
  agendaRows.registerDataChangeListener(listener)
  agendaRows.registerDataChangeListener(listener) // no duplicate notifications
  const list = Array.from({length: 1096}, (_,i)=>Object.assign(new model.DayPlan(),{
    date:parity.isoAfter('2026-09-07',i), courses:[course('课程 A',{id:i+1, place:'明科1309', teacher:'张老师'})]
  }))
  assert.equal(new Set(list.map(visual.iosDayRowKey)).size, 1096)
  agendaRows.replace(list,false)
  assert.equal(agendaRows.totalCount(),1096)
  assert.deepEqual(stream.splice(0), ['reload'])
  const revised = list.slice()
  revised[1095] = Object.assign(new model.DayPlan(), list[1095],{ courses:[course('课程 B',{id:1096})] })
  agendaRows.replace(revised,false)
  assert.equal(agendaRows.getData(1095).date, list[1095].date)
  assert.equal(agendaRows.getData(1095).courses[0].name,'课程 B')
  assert.deepEqual(stream.splice(0), [1095])
  agendaRows.replace([list[1095]],false)
  assert.deepEqual(stream.splice(0), ['reload',0])
  agendaRows.unregisterDataChangeListener(listener)
  agendaRows.replace([],false)
  assert.deepEqual(stream, [])
})

test('Agenda query is literal and covers names, classroom and teacher without changing source course', () => {
  const row = course('高等数学', {id:850, place:'明理 A301', teacher:'陈老师'})
  for (const q of ['', '  ', '高等', 'a301', '陈老师']) assert.equal(visual.visibleCourse(row,q), true)
  assert.equal(visual.visibleCourse(row,'*'),false)
  assert.equal(row.name,'高等数学')
  assert.notEqual(visual.iosDayRowFingerprint({courses:[course('A:B',{id:1,teacher:'T'})]}),
    visual.iosDayRowFingerprint({courses:[course('A',{id:1,teacher:'B:T'})]}))
})

test('week/month/agenda and current course are native, retaining term, notices and undo contracts', () => {
  const page = source('SchedulePage'), agenda = source('ScheduleAgenda'), week = source('ScheduleWeek')
  const course = source('IOSCourseDetail'), arrange = source('ScheduleArrangePanel')
  assert.match(page, /@State private mode: string = '周课表'/)
  for (const component of ['ScheduleAgenda','ScheduleCalendarMonth','ScheduleWeek','NoticeCenter','IOSCourseDetail']) {
    assert.ok(page.includes(component + '('), component)
  }
  assert.match(agenda,/LazyForEach\(this\.list,[\s\S]*iosDayRowKey\(day\)/)
  assert.match(week,/\.height\(this\.metrics\(\)\.weekDate\)/)
  assert.match(agenda,/this\.metrics\(\)\.monthDateWidth/)
  assert.match(page,/await selectScheduleTerm[\s\S]*this\.mode === '周课表'\) this\.setWeek\(this\.week\)/)
  assert.match(page,/this\.book\.revision !== this\.undoRevision/)
  assert.match(page,/c\.id === proposal\.id && c\.name === proposal\.name/)
  assert.match(page,/await commitSchedule\(context, saveCourse\(this\.book, row\)\)/)
  assert.match(page,/导出本周课表 PDF/)
  assert.match(page,/const days: DayPlan\[\] = this\.book\.showWeekends \? this\.weekRows : this\.weekRows\.slice\(0, 5\)[\s\S]*weeklyReport\(this\.book, days\)/)
  assert.match(course,/CourseNotes\(\{ courseName: this\.course\.name \}\)/)
  assert.match(arrange,/FlexWrap\.Wrap/)
  assert.match(arrange,/selectedArrangeWeek/)
})
