import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { localParcels, restore, emptyState, BACKUP } from '../../pwa/data.js'
import { parsePickupSmsBatch, usablePickupCode } from '../../pwa/pickup.js'

const require = createRequire(new URL('../../pwa/package.json', import.meta.url))
const { buildSync } = require('esbuild')
const root = fileURLToPath(new URL('../../pwa/src/', import.meta.url))

function loadTsModule(entry) {
  const out = buildSync({
    absWorkingDir: root,
    stdin: { contents: `export * from './${entry}'`, resolveDir: root, loader: 'ts' },
    bundle: true, write: false, platform: 'node', format: 'cjs',
  }).outputFiles[0].text
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out)(mod, mod.exports, require)
  return mod.exports
}

const ovr = loadTsModule('pickupOverrides')
const grp = loadTsModule('pickupGroups')

function memStorage() {
  const m = new Map()
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
  }
}

const remote = (over = {}) => ({
  id: 'tb:1', source: 'taobao', code: '12-3-4001', carrier: '中通快递', station: '东区菜鸟驿站',
  trackingNo: 'ZTO999888777', status: '待取件', receivedAt: 1700000000000, ...over,
})

test('pickup overrides persist only tracking keys + timestamps and survive simulated re-sync', () => {
  const storage = memStorage()
  const item = remote()
  ovr.updatePickupOverride(item, 'pick', 'acctA', storage)
  let raw = storage.getItem(ovr.PICKUP_OVERRIDES_KEY)
  assert.ok(raw.includes('ZTO999888777'))
  assert.ok(!raw.includes('12-3-4001'), 'pickup code must never be written to overrides storage')
  assert.ok(!raw.includes('菜鸟'), 'station name must never be written to overrides storage')

  // Fresh re-sync from server still says 待取件, override marks it 已签收.
  const afterSync = ovr.applyPickupOverrides([remote()], ovr.readPickupOverrides('acctA', storage))
  assert.equal(afterSync.length, 1)
  assert.equal(afterSync[0].status, '已签收')

  // Restore back to pending works.
  ovr.updatePickupOverride(item, 'restore', 'acctA', storage)
  assert.equal(ovr.applyPickupOverrides([remote()], ovr.readPickupOverrides('acctA', storage))[0].status, '待取件')

  // Delete removes only from remote; other account bucket is isolated.
  ovr.updatePickupOverride(item, 'delete', 'acctA', storage)
  assert.equal(ovr.applyPickupOverrides([remote()], ovr.readPickupOverrides('acctA', storage)).length, 0)
  assert.equal(ovr.applyPickupOverrides([remote()], ovr.readPickupOverrides('acctB', storage)).length, 1)

  // Local manual parcels are never affected by remote overrides.
  const local = { ...remote({ source: 'local' }), code: '12-3-4001' }
  assert.equal(ovr.applyPickupOverrides([local], ovr.readPickupOverrides('acctA', storage)).length, 1)
})

test('overrides cap buckets at 300 keys via LRU eviction', () => {
  const storage = memStorage()
  for (let i = 0; i < 320; i++) {
    const k = `WB${String(i).padStart(8, '0')}`
    ovr.updatePickupOverride({ trackingNo: k, source: 'taobao' }, 'pick', 'cap', storage)
  }
  const bucket = ovr.readPickupOverrides('cap', storage)
  assert.equal(Object.keys(bucket.picked).length, 300)
  assert.ok(!bucket.picked['WB00000000'], 'oldest entry evicted')
  assert.ok(bucket.picked['WB00000319'])
})

test('dedupeParcels prefers usable code, merges cross-source waybills, and segmentsOf splits transit cleanly', () => {
  const a = remote({ id: 'pdd-1', source: 'pdd', trackingNo: 'SF1234567890', code: '', rawMeta: { shippingId: '12', orderSn: 'OD1' } })
  const b = remote({ id: 'tb-9', source: 'taobao', trackingNo: 'sf1234567890', code: '8-2-119', rawMeta: { stationId: 'ST-9', stationType: '1', cpCode: 'ZTO' } })
  const sameSource = grp.dedupeParcels([
    a,
    { ...a, id: 'pdd-1b', code: '6-1-202', station: '多多驿站' },
  ])
  assert.equal(sameSource.length, 1)
  assert.equal(sameSource[0].code, '6-1-202')

  // Cross-source entries sharing an uppercase waybill merge into one card preferring the real code,
  // and keep id/source/rawMeta from the item supplying main fields (never mixing rawMeta across sources).
  const cross = grp.dedupeParcels([a, b])
  assert.equal(cross.length, 1)
  assert.equal(cross[0].code, '8-2-119')
  assert.equal(cross[0].status, '待取件')
  assert.equal(cross[0].source, 'taobao')
  assert.equal(cross[0].id, 'tb-9')
  assert.deepEqual(cross[0].rawMeta, { stationId: 'ST-9', stationType: '1', cpCode: 'ZTO' })
  const crossRev = grp.dedupeParcels([b, a])
  assert.equal(crossRev.length, 1)
  assert.equal(crossRev[0].code, '8-2-119')
  assert.equal(crossRev[0].source, 'taobao')
  assert.equal(crossRev[0].rawMeta.stationId, 'ST-9')

  // Local entries stay distinct even for the same tracking number.
  const local1 = { ...remote({ source: 'local' }), id: 'l1', code: 'L-1' }
  const local2 = { ...local1, id: 'l2', code: 'L-2' }
  assert.equal(grp.dedupeParcels([local1, local2]).length, 2)

  const seg = grp.segmentsOf([
    { ...b, status: '待取件', transit: false },
    { ...b, id: 't', trackingNo: 'YT1', status: '待取件', transit: true },
    { ...b, id: 'd', trackingNo: 'ZTO2', status: '已签收' },
  ])
  assert.equal(seg.pending.length, 1)
  assert.equal(seg.transit.length, 1)
  assert.equal(seg.done.length, 1)
})

