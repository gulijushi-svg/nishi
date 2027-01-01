import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import {
  BACKUP, STORAGE_KEY, emptyState, exampleState, readStoredState, restore, teachingScheduleUpdate, withoutSamples,
} from '../../pwa/data.js'
import { defaultTermStart } from '../../pwa/calendar.js'
import { createAppServer } from '../../pwa/server/index.mjs'

const sample = exampleState('2027-01-01')
const manual = { ...sample.courses[0], name: '自选课', source: 'manual' }
delete manual.sample
const note = { kind: '笔记', content: '保存这条记录', course: '自选课', due: '', done: false }

test('a healthy cache retains sample flags, manual provenance, duplicate rows and preferences', () => {
  const input = {
    ...sample, courses: [...sample.courses, manual, manual], notes: [...sample.notes, note],
    academicVault: { A: { courses: [manual], grades: [] } }, showWeekend: false, onboarded: true,
  }
  const saved = JSON.stringify(input)
  const clean = readStoredState(input, () => assert.fail('valid cache must remain writable'))
  assert.deepEqual(clean, input)
  assert.deepEqual(withoutSamples(clean).courses, [manual, manual])
  assert.deepEqual(withoutSamples(clean).notes, [note])
  assert.equal(JSON.stringify(input), saved)
})

test('startup salvages valid rows and guards corrupt local data, explicit import rejects broken records', () => {
  const input = {
    ...emptyState(), courses: [null, manual], notes: [note, null], grades: [false],
    academicVault: { A: { courses: [{ name: '缺少周次' }, manual], grades: [] } },
    termStart: '2026-02-30', weekCount: 0, periods: [null], unknownField: 1,
    exams: [null, { course: '英语', seat: 0, place: {} }, { course: '  ' }],
    notices: { tasks: [null, { key: 'work:1', title: '报告' }], changes: {} },
  }
  let damaged = false
  const recovered = readStoredState(input, () => { damaged = true })
  assert.ok(damaged)
  assert.deepEqual(recovered.courses, [manual])
  assert.deepEqual(recovered.notes, [note])
  assert.deepEqual(recovered.grades, [])
  assert.deepEqual(recovered.academicVault.A.courses, [manual])
  assert.deepEqual(recovered.periods, emptyState().periods)
  assert.equal(recovered.exams.length, 1)
  assert.equal(recovered.exams[0].seat, '0')
  assert.equal(recovered.exams[0].place, '')
  assert.deepEqual(recovered.notices.tasks.map(t => t.title), ['报告'])
  assert.deepEqual(recovered.notices.changes, [])
  assert.deepEqual(recovered.notices.notices, [])
  assert.equal('unknownField' in recovered, false)
  assert.throws(() => restore({ ...input, format: BACKUP }), /课程/)
})

test('an older backup with incomplete derived fields can be restored and opened again', () => {
  const restored = restore({
    ...emptyState(), format: BACKUP, notes: [note],
    exams: [{ course: '英语', seat: 12 }, null], notices: { tasks: null },
  })
  assert.deepEqual(restored.notices, emptyState().notices)
  assert.deepEqual(restored.exams, [
    { course: '英语', time: '', place: '', campus: '', seat: '12', examName: '' },
  ])
  assert.deepEqual(readStoredState(restored, () => assert.fail('valid after recovery')), restored)
})

