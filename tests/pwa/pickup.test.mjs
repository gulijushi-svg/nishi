import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  parsePickupSms, encodeCode128Modules, renderCode128Svg,
  extractWaybill, extractSfStaticSeg, buildSfIdentityCode,
} from '../../pwa/pickup.js'
import { createAppServer } from '../../pwa/server/index.mjs'

test('parsePickupSms extracts code, carrier, station, and waybill while rejecting OTP messages', () => {
  const res = parsePickupSms('【菜鸟驿站】您的顺丰包裹（运单号 SF1234567890123）已到达东门菜鸟驿站，凭取件码 A-12-0345 取件。', 1700000000000)
  assert.ok(res)
  assert.equal(res.code, 'A-12-0345')
  assert.equal(res.carrier, '顺丰速运')
  assert.equal(res.station, '菜鸟驿站')
  assert.equal(res.trackingNo, 'SF1234567890123')
  assert.equal(res.status, '待取件')

  const otp = parsePickupSms('【郑州师范学院】您的登录验证码为 849201，5分钟内有效。')
  assert.equal(otp, null)
})

test('encodeCode128Modules and renderCode128Svg produce valid Code 128 bars', () => {
  const mods = encodeCode128Modules('SF1234567890')
  assert.ok(mods.length > 100)
  const svg = renderCode128Svg('SF1234567890')
  assert.ok(svg.startsWith('<svg class="barcode"'))
  assert.ok(svg.includes('<rect'))
  assert.equal(renderCode128Svg('中文不支持'), '')
})

test('extractWaybill and SF offline dynamic identity code match nishi-spec', () => {
  assert.equal(extractWaybill('单号：ZTO773018492019 已发出'), 'ZTO773018492019')
  assert.equal(extractWaybill('13800138000'), '')
  assert.equal(extractSfStaticSeg('150610521ACS2853414300'), '2853414300')
  assert.equal(extractSfStaticSeg('2853414300'), '2853414300')
  assert.equal(extractSfStaticSeg('bad'), '')
  assert.equal(buildSfIdentityCode(1790620521, '150610521ACS2853414300'), '150610521ACS2853414300')
})

