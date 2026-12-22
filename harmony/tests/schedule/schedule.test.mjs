// Run with node --test tests/schedule/*.test.mjs on Node >=22.18.
// All fixtures are synthetic; tests never read a student's real calendar or contact a service.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Course, ScheduleVault, MAX_IMPORT, MAX_COURSES, initialSchedule, teachingWeek, browseWeek,
  todayISO, dayOfWeek, defaultStart, weekStartISO, parseWeeks, formatWeeks, periodStart,
  periodEnd, slotRange, periodLabel, conflicts, firstConflict, saveCourse, setTerm, copyCourse,
  deleteCourse, decodeSchedule, weeklyPlan, summarize, previewImport
} from '../../entry/src/main/ets/features/schedule/ScheduleModel.ts';

function instant(iso, clock = '08:00:00') {
  return Date.parse(iso + 'T' + clock + '+08:00');
}

function empty() {
  return initialSchedule(instant('2026-09-07'));
}

function lesson(name = '高等数学', extra = {}) {
  return Object.assign(new Course(), { name, place: '明科1309', weeks: [1, 2, 3] }, extra);
}

test('Nishi default dates use academic year, Monday on/after the anchor and China time', () => {
  assert.equal(defaultStart(2026, 1), '2026-09-07');
  assert.equal(defaultStart(2027, 1), '2027-09-13');
  assert.equal(defaultStart(2025, 2), '2026-02-23');
  assert.equal(defaultStart(2026, 2), '2027-03-01');
  assert.equal(defaultStart(2025, 3), '2026-06-01');
  assert.equal(initialSchedule(instant('2027-01-05')).termStart, '2026-09-07');
  assert.equal(initialSchedule(instant('2027-03-05')).termStart, '2027-03-01');
  assert.equal(todayISO(Date.parse('2026-09-06T15:59:59.999Z')), '2026-09-06');
  assert.equal(todayISO(Date.parse('2026-09-06T16:00:00Z')), '2026-09-07');
  assert.equal(dayOfWeek('2026-09-06'), 7);
  assert.equal(dayOfWeek('2026-09-07'), 1);
});

test('term boundaries are inclusive for Sunday; preview clamp never leaks into today', () => {
  const data = setTerm(empty(), '2024-02-26', 2);
  assert.equal(weekStartISO(data, 2), '2024-03-04');
  for (const [date, real, preview] of [
    ['2024-02-25',0,1], ['2024-02-26',1,1], ['2024-02-29',1,1], ['2024-03-03',1,1],
    ['2024-03-04',2,2], ['2024-03-10',2,2], ['2024-03-11',0,2]
  ]) {
    assert.equal(teachingWeek(data, date), real);
    assert.equal(browseWeek(data, date), preview);
  }
  assert.throws(() => setTerm(empty(), '2026-02-29', 2));
  assert.equal(setTerm(empty(), '2024-02-27', 2).termStart, '2024-02-27');
  assert.throws(() => setTerm(empty(), '2024-02-26', 31));
  assert.throws(() => setTerm(empty(), '2099-12-28', 18));
  assert.throws(() => weeklyPlan(data, 3, '2024-03-12'));
});

test('week grammar accepts Chinese delimiters, parity, disjoint ranges; refuses guesses', () => {
  assert.deepEqual(parseWeeks('{第1–8周（单周）}，12; 14-16双'), [1,3,5,7,12,14,16]);
  assert.deepEqual(parseWeeks('2-4,4-6,3'), [2,3,4,5,6]);
  for (const input of ['', '34', '0-8', '16-2', '1-1双', '1/16', '1-2,,,', '-2', '3.5', '17']) {
    assert.throws(() => parseWeeks(input, 16), input);
  }
  for (let mask = 1; mask < 4096; mask++) {
    const weeks = Array.from({length: 12}, (_, i) => i+1).filter(w => mask & (1 << (w-1)));
    assert.deepEqual(parseWeeks(formatWeeks(weeks)), weeks);
  }
});

