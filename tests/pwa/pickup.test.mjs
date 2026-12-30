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
import { TaobaoPickupClient } from '../../pwa/server/pickup.mjs'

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

test('parsePickupSms skips calendar dates in parcel context while keeping explicit codes', () => {
  assert.equal(parsePickupSms('快递将在12-12-2026送达'), null)
  assert.equal(parsePickupSms('取件码 12-12-2026')?.code, '12-12-2026')
  assert.equal(parsePickupSms('妈妈驿站 12-12-2026，凭442-2-809到店领取')?.code, '442-2-809')
  assert.equal(parsePickupSms('菜鸟驿站 A1-3-0543')?.code, 'A1-3-0543')
  assert.equal(parsePickupSms('包裹预计12-12-2026到，货架5-1-88')?.code, '5-1-88')
  assert.equal(parsePickupSms('菜鸟驿站 4-56-789＊'), null)
  assert.equal(parsePickupSms('中通包裹 *4-56-789'), null)
  assert.equal(parsePickupSms('取件码 4-xx-789'), null)
})

test('Taobao fetchCainiaoOutbound and fetchTaobaoIdentity match Android validation guards', async () => {
  const cred = {}
  const makeClient = (apiResponses) => {
    const client = new TaobaoPickupClient()
    client.mtopRequest = async (_c, api) => apiResponses[api]
    return client
  }
  const OUTBOUND = 'mtop.cainiao.nbpickup.identitycode.get'
  const TBID = 'mtop.cainiao.pickup.identity.getIdentityMessage'
  const wrapModel = model => ({ ret: ['SUCCESS::调用成功'], data: { data: { model } } })
  const allDenied = { certificated: false, weakCertificated: '0', xnCertificated: 0 }

  // 1. All-denied + non-issued code -> CHECK_WEB guidance without leaking code
  await assert.rejects(
    () => makeClient({ [OUTBOUND]: wrapModel({ ...allDenied, identityCode: 'OLD-001', expireTime: 30 }) }).fetchCainiaoOutbound(cred),
    err => err.message.includes('请在菜鸟网页查看出库码') && !err.message.includes('OLD-001'),
  )

  // 2. All-denied but issued barcode + valid TTL -> succeeds
  for (const [identityCode, ttl, expectedMs] of [['CNDEMO0123456789TEST', '600', 600000], ['AB123456789', 30, 30000]]) {
    const client = makeClient({ [OUTBOUND]: wrapModel({ ...allDenied, identityCode, expireTime: ttl }) })
    const before = Date.now()
    const res = await client.fetchCainiaoOutbound(cred)
    assert.equal(res.content, identityCode)
    assert.ok(res.expireAt >= before + expectedMs && res.expireAt <= Date.now() + expectedMs)
  }

  // 3. All-denied + valid issued code but invalid TTL -> CHECK_WEB message
  for (const badTtl of [undefined, 0, '10.5', true]) {
    const model = { ...allDenied, identityCode: 'CSDEMO0123456789TEST', expireTime: badTtl }
    await assert.rejects(
      () => makeClient({ [OUTBOUND]: wrapModel(model) }).fetchCainiaoOutbound(cred),
      err => err.message.includes('请在菜鸟网页查看出库码'),
    )
  }

  // 4. Non-uncertain flags with invalid TTL values -> generic rejection
  for (const badTtl of ['10.5', 0.1, true, 0, 86401]) {
    await assert.rejects(
      () => makeClient({ [OUTBOUND]: wrapModel({ identityCode: 'CN9081726354', expireTime: badTtl }) }).fetchCainiaoOutbound(cred),
      /菜鸟出库码暂不可用/,
    )
  }
  const okClient = makeClient({ [OUTBOUND]: wrapModel({ identityCode: 'CN9081726354', expireTime: '120' }) })
  assert.equal((await okClient.fetchCainiaoOutbound(cred)).content, 'CN9081726354')

  // 5. Explicit needVerify wins over uncertain flags
  await assert.rejects(
    () => makeClient({
      [OUTBOUND]: { ret: ['SUCCESS::调用成功'], data: { data: { model: { ...allDenied, needVerify: true, identityCode: 'OLD-001', expireTime: 30 } } } },
    }).fetchCainiaoOutbound(cred),
    /请在淘宝\/菜鸟官方页面完成身份验证/,
  )

  // 6. Taobao QR char checks
  const wrapTb = value => ({ ret: ['SUCCESS::调用成功'], data: { data: { identityCode: value } } })
  for (const bad of ['中文取件码测试123', 'XNST 987654321', 'XNST**987654', 'XNST 987654']) {
    await assert.rejects(() => makeClient({ [TBID]: wrapTb(bad) }).fetchTaobaoIdentity(cred), /未获取到有效的淘宝取件身份码/)
  }
  assert.equal((await makeClient({ [TBID]: wrapTb('XNST9876543210ABCDEF') }).fetchTaobaoIdentity(cred)).content, 'XNST9876543210ABCDEF')
})

