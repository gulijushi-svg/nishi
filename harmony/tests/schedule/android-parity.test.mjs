import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'

const root = new URL('../../entry/src/main/ets/features/schedule/', import.meta.url)
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(root.href) && /^\.\/Schedule[A-Za-z]+$/.test(specifier)) {
      return next(specifier + '.ts', context)
    }
    return next(specifier, context)
  }
})
const model = await import(new URL('ScheduleModel.ts', root))
const p = await import(new URL('ScheduleParity.ts', root))
const terms = await import(new URL('ScheduleTermModel.ts', root))
hooks.deregister()
const {
  Course, initialSchedule, saveCourse, setTerm, teachingWeek, teachingDay,
  weekStartISO, weekDisplayStartISO, weeklyPlan, monthGrid, summarize, decodeSchedule
} = model

const now = Date.parse('2026-09-07T08:00:00+08:00')
function book() { return initialSchedule(now) }
function row(name, props={}) { return Object.assign(new Course(), {name,weeks:[1,2,3]}, props) }

test('three modes, list starting selection and Android Chinese date/time captions match navigation', () => {
  assert.deepEqual(p.MODES, ['日程','月历','周课表'])
  assert.equal(p.weekDateRange(setTerm(book(),'2026-12-28',18),1),'12月28日—1月3日')
  assert.equal(p.longWeekday('2026-09-07'),'星期一')
  assert.equal(p.timeChinese('08:10'),'上午 8:10')
  assert.equal(p.timeChinese('13:05'),'下午 1:05')
  assert.equal(p.timeChinese('00:00'),'凌晨 12:00')
  assert.equal(p.timeChinese('18:30'),'晚上 6:30')
  assert.equal(p.alignWeekday(book(),2,'2026-09-09'),'2026-09-16')
  assert.equal(p.validDate('2026-02-30'),false)
  assert.equal(p.validDate('2032-02-29'),true)
})

test('agenda uses iOS 14-day window, includes empty/vacation days and starts at arbitrary target date', () => {
  const input=saveCourse(book(),row('数学',{weeks:[1]}))
  const days=p.agendaDays(input,'2026-09-06')
  assert.equal(days.length,14)
  assert.equal(days[0].date,'2026-09-06')
  assert.equal(days[0].courses.length,0)
  assert.equal(days[1].courses[0].name,'数学')
  assert.equal(days.at(-1).date,'2026-09-19')
  const vacation=p.agendaDays(input,'2027-01-14')
  assert.equal(vacation.length,14)
  assert.equal(vacation[0].date,'2027-01-14')
  assert.equal(vacation.at(-1).date,'2027-01-27')
  assert.equal(vacation.flatMap(x=>x.courses).length,0)
  assert.equal(weeklyPlan(input,1,'2026-09-07')[0].isToday,true)
})

test('non-Monday school-selected start uses 7-day week counting, ISO weekday for day views and Monday week headers', () => {
  let custom=setTerm(book(),'2026-09-09',10)
  custom=saveCourse(custom,row('周三实践',{day:3,weeks:[1],first:1,last:1}))
  custom=saveCourse(custom,row('周一实验',{day:1,weeks:[1],first:3,last:4}))
  assert.equal(teachingDay(custom,'2026-09-09'),3)
  assert.equal(teachingDay(custom,'2026-09-14'),1)
  assert.equal(teachingDay(custom,'2026-09-15'),2)
  assert.equal(teachingWeek(custom,'2026-09-08'),0)
  assert.equal(teachingWeek(custom,'2026-09-09'),1)
  assert.equal(teachingWeek(custom,'2026-09-14'),1)
  assert.equal(teachingWeek(custom,'2026-09-15'),1)
  assert.equal(teachingWeek(custom,'2026-09-16'),2)
  assert.equal(weekStartISO(custom,1),'2026-09-09')
  assert.equal(weekDisplayStartISO(custom,1),'2026-09-07')
  assert.equal(p.weekDateRange(custom,1),'9月7日—9月13日')
  assert.equal(p.alignWeekday(custom,2,'2026-09-10'),'2026-09-17')
  assert.equal(p.alignWeekday(custom,2,'2026-09-14'),'2026-09-21')
  const september=monthGrid(custom,'2026-09-01').flat()
  assert.equal(september.find(c=>c.date==='2026-09-07').courses.length,0)
  assert.equal(september.find(c=>c.date==='2026-09-09').courses[0].name,'周三实践')
  assert.equal(september.find(c=>c.date==='2026-09-14').courses[0].name,'周一实验')
  const agenda=p.agendaDays(custom,'2026-09-08')
  assert.equal(agenda[0].courses.length,0)
  assert.equal(agenda[1].date,'2026-09-09')
  assert.equal(agenda[1].courses[0].name,'周三实践')
  assert.equal(agenda[6].date,'2026-09-14')
  assert.equal(agenda[6].courses[0].name,'周一实验')
  assert.equal(summarize(custom,Date.parse('2026-09-09T08:00:00+08:00')).title,'周三实践')
  assert.equal(summarize(custom,Date.parse('2026-09-14T10:00:00+08:00')).title,'周一实验')
  assert.equal(summarize(custom,now).status,'before')
})

