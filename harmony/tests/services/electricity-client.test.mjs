// 宿舍电费 ElectricityClient 合成单测：纯内存 ElectricityWire，无真实网络、无真实账号。
import { strict as assert } from 'node:assert'
import crypto from 'node:crypto'
import { test } from 'node:test'
import { root, useHostKits } from '../integration/host-kits.mjs'
const hooks = useHostKits({})
const {
  ELECTRICITY_DEFAULT_COMMAND, ELECTRICITY_USER_AGENT, ELECTRICITY_SCHOOL_CODE,
  ElectricityClient, ElectricityCrypto, ElectricityError, electricityAccountNormalize,
  electricityBuildingMatches, electricityBuildingNormalize, electricityDecryptEnvelope,
  electricityParse, electricityParseAreas, electricityParseBind, electricityParseJsonObject,
  electricityToParitySnapshot
} = await import(new URL('features/services/ElectricityClient.ts', root))
hooks.deregister()

class QueueWire {
  constructor(replies) { this.queue = replies.slice(); this.seen = [] }
  async send(request) { this.seen.push(request); assert.ok(this.queue.length > 0, 'unexpected request'); const next = this.queue.shift(); if (next instanceof Error) throw next; return next }
  exhausted() { assert.equal(this.queue.length, 0) }
}
const reply = (body, status = 200) => ({ status, body: typeof body === 'string' ? body : JSON.stringify(body) })
const FIXED_NOW = 1766000000000
const make = (wire) => new ElectricityClient(wire, { now: () => FIXED_NOW, randomString: () => 'ABCDEFGHIJ' })

function decodeBody(request) {
  const p = new URLSearchParams(request.body)
  const ts = p.get('timestamp'); const rs = p.get('randomStr'); const method = p.get('method')
  const clear = ElectricityCrypto.decrypt(p.get('encryptData'), ElectricityCrypto.requestKey(ts, rs))
  const env = JSON.parse(clear)
  return { ts, rs, method, env, param: JSON.parse(env.param) }
}

test('ElectricityCrypto: requestKey prefix rule, alphabet length and AES-128-ECB/PKCS7 matches Node crypto', () => {
  assert.equal(ElectricityCrypto.requestKey('1766000000000', 'ABCDEFGHIJ'), '000000ABCDEFGHIJ') // even digit sum -> suffix 6
  assert.equal(ElectricityCrypto.requestKey('1766000000001', 'ABCDEFGHIJ'), '176600ABCDEFGHIJ') // odd -> prefix 6
  const rnd = ElectricityCrypto.randomString(10)
  assert.equal(rnd.length, 10); assert.match(rnd, /^[0-9A-Z]{10}$/)
  const ours = ElectricityCrypto.encrypt('hello', '0123456789abcdef')
  const c = crypto.createCipheriv('aes-128-ecb', Buffer.from('0123456789abcdef'), null)
  const expected = Buffer.concat([c.update('hello', 'utf8'), c.final()]).toString('base64')
  assert.equal(ours, expected)
  assert.equal(ElectricityCrypto.decrypt(ours, '0123456789abcdef'), 'hello')
  assert.throws(() => ElectricityCrypto.decrypt(ours, 'ffffffffffffffff'), /电费响应无法解密/)
  assert.equal(electricityAccountNormalize('  2026001 '), '2026001')
  assert.equal(electricityAccountNormalize('abc'), '')
  assert.equal(electricityAccountNormalize('123'), '')
})

test('electricityDecryptEnvelope: decrypt result_ true body string, body object, and pass-through fallbacks', () => {
  const ts = '1766000000000'; const rs = 'ABCDEFGHIJ'; const key = ElectricityCrypto.requestKey(ts, rs)
  const body = JSON.stringify({ roomlist: [{ roomfullname: 'A101', roomverify: 'rv', detaillist: [{ use: 1, odd: 2, status: 1 }] }] })
  const clear = JSON.stringify({ result_: true, body })
  const raw = JSON.stringify({ encryptData: ElectricityCrypto.encrypt(clear, key), timestamp: ts, randomStr: rs })
  assert.equal(electricityDecryptEnvelope(raw), body)
  const objClear = JSON.stringify({ result_: 'true', body: { a: 1 } })
  const raw2 = JSON.stringify({ encryptData: ElectricityCrypto.encrypt(objClear, key), timestamp: ts, randomStr: rs })
  assert.equal(electricityDecryptEnvelope(raw2), '{"a":1}')
  const falseClear = JSON.stringify({ result_: false, body: 'ignored' })
  assert.equal(electricityDecryptEnvelope(JSON.stringify({ encryptData: ElectricityCrypto.encrypt(falseClear, key), timestamp: ts, randomStr: rs })), falseClear)
  assert.equal(electricityDecryptEnvelope('not json'), 'not json')
  assert.equal(electricityDecryptEnvelope(JSON.stringify({ encryptData: 'bad', timestamp: ts, randomStr: rs })), JSON.stringify({ encryptData: 'bad', timestamp: ts, randomStr: rs }))
})