test('Taobao searchWaybill falls back to station lists for missing/masked codes with bounded pages', async () => {
  const no = 'YT123456789012'
  const wrapPkgs = pkgs => ({
    ret: ['SUCCESS::调用成功'],
    data: { data: { stationPackageAssembleList: [{ stationMessageDTO: { stationName: '测试驿站' }, groupList: [{ certainPickupWaybillList: pkgs }] }] } },
  })
  const wrapSearch = pkgs => ({
    ret: ['SUCCESS::调用成功'],
    data: { data: { pkgResultResps: pkgs.length ? [{ stationName: '搜索驿站', certainPickupWaybillList: pkgs }] : [] } },
  })

  const runScenario = async ({ searchPkgs, stationByType, listRejects = false }) => {
    const client = new TaobaoPickupClient()
    const calls = []
    client.mtopRequest = async (_cred, api, _v, params) => {
      if (api === 'mtop.cainiao.pickup.search.multiOneSearch') return wrapSearch(searchPkgs)
      if (api === 'mtop.cainiao.pickup.search.queryMultiStationPackages') {
        calls.push({ stationType: params.stationType, pageNo: params.pageNo })
        if (listRejects) throw new Error('network down')
        const pageData = stationByType[params.stationType]?.[params.pageNo] || []
        return wrapPkgs(pageData)
      }
      throw new Error('unexpected api ' + api)
    }
    const res = await client.searchWaybill({}, no)
    return { res, calls }
  }

  // Case A: empty and masked codes refill from raw stationType 'YZ' only
  for (const pickupCode of ['', '1-**-1234']) {
    const { res, calls } = await runScenario({
      searchPkgs: [{ waybillNo: no, status: '3', stationType: 'YZ', pickupCode }],
      stationByType: { YZ: { 1: [{ waybillNo: no, status: '3', stationType: 'YZ', pickupCode: '3-2-1001', stationId: 'st_1', upCpCode: 'YTO' }] } },
    })
    assert.equal(res.code, '3-2-1001')
    assert.equal(res.status, '待取件')
    assert.equal(res.rawMeta.stationId, 'st_1')
    assert.ok(calls.length > 0 && calls.every(c => c.stationType === 'YZ'))
  }

  // Case B: usable code present -> zero station-list requests
  {
    const { res, calls } = await runScenario({
      searchPkgs: [{ waybillNo: no, status: '3', stationType: 'YZ', pickupCode: '5-2-1099' }],
      stationByType: {},
    })
    assert.equal(res.code, '5-2-1099')
    assert.equal(calls.length, 0)
  }

  // Case C: missing raw stationType -> queries STATION_TYPES and finds under XN
  {
    const { res, calls } = await runScenario({
      searchPkgs: [{ waybillNo: no, status: '3', pickupCode: '' }],
      stationByType: { XN: { 1: [{ waybillNo: no, status: '3', stationType: 'XN', pickupCode: '7-1-200', stationId: 'st_xn' }] } },
    })
    assert.equal(res.code, '7-1-200')
    assert.deepEqual([...new Set(calls.map(c => c.stationType))], ['XY', 'YZ', 'XN'])
  }

  // Case D: repeated non-matching pages stop at 5 pages per stationType / early on repeated batch
  {
    const other = [{ waybillNo: 'YT000000000001', status: '3', pickupCode: '1-1-1' }]
    const { calls } = await runScenario({
      searchPkgs: [{ waybillNo: no, status: '3', stationType: 'YZ', pickupCode: '' }],
      stationByType: { YZ: { 1: other, 2: other, 3: other, 4: other, 5: other } },
    })
    assert.equal(calls.filter(c => c.stationType === 'YZ').length, 2, 'stops on no-progress page 2 instead of paging to 5')
  }
  {
    // Different tracking numbers per page to avoid no-progress break -> capped at 5 pages
    const client = new TaobaoPickupClient()
    let pages = 0
    client.fetchStationPage = async (_c, _st, page) => {
      pages++
      return [{ trackingNo: `YT0000000000${page}X`, status: '待取件', code: '1-1-1' }]
    }
    const out = await client.findInStationList({}, no, ['YZ'])
    assert.equal(out, null)
    assert.equal(pages, 5)
  }

  // Case E: non-ParseFailed list error (e.g. network) on a codeless search match -> still returns original match;
  // but an actionable auth/bind/rate-limit error propagates rather than returning a misleading codeless card.
  {
    const { res } = await runScenario({
      searchPkgs: [{ waybillNo: no, status: '3', stationType: 'YZ', pickupCode: '' }],
      stationByType: {},
      listRejects: true,
    })
    assert.ok(res)
    assert.equal(res.trackingNo, no)
    assert.equal(res.code, '')
  }

  // Case F: multiOneSearch returns no match but list has it (or empty -> null)
  {
    const { res } = await runScenario({
      searchPkgs: [],
      stationByType: { XY: { 1: [{ waybillNo: no, status: '3', stationType: 'XY', pickupCode: '9-3-77' }] } },
    })
    assert.equal(res.code, '9-3-77')
  }
  {
    const { res } = await runScenario({ searchPkgs: [], stationByType: {} })
    assert.equal(res, null)
  }
})

