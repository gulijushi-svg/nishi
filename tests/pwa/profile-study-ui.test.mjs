import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { emptyState } from '../../pwa/data.js'

// All tests run in isolated JSDOM instances with synthetic fixtures.
// Real network calls and window.confirm dialogs are trapped and asserted never to fire.
const require = createRequire(new URL('../../pwa/package.json', import.meta.url))
const { JSDOM, VirtualConsole } = require('jsdom')
const { buildSync } = require('esbuild')
const pwaDir = fileURLToPath(new URL('../../pwa/', import.meta.url))

function bundleViews(entries) {
  const imports = entries.map((e, i) => `import { ${e.name} as C${i} } from './${e.path}'`).join('\n')
  const table = entries.map((e, i) => `  ${e.name}: C${i}`).join(',\n')
  const code = buildSync({
    absWorkingDir: pwaDir,
    stdin: {
      resolveDir: pwaDir,
      loader: 'tsx',
      contents: `
        import { h, render } from 'preact'
        ${imports}
        const VIEWS = {
        ${table}
        }
        window.__mountView = (name, props) => {
          render(h(VIEWS[name], props), document.getElementById('app'))
        }
        window.__unmountView = () => {
          render(null, document.getElementById('app'))
        }
      `,
    },
    bundle: true, write: false, platform: 'browser', format: 'iife',
    jsx: 'automatic', jsxImportSource: 'preact',
    loader: { '.css': 'empty', '.png': 'empty', '.webp': 'empty' },
    define: { 'import.meta.env.PROD': 'false' },
  }).outputFiles[0].text
  return code
}

const bundle = bundleViews([
  { name: 'AccountsPage', path: 'src/views/profile/AccountsPage.tsx' },
  { name: 'ProfileTabView', path: 'src/views/profile/ProfileTabView.tsx' },
  { name: 'AppearancePage', path: 'src/views/profile/AppearancePage.tsx' },
  { name: 'StudyTabView', path: 'src/views/academic/StudyTabView.tsx' },
])

const THEMES = buildSync({
  absWorkingDir: pwaDir,
  stdin: { contents: `export { PALETTES } from './src/theme.ts';`, resolveDir: pwaDir, loader: 'ts' },
  bundle: true, write: false, format: 'cjs', platform: 'browser',
})
const themeModule = { exports: {} }
new Function('module', 'exports', THEMES.outputFiles[0].text)(themeModule, themeModule.exports)
const PALETTES = themeModule.exports.PALETTES

function makeAccounts(overrides = {}) {
  return {
    teaching: { connected: false },
    xuexitong: { connected: false },
    water: { connected: false },
    wash: { connected: false },
    pocket: { connected: false },
    pickup: { taobao: { connected: false } },
    ...overrides,
  }
}

async function mountView(t, name, props) {
  const errors = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', err => {
    const e = err.cause || err
    if (/Not implemented: navigation/.test(String(e?.message || err.message))) return
    errors.push(e)
  })
  const { window: w } = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', {
    url: 'https://pwa.test/',
    pretendToBeVisual: true,
    runScripts: 'outside-only',
    virtualConsole: vc,
  })
  const fetchCalls = []
  const confirmCalls = []
  w.scrollTo = () => {}
  w.HTMLElement.prototype.scrollTo = () => {}
  w.matchMedia = query => ({
    matches: query.includes('reduce'),
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent() { return false },
  })
  w.fetch = async url => {
    fetchCalls.push(String(url))
    throw new Error(`Unexpected network fetch in UI test: ${url}`)
  }
  w.confirm = msg => {
    confirmCalls.push(String(msg))
    throw new Error('window.confirm must never be called by polished views')
  }
  w.alert = () => { throw new Error('window.alert must never be called') }

  w.eval(bundle)
  w.__mountView(name, props)
  await delay(15)

  t.after(async () => {
    w.__unmountView()
    await delay(30)
    w.close()
    assert.deepEqual(fetchCalls, [], 'no network requests may be made by UI components')
    assert.deepEqual(confirmCalls, [], 'window.confirm must never be called')
    assert.deepEqual(errors.map(e => e.stack || String(e)), [])
  })

  return w
}

