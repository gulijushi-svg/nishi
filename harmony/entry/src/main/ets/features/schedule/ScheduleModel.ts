/**
 * Local, single-term course book. No browser session, account or hidden demo courses.
 * The calendar is always the school's civil day, including when the phone travels.
 * Mirrors NishiCore ScheduleModels.swift, not the phone's locale or UTC weekday.
 */
const DAY_MS: number = 86400000;
const CHINA_OFFSET: number = 8 * 3600000;
export const MAX_WEEKS: number = 30;
export const MAX_COURSES: number = 300;
export const MAX_IMPORT: number = 100000;
export const MAX_STORED: number = 300000;
export const DAY_LABELS: string[] = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const START: number[] = [490, 545, 610, 665, 740, 785, 850, 905, 970, 1025, 1110, 1165, 1220];
const END: number[] = [535, 590, 655, 710, 785, 830, 895, 950, 1015, 1070, 1155, 1210, 1265];
export const PERIOD_COUNT: number = START.length;

export class Course {
  id: number = 0;
  name: string = '';
  teacher: string = '';
  place: string = '';
  campus: string = '';
  className: string = '';
  source: string = 'manual';
  day: number = 1;
  first: number = 1;
  last: number = 2;
  weeks: number[] = [];
  // Keep the inclusive editor range even when an endpoint has the other parity.
  fromWeek?: number;
  throughWeek?: number;
  parity?: number;
  hidden: boolean = false;
}

export class ScheduleData {
  version: number = 1;
  // In-memory provenance only. decodeSchedule deliberately ignores this field.
  storageScope?: number;
  revision: number = 0;
  // Persisted locally across semesters. A new native teaching login starts a new generation.
  teachingGeneration: number = 0;
  nextId: number = 1;
  termStart: string = '';
  termWeeks: number = 18;
  academicYear: number = 0;
  semester: number = 0;
  cleanupSource: string = '';
  courses: Course[] = [];
  starts: number[] = START.slice();
  ends: number[] = END.slice();
  showWeekends: boolean = true;
  reminderLead: number = -1;
  changes: ScheduleChange[] = [];
}


/** Only this occurrence changes. A recurring class remains intact and can be restored in one tap. */
export class ScheduleChange {
  courseId: number = 0;
  sourceWeek: number = 1;
  targetWeek: number = 1;
  cancelled: boolean = false;
  day: number = 1;
  first: number = 1;
  last: number = 2;
  place: string = '';
}

export function changeFor(course: Course, week: number): ScheduleChange {
  const change = new ScheduleChange();
  change.courseId = course.id;
  change.sourceWeek = week;
  change.targetWeek = week;
  change.day = course.day;
  change.first = course.first;
  change.last = course.last;
  change.place = course.place;
  return change;
}

function validatedChange(book: ScheduleData, raw: ScheduleChange): ScheduleChange {
  if (!raw || typeof raw.cancelled !== 'boolean') throw new Error('无效的调课记录');
  const original = book.courses.find((c: Course) => c.id === raw.courseId);
  if (!original || !original.weeks.includes(raw.sourceWeek)) throw new Error('原课程周次已变化，请先恢复对应调课');
  const change = changeFor(original, raw.sourceWeek);
  change.cancelled = raw.cancelled;
  if (!change.cancelled) {
    change.targetWeek = numberIn(raw.targetWeek, 1, MAX_WEEKS, '调课周次超出学期');
    change.day = numberIn(raw.day, 1, 7, '请填写调课后的星期');
    change.first = numberIn(raw.first, 1, PERIOD_COUNT, '请核对新节次');
    change.last = numberIn(raw.last, change.first, PERIOD_COUNT, '结束节次须不早于开始');
    change.place = textField(raw.place, 64, '新地点', false);
  }
  return change;
}

function copyChanges(source: ScheduleData, target: ScheduleData): void {
  if (source.changes === undefined) return;
  if (!Array.isArray(source.changes) || source.changes.length > MAX_COURSES) throw new Error('调课记录过多');
  const keys = new Set<string>();
  target.changes = source.changes.map((raw: ScheduleChange) => {
    const entry = validatedChange(target, raw);
    const key = entry.courseId.toString() + ':' + entry.sourceWeek.toString();
    if (keys.has(key)) throw new Error('同一个时段有多条调课记录');
    keys.add(key);
    return entry;
  });
}

export function undoChange(book: ScheduleData, entry: ScheduleChange): ScheduleData {
  const result = copyBook(book);
  result.changes = result.changes.filter((c: ScheduleChange) =>
    c.courseId !== entry.courseId || c.sourceWeek !== entry.sourceWeek);
  return result;
}

export function applyChange(book: ScheduleData, entry: ScheduleChange): ScheduleData {
  const change = validatedChange(book, entry);
  const result = undoChange(book, entry);
  if (result.changes.length >= MAX_COURSES) throw new Error('调课记录已满');
  result.changes.push(change);
  return result;
}

export function movedId(entry: ScheduleChange): number {
  // Negative keys identify individual changes in projected views only. Persistent course IDs are positive.
  return -(entry.courseId * (MAX_WEEKS + 1) + entry.sourceWeek);
}

function projectedCourse(source: Course, entry: ScheduleChange): Course {
  const course = copyCourse(source);
  course.id = movedId(entry);
  course.weeks = [entry.targetWeek];
  course.day = entry.day;
  course.first = entry.first;
  course.last = entry.last;
  course.place = entry.place;
  return course;
}

function weekOccurrences(book: ScheduleData, week: number): Course[] {
  const result: Course[] = [];
  const ignored = new Set<number>();
  const byId = new Map<number, Course>();
  for (const change of book.changes) {
    if (change.sourceWeek === week) ignored.add(change.courseId);
  }
  for (const course of book.courses) {
    if (course.hidden) continue;
    byId.set(course.id, course);
    if (course.weeks.includes(week) && !ignored.has(course.id)) result.push(course);
  }
  for (const change of book.changes) {
    const original = byId.get(change.courseId);
    if (original && !change.cancelled && change.targetWeek === week) result.push(projectedCourse(original, change));
  }
  return result;
}

