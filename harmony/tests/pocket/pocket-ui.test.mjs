import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const ets = new URL('../../entry/src/main/ets/', import.meta.url)
const read = name => readFileSync(new URL(name, ets), 'utf8').replaceAll('\r\n', '\n')
const page = read('features/pocket/PocketPage.ets')
const dashboard = read('ui/Dashboard.ets')
const index = read('pages/Index.ets')
const profile = read('features/profile/ProfilePage.ets')
const profileHome = read('ui/ios/IOSProfileHome.ets')

test('home PU entry is a real navigation entry, no longer the unavailable placeholder', () => {
  assert.ok(page.includes('export struct PocketPage'))
  assert.match(dashboard, /private pocket\(\)[\s\S]{0,1400}this\.open\('pocket'\)/)
  assert.match(dashboard, /nishi_ios_arrow/)
  assert.doesNotMatch(dashboard, /当前版本暂不可用/)
  assert.match(index, /PocketPage\(\{ onClose: \(\) => \{ this\.pocketOpen = false \} \}\)/)
  assert.match(index, /else if \(section === 'pocket'\) this\.pocketOpen = true/)
  assert.match(index, /onPocket: \(\) => \{ this\.pocketOpen = true \}/)
  assert.match(profile, /pocketReady:\s*true/)
  assert.match(profile, /if \(target === 'pocket' && this\.onPocket !== undefined\)/)
  assert.match(profileHome, /this\.open\('pocket'\)/)
})

test('PocketLoginView copy and fields follow iOS PocketScreens.swift', () => {
  const ios = readFileSync(new URL('../../../ios/NishiApp/Features/Pocket/PocketScreens.swift', import.meta.url), 'utf8')
  for (const text of ['学校', '学号或手机号', 'PU 口袋密码', '登录',
    '学校固定为郑州师范学院。学号默认是教务学号，可以改成 PU 口袋账号，再填密码。',
    '密码只用本机钥匙串保存，不会上传到泥石的服务器。']) {
    assert.ok(ios.includes(text), 'iOS reference missing: ' + text)
    assert.ok(page.includes(text), 'pocket page missing: ' + text)
  }
  assert.match(page, /placeholder: '学号或手机号'/)
  assert.match(page, /placeholder: 'PU 口袋密码'/)
  assert.match(page, /this\.reveal \? '隐藏' : '显示'/)
  assert.match(page, /this\.reveal \? InputType\.Normal : InputType\.Password/)
  assert.match(page, /aboutToAppear\(\): void \{\s*this\.account = this\.studentId/)
})

test('Pocket login never fakes success when no protocol is connected', () => {
  const login = page.slice(page.indexOf('private submitLogin()'), page.indexOf('@Builder\n  private loginView()'))
  assert.match(login, /尚未接通 PU 口袋登录服务/)
  assert.match(login, /未发送请求/)
  assert.doesNotMatch(login, /loggedIn\s*=\s*true/)
  assert.match(page, /this\.message\.length > 0/)
})

test('logged-in Pocket skeleton has 第二课堂/我的 segments and the iOS empty state', () => {
  for (const text of ['第二课堂', '我的', '校园活动', '暂无活动', '换个关键词搜索，或下拉刷新。', '待办事项',
    '我的活动', '第二课堂与服务', '实践学时', '诚信度', 'PU 银豆', '二课部落', '活动日历', '扫码签到']) {
    assert.ok(page.includes(text), text)
  }
  assert.match(page, /@State private tab: number = 0/)
  assert.match(page, /this\.tab === 0\) this\.activityHome\(\)\s*else this\.mineHome\(\)/)
})
