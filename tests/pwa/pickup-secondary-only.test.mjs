import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import crypto from 'node:crypto'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

// Verifies secondary-only pickup accounts (PDD / SF without Taobao):
// 1) remote extras are NOT wiped by the "no Taobao account" branch in sync().
// 2) local mark-picked/delete overrides survive linking Taobao afterwards (multi-bucket merge).
const require = createRequire(new URL('../../pwa/package.json', import.meta.url))
const { JSDOM, VirtualConsole } = require('jsdom')
const { buildSync } = require('esbuild')
const root = fileURLToPath(new URL('../../pwa/', import.meta.url))

const bundle = buildSync({
  absWorkingDir: root,
  stdin: {
    contents: `
      import { render } from 'preact'
      import { useEffect, useState } from 'preact/hooks'
      import { usePickupParcels } from './src/usePickupParcels'
      export function mountProbe(initialAccounts) {
        let setAccountsRef
        let latest = null
        function Probe() {
          const [accounts, setAccounts] = useState(initialAccounts)
          setAccountsRef = setAccounts
          const p = usePickupParcels([], accounts.pickup)
          latest = { ...p, accounts }
          useEffect(() => { window.__probe = latest }, [latest])
          window.__probe = latest
          return null
        }
        const el = document.getElementById('app')
        render(<Probe />, el)
        return {
          get: () => latest,
          setAccounts: a => setAccountsRef(a),
          unmount: () => render(null, el),
        }
      }
    `,
    resolveDir: root, loader: 'tsx',
  },
  bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'PickupProbeBundle', jsx: 'automatic', jsxImportSource: 'preact',
  loader: { '.css': 'empty', '.png': 'empty', '.webp': 'empty' },
  define: { 'import.meta.env.PROD': 'false' },
}).outputFiles[0].text

const baseAccounts = { teaching: { connected: false }, xuexitong: { connected: false }, water: { connected: false } }
const pddItem = {
  id: 'pdd-YT123456', source: 'pdd', trackingNo: 'YT123456', code: '5-8-102',
  carrier: '圆通速递', station: '多多驿站·东门站', status: '待取件', receivedAt: 1700000000000,
}

test('secondary-only PDD account syncs parcels without Taobao and keeps overrides after linking Taobao', async t => {
  const errors = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', err => errors.push(err.cause || err))
  const { window: w } = new JSDOM('<div id="app"></div>', {
    url: 'https://pwa.test/#pickup', pretendToBeVisual: true, runScripts: 'outside-only', virtualConsole: vc,
  })
  t.after(() => {
    w.close()
    assert.deepEqual(errors.map(e => e.stack), [])
  })

  w.TextEncoder = TextEncoder
  w.TextDecoder = TextDecoder
  w.scrollTo = () => {}
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })

  const pddRequests = []
  const jsonRes = obj => ({
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    json: async () => obj,
  })
  w.fetch = async (url) => {
    const u = String(url)
    if (u.startsWith('/api/pickup/pdd/packages')) {
      pddRequests.push(u)
      return jsonRes({ ok: true, items: [pddItem] })
    }
    if (u.startsWith('/api/pickup/taobao/packages')) {
      return jsonRes({ ok: true, items: [] })
    }
    throw new Error('Unexpected fetch: ' + u)
  }

  w.eval(bundle)
  const pddAccounts = { ...baseAccounts, pickup: { taobao: { connected: false }, sf: { connected: false }, pdd: { connected: true, userId: 'u9988' } } }
  const handle = w.PickupProbeBundle.mountProbe(pddAccounts)
  t.after(() => handle.unmount())

  for (let i = 0; i < 50; i++) {
    await delay(50)
    if (handle.get().parcels.some(p => p.trackingNo === 'YT123456')) break
  }
  assert.ok(handle.get().parcels.some(p => p.trackingNo === 'YT123456'), 'PDD parcel visible without Taobao account')
  assert.ok(pddRequests.length <= 2, `in-flight coalescing prevents duplicate PDD list storms (got ${pddRequests.length})`)

  // Mark picked via local override
  handle.get().applyLocalAction(pddItem, 'pick')
  await delay(50)
  assert.equal(handle.get().parcels.find(p => p.trackingNo === 'YT123456')?.status, '已签收')
  const rawOvr = w.localStorage.getItem('nishi.pwa.pickup.overrides.v1')
  assert.ok(rawOvr.includes('YT123456'))
  assert.ok(!rawOvr.includes('u9988') && !rawOvr.includes('5-8-102') && !rawOvr.includes('多多驿站'), 'override bucket keys are opaque and contain no personal data, code or station')

  // Link Taobao afterwards: the PDD override must survive the active bucket set change.
  const withTb = { ...baseAccounts, pickup: { taobao: { connected: true, nick: '同学甲', mobile: '13800001111' }, sf: { connected: false }, pdd: { connected: true, userId: 'u9988' } } }
  handle.setAccounts(withTb)
  await delay(200)
  assert.equal(handle.get().parcels.find(p => p.trackingNo === 'YT123456')?.status, '已签收', 'mark-picked override survives linking Taobao')
})