export function changeText(book: ScheduleData, change: ScheduleChange): string {
  const original = book.courses.find((c: Course) => c.id === change.courseId);
  if (!original) return '课程不存在';
  const from = original.name + '  ·  第 ' + change.sourceWeek.toString() + ' 周' +
    DAY_LABELS[original.day - 1] + ' ' + periodLabel(original);
  if (change.cancelled) return from + ' 停课';
  return from + ' → 第 ' + change.targetWeek.toString() + ' 周' +
    DAY_LABELS[change.day - 1] + ' ' + periodLabel(projectedCourse(original, change)) +
    (change.place ? ' · ' + change.place : '');
}

export class ScheduleSummary {
  status: string = 'empty';
  week: number = 0;
  todayCount: number = 0;
  title: string = '';
  place: string = '';
  time: string = '';
  minutes: number = 0;
}

export class DayPlan {
  day: number = 1;
  date: string = '';
  isToday: boolean = false;
  courses: Course[] = [];
  conflicts: number[] = [];
}

export class ImportPreview {
  data: ScheduleData = new ScheduleData();
  added: number = 0;
  skipped: number = 0;
  conflicts: number = 0;
  highestWeek: number = 0;
  names: string[] = [];
  termNote: string = '';
}

function two(value: number): string {
  return (value < 10 ? '0' : '') + value.toString();
}

function civilISO(day: number): string {
  const date = new Date(day * DAY_MS);
  return date.getUTCFullYear().toString() + '-' + two(date.getUTCMonth() + 1) + '-' + two(date.getUTCDate());
}

export function todayISO(now: number = Date.now()): string {
  return civilISO(Math.floor((now + CHINA_OFFSET) / DAY_MS));
}

function parseDay(iso: string): number {
  if (typeof iso !== 'string' || !/^(?:19|20|21)[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(iso)) {
    throw new Error('请填写日期，格式为 2026-09-07');
  }
  const value = Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / DAY_MS;
  if (civilISO(value) !== iso) {
    throw new Error('日期不存在，请按校历核对');
  }
  return value;
}

export function dayOfWeek(iso: string): number {
  return ((parseDay(iso) + 3) % 7 + 7) % 7 + 1;
}

export function defaultStart(year: number, term: number): string {
  // In the upstream xnm convention year is the autumn semester's year.
  const anchor = term === 2 ? Date.UTC(year + 1, 1, 23) :
    (term === 3 ? Date.UTC(year + 1, 5, 1) : Date.UTC(year, 8, 7));
  const day = anchor / DAY_MS;
  return civilISO(day + (7 - (day + 3) % 7) % 7);
}

export function initialSchedule(now: number = Date.now()): ScheduleData {
  const date = new Date(now + CHINA_OFFSET);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const data = new ScheduleData();
  // Empty storage must remain decodable even near the first/last supported
  // academic year or on a device that rebooted with an unsynchronized clock.
  const chosen = month >= 9 ? year : year - 1;
  const semester = month >= 3 && month < 9 ? 2 : 1;
  const inferred = defaultStart(chosen, semester);
  data.academicYear = Math.max(2000, Math.min(2099, Number.isFinite(chosen) ? chosen : 2026));
  data.semester = semester;
  data.termStart = !Number.isFinite(year) || inferred < '2000-01-03' ? '2000-01-03' :
    (inferred > '2099-08-24' ? '2099-08-24' : inferred);
  return data;
}

/** Actual ISO weekday (1 = Mon .. 7 = Sun) in school civil time. Never shifts on non-Monday term anchors. */
export function teachingDay(_data: ScheduleData, iso: string): number {
  return dayOfWeek(iso);
}

/** Zero means outside the configured term. Only navigation is clamped. */
export function teachingWeek(data: ScheduleData, iso: string): number {
  const offset = parseDay(iso) - parseDay(data.termStart);
  if (offset < 0 || offset >= data.termWeeks * 7) {
    return 0;
  }
  return Math.floor(offset / 7) + 1;
}

export function browseWeek(data: ScheduleData, iso: string): number {
  return Math.min(data.termWeeks, Math.max(1, Math.floor((parseDay(iso) - parseDay(data.termStart)) / 7) + 1));
}

/** Display anchor helper (iOS NishiDisplayUtils.mondayAlignedWeekStart): Monday of the week containing iso. */
export function mondayAlignedISO(iso: string): string {
  const day = parseDay(iso);
  return civilISO(day - (dayOfWeek(iso) - 1));
}

/** Week-counting anchor (iOS TermCalculator.weekStart): exact start date of teaching week `week`. */
export function weekStartISO(data: ScheduleData, week: number): string {
  return civilISO(parseDay(data.termStart) + Math.max(0, week - 1) * 7);
}

/** Display anchor for week grid headers: Monday of the calendar week containing weekStartISO(data, week). */
export function weekDisplayStartISO(data: ScheduleData, week: number): string {
  return mondayAlignedISO(weekStartISO(data, week));
}

/** Actual civil date inside teaching week `week` for ISO weekday `weekday` (1 = Mon .. 7 = Sun). */
export function teachingDateFor(book: ScheduleData, week: number, weekday: number): string {
  numberIn(week, 1, book.termWeeks, '周次超出学期');
  numberIn(weekday, 1, 7, '星期应为 1 至 7');
  const start = parseDay(book.termStart) + (week - 1) * 7;
  const startWeekday = ((start + 3) % 7 + 7) % 7 + 1;
  const delta = (weekday - startWeekday + 7) % 7;
  return civilISO(start + delta);
}

/** Single-day projection for an exact civil date using 7-day teachingWeek and actual ISO weekday. */
export function dayPlanForDate(book: ScheduleData, iso: string, today: string = iso): DayPlan {
  const day = new DayPlan();
  day.day = dayOfWeek(iso);
  day.date = iso;
  day.isToday = iso === today;
  const week = teachingWeek(book, iso);
  if (week === 0) return day;
  const bucket = weeklyPlan(book, week, today)[day.day - 1];
  day.courses = bucket.courses.slice();
  day.conflicts = bucket.conflicts.slice();
  return day;
}

export function slotText(value: number): string {
  return two(Math.floor(value / 60)) + ':' + two(value % 60);
}

export function periodStart(first: number, book?: ScheduleData): string {
  return slotText((book ? book.starts : START)[first - 1]);
}

export function periodEnd(last: number, book?: ScheduleData): string {
  return slotText((book ? book.ends : END)[last - 1]);
}

export function slotRange(course: Course, book?: ScheduleData): string {
  return periodStart(course.first, book) + ' – ' + periodEnd(course.last, book);
}

export function periodLabel(course: Course): string {
  return '第 ' + course.first.toString() + (course.first === course.last ? '' : '–' + course.last.toString()) + ' 节';
}

function textField(value: string, max: number, field: string, required: boolean): string {
  if (typeof value !== 'string' || (required && value.trim().length === 0)) {
    throw new Error('请填写' + field);
  }
  const cleaned = value.trim();
  if (cleaned.length > max || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(cleaned)) {
    throw new Error(field + '最多 ' + max.toString() + ' 个字符，不能换行');
  }
  return cleaned;
}

function numberIn(value: number, min: number, max: number, description: string): number {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(description);
  }
  return value;
}

