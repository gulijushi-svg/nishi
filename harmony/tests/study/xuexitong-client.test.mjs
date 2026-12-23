// 学习通协议层合成单测。所有 HTTP 均为内存 queue（XuexitongWire），不真实联网、无账号。
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { root, useHostKits } from '../integration/host-kits.mjs'
const hooks = useHostKits({})
const {
  XUEXITONG_AES_KEY,
  XUEXITONG_CAPTCHA, XUEXITONG_INVALID_INPUT, XUEXITONG_LOGIN_FAILED, XUEXITONG_NETWORK,
  XUEXITONG_RATE_LIMITED, XUEXITONG_RESPONSE, XUEXITONG_SESSION_EXPIRED, XUEXITONG_SERVICE,
  XuexitongClient, XuexitongCookieJar, XuexitongHttpReply, XuexitongHttpRequest,
  readXuexitongPayload, xuexitongClassify, xuexitongCompressWeeks, xuexitongExtractDeadline,
  xuexitongFailureKind, xuexitongFormEncode, xuexitongHelp, xuexitongParseWeeks, xuexitongParseTime,
  xuexitongSha256Prefix, xuexitongStripHtml
} = await import(new URL('features/study/XuexitongClient.ts', root))
hooks.deregister()

const NOW = 1766000000000 // fixed instant for cookie expiry tests
const UTF8 = new TextEncoder()

class QueueWire {
  constructor(replies) { this.queue = replies.slice(); this.seen = [] }
  async send(request) {
    this.seen.push(request)
    assert.ok(this.queue.length > 0, 'unexpected request ' + request.method + ' ' + request.url())
    const next = this.queue.shift()
    if (typeof next === 'function') return await next(request)
    if (next instanceof Error) throw next
    return next
  }
  exhausted() { assert.equal(this.queue.length, 0) }
}

const fakeCipher = (table = { student: 'ENC_ACCOUNT', 'pw!': 'ENC_PASSWORD' }) => ({
  calls: [],
  async encrypt(text) { this.calls.push(text); if (!Object.prototype.hasOwnProperty.call(table, text)) throw new Error('test cipher has no vector for input'); return table[text] }
})

const ok = (body, cookies = [], finalUrl = '') => new XuexitongHttpReply(200, typeof body === 'string' ? body : JSON.stringify(body), cookies, finalUrl)
const loginOk = (cookies = []) => ok({ status: true, msg2: '登录成功' }, cookies, 'https://passport2.chaoxing.com/fanyalogin')

test('Xuexitong login uses the iOS/Android fanyalogin endpoint, encrypted fields and exact field order', async () => {
  const wire = new QueueWire([loginOk()])
  const cipher = fakeCipher()
  const client = new XuexitongClient(wire, cipher)
  await client.login(' student ', 'pw!')
  assert.equal(wire.seen.length, 1)
  const q = wire.seen[0]
  assert.equal(q.method, 'POST')
  assert.equal(q.origin + q.path, 'https://passport2.chaoxing.com/fanyalogin')
  assert.equal(q.referer, '')
  const params = new URLSearchParams(q.body)
  assert.deepEqual([...params.keys()], ['fid', 'uname', 'password', 'refer', 't', 'forbidotherlogin', 'validate', 'doubleFactorLogin', 'independentId'])
  assert.equal(params.get('fid'), '-1')
  assert.equal(params.get('uname'), 'ENC_ACCOUNT')
  assert.equal(params.get('password'), 'ENC_PASSWORD')
  assert.equal(params.get('refer'), 'https%3A%2F%2Fi.chaoxing.com')
  assert.equal(params.get('t'), 'true')
  assert.equal(params.get('forbidotherlogin'), '0')
  assert.equal(params.get('validate'), '')
  assert.equal(params.get('doubleFactorLogin'), '0')
  assert.equal(params.get('independentId'), '0')
  assert.deepEqual(cipher.calls, ['student', 'pw!'])
  assert.ok(!q.body.includes('pw!') && !q.body.includes('student'))
  wire.exhausted()
})

test('Xuexitong form encoding matches iOS FormEncoding: RFC3986 unreserved only, uppercase hex', () => {
  assert.equal(xuexitongFormEncode([['fid', '-1'], ['refer', 'https%3A%2F%2Fi.chaoxing.com'], ['a', 'x y']]),
    'fid=-1&refer=https%253A%252F%252Fi.chaoxing.com&a=x%20y')
  assert.equal(xuexitongFormEncode([['w', '中文~._-']]), 'w=%E4%B8%AD%E6%96%87~._-')
})

