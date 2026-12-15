// Offline, fixed fixtures only. No login, network, HAP, device or real reminder APIs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {
  dayColumn, weekInsights, weeklyReport, Course, initialSchedule, saveCourse, deleteCourse, copyCourse, setTerm, setPreferences,
  parseClock, periodStart, periodEnd, decodeSchedule, weeklyPlan, daysToDisplay, monthGrid,
  monthShift, changeFor, applyChange, undoChange, movedId, changeText, firstConflict,
  nearestFree, paintSlot, upcomingReminders, summarize, previewAcademicImport, previewImport, todayISO
} from '../../entry/src/main/ets/features/schedule/ScheduleModel.ts';
import {
  CX_NOTICE, CX_TIMETABLE, SCHOOL, QUERY_LIMIT, allowLearningPage, courseQuery, learningQuery, validateQuery,
  normalizeLearningPage, fetchLearningCourses, fetchCourses, startScript, takeScript, scriptResult
} from '../../entry/src/main/ets/features/schedule/PortalProtocol.ts';

function school(date, clock = '08:00') {
  return Date.parse(date + 'T' + clock + ':00+08:00');
}
function empty() {
  return initialSchedule(school('2026-09-07'));
}
function lesson(name = '声乐', extras = {}) {
  return Object.assign(new Course(), { name, place: '艺体楼', weeks: [1,2,3] }, extras);
}
function base() { return saveCourse(empty(), lesson()); }

test('legacy v1 snapshots gain valid defaults; custom bells cannot collide or round malformed input', () => {
  const book = base();
  const old = {...book};
  for (const key of ['changes', 'starts', 'ends', 'showWeekends', 'reminderLead']) delete old[key];
  assert.deepEqual(decodeSchedule(JSON.stringify(old)), book);
  assert.equal(parseClock('8：02'), 482);
  for (const s of ['24:00', '8:70', '-1:00', '08:4', '12.31', '00:00:00']) {
    assert.throws(() => parseClock(s));
  }
  const starts = book.starts.slice();
  starts[0] = 500;
  const result = setPreferences(book, starts, book.ends, false, 15);
  starts[0] = 999;
  assert.equal(periodStart(1, result), '08:20');
  assert.equal(periodEnd(2, result), '09:50');
  assert.equal(periodStart(1, book), '08:10');
  assert.equal(summarize(result, school(book.termStart, '08:11')).minutes, 9);
  assert.throws(() => setPreferences(book, starts, book.ends, false, 15));
  assert.throws(() => setPreferences(book, book.starts.slice(1), book.ends, true, -1));
  assert.throws(() => setPreferences(book, book.starts, book.ends, true, 121));
});

test('hiding unused weekends never hides a scheduled Saturday or a selected Sunday', () => {
  const book = base();
  let plan = weeklyPlan(book, 1, book.termStart);
  assert.equal(daysToDisplay(plan, false, 1).length, 5);
  assert.equal(daysToDisplay(plan, true, 1).length, 7);
  assert.equal(daysToDisplay(plan, false, 7).length, 7);
  plan = weeklyPlan(saveCourse(book, lesson('合唱', { day:6 })), 1, book.termStart);
  assert.equal(daysToDisplay(plan, false, 1).length, 7);
});

test('one-off move projects to weekly/monthly, home and reminders; repeated recurring course stays untouched', () => {
  const book = base();
  book.reminderLead = 15;
  const c = book.courses[0];
  const move = Object.assign(changeFor(c, 1), {targetWeek:2, day:2, first:7, last:8, place:'新教室'});
  const changed = applyChange(book, move);
  assert.equal(changed.courses.length, 1);
  assert.equal(changed.changes.length, 1);
  assert.equal(book.changes.length, 0);
  assert.deepEqual(changed.courses[0], c);
  assert.match(changeText(book, move), /新教室/);
  assert.equal(weeklyPlan(changed, 1, book.termStart)[0].courses.length, 0);
  const plan = weeklyPlan(changed, 2, '2026-09-15');
  assert.equal(plan[0].courses[0].id, c.id);
  assert.equal(plan[1].courses[0].id, movedId(move));
  assert.equal(plan[1].courses[0].place, '新教室');
  const month = monthGrid(changed, '2026-09-14').flat();
  assert.equal(month.find(row => row.date === '2026-09-07').courses.length, 0);
  assert.equal(month.find(row => row.date === '2026-09-15').courses[0].place, '新教室');
  assert.equal(summarize(changed, school('2026-09-07')).status, 'free');
  assert.equal(summarize(changed, school('2026-09-15', '14:09')).minutes, 1);
  const events = upcomingReminders(changed, school('2026-09-01'), 20);
  assert.equal(events.length, 3);
  assert.equal(events[1].at, school('2026-09-15', '13:55'));
  assert.match(events[1].detail, /新教室/);
  assert.deepEqual(undoChange(changed, move), book);
  assert.deepEqual(decodeSchedule(JSON.stringify(changed)), changed);
  assert.equal(deleteCourse(changed, c.id).changes.length, 0);
});

