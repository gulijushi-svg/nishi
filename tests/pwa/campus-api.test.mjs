import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createAppServer } from '../../pwa/server/index.mjs'
import { PddServerClient } from '../../pwa/server/pdd.mjs'

const BEIJING_NOON_UTC = Date.parse('2026-12-31T04:00:00Z') // 2026-12-31 12:00 Asia/Shanghai
const CROSS_YEAR_UTC = Date.parse('2026-12-31T16:30:00Z') // 2027-01-01 00:30 Asia/Shanghai
const DAY_MS = 86_400_000

function jsonRes(body, { status = 200, headers = {} } = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  const hdr = new Headers()
  const setCookies = []
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === 'set-cookie') {
      if (Array.isArray(value)) setCookies.push(...value)
      else setCookies.push(value)
    } else {
      hdr.set(key, value)
    }
  }
  return {
    ok: status >= 200 && status < 300,
    status,
    url: '',
    headers: {
      get: key => hdr.get(key),
      getSetCookie: () => setCookies,
    },
    text: async () => text,
    json: async () => JSON.parse(text),
  }
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function zfCourse({ name, day, periods, weeks = '17周', place = '', teacher = '' }) {
  return { kcmc: name, xqj: String(day), jcs: periods, zcd: weeks, cdmc: place, xm: teacher }
}

function xxtNotice({ id, title, content, time = '2026-12-30 10:00', attachment = [] }) {
  return {
    idCode: id,
    title,
    content,
    completeTime: time,
    attachment: JSON.stringify(attachment),
  }
}

function createCampusMock() {
  const state = {
    calls: [],
    student: { XH_ID: '20240001', XM: '隐私同学' },
    scheduleCourses: [],
    scheduleMode: 'ok', // ok | fail | hang
    noticesList: [],
    noticesMode: 'ok', // ok | fail | hang
    hangResolvers: [],
    setCookieOnRead: false,
    // Xuexitong login sequence (only used for cookie identity)
    xxtLoginSeq: 0,
    // Taobao / Cainiao
    taobaoCheckAliveCalls: 0,
    cainiaoMode: 'ok', // ok | empty | invalid | fail
    cainiaoSeq: 0,
    // PDD
    pddLoginSeq: 0,
    pddIdentityMode: 'ok', // ok | empty | expired | fail | need-login
    pddIdentitySeq: 0,
  }

  const fetchImpl = async (url, init = {}) => {
    const u = String(url)
    const method = (init.method || 'GET').toUpperCase()
    const body = typeof init.body === 'string' ? init.body : ''
    state.calls.push({ url: u, method, body })

    // ---- Teaching ----
    if (u.includes('login_slogin.html') && method === 'GET') {
      return jsonRes(
        '<form><input name="csrftoken" value="tok1"><input name="mmsfjm" value="0"></form>',
        { headers: { 'set-cookie': 'JSESSIONID=J-teaching; Path=/jwglxt' } },
      )
    }
    if (u.includes('login_slogin.html') && method === 'POST') {
      return jsonRes('', { status: 302, headers: { location: '/jwglxt/xtgl/index_initMenu.html' } })
    }
    if (u.includes('index_initMenu.html')) {
      return jsonRes('<html><title>教务系统</title></html>')
    }
    if (u.includes('xskbcx_cxXskbcxIndex.html')) {
      return jsonRes('<select id="xnm"><option value="2026" selected>2026</option></select><select id="xqm"><option value="3" selected>1</option></select>')
    }
    if (u.includes('xskbcx_cxXsgrkb.html') || u.includes('xskbcx_cxXsKb.html')) {
      if (state.scheduleMode === 'hang') {
        const gate = deferred()
        state.hangResolvers.push({ kind: 'schedule', ...gate })
        return gate.promise
      }
      if (state.scheduleMode === 'fail') return jsonRes('schedule upstream down', { status: 500 })
      return jsonRes(
        { xsxx: state.student, kbList: state.scheduleCourses },
        { headers: state.setCookieOnRead ? { 'set-cookie': 'JSESSIONID=SHOULD_NOT_REACH_SESSION; Path=/jwglxt' } : {} },
      )
    }

    // ---- Xuexitong ----
    if (u.includes('passport2.chaoxing.com/fanyalogin')) {
      state.xxtLoginSeq += 1
      return jsonRes({ status: true }, {
        headers: { 'set-cookie': `UID=XXT_${state.xxtLoginSeq}; Domain=.chaoxing.com; Path=/` },
      })
    }
    if (u.includes('notice.chaoxing.com/pc/notice/getNoticeList')) {
      if (state.noticesMode === 'hang') {
        const gate = deferred()
        state.hangResolvers.push({ kind: 'notices', ...gate })
        return gate.promise
      }
      if (state.noticesMode === 'fail') return jsonRes('notices upstream down', { status: 500 })
      return jsonRes(
        { status: true, notices: { lastPage: true, list: state.noticesList } },
        { headers: state.setCookieOnRead ? { 'set-cookie': 'UID=SHOULD_NOT_REACH_SESSION; Domain=.chaoxing.com; Path=/' } : {} },
      )
    }

    // ---- Taobao / Cainiao ----
    if (u.includes('mtop.cainiao.pickup.search.getTimeStamp')) {
      state.taobaoCheckAliveCalls += 1
      return jsonRes({ ret: ['SUCCESS::调用成功'], data: {} })
    }
    if (u.includes('mtop.cainiao.nbpickup.identitycode.get')) {
      if (state.cainiaoMode === 'expired') {
        return jsonRes({ ret: ['SESSION_EXPIRED::Session过期'], data: {} })
      }
      if (state.cainiaoMode === 'need-login') {
        return jsonRes({
          ret: ['SUCCESS::调用成功'],
          data: {
            needLogin: true,
            model: { token: 'RAW_SECRET_CAINIAO', url: 'https://private.example/cainiao' },
          },
        })
      }
      if (state.cainiaoMode === 'fail') {
        return jsonRes({
          ret: ['FAIL_SYS_SERVICE_ERROR::系统繁忙 RAW_SECRET_CAINIAO'],
          data: { model: { token: 'RAW_SECRET_CAINIAO', url: 'https://private.example/cainiao' } },
        })
      }
      if (state.cainiaoMode === 'empty') {
        return jsonRes({
          ret: ['SUCCESS::调用成功'],
          data: { data: { model: { identityCode: '   ', expireTime: '+120', certificated: true } } },
        })
      }
      if (state.cainiaoMode === 'invalid') {
        return jsonRes({
          ret: ['SUCCESS::调用成功'],
          data: { data: { model: { identityCode: 'X', expireTime: '+120', certificated: true } } },
        })
      }
      state.cainiaoSeq += 1
      const seq = String(state.cainiaoSeq).padStart(6, '0')
      return jsonRes({
        ret: ['SUCCESS::调用成功'],
        data: {
          data: {
            model: {
              identityCode: `CAINIAO${seq}`,
              expireTime: '+120',
              certificated: true,
              secretToken: 'cainiao-private-token',
              url: 'https://private.example/cainiao',
              student: { id: 'PRIVATE_CAINIAO_STUDENT' },
            },
          },
        },
      })
    }

    // ---- PDD ----
    if (u.includes('query_qr_code')) {
      const next = state.pddLoginSeq + 1
      return jsonRes({
        secret_key: `pdd_secret_${next}`,
        data: `https://mobile.yangkeduo.com/down_scan.html?secret_key=pdd_secret_${next}`,
      })
    }
    if (u.includes('check_qr_code')) {
      return jsonRes({ error_code: 0, ticket: 'pdd_ticket_abc' })
    }
    if (u.includes('auth/ticket')) {
      state.pddLoginSeq += 1
      const n = state.pddLoginSeq
      return jsonRes({ error_code: 0 }, {
        headers: {
          'set-cookie': [
            `PDDAccessToken=pdd_tok_${n}; Path=/; HttpOnly`,
            `pdd_user_id=555${n}; Path=/`,
            `pdd_user_uin=uin_${n}; Path=/`,
          ],
        },
      })
    }
    if (u.includes('generate_identification_code')) {
      if (state.pddIdentityMode === 'need-login') {
        return jsonRes({ error_code: 40001, error_msg: 'not logged in' })
      }
      if (state.pddIdentityMode === 'fail') {
        return jsonRes({
          error_code: 50001,
          error_msg: 'https://private.example/raw?token=PDD_RAW_SECRET 13800138000',
        })
      }
      if (state.pddIdentityMode === 'empty') {
        return jsonRes({ error_code: 0, result: { identification_code: '   ', expire_mills: 600000 } })
      }
      if (state.pddIdentityMode === 'expired') {
        return jsonRes({ error_code: 0, result: { identification_code: 'PDDEXPIRED1', expire_mills: 1 } })
      }
      state.pddIdentitySeq += 1
      const seq = String(state.pddIdentitySeq).padStart(6, '0')
      return jsonRes({
        error_code: 0,
        result: {
          identification_code: `PDD${seq}`,
          expire_mills: 600000,
          secret_token: 'pdd-private-token',
          url: 'https://private.example/pdd',
          student: { id: 'PRIVATE_PDD_STUDENT' },
        },
      })
    }

    throw new Error(`Unexpected upstream call in campus test: ${method} ${u}`)
  }

  return { fetchImpl, state }
}

