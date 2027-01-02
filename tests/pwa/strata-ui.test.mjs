import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { exampleState } from '../../pwa/data.js'

const require = createRequire(new URL('../../pwa/package.json', import.meta.url))
const { JSDOM } = require('jsdom')
const { buildSync } = require('esbuild')
const pwaDir = fileURLToPath(new URL('../../pwa/', import.meta.url))

const bundle = buildSync({
  absWorkingDir: pwaDir,
  stdin: {
    resolveDir: pwaDir,
    loader: 'tsx',
    contents: `
      import { h, render } from 'preact'
      import { act } from 'preact/test-utils'
      import { ExamsPage } from './src/views/academic/ExamsPage'
      import { ProfileTabView } from './src/views/profile/ProfileTabView'
      import { StrataHome, CoreRail } from './src/strata/index'
      import { InterfaceSwitch } from './src/components/InterfaceSwitch'
      import * as theme from './src/theme'
      import * as mineral from './src/strata/mineral'
      import * as geology from './src/strata/geology'
      const views = { StrataHome, CoreRail, InterfaceSwitch, ExamsPage, ProfileTabView }
      window.__t = { theme, mineral, geology, act,
        mount: (v, props) => render(h(typeof v === 'string' ? views[v] : v, props), document.getElementById('app')) }
    `,
  },
  bundle: true, write: false, platform: 'browser', format: 'iife',
  jsx: 'automatic', jsxImportSource: 'preact',
  loader: { '.css': 'empty', '.png': 'empty', '.webp': 'empty' },
  define: { 'import.meta.env.PROD': 'false' },
}).outputFiles[0].text

function open(t, { url = 'https://pwa.test/', now } = {}) {
  const { window: w } = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', { url, pretendToBeVisual: true, runScripts: 'outside-only' })
  w.matchMedia = query => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} })
  if (now) w.eval(`{
    const D = Date
    let at = new D(${JSON.stringify(now)}).getTime()
    window.setNow = time => { at = new D(time).getTime() }
    Date = class extends D {
      constructor(...args) { args.length ? super(...args) : super(at) }
      static now() { return at }
    }
  }`)
  w.eval(bundle)
  t.after(() => { w.__t.mount(() => null, {}); w.close() })
  return w
}

const course = (name, startPeriod, endPeriod) => ({ name, startPeriod, endPeriod, dayOfWeek: 1, weeks: [1], place: '', teacher: '' })
const luminance = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

test('dayStrata puts the running class on the surface and buries finished ones oldest-deepest', t => {
  const { geology } = open(t).__t
  const { periods } = exampleState()
  const day = [course('一', 1, 2), course('二', 3, 4), course('三', 7, 8), course('四', 11, 12)]
  const at = clock => Array.from(geology.dayStrata(day, periods, geology.toMinutes(clock)), l => `${l.course.name}:${l.phase}`)

  assert.deepEqual(at('07:00'), ['一:next', '二:later', '三:later', '四:later'])
  assert.deepEqual(at('14:20'), ['三:now', '四:next', '二:past', '一:past'])
  assert.deepEqual(at('12:00'), ['三:next', '四:later', '二:past', '一:past'])
  assert.deepEqual(at('23:00'), ['四:past', '三:past', '二:past', '一:past'])

  const [live] = geology.dayStrata(day, periods, geology.toMinutes('10:10') + 50)
  assert.equal(live.minutes, 50)
  assert.equal(live.progress, 0.5)
  assert.equal(geology.dayStrata([course('越界', 40, 41)], periods, 600).length, 0)
})

test('bedding curves are reproducible and stay inside their box', t => {
  const { geology } = open(t).__t
  assert.equal(geology.bedding('离散数学3', 400, 16), geology.bedding('离散数学3', 400, 16))
  assert.notEqual(geology.bedding('离散数学3', 400, 16), geology.bedding('大学物理7', 400, 16))
  assert.ok(!/NaN|Infinity/.test(geology.bedding('', 400, 16)))
})

