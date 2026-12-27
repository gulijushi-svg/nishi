import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { BACKUP, emptyState } from '../../pwa/data.js'

// Component-level JSDOM tests with injected fetch mocks only.
// No real network, SMS, login, orders, or machine starts are ever attempted.
const require = createRequire(new URL('../../pwa/package.json', import.meta.url))
const { JSDOM, VirtualConsole } = require('jsdom')
const { buildSync } = require('esbuild')
const pwaDir = fileURLToPath(new URL('../../pwa/', import.meta.url))

const bundle = buildSync({
  absWorkingDir: pwaDir,
  stdin: {
    resolveDir: pwaDir,
    contents: `
      import { h, render } from 'preact'
      import { PocketPage } from './src/views/PocketPage.tsx'
      import { ElectricityPage } from './src/views/ElectricityPage.tsx'
      import {
        CourseDetailSheetContent, CourseFormSheetContent, NoteFormSheetContent,
        GradeFormSheetContent, TermFormSheetContent, ImportSheetContent,
        TeachingLoginSheetContent, InstallGuideSheetContent, DemoSheetContent, AnnouncementSheetContent,
      } from './src/views/CourseSheets.tsx'
      window.__components = {
        PocketPage, ElectricityPage,
        CourseDetailSheetContent, CourseFormSheetContent, NoteFormSheetContent,
        GradeFormSheetContent, TermFormSheetContent, ImportSheetContent,
        TeachingLoginSheetContent, InstallGuideSheetContent, DemoSheetContent, AnnouncementSheetContent,
      }
      window.__mount = (name, props) => {
        render(h(window.__components[name], props), document.getElementById('app'))
      }
      window.__update = (name, props) => {
        render(h(window.__components[name], props), document.getElementById('app'))
      }
      window.__unmount = () => {
        render(null, document.getElementById('app'))
      }
    `,
  },
  bundle: true, write: false, platform: 'browser', format: 'iife',
  jsx: 'automatic', jsxImportSource: 'preact',
  loader: { '.css': 'empty', '.png': 'empty', '.webp': 'empty' },
  define: { 'import.meta.env.PROD': 'false' },
}).outputFiles[0].text

const POCKET_SESSION = {
  session: {
    lutToken: 'synthetic-test-token', goId: '510', uid: 'uid-1001', userName: 'testuser',
    realname: '测试同学', schoolGoId: '510', schoolName: '郑州师范学院',
  },
  studentId: '20240001',
  pendingChallenge: null,
}

function baseAccounts(pocketConnected = false) {
  return {
    teaching: { connected: false, account: '' },
    xuexitong: { connected: false },
    water: { connected: false },
    wash: { connected: false },
    pocket: pocketConnected ? { connected: true, realname: '测试同学', userName: 'testuser' } : { connected: false },
  }
}

async function setup(t, { pocketSession = false, fetchHandler } = {}) {
  const errors = []
  const requests = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', err => errors.push(err.cause || err))
  const { window: w } = new JSDOM('<div id="app"></div>', {
    url: 'https://pwa.test/', pretendToBeVisual: true, runScripts: 'outside-only', virtualConsole: vc,
  })
  w.scrollTo = () => {}
  w.HTMLElement.prototype.scrollTo = () => {}
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  w.Response = Response
  if (pocketSession) w.localStorage.setItem('nishi.pocket.direct.v1', JSON.stringify(POCKET_SESSION))

  w.fetch = async (input, init = {}) => {
    const url = String(typeof input === 'string' ? input : input?.url || '')
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    requests.push({ url, body })
    if (!fetchHandler) throw new Error('Unexpected network request (no mock configured): ' + url)
    const out = await fetchHandler(url, body, init)
    if (out instanceof Error) throw out
    return out instanceof Response ? out : Response.json(out)
  }

  t.after(async () => {
    try { w.__unmount() } catch { /* ignore */ }
    await delay(10)
    w.close()
    assert.deepEqual(errors.map(e => e?.stack || String(e)), [])
  })

  w.eval(bundle)
  const root = w.document.getElementById('app')
  const $ = sel => root.querySelector(sel) || w.document.querySelector(sel)
  const $$ = sel => [...root.querySelectorAll(sel), ...[...w.document.querySelectorAll(sel)].filter(el => !root.contains(el))]
  const buttons = scope => [...(scope || w.document).querySelectorAll('button')]
  const buttonByText = (text, scope) => buttons(scope).find(b => b.textContent.includes(text))
  const click = async btn => {
    assert.ok(btn, 'expected button to exist')
    btn.click()
    await delay(15)
  }
  const wait = async (fn, label, timeoutMs = 3000) => {
    const start = Date.now()
    while (Date.now() - start < timeoutMs) {
      if (errors.length) throw errors[0]
      const val = fn()
      if (val) return val
      await delay(15)
    }
    assert.fail('Timed out waiting for ' + label + '; requests: ' + requests.map(r => r.url).join(', '))
  }

  return { w, root, $, $$, buttons, buttonByText, click, wait, errors, requests }
}

