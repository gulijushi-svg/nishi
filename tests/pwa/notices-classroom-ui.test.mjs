import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

// JSDOM + esbuild bundle of NoticesPage and ClassroomPage directly.
// No real network, SMS, login or order calls are ever made: w.fetch throws on any
// path other than POST /api/teaching/classroom/query, which is served by test stubs.
const require = createRequire(new URL('../../pwa/package.json', import.meta.url))
const { JSDOM, VirtualConsole } = require('jsdom')
const { buildSync } = require('esbuild')

const pwaDir = fileURLToPath(new URL('../../pwa/', import.meta.url))

const bundle = buildSync({
  absWorkingDir: pwaDir,
  stdin: {
    contents: `
      import { render } from 'preact'
      import { NoticesPage, parseDeadlineMs } from './src/views/academic/NoticesPage.tsx'
      import { ClassroomPage } from './src/views/academic/ClassroomPage.tsx'
      window.__mountNotices = (props) => render(<NoticesPage {...props} />, document.getElementById('app'))
      window.__mountClassroom = (props) => render(<ClassroomPage {...props} />, document.getElementById('app'))
      window.__unmount = () => render(null, document.getElementById('app'))
      window.__parseDeadlineMs = parseDeadlineMs
    `,
    resolveDir: pwaDir,
    loader: 'tsx',
  },
  bundle: true, write: false, format: 'iife', platform: 'browser',
  jsx: 'automatic', jsxImportSource: 'preact',
  loader: { '.css': 'empty' },
  define: { 'import.meta.env.PROD': 'false' },
}).outputFiles[0].text

const makeState = (overrides = {}) => ({
  version: 2,
  termStart: '2026-09-07',
  weekCount: 20,
  periods: [
    { start: '08:10', end: '08:55' }, { start: '09:05', end: '09:50' },
    { start: '10:10', end: '10:55' }, { start: '11:05', end: '11:50' },
    { start: '12:20', end: '13:05' }, { start: '13:05', end: '13:50' },
    { start: '14:10', end: '14:55' }, { start: '15:05', end: '15:50' },
    { start: '16:10', end: '16:55' }, { start: '17:05', end: '17:50' },
    { start: '18:30', end: '19:15' }, { start: '19:25', end: '20:10' },
    { start: '20:20', end: '21:05' },
  ],
  courses: [],
  notes: [],
  grades: [],
  notices: { tasks: [], changes: [], notices: [], syncedAt: 0 },
  electricity: { account: '', rooms: [], fetchedAt: 0, threshold: 10 },
  parcels: [],
  doneTaskKeys: [],
  starredWater: '',
  starredWash: [],
  studentName: '',
  showWeekend: true,
  demo: false,
  onboarded: true,
  ...overrides,
})

const makeAccounts = ({ xxt = false, teaching = false } = {}) => ({
  teaching: { connected: teaching, account: teaching ? '20260001' : undefined },
  xuexitong: { connected: xxt, account: xxt ? '13800138000' : undefined },
  water: { connected: false },
  wash: { connected: false },
  pocket: { connected: false },
})

const task = (key, over = {}) => ({
  key, kind: '作业', courseName: '高等数学', title: `任务 ${key}`,
  deadline: '', notSubmitted: true, reminderCount: 1, timeText: '', url: '', ...over,
})

