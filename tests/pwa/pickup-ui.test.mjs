import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { BACKUP, emptyState, restore, STORAGE_KEY } from '../../pwa/data.js'
const cainiao = '/api/campus/pickup/identity?provider=cainiao'
const pdd = '/api/campus/pickup/identity?provider=pdd'
const live = (kind, content, ttl = 60000) => ({ identity: { kind, content, type: 'barcode', expireAt: Date.now() + ttl } })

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
    // Wall-clock budget (not iteration count): on Windows 10ms sleeps round up to ~15.6ms,
    // which used to give ~3.1s here and barely clear the 3s PDD QR poll, while Linux CI
    // timed out at exactly 2s. 6s comfortably covers the 3s poll on any runner.
    const deadline = Date.now() + 6000
    while (true) {
      if (errors.length) throw errors[0]
      const value = fn()
      if (value) return value
      if (Date.now() >= deadline) break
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
    login: { accounts: { ...summary('账号甲'), pickup: { taobao: { connected: true, nick: '账号甲' }, pdd: { connected: true } } } },
    '/api/pickup/pdd/packages': { items: [] },
    [cainiao]: () => slow.promise,
    [pdd]: () => live('pdd', 'PDD123456'),
  } })
  await ui.click('驿站身份码')
  await ui.login()
  await ui.wait(() => ui.calls(cainiao).length, 'first identity')
  await ui.click('拼多多')
  await ui.wait(() => ui.$('.pass-scan-text')?.textContent === 'PDD123456', 'PDD identity')
  slow.resolve(live('cainiao', 'STALE123'))
  await delay(20)
  assert.equal(ui.$('.pass-scan-text').textContent, 'PDD123456')
  assert.ok(!JSON.stringify(ui.saved()).includes('PDD123456'))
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

test('PickupPage shows transit tab with 运输中 badge and labels PDD timeout as 超时 instead of 已取出', async t => {
  const pendingItem = { ...parcel('1-1-1', 'YT1'), id: 'tb-T1' }
  const transitItem = { ...parcel('', 'YT2', 'pdd'), id: 'pdd-T2', transit: true }
  const timeoutItem = { ...parcel('', 'SF3', 'pdd'), id: 'pdd-T3', status: '已签收', statusText: '已超时/退回' }
  const ui = await mount(t, {
    initial: '账号甲',
    routes: {
      packages: { items: [pendingItem, transitItem, timeoutItem] },
      '/api/pickup/sf/packages': { items: [] },
      '/api/pickup/pdd/packages': { items: [] },
    },
  })
  await ui.wait(() => ui.codes().includes('1-1-1'), 'pending item visible on default tab')
  // Default 待取件 tab: only YT1, badges show 1 / 1 / 1.
  assert.deepEqual(ui.codes(), ['1-1-1'])
  const subtabs = () => [...ui.w.document.querySelectorAll('.pickup-subtabs button')]
  assert.deepEqual(subtabs().map(b => b.textContent.replace(/\s+/g, ' ').trim()), ['待取件 1', '运输中 1', '已签收 1'])
  assert.ok(!ui.w.document.body.textContent.includes('YT2'), 'transit parcel hidden from pending tab')

  // Click 运输中 tab: transit item visible with 运输中 label, 标记已取, no 亮码取件, not 已取出.
  await ui.click('运输中')
  await ui.wait(() => ui.w.document.body.textContent.includes('YT2'), 'transit item shown on transit tab')
  assert.deepEqual(ui.codes(), ['待入库 / 无取件码'])
  const transitCard = ui.$('.parcel-ticket')
  assert.equal(transitCard.querySelector('.ticket-done-state')?.textContent, '运输中')
  assert.ok(transitCard.textContent.includes('标记已取'))
  assert.ok(!transitCard.textContent.includes('已取出'))
  assert.equal(transitCard.querySelector('.ticket-act.primary'), null, 'in-transit card has no 亮码取件 button')

  // Done tab: timeout item badge says 超时, not 已取出.
  await ui.click('已签收')
  await ui.wait(() => ui.$('.ticket-done-state'), 'done badge')
  assert.equal(ui.$('.ticket-done-state').textContent, '超时')
  assert.ok(!ui.w.document.body.textContent.includes('已取出'))

  // Mark transit parcel as picked -> moves to 已签收 and persists a local override, never AppState.parcels.
  await ui.click('运输中')
  await ui.click(() => ui.$('.parcel-ticket .ticket-mark'))
  await ui.wait(() => !ui.w.document.body.textContent.includes('YT2'), 'marked transit item leaves 运输中 tab')
  await ui.click('已签收')
  await ui.wait(() => ui.w.document.body.textContent.includes('YT2'), 'marked transit item in 已签收')
  const ovrRaw = ui.w.localStorage.getItem('nishi.pwa.pickup.overrides.v1')
  assert.ok(ovrRaw && ovrRaw.includes('YT2'), 'local override recorded for transit pick')
  assert.ok(!ovrRaw.includes('PDD') && !ovrRaw.includes('多多'), 'override has no pickup code or station')
  assert.deepEqual(ui.saved().parcels, [], 'remote items never written into AppState.parcels')
})