test('CourseFormSheetContent weekday chips, period clamp and 全学期 preset produce expected onSave block', async t => {
  const ui = await setup(t)
  const saved = []
  ui.w.__mount('CourseFormSheetContent', {
    initial: { name: '数据结构' },
    weekCount: 16,
    onSave: b => saved.push(b),
  })
  await delay(15)

  const chips = ui.$$('.cs-day-chip')
  assert.equal(chips.length, 7)
  const wed = chips.find(c => c.getAttribute('aria-label') === '星期三' || c.textContent.trim() === '三')
  await ui.click(wed)
  assert.equal(wed.getAttribute('aria-pressed'), 'true')

  const startSel = ui.$('select[aria-label="开始节"]')
  startSel.value = '9'
  startSel.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
  await delay(15)
  const endSel = ui.$('select[aria-label="结束节"]')
  assert.ok(Number(endSel.value) >= 9, 'endPeriod auto-clamps to >= startPeriod')

  await ui.click(ui.buttonByText('全学期'))
  await ui.click(ui.buttonByText('保存课程'))
  await ui.wait(() => saved.length === 1, 'course onSave')
  assert.equal(saved[0].name, '数据结构')
  assert.equal(saved[0].dayOfWeek, 3)
  assert.equal(saved[0].startPeriod, 9)
  assert.ok(saved[0].endPeriod >= saved[0].startPeriod)
  assert.deepEqual(Array.from(saved[0].weeks), Array.from({ length: 16 }, (_, i) => i + 1))

  // 单周 / 双周 presets also work cleanly
  await ui.click(ui.buttonByText('双周'))
  await ui.click(ui.buttonByText('保存课程'))
  await ui.wait(() => saved.length === 2, 'second onSave')
  assert.deepEqual(Array.from(saved[1].weeks), [2, 4, 6, 8, 10, 12, 14, 16])
})

test('NoteFormSheetContent Segmented type selection flows into normalized onSave kind', async t => {
  const ui = await setup(t)
  const saved = []
  ui.w.__mount('NoteFormSheetContent', {
    initial: { kind: '作业' },
    courseNames: ['高等数学'],
    onSave: n => saved.push(n),
  })
  await delay(15)
  const segBtns = ui.$$('.seg-btn')
  assert.equal(segBtns.length, 3, 'TYPES rendered as 3 Segment buttons')
  const noteBtn = segBtns.find(b => b.textContent.includes('笔记'))
  await ui.click(noteBtn)
  assert.equal(noteBtn.getAttribute('aria-pressed'), 'true')

  const ta = ui.$('textarea')
  ta.value = '复习定积分换元法'
  ta.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  await delay(15)
  await ui.click(ui.buttonByText('保存记录'))
  await ui.wait(() => saved.length === 1, 'note onSave')
  assert.equal(saved[0].kind, '笔记')
  assert.equal(saved[0].content, '复习定积分换元法')
})

