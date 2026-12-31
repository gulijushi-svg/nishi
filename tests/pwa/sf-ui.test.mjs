import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

// All network and Geetest interactions are mocked inside JSDOM: no real HTTP,
// SMS, or upstream Geetest calls can happen in this file.
const require = createRequire(new URL('../../pwa/package.json', import.meta.url))
const { JSDOM, VirtualConsole } = require('jsdom')
const { buildSync } = require('esbuild')

const pwaDir = fileURLToPath(new URL('../../pwa/', import.meta.url))
const bundle = buildSync({
  absWorkingDir: pwaDir,
  stdin: {
    resolveDir: pwaDir,
    loader: 'tsx',
    contents: `
import { render } from 'preact'
import { useState } from 'preact/hooks'
import { SfHub } from './src/views/pickup/SfHub'
import type { AccountsSummary } from './src/types'

const props = (window as any).__sfProps
function Harness() {
  const [accounts, setAccounts] = useState<AccountsSummary>(props.initialAccounts)
  return (
    <SfHub
      accounts={accounts}
      session={props.session}
      sfSeg={props.sfSeg}
      onSaveSfSeg={(seg: string) => props.onSaveSfSeg(seg)}
      onAccountsChange={(acc: AccountsSummary) => {
        props.onAccountsChange(acc)
        setAccounts(acc)
      }}
      onRefreshParcels={() => props.onRefreshParcelsImpl ? props.onRefreshParcelsImpl() : props.onRefreshParcels()}
      onToast={(msg: string, err?: boolean) => props.onToast(msg, err)}
    />
  )
}
render(<Harness />, document.getElementById('app')!)
;(window as any).__unmountSfHub = () => render(null, document.getElementById('app')!)
`,
  },
  bundle: true, write: false, platform: 'browser', format: 'iife',
  jsx: 'automatic', jsxImportSource: 'preact',
  loader: { '.css': 'empty', '.png': 'empty', '.webp': 'empty' },
  define: { 'import.meta.env.PROD': 'false' },
}).outputFiles[0].text

const CAPTCHA_ID = 'd6ee898c223af2b2374447d5af25d51b'
const FAKE_CAPTCHA = {
  lot_number: 'lot-test-001',
  captcha_output: 'captcha-out-001',
  pass_token: 'pass-token-001',
  gen_time: '1735000000',
}

const summary = (sf = { connected: false }) => ({
  teaching: { connected: false },
  xuexitong: { connected: false },
  water: { connected: false },
  wash: { connected: false },
  pocket: { connected: false },
  pickup: { sf },
})