test('api.ts SF 401 handling merges server accounts instead of fabricating sf disconnect', async t => {
  const apiBundle = buildSync({
    absWorkingDir: root,
    stdin: {
      contents: `
        import { api, watchPickupSession } from './src/api'
        export { api, watchPickupSession }
      `,
      resolveDir: root, loader: 'ts',
    },
    bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'ApiBundle',
    define: { 'import.meta.env.PROD': 'false' },
  }).outputFiles[0].text

  const { window: w } = new JSDOM('<div id="app"></div>', {
    url: 'https://pwa.test/', pretendToBeVisual: true, runScripts: 'outside-only',
  })
  t.after(() => w.close())
  Object.defineProperty(w, 'crypto', { value: crypto.webcrypto, configurable: true })

  const accountsSeed = {
    teaching: { connected: false }, xuexitong: { connected: false }, water: { connected: false },
    wash: { connected: false }, pocket: { connected: false },
    pickup: { taobao: { connected: false }, sf: { connected: true, phone: '13800138000', hasYjy: true, hasMimp: true }, pdd: { connected: false } },
  }

  // Case 1: server 401 returns authoritative accounts with sf.connected === true (YJY expired, MIMP kept)
  w.fetch = async path => {
    if (String(path) === '/api/bootstrap') {
      return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ ok: true, accounts: accountsSeed }) }
    }
    if (String(path) === '/api/pickup/sf/detail') {
      return {
        ok: false, status: 401, headers: { get: () => 'application/json' },
        json: async () => ({
          ok: false, error: '驿收发登录已过期', code: 'NEED_LOGIN',
          accounts: { ...accountsSeed, pickup: { ...accountsSeed.pickup, sf: { connected: true, phone: '13800138000', hasYjy: false, hasMimp: true } } },
        }),
      }
    }
    if (String(path) === '/api/wash/sms') {
      return { ok: false, status: 500, headers: { get: () => 'application/json' }, json: async () => ({ ok: false, error: 'sms fail' }) }
    }
    if (String(path).startsWith('https://userapi.qiekj.com/')) {
      return { ok: false, status: 500, headers: { get: () => 'application/json' }, json: async () => ({}) }
    }
    throw new Error('Unexpected fetch: ' + path)
  }

  w.eval(apiBundle)
  const { api } = w.ApiBundle
  const boot = await api('/api/bootstrap')
  assert.equal(boot.accounts.pickup.sf.connected, true)

  let err1 = null
  try { await api('/api/pickup/sf/detail', { trackingNo: 'SF1' }) } catch (e) { err1 = e }
  assert.equal(err1?.status, 401)

  // Direct-service path merges lastServerAccounts via withLocalServiceAccounts (here wash/sms fails upstream 500 -> does not touch sf)
  w.fetch = async path => {
    if (String(path).startsWith('https://userapi.qiekj.com/')) {
      return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ code: 0, data: {} }) }
    }
    throw new Error('Unexpected fetch: ' + path)
  }
  const washRes = await api('/api/wash/sms', { phone: '13800138000' })
  assert.equal(washRes.accounts.pickup.sf.connected, true, 'SF remains connected after YJY-only 401 merge')

  // Case 2: server 401 with accounts.sf.connected === false updates cache to disconnected
  const freshAccounts = {
    ...accountsSeed,
    pickup: { ...accountsSeed.pickup, sf: { connected: true, phone: '13800138000', hasYjy: true } },
  }
  w.fetch = async path => ({
    ok: true, status: 200, headers: { get: () => 'application/json' },
    json: async () => ({ ok: true, accounts: freshAccounts }),
  })
  await api('/api/bootstrap')
  w.fetch = async () => ({
    ok: false, status: 401, headers: { get: () => 'application/json' },
    json: async () => ({
      ok: false, error: '顺丰登录已失效',
      accounts: { ...freshAccounts, pickup: { ...freshAccounts.pickup, sf: { connected: false } } },
    }),
  })
  let err2 = null
  try { await api('/api/pickup/sf/packages') } catch (e) { err2 = e }
  assert.equal(err2?.status, 401)

  w.fetch = async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ code: 0, data: {} }) })
  const washRes2 = await api('/api/wash/sms', { phone: '13800138000' })
  assert.equal(washRes2.accounts.pickup.sf.connected, false, 'server-reported sf disconnect is applied')

  // Case 3: server 401 without accounts payload keeps prior sf state (no fabricated disconnect)
  w.fetch = async path => {
    if (String(path) === '/api/bootstrap') {
      return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ ok: true, accounts: freshAccounts }) }
    }
    return {
      ok: false, status: 401, headers: { get: () => 'application/json' },
      json: async () => ({ ok: false, error: '请先登录顺丰账号' }),
    }
  }
  await api('/api/bootstrap')
  try { await api('/api/pickup/sf/packages') } catch { /* expected */ }
  w.fetch = async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ code: 0, data: {} }) })
  const washRes3 = await api('/api/wash/sms', { phone: '13800138000' })
  assert.equal(washRes3.accounts.pickup.sf.connected, true, 'missing accounts in 401 does not fabricate disconnect')
})

