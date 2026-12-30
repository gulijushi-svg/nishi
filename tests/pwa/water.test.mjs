import test from 'node:test'
import assert from 'node:assert/strict'
import {
  WaterClient,
  WaterSessionExpired,
  WaterApiError,
  PAYMENT_FALLBACK_CODES,
  WATER_START_COOLDOWN_MS,
  normalizeWaterDeviceId,
} from '../../pwa/server/services.mjs'

const WATER_GATEWAY = 'https://i.ilife798.com/api/v1'
const DEVICE_ID = '86000001'

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function statusResponse({ id = DEVICE_ID, status = 1, gene = 99, omitStatus = false, omitGene = false } = {}) {
  const device = { id }
  if (!omitGene) device.gene = { status: gene }
  if (!omitStatus) device.status = status
  return jsonResponse({ code: 0, data: { device } })
}

/**
 * Build an injected fake fetch router. All URLs must target WATER_GATEWAY.
 * `handlers` maps a URL substring or predicate to a handler(url, init).
 */
function makeFakeFetch(handlers) {
  const calls = []
  const fakeFetch = async (url, init = {}) => {
    const u = String(url)
    assert.ok(u.startsWith(WATER_GATEWAY + '/'), `unexpected upstream URL: ${u}`)
    calls.push({ url: u, init })
    for (const [match, handler] of handlers) {
      const hit = typeof match === 'function' ? match(u, init) : u.includes(match)
      if (hit) return handler(u, init)
    }
    throw new Error(`unmocked water upstream path: ${u}`)
  }
  return { fakeFetch, calls }
}

function startCalls(calls) {
  return calls.filter(c => c.url.includes('/dev/start')).map(c => c.url)
}

const withBlockedGlobalFetch = t => {
  const globalMock = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('real global fetch is forbidden in water tests')
  })
  return globalMock
}

test('exports expose expected codes and cooldown constants', () => {
  assert.deepEqual([...PAYMENT_FALLBACK_CODES].sort((a, b) => a - b), [-88, -82, -20])
  assert.equal(WATER_START_COOLDOWN_MS, 10_000)
})

test('jsonReq maps network/timeout, HTTP 401, -99/-21, and business codes to typed errors', async t => {
  withBlockedGlobalFetch(t)
  // Network failure / timeout
  for (const cause of [
    Object.assign(new Error('TimeoutError'), { name: 'TimeoutError' }),
    Object.assign(new Error('aborted'), { name: 'AbortError' }),
    new TypeError('fetch failed'),
  ]) {
    const { fakeFetch } = makeFakeFetch([['/', async () => { throw cause }]])
    const client = new WaterClient(fakeFetch)
    await assert.rejects(client.jsonReq('/ui/app/master', 'tok'), err => {
      assert.equal(err.isNetworkOrTimeout, true)
      assert.equal(err.message, '连接慧生活798失败，请稍后重试')
      return true
    })
  }

  // HTTP 401
  {
    const { fakeFetch } = makeFakeFetch([['/', async () => jsonResponse({ code: -1 }, 401)]])
    const client = new WaterClient(fakeFetch)
    await assert.rejects(client.jsonReq('/ui/app/master', 'tok'), err => {
      assert.ok(err instanceof WaterSessionExpired)
      assert.equal(err.name, 'WaterSessionExpired')
      assert.equal(err.sessionExpired, true)
      assert.equal(err.httpStatus, 401)
      assert.equal(err.message, '喝水登录已过期，请重新登录')
      return true
    })
  }

  // Business codes -99 and -21
  for (const code of [-99, -21]) {
    const { fakeFetch } = makeFakeFetch([['/', async () => jsonResponse({ code })]])
    const client = new WaterClient(fakeFetch)
    await assert.rejects(client.jsonReq('/ui/app/master', 'tok'), err => {
      assert.ok(err instanceof WaterSessionExpired)
      assert.equal(err.sessionExpired, true)
      assert.equal(err.httpStatus, 401)
      return true
    })
  }

  // Friendly mapped business codes -> WaterApiError with httpStatus 400 (especially -87!)
  const expected = new Map([
    [-88, '请先在慧生活798完成代扣签约'],
    [-87, '代扣签约已过期，请在慧生活798重新签约'],
    [-52, '账户欠费，请充值后使用'],
    [-20, '请先在慧生活798绑定一卡通账户'],
    [-19, '设备准备中，请稍后再试'],
    [-82, '请先在慧生活798完成支付'],
  ])
  for (const [code, msg] of expected) {
    const { fakeFetch } = makeFakeFetch([['/', async () => jsonResponse({ code, msg: 'raw' })]])
    const client = new WaterClient(fakeFetch)
    await assert.rejects(client.jsonReq('/dev/start', 'tok'), err => {
      assert.ok(err instanceof WaterApiError)
      assert.equal(err.code, code)
      assert.equal(err.httpStatus, 400)
      assert.equal(err.message, msg)
      assert.equal(err.sessionExpired, undefined)
      return true
    })
  }
})

