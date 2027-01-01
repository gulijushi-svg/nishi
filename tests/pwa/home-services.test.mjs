import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

const require = createRequire(new URL('../../pwa/package.json', import.meta.url))
const { JSDOM, VirtualConsole } = require('jsdom')
const { buildSync } = require('esbuild')
const pwaDir = fileURLToPath(new URL('../../pwa/', import.meta.url))

// 纯函数直接 import（Node 24 支持类型擦除）
const {
  DEFAULT_HOME_SERVICE_ORDER,
  HOME_SERVICE_ORDER_KEY,
  findSlotAtPoint,
  isDefaultServiceOrder,
  moveService,
  normalizeServiceOrder,
  readServiceOrder,
  writeServiceOrder,
} = await import(pathToFileURL(`${pwaDir}src/homeServices.ts`).href)

test('normalizeServiceOrder filters unknown/duplicates and appends missing defaults', () => {
  const input = ['classroom', 'hacker', 'classroom', 42, 'electricity']
  const out = normalizeServiceOrder(input)
  assert.equal(out.length, DEFAULT_HOME_SERVICE_ORDER.length)
  assert.deepEqual(out.slice(0, 2), ['classroom', 'electricity'])
  assert.ok(!out.includes('hacker'))
  assert.deepEqual(new Set(out), new Set(DEFAULT_HOME_SERVICE_ORDER))
})

test('moveService moves within bounds and clamps out-of-range target', () => {
  const base = [...DEFAULT_HOME_SERVICE_ORDER]
  const movedToTop = moveService(base, 'classroom', 0)
  assert.equal(movedToTop[0], 'classroom')
  assert.equal(base[7], 'classroom', 'original array is not mutated')
  assert.deepEqual(moveService(base, 'water', -10), moveService(base, 'water', 0))
  assert.deepEqual(moveService(base, 'water', 999), moveService(base, 'water', base.length - 1))
  assert.deepEqual(moveService(base, 'nonexistent', 0), base)
})

test('read/write service order persists only custom orders and clears key on default', () => {
  const store = new Map()
  const storage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
    removeItem: k => store.delete(k),
  }
  assert.deepEqual(readServiceOrder(storage), [...DEFAULT_HOME_SERVICE_ORDER])
  const custom = moveService(DEFAULT_HOME_SERVICE_ORDER, 'pickup', 0)
  writeServiceOrder(custom, storage)
  assert.ok(store.has(HOME_SERVICE_ORDER_KEY))
  assert.equal(readServiceOrder(storage)[0], 'pickup')
  writeServiceOrder(DEFAULT_HOME_SERVICE_ORDER, storage)
  assert.equal(store.has(HOME_SERVICE_ORDER_KEY), false)
  assert.ok(isDefaultServiceOrder(readServiceOrder(storage)))
  storage.setItem(HOME_SERVICE_ORDER_KEY, '{bad json')
  assert.deepEqual(readServiceOrder(storage), [...DEFAULT_HOME_SERVICE_ORDER])
})

test('findSlotAtPoint uses hysteresis margin and returns -1 outside slots', () => {
  const slots = [
    { left: 0, top: 0, width: 100, height: 100 },
    { left: 110, top: 0, width: 100, height: 100 },
  ]
  assert.equal(findSlotAtPoint(50, 50, slots), 0)
  assert.equal(findSlotAtPoint(160, 50, slots), 1)
  assert.equal(findSlotAtPoint(103, 50, slots), -1, 'gap / margin zone between slots is ignored')
  assert.equal(findSlotAtPoint(-10, -10, slots), -1)
})

// ---- Component tests: mount LiveUtilities in jsdom ----
const bundle = buildSync({
  absWorkingDir: pwaDir,
  stdin: {
    resolveDir: pwaDir,
    contents: `
      import { h, render } from 'preact'
      import { act } from 'preact/test-utils'
      import { LiveUtilities } from './src/views/HomeView.tsx'
      window.__unmountUtilities = () => act(() => render(null, document.getElementById('app')))
      window.__mountUtilities = (onOpenSub) => {
        const state = {
          grades: [], exams: [], parcels: [], notices: { tasks: [], changes: [] },
          doneTaskKeys: [], electricity: { rooms: [], threshold: 15 },
        }
        const accounts = {
          teaching: { connected: false }, xuexitong: { connected: false }, water: { connected: false },
          wash: { connected: false }, pocket: { connected: false },
        }
        return act(() => render(h(LiveUtilities, {
          state, accounts,
          waterSummary: { deviceName: '' },
          washSummary: { freeCount: null },
          onOpenSub,
        }), document.getElementById('app')))
      }
    `,
  },
  bundle: true, write: false, platform: 'browser', format: 'iife',
  jsx: 'automatic', jsxImportSource: 'preact',
  loader: { '.css': 'empty' },
  define: { 'import.meta.env.PROD': 'false' },
}).outputFiles[0].text