async function mount(t, { initial = summary(), routes: customRoutes = {}, sfSeg = '', onSaveSfSegImpl, onRefreshParcelsImpl } = {}) {
  const routes = { sms: { ok: true }, ...customRoutes }
  const errors = []
  const externalScripts = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', err => errors.push(err.cause || err))
  const { window: w } = new JSDOM('<div id="app"></div>', {
    url: 'https://pwa.test/#pickup',
    pretendToBeVisual: true,
    runScripts: 'outside-only',
    virtualConsole: vc,
  })

  let disposed = false
  t.after(async () => {
    if (!disposed) {
      try { w.eval('window.__unmountSfHub && window.__unmountSfHub()') } catch { /* ignore */ }
      disposed = true
      await delay(10)
    }
    w.close()
    assert.deepEqual(errors.map(e => e?.stack || String(e)), [])
    assert.equal(activeIntervals.size, 0, 'countdown intervals must be cleaned up on unmount')
  })

  w.scrollTo = w.HTMLElement.prototype.scrollTo = () => {}
  w.HTMLElement.prototype.scrollIntoView = () => {}
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })

  // Track intervals created inside the window realm so leaks fail deterministically.
  const activeIntervals = new Set()
  const nativeSetInterval = w.setInterval.bind(w)
  const nativeClearInterval = w.clearInterval.bind(w)
  w.setInterval = (...args) => {
    const id = nativeSetInterval(...args)
    activeIntervals.add(id)
    return id
  }
  w.clearInterval = id => {
    activeIntervals.delete(id)
    return nativeClearInterval(id)
  }

  // Assert no external <script> is injected when initGeetest4 already exists.
  const origAppend = w.Node.prototype.appendChild
  w.Node.prototype.appendChild = function (node) {
    if (node && node.tagName === 'SCRIPT') externalScripts.push(node.src || 'inline-script')
    return origAppend.call(this, node)
  }

  const captcha = {
    initCalls: [],
    instances: [],
    unmountedInstances: 0,
    shownCount: 0,
  }
  w.initGeetest4 = (config, cb) => {
    captcha.initCalls.push(config)
    let successCb
    let closeCb
    let errorCb
    const inst = {
      shown: false,
      destroyed: false,
      appendedTo: null,
      validate: { ...FAKE_CAPTCHA },
      appendTo(el) { this.appendedTo = el; el.innerHTML = '<div class="mock-gt-box"></div>' },
      onSuccess(fn) { successCb = fn },
      onClose(fn) { closeCb = fn },
      onError(fn) { errorCb = fn },
      show() { this.shown = true; captcha.shownCount++ },
      getValidate() { return this.validate },
      destroy() { this.destroyed = true; captcha.unmountedInstances++ },
      triggerSuccess() { successCb && successCb() },
      triggerClose() { closeCb && closeCb() },
      triggerError() { errorCb && errorCb({ msg: 'mock error' }) },
    }
    captcha.instances.push(inst)
    cb(inst)
  }

  const requests = []
  w.fetch = async (url, init = {}) => {
    const urlStr = String(url)
    requests.push({ url: urlStr, body: init.body ? JSON.parse(init.body) : undefined, init })
    if (!urlStr.startsWith('/api/')) {
      errors.push(new Error('Unexpected non-API fetch: ' + urlStr))
      return Response.json({ ok: false, error: 'blocked external fetch' }, { status: 500 })
    }
    const path = urlStr.slice('/api/pickup/sf/'.length)
    const reply = routes[path]
    if (reply === undefined) {
      errors.push(new Error('Unexpected /api route: ' + urlStr))
      return Response.json({ ok: false, error: 'unexpected route' }, { status: 500 })
    }
    const data = typeof reply === 'function' ? await reply(init.body ? JSON.parse(init.body) : undefined) : reply
    if (data instanceof Response) return data
    return Response.json({ ok: true, ...data })
  }

  const state = {
    savedSegs: [],
    accountsChanges: [],
    refreshes: 0,
    toasts: [],
  }
  const session = new w.AbortController().signal
  w.__sfProps = {
    initialAccounts: initial,
    session,
    sfSeg,
    onSaveSfSeg: seg => {
      state.savedSegs.push(seg)
      w.__sfProps.sfSeg = seg
      if (onSaveSfSegImpl) onSaveSfSegImpl(seg)
    },
    onAccountsChange: acc => state.accountsChanges.push(acc),
    onRefreshParcels: async () => { state.refreshes++ },
    onRefreshParcelsImpl,
    onToast: (msg, err) => state.toasts.push({ msg, err: Boolean(err) }),
  }

  w.eval(bundle)

  const $ = sel => w.document.querySelector(sel)
  const $$ = sel => [...w.document.querySelectorAll(sel)]
  const buttons = text => $$('button').filter(b => b.textContent.includes(text))
  const btn = text => buttons(text).find(b => !b.disabled) || buttons(text)[0]
  const wait = async (fn, label) => {
    for (let i = 0; i < 200; i++) {
      if (errors.length) throw errors[0]
      const value = fn()
      if (value) return value
      await delay(10)
    }
    assert.fail('Timed out waiting for ' + label + '. Toasts: ' + JSON.stringify(state.toasts))
  }
  const click = async label => {
    const el = await wait(() => {
      const found = typeof label === 'string' ? btn(label) : label()
      return found && !found.disabled && found
    }, String(label))
    el.click()
    await delay(20)
  }
  const input = async (selectorOrPred, value) => {
    const el = await wait(
      () => (typeof selectorOrPred === 'string' ? $(selectorOrPred) : selectorOrPred()),
      String(selectorOrPred),
    )
    el.value = value
    el.dispatchEvent(new w.Event('input', { bubbles: true }))
    await delay(20)
  }
  await wait(() => $('.sf-hub'), 'SfHub mount')

  const cleanup = async () => {
    if (disposed) return
    w.eval('window.__unmountSfHub && window.__unmountSfHub()')
    disposed = true
    await delay(10)
  }
  const calls = path => requests.filter(r => r.url === '/api/pickup/sf/' + path)
  const assertNoExternal = () => {
    assert.equal(externalScripts.length, 0, 'no external script should be injected when initGeetest4 is pre-set')
    assert.ok(requests.every(r => r.url.startsWith('/api/pickup/sf/')), 'only /api/pickup/sf/* requests allowed')
  }

  return { w, $, $$, buttons, btn, wait, click, input, cleanup, calls, requests, captcha, state, assertNoExternal }
}