test('deviceStatus maps link/gene combinations and rejects NaN link or mismatched id', async t => {
  withBlockedGlobalFetch(t)
  const cases = [
    [{ status: 1, gene: 99 }, { link: 1, gene: 99, offline: false, disabled: false, available: true }],
    [{ status: 0, gene: 99 }, { link: 0, gene: 99, offline: true, disabled: false, available: false }],
    [{ status: 1, gene: 98 }, { link: 1, gene: 98, offline: false, disabled: true, available: false }],
    [{ status: 2, gene: 1 }, { link: 2, gene: 1, offline: false, disabled: false, available: false }],
    [{ status: '1', gene: 99 }, { link: 1, gene: 99, offline: false, disabled: false, available: true }],
    [{ status: ' 1 ', gene: 99 }, { link: 1, gene: 99, offline: false, disabled: false, available: true }],
    [{ status: '0', gene: 99 }, { link: 0, gene: 99, offline: true, disabled: false, available: false }],
    // gene missing / non-numeric falls back to 0 (busy/unknown, never available)
    [{ status: 1, omitGene: true }, { link: 1, gene: 0, offline: false, disabled: false, available: false }],
    [{ status: 1, gene: 'abc' }, { link: 1, gene: 0, offline: false, disabled: false, available: false }],
  ]
  for (const [input, expected] of cases) {
    const { fakeFetch } = makeFakeFetch([[
      '/ui/app/dev/status',
      async u => {
        assert.equal(u, `${WATER_GATEWAY}/ui/app/dev/status?did=${DEVICE_ID}&more=false`)
        return statusResponse(input)
      },
    ]])
    const client = new WaterClient(fakeFetch)
    assert.deepEqual(await client.deviceStatus('tok', DEVICE_ID), expected)
  }

  // NaN / missing link must throw instead of returning available
  for (const bad of [
    { omitStatus: true },
    { status: 'abc' },
    { status: null },
    { status: '' },
    { status: '   ' },
    { status: true },
    { status: false },
    { status: 1.5 },
    { status: '1.5' },
    { status: '0x1' },
    { status: '1e2' },
    { status: '99999999999999999999999999999' },
    { status: {} },
    { status: [] },
    { status: [1] },
  ]) {
    const { fakeFetch } = makeFakeFetch([['/ui/app/dev/status', async () => statusResponse(bad)]])
    const client = new WaterClient(fakeFetch)
    await assert.rejects(client.deviceStatus('tok', DEVICE_ID), /设备链路状态未知/)
  }

  // Missing device object
  {
    const { fakeFetch } = makeFakeFetch([['/ui/app/dev/status', async () => jsonResponse({ code: 0, data: {} })]])
    const client = new WaterClient(fakeFetch)
    await assert.rejects(client.deviceStatus('tok', DEVICE_ID), /设备状态读取失败/)
  }

  // Mismatched reported id (whitespace-trimmed match allowed, different id rejected)
  {
    const { fakeFetch } = makeFakeFetch([['/ui/app/dev/status', async () => statusResponse({ id: ' 99999999 ' })]])
    const client = new WaterClient(fakeFetch)
    await assert.rejects(client.deviceStatus('tok', DEVICE_ID), /设备编号不一致，请核对后再试/)
  }
  {
    const { fakeFetch } = makeFakeFetch([['/ui/app/dev/status', async () => statusResponse({ id: 'null' })]])
    const client = new WaterClient(fakeFetch)
    const st = await client.deviceStatus('tok', DEVICE_ID)
    assert.equal(st.available, true)
  }
})

