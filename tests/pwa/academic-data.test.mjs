import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { createAppServer } from '../../pwa/server/index.mjs'
import { defaultTermStart } from '../../pwa/calendar.js'
import { BACKUP, emptyState, readStoredState, restore, teachingScheduleUpdate } from '../../pwa/data.js'
import { normalizeAcademicVault } from '../../pwa/academicState.js'

// Independent fixtures for repository-level academic data regression tests.
// All upstream responses are in-process fakes; no real network or credentials.
const EXAM_TEST_MARKER = crypto.randomUUID()
const GRADE_TEST_MARKER = crypto.randomUUID()
const SCHEDULE_TODAY_TEST_MARKER = crypto.randomUUID()
const SCHEDULE_ROUTE_TEST_MARKER = crypto.randomUUID()
const LOGIN_SCHEDULE_TEST_MARKER = crypto.randomUUID()
const CLASSROOM_TEST_MARKER = crypto.randomUUID()
const EXAM_OUTER_TEST_MARKER = crypto.randomUUID()
const EXAM_INNER_TEST_MARKER = crypto.randomUUID()
const EXAM_PARTIAL_TEST_MARKER = crypto.randomUUID()
const CURRENT_TERM_TEST_MARKER = crypto.randomUUID()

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

function createAcademicMock() {
  const state = {
    calls: [],
    // Optional per-term school timetable resolver for current-term failure tests.
    scheduleResponder: null,
    schedulePayload: {
      xsxx: { XH_ID: '20261234', XM: '林同学' },
      kbList: [{
        kcmc: '编译原理',
        xqj: '2',
        jcs: '3-4',
        zcd: '1-17周',
        cdmc: '博学楼 B-305',
        xm: '周老师',
      }],
    },
    gradesPayload: {
      items: [{ kcmc: '线性代数', cj: '91', xf: '3.5', jd: '4.1' }],
    },
    examsPayload: {
      items: [{
        kcmc: '离散数学',
        kssj: '2027-01-06 09:00-11:00',
        cdmc: '博学楼 B-305',
        cdxqmc: '西校区',
        zwh: '27',
        ksmc: '结课考试',
      }],
    },
    classroomPayload: {
      items: [{
        cd_id: 'room-1',
        cdbh: 'B305',
        cdmc: '博学楼 B-305',
        lh: 'BX',
        jxlmc: '博学楼',
        xqh_id: '2',
        xqmc: '东校区',
        cdlbmc: '多媒体教室',
        zws: 96,
        lch: '3',
      }],
    },
    metaXqjcPayload: {
      lhList: [
        { JXLDM: 'BX', JXLMC: '博学楼', XQH_ID: '2' },
        { JXLDM: 'MD', JXLMC: '明德楼', XQH_ID: '2' },
      ],
    },
    metaQtlbPayload: {
      DQZC: 17,
      DQXQ: 4,
      nxqzcList: Array.from({ length: 18 }, (_, index) => index + 1),
    },
  }

  const fetchImpl = async (url, init = {}) => {
    const u = String(url)
    const method = (init.method || 'GET').toUpperCase()
    const body = typeof init.body === 'string' ? init.body : ''
    state.calls.push({ url: u, method, body })

    if (u.includes('login_slogin.html') && method === 'GET') {
      return jsonRes(
        '<form><input name="csrftoken" value="csrf-academic"><input name="mmsfjm" value="0"></form>',
        { headers: { 'set-cookie': 'JSESSIONID=ACADEMIC_SESSION; Path=/jwglxt' } },
      )
    }
    if (u.includes('login_slogin.html') && method === 'POST') {
      return jsonRes('', { status: 302, headers: { location: '/jwglxt/xtgl/index_initMenu.html' } })
    }
    if (u.includes('index_initMenu.html')) return jsonRes('<html><title>教务系统</title></html>')
    if (u.includes('xskbcx_cxXskbcxIndex.html')) {
      return jsonRes('<select id="xnm"><option value="2026" selected>2026</option></select><select id="xqm"><option value="3" selected>1</option></select>')
    }
    if (u.includes('xskbcx_cxXsgrkb.html') || u.includes('xskbcx_cxXsKb.html')) {
      if (state.scheduleResponder) return jsonRes(state.scheduleResponder(body))
      return jsonRes(state.schedulePayload)
    }
    if (u.includes('cjcx_cxXsgrcj.html') || u.includes('cjcx_cxDgXscj.html')) {
      return jsonRes(state.gradesPayload)
    }
    if (u.includes('kscx_cxXsksxxIndex.html')) return jsonRes(state.examsPayload)
    if (u.includes('cdjy_cxXqjc.html')) return jsonRes(state.metaXqjcPayload)
    if (u.includes('cdjy_cxQtlb.html')) return jsonRes(state.metaQtlbPayload)
    if (u.includes('cdjy_cxKxcdlb.html') && method === 'POST') return jsonRes(state.classroomPayload)
    throw new Error(`Unexpected academic upstream call: ${method} ${u}`)
  }

  return { fetchImpl, state }
}

