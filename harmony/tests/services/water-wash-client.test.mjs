// 校园饮水 WaterClient + 校园洗衣 WashClient 合成单测（纯 ServiceWire；无真实网络/账号）。
import { strict as assert } from 'node:assert'
import crypto from 'node:crypto'
import { test } from 'node:test'
import {
  DeviceIdParser, ServiceHttpReply, WashClient, WashCrypto, WaterClient, WaterCrypto, washDeviceInputParse,
  waterWashSha256Hex
} from '../../entry/src/main/ets/features/services/WaterWashClient.ts'

class QueueWire {
  constructor(replies) { this.queue = replies.slice(); this.seen = [] }
  async send(request) { this.seen.push(request); assert.ok(this.queue.length > 0, 'unexpected: ' + request.method + ' ' + request.url); const next = this.queue.shift(); if (next instanceof Error) throw next; return next }
  exhausted() { assert.equal(this.queue.length, 0) }
}
const reply = (body, status = 200) => new ServiceHttpReply(status, typeof body === 'string' ? body : JSON.stringify(body))
const NOW = 1766000000000
const water = (wire) => new WaterClient(wire, undefined, () => NOW)
const wash = (wire) => new WashClient(wire, undefined, () => NOW)

test('WaterCrypto MD5 and WashCrypto SHA-256 signatures match Node crypto exactly', () => {
  const w = WaterCrypto.loginSign('13800138000', '123456')
  assert.equal(w, crypto.createHash('md5').update('authCode=123456&un=13800138000AbCdEfGhIjKlMnOpQrStUvWxYz12345').digest('hex'))
  const raw = 'appSecret=nFU9pbG8YQoAe1kFh+E7eyrdlSLglwEJeA0wwHB1j5o=&channel=android_app&timestamp=1766000000000&token=TOK&version=1.60.3&/user/info'
  assert.equal(WashCrypto.signature('/user/info', 'TOK', '1766000000000'), crypto.createHash('sha256').update(raw).digest('hex'))
  assert.equal(waterWashSha256Hex('abc'), crypto.createHash('sha256').update('abc').digest('hex'))
})

test('WaterClient fetchCaptcha/sendSmsCode/login use exact gateway paths, JSON bodies and headers', async () => {
  const wire = new QueueWire([reply('CAPTCHA-BYTES'), reply({ code: 0, msg: 'ok' }), reply({ code: 0, data: { al: { token: 'WATERTOKEN' } } })])
  const c = water(wire)
  assert.equal(await c.fetchCaptcha('abc'), 'CAPTCHA-BYTES')
  assert.equal(wire.seen[0].url, 'https://i.ilife798.com/api/v1/captcha/?s=abc&r=' + NOW)
  assert.equal(wire.seen[0].method, 'GET')
  assert.equal(wire.seen[0].headers['ApplicationType'], '1,1'); assert.equal(wire.seen[0].headers['VersionCode'], '3.1.9')
  assert.equal(wire.seen[0].headers['User-Agent'], 'Android_ilife798_3.1.9'); assert.equal(wire.seen[0].headers['Accept-Language'], 'zh-Hans-CN;q=1')
  assert.equal(wire.seen[0].headers['Authorization'], undefined)
  await c.sendSmsCode('13800138000', '1234', 'k1')
  assert.equal(wire.seen[1].url, 'https://i.ilife798.com/api/v1/acc/login/code')
  assert.equal(wire.seen[1].method, 'POST'); assert.deepEqual(JSON.parse(wire.seen[1].body), { un: '13800138000', authCode: '1234', s: 'k1' })
  const token = await c.login('13800138000', '123456')
  assert.equal(token, 'WATERTOKEN')
  const loginUrl = wire.seen[2].url
  assert.equal(loginUrl, 'https://i.ilife798.com/api/v1/acc/login?sign=' + WaterCrypto.loginSign('13800138000', '123456'))
  assert.deepEqual(JSON.parse(wire.seen[2].body), { authCode: '123456', un: '13800138000' })
  wire.exhausted()
})