async function mountHarness(t) {
  const errors = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', err => errors.push(err.cause || err))
  const { window: w } = new JSDOM('<div id="app"></div>', {
    url: 'https://pwa.test/',
    pretendToBeVisual: true,
    runScripts: 'outside-only',
    virtualConsole: vc,
  })
  t.after(() => {
    try { w.__unmount() } catch { /* ignore */ }
    w.close()
    assert.deepEqual(errors.map(e => e?.stack || String(e)), [])
  })

  w.scrollTo = w.HTMLElement.prototype.scrollTo = () => {}
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  w.TextEncoder = TextEncoder

  const requests = []
  const unexpected = []
  let queryHandler = async () => ({ groups: [] })
  w.fetch = async (url, init = {}) => {
    if (url !== '/api/teaching/classroom/query') {
      const err = new Error(`Unexpected network request: ${url}`)
      unexpected.push(url)
      errors.push(err)
      throw err
    }
    const body = init.body ? JSON.parse(init.body) : undefined
    const index = requests.length
    requests.push({ url, body })
    const payload = await queryHandler(body, index)
    return Response.json({ ok: true, ...payload })
  }

  w.eval(bundle)

  const $ = sel => w.document.querySelector(sel)
  const $$ = sel => [...w.document.querySelectorAll(sel)]
  const buttons = () => $$('button')
  const byText = text => buttons().find(b => b.textContent.includes(text))
  const byLabel = label => {
    if (label instanceof RegExp) return $$('[aria-label]').find(el => label.test(el.getAttribute('aria-label')))
    return $(`[aria-label="${label}"]`)
  }
  const wait = async (fn, label) => {
    for (let i = 0; i < 200; i++) {
      if (unexpected.length) throw new Error(`Unexpected fetch attempted: ${unexpected.join(', ')}`)
      if (errors.length) throw errors[0]
      const v = fn()
      if (v) return v
      await delay(10)
    }
    assert.fail('Timed out waiting for ' + label)
  }
  const click = async elOrFinder => {
    const el = typeof elOrFinder === 'function' ? await wait(elOrFinder, String(elOrFinder)) : elOrFinder
    assert.ok(el, 'Expected element to click')
    el.click()
    await delay(20)
  }
  const input = async (el, value) => {
    el.value = value
    el.dispatchEvent(new w.Event('input', { bubbles: true }))
    await delay(20)
  }

  return {
    w, $, $$, buttons, byText, byLabel, wait, click, input, requests,
    setQueryHandler: fn => { queryHandler = fn },
    mountNotices: props => w.__mountNotices(props),
    mountClassroom: props => w.__mountClassroom(props),
    parseDeadlineMs: (text, now) => w.__parseDeadlineMs(text, now),
  }
}

test('parseDeadlineMs handles ISO, slash, Chinese date, relative day and weekday strings', async t => {
  const h = await mountHarness(t)
  const now = new Date(2026, 11, 27, 12, 0, 0) // 2026-12-27 Sunday
  assert.equal(h.parseDeadlineMs('2026-12-30 18:30', now), new Date(2026, 11, 30, 18, 30).getTime())
  assert.equal(h.parseDeadlineMs('2026/12/30 09:05', now), new Date(2026, 11, 30, 9, 5).getTime())
  // Nearest year inference: Dec 28 from Dec 27 -> 2026
  assert.equal(h.parseDeadlineMs('12月28日 23:00', now), new Date(2026, 11, 28, 23, 0).getTime())
  // Nearest year inference: Jan 3 from Dec 27 -> next year (2027)
  assert.equal(h.parseDeadlineMs('1月3日', now), new Date(2027, 0, 3, 23, 59).getTime())
  assert.equal(h.parseDeadlineMs('今天 20:00', now), new Date(2026, 11, 27, 20, 0).getTime())
  assert.equal(h.parseDeadlineMs('明天', now), new Date(2026, 11, 28, 23, 59).getTime())
  assert.equal(h.parseDeadlineMs('后天 12:00', now), new Date(2026, 11, 29, 12, 0).getTime())
  // 周一 from Sunday Dec 27 -> tomorrow Dec 28
  assert.equal(h.parseDeadlineMs('周一 10:00', now), new Date(2026, 11, 28, 10, 0).getTime())
  assert.equal(h.parseDeadlineMs('星期日 09:30', now), new Date(2026, 11, 27, 9, 30).getTime())
  assert.equal(h.parseDeadlineMs('长期有效', now), null)
  assert.equal(h.parseDeadlineMs('', now), null)
})

