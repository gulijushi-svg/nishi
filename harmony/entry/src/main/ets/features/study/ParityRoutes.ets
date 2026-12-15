import { AcademicTerm } from './AcademicData'

/** Names and distinction match LearningScreen.kt and NoticeCenterSheet.kt. */
export function learningDestination(target: string): string {
  return ['grades', 'overview', 'exams', 'news', 'selected', 'blocks', 'export'].includes(target) ? target : ''
}

export function courseNoteDestination(target: string): boolean {
  return target === 'note' || target === 'notes'
}

export function academicTitle(target: string): string {
  switch (target) {
    case 'grades': return '成绩'
    case 'overview': return '学业生涯'
    case 'exams': return '考试信息'
    case 'news': return '通知消息'
    case 'selected': return '已选课程'
    case 'blocks': return '板块课'
    case 'export': return '导出 PDF'
    default: return '学习'
  }
}

export function termCaption(term: AcademicTerm): string {
  return term.year + '-' + (term.year + 1) + '学年 第' + term.semester + '学期'
}

export function termChip(term: AcademicTerm): string {
  const y: number = term.year % 100
  const left: string = y < 10 ? '0' + y : y.toString()
  const right: number = (y + 1) % 100
  const prefix: string = left + '-' + (right < 10 ? '0' : '') + right
  return term.semester === 3 ? prefix + ' 夏季' : prefix + ' 第' + term.semester + '学期'
}

export function recentTerms(current: AcademicTerm, selected: AcademicTerm, persisted: AcademicTerm[]): AcademicTerm[] {
  const latest: number = Math.max(current.year * 3 + current.semester, selected.year * 3 + selected.semester)
  const terms: AcademicTerm[] = persisted.slice()
  for (let i: number = 0; i < 10; i++) {
    const rank: number = latest - i - 1
    const year: number = Math.floor(rank / 3)
    if (year >= 1900) terms.push(new AcademicTerm(year, rank % 3 + 1))
  }
  const unique: Map<number, AcademicTerm> = new Map<number, AcademicTerm>()
  terms.forEach((term: AcademicTerm) => { unique.set(term.year * 3 + term.semester, term) })
  return Array.from(unique.values()).sort((a: AcademicTerm, b: AcademicTerm): number =>
    (b.year * 3 + b.semester) - (a.year * 3 + a.semester))
}

export function schoolStatusMessage(error: Error): string {
  const code: string = error.message
  if (code === 'SESSION_CHANGED' || code === 'SESSION_REQUIRED') return '教务登录状态已失效，请重新登录'
  if (code === 'TERM_MISMATCH') return '教务返回的学期与所选学期不同，未替换本地成绩'
  if (code === 'STALE_SET' || code === 'STUDY_BUSY') return '正在更新记录，请稍后重试'
  return '读取失败，请稍后重试'
}

export function matchesNotice(fields: string[], query: string): boolean {
  const needle: string = query.normalize('NFKC').toLowerCase().replace(/\s/g, '')
  if (needle === '') return true
  return fields.some((field: string): boolean =>
    field.normalize('NFKC').toLowerCase().replace(/\s/g, '').includes(needle))
}