async function withCampusServer(fn, { todayTimeoutMs, useDataDir = false } = {}) {
  const mock = createCampusMock()
  const pddClient = new PddServerClient(mock.fetchImpl, {
    anti: { generate: async () => 'mock-anti-content' },
    pageDelayMs: 0,
    sourceDelayMs: 0,
    minGapMs: 0,
  })
  const dataDir = useDataDir ? fs.mkdtempSync(path.join(os.tmpdir(), 'nishi-campus-api-')) : null
  const server = createAppServer({
    fetchImpl: mock.fetchImpl,
    pddClient,
    dataDir,
    ...(todayTimeoutMs ? { todayTimeoutMs } : {}),
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  let cookie = ''

  const call = async (pathName, body, method) => {
    const httpMethod = method || (body === undefined ? 'GET' : 'POST')
    const hasBody = body !== undefined || httpMethod === 'POST'
    const res = await fetch(base + pathName, {
      method: httpMethod,
      headers: {
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : hasBody ? '{}' : undefined,
    })
    const setCookie = res.headers.get('set-cookie')
    if (setCookie) cookie = setCookie.split(';')[0]
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* non-JSON response */ }
    return {
      status: res.status,
      json,
      text,
      headers: res.headers,
      cacheControl: res.headers.get('cache-control'),
    }
  }

  try {
    return await fn({ server, call, state: mock.state, pddClient, dataDir })
  } finally {
    await new Promise(resolve => server.close(resolve))
    server.store.flush()
    if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

async function loginTeaching(call, account = '20249999') {
  const res = await call('/api/teaching/login', { account, password: 'pw' })
  assert.equal(res.status, 200, 'teaching login should succeed')
  assert.equal(res.json.accounts.teaching.connected, true)
}

async function loginXuexitong(call, account = '13800138000') {
  const res = await call('/api/xuexitong/login', { account, password: 'pw' })
  assert.equal(res.status, 200, 'xuexitong login should succeed')
  assert.equal(res.json.accounts.xuexitong.connected, true)
}

async function loginTaobao(call, tag = 'CAMPUS') {
  const res = await call('/api/pickup/taobao/cookie', {
    cookie: `cookie2=${tag}_C2; unb=${tag}; _m_h5_tk=tok_${tag}_1700000000000; _m_h5_tk_enc=enc_${tag}`,
  })
  assert.equal(res.status, 200, 'taobao cookie import should succeed')
  assert.equal(res.json.accounts.pickup.taobao.connected, true)
}

async function loginPdd(call) {
  const start = await call('/api/pickup/pdd/qr/start', {})
  assert.equal(start.status, 200)
  const poll = await call('/api/pickup/pdd/qr/poll', {})
  assert.equal(poll.status, 200)
  assert.equal(poll.json.status, 'connected')
}

function snapshotSession(server) {
  const entries = [...server.store.sessions.values()]
  assert.equal(entries.length, 1, 'exactly one session expected')
  const entry = entries[0]
  return {
    keys: Object.keys(entry).sort(),
    teaching: entry.teaching,
    xuexitong: entry.xuexitong,
    teachingAccount: entry.teaching?.account,
    student: JSON.stringify(entry.teaching?.student ?? null),
    teachingCookies: JSON.stringify(entry.teaching?.jar?.cookies ?? []),
    xxtCookies: JSON.stringify(entry.xuexitong?.jar?.cookies ?? []),
    taobaoCred: entry.pickup?.taobao?.cred ?? null,
    pddCred: entry.pickup?.pdd?.cred ?? null,
  }
}

function assertSessionUnchanged(server, snapshot) {
  const entries = [...server.store.sessions.values()]
  assert.equal(entries.length, 1, 'read routes must not create extra sessions')
  const entry = entries[0]
  assert.deepEqual(Object.keys(entry).sort(), snapshot.keys)
  assert.equal(entry.teaching, snapshot.teaching)
  assert.equal(entry.xuexitong, snapshot.xuexitong)
  assert.equal(entry.teaching?.account, snapshot.teachingAccount)
  assert.equal(JSON.stringify(entry.teaching?.student ?? null), snapshot.student)
  assert.equal(JSON.stringify(entry.teaching?.jar?.cookies ?? []), snapshot.teachingCookies)
  assert.equal(JSON.stringify(entry.xuexitong?.jar?.cookies ?? []), snapshot.xxtCookies)
  assert.equal(entry.pickup?.taobao?.cred ?? null, snapshot.taobaoCred)
  assert.equal(entry.pickup?.pdd?.cred ?? null, snapshot.pddCred)
}

const TODAY_TOP_KEYS = ['courses', 'date', 'next', 'ok', 'sources', 'tasks', 'week']
const COURSE_KEYS = ['campus', 'dayOfWeek', 'endPeriod', 'name', 'place', 'startPeriod', 'teacher', 'weeks']
const TASK_KEYS = ['courseName', 'deadline', 'key', 'kind', 'notSubmitted', 'reminderCount', 'timeText', 'title']
const FORBIDDEN_KEYS = new Set([
  'raw', 'rawMeta', 'url', 'attachmentUrl', 'attachmentName', 'attachment', 'student',
  'account', 'accounts', 'password', 'cookie', 'cookies', 'token', 'credential', 'credentials',
  'stack', 'content', 'sender',
])

function assertNoForbiddenKeys(value, pathName = '$') {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoForbiddenKeys(item, `${pathName}[${index}]`))
    return
  }
  if (!value || typeof value !== 'object') return
  for (const [key, child] of Object.entries(value)) {
    assert.ok(!FORBIDDEN_KEYS.has(key), `response must not expose ${pathName}.${key}`)
    assertNoForbiddenKeys(child, `${pathName}.${key}`)
  }
}

function assertCourseView(course, label) {
  for (const key of ['name', 'place', 'teacher', 'dayOfWeek', 'startPeriod', 'endPeriod', 'weeks']) {
    assert.ok(key in course, `${label} missing ${key}`)
  }
  for (const key of Object.keys(course)) {
    assert.ok(COURSE_KEYS.includes(key), `${label} leaked unexpected field ${key}`)
  }
  assert.ok(Array.isArray(course.weeks) && course.weeks.every(Number.isInteger), `${label} weeks must be integers`)
}

function assertSafeIdentityError(res, status, label = 'identity error') {
  assert.equal(res.status, status, `${label}: status`)
  assert.equal(res.cacheControl, 'no-store', `${label}: no-store`)
  assert.equal(res.json.ok, false, `${label}: ok:false`)
  assert.equal(typeof res.json.error, 'string', `${label}: error string`)
  assert.ok(res.json.error.length > 0, `${label}: error message required`)
  for (const key of Object.keys(res.json)) {
    assert.ok(['ok', 'error', 'code'].includes(key), `${label}: unexpected error body field ${key}`)
  }
  if (res.json.code !== undefined) assert.match(String(res.json.code), /^[A-Z0-9_]+$/)
  for (const forbidden of ['accounts', 'identity', 'raw', 'url', 'cookie', 'token', 'student']) {
    assert.ok(!res.text.includes(`"${forbidden}"`), `${label}: leaked ${forbidden}`)
  }
}

function walkFiles(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walkFiles(full))
    else out.push(full)
  }
  return out
}

