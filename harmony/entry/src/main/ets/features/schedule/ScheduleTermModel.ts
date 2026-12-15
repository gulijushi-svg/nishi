import {
  Course, ScheduleData, ScheduleChange, MAX_COURSES, defaultStart, initialSchedule, copyCourse, saveCourse,
  setTerm, previewAcademicImport, setPreferences, todayISO, parseClock
} from './ScheduleModel'
import { YearTerm, termOf, validDate } from './ScheduleParity'

export function termCode(year: number, term: number): string {
  if (!Number.isInteger(year) || year < 2000 || year > 2099 || ![1, 2, 3].includes(term)) throw new Error('无效学期')
  return year.toString() + '-' + term.toString()
}

export function freshTerm(current: ScheduleData, year: number, term: number): ScheduleData {
  termCode(year, term)
  const bare: ScheduleData = initialSchedule()
  bare.academicYear = year
  bare.semester = term
  bare.starts = current.starts.slice()
  bare.ends = current.ends.slice()
  bare.showWeekends = current.showWeekends
  bare.reminderLead = current.reminderLead
  bare.revision = current.revision
  const start: string = defaultStart(year, term)
  return withGlobalManual(current, setTerm(bare, start, current.termWeeks))
}

export function activateTerm(current: ScheduleData, target: ScheduleData, year: number, term: number): ScheduleData {
  const identity: YearTerm = termOf(target)
  if (termCode(identity.year, identity.term) !== termCode(year, term)) throw new Error('本地学期档案不符')
  const next: ScheduleData = setTerm(target, target.termStart, current.termWeeks)
  next.revision = current.revision
  next.starts = current.starts.slice()
  next.ends = current.ends.slice()
  next.showWeekends = current.showWeekends
  next.reminderLead = current.reminderLead
  return withGlobalManual(current, next)
}

/** Manual rows are AppSettings data on Android, not part of the semester cache. */
function withGlobalManual(current: ScheduleData, cached: ScheduleData): ScheduleData {
  const manual: Course[] = current.courses.filter((c: Course) => c.source === 'manual')
    .map((c: Course) => copyCourse(c))
  const remote: Course[] = cached.courses.filter((c: Course) => c.source !== 'manual')
  const used: Set<number> = new Set<number>(manual.map((c: Course) => c.id))
  const ids: Map<number, number> = new Map<number, number>()
  let nextId: number = Math.max(current.nextId, cached.nextId)
  if (manual.length + remote.length > MAX_COURSES) throw new Error('课表容量不足')
  for (const c of remote) {
    const newRow: Course = copyCourse(c)
    if (used.has(newRow.id)) {
      if (nextId >= 2147483647) throw new Error('课表容量不足')
      newRow.id = nextId++
    }
    used.add(newRow.id)
    ids.set(c.id, newRow.id)
    manual.push(newRow)
  }
  const overrides: ScheduleChange[] = []
  for (const change of cached.changes) {
    const id: number | undefined = ids.get(change.courseId)
    if (id === undefined) continue
    change.courseId = id
    overrides.push(change)
  }
  cached.courses = manual
  cached.changes = overrides
  cached.nextId = nextId
  return cached
}

interface LearningTermEnvelope {
  xnm?: number | string
  xqm?: number | string
  firstWeekDate?: number | string
  lessonTimeConfigArray?: string[]
}

function learningObject(raw: string): LearningTermEnvelope {
  if (raw.length > 524288) throw new Error('课表数据过长')
  const data: LearningTermEnvelope = JSON.parse(raw) as LearningTermEnvelope
  if (!data || typeof data !== 'object') throw new Error('无效的学习通课表')
  return data
}

export function providerTerm(raw: string, year: number, term: number, source: string): YearTerm {
  const fallback: YearTerm = new YearTerm()
  fallback.year = year
  fallback.term = term
  termCode(year, term)
  if (source !== 'learning') return fallback
  const data: LearningTermEnvelope = learningObject(raw)
  if (data.xnm === undefined || data.xqm === undefined) return fallback
  const importedYear: number = Number(data.xnm)
  const code: number = Number(data.xqm)
  const importedTerm: number = code === 3 ? 1 : (code === 12 ? 2 : (code === 16 ? 3 : 0))
  termCode(importedYear, importedTerm)
  fallback.year = importedYear
  fallback.term = importedTerm
  return fallback
}

