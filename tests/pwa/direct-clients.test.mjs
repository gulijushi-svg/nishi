import { mockWashBatch } from './wash-fixtures.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import {
  washDirectSignature, handleDirectServiceApi, localServiceAccounts, withLocalServiceAccounts, setWashSession, parsePocketQr,
  parseWashOfficialAddons, getWashSession, getPendingWashTrade, reconcilePendingWashTrade, isWashDeviceFree,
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
import { getWashPayLaunch, washOrderStatusText, isWashPaidStatus, isWashExpiredStatus } from '../../pwa/src/washPay.ts'

test('wash pay launch uses appId 20000067 url= bridge page and preserves SDK orderStr byte-for-byte', () => {
  const sdkParam = 'app_id=2024&biz_content=%7B%22total_amount%22%3A%223.50%22%7D&method=alipay.trade.app.pay&sign=a+b%2Bc%3D'
  const launch = getWashPayLaunch(sdkParam)
  assert.equal(launch.reliable, true)
  assert.equal(launch.directUrl, '')
  assert.equal(launch.amount, '3.50')
  assert.match(launch.tryScheme, /^alipays:\/\/platformapi\/startapp\?appId=20000067&startMultApp=YES&url=/)
  assert.ok(!launch.tryScheme.includes('orderString='))
  const bridgeUrl = new URL(decodeURIComponent(launch.tryScheme.split('&url=')[1]))
  assert.equal(bridgeUrl.pathname, '/alipay-cashier.html')
  assert.equal(bridgeUrl.hash.length > 1, true)
  const hashParams = new URLSearchParams(bridgeUrl.hash.slice(1))
  assert.equal(hashParams.get('orderStr'), sdkParam)
  assert.equal(hashParams.get('amount'), '3.50')

  const h5 = getWashPayLaunch('https://openapi.alipay.com/gateway.do?method=alipay.trade.wap.pay&sign=x')
  assert.equal(h5.reliable, true)
  assert.equal(h5.directUrl.startsWith('https://openapi.alipay.com/'), true)

  assert.equal(washOrderStatusText(0), '待支付')
  assert.equal(washOrderStatusText(1), '已超时')
  assert.equal(washOrderStatusText(2), '已支付')
  assert.equal(washOrderStatusText(3), '已完成')
  assert.equal(washOrderStatusText(4), '已取消')
  assert.equal(washOrderStatusText(99), '订单 99')
  assert.equal(isWashExpiredStatus(1), true)
  assert.equal(isWashExpiredStatus(4), true)
  assert.equal(isWashExpiredStatus(0), false)
  assert.equal(isWashExpiredStatus(2), false)
  assert.equal(isWashPaidStatus(2), true)
  assert.equal(isWashPaidStatus(0), false)
  assert.equal(isWashDeviceFree(10), true)
  assert.equal(isWashDeviceFree(1), false)
  assert.equal(isWashDeviceFree(2), false)
  assert.equal(isWashDeviceFree(20), false)
  assert.equal(isWashDeviceFree(0), false)
})

test('alipay-cashier.html bridge page invokes tradePay with exact orderStr and handles 9000/6001 codes', async () => {
  const require = createRequire(new URL('../../pwa/package.json', import.meta.url))
  const { JSDOM } = require('jsdom')
  const html = await readFile(new URL('../../pwa/public/alipay-cashier.html', import.meta.url), 'utf8')
  const js = await readFile(new URL('../../pwa/public/alipay-cashier.js', import.meta.url), 'utf8')
  assert.ok(html.includes('src="./alipay-cashier.js"'))
  assert.ok(!/<script>/.test(html), 'bridge page must use external script so strict CSP cannot block it')

  const orderStr = 'app_id=2024&method=alipay.trade.app.pay&sign=abc+def%2Bg=='
  const hash = new URLSearchParams({ orderStr, amount: '4.50' }).toString()
  const dom = new JSDOM(html, { url: `https://app.nishiapp.app/alipay-cashier.html#${hash}`, runScripts: 'outside-only' })
  const w = dom.window
  const calls = []
  w.AlipayJSBridge = {
    call(name, params, cb) {
      calls.push({ name, params })
      if (name === 'tradePay') cb({ resultCode: '6001' })
      if (name === 'popWindow') w.__popped = true
    },
  }
  w.eval(js)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].name, 'tradePay')
  assert.equal(calls[0].params.orderStr, orderStr)
  assert.equal(w.document.getElementById('amount').textContent, '¥4.50')
  assert.match(w.document.getElementById('title').textContent, /取消/)
  assert.equal(w.document.getElementById('retry').classList.contains('hidden'), false)
  assert.equal(w.__popped, undefined)

  // Retry should invoke tradePay again
  w.AlipayJSBridge.call = (name, params, cb) => {
    calls.push({ name, params })
    if (name === 'tradePay') cb({ resultCode: '9000' })
  }
  w.document.getElementById('retry').click()
  assert.equal(calls.at(-1).name, 'tradePay')
  assert.equal(calls.at(-1).params.orderStr, orderStr)
  assert.equal(w.document.getElementById('title').textContent, '支付成功')
  await new Promise(r => setTimeout(r, 700))
  dom.window.close()

  // Missing orderStr shows honest message without calling tradePay
  const emptyDom = new JSDOM(html, { url: 'https://app.nishiapp.app/alipay-cashier.html', runScripts: 'outside-only' })
  let called = 0
  emptyDom.window.AlipayJSBridge = { call() { called++ } }
  emptyDom.window.eval(js)
  assert.equal(called, 0)
  assert.equal(emptyDom.window.document.getElementById('title').textContent, '缺少支付参数')
  emptyDom.window.close()
})

