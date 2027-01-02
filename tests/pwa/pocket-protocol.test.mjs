import assert from 'node:assert/strict'
import test from 'node:test'
import { getPocketLocal, handleDirectServiceApi, setPocketLocal } from '../../pwa/src/directClients.ts'
import {
  activityAction, activityClock, pageInfo, pocketDetail, pocketMembers, pocketNotices, pocketSignRecord, pocketTime,
} from '../../pwa/src/pocket/protocol.ts'

const baseInfo = {
  id: '321', name: '读书会', joinStartTime: '2027-01-02 08:00', joinEndTime: '2027-01-02 12:00:00',
  startTime: '2027-01-02 14:30', endTime: '2027-01-02 16:00:00', allowUserCount: '20', joinUserCount: 19,
}
const start = Date.parse('2027-01-02T00:00:00Z')
test('nested info, object buttons, media and enrollment rules follow the Android response', () => {
  const d = pocketDetail({
    baseInfo: {
      ...baseInfo, logo: 'https://img.pocketuni.net//one.png',
      description: '<p>故事 &amp; 新书</p><img src="http://img.pocketuni.net/two.png"><img src="https://invalid.example/pixel"><p>再见</p>',
      content: '短文', signType: 2, signPlace: '图书馆', signRadius: '100',
      joinType: '2', needSignOut: true, allowYear: [0, '2024', 2025], allowCollege: [{ name: '文学院' }, 8, '全部'],
    },
    joinStatus: { ruleName: '开始前可取消' }, newsInfo: { title: '通知', content: '一<br/>二' },
    buttonInfo: { 1: { name: '我要报名', event: 'join' }, 0: { name: '已收藏', event: 'cancelCollect' } },
  }, 321)
  assert.equal(d.name, '读书会')
  assert.equal(d.content, '故事 & 新书\n再见')
  assert.deepEqual(d.images, ['https://img.pocketuni.net/one.png', 'https://img.pocketuni.net/two.png'])
  assert.equal(d.joinScope, '文学院 · 2024级、2025级')
  assert.equal(d.ruleName, '开始前可取消')
  assert.equal(d.signTypeName, '定位签到')
  assert.equal(d.signOutRule, '需要签退')
  assert.equal(d.duration, '1小时30分钟')
  assert.equal(d.newsContent, '一\n二')
  assert.equal(d.collected, true)
  assert.equal(d.needAudit, true)
  assert.equal(d.actionEvent, 'join')
  assert.equal(d.actionLabel, '我要报名')
  assert.throws(() => pocketDetail({ baseInfo }, 111), /编号/)
  assert.throws(() => pocketDetail({}, 321), /没有找到/)
})

test('China enrollment clock follows start, cutoff, capacity, activity start and end without a reload', () => {
  const d = pocketDetail({ baseInfo, joinInfo: { event: 'join' } }, 321)
  assert.equal(pocketTime(baseInfo.joinStartTime), start)
  assert.deepEqual(activityClock(d, start - 100), { label: '距报名开始', value: '00:00:01' })
  assert.equal(activityAction(d, start - 1).enabled, false)
  assert.equal(activityAction(d, start).enabled, true)
  assert.equal(activityAction({ ...d, joinUserCount: '20' }, start).label, '名额已满')
  assert.deepEqual(activityClock(d, start), { label: '距报名截止', value: '04:00:00' })
  assert.equal(activityAction(d, start + 4 * 3600_000).label, '报名已结束')
  assert.equal(activityClock(d, start + 5 * 3600_000).label, '距活动开始')
  assert.equal(activityClock(d, start + 7 * 3600_000).label, '距活动结束')
  assert.equal(activityClock(d, start + 8 * 3600_000), null)
})

test('flat buttonList stays compatible and unknown, disabled and joined states never infer a write', () => {
  const action = data => activityAction(pocketDetail({ ...baseInfo, ...data }, 321), start)
  assert.equal(action({ buttonList: [{ name: '申请取消', event: 'cancel_apply' }] }).event, 'cancelApply')
  for (const data of [
    { statusName: '待签到' }, { buttonList: [{ event: 'join', disable: true }] },
    { buttonInfo: [{ event: 'join', enable: '0' }] }, { buttonInfo: [{ event: 'constructor' }] },
    { buttonInfo: [{ event: 'unknown' }] }, { userStatus: { hasJoin: '1' }, joinInfo: { event: 'join' } },
  ]) assert.equal(action(data).enabled, false)
  assert.equal(action({ userStatus: { hasJoin: 1 }, joinStatus: { joinStatus: 1 } }).label, '已报名 · 审核中')
})

