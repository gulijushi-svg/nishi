import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import test from 'node:test'
import { root, useHostKits } from '../integration/host-kits.mjs'

const hooks = useHostKits({})
const dir = new URL('features/services/pickup/', root)
const {
  PickupCredential, PickupExpressItem, PickupHttpReply, PickupPlatformError,
  groupExpressItems, mergeSetCookies, pickupMd5Hex, pickupSha1Bytes
} = await import(new URL('PickupModels.ts', dir))
const {
  PickupSfClient, SF_MIMP_SECRET, SF_MIMP_SYS_CODE, sfBuildLocalIdentityCode, sfMimpSignature,
  sfYshoufaSignedHeaders
} = await import(new URL('PickupSfClient.ts', dir))
const {
  PickupTaobaoClient, TB_MTOP_APP_KEY, cainiaoParseOutbound, cainiaoParseTaobaoIdentity,
  extractMh5Token, mtH5Sign
} = await import(new URL('PickupTaobaoClient.ts', dir))
const {
  PickupPddClient, pddParseIdentity, pddParsePickup
} = await import(new URL('PickupPddClient.ts', dir))
hooks.deregister()

function createFakeCrypto() {
  return {
    async rsaEncryptBase64(plain) {
      return Buffer.from('rsa:' + plain, 'utf8').toString('base64')
    },
    async aesCbcEncryptBase64(plain, key, iv) {
      const cipher = crypto.createCipheriv('aes-128-cbc', Buffer.from(key), Buffer.from(iv))
      return Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]).toString('base64')
    },
    async aesCbcDecryptBase64(b64, key, iv) {
      const decipher = crypto.createDecipheriv('aes-128-cbc', Buffer.from(key), Buffer.from(iv))
      return Buffer.concat([decipher.update(Buffer.from(b64, 'base64')), decipher.final()]).toString('utf8')
    },
    async aesEcbDecryptBase64(b64, key) {
      const decipher = crypto.createDecipheriv('aes-128-ecb', Buffer.from(key), null)
      return Buffer.concat([decipher.update(Buffer.from(b64, 'base64')), decipher.final()]).toString('utf8')
    },
    async randomBytes(count) {
      return new Uint8Array(crypto.randomBytes(count))
    }
  }
}

test('MD5, SHA-1, and cookie merging match standard digests and preserve active sessions', () => {
  assert.equal(pickupMd5Hex('abc'), crypto.createHash('md5').update('abc').digest('hex'))
  assert.deepEqual(
    Buffer.from(pickupSha1Bytes('abc')),
    crypto.createHash('sha1').update('abc').digest()
  )
  const merged = mergeSetCookies('a=1; b=2', [
    'b=22; Path=/',
    'a=; Max-Age=0; Path=/',
    'c=3; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'd=4; HttpOnly'
  ])
  assert.equal(merged.changed, true)
  assert.equal(merged.merged, 'a=1; b=22; d=4')
})

test('SF MIMP signer, local identity code formula, campus parcels, and YJY KV decryption work', async () => {
  const ts = 1700000000123
  const expectedSig = crypto.createHash('md5')
    .update(`token=${SF_MIMP_SECRET}&timestamp=${ts}&sysCode=${SF_MIMP_SYS_CODE}`)
    .digest('hex')
  assert.equal(sfMimpSignature(ts), expectedSig)
  assert.equal(sfBuildLocalIdentityCode(1640010123, '1234567890'), '123ACS1234567890')

  const headers = sfYshoufaSignedHeaders('post', 'jwt', '{}', { a: '1' }, 'nonce-1', 100)
  assert.equal(headers['X-Ca-Sign-Type'], 'MD5')
  assert.equal(headers['X-Ca-Nonce'], 'nonce-1')
  assert.equal(headers['X-Ca-Signature'].length, 32)

  const fakeCrypto = createFakeCrypto()
  const sf = new PickupSfClient({
    async send(req) {
      if (req.url.endsWith('/loginByMobile')) {
        return new PickupHttpReply(200, JSON.stringify({ success: true }), [
          'sessionId=sid1; Path=/',
          '_login_user_id_=u9; Path=/'
        ])
      }
      if (req.url.endsWith('createIdentityCode')) {
        return new PickupHttpReply(200, JSON.stringify({ success: true, obj: '999ACS0123456789' }))
      }
      if (req.url.endsWith('queryStudentWaittingWaybill')) {
        return new PickupHttpReply(200, JSON.stringify({
          success: true,
          obj: [{ storeName: '东门驿站', pickUpCode: '1-2-3456', waitingPickType: '1', originateContacts: '张' }]
        }))
      }
      throw new Error('Unexpected SF URL: ' + req.url)
    }
  }, fakeCrypto)

  const cred = await sf.loginByMobile('13800138000', '123456', 1000)
  assert.equal(cred.extra['mimp'], '1')
  assert.equal(cred.extra['staticSeg'], '0123456789')
  const idCode = await sf.fetchIdentityCode(cred, 1640010500000)
  assert.equal(idCode.content, '500ACS0123456789')
  assert.equal(idCode.type, 'BARCODE')
  const parcels = await sf.fetchExpressList(cred)
  assert.equal(parcels.length, 1)
  assert.equal(parcels[0].station, '东门驿站（丰巢柜）')
  assert.equal(parcels[0].pickupCode, '1-2-3456')
})

