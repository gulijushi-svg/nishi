import test from 'node:test'
import assert from 'node:assert/strict'
import { TeachingClient, termToXqm, currentSchoolTerm } from '../../pwa/server/teaching.mjs'
import { createServiceFetch, ElectricityClient, PocketClient } from '../../pwa/server/services.mjs'
import { teachingScheduleUpdate, emptyState } from '../../pwa/data.js'
import { createAppServer } from '../../pwa/server/index.mjs'
import { createRelayServer } from '../../pwa/deploy/upstream-relay-server.mjs'

function jsonRes(obj, status = 200, extraHeaders = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: k => extraHeaders[k] ?? (k === 'content-type' ? 'application/json' : null), getSetCookie: () => [] },
    text: async () => JSON.stringify(obj),
    json: async () => obj,
  }
}

test('termToXqm maps 1/2/3 to 3/12/16 and currentSchoolTerm uses Asia/Shanghai calendar', () => {
  assert.equal(termToXqm(1), 3)
  assert.equal(termToXqm(2), 12)
  assert.equal(termToXqm(3), 16)
  // 北京时间 2027-01-15 仍属 2026 学年第 1 学期（即使服务器本地时区为 UTC 月界附近）
  assert.deepEqual(currentSchoolTerm(new Date('2027-01-15T16:30:00Z')), { xnm: 2026, term: 1, xqm: 3 })
  assert.deepEqual(currentSchoolTerm(new Date('2026-12-26T16:34:00Z')), { xnm: 2026, term: 1, xqm: 3 })
})

test('fetchSchedule falls back from pre-selected next semester to current school term', async t => {
  // The portal fixture preselects spring 2027 during the fall 2026 term.
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-26T16:34:00Z') })
  const posted = []
  const mockFetch = async (url, init = {}) => {
    const u = String(url)
    if (u.includes('xskbcx_cxXskbcxIndex.html')) {
      return { status: 200, text: async () => '<select id="xnm"><option value="2026" selected>2026</option></select><select id="xqm"><option value="3">1</option><option value="12" selected>2</option></select>', headers: { get: () => null, getSetCookie: () => [] } }
    }
    if (u.includes('xskbcx_cxXsgrkb.html') || u.includes('xskbcx_cxXsKb.html')) {
      const body = String(init.body || '')
      posted.push(body)
      if (body.includes('xnm=2026&xqm=3')) {
        return jsonRes({
          xsxx: { XH_ID: '202400000001', XM: '测试同学' },
          kbList: [{ kcmc: 'C语言程序设计', xqj: '1', jcs: '1-2', zcd: '4-17周', cdmc: 'C516', xm: '李老师' }],
        })
      }
      // 下学期默认下拉框预选，课表为空
      return jsonRes({ xsxx: { XH_ID: '202400000001', XM: '测试同学' }, kbList: [] })
    }
    throw new Error('unexpected ' + u)
  }
  const c = new TeachingClient(mockFetch)
  const res = await c.fetchSchedule()
  assert.equal(res.xnm, 2026)
  assert.equal(res.term, 1)
  assert.equal(res.student.name, '测试同学')
  assert.equal(res.courses.length, 1)
  assert.equal(res.courses[0].name, 'C语言程序设计')
  // 校历学期第一个请求就命中，不浪费时间请求下学期
  assert.equal(posted[0], 'xnm=2026&xqm=3&kzlx=ck&xsdm=&kclbdm=&kclxdm=')
})

test('fetchSchedule explicit term returns empty courses without throwing, and session expiry throws', async () => {
  const emptyFetch = async () => jsonRes({ xsxx: { XH: '1', XM: 'A' }, kbList: [] })
  const res = await new TeachingClient(emptyFetch).fetchSchedule({ xnm: 2025, term: 1 })
  assert.deepEqual(res.courses, [])
  assert.equal(res.xnm, 2025)

  const expiredFetch = async () => ({ status: 901, text: async () => '', headers: { get: () => null, getSetCookie: () => [] } })
  await assert.rejects(() => new TeachingClient(expiredFetch).fetchSchedule(), /登录已失效/)
})

test('teachingScheduleUpdate preserves local courses when schedule is empty and applies termStart on success', () => {
  const base = { ...emptyState(), termStart: '2026-09-07', weekCount: 18, courses: [{ name: '旧课', place: '', teacher: '', campus: '', dayOfWeek: 1, startPeriod: 1, endPeriod: 2, weeks: [1] }] }
  const keep = teachingScheduleUpdate(base, { xnm: 2026, term: 1, courses: [] }, '')
  assert.equal(keep.patch, null)
  assert.equal(keep.error.length > 0, true)

  const ok = teachingScheduleUpdate(base, { xnm: 2026, term: 1, courses: base.courses }, '', '2026-12-26')
  assert.equal(ok.error, '')
  assert.deepEqual(ok.patch.teachingTerm, { xnm: 2026, term: 1 })
  assert.equal(ok.patch.termStart, '2026-09-07')
  assert.ok(ok.week >= 15)
})

