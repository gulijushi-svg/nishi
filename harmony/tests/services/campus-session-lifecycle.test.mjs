import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { root, useHostKits } from '../integration/host-kits.mjs'

// Synthetic platform doubles: no real network, SMS, QR camera, AssetStore, or payment SDK.
const storageMap = new Map()
globalThis.AppStorage = {
  get(key) { return storageMap.get(key) },
  setOrCreate(key, value) { storageMap.set(key, value) }
}

function deferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const decoder = new TextDecoder('utf-8')
const encoder = new TextEncoder()

const TAG = {
  ALIAS: 1,
  SECRET: 2,
  ACCESSIBILITY: 3,
  SYNC_TYPE: 4,
  CONFLICT_RESOLUTION: 5,
  RETURN_TYPE: 6,
  RETURN_LIMIT: 7
}

const assetState = {
  store: new Map(),
  failAdd: 0,
  failRemove: 0,
  failQuery: 0,
  onQuery: undefined,
  onAdd: undefined,
  onRemove: undefined,
  events: []
}

function aliasOf(map) {
  const bytes = map.get(TAG.ALIAS)
  return bytes instanceof Uint8Array ? decoder.decode(bytes) : ''
}

const assetKit = {
  Tag: TAG,
  ReturnType: { ALL: 1 },
  Accessibility: { DEVICE_FIRST_UNLOCKED: 1 },
  SyncType: { NEVER: 0 },
  ConflictResolution: { OVERWRITE: 1 },
  async query(map) {
    const key = aliasOf(map)
    assetState.events.push('query:' + key)
    if (assetState.onQuery) await assetState.onQuery(key)
    if (assetState.failQuery > 0) {
      assetState.failQuery--
      const err = new Error('asset unavailable')
      err.code = 24000001
      throw err
    }
    if (!assetState.store.has(key)) {
      const err = new Error('not found')
      err.code = 24000002
      throw err
    }
    const secret = new Uint8Array(assetState.store.get(key))
    return [new Map([[TAG.SECRET, secret]])]
  },
  async add(map) {
    const key = aliasOf(map)
    const raw = map.get(TAG.SECRET)
    const copy = raw instanceof Uint8Array ? new Uint8Array(raw) : new Uint8Array(0)
    assetState.events.push('add:' + key)
    if (assetState.onAdd) await assetState.onAdd(key, decoder.decode(copy))
    if (assetState.failAdd > 0) {
      assetState.failAdd--
      const err = new Error('add failed')
      err.code = 24000001
      throw err
    }
    assetState.store.set(key, copy)
  },
  async remove(map) {
    const key = aliasOf(map)
    assetState.events.push('remove:' + key)
    if (assetState.onRemove) await assetState.onRemove(key)
    if (assetState.failRemove > 0) {
      assetState.failRemove--
      const err = new Error('remove failed')
      err.code = 24000001
      throw err
    }
    if (!assetState.store.has(key)) {
      const err = new Error('not found')
      err.code = 24000002
      throw err
    }
    assetState.store.delete(key)
  }
}

const httpState = {
  queue: [],
  requests: [],
  handler: undefined
}

class FakeRequest {
  constructor(url, method, headers, body = '') {
    this.url = url
    this.method = method
    this.headers = headers
    this.body = body
  }
}

const rcpKit = {
  Request: FakeRequest,
  createSession() {
    return {
      async fetch(req) {
        httpState.requests.push(req)
        if (httpState.handler) return await httpState.handler(req)
        const next = httpState.queue.shift()
        assert.ok(next, 'unexpected synthetic HTTP request: ' + req.url)
        const resolved = typeof next === 'function' ? await next(req) : next
        if (resolved instanceof Error) throw resolved
        return {
          statusCode: resolved.status ?? 200,
          body: resolved.bytes,
          toString() { return resolved.body ?? '' }
        }
      },
      close() {}
    }
  }
}

const scanState = {
  handler: undefined,
  calls: 0
}

const scanKit = {
  scanCore: { ScanType: { QR_CODE: 1 } },
  scanBarcode: {
    async startScanForResult(context, options) {
      scanState.calls++
      assert.ok(context)
      assert.deepEqual(options.scanTypes, [1])
      if (scanState.handler) return await scanState.handler()
      return { originalValue: '' }
    }
  }
}

