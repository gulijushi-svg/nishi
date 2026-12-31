import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createAppServer } from '../../pwa/server/index.mjs'
import { SfServerClient } from '../../pwa/server/sf.mjs'
import { PddServerClient } from '../../pwa/server/pdd.mjs'

// All upstream network traffic is faked in-process. Zero real SMS, zero real accounts.
function jsonRes(body, { status = 200, setCookies = [] } = {}) {
  const text = JSON.stringify(body)
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: k => (k.toLowerCase() === 'content-type' ? 'application/json' : k.toLowerCase() === 'set-cookie' ? setCookies[0] || null : null),
      getSetCookie: () => setCookies,
    },
    text: async () => text,
    json: async () => JSON.parse(text),
  }
}

function makeCookieJarFetch() {
  const calls = []
  const state = {
    qrMode: 'wait',
    mintFail: false,
    sfPhones: ['13800138000'],
    mimpWaybillStatus: 200,
    yjyBindStatus: 200,
    yjySearchMode: 'ok',
    yjyCredentialMode: 'acs',
  }
  const fetchImpl = async (url, init = {}) => {
    const u = String(url)
    const body = init.body ? JSON.parse(init.body) : {}
    calls.push({ url: u, method: init.method || 'GET', body, headers: init.headers || {} })

    // ---- SF MIMP ----
    if (u.includes('sf-express.com')) {
      if (u.includes('/sendValidCode')) {
        assert.ok(state.sfPhones.includes(body.sendMobile))
        assert.equal(body.captcha_args.lot_number, 'lot-1')
        return jsonRes({ success: true })
      }
      if (u.includes('/loginByMobile')) {
        assert.ok(state.sfPhones.includes(body.mobile))
        const sid = body.mobile === '13800138000' ? 'mimp_sess_secret_99' : `mimp_sess_${body.mobile.slice(-4)}`
        return jsonRes({ success: true }, { setCookies: [`JSESSIONID=${sid}; Path=/; HttpOnly`] })
      }
      if (u.includes('createIdentityCode')) {
        if (state.mintFail) {
          return jsonRes({ success: false, errorCode: '500', errorMessage: '服务繁忙' }, { status: 502 })
        }
        return jsonRes({ success: true, obj: '1700000099ACS0000001234' })
      }
      if (u.includes('queryStudentWaittingWaybill')) {
        if (state.mimpWaybillStatus !== 200) {
          return jsonRes({ errorCode: String(state.mimpWaybillStatus), errorMessage: '登录失效' }, { status: state.mimpWaybillStatus })
        }
        return jsonRes({
          success: true,
          obj: [{ storeName: '顺丰校园驿站', pickUpCode: 'SF-88', address: '东区食堂旁' }],
        })
      }
      return jsonRes({ success: false, errorMessage: '未知接口' })
    }

    // ---- SF YJY (驿收发) ----
    if (u.includes('ant.yshoufa.com')) {
      if (u.includes('/e-uc/user/v2/loginUserInfo')) {
        if (state.yjyBindStatus !== 200) {
          return jsonRes({ success: false, code: '500', msg: '服务异常' }, { status: state.yjyBindStatus })
        }
        return jsonRes({ success: true, code: '200', data: { userId: 'yjy-u-1' } })
      }
      if (u.includes('/e-mini/mini/searchWaybill')) {
        if (state.yjySearchMode === '401') {
          return jsonRes({ success: false, code: '401', msg: '未登录' }, { status: 401 })
        }
        return jsonRes({
          success: true,
          code: '200',
          data: {
            pages: 1,
            records: [{ billCode: 'SFYJY1001', stationId: 'st-1', stationName: '驿收发驿站', pickupCode: 'A-101', inTime: '2026-12-28 10:00:00' }],
          },
        })
      }
      if (u.includes('/e-mini/mini/credentialPerson')) {
        if (state.yjyCredentialMode === '401') {
          return jsonRes({ success: false, code: 'e-mini_200_B_101', msg: '登录过期' }, { status: 401 })
        }
        if (state.yjyCredentialMode === 'empty') {
          return jsonRes({ success: true, code: '200', data: '' })
        }
        if (state.yjyCredentialMode === 'raw') {
          return jsonRes({ success: true, code: '200', data: 'YJYRAW998877' })
        }
        return jsonRes({ success: true, code: '200', data: '1234567890ACS9876543210' })
      }
    }

    // ---- PDD ----
    if (u.includes('pinduoduo.com') || u.includes('yangkeduo.com')) {
      if (u.includes('query_qr_code')) {
        assert.ok(init.headers['anti-content'])
        return jsonRes({ secret_key: 'pdd_secret_key_001', data: 'https://mobile.yangkeduo.com/down_scan.html?secret_key=pdd_secret_key_001' })
      }
      if (u.includes('check_qr_code')) {
        assert.equal(body.secret_key, 'pdd_secret_key_001')
        if (state.qrMode === 'wait') return jsonRes({ error_code: 60022, error_msg: '扫码无更新' })
        return jsonRes({ error_code: 0, ticket: 'pdd_ticket_abc' })
      }
      if (u.includes('auth/ticket')) {
        assert.equal(body.ticket, 'pdd_ticket_abc')
        return jsonRes({ error_code: 0 }, {
          setCookies: [
            'PDDAccessToken=pdd_tok_live_777; Path=/; HttpOnly',
            'pdd_user_id=555123; Path=/',
            'pdd_user_uin=uin_444; Path=/',
          ],
        })
      }
      if (u.includes('/api/express_trackbox/express/tracking/search')) {
        return jsonRes({ error_code: 0, result: [] })
      }
      if (u.includes('/api/express_trackbox/list')) {
        return jsonRes({
          error_code: 0,
          result: {
            track_info_list: [{
              tracking_number: 'YT999888777',
              shipping_id: '1',
              shipping_name: '圆通速递',
              pick_code: 'PDD-32',
              status_type: 40,
              track_desc: '包裹已到达东区多多驿站，取件码 PDD-32',
              operation_time: '2026-12-27 10:00:00',
            }],
          },
        })
      }
      if (u.includes('/api/express_trackbox/station/package')) {
        return jsonRes({ error_code: 0, result: { combine_list: [] } })
      }
      if (u.includes('generate_identification_code')) {
        assert.equal(body.entry_source, 'DD')
        return jsonRes({ error_code: 0, result: { identification_code: 'PDD1234567890', expire_mills: 600000 } })
      }
      return jsonRes({ error_code: 0, result: {} })
    }

    if (u.includes('/api/server/_stm')) return jsonRes({ server_time: String(Date.now()) })
    throw new Error('Unexpected upstream network call: ' + u)
  }
  return { fetchImpl, calls, state }
}