test('api.ts pickup/water 401 notifications update subscribers without cross-platform wipe', async t => {
  const apiBundle = buildSync({
    absWorkingDir: root,
    stdin: {
      contents: `import { api, watchPickupSession } from './src/api'; export { api, watchPickupSession }`,
      resolveDir: root, loader: 'ts',
    },
    bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'ApiBundle2',
    define: { 'import.meta.env.PROD': 'false' },
  }).outputFiles[0].text

  const { window: w } = new JSDOM('<div id="app"></div>', {
    url: 'https://pwa.test/', pretendToBeVisual: true, runScripts: 'outside-only',
  })
  t.after(() => w.close())
  Object.defineProperty(w, 'crypto', { value: crypto.webcrypto, configurable: true })

  const seed = {
    teaching: { connected: false }, xuexitong: { connected: false },
    water: { connected: true, phone: '13800138000' },
    wash: { connected: true, phone: '13800138000' }, pocket: { connected: false },
    pickup: {
      taobao: { connected: true, nick: '同学甲' },
      sf: { connected: true, phone: '13800138000', hasYjy: false, hasMimp: true },
      pdd: { connected: true, userId: 'u9988' },
    },
  }
  const summaryWith = patch => ({
    ...seed,
    water: patch.water || seed.water,
    pickup: { ...seed.pickup, ...(patch.pickup || {}) },
  })

  const responses = new Map()
  w.fetch = async path => {
    const p = String(path)
    const entry = responses.get(p)
    if (!entry) throw new Error('Unexpected fetch: ' + p)
    return {
      ok: entry.status >= 200 && entry.status < 300,
      status: entry.status,
      headers: { get: () => 'application/json' },
      json: async () => entry.body,
    }
  }

  w.eval(apiBundle)
  const { api, watchPickupSession } = w.ApiBundle2

  responses.set('/api/bootstrap', { status: 200, body: { ok: true, accounts: seed } })
  await api('/api/bootstrap')

  const pickupUpdates = []
  const cleanup = watchPickupSession(p => pickupUpdates.push(p))
  t.after(() => cleanup())
  let globalExpiredCount = 0
  let globalExpiredWaterConnectedAtDispatch = null
  w.addEventListener('nishi:pickup-expired', () => {
    globalExpiredCount++
    globalExpiredWaterConnectedAtDispatch = responses.get('/api/water/devices')?.body?.accounts?.water?.connected
  })
  const serviceEvents = []
  w.addEventListener('nishi:service-accounts', e => serviceEvents.push(e.detail))

  // 1. SF 401 with server accounts merges authoritative SF state and notifies watchPickupSession WITHOUT global pickup-expired
  responses.set('/api/pickup/sf/packages', {
    status: 401,
    body: { ok: false, error: '顺丰登录态已失效', accounts: summaryWith({ pickup: { sf: { connected: false } } }) },
  })
  await assert.rejects(api('/api/pickup/sf/packages'), err => err.status === 401)
  assert.equal(pickupUpdates.length, 1, 'watchPickupSession listener notified immediately on SF 401')
  assert.equal(pickupUpdates[0].sf.connected, false)
  assert.equal(pickupUpdates[0].pdd.connected, true, 'SF 401 does not disconnect PDD')
  assert.equal(pickupUpdates[0].taobao.connected, true, 'SF 401 does not disconnect Taobao')
  assert.equal(globalExpiredCount, 0, 'SF 401 never dispatches global nishi:pickup-expired')

  // 2. Taobao /select 401 must NOT dispatch nishi:pickup-expired nor wipe SF/PDD
  responses.set('/api/pickup/taobao/select', {
    status: 401,
    body: { ok: false, error: '账号选择会话已过期', accounts: summaryWith({ pickup: { sf: { connected: true, phone: '13800138000', hasMimp: true }, taobao: { connected: true } } }) },
  })
  await assert.rejects(api('/api/pickup/taobao/select', { uniqId: 'x' }), err => err.status === 401)
  assert.equal(globalExpiredCount, 0, 'Taobao /select 401 NEVER dispatches global pickup-expired')
  assert.equal(pickupUpdates[pickupUpdates.length - 1].taobao.connected, true)
  assert.equal(pickupUpdates[pickupUpdates.length - 1].sf.connected, true)
  assert.equal(pickupUpdates[pickupUpdates.length - 1].pdd.connected, true)

  // 3. Stored Taobao endpoint 401 with accounts.pickup.taobao.connected=false dispatches global expiry
  responses.set('/api/pickup/taobao/packages', {
    status: 401,
    body: { ok: false, error: '淘宝登录态已过期', accounts: summaryWith({ pickup: { taobao: { connected: false } } }) },
  })
  await assert.rejects(api('/api/pickup/taobao/packages'), err => err.status === 401)
  assert.equal(globalExpiredCount, 1, 'stored Taobao session 401 dispatches pickup-expired')

  // 4. Water 401 dispatches 'nishi:service-accounts' with complete AccountsSummary detail and updates water.connected=false
  responses.set('/api/water/devices', {
    status: 401,
    body: { ok: false, error: '喝水登录已过期', accounts: summaryWith({ water: { connected: false } }) },
  })
  await assert.rejects(api('/api/water/devices'), err => err.status === 401)
  assert.ok(serviceEvents.length >= 1, 'water 401 dispatches nishi:service-accounts')
  const lastDetail = serviceEvents[serviceEvents.length - 1]
  assert.equal(lastDetail.water.connected, false)
  assert.equal(typeof lastDetail.teaching.connected, 'boolean', 'detail is full AccountsSummary')
  assert.equal(typeof lastDetail.wash.connected, 'boolean')
  assert.equal(typeof lastDetail.pocket.connected, 'boolean')
  assert.equal(lastDetail.pickup?.taobao?.connected, false, 'pickup state reflects prior Taobao session expiry reset')

  // 5. Water early guard 401 without accounts body also flips water.connected=false in detail
  responses.set('/api/water/status', {
    status: 401,
    body: { ok: false, error: '请先登录慧生活798账号' },
  })
  await assert.rejects(api('/api/water/status', { id: 'DEV01' }), err => err.status === 401)
  assert.equal(serviceEvents[serviceEvents.length - 1].water.connected, false)
})
