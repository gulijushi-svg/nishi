/**
 * Fixed first-party academic READ queries. This module does not own a network stack,
 * cookie jar or login. The caller must provide a live, user-authorized document.
 */
export const SCHOOL = 'https://jwgl.zznu.edu.cn';
const TIMETABLE_PAGE = '/jwglxt/kbcx/xskbcx_cxXskbcxIndex.html';
export const WEB_TIMETABLE_URL = SCHOOL + TIMETABLE_PAGE + '?gnmkdm=N2151&layout=default';
export const CX_TIMETABLE = 'https://kb.chaoxing.com';
export const CX_NOTICE = 'https://notice.chaoxing.com';
export const QUERY_LIMIT = 524288;

const ALLOWED_POST = [
  '/jwglxt/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N2151',
  '/jwglxt/cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005',
  '/jwglxt/cjcx/cjcx_cxDgXscj.html?doType=query&gnmkdm=N305005',
  '/jwglxt/kwgl/kscx_cxXsksxxIndex.html?doType=query&gnmkdm=N358105',
  '/jwglxt/xtgl/index_cxDbsy.html?doType=query',
  '/jwglxt/xsxk/zzxkyzb_cxZzxkYzbChoosedDisplay.html?gnmkdm=N253512'
];

export class ScheduleQuery {
  origin: string = SCHOOL;
  path: string = '';
  form: string = '';
  method: string = 'POST';
}

export interface ScheduleFeed {
  read(query: ScheduleQuery): Promise<string>;
  active(): boolean;
}