test('marking remote picked/delete does not resurrect local SMS duplicate, and manual re-add resets both overrides', async t => {
  const localCopy = parcel('L-333', remote.trackingNo.toLowerCase(), 'local')
  const ui = await mount(t, { initial: '账号甲', parcels: [localCopy] })
  await ui.wait(() => ui.codes().includes(remote.code), 'remote synced and local duplicate hidden')
  assert.deepEqual(ui.codes(), [remote.code], 'only one pending card for the shared waybill')

  // Click 标记已取 explicitly on the REMOTE card (not :last-child local card).
  await ui.click(() => [...ui.w.document.querySelectorAll('.parcel-ticket')]
    .find(el => el.textContent.includes(remote.code))?.querySelector('.ticket-mark'))
  await ui.wait(() => ui.codes().length === 0, 'no pending duplicate after remote mark-picked')
  await ui.click('已签收')
  await ui.wait(() => ui.codes().includes(remote.code), 'remote shown once in 已签收')
  assert.deepEqual(ui.codes(), [remote.code], 'remote shown once in 已签收, local duplicate not listed')
  assert.deepEqual(ui.saved().parcels, [localCopy], 'AppState.parcels keeps untouched local SMS record')

  // Delete remote from 已签收 -> still no ghost local duplicate.
  await ui.click(() => ui.$('.parcel-ticket .ticket-del'))
  await ui.wait(() => ui.codes().length === 0, 'remote deleted')
  await ui.wait(() => ui.$('.pickup-empty-card'), 'empty state shown')
  assert.deepEqual(ui.codes(), [], 'deleted remote does not resurrect local SMS duplicate')
  const deletedOvr = JSON.parse(ui.w.localStorage.getItem('nishi.pwa.pickup.overrides.v1'))
  assert.ok(Object.values(deletedOvr.accounts).some(m => m.deleted[remote.trackingNo]), 'deleted override recorded')

  // Manual re-add of a previously picked+deleted waybill clears BOTH picked and deleted overrides
  // so the local entry is visible in 待取件 instead of staying hidden in localStorage.
  await ui.click('手动添码')
  await ui.input('.sheet-panel input[placeholder*="12-3"]', 'M-777')
  await ui.input('.sheet-panel input[placeholder="可选，用于对照核对"]', remote.trackingNo)
  await ui.click('保存到待取列表')
  await ui.wait(() => ui.codes().includes('M-777'), 're-added manual entry visible in 待取件 after reset')
  await ui.wait(() => ui.saved().parcels.some(p => p.code === 'M-777'), 're-added manual entry persisted to localStorage')
  const resetOvr = JSON.parse(ui.w.localStorage.getItem('nishi.pwa.pickup.overrides.v1'))
  for (const m of Object.values(resetOvr.accounts)) {
    assert.equal(m.deleted[remote.trackingNo] || 0, 0, 'deleted override cleared by reset')
    assert.equal(m.picked[remote.trackingNo] || 0, 0, 'picked override also cleared by reset')
  }
})

