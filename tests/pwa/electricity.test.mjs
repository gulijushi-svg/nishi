import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { electricityZip } from '../../pwa/deploy/build-electricity.mjs'
import { handler, main_handler } from '../../pwa/deploy/electricity-fc-function.mjs'
import { createAppServer } from '../../pwa/server/index.mjs'
import { ElectricityClient } from '../../pwa/server/services.mjs'
import { normalizeElectricity } from '../../pwa/data.js'

const require = createRequire(new URL('../../pwa/package.json', import.meta.url))
const { unzipSync } = require('fflate')
const functionUrl = 'https://fixture.example.org/'
const functionToken = randomBytes(32).toString('hex')
const digest = createHash('sha256').update(functionToken).digest('hex')
const headers = { 'X-Nishi-Token': functionToken, 'Content-Type': 'application/json' }
const event = payload => ({ httpMethod: 'POST', headers, path: '/', body: JSON.stringify(payload) })
const fixture = {
  roomfullname: '示例公寓 101',
  detaillist: [
    { businesstype: '1', devicename: '水表', odd: '5', use: '2' },
    { businesstype: '0', devicename: '空调', odd: '26', use: '3' },
    { businesstype: '0', devicename: '照明', odd: '86.52', use: '11', status: '1' },
  ],
}
const originalFetch = globalThis.fetch

function configure(t) {
  const previous = process.env.NISHI_ELEC_TOKEN_SHA256
  process.env.NISHI_ELEC_TOKEN_SHA256 = digest
  t.after(() => {
    if (previous === undefined) delete process.env.NISHI_ELEC_TOKEN_SHA256
    else process.env.NISHI_ELEC_TOKEN_SHA256 = previous
  })
}

test('SCF and FC require server authentication and reject unsafe or malformed inputs before contacting campus', async t => {
  configure(t)
  const transport = t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected request') })
  const base = event({ action: 'zones' })
  const bad = [
    [{ ...base, httpMethod: 'GET' }, 405],
    [{ ...base, httpMethod: 'OPTIONS' }, 405],
    [{ ...base, headers: { origin: 'https://fake.example.org' } }, 401],
    [{ ...base, headers: { 'x-nishi-token': 'a'.repeat(64) } }, 401],
    [{ ...base, body: '{' }, 400],
    [{ ...base, body: ' '.repeat(4100) }, 413],
    [event({ action: 'constructor' }), 400],
    [event({ action: 'rooms', account: 'x' }), 400],
    [event({ action: 'bind', account: '' }), 400],
    [event({ action: 'bind', account: '20240001', zoneId: 1, buildId: 2, floorId: null, roomNum: 4 }), 400],
    [event({ action: 'floors', buildId: 2, command: 'other' }), 400],
  ]
  for (const [request, status] of bad) {
    const out = await main_handler(request)
    assert.equal(out.statusCode, status)
    assert.equal(out.headers['Access-Control-Allow-Origin'], undefined)
    assert.equal(JSON.parse(out.body).ok, false)
    assert.ok(!out.body.includes(functionToken))
  }
  delete process.env.NISHI_ELEC_TOKEN_SHA256
  assert.equal((await handler(Buffer.from(JSON.stringify(base)))).statusCode, 503)
  assert.equal(transport.mock.callCount(), 0)
})

test('FC v3 Buffer events and SCF JSON events use the same meter, including a real zero reading', async t => {
  configure(t)
  const bodies = [fixture, { roomfullname: '西区 102', modList: [{ remaining: 0, todayUse: 2.1, status: 0 }] },
    { roomlist: [] }, { roomfullname: '仅有房间名' }, { result_: false, message_: '服务异常' }]
  t.mock.method(globalThis, 'fetch', async () => Response.json(bodies.shift()))
  const base = event({ action: 'rooms', account: '20240001' })
  const fc = {
    requestContext: { http: { method: 'POST' } }, rawPath: '/',
    headers: { 'x-nishi-token': functionToken }, isBase64Encoded: true,
    body: Buffer.from(base.body).toString('base64'),
  }
  const response = await handler(Buffer.from(JSON.stringify(fc)))
  assert.equal(response.statusCode, 200)
  assert.equal(response.headers['Cache-Control'], 'no-store')
  assert.equal(JSON.parse(response.body).rooms[0].remainingKwh, 86.52)
  const zero = await main_handler({ ...base, isBase64Encoded: 'false' })
  assert.equal(JSON.parse(zero.body).rooms[0].remainingKwh, 0)
  const empty = await main_handler(base)
  assert.equal(JSON.parse(empty.body).kind, 'notBound')
  for (let i = 0; i < 2; i++) {
    const failed = await main_handler(base)
    assert.equal(failed.statusCode, 502)
    assert.equal(JSON.parse(failed.body).rooms, undefined)
  }
})

