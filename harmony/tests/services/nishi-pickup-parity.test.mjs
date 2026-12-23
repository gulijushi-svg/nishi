// Handwritten parity tests between generated NishiPickup and Harmony pickup services.
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { root, useHostKits } from '../integration/host-kits.mjs'
import * as NishiPickup from '../../entry/src/main/ets/generated/NishiPickup.ts'

const hooks = useHostKits({})
const servicesDir = new URL('features/services/', root)
const pickupDir = new URL('features/services/pickup/', root)
const {
  extractWaybill: harmonyExtractWaybill,
  parsePickupNotification: harmonyParsePickupNotification,
} = await import(new URL('PickupParcel.ts', servicesDir))
const {
  isCompleteWaybill: harmonyIsCompleteWaybill,
  isSfWaybill: harmonyIsSfWaybill,
  pickupPlatformLabel: harmonyPlatformLabel,
  usablePickupCode: harmonyUsablePickupCode,
} = await import(new URL('PickupModels.ts', pickupDir))
const { sfBuildLocalIdentityCode } = await import(new URL('PickupSfClient.ts', pickupDir))
const {
  pddParseIdentity: harmonyPddParseIdentity,
  pddParsePickup: harmonyPddParsePickup,
  pddSanitizeError: harmonyPddSanitizeError,
} = await import(new URL('PickupPddClient.ts', pickupDir))
hooks.deregister()

const STATUS_TO_HARMONY = new Map([
  [NishiPickup.ExpressStatusCases.WaitPickup, 'WAIT_PICKUP'],
  [NishiPickup.ExpressStatusCases.InTransit, 'IN_TRANSIT'],
  [NishiPickup.ExpressStatusCases.Picked, 'PICKED'],
  [NishiPickup.ExpressStatusCases.Timeout, 'TIMEOUT'],
  [NishiPickup.ExpressStatusCases.Unknown, 'UNKNOWN'],
])

const PLATFORM_TO_HARMONY = new Map([
  [NishiPickup.PlatformCases.Pdd, 'pdd'],
  [NishiPickup.PlatformCases.Taobao, 'taobao'],
  [NishiPickup.PlatformCases.Sf, 'sf'],
])

test('platform labels and normalization match Harmony boundary', () => {
  for (const [gen, harmony] of PLATFORM_TO_HARMONY) {
    assert.equal(NishiPickup.platformLabel(gen), harmonyPlatformLabel(harmony))
    assert.equal(NishiPickup.normalizePlatform(harmony), gen)
    assert.equal(NishiPickup.normalizePlatform(`  ${harmony.toUpperCase()}  `), gen)
  }
  assert.equal(NishiPickup.normalizePlatform('cainiao'), undefined)
  assert.equal(NishiPickup.normalizePlatform(''), undefined)
})

test('waybill validation and extraction match Harmony helpers on canonical inputs', () => {
  const waybills = [
    '', '12345', '123456', 'YT123456789012', 'SF1234567890123',
    '13800138000', '8613800138000', 'ABC12345', 'YT1234****9012', '1234567890123456789012345',
  ]
  for (const sample of waybills) {
    assert.equal(NishiPickup.isCompleteWaybill(sample), harmonyIsCompleteWaybill(sample), sample)
    assert.equal(NishiPickup.isSfWaybill(sample), harmonyIsSfWaybill(sample), sample)
  }

  const messages = [
    '您的顺丰包裹已到达，运单号 SF1234567890123，请及时取件。',
    '收件人 13800138000 单号 YT1234567890123',
    '包裹sf123456789012已到站',
    '订单 123456789099 运单号：123456789012',
    '13800138000',
    '+86 13800138000',
    '联系 13800138000 取件',
    '取件码 8-2-1234',
    'YT123456789012***',
    '单号 YT123456789012＊',
    '****123456789012',
    'YT12345678****9012',
    '12345678',
  ]
  for (const text of messages) {
    assert.equal(NishiPickup.extractWaybill(text), harmonyExtractWaybill(text), text)
  }
  assert.equal(NishiPickup.extractWaybillFromMessage('123456789012'), undefined)
})

test('pickup code usability and platform binding match Harmony rules', () => {
  const no = 'YT123456789012'
  const codes = [
    '', '12', '0123', 'A-12-0304', '12345678', '123456789',
    '12-xx-3344', '***', '123＊456', '12--33', '123-', '13800138000', 'ABC', no,
  ]
  for (const code of codes) {
    assert.equal(NishiPickup.usablePickupCode(code), harmonyUsablePickupCode(code), code)
  }
  assert.equal(NishiPickup.usablePickupCode(undefined), false)

  const valid = new NishiPickup.PickupCode(no, NishiPickup.PlatformCases.Pdd, '0123')
  assert.deepEqual(NishiPickup.matchPickupCode(valid, no, NishiPickup.PlatformCases.Pdd), valid)
  assert.equal(NishiPickup.matchPickupCode(valid, no, NishiPickup.PlatformCases.Taobao), undefined)
  assert.equal(
    NishiPickup.matchPickupCode(new NishiPickup.PickupCode(no, NishiPickup.PlatformCases.Pdd, no), no, NishiPickup.PlatformCases.Pdd),
    undefined,
  )
})