// ---------------------------------------------------------------------------
// GET /api/campus/today
// ---------------------------------------------------------------------------

test('campus today: offline makes zero upstream calls and returns disconnected empty view with no-store', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: BEIJING_NOON_UTC })
  t.after(() => t.mock.timers.reset())

  await withCampusServer(async ({ server, call, state }) => {
    const res = await call('/api/campus/today', undefined, 'GET')
    assert.equal(res.status, 200)
    assert.equal(res.cacheControl, 'no-store')
    assert.deepEqual(res.json, {
      ok: true,
      date: '2026-12-31',
      week: null,
      courses: [],
      next: null,
      tasks: [],
      sources: { teaching: 'disconnected', xuexitong: 'disconnected' },
    })
    assert.equal(state.calls.length, 0, 'offline home must not call any upstream')
    const entry = [...server.store.sessions.values()][0]
    assert.equal(entry.teaching, null)
    assert.equal(entry.xuexitong, null)
    assert.equal('today' in entry, false)
  })
})

test('campus today: Beijing date crosses year boundary and course week/order follow calendar.js defaults', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: CROSS_YEAR_UTC })
  t.after(() => t.mock.timers.reset())

  await withCampusServer(async ({ call, state }) => {
    state.scheduleCourses = [
      zfCourse({ name: '跨年新课', day: 5, periods: '2', weeks: '17周', place: '明理楼 201', teacher: '李老师' }),
      zfCourse({ name: '周四课', day: 4, periods: '1', weeks: '17周' }),
      zfCourse({ name: '过期课', day: 5, periods: '1', weeks: '1-16周' }),
      zfCourse({ name: '周五早课', day: 5, periods: '1', weeks: '17周', place: '明理楼 101', teacher: '张老师' }),
    ]
    await loginTeaching(call)

    const res = await call('/api/campus/today', undefined, 'GET')
    assert.equal(res.status, 200)
    assert.equal(res.cacheControl, 'no-store')
    assert.equal(res.json.ok, true)
    assert.equal(res.json.date, '2027-01-01', 'UTC 16:30 on Dec 31 is already Jan 1 in Beijing')
    assert.equal(res.json.week, 17)
    assert.deepEqual(res.json.courses.map(c => c.name), ['周五早课', '跨年新课'])
    assert.deepEqual(res.json.courses.map(c => c.startPeriod), [1, 2])
    assert.deepEqual(res.json.sources, { teaching: 'ok', xuexitong: 'disconnected' })
    assert.equal(res.json.next.date, '2027-01-01')
    assert.equal(res.json.next.status, 'upcoming')
    assert.equal(res.json.next.course.name, '周五早课')
    // 00:30 Beijing -> 08:10 first period = 460 minutes.
    assert.equal(res.json.next.minutes, 460)
    assertCourseView(res.json.next.course, 'next.course')
  })
})

