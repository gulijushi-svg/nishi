import { common } from '@kit.AbilityKit'
import { fileIo as fs } from '@kit.CoreFileKit'
import { ScheduleData, decodeSchedule } from './ScheduleModel'
import { YearTerm, termOf } from './ScheduleParity'
import { activateTerm, dropProviderRows, freshTerm, providerTerm, replaceFromProvider, termCode } from './ScheduleTermModel'
import { LocalScheduleDisk, readSchedule, commitSchedule } from './ScheduleStore'

let switching: boolean = false

export async function selectScheduleTerm(context: common.Context, current: ScheduleData,
  year: number, term: number): Promise<ScheduleData> {
  if (switching) throw new Error('请等待学期切换完成')
  const previous: YearTerm = termOf(current)
  const oldCode: string = termCode(previous.year, previous.term)
  const nextCode: string = termCode(year, term)
  if (oldCode === nextCode) return current
  switching = true
  try {
    const diskBook: ScheduleData = await readSchedule(context)
    if (diskBook.cleanupSource !== '') throw new Error('请先完成退出，再切换学期')
    if (diskBook.revision !== current.revision) throw new Error('课表已变动，请重新选择学期')
    const archive: LocalScheduleDisk = new LocalScheduleDisk(context, 'nishi-term-' + nextCode + '.json')
    const saved: string | undefined = await archive.read()
    if (saved === undefined) throw new Error('TERM_NOT_CACHED')
    const next: ScheduleData = activateTerm(diskBook, decodeSchedule(saved), year, term)
    // Archive first; a failed active write leaves users in the same term.
    await new LocalScheduleDisk(context, 'nishi-term-' + oldCode + '.json').replace(JSON.stringify(diskBook))
    return await commitSchedule(context, next)
  } finally {
    switching = false
  }
}

// Used only by original user-authorized 同步与数据/教务账户 journeys, never scheduled by this page.
export async function replaceAcademicSchedule(context: common.Context, rawBody: string, year: number, term: number,
  source: string, onlyIfActiveTerm: boolean = false): Promise<ScheduleData> {
  if (switching) throw new Error('请等待当前课表操作完成')
  switching = true
  try {
    const current: ScheduleData = await readSchedule(context)
    if (current.cleanupSource !== '') throw new Error('请先完成退出，再同步课表')
    const old: YearTerm = termOf(current)
    const oldCode: string = termCode(old.year, old.term)
    const chosen: YearTerm = providerTerm(rawBody, year, term, source)
    const target: string = termCode(chosen.year, chosen.term)
    if (onlyIfActiveTerm && oldCode !== target) throw new Error('TERM_CHANGED')
    if (oldCode === target) return await commitSchedule(context,
      replaceFromProvider(current, rawBody, chosen.year, chosen.term, source))
    const archive: LocalScheduleDisk = new LocalScheduleDisk(context, 'nishi-term-' + target + '.json')
    const saved: string | undefined = await archive.read()
    const base: ScheduleData = saved === undefined ? freshTerm(current, chosen.year, chosen.term) :
      activateTerm(current, decodeSchedule(saved), chosen.year, chosen.term)
    const next: ScheduleData = replaceFromProvider(base, rawBody, chosen.year, chosen.term, source)
    await new LocalScheduleDisk(context, 'nishi-term-' + oldCode + '.json').replace(JSON.stringify(current))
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
    const files: string[] = await fs.listFile(context.filesDir)
    for (const file of files) {
      if (!/^nishi-term-20\d{2}-[123]\.json$/.test(file)) continue
      const disk: LocalScheduleDisk = new LocalScheduleDisk(context, file)
      const raw: string | undefined = await disk.read()
      if (raw === undefined) continue
      const restored: ScheduleData = decodeSchedule(raw)
      const sanitized: ScheduleData = dropProviderRows(restored, scope)
      sanitized.cleanupSource = ''
      if (sanitized.courses.length !== restored.courses.length || restored.cleanupSource !== '') {
        await disk.replace(JSON.stringify(sanitized))
      }
    }
    next.cleanupSource = ''
    await commitSchedule(context, next)
  } finally {
    switching = false
  }
}
