import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const colors = (theme) => new Map(JSON.parse(readFileSync(new URL(
  '../../entry/src/main/resources/' + theme + '/element/nishi_shell.json', import.meta.url), 'utf8'))
  .color.map(x => [x.name.replace('nishi_shell_', ''), x.value]))
const light = colors('base')
const dark = colors('dark')

function rgba(raw) {
  const bytes = raw.slice(1).match(/../g).map(byte => parseInt(byte, 16) / 255)
  return bytes.length === 4 ? [bytes[1], bytes[2], bytes[3], bytes[0]] : [...bytes, 1]
}
function contrast(foreground, background) {
  const fg = rgba(foreground), bg = rgba(background)
  const lum = (r,g,b) => [r,g,b].reduce((total,c,i) =>
    total + (c < 0.04045 ? c/12.92 : ((c+0.055)/1.055) ** 2.4) * [0.2126,0.7152,0.0722][i], 0)
  const fgLum = lum(...fg.slice(0,3).map((v,i) => v * fg[3] + bg[i] * (1 - fg[3])))
  const bgLum = lum(...bg)
  return (Math.max(fgLum, bgLum) + 0.05) / (Math.min(fgLum, bgLum) + 0.05)
}
test('uses the pinned source campus colors, including dark hero (README screenshot is older)', () => {
  assert.equal(dark.get('campus_top'), '#293C58')
  assert.equal(dark.get('campus_tail'), '#111824')
  assert.equal(dark.get('card'), '#1D2635')
  assert.equal(dark.get('edge'), '#303E52')
  assert.equal(dark.get('hero_from'), '#25466F')
  assert.equal(dark.get('hero_to'), '#193455')
  assert.equal(light.get('hero_from'), '#D8E8FC')
  assert.equal(light.get('hero_to'), '#B9CFF0')
  assert.deepEqual([...light.keys()], [...dark.keys()])
})
test('pinned calendar/card/dock labels retain good contrast at both gradient ends', () => {
  for (const palette of [light, dark]) {
    for (const [fg,bg] of [
      ['ink', 'campus_top'], ['ink', 'campus_tail'], ['muted', 'campus_top'], ['muted', 'campus_tail'],
      ['ink', 'card'], ['muted', 'card'], ['selected_ink', 'selected'], ['pocket_ink', 'pocket_tile'],
      ['hero_ink','hero_from'], ['hero_ink','hero_to'], ['hero_muted','hero_from'], ['hero_muted','hero_to']
    ]) {
      const ratio = contrast(palette.get(fg), palette.get(bg))
      assert.ok(ratio >= 4.5, fg + ' on ' + bg + ': ' + ratio.toFixed(2))
    }
  }
})
