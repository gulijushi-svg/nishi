import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createAppServer } from '../../pwa/server/index.mjs'
import { rsaEncryptPassword, parseEmptyClassrooms } from '../../pwa/server/teaching.mjs'
import { xuexitongEncrypt, summarizeNotices, parseNotice } from '../../pwa/server/xuexitong.mjs'
import {
  electricityRequestKey, electricityEncrypt, decryptElectricityEnvelope,
  parseElectricityRooms, waterLoginSign, washSignature, pocketXSign,
} from '../../pwa/server/services.mjs'

function makeRes(body, { status = 200, headers = {}, url = '' } = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  const hdr = new Headers(headers)
  const setCookies = Array.isArray(headers['set-cookie']) ? headers['set-cookie'] : (headers['set-cookie'] ? [headers['set-cookie']] : [])
  return {
    ok: status >= 200 && status < 300,
    status,
    url,
    headers: {
      get: k => hdr.get(k),
      getSetCookie: () => setCookies,
    },
    text: async () => text,
    json: async () => JSON.parse(text),
    arrayBuffer: async () => Buffer.from(text, 'utf8'),
  }
}

test('crypto helpers align with native RSA, Xuexitong AES, Electricity AES, Water MD5, Wash SHA256, and Pocket X-Sign', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 })
  const jwk = publicKey.export({ format: 'jwk' })
  // Prepend 0x00 sign byte as Java BigInteger.toByteArray() often does
  const modB64 = Buffer.concat([Buffer.from([0]), Buffer.from(jwk.n, 'base64url')]).toString('base64')
  const expB64 = Buffer.from(jwk.e, 'base64url').toString('base64')
  const encPwd = rsaEncryptPassword('Pass@2026', modB64, expB64)
  const decPwd = crypto.privateDecrypt(
    { key: privateKey, padding: crypto.constants.RSA_PKCS1_PADDING },
    Buffer.from(encPwd, 'base64'),
  ).toString('utf8')
  assert.equal(decPwd, 'Pass@2026')

  const xxtCipher = xuexitongEncrypt('13800138000')
  assert.ok(xxtCipher.length > 16)

  const ts = '1700000001234'
  const rs = 'ABCDEFGHIJ'
  const key = electricityRequestKey(ts, rs)
  assert.equal(key.length, 16)
  const inner = JSON.stringify({ result_: 'true', body: JSON.stringify({ roomlist: [{ roomfullname: '东区3#201', odd: 28.5, used: 112.4, status: '1' }] }) })
  const env = JSON.stringify({ timestamp: ts, randomStr: rs, encryptData: electricityEncrypt(inner, key) })
  const decrypted = decryptElectricityEnvelope(env)
  const parsed = parseElectricityRooms(decrypted)
  assert.equal(parsed.kind, 'success')
  assert.equal(parsed.rooms[0].remainingKwh, 28.5)

  assert.equal(waterLoginSign('13800138000', '1234').length, 32)
  assert.equal(washSignature('/user/info', 'tok', '1700000').length, 64)

  const signB64 = pocketXSign(1700000000, 'ECHO1234')
  const rawBuf = Buffer.from(signB64, 'base64')
  const iv = rawBuf.subarray(0, 16)
  const enc = rawBuf.subarray(16)
  const pkKey = Buffer.from([0x79, 0x79, 0x00, 0x13, 0x05, 0x31, 0x02, 0x2b, 0x0d, 0x11, 0x0b, 0x09, 0x04, 0x1d, 0x3c, 0x0b])
  const dec = crypto.createDecipheriv('aes-128-cbc', pkKey, iv)
  const plain = JSON.parse(Buffer.concat([dec.update(enc), dec.final()]).toString('utf8'))
  assert.equal(plain.echo, 'ECHO1234')
  assert.equal(plain.client, 'android')
})