test('Xuexitong login failure / captcha / network / invalid input are distinct classifications and never echo credentials', async () => {
  await assert.rejects(new XuexitongClient(new QueueWire([ok({ status: false, msg2: '密码错误' })]), fakeCipher()).login('student', 'pw!'), e => e.message === XUEXITONG_LOGIN_FAILED)
  await assert.rejects(new XuexitongClient(new QueueWire([ok({ status: false, msg2: '' })]), fakeCipher()).login('student', 'pw!'), e => e.message === XUEXITONG_LOGIN_FAILED)
  await assert.rejects(new XuexitongClient(new QueueWire([ok({ status: false, msg2: '请完成验证码' })]), fakeCipher()).login('student', 'pw!'), e => e.message === XUEXITONG_CAPTCHA)
  await assert.rejects(new XuexitongClient(new QueueWire([ok('<html><body>安全验证</body></html>')]), fakeCipher()).login('student', 'pw!'), e => e.message === XUEXITONG_CAPTCHA)
  await assert.rejects(new XuexitongClient(new QueueWire([new Error('socket hangup student pw!')]), fakeCipher()).login('student', 'pw!'), e => e.message === XUEXITONG_NETWORK)
  await assert.rejects(new XuexitongClient(new QueueWire([]), fakeCipher()).login('', 'pw!'), e => e.message === XUEXITONG_INVALID_INPUT)
  await assert.rejects(new XuexitongClient(new QueueWire([ok('not json')]), fakeCipher()).login('student', 'pw!'), e => e.message === XUEXITONG_RESPONSE)
  const err = await new XuexitongClient(new QueueWire([ok({ status: false, msg2: '密码错误' })]), fakeCipher()).login('student', 'pw!').catch(e => e)
  assert.ok(!err.message.includes('student') && !err.message.includes('pw!'))
  assert.equal(xuexitongFailureKind(XUEXITONG_LOGIN_FAILED), 'credentials')
  assert.equal(xuexitongFailureKind(XUEXITONG_CAPTCHA), 'captcha')
  assert.equal(xuexitongFailureKind(XUEXITONG_SESSION_EXPIRED), 'session-expired')
  assert.equal(xuexitongFailureKind(XUEXITONG_NETWORK), 'network')
  assert.ok(xuexitongHelp(XUEXITONG_CAPTCHA).includes('安全验证'))
})

test('Xuexitong readPayload keeps gateway/maintenance pages as service failures, only real login pages expire session', () => {
  assert.throws(() => readXuexitongPayload('<html>登录</html>', 429, '', '学习通通知'), e => e.message === XUEXITONG_RATE_LIMITED)
  assert.throws(() => readXuexitongPayload('<html>登录</html>', 502, '', '学习通通知'), e => e.message === XUEXITONG_SERVICE)
  assert.throws(() => readXuexitongPayload('<html>维护</html>', 200, '', '学习通通知'), e => e.message === XUEXITONG_RESPONSE)
  assert.throws(() => readXuexitongPayload('{}', 401, '', '学习通课表'), e => e.message === XUEXITONG_SESSION_EXPIRED)
  assert.throws(() => readXuexitongPayload('<html><title>用户登录</title></html>', 200, '', '学习通课表'), e => e.message === XUEXITONG_SESSION_EXPIRED)
  assert.throws(() => readXuexitongPayload('{}', 200, 'https://passport2.chaoxing.com/fanyalogin', '学习通课表'), e => e.message === XUEXITONG_SESSION_EXPIRED)
  const j = readXuexitongPayload('{"status":true,"notices":{"list":[]}}', 200, '', '学习通通知')
  assert.equal(j.status, true)
})