test('NoticesPage unauthenticated: clean login card, no search/segmented, password eye toggle and login callback', async t => {
  const h = await mountHarness(t)
  const calls = { login: [], back: 0 }
  const state = makeState({ notices: { tasks: [task('a')], changes: [], notices: [], syncedAt: 0 } })
  h.mountNotices({
    state, accounts: makeAccounts({ xxt: false }), onBack: () => { calls.back++ },
    onLoginXuexitong: async (a, p) => { calls.login.push([a, p]) },
    onLogoutXuexitong: async () => {}, onRefreshNotices: async () => {},
    onImportBackupSchedule: async () => {}, onToggleTaskDone: () => {},
    onApplyChange: () => {}, onToast: () => {},
  })
  await delay(20)

  assert.ok(h.$('.sub-view > .sub-header'))
  assert.ok(h.$('.sub-view > .sub-pad .xxt-login-card'))
  assert.equal(h.$('.search-bar'), null)
  assert.equal(h.$('.seg-track'), null)
  assert.equal(h.$('.xxt-filter-chip'), null)

  const primaryBtns = h.$$('.btn.primary')
  assert.equal(primaryBtns.length, 1)
  assert.equal(primaryBtns[0].textContent, '登录并同步通知')

  const acct = h.byLabel('学习通账号')
  const pwd = h.byLabel('学习通密码')
  assert.equal(pwd.getAttribute('type'), 'password')

  await h.click(h.byLabel('显示密码'))
  assert.equal(h.byLabel('学习通密码').getAttribute('type'), 'text')
  await h.click(h.byLabel('隐藏密码'))
  assert.equal(h.byLabel('学习通密码').getAttribute('type'), 'password')

  await h.input(h.byLabel('学习通账号'), '13800138000')
  await h.input(h.byLabel('学习通密码'), 'secret-pass')
  await h.click(() => h.byText('登录并同步通知'))
  assert.deepEqual(calls.login, [['13800138000', 'secret-pass']])
  assert.equal(h.requests.length, 0)
})