test('wash order validates addons against upstream attachList and rePay/cancel endpoints work', async () => {
  installMemoryStorage()
  const origFetch = globalThis.fetch
  setWashSession({ token: 'wtok', phone: '13800138000' })
  let tradeSeq = 0
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    const params = new URLSearchParams(String(init.body || ''))
    calls.push({ url: u, params })
    if (u.endsWith('/goods/normal/details')) {
      return mockJsonResponse({ code: 0, data: { goodsId: 88, categoryCode: '00', orgId: '6601' } })
    }
    if (u.endsWith('/goods/normal/skus')) {
      return mockJsonResponse({
        code: 0,
        data: [
          { skuId: 7, name: '标准洗', price: '3', attach: 1 },
          { skuId: 55, name: '桶自洁', price: '2', attach: 0 },
          { skuId: 203, name: '洗衣液SKU', price: '1.5', stockState: 1 },
        ],
      })
    }
    if (u.endsWith('/goods/attachList/v3')) {
      return mockJsonResponse({
        code: 0,
        data: [
          { goodsId: '9001', skuId: '9101', name: '消毒液', price: '1.5', description: '1份' },
          { goodsId: '9001', skuId: '9102', name: '消毒液', price: '2.5', description: '2份' },
          { goodsId: '9002', skuId: '9201', name: '洗衣液', price: '2', description: '1份' },
          { goodsId: '', skuId: '', name: '未配置', price: '99', description: '1份' },
        ],
      })
    }
    if (u.endsWith('/trade/create')) {
      tradeSeq += 1
      return mockJsonResponse({ code: 0, data: { orderId: tradeSeq === 1 ? 'OID1' : `OID${tradeSeq}`, tradeNo: `T${tradeSeq}` } })
    }
    if (u.endsWith('/pay/unify/prePay')) return mockJsonResponse({ code: 0, data: { prepayParam: 'app_id=1&prepay=1' } })
    if (u.endsWith('/order/list')) {
      const items = Array.from({ length: tradeSeq }, (_, i) => ({
        id: `OID${i + 1}`, orderNo: `OID${i + 1}`, orderStatus: 2,
      }))
      return mockJsonResponse({ code: 0, data: { items } })
    }
    if (u.endsWith('/order/cancel')) return mockJsonResponse({ code: 0, data: {} })
    throw new Error('unexpected ' + u)
  }
  try {
    const parsed = parseWashOfficialAddons(await Promise.resolve([
      { goodsId: 1, skuId: 2, name: '消毒液', description: '2份', copies: 1 },
      { goodsId: 1, skuId: 2, name: '消毒液', description: '2份' },
      { goodsId: 1, skuId: 3, name: '洗衣液', description: '', copies: 0 },
      { goodsId: '', skuId: 4, name: '空' },
    ]))
    assert.equal(parsed.length, 2)
    assert.equal(parsed[0].copyCount, 2)
    assert.equal(parsed[1].copyCount, 1)

    // Untimed order with official 洗衣液 + SKU addon; unconfigured SKU addon 888 ignored leniently (official missing skus now reject)
    const res = await handleDirectServiceApi('/api/wash/order', {
      goodsId: 88, skuId: 7, categoryCode: '00', orgId: '6601',
      officialAddonSkuIds: ['9201'], addonSkuIds: [203, 888],
    })
    assert.equal(res.orderNo, 'OID1')
    assert.equal(res.prepayParam, 'app_id=1&prepay=1')
    const trade = calls.find(c => c.url.endsWith('/trade/create'))
    assert.deepEqual(JSON.parse(trade.params.get('items')), [
      { goodsId: '88', skuId: '7', amount: '1', num: '1', soldType: '1' },
      { goodsId: '88', skuId: '203', amount: '1', num: '1', soldType: '1' },
      { goodsId: '9002', skuId: '9201', amount: '1', num: '1', soldType: '1' },
    ])

    // Normal happy path leaves stage:'created' journal with references ['OID1', 'T1'] until reconciled.
    const j1 = getPendingWashTrade()
    assert.equal(j1.unavailable, false)
    assert.equal(j1.record.stage, 'created')
    assert.deepEqual(j1.record.references, ['OID1', 'T1'])
    const rawJournal = globalThis.localStorage.getItem(washAccountJournalKey('13800138000'))
    assert.ok(rawJournal, 'journal is stored under account-namespaced key')
    assert.ok(!rawJournal.includes('wtok'), 'journal never persists token')
    assert.ok(!rawJournal.includes('prepay'), 'journal never persists prepayParam')

    // Pending journal blocks a second create before any upstream call until reconciled (status 2 releases).
    calls.length = 0
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 7, categoryCode: '00', orgId: '6601' }),
      /待核对订单|请先核对/,
    )
    assert.equal(calls.length, 0, 'no upstream calls when journal already exists')
    const rec = await reconcilePendingWashTrade()
    assert.equal(rec.resolved, true)
    assert.equal(rec.released, true)
    assert.equal(getPendingWashTrade().record, null)

    // SKU 55 桶自洁 must NOT include addons
    calls.length = 0
    await handleDirectServiceApi('/api/wash/order', {
      goodsId: 88, skuId: 55, categoryCode: '00', officialAddonSkuIds: ['9201'],
    })
    const tradeSelfClean = calls.find(c => c.url.endsWith('/trade/create'))
    assert.equal(JSON.parse(tradeSelfClean.params.get('items')).length, 1)
    assert.equal(calls.some(c => c.url.endsWith('/goods/attachList/v3')), false, 'no addon fetch when not needed or ignored')

    // Re-pay existing order sends againFlag=1 and Alipay-only payType=13
    calls.length = 0
    await handleDirectServiceApi('/api/wash/prepay', { orderNo: 'OID0' })
    const pp = calls.find(c => c.url.endsWith('/pay/unify/prePay'))
    assert.equal(pp.params.get('orderNo'), 'OID0')
    assert.equal(pp.params.get('payType'), '13')
    assert.equal(pp.params.get('againFlag'), '1')

    // Cancel calls /order/cancel with orderId
    calls.length = 0
    await handleDirectServiceApi('/api/wash/cancel', { orderId: 'OID0' })
    const cancel = calls.find(c => c.url.endsWith('/order/cancel'))
    assert.equal(cancel.params.get('orderId'), 'OID0')
  } finally {
    globalThis.fetch = origFetch
    delete globalThis.localStorage
  }
})

function installMemoryStorage() {
  const map = new Map()
  globalThis.localStorage = {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
  }
}

