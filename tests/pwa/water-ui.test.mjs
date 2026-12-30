import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { emptyState } from '../../pwa/data.js'

// In-memory Preact bundle exposing a mount helper so props/callbacks stay JS closures from Node.
// All network traffic is intercepted on the JSDOM window's fetch; zero real requests are made.
const require = createRequire(new URL('../../pwa/package.json', import.meta.url))
const { JSDOM, VirtualConsole } = require('jsdom')
const { buildSync } = require('esbuild')

const app = buildSync({
  absWorkingDir: fileURLToPath(new URL('../../pwa/', import.meta.url)),
  stdin: {
    contents: `
      import { render } from 'preact'
      import { WaterPage } from './src/views/WaterPage'
      const el = document.getElementById('app')
      window.__mountWater = (props) => render(<WaterPage {...props} />, el)
      window.__unmountWater = () => render(null, el)
    `,
    resolveDir: fileURLToPath(new URL('../../pwa/', import.meta.url)),
    loader: 'tsx',
  },
  bundle: true, write: false, platform: 'browser', format: 'iife',
  jsx: 'automatic', jsxImportSource: 'preact',
  loader: { '.css': 'empty' },
  define: { 'import.meta.env.PROD': 'false' },
}).outputFiles[0].text

const IDLE = { ok: true, status: { link: 1, gene: 99, offline: false, disabled: false, available: true } }

function connectedAccounts() {
  return {
    teaching: { connected: false }, xuexitong: { connected: false },
    water: { connected: true, phone: '13800138000' },
    wash: { connected: false }, pocket: { connected: false },
  }
}

