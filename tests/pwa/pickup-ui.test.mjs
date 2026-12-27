import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { BACKUP, emptyState, restore, STORAGE_KEY } from '../../pwa/data.js'
import { buildSfIdentityCode } from '../../pwa/pickup.js'

// Run the real Preact entry point, including the router, fetch adapter and sheets.
// No HTTP connections, real SMS, cookies, or identity codes are used.
const require = createRequire(new URL('../../pwa/package.json', import.meta.url))
const { JSDOM, VirtualConsole } = require('jsdom')
const { buildSync } = require('esbuild')
const app = buildSync({
  absWorkingDir: fileURLToPath(new URL('../../pwa/', import.meta.url)),
  entryPoints: ['src/main.tsx'],
  bundle: true, write: false, platform: 'browser', format: 'iife',
  jsx: 'automatic', jsxImportSource: 'preact',
  loader: { '.css': 'empty', '.png': 'empty', '.webp': 'empty' },
  define: { 'import.meta.env.PROD': 'false' },
}).outputFiles[0].text

const prefix = '/api/pickup/taobao/'
const summary = nick => ({
  teaching: { connected: false }, xuexitong: { connected: false }, water: { connected: false },
  pickup: { taobao: nick ? { connected: true, nick } : { connected: false } },
})
const parcel = (code, trackingNo, source = 'taobao') => ({
  source, code, carrier: '快递', station: '测试驿站', trackingNo, status: '待取件', receivedAt: 1000,
})
const remote = parcel('A-111', 'ZTO111111111111')
const manual = parcel('M-222', 'ZTO222222222222', 'local')
const choices = [{ uniqId: 'first', nick: '账号甲' }, { uniqId: 'second', nick: '账号乙' }]

async function mount(t, { initial = '', parcels = [], routes = {}, sf = '' } = {}) {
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
  w.scrollTo = w.HTMLElement.prototype.scrollTo = () => {}
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  w.TextEncoder = TextEncoder
  w.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...emptyState(), onboarded: true, parcels }))
  if (sf) w.localStorage.setItem('nishi.pwa.sfStaticSeg', sf)
  const requests = []
  w.fetch = async (url, init) => {
    const name = url.startsWith(prefix) ? url.slice(prefix.length) : url
    const body = init.body && JSON.parse(init.body)
    requests.push({ name, body })
    const reply = routes[name] ?? ({
      '/api/bootstrap': { accounts: summary(initial) }, login: { accounts: summary('账号甲') },
      select: { accounts: summary('账号乙') }, logout: { accounts: summary() }, packages: { items: [remote] },
    })[name]
    if (!reply) {
      errors.push(new Error('Unexpected fetch ' + url))
      return Response.json({ ok: false }, { status: 500 })
    }
    const data = typeof reply === 'function' ? await reply(body) : reply
    return data instanceof Response ? data : Response.json({ ok: true, ...data })
  }
  const $ = sel => w.document.querySelector(sel)
  const buttons = text => [...w.document.querySelectorAll('button')].find(b => b.textContent.includes(text))
  const calls = name => requests.filter(r => r.name === name)
  const wait = async (fn, label) => {
    for (let i = 0; i < 200; i++) {
      if (errors.length) throw errors[0]
      const value = fn()
      if (value) return value
      await delay(10)
    }
    assert.fail('Timed out waiting for ' + label + '. Requests: ' + requests.map(r => r.name).join(', '))
  }
  const click = async label => {
    const btn = await wait(() => {
      const el = typeof label === 'string' ? buttons(label) : label()
      return el && !el.disabled && el
    }, String(label))
    btn.click()
    await delay(0)
  }
  const input = async (selector, value) => {
    const el = await wait(() => $(selector), selector)
    el.value = value
    el.dispatchEvent(new w.Event('input', { bubbles: true }))
    await delay(0)
  }
  const login = async () => {
    await click('绑定账号')
    await input('input[autocomplete="one-time-code"]', '1234')
    await click('登录并同步菜鸟包裹')
  }
  const navigate = async route => {
    w.location.hash = route
    await new Promise(resolve => w.addEventListener('hashchange', resolve, { once: true }))
    await delay(0)
  }
  const saved = () => JSON.parse(w.localStorage.getItem(STORAGE_KEY))
  const codes = () => [...w.document.querySelectorAll('.ticket-code-btn')].map(b => b.textContent.trim())
  w.eval(app)
  await wait(() => calls('/api/bootstrap').length && $('.pickup-acct-pill'), 'bootstrap')
  return { w, $, buttons, click, input, login, navigate, calls, wait, saved, codes }
}