test('parseEmptyClassrooms filters non-regular rooms and groups by building', () => {
  const groups = parseEmptyClassrooms({
    items: [
      { cd_id: '1', cdbh: 'A201', cdmc: '明理楼 A-201', lh: 'ML', jxlmc: '明理楼', xqh_id: '2', xqmc: '东校区', cdlbmc: '多媒体教室', zws: 80, lch: '2' },
      { cd_id: '2', cdbh: 'A105', cdmc: '明理楼 A-105', lh: 'ML', jxlmc: '明理楼', xqh_id: '2', xqmc: '东校区', cdlbmc: '多媒体教室', zws: 60, lch: '1' },
      { cd_id: '3', cdbh: 'L501', cdmc: '明科楼 机房501', lh: 'MK', jxlmc: '明科楼', xqh_id: '2', xqmc: '东校区', cdlbmc: '计算机机房', zws: 50, lch: '5' },
    ],
  }, { campusId: '2', regularOnly: true })
  assert.equal(groups.length, 1)
  assert.equal(groups[0].buildingName, '明理楼')
  assert.equal(groups[0].count, 2)
  assert.equal(groups[0].rooms[0].name, '明理楼 A-105')
})

test('summarizeNotices merges duplicate task reminders and extracts schedule changes', () => {
  const n1 = parseNotice({
    idCode: 'n1',
    title: '作业发布提醒',
    content: '课程名称：数据结构\n作业名称：二叉树实验\n截止时间：2026-10-30 23:59',
    completeTime: '2026-10-25 10:00',
    attachment: JSON.stringify([{ att_web: { title: '二叉树实验', url: 'https://mooc.chaoxing.com/work?taskrefId=abc123', examOrWork: 'work' } }]),
  })
  const n2 = parseNotice({
    idCode: 'n2',
    title: '作业催交通知',
    content: '课程名称：数据结构\n你的作业仍未提交！',
    completeTime: '2026-10-29 10:00',
    attachment: JSON.stringify([{ att_web: { title: '二叉树实验', url: 'https://mooc.chaoxing.com/work?taskrefId=abc123', examOrWork: 'work' } }]),
  })
  const n3 = parseNotice({
    idCode: 'n3',
    title: '调课通知',
    content: '课程名称：高等数学\n本周课程改到周四第3-4节，地点：明理楼 B-202',
    completeTime: '2026-10-26 09:00',
  })
  const summary = summarizeNotices([n1, n2, n3])
  assert.equal(summary.tasks.length, 1)
  assert.equal(summary.tasks[0].reminderCount, 2)
  assert.equal(summary.tasks[0].notSubmitted, true)
  assert.equal(summary.changes.length, 1)
  assert.equal(summary.changes[0].kind, 'MOVE')
  assert.equal(summary.changes[0].toDay, 4)
  assert.equal(summary.changes[0].toStartPeriod, 3)
  assert.equal(summary.changes[0].toEndPeriod, 4)
})