const arkTsKit = {
  util: {
    TextEncoder: class { encodeInto(text) { return encoder.encode(text) } },
    TextDecoder: { create() { return { decodeToString(bytes) { return decoder.decode(bytes) } } } },
    Base64Helper: class { encodeToStringSync(bytes) { return Buffer.from(bytes).toString('base64') } }
  }
}

const hooks = useHostKits({
  '@kit.AbilityKit': { common: {} },
  '@kit.ArkTS': arkTsKit,
  '@kit.AssetStoreKit': { asset: assetKit },
  '@kit.BasicServicesKit': { BusinessError: Error },
  '@kit.RemoteCommunicationKit': { rcp: rcpKit },
  '@kit.ScanKit': scanKit
})

async function loadShared() {
  const load = name => import(new URL('features/services/' + name, root))
  const session = await load('ServiceSession.ets')
  const native = await load('ServiceNative.ets')
  const gate = await load('ServiceScanGate.ts')
  const model = await load('ServiceParityModel.ts')
  const client = await load('WaterWashClient.ts')
  const elec = await load('ElectricityClient.ts')
  return { session, native, gate, model, client, elec }
}

const shared = await loadShared()
hooks.deregister()
after(() => {
  delete globalThis.nishiTestKits
  delete globalThis.AppStorage
})

function setAsset(kind, value) {
  assetState.store.set('nishi.campus.v1.' + kind, encoder.encode(value))
}

function getAsset(kind) {
  const raw = assetState.store.get('nishi.campus.v1.' + kind)
  return raw ? decoder.decode(raw) : undefined
}

function replyJson(obj, status = 200) {
  return { status, body: JSON.stringify(obj) }
}

function roomPayload(rooms) {
  return JSON.stringify({
    roomlist: rooms.map(r => ({
      roomfullname: r.name,
      roomverify: r.verify,
      detaillist: [{ businesstype: '0', use: r.used, odd: r.remaining, status: r.on ? 1 : 0 }]
    }))
  })
}

async function resetEnv() {
  assetState.failAdd = 0
  assetState.failRemove = 0
  assetState.failQuery = 0
  assetState.onQuery = undefined
  assetState.onAdd = undefined
  assetState.onRemove = undefined
  assetState.events = []
  httpState.queue = []
  httpState.requests = []
  httpState.handler = undefined
  scanState.handler = undefined
  scanState.calls = 0
  storageMap.clear()
  storageMap.set('nishiDemoMode', false)
  shared.session.campusModeChanged(false)
  assetState.store.clear()
  for (const kind of ['water', 'wash', 'electricity']) {
    if (shared.session.serviceActive(kind)) {
      await shared.session.logoutCampus(kind)
    }
  }
  assetState.store.clear()
  assetState.events = []
  httpState.requests = []
  storageMap.clear()
  storageMap.set('nishiDemoMode', false)
  shared.session.campusModeChanged(false)
}

beforeEach(async () => { await resetEnv() })

