import assert from 'node:assert/strict'
import test from 'node:test'
import { createAppServer } from '../../pwa/server/index.mjs'
import { PddServerClient } from '../../pwa/server/pdd.mjs'

// Every upstream call is intercepted in-process. No real network, accounts or cookies.
const ACCOUNTS = {
  A2024: { id: 'A2024', name: 'A同学', course: 'A旧课程', place: 'A101', teacher: 'A老师' },
  B2024: { id: 'B2024', name: 'B同学', course: 'B课程', place: 'B201', teacher: 'B老师' },
  C2024: { id: 'C2024', name: 'C同学', course: 'C课程', place: 'C301', teacher: 'C老师' },
}

function jsonRes(body, { status = 200, headers = {} } = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  const hdr = new Headers()
  const setCookies = []
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === 'set-cookie') {
      if (Array.isArray(value)) setCookies.push(...value)
      else setCookies.push(value)
    } else {
      hdr.set(key, value)
    }
  }
  return {
    ok: status >= 200 && status < 300,
    status,
    url: '',
    headers: {
      get: key => hdr.get(key),
      getSetCookie: () => setCookies,
    },
    text: async () => text,
    json: async () => JSON.parse(text),
  }
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function headerValue(init, name) {
  const headers = init?.headers || {}
  if (typeof headers.get === 'function') return headers.get(name) || ''
  const key = Object.keys(headers).find(k => k.toLowerCase() === name.toLowerCase())
  return key ? String(headers[key]) : ''
}

function cookieFrom(init, name) {
  const raw = headerValue(init, 'cookie')
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=')
    if (eq <= 0) continue
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim()
  }
  return ''
}

async function waitFor(predicate, label, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`)
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

function teachingPayload(account) {
  const s = ACCOUNTS[account] || {
    id: String(account),
    name: `同学${account}`,
    course: `课程${account}`,
    place: '教学楼',
    teacher: '任课老师',
  }
  return jsonRes({
    xsxx: { XH_ID: s.id, XM: s.name },
    kbList: [{ kcmc: s.course, xqj: '4', jcs: '1-2', zcd: '17周', cdmc: s.place, xm: s.teacher }],
  })
}

function noticesPayload(title, content = '通知内容') {
  return jsonRes({
    status: true,
    notices: {
      lastPage: true,
      list: [{ idCode: `notice-${title}`, title, content, completeTime: '2026-12-30 10:00' }],
    },
  })
}

function createRaceMock() {
  const state = {
    calls: [],
    gateHits: {},
    accounts: ACCOUNTS,
    // Teaching
    loginSeq: 0,
    loginTokens: new Map(),
    loginAccountGate: null,
    nextMenuGate: null,
    nextScheduleGate: null,
    failScheduleTokens: new Set(),
    menuMode: 'ok',
    // Xuexitong
    xxtSeq: 0,
    nextXxtLoginGate: null,
    xxtLoginMode: 'ok',
    nextNoticesGate: null,
    xxtNotices: {},
    // Taobao / Cainiao
    cainiaoIdentityMode: 'ok',
    cainiaoIdentitySeq: 0,
    nextCainiaoGate: null,
    // PDD
    pddLoginSeq: 0,
    pddIdentityMode: 'ok',
    pddIdentitySeq: 0,
    nextPddIdentityGate: null,
  }

  const takeGate = key => {
    const gate = state[key]
    if (!gate) return null
    state[key] = null
    state.gateHits[key] = (state.gateHits[key] || 0) + 1
    return gate
  }

  const fetchImpl = async (url, init = {}) => {
    const u = String(url)
    const method = (init.method || 'GET').toUpperCase()
    const body = typeof init.body === 'string' ? init.body : ''
    state.calls.push({ url: u, method, body })

    // ---- Teaching (jwgl.zznu.edu.cn) ----
    if (u.includes('login_slogin.html') && method === 'GET') {
      state.loginSeq += 1
      const token = `J${state.loginSeq}`
      return jsonRes(
        `<form><input name="csrftoken" value="tok${state.loginSeq}"><input name="mmsfjm" value="0"></form>`,
        { headers: { 'set-cookie': `JSESSIONID=${token}; Path=/jwglxt` } },
      )
    }
    if (u.includes('login_slogin.html') && method === 'POST') {
      const account = new URLSearchParams(body).get('yhm') || ''
      const token = cookieFrom(init, 'JSESSIONID') || `J${state.loginSeq}`
      state.loginTokens.set(token, account)
      const gate = state.loginAccountGate && state.loginAccountGate.account === account
        ? state.loginAccountGate
        : null
      if (gate) {
        state.loginAccountGate = null
        state.gateHits.login = (state.gateHits.login || 0) + 1
        return gate.promise
      }
      return jsonRes('', {
        status: 302,
        headers: { location: '/jwglxt/xtgl/index_initMenu.html' },
      })
    }
    if (u.includes('index_initMenu.html')) {
      const gate = takeGate('nextMenuGate')
      if (gate) return gate.promise
      if (state.menuMode === 'fail') return jsonRes('menu down', { status: 500 })
      return jsonRes('<html><title>教务系统</title></html>')
    }
    if (u.includes('xskbcx_cxXskbcxIndex.html')) {
      return jsonRes('<select id="xnm"><option value="2026" selected>2026</option></select><select id="xqm"><option value="3" selected>1</option></select>')
    }
    if (u.includes('xskbcx_cxXsgrkb.html') || u.includes('xskbcx_cxXsKb.html')) {
      const token = cookieFrom(init, 'JSESSIONID')
      if (state.failScheduleTokens.has(token)) return jsonRes('schedule down', { status: 500 })
      const gate = takeGate('nextScheduleGate')
      if (gate) {
        gate.token = token
        return gate.promise
      }
      return teachingPayload(state.loginTokens.get(token) || 'B2024')
    }

    // ---- Xuexitong (passport2 / notice.chaoxing.com) ----
    if (u.includes('passport2.chaoxing.com/fanyalogin')) {
      const gate = takeGate('nextXxtLoginGate')
      if (gate) await gate.promise
      state.xxtSeq += 1
      const seq = state.xxtSeq
      if (state.xxtLoginMode === 'fail') return jsonRes({ status: false, msg: '学习通账号或密码不正确' })
      return jsonRes({ status: true }, {
        headers: { 'set-cookie': `UID=XXT_${seq}; Domain=.chaoxing.com; Path=/` },
      })
    }
    if (u.includes('notice.chaoxing.com/pc/notice/getNoticeList')) {
      const gate = takeGate('nextNoticesGate')
      if (gate) return gate.promise
      const uid = cookieFrom(init, 'UID')
      const match = /XXT_(\d+)/.exec(uid)
      const seq = match ? Number(match[1]) : (state.xxtSeq || 1)
      const list = state.xxtNotices[seq] || [{
        idCode: `default-${seq}`,
        title: `默认通知${seq}`,
        content: '请查看通知',
        completeTime: '2026-12-30 10:00',
      }]
      return jsonRes({ status: true, notices: { lastPage: true, list } })
    }

    // ---- Taobao / Cainiao mtop ----
    if (u.includes('mtop.cainiao.pickup.search.getTimeStamp')) {
      return jsonRes({ ret: ['SUCCESS::调用成功'], data: {} })
    }
    if (u.includes('mtop.cainiao.nbpickup.identitycode.get')) {
      const gate = takeGate('nextCainiaoGate')
      if (gate) return gate.promise
      if (state.cainiaoIdentityMode === 'expired') {
        return jsonRes({ ret: ['SESSION_EXPIRED::Session过期'], data: {} })
      }
      state.cainiaoIdentitySeq += 1
      return jsonRes({
        ret: ['SUCCESS::调用成功'],
        data: {
          data: {
            model: {
              identityCode: `CAINIAO${String(state.cainiaoIdentitySeq).padStart(6, '0')}`,
              expireTime: '+120',
              certificated: true,
            },
          },
        },
      })
    }

    // ---- PDD QR login and identity ----
    if (u.includes('query_qr_code')) {
      return jsonRes({
        secret_key: `pdd_secret_${state.pddLoginSeq + 1}`,
        data: `https://mobile.yangkeduo.com/down_scan.html?secret_key=pdd_secret_${state.pddLoginSeq + 1}`,
      })
    }
    if (u.includes('check_qr_code')) {
      return jsonRes({ error_code: 0, ticket: 'pdd_ticket_abc' })
    }
    if (u.includes('auth/ticket')) {
      state.pddLoginSeq += 1
      const n = state.pddLoginSeq
      return jsonRes({ error_code: 0 }, {
        headers: {
          'set-cookie': [
            `PDDAccessToken=pdd_tok_${n}; Path=/; HttpOnly`,
            `pdd_user_id=555${n}; Path=/`,
            `pdd_user_uin=uin_${n}; Path=/`,
          ],
        },
      })
    }
    if (u.includes('generate_identification_code')) {
      const gate = takeGate('nextPddIdentityGate')
      if (gate) return gate.promise
      if (state.pddIdentityMode === 'need-login') {
        return jsonRes({ error_code: 40001, error_msg: 'not logged in' })
      }
      state.pddIdentitySeq += 1
      return jsonRes({
        error_code: 0,
        result: {
          identification_code: `PDD${String(state.pddIdentitySeq).padStart(6, '0')}`,
          expire_mills: 600000,
        },
      })
    }

    throw new Error(`Unexpected upstream call in race test: ${method} ${u}`)
  }

  return { fetchImpl, state }
}