test('damage confined to the hidden vault or top-level notices is reported while readable rows survive', () => {
  const cases = [
    ['vault null row', { academicVault: { A: { courses: [null, manual], grades: [] } } }],
    ['vault non-object', { academicVault: 'broken' }],
    ['vault non-array courses', { academicVault: { A: { courses: 'broken', grades: [] } } }],
    ['vault synced row', { academicVault: { A: { courses: [{ ...manual, source: 'teaching' }], grades: [] } } }],
    ['vault missing grades', { academicVault: { A: { courses: [] } } }],
    ['notices string', { notices: 'broken' }],
    ['notices null', { notices: null }],
    ['notices array', { notices: [] }],
  ]
  for (const [label, patch] of cases) {
    let damage = 0
    const recovered = readStoredState({ ...emptyState(), onboarded: true, ...patch }, () => { damage++ })
    assert.ok(damage > 0, label + ' must report damage')
    assert.ok(Array.isArray(recovered.academicVault ? Object.values(recovered.academicVault) : []), label)
    assert.ok(Array.isArray(recovered.notices.tasks), label)
  }

  let damage = 0
  const salvaged = readStoredState({
    ...emptyState(), onboarded: true,
    academicVault: { A: { courses: [null, manual], grades: [] } },
    notices: { tasks: [null, { key: 'work:1', title: '报告' }], changes: {}, notices: [] },
  }, () => { damage++ })
  assert.ok(damage > 0)
  assert.deepEqual(salvaged.academicVault.A.courses, [manual])
  assert.deepEqual(salvaged.notices.tasks.map(task => task.title), ['报告'])

  damage = 0
  const healthy = readStoredState({
    ...emptyState(), onboarded: true,
    academicVault: { A: { courses: [manual], grades: [] } },
    notices: { tasks: [], changes: [], notices: [], syncedAt: 0 },
  }, () => { damage++ })
  assert.equal(damage, 0)
  assert.deepEqual(healthy.academicVault.A.courses, [manual])
})

const require = createRequire(new URL('../../pwa/package.json', import.meta.url))
const { JSDOM, VirtualConsole } = require('jsdom')
const { buildSync } = require('esbuild')
const app = buildSync({
  absWorkingDir: fileURLToPath(new URL('../../pwa/', import.meta.url)),
  entryPoints: ['src/main.tsx'],
  bundle: true, write: false, platform: 'browser', format: 'iife',
  jsx: 'automatic', jsxImportSource: 'preact',
  loader: { '.css': 'empty', '.png': 'empty', '.webp': 'empty' },
  define: { 'import.meta.env.PROD': 'false' },
}).outputFiles[0].text

function mount(t, raw, { full = false, request, route = 'study' } = {}) {
  const errors = []
  const console = new VirtualConsole()
  console.on('jsdomError', error => errors.push(error.cause || error))
  const { window: w } = new JSDOM('<div id="app"></div>', {
    url: 'https://pwa.test/#' + route, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console,
  })
  t.after(() => {
    w.close()
    assert.deepEqual(errors.map(e => e.stack), [])
  })
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  w.scrollTo = w.HTMLElement.prototype.scrollTo = () => {}
  w.TextEncoder = TextEncoder
  w.fetch = async (url, init) => Response.json({ ok: true, ...await request?.(url, init) })
  w.localStorage.setItem(STORAGE_KEY, raw)
  const write = w.Storage.prototype.setItem
  w.Storage.prototype.setItem = function (key, value) {
    if (full && key === STORAGE_KEY) throw new w.DOMException('Storage full', 'QuotaExceededError')
    return write.call(this, key, value)
  }
  const wait = async fn => {
    const deadline = Date.now() + 4000
    while (Date.now() < deadline) {
      if (errors.length) throw errors[0]
      const result = fn()
      if (result) return result
      await delay(10)
    }
    assert.fail('Timed out waiting for ' + fn.toString())
  }
  const button = label => [...w.document.querySelectorAll('button')].find(el => el.textContent.includes(label))
  const click = async label => {
    const el = await wait(() => button(label))
    el.click()
    await delay(0)
  }
  let keepAlive
  const interval = w.setInterval.bind(w)
  w.setInterval = (fn, ms, ...args) => {
    if (ms === 15 * 60_000) keepAlive = fn
    return interval(fn, ms, ...args)
  }
  w.eval(app)
  return {
    w, wait, button, click, keepAlive: () => keepAlive,
    raw: () => w.localStorage.getItem(STORAGE_KEY),
    allowWrites: () => { full = false },
  }
}

test('a damaged cache remains untouched across startup and cancel, then saves only on confirmation', async t => {
  const raw = JSON.stringify({ ...emptyState(), onboarded: true, notes: [note, null] })
  const ui = mount(t, raw)
  await ui.wait(() => ui.w.document.body.textContent.includes(note.content))
  await ui.click('恢复保存')
  await ui.click('取消')
  assert.equal(ui.raw(), raw)
  await ui.click('恢复保存')
  await ui.click('确认覆盖')
  await ui.wait(() => ui.raw() !== raw)
  assert.deepEqual(JSON.parse(ui.raw()).notes, [note])
  assert.equal(ui.w.document.querySelector('.storage-notice'), null)
})