test('ImportSheetContent hides JSON textarea by default and restores backup via 粘贴 JSON 文本', async t => {
  const ui = await setup(t)
  const restored = []
  const importedCourses = []
  const importedGrades = []
  ui.w.__mount('ImportSheetContent', {
    onImportCourses: c => importedCourses.push(c),
    onImportGrades: g => importedGrades.push(g),
    onRestoreBackup: s => restored.push(s),
  })
  await delay(15)

  assert.equal(ui.$('textarea'), null, 'raw JSON textarea not in DOM by default')
  const drop = ui.$('.import-drop-card')
  assert.ok(drop)
  const fileInput = drop.querySelector('input[type="file"]')
  assert.ok(fileInput, 'drop card wraps hidden file input')
  assert.match(fileInput.getAttribute('accept'), /\.json/)

  await ui.click(ui.buttonByText('粘贴 JSON 文本'))
  const ta = await ui.wait(() => ui.$('textarea'), 'JSON textarea appears after toggle')

  const state = {
    ...emptyState(),
    courses: [{ name: '编译原理', place: '明科楼 402', teacher: '王老师', campus: '东校区', dayOfWeek: 2, startPeriod: 3, endPeriod: 4, weeks: [1, 2, 3] }],
  }
  ta.value = JSON.stringify({ format: BACKUP, ...state })
  ta.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  await delay(15)

  await ui.click(ui.buttonByText('解析并导入'))
  await ui.wait(() => restored.length === 1, 'onRestoreBackup called')
  assert.equal(restored[0].courses[0].name, '编译原理')
  assert.equal(importedCourses.length, 0)
  assert.equal(importedGrades.length, 0)
})

test('CourseDetailSheetContent hero uses CSS custom properties instead of inline color.bg background', async t => {
  const ui = await setup(t)
  const color = { bg: 'hsl(215 48% 93%)', title: 'hsl(215 54% 31%)', body: 'hsl(215 40% 37%)', dot: 'hsl(215 60% 48%)', darkBg: 'hsl(215 46% 20%)', darkTitle: 'hsl(215 74% 89%)' }
  let added = 0, edited = 0, deleted = 0
  ui.w.__mount('CourseDetailSheetContent', {
    course: { name: '线性代数', place: '明理楼 A-203', teacher: '陈老师', campus: '东校区', dayOfWeek: 1, startPeriod: 1, endPeriod: 2, weeks: [1, 2, 3, 4] },
    color,
    periods: [{ start: '08:10', end: '08:55' }, { start: '09:00', end: '09:45' }],
    notes: [],
    onAddNote: () => { added++ },
    onEdit: () => { edited++ },
    onDelete: () => { deleted++ },
  })
  await delay(15)
  const heroIcon = ui.$('.cs-detail-icon')
  assert.ok(heroIcon)
  assert.equal(heroIcon.style.background, '', 'icon background comes from CSS class, not inline style')
  assert.equal(heroIcon.style.backgroundColor, '')
  assert.ok(!heroIcon.getAttribute('style')?.includes(color.bg))
  assert.ok(![...ui.$$('.cs-detail-sheet *')].some(el => el.style.background === color.bg || (el.getAttribute('style') || '').includes(`background: ${color.bg}`)))
  assert.equal(ui.$('.cs-detail-sheet').style.getPropertyValue('--course-bg').trim(), color.bg)
  assert.equal(ui.$('.cs-detail-sheet').style.getPropertyValue('--course-dark-bg').trim(), color.darkBg)

  await ui.click(ui.buttonByText('记笔记'))
  await ui.click(ui.buttonByText('编辑'))
  await ui.click(ui.buttonByText('删除'))
  assert.deepEqual([added, edited, deleted], [1, 1, 1])
})