test('isSfWaybill gates on exact uppercase SF + 12-15 digits', () => {
  assert.equal(grp.isSfWaybill('SF123456789012'), true)
  assert.equal(grp.isSfWaybill('SF1234567890123'), true)
  assert.equal(grp.isSfWaybill('SF123456789012345'), true)
  assert.equal(grp.isSfWaybill('sf123456789012'), false)
  assert.equal(grp.isSfWaybill('YT1234567890'), false)
  assert.equal(grp.isSfWaybill('SF1234567890123456'), false)
  assert.equal(grp.isSfWaybill('SF123456789'), false)
})

test('usePickupParcels isolates sessions across SF/PDD account switches and ignores late old responses', async t => {
  const { createRequire: cr } = await import('node:module')
  void cr
  const { JSDOM, VirtualConsole } = require('jsdom')
  const { buildSync } = require('esbuild')
  const pwaDir = fileURLToPath(new URL('../../pwa/', import.meta.url))
  const bundle = buildSync({
    absWorkingDir: pwaDir,
    stdin: {
      resolveDir: pwaDir, loader: 'tsx',
      contents: `
        import { render } from 'preact'
        import { useState } from 'preact/hooks'
        import { usePickupParcels } from './src/usePickupParcels'
        let setAccountsRef
        let latest = null
        let localProp = []
        function Probe({ initialAccounts, initialLocal }) {
          const [accounts, setAccounts] = useState(initialAccounts)
          setAccountsRef = setAccounts
          localProp = initialLocal
          const p = usePickupParcels(localProp, accounts.pickup)
          latest = { ...p, accounts }
          window.__probe = latest
          return null
        }
        window.__mountHook = (accounts, local) => {
          localProp = local || []
          render(<Probe initialAccounts={accounts} initialLocal={localProp} />, document.getElementById('app'))
          return {
            get: () => latest,
            setAccounts: a => setAccountsRef(a),
            unmount: () => render(null, document.getElementById('app')),
          }
        }
      `,
    },
    bundle: true, write: false, platform: 'browser', format: 'iife',
    jsx: 'automatic', jsxImportSource: 'preact',
    loader: { '.css': 'empty', '.png': 'empty', '.webp': 'empty' },
    define: { 'import.meta.env.PROD': 'false' },
  }).outputFiles[0].text

  const errors = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', err => errors.push(err.cause || err))
  const { window: w } = new JSDOM('<div id="app"></div>', {
    url: 'https://pwa.test/#pickup', pretendToBeVisual: true, runScripts: 'outside-only', virtualConsole: vc,
  })
  w.TextEncoder = TextEncoder
  w.TextDecoder = TextDecoder
  w.scrollTo = () => {}
  t.after(() => { w.close(); assert.deepEqual(errors.map(e => e?.stack || String(e)), []) })

  const base = { teaching: { connected: false }, xuexitong: { connected: false }, water: { connected: false } }
  const pddAcc = userId => ({ ...base, pickup: { taobao: { connected: false }, sf: { connected: false }, pdd: { connected: true, userId } } })
  const mkItem = (tag, over = {}) => ({
    id: `pdd-${tag}`, source: 'pdd', trackingNo: `YT_${tag}`, code: '5-8-102', carrier: '圆通',
    station: '多多驿站', status: '待取件', receivedAt: 1700000000000, ...over,
  })
  const jsonRes = (obj, status = 200) => ({
    ok: status >= 200 && status < 300, status,
    headers: { get: () => 'application/json' },
    json: async () => obj,
  })
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const until = async (fn, label) => {
    for (let i = 0; i < 100; i++) { if (fn()) return; await sleep(20) }
    assert.fail('timed out: ' + label)
  }

  let currentUser = 'uA'
  let mode = 'normal'
  const deferredB = []
  w.fetch = async (url) => {
    const u = String(url)
    if (u === '/api/pickup/pdd/packages') {
      if (mode === 'lateA' && currentUser === 'uA') return new Promise(resolve => { w.__resolveA = () => resolve(jsonRes({ ok: true, items: [mkItem('A')] })) })
      if (currentUser === 'uB') {
        return new Promise(resolve => deferredB.push(() => resolve(jsonRes({ ok: true, items: [mkItem('B')] }))))
      }
      return jsonRes({ ok: true, items: [mkItem(currentUser)] })
    }
    throw new Error('Unexpected fetch: ' + u)
  }

  w.eval(bundle)
  const handle = w.__mountHook(pddAcc('uA'), [])
  t.after(() => { try { handle.unmount() } catch { /* already unmounted */ } })
  await until(() => handle.get().parcels.some(p => p.trackingNo === 'YT_uA'), 'account A parcels')
  const oldSession = handle.get().session

  currentUser = 'uB'
  handle.setAccounts(pddAcc('uB'))
  await until(() => deferredB.length >= 1, 'B packages requested')
  assert.notEqual(handle.get().session, oldSession, 'session changes on PDD userId switch while connected stays true')
  assert.equal(oldSession.aborted, true, 'old session signal aborted')
  assert.ok(!handle.get().parcels.some(p => p.trackingNo === 'YT_uA'), 'account A items cleared immediately before B resolves')
  const takeB = deferredB.shift()
  takeB()
  await until(() => handle.get().parcels.some(p => p.trackingNo === 'YT_B'), 'account B parcels')
  assert.deepEqual(Array.from(handle.get().parcels, p => p.trackingNo), ['YT_B'])
  handle.unmount()

  // Late-arriving account A response after switch to B cannot overwrite B's state.
  currentUser = 'uA'
  mode = 'lateA'
  const handle2 = w.__mountHook(pddAcc('uA'), [])
  t.after(() => { try { handle2.unmount() } catch { /* already unmounted */ } })
  await until(() => typeof w.__resolveA === 'function', 'A request in flight')
  currentUser = 'uB'
  mode = 'normal'
  handle2.setAccounts(pddAcc('uB'))
  await until(() => deferredB.length >= 1, 'B2 packages requested')
  const takeB2 = deferredB.shift()
  takeB2()
  await until(() => handle2.get().parcels.some(p => p.trackingNo === 'YT_B'), 'B2 parcels')
  w.__resolveA()
  await sleep(60)
  assert.deepEqual(Array.from(handle2.get().parcels, p => p.trackingNo), ['YT_B'], 'late A response discarded')
})

