// PU 口袋协议层合成单测：纯内存 PocketWire，无真实网络、无真实账号。
import { strict as assert } from 'node:assert'
import crypto from 'node:crypto'
import { test } from 'node:test'
import { root, useHostKits } from '../integration/host-kits.mjs'
const hooks = useHostKits({})
const {
  pocketCanSend, pocketMore, mergePocketActivities, pocketSharedActivity, pocketScan,
  POCKET_SCHOOL_NAME, PocketClient, PocketError, MemoryPocketSessionStore,
  pocketAcademicStudentId, pocketApplyLogin, pocketEnsureOk, pocketFailureKind, pocketFlag,
  pocketIsPhone, pocketLoginBody, pocketMatchSchool, pocketMergeSchoolCodes, pocketParseActivities,
  pocketParseActivityDetail, pocketParseLegacySchoolCodes, pocketParseSchoolList, pocketPlainText,
  pocketSignPlaintext, pocketXSignWithIv, pocketLong, pocketText, PocketSession,
  pocketNonZero, pocketShortTime, pocketTimeRange, pocketCountdownText, pocketStatusTone,
  reconcilePocketScanSelection, pocketIsTrustedWebUrl, pocketShanghaiToday, pocketShiftMonth,
  pocketMonthGrid, pocketMarkedDays, pocketActivitiesOnDay, pocketCreditTabs, pocketCreditLabel,
  pocketParseCreditOverview, pocketParseCreditCategories, filterPocketCreditCategories,
  pocketParseCreditRecords, pocketParseCreditRecordDetail, mergePocketCreditRecords
} = await import(new URL('features/pocket/PocketProtocol.ts', root))
hooks.deregister()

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

const accepted = (data) => json({ code: 0, data })
async function authenticated(...replies) {
  const wire = new QueueWire(aroundLogin([json(LOGIN_OK), ...replies]))
  const client = new PocketClient(wire, signer)
  await client.login('2026001', 'only-for-login')
  wire.seen.length = 0
  return { client, wire }
}

test('only the PU API and public school-code request are allowed; failed HTTP cannot become successful sessions', async () => {
  const req = (url, method = 'GET', headers = {}) => pocketCanSend({ url, method, headers })
  assert.ok(req('https://apis.pocketuni.net/uc/school/list'))
  assert.ok(req('https://apis.pocketuni.net/apis/activity/list', 'POST'))
  for (const url of ['https://apis.pocketuni.net.example.org/uc/user/login', 'https://apis.pocketuni.net@invalid.test/uc/user/login',
    'http://apis.pocketuni.net/uc/user/login', 'https://pocketuni.net/index.php', 'https://apis.pocketuni.net/uc/\r\n']) {
    assert.equal(req(url), false)
  }
  const legacy = 'https://pocketuni.net/index.php?app=api&mod=Sitelist&act=getSchools'
  assert.equal(req(legacy), true)
  assert.equal(req(legacy, 'GET', { Authorization: 'NO' }), false)
  for (const status of [302, 401, 404, 500]) {
    const client = new PocketClient(new QueueWire(aroundLogin([json(LOGIN_OK, status)])), signer)
    await assert.rejects(client.login('2026001', 'only-for-login'), e => e instanceof PocketError && (status !== 401 || e.isAuth))
    assert.equal(client.snapshot().loggedIn, false)
  }
})

test('saved session omits passwords, avatar and legacy oauth secrets; no automatic legacy password request', async () => {
  const wire = new QueueWire(aroundLogin([accepted({ token: 'valid', baseUserInfo: { id: '1' } })]))
  const client = new PocketClient(wire, signer)
  await client.login('test', 'only-for-login')
  assert.equal(wire.seen.length, 3)
  assert.doesNotMatch(client.serializedSession(), /only-for-login|password|oauth|avatar/)
  assert.equal(client.snapshot().loggedIn, true)
  const other = await authenticated()
  assert.doesNotMatch(other.client.serializedSession(), /only-for-login|password|oauth|avatar/)
  assert.equal(other.client.session().oauthSecret, '')
})

