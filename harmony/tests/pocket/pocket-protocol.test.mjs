// PU 口袋协议层合成单测：纯内存 PocketWire，无真实网络、无真实账号。
import { strict as assert } from 'node:assert'
import crypto from 'node:crypto'
import { test } from 'node:test'
import {
  POCKET_SCHOOL_NAME, PocketClient, PocketError, MemoryPocketSessionStore,
  pocketAcademicStudentId, pocketApplyLogin, pocketEnsureOk, pocketFailureKind, pocketFlag,
  pocketIsPhone, pocketLoginBody, pocketMatchSchool, pocketMergeSchoolCodes, pocketParseActivities,
  pocketParseActivityDetail, pocketParseLegacySchoolCodes, pocketParseSchoolList, pocketPlainText,
  pocketSignPlaintext, pocketXSignWithIv, pocketLong, pocketText, PocketSession
} from '../../entry/src/main/ets/features/pocket/PocketProtocol.ts'

class QueueWire {
  constructor(replies) { this.queue = replies.slice(); this.seen = [] }
  async send(request) { this.seen.push(request); assert.ok(this.queue.length > 0, 'unexpected: ' + request.method + ' ' + request.url); const next = this.queue.shift(); if (next instanceof Error) throw next; return next }
  exhausted() { assert.equal(this.queue.length, 0) }
}
const json = (obj, status = 200) => ({ status, body: JSON.stringify(obj) })
let signed = 0
const signer = { fresh: async () => 'SIGN-' + (++signed) }
const text = (status = 200) => ({ status, body: '' })

const SCHOOLS = { code: '0', data: { list: [{ id: '1001', name: POCKET_SCHOOL_NAME }, { id: '2', name: '别校' }, { id: '', name: 'bad' }] } }
const CODES = [{ name: POCKET_SCHOOL_NAME, school: 'ZZNU' }]
const LOGIN_OK = { code: '0', data: { token: 'TOK', sid: '77', oldUserInfo: { oauth_token: 'O1', oauth_token_secret: 'S1' }, baseUserInfo: { id: 'U1', username: 'UNAME', realname: '张三', avatar: { url: 'https://example.invalid/a' } } } }

function aroundLogin(replies = []) { return [json(SCHOOLS), json(CODES), ...replies] }

test('Pocket identity helpers + exact login body fields for student and phone', () => {
  assert.equal(POCKET_SCHOOL_NAME, '郑州师范学院')
  assert.equal(pocketIsPhone('13800138000'), true)
  assert.equal(pocketIsPhone('1380013800a'), false)
  assert.equal(pocketIsPhone('1380013800'), false)
  assert.equal(pocketAcademicStudentId('2026001', 'teach'), '2026001')
  assert.equal(pocketAcademicStudentId('13800138000', 'teach'), 'teach')
  assert.deepEqual(pocketLoginBody('2026001', 'pw', 1001), { userName: '2026001', password: 'pw', sid: 1001, device: 'app' })
  assert.deepEqual(pocketLoginBody('13800138000', 'pw', 1001, 'res'), { sid: 1001, device: 'app', phone: '13800138000', userName: 'res', password: 'pw' })
  assert.equal(pocketFlag(true), true); assert.equal(pocketFlag('1'), true); assert.equal(pocketFlag('true'), true); assert.equal(pocketFlag(0), false)
  assert.equal(pocketText(null), ''); assert.equal(pocketLong('42'), 42); assert.equal(pocketLong(3.9), 3)
})

test('X-Sign: exact plaintext JSON and AES-128-CBC(PKCS7) with iv||ciphertext, matches Node crypto', () => {
  assert.equal(pocketSignPlaintext(1766000000, 'echo'), '{"echo":"echo","client":"android","timestamp":"1766000000"}')
  const iv = Array.from({ length: 16 }, (_, i) => i + 1)
  const ours = pocketXSignWithIv(1766000000, 'echo', iv)
  const key = Buffer.from([0x79,0x79,0x00,0x13,0x05,0x31,0x02,0x2b,0x0d,0x11,0x0b,0x09,0x04,0x1d,0x3c,0x0b])
  const c = crypto.createCipheriv('aes-128-cbc', key, Buffer.from(iv))
  const expected = Buffer.concat([Buffer.from(iv), c.update(pocketSignPlaintext(1766000000, 'echo'), 'utf8'), c.final()]).toString('base64')
  assert.equal(ours, expected)
  assert.equal(ours.startsWith(Buffer.from(iv).toString('base64').slice(0, 8)), true)
  assert.throws(() => pocketXSignWithIv(1, 'x', [1, 2]), /POCKET_SIGN_IV/)
})