test('electricityParse success: roomlist and detail meter selection / fallback fields', () => {
  const normal = { roomfullname: '东1-101', roomverify: 'v1', detaillist: [
    { businesstype: '0', devicename: '空调', use: '999', odd: '999', status: '1' },
    { businesstype: '0', devicename: '电表', use: '12.5', odd: '33.25', status: '1' }
  ] }
  const modRoom = { roomnum: 'B202', roomverify: 'v2', modlist: [{ businessType: '0', deviceName: '照明', todayUse: '2.5', remaining: '8', status: 0 }] }
  const raw = JSON.stringify({ body: JSON.stringify({ roomlist: [normal, modRoom] }) })
  const r = electricityParse(raw, 1234)
  assert.equal(r.kind, 'success'); assert.equal(r.snapshot.fetchedAt, 1234)
  assert.equal(r.snapshot.rooms.length, 2)
  assert.deepEqual([r.snapshot.rooms[0].roomName, r.snapshot.rooms[0].usedKwh, r.snapshot.rooms[0].remainingKwh, r.snapshot.rooms[0].isPoweredOn, r.snapshot.rooms[0].roomVerify], ['东1-101', 12.5, 33.25, true, 'v1'])
  assert.deepEqual([r.snapshot.rooms[1].roomName, r.snapshot.rooms[1].usedKwh, r.snapshot.rooms[1].remainingKwh, r.snapshot.rooms[1].isPoweredOn], ['B202', 2.5, 8, false])
  // nested JSON strings + single payload + existflag notBound
  const single = JSON.stringify({ roomfullname: 'C', detaillist: [{ use: 1, odd: 2, status: '1' }] })
  assert.equal(electricityParse(JSON.stringify(JSON.stringify(single))).kind, 'success')
  assert.equal(electricityParse(JSON.stringify({ existflag: '0' })).kind, 'notBound')
  const empty = electricityParse(JSON.stringify({ body: JSON.stringify({ roomlist: [] }) }))
  assert.equal(empty.kind, 'notBound')
})

test('electricityParse error states: malformed / roomNotFound / unrecognized', () => {
  assert.equal(electricityParse('not-json').kind, 'malformed')
  assert.equal(electricityParse(JSON.stringify({ message: '学号不存在', body: '' })).kind, 'roomNotFound')
  assert.equal(electricityParse(JSON.stringify({ message: '没有查询到该宿舍', body: '' })).kind, 'roomNotFound')
  assert.equal(electricityParse(JSON.stringify({ foo: 'bar' })).kind, 'unrecognized')
  assert.equal(electricityParseJsonObject({ roomlist: [{ roomfullname: 'A', detaillist: [{ use: 'x', odd: 1 }] }] }).kind, 'unrecognized')
})

test('electricityParseAreas and electricityParseBind: wrapped data, ids/names, bind outcomes', () => {
  const areas = electricityParseAreas(JSON.stringify({ result_: true, body: JSON.stringify({ data: [
    { id: '11', zonename: '东区' }, { value: 22, name: '西区' }, { name: 'no-id' }
  ] }) }), 'OWNWaterElecService')
  assert.equal(areas.length, 2); assert.equal(areas[0].id, 11); assert.equal(areas[0].name, '东区'); assert.equal(areas[0].command, 'OWNWaterElecService')
  assert.equal(areas[1].id, 22); assert.equal(areas[1].name, '西区')
  assert.equal(electricityParseAreas(JSON.stringify({ body: [{ id: 1, label: '楼' }] }), 'x').length, 1)
  const ok = electricityParseBind(JSON.stringify({ result: 0, roomfullname: '东1-101' }))
  assert.equal(ok.kind, 'success'); assert.equal(ok.roomName, '东1-101')
  const fail = electricityParseBind(JSON.stringify({ result: 1, message: '房间号不存在' }))
  assert.equal(fail.kind, 'failed'); assert.equal(fail.message, '房间号不存在')
  assert.equal(electricityParseBind(JSON.stringify({ result_: false })).kind, 'failed')
  assert.equal(electricityParseBind(JSON.stringify({ encryptData: 'x' })).kind, 'unavailable')
})