test('multi-account login requires an explicit choice before connecting and syncing once', async t => {
  const ui = await mount(t, { routes: { login: { needsAccountSelect: true, accounts: choices } } })
  await ui.login()
  await ui.wait(() => ui.buttons('账号乙'), 'account choices')
  assert.equal(ui.$('.pickup-acct-pill').textContent, '绑定账号')
  assert.equal(ui.calls('packages').length, 0)
  await ui.click('账号乙')
  await ui.wait(() => ui.codes().includes(remote.code), 'selected account parcels')
  assert.deepEqual(ui.calls('select')[0].body, { uniqId: 'second' })
  assert.equal(ui.calls('packages').length, 1)
  assert.equal(ui.$('.pickup-acct-pill').textContent, '账号乙')
})

test('single-account login fetches packages immediately and never persists them', async t => {
  const ui = await mount(t, { parcels: [manual] })
  await ui.login()
  await ui.wait(() => ui.codes().includes(remote.code), 'automatic sync')
  assert.equal(ui.calls('packages').length, 1)
  assert.deepEqual(ui.codes(), [remote.code, manual.code])
  await ui.click(() => ui.$('.pickup-acct-pill'))
  await ui.click('退出账号')
  assert.deepEqual(ui.codes(), [manual.code])
  assert.equal(ui.$('.sheet-panel'), null)
  assert.deepEqual(ui.saved().parcels, [manual])
})

test('pending ticket primary action opens fullscreen pickup pass while marking taken is secondary', async t => {
  const ui = await mount(t, { parcels: [manual] })
  await ui.wait(() => ui.codes().includes(manual.code), 'manual parcel visible')
  const primary = ui.$('.parcel-ticket .ticket-act.primary')
  assert.match(primary.textContent, /亮码/)
  assert.match(ui.$('.parcel-ticket .ticket-mark').textContent, /标记已取/)
  await ui.click(() => ui.$('.parcel-ticket .ticket-act.primary'))
  await ui.wait(() => ui.$('.bright-pass-overlay'), 'fullscreen pass opened')
  assert.equal(ui.$('.bright-pass-val').textContent, manual.code)
  await ui.click(() => ui.$('.bright-pass-close'))
  await ui.wait(() => !ui.$('.bright-pass-overlay'), 'fullscreen pass closed')
  await ui.click(() => ui.$('.parcel-ticket .ticket-mark'))
  await ui.wait(() => !ui.codes().includes(manual.code), 'marked parcel leaves pending list')
  await ui.click('已签收')
  await ui.wait(() => ui.$('.parcel-ticket .ticket-done-state'), 'done tab state label')
  assert.equal(ui.$('.parcel-ticket .ticket-done-state')?.textContent, '已取出')
  await ui.wait(() => ui.saved().parcels?.[0]?.status === '已签收', 'persisted taken status')
})

test('malformed responses and verification errors keep the login sheet open without syncing', async t => {
  const replies = [
    { needsAccountSelect: true, accounts: [] },
    { needsAccountSelect: true, accounts: summary('无效') },
    { accounts: summary() },
    { ok: false, riskCheck: true, error: '请完成安全验证' },
  ]
  const ui = await mount(t, { routes: { login: () => replies.shift() } })
  await ui.click('绑定账号')
  await ui.input('input[autocomplete="one-time-code"]', '1234')
  const attempts = replies.length
  for (let i = 0; i < attempts; i++) {
    await ui.click('登录并同步菜鸟包裹')
    assert.ok(ui.$('.island-toast.err'))
    assert.ok(ui.$('.sheet-panel'))
    assert.equal(ui.$('.pickup-acct-pill').textContent, '绑定账号')
  }
  assert.equal(ui.calls('login').length, attempts)
  assert.equal(ui.calls('packages').length, 0)
  assert.match(ui.$('.island-toast').textContent, /安全验证/)
})