test('pocketEnsureOk distinguishes message / auth / transient and error text exactly like PocketError', () => {
  assert.deepEqual(pocketEnsureOk('{"code":"0","data":{"x":1}}').data, { x: 1 })
  const caught = (fn) => { try { fn(); assert.fail('expected throw') } catch (e) { if (e && e.code === 'ERR_ASSERTION') throw e; return e } }
  let e = caught(() => pocketEnsureOk('{"code":"401","message":"Whatever"}'))
  assert.equal(e.kind, 'auth'); assert.equal(e.message, '登录已过期，请重新输入密码')
  e = caught(() => pocketEnsureOk('{"code":"00001","message":"认证失败"}'))
  assert.equal(e.kind, 'auth')
  e = caught(() => pocketEnsureOk('{"code":"1","message":"密码错误"}'))
  assert.equal(e.kind, 'message'); assert.equal(e.message, '密码错误')
  e = caught(() => pocketEnsureOk('{"code":"2"}'))
  assert.equal(e.message, '请求失败（2）')
  e = caught(() => pocketEnsureOk('<html>502</html>'))
  assert.equal(e.kind, 'transient')
  assert.equal(pocketFailureKind(e), 'transient')
  assert.equal(pocketFailureKind(new Error('x')), 'unknown')
  assert.equal(pocketEnsureOk('{"code":"0","msg":"ok"}').code, '0')
})

test('school list / legacy codes merge and exact-name match', () => {
  const list = pocketParseSchoolList(JSON.stringify(SCHOOLS))
  assert.equal(list.length, 2); assert.equal(list[0].id, '1001')
  assert.deepEqual(pocketParseLegacySchoolCodes(JSON.stringify(CODES)), { '郑州师范学院': 'ZZNU' })
  assert.deepEqual(pocketParseLegacySchoolCodes(JSON.stringify({ content: CODES })), { '郑州师范学院': 'ZZNU' })
  assert.deepEqual(pocketParseLegacySchoolCodes(''), {})
  const merged = pocketMergeSchoolCodes(list, { '郑州师范学院': 'ZZNU' })
  assert.equal(merged[0].code, 'ZZNU'); assert.equal(merged[1].code, '')
  assert.equal(pocketMatchSchool(merged).id, '1001')
  assert.equal(pocketMatchSchool([{ id: 'x', name: '不是' }]), undefined)
})

test('login success: school resolve → exact JSON login → stores session snapshot; X-Sign only on signed endpoints', async () => {
  signed = 0
  const wire = new QueueWire(aroundLogin([json(LOGIN_OK), json({ code: '0', data: { list: [], pageInfo: { count: 0, page: 1, total: 0 } } })]))
  const client = new PocketClient(wire, signer)
  const challenge = await client.login(' 2026001 ', 'pw123')
  assert.equal(challenge, undefined)
  assert.equal(wire.seen[0].method, 'GET'); assert.equal(wire.seen[0].url, 'https://apis.pocketuni.net/uc/school/list')
  assert.equal(wire.seen[0].headers['X-Sign'], undefined); assert.equal(wire.seen[0].headers['Authorization'], undefined)
  assert.equal(wire.seen[1].url, 'https://pocketuni.net/index.php?app=api&mod=Sitelist&act=getSchools')
  const login = wire.seen[2]
  assert.equal(login.method, 'POST'); assert.equal(login.url, 'https://apis.pocketuni.net/uc/user/login')
  assert.equal(login.headers['Content-Type'], 'application/json'); assert.match(login.headers['X-Sign'], /^SIGN-/)
  assert.equal(login.headers['Authorization'], undefined)
  assert.deepEqual(JSON.parse(login.body), { userName: '2026001', password: 'pw123', sid: 1001, device: 'app' })
  const snap = client.snapshot()
  assert.equal(snap.loggedIn, true); assert.equal(snap.studentId, '2026001'); assert.equal(snap.realname, '张三'); assert.equal(snap.userName, 'UNAME')
  assert.equal(client.session().lutToken, 'TOK'); assert.equal(client.session().goId, '77'); assert.equal(client.session().schoolGoId, '1001'); assert.equal(client.session().schoolCode, 'ZZNU')
  await client.activities(1, '')
  const act = wire.seen[3]
  assert.equal(act.headers['Authorization'], 'Bearer TOK:77')
  assert.match(act.headers['X-Sign'], /^SIGN-/); assert.deepEqual(JSON.parse(act.body), { page: 1, limit: 20 })
  wire.exhausted()
})

test('phone login calls uc/active/phone for resolved username and includes phone/userName fields', async () => {
  signed = 0
  const successPhone = { code: '0', data: { token: 'TOK', sid: '77', oldUserInfo: { oauth_token: 'O', oauth_token_secret: 'S' }, baseUserInfo: { id: 'U', username: 'U' } } }
  const wire = new QueueWire(aroundLogin([json({ code: '0', data: { username: 'resolvedName' } }), json(successPhone)]))
  const client = new PocketClient(wire, signer)
  assert.equal(await client.login('13800138000', 'pw'), undefined)
  const phone = wire.seen[2]
  assert.equal(phone.url, 'https://apis.pocketuni.net/uc/active/phone')
  assert.deepEqual(JSON.parse(phone.body), { phone: '13800138000', sid: 1001 })
  assert.deepEqual(JSON.parse(wire.seen[3].body), { sid: 1001, device: 'app', phone: '13800138000', userName: 'resolvedName', password: 'pw' })
  assert.equal(client.snapshot().loggedIn, true)
  wire.exhausted()
})

