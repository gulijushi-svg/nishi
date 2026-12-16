import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { setImmediate } from 'node:timers/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';


const installed = new URL('../../entry/src/main/ets/features/teaching/', import.meta.url);
const root = installed;
const action = process.env.NISHI_QA_ACTIONS ? pathToFileURL(process.env.NISHI_QA_ACTIONS).href : new URL('TeachingActions.ets', root).href;
const protocol = new URL('TeachingProtocol.ts', root).href;
const { TeachingReply, SchoolCookieJar, LOGIN, SCHEDULE } = await import(protocol);
const academic = '/jwglxt/cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005';
const ACCOUNT = 'STUDENT_A', OTHER = 'STUDENT_B', SECRET = 'synthetic-only';
const GRADE = { year: 2025, semester: 1, kind: 'grades', syntheticMarker: 'grade-mock' };
const SESSION = 'JSESSIONID=MOCK_A; Path=/jwglxt';
const courseResponse = () => new TeachingReply(200, JSON.stringify({ kbList: [{ kcmc: '合成课' }], xsxx: { XH_ID: ACCOUNT } }));
const selectedTermPage = () => new TeachingReply(200,
  '<select id="xnm"><option value="2025" selected>2025</option></select>' +
  '<select id="xqm"><option value="3" selected>1</option></select>');
const LOGIN_FORM = "<input type='hidden' name='mmsfjm' value='0'>" +
  "<form method='post' action='/jwglxt/xtgl/login_slogin.html'><input type='hidden' name='csrftoken' value='synthetic-token'>" +
  "<input name='yhm'><input type='password' name='mm'></form>";
let state;
let generation = 0;

function defer() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}