test('XuexitongCookieJar scopes cross-subdomain Domain cookies, host-only cookies, path boundaries and expiry', () => {
  const jar = new XuexitongCookieJar()
  const passport = 'https://passport2.chaoxing.com/fanyalogin'
  jar.absorb([
    'route=abc; Path=/; Domain=.chaoxing.com; Secure; HttpOnly',
    'uid=1; Path=/',
    'scoped=2; Path=/pc/notice; Domain=.chaoxing.com',
    'expired=3; Path=/; Max-Age=0',
    'gone=4; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT'
  ], passport, NOW)
  assert.match(jar.header('https://notice.chaoxing.com/pc/notice/getNoticeList', NOW), /route=abc/)
  assert.match(jar.header('https://kb.chaoxing.com/pc/curriculum/getMyLessons', NOW), /route=abc/)
  assert.doesNotMatch(jar.header('https://notice.chaoxing.com/pc/notice/getNoticeList', NOW), /uid=1/)
  assert.match(jar.header('https://passport2.chaoxing.com/fanyalogin', NOW), /uid=1/)
  assert.match(jar.header('https://notice.chaoxing.com/pc/notice/getNoticeList', NOW), /scoped=2/)
  assert.doesNotMatch(jar.header('https://notice.chaoxing.com/pc/notice2/x', NOW), /scoped=2/)
  assert.doesNotMatch(jar.header('http://notice.chaoxing.com/pc/notice/getNoticeList', NOW), /route=abc/)
  assert.equal(jar.header('https://notice.chaoxing.com/pc/notice/getNoticeList', NOW + 999999999).includes('route=abc'), true)
  assert.equal(jar.header('https://notice.chaoxing.com/pc/notice/getNoticeList', NOW + 999999999).includes('expired='), false)
  jar.absorb(['route=deleteMe; Path=/; Domain=.chaoxing.com'], 'https://notice.chaoxing.com/x', NOW)
  assert.doesNotMatch(jar.header('https://notice.chaoxing.com/pc/notice/getNoticeList', NOW), /route=/)
  const restored = new XuexitongCookieJar(jar.dump(NOW))
  assert.equal(restored.header('https://notice.chaoxing.com/pc/notice/getNoticeList', NOW), jar.header('https://notice.chaoxing.com/pc/notice/getNoticeList', NOW))
  assert.throws(() => new XuexitongCookieJar('not-json'), /XUEXITONG_INVALID_COOKIES/)
})

test('login cookies persist to the following notice request; a second login can reuse the cross-domain jar', async () => {
  const wire = new QueueWire([loginOk(['route=abc; Path=/; Domain=.chaoxing.com; Secure']), ok({ status: true, notices: { list: [], lastPage: true } })])
  const client = new XuexitongClient(wire, fakeCipher())
  await client.login('student', 'pw!')
  await client.fetchNotices(1)
  assert.match(wire.seen[1].cookie, /route=abc/)
  assert.equal(wire.seen[1].origin + wire.seen[1].path, 'https://notice.chaoxing.com/pc/notice/getNoticeList')
  wire.exhausted()
})

test('fetchNotices posts the exact iOS field list, follows lastGetId for two pages, de-duplicates ids and parses fields', async () => {
  const item = (id, title, extra = {}) => ({ idCode: id, title, content: '<p>请完成作业</p>', createrName: '<b>张老师</b>', completeTime: '2026-10-18 10:00', isread: 0, ...extra })
  const page1 = { status: true, notices: { list: [item('N1', '作业通知'), item('N2', '第二')], lastPage: false, lastGetId: 'cursor-1' } }
  const page2 = { status: true, notices: { list: [item('N1', '作业通知'), item('N3', '公告 <br>通知', { isread: 1, content: '<p>课程公告</p>' })], lastPage: true, lastGetId: '' } }
  const wire = new QueueWire([ok(page1), ok(page2)])
  const client = new XuexitongClient(wire, fakeCipher())
  const got = await client.fetchNotices(2)
  assert.equal(wire.seen.length, 2)
  const p = new URLSearchParams(wire.seen[0].body)
  assert.deepEqual([...p.keys()], ['type', 'notice_type', 'lastValue', 'sort', 'folderUUID', 'kw', 'startTime', 'endTime', 'gKw', 'gName', 'year', 'tag', 'fidsCode', 'filterSenderPuids', 'filterTags'])
  assert.equal(p.get('lastValue'), '')
  assert.equal(new URLSearchParams(wire.seen[1].body).get('lastValue'), 'cursor-1')
  assert.equal(wire.seen[0].referer, 'https://notice.chaoxing.com/pc/notice/myNotice')
  assert.deepEqual(got.map(x => x.id), ['N1', 'N2', 'N3'])
  assert.equal(got[0].title, '作业通知')
  assert.equal(got[0].content, '请完成作业')
  assert.equal(got[0].sender, '张老师')
  assert.equal(got[0].timeText, '2026-10-18 10:00')
  assert.equal(got[0].timeMillis, Date.parse('2026-10-18T10:00:00+08:00'))
  assert.equal(got[0].serverUnread, true)
  assert.equal(got[0].category, 'HOMEWORK')
  assert.equal(got[0].deadline, '')
  assert.equal(got[2].serverUnread, false)
  assert.equal(got[2].category, 'ANNOUNCEMENT')
  wire.exhausted()
})