test('NoticesPage connected: circular check button, completed folded, filters, urgency and callbacks', async t => {
  const h = await mountHarness(t)
  const now = Date.now()
  const state = makeState({
    doneTaskKeys: ['done-1'],
    notices: {
      tasks: [
        task('done-1', { title: '已交作业', deadline: '2020-01-01 10:00' }),
        task('open-late', { title: '未来一周作业', deadline: new Date(now + 5 * 86400000).toISOString().slice(0, 10) + ' 23:00' }),
        task('open-overdue', { title: '补交作业', deadline: '2020-01-01 10:00' }),
        task('open-today', { title: '今晚截止作业', deadline: '今天 23:59', url: 'https://example.test/n/1' }),
      ],
      changes: [{
        noticeId: 'n1', kind: 'MOVE', kindLabel: '调课', courseName: '大学英语',
        toDay: 3, toStartPeriod: 3, toEndPeriod: 4, place: '行知楼 302', excerpt: '调至周三三四节', timeText: '本周',
      }],
      notices: [{ id: 'raw1', title: '期末考试安排通知', content: '请查看附件', sender: '教务处', timeText: '昨天', unread: true, category: '', deadline: '', attachmentName: '', attachmentUrl: '' }],
      syncedAt: now,
    },
  })

  const calls = { toggled: [], applied: [], refresh: 0, logout: 0, importBackup: 0, toasts: [] }
  const props = {
    state, accounts: makeAccounts({ xxt: true }), onBack: () => {},
    onLoginXuexitong: async () => {},
    onLogoutXuexitong: async () => { calls.logout++ },
    onRefreshNotices: async () => { calls.refresh++; throw new h.w.Error('网络暂不可用') },
    onImportBackupSchedule: async () => { calls.importBackup++ },
    onToggleTaskDone: k => calls.toggled.push(k),
    onApplyChange: ch => calls.applied.push(ch),
    onToast: (msg, err) => calls.toasts.push([msg, err]),
  }
  h.mountNotices(props)
  await delay(30)

  // Only one 退出 button, sync icon button, import soft button
  assert.equal(h.byText('退出').textContent, '退出')
  assert.ok(h.$('button[aria-label="同步学习通通知"]'))
  assert.equal(h.byText('导入学习通课表')?.tagName, 'BUTTON')
  assert.equal(h.$('.search-bar'), null)

  // Open task order: overdue -> today -> future (not NaN scrambled)
  const group = h.$('.xxt-task-group')
  const titles = [...group.querySelectorAll('.notice-task-title')].map(el => el.textContent)
  assert.deepEqual(titles, ['补交作业', '今晚截止作业', '未来一周作业'])
  assert.ok(group.textContent.includes('已逾期'))
  assert.ok(group.textContent.includes('今天截止'))
  assert.ok(group.querySelector('a[href="https://example.test/n/1"]'))

  // Completed task is inside closed fold-wrap
  const fold = h.$('.fold-wrap')
  assert.ok(fold)
  assert.equal(fold.classList.contains('open'), false)
  assert.ok(h.$('.fold-wrap button[aria-label="标为未完成"]'))

  // Circular 标记完成 button calls onToggleTaskDone
  const firstCheck = h.$('.xxt-task-group button[aria-label="标记完成"]')
  assert.ok(firstCheck.classList.contains('notice-check-btn'))
  await h.click(firstCheck)
  assert.deepEqual(calls.toggled, ['open-overdue'])

  // Expand completed fold, click 标为未完成
  await h.click(() => h.byText('已完成 1 项'))
  assert.equal(h.$('.fold-wrap').classList.contains('open'), true)
  await h.click(h.$('.fold-wrap button[aria-label="标为未完成"]'))
  assert.deepEqual(calls.toggled, ['open-overdue', 'done-1'])

  // Filter chips: 未完成 / 已完成 / 全部
  const openChip = h.$$('.xxt-filter-chip').find(b => b.textContent.includes('未完成'))
  assert.equal(openChip.getAttribute('aria-pressed'), 'false')
  await h.click(openChip)
  assert.equal(openChip.getAttribute('aria-pressed'), 'true')
  assert.equal(h.$('.xxt-fold-toggle'), null)

  const doneChip = h.$$('.xxt-filter-chip').find(b => b.textContent.trim().startsWith('已完成'))
  await h.click(doneChip)
  assert.equal(h.$('.xxt-task-group').textContent.includes('已交作业'), true)

  await h.click(() => h.$$('.xxt-filter-chip').find(b => b.textContent.includes('全部')))

  // Apply change preserves onApplyChange(ch)
  await h.click(() => h.byText('应用到课表'))
  assert.equal(calls.applied.length, 1)
  assert.equal(calls.applied[0].courseName, '大学英语')

  // Sync icon: wrapped in try/catch, error surfaces via onToast without unhandled rejection
  await h.click(h.byLabel('同步学习通通知'))
  assert.equal(calls.refresh, 1)
  assert.deepEqual(calls.toasts.at(-1), ['网络暂不可用', true])

  await h.click(h.byText('导入学习通课表'))
  assert.equal(calls.importBackup, 1)
  await h.click(h.byText('退出'))
  assert.equal(calls.logout, 1)
  assert.equal(h.requests.length, 0)
})

test('ClassroomPage unauthenticated: no fetch calls, tonal prompt with one primary login button', async t => {
  const h = await mountHarness(t)
  let loginOpened = 0
  h.mountClassroom({
    state: makeState(), accounts: makeAccounts({ teaching: false }),
    onBack: () => {}, onOpenTeachingLogin: () => { loginOpened++ }, onToast: () => {},
  })
  await delay(450)
  assert.equal(h.requests.length, 0)
  const primary = h.$$('.btn.primary')
  assert.equal(primary.length, 1)
  assert.equal(primary[0].textContent, '登录教务查询空教室')
  await h.click(primary[0])
  assert.equal(loginOpened, 1)
  assert.equal(h.requests.length, 0)
})

