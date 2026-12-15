import assert from 'node:assert/strict';
import test from 'node:test';

const installed = new URL('../../entry/src/main/ets/features/teaching/TeachingProtocol.ts', import.meta.url);
const source = installed;
const {
  LOGIN, KEY, MENU, ORIGIN, IDENTITY, SCHEDULE, SCHEDULE_PAGE, MAX_SCHOOL_BODY,
  TeachingConnection, TeachingReply, TeachingRequest, SchoolCookieJar, checkTeachingRequest, teachingDiagnosticHelp
} = await import(source);

// Every path is consumed by this synthetic wire; no real connection, login or service access.
const NOW = 1765760000000;
const ACCOUNT = 'STUDENT_A';
const OTHER = 'STUDENT_B';
const SECRET = 'test&mock=only+';
const SESSION = 'JSESSIONID=MOCK_A; Path=/jwglxt; HttpOnly; Secure';
const FORM_START = '<form method="post" action="/jwglxt/xtgl/login_slogin.html">';
const YHM = '<input name="yhm" type="text">';
const FAKE_LOGIN = "<html><input type='hidden' name='mmsfjm' value= 0>" + FORM_START +
  "<input name='csrftoken' type='hidden' value='synthetic-token'>" + YHM +
  "<input type='password' name='mm' id='hidMm' style='display:none'><input type='text' name='mm'></form></html>";
const ENCRYPTED_LOGIN = "<html><input type='hidden' name='mmsfjm' value='1'>" + FORM_START +
  "<input name='csrftoken' type='hidden' value='synthetic-token'>" + YHM +
  "<input type='password' name='mm'></form></html>";
const COURSE = { kcmc: '合成高数', xqj: '1', jc: '1-2', zcd: '1-16周' };
const GRADE = '/jwglxt/cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005';
const validGrade = () => new TeachingReply(200, '{"items":[]}');
const ok = (body, cookie = SESSION) => new TeachingReply(200, body, '', cookie ? [cookie] : []);
const remoteSchedule = (id = ACCOUNT, year = 2025, code = 3) => ok(JSON.stringify({ xsxx: { XH_ID: id }, xnm: year, xqm: code, kbList: [COURSE] }), '');
const plainRsa = { encrypt() { assert.fail('this branch must not use RSA'); } };

function queue(replies, valid = () => true, jar, rsa = plainRsa) {
  const seen = [];
  return {
    connection: new TeachingConnection({ async send(request) {
      seen.push(request);
      assert.ok(replies.length, `unexpected synthetic request ${request.method} ${request.path}`);
      const next = replies.shift();
      return typeof next === 'function' ? await next(request) : next;
    } }, rsa, valid, jar),
    seen,
    exhausted() { assert.equal(replies.length, 0); }
  };
}
function storedJar(cookie = SESSION) {
  const jar = new SchoolCookieJar();
  jar.absorb([cookie], LOGIN, NOW);
  return jar;
}
const expectError = async (operation, code) => assert.rejects(operation, error => error instanceof Error && error.message === code);