test('SMS and notification extraction match Harmony parsePickupNotification after normalizing empty strings', () => {
  const now = 1800000000000
  const messages = [
    '【菜鸟驿站】张三 13900001111，圆通运单号yt123456789012，取件码为【5－1－1088】，其他私密文字',
    '请凭1009取件',
    '快递已到凭5-2-1008到店取货',
    '您的包裹已到妈妈驿站，请凭 A-12-0345 取件',
    '多多驿站，取件码 A12-3456',
    '【丰巢】提货码：582963，联系电话 13900001111',
    '验证码123456，取件码 1111',
    '凭码 13800138000',
    '取件码 https://example.com',
    '安全码 123456，取件码是123',
    '取件码 123456789',
    '取件码 123***',
    '取件码 ***123',
    '取件码是SF12345678',
    '取件码 123XX',
    '取件码 123' + ' '.repeat(500),
  ]
  for (const body of messages) {
    const harmony = harmonyParsePickupNotification(body, now)
    const gen = NishiPickup.extractPickupMessage(body, now)
    if (harmony === undefined) {
      assert.equal(gen, undefined, body)
    } else {
      assert.ok(gen !== undefined, body)
      assert.equal(gen.code, harmony.code, body)
      assert.equal(gen.carrier, harmony.carrier, body)
      assert.equal(gen.station, harmony.station, body)
      assert.equal(gen.trackingNo ?? '', harmony.trackingNo, body)
      assert.equal(gen.receivedAt, harmony.receivedAt, body)
    }
  }

  const notif = NishiPickup.extractPickupNotification('com.cainiao.wireless', '包裹到站', '取件码 A12-3456', now)
  assert.ok(notif !== undefined)
  assert.equal(notif.station, '菜鸟驿站')
  assert.equal(notif.carrier, '菜鸟驿站')
  assert.equal(NishiPickup.normalizeStationName('包裹已到妈妈驿站'), '妈妈驿站')
  assert.equal(NishiPickup.containsVerificationCode('Your OTP is 123456'), true)
})

test('SF identity formula and pickup parser match Harmony client', () => {
  const timeSec = 1640010000 + 150610521
  assert.equal(
    NishiPickup.buildSfIdentityCode(timeSec, '2853414300'),
    sfBuildLocalIdentityCode(timeSec, '2853414300'),
  )
  const sfNo = 'SF123456789012'
  assert.equal(NishiPickup.parseSfPickup('{"code":"200"}', sfNo), undefined)
  assert.equal(NishiPickup.parseSfPickup('{"billCode":"SF123456789013","pickupCode":"4112"}', sfNo), undefined)
  assert.equal(NishiPickup.parseSfPickup('{"state":"already_out_warehouse","pickupCode":"4112"}', sfNo), undefined)
  assert.equal(NishiPickup.parseSfPickup('{"outTime":100,"state":"wait_out_warehouse","pickupCode":"4112"}', sfNo), undefined)
  assert.deepEqual(
    NishiPickup.parseSfPickup('{"outTime":0,"pickupCode":"0412"}', sfNo),
    new NishiPickup.PickupCode(sfNo, NishiPickup.PlatformCases.Sf, '0412'),
  )
})

