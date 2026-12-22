import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import test from 'node:test'
const base = new URL('../entry/src/main/ets/features/services/', import.meta.url)
const read = name => readFileSync(new URL(name, base), 'utf8')
const asModule = source => 'data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(source)).toString('base64')
const m = await import(asModule(read('ServiceParityModel.ts')))
const contract = asModule(read('../../core/net/TransportModel.ts'))
const water = await import(asModule(read('WaterParityRead.ets')
  .replace('ProviderRequest, ProviderTransport', 'ProviderRequest')
  .replace("'../../core/net/TransportModel'", "'" + contract + "'")))
const fixture = (clazz, values) => Object.assign(new clazz(), values)

test('original ServiceSelection: unknown falls back to water, wash and electric route do not change', () => {
  assert.deepEqual(['water', 'wash', 'electricity', 'unknown', ''].map(m.serviceTab),
    ['water', 'wash', 'electricity', 'water', 'water'])
})

test('Android distinction between a typed numeric goodsId and a scanned numeric NQT', () => {
  assert.deepEqual(m.parseWashInput(' 00042 ', true), new m.WashInput('device', '42'))
  assert.deepEqual(m.parseWashInput(' 00042 ', false), new m.WashInput('scan', '00042'))
  assert.deepEqual(m.parseWashInput('NQT=00042', true), new m.WashInput('scan', '00042'))
  assert.deepEqual(m.parseWashInput('https://example.invalid/?nqt=a+b%3D%3D', false), new m.WashInput('scan', 'a+b=='))
  for (const raw of ['', '0', '2147483648', 'https://example.invalid/?xyz=v', 'NQT=%',
    'NQT=ABC&nqt=XYZ', 'NQT=  ', 'NQT=AI%0DZZ', 'NQT=A%20B', 'NQT=%EF%BF%BD']) {
    assert.equal(m.parseWashInput(raw, true), undefined, raw)
  }
})

test('dorm threshold is constrained to Android 1..100; no background scope or study credential storage', () => {
  for (const [input, expected] of [[-10, 1], [15, 15], [83.6, 84], [101, 100], [Infinity, 15], [NaN, 15]]) {
    assert.equal(m.clampThreshold(input), expected)
  }
  assert.equal(m.validStudentId('20260123'), true)
  for (const value of ['123', 'a2026', '12 34', '１２３４', '6'.repeat(33), '']) {
    assert.equal(m.validStudentId(value), false)
  }
})

test('Android groups by name and keeps optional check state separate from quantity tier', () => {
  const one = fixture(m.WashAddon, { name: '洗衣液', goodsId: '100', skuId: '1', copies: 1, price: '0.99' })
  const three = fixture(m.WashAddon, { name: '洗衣液', goodsId: '101', skuId: '2', copies: 1, description: '3 份', price: '2.49' })
  const [group] = m.groupSupplies([three, one, three])
  assert.deepEqual(group.variants, [one, three])
  const draft = new m.WashChoice(group.name, false, 0)
  assert.deepEqual(m.changeChoice(draft, 2, 'plus'), draft)
  const checked = m.changeChoice(draft, 2, 'toggle')
  assert.deepEqual(checked, new m.WashChoice(group.name, true, 0))
  const higher = m.changeChoice(checked, 2, 'plus')
  assert.deepEqual(higher, new m.WashChoice(group.name, true, 1))
  assert.equal(m.changeChoice(higher, 2, 'plus').index, 1)
  assert.equal(m.changeChoice(higher, 2, 'toggle').checked, false)
  assert.equal(m.addonCopies(group.variants[higher.index]), 3)
})

test('review checks exact device/SKU and excludes supplies from unsupported modes', () => {
  const cycle = fixture(m.WashSku, { id: 1, name: '标准洗', price: '3.50' })
  const rinse = fixture(m.WashSku, { id: 2, name: '桶自洁', price: '2' })
  const product = fixture(m.WashAddon, { name: '洗衣液', goodsId: '100', skuId: '01', copies: 1, price: '0.99' })
  const detail = fixture(m.WashDetail, { goodsId: 42, name: '1 号洗衣机', orgName: '东校区 · A', modes: [cycle, rinse],
    attached: [product] })
  const choice = new m.WashChoice('洗衣液', true, 0)
  assert.equal(m.reviewWash(detail, cycle, 0, [choice], []),
    '1 号洗衣机 · ID 42\n东校区 · A\n标准洗 · ¥3.5\n+ 洗衣液 × 1 · ¥0.99\n\n以上为标价，实付以支付宝为准。')
  assert.doesNotMatch(m.reviewWash(detail, cycle, 0, [], []), /洗衣液/)
  assert.match(m.reviewWash(detail, rinse, 0, [choice], []), /此模式不含已选洗护用品/)
  assert.equal(m.reviewWash(detail, fixture(m.WashSku, { id: 1, price: '0.01' }), 0, [], []), '')
  assert.equal(m.reviewWash(detail, cycle, 0, [new m.WashChoice('洗衣液', true, 99)], []), '')
})

