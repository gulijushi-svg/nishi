import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'

import {
  PddError,
  PddServerClient,
  parsePddPickup,
  parsePddIdentity,
  extractPddStation,
  sanitizePddError,
  pddAesEncrypt,
  pddAesDecrypt,
  pddRsaEncryptB64,
} from '../../pwa/server/pdd.mjs'
import { PddAntiContent, fetchServerTime } from '../../pwa/server/pddAnti.mjs'

const FAKE_ANTI = { generate: async () => '0aq_test_anti_content' }

function makeResp(body, { status = 200, setCookie = [] } = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  const headers = {
    getSetCookie: () => setCookie,
    get: name => {
      const k = String(name).toLowerCase()
      if (k === 'set-cookie') return setCookie[0] || null
      if (k === 'content-type') return 'application/json'
      return null
    },
  }
  return {
    status,
    ok: status >= 200 && status < 300,
    headers,
    text: async () => text,
    json: async () => JSON.parse(text),
  }
}

function makeFetchMock(handler) {
  const calls = []
  const fetchImpl = async (url, init = {}) => {
    const entry = { url: String(url), method: init.method || 'GET', headers: init.headers || {}, body: null }
    if (init.body) {
      try { entry.body = JSON.parse(init.body) } catch { entry.body = init.body }
    }
    calls.push(entry)
    // Hard network guard: refuse non-PDD non-mocked hosts.
    const u = new URL(entry.url)
    assert.ok(['mobile.yangkeduo.com', 'api.pinduoduo.com', 'mdkd.pinduoduo.com'].includes(u.hostname), 'unexpected network host: ' + u.hostname)
    return handler(entry, calls.length - 1)
  }
  return { fetchImpl, calls }
}

function fastOpts(extra = {}) {
  return { anti: FAKE_ANTI, pageDelayMs: 0, sourceDelayMs: 0, minGapMs: 0, rateLimitBackoffMs: 0, ...extra }
}

function loggedInState() {
  return { cred: { token: 'tok_test_123', extra: { pdd_user_id: 'user_1', pdd_uin: 'uin_1' }, capturedAt: Date.now() }, pendingQr: null }
}

// ---------- Real vm anti-content (offline) ----------

test('PddAntiContent vm sandbox generates valid offline anti-content with explicit serverTime', async () => {
  let networkCalls = 0
  const forbiddenFetch = async () => { networkCalls += 1; throw new Error('network not allowed') }
  const anti = new PddAntiContent({ fetchImpl: forbiddenFetch })
  const out = await anti.generate(1700000000000)
  assert.equal(typeof out, 'string')
  assert.ok(out.startsWith('0aq'), 'expected 0aq prefix, got ' + out.slice(0, 8))
  assert.ok(out.length >= 300 && out.length <= 450, `expected 300..450 chars, got ${out.length}`)
  const out2 = await anti.generate(1700000000000)
  assert.ok(out2.length > 50 && out2 !== out)
  assert.equal(networkCalls, 0)

  // When serverTime omitted, fetchServerTime is used (mocked, with timeout fallback).
  const stmCalls = []
  const mockFetch = async (url) => {
    stmCalls.push(String(url))
    return makeResp({ server_time: 1700000000123 })
  }
  const anti2 = new PddAntiContent({ fetchImpl: mockFetch })
  const viaStm = await anti2.generate()
  assert.equal(viaStm.length > 50, true)
  assert.equal(stmCalls.length, 1)
  assert.ok(stmCalls[0].endsWith('/api/server/_stm'))
  assert.equal(networkCalls, 0)
})

// ---------- Pure parsers & sanitizer ----------

test('parsePddPickup / extractPddStation match nishi-spec rules', () => {
  assert.deepEqual(
    parsePddPickup({ tracking_number: 'YT1234567890', status_type: 500, pick_code: '3-2-101' }),
    { code: null, station: null, status: 'PICKED' },
  )
  const wait = parsePddPickup({
    tracking_number: 'YT1234567890',
    status_type: 40,
    pick_code: '取件码: 5-2-308',
    track_desc: '包裹已到达[妈妈驿站]XX大学南门菜鸟驿站，请凭码取件',
  })
  assert.equal(wait.status, 'WAIT_PICKUP')
  assert.equal(wait.code, '5-2-308')
  assert.equal(wait.station, '妈妈驿站XX大学南门菜鸟驿站')

  assert.equal(extractPddStation('包裹已投递至【多多驿站·校园店】请尽快领取'), '多多驿站·校园店')
  assert.equal(extractPddStation('快件已揽收【郑州转运中心】'), null, '揽收 context brackets are not stations')

  assert.equal(parsePddPickup({ status_type: 20, tracking_number: 'YT1' }).status, 'IN_TRANSIT')
  assert.equal(parsePddPickup({ status_type: 999, tracking_number: 'YT1' }).status, 'UNKNOWN')
  assert.equal(parsePddPickup({ status_type_desc: '已退回' }).status, 'TIMEOUT')
  assert.equal(parsePddPickup({ track_desc: '包裹取件码：8-4-209 请及时取件', tracking_number: 'SF999' }).code, '8-4-209')
  // Code equal to tracking number must be rejected
  assert.equal(parsePddPickup({ status_type: 400, pick_code: 'yt1234567890', tracking_number: 'YT1234567890' }).code, null)
})

test('sanitizePddError strips tokens, cookies, uids, phones and URLs', () => {
  for (const bad of [
    'PDDAccessToken=abc123',
    'cookie invalid',
    'user uid=88213456 denied',
    '手机号 13800138000 异常',
    '手机号 138****1234 错误',
    'see https://mobile.yangkeduo.com/login?token=xyz',
    '{"error_code":403,"error_msg":"x"}',
    '1'.repeat(45),
  ]) {
    const out = sanitizePddError(bad, '40301')
    assert.equal(out, '拼多多请求失败（错误码 40301）', bad)
    assert.doesNotMatch(out, /138|token|cookie|http/i)
  }
  assert.equal(sanitizePddError('查询频率太快', '54001'), '查询频率太快 (54001)')
  assert.equal(sanitizePddError('', '40001'), '拼多多请求失败（错误码 40001）')
})