test('usePickupParcels preserves extras on transient 429, clears on 401, and hides duplicate local SMS after remote pick/delete', async t => {
  const { JSDOM, VirtualConsole } = require('jsdom')
  const { buildSync } = require('esbuild')
  const pwaDir = fileURLToPath(new URL('../../pwa/', import.meta.url))
  const bundle = buildSync({
    absWorkingDir: pwaDir,
    stdin: {
      resolveDir: pwaDir, loader: 'tsx',
      contents: `
        import { render } from 'preact'
        import { usePickupParcels } from './src/usePickupParcels'
        let latest = null
        window.__mountHook2 = (local) => {
          const accounts = {
            pickup: { taobao: { connected: false }, sf: { connected: false }, pdd: { connected: true, userId: 'u1' } },
          }
          function Probe() {
            latest = usePickupParcels(local, accounts.pickup)
            window.__p2 = latest
            return null
          }
          render(<Probe />, document.getElementById('app'))
          return { get: () => latest, unmount: () => render(null, document.getElementById('app')) }
        }
      `,
    },
    bundle: true, write: false, platform: 'browser', format: 'iife',
    jsx: 'automatic', jsxImportSource: 'preact',
    loader: { '.css': 'empty', '.png': 'empty', '.webp': 'empty' },
    define: { 'import.meta.env.PROD': 'false' },
  }).outputFiles[0].text

  const errors = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', err => errors.push(err.cause || err))
  const { window: w } = new JSDOM('<div id="app"></div>', {
    url: 'https://pwa.test/#pickup', pretendToBeVisual: true, runScripts: 'outside-only', virtualConsole: vc,
  })
  w.TextEncoder = TextEncoder
  w.TextDecoder = TextDecoder
  w.scrollTo = () => {}
  t.after(() => { w.close(); assert.deepEqual(errors.map(e => e?.stack || String(e)), []) })

  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const until = async (fn, label) => {
    for (let i = 0; i < 100; i++) { if (fn()) return; await sleep(20) }
    assert.fail('timed out: ' + label)
  }
  const jsonRes = (obj, status = 200) => ({
    ok: status >= 200 && status < 300, status,
    headers: { get: () => 'application/json' },
    json: async () => obj,
  })

  const pddRemote = {
    id: 'pdd-SF123456789012', source: 'pdd', trackingNo: 'SF123456789012', code: '6-1-2',
    carrier: '顺丰速运', station: '多多驿站', status: '待取件', receivedAt: 1700000000000,
  }
  const localSms = {
    id: 'l1', source: 'local', trackingNo: 'SF123456789012', code: '6-1-2',
    carrier: '顺丰速运', station: '东区菜鸟', status: '待取件', receivedAt: 1700000001000,
  }
  let nextReply = null
  w.fetch = async (url) => {
    if (String(url) === '/api/pickup/pdd/packages') {
      if (nextReply) { const r = nextReply; nextReply = null; return r }
      return jsonRes({ ok: true, items: [pddRemote] })
    }
    throw new Error('Unexpected fetch: ' + url)
  }

  w.eval(bundle)
  const handle = w.__mountHook2([localSms])
  t.after(() => { try { handle.unmount() } catch { /* already unmounted */ } })

  await until(() => handle.get().parcels.some(p => p.source === 'pdd'), 'initial PDD extras')
  // While remote pending with real code, local duplicate is hidden.
  assert.equal(handle.get().parcels.filter(p => p.trackingNo === 'SF123456789012').length, 1)
  assert.equal(handle.get().parcels[0].source, 'pdd')

  // Transient 429 preserves previously synced extras and surfaces partial error.
  nextReply = jsonRes({ ok: false, error: '查询太频繁，请稍后重试', code: 'RATE_LIMIT' }, 429)
  await handle.get().sync()
  await until(() => handle.get().error, 'partial error surfaced')
  assert.equal(handle.get().parcels.filter(p => p.source === 'pdd' && p.status === '待取件').length, 1, 'PDD extras preserved on 429')
  assert.match(handle.get().error, /查询太频繁/)

  // 401 (revoked session) clears that platform's extras and surfaces error.
  nextReply = jsonRes({ ok: false, error: '请先登录拼多多' }, 401)
  await handle.get().sync()
  await until(() => handle.get().parcels.every(p => p.source !== 'pdd'), '401 clears PDD extras')
  // Local SMS remains untouched (overrides were not set, local has code and no closed remote now).
  assert.ok(handle.get().parcels.some(p => p.source === 'local'))

  // Recover remote and mark remote picked: local duplicate must NOT reappear in pending.
  await handle.get().sync()
  await until(() => handle.get().parcels.some(p => p.source === 'pdd' && p.status === '待取件'), 'PDD recovered')
  assert.equal(handle.get().error, '')
  handle.get().applyLocalAction(pddRemote, 'pick')
  await until(() => handle.get().parcels.find(p => p.trackingNo === 'SF123456789012')?.status === '已签收', 'remote marked picked')
  assert.equal(handle.get().parcels.filter(p => p.trackingNo === 'SF123456789012' && p.status === '待取件').length, 0, 'no ghost pending local SMS duplicate')
  assert.equal(handle.get().parcels.filter(p => p.trackingNo === 'SF123456789012').length, 1, 'waybill listed once')

  // Restore brings remote back to pending, local stays hidden while remote has a code.
  handle.get().applyLocalAction(pddRemote, 'restore')
  await until(() => handle.get().parcels.filter(p => p.trackingNo === 'SF123456789012' && p.status === '待取件').length === 1, 'restored once')

  // Delete hides remote and suppresses local duplicate too; undelete clears suppression.
  handle.get().applyLocalAction(pddRemote, 'delete')
  await until(() => handle.get().parcels.every(p => p.trackingNo !== 'SF123456789012'), 'deleted remote and local duplicate hidden')

  // Pending codeless remote does NOT hide a local SMS item that has a real code.
  handle.get().applyLocalAction(pddRemote, 'undelete')
  handle.get().update(items => items.map(p => ({ ...p, code: '' })))
  await sleep(40)
  const pend = handle.get().parcels.filter(p => p.trackingNo === 'SF123456789012')
  assert.ok(pend.some(p => p.source === 'local'), 'local SMS with code stays visible when remote lacks code')
})

