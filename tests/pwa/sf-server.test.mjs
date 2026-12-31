import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { SfError, SfServerClient, mergeSetCookies } from '../../pwa/server/sf.mjs'

// 所有测试严格使用注入的 fake fetchImpl，绝不触发任何真实网络请求。
function md5(s) {
  return crypto.createHash('md5').update(String(s), 'utf8').digest('hex')
}

function makeRes(body, { status = 200, headers = {}, setCookies = [] } = {}) {
  const h = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]))
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) { return h.get(String(name).toLowerCase()) || null },
      getSetCookie() { return setCookies.slice() },
    },
    async text() { return text },
  }
}

function makeJar() {
  const cookies = new Map()
  return {
    header() {
      return Array.from(cookies.entries()).map(([k, v]) => `${k}=${v}`).join('; ')
    },
    cookie(name) { return cookies.get(name) },
  }
}

function recordFetch(handler) {
  const calls = []
  const fn = async (url, init = {}) => {
    calls.push({ url, init, at: Date.now() })
    return handler(url, init, calls.length)
  }
  fn.calls = calls
  return fn
}

function expectedYjySignature(init, token, query = {}) {
  const method = String(init.method || 'GET').toUpperCase()
  const nonce = init.headers['X-Ca-Nonce']
  const ts = init.headers['X-Ca-Timestamp']
  const fields = {
    METHOD: method,
    'X-Ca-Sign-Type': 'MD5',
    'X-Ca-Nonce': nonce,
    'X-Ca-Timestamp': ts,
    'YJY-Auth': token,
    ...query,
  }
  if (init.body) fields.BODY = md5(init.body)
  const body = Object.keys(fields).sort()
    .filter(k => fields[k] !== null && fields[k] !== undefined && String(fields[k]) !== '')
    .map(k => `${k}=${fields[k]}`)
    .join('&')
  return md5(`${body}&key=VMnINXNTHW9ij3Il`)
}

function encryptKvEnvelope(envelope, k) {
  const key = crypto.createHash('sha1').update('iYsM5rKhgq2NNoMX' + k, 'utf8').digest().subarray(0, 16)
  const cipher = crypto.createCipheriv('aes-128-ecb', key, null)
  const v = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(envelope), 'utf8')), cipher.final()]).toString('base64')
  return JSON.stringify({ k, v, code: '200', success: true })
}

test('mergeSetCookies merges updates and removes deletion cookies without touching inputs', () => {
  const existing = 'a=1; sessionId=old; JSESSIONID=keep'
  const merged = mergeSetCookies(existing, [
    'sessionId=newval; Path=/; HttpOnly',
    'extra=42; Path=/',
    'a=gone; Max-Age=0; Path=/',
    'JSESSIONID=gone2; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/',
    'dead=1; Max-Age=-5; Path=/',
    'bad-cookie-without-equals',
    '',
  ])
  const map = Object.fromEntries(merged.split('; ').map(s => {
    const i = s.indexOf('=')
    return [s.slice(0, i), s.slice(i + 1)]
  }))
  assert.deepEqual(map, { sessionId: 'newval', extra: '42' })
  assert.equal(existing, 'a=1; sessionId=old; JSESSIONID=keep')
  assert.equal(mergeSetCookies('', []), '')
})

test('SfError carries code, httpStatus and sessionExpired only for NEED_LOGIN', () => {
  const e1 = new SfError('expired', 'NEED_LOGIN', 401)
  assert.equal(e1.name, 'SfError')
  assert.equal(e1.code, 'NEED_LOGIN')
  assert.equal(e1.httpStatus, 401)
  assert.equal(e1.sessionExpired, true)
  const e2 = new SfError('biz', '700001', 400)
  assert.equal(e2.sessionExpired, false)
})