test('an imported session syncs once and a failed initial fetch can be retried', async t => {
  let tries = 0
  const ui = await mount(t, { routes: {
    cookie: { accounts: summary('账号甲') },
    packages: () => ++tries === 1 ? { ok: false, error: '网络繁忙' } : { items: [remote] },
  } })
  await ui.click('绑定账号')
  await ui.click('Cookie 导入')
  await ui.input('textarea', 'synthetic-test-only')
  await ui.click('验证并连接账号')
  await ui.wait(() => ui.$('[role="alert"]'), 'sync error')
  assert.match(ui.$('[role="alert"]').textContent, /网络繁忙/)
  assert.equal(tries, 1)
  await ui.click('重新同步')
  await ui.wait(() => ui.codes().includes(remote.code), 'retry result')
  assert.equal(tries, 2)
  assert.equal(ui.$('[role="alert"]'), null)
})

test('restored login, waybill search, backup export and profile logout preserve local entries', async t => {
  const localCopy = parcel('L-333', remote.trackingNo.toLowerCase(), 'local')
  const result = parcel('B-444', 'SF123456789012')
  const ui = await mount(t, { initial: '账号甲', parcels: [manual, localCopy], routes: {
    search: { item: result },
  } })
  await ui.wait(() => ui.codes().includes(remote.code), 'restored login sync')
  assert.deepEqual(ui.codes(), [remote.code, manual.code])
  await ui.input('.pickup-omni input', result.trackingNo)
  await ui.click('查询')
  await ui.wait(() => ui.codes().includes(result.code), 'waybill result')
  assert.deepEqual(ui.codes(), [result.code, remote.code, manual.code])
  await ui.click(() => ui.$('.parcel-ticket:last-child .ticket-mark'))
  assert.deepEqual(ui.codes(), [result.code, remote.code])
  await ui.navigate('home')
  assert.match(ui.buttons('快递取件').textContent, /2 件待取/)
  await ui.navigate('profile')
  let backup
  ui.w.URL.createObjectURL = blob => { backup = blob; return 'blob:test' }
  ui.w.URL.revokeObjectURL = () => {}
  ui.w.HTMLAnchorElement.prototype.click = () => {}
  await ui.click('导出本地备份')
  const exported = JSON.parse(await backup.text())
  const local = [{ ...manual, status: '已签收' }, localCopy]
  assert.deepEqual(exported.parcels, local)
  assert.deepEqual(ui.saved().parcels, local)
  await ui.navigate('accounts')
  await ui.click('退出')
  await ui.navigate('home')
  assert.match(ui.buttons('快递取件').textContent, /1 件待取/)
  await ui.navigate('pickup')
  assert.deepEqual(ui.codes(), [localCopy.code])
  assert.equal(ui.calls('packages').length, 1)
  assert.equal(ui.calls('logout').length, 1)
})

test('an old account response arriving after logout and new login is discarded', async t => {
  const first = Promise.withResolvers()
  let tries = 0
  const next = parcel('B-222', 'SF222222222222')
  const ui = await mount(t, { initial: '账号甲', routes: {
    login: { accounts: summary('账号乙') },
    packages: () => ++tries === 1 ? first.promise : { items: [next] },
  } })
  await ui.wait(() => tries === 1, 'first account request')
  await ui.click('账号甲')
  await ui.click('退出账号')
  await ui.login()
  await ui.wait(() => ui.codes().includes(next.code), 'second account parcels')
  first.resolve({ items: [remote] })
  await delay(20)
  assert.equal(ui.$('.pickup-acct-pill').textContent, '账号乙')
  assert.deepEqual(ui.codes(), [next.code])
  assert.deepEqual(ui.saved().parcels, [])
})

test('a new session with the same display name cannot inherit parcels if its sync fails', async t => {
  let tries = 0
  const ui = await mount(t, { initial: '同名账号', parcels: [manual], routes: {
    packages: () => ++tries === 1 ? { items: [remote] } : { ok: false, error: '暂时不可用' },
  } })
  await ui.wait(() => ui.codes().includes(remote.code), 'original parcels')
  ui.w.dispatchEvent(new ui.w.StorageEvent('storage', { key: 'nishi.pwa.pickup.change', newValue: 'login:test' }))
  await ui.wait(() => ui.$('[role="alert"]'), 'new session error')
  assert.deepEqual(ui.codes(), [manual.code])
  assert.equal(tries, 2)
})