function clients(fetchImpl) {
  const sfClient = new SfServerClient(fetchImpl, { yjyMinIntervalMs: 0 })
  const pddClient = new PddServerClient(fetchImpl, {
    anti: { generate: async () => '0aq_test_anti_content_mock' },
    pageDelayMs: 0,
    sourceDelayMs: 0,
    minGapMs: 0,
  })
  return { sfClient, pddClient }
}

async function withServer(t, fn, {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nishi-pickup-routes-')), fetchImpl, state, sfClient, pddClient,
} = {}) {
  const c = clients(fetchImpl)
  const server = createAppServer({
    fetchImpl,
    sfClient: sfClient || c.sfClient,
    pddClient: pddClient || c.pddClient,
    dataDir,
    adminToken: 'test-admin-token-123',
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${server.address().port}`
  let cookie = ''
  const call = async (path, body, method) => {
    const httpMethod = method || (body === undefined ? 'GET' : 'POST')
    const hasBody = body !== undefined || httpMethod === 'POST'
    const res = await fetch(base + path, {
      method: httpMethod,
      headers: {
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : hasBody ? '{}' : undefined,
    })
    const sc = res.headers.get('set-cookie')
    if (sc) cookie = sc.split(';')[0]
    const json = await res.json()
    return { status: res.status, json }
  }
  try {
    await fn({ base, call, getCookie: () => cookie, server, dataDir })
  } finally {
    await new Promise(r => server.close(r))
    server.store.flush()
  }
  void state
  return dataDir
}

test('SF & PDD routes: anonymous 401, SF login/packages/identity/logout, PDD QR flow/packages/identity/logout', async t => {
  const { fetchImpl, calls, state } = makeCookieJarFetch()
  const dataDir = await withServer(t, async ({ call }) => {
    assert.equal((await call('/api/pickup/sf/packages')).status, 401)
    assert.equal((await call('/api/pickup/pdd/packages')).status, 401)
    assert.equal((await call('/api/pickup/pdd/identity', undefined, 'GET')).status, 401)

    // SF flow (MIMP captcha -> SMS -> login)
    const sms = await call('/api/pickup/sf/sms', {
      phone: '13800138000',
      captcha: { lot_number: 'lot-1', captcha_output: 'co-1', pass_token: 'pt-1', gen_time: '1234567890' },
    })
    assert.equal(sms.status, 200)

    const login = await call('/api/pickup/sf/login', { phone: '13800138000', code: '4821' })
    assert.equal(login.status, 200)
    assert.equal(login.json.accounts.pickup.sf.connected, true)
    assert.equal(login.json.staticSeg, '0000001234')

    const pkgs = await call('/api/pickup/sf/packages', undefined, 'GET')
    assert.equal(pkgs.status, 200)
    assert.ok(pkgs.json.items.some(p => p.source === 'sf' && p.code === 'SF-88'))

    const pddStart = await call('/api/pickup/pdd/qr/start', {})
    assert.equal(pddStart.status, 200)
    assert.ok(pddStart.json.qrContent.startsWith('https://mobile.yangkeduo.com/'))
    // qrContent URL itself carries the QR secret for the scanning app, but pendingQr internals
    // (ticket / verify_auth_token / internal object) must never be serialized separately.
    assert.equal(pddStart.json.pendingQr, undefined)
    assert.equal(pddStart.json.secretKey, undefined)
    assert.equal(pddStart.json.ticket, undefined)

    const poll1 = await call('/api/pickup/pdd/qr/poll', {})
    assert.equal(poll1.json.status, 'waiting')

    state.qrMode = 'done'
    const poll2 = await call('/api/pickup/pdd/qr/poll', {})
    assert.equal(poll2.status, 200)
    assert.equal(poll2.json.status, 'connected')
    assert.equal(poll2.json.accounts.pickup.pdd.connected, true)
    assert.ok(!JSON.stringify(poll2.json).includes('pdd_tok_live_777'), 'PDDAccessToken must never reach frontend')

    const pddPkgs = await call('/api/pickup/pdd/packages', undefined, 'GET')
    assert.equal(pddPkgs.status, 200)
    assert.ok(pddPkgs.json.items.some(p => p.source === 'pdd' && p.trackingNo === 'YT999888777'))

    const pddId = await call('/api/pickup/pdd/identity', undefined, 'GET')
    assert.equal(pddId.status, 200)
    assert.equal(pddId.json.identity.content, 'PDD1234567890')
    assert.equal(pddId.json.identity.type, 'barcode')

    // Logout PDD only -> PDD 401, SF still connected
    const pddOut = await call('/api/pickup/pdd/logout', {})
    assert.equal(pddOut.json.accounts.pickup.pdd.connected, false)
    assert.equal(pddOut.json.accounts.pickup.sf.connected, true)
    assert.equal((await call('/api/pickup/pdd/packages', undefined, 'GET')).status, 401)

    const sfOut = await call('/api/pickup/sf/logout', {})
    assert.equal(sfOut.json.accounts.pickup.sf.connected, false)
  }, { fetchImpl })
  fs.rmSync(dataDir, { recursive: true, force: true })
  assert.ok(calls.some(c => c.url.includes('loginByMobile')))
})

test('SF MIMP session and PDD credentials persist encrypted across restart without pendingQr', async () => {
  const { fetchImpl, state } = makeCookieJarFetch()
  state.qrMode = 'done'
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nishi-pickup-persist-'))

  // Boot #1: connect SF + PDD, then start a fresh pending QR so pendingQr exists in memory at flush time.
  const server1 = createAppServer({ fetchImpl, ...clients(fetchImpl), dataDir, adminToken: 'test-admin-token-123' })
  await new Promise(r => server1.listen(0, '127.0.0.1', r))
  const base1 = `http://127.0.0.1:${server1.address().port}`
  let cookie1 = ''
  const post1 = async (p, b = {}) => {
    const r = await fetch(base1 + p, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(cookie1 ? { Cookie: cookie1 } : {}) },
      body: JSON.stringify(b),
    })
    const sc = r.headers.get('set-cookie')
    if (sc) cookie1 = sc.split(';')[0]
    return r.json()
  }
  try {
    await post1('/api/pickup/sf/login', { phone: '13800138000', code: '4821' })
    await post1('/api/pickup/pdd/qr/start')
    await post1('/api/pickup/pdd/qr/poll')
    await post1('/api/pickup/pdd/qr/start')
    server1.store.flush()
  } finally {
    await new Promise(r => server1.close(r))
  }

  const encRaw = fs.readFileSync(path.join(dataDir, 'sessions.enc'), 'utf8')
  assert.ok(!encRaw.includes('mimp_sess_secret_99'), 'sessions.enc must be AES-GCM encrypted, not plaintext')
  assert.ok(!encRaw.includes('pdd_tok_live_777'))
  assert.ok(!fs.existsSync(path.join(dataDir, 'pendingQr.json')))

  // Boot #2 with fresh server instance: cookies reloaded from disk, pendingQr dropped.
  const server2 = createAppServer({ fetchImpl, ...clients(fetchImpl), dataDir, adminToken: 'test-admin-token-123' })
  await new Promise(r => server2.listen(0, '127.0.0.1', r))
  const base2 = `http://127.0.0.1:${server2.address().port}`
  try {
    const boot = await fetch(base2 + '/api/bootstrap', { headers: { Cookie: cookie1 } }).then(r => r.json())
    assert.equal(boot.accounts.pickup.sf.connected, true)
    assert.equal(boot.accounts.pickup.pdd.connected, true)

    const sfPkgs = await fetch(base2 + '/api/pickup/sf/packages', { headers: { Cookie: cookie1 } }).then(r => r.json())
    assert.ok(sfPkgs.items.length >= 1, 'MIMP cookie still works after restart')

    // Pending QR poll after restart returns expired (or starts fresh) rather than crashing.
    const poll = await fetch(base2 + '/api/pickup/pdd/qr/poll', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie1 }, body: '{}',
    }).then(r => r.json())
    assert.equal(poll.status, 'expired')

    const pddPkgs = await fetch(base2 + '/api/pickup/pdd/packages', { headers: { Cookie: cookie1 } }).then(r => r.json())
    assert.ok(pddPkgs.items.length >= 1, 'PDD cred cookie survives restart and authorizes packages')
  } finally {
    await new Promise(r => server2.close(r))
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})