test('iOS mine order, todo paths, GET collections, de-duplicated pagination and calendar use China civil dates', async () => {
  const page = accepted({ pageInfo: { page: 1, count: 3, total: 2 }, list: [{ id: 8, name: 'A' }, { id: 9, name: 'B' }] })
  const { client, wire } = await authenticated(...Array(10).fill(page))
  for (const kind of ['未开始', '进行中', '待审核', '已结束', '已完结', '待签到', '待签退', '待评价']) {
    const batch = await client.activityList(kind, 1)
    assert.equal(pocketMore(batch, 2), true)
    assert.equal(pocketMore(batch, 3), false)
    assert.deepEqual(mergePocketActivities(batch.items, batch.items), batch.items)
  }
  assert.deepEqual(wire.seen.slice(0, 5).map(r => JSON.parse(r.body).type), [1, 2, 5, 3, 4])
  assert.deepEqual(wire.seen.slice(5).map(r => r.url.split('/').pop()), ['signInTodo', 'signOutTodo', 'evaluate'])
  await client.activityList('我的收藏', 2)
  assert.equal(wire.seen[8].method, 'GET')
  assert.match(wire.seen[8].url, /collect\/list\?page=2&limit=20$/)
  await client.monthActivities(2028, 2, true)
  assert.deepEqual(JSON.parse(wire.seen[9].body), { page: 1, limit: 100, my: 1,
    startTime: Date.parse('2028-02-01T00:00:00+08:00') / 1000, endTime: Date.parse('2028-02-29T23:59:59+08:00') / 1000 })
  await assert.rejects(client.activityList('../not-a-todo', 2))
  assert.equal(wire.seen.length, 10)
  wire.exhausted()
})

test('stats omit failed counts without reporting zero, and preserve genuine empty results', async () => {
  const { client, wire } = await authenticated(accepted({ credit: 1.5, cx: 99, puAmount: 2 }),
    accepted({ pageInfo: { count: 8 } }), accepted({ list: [] }), new Error('offline'))
  const data = await client.stats()
  assert.deepEqual([data.credit, data.integrity, data.beans], ['1.5', '99', '2'])
  assert.deepEqual(data.todos, ['8', '0', '--'])
  wire.exhausted()
})

test('system and school inbox merge chronologically, preserve unread, remove duplicates and support partial results', async () => {
  const school = accepted({ msgList: [{ id: 12, title: '公告', updatedAt: '2026-01-02', shortX: '<p>内容</p>', isRead: 1 }] })
  const system = accepted({ list: [{ code: 2, createdAt: '2026-01-01' }, { code: 2, createdAt: '2026-01-01' }] })
  const { client, wire } = await authenticated(system, school, new Error('offline'), school, json({ code: 401 }))
  const batch = await client.entries('消息', 1)
  assert.deepEqual(batch.items.map(item => item.title), ['公告', '系统通知'])
  assert.equal(batch.items[0].content, '内容')
  assert.equal(batch.items[0].unread, true)
  assert.equal((await client.entries('消息', 1)).items.length, 1)
  await assert.rejects(client.entries('消息', 1), e => e.isAuth)
  wire.exhausted()
})

test('iOS tribe membership, application records, announcements, members and sign records use the expected request shapes', async () => {
  const { client, wire } = await authenticated(
    accepted({ list: [{ id: 2, name: '读书会', college: '文学院' }] }),
    accepted({ id: 2, name: '读书会', intro: '<p>读书</p>' }), accepted({ id: 5 }),
    accepted({ list: [{ id: 4, formName: '表格', categoryName: '<p>实践</p>', credit: 0.5 }] }),
    accepted({ list: [{ id: 7, creater: { realname: '作者' }, content: '<p>公告内容</p>' }] }),
    accepted({ list: [{ uid: 6, realname: '同学', class: '一班', signName: '已签到' }] }),
    accepted({ isSignIn: 1, isSignOut: 0, isMidSign: true, midSignList: [{ name: '中途' }] }))
  assert.equal((await client.entries('二课部落', 1, 0, ' 读书 ')).items[0].title, '读书会')
  assert.deepEqual(JSON.parse(wire.seen[0].body), { page: 1, limit: 20, title: '读书' })
  const tribe = await client.tribe(2)
  assert.equal(tribe.intro, '读书')
  assert.equal(tribe.action, '取消申请')
  assert.equal((await client.entries('学分认定', 1, 2)).items[0].subtitle, '实践')
  assert.deepEqual(JSON.parse(wire.seen[3].body), { page: 1, limit: 10, type: 2 })
  assert.equal((await client.entries('活动公告', 1, 9)).items[0].subtitle, '作者')
  assert.equal((await client.entries('活动成员', 1, 9)).items[0].subtitle, '一班 · 已签到')
  assert.deepEqual((await client.entries('签到记录', 1, 9)).items.map(v => v.title), ['签到', '签退', '中途'])
  wire.exhausted()
})

