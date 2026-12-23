import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import test from 'node:test'
import { compileFunction } from 'node:vm'
import { root, useHostKits } from '../integration/host-kits.mjs'
const hooks = useHostKits({})
const proto = await import(new URL('features/pocket/PocketProtocol.ts', root))
hooks.deregister()

const ets = new URL('../../entry/src/main/ets/', import.meta.url)
const read = name => readFileSync(new URL(name, ets), 'utf8').replaceAll('\r\n', '\n')
const page = read('features/pocket/PocketPage.ets')
const board = read('features/pocket/PocketBoard.ets')
const cards = read('features/pocket/PocketCards.ets')
const native = read('features/pocket/PocketNative.ets')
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
    '短信验证', '发送验证码', '短信验证码', '验证并登录', '返回账号密码登录']) {
    assert.ok(ios.includes(text), 'iOS reference missing: ' + text)
    assert.ok(page.includes(text), 'pocket page missing: ' + text)
  }
  assert.match(page, /placeholder: '学号或手机号'/)
  assert.match(page, /placeholder: 'PU 口袋密码'/)
  assert.match(page, /this\.reveal \? '隐藏' : '显示'/)
  assert.match(page, /this\.reveal \? InputType\.Normal : InputType\.Password/)
  assert.match(page, /this\.account = this\.demo \? '' : this\.studentId/)
})

test('Demo mode does not load the PU identity, accept credentials or reach the wire', () => {
  assert.match(page, /@StorageProp\('nishiDemoMode'\)/)
  assert.match(page, /if \(!this\.demo\) this\.restore\(\)/)
  assert.match(page, /if \(!this\.demo && this\.status\.loggedIn\)/)
  assert.match(page, /演示模式不连接 PU 口袋/)
  assert.match(native, /'nishiDemoMode'\) \|\| !pocketCanSend\(request\)/)
})

test('Pocket login and SMS are server-confirmed, use system TLS and store only the PU session', () => {
  assert.doesNotMatch(page, /尚未接通|未发送请求|previewSignedIn|loggedIn\s*=\s*true/)
  assert.match(page, /await this\.client\.login\(this\.account, this\.password\)/)
  assert.match(page, /await this\.client\.sendVerifyCode\(this\.challenge\.phone\)/)
  assert.match(page, /await this\.client\.loginSms\(/)
  assert.match(page, /await activatePocket\(this\.client\)[\s\S]+?this\.status = this\.client\.snapshot\(\)/)
  assert.match(page, /await logoutPocket\(this\.client\)/)
  assert.match(page, /仅在本机安全存储中保存登录状态/)
  assert.match(native, /autoRedirect: false/)
  assert.match(native, /remoteValidation: 'system'/)
  assert.match(native, /pocketCanSend\(request\)/)
  assert.match(native, /asset\.SyncType\.NEVER/)
  assert.match(native, /asset\.remove\(key\(\)\)/)
  assert.doesNotMatch(native, /console\.|hilog\.|\.password|\.oauthSecret/)
})

test('logged-in Pocket board has 第二课堂/我的 segments and the iOS empty state', () => {
  for (const text of ['第二课堂', '我的', '校园活动', '暂无活动', '换个关键词搜索，或下拉刷新。', '待办事项',
    '我的活动', '第二课堂与服务', '实践学时', '诚信度', 'PU 银豆', '二课部落', '活动日历', '扫码签到']) {
    assert.ok(board.includes(text), text)
  }
  assert.match(board, /@State private tab: number = 0/)
  assert.match(board, /this\.tab === 1\) this\.mineHome\(\)/)
  for (const method of ['activityList', 'stats', 'activity', 'entries', 'tribe', 'monthActivities', 'scanSign', 'perform']) {
    assert.ok(board.includes('this.client.' + method + '('), method)
  }
  assert.match(board, /@StorageProp\('nishiPocketBack'\) @Watch\('goBack'\)/)
  assert.match(index, /nishiPocketBack/)
})

