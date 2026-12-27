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

test('dedupeParcels prefers usable code and segmentsOf splits transit cleanly', () => {
  const a = remote({ id: 'pdd-1', source: 'pdd', trackingNo: 'SF1234567890', code: '' })
  const b = remote({ id: 'tb-9', source: 'taobao', trackingNo: 'sf1234567890', code: '8-2-119' })
  // Cross-source entries share a waybill: applyPickupOverrides merges later; dedupe key is per-source, and merging via pickupGroups keeps distinct sources separate unless same key.
  const sameSource = grp.dedupeParcels([
    a,
    { ...a, id: 'pdd-1b', code: '6-1-202', station: '多多驿站' },
  ])
  assert.equal(sameSource.length, 1)
  assert.equal(sameSource[0].code, '6-1-202')

  const seg = grp.segmentsOf([
    { ...b, status: '待取件', transit: false },
    { ...b, id: 't', trackingNo: 'YT1', status: '待取件', transit: true },
    { ...b, id: 'd', trackingNo: 'ZTO2', status: '已签收' },
  ])
  assert.equal(seg.pending.length, 1)
  assert.equal(seg.transit.length, 1)
  assert.equal(seg.done.length, 1)
  void a
  void b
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