test('activity display follows iOS registration windows in China and rejects mismatched item detail', async () => {
  const data = { baseInfo: { id: 8, startTime: '2026-11-09 13:00:00', endTime: '2026-11-09 14:30:00',
    signType: 2, signPlace: '教学楼', signRadius: 50, needSignOut: true, joinStartTime: '2026-11-08 08:00:00',
    joinEndTime: '2026-11-09 12:00:00', joinUserCount: 4, allowUserCount: 4 }, joinInfo: { event: 'join' } }
  const body = JSON.stringify({ code: 0, data })
  const details = pocketParseActivityDetail(body, Date.parse('2026-11-08T01:00:00Z'))
  assert.equal(details.duration, '1小时30分')
  assert.equal(details.actionLabel, '名额已满')
  assert.equal(details.actionEnabled, false)
  assert.equal(details.signInAddress, '教学楼（50米内）')
  assert.equal(details.signOutRule, '需要签退')
  assert.equal(pocketParseActivityDetail(body, Date.parse('2026-11-07T23:00:00Z')).actionLabel, '报名未开始')
  assert.equal(pocketParseActivityDetail(body, Date.parse('2026-11-09T04:00:01Z')).actionLabel, '报名已结束')
  const { client, wire } = await authenticated(accepted(data))
  await assert.rejects(client.activity(9), /未能读取该活动/)
  wire.exhausted()
})

test('only supported actions with valid input can be submitted, API failure is surfaced and logout prevents another request', async () => {
  const { client, wire } = await authenticated(accepted({}), accepted({}), json({ code: 1, message: '报名已结束' }))
  await assert.rejects(client.perform(1, 'unknown'))
  await assert.rejects(client.perform(-1, 'join'))
  await assert.rejects(client.perform(1, 'evaluate', 'text', 0))
  await assert.rejects(client.perform(1, 'signOut'))
  await assert.rejects(client.scanSign(1, pocketScan('xyhui://user/2/1000000000/name'), false), /超过 30 秒/)
  assert.equal(wire.seen.length, 0)
  assert.equal(await client.perform(1, 'collect'), '已收藏')
  assert.equal(await client.perform(1, 'evaluate', '  内容  ', 4), '已提交评价')
  assert.deepEqual(JSON.parse(wire.seen[1].body), { activityId: 1, star: 4, content: '内容' })
  await assert.rejects(client.perform(1, 'join'), /报名已结束/)
  client.logout()
  await assert.rejects(client.perform(1, 'join'), e => e.isAuth)
  assert.equal(wire.seen.length, 3)
  wire.exhausted()
})

