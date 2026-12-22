import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { root, useHostKits } from './host-kits.mjs'

const hooks = useHostKits({})
const load = name => import(new URL('features/study/' + name + '.ets', root))
const { AcademicTerm } = await load('AcademicData')
const { AcademicBook, mergeSchoolResults, findSet, encodeAcademics } = await load('AcademicBook')
const { fetchGradeHistory, fetchLearning } = await load('AcademicFeed')
const { parseGradeHistory, academicTotals } = await load('AcademicParser')
hooks.deregister()
after(() => { delete globalThis.nishiTestKits })

const current = new AcademicTerm(2026, 1)
const account = 'local-sample'
const item = { kcmc: '数据结构', xf: '4', jd: '4.2', cj: '92', xh: account }
const body = JSON.stringify({ data: JSON.stringify({ items: [
  { ...item, XNM: '2025', XQM: '12' },
  { ...item, xnmmc: '2025-2026', xqmmc: '3' },
  { ...item, kcmc: '课程设计', cj: '优秀', score: 95, xnm: '2026', xqm: 3 },
  { ...item, kcmc: '线性代数', xnm: 2026, xqm: 3 }
] }) })

test('bulk grade data is grouped by term and committed as one revision, without account fields', async () => {
  const requests = []
  const feed = { active: () => true, read: async query => { requests.push(query); return body } }
  const results = await fetchGradeHistory(feed, current, account)
  assert.equal(requests.length, 1)
  assert.match(requests[0].form, /^xnm=&xqm=&.*showCount=500/)
  assert.deepEqual(results.map(s => [s.year, s.semester, s.rows.length]), [[2026,1,2],[2025,3,1],[2025,2,1]])
  assert.equal(academicTotals(results[0].rows).average, '93.50')
  const saved = mergeSchoolResults(new AcademicBook(), results)
  assert.equal(saved.revision, 1)
  assert.deepEqual(saved.sets.map(s => s.semester), [1,3,2])
  assert.doesNotMatch(encodeAcademics(saved), /local-sample/)
  const again = mergeSchoolResults(saved, [results[2]])
  assert.equal(again.revision, 2)
  assert.equal(again.sets[0].year, 2026)
  assert.equal(findSet(again, 'grades', current).rows.length, 2)
  assert.equal(saved.revision, 1)
})

test('empty supported bulk forms fall back to four explicit recent terms in iOS order', async () => {
  const forms = []
  const feed = { active: () => true, async read(query) {
    const fields = new URLSearchParams(query.form)
    const requested = [fields.get('xnm'), fields.get('xqm')]
    forms.push(requested)
    return JSON.stringify({ items: requested[0] ? [item] : [] })
  } }
  const results = await fetchGradeHistory(feed, current, account)
  assert.deepEqual(forms, [['',''],['',''],['2026','3'],['2025','12'],['2025','3'],['2024','12']])
  assert.deepEqual(results.map(row => row.semester), [1,2,1,2])
})

test('owner and session boundaries abort the whole read without any follow-up requests', async () => {
  for (const failure of ['SESSION_EXPIRED', 'SESSION_CHANGED', 'RATE_LIMITED', 'OWNER_MISMATCH']) {
    let count = 0
    const feed = { active: () => true, async read() {
      count++
      if (failure === 'OWNER_MISMATCH') return JSON.stringify({ items: [{ ...item, xh: 'different' }] })
      throw new Error(failure)
    } }
    await assert.rejects(fetchLearning(feed, current, account, true), e => e.message === failure)
    assert.equal(count, 1)
  }
  assert.throws(() => parseGradeHistory(JSON.stringify({ xsxx: { XH: 'different' }, items: [item] }), current, account), /OWNER_MISMATCH/)
})

test('one failed tab does not replace its cache with an empty response or discard the remaining tabs', async () => {
  const feed = { active: () => true, async read(query) {
    if (query.path.includes('cjcx')) return body
    if (query.path.includes('kscx')) throw new Error('UNAVAILABLE')
    if (query.path.includes('index_cxDbsy')) return JSON.stringify({ items: [{ xxbt: '考试', xxnr: '请检查考场' }] })
    if (query.path.includes('xsxyqk')) return '<p>要求学分 160 获得学分 78.5</p>'
    return JSON.stringify({ items: [{ kcmc: '离散数学' }] })
  } }
  const summary = await fetchLearning(feed, current, account, true)
  assert.deepEqual(summary.failed, ['考试'])
  assert.deepEqual(summary.results.map(row => row.kind), ['grades', 'grades', 'grades', 'news', 'selected', 'overview'])
  const saved = mergeSchoolResults(new AcademicBook(), summary.results)
  assert.equal(saved.revision, 1)
  assert.equal(findSet(saved, 'news', current).rows[0].title, '考试')
})
