/** Android v1.3.2 GradeRepository's school-owned direct login.
 * No endpoint discovery outside the original routes, and no challenge automation. */
export const ORIGIN = 'https://jwgl.zznu.edu.cn';
const HOST = 'jwgl.zznu.edu.cn';
export const LOGIN = '/jwglxt/xtgl/login_slogin.html';
export const KEY = '/jwglxt/xtgl/login_getPublicKey.html';
export const MENU = '/jwglxt/xtgl/index_initMenu.html';
export const SCHEDULE = '/jwglxt/kbcx/xskbcx_cxXsKb.html?gnmkdm=N2151';
export const SCHEDULE_PAGE = '/jwglxt/kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151';
export const IDENTITY = '/jwglxt/xsxxxggl/xsxxwh_cxCkDgxsxx.html?gnmkdm=N100801';
const GRADE1 = '/jwglxt/cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005';
const GRADE2 = '/jwglxt/cjcx/cjcx_cxDgXscj.html?doType=query&gnmkdm=N305005';
const EXAM = '/jwglxt/kwgl/kscx_cxXsksxxIndex.html?doType=query&gnmkdm=N358105';
const NEWS = '/jwglxt/xtgl/index_cxDbsy.html?doType=query';
const SELECTED = '/jwglxt/xsxk/zzxkyzb_cxZzxkYzbChoosedDisplay.html?gnmkdm=N253512';
const OVERVIEW = '/jwglxt/xsxy/xsxyqk_cxXsxyqkIndex.html?gnmkdm=N105515&layout=default';
export const MAX_SCHOOL_BODY = 524288;

export class TeachingRequest {
  path: string;
  method: string;
  form: string;
  cookie: string = '';
  referer: string = '';
  constructor(path: string, method: string, form: string = '', referer: string = '') {
    this.path = path; this.method = method; this.form = form; this.referer = referer;
  }
}

export class TeachingReply {
  status: number;
  body: string;
  location: string;
  cookies: string[];

  constructor(status: number, body: string, location: string = '', cookies: string[] = []) {
    this.status = status; this.body = body; this.location = location; this.cookies = cookies;
  }
}

export interface TeachingWire {
  send(request: TeachingRequest): Promise<TeachingReply>;
}

export interface TeachingRsa {
  encrypt(password: string, modulus: string, exponent: string): Promise<string>;
}

export class TeachingStudent {
  id: string = '';
  name: string = '';
  major: string = '';
  grade: string = '';
  department: string = '';
  className: string = '';
}

export class NativeTimetable {
  payload: string = '';
  student: TeachingStudent = new TeachingStudent();
}

class SchoolCookie {
  name: string = '';
  value: string = '';
  path: string = '/jwglxt';
  expires: number = 0;
}

function validName(input: string): boolean { return /^[A-Za-z0-9_.-]{1,80}$/.test(input); }
function validCookieValue(input: string): boolean {
  return /^[\x21-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]{1,1024}$/.test(input);
}
function validCookiePath(input: string): boolean {
  return input === '/' || /^\/jwglxt(?:\/[A-Za-z0-9_.-]+)*\/?$/.test(input);
}
function cookiesMatch(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(prefix.endsWith('/') ? prefix : prefix + '/');
}

export class SchoolCookieJar {
  private saved: SchoolCookie[] = [];