test('MIMP sendSmsCode sends exact body & MD5 signature headers and checks business errors', async () => {
  const fixedTs = 1767225600123
  const fake = recordFetch(async (url, init) => {
    assert.equal(url, 'https://mcs-mimp-web.sf-express.com/mcs-mimp/sendValidCode')
    assert.equal(init.method, 'POST')
    assert.equal(init.redirect, 'manual')
    assert.ok(init.signal instanceof AbortSignal)
    return makeRes({ success: true, obj: true })
  })
  const client = new SfServerClient(fake, { now: () => fixedTs, yjyMinIntervalMs: 0 })
  const st = {}
  const captcha = {
    lot_number: 'lot-1', captcha_output: 'out-1', pass_token: 'pass-1', gen_time: '1700000000', extra_ignored: 'x',
  }
  const ret = await client.sendSmsCode(st, '13800138000', captcha)
  assert.deepEqual(ret, { ok: true })
  assert.equal(fake.calls.length, 1)
  const { init } = fake.calls[0]
  assert.deepEqual(JSON.parse(init.body), {
    sendMobile: '13800138000',
    captcha_args: {
      lot_number: 'lot-1',
      captcha_output: 'out-1',
      pass_token: 'pass-1',
      gen_time: '1700000000',
    },
  })
  assert.equal(init.headers['Content-Type'], 'application/json;charset=UTF-8')
  assert.equal(init.headers['User-Agent'], 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36')
  assert.equal(init.headers.Origin, 'https://mcs-mimp-web.sf-express.com')
  assert.equal(init.headers.Referer, 'https://mcs-mimp-web.sf-express.com/login')
  assert.equal(init.headers.channel, 'weixin')
  assert.equal(init.headers.platform, 'OTHER')
  assert.equal(init.headers.sysCode, 'MCS-MIMP-CORE')
  assert.equal(init.headers.timestamp, String(fixedTs))
  assert.equal(init.headers.signature, md5(`token=wwesldfs29aniversaryvdld29&timestamp=${fixedTs}&sysCode=MCS-MIMP-CORE`))

  const failFake = recordFetch(async () => makeRes({
    success: false, errorCode: '700001', errorMessage: '未进行滑块验证',
  }))
  const c2 = new SfServerClient(failFake, { yjyMinIntervalMs: 0 })
  await assert.rejects(() => c2.sendSmsCode({}, '13800138000', captcha), (e) => {
    assert.ok(e instanceof SfError)
    assert.match(e.message, /未进行滑块验证/)
    assert.equal(e.sessionExpired, false)
    assert.equal(e.httpStatus, 400)
    return true
  })

  // 缺少极验四件套不发请求
  const noCaptchaFake = recordFetch(async () => { throw new Error('should not fetch') })
  const c3 = new SfServerClient(noCaptchaFake, { yjyMinIntervalMs: 0 })
  await assert.rejects(() => c3.sendSmsCode({}, '13800138000', null), SfError)
  assert.equal(noCaptchaFake.calls.length, 0)
})

test('MIMP loginByMobile merges Set-Cookie, sets phone, mints staticSeg, tolerates mint failure, rejects wrong SMS', async () => {
  const ts = 1767225600999
  const fake = recordFetch(async (url, init) => {
    if (url.endsWith('/mcs-mimp/loginByMobile')) {
      assert.deepEqual(JSON.parse(init.body), {
        channel: 'WEIXIN', mobile: '13900139000', validCode: '482910', from: 'weixin',
      })
      return makeRes({ success: true }, {
        setCookies: [
          'sessionId=sess-abc; Path=/; HttpOnly',
          'JSESSIONID=jsess-1; Path=/; HttpOnly',
          'temp=gone; Max-Age=0; Path=/',
          '_login_user_id_=uid-9; Path=/',
        ],
      })
    }
    if (url.endsWith('createIdentityCode')) {
      assert.match(init.headers.Cookie, /sessionId=sess-abc/)
      assert.match(init.headers.Cookie, /JSESSIONID=jsess-1/)
      assert.doesNotMatch(init.headers.Cookie, /temp=/)
      assert.equal(init.headers.Referer, 'https://mcs-mimp-web.sf-express.com/origin/a/mimp-member-right/campusZoneId')
      assert.equal(init.body, '{}')
      return makeRes({ success: true, obj: '150610521ACS2853414300' }, {
        setCookies: ['sessionId=sess-def; Path=/; HttpOnly'],
      })
    }
    throw new Error('unexpected url ' + url)
  })
  const client = new SfServerClient(fake, { now: () => ts, yjyMinIntervalMs: 0 })
  const st = {}
  const out = await client.loginByMobile(st, '13900139000', '482910')
  assert.deepEqual(out, { phone: '13900139000', staticSeg: '2853414300' })
  assert.equal(st.phone, '13900139000')
  assert.equal(st.staticSeg, '2853414300')
  assert.match(st.mimpCookieHeader, /sessionId=sess-def/)
  assert.match(st.mimpCookieHeader, /JSESSIONID=jsess-1/)
  assert.match(st.mimpCookieHeader, /_login_user_id_=uid-9/)
  assert.equal(fake.calls.length, 2)

  // 登录成功但 mint 静态段失败 -> 登录仍成功，staticSeg 为 null
  const mintFailFake = recordFetch(async (url) => {
    if (url.endsWith('/loginByMobile')) {
      return makeRes({ success: true }, { setCookies: ['JSESSIONID=j1; Path=/'] })
    }
    return makeRes({ success: false, errorCode: '500', errorMessage: '服务繁忙' })
  })
  const c2 = new SfServerClient(mintFailFake, { now: () => ts, yjyMinIntervalMs: 0 })
  const st2 = {}
  const out2 = await c2.loginByMobile(st2, '13900139000', '123456')
  assert.deepEqual(out2, { phone: '13900139000', staticSeg: null })
  assert.equal(st2.mimpCookieHeader, 'JSESSIONID=j1')
  assert.equal(st2.staticSeg, undefined)

  // 验证码错误 -> 透传 errorMessage，非 sessionExpired
  const wrongFake = recordFetch(async () => makeRes({
    success: false, errorCode: '700002', errorMessage: '短信验证码错误',
  }, { setCookies: ['sessionId=not-enough-without-biz-ok; Path=/'] }))
  const c3 = new SfServerClient(wrongFake, { yjyMinIntervalMs: 0 })
  await assert.rejects(() => c3.loginByMobile({}, '13900139000', '000000'), (e) => {
    assert.ok(e instanceof SfError)
    assert.match(e.message, /短信验证码错误/)
    assert.equal(e.sessionExpired, false)
    return true
  })

  // 无 Set-Cookie 会话字段 -> 拒绝判定登录成功
  const noCookieFake = recordFetch(async () => makeRes({ success: true }, { setCookies: ['foo=bar; Path=/'] }))
  const c4 = new SfServerClient(noCookieFake, { yjyMinIntervalMs: 0 })
  await assert.rejects(() => c4.loginByMobile({}, '13900139000', '123456'), SfError)
})

test('MIMP session expiry: HTTP 401, HTML "<" body, login redirect all throw NEED_LOGIN 401 with sessionExpired', async () => {
  const scenarios = [
    () => makeRes('', { status: 401 }),
    () => makeRes('  <!DOCTYPE html><html><body>login</body></html>'),
    () => makeRes('', { status: 302, headers: { Location: '/origin/login?redirect=1' } }),
    () => makeRes({ success: false, errorCode: 'USER_NOT_LOGIN', errorMessage: '未登录' }),
  ]
  for (const respond of scenarios) {
    const fake = recordFetch(async () => respond())
    const client = new SfServerClient(fake, { yjyMinIntervalMs: 0 })
    await assert.rejects(() => client.refreshIdentity({ mimpCookieHeader: 'JSESSIONID=x' }), (e) => {
      assert.ok(e instanceof SfError)
      assert.equal(e.code, 'NEED_LOGIN')
      assert.equal(e.httpStatus, 401)
      assert.equal(e.sessionExpired, true)
      return true
    })
  }

  // fetchPackages MIMP 会话失效同样 401
  const f401 = recordFetch(async () => makeRes('<html>login</html>'))
  await assert.rejects(
    () => new SfServerClient(f401, { yjyMinIntervalMs: 0 }).fetchPackages({ mimpCookieHeader: 'JSESSIONID=x' }),
    (e) => e instanceof SfError && e.sessionExpired && e.httpStatus === 401,
  )

  // 普通网络错误不是 NEED_LOGIN
  const netErr = async () => { throw new Error('ECONNRESET') }
  await assert.rejects(
    () => new SfServerClient(netErr, { yjyMinIntervalMs: 0 }).fetchPackages({ mimpCookieHeader: 'JSESSIONID=x' }),
    (e) => e instanceof SfError && !e.sessionExpired,
  )
})

test('MIMP fetchPackages maps queryStudentWaittingWaybill items and filters unusable codes', async () => {
  const rows = [
    {
      storeName: '郑州师范学院顺丰驿站', pickUpCode: '3-1-2048', waitingPickType: '0',
      address: '东区菜鸟旁', originateContacts: '杭州西湖', destinationContacts: '张老师',
      arrivalTime: 1767225600000,
    },
    { storeName: '顺丰北门驿站', pickUpCode: '123456789012' }, // 12 位纯数字假码 -> 过滤
    { storeName: '顺丰北门驿站', pickUpCode: 'A8B' },
    { storeName: '顺丰北门驿站', pickUpCode: 'A8B' }, // 相同驿站+码按 station+code 去重
  ]
  const fake = recordFetch(async (url, init) => {
    assert.equal(url, 'https://mcs-mimp-web.sf-express.com/mcs-mimp/commonPost/~memberManage~studentService~queryStudentWaittingWaybill')
    assert.equal(init.headers.Cookie, 'sessionId=valid')
    assert.equal(init.headers.signature, md5(`token=wwesldfs29aniversaryvdld29&timestamp=${init.headers.timestamp}&sysCode=MCS-MIMP-CORE`))
    return makeRes({ success: true, obj: rows }, {
      setCookies: ['mcs_refresh=rotated; Path=/'],
    })
  })
  const client = new SfServerClient(fake, { yjyMinIntervalMs: 0 })
  const st = { mimpCookieHeader: 'sessionId=valid' }
  const items = await client.fetchPackages(st)
  assert.equal(Array.isArray(items), true)
  assert.equal(items.length, 3)
  assert.deepEqual(items[0], {
    id: items[0].id,
    source: 'sf',
    code: '3-1-2048',
    carrier: '顺丰速运',
    station: '郑州师范学院顺丰驿站',
    stationAddress: '东区菜鸟旁',
    trackingNo: '',
    receivedAt: 1767225600000,
    status: '待取件',
    summary: '寄 杭州西湖 · 收 张老师',
    rawMeta: { stationId: '', stationType: '', cpCode: 'SF', mimp: true },
  })
  assert.match(items[0].id, /^sf-mimp-[0-9a-f]{12}$/)
  assert.equal(items[1].code, '')
  assert.equal(items[2].code, 'A8B')
  assert.equal(items[2].stationAddress, '')
  assert.match(st.mimpCookieHeader, /mcs_refresh=rotated/)
  // channelStatus / failedSources 为非枚举属性，不影响 deepEqual / JSON.stringify / Object.keys
  assert.equal(Object.keys(items).includes('channelStatus'), false)
  assert.equal(JSON.stringify(items).includes('channelStatus'), false)
  assert.deepEqual(items.channelStatus, {
    mimpAttempted: true, mimpOk: true, mimpAuthFailed: false,
    yjyAttempted: false, yjyOk: false, yjyAuthFailed: false,
    clearedMimp: false, clearedYjy: false,
  })
  assert.deepEqual(items.failedSources, [])

  // 空态无 obj 字段 -> 空数组
  const emptyFake = recordFetch(async () => makeRes({ success: true }))
  assert.deepEqual(await new SfServerClient(emptyFake, { yjyMinIntervalMs: 0 }).fetchPackages({ mimpCookieHeader: 'a=1' }), [])
})

test('YJY loginYjy strips prefix, verifies with signed GET, saves token on success only', async () => {
  const fixedTs = 1767225700000
  const fixedNonce = '11111111-2222-4333-8444-555555555555'
  let shouldFail = false
  const fake = recordFetch(async (url, init) => {
    if (shouldFail) return makeRes({ success: false, code: 'e-mini_200_B_101', msg: '登录失效' })
    return makeRes({ success: true, code: '200', data: { userId: 'u1' } })
  })
  const client = new SfServerClient(fake, {
    yjyMinIntervalMs: 0, now: () => fixedTs, randomUUID: () => fixedNonce,
  })
  const st = {}
  const out = await client.loginYjy(st, 'YJY-Auth: header.payload.sig')
  assert.deepEqual(out, { ok: true })
  assert.equal(st.yjyToken, 'header.payload.sig')
  assert.equal(fake.calls.length, 1)
  const call = fake.calls[0]
  assert.equal(call.url, 'https://ant.yshoufa.com/e-uc/user/v2/loginUserInfo')
  assert.equal(call.init.method, 'GET')
  assert.equal(call.init.redirect, 'manual')
  assert.ok(call.init.signal instanceof AbortSignal)
  assert.equal(call.init.headers['YJY-Auth'], 'header.payload.sig')
  assert.equal(call.init.headers['X-Ca-Sign-Type'], 'MD5')
  assert.equal(call.init.headers['X-Ca-Nonce'], fixedNonce)
  assert.equal(call.init.headers['X-Ca-Timestamp'], String(fixedTs))
  assert.equal(call.init.headers['X-Ca-Signature'], expectedYjySignature(call.init, 'header.payload.sig'))
  assert.equal(call.init.body, undefined)

  // Bearer 前缀剥离 + 失败不污染已有 token
  shouldFail = true
  await assert.rejects(
    () => client.loginYjy(st, 'Bearer bad-token'),
    (e) => e instanceof SfError && e.code === 'NEED_LOGIN' && e.httpStatus === 401 && e.sessionExpired && e.message === '驿收发凭证无效或已过期',
  )
  assert.equal(st.yjyToken, 'header.payload.sig')
  shouldFail = false
  await client.loginYjy(st, 'Bearer another.token.here')
  assert.equal(st.yjyToken, 'another.token.here')
  assert.equal(fake.calls[2].init.headers['YJY-Auth'], 'another.token.here')

  await assert.rejects(() => client.loginYjy(st, '   '), (e) => e.code === 'NEED_LOGIN')
  assert.equal(fake.calls.length, 3)
})

test('YJY loginYjy decrypts k/v AES-ECB envelope responses', async () => {
  const encrypted = encryptKvEnvelope({ success: true, code: '200', data: { uid: 1 } }, 'salt-key-123')
  const fake = recordFetch(async () => makeRes(encrypted))
  const client = new SfServerClient(fake, { yjyMinIntervalMs: 0 })
  const st = {}
  assert.deepEqual(await client.loginYjy(st, 'tok.jwt.val'), { ok: true })
  assert.equal(st.yjyToken, 'tok.jwt.val')
})

test('YJY searchWaybill, fetchPackages and fetchDetail use correct signed params and map ParcelItem/tracks', async () => {
  const fixedTs = 1767226000000
  let nonceSeq = 0
  const token = 'eyJhbGciOiJIUzI1NiJ9.payload.sig'
  const seen = []
  const detailPayload = {
    success: true,
    code: '200',
    data: {
      statusDesc: '运输中',
      detail: {
        routes: [
          { opName: '已揽收', acceptTime: '2026-12-27 10:00:00', remark: '顺丰已收取快件' },
          { status: '到达集散中心', opTime: '2026-12-27 14:00:00', opDesc: '快件到达郑州集散中心' },
        ],
      },
    },
  }

  const fake = recordFetch(async (url, init) => {
    seen.push({ url, init })
    const u = new URL(url)
    if (u.pathname === '/e-mini/mini/searchWaybill') {
      const body = JSON.parse(init.body)
      if (body.pageNum === 1) {
        return makeRes({
          success: true,
          code: '200',
          data: {
            pages: 2,
            records: [
              {
                billCode: 'SF100000000001', state: 'wait_out_warehouse', pickupCode: '6-3-118',
                stationId: 101, stationName: '顺丰东区驿站', inTime: 1767225000000,
              },
              {
                billCode: 'SF100000000002', state: 'already_out_warehouse', outTime: 1767225500000,
                pickupCode: '6-3-999', stationId: '102', stationName: '顺丰西区驿站',
              },
              {
                billCode: 'SF100000000003', state: 'wait_out_warehouse', pickupCode: '1234567890',
                stationId: '101', stationName: '顺丰东区驿站',
              },
            ],
          },
        })
      }
      if (body.pageNum === 2) {
        return makeRes({
          success: true,
          code: '200',
          data: {
            pages: 2,
            records: [{
              billCode: 'SF100000000004', state: 'wait_out_warehouse', pickupCode: '',
              stationId: 103, stationName: '顺丰南门驿站',
            }],
          },
        })
      }
      return makeRes({ success: true, code: '200', data: { records: [] } })
    }
    if (u.pathname === '/e-mini/warehouse/getWaybillInfo') {
      const body = JSON.parse(init.body)
      if (body.billCode !== 'SF100000000004') {
        return makeRes({ success: false, code: 'e-mini_1000_B_100', msg: '未查询到运单' })
      }
      if (String(body.stationId) === '101' || String(body.stationId) === '102') {
        return makeRes({ success: false, code: 'e-mini_1000_B_100', msg: '未查询到运单' })
      }
      assert.equal(String(body.stationId), '103')
      return makeRes({
        success: true, code: '200', data: { pickupCode: '8-2-777', stationName: '顺丰南门驿站', stationId: 103 },
      })
    }
    if (u.pathname === '/e-order/order/mini/route/detail') {
      return makeRes(encryptKvEnvelope(detailPayload, 'detail-salt'))
    }
    throw new Error('unexpected URL ' + url)
  })

  const client = new SfServerClient(fake, {
    yjyMinIntervalMs: 0, now: () => fixedTs, randomUUID: () => `nonce-${++nonceSeq}-1111-4111-8111-000000000000`,
  })
  const st = { yjyToken: token }

  // 1) searchWaybill 列表命中待取件
  const p1 = await client.searchWaybill(st, 'SF100000000001')
  assert.deepEqual(p1, {
    id: 'sf-yjy-SF100000000001',
    source: 'sf',
    code: '6-3-118',
    carrier: '顺丰速运',
    station: '顺丰东区驿站',
    stationAddress: '',
    trackingNo: 'SF100000000001',
    receivedAt: 1767225000000,
    status: '待取件',
    rawMeta: { stationId: '101', stationType: 'YJY', cpCode: 'SF' },
  })
  // 验证 searchWaybill POST 的 BODY MD5 签名
  const swCall = seen[0]
  assert.equal(swCall.url, 'https://ant.yshoufa.com/e-mini/mini/searchWaybill')
  assert.deepEqual(JSON.parse(swCall.init.body), { pageNum: 1, pageSize: 10, scanFlag: false })
  assert.equal(swCall.init.headers['X-Ca-Signature'], expectedYjySignature(swCall.init, token))
  assert.equal(swCall.init.headers['Content-Type'], 'application/json;charset=UTF-8')
  const bodyMd5 = md5(swCall.init.body)
  assert.ok(md5(`BODY=${bodyMd5}&METHOD=POST&X-Ca-Nonce=${swCall.init.headers['X-Ca-Nonce']}&X-Ca-Sign-Type=MD5&X-Ca-Timestamp=${fixedTs}&YJY-Auth=${token}&key=VMnINXNTHW9ij3Il`) === swCall.init.headers['X-Ca-Signature'])

  // 2) 已签收 + 假码过滤
  const p2 = await client.searchWaybill(st, 'sf100000000002')
  assert.equal(p2.status, '已签收')
  assert.equal(p2.code, '')
  const p3 = await client.searchWaybill(st, 'SF100000000003')
  assert.equal(p3.code, '') // 10 位纯数字假码被 usablePickupCode 过滤

  // 3) 第 2 页才出现（列表无码 -> 找到该单但 pickupCode 未过 usablePickupCode，或 getWaybillInfo 兜底精查）
  const p4 = await client.searchWaybill(st, 'SF100000000004')
  assert.ok(p4)
  assert.equal(p4.code, '8-2-777')
  assert.equal(p4.id, 'sf-yjy-SF100000000004')
  assert.equal(p4.rawMeta.stationId, '103')

  // 3b) 查不到且列表里也没有：返回 null
  const p5 = await client.searchWaybill(st, 'SF000000000000')
  assert.equal(p5, null)

  // 4) fetchPackages 合并 MIMP + YJY 并去重、过滤已签收/假码
  const mixedFake = recordFetch(async (url) => {
    if (String(url).includes('queryStudentWaittingWaybill')) {
      return makeRes({ success: true, obj: [{ storeName: '校园MIMP驿站', pickUpCode: '2-9-101' }] })
    }
    return makeRes({
      success: true,
      code: '200',
      data: {
        pages: 1,
        records: [
          { billCode: 'SF100000000001', state: 'wait_out_warehouse', pickupCode: '6-3-118', stationId: 101, stationName: '顺丰东区驿站' },
          { billCode: 'SF100000000002', state: 'wait_out_warehouse', outTime: 1767225500000, pickupCode: '6-3-999', stationId: 102, stationName: '顺丰西区驿站' },
        ],
      },
    })
  })
  const mixedClient = new SfServerClient(mixedFake, { yjyMinIntervalMs: 0 })
  const mixed = await mixedClient.fetchPackages({ mimpCookieHeader: 'sessionId=m1', yjyToken: token })
  assert.equal(mixed.length, 3)
  assert.equal(mixed[0].rawMeta.mimp, true)
  assert.equal(mixed[1].code, '6-3-118')
  assert.equal(mixed[1].trackingNo, 'SF100000000001')
  assert.equal(mixed[1].rawMeta.stationType, 'YJY')
  assert.equal(mixed[2].status, '已签收') // outTime > 0 视为已取
  assert.equal(mixed[2].code, '')

  // 5) fetchDetail：GET route/detail 平铺 billCode 与 expressBrandCode 进签名
  const before = seen.length
  const detail = await client.fetchDetail(st, 'SF100000000001')
  const detailCall = seen[before]
  const u = new URL(detailCall.url)
  assert.equal(u.origin + u.pathname, 'https://ant.yshoufa.com/e-order/order/mini/route/detail')
  assert.equal(u.searchParams.get('billCode'), 'SF100000000001')
  assert.equal(u.searchParams.get('expressBrandCode'), 'SF')
  assert.equal(detailCall.init.method, 'GET')
  assert.equal(detailCall.init.body, undefined)
  assert.equal(detailCall.init.headers['X-Ca-Signature'], expectedYjySignature(detailCall.init, token, {
    billCode: 'SF100000000001', expressBrandCode: 'SF',
  }))
  // 若 billCode 或 expressBrandCode 未参与签名，签名会不同
  assert.notEqual(detailCall.init.headers['X-Ca-Signature'], expectedYjySignature(detailCall.init, token))
  assert.deepEqual(detail, {
    trackingNo: 'SF100000000001',
    statusDesc: '运输中',
    receiver: '',
    courier: '顺丰速运',
    tracks: [
      { opName: '已揽收', opTime: '2026-12-27 10:00:00', description: '顺丰已收取快件' },
      { opName: '到达集散中心', opTime: '2026-12-27 14:00:00', description: '快件到达郑州集散中心' },
    ],
  })
})

test('YJY fetchDetail without yjyToken throws NO_YJY 400 with zero fetch calls; searchWaybill returns null', async () => {
  let called = 0
  const fake = async () => { called++; throw new Error('network forbidden') }
  const client = new SfServerClient(fake, { yjyMinIntervalMs: 0 })
  await assert.rejects(() => client.fetchDetail({}, 'SF123456'), (e) => {
    assert.ok(e instanceof SfError)
    assert.equal(e.code, 'NO_YJY')
    assert.equal(e.httpStatus, 400)
    assert.equal(e.sessionExpired, false)
    assert.equal(e.message, '当前为顺丰校园通道会话，仅支持取件码与身份码；导入驿收发凭证后可查看完整物流轨迹')
    return true
  })
  assert.equal(await client.searchWaybill({}, 'SF123456'), null)
  assert.equal(called, 0)
})

test('YJY session expiry codes and HTTP 401 map to NEED_LOGIN on YJY endpoints', async () => {
  for (const respond of [
    () => makeRes('', { status: 401 }),
    () => makeRes({ success: false, code: 'e-mini_200_B_101', msg: 'token invalid' }),
    () => makeRes('<html>login</html>'),
  ]) {
    const fake = recordFetch(async () => respond())
    const client = new SfServerClient(fake, { yjyMinIntervalMs: 0 })
    await assert.rejects(() => client.fetchDetail({ yjyToken: 't' }, 'SF1'), (e) => {
      assert.ok(e instanceof SfError)
      assert.equal(e.code, 'NEED_LOGIN')
      assert.equal(e.httpStatus, 401)
      assert.equal(e.sessionExpired, true)
      return true
    })
  }
})

test('YJY throttling serializes calls with configured minimum interval and default is 1200ms', async () => {
  const defaultClient = new SfServerClient(async () => makeRes({ success: true }), {})
  assert.equal(defaultClient.yjyMinIntervalMs, 1200)

  const stamps = []
  const tokensSeen = []
  const stampClient = new SfServerClient(async (url, init) => {
    stamps.push(Date.now())
    tokensSeen.push(init.headers['YJY-Auth'])
    return makeRes({ success: true, data: { records: [] } })
  }, { yjyMinIntervalMs: 60 })
  await Promise.all([
    stampClient.searchWaybill({ yjyToken: 'a-token' }, 'SF1'),
    stampClient.searchWaybill({ yjyToken: 'b-token' }, 'SF2'),
  ])
  assert.equal(stamps.length, 2)
  assert.ok(stamps[1] - stamps[0] >= 50, `expected throttle gap >= 50ms, got ${stamps[1] - stamps[0]}`)
  assert.deepEqual(tokensSeen, ['a-token', 'b-token'])
})

test('MIMP and YJY cookies/tokens never leak across sfState instances', async () => {
  const fake = recordFetch(async (url, init) => {
    if (String(url).includes('queryStudentWaittingWaybill')) {
      return makeRes({ success: true, obj: [] })
    }
    return makeRes({ success: true, data: { records: [] } })
  })
  const client = new SfServerClient(fake, { yjyMinIntervalMs: 0 })
  const a = { mimpCookieHeader: 'sessionId=A', yjyToken: 'tokenA' }
  const b = { mimpCookieHeader: 'sessionId=B' }
  await client.fetchPackages(a)
  await client.fetchPackages(b)
  assert.equal(fake.calls.length, 3)
  assert.equal(fake.calls[0].init.headers.Cookie, 'sessionId=A')
  assert.equal(fake.calls[1].init.headers['YJY-Auth'], 'tokenA')
  assert.equal(fake.calls[1].init.headers.Cookie, undefined)
  assert.equal(fake.calls[2].init.headers.Cookie, 'sessionId=B')
  assert.equal(fake.calls[2].init.headers['YJY-Auth'], undefined)
})

test('MIMP loginByMobile re-login on same state clears stale staticSeg when mint fails and preserves state on bad SMS', async () => {
  let phoneB = false
  let failMintHttp = false
  const fake = recordFetch(async (url, init) => {
    if (url.endsWith('/mcs-mimp/loginByMobile')) {
      const body = JSON.parse(init.body)
      if (body.validCode === '000000') {
        return makeRes({ success: false, errorCode: '700002', errorMessage: '短信验证码错误' })
      }
      return makeRes({ success: true }, {
        setCookies: [`JSESSIONID=${body.mobile === '13800000001' ? 'jA' : 'j2'}; Path=/`],
      })
    }
    if (url.endsWith('createIdentityCode')) {
      if (failMintHttp) return makeRes('bad gateway', { status: 502 })
      if (phoneB) return makeRes({ success: false, errorCode: '500', errorMessage: '服务繁忙' })
      return makeRes({ success: true, obj: '150610521ACS2853414300' })
    }
    throw new Error('unexpected url ' + url)
  })
  const client = new SfServerClient(fake, { now: () => 1767225600000, yjyMinIntervalMs: 0 })
  const st = {}

  const first = await client.loginByMobile(st, '13800000001', '123456')
  assert.deepEqual(first, { phone: '13800000001', staticSeg: '2853414300' })
  assert.equal(st.staticSeg, '2853414300')

  phoneB = true
  const second = await client.loginByMobile(st, '13800000002', '654321')
  assert.deepEqual(second, { phone: '13800000002', staticSeg: null })
  assert.equal(st.staticSeg, undefined)
  assert.equal(st.phone, '13800000002')
  assert.equal(st.mimpCookieHeader, 'JSESSIONID=j2')

  st.staticSeg = '9999999999'
  failMintHttp = true
  const third = await client.loginByMobile(st, '13800000002', '654321')
  assert.deepEqual(third, { phone: '13800000002', staticSeg: null })
  assert.equal(st.staticSeg, undefined)

  await assert.rejects(() => client.loginByMobile(st, '13800000003', '000000'), (e) => {
    assert.ok(e instanceof SfError)
    assert.equal(e.sessionExpired, false)
    return true
  })
  assert.equal(st.phone, '13800000002')
  assert.equal(st.mimpCookieHeader, 'JSESSIONID=j2')
})

test('YJY loginYjy preserves network/5xx/sign/parse errors and tags NEED_LOGIN with fromYjy', async () => {
  // 网络异常 -> NETWORK_ERROR 502
  const netFake = recordFetch(async () => { throw new TypeError('network down') })
  const netSt = { yjyToken: 'existing.token' }
  await assert.rejects(() => new SfServerClient(netFake, { yjyMinIntervalMs: 0 }).loginYjy(netSt, 'new.token'), (e) => {
    assert.ok(e instanceof SfError)
    assert.equal(e.code, 'NETWORK_ERROR')
    assert.equal(e.httpStatus, 502)
    assert.equal(e.sessionExpired, false)
    assert.equal(e.fromYjy, undefined)
    return true
  })
  assert.equal(netSt.yjyToken, 'existing.token')

  // HTTP 503 -> UPSTREAM_HTTP 502；HTTP 400 -> SIGN_FAILED 400
  const s503 = new SfServerClient(recordFetch(async () => makeRes('Service Unavailable', { status: 503 })), { yjyMinIntervalMs: 0 })
  await assert.rejects(() => s503.loginYjy({ yjyToken: 'keep.me' }, 'new.token'), (e) => e.code === 'UPSTREAM_HTTP' && e.httpStatus === 502 && !e.sessionExpired)
  const s400 = new SfServerClient(recordFetch(async () => makeRes('bad sign', { status: 400 })), { yjyMinIntervalMs: 0 })
  await assert.rejects(() => s400.loginYjy({ yjyToken: 'keep.me' }, 'new.token'), (e) => e.code === 'SIGN_FAILED' && e.httpStatus === 400 && !e.sessionExpired)

  // HTTP 401 / 业务鉴权失效码 / 本地 JWT 过期 -> NEED_LOGIN 401，fromYjy=true，精确文案
  for (const respond of [
    () => makeRes('', { status: 401 }),
    () => makeRes({ success: false, code: 'e-mini_200_B_101', msg: '登录失效' }),
  ]) {
    const c = new SfServerClient(recordFetch(async () => respond()), { yjyMinIntervalMs: 0 })
    await assert.rejects(() => c.loginYjy({ yjyToken: 'keep.me' }, 'new.token'), (e) => {
      assert.ok(e instanceof SfError)
      assert.equal(e.code, 'NEED_LOGIN')
      assert.equal(e.httpStatus, 401)
      assert.equal(e.sessionExpired, true)
      assert.equal(e.fromYjy, true)
      assert.equal(e.message, '驿收发凭证无效或已过期')
      return true
    })
  }

  const expPayload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) - 10 })).toString('base64url')
  const localClient = new SfServerClient(recordFetch(async () => { throw new Error('should not fetch expired JWT') }), { yjyMinIntervalMs: 0 })
  await assert.rejects(() => localClient.loginYjy({}, `h.${expPayload}.s`), (e) => e.code === 'NEED_LOGIN' && e.fromYjy === true && e.message === '驿收发凭证无效或已过期')
  await assert.rejects(() => localClient.loginYjy({}, '   '), (e) => e.code === 'NEED_LOGIN' && e.fromYjy === true)

  // 非登录链路的 YJY 401 fromYjy=true，MIMP 401 不带 fromYjy
  const detailClient = new SfServerClient(recordFetch(async () => makeRes('', { status: 401 })), { yjyMinIntervalMs: 0 })
  await assert.rejects(() => detailClient.fetchDetail({ yjyToken: 't' }, 'SF123'), (e) => e.code === 'NEED_LOGIN' && e.fromYjy === true)
  await assert.rejects(() => detailClient.searchWaybill({ yjyToken: 't' }, 'SF123'), (e) => e.code === 'NEED_LOGIN' && e.fromYjy === true)
  await assert.rejects(() => detailClient._yjyCall({}, 'GET', '/x'), (e) => e.code === 'NEED_LOGIN' && e.fromYjy === true)

  const mimpClient = new SfServerClient(recordFetch(async () => makeRes('', { status: 401 })), { yjyMinIntervalMs: 0 })
  await assert.rejects(() => mimpClient.refreshIdentity({ mimpCookieHeader: 'sessionId=x' }), (e) => e.code === 'NEED_LOGIN' && !e.fromYjy)
})