test('PU shared text is converted only to a safe activity ID', () => {
  const ext = encodeURIComponent(JSON.stringify({ redirect_type: 'event', relation_id: '75' }))
  for (const text of ['分享 https://h5.pocketuni.net/#/share/activityDetail?activityId=75。', 'nishi://pocket/activity/75',
    'xyhui://event/75/1720000000', 'puapp://pocketuni.net/share?ExtPar=' + ext,
    'https://h5.pocketuni.net/share/activityDetail?a=b&activityId=75']) assert.equal(pocketSharedActivity(text), 75, text)
  for (const text of ['https://h5.pocketuni.net.example.org/share/activityDetail?activityId=75', 'nishi://pocket/activity/-1',
    'https://h5.pocketuni.net/other?activityId=75', 'xyhui://user/75/1720000000', 'xyhui://event/9007199254740992']) {
    assert.equal(pocketSharedActivity(text), 0, text)
  }
  // Base64 param share format from iOS PocketLinks
  const encodedParam = Buffer.from(JSON.stringify({ url: 'https://h5.pocketuni.net/#/share/activityDetail?activityId=88' })).toString('base64url')
  assert.equal(pocketSharedActivity('puapp://pocketuni.net/share?param=' + encodedParam), 88)
  assert.equal(pocketIsTrustedWebUrl('https://mobile.pocketuni.net/applyNew/#/'), true)
  assert.equal(pocketIsTrustedWebUrl('https://pocketuni.net/path'), true)
  assert.equal(pocketIsTrustedWebUrl('http://mobile.pocketuni.net/'), false)
  assert.equal(pocketIsTrustedWebUrl('https://pocketuni.net.evil.example/'), false)
  assert.equal(pocketIsTrustedWebUrl('https://user@pocketuni.net/'), false)
})

test('iOS activity detail parity fields, formatting, countdown, and multiSign records', async () => {
  const body = JSON.stringify({
    code: '0',
    data: {
      baseInfo: {
        id: 66,
        name: '志愿服务',
        logo: 'https://img.pocketuni.net//a.png',
        description: '<p>介绍</p><img src="https://img.pocketuni.net//a.png"><img src="https://img.pocketuni.net//b.jpg">',
        contact: '团委老师',
        contactPhone: '0371-12345678',
        puAmount: '0.00',
        allowCollege: [{ name: '全部' }, { name: '信息科学与技术学院' }],
        allowYear: [2024, '2025'],
        allowTribe: [{ title: '青年志愿者协会' }],
        startTime: '2026-10-01 09:00:00',
        endTime: '2026-10-01 11:30:00'
      },
      evaluateInfo: { averageStar: '4.8' }
    }
  })
  const detail = pocketParseActivityDetail(body, Date.parse('2026-10-01T09:00:00+08:00'))
  assert.equal(detail.logoUrl, 'https://img.pocketuni.net/a.png')
  assert.deepEqual(detail.pictures, ['https://img.pocketuni.net/b.jpg'])
  assert.equal(detail.contact, '团委老师 · 0371-12345678')
  assert.equal(detail.puAmount, '')
  assert.equal(detail.averageStar, '4.8')
  assert.equal(detail.joinScope, '信息科学与技术学院 · 2024级、2025级 · 青年志愿者协会')
  assert.equal(pocketNonZero('0.00'), false)
  assert.equal(pocketNonZero('1.5'), true)
  assert.equal(pocketShortTime('2026-10-01 09:00:00'), '2026-10-01 09:00')
  assert.equal(pocketTimeRange('2026-10-01 09:00:00', '2026-10-01 11:30:00'), '2026-10-01 09:00 – 11:30')
  assert.equal(pocketTimeRange('2026-10-01 09:00:00', '2026-10-02 11:30:00'), '2026-10-01 09:00 – 10-02 11:30')
  assert.equal(pocketCountdownText(Date.parse('2026-10-02T10:05:09+08:00'), Date.parse('2026-10-01T09:00:00+08:00')), '1天 01:05:09')
  assert.equal(pocketCountdownText(1000, 2000), '活动已结束')
  assert.equal(pocketStatusTone('进行中'), 'green')
  assert.equal(pocketStatusTone('未开始'), 'accent')
  assert.equal(pocketStatusTone('待审核'), 'orange')
  assert.equal(pocketStatusTone('已结束'), 'tertiary')

  const { client, wire } = await authenticated(
    accepted({ isSignIn: 1, isSignOut: 0, multiSign: 1, multiSignOkCount: 2, multiSignCount: 3 })
  )
  const records = await client.entries('签到记录', 1, 66)
  assert.deepEqual(records.items.map(r => [r.title, r.subtitle]), [['签到', '已完成'], ['签退', '未完成'], ['多次签到', '2 / 3']])
  wire.exhausted()
})