function allButtons(w, root = w.document) {
  return [...root.querySelectorAll('button')]
}
function buttonByText(w, text, root = w.document) {
  return allButtons(w, root).find(b => b.textContent.includes(text))
}
function buttonByExact(w, text, root = w.document) {
  return allButtons(w, root).find(b => b.textContent.trim() === text)
}
async function clickAndFlush(w, el) {
  assert.ok(el, 'element to click must exist')
  assert.equal(el.disabled, false, 'element to click must be enabled')
  el.click()
  await delay(15)
}
async function finishSheetClose(w) {
  await delay(10)
  const panel = w.document.querySelector('.sheet-panel')
  if (panel) {
    const ev = new w.Event('transitionend', { bubbles: true })
    Object.defineProperty(ev, 'propertyName', { value: 'transform' })
    panel.dispatchEvent(ev)
  }
  await delay(15)
}

test('AccountsPage: taobao-only connection logs out pickup on a single click with no confirm', async t => {
  const calls = []
  const subRoutes = []
  const accounts = makeAccounts({ pickup: { taobao: { connected: true, nick: '测试昵称' } } })
  const w = await mountView(t, 'AccountsPage', {
    accounts,
    onOpenTeachingLogin: () => {},
    onOpenSub: s => subRoutes.push(s),
    onLogoutService: async s => { calls.push(s) },
    onBack: () => {},
  })

  assert.equal(w.document.querySelector('.sub-view > .sub-header h1')?.textContent, '校园服务账户')
  assert.ok(w.document.querySelector('.sub-view > .sub-pad'), 'body wrapped in direct sub-pad')
  assert.equal(buttonByText(w, '退出全部'), undefined, 'no logout-all button')

  const logoutBtns = allButtons(w).filter(b => b.textContent.includes('退出'))
  assert.equal(logoutBtns.length, 1, 'only connected service renders a logout button')
  assert.equal(allButtons(w).filter(b => b.textContent.includes('去连接')).length, 5)

  await clickAndFlush(w, logoutBtns[0])
  assert.deepEqual(calls, ['pickup'], 'exactly one logout call for pickup without dialog')
  assert.deepEqual(subRoutes, [])
})

test('AccountsPage: with every service connected, first 退出 button is still pickup and others map correctly', async t => {
  const calls = []
  const accounts = makeAccounts({
    pickup: { taobao: { connected: true, nick: '淘宝A' }, sf: { connected: true }, pdd: { connected: true } },
    teaching: { connected: true, account: '20260001', student: { id: '1', name: '同学' } },
    xuexitong: { connected: true, account: '138****0000' },
    water: { connected: true, phone: '13812340000' },
    wash: { connected: true, phone: '13812340000' },
    pocket: { connected: true, realname: '测试' },
  })
  const w = await mountView(t, 'AccountsPage', {
    accounts,
    onOpenTeachingLogin: () => {},
    onOpenSub: () => {},
    onLogoutService: async s => { calls.push(s) },
    onBack: () => {},
  })

  const logoutBtns = allButtons(w).filter(b => b.textContent.includes('退出'))
  assert.equal(logoutBtns.length, 6)
  assert.ok(w.document.body.textContent.includes('顺丰') && w.document.body.textContent.includes('拼多多'))

  await clickAndFlush(w, logoutBtns[0])
  assert.deepEqual(calls, ['pickup'], 'first 退出 on page is pickup regardless of other connections')

  const teachingRow = [...w.document.querySelectorAll('.group-row')].find(r => r.textContent.includes('正方教务系统'))
  await clickAndFlush(w, teachingRow.querySelector('button'))
  assert.deepEqual(calls, ['pickup', 'teaching'])
})