async function withAcademicServer(fn) {
  const mock = createAcademicMock()
  const server = createAppServer({ fetchImpl: mock.fetchImpl })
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
    return { status: res.status, json, text, headers: res.headers }
  }

  try {
    return await fn({ server, call, state: mock.state })
  } finally {
    await new Promise(resolve => server.close(resolve))
    server.store.flush()
  }
}

async function loginTeaching(call) {
  const res = await call('/api/teaching/login', { account: '20261234', password: 'pw' })
  assert.equal(res.status, 200, 'teaching login should succeed')
  assert.equal(res.json.accounts.teaching.connected, true)
  return res
}

function assertSafeFailure(res, { label, secrets = [] }) {
  assert.ok(res.status >= 400 && res.status < 600, `${label}: expected 4xx/5xx, got ${res.status}`)
  assert.equal(res.json?.ok, false, `${label}: ok must be false`)
  assert.equal(typeof res.json?.error, 'string', `${label}: error must be a string`)
  assert.ok(res.json.error.length > 0, `${label}: error must not be empty`)
  assert.ok(res.status !== 401 || res.json.error.length > 0, `${label}: auth errors still return safe JSON`)
  for (const secret of secrets) {
    assert.ok(!res.text.includes(secret), `${label}: must not leak upstream text ${secret}`)
  }
}

// ---------------------------------------------------------------------------
// /api/teaching/exams
// ---------------------------------------------------------------------------

test('teaching exams: maps valid items, accepts nested data.items, and honors explicit empty items', async () => {
  await withAcademicServer(async ({ call, state }) => {
    await loginTeaching(call)

    const stale = await call('/api/teaching/exams', { expectedAccount: 'previous-owner' })
    assert.equal(stale.status, 409)
    assert.equal(stale.json.exams, undefined)
    const valid = await call('/api/teaching/exams', { xnm: 2026, term: 1 })
    assert.equal(valid.status, 200)
    assert.equal(valid.json.ok, true)
    assert.equal(valid.json.xnm, 2026)
    assert.equal(valid.json.term, 1)
    assert.equal(valid.json.exams.length, 1)
    assert.deepEqual(valid.json.exams[0], {
      course: '离散数学',
      time: '2027-01-06 09:00-11:00',
      place: '博学楼 B-305',
      campus: '西校区',
      seat: '27',
      examName: '结课考试',
    })
    assert.deepEqual(Object.keys(valid.json.exams[0]).sort(), ['campus', 'course', 'examName', 'place', 'seat', 'time'])

    state.examsPayload = { items: [] }
    const empty = await call('/api/teaching/exams', { xnm: 2026, term: 1 })
    assert.equal(empty.status, 200)
    assert.equal(empty.json.ok, true)
    assert.deepEqual(empty.json.exams, [])

    state.examsPayload = {
      data: {
        items: [{
          kcmc: '大学物理',
          kssj: '2027-01-08 14:00-16:00',
          cdmc: '格物楼 A-102',
          cdxqmc: '东校区',
          zwh: '09',
          ksmc: '结课考试',
        }],
      },
    }
    const nested = await call('/api/teaching/exams', { xnm: 2026, term: 1 })
    assert.equal(nested.status, 200)
    assert.equal(nested.json.ok, true)
    assert.equal(nested.json.exams.length, 1)
    assert.equal(nested.json.exams[0].course, '大学物理')
    assert.equal(nested.json.exams[0].seat, '09')
    assert.equal(nested.json.exams[0].examName, '结课考试')
  })
})