test('SF session-expiry upstream 401 clears only MIMP cookie; PDD 40001 clears cred', async () => {
  const { fetchImpl } = makeCookieJarFetch()
  const customFetch = async (url, init) => {
    const u = String(url)
    if (u.includes('queryStudentWaittingWaybill')) {
      return { ok: false, status: 401, headers: { get: () => null, getSetCookie: () => [] }, text: async () => '{"errorCode":"401"}' }
    }
    if (u.includes('/api/express_trackbox/list') || u.includes('/api/express_trackbox/station/package')) {
      return jsonRes({ error_code: 40001, error_msg: 'not logged in' }, { status: 424 })
    }
    return fetchImpl(url, init)
  }
  await withServer(null, async ({ call }) => {
    await call('/api/pickup/sf/login', { phone: '13800138000', code: '4821' })
    await call('/api/pickup/pdd/qr/start', {})
    await call('/api/pickup/pdd/qr/poll', {})

    const sfFail = await call('/api/pickup/sf/packages', undefined, 'GET')
    assert.equal(sfFail.status, 401)
    const boot1 = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot1.json.accounts.pickup.sf.connected, false, 'expired MIMP session marked disconnected')

    const pddFail = await call('/api/pickup/pdd/packages', undefined, 'GET')
    assert.equal(pddFail.status, 401)
    const boot2 = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot2.json.accounts.pickup.pdd.connected, false, '40001 marks PDD disconnected')
  }, { fetchImpl: customFetch })
})