test('ProfileTabView: 导出本地备份 is visible on mount and calls handler; clear uses BottomSheet confirmation', async t => {
  let exportCount = 0
  let clearCount = 0
  const subRoutes = []

  const w = await mountView(t, 'ProfileTabView', {
    state: { ...emptyState(), studentName: '' },
    accounts: makeAccounts(),
    palette: 'classic',
    mode: 'light',
    repliedCount: 2,
    onChangePalette: () => {},
    onChangeMode: () => {},
    onOpenSub: s => subRoutes.push(s),
    onOpenTeachingLogin: () => {},
    onOpenTerm: () => {},
    onOpenImport: () => {},
    onExportBackup: () => { exportCount += 1 },
    onOpenInstall: () => {},
    onClearAll: () => { clearCount += 1 },
  })

  const exportBtn = buttonByText(w, '导出本地备份')
  assert.ok(exportBtn, 'export backup button is rendered on initial render')
  assert.ok(!exportBtn.closest('.sheet-panel'), 'export backup is not inside a sheet')
  assert.equal(w.document.querySelector('.sheet-panel'), null, 'no modal on initial render')
  await clickAndFlush(w, exportBtn)
  assert.equal(exportCount, 1)

  const adminLink = w.document.querySelector('a[href="./admin"]')
  assert.ok(adminLink && adminLink.textContent.includes('运营总览后台'))
  assert.ok(adminLink.closest('.profile-foot-block'), 'admin link lives in footer')

  await clickAndFlush(w, buttonByText(w, '主题详情'))
  assert.deepEqual(subRoutes, ['appearance'])

  await clickAndFlush(w, buttonByText(w, '清空本地所有数据'))
  assert.equal(clearCount, 0, 'onClearAll not called before confirmation')
  const sheet = w.document.querySelector('.sheet-panel')
  assert.ok(sheet, 'BottomSheet confirmation is shown')
  assert.ok(buttonByText(w, '确认清空', sheet))

  await clickAndFlush(w, buttonByText(w, '取消', sheet))
  await finishSheetClose(w)
  assert.equal(clearCount, 0, 'cancel does not clear data')

  await clickAndFlush(w, buttonByText(w, '清空本地所有数据'))
  const confirmBtn = buttonByText(w, '确认清空', w.document.querySelector('.sheet-panel'))
  await clickAndFlush(w, confirmBtn)
  assert.equal(clearCount, 1, '确认清空 triggers onClearAll')
})

test('AppearancePage: live preview uses palette tokens with no #13284d, preview toggle and palette chips work', async t => {
  const paletteCalls = []
  const modeCalls = []

  const w = await mountView(t, 'AppearancePage', {
    palette: 'paper',
    mode: 'dark',
    onChangePalette: p => paletteCalls.push(p),
    onChangeMode: m => modeCalls.push(m),
    onBack: () => {},
  })

  assert.equal(w.document.querySelector('.sub-view > .sub-header h1')?.textContent, '外观与主题')
  assert.ok(!w.document.body.innerHTML.includes('13284d'), 'no legacy #13284d anywhere in markup')
  const preview = w.document.querySelector('.apv-window')
  assert.ok(preview, 'live mini UI preview rendered')
  const hexToRgb = hex => {
    const n = parseInt(hex.slice(1), 16)
    return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
  }
  const paperDarkBg = PALETTES.find(p => p.id === 'paper').dark['--sheet-bg']
  assert.equal(preview.style.backgroundColor, hexToRgb(paperDarkBg))

  await clickAndFlush(w, buttonByExact(w, '浅色预览'))
  const paperLightBg = PALETTES.find(p => p.id === 'paper').light['--sheet-bg']
  assert.equal(w.document.querySelector('.apv-window').style.backgroundColor, hexToRgb(paperLightBg))
  assert.deepEqual(modeCalls, [], 'preview toggle does not call onChangeMode')

  await clickAndFlush(w, buttonByExact(w, '浅色'))
  await clickAndFlush(w, buttonByExact(w, '自动'))
  assert.deepEqual(modeCalls, ['light', 'system'])

  const chips = [...w.document.querySelectorAll('.palette-chip')]
  assert.equal(chips.length, PALETTES.length)
  const pineChip = chips.find(c => c.textContent.includes('松烟青'))
  await clickAndFlush(w, pineChip)
  assert.deepEqual(paletteCalls, ['pine'])
})