test('PICKUP-02: re-adding a previously picked or deleted waybill via SMS paste and batch import makes it visible in 待取件', async t => {
  // SMS text carries a real waybill via 单号: label so parcelKey matches the override key.
  const sms1 = '【菜鸟驿站】您的包裹取件码 8-2-1001 已到，单号: ZTO111111111111'
  const sms2 = '【顺丰速运】您的包裹取件码 5-3-2002 已到，单号: SF9988776655443322'
  const sms3 = '【中通快递】您的包裹取件码 6-4-3003 已到，单号: ZTO333333333333'
  const ui = await mount(t, { initial: '账号甲', routes: {
    packages: { items: [parcel('A-111', 'ZTO111111111111'), parcel('B-555', 'SF9988776655443322')] },
  } })
  await ui.wait(() => ui.codes().includes('A-111') && ui.codes().includes('B-555'), 'initial remote parcels synced')

  // 1. Mark ZTO111111111111 picked -> override.picked set.
  await ui.click(() => [...ui.w.document.querySelectorAll('.parcel-ticket')]
    .find(el => el.textContent.includes('A-111'))?.querySelector('.ticket-mark'))
  await ui.wait(() => !ui.codes().includes('A-111'), 'waybill 1 marked picked')

  // 2. Delete SF9988776655443322 -> override.deleted set (and removed from remote memory).
  await ui.click(() => [...ui.w.document.querySelectorAll('.parcel-ticket')]
    .find(el => el.textContent.includes('B-555'))?.querySelector('.ticket-del'))
  await ui.wait(() => !ui.codes().includes('B-555'), 'waybill 2 deleted')

  // 3. Paste SMS for the deleted waybill via quick input -> clears deleted so local card is visible.
  await ui.input('.pickup-omni input', sms2)
  await ui.click('存码')
  await ui.wait(() => ui.codes().includes('5-3-2002'), 'SMS re-add of deleted waybill visible in 待取件')
  assert.deepEqual(ui.codes(), ['5-3-2002'], 'picked waybill 1 still hidden until re-added')

  // 4. Re-sync remote: server still reports ZTO111111111111 as 待取件, but picked override keeps it in 已签收.
  await ui.click('同步驿站')
  await ui.wait(() => ui.calls('packages').length >= 2, 're-synced packages')
  await delay(50)
  assert.ok(!ui.codes().includes('A-111'), 'picked override still hides re-synced remote parcel before reset')

  // 5. Batch import SMS for that picked waybill -> 'reset' clears picked override, so remote 待取件 card reappears.
  //    ('undelete' alone would leave override.picked intact and A-111 hidden.)
  await ui.click('批量识别')
  await ui.input('.sheet-panel textarea', `${sms1}\n${sms3}`)
  await ui.click('识别并加入待取列表')
  await ui.wait(() => ui.codes().includes('A-111') && ui.codes().includes('6-4-3003'), 'batch re-add of picked waybill restores 待取件 card')
  const ovr = JSON.parse(ui.w.localStorage.getItem('nishi.pwa.pickup.overrides.v1'))
  for (const m of Object.values(ovr.accounts)) {
    assert.equal(m.picked['ZTO111111111111'] || 0, 0, 'picked override cleared by batch reset')
    assert.equal(m.deleted['SF9988776655443322'] || 0, 0, 'deleted override cleared by earlier SMS reset')
  }
  assert.ok(ui.saved().parcels.every(p => p.source === 'local'), 'only local SMS items saved to AppState.parcels')
})

