import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import {
  washDirectSignature, handleDirectServiceApi, localServiceAccounts, withLocalServiceAccounts, setWashSession, parsePocketQr,
} from '../../pwa/src/directClients.ts'
import { washSignature, electricityRequestKey, electricityEncrypt, ElectricityClient } from '../../pwa/server/services.mjs'

test('ElectricityClient forwards to NISHI_ELEC_FUNCTION_URL when configured', async () => {
  const calls = []
  const fnFetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body), headers: init.headers, redirect: init.redirect })
    return new Response(JSON.stringify({ ok: true, kind: 'success', rooms: [{ roomName: 'X#101', remainingKwh: 50, usedKwh: 10, isPoweredOn: true }], items: [{ id: 1, name: '西区' }] }), { status: 200 })
  }
  const functionToken = 'test-only-token-01234567890123456789'
  const ec = new ElectricityClient(fnFetch, { functionUrl: 'https://example-fc.fcapp.run/', functionToken })
  const r = await ec.fetchRooms('20240001')
  assert.equal(r.rooms[0].remainingKwh, 50)
  const z = await ec.zones('20240001')
  assert.equal(z[0].name, '西区')
  assert.equal(calls[0].url, 'https://example-fc.fcapp.run/')
  assert.equal(calls[0].body.action, 'rooms')
  assert.equal(calls[0].headers['X-Nishi-Token'], functionToken)
  assert.equal(calls[0].redirect, 'error')
})
import { handleElectricityAction } from '../../pwa/deploy/electricity-fc-function.mjs'
import { getWashPayLaunch, washOrderStatusText, isWashPaidStatus } from '../../pwa/src/washPay.ts'

test('wash pay launch distinguishes H5 cashier URL from SDK orderString and maps statuses', () => {
  const sdkParam = 'app_id=2024&biz_content=%7B%7D&method=alipay.trade.app.pay&sign=a%2Bb%3D'
  const launch = getWashPayLaunch(sdkParam)
  assert.equal(launch.reliable, false)
  assert.equal(launch.directUrl, '')
  assert.match(launch.tryScheme, /^alipays:\/\/platformapi\/startapp\?appId=20000067&orderString=/)
  assert.match(launch.tryScheme, /orderString=/)

  const h5 = getWashPayLaunch('https://openapi.alipay.com/gateway.do?method=alipay.trade.wap.pay&sign=x')
  assert.equal(h5.reliable, true)
  assert.equal(h5.directUrl.startsWith('https://openapi.alipay.com/'), true)

  assert.equal(washOrderStatusText(0), '待支付')
  assert.equal(washOrderStatusText(1), '已超时')
  assert.equal(washOrderStatusText(2), '已支付')
  assert.equal(washOrderStatusText(3), '已完成')
  assert.equal(isWashPaidStatus(2), true)
  assert.equal(isWashPaidStatus(0), false)
})

function installMemoryStorage() {
  const map = new Map()
  globalThis.localStorage = {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
  }
}

function mockJsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } })
}

test('browser wash SHA-256 signature matches native/server signature', async () => {
  assert.equal(await washDirectSignature('/user/info', 'tok', '1700000'), washSignature('/user/info', 'tok', '1700000'))
})