test('fetchNotices handles attachment JSON, deadline/category helpers, hash-fallback id and session errors', async () => {
  const item = { title: '作业：实验报告', content: '截止时间：10月20日 23:59。请提交', createrName: '李老师', completeTime: '2026-10-18 10:00', isread: true,
    attachment: JSON.stringify([{ att_web: { title: '实验报告.docx', url: 'https://example.invalid/a?x=1', examOrWork: 'work' } }]) }
  const wire = new QueueWire([ok({ status: true, notices: { list: [item], lastPage: true } })])
  const got = await new XuexitongClient(wire, fakeCipher()).fetchNotices(1)
  assert.equal(got[0].attachmentName, '实验报告.docx')
  assert.equal(got[0].attachmentKind, 'work')
  assert.equal(got[0].attachmentUrl, 'https://example.invalid/a?x=1')
  assert.equal(got[0].category, 'HOMEWORK')
  assert.equal(got[0].deadline, '10月20日 23:59')
  assert.equal(got[0].serverUnread, false)
  assert.equal(got[0].id.length, 32)
  assert.equal(got[0].id, xuexitongSha256Prefix(got[0].title + '|' + got[0].timeText + '|' + got[0].sender))
  await assert.rejects(new XuexitongClient(new QueueWire([ok({ status: false, msg: '登录已失效' })]), fakeCipher()).fetchNotices(1), e => e.message === XUEXITONG_SESSION_EXPIRED)
  await assert.rejects(new XuexitongClient(new QueueWire([ok({ status: true })]), fakeCipher()).fetchNotices(1), e => e.message === XUEXITONG_RESPONSE)
  assert.equal(xuexitongClassify('签到通知', ''), 'SIGNIN')
  assert.equal(xuexitongClassify('调课公告', ''), 'ANNOUNCEMENT')
  assert.equal(xuexitongClassify('随便', ''), 'OTHER')
  assert.equal(xuexitongExtractDeadline('', '请于 10月20日 前提交'), '10月20日')
  assert.equal(xuexitongStripHtml('<p>a &amp; b</p><br>c'), 'a & b\n\nc')
  assert.deepEqual(xuexitongParseWeeks('1-3,5，7;9'), [1, 2, 3, 5, 7, 9])
  assert.equal(xuexitongCompressWeeks([1, 2, 3, 5, 8, 9]), '1-3,5,8-9')
  assert.equal(xuexitongParseTime('2026-10-18 10:00'), Date.parse('2026-10-18T10:00:00+08:00'))
})