test('SF re-login with failed identity mint returns staticSeg:null and does not keep previous account segment', async () => {
  const { fetchImpl, state } = makeCookieJarFetch()
  state.sfPhones = ['13800138000', '13900139000']
  const dataDir = await withServer(null, async ({ call, server }) => {
    const first = await call('/api/pickup/sf/login', { phone: '13800138000', code: '4821' })
    assert.equal(first.status, 200)
    assert.equal(first.json.staticSeg, '0000001234')
    assert.equal(first.json.accounts.pickup.sf.phone, '13800138000')

    state.mintFail = true
    const second = await call('/api/pickup/sf/login', { phone: '13900139000', code: '5739' })
    assert.equal(second.status, 200)
    assert.equal(second.json.staticSeg, null, 'must not fall back to previous session staticSeg')
    assert.equal(second.json.accounts.pickup.sf.phone, '13900139000')
    assert.equal(second.json.accounts.pickup.sf.connected, true)

    server.store.flush()
    const savedSf = [...server.store.sessions.values()].map(s => s.pickup?.sf).find(sf => sf?.phone === '13900139000')
    assert.ok(savedSf, 'session persisted')
    assert.notEqual(savedSf.staticSeg, '0000001234')
    assert.equal(savedSf.staticSeg, undefined)
  }, { fetchImpl })
  fs.rmSync(dataDir, { recursive: true, force: true })
})