test('every pigment and palette keeps readable contrast', t => {
  const { mineral } = open(t).__t
  for (const { name, fill, ink } of mineral.PIGMENTS) assert.ok(contrast(fill, ink) >= 4.5, `${name} ${contrast(fill, ink).toFixed(2)}`)
  for (const p of mineral.MINERAL_PALETTES) {
    assert.ok(contrast(p.swatch, '#ffffff') >= 4.5, `${p.name} 按钮`)
    for (const tokens of [p.light, p.dark]) {
      assert.ok(contrast(tokens['--accent'], tokens['--sheet-bg']) >= 4.5, `${p.name} 强调色`)
      assert.ok(contrast(tokens['--accent'], tokens['--card-elev']) >= 4.5, `${p.name} 卡片上的强调色`)
    }
  }
})

test('interface choice: strata by default, link overrides, persisted with palette and mode', t => {
  const plain = open(t)
  assert.deepEqual({ ...plain.__t.theme.loadAppearance() }, { palette: 'classic', mode: 'system', ui: 'strata' })
  plain.localStorage.setItem('nishi.pwa.appearance', '{"palette":"pine","mode":"dark"}')
  assert.deepEqual({ ...plain.__t.theme.loadAppearance() }, { palette: 'pine', mode: 'dark', ui: 'strata' }, 'preferences saved by older versions still load')
  plain.localStorage.setItem('nishi.pwa.appearance', 'null')
  assert.equal(plain.__t.theme.loadAppearance().ui, 'strata')
  plain.localStorage.setItem('nishi.pwa.appearance', '{"palette":"pine","mode":"dark","ui":"lake"}')
  assert.equal(plain.__t.theme.loadAppearance().ui, 'lake')

  const linked = open(t, { url: 'https://pwa.test/?ui=strata' })
  const { theme, mineral } = linked.__t
  assert.equal(theme.loadAppearance().ui, 'strata')
  theme.applyAppearance('paper', 'light', 'strata')
  assert.equal(linked.document.documentElement.dataset.ui, 'strata')
  assert.deepEqual(JSON.parse(linked.localStorage.getItem('nishi.pwa.appearance')), { palette: 'paper', mode: 'light', ui: 'strata' })
  const courses = exampleState().courses
  const fills = new Set(mineral.PIGMENTS.map(p => p.fill))
  assert.ok([...theme.buildCourseColorMap(courses).values()].every(c => fills.has(c.bg)))
  assert.ok([...theme.buildCourseColorMap(courses, 'lake').values()].every(c => !fills.has(c.bg)))
  assert.deepEqual([...mineral.MINERAL_PALETTES].map(p => p.id), [...theme.PALETTES].map(p => p.id))
})

const handlers = calls => Object.fromEntries(['onOpenSchedule', 'onSelectCourse', 'onAddNote', 'onEditNote', 'onToggleNote', 'onToggleTaskDone', 'onStudy', 'onOpenSub', 'onOpenAnnouncement', 'onOpenDemoSheet', 'onOpenTab', 'onToggleTheme']
  .map(name => [name, (...args) => calls.push([name, ...args])]))
const accounts = { teaching: { connected: false }, xuexitong: { connected: false }, water: { connected: false }, wash: { connected: false }, pocket: { connected: false } }
const homeProps = (state, calls) => ({ state, accounts, announcement: null, waterSummary: { deviceName: '' }, washSummary: { freeCount: null }, ...handlers(calls) })