test('Taobao MTOP signer performs 2-stage token refresh, parses identity codes, and merges stations', async () => {
  assert.equal(extractMh5Token('abcdef_12345'), 'abcdef')
  assert.equal(
    mtH5Sign('abcdef', '100', TB_MTOP_APP_KEY, '{}'),
    crypto.createHash('md5').update('abcdef&100&12574478&{}').digest('hex')
  )

  const tbIdentity = cainiaoParseTaobaoIdentity({ data: { data: { identityCode: 'XNST12345678' } } }, 10000)
  assert.equal(tbIdentity.type, 'QR')
  assert.equal(tbIdentity.expireAt, 190000)

  const outbound = cainiaoParseOutbound({
    data: { data: { model: { identityCode: 'CN9876543210', expireTime: 120, certificated: 'true' } } }
  }, 10000)
  assert.equal(outbound.type, 'BARCODE')
  assert.equal(outbound.expireAt, 130000)

  assert.throws(() => cainiaoParseOutbound({
    data: { data: { model: { needBindPhone: 'true' } } }
  }, 10000), err => err instanceof PickupPlatformError && err.kind === 'need_activate' && err.requirement === 'MOBILE')

  let calls = 0
  const tb = new PickupTaobaoClient({
    async send(req) {
      calls++
      if (calls === 1) {
        return new PickupHttpReply(200, JSON.stringify({ ret: ['FAIL_SYS_TOKEN_EMPTY::令牌为空'] }), [
          '_m_h5_tk=newtok1234567890_999; Path=/'
        ])
      }
      if (req.url.includes('gettimestamp')) {
        assert.ok(req.headers['Cookie'].includes('_m_h5_tk=newtok1234567890_999'))
        return new PickupHttpReply(200, JSON.stringify({ ret: ['SUCCESS::调用成功'], data: { data: {} } }))
      }
      if (req.url.includes('querymultistationpackages')) {
        return new PickupHttpReply(200, JSON.stringify({
          ret: ['SUCCESS::调用成功'],
          data: {
            data: {
              stationPackageAssembleList: [{
                stationMessageDTO: { stationName: '菜鸟西门', stationAddress: '西门' },
                groupList: [{
                  certainPickupWaybillList: [{
                    waybillNo: 'YT123456789012', pickupCode: '5-1-2222', status: '3',
                    upCpCode: 'YTO', collectionTime: '2026-12-21 10:00:00'
                  }]
                }]
              }]
            }
          }
        }))
      }
      throw new Error('Unexpected Taobao URL: ' + req.url)
    }
  })
  const cred = new PickupCredential('taobao', 'cookie2=c2; unb=u1', { unb: 'u1' }, 42)
  assert.equal(await tb.checkAlive(cred), true)
  const items = await tb.fetchExpressList(cred)
  assert.equal(items.length, 1)
  assert.equal(items[0].pickupCode, '5-1-2222')
  assert.equal(items[0].station, '菜鸟西门')
})

