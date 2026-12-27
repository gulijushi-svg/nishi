import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

// Unit-test BottomSheet dismissal semantics without real network, timers beyond microtasks, or CSS loading.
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
      import { useState } from 'preact/hooks'
      import { BottomSheet } from './src/components/BottomSheet.tsx'
      window.__renderHost = (onCloseSpy) => {
        function Host() {
          const [isOpen, setIsOpen] = useState(true)
          window.__setSheetOpen = setIsOpen
          return h(BottomSheet, { open: isOpen, title: '课程详情', onClose: () => { onCloseSpy(); setIsOpen(false) } }, h('p', null, '内容'))
        }
        render(h(Host), document.getElementById('app'))
      }
    `,
  },
  bundle: true, write: false, platform: 'browser', format: 'iife',
  jsx: 'automatic', jsxImportSource: 'preact',
  loader: { '.css': 'empty' },
  define: { 'import.meta.env.PROD': 'false' },
}).outputFiles[0].text

async function setup(t, { reduced = false } = {}) {
  const errors = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', err => errors.push(err.cause || err))
  const { window: w } = new JSDOM('<div id="app"></div>', { url: 'https://pwa.test/', pretendToBeVisual: true, runScripts: 'outside-only', virtualConsole: vc })
  t.after(() => {
    w.close()
    assert.deepEqual(errors.map(e => e?.stack || String(e)), [])
  })
  w.HTMLElement.prototype.scrollTo = () => {}
  w.matchMedia = () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} })
  let closeCalls = 0
  w.eval(bundle)
  w.__renderHost(() => { closeCalls++ })
  await delay(0)
  return { w, closeCalls: () => closeCalls, $: s => w.document.querySelector(s) }
}

test('Escape runs paired closing transition before unmounting via transitionend', async t => {
  const ui = await setup(t)
  assert.ok(ui.$('.sheet-panel'))
  ui.w.dispatchEvent(new ui.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await delay(0)
  const panel = ui.$('.sheet-panel')
  assert.ok(panel, 'sheet stays mounted during exit animation')
  assert.ok(panel.classList.contains('is-closing'))
  assert.equal(panel.getAttribute('aria-hidden'), 'true')
  assert.equal(ui.closeCalls(), 0, 'parent onClose waits for exit transition')

  const te = new ui.w.Event('transitionend', { bubbles: true })
  Object.defineProperty(te, 'propertyName', { value: 'transform' })
  panel.dispatchEvent(te)
  await delay(0)
  assert.equal(ui.closeCalls(), 1)
  assert.equal(ui.$('.sheet-panel'), null)
})

test('programmatic open=false (e.g. logout) unmounts immediately without lingering exit node', async t => {
  const ui = await setup(t)
  assert.ok(ui.$('.sheet-panel'))
  ui.w.__setSheetOpen(false)
  await delay(0)
  assert.equal(ui.$('.sheet-panel'), null)
})

test('prefers-reduced-motion closes immediately on Escape without animation delay', async t => {
  const ui = await setup(t, { reduced: true })
  ui.w.dispatchEvent(new ui.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await delay(0)
  assert.equal(ui.closeCalls(), 1)
  assert.equal(ui.$('.sheet-panel'), null)
})