test('SMS flow: phone validation, Geetest modal, single /sms request with captcha, cooldown and clean unmount', async t => {
  const ui = await mount(t)

  // Invalid phone must not open Geetest or call /sms.
  await ui.click('获取验证码')
  assert.equal(ui.$('.sf-gt-modal'), null)
  assert.equal(ui.captcha.initCalls.length, 0)
  assert.equal(ui.calls('sms').length, 0)

  await ui.input('input[type="tel"]', '13800138000')
  await ui.click('获取验证码')

  const modal = await ui.wait(() => ui.$('.sf-gt-modal[role="dialog"]'), 'geetest modal')
  assert.ok(modal)
  assert.ok(ui.$('button[aria-label="关闭验证"]'))
  await ui.wait(() => ui.captcha.initCalls.length === 1, 'initGeetest4 invoked')
  assert.equal(ui.captcha.initCalls.length, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(ui.captcha.initCalls[0])), {
    captchaId: CAPTCHA_ID,
    product: 'bind',
    language: 'zh',
  })
  assert.equal(ui.captcha.instances.length, 1)
  assert.equal(ui.captcha.instances[0].shown, true)
  assert.equal(ui.captcha.instances[0].appendedTo, ui.$('.sf-geetest-container'))
  // Opening modal alone must never call /sms.
  assert.equal(ui.calls('sms').length, 0)
  ui.assertNoExternal()

  // Trigger captcha success -> exactly one /sms request, modal closes, cooldown starts.
  ui.captcha.instances[0].triggerSuccess()
  await ui.wait(() => ui.calls('sms').length === 1, 'sms request')
  await ui.wait(() => !ui.$('.sf-gt-modal'), 'geetest modal closes after sms')
  assert.equal(ui.calls('sms').length, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(ui.calls('sms')[0].body)), {
    phone: '13800138000',
    captcha: FAKE_CAPTCHA,
  })
  await ui.wait(() => ui.btn('后重发'), 'cooldown button text')
  assert.match(ui.btn('后重发').textContent, /^60s 后重发$/)
  assert.equal(ui.btn('后重发').disabled, true)
  assert.ok(ui.state.toasts.some(x => x.msg === '验证码已发送'))
  ui.assertNoExternal()

  // Unmount before w.close() must destroy captcha and clear the countdown timer.
  await ui.cleanup()
  assert.equal(ui.captcha.instances[0].destroyed, true)
})

test('SMS failure shows error toast without reopening Geetest loop', async t => {
  const ui = await mount(t, {
    routes: {
      sms: Response.json({ ok: false, error: '极验二次校验失败' }, { status: 400 }),
    },
  })
  await ui.input('input[type="tel"]', '13912345678')
  await ui.click('获取验证码')
  await ui.wait(() => ui.captcha.instances[0], 'geetest instance')
  ui.captcha.instances[0].triggerSuccess()
  await ui.wait(() => ui.state.toasts.some(x => x.err && x.msg.includes('极验二次校验失败')), 'error toast')
  assert.equal(ui.calls('sms').length, 1)
  assert.equal(ui.$('.sf-gt-modal'), null)
  assert.equal(ui.captcha.instances.length, 1)
  assert.match(ui.btn('获取验证码').textContent, /获取验证码/)
  ui.assertNoExternal()
})