test('teaching exams: business failure, unrecognized payload, and unreadable non-empty items fail safely', async () => {
  await withAcademicServer(async ({ call, state }) => {
    await loginTeaching(call)
    const cases = [
      ['business failure', { success: false, message: EXAM_TEST_MARKER }, [EXAM_TEST_MARKER]],
      ['unrecognized payload', { unexpected: true }, ['unexpected']],
      ['unreadable non-empty items', { items: [{ foo: 'bar' }] }, ['foo', 'bar']],
    ]
    for (const [label, payload, secrets] of cases) {
      state.examsPayload = payload
      const res = await call('/api/teaching/exams', { xnm: 2026, term: 1 })
      assertSafeFailure(res, { label, secrets })
      assert.equal(res.json.exams, undefined, `${label}: no partial exams array expected`)
    }
  })
})

// ---------------------------------------------------------------------------
// /api/teaching/grades
// ---------------------------------------------------------------------------

test('teaching grades: maps valid items, accepts explicit empty items and nested data.items', async () => {
  await withAcademicServer(async ({ call, state }) => {
    await loginTeaching(call)

    const valid = await call('/api/teaching/grades', { xnm: 2026, term: 1 })
    assert.equal(valid.status, 200)
    assert.equal(valid.json.ok, true)
    assert.equal(valid.json.xnm, 2026)
    assert.equal(valid.json.term, 1)
    assert.deepEqual(valid.json.grades, [{ title: '线性代数', grade: '91', credit: 3.5, gradePoint: 4.1 }])

    state.gradesPayload = { items: [] }
    const empty = await call('/api/teaching/grades', { xnm: 2026, term: 1 })
    assert.equal(empty.status, 200)
    assert.equal(empty.json.ok, true)
    assert.deepEqual(empty.json.grades, [])

    state.gradesPayload = {
      data: {
        items: [{ kcmc: '概率论', cj: '86', xf: '2.5', jd: '3.6' }],
      },
    }
    const nested = await call('/api/teaching/grades', { xnm: 2026, term: 1 })
    assert.equal(nested.status, 200)
    assert.equal(nested.json.ok, true)
    assert.deepEqual(nested.json.grades, [{ title: '概率论', grade: '86', credit: 2.5, gradePoint: 3.6 }])
  })
})

test('teaching grades: business failure, unrecognized payload, and unreadable non-empty items fail safely', async () => {
  await withAcademicServer(async ({ call, state }) => {
    await loginTeaching(call)
    const cases = [
      ['business failure', { success: false, message: GRADE_TEST_MARKER }, [GRADE_TEST_MARKER]],
      ['unrecognized payload', { unrelatedEnvelope: true }, ['unrelatedEnvelope']],
      ['unreadable non-empty items', { items: [{ bar: 'baz' }] }, ['bar', 'baz']],
    ]
    for (const [label, payload, secrets] of cases) {
      state.gradesPayload = payload
      const res = await call('/api/teaching/grades', { xnm: 2026, term: 1 })
      assertSafeFailure(res, { label, secrets })
      assert.equal(res.json.grades, undefined, `${label}: no partial grades array expected`)
    }
  })
})

// ---------------------------------------------------------------------------
// /api/campus/today schedule source
// ---------------------------------------------------------------------------

test('campus today: explicit empty kbList yields teaching ok with empty courses and null next', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T04:00:00Z') })
  t.after(() => t.mock.timers.reset())

  await withAcademicServer(async ({ call, state }) => {
    state.schedulePayload = { kbList: [] }
    const login = await loginTeaching(call)
    assert.equal(login.json.schedule.courses.length, 0)

    const res = await call('/api/campus/today', undefined, 'GET')
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.equal(res.json.ok, true)
    assert.equal(res.json.date, '2026-12-31')
    assert.equal(res.json.week, 17)
    assert.deepEqual(res.json.courses, [])
    assert.equal(res.json.next, null)
    assert.deepEqual(res.json.sources, { teaching: 'ok', xuexitong: 'disconnected' })
  })
})