test('single-file ZIP runs as index.main_handler and serves all six PWA actions, with no real upstream calls', async t => {
  configure(t)
  const files = unzipSync(await electricityZip())
  assert.deepEqual(Object.keys(files), ['index.js'])
  const code = Buffer.from(files['index.js']).toString()
  assert.doesNotMatch(code, /qiekj\.com|pocketuni\.net|ilife798\.com|\.data\/|\.pem\b/)
  assert.ok(!code.includes(functionToken) && !code.includes(digest))
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'nishi-scf-'))
  t.after(() => rmSync(tmp, { recursive: true, force: true }))
  const file = path.join(tmp, 'index.js')
  writeFileSync(file, code)
  const scf = require(file)
  assert.equal(typeof scf.handler, 'function')
  const methods = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(new URL(url).hostname, 'xqh5.17wanxiao.com')
    const params = new URLSearchParams(init.body)
    const method = params.get('method')
    assert.ok(params.get('jmData'))
    methods.push(method)
    const results = {
      getbindroom: fixture, getzonelist: [{ id: 1, name: '校区' }],
      getbuildlist: [{ id: 2, name: '公寓' }], getfloorlist: [{ id: 3, name: '一层' }],
      getroomnumlist: [{ id: 4, name: '101' }], bindroom: { result: 0, roomfullname: '公寓 101' },
    }
    return Response.json(results[method])
  })
  const fetchImpl = async (url, init) => {
    assert.equal(url, functionUrl)
    assert.equal(init.redirect, 'error')
    assert.deepEqual(Object.keys(init.headers).sort(), ['Content-Type', 'X-Nishi-Token'])
    const scfResult = await scf.main_handler({ httpMethod: init.method, headers: init.headers, path: '/', body: init.body })
    return new Response(scfResult.body, { headers: scfResult.headers, status: scfResult.statusCode })
  }
  const server = createAppServer({ fetchImpl, electricityOptions: { functionUrl, functionToken } })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const base = 'http://127.0.0.1:' + server.address().port
  const session = await originalFetch(base + '/api/status')
  const cookie = session.headers.get('set-cookie').split(';')[0]
  const account = '20240001'
  const bind = { account, zoneId: 1, buildId: 2, floorId: 3, roomNum: 4 }
  const call = async (action, input = {}, expectedStatus = 200, type = 'application/json') => {
    const res = await originalFetch(base + '/api/electricity/' + action, {
      method: 'POST', headers: { cookie, 'Content-Type': type }, body: JSON.stringify(input),
    })
    const result = await res.json()
    assert.equal(res.status, expectedStatus, JSON.stringify(result))
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.ok(!JSON.stringify(result).includes(functionToken))
    return result
  }
  await call('bind', bind, 401)
  await call('bind', bind, 415, 'text/plain')
  server.store.sessions.get(cookie.split('=')[1]).teaching = { account }
  await call('bind', { ...bind, account: '20240002' }, 403)
  assert.equal(methods.length, 0)
  assert.equal((await call('rooms')).rooms[0].remainingKwh, 86.52)
  assert.equal((await call('zones')).items[0].id, 1)
  const buildings = (await call('buildings', { zoneId: 1 })).items
  assert.equal(buildings.length, 2)
  assert.notEqual(buildings[0].command, buildings[1].command)
  assert.equal((await call('floors', { buildId: 2, command: buildings[0].command })).items[0].id, 3)
  assert.equal((await call('room-list', { floorId: 3 })).items[0].id, 4)
  assert.equal((await call('bind', bind)).roomName, '公寓 101')
  assert.deepEqual(methods, ['getbindroom', 'getzonelist', 'getbuildlist', 'getbuildlist', 'getfloorlist', 'getroomnumlist', 'bindroom'])
})

test('the server never treats bad configuration, provider errors or incomplete readings as unbound rooms', async () => {
  for (const options of [
    { functionUrl: 'http://example.org', functionToken }, { functionUrl, functionToken: '' },
    { functionUrl: 'https://user:pwd@example.org', functionToken },
  ]) {
    const ec = new ElectricityClient(() => assert.fail('no outbound request allowed'), options)
    await assert.rejects(ec.fetchRooms('20240001'), /服务配置/)
  }
  for (const bad of [
    { ok: true }, { ok: true, kind: 'success', rooms: [] },
    { ok: true, kind: 'success', rooms: [{ roomName: 'A', remainingKwh: null }] },
    { statusCode: 200, body: '{}' }, { ok: false, error: '查询失败' },
  ]) {
    const ec = new ElectricityClient(async () => Response.json(bad), { functionUrl, functionToken })
    await assert.rejects(ec.fetchRooms('20240001'), /数据不完整|查询失败/)
  }
  const noAuth = new ElectricityClient(async () => new Response('Unauthorized', { status: 401 }), { functionUrl, functionToken })
  await assert.rejects(noAuth.fetchRooms('20240001'), /认证失败/)
})

test('old or corrupted electricity data cannot crash the home page or fabricate readings', () => {
  const room = { roomName: 'A', remainingKwh: 0, usedKwh: 0, isPoweredOn: false }
  const result = normalizeElectricity({ account: ' 20240001 ', rooms: [null, { roomName: 'B' }, room], threshold: -1, fetchedAt: 12 })
  assert.deepEqual(result, { account: '20240001', rooms: [room], threshold: 15, fetchedAt: 12 })
  assert.deepEqual(normalizeElectricity({ rooms: false, fetchedAt: 20 }).rooms, [])
})