test('startDeviceSafe blocks missing token and precheck offline/disabled/busy/status-fail with ZERO /dev/start', async t => {
  withBlockedGlobalFetch(t)

  // Missing token
  {
    const { fakeFetch, calls } = makeFakeFetch([])
    const client = new WaterClient(fakeFetch)
    await assert.rejects(client.startDeviceSafe(null, DEVICE_ID), err => err instanceof WaterSessionExpired && err.httpStatus === 401)
    await assert.rejects(client.startDeviceSafe({ token: '' }, DEVICE_ID), err => err instanceof WaterSessionExpired)
    assert.equal(calls.length, 0)
  }

  const precheckCases = [
    ['offline', statusResponse({ status: 0, gene: 99 }), '设备当前不在线，请稍后再试'],
    ['disabled', statusResponse({ status: 1, gene: 98 }), '设备已被禁用，请联系管理员'],
    ['busy (gene!=99)', statusResponse({ status: 1, gene: 5 }), '设备忙或状态未知，本次未启动'],
    ['busy (link>1 && gene!=99)', statusResponse({ status: 3, gene: 2 }), '设备忙或状态未知，本次未启动'],
    ['NaN link status', statusResponse({ omitStatus: true }), '无法确认饮水机状态，本次未启动，请稍后刷新'],
    ['boolean true link status', statusResponse({ status: true, gene: 99 }), '无法确认饮水机状态，本次未启动，请稍后刷新'],
    ['float string link status', statusResponse({ status: '1.5', gene: 99 }), '无法确认饮水机状态，本次未启动，请稍后刷新'],
    ['mismatched id', statusResponse({ id: 'OTHER001', status: 1, gene: 99 }), '无法确认饮水机状态，本次未启动，请稍后刷新'],
    ['http 500 status', jsonResponse({ code: 0 }, 500), '无法确认饮水机状态，本次未启动，请稍后刷新'],
    ['business error status', jsonResponse({ code: -19 }), '无法确认饮水机状态，本次未启动，请稍后刷新'],
    ['network error status', null, '无法确认饮水机状态，本次未启动，请稍后刷新'],
  ]

  for (const [label, response, expectedMsg] of precheckCases) {
    const { fakeFetch, calls } = makeFakeFetch([[
      '/ui/app/dev/status',
      async () => {
        if (response === null) throw Object.assign(new Error('timeout'), { name: 'TimeoutError' })
        return response.clone ? response.clone() : response
      },
    ]])
    const client = new WaterClient(fakeFetch)
    const sessionWater = { token: 'tok', phone: '13800000000' }
    let persisted = null
    await assert.rejects(
      client.startDeviceSafe(sessionWater, DEVICE_ID, ts => { persisted = ts }),
      err => {
        assert.equal(err.message, expectedMsg, label)
        assert.equal(err.sessionExpired, undefined)
        return true
      },
      label,
    )
    assert.equal(startCalls(calls).length, 0, `${label} must send zero /dev/start`)
    assert.equal(sessionWater.lastControlAttempt, undefined, `${label} must not consume cooldown`)
    assert.equal(persisted, null)
  }

  // Session expired during status precheck propagates WaterSessionExpired (no start)
  {
    const { fakeFetch, calls } = makeFakeFetch([['/ui/app/dev/status', async () => jsonResponse({ code: -99 })]])
    const client = new WaterClient(fakeFetch)
    await assert.rejects(client.startDeviceSafe({ token: 'tok' }, DEVICE_ID), err => err.sessionExpired === true)
    assert.equal(startCalls(calls).length, 0)
  }
})

test('startDeviceSafe persists cooldown before sending, enforces 10s cooldown per sessionWater, isolates users', async t => {
  withBlockedGlobalFetch(t)
  const { fakeFetch, calls } = makeFakeFetch([
    ['/ui/app/dev/status', async () => statusResponse()],
    ['/dev/start', async () => jsonResponse({ code: 0 })],
  ])
  const client = new WaterClient(fakeFetch)
  assert.equal('lastControlAttempt' in client, false)

  const sessionA = { token: 'tokA', phone: '13800000001' }
  const sessionB = { token: 'tokB', phone: '13800000002' }
  let persistedValue = null
  let observedAtSend = null

  // Observe inside fetch that lastControlAttempt was already recorded before /dev/start
  const wrappedFetch = async (url, init) => {
    if (String(url).includes('/dev/start')) observedAtSend = sessionA.lastControlAttempt
    return fakeFetch(url, init)
  }
  const observedClient = new WaterClient(wrappedFetch)

  const resA = await observedClient.startDeviceSafe(sessionA, DEVICE_ID, ts => { persistedValue = ts })
  assert.deepEqual(resA, { message: '设备已启动，请在饮水机上选择水温并接水', cooldownSec: 10 })
  assert.ok(Number.isFinite(sessionA.lastControlAttempt) && sessionA.lastControlAttempt > 0)
  assert.equal(observedAtSend, sessionA.lastControlAttempt, 'cooldown must be set before /dev/start')
  assert.equal(persistedValue, sessionA.lastControlAttempt)
  assert.equal(sessionB.lastControlAttempt, undefined)
  assert.equal('lastControlAttempt' in client, false, 'cooldown must never be stored on shared client instance')

  // Second call within 10s for sessionA -> 429 cooldown error, zero extra status or start calls
  const beforeCount = calls.length
  await assert.rejects(observedClient.startDeviceSafe(sessionA, DEVICE_ID), err => {
    assert.equal(err.httpStatus, 429)
    assert.match(err.message, /刚发送过启动请求/)
    assert.ok(Number.isInteger(err.retryAfterSec) && err.retryAfterSec >= 1 && err.retryAfterSec <= 10)
    return true
  })
  assert.equal(calls.length, beforeCount, 'cooldown-blocked request must make zero upstream calls')

  // Different sessionWater object is NOT blocked by A's cooldown
  const resB = await observedClient.startDeviceSafe(sessionB, DEVICE_ID)
  assert.equal(resB.cooldownSec, 10)
  assert.equal(startCalls(calls).length, 2)

  // Rewind sessionA cooldown beyond 10s -> allowed again
  sessionA.lastControlAttempt = Date.now() - (WATER_START_COOLDOWN_MS + 100)
  await observedClient.startDeviceSafe(sessionA, DEVICE_ID)
  assert.equal(startCalls(calls).length, 3)
})