test('campus today: schedule business failure, unrecognized payload, and unreadable kbList become teaching error without leaks', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T04:00:00Z') })
  t.after(() => t.mock.timers.reset())

  await withAcademicServer(async ({ call, state }) => {
    await loginTeaching(call)
    const cases = [
      ['business failure', { success: false, message: SCHEDULE_TODAY_TEST_MARKER }, [SCHEDULE_TODAY_TEST_MARKER]],
      ['unrecognized payload', { unexpectedEnvelope: true }, ['unexpectedEnvelope']],
      ['unreadable non-empty kbList', { kbList: [{ foo: 'bar' }] }, ['foo', 'bar']],
    ]
    for (const [label, payload, secrets] of cases) {
      state.schedulePayload = payload
      const res = await call('/api/campus/today', undefined, 'GET')
      assert.equal(res.status, 200, `${label}: today keeps HTTP 200`)
      assert.equal(res.headers.get('cache-control'), 'no-store')
      assert.equal(res.json.ok, true)
      assert.deepEqual(res.json.sources, { teaching: 'error', xuexitong: 'disconnected' }, label)
      assert.deepEqual(res.json.courses, [], `${label}: failed source has no courses`)
      assert.equal(res.json.next, null, `${label}: failed source has null next`)
      assert.equal(res.json.week, null, `${label}: failed source has null week`)
      for (const secret of secrets) {
        assert.ok(!res.text.includes(secret), `${label}: today must not leak upstream text ${secret}`)
      }
    }
  })
})

// ---------------------------------------------------------------------------
// /api/teaching/schedule + login backfill
// ---------------------------------------------------------------------------

test('teaching schedule: invalid business response fails safely; explicit empty kbList keeps 200 with scheduleError', async () => {
  await withAcademicServer(async ({ call, state }) => {
    await loginTeaching(call)
    state.schedulePayload = { success: false, message: SCHEDULE_ROUTE_TEST_MARKER }
    const invalid = await call('/api/teaching/schedule', { xnm: 2026, term: 1 })
    assertSafeFailure(invalid, { label: 'schedule invalid', secrets: [SCHEDULE_ROUTE_TEST_MARKER] })

    state.schedulePayload = { kbList: [] }
    const empty = await call('/api/teaching/schedule', { xnm: 2026, term: 1 })
    assert.equal(empty.status, 200)
    assert.equal(empty.json.ok, true)
    assert.deepEqual(empty.json.courses, [])
    assert.equal(empty.json.xnm, 2026)
    assert.equal(empty.json.term, 1)
    assert.equal(typeof empty.json.scheduleError, 'string')
    assert.ok(empty.json.scheduleError.includes('暂未读取到课程'))
  })
})

test('teaching schedule and login responses carry term start and length metadata consumed by sync', async () => {
  await withAcademicServer(async ({ call, state }) => {
    state.schedulePayload = {
      kbList: [{ kcmc: '长周期课程', xqj: '2', jcs: '3-4', zcd: '1-23周', cdmc: 'A101', xm: '测试老师' }],
    }
    const login = await loginTeaching(call)
    assert.equal(login.json.schedule.weekCount, 23)
    assert.equal(
      login.json.schedule.termStart,
      defaultTermStart({ xnm: login.json.schedule.xnm, term: login.json.schedule.term }),
      'login backfill must expose the same term metadata as manual sync',
    )

    const schedule = await call('/api/teaching/schedule', { xnm: 2026, term: 2 })
    assert.equal(schedule.status, 200)
    assert.equal(schedule.json.xnm, 2026)
    assert.equal(schedule.json.term, 2)
    const expectedStart = defaultTermStart({ xnm: 2026, term: 2 })
    assert.equal(schedule.json.termStart, expectedStart)
    assert.equal(schedule.json.weekCount, 23)

    const update = teachingScheduleUpdate(emptyState(), schedule.json)
    assert.equal(update.patch.termStart, expectedStart)
    assert.equal(update.patch.weekCount, 23)
    assert.equal(update.patch.courses[0].name, '长周期课程')
  })
})

test('teaching login: invalid schedule response still logs in with a safe scheduleError', async () => {
  await withAcademicServer(async ({ call, state }) => {
    state.schedulePayload = { success: false, message: LOGIN_SCHEDULE_TEST_MARKER }
    const res = await call('/api/teaching/login', { account: '20261234', password: 'pw' })
    assert.equal(res.status, 200)
    assert.equal(res.json.ok, true)
    assert.equal(res.json.accounts.teaching.connected, true)
    assert.equal(res.json.schedule, null)
    assert.equal(typeof res.json.scheduleError, 'string')
    assert.ok(res.json.scheduleError.length > 0)
    assert.ok(!res.text.includes(LOGIN_SCHEDULE_TEST_MARKER), 'login must not leak upstream schedule message')
  })
})

// ---------------------------------------------------------------------------
// /api/teaching/classroom/query
// ---------------------------------------------------------------------------