export function allowLearningPage(raw: string, origin: string, includeLogin: boolean): boolean {
  if (origin !== CX_TIMETABLE && origin !== CX_NOTICE) return false;
  if (raw.length > 4096 || /[\x00-\x20\x7f\\]/.test(raw)) return false;
  const prefix = raw.split(/[?#]/)[0];
  if (/%(?:2e|2f|5c|25|00)/i.test(prefix) || prefix.split('/').some(p => p === '.' || p === '..')) return false;
  return prefix.startsWith(origin + '/') || (includeLogin && prefix.startsWith('https://passport2.chaoxing.com/'));
}

export function validateQuery(query: ScheduleQuery): void {
  if (query.form.length > 2048 || /[^a-zA-Z0-9&%_.=:-]/.test(query.form)) throw new Error('INVALID_FORM');
  if (query.origin === SCHOOL) {
    if (query.method === 'POST' && ALLOWED_POST.includes(query.path)) return;
    if (query.method === 'GET' && query.form === '' &&
      query.path === '/jwglxt/xsxy/xsxyqk_cxXsxyqkIndex.html?gnmkdm=N105515&layout=default') return;
  }
  if (query.method === 'POST' && query.origin === CX_TIMETABLE && query.path === '/pc/curriculum/getMyLessons' &&
    (query.form === '' || /^week=([1-9]|[12][0-9]|30)$/.test(query.form))) return;
  if (query.method === 'POST' && query.origin === CX_NOTICE && query.path === '/pc/notice/getNoticeList') return;
  throw new Error('UNAPPROVED_QUERY');
}

export class WebTimetableTerm {
  year: number = 0;
  semester: number = 0;
}

/** The original school timetable page only, not arbitrary DOM or login forms. */
export function readTimetableTermScript(): string {
  return '(()=>{if(window!==top||location.origin!==' + JSON.stringify(SCHOOL) +
    '||location.pathname!==' + JSON.stringify(TIMETABLE_PAGE) + ')return "unavailable";' +
    'const p=new URLSearchParams(location.search),y=document.getElementById("xnm"),m=document.getElementById("xqm");' +
    'const a=p.get("xnm")||(y&&y.value)||"",b=p.get("xqm")||(m&&m.value)||"";' +
    'return /^20[0-9]{2}$/.test(a)&&/^(3|12|16)$/.test(b)?a+":"+b:"unavailable"})()';
}

export function parseWebTimetableTerm(raw: string): WebTimetableTerm {
  const parts = /^([2][0][0-9]{2}):(3|12|16)$/.exec(raw);
  if (!parts) throw new Error('TIMETABLE_TERM_REQUIRED');
  const result = new WebTimetableTerm();
  result.year = Number(parts[1]);
  result.semester = parts[2] === '3' ? 1 : (parts[2] === '12' ? 2 : 3);
  return result;
}

export function courseQuery(year: number, semester: number): ScheduleQuery {
  if (!Number.isInteger(year) || year < 2000 || year > 2099 || ![1, 2, 3].includes(semester)) {
    throw new Error('INVALID_TERM');
  }
  const query = new ScheduleQuery();
  query.path = ALLOWED_POST[0];
  query.form = 'xnm=' + year + '&xqm=' + (semester === 1 ? '3' : (semester === 2 ? '12' : '16')) +
    '&kzlx=ck&xsdm=&kclbdm=&kclxdm=';
  return query;
}

export function learningQuery(week: number = 0): ScheduleQuery {
  const query = new ScheduleQuery();
  query.origin = CX_TIMETABLE;
  query.path = '/pc/curriculum/getMyLessons';
  query.form = week === 0 ? '' : 'week=' + week;
  validateQuery(query);
  return query;
}

function phaseKey(ticket: number): string {
  if (!Number.isSafeInteger(ticket) || ticket < 1) throw new Error('BAD_TICKET');
  return '__nishi_read_' + ticket;
}

/**
 * A bounded same-origin request in the existing isolated Web. The only inputs to the
 * script are fixed paths, known term/paging fields and a numeric generation counter.
 * No JS interface, credential lookup, DOM scrape or dynamic callback into the app.
 */
export function startScript(query: ScheduleQuery, ticket: number): string {
  validateQuery(query);
  const key = phaseKey(ticket);
  return '(()=>{const k=' + JSON.stringify(key) + ',o=' + JSON.stringify(query.origin) +
    ',p=' + JSON.stringify(query.path) + ',m=' + JSON.stringify(query.method) + ',f=' + JSON.stringify(query.form) +
    ',max=' + QUERY_LIMIT + ';if(location.origin!==o||window!==top)return "blocked";' +
    'window[k]="waiting";const ctrl=new AbortController();const timer=setTimeout(()=>ctrl.abort(),12000);' +
    'setTimeout(()=>{delete window[k]},20000);' +
    '(async()=>{try{const r=await fetch(o+p,{method:m,mode:"same-origin",credentials:"same-origin",' +
    'cache:"no-store",redirect:"error",signal:ctrl.signal,headers:{"X-Requested-With":"XMLHttpRequest",' +
    '"Content-Type":"application/x-www-form-urlencoded;charset=UTF-8"},body:m==="POST"?f:undefined});' +
    'if(!r.ok||r.redirected||!r.body||Number(r.headers.get("Content-Length"))>max)throw Error();' +
    'const reader=r.body.getReader(),decoder=new TextDecoder();let s="",size=0;' +
    'while(true){const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.byteLength;' +
    'if(size>max){ctrl.abort();throw Error()}s+=decoder.decode(chunk.value,{stream:true})}' +
    's+=decoder.decode();if(!s.trim()||location.origin!==o)throw Error();window[k]="ok:"+s' +
    '}catch(_){window[k]="failed"}finally{clearTimeout(timer)}})();return "started"})()';
}

export function takeScript(query: ScheduleQuery, ticket: number): string {
  validateQuery(query);
  return '(()=>{if(location.origin!==' + JSON.stringify(query.origin) +
    '||window!==top)return "blocked";const k=' + JSON.stringify(phaseKey(ticket)) +
    ',r=window[k];if(r!=="waiting")delete window[k];return typeof r==="string"?r:"failed"})()';
}

export function scriptResult(raw: string): string {
  // ArkWeb may encode the JavaScript string result as a JSON string.
  if (raw.length > QUERY_LIMIT * 6 + 64) throw new Error('TOO_LARGE');
  const value = raw.startsWith('"') ? JSON.parse(raw) as string : raw;
  if (typeof value !== 'string' || value.length > QUERY_LIMIT + 3) throw new Error('INVALID_RESULT');
  return value;
}

interface Lesson {
  name?: string;
  courseName?: string;
  dayOfWeek?: number | string;
  beginNumber?: number | string;
  length?: number | string;
  location?: string;
  teacherName?: string;
  weeks?: number[] | string;
}

interface Curriculum {
  currentWeek?: number | string;
  realCurrentWeek?: number | string;
  maxWeek?: number | string;
  schoolYear?: string;
  semester?: string;
  firstWeekDate?: number | string;
  firstWeekDateReal?: number | string;
  className?: string;
  class_name?: string;
  lessonTimeConfigArray?: string[];
}

interface LessonsPage {
  result: string | number;
  data: { curriculum: Curriculum, lessonArray: Lesson[] };
}

/** Convert only public lesson fields to the local parser's narrow schema. */
class NormalizedLesson {
  kcmc: string = '';
  xqj: number = 0;
  jcs: string = '';
  zcd: string = '';
  cdmc: string = '';
  xm: string = '';
  className: string = '';
}

class NormalizedSchedule {
  kbList: NormalizedLesson[] = [];
  firstWeekDate: number = 0;
  xnm?: number;
  xqm?: number;
  lessonTimeConfigArray?: string[];
}

function intField(value: string | number | undefined, maximum: number): number {
  if (typeof value !== 'string' && typeof value !== 'number') return 0;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= maximum ? n : 0;
}

function pageFrom(raw: string): LessonsPage {
  if (raw.length === 0 || raw.length > QUERY_LIMIT) throw new Error('INVALID_RESPONSE');
  const page = JSON.parse(raw) as LessonsPage;
  if (!page || String(page.result) !== '1' || !page.data || !page.data.curriculum ||
    !Array.isArray(page.data.lessonArray) || page.data.lessonArray.length > 300) throw new Error('INVALID_RESPONSE');
  return page;
}

function firstDay(value: Curriculum): number {
  return intField(value.firstWeekDate, 4102444800000) || intField(value.firstWeekDateReal, 4102444800000);
}

function curriculumClass(info: Curriculum): string {
  const display = info.className || info.class_name || '';
  if (typeof display !== 'string' || display.length > 64 || /[\x00-\x1f\x7f]/.test(display)) return '';
  return display.trim();
}

function sectionTimes(info: Curriculum): string[] | undefined {
  const raw = info.lessonTimeConfigArray;
  if (!Array.isArray(raw) || raw.length !== 13) return undefined;
  const out: string[] = [];
  let prior = -1;
  for (const line of raw) {
    if (typeof line !== 'string' || line.length > 80) return undefined;
    const match = /(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})/.exec(line);
    if (!match) return undefined;
    const a = Number(match[1]), b = Number(match[2]), c = Number(match[3]), d = Number(match[4]);
    const start = a * 60 + b, end = c * 60 + d;
    if (a >= 24 || b >= 60 || c >= 24 || d >= 60 || start < prior || end <= start) return undefined;
    out.push(match[1].padStart(2, '0') + ':' + match[2] + '-' + match[3].padStart(2, '0') + ':' + match[4]);
    prior = end;
  }
  return out;
}

function applyCurriculum(out: NormalizedSchedule, info: Curriculum): void {
  out.firstWeekDate = firstDay(info);
  const year = /(?:^|\D)(20\d{2})(?:\D|$)/.exec(String(info.schoolYear || ''));
  const semester = /^(?:第\s*)?([123])(?:\s*学期)?$/.exec(String(info.semester || '').trim());
  if (year && semester) {
    out.xnm = Number(year[1]);
    out.xqm = semester[1] === '1' ? 3 : (semester[1] === '2' ? 12 : 16);
  }
  out.lessonTimeConfigArray = sectionTimes(info);
}

function addLessons(out: NormalizedSchedule, page: LessonsPage, week: number): void {
  for (const lesson of page.data.lessonArray) {
    if (!lesson) throw new Error('INVALID_LESSON');
    const row = new NormalizedLesson();
    const first = intField(lesson.beginNumber, 13);
    const count = intField(lesson.length, 13);
    row.kcmc = lesson.name || lesson.courseName || '';
    row.xqj = intField(lesson.dayOfWeek, 7);
    row.cdmc = lesson.location || '';
    row.xm = lesson.teacherName || '';
    row.className = curriculumClass(page.data.curriculum);
    if (first === 0 || count === 0 || first + count > 14 || row.xqj === 0 ||
      typeof row.kcmc !== 'string' || !row.kcmc.trim() || typeof row.cdmc !== 'string' ||
      typeof row.xm !== 'string') throw new Error('INVALID_LESSON');
    row.jcs = first.toString() + '-' + (first + count - 1).toString();
    row.zcd = Array.isArray(lesson.weeks) ? lesson.weeks.join(',') : (lesson.weeks || '');
    if (typeof row.zcd !== 'string' || row.zcd.length > 240) throw new Error('INVALID_LESSON');
    row.zcd = row.zcd.trim().replace(/^\[|\]$/g, '');
    if (!row.zcd) {
      if (week < 1) throw new Error('MISSING_WEEK');
      row.zcd = week.toString();
    }
    const existing = out.kbList.find(r => r.kcmc === row.kcmc && r.xqj === row.xqj && r.jcs === row.jcs &&
      r.cdmc === row.cdmc && r.xm === row.xm && r.className === row.className);
    if (existing) {
      if (existing.zcd !== row.zcd) {
        const unique = new Set(existing.zcd.split(',').concat(row.zcd.split(',')));
        existing.zcd = Array.from(unique).join(',');
        if (existing.zcd.length > 240) throw new Error('TOO_MANY_WEEKS');
      }
    } else {
      out.kbList.push(row);
      if (out.kbList.length > 300) throw new Error('TOO_MANY_LESSONS');
    }
  }
}

export function normalizeLearningPage(raw: string): string {
  const out = new NormalizedSchedule();
  const page = pageFrom(raw);
  const info = page.data.curriculum;
  applyCurriculum(out, info);
  addLessons(out, page, intField(info.realCurrentWeek, 30) || intField(info.currentWeek, 30));
  return JSON.stringify(out);
}

async function readWhileActive(feed: ScheduleFeed, query: ScheduleQuery): Promise<string> {
  if (!feed.active()) throw new Error('SESSION_CHANGED');
  const raw = await feed.read(query);
  if (!feed.active()) throw new Error('SESSION_CHANGED');
  if (raw.length === 0 || raw.length > QUERY_LIMIT) throw new Error('INVALID_RESPONSE');
  return raw;
}

type WebFields = Record<string, unknown>;
const COURSE_LISTS = ['kbList', 'kbxx', 'tmp_list'];
const STUDENT_BLOCKS = ['xsxx', 'student', 'studentInfo'];
const STUDENT_NUMBERS = ['XH_ID', 'XH', 'xh_id', 'xh', 'xs_id', 'studentId', 'student_id'];
const STUDENT_CLASSES = ['BJMC', 'bjmc', 'bj', 'className', 'class_name'];
const COURSE_FIELDS = ['kcmc', 'kcm', 'courseName', 'xqj', 'xqjmc', 'jcs', 'jc', 'classSessions',
  'zcd', 'kkzc', 'zc', 'classWeek', 'cdmc', 'classroomName', 'jxcd', 'xm', 'jsxm', 'teacher',
  'xqmc', 'campus', 'className'];

function webJson(raw: string): unknown {
  if (/^\s*</.test(raw)) throw new Error('SESSION_REQUIRED');
  try { return JSON.parse(raw); } catch { throw new Error('INVALID_RESPONSE'); }
}

function webNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
  if (typeof value === 'string' && /^\d{1,13}$/.test(value.trim())) return Number(value.trim());
  return -1;
}