test('startDeviceSafe per-session in-flight lock blocks concurrent starts with 429 and never serializes startInFlight', async t => {
  withBlockedGlobalFetch(t)
  let releaseStatus
  const statusGate = new Promise(resolve => { releaseStatus = resolve })
  let statusCalls = 0
  const { fakeFetch, calls } = makeFakeFetch([
    ['/ui/app/dev/status', async () => {
      statusCalls++
      await statusGate
      return statusResponse()
    }],
    ['/dev/start', async () => jsonResponse({ code: 0 })],
  ])
  const client = new WaterClient(fakeFetch)
  const sessionWater = { token: 'tok-lock', phone: '13800000009' }
  const otherSession = { token: 'tok-other', phone: '13800000008' }

  const first = client.startDeviceSafe(sessionWater, DEVICE_ID)
  // Synchronously flagged before first await
  assert.equal(sessionWater.startInFlight, true)
  assert.ok(!Object.keys(sessionWater).includes('startInFlight'), 'startInFlight must be non-enumerable')
  assert.ok(!JSON.stringify(sessionWater).includes('startInFlight'), 'JSON.stringify must not persist startInFlight')

  const second = client.startDeviceSafe(sessionWater, DEVICE_ID)
  await assert.rejects(second, err => {
    assert.equal(err.httpStatus, 429)
    assert.equal(err.retryAfterSec, 5)
    assert.equal(err.message, '饮水操作正在进行，请稍后再试')
    return true
  })
  assert.equal(statusCalls, 1, 'in-flight lock rejected second call before precheck')
  assert.equal(startCalls(calls).length, 0)

  // Different sessionWater object is independent of this session's lock (also proves cooldown lock is per-session)
  // (otherSession completes while first is still blocked)
  releaseStatus()
  await Promise.all([first, client.startDeviceSafe(otherSession, DEVICE_ID)])
  assert.equal(startCalls(calls).length, 2)

  // Lock released after settle (and after a cooldown rejection)
  assert.equal('startInFlight' in sessionWater, false)
  await assert.rejects(client.startDeviceSafe(sessionWater, DEVICE_ID), err => err.httpStatus === 429 && /刚发送过启动请求/.test(err.message))
  assert.equal('startInFlight' in sessionWater, false)

  // Precheck failure also releases startInFlight
  const failSession = { token: 'tok-fail' }
  const { fakeFetch: offlineFetch } = makeFakeFetch([
    ['/ui/app/dev/status', async () => statusResponse({ status: 0, gene: 99 })],
  ])
  const offlineClient = new WaterClient(offlineFetch)
  await assert.rejects(offlineClient.startDeviceSafe(failSession, DEVICE_ID), /设备当前不在线/)
  assert.equal('startInFlight' in failSession, false)
  assert.equal(failSession.lastControlAttempt, undefined)
})

test('startDeviceSafe checks isSessionActive after precheck before cooldown write and /dev/start (logout/account switch -> 409, zero start)', async t => {
  withBlockedGlobalFetch(t)
  let active = true
  let checkCalls = 0
  const { fakeFetch, calls } = makeFakeFetch([
    ['/ui/app/dev/status', async () => {
      // Simulate logout/account switch completing while first precheck network request is in flight
      if (checkCalls === 0) active = false
      return statusResponse()
    }],
    ['/dev/start', async () => jsonResponse({ code: 0 })],
  ])
  const client = new WaterClient(fakeFetch)
  const sessionWater = { token: 'tok-A' }
  let persisted = null

  await assert.rejects(
    client.startDeviceSafe(sessionWater, DEVICE_ID, ts => { persisted = ts }, () => { checkCalls++; return active }),
    err => {
      assert.equal(err.httpStatus, 409)
      assert.equal(err.message, '饮水登录状态已变化，本次未启动')
      assert.equal(err.sessionExpired, undefined)
      return true
    },
  )
  assert.equal(checkCalls, 1, 'isSessionActive consulted after precheck passes')
  assert.equal(startCalls(calls).length, 0, 'no /dev/start after session logout')
  assert.equal(sessionWater.lastControlAttempt, undefined, 'cooldown not consumed when session became inactive')
  assert.equal(persisted, null, 'cooldown not persisted when session became inactive')
  assert.equal('startInFlight' in sessionWater, false, 'in-flight flag cleared in finally after 409')

  // Subsequent start when session is active again succeeds with 4th arg omitted or true
  active = true
  const ok = await client.startDeviceSafe(sessionWater, DEVICE_ID, undefined, () => active)
  assert.equal(ok.cooldownSec, 10)
  assert.equal(startCalls(calls).length, 1)
})

test('startDeviceSafe falls back from ptype=91 to ptype=21 only for -82/-88/-20 with exact URLs', async t => {
  withBlockedGlobalFetch(t)
  for (const code of [-82, -88, -20]) {
    const requested = []
    const { fakeFetch } = makeFakeFetch([
      ['/ui/app/dev/status', async () => statusResponse()],
      [(u) => u.includes('ptype=91'), async u => {
        requested.push(u)
        return jsonResponse({ code, msg: `biz-${code}` })
      }],
      [(u) => u.includes('ptype=21'), async u => {
        requested.push(u)
        return jsonResponse({ code: 0 })
      }],
    ])
    const client = new WaterClient(fakeFetch)
    const res = await client.startDeviceSafe({ token: 'tok' }, DEVICE_ID)
    assert.equal(res.message, '设备已启动，请在饮水机上选择水温并接水')
    assert.deepEqual(requested, [
      `${WATER_GATEWAY}/dev/start?did=${DEVICE_ID}&upgrade=true&ptype=91&rcp=false`,
      `${WATER_GATEWAY}/dev/start?did=${DEVICE_ID}&upgrade=true&ptype=21&rcp=false`,
    ])
  }
})