test('wash direct client calls official host directly and manages local session', async () => {
  installMemoryStorage()
  const calls = []
  const origFetch = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), headers: init.headers || {}, body: String(init.body || '') })
    if (String(url).endsWith('/user/reg')) return mockJsonResponse({ code: 0, data: { token: 'w-tok-1' } })
    if (String(url).endsWith('/user/info')) return mockJsonResponse({ code: 0, data: { id: 7, phone: '13800138000', balance: '9.80' } })
    if (String(url).endsWith('/goods/latestUsed')) return mockJsonResponse({ code: 0, data: [{ goodsId: 55, goodsName: '东3洗衣机', workStatus: 1 }] })
    if (String(url).endsWith('/order/list')) return mockJsonResponse({ code: 0, data: { items: [] } })
    throw new Error('unexpected ' + url)
  }
  try {
    const login = await handleDirectServiceApi('/api/wash/login', { phone: '13800138000', code: '123456' })
    assert.equal(login.ok, true)
    assert.equal(login.data.user.balance, '9.80')
    assert.equal(login.data.devices[0].goodsId, 55)
    assert.ok(calls.every(c => c.url.startsWith('https://userapi.qiekj.com/')))
    assert.ok(calls[0].headers.sign && calls[0].headers.channel === 'android_app')
    assert.equal(localServiceAccounts().wash.connected, true)

    const merged = withLocalServiceAccounts({ teaching: { connected: true, account: '123' }, wash: { connected: false } })
    assert.equal(merged.wash.connected, true)
    assert.equal(merged.teaching.connected, true)

    await handleDirectServiceApi('/api/wash/logout', {})
    assert.equal(localServiceAccounts().wash.connected, false)
  } finally {
    globalThis.fetch = origFetch
    delete globalThis.localStorage
  }
})

test('pocket direct client omits X-Sign header and sends Bearer Authorization after login', async () => {
  installMemoryStorage()
  const calls = []
  const origFetch = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), headers: init.headers || {} })
    if (String(url).includes('/uc/school/list')) {
      return mockJsonResponse({ code: 0, data: { list: [{ id: 204033791164416, name: '郑州师范学院' }] } })
    }
    if (String(url).endsWith('/uc/user/login')) {
      return mockJsonResponse({ code: 0, data: { token: 'pu-lut', sid: '204033791164416', baseUserInfo: { id: '99', username: '20240001', realname: '测试' } } })
    }
    if (String(url).endsWith('/apis/user/pc-info')) {
      return mockJsonResponse({ code: 0, data: { credit: '3.5', cx: '98', puAmount: '12' } })
    }
    if (String(url).endsWith('/apis/activity/list')) {
      return mockJsonResponse({ code: 0, data: { list: [{ id: 1, name: '迎新活动', credit: '0.5', startTime: '2026-12-27 15:00' }] } })
    }
    if (String(url).includes('/apis/todo/')) {
      return mockJsonResponse({ code: 0, data: { total: 2, list: [{ id: 2, name: '待签活动', credit: '0.2' }] } })
    }
    if (String(url).endsWith('/apis/tribe/list')) {
      return mockJsonResponse({ code: 0, data: { list: [{ id: 77, name: '计算机协会', categoryName: '学术科技', memberCount: 120 }] } })
    }
    if (String(url).endsWith('/apis/msg/notify/list')) {
      return mockJsonResponse({ code: 0, data: { list: [{ id: 10, title: '签到提醒', content: '请按时签到', createTime: '2026-12-27 14:00', activityId: 1 }] } })
    }
    if (String(url).endsWith('/apis/msg/list')) {
      return mockJsonResponse({ code: 0, data: { list: [] } })
    }
    if (String(url).endsWith('/apis/activity/info')) {
      return mockJsonResponse({ code: 0, data: { id: 1, name: '迎新活动', credit: '0.5', content: '<p>欢迎参加</p>' } })
    }
    if (String(url).endsWith('/apis/activity/sign/result')) {
      return mockJsonResponse({ code: 0, data: { signInTime: '2026-12-27 15:02', statusName: '已签到' } })
    }
    if (String(url).endsWith('/apis/activity/news/list')) {
      return mockJsonResponse({ code: 0, data: { list: [{ id: 5, title: '地点变更', content: '改为东区礼堂' }] } })
    }
    if (String(url).endsWith('/apis/activity/evaluate/add') || String(url).endsWith('/apis/activity/signIn')) {
      return mockJsonResponse({ code: 0, message: '操作成功' })
    }
    throw new Error('unexpected ' + url)
  }
  try {
    const r = await handleDirectServiceApi('/api/pocket/login', { account: '20240001', password: 'pw' })
    assert.equal(r.needsSms, false)
    const ov = await handleDirectServiceApi('/api/pocket/overview', { kind: '校园活动' })
    assert.equal(ov.stats.credit, '3.5')
    assert.equal(ov.stats.signInTodo, 2)
    assert.equal(ov.profile.uid, '99')
    assert.equal(ov.activities[0].name, '迎新活动')
    const cal = await handleDirectServiceApi('/api/pocket/calendar', { year: 2026, month: 12 })
    assert.equal(cal.activities.length, 1)
    const tr = await handleDirectServiceApi('/api/pocket/tribes', { title: '计算机' })
    assert.equal(tr.tribes[0].name, '计算机协会')
    const msgs = await handleDirectServiceApi('/api/pocket/messages', {})
    assert.equal(msgs.messages[0].title, '签到提醒')
    const det = await handleDirectServiceApi('/api/pocket/activity', { id: 1 })
    assert.equal(det.detail.signRecord.statusText, '已签到')
    assert.equal(det.detail.notices[0].title, '地点变更')
    assert.equal((await handleDirectServiceApi('/api/pocket/action', { id: 1, event: 'evaluate', star: 5, input: '很好' })).ok, true)
    assert.equal((await handleDirectServiceApi('/api/pocket/action', { id: 1, event: 'scanSignIn', mid: '99' })).ok, true)
    assert.equal(parsePocketQr('xyhui://user/99/1700000000/%E6%B5%8B%E8%AF%95').name, '测试')
    assert.equal(parsePocketQr('xyhui://activity/12345/1700000000').activityId, 12345)
    assert.equal(parsePocketQr('https://h5.pocketuni.net/share/activityDetail?activityId=888').activityId, 888)
    const pcCall = calls.find(c => c.url.endsWith('/apis/user/pc-info'))
    assert.equal(pcCall.headers['X-Sign'], undefined)
    assert.equal(pcCall.headers.Authorization, 'Bearer pu-lut:204033791164416')
    assert.equal(localServiceAccounts().pocket.connected, true)
  } finally {
    globalThis.fetch = origFetch
    delete globalThis.localStorage
  }
})