function layoutStub(w, isDesktop = false) {
  // 给每个 .util-board 子磁贴分配确定的几何矩形，模拟 4 列（移动端）或 5 列（展开的岩彩桌面）网格
  const origGetRect = w.HTMLElement.prototype.getBoundingClientRect
  const columns = board => isDesktop && board.classList.contains('is-expanded') ? 5 : 4
  const visible = board => Array.from(board.querySelectorAll('.util-cap')).filter((_, i) => i < 4 || board.classList.contains('is-expanded'))
  const colW = 80
  const rowH = 72
  const gap = 8

  w.HTMLElement.prototype.getBoundingClientRect = function () {
    const svcId = this.dataset?.serviceId
    const board = this.closest?.('.util-board') || (this.classList?.contains('util-board') ? this : null)
    if (!board) return origGetRect.call(this)

    const visibleTiles = visible(board)
    const cols = columns(board)
    const boardLeft = 16
    const boardTop = 200
    if (this.classList.contains('util-board')) {
      return { left: boardLeft, top: boardTop, width: cols * (colW + gap), height: Math.ceil(visibleTiles.length / cols) * (rowH + gap), right: boardLeft + 360, bottom: boardTop + 260 }
    }
    const i = visibleTiles.indexOf(this)
    if (i < 0) return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }
    const col = i % cols
    const row = Math.floor(i / cols)
    const left = boardLeft + col * (colW + gap)
    const top = boardTop + row * (rowH + gap)
    return { left, top, width: colW, height: rowH, right: left + colW, bottom: top + rowH }
  }
  // offsetLeft/offsetTop/offsetWidth/offsetHeight 与上面几何一致
  Object.defineProperty(w.HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get() { return this.classList?.contains('util-board') ? cols * (colW + gap) : this.closest?.('.util-board') ? colW : 80 },
  })
  Object.defineProperty(w.HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() { return this.classList?.contains('util-board') ? rowH : this.closest?.('.util-board') ? rowH : 72 },
  })
  Object.defineProperty(w.HTMLElement.prototype, 'offsetLeft', {
    configurable: true,
    get() {
      if (!this.closest?.('.util-board') || this.classList?.contains('util-board')) return 0
      const board = this.closest('.util-board')
      const visibleTiles = visible(board)
      const cols = columns(board)
      const idx = Math.max(0, visibleTiles.indexOf(this))
      return (idx % cols) * (colW + gap)
    },
  })
  Object.defineProperty(w.HTMLElement.prototype, 'offsetTop', {
    configurable: true,
    get() {
      if (!this.closest?.('.util-board') || this.classList?.contains('util-board')) return 0
      const board = this.closest('.util-board')
      const visibleTiles = visible(board)
      const cols = columns(board)
      const idx = Math.max(0, visibleTiles.indexOf(this))
      return Math.floor(idx / cols) * (rowH + gap)
    },
  })
  w.HTMLElement.prototype.checkVisibility = function () {
    if (!this.closest?.('.util-board')) return true
    const r = this.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  }
}

async function setupUi(t, { preOrder, isDesktop = false, reduced = false } = {}) {
  const errors = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', err => errors.push(err.cause || err))
  const { window: w } = new JSDOM('<div id="app"></div>', { url: 'https://pwa.test/', pretendToBeVisual: true, runScripts: 'outside-only', virtualConsole: vc })
  t.after(() => {
    w.close()
    assert.deepEqual(errors.map(e => e?.stack || String(e)), [])
  })
  w.HTMLElement.prototype.animate = function () { const a = { onfinish: null, cancel() {} }; setTimeout(() => a.onfinish && a.onfinish(), 5); return a }
  w.navigator.vibrate = () => true
  w.matchMedia = () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} })
  w.Element.prototype.scrollIntoView = () => {}
  layoutStub(w, isDesktop)
  w.eval(bundle)
  const opened = []
  if (preOrder) w.localStorage.setItem(HOME_SERVICE_ORDER_KEY, JSON.stringify(preOrder))
  // Flush Preact effects before dispatching real pointer events, even on busy runners.
  await w.__mountUtilities(id => opened.push(id))
  const tiles = () => Array.from(w.document.querySelectorAll('.util-cap[data-service-id]')).map(el => el.dataset.serviceId)
  const tile = id => w.document.querySelector(`.util-cap[data-service-id="${id}"]`)
  return { w, opened, tiles, tile }
}

function firePointer(w, target, type, clientX, clientY, pointerType = 'mouse', pointerId = 1) {
  // jsdom 无 PointerEvent 构造器时用 MouseEvent 补属性
  let ev
  if (typeof w.PointerEvent === 'function') {
    ev = new w.PointerEvent(type, { bubbles: true, cancelable: true, clientX, clientY, button: 0, pointerId, pointerType, isPrimary: true })
  } else {
    ev = new w.MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY, button: 0 })
    Object.assign(ev, { pointerId, pointerType, isPrimary: true })
  }
  target.dispatchEvent(ev)
}

