import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import {
  applyTeachingAccountSwitch,
  backupStateForExport,
  mergeAcademicVaults,
  mergeSyncedWithManual,
} from '../../pwa/academicState.js'
import { BACKUP, emptyState, restore } from '../../pwa/data.js'
import { summarizeGrades } from '../../pwa/grades.js'
import { TeachingClient } from '../../pwa/server/teaching.mjs'

// Independent repository fixtures for backup/upgrade/cross-term regressions.
// No external review-kit files are read or copied; no real network is used.
const CURRENT_TERM_TEST_MARKER = crypto.randomUUID()
const INDEX_HTML = '<select id="xnm"><option value="2026" selected>2026</option></select><select id="xqm"><option value="3" selected>1</option></select>'
const course = {
  name: '测试课程',
  place: 'A101',
  teacher: '测试老师',
  campus: '',
  dayOfWeek: 2,
  startPeriod: 1,
  endPeriod: 2,
  weeks: [1, 2],
}
const grade = { title: '测试课程', grade: '85', credit: 4, gradePoint: 3.5 }

function jsonRes(body, { status = 200 } = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  return {
    ok: status >= 200 && status < 300,
    status,
    url: '',
    headers: {
      get: () => null,
      getSetCookie: () => [],
    },
    text: async () => text,
    json: async () => JSON.parse(text),
  }
}

function makeScheduleFetch({ current = 'fail', previousYearCourses = false } = {}) {
  const calls = []
  const fetchImpl = async (url, init = {}) => {
    const u = String(url)
    const body = typeof init.body === 'string' ? init.body : ''
    calls.push({ url: u, body })
    if (u.includes('xskbcx_cxXskbcxIndex.html')) return jsonRes(INDEX_HTML)
    if (u.includes('xskbcx_cxXsgrkb.html') || u.includes('xskbcx_cxXsKb.html')) {
      const params = new URLSearchParams(body)
      const xnm = params.get('xnm')
      const xqm = params.get('xqm')
      if (xnm === '2026' && xqm === '3') {
        if (current === 'fail') return jsonRes({ success: false, message: CURRENT_TERM_TEST_MARKER })
        return jsonRes({ kbList: [] })
      }
      if (xnm === '2025' && xqm === '3' && previousYearCourses) {
        return jsonRes({
          kbList: [{
            kcmc: '往年课程',
            xqj: '1',
            jcs: '1-2',
            zcd: '1-16周',
            cdmc: '明理楼 101',
            xm: '陈老师',
          }],
        })
      }
      return jsonRes({ kbList: [] })
    }
    throw new Error(`Unexpected schedule request: ${u}`)
  }
  return { fetchImpl, calls }
}

test('backupStateForExport strips the per-account academic vault without dropping current-account data', () => {
  const state = {
    format: BACKUP,
    teachingAccount: 'B20269999',
    studentName: 'B同学',
    courses: [{
      name: 'B当前课程',
      dayOfWeek: 1,
      startPeriod: 1,
      endPeriod: 2,
      weeks: [1, 2],
      place: '明理楼 B-201',
      teacher: 'B老师',
      source: 'teaching',
    }],
    grades: [{ title: 'B当前成绩', grade: '88', credit: 2, gradePoint: 3.5, source: 'teaching' }],
    exams: [{
      course: 'B当前考试',
      time: '2027-01-06 09:00-11:00',
      place: '博学楼 B-305',
      campus: '东校区',
      seat: '18',
      examName: '结课考试',
    }],
    academicVault: {
      A20260001: {
        courses: [{
          name: 'VAULT_A_COURSE_ALPHA',
          dayOfWeek: 2,
          startPeriod: 1,
          endPeriod: 2,
          weeks: [1],
          place: 'A楼',
          teacher: 'A老师',
          source: 'manual',
        }],
        grades: [{ title: 'VAULT_A_GRADE_BETA', grade: '97', credit: 4, gradePoint: 4.0, source: 'manual' }],
      },
      A20260002: {
        courses: [{ name: 'VAULT_A_COURSE_GAMMA', source: 'manual' }],
        grades: [],
      },
    },
  }
  const before = JSON.stringify(state)
  const exported = backupStateForExport(state)

  assert.equal('academicVault' in exported, false, 'export must drop the vault')
  assert.equal('academicVault' in state, true, 'original state must keep its vault')
  assert.equal(JSON.stringify(state), before, 'export must not mutate in-memory state')
  assert.deepEqual(exported.courses, state.courses)
  assert.deepEqual(exported.grades, state.grades)
  assert.equal(exported.teachingAccount, 'B20269999')

  const json = JSON.stringify({ format: BACKUP, ...exported }, null, 2)
  for (const secret of [
    'A20260001',
    'A20260002',
    'VAULT_A_COURSE_ALPHA',
    'VAULT_A_COURSE_GAMMA',
    'VAULT_A_GRADE_BETA',
    'academicVault',
  ]) {
    assert.ok(!json.includes(secret), `exported backup must not contain ${secret}`)
  }
  for (const visible of ['B当前课程', 'B当前成绩', 'B当前考试', 'B20269999', 'B同学']) {
    assert.ok(json.includes(visible), `exported backup must retain current-account data ${visible}`)
  }
})