test('a truncated JSON document survives the first render and the offline demo', async t => {
  const raw = '{"courses":['
  const ui = mount(t, raw)
  await ui.wait(() => ui.button('恢复保存'))
  await ui.click('体验演示')
  await ui.wait(() => ui.w.document.querySelector('.stage .storage-notice'))
  assert.equal(ui.raw(), raw)
})

test('damage only in the hidden vault or top-level notices keeps the original cache protected', async t => {
  for (const [label, patch] of [
    ['vault', { academicVault: { A: { courses: [null], grades: [] } } }],
    ['vault grade type', { academicVault: { A: { courses: [manual], grades: [{ ...hiddenGrade, credit: [2] }] } } }],
    ['notices', { notices: 'broken' }],
  ]) {
    const raw = JSON.stringify({ ...emptyState(), onboarded: true, ...patch })
    const ui = mount(t, raw)
    await ui.wait(() => ui.button('恢复保存'))
    await delay(50)
    assert.equal(ui.raw(), raw, label + ' damage must not auto-overwrite original cache')
  }
})

test('a full browser store shows an actionable error and can retry the current state', async t => {
  const raw = JSON.stringify({ ...emptyState(), onboarded: true, notes: [note] })
  const ui = mount(t, raw, { full: true })
  await ui.click('重试保存')
  assert.ok(ui.button('重试保存'))
  assert.equal(ui.raw(), raw)
  ui.allowWrites()
  await ui.click('重试保存')
  await ui.wait(() => !ui.button('重试保存'))
  assert.deepEqual(JSON.parse(ui.raw()).notes, [note])
})

const sessions = connected => ({
  teaching: connected ? { connected, account: 'fixture-A' } : { connected: false },
  xuexitong: { connected: false }, water: { connected: false },
  wash: { connected: false }, pocket: { connected: false },
})
const cached = {
  ...emptyState(), onboarded: true, teachingAccount: 'fixture-A', courses: [manual], notes: [note],
  exams: [{ course: '保留这场考试', time: '2027-01-03 10:00' }],
  academicVault: { C: { courses: [manual], grades: [] } },
}
const service = (routes = {}) => async path => {
  if (path === '/api/bootstrap') return { accounts: sessions(true) }
  if (path in routes) return routes[path]()
  if (path === '/api/teaching/exams') return { exams: cached.exams }
  return {}
}

async function paste(ui, value) {
  if (!ui.w.document.querySelector('#cs-import-json')) await ui.click('粘贴 JSON 文本')
  const el = await ui.wait(() => ui.w.document.querySelector('#cs-import-json'))
  el.value = JSON.stringify(value)
  el.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  await ui.click('解析并导入')
}

test('profile refuses a different account, permits cancel and keeps other accounts when restoring legacy data', async t => {
  const ui = mount(t, JSON.stringify(cached), { route: 'profile', request: service() })
  await ui.wait(() => JSON.parse(ui.raw()).academicVault['fixture-A'])
  await ui.click('导入课表、成绩或备份')
  const backup = { ...emptyState(), format: BACKUP, teachingAccount: 'fixture-B', notes: [] }
  await paste(ui, backup)
  await ui.wait(() => ui.w.document.querySelector('.cs-error')?.textContent.includes('账号'))
  assert.deepEqual(JSON.parse(ui.raw()).notes, [note])
  assert.equal(ui.button('确认替换'), undefined)
  delete backup.teachingAccount
  await paste(ui, backup)
  await ui.click('取消')
  assert.deepEqual(JSON.parse(ui.raw()).notes, [note])
  await paste(ui, backup)
  await ui.click('确认替换')
  await ui.wait(() => JSON.parse(ui.raw()).notes.length === 0)
  const restored = JSON.parse(ui.raw())
  assert.equal(restored.teachingAccount, 'fixture-A')
  assert.deepEqual(restored.academicVault.C.courses, [manual])
})