test('TeachingLoginSheetContent exposes password eye toggle and preserves onLogin(account, password) contract', async t => {
  const ui = await setup(t)
  const logins = []
  ui.w.__mount('TeachingLoginSheetContent', {
    onLogin: async (a, p) => { logins.push([a, p]) },
  })
  await delay(15)
  const pwdField = ui.$('.pwd-field')
  assert.ok(pwdField)
  const pwdInput = pwdField.querySelector('input')
  assert.equal(pwdInput.type, 'password')
  await ui.click(pwdField.querySelector('button'))
  assert.equal(pwdField.querySelector('input').type, 'text')

  const inputs = ui.$$('form input')
  inputs[0].value = '20240001'
  inputs[0].dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  pwdField.querySelector('input').value = 'secret-pw'
  pwdField.querySelector('input').dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  await delay(15)
  await ui.click(ui.buttonByText('登录并同步课表'))
  await ui.wait(() => logins.length === 1, 'teaching onLogin')
  assert.deepEqual(logins[0], ['20240001', 'secret-pw'])
})

test('PocketPage unauthenticated renders tonal login card without network calls and toggles password visibility', async t => {
  const ui = await setup(t, {
    fetchHandler: async url => {
      if (url.includes('uc/school/list')) return { code: 0, data: [{ id: '510', name: '郑州师范学院' }] }
      throw new Error('Unexpected network in unauthenticated state: ' + url)
    },
  })
  ui.w.__mount('PocketPage', {
    accounts: baseAccounts(false),
    onAccountsChange: () => {},
    onOpenScanner: () => {},
    onBack: () => {},
    onToast: () => {},
  })
  await delay(30)

  const page = ui.$('.sub-view.pocket-page')
  assert.ok(page)
  assert.ok(page.querySelector(':scope > .sub-header'))
  assert.ok(page.querySelector(':scope > .sub-pad.pocket-sheet'))

  const card = ui.$('.pocket-login-card')
  assert.ok(card, 'tonal login card rendered')
  assert.match(card.textContent, /登录/)
  const pwd = card.querySelector('.pwd-field input')
  assert.equal(pwd.type, 'password')
  await ui.click(card.querySelector('.pwd-field button'))
  assert.equal(card.querySelector('.pwd-field input').type, 'text')
  assert.equal(ui.requests.length, 0, 'mounting logged-out PocketPage makes zero network requests')
})