test('campus today: class start is inclusive, end exclusive; next reports upcoming/active/minutes/null', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T00:00:00Z') }) // 08:00 Beijing
  t.after(() => t.mock.timers.reset())

  await withCampusServer(async ({ call, state }) => {
    state.scheduleCourses = [
      zfCourse({ name: '第五节', day: 4, periods: '5', weeks: '17周' }),
      zfCourse({ name: '第一节', day: 4, periods: '1', weeks: '17周' }),
      zfCourse({ name: '第三节', day: 4, periods: '3', weeks: '17周' }),
    ]
    await loginTeaching(call)

    const at = async utc => {
      t.mock.timers.setTime(Date.parse(utc))
      return call('/api/campus/today', undefined, 'GET')
    }

    const beforeStart = await at('2026-12-31T00:09:00Z') // 08:09 Beijing
    assert.equal(beforeStart.json.next.status, 'upcoming')
    assert.equal(beforeStart.json.next.course.name, '第一节')
    assert.equal(beforeStart.json.next.minutes, 1)

    const atStart = await at('2026-12-31T00:10:00Z') // 08:10 Beijing, start inclusive
    assert.equal(atStart.json.next.status, 'active')
    assert.equal(atStart.json.next.course.name, '第一节')
    assert.equal(atStart.json.next.minutes, 45)

    const atEnd = await at('2026-12-31T00:55:00Z') // 08:55 Beijing, end exclusive
    assert.equal(atEnd.json.next.status, 'upcoming')
    assert.equal(atEnd.json.next.course.name, '第三节')
    assert.equal(atEnd.json.next.minutes, 75)

    const atSecondStart = await at('2026-12-31T02:10:00Z') // 10:10 Beijing
    assert.equal(atSecondStart.json.next.status, 'active')
    assert.equal(atSecondStart.json.next.course.name, '第三节')
    assert.equal(atSecondStart.json.next.minutes, 45)

    const afterSecond = await at('2026-12-31T03:50:00Z') // 11:50 Beijing, period 3 ended, period 5 at 12:20
    assert.equal(afterSecond.json.next.status, 'upcoming')
    assert.equal(afterSecond.json.next.course.name, '第五节')
    assert.equal(afterSecond.json.next.minutes, 30)
    assert.deepEqual(afterSecond.json.courses.map(c => c.name), ['第一节', '第三节', '第五节'])

    // Jump to late evening: the previous session is past its TTL, so log in again.
    t.mock.timers.setTime(Date.parse('2026-12-31T15:00:00Z')) // 23:00 Beijing
    await loginTeaching(call)
    const late = await call('/api/campus/today', undefined, 'GET')
    assert.equal(late.status, 200)
    assert.equal(late.json.date, '2026-12-31')
    assert.equal(late.json.next, null, 'after the last class and with no later week-17 classes, next is null')
    assert.deepEqual(late.json.courses.map(c => c.name), ['第一节', '第三节', '第五节'], 'courses still lists today actual courses')
  })
})

test('campus today: strict display-field whitelist drops raw objects, URLs, student/account/credentials', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: BEIJING_NOON_UTC })
  t.after(() => t.mock.timers.reset())

  await withCampusServer(async ({ call, state }) => {
    state.student = { XH_ID: '20240001', XM: '隐私同学', department: 'PRIVATE_DEPARTMENT' }
    state.scheduleCourses = [
      {
        ...zfCourse({ name: '操作系统', day: 4, periods: '7', weeks: '17周', place: '明科楼 301', teacher: '张老师' }),
        rawSecret: 'PRIVATE_RAW_MARKER',
        url: 'https://private.example/course',
      },
      {
        ...zfCourse({ name: '数据结构', day: 4, periods: '5', weeks: '17周', place: '明理楼 201', teacher: '李老师' }),
        rawSecret: 'PRIVATE_RAW_MARKER',
        url: 'https://private.example/course-2',
      },
    ]
    state.noticesList = [
      xxtNotice({
        id: 'n1',
        title: '作业发布提醒',
        content: '课程名称：数据结构\n作业名称：二叉树实验\n截止时间：2026-10-30 23:59',
        time: '2026-10-25 10:00',
        attachment: [{
          att_web: {
            title: '二叉树实验',
            url: 'https://mooc.chaoxing.com/work?taskrefId=abc123&token=SECRET_URL_TOKEN',
            examOrWork: 'work',
          },
        }],
      }),
      xxtNotice({
        id: 'n2',
        title: '作业催交通知',
        content: '课程名称：数据结构\n你的作业仍未提交！',
        time: '2026-10-29 10:00',
        attachment: [{
          att_web: {
            title: '二叉树实验',
            url: 'https://mooc.chaoxing.com/work?taskrefId=abc123',
            examOrWork: 'work',
          },
        }],
      }),
      xxtNotice({
        id: 'n3',
        title: '普通通知',
        content: '内部原文 PRIVATE_CONTENT_MARKER 不应出现在首页',
        time: '2026-10-30 08:00',
      }),
    ]
    await loginTeaching(call, '20249999')
    await loginXuexitong(call, '13800138000')

    const res = await call('/api/campus/today', undefined, 'GET')
    assert.equal(res.status, 200)
    assert.equal(res.cacheControl, 'no-store')
    assert.deepEqual(Object.keys(res.json).sort(), TODAY_TOP_KEYS)
    assertNoForbiddenKeys(res.json)
    assert.equal(res.json.date, '2026-12-31')
    assert.equal(res.json.week, 17)
    assert.deepEqual(res.json.sources, { teaching: 'ok', xuexitong: 'ok' })
    assert.deepEqual(res.json.courses.map(c => c.name), ['数据结构', '操作系统'])
    for (const course of res.json.courses) assertCourseView(course, 'courses[]')
    assert.equal(res.json.next.status, 'upcoming')
    assert.equal(res.json.next.course.name, '数据结构')
    assert.equal(res.json.next.minutes, 20)
    assertCourseView(res.json.next.course, 'next.course')

    assert.equal(res.json.tasks.length, 1)
    const task = res.json.tasks[0]
    assert.equal(task.kind, '作业')
    assert.equal(task.courseName, '数据结构')
    assert.equal(task.title, '二叉树实验')
    assert.equal(task.deadline, '2026-10-30 23:59')
    assert.equal(task.notSubmitted, true)
    assert.equal(task.reminderCount, 2)
    assert.ok(task.key.startsWith('work:abc123'))
    for (const key of ['key', 'kind', 'courseName', 'title', 'deadline', 'notSubmitted', 'reminderCount']) {
      assert.ok(key in task, `task missing ${key}`)
    }
    for (const key of Object.keys(task)) assert.ok(TASK_KEYS.includes(key), `task leaked field ${key}`)

    for (const secret of [
      'PRIVATE_RAW_MARKER', 'PRIVATE_CONTENT_MARKER', 'SECRET_URL_TOKEN', 'mooc.chaoxing.com',
      'private.example', 'PRIVATE_DEPARTMENT', '20240001', '隐私同学', '20249999', '13800138000',
      'JSESSIONID', 'UID=XXT', 'pdd_tok', 'PDDAccessToken',
    ]) {
      assert.ok(!res.text.includes(secret), `today response must not leak ${secret}`)
    }
  })
})