async function withRaceServer(fn, { todayTimeoutMs, sfClient, wrapFetch, pddClient, electricityOptions } = {}) {
  const mock = createRaceMock()
  const fetchImpl = wrapFetch ? wrapFetch(mock.fetchImpl, mock.state) : mock.fetchImpl
  const activePddClient = pddClient || new PddServerClient(fetchImpl, {
    anti: { generate: async () => 'mock-anti-content' },
    pageDelayMs: 0,
    sourceDelayMs: 0,
    minGapMs: 0,
  })
  const server = createAppServer({
    fetchImpl,
    pddClient: activePddClient,
    sfClient,
    electricityOptions,
    ...(todayTimeoutMs ? { todayTimeoutMs } : {}),
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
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
    const setCookie = res.headers.get('set-cookie')
    if (setCookie) cookie = setCookie.split(';')[0]
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* non-JSON response */ }
    return { status: res.status, json, text, headers: res.headers }
  }

  // Establish the shared nishi_sid before a test starts two requests concurrently,
  // otherwise a second request sent while the first is still in flight would create
  // its own separate in-memory session and never exercise the account switch.
  await call('/api/bootstrap')

  try {
    return await fn({ server, call, state: mock.state, base })
  } finally {
    await new Promise(resolve => server.close(resolve))
    server.store.flush()
  }
}

function entryOf(server) {
  const entries = [...server.store.sessions.values()]
  assert.equal(entries.length, 1, 'one in-memory session expected')
  return entries[0]
}

async function loginTeaching(call, account) {
  const res = await call('/api/teaching/login', { account, password: 'pw' })
  assert.equal(res.status, 200, `teaching login ${account}`)
  assert.equal(res.json.accounts.teaching.connected, true)
  return res
}

async function loginXuexitong(call, account) {
  const res = await call('/api/xuexitong/login', { account, password: 'pw' })
  assert.equal(res.status, 200, `xuexitong login ${account}`)
  assert.equal(res.json.accounts.xuexitong.connected, true)
  return res
}

async function loginTaobao(call, tag) {
  const cookie = `cookie2=${tag}_C2; unb=${tag}; _m_h5_tk=tok_${tag}_1700000000000; _m_h5_tk_enc=enc_${tag}`
  const res = await call('/api/pickup/taobao/cookie', { cookie })
  assert.equal(res.status, 200, `taobao cookie import ${tag}`)
  assert.equal(res.json.accounts.pickup.taobao.connected, true)
  return res
}

async function loginPdd(call) {
  const start = await call('/api/pickup/pdd/qr/start', {})
  assert.equal(start.status, 200)
  const poll = await call('/api/pickup/pdd/qr/poll', {})
  assert.equal(poll.status, 200)
  assert.equal(poll.json.status, 'connected')
}

function assertNoAccountLeak(res, secrets) {
  for (const secret of secrets) {
    assert.ok(!res.text.includes(secret), `response must not leak ${secret}`)
  }
}

// ---------------------------------------------------------------------------
// Teaching schedule / keepalive / login
// ---------------------------------------------------------------------------

test('teaching schedule: old success after account switch returns 409 and does not overwrite new student', async () => {
  await withRaceServer(async ({ server, call, state }) => {
    await loginTeaching(call, 'A2024')
    const gate = deferred()
    state.nextScheduleGate = gate
    const before = state.gateHits.nextScheduleGate || 0
    const oldSchedule = call('/api/teaching/schedule', { xnm: 2026, term: 1 })
    await waitFor(() => (state.gateHits.nextScheduleGate || 0) > before, 'old schedule request')

    await loginTeaching(call, 'B2024')
    gate.resolve(teachingPayload('A2024'))

    const res = await oldSchedule
    assert.equal(res.status, 409)
    assert.deepEqual(res.json, { ok: false, error: '账号已切换，请重新操作', code: 'ACCOUNT_CHANGED' })
    assertNoAccountLeak(res, ['A旧课程', 'A同学', 'A2024'])

    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.teaching.account, 'B2024')
    assert.equal(boot.json.accounts.teaching.student.id, 'B2024')
    assert.equal(boot.json.accounts.teaching.student.name, 'B同学')
    const entry = entryOf(server)
    assert.equal(entry.teaching.account, 'B2024')
    assert.equal(entry.teaching.student.id, 'B2024')
  })
})

test('teaching keepalive: old failure after switch returns 409 and keeps new account connected', async () => {
  await withRaceServer(async ({ server, call, state }) => {
    await loginTeaching(call, 'A2024')
    const gate = deferred()
    state.nextMenuGate = gate
    const before = state.gateHits.nextMenuGate || 0
    const oldKeepalive = call('/api/teaching/keepalive', {})
    await waitFor(() => (state.gateHits.nextMenuGate || 0) > before, 'old keepalive request')

    await loginTeaching(call, 'B2024')
    gate.resolve(jsonRes('menu down', { status: 500 }))

    const res = await oldKeepalive
    assert.equal(res.status, 409)
    assertNoAccountLeak(res, ['A2024', 'B2024'])
    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.teaching.connected, true)
    assert.equal(boot.json.accounts.teaching.account, 'B2024')
    assert.equal(boot.json.accounts.teaching.student.id, 'B2024')
    assert.equal(entryOf(server).teaching.account, 'B2024')
  })
})

test('teaching keepalive: current-account failure keeps legacy semantics (200 alive:false and session cleared)', async () => {
  await withRaceServer(async ({ call, state }) => {
    await loginTeaching(call, 'A2024')
    state.menuMode = 'fail'
    const res = await call('/api/teaching/keepalive', {})
    assert.equal(res.status, 200)
    assert.equal(res.json.ok, true)
    assert.equal(res.json.alive, false)
    assert.equal(res.json.accounts.teaching.connected, false)
    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.teaching.connected, false)
  })
})