  absorb(response: string[], requestedPath: string, now: number = Date.now()): void {
    const base = requestedPath.split('?')[0];
    const next: SchoolCookie[] = this.saved.filter(cookie => cookie.expires === 0 || cookie.expires > now);
    for (const header of response.slice(0, 32)) {
      if (header.length > 2500 || /[\r\n\0]/.test(header)) continue;
      const values = header.split(';');
      const first = values.shift() || '';
      const eq = first.indexOf('=');
      if (eq <= 0) continue;
      const name = first.slice(0, eq).trim();
      const value = first.slice(eq + 1).trim();
      if (!validName(name)) continue;
      let path = base.slice(0, base.lastIndexOf('/')) || '/';
      let domain = HOST;
      let expires = 0;
      let maxAge: number | undefined;
      for (const attr of values) {
        const cut = attr.indexOf('=');
        if (cut < 0) continue;
        const k = attr.slice(0, cut).trim().toLowerCase(), v = attr.slice(cut + 1).trim();
        if (k === 'path') path = v;
        else if (k === 'domain') domain = v.replace(/^\./, '').toLowerCase();
        else if (k === 'max-age' && /^-?\d{1,10}$/.test(v)) maxAge = Number(v);
        else if (k === 'expires') {
          const time = Date.parse(v);
          if (Number.isFinite(time)) expires = time;
        }
      }
      if (!validCookiePath(path) || (domain !== HOST && domain !== 'zznu.edu.cn')) continue;
      // This jar is never used anywhere except the fixed school HTTPS origin.
      if (maxAge !== undefined) expires = maxAge <= 0 ? now - 1 : now + maxAge * 1000;
      const index = next.findIndex(cookie => cookie.name === name && cookie.path === path);
      if (index >= 0) next.splice(index, 1);
      if (!validCookieValue(value) || value.toLowerCase() === 'deleteme' || (expires !== 0 && expires <= now)) continue;
      if (next.length >= 24) throw new Error('SESSION_TOO_LARGE');
      const fresh = new SchoolCookie();
      fresh.name = name; fresh.value = value; fresh.path = path; fresh.expires = expires;
      next.push(fresh);
    }
    this.saved = next;
  }

  header(path: string, now: number = Date.now()): string {
    const result = this.saved.filter(c => cookiesMatch(path.split('?')[0], c.path) && (c.expires === 0 || c.expires > now))
      .sort((a,b) => b.path.length - a.path.length).map(c => c.name + '=' + c.value).join('; ');
    if (result.length > 3072) throw new Error('SESSION_TOO_LARGE');
    return result;
  }

  dump(now: number = Date.now()): string {
    return JSON.stringify(this.saved.filter(row => row.expires === 0 || row.expires > now));
  }

  static load(serialized: string, now: number = Date.now()): SchoolCookieJar {
    const jar = new SchoolCookieJar();
    if (serialized === '') return jar;
    const records = JSON.parse(serialized) as SchoolCookie[];
    if (!Array.isArray(records) || records.length > 24 || records.some(c =>
      !c || typeof c.name !== 'string' || !validName(c.name) ||
      typeof c.value !== 'string' || !validCookieValue(c.value) ||
      typeof c.path !== 'string' || !validCookiePath(c.path) ||
      !Number.isSafeInteger(c.expires) || c.expires < 0)) throw new Error('INVALID_SESSION');
    jar.saved = records.filter(c => c.expires === 0 || c.expires > now);
    return jar;
  }
}