test('quick waybill search and missing-code backfill only query SF for SF-prefixed waybills', async t => {
  const fullAccounts = {
    teaching: { connected: false }, xuexitong: { connected: false }, water: { connected: false },
    pickup: {
      taobao: { connected: true, nick: '账号甲' },
      sf: { connected: true, phone: '13800000000' },
      pdd: { connected: true, userId: 'pdd-1' },
    },
  }
  const ytItem = { ...parcel('', 'YT1234567890'), id: 'tb-yt' }
  const sfItem = { ...parcel('', 'SF123456789012'), id: 'tb-sf' }
  const ui = await mount(t, {
    routes: {
      '/api/bootstrap': { accounts: fullAccounts },
      packages: { items: [ytItem, sfItem] },
      search: { item: null },
      '/api/pickup/sf/packages': { items: [] },
      '/api/pickup/pdd/packages': { items: [] },
      '/api/pickup/pdd/search': { item: null },
      '/api/pickup/sf/search': { item: null },
    },
  })
  await ui.wait(() => ui.codes().length >= 2, 'missing-code parcels synced')
  // Backfill for YT1234567890 queries PDD only; SF123456789012 queries both.
  await ui.wait(() => ui.calls('/api/pickup/pdd/search').some(r => r.body?.trackingNo === 'YT1234567890')
    && ui.calls('/api/pickup/pdd/search').some(r => r.body?.trackingNo === 'SF123456789012'), 'backfill PDD queries')
  await ui.wait(() => ui.calls('/api/pickup/sf/search').length > 0, 'backfill SF query for SF waybill')
  assert.equal(ui.calls('/api/pickup/sf/search').some(r => r.body?.trackingNo === 'YT1234567890'), false, 'backfill skips SF for non-SF waybill')
  assert.equal(ui.calls('/api/pickup/sf/search').some(r => r.body?.trackingNo === 'SF123456789012'), true, 'backfill queries SF for SF waybill')

  // Quick search for YT waybill: taobao + pdd called, SF search NOT called for YT.
  const sfBaseline = ui.calls('/api/pickup/sf/search').length
  const pddBaseline = ui.calls('/api/pickup/pdd/search').length
  await ui.input('.pickup-omni input', 'YT1234567890')
  await ui.click('查询')
  await ui.wait(() => ui.calls('/api/pickup/pdd/search').length > pddBaseline, 'quick search queried PDD for YT')
  await delay(30)
  assert.equal(ui.calls('/api/pickup/sf/search').length, sfBaseline, 'quick search does NOT call SF search for YT waybill')

  // Quick search for SF waybill: SF search IS called.
  await ui.input('.pickup-omni input', 'SF123456789012')
  await ui.click('查询')
  await ui.wait(() => ui.calls('/api/pickup/sf/search').some(r => r.body?.trackingNo === 'SF123456789012'), 'quick search calls SF for SF waybill')
})

test('legacy SF login still syncs parcels but exposes no SF or Taobao identity or outbound links', async t => {
  const accounts = summary()
  accounts.pickup.sf = { connected: true, hasYjy: true }
  const ui = await mount(t, { sf: '1234567890', routes: {
    '/api/bootstrap': { accounts },
    '/api/pickup/sf/packages': { items: [parcel('SF-35', 'SF123456789012', 'sf')] },
  } })
  await ui.wait(() => ui.codes().includes('SF-35'), 'SF parcel visible')
  assert.equal(ui.$('.pickup-page a[href]'), null)
  await ui.click('驿站身份码')
  assert.deepEqual([...ui.w.document.querySelectorAll('.id-plat-btn')].map(b => b.textContent), ['菜鸟驿站', '拼多多'])
  assert.equal(ui.$('.pickup-page a[href]'), null)
  assert.equal(ui.calls('/api/pickup/sf/identity').length, 0)
  await ui.click('顺丰已连')
  await ui.click(() => [...ui.w.document.querySelectorAll('button[role="tab"]')].find(b => b.textContent.includes('顺丰')))
  await ui.wait(() => ui.$('.sf-connected-card'), 'SF account')
  assert.equal(ui.$('.sf-seg-section'), null)
  assert.equal(ui.buttons('更新身份静态段'), undefined)
})