test('StrataHome shows the running class first and opens details, services and todos', async t => {
  const state = { ...exampleState(), termStart: '2026-11-23' }
  const w = open(t, { now: '2027-01-06T10:30:00' })
  const calls = []
  w.__t.mount('StrataHome', homeProps(state, calls))
  await delay(20)
  const $ = s => w.document.querySelector(s)
  const all = s => [...w.document.querySelectorAll(s)]

  assert.match($('.is-surface').textContent, /正在上课.*80分钟后下课.*离散数学/)
  assert.equal(all('.st-section > .st-band').length, 3)
  assert.match($('.st-section > .st-band:last-of-type').getAttribute('aria-label'), /数据结构.*已下课/)
  assert.equal(all('.util-cap').length, 10)
  assert.equal($('.util-toggle').getAttribute('aria-expanded'), 'false')
  assert.equal(all('.util-cap:not(.is-extra-tile)').length, 4)
  const firstService = $('.util-cap')
  $('.util-toggle').click()
  await delay(20)
  assert.equal($('.util-toggle').getAttribute('aria-expanded'), 'true')
  assert.equal($('.util-cap'), firstService, 'expanding preserves the original draggable nodes')
  $('.util-toggle').click()
  await delay(20)
  assert.equal($('.util-toggle').getAttribute('aria-expanded'), 'false')
  assert.equal(all('.st-core').length, 7)

  $('.is-surface').click()
  $('[data-service-id="electricity"]').click()
  $('.st-todo .note-check').click()
  $('.st-core.is-today').click()
  assert.deepEqual(calls.map(c => c[0]), ['onSelectCourse', 'onOpenSub', 'onToggleNote', 'onOpenSchedule'])
  assert.equal(calls[0][1].name, '离散数学')
  assert.equal(calls[3][1], '2027-01-06')
})

test('StrataHome previews the next class day on free days and explains an empty timetable', async t => {
  // A weekday fixture keeps the weekend empty even when CI runs on a Saturday or Sunday.
  const state = exampleState('2027-01-04')
  const weekend = open(t, { now: '2027-01-09T11:00:00' })
  weekend.__t.mount('StrataHome', homeProps(state, []))
  await delay(20)
  assert.match(weekend.document.querySelector('.st-rest').textContent, /今天没有课.*1月11日.*周一/)
  assert.ok(weekend.document.querySelectorAll('.st-section > .is-layer').length > 0)
  assert.equal(weekend.document.querySelector('.is-surface'), null)

  const fresh = open(t, { now: '2027-01-06T10:30:00' })
  fresh.__t.mount('StrataHome', homeProps({ ...state, courses: [], notes: [] }, []))
  await delay(20)
  assert.match(fresh.document.querySelector('.st-rest').textContent, /还没有课表/)
  assert.match(fresh.document.querySelector('.st-todos').textContent, /都做完了/)
})

test('CoreRail marks the current tab and places classes on the day scale', async t => {
  const w = open(t, { now: '2027-01-06T10:30:00' })
  const calls = []
  w.__t.mount('CoreRail', { state: { ...exampleState(), termStart: '2026-11-23' }, tab: 'study', sub: null, isDark: false, ...handlers(calls) })
  await delay(20)
  assert.equal(w.document.querySelector('[aria-current="page"]').textContent, '学习')
  const tops = Object.fromEntries([...w.document.querySelectorAll('.st-slab')].map(s => [s.querySelector('strong').textContent, parseFloat(s.style.top)]))
  assert.ok(tops['数据结构'] < tops['离散数学'] && tops['离散数学'] < tops['大学物理（下）'])
  assert.equal(w.document.querySelector('.st-now').textContent, '10:30')
  w.document.querySelector('.st-slab button').click()
  assert.equal(calls[0][0], 'onSelectCourse')
})

test('InterfaceSwitch reports the chosen interface', async t => {
  const w = open(t)
  const picked = []
  w.__t.mount('InterfaceSwitch', { value: 'lake', onChange: ui => picked.push(ui) })
  const [strata, lake] = w.document.querySelectorAll('button')
  assert.equal(lake.getAttribute('aria-pressed'), 'true')
  strata.click()
  assert.deepEqual(picked, ['strata'])
})

test('both new and returning users can select Lake without changing palette or mode', async t => {
  const plain = open(t)
  const { theme } = plain.__t
  assert.equal(theme.loadAppearance().ui, 'strata')
  theme.applyAppearance('pine', 'dark', 'lake')
  assert.deepEqual({ ...theme.loadAppearance() }, { palette: 'pine', mode: 'dark', ui: 'lake' })
  theme.applyAppearance('pine', 'dark', 'strata')
  assert.deepEqual({ ...theme.loadAppearance() }, { palette: 'pine', mode: 'dark', ui: 'strata' })
})