test('UI default order shows the original first four services and persists custom reorder across remount', async t => {
  const ui = await setupUi(t)
  assert.deepEqual(ui.tiles().slice(0, 4), ['electricity', 'pickup', 'water', 'wash'])
  assert.equal(ui.w.document.querySelector('.util-reset'), null)

  // 鼠标按住「学业成绩」(第 5 个，收起态 display:none 在测试桩里按非展开处理，先展开)
  ui.w.document.querySelector('.util-toggle').click()
  await delay(0)
  const grades = ui.tile('grades')
  // 展开后第 5 项位于第 2 行第 1 列：中心 (16+40, 200+88+36) = (56, 324)
  firePointer(ui.w, grades, 'pointerdown', 56, 324, 'mouse')
  // 仅移动 2px（小于鼠标 8px 阈值）不应触发拖拽
  firePointer(ui.w, ui.w, 'pointermove', 58, 324, 'mouse')
  await delay(10)
  assert.equal(ui.w.document.querySelector('.util-drag-ghost'), null, 'sub-threshold mouse move does not lift tile')
  // 继续移动到第一个磁贴中心 (56, 236)
  firePointer(ui.w, ui.w, 'pointermove', 56, 236, 'mouse')
  await delay(10)
  assert.ok(ui.w.document.querySelector('.util-drag-ghost'), 'ghost is rendered while dragging')
  assert.equal(ui.tiles()[0], 'grades')
  firePointer(ui.w, ui.w, 'pointerup', 56, 236, 'mouse')
  await delay(30)
  assert.equal(ui.w.document.querySelector('.util-drag-ghost'), null, 'ghost cleaned up on pointerup')

  // 拖拽后的合成 click 不应触发打开页面
  ui.tile('grades').click()
  assert.deepEqual(ui.opened, [], 'synthetic click right after drag does not open subpage')

  // 刷新/重挂载后顺序仍在
  await ui.w.__unmountUtilities()
  const opened2 = []
  await ui.w.__mountUtilities(id => opened2.push(id))
  assert.equal(ui.tiles()[0], 'grades')

  // 普通点击其他服务正常跳转
  ui.tile('water').click()
  assert.deepEqual(opened2, ['water'])
})

test('touch long-press activates drag while early movement cancels (scroll-friendly)', async t => {
  const ui = await setupUi(t)
  ui.w.document.querySelector('.util-toggle').click()
  await delay(0)

  // 1) 短按移动超过 8px 在长按 280ms 内取消，不产生 ghost
  firePointer(ui.w, ui.tile('classroom'), 'pointerdown', 320, 324, 'touch', 2)
  firePointer(ui.w, ui.w, 'pointermove', 320, 346, 'touch', 2)
  await delay(220)
  assert.equal(ui.w.document.querySelector('.util-drag-ghost'), null, 'scroll gesture cancels long press')
  firePointer(ui.w, ui.w, 'pointerup', 320, 346, 'touch', 2)

  // 2) 长按超过 280ms 不移动 -> 进入拖拽，移到第 0 位松手
  firePointer(ui.w, ui.tile('classroom'), 'pointerdown', 320, 324, 'touch', 3)
  await delay(310)
  assert.ok(ui.w.document.querySelector('.util-drag-ghost'), 'touch long press lifts tile')
  firePointer(ui.w, ui.w, 'pointermove', 56, 236, 'touch', 3)
  await delay(10)
  assert.equal(ui.tiles()[0], 'classroom')
  firePointer(ui.w, ui.w, 'pointerup', 56, 236, 'touch', 3)
  await delay(30)
  assert.equal(ui.w.document.querySelector('.util-drag-ghost'), null)
})