test('SF 401 handler clears only failing YJY token on YJY 401, keeps MIMP cookie, and returns accounts summary', async () => {
  const { fetchImpl, state } = makeCookieJarFetch()
  const yjyToken = 'yjy-test-token-secret-123'
  await withServer(null, async ({ call }) => {
    await call('/api/pickup/sf/login', { phone: '13800138000', code: '4821' })
    const bind = await call('/api/pickup/sf/yjy', { token: yjyToken })
    assert.equal(bind.status, 200)
    assert.equal(bind.json.accounts.pickup.sf.hasYjy, true)
    assert.equal(bind.json.accounts.pickup.sf.hasMimp, true)

    state.yjySearchMode = '401'
    const res = await call('/api/pickup/sf/search', { trackingNo: 'SF123456789' })
    assert.equal(res.status, 401)
    assert.ok(res.json.accounts, '401 response carries authoritative accounts summary')
    assert.equal(res.json.accounts.pickup.sf.connected, true, 'MIMP still connected')
    assert.equal(res.json.accounts.pickup.sf.hasYjy, false, 'expired YJY token cleared')
    assert.equal(res.json.accounts.pickup.sf.hasMimp, true, 'MIMP cookie kept')
    assert.equal(res.json.accounts.pickup.sf.phone, '13800138000')
    assert.ok(!JSON.stringify(res.json).includes(yjyToken), '401 payload must not leak tokens')
    assert.ok(!JSON.stringify(res.json).includes('mimp_sess_secret_99'), '401 payload must not leak cookies')

    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.pickup.sf.connected, true)
    assert.equal(boot.json.accounts.pickup.sf.hasYjy, false)
    assert.equal(boot.json.accounts.pickup.sf.hasMimp, true)
  }, { fetchImpl })

  // /detail YJY 401 must also clear only yjyToken.
  const third = makeCookieJarFetch()
  await withServer(null, async ({ call }) => {
    await call('/api/pickup/sf/login', { phone: '13800138000', code: '4821' })
    await call('/api/pickup/sf/yjy', { token: yjyToken })
    const detail = await call('/api/pickup/sf/detail', { trackingNo: 'SF123456789' })
    assert.equal(detail.status, 401)
    assert.equal(detail.json.accounts.pickup.sf.connected, true)
    assert.equal(detail.json.accounts.pickup.sf.hasYjy, false)
    assert.equal(detail.json.accounts.pickup.sf.hasMimp, true)
  }, { fetchImpl: (u, init) => {
    if (String(u).includes('/e-order/order/mini/route/detail')) {
      return Promise.resolve(jsonRes({ success: false }, { status: 401 }))
    }
    return third.fetchImpl(u, init)
  } })
})