test('fetchPackages isolates MIMP and YJY failures and clears only the expired source credential', async () => {
  const yjyRows = {
    success: true, code: '200',
    data: {
      pages: 1,
      records: [{ billCode: 'SF700000000001', state: 'wait_out_warehouse', pickupCode: '7-1-101', stationId: 7, stationName: '顺丰YJY站' }],
    },
  }
  const mimpRows = { success: true, obj: [{ storeName: '校园MIMP站', pickUpCode: '2-2-202' }] }

  // (a) MIMP 401 + YJY 正常 -> 返回 YJY 包裹，清 mimpCookieHeader，留 yjyToken
  {
    const fake = recordFetch(async (url) => {
      if (String(url).includes('queryStudentWaittingWaybill')) return makeRes('', { status: 401 })
      return makeRes(yjyRows)
    })
    const st = { mimpCookieHeader: 'sessionId=dead', yjyToken: 'good-yjy' }
    const items = await new SfServerClient(fake, { yjyMinIntervalMs: 0 }).fetchPackages(st)
    assert.equal(items.length, 1)
    assert.equal(items[0].trackingNo, 'SF700000000001')
    assert.equal(st.mimpCookieHeader, undefined)
    assert.equal(st.yjyToken, 'good-yjy')
  }

  // (b) MIMP 正常 + YJY 401 -> 返回 MIMP 包裹，清 yjyToken，留 mimpCookieHeader
  {
    const fake = recordFetch(async (url) => {
      if (String(url).includes('queryStudentWaittingWaybill')) return makeRes(mimpRows)
      return makeRes('', { status: 401 })
    })
    const st = { mimpCookieHeader: 'sessionId=good', yjyToken: 'dead-yjy' }
    const items = await new SfServerClient(fake, { yjyMinIntervalMs: 0 }).fetchPackages(st)
    assert.equal(items.length, 1)
    assert.equal(items[0].code, '2-2-202')
    assert.equal(st.mimpCookieHeader, 'sessionId=good')
    assert.equal(st.yjyToken, undefined)
  }

  // (c) MIMP 网络失败 + YJY 401 -> 全部失败，优先抛 authErr（带 fromYjy=true）
  {
    const fake = recordFetch(async (url) => {
      if (String(url).includes('queryStudentWaittingWaybill')) throw new Error('ECONNRESET')
      return makeRes({ success: false, code: 'e-mini_200_B_101', msg: 'expired' })
    })
    const st = { mimpCookieHeader: 'sessionId=maybe-alive', yjyToken: 'dead-yjy' }
    await assert.rejects(() => new SfServerClient(fake, { yjyMinIntervalMs: 0 }).fetchPackages(st), (e) => {
      assert.equal(e.code, 'NEED_LOGIN')
      assert.equal(e.fromYjy, true)
      return true
    })
    assert.equal(st.mimpCookieHeader, 'sessionId=maybe-alive') // 非 401 不清 MIMP 凭据
    assert.equal(st.yjyToken, undefined)
  }

  // (d) 两者都 401 -> 优先抛非 fromYjy 的 authErr（与 index.mjs 401 清理兼容），两者凭据均清理
  {
    const fake = recordFetch(async () => makeRes('', { status: 401 }))
    const st = { mimpCookieHeader: 'sessionId=dead1', yjyToken: 'dead-yjy2' }
    await assert.rejects(() => new SfServerClient(fake, { yjyMinIntervalMs: 0 }).fetchPackages(st), (e) => e.code === 'NEED_LOGIN' && !e.fromYjy)
    assert.equal(st.mimpCookieHeader, undefined)
    assert.equal(st.yjyToken, undefined)
  }
})