test('login saves returned staticSeg, updates accounts, refreshes parcels and uses static seg input', async t => {
  const loggedInSummary = summary({ connected: true, phone: '13800138000', hasYjy: false })
  const ui = await mount(t, {
    routes: {
      login: { ok: true, accounts: loggedInSummary, staticSeg: '1234567890' },
      identity: { ok: true, staticSeg: 'ABCDEF1234' },
      logout: { ok: true, accounts: summary({ connected: false }) },
    },
  })
  await ui.input('input[type="tel"]', '13800138000')
  await ui.input('input[autocomplete="one-time-code"]', '246810')
  await ui.click('登录顺丰')

  await ui.wait(() => ui.calls('login').length === 1, 'login call')
  assert.deepEqual(JSON.parse(JSON.stringify(ui.calls('login')[0].body)), {
    phone: '13800138000',
    code: '246810',
  })
  await ui.wait(() => ui.state.accountsChanges.length === 1, 'onAccountsChange')
  assert.deepEqual(JSON.parse(JSON.stringify(ui.state.accountsChanges[0])), loggedInSummary)
  assert.deepEqual(ui.state.savedSegs, ['1234567890'])
  assert.equal(ui.state.refreshes, 1)
  await ui.wait(() => ui.btn('更新身份静态段'), 'connected banner shown')

  // Saving a full ACS identity code extracts the 10-char static segment.
  await ui.input('input[aria-label="静态段输入"]', '1735000000ACS9876543210')
  await ui.click('保存静态段')
  assert.deepEqual(ui.state.savedSegs, ['1234567890', '9876543210'])

  // Logout updates accounts and keeps the local static segment.
  await ui.click('解绑顺丰账号')
  await ui.wait(() => ui.calls('logout').length === 1, 'logout call')
  await ui.wait(() => ui.state.accountsChanges.length === 2, 'accounts after logout')
  assert.equal(ui.state.accountsChanges[1].pickup.sf.connected, false)
  await ui.wait(() => ui.btn('登录顺丰'), 'login form restored after logout')
  assert.ok(ui.state.toasts.some(x => x.msg.includes('离线身份码保留')))

  await ui.cleanup()
})

test('YJY-only identity without staticSeg renders raw Code128 barcode inline without saving invalid seg or error toast', async t => {
  const connectedSummary = summary({ connected: true, mobile: '13700001111', hasYjy: true })
  const ui = await mount(t, {
    initial: connectedSummary,
    routes: {
      identity: { ok: true, content: 'YJYRAW123', identityCode: 'YJYRAW123', mimpOnline: false },
    },
  })
  await ui.click('更新身份静态段')
  await ui.wait(() => ui.$('svg[aria-label="条形码 YJYRAW123"]'), 'raw Code128 barcode SVG rendered')
  assert.ok(ui.state.savedSegs.length === 0, 'no staticSeg saved when server returns raw YJY barcode only')
  assert.ok(ui.state.toasts.some(x => x.msg === '已获取顺丰在线身份码' && !x.err), 'success toast shown')
  assert.ok(!ui.state.toasts.some(x => x.msg.includes('服务端未返回静态段') || x.err), 'no static-seg missing error toast')
  assert.ok(ui.w.document.body.textContent.includes('驿收发在线身份码（静态段不可提取）'))

  // Clicking 从顺丰在线提取 in the section also renders the inline raw barcode.
  await ui.click('从顺丰在线提取')
  await ui.wait(() => ui.calls('identity').length === 2, 'second identity call')
  assert.ok(ui.$('svg[aria-label="条形码 YJYRAW123"]'), 'inline barcode still rendered after second extract')
  ui.assertNoExternal()
  await ui.cleanup()
})

test('connected state: sync parcels, update identity static seg, YJY bind, and unmount', async t => {
  const connectedSummary = summary({ connected: true, mobile: '13700001111', hasYjy: false })
  const yjySummary = summary({ connected: true, mobile: '13700001111', hasYjy: true })
  const ui = await mount(t, {
    initial: connectedSummary,
    sfSeg: '1111222233',
    routes: {
      identity: { ok: true, staticSeg: 'ZZ11223344', mimpOnline: true },
      yjy: { ok: true, accounts: yjySummary },
    },
  })

  assert.ok(ui.btn('更新身份静态段'))
  assert.ok(ui.$('.sf-badge')?.textContent.includes('离线可用'))

  await ui.click('同步顺丰包裹')
  assert.equal(ui.state.refreshes, 1)

  await ui.click('更新身份静态段')
  await ui.wait(() => ui.state.savedSegs.includes('ZZ11223344'), 'identity staticSeg saved')
  assert.equal(ui.calls('identity').length, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(ui.calls('identity')[0].body)), {})

  // Also test the section's online extract button.
  await ui.click('从顺丰在线提取')
  await ui.wait(() => ui.calls('identity').length === 2, 'section identity extract')

  // Collapsible YJY-Auth import.
  await ui.click('驿收发凭证导入（查运单轨迹）')
  await ui.input('input[aria-label="YJY-Auth 凭证"]', 'synthetic-yjy-token-for-tests')
  await ui.click('验证并绑定')
  await ui.wait(() => ui.state.accountsChanges.length === 1, 'yjy accounts change')
  assert.deepEqual(JSON.parse(JSON.stringify(ui.calls('yjy')[0].body)), { token: 'synthetic-yjy-token-for-tests' })
  assert.equal(ui.state.accountsChanges[0].pickup.sf.hasYjy, true)
  assert.equal(ui.state.refreshes, 2)
  assert.ok(ui.state.toasts.some(x => x.msg === '驿收发已绑定'))
  assert.equal(ui.$('input[aria-label="YJY-Auth 凭证"]').value, '')
  assert.equal(ui.$('a[href="https://www.sf-express.com/"]'), null)

  ui.assertNoExternal()
  await ui.cleanup()
})

