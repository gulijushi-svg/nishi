// Run with Node 24: node --test tests/study/study.test.mjs
// Load the app's real model, storage adapter, coordinator and home summary.
// Only the two system boundaries (Preferences / AppStorage) are host fakes.
// This is not a replacement for a HarmonyOS device or ArkUI test.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { test } from 'node:test'
import { compileFunction } from 'node:vm'

const dir = new URL('../../entry/src/main/ets/features/study/', import.meta.url)
const source = ['StudyModel', 'StudyVault', 'StudyStore', 'StudyHome']
  .map(name => readFileSync(new URL(name + '.ets', dir), 'utf8'))
  .join('\n')
  .replace(/^import .*$/gm, '')
  .replace(/^export /gm, '')
const makeStudy = compileFunction(stripTypeScriptTypes(source) +
  '\nreturn { StudyBook, StudyEntry, StudyVault, saveEntry, removeEntry, saveProfile, ' +
  'decodeBook, encodeBook, copyEntry, countStudy, visibleEntries, summarizeGrades, validateEntry, ' +
  'localDay, validDay, dayLabel, commitStudyBook, readStudyBook, readStudyHome }',
  ['preferences', 'AppStorage'], { filename: 'study-host.ets' })

const { StudyBook, StudyEntry, StudyVault, saveEntry, removeEntry, saveProfile, decodeBook, encodeBook,
  copyEntry, countStudy, visibleEntries, summarizeGrades, validateEntry, localDay, validDay, dayLabel } =
  makeStudy(undefined, undefined)

function entry(data) {
  return Object.assign(new StudyEntry(), data)
}

function grade(course, grade, credit, point = '', term = '') {
  return entry({ kind: 'grade', course, grade, credit, point, term })
}

function notebook(...items) {
  return items.reduce((book, item, i) => saveEntry(book, item, i + 1), new StudyBook())
}

test('empty storage yields no demo notes, grades or fake deadlines', () => {
  const initial = decodeBook('')
  assert.deepEqual(initial, new StudyBook())
  assert.equal(countStudy(initial).nextTask, '')
  assert.equal(summarizeGrades(initial.entries).weightedScore, '—')
  assert.equal(summarizeGrades(initial.entries).weightedPoint, '—')
})

test('calendar dates reject overflows; midnight and leap-day arithmetic stay local', () => {
  for (const day of ['2023-02-29', '1900-02-29', '2026-13-01', '2026-01-00', '2026-04-31', '2026-2-01', '']) {
    assert.equal(validDay(day), false, day)
  }
  for (const day of ['2000-02-29', '2024-02-29', '2026-12-31']) assert.equal(validDay(day), true, day)
  assert.equal(localDay(1, new Date(2026, 11, 31, 23, 59)), '2027-01-01')
  assert.equal(localDay(-1, new Date(2024, 2, 1, 0, 1)), '2024-02-29')
  assert.equal(localDay(1, new Date(2026, 2, 7, 23, 30)), '2026-03-08')
  assert.equal(dayLabel('2025-12-31', '2026-01-01'), '2025-12-31 已逾期')
  assert.equal(dayLabel('2026-01-01', '2026-01-01'), '今天截止')
})

test('open tasks use ascending due date, then recency; completed never steal nextTask', () => {
  const b = notebook(
    entry({ body: '作业一', due: '2026-05-05' }),
    entry({ body: '交作文', due: '2026-05-03' }),
    entry({ body: '  整理笔记\n  列出题目', course: '  高数  ', due: '2026-05-03' }),
    entry({ body: '自习' }),
    entry({ body: '已交', due: '2026-04-01', done: true }))
  const counts = countStudy(b, '2026-05-05')
  assert.deepEqual([counts.openTasks, counts.doneTasks, counts.dueToday, counts.overdue], [4, 1, 1, 2])
  assert.equal(counts.nextTask, '高数 · 整理笔记')
  assert.deepEqual(visibleEntries(b, 'tasks', '', false).map(r => r.id), [3, 2, 1, 4, 5])
  assert.deepEqual(visibleEntries(b, 'tasks', '', true).map(r => r.id), [3, 2, 1, 4])
})

