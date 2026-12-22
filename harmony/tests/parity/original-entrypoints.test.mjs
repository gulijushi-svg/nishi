import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
const ets = new URL('../../entry/src/main/ets/', import.meta.url)
const read = p => readFileSync(new URL(p, ets), 'utf8')
test('The main navigation follows SwiftUI MainTabView in release iOS v1.3.2', async () => {
  const shell = read('pages/Index.ets')
  const { ROOT_TABS } = await import(new URL('ui/TabGuard.ts', ets))
  assert.deepEqual(ROOT_TABS, ['首页', '课表', '学习', '服务', '我的'])
  assert.match(shell, /Text\(ROOT_TABS\[index\]\)/)
  assert.equal((shell.match(/this\.dockTab\(/g) ?? []).length, 5)
})
test('iOS Home exposes the three original metric entrypoints, not replacement dashboard tools', () => {
  const home = read('ui/Dashboard.ets')
  for (const label of ['平均绩点','宿舍余电','待办提醒','今日课程','动态与待办','PU 口袋']) assert.ok(home.includes(label), label)
  for (const label of ['本机学习档案','洗衣计时','电费手记','添加新任务','记下新笔记']) {
    assert.ok(!home.includes(label), `not on iOS Home: ${label}`)
  }
})
test('Service UI has no estimated charges or hand entered meter readings masquerading as live use', () => {
  const service = read('features/services/ServicesPage.ets')
  for (const label of ['洗衣计时','手动费用核对','手填电量','耗电估算']) {
    assert.ok(!service.includes(label), `not in iOS campus services: ${label}`)
  }
})