test('timed wash offers only enabled port tiers, never uses outside per-minute price', () => {
  const short = fixture(m.WashTimeTier, { time: 15, price: '3.00', enabled: true })
  const long = fixture(m.WashTimeTier, { time: 30, price: '5.50', enabled: false })
  const port = fixture(m.WashSku, { id: 9, name: '一号口', price: '0.20', tiers: [short, long] })
  const detail = fixture(m.WashDetail, { goodsId: 42, name: '烘干机', category: '02', modes: [port] })
  assert.equal(m.isTimed(detail), true)
  assert.deepEqual(m.timeTiers(port), [short])
  assert.match(m.reviewWash(detail, port, 15, [], []), /15 分钟 · ¥3/)
  assert.equal(m.reviewWash(detail, port, 30, [], []), '')
  assert.equal(m.reviewWash(detail, port, 0, [], []), '')
  port.scanAvailable = false
  assert.equal(m.reviewWash(detail, port, 15, [], []), '')
})

test('recent device status and order result follow original states; a paid running device is never labeled idle', () => {
  assert.deepEqual([0, 1, 2, 3, 99].map(m.orderState), ['待支付', '已超时', '已支付', '已完成', '状态待核对'])
  const clock = fixture(m.WashDevice, { workStatus: 10, runningUntil: 62001, totalSeconds: 70 })
  assert.equal(m.reportedWashUsage(clock, 1000), '1:02')
  assert.notEqual(m.reportedWashUsage(clock, 70000), '空闲')
  clock.runningUntil = 0
  assert.equal(m.reportedWashUsage(clock, 70000), '空闲')
})

test('water refresh calls only Android master using its required authenticated transport, never control routes', async () => {
  const body = JSON.stringify({ code: 0, data: { account: { ignored: 'personal' }, favos: [
    { id: '01234567', name: '一楼' }, { id: '01234567', name: '重复' }, { id: 23456789, name: 'null' }
  ] } })
  let calls = 0
  const items = await water.loadWaterDevices({ async send(request) {
    calls++
    assert.equal(request.provider, 'water')
    assert.equal(request.path, '/api/v1/ui/app/master')
    return { status: 200, body }
  } })
  assert.equal(calls, 1)
  assert.deepEqual(items.map(row => [row.id, row.name]), [['01234567', '一楼'], ['23456789', '饮水设备']])
  assert.doesNotMatch(JSON.stringify(items), /personal/)
  assert.deepEqual(water.decodeWaterDevices('{"code":0,"data":{"account":{}}}'), [])
  assert.throws(() => water.decodeWaterDevices('{"code":0,"data":{"favos":[]}}'), /SESSION_EXPIRED/)
  await assert.rejects(water.loadWaterDevices({ send: async () => ({ status: 401, body: '{}' }) }), /SESSION_EXPIRED/)
  for (const code of [301, 429, 500]) {
    await assert.rejects(water.loadWaterDevices({ send: async () => ({ status: code, body }) }), /INVALID_RESPONSE/)
  }
})

test('iOS native service routes keep transport and payment outside the views, with explicit confirmations', () => {
  const files = ['ServicesPage.ets', 'WaterParity.ets', 'WashParity.ets', 'ElectricityParity.ets',
    'ServiceLoginCard.ets', 'DeviceInputDialog.ets']
  const source = files.map(read).join('\n')
  assert.doesNotMatch(source, /余电手记|记录余电|用量估算|开始计时|费用核对|添加洗衣机|查询这台设备|\/dev\/start|trade\/create|new ProviderRequest|fetch\(/)
  for (const key of ['登录喝水账户', '登录洗衣账户', '楼栋搜索', '查询已绑定房间', '设备编号 / NQT', '设备编号或二维码内容']) {
    assert.ok(source.includes(key), key)
  }
  assert.match(source, /secondaryButton: \{ value: '确认下单并去支付', action:/)
  assert.match(source, /secondaryButton: \{ value: '绑定', action:/)
  assert.match(source, /@Prop embedded: boolean = false/)
  const native = read('ServiceNative.ets')
  assert.match(native, /autoRedirect: false/)
  assert.match(native, /remoteValidation: 'system'/)
  assert.match(native, /nishiDemoMode/)
  assert.match(native, /asset\.SyncType\.NEVER/)
  assert.doesNotMatch(native, /console\.|hilog\./)
})