test('ClassroomPage auto-query, exact request fields, debounce on weekday chip and stale response protection', async t => {
  const h = await mountHarness(t)
  const deferreds = []
  h.setQueryHandler((_body, idx) => new Promise(resolve => {
    deferreds[idx] = resolve
  }))

  const roomGroup = (buildingName, roomName, seats = 60) => ({
    groups: [{ buildingName, count: 1, rooms: [{ id: roomName, name: roomName, seats, category: '普通教室', campusName: '东校区' }] }],
  })

  h.mountClassroom({
    state: makeState(), accounts: makeAccounts({ teaching: true }),
    onBack: () => {}, onOpenTeachingLogin: () => {}, onToast: (m) => { throw new Error('Unexpected toast ' + m) },
  })

  await h.wait(() => h.requests.length === 1, 'mount auto-query')
  assert.equal(h.requests[0].url, '/api/teaching/classroom/query')
  const b0 = h.requests[0].body
  assert.deepEqual(Object.keys(b0).sort(), ['campusId', 'periods', 'regularOnly', 'week', 'weekday'])
  assert.equal(typeof b0.campusId, 'string')
  assert.equal(typeof b0.week, 'number')
  assert.equal(typeof b0.weekday, 'number')
  assert.ok(Array.isArray(b0.periods) && b0.periods.every(n => typeof n === 'number'))
  assert.equal(typeof b0.regularOnly, 'boolean')
  assert.deepEqual(b0.periods, [1, 2])
  assert.equal(b0.regularOnly, true)

  // Crafted controls instead of <select> or native checkbox
  assert.equal(h.$$('select').length, 0)
  assert.equal(h.$$('input[type="checkbox"]').length, 0)
  assert.equal(h.$$('.day-chip').length, 7)
  assert.equal(h.$$('.classroom-campus-chip').length, 3)
  assert.ok(h.$('.ui-switch[role="switch"]'))
  assert.ok(h.$('.period-chip.on'))

  // Friday may already be selected when the suite runs.
  const targetDay = b0.weekday === 5 ? 4 : 5
  await h.click(h.byLabel(targetDay === 4 ? '星期四' : '星期五'))
  assert.equal(h.requests.length, 1, 'debounce must prevent immediate request')
  await h.wait(() => h.requests.length === 2, 'debounced second query')
  assert.equal(h.requests[1].body.weekday, targetDay)
  assert.deepEqual(h.requests[1].body.periods, [1, 2])

  // Resolve NEWER request (#1) first, then OLDER request (#0)
  deferreds[1](roomGroup('二号教学楼', 'B203', 80))
  await h.wait(() => h.$('.room-grid')?.textContent.includes('B203'), 'newer results rendered')

  deferreds[0](roomGroup('一号教学楼', 'A101', 80))
  await delay(50)
  assert.ok(h.$('.room-grid')?.textContent.includes('B203'), 'newer results must remain')
  assert.equal(h.$('.room-grid')?.textContent.includes('A101'), false, 'stale response must be ignored')
})