test('startDeviceSafe throws ORIGINAL ptype=91 business error when ptype=21 business fallback fails', async t => {
  withBlockedGlobalFetch(t)
  const { fakeFetch, calls } = makeFakeFetch([
    ['/ui/app/dev/status', async () => statusResponse()],
    [(u) => u.includes('ptype=91'), async () => jsonResponse({ code: -88 })],
    [(u) => u.includes('ptype=21'), async () => jsonResponse({ code: -52 })],
  ])
  const client = new WaterClient(fakeFetch)
  await assert.rejects(client.startDeviceSafe({ token: 'tok' }, DEVICE_ID), err => {
    assert.ok(err instanceof WaterApiError)
    assert.equal(err.code, -88)
    assert.equal(err.httpStatus, 400)
    assert.equal(err.message, '请先在慧生活798完成代扣签约')
    return true
  })
  assert.equal(startCalls(calls).length, 2)
})

test('startDeviceSafe never falls back for -87/-52/-19 (single /dev/start, -87 is httpStatus 400 not session expiry)', async t => {
  withBlockedGlobalFetch(t)
  for (const [code, msg] of [
    [-87, '代扣签约已过期，请在慧生活798重新签约'],
    [-52, '账户欠费，请充值后使用'],
    [-19, '设备准备中，请稍后再试'],
  ]) {
    const { fakeFetch, calls } = makeFakeFetch([
      ['/ui/app/dev/status', async () => statusResponse()],
      ['/dev/start', async () => jsonResponse({ code })],
    ])
    const client = new WaterClient(fakeFetch)
    await assert.rejects(client.startDeviceSafe({ token: 'tok' }, DEVICE_ID), err => {
      assert.ok(err instanceof WaterApiError)
      assert.equal(err.code, code)
      assert.equal(err.httpStatus, 400)
      assert.equal(err.sessionExpired, undefined)
      assert.equal(err.message, msg)
      return true
    })
    assert.equal(startCalls(calls).length, 1, `code ${code} must only call /dev/start once`)
    assert.ok(startCalls(calls)[0].includes('ptype=91'))
  }
})

test('startDeviceSafe never retries on network timeout or fetch failure on ptype=91 or ptype=21 (uncertain 502)', async t => {
  withBlockedGlobalFetch(t)
  // Timeout / network error on ptype=91 -> NO ptype=21, NO retry, uncertain error
  for (const netErr of [
    Object.assign(new Error('The operation timed out'), { name: 'TimeoutError' }),
    Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }),
    new TypeError('socket hang up'),
  ]) {
    const { fakeFetch, calls } = makeFakeFetch([
      ['/ui/app/dev/status', async () => statusResponse()],
      ['/dev/start', async () => { throw netErr }],
    ])
    const client = new WaterClient(fakeFetch)
    await assert.rejects(client.startDeviceSafe({ token: 'tok' }, DEVICE_ID), err => {
      assert.equal(err.message, '启动结果未确认，请先查看设备状态，避免重复启动')
      assert.equal(err.httpStatus, 502)
      assert.equal(err.uncertain, true)
      return true
    })
    assert.equal(startCalls(calls).length, 1, 'timeout on ptype=91 must never retry')
  }

  // Timeout on ptype=21 after -88 fallback -> uncertain error (NOT original -88, NOT another retry)
  {
    const { fakeFetch, calls } = makeFakeFetch([
      ['/ui/app/dev/status', async () => statusResponse()],
      [(u) => u.includes('ptype=91'), async () => jsonResponse({ code: -88 })],
      [(u) => u.includes('ptype=21'), async () => { throw Object.assign(new Error('timeout'), { name: 'TimeoutError' }) }],
    ])
    const client = new WaterClient(fakeFetch)
    await assert.rejects(client.startDeviceSafe({ token: 'tok' }, DEVICE_ID), err => {
      assert.equal(err.message, '启动结果未确认，请先查看设备状态，避免重复启动')
      assert.equal(err.httpStatus, 502)
      assert.equal(err.uncertain, true)
      return true
    })
    assert.equal(startCalls(calls).length, 2, 'one ptype=91 plus one ptype=21, never more')
  }

  // Cooldown still blocks immediate re-send right after an uncertain timeout
  {
    const sessionWater = { token: 'tok' }
    const { fakeFetch, calls } = makeFakeFetch([
      ['/ui/app/dev/status', async () => statusResponse()],
      ['/dev/start', async () => { throw Object.assign(new Error('timeout'), { name: 'TimeoutError' }) }],
    ])
    const client = new WaterClient(fakeFetch)
    await assert.rejects(client.startDeviceSafe(sessionWater, DEVICE_ID), /启动结果未确认/)
    await assert.rejects(client.startDeviceSafe(sessionWater, DEVICE_ID), err => err.httpStatus === 429)
    assert.equal(startCalls(calls).length, 1)
  }

  // Session expiry (-99) during /dev/start throws WaterSessionExpired (not uncertain, no retry)
  {
    const { fakeFetch, calls } = makeFakeFetch([
      ['/ui/app/dev/status', async () => statusResponse()],
      ['/dev/start', async () => jsonResponse({ code: -99 })],
    ])
    const client = new WaterClient(fakeFetch)
    await assert.rejects(client.startDeviceSafe({ token: 'tok' }, DEVICE_ID), err => err instanceof WaterSessionExpired)
    assert.equal(startCalls(calls).length, 1)
  }
})