test('unknown backup versions cannot fall through to a partial timetable import', async t => {
  const ui = mount(t, JSON.stringify(emptyState()))
  await ui.click('离线导入')
  await paste(ui, { ...cached, format: 'nishi-pwa/99' })
  await ui.wait(() => ui.w.document.querySelector('.cs-error')?.textContent.includes('版本'))
  assert.equal(JSON.parse(ui.raw()).onboarded, false)
  await paste(ui, { courses: [{ ...manual, weeks: [25] }] })
  await ui.wait(() => JSON.parse(ui.raw()).onboarded)
  assert.equal(JSON.parse(ui.raw()).weekCount, 25)
})

test('an older keepalive cannot restore a logged-out teaching session', async t => {
  const late = Promise.withResolvers()
  const ui = mount(t, JSON.stringify(cached), {
    route: 'accounts',
    request: service({
      '/api/teaching/keepalive': () => late.promise,
      '/api/teaching/logout': () => ({ accounts: sessions(false) }),
    }),
  })
  const logout = () => ui.w.document.querySelector('[aria-label="退出正方教务系统"]')
  await ui.wait(logout)
  const keepAlive = await ui.wait(() => ui.keepAlive())
  keepAlive()
  logout().click()
  await ui.wait(() => !logout())
  late.resolve({ alive: true, accounts: sessions(true) })
  await delay(100)
  assert.equal(Boolean(logout()), false)
})

test('manual timetable synchronization retains the server term start and length', async t => {
  const stale = { ...cached, termStart: '2026-08-24', weekCount: 16 }
  const ui = mount(t, JSON.stringify(stale), {
    route: 'schedule',
    request: service({
      '/api/teaching/schedule': () => ({
        courses: [{ ...manual, name: '教务课' }], xnm: 2026, term: 1,
        termStart: '2026-09-07', weekCount: 23, accounts: sessions(true),
      }),
    }),
  })
  await ui.wait(() => JSON.parse(ui.raw()).academicVault['fixture-A'])
  ui.w.document.querySelector('[aria-label="同步教务课表"]').click()
  await ui.wait(() => JSON.parse(ui.raw()).courses.length === 2)
  const saved = JSON.parse(ui.raw())
  assert.equal(saved.termStart, '2026-09-07')
  assert.equal(saved.weekCount, 23)
})

test('manual timetable synchronization applies metadata from the real schedule route', async t => {
  const mockFetch = async (url, init = {}) => {
    const u = String(url)
    const method = String(init.method || 'GET').toUpperCase()
    const body = typeof init.body === 'string' ? init.body : ''
    if (u.includes('login_slogin.html') && method === 'GET') {
      return new Response('<form><input name="csrftoken" value="token"><input name="mmsfjm" value="0"></form>', {
        headers: { 'set-cookie': 'JSESSIONID=REAL_ROUTE; Path=/jwglxt' },
      })
    }
    if (u.includes('login_slogin.html') && method === 'POST') {
      return new Response(null, { status: 302, headers: { location: '/jwglxt/xtgl/index_initMenu.html' } })
    }
    if (u.includes('index_initMenu.html')) return Response.json({ ok: true })
    if (u.includes('xskbcx_cxXskbcxIndex.html')) {
      return new Response('<select id="xnm"><option value="2026" selected>2026</option></select><select id="xqm"><option value="3" selected>1</option></select>')
    }
    if (u.includes('xskbcx_cxXsgrkb.html') || u.includes('xskbcx_cxXsKb.html')) {
      return Response.json({ kbList: [{ kcmc: '长学期课程', xqj: '1', jcs: '1-2', zcd: '1-23周', cdmc: 'A101' }] })
    }
    if (u.includes('kscx_cxXsksxxIndex.html')) return Response.json({ items: [] })
    throw new Error('unexpected upstream ' + u)
  }
  const server = createAppServer({ fetchImpl: mockFetch })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections?.()
    return new Promise(resolve => server.close(resolve))
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const login = await fetch(base + '/api/teaching/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ account: '20261234', password: 'pw' }),
  })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const loginJson = await login.json()
  assert.equal(loginJson.schedule.termStart, defaultTermStart(loginJson.schedule))
  assert.equal(loginJson.schedule.weekCount, 23)
  assert.equal(loginJson.schedule.termMetadataEstimated, true)
  assert.equal(loginJson.schedule.courses[0].name, '长学期课程')

  const local = {
    ...emptyState(), onboarded: true, teachingAccount: '20261234',
    termStart: '2026-08-24', weekCount: 16, courses: [{ ...manual, source: 'manual' }],
  }
  let bootstrapReady = false
  const ui = mount(t, JSON.stringify(local), {
    route: 'schedule',
    request: async (url, init = {}) => {
      const res = await fetch(base + url, {
        method: init.method || 'GET',
        headers: {
          ...(init.body ? { 'content-type': 'application/json' } : {}),
          Cookie: cookie,
        },
        body: init.body,
      })
      const data = await res.json()
      if (url === '/api/teaching/exams') bootstrapReady = true
      return data
    },
  })
  await ui.wait(() => bootstrapReady && ui.w.document.querySelector('[aria-label="同步教务课表"]'))
  await delay(30)
  ui.w.document.querySelector('[aria-label="同步教务课表"]').click()
  await ui.wait(() => JSON.parse(ui.raw()).courses.some(course => course.name === '长学期课程'))
  const saved = JSON.parse(ui.raw())
  assert.equal(saved.termStart, defaultTermStart(saved.teachingTerm))
  assert.equal(saved.weekCount, 23)
  assert.equal(saved.courses.some(course => course.name === '长学期课程'), true)
  assert.equal(saved.courses.some(course => course.name === '自选课'), true, 'manual course remains')
})