test('login on the identity tab loads both services and ignores an older identity reply', async t => {
  const slow = Promise.withResolvers()
  const ui = await mount(t, { routes: {
    'identity?kind=cainiao': () => slow.promise,
    'identity?kind=taobao': { identity: {
      type: 'qr', kind: 'taobao', content: 'TEST-QR', label: '测试身份码', expireAt: Date.now() + 60000,
    } },
  } })
  await ui.click('驿站身份码')
  await ui.login()
  await ui.wait(() => ui.calls('identity?kind=cainiao').length, 'first identity')
  await ui.click('淘宝身份码')
  await ui.wait(() => ui.$('.pass-scan-text')?.textContent === 'TEST-QR', 'QR identity')
  slow.resolve({ identity: { type: 'barcode', kind: 'cainiao', content: 'STALE' } })
  await delay(20)
  assert.equal(ui.$('.pass-scan-text').textContent, 'TEST-QR')
  await ui.click('包裹取件')
  await ui.wait(() => ui.codes().includes(remote.code), 'synced parcels')
  assert.equal(ui.calls('packages').length, 1)
})

test('a logout in another tab dismisses the open pickup code and clears the home count', async t => {
  const ui = await mount(t, { initial: '账号甲' })
  await ui.wait(() => ui.codes().includes(remote.code), 'synced parcels')
  await ui.click('条码预览')
  await ui.click('二维码')
  await ui.click('全屏亮码')
  assert.ok(ui.$('.bright-pass-code .pickup-qr-svg'))
  assert.equal(ui.$('.bright-pass-val').textContent, remote.code)
  ui.w.dispatchEvent(new ui.w.StorageEvent('storage', { key: 'nishi.pwa.pickup.change', newValue: 'reset:test' }))
  await ui.wait(() => !ui.$('.bright-pass-overlay'), 'fullscreen closed')
  assert.deepEqual(ui.codes(), [])
  assert.equal(ui.$('.pickup-acct-pill').textContent, '绑定账号')
  await ui.navigate('home')
  assert.doesNotMatch(ui.buttons('快递取件').textContent, /件待取|已连/)
})

test('an expired pickup session clears previously visible codes without a retry loop', async t => {
  let tries = 0
  const ui = await mount(t, { initial: '账号甲', routes: {
    packages: () => ++tries === 1 ? { items: [remote] } : Response.json({ ok: false }, { status: 401 }),
  } })
  await ui.wait(() => ui.codes().length, 'synced parcels')
  await ui.click('同步驿站')
  await ui.wait(() => ui.buttons('绑定账号'), 'expired session')
  assert.deepEqual(ui.codes(), [])
  assert.equal(tries, 2)
  assert.equal(ui.calls('/api/bootstrap').length, 1)
})

test('legacy storage and backups cannot restore remote parcels', async t => {
  const parcels = [remote, { ...remote, source: undefined, id: 'tb:old' }, manual]
  const ui = await mount(t, { parcels })
  assert.deepEqual(ui.codes(), [manual.code])
  assert.deepEqual(ui.saved().parcels, [manual])
  assert.deepEqual(restore({ ...emptyState(), format: BACKUP, parcels }).parcels, [manual])
})

test('SF fullscreen barcode and text stay in sync on the next tick and when resuming', async t => {
  const sf = '0000000123'
  const ui = await mount(t, { sf })
  let seconds = 1800000000
  ui.w.Date.now = () => seconds * 1000
  await ui.click('驿站身份码')
  await ui.click('顺丰身份码')
  await ui.click('全屏亮码')
  const check = async () => {
    const code = buildSfIdentityCode(seconds, sf)
    await ui.wait(() => ui.$('.bright-pass-val')?.textContent === code, 'updated fullscreen text')
    assert.equal(ui.$('.bright-pass-code svg').getAttribute('aria-label'), '条形码 ' + code)
    assert.equal(ui.$('.pass-scan-text').textContent, code)
  }
  await check()
  seconds++
  await check()
  seconds += 180
  ui.w.document.dispatchEvent(new ui.w.Event('visibilitychange'))
  await delay(0)
  assert.equal(ui.$('.bright-pass-val').textContent, buildSfIdentityCode(seconds, sf))
  await check()
})