function buildBoardHarness(client) {
  const start = board.indexOf('  private startCountdown(): void {')
  const end = board.indexOf('  @Builder\n  private segment() {')
  assert.ok(start >= 0 && end > start, 'extracting PocketBoard runtime methods')
  const methods = board.slice(start, end)
  const env = {
    ...proto,
    AppStorage: { map: new Map(), setOrCreate(k, v) { this.map.set(k, v) }, get(k) { return this.map.get(k) } },
    setInterval: () => 42,
    clearInterval: () => {},
    scanBarcode: { startScanForResult: async () => ({ originalValue: '' }) },
    scanCore: { ScanType: { QR_CODE: 1 } }
  }
  const host = compileFunction(
    stripTypeScriptTypes('class PocketBoardHost {\n' + methods + '\n}\n') + '\nreturn new PocketBoardHost()',
    Object.keys(env)
  )(...Object.values(env))
  const closed = []
  const logouts = []
  Object.assign(host, {
    client,
    account: new proto.PocketAccountSnapshot(),
    onClose: () => closed.push(true),
    onLogout: r => logouts.push(r),
    tab: 0, section: '', subpage: '',
    linkOpen: false, linkInput: '', linkError: '',
    detail: new proto.PocketActivityDetail(),
    tribe: new proto.PocketTribe(),
    stats: new proto.PocketStats(),
    activities: [], entries: [], info: [],
    busy: false, refreshing: false, message: '', failed: false, more: false,
    query: '', keyword: '',
    creditMode: 'home', creditOverview: new proto.PocketCreditOverview(), creditPuType: 0,
    creditCategories: [], creditQuery: '', creditExpandedKeys: [], creditIndex: 0,
    creditRecords: [], creditMore: false, creditDetail: new proto.PocketCreditRecordDetail(),
    pendingDeleteCreditId: 0, pendingDeleteCreditName: '',
    input: '', event: '', rating: 5,
    scan: new proto.PocketScan(), selectedId: 0, signOut: false,
    scanConfirmId: 0, scanConfirmName: '', scanConfirmMeta: '', scanConfirmOut: false,
    calendarYear: 2026, calendarMonth: 9, day: 8, mineOnly: false,
    expandedMessageKey: '', nowMillis: Date.now(), infoMore: false,
    lastSign: '', page: 0, infoPage: 0, creditPage: 0, epoch: 0,
    alive: true, changed: false, scanSelectedExplicit: false, statsLoaded: false,
    hasRootSnapshot: false, savedHomeActivities: [], savedHomeQuery: '', savedHomeKeyword: '',
    savedHomePage: 0, savedHomeMore: false, savedHomeLoaded: false, countdownTimer: -1,
    getUIContext: () => ({ getHostContext: () => ({ openLink: async () => {} }) }),
    closed, logouts
  })
  return host
}

test('PocketBoard share-link flow preserves original query results and never leaves a blank screen on back', async () => {
  let listCalls = 0
  const fakeClient = {
    async activityList(_kind, _page, title) {
      listCalls++
      const a = Object.assign(new proto.PocketActivity(), { id: 11, name: title + '活动一' })
      const b = Object.assign(new proto.PocketActivity(), { id: 12, name: title + '活动二' })
      return Object.assign(new proto.PocketPage(), { items: [a, b], count: 2, page: 1, total: 1 })
    },
    async activity(id) {
      return Object.assign(new proto.PocketActivityDetail(), { id, name: '分享打开的活动 #' + id, actionLabel: '我要报名' })
    }
  }
  const host = buildBoardHarness(fakeClient)
  host.query = '志愿'
  host.search()
  await new Promise(r => setTimeout(r, 10))
  assert.equal(host.activities.length, 2)
  assert.equal(host.keyword, '志愿')
  assert.equal(listCalls, 1)

  // Opening "粘贴链接" must NOT wipe activities or query
  host.open('粘贴链接')
  assert.equal(host.linkOpen, true)
  assert.equal(host.section, '')
  assert.equal(host.activities.length, 2)
  assert.equal(host.query, '志愿')

  // Invalid link reports inline error without wiping background list
  host.openLink('not-a-valid-link', true)
  assert.match(host.linkError, /未识别到有效/)
  assert.equal(host.activities.length, 2)

  // Backing out of link prompt returns immediately with zero reload and intact list
  host.goBack()
  assert.equal(host.linkOpen, false)
  assert.equal(host.activities.length, 2)
  assert.equal(host.keyword, '志愿')
  assert.equal(listCalls, 1)

  // Opening a shared activity via link then navigating back keeps original list intact (no blank screen!)
  host.openLinkPrompt()
  host.linkInput = '分享 https://h5.pocketuni.net/#/share/activityDetail?activityId=99。'
  host.openLink(host.linkInput, true)
  await new Promise(r => setTimeout(r, 10))
  assert.equal(host.linkOpen, false)
  assert.equal(host.detail.id, 99)
  assert.equal(host.activities.length, 2)

  host.goBack()
  assert.equal(host.detail.id, 0)
  assert.equal(host.activities.length, 2)
  assert.equal(host.activities[0].name, '志愿活动一')
  assert.equal(host.query, '志愿')
  assert.equal(listCalls, 1)
})