test('teaching login: schedule backfill from old account is discarded after switch and returns 409', async () => {
  await withRaceServer(async ({ server, call, state }) => {
    const gate = deferred()
    state.nextScheduleGate = gate
    const before = state.gateHits.nextScheduleGate || 0
    const oldLogin = call('/api/teaching/login', { account: 'A2024', password: 'pw' })
    await waitFor(() => (state.gateHits.nextScheduleGate || 0) > before, 'old login schedule backfill')
    // A has been bound to the session, but its schedule backfill is still in flight.
    assert.equal(entryOf(server).teaching.account, 'A2024')

    await loginTeaching(call, 'B2024')
    gate.resolve(teachingPayload('A2024'))

    const res = await oldLogin
    assert.equal(res.status, 409)
    assert.deepEqual(res.json, { ok: false, error: '账号已切换，请重新操作', code: 'ACCOUNT_CHANGED' })
    assertNoAccountLeak(res, ['A旧课程', 'A同学', 'A2024'])

    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.teaching.account, 'B2024')
    assert.equal(boot.json.accounts.teaching.student.id, 'B2024')
    assert.equal(entryOf(server).teaching.student.name, 'B同学')
  })
})

test('teaching login: old schedule failure after switch returns 409 and does not damage current account', async () => {
  await withRaceServer(async ({ server, call, state }) => {
    const gate = deferred()
    state.nextScheduleGate = gate
    const before = state.gateHits.nextScheduleGate || 0
    const oldLogin = call('/api/teaching/login', { account: 'A2024', password: 'pw' })
    await waitFor(() => (state.gateHits.nextScheduleGate || 0) > before, 'old login schedule backfill')

    await loginTeaching(call, 'B2024')
    state.failScheduleTokens.add(gate.token)
    gate.resolve(jsonRes('schedule down', { status: 500 }))

    const res = await oldLogin
    assert.equal(res.status, 409)
    assertNoAccountLeak(res, ['A旧课程', 'A同学', 'A2024'])
    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.teaching.connected, true)
    assert.equal(boot.json.accounts.teaching.account, 'B2024')
    assert.equal(boot.json.accounts.teaching.student.id, 'B2024')
    assert.equal(entryOf(server).teaching.account, 'B2024')
  })
})

test('teaching login: switch while credentials are being verified returns 409 and never rebinds session', async () => {
  await withRaceServer(async ({ server, call, state }) => {
    const gate = deferred()
    state.loginAccountGate = { account: 'A2024', promise: gate.promise }
    const before = state.gateHits.login || 0
    const oldLogin = call('/api/teaching/login', { account: 'A2024', password: 'pw' })
    await waitFor(() => (state.gateHits.login || 0) > before, 'old login verification')

    await loginTeaching(call, 'B2024')
    gate.resolve(jsonRes('', {
      status: 302,
      headers: { location: '/jwglxt/xtgl/index_initMenu.html' },
    }))

    const res = await oldLogin
    assert.equal(res.status, 409)
    assert.deepEqual(res.json, { ok: false, error: '账号已切换，请重新操作', code: 'ACCOUNT_CHANGED' })
    assertNoAccountLeak(res, ['A旧课程', 'A同学', 'A2024'])
    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.teaching.account, 'B2024')
    assert.equal(entryOf(server).teaching.account, 'B2024')
  })
})

// ---------------------------------------------------------------------------
// Xuexitong notices
// ---------------------------------------------------------------------------

test('xuexitong notices: old success after account switch returns 409 without old notices', async () => {
  await withRaceServer(async ({ call, state }) => {
    state.xxtNotices[1] = [{
      idCode: 'a-old-notice',
      title: 'A旧通知标题',
      content: 'A旧通知隐私内容',
      completeTime: '2026-12-30 10:00',
    }]
    await loginXuexitong(call, '13800000001')
    const gate = deferred()
    state.nextNoticesGate = gate
    const before = state.gateHits.nextNoticesGate || 0
    const oldNotices = call('/api/xuexitong/notices', { maxPages: 2 })
    await waitFor(() => (state.gateHits.nextNoticesGate || 0) > before, 'old notices request')

    await loginXuexitong(call, '13800000002')
    gate.resolve(noticesPayload('A旧通知标题', 'A旧通知隐私内容'))

    const res = await oldNotices
    assert.equal(res.status, 409)
    assert.deepEqual(res.json, { ok: false, error: '账号已切换，请重新操作', code: 'ACCOUNT_CHANGED' })
    assertNoAccountLeak(res, ['A旧通知标题', 'A旧通知隐私内容', '13800000001'])
    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.xuexitong.connected, true)
    assert.equal(boot.json.accounts.xuexitong.account, '13800000002')
  })
})

test('xuexitong notices: old failure after account switch returns 409 and preserves new account', async () => {
  await withRaceServer(async ({ server, call, state }) => {
    await loginXuexitong(call, '13800000001')
    const gate = deferred()
    state.nextNoticesGate = gate
    const before = state.gateHits.nextNoticesGate || 0
    const oldNotices = call('/api/xuexitong/notices', { maxPages: 2 })
    await waitFor(() => (state.gateHits.nextNoticesGate || 0) > before, 'old notices request')

    await loginXuexitong(call, '13800000002')
    gate.reject(new Error('old upstream crashed with secret payload'))

    const res = await oldNotices
    assert.equal(res.status, 409)
    assertNoAccountLeak(res, ['old upstream crashed', '13800000001'])
    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.xuexitong.connected, true)
    assert.equal(boot.json.accounts.xuexitong.account, '13800000002')
    assert.equal(entryOf(server).xuexitong.account, '13800000002')
  })
})

// ---------------------------------------------------------------------------
// Cainiao / PDD stored credentials: old 401 / old success vs current 401
// ---------------------------------------------------------------------------

test('cainiao old credential 401/success after replacement return 409 and keep new cred; current 401 still clears', async () => {
  await withRaceServer(async ({ server, call, state }) => {
    await loginTaobao(call, 'OLD')
    const oldCred = entryOf(server).pickup.taobao.cred
    assert.match(oldCred.cookieHeader, /OLD_C2/)

    // Old credential gets a late 401 after the user replaced it.
    const gate401 = deferred()
    state.nextCainiaoGate = gate401
    const before401 = state.gateHits.nextCainiaoGate || 0
    const oldIdentity = call('/api/campus/pickup/identity?provider=cainiao', undefined, 'GET')
    await waitFor(() => (state.gateHits.nextCainiaoGate || 0) > before401, 'old cainiao identity request')

    await loginTaobao(call, 'NEW')
    const newCred = entryOf(server).pickup.taobao.cred
    assert.notEqual(newCred, oldCred)
    gate401.resolve(jsonRes({ ret: ['SESSION_EXPIRED::Session过期'], data: {} }))

    const oldRes = await oldIdentity
    assert.equal(oldRes.status, 409)
    assertNoAccountLeak(oldRes, ['OLD_C2', 'NEW_C2', 'SESSION_EXPIRED'])
    assert.equal(entryOf(server).pickup.taobao.cred, newCred, 'new cainiao credential must stay installed')
    let boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.pickup.taobao.connected, true)

    // Old credential gets a late success after another replacement: still 409 and no stale code.
    const gateOk = deferred()
    state.nextCainiaoGate = gateOk
    const beforeOk = state.gateHits.nextCainiaoGate || 0
    const oldSuccess = call('/api/campus/pickup/identity?provider=cainiao', undefined, 'GET')
    await waitFor(() => (state.gateHits.nextCainiaoGate || 0) > beforeOk, 'old cainiao success request')

    await loginTaobao(call, 'NEWEST')
    const newestCred = entryOf(server).pickup.taobao.cred
    gateOk.resolve(jsonRes({
      ret: ['SUCCESS::调用成功'],
      data: { data: { model: { identityCode: 'CAINIAO_OLD_123', expireTime: '+120', certificated: true } } },
    }))
    const successRes = await oldSuccess
    assert.equal(successRes.status, 409)
    assertNoAccountLeak(successRes, ['CAINIAO_OLD_123', 'OLD_C2', 'NEWEST_C2'])
    assert.equal(entryOf(server).pickup.taobao.cred, newestCred)

    // Current credential 401 through the legacy stored-session route keeps old semantics.
    state.cainiaoIdentityMode = 'expired'
    const current = await call('/api/pickup/taobao/identity?kind=cainiao', undefined, 'GET')
    assert.equal(current.status, 401)
    assert.equal(current.json.accounts.pickup.taobao.connected, false)
    assert.equal(entryOf(server).pickup.taobao.cred, null)
    assertNoAccountLeak(current, ['NEWEST_C2', 'OLD_C2'])
    boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.pickup.taobao.connected, false)
  })
})