test('study edits are immutable; replayed updates and deletes cannot resurrect an old revision', () => {
  const b = notebook(entry({ body: '作业' }))
  const changed = copyEntry(b.entries[0])
  changed.done = true
  const done = saveEntry(b, changed, 1)
  assert.equal(b.entries[0].done, false)
  assert.equal(countStudy(done).openTasks, 0)
  assert.throws(() => saveEntry(done, changed, 3), /STALE_ENTRY/)
  assert.throws(() => removeEntry(done, changed), /STALE_ENTRY/)
  const removed = removeEntry(done, done.entries[0])
  assert.throws(() => saveEntry(removed, done.entries[0]), /STALE_ENTRY/)
  const again = saveEntry(removed, entry({ body: '新作业' }))
  assert.equal(again.entries[0].id, 2)
})

test('note whitespace and unicode survive roundtrip; keywords and labels search in the right tab', () => {
  const body = '    const N = 1;\n  记住 N 的值 🧭  \n'
  const saved = notebook(entry({ kind: 'note', body, course: 'JavaScript' }),
    entry({ kind: 'focus', body: '积分' }), grade('微积分', '80', '3', '', '2026 春'))
  const b = decodeBook(encodeBook(saved))
  assert.equal(b.entries[0].body, body)
  assert.equal(countStudy(b).noteCount, 2)
  assert.deepEqual(visibleEntries(b, 'notes', ' JAVASCRIPT ', false).map(r => r.id), [1])
  assert.deepEqual(visibleEntries(b, 'notes', '考点', false).map(r => r.id), [2])
  assert.equal(visibleEntries(b, 'grades', '2026 春', false).length, 1)
  assert.equal(visibleEntries(b, 'tasks', '积分', false).length, 0)
})

test('manual scores and points have independent weighted denominators, including zero', () => {
  const b = notebook(grade('高数', '90', '3', '4'), grade('英语', '60', '1'),
    grade('体育', '及格', '1', '0'), grade('专业课', '0', '1'), grade('旁听', '100', '0', '5'),
    entry({ kind: 'focus', body: '不计入成绩' }))
  const result = summarizeGrades(b.entries)
  assert.equal(result.count, 5)
  assert.equal(result.totalCredits, 6)
  assert.equal(result.passed, 4)
  assert.equal(result.weightedScore, '66.00')
  assert.equal(result.weightedPoint, '3.00')
  const passFail = summarizeGrades([grade('通识', '不合格', '1'), grade('选修', '通过', '0.5')])
  assert.deepEqual([passFail.passed, passFail.weightedScore, passFail.weightedPoint], [1, '—', '—'])
  const decimal = summarizeGrades([grade('甲', '89.01', '0.1', '2.00'), grade('乙', '90.00', '0.1', '3.01')])
  assert.deepEqual([decimal.weightedScore, decimal.weightedPoint], ['89.51', '2.51'])
})

test('duplicate course in same term is rejected, retakes in other terms are separate', () => {
  const first = notebook(grade('信号', '80', '3', '', '秋'))
  assert.throws(() => saveEntry(first, grade(' 信号 ', '90', '3', '', '秋 ')), /DUPLICATE_GRADE/)
  const next = saveEntry(first, grade('信号', '90', '3', '', '春'))
  assert.equal(next.entries.length, 2)
})

test('reject invalid text, dates, cross-kind data and non-finite or unrepresentable numbers', () => {
  for (const row of [
    entry({ body: '   ' }), entry({ body: 'x'.repeat(2001) }), entry({ body: '题', due: '2026-02-29' }),
    entry({ kind: 'focus', body: '题', due: '2026-02-28' }), entry({ kind: 'note', body: '成绩', point: '3' }),
    grade('', '60', '1'), grade('课', 'NaN', '0'), grade('课', '50', '-2'), grade('课', '101', '2'),
    grade('课', '4e2', '1'), grade('课', '及格', '1', '10.01'), grade('课', '60', '1.001')
  ]) {
    assert.notEqual(validateEntry(row), '')
    assert.throws(() => saveEntry(new StudyBook(), row), /INVALID_ENTRY/)
  }
  assert.throws(() => saveProfile(new StudyBook(), 'X'.repeat(25), true), /INVALID_NICKNAME/)
})