test('logout deletes secure storage before broadcasting state and remains retryable on failure', async t => {
  let now = 1700000000000
  t.mock.method(Date, 'now', () => now)
  const { session } = shared
  httpState.queue.push(
    replyJson({ code: 0 }),
    replyJson({ code: 0, data: { al: { token: 'WATER_TOK_1' } } }),
    replyJson({ code: 0, data: { account: { id: 'a' }, favos: [] } })
  )
  await session.sendCampusSms('water', '13800000001', 'ABCD', 'KEY1')
  await session.loginCampus('water', '13800000001', '123456', () => true)
  await session.selectWaterDevice('DEV001')
  assert.equal(session.serviceActive('water'), true)
  assert.equal(storageMap.get('nishiWaterConnected'), true)
  assert.equal(getAsset('water'), 'WATER_TOK_1')
  assert.equal(getAsset('waterDevice'), 'DEV001')

  // First logout attempt fails on removing primary token: MUST stay connected and NOT broadcast false!
  assetState.failRemove = 1
  const revisionBefore = storageMap.get('nishiCampusRevision')
  await assert.rejects(session.logoutCampus('water'), /SECURE_STORE_UNAVAILABLE/)
  assert.equal(session.serviceActive('water'), true)
  assert.equal(storageMap.get('nishiWaterConnected'), true)
  assert.equal(storageMap.get('nishiCampusRevision'), revisionBefore)
  assert.equal(getAsset('water'), 'WATER_TOK_1')

  // Verify remove happens BEFORE connected flips to false on successful retry.
  let connectedDuringRemove
  assetState.onRemove = key => {
    if (key === 'nishi.campus.v1.water') connectedDuringRemove = storageMap.get('nishiWaterConnected')
  }
  await session.logoutCampus('water')
  assert.equal(connectedDuringRemove, true, 'must still be connected until AssetStore removal succeeds')
  assert.equal(session.serviceActive('water'), false)
  assert.equal(storageMap.get('nishiWaterConnected'), false)
  assert.equal(getAsset('water'), undefined)
  assert.equal(getAsset('waterDevice'), undefined)
})

test('session expiry deletes secure storage safely and retries cleanup without extra network calls on failure', async () => {
  const { session, client } = shared
  httpState.queue.push(
    replyJson({ code: 0, data: { token: 'WASH_TOK_1' } }),
    replyJson({ code: 0, data: { id: 'u1', phone: '13800000002', balance: '12.00' } })
  )
  await session.loginCampus('wash', '13800000002', '654321', () => true)
  assert.equal(session.serviceActive('wash'), true)
  assert.equal(getAsset('wash'), 'WASH_TOK_1')

  // Expire session via real WashClient 401 while AssetStore remove fails: must stay aligned with disk & throw WaterWashError(session).
  assetState.failRemove = 1
  httpState.queue.push(replyJson({ code: 2, msg: '登录已过期' }, 401))
  let blockCalls = 0
  await assert.rejects(
    session.withCampusAccount('wash', async token => {
      blockCalls++
      return await session.washClient.validateSession(token)
    }),
    err => err instanceof client.WaterWashError && err.kind === 'session' && err.message.includes('清理本机凭据失败')
  )
  assert.equal(blockCalls, 1)
  assert.equal(session.serviceActive('wash'), true)
  assert.equal(storageMap.get('nishiWashConnected'), true)
  assert.equal(getAsset('wash'), 'WASH_TOK_1')

  // Next withCampusAccount retries deletion WITHOUT invoking network block, then broadcasts disconnected.
  await assert.rejects(
    session.withCampusAccount('wash', async () => {
      blockCalls++
      return 'should not run'
    }),
    err => err instanceof client.WaterWashError && err.kind === 'session'
  )
  assert.equal(blockCalls, 1, 'expired session must not hit network again while retrying cleanup')
  assert.equal(session.serviceActive('wash'), false)
  assert.equal(storageMap.get('nishiWashConnected'), false)
  assert.equal(getAsset('wash'), undefined)
})

test('demo mode toggle invalidates in-flight requests, blocks real HTTP before AppStorage updates, and prevents false logout', async () => {
  const { session, client } = shared
  httpState.queue.push(
    replyJson({ code: 0, data: { token: 'WASH_REAL' } }),
    replyJson({ code: 0, data: { id: 'u1', phone: '13800000003', balance: '20.00' } })
  )
  await session.loginCampus('wash', '13800000003', '111111', () => true)
  assert.equal(session.serviceActive('wash'), true)

  // Pause an in-flight balance request, toggle demo ON then back OFF, then fail the stale call with 401.
  const gate = deferred()
  const inflight = session.withCampusAccount('wash', async () => {
    await gate.promise
    throw client.waterWashSession('stale 401')
  })

  // campusModeChanged(true) BEFORE AppStorage.nishiDemoMode updates must still block native HTTP immediately.
  session.campusModeChanged(true)
  await assert.rejects(session.washClient.validateSession('WASH_REAL'), /网络异常/)
  assert.equal(httpState.requests.length, 2, 'demo guard must block native HTTP before rcp fetch')
  storageMap.set('nishiDemoMode', true)
  await assert.rejects(session.logoutCampus('wash'), /DEMO_MODE/)
  assert.equal(getAsset('wash'), 'WASH_REAL', 'demo mode must never delete real credentials')

  // Exit demo mode before the old request finishes.
  session.campusModeChanged(false)
  storageMap.set('nishiDemoMode', false)
  gate.resolve()
  await assert.rejects(inflight, /ACCOUNT_CHANGED/)
  assert.equal(session.serviceActive('wash'), true, 'stale 401 across demo toggle must never falsely log out')
  assert.equal(getAsset('wash'), 'WASH_REAL')
})