test('bindDevice resolves /qr/use resiliently, falls back on non-session errors, rethrows session expiry', async t => {
  withBlockedGlobalFetch(t)

  // 1. fromScan=true resolves serial number to real device id and calls /dev/favo
  {
    const { fakeFetch, calls } = makeFakeFetch([
      ['/qr/use', async () => jsonResponse({ code: 0, data: { dev: { id: '12345678' } } })],
      ['/dev/favo', async () => jsonResponse({ code: 0 })],
    ])
    const client = new WaterClient(fakeFetch)
    const out = await client.bindDevice('tok', 'SERIAL-ABC-123', true)
    assert.deepEqual(out, { id: '12345678' })
    assert.equal(calls.length, 2)
    assert.ok(calls[0].url.includes('/qr/use?id=SERIAL-ABC-123'))
    assert.ok(calls[1].url.includes(`/dev/favo?did=12345678&remove=0`))
  }

  // 2. fromScan=false with pure short digits skips /qr/use and binds directly
  {
    const { fakeFetch, calls } = makeFakeFetch([
      ['/dev/favo', async () => jsonResponse({ code: 0 })],
    ])
    const client = new WaterClient(fakeFetch)
    const out = await client.bindDevice('tok', '86000001', false)
    assert.deepEqual(out, { id: '86000001' })
    assert.equal(calls.length, 1)
    assert.ok(calls[0].url.includes('/dev/favo?did=86000001&remove=0'))
  }

  // 3. fromScan=false with non-pure-short-digits still tries /qr/use resolution
  {
    const { fakeFetch, calls } = makeFakeFetch([
      ['/qr/use', async () => jsonResponse({ code: 0, data: { dev: { id: '87654321' } } })],
      ['/dev/favo', async () => jsonResponse({ code: 0 })],
    ])
    const client = new WaterClient(fakeFetch)
    const out = await client.bindDevice('tok', 'QR-FLOW-123', false)
    assert.deepEqual(out, { id: '87654321' })
    assert.equal(calls.length, 2)
    assert.ok(calls[0].url.includes('/qr/use?id=QR-FLOW-123'))
  }

  // 4. /qr/use business failure falls back to normalized raw id and still binds
  for (const qrFailure of [
    () => jsonResponse({ code: -19 }),
    () => jsonResponse({ code: -87 }), // -87 contract expired is NOT session expiry -> must fall back
    () => { throw Object.assign(new Error('timeout'), { name: 'TimeoutError' }) },
    () => jsonResponse({ code: 0, data: {} }), // missing dev.id
    () => jsonResponse({ code: 0, data: { dev: { id: 'null' } } }),
  ]) {
    const { fakeFetch, calls } = makeFakeFetch([
      ['/qr/use', qrFailure],
      ['/dev/favo', async () => jsonResponse({ code: 0 })],
    ])
    const client = new WaterClient(fakeFetch)
    const out = await client.bindDevice('tok', 'QR-FALLBACK-99', true)
    assert.deepEqual(out, { id: 'QR-FALLBACK-99' })
    assert.ok(calls.at(-1).url.includes('/dev/favo?did=QR-FALLBACK-99&remove=0'))
  }

  // 5. Session expiry during /qr/use MUST rethrow and NEVER call /dev/favo
  for (const expiryResponse of [
    () => jsonResponse({ code: -99 }),
    () => jsonResponse({ code: 0 }, 401),
    () => jsonResponse({ code: -77, msg: '登录已过期，请重新登录' }), // business msg fallback match (not sessionExpired flag)
  ]) {
    const { fakeFetch, calls } = makeFakeFetch([
      ['/qr/use', expiryResponse],
      ['/dev/favo', async () => jsonResponse({ code: 0 })],
    ])
    const client = new WaterClient(fakeFetch)
    await assert.rejects(client.bindDevice('tok', 'QR-EXP-001', true), /登录已过期/)
    assert.equal(calls.filter(c => c.url.includes('/dev/favo')).length, 0)
  }

  // 6. /dev/favo session expiry (-99) surfaces WaterSessionExpired
  {
    const { fakeFetch } = makeFakeFetch([
      ['/dev/favo', async () => jsonResponse({ code: -99 })],
    ])
    const client = new WaterClient(fakeFetch)
    await assert.rejects(client.bindDevice('tok', '86000001', false), err => err instanceof WaterSessionExpired)
  }

  // 7. Empty input rejected without any upstream request
  {
    const { fakeFetch, calls } = makeFakeFetch([])
    const client = new WaterClient(fakeFetch)
    await assert.rejects(client.bindDevice('tok', '   ', true), /请输入有效的饮水设备编号/)
    assert.equal(calls.length, 0)
  }
})