test('cancellation and week removal are reversible, conflict check follows actual occupied week', () => {
  const book = base();
  const row = book.courses[0];
  const change = Object.assign(changeFor(row, 2), {cancelled:true});
  const muted = applyChange(book, change);
  assert.deepEqual(weeklyPlan(muted, 2, '2026-09-14')[0].courses, []);
  assert.equal(firstConflict(muted, lesson('测试',{weeks:[2]})), '');
  assert.equal(firstConflict(muted, lesson('测试',{weeks:[1]})), '声乐');
  assert.equal(applyChange(muted, change).changes.length, 1);
  const edited = copyCourse(row);
  edited.weeks = [1,3];
  assert.throws(() => saveCourse(muted, edited), /恢复/);
  const moved = Object.assign(changeFor(row, 1), {targetWeek:10, day:7, first:11, last:12});
  assert.equal(setTerm(applyChange(book,moved), book.termStart, 8).changes.length, 1);
  assert.throws(() => applyChange(book, Object.assign(changeFor(row,1),{first:13,last:12})));
  assert.throws(() => applyChange(book, changeFor(row,6)));
  assert.throws(() => decodeSchedule(JSON.stringify({...book, changes:[change,change]})));
  const hidden = copyCourse(row);
  hidden.hidden = true;
  const ignored = saveCourse(applyChange(book,moved), hidden);
  assert.equal(weeklyPlan(ignored, 10, '2026-11-15')[6].courses.length, 0);
});

test('month index covers every day once, pads Monday-first correctly including leap and 6-row months', () => {
  const book = empty();
  for (let year = 2020; year < 2032; year++) {
    for (let month = 0; month < 12; month++) {
      const first = new Date(Date.UTC(year, month, 1)).toISOString().slice(0,10);
      const grid = monthGrid(book,first);
      const expected = new Date(Date.UTC(year, month+1, 0)).getUTCDate();
      const cells = grid.flat();
      assert.equal(cells.filter(c => c.date).length, expected);
      assert.equal(cells.findIndex(c => c.date), (new Date(first).getUTCDay()+6)%7);
      for (const row of grid) assert.equal(row.length,7);
    }
  }
  assert.equal(monthShift('2026-12-31', 1), '2027-01-01');
  assert.equal(monthShift('2026-01-01', -1), '2025-12-01');
  assert.equal(monthShift('2099-12-22', 1), '2099-12-01');
  assert.equal(monthGrid(book,'2026-08-14').length, 6);
});

test('reminders honor opt-in, due time, limit, local time-independent school day and hidden classes', () => {
  let book = base();
  assert.equal(upcomingReminders(book, school('2026-08-01'),20).length, 0);
  book.reminderLead = 10;
  assert.equal(upcomingReminders(book, school('2026-08-01'),1).length, 1);
  assert.equal(upcomingReminders(book, school('2026-09-07'),20).length, 2);
  assert.equal(upcomingReminders(book, school('2027-09-07'),20).length, 0);
  const hidden = copyCourse(book.courses[0]);
  hidden.hidden = true;
  book = saveCourse(book, hidden);
  assert.equal(upcomingReminders(book, school('2026-08-01'),20).length, 0);
});

test('canvas selection, resize, shift and nearest free spot cannot escape 7 × 13', () => {
  const course = lesson('校验', {day:3, first:3, last:5});
  const selected = paintSlot(course,4,6,4,3);
  assert.deepEqual([selected.day, selected.first, selected.last], [4,3,6]);
  assert.deepEqual({...paintSlot(course,3,3,3,-1)}, {day:3,first:1,last:5});
  assert.deepEqual({...paintSlot(course,3,5,3,20)}, {day:3,first:3,last:13});
  assert.deepEqual({...paintSlot(course,3,4,11,18)}, {day:7,first:11,last:13});
  const free = nearestFree(base(), lesson('新课'));
  assert.deepEqual([free.day,free.first,free.last],[1,3,4]);
  const whole = lesson('整天',{first:1,last:13});
  const blocked = empty();
  for (let day = 1; day <= 7; day++) {
    blocked.courses.push(lesson('占用'+day,{id:day,day,first:5,last:5}));
  }
  assert.equal(nearestFree(blocked, whole), undefined);
});

