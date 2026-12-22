import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
const resource = (mode) => new URL(`../../entry/src/main/resources/${mode}/element/nishi_ui.json`, import.meta.url)
const colorMap = (mode) => new Map(JSON.parse(readFileSync(resource(mode), 'utf8')).color.map(({name, value}) => [name, value]))
const linear = (channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
function luminance(color) {
  assert.match(color, /^#[0-9a-f]{6}$/i)
  const channels = color.slice(1).match(/../g).map((part) => linear(parseInt(part, 16) / 255))
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
}
function contrast(foreground, background) {
  const s = [luminance(foreground), luminance(background)].sort((a,b) => b-a)
  return (s[0] + 0.05) / (s[1] + 0.05)
}
const pairs = [
  ['text', 'bg'], ['text', 'surface'], ['text', 'surface_alt'],
  ['muted', 'bg'], ['muted', 'surface'], ['muted', 'surface_alt'],
  ['accent', 'surface'], ['accent', 'accent_soft'],
  ['success', 'surface'], ['warning', 'surface'], ['danger', 'surface'],
  ['focus_text', 'focus'], ['focus_muted', 'focus'], ['on_action', 'action']
]
for (const mode of ['base','dark']) {
  test(`Nishi ${mode} foregrounds meet 4.5:1 contrast on their intended surfaces`, () => {
    const palette = colorMap(mode)
    for (const [foreground, background] of pairs) {
      const ratio = contrast(palette.get('nishi_' + foreground), palette.get('nishi_' + background))
      assert.ok(ratio >= 4.5, `${foreground} on ${background}: ${ratio.toFixed(2)}:1`)
    }
  })
}
test('Light and dark color tokens have identical names', () => {
  assert.deepEqual([...colorMap('base').keys()].sort(), [...colorMap('dark').keys()].sort())
})