/** Only the timetable's own ancestor chain may supply its term and student.
 * Ignore unrelated page metadata and never promote a course row to an account. */
class WebCourseProjection {
  private year: number;
  private term: number;
  private owner: string = '';
  private hasStudent: boolean = false;
  private className: string = '';
  private rows: WebFields[] = [];
  private result: WebFields = {};

  constructor(year: number, semester: number) {
    this.year = year;
    this.term = semester === 1 ? 3 : (semester === 2 ? 12 : 16);
  }

  private checkTerm(fields: WebFields): void {
    for (const key of ['xnm', 'XNM']) {
      if (fields[key] === undefined) continue;
      if (webNumber(fields[key]) !== this.year) throw new Error('TERM_MISMATCH');
      this.result.xnm = this.year;
    }
    for (const key of ['xqm', 'XQM']) {
      if (fields[key] === undefined) continue;
      const raw = webNumber(fields[key]);
      const code = raw === 1 ? 3 : (raw === 2 ? 12 : raw);
      if (code !== this.term) throw new Error('TERM_MISMATCH');
      this.result.xqm = this.term;
    }
  }

  private checkNumber(fields: WebFields, studentBlock: boolean): void {
    for (const key of STUDENT_NUMBERS) {
      const raw = fields[key];
      if (raw === undefined || raw === null) continue;
      if (typeof raw === 'string' && /[\x00-\x1F\x7F]/.test(raw)) throw new Error('WEB_OWNER_MISMATCH');
      const number = typeof raw === 'string' ? raw.trim() : (Number.isSafeInteger(raw) ? String(raw) : '');
      if (typeof raw === 'string' && (number === '' || number === 'null')) continue;
      if (!/^[A-Za-z0-9._-]{4,48}$/.test(number) || (this.owner && this.owner !== number)) {
        throw new Error('WEB_OWNER_MISMATCH');
      }
      this.owner = number;
      if (studentBlock) this.hasStudent = true;
    }
  }