test('active and upcoming snapshots include exact course period edges in UTC+8', () => {
  const start = '2026-09-07';
  const a = lesson();
  const b = lesson('英语', { first: 3, last: 4 });
  const book = saveCourse(saveCourse(empty(), b), a);
  assert.equal(summarize(empty(), instant(start)).status, 'empty');
  assert.equal(summarize(book, instant('2026-08-31')).status, 'before');
  assert.equal(summarize(book, instant('2027-01-11')).status, 'after');
  assert.equal(summarize(book, instant('2026-09-08')).status, 'free');
  assert.equal(periodStart(1), '08:10');
  assert.equal(periodEnd(13), '21:05');
  assert.equal(periodLabel(a), '第 1–2 节');
  assert.equal(slotRange(a), '08:10 – 09:50');
  for (const [clock, status, title, minutes] of [
    ['08:09:59','next',a.name,1], ['08:10:00','active',a.name,100], ['09:49:59','active',a.name,1],
    ['09:50:00','next',b.name,20], ['10:10:00','active',b.name,100], ['11:50:00','done','',0]
  ]) {
    const summary = summarize(book, instant(start, clock));
    assert.equal(summary.todayCount, 2);
    assert.equal(summary.title, title, clock);
    assert.equal(summary.status, status, clock);
    assert.equal(summary.minutes, minutes, clock);
  }
});

test('hidden custom courses are restorable individually, cannot become accidental duplicates', () => {
  const base = saveCourse(empty(), lesson('实践', { hidden: true }));
  const hidden = base.courses[0];
  assert.equal(weeklyPlan(base, 1, base.termStart)[0].courses.length, 0);
  assert.equal(summarize(base, instant(base.termStart)).todayCount, 0);
  assert.throws(() => saveCourse(base, lesson('实践')), /相同课程/);
  const visible = copyCourse(hidden);
  visible.hidden = false;
  const restored = saveCourse(base, visible);
  assert.equal(base.courses[0].hidden, true);
  assert.equal(weeklyPlan(restored, 1, base.termStart)[0].courses.length, 1);
  assert.equal(deleteCourse(restored, visible.id).courses.length, 0);
  assert.deepEqual(setTerm(base, base.termStart, 2).courses[0].weeks, [1,2,3]);
  assert.throws(() => deleteCourse(restored, 77));
});

test('conflicts require visible shared week, weekday and inclusive overlapping periods', () => {
  const a = lesson('A', { weeks: [1,3,5] });
  const b = lesson('B', { first: 2, last: 3, weeks: [2,4] });
  assert.equal(conflicts(a, b), false);
  b.weeks.push(5);
  assert.equal(conflicts(a, b), true);
  b.day = 2;
  assert.equal(conflicts(a, b), false);
  b.day = 1;
  const book = saveCourse(saveCourse(empty(), b), a);
  assert.equal(firstConflict(book, a), 'B');
  assert.deepEqual(weeklyPlan(book, 3, '2026-09-21')[0].conflicts, []);
  assert.deepEqual(weeklyPlan(book, 5, '2026-10-05')[0].conflicts.sort(), [1,2]);
  b.hidden = true;
  assert.equal(conflicts(a, b), false);
});

test('seeded differential: ordered week index matches naive scan and pairwise overlaps', () => {
  let seed = 12345;
  function random(n) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed % n;
  }
  for (let r = 0; r < 100; r++) {
    const data = empty();
    for (let n = 1; n <= 55; n++) {
      const first = 1 + random(13);
      const next = lesson('课程' + n, {id:n, first, last:first+random(14-first), hidden:random(9) === 0,
        day:1+random(7), weeks: [1,2,3,4,5,6].filter(() => random(3) !== 0)});
      if (next.weeks.length > 0) data.courses.push(next);
    }
    for (let week = 1; week <= 6; week++) {
      const groups = weeklyPlan(data, week, '2026-09-08');
      assert.equal(groups.length, 7);
      for (const day of groups) {
        const expected = data.courses.filter(c => c.day === day.day && !c.hidden && c.weeks.includes(week))
          .sort((a,b) => a.first - b.first || a.last - b.last || a.id - b.id);
        assert.deepEqual(day.courses, expected);
        assert.equal(day.isToday, week === 1 && day.day === 2);
        const ids = expected.filter(c => expected.some(other => conflicts(c, other))).map(c => c.id);
        assert.deepEqual(day.conflicts, ids);
      }
    }
  }
});