test('App.tsx exportBackup serializes backupStateForExport output instead of raw vaulted state', () => {
  const source = fs.readFileSync(new URL('../../pwa/src/App.tsx', import.meta.url), 'utf8')
  assert.ok(source.includes('backupStateForExport'), 'App.tsx must import/use backupStateForExport')
  assert.match(
    source,
    /const exportBackup = \(\) => \{[\s\S]{0,1400}?const backupState = backupStateForExport\(state\)[\s\S]{0,600}?JSON\.stringify\(\{ format: BACKUP, \.\.\.backupState \}/,
  )
  assert.ok(
    !/JSON\.stringify\(\{\s*format: BACKUP,\s*\.\.\.state\s*\}/.test(source),
    'exportBackup must not serialize raw state (which would include academicVault)',
  )
})

test('mergeSyncedWithManual replaces legacy unmarked synced courses without duplicating or deleting real manual lessons', () => {
  const legacyCourse = {
    name: '编译原理',
    dayOfWeek: 1,
    startPeriod: 3,
    endPeriod: 4,
    weeks: [1, 2, 3],
    place: '明理楼 301',
    teacher: '周老师',
  }
  const incoming = { ...legacyCourse }

  const merged = mergeSyncedWithManual([legacyCourse], [incoming])
  assert.equal(merged.length, 1, 'legacy unmarked duplicate should be replaced, not duplicated')
  assert.equal(merged[0].name, '编译原理')
  assert.equal(merged[0].source, 'teaching')
  assert.equal(merged.some(record => record.source === 'manual'), false)

  // Explicit source:manual is real user data and must survive even when identical.
  const manualSame = { ...legacyCourse, source: 'manual' }
  const kept = mergeSyncedWithManual([manualSame], [incoming])
  assert.equal(kept.length, 2, 'explicit source:manual identical course must remain')
  assert.equal(kept.filter(record => record.source === 'manual').length, 1)
  assert.equal(kept.filter(record => record.source === 'teaching').length, 1)
  assert.ok(kept.some(record => record.source === 'manual' && record.name === '编译原理'))

  // Same course name but a different lesson section is a different manual lesson.
  const manualDifferent = { ...legacyCourse, startPeriod: 5, endPeriod: 6, source: 'manual' }
  const both = mergeSyncedWithManual([manualDifferent], [incoming])
  assert.equal(both.length, 2)
  assert.ok(both.some(record => record.source === 'manual' && record.startPeriod === 5 && record.endPeriod === 6))
  assert.ok(both.some(record => record.source === 'teaching' && record.startPeriod === 3 && record.endPeriod === 4))
})

test('mergeSyncedWithManual dedupes legacy unmarked grades so credits are not doubled', () => {
  const legacyGrade = { title: '大学物理', grade: '92', credit: 4, gradePoint: 4.2 }
  const incoming = { ...legacyGrade }
  const merged = mergeSyncedWithManual([legacyGrade], [incoming])

  assert.equal(merged.length, 1, 'legacy unmarked grade duplicate must be replaced')
  assert.equal(merged[0].source, 'teaching')
  assert.equal(summarizeGrades(merged).credits, 4, 'deduplicated grade must not double credits')

  const manualSame = { ...legacyGrade, source: 'manual' }
  const kept = mergeSyncedWithManual([manualSame], [incoming])
  assert.equal(kept.length, 2, 'explicit manual grade must be preserved alongside synced result')
  assert.equal(kept.filter(record => record.source === 'manual').length, 1)
  assert.equal(summarizeGrades(kept).credits, 8, 'manual + synced are intentionally both counted')
})

test('fetchSchedule rejects a failed current term even when a previous year has courses; explicit previous-year read still works', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T04:00:00Z') }) // Beijing current term: 2026/1, xqm=3
  t.after(() => t.mock.timers.reset())
  const { fetchImpl, calls } = makeScheduleFetch({ current: 'fail', previousYearCourses: true })
  const client = new TeachingClient(fetchImpl)

  await assert.rejects(
    () => client.fetchSchedule(),
    err => {
      assert.equal(typeof err.message, 'string')
      assert.ok(err.message.length > 0)
      assert.ok(!err.message.includes(CURRENT_TERM_TEST_MARKER), 'safe error must not leak upstream message')
      assert.ok(!err.message.includes('往年课程'), 'failed current term must not resolve previous-year courses')
      return true
    },
  )
  assert.ok(calls.some(call => call.body.includes('xnm=2026') && call.body.includes('xqm=3')))
  assert.ok(!calls.some(call => call.body.includes('xnm=2025')), 'current-term failure stops before previous-year candidates')

  const explicit = await client.fetchSchedule({ xnm: 2025, term: 1 })
  assert.equal(explicit.xnm, 2025)
  assert.equal(explicit.term, 1)
  assert.deepEqual(explicit.courses.map(course => course.name), ['往年课程'])
})

test('fetchSchedule still accepts an explicit empty current-term kbList as a successful empty semester', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T04:00:00Z') })
  t.after(() => t.mock.timers.reset())
  const { fetchImpl } = makeScheduleFetch({ current: 'empty', previousYearCourses: false })
  const client = new TeachingClient(fetchImpl)

  const result = await client.fetchSchedule()
  assert.equal(result.xnm, 2026)
  assert.equal(result.term, 1)
  assert.deepEqual(result.courses, [])
})

test('queryScheduleTerm rejects when the primary endpoint is non-empty corrupt and the backup endpoint is empty', async () => {
  const requests = []
  const fetchImpl = async url => {
    const u = String(url)
    requests.push(u)
    if (u.includes('xskbcx_cxXsgrkb.html')) return jsonRes({ kbList: [{ foo: 'bar' }] })
    if (u.includes('xskbcx_cxXsKb.html')) return jsonRes({ kbList: [] })
    throw new Error(`Unexpected schedule request: ${u}`)
  }
  const client = new TeachingClient(fetchImpl)

  await assert.rejects(
    () => client.fetchSchedule({ xnm: 2026, term: 1 }),
    err => {
      assert.equal(typeof err.message, 'string')
      assert.ok(err.message.length > 0)
      assert.ok(!err.message.includes('foo') && !err.message.includes('bar'))
      return true
    },
  )
  assert.ok(requests.some(u => u.includes('xskbcx_cxXsgrkb.html')), 'primary endpoint must be attempted')
  assert.ok(requests.some(u => u.includes('xskbcx_cxXsKb.html')), 'backup endpoint must be attempted')
})

test('restoring a privacy-safe backup merges the local vault instead of erasing other accounts\' manual records', () => {
  const local = {
    ...emptyState(),
    teachingAccount: 'B20260002',
    studentName: 'B同学',
    courses: [{ ...course, name: 'B当前课程', source: 'manual' }],
    grades: [{ ...grade, title: 'B当前成绩', source: 'manual' }],
    academicVault: {
      A20260001: {
        courses: [{ ...course, name: 'A手工课程', source: 'manual' }],
        grades: [{ ...grade, title: 'A手工成绩', source: 'manual' }],
      },
    },
  }
  const exported = backupStateForExport(local)
  const restored = restore({ format: BACKUP, ...exported })

  assert.deepEqual(restored.academicVault, {}, 'new backup carries no other-account vault')
  const merged = {
    ...restored,
    academicVault: mergeAcademicVaults(local.academicVault, restored.academicVault),
  }
  assert.equal(merged.courses[0].name, 'B当前课程')
  assert.deepEqual(merged.academicVault.A20260001.courses.map(c => c.name), ['A手工课程'])
  assert.deepEqual(merged.academicVault.A20260001.grades.map(g => g.title), ['A手工成绩'])

  const oldRestored = restore({
    format: BACKUP,
    ...exported,
    academicVault: {
      B20260002: {
        courses: [{ ...course, name: 'B旧备份手工课程', source: 'manual' }],
        grades: [],
      },
    },
  })
  const mergedOld = mergeAcademicVaults(local.academicVault, oldRestored.academicVault)
  assert.deepEqual(Object.keys(mergedOld).sort(), ['A20260001', 'B20260002'])
  assert.deepEqual(mergedOld.A20260001.courses.map(c => c.name), ['A手工课程'])
  assert.deepEqual(mergedOld.B20260002.courses.map(c => c.name), ['B旧备份手工课程'])

  const app = fs.readFileSync(new URL('../../pwa/src/App.tsx', import.meta.url), 'utf8')
  assert.equal((app.match(/\{importSheet\}/g) || []).length, 2, 'both views share the same restore path')
  assert.match(app, /mergeAcademicVaults\(prev\.academicVault, next\.academicVault\)/)
  assert.match(app, /academicVault: vault/)
  assert.ok(!/onRestoreBackup=\{next => \{\s*invalidateTeachingRequests\(\)\s*setState\(next\)/.test(app))
})

test('legacy unmarked rows remain deduplicable after travelling through the vault on an account switch', () => {
  const legacyCourse = {
    name: '编译原理',
    dayOfWeek: 1,
    startPeriod: 3,
    endPeriod: 4,
    weeks: [1, 2, 3],
    place: '明理楼 301',
    teacher: '周老师',
  }
  const legacyGrade = { title: '大学物理', grade: '92', credit: 4, gradePoint: 4.2 }
  const stateA = {
    ...emptyState(),
    teachingAccount: 'A20260001',
    studentName: '甲同学',
    courses: [legacyCourse],
    grades: [legacyGrade],
    electricity: { ...emptyState().electricity, account: 'A20260001', threshold: 25 },
  }
  const toB = applyTeachingAccountSwitch({
    state: stateA,
    fromAccount: 'A20260001',
    toAccount: 'B20260002',
    studentName: '',
  })
  assert.equal(toB.vault.A20260001.courses[0].source, undefined)
  assert.equal(toB.vault.A20260001.grades[0].source, undefined)

  const stateB = {
    ...stateA,
    ...toB,
    courses: [{ ...course, name: 'B手工课程', source: 'manual' }],
    grades: [],
  }
  const backA = applyTeachingAccountSwitch({
    state: stateB,
    fromAccount: 'B20260002',
    toAccount: 'A20260001',
    studentName: '甲同学',
  })
  assert.deepEqual(backA.courses.map(c => [c.name, c.source]), [['编译原理', undefined]])
  assert.deepEqual(backA.grades.map(g => [g.title, g.source]), [['大学物理', undefined]])

  const mergedCourses = mergeSyncedWithManual(backA.courses, [structuredClone(legacyCourse)])
  assert.equal(mergedCourses.length, 1, 'legacy row must be replaced after switch + resync, not duplicated')
  assert.equal(mergedCourses[0].source, 'teaching')
  const mergedGrades = mergeSyncedWithManual(backA.grades, [structuredClone(legacyGrade)])
  assert.equal(mergedGrades.length, 1)
  assert.equal(summarizeGrades(mergedGrades).credits, 4, '4-credit legacy grade must stay 4 credits after switch + resync')

  const toBExplicit = applyTeachingAccountSwitch({
    state: { ...stateA, courses: [{ ...legacyCourse, source: 'manual' }] },
    fromAccount: 'A20260001',
    toAccount: 'B20260002',
    studentName: '',
  })
  assert.equal(toBExplicit.vault.A20260001.courses[0].source, 'manual', 'explicit manual provenance survives switching')
  const explicitMerged = mergeSyncedWithManual(
    [{ ...legacyCourse, source: 'manual' }],
    [structuredClone(legacyCourse)],
  )
  assert.equal(explicitMerged.length, 2, 'explicit manual rows remain protected after upgrade sync')
})

test('current-term primary HTTP/network failures plus an empty backup endpoint reject instead of falling back to a previous year', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T04:00:00Z') })
  t.after(() => t.mock.timers.reset())

  for (const kind of ['http500', 'network']) {
    const calls = []
    const fetchImpl = async (url, init = {}) => {
      const u = String(url)
      const body = typeof init.body === 'string' ? init.body : ''
      calls.push({ url: u, body })
      if (u.includes('xskbcx_cxXskbcxIndex.html')) return jsonRes(INDEX_HTML)
      if (u.includes('xskbcx_cxXsgrkb.html')) {
        if (kind === 'network') throw new Error('ECONNRESET_PRIMARY_ONLY')
        return jsonRes({}, { status: 500 })
      }
      if (u.includes('xskbcx_cxXsKb.html')) {
        const form = new URLSearchParams(body)
        if (form.get('xnm') === '2025' && form.get('xqm') === '3') {
          return jsonRes({ kbList: [{ kcmc: '往年课程', xqj: '1', jcs: '1-2', zcd: '1-16周', cdmc: 'A101' }] })
        }
        return jsonRes({ kbList: [] })
      }
      throw new Error(`Unexpected schedule request: ${u}`)
    }
    const client = new TeachingClient(fetchImpl)
    await assert.rejects(
      () => client.fetchSchedule(),
      err => {
        assert.equal(typeof err.message, 'string')
        assert.ok(err.message.length > 0)
        assert.ok(!err.message.includes('往年课程'))
        return true
      },
      `primary ${kind} + backup empty must reject`,
    )
    assert.ok(calls.some(call => call.url.includes('xskbcx_cxXsKb.html')), 'backup endpoint must be attempted')
    assert.ok(!calls.some(call => call.body.includes('xnm=2025')), 'must not fall back to previous-year courses')
  }
})

test('fetchGrades rejects HTTP/network failure on the primary grade endpoint followed by an empty backup endpoint', async () => {
  for (const kind of ['http500', 'network']) {
    const calls = []
    const fetchImpl = async url => {
      const u = String(url)
      calls.push(u)
      if (u.includes('cjcx_cxXsgrcj.html')) {
        if (kind === 'network') throw new Error('ECONNRESET_GRADE_PRIMARY')
        return jsonRes({}, { status: 500 })
      }
      if (u.includes('cjcx_cxDgXscj.html')) return jsonRes({ items: [] })
      throw new Error(`Unexpected grade request: ${u}`)
    }
    await assert.rejects(
      () => new TeachingClient(fetchImpl).fetchGrades(),
      err => {
        assert.equal(typeof err.message, 'string')
        assert.ok(err.message.length > 0)
        return true
      },
      `primary grade ${kind} + backup empty must reject`,
    )
    assert.ok(calls.some(u => u.includes('cjcx_cxXsgrcj.html')), 'primary grade endpoint must be attempted')
    assert.ok(calls.some(u => u.includes('cjcx_cxDgXscj.html')), 'backup grade endpoint must be attempted')
  }
})