test('keyboard Space grabs, Arrow keys move, Escape cancels, Space drops', async t => {
  const ui = await setupUi(t)
  ui.w.document.querySelector('.util-toggle').click()
  await delay(0)

  const key = (id, k) => {
    ui.tile(id).dispatchEvent(new ui.w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
  }

  // 空格抓取「宿舍电费」(第 0 位)，按右移一格到第 1 位
  key('electricity', ' ')
  await delay(10)
  assert.equal(ui.tile('electricity').getAttribute('aria-pressed'), 'true')
  key('electricity', 'ArrowRight')
  await delay(10)
  assert.equal(ui.tiles()[1], 'electricity')
  // Esc 取消回快照（键盘抓取态挂在按钮和 window 上均可接收）
  ui.w.dispatchEvent(new ui.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await delay(10)
  assert.equal(ui.tiles()[0], 'electricity')
  assert.equal(ui.tile('electricity').getAttribute('aria-pressed'), null)

  // 同一帧内连按 8 次左移也不丢键（同步 ref 状态），「空教室」(第 7 位) 移到第 0 位
  key('classroom', ' ')
  key('classroom', 'ArrowLeft')
  key('classroom', 'ArrowLeft')
  key('classroom', 'ArrowLeft')
  key('classroom', 'ArrowLeft')
  key('classroom', 'ArrowLeft')
  key('classroom', 'ArrowLeft')
  key('classroom', 'ArrowLeft')
  key('classroom', 'ArrowLeft')
  await delay(10)
  assert.equal(ui.tiles()[0], 'classroom')
  key('classroom', ' ')
  await delay(10)
  assert.equal(ui.tile('classroom').getAttribute('aria-pressed'), null)
  assert.ok(JSON.parse(ui.w.localStorage.getItem(HOME_SERVICE_ORDER_KEY))[0] === 'classroom')

  // 恢复默认按钮出现并生效
  const reset = ui.w.document.querySelector('.util-reset')
  assert.ok(reset)
  reset.click()
  await delay(10)
  assert.deepEqual(ui.tiles().slice(0, 4), ['electricity', 'pickup', 'water', 'wash'])
  assert.equal(ui.w.localStorage.getItem(HOME_SERVICE_ORDER_KEY), null)
})

test('stationary long-press release without movement still opens service on click', async t => {
  const ui = await setupUi(t)
  ui.w.document.querySelector('.util-toggle').click()
  await delay(0)
  const grades = ui.tile('grades')
  firePointer(ui.w, grades, 'pointerdown', 56, 324, 'touch', 9)
  await delay(310)
  assert.ok(ui.w.document.querySelector('.util-drag-ghost'), 'stationary long press lifts tile')
  firePointer(ui.w, ui.w, 'pointerup', 56, 324, 'touch', 9)
  await delay(30)
  // 原地未移动松手后的合成 click 应正常触发 onOpenSub
  firePointer(ui.w, grades, 'click', 56, 324, 'touch', 9)
  await delay(10)
  assert.deepEqual(ui.opened, ['grades'])
})

test('pointer cancellation and window blur discard a live reorder without changing saved favorites', async t => {
  const ui = await setupUi(t)
  const start = ui.tiles()
  for (const event of ['pointercancel', 'blur']) {
    firePointer(ui.w, ui.tile('electricity'), 'pointerdown', 56, 236)
    firePointer(ui.w, ui.w, 'pointermove', 144, 236)
    await delay(10)
    assert.equal(ui.tiles()[0], 'pickup')
    if (event === 'blur') ui.w.dispatchEvent(new ui.w.Event('blur'))
    else firePointer(ui.w, ui.w, event, 144, 236)
    await delay(10)
    assert.deepEqual(ui.tiles(), start)
    assert.equal(ui.w.document.querySelector('.util-drag-ghost'), null)
    assert.equal(ui.w.localStorage.getItem(HOME_SERVICE_ORDER_KEY), null)
  }
})

test('immediately after dropping a tile the expand button still responds', async t => {
  const ui = await setupUi(t)
  firePointer(ui.w, ui.tile('electricity'), 'pointerdown', 56, 236)
  firePointer(ui.w, ui.w, 'pointermove', 144, 236)
  await delay(10)
  firePointer(ui.w, ui.w, 'pointerup', 144, 236)
  ui.w.document.querySelector('.util-toggle').click()
  await delay(10)
  assert.equal(ui.w.document.querySelector('.util-toggle').getAttribute('aria-expanded'), 'true')
  assert.deepEqual(JSON.parse(ui.w.localStorage.getItem(HOME_SERVICE_ORDER_KEY)).slice(0, 2), ['pickup', 'electricity'])
})

test('desktop expansion keeps all ten original nodes and permits dragging the last service into the first four', async t => {
  const ui = await setupUi(t, { isDesktop: true })
  const toggle = ui.w.document.querySelector('.util-toggle')
  const last = ui.tile('accounts')
  assert.equal(last.checkVisibility(), false)
  toggle.click()
  await delay(10)
  assert.equal(ui.tiles().length, 10)
  assert.equal(last.checkVisibility(), true)
  firePointer(ui.w, last, 'pointerdown', 408, 316)
  firePointer(ui.w, ui.w, 'pointermove', 56, 236)
  await delay(10)
  firePointer(ui.w, ui.w, 'pointerup', 56, 236)
  await delay(15)
  toggle.click()
  await delay(10)
  assert.equal(ui.tile('accounts'), last)
  assert.equal(ui.tiles()[0], 'accounts')
  assert.equal(last.checkVisibility(), true)
  assert.equal(ui.tile('wash').checkVisibility(), false)
})