test('fetchYjyIdentity fetches credentialPerson, extracts staticSeg when possible, handles errors', async () => {
  // 1) 含 ACS 静态段 -> staticSeg 提取，mimpOnline 反映 mimpCookieHeader
  const acsFake = recordFetch(async (url, init) => {
    assert.equal(url, 'https://ant.yshoufa.com/e-mini/mini/credentialPerson')
    assert.equal(init.method, 'POST')
    assert.equal(init.body, '{}')
    assert.equal(init.headers['YJY-Auth'], 'yjy.jwt.token')
    assert.equal(init.headers['X-Ca-Signature'], expectedYjySignature(init, 'yjy.jwt.token'))
    return makeRes({ success: true, code: '200', data: '1234567890ACS9876543210' })
  })
  const client = new SfServerClient(acsFake, { yjyMinIntervalMs: 0 })
  const st = { yjyToken: 'yjy.jwt.token' }
  assert.deepEqual(await client.fetchYjyIdentity(st), {
    content: '1234567890ACS9876543210',
    identityCode: '1234567890ACS9876543210',
    staticSeg: '9876543210',
    type: 'barcode',
    mimpOnline: false,
  })
  assert.equal(st.yjyToken, 'yjy.jwt.token')
  assert.equal(st.staticSeg, undefined) // 不覆写 st.staticSeg

  // 2) 非 ACS 原始码 + k/v 加密信封 + mimpCookieHeader 存在 -> staticSeg=null，mimpOnline=true
  const rawCode = 'YJYRAW123'
  const encFake = recordFetch(async () => makeRes(encryptKvEnvelope({ success: true, code: '200', data: rawCode }, 'cred-salt')))
  const out2 = await new SfServerClient(encFake, { yjyMinIntervalMs: 0 }).fetchYjyIdentity({ yjyToken: 't', mimpCookieHeader: 'a=1' })
  assert.deepEqual(out2, { content: rawCode, identityCode: rawCode, staticSeg: null, type: 'barcode', mimpOnline: true })

  // 3) 空 data / 非字符串 data -> PARSE_FAILED 502，不清会话
  for (const data of [null, '', '   ', {}, []]) {
    const emptyFake = recordFetch(async () => makeRes({ success: true, code: '200', data }))
    await assert.rejects(() => new SfServerClient(emptyFake, { yjyMinIntervalMs: 0 }).fetchYjyIdentity({ yjyToken: 't' }), (e) => {
      assert.ok(e instanceof SfError)
      assert.equal(e.code, 'PARSE_FAILED')
      assert.equal(e.httpStatus, 502)
      assert.equal(e.sessionExpired, false)
      assert.equal(e.fromYjy, undefined)
      return true
    })
  }

  // 4) YJY 凭证过期（HTTP 401 与业务码） -> NEED_LOGIN + fromYjy=true
  for (const respond of [
    () => makeRes('', { status: 401 }),
    () => makeRes({ success: false, code: 'e-mini_200_B_101', msg: '登录失效' }),
  ]) {
    const authFake = recordFetch(async () => respond())
    await assert.rejects(() => new SfServerClient(authFake, { yjyMinIntervalMs: 0 }).fetchYjyIdentity({ yjyToken: 't' }), (e) => {
      assert.ok(e instanceof SfError)
      assert.equal(e.code, 'NEED_LOGIN')
      assert.equal(e.httpStatus, 401)
      assert.equal(e.sessionExpired, true)
      assert.equal(e.fromYjy, true)
      return true
    })
  }

  // 5) 缺少 yjyToken -> NEED_LOGIN + fromYjy=true，不发请求
  const noTokFake = recordFetch(async () => { throw new Error('should not fetch') })
  await assert.rejects(() => new SfServerClient(noTokFake, { yjyMinIntervalMs: 0 }).fetchYjyIdentity({}), (e) => e.code === 'NEED_LOGIN' && e.fromYjy === true)
  assert.equal(noTokFake.calls.length, 0)
})

