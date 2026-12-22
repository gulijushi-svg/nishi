import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
const root = new URL('../../entry/src/main/ets/', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')
const swift = path => readFileSync(new URL('../../../ios/NishiApp/Features/' + path, import.meta.url), 'utf8')
const notice = read('features/study/NoticeCenter.ets')
const services = read('features/services/ServicesPage.ets')

test('iOS notice is inline with original visible tab labels, leaving internal routes unchanged', () => {
  const original = swift('Notices/NoticesEntryView.swift')
  assert.match(original, /\.navigationTitle\("学习通通知"\)/)
  assert.match(original, /\.navigationBarTitleDisplayMode\(\.inline\)/)
  assert.match(original, /\.pickerStyle\(\.segmented\)/)
  assert.match(notice, /IOSInlineNavigationBar\(\{ title: '学习通通知'/)
  assert.deepEqual([...notice.matchAll(/this\.noticeTab\('([^']+)', '([^']+)'\)/g)].map(m => [m[1],m[2]]),
    [['待办','待办'], ['课表异动','异动'], ['通知原文','通知']])
  assert.match(notice, /this\.textScale >= 1\.4 \? 52 : 44/)
  assert.match(notice, /this\.noticeSegments\(\)[\s\S]{0,160}this\.inboxTools\(\)/)
})

test('notice empty states distinguish missing connection from truly empty data', () => {
  const original = swift('Notices/NoticesEntryView.swift')
  for (const text of ['没有待办', '没有课表异动']) {
    assert.ok(original.includes(text), text)
    assert.ok(notice.includes(text), text)
  }
  assert.match(notice, /!this\.connected\(\) && this\.copied\.kind === ''/)
  assert.match(notice, /当前版本暂未接通学习通通知/)
  assert.match(notice, /this\.loadNotices === undefined \? '查看学习通账户' : '连接学习通'/)
  assert.match(notice, /refreshReady: this\.connected\(\) && this\.loadNotices !== undefined/)
  assert.match(notice, /\.onClick\(\(\) => this\.onConnect\(\)\)/)
  assert.doesNotMatch(notice, /演示同学|示例课程/)
})

test('navigation and appearance retain actual refresh, local read/completion/archive, course proposals, and official fallback', () => {
  assert.match(notice, /onBack: \(\) => this\.onClose\(\), onRefresh: \(\) => this\.refreshNotices\(\)/)
  assert.match(notice, /await this\.loadNotices\(\)/)
  for (const guard of ['this.openRaw(row.latest.key)', "this.done(row.key) ? 'reopen' : 'complete'",
    "this.updateLocal('', 'readAll')", "this.updateLocal('', 'archiveRead')",
    "row.archived ? 'restore' : 'archive'", 'this.onApplyChange(row)', 'this.openLearning()']) {
    assert.ok(notice.includes(guard), guard)
  }
  assert.match(notice, /this\.query = query; this\.shown = 40; this\.project\(\)/)
  assert.match(notice, /\.copyOption\(CopyOptions\.InApp\)/)
})

test('service destinations use exact SwiftUI short titles, without changing hub text or draft Back', () => {
  for (const [file, name] of [['WaterControlView', '喝水'], ['WashServiceView', '洗衣'], ['ElectricityBindView', '宿舍电费']]) {
    assert.ok(swift('Services/' + file + '.swift').includes('.navigationTitle("' + name + '")'), file)
  }
  assert.match(services, /if \(this\.tab === 'water'\) return '喝水'/)
  assert.match(services, /if \(this\.tab === 'wash'\) return '洗衣'/)
  assert.match(services, /private detailTitle\(\): string[\s\S]{0,230}return '宿舍电费'/)
  assert.match(services, /if \(!this\.embedded\) \{\s*IOSInlineNavigationBar\(\{/)
  assert.match(services, /onBack: \(\) => this\.backTapped\(\)/)
  assert.match(services, /private backTapped\(\): void[\s\S]{0,400}nishiServiceBack/)
  for (const label of ['校园饮水','校园洗衣']) assert.ok(services.includes(label), label)
  for (const component of ['WaterParity','WashParity','ElectricityParity']) assert.ok(services.includes(component + '({'), component)
})

test('secondary header has native accessible 44vp actions, guarded refresh, and respects the system safe area', () => {
  const tools = read('ui/ios/IOSVisuals.ets')
  const bar = tools.slice(tools.lastIndexOf('export struct IOSInlineNavigationBar'))
  assert.ok((bar.match(/\.width\(44\)\.height\(44\)/g) ?? []).length >= 2)
  assert.match(bar, /\.accessibilityText\(this\.backLabel\)/)
  assert.match(bar, /\.enabled\(this\.refreshReady\)/)
  assert.doesNotMatch(bar, /\.expandSafeArea\(|openLink|request\(/)
})
