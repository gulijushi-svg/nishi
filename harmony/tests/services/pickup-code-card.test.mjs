import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import test from 'node:test'

const read = name => readFileSync(new URL('../../entry/src/main/ets/features/services/' + name, import.meta.url), 'utf8')
const card = read('PickupCodeCard.ets')
// Run the actual clock, cleanup and encoding callbacks without the ArkUI layout or a live pickup account.
const lifecycle = card.slice(card.indexOf('export struct'), card.indexOf('  @Builder'))
  .replace('export struct', 'export class')
  .replace(/@Prop (?:@Watch\('[a-zA-Z]+'\) )?|@State /g, '') + '}'
const host = stripTypeScriptTypes(read('PickupCode.ts') + '\n' + lifecycle)
const m = await import('data:text/javascript;base64,' + Buffer.from(host).toString('base64'))

function mockEncoder(t, createBarcode) {
  globalThis.scanCore = { ScanType: { CODE128_CODE: 5 } }
  globalThis.generateBarcode = { createBarcode }
  t.after(() => { delete globalThis.scanCore; delete globalThis.generateBarcode })
}

test('untimed, timed and expired identities stay distinct', () => {
  assert.equal(m.pickupSecondsLeft(0, 100), -1)
  assert.equal(m.pickupSecondsLeft(101, 100), 1)
  for (const deadline of [100, 99, -1, NaN, Infinity]) assert.equal(m.pickupSecondsLeft(deadline, 100), 0)
  assert.equal(m.pickupCountdown(-1), '')
  assert.equal(m.pickupCountdown(65), '1:05 后失效')
  assert.equal(m.pickupCountdown(3600), '60:00 后失效')
})

test('a barcode never silently changes a QR payload or displays truncated data', () => {
  for (const bad of ['', '   ', 'Null', 'x'.repeat(513)]) assert.equal(m.canRenderPickupCode(bad, true), false)
  for (const qrOnly of ['示例', 'x'.repeat(81), 'x'.repeat(512)]) {
    assert.equal(m.canRenderPickupCode(qrOnly, true), true)
    assert.equal(m.canRenderPickupCode(qrOnly, false), false)
  }
  assert.equal(m.canRenderPickupCode('DEMO-SF-NOT-VALID-1', false), true)
})

test('expiry closes the cover, invalidates the code and waits for user refresh', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  const view = new m.PickupCodeCard()
  Object.assign(view, { content: 'DEMO-QR', qr: true, demo: true, expiresAt: 2250 })
  const refresh = t.mock.fn()
  view.onRefresh = refresh
  view.aboutToAppear()
  view.expand()
  assert.equal(view.fullscreen, true)
  assert.equal(view.seconds, 2)
  t.mock.timers.tick(250)
  assert.equal(view.seconds, 1)
  t.mock.timers.tick(1000)
  assert.equal(view.seconds, 0)
  assert.equal(view.fullscreen, false)
  view.expand()
  assert.equal(view.fullscreen, false)
  assert.equal(refresh.mock.callCount(), 0)
  view.aboutToDisappear()
})

test('late ScanKit results are discarded after changing platform or leaving the card', async t => {
  const pending = []
  mockEncoder(t, () => new Promise(resolve => pending.push(resolve)))
  const view = new m.PickupCodeCard()
  const first = { release: t.mock.fn() }
  const last = { release: t.mock.fn() }
  view.content = 'DEMO-1'
  view.aboutToAppear()
  await Promise.resolve()
  view.content = 'DEMO-2'
  view.updateCode()
  await Promise.resolve()
  pending[1](last)
  await Promise.resolve()
  pending[0](first)
  await Promise.resolve()
  assert.equal(view.bars, last)
  assert.equal(first.release.mock.callCount(), 1)
  view.aboutToDisappear()
  assert.equal(view.bars, undefined)
  assert.equal(last.release.mock.callCount(), 1)
})

test('switching away dismisses the cover and stops the clock, restoring only unexpired pixels', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  const pixels = { release: t.mock.fn() }
  const encode = t.mock.fn(async () => pixels)
  mockEncoder(t, encode)
  const view = new m.PickupCodeCard()
  const brightness = []
  Object.assign(view, { content: 'DEMO-1', expiresAt: 4100, onFullscreenChange: open => brightness.push(open) })
  view.aboutToAppear()
  await Promise.resolve()
  await Promise.resolve()
  view.expand()
  assert.equal(view.fullscreen, true)
  view.active = false
  view.syncClock()
  assert.deepEqual(brightness, [true, false])
  assert.equal(view.timer, -1)
  view.expand()
  assert.equal(view.fullscreen, false)
  t.mock.timers.tick(1700)
  view.active = true
  view.syncClock()
  assert.equal(view.seconds, 2)
  assert.equal(view.bars, pixels)
  view.active = false
  view.syncClock()
  t.mock.timers.tick(1700)
  view.active = true
  view.syncClock()
  view.expand()
  assert.equal(view.seconds, 0)
  assert.equal(view.fullscreen, false)
  assert.equal(view.bars, undefined)
  assert.equal(pixels.release.mock.callCount(), 1)
  assert.equal(encode.mock.callCount(), 1)
  view.aboutToDisappear()
})

