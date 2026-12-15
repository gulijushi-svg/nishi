import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
const ets = new URL('../../entry/src/main/ets/', import.meta.url)
const read = p => readFileSync(new URL(p, ets), 'utf8')
test('The main navigation follows the four entries in release Android MainScaffold.kt', async () => {
  const shell = read('pages/Index.ets')
  const { ROOT_TABS } = await import(new URL('ui/TabGuard.ts', ets))
  assert.deepEqual(ROOT_TABS, ['首页', '日程', '学习', '我的'])
  assert.match(shell, /Text\(ROOT_TABS\[index\]\)/)
  assert.doesNotMatch(shell,/\.tabBar\([^\n]*['"]服务['"]/)
  assert.doesNotMatch(shell,/tabLabel\([^\n]*['"]服务['"]/)
})
test('Home does not expose the rejected replacement dashboard tools', () => {
  const home = read('ui/Dashboard.ets')
  for (const label of ['成绩','考试','喝水','洗衣','电费','学习通']) assert.ok(home.includes(label), label)
  for (const label of ['本机学习档案','洗衣计时','电费手记','添加新任务','记下新笔记']) {
    assert.ok(!home.includes(label), `not on Android home: ${label}`)
  }
})
test('Service UI has no estimated charges or hand entered meter readings masquerading as live use', () => {
  const service = read('features/services/ServicesPage.ets')
  for (const label of ['洗衣计时','手动费用核对','手填电量','耗电估算']) {
    assert.ok(!service.includes(label), `not in Android campus services: ${label}`)
  }
})