test('corrupt, duplicate, unsupported or oversized data fail closed', () => {
  const b = notebook(entry({ body: 'abc' }))
  for (const value of [null, {}, { ...b, schema: 2 }, { ...b, nextId: 1 }, { ...b, entries: [null] },
    { ...b, entries: [{ ...b.entries[0], course: 1 }] }, { ...b, entries: b.entries.concat(b.entries) },
    { ...b, revision: -1 }, { ...b, hideCompleted: 'no' }]) {
    assert.throws(() => decodeBook(JSON.stringify(value)), /INVALID_NOTEBOOK/)
  }
  assert.throws(() => decodeBook('{'))
  assert.throws(() => encodeBook({ ...b, nickname: '中'.repeat(4_000_000) }), /NOTEBOOK_FULL/)
})

test('concurrent commits reject, readers wait for the flush, stale profile never replaces a newer task', async () => {
  const vault = new StudyVault()
  let release
  const gate = new Promise(resolve => { release = resolve })
  let raw = ''
  const disk = { read: async () => raw, write: async (prev, next) => {
    assert.equal(prev, raw)
    await gate
    raw = next
  } }
  const saving = vault.commit(disk, notebook(entry({ body: 'A' })))
  const stale = saveProfile(new StudyBook(), 'Z', true)
  await assert.rejects(vault.commit(disk, stale), /STUDY_BUSY/)
  const reading = vault.read(disk)
  release()
  await saving
  const b = await reading
  assert.equal(b.entries[0].body, 'A')
  await assert.rejects(vault.commit(disk, stale), /STALE_BOOK/)
  const updated = await vault.commit(disk, saveProfile(b, ' Z ', true))
  assert.equal(updated.nickname, 'Z')
  assert.equal(updated.entries[0].body, 'A')
  assert.equal(updated.hideCompleted, true)
})

function host(initial = '') {
  const state = { raw: initial, cache: initial, failures: 0, evictions: 0, changes: [] }
  const file = {
    get: async () => state.cache,
    put: async (key, value) => { state.cache = value },
    flush: async () => {
      if (state.failures > 0) {
        state.failures--
        throw new Error('disk full')
      }
      state.raw = state.cache
    }
  }
  const prefs = {
    getPreferences: async () => file,
    removePreferencesFromCache: async () => { state.evictions++; state.cache = state.raw }
  }
  const appStorage = { setOrCreate: (name, value) => state.changes.push([name, value]) }
  return { state, study: makeStudy(prefs, appStorage) }
}

test('Preferences adapter only announces durable revisions; home excludes completed work', async () => {
  const { state, study } = host()
  const ctx = {}
  await study.commitStudyBook(ctx, notebook(entry({ body: '交报告', course: '化学' })))
  const b = await study.readStudyBook(ctx)
  assert.equal((await study.readStudyHome(ctx)).nextTask, '化学 · 交报告')
  await study.commitStudyBook(ctx, saveEntry(b, { ...b.entries[0], done: true }))
  const updated = await study.readStudyBook(ctx)
  await study.commitStudyBook(ctx, saveEntry(updated, entry({ kind: 'note', body: '摘要' })))
  const summary = await study.readStudyHome(ctx)
  assert.deepEqual([summary.openTasks, summary.nextTask, summary.noteCount], [0, '', 1])
  assert.deepEqual(state.changes, [1, 2, 3].map(r => ['nishiStudyRevision', r]))
})

test('failed flush restores cached data, eviction handles rollback failure, retry succeeds', async () => {
  const initial = encodeBook(notebook(entry({ body: '旧作业' })))
  for (const failures of [1, 2]) {
    const { state, study } = host(initial)
    const next = saveProfile(decodeBook(initial), 'Y', false)
    state.failures = failures
    await assert.rejects(study.commitStudyBook({}, next), /SAVE_FAILED/)
    assert.deepEqual(state.changes, [])
    assert.equal(state.raw, initial)
    assert.equal(state.cache, initial)
    assert.equal(state.evictions, failures - 1)
    assert.equal((await study.readStudyBook({})).nickname, '')
    assert.equal((await study.commitStudyBook({}, next)).nickname, 'Y')
  }
})

test('malformed cached data blocks reads and writes; never replace it with an empty notebook', async () => {
  for (const invalid of ['{', 123, false]) {
    const { state, study } = host(invalid)
    await assert.rejects(study.readStudyHome({}))
    await assert.rejects(study.commitStudyBook({}, notebook(entry({ body: '新' }))))
    assert.equal(state.raw, invalid)
    assert.deepEqual(state.changes, [])
  }
})