function page(week, extras = {}) {
  return JSON.stringify({
    result:1,
    data:{curriculum:{schoolYear:'2026',semester:'1',currentWeek:1,maxWeek:3,firstWeekDate:school('2026-09-07','00:00')},
      lessonArray:[{name:'试验课程',location:'模拟地点',teacherName:'教师',dayOfWeek:'3',beginNumber:2,length:1, extra:'PRIVATE_DATA'}],
      ...extras}
  });
}

test('Chaoxing week reads page only inside active session, preserve hidden provenance and filter unrelated fields', async () => {
  const calls=[];
  const normalized = await fetchLearningCourses({
    active:()=>true, async read(query) {
      calls.push(query);
      return page();
    }
  });
  assert.deepEqual(calls.map(q=>q.form), ['', 'week=2', 'week=3']);
  assert.ok(!normalized.includes('PRIVATE_DATA'));
  const data = previewImport(empty(), normalized).data;
  assert.deepEqual(data.courses[0].weeks,[1,2,3]);
  assert.equal(data.courses.length,1);
  assert.deepEqual(previewImport(empty(), normalizeLearningPage(page())).data.courses[0].weeks,[1]);
  const changed = JSON.parse(page());
  changed.data.curriculum.semester='2';
  await assert.rejects(fetchLearningCourses({active:()=>true,
    async read(q){ return q.form ? JSON.stringify(changed) : page() }}), /TERM_CHANGED/);
  let active=true, count=0;
  await assert.rejects(fetchLearningCourses({active:()=>active,
    async read(){ count++; active=false; return page() }}), /SESSION_CHANGED/);
  assert.equal(count,1);
  await assert.rejects(fetchLearningCourses({active:()=>true, async read(){return '{"result":0}'}}));
  assert.throws(()=>normalizeLearningPage(page(1, {lessonArray:[{length:2}]})));
});

test('official school queries never vary host or method, never accept redirects, JavaScript URLs or unbounded terms', async () => {
  assert.equal(courseQuery(2026, 1).origin, SCHOOL);
  assert.equal(courseQuery(2026, 1).method, 'POST');
  assert.match(courseQuery(2026, 2).form,/xnm=2026&xqm=12/);
  assert.throws(()=>courseQuery(2099, 0));
  assert.throws(()=>courseQuery(2026.5, 1));
  assert.throws(()=>learningQuery(31));
  for (const origin of [CX_TIMETABLE, CX_NOTICE]) {
    assert.equal(allowLearningPage(origin+'/pc/',origin,false),true);
    assert.equal(allowLearningPage('https://passport2.chaoxing.com/login',origin,true),true);
    assert.equal(allowLearningPage('https://passport2.chaoxing.com/login',origin,false),false);
    for (const bad of [origin+'.invalid/',origin+'@other.invalid/','javascript:1','http://kb.chaoxing.com/',
      origin+'/./../fake', origin+'/%2e%2e/', origin+'/abc\\def',origin+'\n/']) {
      assert.equal(allowLearningPage(bad,origin,true),false);
    }
  }
  for(const invalid of [{origin:'https://other.invalid'},{method:'DELETE'},{path:'/jwglxt/other'}, {form:'x=1\nx=2'}]) {
    assert.throws(()=>validateQuery(Object.assign(courseQuery(2026,1),invalid)));
  }
  const calls=[];
  const result = await fetchCourses({active:()=>true, async read(query){
    calls.push(query.path);
    return '{"kbList":[{"kcmc":"线性代数"}]}';
  }},2026,1);
  assert.equal(calls.length,1);
  await assert.rejects(fetchCourses({active:()=>true, async read(){return "{}"}},2026,1), /INVALID_RESPONSE/);
  assert.ok(result.includes('线性代数'));
  await assert.rejects(fetchCourses({active:()=>true, async read(){return '<html>login</html>'}},2026,1), /SESSION_REQUIRED/);
});