function checkNameAndSlot(course: Course): void {
  textField(course.name, 64, '课程名称', true);
  textField(course.place, 64, '上课地点', false);
  textField(course.teacher, 40, '教师姓名', false);
  if (course.campus !== undefined) textField(course.campus, 64, '校区', false);
  if (course.className !== undefined) textField(course.className, 64, '教学班', false);
  if (course.source !== undefined && !['manual', 'teaching', 'learning'].includes(course.source)) throw new Error('课程来源不正确');
  numberIn(course.day, 1, 7, '星期应为 1 至 7');
  numberIn(course.first, 1, PERIOD_COUNT, '起始节次应为 1 至 13');
  numberIn(course.last, course.first, PERIOD_COUNT, '结束节次不能早于开始，最多到第 13 节');
}

function checkCourse(course: Course, maximum: number): void {
  checkNameAndSlot(course);
  if (!Array.isArray(course.weeks) || course.weeks.length === 0 || course.weeks.length > maximum) {
    throw new Error('至少选一周，且不能超过学期周数');
  }
  let previous = 0;
  for (const week of course.weeks) {
    previous = numberIn(week, previous + 1, maximum, '周次不正确，请检查学期周数');
  }
  if (typeof course.hidden !== 'boolean') {
    throw new Error('课程可见状态无效');
  }
}

function checkTerm(start: string, weeks: number): void {
  if (typeof start !== 'string' || !start.startsWith('20')) throw new Error('学期应在 2000 至 2099 年之间');
  // Term start may be any calendar day; week counting strides every 7 days from this anchor,
  // single-day views use actual ISO weekday, and week grid headers align to Monday.
  parseDay(start);
  numberIn(weeks, 1, MAX_WEEKS, '学期周数应为 1 至 30');
  if (parseDay(start) + 7 * weeks - 1 >= Date.UTC(2100, 0, 1) / DAY_MS) {
    throw new Error('学期结束时间不能超过 2099 年');
  }
}


/** v1 migration: old books predate optional display, bell and reminder settings. */
function copyPreferences(source: ScheduleData, target: ScheduleData): void {
  const starts = source.starts === undefined ? START : source.starts;
  const ends = source.ends === undefined ? END : source.ends;
  if (!Array.isArray(starts) || !Array.isArray(ends) || starts.length !== PERIOD_COUNT || ends.length !== PERIOD_COUNT) {
    throw new Error('请填写完整的 13 节作息时间');
  }
  let floor = 0;
  for (let i = 0; i < PERIOD_COUNT; i++) {
    const name = '第 ' + (i + 1).toString() + ' 节';
    numberIn(starts[i], floor, 1438, name + '开始时间不可早于上一节结束');
    numberIn(ends[i], starts[i] + 1, 1439, name + '结束时间须晚于开始');
    floor = ends[i];
  }
  target.starts = starts.slice();
  target.ends = ends.slice();
  target.showWeekends = source.showWeekends === undefined ? true : source.showWeekends;
  if (typeof target.showWeekends !== 'boolean') throw new Error('无效的周末选项');
  target.reminderLead = source.reminderLead === undefined ? -1 :
    numberIn(source.reminderLead, -1, 120, '提醒时间应在上课前 0 至 120 分钟');
}

export function parseClock(raw: string): number {
  const value = /^(\d{1,2})[:：](\d{2})$/.exec(raw.trim());
  if (!value || Number(value[1]) > 23 || Number(value[2]) > 59) {
    throw new Error('时间请按 08:10 的格式填写');
  }
  return Number(value[1]) * 60 + Number(value[2]);
}

export function setPreferences(source: ScheduleData, starts: number[], ends: number[], showWeekends: boolean,
  reminderLead: number): ScheduleData {
  const candidate = new ScheduleData();
  candidate.starts = starts;
  candidate.ends = ends;
  candidate.showWeekends = showWeekends;
  candidate.reminderLead = reminderLead;
  const result = copyBook(source);
  copyPreferences(candidate, result);
  return result;
}

export function daysToDisplay(days: DayPlan[], showWeekends: boolean, selected: number): DayPlan[] {
  return showWeekends || selected > 5 || days.some((d: DayPlan) => d.day > 5 && d.courses.length > 0) ?
    days : days.slice(0, 5);
}

/** Restores only the fields we own; bad data must never become an empty, writable book. */
export function decodeSchedule(json: string): ScheduleData {
  if (json.length === 0 || json.length > MAX_STORED) {
    throw new Error('本地课表内容异常');
  }
  const raw: ScheduleData = JSON.parse(json) as ScheduleData;
  if (!raw || raw.version !== 1 || !Array.isArray(raw.courses) || raw.courses.length > MAX_COURSES) {
    throw new Error('不支持的本地课表版本');
  }
  checkTerm(raw.termStart, raw.termWeeks);
  const book = new ScheduleData();
  copyPreferences(raw, book);
  book.academicYear = raw.academicYear === undefined ? 0 : numberIn(raw.academicYear, 0, 2099, '无效的学年');
  book.semester = raw.semester === undefined ? 0 : numberIn(raw.semester, 0, 3, '无效的学期');
  book.cleanupSource = raw.cleanupSource === undefined ? '' : raw.cleanupSource;
  if (!['', 'teaching', 'learning', 'all'].includes(book.cleanupSource)) throw new Error('无效的同步状态');
  book.termStart = raw.termStart;
  book.termWeeks = raw.termWeeks;
  book.revision = numberIn(raw.revision, 0, 2147483647, '无效的版本号');
  book.teachingGeneration = raw.teachingGeneration === undefined ? 0 :
    numberIn(raw.teachingGeneration, 0, 2147483647, '无效的教务课表代号');
  book.nextId = numberIn(raw.nextId, 1, 2147483647, '无效的课程编号');
  const ids = new Set<number>();
  for (const row of raw.courses) {
    if (!row) {
      throw new Error('课程为空');
    }
    checkCourse(row, MAX_WEEKS);
    numberIn(row.id, 1, book.nextId - 1, '无效的课程编号');
    if (ids.has(row.id)) {
      throw new Error('重复的课程编号');
    }
    ids.add(row.id);
    book.courses.push(copyCourse(row));
  }
  copyChanges(raw, book);
  return book;
}