function washAccountPhoneKey(phone) {
  let h = 0x811c9dc5
  for (let i = 0; i < phone.length; i++) {
    h ^= phone.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}
function washAccountJournalKey(phone) {
  return 'nishi.wash.pendingTrade.v1.' + washAccountPhoneKey(phone)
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

function washTradeCount(calls) {
  return calls.filter(c => String(c.url || c).endsWith('/trade/create')).length
}
function washPrepayCount(calls) {
  return calls.filter(c => String(c.url || c).endsWith('/pay/unify/prePay')).length
}

test('WASH-09 washOrder re-validates timed SKU, tiers and orgId from fresh upstream details/skus before /trade/create', async () => {
  installMemoryStorage()
  const origFetch = globalThis.fetch
  setWashSession({ token: 'wtok', phone: '13800138000' })
  const calls = []
  let failDetails = false
  let nextOrderId = 0
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    const params = new URLSearchParams(String(init.body || ''))
    calls.push({ url: u, params })
    if (u.endsWith('/goods/normal/details')) {
      if (failDetails) return mockJsonResponse({ code: -1, msg: '详情接口故障' })
      const gid = params.get('goodsId')
      const categoryCode = gid === '88' ? '02' : (gid === '77' ? '00' : '00')
      return mockJsonResponse({ code: 0, data: { goodsId: Number(gid), categoryCode, orgId: '6601' } })
    }
    if (u.endsWith('/goods/normal/skus')) {
      const gid = params.get('goodsId')
      if (gid === '88') {
        return mockJsonResponse({
          code: 0,
          data: [{
            skuId: 101, name: '2号烘干口', price: '0.2', unit: '元/分钟', stockState: 1,
            extAttr: JSON.stringify({ perPrice: [{ time: 30, price: '6', status: true }, { time: 15, price: '3', status: false }] }),
          }],
        })
      }
      if (gid === '77') {
        return mockJsonResponse({
          code: 0,
          data: [
            { skuId: 7, name: '标准洗', price: '3', unit: '次', stockState: 1 },
            { skuId: 8, name: '定时洗', price: '5', unit: '次', stockState: 1, extAttr: { perPrice: [{ time: 45, price: '5' }] } },
            { skuId: 9, name: '消毒液', price: '1', unit: '份', stockState: 1 },
          ],
        })
      }
      if (gid === '66') {
        return mockJsonResponse({
          code: 0,
          data: [{ skuId: 5, name: '口不可用', stockState: 0, extAttr: { perPrice: [{ time: 30, price: '6' }] } }],
        })
      }
      return mockJsonResponse({ code: 0, data: [] })
    }
    if (u.endsWith('/trade/create')) {
      nextOrderId += 1
      return mockJsonResponse({ code: 0, data: { orderId: `ORD-${nextOrderId}` } })
    }
    if (u.endsWith('/pay/unify/prePay')) return mockJsonResponse({ code: 0, data: { prepayParam: 'pp' } })
    throw new Error('unexpected ' + u)
  }
  try {
    // (a) Spoofed body categoryCode '00' and missing minutes on timed category '02' -> rejected, zero trade/create
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 101, categoryCode: '00' }),
      /请选择时长/,
    )
    // (b) Disabled tier (status:false, 15min) and non-tier minutes (37) -> rejected before /trade/create
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 101, categoryCode: '00', minutes: 15 }),
      /请选择能用的时长/,
    )
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 101, minutes: 37 }),
      /请选择能用的时长/,
    )
    // timeTiers present on category '00' SKU still requires tier minutes
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/order', { goodsId: 77, skuId: 8 }),
      /请选择时长/,
    )
    // Addon SKU as primary -> rejected
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/order', { goodsId: 77, skuId: 9 }),
      /设备或套餐已变化/,
    )
    // Missing SKU in upstream -> rejected
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/order', { goodsId: 99, skuId: 1 }),
      /设备或套餐已变化/,
    )
    // Unavailable port -> rejected
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/order', { goodsId: 66, skuId: 5, minutes: 30 }),
      /出风口暂不可用/,
    )
    // Invalid goodsId / skuId -> rejected without upstream calls
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/order', { goodsId: 0, skuId: 1 }),
      /设备或套餐参数无效/,
    )
    assert.equal(washTradeCount(calls), 0)
    assert.equal(washPrepayCount(calls), 0)
    assert.equal(getPendingWashTrade().record, null, 'validation failures must not leave journal behind')

    // Details upstream failure -> fail closed before trade/create
    failDetails = true
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/order', { goodsId: 77, skuId: 7 }),
      /设备信息获取失败/,
    )
    assert.equal(washTradeCount(calls), 0)
    failDetails = false

    // Valid timed order uses fresh enabled tier minutes
    const timed = await handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 101, categoryCode: '00', minutes: 30 })
    assert.equal(timed.prepayParam, 'pp')
    let trades = calls.filter(c => c.url.endsWith('/trade/create'))
    assert.equal(JSON.parse(trades.at(-1).params.get('promotions')).length, 0)
    assert.deepEqual(JSON.parse(trades.at(-1).params.get('items')), [{ goodsId: '88', skuId: '101', amount: '30', num: '30', soldType: '1' }])
    // Clear journal via reconcile with orderStatus 2
    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url: String(url), params: new URLSearchParams(String(init?.body || '')) })
      if (String(url).endsWith('/order/list')) return mockJsonResponse({ code: 0, data: { items: [{ id: `ORD-${nextOrderId}`, orderNo: `ORD-${nextOrderId}`, orderStatus: 2 }] } })
      if (String(url).endsWith('/goods/normal/details')) return mockJsonResponse({ code: 0, data: { goodsId: 77, categoryCode: '00', orgId: 'FRESH_ORG' } })
      if (String(url).endsWith('/goods/normal/skus')) return mockJsonResponse({ code: 0, data: [{ skuId: 7, name: '标准洗', price: '3', stockState: 1 }] })
      if (String(url).endsWith('/trade/create')) {
        nextOrderId += 1
        return mockJsonResponse({ code: 0, data: { orderId: `ORD-${nextOrderId}` } })
      }
      if (String(url).endsWith('/pay/unify/prePay')) return mockJsonResponse({ code: 0, data: { prepayParam: 'pp2' } })
      throw new Error('unexpected ' + url)
    }
    await reconcilePendingWashTrade()
    assert.equal(getPendingWashTrade().record, null)

    // Untimed ignores body minutes and overrides wrong body.orgId with fresh upstream orgId
    await handleDirectServiceApi('/api/wash/order', { goodsId: 77, skuId: 7, categoryCode: '00', minutes: 45, orgId: 'SPOOFED' })
    trades = calls.filter(c => c.url.endsWith('/trade/create'))
    const lastItems = JSON.parse(trades.at(-1).params.get('items'))
    assert.deepEqual(lastItems, [{ goodsId: '77', skuId: '7', amount: '1', num: '1', soldType: '1' }])
    assert.deepEqual(JSON.parse(trades.at(-1).params.get('promotions')), [{
      assetId: '0', oldPromotionId: '3482', orgId: 'FRESH_ORG', promotionId: '0', promotionType: '4',
    }])
  } finally {
    globalThis.fetch = origFetch
    delete globalThis.localStorage
  }
})

test('WASH-02 pending wash trade journal blocks duplicate create on network timeout and reconciles safely', async () => {
  installMemoryStorage()
  const origFetch = globalThis.fetch
  setWashSession({ token: 'wtok-j', phone: '13800138000' })
  const calls = []
  let orderRows = []
  let listFails = false
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    calls.push(u)
    if (u.endsWith('/goods/normal/details')) return mockJsonResponse({ code: 0, data: { goodsId: 88, categoryCode: '00', orgId: '6601' } })
    if (u.endsWith('/goods/normal/skus')) return mockJsonResponse({ code: 0, data: [{ skuId: 7, name: '标准洗', price: '3', stockState: 1 }] })
    if (u.endsWith('/trade/create')) throw new TypeError('Failed to fetch')
    if (u.endsWith('/order/list')) {
      if (listFails) return mockJsonResponse({ code: -1, msg: '列表故障' })
      return mockJsonResponse({ code: 0, data: { items: orderRows } })
    }
    throw new Error('unexpected ' + u)
  }
  try {
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 7, categoryCode: '00' }),
      err => {
        assert.equal(err.uncertain, true)
        assert.notEqual(err.status, 401)
        return true
      },
    )
    assert.equal(washTradeCount(calls), 1)
    const p = getPendingWashTrade()
    assert.equal(p.unavailable, false)
    assert.equal(p.record.stage, 'reserved')
    assert.deepEqual(p.record.references, [])
    assert.equal(p.record.device, '88')

    // Second attempt is blocked BEFORE /trade/create and even before details/skus.
    calls.length = 0
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 7, categoryCode: '00' }),
      /待核对订单|请先核对/,
    )
    assert.equal(calls.length, 0)
    // Still status 401-free and token intact.
    assert.equal(getWashSession().token, 'wtok-j')

    // List has an unpaid (orderStatus 0) row: canConfirmMissing false, no auto release, manual release refused.
    orderRows = [{ id: 'NEW1', orderNo: 'NO1', orderStatus: 0 }]
    const r1 = await reconcilePendingWashTrade()
    assert.equal(r1.unavailable, false)
    assert.equal(r1.released, false)
    assert.equal(r1.resolved, false)
    assert.equal(r1.canConfirmMissing, false)
    assert.equal(r1.rows.length, 1)
    const rel1 = await handleDirectServiceApi('/api/wash/release-pending', { confirm: true })
    assert.deepEqual(rel1, { ok: true, released: false })
    assert.ok(getPendingWashTrade().record, 'journal kept while unpaid row exists')

    // List fetch fails: unavailable=true, canConfirmMissing=false (fail closed), manual release never throws and keeps journal.
    listFails = true
    const rFail = await reconcilePendingWashTrade()
    assert.equal(rFail.unavailable, true)
    assert.equal(rFail.canConfirmMissing, false)
    const relFail = await handleDirectServiceApi('/api/wash/release-pending', { confirm: true })
    assert.deepEqual(relFail, { ok: true, released: false })
    assert.ok(getPendingWashTrade().record)
    listFails = false

    // List succeeds with no unpaid rows: canConfirmMissing true but still NOT auto-released until explicit confirm.
    orderRows = [{ id: 'OLD1', orderNo: 'NO0', orderStatus: 2 }]
    const r2 = await reconcilePendingWashTrade()
    assert.equal(r2.canConfirmMissing, true)
    assert.equal(r2.released, false)
    assert.ok(getPendingWashTrade().record)
    // confirm not true or expectedId mismatch -> refuses.
    assert.equal((await handleDirectServiceApi('/api/wash/release-pending', {})).released, false)
    assert.equal((await handleDirectServiceApi('/api/wash/release-pending', { confirm: true, expectedId: 'wrong-id' })).released, false)
    assert.ok(getPendingWashTrade().record)
    const recId = getPendingWashTrade().record.id
    const relOk = await handleDirectServiceApi('/api/wash/release-pending', { confirm: true, expectedId: recId })
    assert.deepEqual(relOk, { ok: true, released: true })
    assert.equal(getPendingWashTrade().record, null)
    assert.ok(!calls.some(c => c.includes('/pay/unify/prePay')), 'reconcile/release never calls prePay')

    // Storage write failure on reserve prevents /trade/create.
    const ls = globalThis.localStorage
    const origSet = ls.setItem.bind(ls)
    ls.setItem = (k, v) => { if (k === washAccountJournalKey('13800138000')) throw new Error('quota exceeded'); origSet(k, v) }
    calls.length = 0
    try {
      await assert.rejects(
        () => handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 7 }),
        /无法保存待核对订单|quota/,
      )
      assert.equal(washTradeCount(calls), 0)
    } finally {
      ls.setItem = origSet
    }
  } finally {
    globalThis.fetch = origFetch
    delete globalThis.localStorage
  }
})

