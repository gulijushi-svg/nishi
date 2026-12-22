import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { root, useHostKits } from '../integration/host-kits.mjs'

const hooks = useHostKits({})
const load = name => import(new URL('features/services/' + name, root))
const { WaterClient, WashClient, ServiceHttpReply, waterWashSession } = await load('WaterWashClient.ts')
const { WashSnapshot, WashChoice, groupSupplies } = await load('ServiceParityModel.ts')
const { loadWashDevices, loadWashOrders, loadWashClocks, fetchWashDetail, washMillis, receiptFor,
  prepareReview, WashCheckout } = await load('WashOperations.ets')
const { WaterControl } = await load('WaterControl.ets')
hooks.deregister()
after(() => { delete globalThis.nishiTestKits })

// Only synthetic responses are permitted here. A missing reply is a test failure.
class LocalTransport {
  constructor(...replies) { this.replies = replies; this.requests = [] }
  async send(request) {
    this.requests.push(request)
    const reply = this.replies.shift()
    assert.ok(reply, 'unexpected request')
    if (reply instanceof Error) throw reply
    return new ServiceHttpReply(200, JSON.stringify({ code: 0, ...reply }))
  }
}
const active = () => true
const waterStatus = (status = 99, link = 1) => ({ data: { device: { id: 'D1', status: link, gene: { status } } } })
const start = (control, transport, current = active, save = async () => {}) =>
  control.start(new WaterClient(transport), 'offline', 'D1', current, save, () => {})

test('water rechecks readiness, blocks repeated taps across a cold start and never retries a timeout', async t => {
  let time = 1700000000000
  t.mock.method(Date, 'now', () => time)
  const control = new WaterControl()
  for (const status of [waterStatus(98), waterStatus(99, 0), waterStatus(1), { data: {} }]) {
    const wire = new LocalTransport(status)
    await assert.rejects(start(control, wire), /未启动/)
    assert.equal(wire.requests.length, 1)
    assert.equal(control.seconds(), 0)
  }
  let saved
  const timeout = new LocalTransport(waterStatus(), new Error('timeout'))
  await assert.rejects(start(control, timeout, active, async n => { saved = n }), err => err.kind === 'network')
  assert.equal(timeout.requests.length, 2)
  assert.equal(saved, time)
  assert.equal(control.seconds(), 10)
  time += 5000
  const restored = new WaterControl()
  restored.restore(saved)
  assert.equal(restored.seconds(), 5)
  await assert.rejects(start(restored, timeout), /刚发送/)
  assert.equal(timeout.requests.length, 2)
  time += 5000
  assert.equal(restored.seconds(), 0)
})

test('water fallback requires an explicit business rejection, unchanged account and an available device', async () => {
  const wire = new LocalTransport(waterStatus(), { code: -88 }, { data: {} })
  await start(new WaterControl(), wire)
  assert.deepEqual(wire.requests.slice(1).map(r => new URL(r.url).searchParams.get('ptype')), ['91','21'])
  const failed = new LocalTransport(waterStatus(), { code: -52 })
  await assert.rejects(start(new WaterControl(), failed), /欠费/)
  assert.equal(failed.requests.length, 2)
  const stale = new LocalTransport(waterStatus())
  let current = true
  await assert.rejects(start(new WaterControl(), stale, () => current, async () => { current = false }), /ACCOUNT_CHANGED/)
  assert.equal(stale.requests.length, 1)
  const expired = new LocalTransport({ code: -99 })
  await assert.rejects(new WaterClient(expired).bindDevice('offline', 'D1'), e => e.kind === 'session')
  assert.equal(expired.requests.length, 1)
})

const product = { data: { goodsId: '101', name: '合成洗衣机', categoryCode: '00', orgId: '42' } }
const prices = { data: [{ skuId: 8, price: '3.00', name: '标准洗', feature: '约 35 分钟', attach: 1 }] }
const supplies = { data: [{ goodsId: 202, skuId: 20, price: '1.20', name: '洗衣液 2份' }] }
async function reviewFixture() {
  const wire = new LocalTransport(product, prices, supplies)
  const detail = await fetchWashDetail(new WashClient(wire), 'offline', 101, active)
  const review = prepareReview(detail, detail.modes[0], 0, [new WashChoice('洗衣液', true, 0)], [])
  return { detail, review }
}

test('offered wash packages, quantity and discount fields are frozen exactly as reviewed', async () => {
  const { detail, review } = await reviewFixture()
  assert.equal(groupSupplies(detail.attached).length, 1)
  assert.match(review.summary, /合成洗衣机 · ID 101/)
  assert.match(review.summary, /洗衣液 × 2 · ¥1.2/)
  assert.equal(JSON.parse(review.promotions)[0].orgId, '42')
  assert.deepEqual(JSON.parse(review.items), [
    { goodsId: '101', skuId: '8', amount: '1', num: '1', soldType: '1' },
    { goodsId: '202', skuId: '20', amount: '2', num: '1', soldType: '1' }
  ])
  assert.throws(() => prepareReview(detail, { ...detail.modes[0] }, 0, [], []), /不可用/)
  detail.modes[0].stockState = 0
  assert.throws(() => prepareReview(detail, detail.modes[0], 0, [], []), /不可用/)
  const other = new LocalTransport(product)
  await assert.rejects(fetchWashDetail(new WashClient(other), 'offline', 102, active), /设备编号不一致/)
  assert.equal(other.requests.length, 1)
})

