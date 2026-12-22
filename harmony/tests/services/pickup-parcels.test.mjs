import assert from 'node:assert/strict'
import test from 'node:test'
import { root, useHostKits } from '../integration/host-kits.mjs'

let saved = '[]'
let active = false
let failWrite = false
const store = {
  async executeSql(sql, args) {
    if (sql.startsWith('CREATE TABLE')) return
    assert.match(sql, /^INSERT OR REPLACE .*\?/)
    if (failWrite) throw new Error('STORE_FULL')
    saved = args[0]
  },
  async querySql() {
    return { goToFirstRow: () => true, getString: () => saved, close() {} }
  },
  async close() { active = false }
}
const hooks = useHostKits({
  '@kit.AbilityKit': { common: {} },
  '@kit.ArkData': {
    relationalStore: {
      SecurityLevel: { S3: 3 },
      async getRdbStore(context, config) {
        assert.equal(config.encrypt, true)
        assert.equal(config.securityLevel, 3)
        assert.equal(active, false)
        active = true
        return store
      }
    }
  }
})
const path = new URL('features/services/', root)
const { parsePickupNotification: parse, extractWaybill, updateParcels: update, demoParcels } =
  await import(new URL('PickupParcel.ts', path))
const { accessParcels } = await import(new URL('PickupParcelStore.ets', path))
hooks.deregister()

const now = 1800000000000
const day = 86400000

test('matches Android pickup notifications without retaining personal text', () => {
  const item = parse('【菜鸟驿站】张三 13900001111，圆通运单号yt123456789012，取件码为【5－1－1088】，其他私密文字', now)
  assert.deepEqual({ ...item }, {
    station: '菜鸟驿站', carrier: '圆通速递', trackingNo: 'YT123456789012',
    code: '5-1-1088', status: '待取件', receivedAt: now
  })
  assert.equal(parse('请凭1009取件', now).code, '1009')
  assert.equal(parse('快递已到凭5-2-1008到店取货', now).code, '5-2-1008')
  assert.equal(parse('您的包裹已到妈妈驿站，请凭 A-12-0345 取件', now).station, '妈妈驿站')
  assert.equal(parse('多多驿站，取件码 A12-3456', now).code, 'A12-3456')
  assert.equal(parse('【丰巢】提货码：582963，联系电话 13900001111', now).trackingNo, '')
})

test('rejects masked, ambiguous and unrelated codes and incomplete numbers', () => {
  for (const text of [
    '验证码123456，取件码 1111', '凭码 13800138000', '取件码 https://example.com',
    '快递站日期 12-12-2001', '安全码 123456，取件码是123', '取件码 123456789',
    '取件码 123***', '取件码 ***123', '取件码是SF12345678', '取件码 123XX', '取件码 123' + ' '.repeat(500)
  ]) assert.equal(parse(text, now), undefined, text)
  for (const text of [
    '13800138000', '+86 13800138000', '联系 13800138000 取件', '取件码 8-2-1234',
    'SF12345****6789012345678', '1234567890123456789012345', '请用验证码 123456 登录'
  ]) assert.equal(extractWaybill(text), '', text)
  assert.equal(extractWaybill('包裹sf123456789012已到站'), 'SF123456789012')
  assert.equal(extractWaybill('订单 123456789099 运单号：123456789012'), '123456789012')
  assert.equal(extractWaybill('12345678'), '12345678')
})

test('confirmed pickup stays in the correct tab on duplicate, pickup, deletion and explicit re-add', () => {
  const target = parse('菜鸟驿站取件码 5-1-1088', now)
  const wait = update([], now, 'add', target)
  assert.equal(wait.tab, '待取件')
  const duplicate = parse('菜鸟驿站取件码 5-1-1088', now + 1)
  assert.deepEqual(update(wait.items, now + 1, 'add', duplicate).items, wait.items)
  const done = update(wait.items, now + 1, 'pick', target)
  assert.equal(done.items[0].status, '已签收')
  assert.equal(wait.items[0].status, '待取件')
  assert.equal(update(done.items, now + 1, 'add', duplicate).tab, '已签收')
  const deleted = update(done.items, now + 2, 'delete', target)
  assert.equal(deleted.items.length, 0)
  assert.equal(update(deleted.items, now + 3, 'add', target).tab, '待取件')
})

test('retains at most 100 records from the past seven days and isolates demo items', () => {
  const rows = Array.from({ length: 110 }, (_, i) => parse('取件码 ' + (1000 + i), now - i))
  const kept = update(rows.reverse(), now, 'load').items
  assert.equal(kept.length, 100)
  assert.equal(kept[0].receivedAt, now)
  assert.equal(kept[99].receivedAt, now - 99)
  assert.equal(update(kept, now + day * 7 + 1, 'load').items.length, 0)
  assert.equal(update(kept, now - day, 'load').items.length, 0)
  const demo = demoParcels(now)
  assert.deepEqual(demo.map(item => item.status), ['待取件', '运输中', '已签收'])
  assert.equal(demo[0].code, 'A-12-0345')
  assert.ok(demo.every(item => item.trackingNo.startsWith('DEMO')))
})

test('secure store serializes updates, discards expired fields, and recovers after failed writes', async () => {
  const a = parse('顺丰快递已到菜鸟驿站，取件码 5-2-1008，私人备注', Date.now())
  const b = parse('多多驿站，取件码 1-21-1111，联系电话13900001111', Date.now())
  saved = JSON.stringify([parse('取件码 6-2-0066', Date.now() - day * 8)])
  const result = await Promise.all([accessParcels({}, 'add', a), accessParcels({}, 'add', b), accessParcels({}, 'load')])
  assert.equal(result[2].items.length, 2)
  assert.doesNotMatch(saved, /私人备注|6-2-0066|13900001111/)
  failWrite = true
  await assert.rejects(accessParcels({}, 'delete', b), /STORE_FULL/)
  assert.equal(active, false)
  failWrite = false
  assert.equal((await accessParcels({}, 'load')).items.length, 2)
  await accessParcels({}, 'delete', a)
  assert.doesNotMatch(saved, /5-2-1008/)
  assert.equal(active, false)
})