test('WASH-02 prePay failure after create attaches orderNo, keeps references journal and rePay avoids re-creating trade', async () => {
  installMemoryStorage()
  const origFetch = globalThis.fetch
  setWashSession({ token: 'secret-token-xyz', phone: '13800138000' })
  const calls = []
  let prepayShouldFail = true
  let orderStatus = 0
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    const params = new URLSearchParams(String(init.body || ''))
    calls.push({ url: u, params })
    if (u.endsWith('/goods/normal/details')) return mockJsonResponse({ code: 0, data: { goodsId: 88, categoryCode: '00', orgId: '6601' } })
    if (u.endsWith('/goods/normal/skus')) return mockJsonResponse({ code: 0, data: [{ skuId: 7, name: '标准洗', stockState: 1 }] })
    if (u.endsWith('/trade/create')) return mockJsonResponse({ code: 0, data: { orderId: 'O1', tradeNo: 'TR1' } })
    if (u.endsWith('/pay/unify/prePay')) {
      if (prepayShouldFail) return mockJsonResponse({ code: -1, msg: '渠道繁忙' })
      return mockJsonResponse({ code: 0, data: { prepayParam: 'sdk-param-2' } })
    }
    if (u.endsWith('/order/list')) {
      return mockJsonResponse({ code: 0, data: { items: [{ id: 'O1', orderNo: 'NO1', orderStatus }] } })
    }
    throw new Error('unexpected ' + u)
  }
  try {
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 7 }),
      err => {
        assert.equal(err.orderNo, 'O1')
        assert.equal(err.orderCreated, true)
        assert.equal(err.code, -1)
        assert.equal(err.message, '渠道繁忙')
        assert.notEqual(err.uncertain, true, 'JSON business failure is not uncertain network')
        return true
      },
    )
    assert.equal(washTradeCount(calls), 1)
    const { record } = getPendingWashTrade()
    assert.equal(record.stage, 'created')
    assert.ok(record.references.includes('O1'))
    const rawStored = globalThis.localStorage.getItem(washAccountJournalKey('13800138000'))
    assert.ok(rawStored && !rawStored.includes('secret-token-xyz'))
    assert.ok(!rawStored.includes('prepay'))

    // Status 0 unpaid: reconcile must NOT release (only 1..4 resolves like Android), but /api/wash/prepay works via againFlag=1.
    const r0 = await reconcilePendingWashTrade()
    assert.equal(r0.matched.length, 1)
    assert.equal(r0.outcome, 'MATCHED_PENDING')
    assert.equal(r0.released, false)
    prepayShouldFail = false
    const again = await handleDirectServiceApi('/api/wash/prepay', { orderNo: 'O1' })
    assert.equal(again.prepayParam, 'sdk-param-2')
    const ppCall = calls.filter(c => c.url.endsWith('/pay/unify/prePay')).at(-1)
    assert.equal(ppCall.params.get('payType'), '13')
    assert.equal(ppCall.params.get('againFlag'), '1')
    assert.equal(washTradeCount(calls), 1, 'never creates a second trade')

    // Unknown status (-1) also does not release; status 1, 2, 3, 4 each release.
    for (const st of [-1]) {
      orderStatus = st
      assert.equal((await reconcilePendingWashTrade()).released, false)
      assert.ok(getPendingWashTrade().record)
      assert.equal((await handleDirectServiceApi('/api/wash/release-pending', { confirm: true })).released, false)
    }
    for (const st of [1, 2, 3, 4]) {
      // Recreate journal for each status
      orderStatus = 2
      if (!getPendingWashTrade().record) {
        prepayShouldFail = true
        await handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 7 }).catch(() => {})
        assert.ok(getPendingWashTrade().record)
      }
      orderStatus = st
      const rr = await reconcilePendingWashTrade()
      assert.equal(rr.resolved, true)
      assert.equal(rr.released, true)
      assert.equal(getPendingWashTrade().record, null)
    }
  } finally {
    globalThis.fetch = origFetch
    delete globalThis.localStorage
  }
})