export function checkTeachingRequest(r: TeachingRequest): void {
  if (r.path.length > 160 || r.form.length > 2600 || r.cookie.length > 3072 ||
    (r.cookie !== '' && /[^\x20-\x7E]/.test(r.cookie)) || /[^\x21-\x7E]/.test(r.path) ||
    (r.referer !== '' && ![LOGIN, MENU, SCHEDULE_PAGE].includes(r.referer))) throw new Error('INVALID_ORIGIN');
  const get = r.method === 'GET' && r.form === '' &&
    ([LOGIN, MENU, IDENTITY, OVERVIEW].includes(r.path) || new RegExp('^' + KEY.replace('.', '\\.') + '\\?time=\\d{10,14}$').test(r.path));
  const post = r.method === 'POST' && r.form !== '' && /^[A-Za-z0-9%_.!~*'()&=+\-]*$/.test(r.form) &&
    ([SCHEDULE, GRADE1, GRADE2, EXAM, NEWS, SELECTED].includes(r.path) ||
      new RegExp('^' + LOGIN.replace('.', '\\.') + '\\?time=\\d{10,14}$').test(r.path));
  if (!get && !post) throw new Error('INVALID_ORIGIN');
}

/** Static phases only. Request contents are never included in diagnostic codes. */
export function teachingRequestStage(r: TeachingRequest): string {
  if (r.path === LOGIN) return 'PAGE';
  if (r.path.startsWith(KEY + '?')) return 'KEY';
  if (r.path.startsWith(LOGIN + '?')) return 'LOGIN';
  if (r.path === MENU) return 'MENU';
  if (r.path === SCHEDULE) return 'SCHEDULE';
  if (r.path === IDENTITY) return 'IDENTITY';
  return 'ACADEMIC';
}

/** Original desktop-form navigation is not an AJAX login. */
export function teachingRequestUsesXhr(r: TeachingRequest): boolean {
  const stage = teachingRequestStage(r);
  return stage === 'KEY' || (r.method === 'POST' && stage !== 'LOGIN');
}

function stageName(stage: string): string {
  switch (stage) {
    case 'PAGE': return '打开登录页';
    case 'KEY': return '读取登录公钥';
    case 'LOGIN': return '提交登录';
    case 'MENU': return '确认登录结果';
    case 'SCHEDULE': return '读取课表';
    case 'IDENTITY': return '核对教务身份';
    case 'ACADEMIC': return '读取学业数据';
    case 'WEB': return '打开教务网页';
    case 'CLIENT': return '初始化教务连接';
    default: return '';
  }
}

function diagnostic(stage: string, cause: string, suffix: string = ''): string {
  return 'NISHI-' + (stageName(stage) === '' ? 'CLIENT' : stage) + '-' + cause + suffix;
}

/** Huawei Remote Communication Kit documented numeric errors; never use BusinessError.message. */
export function rcpTeachingFailure(stage: string, numeric: number): string {
  let cause = '';
  switch (numeric) {
    case 1007900006: cause = 'DNS'; break;
    case 1007900005:
    case 1007900097:
    case 1007900995: cause = 'PROXY'; break;
    case 1007900007:
    case 1007900055:
    case 1007900056: cause = 'CONNECT'; break;
    case 1007900028: cause = 'TIMEOUT'; break;
    case 1007900035:
    case 1007900058:
    case 1007900059:
    case 1007900060:
    case 1007900077:
    case 1007900090: cause = 'TLS'; break;
    case 201: cause = 'PERMISSION'; break;
    case 401:
    case 1007900002:
    case 1007900049:
    case 1007900994:
    case 1007900997: cause = 'SDK'; break;
    case 1007900008:
    case 1007900016:
    case 1007900018:
    case 1007900052:
    case 1007900061:
    case 1007900092: cause = 'RESPONSE'; break;
    case 1007900047: cause = 'REDIRECT'; break;
    case 1007900063:
    case 1007900100: cause = 'SIZE'; break;
    case 1007900992:
    case 1007900993: cause = 'CANCELLED'; break;
  }
  return cause === '' ? diagnostic(stage, 'TRANSPORT') : diagnostic(stage, cause, '-' + numeric);
}

export function httpTeachingFailure(stage: string, status: number): string {
  return Number.isInteger(status) && status >= 400 && status <= 599 ?
    diagnostic(stage, 'HTTP', '-' + status) : diagnostic(stage, 'RESPONSE');
}

export function webTeachingFailure(numeric: number): string {
  // ArkWeb main-frame net errors. Never use the URL, description or page body.
  let cause = '';
  switch (numeric) {
    case -105:
    case -137: cause = 'DNS'; break;
    case -111:
    case -130: cause = 'PROXY'; break;
    case -101:
    case -102:
    case -106:
    case -109: cause = 'CONNECT'; break;
    case -7:
    case -118: cause = 'TIMEOUT'; break;
    case -107:
    case -113:
    case -200:
    case -201:
    case -202:
    case -206: cause = 'TLS'; break;
    case -310: cause = 'REDIRECT'; break;
  }
  return cause === '' ? diagnostic('WEB', 'TRANSPORT') : diagnostic('WEB', cause, '-' + numeric);
}

export function teachingDiagnosticHelp(code: string): string {
  const parts = /^NISHI-([A-Z]+)-([A-Z]+)(-(?:-)?[0-9]{1,10})?$/.exec(code);
  if (!parts) return '';
  const stage = parts[1];
  const prefix = stageName(stage);
  if (prefix === '') return '';
  const cause = parts[2];
  const suffix = parts[3] ?? '';
  const numeric = suffix === '' ? 0 : Number(suffix.substring(1));
  let detail = '';
  if (suffix !== '') {
    // Validate the complete code against its originating typed classifier.
    if (cause === 'HTTP') {
      if (httpTeachingFailure(stage, numeric) !== code) return '';
      if (numeric === 401 || numeric === 403) detail = '学校未允许这次访问';
      else if (numeric === 404) detail = '学校未提供此页面';
      else if (numeric === 429) detail = '学校限制了请求频率，请稍后再试';
      else if (numeric >= 500) detail = '学校服务器暂时不可用';
      else detail = '学校返回 HTTP ' + numeric;
    } else if (stage === 'WEB' ? webTeachingFailure(numeric) !== code : rcpTeachingFailure(stage, numeric) !== code) {
      return '';
    }
  } else if (!['TRANSPORT', 'RESPONSE', 'TLS', 'REDIRECT', 'SIZE', 'CRYPTO'].includes(cause)) return '';
  switch (cause) {
    case 'DNS': detail = '当前设备无法解析郑州师范学院教务的域名'; break;
    case 'PROXY': detail = '系统代理无法连接教务'; break;
    case 'CONNECT': detail = '当前设备无法与学校服务器建立连接'; break;
    case 'TIMEOUT': detail = '等待学校响应超时'; break;
    case 'TLS': detail = '安全连接验证未通过，未放行'; break;
    case 'PERMISSION': detail = '系统拒绝了应用联网权限'; break;
    case 'SDK': detail = '系统网络组件无法完成请求'; break;
    case 'RESPONSE': detail = '学校返回了无法读取的数据'; break;
    case 'REDIRECT': detail = '未继续打开无法确认的目标'; break;
    case 'SIZE': detail = '学校响应超出安全大小限制'; break;
    case 'CANCELLED': detail = '系统中止了请求'; break;
    case 'CRYPTO': detail = '系统无法处理学校提供的登录公钥，未提交密码'; break;
    case 'TRANSPORT': detail = '系统未能完成这次连接'; break;
  }
  return detail === '' ? '' : prefix + '失败：' + detail + '（' + code + '）';
}

function fold(value: string): string {
  return value.replace(/&quot;|&#34;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&');
}
function attrs(tag: string): Map<string,string> {
  const result = new Map<string,string>();
  const rx = /([A-Za-z_:][A-Za-z0-9_:\-.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  for (let m = rx.exec(tag); m; m = rx.exec(tag)) result.set(m[1].toLowerCase(), fold(m[2] ?? m[3] ?? m[4] ?? ''));
  return result;
}
function field(html: string, name: string): string {
  const re = /<input\b[^>]{0,1800}>/gi;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const at = attrs(m[0]);
    if (at.get('name') === name) return at.get('value') || '';
  }
  return '';
}
function hasChallenge(markup: string): boolean {
  if (/统一身份认证平台|请完成(?:安全|人机)验证|滑动滑块|请输入图形验证码|请完成验证码|captcha required/i.test(markup)) return true;
  const rx = /<input\b[^>]{0,1800}>/gi;
  for (let m = rx.exec(markup); m; m = rx.exec(markup)) {
    const a = attrs(m[0]), name = a.get('name') || a.get('id') || '';
    if (/^(?:yzm|captcha|verifyCode|randcode)$/i.test(name) &&
      a.get('type') !== 'hidden' && !/display\s*:\s*none/i.test(a.get('style') || '')) return true;
  }
  return false;
}
function loginDocument(body: string): boolean {
  return /统一身份认证平台|<h5>\s*用户登录\s*<\/h5>/i.test(body) ||
    (body.includes('login_slogin') && /\bcsrftoken\b/.test(body));
}

function safeStudentId(value: string): string {
  const c = value.trim();
  return /^[A-Za-z0-9._-]{4,48}$/.test(c) ? c : '';
}

function stringField(record: Record<string,unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' || (typeof value === 'number' && Number.isSafeInteger(value))) {
      const text = String(value).replace(/[\x00-\x1F\x7F]/g, '').trim();
      if (text !== '' && text.length <= 120 && text !== 'null') return text;
    }
  }
  return '';
}

function obj(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function studentFields(record: Record<string, unknown>): TeachingStudent {
  const student = new TeachingStudent();
  student.id = safeStudentId(stringField(record, ['XH_ID','XH','xh_id','xh','xs_id','studentId','student_id']));
  student.name = stringField(record,['XM','xm','name']);
  student.major = stringField(record,['ZYMCM','ZYMC','zymc','major']);
  student.grade = stringField(record,['NJDM_ID','NJMC','njdm_id','grade']);
  student.department = stringField(record,['JGMC','YXMC','jgmc','department']);
  student.className = stringField(record,['BJMC','bjmc','className']);
  return student;
}

export function webScheduleStudent(raw: string): string {
  if (raw.length === 0 || raw.length > MAX_SCHOOL_BODY) return '';
  try {
    const payload = obj(JSON.parse(raw));
    if (!payload) return '';
    const direct = obj(payload.xsxx);
    if (direct) return studentFields(direct).id;
    const nested = typeof payload.data === 'string' ? obj(JSON.parse(payload.data)) : obj(payload.data);
    const student = nested ? obj(nested.xsxx) : undefined;
    return student ? studentFields(student).id : '';
  } catch {
    return '';
  }
}

function firstIdentity(body: string): TeachingStudent {
  if (/^\s*\{/.test(body)) {
    const parsed = obj(JSON.parse(body));
    if (parsed) return studentFields(obj(parsed.xsxx) ?? parsed);
  }
  const result = new TeachingStudent();
  result.id = safeStudentId(field(body, 'xh') || field(body, 'xs_id') || field(body, 'studentId') ||
    (/(?:学号|学生学号)\s*[:：]?\s*<\/(?:label|td|th)>\s*<(?:td|div|span)[^>]*>\s*([A-Za-z0-9._-]{4,48})\s*</i.exec(body)?.[1] || ''));
  return result;
}

function termCode(semester: number): number {
  if (semester === 1) return 3;
  if (semester === 2) return 12;
  if (semester === 3) return 16;
  throw new Error('INVALID_TERM');
}

function yesLoginRedirect(url: string): boolean {
  // Only the known menu route, including URL-relative forms of that same route.
  // Any query is discarded; a Location header is never used as a request URL.
  if (url.length > 1024 || /[^\x21-\x7E]/.test(url) || url.includes('#')) return false;
  const target = url.split('?')[0];
  return [MENU, ORIGIN + MENU, 'index_initMenu.html', './index_initMenu.html'].includes(target);
}

function finalPath(req: TeachingRequest): boolean { return req.method === 'POST' && req.path.startsWith(LOGIN + '?'); }

export class TeachingConnection {
  private wire: TeachingWire;
  private rsa: TeachingRsa;
  private jar: SchoolCookieJar;
  private valid: () => boolean;

  constructor(wire: TeachingWire, rsa: TeachingRsa, valid: () => boolean, jar: SchoolCookieJar = new SchoolCookieJar()) {
    this.wire = wire; this.rsa = rsa; this.valid = valid; this.jar = jar;
  }

  cookies(): string { return this.jar.dump(); }

  private async send(req: TeachingRequest): Promise<TeachingReply> {
    if (!this.valid()) throw new Error('SESSION_CHANGED');
    req.cookie = this.jar.header(req.path);
    checkTeachingRequest(req);
    const r = await this.wire.send(req);
    if (!this.valid()) throw new Error('SESSION_CHANGED');
    const stage = teachingRequestStage(req);
    if (!Number.isInteger(r.status)) throw new Error(diagnostic(stage, 'RESPONSE'));
    if (r.body.length > MAX_SCHOOL_BODY) throw new Error(diagnostic(stage, 'SIZE'));
    if (r.status >= 300 && r.status <= 399) {
      if (finalPath(req) && [301,302,303].includes(r.status) && yesLoginRedirect(r.location)) {
        this.jar.absorb(r.cookies, req.path);
        return r;
      }
      if (req.path === LOGIN || finalPath(req)) throw new Error('USER_CHALLENGE');
      throw new Error('SESSION_EXPIRED');
    }
    if ([401,403,901,902,910].includes(r.status) && !['PAGE','KEY','LOGIN'].includes(stage)) {
      throw new Error('SESSION_EXPIRED');
    }
    if (r.status === 429) throw new Error('RATE_LIMITED');
    if (r.status < 200 || r.status > 299) throw new Error(httpTeachingFailure(stage, r.status));
    this.jar.absorb(r.cookies, req.path);
    return r;
  }

  async authenticate(account: string, password: string, now: number = Date.now()): Promise<void> {
    if (safeStudentId(account) !== account || password.length < 1 || password.length > 192) throw new Error('INVALID_INPUT');
    const pre = await this.send(new TeachingRequest(LOGIN, 'GET'));
    if (hasChallenge(pre.body)) throw new Error('USER_CHALLENGE');
    const csrf = field(pre.body, 'csrftoken');
    if (!/^[\x21-\x7E]{1,512}$/.test(csrf)) throw new Error('LOGIN_PAGE_UNSUPPORTED');
    let value = password;
    if (field(pre.body, 'mmsfjm').trim() !== '0') {
      const raw = await this.send(new TeachingRequest(KEY + '?time=' + now, 'GET', '', LOGIN));
      if (hasChallenge(raw.body) || loginDocument(raw.body)) throw new Error('USER_CHALLENGE');
      let parsed: Record<string,unknown> | undefined;
      try { parsed = obj(JSON.parse(raw.body)); } catch { throw new Error(diagnostic('KEY', 'RESPONSE')); }
      const m = parsed ? stringFieldKey(parsed, 'modulus') : '';
      const e = parsed ? stringFieldKey(parsed, 'exponent') : '';
      if (!m || !e) throw new Error(diagnostic('KEY', 'RESPONSE'));
      try {
        value = await this.rsa.encrypt(password, m, e);
      } catch (error) {
        if (error instanceof Error && error.message === 'INVALID_INPUT') throw new Error('INVALID_INPUT');
        throw new Error(diagnostic('KEY', 'CRYPTO'));
      }
    }
    let form = 'csrftoken=' + encodeURIComponent(csrf) + '&language=zh_CN&ydType=&yhm=' +
      encodeURIComponent(account) + '&mm=' + encodeURIComponent(value);
    if (/<input\b[^>]{0,1200}\bid=["']hidMm["']/i.test(pre.body)) form += '&mm=' + encodeURIComponent(value);
    const response = await this.send(new TeachingRequest(LOGIN + '?time=' + now, 'POST', form, LOGIN));
    if (response.status >= 300) {
      const menu = await this.send(new TeachingRequest(MENU, 'GET', '', LOGIN));
      if (hasChallenge(menu.body)) throw new Error('USER_CHALLENGE');
      if (loginDocument(menu.body)) throw new Error('SESSION_EXPIRED');
      return;
    }
    if (hasChallenge(response.body) || /<p[^>]*id=["']tips["'][^>]*>[^<]*验证码/i.test(response.body)) throw new Error('USER_CHALLENGE');
    const rawTip = /<p[^>]*id=["']tips["'][^>]*>([\s\S]*?)<\/p>/i.exec(response.body)?.[1] || '';
    const tip = fold(rawTip.replace(/<[^>]{1,1200}>/g, ' ')).trim();
    if (/验证码|captcha|安全验证/i.test(tip)) throw new Error('USER_CHALLENGE');
    if (/锁定|最大登录失败次数/.test(tip)) throw new Error('ACCOUNT_LOCKED');
    if (/用户名或密码|密码|不存在/.test(tip)) throw new Error('BAD_CREDENTIALS');
    if (loginDocument(response.body) && !response.body.includes('index_initMenu')) throw new Error('BAD_CREDENTIALS');
  }

  async ownedSchedule(account: string, year: number, semester: number): Promise<NativeTimetable> {
    if (safeStudentId(account) !== account || !Number.isInteger(year) || year < 2000 || year > 2099) throw new Error('INVALID_INPUT');
    if (this.jar.header(SCHEDULE) === '') throw new Error('SESSION_EXPIRED');
    const code = termCode(semester);
    const r = await this.send(new TeachingRequest(SCHEDULE, 'POST', 'xnm=' + year + '&xqm=' + code, SCHEDULE_PAGE));
    if (loginDocument(r.body) || hasChallenge(r.body)) throw new Error('SESSION_EXPIRED');
    let payload: Record<string, unknown> | undefined;
    let nested: Record<string, unknown> | undefined;
    try {
      payload = obj(JSON.parse(r.body));
      nested = payload && typeof payload.data === 'string' ? obj(JSON.parse(payload.data)) : obj(payload?.data);
    } catch {
      throw new Error('SCHEDULE_INVALID');
    }
    const scheduleRows = Array.isArray(payload?.kbList) ? payload?.kbList : nested?.kbList;
    if (!payload || !Array.isArray(scheduleRows) || scheduleRows.length === 0 || scheduleRows.length > 300) {
      throw new Error('SCHEDULE_INVALID');
    }
    const schoolYear = payload.xnm ?? nested?.xnm, schoolTerm = payload.xqm ?? nested?.xqm;
    if ((schoolYear !== undefined && Number(schoolYear) !== year) ||
      (schoolTerm !== undefined && Number(schoolTerm) !== code)) throw new Error('TERM_MISMATCH');
    const p = obj(payload.xsxx) ?? obj(nested?.xsxx);
    let student = p ? studentFields(p) : new TeachingStudent();
    if (student.id === '') {
      const own = await this.send(new TeachingRequest(IDENTITY, 'GET', '', MENU));
      if (loginDocument(own.body) || hasChallenge(own.body)) throw new Error('SESSION_EXPIRED');
      student = firstIdentity(own.body);
    }
    if (student.id === '' || student.id !== account) throw new Error('OWNER_MISMATCH');
    const result = new NativeTimetable();
    result.student = student;
    // Only validated school response and chosen term proceed. No raw identity envelope persisted.
    result.payload = JSON.stringify({ kbList: scheduleRows, xnm: year, xqm: code });
    return result;
  }

  async academic(path: string, method: string, form: string): Promise<string> {
    if (![GRADE1, GRADE2, EXAM, NEWS, SELECTED, OVERVIEW].includes(path) || this.jar.header(path) === '') {
      throw new Error('SESSION_EXPIRED');
    }
    const result = await this.send(new TeachingRequest(path, method, form, MENU));
    if (loginDocument(result.body) || hasChallenge(result.body)) throw new Error('SESSION_EXPIRED');
    return result.body;
  }
}

function stringFieldKey(row: Record<string,unknown>, key: string): string {
  const value = row[key];
  return typeof value === 'string' && /^[A-Za-z0-9+/]{2,1400}={0,2}$/.test(value) ? value : '';
}