test('scan QR parsing and selection reconciliation never silently switches the selected activity on refresh', () => {
  const userQr = pocketScan('xyhui://user/42/1766000000/%E5%BC%A0%E4%B8%89')
  assert.equal(userQr.kind, 'user')
  assert.equal(userQr.uid, '42')
  assert.equal(userQr.name, '张三')
  const actQr = pocketScan('xyhui://activity/99/1766000000')
  assert.equal(actQr.kind, 'activity')
  assert.equal(actQr.activityId, 99)

  const a1 = { id: 101, name: '活动一' }
  const a2 = { id: 102, name: '活动二' }
  const a3 = { id: 103, name: '活动三' }

  // Single activity initial load selects sole option; multiple requires explicit choice
  assert.equal(reconcilePocketScanSelection(0, [a1], false).selectedId, 101)
  assert.equal(reconcilePocketScanSelection(0, [a1, a2], false).selectedId, 0)

  // Refresh reorders list and prepends a3: explicit selection 102 MUST stay locked to 102
  const kept = reconcilePocketScanSelection(102, [a3, a1, a2], true)
  assert.equal(kept.selectedId, 102)
  assert.equal(kept.invalidated, false)
  assert.equal(kept.activity.name, '活动二')

  // Refresh removes 102: MUST invalidate to 0 rather than silently switching to a3!
  const removed = reconcilePocketScanSelection(102, [a3, a1], true)
  assert.equal(removed.selectedId, 0)
  assert.equal(removed.invalidated, true)
  assert.equal(removed.activity, undefined)
})

test('calendar China civil dates, month grid, shifting, and filtering are timezone-independent', () => {
  // 2026-09-07T16:30:00Z is 2026-09-08 00:30 in Asia/Shanghai
  const today = pocketShanghaiToday(Date.parse('2026-09-07T16:30:00Z'))
  assert.deepEqual({ y: today.year, m: today.month, d: today.day }, { y: 2026, m: 9, d: 8 })

  const nextMonth = pocketShiftMonth(2026, 9, 1, today)
  assert.deepEqual({ y: nextMonth.year, m: nextMonth.month, d: nextMonth.day }, { y: 2026, m: 10, d: 1 })
  const backToCurrent = pocketShiftMonth(2026, 10, -1, today)
  assert.deepEqual({ y: backToCurrent.year, m: backToCurrent.month, d: backToCurrent.day }, { y: 2026, m: 9, d: 8 })

  // 2026-09-01 is Tuesday -> 1 leading padding cell (Monday=0), 30 days
  const grid = pocketMonthGrid(2026, 9)
  assert.equal(grid[0], 0)
  assert.equal(grid[1], 1)
  assert.equal(grid[grid.length - 1], 30)
  assert.equal(grid.length, 31)

  const items = [
    { id: 1, name: '早活动', startTime: '2026-09-08 09:00:00' },
    { id: 2, name: '晚活动', startTime: '2026-09-15 19:00:00' }
  ]
  const marked = pocketMarkedDays(items, 2026, 9)
  assert.deepEqual(Array.from(marked).sort((a, b) => a - b), [8, 15])
  assert.deepEqual(pocketActivitiesOnDay(items, 2026, 9, 8).map(i => i.id), [1])
  assert.deepEqual(pocketActivitiesOnDay(items, 2026, 9, 0).map(i => i.id), [1, 2])
})