test('term length setting filters higher weeks without deleting them', () => {
  const old=saveCourse(book(),row('高周测试',{weeks:[2,8,12]}))
  const short=setTerm(old,old.termStart,4)
  assert.deepEqual(decodeSchedule(JSON.stringify(short)).courses[0].weeks,[2,8,12])
  assert.equal(p.agendaDays(short,short.termStart).flatMap(d=>d.courses).length,1)
  assert.equal(p.agendaDays(short,weekStartISO(old,8)).flatMap(d=>d.courses).length,0)
  assert.equal(p.agendaDays(short,weekStartISO(old,12)).flatMap(d=>d.courses).length,0)
  const restored=setTerm(short,short.termStart,18)
  assert.equal(p.agendaDays(restored,restored.termStart).flatMap(d=>d.courses).length,1)
  assert.equal(p.agendaDays(restored,weekStartISO(restored,8)).flatMap(d=>d.courses).length,1)
  assert.equal(p.agendaDays(restored,weekStartISO(restored,12)).flatMap(d=>d.courses).length,1)
})

test('lunar format matches original Android compact month cell and full day header', () => {
  assert.equal(p.lunarLabel(10,28,true),'十月廿八')
  assert.equal(p.lunarLabel(10,28,false),'廿八')
  assert.equal(p.lunarLabel(11,1,false),'十一月')
  assert.equal(p.lunarLabel(11,1,true),'十一月初一')
  assert.equal(p.lunarLabel(1,11,true),'一月十一')
  assert.equal(p.lunarLabel(1,20,false),'二十')
  assert.equal(p.lunarLabel(1,30,false),'三十')
  assert.equal(p.lunarLabel(0,2,false),'')
})

test('Android name and room cleanup is display-only, preserving original details', () => {
  const c=row('高等数学（上）',{place:'明理楼 A-201'})
  assert.equal(p.cleanCourseName(c.name), '高等数学')
  assert.equal(p.abbrWeekRoom(c.place), '明理A201')
  assert.equal(c.name, '高等数学（上）')
  assert.equal(c.place, '明理楼 A-201')
  assert.equal(p.abbrWeekRoom('第3教学楼301'),'3教301')
  assert.equal(p.abbrWeekRoom('C 栋 305'),'C305')
  assert.equal(p.cleanCourseName('【项目】'),'【项目】')
})

test('colors use Java UTF-16 hash for agenda and exact sorted co-occurrence colors for week', () => {
  assert.equal(p.javaHash('ABC'),64578)
  assert.equal(p.paletteForAgenda('ABC').container,'#d4eef7')
  const courses=[row('乙',{weeks:[2]}),row('甲',{weeks:[1]}),row('丙',{weeks:[1,2]})]
  const colors=p.paletteForWeek(courses)
  assert.notEqual(colors.get('丙').container,colors.get('乙').container)
  assert.notEqual(colors.get('丙').container,colors.get('甲').container)
  assert.deepEqual(p.paletteForWeek(courses.slice().reverse()),colors)
  assert.equal(colors.get('丙').container,'#f7d4d4')
})

test('search deduplicates repeated rows, compares all fields, and jumps to nearest actual occurrence', () => {
  let source=saveCourse(book(),row('英语',{teacher:'陈老师',place:'A301',weeks:[1,3]}))
  source=saveCourse(source,row('英语',{teacher:'陈老师',place:'A301',weeks:[2]}))
  source=saveCourse(source,row('艺术',{teacher:'李老师',day:5}))
  assert.equal(p.matchingCourses(source,'a301').length,1)
  assert.equal(p.matchingCourses(source,'陈老师').length,1)
  assert.equal(p.searchDate(source,source.courses[0],'2026-09-08'),'2026-09-21')
  assert.equal(p.searchDate(source,source.courses[0],'2027-05-01'),'2026-09-07')
})

test('canvas matches Android click defaults, max four blocks owned by UI and four drag modes', () => {
  const blank=book()
  const first=p.firstArrangeSlot(blank,4)
  assert.deepEqual([first.day,first.first,first.last],[4,1,2])
  const drag=p.slot(4,3,5)
  assert.deepEqual({...p.arrangementDrag(drag,7,12,4,4,'move',5)}, {day:5,first:10,last:12})
  assert.deepEqual({...p.arrangementDrag(drag,3,6,4,3,'new',7)}, {day:4,first:3,last:6})
  assert.deepEqual({...p.arrangementDrag(drag,4,1,4,3,'top',7)}, {day:4,first:1,last:5})
  assert.deepEqual({...p.arrangementDrag(drag,4,8,4,5,'bottom',7)}, {day:4,first:3,last:8})
  const d=new p.ArrangeDraft()
  d.slots=[first,drag]
  d.from=2;d.through=8;d.parity=1;d.name='组合'
  const outputs=p.buildCourses(d)
  assert.equal(outputs.length,2)
  assert.deepEqual(outputs[1].weeks,[3,5,7])
  assert.deepEqual(p.choiceWeeks(d),[3,5,7])
  assert.match(p.arrangeSpan(blank,first),/周四 · 第 1-2 节 \(08:10-09:50\)/)
})