test('automatic exam synchronization never drops cached exams on partial or malformed success', async t => {
  for (const response of [{ exams: [], complete: false }, { exams: [null] }, { exams: [], partial: true }]) {
    const ui = mount(t, JSON.stringify(cached), {
      request: service({ '/api/teaching/exams': () => response }),
    })
    await ui.wait(() => JSON.parse(ui.raw()).academicVault['fixture-A'])
    await delay(50)
    assert.deepEqual(JSON.parse(ui.raw()).exams.map(exam => exam?.course), ['保留这场考试'])
    assert.match(ui.w.document.body.textContent, /保留上次考试缓存/)
  }
})

test('a local save merges an unseen field written by another tab', async t => {
  const localGrade = { title: '本页成绩', grade: '88', credit: 2, gradePoint: 3.5 }
  const ui = mount(t, JSON.stringify({ ...cached, termStart: '2026-09-07', weekCount: 18 }), { route: 'profile' })
  await ui.wait(() => ui.w.document.body.textContent.includes('学期与作息'))
  const remote = JSON.parse(ui.raw())
  remote.termStart = '2026-08-31'
  remote.weekCount = 22
  ui.w.localStorage.setItem(STORAGE_KEY, JSON.stringify(remote))

  await ui.click('导入课表、成绩或备份')
  await paste(ui, { grades: [localGrade] })
  await ui.wait(() => JSON.parse(ui.raw()).grades.length === 1)
  const saved = JSON.parse(ui.raw())
  assert.equal(saved.weekCount, 22, 'other tab term change must survive')
  assert.equal(saved.termStart, '2026-08-31')
  assert.deepEqual(saved.grades.map(row => row.title), ['本页成绩'], 'local import must survive')
})

test('a same-field conflict waits for the user and can keep this tab', async t => {
  const localGrade = { title: '本页成绩', grade: '88', credit: 2, gradePoint: 3.5 }
  const remoteGrade = { title: '另一页成绩', grade: '91', credit: 2, gradePoint: 3.7 }
  const ui = mount(t, JSON.stringify(cached), { route: 'profile' })
  await ui.wait(() => ui.w.document.body.textContent.includes('学期与作息'))
  const remote = JSON.parse(ui.raw())
  remote.grades = [remoteGrade]
  ui.w.localStorage.setItem(STORAGE_KEY, JSON.stringify(remote))

  await ui.click('导入课表、成绩或备份')
  await paste(ui, { grades: [localGrade] })
  await ui.wait(() => ui.button('保留本页'))
  assert.deepEqual(JSON.parse(ui.raw()).grades.map(row => row.title), ['另一页成绩'], 'conflict must not overwrite remotely yet')
  ui.button('保留本页').click()
  await ui.wait(() => JSON.parse(ui.raw()).grades[0]?.title === '本页成绩')
  assert.equal(ui.w.document.querySelector('.storage-conflict'), null)
})

