import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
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