test('Android oracle fixture: unquoted mmsfjm=0 and two exact mm entries; known redirect strips query and keeps separate scoped cookies', async () => {
  const mock = queue([
    ok(FAKE_LOGIN),
    new TeachingReply(302, '', `${ORIGIN}${MENU}?x=${NOW}`, ['route=MOCK_A; Path=/jwglxt; Secure', 'rememberMe=deleteMe; Path=/jwglxt; Max-Age=0']),
    ok('<html>菜单</html>', ''),
    remoteSchedule(),
    validGrade()
  ]);
  await mock.connection.authenticate(ACCOUNT, SECRET, NOW);
  const result = await mock.connection.ownedSchedule(ACCOUNT, 2025, 1);
  assert.equal(result.student.id, ACCOUNT);
  assert.deepEqual(JSON.parse(result.payload), { kbList: [COURSE], xnm: 2025, xqm: 3 });
  assert.equal(await mock.connection.academic(GRADE, 'POST', 'xnm=2025&xqm=3'), '{"items":[]}');
  assert.deepEqual(mock.seen.map(request => [request.method, request.path]), [
    ['GET', LOGIN], ['POST', `${LOGIN}?time=${NOW}`], ['GET', MENU], ['POST', SCHEDULE], ['POST', GRADE]
  ]);
  const fields = new URLSearchParams(mock.seen[1].form);
  assert.equal(fields.get('csrftoken'), 'synthetic-token');
  assert.equal(fields.get('yhm'), ACCOUNT);
  assert.deepEqual(fields.getAll('mm'), [SECRET, SECRET]);
  assert.equal(mock.seen[3].referer, SCHEDULE_PAGE);
  assert.match(mock.seen[3].cookie, /JSESSIONID=MOCK_A/);
  assert.match(mock.seen[3].cookie, /route=MOCK_A/);
  assert.doesNotMatch(mock.seen[3].cookie, /rememberMe/);
  mock.exhausted();
});

test('RSA branch posts only mock RSA result; injected clock fixes exact request chain', async () => {
  let count = 0;
  const mock = queue([ok(ENCRYPTED_LOGIN), ok('{"modulus":"QUJD","exponent":"AQAB"}', ''), ok('index_initMenu', '')], undefined, undefined, {
    async encrypt(password, modulus, exponent) {
      count++;
      assert.deepEqual([password, modulus, exponent], [SECRET, 'QUJD', 'AQAB']);
      return 'testSyntheticRsaOnly+/=';
    }
  });
  await mock.connection.authenticate(ACCOUNT, SECRET, NOW);
  assert.equal(count, 1);
  assert.equal(mock.seen[1].path, `${KEY}?time=${NOW}`);
  const form = new URLSearchParams(mock.seen[2].form);
  assert.deepEqual(form.getAll('mm'), ['testSyntheticRsaOnly+/=']);
  assert.ok(!mock.seen[2].form.includes(SECRET));
  mock.exhausted();
});

test('Visible challenge is handed off without requesting a key or posting credentials', async () => {
  const mock = queue([ok(FAKE_LOGIN + '<input id="captcha" name="captcha" type="text">')]);
  await expectError(() => mock.connection.authenticate(ACCOUNT, SECRET, NOW), 'NISHI-PAGE-CAPTCHA');
  assert.equal(mock.seen.length, 1);
  mock.exhausted();
});

test('Nested challenge message in official login response remains an explicit user challenge', async () => {
  const mock = queue([ok(FAKE_LOGIN), ok('<html><p id="tips"><span>验证码不正确</span></p></html>', '')]);
  await expectError(() => mock.connection.authenticate(ACCOUNT, SECRET, NOW), 'NISHI-LOGIN-CAPTCHA');
  mock.exhausted();
});

test('Rounded 429, 503, 901 outcomes stay different and issue no silent retry', async () => {
  for (const [status, why] of [[429, 'RATE_LIMITED'], [503, 'NISHI-SCHEDULE-HTTP-503'], [901, 'SESSION_EXPIRED']]) {
    const mock = queue([new TeachingReply(status, '')], undefined, storedJar());
    await expectError(() => mock.connection.ownedSchedule(ACCOUNT, 2025, 1), why);
    assert.equal(mock.seen.length, 1);
    mock.exhausted();
  }
});

test('Normal school HTTP rejection before login is not described as an expired session', async () => {
  const mock = queue([new TeachingReply(403, 'untrusted content is not a diagnostic')]);
  await expectError(() => mock.connection.authenticate(ACCOUNT, SECRET, NOW), 'NISHI-PAGE-HTTP-403');
  assert.equal(mock.seen.length, 1);
  mock.exhausted();
});