test('Taobao searchWaybill/findInStationList fallback distinguishes ParseFailed from auth/bind/rate-limit', async () => {
  const no = 'YT123456789012'
  const wrapPkgs = pkgs => ({
    ret: ['SUCCESS::调用成功'],
    data: { data: { stationPackageAssembleList: pkgs.length ? [{ stationMessageDTO: { stationName: '列表驿站' }, groupList: [{ certainPickupWaybillList: pkgs }] }] : [] } },
  })
  const wrapSearch = pkgs => ({
    ret: ['SUCCESS::调用成功'],
    data: { data: { pkgResultResps: pkgs.length ? [{ stationName: '搜索驿站', certainPickupWaybillList: pkgs }] : [] } },
  })

  const makeClient = ({ searchError, searchPkgs = [], listBehavior }) => {
    const client = new TaobaoPickupClient()
    client.mtopRequest = async (_cred, api, _v, params) => {
      if (api === 'mtop.cainiao.pickup.search.multiOneSearch') {
        if (searchError) throw searchError
        return wrapSearch(searchPkgs)
      }
      if (api === 'mtop.cainiao.pickup.search.queryMultiStationPackages') {
        return listBehavior(params.stationType, params.pageNo)
      }
      throw new Error('unexpected api ' + api)
    }
    return client
  }

  // 1. multiOneSearch ParseFailed (business fail / non-JSON / success:false) -> falls back to station list
  for (const msg of ['淘宝暂未返回可用数据，请稍后重试', '淘宝响应格式异常', '平台暂未返回可用数据，请稍后重试']) {
    const client = makeClient({
      searchError: new Error(msg),
      listBehavior: (st, page) => (st === 'XY' && page === 1)
        ? wrapPkgs([{ waybillNo: no, status: '3', stationType: 'XY', pickupCode: '4-2-88' }])
        : wrapPkgs([]),
    })
    const res = await client.searchWaybill({}, no)
    assert.equal(res?.code, '4-2-88')
  }

  // 1b. multiOneSearch checkCainiaoAccess success:false (ParseFailed) with empty list -> returns null
  {
    const client = new TaobaoPickupClient()
    client.mtopRequest = async (_c, api) => {
      if (api === 'mtop.cainiao.pickup.search.multiOneSearch') return { ret: ['SUCCESS::调用成功'], data: { success: false } }
      return wrapPkgs([])
    }
    assert.equal(await client.searchWaybill({}, no), null)
  }

  // 2. multiOneSearch auth / bind / rate-limit errors must STILL rethrow (no list fallback)
  for (const msg of ['淘宝登录态已过期，请重新登录', '请在淘宝/菜鸟官方页面绑定手机号后再试', '请在淘宝/菜鸟官方页面完成身份验证', '菜鸟驿站暂无档案，请先在淘宝或菜鸟打开一次驿站页', '请在淘宝/菜鸟官方页面确认授权', '请求过于频繁，请稍后再试', '淘宝接口限流，请稍后再试', 'network down']) {
    let listCalled = false
    const client = makeClient({
      searchError: new Error(msg),
      listBehavior: () => { listCalled = true; return wrapPkgs([]) },
    })
    await assert.rejects(() => client.searchWaybill({}, no), new RegExp(msg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    assert.equal(listCalled, false, `should not fall back to station list for ${msg}`)
  }

  // 3. multiOneSearch empty result -> list auth/bind/rate-limit/unsupported error handling
  for (const msg of ['请在淘宝/菜鸟官方页面绑定手机号后再试', '淘宝登录态已过期，请重新登录', '请求过于频繁，请稍后再试', '请在淘宝/菜鸟官方页面确认授权']) {
    const client = makeClient({
      searchPkgs: [],
      listBehavior: st => { if (st === 'XY') throw new Error(msg); return wrapPkgs([]) },
    })
    await assert.rejects(() => client.searchWaybill({}, no), new RegExp(msg))
  }
  // Unsupported station type / ParseFailed on one station type is swallowed; other station types still searched.
  {
    const client = makeClient({
      searchPkgs: [],
      listBehavior: (st, page) => {
        if (st === 'XY') throw new Error('不支持的站点类型: XY')
        if (st === 'YZ' && page === 1) throw new Error('淘宝暂未返回可用数据，请稍后重试')
        if (st === 'XN' && page === 1) return wrapPkgs([{ waybillNo: no, status: '3', pickupCode: '6-1-9' }])
        return wrapPkgs([])
      },
    })
    assert.equal((await client.searchWaybill({}, no))?.code, '6-1-9')
  }

  // 4. Masked/codeless 待取件 search match + list finds nothing:
  //    - actionable list error (even non-auth network or rate-limit? -> actionable auth/bind/rate-limit) surfaces
  //    - list completes cleanly -> returns original search match
  {
    const masked = [{ waybillNo: no, status: '3', stationType: 'YZ', pickupCode: '' }]
    const authErr = new Error('请在淘宝/菜鸟官方页面绑定手机号后再试')
    const c1 = makeClient({
      searchPkgs: masked,
      listBehavior: () => { throw authErr },
    })
    await assert.rejects(() => c1.searchWaybill({}, no), /绑定手机号/)

    const rateErr = new Error('请求过于频繁，请稍后再试')
    const c2 = makeClient({ searchPkgs: masked, listBehavior: () => { throw rateErr } })
    await assert.rejects(() => c2.searchWaybill({}, no), /过于频繁/)

    const c3 = makeClient({ searchPkgs: masked, listBehavior: () => wrapPkgs([]) })
    const kept = await c3.searchWaybill({}, no)
    assert.equal(kept?.trackingNo, no)
    assert.equal(kept?.code, '')
  }

  // 5. findInStationList direct: rethrowAuth true still swallows ParseFailed, rethrows auth errors (broadened regex)
  {
    const client = new TaobaoPickupClient()
    client.fetchStationPage = async () => { throw new Error('请在淘宝/菜鸟官方页面确认授权') }
    await assert.rejects(() => client.findInStationList({}, no, ['YZ']), /确认授权/)
    client.fetchStationPage = async () => { throw new Error('站点类型不支持') }
    assert.equal(await client.findInStationList({}, no, ['YZ'], { rethrowAuth: true }), null)
  }
})