test('account switch prevents old account 401 or stale water device selection from corrupting new account', async () => {
  const { session, client } = shared
  httpState.queue.push(
    replyJson({ code: 0, data: { token: 'WASH_A' } }),
    replyJson({ code: 0, data: { id: 'a', phone: '13800000004', balance: '5.00' } })
  )
  await session.loginCampus('wash', '13800000004', '222222', () => true)

  const staleReq = deferred()
  const oldCall = session.withCampusAccount('wash', async tok => {
    assert.equal(tok, 'WASH_A')
    await staleReq.promise
    throw client.waterWashSession('old token expired')
  })

  await session.logoutCampus('wash')
  httpState.queue.push(
    replyJson({ code: 0, data: { token: 'WASH_B' } }),
    replyJson({ code: 0, data: { id: 'b', phone: '13800000005', balance: '9.00' } })
  )
  await session.loginCampus('wash', '13800000005', '333333', () => true)

  staleReq.resolve()
  await assert.rejects(oldCall, /ACCOUNT_CHANGED/)
  assert.equal(session.serviceActive('wash'), true)
  assert.equal(getAsset('wash'), 'WASH_B')
})

test('water SMS login binds to exact verified phone, preserves cooldown, deduplicates sends, and wash matches iOS flow', async t => {
  let now = 1700000100000
  t.mock.method(Date, 'now', () => now)
  const { session } = shared

  // Water login without sending SMS must be rejected with zero login HTTP calls.
  await assert.rejects(session.loginCampus('water', '13800000010', '123456', () => true), /请先获取短信验证码/)
  assert.equal(httpState.requests.length, 0)

  // Concurrent sendCampusSms deduplication.
  const smsGate = deferred()
  httpState.queue.push(async () => {
    await smsGate.promise
    return replyJson({ code: 0 })
  })
  const firstSend = session.sendCampusSms('water', '13800000010', 'WXYZ', 'CAP1')
  await assert.rejects(session.sendCampusSms('water', '13800000010', 'WXYZ', 'CAP1'), /正在发送验证码/)
  smsGate.resolve()
  await firstSend
  assert.equal(httpState.requests.length, 1)
  assert.equal(session.verifiedSmsPhone('water'), '13800000010')
  assert.equal(session.smsRemaining('water'), 60)

  // Changing phone clears binding, preserves 60s cooldown, and blocks login with new OR old phone until resent!
  session.clearCampusSmsBinding('water')
  assert.equal(session.verifiedSmsPhone('water'), '')
  assert.equal(session.smsRemaining('water'), 60)
  await assert.rejects(session.loginCampus('water', '13800000011', '123456', () => true), /请先获取短信验证码/)
  await assert.rejects(session.loginCampus('water', '13800000010', '123456', () => true), /请先获取短信验证码/)
  await assert.rejects(session.sendCampusSms('water', '13800000011', 'ABCD', 'CAP2'), /请稍后再重新获取验证码/)

  // Mid-flight phone change during sendCampusSms still enforces cooldown and refuses to bind stale phone.
  now += 61000
  const midFlight = deferred()
  httpState.queue.push(async () => {
    await midFlight.promise
    return replyJson({ code: 0 })
  })
  const staleSend = session.sendCampusSms('water', '13800000011', 'ABCD', 'CAP2')
  session.clearCampusSmsBinding('water')
  midFlight.resolve()
  await assert.rejects(staleSend, /手机号已更改，请重新获取验证码/)
  assert.equal(session.verifiedSmsPhone('water'), '')
  assert.equal(session.smsRemaining('water'), 60)

  // After cooldown, sending for phoneB succeeds and binds exact phoneB for login.
  now += 61000
  httpState.queue.push(
    replyJson({ code: 0 }),
    replyJson({ code: 0, data: { al: { token: 'WATER_B' } } }),
    replyJson({ code: 0, data: { account: { id: 'b' }, favos: [] } })
  )
  await session.sendCampusSms('water', '13800000011', 'EFGH', 'CAP3')
  assert.equal(session.verifiedSmsPhone('water'), '13800000011')
  await assert.rejects(session.loginCampus('water', '13800000010', '123456', () => true), /请先获取短信验证码/)
  await session.loginCampus('water', '13800000011', '123456', () => true)
  assert.equal(session.serviceActive('water'), true)
  assert.equal(session.verifiedSmsPhone('water'), '', 'binding clears after successful login')

  // Wash matches iOS WashServiceView: SMS needs no captcha; login works without prior sendCampusSms and honors current().
  httpState.queue.push(
    replyJson({ code: 0, data: { token: 'WASH_DIRECT' } }),
    replyJson({ code: 0, data: { id: 'w1', phone: '13800000022', balance: '8.80' } })
  )
  await session.loginCampus('wash', '13800000022', '9999', () => true)
  assert.equal(session.serviceActive('wash'), true)
  assert.equal(getAsset('wash'), 'WASH_DIRECT')
})