test('StrataHome opens the nearest exam and shows the latest change and location', async t => {
  const state = {
    ...exampleState(), termStart: '2026-11-23',
    exams: [
      { course: '数学', time: '2027-01-06 09:00-11:00' },
      { course: '英语', time: '2027-01-04 14:00-16:00', place: '明理楼', seat: '07' },
    ],
  }
  const w = open(t, { now: '2027-01-04T10:30:00' })
  const calls = []
  w.__t.mount('StrataHome', {
    ...homeProps(state, calls),
    examChanges: { account: '', at: 0, notes: [{ kind: 'changed', course: '英语', text: '英语 · 考场调整' }] },
  })
  await delay(40)
  const exam = w.document.querySelector('.home-next-exam')
  assert.match(exam.textContent, /英语/)
  assert.match(exam.textContent, /明理楼.*07/)
  assert.match(exam.textContent, /考场调整/)
  exam.click()
  assert.deepEqual(calls[0], ['onOpenSub', 'exams'])
})

const english = { course: '大学英语（三）', time: '2027-01-04 14:30-16:30', place: '明理楼 B-305', seat: '座位号：08' }
const math = { course: '高等数学（上）', time: '2027-01-05 09:00-11:00', place: '明理楼 A-203', seat: '16' }
const examState = (exams = [math, english]) => ({ ...exampleState('2027-01-04'), exams, demo: false })
const examProps = state => ({ state, accounts, ui: 'strata', onBack() {}, onOpenTeachingLogin() {}, async onSyncExams() {} })

function resumeAt(w, time) {
  w.setNow(time)
  w.__t.act(() => w.dispatchEvent(new w.Event('pageshow')))
}

test('the last hour moves the nearest exam to the surface, then restores courses on resume', t => {
  const w = open(t, { now: '2027-01-04T13:29:59' })
  const state = examState()
  const calls = []
  const $ = selector => w.document.querySelector(selector)
  w.__t.act(() => w.__t.mount('StrataHome', {
    ...homeProps(state, calls),
    examChanges: { failed: true, notes: [{ kind: 'changed', course: english.course, text: '考场调整' }] },
  }))
  assert.equal($('.st-focus'), null)
  assert.match($('.home-next-exam').textContent, /大学英语/)
  resumeAt(w, '2027-01-04T13:30:00')
  assert.equal($('.st-focus .st-big').textContent, '60分钟后开考')
  resumeAt(w, '2027-01-04T14:25:25')
  assert.equal(w.document.querySelectorAll('.home-next-exam').length, 1)
  const lead = $('.st-focus .st-exam-lead')
  assert.match(lead.textContent, /14:30–16:30.*5分钟后开考.*大学英语.*B-305.*座位 08.*更新失败.*考场调整/)
  assert.equal(lead.style.getPropertyValue('--pig'), w.__t.theme.buildCourseColorMap(state.courses, 'strata').get(english.course).bg)
  assert.match($('.st-concurrent').textContent, /课表时间重叠.*数据结构.*14:10–15:50/)
  assert.equal(w.document.querySelectorAll('.util-cap:not(.is-extra-tile)').length, 4)
  lead.click()
  $('.st-concurrent').click()
  assert.deepEqual(calls[0], ['onOpenSub', 'exams'])
  assert.equal(calls[1][0], 'onSelectCourse')
  assert.equal(calls[1][1].name, '数据结构')

  resumeAt(w, '2027-01-04T14:30:00')
  assert.equal($('.st-focus .st-big').textContent, '进行中')
  resumeAt(w, '2027-01-04T15:50:00')
  assert.equal($('.st-concurrent'), null)
  resumeAt(w, '2027-01-04T16:30:00')
  assert.equal($('.st-focus'), null)
  assert.ok($('[aria-label="今日课程"]'))
  assert.match($('.home-next-exam').textContent, /高等数学/)
  assert.equal(w.document.querySelectorAll('.util-cap:not(.is-extra-tile)').length, 4)
})