test('pdd old credential 401/success after replacement return 409 and keep new cred; current 401 still clears', async () => {
  await withRaceServer(async ({ server, call, state }) => {
    // PDD serializes upstream requests through a global queue, so prepare both real
    // credentials through the QR routes first, then swap the session reference while
    // the old read is blocked in flight.
    await loginPdd(call)
    const entry = entryOf(server)
    const oldCred = entry.pickup.pdd.cred
    assert.equal(oldCred.token, 'pdd_tok_1')
    await loginPdd(call)
    const newCred = entry.pickup.pdd.cred
    assert.equal(newCred.token, 'pdd_tok_2')

    // Old credential (tok_1) gets a late 401 after replacement by tok_2.
    entry.pickup.pdd.cred = oldCred
    const gate401 = deferred()
    state.nextPddIdentityGate = gate401
    const before401 = state.gateHits.nextPddIdentityGate || 0
    const oldIdentity = call('/api/campus/pickup/identity?provider=pdd', undefined, 'GET')
    await waitFor(() => (state.gateHits.nextPddIdentityGate || 0) > before401, 'old pdd identity request')

    entry.pickup.pdd.cred = newCred
    gate401.resolve(jsonRes({ error_code: 40001, error_msg: 'old token expired secret pdd_tok_1' }))

    const oldRes = await oldIdentity
    assert.equal(oldRes.status, 409)
    assertNoAccountLeak(oldRes, ['pdd_tok_1', 'pdd_tok_2', 'old token expired'])
    assert.equal(entry.pickup.pdd.cred, newCred, 'new pdd credential must stay installed')
    let boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.pickup.pdd.connected, true)

    // Old credential gets a late success after another swap: 409, stale code discarded.
    entry.pickup.pdd.cred = oldCred
    const gateOk = deferred()
    state.nextPddIdentityGate = gateOk
    const beforeOk = state.gateHits.nextPddIdentityGate || 0
    const oldSuccess = call('/api/campus/pickup/identity?provider=pdd', undefined, 'GET')
    await waitFor(() => (state.gateHits.nextPddIdentityGate || 0) > beforeOk, 'old pdd success request')
    entry.pickup.pdd.cred = newCred
    gateOk.resolve(jsonRes({
      error_code: 0,
      result: { identification_code: 'PDD_OLD_123', expire_mills: 600000 },
    }))
    const successRes = await oldSuccess
    assert.equal(successRes.status, 409)
    assertNoAccountLeak(successRes, ['PDD_OLD_123', 'pdd_tok_1', 'pdd_tok_2'])
    assert.equal(entry.pickup.pdd.cred, newCred)

    // Current credential 401 through the legacy stored-session route keeps old semantics.
    state.pddIdentityMode = 'need-login'
    const current = await call('/api/pickup/pdd/identity', undefined, 'GET')
    assert.equal(current.status, 401)
    assert.equal(current.json.accounts.pickup.pdd.connected, false)
    assert.equal(entry.pickup.pdd.cred, null)
    assertNoAccountLeak(current, ['pdd_tok_1', 'pdd_tok_2'])
    boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.pickup.pdd.connected, false)
  })
})

// ---------------------------------------------------------------------------
// New read-only campus endpoints during account switches
// ---------------------------------------------------------------------------

test('campus today: old teaching success after switch returns 409 and discards the whole payload', async () => {
  await withRaceServer(async ({ server, call, state }) => {
    state.xxtNotices[1] = [{
      idCode: 'a-notice',
      title: 'A通知',
      content: 'A通知内容',
      completeTime: '2026-12-30 10:00',
    }]
    await loginTeaching(call, 'A2024')
    await loginXuexitong(call, '13800000001')

    const gate = deferred()
    state.nextScheduleGate = gate
    const before = state.gateHits.nextScheduleGate || 0
    const oldToday = call('/api/campus/today', undefined, 'GET')
    await waitFor(() => (state.gateHits.nextScheduleGate || 0) > before, 'today teaching request')

    await loginTeaching(call, 'B2024')
    gate.resolve(teachingPayload('A2024'))

    const res = await oldToday
    assert.equal(res.status, 409)
    assert.deepEqual(res.json, { ok: false, error: '账号已切换，请重新操作', code: 'ACCOUNT_CHANGED' })
    assertNoAccountLeak(res, ['A旧课程', 'A同学', 'A2024', 'A通知'])

    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.teaching.connected, true)
    assert.equal(boot.json.accounts.teaching.account, 'B2024')
    assert.equal(boot.json.accounts.teaching.student.id, 'B2024')
    assert.equal(boot.json.accounts.xuexitong.connected, true)
    assert.equal(entryOf(server).teaching.account, 'B2024')
  })
})

test('campus today: old xuexitong failure after switch returns 409 and does not return the other source data', async () => {
  await withRaceServer(async ({ call, state }) => {
    await loginTeaching(call, 'A2024')
    await loginXuexitong(call, '13800000001')

    const gate = deferred()
    state.nextNoticesGate = gate
    const before = state.gateHits.nextNoticesGate || 0
    const oldToday = call('/api/campus/today', undefined, 'GET')
    await waitFor(() => (state.gateHits.nextNoticesGate || 0) > before, 'today notices request')

    await loginXuexitong(call, '13800000002')
    gate.reject(new Error('old notices failure'))

    const res = await oldToday
    assert.equal(res.status, 409)
    assert.deepEqual(res.json, { ok: false, error: '账号已切换，请重新操作', code: 'ACCOUNT_CHANGED' })
    // Teaching succeeded, but a switch involving either source discards the entire result.
    assertNoAccountLeak(res, ['A旧课程', 'A同学', 'A2024', 'old notices failure'])

    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.teaching.connected, true)
    assert.equal(boot.json.accounts.teaching.account, 'A2024')
    assert.equal(boot.json.accounts.xuexitong.connected, true)
    assert.equal(boot.json.accounts.xuexitong.account, '13800000002')
  })
})

// ---------------------------------------------------------------------------
// SF / water guards (same account-switch contract for other stored sessions)
// ---------------------------------------------------------------------------

