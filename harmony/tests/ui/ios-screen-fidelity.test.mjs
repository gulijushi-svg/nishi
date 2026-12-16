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

test('learning exams/bulletins/selected empty states use the iOS section wording', () => {
  const panel = read('features/study/AcademicPanel.ets')
  for (const text of ['没有考试安排', '切换学期或登录教务后可以重新同步。', '没有教务公告',
    '教务通知、调课和考场安排会出现在这里。', '没有已选课程', '登录教务后可以查看这一学期的选课结果。']) {
    assert.ok(panel.includes(text), text)
  }
  assert.match(panel, /else if \(this\.iosToolEmpty\(\)\)[\s\S]{0,240}this\.iosToolEmptyState\(\)/)
})

test('schedule + and search open through bindSheet and show every add field', () => {
  const page = read('features/schedule/SchedulePage.ets')
  const openAdd = page.slice(page.indexOf('private openAdd('), page.indexOf('private endArrange('))
  assert.match(openAdd, /this\.showSheet\('add'\)/)
  assert.doesNotMatch(openAdd, /showDialog\('add'\)/)
  const openSearch = page.slice(page.indexOf('private openSearch('), page.indexOf('private openAdd('))
  assert.match(openSearch, /this\.showSheet\('search'\)/)
  assert.match(page, /this\.sheetKind === 'add'\)[\s\S]{0,80}this\.addCourseSheet\(\)/)
  assert.match(page, /this\.sheetKind === 'search'\)[\s\S]{0,80}this\.searchCourseSheet\(\)/)
  // bindContentCover never presented here; the add/search sheets must request the large height.
  assert.match(page, /sheetKind === 'add'[\s\S]{0,120}this\.sheetKind === 'search' \? SheetSize\.LARGE : SheetSize\.FIT_CONTENT/)
  // The shared iOS editor uses fixed-height inputs. No child may consume the full scroll height.
  assert.match(page, /private addCourseSheet\(\) \{\s*IOSCourseEditor\(/)
  const editor = read('features/schedule/IOSCourseEditor.ets')
  const field = editor.slice(editor.indexOf('private formField('), editor.indexOf('private basicInfo('))
  assert.match(field, /TextInput\(.*\)\.width\('100%'\)\.height\(46\)/)
  assert.doesNotMatch(field, /layoutWeight/)
  for (const label of ['课程名称（必填）', '上课地点', '任课教师']) {
    assert.ok(editor.includes("this.formField('" + label + "'"), label)
  }
  assert.match(editor, /Select\(this\.weekdays\(\)\)/)
  assert.equal((editor.match(/IOSScheduleStepper\(\{/g) ?? []).length, 4)
  assert.match(editor, /'全部周', '仅单周', '仅双周'/)
})

test('secondary page navigation uses the iOS inline centered title, not a large left title', () => {
  // ParityPageTitle backs 教务系统账户/学籍与账号/学习通/课程管理/学期设置/学业生涯 etc.
  const settings = read('features/profile/ParitySettings.ets')
  assert.match(settings, /IOSInlineNavigationBar\(\{ title: this\.title, backLabel: '返回', onBack: \(\) => this\.back\(\) \}\)/)
  assert.doesNotMatch(settings, /fontSize\(this\.canBack \? 21 : 28\)/)
  // SchedulePreferences had its own large left header: now the same centred inline bar.
  const prefs = read('features/schedule/SchedulePreferences.ets')
  assert.match(prefs, /IOSInlineNavigationBar\(\{ title: this\.title\(\), backLabel: '返回', onBack: \(\) => this\.back\(\) \}\)/)
  assert.doesNotMatch(prefs, /Text\(this\.title\(\)\)\s*\n\s*\.layoutWeight\(1\)/)
  // Services/Notice/Pocket already use the shared inline bar; it stays centered.
  const visuals = read('ui/ios/IOSVisuals.ets')
  assert.match(visuals, /export struct IOSInlineNavigationBar/)
  assert.match(visuals, /Text\(this\.title\)\.fontSize\(17\)\.fontWeight\(600\)/)
})