test('WASH-05 washReq classifies session expiry by Android rules, scopes token clearing and flags network uncertainty', async () => {
  installMemoryStorage()
  const origFetch = globalThis.fetch
  const washReq = (await import('../../pwa/src/directClients.ts')).washReq
  try {
    for (const payload of [
      { code: -1, msg: '登录已过期' },
      { code: 401, msg: 'Unauthorized' },
      { code: -1, msg: '身份认证已过期' },
      { code: -1, msg: 'Invalid Token' },
    ]) {
      setWashSession({ token: 'tokA', phone: '13800138000' })
      globalThis.fetch = async () => mockJsonResponse(payload)
      await assert.rejects(
        () => handleDirectServiceApi('/api/wash/inspect', { input: '88' }),
        err => {
          assert.equal(err.status, 401)
          assert.equal(err.message, '洗衣账户登录已失效，请重新登录')
          return true
        },
      )
      assert.equal(getWashSession(), null)
      assert.equal(localServiceAccounts().wash.connected, false)
    }

    // HTTP 401 and HTTP 403 also expire the matching current token.
    for (const status of [401, 403]) {
      setWashSession({ token: 'tokA', phone: '13800138000' })
      globalThis.fetch = async () => mockJsonResponse({}, status)
      await assert.rejects(
        () => handleDirectServiceApi('/api/wash/inspect', { input: '88' }),
        err => { assert.equal(err.status, 401); return true },
      )
      assert.equal(getWashSession(), null)
    }

    // Token-ownership race: stale request for tokA returns expiry while tokB is now stored -> tokB preserved.
    for (const respond of [
      () => mockJsonResponse({ code: 2, msg: 'token invalid' }),
      () => mockJsonResponse({ code: -1, msg: '登录已过期' }),
      () => mockJsonResponse({}, 401),
    ]) {
      setWashSession({ token: 'tokA', phone: '13800138000' })
      let releaseFetch
      const gate = new Promise(resolve => { releaseFetch = resolve })
      globalThis.fetch = async () => { await gate; return respond() }
      const p = handleDirectServiceApi('/api/wash/inspect', { input: '88' })
      // wait until fetch is in flight
      await new Promise(r => setTimeout(r, 10))
      setWashSession({ token: 'tokB', phone: '13900139000' })
      releaseFetch()
      await assert.rejects(p, err => { assert.equal(err.status, 401); return true })
      assert.equal(getWashSession()?.token, 'tokB', 'stale 401 must not wipe new token B')
    }

    // Non-expiry errors: network, HTTP 500, business errors never clear token and are not status 401.
    setWashSession({ token: 'tokA', phone: '13800138000' })
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch') }
    await assert.rejects(washReq('/goods/latestUsed', [['token', 'tokA']], 'tokA'), err => {
      assert.equal(err.uncertain, true)
      assert.notEqual(err.status, 401)
      return true
    })
    globalThis.fetch = async () => mockJsonResponse({}, 500)
    await assert.rejects(washReq('/goods/latestUsed', [['token', 'tokA']], 'tokA'), err => {
      assert.equal(err.uncertain, true)
      assert.notEqual(err.status, 401)
      return true
    })
    for (const payload of [{ code: 2128, msg: '存在待支付订单' }, { code: -1, msg: '设备繁忙' }]) {
      globalThis.fetch = async () => mockJsonResponse(payload)
      await assert.rejects(washReq('/trade/create', [], 'tokA'), err => {
        assert.equal(err.code, payload.code)
        assert.notEqual(err.status, 401)
        assert.notEqual(err.uncertain, true, 'JSON business code!=0 is never marked uncertain')
        return true
      })
    }
    assert.equal(getWashSession()?.token, 'tokA')

    // SMS / login calls use token='' and must never clear an existing stored session on 401/2.
    globalThis.fetch = async () => mockJsonResponse({}, 401)
    await assert.rejects(handleDirectServiceApi('/api/wash/sms', { phone: '13800138000' }), err => {
      assert.equal(err.status, 401)
      return true
    })
    assert.equal(getWashSession()?.token, 'tokA', 'unauthenticated SMS 401 must not wipe stored session')
  } finally {
    globalThis.fetch = origFetch
    delete globalThis.localStorage
  }
})

test('WASH-06 washHome surfaces ordersError/devicesError instead of fake empty lists, propagates 401, and /api/wash/orders paginates', async () => {
  installMemoryStorage()
  const origFetch = globalThis.fetch
  setWashSession({ token: 'wtok-home', phone: '13800138000' })
  let orderMode = 'bizError'
  let devicesFail = false
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    const params = new URLSearchParams(String(init.body || ''))
    if (u.endsWith('/user/info')) return mockJsonResponse({ code: 0, data: { id: 7, phone: '13800138000', balance: '9.80' } })
    if (u.endsWith('/goods/latestUsed')) {
      if (devicesFail) return mockJsonResponse({ code: -1, msg: '设备上游故障' })
      return mockJsonResponse({ code: 0, data: [{ goodsId: 55, goodsName: '东3洗衣机', workStatus: 1 }] })
    }
    if (u.endsWith('/order/list')) {
      assert.equal(params.get('pageSize'), '20')
      if (orderMode === 'bizError') return mockJsonResponse({ code: 5001, msg: '数据库繁忙' })
      if (orderMode === 'http500') return mockJsonResponse({}, 500)
      if (orderMode === 'network') throw new TypeError('offline')
      if (orderMode === 'code2') return mockJsonResponse({ code: 2, msg: 'token invalid' })
      if (orderMode === 'http401') return mockJsonResponse({}, 401)
      if (orderMode === 'empty') return mockJsonResponse({ code: 0, data: { items: [] } })
      const p = Number(params.get('page'))
      if (p === 2) {
        return mockJsonResponse({ code: 0, data: { items: Array.from({ length: 3 }, (_, i) => ({ id: String(i + 40), orderNo: `N${i + 40}`, orderStatus: 3 })) } })
      }
      return mockJsonResponse({ code: 0, data: { items: Array.from({ length: 20 }, (_, i) => ({ id: String(i + 1), orderNo: `N${i + 1}`, orderStatus: 0 })) } })
    }
    throw new Error('unexpected ' + u)
  }
  try {
    for (const mode of ['bizError', 'http500', 'network']) {
      orderMode = mode
      const home = await handleDirectServiceApi('/api/wash/home')
      assert.equal(home.ok, true)
      assert.deepEqual(home.orders, [])
      assert.ok(typeof home.ordersError === 'string' && home.ordersError.length > 0)
      if (mode === 'bizError') assert.match(home.ordersError, /数据库繁忙/)
      assert.equal(home.orderHasMore, false)
      assert.equal(home.ordersLoaded, false)
      assert.equal(home.devicesError, null)
      assert.equal(home.user.balance, '9.80')
      assert.equal(getWashSession()?.token, 'wtok-home', 'non-auth list failure keeps token')
    }

    // Genuine empty list has ordersError null and orderHasMore false.
    orderMode = 'empty'
    const emptyHome = await handleDirectServiceApi('/api/wash/home')
    assert.deepEqual(emptyHome.orders, [])
    assert.equal(emptyHome.ordersError, null)
    assert.equal(emptyHome.orderHasMore, false)

    // Devices failure surfaces devicesError while orders still load; workStatus 1 is not free.
    devicesFail = true
    orderMode = 'ok'
    const mixed = await handleDirectServiceApi('/api/wash/home')
    assert.equal(mixed.devices.length, 0)
    assert.match(mixed.devicesError, /设备上游故障/)
    assert.equal(mixed.orders.length, 20)
    assert.equal(mixed.orderHasMore, true)
    assert.equal(isWashDeviceFree(mixed.orders.length && 1), false)

    // /api/wash/orders pagination: page 2 with 3 rows has orderHasMore false, 20 rows has true.
    const p2 = await handleDirectServiceApi('/api/wash/orders', { page: 2 })
    assert.equal(p2.orders.length, 3)
    assert.equal(p2.orderHasMore, false)
    const p1 = await handleDirectServiceApi('/api/wash/orders', { page: 1 })
    assert.equal(p1.orders.length, 20)
    assert.equal(p1.orderHasMore, true)

    // Session expiry in /order/list (code 2 or HTTP 401) propagates 401 and clears stored wash token.
    const replyForOrder = globalThis.fetch
    for (const mode of ['code2', 'http401']) {
      globalThis.fetch = mockWashBatch(replyForOrder)
      setWashSession({ token: 'wtok-home', phone: '13800138000' })
      orderMode = mode
      await assert.rejects(handleDirectServiceApi('/api/wash/home'), err => { assert.equal(err.status, 401); return true })
      assert.equal(getWashSession(), null)
    }
  } finally {
    globalThis.fetch = origFetch
    delete globalThis.localStorage
  }
})