test('one parent update encodes the final code once, and QR toggles reuse the valid barcode', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  const pixels = { release: t.mock.fn() }
  const encode = t.mock.fn(async () => pixels)
  mockEncoder(t, encode)
  const view = new m.PickupCodeCard()
  Object.assign(view, { content: 'DEMO-SF', title: '顺丰身份码' })
  view.aboutToAppear()
  view.title = '淘宝身份码'
  view.resetFormat()
  Object.assign(view, { qr: true, preferBarcode: true })
  view.resetFormat()
  view.content = 'DEMO-TAOBAO'
  view.updateCode()
  view.expiresAt = 9000
  view.syncClock()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(encode.mock.callCount(), 1)
  assert.equal(encode.mock.calls[0].arguments[0], 'DEMO-TAOBAO')
  assert.equal(view.bars, pixels)
  view.toggleFormat()
  assert.equal(view.useBarcode, false)
  view.toggleFormat()
  assert.equal(view.useBarcode, true)
  view.expiresAt = 11000
  view.syncClock()
  await Promise.resolve()
  assert.equal(view.seconds, 10)
  assert.equal(view.bars, pixels)
  assert.equal(encode.mock.callCount(), 1)
  view.toggleFormat()
  view.content = 'NEXT-TAOBAO'
  view.updateCode()
  await Promise.resolve()
  assert.equal(view.useBarcode, false)
  assert.equal(view.bars, undefined)
  assert.equal(pixels.release.mock.callCount(), 1)
  assert.equal(encode.mock.callCount(), 1)
  view.aboutToDisappear()
})

test('a hidden or unmounted card cannot start a queued encode or expose an expired async result', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  const pixels = { release: t.mock.fn() }
  const pending = []
  mockEncoder(t, () => new Promise(resolve => pending.push(resolve)))
  const view = new m.PickupCodeCard()
  Object.assign(view, { content: 'DEMO-1', expiresAt: 2000 })
  view.aboutToAppear()
  view.active = false
  view.syncClock()
  await Promise.resolve()
  assert.equal(pending.length, 0)
  view.active = true
  view.syncClock()
  await Promise.resolve()
  assert.equal(pending.length, 1)
  view.active = false
  view.syncClock()
  t.mock.timers.tick(1200)
  pending[0](pixels)
  await Promise.resolve()
  assert.equal(view.bars, undefined)
  assert.equal(pixels.release.mock.callCount(), 1)
  Object.assign(view, { active: true, content: 'DEMO-2', expiresAt: 4000 })
  view.updateCode()
  view.aboutToDisappear()
  await Promise.resolve()
  assert.equal(pending.length, 1)
})

test('bounded panel geometry leaves room for controls and uses the long edge of the cover', () => {
  const view = new m.PickupCodeCard()
  view.useBarcode = true
  for (const size of [200, 236, 256, 286, 320]) {
    view.panelHeight = size
    const h = Math.min(286, Math.max(236, size))
    assert.equal(view.panelSize(), h)
    assert.ok(view.barHeight() >= 92 && view.barHeight() <= 104)
    assert.ok(h - 112 - view.barHeight() >= 32)
    view.useBarcode = false
    assert.equal(view.panelSize(), h, 'the format switch must not move the action buttons')
    assert.ok(view.qrSize(false) >= 104 && view.qrSize(false) <= h - 132)
    view.useBarcode = true
  }
  for (const [w, h] of [[290, 640], [640, 290], [360, 790], [790, 360], [500, 500]]) {
    Object.assign(view, { coverW: w, coverH: h })
    assert.ok(view.coverLength() > Math.min(w, h) * 0.8)
    assert.ok(view.coverLength() <= Math.max(w, h) - 48)
    assert.ok(view.coverBarHeight() + 44 < Math.min(w, h))
    assert.ok(view.qrSize(true) + 180 <= h)
    assert.ok(view.qrSize(true) + 48 <= w)
  }
})