export function copyCourse(source: Course): Course {
  const c = new Course();
  c.id = source.id;
  c.name = source.name.trim();
  c.teacher = source.teacher.trim();
  c.place = source.place.trim();
  c.campus = (source.campus || '').trim();
  c.className = (source.className || '').trim();
  c.source = source.source || 'manual';
  c.day = source.day;
  c.first = source.first;
  c.last = source.last;
  c.weeks = source.weeks.slice();
  const from = source.fromWeek ?? 0;
  const through = source.throughWeek ?? 0;
  const parity = source.parity ?? -1;
  if (c.source === 'manual' && Number.isInteger(from) && Number.isInteger(through) &&
    from >= 1 && through >= from && through <= MAX_WEEKS && [0, 1, 2].includes(parity)) {
    const expected: number[] = [];
    for (let w = from; w <= through; w++) {
      if (parity === 0 || w % 2 === parity % 2) expected.push(w);
    }
    // A legacy edit, split, or import can change the actual list. Never override it with stale metadata.
    if (expected.join(',') === c.weeks.join(',')) {
      c.fromWeek = from;
      c.throughWeek = through;
      c.parity = parity;
    }
  }
  c.hidden = source.hidden;
  return c;
}

function copyBook(source: ScheduleData): ScheduleData {
  const result = new ScheduleData();
  result.storageScope = source.storageScope;
  copyPreferences(source, result);
  result.academicYear = source.academicYear;
  result.semester = source.semester;
  result.cleanupSource = source.cleanupSource;
  result.termStart = source.termStart;
  result.termWeeks = source.termWeeks;
  result.revision = source.revision;
  result.teachingGeneration = source.teachingGeneration;
  result.nextId = source.nextId;
  result.courses = source.courses.map((c: Course) => copyCourse(c));
  copyChanges(source, result);
  return result;
}

export function setTerm(source: ScheduleData, start: string, weeks: number): ScheduleData {
  checkTerm(start, weeks);
  const data = copyBook(source);
  // Changing visible term length must not delete higher-week source records.
  data.termStart = start;
  data.termWeeks = weeks;
  return data;
}

function sameSlot(a: Course, b: Course): boolean {
  return a.name === b.name && a.day === b.day && a.first === b.first && a.last === b.last &&
    a.teacher === b.teacher && a.place === b.place;
}

function overlap(a: Course, b: Course): boolean {
  return a.day === b.day && a.first <= b.last && b.first <= a.last;
}

export function conflicts(a: Course, b: Course): boolean {
  if (a.hidden || b.hidden || (a.id !== 0 && a.id === b.id) || !overlap(a, b)) {
    return false;
  }
  return a.weeks.some((week: number) => b.weeks.includes(week));
}

export function firstConflict(book: ScheduleData, candidate: Course): string {
  if (book.changes.length > 0) {
    for (const week of candidate.weeks) {
      if (book.changes.some((change: ScheduleChange) => change.sourceWeek === week && change.courseId === candidate.id)) continue;
      const match = weekOccurrences(book, week).find((c: Course) => conflicts(c, candidate));
      if (match) return match.name;
    }
    return '';
  }
  const other = book.courses.find((c: Course) => conflicts(c, candidate));
  return other ? other.name : '';
}

function insert(data: ScheduleData, entry: Course): void {
  if (data.courses.length >= MAX_COURSES || data.nextId >= 2147483647) {
    throw new Error('本地课表已满，请先清理不需要的课程');
  }
  entry.id = data.nextId;
  data.nextId += 1;
  data.courses.push(entry);
}

export function saveCourse(source: ScheduleData, candidate: Course, measuredByProvider: boolean = false): ScheduleData {
  checkCourse(candidate, candidate.id === 0 && !measuredByProvider ? source.termWeeks : MAX_WEEKS);
  const c = copyCourse(candidate);
  const data = copyBook(source);
  if (data.courses.some((other: Course) => other.id !== c.id && sameSlot(other, c) &&
    other.weeks.join(',') === c.weeks.join(','))) {
    throw new Error('已有相同课程，请在「管理」中查看');
  }
  if (c.id === 0) {
    insert(data, c);
  } else {
    const index = data.courses.findIndex((other: Course) => other.id === c.id);
    if (index < 0) {
      throw new Error('课程不存在，请重新打开课表');
    }
    data.courses[index] = c;
    copyChanges(source, data);
  }
  return data;
}

export function deleteCourse(source: ScheduleData, id: number): ScheduleData {
  const data = copyBook(source);
  const index = data.courses.findIndex((course: Course) => course.id === id);
  if (index < 0) {
    throw new Error('课程已不存在');
  }
  data.courses.splice(index, 1);
  data.changes = data.changes.filter((change: ScheduleChange) => change.courseId !== id);
  return data;
}