test('SF YJY-only identity returns 200 barcode from credentialPerson, keeps session on parse error, clears yjyToken on YJY 401', async () => {
  const { fetchImpl, state } = makeCookieJarFetch()
  const yjyToken = 'yjy-only-token-secret-456'
  await withServer(null, async ({ call }) => {
    const anon = await call('/api/pickup/sf/identity', {})
    assert.equal(anon.status, 401)
    assert.equal(anon.json.error, '请先登录顺丰账号')
    assert.equal((await call('/api/bootstrap', undefined, 'GET')).json.accounts.pickup.sf.connected, false)

    const bind = await call('/api/pickup/sf/yjy', { token: yjyToken })
    assert.equal(bind.status, 200)
    assert.equal(bind.json.accounts.pickup.sf.connected, true)
    assert.equal(bind.json.accounts.pickup.sf.hasYjy, true)

    const id1 = await call('/api/pickup/sf/identity', {})
    assert.equal(id1.status, 200)
    assert.equal(id1.json.ok, true)
    assert.equal(id1.json.content, '1234567890ACS9876543210')
    assert.equal(id1.json.identityCode, '1234567890ACS9876543210')
    assert.equal(id1.json.staticSeg, '9876543210')
    assert.equal(id1.json.type, 'barcode')
    assert.equal(id1.json.mimpOnline, false)

    state.yjyCredentialMode = 'raw'
    const idRaw = await call('/api/pickup/sf/identity', {})
    assert.equal(idRaw.status, 200)
    assert.equal(idRaw.json.content, 'YJYRAW998877')
    assert.equal(idRaw.json.identityCode, 'YJYRAW998877')
    assert.equal(idRaw.json.type, 'barcode')
    assert.equal(idRaw.json.staticSeg, undefined)

    // Non-session upstream failure (empty data -> PARSE_FAILED 502) must NOT clear yjyToken or return 401
    state.yjyCredentialMode = 'empty'
    const idParseErr = await call('/api/pickup/sf/identity', {})
    assert.equal(idParseErr.status, 502)
    const bootAfterParse = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(bootAfterParse.json.accounts.pickup.sf.connected, true)
    assert.equal(bootAfterParse.json.accounts.pickup.sf.hasYjy, true)

    // Genuine YJY auth expiry clears only yjyToken and returns accounts summary
    state.yjyCredentialMode = '401'
    const idExpired = await call('/api/pickup/sf/identity', {})
    assert.equal(idExpired.status, 401)
    assert.equal(idExpired.json.accounts.pickup.sf.connected, false)
    assert.equal(Boolean(idExpired.json.accounts.pickup.sf.hasYjy), false)
  }, { fetchImpl })
})

test('SF cached staticSeg branch (no MIMP cookie) still returns 200 without calling YJY', async () => {
  const { fetchImpl, state } = makeCookieJarFetch()
  await withServer(null, async ({ call }) => {
    const login = await call('/api/pickup/sf/login', { phone: '13800138000', code: '4821' })
    assert.equal(login.json.staticSeg, '0000001234')

    // Expire MIMP cookie -> staticSeg stays cached on session
    state.mimpWaybillStatus = 401
    const pkgs = await call('/api/pickup/sf/packages', undefined, 'GET')
    assert.equal(pkgs.status, 401)
    assert.equal(pkgs.json.accounts.pickup.sf.connected, false)
    assert.equal(pkgs.json.accounts.pickup.sf.hasMimp, undefined)

    const id = await call('/api/pickup/sf/identity', {})
    assert.equal(id.status, 200)
    assert.equal(id.json.staticSeg, '0000001234')
    assert.equal(id.json.mimpOnline, false)
  }, { fetchImpl })
})

test('SF fetchPackages source isolation: MIMP 401 with valid YJY returns 200 YJY items and keeps session connected', async () => {
  const { fetchImpl, state } = makeCookieJarFetch()
  await withServer(null, async ({ call }) => {
    await call('/api/pickup/sf/login', { phone: '13800138000', code: '4821' })
    await call('/api/pickup/sf/yjy', { token: 'yjy-valid-token-789' })

    state.mimpWaybillStatus = 401
    const pkgs = await call('/api/pickup/sf/packages', undefined, 'GET')
    assert.equal(pkgs.status, 200)
    assert.ok(pkgs.json.items.some(p => p.trackingNo === 'SFYJY1001'), 'YJY items returned despite MIMP 401')
    assert.equal(pkgs.json.items.some(p => p.code === 'SF-88'), false)

    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.pickup.sf.connected, true)
    assert.equal(boot.json.accounts.pickup.sf.hasYjy, true)
    assert.equal(boot.json.accounts.pickup.sf.hasMimp, false, 'failed MIMP credential cleared while YJY kept')
  }, { fetchImpl })
})

test('SF re-binding YJY on transient 502 does not wipe existing yjyToken or return 401', async () => {
  const { fetchImpl, state } = makeCookieJarFetch()
  await withServer(null, async ({ call }) => {
    await call('/api/pickup/sf/yjy', { token: 'yjy-existing-token-999' })
    state.yjyBindStatus = 503
    const res = await call('/api/pickup/sf/yjy', { token: 'yjy-new-token-000' })
    assert.notEqual(res.status, 401)
    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.pickup.sf.connected, true)
    assert.equal(boot.json.accounts.pickup.sf.hasYjy, true)
  }, { fetchImpl })
})

