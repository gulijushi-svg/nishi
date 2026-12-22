import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
const study = new URL('../../entry/src/main/ets/features/study/', import.meta.url)
test('study rollback never rethrows an arbitrary catch value (DevEco 26)', () => {
  const body=readFileSync(new URL('StudyChanges.ets', study),'utf8')
  assert.match(body,/catch\s*\(error\)/)
  assert.doesNotMatch(body,/\bthrow\s+error\b/)
  assert.match(body,/\bthrow\s+new Error\(/)
})
test('academic filter builder does not shadow CustomComponent.toolbar (DevEco 26)', () => {
  const body=readFileSync(new URL('AcademicPanel.ets', study),'utf8')
  assert.doesNotMatch(body,/\b(?:private |public |this\.)toolbar\s*\(/)
  assert.match(body,/private gradeTermHeader\(\)/)
  assert.match(body,/this\.gradeTermHeader\(\)/)
})