class SecureTeachingSession {
  constructor() { Object.assign(this, { schema: 1, state: 'active', account: '', owner: '', password: '', jar: '', student: {} }); }
}
class AcademicTerm {
  constructor(year, semester) { this.year = year; this.semester = semester; }
}
class SchoolRsa { encrypt() { assert.fail('mock protocol never needs RSA'); } }
class SchoolHttps {
  async send(request) {
    state.requests.push(request.path);
    const next = state.replies.shift();
    assert.notEqual(next, undefined, 'unexpected request: ' + request.path);
    return typeof next === 'function' ? next(request) : next;
  }
}
const fixtures = {
  '@kit.AbilityKit': { common: {} },
  '../schedule/ScheduleModel': { ScheduleData: undefined },
  '../schedule/ScheduleParity': { YearTerm: undefined, termOf: () => ({ year: 2025, term: 1 }) },
  '../schedule/ScheduleStore': { readSchedule: async () => ({ teachingGeneration: 0, courses: [] }) },
  '../schedule/ScheduleTermStore': {
    clearProviderSchedule: async (_context, scope) => {
      state.scheduleOps.push('clear:' + scope);
      if (state.delayScheduleClear) {
        state.delayScheduleClear.started.resolve();
        await state.delayScheduleClear.release.promise;
      }
      if (state.failScheduleClear) throw new Error('SIMULATED_DISK_FAILURE');
    },
    replaceAcademicSchedule: async (_context, payload, year, semester, provider) => {
      state.scheduleOps.push('write:' + year + ':' + semester + ':' + provider);
      return { payload, year, semester };
    },
    replaceFirstTeachingSchedule: async (_context, payload, year, semester) => {
      state.scheduleOps.push('write:' + year + ':' + semester + ':teaching');
      return { payload, year, semester };
    }
  },
  '../study/AcademicData': { AcademicData: undefined, AcademicTerm, schoolTerm: () => new AcademicTerm(2025, 1) },
  '../study/AcademicBook': {
    AcademicBook: undefined, mergeSchoolResults: (_before, sets) => ({ sets }), clearImports: () => ({ sets: [] }), replaceSet: (_before, data) => ({ sets: [data] })
  },
  '../study/AcademicFeed': {
    AcademicFeed: undefined, AcademicQuery: undefined,
    fetchAcademic: async feed => {
      await feed.read({ origin: 'https://jwgl.zznu.edu.cn', path: academic, method: 'POST', form: 'xnm=2025&xqm=3' });
      return GRADE;
    },
    fetchLearning: async () => ({ failed: [], results: [GRADE] }),
    fetchGradeHistory: async feed => {
      await feed.read({ origin: 'https://jwgl.zznu.edu.cn', path: academic, method: 'POST', form: 'xnm=&xqm=' });
      return [GRADE];
    },
    fetchWebGrades: async feed => {
      await feed.read({ origin: 'https://jwgl.zznu.edu.cn', path: academic, method: 'POST', form: 'xnm=2025&xqm=3' });
      return GRADE;
    },
  },
  '../study/AcademicStore': {
    readAcademics: async (_context, owner) => structuredClone(state.academics.get(owner) ?? { sets: [] }),
    saveAcademics: async (_context, sets, owner) => {
      if (state.delayAcademic && sets.sets.length > 0) {
        state.delayAcademic.started.resolve();
        await state.delayAcademic.release.promise;
      }
      state.academics.set(owner, structuredClone(sets));
    },
  },
  './TeachingNative': {
    SecureTeachingSession, SchoolRsa, SchoolHttps,
    async readSecureTeaching() { return structuredClone(state.vault); },
    async teachingOwner(account) { return (account === ACCOUNT ? 'a' : 'b').repeat(64); },
    async persistSecureTeaching(data) {
      // SchoolNative serializes the secret before awaiting the platform's asset.add.
      const immutableAtCall = structuredClone(data);
      state.vaultOps.push('start:' + data.state + ':' + Boolean(data.password));
      if (state.delayExpiry && data.state === 'active' && data.jar === '' && data.password !== '') {
        state.delayExpiry.started.resolve();
        await state.delayExpiry.release.promise;
      }
      if (state.rejectClearing && data.state === 'clearing') throw new Error('SECURE_STORE_UNAVAILABLE');
      state.vault = immutableAtCall;
      state.vaultOps.push('end:' + immutableAtCall.state + ':' + Boolean(immutableAtCall.password));
    },
    async forgetSecureTeaching() { state.vault = undefined; state.vaultOps.push('forget'); },
  },
};
globalThis.nishiTeachingMocks = fixtures;
globalThis.AppStorage = {
  setOrCreate(key, val) { state.storage.set(key, val); },
  get(key) { return state.storage.get(key); },
};
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(action) && Object.hasOwn(fixtures, specifier)) {
      return { url: 'nishi-generic:' + specifier, shortCircuit: true };
    }
    if (context.parentURL?.startsWith(action) && specifier === './TeachingProtocol') return { url: protocol, shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith('nishi-generic:')) {
      const name = url.slice('nishi-generic:'.length);
      const source = 'export const { ' + Object.keys(fixtures[name]).join(', ') + ' } = globalThis.nishiTeachingMocks[' + JSON.stringify(name) + ']';
      return { shortCircuit: true, format: 'module', source };
    }
    if (url.startsWith(action) || url === protocol) {
      const text = readFileSync(new URL(url), 'utf8');
      const erased = Array.from(text.matchAll(/^export (?:interface|type) (\w+)\b/gm), m => 'export const ' + m[1] + ' = undefined');
      return { shortCircuit: true, format: 'module', source: [stripTypeScriptTypes(text), ...erased].join('\n') };
    }
    return next(url, context);
  }
});

async function reset(vault = undefined, replies = []) {
  state = { vault, replies, requests: [], storage: new Map(), vaultOps: [], scheduleOps: [], academics: new Map() };
  return import(action + '?run=' + generation++);
}
function remembered() {
  const saved = new SchoolCookieJar();
  saved.absorb([SESSION], LOGIN);
  return Object.assign(new SecureTeachingSession(), {
    owner: 'a'.repeat(64), account: ACCOUNT, password: SECRET, jar: saved.dump(), student: { id: ACCOUNT, name: '合成账户 A' }
  });
}