test('ScanKit fallback paints the complete pattern with white quiet zones and no gray pixels', async t => {
  mockEncoder(t, async () => { throw new Error('ScanKit unavailable') })
  const pixels = { release: t.mock.fn() }
  const create = t.mock.fn(async () => pixels)
  globalThis.image = { createPixelMap: create, PixelMapFormat: { RGBA_8888: 3 } }
  t.after(() => { delete globalThis.image })
  const view = new m.PickupCodeCard()
  Object.assign(view, { content: 'XNST0123456789012345', qr: true, preferBarcode: true })
  view.aboutToAppear()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(view.bars, pixels)
  assert.equal(create.mock.callCount(), 1)
  const [buffer, options] = create.mock.calls[0].arguments
  const { width, height } = options.size
  const rgba = new Uint8Array(buffer)
  const modules = m.encodeCode128Modules(view.content, 10)
  const scale = width / modules.length
  assert.ok(Number.isInteger(scale) && scale >= 1)
  assert.ok(height >= 1)
  assert.equal(rgba.length, width * height * 4)
  assert.ok(modules.slice(0, 10).every(v => v === 0))
  assert.ok(modules.slice(-10).every(v => v === 0))
  for (let i = 0; i < width * height; i++) {
    const channel = modules[Math.floor((i % width) / scale)] ? 0 : 255
    const offset = i * 4
    assert.equal(rgba[offset], channel)
    assert.equal(rgba[offset + 1], channel)
    assert.equal(rgba[offset + 2], channel)
    assert.equal(rgba[offset + 3], 255)
  }
  view.aboutToDisappear()
  assert.equal(pixels.release.mock.callCount(), 1)
})

test('Code 128 fallback table satisfies ISO/IEC 15417 and round-trips representative pickup identity codes', () => {
  assert.equal(m.CODE128_PATTERNS.length, 107)
  const seen = new Set()
  for (let i = 0; i < 106; i++) {
    const p = m.CODE128_PATTERNS[i]
    assert.equal(p.length, 6, `pattern ${i}`)
    assert.equal(seen.has(p), false, `duplicate ${i}: ${p}`)
    seen.add(p)
    const nums = [...p].map(Number)
    assert.equal(nums.reduce((a, b) => a + b, 0), 11, `sum ${i}`)
    assert.equal((nums[0] + nums[2] + nums[4]) % 2, 0, `even bar parity ${i}`)
  }
  assert.equal(m.CODE128_PATTERNS[106], '2331112')

  const decode = modules => {
    let i = 0
    while (i < modules.length && modules[i] === 0) i++
    let end = modules.length - 1
    while (end >= i && modules[end] === 0) end--
    const runs = []
    while (i <= end) {
      const bit = modules[i]
      let len = 0
      while (i <= end && modules[i] === bit) { len++; i++ }
      runs.push(len)
    }
    const stop = runs.slice(-7).join('')
    assert.equal(stop, '2331112')
    const syms = []
    for (let r = 0; r < runs.length - 7; r += 6) {
      const idx = m.CODE128_PATTERNS.indexOf(runs.slice(r, r + 6).join(''))
      assert.ok(idx >= 0 && idx < 106)
      syms.push(idx)
    }
    const check = syms.pop()
    let sum = syms[0]
    for (let k = 1; k < syms.length; k++) sum = (sum + k * syms[k]) % 103
    assert.equal(sum, check)
    let mode = syms[0] === 105 ? 'C' : 'B'
    let out = ''
    for (let k = 1; k < syms.length; k++) {
      const s = syms[k]
      if (mode === 'C') {
        if (s === 100) mode = 'B'
        else out += String(s).padStart(2, '0')
      } else {
        if (s === 99) mode = 'C'
        else out += String.fromCharCode(s + 32)
      }
    }
    return out
  }

  for (const sample of ['XNST0123456789012345', '123456789ACS0123456789', 'wx9182736450ab', 'DEMO-SF-NOT-VALID-1', '123456789']) {
    const bits = m.encodeCode128Modules(sample, 10)
    assert.ok(bits.length > 40)
    assert.equal(decode(bits), sample)
  }
})

test('both sizes identify demo values, disable copying and provide a white backing', () => {
  assert.match(card, /QRCode\(this\.content\)/)
  assert.match(card, /scanCore\.ScanType\.CODE128_CODE/)
  assert.match(card, /离线演示样例，不能用于取件/)
  assert.match(card, /bindContentCover\(this\.fullscreen/)
  assert.equal(card.match(/this\.codeImage\((?:true|false)\)/g).length, 2)
  assert.equal(card.match(/copyOption\(CopyOptions\.None\)/g).length, 2)
  assert.match(card, /\.height\(this\.panelSize\(\)\)[\s\S]{0,140}\.backgroundColor\(Color\.White\)/)
  assert.match(card, /\.enabled\(this\.active && !this\.refreshing\)/)
  assert.match(card, /\.interpolation\(ImageInterpolation\.None\)\.syncLoad\(true\)/)
  assert.doesNotMatch(card, /console\.|hilog\.|preferences\.|AppStorage\.|fileIo\./)
})
