import assert from 'node:assert/strict'
import { test, beforeEach, after } from 'node:test'
import { readFileSync, existsSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'

const code = new URL('../../entry/src/main/ets/features/schedule/', import.meta.url)
const files = new Map()
const keys = new Map()
const context = { filesDir: '/test/private' }
globalThis.AppStorage = { setOrCreate:(key,value)=>keys.set(key,value) }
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
const { readSchedule, readScheduleSnapshot, commitSchedule }=await import(new URL('ScheduleStore.ets',code))
const { clearProviderSchedule, replaceAcademicSchedule, selectScheduleTerm }=
  await import(new URL('ScheduleTermStore.ets',code))
hooks.deregister()
after(()=>{delete globalThis.AppStorage;delete globalThis.__nishiScheduleTestIO})
beforeEach(()=>{files.clear();keys.clear();failArchive=false})
const feed=(name)=>JSON.stringify({kbList:[{kcmc:name,xqj:1,jcs:'1-2',zcd:'1-8'}]})
const rows=(b)=>b.courses.map(c=>c.name)

async function cleanStart() {
  const source=m.initialSchedule(Date.parse('2026-09-07T07:59:00+08:00'))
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
  body.lessonTimeConfigArray = ['00:xx']
  await assert.rejects(replaceAcademicSchedule(context,JSON.stringify(body),2026,1,'learning'))
  assert.equal(readScheduleSnapshot(context).revision,imported.revision)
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