test('WASH-CANCEL-STATUS4 status 4 is terminal: reconcile releases, release-pending allows, cancel mock sets 4', async () => {
  installMemoryStorage()
  const origFetch = globalThis.fetch
  setWashSession({ token: 'wtok-4', phone: '13800138000' })
  const phoneKey = washAccountPhoneKey('13800138000')
  let rows = [{ id: 'C1', orderNo: 'CN1', orderStatus: 0 }]
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (u.endsWith('/order/list')) return mockJsonResponse({ code: 0, data: { items: rows } })
    if (u.endsWith('/order/cancel')) {
      const id = new URLSearchParams(String(init.body || '')).get('orderId')
      rows = rows.map(r => (r.id === id || r.orderNo === id) ? { ...r, orderStatus: 4 } : r)
      return mockJsonResponse({ code: 0, data: {} })
    }
    throw new Error('unexpected ' + u)
  }
  try {
    globalThis.localStorage.setItem(washAccountJournalKey('13800138000'), JSON.stringify({
      id: 'j4', phoneKey, device: '88', references: ['C1', 'CT1'], createdAt: Date.now(), stage: 'created',
    }))
    const rBefore = await reconcilePendingWashTrade()
    assert.equal(rBefore.outcome, 'MATCHED_PENDING')
    assert.equal(rBefore.resolved, false)
    assert.equal(rBefore.released, false)

    await handleDirectServiceApi('/api/wash/cancel', { orderId: 'C1' })
    assert.equal(rows[0].orderStatus, 4)
    const rAfter = await reconcilePendingWashTrade()
    assert.equal(rAfter.outcome, 'RESOLVED')
    assert.equal(rAfter.resolved, true)
    assert.equal(rAfter.released, true)
    assert.equal(getPendingWashTrade().record, null)

    // Unreferenced reserved journal with status 4 rows can be manually released via release-pending.
    globalThis.localStorage.setItem(washAccountJournalKey('13800138000'), JSON.stringify({
      id: 'j4b', phoneKey, device: '88', references: [], createdAt: Date.now(), stage: 'reserved',
    }))
    const rec = await reconcilePendingWashTrade()
    assert.equal(rec.outcome, 'UNMATCHED')
    assert.equal(rec.canConfirmMissing, true)
    const rel = await handleDirectServiceApi('/api/wash/release-pending', { confirm: true, expectedId: 'j4b' })
    assert.deepEqual(rel, { ok: true, released: true })
  } finally {
    globalThis.fetch = origFetch
    delete globalThis.localStorage
  }
})

test('WASH-PROBE-ALL-REFS reconcile checks every reference via /order/detail and maps outcome states', async () => {
  installMemoryStorage()
  const origFetch = globalThis.fetch
  setWashSession({ token: 'tok-probe', phone: '13800138000' })
  const phoneKey = washAccountPhoneKey('13800138000')
  const detailCalls = []
  const details = {
    R1: { code: -1, msg: '订单不存在' },
    R2: { code: 0, data: { id: 'R2', orderNo: 'ON2', orderStatus: 0, lineItems: [{ goodsId: 88 }] } },
    R3: { code: 0, data: { id: 'R3', orderNo: 'ON3', orderStatus: 3, lineItems: [{ goodsId: 88 }] } },
  }
  let orderRows = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (u.endsWith('/order/list')) return mockJsonResponse({ code: 0, data: { items: orderRows } })
    if (u.endsWith('/order/detail')) {
      const ref = new URLSearchParams(String(init.body || '')).get('orderId')
      detailCalls.push(ref)
      const d = details[ref]
      if (!d) throw new Error('unknown ref ' + ref)
      return mockJsonResponse(d)
    }
    throw new Error('unexpected ' + u)
  }
  const seed = (refs, device = '88') => globalThis.localStorage.setItem(washAccountJournalKey('13800138000'), JSON.stringify({
    id: 'j-probe', phoneKey, device, references: refs, createdAt: Date.now(), stage: 'created',
  }))
  try {
    // R2 matches status 0 -> sawMatchedPending true -> keeps searching; R3 resolves with matching device.
    seed(['R1', 'R2', 'R3'])
    detailCalls.length = 0
    const r1 = await reconcilePendingWashTrade()
    assert.deepEqual(detailCalls, ['R1', 'R2', 'R3'])
    assert.equal(r1.outcome, 'RESOLVED')
    assert.equal(r1.released, true)
    assert.equal(r1.resolved, true)

    // Only R2 matches and is non-terminal -> MATCHED_PENDING.
    seed(['R1', 'R2'])
    const r2 = await reconcilePendingWashTrade()
    assert.equal(r2.outcome, 'MATCHED_PENDING')
    assert.equal(r2.canConfirmMissing, false)
    assert.equal(r2.released, false)

    // Device mismatch on resolved detail -> not RESOLVED; stays MATCHED_PENDING from R2.
    seed(['R3'], '999')
    const r3 = await reconcilePendingWashTrade()
    assert.equal(r3.outcome, 'MATCHED_PENDING')

    // None of the refs match -> UNMATCHED.
    seed(['NOPE'])
    const r4 = await reconcilePendingWashTrade()
    assert.equal(r4.outcome, 'UNMATCHED')
    assert.equal(r4.resolved, false)
  } finally {
    globalThis.fetch = origFetch
    delete globalThis.localStorage
  }
})