// ---------- QR login ----------

test('startQr + pollQr waiting/expired + token success via Set-Cookie', async () => {
  const qrCalls = []
  const { fetchImpl, calls } = makeFetchMock(({ url }) => {
    if (url.includes('query_qr_code')) {
      qrCalls.push(url)
      return makeResp({
        secret_key: 'sk_test_001',
        data: 'https://mobile.yangkeduo.com/down_scan.html?secret_key=sk_test_001&pdd_biz_scene=AUTH_LOGIN&app_id=512',
      })
    }
    if (url.includes('check_qr_code')) {
      const step = mode.shift()
      if (step === 'wait') return makeResp({ error_code: 60022, error_msg: '二维码无更新' })
      if (step === 'expire') return makeResp({ error_code: 60020, error_msg: '二维码已过期' })
      if (step === 'ticket') return makeResp({ ticket: 'ticket_abc' })
    }
    if (url.includes('auth/ticket')) {
      return makeResp(
        { error_code: 0 },
        { setCookie: ['PDDAccessToken=tok123; Path=/; HttpOnly', 'pdd_user_id=998877; Path=/', 'pdd_user_uin=uin5566; Path=/'] },
      )
    }
    throw new Error('unexpected url ' + url)
  })

  const client = new PddServerClient(fetchImpl, fastOpts())
  const state = { cred: null, pendingQr: null }

  const qr = await client.startQr(state)
  assert.equal(qr.expireInSec, 120)
  assert.ok(qr.qrContent.includes('down_scan.html'))
  assert.equal(typeof qr.createdAt, 'number')
  assert.equal(state.pendingQr.secretKey, 'sk_test_001')
  assert.equal(state.pendingQr.status, 'waiting')
  const firstCall = calls[0]
  assert.ok(firstCall.url.startsWith('https://mobile.yangkeduo.com/proxy/api/api/cupid/query_qr_code?pdduid=0'))
  assert.equal(firstCall.headers['anti-content'], '0aq_test_anti_content')
  assert.equal(firstCall.body.anti_content, '0aq_test_anti_content')
  assert.deepEqual(firstCall.body.scene_data, { app_id: 512 })

  const mode = ['wait']
  assert.deepEqual(await client.pollQr(state), { status: 'waiting' })

  mode[0] = 'expire'
  assert.deepEqual(await client.pollQr(state), { status: 'expired' })
  assert.equal(state.pendingQr.status, 'expired')

  // Restart QR to clear expired status, then get ticket
  await client.startQr(state)
  mode[0] = 'ticket'
  const ok = await client.pollQr(state)
  assert.deepEqual(ok, { status: 'connected' })
  assert.equal(state.cred.token, 'tok123')
  assert.equal(state.cred.extra.pdd_user_id, '998877')
  assert.equal(state.cred.extra.pdd_uin, 'uin5566')
  assert.equal(state.pendingQr, null)
  // Ensure pendingQr on state remains JSON-serializable plain data.
  JSON.stringify(state)
})

test('startQr works when pddState is null and auth/ticket also accepts json access_token', async () => {
  const { fetchImpl } = makeFetchMock(({ url }) => {
    if (url.includes('query_qr_code')) {
      return makeResp({ result: { secret_key: 'sk_inner', data: 'https://mobile.yangkeduo.com/down_scan.html?secret_key=sk_inner' } })
    }
    if (url.includes('check_qr_code')) return makeResp({ ticket: 't2' })
    if (url.includes('auth/ticket')) return makeResp({ access_token: 'json_tok_9', uid: '77', uin: '88' })
    throw new Error('unexpected url')
  })
  const client = new PddServerClient(fetchImpl, fastOpts())
  const res = await client.startQr(null)
  assert.equal(res.pddState.pendingQr.secretKey, 'sk_inner')
  const poll = await client.pollQr(res.pddState)
  assert.deepEqual(poll, { status: 'connected' })
  assert.equal(res.pddState.cred.token, 'json_tok_9')
})

// ---------- Second verify (text via real RSA+AES roundtrip, and official fallback) ----------

