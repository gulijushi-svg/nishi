import { mockWashBatch } from './wash-fixtures.mjs'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import {
  getPendingWashTrade, getPocketLocal, getWashSession, handleDirectServiceApi, isWashDeviceFree,
  parseWashDeviceInput, setPocketLocal, setWashSession,
} from '../../pwa/src/directClients.ts'
import { isWashExpiredStatus, washOrderStatusText } from '../../pwa/src/washPay.ts'

const require = createRequire(new URL('../../pwa/package.json', import.meta.url))
const { JSDOM, VirtualConsole } = require('jsdom')
const { buildSync } = require('esbuild')
const pwaDir = fileURLToPath(new URL('../../pwa/', import.meta.url))

function installMemoryStorage() {
  const map = new Map()
  globalThis.localStorage = {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
  }
}

function mockJsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } })
}

test('wash isWashDeviceFree treats only workStatus 10 as free and others as busy', () => {
  assert.equal(isWashDeviceFree(10), true)
  assert.equal(isWashDeviceFree(1), false)
  assert.equal(isWashDeviceFree(20), false)
  assert.equal(isWashDeviceFree(0), false)
  assert.equal(isWashDeviceFree(-1), false)
})

test('washOrderStatusText labels 4 as 已取消, unknown as 订单 N, and status 1/4 are expired/closed', () => {
  assert.equal(washOrderStatusText(0), '待支付')
  assert.equal(washOrderStatusText(1), '已超时')
  assert.equal(washOrderStatusText(2), '已支付')
  assert.equal(washOrderStatusText(3), '已完成')
  assert.equal(washOrderStatusText(4), '已取消')
  assert.equal(washOrderStatusText(-1), '订单 -1')
  assert.equal(isWashExpiredStatus(1), true)
  assert.equal(isWashExpiredStatus(4), true)
  assert.equal(isWashExpiredStatus(0), false)
  assert.equal(isWashExpiredStatus(2), false)
})

test('parseWashDeviceInput preserves NQT plus signs and parses manual device IDs', () => {
  assert.deepEqual(parseWashDeviceInput('12345'), { kind: 'device', deviceId: 12345 })
  assert.deepEqual(
    parseWashDeviceInput('https://scan.qiekj.com/?NQT=ab+c%2Bd==&foo=1', false),
    { kind: 'scan', token: 'ab+c+d==' },
  )
  assert.deepEqual(parseWashDeviceInput('raw+token', false), { kind: 'scan', token: 'raw+token' })
  assert.equal(parseWashDeviceInput('https://x.test/?NQT=a&NQT=b', false), null)
})

test('washInspect parses categoryCode, timeTiers, portAvailable and isAddon', async () => {
  installMemoryStorage()
  const origFetch = globalThis.fetch
  setWashSession({ token: 'wtok', phone: '13800138000' })
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.endsWith('/goods/normal/details')) {
      return mockJsonResponse({ code: 0, data: { goodsId: 88, name: '2号烘干机', orgName: '东苑一楼', categoryCode: '2', orgId: 6601, soldState: 1 } })
    }
    if (u.endsWith('/goods/normal/skus')) {
      return mockJsonResponse({
        code: 0,
        data: [
          {
            skuId: 101, name: '2号出风口', price: '0.2', unit: '元/分钟', feature: '柔烘', stockState: null, attach: 1,
            extAttr: JSON.stringify({ perPrice: [{ time: 20, price: '4', status: true }, { time: 50, price: '8.5', status: 0 }, { time: 35, price: '6', status: 'true' }] }),
          },
          { skuId: 102, name: '标准洗', price: '3', unit: '次', feature: '日常', stockState: 1 },
          { skuId: 103, name: '洗衣液加购', price: '1', unit: '份', feature: '清洁', stockState: 1 },
          { skuId: 104, name: '1号出风口', price: '0.2', unit: '元/分钟', stockState: 1, scanAvailable: false, extAttr: { perPrice: [{ time: 30, price: '5' }] } },
        ],
      })
    }
    if (u.endsWith('/goods/attachList/v3')) {
      return mockJsonResponse({
        code: 0,
        data: [
          { goodsId: '9001', skuId: '9101', name: '消毒液', price: '1.5', description: '1份', copies: 1 },
          { goodsId: '9001', skuId: '9102', name: '消毒液', price: '2.5', description: '2份', copies: 2 },
        ],
      })
    }
    throw new Error('unexpected ' + u)
  }
  try {
    const res = await handleDirectServiceApi('/api/wash/inspect', { input: '88' })
    assert.equal(res.ok, true)
    assert.equal(res.detail.categoryCode, '02')
    assert.equal(res.detail.orgId, '6601')
    assert.equal(res.skus.length, 4)
    assert.equal(res.addons.length, 2)
    assert.deepEqual(res.addons.map(a => a.copyCount), [1, 2])
    const dry = res.skus[0]
    assert.equal(dry.portAvailable, true)
    assert.equal(dry.isAddon, false)
    assert.equal(dry.attach, 1)
    assert.deepEqual(dry.timeTiers, [
      { minutes: 50, price: '8.5', enabled: false },
      { minutes: 35, price: '6', enabled: true },
      { minutes: 20, price: '4', enabled: true },
    ])
    assert.equal(res.skus[1].isAddon, false)
    assert.equal(res.skus[1].portAvailable, true)
    assert.deepEqual(res.skus[1].timeTiers, [])
    assert.equal(res.skus[2].isAddon, true)
    assert.equal(res.skus[3].portAvailable, false)
  } finally {
    globalThis.fetch = origFetch
    delete globalThis.localStorage
  }
})

test('wash order payload: timed uses minutes and empty promotions; untimed uses fresh org promotion; invalid minutes rejected', async () => {
  installMemoryStorage()
  const origFetch = globalThis.fetch
  setWashSession({ token: 'wtok', phone: '13800138000' })
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    const params = new URLSearchParams(String(init.body || ''))
    calls.push({ url: u, params })
    if (u.endsWith('/trade/create')) return mockJsonResponse({ code: 0, data: { orderId: 'NO123' } })
    if (u.endsWith('/pay/unify/prePay')) return mockJsonResponse({ code: 0, data: { prepayParam: 'pay-param-1' } })
    if (u.endsWith('/goods/normal/details')) {
      const gid = Number(params.get('goodsId'))
      return mockJsonResponse({
        code: 0,
        data: gid === 88
          ? { goodsId: 88, name: '2号烘干机', orgName: '东苑一楼', categoryCode: '02', orgId: '6601', soldState: 1 }
          : { goodsId: 55, name: '滚筒洗衣机', orgName: '东苑一楼', categoryCode: '00', orgId: '6601', soldState: 1 },
      })
    }
    if (u.endsWith('/goods/normal/skus')) {
      const gid = Number(params.get('goodsId'))
      if (gid === 88) {
        return mockJsonResponse({
          code: 0,
          data: [{
            skuId: 101, name: '2号出风口', price: '0.2', unit: '元/分钟', stockState: 1, attach: 1,
            extAttr: JSON.stringify({ perPrice: [{ time: 30, price: '6', status: true }, { time: 50, price: '8', status: true }] }),
          }],
        })
      }
      return mockJsonResponse({
        code: 0,
        data: [{ skuId: 7, name: '标准洗', price: '3', attach: 1, stockState: 1 }],
      })
    }
    if (u.endsWith('/goods/attachList/v3')) {
      return mockJsonResponse({
        code: 0,
        data: [{ goodsId: '9001', skuId: '9102', name: '消毒液', price: '2.5', description: '2份' }],
      })
    }
    throw new Error('unexpected ' + u)
  }
  const clearJournal = () => {
    localStorage.removeItem('nishi.wash.pendingTrade.v1')
    localStorage.removeItem('nishi.wash.pendingTrade.v1.' + fnvHex('13800138000'))
  }
  try {
    const timed = await handleDirectServiceApi('/api/wash/order', {
      goodsId: 88, skuId: 101, minutes: 30, categoryCode: '02', orgId: '6601',
    })
    assert.equal(timed.orderNo, 'NO123')
    assert.equal(timed.prepayParam, 'pay-param-1')
    const trade1 = calls.find(c => c.url.endsWith('/trade/create'))
    assert.equal(trade1.params.get('promotions'), '[]')
    assert.deepEqual(JSON.parse(trade1.params.get('items')), [{
      goodsId: '88', skuId: '101', amount: '30', num: '30', soldType: '1',
    }])
    const prepay1 = calls.find(c => c.url.endsWith('/pay/unify/prePay'))
    assert.equal(prepay1.params.get('payType'), '13')
    assert.ok(getPendingWashTrade().record, 'journal persisted after trade creation')

    clearJournal()
    calls.length = 0
    // Spoofed body.orgId '9999' must lose to fresh detail orgId '6601'
    await handleDirectServiceApi('/api/wash/order', { goodsId: 55, skuId: 7, orgId: '9999' })
    const trade2 = calls.find(c => c.url.endsWith('/trade/create'))
    assert.deepEqual(JSON.parse(trade2.params.get('promotions')), [{
      assetId: '0', oldPromotionId: '3482', orgId: '6601', promotionId: '0', promotionType: '4',
    }])
    assert.deepEqual(JSON.parse(trade2.params.get('items')), [{
      goodsId: '55', skuId: '7', amount: '1', num: '1', soldType: '1',
    }])

    clearJournal()
    calls.length = 0
    await handleDirectServiceApi('/api/wash/order', {
      goodsId: 55, skuId: 7, orgId: '6601', officialAddonSkuIds: ['9102'],
    })
    const tradeAddons = calls.find(c => c.url.endsWith('/trade/create'))
    assert.deepEqual(JSON.parse(tradeAddons.params.get('items')), [
      { goodsId: '55', skuId: '7', amount: '1', num: '1', soldType: '1' },
      { goodsId: '9001', skuId: '9102', amount: '2', num: '1', soldType: '1' },
    ])

    clearJournal()
    calls.length = 0
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 101, categoryCode: '03', orgId: '6601' }),
      /请选择时长/,
    )
    assert.equal(calls.filter(c => c.url.endsWith('/trade/create')).length, 0, 'must not create trade when timed duration missing')
    assert.equal(getPendingWashTrade().record, null, 'no journal reserved for invalid duration')
  } finally {
    globalThis.fetch = origFetch
    delete globalThis.localStorage
  }
})

