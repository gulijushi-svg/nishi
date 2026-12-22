import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import test from 'node:test'
import { root, useHostKits } from '../integration/host-kits.mjs'

const dir = new URL('features/services/', root)
const hooks = useHostKits({})
const model = await import(new URL('pickup/PickupModels.ts', dir))
const identity = await import(new URL('PickupIdentity.ts', dir))
const code = await import(new URL('PickupCode.ts', dir))
hooks.deregister()

// Drive the same lifecycle methods and promises ArkUI uses, with no device or accounts.
function component(name, dependencies) {
  const source = readFileSync(new URL('pickup/' + name + '.ets', dir), 'utf8')
  const start = source.indexOf('export struct ' + name)
  const methods = source.slice(start, source.indexOf('  @Builder', start))
    .replace('export struct', 'class')
    .replace(/@Prop (?:@Watch\('[a-zA-Z]+'\) )?|@State /g, '') + '}'
  const context = { ...identity, ...model, ...code, ...dependencies }
  return Function(...Object.keys(context), stripTypeScriptTypes(methods) + '\nreturn new ' + name + '()')(...Object.values(context))
}

const settle = () => new Promise(resolve => setImmediate(resolve))
function switchTo(panel, active) {
  panel.active = active
  panel.activityChanged()
}

function fixture(t, entry = 'taobao') {
  const cred = new model.PickupCredential('taobao', '', {}, 17)
  const requests = []
  const notices = []
  const checked = []
  const pending = () => new Promise((resolve, reject) => requests.push({ resolve, reject }))
  const session = {
    credentials: { taobao: cred },
    taobao: { fetchIdentityCode: pending, fetchCainiaoOutbound: pending },
    isSigned: () => true,
    markChecked: (_, ok) => checked.push(ok)
  }
  const panel = component('PickupIdentityPanel', { pickupSession: session })
  Object.assign(panel, {
    entry, owner: cred.capturedAt, active: true,
    getUIContext: () => ({ getPromptAction: () => ({ showToast: event => notices.push(event.message) }) })
  })
  panel.aboutToAppear()
  t.after(() => panel.aboutToDisappear())
  const result = (content, ttl = 60000) => new model.PickupIdentityCode('taobao', 'QR', content, Date.now() + ttl)
  return { panel, requests, notices, checked, session, result }
}

test('rapid switches reuse one request and the same unexpired native code', async t => {
  const { panel, requests, checked, result } = fixture(t)
  assert.equal(requests.length, 1)
  for (let i = 0; i < 10; i++) {
    switchTo(panel, false)
    switchTo(panel, true)
  }
  switchTo(panel, false)
  assert.equal(requests.length, 1)
  const first = result('DEMO-NATIVE')
  requests[0].resolve(first)
  await settle()
  switchTo(panel, true)
  assert.equal(requests.length, 1)
  assert.equal(panel.code, first)
  assert.deepEqual(checked, [true])
  assert.equal(panel.loading, false)
})

test('background expiry discards pixels without fetching, resuming refreshes once, foreground expiry renews', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100 })
  const { panel, requests, result } = fixture(t)
  requests[0].resolve(result('DEMO-1', 800))
  await settle()
  switchTo(panel, false)
  t.mock.timers.tick(800)
  assert.equal(panel.code, undefined)
  assert.equal(requests.length, 1)
  switchTo(panel, true)
  switchTo(panel, true)
  assert.equal(requests.length, 2)
  requests[1].resolve(result('DEMO-2', 900))
  await settle()
  t.mock.timers.tick(900)
  assert.equal(panel.code, undefined)
  assert.equal(requests.length, 3)
  panel.aboutToDisappear()
  requests[2].resolve(result('DEMO-3'))
  await settle()
  assert.equal(panel.code, undefined)
  assert.equal(panel.liveRefreshTimer, -1)
})

test('manual refresh keeps the existing code during a request and on transient failure, only until its deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 200 })
  const { panel, requests, notices, result } = fixture(t)
  const first = result('DEMO-1', 800)
  requests[0].resolve(first)
  await settle()
  panel.fetchCode()
  panel.fetchCode()
  assert.equal(requests.length, 2)
  assert.equal(panel.code, first)
  requests[1].reject(new Error('offline'))
  await settle()
  assert.equal(panel.code, first)
  assert.equal(notices.length, 1)
  t.mock.timers.tick(800)
  assert.equal(panel.code, undefined)
  requests[2].resolve(result('DEMO-LATE', -10))
  await settle()
  assert.equal(panel.code, undefined)
  assert.match(panel.error, /过期/)
})

