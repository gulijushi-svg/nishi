import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
const read = name => readFileSync(new URL('../../entry/src/main/ets/features/services/' + name, import.meta.url), 'utf8')
const swift = name => readFileSync(new URL('../../../ios/NishiApp/Features/Services/' + name, import.meta.url), 'utf8')
const login = read('ServiceLoginCard.ets'), water = read('WaterParity.ets'), wash = read('WashParity.ets')
const manual = read('DeviceInputDialog.ets')
const inOrder = (s, values) => {
  let at = -1
  for (const value of values) {
    const now = s.indexOf(value, at + 1)
    assert.ok(now > at, value)
    at = now
  }
}

test('real iOS login field order and 20pt panel / 112×52 code controls are reflected in both layouts', () => {
  const waterSource = swift('WaterControlView.swift')
  const washSource = swift('WashServiceView.swift')
  inOrder(waterSource.slice(waterSource.indexOf('private var loginCard')), [
    '登录喝水账户','手机号','图形验证码','frame(width: 112, height: 52)','短信验证码','发送验证码'
  ])
  inOrder(washSource.slice(washSource.indexOf('private var loginCard')), ['登录洗衣账户','手机号','短信验证码','发送验证码'])
  inOrder(login.slice(login.indexOf('  build() {')), [
    "this.field('手机号'", "if (this.kind === 'water') this.codeLine('图形验证码'", "this.codeLine('短信验证码', '发送验证码'"
  ])
  assert.match(login, /width\(this\.narrow\(\) \? '100%' : 112\)\.constraintSize\(\{ minHeight: 52 \}\)/)
  assert.match(login, /padding\(20\)[\s\S]{0,60}borderRadius\(22\)/)
  assert.match(login, /this\.textScale >= 1\.4/)
})

test('unsupported account cards have no input listeners or sign-in actions', () => {
  assert.ok((login.match(/\.enabled\(false\)/g) ?? []).length >= 3)
  assert.match(login, /未接通洗衣登录，不会发送验证码/)
  assert.match(login, /未接通喝水登录，不会发送验证码/)
  assert.doesNotMatch(login, /onChange|onSubmit|onClick|await|request\(|TextInput\(\{\s*text:|AppStorage|演示账号/)
  assert.match(water, /if \(!this\.authorized\) \{\s*ServiceLoginCard\(\{ kind: 'water' \}\)/)
  assert.match(wash, /if \(this\.snapshot === undefined\) \{\s*ServiceLoginCard\(\{ kind: 'wash' \}\)/)
})

test('water keeps an honest read-only hero, separate binding rows and existing device selection', () => {
  assert.match(swift('WaterControlView.swift'), /heroCard\s+actionRows[\s\S]{0,115}devicePicker/)
  inOrder(water.slice(water.indexOf('  build() {')), ['this.control()', 'this.binding()', 'this.myDevices()'])
  for (const token of ['badgeSize: 64', '设备状态未核实', "扫码绑定', '当前版本暂不支持扫码绑定', false",
    '() => this.openManual()', '.enabled(false)', 'await loadWaterDevices(source)', 'this.epoch !== tick',
    'this.selectedId = device.id']) assert.ok(water.includes(token), token)
})

test('wash keeps native dual choices, truthful device state and disabled payment confirmation', () => {
  inOrder(swift('WashServiceView.swift'), ['pageButton(.nearby, title: "附近设备"', 'pageButton(.orders, title: "历史订单"'])
  assert.match(wash, /Row\(\{ space: 8 \}\) \{\s*this\.switcher\('附近设备', false\)\s*this\.switcher\('历史订单', true\)/)
  for (const token of ['reportedWashUsage(row, this.now)', 'this.snapshot?.detail?.goodsId === row.goodsId', '当前不可扫码',
    "secondaryButton: { value: '确认下单并去支付', enabled: false", '勿重复下单', 'changeChoice('])
    assert.ok(wash.includes(token), token)
})

test('manual bottom sheet preserves original return and never resolves an identifier', () => {
  for (const [name,label] of [['WaterControlView.swift','绑定设备'], ['WashServiceView.swift','查看设备']]) {
    const source = swift(name)
    assert.ok(source.includes(label), label)
    assert.match(source, /\.navigationTitle\("手动输入"\)/)
    assert.match(source, /\.presentationDetents\(\[\.medium\]\)/)
  }
  inOrder(manual, ["Text('手动输入')", "Button('关闭'", 'TextInput', "'查看设备' : '绑定设备'"])
  assert.equal((manual.match(/\.enabled\(false\)/g) ?? []).length, 2)
  assert.match(manual, /onClick\(\(\) => this\.onClose\(\)\)/)
  assert.doesNotMatch(manual, /onChange|onSubmit|await|startAbility/)
  assert.match(water, /alignment: DialogAlignment\.Bottom, customStyle: true, autoCancel: true/)
  assert.match(wash, /alignment: DialogAlignment\.Bottom, customStyle: true, autoCancel: true/)
})