test('normalizeWaterDeviceId and bindDevice handle hnkzy URLs, JSON keys, and reject foreign URLs (WE-02)', async t => {
  withBlockedGlobalFetch(t)
  assert.equal(normalizeWaterDeviceId('https://www.hnkzy.com/device/12345678/info'), '12345678')
  assert.equal(normalizeWaterDeviceId('https://www.hnkzy.com/q/12345678'), '12345678')
  assert.equal(normalizeWaterDeviceId('https://hnkzy.com/foo/87654321/bar'), '87654321')
  assert.equal(normalizeWaterDeviceId('https://example.com/q/ABCDEF12'), 'ABCDEF12')
  assert.equal(normalizeWaterDeviceId('https://example.com/?did=12345678'), '12345678')
  assert.equal(normalizeWaterDeviceId('{"did":"12345678"}'), '12345678')
  assert.equal(normalizeWaterDeviceId('{id:12345678}'), '12345678')
  assert.equal(normalizeWaterDeviceId('{ID:87654321}'), '87654321')
  assert.equal(normalizeWaterDeviceId('https://example.com/help'), 'https://example.com/help')
  assert.equal(normalizeWaterDeviceId('https://example.com/help123'), 'https://example.com/help123')
  assert.equal(normalizeWaterDeviceId('   '), '')

  // Foreign / non-device URLs and strings without digits or invalid chars must be rejected locally with ZERO upstream calls
  for (const badInput of [
    'https://example.com/help',
    'https://example.com/help123',
    'QR流水号XYZ',
    '12345',
    'a'.repeat(65) + '1',
    'abcdef',
  ]) {
    const { fakeFetch, calls } = makeFakeFetch([])
    const client = new WaterClient(fakeFetch)
    await assert.rejects(client.bindDevice('tok', badInput, false), /未识别到有效设备编号/, badInput)
    assert.equal(calls.length, 0, `${badInput} must make zero upstream calls`)
  }

  // fromScan=true with pure 8-digit numeric serial MUST resolve via /qr/use before /dev/favo
  {
    const { fakeFetch, calls } = makeFakeFetch([
      ['/qr/use', async u => {
        assert.ok(u.includes('/qr/use?id=12345678'))
        return jsonResponse({ code: 0, data: { dev: { id: '76543210' } } })
      }],
      ['/dev/favo', async u => {
        assert.ok(u.includes('/dev/favo?did=76543210&remove=0'))
        return jsonResponse({ code: 0 })
      }],
    ])
    const client = new WaterClient(fakeFetch)
    const out = await client.bindDevice('tok', '12345678', true)
    assert.deepEqual(out, { id: '76543210' })
    assert.equal(calls.length, 2)
    assert.ok(calls[0].url.includes('/qr/use?id=12345678'))
    assert.ok(calls[1].url.includes('/dev/favo?did=76543210&remove=0'))
  }
})

async function tryImportServerModule(t) {
  try {
    return await import('../../pwa/server/index.mjs')
  } catch (err) {
    // Only tolerate transient in-progress sibling modules (sf.mjs / pdd.mjs) owned by other agents mid-flight.
    if (err?.code === 'ERR_MODULE_NOT_FOUND' && /(?:sf|pdd)\.mjs/.test(String(err.message))) {
      t.skip(`server/index.mjs sibling dependency not yet on disk: ${err.message}`)
      return null
    }
    throw err
  }
}

