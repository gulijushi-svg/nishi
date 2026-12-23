import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { root, useHostKits } from './host-kits.mjs'
const preHooks = useHostKits({})
const protocol = await import(new URL('features/study/XuexitongClient.ts', root))
preHooks.deregister()

const props = new Map(), assets = new Map(), books = new Map(), operations = []
globalThis.AppStorage = { get: key => props.get(key), setOrCreate: (key, value) => props.set(key, value) }
const tag = Object.fromEntries(['ALIAS', 'SECRET', 'RETURN_TYPE', 'RETURN_LIMIT', 'DATA_LABEL_CRITICAL_1',
  'ACCESSIBILITY', 'SYNC_TYPE', 'CONFLICT_RESOLUTION'].map(name => [name, name]))
const read = bytes => new TextDecoder().decode(bytes)
let failAdd, failCleanup, failure, waitForNotices, counter = 0
const asset = {
  Tag: tag, ReturnType: { ALL: 1 }, SyncType: { NEVER: 2 }, Accessibility: { DEVICE_UNLOCKED: 3 },
  ConflictResolution: { OVERWRITE: 4 }, ErrorCode: { NOT_FOUND: 24000002 },
  async query(q) {
    const row = assets.get(read(q.get(tag.ALIAS)))
    if (!row) throw { code: 24000002 }
    return [new Map([[tag.SECRET, row.bytes.slice()]])]
  },
  async add(q) {
    const key = read(q.get(tag.ALIAS))
    if (failAdd && failAdd.test(key)) throw { code: 1 }
    assert.equal(q.get(tag.ACCESSIBILITY), 3)
    assert.equal(q.get(tag.SYNC_TYPE), 2)
    const bytes = q.get(tag.SECRET).slice()
    assert.ok(bytes.length > 0 && bytes.length <= 1024)
    assets.set(key, { bytes, group: read(q.get(tag.DATA_LABEL_CRITICAL_1)) })
  },
  async remove(q) {
    if (q.has(tag.ALIAS)) { assets.delete(read(q.get(tag.ALIAS))); return }
    const group = read(q.get(tag.DATA_LABEL_CRITICAL_1))
    assert.match(group, /^nishi\.learning\.v1\.[ab]$/)
    for (const [key, row] of assets) if (row.group === group) assets.delete(key)
  }
}
class LocalProvider {
  state = ''
  async login(account) {
    operations.push('login')
    this.state = 'local-only-' + account + '模拟记录'.repeat(215)
  }
  async fetchFullSchedule() {
    operations.push('schedule')
    return { userName: '样本', className: '合成班级', schoolYear: '2026', semester: '1', maxWeek: 18,
      blocks: [{ name: '演示', teacher: '', place: '', dayOfWeek: 1, startPeriod: 1, endPeriod: 2, weeks:[1,2] }],
      sectionTimes: [] }
  }
  async fetchNotices() {
    operations.push('notices')
    if (waitForNotices) await waitForNotices
    if (failure) throw new Error(failure)
    return []
  }
  seedCookies(value) { this.state = value }
  cookieHeader() { return this.state.startsWith('local-only') ? 'usable' : '' }
  cookies() { return this.state }
}
const hooks = useHostKits({
  '@kit.AssetStoreKit': { asset }, '@kit.AbilityKit': { common: {} },
  '@kit.BasicServicesKit': { BusinessError: Error },
  '@kit.ArkTS': { util: {
    TextEncoder: class { encodeInto(value) { return new TextEncoder().encode(value) } },
    TextDecoder: { create: () => ({ decodeToString: read }) }
  } },
  './XuexitongNative': { XuexitongHttps: class {}, XuexitongAes: class {} },
  './XuexitongClient': { ...protocol, XuexitongClient: LocalProvider },
  './AcademicStore': {
    async readAcademics(ctx, key) { return books.get(key) ?? new AcademicBook() },
    async saveAcademics(ctx, book, key) { books.set(key, book); return book }
  },
  '../schedule/ScheduleTermStore': {
    async replaceAcademicSchedule(ctx, body, year, semester, source) {
      assert.equal(source, 'learning')
      assert.equal(JSON.parse(body).kbList[0].courseName, '演示')
      operations.push('import')
    },
    async clearProviderSchedule(ctx, source) {
      assert.equal(source, 'learning')
      operations.push('clear')
      if (failCleanup) throw new Error('interrupted')
    }
  }
})
const load = path => import(new URL('features/study/' + path, root))
const { AcademicBook } = await load('AcademicBook.ets')
const storage = await load('LearningSessionStore.ets')
const restart = async () => { props.clear(); return load('XuexitongSession.ets?run=' + (++counter)) }
const connected = () => props.get('nishiXuexitongConnected') === true
const signIn = flow => flow.xuexitongSignIn('sample', 'test-placeholder', {})
beforeEach(() => {
  props.clear(); assets.clear(); books.clear(); operations.length = 0
  failure = ''; failAdd = undefined; failCleanup = false; waitForNotices = undefined
})
after(() => { hooks.deregister(); delete globalThis.AppStorage; delete globalThis.nishiTestKits })