test('ScanKit native single-flight and CampusScanGate survive temporary backgrounding and drop on destroy/logout/mode change', async () => {
  const { native, gate } = shared
  const scan1 = deferred()
  scanState.handler = () => scan1.promise
  const first = native.scanServiceCode({})
  await assert.rejects(native.scanServiceCode({}), /SCAN_IN_PROGRESS/)
  assert.equal(scanState.calls, 1)
  scan1.resolve({ originalValue: '  QR-WATER-99  ' })
  assert.equal(await first, 'QR-WATER-99')

  // User cancellation maps code 1000500002 to SCAN_CANCELLED.
  scanState.handler = async () => { const e = new Error('cancel'); e.code = 1000500002; throw e }
  await assert.rejects(native.scanServiceCode({}), /SCAN_CANCELLED/)

  // Ordering A: ScanKit backgrounds page -> result settles while inactive -> page returns active -> consumed ONCE.
  const g1 = new gate.CampusScanGate()
  g1.mount(true)
  const tokA = g1.begin('L:1:10')
  assert.ok(tokA > 0)
  assert.equal(g1.begin('L:1:10'), 0, 'single-flight rejects second scan')
  assert.equal(g1.deactivate(), true, 'temporary ScanKit overlay preserves scan')
  assert.equal(g1.settle(tokA, 'L:1:10', new gate.ScanOutcome('code', 'DEV-A')).kind, 'none')
  assert.equal(g1.hasPending(), true)
  const deliveredA = g1.activate('L:1:10')
  assert.deepEqual([deliveredA.kind, deliveredA.value], ['code', 'DEV-A'])
  assert.equal(g1.activate('L:1:10').kind, 'none', 'must consume at most once')

  // Ordering B: ScanKit backgrounds page -> page foregrounds first -> result settles shortly after -> consumed ONCE.
  const tokB = g1.begin('L:1:10')
  assert.equal(g1.deactivate(), true)
  assert.equal(g1.activate('L:1:10').kind, 'none')
  assert.equal(g1.isScanning(), true, 'still scanning so visibilityChanged skips competing refresh')
  const deliveredB = g1.settle(tokB, 'L:1:10', new gate.ScanOutcome('code', 'DEV-B'))
  assert.deepEqual([deliveredB.kind, deliveredB.value], ['code', 'DEV-B'])
  assert.equal(g1.settle(tokB, 'L:1:10', new gate.ScanOutcome('code', 'DEV-B')).kind, 'none')

  // Invalidation on mode toggle (stamp change), logout (invalidate), and component destroy (destroy).
  for (const scenario of ['demoToggle', 'logout', 'destroy']) {
    const g = new gate.CampusScanGate()
    g.mount(true)
    const tok = g.begin('L:1:20')
    assert.equal(g.deactivate(), true)
    if (scenario === 'logout') g.invalidate()
    if (scenario === 'destroy') g.destroy()
    const settleStamp = scenario === 'demoToggle' ? 'D:1:21' : 'L:1:20'
    assert.equal(g.settle(tok, settleStamp, new gate.ScanOutcome('code', 'STALE')).kind, 'none')
    assert.equal(g.activate(settleStamp).kind, 'none')
  }

  // Buffered pending result dropped if demo toggled before foreground resume.
  const g3 = new gate.CampusScanGate()
  g3.mount(true)
  const tokC = g3.begin('L:1:30')
  g3.deactivate()
  g3.settle(tokC, 'L:1:30', new gate.ScanOutcome('code', 'DEV-C'))
  assert.equal(g3.activate('D:1:31').kind, 'none')
})