test('teaching classroom query: unrecognized or failed envelope is rejected; explicit empty items returns 200 empty groups', async () => {
  await withAcademicServer(async ({ call, state }) => {
    await loginTeaching(call)
    const queryBody = { xnm: 2026, term: 1, week: 17, weekday: 1, periods: [1, 2] }

    state.classroomPayload = { weirdEnvelope: true }
    const unrecognized = await call('/api/teaching/classroom/query', queryBody)
    assertSafeFailure(unrecognized, { label: 'classroom unrecognized', secrets: ['weirdEnvelope'] })

    state.classroomPayload = { success: false, message: CLASSROOM_TEST_MARKER }
    const failed = await call('/api/teaching/classroom/query', queryBody)
    assertSafeFailure(failed, { label: 'classroom business failure', secrets: [CLASSROOM_TEST_MARKER] })

    state.classroomPayload = { items: [] }
    const empty = await call('/api/teaching/classroom/query', queryBody)
    assert.equal(empty.status, 200)
    assert.equal(empty.json.ok, true)
    assert.deepEqual(empty.json.groups, [])
    assert.equal(empty.json.totalRooms, 0)
    assert.equal(empty.json.week, 17)
    assert.equal(empty.json.weekday, 1)
    assert.deepEqual(empty.json.periods, [1, 2])
  })
})

test('teaching classroom query: nested data.items rows parse; readable-but-filtered emptiness is valid; unreadable non-empty rows fail safely', async () => {
  await withAcademicServer(async ({ call, state }) => {
    await loginTeaching(call)
    const queryBody = { xnm: 2026, term: 1, week: 17, weekday: 2, periods: [3, 4], campusId: '2' }

    state.classroomPayload = {
      data: {
        items: [{
          cd_id: 'room-nested',
          cdbh: 'C210',
          cdmc: '明德楼 C-210',
          lh: 'MD',
          jxlmc: '明德楼',
          xqh_id: '2',
          xqmc: '东校区',
          cdlbmc: '多媒体教室',
          zws: 72,
          lch: '2',
        }],
      },
    }
    const nested = await call('/api/teaching/classroom/query', queryBody)
    assert.equal(nested.status, 200)
    assert.equal(nested.json.ok, true)
    assert.equal(nested.json.totalRooms, 1)
    assert.equal(nested.json.groups.length, 1)
    assert.equal(nested.json.groups[0].buildingName, '明德楼')
    assert.equal(nested.json.groups[0].count, 1)
    assert.equal(nested.json.groups[0].rooms[0].name, '明德楼 C-210')
    assert.equal(nested.json.week, 17)
    assert.equal(nested.json.weekday, 2)
    assert.deepEqual(nested.json.periods, [3, 4])

    // A readable row filtered out by campusId is still a legitimate empty result.
    state.classroomPayload = {
      items: [{
        cd_id: 'room-west',
        cdbh: 'A101',
        cdmc: '博学楼 A-101',
        lh: 'BX',
        jxlmc: '博学楼',
        xqh_id: '1',
        xqmc: '西校区',
        cdlbmc: '多媒体教室',
        zws: 60,
        lch: '1',
      }],
    }
    const filtered = await call('/api/teaching/classroom/query', queryBody)
    assert.equal(filtered.status, 200)
    assert.equal(filtered.json.ok, true)
    assert.deepEqual(filtered.json.groups, [])
    assert.equal(filtered.json.totalRooms, 0)

    state.classroomPayload = { items: [{ foo: 'bar' }] }
    const unreadable = await call('/api/teaching/classroom/query', queryBody)
    assertSafeFailure(unreadable, { label: 'classroom unreadable non-empty rows', secrets: ['foo', 'bar'] })
    assert.equal(unreadable.json.groups, undefined)
  })
})