test('usablePickupCode and parsePickupSmsBatch reject fake codes and OTP messages', () => {
  assert.equal(usablePickupCode('12-3-4088'), true)
  assert.equal(usablePickupCode('13800138000'), false)
  assert.equal(usablePickupCode('A12'), true)
  assert.equal(usablePickupCode('XX123'), false)
  assert.equal(usablePickupCode('ab cd'), false)

  const batch = parsePickupSmsBatch([
    '【菜鸟驿站】您的包裹已到东区菜鸟驿站，取件码 12-3-4088，请凭码取件',
    '【顺丰速运】包裹已放入丰巢智能柜，取件码 A-204，单号 SF123456789012',
    '您的登录验证码是 482913，5分钟内有效，请勿泄露',
    '【菜鸟驿站】您的包裹已到东区菜鸟驿站，取件码 12-3-4088，请凭码取件',
  ].join('\n'))
  assert.equal(batch.length, 2)
  assert.equal(batch[0].code, '12-3-4088')
})

test("updatePickupOverride 'reset' clears both picked and deleted marks", () => {
  const storage = memStorage()
  const item = remote({ trackingNo: 'YTRESET001' })
  ovr.updatePickupOverride(item, 'pick', 'acctR', storage)
  assert.ok(ovr.readPickupOverrides('acctR', storage).picked['YTRESET001'])
  ovr.updatePickupOverride(item, 'delete', 'acctR', storage)
  assert.ok(ovr.readPickupOverrides('acctR', storage).deleted['YTRESET001'])

  ovr.updatePickupOverride(item, 'pick', 'acctR', storage)
  ovr.updatePickupOverride(item, 'delete', 'acctR', storage)
  ovr.updatePickupOverride(item, 'pick', 'acctR', storage)
  ovr.updatePickupOverride(item, 'reset', 'acctR', storage)
  const afterReset = ovr.readPickupOverrides('acctR', storage)
  assert.equal(afterReset.picked['YTRESET001'], undefined)
  assert.equal(afterReset.deleted['YTRESET001'], undefined)
  assert.equal(ovr.applyPickupOverrides([remote({ trackingNo: 'YTRESET001' })], afterReset).length, 1)

  ovr.updatePickupOverride(item, 'delete', 'acctR', storage)
  ovr.updatePickupOverride(item, 'reset', 'acctR', storage)
  assert.deepEqual(JSON.parse(JSON.stringify(ovr.readPickupOverrides('acctR', storage))), { picked: {}, deleted: {} })
})