test('conflict detection respects weekly selections, existing drafts and identical name carveout', () => {
  let input=saveCourse(book(),row('固定',{day:1,first:1,last:3,weeks:[1,3]}))
  input=saveCourse(input,row('非本周',{day:1,first:4,last:6,weeks:[2]}))
  const d=new p.ArrangeDraft(); d.from=1;d.through=1;d.name='新课'
  d.slots=[p.slot(1,2,3),p.slot(1,4,5)]
  assert.deepEqual(p.draftConflicts(input,d,0), ['固定'])
  assert.deepEqual(p.draftConflicts(input,d,1), [])
  assert.deepEqual({...p.arrangeFree(input,d,1,2,0)}, {day:1,first:6,last:7})
  d.name='固定'
  assert.deepEqual(p.draftConflicts(input,d,0), [])
})

test('announced target prefill is bounded, optional and cannot write a course', () => {
  const initial=book()
  const payload={course:'新安排',date:'2026-09-07',start:3,end:4,place:'A101',original:{private:1}}
  assert.deepEqual({...p.decodeNoticeSlot(JSON.stringify(payload),initial)}, {
    course:'新安排',date:'2026-09-07',start:3,end:4,place:'A101'
  })
  for (const change of [{date:'2026-08-31'},{end:13},{start:4,end:2},{place:4}]) {
    assert.equal(p.decodeNoticeSlot(JSON.stringify({...payload,...change}),initial),undefined)
  }
  assert.equal(initial.courses.length,0)
})

test('semester-picker provides six exact labeled terms; archive activation retains preferences', () => {
  const active=book()
  const semester=p.termOf(active)
  assert.equal(p.termLabel(semester,false),'2026-2027学年 第1学期')
  assert.deepEqual(p.termChoices(semester).map(t=>p.termLabel(t,true)),[
    '2025-26 第1学期','2025-26 第2学期','2026-27 第1学期','2026-27 第2学期','2027-28 第1学期','2027-28 第2学期'
  ])
  assert.throws(()=>terms.termCode(2026,0))
  const older=saveCourse(terms.freshTerm(active,2025,2),row('原课',{source:'teaching'}))
  active.revision=12; active.showWeekends=false
  const switched=terms.activateTerm(active,older,2025,2)
  assert.equal(switched.revision,12)
  assert.equal(switched.showWeekends,false)
  assert.equal(switched.termStart,'2026-02-23')
  assert.equal(switched.courses[0].name,'原课')
  assert.throws(()=>terms.activateTerm(active,older,2026,1))
})

test('authorized feed replacement preserves local manual course and imported display metadata', () => {
  const initial=saveCourse(book(),row('自定义'))
  const payload={kbList:[{kcmc:'数学（上）',xqj:2,jcs:'0304',zcd:'1-16周',cdmc:'明理楼 A-201',xm:'示例老师',xqmc:'东校区'}],xsxx:{BJMC:'示例班'}}
  const synced=terms.replaceFromProvider(initial,JSON.stringify(payload),2026,1,'teaching')
  assert.equal(initial.courses.length,1)
  assert.equal(synced.courses.length,2)
  assert.equal(synced.courses[0].source,'manual')
  assert.equal(synced.courses[1].source,'teaching')
  assert.equal(synced.courses[1].campus,'东校区')
  assert.equal(synced.courses[1].className,'示例班')
  const hidden=model.copyCourse(synced.courses[1]);hidden.hidden=true
  const afterHide=saveCourse(synced,hidden)
  const resync=terms.replaceFromProvider(afterHide,JSON.stringify(payload),2026,1,'teaching')
  assert.equal(resync.courses[1].hidden,true)
  assert.throws(()=>terms.replaceFromProvider(synced,'{"kbList":[]}',2026,1,'teaching'))
  assert.throws(()=>terms.replaceFromProvider(synced,JSON.stringify(payload),2025,2,'teaching'))
})

test('retained Android course settings and shared routes do not add account actions', () => {
  const page=readFileSync(new URL('SchedulePage.ets',root),'utf8')
  const prefs=readFileSync(new URL('SchedulePreferences.ets',root),'utf8')
  assert.match(page,/NoticeCenter\(/)
  assert.match(page,/onSyncTerm/)
  assert.match(prefs,/学期设置[\s\S]+上课时间[\s\S]+显示周末[\s\S]+管理已添加课程/)
  assert.doesNotMatch(page+prefs,/粘贴课程|上课提醒|课表洞察|周末有课时仍会显示/)
})