test('live Cainiao barcode renews in fullscreen, hides in background and clears on account switch', async t => {
  let n = 0
  const ui = await mount(t, { initial: '账号甲', routes: {
    [cainiao]: () => live('cainiao', 'CN12345' + ++n, n === 1 ? 1300 : 60000),
  } })
  await ui.wait(() => ui.codes().includes(remote.code), 'logged in')
  assert.equal(n, 0)
  await ui.click('驿站身份码')
  await ui.click('全屏亮码')
  const check = async code => {
    await ui.wait(() => ui.$('.bright-pass-val')?.textContent === code, 'updated fullscreen text')
    assert.equal(ui.$('.bright-pass-code svg').getAttribute('aria-label'), '条形码 ' + code)
    assert.equal(ui.$('.pass-scan-text').textContent, code)
  }
  await check('CN123451')
  await check('CN123452')
  ui.w.dispatchEvent(new ui.w.Event('pagehide'))
  await ui.wait(() => !ui.$('.bright-pass-code svg') && !ui.$('.pass-scan-text'), 'hidden code cleared')
  ui.w.dispatchEvent(new ui.w.Event('pageshow'))
  await check('CN123453')
  ui.w.dispatchEvent(new ui.w.StorageEvent('storage', { key: 'nishi.pwa.pickup.change', newValue: 'reset:test' }))
  await ui.wait(() => !ui.$('.bright-pass-overlay') && !ui.$('.pass-scan-text'), 'session cleared')
  assert.ok(!JSON.stringify(ui.saved()).includes('CN12345'))
})

test('expired PDD credentials offer a new login without disconnecting Cainiao', async t => {
  const accounts = summary('账号甲')
  accounts.pickup.pdd = { connected: true }
  const ui = await mount(t, { routes: {
    '/api/bootstrap': { accounts },
    '/api/pickup/pdd/packages': { items: [] },
    [cainiao]: () => live('cainiao', 'CN909090'),
    [pdd]: () => Response.json({ ok: false, code: 'SESSION_EXPIRED' }, { status: 401 }),
  } })
  await ui.click('驿站身份码')
  await ui.wait(() => ui.$('.pass-scan-text'), 'Cainiao loaded')
  await ui.click('拼多多')
  await ui.wait(() => ui.buttons('扫码登录拼多多'), 'PDD disconnected')
  assert.equal(ui.$('.pass-scan-text'), null)
  await ui.click('菜鸟驿站')
  await ui.wait(() => ui.$('.pass-scan-text')?.textContent === 'CN909090', 'Cainiao still connected')
})