test('wash 401 and code 2 clear local wash token and throw status 401; pocket 401 clears pocket session', async () => {
  installMemoryStorage()
  const origFetch = globalThis.fetch
  try {
    setWashSession({ token: 'expired-token', phone: '13800138000' })
    globalThis.fetch = mockWashBatch(() => mockJsonResponse({ msg: 'Unauthorized' }, 401))
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/inspect', { input: '88' }),
      err => {
        assert.equal(err.status, 401)
        assert.match(err.message, /已失效/)
        return true
      },
    )
    assert.equal(getWashSession(), null)

    setWashSession({ token: 'code2-token', phone: '13800138000' })
    globalThis.fetch = mockWashBatch(() => mockJsonResponse({ code: 2, msg: 'token invalid' }, 200))
    await assert.rejects(() => handleDirectServiceApi('/api/wash/home', {}), /已失效/)
    assert.equal(getWashSession(), null)

    setPocketLocal({
      session: { lutToken: 'lut', goId: '204', uid: '99', userName: 'u', realname: '', schoolGoId: '204', schoolName: '' },
      studentId: '20240001', pendingChallenge: null,
    })
    globalThis.fetch = async () => mockJsonResponse({ code: 401, message: 'Please Login' }, 200)
    await assert.rejects(
      () => handleDirectServiceApi('/api/pocket/overview', { kind: '校园活动' }),
      err => {
        assert.equal(err.status, 401)
        assert.match(err.message, /已过期/)
        return true
      },
    )
    assert.equal(getPocketLocal(), null)
  } finally {
    globalThis.fetch = origFetch
    delete globalThis.localStorage
  }
})

// ---------------- JSDOM UI tests ----------------

const uiBundle = buildSync({
  absWorkingDir: pwaDir,
  stdin: {
    contents: `
      import { render } from 'preact'
      import { WashPage } from './src/views/WashPage.tsx'
      window.__washHarness = {
        mount(el, props) { render(<WashPage {...props} />, el) },
        update(el, props) { render(<WashPage {...props} />, el) },
        unmount(el) { render(null, el) },
      }
    `,
    resolveDir: pwaDir,
    loader: 'tsx',
  },
  bundle: true, write: false, outdir: 'node_modules/.cache/wash-craft-test', platform: 'browser', format: 'iife',
  jsx: 'automatic', jsxImportSource: 'preact',
  loader: { '.css': 'empty' },
  define: { 'import.meta.env.PROD': 'false' },
}).outputFiles.find(f => f.path.endsWith('.js')).text

const emptyAccounts = () => ({
  teaching: { connected: false }, xuexitong: { connected: false }, water: { connected: false },
  wash: { connected: false }, pocket: { connected: false },
})

const sampleHome = () => ({
  user: { id: '7', phone: '13800138000', balance: '9.80' },
  devices: [
    { goodsId: 101, goodsName: '东1洗衣机', orgName: '东区一楼', workStatus: 10 },
    { goodsId: 102, goodsName: '东2洗衣机', orgName: '东区一楼', workStatus: 20 },
    { goodsId: 103, goodsName: '东3洗衣机', orgName: '东区二楼', workStatus: 20 },
  ],
  orders: [],
})

const sampleSkus = [
  {
    skuId: 201, name: '标准洗', price: '3.00', unit: '次', feature: '深层洁净', stockState: 1,
    portAvailable: true, timeTiers: [], isAddon: false, attach: 0,
  },
  {
    skuId: 202, name: '2号烘干口', price: '0.2', unit: '元/分钟', feature: '柔烘', stockState: 1,
    portAvailable: true, isAddon: false, attach: 1,
    extAttr: JSON.stringify({
      perPrice: [
        { time: 60, price: '12', status: true },
        { time: 40, price: '8', status: true },
        { time: 20, price: '4', status: true },
      ],
    }),
  },
  {
    skuId: 203, name: '消毒液', price: '1.5', unit: '份', feature: '除菌', stockState: 1,
    portAvailable: true, timeTiers: [], isAddon: true, attach: 0,
  },
]