test('ElectricityClient.fetchRooms builds the exact encrypted envelope and headers; decrypts response envelope', async () => {
  const wire = new QueueWire([reply(JSON.stringify({ roomlist: [{ roomfullname: 'A1', detaillist: [{ use: '0', odd: '9.5', status: '0' }] }] }))])
  const client = make(wire)
  const r = await client.fetchRooms('2026001')
  assert.equal(r.kind, 'success'); assert.equal(r.snapshot.rooms[0].remainingKwh, 9.5)
  const req = wire.seen[0]
  assert.equal(req.url, 'https://xqh5.17wanxiao.com/smartWaterAndElectricityService/SWAEEncryptServlet')
  assert.equal(req.method, 'POST')
  assert.equal(req.headers['Content-Type'], 'application/x-www-form-urlencoded; charset=UTF-8')
  assert.equal(req.headers['User-Agent'], ELECTRICITY_USER_AGENT)
  assert.equal(req.headers['Accept'], 'application/json, text/plain, */*')
  assert.equal(req.headers['Origin'], 'https://xqh5.17wanxiao.com')
  assert.equal(req.headers['X-Requested-With'], 'com.newcapec.mobile.ncp')
  assert.equal(req.headers['Referer'], 'https://xqh5.17wanxiao.com/userwaterelecmini/index.html')
  const d = decodeBody(req)
  assert.equal(d.ts, String(FIXED_NOW)); assert.equal(d.rs, 'ABCDEFGHIJ'); assert.equal(d.method, 'getbindroom')
  assert.equal(d.env.customercode, ELECTRICITY_SCHOOL_CODE); assert.equal(d.env.command, ELECTRICITY_DEFAULT_COMMAND)
  assert.equal(d.env.method, 'getbindroom'); assert.equal(d.param.cmd, 'getbindroom'); assert.equal(d.param.account, '2026001'); assert.equal(d.param.timestamp, String(FIXED_NOW))
  wire.exhausted()
})

test('ElectricityClient.roomDetail uses fallback account + 17-digit timestamp preserved; other list calls use command and ids', async () => {
  const wire = new QueueWire([reply(JSON.stringify({ roomfullname: 'S', detaillist: [{ use: 1, odd: 2 }] }))])
  const client = make(wire)
  await client.roomDetail('', 'rv-1')
  const d = decodeBody(wire.seen[0])
  assert.equal(d.param.account, '00000000'); assert.equal(d.param.roomverify, 'rv-1')
  assert.equal(d.param.timestamp, '20251218033320000') // FIXED_NOW in Asia/Shanghai, yyyyMMddHHmmss + '000'
  assert.equal(d.param.cmd, 'h5_getstuindexpage')
  wire.exhausted()
  const wire2 = new QueueWire([reply(JSON.stringify({ data: [{ id: 5, name: '东区' }] })), reply(JSON.stringify({ data: [{ id: 6, name: '1号楼' }] }))])
  const c2 = make(wire2)
  const zones = await c2.zones('')
  assert.equal(zones[0].id, 5); assert.equal(decodeBody(wire2.seen[0]).param.account, '00000000')
  const b = await c2.buildings('2026001', 5, 'OWNWaterElecService')
  assert.equal(b[0].name, '1号楼'); assert.equal(decodeBody(wire2.seen[1]).env.command, 'OWNWaterElecService'); assert.equal(decodeBody(wire2.seen[1]).param.zoneid, 5)
  wire2.exhausted()
})

test('ElectricityClient errors: HTTP non-2xx -> server, empty -> server, wire throw -> network', async () => {
  let client = make(new QueueWire([reply('x', 500)]))
  await assert.rejects(client.fetchRooms('2026001'), e => e instanceof ElectricityError && e.kind === 'server' && e.message === '宿舍电费接口暂时不可用')
  client = make(new QueueWire([reply('', 200)]))
  await assert.rejects(client.fetchRooms('2026001'), e => e instanceof ElectricityError && e.kind === 'server' && e.message === '宿舍电费接口返回为空')
  client = make(new QueueWire([new Error('socket')]))
  await assert.rejects(client.fetchRooms('2026001'), e => e instanceof ElectricityError && e.kind === 'network')
})

test('ElectricityClient bindRoom exact params and building search normalizer', async () => {
  const wire = new QueueWire([reply(JSON.stringify({ result: 0, roomfullname: '东1-101' }))])
  const out = await make(wire).bindRoom('2026001', 3, 4, 5, 101)
  assert.equal(out.kind, 'success')
  const d = decodeBody(wire.seen[0])
  assert.equal(d.method, 'bindroom'); assert.deepEqual(d.param, { zoneid: 3, buildid: 4, floorid: 5, roomnum: 101, cmd: 'bindroom', account: '2026001', timestamp: String(FIXED_NOW) })
  assert.equal(electricityBuildingNormalize('东区 3号楼'), '东区3#')
  assert.equal(electricityBuildingMatches('西区三号楼', '西区', '三号楼'), true)
  assert.equal(electricityBuildingMatches('', '东区', '1号楼'), true)
})