  private checkFields(fields: WebFields, envelope: boolean): void {
    this.checkTerm(fields);
    this.checkNumber(fields, false);
    for (const key of STUDENT_BLOCKS) {
      const block = fields[key];
      if (!block || typeof block !== 'object' || Array.isArray(block)) continue;
      const student = block as WebFields;
      this.checkTerm(student);
      this.checkNumber(student, envelope);
      if (!envelope) continue;
      for (const alias of STUDENT_CLASSES) {
        const value = student[alias];
        const name = typeof value === 'string' ? value.trim() : (Number.isSafeInteger(value) ? String(value) : '');
        if (name === '' || name === 'null') continue;
        if (name.length > 64) throw new Error('INVALID_RESPONSE');
        this.className = name;
        break;
      }
    }
    if (envelope && fields.firstWeekDate !== undefined) {
      const date = webNumber(fields.firstWeekDate);
      if (date < 0 || (this.result.firstWeekDate !== undefined && this.result.firstWeekDate !== date)) {
        throw new Error('INVALID_RESPONSE');
      }
      this.result.firstWeekDate = date;
    }
  }

  private course(value: unknown): WebFields {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_RESPONSE');
    const fields = value as WebFields;
    this.checkFields(fields, false);
    const row: WebFields = {};
    for (const key of COURSE_FIELDS) {
      const field = fields[key];
      if (field === undefined || field === null) continue;
      if (typeof field === 'string') {
        const text = field.trim();
        if (text !== '' && text !== 'null') row[key] = text;
      } else if (Number.isSafeInteger(field)) row[key] = key === 'xqj' ? field : String(field);
      else throw new Error('INVALID_RESPONSE');
    }
    if (!row.className && this.className) row.className = this.className;
    return row;
  }