test('integrated HTTP server exposes all /api routes and blocks /server/* static access', async () => {
  const { publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 })
  const jwk = publicKey.export({ format: 'jwk' })
  const modB64 = Buffer.from(jwk.n, 'base64url').toString('base64')
  const expB64 = Buffer.from(jwk.e, 'base64url').toString('base64')

  const mockFetch = async (url, init = {}) => {
    const u = String(url)
    if (u.includes('login_slogin.html') && (!init.method || init.method === 'GET')) {
      return makeRes('<form><input name="csrftoken" value="tok123"><input name="mmsfjm" value="1"></form>', {
        headers: { 'set-cookie': 'JSESSIONID=abc; Path=/jwglxt' },
      })
    }
    if (u.includes('login_getPublicKey.html')) return makeRes({ modulus: modB64, exponent: expB64 })
    if (u.includes('login_slogin.html') && init.method === 'POST') {
      return makeRes('', { status: 302, headers: { location: '/jwglxt/xtgl/index_initMenu.html', 'set-cookie': 'route=r1; Path=/' } })
    }
    if (u.includes('index_initMenu.html')) return makeRes('<html><title>教务系统</title></html>')
    if (u.includes('xskbcx_cxXskbcxIndex.html')) return makeRes('<select id="xnm"><option value="2026" selected>2026</option></select><select id="xqm"><option value="3" selected>1</option></select>')
    if (u.includes('xskbcx_cxXsgrkb.html')) {
      return makeRes({
        xsxx: { XH_ID: '20240001', XM: '测试同学' },
        kbList: [{ kcmc: '操作系统', xqj: '2', jcs: '1-2', zcd: '1-16周', cdmc: '明科楼 301', xm: '张老师' }],
      })
    }
    if (u.includes('cjcx_cxXsgrcj.html')) {
      return makeRes({ items: [{ kcmc: '操作系统', cj: '92', xf: '4', jd: '4.2' }] })
    }
    if (u.includes('kscx_cxXsksxxIndex.html')) {
      return makeRes({ items: [{ kcmc: '操作系统', kssj: '2026-12-30 09:00-11:00', cdmc: '明理楼 A-201', cdxqmc: '东校区', zwh: '18', ksmc: '期末考试' }] })
    }
    if (u.includes('cdjy_cxKxcdlb.html')) {
      return makeRes({ items: [{ cd_id: '1', cdbh: 'A201', cdmc: '明理楼 A-201', lh: 'ML', jxlmc: '明理楼', xqh_id: '2', xqmc: '东校区', cdlbmc: '多媒体教室', zws: 80, lch: '2' }] })
    }
    if (u.includes('passport2.chaoxing.com/fanyalogin')) {
      return makeRes({ status: true }, { headers: { 'set-cookie': 'UID=99; Domain=.chaoxing.com; Path=/' } })
    }
    if (u.includes('notice.chaoxing.com/pc/notice/getNoticeList')) {
      return makeRes({ status: true, notices: { lastPage: true, list: [{ idCode: 'm1', title: '实验报告', content: '请提交实验报告', completeTime: '2026-10-20 12:00' }] } })
    }
    if (u.includes('SWAEEncryptServlet')) {
      return makeRes({ roomlist: [{ roomfullname: '东区5#302', odd: 42.5, used: 80.1, status: '1' }] })
    }
    if (u.includes('i.ilife798.com/api/v1/acc/login?')) return makeRes({ code: 0, data: { al: { token: 'wtok' } } })
    if (u.includes('i.ilife798.com/api/v1/ui/app/master')) return makeRes({ code: 0, data: { account: '138', favos: [{ id: 'DEV01', name: '东区3楼饮水机' }] } })
    if (u.includes('i.ilife798.com/api/v1/ui/app/dev/status')) return makeRes({ code: 0, data: { device: { id: 'DEV01', status: 1, gene: { status: 99 } } } })
    if (u.includes('i.ilife798.com/api/v1/dev/start')) return makeRes({ code: 0 })
    if (u.includes('userapi.qiekj.com/user/reg')) return makeRes({ code: 0, data: { token: 'washtok' } })
    if (u.includes('userapi.qiekj.com/user/info')) return makeRes({ code: 0, data: { id: 'u1', phone: '13800138000', balance: '12.50' } })
    if (u.includes('userapi.qiekj.com/goods/latestUsed')) return makeRes({ code: 0, data: [] })
    if (u.includes('userapi.qiekj.com/order/list')) return makeRes({ code: 0, data: { items: [] } })
    if (u.includes('apis.pocketuni.net/uc/school/list')) return makeRes({ code: '0', data: [{ id: '510', name: '郑州师范学院' }] })
    if (u.includes('apis.pocketuni.net/uc/user/login')) return makeRes({ code: '0', data: { token: 'ptok', sid: '510', baseUserInfo: { id: '100', realname: '测试同学', username: '20240001' } } })
    if (u.includes('apis.pocketuni.net/apis/user/pc-info')) return makeRes({ code: '0', data: { credit: '6.5', cx: '100', puAmount: '30' } })
    if (u.includes('apis.pocketuni.net/apis/activity/list')) return makeRes({ code: '0', data: { list: [{ id: 88, name: '迎新晚会', address: '大学生活动中心', credit: '0.5' }] } })
    return makeRes({ ok: false }, { status: 404 })
  }

  const server = createAppServer({ fetchImpl: mockFetch })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`
  let cookie = ''

  const call = async (p, body) => {
    const r = await fetch(base + p, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const sc = r.headers.get('set-cookie')
    if (sc) cookie = sc.split(';')[0]
    return { status: r.status, json: await r.json() }
  }

  try {
    // Static security: server source must NOT be served
    const blocked = await fetch(base + '/server/index.mjs')
    assert.equal(blocked.status, 404)

    const st = await call('/api/status')
    assert.equal(st.status, 200)
    assert.ok(cookie.startsWith('nishi_sid='))

    // 1. Teaching login + grades + classroom
    const tl = await call('/api/teaching/login', { account: '20240001', password: 'secret' })
    assert.equal(tl.status, 200)
    assert.equal(tl.json.schedule.courses[0].name, '操作系统')

    const gr = await call('/api/teaching/grades', {})
    assert.equal(gr.json.grades[0].title, '操作系统')

    const ex = await call('/api/teaching/exams', {})
    assert.equal(ex.json.exams[0].seat, '18')

    const ka = await call('/api/teaching/keepalive', {})
    assert.equal(ka.json.alive, true)

    const cr = await call('/api/teaching/classroom/query', { week: 1, weekday: 1, periods: [1, 2] })
    assert.equal(cr.json.totalRooms, 1)

    // 2. Xuexitong login + notices
    const xl = await call('/api/xuexitong/login', { account: '13800138000', password: 'secret' })
    assert.equal(xl.json.notices.notices[0].title, '实验报告')

    // 3. Electricity
    const el = await call('/api/electricity/rooms', { account: '20240001' })
    assert.equal(el.json.rooms[0].remainingKwh, 42.5)

    // 4. Water
    const wl = await call('/api/water/login', { phone: '13800138000', code: '1234' })
    assert.equal(wl.json.devices[0].id, 'DEV01')
    const ws = await call('/api/water/start', { id: 'DEV01' })
    assert.equal(ws.json.ok, true)

    // 5. Wash
    const washRes = await call('/api/wash/login', { phone: '13800138000', code: '1234' })
    assert.equal(washRes.json.data.user.balance, '12.50')

    // 6. PU Pocket
    const pk = await call('/api/pocket/login', { account: '20240001', password: 'secret' })
    assert.equal(pk.json.ok, true)
    const ov = await call('/api/pocket/overview', { kind: '校园活动' })
    assert.equal(ov.json.stats.credit, '6.5')
    assert.equal(ov.json.activities[0].name, '迎新晚会')
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
})

test('encrypted session persistence survives server restart, and admin/feedback/probe APIs work', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nishi-pwa-test-'))
  const adminToken = 'secret-admin-token-2026'
  const mockFetch = async url => {
    const u = String(url)
    if (u.includes('i.ilife798.com/api/v1/acc/login?')) return makeRes({ code: 0, data: { al: { token: 'wtok-persisted' } } })
    if (u.includes('i.ilife798.com/api/v1/ui/app/master')) return makeRes({ code: 0, data: { account: '138', favos: [] } })
    if (u.includes('SWAEEncryptServlet')) return makeRes({ zonelist: [{ zoneid: 1, zonename: '东校区' }] })
    return makeRes('ok', { status: 200 })
  }

  let savedCookie = ''
  try {
    // Boot #1: login water + submit feedback + flush to disk
    const s1 = createAppServer({ fetchImpl: mockFetch, dataDir: tmpDir, adminToken })
    await new Promise(resolve => s1.listen(0, '127.0.0.1', resolve))
    const base1 = `http://127.0.0.1:${s1.address().port}`
    try {
      // Static security: deploy/ and .data/ must never be served
      assert.equal((await fetch(base1 + '/deploy/Caddyfile')).status, 404)
      assert.equal((await fetch(base1 + '/.data/admin.token')).status, 404)

      const loginRes = await fetch(base1 + '/api/water/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '13800138000', code: '1234' }),
      })
      assert.equal(loginRes.status, 200)
      savedCookie = loginRes.headers.get('set-cookie').split(';')[0]

      const fbRes = await fetch(base1 + '/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: savedCookie },
        body: JSON.stringify({ category: '喝水/洗衣', message: '希望能加扫码绑机' }),
      })
      const fbJson = await fbRes.json()
      assert.equal(fbJson.ok, true)
      assert.equal(fbJson.items.length, 1)

      s1.store.flush()
    } finally {
      await new Promise(resolve => s1.close(resolve))
    }

    // Verify sessions.enc does NOT contain plaintext token
    const rawEnc = fs.readFileSync(path.join(tmpDir, 'sessions.enc'), 'utf8')
    assert.ok(!rawEnc.includes('wtok-persisted'))

    // Boot #2: new server instance reading same dataDir restores session & feedback
    const s2 = createAppServer({ fetchImpl: mockFetch, dataDir: tmpDir, adminToken })
    await new Promise(resolve => s2.listen(0, '127.0.0.1', resolve))
    const base2 = `http://127.0.0.1:${s2.address().port}`
    try {
      const boot = await fetch(base2 + '/api/bootstrap', { headers: { Cookie: savedCookie } }).then(r => r.json())
      assert.equal(boot.accounts.water.connected, true)
      assert.equal(boot.accounts.water.phone, '13800138000')

      // Admin API rejects missing token
      const unauth = await fetch(base2 + '/api/admin/overview')
      assert.equal(unauth.status, 401)

      // Admin API returns overview, probes 6 upstreams, publishes announcement, replies to ticket
      const admHdr = { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' }
      const ov = await fetch(base2 + '/api/admin/overview', { headers: admHdr }).then(r => r.json())
      assert.equal(ov.ok, true)
      assert.ok(ov.dau >= 1)
      assert.equal(ov.openTickets, 1)

      const probe = await fetch(base2 + '/api/admin/probe', { method: 'POST', headers: admHdr, body: '{}' }).then(r => r.json())
      assert.equal(probe.probe.items.length, 6)
      assert.ok(probe.probe.items.every(it => it.ok))

      const ann = await fetch(base2 + '/api/admin/announcements', {
        method: 'POST',
        headers: admHdr,
        body: JSON.stringify({ title: '停水维护通知', summary: '今晚 23:00 检修', level: 'warn', active: true }),
      }).then(r => r.json())
      assert.equal(ann.ok, true)

      const ticketId = ov.feedback[0].id
      const reply = await fetch(base2 + '/api/admin/feedback/reply', {
        method: 'POST',
        headers: admHdr,
        body: JSON.stringify({ id: ticketId, text: '已上线摄像头扫码功能！' }),
      }).then(r => r.json())
      assert.equal(reply.ticket.status, 'replied')
      assert.equal(reply.ticket.messages.length, 2)
    } finally {
      await new Promise(resolve => s2.close(resolve))
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('water routes: fromScan is passed to bindDevice and post-auth fetchDevices failures preserve session/list (or 401 on expiry)', async () => {
  const urls = []
  const state = { masterMode: 'ok' }
  const mockFetch = async (url) => {
    const u = String(url)
    urls.push(u)
    if (u.includes('i.ilife798.com/api/v1/acc/login?')) {
      return makeRes({ code: 0, data: { al: { token: 'wtok-water-route-test' } } })
    }
    if (u.includes('i.ilife798.com/api/v1/ui/app/master')) {
      if (state.masterMode === '500') return makeRes({ code: 500, msg: 'server error' }, { status: 500 })
      if (state.masterMode === 'expired') return makeRes({ code: -99, msg: '登录已过期' })
      return makeRes({ code: 0, data: { account: '138', favos: [{ id: 'DEV01', name: '东区3楼饮水机' }, { id: 'DEV99001', name: '扫码新机器' }] } })
    }
    if (u.includes('i.ilife798.com/api/v1/qr/use')) {
      return makeRes({ code: 0, data: { dev: { id: 'DEV99001' } } })
    }
    if (u.includes('i.ilife798.com/api/v1/dev/favo')) {
      return makeRes({ code: 0 })
    }
    return makeRes({ ok: false }, { status: 404 })
  }

  const server = createAppServer({ fetchImpl: mockFetch })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  let cookie = ''
  const call = async (p, body) => {
    const r = await fetch(base + p, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const sc = r.headers.get('set-cookie')
    if (sc) cookie = sc.split(';')[0]
    return { status: r.status, json: await r.json() }
  }

  try {
    const wl = await call('/api/water/login', { phone: '13800138000', code: '1234' })
    assert.equal(wl.status, 200)
    assert.equal(wl.json.accounts.water.connected, true)
    assert.equal(wl.json.devices.length, 2)

    // 1. fromScan: true -> resolves QR serial through /qr/use and binds real device id
    urls.length = 0
    const bindScan = await call('/api/water/bind', { id: 'SCAN_SERIAL_001', fromScan: true })
    assert.equal(bindScan.status, 200)
    assert.equal(bindScan.json.ok, true)
    assert.equal(bindScan.json.id, 'DEV99001')
    assert.ok(Array.isArray(bindScan.json.devices))
    assert.equal(bindScan.json.refreshFailed, undefined)
    assert.ok(urls.some(u => u.includes('/qr/use?id=SCAN_SERIAL_001')), 'scan bind queries /qr/use')
    assert.ok(urls.some(u => u.includes('/dev/favo?did=DEV99')), 'scan bind favorites resolved device')

    // Manual short numeric id without fromScan skips /qr/use
    urls.length = 0
    const bindManual = await call('/api/water/bind', { id: '123456', fromScan: false })
    assert.equal(bindManual.status, 200)
    assert.equal(bindManual.json.id, '123456')
    assert.ok(!urls.some(u => u.includes('/qr/use')), 'manual short numeric bind does not query /qr/use')

    // 2. Non-session fetchDevices failure after bind -> 200 with devices:null and refreshFailed:true, water stays connected
    state.masterMode = '500'
    const bindRefreshFail = await call('/api/water/bind', { id: 'DEV99001', fromScan: false })
    assert.equal(bindRefreshFail.status, 200)
    assert.equal(bindRefreshFail.json.ok, true)
    assert.equal(bindRefreshFail.json.id, 'DEV99001')
    assert.equal(bindRefreshFail.json.devices, null)
    assert.equal(bindRefreshFail.json.refreshFailed, true)
    const bootAfterFail = await call('/api/bootstrap', undefined)
    assert.equal(bootAfterFail.json.accounts.water.connected, true, 'non-session refresh failure must not log out water')

    // Login post-fetch non-session failure also returns devices:null + refreshFailed:true and keeps session
    const loginRefreshFail = await call('/api/water/login', { phone: '13800138000', code: '1234' })
    assert.equal(loginRefreshFail.status, 200)
    assert.equal(loginRefreshFail.json.devices, null)
    assert.equal(loginRefreshFail.json.refreshFailed, true)
    assert.equal(loginRefreshFail.json.accounts.water.connected, true)

    // 3. Session expiry during post-bind fetchDevices propagates 401 and clears session.water
    state.masterMode = 'expired'
    const bindExpired = await call('/api/water/bind', { id: 'DEV99001', fromScan: false })
    assert.equal(bindExpired.status, 401)
    assert.equal(bindExpired.json.accounts.water.connected, false, 'water 401 body includes accounts')
    const bootAfterExpired = await call('/api/bootstrap', undefined)
    assert.equal(bootAfterExpired.json.accounts.water.connected, false)

    // Session expiry during post-login fetchDevices also returns 401 and leaves water disconnected
    const loginExpired = await call('/api/water/login', { phone: '13800138000', code: '1234' })
    assert.equal(loginExpired.status, 401)
    assert.equal(loginExpired.json.accounts.water.connected, false, 'water login expiry 401 body includes accounts')
    const bootAfterLoginExpired = await call('/api/bootstrap', undefined)
    assert.equal(bootAfterLoginExpired.json.accounts.water.connected, false)
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
})

test('water /api/water/start: concurrent starts return one 200 and one 429 (no double upstream start), 401 carries accounts', async () => {
  let statusInFlight = 0
  let maxStatusInFlight = 0
  let startCalls = 0
  const mockFetch = async (url) => {
    const u = String(url)
    if (u.includes('i.ilife798.com/api/v1/acc/login?')) {
      return makeRes({ code: 0, data: { al: { token: 'wtok-concurrent-start' } } })
    }
    if (u.includes('i.ilife798.com/api/v1/ui/app/master')) {
      return makeRes({ code: 0, data: { account: '138', favos: [{ id: 'DEV01', name: '东区3楼饮水机' }] } })
    }
    if (u.includes('i.ilife798.com/api/v1/ui/app/dev/status')) {
      statusInFlight++
      maxStatusInFlight = Math.max(maxStatusInFlight, statusInFlight)
      await new Promise(r => setTimeout(r, 40))
      statusInFlight--
      return makeRes({ code: 0, data: { device: { id: 'DEV01', status: 1, gene: { status: 99 } } } })
    }
    if (u.includes('i.ilife798.com/api/v1/dev/start')) {
      startCalls++
      return makeRes({ code: 0 })
    }
    return makeRes({ ok: false }, { status: 404 })
  }

  const server = createAppServer({ fetchImpl: mockFetch })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  let cookie = ''
  const call = async (p, body) => {
    const r = await fetch(base + p, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const sc = r.headers.get('set-cookie')
    if (sc) cookie = sc.split(';')[0]
    return { status: r.status, json: await r.json() }
  }

  try {
    // Unauthenticated 401 early guard includes authoritative accounts summary
    const anonStart = await call('/api/water/start', { id: 'DEV01' })
    assert.equal(anonStart.status, 401)
    assert.equal(anonStart.json.accounts.water.connected, false)
    const anonDevices = await call('/api/water/devices', undefined)
    assert.equal(anonDevices.status, 401)
    assert.equal(anonDevices.json.accounts.water.connected, false)

    const login = await call('/api/water/login', { phone: '13800138000', code: '1234' })
    assert.equal(login.status, 200)
    assert.equal(login.json.accounts.water.connected, true)

    const [r1, r2] = await Promise.all([
      call('/api/water/start', { id: 'DEV01' }),
      call('/api/water/start', { id: 'DEV01' }),
    ])
    const statuses = [r1.status, r2.status].sort((a, b) => a - b)
    assert.deepEqual(statuses, [200, 429], 'exactly one 200 and one 429 on concurrent start')
    assert.equal(startCalls, 1, 'upstream /dev/start issued exactly once')
    assert.equal(maxStatusInFlight, 1, 'second concurrent start rejected before upstream status precheck')
    const rejected = r1.status === 429 ? r1 : r2
    assert.equal(typeof rejected.json.retryAfterSec, 'number')
    assert.equal(rejected.json.accounts, undefined, '429 must NOT attach session-clearing accounts or 401')
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
})
