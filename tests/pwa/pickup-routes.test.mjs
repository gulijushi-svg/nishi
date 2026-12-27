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
  const state = { qrMode: 'wait' }
  const fetchImpl = async (url, init = {}) => {
    const u = String(url)
    const body = init.body ? JSON.parse(init.body) : {}
    calls.push({ url: u, method: init.method || 'GET', body })

    // ---- SF MIMP ----
    if (u.includes('sf-express.com')) {
      if (u.includes('/sendValidCode')) {
        assert.equal(body.sendMobile, '13800138000')
        assert.equal(body.captcha_args.lot_number, 'lot-1')
        return jsonRes({ success: true })
      }
      if (u.includes('/loginByMobile')) {
        assert.equal(body.mobile, '13800138000')
        return jsonRes({ success: true }, { setCookies: ['JSESSIONID=mimp_sess_secret_99; Path=/; HttpOnly'] })
      }
      if (u.includes('createIdentityCode')) {
        return jsonRes({ success: true, obj: '1700000099ACS0000001234' })
      }
      if (u.includes('queryStudentWaittingWaybill')) {
        return jsonRes({
          success: true,
          obj: [{ storeName: '顺丰校园驿站', pickUpCode: 'SF-88', address: '东区食堂旁' }],
        })
      }
      return jsonRes({ success: false, errorMessage: '未知接口' })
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

async function withServer(t, fn, { dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nishi-pickup-routes-')), fetchImpl, state }) {
  const c = clients(fetchImpl)
  const server = createAppServer({ fetchImpl, sfClient: c.sfClient, pddClient: c.pddClient, dataDir, adminToken: 'test-admin-token-123' })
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
