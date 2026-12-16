import assert from 'node:assert/strict'
import { test, beforeEach, after } from 'node:test'
import { readFileSync, existsSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'

const code = new URL('../../entry/src/main/ets/features/schedule/', import.meta.url)
const files = new Map()
const keys = new Map()
const context = { filesDir: '/test/private' }
globalThis.AppStorage = { get:key=>keys.get(key), setOrCreate:(key,value)=>keys.set(key,value) }
let failArchive = false
const fileIo = {
  OpenMode:{CREATE:1,WRITE_ONLY:2,TRUNC:4},
  async access(path){return files.has(path)},
  async readText(path){return files.get(path)},
  accessSync(path){return files.has(path)},
  readTextSync(path){return files.get(path)},
  async open(path){files.set(path,'');return {fd:path}},
  async write(path,content){files.set(path,content);return Buffer.byteLength(content)},
  async fsync(){}, async close(){},
  async rename(stage,to){
    if (failArchive && /nishi-term-\d{4}-\d\.json$/.test(to)) throw new Error('injected archive failure')
    files.set(to,files.get(stage)); files.delete(stage)
  },
  async unlink(path){files.delete(path)},
  async listFile(path){return [...files.keys()].filter(f=>f.startsWith(path+'/')).map(f=>f.slice(path.length+1))}
}
globalThis.__nishiScheduleTestIO = fileIo
const fakeKits = {
  '@kit.AbilityKit': 'export const common={};',
  '@kit.BasicServicesKit': 'export const BusinessError=Error;',
  '@kit.CoreFileKit': 'export const fileIo=globalThis.__nishiScheduleTestIO;'
}
const hooks=registerHooks({
  resolve(spec, ctx, next) {
    if (ctx.parentURL?.startsWith(code.href)) {
      if (fakeKits[spec]) return next('data:text/javascript,'+encodeURIComponent(fakeKits[spec]),ctx)
      if (spec.startsWith('./')) {
        for (const ext of ['.ts','.ets']) {
          if (existsSync(fileURLToPath(new URL(spec+ext,ctx.parentURL)))) return next(spec+ext,ctx)
        }
      }
    }
    return next(spec,ctx)
  },
  load(url, ctx, next) {
    if (url.startsWith(code.href) && url.endsWith('.ets')) {
      return { shortCircuit:true,format:'module',source:stripTypeScriptTypes(readFileSync(new URL(url),'utf8')) }
    }
    return next(url,ctx)
  }
})
const m=await import(new URL('ScheduleModel.ts',code))
const { readSchedule, readScheduleSnapshot, commitSchedule, setDemoSchedule }=await import(new URL('ScheduleStore.ets',code))
const { demoSchedule }=await import(new URL('DemoSchedule.ts',code))
const { clearProviderSchedule, replaceAcademicSchedule, selectScheduleTerm }=
  await import(new URL('ScheduleTermStore.ets',code))
hooks.deregister()
after(()=>{delete globalThis.AppStorage;delete globalThis.__nishiScheduleTestIO})
beforeEach(()=>{setDemoSchedule(false);files.clear();keys.clear();failArchive=false})
const feed=(name)=>JSON.stringify({kbList:[{kcmc:name,xqj:1,jcs:'1-2',zcd:'1-8'}]})
const rows=(b)=>b.courses.map(c=>c.name)

async function cleanStart() {
  const source=m.setTerm(await readSchedule(context), '2026-09-07', 18)
  source.academicYear=2026
  source.semester=1
  const manual=Object.assign(new m.Course(),{name:'自己的课程',weeks:[1]})
  return commitSchedule(context,m.saveCourse(source,manual))
}

test('successful authorized prior-term sync activates it, then native picker restores cached initial term',async()=>{
  await cleanStart()
  const primary=await replaceAcademicSchedule(context,feed('原学期'),2026,1,'teaching')
  const other=await replaceAcademicSchedule(context,feed('不同学期'),2025,2,'learning')
  assert.deepEqual(rows(other),['自己的课程','不同学期'])
  const restored=await selectScheduleTerm(context,other,2026,1)
  assert.deepEqual(rows(restored),['自己的课程','原学期'])
  assert.ok(restored.revision>primary.revision)
  await assert.rejects(selectScheduleTerm(context,restored,2027,2),/TERM_NOT_CACHED/)
  assert.deepEqual(rows(readScheduleSnapshot(context)),rows(restored))
})

test('Term Settings saves a new semester without relabelling a previous provider cache', async () => {
  await cleanStart()
  const autumn = await replaceAcademicSchedule(context, feed('秋季课程'), 2026, 1, 'teaching')
  const summer = await selectScheduleTerm(context, autumn, 2026, 3, { start: '2027-06-09', weeks: 1 })
  assert.deepEqual(rows(summer), ['自己的课程'])
  assert.equal(summer.academicYear, 2026)
  assert.equal(summer.semester, 3)
  assert.equal(summer.termWeeks, 1)
  assert.equal(summer.termStart, '2027-06-09')
  assert.equal(summer.revision, autumn.revision + 1)
  assert.equal(keys.get('nishiScheduleRevision'), summer.revision)
  assert.deepEqual(readScheduleSnapshot(context), summer)
  const restored = await selectScheduleTerm(context, summer, 2026, 1, { start: '2026-09-07', weeks: 30 })
  assert.deepEqual(rows(restored), rows(autumn))
  assert.equal(restored.termWeeks, 30)
  const adjusted = await selectScheduleTerm(context, restored, 2026, 1, { start: '2026-09-08', weeks: 16 })
  assert.equal(adjusted.termStart, '2026-09-08')
  assert.deepEqual(rows(adjusted), rows(autumn))
  assert.equal((await selectScheduleTerm(context, adjusted, 2026, 3)).termStart, '2027-06-09')
})

test('Invalid, stale, concurrent or failed Term Settings saves never replace the active schedule', async () => {
  const base = await cleanStart()
  const draft = { start: '2027-02-23', weeks: 18 }
  await assert.rejects(selectScheduleTerm(context, base, 2026, 2, { ...draft, weeks: 0 }), /周数/)
  await assert.rejects(selectScheduleTerm(context, base, 2026, 2, { ...draft, start: '2027-02-29' }), /日期/)
  failArchive = true
  await assert.rejects(selectScheduleTerm(context, base, 2026, 2, draft))
  assert.deepEqual(readScheduleSnapshot(context), base)
  failArchive = false
  const changing = selectScheduleTerm(context, base, 2026, 2, draft)
  await assert.rejects(selectScheduleTerm(context, base, 2026, 3, draft), /请等待/)
  const saved = await changing
  await assert.rejects(selectScheduleTerm(context, base, 2026, 1, draft), /课表已变动/)
  assert.deepEqual(readScheduleSnapshot(context), saved)
})

test('Edited bells survive reload and term changes, and drive summary, reminder and PDF clocks', async () => {
  const base = await cleanStart()
  const starts = base.starts.slice(), ends = base.ends.slice()
  starts[0] = 485
  ends[1] = 595
  const changed = await commitSchedule(context, m.setPreferences(base, starts, ends, false, 10))
  const switched = await selectScheduleTerm(context, changed, 2026, 2, { start: '2027-02-23', weeks: 18 })
  const reloaded = await readSchedule(context)
  assert.deepEqual(reloaded, switched)
  const beforeTuesday = Date.parse('2027-02-23T07:10:00+08:00')
  // 2027-02-23 is Tuesday; the Monday (day=1) course in week 1 occurs on Monday 2027-03-01.
  assert.equal(m.summarize(reloaded, beforeTuesday).status, 'free')
  assert.equal(m.upcomingReminders(reloaded, beforeTuesday, 1)[0].at, Date.parse('2027-03-01T07:55:00+08:00'))
  assert.equal(m.summarize(reloaded, Date.parse('2027-03-01T07:10:00+08:00')).time, '08:05 – 09:55')
  assert.match(JSON.stringify(m.weeklyReport(reloaded, m.weeklyPlan(reloaded, 1, '2027-02-23'))), /08:05.*09:55/)
  assert.equal(reloaded.showWeekends, false)
  const defaults = new m.ScheduleData()
  const restored = await commitSchedule(context, m.setPreferences(reloaded, defaults.starts, defaults.ends,
    reloaded.showWeekends, reloaded.reminderLead))
  assert.equal(m.periodStart(1, restored), '08:10')
  assert.equal(m.periodEnd(2, restored), '09:50')
  assert.equal(restored.reminderLead, 10)
  assert.equal(restored.showWeekends, false)
})

test('clearing one account removes only its imported rows in active and archived terms',async()=>{
  await cleanStart()
  await replaceAcademicSchedule(context,feed('一学期旧教务'),2026,1,'teaching')
  const active=await replaceAcademicSchedule(context,feed('二学期学习通'),2025,2,'learning')
  await clearProviderSchedule(context,'teaching')
  const same=await readSchedule(context)
  assert.deepEqual(rows(same),rows(active))
  assert.equal(same.cleanupSource,'')
  const old=await selectScheduleTerm(context,same,2026,1)
  assert.deepEqual(rows(old),['自己的课程'])
  await clearProviderSchedule(context)
  const afterLogout=await readSchedule(context)
  assert.deepEqual(rows(afterLogout),['自己的课程'])
  const former=await selectScheduleTerm(context,afterLogout,2025,2)
  assert.deepEqual(rows(former),['自己的课程'])
})

test('interrupted cleanup strips active data first and archive-switch persists a durable block until retry',async()=>{
  await cleanStart()
  await replaceAcademicSchedule(context,feed('旧学期私有课程'),2026,1,'teaching')
  await replaceAcademicSchedule(context,feed('本学期私有课程'),2025,2,'teaching')
  failArchive=true
  await assert.rejects(clearProviderSchedule(context,'teaching'))
  assert.equal(readScheduleSnapshot(context).cleanupSource,'teaching')
  assert.deepEqual(rows(readScheduleSnapshot(context)),['自己的课程'])
  await assert.rejects(selectScheduleTerm(context,await readSchedule(context),2026,1),/完成退出/)
  await assert.rejects(replaceAcademicSchedule(context,feed('新用户'),2025,2,'teaching'),/完成退出/)
  failArchive=false
  await clearProviderSchedule(context,'teaching')
  const returned=await selectScheduleTerm(context,await readSchedule(context),2026,1)
  assert.deepEqual(rows(returned),['自己的课程'])
})

test('a stale or malformed query does not become a cached empty term, and serialized cleanup excludes races',async()=>{
  await cleanStart()
  await assert.rejects(replaceAcademicSchedule(context,'{"kbList":[]}',2025,2,'teaching'))
  const current=await readSchedule(context)
  assert.deepEqual(rows(current),['自己的课程'])
  await assert.rejects(selectScheduleTerm(context,current,2025,2),/TERM_NOT_CACHED/)
  const cleaning=clearProviderSchedule(context)
  await assert.rejects(replaceAcademicSchedule(context,feed('并行写入'),2026,1,'teaching'),/等待/)
  await cleaning
  assert.deepEqual(rows(await readSchedule(context)),['自己的课程'])
})

test('authorized learning import follows reported term, exact start date and bell times', async () => {
  await cleanStart()
  const body = JSON.parse(feed('学习通课程'))
  body.xnm = 2025
  body.xqm = 12
  body.firstWeekDate = Date.parse('2026-02-25T00:00:00+08:00')
  body.lessonTimeConfigArray = ['08:05 - 08:50','09:00 - 09:45']
  const imported = await replaceAcademicSchedule(context,JSON.stringify(body),2026,1,'learning')
  assert.equal(imported.academicYear,2025)
  assert.equal(imported.semester,2)
  assert.equal(imported.termStart,'2026-02-25')
  assert.equal(m.periodStart(1,imported),'08:05')
  assert.equal(m.periodEnd(2,imported),'09:45')
  assert.deepEqual(rows(imported),['自己的课程','学习通课程'])
  // Anomalous bell metadata must never discard valid timetable courses; keep existing period times.
  body.lessonTimeConfigArray = ['00:xx']
  const resilient = await replaceAcademicSchedule(context,JSON.stringify(body),2026,1,'learning')
  assert.deepEqual(rows(resilient),['自己的课程','学习通课程'])
  assert.equal(m.periodStart(1,resilient),'08:05')
  assert.equal(m.periodEnd(2,resilient),'09:45')
  assert.equal(readScheduleSnapshot(context).revision,resilient.revision)
})

test('manual rows remain global when switching away, changing them, and reopening old cache', async () => {
  const base=await cleanStart()
  await replaceAcademicSchedule(context,feed('教务甲'),2026,1,'teaching')
  const other=await replaceAcademicSchedule(context,feed('教务乙'),2025,2,'teaching')
  const local=other.courses.find(c=>c.source==='manual')
  const reduced=m.deleteCourse(other,local.id)
  const newer=m.setTerm(reduced,reduced.termStart,8)
  await commitSchedule(context,newer)
  const prior=await selectScheduleTerm(context,await readSchedule(context),2026,1)
  assert.deepEqual(rows(prior),['教务甲'])
  assert.equal(prior.termWeeks,8)
  const long=JSON.parse(feed('更晚几周'))
  long.kbList[0].zcd='1-26'
  const synced=await replaceAcademicSchedule(context,JSON.stringify(long),2026,1,'teaching')
  assert.equal(synced.termWeeks,8)
  assert.equal(synced.courses[0].weeks.at(-1),26)
  assert.ok(synced.nextId>base.nextId)
})

test('Learning metadata applies only a positive integer maxWeek, capped at 30 like the iOS store', async () => {
  await cleanStart()
  for (const [maximum, expected] of [[25, 25], ['1', 1], [42, 30], [0, 30], [-1, 30], [5.5, 30], [undefined, 30]]) {
    const payload = JSON.stringify({ ...JSON.parse(feed('学期导入')), maxWeek: maximum })
    const value = await replaceAcademicSchedule(context, payload, 2026, 1, 'learning')
    assert.equal(value.termWeeks, expected)
    assert.equal(value.courses.at(-1).weeks.at(-1), 8)
  }
})

test('Demo fixtures match iOS rows and put every Shanghai weekday into week seven', () => {
  const fixture = readFileSync(new URL('../../../ios/NishiCore/Sources/NishiCore/Demo/DemoFixtures.swift', import.meta.url), 'utf8')
  for (let day = 1; day <= 7; day++) {
    const instant = Date.parse('2026-12-14T00:05:00+08:00') + (day - 1) * 86400000
    const demo = demoSchedule(instant)
    assert.equal(m.teachingWeek(demo, m.todayISO(instant)), 7)
    assert.equal(m.teachingDay(demo, m.todayISO(instant)), day)
    assert.equal(demo.termWeeks, 18)
    assert.equal(demo.courses.length, 12)
    assert.equal(demo.courses.filter(c => c.source === 'manual').length, 1)
    assert.equal(m.weeklyPlan(demo, 7, m.todayISO(instant))[day - 1].isToday, true)
    for (const row of demo.courses) {
      for (const field of ['name', 'place', 'teacher']) assert.ok(fixture.includes(row[field]), row[field])
    }
    assert.deepEqual(m.weeklyPlan(demo, 7, m.todayISO(instant))[1].courses.map(c => c.name), ['线性代数', '大学英语（三）'])
    assert.equal(m.weeklyPlan(demo, 7, m.todayISO(instant))[5].courses.length, 0)
    assert.equal(m.weeklyPlan(demo, 8, m.todayISO(instant))[5].courses[0].name, '形势与政策')
  }
})

test('Demo edits, calendar switches, logout and archive cleanups do not touch any real files or widget data', async t => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-15T09:30:00+08:00'))
  await cleanStart()
  const real = await replaceAcademicSchedule(context, feed('个人课表'), 2025, 2, 'teaching')
  const snapshots = new Map(files)
  const probes = ['open', 'readText', 'listFile', 'access', 'rename', 'write', 'unlink'].map(name => t.mock.method(fileIo, name))
  setDemoSchedule(true)
  try {
    const demo = await readSchedule(context)
    assert.ok(!rows(demo).includes('个人课表'))
    const added = Object.assign(new m.Course(), { name: '演示专用课', weeks: [1] })
    const edited = await commitSchedule(context, m.saveCourse(demo, added))
    setDemoSchedule(true)
    assert.deepEqual(rows(await readSchedule(context)), rows(edited))
    const second = await selectScheduleTerm(context, edited, 2025, 2, { start: '2026-02-23', weeks: 16 })
    assert.deepEqual(rows(second), ['算法竞赛集训', '演示专用课'])
    assert.deepEqual(rows(readScheduleSnapshot(context)), rows(real))
    await clearProviderSchedule(context)
    const restored = await selectScheduleTerm(context, await readSchedule(context), 2026, 1)
    assert.deepEqual(rows(restored), ['算法竞赛集训', '演示专用课'])
    assert.deepEqual(files, snapshots)
    for (const probe of probes) assert.equal(probe.mock.callCount(), 0)
  } finally {
    setDemoSchedule(false)
  }
  assert.deepEqual(rows(await readSchedule(context)), rows(real))
  assert.deepEqual(files, snapshots)
})