test('YJY _mapYjyRecord matches Android mapExpress state semantics for transit flag', async () => {
  const client = new SfServerClient(async () => { throw new Error('no network') }, { yjyMinIntervalMs: 0 })

  const picked = client._mapYjyRecord({
    billCode: 'SF1', state: 'already_out_warehouse', pickupCode: '1-1-101', inTime: 1767225000000,
  })
  assert.equal(picked.status, '已签收')
  assert.equal('transit' in picked, false)

  const atStation = client._mapYjyRecord({
    billCode: 'SF2', state: 'wait_out_warehouse', pickupCode: '1-1-102', inTime: 1767225000000,
  })
  assert.equal(atStation.status, '待取件')
  assert.equal('transit' in atStation, false)

  // state 字段缺失但有真实取件码 -> 兜底待取件（不标 transit）
  const missingStateWithCode = client._mapYjyRecord({
    billCode: 'SF3', pickupCode: '1-1-103', inTime: 1767225000000,
  })
  assert.equal(missingStateWithCode.status, '待取件')
  assert.equal('transit' in missingStateWithCode, false)

  // state 为 in_transit 等非 wait_out_warehouse 值 -> 运输中（status 待取件 + transit: true）
  for (const state of ['in_transit', 'out_for_delivery', 'transporting']) {
    const transit = client._mapYjyRecord({
      billCode: 'SF4', state, pickupCode: '1-1-104', inTime: 1767225000000,
    })
    assert.equal(transit.status, '待取件')
    assert.equal(transit.transit, true)
  }

  // state 缺失且无有效取件码 -> 也归入运输中
  const missingStateNoCode = client._mapYjyRecord({
    billCode: 'SF5', inTime: 1767225000000,
  })
  assert.equal(missingStateNoCode.status, '待取件')
  assert.equal(missingStateNoCode.transit, true)

  // fetchPackages 端到端：in_transit 映射 transit:true，合并保留 transit
  const fake = recordFetch(async () => makeRes({
    success: true,
    code: '200',
    data: {
      pages: 1,
      records: [
        { billCode: 'SF200000000001', state: 'in_transit', pickupCode: '3-2-105', stationId: 1, stationName: '运输驿站', inTime: 1767225000000 },
      ],
    },
  }))
  const items = await new SfServerClient(fake, { yjyMinIntervalMs: 0 }).fetchPackages({ yjyToken: 'tok' })
  assert.equal(items[0].status, '待取件')
  assert.equal(items[0].transit, true)
})