test('campus today: one failing source still returns HTTP 200 with the other source and empty failed data', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: BEIJING_NOON_UTC })
  t.after(() => t.mock.timers.reset())

  await withCampusServer(async ({ call, state }) => {
    state.scheduleCourses = [zfCourse({ name: '数据结构', day: 4, periods: '5', weeks: '17周' })]
    state.noticesList = [xxtNotice({ id: 'n1', title: '作业发布提醒', content: '课程名称：数据结构\n作业名称：二叉树实验\n截止时间：2026-10-30 23:59', attachment: [{ att_web: { title: '二叉树实验', url: 'https://mooc.chaoxing.com/work?taskrefId=abc123', examOrWork: 'work' } }] })]
    await loginTeaching(call)
    await loginXuexitong(call)

    state.scheduleMode = 'fail'
    const teachingDown = await call('/api/campus/today', undefined, 'GET')
    assert.equal(teachingDown.status, 200)
    assert.equal(teachingDown.cacheControl, 'no-store')
    assert.deepEqual(teachingDown.json.sources, { teaching: 'error', xuexitong: 'ok' })
    assert.equal(teachingDown.json.week, null)
    assert.deepEqual(teachingDown.json.courses, [])
    assert.equal(teachingDown.json.next, null)
    assert.equal(teachingDown.json.tasks.length, 1)
    assert.equal(teachingDown.json.tasks[0].title, '二叉树实验')

    state.scheduleMode = 'ok'
    state.noticesMode = 'fail'
    const noticesDown = await call('/api/campus/today', undefined, 'GET')
    assert.equal(noticesDown.status, 200)
    assert.equal(noticesDown.cacheControl, 'no-store')
    assert.deepEqual(noticesDown.json.sources, { teaching: 'ok', xuexitong: 'error' })
    assert.equal(noticesDown.json.week, 17)
    assert.deepEqual(noticesDown.json.courses.map(c => c.name), ['数据结构'])
    assert.equal(noticesDown.json.next.course.name, '数据结构')
    assert.deepEqual(noticesDown.json.tasks, [])

    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.teaching.connected, true, 'source failure must not disconnect teaching')
    assert.equal(boot.json.accounts.xuexitong.connected, true, 'source failure must not disconnect xuexitong')
  })
})

test('campus today: independent finite todayTimeoutMs bounds hanging sources without late session writes', async t => {
  // The fixture has a Thursday class in week 17. Keep the timeout itself on real time.
  t.mock.timers.enable({ apis: ['Date'], now: BEIJING_NOON_UTC })
  t.after(() => t.mock.timers.reset())

  await withCampusServer(async ({ server, call, state }) => {
    state.scheduleCourses = [zfCourse({ name: '数据结构', day: 4, periods: '5', weeks: '17周' })]
    state.noticesList = [xxtNotice({ id: 'n1', title: '作业发布提醒', content: '课程名称：数据结构\n作业名称：二叉树实验\n截止时间：2026-10-30 23:59', attachment: [{ att_web: { title: '二叉树实验', url: 'https://mooc.chaoxing.com/work?taskrefId=abc123', examOrWork: 'work' } }] })]
    await loginTeaching(call)
    await loginXuexitong(call)
    const snapshot = snapshotSession(server)

    // Teaching hangs; xuexitong returns immediately. Total wait must stay near one timeout.
    state.scheduleMode = 'hang'
    const started1 = performance.now()
    const res1 = await call('/api/campus/today', undefined, 'GET')
    const elapsed1 = performance.now() - started1
    assert.equal(res1.status, 200)
    assert.equal(res1.cacheControl, 'no-store')
    assert.ok(elapsed1 < 1200, `hanging teaching should time out promptly, took ${elapsed1}ms`)
    assert.deepEqual(res1.json.sources, { teaching: 'error', xuexitong: 'ok' })
    assert.deepEqual(res1.json.courses, [])
    assert.equal(res1.json.week, null)
    assert.equal(res1.json.tasks.length, 1)
    assert.equal(state.hangResolvers.length, 1, 'one hanging teaching request expected')
    assertSessionUnchanged(server, snapshot)

    // Resolve the abandoned upstream request later: nothing may be written back to the session.
    state.hangResolvers.shift().resolve(jsonRes({
      xsxx: state.student,
      kbList: state.scheduleCourses,
    }))
    await new Promise(resolve => setTimeout(resolve, 30))
    assertSessionUnchanged(server, snapshot)

    // Now teaching returns immediately while xuexitong hangs.
    state.scheduleMode = 'ok'
    state.noticesMode = 'hang'
    const started2 = performance.now()
    const res2 = await call('/api/campus/today', undefined, 'GET')
    const elapsed2 = performance.now() - started2
    assert.equal(res2.status, 200)
    assert.ok(elapsed2 < 1200, `hanging notices should time out promptly, took ${elapsed2}ms`)
    assert.deepEqual(res2.json.sources, { teaching: 'ok', xuexitong: 'error' })
    assert.deepEqual(res2.json.courses.map(c => c.name), ['数据结构'])
    assert.equal(res2.json.week, 17)
    assert.deepEqual(res2.json.tasks, [])
    assert.equal(state.hangResolvers.length, 1, 'one hanging notices request expected')
    assertSessionUnchanged(server, snapshot)

    state.hangResolvers.shift().resolve(jsonRes({ status: true, notices: { lastPage: true, list: [] } }))
    await new Promise(resolve => setTimeout(resolve, 30))
    assertSessionUnchanged(server, snapshot)
  }, { todayTimeoutMs: 150 })
})