test('incomplete times do not displace the course surface or invent overlaps', t => {
  const w = open(t, { now: '2027-01-04T13:15:00' })
  const mount = time => w.__t.act(() => w.__t.mount('StrataHome', homeProps(examState([{ ...english, time }]), [])))
  const $ = s => w.document.querySelector(s)
  for (const time of ['2027-01-04', '14:00–16:00', '时间待定']) {
    mount(time)
    assert.equal($('.st-focus'), null, time)
    assert.match($('.is-surface').textContent, /数据结构/)
  }
  for (const time of ['2027-01-04 14:00', '2027-01-04 14:00-14:10']) {
    mount(time)
    assert.match($('.st-concurrent').textContent, /下一节课.*数据结构/)
    assert.equal($('.is-clash'), null)
  }
  mount('2027-01-04 14:00-14:11')
  assert.ok($('.is-clash'))
  mount('2027-01-04 14:00')
  resumeAt(w, '2027-01-04T14:12:00')
  assert.equal($('.st-focus .st-big').textContent, '已开考')
  assert.equal($('.is-clash'), null)
})

test('Strata exams show each sitting once and move finished exams to the history fold', t => {
  const w = open(t, { now: '2027-01-04T14:25:00' })
  const state = examState([math, english, { ...math, time: '2027-01-03 08:00-09:00', course: '物理' }])
  const calls = []
  w.__t.act(() => w.__t.mount('ExamsPage', {
    ...examProps(state), onOpenTeachingLogin: () => calls.push('login'), onBack: () => calls.push('back'),
    examChanges: { failed: true, notes: [{ kind: 'changed', text: '英语考场调整' }] },
  }))
  const $ = s => w.document.querySelector(s)
  assert.match($('.st-exam-head').textContent, /5 分钟后开考.*1月4日.*14:30.*16:30.*大学英语.*B-305.*座位08/)
  assert.match($('.exam-sync-status').textContent, /更新失败.*英语考场调整/)
  assert.equal($('.st-exam-head').style.getPropertyValue('--pig'), w.__t.theme.buildCourseColorMap(state.courses, 'strata').get(english.course).bg)
  assert.equal(w.document.querySelectorAll('.st-exam-stack article').length, 2)
  assert.match($('.st-exam-stack .st-exam-row').textContent, /1月5日.*高等数学.*09:00–11:00/)
  assert.equal($('.st-exam-past').open, false)
  $('.st-exam-past summary').click()
  assert.equal($('.st-exam-past').open, true)
  assert.match($('.st-exam-past').textContent, /已结束 1 场.*物理/)
  $('.st-exam-status button').click()
  $('[aria-label="返回"]').click()
  assert.deepEqual(calls, ['login', 'back'])
  resumeAt(w, '2027-01-04T14:30:00')
  assert.match($('.st-exam-head').textContent, /考试进行中/)
  resumeAt(w, '2027-01-04T16:30:00')
  assert.match($('.st-exam-head').textContent, /高等数学/)
  assert.match($('.st-exam-past').textContent, /已结束 2 场.*大学英语.*物理/)
  resumeAt(w, '2027-01-05T11:00:00')
  assert.match($('.st-exam-rest').textContent, /考试都结束了/)
  assert.equal($('.st-exam-stack'), null)
  assert.equal(state.exams[0], math, 'the stored exam list retains its order')
})


test('batch updates keep the nearest change visible and preserve the rest in a disclosure', t => {
  const w = open(t, { now: '2027-01-04T14:25:00' })
  const notes = [
    { kind: 'changed', course: math.course, text: '高数时间调整' },
    { kind: 'removed', course: '口语', text: '英语口语已移除' },
    { kind: 'changed', course: english.course, text: '大学英语考场调整' },
  ]
  w.__t.mount('ExamsPage', { ...examProps(examState()), examChanges: { notes } })
  const $ = s => w.document.querySelector(s)
  assert.equal($('.exam-sync-status [role="status"]').textContent, '大学英语考场调整')
  assert.equal($('.st-exam-changes').open, false)
  assert.match($('.st-exam-changes summary').textContent, /另有 2 条考试变更/)
  $('.st-exam-changes summary').click()
  assert.equal($('.st-exam-changes').open, true)
  assert.match($('.st-exam-changes ul').textContent, /高数时间调整.*英语口语已移除/)
  assert.equal(w.document.querySelectorAll('.exam-sync-status li').length, notes.length)
})