test('YJY fromYjy flags tag all YJY NEED_LOGIN/401 errors and never tag MIMP errors', async () => {
  const client401 = new SfServerClient(recordFetch(async () => makeRes('', { status: 401 })), { yjyMinIntervalMs: 0 })
  const clientBiz401 = new SfServerClient(recordFetch(async () => makeRes({ success: false, code: 'e-mini_200_B_101', msg: 'auth expired' })), { yjyMinIntervalMs: 0 })

  await assert.rejects(() => client401._yjyRequest('t', 'GET', '/x'), (e) => e.code === 'NEED_LOGIN' && e.httpStatus === 401 && e.fromYjy === true)
  for (const c of [client401, clientBiz401]) {
    await assert.rejects(() => c._yjyCall({ yjyToken: 't' }, 'GET', '/x'), (e) => e.code === 'NEED_LOGIN' && e.httpStatus === 401 && e.fromYjy === true)
    await assert.rejects(() => c.fetchYjyIdentity({ yjyToken: 't' }), (e) => e.code === 'NEED_LOGIN' && e.httpStatus === 401 && e.fromYjy === true)
    await assert.rejects(() => c.loginYjy({}, 't'), (e) => e.code === 'NEED_LOGIN' && e.httpStatus === 401 && e.fromYjy === true)
    await assert.rejects(() => c.fetchDetail({ yjyToken: 't' }, 'SF123'), (e) => e.code === 'NEED_LOGIN' && e.httpStatus === 401 && e.fromYjy === true)
  }
  assert.throws(() => client401._yjyRequireData({ success: false, code: '401', msg: 'unauthorized' }), (e) => e.code === 'NEED_LOGIN' && e.fromYjy === true)
  await assert.rejects(() => client401._yjyCall({}, 'GET', '/x'), (e) => e.code === 'NEED_LOGIN' && e.fromYjy === true)

  // searchWaybill 的 searchWaybill 与 getWaybillInfo 兜底分支都要带 fromYjy
  for (const c of [client401, clientBiz401]) {
    await assert.rejects(() => c.searchWaybill({ yjyToken: 't' }, 'SF123'), (e) => e.code === 'NEED_LOGIN' && e.fromYjy === true)
  }
  // 命中列表驿站后，getWaybillInfo 兜底返回 401 -> 抛 NEED_LOGIN 且 fromYjy=true
  const station401 = new SfServerClient(recordFetch(async (url) => {
    if (String(url).includes('searchWaybill')) {
      return makeRes({ success: true, code: '200', data: { pages: 1, records: [{ billCode: 'OTHER', stationId: '9', state: 'wait_out_warehouse' }] } })
    }
    return makeRes('', { status: 401 })
  }), { yjyMinIntervalMs: 0 })
  await assert.rejects(() => station401.searchWaybill({ yjyToken: 't' }, 'SF123'), (e) => e.code === 'NEED_LOGIN' && e.fromYjy === true)

  // MIMP 401 / NEED_LOGIN 绝不携带 fromYjy
  const mimp401 = new SfServerClient(recordFetch(async () => makeRes('', { status: 401 })), { yjyMinIntervalMs: 0 })
  await assert.rejects(() => mimp401.refreshIdentity({ mimpCookieHeader: 'a=1' }), (e) => e.code === 'NEED_LOGIN' && !e.fromYjy)
  await assert.rejects(() => mimp401.fetchPackages({ mimpCookieHeader: 'a=1' }), (e) => e.code === 'NEED_LOGIN' && !e.fromYjy)
})

