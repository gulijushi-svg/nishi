import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import {
  getPocketLocal, getWashSession, handleDirectServiceApi, isWashDeviceFree,
  parseWashDeviceInput, setPocketLocal, setWashSession,
} from '../../pwa/src/directClients.ts'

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

test('wash isWashDeviceFree treats workStatus 10 and 1 as free and others as busy', () => {
  assert.equal(isWashDeviceFree(10), true)
  assert.equal(isWashDeviceFree(1), true)
  assert.equal(isWashDeviceFree(20), false)
  assert.equal(isWashDeviceFree(0), false)
  assert.equal(isWashDeviceFree(-1), false)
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

test('wash order payload: timed uses minutes and empty promotions; untimed uses 1 and org promotion; invalid minutes rejected', async () => {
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
    if (u.endsWith('/goods/normal/skus')) {
      return mockJsonResponse({
        code: 0,
        data: [{ skuId: 7, name: '标准洗', price: '3', attach: 1 }],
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

    calls.length = 0
    await handleDirectServiceApi('/api/wash/order', { goodsId: 55, skuId: 7, orgId: '6601' })
    const trade2 = calls.find(c => c.url.endsWith('/trade/create'))
    assert.deepEqual(JSON.parse(trade2.params.get('promotions')), [{
      assetId: '0', oldPromotionId: '3482', orgId: '6601', promotionId: '0', promotionType: '4',
    }])
    assert.deepEqual(JSON.parse(trade2.params.get('items')), [{
      goodsId: '55', skuId: '7', amount: '1', num: '1', soldType: '1',
    }])

    calls.length = 0
    await handleDirectServiceApi('/api/wash/order', {
      goodsId: 55, skuId: 7, orgId: '6601', officialAddonSkuIds: ['9102'],
    })
    const tradeAddons = calls.find(c => c.url.endsWith('/trade/create'))
    assert.deepEqual(JSON.parse(tradeAddons.params.get('items')), [
      { goodsId: '55', skuId: '7', amount: '1', num: '1', soldType: '1' },
      { goodsId: '9001', skuId: '9102', amount: '2', num: '1', soldType: '1' },
    ])

    calls.length = 0
    await assert.rejects(
      () => handleDirectServiceApi('/api/wash/order', { goodsId: 88, skuId: 101, categoryCode: '03', orgId: '6601' }),
      /请选择时长/,
    )
    assert.equal(calls.length, 0, 'must not create trade when timed duration missing')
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
    globalThis.fetch = async () => mockJsonResponse({ msg: 'Unauthorized' }, 401)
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
    globalThis.fetch = async () => mockJsonResponse({ code: 2, msg: 'token invalid' }, 200)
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
    { goodsId: 103, goodsName: '东3洗衣机', orgName: '东区二楼', workStatus: 1 },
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

  return { w, root, $, $$, findBtn, buttons, waitFor, click, fill, requests, orderCalls, callbacks, update: over => { currentProps = buildProps(over); renderCurrent() } }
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

test('WashPage counts workStatus 10 as free, lists SKUs without auto-ordering and confirms timed order once', async t => {
  const ui = await mountWashUi(t)
  await ui.waitFor(() => ui.$('.wash-hero-num')?.textContent === '2', 'freeCount 2 from workStatus 10 and 1')
  assert.match(ui.$('.wash-hero-sub').textContent, /常用 3 台设备/)
  assert.equal(ui.findBtn('空机与扫码') !== undefined, true)
  assert.equal(ui.findBtn('历史订单') !== undefined, true)
  assert.equal(ui.findBtn('退出') !== undefined, true)

  const freeLabels = ui.$$('.wash-device-status.free')
  assert.equal(freeLabels.length, 2)
  assert.ok(freeLabels.every(el => el.textContent.includes('空闲')))
  const busyLabels = ui.$$('.wash-device-status.busy')
  assert.equal(busyLabels.length, 1)
  assert.equal(busyLabels[0].textContent, '使用中')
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

  // Duration chips appear, default lowest enabled tier is 20 min; switch to 40 min
  const chips = ui.$$('.wash-tier-chip')
  assert.equal(chips.length, 3)
  await ui.click(chips.find(c => c.textContent.includes('40')))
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
  await ui.click('确认下单')
  await ui.waitFor(() => ui.$('.wash-pay-summary'), 'order done view')
  const tradeReq = ui.requests.find(r => r.path === '/trade/create')
  assert.deepEqual(JSON.parse(tradeReq.body.items), [{
    goodsId: '101', skuId: '202', amount: '60', num: '60', soldType: '1',
  }])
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
        home.orders = [{ ...home.orders[0], orderStatus: 1 }]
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
  await ui.waitFor(() => ui.findBtn('确认取消') === undefined && ui.$('.wash-order-status')?.textContent === '已超时', 'history refreshed after cancel')
})