test('PocketBoard scan confirmation locks selected activity/stage and refreshes never silently switch target', async () => {
  let signCalls = []
  let canSignList = [
    Object.assign(new proto.PocketActivity(), { id: 101, name: '活动甲', startTime: '2026-10-01 09:00:00', address: '礼堂' }),
    Object.assign(new proto.PocketActivity(), { id: 102, name: '活动乙', startTime: '2026-10-01 14:00:00', address: '操场' })
  ]
  const fakeClient = {
    async activityList(kind) {
      assert.equal(kind, '扫码签到')
      return Object.assign(new proto.PocketPage(), { items: canSignList.slice(), count: canSignList.length, page: 1, total: 1 })
    },
    async scanSign(id, code, signOut) {
      signCalls.push({ id, uid: code.uid, signOut })
      return signOut ? '签退成功' : '签到成功'
    }
  }
  const host = buildBoardHarness(fakeClient)
  host.open('扫码签到')
  await new Promise(r => setTimeout(r, 10))
  // With 2 activities, user must explicitly select one (never silently defaults to 101)
  assert.equal(host.selectedId, 0)
  host.scan = proto.pocketScan('xyhui://user/888/' + Math.floor(Date.now() / 1000) + '/%E6%9D%8E%E5%9B%9B')
  host.trigger('scan')
  assert.equal(host.event, '', 'cannot confirm without explicitly selecting an activity')

  // Explicitly select Activity 102 and stage 签退
  host.selectScanActivity(102)
  host.signOut = true

  // Background refresh prepends Activity 103 and reorders list: MUST stay on 102!
  canSignList = [
    Object.assign(new proto.PocketActivity(), { id: 103, name: '活动丙' }),
    canSignList[0],
    canSignList[1]
  ]
  await host.load()
  assert.equal(host.selectedId, 102, 'refresh must never silently switch selected activity')

  // Open scan confirmation: locks activity name, id, and stage
  host.trigger('scan')
  assert.equal(host.event, 'scan')
  assert.equal(host.scanConfirmId, 102)
  assert.equal(host.scanConfirmName, '活动乙')
  assert.equal(host.scanConfirmOut, true)

  // If refresh removes 102, selection invalidates to 0 and closes confirmation — never switches to 103!
  canSignList = [canSignList[0], canSignList[1]]
  await host.load()
  assert.equal(host.selectedId, 0)
  assert.equal(host.event, '')
  assert.equal(host.failed, true)
  assert.match(host.message, /重新选择活动/)
  assert.equal(signCalls.length, 0)
})

test('PocketBoard eliminates ArkUI V1 pass-by-value dynamic @Builders and includes iOS detail/calendar/credit parity', () => {
  for (const stale of ['private statTile(', 'private button(', 'private caption(', 'private entryCards(', 'private card(']) {
    assert.equal(board.includes(stale), false, 'stale pass-by-value builder in PocketBoard: ' + stale)
  }
  for (const comp of ['PocketStatTile', 'PocketTodoTile', 'PocketActionButton', 'PocketActivityCard', 'PocketCreditRecordCard']) {
    assert.ok(cards.includes('export struct ' + comp), 'missing ArkUI @Component ' + comp)
    assert.ok(board.includes(comp + '({'), 'PocketBoard must render ' + comp)
  }
  for (const label of ['代签活动', '操作环节', '代签同学', '距离活动结束', '今天', '历史申请记录', '申请学分认定（打开官方网页）', '审核进度']) {
    assert.ok(board.includes(label), 'missing parity label: ' + label)
  }
  assert.match(board, /@Prop account: PocketAccountSnapshot/)
  assert.match(board, /pocketCountdownText\(this\.detail\.endAtMillis, this\.nowMillis\)/)
  assert.match(board, /reconcilePocketScanSelection\(/)
})