test('HTTP routes /api/water/start: precheck, cooldown 429, ptype fallback, -87=400 vs -99=401 session clear', async t => {
  // Only allow loopback requests to our own local ephemeral HTTP server; block every external URL.
  const realFetchImpl = globalThis.fetch
  const localRequests = []
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const u = String(input)
    if (u.startsWith('http://127.0.0.1:')) {
      localRequests.push(u)
      return realFetchImpl(input, init)
    }
    throw new Error(`external fetch forbidden in route tests: ${u}`)
  })

  const { createAppServer } = await tryImportServerModule(t) || {}
  if (!createAppServer) return

  let upstreamMode = { status: 1, gene: 99, code91: 0, code21: 0, startThrow: null }
  const upstreamUrls = []
  const mockFetch = async (url, init = {}) => {
    const u = String(url)
    assert.ok(u.startsWith('https://i.ilife798.com/api/v1/'), `unexpected fetch target: ${u}`)
    upstreamUrls.push(u)
    if (u.includes('/acc/login?')) return jsonResponse({ code: 0, data: { al: { token: 'wtok-route' } } })
    if (u.includes('/ui/app/master')) return jsonResponse({ code: 0, data: { account: '138', favos: [{ id: DEVICE_ID, name: '饮水机' }] } })
    if (u.includes('/ui/app/dev/status')) return statusResponse({ status: upstreamMode.status, gene: upstreamMode.gene })
    if (u.includes('/dev/start')) {
      if (u.includes('ptype=91')) {
        if (upstreamMode.startThrow) throw upstreamMode.startThrow
        if (upstreamMode.code91 !== 0) return jsonResponse({ code: upstreamMode.code91 })
        return jsonResponse({ code: 0 })
      }
      if (u.includes('ptype=21')) {
        if (upstreamMode.startThrow) throw upstreamMode.startThrow
        return jsonResponse({ code: upstreamMode.code21 })
      }
    }
    return jsonResponse({ ok: false }, 404)
  }

  const server = createAppServer({ fetchImpl: mockFetch })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const base = `http://127.0.0.1:${port}`
  t.after(async () => {
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
    assert.ok(localRequests.length > 0)
    assert.ok(localRequests.every(u => u.startsWith(base + '/api/')))
  })

  let cookie = ''
  const call = async (p, body) => {
    const r = await globalThis.fetch(base + p, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', connection: 'close', ...(cookie ? { Cookie: cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const setCookie = r.headers.get('set-cookie')
    if (setCookie) cookie = setCookie.split(';')[0]
    return { status: r.status, json: await r.json() }
  }

  // Unauthenticated start returns 401
  {
    const unauth = await call('/api/water/start', { id: DEVICE_ID })
    assert.equal(unauth.status, 401)
  }

  // Login
  const login = await call('/api/water/login', { phone: '13800000000', code: '1234' })
  assert.equal(login.status, 200)

  // Offline precheck -> 400, zero /dev/start
  upstreamMode.status = 0
  upstreamUrls.length = 0
  const offline = await call('/api/water/start', { id: DEVICE_ID })
  assert.equal(offline.status, 400)
  assert.equal(offline.json.error, '设备当前不在线，请稍后再试')
  assert.equal(upstreamUrls.filter(u => u.includes('/dev/start')).length, 0)

  // Recover online, -88 falls back to ptype=21 -> 200 with cooldownSec
  upstreamMode.status = 1
  upstreamMode.code91 = -88
  upstreamMode.code21 = 0
  upstreamUrls.length = 0
  const okStart = await call('/api/water/start', { id: DEVICE_ID })
  assert.equal(okStart.status, 200)
  assert.equal(okStart.json.ok, true)
  assert.equal(okStart.json.cooldownSec, 10)
  assert.deepEqual(upstreamUrls.filter(u => u.includes('/dev/start')), [
    `https://i.ilife798.com/api/v1/dev/start?did=${DEVICE_ID}&upgrade=true&ptype=91&rcp=false`,
    `https://i.ilife798.com/api/v1/dev/start?did=${DEVICE_ID}&upgrade=true&ptype=21&rcp=false`,
  ])

  // Immediate second start -> HTTP 429 with retryAfterSec, zero upstream requests
  upstreamUrls.length = 0
  const blocked = await call('/api/water/start', { id: DEVICE_ID })
  assert.equal(blocked.status, 429)
  assert.ok(blocked.json.retryAfterSec >= 1)
  assert.equal(upstreamUrls.length, 0)

  // Simulate cooldown expiry via server.store session manipulation is internal; instead inspect session via cookie
  // Force cooldown to expire by clearing lastControlAttempt on the live session in store.sessions
  for (const entry of server.store.sessions.values()) {
    if (entry.water) entry.water.lastControlAttempt = Date.now() - 20_000
  }

  // -87 contract expired -> HTTP 400 (NOT 401), session.water NOT cleared
  upstreamMode.code91 = -87
  const c87 = await call('/api/water/start', { id: DEVICE_ID })
  assert.equal(c87.status, 400)
  assert.equal(c87.json.code, -87)
  assert.equal(c87.json.error, '代扣签约已过期，请在慧生活798重新签约')
  const bootAfter87 = await call('/api/bootstrap')
  assert.equal(bootAfter87.json.accounts.water.connected, true)

  // Clear cooldown again then network timeout on start -> HTTP 502 uncertain, session still logged in
  for (const entry of server.store.sessions.values()) {
    if (entry.water) entry.water.lastControlAttempt = Date.now() - 20_000
  }
  upstreamMode.code91 = 0
  upstreamMode.startThrow = Object.assign(new Error('timeout'), { name: 'TimeoutError' })
  const timeoutRes = await call('/api/water/start', { id: DEVICE_ID })
  assert.equal(timeoutRes.status, 502)
  assert.equal(timeoutRes.json.error, '启动结果未确认，请先查看设备状态，避免重复启动')
  const bootAfterTimeout = await call('/api/bootstrap')
  assert.equal(bootAfterTimeout.json.accounts.water.connected, true)

  // Session expired (-99) on start -> HTTP 401 and session.water cleared
  for (const entry of server.store.sessions.values()) {
    if (entry.water) entry.water.lastControlAttempt = Date.now() - 20_000
  }
  upstreamMode.startThrow = null
  upstreamMode.code91 = -99
  const c99 = await call('/api/water/start', { id: DEVICE_ID })
  assert.equal(c99.status, 401)
  assert.equal(c99.json.error, '喝水登录已过期，请重新登录')
  const bootAfter99 = await call('/api/bootstrap')
  assert.equal(bootAfter99.json.accounts.water.connected, false)
})