test('fetchSchedule parses curriculum, section times, lesson fallbacks and sends only week when requested', async () => {
  const body = { result: 1, data: {
    curriculum: { schoolYear: '2026-2027', semester: '第1学期', userName: '张三', class_name: '软件1班', firstWeekDate: 0, firstWeekDateReal: 1760000000000,
      realCurrentWeek: 0, currentWeek: 2, maxWeek: 3, lessonTimeConfigArray: ['08:00-08:45', 'bad', '08:50-09:35'] },
    lessonArray: [
      { lessonId: 'L1', name: '高等数学', location: 'A101', teacherName: '李老师', dayOfWeek: 3, beginNumber: 1, length: 2, weeks: '1-3,5' },
      { name: '', courseName: '', dayOfWeek: 1, beginNumber: 1, length: 1, weeks: '' },
      { id: 'L2', courseName: '大学英语', location: 'B2', teacherName: '王', dayOfWeek: 9, beginNumber: 0, length: 0, weeks: '' }
    ]
  } }
  const wire = new QueueWire([ok(body)])
  const t = await new XuexitongClient(wire, fakeCipher()).fetchSchedule(2)
  assert.equal(wire.seen[0].body, 'week=2')
  assert.equal(wire.seen[0].referer, 'https://kb.chaoxing.com/pc/curriculum/index')
  assert.equal(t.className, '软件1班'); assert.equal(t.schoolYear, '2026-2027'); assert.equal(t.userName, '张三')
  assert.equal(t.firstWeekDate, 1760000000000); assert.equal(t.currentWeek, 2); assert.equal(t.maxWeek, 3)
  assert.deepEqual(t.sectionTimes.map(x => [x.period, x.startHour, x.startMinute, x.endHour, x.endMinute]), [[1, 8, 0, 8, 45], [3, 8, 50, 9, 35]])
  assert.equal(t.lessons.length, 2)
  assert.deepEqual(t.lessons[0].weeks, [1, 2, 3, 5]); assert.equal(t.lessons[0].lessonId, 'L1'); assert.equal(t.lessons[0].dayOfWeek, 3)
  assert.equal(t.lessons[1].name, '大学英语'); assert.equal(t.lessons[1].lessonId, 'L2'); assert.equal(t.lessons[1].dayOfWeek, 1)
  assert.equal(t.lessons[1].beginNumber, 1); assert.equal(t.lessons[1].length, 1); assert.deepEqual(t.lessons[1].weeks, [2])
  await assert.rejects(new XuexitongClient(new QueueWire([ok({ result: 0, msg: '登录无效' })]), fakeCipher()).fetchSchedule(), e => e.message === XUEXITONG_SESSION_EXPIRED)
  await assert.rejects(new XuexitongClient(new QueueWire([ok({ result: 1, data: { curriculum: {} } })]), fakeCipher()).fetchSchedule(), e => e.message === XUEXITONG_RESPONSE)
})

test('native adaptor uses the standard AES-128-CBC settings and only the classified Protocol client', () => {
  const native = readFileSync(new URL('../../entry/src/main/ets/features/study/XuexitongNative.ets', import.meta.url), 'utf8')
  assert.match(native, /createSymKeyGenerator\('AES128'\)/)
  assert.match(native, /createCipher\('AES128\|CBC\|PKCS7'\)/)
  assert.match(native, /algName: 'IvParamsSpec'/)
  assert.match(native, /autoRedirect: true/)
  assert.match(native, /XUEXITONG_USER_AGENT/)
  assert.doesNotMatch(native, /console\.|hilog|print/)
  assert.equal(new TextEncoder().encode(XUEXITONG_AES_KEY).length, 16)
})

test('fetchFullSchedule walks weeks with the initial current-week response reused and merges by lesson identity', async () => {
  const cur = { curriculum: { schoolYear: '2026-2027', semester: '1', userName: '张三', className: '一班', firstWeekDate: 1, currentWeek: 1, maxWeek: 3 },
    lessonArray: [{ lessonId: 'L1', name: '数学', location: 'A', teacherName: 'T', dayOfWeek: 1, beginNumber: 1, length: 2, weeks: '1' }] }
  const w2 = { ...cur, lessonArray: [
    { lessonId: 'L1', name: '数学', location: 'A', teacherName: 'T', dayOfWeek: 1, beginNumber: 1, length: 2, weeks: '2' },
    { lessonId: 'L2', name: '英语', location: 'B', teacherName: 'U', dayOfWeek: 2, beginNumber: 3, length: 1, weeks: '2' }
  ] }
  const w3 = { ...cur, lessonArray: [] }
  const wire = new QueueWire([ok({ result: 1, data: cur }), ok({ result: 1, data: w2 }), ok({ result: 1, data: w3 })])
  const full = await new XuexitongClient(wire, fakeCipher()).fetchFullSchedule()
  assert.equal(wire.seen.length, 3) // initial + week2 + week3 (week1 reused initial)
  assert.equal(wire.seen[1].body, 'week=2'); assert.equal(wire.seen[2].body, 'week=3')
  assert.equal(full.maxWeek, 3); assert.equal(full.currentWeek, 1)
  assert.equal(full.blocks.length, 2)
  const math = full.blocks.find(b => b.name === '数学')
  assert.deepEqual(math.weeks, [1, 2]); assert.equal(math.weeksText, '1-2'); assert.equal(math.endPeriod, 2)
  assert.equal(full.blocks.find(b => b.name === '英语').weeksText, '2')
  wire.exhausted()
})