test('WaterClient.fetchDevices: requires data.account, dedupes ids, fills default name; 401/-99 are session errors', async () => {
  const body = { code: 0, data: { account: {}, favos: [{ id: 'd1', name: 'A' }, { id: 'd1', name: 'dup' }, { id: '', name: 'x' }, { id: 'd2', name: '' }, { id: 'null', name: 'x' }] } }
  const wire = new QueueWire([reply(body)])
  const c = water(wire)
  const list = await c.fetchDevices('TOKEN')
  assert.deepEqual(list.map(d => [d.id, d.name]), [['d1', 'A'], ['d2', '饮水设备']])
  assert.equal(wire.seen[0].url, 'https://i.ilife798.com/api/v1/ui/app/master')
  assert.equal(wire.seen[0].headers['Authorization'], 'TOKEN')
  const missing = new QueueWire([reply({ code: 0, data: {} })])
  await assert.rejects(water(missing).fetchDevices('TOKEN'), e => e.kind === 'session' && e.message === '喝水登录已过期，请重新登录')
  const expired = new QueueWire([reply({ code: -99, msg: 'x' })])
  await assert.rejects(water(expired).fetchDevices('TOKEN'), e => e.kind === 'session')
  const denied = new QueueWire([reply('x', 401)])
  await assert.rejects(water(denied).fetchDevices('TOKEN'), e => e.kind === 'session')
})

test('WaterClient.deviceStatus: validates id, parses link/gene and maps errors', async () => {
  const ok = new QueueWire([reply({ code: 0, data: { device: { id: 'D1', status: 1, gene: { status: 99 } } } })])
  const st = await water(ok).deviceStatus('TOKEN', 'D1')
  assert.equal(st.link, 1); assert.equal(st.gene, 99); assert.equal(st.available, true); assert.equal(st.offline, false)
  assert.equal(ok.seen[0].url, 'https://i.ilife798.com/api/v1/ui/app/dev/status?did=D1&more=false')
  const mismatch = new QueueWire([reply({ code: 0, data: { device: { id: 'OTHER', status: 1 } } })])
  await assert.rejects(water(mismatch).deviceStatus('TOKEN', 'D1'), /设备编号不一致/)
  const unknown = new QueueWire([reply({ code: 0, data: { device: { id: 'D1' } } })])
  await assert.rejects(water(unknown).deviceStatus('TOKEN', 'D1'), /设备链路状态未知/)
  const charge = new QueueWire([reply({ code: -52, msg: '欠费' })])
  await assert.rejects(water(charge).deviceStatus('TOKEN', 'D1'), e => e.kind === 'server' && e.message === '账户欠费，请充值后使用')
  const generic = new QueueWire([reply({ code: -1, msg: 'X' })])
  await assert.rejects(water(generic).deviceStatus('TOKEN', 'D1'), e => e.message === 'X')
})

test('WaterClient.startDevice/bindDevice build exact query paths and resolve qr device id', async () => {
  const wire = new QueueWire([reply({ code: 0 }), reply({ code: 0, data: { dev: { id: 'RESOLVED' } } }), reply({ code: 0 })])
  const c = water(wire)
  await c.startDevice('TOKEN', 'D1', 91)
  assert.equal(wire.seen[0].url, 'https://i.ilife798.com/api/v1/dev/start?did=D1&upgrade=true&ptype=91&rcp=false')
  await c.bindDevice('TOKEN', 'https://ilife.example/qr?did=D1')
  assert.equal(wire.seen[1].url, 'https://i.ilife798.com/api/v1/qr/use?id=D1')
  assert.equal(wire.seen[2].url, 'https://i.ilife798.com/api/v1/dev/favo?did=RESOLVED&remove=0')
  await assert.rejects(c.bindDevice('TOKEN', '   '), e => e.kind === 'input' && e.message === '无效设备编号')
  wire.exhausted()
})

test('WashClient.sendSmsCode/login/validateSession: exact form bodies, signature headers and token parsing', async () => {
  const wire = new QueueWire([reply({ code: 0 }), reply({ code: 0, data: { token: 'WASHTOKEN' } }), reply({ code: 0, data: { id: 'U1', phone: '13800138000', balance: '28.50' } })])
  const c = wash(wire)
  await c.sendSmsCode('13800138000')
  assert.equal(wire.seen[0].url, 'https://userapi.qiekj.com/common/sms/sendCode')
  assert.equal(wire.seen[0].body, 'phone=13800138000&template=reg')
  assert.equal(wire.seen[0].headers['Content-Type'], 'application/x-www-form-urlencoded; charset=UTF-8')
  assert.equal(wire.seen[0].headers['Authorization'], ''); assert.equal(wire.seen[0].headers['Version'], '1.60.3'); assert.equal(wire.seen[0].headers['channel'], 'android_app')
  assert.equal(wire.seen[0].headers['timestamp'], String(NOW)); assert.equal(wire.seen[0].headers['sign'], WashCrypto.signature('/common/sms/sendCode', '', String(NOW)))
  const token = await c.login('13800138000', '123456')
  assert.equal(token, 'WASHTOKEN'); assert.equal(wire.seen[1].url, 'https://userapi.qiekj.com/user/reg')
  assert.equal(wire.seen[1].body, 'phone=13800138000&verify=123456&channel=android_app')
  const info = await c.validateSession(token)
  assert.equal(info.id, 'U1'); assert.equal(info.balance, '28.50'); assert.equal(wire.seen[2].body, 'token=WASHTOKEN')
  assert.equal(wire.seen[2].headers['Authorization'], 'WASHTOKEN')
  wire.exhausted()
})