export function weeklyPlan(book: ScheduleData, week: number, today: string): DayPlan[] {
  numberIn(week, 1, book.termWeeks, '周次超出学期');
  const plan: DayPlan[] = [];
  // Display anchor: week grid headers always start on the Monday of weekStartISO(book, week).
  const base = parseDay(weekDisplayStartISO(book, week));
  let todayWeek = 0;
  let todayWeekday = 0;
  try {
    todayWeek = teachingWeek(book, today);
    todayWeekday = dayOfWeek(today);
  } catch {
    // Keep isToday false if caller omits or passes a non-ISO today value.
  }
  for (let i = 0; i < 7; i++) {
    const day = new DayPlan();
    day.day = i + 1;
    day.date = civilISO(base + i);
    day.isToday = todayWeek > 0 ? (todayWeek === week && day.day === todayWeekday) : day.date === today;
    plan.push(day);
  }
  for (const c of weekOccurrences(book, week)) plan[c.day - 1].courses.push(c);
  for (const day of plan) {
    day.courses.sort((a: Course, b: Course) => a.first - b.first || a.last - b.last || a.id - b.id);
    // Sorted starts: each row overlaps iff the longest preceding row reaches
    // it, or the next row starts before this one ends. O(n) even for 300 ties.
    let latestEnd = 0;
    for (let i = 0; i < day.courses.length; i++) {
      const c = day.courses[i];
      if (c.first <= latestEnd || (i + 1 < day.courses.length && day.courses[i + 1].first <= c.last)) {
        day.conflicts.push(c.id);
      }
      latestEnd = Math.max(latestEnd, c.last);
    }
  }
  return plan;
}

export function summarize(book: ScheduleData, now: number): ScheduleSummary {
  const result = new ScheduleSummary();
  const date = todayISO(now);
  result.week = teachingWeek(book, date);
  if (book.courses.length === 0) {
    return result;
  }
  if (result.week === 0) {
    result.status = date < book.termStart ? 'before' : 'after';
    return result;
  }
  const day = teachingDay(book, date);
  const minutes = Math.floor((now + CHINA_OFFSET) / 60000) % 1440;
  const rows = weeklyPlan(book, result.week, date)[day - 1].courses;
  result.todayCount = rows.length;
  result.status = rows.length === 0 ? 'free' : 'done';
  for (const c of rows) {
    const end = book.ends[c.last - 1];
    const start = book.starts[c.first - 1];
    if (minutes < end) {
      result.status = minutes < start ? 'next' : 'active';
      result.minutes = (minutes < start ? start : end) - minutes;
      result.title = c.name;
      result.place = c.place;
      result.time = slotRange(c, book);
      return result;
    }
  }
  return result;
}

export function parseWeeks(input: string, maximum: number = MAX_WEEKS): number[] {
  numberIn(maximum, 1, MAX_WEEKS, '学期周数应为 1 至 30');
  if (input.length > 240) {
    throw new Error('周次过长');
  }
  const cleaned = input.replace(/[{}\s第周]/g, '').replace(/[（]/g, '(').replace(/[）]/g, ')')
    .replace(/[～~–—至]/g, '-').replace(/\((单|双)\)/g, '$1');
  const set = new Set<number>();
  for (const part of cleaned.split(/[,，、;；]/)) {
    const match = /^(\d{1,2})(?:-(\d{1,2}))?([单双]?)$/.exec(part);
    if (!match) {
      throw new Error('周次可写为 1-16、1-16单 或 1-8,11-16');
    }
    const start = Number(match[1]);
    const last = match[2] ? Number(match[2]) : start;
    if (start < 1 || start > last || last > maximum) {
      throw new Error('周次应在 1 到 ' + maximum.toString() + ' 之间，起止不可颠倒');
    }
    for (let week = start; week <= last; week++) {
      if ((match[3] === '单' && week % 2 === 0) || (match[3] === '双' && week % 2 !== 0)) {
        continue;
      }
      set.add(week);
    }
  }
  if (set.size === 0) {
    throw new Error('选定范围内没有符合单双周的周次');
  }
  return Array.from(set).sort((a: number, b: number) => a - b);
}

export function formatWeeks(weeks: number[]): string {
  if (weeks.length === 0) {
    return '';
  }
  if (weeks.length >= 3 && weeks.every((week: number, index: number) => week === weeks[0] + index * 2)) {
    return weeks[0].toString() + '-' + weeks[weeks.length - 1].toString() + (weeks[0] % 2 === 1 ? '单' : '双');
  }
  const parts: string[] = [];
  let start = 0;
  while (start < weeks.length) {
    let end = start;
    while (end + 1 < weeks.length && weeks[end + 1] === weeks[end] + 1) {
      end++;
    }
    parts.push(weeks[start].toString() + (start === end ? '' : '-' + weeks[end].toString()));
    start = end + 1;
  }
  return parts.join(',');
}

function parseDayLabel(label: string): number {
  const day = label.trim().replace(/^(星期|周|礼拜)/, '');
  const cn = '一二三四五六日'.indexOf(day);
  if (day.length === 1 && cn >= 0) {
    return cn + 1;
  }
  if (day === '天') {
    return 7;
  }
  if (/^[1-7]$/.test(day)) {
    return Number(day);
  }
  throw new Error('星期请填 1 至 7 或周一至周日');
}

interface SchoolRow {
  kcmc?: string;
  kcm?: string;
  courseName?: string;
  xqj?: string | number;
  xqjmc?: string;
  jcs?: string;
  jc?: string;
  classSessions?: string;
  zcd?: string;
  kkzc?: string;
  zc?: string;
  classWeek?: string;
  cdmc?: string;
  xqmc?: string;
  campus?: string;
  className?: string;
  classroomName?: string;
  jxcd?: string;
  xm?: string;
  jsxm?: string;
  teacher?: string;
}

interface SchoolTable {
  xnm?: number | string;
  xqm?: number | string;
  firstWeekDate?: number | string;
  kbList?: SchoolRow[];
  kbxx?: SchoolRow[];
  tmp_list?: SchoolRow[];
  xsxx?: { BJMC?: string };
  data?: SchoolTable | string;
}

export class ImportedRow {
  name: string = '';
  campus: string = '';
  className: string = '';
  day: string = '';
  periods: string = '';
  weeks: string = '';
  place: string = '';
  teacher: string = '';
}

