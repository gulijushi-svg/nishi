import { examEnd, parseExamDetail } from './views/academic/examTimeline'
import type { ExamItem } from './types'

export interface ExamChangeNote { kind: 'added' | 'removed' | 'changed'; course: string; text: string }
export interface ExamChanges { account: string; at: number; notes: ExamChangeNote[]; failed?: boolean }
export const EXAM_CACHE_MAX_AGE_MS = 30 * 60 * 1000
const EXAM_RETRY_AFTER_FAILURE_MS = 2 * 60 * 1000
const EXAM_MIN_AUTO_GAP_MS = 60 * 1000

export function examCacheIsStale(at?: number, now = Date.now()): boolean {
  return !at || at > now + 60_000 || now - at >= EXAM_CACHE_MAX_AGE_MS
}

export function shouldAutoSyncExams(syncedAt: number | undefined, lastAttemptAt: number, lastFailed: boolean, now = Date.now()) {
  const gap = now - lastAttemptAt
  if (lastAttemptAt && gap >= 0 && gap < (lastFailed ? EXAM_RETRY_AFTER_FAILURE_MS : EXAM_MIN_AUTO_GAP_MS)) return false
  return lastFailed || examCacheIsStale(syncedAt, now)
}

function compareExam(old: ExamItem, next: ExamItem) {
  const details: string[] = []
  const location = (ex: ExamItem) => [ex.campus, ex.place].filter(Boolean).join(' ') || '待定'
  const change = (label: string, from?: string, to?: string) => {
    if ((from || '').trim() !== (to || '').trim()) details.push(`${label}调整：${from || '待定'} → ${to || '待定'}`)
  }
  change('时间', old.time, next.time)
  change('考场', location(old), location(next))
  change('座位', old.seat, next.seat)
  return details.join('，')
}

// Match identical sittings first. A changed time is unambiguous only when
// exactly one old and one new sitting of that course and exam remain.
export function describeExamChanges(previous: ExamItem[], next: ExamItem[], now = new Date()): ExamChangeNote[] {
  if (!previous.length) return []
  const notes: ExamChangeNote[] = []
  const relevant = (ex: ExamItem) => examEnd(parseExamDetail(ex.time, now)) > now.getTime()
  const before = new Set(previous.filter(relevant))
  const after = new Set(next.filter(relevant))
  const sameCourse = (a: ExamItem, b: ExamItem) => a.course === b.course && a.examName === b.examName
  const pair = (old: ExamItem, ex: ExamItem) => {
    before.delete(old)
    after.delete(ex)
    const details = compareExam(old, ex)
    if (details) notes.push({ kind: 'changed', course: ex.course, text: ex.course + ' · ' + details })
  }
  for (const ex of after) {
    const old = [...before].find(row => sameCourse(row, ex) && row.time === ex.time)
    if (old) pair(old, ex)
  }
  for (const ex of after) {
    const matches = [...before].filter(row => sameCourse(row, ex))
    if (matches.length === 1 && [...after].filter(row => sameCourse(row, ex)).length === 1) pair(matches[0], ex)
  }
  for (const ex of after) notes.push({ kind: 'added', course: ex.course, text: '新增考试：' + ex.course })
  for (const old of before) notes.push({ kind: 'removed', course: old.course, text: '考试已移除：' + old.course })
  return notes
}

export function examSyncLabel(at: number | undefined, failed: boolean, now: Date, hasCache = true) {
  if (failed && !hasCache && !at) return '更新失败，暂无可用的考试缓存'
  if (!at) return failed ? '更新失败，已保留上次考试缓存' : ''
  const time = new Date(at)
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${time.getMonth() + 1}月${time.getDate()}日 ${pad(time.getHours())}:${pad(time.getMinutes())}`
  const status = failed ? '更新失败，显示缓存' : examCacheIsStale(at, now.getTime()) ? '缓存待更新' : ''
  return [status, '上次同步 ' + stamp].filter(Boolean).join(' · ')
}