test('dedupeParcels keeps code-bearing pending parcel out of 已签收 and keeps transit consistent', () => {
  const pendingWithCode = remote({ id: 'tb-c', source: 'taobao', trackingNo: 'ZTODUP1', code: '3-4-5001', status: '待取件' })
  const closedCopy = remote({ id: 'pdd-c', source: 'pdd', trackingNo: 'ZTODUP1', code: '', status: '已签收', transit: false })
  for (const order of [[pendingWithCode, closedCopy], [closedCopy, pendingWithCode]]) {
    const merged = grp.dedupeParcels(order)
    assert.equal(merged.length, 1)
    assert.equal(merged[0].status, '待取件')
    assert.equal(merged[0].code, '3-4-5001')
    assert.ok(!merged[0].transit)
    assert.equal(grp.segmentsOf(merged).pending.length, 1)
    assert.equal(grp.segmentsOf(merged).done.length, 0)
  }

  // Closed + closed (or codeless) still merges to 已签收 with transit=false.
  const closedOnly = grp.dedupeParcels([
    { ...closedCopy, code: '9-9-100' },
    { ...closedCopy, id: 'tb-d', source: 'taobao', code: '' },
  ])
  assert.equal(closedOnly[0].status, '已签收')
  assert.equal(closedOnly[0].transit, false)

  // Pending transit parcel without a real code keeps transit=true from the main copy.
  const transitMain = { ...pendingWithCode, code: '', transit: true }
  const mergedTransit = grp.dedupeParcels([transitMain, { ...transitMain, id: 't2', transit: false }])
  assert.equal(mergedTransit[0].status, '待取件')
  assert.equal(mergedTransit[0].transit, true)
  assert.equal(grp.segmentsOf(mergedTransit).transit.length, 1)
})

let hookBundleCache = null
function hookBundle() {
  if (hookBundleCache) return hookBundleCache
  const { buildSync } = require('esbuild')
  const pwaDir = fileURLToPath(new URL('../../pwa/', import.meta.url))
  hookBundleCache = buildSync({
    absWorkingDir: pwaDir,
    stdin: {
      resolveDir: pwaDir, loader: 'tsx',
      contents: `
        import { render } from 'preact'
        import { useState } from 'preact/hooks'
        import { usePickupParcels } from './src/usePickupParcels'
        let setLocalRef
        function Probe({ accounts, initialLocal }) {
          const [local, setLocal] = useState(initialLocal)
          setLocalRef = setLocal
          const p = usePickupParcels(local, accounts.pickup)
          window.__probe = p
          return null
        }
        window.__mount = (accounts, local) => {
          render(<Probe accounts={accounts} initialLocal={local || []} />, document.getElementById('app'))
          return {
            get: () => window.__probe,
            setLocal: next => setLocalRef(next),
            unmount: () => render(null, document.getElementById('app')),
          }
        }
      `,
    },
    bundle: true, write: false, platform: 'browser', format: 'iife',
    jsx: 'automatic', jsxImportSource: 'preact',
    loader: { '.css': 'empty', '.png': 'empty', '.webp': 'empty' },
    define: { 'import.meta.env.PROD': 'false' },
  }).outputFiles[0].text
  return hookBundleCache
}