test('SF packages: old 401 after in-place credential switch returns 409 and keeps the new SF session', async () => {
  const gate = deferred()
  let oldRequestCaptured = false
  const sfClient = {
    sendSmsCode: async () => {},
    loginByMobile: async (state, phone) => {
      state.phone = phone
      state.mimpCookieHeader = `MIMP=${phone}`
      state.staticSeg = ''
      return { staticSeg: null }
    },
    fetchPackages: async state => {
      if (String(state.mimpCookieHeader).includes('13800000001')) {
        oldRequestCaptured = true
        await gate.promise
        const err = new Error('顺丰登录已过期，请重新登录')
        err.sessionExpired = true
        err.httpStatus = 401
        throw err
      }
      return []
    },
  }
  await withRaceServer(async ({ server, call }) => {
    const loginA = await call('/api/pickup/sf/login', { phone: '13800000001', code: '4821' })
    assert.equal(loginA.status, 200)
    assert.equal(loginA.json.accounts.pickup.sf.phone, '13800000001')

    const oldPackages = call('/api/pickup/sf/packages', undefined, 'GET')
    await waitFor(() => oldRequestCaptured, 'old SF packages request')

    const loginB = await call('/api/pickup/sf/login', { phone: '13800000002', code: '4821' })
    assert.equal(loginB.status, 200)
    assert.equal(loginB.json.accounts.pickup.sf.phone, '13800000002')

    gate.resolve()
    const res = await oldPackages
    assert.equal(res.status, 409)
    assertNoAccountLeak(res, ['13800000001', 'MIMP='])
    const entry = entryOf(server)
    assert.equal(entry.pickup.sf.phone, '13800000002')
    assert.equal(entry.pickup.sf.mimpCookieHeader, 'MIMP=13800000002')
    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.pickup.sf.connected, true)
    assert.equal(boot.json.accounts.pickup.sf.phone, '13800000002')
  }, { sfClient })
})

test('water devices: old token 401 after switch returns 409 and keeps new token; current token 401 still clears', async () => {
  const wrapFetch = (baseFetch, state) => {
    const water = { loginSeq: 0, oldMasterGate: null, oldCaptured: false, currentExpired: false }
    state.water = water
    return async (url, init = {}) => {
      const u = String(url)
      const auth = init.headers?.Authorization || init.headers?.authorization || ''
      if (u.includes('i.ilife798.com/api/v1/acc/login?')) {
        water.loginSeq += 1
        return jsonRes({ code: 0, data: { al: { token: water.loginSeq === 1 ? 'wtok_A' : 'wtok_B' } } })
      }
      if (u.includes('i.ilife798.com/api/v1/ui/app/master')) {
        if (auth === 'wtok_A' && water.oldMasterGate) {
          const gate = water.oldMasterGate
          water.oldMasterGate = null
          water.oldCaptured = true
          return gate.promise
        }
        if (auth === 'wtok_B' && water.currentExpired) {
          return jsonRes({ code: -99, msg: '登录已过期' })
        }
        return jsonRes({ code: 0, data: { account: '138', favos: [] } })
      }
      return baseFetch(url, init)
    }
  }

  await withRaceServer(async ({ server, call, state }) => {
    const water = state.water
    const loginA = await call('/api/water/login', { phone: '13800000001', code: '1111' })
    assert.equal(loginA.status, 200)
    assert.equal(entryOf(server).water.token, 'wtok_A')

    const gate = deferred()
    water.oldMasterGate = gate
    const oldDevices = call('/api/water/devices', undefined, 'GET')
    await waitFor(() => water.oldCaptured, 'old water devices request')

    const loginB = await call('/api/water/login', { phone: '13800000002', code: '2222' })
    assert.equal(loginB.status, 200)
    assert.equal(entryOf(server).water.token, 'wtok_B')

    gate.resolve(jsonRes({ code: -99, msg: '登录已过期' }))
    const res = await oldDevices
    assert.equal(res.status, 409)
    assertNoAccountLeak(res, ['wtok_A', 'wtok_B', '13800000001'])
    assert.equal(entryOf(server).water.token, 'wtok_B')
    assert.equal(entryOf(server).water.phone, '13800000002')
    let boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.water.connected, true)
    assert.equal(boot.json.accounts.water.phone, '13800000002')

    // Current account token expiry keeps legacy semantics: 401 + accounts + cleared water session.
    water.currentExpired = true
    const current = await call('/api/water/devices', undefined, 'GET')
    assert.equal(current.status, 401)
    assert.equal(current.json.accounts.water.connected, false)
    assertNoAccountLeak(current, ['wtok_A', 'wtok_B'])
    assert.equal(entryOf(server).water, null)
    boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.water.connected, false)
  }, { wrapFetch })
})

// ---------------------------------------------------------------------------
// SF same-account read serialization and login/rebind holder replacement
// ---------------------------------------------------------------------------

test('SF same-account concurrent identity + packages are serialized and both return 200', async () => {
  const identityGate = deferred()
  let identityStarted = false
  let packagesStarted = false
  let packagesSawCookie = ''
  const sfClient = {
    sendSmsCode: async () => {},
    loginByMobile: async (working, phone) => {
      working.phone = phone
      working.mimpCookieHeader = 'MIMP=INITIAL'
      working.staticSeg = ''
      return { staticSeg: null }
    },
    refreshIdentity: async working => {
      identityStarted = true
      await identityGate.promise
      working.mimpCookieHeader = 'MIMP=IDENTITY_REFRESH'
      working.staticSeg = 'SEG_FROM_IDENTITY'
      return {
        content: 'SF_CODE_123',
        identityCode: 'SF_CODE_123',
        staticSeg: 'SEG_FROM_IDENTITY',
        type: 'barcode',
        mimpOnline: true,
      }
    },
    fetchPackages: async working => {
      packagesStarted = true
      packagesSawCookie = working.mimpCookieHeader
      working.mimpCookieHeader = 'MIMP=PACKAGES_REFRESH'
      return []
    },
  }

  await withRaceServer(async ({ server, call }) => {
    const login = await call('/api/pickup/sf/login', { phone: '13800000001', code: '4821' })
    assert.equal(login.status, 200)

    const identityReq = call('/api/pickup/sf/identity', {})
    await waitFor(() => identityStarted, 'SF identity refresh')
    const packagesReq = call('/api/pickup/sf/packages', undefined, 'GET')
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.equal(packagesStarted, false, 'same-session SF reads must serialize instead of racing the holder')

    identityGate.resolve()
    const [identityRes, packagesRes] = await Promise.all([identityReq, packagesReq])
    assert.equal(identityRes.status, 200, 'identity read must not 409 on its own cookie refresh')
    assert.equal(identityRes.json.content, 'SF_CODE_123')
    assert.equal(identityRes.json.staticSeg, 'SEG_FROM_IDENTITY')
    assert.equal(packagesRes.status, 200, 'queued packages read must not 409 after identity refresh')
    assert.deepEqual(packagesRes.json.items, [])
    assert.equal(packagesStarted, true)
    assert.equal(packagesSawCookie, 'MIMP=IDENTITY_REFRESH', 'packages must see the state merged by identity')

    const entry = entryOf(server)
    assert.equal(entry.pickup.sf.mimpCookieHeader, 'MIMP=PACKAGES_REFRESH')
    assert.equal(entry.pickup.sf.staticSeg, 'SEG_FROM_IDENTITY', 'identity staticSeg update must be preserved')
  }, { sfClient })
})

test('SF same-account concurrent packages where the first rotates cookies both return 200', async () => {
  const firstGate = deferred()
  let calls = 0
  let firstStarted = false
  let secondStarted = false
  const seenCookies = []
  const sfClient = {
    sendSmsCode: async () => {},
    loginByMobile: async (working, phone) => {
      working.phone = phone
      working.mimpCookieHeader = 'MIMP=INITIAL'
      working.staticSeg = ''
      return { staticSeg: null }
    },
    fetchPackages: async working => {
      calls += 1
      const callNo = calls
      seenCookies.push(working.mimpCookieHeader)
      if (callNo === 1) {
        firstStarted = true
        await firstGate.promise
        working.mimpCookieHeader = 'MIMP=ROTATED_1'
      } else {
        secondStarted = true
        working.mimpCookieHeader = 'MIMP=ROTATED_2'
      }
      return []
    },
  }

  await withRaceServer(async ({ server, call }) => {
    const login = await call('/api/pickup/sf/login', { phone: '13800000001', code: '4821' })
    assert.equal(login.status, 200)

    const first = call('/api/pickup/sf/packages', undefined, 'GET')
    await waitFor(() => firstStarted, 'first SF packages request')
    const second = call('/api/pickup/sf/packages', undefined, 'GET')
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.equal(secondStarted, false, 'second packages request must wait behind the cookie refresh')

    firstGate.resolve()
    const [firstRes, secondRes] = await Promise.all([first, second])
    assert.equal(firstRes.status, 200)
    assert.equal(secondRes.status, 200)
    assert.deepEqual(firstRes.json.items, [])
    assert.deepEqual(secondRes.json.items, [])
    assert.deepEqual(seenCookies, ['MIMP=INITIAL', 'MIMP=ROTATED_1'], 'second read must start from first read cookie')
    assert.equal(entryOf(server).pickup.sf.mimpCookieHeader, 'MIMP=ROTATED_2')
  }, { sfClient })
})

