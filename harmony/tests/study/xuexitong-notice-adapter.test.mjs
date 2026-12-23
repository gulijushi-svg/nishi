// Adapter contract test: XuexitongNotice -> existing NoticeCenter AcademicData. Pure shape only.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { compileFunction } from 'node:vm'
import { test } from 'node:test'
import { root, useHostKits } from '../integration/host-kits.mjs'
const hooks = useHostKits({})
const { XuexitongNotice, xuexitongCategoryLabel } = await import(new URL('features/study/XuexitongClient.ts', root))
hooks.deregister()

const dir = new URL('../../entry/src/main/ets/features/study/', import.meta.url)
const academicSource = stripTypeScriptTypes(readFileSync(new URL('AcademicData.ets', dir), 'utf8').replace(/^export /gm, ''))
const Academic = compileFunction(academicSource + '\nreturn { AcademicData, AcademicRecord }', [], {})()
const adapterSource = stripTypeScriptTypes(readFileSync(new URL('XuexitongNoticeAdapter.ets', dir), 'utf8')
  .replace(/^import .*$/gm, '').replace(/^export /gm, ''))
const adapter = compileFunction(adapterSource + '\nreturn { xuexitongNoticeRecord, xuexitongNoticeData }',
  ['AcademicData', 'AcademicRecord', 'xuexitongCategoryLabel'], {})(Academic.AcademicData, Academic.AcademicRecord, xuexitongCategoryLabel)

const notice = (over = {}) => Object.assign(new XuexitongNotice(), {
  id: 'N1', title: '作业：实验报告', content: '课程名称：高等数学\n作业名称：实验一\n截止时间：10月20日 23:59',
  sender: '李老师', timeText: '2026-10-18 10:00', timeMillis: 1760752800000, serverUnread: true,
  category: 'HOMEWORK', attachmentName: '实验报告.docx', attachmentUrl: 'https://example.invalid/x?taskrefId=abc123',
  attachmentKind: 'work', attachmentSize: '', ...over
})

test('XuexitongNotice adapter yields AcademicData with NoticeCenter fields and task grouping', () => {
  const data = adapter.xuexitongNoticeData([notice(), notice({ id: 'N2', title: '公告：停课', category: 'ANNOUNCEMENT', content: '明天停课', attachmentKind: '', attachmentUrl: '', attachmentName: '' })], 12345)
  assert.equal(data.kind, 'notices'); assert.equal(data.received, 12345); assert.equal(data.year, 0); assert.equal(data.semester, 0); assert.equal(data.fallback, false)
  assert.equal(data.rows.length, 2)
  const row = data.rows.find(r => r.key === 'id:N1')
  assert.equal(row.title, '作业：实验报告'); assert.equal(row.detail.includes('课程名称'), true); assert.equal(row.owner, '李老师')
  assert.equal(row.time, '2026-10-18 10:00'); assert.equal(row.publishedAt, 1760752800000); assert.equal(row.unread, true)
  assert.equal(row.category, '作业'); assert.equal(row.course, '高等数学'); assert.equal(row.attachment, '实验报告.docx')
  assert.equal(row.taskKind, 'work'); assert.equal(row.group, 'work:id:abc123')
  const ann = data.rows.find(r => r.key === 'id:N2')
  assert.equal(ann.category, '公告'); assert.equal(ann.taskKind, ''); assert.equal(ann.group, '')
})

test('XuexitongNotice adapter is content-safe: no fabricated rows, empty title gets category label, duplicates collapse', () => {
  const empty = notice({ id: 'E1', title: '', category: 'OTHER', content: '', attachmentKind: '', attachmentUrl: '', attachmentName: '' })
  const data = adapter.xuexitongNoticeData([empty, empty], 1)
  assert.equal(data.rows.length, 1)
  assert.equal(data.rows[0].title, '通知')
  assert.equal(data.rows[0].key, 'id:E1')
})