test('credit recognition overview, category tree filter, history, detail, and delete match iOS protocol', async () => {
  const overview = pocketParseCreditOverview(
    JSON.stringify({ code: '0', data: { creditName: '素拓学分', laborCreditName: '劳动学分', laborNameShort: '劳动', realname: '张三', username: '2026001' } }),
    JSON.stringify({ code: '0', data: { list: [{ short: 'labor', status: 1 }, { short: 'young_marx', status: 1 }] } })
  )
  assert.deepEqual(pocketCreditTabs(overview).map(t => [t.code, t.title]), [[0, '二课类'], [1, '劳动类'], [3, '青马类']])
  assert.equal(pocketCreditLabel(overview, 0), '素拓学分')
  assert.equal(pocketCreditLabel(overview, 1), '劳动学分')
  assert.equal(pocketCreditLabel(overview, 2), '双创实践学分')

  const categories = pocketParseCreditCategories(JSON.stringify({
    code: '0',
    data: {
      list: [
        { id: 1, name: '竞赛成果类', formList: [{ id: 101, name: '学科竞赛获奖', title: '国家级/省级' }] },
        { id: 2, name: '技能培训类', children: [{ id: 21, name: '学生工作', formList: [{ id: 102, name: '团学履历' }] }] }
      ]
    }
  }))
  assert.equal(categories.length, 2)
  assert.equal(filterPocketCreditCategories(categories, '团学').length, 1)
  assert.equal(filterPocketCreditCategories(categories, '团学')[0].children[0].forms[0].id, 102)
  assert.equal(filterPocketCreditCategories(categories, '不存在').length, 0)

  const recPage = pocketParseCreditRecords(JSON.stringify({
    code: '0',
    data: {
      pageInfo: { count: 1, page: 1, total: 1 },
      list: [{
        id: 5001, formId: 101, name: '省赛一等奖', categoryName: '竞赛成果类', formName: '学科竞赛获奖',
        puType: 0, createdAt: '2026-11-01 10:00:00', auditor: '张老师', deleteReason: '缺少盖章',
        credit: '5', semName: '2026-2027第一学期', limitStr: '每学期限一次'
      }]
    }
  }))
  assert.equal(recPage.items[0].belongPath, '竞赛成果类-学科竞赛获奖')
  assert.equal(recPage.items[0].rejectReason, '缺少盖章')
  assert.equal(mergePocketCreditRecords(recPage.items, recPage.items).length, 1)

  const detail = pocketParseCreditRecordDetail(JSON.stringify({
    code: '0',
    data: {
      id: 5001, formId: 101, status: -1, name: '省赛一等奖', categoryName: '竞赛成果类', formName: '学科竞赛获奖',
      createdAt: '2026-11-01 10:00:00', semName: '2026-2027第一学期',
      formOpt: [
        { id: 1, type: 3, name: '获奖等级', value: '省级一等奖', credit: '5', attachInfo: [{ id: 9, name: '证书.pdf' }] },
        { id: 2, type: 6, name: '获奖日期', value: '', timeRange: [Date.parse('2026-10-15T00:00:00+08:00') / 1000] }
      ],
      auditList: [{ stepName: '初审', auditorName: '张老师', statusName: '已驳回', reason: '缺少盖章' }]
    }
  }))
  assert.equal(detail.statusLabel, '已驳回')
  assert.equal(detail.fields[0].valueText, '省级一等奖（5）')
  assert.equal(detail.fields[0].attachments[0].name, '证书.pdf')
  assert.equal(detail.fields[1].valueText, '2026-10-15')
  assert.equal(detail.auditSteps[0].reason, '缺少盖章')

  const { client, wire } = await authenticated(
    accepted({ creditName: '素拓学分', realname: '张三' }),
    accepted({ list: [{ short: 'labor', status: 1 }] }),
    accepted({ list: [{ id: 1, name: '竞赛', formList: [{ id: 101, name: '省赛' }] }] }),
    accepted({ pageInfo: { count: 1, page: 1, total: 1 }, list: [{ id: 5001, formId: 101, name: '省赛一等奖' }] }),
    accepted({ id: 5001, formId: 101, status: 0, name: '省赛一等奖' }),
    accepted({})
  )
  assert.equal((await client.creditOverview()).hasLabor, true)
  assert.equal((await client.creditCategories(1)).length, 1)
  assert.equal((await client.creditRecords(1, 1)).items[0].id, 5001)
  assert.equal((await client.creditRecordDetail(5001, 101)).name, '省赛一等奖')
  await client.deleteCreditRecord(5001)
  assert.equal(wire.seen[0].url, 'https://apis.pocketuni.net/uc/user/infocurr')
  assert.equal(wire.seen[2].url, 'https://apis.pocketuni.net/apis/apply/list?puType=1')
  assert.equal(wire.seen[5].url, 'https://apis.pocketuni.net/apis/apply/del')
  wire.exhausted()
})