test('StudyTabView: surfaces open Xuexitong tasks, preserves original note index, and exam shortcuts', async t => {
  const opened = []
  const toggled = []
  const edited = []
  let added = 0

  const base = emptyState()
  const state = {
    ...base,
    notes: [
      { kind: '作业', course: '高等数学', content: '第一章习题（已完成）', due: '2099-01-01', done: true },
      { kind: '笔记', course: '线性代数', content: '矩阵秩的复习笔记', due: '', done: false },
      { kind: '作业', course: '数据结构', content: '链表实验报告', due: '2099-01-05', done: false },
    ],
    doneTaskKeys: ['done-task'],
    notices: {
      tasks: [
        { key: 'done-task', kind: '作业', courseName: '英语', title: '已经完成的阅读任务', deadline: '明天', notSubmitted: false, reminderCount: 0, timeText: '', url: '' },
        { key: 'open-task', kind: '作业', courseName: '操作系统', title: '进程调度大作业未交', deadline: '本周五 23:59', notSubmitted: true, reminderCount: 2, timeText: '昨天', url: '' },
      ],
      changes: [],
      notices: [],
      syncedAt: 0,
    },
    exams: [
      { course: '大学物理', time: '2099-01-10 09:00-11:00', place: '明理楼 101', campus: '东校区', seat: '18', examName: '期末' },
      { course: '概率论', time: '2099-01-12 14:00-16:00', place: '明理楼 203', campus: '东校区', seat: '05', examName: '期末' },
    ],
  }

  const w = await mountView(t, 'StudyTabView', {
    state,
    accounts: makeAccounts({ xuexitong: { connected: true, account: 'xxt' } }),
    onOpenSub: s => opened.push(s),
    onAddNote: () => { added += 1 },
    onEditNote: (n, idx) => edited.push([n.content, idx]),
    onToggleNote: idx => toggled.push(idx),
  })

  assert.ok(w.document.querySelector('.tab-view.study-view'))
  assert.ok(!w.document.querySelector('.study-view > .sub-pad'), 'tab view does not use sub-pad wrapper')

  assert.ok(w.document.body.textContent.includes('进程调度大作业未交'), 'open Xuexitong task title rendered')
  assert.ok(!w.document.body.textContent.includes('已经完成的阅读任务'), 'done Xuexitong task is excluded')
  assert.ok(w.document.body.textContent.includes('学习通'))

  const noteKinds = [...w.document.querySelectorAll('.study-note .study-note-kind')].map(el => el.textContent)
  assert.deepEqual(noteKinds, ['作业', '笔记', '作业'])

  const targetRow = [...w.document.querySelectorAll('.group-row.study-note')].find(r => r.textContent.includes('链表实验报告'))
  assert.ok(targetRow)
  await clickAndFlush(w, targetRow.querySelector('.note-check'))
  assert.deepEqual(toggled, [2], 'onToggleNote receives original index in state.notes')

  await clickAndFlush(w, targetRow.querySelector('button.body'))
  assert.deepEqual(edited, [['链表实验报告', 2]], 'onEditNote receives original index')

  const taskRow = [...w.document.querySelectorAll('.study-xtt-row')].find(r => r.textContent.includes('进程调度大作业未交'))
  await clickAndFlush(w, taskRow)
  assert.deepEqual(opened, ['notices'])

  const segTrack = w.document.querySelector('.study-filter-bar .seg-track')
  await clickAndFlush(w, buttonByText(w, '笔记', segTrack))
  assert.equal(w.document.querySelector('.study-xuexitong'), null, 'Xuexitong block hidden under 笔记 filter')
  assert.ok(!w.document.body.textContent.includes('链表实验报告'))
  assert.ok(w.document.body.textContent.includes('矩阵秩的复习笔记'))

  await clickAndFlush(w, buttonByText(w, '大学物理'))
  assert.deepEqual(opened, ['notices', 'exams'])

  await clickAndFlush(w, buttonByExact(w, '记一条', w.document.querySelector('.page-native-head')))
  assert.equal(added, 1)
})