test('neither success nor a stale relogin result can affect a replacement account', async t => {
  for (const rejected of [false, true]) {
    const { panel, requests, result, checked, session } = fixture(t)
    session.credentials.taobao = new model.PickupCredential('taobao', '', {}, 18)
    if (rejected) requests[0].reject(new model.PickupPlatformError('need_relogin', 'taobao', 'expired'))
    else requests[0].resolve(result('DEMO-OLD'))
    await settle()
    assert.equal(panel.code, undefined)
    assert.equal(panel.inline, false)
    assert.deepEqual(checked, [])
    assert.equal(panel.liveRefreshTimer, -1)
    assert.equal(panel.error, '')
  }
})

test('Cainiao falls back to the official page once, retries native access only on demand', async t => {
  const { panel, requests, result } = fixture(t, 'cainiao')
  requests[0].reject(new model.PickupPlatformError('need_activate', 'taobao', '', 'CHECK_WEB'))
  await settle()
  assert.equal(panel.inline, true)
  switchTo(panel, false)
  switchTo(panel, true)
  assert.equal(requests.length, 1)
  panel.fetchCode()
  assert.equal(panel.inline, true)
  requests[1].resolve(result('DEMO-CN'))
  await settle()
  assert.equal(panel.inline, false)
  assert.equal(panel.code.content, 'DEMO-CN')
})

test('expired credentials drop the old code and failed refresh cannot restore it', async t => {
  const { panel, requests, checked, result } = fixture(t)
  requests[0].resolve(result('DEMO-A'))
  await settle()
  panel.fetchCode()
  requests[1].reject(new model.PickupPlatformError('need_relogin', 'taobao', 'invalid'))
  await settle()
  assert.equal(panel.code, undefined)
  assert.equal(panel.inline, false)
  assert.deepEqual(checked, [true, false])
  assert.equal(panel.liveRefreshTimer, -1)
})

test('hiding an inline page stops polling, restores brightness and resumes without a navigation', async t => {
  const uri = identity.identityOfficialPage('cainiao')
  const calls = []
  let bootstrapCount = 0
  const controller = {
    loadUrl: () => calls.push('open'),
    stop: () => calls.push('stop'),
    getUrl: () => uri,
    runJavaScript: async script => {
      if (script === identity.CAINIAO_PHASE_PROBE) return 'ready'
      bootstrapCount++
      return ''
    }
  }
  const view = component('InlineCainiaoCard', {
    CAINIAO_URL: uri, webview: { WebviewController: class {} },
    util: { TextDecoder: { create: () => ({ decodeToString: raw => raw.toString('utf8') }) } },
    pickupSession: { credentials: {} }, enablePickupWebCookies: () => {}
  })
  t.after(() => view.aboutToDisappear())
  const resourceManager = { getRawFileContent: async () => Buffer.from('fixture') }
  Object.assign(view, { controller, webReady: true, getUIContext: () => ({ getHostContext: () => ({ resourceManager }) }),
    onBrightChange: on => calls.push(on) })
  view.aboutToAppear()
  view.pageEnded(uri)
  await settle()
  assert.equal(view.loading, false)
  view.toggleBright()
  switchTo(view, false)
  assert.deepEqual(calls, [true, false])
  assert.equal(view.probe, -1)
  assert.equal(view.deadline, -1)
  switchTo(view, true)
  await settle()
  assert.equal(view.loading, false)
  assert.equal(view.bright, false)
  assert.equal(bootstrapCount, 1)
  assert.deepEqual(calls, [true, false])
  view.reloadPage()
  assert.equal(view.loading, true)
  assert.deepEqual(calls, [true, false, 'open'])
})

