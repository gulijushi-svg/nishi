import { common } from '@kit.AbilityKit'
import { Course, ScheduleData, decodeSchedule, setTerm } from './ScheduleModel'
import { YearTerm, termOf } from './ScheduleParity'
import { activateTerm, dropProviderRows, freshTerm, providerTerm, replaceFromProvider, termCode } from './ScheduleTermModel'
import { LocalScheduleDisk, readSchedule, commitSchedule, requireCurrentSchedule, scheduleFiles } from './ScheduleStore'

let switching: boolean = false

async function archiveSchedule(context: common.Context, code: string, book: ScheduleData): Promise<void> {
  const disk: LocalScheduleDisk = new LocalScheduleDisk(context, 'nishi-term-' + code + '.json', book)
  // Discard the process-local storageScope, but retain the persisted teachingGeneration.
  const clean: ScheduleData = decodeSchedule(JSON.stringify(book))
  await disk.replace(JSON.stringify(clean))
}

export interface TermCalendar {
  start: string
  weeks: number
}

// Only an explicit Save in Term Settings may create an empty local term.
// Browsing the schedule picker still requests sync for an uncached term.
export async function selectScheduleTerm(context: common.Context, current: ScheduleData,
  year: number, term: number, calendar?: TermCalendar): Promise<ScheduleData> {
  if (switching) throw new Error('请等待学期切换完成')
  requireCurrentSchedule(current)
  const previous: YearTerm = termOf(current)
  const oldCode: string = termCode(previous.year, previous.term)
  const nextCode: string = termCode(year, term)
  if (oldCode === nextCode && !calendar) return current
  switching = true
  try {
    const diskBook: ScheduleData = await readSchedule(context)
    if (diskBook.cleanupSource !== '') throw new Error('请先完成退出，再切换学期')
    if (diskBook.revision !== current.revision) throw new Error('课表已变动，请重新选择学期')
    if (oldCode === nextCode && calendar) {
      const adjusted: ScheduleData = setTerm(diskBook, calendar.start, calendar.weeks)
      // Legacy snapshots inferred identity from the first day. Pin it before changing that day.
      adjusted.academicYear = year
      adjusted.semester = term
      return await commitSchedule(context, adjusted)
    }
    const archive: LocalScheduleDisk = new LocalScheduleDisk(context, 'nishi-term-' + nextCode + '.json', diskBook)
    const saved: string | undefined = await archive.read()
    if (saved === undefined && !calendar) throw new Error('TERM_NOT_CACHED')
    const base: ScheduleData = saved === undefined ? freshTerm(diskBook, year, term) :
      activateTerm(diskBook, decodeSchedule(saved), year, term)
    const next: ScheduleData = calendar ? setTerm(base, calendar.start, calendar.weeks) : base
    next.academicYear = year
    next.semester = term
    // Archive first; a failed active write leaves users in the same term.
    await archiveSchedule(context, oldCode, diskBook)
    return await commitSchedule(context, next)
  } finally {
    switching = false
  }
}

// Used only by original user-authorized 同步与数据/教务账户 journeys, never scheduled by this page.
export async function replaceAcademicSchedule(context: common.Context, rawBody: string, year: number, term: number,
  source: string, onlyIfActiveTerm: boolean = false): Promise<ScheduleData> {
  return replaceProviderSchedule(context, rawBody, year, term, source, onlyIfActiveTerm, false)
}

/** First verified native login. The caller stores the same generation in secure storage. */
export async function replaceFirstTeachingSchedule(context: common.Context, rawBody: string, year: number,
  term: number, expectedGeneration?: number): Promise<ScheduleData> {
  return replaceProviderSchedule(context, rawBody, year, term, 'teaching', false, true, expectedGeneration)
}