test('wash timed selection starts unselected, preserves duration only when valid on new port, and keys cover port/duration/price', () => {
  const { model } = shared
  const mkTier = (time, price, enabled = true) => Object.assign(new model.WashTimeTier(), { time, price, enabled })
  const busyPort = Object.assign(new model.WashSku(), { id: 1, name: '1号口', stockState: 0, scanAvailable: true, tiers: [mkTier(15, '1.5')] })
  const portA = Object.assign(new model.WashSku(), { id: 2, name: '2号口', stockState: 1, scanAvailable: true, tiers: [mkTier(15, '1.5'), mkTier(30, '2.5')] })
  const portB = Object.assign(new model.WashSku(), { id: 3, name: '3号口', stockState: 1, scanAvailable: true, tiers: [mkTier(15, '2.0'), mkTier(30, '3.0', false)] })
  const detail = Object.assign(new model.WashDetail(), { goodsId: 55, category: '03', modes: [busyPort, portA, portB] })

  assert.equal(model.initialTimedPort(detail)?.id, 2)
  assert.equal(model.preserveTimedMinutes(portB, 15), 15, 'enabled 15min preserved on new port')
  assert.equal(model.preserveTimedMinutes(portB, 30), 0, 'disabled 30min cleared on new port')
  assert.equal(model.preserveTimedMinutes(portB, 45), 0, 'absent 45min cleared on new port')
  assert.equal(model.preserveTimedMinutes(portB, 0), 0)

  const keyA = model.washTierKey(2, portA.tiers[0], true)
  const keyB = model.washTierKey(3, portB.tiers[0], true)
  const keyUnselected = model.washTierKey(3, portB.tiers[0], false)
  assert.notEqual(keyA, keyB, 'key must distinguish port and price for identical duration')
  assert.notEqual(keyB, keyUnselected, 'key must reflect selection state')
  assert.match(keyA, /^2:15:1\.5:1$/)
  assert.match(keyB, /^3:15:2\.0:1$/)
})