test('teaching classroom meta: top-level and nested data payloads parse; missing/unreadable lhList and unrecognized qtlb fail safely', async () => {
  await withAcademicServer(async ({ call, state }) => {
    await loginTeaching(call)
    const body = { xnm: 2026, term: 1 }

    const top = await call('/api/teaching/classroom/meta', body)
    assert.equal(top.status, 200)
    assert.equal(top.json.ok, true)
    assert.deepEqual(top.json.buildings, [
      { code: 'BX', name: '博学楼', campusId: '2' },
      { code: 'MD', name: '明德楼', campusId: '2' },
    ])
    assert.equal(top.json.currentWeek, 17)
    assert.equal(top.json.currentDayOfWeek, 4)
    assert.equal(top.json.totalWeeks, 18)
    assert.equal(top.json.campuses.length, 3)

    state.metaXqjcPayload = { data: { lhList: [{ JXLDM: 'TS', JXLMC: '图书楼', XQH_ID: '1' }] } }
    state.metaQtlbPayload = {
      data: { DQZC: 9, DQXQ: 2, nxqzcList: Array.from({ length: 20 }, (_, index) => index + 1) },
    }
    const nested = await call('/api/teaching/classroom/meta', body)
    assert.equal(nested.status, 200)
    assert.equal(nested.json.ok, true)
    assert.deepEqual(nested.json.buildings, [{ code: 'TS', name: '图书楼', campusId: '1' }])
    assert.equal(nested.json.currentWeek, 9)
    assert.equal(nested.json.currentDayOfWeek, 2)
    assert.equal(nested.json.totalWeeks, 20)

    const failures = [
      ['missing lhList', { mysteryEnvelope: true }, state.metaQtlbPayload, ['mysteryEnvelope']],
      ['unreadable non-empty lhList', { lhList: [{ foo: 'bar' }] }, state.metaQtlbPayload, ['foo', 'bar']],
      ['unrecognized qtlb', { lhList: [{ JXLDM: 'BX', JXLMC: '博学楼', XQH_ID: '2' }] }, { unknownMeta: true }, ['unknownMeta']],
    ]
    for (const [label, xqjcPayload, qtlbPayload, secrets] of failures) {
      state.metaXqjcPayload = xqjcPayload
      state.metaQtlbPayload = qtlbPayload
      const res = await call('/api/teaching/classroom/meta', body)
      assertSafeFailure(res, { label, secrets })
      assert.equal(res.json.buildings, undefined, `${label}: no partial buildings expected`)
    }
  })
})

// ---------------------------------------------------------------------------
// Static frontend wiring (no TSX execution)
// ---------------------------------------------------------------------------