test('Whitespace-padded encryption flag and exact relative school menu preserve original form behavior', async () => {
  const mock = queue([
    ok(FAKE_LOGIN.replace('value= 0', 'value=" 0 "')),
    new TeachingReply(302, '', './index_initMenu.html?discard=sensitive-parameter'),
    ok('menu', '')
  ]);
  await mock.connection.authenticate(ACCOUNT, SECRET, NOW);
  assert.deepEqual(mock.seen.map(request => request.path), [LOGIN, LOGIN + '?time=' + NOW, MENU]);
  assert.equal(new URLSearchParams(mock.seen[1].form).get('mm'), SECRET);
  mock.exhausted();
});

test('Public-key parse and platform crypto failures expose only a stage and never post', async () => {
  for (const [reply, code] of [
    [ok('raw response could include credentials', ''), 'NISHI-KEY-RESPONSE'],
    [ok('{"modulus":"QUJD","exponent":"AQAB"}', ''), 'NISHI-KEY-CRYPTO']
  ]) {
    const mock = queue([ok(ENCRYPTED_LOGIN), reply], undefined, undefined, {
      async encrypt() { throw Object.assign(new Error('sensitive SDK details'), { code: 84231 }); }
    });
    await expectError(() => mock.connection.authenticate(ACCOUNT, SECRET, NOW), code);
    assert.equal(mock.seen.length, 2);
    mock.exhausted();
  }
});

test('Inert comments, templates, script localization strings and optional hidden ancestors do not shadow trusted form', async () => {
  const inactive = [
    '<!-- <input name="csrftoken" value="comment-secret"><input name="captcha">请输入验证码 -->',
    '<script>const prompt = "请完成验证码"; const decoration = "<input name=csrftoken value=script-token>";</script>',
    '<script type="text/html"><input name="captcha"><p>captchaRequired = true</p></script>',
    '<template><form method="post" action="/authserver/login"><input name="mmsfjm" value="1"><input name="captcha">',
    '<input name="csrftoken" value="template-token"><script>const captchaRequired = true;</script></form></template>',
    '<div hidden><section><input name="captcha"><p id="tips">验证码不正确</p>',
    '<input name="csrftoken" value="hidden-token"><input name="mmsfjm" value="1"></section></div>',
    '<div style="display: none !important"><input id="yzmPic" name="yzm">请完成验证码</div>',
    '<footer>统一身份认证平台 · 教务服务</footer>'
  ].join('');
  const mock = queue([ok(inactive + FAKE_LOGIN), ok('<html>首页</html>', '')]);
  await mock.connection.authenticate(ACCOUNT, SECRET, NOW);
  assert.equal(mock.seen.length, 2);
  const form = new URLSearchParams(mock.seen[1].form);
  assert.equal(form.get('csrftoken'), 'synthetic-token');
  assert.deepEqual(form.getAll('mm'), [SECRET, SECRET]);
  mock.exhausted();
});