test('SF login: concurrent switch while A login is gated returns 409 and preserves B holder', async () => {
  const loginGate = deferred()
  let aStarted = false
  const sfClient = {
    sendSmsCode: async () => {},
    loginByMobile: async (working, phone) => {
      if (phone === '13800000001') {
        aStarted = true
        await loginGate.promise
        working.phone = phone
        working.mimpCookieHeader = 'MIMP=A_OLD'
        return { staticSeg: null }
      }
      working.phone = phone
      working.mimpCookieHeader = 'MIMP=B_NEW'
      return { staticSeg: null }
    },
  }

  await withRaceServer(async ({ server, call }) => {
    const loginA = call('/api/pickup/sf/login', { phone: '13800000001', code: '4821' })
    await waitFor(() => aStarted, 'gated SF login A')
    const loginB = await call('/api/pickup/sf/login', { phone: '13800000002', code: '4821' })
    assert.equal(loginB.status, 200)
    assert.equal(loginB.json.accounts.pickup.sf.phone, '13800000002')

    loginGate.resolve()
    const resA = await loginA
    assert.equal(resA.status, 409)
    assert.deepEqual(resA.json, { ok: false, error: '账号已切换，请重新操作', code: 'ACCOUNT_CHANGED' })
    assertNoAccountLeak(resA, ['13800000001', 'MIMP=A_OLD'])
    const entry = entryOf(server)
    assert.equal(entry.pickup.sf.phone, '13800000002')
    assert.equal(entry.pickup.sf.mimpCookieHeader, 'MIMP=B_NEW')
    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.pickup.sf.phone, '13800000002')
  }, { sfClient })
})

test('SF yjy: old failure after holder replacement returns 409 and leaves the new holder untouched', async () => {
  const yjyGate = deferred()
  let yjyStarted = false
  const sfClient = {
    sendSmsCode: async () => {},
    loginByMobile: async (working, phone) => {
      working.phone = phone
      working.mimpCookieHeader = `MIMP=${phone}`
      working.staticSeg = ''
      return { staticSeg: null }
    },
    loginYjy: async (working, token) => {
      if (token === 'OLD_YJY_TOKEN') {
        yjyStarted = true
        await yjyGate.promise
        throw new Error('旧账号换绑失败 secret')
      }
      working.yjyToken = token
    },
  }

  await withRaceServer(async ({ server, call }) => {
    await call('/api/pickup/sf/login', { phone: '13800000001', code: '4821' })
    const oldYjy = call('/api/pickup/sf/yjy', { token: 'OLD_YJY_TOKEN' })
    await waitFor(() => yjyStarted, 'old SF yjy request')
    const loginB = await call('/api/pickup/sf/login', { phone: '13800000002', code: '4821' })
    assert.equal(loginB.status, 200)

    yjyGate.resolve()
    const res = await oldYjy
    assert.equal(res.status, 409)
    assertNoAccountLeak(res, ['OLD_YJY_TOKEN', '旧账号换绑失败'])
    const entry = entryOf(server)
    assert.equal(entry.pickup.sf.phone, '13800000002')
    assert.equal(entry.pickup.sf.mimpCookieHeader, 'MIMP=13800000002')
    assert.equal(entry.pickup.sf.yjyToken, undefined, 'stale yjy failure must not bind or clear the new holder')
    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.pickup.sf.hasYjy, false)
  }, { sfClient })
})

// ---------------------------------------------------------------------------
// Login / rebind routes: baseline snapshots against concurrent replacement
// ---------------------------------------------------------------------------

test('Taobao cookie import: old success after concurrent replacement returns 409 and keeps the new cred', async () => {
  const gate = deferred()
  let oldCaptured = false
  const wrapFetch = (baseFetch, state) => async (url, init = {}) => {
    const u = String(url)
    const cookie = init.headers?.Cookie || init.headers?.cookie || ''
    if (u.includes('mtop.cainiao.pickup.search.getTimeStamp') && cookie.includes('cookie2=A_C2')) {
      oldCaptured = true
      return gate.promise
    }
    return baseFetch(url, init)
  }

  await withRaceServer(async ({ server, call }) => {
    const oldImport = call('/api/pickup/taobao/cookie', {
      cookie: 'cookie2=A_C2; unb=A; _m_h5_tk=tokA_1700000000000; _m_h5_tk_enc=encA',
    })
    await waitFor(() => oldCaptured, 'old taobao cookie verification')

    const newImport = await call('/api/pickup/taobao/cookie', {
      cookie: 'cookie2=B_C2; unb=B; _m_h5_tk=tokB_1700000000000; _m_h5_tk_enc=encB',
    })
    assert.equal(newImport.status, 200)
    const newCred = entryOf(server).pickup.taobao.cred
    assert.match(newCred.cookieHeader, /B_C2/)

    gate.resolve(jsonRes({ ret: ['SUCCESS::调用成功'], data: {} }))
    const oldRes = await oldImport
    assert.equal(oldRes.status, 409)
    assertNoAccountLeak(oldRes, ['A_C2', 'B_C2'])
    const entry = entryOf(server)
    assert.equal(entry.pickup.taobao.cred, newCred, 'new Taobao credential must remain installed')
    assert.match(entry.pickup.taobao.cred.cookieHeader, /B_C2/)
    assert.equal(entry.pickup.taobao.cred.cookieHeader.includes('A_C2'), false)
    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.pickup.taobao.connected, true)
  }, { wrapFetch })
})