test('electricity tracks rooms by stable ID across reorders, offline refresh, cache clear, and demo isolation', async () => {
  const { session, model } = shared
  const rA = { name: '东校区_1号楼_101房间', verify: 'V-101', remaining: 12.5, used: 40, on: true }
  const rB = { name: '东校区_1号楼_202房间', verify: 'V-202', remaining: 38.4, used: 18, on: true }
  const rC = { name: '东校区_1号楼_303房间', verify: 'V-303', remaining: 5.0, used: 90, on: false }

  // Initial fetch returns [rA, rB]; user selects rB by stable ID V-202.
  httpState.queue.push({ status: 200, body: roomPayload([rA, rB]) })
  await session.lookupElectricity('20260123')
  assert.equal(session.electricityAccount(), '20260123')
  assert.equal(session.preferredElectricityRoomId(), 'V-101')
  assert.equal(storageMap.get('nishiElectricityRoomId'), 'V-101')

  const pickedB = session.electricityData().rooms[1]
  session.selectedElectricity(pickedB)
  assert.equal(session.preferredElectricityRoomId(), 'V-202')
  assert.equal(storageMap.get('nishiElectricityRoom'), rB.name)
  assert.equal(storageMap.get('nishiElectricityRemaining'), 38.4)
  assert.equal(storageMap.get('nishiElectricityRoomId'), 'V-202')
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(getAsset('electricityRoom'), 'V-202')

  // Refresh reorders rooms [rC, rB(updated), rA]: V-202 MUST stay selected with updated balance!
  httpState.queue.push({ status: 200, body: roomPayload([rC, { ...rB, remaining: 35.1 }, rA]) })
  await session.lookupElectricity('20260123')
  assert.equal(session.preferredElectricityRoomId(), 'V-202')
  assert.equal(storageMap.get('nishiElectricityRoomId'), 'V-202')
  assert.equal(storageMap.get('nishiElectricityRemaining'), 35.1)

  // Offline error creates a fresh snapshot object with offline=true while preserving selected room V-202.
  const snapBefore = session.electricityData()
  httpState.queue.push(new Error('offline'))
  await assert.rejects(session.lookupElectricity('20260123'))
  const snapAfter = session.electricityData()
  assert.notEqual(snapAfter, snapBefore, 'fresh snapshot instance required for ArkUI V1 reactivity')
  assert.equal(snapAfter.offline, true)
  assert.equal(session.preferredElectricityRoomId(), 'V-202')
  assert.equal(storageMap.get('nishiElectricityRoomId'), 'V-202')

  // Demo mode isolation: clearing cache in demo mode must NOT touch real electricity cache, account, or room ID.
  session.campusModeChanged(true)
  storageMap.set('nishiDemoMode', true)
  session.clearElectricityCache()
  assert.equal(storageMap.get('nishiDemoCacheCleared'), true)
  assert.equal(session.electricityAccount(), '20260123')
  assert.equal(session.preferredElectricityRoomId(), 'V-202')
  assert.ok(session.electricityData())

  // Exiting demo restores real room summary for V-202.
  session.campusModeChanged(false)
  storageMap.set('nishiDemoMode', false)
  assert.equal(storageMap.get('nishiElectricityRoomId'), 'V-202')
  assert.equal(storageMap.get('nishiElectricityRemaining'), 35.1)

  // Clearing real cache clears snapshot & displayed summary, but PRESERVES bound account ID AND selected room ID!
  session.clearElectricityCache()
  assert.equal(session.electricityData(), undefined)
  assert.equal(storageMap.get('nishiElectricityRoom'), '')
  assert.equal(storageMap.get('nishiElectricityRemaining'), 0)
  assert.equal(storageMap.get('nishiElectricityUpdatedAt'), 0)
  assert.equal(session.electricityAccount(), '20260123')
  assert.equal(session.preferredElectricityRoomId(), 'V-202')
  assert.equal(getAsset('electricity'), '20260123')
  assert.equal(getAsset('electricityRoom'), 'V-202')

  // Refresh after cache clear restores V-202 automatically even when it is not index 0!
  httpState.queue.push({ status: 200, body: roomPayload([rA, { ...rB, remaining: 31.0 }]) })
  await session.lookupElectricity('20260123')
  assert.equal(session.preferredElectricityRoomId(), 'V-202')
  assert.equal(storageMap.get('nishiElectricityRoomId'), 'V-202')
  assert.equal(storageMap.get('nishiElectricityRemaining'), 31.0)
  assert.equal(model.formatElectricityRoomTitle(rB.name), '东校区 · 1号楼 · 202')
})