// The open protocol tests separately cover whether 901 is recognized as SESSION_EXPIRED.
// This test holds completion of platform storage writes and verifies production actions order.
test('An expired authenticated read finishing after local logout never restores the asset or remembered password', { timeout: 3000 }, async () => {
  const sut = await reset(remembered(), [courseResponse(), new TeachingReply(901, '')]);
  await sut.restoreTeaching({});
  assert.equal(state.storage.get('nishiTeachingConnected'), true);
  let readErr;
  state.delayExpiry = { started: defer(), release: defer() };
  const staleRequest = sut.readTeachingAcademic({}, 'grades', { year: 2025, semester: 1 }).catch(error => { readErr = error; });
  await state.delayExpiry.started.promise;
  let loggedOut;
  const logout = sut.signOutTeaching({}).then(() => { loggedOut = true; });
  try {
    await setImmediate();
  } finally {
    state.delayExpiry.release.resolve();
  }
  await Promise.all([staleRequest, logout]);
  assert.equal(readErr?.message, 'SESSION_EXPIRED');
  assert.equal(loggedOut, true);
  assert.equal(state.storage.get('nishiTeachingConnected'), false);
  assert.equal(state.vault, undefined, `vault sequencing: ${state.vaultOps.join(' → ')}`);
  assert.equal(state.vaultOps.at(-1), 'forget', `vault sequencing: ${state.vaultOps.join(' → ')}`);
});

test('A failed login with different owner must leave the already verified A session and cache untouched', async () => {
  const current = remembered();
  const sut = await reset(current, [courseResponse()]);
  await sut.restoreTeaching({});
  assert.equal(state.storage.get('nishiTeachingConnected'), true);
  await assert.rejects(() => sut.loginTeaching({}, OTHER, SECRET, true), /SWITCH_NEEDS_LOGOUT/);
  assert.equal(state.storage.get('nishiTeachingConnected'), true);
  assert.equal(state.storage.get('nishiTeachingIdentity'), current.owner);
  assert.deepEqual(state.vaultOps, []);
  assert.deepEqual(state.scheduleOps, []);
  assert.deepEqual(state.requests, [SCHEDULE]);
});

test('Verified first login removes preview archives, persists own timetable and forbids switched credentials from accessing cached A', async () => {
  const sut = await reset(undefined, [new TeachingReply(200, LOGIN_FORM, '', [SESSION]), new TeachingReply(200, 'index_initMenu'), selectedTermPage(), courseResponse(), new TeachingReply(200, '{"items":[]}')]);
  const result = await sut.loginTeaching({}, ACCOUNT, SECRET, false);
  assert.equal(result.year, 2025);
  assert.equal(state.vault.teachingGeneration, 1);
  assert.deepEqual(state.scheduleOps, ['write:2025:1:teaching']);
  assert.equal(state.vault.account, ACCOUNT);
  assert.equal(state.vault.password, '');
  assert.equal(state.academics.get('a'.repeat(64)).sets[0].syntheticMarker, 'grade-mock');
  assert.equal(state.academics.get('b'.repeat(64)), undefined);
  assert.ok(![...state.storage.values()].some(value => typeof value === 'string' && (value.includes(SECRET) || value.includes('MOCK_A'))));
  assert.equal(state.replies.length, 0);
});

test('A temporary failure reading grades does not roll back a newly verified schedule or save an empty set', async () => {
  const sut = await reset(undefined, [new TeachingReply(200, LOGIN_FORM, '', [SESSION]), new TeachingReply(200, 'index_initMenu'), selectedTermPage(), courseResponse(), new TeachingReply(429, '')]);
  const result = await sut.loginTeaching({}, ACCOUNT, SECRET, true);
  assert.equal(result.semester, 1);
  assert.equal(state.storage.get('nishiTeachingConnected'), true);
  assert.match(JSON.stringify(state.vault), /MOCK_A/);
  assert.equal(state.academics.size, 0);
  assert.equal(state.replies.length, 0);
});

