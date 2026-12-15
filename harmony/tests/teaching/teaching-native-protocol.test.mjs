import assert from 'node:assert/strict';
import test from 'node:test';

const installed = new URL('../../entry/src/main/ets/features/teaching/TeachingProtocol.ts', import.meta.url);
const source = installed;
const {
  LOGIN, KEY, MENU, ORIGIN, IDENTITY, SCHEDULE, SCHEDULE_PAGE, MAX_SCHOOL_BODY,
  TeachingConnection, TeachingReply, TeachingRequest, SchoolCookieJar, checkTeachingRequest
} = await import(source);

// Every path is consumed by this synthetic wire; no real connection, login or service access.
const NOW = 1765760000000;
const ACCOUNT = 'STUDENT_A';
const OTHER = 'STUDENT_B';
const SECRET = 'test&mock=only+';
const SESSION = 'JSESSIONID=MOCK_A; Path=/jwglxt; HttpOnly; Secure';
const FAKE_LOGIN = `<html><input type="hidden" name="mmsfjm" value= 0><input name='csrftoken' value='synthetic-token'><input type='password' name='mm' id='hidMm'></html>`;
const ENCRYPTED_LOGIN = `<html><input type="hidden" name="mmsfjm" value="1"><input name='csrftoken' value='synthetic-token'></html>`;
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
  await expectError(() => mock.connection.authenticate(ACCOUNT, SECRET, NOW), 'USER_CHALLENGE');
  assert.equal(mock.seen.length, 1);
  mock.exhausted();
});

test('Nested challenge message in official login response remains an explicit user challenge', async () => {
  const mock = queue([ok(FAKE_LOGIN), ok('<html><p id="tips"><span>验证码不正确</span></p></html>', '')]);
  await expectError(() => mock.connection.authenticate(ACCOUNT, SECRET, NOW), 'USER_CHALLENGE');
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

test('Cross-origin/ambiguous redirects do not issue a replay or ingest response cookie', async () => {
  for (const location of [`https://example.invalid${MENU}`, `//example.invalid${MENU}`, `http://jwgl.zznu.edu.cn${MENU}`, `${ORIGIN}${MENU}%2F`, `${ORIGIN}${MENU}#fragment`, 'data:text/html,TEST']) {
    const mock = queue([ok(FAKE_LOGIN), new TeachingReply(302, '', location, ['SHOULD_NOT_SAVE=MOCK; Path=/jwglxt'])]);
    await expectError(() => mock.connection.authenticate(ACCOUNT, SECRET, NOW), 'USER_CHALLENGE');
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