test('Strata exams distinguish an empty schedule, a date, an unknown date and a single start time', t => {
  const w = open(t, { now: '2027-01-04T14:25:00' })
  const mount = exams => w.__t.act(() => w.__t.mount('ExamsPage', examProps(examState(exams))))
  const text = () => w.document.querySelector('.st-exam-head').textContent
  mount([])
  assert.match(w.document.querySelector('.st-exam-rest').textContent, /暂无考试安排/)
  assert.equal(w.document.querySelector('.st-exam-past'), null)
  mount([{ course: '体育', time: '09:00-11:00' }])
  assert.match(text(), /日期待定.*09:00.*11:00.*考场待公布.*座位待定/)
  assert.equal(text().match(/09:00/g).length, 1)
  assert.doesNotMatch(text(), /今天|分钟|进行中|NaN|null|undefined/)
  mount([{ course: '体育', time: '2027-01-04 上午另行通知' }])
  assert.match(text(), /1月4日.*时间待定.*上午另行通知/)
  mount([{ course: '体育', time: '2027-01-04 14:00', seat: '第 15 排 24 号' }])
  assert.match(text(), /已开考，结束时间待定.*14:00.*第 15 排 24 号/)
  assert.doesNotMatch(text(), /16:00/)
  assert.ok(w.document.querySelector('.st-exam-location[data-wide-seat="true"]'))
})

test('Strata keeps the teaching sync action and Lake keeps its existing tickets', async t => {
  const w = open(t, { now: '2027-01-04T14:25:00' })
  const state = examState()
  let syncCount = 0
  let finish
  const props = {
    ...examProps(state),
    accounts: { ...accounts, teaching: { connected: true } },
    onSyncExams: () => { syncCount++; return new Promise(resolve => { finish = resolve }) },
  }
  w.__t.act(() => w.__t.mount('ExamsPage', props))
  const $ = s => w.document.querySelector(s)
  assert.equal($('.st-exam-status button'), null)
  const button = $('[aria-label="同步考试"]')
  w.__t.act(() => button.click())
  assert.equal(button.disabled, true)
  button.click()
  assert.equal(syncCount, 1)
  finish()
  await delay(0) // Flush the sync promise and the following Preact render across realms.
  assert.equal(button.disabled, false)
  w.__t.act(() => w.__t.mount('ExamsPage', { ...props, ui: 'lake' }))
  assert.equal($('.st-exams'), null)
  assert.match($('.exam-hero-course').textContent, /大学英语/)
  assert.equal(w.document.querySelectorAll('.exam-ticket').length, 2)
})

test('Strata profile puts account and appearance controls first and retains display preferences', t => {
  const w = open(t, { now: '2027-01-04T23:59:00' })
  const calls = []
  const props = {
    state: examState(), palette: 'pine', mode: 'dark', ui: 'strata', repliedCount: 0,
    accounts: { ...accounts, teaching: { connected: true }, pickup: { sf: { connected: true } } },
    onChangeMode: mode => calls.push(mode), onOpenSub: route => calls.push(route),
  }
  w.__t.act(() => w.__t.mount('ProfileTabView', props))
  const $ = s => w.document.querySelector(s)
  assert.match($('.ps-id-stats').textContent, /第 7 周.*共 18 周.*周一.*1 月 4 日/)
  assert.match($('.st-profile-shortcuts .group-row').textContent, /服务账户.*2\/6/)
  assert.match($('.st-appearance-link').textContent, /岩彩 · 石绿/)
  assert.equal($('.st-profile-mode [aria-pressed="true"]').textContent, '深色')
  assert.equal($('.ui-switcher'), null)
  assert.equal($('.palette-strip'), null)
  $('.st-profile-shortcuts .group-row').click()
  $('.st-appearance-link').click()
  $('.st-profile-mode button:last-child').click()
  assert.deepEqual(calls, ['accounts', 'appearance', 'system'])
  resumeAt(w, '2027-01-05T00:00:00')
  assert.match($('.ps-id-stats').textContent, /周二.*1 月 5 日/)
  w.__t.act(() => w.__t.mount('ProfileTabView', { ...props, ui: 'lake' }))
  assert.equal($('.st-profile-shortcuts'), null)
  assert.ok($('.ui-switcher'))
  assert.equal(w.document.querySelectorAll('.palette-strip .palette-chip').length, 5)
})