async function replaceProviderSchedule(context: common.Context, rawBody: string, year: number, term: number,
  source: string, onlyIfActiveTerm: boolean, firstTeaching: boolean, expectedGeneration?: number): Promise<ScheduleData> {
  if (switching) throw new Error('请等待当前课表操作完成')
  switching = true
  try {
    const current: ScheduleData = await readSchedule(context)
    if (current.cleanupSource !== '') throw new Error('请先完成退出，再同步课表')
    const generation = current.teachingGeneration + (firstTeaching ? 1 : 0)
    if (firstTeaching) {
      if (generation > 2147483647 || (expectedGeneration !== undefined && generation !== expectedGeneration)) {
        throw new Error('SESSION_CHANGED')
      }
      // Only the caller's verified no-classes sentinel may advance an empty term.
      // Leave the current semester, learning timetable and manual adjustments intact.
      if (rawBody === '') {
        termCode(year, term)
        if (current.courses.some((course: Course) => course.source === 'teaching')) throw new Error('SCHEDULE_EMPTY')
        const unchanged = setTerm(current, current.termStart, current.termWeeks)
        unchanged.teachingGeneration = generation
        return await commitSchedule(context, unchanged)
      }
      if (!rawBody.trim().startsWith('{')) throw new Error('SCHEDULE_INVALID')
    }
    const old: YearTerm = termOf(current)
    const oldCode: string = termCode(old.year, old.term)
    const chosen: YearTerm = providerTerm(rawBody, year, term, source)
    const target: string = termCode(chosen.year, chosen.term)
    if (onlyIfActiveTerm && oldCode !== target) throw new Error('TERM_CHANGED')
    // Never inherit an anonymous course's hidden flag. All preparation uses detached
    // copies. The old generation must remain readable if either disk write fails.
    let base: ScheduleData = current
    if (oldCode !== target) {
      const archive = new LocalScheduleDisk(context, 'nishi-term-' + target + '.json', current)
      const saved = await archive.read()
      if (saved === undefined) {
        base = freshTerm(current, chosen.year, chosen.term)
      } else {
        const cached = decodeSchedule(saved)
        base = activateTerm(current, firstTeaching ? dropProviderRows(cached, 'all') : cached, chosen.year, chosen.term)
      }
    } else if (firstTeaching) {
      base = dropProviderRows(current, 'all')
    }
    const next = replaceFromProvider(base, rawBody, chosen.year, chosen.term, source)
    next.teachingGeneration = generation
    if (oldCode !== target) await archiveSchedule(context, oldCode, current)
    return await commitSchedule(context, next)
  } finally {
    switching = false
  }
}

/**
 * Logout changes local identity only after this completes. First strip active
 * data and persist the cleanup flag in the same atomic commit. If a later
 * archive write fails or the process dies, term switching and sync stay
 * blocked across restarts. Retrying again safely continues the same scope.
 */
export async function clearProviderSchedule(context: common.Context, source: string = 'all'): Promise<void> {
  if (!['all', 'teaching', 'learning'].includes(source)) throw new Error('未知课表来源')
  if (switching) throw new Error('请等待当前课表操作完成')
  switching = true
  try {
    const current: ScheduleData = await readSchedule(context)
    const pending: string = current.cleanupSource
    const scope: string = pending === '' || pending === source ? source : 'all'
    let next: ScheduleData = dropProviderRows(current, scope)
    next.cleanupSource = scope
    next = await commitSchedule(context, next)
    const files: string[] = await scheduleFiles(context, current)
    for (const file of files) {
      if (!/^nishi-term-20\d{2}-[123]\.json$/.test(file)) continue
      const disk: LocalScheduleDisk = new LocalScheduleDisk(context, file, current)
      const raw: string | undefined = await disk.read()
      if (raw === undefined) continue
      const restored: ScheduleData = decodeSchedule(raw)
      // Never relabel old anonymous teaching rows while saving a learning logout.
      const stale = restored.teachingGeneration !== current.teachingGeneration
      const sanitized = dropProviderRows(restored, stale && scope === 'learning' ? 'all' : scope)
      sanitized.teachingGeneration = current.teachingGeneration
      sanitized.cleanupSource = ''
      if (stale || sanitized.courses.length !== restored.courses.length || restored.cleanupSource !== '') {
        await disk.replace(JSON.stringify(sanitized))
      }
    }
    next.cleanupSource = ''
    await commitSchedule(context, next)
  } finally {
    switching = false
  }
}