test('fetchPackages channelStatus and failedSources report partial failures and credential clears', async () => {
  const yjyOkPayload = {
    success: true, code: '200',
    data: {
      pages: 1,
      records: [{ billCode: 'SF800000000001', state: 'wait_out_warehouse', pickupCode: '8-1-101', stationId: 8, stationName: 'YJY驿站' }],
    },
  }

  // (a) MIMP 502 瞬时失败 + YJY 正常 -> 返回 YJY，failedSources=['mimp']，不清 mimpCookieHeader
  {
    const fake = recordFetch(async (url) => {
      if (String(url).includes('queryStudentWaittingWaybill')) return makeRes('bad gateway', { status: 502 })
      return makeRes(yjyOkPayload)
    })
    const st = { mimpCookieHeader: 'sessionId=keep', yjyToken: 'good-yjy' }
    const items = await new SfServerClient(fake, { yjyMinIntervalMs: 0 }).fetchPackages(st)
    assert.equal(items.length, 1)
    assert.equal(items[0].trackingNo, 'SF800000000001')
    assert.deepEqual(items.failedSources, ['mimp'])
    assert.deepEqual(items.channelStatus, {
      mimpAttempted: true, mimpOk: false, mimpAuthFailed: false,
      yjyAttempted: true, yjyOk: true, yjyAuthFailed: false,
      clearedMimp: false, clearedYjy: false,
    })
    assert.equal(st.mimpCookieHeader, 'sessionId=keep')
    assert.equal(st.yjyToken, 'good-yjy')
    assert.deepEqual(JSON.parse(JSON.stringify(items)), items)
  }

  // (b) MIMP 401 + YJY 正常 -> 返回 YJY，mimpAuthFailed=true，clearedMimp=true，清除 mimpCookieHeader
  {
    const fake = recordFetch(async (url) => {
      if (String(url).includes('queryStudentWaittingWaybill')) return makeRes('', { status: 401 })
      return makeRes(yjyOkPayload)
    })
    const st = { mimpCookieHeader: 'sessionId=expired', yjyToken: 'good-yjy' }
    const items = await new SfServerClient(fake, { yjyMinIntervalMs: 0 }).fetchPackages(st)
    assert.equal(items.length, 1)
    assert.deepEqual(items.failedSources, ['mimp'])
    assert.equal(items.channelStatus.mimpAuthFailed, true)
    assert.equal(items.channelStatus.clearedMimp, true)
    assert.equal(items.channelStatus.mimpOk, false)
    assert.equal(items.channelStatus.yjyOk, true)
    assert.equal(st.mimpCookieHeader, undefined)
    assert.equal(st.yjyToken, 'good-yjy')
  }

  // (b2) 对称：YJY 401 + MIMP 正常 -> failedSources=['yjy']，yjyAuthFailed=true，clearedYjy=true
  {
    const fake = recordFetch(async (url) => {
      if (String(url).includes('queryStudentWaittingWaybill')) {
        return makeRes({ success: true, obj: [{ storeName: 'MIMP站', pickUpCode: '2-1-101' }] })
      }
      return makeRes({ success: false, code: 'e-mini_200_B_101', msg: 'expired' })
    })
    const st = { mimpCookieHeader: 'sessionId=good', yjyToken: 'expired-yjy' }
    const items = await new SfServerClient(fake, { yjyMinIntervalMs: 0 }).fetchPackages(st)
    assert.equal(items.length, 1)
    assert.deepEqual(items.failedSources, ['yjy'])
    assert.deepEqual(items.channelStatus, {
      mimpAttempted: true, mimpOk: true, mimpAuthFailed: false,
      yjyAttempted: true, yjyOk: false, yjyAuthFailed: true,
      clearedMimp: false, clearedYjy: true,
    })
    assert.equal(st.mimpCookieHeader, 'sessionId=good')
    assert.equal(st.yjyToken, undefined)
  }

  // (c) 所有已配置来源全部失败 -> 仍然抛出（authErr 优先）
  {
    const fake = recordFetch(async (url) => {
      if (String(url).includes('queryStudentWaittingWaybill')) return makeRes('bad gateway', { status: 502 })
      return makeRes('', { status: 401 })
    })
    const st = { mimpCookieHeader: 'sessionId=maybe', yjyToken: 'dead-yjy' }
    await assert.rejects(() => new SfServerClient(fake, { yjyMinIntervalMs: 0 }).fetchPackages(st), (e) => {
      assert.equal(e.code, 'NEED_LOGIN')
      assert.equal(e.fromYjy, true)
      return true
    })
    assert.equal(st.mimpCookieHeader, 'sessionId=maybe')
    assert.equal(st.yjyToken, undefined)
  }

  // (d) 仅配置 YJY 且成功 -> failedSources=[]，mimpAttempted=false
  {
    const fake = recordFetch(async () => makeRes(yjyOkPayload))
    const st = { yjyToken: 'good-yjy' }
    const items = await new SfServerClient(fake, { yjyMinIntervalMs: 0 }).fetchPackages(st)
    assert.equal(items.length, 1)
    assert.deepEqual(items.failedSources, [])
    assert.deepEqual(items.channelStatus, {
      mimpAttempted: false, mimpOk: false, mimpAuthFailed: false,
      yjyAttempted: true, yjyOk: true, yjyAuthFailed: false,
      clearedMimp: false, clearedYjy: false,
    })
    assert.equal(st.yjyToken, 'good-yjy')
  }

  // (e) 未配置任何来源 -> 空数组且两个 attempted 均 false，failedSources=[]
  {
    const items = await new SfServerClient(recordFetch(async () => { throw new Error('no fetch') }), { yjyMinIntervalMs: 0 }).fetchPackages({})
    assert.deepEqual(items, [])
    assert.deepEqual(items.failedSources, [])
    assert.equal(items.channelStatus.mimpAttempted, false)
    assert.equal(items.channelStatus.yjyAttempted, false)
  }
})