test('Web grades only enter an existing verified owner cache when the same response proves that student', async () => {
  let sut = await reset(undefined);
  assert.equal(await sut.cacheVerifiedWebGrade({}, GRADE, 'a'.repeat(64), ACCOUNT), false);
  sut = await reset(remembered(), [courseResponse()]);
  await sut.restoreTeaching({});
  assert.equal(await sut.cacheVerifiedWebGrade({}, GRADE, 'a'.repeat(64), OTHER), false);
  assert.equal(await sut.cacheVerifiedWebGrade({}, GRADE, 'b'.repeat(64), ACCOUNT), false);
  assert.equal(await sut.cacheVerifiedWebGrade({}, GRADE, 'a'.repeat(64), ''), false);
  assert.equal(state.academics.size, 0);
  assert.equal(await sut.cacheVerifiedWebGrade({}, GRADE, 'a'.repeat(64), ACCOUNT), true);
  assert.deepEqual(state.academics.get('a'.repeat(64)).sets, [GRADE]);
  assert.equal(state.academics.get('b'.repeat(64)), undefined);
});

test('Logout drains a pending verified grade write and removes only the outgoing owner cache', { timeout: 3000 }, async () => {
  const sut = await reset(remembered(), [courseResponse(), new TeachingReply(200, '{"items":[]}')]);
  await sut.restoreTeaching({});
  state.academics.set('b'.repeat(64), { sets: [{ syntheticMarker: 'B grade preserved' }] });
  state.delayAcademic = { started: defer(), release: defer() };
  let readErr;
  const stale = sut.readTeachingAcademic({}, 'grades', { year: 2025, semester: 1 }).catch(error => { readErr = error; });
  await state.delayAcademic.started.promise;
  const exit = sut.signOutTeaching({});
  try { await setImmediate(); } finally { state.delayAcademic.release.resolve(); }
  await Promise.all([stale, exit]);
  assert.equal(readErr?.message, 'SESSION_CHANGED');
  assert.deepEqual(state.academics.get('a'.repeat(64)).sets, []);
  assert.deepEqual(state.academics.get('b'.repeat(64)).sets, [{ syntheticMarker: 'B grade preserved' }]);
  assert.equal(state.vault, undefined);
});

test('A crash midway through cache cleanup leaves a secret-free logout marker; relaunch retries locally', async () => {
  let sut = await reset(remembered());
  state.failScheduleClear = true;
  await assert.rejects(sut.signOutTeaching({}), /SIMULATED_DISK_FAILURE/);
  assert.equal(state.vault.state, 'clearing');
  assert.equal(state.vault.password, '');
  assert.equal(state.vault.jar, '');
  sut = await reset(structuredClone(state.vault));
  await sut.restoreTeaching({});
  assert.equal(state.vault, undefined);
  assert.equal(state.storage.get('nishiTeachingConnected'), false);
  assert.equal(state.storage.get('nishiTeachingIdentity'), '');
  assert.deepEqual(state.requests, []);
  assert.deepEqual(state.scheduleOps, ['clear:teaching']);
});

test('Official Web timetable can be imported anonymously without fabricating a native identity', async () => {
  const sut = await reset();
  const result = await sut.importTeachingWebSchedule({}, JSON.stringify({ kbList: [{ kcmc: '合成网页课程' }] }), 2025, 1);
  assert.equal(result.year, 2025);
  assert.equal(state.storage.get('nishiTeachingConnected'), undefined);
  assert.equal(state.storage.get('nishiTeachingIdentity'), undefined);
  assert.equal(state.vault, undefined);
  assert.deepEqual(state.scheduleOps, ['write:2025:1:teaching']);
  assert.deepEqual(state.requests, []);
});

