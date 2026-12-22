/** School-owned direct login matching AcademicClient and AcademicWebLoginView on iOS.
 * No endpoint discovery outside the original routes, and no challenge automation. */
export const ORIGIN = 'https://jwgl.zznu.edu.cn';
const HOST = 'jwgl.zznu.edu.cn';
export const LOGIN = '/jwglxt/xtgl/login_slogin.html';
export const KEY = '/jwglxt/xtgl/login_getPublicKey.html';
export const MENU = '/jwglxt/xtgl/index_initMenu.html';
export const SCHEDULE = '/jwglxt/kbcx/xskbcx_cxXsKb.html?gnmkdm=N2151';
// iOS AcademicClient.fetchSchedule posts this personal timetable before SCHEDULE. The form fields are fixed.
export const SCHEDULE_GRKB = '/jwglxt/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N2151';
export const SCHEDULE_PAGE = '/jwglxt/kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151';
// iOS AcademicClient reads the selected year and semester from this page before the timetable POST.
export const SCHEDULE_INDEX = '/jwglxt/kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151&layout=default';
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
  year: number = 0;
  semester: number = 0;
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
    (r.referer !== '' && ![LOGIN, MENU, SCHEDULE_PAGE, SCHEDULE_INDEX].includes(r.referer))) throw new Error('INVALID_ORIGIN');
  const get = r.method === 'GET' && r.form === '' &&
    ([LOGIN, MENU, IDENTITY, OVERVIEW, SCHEDULE_INDEX].includes(r.path) ||
      new RegExp('^' + KEY.replace('.', '\\.') + '\\?time=\\d{10,14}$').test(r.path));
  const post = r.method === 'POST' && r.form !== '' && /^[A-Za-z0-9%_.!~*'()&=+\-]*$/.test(r.form) &&
    ([SCHEDULE, SCHEDULE_GRKB, GRADE1, GRADE2, EXAM, NEWS, SELECTED].includes(r.path) ||
      new RegExp('^' + LOGIN.replace('.', '\\.') + '\\?time=\\d{10,14}$').test(r.path));
  if (!get && !post) throw new Error('INVALID_ORIGIN');
}

