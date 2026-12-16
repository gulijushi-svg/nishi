import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
const notice = readFileSync(new URL('../../entry/src/main/ets/features/study/NoticeCenter.ets', import.meta.url), 'utf8')
const swift = readFileSync(new URL('../../../ios/NishiApp/Features/Notices/NoticesEntryView.swift', import.meta.url), 'utf8')
test('iOS task order and distinctions are applied to existing filtered/paginated records', () => {
  for (const label of ['待完成','已完成','已截止']) assert.ok(swift.includes(label), label)
  assert.deepEqual([...notice.matchAll(/this\.taskGroup\('([^']+)'\)/g)].map(m=>m[1]),
    ['待完成','已完成','已截止'])
  assert.match(notice, /ForEach\(this\.taskRows\(label\)/, 'observe group membership inside the builder')
  assert.match(notice, /if \(this\.done\(row\.key\)\) return '已完成'/)
  assert.match(notice, /row\.status === '已截止' \? '已截止' : '待完成'/)
  assert.match(notice, /this\.todoRows\.slice\(0, this\.shown\)\.filter/)
})
test('completion and source detail are distinct touch actions with truthful statuses and no submission', () => {
  assert.match(notice, /this\.done\(row\.key\) \? '标为未完成' : '标为已完成'/)
  assert.match(notice, /this\.updateLocal\(row\.key, this\.done\(row\.key\) \? 'reopen' : 'complete'\)/)
  assert.match(notice, /this\.openRaw\(row\.latest\.key\)/)
  assert.match(notice, /row\.notSubmitted && !this\.done\(row\.key\)/)
  assert.match(notice, /row\.status === '24 小时内截止' && !this\.done\(row\.key\)/)
  assert.match(notice, /TextDecorationType\.LineThrough/)
  assert.doesNotMatch(notice, /提交作业|signIn\(|remoteSubmit\(/)
})
