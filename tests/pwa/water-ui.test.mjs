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

async function mount(t, { accounts = connectedAccounts(), devices = [{ id: 'DEV01', name: '东区3楼饮水机' }], routes = {} } = {}) {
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
    onDevicesChange: list => { deviceUpdates.push(list); w.__props.devices = list },
    onAccountsChange: acc => {
      accountUpdates.push(acc)
      w.__props.accounts = acc
      if (rerenderOnAccountChange) w.__mountWater(w.__props)
    },
    onToggleStar: () => {},
    onOpenScanner: () => {},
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