test('campus today: short 80ms timeout converts a never-resolving source to error while keeping the other source', async () => {
  await withCampusServer(async ({ server, call, state }) => {
    state.scheduleCourses = [zfCourse({ name: '数据结构', day: 4, periods: '5', weeks: '17周' })]
    state.noticesList = [xxtNotice({ id: 'n1', title: '作业发布提醒', content: '课程名称：数据结构\n作业名称：二叉树实验\n截止时间：2026-10-30 23:59', attachment: [{ att_web: { title: '二叉树实验', url: 'https://mooc.chaoxing.com/work?taskrefId=abc123', examOrWork: 'work' } }] })]
    await loginTeaching(call)
    await loginXuexitong(call)
    const snapshot = snapshotSession(server)

    state.scheduleMode = 'hang' // never resolves within the test lifetime
    const started = performance.now()
    const res = await call('/api/campus/today', undefined, 'GET')
    const elapsed = performance.now() - started
    assert.equal(res.status, 200)
    assert.equal(res.cacheControl, 'no-store')
    assert.ok(elapsed < 600, `80ms timeout should settle promptly, took ${elapsed}ms`)
    assert.deepEqual(res.json.sources, { teaching: 'error', xuexitong: 'ok' })
    assert.equal(res.json.week, null)
    assert.deepEqual(res.json.courses, [])
    assert.equal(res.json.next, null)
    assert.equal(res.json.tasks.length, 1)
    assert.equal(res.json.tasks[0].title, '二叉树实验')
    assertSessionUnchanged(server, snapshot)
  }, { todayTimeoutMs: 80 })
})

test('campus today: immediate sources clear their timeout timers and keep live session jars/cookies untouched', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: BEIJING_NOON_UTC })
  t.after(() => t.mock.timers.reset())

  await withCampusServer(async ({ server, call, state }) => {
    state.scheduleCourses = [zfCourse({ name: '数据结构', day: 4, periods: '5', weeks: '17周' })]
    state.noticesList = [xxtNotice({ id: 'n1', title: '作业发布提醒', content: '课程名称：数据结构\n作业名称：二叉树实验\n截止时间：2026-10-30 23:59', attachment: [{ att_web: { title: '二叉树实验', url: 'https://mooc.chaoxing.com/work?taskrefId=abc123', examOrWork: 'work' } }] })]
    await loginTeaching(call)
    await loginXuexitong(call)
    const snapshot = snapshotSession(server)
    state.setCookieOnRead = true

    const timeoutMs = 4321
    const originalSetTimeout = globalThis.setTimeout
    const originalClearTimeout = globalThis.clearTimeout
    const activeTimeouts = new Set()
    globalThis.setTimeout = (fn, delay, ...args) => {
      const handle = originalSetTimeout(fn, delay, ...args)
      if (delay === timeoutMs) activeTimeouts.add(handle)
      return handle
    }
    globalThis.clearTimeout = handle => {
      activeTimeouts.delete(handle)
      return originalClearTimeout(handle)
    }
    let res
    try {
      res = await call('/api/campus/today', undefined, 'GET')
    } finally {
      globalThis.setTimeout = originalSetTimeout
      globalThis.clearTimeout = originalClearTimeout
    }
    assert.equal(res.status, 200)
    assert.deepEqual(res.json.sources, { teaching: 'ok', xuexitong: 'ok' })
    assert.equal(activeTimeouts.size, 0, 'all today timeout timers must be cleared once sources settle')
    assertSessionUnchanged(server, snapshot)
  }, { todayTimeoutMs: 4321 })
})

// ---------------------------------------------------------------------------
// GET /api/campus/pickup/identity
// ---------------------------------------------------------------------------

test('campus pickup identity: missing/unsupported/duplicate provider -> 400; disconnected -> 401 without upstream calls', async () => {
  await withCampusServer(async ({ call, state }) => {
    for (const query of [
      '',
      '?provider=',
      '?provider=sf',
      '?provider=taobao',
      '?provider=cainiao&provider=pdd',
      '?provider=pdd&provider=pdd',
    ]) {
      const res = await call(`/api/campus/pickup/identity${query}`, undefined, 'GET')
      assertSafeIdentityError(res, 400, `provider validation ${query || '(missing)'}`)
    }
    assert.equal(state.calls.length, 0, 'provider validation must not call any upstream')

    const noCainiao = await call('/api/campus/pickup/identity?provider=cainiao', undefined, 'GET')
    assertSafeIdentityError(noCainiao, 401, 'cainiao unauthenticated')
    const noPdd = await call('/api/campus/pickup/identity?provider=pdd', undefined, 'GET')
    assertSafeIdentityError(noPdd, 401, 'pdd unauthenticated')
    assert.equal(state.calls.length, 0, 'disconnected identity must not call any upstream')

    // Only Taobao is connected: asking for PDD must not fall back to the Taobao session.
    await loginTaobao(call, 'ONLYTB')
    const before = state.calls.length
    const wrongProvider = await call('/api/campus/pickup/identity?provider=pdd', undefined, 'GET')
    assertSafeIdentityError(wrongProvider, 401, 'pdd not connected while taobao is')
    assert.equal(state.calls.length, before, 'unconnected provider must not call upstream')
    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.pickup.taobao.connected, true)
    assert.equal(boot.json.accounts.pickup.pdd.connected, false)
  })
})