test('a same-field conflict can adopt the other tab', async t => {
  const localGrade = { title: '本页成绩', grade: '88', credit: 2, gradePoint: 3.5 }
  const remoteGrade = { title: '另一页成绩', grade: '91', credit: 2, gradePoint: 3.7 }
  const ui = mount(t, JSON.stringify(cached), { route: 'profile' })
  await ui.wait(() => ui.w.document.body.textContent.includes('学期与作息'))
  const remote = JSON.parse(ui.raw())
  remote.grades = [remoteGrade]
  ui.w.localStorage.setItem(STORAGE_KEY, JSON.stringify(remote))

  await ui.click('导入课表、成绩或备份')
  await paste(ui, { grades: [localGrade] })
  await ui.wait(() => ui.button('采用另一页'))
  ui.button('采用另一页').click()
  await ui.wait(() => ui.w.document.querySelector('.storage-conflict') === null)
  assert.deepEqual(JSON.parse(ui.raw()).grades.map(row => row.title), ['另一页成绩'])
})

const hiddenGrade = { title: '数学', grade: '90', credit: 3, gradePoint: null }
const packVault = academicVault => ({ ...emptyState(), format: BACKUP, teachingAccount: 'fixture-A', academicVault })

test('explicit restore rejects broken hidden records, while startup recovers only valid manual rows', () => {
  const owner = 'hidden-fixture'
  const intact = { courses: [manual], grades: [hiddenGrade] }
  const broken = [
    null, { courses: [] }, { courses: 'bad', grades: [] }, { courses: [null], grades: [] },
    ...[
      { source: 'teaching' }, { source: 'other' }, { sample: true }, { weeks: [] },
      { dayOfWeek: [1] }, { startPeriod: true }, { weeks: [[1], 2] }, { teacher: {} },
    ].map(fields => ({ courses: [{ ...manual, ...fields }], grades: [] })),
    ...[
      { grade: false }, { grade: [91, 92] }, { grade: {} }, { credit: [2] },
      { gradePoint: [3.1] }, { credit: -1 }, { source: 'teaching' },
    ].map(fields => ({ courses: [], grades: [{ ...hiddenGrade, ...fields }] })),
  ]
  for (const entry of broken) {
    const backup = packVault({ other: intact, [owner]: entry })
    const raw = JSON.stringify(backup)
    assert.throws(() => restore(backup), err => /备份.*损坏/.test(err.message) && !err.message.includes(owner))
    let damaged = false
    const recovered = readStoredState(backup, () => { damaged = true })
    assert.equal(damaged, true)
    assert.deepEqual(recovered.academicVault.other, intact)
    assert.deepEqual(recovered.academicVault[owner] ?? {}, entry ? { courses: [], grades: [] } : {})
    assert.equal(JSON.stringify(backup), raw)
  }
})

test('healthy legacy vaults accept numeric grades, text weeks and manual records without source tags', () => {
  const course = { name: '旧手填课', dayOfWeek: '3', startPeriod: '2', endPeriod: '4' }
  const backup = packVault({ other: {
    courses: [{ ...course, weeksText: '1-3周' }, { ...course, weeks: ['1', '3'] }, { ...course, weeks: '1-4周' }],
    grades: [hiddenGrade, { title: '数字成绩', grade: 92, credit: '2.0' }, { title: '等级成绩', grade: '合格', credit: 1, gradePoint: '0.0' }],
  } })
  const parsed = restore(backup).academicVault.other
  assert.deepEqual(parsed.courses.map(c => c.weeks), [[1, 2, 3], [1, 3], [1, 2, 3, 4]])
  assert.deepEqual(parsed.grades.map(g => [g.grade, g.credit, g.gradePoint]), [['90', 3, null], ['92', 2, null], ['合格', 1, 0]])
  const cache = readStoredState(backup, () => assert.fail('legacy rows are valid'))
  assert.deepEqual(cache.academicVault.other, parsed)
})