test('54002 text verification completes RSA+AES envelope, user_verify and auth/ticket', async () => {
  // Use an ephemeral RSA keypair for offline verification of the RSA key exchange itself.
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pubJwk = publicKey.export({ format: 'jwk' })
  const vat = 'vat_text_session_1'
  let serverSessionKey = null
  let serverSessionIv = null
  const decryptedRequests = []

  const { fetchImpl } = makeFetchMock(({ url, body }) => {
    if (url.includes('query_qr_code')) {
      return makeResp({ secret_key: 'sk_txt', data: 'https://mobile.yangkeduo.com/down_scan.html?secret_key=sk_txt' })
    }
    if (url.includes('check_qr_code')) return makeResp({ ticket: 't_txt' })
    if (url.includes('auth/ticket')) {
      if (body.verify_auth_token === vat && body.status === 1) {
        return makeResp({ error_code: 0 }, { setCookie: ['PDDAccessToken=tok_after_sms; Path=/'] })
      }
      return makeResp({ error_code: 54002, verify_auth_token: vat }, { status: 403 })
    }
    if (url.includes('vc_pre_ck')) {
      assert.equal(body.e, true)
      assert.equal(body.verify_auth_token, vat)
      const keyB64 = crypto.privateDecrypt({ key: privateKey, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(body.a, 'base64')).toString('utf8')
      const ivB64 = crypto.privateDecrypt({ key: privateKey, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(body.v, 'base64')).toString('utf8')
      const key = Buffer.from(keyB64, 'utf8')
      const iv = Buffer.from(ivB64, 'utf8')
      const params = JSON.parse(pddAesDecrypt(body.content, key, iv))
      assert.ok(params.anti_content.startsWith('0aq'))
      serverSessionKey = key
      serverSessionIv = iv
      const replyJson = JSON.stringify({ success: true, server_time: Date.now(), salt: 'salt_xyz' })
      return makeResp({ e: true, content: pddAesEncrypt(replyJson, key, iv) })
    }
    if (url.includes('obtain_captcha')) {
      decryptedRequests.push(JSON.parse(pddAesDecrypt(body.content, serverSessionKey, serverSessionIv)))
      return makeResp({ e: true, content: pddAesEncrypt(JSON.stringify({ code: 0, type: 1 }), serverSessionKey, serverSessionIv) })
    }
    if (url.includes('user_verify')) {
      const params = JSON.parse(pddAesDecrypt(body.content, serverSessionKey, serverSessionIv))
      decryptedRequests.push(params)
      const ok = params.verify_code === '482916'
      return makeResp({ e: true, content: pddAesEncrypt(JSON.stringify({ code: ok ? 0 : 3001 }), serverSessionKey, serverSessionIv) })
    }
    throw new Error('unexpected url ' + url)
  })

  const client = new PddServerClient(fetchImpl, fastOpts({ verifyPublicKeyJwk: pubJwk }))
  const state = { cred: null, pendingQr: null }
  await client.startQr(state)
  const poll = await client.pollQr(state)
  assert.equal(poll.status, 'verify')
  assert.equal(poll.verifyKind, 'text')
  assert.equal(poll.message, '需要短信二次验证，请输入收到的验证码')
  assert.equal(typeof state.pendingQr.verify.salt, 'string')

  // Pure RSA helper sanity check against modulus format too
  assert.equal(pddAesDecrypt(pddAesEncrypt('hello', serverSessionKey, serverSessionIv), serverSessionKey, serverSessionIv), 'hello')

  await assert.rejects(() => client.submitVerifySms(state, '000000'), err => err instanceof PddError && err.code === 'VERIFY_FAILED')
  const done = await client.submitVerifySms(state, '482916')
  assert.deepEqual(done, { connected: true })
  assert.equal(state.cred.token, 'tok_after_sms')
  assert.equal(state.pendingQr, null)
  assert.ok(decryptedRequests.some(r => r.verify_code === '482916'))
  assert.ok(pddRsaEncryptB64('abcdefghijklmnop').length > 300)
})

test('54002 slider captcha falls back to officialUrl and retryOfficialVerify', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pubJwk = publicKey.export({ format: 'jwk' })
  const vat = 'vat_slider'
  let key, iv
  let officialPassed = false

  const { fetchImpl } = makeFetchMock(({ url, body }) => {
    if (url.includes('query_qr_code')) return makeResp({ secret_key: 'sk_sl', data: 'https://qr.example/x' })
    if (url.includes('check_qr_code')) return makeResp({ ticket: 't_sl' })
    if (url.includes('auth/ticket')) {
      if (body.verify_auth_token === vat && body.status === 1 && officialPassed) {
        return makeResp({ error_code: 0 }, { setCookie: ['PDDAccessToken=tok_official; Path=/'] })
      }
      return makeResp({ error_code: 54002, verify_auth_token: vat }, { status: 403 })
    }
    if (url.includes('vc_pre_ck')) {
      key = Buffer.from(crypto.privateDecrypt({ key: privateKey, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(body.a, 'base64')).toString('utf8'))
      iv = Buffer.from(crypto.privateDecrypt({ key: privateKey, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(body.v, 'base64')).toString('utf8'))
      return makeResp({ salt: 's1', server_time: Date.now() })
    }
    if (url.includes('obtain_captcha')) {
      assert.equal(body.verify_auth_token, vat)
      const p = JSON.parse(pddAesDecrypt(body.content, key, iv))
      assert.equal(p.salt, 's1')
      // type 22 = slider: never cracked automatically
      return makeResp({ e: true, content: pddAesEncrypt(JSON.stringify({ code: 0, type: 22 }), key, iv) })
    }
    throw new Error('unexpected url ' + url)
  })

  const client = new PddServerClient(fetchImpl, fastOpts({ verifyPublicKeyJwk: pubJwk }))
  const state = { cred: null, pendingQr: null }
  await client.startQr(state)
  const res = await client.pollQr(state)
  assert.equal(res.status, 'verify')
  assert.equal(res.verifyKind, 'official')
  assert.ok(res.officialUrl.startsWith('https://mobile.yangkeduo.com/psnl_verification.html?VerifyAuthToken=' + encodeURIComponent(vat)))
  assert.ok(res.officialUrl.includes('secret_key=sk_sl') && res.officialUrl.includes('ticket=t_sl'))

  const notYet = await client.retryOfficialVerify(state)
  assert.equal(notYet.connected, false)
  assert.ok(notYet.officialUrl.includes(encodeURIComponent(vat)))

  officialPassed = true
  const done = await client.retryOfficialVerify(state)
  assert.deepEqual(done, { connected: true })
  assert.equal(state.cred.token, 'tok_official')
})

// ---------- HTTP status trap & business errors ----------

test('HTTP 424 {error_code:40001} throws NEED_LOGIN (sessionExpired, httpStatus 401)', async () => {
  const { fetchImpl } = makeFetchMock(() => makeResp({ error_code: 40001, error_msg: '' }, { status: 424 }))
  const client = new PddServerClient(fetchImpl, fastOpts())
  await assert.rejects(
    () => client.fetchPackages(loggedInState()),
    err => {
      assert.ok(err instanceof PddError)
      assert.equal(err.code, 'NEED_LOGIN')
      assert.equal(err.sessionExpired, true)
      assert.equal(err.httpStatus, 401)
      return true
    },
  )
  // Also non-list call like identity
  await assert.rejects(
    () => client.fetchIdentity(loggedInState()),
    err => err instanceof PddError && err.sessionExpired && err.httpStatus === 401,
  )
})

test('54001 rate limit eventually throws RATE_LIMIT 429 without leaking tokens', async () => {
  const { fetchImpl } = makeFetchMock(() => makeResp({ error_code: 54001, error_msg: '查询频率太快 token=secret' }, { status: 200 }))
  const client = new PddServerClient(fetchImpl, fastOpts())
  await assert.rejects(
    () => client.fetchIdentity(loggedInState()),
    err => {
      assert.equal(err.code, 'RATE_LIMIT')
      assert.equal(err.httpStatus, 429)
      assert.doesNotMatch(err.message, /secret|token/i)
      return true
    },
  )
})

test('unauthenticated calls fail before any network request', async () => {
  const { fetchImpl, calls } = makeFetchMock(() => makeResp({}))
  const client = new PddServerClient(fetchImpl, fastOpts())
  for (const fn of [
    s => client.fetchPackages(s),
    s => client.fetchIdentity(s),
    s => client.searchWaybill(s, 'YT12345678'),
    s => client.fetchDetail(s, { trackingNo: 'YT12345678' }),
  ]) {
    await assert.rejects(() => fn(null), err => err instanceof PddError && err.code === 'NEED_LOGIN' && err.httpStatus === 401)
  }
  assert.equal(calls.length, 0)
})

// ---------- fetchPackages dual-source merge & dedupe ----------

test('fetchPackages merges express_trackbox/list and station/package with dedupe and parsePddPickup', async () => {
  const callsByPath = { list: [], station: 0 }
  const { fetchImpl, calls } = makeFetchMock(({ url, body }) => {
    if (url.includes('/api/express_trackbox/list')) {
      callsByPath.list.push(body)
      if (body.offset === 0) {
        return makeResp({
          result: {
            track_info_list: [
              // Shared duplicate with station source: assistant has goods_name and track_desc code-less,
              // station source will supply official station name + pick_code.
              {
                tracking_number: 'YT7000000001',
                status_type: 20,
                status_type_desc: '运输中',
                track_desc: '运输中',
                goods_name: '三箱抽纸',
                shipping_name: '圆通速递',
                shipping_id: 17,
                order_sn: 'PO-1',
              },
              // Picked item (code in description must NOT resurrect a picked parcel)
              {
                tracking_number: 'yt7000000002',
                status_type: 500,
                status_type_desc: '已签收',
                track_desc: '已取件，原取件码: 3-9-888',
                goods_name: '洗衣液',
                shipping_name: '中通快递',
              },
              // Timeout item
              {
                tracking_number: 'SF7000000003',
                status_type: 60,
                status_type_desc: '已退回',
                goods_name: '鞋',
              },
              // Status 100 待发货 with empty tracking_number -> skip
              { tracking_number: '', status_type: 100, status_type_desc: '待发货', goods_name: '预售' },
              // track_desc with arrival bracket station name + desc code
              {
                tracking_number: 'JT7000000005',
                status_type: 30,
                track_desc: '包裹到达[多多驿站]锦绣花园店，取件码：7-5-420，请取件',
                goods_name: '牛奶',
              },
              // Tracking-no-equal fake code must be rejected
              {
                tracking_number: 'YT7000000006',
                status_type: 200,
                pick_code: 'YT7000000006',
              },
            ],
          },
        })
      }
      // Page 2 (< 20 items) -> stop paging early
      return makeResp({ result: { track_info_list: [] } })
    }
    if (url.includes('/api/express_trackbox/station/package')) {
      callsByPath.station += 1
      assert.deepEqual(body, { entry_source: 'WX' })
      return makeResp({
        result: {
          combine_list: [
            {
              company_name: '多多驿站·师大南门站',
              address: '金水区英才街6号',
              combine_track_list: [
                {
                  tracking_number: 'yt7000000001', // lowercase duplicate of source 1
                  pick_code: '8-2-106',
                  status_type: 40,
                  status_type_desc: '待取件',
                  operation_time: '2026-12-25 10:45:00',
                  shipping_name: '圆通速递',
                },
              ],
            },
          ],
          package_list: [
            { tracking_number: 'SF7000000003', status_type_desc: '超时退回', status_type: 60, company_name: '丰巢柜' },
          ],
          wait_pick_list: [
            { tracking_number: 'ZTO700000009', pick_code: '4-1-12', company_name: '中通服务站', address: '北大学城店' },
          ],
        },
      })
    }
    throw new Error('unexpected url ' + url)
  })

  const client = new PddServerClient(fetchImpl, fastOpts())
  const state = loggedInState()
  const list = await client.fetchPackages(state)

  assert.equal(callsByPath.station, 1)
  assert.ok(callsByPath.list.length >= 1)
  assert.deepEqual(callsByPath.list[0], {
    offset: 0, count: 20, channel: 'express', entry_source: 'assistant_search', status_type: 0, query_type: 0,
  })

  // Check all request headers carry anti-content + accesstoken + Cookie
  for (const c of calls) {
    assert.equal(c.headers['anti-content'], '0aq_test_anti_content')
    assert.equal(c.headers.accesstoken, 'tok_test_123')
    assert.ok(String(c.headers.Cookie).includes('PDDAccessToken=tok_test_123'))
  }

  const nos = list.map(i => i.trackingNo)
  assert.equal(new Set(nos).size, nos.length, 'no duplicate trackingNo')
  assert.ok(!nos.includes(''), 'empty tracking_number skipped')

  const p1 = list.find(i => i.trackingNo === 'YT7000000001')
  assert.equal(p1.id, 'pdd-YT7000000001')
  assert.equal(p1.source, 'pdd')
  assert.equal(p1.code, '8-2-106')
  assert.equal(p1.status, '待取件')
  assert.equal(p1.transit, undefined)
  assert.equal(p1.station, '多多驿站·师大南门站')
  assert.equal(p1.stationAddress, '金水区英才街6号')
  assert.equal(p1.summary, '三箱抽纸')
  assert.equal(p1.carrier, '圆通速递')
  assert.equal(p1.receivedAt, new Date(2026, 11, 25, 10, 45, 0).getTime())
  assert.equal(p1.rawMeta.shippingId, '17')
  assert.equal(p1.rawMeta.shippingName, '圆通速递')
  assert.equal(p1.rawMeta.orderSn, 'PO-1')

  const p2 = list.find(i => i.trackingNo === 'YT7000000002')
  assert.equal(p2.status, '已签收')
  assert.equal(p2.code, '')

  const p3 = list.find(i => i.trackingNo === 'SF7000000003')
  assert.equal(p3.status, '已签收')
  assert.equal(p3.statusText, '已超时/退回')
  assert.equal(p3.code, '')

  const p5 = list.find(i => i.trackingNo === 'JT7000000005')
  assert.equal(p5.station, '多多驿站锦绣花园店')
  assert.equal(p5.code, '7-5-420')
  assert.equal(p5.status, '待取件')

  const p6 = list.find(i => i.trackingNo === 'YT7000000006')
  assert.equal(p6.code, '')
  assert.equal(p6.transit, true)

  const p9 = list.find(i => i.trackingNo === 'ZTO700000009')
  assert.ok(p9)
  assert.equal(p9.code, '4-1-12')
  assert.equal(p9.station, '中通服务站')
})

test('PDD UNKNOWN and IN_TRANSIT map to transit segment (status 待取件, transit true); PICKED/TIMEOUT clear code & transit', async () => {
  const client = new PddServerClient(async () => { throw new Error('no network') }, fastOpts())
  const inTransit = client._mapStatusFields('IN_TRANSIT', { status_type: 20 })
  assert.deepEqual(inTransit, { status: '待取件', transit: true })
  const unknown = client._mapStatusFields('UNKNOWN', { status_type: 888, status_type_desc: '未知状态' })
  assert.deepEqual(unknown, { status: '待取件', transit: true })

  const picked = client._mapStatusFields('PICKED', { status_type: 500, status_type_desc: '已签收' })
  assert.equal(picked.status, '已签收')
  assert.equal(picked.transit, undefined)
  const timeout = client._mapStatusFields('TIMEOUT', { status_type: 60 })
  assert.equal(timeout.status, '已签收')
  assert.equal(timeout.transit, undefined)

  // UNKNOWN row (unrecognized status_type, no code/station hints) must land in transit via segmentsOf
  const { item: uItem, rawStatus } = client._buildItem(
    { tracking_number: 'yt88889999', status_type: 999, status_type_desc: '待处理', shipping_name: '圆通速递' },
  )
  assert.equal(rawStatus, 'UNKNOWN')
  assert.equal(uItem.status, '待取件')
  assert.equal(uItem.transit, true)
  assert.equal(uItem.statusText, undefined)

  // searchWaybill also surfaces UNKNOWN items with transit: true, and PICKED/TIMEOUT clear code and status
  const noU = 'YT888899991'
  const noP = 'YT888899992'
  const { fetchImpl } = makeFetchMock(({ url }) => {
    if (url.includes('/api/express_trackbox/express/tracking/search')) return makeResp({ result: {} })
    if (url.includes('/api/express_trackbox/list')) {
      return makeResp({
        result: {
          track_info_list: [
            { tracking_number: noU, status_type: 12345, goods_name: '未知包裹' },
            { tracking_number: noP, status_type: 500, pick_code: '3-3-333', status_type_desc: '已签收' },
          ],
        },
      })
    }
    if (url.includes('/api/express_trackbox/station/package')) return makeResp({ result: { combine_list: [] } })
    throw new Error('unexpected url ' + url)
  })
  const c = new PddServerClient(fetchImpl, fastOpts())
  const foundU = await c.searchWaybill(loggedInState(), noU)
  assert.ok(foundU)
  assert.equal(foundU.status, '待取件')
  assert.equal(foundU.transit, true)
  assert.equal(foundU.code, '')

  const foundP = await c.searchWaybill(loggedInState(), noP)
  assert.ok(foundP)
  assert.equal(foundP.status, '已签收')
  assert.equal(foundP.code, '')
  assert.notEqual(foundP.transit, true)
})

// ---------- searchWaybill & fetchDetail ----------

test('searchWaybill returns ParcelItem or null without throwing on empty result', async () => {
  const { fetchImpl } = makeFetchMock(({ url }) => {
    if (url.includes('/api/express_trackbox/express/tracking/search')) return makeResp({ result: {} })
    if (url.includes('/api/express_trackbox/list')) return makeResp({ result: { track_info_list: [] } })
    if (url.includes('/api/express_trackbox/station/package')) return makeResp({ result: { combine_list: [] } })
    throw new Error('unexpected url ' + url)
  })
  const client = new PddServerClient(fetchImpl, fastOpts())
  assert.equal(await client.searchWaybill(loggedInState(), 'YT111222333'), null)

  const { fetchImpl: f2 } = makeFetchMock(({ url }) => {
    if (url.includes('/api/express_trackbox/express/tracking/search')) {
      return makeResp({ result: { tracking_number: 'YT111222333', shipping_id: 17, shipping_name: '圆通速递', jump_url: 'https://mobile.yangkeduo.com/p?order_sn=PO999&x=1', pick_code: '6-6-123', status_type: 400 } })
    }
    throw new Error('unexpected url ' + url)
  })
  const client2 = new PddServerClient(f2, fastOpts())
  const found = await client2.searchWaybill(loggedInState(), 'yt111222333')
  assert.ok(found)
  assert.equal(found.trackingNo, 'YT111222333')
  assert.equal(found.code, '6-6-123')
  assert.equal(found.carrier, '圆通速递')
  assert.equal(found.rawMeta.orderSn, 'PO999')
})

test('fetchDetail uses GET main-site track, falls back to POST track and returns traces[]', async () => {
  const seenUrls = []
  const { fetchImpl } = makeFetchMock(({ url, method, body }) => {
    seenUrls.push({ url, method })
    if (url.includes('/proxy/api/api/express/shipping/track?')) {
      return makeResp({
        shipping: {
          shipping_status: 20,
          shipping_name: '圆通速递',
          traces: [
            { statusTag: '已揽收', time: '2026-12-24 08:00:00', info: '包裹已由郑州网点揽收' },
            { statusTag: '运输中', time: '2026-12-25 09:00:00', info: '离开郑州转运中心' },
          ],
        },
      })
    }
    if (url.includes('/api/express/dsd/trackbox/shipping/track')) {
      return makeResp({ shipping: { traces: [{ statusTag: '发货', time: 't', info: 'info' }] } })
    }
    throw new Error('unexpected url ' + url)
  })
  const client = new PddServerClient(fetchImpl, fastOpts())
  const detail = await client.fetchDetail(loggedInState(), {
    trackingNo: 'YT1234567890',
    rawMeta: { shippingId: '17', shippingName: '圆通速递', orderSn: 'PO12' },
  })
  assert.equal(detail.trackingNo, 'YT1234567890')
  assert.equal(detail.courier, '圆通速递')
  assert.equal(detail.statusDesc, '运输中')
  assert.deepEqual(detail.tracks, [
    { opName: '已揽收', opTime: '2026-12-24 08:00:00', description: '包裹已由郑州网点揽收' },
    { opName: '运输中', opTime: '2026-12-25 09:00:00', description: '离开郑州转运中心' },
  ])
  assert.equal(seenUrls.length, 1)
  assert.equal(seenUrls[0].method, 'GET')
  assert.ok(seenUrls[0].url.includes('tracking_number=YT1234567890') && seenUrls[0].url.includes('shipping_id=17'))
})

// ---------- fetchIdentity ----------

test('fetchIdentity returns validated barcode identity with expire_mills', async () => {
  const { fetchImpl, calls } = makeFetchMock(() => makeResp({
    result: { identification_code: 'dd1234567890', expire_mills: 600000 },
  }))
  const client = new PddServerClient(fetchImpl, fastOpts())
  const before = Date.now()
  const id = await client.fetchIdentity(loggedInState())
  assert.equal(id.type, 'barcode')
  assert.equal(id.kind, 'pdd')
  assert.equal(id.label, '多多驿站出库身份码')
  assert.equal(id.content, 'dd1234567890')
  assert.equal(id.issuedAt >= before, true)
  assert.equal(id.expireAt, id.issuedAt + 600000)

  const sent = calls[0]
  assert.ok(sent.url.includes('/api/express_trackbox/generate_identification_code'))
  assert.deepEqual(sent.body, { entry_source: 'DD' })

  // epoch expiry (>=1e12) is converted to remaining milliseconds
  const future = Date.now() + 300000
  const { fetchImpl: f2 } = makeFetchMock(() => makeResp({ result: { identification_code: 'dd99-abc', expire_mills: future } }))
  const client2 = new PddServerClient(f2, fastOpts())
  const id2 = await client2.fetchIdentity(loggedInState())
  assert.equal(id2.expireAt, future)
  assert.equal(id2.content, 'dd99-abc')

  // Reject '*' or too-short codes
  for (const bad of ['*'.repeat(10), 'ab1', '含中文码']) {
    const { fetchImpl: fb } = makeFetchMock(() => makeResp({ result: { identification_code: bad, expire_mills: 600000 } }))
    const cb = new PddServerClient(fb, fastOpts())
    await assert.rejects(() => cb.fetchIdentity(loggedInState()), PddError)
  }
})

// ---------- Official fallback fresh vat & chained SMS verify ----------

function mockPreAndCaptcha(client, captchaTypeByVat) {
  const key = Buffer.alloc(16, 7)
  const iv = Buffer.alloc(16, 9)
  client._vcPreCk = async vat => ({ salt: 'salt_' + vat, key, iv })
  client._obtainCaptcha = async vat => captchaTypeByVat[vat] ?? -1
}

test('_beginSecondVerify mints fresh vat for official fallback and handles fallback/ok cases', async () => {
  let ticketCalls = []
  const { fetchImpl } = makeFetchMock(({ url, body }) => {
    if (url.includes('/api/sigerus/auth/ticket')) {
      ticketCalls.push(body)
      if (body.verify_auth_token === undefined) {
        return makeResp({ error_code: 54002, verify_auth_token: 'VAT_FRESH' }, { status: 403 })
      }
      if (body.verify_auth_token === 'VAT_FRESH' && body.status === 1) {
        return makeResp({ error_code: 0 }, { setCookie: ['PDDAccessToken=tok_fresh_done; Path=/'] })
      }
    }
    throw new Error('unexpected url ' + url)
  })
  const client = new PddServerClient(fetchImpl, fastOpts())
  mockPreAndCaptcha(client, { VAT_OLD: 22 })
  const state = {
    cred: null,
    pendingQr: { secretKey: 'sk_f', ticket: 't_f', vat: 'VAT_OLD', status: 'verify' },
  }

  const res = await client._beginSecondVerify(state, 'VAT_OLD', 'sk_f', 't_f')
  assert.equal(res.status, 'verify')
  assert.equal(res.verifyKind, 'official')
  assert.ok(res.officialUrl.includes('VerifyAuthToken=VAT_FRESH'))
  assert.equal(state.pendingQr.vat, 'VAT_FRESH')
  assert.deepEqual(state.pendingQr.verify, { kind: 'official', vat: 'VAT_FRESH' })
  assert.equal(ticketCalls.length, 1)
  assert.equal(ticketCalls[0].verify_auth_token, undefined)
  assert.equal(ticketCalls[0].status, undefined)

  // retryOfficialVerify submits the fresh vat with status:1
  const done = await client.retryOfficialVerify(state)
  assert.deepEqual(done, { connected: true })
  assert.equal(ticketCalls.at(-1).verify_auth_token, 'VAT_FRESH')
  assert.equal(ticketCalls.at(-1).status, 1)

  // !pre.salt branch also mints fresh vat
  const state2 = { cred: null, pendingQr: { secretKey: 'sk_f', ticket: 't_f', vat: 'VAT_OLD2', status: 'verify' } }
  client._vcPreCk = async () => null
  const res2 = await client._beginSecondVerify(state2, 'VAT_OLD2', 'sk_f', 't_f')
  assert.equal(res2.verifyKind, 'official')
  assert.ok(res2.officialUrl.includes('VerifyAuthToken=VAT_FRESH'))
  assert.equal(state2.pendingQr.vat, 'VAT_FRESH')

  // Plain authTicket throws -> keep original vat without throwing
  client._authTicketFlow = async () => { throw new Error('network down') }
  const state3 = { cred: null, pendingQr: { secretKey: 'sk_f', ticket: 't_f', vat: 'VAT_KEEP', status: 'verify' } }
  client._vcPreCk = async () => ({ salt: 's1', key: Buffer.alloc(16, 1), iv: Buffer.alloc(16, 2) })
  client._obtainCaptcha = async () => 22
  const res3 = await client._beginSecondVerify(state3, 'VAT_KEEP', 'sk_f', 't_f')
  assert.ok(res3.officialUrl.includes('VerifyAuthToken=VAT_KEEP'))
  assert.equal(state3.pendingQr.vat, 'VAT_KEEP')
  assert.equal(state3.pendingQr.verify.vat, 'VAT_KEEP')

  // Plain authTicket unexpectedly returns ok:true -> connected and pendingQr cleared
  client._authTicketFlow = async (s) => {
    s.cred = { token: 'tok_instant' }
    s.pendingQr = null
    return { ok: true }
  }
  const state4 = { cred: null, pendingQr: { secretKey: 'sk_f', ticket: 't_f', vat: 'VAT_OLD4', status: 'verify' } }
  const res4 = await client._beginSecondVerify(state4, 'VAT_OLD4', 'sk_f', 't_f')
  assert.deepEqual(res4, { status: 'connected' })
  assert.equal(state4.cred.token, 'tok_instant')
  assert.equal(state4.pendingQr, null)
})

test('SMS verify kind does NOT trigger extra plain authTicket for fresh vat', async () => {
  let ticketCount = 0
  const { fetchImpl } = makeFetchMock(({ url }) => {
    if (url.includes('query_qr_code')) return makeResp({ secret_key: 'sk_sms', data: 'https://qr.example/sms' })
    if (url.includes('check_qr_code')) return makeResp({ ticket: 't_sms' })
    if (url.includes('auth/ticket')) {
      ticketCount++
      return makeResp({ error_code: 54002, verify_auth_token: 'vat_sms_1' }, { status: 403 })
    }
    throw new Error('unexpected url ' + url)
  })
  const client = new PddServerClient(fetchImpl, fastOpts())
  mockPreAndCaptcha(client, { vat_sms_1: 1 })
  const state = { cred: null, pendingQr: null }
  await client.startQr(state)
  const res = await client.pollQr(state)
  assert.equal(res.verifyKind, 'text')
  assert.equal(ticketCount, 1)
})

test('submitVerifySms re-enters second verify on follow-up 54002 (official then text then connected)', async () => {
  const client = new PddServerClient(fetch, fastOpts())

  // (a) follow-up official
  client._userVerify = async () => true
  client._authTicketFlow = async () => ({ ok: false, needVerify: true, vat: 'NEW_VAT_OFF' })
  mockPreAndCaptcha(client, { NEW_VAT_OFF: 22 })
  const stateA = {
    cred: null,
    pendingQr: {
      secretKey: 'sk_a', ticket: 't_a', vat: 'VAT_1', status: 'verify',
      verify: { kind: 'text', salt: 'old_salt', keyHex: '11', ivHex: '22' },
    },
  }
  const outA = await client.submitVerifySms(stateA, '123456')
  assert.equal(outA.status, 'verify')
  assert.equal(outA.verifyKind, 'official')
  assert.ok(outA.officialUrl.includes('VerifyAuthToken=NEW_VAT_OFF'))
  assert.equal(stateA.pendingQr.vat, 'NEW_VAT_OFF')
  assert.equal(stateA.pendingQr.status, 'verify')
  assert.deepEqual(stateA.pendingQr.verify, { kind: 'official', vat: 'NEW_VAT_OFF' })

  // (b) follow-up text with new salt/key/iv, and follow-up submit succeeds
  const newKey = Buffer.alloc(16, 0x3a)
  const newIv = Buffer.alloc(16, 0x4b)
  client._vcPreCk = async () => ({ salt: 'new_salt_2', key: newKey, iv: newIv })
  client._obtainCaptcha = async () => 3
  let verifyCallsB = 0
  client._userVerify = async (vat, salt, code, key, iv) => {
    verifyCallsB++
    if (verifyCallsB === 1) {
      assert.equal(vat, 'VAT_B1')
      assert.equal(salt, 'old_salt')
      return true
    }
    assert.equal(vat, 'NEW_VAT_TXT')
    assert.equal(salt, 'new_salt_2')
    assert.deepEqual(key, newKey)
    assert.deepEqual(iv, newIv)
    return code === '654321'
  }
  let authStepB = 0
  client._authTicketFlow = async (s) => {
    authStepB++
    if (authStepB === 1) return { ok: false, needVerify: true, vat: 'NEW_VAT_TXT' }
    s.cred = { token: 'tok_reverify_ok' }
    s.pendingQr = null
    return { ok: true }
  }
  const stateB = {
    cred: null,
    pendingQr: {
      secretKey: 'sk_b', ticket: 't_b', vat: 'VAT_B1', status: 'verify',
      verify: { kind: 'text', salt: 'old_salt', keyHex: '11', ivHex: '22' },
    },
  }
  const firstB = await client.submitVerifySms(stateB, '123456')
  assert.equal(firstB.status, 'verify')
  assert.equal(firstB.verifyKind, 'text')
  assert.equal(stateB.pendingQr.verify.salt, 'new_salt_2')
  assert.equal(stateB.pendingQr.verify.keyHex, newKey.toString('hex'))
  assert.equal(stateB.pendingQr.verify.ivHex, newIv.toString('hex'))
  const doneB = await client.submitVerifySms(stateB, '654321')
  assert.deepEqual(doneB, { connected: true })
  assert.equal(stateB.cred.token, 'tok_reverify_ok')

  // (c) non-needVerify failure returns { connected:false, message } without throwing
  client._userVerify = async () => true
  client._authTicketFlow = async () => ({ ok: false, needVerify: false, message: '会话失效' })
  const stateC = {
    cred: null,
    pendingQr: {
      secretKey: 'sk_c', ticket: 't_c', vat: 'VAT_C', status: 'verify',
      verify: { kind: 'text', salt: 's', keyHex: 'aa', ivHex: 'bb' },
    },
  }
  assert.deepEqual(await client.submitVerifySms(stateC, '112233'), { connected: false, message: '会话失效' })
})

// ---------- searchWaybill list-first lookup & _readParcels error parity ----------

test('searchWaybill prefers parcel list pick_code over metadata-only tracking/search and enriches meta', async () => {
  const no = 'SF123456789012'
  const { fetchImpl } = makeFetchMock(({ url }) => {
    if (url.includes('/api/express_trackbox/express/tracking/search')) {
      return makeResp({
        result: {
          tracking_number: no, shipping_id: 'SF', shipping_name: '顺丰速运', status_type: 200,
          jump_url: 'https://mobile.yangkeduo.com/p?order_sn=PO123&x=1',
        },
      })
    }
    if (url.includes('/api/express_trackbox/list')) {
      return makeResp({
        result: {
          track_info_list: [{ tracking_number: no, pick_code: '8-2-119', status_type: 40, operation_time: '2026-12-28 10:00:00' }],
        },
      })
    }
    if (url.includes('/api/express_trackbox/station/package')) return makeResp({ result: { combine_list: [] } })
    throw new Error('unexpected url ' + url)
  })
  const client = new PddServerClient(fetchImpl, fastOpts())
  const item = await client.searchWaybill(loggedInState(), no)
  assert.ok(item)
  assert.equal(item.code, '8-2-119')
  assert.equal(item.trackingNo, no)
  assert.equal(item.carrier, '顺丰速运')
  assert.equal(item.rawMeta.shippingId, 'SF')
  assert.equal(item.rawMeta.cpCode, 'SF')
  assert.equal(item.rawMeta.orderSn, 'PO123')
})

test('searchWaybill returns null on mismatched tracking/search row with no list match', async () => {
  const no = 'YT999888777666'
  const { fetchImpl } = makeFetchMock(({ url }) => {
    if (url.includes('/api/express_trackbox/express/tracking/search')) {
      return makeResp({ result: { tracking_number: 'YT000000000001', shipping_id: 'YT', status_type: 200 } })
    }
    if (url.includes('/api/express_trackbox/list')) return makeResp({ result: { track_info_list: [] } })
    if (url.includes('/api/express_trackbox/station/package')) return makeResp({ result: { combine_list: [] } })
    throw new Error('unexpected url ' + url)
  })
  const client = new PddServerClient(fetchImpl, fastOpts())
  assert.equal(await client.searchWaybill(loggedInState(), no), null)
})

test('_readParcels requestedNo rethrows RATE_LIMIT when only code-less station row exists; searchWaybill degrades gracefully', async () => {
  const no = 'YT555666777888'
  const makeScenarioFetch = searchRows => makeFetchMock(({ url }) => {
    if (url.includes('/api/express_trackbox/express/tracking/search')) {
      return makeResp({ result: searchRows ? [{ tracking_number: no, pick_code: '6-6-123', status_type: 40 }] : [] })
    }
    if (url.includes('/api/express_trackbox/list')) {
      return makeResp({ error_code: 54001, error_msg: '查询频率太快' }, { status: 200 })
    }
    if (url.includes('/api/express_trackbox/station/package')) {
      return makeResp({
        result: { combine_list: [{ company_name: '多多驿站', combine_track_list: [{ tracking_number: no, status_type: 40 }] }] },
      })
    }
    throw new Error('unexpected url ' + url)
  })

  const c1 = new PddServerClient(makeScenarioFetch(false).fetchImpl, fastOpts())
  await assert.rejects(
    () => c1._readParcels({ token: 't', cookies: {} }, no),
    err => err.code === 'RATE_LIMIT' && err.httpStatus === 429,
  )

  const c2 = new PddServerClient(makeScenarioFetch(true).fetchImpl, fastOpts())
  const fallbackItem = await c2.searchWaybill(loggedInState(), no)
  assert.equal(fallbackItem.code, '6-6-123')

  const c3 = new PddServerClient(makeScenarioFetch(false).fetchImpl, fastOpts())
  assert.equal(await c3.searchWaybill(loggedInState(), no), null)
})