test('SMS challenge: login returns challenge without storing; loginSms uses exact body and completes session', async () => {
  signed = 0
  const challengeData = { code: '0', data: { mobileLogin: { needCheck: true, phone: '13800138000', username: 'smsname', sid: '888' } } }
  const smsOk = { code: '0', data: { token: 'TOK2', sid: '77', baseUserInfo: { id: 'U2', username: 'U2' } } }
  const wire = new QueueWire(aroundLogin([json(challengeData), json(smsOk)]))
  const client = new PocketClient(wire, signer)
  const ch = await client.login('2026001', 'pw')
  assert.equal(ch.phone, '13800138000'); assert.equal(ch.username, 'smsname'); assert.equal(ch.sid, '888')
  assert.equal(client.snapshot().loggedIn, false)
  await client.loginSms('13800138000', '123456', 'smsname', '888', '', '')
  assert.deepEqual(JSON.parse(wire.seen[3].body), { device: 'app', type: 8, sid: 888, userName: 'smsname', phone: '13800138000', code: '123456' })
  assert.equal(client.snapshot().loggedIn, true); assert.equal(client.session().lutToken, 'TOK2')
  await assert.rejects(client.loginSms('13800138000', '  ', 'u', '1', '', ''), /请输入短信验证码/)
  wire.exhausted()
})

test('login failures/network are classified and do not fake a session', async () => {
  signed = 0
  let client = new PocketClient(new QueueWire(aroundLogin([json({ code: '1', message: '密码错误' })])), signer)
  await assert.rejects(client.login('2026001', 'bad'), (e) => e instanceof PocketError && e.kind === 'message' && e.message === '密码错误')
  assert.equal(client.snapshot().loggedIn, false)
  signed = 0
  client = new PocketClient(new QueueWire(aroundLogin([json({ code: '401', message: 'Please Login' })])), signer)
  await assert.rejects(client.login('2026001', 'bad'), (e) => e.kind === 'auth')
  signed = 0
  client = new PocketClient(new QueueWire([new Error('boom')]), signer)
  await assert.rejects(client.login('2026001', 'bad'), (e) => e.kind === 'transient' && e.message === '网络不可用，请稍后再试')
  signed = 0
  client = new PocketClient(new QueueWire([json(SCHOOLS)]), signer)
  await assert.rejects(client.login('', 'x'), /请填写 PU 口袋账号/)
  await assert.rejects(client.login('2026001', ' '), /请输入 PU 口袋密码/)
})

test('activities parses pageInfo/list and skips zero-id rows; activity detail core action logic', () => {
  const body = JSON.stringify({ code: '0', data: { pageInfo: { count: 3, page: 2, total: 9 }, list: [
    { id: 0, activityId: 12, name: '活动A', address: 'A', startTime: '2026-10-01 09:00:00', endTime: '2026-10-01 11:00:00', statusName: '报名中', credit: '1', puAmount: '2', joinUserCount: '3', allowUserCount: '20' },
    { id: 0, activityId: 0, name: 'bad' },
    { id: 13, name: '', address: '', startTime: '', endTime: '', statusName: '', credit: '', puAmount: '', joinUserCount: '', allowUserCount: '' }
  ] } })
  const p = pocketParseActivities(body)
  assert.equal(p.count, 3); assert.equal(p.page, 2); assert.equal(p.total, 9)
  assert.equal(p.items.length, 2); assert.equal(p.items[0].id, 12); assert.equal(p.items[0].name, '活动A'); assert.equal(p.items[1].name, '活动')
  const detail = pocketParseActivityDetail(JSON.stringify({ code: '0', data: { baseInfo: { id: 55, name: 'D', content: '<p>hello</p>', allowUserCount: 10 }, joinInfo: { event: 'join' }, userStatus: {}, joinStatus: {}, buttonInfo: [{ event: 'join', name: '我要报名' }, { event: 'cancelCollect', name: '取消收藏' }] } }), 0)
  assert.equal(detail.id, 55); assert.equal(detail.name, 'D'); assert.equal(detail.content, 'hello'); assert.equal(detail.actionEvent, 'join'); assert.equal(detail.actionEnabled, true); assert.equal(detail.collected, true)
  assert.equal(pocketPlainText('<p>a</p><br>b'), 'a\n\nb')
})

test('Memory store round-trips session; logout clears and snapshot is empty', async () => {
  const store = new MemoryPocketSessionStore()
  signed = 0
  const client = new PocketClient(new QueueWire(aroundLogin([json(LOGIN_OK)])), signer, store)
  await client.login('2026001', 'pw')
  assert.notEqual(store.load(), '')
  const second = new PocketClient(new QueueWire([]), signer, store)
  assert.equal(second.snapshot().loggedIn, true); assert.equal(second.snapshot().studentId, '2026001')
  second.logout(); assert.equal(second.snapshot().loggedIn, false); assert.equal(store.load(), '')
})