test('createServiceFetch routes only WAF-blocked hosts through relay and unwraps binary body', async () => {
  const seen = []
  const fakeFetch = async (url, init = {}) => {
    seen.push(String(url))
    if (String(url).includes('127.0.0.1:4174')) {
      const req = JSON.parse(init.body)
      assert.equal(req.method, 'POST')
      assert.equal(Buffer.from(req.bodyBase64, 'base64').toString('utf8'), 'a=1')
      return {
        ok: true, status: 200,
        json: async () => ({ status: 200, headers: { 'content-type': 'application/json' }, bodyBase64: Buffer.from('{"ok":true}', 'utf8').toString('base64') }),
      }
    }
    return jsonRes({ direct: true })
  }
  const sf = createServiceFetch(fakeFetch, { relayUrl: 'http://127.0.0.1:4174/forward', relaySecret: 'secret-1234567890123456' })
  const r1 = await sf('https://xqh5.17wanxiao.com/smartWaterAndElectricityService/SWAEEncryptServlet', { method: 'POST', body: 'a=1' })
  assert.deepEqual(await r1.json(), { ok: true })
  const r2 = await sf('https://jwgl.zznu.edu.cn/jwglxt/xtgl/login_slogin.html')
  assert.deepEqual(await r2.json(), { direct: true })
  assert.equal(seen.length, 2)
  assert.match(seen[0], /127\.0\.0\.1:4174/)
})

test('WAF 405 HTML block produces readable Chinese error for electricity and pocket', async () => {
  const wafFetch = async () => ({
    ok: false, status: 405,
    headers: { get: k => (k === 'content-type' ? 'text/html; charset=utf-8' : null) },
    text: async () => '<!doctypehtml><html><body><img src="https://errors.aliyun.com/x.png">blocked</body></html>',
  })
  await assert.rejects(() => new ElectricityClient(wafFetch).fetchRooms('202400000001'), /限制境外服务器 IP/)
  await assert.rejects(() => new PocketClient(wafFetch).resolveZznuSchool(), /限制境外服务器 IP/)
})

test('login API surfaces scheduleError when schedule upstream fails', async () => {
  // 登录成功但课表接口 500 时，API 返回 200 + scheduleError
  const mockFetch = async (url, init = {}) => {
    const u = String(url)
    if (u.includes('login_slogin.html') && (!init.method || init.method === 'GET')) {
      return { status: 200, headers: { get: () => null, getSetCookie: () => ['JSESSIONID=j1; Path=/jwglxt'] }, text: async () => '<input name="csrftoken" value="c1"><input name="mmsfjm" value="0">' }
    }
    if (u.includes('login_slogin.html') && init.method === 'POST') {
      return { status: 302, headers: { get: k => (k === 'location' ? '/jwglxt/xtgl/index_initMenu.html' : null), getSetCookie: () => [] }, text: async () => '' }
    }
    if (u.includes('index_initMenu.html')) {
      return { status: 200, headers: { get: () => null, getSetCookie: () => [] }, text: async () => '<html>menu</html>' }
    }
    if (u.includes('xskbcx_cxXskbcxIndex.html')) {
      return { status: 200, headers: { get: () => null, getSetCookie: () => [] }, text: async () => '<html>kb index</html>' }
    }
    if (u.includes('xskbcx_cxXsgrkb') || u.includes('xskbcx_cxXsKb')) {
      return { status: 500, headers: { get: () => null, getSetCookie: () => [] }, text: async () => 'oops' }
    }
    return jsonRes({ ok: true })
  }
  const server = createAppServer({ fetchImpl: mockFetch })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  try {
    const r = await fetch(base + '/api/teaching/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account: '20240001', password: 'pw' }),
    })
    const j = await r.json()
    assert.equal(r.status, 200)
    assert.equal(j.accounts.teaching.connected, true)
    assert.ok(j.scheduleError.length > 0)
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
})

test('domestic relay server forwards allowlisted upstream end-to-end and rejects abuse', async () => {
  const secret = 'relay-test-secret-0123456789abcdef'
  const upstreamFetch = async (url, init) => {
    assert.equal(url, 'https://xqh5.17wanxiao.com/smartWaterAndElectricityService/SWAEEncryptServlet')
    assert.equal(Buffer.isBuffer(init.body) || typeof init.body === 'string', true)
    return new Response('{"jmData":"abc"}', { status: 200, headers: { 'content-type': 'application/json' } })
  }
  const relay = createRelayServer({ secret, fetchImpl: upstreamFetch })
  await new Promise(resolve => relay.listen(0, '127.0.0.1', resolve))
  const relayUrl = `http://127.0.0.1:${relay.address().port}/forward`
  try {
    const sf = createServiceFetch(fetch, { relayUrl, relaySecret: secret })
    const r = await sf('https://xqh5.17wanxiao.com/smartWaterAndElectricityService/SWAEEncryptServlet', {
      method: 'POST', body: 'jmData=xyz',
    })
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { jmData: 'abc' })

    // 非白名单目标拒绝转发
    const denied = await fetch(relayUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ url: 'https://example.com/', method: 'GET' }),
    })
    assert.equal(denied.status, 403)

    // 错误密钥拒绝访问
    const unauth = await fetch(relayUrl, { method: 'POST', body: '{}' })
    assert.equal(unauth.status, 401)
  } finally {
    await new Promise(resolve => relay.close(resolve))
  }
})