test('WASH-CROSS-ACCOUNT-BRICK pending journal is namespaced per account and migrates legacy key safely', async () => {
  installMemoryStorage()
  const origFetch = globalThis.fetch
  const phoneA = '13800138000'
  const phoneB = '13900139000'
  const pkA = washAccountPhoneKey(phoneA)
  const pkB = washAccountPhoneKey(phoneB)
  const keyA = washAccountJournalKey(phoneA)
  const keyB = washAccountJournalKey(phoneB)
  let createdSeq = 0
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.endsWith('/goods/normal/details')) return mockJsonResponse({ code: 0, data: { goodsId: 88, categoryCode: '00', orgId: '6601' } })
    if (u.endsWith('/goods/normal/skus')) return mockJsonResponse({ code: 0, data: [{ skuId: 7, name: '标准洗', price: '3', stockState: 1 }] })
    if (u.endsWith('/trade/create')) {
      createdSeq += 1
      return mockJsonResponse({ code: 0, data: { orderId: `BOID${createdSeq}`, tradeNo: `BT${createdSeq}` } })
    }
    if (u.endsWith('/pay/unify/prePay')) return mockJsonResponse({ code: 0, data: { prepayParam: 'pp-b' } })
    throw new Error('unexpected ' + u)
  }
  try {
    // Account A creates pending record (network timeout on /trade/create).
    setWashSession({ token: 'tokA', phone: phoneA })
    globalThis.fetch = async (url) => {
      const u = String(url)
      if (u.endsWith('/goods/normal/details')) return mockJsonResponse({ code: 0, data: { goodsId: 88, categoryCode: '00', orgId: '6601' } })
      if (u.endsWith('/goods/normal/skus')) return mockJsonResponse({ code: 0, data: [{ skuId: 7, name: '标准洗', price: '3', stockState: 1 }] })
      if (u.endsWith('/trade/create')) throw new TypeError('network down for A')
      throw new Error('unexpected ' + u)
    }
    await assert.rejects(() => handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 7 }))
    const aRec = getPendingWashTrade().record
    assert.ok(aRec && aRec.phoneKey === pkA)
    assert.equal(globalThis.localStorage.getItem('nishi.wash.pendingTrade.v1'), null)

    // Switch to account B: B sees no pending record and B's washOrder succeeds.
    setWashSession({ token: 'tokB', phone: phoneB })
    assert.equal(getPendingWashTrade().record, null)
    assert.equal(getPendingWashTrade().unavailable, false)
    globalThis.fetch = async (url) => {
      const u = String(url)
      if (u.endsWith('/goods/normal/details')) return mockJsonResponse({ code: 0, data: { goodsId: 88, categoryCode: '00', orgId: '6601' } })
      if (u.endsWith('/goods/normal/skus')) return mockJsonResponse({ code: 0, data: [{ skuId: 7, name: '标准洗', price: '3', stockState: 1 }] })
      if (u.endsWith('/trade/create')) return mockJsonResponse({ code: 0, data: { orderId: 'BOID1', tradeNo: 'BT1' } })
      if (u.endsWith('/pay/unify/prePay')) return mockJsonResponse({ code: 0, data: { prepayParam: 'pp-b' } })
      throw new Error('unexpected ' + u)
    }
    const bOrder = await handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 7 })
    assert.equal(bOrder.orderNo, 'BOID1')
    assert.ok(globalThis.localStorage.getItem(keyB), 'B journal lives in B namespaced key')

    // Log back into A: A's record is restored.
    setWashSession({ token: 'tokA2', phone: phoneA })
    const restored = getPendingWashTrade()
    assert.equal(restored.record?.id, aRec.id)
    assert.equal(restored.record?.phoneKey, pkA)

    // Legacy global key migration for B while B's slot already occupied: legacy kept untouched until slot is free.
    const legacyB = { id: 'legacy-b', phoneKey: pkB, device: '77', references: ['OLD-B'], createdAt: 123, stage: 'created' }
    globalThis.localStorage.setItem('nishi.wash.pendingTrade.v1', JSON.stringify(legacyB))
    assert.equal(getPendingWashTrade().record.id, aRec.id)
    assert.ok(globalThis.localStorage.getItem('nishi.wash.pendingTrade.v1'))
    // Once B's slot is free, legacy record moves to B's key and legacy key is removed.
    globalThis.localStorage.removeItem(keyB)
    assert.equal(getPendingWashTrade().record.id, aRec.id)
    assert.equal(globalThis.localStorage.getItem('nishi.wash.pendingTrade.v1'), null)
    assert.deepEqual(JSON.parse(globalThis.localStorage.getItem(keyB)), legacyB)

    // Legacy global key belonging to A migrates into A's account key when A's key is empty.
    globalThis.localStorage.removeItem(keyA)
    const legacyA = { id: 'legacy-a', phoneKey: pkA, device: '66', references: [], createdAt: 456, stage: 'reserved' }
    globalThis.localStorage.setItem('nishi.wash.pendingTrade.v1', JSON.stringify(legacyA))
    const migratedA = getPendingWashTrade()
    assert.equal(migratedA.unavailable, false)
    assert.equal(migratedA.record.id, 'legacy-a')
    assert.equal(globalThis.localStorage.getItem('nishi.wash.pendingTrade.v1'), null)
    assert.ok(globalThis.localStorage.getItem(keyA))

    // Legacy key with unreadable JSON is left in place and never bricks current account.
    globalThis.localStorage.removeItem(keyA)
    globalThis.localStorage.setItem('nishi.wash.pendingTrade.v1', '{not-json')
    const withBadLegacy = getPendingWashTrade()
    assert.deepEqual(withBadLegacy, { record: null, unavailable: false })
    assert.equal(globalThis.localStorage.getItem('nishi.wash.pendingTrade.v1'), '{not-json')
  } finally {
    globalThis.fetch = origFetch
    delete globalThis.localStorage
  }
})

test('WASH-UNREADABLE-JOURNAL-BRICK reconcile returns live rows and release-pending clearUnreadable clears safely', async () => {
  installMemoryStorage()
  const origFetch = globalThis.fetch
  setWashSession({ token: 'tok-u', phone: '13800138000' })
  const keyA = washAccountJournalKey('13800138000')
  let rows = [{ id: 'U1', orderNo: 'UN1', orderStatus: 3 }]
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/order/list')) return mockJsonResponse({ code: 0, data: { items: rows } })
    throw new Error('unexpected ' + url)
  }
  try {
    globalThis.localStorage.setItem(keyA, 'garbage{{{')
    const r1 = await reconcilePendingWashTrade()
    assert.equal(r1.unavailable, true)
    assert.equal(r1.outcome, 'UNMATCHED')
    assert.equal(r1.canConfirmMissing, false)
    assert.equal(r1.resolved, false)
    assert.equal(r1.released, false)
    assert.equal(r1.rows.length, 1)
    assert.equal(r1.rows[0].id, 'U1')
    assert.ok(getPendingWashTrade().unavailable)

    // Missing clearUnreadable flag -> refuses.
    assert.deepEqual(
      await handleDirectServiceApi('/api/wash/release-pending', { confirm: true }),
      { ok: true, released: false },
    )
    // confirm false -> refuses.
    assert.deepEqual(
      await handleDirectServiceApi('/api/wash/release-pending', { confirm: false, clearUnreadable: true }),
      { ok: true, released: false },
    )
    // Any status 0 order -> refuses.
    rows = [{ id: 'U2', orderNo: 'UN2', orderStatus: 0 }]
    assert.deepEqual(
      await handleDirectServiceApi('/api/wash/release-pending', { confirm: true, clearUnreadable: true }),
      { ok: true, released: false },
    )
    assert.equal(globalThis.localStorage.getItem(keyA), 'garbage{{{')

    // All terminal (including status 4) -> releases and removes key.
    rows = [{ id: 'U1', orderNo: 'UN1', orderStatus: 4 }, { id: 'U3', orderNo: 'UN3', orderStatus: 2 }]
    const ok = await handleDirectServiceApi('/api/wash/release-pending', { confirm: true, clearUnreadable: true })
    assert.deepEqual(ok, { ok: true, released: true })
    assert.equal(globalThis.localStorage.getItem(keyA), null)
    assert.deepEqual(getPendingWashTrade(), { record: null, unavailable: false })

    // List fetch failure -> refuses.
    globalThis.localStorage.setItem(keyA, 'bad-json')
    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/order/list')) return mockJsonResponse({ code: -1, msg: '服务器错误' })
      throw new Error('unexpected ' + url)
    }
    assert.deepEqual(
      await handleDirectServiceApi('/api/wash/release-pending', { confirm: true, clearUnreadable: true }),
      { ok: true, released: false },
    )
    const rFail = await reconcilePendingWashTrade()
    assert.equal(rFail.unavailable, true)
    assert.deepEqual(rFail.rows, [])
    assert.equal(rFail.canConfirmMissing, false)
  } finally {
    globalThis.fetch = origFetch
    delete globalThis.localStorage
  }
})