test('PDD QR poll: late completion after logout or a new QR start returns 409 and never revives stale credentials', async () => {
  const polls = []
  const pddState = { startSeq: 0, pollSeq: 0 }
  const pddClient = {
    startQr: async working => {
      pddState.startSeq += 1
      const secretKey = `QR_${pddState.startSeq}`
      const createdAt = Date.now()
      working.pendingQr = { secretKey, qrContent: `https://qr.example/${secretKey}`, createdAt, status: 'waiting' }
      working.cred = null
      return { qrContent: working.pendingQr.qrContent, createdAt, expireInSec: 120 }
    },
    pollQr: async working => {
      pddState.pollSeq += 1
      const callNo = pddState.pollSeq
      const gate = polls.shift()
      if (gate) {
        gate.started = true
        await gate.promise
      }
      working.cred = { token: `poll_tok_${callNo}`, extra: {}, cookies: {} }
      working.pendingQr = null
      return { status: 'connected' }
    },
  }

  await withRaceServer(async ({ server, call }) => {
    // Scenario A: old poll completes after logout -> 409, logged-out state stays logged out.
    const startA = await call('/api/pickup/pdd/qr/start', {})
    assert.equal(startA.status, 200)
    const gateA = deferred()
    polls.push(gateA)
    const pollA = call('/api/pickup/pdd/qr/poll', {})
    await waitFor(() => gateA.started, 'old PDD poll A')
    const out = await call('/api/pickup/pdd/logout', {})
    assert.equal(out.status, 200)
    assert.equal(entryOf(server).pickup.pdd, null)

    gateA.resolve()
    const lateA = await pollA
    assert.equal(lateA.status, 409)
    assertNoAccountLeak(lateA, ['poll_tok_1', 'QR_1'])
    assert.equal(entryOf(server).pickup.pdd, null, 'late poll must not revive a logged-out PDD session')
    let boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.pickup.pdd.connected, false)

    // Scenario B: old poll completes after a newer QR start -> 409, new pending QR stays.
    const startB = await call('/api/pickup/pdd/qr/start', {})
    assert.equal(startB.status, 200)
    const gateB = deferred()
    polls.push(gateB)
    const pollB = call('/api/pickup/pdd/qr/poll', {})
    await waitFor(() => gateB.started, 'old PDD poll B')
    const restart = await call('/api/pickup/pdd/qr/start', {})
    assert.equal(restart.status, 200)
    assert.ok(restart.json.qrContent.includes('QR_3'))
    const beforeLate = entryOf(server).pickup.pdd
    assert.equal(beforeLate.pendingQr.secretKey, 'QR_3')
    assert.equal(beforeLate.cred, null)

    gateB.resolve()
    const lateB = await pollB
    assert.equal(lateB.status, 409)
    assertNoAccountLeak(lateB, ['poll_tok_2', 'QR_2'])
    const afterLate = entryOf(server).pickup.pdd
    assert.equal(afterLate, beforeLate, 'stale poll must not replace the new PDD holder')
    assert.equal(afterLate.pendingQr.secretKey, 'QR_3', 'new pending QR must survive the stale poll')
    assert.equal(afterLate.cred, null, 'old poll must not log the session in')
    boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.pickup.pdd.connected, false)
  }, { pddClient })
})

// ---------------------------------------------------------------------------
// Signed-out login + logout during verification (nullable-slot revisions)
// ---------------------------------------------------------------------------

test('teaching login from signed-out state: logout during verification returns 409 and keeps teaching null', async () => {
  for (const failLogin of [false, true]) {
    await withRaceServer(async ({ server, call, state }) => {
      assert.equal(entryOf(server).teaching, null)
      const gate = deferred()
      state.loginAccountGate = { account: 'A2024', promise: gate.promise }
      const before = state.gateHits.login || 0
      const loginReq = call('/api/teaching/login', { account: 'A2024', password: 'pw' })
      await waitFor(() => (state.gateHits.login || 0) > before, 'gated teaching login')

      const logout = await call('/api/teaching/logout', {})
      assert.equal(logout.status, 200)
      assert.equal(entryOf(server).teaching, null)

      gate.resolve(failLogin
        ? jsonRes('login failed', { status: 500 })
        : jsonRes('', { status: 302, headers: { location: '/jwglxt/xtgl/index_initMenu.html' } }))
      const res = await loginReq
      assert.equal(res.status, 409, `failLogin=${failLogin}`)
      assert.deepEqual(res.json, { ok: false, error: '账号已切换，请重新操作', code: 'ACCOUNT_CHANGED' })
      assert.equal(entryOf(server).teaching, null, 'logout during verification must keep teaching null')
      const boot = await call('/api/bootstrap', undefined, 'GET')
      assert.equal(boot.json.accounts.teaching.connected, false)
    })
  }
})

test('xuexitong login from signed-out state: logout during verification returns 409 and keeps xuexitong null', async () => {
  for (const failLogin of [false, true]) {
    await withRaceServer(async ({ server, call, state }) => {
      assert.equal(entryOf(server).xuexitong, null)
      state.xxtLoginMode = failLogin ? 'fail' : 'ok'
      const gate = deferred()
      state.nextXxtLoginGate = gate
      const before = state.gateHits.nextXxtLoginGate || 0
      const loginReq = call('/api/xuexitong/login', { account: '13800000001', password: 'pw' })
      await waitFor(() => (state.gateHits.nextXxtLoginGate || 0) > before, 'gated xuexitong login')

      const logout = await call('/api/xuexitong/logout', {})
      assert.equal(logout.status, 200)
      assert.equal(entryOf(server).xuexitong, null)

      gate.resolve()
      const res = await loginReq
      assert.equal(res.status, 409, `failLogin=${failLogin}`)
      assert.deepEqual(res.json, { ok: false, error: '账号已切换，请重新操作', code: 'ACCOUNT_CHANGED' })
      assert.equal(entryOf(server).xuexitong, null, 'logout during verification must keep xuexitong null')
      const boot = await call('/api/bootstrap', undefined, 'GET')
      assert.equal(boot.json.accounts.xuexitong.connected, false)
    })
  }
})

// ---------------------------------------------------------------------------
// Electricity query default-account isolation
// ---------------------------------------------------------------------------

const ELEC_URL = 'https://elec-fixture.example/'
const ELEC_TOKEN = 'elec-test-token-0123456789abcdef'

function createElectricityMock() {
  const log = { calls: [], gates: [] }
  const wrapFetch = baseFetch => async (url, init = {}) => {
    if (String(url) !== ELEC_URL) return baseFetch(url, init)
    const body = JSON.parse(init.body || '{}')
    log.calls.push({
      action: body.action,
      account: body.account,
      token: init.headers?.['X-Nishi-Token'] || init.headers?.['x-nishi-token'],
    })
    const gate = log.gates.shift()
    if (gate) {
      gate.started = true
      await gate.promise
    }
    if (body.action === 'rooms') {
      return jsonRes({
        ok: true,
        kind: 'success',
        rooms: [{ roomName: `${body.account} 宿舍`, remainingKwh: 42.5, usedKwh: 80.1, isPoweredOn: true }],
      })
    }
    if (body.action === 'zones') {
      return jsonRes({
        ok: true,
        items: [{ id: 1, name: `${body.account} 校区`, command: 'JBSWaterElecService' }],
      })
    }
    throw new Error(`unexpected electricity action ${body.action}`)
  }
  return { wrapFetch, log }
}

test('electricity rooms: default teaching account switch mid-fetch returns 409 without old rooms; explicit account without teaching still 200', async () => {
  const elec = createElectricityMock()
  await withRaceServer(async ({ call }) => {
    await loginTeaching(call, '20240001')
    const gate = deferred()
    elec.log.gates.push(gate)
    const query = call('/api/electricity/rooms', {})
    await waitFor(() => gate.started, 'electricity rooms fetch')
    assert.equal(elec.log.calls[0].account, '20240001', 'default account must come from current teaching session')

    await loginTeaching(call, '20240002')
    gate.resolve()
    const res = await query
    assert.equal(res.status, 409)
    assert.equal(res.json.code, 'ACCOUNT_CHANGED')
    assert.equal(res.json.rooms, undefined)
    assertNoAccountLeak(res, ['20240001 宿舍', '20240001'])
    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.teaching.account, '20240002')
  }, {
    wrapFetch: elec.wrapFetch,
    electricityOptions: { functionUrl: ELEC_URL, functionToken: ELEC_TOKEN },
  })

  const explicit = createElectricityMock()
  await withRaceServer(async ({ call }) => {
    const res = await call('/api/electricity/rooms', { account: '20240003' })
    assert.equal(res.status, 200)
    assert.equal(res.json.ok, true)
    assert.equal(res.json.account, '20240003')
    assert.equal(res.json.rooms.length, 1)
    assert.ok(res.json.rooms[0].roomName.includes('20240003'))
    assert.equal(explicit.log.calls[0].account, '20240003')
    assert.equal(explicit.log.calls[0].token, ELEC_TOKEN)
  }, {
    wrapFetch: explicit.wrapFetch,
    electricityOptions: { functionUrl: ELEC_URL, functionToken: ELEC_TOKEN },
  })
})