test('PocketPage session expiry on 401 overview calls onAccountsChange with pocket.connected=false', async t => {
  const changes = []
  const ui = await setup(t, {
    pocketSession: true,
    fetchHandler: async (url) => {
      if (url.includes('apis/activity/list')) {
        return new Response(JSON.stringify({ code: 401, message: 'Please Login' }), {
          status: 401, headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('apis/user/pc-info') || url.includes('apis/todo/')) return { code: 0, data: {} }
      throw new Error('Unexpected Pocket URL: ' + url)
    },
  })
  ui.w.__mount('PocketPage', {
    accounts: baseAccounts(true),
    onAccountsChange: next => {
      changes.push(next)
      // Mirror parent controlled state update so login card renders cleanly
      ui.w.__update('PocketPage', {
        accounts: next,
        onAccountsChange: n => changes.push(n),
        onOpenScanner: () => {},
        onBack: () => {},
        onToast: () => {},
      })
    },
    onOpenScanner: () => {},
    onBack: () => {},
    onToast: () => {},
  })

  await ui.wait(() => changes.some(c => c.pocket && c.pocket.connected === false), 'onAccountsChange pocket.connected=false')
  await ui.wait(() => ui.$('.pocket-login-card'), 'login card appears after session expiry')
  assert.equal(ui.$('.pocket-summary-card'), null, 'connected KPI card removed')
})

test('PocketPage activity sheet shows one smart primary CTA, contextual GPS and Esc-closable 15s QR pass', async t => {
  const ui = await setup(t, {
    pocketSession: true,
    fetchHandler: async (url) => {
      if (url.includes('apis/activity/list')) {
        return {
          code: 0,
          data: {
            list: [{ id: 99, name: '湖畔读书分享会', address: '图书馆报告厅', startTime: '2026-12-28 14:00', endTime: '2026-12-28 16:00', statusName: '未开始', credit: '1', joinUserCount: '20', allowUserCount: '50' }],
          },
        }
      }
      if (url.includes('apis/user/pc-info')) return { code: 0, data: { credit: '4.5', cx: '100', puAmount: '30' } }
      if (url.includes('apis/todo/')) return { code: 0, data: { total: 0, list: [] } }
      if (url.includes('apis/activity/info')) {
        return {
          code: 0,
          data: {
            id: 99, name: '湖畔读书分享会', address: '图书馆报告厅', startTime: '2026-12-28 14:00', endTime: '2026-12-28 16:00',
            statusName: '未开始', credit: '1', content: '一起读一本书',
            buttonList: [{ name: '报名活动', event: 'join', disable: false }],
          },
        }
      }
      if (url.includes('apis/activity/sign/result')) return { code: 0, data: {} }
      if (url.includes('apis/activity/news/list')) return { code: 0, data: { list: [] } }
      throw new Error('Unexpected Pocket URL: ' + url)
    },
  })
  ui.w.__mount('PocketPage', {
    accounts: baseAccounts(true),
    onAccountsChange: () => {},
    onOpenScanner: () => {},
    onBack: () => {},
    onToast: () => {},
  })

  await ui.wait(() => ui.buttonByText('湖畔读书分享会'), 'activity list loaded')
  await ui.click(ui.buttonByText('湖畔读书分享会'))
  await ui.wait(() => ui.$('.pocket-detail-sheet'), 'detail sheet opened')

  const sheet = ui.$('.sheet-panel')
  const primaries = [...sheet.querySelectorAll('.pocket-detail-sheet .btn.primary')].filter(b => !b.disabled || true)
  assert.equal(primaries.length, 1, 'exactly one .btn.primary in detail sheet')
  assert.match(primaries[0].textContent, /报名/)
  assert.equal(sheet.querySelector('#pocket-gps'), null, 'GPS field hidden for join action')
  assert.ok(ui.buttonByText('收藏活动', sheet))
  assert.ok(ui.buttonByText('评价', sheet))

  // 亮码弹窗：白底黑码、15 秒进度条、Esc 关闭
  await ui.click(ui.$('button[aria-label="我的 PU 身份码"]'))
  const overlay = await ui.wait(() => ui.$('.pocket-bright-overlay'), 'PU QR overlay open')
  await delay(30)
  assert.ok(overlay.querySelector('.pocket-qr-progress-bar'))
  assert.equal(overlay.querySelector('.bright-pass-code svg rect').getAttribute('fill'), '#ffffff')
  assert.equal(overlay.querySelector('.bright-pass-code svg path').getAttribute('fill'), '#111827')
  ui.w.dispatchEvent(new ui.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await ui.wait(() => !ui.$('.pocket-bright-overlay'), 'PU QR overlay closes on Escape')
})

test('ElectricityPage collapses meter form behind 管理绑定宿舍 when already bound', async t => {
  const ui = await setup(t)
  const state = emptyState()
  state.electricity = {
    account: '20240001',
    rooms: [{ roomName: '东苑_1_101', remainingKwh: 48.5, usedKwh: 12.3, isPoweredOn: true }],
    fetchedAt: 1700000000000,
    threshold: 15,
  }
  ui.w.__mount('ElectricityPage', {
    state,
    accounts: baseAccounts(false),
    onUpdateElectricity: () => {},
    onOpenTeachingLogin: () => {},
    onBack: () => {},
    onToast: () => {},
  })
  await delay(15)
  assert.equal(ui.$('#meter-account'), null, 'query form hidden by default when bound rooms exist')
  const toggle = ui.buttonByText('管理绑定宿舍')
  assert.ok(toggle)
  await ui.click(toggle)
  assert.ok(ui.$('#meter-account'), 'query form appears after clicking toggle')
  assert.equal(ui.requests.length, 0)
})
