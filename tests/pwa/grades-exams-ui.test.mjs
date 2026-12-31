import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { emptyState } from '../../pwa/data.js'

const require = createRequire(new URL('../../pwa/package.json', import.meta.url))
const { JSDOM, VirtualConsole } = require('jsdom')
const { buildSync } = require('esbuild')

const entry = `
import { h, render } from 'preact'
import { GradesPage } from './src/views/academic/GradesPage'
import { ExamsPage, parseExamStart } from './src/views/academic/ExamsPage'
window.__mountGrades = (el, props) => render(h(GradesPage, props), el)
window.__mountExams = (el, props) => render(h(ExamsPage, props), el)
window.__parseExamStart = parseExamStart
window.__unmount = (el) => render(null, el)
`

const bundle = buildSync({
  absWorkingDir: fileURLToPath(new URL('../../pwa/', import.meta.url)),
  stdin: { contents: entry, resolveDir: fileURLToPath(new URL('../../pwa/', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'iife', platform: 'browser',
  jsx: 'automatic', jsxImportSource: 'preact',
  loader: { '.css': 'empty' },
  define: { 'import.meta.env.PROD': 'false' },
}).outputFiles[0].text

function makeAccounts(connected = true) {
  return {
    teaching: { connected, account: connected ? '20240001' : undefined },
    xuexitong: { connected: false },
    water: { connected: false },
    wash: { connected: false },
    pocket: { connected: false },
  }
}

function sampleGrades() {
  return [
    { title: '高等数学A', grade: '92', credit: 4, gradePoint: 4.2 },
    { title: '大学英语', grade: '82', credit: 2, gradePoint: 3.2 },
    { title: '线性代数', grade: '58', credit: 3, gradePoint: 0 },
    { title: '军事理论', grade: '优秀', credit: 2, gradePoint: null },
  ]
}

function sampleExams(now = Date.now()) {
  const fmtDay = (offset) => {
    const d = new Date(now + offset * 86400000)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  return [
    { course: '线性代数', examName: '期末考试', time: `${fmtDay(-10)} 14:00~16:00`, place: 'B204', campus: '东校区', seat: '05' },
    { course: '大学英语', examName: '期末笔试', time: `${fmtDay(5)} 08:00~10:00`, place: 'A301', campus: '主校区', seat: '18' },
    { course: '高等数学A', examName: '期末统考', time: `${fmtDay(2)} 09:00-11:00`, place: 'C105', campus: '西校区', seat: '7' },
    { course: '概率论与数理统计', examName: '随堂考试', time: '待定：第16周周三下午', place: 'B102', campus: '东校区', seat: '' },
  ]
}

async function setup(t, kind, { grades = sampleGrades(), exams = sampleExams(), connected = true } = {}) {
  const errors = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', err => errors.push(err.cause || err))
  vc.on('error', (...args) => errors.push(new Error(args.join(' '))))
  const { window: w } = new JSDOM('<div id="app"></div>', {
    url: 'https://pwa.test/', pretendToBeVisual: true, runScripts: 'outside-only', virtualConsole: vc,
  })
  const el = w.document.getElementById('app')
  w.eval(bundle)

  // Hard-fail on ANY network attempt from components.
  const fetchCalls = []
  w.fetch = (...args) => {
    fetchCalls.push(args.map(String).join(' '))
    throw new Error('Network forbidden in unit test: ' + String(args[0]))
  }
  w.XMLHttpRequest.prototype.open = () => {
    throw new Error('XHR forbidden in unit test')
  }

  const calls = {
    back: 0, syncGrades: 0, syncExams: 0, openImport: 0, addGrade: 0,
    login: 0, edit: [], del: [],
  }
  const props = {
    state: { ...emptyState(), grades, exams },
    accounts: makeAccounts(connected),
    onBack: () => { calls.back += 1 },
    onSyncGrades: async () => { calls.syncGrades += 1 },
    onOpenImport: () => { calls.openImport += 1 },
    onAddGrade: () => { calls.addGrade += 1 },
    onEditGrade: (g, idx) => { calls.edit.push({ title: g.title, idx }) },
    onDeleteGrade: (idx) => { calls.del.push(idx) },
    onOpenTeachingLogin: () => { calls.login += 1 },
    onSyncExams: async () => { calls.syncExams += 1 },
  }

  if (kind === 'grades') w.__mountGrades(el, props)
  else w.__mountExams(el, props)
  await delay(30)

  t.after(async () => {
    try { w.__unmount(el) } catch {}
    w.close()
    assert.deepEqual(errors.map(e => e.stack || String(e)), [])
    assert.deepEqual(fetchCalls, [])
  })

  const $ = (s) => w.document.querySelector(s)
  const $$ = (s) => [...w.document.querySelectorAll(s)]
  const btnByText = (text) => $$('button').find(b => b.textContent.includes(text))
  const btnByAria = (label) => $$('button').find(b => b.getAttribute('aria-label') === label)

  return { w, el, $, $$, btnByText, btnByAria, calls, errors, props, remount: () => kind === 'grades' ? w.__mountGrades(el, props) : w.__mountExams(el, props) }
}

test('GradesPage renders asymmetric GPA hero, distribution bands, and original-index editing when filtered', async (t) => {
  const ctx = await setup(t, 'grades')
  const { w, $, $$, btnByText, btnByAria, calls, props } = ctx

  assert.equal($('.sub-view > .sub-header') !== null, true, 'SubHeader is direct child of .sub-view')
  assert.equal($('.sub-header h1').textContent, '成绩档案')
  assert.equal($('.sub-pad') !== null, true)
  assert.ok(!$('.sub-pad .sub-header'))

  // GPA from summarizeGrades: (4*4.2 + 2*3.2 + 3*0) / (4+2+3) = 23.2/9 = 2.577... -> 2.58
  assert.equal($('.grades-gpa-value').textContent, '2.58')
  assert.ok($('.grades-hero').textContent.includes('加权平均分'))
  assert.ok($('.grades-hero').textContent.includes('11.0'), 'total credits 4+2+3+2 = 11.0')

  // Exactly one .btn.primary when connected; both '录入成绩' and '同步成绩' labels exist
  assert.equal($$('.btn.primary').length, 1)
  assert.ok(btnByText('录入成绩'))
  assert.ok(btnByText('同步成绩'))
  assert.ok(btnByAria('导入 JSON'))

  // Distribution chips and bar segments present; no per-row bars; no warm class on 82
  assert.equal($$('.grade-row').length, 4)
  assert.equal($$('.grade-bar').length, 0)
  const enRow = $$('.grade-row').find(r => r.textContent.includes('大学英语'))
  assert.equal(enRow.querySelector('.score-pill').classList.contains('warm'), false)
  assert.equal(enRow.querySelector('.score-pill').classList.contains('fail'), false)
  const failRow = $$('.grade-row').find(r => r.textContent.includes('线性代数'))
  assert.equal(failRow.querySelector('.score-pill').classList.contains('fail'), true)

  // Letter-grade bucket is rendered
  assert.ok($('.grade-band-chips').textContent.includes('等级制'))

  // Click band chip '优秀' (90+ numeric only, not 等级制优秀)
  btnByText('优秀').click()
  await delay(30)
  assert.equal($$('.grade-row').length, 1)
  assert.ok($('.grade-row').textContent.includes('高等数学A'))

  // Edit while filtered must pass original index 0 (and test good band for original idx 1)
  $('.grade-row').click()
  await delay(20)
  assert.deepEqual(calls.edit, [{ title: '高等数学A', idx: 0 }])

  btnByText('良好').click()
  await delay(30)
  assert.equal($$('.grade-row').length, 1)
  assert.ok($('.grade-row').textContent.includes('大学英语'))
  $('.grade-row').click()
  await delay(20)
  assert.deepEqual(calls.edit[1], { title: '大学英语', idx: 1 })

  // Delete button also passes original index
  btnByAria('删除成绩：大学英语').click()
  await delay(20)
  assert.deepEqual(calls.del, [1])

  // '全部' clears band filter
  btnByText('全部').click()
  await delay(30)
  assert.equal($$('.grade-row').length, 4)

  // Sync triggers onSyncGrades without any network fetch from component
  btnByText('同步成绩').click()
  await delay(20)
  assert.equal(calls.syncGrades, 1)

  // Re-render still keeps search input accessible
  assert.ok($('.grades-search input'))
  ctx.remount()
  await delay(30)
  assert.equal($('.grades-gpa-value').textContent, '2.58')
  assert.ok(w.document.title !== undefined)
})

test('GradesPage when not connected: no primary button, sync routes to login', async (t) => {
  const { $$, btnByText, btnByAria, calls } = await setup(t, 'grades', { connected: false })
  assert.equal($$('.btn.primary').length, 0)
  assert.ok(btnByText('录入成绩'))
  assert.ok(btnByAria('导入 JSON'))
  btnByText('登录同步').click()
  await delay(20)
  assert.equal(calls.login, 1)
  assert.equal(calls.syncGrades, 0)
})

test('parseExamStart handles supported formats and returns null on unparseable strings without throwing', () => {
  const req = createRequire(new URL('../../pwa/package.json', import.meta.url))
  const { JSDOM: J } = req('jsdom')
  const dom = new J('<div></div>', { runScripts: 'outside-only' })
  dom.window.eval(bundle)
  const parse = dom.window.__parseExamStart
  const now = new Date(2026, 11, 20, 12, 0, 0)

  const ts1 = parse('2026-12-30 09:00~11:00', now)
  assert.equal(ts1, new Date(2026, 11, 30, 9, 0).getTime())
  const ts2 = parse('2026-12-30 09:00-11:00', now)
  assert.equal(ts2, new Date(2026, 11, 30, 9, 0).getTime())
  const ts3 = parse('12-30 09:00~11:00', now)
  assert.equal(ts3, new Date(2026, 11, 30, 9, 0).getTime())
  const ts4 = parse('12月30日 09:00', now)
  assert.equal(ts4, new Date(2026, 11, 30, 9, 0).getTime())
  assert.equal(parse('待定：第16周', now), null)
  assert.equal(parse('', now), null)
  assert.equal(parse('2026-13-45 25:99', now), null)
  dom.window.close()
})

test('ExamsPage renders tonal countdown hero, wallet tickets, sorted upcoming, unparseable fallback, and past fold', async (t) => {
  const ctx = await setup(t, 'exams')
  const { $, $$, btnByText, btnByAria, calls, props, remount } = ctx

  assert.equal($('.sub-view > .sub-header h1').textContent, '考试安排')
  assert.ok($('.sub-pad'))
  assert.ok(!$('.ice-hero'), 'dark IceCard removed')
  assert.ok($('.exam-hero'))
  assert.ok($('.exam-hero').textContent.includes('距下一场'))
  assert.ok($('.exam-hero-course').textContent.includes('高等数学A'), 'nearest upcoming exam is hero (2 days away before 5 days away)')

  // Exactly ONE sync entry for connected user and ONE .btn.primary max (0 here)
  assert.equal($$('.btn.primary').length, 0)
  assert.ok(btnByAria('同步考试'), 'single SubHeader sync icon')

  // Unparseable exam appears in upcoming without crashing and shows original text
  assert.ok($$('.exam-ticket').some(tk => tk.textContent.includes('待定：第16周周三下午')))
  assert.equal($$('.exam-ticket-main .exam-ticket-line span')[0] !== undefined, true)

  // First ticket (upcoming sorted ascending) is 高等数学A, not past 线性代数
  assert.ok($('.exam-ticket .exam-ticket-course').textContent.includes('高等数学A'))

  // Past exams folded under toggle
  const toggle = btnByText('已结束 1 场')
  assert.ok(toggle)
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
  toggle.click()
  await delay(30)
  assert.equal(toggle.getAttribute('aria-expanded'), 'true')
  const pastTicket = [...$$('.exam-past-list .exam-ticket')][0]
  assert.ok(pastTicket.textContent.includes('线性代数'))
  assert.ok(pastTicket.textContent.includes('已结束'))
  assert.ok(pastTicket.textContent.includes('05'))

  // Sync works without component network calls
  btnByAria('同步考试').click()
  await delay(20)
  assert.equal(calls.syncExams, 1)

  // Remount empty & disconnected state -> ONE primary login button
  props.state = { ...props.state, exams: [] }
  props.accounts = makeAccounts(false)
  remount()
  await delay(30)
  assert.equal($$('.btn.primary').length, 1)
  const loginBtn = btnByText('登录教务同步考试')
  assert.ok(loginBtn)
  loginBtn.click()
  await delay(20)
  assert.equal(calls.login, 1)
})

test('ExamsPage formats MM-DD and M月D日 tickets with month/day/weekday blocks', async (t) => {
  const now = new Date()
  const target = new Date(now.getTime() + 6 * 86400000)
  const mm = String(target.getMonth() + 1).padStart(2, '0')
  const dd = String(target.getDate()).padStart(2, '0')
  const exams = [
    { course: 'C 语言程序设计', examName: '机试', time: `${mm}-${dd} 13:30~15:30`, place: '机房 3', campus: '东校区', seat: '座位 42' },
  ]
  const { $, $$ } = await setup(t, 'exams', { exams })
  const t0 = $('.exam-ticket')
  assert.ok(t0)
  assert.equal(t0.querySelector('.exam-date-month').textContent, `${target.getMonth() + 1}月`)
  assert.equal(Number(t0.querySelector('.exam-date-day').textContent), Number(dd))
  assert.ok($('.exam-hero').textContent.includes('C 语言程序设计'))
  assert.equal(t0.querySelector('.exam-seat-value').textContent, '42')
  assert.match($('.exam-hero').textContent, /座位 42/)
  assert.doesNotMatch($('.exam-hero').textContent, /座位\s*座位/)
  assert.equal($$('.exam-ticket').length, 1)
})

test('ExamsPage retains an unknown date without fabricating a month, day or countdown', async t => {
  const exams = [{ course: '听力', time: '09:00-11:00', seat: '01' }]
  const { $ } = await setup(t, 'exams', { exams })
  assert.match($('.exam-hero').textContent, /日期待定/)
  assert.match($('.exam-hero').textContent, /09:00–11:00/)
  assert.doesNotMatch($('.exam-hero').textContent, /null|undefined|NaN|今天考试|距下一场/)
  assert.equal($('.exam-hero-days-badge'), null)
  assert.equal($('.exam-status-chip').textContent, '待定')
})