test('ArkWeb read protocol: synthetic same-origin Web, stream bound, exact redirects, read-once result', async () => {
  const query = courseQuery(2026,1);
  let attempts=0;
  let response=new Response('{"kbList":[]}');
  const win={};
  const ctx=vm.createContext({
    window:win, top:win, location:{origin:'https://wrong.invalid'}, TextDecoder, AbortController,
    clearTimeout(){},setTimeout(){ return 0 },
    async fetch(url,opts) {
      attempts++;
      assert.equal(url,SCHOOL + query.path);
      assert.equal(opts.method,'POST');
      assert.equal(opts.mode,'same-origin');
      assert.equal(opts.redirect,'error');
      assert.equal(opts.credentials,'same-origin');
      assert.equal(opts.body, query.form);
      return response;
    }
  });
  const run=(text)=>vm.runInContext(text,ctx,{timeout:500});
  assert.equal(run(startScript(query,1)),'blocked');
  assert.equal(attempts,0);
  ctx.location.origin=SCHOOL;
  assert.equal(run(startScript(query,1)),'started');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(run(takeScript(query,1)),'ok:{"kbList":[]}');
  assert.equal(run(takeScript(query,1)),'failed');
  response=new Response('x'.repeat(QUERY_LIMIT+1));
  assert.equal(run(startScript(query,2)),'started');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(run(takeScript(query,2)),'failed');
  response=new Response('',{status:302});
  assert.equal(run(startScript(query,3)),'started');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(run(takeScript(query,3)),'failed');
  assert.equal(scriptResult(JSON.stringify('ok:{"a":"甲"}')), 'ok:{"a":"甲"}');
  assert.throws(()=>scriptResult('x'.repeat(QUERY_LIMIT + 6)));
  assert.throws(()=>startScript(query,NaN));
  assert.equal(todayISO(school('2026-09-07')), '2026-09-07');
});

test('interactive 13-row week grid preserves transitive overlaps; export excludes hidden data', () => {
  const book = [
    lesson('第一', {first:1,last:2}), lesson('第二', {first:2,last:4}),
    lesson('第三', {first:4,last:7}), lesson('第四', {first:8,last:8}),
    lesson('晚课', {first:11,last:13}), lesson('不可导出', {day:2,hidden:true})
  ].reduce((b, c)=>saveCourse(b, c), empty());
  const plan = weeklyPlan(book,1,book.termStart);
  const blocks = dayColumn(plan[0]);
  assert.equal(blocks[0].first,1);
  assert.equal(blocks[0].last,7);
  assert.equal(blocks[0].courses.length,3);
  assert.equal(blocks[1].first,8);
  assert.equal(blocks.reduce((n,c)=>n+c.last-c.first+1,0),13);
  assert.equal(dayColumn(plan[1]).length,13);
  const stats = weekInsights(book,plan);
  assert.equal(stats.sessions,5);
  assert.equal(stats.lessons,13);
  assert.equal(stats.early,1);
  assert.equal(stats.late,1);
  assert.equal(stats.conflicts,3);
  const report = weeklyReport(book,plan).join('\n');
  assert.ok(!report.includes('不可导出'));
  assert.ok(report.includes('时间冲突'));
  assert.ok(report.includes('晚课'));
  assert.equal(stats.freeMinutes,6*(1265-490)+(905-895)+(1110-950));
});

test('known different terms never merge silently; first import indicates any calendar adjustment', () => {
  const payload = {kbList:[{kcmc:'实验课',xqj:4,jcs:'1-2',zcd:'1-5'}]};
  const text=JSON.stringify(payload);
  const first=previewAcademicImport(empty(),text,2025,2);
  assert.equal(first.data.termStart,'2026-02-23');
  assert.ok(first.termNote.includes('2026-02-23'));
  const prior=base();
  assert.throws(()=>previewAcademicImport(prior,text,2025,2),/学期/);
  assert.throws(()=>previewImport(prior,JSON.stringify({...payload,xnm:2026,xqm:'12'})),/学期/);
  assert.throws(()=>previewAcademicImport(prior,JSON.stringify({...payload,xnm:'2025',xqm:'3'}),2026,1),/学期/);
  assert.throws(()=>previewAcademicImport(prior,JSON.stringify({...payload,firstWeekDate:school('2026-02-23','00:00')})),/学期/);
  assert.equal(previewAcademicImport(prior,text,2026,1).data.courses.length,2);
  assert.equal(prior.courses.length,1);
  assert.equal(prior.termStart,'2026-09-07');
  assert.ok(previewImport(prior,text).termNote.includes('同一学期'));
});

test('first launch at calendar limits or on an unsynchronized device always seeds valid storage', () => {
  for (const day of ['1970-01-01','1999-12-31','2000-01-01','2099-12-31','2100-01-01']) {
    const book = initialSchedule(school(day));
    assert.deepEqual(decodeSchedule(JSON.stringify(book)),book);
    assert.equal(summarize(book,school(day)).status,'empty');
  }
  assert.throws(() => setTerm(empty(), '1999-09-13', 12));
  assert.throws(() => setTerm(empty(), '2100-01-04', 10));
});
