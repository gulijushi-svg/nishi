// Regression checks for UI-fidelity defects found in the 2026-12-15 screen-by-screen review.
// These are static source assertions only: they never claim to be device rendering evidence.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const root = new URL('../../entry/src/main/ets/', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8').replaceAll('\r\n', '\n')
const resource = path => readFileSync(new URL('../../entry/src/main/resources/' + path, import.meta.url), 'utf8').replaceAll('\r\n', '\n')

test('home metric tiles always draw the iOS icon badge at the 360vp device width', () => {
  const ui = read('ui/Dashboard.ets')
  const metric = ui.slice(ui.indexOf('private metric('), ui.indexOf('private metricItems('))
  // NishiStatTile always places a 26pt NishiIconBadge beside the heading (ViewThatFits first branch).
  assert.match(metric, /IOSIconBadge\(\{ icon: icon, tint: tint, back: back, badgeSize: 26 \}\)/)
  // The former gate hid every icon after onAreaChange reported ~333vp (<340).
  assert.doesNotMatch(metric, /viewWidth\s*>=\s*340/)
})

test('stroke-only SVG glyphs are never flooded by fillColor into solid discs', () => {
  // refresh: actionIcon must not pass fillColor to the stroke-only arrow.clockwise path.
  const header = read('ui/ios/IOSLearningHeader.ets')
  const action = header.slice(header.indexOf('private actionIcon('), header.indexOf('private learningToolbar('))
  assert.match(action, /Image\(icon\)\.width\(23\)\.height\(23\)\.opacity\(available \? 1 : 0\.45\)/)
  assert.doesNotMatch(action, /\.fillColor\(/)
  // schedule more (ellipsis.circle): the filled circle became a solid black disc before v1.
  const page = read('features/schedule/SchedulePage.ets')
  const start = page.indexOf("Image($r('app.media.nishi_ios_sched_more'))")
  const more = page.slice(start, start + 300)
  assert.doesNotMatch(more, /fillColor/)
  // The SVG source carries explicit fill="none" on the stroked outline as a belt-and-braces fix.
  assert.match(resource('base/media/nishi_ios_sched_more.svg'), /<circle fill="none" cx="12" cy="12" r="10"\/>/)
  assert.match(resource('base/media/nishi_ios_refresh.svg'), /<path fill="none" d="M19\.6 8\.8/)
  assert.match(resource('dark/media/nishi_ios_refresh.svg'), /<path fill="none" d="M19\.6 8\.8/)
})
