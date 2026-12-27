import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

// JSDOM tests for self-contained PDD (拼多多 / 多多驿站) UI components.
// Strictly offline: w.fetch throws on any non-/api/pickup/pdd/ URL, and never contacts real PDD hosts.
const require = createRequire(new URL('../../pwa/package.json', import.meta.url))
const { JSDOM, VirtualConsole } = require('jsdom')
const { buildSync } = require('esbuild')

const bundle = buildSync({
  absWorkingDir: fileURLToPath(new URL('../../pwa/', import.meta.url)),
  stdin: {
    contents: `
      import { createElement, render } from 'preact'
      import {
        PddLoginModal, PddIdentityCard, PddAccountCard, PddOfficialLinks,
      } from './src/views/pickup/PddPanel.tsx'
      const components = { PddLoginModal, PddIdentityCard, PddAccountCard, PddOfficialLinks }
      window.__mountPdd = (name, props) => {
        const Comp = components[name]
        const host = document.createElement('div')
        host.setAttribute('data-test-host', name)
        document.body.appendChild(host)
        const state = { ...props }
        render(createElement(Comp, state), host)
        return {
          update(patch) {
            Object.assign(state, patch)
            render(createElement(Comp, state), host)
          },
          unmount() {
            render(null, host)
            host.remove()
          },
        }
      }
    `,
    resolveDir: fileURLToPath(new URL('../../pwa/', import.meta.url)),
    loader: 'ts',
  },
  bundle: true, write: false, platform: 'browser', format: 'iife',
  jsx: 'automatic', jsxImportSource: 'preact',
  loader: { '.css': 'empty' },
  define: { 'import.meta.env.PROD': 'false' },
}).outputFiles[0].text

const mockSummary = (pdd = { connected: true, userId: '99887766' }) => ({
  teaching: { connected: false },
  xuexitong: { connected: false },
  water: { connected: false },
  wash: { connected: false },
  pocket: { connected: false },
  pickup: { taobao: { connected: false }, pdd },
})