test('ClassroomPage togglePeriod never goes below 1 selected', async t => {
  const h = await mountHarness(t)
  h.setQueryHandler(async () => ({ groups: [] }))
  h.mountClassroom({
    state: makeState(), accounts: makeAccounts({ teaching: true }),
    onBack: () => {}, onOpenTeachingLogin: () => {}, onToast: () => {},
  })
  await h.wait(() => h.requests.length === 1, 'initial query')

  // Initially [1,2]. Turn off 2 -> [1]. Then click 1 -> must stay selected!
  await h.click(() => h.$$('.period-chip').find(el => el.textContent.trim() === '2'))
  assert.deepEqual(h.$$('.period-chip.on').map(el => el.textContent.trim()), ['1'])
  await h.click(() => h.$$('.period-chip').find(el => el.textContent.trim() === '1'))
  assert.deepEqual(h.$$('.period-chip.on').map(el => el.textContent.trim()), ['1'], 'last selected period cannot be deselected')

  // Toggle off selected chips until only 1 survives (at most 13 iterations)
  let guard = 0
  while (h.$$('.period-chip.on').length > 1 && guard++ < 30) {
    await h.click(h.$$('.period-chip.on')[0])
  }
  assert.equal(h.$$('.period-chip.on').length, 1)
  const survivor = h.$$('.period-chip.on')[0]
  await h.click(survivor)
  assert.equal(h.$$('.period-chip.on').length, 1, 'never goes to 0 periods')
  await h.wait(() => h.requests.at(-1).body.periods.length >= 1, 'all queries have >=1 period')
  assert.ok(h.requests.every(r => r.body.periods.length >= 1))

  // Empty state action buttons: 扩大到全天节次 and 取消只看普通教室
  assert.ok(h.byText('扩大到全天节次'))
  assert.ok(h.byText('取消只看普通教室'))
  await h.click(h.byText('扩大到全天节次'))
  await h.wait(() => h.requests.at(-1).body.periods.length === 13, 'expanded to all 13 periods query')
  await h.click(h.byText('取消只看普通教室'))
  await h.wait(() => h.requests.at(-1).body.regularOnly === false, 'regularOnly false query')
})

test('ClassroomPage client-side 座位 ≥ 60 and building chips filter without new requests; campus & week controls', async t => {
  const h = await mountHarness(t)
  h.setQueryHandler(async () => ({
    groups: [
      { buildingName: '一号教学楼', count: 2, rooms: [
        { id: 'r1', name: 'A101', seats: 40, category: '普通教室', campusName: '西校区' },
        { id: 'r2', name: 'A201', seats: 90, category: '普通教室', campusName: '西校区' },
      ] },
      { buildingName: '二号教学楼', count: 1, rooms: [
        { id: 'r3', name: 'B101', seats: 120, category: '普通教室', campusName: '东校区' },
      ] },
    ],
  }))

  h.mountClassroom({
    state: makeState(), accounts: makeAccounts({ teaching: true }),
    onBack: () => {}, onOpenTeachingLogin: () => {}, onToast: () => {},
  })
  const allRoomText = () => h.$$('.room-grid').map(el => el.textContent).join('|')
  await h.wait(() => allRoomText().includes('A101'), 'rooms loaded')
  assert.ok(h.$('.sub-view').textContent.includes('共 3 间空教室'))

  const countBefore = h.requests.length
  await h.click(() => h.byText('座位 ≥ 60'))
  assert.equal(h.requests.length, countBefore, '座位 ≥ 60 is pure client-side filter')
  assert.equal(allRoomText().includes('A101'), false, '40-seat room filtered out')
  assert.equal(allRoomText().includes('A201'), true, '90-seat room kept')
  assert.equal(allRoomText().includes('B101'), true, '120-seat room kept')

  // Building chip filter
  await h.click(() => h.byText('二号教学楼'))
  assert.equal(allRoomText().includes('A201'), false)
  assert.equal(allRoomText().includes('B101'), true)

  // Campus chip updates campusId after debounce
  await h.click(() => h.byText('东校区'))
  await h.wait(() => h.requests.at(-1).body.campusId === '2', 'campus query campusId=2')

  // Week stepper + collapsible week grid
  await h.click(h.byLabel('下一周'))
  await h.wait(() => h.requests.at(-1).body.week === h.requests[0].body.week + 1, 'week incremented')

  await h.click(h.byLabel(/^选择周次/))
  await delay(30)
  const gridChips = h.$$('.classroom-week-chip')
  assert.equal(gridChips.length, 20)
  await h.click(gridChips[6]) // week 7
  await h.wait(() => h.requests.at(-1).body.week === 7, 'week set to 7 from grid')
  assert.equal(h.$('.classroom-week-pill').getAttribute('aria-expanded'), 'false')
})