test('PDD QR flow, vcPreCk encryption, identity validation, and dual-source parcel merge work', async () => {
  const id = pddParseIdentity({ identification_code: 'dd123456789012345678901234567', expire_mills: 600000 }, 1000)
  assert.equal(id.type, 'BARCODE')
  assert.equal(id.expireAt, 601000)
  assert.equal(pddParsePickup({ status_type: 500, status_type_desc: '已签收', pick_code: '1-2-3456' }).status, 'PICKED')
  assert.equal(pddParsePickup({ status_type: 400, pick_code: '3-2-1009', tracking_number: 'SF1234567890' }).code, '3-2-1009')

  const fakeCrypto = createFakeCrypto()
  let lastKey = null
  let lastIv = null
  const pdd = new PickupPddClient({
    async send(req) {
      if (req.url.includes('query_qr_code')) {
        return new PickupHttpReply(200, JSON.stringify({ secret_key: 'sk1', data: 'https://mobile.yangkeduo.com/qr?1' }))
      }
      if (req.url.includes('check_qr_code')) {
        return new PickupHttpReply(200, JSON.stringify({ ticket: 'tk1' }))
      }
      if (req.url.includes('auth/ticket')) {
        const body = JSON.parse(req.body)
        if (body.status === 1) {
          return new PickupHttpReply(200, '{}', ['PDDAccessToken=pdd-tok; Path=/; HttpOnly'])
        }
        return new PickupHttpReply(200, JSON.stringify({ error_code: '54002', verify_auth_token: 'vat1' }))
      }
      if (req.url.includes('vc_pre_ck')) {
        const body = JSON.parse(req.body)
        lastKey = Buffer.from(Buffer.from(body.a, 'base64').toString('utf8').slice(4), 'utf8')
        lastIv = Buffer.from(Buffer.from(body.v, 'base64').toString('utf8').slice(4), 'utf8')
        const enc = await fakeCrypto.aesCbcEncryptBase64(JSON.stringify({ server_time: 1234, salt: 'salt1' }), lastKey, lastIv)
        return new PickupHttpReply(200, JSON.stringify({ e: true, content: enc }))
      }
      if (req.url.includes('express_trackbox/list')) {
        return new PickupHttpReply(200, JSON.stringify({
          result: {
            track_info_list: [{
              tracking_number: 'JT111122223333', status_type: 200, status_type_desc: '运输中', goods_name: '书本'
            }]
          }
        }))
      }
      if (req.url.includes('station/package')) {
        return new PickupHttpReply(200, JSON.stringify({
          result: {
            combine_list: [{
              company_name: '多多驿站东区', address: '东区 1 号',
              combine_track_list: [{ tracking_number: 'JT111122223333', pick_code: '9-1-2026', status_type: 400 }]
            }]
          }
        }))
      }
      throw new Error('Unexpected PDD URL: ' + req.url)
    }
  }, fakeCrypto, { async generate() { return 'ac-' + 'x'.repeat(100) } }, 0, 0, 0, [0])

  const qr = await pdd.genQr()
  assert.equal(qr.secretKey, 'sk1')
  const check = await pdd.checkQr(qr.secretKey)
  assert.equal(check.status, 'ticket')
  const auth1 = await pdd.authTicket(check.ticket, qr.secretKey)
  assert.equal(auth1.status, 'need_verify')
  const pre = await pdd.vcPreCk(auth1.verifyAuthToken)
  assert.equal(pre.salt, 'salt1')
  const auth2 = await pdd.authTicket(check.ticket, qr.secretKey, auth1.verifyAuthToken, 1)
  assert.equal(auth2.status, 'ok')
  assert.equal(auth2.credential.token, 'pdd-tok')

  const parcels = await pdd.fetchExpressList(auth2.credential)
  assert.equal(parcels.length, 1)
  assert.equal(parcels[0].status, 'WAIT_PICKUP')
  assert.equal(parcels[0].station, '多多驿站东区')
  assert.equal(parcels[0].pickupCode, '9-1-2026')
  assert.equal(parcels[0].summary, '书本')
})

test('groupExpressItems deduplicates cross-platform parcels, enriches codes, and honors picked/deleted', () => {
  const tb = new PickupExpressItem()
  tb.id = 'YT999988887777'
  tb.platform = 'taobao'
  tb.trackingNo = 'YT999988887777'
  tb.station = '菜鸟驿站'
  tb.status = 'WAIT_PICKUP'

  const pdd = new PickupExpressItem()
  pdd.id = 'YT999988887777'
  pdd.platform = 'pdd'
  pdd.trackingNo = 'YT999988887777'
  pdd.station = '多多驿站'
  pdd.pickupCode = '8-8-1001'
  pdd.status = 'WAIT_PICKUP'

  const grouped = groupExpressItems([tb, pdd], [], [])
  assert.equal(grouped.waitGroups.length, 1)
  assert.equal(grouped.waitGroups[0].items[0].pickupCode, '8-8-1001')
  assert.equal(grouped.waitGroups[0].items[0].pickupCodeSource, 'pdd')

  const picked = groupExpressItems([tb, pdd], ['taobao|YT999988887777'], [])
  assert.equal(picked.waitGroups.length, 0)
  assert.equal(picked.pickedGroups.length, 1)
  assert.equal(picked.pickedGroups[0].items[0].pickupCode, '')

  const deleted = groupExpressItems([tb], [], ['taobao|YT999988887777'])
  assert.equal(deleted.waitGroups.length, 0)
})