test('electricity FC cloud function encrypts jmData and decrypts live envelope format', async () => {
  const origFetch = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    const params = new URLSearchParams(String(init.body))
    const jmData = params.get('jmData')
    const ts = params.get('timestamp')
    const rs = params.get('randomStr')
    assert.ok(jmData && ts && rs, 'must send jmData field')
    // 解密请求明文验证内部 param.account
    const key = electricityRequestKey(ts, rs)
    const clear = crypto.createDecipheriv('aes-128-ecb', Buffer.from(key), null)
    const plain = Buffer.concat([clear.update(Buffer.from(jmData, 'base64')), clear.final()]).toString('utf8')
    assert.match(plain, /"customercode":"510"/)
    // 按线上真实格式返回加密响应（信封里含 code_:0 与 result_:'true'）
    const inner = JSON.stringify({ result_: 'true', code_: 0, body: JSON.stringify({ roomfullname: '东区5#302', detaillist: [{ odd: '88.5', use: '12.5', status: '1' }], roomverify: 'rv1' }) })
    const rTs = '1700000000123'
    const rRs = 'ZZZZZZZZZZ'
    const respBody = { jmData: electricityEncrypt(inner, electricityRequestKey(rTs, rRs)), timestamp: rTs, randomStr: rRs }
    return new Response(JSON.stringify(respBody), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  try {
    const out = await handleElectricityAction('rooms', { account: '20240001' })
    assert.equal(out.kind, 'success')
    assert.equal(out.rooms[0].remainingKwh, 88.5)
    assert.equal(out.rooms[0].usedKwh, 12.5)
  } finally {
    globalThis.fetch = origFetch
  }
})