async function openHookWorld(t, fetchImpl) {
  const { JSDOM, VirtualConsole } = require('jsdom')
  const errors = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', err => errors.push(err.cause || err))
  const { window: w } = new JSDOM('<div id="app"></div>', {
    url: 'https://pwa.test/#pickup', pretendToBeVisual: true, runScripts: 'outside-only', virtualConsole: vc,
  })
  w.TextEncoder = TextEncoder
  w.TextDecoder = TextDecoder
  w.scrollTo = () => {}
  w.fetch = fetchImpl
  t.after(() => { w.close(); assert.deepEqual(errors.map(e => e?.stack || String(e)), []) })
  w.eval(hookBundle())
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const until = async (fn, label) => {
    for (let i = 0; i < 100; i++) { if (fn()) return; await sleep(20) }
    assert.fail('timed out: ' + label)
  }
  const jsonRes = (obj, status = 200) => ({
    ok: status >= 200 && status < 300, status,
    headers: { get: () => 'application/json' },
    json: async () => obj,
  })
  return { w, sleep, until, jsonRes }
}

const accFor = (over = {}) => ({
  pickup: {
    taobao: { connected: false },
    sf: { connected: false },
    pdd: { connected: false },
    ...over,
  },
})

test('newer local SMS/manual parcel survives an earlier pick override; reset and deleted semantics hold', async t => {
  let remoteItem = {
    id: 'tb-new-1', source: 'taobao', trackingNo: 'YTNEWSMS1', code: '7-1-100',
    carrier: '圆通', station: '驿站A', status: '待取件', receivedAt: 1700000000000,
  }
  const { w, until, jsonRes } = await openHookWorld(t, async url => {
    if (String(url) === '/api/pickup/taobao/packages') return jsonRes({ ok: true, items: [remoteItem] })
    throw new Error('Unexpected fetch: ' + url)
  })
  const h = w.__mount(accFor({ taobao: { connected: true, mobile: '13800000000', nick: 'n' } }), [])
  t.after(() => { try { h.unmount() } catch { /* window already closed */ } })
  await until(() => h.get().parcels.some(p => p.trackingNo === 'YTNEWSMS1'), 'remote loaded')

  // Mark picked: override picked timestamp is now (way after 1.7e12).
  h.get().applyLocalAction(remoteItem, 'pick')
  await until(() => h.get().parcels.find(p => p.trackingNo === 'YTNEWSMS1')?.status === '已签收', 'marked picked')

  // New SMS arrives AFTER the pick timestamp for the same waybill.
  const newSmsAt = Date.now() + 10
  const newSms = {
    id: 'l-new', source: 'local', trackingNo: 'YTNEWSMS1', code: '7-1-999',
    carrier: '圆通', station: '驿站A', status: '待取件', receivedAt: newSmsAt,
  }
  h.setLocal([newSms])
  await until(() => h.get().parcels.some(p => p.source === 'local' && p.trackingNo === 'YTNEWSMS1'), 'newer local SMS reappears despite old pick override')
  // Old remote is still marked picked and merged/hidden separately (local SMS stays distinct in dedupe).
  assert.equal(h.get().parcels.filter(p => p.source === 'local').length, 1)

  // A stale SMS predating the pick timestamp remains hidden.
  h.setLocal([{ ...newSms, id: 'l-old', receivedAt: 1700000001000 }])
  await new Promise(r => setTimeout(r, 40))
  assert.equal(h.get().parcels.filter(p => p.source === 'local').length, 0, 'older local SMS stays suppressed by pick override')

  // Delete override still hides local items even with newer receivedAt.
  h.get().applyLocalAction(remoteItem, 'delete')
  h.setLocal([newSms])
  await new Promise(r => setTimeout(r, 40))
  assert.equal(h.get().parcels.filter(p => p.trackingNo === 'YTNEWSMS1').length, 0, 'delete override suppresses local duplicate')

  // Reset clears both picked and deleted so remote returns to pending and is not suppressed.
  h.get().applyLocalAction(remoteItem, 'reset')
  await until(() => h.get().parcels.some(p => p.trackingNo === 'YTNEWSMS1' && p.source === 'taobao' && p.status === '待取件'), 'reset restores remote pending')
  const ovrRaw = JSON.parse(w.localStorage.getItem('nishi.pwa.pickup.overrides.v1') || '{}')
  for (const acct of Object.values(ovrRaw.accounts || {})) {
    assert.equal(acct.picked?.['YTNEWSMS1'], undefined)
    assert.equal(acct.deleted?.['YTNEWSMS1'], undefined)
  }
})