test('Taobao/Cainiao pickup server API supports SMS multi-account login, mtop token refresh, packages, identity codes, and encrypted persistence', async () => {
  let mtopCalls = 0
  const freshToken = 'abcdef1234567890abcdef1234567890'
  const mockFetch = async (url, init = {}) => {
    const u = String(url)
    const headers = new Headers()
    const makeRes = (status, body, setCookies = [], location = '') => {
      for (const sc of setCookies) headers.append('set-cookie', sc)
      if (location) headers.set('location', location)
      return {
        status,
        headers: {
          get: k => headers.get(k),
          getSetCookie: () => setCookies,
        },
        text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
      }
    }

    if (u.includes('/havanaone/login/login.htm')) {
      return makeRes(200, '<script>window._csrf="0123456789abcdef0123456789abcdef"</script>', ['cna=testcna; Path=/'])
    }
    if (u.includes('/sms/sendSms.do')) {
      const body = String(init.body || '')
      assert.ok(body.includes('loginId=13800138000'))
      return makeRes(200, { content: { data: { smsToken: 'sm2_test_token_123' } } })
    }
    if (u.includes('/sms/login.do')) {
      return makeRes(200, { content: { data: { redirectUrl: 'https://passport.taobao.com/havanaone/login/multiAccountSelect.htm?ctx=1' } } })
    }
    if (u.includes('/multiAccountSelect.htm')) {
      const html = `window.viewData={"returnUrl":"https:\\/\\/passport.taobao.com\\/havanaone\\/login\\/continue.htm?contextToken=ctx1","mutiAccountDOS":[{"uniqId":"u_999","taobaoNick":"zznu_demo","isMostFrequently":true,"lastActiveTime":"2026-12-27"}]}`
      return makeRes(200, html)
    }
    if (u.includes('/continue.htm')) {
      assert.ok(u.includes('uniqId=u_999'))
      return makeRes(200, '<html>ok</html>', [
        'cookie2=ck2_demo_secret; Path=/',
        'unb=99887766; Path=/',
        'tracknick=zznu_demo; Path=/',
      ])
    }
    if (u.includes('h5api.m.taobao.com/h5/')) {
      const parsed = new URL(u)
      const apiName = parsed.searchParams.get('api')
      const dataStr = parsed.searchParams.get('data') || '{}'
      const t = parsed.searchParams.get('t')
      const sign = parsed.searchParams.get('sign')
      const cookie = String(init.headers?.Cookie || '')
      mtopCalls++

      // First call to queryMultiStationPackages simulates TOKEN_EMPTY two-step refresh
      if (apiName === 'mtop.cainiao.pickup.search.queryMultiStationPackages' && !cookie.includes(`_m_h5_tk=${freshToken}`)) {
        return makeRes(200, { ret: ['FAIL_SYS_TOKEN_EMPTY::令牌为空'] }, [
          `_m_h5_tk=${freshToken}_1799999999999; Path=/`,
          '_m_h5_tk_enc=enc123; Path=/',
        ])
      }
      if (cookie.includes(`_m_h5_tk=${freshToken}`)) {
        const expected = crypto.createHash('md5').update(`${freshToken}&${t}&12574478&${dataStr}`).digest('hex')
        assert.equal(sign, expected)
      }
      if (apiName === 'mtop.cainiao.pickup.search.getTimeStamp') {
        return makeRes(200, { ret: ['SUCCESS::调用成功'], data: { t: String(Date.now()) } })
      }
      if (apiName === 'mtop.cainiao.pickup.search.queryMultiStationPackages') {
        const p = JSON.parse(dataStr)
        if (p.stationType === 'XY' && p.pageNo === 1) {
          return makeRes(200, {
            ret: ['SUCCESS::调用成功'],
            data: {
              data: {
                stationPackageAssembleList: [{
                  stationMessageDTO: { stationName: '郑州师范东校区菜鸟驿站', stationAddress: '惠济区英才街16号' },
                  groupList: [{
                    certainPickupWaybillList: [{
                      waybillNo: 'ZTO773018492019',
                      pickupCode: '12-3-4088',
                      stationId: 'st_1001',
                      stationType: 'XY',
                      upCpCode: 'ZTO',
                      status: '3',
                      collectionTime: '2026-12-27 10:30:00',
                    }],
                  }],
                }],
              },
            },
          })
        }
        return makeRes(200, { ret: ['SUCCESS::调用成功'], data: { data: { stationPackageAssembleList: [] } } })
      }
      if (apiName === 'mtop.cainiao.pickup.search.multiOneSearch') {
        return makeRes(200, {
          ret: ['SUCCESS::调用成功'],
          data: {
            data: {
              pkgResultResps: [{
                stationName: '郑州师范东校区菜鸟驿站',
                certainPickupWaybillList: [{ waybillNo: 'YT998877665544', pickupCode: '5-2-1099', status: '3', upCpCode: 'YTO' }],
              }],
            },
          },
        })
      }
      if (apiName === 'mtop.cainiao.pickup.query.logicdetail') {
        return makeRes(200, {
          ret: ['SUCCESS::调用成功'],
          data: {
            data: {
              pkgBasicInfo: { pkgStatus: '待取件', name: '李*' },
              pkgLogicDetailList: [{ currentStatus: '已入库', timeNode: '2026-12-27 10:30', traceDesc: '包裹已入东校区菜鸟驿站' }],
            },
          },
        })
      }
      if (apiName === 'mtop.cainiao.pickup.identity.getIdentityMessage') {
        return makeRes(200, { ret: ['SUCCESS::调用成功'], data: { data: { identityCode: 'XNST9876543210ABCDEF' } } })
      }
      if (apiName === 'mtop.cainiao.nbpickup.identitycode.get') {
        return makeRes(200, { ret: ['SUCCESS::调用成功'], data: { data: { model: { identityCode: 'CN9081726354', expireTime: '120' } } } })
      }
    }
    throw new Error(`Unexpected mock URL: ${u}`)
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nishi-pickup-test-'))
  let server = createAppServer({ fetchImpl: mockFetch, dataDir: tmpDir })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  let base = `http://127.0.0.1:${server.address().port}`
  let cookie = ''

  const req = async (p, method = 'GET', body = null) => {
    const res = await fetch(`${base}${p}`, {
      method,
      headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    const sc = res.headers.get('set-cookie')
    if (sc) cookie = sc.split(';')[0]
    return { status: res.status, json: await res.json() }
  }

  try {
    assert.equal((await req('/api/pickup/taobao/sms', 'POST', { phone: '13800138000' })).json.ok, true)
    const login1 = await req('/api/pickup/taobao/login', 'POST', { code: '1234' })
    assert.equal(login1.json.needsAccountSelect, true)
    assert.equal(login1.json.accounts[0].uniqId, 'u_999')

    const sel = await req('/api/pickup/taobao/select', 'POST', { uniqId: 'u_999' })
    assert.equal(sel.json.ok, true)
    assert.equal(sel.json.accounts.pickup.taobao.connected, true)
    assert.equal(sel.json.accounts.pickup.taobao.nick, 'zznu_demo')

    const pkgs = await req('/api/pickup/taobao/packages')
    assert.equal(pkgs.status, 200)
    assert.equal(pkgs.json.items.length, 1)
    assert.equal(pkgs.json.items[0].code, '12-3-4088')
    assert.equal(pkgs.json.items[0].carrier, '中通快递')
    assert.ok(mtopCalls >= 3)

    const found = await req('/api/pickup/taobao/search', 'POST', { trackingNo: 'YT998877665544' })
    assert.equal(found.json.item.code, '5-2-1099')

    const det = await req('/api/pickup/taobao/detail', 'POST', {
      trackingNo: 'ZTO773018492019', stationId: 'st_1001', stationType: 'XY', cpCode: 'ZTO',
    })
    assert.equal(det.json.detail.tracks[0].opName, '已入库')

    const tbId = await req('/api/pickup/taobao/identity?kind=taobao')
    assert.equal(tbId.json.identity.type, 'qr')
    assert.equal(tbId.json.identity.content, 'XNST9876543210ABCDEF')

    const cnId = await req('/api/pickup/taobao/identity?kind=cainiao')
    assert.equal(cnId.json.identity.type, 'barcode')
    assert.equal(cnId.json.identity.content, 'CN9081726354')

    // Persist to disk & restart server to verify encrypted session recovery
    server.store.flush()
    await new Promise(r => server.close(r))
    server = createAppServer({ fetchImpl: mockFetch, dataDir: tmpDir })
    await new Promise(r => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${server.address().port}`

    const boot = await req('/api/bootstrap')
    assert.equal(boot.json.accounts.pickup.taobao.connected, true)

    const out = await req('/api/pickup/taobao/logout', 'POST', {})
    assert.equal(out.json.accounts.pickup.taobao.connected, false)
  } finally {
    await new Promise(r => server.close(r))
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