test('Old saves and archive switches are rejected even if real and demo revisions happen to match', async () => {
  const real = await readSchedule(context)
  setDemoSchedule(true)
  const demo = await readSchedule(context)
  assert.equal(real.revision, demo.revision)
  await assert.rejects(commitSchedule(context, real), /SESSION_CHANGED/)
  const pending = commitSchedule(context, m.setTerm(demo, demo.termStart, 10))
  setDemoSchedule(false)
  await assert.rejects(pending, /SESSION_CHANGED/)
  await assert.rejects(commitSchedule(context, m.setTerm(demo, demo.termStart, 12)), /SESSION_CHANGED/)
  await assert.rejects(selectScheduleTerm(context, demo, demo.academicYear, demo.semester, {
    start: demo.termStart, weeks: 12
  }), /SESSION_CHANGED/)
  assert.equal(files.size, 0)
  setDemoSchedule(true)
  try {
    assert.equal((await readSchedule(context)).termWeeks, 18)
    await assert.rejects(commitSchedule(context, demo), /SESSION_CHANGED/)
    const changing = selectScheduleTerm(context, await readSchedule(context), 2026, 3, {
      start: '2027-06-07', weeks: 8
    })
    setDemoSchedule(false)
    await assert.rejects(changing, /SESSION_CHANGED/)
  } finally {
    setDemoSchedule(false)
  }
  assert.equal(files.size, 0)
  const clean = await cleanStart()
  assert.deepEqual(rows(clean), ['自己的课程'])
  assert.doesNotMatch([...files.values()].join(''), /storageScope|演示|数据结构/)
})

test('a local write after a demo write with the same revision still refreshes all observers', async () => {
  setDemoSchedule(true)
  const demo = await commitSchedule(context, await readSchedule(context))
  const published = keys.get('nishiScheduleRevision')
  setDemoSchedule(false)
  const real = await commitSchedule(context, await readSchedule(context))
  assert.equal(real.revision, demo.revision)
  assert.ok(keys.get('nishiScheduleRevision') > published)
})