test('PDD /verify/sms non-connected branch forwards verifyKind/officialUrl/message/status', async () => {
  const { fetchImpl } = makeCookieJarFetch()
  const officialUrl = 'https://mobile.yangkeduo.com/psnl_verification.html?VerifyAuthToken=NEW_VAT&from=qr_code_login'
  const pddClient = {
    submitVerifySms: async (_st, code) => {
      if (code === '111111') {
        return { status: 'verify', verifyKind: 'official', officialUrl, message: '请完成滑块验证' }
      }
      if (code === '222222') {
        return { status: 'verify', verifyKind: 'text', message: '请继续完成短信验证' }
      }
      return { connected: false, message: '验证未通过' }
    },
  }
  await withServer(null, async ({ call }) => {
    const off = await call('/api/pickup/pdd/verify/sms', { code: '111111' })
    assert.equal(off.status, 200)
    assert.deepEqual(off.json, {
      ok: true, connected: false, status: 'verify', verifyKind: 'official', officialUrl, message: '请完成滑块验证',
    })

    const txt = await call('/api/pickup/pdd/verify/sms', { code: '222222' })
    assert.equal(txt.status, 200)
    assert.equal(txt.json.connected, false)
    assert.equal(txt.json.verifyKind, 'text')
    assert.equal(txt.json.message, '请继续完成短信验证')

    const plain = await call('/api/pickup/pdd/verify/sms', { code: '333333' })
    assert.equal(plain.status, 200)
    assert.equal(plain.json.ok, true)
    assert.equal(plain.json.connected, false)
  }, { fetchImpl, pddClient })
})

test('every pickup 401 (early guards and upstream 401) carries accounts; water 401 carries accounts', async () => {
  const { fetchImpl, state } = makeCookieJarFetch()
  await withServer(null, async ({ call }) => {
    const earlySf = await call('/api/pickup/sf/packages', undefined, 'GET')
    assert.equal(earlySf.status, 401)
    assert.equal(earlySf.json.accounts.pickup.sf.connected, false)
    assert.equal(earlySf.json.accounts.water.connected, false)

    assert.equal((await call('/api/pickup/sf/search', { trackingNo: 'SF123456789' })).json.accounts.pickup.sf.connected, false)
    assert.equal((await call('/api/pickup/sf/detail', { trackingNo: 'SF123456789' })).json.accounts.pickup.sf.connected, false)
    assert.equal((await call('/api/pickup/sf/identity', {})).json.accounts.pickup.sf.connected, false)
    assert.equal((await call('/api/pickup/pdd/packages', undefined, 'GET')).json.accounts.pickup.pdd.connected, false)
    assert.equal((await call('/api/pickup/taobao/packages', undefined, 'GET')).json.accounts.pickup.taobao.connected, false)
    assert.equal((await call('/api/water/devices', undefined, 'GET')).json.accounts.water.connected, false)
    assert.equal((await call('/api/water/start', { id: 'DEV01' })).json.accounts.water.connected, false)

  }, { fetchImpl })
})

test('water route generic non-session 400 with 过期 message does NOT clear session.water or attach accounts', async () => {
  const baseMock = async (url) => {
    const u = String(url)
    if (u.includes('i.ilife798.com/api/v1/acc/login?')) return jsonRes({ code: 0, data: { al: { token: 'wtok-preserve' } } })
    if (u.includes('i.ilife798.com/api/v1/ui/app/master')) return jsonRes({ code: 0, data: { account: '138', favos: [] } })
    if (u.includes('i.ilife798.com/api/v1/ui/app/dev/status')) {
      return jsonRes({ code: -87, msg: '代扣签约已过期，请在慧生活798重新签约' })
    }
    return jsonRes({ ok: false }, { status: 404 })
  }
  await withServer(null, async ({ call }) => {
    const login = await call('/api/water/login', { phone: '13800138000', code: '1234' })
    assert.equal(login.status, 200)
    const st = await call('/api/water/status', { id: 'DEV01' })
    assert.equal(st.status, 400)
    assert.equal(st.json.accounts, undefined, 'non-401 water error must not attach accounts')
    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.water.connected, true, '-87 contract expiry must keep water session')

    // Early guard 401 after logout includes accounts
    await call('/api/water/logout', {})
    const unauth = await call('/api/water/status', { id: 'DEV01' })
    assert.equal(unauth.status, 401)
    assert.equal(unauth.json.accounts.water.connected, false)
  }, { fetchImpl: baseMock })
})