function schoolRows(text: string): ImportedRow[] {
  let table: SchoolTable;
  try {
    const envelope = JSON.parse(text) as SchoolTable;
    if (typeof envelope.data === 'string') {
      table = JSON.parse(envelope.data) as SchoolTable;
    } else {
      table = envelope.data || envelope;
    }
  } catch {
    throw new Error('无法解析 JSON，请粘贴完整的 kbList 课表');
  }
  if (!table || typeof table !== 'object') {
    throw new Error('未找到 kbList 课程数据');
  }
  const entries = table.kbList || table.kbxx || table.tmp_list;
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > MAX_COURSES) {
    throw new Error('需包含 1 至 300 条 kbList 课程数据');
  }
  const rows: ImportedRow[] = [];
  for (const item of entries) {
    if (!item || typeof item !== 'object') {
      throw new Error('列表里有无法识别的课程');
    }
    const row = new ImportedRow();
    row.name = item.kcmc || item.kcm || item.courseName || '';
    row.day = typeof item.xqj === 'number' ? item.xqj.toString() : (item.xqj || item.xqjmc || '');
    row.periods = item.jcs || item.jc || item.classSessions || '';
    row.weeks = item.zcd || item.kkzc || item.zc || item.classWeek || '';
    row.place = item.cdmc || item.classroomName || item.jxcd || '';
    row.teacher = item.xm || item.jsxm || item.teacher || '';
    row.campus = item.xqmc || item.campus || '';
    row.className = item.className || table.xsxx?.BJMC || '';
    rows.push(row);
  }
  return rows;
}

function textRows(text: string): ImportedRow[] {
  const rows: ImportedRow[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) {
      continue;
    }
    const fields = lines[i].split(/\t|[|｜]/);
    if (fields.length < 4 || fields.length > 6) {
      throw new Error('第 ' + (i + 1).toString() + ' 行格式不对，使用 | 或制表符分隔 4 到 6 列');
    }
    const row = new ImportedRow();
    row.name = fields[0];
    row.day = fields[1];
    row.periods = fields[2];
    row.weeks = fields[3];
    row.place = fields[4] || '';
    row.teacher = fields[5] || '';
    rows.push(row);
    if (rows.length > MAX_COURSES) {
      throw new Error('一次最多导入 300 条课程');
    }
  }
  return rows;
}

function addRange(out: Course[], row: ImportedRow, first: number, last: number): void {
  const c = new Course();
  c.name = textField(row.name, 64, '课程名称', true);
  c.teacher = textField(row.teacher, 40, '教师姓名', false);
  c.place = textField(row.place, 64, '上课地点', false);
  c.campus = textField(row.campus, 64, '校区', false);
  c.className = textField(row.className, 64, '教学班', false);
  c.day = parseDayLabel(row.day);
  c.first = first;
  c.last = last;
  c.weeks = parseWeeks(row.weeks);
  checkCourse(c, MAX_WEEKS);
  const same = out.find((other: Course) => sameSlot(other, c));
  if (same) {
    same.weeks = Array.from(new Set<number>(same.weeks.concat(c.weeks))).sort((a: number, b: number) => a - b);
  } else {
    if (out.length >= MAX_COURSES) {
      throw new Error('一次最多导入 300 个课程时段');
    }
    out.push(c);
  }
}

function splitPeriods(row: ImportedRow, out: Course[]): void {
  if (typeof row.periods !== 'string' || typeof row.weeks !== 'string' || typeof row.day !== 'string' ||
    row.periods.length > 80 || row.day.length > 12) {
    throw new Error('节次、周次或星期格式不正确');
  }
  const parts = row.periods.replace(/[第节\s]/g, '').replace(/[～~–—至]/g, '-').split(/[,，、;；]/);
  for (const part of parts) {
    if (/^0\d{3}(?:\d{4})*$/.test(part)) {
      for (let i = 0; i < part.length; i += 4) {
        addRange(out, row, Number(part.slice(i, i + 2)), Number(part.slice(i + 2, i + 4)));
      }
    } else {
      const match = /^(\d{1,2})(?:-(\d{1,2}))?$/.exec(part);
      if (!match) {
        throw new Error('请按 1-2、3 或 1-2,7-8 填写节次');
      }
      addRange(out, row, Number(match[1]), Number(match[2] || match[1]));
    }
  }
}

/** Parse only user-provided text. Never extract profile, cookie or credential fields. */
export function previewImport(source: ScheduleData, input: string): ImportPreview {
  if (input.length > MAX_IMPORT) {
    throw new Error('内容过长，请分批导入');
  }
  const text = input.trim();
  if (text.length === 0) {
    throw new Error('请先粘贴课程');
  }
  if (text.startsWith('{')) return previewAcademicImport(source, text);
  return previewRows(source, textRows(text));
}

/**
 * Never merge a known foreign term into a populated timetable. A first import can
 * select an inferred anchor, but the new date must be shown in the preview first.
 */
export function previewAcademicImport(source: ScheduleData, input: string, selectedYear: number = 0,
  semester: number = 0): ImportPreview {
  if (input.length > 524288) throw new Error('课表内容过长，请分批导入');
  const text = input.trim();
  if (!text.startsWith('{')) return previewImport(source, input);
  let envelope: SchoolTable;
  try {
    envelope = JSON.parse(text) as SchoolTable;
  } catch {
    throw new Error('无法解析课表 JSON');
  }
  let year = selectedYear;
  let term = semester;
  if (envelope.xnm !== undefined && envelope.xqm !== undefined) {
    const rawYear = Number(envelope.xnm);
    const rawCode = Number(envelope.xqm);
    const rawTerm = rawCode === 3 || rawCode === 1 ? 1 : (rawCode === 12 || rawCode === 2 ? 2 : (rawCode === 16 ? 3 : 0));
    if (!rawTerm || (year && (rawYear !== year || rawTerm !== term))) throw new Error('服务器学期与所选学期不一致');
    year = rawYear;
    term = rawTerm;
  }

  let suggested = '';
  if (year || term) {
    numberIn(year, 2000, 2099, '学年格式不正确');
    numberIn(term, 1, 3, '学期格式不正确');
    suggested = defaultStart(year, term);
  }
  if (envelope.firstWeekDate !== undefined && envelope.firstWeekDate !== 0) {
    let millis = Number(envelope.firstWeekDate);
    if (millis > 0 && millis < 10000000000) millis *= 1000;
    numberIn(millis, Date.UTC(2000, 0, 1) - CHINA_OFFSET, Date.UTC(2100, 0, 1) - CHINA_OFFSET - 1, '开学日期异常');
    suggested = todayISO(millis);
  }
  let destination = source;
  if (suggested && Math.abs(parseDay(suggested) - parseDay(source.termStart)) > 42) {
    if (source.courses.length > 0) throw new Error('学期不一致，已停止合并。请核对学年、学期和开学日期。');
    destination = setTerm(source, suggested, source.termWeeks);
  }
  // School responses often contain unrelated student data. Reproject useful columns
  // rather than enlarging the manual import limit or retaining the raw envelope.
  const rows = schoolRows(text);
  const result = previewRows(destination, rows);
  if (suggested && suggested !== result.data.termStart) {
    result.termNote = '来源第一周约为 ' + suggested + '，保留本机校历 ' + result.data.termStart + '。';
  } else if (result.data.termStart !== source.termStart) {
    result.termNote = '确认后第一周将从 ' + result.data.termStart + ' 开始，请对照校历核对。';
  } else if (!suggested && source.courses.length > 0) {
    result.termNote = '来源没有可核对的学期，请确认是同一学期再合并。';
  }
  return result;
}