/** Static phases only. Request contents are never included in diagnostic codes. */
export function teachingRequestStage(r: TeachingRequest): string {
  if (r.path === LOGIN) return 'PAGE';
  if (r.path.startsWith(KEY + '?')) return 'KEY';
  if (r.path.startsWith(LOGIN + '?')) return 'LOGIN';
  if (r.path === MENU) return 'MENU';
  if (r.path === SCHEDULE || r.path === SCHEDULE_GRKB || r.path === SCHEDULE_INDEX) return 'SCHEDULE';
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
  } else if (['LOCATION', 'METHOD', 'TARGET', 'REFRESH'].includes(cause)) {
    if (stage !== 'LOGIN') return '';
  } else if (!['TRANSPORT', 'RESPONSE', 'TLS', 'REDIRECT', 'SIZE', 'CRYPTO', 'CAPTCHA', 'SSO', 'VERIFY', 'FORM',
    'REJECTED'].includes(cause)) return '';
  switch (cause) {
    case 'LOCATION': detail = '教务未返回唯一的跳转地址，请使用下方的网页登录'; break;
    case 'METHOD': detail = '教务要求以其他方式跳转，未重复提交密码。请使用网页登录'; break;
    case 'TARGET': detail = '暂时无法识别教务返回的页面，请使用下方的网页登录'; break;
    case 'REFRESH': detail = '暂时无法确认教务网页的跳转目标，请使用下方的网页登录'; break;
    case 'DNS': detail = '当前设备无法解析郑州师范学院教务的域名'; break;
    case 'PROXY': detail = '系统代理无法连接教务'; break;
    case 'CONNECT': detail = '当前设备无法与学校服务器建立连接'; break;
    case 'TIMEOUT': detail = '等待学校响应超时'; break;
    case 'TLS': detail = '安全连接验证未通过，未放行'; break;
    case 'PERMISSION': detail = '系统拒绝了应用联网权限'; break;
    case 'SDK': detail = '系统网络组件无法完成请求'; break;
    case 'RESPONSE': detail = '学校返回了无法读取的数据'; break;
    case 'REDIRECT': detail = '已停止未经确认的网页跳转。请由你在学校官网继续'; break;
    case 'CAPTCHA': detail = '学校页面要求额外验证。请由你在学校官网完成'; break;
    case 'SSO': detail = '学校要求统一身份认证。请由你在学校官网完成'; break;
    case 'VERIFY': detail = '无法确认该页面的验证要求，已停止直连。请使用学校官网'; break;
    case 'FORM': detail = '未确认是受支持的学校登录表单，没有提交账号或密码'; break;
    case 'REJECTED': detail = '学校返回了登录页，未确认登录成功'; break;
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
class LoginFormEvidence {
  canonical: boolean = false;
  csrf: string = '';
  csrfControls: number = 0;
  visibleUser: boolean = false;
  passwordControl: boolean = false;
  visiblePassword: boolean = false;
  duplicatePassword: boolean = false;
  extraRequired: boolean = false;
  closed: boolean = false;
}

class LoginMarkupEvidence {
  csrf: string = '';
  encryption: string = '';
  duplicatePassword: boolean = false;
  cause: string = '';
  tip: string = '';
  normalForm: boolean = false;
  loginPage: boolean = false;
  menuRefresh: boolean = false;
}

class LoginMarkupFrame {
  tag: string = '';
  hidden: boolean = false;
  disableControls: boolean = false;
  statusText: boolean = false;
  form: LoginFormEvidence | undefined = undefined;
}

const HTML_VOID = ['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr'];
const NORMAL_FIELDS = ['yhm','mm','csrftoken','mmsfjm','language','ydtype'];

function loginAttributes(raw: string): Map<string,string> {
  const result = new Map<string,string>();
  const pattern = /([A-Za-z_:][A-Za-z0-9_:.-]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  for (let m = pattern.exec(raw); m; m = pattern.exec(raw)) {
    const name = m[1].toLowerCase();
    // Standard HTML keeps the first occurrence of a duplicated attribute.
    if (!result.has(name)) result.set(name, fold(m[2] ?? m[3] ?? m[4] ?? ''));
  }
  return result;
}

function knownLoginAction(action: string): boolean {
  const a = action.trim();
  return a === '' || [LOGIN, ORIGIN + LOGIN, 'login_slogin.html', './login_slogin.html'].includes(a);
}

function challengeControl(name: string): boolean {
  return /^(?:yzm(?:input|pic|image)?|randcode|verifycode|verificationcode|validcode|kaptcha|checkcode|captcha(?:code|input|image|token)?|g-recaptcha-response|h-captcha-response|cf-turnstile-response)$/i.test(name);
}

function explicitChallenge(text: string): boolean {
  const value = fold(text).replace(/\s+/g, ' ').trim();
  if (/^(?:无需|不需要|不必)/.test(value)) return false;
  return /(?:请(?:先)?(?:完成|输入|填写)|(?:需要|必须)(?:完成|输入|填写))[^。；：]{0,16}(?:验证码|安全验证|人机验证)|验证码[^。；]{0,12}(?:错误|不正确|无效|不能为空|已过期)|(?:滑动滑块|captcha required)/i.test(value);
}

/** Minimal bounded HTML inspection; no JS is executed. The normal protocol may
 * proceed only if the active, original POST form is present and unambiguous.
 * Comments, inert templates and invisible optional controls cannot supply it. */
function inspectLoginMarkup(markup: string, afterPost: boolean = false): LoginMarkupEvidence {
  const out = new LoginMarkupEvidence();
  if (markup.length > MAX_SCHOOL_BODY || !markup.trimStart().startsWith('<')) return out;

  const frames: LoginMarkupFrame[] = [];
  const forms: LoginFormEvidence[] = [];
  const tags = /<(\/?)([a-z][a-z0-9:-]*)(?=[\s/>])/ig;
  let cursor = 0, count = 0, encryptions = 0;
  let comment = markup.indexOf('<!--');
  let incomplete = false, ambiguous = false, visibleControl = false, sso = false, redirected = false;
  let visible = '';
  let loginHeading = false;
  for (; cursor < markup.length && count < 12000; count++) {
    const parent = frames.length ? frames[frames.length - 1] : undefined;
    tags.lastIndex = cursor;
    const token = tags.exec(markup);
    const start = token ? token.index : markup.length;
    const next = comment >= 0 && comment < start ? comment : start;
    if (!parent?.hidden && next > cursor) {
      const text = markup.substring(cursor, next).slice(0, 1600);
      visible = (visible + ' ' + text).slice(-32000);
      if (explicitChallenge(text)) visibleControl = true;
      if (parent?.tag === 'h5' && fold(text).trim() === '用户登录') loginHeading = true;
      if (parent?.statusText) out.tip = (out.tip + ' ' + text).slice(0, 2000);
    }
    if (comment >= 0 && comment < start) {
      const end = markup.indexOf('-->', comment + 4);
      if (end < 0) { incomplete = true; break; }
      cursor = end + 3;
      comment = markup.indexOf('<!--', cursor);
      continue;
    }
    if (!token) { cursor = markup.length; break; }
    let quote = '', end = tags.lastIndex;
    for (; end < markup.length && end - start <= 4096; end++) {
      const ch = markup.charAt(end);
      if (quote !== '') {
        if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') break;
    }
    if (end >= markup.length || end - start > 4096) { incomplete = true; break; }
    cursor = end + 1;
    if (comment >= 0 && comment < cursor) comment = markup.indexOf('<!--', cursor);
    const tag = token[2].toLowerCase();
    if (token[1] === '/') {
      let matching = frames.length - 1;
      while (matching >= 0 && frames[matching].tag !== tag) matching--;
      if (matching >= 0) {
        if (tag === 'form') {
          const form = frames[matching].form;
          if (form) form.closed = true;
        }
        frames.length = matching;
      }
      continue;
    }

    const at = loginAttributes(markup.substring(tags.lastIndex, end));
    const frame = new LoginMarkupFrame();
    frame.tag = tag;
    // The real school login page ships <body style="...display:none"> and a page
    // script reveals it after load. A document-root style is not an inactive
    // ancestor: treating it as hidden would reject every real login page.
    const documentRoot = tag === 'html' || tag === 'body';
    frame.hidden = (parent?.hidden ?? false) || (!documentRoot && at.has('hidden')) ||
      (!documentRoot && /(?:^|;)\s*display\s*:\s*none(?:\s*!important)?\s*(?:;|$)/i.test(at.get('style') || '')) ||
      ['template','head'].includes(tag);
    frame.disableControls = (parent?.disableControls ?? false) || (tag === 'fieldset' && at.has('disabled'));
    frame.statusText = (parent?.statusText ?? false) || at.get('id') === 'tips' || at.get('role') === 'alert';
    frame.form = parent?.form;
    const name = (at.get('name') || '').toLowerCase();
    const id = (at.get('id') || '').toLowerCase();
    const type = (at.get('type') || '').toLowerCase();
    const action = at.get('action') || '';
    const disabled = frame.disableControls || at.has('disabled');
    const required = at.has('required') || at.get('aria-required') === 'true';
    const hints = at.get('data-captcha-required') || at.get('data-require-captcha') || '';
    const inTemplate = frames.some(item => item.tag === 'template');
    if (!inTemplate && /^(?:true|1)$/i.test(hints)) ambiguous = true;
    if (tag === 'textarea' && !frame.hidden && !disabled && required && frame.form) frame.form.extraRequired = true;

    if (tag === 'script' || tag === 'style' || tag === 'textarea' || tag === 'noscript') {
      const rawEnd = new RegExp('</' + tag + '(?=[\\s/>])', 'ig');
      rawEnd.lastIndex = cursor;
      const closing = rawEnd.exec(markup);
      if (closing === null) { incomplete = true; break; }
      const rawClose = closing.index;
      const closeEnd = markup.indexOf('>', rawEnd.lastIndex);
      if (closeEnd < 0) { incomplete = true; break; }
      // Mere script strings are not controls. Explicit inline "required" config
      // and known verification script integrations are not proven inactive.
      if (tag === 'script' && !inTemplate && !['text/html','text/template','text/x-template'].includes(type)) {
        const block = markup.substring(cursor, rawClose);
        if (/\b(?:captchaRequired|requireCaptcha|needCaptcha|needsCaptcha|isCaptchaRequired)\s*["']?\s*[:=]\s*(?:true|1)\b/i.test(block) ||
          /(?:recaptcha|hcaptcha|geetest|turnstile)/i.test(at.get('src') || '')) ambiguous = true;
      }
      cursor = closeEnd + 1;
      if (comment >= 0 && comment < cursor) comment = markup.indexOf('<!--', cursor);
      continue;
    }

    if (tag === 'meta' && at.get('http-equiv')?.trim().toLowerCase() === 'refresh' && !inTemplate) {
      // A single immediate refresh can signal a normal home page after POST.
      // Never load the supplied URL, execute JS, or let it mask a form or challenge.
      const match = /^0[ \t]*;[ \t]*url[ \t]*=[ \t]*(?:"([^"]+)"|'([^']+)'|([^"'\s]+))$/i.exec((at.get('content') || '').trim());
      out.menuRefresh = afterPost && !redirected && match !== null &&
        yesLoginRedirect(match[1] ?? match[2] ?? match[3] ?? '');
      redirected = true;
    }
    if (tag === 'base' && at.has('href') && !inTemplate) ambiguous = true;

    if (tag === 'form' && !frame.hidden) {
      if (frame.form) ambiguous = true;
      const form = new LoginFormEvidence();
      form.canonical = (at.get('method') || '').toLowerCase() === 'post' && knownLoginAction(action);
      forms.push(form);
      frame.form = form;
      if (/(?:^|\/)(?:authserver|cas|sso)(?:\/|$)/i.test(action)) sso = true;
    } else if (tag === 'input') {
      if (!frame.hidden && !disabled && type !== 'hidden' && (challengeControl(name) || challengeControl(id))) {
        visibleControl = true;
      }
      if (!inTemplate && !disabled && required && (challengeControl(name) || challengeControl(id))) ambiguous = true;
      if (!inTemplate && /^(?:captcharequired|captcha_required|needcaptcha|need_captcha|yzmrequired)$/.test(name || id) &&
        /^(?:true|1)$/i.test(at.get('value') || '')) ambiguous = true;
      const form = frame.form;
      if (form && !(parent?.hidden ?? false) && !disabled && name === 'mm' && id === 'hidmm') form.duplicatePassword = true;
      if (!frame.hidden && !disabled) {
        if (form && name === 'csrftoken') { form.csrf = at.get('value') || ''; form.csrfControls++; }
        if (name === 'mmsfjm' && (!form || form.canonical)) { out.encryption = (at.get('value') || '').trim(); encryptions++; }
        if (form && type !== 'hidden') {
          if (type === 'password') form.passwordControl = true;
          if (name === 'yhm' && ['', 'text', 'email', 'tel'].includes(type)) form.visibleUser = true;
          if (name === 'mm' && ['', 'password', 'text'].includes(type)) form.visiblePassword = true;
          if (required && !NORMAL_FIELDS.includes(name)) form.extraRequired = true;
          if (at.has('form') || at.has('formaction')) ambiguous = true;
        }
      }
    } else if (!frame.hidden && (tag === 'iframe' || tag === 'object' || tag === 'embed')) {
      if (/(?:captcha|geetest|turnstile|验证)/i.test((at.get('src') || '') + ' ' + (at.get('title') || ''))) visibleControl = true;
      else ambiguous = true;
    } else if (!frame.hidden && tag === 'img' &&
      (challengeControl(id) || /(?:图形|图片)验证码/.test(at.get('alt') || ''))) {
      visibleControl = true;
    } else if (!frame.hidden && tag === 'button' && frame.form &&
      (at.has('formaction') || at.has('formmethod'))) {
      ambiguous = true;
    } else if (!frame.hidden && !disabled && tag === 'select' && frame.form && required) {
      frame.form.extraRequired = true;
    }

    if (!HTML_VOID.includes(tag)) {
      if (frames.length >= 128) { incomplete = true; break; }
      frames.push(frame);
    }
  }
  if (count >= 12000 || frames.some(item => item.tag === 'form' || item.tag === 'template')) incomplete = true;
  out.tip = fold(out.tip.replace(/\s+/g, ' ')).trim();
  const normal = forms.filter(f => f.canonical && f.closed && f.csrfControls === 1 && f.visiblePassword &&
    f.visibleUser && !f.extraRequired && /^[\x21-\x7E]{1,512}$/.test(f.csrf));
  out.loginPage = sso || loginHeading ||
    forms.some(f => f.visiblePassword || f.passwordControl || (f.canonical && f.csrfControls > 0));
  if (redirected && !out.menuRefresh) out.cause = afterPost ? 'REFRESH' : 'REDIRECT';
  else if (sso || /请(?:通过|使用|完成|前往)[^。；]{0,16}(?:统一身份认证|单点登录)/.test(out.tip)) out.cause = 'SSO';
  else if (visibleControl || explicitChallenge(out.tip) || (normal.length === 0 && explicitChallenge(visible))) out.cause = 'CAPTCHA';
  else if (ambiguous || incomplete || encryptions > 1 ||
    forms.filter(f => f.visiblePassword || f.passwordControl || f.visibleUser || f.csrfControls > 0).length > 1) out.cause = 'VERIFY';
  else if (normal.length === 1) {
    out.normalForm = true;
    out.csrf = normal[0].csrf;
    out.duplicatePassword = normal[0].duplicatePassword;
  }
  return out;
}

function requiresManualLogin(body: string): boolean {
  const value = inspectLoginMarkup(body);
  return value.loginPage || value.cause !== '';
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

export class SelectedSchoolTerm {
  year: number = 0;
  semester: number = 0;
}

function yearIn(raw: string): number {
  const pattern = /\d+/g;
  for (let match = pattern.exec(raw); match; match = pattern.exec(raw)) {
    const year = Number(match[0]);
    if (year >= 2000 && year <= 2099) return year;
  }
  return 0;
}

// Same mapping as iOS WebScheduleParser.termOf. 0 means the control did not choose a term.
function semesterIn(raw: string): number {
  const value = raw.trim();
  if (value === '3') return 1;
  if (value === '12') return 2;
  if (value === '16') return 3;
  if (/^[0-9]{1,4}$/.test(value)) {
    const numeric = Number(value);
    if (numeric === 1 || numeric === 2) return numeric;
    if (numeric > 2) return 1;
    return 0;
  }
  return value === '' ? 0 : 1;
}

function selectBody(html: string, id: string): string {
  const lower = html.toLowerCase();
  let from = 0;
  while (from < html.length) {
    const start = lower.indexOf('<select', from);
    if (start < 0) return '';
    const openEnd = html.indexOf('>', start);
    if (openEnd < 0 || openEnd - start > 2048) return '';
    const idValue = loginAttributes(html.slice(start + 1, openEnd)).get('id') ?? '';
    from = openEnd + 1;
    if (idValue.toLowerCase() !== id) continue;
    const close = lower.indexOf('</select', openEnd);
    if (close < 0 || close - openEnd > 20000) return '';
    return html.slice(openEnd + 1, close);
  }
  return '';
}

function chosenOption(body: string): string {
  if (body === '') return '';
  const values: string[] = [];
  const selected: string[] = [];
  const pattern = /<option\b([^>]{0,2048})>/gi;
  for (let match = pattern.exec(body); match; match = pattern.exec(body)) {
    const at = loginAttributes(match[1]);
    const value = (at.get('value') ?? '').trim();
    if (value === '') continue;
    values.push(value);
    if (at.has('selected')) selected.push(value);
  }
  if (selected.length > 0) return selected[0];
  if (values.length === 1) return values[0];
  return '';
}

/** The timetable page's selected xnm/xqm only. No other markup becomes a request. */
export function parseSelectedTerm(html: string): SelectedSchoolTerm | undefined {
  if (html.length === 0 || html.length > MAX_SCHOOL_BODY || !html.includes('<')) return undefined;
  const year = yearIn(chosenOption(selectBody(html, 'xnm')));
  const semester = semesterIn(chosenOption(selectBody(html, 'xqm')));
  if (year === 0 || ![1, 2, 3].includes(semester)) return undefined;
  const result = new SelectedSchoolTerm();
  result.year = year;
  result.semester = semester;
  return result;
}

// The three landing pages accepted by iOS AcademicWebLoginView. Only compare
// the route. Never send a Location, its query or its matrix value back over the wire.
function landingPath(raw: string): string {
  if (raw.length > 1024) return '';
  const value = raw.replace(/^[ \t]+|[ \t]+$/g, '');
  if (/[^\x21-\x7E]|[#\\]/.test(value)) return '';
  const path = value.split('?')[0];
  const origin = /^(?:https:)?\/\/jwgl\.zznu\.edu\.cn(?::443)?(?=\/)/i.exec(path);
  if (origin) return path.substring(origin[0].length);
  if (path.startsWith('/jwglxt/')) return path;
  if (/^(?:\.\/)?[a-z0-9_]+\.html(?:;jsessionid=[a-z0-9_.~-]{1,256})?$/i.test(path)) {
    return '/jwglxt/xtgl/' + (path.startsWith('./') ? path.substring(2) : path);
  }
  return '';
}

export function yesLoginRedirect(raw: string): boolean {
  return /^\/jwglxt\/xtgl\/(?:index_initMenu|index|dl_loginForward)\.html(?:;jsessionid=[a-z0-9_.~-]{1,256})?$/i.test(landingPath(raw));
}

function loginRedirectFailure(reply: TeachingReply): string {
  if (![301, 302, 303].includes(reply.status)) return 'METHOD';
  if (reply.location.trim() === '') return 'LOCATION';
  if (yesLoginRedirect(reply.location)) return '';
  const path = landingPath(reply.location);
  if (path === LOGIN) return 'REJECTED';
  if (/^\/jwglxt\/xtgl\/[a-z0-9_]+\.html$/i.test(path)) return 'TARGET';
  return 'REDIRECT';
}

function finalPath(req: TeachingRequest): boolean { return req.method === 'POST' && req.path.startsWith(LOGIN + '?'); }

// A missing or empty personal timetable may try the class timetable. A dead session or
// another student's payload must stop; neither case is allowed to pick a different URL.
function personalReadContinues(code: string): boolean {
  return code === 'SCHEDULE_INVALID' || code === 'TERM_MISMATCH' ||
    code === 'NISHI-SCHEDULE-RESPONSE' || code === 'NISHI-SCHEDULE-SIZE' ||
    /^NISHI-SCHEDULE-HTTP-\d{3}$/.test(code);
}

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
      if (finalPath(req)) {
        const reason = loginRedirectFailure(r);
        if (reason !== '') throw new Error(diagnostic(stage, reason));
        this.jar.absorb(r.cookies, req.path);
        return r;
      }
      if (['PAGE', 'KEY', 'LOGIN', 'MENU'].includes(stage)) throw new Error(diagnostic(stage, 'REDIRECT'));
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
    const evidence = inspectLoginMarkup(pre.body);
    if (evidence.cause !== '') throw new Error(diagnostic('PAGE', evidence.cause));
    if (!evidence.normalForm) throw new Error(diagnostic('PAGE', 'FORM'));
    let value = password;
    if (evidence.encryption !== '0') {
      const raw = await this.send(new TeachingRequest(KEY + '?time=' + now, 'GET', '', LOGIN));
      const keyPage = inspectLoginMarkup(raw.body);
      if (keyPage.cause !== '') throw new Error(diagnostic('KEY', keyPage.cause));
      if (keyPage.loginPage) throw new Error(diagnostic('KEY', 'REJECTED'));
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
    let form = 'csrftoken=' + encodeURIComponent(evidence.csrf) + '&language=zh_CN&ydType=&yhm=' +
      encodeURIComponent(account) + '&mm=' + encodeURIComponent(value);
    if (evidence.duplicatePassword) form += '&mm=' + encodeURIComponent(value);
    const response = await this.send(new TeachingRequest(LOGIN + '?time=' + now, 'POST', form, LOGIN));
    if (response.status < 300) {
      const result = inspectLoginMarkup(response.body, true);
      if (result.cause !== '') throw new Error(diagnostic('LOGIN', result.cause));
      if (/锁定|最大登录失败次数/.test(result.tip)) throw new Error('ACCOUNT_LOCKED');
      if (/用户名或密码|密码|不存在/.test(result.tip)) throw new Error('BAD_CREDENTIALS');
      if (result.loginPage) throw new Error(diagnostic('LOGIN', 'REJECTED'));
      if (!result.menuRefresh) return;
    }
    // A landing-page signal only permits this one fixed read. Account ownership
    // is still verified separately against the timetable before saving anything.
    const menu = await this.send(new TeachingRequest(MENU, 'GET', '', LOGIN));
    const result = inspectLoginMarkup(menu.body);
    if (result.cause !== '') throw new Error(diagnostic('MENU', result.cause));
    if (result.loginPage) throw new Error(diagnostic('MENU', 'REJECTED'));
  }

  async ownedSchedule(account: string, year: number, semester: number): Promise<NativeTimetable> {
    return await this.readOwned(account, year, semester, SCHEDULE);
  }

  private async readOwned(account: string, year: number, semester: number, path: string): Promise<NativeTimetable> {
    if (path !== SCHEDULE && path !== SCHEDULE_GRKB) throw new Error('INVALID_ORIGIN');
    if (safeStudentId(account) !== account || !Number.isInteger(year) || year < 2000 || year > 2099) throw new Error('INVALID_INPUT');
    if (this.jar.header(path) === '') throw new Error('SESSION_EXPIRED');
    const code = termCode(semester);
    const fields = 'xnm=' + year + '&xqm=' + code;
    const form = path === SCHEDULE_GRKB ? fields + '&kzlx=ck&xsdm=&kclbdm=&kclxdm=' : fields;
    const referer = path === SCHEDULE_GRKB ? SCHEDULE_INDEX : SCHEDULE_PAGE;
    const r = await this.send(new TeachingRequest(path, 'POST', form, referer));
    if (requiresManualLogin(r.body)) throw new Error('SESSION_EXPIRED');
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
      if (requiresManualLogin(own.body)) throw new Error('SESSION_EXPIRED');
      student = firstIdentity(own.body);
    }
    if (student.id === '' || student.id !== account) throw new Error('OWNER_MISMATCH');
    const result = new NativeTimetable();
    result.student = student;
    // Only validated school response and chosen term proceed. No raw identity envelope persisted.
    result.payload = JSON.stringify({ kbList: scheduleRows, xnm: year, xqm: code });
    result.year = year;
    result.semester = semester;
    return result;
  }

  /** Personal timetable first, then the class timetable. Session and owner failures stop here. */
  private async personalThenClass(account: string, year: number, semester: number): Promise<NativeTimetable> {
    try {
      return await this.readOwned(account, year, semester, SCHEDULE_GRKB);
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      if (!personalReadContinues(code)) throw error;
      return await this.readOwned(account, year, semester, SCHEDULE);
    }
  }

  private async selectedTerm(): Promise<SelectedSchoolTerm | undefined> {
    let page: TeachingReply;
    try {
      page = await this.send(new TeachingRequest(SCHEDULE_INDEX, 'GET', '', MENU));
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      if (code === 'SESSION_EXPIRED' || code === 'SESSION_CHANGED') throw error;
      return undefined;
    }
    if (requiresManualLogin(page.body)) throw new Error('SESSION_EXPIRED');
    return parseSelectedTerm(page.body);
  }

  /**
   * First login passes discover=true. That follows iOS fetchSchedule: read the timetable index,
   * post the personal timetable, then the class timetable. An empty or mismatched selected term
   * falls back to the caller term. Restore passes discover=false and stays one class-timetable POST.
   * Manual sync calls ownedSchedule directly and keeps the term the user already selected.
   */
  async loginSchedule(account: string, year: number, semester: number, discover: boolean = false): Promise<NativeTimetable> {
    if (!discover) return await this.ownedSchedule(account, year, semester);
    const selected = await this.selectedTerm();
    const chosenYear = selected !== undefined ? selected.year : year;
    const chosenSemester = selected !== undefined ? selected.semester : semester;
    try {
      return await this.personalThenClass(account, chosenYear, chosenSemester);
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      const different = chosenYear !== year || chosenSemester !== semester;
      if (different && (code === 'SCHEDULE_INVALID' || code === 'TERM_MISMATCH')) {
        return await this.personalThenClass(account, year, semester);
      }
      throw error;
    }
  }

  async academic(path: string, method: string, form: string): Promise<string> {
    if (![GRADE1, GRADE2, EXAM, NEWS, SELECTED, OVERVIEW].includes(path) || this.jar.header(path) === '') {
      throw new Error('SESSION_EXPIRED');
    }
    const result = await this.send(new TeachingRequest(path, method, form, MENU));
    if (requiresManualLogin(result.body)) throw new Error('SESSION_EXPIRED');
    return result.body;
  }
}

function stringFieldKey(row: Record<string,unknown>, key: string): string {
  const value = row[key];
  return typeof value === 'string' && /^[A-Za-z0-9+/]{2,1400}={0,2}$/.test(value) ? value : '';
}