test('the import sheet blocks a damaged vault before confirmation and preserves the other account', async t => {
  const owner = 'hidden-fixture'
  const intact = { courses: [manual], grades: [hiddenGrade] }
  const local = { ...cached, academicVault: { [owner]: intact } }
  const ui = mount(t, JSON.stringify(local), { route: 'profile', request: service() })
  await ui.wait(() => JSON.parse(ui.raw()).academicVault['fixture-A'])
  await ui.click('导入课表、成绩或备份')
  const before = ui.raw()
  await paste(ui, packVault({ [owner]: { courses: [null], grades: [] } }))
  const error = await ui.wait(() => ui.w.document.querySelector('.cs-error'))
  assert.match(error.textContent, /备份.*损坏/)
  assert.equal(error.textContent.includes(owner), false)
  assert.equal(ui.button('确认替换'), undefined)
  assert.equal(ui.raw(), before)
  await paste(ui, packVault({ B: intact }))
  await ui.click('确认替换')
  await ui.wait(() => JSON.parse(ui.raw()).notes.length === 0)
  const saved = JSON.parse(ui.raw())
  assert.deepEqual(saved.academicVault.B, intact)
  assert.deepEqual(saved.academicVault[owner], intact)
})

const savedTerm = { ...cached, teachingTerm: { xnm: 2026, term: 1 }, termStart: '2026-08-31', weekCount: 22 }
const estimate = {
  ...savedTerm.teachingTerm, termStart: '2026-09-07', weekCount: 18, termMetadataEstimated: true,
  courses: [{ ...manual, name: '教务课', weeks: [1, 16] }],
}

test('same-term estimates preserve the chosen calendar and extend it for late courses', () => {
  const applied = fields => {
    const { patch, week } = teachingScheduleUpdate(savedTerm, { ...estimate, ...fields }, '', '2026-09-14')
    return [patch.termStart, patch.weekCount, week]
  }
  assert.deepEqual(applied({}), ['2026-08-31', 22, 3])
  assert.deepEqual(applied({ courses: [{ ...manual, weeks: [1, 24] }] }), ['2026-08-31', 24, 3])
  assert.deepEqual(applied({ termMetadataEstimated: false, termStart: '2026-08-24' }), ['2026-08-24', 18, 4])
  assert.deepEqual(applied({ termMetadataEstimated: false }), ['2026-09-07', 18, 2])
})

test('reconnecting for a new term uses the new length and covers retained manual courses', async t => {
  const schedule = { ...estimate, term: 2, termStart: '2027-03-01' }
  for (const [lastWeek, expected] of [[8, 18], [25, 25]]) {
    const local = { ...savedTerm, courses: [{ ...manual, weeks: [1, lastWeek] }], weekCount: Math.max(22, lastWeek) }
    const ui = mount(t, JSON.stringify(local), {
      route: 'profile',
      request: async path => {
        if (path === '/api/bootstrap') return { accounts: sessions(false) }
        if (path === '/api/teaching/login') return { accounts: sessions(true), schedule }
        return { exams: [] }
      },
    })
    await ui.click('登录教务')
    const form = await ui.wait(() => ui.w.document.querySelector('form.cs-teaching-login'))
    for (const [selector, value] of [['[autocomplete="username"]', 'fixture-A'], ['[type="password"]', 'mock-only']]) {
      const input = form.querySelector(selector)
      input.value = value
      input.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
    }
    await delay(0)
    form.querySelector('button[type="submit"]').click()
    await ui.wait(() => JSON.parse(ui.raw()).courses.some(c => c.name === '教务课'))
    const saved = JSON.parse(ui.raw())
    assert.deepEqual([saved.termStart, saved.weekCount], ['2027-03-01', expected])
    assert.deepEqual(saved.courses.filter(c => c.source === 'manual'), local.courses)
  }
})