test('Web timetable import cannot replace native A rows with other or unproven owner data', async () => {
  const sut = await reset(remembered());
  for (const source of [OTHER, '']) {
    const raw = JSON.stringify({ kbList: [{ kcmc: '合成网页课程' }], xsxx: { XH_ID: source } });
    await assert.rejects(sut.importTeachingWebSchedule({}, raw, 2025, 1), /WEB_OWNER_MISMATCH/);
  }
  assert.deepEqual(state.scheduleOps, []);
  const valid = JSON.stringify({ kbList: [{ kcmc: '合成网页本人课表' }], xsxx: { XH_ID: ACCOUNT } });
  const saved = await sut.importTeachingWebSchedule({}, valid, 2025, 1);
  assert.equal(saved.semester, 1);
  assert.deepEqual(state.scheduleOps, ['write:2025:1:teaching']);
});

test('Explicit logout immediately clears displayed owner, remembered hint and personal fields even while storage waits', { timeout: 3000 }, async () => {
  const sut = await reset(remembered(), [courseResponse()]);
  await sut.restoreTeaching({});
  assert.equal(state.storage.get('nishiTeachingConnected'), true);
  assert.equal(state.storage.get('nishiStudentId'), ACCOUNT);
  state.delayScheduleClear = { started: defer(), release: defer() };
  const logout = sut.signOutTeaching({});
  await state.delayScheduleClear.started.promise;
  try {
    assert.equal(state.storage.get('nishiTeachingConnected'), false);
    assert.equal(state.storage.get('nishiTeachingIdentity'), '');
    assert.equal(state.storage.get('nishiStudentId'), '');
    assert.equal(state.storage.get('nishiStudentName'), '');
    assert.equal(state.storage.get('nishiTeachingRemembered'), false);
    assert.equal(state.storage.get('nishiTeachingLogoutPending'), true);
    assert.equal(state.vault.state, 'clearing');
    assert.equal(state.vault.password, '');
  } finally {
    state.delayScheduleClear.release.resolve();
    await logout;
  }
  assert.equal(state.storage.get('nishiTeachingLogoutPending'), false);
  assert.equal(state.vault, undefined);
});

test('Interrupted local logout remains anonymous and avoids new requests until cleanup is retried', async () => {
  const sut = await reset(remembered(), [courseResponse()]);
  await sut.restoreTeaching({});
  state.failScheduleClear = true;
  await assert.rejects(sut.signOutTeaching({}), /SIMULATED_DISK_FAILURE/);
  assert.equal(state.storage.get('nishiTeachingLogoutPending'), true);
  assert.equal(state.storage.get('nishiTeachingIdentity'), '');
  assert.equal(state.storage.get('nishiStudentName'), '');
  await assert.rejects(sut.loginTeaching({}, OTHER, SECRET, false), /LOGOUT_PENDING/);
  await assert.rejects(sut.importTeachingWebSchedule({}, '{"kbList":[]}', 2025, 1), /LOGOUT_PENDING/);
  await assert.rejects(sut.syncTeaching({}), /LOGOUT_PENDING/);
  assert.deepEqual(state.requests, [SCHEDULE]);
  state.failScheduleClear = false;
  await sut.signOutTeaching({});
  assert.equal(state.vault, undefined);
  assert.equal(state.storage.get('nishiTeachingLogoutPending'), false);
});

test('Ordinary server session expiry is not logout and preserves only the previous verified owner cache', async () => {
  const sut = await reset(remembered(), [courseResponse(), new TeachingReply(901, '')]);
  await sut.restoreTeaching({});
  state.academics.set('a'.repeat(64), { sets: [GRADE] });
  await assert.rejects(sut.readTeachingAcademic({}, 'grades', { year: 2025, semester: 1 }), /SESSION_EXPIRED/);
  assert.equal(state.storage.get('nishiTeachingConnected'), false);
  assert.equal(state.storage.get('nishiTeachingIdentity'), 'a'.repeat(64));
  assert.notEqual(state.storage.get('nishiTeachingLogoutPending'), true);
  assert.deepEqual(state.academics.get('a'.repeat(64)).sets, [GRADE]);
  assert.equal(state.academics.get('b'.repeat(64)), undefined);
  assert.equal(state.vault.jar, '');
});
