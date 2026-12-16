import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

// Uses production SchoolHttps with an entirely fake RCP SDK. No socket, school or account access.
const folder = new URL('../../entry/src/main/ets/features/teaching/', import.meta.url);
const native = new URL('TeachingNative.ets', folder).href;
const protocol = new URL('TeachingProtocol.ts', folder).href;
const { LOGIN, KEY, MENU, ORIGIN, SCHEDULE, SCHEDULE_GRKB, SCHEDULE_PAGE, SCHEDULE_INDEX, TeachingRequest,
  teachingDiagnosticHelp, rcpTeachingFailure, webTeachingFailure, httpTeachingFailure } = await import(protocol);
const NOW = 1765760000000;
const REDACTION = 'DO_NOT_SHOW_ACCOUNT_OR_COOKIE_OR_BODY_83792';
let state;

class Request {
  constructor(...values) { this.values = values; }
}

globalThis.nishiNetworkMocks = {
  '@kit.ArkTS': { util: {} },
  '@kit.AssetStoreKit': { asset: {} },
  '@kit.BasicServicesKit': { BusinessError: undefined },
  '@kit.CryptoArchitectureKit': { cryptoFramework: {} },
  '@kit.RemoteCommunicationKit': { rcp: { Request, createSession(settings) {
    state.policies.push(settings);
    if (state.initFailure) throw state.initFailure;
    return {
      async fetch(request) {
        state.requests.push(request.values);
        if (state.fetchFailure) throw state.fetchFailure;
        return state.response;
      },
      close() {
        state.closes++;
        if (state.closeFailure) throw state.closeFailure;
      }
    };
  } } },
};

registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === native && specifier === './TeachingProtocol') {
      return { url: protocol + '?native-mock-types', shortCircuit: true };
    }
    if (context.parentURL === native && Object.hasOwn(globalThis.nishiNetworkMocks, specifier)) {
      return { url: 'nishi-network:' + specifier, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith('nishi-network:')) {
      const name = url.slice('nishi-network:'.length);
      return { shortCircuit: true, format: 'module', source:
        'export const { ' + Object.keys(globalThis.nishiNetworkMocks[name]).join(', ') +
        ' } = globalThis.nishiNetworkMocks[' + JSON.stringify(name) + ']' };
    }
    if (url === native || url === protocol + '?native-mock-types') {
      const text = readFileSync(new URL(url), 'utf8');
      const erased = Array.from(text.matchAll(/^export (?:interface|type) (\w+)\b/gm), m => 'export const ' + m[1] + ' = undefined');
      return { shortCircuit: true, format: 'module', source: [stripTypeScriptTypes(text), ...erased].join('\n') };
    }
    return next(url, context);
  }
});

const { SchoolHttps } = await import(native);
const transport = new SchoolHttps();
function reset(overrides = {}) {
  state = { policies: [], requests: [], closes: 0, response: {
    statusCode: 200, headers: {}, body: new ArrayBuffer(2), toString: () => '{}'
  }, ...overrides };
}

test('Original navigation GET and sign-in POST are HTML; only key and read API use AJAX; TLS stays system-validated', async () => {
  const inputs = [
    new TeachingRequest(LOGIN, 'GET'),
    new TeachingRequest(KEY + '?time=' + NOW, 'GET', '', LOGIN),
    new TeachingRequest(LOGIN + '?time=' + NOW, 'POST', 's=mock&t=only', LOGIN),
    new TeachingRequest(MENU, 'GET', '', LOGIN),
    new TeachingRequest(SCHEDULE, 'POST', 'xnm=2025&xqm=3', SCHEDULE_PAGE),
    new TeachingRequest(SCHEDULE_GRKB, 'POST', 'xnm=2025&xqm=3&kzlx=ck&xsdm=&kclbdm=&kclxdm=', SCHEDULE_INDEX),
    new TeachingRequest(SCHEDULE_INDEX, 'GET', '', MENU)
  ];
  reset();
  for (const request of inputs) await transport.send(request);
  assert.deepEqual(state.requests.map(values => values[2]['X-Requested-With'] ?? ''), [
    '', 'XMLHttpRequest', '', '', 'XMLHttpRequest', 'XMLHttpRequest', ''
  ]);
  assert.equal(state.requests[5][2].referer, ORIGIN + SCHEDULE_INDEX);
  assert.equal(state.requests[5][3], 'xnm=2025&xqm=3&kzlx=ck&xsdm=&kclbdm=&kclxdm=');
  assert.match(state.requests[0][2].accept, /^text\/html/);
  assert.match(state.requests[1][2].accept, /^application\/json/);
  assert.equal(state.requests[2][2]['content-type'], 'application/x-www-form-urlencoded');
  assert.equal(state.requests[2][2].referer, ORIGIN + LOGIN);
  assert.equal(state.requests[2][3], 's=mock&t=only');
  assert.equal(state.closes, inputs.length);
  assert.ok(state.requests.every(values => values[0].startsWith(ORIGIN + '/jwglxt/')));
  for (const { requestConfiguration: policy } of state.policies) {
    assert.equal(policy.transfer.autoRedirect, false);
    assert.deepEqual(policy.transfer.timeout, { connectMs: 15000, transferMs: 25000 });
    assert.equal(policy.security.remoteValidation, 'system');
    assert.equal(policy.tracing, undefined);
  }
});