async function mountWashUi(t, {
  connected = true,
  home = sampleHome(),
  skus = sampleSkus,
  detail = { goodsId: 101, name: '滚筒洗衣机', orgName: '东区一楼', soldState: 1, categoryCode: '02', orgId: '6601' },
  officialAddons = [
    { goodsId: '9001', skuId: '9101', name: '消毒液', price: '1.5', description: '1份', copies: 1 },
    { goodsId: '9001', skuId: '9102', name: '消毒液', price: '2.5', description: '2份', copies: 2 },
    { goodsId: '9002', skuId: '9201', name: '洗衣液', price: '2', description: '1份', copies: 1 },
  ],
  upstreamOverrides = {},
  preSeed = null,
} = {}) {
  const errors = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', err => errors.push(err.cause || err))
  vc.on('error', (...args) => errors.push(new Error(args.join(' '))))
  const { window: w } = new JSDOM('<div id="app"></div>', {
    url: 'https://pwa.test/', pretendToBeVisual: true, runScripts: 'outside-only', virtualConsole: vc,
  })
  t.after(() => {
    try { w.__washHarness.unmount(w.document.getElementById('app')) } catch { /* ignore */ }
    w.close()
    assert.deepEqual(errors.map(e => e.stack || String(e)), [])
  })
  w.scrollTo = w.HTMLElement.prototype.scrollTo = () => {}
  w.Element.prototype.scrollTo = () => {}
  w.matchMedia = query => ({ matches: String(query).includes('prefers-reduced-motion'), addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  w.TextEncoder = TextEncoder
  w.TextDecoder = TextDecoder
  w.Response = Response
  w.Request = Request
  w.Headers = Headers
  w.AbortController = AbortController
  w.AbortSignal = AbortSignal
  if (!w.crypto?.subtle) {
    Object.defineProperty(w, 'crypto', { value: crypto.webcrypto, configurable: true })
  }
  w.localStorage.setItem('nishi.wash.direct.v1', JSON.stringify({ token: 'ui-wash-token', phone: '13800138000' }))
  if (preSeed) preSeed(w.localStorage)

  const requests = []
  w.fetch = async (url, init = {}) => {
    const u = String(url)
    const rawBody = typeof init.body === 'string' ? init.body : ''
    const isForm = u.startsWith('https://userapi.qiekj.com/')
    const body = isForm ? Object.fromEntries(new URLSearchParams(rawBody)) : (rawBody ? JSON.parse(rawBody) : {})
    const path = isForm ? u.slice('https://userapi.qiekj.com'.length) : u
    requests.push({ url: u, path, body })

    if (upstreamOverrides[path]) {
      const out = await upstreamOverrides[path](body, requests)
      if (out) return out
    }
    if (u.startsWith('https://userapi.qiekj.com')) {
      if (path === '/user/info') return mockJsonResponse({ code: 0, data: sampleHome().user })
      if (path === '/goods/latestUsed') return mockJsonResponse({ code: 0, data: sampleHome().devices })
      if (path === '/order/list') return mockJsonResponse({ code: 0, data: { items: (home?.orders || []) } })
      if (path === '/goods/normal/details') return mockJsonResponse({ code: 0, data: detail })
      if (path === '/goods/normal/skus') return mockJsonResponse({ code: 0, data: skus })
      if (path === '/goods/attachList/v3') return mockJsonResponse({ code: 0, data: officialAddons })
      if (path === '/order/cancel') return mockJsonResponse({ code: 0, data: {} })
      if (path === '/order/detail') return mockJsonResponse({ code: -1, msg: '订单不存在' })
      if (path === '/trade/create') return mockJsonResponse({ code: 0, data: { orderId: 'ORD9001', tradeNo: 'ORD9001' } })
      if (path === '/pay/unify/prePay') return mockJsonResponse({ code: 0, data: { prepayParam: 'app_id=2024&method=alipay.trade.app.pay&sign=abc' } })
      if (path === '/common/sms/sendCode') return mockJsonResponse({ code: 0, data: {} })
      if (path === '/user/reg') return mockJsonResponse({ code: 0, data: { token: 'new-wash-token' } })
      throw new Error('Unexpected upstream wash request: ' + u)
    }
    if (path.startsWith('/api/wash/')) {
      throw new Error('Unexpected non-direct /api/wash request in fake fetch: ' + path)
    }
    throw new Error('Unexpected network request: ' + u)
  }

  w.eval(uiBundle)
  const root = w.document.getElementById('app')
  let currentProps = null
  const callbacks = {
    homes: [], accounts: [], stars: [], toasts: [], scans: [],
  }
  const buildProps = (over = {}) => ({
    state: { starredWash: [103] },
    accounts: connected
      ? { ...emptyAccounts(), wash: { connected: true, phone: '13800138000' } }
      : emptyAccounts(),
    washHome: home,
    onWashHomeChange: d => { callbacks.homes.push(d); currentProps = { ...currentProps, washHome: d }; renderCurrent() },
    onAccountsChange: a => { callbacks.accounts.push(a); currentProps = { ...currentProps, accounts: a }; renderCurrent() },
    onToggleStar: id => callbacks.stars.push(id),
    onOpenScanner: cb => callbacks.scans.push(cb),
    onBack: () => {},
    onToast: (m, err) => callbacks.toasts.push({ m, err }),
    ...over,
  })
  const renderCurrent = () => w.__washHarness.update(root, currentProps)
  currentProps = buildProps()
  w.__washHarness.mount(root, currentProps)

  const $ = sel => w.document.querySelector(sel)
  const $$ = sel => [...w.document.querySelectorAll(sel)]
  const buttons = () => $$('button')
  const findBtn = text => buttons().find(b => b.textContent.includes(text)) || buttons().find(b => b.getAttribute('aria-label') === text)
  const waitFor = async (fn, label) => {
    for (let i = 0; i < 200; i++) {
      if (errors.length) throw errors[0]
      const v = fn()
      if (v) return v
      await delay(10)
    }
    assert.fail('Timed out waiting for ' + label)
  }
  const click = async target => {
    const el = await waitFor(() => {
      const b = typeof target === 'function' ? target() : (typeof target === 'string' ? findBtn(target) : target)
      return b && !b.disabled ? b : null
    }, String(target))
    el.click()
    await delay(15)
  }
  const fill = async (selector, value) => {
    const el = await waitFor(() => $(selector), selector)
    el.value = value
    el.dispatchEvent(new w.Event('input', { bubbles: true }))
    await delay(10)
  }
  const orderCalls = () => requests.filter(r => r.path === '/trade/create' || r.path === '/api/wash/order')

  const remount = () => {
    w.__washHarness.unmount(root)
    currentProps = buildProps()
    w.__washHarness.mount(root, currentProps)
  }
  return {
    w, root, $, $$, findBtn, buttons, waitFor, click, fill, requests, orderCalls, callbacks, remount,
    update: over => { currentProps = buildProps(over); renderCurrent() },
  }
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const fnvHex = (seed) => {
  let h = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

test('WashPage unauthenticated renders tonal login card without segmented or status bar and supports SMS + login', async t => {
  const ui = await mountWashUi(t, { connected: false })
  assert.ok(ui.$('.wash-page'))
  assert.ok(ui.$('.wash-login-card'))
  assert.equal(ui.$('.seg-track'), null)
  assert.equal(ui.$('.status-bar'), null)
  assert.ok(ui.$('input[autocomplete="one-time-code"]'))

  await ui.fill('input[type="tel"]', '13800138000')
  await ui.click('获取验证码')
  await ui.waitFor(() => ui.requests.some(r => r.path === '/common/sms/sendCode'), 'sms request')

  await ui.fill('input[autocomplete="one-time-code"]', '654321')
  await ui.click('登录校园洗衣')
  await ui.waitFor(() => ui.callbacks.accounts.length > 0, 'login accounts callback')
  assert.equal(ui.callbacks.accounts.at(-1).wash.connected, true)
  assert.ok(ui.requests.some(r => r.path === '/user/reg'))
})

test('WashPage counts workStatus 10 only as free, lists SKUs without auto-ordering and confirms timed order once', async t => {
  const ui = await mountWashUi(t)
  await ui.waitFor(() => ui.$('.wash-hero-num')?.textContent === '1', 'freeCount 1 from workStatus 10 only')
  assert.match(ui.$('.wash-hero-sub').textContent, /常用 3 台设备/)
  assert.equal(ui.findBtn('空机与扫码') !== undefined, true)
  assert.equal(ui.findBtn('历史订单') !== undefined, true)
  assert.equal(ui.findBtn('退出') !== undefined, true)

  const freeLabels = ui.$$('.wash-device-status.free')
  assert.equal(freeLabels.length, 1)
  assert.ok(freeLabels.every(el => el.textContent.includes('空闲')))
  const busyLabels = ui.$$('.wash-device-status.busy')
  assert.equal(busyLabels.length, 2)
  assert.ok(busyLabels.every(el => el.textContent === '使用中'))
  assert.equal(ui.$$('button[aria-label="置顶常用"]').length, 3)

  // Click a device row to open inspect bottom sheet
  const deviceBtn = ui.$$('.wash-device-main').find(b => b.textContent.includes('东1洗衣机'))
  await ui.click(deviceBtn)
  await ui.waitFor(() => ui.$('.wash-sku-option'), 'SKU options rendered in BottomSheet')

  const options = ui.$$('.wash-sku-option')
  // Addon 消毒液 must not appear as main mode option
  assert.equal(options.length, 2)
  assert.ok(!ui.$('.wash-sku-list').textContent.includes('消毒液'))
  // Timed SKU shows starting tier price (¥4 起) rather than misleading 0.2 per minute
  const timedOption = options.find(b => b.textContent.includes('2号烘干口'))
  assert.match(timedOption.textContent, /¥4 起/)
  assert.ok(!timedOption.textContent.includes('0.2 起'))

  // Clicking SKU option must NOT create an order
  await ui.click(timedOption)
  assert.equal(ui.orderCalls().length, 0, 'selecting SKU must not call trade/create')
  assert.equal(timedOption.getAttribute('aria-pressed'), 'true')

  // Duration chips appear with NO default tier selected (Android parity: selectedMinutes = null)
  const chips = ui.$$('.wash-tier-chip')
  assert.equal(chips.length, 3)
  assert.equal(ui.findBtn('确认下单').disabled, true, 'confirm disabled until duration chosen')
  assert.equal(ui.$('.wash-footer-price').textContent, '--')
  assert.match(ui.$('.wash-footer-label').textContent, /请选择时长/)
  assert.ok(ui.$$('.wash-tier-chip').every(c => c.getAttribute('aria-pressed') !== 'true'))
  await ui.click(chips.find(c => c.textContent.includes('40')))
  assert.equal(ui.findBtn('确认下单').disabled, false)
  assert.equal(chips.find(c => c.textContent.includes('40')).getAttribute('aria-pressed'), 'true')
  assert.equal(ui.orderCalls().length, 0, 'selecting duration must not call trade/create')

  await ui.click('确认下单')
  await ui.waitFor(() => ui.$('.wash-pay-summary'), 'payment confirmation view after order creation')

  assert.equal(ui.orderCalls().length, 1, 'exactly one order create request')
  const tradeReq = ui.requests.find(r => r.path === '/trade/create')
  assert.deepEqual(JSON.parse(tradeReq.body.items), [{
    goodsId: '101', skuId: '202', amount: '40', num: '40', soldType: '1',
  }])
  assert.equal(tradeReq.body.promotions, '[]')

  // Payment view: no SuccessContent 完成 button, primary is Alipay, refresh is soft
  assert.equal(ui.buttons().find(b => b.textContent.trim() === '完成'), undefined)
  const primaryBtns = ui.$$('.sheet-panel .btn.primary')
  assert.equal(primaryBtns.length, 1)
  assert.match(primaryBtns[0].textContent, /支付宝/)
  const refreshBtn = ui.findBtn('我已完成付款 · 刷新订单状态')
  assert.ok(refreshBtn)
  assert.ok(refreshBtn.classList.contains('soft'))
  assert.ok(ui.findBtn('复制订单号').classList.contains('soft'))
  assert.ok(!ui.callbacks.toasts.some(t => t.err), 'no unexpected error toasts: ' + JSON.stringify(ui.callbacks.toasts))
})

test('WashPage untimed order sends no minutes and resets to login card on wash session expiry', async t => {
  let expired = false
  const ui = await mountWashUi(t, {
    detail: { goodsId: 101, name: '滚筒洗衣机', orgName: '东区一楼', soldState: 1, categoryCode: '00', orgId: '6601' },
    upstreamOverrides: {
      '/user/info': async () => {
        if (expired) return mockJsonResponse({ code: 2, msg: 'token expired' }, 200)
        return null
      },
    },
  })
  await ui.waitFor(() => ui.$('.wash-hero-num'), 'hero mounted')
  await ui.click(ui.$$('.wash-device-main')[0])
  await ui.waitFor(() => ui.$$('.wash-sku-option').length >= 2, 'SKU list for untimed device')
  const normalSku = ui.$$('.wash-sku-option').find(b => b.textContent.includes('标准洗'))
  await ui.click(normalSku)
  assert.equal(ui.orderCalls().length, 0)
  await ui.click('确认下单')
  await ui.waitFor(() => ui.$('.wash-pay-summary'), 'order done view')
  const tradeReq = ui.requests.find(r => r.path === '/trade/create')
  const item = JSON.parse(tradeReq.body.items)[0]
  assert.equal(item.amount, '1')
  assert.equal(item.num, '1')
  const promo = JSON.parse(tradeReq.body.promotions)
  assert.equal(promo[0].orgId, '6601')

  // Trigger session expiry via 刷新状态 after closing sheet; intercept order/list too? /user/info throws code 2 -> refreshHome catch
  await ui.click(() => ui.$('.sheet-head button[aria-label="关闭"]'))
  await ui.waitFor(() => !ui.$('.sheet-panel'), 'sheet closed')
  expired = true
  await ui.click('刷新状态')
  await ui.waitFor(() => ui.$('.wash-login-card'), 'login card shown after session expiry')
  assert.equal(ui.callbacks.accounts.at(-1).wash.connected, false)
  assert.equal(ui.callbacks.homes.at(-1), null)
})

test('WashPage official addons default unchecked, stepper updates price and items, Alipay link uses url= bridge', async t => {
  const ui = await mountWashUi(t, {
    detail: { goodsId: 101, name: '滚筒洗衣机', orgName: '东区一楼', soldState: 1, categoryCode: '00', orgId: '6601' },
  })
  await ui.waitFor(() => ui.$('.wash-hero-num'), 'hero mounted')
  await ui.click(ui.$$('.wash-device-main')[0])
  await ui.waitFor(() => ui.$$('.wash-sku-option').length >= 2, 'SKU options rendered')

  const normalSku = ui.$$('.wash-sku-option').find(b => b.textContent.includes('标准洗'))
  await ui.click(normalSku)

  // Official addon cards from attachList/v3 render, default unchecked
  const cards = () => ui.$$('.wash-addon-card')
  await ui.waitFor(() => cards().length === 2, '消毒液 and 洗衣液 addon cards')
  const checkboxes = () => ui.$$('[role="checkbox"]')
  assert.ok(checkboxes().every(c => c.getAttribute('aria-checked') === 'false'), 'addons must never be pre-checked')
  assert.equal(ui.$('.wash-footer-price').textContent, '¥3')

  // Select 消毒液 (second group by name sort: 洗衣液 first, 消毒液 second) and step up to 2份
  await ui.click(ui.$('[role="checkbox"][aria-label="消毒液"]'))
  assert.equal(ui.$('.wash-footer-price').textContent, '¥4.5')
  await ui.click('增加消毒液份数')
  assert.equal(ui.$('.wash-footer-price').textContent, '¥5.5')
  assert.match(ui.$('.wash-addon-count').textContent, /2 份/)

  // Select 洗衣液 too
  await ui.click(ui.$('[role="checkbox"][aria-label="洗衣液"]'))
  assert.equal(ui.$('.wash-footer-price').textContent, '¥7.5')
  assert.equal(ui.orderCalls().length, 0, 'selecting addons must not create orders')

  await ui.click('确认下单')
  await ui.waitFor(() => ui.$('.wash-pay-summary'), 'order done view')
  assert.equal(ui.orderCalls().length, 1)
  const tradeReq = ui.requests.find(r => r.path === '/trade/create')
  assert.deepEqual(JSON.parse(tradeReq.body.items), [
    { goodsId: '101', skuId: '201', amount: '1', num: '1', soldType: '1' },
    { goodsId: '9001', skuId: '9102', amount: '2', num: '1', soldType: '1' },
    { goodsId: '9002', skuId: '9201', amount: '1', num: '1', soldType: '1' },
  ])
  const primaryLink = ui.$('.sheet-panel a.btn.primary')
  assert.ok(primaryLink)
  assert.match(primaryLink.textContent, /支付宝/)
  const href = primaryLink.getAttribute('href')
  assert.match(href, /^alipays:\/\/platformapi\/startapp\?appId=20000067&startMultApp=YES&url=/)
  const decoded = new URL(decodeURIComponent(href.split('&url=')[1]))
  assert.equal(decoded.pathname, '/alipay-cashier.html')
  const orderStr = new URLSearchParams(decoded.hash.slice(1)).get('orderStr')
  assert.equal(orderStr, 'app_id=2024&method=alipay.trade.app.pay&sign=abc')
  assert.ok(ui.findBtn('我已完成付款 · 刷新订单状态'))
  assert.ok(ui.findBtn('复制订单号'))
})

test('WashPage timed SKU notes addons not applicable and sends no addon items', async t => {
  const ui = await mountWashUi(t)
  await ui.waitFor(() => ui.$('.wash-hero-num'), 'hero mounted')
  await ui.click(ui.$$('.wash-device-main')[0])
  await ui.waitFor(() => ui.$$('.wash-sku-option').length >= 2, 'SKU options rendered')
  await ui.click(ui.$$('.wash-sku-option').find(b => b.textContent.includes('2号烘干口')))
  assert.ok(ui.$('.wash-addons-note'))
  assert.equal(ui.$$('[role="checkbox"]').length, 0)
  assert.equal(ui.findBtn('确认下单').disabled, true, 'no silent 60-min default charge')
  assert.equal(ui.orderCalls().length, 0)
  await ui.click(ui.$$('.wash-tier-chip').find(c => c.textContent.includes('20 分钟')))
  await ui.click('确认下单')
  await ui.waitFor(() => ui.$('.wash-pay-summary'), 'order done view')
  const tradeReq = ui.requests.find(r => r.path === '/trade/create')
  assert.deepEqual(JSON.parse(tradeReq.body.items), [{
    goodsId: '101', skuId: '202', amount: '20', num: '20', soldType: '1',
  }])
})

test('WashPage preserves chosen tier across ports only when enabled on target SKU', async t => {
  const twoTimedSkus = [
    {
      skuId: 201, name: '1号烘干口', price: '0.2', unit: '元/分钟', stockState: 1,
      extAttr: JSON.stringify({ perPrice: [{ time: 60, price: '12', status: true }, { time: 20, price: '4', status: true }] }),
    },
    {
      skuId: 202, name: '2号烘干口', price: '0.2', unit: '元/分钟', stockState: 1,
      extAttr: JSON.stringify({ perPrice: [{ time: 60, price: '12', status: true }, { time: 40, price: '8', status: true }] }),
    },
    {
      skuId: 205, name: '3号烘干口', price: '0.2', unit: '元/分钟', stockState: 1,
      extAttr: JSON.stringify({ perPrice: [{ time: 60, price: '12', status: true }, { time: 20, price: '4', status: true }] }),
    },
  ]
  const ui = await mountWashUi(t, { detail: { goodsId: 101, name: '烘干机', categoryCode: '02', orgId: '6601', soldState: 1 }, skus: twoTimedSkus })
  await ui.waitFor(() => ui.$$('.wash-device-main').length >= 1, 'devices')
  await ui.click(ui.$$('.wash-device-main')[0])
  await ui.waitFor(() => ui.$$('.wash-sku-option').length === 3, '3 timed ports')

  const opts = () => ui.$$('.wash-sku-option')
  await ui.click(opts()[0])
  await ui.click(ui.$$('.wash-tier-chip').find(c => c.textContent.includes('20 分钟')))
  assert.equal(ui.findBtn('确认下单').disabled, false)

  // Port 2 has no 20-min tier -> resets to null (not 60!)
  await ui.click(opts()[1])
  assert.equal(ui.findBtn('确认下单').disabled, true)
  assert.ok(ui.$$('.wash-tier-chip').every(c => c.getAttribute('aria-pressed') !== 'true'))

  // Choose 20 on port 3 (enabled 20) via selecting 20 then back to port 1 with enabled 20 preserves 20
  await ui.click(opts()[2])
  await ui.click(ui.$$('.wash-tier-chip').find(c => c.textContent.includes('20 分钟')))
  await ui.click(opts()[0])
  assert.equal(ui.findBtn('确认下单').disabled, false)
  assert.equal(ui.$$('.wash-tier-chip').find(c => c.textContent.includes('20 分钟')).getAttribute('aria-pressed'), 'true')
})

test('WashPage history unpaid orders support re-prepay and two-tap cancel', async t => {
  const home = sampleHome()
  home.orders = [{
    id: 'OID777', orderNo: 'NO777', orderStatus: 0, createTime: '2026-12-29 12:00',
    payPrice: '3.5', machineName: '东1洗衣机', machineFunctionName: '标准洗',
  }]
  let cancelled = false
  const ui = await mountWashUi(t, {
    home,
    upstreamOverrides: {
      '/order/cancel': async () => {
        cancelled = true
        home.orders = [{ ...home.orders[0], orderStatus: 4 }]
        return null
      },
    },
  })
  await ui.waitFor(() => ui.$('.seg-track'), 'segmented tabs')
  await ui.click('历史订单')
  await ui.waitFor(() => ui.$('.wash-order-unpaid-actions'), 'unpaid order actions')
  assert.ok(ui.$('.wash-order-status.unpaid'))

  await ui.click('去支付')
  await ui.waitFor(() => ui.$('.wash-pay-summary'), 'prepay cashier view')
  assert.ok(ui.requests.some(r => r.path === '/pay/unify/prePay' && r.body.orderNo === 'NO777' && r.body.againFlag === '1'))
  assert.equal(ui.orderCalls().length, 0, 're-pay existing order must not create a new trade')

  await ui.click(() => ui.$('.sheet-head button[aria-label="关闭"]'))
  await ui.waitFor(() => !ui.$('.sheet-panel'), 'sheet closed')
  await ui.click('取消订单')
  assert.equal(cancelled, false, 'first tap only asks for confirmation')
  await ui.click('确认取消')
  await ui.waitFor(() => cancelled, 'cancel request sent')
  assert.ok(ui.requests.some(r => r.path === '/order/cancel' && r.body.orderId === 'OID777'))
  await ui.waitFor(() => ui.findBtn('确认取消') === undefined && ui.$('.wash-order-status')?.textContent === '已取消', 'history refreshed after cancel shows 已取消 (status 4)')
})

// ---------------- WASH-01: synchronous order lock, closeDisabled & inspect seq ----------------

async function openTimedDeviceAndSelect40(ui, { deviceText = '东1洗衣机' } = {}) {
  await ui.waitFor(() => ui.$$('.wash-device-main').length >= 1, 'devices rendered')
  await ui.click(ui.$$('.wash-device-main').find(b => b.textContent.includes(deviceText)) || ui.$$('.wash-device-main')[0])
  await ui.waitFor(() => ui.$$('.wash-sku-option').length >= 2, 'SKU options rendered')
  await ui.click(ui.$$('.wash-sku-option').find(b => b.textContent.includes('2号烘干口')))
  await ui.click(ui.$$('.wash-tier-chip').find(c => c.textContent.includes('40 分钟')))
  await ui.waitFor(() => ui.findBtn('确认下单') && !ui.findBtn('确认下单').disabled, 'confirm enabled after choosing 40')
}

test('WASH-01 same-tick double click fires /trade/create once, blocks sheet close while in flight, and still opens cashier', async t => {
  const gate = deferred()
  let createCalls = 0
  const ui = await mountWashUi(t, {
    upstreamOverrides: {
      '/trade/create': async () => {
        createCalls++
        await gate.promise
        return mockJsonResponse({ code: 0, data: { orderId: 'ORD9001', tradeNo: 'ORD9001' } })
      },
    },
  })
  await openTimedDeviceAndSelect40(ui)

  const btn = ui.findBtn('确认下单')
  btn.click()
  btn.click()
  btn.click()
  await delay(30)
  assert.equal(createCalls, 1, 'synchronous double/triple activation creates exactly one trade')
  assert.equal(ui.orderCalls().length, 1)

  // Sheet must not enter closing state via X button, Escape, or backdrop click
  const panel = ui.$('.sheet-panel')
  assert.ok(panel)
  const xBtn = ui.$('.sheet-head button[aria-label="关闭"]')
  assert.equal(xBtn.disabled, true, 'header close disabled during order creation')
  xBtn.click()
  ui.w.dispatchEvent(new ui.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  ui.$('.sheet-backdrop').dispatchEvent(new ui.w.MouseEvent('click', { bubbles: true }))
  await delay(20)
  assert.ok(ui.$('.sheet-panel'), 'sheet stays open during order creation')
  assert.ok(!ui.$('.sheet-panel').classList.contains('is-closing'), 'sheet not in is-closing state')
  assert.equal(ui.$('.sheet-panel').getAttribute('aria-hidden'), null)

  gate.resolve(true)
  await ui.waitFor(() => ui.$('.wash-pay-summary'), 'cashier view rendered')
  assert.equal(ui.requests.filter(r => r.path === '/pay/unify/prePay').length, 1)
  assert.equal(ui.orderCalls().length, 1)
})

test('WASH-01 out-of-order inspect responses never overwrite newer device sheet', async t => {
  const slowA = deferred()
  const ui = await mountWashUi(t, {
    upstreamOverrides: {
      '/goods/normal/details': async body => {
        const gid = Number(body.goodsId)
        if (gid === 101) {
          await slowA.promise
          return mockJsonResponse({ code: 0, data: { goodsId: 101, name: '慢速一号机', categoryCode: '00', orgId: '6601', soldState: 1 } })
        }
        return mockJsonResponse({ code: 0, data: { goodsId: gid, name: `${gid}号专用机`, categoryCode: '00', orgId: '6601', soldState: 1 } })
      },
    },
  })
  await ui.waitFor(() => ui.$$('.wash-device-main').length >= 2, 'devices rendered')
  // Device 101 (slow) then device 103 (fast)
  const devA = ui.$$('.wash-device-main').find(b => b.textContent.includes('东1洗衣机'))
  const devB = ui.$$('.wash-device-main').find(b => b.textContent.includes('东3洗衣机'))
  devA.click()
  await delay(5)
  devB.click()
  await ui.waitFor(() => ui.$('.wash-device-meta')?.textContent.includes('103号专用机'), 'device B sheet opened')
  slowA.resolve(true)
  await delay(40)
  assert.ok(ui.$('.sheet-panel'))
  assert.match(ui.$('.wash-device-meta').textContent, /103号专用机/)
  assert.ok(!ui.$('.wash-device-meta').textContent.includes('慢速一号机'))
  assert.equal(ui.$('.wash-footer-cta').disabled, true)
})

// ---------------- WASH-02: pending trade journal UI ----------------

test('WASH-02 prePay failure after create shows blocking pending banner with order number and 去支付 re-prepays without new trade', async t => {
  let failPrepay = true
  let unpaidRows = [{
    id: 'ORD9001', orderNo: 'ORD9001', orderStatus: 0, createTime: '2026-12-29 13:00',
    payPrice: '3', machineName: '东1洗衣机', machineFunctionName: '标准洗',
  }]
  const ui = await mountWashUi(t, {
    detail: { goodsId: 101, name: '滚筒洗衣机', orgName: '东区一楼', soldState: 1, categoryCode: '00', orgId: '6601' },
    upstreamOverrides: {
      '/trade/create': async () => {
        failPrepay = true
        unpaidRows = [unpaidRows[0]]
        return mockJsonResponse({ code: 0, data: { orderId: 'ORD9001', tradeNo: 'ORD9001' } })
      },
      '/pay/unify/prePay': async () => {
        if (failPrepay) {
          failPrepay = false
          return mockJsonResponse({ code: -1, msg: '渠道繁忙' })
        }
        return null
      },
      '/order/list': async () => mockJsonResponse({ code: 0, data: { items: unpaidRows } }),
    },
  })
  await ui.waitFor(() => ui.$('.wash-hero-num'), 'hero mounted')
  await ui.click(ui.$$('.wash-device-main')[0])
  await ui.waitFor(() => ui.$$('.wash-sku-option').length >= 1, 'SKU options')
  await ui.click(ui.$$('.wash-sku-option').find(b => b.textContent.includes('标准洗')))
  await ui.click('确认下单')

  await ui.waitFor(() => ui.$('.wash-pending-banner'), 'pending banner shown')
  assert.match(ui.$('.wash-pending-banner').textContent, /ORD9001/)
  assert.ok(ui.$('.wash-pending-banner .btn.primary') || ui.findBtn('去支付'))
  await ui.waitFor(() => !ui.$('.sheet-panel'), 'SKU sheet closed')
  assert.ok(ui.$('.seg-btn.active').textContent.includes('历史订单'))
  assert.equal(ui.orderCalls().length, 1)

  // New device creation is blocked while pending
  await ui.click('空机与扫码')
  await ui.click(ui.$$('.wash-device-main')[0])
  await delay(30)
  assert.equal(ui.$('.sheet-panel'), null, 'opening device blocked while paymentBlocked')
  assert.equal(ui.requests.filter(r => r.path === '/trade/create').length, 1)

  // Banner 去支付 opens cashier via prepay (againFlag=1) with no new trade
  await ui.click('历史订单')
  const bannerPay = [...ui.$('.wash-pending-banner').querySelectorAll('button')].find(b => b.textContent.includes('去支付'))
  await ui.click(bannerPay)
  await ui.waitFor(() => ui.$('.wash-pay-summary'), 'cashier opened from pending banner')
  assert.ok(ui.requests.some(r => r.path === '/pay/unify/prePay' && r.body.againFlag === '1' && r.body.payType === '13' && r.body.orderNo === 'ORD9001'))
  assert.equal(ui.requests.filter(r => r.path === '/trade/create').length, 1)

  // Close cashier and mark order paid -> refresh/reconcile releases journal
  unpaidRows = [{ ...unpaidRows[0], orderStatus: 2 }]
  await ui.click(() => ui.$('.sheet-head button[aria-label="关闭"]'))
  await ui.waitFor(() => !ui.$('.sheet-panel'), 'cashier closed')
  const refreshBtn = [...ui.$('.wash-pending-banner').querySelectorAll('button')].find(b => b.textContent.includes('刷新核对'))
  await ui.click(refreshBtn)
  await ui.waitFor(() => !ui.$('.wash-pending-banner'), 'journal released once order status is 2')
  assert.ok(ui.callbacks.toasts.some(x => x.m.includes('订单状态已核对')))
})

test('WASH-02 uncertain create failure + empty references allows explicit two-tap release only when no unpaid rows exist', async t => {
  let failCreate = true
  let upstreamOrders = []
  const ui = await mountWashUi(t, {
    detail: { goodsId: 101, name: '滚筒洗衣机', categoryCode: '00', orgId: '6601', soldState: 1 },
    upstreamOverrides: {
      '/trade/create': async () => {
        if (failCreate) {
          failCreate = false
          throw new TypeError('Failed to fetch')
        }
        return null
      },
      '/order/list': async () => mockJsonResponse({ code: 0, data: { items: upstreamOrders } }),
    },
  })
  await openTimedDeviceAndSelect40(ui)

  // Business failure (non-2128) creates a reserved journal with references=[] in wash-core
  await ui.click('确认下单')
  await ui.waitFor(() => ui.$('.wash-pending-banner'), 'pending banner appears after create network failure')
  assert.match(ui.$('.wash-pending-banner').textContent, /编号未返回/)
  assert.equal(ui.requests.filter(r => r.path === '/trade/create').length, 1)
  assert.ok(ui.orderCalls().length === 1)

  // Simulate another pending order appearing upstream: 已核对，未生成订单 must NOT be offered while orderStatus 0 exists
  upstreamOrders = [{ id: 'OTHER1', orderNo: 'OTHER1', orderStatus: 0, createTime: '2026-12-29 13:10', payPrice: '3', machineName: '其他机' }]
  await ui.click('刷新核对')
  await ui.waitFor(() => !ui.findBtn('已核对，未生成订单'), 'release button hidden when unpaid rows exist')
  assert.equal(ui.findBtn('已核对，未生成订单'), undefined)

  // Now no unpaid rows upstream -> release button appears and requires two taps
  upstreamOrders = []
  await ui.click('刷新核对')
  await ui.waitFor(() => ui.findBtn('已核对，未生成订单'), 'release button offered when no unpaid rows')
  await ui.click('已核对，未生成订单')
  assert.ok(ui.findBtn('确认未生成订单'), 'two-tap confirmation required')
  await ui.click('确认未生成订单')
  await ui.waitFor(() => !ui.$('.wash-pending-banner'), 'journal released and banner cleared')

  // Explicit retry after journal release now succeeds (proves orderBusyRef released in finally too)
  await ui.click('空机与扫码')
  await openTimedDeviceAndSelect40(ui)
  await ui.click('确认下单')
  await ui.waitFor(() => ui.$('.wash-pay-summary'), 'retry order succeeds')
  assert.equal(ui.requests.filter(r => r.path === '/trade/create').length, 2)
})

test('WASH-02 persisted journal restores blocking banner on remount (simulated reload)', async t => {
  const preSeed = ls => {
    ls.setItem('nishi.wash.pendingTrade.v1', JSON.stringify({
      id: 'rec-restore-1',
      phoneKey: fnvHex('13800138000'),
      device: '101',
      references: ['RESTORE99'],
      createdAt: Date.now(),
      stage: 'created',
    }))
  }
  const home = sampleHome()
  home.orders = [{
    id: 'RESTORE99', orderNo: 'RESTORE99', orderStatus: 0, createTime: '2026-12-29 12:40',
    payPrice: '4', machineName: '东1洗衣机', machineFunctionName: '标准洗',
  }]
  const ui = await mountWashUi(t, {
    home,
    preSeed,
    upstreamOverrides: {
      '/order/list': async () => mockJsonResponse({ code: 0, data: { items: home.orders } }),
    },
  })
  await ui.waitFor(() => ui.$('.wash-pending-banner'), 'pending banner restored from localStorage on mount')
  assert.match(ui.$('.wash-pending-banner').textContent, /RESTORE99/)
  assert.equal(ui.findBtn('已核对，未生成订单'), undefined, 'references present so no missing-order release')

  // Remount again on the same window/localStorage -> still restored
  ui.remount()
  await ui.waitFor(() => ui.$('.wash-pending-banner'), 'pending banner still present after remount')
  await ui.click(ui.$$('.wash-device-main')[0])
  await delay(30)
  assert.equal(ui.$('.sheet-panel'), null, 'cannot open new device while restored journal pending')
  assert.equal(ui.orderCalls().length, 0)

  // Legacy key should have been migrated to per-account key 'nishi.wash.pendingTrade.v1.' + phoneKey
  const accountKey = 'nishi.wash.pendingTrade.v1.' + fnvHex('13800138000')
  assert.equal(ui.w.localStorage.getItem('nishi.wash.pendingTrade.v1'), null, 'legacy global journal key removed after migration')
  assert.ok(ui.w.localStorage.getItem(accountKey)?.includes('rec-restore-1'), 'journal moved to per-account key')
})

// ---------------- wash-ui-v2: WASH-STATUS4 / WASH-UNREADABLE / WASH-PENDING-WRONG-ORDER / BottomSheet ----------------

test('WashPage legacy per-account migration on remount and cancel -> status 4 auto-releases journal via reconcile', async t => {
  const home = sampleHome()
  home.orders = [{
    id: 'OIDCANCEL', orderNo: 'NOCANCEL', orderStatus: 0, createTime: '2026-12-29 12:00',
    payPrice: '4', machineName: '东1洗衣机', machineFunctionName: '标准洗',
  }]
  let upstreamOrders = [...home.orders]
  const phoneKey = fnvHex('13800138000')
  const preSeed = ls => {
    ls.setItem('nishi.wash.pendingTrade.v1', JSON.stringify({
      id: 'rec-cancel-flow', phoneKey, device: '101', references: ['OIDCANCEL', 'NOCANCEL'],
      createdAt: Date.now(), stage: 'created',
    }))
  }
  const ui = await mountWashUi(t, {
    home,
    preSeed,
    upstreamOverrides: {
      '/order/list': async () => mockJsonResponse({ code: 0, data: { items: upstreamOrders } }),
      '/order/cancel': async () => {
        upstreamOrders = upstreamOrders.map(o => o.id === 'OIDCANCEL' ? { ...o, orderStatus: 4 } : o)
        home.orders = upstreamOrders
        return mockJsonResponse({ code: 0, data: {} })
      },
    },
  })
  await ui.waitFor(() => ui.$('.wash-pending-banner'), 'banner restored from legacy key')
  const accountKey = 'nishi.wash.pendingTrade.v1.' + phoneKey
  assert.ok(ui.w.localStorage.getItem(accountKey), 'legacy record migrated to per-account storage key')
  assert.equal(ui.w.localStorage.getItem('nishi.wash.pendingTrade.v1'), null, 'legacy key cleaned up')

  // Remount restores banner from per-account key
  ui.remount()
  await ui.waitFor(() => ui.$('.wash-pending-banner'), 'banner restored after remount from per-account key')
  assert.ok(ui.findBtn('去支付'))
  assert.ok(ui.findBtn('取消订单'))

  // Two-tap cancel from banner -> status 4 -> reconcile auto-releases journal and removes banner
  await ui.click('取消订单')
  assert.equal(ui.findBtn('确认取消') !== undefined, true, 'first cancel tap flips label to 确认取消')
  await ui.click('确认取消')
  await ui.waitFor(() => ui.requests.some(r => r.path === '/order/cancel' && r.body.orderId === 'OIDCANCEL'), 'cancel called with matched order id')
  await ui.waitFor(() => !ui.$('.wash-pending-banner'), 'journal auto-released after matched order becomes status 4')
  assert.equal(ui.w.localStorage.getItem(accountKey), null, 'per-account journal key cleared')
  assert.equal(ui.requests.filter(r => r.path === '/trade/create').length, 0, 'no new trade created during cancel flow')
})

test('WashPage matched status 1 (timeout) or status 4 (cancelled) auto-resolves and releases journal without pay/cancel', async t => {
  for (const status of [1, 4]) {
    const home = sampleHome()
    const rows = [{ id: 'O' + status, orderNo: 'NO' + status, orderStatus: status, createTime: '2026-12-29 12:00', payPrice: '3', machineName: '东1洗衣机' }]
    home.orders = rows
    const accountKey = 'nishi.wash.pendingTrade.v1.' + fnvHex('13800138000')
    const ui = await mountWashUi(t, {
      home,
      preSeed: ls => ls.setItem(accountKey, JSON.stringify({
        id: 'rec-s' + status, phoneKey: fnvHex('13800138000'), device: '101', references: ['O' + status], createdAt: Date.now(), stage: 'created',
      })),
      upstreamOverrides: {
        '/order/list': async () => mockJsonResponse({ code: 0, data: { items: rows } }),
      },
    })
    await ui.waitFor(() => ui.w.localStorage.getItem(accountKey) === null, `journal auto-released for terminal status ${status}`)
    await delay(30)
    const banner = ui.$('.wash-pending-banner')
    if (banner) {
      assert.ok(!banner.textContent.includes('去支付'), `no pay offered for status ${status}`)
      assert.ok(![...banner.querySelectorAll('button')].some(b => b.textContent.includes('取消订单')))
    }
    assert.equal(ui.requests.filter(r => r.path === '/pay/unify/prePay').length, 0)
    assert.equal(ui.requests.filter(r => r.path === '/order/cancel').length, 0)
  }
})

test('WashPage checkPaid on status 4 or status 1 closes cashier, switches to orders tab and toasts closed message', async t => {
  let closedStatus = 4
  const orderRow = { id: 'OIDPC', orderNo: 'NOPC', orderStatus: 0, createTime: '2026-12-29 12:00', payPrice: '3', machineName: '东1洗衣机', machineFunctionName: '标准洗' }
  const home = sampleHome()
  home.orders = [orderRow]
  const ui = await mountWashUi(t, {
    home,
    upstreamOverrides: {
      '/order/list': async () => mockJsonResponse({
        code: 0,
        data: { items: [{ ...orderRow, orderStatus: closedStatus }] },
      }),
      '/user/info': async () => mockJsonResponse({
        code: 0,
        data: { ...sampleHome().user },
      }),
      '/goods/latestUsed': async () => mockJsonResponse({
        code: 0,
        data: sampleHome().devices,
      }),
    },
  })
  await ui.waitFor(() => ui.$('.seg-track'), 'tabs ready')
  await ui.click('历史订单')
  await ui.waitFor(() => ui.$('.wash-order-unpaid-actions'), 'unpaid actions shown')
  await ui.click(ui.$('.wash-order-unpaid-actions .btn.primary'))
  await ui.waitFor(() => ui.$('.wash-pay-summary'), 'cashier opened')

  await ui.click('我已完成付款 · 刷新订单状态')
  await ui.waitFor(() => !ui.$('.sheet-panel'), 'cashier closed for cancelled status 4')
  assert.ok(ui.$('.seg-btn.active').textContent.includes('历史订单'))
  assert.ok(ui.callbacks.toasts.some(x => x.m === '该订单已超时关闭或已取消，可重新下单'), 'closed toast shown, not 暂未查到扣款到账')
  assert.ok(!ui.callbacks.toasts.some(x => x.m.includes('暂未查到扣款到账')))
})

test('WASH-PENDING-WRONG-ORDER (UI-1): journal MY-ID missing from page 1 never pays or cancels unrelated OTHER-NO', async t => {
  const other = { id: 'OTHER-ID', orderNo: 'OTHER-NO', orderStatus: 0, createTime: '2026-12-29 12:00', payPrice: '9.9', machineName: '别人的机器' }
  const home = sampleHome()
  home.orders = [other]
  const ui = await mountWashUi(t, {
    home,
    preSeed: ls => ls.setItem('nishi.wash.pendingTrade.v1.' + fnvHex('13800138000'), JSON.stringify({
      id: 'rec-ui1', phoneKey: fnvHex('13800138000'), device: '101', references: ['MY-ID'], createdAt: Date.now(), stage: 'created',
    })),
    upstreamOverrides: {
      '/order/list': async () => mockJsonResponse({ code: 0, data: { items: [other] } }),
    },
  })
  await ui.waitFor(() => ui.$('.wash-pending-banner'), 'pending banner shown')
  await delay(80)
  const banner = ui.$('.wash-pending-banner')
  assert.ok(banner, 'banner still pending (MY-ID unmatched)')
  assert.match(banner.textContent, /MY-ID/)
  const bannerButtons = [...banner.querySelectorAll('button')].map(b => b.textContent)
  assert.ok(!bannerButtons.some(txt => txt.includes('去支付')), 'no 去支付 offered in banner for unmatched order')
  assert.ok(!bannerButtons.some(txt => txt.includes('取消订单')), 'no 取消订单 offered in banner for unmatched order')
  // Attempt programmatic invocation safety: no prepay/cancel/trade calls for OTHER-NO were made
  assert.equal(ui.requests.filter(r => r.path === '/pay/unify/prePay' && r.body.orderNo === 'OTHER-NO').length, 0)
  assert.equal(ui.requests.filter(r => r.path === '/order/cancel').length, 0)
  assert.equal(ui.requests.filter(r => r.path === '/trade/create').length, 0)
})

test('WashPage handleWashError does not reset session on non-401 business error containing 失效', async t => {
  const ui = await mountWashUi(t, {
    detail: { goodsId: 101, name: '滚筒洗衣机', categoryCode: '00', orgId: '6601', soldState: 1 },
    upstreamOverrides: {
      '/trade/create': async () => mockJsonResponse({ code: 3210, msg: '优惠券已失效，请重新选择' }, 200),
      '/order/list': async () => mockJsonResponse({ code: 0, data: { items: [] } }),
    },
  })
  await ui.waitFor(() => ui.$('.wash-hero-num'), 'hero mounted')
  await ui.click(ui.$$('.wash-device-main')[0])
  await ui.waitFor(() => ui.$$('.wash-sku-option').length >= 1, 'SKU options')
  await ui.click(ui.$$('.wash-sku-option').find(b => b.textContent.includes('标准洗')))
  await ui.click('确认下单')
  await ui.waitFor(() => ui.callbacks.toasts.some(x => x.m.includes('优惠券已失效')), 'business error toast shown')
  await delay(40)
  assert.equal(ui.$('.wash-login-card'), null, 'session must NOT be reset to login card for non-401 失效 message')
  assert.ok(ui.$('.wash-connected-row'), 'still connected')
  assert.equal(ui.callbacks.accounts.filter(a => a.wash?.connected === false).length, 0)
  assert.ok(ui.$('.sheet-panel'), 'SKU sheet stays open since no order or pending journal was created')
})

test('WashPage createOrder pre-reserve SKU invalid error keeps sheet open, shows clear message and no phantom banner', async t => {
  let addonAvailable = true
  const home = sampleHome()
  const ui = await mountWashUi(t, {
    home,
    detail: { goodsId: 101, name: '滚筒洗衣机', orgName: '东区一楼', soldState: 1, categoryCode: '00', orgId: '6601' },
    officialAddons: [{ goodsId: '9001', skuId: '9101', name: '消毒液', price: '1.5', description: '1份', copies: 1 }],
    upstreamOverrides: {
      '/goods/attachList/v3': async () => {
        if (!addonAvailable) return mockJsonResponse({ code: 0, data: [] })
        return null
      },
    },
  })
  await ui.waitFor(() => ui.$('.wash-hero-num'), 'hero mounted')
  await ui.click(ui.$$('.wash-device-main')[0])
  await ui.waitFor(() => ui.$$('.wash-sku-option').length >= 1, 'SKU options')
  await ui.click(ui.$$('.wash-sku-option').find(b => b.textContent.includes('标准洗')))
  await ui.waitFor(() => ui.$('[role="checkbox"][aria-label="消毒液"]'), 'addon checkbox rendered')
  await ui.click(ui.$('[role="checkbox"][aria-label="消毒液"]'))

  addonAvailable = false
  await ui.click('确认下单')
  await ui.waitFor(() => ui.callbacks.toasts.some(x => x.m.includes('所选洗护用品已失效')), 'clear SKU invalid toast shown')
  await ui.waitFor(() => !ui.findBtn('确认下单')?.textContent.includes('下单中'), 'orderBusy cleared')
  assert.ok(ui.$('.sheet-panel'), 'SKU sheet remains open for clean retry')
  assert.ok(ui.findBtn('确认下单'), 'confirm button still present')
  assert.equal(ui.$('.wash-pending-banner'), null, 'no phantom blocking banner')
  assert.equal(ui.requests.filter(r => r.path === '/trade/create').length, 0, 'trade never created when pre-reserve validation fails')
  assert.ok(ui.w.localStorage.getItem('nishi.wash.pendingTrade.v1.' + fnvHex('13800138000')) === null, 'no journal reserved')

  // Re-check after SKU becomes valid again: order succeeds cleanly
  addonAvailable = true
  await ui.click('确认下单')
  await ui.waitFor(() => ui.$('.wash-pay-summary'), 'order succeeds after SKU restored')
})

test('WASH-UNREADABLE corrupted journal banner shows unreadable text and 2-tap clearUnreadable release', async t => {
  const phoneKey = fnvHex('13800138000')
  const accountKey = 'nishi.wash.pendingTrade.v1.' + phoneKey
  let upstreamOrders = []
  const ui = await mountWashUi(t, {
    preSeed: ls => ls.setItem(accountKey, '{corrupted-json'),
    upstreamOverrides: {
      '/order/list': async () => mockJsonResponse({ code: 0, data: { items: upstreamOrders } }),
    },
  })
  await ui.waitFor(() => ui.findBtn('读取记录异常，已在官方渠道核对'), 'unreadable release button offered')
  assert.ok(ui.$('.wash-pending-banner').textContent.includes('无法读取待核对记录，已暂停下单。请先核对历史订单。'))
  assert.equal(ui.findBtn('已核对，未生成订单'), undefined)

  // First tap: confirmation note, no release yet
  await ui.click('读取记录异常，已在官方渠道核对')
  assert.ok(ui.$('.wash-pending-note')?.textContent.includes('实时核对上游订单'))
  assert.notEqual(ui.w.localStorage.getItem(accountKey), null, 'corrupted record not cleared before second tap')

  // Second tap with non-terminal upstream order: server refuses release
  upstreamOrders = [{ id: 'UNP1', orderNo: 'UNP1', orderStatus: 0, createTime: '2026-12-29 12:00', payPrice: '3', machineName: '机' }]
  await ui.click('确认解除异常记录')
  await delay(60)
  assert.notEqual(ui.w.localStorage.getItem(accountKey), null, 'refused to clear unreadable journal while upstream has status 0 order')

  // Second attempt with all terminal upstream orders: clears corrupted key and refreshes home
  upstreamOrders = []
  await ui.click('读取记录异常，已在官方渠道核对')
  await ui.click('确认解除异常记录')
  await ui.waitFor(() => !ui.$('.wash-pending-banner'), 'banner cleared after unreadable release')
  assert.equal(ui.w.localStorage.getItem(accountKey), null, 'corrupted journal removed after verified release')
})

test('BOTTOMSHEET-CLOSING-LOCK: parent refusing onClose recovers closing state and closeDisabled resets closing/drag', async t => {
  const sheetBundle = buildSync({
    absWorkingDir: pwaDir,
    stdin: {
      contents: `
        import { render } from 'preact'
        import { useState } from 'preact/hooks'
        import { BottomSheet } from './src/components/BottomSheet.tsx'
        window.__mountRefusal = (el) => {
          function Host() {
            const [isOpen, setIsOpen] = useState(true)
            const [allowClose, setAllowClose] = useState(false)
            const [busyProp, setBusyProp] = useState(false)
            window.__setAllowClose = setAllowClose
            window.__setBusyProp = setBusyProp
            window.__setSheetOpen = setIsOpen
            return (
              <BottomSheet
                open={isOpen}
                title="弹层测试"
                closeDisabled={busyProp}
                onClose={() => { window.__closeCalls = (window.__closeCalls || 0) + 1; if (allowClose) setIsOpen(false) }}
              >
                <button type="button">内部按钮</button>
              </BottomSheet>
            )
          }
          render(<Host />, el)
        }
      `,
      resolveDir: pwaDir,
      loader: 'tsx',
    },
    bundle: true, write: false, outdir: 'node_modules/.cache/sheet-refusal-test', platform: 'browser', format: 'iife',
    jsx: 'automatic', jsxImportSource: 'preact',
    loader: { '.css': 'empty' },
    define: { 'import.meta.env.PROD': 'false' },
  }).outputFiles.find(f => f.path.endsWith('.js')).text

  const { window: w } = new JSDOM('<div id="app"></div>', { url: 'https://pwa.test/', pretendToBeVisual: true, runScripts: 'outside-only' })
  t.after(() => w.close())
  w.HTMLElement.prototype.scrollTo = () => {}
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  w.eval(sheetBundle)
  w.__mountRefusal(w.document.getElementById('app'))
  await delay(20)
  const $panel = () => w.document.querySelector('.sheet-panel')
  const fireTransitionEnd = (panel) => {
    const ev = new w.Event('transitionend', { bubbles: true })
    Object.defineProperty(ev, 'propertyName', { value: 'transform' })
    panel.dispatchEvent(ev)
  }
  const fireTouch = (type, y) => {
    const ev = new w.Event(type, { bubbles: true, cancelable: true })
    Object.defineProperty(ev, 'touches', { value: [{ clientY: y }] })
    w.document.querySelector('.sheet-handle-area').dispatchEvent(ev)
  }
  assert.ok($panel())
  assert.equal(w.document.body.style.overflow, 'hidden')

  // closeDisabled=true: Escape, drag and X button must not initiate closing
  w.__setBusyProp(true)
  await delay(10)
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  fireTouch('touchstart', 100)
  fireTouch('touchmove', 300)
  await delay(0)
  assert.ok(!($panel().style.transform || '').includes('translateY'), 'no downward drag offset while closeDisabled')
  fireTouch('touchend', 300)
  await delay(10)
  assert.equal(w.__closeCalls || 0, 0)
  assert.equal($panel().classList.contains('is-closing'), false)

  // Allow closing, start close, then flip closeDisabled=true mid-closing -> cancels in-progress closing
  w.__setBusyProp(false)
  await delay(10)
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await delay(10)
  assert.equal($panel().classList.contains('is-closing'), true)
  w.__setBusyProp(true)
  await delay(10)
  assert.equal($panel().classList.contains('is-closing'), false, 'closeDisabled=true cancels in-progress closing')
  assert.equal(w.__closeCalls || 0, 0)

  // Parent refusal: closeDisabled=false, allowClose=false -> transitionend triggers onClose but parent keeps open=true
  w.__setBusyProp(false)
  await delay(10)
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await delay(10)
  assert.ok($panel().classList.contains('is-closing'))
  fireTransitionEnd($panel())
  await delay(30)
  assert.ok($panel(), 'sheet stays mounted after parent refusal')
  assert.equal($panel().classList.contains('is-closing'), false, 'closing class rolled back')
  assert.equal($panel().getAttribute('aria-hidden'), null, 'aria-hidden cleared after rollback')
  assert.equal(w.document.querySelector('.sheet-backdrop').style.pointerEvents, '', 'backdrop pointer-events restored')
  assert.equal(w.__closeCalls, 1, 'onClose invoked once on transitionend')

  // Also verify rollback via fallback timer when transitionend never fires
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await delay(10)
  assert.ok($panel().classList.contains('is-closing'))
  await delay(4150)
  assert.equal($panel().classList.contains('is-closing'), false, 'closing rolled back after timer fallback when parent refused')
  assert.equal($panel().getAttribute('aria-hidden'), null)
  assert.equal(w.__closeCalls, 2)

  // Now parent allows close -> sheet unmounts and body overflow is restored
  w.__setAllowClose(true)
  await delay(10)
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await delay(10)
  fireTransitionEnd($panel())
  await delay(30)
  assert.equal($panel(), null, 'sheet closes and unmounts once parent allows')
  assert.equal(w.document.body.style.overflow, '', 'body overflow restored after unmount')
})