test('Real school page shape: document-root display:none does not hide the active login form; nested tips reads as bad credentials', async () => {
  // Captured from https://jwgl.zznu.edu.cn/jwglxt/xtgl/login_slogin.html on 2026-12-15: the real page
  // wraps everything in <body style="background:#fafafa; display: none;"> and a page script reveals it.
  const realShape = '<!doctype html><html><head><title>教学管理信息服务平台</title></head>' +
    '<body style="background:#fafafa; display: none;">' +
    '<input type="hidden" name="mmsfjm" id="mmsfjm" value= 0>' +
    '<form class="form-horizontal" role="form" action="/jwglxt/xtgl/login_slogin.html" method="post">' +
    '<input type="hidden" id="csrftoken" name="csrftoken" value="aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee,aaaabbbbccccddddeeeeeeeeeeee"/>' +
    '<h5>用户登录</h5>' +
    '<p style="display: none;" id="tips" class="bg_danger sl_danger"> </p>' +
    '<input type="text" class="form-control" name="yhm" id="yhm" value="" placeholder="用户名">' +
    '<input type="password" name="mm" id="hidMm" style="display:none">' +
    '<input type="text" class="form-control" name="mm" id="mm" value="" placeholder="密码">' +
    '<button type="button" id="dl">登 录</button></form></body></html>';
  const rejected = '<html><body style="background:#fafafa; display: none;">' +
    '<p id="tips" class="bg_danger sl_danger"><span class="glyphicon glyphicon-minus-sign"></span>用户名或密码不正确，请重新输入！</p></body></html>';
  const mock = queue([ok(realShape), ok(rejected)]);
  await expectError(() => mock.connection.authenticate(ACCOUNT, SECRET, NOW), 'BAD_CREDENTIALS');
  assert.equal(mock.seen.length, 2);
  const form = new URLSearchParams(mock.seen[1].form);
  assert.equal(form.get('csrftoken'), 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee,aaaabbbbccccddddeeeeeeeeeeee');
  assert.deepEqual(form.getAll('mm'), [SECRET, SECRET]);
  mock.exhausted();
});

test('Visible, server-declared, or potentially required verification is never submitted', async () => {
  for (const [addition, code] of [
    ['<div aria-hidden="true"><input name="captcha" type="text"></div>', 'CAPTCHA'],
    ['<p id="tips"><span>请完成</span><span>安全验证</span></p>', 'CAPTCHA'],
    ['<div hidden><input name="captcha" required></div>', 'VERIFY'],
    ['<script>var needCaptcha = true;</script>', 'VERIFY'],
    ['<div hidden data-captcha-required="true"></div>', 'VERIFY'],
    ['<input name="captcha_required" type="hidden" value="1">', 'VERIFY'],
    ['<script src="/assets/turnstile.js"></script>', 'VERIFY'],
    ['<form action="/authserver/login" method="post"><input type="password" name="password"></form>', 'SSO'],
    ['<meta http-equiv="refresh" content="0;URL=/other">', 'REDIRECT']
  ]) {
    const mock = queue([ok(FAKE_LOGIN + addition)]);
    await expectError(() => mock.connection.authenticate(ACCOUNT, SECRET, NOW), 'NISHI-PAGE-' + code);
    assert.equal(mock.seen.length, 1);
    mock.exhausted();
  }
});

test('Unsupported forms fail closed and branding alone is not labeled single sign-on', async () => {
  for (const html of [
    FAKE_LOGIN.replace('method="post"', 'method="get"'),
    FAKE_LOGIN.replace(YHM, '<input name="yhm" disabled>'),
    FAKE_LOGIN.replace(YHM, ''),
    FAKE_LOGIN.replace('action="/jwglxt/xtgl/login_slogin.html"', 'action="https://example.invalid/"'),
    FAKE_LOGIN.replace('<input type=\'text\' name=\'mm\'>', '<input type="text" name="mm" disabled>'),
    FAKE_LOGIN.replace('</form>', '<input name="custom" required></form>'),
    '<html><h5>统一身份认证平台</h5><input type="hidden" name="csrftoken" value="template-only"></html>'
  ]) {
    const mock = queue([ok(html)]);
    await expectError(() => mock.connection.authenticate(ACCOUNT, SECRET, NOW), 'NISHI-PAGE-FORM');
    assert.equal(mock.seen.length, 1);
    mock.exhausted();
  }
});

test('Unapproved preflight, key, submit and menu redirects are separately identified and are never followed', async () => {
  const redirect = new TeachingReply(302, 'SECRET_BODY', 'https://example.invalid/MUST_NOT_SHOW?account=NO', [SESSION]);
  for (const [replies, stage] of [
    [[redirect], 'PAGE'],
    [[ok(ENCRYPTED_LOGIN), redirect], 'KEY'],
    [[ok(FAKE_LOGIN), redirect], 'LOGIN'],
    [[ok(FAKE_LOGIN), new TeachingReply(302, '', MENU, [SESSION]), redirect], 'MENU']
  ]) {
    const mock = queue(replies);
    const code = 'NISHI-' + stage + '-REDIRECT';
    await expectError(() => mock.connection.authenticate(ACCOUNT, SECRET, NOW), code);
    assert.match(teachingDiagnosticHelp(code), /已停止未经确认的网页跳转/);
    assert.doesNotMatch(teachingDiagnosticHelp(code), /example|account|SECRET_BODY|https:/);
    mock.exhausted();
  }
});

test('After submit, original rejection, explicit invalid password and a confirmed challenge remain different', async () => {
  for (const [body, code] of [
    [FAKE_LOGIN, 'NISHI-LOGIN-REJECTED'],
    ['<p id="tips"><span>用户名或密码不正确</span></p>', 'BAD_CREDENTIALS'],
    ['<p id="tips"><span>验证码</span><span>不正确</span></p>', 'NISHI-LOGIN-CAPTCHA']
  ]) {
    const mock = queue([ok(FAKE_LOGIN), ok(body)]);
    await expectError(() => mock.connection.authenticate(ACCOUNT, SECRET, NOW), code);
    assert.equal(mock.seen.length, 2);
    mock.exhausted();
  }
});

test('Cross-origin/ambiguous redirects do not issue a replay or ingest response cookie', async () => {
  for (const location of [`https://example.invalid${MENU}`, `//example.invalid${MENU}`, `http://jwgl.zznu.edu.cn${MENU}`, `${ORIGIN}${MENU}%2F`, `${ORIGIN}${MENU}#fragment`, 'data:text/html,TEST']) {
    const mock = queue([ok(FAKE_LOGIN), new TeachingReply(302, '', location, ['SHOULD_NOT_SAVE=MOCK; Path=/jwglxt'])]);
    await expectError(() => mock.connection.authenticate(ACCOUNT, SECRET, NOW), 'NISHI-LOGIN-REDIRECT');
    assert.doesNotMatch(mock.connection.cookies(), /SHOULD_NOT_SAVE/);
    assert.equal(mock.seen.length, 2);
    mock.exhausted();
  }
});

test('Direct school allowlist rejects fragments, path smuggling, illegal referer, oversized body/cookie, and header control characters', () => {
  const args = [
    [`${ORIGIN}${LOGIN}`, 'GET'], [`${LOGIN}#test`, 'GET'], [LOGIN, 'TRACE'], [`${LOGIN}?time=${NOW}&next=mock`, 'POST', 'x=1'],
    [SCHEDULE, 'POST', 'x=1\n'], [SCHEDULE, 'POST', 'x=1', 'https://example.invalid'], [SCHEDULE, 'POST', 'x='.padEnd(2601, '0')]
  ];
  for (const call of args) assert.throws(() => checkTeachingRequest(new TeachingRequest(...call)), /INVALID_ORIGIN/);
  const request = new TeachingRequest(LOGIN, 'GET');
  request.cookie = 'MOCK=X\r\nAnother: x';
  assert.throws(() => checkTeachingRequest(request), /INVALID_ORIGIN/);
});

test('Response cannot make an account B course look like A even if HTTP success', async () => {
  const mock = queue([remoteSchedule(OTHER)], undefined, storedJar());
  await expectError(() => mock.connection.ownedSchedule(ACCOUNT, 2025, 1), 'OWNER_MISMATCH');
  assert.equal(mock.seen.length, 1);
  mock.exhausted();
});

test('Missing timetable identity requires original identity verification before returning course payload', async () => {
  const anonymous = ok(JSON.stringify({ kbList: [COURSE] }), '');
  const mismatch = queue([anonymous, ok(JSON.stringify({ XH_ID: OTHER }), '')], undefined, storedJar());
  await expectError(() => mismatch.connection.ownedSchedule(ACCOUNT, 2025, 1), 'OWNER_MISMATCH');
  assert.equal(mismatch.seen[1].path, IDENTITY);
  const expected = queue([anonymous, ok(`<input type='hidden' name='xh' value='${ACCOUNT}'>`, '')], undefined, storedJar());
  assert.equal((await expected.connection.ownedSchedule(ACCOUNT, 2025, 1)).student.id, ACCOUNT);
  assert.equal(expected.seen[1].path, IDENTITY);
  mismatch.exhausted();
  expected.exhausted();
});

test('A wrong semester or year never reaches either identity fallback or display commit', async () => {
  for (const reply of [remoteSchedule(ACCOUNT, 2024, 3), remoteSchedule(ACCOUNT, 2025, 12)]) {
    const mock = queue([reply], undefined, storedJar());
    await expectError(() => mock.connection.ownedSchedule(ACCOUNT, 2025, 1), 'TERM_MISMATCH');
    assert.equal(mock.seen.length, 1);
    mock.exhausted();
  }
});

test('A logout or changed operation between dispatch and buffered response cannot update the session jar', async () => {
  let active = true;
  const mock = queue([async () => {
    active = false;
    return ok(JSON.stringify({ kbList: [COURSE], xsxx: { XH_ID: ACCOUNT } }), 'JSESSIONID=LATE_MOCK; Path=/jwglxt');
  }], () => active, storedJar());
  await expectError(() => mock.connection.ownedSchedule(ACCOUNT, 2025, 1), 'SESSION_CHANGED');
  assert.match(mock.connection.cookies(), /MOCK_A/);
  assert.doesNotMatch(mock.connection.cookies(), /LATE_MOCK/);
  await expectError(() => mock.connection.academic(GRADE, 'POST', 'xnm=2025&xqm=3'), 'SESSION_CHANGED');
  mock.exhausted();
});

test('Cookie precedence, Max-Age deletion, exact path boundaries, and vault-load rejection', () => {
  const jar = storedJar();
  jar.absorb([
    'JSESSIONID=FOCUSED; Path=/jwglxt/kbcx; Domain=.zznu.edu.cn',
    'OUTSIDE=MOCK; Path=/jwglxt; Domain=example.invalid',
    'ESCAPE=TEST\r\n; Path=/jwglxt',
    'WAIT=TEST; Path=/jwglxt; Max-Age=60'
  ], SCHEDULE, NOW);
  assert.equal(jar.header(SCHEDULE, NOW), 'JSESSIONID=FOCUSED; JSESSIONID=MOCK_A; WAIT=TEST');
  assert.equal(jar.header('/jwglxt/kbcx2/test', NOW), 'JSESSIONID=MOCK_A; WAIT=TEST');
  assert.equal(jar.header('/jwglxt-other/test', NOW), '');
  jar.absorb(['JSESSIONID=; Path=/jwglxt/kbcx; Max-Age=0'], SCHEDULE, NOW + 1);
  const restored = SchoolCookieJar.load(jar.dump(NOW), NOW);
  assert.equal(restored.header(SCHEDULE, NOW + 61000), 'JSESSIONID=MOCK_A');
  assert.throws(() => SchoolCookieJar.load('[{"name":"JSESSIONID","value":"mock","path":"/other","expires":0}]', NOW), /INVALID_SESSION/);
});

test('Malformed or oversized course payload cannot yield data', async () => {
  for (const [body, code] of [['{}', 'SCHEDULE_INVALID'], ['{"kbList":{}}', 'SCHEDULE_INVALID'], ['x'.repeat(MAX_SCHOOL_BODY + 1), 'NISHI-SCHEDULE-SIZE']]) {
    const mock = queue([ok(body, '')], undefined, storedJar());
    await expectError(() => mock.connection.ownedSchedule(ACCOUNT, 2025, 1), code);
    mock.exhausted();
  }
});
