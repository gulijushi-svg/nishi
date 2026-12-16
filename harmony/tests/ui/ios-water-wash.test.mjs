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

test('linked account cards validate phone and captcha, observe the SMS cooldown and block demo network', () => {
  assert.match(login, /if \(this\.busy \|\| this\.demo\) return/)
  assert.match(login, /this\.phoneOK\(\).*this\.seconds === 0/)
  assert.match(login, /this\.captchaKey !== '' && this\.captcha\.trim\(\) !== ''/)
  assert.match(login, /await sendCampusSms/)
  assert.match(login, /await loginCampus/)
  assert.match(login, /await logoutCampus/)
  assert.match(login, /this\.kind === 'water' && this\.smsPhone !== this\.phone/)
  assert.match(login, /请先获取短信验证码/)
  assert.match(login, /clearCampusSmsBinding\('water'\)/)
  assert.match(login, /@StorageProp\('nishiDemoMode'\) @Watch\('reset'\) demo: boolean = false/)
  assert.match(water, /if \(!this\.demo && !this\.connected\) \{\s*ServiceLoginCard\(\{ kind: 'water' \}\)/)
  assert.match(wash, /if \(!this\.demo && !this\.connected\) \{\s*ServiceLoginCard\(\{ kind: 'wash' \}\)/)
  assert.match(water, /CampusScanGate/)
  assert.match(water, /const preservingScan = this\.scanGate\.deactivate\(\)/)
  assert.match(water, /@StorageProp\('nishiDemoMode'\) @Watch\('sessionChanged'\) demo: boolean = false/)
  assert.match(wash, /@StorageProp\('nishiDemoMode'\) @Watch\('resetAccount'\) demo: boolean = false/)
})

test('water preserves the iOS hero, binding rows, device selection and guarded start', () => {
  assert.match(swift('WaterControlView.swift'), /heroCard\s+actionRows[\s\S]{0,115}devicePicker/)
  inOrder(water.slice(water.indexOf('  build() {')), ['this.control()', 'this.binding()', 'this.myDevices()'])
  for (const token of ['badgeSize: 64', 'waterState(', '扫码绑定', 'scanServiceCode(', 'this.openManual()',
    'waterClient.fetchDevices(', 'waterClient.deviceStatus(', 'this.selectedId = device.id', 'waterControl.start('])
    assert.ok(water.includes(token), token)
  assert.match(water, /if \(!this\.canStart\(\)\) return/)
})

test('wash retains native dual choices, truthful device state and guarded checkout', () => {
  inOrder(swift('WashServiceView.swift'), ['pageButton(.nearby, title: "附近设备"', 'pageButton(.orders, title: "历史订单"'])
  assert.match(wash, /Row\(\{ space: 8 \}\) \{\s*this\.switcher\('附近设备', false\)\s*this\.switcher\('历史订单', true\)/)
  for (const token of ['reportedWashUsage(row, this.now)', 'detail.goodsId !== goodsId', 'scanServiceCode(',
    "secondaryButton: { value: '确认下单并去支付', action:", '勿重复下单', 'changeChoice('])
    assert.ok(wash.includes(token), token)
})

test('manual bottom sheet preserves original return and only submits a nonempty identifier to its owner', () => {
  for (const [name,label] of [['WaterControlView.swift','绑定设备'], ['WashServiceView.swift','查看设备']]) {
    const source = swift(name)
    assert.ok(source.includes(label), label)
    assert.match(source, /\.navigationTitle\("手动输入"\)/)
    assert.match(source, /\.presentationDetents\(\[\.medium\]\)/)
  }
  inOrder(manual, ["Text('手动输入')", "Button('关闭'", 'TextInput', "'查看设备' : '绑定设备'"])
  assert.match(manual, /\.enabled\(this\.input\.trim\(\) !== ''\)/)
  assert.match(manual, /this\.onSubmit\(this\.input\.trim\(\)\)/)
  assert.match(water, /this\.bindDevice\(raw\)/)
  assert.match(wash, /this\.resolveDevice\(raw, true\)/)
  assert.match(manual, /onClick\(\(\) => this\.onClose\(\)\)/)
  assert.doesNotMatch(manual, /await|startAbility|openLink|fetch\(/)
  assert.match(water, /alignment: DialogAlignment\.Bottom, customStyle: true, autoCancel: true/)
  assert.match(wash, /alignment: DialogAlignment\.Bottom, customStyle: true, autoCancel: true/)
})