function previewRows(source: ScheduleData, rows: ImportedRow[]): ImportPreview {
  const incoming: Course[] = [];
  for (let i = 0; i < rows.length; i++) {
    try {
      splitPeriods(rows[i], incoming);
    } catch (e) {
      throw new Error('第 ' + (i + 1).toString() + ' 条：' + (e instanceof Error ? e.message : '课程格式不正确'));
    }
  }
  const result = new ImportPreview();
  result.data = copyBook(source);
  for (const c of incoming) {
    // Preserve local edits, including an intentional hide. Repeated imports are idempotent.
    const matches = result.data.courses.filter((other: Course) => sameSlot(other, c));
    c.weeks = c.weeks.filter((week: number) => !matches.some((other: Course) => other.weeks.includes(week)));
    if (c.weeks.length === 0) {
      result.skipped++;
      continue;
    }
    result.highestWeek = Math.max(result.highestWeek, c.weeks[c.weeks.length - 1]);
    c.hidden = matches.length > 0 && matches.every((other: Course) => other.hidden);
    if (firstConflict(result.data, c).length > 0) {
      result.conflicts++;
    }
    insert(result.data, c);
    result.names.push(c.name + ' · ' + DAY_LABELS[c.day - 1] + ' ' + periodLabel(c) +
      ' · ' + formatWeeks(c.weeks) + ' 周' + (c.hidden ? ' · 隐藏' : ''));
    result.added++;
  }
  result.data.termWeeks = Math.max(result.data.termWeeks, result.highestWeek);
  return result;
}



/** Keep duration, prefer the closest start on the same weekday, then the nearest alternate day. */
export function nearestFree(book: ScheduleData, candidate: Course): Course | undefined {
  const duration = candidate.last - candidate.first + 1;
  if (duration < 1 || duration > PERIOD_COUNT || candidate.weeks.length === 0) return undefined;
  const occupied: boolean[][] = [];
  for (let i = 0; i <= 7; i++) occupied.push(new Array<boolean>(PERIOD_COUNT + 1).fill(false));
  for (const week of candidate.weeks) {
    for (const c of weekOccurrences(book, week)) {
      if (c.id === candidate.id) continue;
      for (let period = c.first; period <= c.last; period++) occupied[c.day][period] = true;
    }
  }
  const free = copyCourse(candidate);
  let best = Number.POSITIVE_INFINITY;
  for (let day = 1; day <= 7; day++) {
    for (let start = 1; start <= PERIOD_COUNT - duration + 1; start++) {
      const cost = Math.abs(day - candidate.day) * PERIOD_COUNT + Math.abs(start - candidate.first);
      if (cost < best && !occupied[day].slice(start, start + duration).includes(true)) {
        best = cost;
        free.first = start;
        free.last = start + duration - 1;
        free.day = day;
      }
    }
  }
  return Number.isFinite(best) ? free : undefined;
}

export class PaintTarget {
  day: number = 1;
  first: number = 1;
  last: number = 1;
}

/** Gestures are clamped to the school grid. Drag a boundary to resize, the body to move. */
export function paintSlot(course: Course, originDay: number, originPeriod: number, day: number, period: number): PaintTarget {
  const result = new PaintTarget();
  const x = Math.max(1, Math.min(7, day));
  const y = Math.max(1, Math.min(PERIOD_COUNT, period));
  const inside = originDay === course.day && course.first <= originPeriod && originPeriod <= course.last;
  result.day = x;
  if (!inside) {
    result.first = Math.min(originPeriod, y);
    result.last = Math.max(originPeriod, y);
  } else if (x === course.day && originPeriod === course.first && course.first !== course.last) {
    result.first = Math.min(y, course.last);
    result.last = course.last;
  } else if (x === course.day && originPeriod === course.last && course.first !== course.last) {
    result.first = course.first;
    result.last = Math.max(course.first, y);
  } else {
    const delta = course.last - course.first;
    result.first = Math.max(1, Math.min(PERIOD_COUNT - delta, course.first + y - originPeriod));
    result.last = result.first + delta;
  }
  return result;
}


/** A column contains exactly 13 rows. Overlaps occupy one joined block; none of
 * the colliding courses is hidden under another card or clipped outside its day. */
export class TimetableCell {
  first: number = 1;
  last: number = 1;
  courses: Course[] = [];
}

export function dayColumn(day: DayPlan): TimetableCell[] {
  const result: TimetableCell[] = [];
  let cursor = 0;
  for (let n = 1; n <= PERIOD_COUNT;) {
    const cell = new TimetableCell();
    cell.first = n;
    cell.last = n;
    while (cursor < day.courses.length && day.courses[cursor].first <= cell.last) {
      const course = day.courses[cursor++];
      cell.last = Math.max(cell.last, course.last);
      cell.courses.push(course);
    }
    result.push(cell);
    n = cell.last + 1;
  }
  return result;
}

export class WeekInsights {
  lessons: number = 0;
  sessions: number = 0;
  early: number = 0;
  late: number = 0;
  days: number[] = [];
  open: string[] = [];
  conflicts: number = 0;
  freeMinutes: number = 0;
  freeBlocks: number = 0;
}