test('PICKUP-06: PDD connect in PddAccountCard and modal does not fire stale-session sync; PDD manual sync toasts error on failure', async t => {
  const pddDisconnected = {
    teaching: { connected: false }, xuexitong: { connected: false }, water: { connected: false },
    pickup: { taobao: { connected: false }, sf: { connected: false }, pdd: { connected: false } },
  }
  const pddConnected = {
    teaching: { connected: false }, xuexitong: { connected: false }, water: { connected: false },
    pickup: { taobao: { connected: false }, sf: { connected: false }, pdd: { connected: true, userId: 'u-99' } },
  }
  let failPdd = true
  const ui = await mount(t, { routes: {
    '/api/bootstrap': { accounts: pddDisconnected },
    '/api/pickup/pdd/qr/start': { qrContent: 'https://mobile.yangkeduo.com/down_scan.html?secret_key=test', expireInSec: 120 },
    '/api/pickup/pdd/qr/poll': { status: 'connected', accounts: pddConnected },
    '/api/pickup/pdd/packages': () => failPdd
      ? Response.json({ ok: false, error: '多多驿站繁忙' }, { status: 502 })
      : { items: [{ source: 'pdd', code: 'P-123', carrier: '极兔速递', station: '多多驿站', trackingNo: 'JT1234567890', status: '待取件', receivedAt: 2000 }] },
  } })

  // Open account sheet -> PDD tab -> QR login (PddLoginModal default poll interval is 3s).
  await ui.click('绑定账号')
  await ui.click(() => [...ui.w.document.querySelectorAll('button[role="tab"]')].find(b => b.textContent.includes('拼多多')))
  await ui.click('扫码登录拼多多')
  await ui.wait(() => ui.$('.pdd-modal-backdrop'), 'PDD QR modal open')
  await ui.wait(() => ui.$('.pickup-acct-pill')?.textContent === '多多已连', 'PDD session connected (session change closes acct sheet)')
  await ui.wait(() => ui.calls('/api/pickup/pdd/packages').length >= 1, 'auto syncExtras on session change')
  await delay(100)
  assert.equal(ui.calls('/api/pickup/pdd/packages').length, 1, 'connect triggers only the automatic session sync, no redundant manual sync')

  // Reopen account sheet -> PDD tab for manual sync tests.
  await ui.click('多多已连')
  await ui.click(() => [...ui.w.document.querySelectorAll('button[role="tab"]')].find(b => b.textContent.includes('拼多多')))
  await ui.wait(() => ui.$('.pdd-account-actions')?.textContent.includes('同步多多驿站'), 'PDD card shows connected sync button')

  // Manual 同步多多驿站 while PDD packages endpoint fails -> error toast, NEVER success toast.
  const findToast = (text, errOnly = false) =>
    [...ui.w.document.querySelectorAll('.island-toast')].find(el => el.textContent.includes(text) && (!errOnly || el.classList.contains('err')))
  await ui.click('同步多多驿站')
  await ui.wait(() => findToast('多多驿站繁忙', true), 'PDD sync failure toast shown')
  assert.ok(!findToast('多多驿站包裹已同步'), 'no false success toast on failed PDD sync')

  // Now let sync succeed -> manual sync toasts success and parcel appears.
  failPdd = false
  await ui.click('同步多多驿站')
  await ui.wait(() => [...ui.w.document.querySelectorAll('.island-toast')].some(el => el.textContent.includes('多多驿站包裹已同步')), 'PDD success toast on real success')
  assert.ok(ui.codes().includes('P-123'), 'synced PDD parcel visible')
})

test('PICKUP-06: SfHub manual 同步顺丰包裹 wired to PickupPage syncConnectedParcels surfaces error, not 顺丰包裹已同步', async t => {
  const sfAccounts = {
    teaching: { connected: false }, xuexitong: { connected: false }, water: { connected: false },
    pickup: { taobao: { connected: false }, sf: { connected: true, phone: '13800000000' }, pdd: { connected: false } },
  }
  let failSf = true
  const ui = await mount(t, { routes: {
    '/api/bootstrap': { accounts: sfAccounts },
    '/api/pickup/sf/packages': () => failSf
      ? Response.json({ ok: false, error: '顺丰接口超时' }, { status: 502 })
      : { items: [parcel('SF-99', 'SF123456789012', 'sf')] },
  } })
  await ui.click(() => ui.$('.pickup-acct-pill'))
  await ui.click(() => [...ui.w.document.querySelectorAll('button[role="tab"]')].find(b => b.textContent.includes('顺丰')))
  await ui.wait(() => ui.$('.sf-connected-card'), 'SfHub connected card rendered')

  await ui.click('同步顺丰包裹')
  await ui.wait(() => [...ui.w.document.querySelectorAll('.island-toast')].some(el => el.classList.contains('err') && el.textContent.includes('顺丰接口超时')), 'SF failure error toast from PickupPage sync callback')
  assert.ok(![...ui.w.document.querySelectorAll('.island-toast')].some(el => el.textContent.includes('顺丰包裹已同步')), 'no 顺丰包裹已同步 success toast on failure')

  failSf = false
  await ui.click('同步顺丰包裹')
  await ui.wait(() => [...ui.w.document.querySelectorAll('.island-toast')].some(el => el.textContent.includes('顺丰包裹已同步')), 'SF success toast on real success')
  await ui.wait(() => ui.codes().includes('SF-99'), 'SF parcel rendered after successful manual sync')
})