test('electricity zones: default teaching account switch mid-fetch returns 409 without old zones; explicit account without teaching still 200', async () => {
  const elec = createElectricityMock()
  await withRaceServer(async ({ call }) => {
    await loginTeaching(call, '20240011')
    const gate = deferred()
    elec.log.gates.push(gate)
    const query = call('/api/electricity/zones', {})
    await waitFor(() => gate.started, 'electricity zones fetch')
    assert.equal(elec.log.calls[0].action, 'zones')
    assert.equal(elec.log.calls[0].account, '20240011')

    await loginTeaching(call, '20240012')
    gate.resolve()
    const res = await query
    assert.equal(res.status, 409)
    assert.equal(res.json.code, 'ACCOUNT_CHANGED')
    assert.equal(res.json.items, undefined)
    assertNoAccountLeak(res, ['20240011 校区', '20240011'])
  }, {
    wrapFetch: elec.wrapFetch,
    electricityOptions: { functionUrl: ELEC_URL, functionToken: ELEC_TOKEN },
  })

  const explicit = createElectricityMock()
  await withRaceServer(async ({ call }) => {
    const res = await call('/api/electricity/zones', { account: '20240013' })
    assert.equal(res.status, 200)
    assert.equal(res.json.ok, true)
    assert.deepEqual(res.json.items, [{ id: 1, name: '20240013 校区', command: 'JBSWaterElecService' }])
    assert.equal(explicit.log.calls[0].account, '20240013')
  }, {
    wrapFetch: explicit.wrapFetch,
    electricityOptions: { functionUrl: ELEC_URL, functionToken: ELEC_TOKEN },
  })
})

// ---------------------------------------------------------------------------
// Water start: token replacement / logout during precheck and 91->21 fallback
// ---------------------------------------------------------------------------

function createWaterStartMock() {
  const log = { logins: 0, statusCalls: 0, startCalls: [] }
  const gates = { status: null, start91: null }
  const wrapFetch = baseFetch => async (url, init = {}) => {
    const u = String(url)
    const auth = init.headers?.Authorization || init.headers?.authorization || ''
    if (u.includes('i.ilife798.com/api/v1/acc/login?')) {
      log.logins += 1
      return jsonRes({ code: 0, data: { al: { token: log.logins === 1 ? 'wtok_W1' : `wtok_W${log.logins}` } } })
    }
    if (u.includes('i.ilife798.com/api/v1/ui/app/master')) {
      return jsonRes({ code: 0, data: { account: '138', favos: [] } })
    }
    if (u.includes('i.ilife798.com/api/v1/ui/app/dev/status')) {
      log.statusCalls += 1
      if (gates.status) {
        const gate = gates.status
        gates.status = null
        gate.started = true
        await gate.promise
      }
      return jsonRes({ code: 0, data: { device: { id: '86000001', status: 1, gene: { status: 99 } } } })
    }
    if (u.includes('i.ilife798.com/api/v1/dev/start')) {
      const ptype = new URL(u).searchParams.get('ptype')
      log.startCalls.push({ ptype, token: auth })
      if (ptype === '91' && gates.start91) {
        const gate = gates.start91
        gates.start91 = null
        gate.started = true
        await gate.promise
      }
      if (ptype === '91') return jsonRes({ code: -82, msg: '请先在慧生活798完成支付' })
      return jsonRes({ code: 0 })
    }
    return baseFetch(url, init)
  }
  return { wrapFetch, log, gates }
}

test('water start: precheck token replacement or logout returns 409 before any /dev/start', async () => {
  for (const mode of ['replace-token', 'logout']) {
    const water = createWaterStartMock()
    await withRaceServer(async ({ server, call }) => {
      const login = await call('/api/water/login', { phone: '13800000001', code: '1111' })
      assert.equal(login.status, 200)
      const entry = entryOf(server)
      assert.equal(entry.water.token, 'wtok_W1')

      const gate = deferred()
      water.gates.status = gate
      const startReq = call('/api/water/start', { id: '86000001' })
      await waitFor(() => gate.started, `water precheck (${mode})`)

      if (mode === 'replace-token') {
        entry.water.token = 'wtok_INPLACE'
      } else {
        const out = await call('/api/water/logout', {})
        assert.equal(out.status, 200)
        assert.equal(entryOf(server).water, null)
      }
      gate.resolve()

      const res = await startReq
      assert.equal(res.status, 409, mode)
      assertNoAccountLeak(res, ['wtok_W1', 'wtok_INPLACE'])
      assert.equal(water.log.startCalls.length, 0, `${mode}: must not send /dev/start after precheck session change`)
      if (mode === 'replace-token') {
        assert.equal(entryOf(server).water.token, 'wtok_INPLACE', 'in-place replaced token must not be cleared by 409')
      } else {
        assert.equal(entryOf(server).water, null)
      }
    }, { wrapFetch: water.wrapFetch })
  }
})

test('water start: logout while ptype=91 is in flight returns 409 and never sends the ptype=21 fallback', async () => {
  const water = createWaterStartMock()
  await withRaceServer(async ({ server, call }) => {
    const login = await call('/api/water/login', { phone: '13800000001', code: '1111' })
    assert.equal(login.status, 200)
    const gate = deferred()
    water.gates.start91 = gate
    const startReq = call('/api/water/start', { id: '86000001' })
    await waitFor(() => gate.started, 'ptype=91 request')
    assert.equal(water.log.startCalls.length, 1)
    assert.equal(water.log.startCalls[0].ptype, '91')

    const out = await call('/api/water/logout', {})
    assert.equal(out.status, 200)
    assert.equal(entryOf(server).water, null)
    gate.resolve()

    const res = await startReq
    assert.equal(res.status, 409)
    assert.equal(water.log.startCalls.length, 1, 'only the already-issued ptype=91 call is allowed')
    assert.equal(water.log.startCalls.some(c => c.ptype === '21'), false, 'logout must block the ptype=21 fallback')
    assert.equal(entryOf(server).water, null)
  }, { wrapFetch: water.wrapFetch })
})

test('water start: stable session falls back from ptype=91 -82 to ptype=21 with the captured token and returns 200', async () => {
  const water = createWaterStartMock()
  await withRaceServer(async ({ server, call }) => {
    const login = await call('/api/water/login', { phone: '13800000001', code: '1111' })
    assert.equal(login.status, 200)
    const res = await call('/api/water/start', { id: '86000001' })
    assert.equal(res.status, 200)
    assert.equal(res.json.ok, true)
    assert.ok(res.json.message.includes('设备已启动'))
    assert.deepEqual(water.log.startCalls.map(c => c.ptype), ['91', '21'])
    assert.ok(water.log.startCalls.every(c => c.token === 'wtok_W1'), 'both control calls must use the captured water token')
    assert.equal(entryOf(server).water.token, 'wtok_W1')
  }, { wrapFetch: water.wrapFetch })
})

test('SF parcel-only login does not mint an identity or return a static segment', async () => {
  const urls = []
  await withRaceServer(async ({ call }) => {
    const res = await call('/api/pickup/sf/login', { phone: '13800000001', code: '482910', parcelsOnly: true })
    assert.equal(res.status, 200)
    assert.equal(res.json.accounts.pickup.sf.connected, true)
    assert.equal(res.json.staticSeg, null)
    assert.equal(urls.length, 1)
    assert.match(urls[0], /loginByMobile$/)
  }, { wrapFetch: () => async url => {
    urls.push(String(url))
    return jsonRes({ success: true }, { headers: { 'Set-Cookie': ['JSESSIONID=mock; Path=/; HttpOnly'] } })
  } })
})