test('restoreCampusServices interrupted by demo mode does not commit into demo and restores upon exit', async () => {
  // Load a clean isolated ServiceSession instance where restoredComplete starts false.
  const hooks2 = useHostKits({
    '@kit.AbilityKit': { common: {} },
    '@kit.ArkTS': arkTsKit,
    '@kit.AssetStoreKit': { asset: assetKit },
    '@kit.BasicServicesKit': { BusinessError: Error },
    '@kit.RemoteCommunicationKit': { rcp: rcpKit },
    '@kit.ScanKit': scanKit
  })
  const fresh = { session: await import(new URL('features/services/ServiceSession.ets?case=restore-race', root)) }
  hooks2.deregister()

  setAsset('water', 'RESTORED_WATER')
  setAsset('waterDevice', 'DEV_RESTORED')
  setAsset('electricity', '20269999')
  setAsset('electricityRoom', 'V-999')

  const pauseRead = deferred()
  let pausedOnce = false
  assetState.onQuery = async key => {
    if (!pausedOnce && key === 'nishi.campus.v1.water') {
      pausedOnce = true
      await pauseRead.promise
    }
  }

  const firstRestore = fresh.session.restoreCampusServices()
  // Switch into demo mode while AssetStore query is still in flight!
  fresh.session.campusModeChanged(true)
  storageMap.set('nishiDemoMode', true)
  pauseRead.resolve()
  await firstRestore

  assert.equal(fresh.session.serviceActive('water'), false, 'interrupted restore must not commit during demo')
  assert.equal(fresh.session.electricityAccount(), '', 'interrupted restore must not fetch real electricity in demo')
  assert.equal(httpState.requests.length, 0)

  // Exiting demo mode triggers restore automatically and restores water + electricity with saved room V-999.
  assetState.onQuery = undefined
  httpState.queue.push({
    status: 200,
    body: roomPayload([
      { name: '西区_101房间', verify: 'V-101', remaining: 10, used: 5, on: true },
      { name: '西区_999房间', verify: 'V-999', remaining: 49.5, used: 2, on: true }
    ])
  })
  fresh.session.campusModeChanged(false)
  storageMap.set('nishiDemoMode', false)
  // Wait for microtask-triggered restore + async AssetStore/HTTP resolution.
  await new Promise(resolve => setTimeout(resolve, 20))
  await fresh.session.restoreCampusServices()
  assert.equal(fresh.session.serviceActive('water'), true)
  assert.equal(fresh.session.preferredWaterDevice(), 'DEV_RESTORED')
  assert.equal(fresh.session.electricityAccount(), '20269999')
  assert.equal(fresh.session.preferredElectricityRoomId(), 'V-999')
  assert.equal(storageMap.get('nishiElectricityRoomId'), 'V-999')
  assert.equal(storageMap.get('nishiElectricityRemaining'), 49.5)
})

test('queued selectWaterDevice and dismissed loginCampus cannot write stale credentials after logout or mode switch', async t => {
  let now = 1700000300000
  t.mock.method(Date, 'now', () => now)
  const { session } = shared

  // Login water and pause a slow AssetStore add during selectWaterDevice, then logout before it runs.
  httpState.queue.push(
    replyJson({ code: 0 }),
    replyJson({ code: 0, data: { al: { token: 'W_RACE' } } }),
    replyJson({ code: 0, data: { account: { id: 'a' }, favos: [] } })
  )
  await session.sendCampusSms('water', '13800000088', '1234', 'K88')
  await session.loginCampus('water', '13800000088', '888888', () => true)

  const pauseAdd = deferred()
  assetState.onAdd = async key => {
    if (key === 'nishi.campus.v1.waterDevice') await pauseAdd.promise
  }
  const selectFirst = session.selectWaterDevice('DEV_FIRST')
  const selectSecond = session.selectWaterDevice('DEV_STALE')
  const logoutTask = session.logoutCampus('water')
  pauseAdd.resolve()
  await Promise.all([selectFirst, selectSecond, logoutTask])
  assert.equal(session.serviceActive('water'), false)
  assert.equal(session.preferredWaterDevice(), '')
  assert.equal(getAsset('water'), undefined)
  assert.equal(getAsset('waterDevice'), undefined)

  // Login dismissed while asset.add is executing rolls back the persisted token cleanly.
  let stillMounted = true
  assetState.onAdd = async key => {
    if (key === 'nishi.campus.v1.wash') stillMounted = false
  }
  httpState.queue.push(
    replyJson({ code: 0, data: { token: 'WASH_DISMISSED' } }),
    replyJson({ code: 0, data: { id: 'd', phone: '13800000099', balance: '1.00' } })
  )
  await session.loginCampus('wash', '13800000099', '999999', () => stillMounted)
  assert.equal(session.serviceActive('wash'), false)
  assert.equal(storageMap.get('nishiWashConnected'), false)
  assert.equal(getAsset('wash'), undefined)
})