function withLearningPreferences(book: ScheduleData, data: LearningTermEnvelope): ScheduleData {
  let next: ScheduleData = book
  if (data.firstWeekDate !== undefined && data.firstWeekDate !== 0) {
    let epoch: number = Number(data.firstWeekDate)
    if (epoch > 0 && epoch < 10000000000) epoch *= 1000
    if (!Number.isSafeInteger(epoch) || !validDate(todayISO(epoch))) throw new Error('开学日期异常')
    next = setTerm(next, todayISO(epoch), next.termWeeks)
  }
  const values: string[] | undefined = data.lessonTimeConfigArray
  if (values === undefined || values.length === 0) return next
  if (!Array.isArray(values) || values.length > next.starts.length) throw new Error('学习通作息数据无效')
  const starts: number[] = next.starts.slice()
  const ends: number[] = next.ends.slice()
  for (let n: number = 0; n < values.length; n++) {
    if (typeof values[n] !== 'string' || values[n].length > 128) throw new Error('学习通作息数据无效')
    const match: RegExpExecArray | null = /(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/.exec(values[n])
    if (!match) throw new Error('学习通作息数据无效')
    starts[n] = parseClock(match[1])
    ends[n] = parseClock(match[2])
  }
  return setPreferences(next, starts, ends, next.showWeekends, next.reminderLead)
}

/** Project only validated course records from a bounded authorized provider response. */
export function replaceFromProvider(current: ScheduleData, raw: string, year: number, term: number, source: string): ScheduleData {
  if (!['teaching', 'learning'].includes(source)) throw new Error('未知课表来源')
  const old: YearTerm = termOf(current)
  if (termCode(old.year, old.term) !== termCode(year, term)) throw new Error('学期已切换，请重新同步')
  const emptied: ScheduleData = setTerm(current, current.termStart, current.termWeeks)
  emptied.courses = []
  emptied.changes = []
  const remote: ScheduleData = previewAcademicImport(emptied, raw, year, term).data
  if (remote.courses.length === 0) throw new Error('未读到有效课表，原课表未修改')
  if (source === 'teaching' && remote.termStart !== current.termStart) throw new Error('学期不一致，原课表未修改')
  const held: ScheduleData = setTerm(current, current.termStart, current.termWeeks)
  // User-authored rows are independent from provider data, as the Android settings model.
  held.courses = held.courses.filter((c: Course) => c.source === 'manual')
  held.changes = held.changes.filter((change: ScheduleChange) => held.courses.some((c: Course) => c.id === change.courseId))
  let output: ScheduleData = source === 'learning' ? withLearningPreferences(held, learningObject(raw)) :
    setTerm(held, held.termStart, held.termWeeks)
  for (const original of remote.courses) {
    const c: Course = copyCourse(original)
    c.id = 0
    c.source = source
    c.hidden = current.courses.some((row: Course) => row.source !== 'manual' && row.hidden &&
      row.name === c.name && row.day === c.day && row.first === c.first && row.last === c.last &&
      row.teacher === c.teacher && row.className === c.className)
    const equal: boolean = output.courses.some((row: Course) => row.name === c.name && row.day === c.day &&
      row.first === c.first && row.last === c.last && row.teacher === c.teacher &&
      row.place === c.place && row.weeks.join(',') === c.weeks.join(','))
    if (!equal) output = saveCourse(output, c, true)
  }
  return output
}

/** A provider logout must never delete user's local custom course rows. */
export function dropProviderRows(book: ScheduleData, source: string): ScheduleData {
  if (!['all', 'teaching', 'learning'].includes(source)) throw new Error('未知课表来源')
  const result: ScheduleData = setTerm(book, book.termStart, book.termWeeks)
  result.courses = result.courses.filter((c: Course) => c.source === 'manual' || (source !== 'all' && c.source !== source))
  result.changes = result.changes.filter((change: ScheduleChange) =>
    result.courses.some((course: Course) => course.id === change.courseId))
  return result
}