test('WASH-BUSINESS-MSG-FALSE-401 coupon/order/link/QR expiry messages never become 401 or clear token', async () => {
  installMemoryStorage()
  const origFetch = globalThis.fetch
  try {
    for (const msg of ['优惠券已过期', '支付链接已失效', '订单已过期', '二维码已失效', '订单已失效，无法取消']) {
      setWashSession({ token: 'tok-keep', phone: '13800138000' })
      globalThis.fetch = async () => mockJsonResponse({ code: -1, msg })
      await assert.rejects(
        () => handleDirectServiceApi('/api/wash/cancel', { orderId: 'X1' }),
        err => {
          assert.notEqual(err.status, 401, `${msg} must not map to 401`)
          assert.equal(err.status, 400)
          assert.equal(err.message, msg)
          return true
        },
      )
      assert.equal(getWashSession()?.token, 'tok-keep', `token preserved for ${msg}`)
    }

    // Real token expiry variants -> 401 and token cleared.
    for (const mock of [
      () => mockJsonResponse({ code: 2, msg: 'expired' }),
      () => mockJsonResponse({ code: -1, msg: '登录已失效，请重新登录' }),
      () => mockJsonResponse({}, 401),
    ]) {
      setWashSession({ token: 'tok-real-exp', phone: '13800138000' })
      globalThis.fetch = mockWashBatch(mock)
      await assert.rejects(
        () => handleDirectServiceApi('/api/wash/home'),
        err => { assert.equal(err.status, 401); return true },
      )
      assert.equal(getWashSession(), null)
    }
  } finally {
    globalThis.fetch = origFetch
    delete globalThis.localStorage
  }
})

test('WASH-2128-PHANTOM-JOURNAL explicit trade/create rejection releases journal while uncertain keeps it', async () => {
  installMemoryStorage()
  const origFetch = globalThis.fetch
  setWashSession({ token: 'tok-jr', phone: '13800138000' })
  let mode = 'code2128'
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.endsWith('/goods/normal/details')) return mockJsonResponse({ code: 0, data: { goodsId: 88, categoryCode: '00', orgId: '6601' } })
    if (u.endsWith('/goods/normal/skus')) return mockJsonResponse({ code: 0, data: [{ skuId: 7, name: '标准洗', price: '3', stockState: 1 }] })
    if (u.endsWith('/trade/create')) {
      if (mode === 'code2128') return mockJsonResponse({ code: 2128, msg: '存在待支付订单' })
      if (mode === 'biz') return mockJsonResponse({ code: 12345, msg: '库存不足' })
      if (mode === 'network') throw new TypeError('Failed to fetch')
      if (mode === 'http500') return mockJsonResponse({}, 500)
      if (mode === 'badjson') return new Response('not json', { status: 200 })
      if (mode === 'ok') return mockJsonResponse({ code: 0, data: { orderId: 'OK1', tradeNo: 'OKT1' } })
    }
    if (u.endsWith('/pay/unify/prePay')) return mockJsonResponse({ code: 0, data: { prepayParam: 'pp' } })
    throw new Error('unexpected ' + u)
  }
  try {
    for (const m of ['code2128', 'biz']) {
      mode = m
      await assert.rejects(
        () => handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 7 }),
        err => { assert.equal(err.code, m === 'code2128' ? 2128 : 12345); assert.notEqual(err.status, 401); return true },
      )
      assert.equal(getPendingWashTrade().record, null, `journal released after explicit rejection (${m})`)
      assert.equal(getWashSession()?.token, 'tok-jr')
    }
    for (const m of ['network', 'http500', 'badjson']) {
      mode = m
      await assert.rejects(
        () => handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 7 }),
        err => { assert.equal(err.uncertain, true); return true },
      )
      const p = getPendingWashTrade()
      assert.equal(p.record?.stage, 'reserved', `journal kept after uncertain failure (${m})`)
      assert.deepEqual(p.record.references, [])
      // Clean up journal to test next mode.
      installMemoryStorage()
      setWashSession({ token: 'tok-jr', phone: '13800138000' })
    }
  } finally {
    globalThis.fetch = origFetch
    delete globalThis.localStorage
  }
})

test('WASH-ATTACHLIST never drops selected official addons or swallows 401 on attachList', async () => {
  installMemoryStorage()
  const origFetch = globalThis.fetch
  setWashSession({ token: 'tok-att', phone: '13800138000' })
  const calls = []
  let attachMode = 'ok'
  globalThis.fetch = async (url) => {
    const u = String(url)
    calls.push(u)
    if (u.endsWith('/goods/normal/details')) return mockJsonResponse({ code: 0, data: { goodsId: 88, categoryCode: '00', orgId: '6601' } })
    if (u.endsWith('/goods/normal/skus')) return mockJsonResponse({ code: 0, data: [{ skuId: 7, name: '标准洗', price: '3', attach: 1, stockState: 1 }] })
    if (u.endsWith('/goods/attachList/v3')) {
      if (attachMode === '401') return mockJsonResponse({}, 401)
      if (attachMode === 'netfail') throw new TypeError('Failed to fetch')
      if (attachMode === 'missing') return mockJsonResponse({ code: 0, data: [{ goodsId: '9001', skuId: '9999', name: '其他', price: '1' }] })
      return mockJsonResponse({ code: 0, data: [{ goodsId: '9001', skuId: '9101', name: '消毒液', price: '1.5', description: '2份' }] })
    }
    if (u.endsWith('/trade/create')) return mockJsonResponse({ code: 0, data: { orderId: 'A1' } })
    if (u.endsWith('/pay/unify/prePay')) return mockJsonResponse({ code: 0, data: { prepayParam: 'pp' } })
    throw new Error('unexpected ' + u)
  }
  try {
    // 401 on attachList -> throws 401, clears token, no /trade/create, no journal.
    attachMode = '401'
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 7, officialAddonSkuIds: ['9101'] }),
      err => { assert.equal(err.status, 401); return true },
    )
    assert.equal(getWashSession(), null)
    assert.equal(washTradeCount(calls), 0)
    assert.equal(getPendingWashTrade().record, null)

    // Network failure on attachList with requested official addons -> throws before trade/create.
    setWashSession({ token: 'tok-att', phone: '13800138000' })
    attachMode = 'netfail'
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 7, officialAddonSkuIds: ['9101'] }),
      /洗护用品信息获取失败/,
    )
    assert.equal(washTradeCount(calls), 0)
    assert.equal(getPendingWashTrade().record, null)

    // attachList missing requested official sku -> throws before trade/create and no journal left.
    attachMode = 'missing'
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 7, officialAddonSkuIds: ['9101'] }),
      /所选洗护用品已失效/,
    )
    assert.equal(washTradeCount(calls), 0)
    assert.equal(getPendingWashTrade().record, null)
  } finally {
    globalThis.fetch = origFetch
    delete globalThis.localStorage
  }
})