test('campus pickup identity: cainiao/pdd fetch fresh codes every time, shape is strict, no-store, no disk writes', async () => {
  await withCampusServer(async ({ server, call, state, dataDir }) => {
    await loginTaobao(call, 'FRESH')
    await loginPdd(call)
    state.cainiaoSeq = 0
    state.pddIdentitySeq = 0

    const c1 = await call('/api/campus/pickup/identity?provider=cainiao', undefined, 'GET')
    const c2 = await call('/api/campus/pickup/identity?provider=cainiao', undefined, 'GET')
    for (const [res, expected] of [[c1, 'CAINIAO000001'], [c2, 'CAINIAO000002']]) {
      assert.equal(res.status, 200)
      assert.equal(res.cacheControl, 'no-store')
      assert.deepEqual(Object.keys(res.json).sort(), ['identity', 'ok'])
      assert.equal(res.json.ok, true)
      assert.deepEqual(Object.keys(res.json.identity).sort(), ['content', 'expireAt', 'kind', 'type'])
      assert.equal(res.json.identity.kind, 'cainiao')
      assert.equal(res.json.identity.type, 'barcode')
      assert.equal(res.json.identity.content, expected)
      assert.ok(Number.isFinite(res.json.identity.expireAt) && res.json.identity.expireAt > Date.now(), 'expireAt must be a future millisecond timestamp')
    }
    assert.notEqual(c1.json.identity.content, c2.json.identity.content, 'identity must not be cached')
    assert.equal(state.calls.filter(c => c.url.includes('identitycode.get')).length, 2, 'cainiao upstream fetched twice')
    assert.ok(!c1.text.includes('cainiao-private-token') && !c1.text.includes('private.example') && !c1.text.includes('PRIVATE_CAINIAO_STUDENT'))

    const p1 = await call('/api/campus/pickup/identity?provider=pdd', undefined, 'GET')
    const p2 = await call('/api/campus/pickup/identity?provider=pdd', undefined, 'GET')
    for (const [res, expected] of [[p1, 'PDD000001'], [p2, 'PDD000002']]) {
      assert.equal(res.status, 200)
      assert.equal(res.cacheControl, 'no-store')
      assert.deepEqual(Object.keys(res.json).sort(), ['identity', 'ok'])
      assert.deepEqual(Object.keys(res.json.identity).sort(), ['content', 'expireAt', 'kind', 'type'])
      assert.equal(res.json.identity.kind, 'pdd')
      assert.equal(res.json.identity.type, 'barcode')
      assert.equal(res.json.identity.content, expected)
      assert.ok(res.json.identity.expireAt > Date.now())
    }
    assert.notEqual(p1.json.identity.content, p2.json.identity.content, 'pdd identity must not be cached')
    assert.equal(state.calls.filter(c => c.url.includes('generate_identification_code')).length, 2, 'pdd upstream fetched twice')
    assert.ok(!p1.text.includes('pdd-private-token') && !p1.text.includes('private.example') && !p1.text.includes('PRIVATE_PDD_STUDENT'))

    // Nothing about the minted codes may be persisted to disk or stored in session state.
    server.store.flush()
    const files = walkFiles(dataDir)
    const codes = ['CAINIAO000001', 'CAINIAO000002', 'PDD000001', 'PDD000002']
    for (const file of files) {
      const raw = fs.readFileSync(file, 'utf8')
      for (const code of codes) assert.ok(!raw.includes(code), `identity code persisted in ${path.basename(file)}`)
    }
    assert.ok(!files.some(file => /identity|cache/i.test(path.basename(file))), 'no identity cache files expected')
    const sessionJson = JSON.stringify([...server.store.sessions.values()])
    for (const code of codes) assert.ok(!sessionJson.includes(code), 'identity code must not be written into session state')
  }, { useDataDir: true })
})

test('campus pickup identity: invalid/expired/mismatched/missing-expireAt/empty -> 502, credential kept, error sanitized', async () => {
  await withCampusServer(async ({ server, call, state, pddClient }) => {
    await loginTaobao(call, 'KEEP')
    await loginPdd(call)
    const before = snapshotSession(server)

    const originalFetchIdentity = pddClient.fetchIdentity
    const future = Date.now() + 60_000
    const badIdentities = [
      ['source mismatch kind', { kind: 'cainiao', type: 'barcode', content: 'WRONG123', expireAt: future }],
      ['source mismatch type', { kind: 'pdd', type: 'qr', content: 'WRONG123', expireAt: future }],
      ['missing expireAt', { kind: 'pdd', type: 'barcode', content: 'WRONG123' }],
      ['expired expireAt', { kind: 'pdd', type: 'barcode', content: 'WRONG123', expireAt: Date.now() - 1000 }],
      ['empty content', { kind: 'pdd', type: 'barcode', content: '   ', expireAt: future }],
      ['non-string content', { kind: 'pdd', type: 'barcode', content: 123456, expireAt: future }],
    ]
    try {
      for (const [label, identity] of badIdentities) {
        pddClient.fetchIdentity = async () => identity
        const res = await call('/api/campus/pickup/identity?provider=pdd', undefined, 'GET')
        assertSafeIdentityError(res, 502, label)
        assert.ok(!res.text.includes('WRONG123'), `${label}: must not echo upstream identity`)
        assertSessionUnchanged(server, before)
      }
    } finally {
      pddClient.fetchIdentity = originalFetchIdentity
    }

    // Real upstream failures after the client layer: empty/invalid codes and errors.
    const upstreamCases = [
      ['cainiao empty code', () => { state.cainiaoMode = 'empty' }, 'provider=cainiao', ['RAW_SECRET_CAINIAO', 'private.example']],
      ['cainiao invalid code', () => { state.cainiaoMode = 'invalid' }, 'provider=cainiao', []],
      ['pdd empty code', () => { state.pddIdentityMode = 'empty' }, 'provider=pdd', []],
      ['pdd expired code', () => { state.pddIdentityMode = 'expired' }, 'provider=pdd', ['PDDEXPIRED1']],
      ['cainiao transient upstream failure', () => { state.cainiaoMode = 'fail' }, 'provider=cainiao', ['RAW_SECRET_CAINIAO', 'FAIL_SYS_SERVICE_ERROR', 'private.example']],
      ['pdd transient upstream failure', () => { state.pddIdentityMode = 'fail' }, 'provider=pdd', ['PDD_RAW_SECRET', 'private.example', '13800138000', '50001']],
    ]
    for (const [label, arrange, query, secrets] of upstreamCases) {
      state.cainiaoMode = 'ok'
      state.pddIdentityMode = 'ok'
      arrange()
      const res = await call(`/api/campus/pickup/identity?${query}`, undefined, 'GET')
      assertSafeIdentityError(res, 502, label)
      for (const secret of secrets) assert.ok(!res.text.includes(secret), `${label}: leaked ${secret}`)
      assertSessionUnchanged(server, before)
    }

    const boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.pickup.taobao.connected, true, 'cainiao failures must keep Taobao session')
    assert.equal(boot.json.accounts.pickup.pdd.connected, true, 'pdd failures must keep PDD session')
    assert.ok([...server.store.sessions.values()][0].pickup.taobao.cred, 'taobao credential retained')
    assert.ok([...server.store.sessions.values()][0].pickup.pdd.cred, 'pdd credential retained')
  })
})

