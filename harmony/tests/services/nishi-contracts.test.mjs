// Handwritten integration contracts for generated Nishi modules. Synthetic data only, no IO.
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { root, useHostKits } from '../integration/host-kits.mjs'
const hooks = useHostKits({})
const { electricityParse } = await import(new URL('features/services/ElectricityClient.ts', root))
const { ElectricityService, parse: nishiParse } = await import(new URL('generated/NishiElectricity.ts', root))
const { ClassroomService, EmptyClassroomQuery } = await import(new URL('generated/NishiClassroom.ts', root))
hooks.deregister()

const FIXED_AT = 1766000000123
const vectors = [
  ['roomlist detail and modlist', JSON.stringify({ body: JSON.stringify({ roomlist: [
    { roomfullname: '东1-101', roomverify: 'v1', detaillist: [
      { businesstype: '0', devicename: '空调', use: '999', odd: '999', status: '1' },
      { businesstype: '0', devicename: '电表', use: '12.5', odd: '33.25', status: '1' },
    ] },
    { roomnum: 'B202', roomverify: 'v2', modlist: [{ businessType: '0', deviceName: '照明', todayUse: '2.5', remaining: '8', status: 0 }] },
  ] }) }), 'success'],
  ['double encoded single room', JSON.stringify(JSON.stringify({ roomfullname: 'C', roomverify: 'v3',
    detaillist: [{ use: 1, odd: 2, status: '1' }] })), 'success'],
  ['empty roomlist', JSON.stringify({ body: JSON.stringify({ roomlist: [] }) }), 'notBound'],
  ['existflag zero', JSON.stringify({ existflag: '0' }), 'notBound'],
  ['room not found', JSON.stringify({ message: '学号不存在', body: '' }), 'roomNotFound'],
  ['malformed json', 'not-json', 'malformed'],
  ['unknown shape', JSON.stringify({ foo: 'bar' }), 'unrecognized'],
]

function snapshot(result) {
  if (result.kind !== 'success') return { kind: result.kind }
  return { kind: result.kind, fetchedAt: result.snapshot.fetchedAt, rooms: result.snapshot.rooms.map(room => ({
    roomName: room.roomName, usedKwh: room.usedKwh, remainingKwh: room.remainingKwh,
    isPoweredOn: room.isPoweredOn, roomVerify: room.roomVerify,
  })) }
}

test('generated electricity parse matches existing electricityParse on synthetic vectors', () => {
  for (const [name, raw, expectedKind] of vectors) {
    const existing = electricityParse(raw, FIXED_AT)
    const generated = nishiParse(raw, FIXED_AT)
    assert.deepEqual([existing.kind, generated.kind], [expectedKind, expectedKind], name)
    assert.deepEqual(snapshot(generated), snapshot(existing), name)
  }
  assert.deepEqual(snapshot(nishiParse(vectors[0][1], FIXED_AT)), {
    kind: 'success', fetchedAt: FIXED_AT,
    rooms: [
      { roomName: '东1-101', usedKwh: 12.5, remainingKwh: 33.25, isPoweredOn: true, roomVerify: 'v1' },
      { roomName: 'B202', usedKwh: 2.5, remainingKwh: 8, isPoweredOn: false, roomVerify: 'v2' },
    ],
  })
})

test('generated ElectricityService.fetchRooms uses host inputs, opaque form, decryption and parse', () => {
  const decrypted = JSON.stringify({ roomlist: [{ roomfullname: 'A101', roomverify: 'rv-1',
    detaillist: [{ use: '12.5', odd: '33.25', status: '1' }] }] })
  /** Plain JS class matching the generated Host contract. */
  class FakeHost {
    constructor(body) { this.body = body; this.calls = [] }
    encryptRoomQuery(account, timestamp, randomStr) {
      this.calls.push({ name: 'encryptRoomQuery', account, timestamp, randomStr })
      return 'OPAQUE-ENC-9f2a'
    }
    decryptResponse(raw) {
      this.calls.push({ name: 'decryptResponse', raw })
      return this.body
    }
  }
  const host = new FakeHost(decrypted)
  const request = ElectricityService.fetchRooms(host, '2026001', '1766000000000', 'ABCDEFGHIJ')
  assert.equal(request.method, 'POST')
  assert.equal(request.url, 'https://xqh5.17wanxiao.com/smartWaterAndElectricityService/SWAEEncryptServlet')
  assert.deepEqual([...request.query], [])
  assert.deepEqual([...request.form], [
    ['encryptData', 'OPAQUE-ENC-9f2a'], ['randomStr', 'ABCDEFGHIJ'],
    ['timestamp', '1766000000000'], ['method', 'getbindroom'],
  ])
  assert.equal([...request.form.values()].includes('2026001'), false)
  assert.deepEqual([request.expired(302, ''), request.expired(401, ''), request.expired(200, '')], [true, true, false])
  const parsed = request.parse('OPAQUE-RESPONSE-BODY')
  assert.deepEqual(host.calls, [
    { name: 'encryptRoomQuery', account: '2026001', timestamp: '1766000000000', randomStr: 'ABCDEFGHIJ' },
    { name: 'decryptResponse', raw: 'OPAQUE-RESPONSE-BODY' },
  ])
  assert.equal(parsed.kind, 'success')
  assert.deepEqual(parsed.snapshot.rooms.map(room => ({
    roomName: room.roomName, usedKwh: room.usedKwh, remainingKwh: room.remainingKwh,
    isPoweredOn: room.isPoweredOn, roomVerify: room.roomVerify,
  })), [{ roomName: 'A101', usedKwh: 12.5, remainingKwh: 33.25, isPoweredOn: true, roomVerify: 'rv-1' }])
  assert.ok(Number.isFinite(parsed.snapshot.fetchedAt) && parsed.snapshot.fetchedAt > 0)
})

test('generated ClassroomService.rooms matches Android query and form contract', () => {
  const base = 'https://jwgl.example/jwglxt/'
  const query = new EmptyClassroomQuery(2025, 2, 16, 2, new Set([1, 2]), '1', '04')
  const request = ClassroomService.rooms(base, query, 1766000000000)
  assert.equal(request.method, 'POST')
  assert.equal(request.url, base + 'cdjy/cdjy_cxKxcdlb.html')
  assert.deepEqual([...request.query], [['doType', 'query'], ['gnmkdm', 'N2155']])
  assert.deepEqual([...request.form], [
    ['fwzt', 'cx'], ['xqh_id', '1'], ['xnm', '2025'], ['xqm', '12'], ['cdlb_id', ''],
    ['cdejlb_id', ''], ['qszws', ''], ['jszws', ''], ['cdmc', ''], ['lh', '04'], ['jyfs', '0'],
    ['cdjylx', ''], ['zcd', '32768'], ['xqj', '2'], ['jcd', '3'], ['_search', 'false'],
    ['nd', '1766000000000'], ['queryModel.showCount', '5000'], ['queryModel.currentPage', '1'],
    ['queryModel.sortName', 'cdbh'], ['queryModel.sortOrder', 'asc'], ['time', '1'],
  ])
  assert.equal(request.headers.get('X-Requested-With'), 'XMLHttpRequest')
  assert.equal(request.headers.get('Accept'), 'application/json, text/javascript, */*; q=0.01')
  assert.ok(request.headers.get('User-Agent').startsWith('Mozilla/5.0'))
  assert.equal(request.headers.get('Referer'), base + 'cdjy/cdjy_cxKxcdlb.html?gnmkdm=N2155&layout=default')
  assert.deepEqual([request.expired(901, ''), request.expired(200, '{"items":[]}')], [true, false])
})
