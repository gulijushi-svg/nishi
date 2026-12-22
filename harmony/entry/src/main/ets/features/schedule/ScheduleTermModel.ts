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
  cached.storageScope = current.storageScope
  const manual: Course[] = current.courses.filter((c: Course) => c.source === 'manual')
    .map((c: Course) => copyCourse(c))
  // Old web imports can remain on disk after login. Exclude them before counting slots
  // and remapping change IDs, while retaining the independent learning provider.
  const sameTeaching = cached.teachingGeneration === current.teachingGeneration
  const remote: Course[] = cached.courses.filter((c: Course) =>
    c.source === 'learning' || (sameTeaching && c.source === 'teaching'))
  cached.teachingGeneration = current.teachingGeneration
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
  maxWeek?: number | string
  lessonTimeConfigArray?: string[]
  kbList?: Object[]
  kbxx?: Object[]
  tmp_list?: Object[]
  xsxx?: Object
  data?: Object | string
}

class LearningCoursesPayload {
  kbList?: Object[]
  kbxx?: Object[]
  tmp_list?: Object[]
  xsxx?: Object
  data?: Object | string
}

class PeriodOverride {
  index: number = 0
  start: number = 0
  end: number = 0
}

function learningObject(raw: string): LearningTermEnvelope {
  if (raw.length > 524288) throw new Error('课表数据过长')
  const data: LearningTermEnvelope = JSON.parse(raw) as LearningTermEnvelope
  if (!data || typeof data !== 'object') throw new Error('无效的学习通课表')
  return data
}

function courseOnlyJson(data: LearningTermEnvelope): string {
  const payload: LearningCoursesPayload = new LearningCoursesPayload()
  if (data.kbList !== undefined) payload.kbList = data.kbList
  if (data.kbxx !== undefined) payload.kbxx = data.kbxx
  if (data.tmp_list !== undefined) payload.tmp_list = data.tmp_list
  if (data.xsxx !== undefined) payload.xsxx = data.xsxx
  if (data.data !== undefined) payload.data = data.data
  return JSON.stringify(payload)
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
  if (Number.isInteger(importedYear) && importedYear >= 2000 && importedYear <= 2099 &&
    (importedTerm === 1 || importedTerm === 2 || importedTerm === 3)) {
    fallback.year = importedYear
    fallback.term = importedTerm
  }
  return fallback
}

function withLearningPreferences(book: ScheduleData, data: LearningTermEnvelope): ScheduleData {
  let next: ScheduleData = book
  const maxWeek: number = Number(data.maxWeek)
  if (Number.isSafeInteger(maxWeek) && maxWeek > 0) {
    try {
      next = setTerm(next, next.termStart, Math.min(maxWeek, 30))
    } catch {
      // Anomalous maxWeek must not discard valid timetable courses.
    }
  }
  if (data.firstWeekDate !== undefined && data.firstWeekDate !== 0) {
    let epoch: number = Number(data.firstWeekDate)
    if (epoch > 0 && epoch < 10000000000) epoch *= 1000
    if (Number.isSafeInteger(epoch)) {
      const startIso: string = todayISO(epoch)
      if (validDate(startIso)) {
        try {
          next = setTerm(next, startIso, next.termWeeks)
        } catch {
          // Anomalous firstWeekDate must not discard valid timetable courses.
        }
      }
    }
  }
  const values: string[] | undefined = data.lessonTimeConfigArray
  if (!Array.isArray(values) || values.length === 0) return next
  const overrides: PeriodOverride[] = []
  const limit: number = Math.min(values.length, next.starts.length)
  for (let n: number = 0; n < limit; n++) {
    const raw: string = values[n]
    if (typeof raw !== 'string' || raw.trim().length === 0 || raw.length > 128) continue
    const match: RegExpExecArray | null = /(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/.exec(raw)
    if (!match) continue
    try {
      const startMin: number = parseClock(match[1])
      const endMin: number = parseClock(match[2])
      if (endMin <= startMin) continue
      const entry: PeriodOverride = new PeriodOverride()
      entry.index = n
      entry.start = startMin
      entry.end = endMin
      overrides.push(entry)
    } catch {
      // Skip malformed individual period entries; keep current schedule times for missing/invalid periods.
    }
  }
  if (overrides.length === 0) return next
  const starts: number[] = next.starts.slice()
  const ends: number[] = next.ends.slice()
  for (const entry of overrides) {
    starts[entry.index] = entry.start
    ends[entry.index] = entry.end
  }
  try {
    return setPreferences(next, starts, ends, next.showWeekends, next.reminderLead)
  } catch {
    let partial: ScheduleData = next
    for (const entry of overrides) {
      const candidateStarts: number[] = partial.starts.slice()
      const candidateEnds: number[] = partial.ends.slice()
      candidateStarts[entry.index] = entry.start
      candidateEnds[entry.index] = entry.end
      try {
        partial = setPreferences(partial, candidateStarts, candidateEnds, partial.showWeekends, partial.reminderLead)
      } catch {
        // Keep current period time when an individual server slot conflicts with adjacent kept periods.
      }
    }
    return partial
  }
}

/** Project only validated course records from a bounded authorized provider response. */
export function replaceFromProvider(current: ScheduleData, raw: string, year: number, term: number, source: string): ScheduleData {
  if (!['teaching', 'learning'].includes(source)) throw new Error('未知课表来源')
  const old: YearTerm = termOf(current)
  if (termCode(old.year, old.term) !== termCode(year, term)) throw new Error('学期已切换，请重新同步')
  const emptied: ScheduleData = setTerm(current, current.termStart, current.termWeeks)
  emptied.courses = []
  emptied.changes = []
  const learningData: LearningTermEnvelope | undefined = source === 'learning' ? learningObject(raw) : undefined
  const importBody: string = learningData !== undefined ? courseOnlyJson(learningData) : raw
  const remote: ScheduleData = previewAcademicImport(emptied, importBody, year, term).data
  if (remote.courses.length === 0) throw new Error('未读到有效课表，原课表未修改')
  if (source === 'teaching' && remote.termStart !== current.termStart) throw new Error('学期不一致，原课表未修改')
  const held: ScheduleData = setTerm(current, current.termStart, current.termWeeks)
  // User-authored rows are independent from provider data, as the Android settings model.
  held.courses = held.courses.filter((c: Course) => c.source === 'manual')
  held.changes = held.changes.filter((change: ScheduleChange) => held.courses.some((c: Course) => c.id === change.courseId))
  let output: ScheduleData = learningData !== undefined ? withLearningPreferences(held, learningData) :
    setTerm(held, held.termStart, held.termWeeks)
  for (const original of remote.courses) {
    const c: Course = copyCourse(original)
    c.id = 0
    c.source = source
    c.hidden = current.courses.some((row: Course) => row.source === source && row.hidden &&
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