test('RCP diagnostics read only the whitelisted number even from a non-Error rejection; close cannot mask it', async () => {
  for (const [numeric, category, text] of [
    [1007900006, 'DNS', /无法解析/], [1007900007, 'CONNECT', /无法与学校服务器/],
    [1007900028, 'TIMEOUT', /超时/], [1007900060, 'TLS', /安全连接验证未通过/],
    [201, 'PERMISSION', /联网权限/], [1007900997, 'SDK', /系统网络组件/]
  ]) {
    reset({ fetchFailure: { code: numeric, message: REDACTION }, closeFailure: new Error(REDACTION) });
    const safe = 'NISHI-PAGE-' + category + '-' + numeric;
    await assert.rejects(transport.send(new TeachingRequest(LOGIN, 'GET')), failure => {
      assert.equal(failure.message, safe);
      assert.match(teachingDiagnosticHelp(failure.message), text);
      assert.ok(!teachingDiagnosticHelp(failure.message).includes(REDACTION));
      return true;
    });
    assert.equal(state.requests.length, 1);
    assert.equal(state.closes, 1);
  }
});

test('RCP initialization failure is classified separately, unknown numbers/messages never surface', async () => {
  reset({ initFailure: { code: 1007900994, message: REDACTION } });
  await assert.rejects(transport.send(new TeachingRequest(LOGIN, 'GET')), /NISHI-CLIENT-SDK-1007900994$/);
  assert.equal(state.requests.length, 0);
  assert.equal(state.closes, 0);
  reset({ fetchFailure: { code: 44444444, message: REDACTION } });
  await assert.rejects(transport.send(new TeachingRequest(LOGIN, 'GET')), /NISHI-PAGE-TRANSPORT$/);
  assert.equal(rcpTeachingFailure(REDACTION, 44444444), 'NISHI-CLIENT-TRANSPORT');
  assert.equal(teachingDiagnosticHelp('NISHI-PAGE-DNS-1007900006-' + REDACTION), '');
  assert.equal(teachingDiagnosticHelp('NISHI-PAGE-DNS-1234567890'), '');
});

test('Singleton Location header array is readable but duplicate keys/items remain ambiguous; close errors never replace success', async () => {
  reset({ closeFailure: new Error(REDACTION), response: {
    statusCode: 302, headers: { location: [MENU] }, toString: () => null
  } });
  assert.equal((await transport.send(new TeachingRequest(LOGIN, 'GET'))).location, MENU);
  for (const headers of [{ location: [MENU, MENU] }, { location: MENU, Location: MENU }]) {
    reset({ response: { statusCode: 302, headers, toString: () => null } });
    assert.equal((await transport.send(new TeachingRequest(LOGIN, 'GET'))).location, '');
  }
});

test('RCP effectiveUrl is a fallback only for a known post-login home when no Location was supplied', async () => {
  const target = ORIGIN + MENU + ';jsessionid=SYNTHETIC?gnmkdm=index';
  const login = new TeachingRequest(LOGIN + '?time=' + NOW, 'POST', 's=mock', LOGIN);
  for (const [request, statusCode, headers, effective, expected] of [
    [login, 302, {}, target, target],
    [login, 302, {}, ORIGIN + LOGIN, ''],
    [login, 302, {}, 'https://example.invalid' + MENU, ''],
    [login, 302, { Location: [MENU, MENU] }, target, ''],
    [login, 302, { location: '', Location: MENU }, target, ''],
    [login, 302, { Location: 'not-approved' }, target, 'not-approved'],
    [login, 307, {}, target, ''],
    [new TeachingRequest(LOGIN, 'GET'), 302, {}, target, '']
  ]) {
    reset({ response: { statusCode, headers, effectiveUrl: new URL(effective), toString: () => null } });
    assert.equal((await transport.send(request)).location, expected);
    assert.equal(state.requests.length, 1);
    assert.equal(state.closes, 1);
  }
});

test('Unreadable successful response and oversized body are stage errors, not networking/secret-bearing responses', async () => {
  for (const [size, code] of [[1, 'RESPONSE'], [900000, 'SIZE']]) {
    reset({ response: { statusCode: 200, headers: {}, body: new ArrayBuffer(size), toString: () => null } });
    await assert.rejects(transport.send(new TeachingRequest(KEY + '?time=' + NOW, 'GET', '', LOGIN)),
      new RegExp('NISHI-KEY-' + code + '$'));
  }
});

test('ArkWeb numeric and HTTP categories distinguish DNS, TLS, 403, 503, and reject unknown codes', () => {
  assert.match(teachingDiagnosticHelp(webTeachingFailure(-105)), /无法解析.*-105/);
  assert.match(teachingDiagnosticHelp(webTeachingFailure(-202)), /安全连接验证未通过/);
  assert.match(teachingDiagnosticHelp(httpTeachingFailure('WEB', 403)), /未允许.*403/);
  assert.match(teachingDiagnosticHelp(httpTeachingFailure('PAGE', 503)), /服务器暂时不可用.*503/);
  assert.equal(webTeachingFailure(-83792), 'NISHI-WEB-TRANSPORT');
  assert.equal(teachingDiagnosticHelp(REDACTION), '');
});