function createPage(host) {
  const page = readFileSync(new URL('PickupPage.ets', dir), 'utf8')
  const start = page.indexOf('export struct PickupPage')
  const source = page.slice(start, page.indexOf('  @Builder', start))
    .replace('export struct', 'class')
    .replace(/@(?:Prop|State|StorageLink\('[^']+'\)|StorageProp\('[^']+'\)) (?:@Watch\('[a-zA-Z]+'\) )?/g, '')
    .replace(/  private antiCtrl:[\s\S]*?  aboutToAppear\(/, '  aboutToAppear(') + '}'
  const session = { credentials: { taobao: { capturedAt: 5 } }, isSigned: key => key === 'taobao', needsRelogin: () => false }
  const context = {
    ...identity, PICKUP_PLATFORMS: model.PICKUP_PLATFORMS, pickupSession: session, window: { getLastWindow: async () => host },
    saveIdentityChoice: async () => {}
  }
  const view = Function(...Object.keys(context), stripTypeScriptTypes(source) + '\nreturn new PickupPage()')(...Object.values(context))
  return Object.assign(view, { ready: true, alive: true, selected: 'taobao',
    getUIContext: () => ({ getHostContext: () => ({}) }) })
}

test('the privacy window is held across picker changes, released on packages, and restored on return', async () => {
  const changes = []
  const view = createPage({
    getWindowProperties: () => ({ isPrivacyMode: false }),
    setWindowPrivacyMode: async value => changes.push(value)
  })
  view.tab(true)
  assert.equal(view.panelActive('taobao'), false, 'no real identity before the privacy request resolves')
  await view.privacyTask
  assert.equal(view.panelActive('taobao'), true)
  view.choose('cainiao')
  assert.equal(view.panelActive('taobao'), false)
  assert.equal(view.panelActive('cainiao'), true)
  view.choose('taobao')
  assert.equal(view.visits.length, 2)
  view.tab(false)
  assert.equal(view.panelActive('taobao'), false)
  await view.privacyTask
  view.tab(true)
  await view.privacyTask
  assert.equal(view.panelActive('taobao'), true)
  assert.deepEqual(changes, [true, false, true])
})

test('leaving while a privacy or brightness request is pending restores only window settings we own', async () => {
  const calls = []
  const deferred = Promise.withResolvers()
  const view = createPage({
    getWindowProperties: () => ({ isPrivacyMode: false, brightness: 0.43 }),
    setWindowPrivacyMode: async value => { calls.push(['privacy', value]); await deferred.promise },
    setWindowBrightness: async value => { calls.push(['brightness', value]); await deferred.promise }
  })
  view.updatePrivacy(true)
  view.setBrightness(true)
  await settle()
  view.alive = false
  view.updatePrivacy(false)
  view.setBrightness(false)
  deferred.resolve()
  await Promise.all([view.privacyTask, view.brightnessTask])
  assert.equal(view.privacyReady, false)
  assert.deepEqual(calls.filter(c => c[0] === 'privacy'), [['privacy', true], ['privacy', false]])
  assert.deepEqual(calls.filter(c => c[0] === 'brightness'), [['brightness', 1], ['brightness', 0.43]])

  const ownedElsewhere = createPage({
    getWindowProperties: () => ({ isPrivacyMode: true }),
    setWindowPrivacyMode: async value => calls.push(['unexpected', value])
  })
  ownedElsewhere.updatePrivacy(true)
  await ownedElsewhere.privacyTask
  ownedElsewhere.updatePrivacy(false)
  await ownedElsewhere.privacyTask
  assert.equal(calls.length, 4)
})

test('a missing local script yields the official page immediately instead of a stuck spinner', async t => {
  const uri = identity.identityOfficialPage('cainiao')
  const view = component('InlineCainiaoCard', {
    CAINIAO_URL: uri, webview: { WebviewController: class {} },
    pickupSession: { credentials: {} }, enablePickupWebCookies: () => {}
  })
  t.after(() => view.aboutToDisappear())
  const resourceManager = { getRawFileContent: async () => { throw new Error('missing local asset') } }
  Object.assign(view, { controller: { getUrl: () => uri, stop: () => {} }, webReady: true,
    getUIContext: () => ({ getHostContext: () => ({ resourceManager }) }) })
  view.aboutToAppear()
  await settle()
  view.pageEnded(uri)
  await settle()
  assert.equal(view.official, true)
  assert.equal(view.loading, false)
  assert.equal(view.deadline, -1)
  assert.equal(view.probe, -1)
})