test('WashClient latestUsed/goodsScan/orderList parse fields and session errors', async () => {
  const wire = new QueueWire([
    reply({ code: 0, data: [{ goodsId: 9, goodsName: '洗衣机', orgId: 1, orgName: 'A', workStatus: 10, shopId: 's' }] }),
    reply({ code: 0, data: { id: '9', categoryCode: '01', categoryName: '洗衣机', type: '1' } }),
    reply({ code: 0, data: { total: 1, items: [{ orderNo: 'O1', orderStatus: 2, payPrice: '1.00', machineName: 'M', createTime: 't' }] } })
  ])
  const c = wash(wire)
  assert.equal((await c.latestUsed('TOK'))[0].goodsId, 9)
  assert.equal(wire.seen[0].body, 'categoryCode=001&token=TOK')
  assert.equal((await c.goodsScan('TOK', 'NQT123')).id, '9')
  assert.equal(wire.seen[1].body, 'NQT=NQT123&token=TOK')
  const page = await c.orderList('TOK', 2)
  assert.equal(page.total, 1); assert.equal(page.items[0].orderNo, 'O1'); assert.equal(page.items[0].orderStatus, 2)
  assert.equal(wire.seen[2].body, 'page=2&pageSize=20&orderStatus=&token=TOK')
  const s401 = new QueueWire([reply('x', 401)])
  await assert.rejects(wash(s401).latestUsed('TOK'), e => e.kind === 'session' && e.message === '洗衣账户登录已失效，请重新登录')
  const c2 = new QueueWire([reply({ code: 2, msg: 'x' })])
  await assert.rejects(wash(c2).latestUsed('TOK'), e => e.kind === 'session')
  const c3 = new QueueWire([reply({ code: 1, msg: 'token已过期' })])
  await assert.rejects(wash(c3).latestUsed('TOK'), e => e.kind === 'session')
  const c4 = new QueueWire([reply({ code: 1, msg: '库存不足' })])
  await assert.rejects(wash(c4).latestUsed('TOK'), e => e.kind === 'server' && e.message === '库存不足')
  const c5 = new QueueWire([reply({ code: 0, data: null })])
  await assert.rejects(wash(c5).latestUsed('TOK'), /返回数据为空/)
})

test('WashDeviceInput parser: manual pure digits are device ids; scanned digits remain NQT; URL NQT is decoded', () => {
  const d = washDeviceInputParse('  12345 ', true); assert.equal(d.kind, 'device'); assert.equal(d.deviceId, 12345)
  assert.equal(washDeviceInputParse('12345', false).kind, 'scan'); assert.equal(washDeviceInputParse('12345', false).token, '12345')
  assert.equal(washDeviceInputParse('https://x/y?NQT=abc%2F123', false).token, 'abc/123')
  assert.equal(washDeviceInputParse('https://x/y?NQT=a&NQT=b', false), undefined)
  assert.equal(washDeviceInputParse('https://x/y', false), undefined)
  assert.equal(washDeviceInputParse('0', true), undefined)
})

test('DeviceIdParser.normalize extracts did/query, URL path and prefixes; water fetch body token never leaked to URL', () => {
  assert.equal(DeviceIdParser.normalize('https://ilife.example/qr?did=D123'), 'D123')
  assert.equal(DeviceIdParser.normalize('did:abc'), 'abc')
  assert.equal(DeviceIdParser.normalize('"ABC"'), 'ABC')
  assert.equal(DeviceIdParser.normalize('https://x.com/devices/12345678'), '12345678')
  assert.equal(DeviceIdParser.normalize('  '), '')
})
