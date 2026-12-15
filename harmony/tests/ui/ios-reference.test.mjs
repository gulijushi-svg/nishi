import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
const root = new URL('../../entry/src/main/', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

test('only the original iOS study segments are in the main picker and earlier tools remain reachable', () => {
  const study = read('ets/features/study/StudyPage.ets')
  const header = read('ets/ui/ios/IOSLearningHeader.ets')
  const panel = read('ets/features/study/AcademicPanel.ets')
  assert.match(header, /const SECTIONS: string\[\] = \['成绩', '考试', '公告', '已选'\]/)
  for (const label of ['通知与待办', '教务学业', '平均绩点', '加权均分', '总学分', '通过门数', '导出成绩单']) {
    assert.ok(header.includes(label), label)
  }
  assert.match(study, /iosHeader: \(\): void => \{ this\.hubHeader\(\) \}/)
  assert.match(study, /iosFooter: \(\): void => \{ this\.retainedTools\(\) \}/)
  for (const route of ['overview','export','blocks']) assert.ok(study.includes(`this.showAlternate('${route}')`), route)
  assert.match(panel, /this\.iosHeader\(\)/)
  assert.match(panel, /this\.iosFooter\(\)/)
  assert.match(panel, /this\.portalResult\(data, student\)/)
})

test('Profile uses real schedule settings/commit and derives version from the signed application manifest', () => {
  const profile = read('ets/ui/ios/IOSProfileHome.ets')
  const page = read('ets/features/profile/ProfilePage.ets')
  const settings = read('ets/features/schedule/SchedulePreferences.ets')
  for (const title of ['课表与作息', '账号与服务', '外观与数据', '关于泥石']) assert.ok(profile.includes(title), title)
  assert.match(profile, /const saved: ScheduleData = await commitSchedule\(context, next\)/)
  for (const route of ['term','periods','courses']) assert.ok(profile.includes(`this.open('schedule:${route}')`), route)
  assert.match(page, /SchedulePreferences\(\{ initialSection: this\.scheduleSection/)
  assert.match(settings, /'termSettings', 'periodSettings', 'courseList'/)
  assert.match(profile, /@StorageProp\('nishiVersionName'\)/)
  assert.doesNotMatch(profile, /status: '1\.3\.2'/)
  assert.match(profile, /chevron: this\.pocketReady, interactive: this\.pocketReady/)
})

test('campus service hub preserves iOS genuine cards and never labels unbound services as operational', () => {
  const service = read('ets/features/services/ServicesPage.ets')
  const calls = [...service.matchAll(/this\.serviceCard\('(electricity|water|wash)'/g)].map(match => match[1])
  assert.deepEqual(calls, ['electricity', 'water', 'wash'])
  assert.match(service, /尚未绑定|未绑定/)
  assert.doesNotMatch(service, /手填电量|耗电估算|洗衣计时/)
})

test('home status text remains readable on the actual light and dark capsule colors', () => {
  const linear = n => n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4
  const rgb = hex => hex.match(/.{2}/g).map(value => parseInt(value, 16))
  const luminance = color => color.map(linear).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0)
  for (const theme of ['base', 'dark']) {
    const data = Object.fromEntries(JSON.parse(read(`resources/${theme}/element/nishi_ios.json`)).color.map(({name, value}) => [name, rgb(value.slice(1))]))
    for (const [ink, back] of [['teal','teal_soft'], ['accent_ink','accent_soft']]) {
      const fg = data['nishi_ios_' + ink]
      const [alpha, ...tone] = data['nishi_ios_' + back]
      const colors = [data.nishi_ios_canvas, data.nishi_ios_card].map(surface =>
        tone.map((channel, i) => (alpha * channel + (255 - alpha) * surface[i]) / 255))
      for (const color of colors) {
        const [darker, lighter] = [luminance(fg), luminance(color)].sort((a,b) => a-b)
        assert.ok((lighter + 0.05) / (darker + 0.05) >= 4.5, theme + ' ' + ink)
      }
    }
  }
})