async function mount(t, { accounts = connectedAccounts(), devices = [{ id: 'DEV01', name: '东区3楼饮水机' }], routes = {}, onOpenScanner } = {}) {
  const errors = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', err => errors.push(err.cause || err))
  const { window: w } = new JSDOM('<div id="app"></div>', {
    url: 'https://pwa.test/', pretendToBeVisual: true, runScripts: 'outside-only', virtualConsole: vc,
  })
  t.after(() => {
    try { w.__unmountWater?.() } catch { /* already closed */ }
    w.close()
    assert.deepEqual(errors.map(e => e?.stack || String(e)), [])
  })
  w.scrollTo = w.HTMLElement.prototype.scrollTo = () => {}
  w.matchMedia = () => ({
    matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  })
  w.TextEncoder = TextEncoder
  w.TextDecoder = TextDecoder
  w.Response = Response

  const requests = []
  const toasts = []
  const accountUpdates = []
  const deviceUpdates = []
  let rerenderOnAccountChange = true

  w.fetch = async (url, init = {}) => {
    const path = String(url).split('?')[0]
    const body = init.body ? JSON.parse(init.body) : undefined
    requests.push({ url: String(url), path, body })
    const handler = routes[path] ?? defaultRoutes(path)
    if (!handler) {
      errors.push(new Error('Unexpected network request: ' + url))
      return new Response(JSON.stringify({ ok: false, error: 'unexpected' }), {
        status: 500, headers: { 'content-type': 'application/json' },
      })
    }
    const reply = typeof handler === 'function' ? await handler(body, requests.length) : handler
    if (reply instanceof Response) return reply
    const status = reply?.__status || 200
    const payload = reply?.__body ?? { ok: true, ...reply }
    return new Response(JSON.stringify(payload), {
      status, headers: { 'content-type': 'application/json' },
    })
  }

  function defaultRoutes(path) {
    if (path === '/api/water/status') return IDLE
    if (path === '/api/water/start') return { ok: true, message: '启动指令已发送' }
    if (path === '/api/water/devices') return { devices }
    if (path === '/api/water/captcha') return { ok: true, dataUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' }
    return null
  }

  w.__props = {
    state: { ...emptyState(), starredWater: '' },
    accounts,
    devices,
    onDevicesChange: list => {
      deviceUpdates.push(list)
      w.__props.devices = list
      w.__mountWater(w.__props)
    },
    onAccountsChange: acc => {
      accountUpdates.push(acc)
      w.__props.accounts = acc
      if (rerenderOnAccountChange) w.__mountWater(w.__props)
    },
    onToggleStar: () => {},
    onOpenScanner: onOpenScanner || (() => {}),
    onBack: () => {},
    onToast: (msg, err) => toasts.push({ msg, err: Boolean(err) }),
  }

  w.eval(app)
  w.eval('window.__mountWater(window.__props)')

  const $ = sel => w.document.querySelector(sel)
  const buttons = text => [...w.document.querySelectorAll('button')].find(b => b.textContent.includes(text))
  const calls = path => requests.filter(r => r.path === path)
  const wait = async (fn, label) => {
    for (let i = 0; i < 200; i++) {
      if (errors.length) throw errors[0]
      const value = fn()
      if (value) return value
      await delay(10)
    }
    assert.fail('Timed out waiting for ' + label + '. Requests: ' + requests.map(r => r.path).join(', '))
  }

  return {
    w, $, buttons, calls, wait, requests, toasts, accountUpdates, deviceUpdates,
    setAccounts(next) { w.__props.accounts = next; w.__mountWater(w.__props) },
    setRerenderOnAccountChange(v) { rerenderOnAccountChange = v },
  }
}

test('start shows 2.5s 已启动 feedback, no endless timer, then silent status refresh + 10s cooldown', async t => {
  const ui = await mount(t)
  await ui.wait(() => ui.$('.water-pill')?.textContent.includes('空闲可用'), 'initial idle status')

  // Structure contract: SubHeader direct child of .sub-view, body inside .sub-pad
  assert.ok(ui.$('.sub-view > .sub-header'), 'SubHeader must be direct child of .sub-view')
  assert.ok(ui.$('.sub-view > .sub-pad.water-page-body'), 'body must be inside .sub-pad')
  assert.ok(ui.$('.water-hero'), 'light tonal water-hero rendered')
  assert.equal(ui.$('.ice-hero'), null, 'dark IceCard must not be used')

  const startBtn = await ui.wait(() => {
    const b = ui.$('.water-start-btn')
    return b && !b.disabled && b.textContent.includes('启动饮水设备') ? b : null
  }, 'enabled start button')
  startBtn.click()

  await ui.wait(() => ui.$('.water-start-btn')?.textContent.includes('已发送启动指令'), '已发送启动指令 button')
  assert.equal(ui.calls('/api/water/start').length, 1, '/api/water/start called exactly once')
  assert.deepEqual(ui.calls('/api/water/start')[0].body, { id: 'DEV01' })

  assert.equal(ui.$('.water-pill').textContent, '● 已启动')
  assert.ok(ui.$('.water-pill').classList.contains('ok'))
  assert.ok(ui.w.document.body.textContent.includes('已启动，请在饮水机上选择水温并接水'))
  assert.equal(ui.$('.water-start-btn').disabled, true)
  assert.equal(ui.$('[aria-label="刷新设备状态"]').disabled, true)

  const bodyText = ui.w.document.body.textContent
  for (const forbidden of ['结束计时', '接水已持续', '当前接水已持续']) {
    assert.ok(!bodyText.includes(forbidden), `must not contain ${forbidden}`)
  }
  assert.ok(!/\d{1,3}:\d{2}/.test(ui.$('.water-hero').textContent), 'hero must not render mm:ss timer')

  // Advance past 2500ms positive feedback; 10s cooldown still active
  await delay(2700)
  assert.equal(ui.calls('/api/water/status').length, 2, 'silent /api/water/status refresh fired after 2.5s')
  assert.equal(ui.$('.water-pill').textContent, '● 空闲可用')
  const cooldownBtn = ui.$('.water-start-btn')
  assert.equal(cooldownBtn.disabled, true)
  assert.match(cooldownBtn.textContent, /^\d+ 秒后可再次启动$/)
  assert.ok(!ui.w.document.body.textContent.includes('已启动，请在饮水机上选择水温并接水'))
  assert.deepEqual(ui.toasts.filter(x => x.err), [], 'no error toasts during silent refresh')
  assert.equal(ui.calls('/api/water/start').length, 1, 'cooldown prevents second start request')
})

test('401 from /api/water/start signs out water account locally and clears devices', async t => {
  const ui = await mount(t, {
    routes: {
      '/api/water/start': { __status: 401, __body: { ok: false, error: '喝水登录已过期，请重新登录' } },
    },
  })
  await ui.wait(() => ui.$('.water-start-btn') && !ui.$('.water-start-btn').disabled, 'enabled start button')
  ui.$('.water-start-btn').click()

  await ui.wait(() => ui.accountUpdates.length > 0, 'onAccountsChange invoked')
  assert.equal(ui.accountUpdates[0].water.connected, false)
  assert.ok(ui.deviceUpdates.some(list => Array.isArray(list) && list.length === 0), 'devices cleared')
  await ui.wait(() => ui.$('.water-login-card'), 'login card shown after 401')
  assert.equal(ui.$('.water-hero'), null)
  assert.ok(ui.toasts.some(x => x.err && x.msg.includes('过期')))
})

test('silent status refresh failure after 2.5s shows 待刷新 without 启动失败 toast', async t => {
  let statusCalls = 0
  const ui = await mount(t, {
    routes: {
      '/api/water/status': () => {
        statusCalls++
        if (statusCalls === 2) return { __status: 500, __body: { ok: false, error: '设备状态服务异常' } }
        return IDLE
      },
    },
  })
  await ui.wait(() => ui.$('.water-start-btn') && !ui.$('.water-start-btn').disabled, 'enabled start button')
  ui.$('.water-start-btn').click()
  await ui.wait(() => ui.$('.water-pill')?.textContent === '● 已启动', 'justStarted pill')

  await delay(2700)
  assert.equal(statusCalls, 2, 'silent refresh attempted')
  assert.equal(ui.$('.water-pill').textContent, '待刷新')
  assert.equal(ui.toasts.length && ui.toasts.some(x => x.msg.includes('启动失败') || x.msg.includes('设备状态服务异常')), false,
    'silent refresh failure must not toast')
  assert.equal(ui.$('[aria-label="刷新设备状态"]').disabled, false, 'manual refresh allowed again')

  // Manual refresh restores real status
  ui.$('[aria-label="刷新设备状态"]').click()
  await ui.wait(() => ui.$('.water-pill')?.textContent === '● 空闲可用', 'manual refresh recovers pill')
})

test('disconnecting accounts.water clears justStarted timers immediately; unauthenticated login card renders', async t => {
  const ui = await mount(t)
  await ui.wait(() => ui.$('.water-start-btn') && !ui.$('.water-start-btn').disabled, 'enabled start button')
  ui.$('.water-start-btn').click()
  await ui.wait(() => ui.$('.water-pill')?.textContent === '● 已启动', 'justStarted active')

  ui.setAccounts({ ...connectedAccounts(), water: { connected: false } })
  await ui.wait(() => ui.$('.water-login-card'), 'login card after disconnect')
  const statusCountAtLogout = ui.calls('/api/water/status').length
  await delay(2700)
  assert.equal(ui.calls('/api/water/status').length, statusCountAtLogout, 'no timer-triggered refresh after logout')

  assert.ok(!ui.$('.card.service-form'), 'plain .card.service-form not used')
  assert.ok(ui.$('input[type="tel"][autocomplete="tel"]'))
  assert.ok(ui.$('input[autocomplete="one-time-code"]'))
  assert.ok(ui.buttons('获取验证码'))
  const primaries = [...ui.w.document.querySelectorAll('.water-login-card .btn.primary')]
  assert.equal(primaries.length, 1)
  assert.ok(primaries[0].textContent.includes('登录慧生活 798'))
})

async function setNativeInput(w, el, value) {
  el.value = value
  el.dispatchEvent(new w.Event('input', { bubbles: true }))
  await delay(20)
}

test('bindCode fromScan flag: scanner passes true, manual sheet passes false', async t => {
  let capturedScan = null
  const ui = await mount(t, {
    onOpenScanner: cb => { capturedScan = cb },
    routes: {
      '/api/water/bind': body => ({
        ok: true,
        id: body.id,
        devices: [
          { id: 'DEV01', name: '东区3楼饮水机' },
          { id: body.id, name: body.id === 'SCAN-1' ? '扫码绑定机' : '手动绑定机' },
        ],
      }),
    },
  })
  await ui.wait(() => ui.$('.water-hero'), 'connected water view')

  ui.buttons('扫码').click()
  assert.equal(typeof capturedScan, 'function', 'onOpenScanner received scan callback')
  capturedScan('SCAN-1')
  await ui.wait(() => ui.calls('/api/water/bind').length === 1, 'scan bind request sent')
  assert.deepEqual(ui.calls('/api/water/bind')[0].body, { id: 'SCAN-1', fromScan: true })
  await ui.wait(() => ui.$('.water-hero-name')?.textContent === '扫码绑定机', 'scanned device selected')
  assert.ok(!ui.toasts.some(x => x.err), 'no error toast on successful scan bind')

  // Note: start busy/justStarted are false here; open manual sheet
  ui.buttons('输码').click()
  const input = await ui.wait(() => ui.w.document.querySelector('[aria-label="设备编号或二维码链接"]'), 'manual bind input')
  await setNativeInput(ui.w, input, 'MANUAL-2')
  ui.buttons('确认绑定').click()
  await ui.wait(() => ui.calls('/api/water/bind').length === 2, 'manual bind request sent')
  assert.deepEqual(ui.calls('/api/water/bind')[1].body, { id: 'MANUAL-2', fromScan: false })
  await ui.wait(() => ui.$('.water-hero-name')?.textContent === '手动绑定机', 'manually bound device selected')
})

test('bind with devices:null refreshFailed preserves local devices, optimistically appends bound id and selects it', async t => {
  const ui = await mount(t, {
    devices: [{ id: 'DEV01', name: '东区3楼饮水机' }],
    routes: {
      '/api/water/bind': { ok: true, id: 'DEV02', devices: null, refreshFailed: true },
    },
  })
  await ui.wait(() => ui.$('.water-hero-name')?.textContent === '东区3楼饮水机', 'initial device shown')

  ui.buttons('输码').click()
  const input = await ui.wait(() => ui.w.document.querySelector('[aria-label="设备编号或二维码链接"]'), 'manual bind input')
  await setNativeInput(ui.w, input, 'DEV02')
  ui.buttons('确认绑定').click()

  await ui.wait(() => ui.deviceUpdates.length > 0, 'onDevicesChange called')
  const last = ui.deviceUpdates.at(-1)
  assert.ok(Array.isArray(last) && last.length === 2, 'local device DEV01 preserved alongside new DEV02')
  assert.ok(last.some(d => d.id === 'DEV01'))
  assert.ok(last.some(d => d.id === 'DEV02'))
  assert.ok(!ui.deviceUpdates.some(l => Array.isArray(l) && l.length === 0), 'devices list is never wiped to []')
  await ui.wait(() => ui.$('.water-hero-name')?.textContent === '饮水设备', 'optimistically appended device selected in hero')
  assert.ok(ui.buttons('当前'), 'selected row marked 当前')
  assert.ok(!ui.w.document.body.textContent.includes('还没有绑定饮水机'), 'empty state not shown')
  assert.ok(ui.toasts.some(x => x.msg.includes('设备已绑定') && !x.err), 'informational refresh-failed toast shown')
  assert.ok(ui.calls('/api/water/status').some(c => c.body?.id === 'DEV02'), 'status probed for newly bound device')
})

test('bind with stale res.devices missing res.id still selects and starts the newly bound device, never the old one', async t => {
  const ui = await mount(t, {
    devices: [{ id: 'DEV001', name: '旧机器' }],
    routes: {
      '/api/water/bind': {
        ok: true,
        id: 'DEV999999',
        devices: [{ id: 'DEV001', name: '旧机器' }],
        refreshFailed: true,
      },
    },
  })
  await ui.wait(() => ui.$('.water-hero-name')?.textContent === '旧机器', 'initial old device in hero')

  ui.buttons('输码').click()
  const input = await ui.wait(() => ui.w.document.querySelector('[aria-label="设备编号或二维码链接"]'), 'manual bind input')
  await setNativeInput(ui.w, input, 'DEV999999')
  ui.buttons('确认绑定').click()

  await ui.wait(() => ui.calls('/api/water/bind').length === 1, 'bind request sent')
  await ui.wait(() => ui.$('.water-hero-name')?.textContent === '饮水设备', 'hero resolves to newly appended device')

  // res.id guaranteed present in onDevicesChange payload
  const lastList = ui.deviceUpdates.at(-1)
  assert.ok(lastList.some(d => d.id === 'DEV999999'), 'onDevicesChange includes DEV999999')
  assert.ok(lastList.some(d => d.id === 'DEV001'), 'returned device list DEV001 preserved')

  // Active row is DEV999999 (never silently fell back to DEV001)
  const activePick = await ui.wait(() => {
    const el = [...ui.w.document.querySelectorAll('.water-device-pick')].find(b => b.getAttribute('aria-pressed') === 'true')
    return el && el.textContent.includes('饮水设备') ? el : null
  }, 'DEV999999 row marked 当前')
  assert.ok(activePick.textContent.includes('999999'))

  // refreshFailed=true shows non-error informational toast, not unconditional 饮水设备绑定成功
  assert.ok(ui.toasts.some(x => x.msg === '设备已绑定，列表稍后刷新' && !x.err))
  assert.ok(!ui.toasts.some(x => x.msg === '饮水设备绑定成功'))

  // Start button starts DEV999999, NOT old DEV001
  const startBtn = await ui.wait(() => {
    const b = ui.$('.water-start-btn')
    return b && !b.disabled && b.textContent.includes('启动饮水设备') ? b : null
  }, 'enabled start button after bind')
  startBtn.click()
  await ui.wait(() => ui.calls('/api/water/start').length === 1, 'start request sent')
  assert.deepEqual(ui.calls('/api/water/start')[0].body, { id: 'DEV999999' })
})

test('login with devices:null coalesces concurrent refreshDevices into a single GET /api/water/devices', async t => {
  let devicesFetches = 0
  const ui = await mount(t, {
    accounts: { ...connectedAccounts(), water: { connected: false } },
    devices: [],
    routes: {
      '/api/water/login': {
        ok: true,
        accounts: connectedAccounts(),
        devices: null,
        refreshFailed: true,
      },
      '/api/water/devices': async () => {
        devicesFetches++
        const idx = devicesFetches
        await delay(idx === 1 ? 80 : 10)
        if (idx === 1) return { devices: [{ id: 'DEV888888', name: '正确的新设备' }] }
        return { __status: 500, __body: { ok: false, error: '第二次刷新网络抖动失败' } }
      },
    },
  })
  await ui.wait(() => ui.$('.water-login-card'), 'login card rendered')

  await setNativeInput(ui.w, ui.$('input[aria-label="手机号"]'), '13800138000')
  await setNativeInput(ui.w, ui.$('input[aria-label="短信验证码"]'), '123456')
  ui.$('.water-login-submit').click()

  await ui.wait(() => ui.$('.water-hero-name')?.textContent === '正确的新设备', 'recovered device rendered in hero')
  await delay(120)
  assert.equal(devicesFetches, 1, 'exactly one GET /api/water/devices fired')
  assert.equal(ui.calls('/api/water/devices').length, 1)
  assert.ok(!ui.toasts.some(x => x.err), 'no spurious refresh error toast after login')
})

test('401 local expireSession is not undone by stale connected props or refreshDevices responses', async t => {
  let resolveDevices
  const ui = await mount(t, {
    devices: [{ id: 'DEV_A', name: '机器A' }],
    routes: {
      '/api/water/start': { __status: 401, __body: { ok: false, error: '喝水登录已过期，请重新登录' } },
      '/api/water/devices': () => new Promise(resolve => {
        resolveDevices = () => resolve({ ok: true, devices: [{ id: 'DEV_OLD', name: '旧设备' }] })
      }),
    },
  })
  await ui.wait(() => ui.$('.water-pill')?.textContent === '● 空闲可用', 'machine A idle')

  ui.$('.water-start-btn').click()
  await ui.wait(() => ui.accountUpdates.some(a => a.water.connected === false), '401 emitted disconnected water account')
  await ui.wait(() => ui.$('.water-login-card'), 'login card rendered locally')
  const updatesAfter401 = ui.accountUpdates.length

  // Parent later re-renders with stale connected accounts -> must NOT resurrect water.connected locally
  ui.setAccounts(connectedAccounts())
  await delay(50)
  assert.ok(ui.accountUpdates.length > updatesAfter401, 'stale props rejected via onAccountsChange')
  assert.equal(ui.accountUpdates.at(-1).water.connected, false, 'stale props rejected via onAccountsChange')
  await ui.wait(() => ui.$('.water-login-card'), 'login card stays visible despite stale connected props')
  assert.equal(ui.$('.water-hero'), null)
  if (resolveDevices) {
    resolveDevices()
    await delay(30)
    assert.ok(ui.$('.water-login-card'), 'late devices response cannot repopulate after local expire')
  }
})

test('bind with 401 from /api/water/bind expires water session locally and shows login card', async t => {
  const ui = await mount(t, {
    routes: {
      '/api/water/bind': { __status: 401, __body: { ok: false, error: '喝水登录已过期，请重新登录' } },
    },
  })
  await ui.wait(() => ui.$('.water-hero'), 'connected water view')

  ui.buttons('输码').click()
  const input = await ui.wait(() => ui.w.document.querySelector('[aria-label="设备编号或二维码链接"]'), 'manual bind input')
  await setNativeInput(ui.w, input, 'DEV02')
  ui.buttons('确认绑定').click()

  await ui.wait(() => ui.accountUpdates.length > 0, 'onAccountsChange invoked on bind 401')
  assert.equal(ui.accountUpdates[0].water.connected, false)
  assert.ok(ui.deviceUpdates.some(list => Array.isArray(list) && list.length === 0), 'devices cleared on 401')
  await ui.wait(() => ui.$('.water-login-card'), 'login card rendered after bind 401')
  assert.equal(ui.$('.water-hero'), null)
})

test('login with devices array uses returned list; login with devices:null recovers via /api/water/devices refresh', async t => {
  const loggedOut = { ...connectedAccounts(), water: { connected: false } }
  const ui = await mount(t, {
    accounts: loggedOut,
    routes: {
      '/api/water/login': body => ({
        ok: true,
        accounts: connectedAccounts(),
        devices: body.code === '111111' ? [{ id: 'DEV09', name: '九号饮水机' }] : null,
        refreshFailed: body.code !== '111111',
      }),
      '/api/water/devices': { ok: true, devices: [{ id: 'DEV77', name: '恢复拉取饮水机' }] },
    },
  })
  await ui.wait(() => ui.$('.water-login-card'), 'login card rendered')

  const phone = ui.$('input[aria-label="手机号"]')
  const code = ui.$('input[aria-label="短信验证码"]')
  await setNativeInput(ui.w, phone, '13800138000')
  await setNativeInput(ui.w, code, '111111')
  ui.$('.water-login-submit').click()
  await ui.wait(() => ui.deviceUpdates.length > 0, 'login applied devices array')
  assert.deepEqual(ui.deviceUpdates[0], [{ id: 'DEV09', name: '九号饮水机' }])
  await ui.wait(() => ui.$('.water-hero-name')?.textContent === '九号饮水机', 'logged-in device shown')

  // Simulate re-login returning devices: null + refreshFailed: true -> effect / manual path fetches /api/water/devices
  ui.setAccounts(loggedOut)
  await ui.wait(() => ui.$('.water-login-card'), 'login card after logout state')
  await setNativeInput(ui.w, ui.$('input[aria-label="手机号"]'), '13800138000')
  await setNativeInput(ui.w, ui.$('input[aria-label="短信验证码"]'), '222222')
  ui.$('.water-login-submit').click()
  await ui.wait(() => ui.calls('/api/water/login').length === 2, 'second login sent')
  await ui.wait(() => ui.calls('/api/water/devices').length >= 1, 'refreshDevices fallback fetched device list')
  await ui.wait(() => ui.deviceUpdates.some(l => l.some(d => d.id === 'DEV77')), 'devices recovered from /api/water/devices')
  await ui.wait(() => ui.$('.water-hero-name')?.textContent === '恢复拉取饮水机', 'recovered device rendered')
})

test('SMS resend cooldown: 60s timer starts only after success, blocks rapid resends, survives phone edit, clears on unmount', async t => {
  const ui = await mount(t, {
    accounts: { ...connectedAccounts(), water: { connected: false } },
    routes: { '/api/water/sms': { ok: true } },
  })
  await ui.wait(() => ui.$('.water-login-card'), 'login card rendered')
  const smsBtn = ui.$('.water-sms-btn')
  assert.equal(smsBtn.textContent, '获取验证码')
  assert.equal(smsBtn.disabled, false)

  await setNativeInput(ui.w, ui.$('input[aria-label="手机号"]'), '13800138000')
  await setNativeInput(ui.w, ui.$('input[aria-label="图形验证码"]'), 'abcd')
  smsBtn.click()

  const coolingBtn = await ui.wait(() => {
    const b = ui.$('.water-sms-btn')
    return b && b.disabled && /^\d+s 后重发$/.test(b.textContent) ? b : null
  }, 'SMS cooldown label and disabled state')
  assert.equal(ui.calls('/api/water/sms').length, 1)
  const sec = Number(coolingBtn.textContent.match(/^(\d+)s/)[1])
  assert.ok(sec >= 59 && sec <= 60, `cooldown seconds near 60 (got ${sec})`)

  // Clicking disabled button does not trigger another SMS request
  coolingBtn.click()
  // Changing phone number must NOT reset the 60s cooldown (Android parity)
  await setNativeInput(ui.w, ui.$('input[aria-label="手机号"]'), '13900139000')
  await delay(300)
  assert.equal(ui.calls('/api/water/sms').length, 1, 'no second SMS sent during cooldown')
  assert.equal(ui.$('.water-sms-btn').disabled, true)
  assert.match(ui.$('.water-sms-btn').textContent, /^\d+s 后重发$/)

  // Unmount cleans up window interval timers cleanly
  ui.w.__unmountWater()
  assert.equal(ui.w.document.querySelector('.water-sms-btn'), null)
})

test('SMS failure does not start cooldown; button stays enabled with 获取验证码 and can retry immediately', async t => {
  let smsAttempts = 0
  const ui = await mount(t, {
    accounts: { ...connectedAccounts(), water: { connected: false } },
    routes: {
      '/api/water/sms': () => {
        smsAttempts++
        if (smsAttempts === 1) return { __status: 400, __body: { ok: false, error: '图形验证码错误' } }
        return { ok: true }
      },
    },
  })
  await ui.wait(() => ui.$('.water-login-card'), 'login card rendered')
  await setNativeInput(ui.w, ui.$('input[aria-label="手机号"]'), '13800138000')
  await setNativeInput(ui.w, ui.$('input[aria-label="图形验证码"]'), 'wrong')
  ui.$('.water-sms-btn').click()

  await ui.wait(() => ui.toasts.some(x => x.err && x.msg.includes('图形验证码错误')), 'SMS error toast')
  await ui.wait(() => !ui.$('.water-sms-btn').disabled, 'SMS button re-enabled after failure')
  assert.equal(ui.$('.water-sms-btn').textContent, '获取验证码')

  await setNativeInput(ui.w, ui.$('input[aria-label="图形验证码"]'), 'right')
  ui.$('.water-sms-btn').click()
  await ui.wait(() => ui.calls('/api/water/sms').length === 2, 'second SMS request issued immediately after failure')
  await ui.wait(() => ui.$('.water-sms-btn').disabled && /\d+s 后重发/.test(ui.$('.water-sms-btn').textContent), 'cooldown starts on retry success')
})