test('upsert preserves PDD extra code against codeless Taobao hit and survives Taobao sync()', async t => {
  let tbItems = []
  let pddServerCode = '6-6-666'
  const W = 'YT999888777'
  const { w, until, jsonRes, sleep } = await openHookWorld(t, async url => {
    const u = String(url)
    if (u === '/api/pickup/pdd/packages') {
      return jsonRes({
        ok: true,
        items: [{ id: `pdd-${W}`, source: 'pdd', trackingNo: W, code: pddServerCode, carrier: '圆通', station: '多多驿站', status: '待取件', receivedAt: 1700000000000 }],
      })
    }
    if (u === '/api/pickup/taobao/packages') return jsonRes({ ok: true, items: tbItems })
    if (u === '/api/pickup/pdd/search') {
      return jsonRes({ ok: true, item: { source: 'pdd', trackingNo: W, code: '', carrier: '圆通', station: '', status: '待取件', receivedAt: Date.now() } })
    }
    throw new Error('Unexpected fetch: ' + u)
  })
  const h = w.__mount(accFor({ taobao: { connected: true, mobile: '13800000000' }, pdd: { connected: true, userId: 'u1' } }), [])
  t.after(() => { try { h.unmount() } catch { /* window already closed */ } })
  await until(() => h.get().parcels.some(p => p.trackingNo === W && p.code === '6-6-666'), 'initial PDD extra code loaded')

  // repro9 Scenario B: codeless Taobao search hit must NOT wipe PDD's usable code.
  h.get().upsert({ source: 'taobao', trackingNo: W, code: '', carrier: '圆通', station: '菜鸟驿站', status: '待取件', receivedAt: Date.now() })
  await sleep(30)
  const afterUpsert = h.get().parcels.filter(p => p.trackingNo === W)
  assert.equal(afterUpsert.length, 1)
  assert.equal(afterUpsert[0].code, '6-6-666')
  assert.equal(afterUpsert[0].status, '待取件')

  // PDD upsert goes into extras and survives Taobao sync() replacing prev.items
  // (even when the refreshed Taobao copy for the same waybill is codeless).
  pddServerCode = '6-6-777'
  h.get().upsert({ source: 'pdd', trackingNo: W, code: '6-6-777', carrier: '圆通', station: '多多驿站', status: '待取件', receivedAt: Date.now() })
  await sleep(20)
  assert.equal(h.get().parcels.find(p => p.trackingNo === W).code, '6-6-777')
  tbItems = [{ id: `tb-${W}`, source: 'taobao', trackingNo: W, code: '', carrier: '圆通', station: '', status: '待取件', receivedAt: Date.now() }]
  const res = await h.get().sync()
  assert.equal(res.extrasCount, 1)
  assert.equal(res.failedPlatforms.length, 0)
  await until(() => h.get().parcels.some(p => p.trackingNo === W && p.code === '6-6-777'), 'PDD upsert code survives Taobao sync')
  assert.equal(h.get().parcels.filter(p => p.trackingNo === W).length, 1)
  // Also confirm codeless PDD upsert never clobbers an existing PDD code.
  h.get().upsert({ source: 'pdd', trackingNo: W, code: '', carrier: '圆通', station: '多多驿站', status: '待取件', receivedAt: Date.now() })
  await sleep(30)
  assert.equal(h.get().parcels.find(p => p.trackingNo === W).code, '6-6-777')
})

test('sync() returns { count, extrasCount, failedPlatforms } for PDD-only and reports failedPlatforms', async t => {
  let pddFail = false
  const { w, until, jsonRes } = await openHookWorld(t, async url => {
    const u = String(url)
    if (u === '/api/pickup/pdd/packages') {
      if (pddFail) return jsonRes({ ok: false, error: '限流' }, 429)
      return jsonRes({ ok: true, items: [{ id: 'p1', source: 'pdd', trackingNo: 'PDD1001', code: '1-1-1', carrier: '中通', station: '多多', status: '待取件', receivedAt: 1700000000000 }] })
    }
    throw new Error('Unexpected fetch: ' + u)
  })
  const h = w.__mount(accFor({ pdd: { connected: true, userId: 'u9' } }), [])
  t.after(() => { try { h.unmount() } catch { /* window already closed */ } })
  await until(() => h.get().parcels.some(p => p.trackingNo === 'PDD1001'), 'PDD-only parcel visible')
  const res1 = await h.get().sync()
  assert.deepEqual({ ...res1, failedPlatforms: Array.from(res1.failedPlatforms) }, { count: 1, extrasCount: 1, failedPlatforms: [] })
  assert.equal(h.get().syncing, false)

  pddFail = true
  const res2 = await h.get().sync()
  assert.equal(res2.count, 1)
  assert.equal(res2.extrasCount, 1)
  assert.deepEqual(Array.from(res2.failedPlatforms), ['pdd'])
})