test('App.tsx statically wires automatic exam sync, failure toast, and cache retention', () => {
  const source = fs.readFileSync(new URL('../../pwa/src/App.tsx', import.meta.url), 'utf8')
  for (const marker of [
    'syncExamsFor',
    'void syncExamsFor',
    '已保留上次考试缓存',
    'auto: true',
    'teachingEpochRef',
    '/api/teaching/exams',
  ]) {
    assert.ok(source.includes(marker), `App.tsx must contain ${marker}`)
  }
  assert.match(source, /const syncExamsFor = useCallback\(async \(account: string/)
  assert.match(source, /void syncExamsFor\(res\.accounts\.teaching\.account \|\| '', \{ auto: true \}\)/)
  assert.match(source, /void syncExamsFor\(nextAccount, \{ auto: true \}\)/)
  assert.match(source, /stateRef\.current\.exams\.length > 0/)
  assert.match(source, /已保留上次考试缓存/)
})

test('App.tsx statically wires academicState helpers and academicVault persistence for account-scoped caches', () => {
  const source = fs.readFileSync(new URL('../../pwa/src/App.tsx', import.meta.url), 'utf8')

  // App imports the pure state module and actually calls each account/cache guard.
  assert.match(source, /from '\.\.\/academicState\.js'/)
  for (const helper of [
    'applyExamSyncResult',
    'applyTeachingAccountSwitch',
    'canApplyTeachingResponse',
    'markManual',
    'markSynced',
    'mergeSyncedWithManual',
  ]) {
    assert.ok(source.includes(helper), `App.tsx must import/use ${helper}`)
    if (helper === 'markSynced') {
      assert.ok(source.includes('.map(markSynced)'), 'App.tsx must mark synced records with markSynced')
    } else {
      assert.ok(source.includes(`${helper}(`), `App.tsx must call ${helper}`)
    }
  }

  // Account switch transition owns courses/grades/exams; manual records are marked
  // and merged with synced records instead of being dropped.
  assert.match(source, /applyTeachingAccountSwitch\(\{/)
  assert.match(source, /canApplyTeachingResponse\(\{/)
  assert.match(source, /applyExamSyncResult\(prev, \{ success: true, exams \}\)/)
  assert.match(source, /applyExamSyncResult\(prev, \{ success: false \}\)/)
  assert.match(source, /mergeSyncedWithManual\(/)
  assert.match(source, /\.map\(markSynced\)/)
  assert.match(source, /\.map\(markManual\)/)
  assert.match(source, /courses: transition\.courses/)
  assert.match(source, /grades: transition\.grades/)
  assert.match(source, /exams: transition\.exams/)
  assert.match(source, /teachingAccount: nextAccount/)
  assert.match(source, /teachingAccount: transition\.teachingAccount/)

  // The vault is loaded from persisted state and written back on account transitions.
  assert.match(source, /useStateSync\(invalidateTeachingRequests,/)
  const storage = fs.readFileSync(new URL('../../pwa/src/useStateSync.ts', import.meta.url), 'utf8')
  assert.match(storage, /const json = JSON\.parse\(raw\)/)
  assert.match(storage, /readStoredState\(json, \(\) => \{ damaged = true \}\)/)
  assert.match(source, /academicVault: transition\.vault/)

  // The vault/account marker survive backup restore and the shared state schema.
  const dataSource = fs.readFileSync(new URL('../../pwa/data.js', import.meta.url), 'utf8')
  assert.match(dataSource, /academicVault:/)
  assert.match(dataSource, /academicVault: readVault\(raw\.academicVault, onDamage\)/)
  const typesSource = fs.readFileSync(new URL('../../pwa/src/types.ts', import.meta.url), 'utf8')
  assert.match(typesSource, /academicVault\?: Record<string, \{ courses: CourseBlock\[\]; grades: GradeRecord\[\] \}>/)
  assert.ok(typesSource.includes('teachingAccount'), 'AppState must declare teachingAccount')
})

test('validated legacy backup and cache reads preserve account ownership and manual provenance', () => {
  const course = {
    name: '保留课', dayOfWeek: 2, startPeriod: 1, endPeriod: 2, weeks: [1, 3],
    teacher: '', campus: '', place: '', source: 'manual',
  }
  const grade = { title: '旧成绩', grade: '通过', credit: 2, gradePoint: null }
  const academicVault = {
    A: { courses: [course], grades: [] },
    B: { courses: [], grades: [grade] },
  }
  const backup = { ...emptyState(), format: BACKUP, teachingAccount: 'A', academicVault }
  const expected = normalizeAcademicVault(academicVault)
  const restored = restore(backup)
  const cached = readStoredState(backup, () => assert.fail('a valid vault should remain writable'))
  for (const state of [restored, cached]) {
    assert.equal(state.teachingAccount, 'A')
    assert.deepEqual(state.academicVault, expected)
    assert.deepEqual(state.academicVault, academicVault)
  }
})

// ---------------------------------------------------------------------------
// Exam envelope integrity and current-term schedule failure semantics
// ---------------------------------------------------------------------------

test('teaching exams: outer/inner success:false envelopes are rejected; nested success:true empty is allowed', async () => {
  await withAcademicServer(async ({ call, state }) => {
    await loginTeaching(call)

    state.examsPayload = { success: false, message: EXAM_OUTER_TEST_MARKER, data: { items: [] } }
    const outer = await call('/api/teaching/exams', { xnm: 2026, term: 1 })
    assertSafeFailure(outer, { label: 'outer success:false with empty data.items', secrets: [EXAM_OUTER_TEST_MARKER] })
    assert.equal(outer.json.exams, undefined)

    state.examsPayload = { data: { success: false, message: EXAM_INNER_TEST_MARKER, items: [] } }
    const inner = await call('/api/teaching/exams', { xnm: 2026, term: 1 })
    assertSafeFailure(inner, { label: 'inner data.success:false with empty items', secrets: [EXAM_INNER_TEST_MARKER] })
    assert.equal(inner.json.exams, undefined)

    state.examsPayload = { data: { success: true, items: [] } }
    const nestedEmpty = await call('/api/teaching/exams', { xnm: 2026, term: 1 })
    assert.equal(nestedEmpty.status, 200)
    assert.equal(nestedEmpty.json.ok, true)
    assert.deepEqual(nestedEmpty.json.exams, [])
  })
})

test('teaching exams: one unreadable item rejects the whole response without returning a partial list', async () => {
  await withAcademicServer(async ({ call, state }) => {
    await loginTeaching(call)
    state.examsPayload = {
      items: [
        {
          kcmc: '复变函数',
          kssj: '2027-01-09 09:00-11:00',
          cdmc: '博学楼 B-305',
          cdxqmc: '西校区',
          zwh: '31',
          ksmc: '结课考试',
        },
        {
          ksmc: '期末',
          kssj: '2027-01-10 09:00-11:00',
          cdmc: '博学楼 B-306',
          message: EXAM_PARTIAL_TEST_MARKER,
        },
      ],
    }
    const res = await call('/api/teaching/exams', { xnm: 2026, term: 1 })
    assertSafeFailure(res, {
      label: 'one unreadable exam among valid items',
      secrets: [EXAM_PARTIAL_TEST_MARKER, '复变函数', '博学楼 B-305'],
    })
    assert.equal(res.json.exams, undefined, 'must not return a partial exams list')
  })
})

test('teaching schedule/today: a failed current Beijing term is not disguised by empty results from other terms', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T04:00:00Z') }) // Beijing current term: 2026/1, xqm=3
  t.after(() => t.mock.timers.reset())

  await withAcademicServer(async ({ call, state }) => {
    state.scheduleResponder = form => {
      const params = new URLSearchParams(form)
      if (params.get('xnm') === '2026' && params.get('xqm') === '3') {
        return { success: false, message: CURRENT_TERM_TEST_MARKER }
      }
      return { kbList: [] }
    }

    // Login itself still succeeds, but schedule backfill only exposes a safe error.
    const login = await call('/api/teaching/login', { account: '20261234', password: 'pw' })
    assert.equal(login.status, 200)
    assert.equal(login.json.accounts.teaching.connected, true)
    assert.equal(login.json.schedule, null)
    assert.equal(typeof login.json.scheduleError, 'string')
    assert.ok(login.json.scheduleError.length > 0)
    assert.ok(!login.text.includes(CURRENT_TERM_TEST_MARKER), 'login scheduleError must not leak upstream message')

    const today = await call('/api/campus/today', undefined, 'GET')
    assert.equal(today.status, 200)
    assert.equal(today.headers.get('cache-control'), 'no-store')
    assert.deepEqual(today.json.sources, { teaching: 'error', xuexitong: 'disconnected' })
    assert.deepEqual(today.json.courses, [])
    assert.equal(today.json.next, null)
    assert.equal(today.json.week, null)
    assert.ok(!today.text.includes(CURRENT_TERM_TEST_MARKER), 'today must not leak current-term failure message')

    const schedule = await call('/api/teaching/schedule', {})
    assertSafeFailure(schedule, { label: 'current-term failure via schedule route', secrets: [CURRENT_TERM_TEST_MARKER] })
    assert.equal(schedule.json.courses, undefined)

    // A failed current term rejects immediately; no previous-year candidate is tried.
    assert.ok(state.calls.some(c => c.url.includes('xskbcx') && c.body.includes('xnm=2026') && c.body.includes('xqm=3')))
    assert.ok(!state.calls.some(c => c.url.includes('xskbcx') && c.body.includes('xnm=2025')), 'current-term failure must not fall back to the previous year')
  })
})

test('teaching schedule/today: an explicit empty current-term kbList still succeeds as an empty semester', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T04:00:00Z') })
  t.after(() => t.mock.timers.reset())

  await withAcademicServer(async ({ call, state }) => {
    state.scheduleResponder = form => {
      const params = new URLSearchParams(form)
      if (params.get('xnm') === '2026' && params.get('xqm') === '3') return { kbList: [] }
      return { kbList: [] }
    }
    const login = await loginTeaching(call)
    assert.equal(login.json.schedule.courses.length, 0)

    const schedule = await call('/api/teaching/schedule', {})
    assert.equal(schedule.status, 200)
    assert.equal(schedule.json.ok, true)
    assert.equal(schedule.json.xnm, 2026)
    assert.equal(schedule.json.term, 1)
    assert.deepEqual(schedule.json.courses, [])
    assert.equal(typeof schedule.json.scheduleError, 'string')
    assert.ok(schedule.json.scheduleError.includes('暂未读取到课程'))

    const today = await call('/api/campus/today', undefined, 'GET')
    assert.equal(today.status, 200)
    assert.deepEqual(today.json.sources, { teaching: 'ok', xuexitong: 'disconnected' })
    assert.deepEqual(today.json.courses, [])
    assert.equal(today.json.next, null)
    assert.equal(today.json.week, 17)
  })
})
