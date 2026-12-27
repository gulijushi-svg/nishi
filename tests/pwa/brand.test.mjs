import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = name => readFileSync(new URL(name, import.meta.url))

test('PWA uses the native welcome logo unchanged', () => {
  assert.deepEqual(read('../../pwa/src/nishi-logo.png'),
    read('../../app/src/main/res/drawable-nodpi/ic_app_logo.png'))
})

test('install icons and Apple touch icon are opaque PNGs in their declared sizes', () => {
  const manifest = JSON.parse(read('../../pwa/public/manifest.webmanifest'))
  const apple = read('../../pwa/index.html').toString().match(/rel="apple-touch-icon" href="([^"]+)"/)
  assert.ok(apple)
  const icons = [...manifest.icons, { src: apple[1], sizes: '180x180' }]
  for (const icon of icons) {
    const png = read('../../pwa/public/' + icon.src)
    assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a')
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes)
    assert.equal(png[25], 2, 'RGB without an alpha channel')
    assert.equal(png.includes(Buffer.from('tRNS')), false)
  }
})