test('GET /api/pickup/sf/packages propagates failedSources/channelStatus and accounts, tolerates plain arrays', async () => {
  const { fetchImpl } = makeCookieJarFetch()
  const item = { id: 'sf-1', source: 'sf', trackingNo: 'SFYJY1001', code: 'A-101', status: '待取件', carrier: '顺丰速运', station: '驿收发', receivedAt: 1700000000000 }
  const partial = [item]
  Object.defineProperty(partial, 'failedSources', { value: ['mimp'], enumerable: false })
  Object.defineProperty(partial, 'channelStatus', {
    value: { mimpAttempted: true, mimpOk: false, mimpAuthFailed: true, yjyAttempted: true, yjyOk: true, yjyAuthFailed: false, clearedMimp: true, clearedYjy: false },
    enumerable: false,
  })
  const realSf = new SfServerClient(fetchImpl, { yjyMinIntervalMs: 0 })
  let usePartial = true
  const sfClient = {
    loginByMobile: (st, phone, code) => realSf.loginByMobile(st, phone, code),
    fetchPackages: async () => (usePartial ? partial : [item]),
  }
  await withServer(null, async ({ call }) => {
    const login = await call('/api/pickup/sf/login', { phone: '13800138000', code: '4821' })
    assert.equal(login.status, 200)

    const res = await call('/api/pickup/sf/packages', undefined, 'GET')
    assert.equal(res.status, 200)
    assert.equal(res.json.ok, true)
    assert.deepEqual(res.json.items, [item])
    assert.deepEqual(res.json.failedSources, ['mimp'])
    assert.equal(res.json.channelStatus.mimpAuthFailed, true)
    assert.equal(res.json.channelStatus.yjyOk, true)
    assert.equal(res.json.accounts.pickup.sf.connected, true)

    usePartial = false
    const plain = await call('/api/pickup/sf/packages', undefined, 'GET')
    assert.equal(plain.status, 200)
    assert.deepEqual(plain.json.items, [item])
    assert.equal(plain.json.failedSources, undefined)
    assert.equal(plain.json.channelStatus, undefined)
    assert.equal(plain.json.accounts.pickup.sf.connected, true)
  }, { fetchImpl, sfClient })
})

test('Taobao /select (and /sms) errors never clear an existing Taobao session; stored-session 401 clears cred and returns accounts', async () => {
  const { fetchImpl } = makeCookieJarFetch()
  const state = { mtopRet: ['SUCCESS::调用成功'] }
  const baseFetch = async (url, init) => {
    const u = String(url)
    if (u.includes('mtop.')) return jsonRes({ ret: state.mtopRet, data: {} })
    return fetchImpl(url, init)
  }

  await withServer(null, async ({ call, server }) => {
    const cookie = await call('/api/pickup/taobao/cookie', { cookie: 'cookie2=valid_ck2; unb=12345; _m_h5_tk=tok123_1700000000000; _m_h5_tk_enc=enc456' })
    assert.equal(cookie.status, 200)
    assert.equal(cookie.json.accounts.pickup.taobao.connected, true)
    const entry = [...server.store.sessions.values()].find(e => e.pickup?.taobao?.cred)
    assert.ok(entry, 'taobao session established')

    // selectAccount with no pending session throws '账号选择会话已过期，请重新发送验证码' (matches /过期/ -> 401)
    entry.pickup.taobao.pending = null
    const sel = await call('/api/pickup/taobao/select', { uniqId: 'u2' })
    assert.equal(sel.status, 401)
    assert.equal(sel.json.accounts.pickup.taobao.connected, true, '401 on /select returns accounts with existing Taobao still connected')
    assert.ok(entry.pickup.taobao.cred, 'stored Taobao cred NOT cleared on /select failure')

    // /sms failing (no login page mock) also must NOT wipe cred even if message contains 过期
    const sms = await call('/api/pickup/taobao/sms', { phone: '13800138000' })
    assert.notEqual(sms.status, 200)
    assert.ok(entry.pickup.taobao.cred, 'stored Taobao cred NOT cleared on /sms failure')

    // Stored-session endpoint returning SESSION_EXPIRED -> 401 clears Taobao cred and reports connected:false
    state.mtopRet = ['SESSION_EXPIRED::Session过期']
    const pkgs = await call('/api/pickup/taobao/packages', undefined, 'GET')
    assert.equal(pkgs.status, 401)
    assert.equal(entry.pickup.taobao.cred, null, 'genuinely expired stored Taobao session clears cred')
    assert.equal(pkgs.json.accounts.pickup.taobao.connected, false)
  }, { fetchImpl: baseFetch })
})