test('campus pickup identity: current-account auth expiry returns 401 and clears only that provider cred; transient failures stay 502', async () => {
  await withCampusServer(async ({ server, call, state }) => {
    await loginTaobao(call, 'EXPIRY_TB')
    await loginPdd(call)
    const initial = snapshotSession(server)
    assert.ok(initial.taobaoCred && initial.pddCred)

    // Ordinary transient failures keep both credentials and stay 502.
    state.cainiaoMode = 'fail'
    const cainiaoTransient = await call('/api/campus/pickup/identity?provider=cainiao', undefined, 'GET')
    assertSafeIdentityError(cainiaoTransient, 502, 'cainiao transient')
    state.cainiaoMode = 'ok'
    state.pddIdentityMode = 'fail'
    const pddTransient = await call('/api/campus/pickup/identity?provider=pdd', undefined, 'GET')
    assertSafeIdentityError(pddTransient, 502, 'pdd transient')
    state.pddIdentityMode = 'ok'
    assertSessionUnchanged(server, initial)

    // PDD NEED_LOGIN on the current credential: 401, only PDD cred cleared, no accounts/upstream text.
    state.pddIdentityMode = 'need-login'
    const pddExpired = await call('/api/campus/pickup/identity?provider=pdd', undefined, 'GET')
    assert.equal(pddExpired.status, 401)
    assert.equal(pddExpired.cacheControl, 'no-store')
    assert.equal(pddExpired.json.ok, false)
    assert.equal(pddExpired.json.code, 'SESSION_EXPIRED')
    assert.deepEqual(Object.keys(pddExpired.json).sort(), ['code', 'error', 'ok'])
    assert.equal('accounts' in pddExpired.json, false, 'identity 401 must not include accounts')
    for (const forbidden of ['not logged in', 'pdd_tok_', '"accounts"', 'cookie', 'token']) {
      assert.ok(!pddExpired.text.includes(forbidden), `PDD expiry must not leak ${forbidden}`)
    }
    let entry = [...server.store.sessions.values()][0]
    assert.equal(entry.pickup.pdd.cred, null, 'PDD expiry clears only PDD credential')
    assert.equal(entry.pickup.taobao.cred, initial.taobaoCred, 'Taobao credential must survive PDD expiry')
    let boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.pickup.pdd.connected, false)
    assert.equal(boot.json.accounts.pickup.taobao.connected, true)

    // Reconnect PDD, then check Cainiao SESSION_EXPIRED message: 401, only Taobao cred cleared.
    await loginPdd(call)
    const pddAfterRelogin = [...server.store.sessions.values()][0].pickup.pdd.cred
    assert.ok(pddAfterRelogin)
    state.cainiaoMode = 'expired'
    const cainiaoExpired = await call('/api/campus/pickup/identity?provider=cainiao', undefined, 'GET')
    assert.equal(cainiaoExpired.status, 401)
    assert.equal(cainiaoExpired.cacheControl, 'no-store')
    assert.equal(cainiaoExpired.json.ok, false)
    assert.equal(cainiaoExpired.json.code, 'SESSION_EXPIRED')
    assert.deepEqual(Object.keys(cainiaoExpired.json).sort(), ['code', 'error', 'ok'])
    assert.equal('accounts' in cainiaoExpired.json, false, 'identity 401 must not include accounts')
    for (const forbidden of ['SESSION_EXPIRED::', 'RAW_SECRET_CAINIAO', 'private.example', '"accounts"', 'cookie2']) {
      assert.ok(!cainiaoExpired.text.includes(forbidden), `Cainiao expiry must not leak ${forbidden}`)
    }
    entry = [...server.store.sessions.values()][0]
    assert.equal(entry.pickup.taobao.cred, null, 'Cainiao expiry clears only Taobao credential')
    assert.equal(entry.pickup.pdd.cred, pddAfterRelogin, 'PDD credential must survive Cainiao expiry')
    boot = await call('/api/bootstrap', undefined, 'GET')
    assert.equal(boot.json.accounts.pickup.taobao.connected, false)
    assert.equal(boot.json.accounts.pickup.pdd.connected, true)

    // Cainiao upstream needLogin flag also maps to 401 and clears only Taobao.
    await loginTaobao(call, 'EXPIRY_TB2')
    state.cainiaoMode = 'need-login'
    const cainiaoNeedLogin = await call('/api/campus/pickup/identity?provider=cainiao', undefined, 'GET')
    assert.equal(cainiaoNeedLogin.status, 401)
    assert.equal(cainiaoNeedLogin.json.code, 'SESSION_EXPIRED')
    assert.ok(!cainiaoNeedLogin.text.includes('needLogin'))
    entry = [...server.store.sessions.values()][0]
    assert.equal(entry.pickup.taobao.cred, null)
    assert.equal(entry.pickup.pdd.cred, pddAfterRelogin)
  })
})

test('campus today: schedule with max week 19 opens week 19 and keeps course weeks whitelist <= 30', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-12T04:00:00Z') }) // 2027-01-12 12:00 Beijing, Tuesday week 19
  t.after(() => t.mock.timers.reset())

  await withCampusServer(async ({ call, state }) => {
    state.scheduleCourses = [
      zfCourse({ name: '第十九周课程', day: 2, periods: '1', weeks: '19周', place: '明理楼 101', teacher: '李老师' }),
      zfCourse({ name: '超长周期课程', day: 2, periods: '3', weeks: '1-35周', place: '明理楼 201', teacher: '王老师' }),
      zfCourse({ name: '第二十周课程', day: 2, periods: '5', weeks: '20周' }),
    ]
    await loginTeaching(call)
    const res = await call('/api/campus/today', undefined, 'GET')
    assert.equal(res.status, 200)
    assert.equal(res.json.date, '2027-01-12')
    assert.equal(res.json.week, 19, 'term length must extend to the highest scheduled week')
    assert.deepEqual(res.json.courses.map(c => c.name), ['第十九周课程', '超长周期课程'])
    assert.deepEqual(res.json.courses.map(c => c.startPeriod), [1, 3])
    for (const course of res.json.courses) {
      assert.ok(course.weeks.length > 0)
      assert.ok(course.weeks.every(w => w >= 1 && w <= 30), 'course weeks must stay in the 1..30 whitelist')
      assertCourseView(course, 'week19 course')
    }
    assert.equal(Math.max(...res.json.courses.flatMap(c => c.weeks)), 30, 'out-of-range weeks are capped at 30')
    assert.deepEqual(res.json.sources, { teaching: 'ok', xuexitong: 'disconnected' })
  })
})

test('campus today: an empty week-18 day still lets next point at a week-19 course', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-05T04:00:00Z') }) // 2027-01-05 12:00 Beijing, Tuesday week 18
  t.after(() => t.mock.timers.reset())

  await withCampusServer(async ({ call, state }) => {
    state.scheduleCourses = [
      zfCourse({ name: '下周课程', day: 3, periods: '1', weeks: '19周', place: '明理楼 101', teacher: '王老师' }),
    ]
    await loginTeaching(call)
    const res = await call('/api/campus/today', undefined, 'GET')
    assert.equal(res.status, 200)
    assert.equal(res.json.date, '2027-01-05')
    assert.equal(res.json.week, 18)
    assert.deepEqual(res.json.courses, [])
    assert.equal(res.json.next.date, '2027-01-13')
    assert.equal(res.json.next.status, 'upcoming')
    assert.equal(res.json.next.course.name, '下周课程')
    assert.equal(res.json.next.minutes, 11290)
    assert.deepEqual(res.json.sources, { teaching: 'ok', xuexitong: 'disconnected' })
  })
})