test('SF partial source failure preserves failed channel cached items unless auth failed or cleared', async t => {
  const mimpCached = { id: 'sf-mimp-1', source: 'sf', trackingNo: 'SF1111111111', code: '5-1-1', carrier: '顺丰', station: 'MIMP站', status: '待取件', receivedAt: 1700000000000, rawMeta: { stationId: '', stationType: '', cpCode: 'SF', mimp: true } }
  const yjyCached = { id: 'sf-yjy-1', source: 'sf', trackingNo: 'SF2222222222', code: '5-2-2', carrier: '顺丰', station: 'YJY站', status: '待取件', receivedAt: 1700000000000, rawMeta: { stationId: '10', stationType: 'YJY', cpCode: 'SF' } }
  let mode = 'full'
  const { w, until, jsonRes, sleep } = await openHookWorld(t, async url => {
    if (String(url) === '/api/pickup/sf/packages') {
      if (mode === 'full') return jsonRes({ ok: true, items: [mimpCached, yjyCached] })
      if (mode === 'mimp-transient') {
        return jsonRes({
          ok: true,
          items: [{ ...yjyCached, code: '5-2-3' }],
          failedSources: ['mimp'],
          channelStatus: { mimpAttempted: true, mimpOk: false, mimpAuthFailed: false, yjyAttempted: true, yjyOk: true, yjyAuthFailed: false, clearedMimp: false, clearedYjy: false },
        })
      }
      if (mode === 'mimp-auth') {
        return jsonRes({
          ok: true,
          items: [{ ...yjyCached, code: '5-2-4' }],
          failedSources: ['mimp'],
          channelStatus: { mimpAttempted: true, mimpOk: false, mimpAuthFailed: true, yjyAttempted: true, yjyOk: true, yjyAuthFailed: false, clearedMimp: true, clearedYjy: false },
        })
      }
      if (mode === 'yjy-transient') {
        return jsonRes({
          ok: true,
          items: [mimpCached],
          failedSources: ['yjy'],
          channelStatus: { mimpAttempted: true, mimpOk: true, mimpAuthFailed: false, yjyAttempted: true, yjyOk: false, yjyAuthFailed: false, clearedMimp: false, clearedYjy: false },
        })
      }
    }
    throw new Error('Unexpected fetch: ' + url)
  })
  const h = w.__mount(accFor({ sf: { connected: true, phone: '13800000000' } }), [])
  t.after(() => { try { h.unmount() } catch { /* window already closed */ } })
  await until(() => h.get().parcels.some(p => p.trackingNo === mimpCached.trackingNo) && h.get().parcels.some(p => p.trackingNo === yjyCached.trackingNo), 'initial SF items')

  mode = 'mimp-transient'
  await h.get().syncExtras()
  await sleep(30)
  assert.ok(h.get().parcels.some(p => p.trackingNo === mimpCached.trackingNo), 'MIMP cached item preserved on transient MIMP failure')
  assert.equal(h.get().parcels.find(p => p.trackingNo === yjyCached.trackingNo).code, '5-2-3', 'YJY fresh item applied')
  assert.equal(h.get().error, '', 'partial 200 failure does not set top-level error when existing tests expect empty')

  mode = 'mimp-auth'
  await h.get().syncExtras()
  await sleep(30)
  assert.ok(h.get().parcels.every(p => p.trackingNo !== mimpCached.trackingNo), 'MIMP cached items dropped on MIMP auth failure / clear')

  // Seed YJY again via full sync, then simulate YJY transient failure.
  mode = 'full'
  await h.get().syncExtras()
  await sleep(20)
  mode = 'yjy-transient'
  await h.get().syncExtras()
  await sleep(30)
  assert.ok(h.get().parcels.some(p => p.trackingNo === yjyCached.trackingNo), 'YJY cached item preserved on transient YJY failure')
  assert.ok(h.get().parcels.some(p => p.trackingNo === mimpCached.trackingNo), 'MIMP fresh item retained')
})

test('sf and pdd remote parcels never enter localStorage or exported JSON backups', () => {
  const mixed = [
    remote({ id: 'tb:keep-out', source: 'taobao' }),
    { id: 'sf-yjy-1', source: 'sf', code: '5-1-888', station: '顺丰驿站', carrier: '顺丰速运', status: '待取件', trackingNo: 'SF111222333', receivedAt: 1 },
    { id: 'pdd-2', source: 'pdd', code: 'PDD8842', station: '多多驿站', carrier: '圆通速递', status: '待取件', trackingNo: 'YT888999', receivedAt: 1 },
    { source: 'local', code: 'M-1', station: '东门', carrier: '快递', status: '待取件', trackingNo: '', receivedAt: 2 },
  ]
  assert.deepEqual(localParcels(mixed).map(p => p.code), ['M-1'])
  const restored = restore({ format: BACKUP, ...emptyState(), parcels: mixed })
  assert.deepEqual(restored.parcels.map(p => p.code), ['M-1'])
})
