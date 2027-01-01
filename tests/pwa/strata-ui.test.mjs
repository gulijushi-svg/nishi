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
      import { StrataHome, CoreRail } from './src/strata/index'
      import { InterfaceSwitch } from './src/components/InterfaceSwitch'
      import * as theme from './src/theme'
      import * as mineral from './src/strata/mineral'
      import * as geology from './src/strata/geology'
      const views = { StrataHome, CoreRail, InterfaceSwitch }
      window.__t = { theme, mineral, geology,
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
  if (now) w.eval(`{ const D = Date; const at = new D(${JSON.stringify(now)}).getTime(); Date = class extends D { constructor(...a) { a.length ? super(...a) : super(at) } static now() { return at } } }`)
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
  const state = { ...exampleState(), termStart: '2026-11-23' }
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