test('protected storage round trips multiple UTF-8 chunks, with a single atomic index change', async () => {
  const first = await restart()
  assert.equal(await signIn(first), true)
  const saved = await storage.readLearning()
  assert.ok(assets.size > 3)
  assert.deepEqual(operations, ['login','schedule','import','notices'])
  assert.equal(saved.session, first.xuexitongSessionClient().cookies())
  assert.doesNotMatch(JSON.stringify([...props]), /test-placeholder|local-only/)
  assert.doesNotMatch(JSON.stringify(saved), /test-placeholder/)
  failAdd = /\.b\.1$/
  await assert.rejects(storage.saveLearning({ ...saved, session: saved.session + 'next' }), /STORE_UNAVAILABLE/)
  assert.deepEqual(await storage.readLearning(), saved)
  failAdd = undefined
  await storage.saveLearning({ ...saved, session: saved.session + 'next' })
  assert.equal([...assets.keys()].some(key => key.includes('.a.')), false)
  const second = await restart()
  await second.restoreXuexitong({})
  assert.equal(connected(), true)
  assert.equal(props.get('nishiLearningClass'), '合成班级')
  assert.deepEqual(operations, ['login','schedule','import','notices','notices'])
  await second.xuexitongSignOut({})
  assert.equal(assets.size, 0)
  assert.equal(props.get('nishiXuexitongIdentity'), '')
})

test('missing chunk and expired state retain only the cache owner and never signal connection', async () => {
  for (const cause of ['missing', 'expired']) {
    const first = await restart()
    await signIn(first)
    const saved = await storage.readLearning()
    if (cause === 'missing') assets.delete([...assets.keys()].find(key => key.endsWith('.1')))
    else await storage.saveLearning({ ...saved, session: 'no-longer-usable' })
    const second = await restart()
    operations.length = 0
    await second.restoreXuexitong({})
    assert.equal(connected(), false)
    assert.equal(props.get('nishiXuexitongIdentity'), saved.owner)
    assert.equal((await storage.readLearning()).session, '')
    assert.deepEqual(operations, [])
    await second.xuexitongSignOut({})
  }
})

test('a notice outage keeps the schedule, and an explicit session expiry never counts as successful login', async () => {
  const flow = await restart()
  failure = 'XUEXITONG_NETWORK'
  assert.equal(await signIn(flow), false)
  assert.equal(connected(), true)
  const owner = props.get('nishiXuexitongIdentity')
  const second = await restart()
  await second.restoreXuexitong({})
  assert.equal(connected(), false)
  failure = ''
  await second.restoreXuexitong({})
  assert.equal(connected(), true)
  failure = 'XUEXITONG_SESSION_EXPIRED'
  await assert.rejects(second.loadXuexitongSessionNotices(), /EXPIRED/)
  assert.equal(connected(), false)
  assert.equal(props.get('nishiXuexitongIdentity'), owner)
  await assert.rejects(signIn(second), /EXPIRED/)
  assert.equal(connected(), false)
  assert.equal((await storage.readLearning()).session, '')
  assert.equal(operations.includes('clear'), false)
})

test('storage write failure is reported while the verified in-memory client keeps working', async () => {
  const flow = await restart()
  failAdd = /\.a\.0$/
  await signIn(flow)
  assert.equal(connected(), true)
  assert.equal(props.get('nishiLearningPersistent'), false)
  assert.equal((await flow.loadXuexitongSessionNotices()).kind, 'notices')
  assert.equal(assets.size, 0)
})

test('interrupted logout cannot restore an account and completes its scoped cleanup at restart', async () => {
  const flow = await restart()
  await signIn(flow)
  failCleanup = true
  await assert.rejects(flow.xuexitongSignOut({}), /interrupted/)
  assert.equal((await storage.readLearning()).clearing, true)
  assert.equal(connected(), false)
  failCleanup = false
  operations.length = 0
  const second = await restart()
  await second.restoreXuexitong({})
  assert.deepEqual(operations, ['clear'])
  assert.equal(assets.size, 0)
  assert.equal(connected(), false)
})

test('changing account discards old data, and a late refresh after switching to demo cannot touch the account', async () => {
  const flow = await restart()
  await signIn(flow)
  const owner = props.get('nishiXuexitongIdentity')
  await flow.xuexitongSignIn('second', 'test-placeholder', {})
  assert.notEqual(props.get('nishiXuexitongIdentity'), owner)
  assert.deepEqual(operations.slice(-5), ['login','schedule','clear','import','notices'])
  assert.equal(books.get(owner).sets.length, 0)
  let resolve
  waitForNotices = new Promise(done => { resolve = done })
  const stale = flow.loadXuexitongSessionNotices()
  flow.suspendLearningRequests()
  props.set('nishiDemoMode', true)
  failure = 'XUEXITONG_SESSION_EXPIRED'
  resolve()
  await assert.rejects(stale, /SESSION_CHANGED/)
  await assert.rejects(signIn(flow), /SESSION_REQUIRED/)
  assert.equal(flow.xuexitongSessionClient(), undefined)
  assert.equal((await storage.readLearning()).account, 'second')
})