  private visit(value: unknown, path: WebFields[], depth: number): void {
    if (!value || typeof value !== 'object' || depth > 5) return;
    if (Array.isArray(value)) {
      for (const item of value) this.visit(item, path, depth + 1);
      return;
    }
    const fields = value as WebFields;
    const chain = path.concat(fields);
    for (const key of COURSE_LISTS) {
      const list = fields[key];
      if (!Array.isArray(list)) continue;
      if (!list.length || list.length > 300) throw new Error('INVALID_RESPONSE');
      for (const node of chain) this.checkFields(node, true);
      // Different branches must not be combined into an apparently valid timetable.
      if (this.rows.length) throw new Error('INVALID_RESPONSE');
      this.rows = list.map((item: unknown) => this.course(item));
      break;
    }
    for (const key of Object.keys(fields)) {
      if (COURSE_LISTS.includes(key) || STUDENT_BLOCKS.includes(key)) continue;
      const next = fields[key];
      if (depth < 5 && key === 'data' && typeof next === 'string' && /^\s*[\[{<]/.test(next)) {
        this.visit(webJson(next), chain, depth + 1);
      } else this.visit(next, chain, depth + 1);
    }
  }

  project(value: unknown): string {
    this.visit(value, [], 0);
    if (!this.rows.length) throw new Error('INVALID_RESPONSE');
    if (this.hasStudent) this.result.xsxx = { XH_ID: this.owner };
    this.result.kbList = this.rows;
    const raw = JSON.stringify(this.result);
    if (raw.length > QUERY_LIMIT) throw new Error('INVALID_RESPONSE');
    return raw;
  }
}

export async function fetchCourses(feed: ScheduleFeed, year: number, semester: number): Promise<string> {
  const first = await readWhileActive(feed, courseQuery(year, semester));
  return new WebCourseProjection(year, semester).project(webJson(first));
}

export async function fetchLearningCourses(feed: ScheduleFeed): Promise<string> {
  const first = pageFrom(await readWhileActive(feed, learningQuery()));
  const info = first.data.curriculum;
  const current = intField(info.realCurrentWeek, 30) || intField(info.currentWeek, 30);
  const total = intField(info.maxWeek, 30);
  if (!total) throw new Error('MISSING_TERM');
  const out = new NormalizedSchedule();
  applyCurriculum(out, info);
  let gap = 0;
  for (let week = 1; week <= total; week++) {
    const page = week === current ? first : pageFrom(await readWhileActive(feed, learningQuery(week)));
    const meta = page.data.curriculum;
    if (meta.schoolYear !== info.schoolYear || meta.semester !== info.semester ||
      firstDay(meta) !== firstDay(info) || intField(meta.maxWeek, 30) !== total ||
      curriculumClass(meta) !== curriculumClass(info)) throw new Error('TERM_CHANGED');
    if (page.data.lessonArray.length === 0) {
      gap++;
      if (gap >= 4) break; // Same bound as Nishi's XuexitongRepository.fetchTimetableFull.
    } else {
      gap = 0;
      addLessons(out, page, week);
    }
  }
  if (out.kbList.length === 0) throw new Error('NO_COURSES');
  return JSON.stringify(out);
}