async function mountEnv(t, fetchRouter) {
  const errors = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', err => errors.push(err.cause || err))
  const { window: w } = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', {
    url: 'https://pwa.test/#pickup',
    pretendToBeVisual: true,
    runScripts: 'outside-only',
    virtualConsole: vc,
  })
  w.scrollTo = w.HTMLElement.prototype.scrollTo = () => {}
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })

  const requests = []
  w.fetch = async (url, init = {}) => {
    const u = String(url)
    assert.ok(u.startsWith('/api/pickup/pdd/'), `Unexpected non-PDD fetch blocked: ${u}`)
    const body = init.body ? JSON.parse(init.body) : undefined
    const entry = { url: u, path: u.replace('/api/pickup/pdd/', ''), body }
    requests.push(entry)
    const res = await fetchRouter(entry, requests)
    return new Response(JSON.stringify({ ok: true, ...res }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  w.eval(bundle)

  const handles = []
  const $ = sel => w.document.querySelector(sel)
  const $$ = sel => [...w.document.querySelectorAll(sel)]
  const button = text => $$('button').find(b => b.textContent.includes(text))
  const calls = name => requests.filter(r => r.path === name)
  const wait = async (fn, label, timeoutMs = 2500) => {
    const started = Date.now()
    for (let i = 0; i < 400; i++) {
      if (errors.length) throw errors[0]
      const value = fn()
      if (value) return value
      if (Date.now() - started > timeoutMs) break
      await delay(10)
    }
    assert.fail(`Timed out waiting for ${label}. Requests: ${requests.map(r => r.path).join(', ')}. Body: ${w.document.body.textContent}`)
  }
  const click = async label => {
    const el = await wait(() => {
      const b = typeof label === 'string' ? button(label) : label()
      return b && !b.disabled && b
    }, String(label))
    el.click()
    await delay(20)
  }
  const mount = (name, props) => {
    const h = w.__mountPdd(name, props)
    handles.push(h)
    return h
  }
  const cleanup = () => {
    for (const h of handles.splice(0).reverse()) {
      try { h.update({ open: false }) } catch { /* not a modal */ }
      try { h.unmount() } catch { /* already unmounted */ }
    }
  }

  t.after(async () => {
    cleanup()
    await delay(30)
    w.close()
    assert.deepEqual(errors.map(e => e.stack || String(e)), [], 'JSDOM virtualConsole must have zero errors')
  })

  return { w, $, $$, button, calls, requests, wait, click, mount, cleanup, errors }
}

test('1. PddLoginModal starts QR once, renders crisp SVG and polls waiting status without closing', async t => {
  let pollCount = 0
  const env = await mountEnv(t, entry => {
    if (entry.path === 'qr/start') {
      return { qrContent: 'https://mobile.yangkeduo.com/down_scan.html?secret_key=fake123&pdd_biz_scene=AUTH_LOGIN&app_id=512', createdAt: Date.now(), expireInSec: 120 }
    }
    if (entry.path === 'qr/poll') {
      pollCount++
      return { status: 'waiting' }
    }
    throw new Error('Unexpected endpoint ' + entry.path)
  })
  let closes = 0
  let connects = 0
  const modal = env.mount('PddLoginModal', {
    open: true, pollIntervalMs: 30,
    onClose: () => { closes++ },
    onConnected: () => { connects++ },
    onToast: () => {},
  })

  await env.wait(() => env.$('svg.pdd-qr-svg[role="img"]'), 'QR SVG')
  assert.equal(env.calls('qr/start').length, 1, 'qr/start called exactly once')
  assert.equal(env.$('[role="dialog"][aria-modal="true"][aria-label="拼多多扫码登录"]') !== null, true)
  assert.equal(env.$('svg.pdd-qr-svg').getAttribute('aria-label'), '拼多多登录二维码')
  assert.ok(env.w.document.body.textContent.includes('等待拼多多 App 扫码确认'))
  assert.ok(env.w.document.body.textContent.includes('同一台手机操作：点「保存二维码」'))
  assert.ok(env.button('保存二维码'))
  const scanLink = env.$('a[href="pinduoduo://com.xunmeng.pinduoduo/qr_scan.html?show_album_button=true"]')
  assert.ok(scanLink, 'PDD scan deep link anchor present')
  assert.equal(env.w.document.body.style.overflow, 'hidden', 'body scroll locked while open')
  assert.equal(env.w.document.activeElement.getAttribute('aria-label'), '关闭登录')

  await env.wait(() => env.calls('qr/poll').length >= 3, 'at least 3 poll cycles')
  assert.ok(closes === 0 && connects === 0)
  assert.ok(pollCount >= 3)

  // Close via Escape to also test keyboard dismissal, then controlled open=false unmounts overlay.
  env.w.dispatchEvent(new env.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await delay(20)
  assert.equal(closes, 1)
  modal.update({ open: false })
  await delay(30)
  const beforeClose = env.calls('qr/poll').length
  await delay(120)
  assert.equal(env.calls('qr/poll').length, beforeClose, 'no polling after close')
  assert.equal(env.w.document.body.style.overflow, '', 'body overflow restored on close')
})

test('2. PddLoginModal shows 刷新二维码 when poll returns expired and restarts on click', async t => {
  let started = 0
  const env = await mountEnv(t, entry => {
    if (entry.path === 'qr/start') {
      started++
      return { qrContent: `https://mobile.yangkeduo.com/down_scan.html?secret_key=gen${started}`, createdAt: Date.now(), expireInSec: 120 }
    }
    if (entry.path === 'qr/poll') {
      if (started === 1) return { status: 'expired' }
      return { status: 'waiting' }
    }
    throw new Error('Unexpected endpoint ' + entry.path)
  })
  env.mount('PddLoginModal', {
    open: true, pollIntervalMs: 25,
    onClose: () => {}, onConnected: () => {}, onToast: () => {},
  })
  await env.wait(() => env.button('刷新二维码'), 'expired refresh button')
  assert.ok(env.w.document.body.textContent.includes('二维码已过期'))
  const pollsAtExpired = env.calls('qr/poll').length
  await delay(120)
  assert.equal(env.calls('qr/poll').length, pollsAtExpired, 'polling stopped after expired')

  await env.click('刷新二维码')
  await env.wait(() => started === 2 && env.$('svg.pdd-qr-svg'), 'second QR generated')
  assert.equal(env.calls('qr/start').length, 2)
})

test('3. PddLoginModal connected response fires onConnected + onClose once and stops polling', async t => {
  const summary = mockSummary()
  let allowConnect = false
  const env = await mountEnv(t, entry => {
    if (entry.path === 'qr/start') {
      return { qrContent: 'https://mobile.yangkeduo.com/down_scan.html?secret_key=abc', createdAt: Date.now(), expireInSec: 120 }
    }
    if (entry.path === 'qr/poll') {
      return allowConnect ? { status: 'connected', accounts: summary } : { status: 'waiting' }
    }
    throw new Error('Unexpected endpoint ' + entry.path)
  })
  const connectedArgs = []
  let closes = 0
  const toasts = []
  env.mount('PddLoginModal', {
    open: true, pollIntervalMs: 25,
    onClose: () => { closes++ },
    onConnected: acc => { connectedArgs.push(acc) },
    onToast: (m, e) => toasts.push([m, e]),
  })
  await env.wait(() => env.calls('qr/poll').length >= 2, 'initial waiting polls')
  allowConnect = true
  await env.wait(() => closes === 1, 'modal closes on connected')
  assert.equal(connectedArgs.length, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(connectedArgs[0])), JSON.parse(JSON.stringify(summary)))
  assert.deepEqual(toasts, [['拼多多已连接', undefined]])
  const pollAfterClose = env.calls('qr/poll').length
  await delay(160)
  assert.equal(env.calls('qr/poll').length, pollAfterClose, 'no more polls after connected close')
  // Modal open prop is controlled by parent; reopen/update open=false unmounts the overlay.
})

test('4. PddLoginModal official verification renders official link and calls verify/finish', async t => {
  const officialUrl = 'https://mobile.yangkeduo.com/psnl_verification.html?VerifyAuthToken=x'
  let finished = 0
  const env = await mountEnv(t, entry => {
    if (entry.path === 'qr/start') {
      return { qrContent: 'https://mobile.yangkeduo.com/down_scan.html?secret_key=abc', createdAt: Date.now(), expireInSec: 120 }
    }
    if (entry.path === 'qr/poll') {
      return { status: 'verify', verifyKind: 'official', message: '请完成拼多多安全验证', officialUrl }
    }
    if (entry.path === 'verify/finish') {
      finished++
      return finished === 1
        ? { connected: false }
        : { connected: true, accounts: mockSummary() }
    }
    throw new Error('Unexpected endpoint ' + entry.path)
  })
  let closes = 0
  let connected = 0
  const toasts = []
  env.mount('PddLoginModal', {
    open: true, pollIntervalMs: 25,
    onClose: () => { closes++ },
    onConnected: () => { connected++ },
    onToast: (m, e) => toasts.push([m, Boolean(e)]),
  })

  const link = await env.wait(() => env.$('a.btn.soft[href^="https://mobile.yangkeduo.com/psnl_verification.html"]'), 'official verify anchor')
  assert.equal(link.getAttribute('href'), officialUrl)
  assert.equal(link.getAttribute('target'), '_blank')
  assert.ok(link.textContent.includes('打开官方验证页'))
  assert.ok(env.w.document.body.textContent.includes('请完成拼多多安全验证'))

  await env.click('我已完成验证，继续登录')
  await env.wait(() => toasts.some(([m, err]) => m.includes('尚未完成验证') && err), 'unverified toast')
  assert.equal(closes, 0)
  assert.ok(env.button('重新扫码'))

  await env.click('我已完成验证，继续登录')
  await env.wait(() => closes === 1, 'closes after successful finish')
  assert.equal(connected, 1)
  assert.equal(env.calls('verify/finish').length, 2)
})

test('4b. PddLoginModal text verification submits SMS code via verify/sms', async t => {
  const summary = mockSummary()
  const env = await mountEnv(t, entry => {
    if (entry.path === 'qr/start') {
      return { qrContent: 'https://mobile.yangkeduo.com/down_scan.html?secret_key=sms', createdAt: Date.now(), expireInSec: 120 }
    }
    if (entry.path === 'qr/poll') {
      return { status: 'verify', verifyKind: 'text', message: '短信验证码已发送至 138****0000' }
    }
    if (entry.path === 'verify/sms') {
      return entry.body.code === '246810' ? { connected: true, accounts: summary } : { connected: false }
    }
    throw new Error('Unexpected endpoint ' + entry.path)
  })
  const connectedArgs = []
  let closes = 0
  const toasts = []
  env.mount('PddLoginModal', {
    open: true, pollIntervalMs: 25,
    onClose: () => { closes++ },
    onConnected: acc => connectedArgs.push(acc),
    onToast: (m, e) => toasts.push([m, Boolean(e)]),
  })

  const input = await env.wait(() => env.$('input[placeholder="短信验证码"]'), 'SMS code input')
  assert.equal(input.getAttribute('inputmode'), 'numeric')
  input.value = '111111'
  input.dispatchEvent(new env.w.Event('input', { bubbles: true }))
  await delay(20)
  await env.click('提交验证')
  await env.wait(() => toasts.some(([m]) => m === '验证未通过，请检查验证码'), 'SMS failure toast')
  assert.equal(closes, 0)

  input.value = '246810'
  input.dispatchEvent(new env.w.Event('input', { bubbles: true }))
  await delay(20)
  await env.click('提交验证')
  await env.wait(() => closes === 1, 'SMS verify closes modal')
  assert.equal(connectedArgs.length, 1)
  assert.deepEqual(env.calls('verify/sms').map(r => r.body.code), ['111111', '246810'])
})

test('5. PddIdentityCard connected renders Code128 barcode & refresh; disconnected renders deep links only', async t => {
  const code = 'dd123456789012345678901234567'
  let identityCalls = 0
  const env = await mountEnv(t, entry => {
    if (entry.path === 'identity') {
      identityCalls++
      return { identity: { type: 'barcode', content: code, expireAt: Date.now() + 600000 } }
    }
    throw new Error('Unexpected endpoint ' + entry.path)
  })

  const card = env.mount('PddIdentityCard', {
    connected: true,
    onLoginClick: () => {},
    onToast: () => {},
  })
  const svg = await env.wait(() => env.$('svg[role="img"][aria-label^="条形码"]'), 'barcode svg')
  assert.equal(svg.getAttribute('aria-label'), `条形码 ${code}`)
  assert.ok(env.$('.pass-scan-text').textContent.includes(code))
  await delay(100)
  assert.equal(identityCalls, 1, 'identity fetched once on mount')

  await env.click('全屏亮码')
  const overlay = await env.wait(() => env.$('.pdd-bright-overlay'), 'fullscreen bright overlay')
  assert.ok(overlay.querySelector('svg[aria-label^="条形码"]'))
  assert.ok(overlay.textContent.includes(code))
  await env.click(() => env.$$('button').find(b => b.getAttribute('aria-label') === '关闭全屏亮码'))
  await env.wait(() => !env.$('.pdd-bright-overlay'), 'overlay closed')

  // Toggle connected -> false (unconnected branch).
  card.update({ connected: false })
  await delay(20)
  const deep = env.$$('a[href]').find(a => a.getAttribute('href') === 'pinduoduo://com.xunmeng.pinduoduo/mdkd/package?tab=ID_CODE&entry_source=11')
  assert.ok(deep, 'App ID code deep link present')
  assert.ok(deep.textContent.includes('打开拼多多 App 身份码'))
  const loginBtn = env.button('扫码登录多多驿站')
  assert.ok(loginBtn)
  const h5 = env.$('a[href="https://mobile.yangkeduo.com/login.html"]')
  assert.ok(h5)
  assert.equal(h5.getAttribute('target'), '_blank')
  assert.equal(h5.getAttribute('rel'), 'noopener noreferrer')

  const anchors = env.$$('a[href]').map(a => a.getAttribute('href'))
  assert.ok(!anchors.some(h => h.includes('mdkd.pinduoduo.com/weixin/package')), 'never bare anchor to WeChat mdkd URL')
  assert.equal(identityCalls, 1, 'no extra identity fetch after switching to disconnected')
})

test('6. PddAccountCard & PddOfficialLinks behavior and WeChat copy hint', async t => {
  const initial = mockSummary({ connected: true, userId: '556677' })
  const afterLogout = mockSummary({ connected: false })
  let syncCalls = 0
  const env = await mountEnv(t, entry => {
    if (entry.path === 'logout') return { accounts: afterLogout }
    if (entry.path === 'qr/start') {
      return { qrContent: 'https://mobile.yangkeduo.com/down_scan.html?secret_key=acct', createdAt: Date.now(), expireInSec: 120 }
    }
    if (entry.path === 'qr/poll') return { status: 'waiting' }
    throw new Error('Unexpected endpoint ' + entry.path)
  })
  let accountsChanged = null
  const toasts = []
  env.mount('PddAccountCard', {
    accounts: initial,
    session: new env.w.AbortController().signal,
    onAccountsChange: a => { accountsChanged = a },
    onSynced: async () => { syncCalls++ },
    onToast: (m, e) => toasts.push([m, Boolean(e)]),
  })
  assert.ok(env.w.document.body.textContent.includes('多多驿站已连接'))
  assert.ok(env.w.document.body.textContent.includes('556677'))
  await env.click('同步多多驿站')
  assert.equal(syncCalls, 1)
  assert.ok(toasts.some(([m]) => m === '多多驿站包裹已同步'))

  await env.click('解绑拼多多')
  await env.wait(() => accountsChanged !== null, 'onAccountsChange after logout')
  assert.equal(accountsChanged.pickup.pdd.connected, false)
  assert.ok(toasts.some(([m]) => m === '已解绑拼多多'))

  // Disconnected card opens internal PddLoginModal.
  env.mount('PddAccountCard', {
    accounts: afterLogout,
    session: new env.w.AbortController().signal,
    onAccountsChange: () => {},
    onSynced: () => {},
    onToast: () => {},
  })
  await delay(20)
  await env.click('扫码登录拼多多')
  await env.wait(() => env.$('.pdd-modal-backdrop svg.pdd-qr-svg'), 'internal PddLoginModal opened from card')

  env.mount('PddOfficialLinks', {})
  await delay(20)
  assert.ok(env.$('a[href="pinduoduo://com.xunmeng.pinduoduo/mdkd/package"]'))
  const idLink = await env.wait(() => env.$$('a[href]').find(a => a.getAttribute('href') === 'pinduoduo://com.xunmeng.pinduoduo/mdkd/package?tab=ID_CODE&entry_source=11'), 'official App ID code link')
  assert.ok(idLink)
  assert.ok(env.$('a[href="https://mobile.yangkeduo.com/login.html"][target="_blank"]'))
  assert.ok(env.$('a[href="https://mobile.yangkeduo.com/personal.html"][target="_blank"]'))
  assert.ok(env.w.document.body.textContent.includes('微信内查看：复制链接发到微信聊天后点击，或微信搜索「多多驿站」'))
  assert.ok(env.button('复制微信入口链接'))
  const hrefs = env.$$('a[href]').map(a => a.getAttribute('href'))
  assert.ok(!hrefs.some(h => h.includes('mdkd.pinduoduo.com/weixin/package')))

  // Save QR fallback should never throw in JSDOM and never push jsdomError.
  await env.click('保存二维码')
  await env.wait(() => toasts.length >= 0, 'save QR settled', 500)
  await delay(60)
  assert.deepEqual(env.errors, [])
})