test('an estimated startup schedule respects edits made while the request was in flight', async t => {
  const late = Promise.withResolvers()
  let requested = false
  const ui = mount(t, JSON.stringify({ ...savedTerm, courses: [] }), {
    route: 'profile',
    request: service({ '/api/teaching/schedule': () => { requested = true; return late.promise } }),
  })
  await ui.wait(() => requested)
  await ui.click('学期与作息')
  for (const [type, value] of [['date', '2026-08-24'], ['number', '24']]) {
    const el = await ui.wait(() => ui.w.document.querySelector('input[type=' + type + ']'))
    el.value = value
    el.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  }
  await ui.click('保存学期与作息')
  await ui.wait(() => JSON.parse(ui.raw()).weekCount === 24)
  late.resolve(estimate)
  await ui.wait(() => JSON.parse(ui.raw()).courses.some(row => row.name === '教务课'))
  assert.equal(JSON.parse(ui.raw()).termStart, '2026-08-24')
  assert.equal(JSON.parse(ui.raw()).weekCount, 24)
})

test('clear, restore and account switches in another tab fence off delayed exam writes', async t => {
  for (const next of [null, { ...cached, generation: 'restored' }, { ...cached, teachingAccount: 'fixture-B' }]) {
    const late = Promise.withResolvers()
    let requested = false
    const ui = mount(t, JSON.stringify(cached), {
      request: service({ '/api/teaching/exams': () => { requested = true; return late.promise } }),
    })
    await ui.wait(() => requested && JSON.parse(ui.raw()).academicVault['fixture-A'])
    const raw = next && JSON.stringify(next)
    if (!raw) ui.w.localStorage.removeItem(STORAGE_KEY)
    else ui.w.localStorage.setItem(STORAGE_KEY, raw)
    late.resolve({ exams: [{ course: '过期响应' }] })
    await ui.wait(() => ui.button('重新加载'))
    assert.equal(ui.raw(), raw)
  }
})

test('clearing the active page prevents stale exams from coming back on resume', async t => {
  let count = 0
  const ui = mount(t, JSON.stringify(cached), {
    route: 'profile',
    request: service({ '/api/teaching/exams': () => { count++; return { exams: cached.exams } } }),
  })
  await ui.wait(() => JSON.parse(ui.raw()).examsSyncedAt)
  await ui.click('清空本地所有数据')
  await ui.click('确认清空')
  await ui.wait(() => !JSON.parse(ui.raw()).onboarded)
  ui.w.dispatchEvent(new ui.w.Event('online'))
  ui.w.dispatchEvent(new ui.w.Event('pageshow'))
  await delay(100)
  assert.equal(count, 1)
  assert.deepEqual(JSON.parse(ui.raw()).exams, [])
})

test('foreground recovery rechecks the session, coalesces events, and never submits credentials', async t => {
  let boot = 0, exams = 0, login = 0
  const ui = mount(t, JSON.stringify(cached), {
    route: 'home',
    request: async path => {
      if (path === '/api/bootstrap') { boot++; return { accounts: sessions(true) } }
      if (path.endsWith('/login')) login++
      if (path === '/api/teaching/exams') {
        exams++
        return { exams: [{ ...cached.exams[0], place: '教室' + exams }] }
      }
      return {}
    },
  })
  const signal = () => {
    ui.w.dispatchEvent(new ui.w.Event('focus'))
    ui.w.document.dispatchEvent(new ui.w.Event('visibilitychange'))
    ui.w.dispatchEvent(new ui.w.Event('pageshow'))
    ui.w.dispatchEvent(new ui.w.Event('online'))
  }
  await ui.wait(() => JSON.parse(ui.raw()).examsSyncedAt)
  const stamp = JSON.parse(ui.raw()).examsSyncedAt
  signal()
  await delay(30)
  assert.deepEqual([boot, exams], [1, 1])
  ui.w.Date.now = () => stamp + 31 * 60_000
  signal()
  await ui.wait(() => JSON.parse(ui.raw()).exams[0].place === '教室2')
  assert.ok(JSON.parse(ui.raw()).examsSyncedAt > stamp)
  assert.deepEqual([boot, exams, login], [2, 2, 0])
})