test('SF-YJY-RAW-CODE-HIDDEN: rawIdentityCode renders even when sfSeg already configured, and clears on new extract start and logout', async t => {
  let failSecondExtract = false
  const connectedSummary = summary({ connected: true, mobile: '13700001111', hasYjy: true })
  const ui = await mount(t, {
    initial: connectedSummary,
    sfSeg: '1111222233',
    routes: {
      identity: () => {
        if (failSecondExtract) return Response.json({ ok: false, error: '身份码服务暂时不可用' }, { status: 502 })
        return { ok: true, content: 'YJYRAW999', identityCode: 'YJYRAW999', mimpOnline: false }
      },
      logout: { ok: true, accounts: summary({ connected: false, hasYjy: true }) },
    },
  })

  assert.ok(ui.w.document.body.textContent.includes('已配置离线身份码'))
  assert.equal(ui.$('.sf-raw-identity'), null, 'no raw identity block before extracting')

  await ui.click('更新身份静态段')
  await ui.wait(() => ui.$('svg[aria-label="条形码 YJYRAW999"]'), 'raw barcode visible with configured sfSeg')
  assert.ok(ui.w.document.body.textContent.includes('驿收发在线身份码（本机离线静态段保持不变）'), 'caption notes local offline seg unchanged')
  assert.ok(!ui.w.document.body.textContent.includes('驿收发在线身份码（静态段不可提取）'), 'not the seg-unextractable caption')
  assert.deepEqual(ui.state.savedSegs, [], 'offline sfSeg not overwritten by raw code')

  // Starting a new extract clears the stale raw barcode immediately; a failed call leaves it cleared.
  failSecondExtract = true
  await ui.click('从顺丰在线提取')
  await ui.wait(() => ui.state.toasts.some(x => x.err && x.msg.includes('身份码服务暂时不可用')), 'failed second extract error toast')
  assert.equal(ui.$('.sf-raw-identity'), null, 'stale raw identity cleared at start of failed re-extract')

  // Successful extract again then logout clears it too.
  failSecondExtract = false
  await ui.click('从顺丰在线提取')
  await ui.wait(() => ui.$('svg[aria-label="条形码 YJYRAW999"]'), 'raw barcode shown again')
  await ui.click('解绑顺丰账号')
  await ui.wait(() => ui.calls('logout').length === 1, 'logout called')
  await ui.wait(() => !ui.$('.sf-raw-identity'), 'raw identity barcode cleared on logout')
  assert.equal(ui.state.savedSegs.length, 0, 'logout never overwrites local static segment')
  ui.assertNoExternal()
  await ui.cleanup()
})

test('hasMimp:false with hasYjy:true shows non-blocking MIMP reconnect note while connected card stays rendered; sync failure toasts error', async t => {
  let failSync = true
  const yjyOnly = summary({ connected: true, mobile: '13700001111', hasYjy: true, hasMimp: false })
  const ui = await mount(t, { initial: yjyOnly })
  // Throw an Error from the JSDOM realm so SfHub's `err instanceof Error` check sees the message.
  ui.w.__sfProps.onRefreshParcelsImpl = () => (failSync ? Promise.reject(new ui.w.Error('顺丰同步超时')) : Promise.resolve())
  assert.ok(ui.$('.sf-connected-card'), 'connected card still rendered')
  assert.ok(ui.w.document.body.textContent.includes('顺丰速运已连接'))
  assert.ok(ui.w.document.body.textContent.includes('校园取件码通道已断开，可重新短信登录恢复'), 'MIMP dropped hint shown')

  await ui.click('同步顺丰包裹')
  await ui.wait(() => ui.state.toasts.some(x => x.err && x.msg === '顺丰同步超时'), 'sync error surfaced via error toast')
  assert.ok(!ui.state.toasts.some(x => x.msg === '顺丰包裹已同步'), 'no success toast when refresh rejects')

  failSync = false
  await ui.click('同步顺丰包裹')
  await ui.wait(() => ui.state.toasts.some(x => x.msg === '顺丰包裹已同步' && !x.err), 'success toast only on real success')
  ui.assertNoExternal()
  await ui.cleanup()
})