test('PDD error sanitizer, identity parser, and pickup parser match Harmony client', () => {
  const errors = [
    ['手机号 13800138000 发码过频', '40012'],
    ['138****1234', '40012'],
    ['{"uid":123456}', '40012'],
    ['见 https://example.com/help', '40012'],
    ['账户 123456789 异常', '40012'],
    ['操作过于频繁，请稍后再试', '54001'],
    ['', '40001'],
  ]
  for (const [msg, code] of errors) {
    assert.equal(NishiPickup.sanitizePddError(msg, code), harmonyPddSanitizeError(msg, code), `${msg}/${code}`)
  }

  const now = 1850000000000
  const identityCases = [
    { identification_code: 'DD-SAMPLE-01', expire_mills: 603000 },
    { identification_code: 'DD-SAMPLE-01', expire_mills: '603000' },
    { identification_code: 'DD-SAMPLE-01', expire_mills: now + 603000 },
    { identification_code: 'DD-SAMPLE-01', expire_mills: 0 },
    { identification_code: 'DD-SAMPLE-01', expire_mills: -1 },
    { identification_code: 'DD-SAMPLE-01', expire_mills: 1 },
    { identification_code: 'DD-SAMPLE-01', expire_mills: null },
    { identification_code: 'DD-SAMPLE-01', expire_mills: 'wrong' },
    { identification_code: 'DD-SAMPLE-01', expire_mills: now - 1 },
    { identification_code: 'DD-****-01', expire_mills: 603000 },
    { identification_code: 12345678, expire_mills: 603000 },
  ]
  for (const payload of identityCases) {
    let harmony = undefined
    try { harmony = harmonyPddParseIdentity(payload, now) } catch { harmony = undefined }
    const gen = NishiPickup.parsePddIdentity(JSON.stringify(payload), now)
    if (harmony === undefined) {
      assert.equal(gen, undefined, JSON.stringify(payload))
    } else {
      assert.ok(gen !== undefined, JSON.stringify(payload))
      assert.equal(PLATFORM_TO_HARMONY.get(gen.platform), harmony.platform)
      assert.equal(gen.type, NishiPickup.CodeTypeCases.Barcode)
      assert.equal(gen.content, harmony.content)
      assert.equal(gen.expireAt, harmony.expireAt)
    }
  }

  const no = 'YT123456789012'
  const pickupCases = [
    { status_type: 400, pick_code: '取件码：A-05-0432' },
    { pick_code: '***', track_desc: '已放入驿站，取货码 4-12-0801' },
    { track_desc: '取件码 123***', verify_code: '663344' },
    { tracking_number: no, pickup_code: no },
    { status_type: '500', pick_code: '1111' },
    { track_desc: '已取件，取件码 1111' },
    { status_type_desc: '已过期', pick_code: '1111' },
    { status_type: 200, status_type_desc: '待签收' },
    { track_desc: '已到达[妈妈驿站]东门门店，取件码 9-1-2026' },
  ]
  for (const payload of pickupCases) {
    const harmony = harmonyPddParsePickup(payload)
    const gen = NishiPickup.parsePddPickup(JSON.stringify(payload))
    assert.ok(gen !== undefined)
    assert.equal(STATUS_TO_HARMONY.get(gen.status), harmony.status, JSON.stringify(payload))
    assert.equal(gen.code ?? '', harmony.code, JSON.stringify(payload))
  }
})

test('Taobao search matching and login URL origin verification enforce canonical rules', () => {
  const no = 'YT123456789012'
  const mixed = JSON.stringify({
    data: {
      data: {
        pkgResultResps: [{
          stationName: '测试驿站',
          certainPickupWaybillList: [
            { pickupCode: '1111' },
            { waybillNo: 'YT1234****9012', pickupCode: '2222' },
            { waybillNo: 'yt123456789012', status: '3', stationType: 'YZ', pickupCode: 'A-12-0304' },
          ],
        }],
      },
    },
  })
  assert.deepEqual(
    NishiPickup.matchTaobaoSearch(mixed, no),
    new NishiPickup.TaobaoSearchMatch('测试驿站', 'YZ', 'A-12-0304', NishiPickup.ExpressStatusCases.WaitPickup),
  )

  const closed = JSON.stringify({
    data: {
      data: {
        pkgResultResps: [{
          stationName: '测试驿站',
          certainPickupWaybillList: [
            { waybillNo: no, status: '3', pickupCode: 'A-12-0304' },
            { waybillNo: no, status: '4', pickupCode: 'A-12-0304' },
          ],
        }],
      },
    },
  })
  assert.deepEqual(
    NishiPickup.matchTaobaoSearch(closed, no),
    new NishiPickup.TaobaoSearchMatch('测试驿站', undefined, undefined, NishiPickup.ExpressStatusCases.Picked),
  )

  assert.equal(NishiPickup.acceptsLoginUrl(NishiPickup.PlatformCases.Taobao, 'https://login.m.taobao.com/login.htm'), true)
  assert.equal(NishiPickup.acceptsLoginUrl(NishiPickup.PlatformCases.Pdd, 'https://mobile.yangkeduo.com/psnl_verification.html'), true)
  assert.equal(NishiPickup.acceptsLoginUrl(NishiPickup.PlatformCases.Sf, 'https://appassets.androidplatform.net/assets/sf_geetest.html'), true)
  assert.equal(NishiPickup.acceptsLoginUrl(NishiPickup.PlatformCases.Taobao, 'http://login.m.taobao.com/'), false)
  assert.equal(NishiPickup.acceptsLoginUrl(NishiPickup.PlatformCases.Taobao, 'https://x@taobao.com/'), false)
  assert.equal(NishiPickup.acceptsLoginUrl(NishiPickup.PlatformCases.Taobao, 'https://taobao.com:444/'), false)
  assert.equal(NishiPickup.acceptsLoginUrl(NishiPickup.PlatformCases.Pdd, 'https://example.org/?url=https://mobile.yangkeduo.com/'), false)
  assert.equal(NishiPickup.acceptsLoginUrl(NishiPickup.PlatformCases.Sf, 'https://appassets.androidplatform.net/assets/other.html'), false)
})