function freeWindow(result: WeekInsights, day: DayPlan, start: number, end: number): void {
  if (end <= start) return;
  result.freeMinutes += end - start;
  if (end - start <= 120) return;
  result.freeBlocks++;
  result.open.push(DAY_LABELS[day.day - 1] + '  ' + slotText(start) + ' – ' + slotText(end));
}

export function weekInsights(book: ScheduleData, plan: DayPlan[]): WeekInsights {
  const out = new WeekInsights();
  for (const day of plan) {
    let tally = 0;
    let cursor = book.starts[0];
    for (const c of day.courses) {
      const start = book.starts[c.first - 1];
      tally += c.last - c.first + 1;
      if (c.first === 1) out.early++;
      if (start >= 18 * 60) out.late++;
      freeWindow(out, day, cursor, start);
      cursor = Math.max(cursor, book.ends[c.last - 1]);
    }
    freeWindow(out, day, cursor, book.ends[PERIOD_COUNT - 1]);
    out.lessons += tally;
    out.sessions += day.courses.length;
    out.days.push(tally);
    out.conflicts += day.conflicts.length;
  }
  return out;
}

export function weeklyReport(book: ScheduleData, plan: DayPlan[]): string[] {
  const rows: string[] = [];
  for (const day of plan) {
    rows.push(DAY_LABELS[day.day - 1] + '  ' + day.date + (day.courses.length === 0 ? '    无课' : ''));
    for (const course of day.courses) {
      rows.push('    ' + slotRange(course, book) + '  ' + course.name + '  ' + (course.place || '地点待定') +
        (course.teacher ? '  ' + course.teacher : '') + (day.conflicts.includes(course.id) ? '  [时间冲突]' : ''));
    }
  }
  return rows;
}

export class CalendarCell {
  date: string = '';
  week: number = 0;
  courses: Course[] = [];
  conflicts: number = 0;
}

export function monthShift(date: string, delta: number): string {
  parseDay(date);
  const shifted = civilISO(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1 + delta, 1) / DAY_MS);
  return shifted < '2000-01-01' || shifted > '2099-12-01' ? date.slice(0, 7) + '-01' : shifted;
}

/** Empty cells are intentional padding, not days from the previous/next month. */
export function monthGrid(book: ScheduleData, date: string): CalendarCell[][] {
  const first = monthShift(date, 0);
  const start = parseDay(first);
  const offset = dayOfWeek(first) - 1;
  const out: CalendarCell[][] = [];
  let current: DayPlan[] = [];
  let previous = 0;
  for (let row = 0; row < 6; row++) {
    const line: CalendarCell[] = [];
    for (let col = 0; col < 7; col++) {
      const cell = new CalendarCell();
      const value = civilISO(start + row * 7 + col - offset);
      if (value.slice(0, 7) === first.slice(0, 7)) {
        cell.date = value;
        cell.week = teachingWeek(book, value);
        if (cell.week > 0) {
          if (previous !== cell.week) {
            current = weeklyPlan(book, cell.week, date);
            previous = cell.week;
          }
          const column = teachingDay(book, value) - 1;
          cell.courses = current[column].courses;
          cell.conflicts = current[column].conflicts.length;
        }
      }
      line.push(cell);
    }
    if (line.every((c: CalendarCell) => c.date === '')) break;
    out.push(line);
  }
  return out;
}

export class CourseReminder {
  at: number = 0;
  title: string = '';
  detail: string = '';
}

export function upcomingReminders(book: ScheduleData, now: number, limit: number): CourseReminder[] {
  const slots: CourseReminder[] = [];
  if (book.reminderLead < 0 || limit <= 0 || book.courses.length === 0) return slots;
  const today = todayISO(now);
  if (teachingWeek(book, today) === 0 && today > book.termStart) return slots;
  const termStartDay = parseDay(book.termStart);
  for (let week = browseWeek(book, today); week <= book.termWeeks; week++) {
    const plan = weeklyPlan(book, week, today);
    const weekStartDay = termStartDay + (week - 1) * 7;
    for (let offset = 0; offset < 7; offset++) {
      const actualDay = weekStartDay + offset;
      const actualDate = civilISO(actualDay);
      if (actualDate < today) continue;
      const weekday = ((actualDay + 3) % 7 + 7) % 7 + 1;
      for (const course of plan[weekday - 1].courses) {
        const slot = new CourseReminder();
        slot.at = actualDay * DAY_MS - CHINA_OFFSET +
          (book.starts[course.first - 1] - book.reminderLead) * 60000;
        if (slot.at <= now + 5000) continue;
        slot.title = course.name;
        slot.detail = periodStart(course.first, book) + ' 上课' + (course.place ? ' · ' + course.place : '');
        slots.push(slot);
        if (slots.length >= limit) return slots;
      }
    }
  }
  return slots;
}

export interface ScheduleDisk {
  read(): Promise<string | undefined>;
  replace(content: string): Promise<void>;
}

/** Single-writer guard for this ability. Distinguish a missing file from a damaged or empty one. */
export class ScheduleVault {
  private pending: Promise<ScheduleData> | undefined = undefined;

  async read(disk: ScheduleDisk): Promise<ScheduleData> {
    const writing = this.pending;
    if (writing !== undefined) {
      try {
        await writing;
      } catch {
        // Readers must fall back to the last committed file, never an optimistic draft.
      }
    }
    const raw = await disk.read();
    return raw === undefined ? initialSchedule() : decodeSchedule(raw);
  }

  async commit(disk: ScheduleDisk, next: ScheduleData): Promise<ScheduleData> {
    if (this.pending !== undefined) {
      throw new Error('SCHEDULE_BUSY');
    }
    const clean = decodeSchedule(JSON.stringify(next));
    clean.revision += 1;
    const serialized = JSON.stringify(clean);
    const commit = this.persist(disk, serialized, next.revision);
    this.pending = commit;
    try {
      return await commit;
    } finally {
      this.pending = undefined;
    }
  }

  private async persist(disk: ScheduleDisk, serialized: string, previous: number): Promise<ScheduleData> {
    const raw = await disk.read();
    const revision = raw === undefined ? 0 : decodeSchedule(raw).revision;
    if (revision !== previous) {
      throw new Error('STALE_SCHEDULE');
    }
    const clean = decodeSchedule(serialized);
    await disk.replace(serialized);
    return clean;
  }
}