test('timed appliances use offered tiers, disabled ports and no normal wash promotion', async () => {
  const extAttr = { perPrice: [{ time: '15', price: '1.5' }, { time: 30, price: 2, status: '0' }] }
  const wire = new LocalTransport({ data: { ...product.data, categoryCode: '03' } },
    { data: [{ skuId: 1, name: '1号', extAttr }, { skuId: 2, name: '2号', extAttr: JSON.stringify({ ...extAttr, scanAvailable: false }) }] })
  const detail = await fetchWashDetail(new WashClient(wire), 'offline', 101, active)
  assert.equal(wire.requests.length, 2)
  const review = prepareReview(detail, detail.modes[0], 15, [], [])
  assert.equal(review.promotions, '[]')
  assert.equal(JSON.parse(review.items)[0].amount, '15')
  assert.equal(JSON.parse(review.items)[0].num, '15')
  assert.throws(() => prepareReview(detail, detail.modes[0], 30, [], []), /不可用/)
  assert.throws(() => prepareReview(detail, detail.modes[1], 15, [], []), /不可用/)
})

test('no SDK means no order, timeout or cancellation never retries, and session changes stop checkout', async () => {
  const { review } = await reviewFixture()
  const create = { data: { orderId: 'testOrder' } }
  const pay = { data: { prepayParam: 'testPayload' } }
  const run = async (wire, cashier, current = active) =>
    new WashCheckout().confirm(new WashClient(wire), 'offline', review, cashier, current)
  const noSdk = new LocalTransport()
  assert.equal((await run(noSdk, undefined)).state, 'unavailable')
  assert.equal(noSdk.requests.length, 0)
  for (const [status, result] of [['6001', '已取消支付'], ['8000','支付结果未确认'], ['9000','支付成功']]) {
    let calls = 0
    const wire = new LocalTransport(create, pay)
    const outcome = await run(wire, { async pay(raw) { calls++; assert.equal(raw, 'testPayload'); return status } })
    assert.ok(outcome.message.includes(result))
    assert.equal(outcome.state, status === '9000' ? 'paid' : 'history')
    assert.equal(calls, 1)
    assert.equal(wire.requests.length, 2)
    assert.equal(new URLSearchParams(wire.requests[1].body).get('payType'), '13')
  }
  for (const failure of [[new Error('timeout')], [create, new Error('timeout')], [{data:{}}], [create, {data:{}}]]) {
    const wire = new LocalTransport(...failure)
    let invoked = false
    const outcome = await run(wire, { async pay() { invoked = true } })
    assert.equal(invoked, false)
    assert.equal(wire.requests.length, failure.length)
    assert.equal(outcome.state, 'history')
    assert.match(outcome.message, /勿重复下单/)
  }
  const stale = new LocalTransport(create)
  await assert.rejects(run(stale, {}, () => stale.requests.length === 0), /ACCOUNT_CHANGED/)
  assert.equal(stale.requests.length, 1)
  const lock = new WashCheckout()
  const source = { createOrder: async () => 'testOrder', preparePayment: async () => 'testPayload' }
  const first = lock.confirm(source, 'offline', review, { pay: async () => '6001' }, active)
  await assert.rejects(lock.confirm(source, 'offline', review, {}, active), /重复下单/)
  await first
  await assert.rejects(lock.confirm({ createOrder: async () => { throw waterWashSession('过期') } }, 'offline', review, {}, active),
    err => err.kind === 'session')
})

test('history deduplicates provider IDs, joins paid lines to the correct order and reads Shanghai clocks', async t => {
  const at = Date.parse('2026-12-16T02:00:00Z')
  t.mock.method(Date, 'now', () => at)
  const item = { orderNo: 'ORD', markMinutes: 30, machineName: 'M', markPrice: '4.5', orderStatus: 2 }
  const detail = { ...item, completeTime: '2026-12-16 10:15', createTime: '2026-12-16 09:45:00',
    payPrice: '3.00', lineItems: [{ goodsId: 101, skuId: 8, skuName: '套餐', realPrice: '3.00' }] }
  const wire = new LocalTransport({ data: [{ goodsId: 101, goodsName: 'M' }] },
    { data: { items: [item, item] } }, { data: detail }, { data: detail }, { data: detail }, { data: {} })
  const client = new WashClient(wire)
  const snapshot = new WashSnapshot()
  snapshot.devices = await loadWashDevices(client, 'offline')
  const history = await loadWashOrders(client, 'offline', snapshot, 1)
  assert.equal(history.orders.length, 1)
  const clocks = await loadWashClocks(client, 'offline', history, active)
  assert.equal(clocks[0].runningUntil, at + 900000)
  assert.equal(clocks[0].totalSeconds, 1800)
  assert.equal(washMillis('2026-02-30 10:15'), 0)
  const receipt = receiptFor(history.orders[0], await client.orderDetail('offline','ORD'))
  assert.equal(receipt.lines[0].amount, '3.00')
  assert.equal(receipt.markPrice, '4.5')
  assert.equal(receipt.payPrice, '3.00')
  assert.equal(receipt.minutes, 30)
  await assert.rejects(client.orderDetail('offline','other'), /订单编号不一致/)
  await assert.rejects(loadWashOrders(client, 'offline', history, 2), /订单列表/)
})