test('announcement authors, member metadata and intermediate attendance are parsed without extra identifiers', () => {
  const response = { data: { list: [{ id: 2, realname: '甲', creater: { realname: '乙' }, content: '<p>公告</p>', class: '一班', college: '艺术学院', mobile: 'hidden' }],
    pageInfo: { count: 21, page: 1, total: 2 } } }
  assert.deepEqual(pageInfo(response, 1), { total: 21, more: true })
  assert.equal(pageInfo(response, 2).more, false)
  assert.equal(pocketNotices(response)[0].author, '乙')
  assert.equal(pocketNotices(response)[0].content, '公告')
  const [member] = pocketMembers(response)
  assert.equal(member.meta, '一班 · 艺术学院')
  assert(!Object.hasOwn(member, 'mobile'))
  const r = pocketSignRecord({
    isSignIn: true, isMidSign: '1', midSignList: [{ name: '中场', createdAt: '10:00' }], signInRemark: '成功',
    multiSign: 1, multiSignOkCount: 2, multiSignCount: 3,
  })
  assert.equal(r.marks.length, 3)
  assert.equal(r.marks[0].remark, '成功')
  assert.equal(r.marks[1].label, '中场')
  assert.equal(r.multi, '2 / 3')
})

function mock(t, handler) {
  const oldStorage = globalThis.localStorage
  const oldFetch = globalThis.fetch
  const map = new Map()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value), removeItem: key => map.delete(key),
  } })
  const calls = []
  globalThis.fetch = async (url, opts) => {
    const u = new URL(url)
    assert.equal(u.origin, 'https://apis.pocketuni.net')
    const body = opts.body ? JSON.parse(opts.body) : null
    calls.push([u.pathname, body])
    return Response.json(await handler(u.pathname, body))
  }
  setPocketLocal({ session: { lutToken: 'synthetic', goId: '1', uid: '2' } })
  t.after(() => {
    globalThis.fetch = oldFetch
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: oldStorage })
  })
  return calls
}
const send = (name, body = {}) => handleDirectServiceApi('/api/pocket/' + name, body)

test('opening a shared activity loads just the requested id. Members, news and attendance load on demand', async t => {
  const calls = mock(t, path => ({ code: 0, data: path.endsWith('info') ? { baseInfo } : { list: [] } }))
  const result = await send('activity', { id: 321, summaryOnly: true })
  assert.equal(result.detail.name, '读书会')
  assert.deepEqual(calls, [['/apis/activity/info', { id: 321 }]])
  await send('members', { id: 321, page: 2 })
  await send('notices', { id: 321, page: 3 })
  await send('sign-record', { id: 321 })
  await assert.rejects(send('activity', { id: '123oops' }), /编号/)
  await assert.rejects(send('action', { id: 321, event: 'cancelApply' }), /取消原因/)
  assert.deepEqual(calls.slice(1), [
    ['/apis/activity/member', { activityId: 321, page: 2, limit: 20 }],
    ['/apis/activity/news/list', { activityId: 321, page: 3, limit: 20 }],
    ['/apis/activity/sign/result', { activityId: 321 }],
  ])
})

test('calendar, todos, campus messages and tribe membership use official filters and server pagination', async t => {
  const calls = mock(t, path => {
    let data = { list: [], pageInfo: { count: '18' } }
    if (path === '/apis/msg/list') data = { msgList: [{ id: 3, title: '校内', shortX: '通知内容', updatedAt: '2027-01-01', isRead: 1 }], pageInfo: { total: 4 } }
    if (path === '/apis/tribe/info') data = { id: 77, joinStatus: 3 }
    return { code: 0, data }
  })
  await send('calendar', { year: 2028, month: 2, mine: true, page: 2 })
  assert.deepEqual(calls[0][1], { my: 1, startTime: Date.parse('2028-01-31T16:00Z') / 1000,
    endTime: Date.parse('2028-02-29T16:00Z') / 1000 - 1, page: 2, limit: 100 })
  await send('overview', { kind: '待签退', page: 2 })
  assert.equal(calls.length, 2)
  assert.equal(calls[1][0], '/apis/todo/signOutTodo')
  assert.equal((await send('overview', { statsOnly: true })).stats.evaluateTodo, 18)
  const msgs = await send('messages', { page: 2 })
  assert.equal(msgs.messages[0].content, '通知内容')
  assert.equal(msgs.more, true)
  assert.equal((await send('tribe-detail', { id: 77 })).tribe.joinStatus, 'member')
})

test('expired optional PU requests surface without a login attempt, and an old 401 cannot delete a new session', async t => {
  let switchAccount = false
  const calls = mock(t, () => {
    if (switchAccount) setPocketLocal({ session: { lutToken: 'new', uid: '3' } })
    return { code: 401, message: 'Please Login' }
  })
  await assert.rejects(send('messages'), err => err.status === 401)
  assert.equal(getPocketLocal(), null)
  setPocketLocal({ session: { lutToken: 'old', uid: '2' } })
  switchAccount = true
  await assert.rejects(send('activity', { id: 321 }), err => err.status === 409)
  assert.equal(getPocketLocal().session.lutToken, 'new')
  assert(!calls.some(([path]) => path.includes('login')))
})