test('spreadsheet preview merges duplicate weeks, preserves hidden rows and never mutates original', () => {
  const source = saveCourse(empty(), lesson('实验', { weeks: [1], hidden: true }));
  const input = '实验|周一|1-2|1-3|明科1309\n实验\t星期一\t1-2\t1-4\t明科1309\n声乐|周天|9-10|1-20双';
  const preview = previewImport(source, input);
  assert.equal(source.courses.length, 1);
  assert.equal(source.termWeeks, 18);
  assert.equal(preview.data.termWeeks, 20);
  assert.equal(preview.data.courses.length, 3);
  assert.equal(preview.added, 2);
  assert.equal(preview.data.courses[1].hidden, true);
  assert.deepEqual(preview.data.courses[1].weeks, [2,3,4]);
  assert.equal(preview.data.courses[2].day, 7);
  assert.equal(previewImport(preview.data, input).added, 0);
});

test('Zhengfang payload accepts string envelopes and packed section times, drops student info', () => {
  const payload = { data: JSON.stringify({
    xsxx: {XM:'私人字段不会保存'}, kbList:[
      {kcmc:'实验', xqj:1, jcs:'01020708', zcd:'1-16周(单)', cdmc:'A101', xm:'李老师'},
      {courseName:'英语', xqjmc:'星期一', classSessions:'第2-3节', classWeek:'1-8,11-16', teacher:'王老师'}
    ]
  }) };
  const result = previewImport(empty(), JSON.stringify(payload));
  assert.equal(result.added, 3);
  assert.equal(result.conflicts, 1);
  assert.deepEqual(result.data.courses[0].weeks, [1,3,5,7,9,11,13,15]);
  assert.equal(result.data.courses[1].first, 7);
  assert.equal(result.data.courses[1].last, 8);
  assert.ok(!JSON.stringify(result).includes('私人字段'));
});

test('no partial or oversized import; invalid storage never silently becomes a blank book', () => {
  const book = saveCourse(empty(), lesson());
  const prior = JSON.stringify(book);
  for (const bad of [' ', '{', '{"kbList":[]}', '英语|周四|3-2|2', '英语|1|3|2\n坏行', '英语|1|14|3',
    '英语|1|3|32', '英语|8|1|2', 'a'.repeat(MAX_IMPORT+1), 'abc|2|3|4\n'.repeat(MAX_COURSES + 1)]) {
    assert.throws(() => previewImport(book, bad));
    assert.equal(JSON.stringify(book), prior);
  }
  for (const corrupted of ['', '{}', 'broken', JSON.stringify({...book, version:2}),
    JSON.stringify({...book, courses: [book.courses[0], book.courses[0]]}),
    JSON.stringify({...book, courses: [{...book.courses[0], weeks:[4,3]}]})]) {
    assert.throws(() => decodeSchedule(corrupted));
  }
  assert.deepEqual(decodeSchedule(prior), book);
  assert.ok(!JSON.stringify(decodeSchedule(JSON.stringify({...book, extra:'drop'}))).includes('extra'));
});

test('vault: stale/busy writes rejected, later readers see committed snapshots, disk failure preserves state', async () => {
  let content;
  let throwOnWrite = false;
  const disk = {
    async read() { return content },
    async replace(text) {
      if (throwOnWrite) throw new Error('DISK_FAILURE');
      content = text;
    }
  };
  const vault = new ScheduleVault();
  assert.equal((await vault.read(disk)).courses.length, 0);
  const draft = saveCourse(empty(), lesson());
  const one = vault.commit(disk, draft);
  const readDuring = vault.read(disk);
  await assert.rejects(vault.commit(disk, draft), /SCHEDULE_BUSY/);
  const first = await one;
  assert.equal(first.revision, 1);
  assert.equal((await readDuring).revision, 1);
  await assert.rejects(vault.commit(disk, draft), /STALE_SCHEDULE/);
  const next = saveCourse(first, lesson('钢琴'));
  throwOnWrite = true;
  const failing = vault.commit(disk, next);
  const afterFailure = vault.read(disk);
  await assert.rejects(failing, /DISK_FAILURE/);
  assert.deepEqual(await afterFailure, first);
  throwOnWrite = false;
  assert.equal((await vault.commit(disk, next)).revision, 2);
  content = '';
  await assert.rejects(vault.read(disk));
  await assert.rejects(vault.commit(disk, empty()));
  assert.equal(content, '');
});
