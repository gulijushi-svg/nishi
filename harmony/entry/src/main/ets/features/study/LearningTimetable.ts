import type { XuexitongFullSchedule, XuexitongBlock, XuexitongPeriodTime } from './XuexitongClient'

const CHINA_OFFSET: number = 8 * 3600000
const DAY_MS: number = 86400000
const MAX_PERIOD: number = 13
const MAX_WEEK: number = 30

function cleanField(value: string, maxLen: number): string {
  if (typeof value !== 'string') return ''
  return value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, maxLen)
}

function validWeeks(weeks: number[]): number[] {
  if (!Array.isArray(weeks)) return []
  const seen: Set<number> = new Set<number>()
  for (const w of weeks) {
    if (Number.isInteger(w) && w >= 1 && w <= MAX_WEEK) seen.add(w)
  }
  return Array.from(seen).sort((a: number, b: number): number => a - b)
}

class LearningRow {
  courseName: string
  teacher: string
  className: string
  classroomName: string
  xqj: number
  classSessions: string
  classWeek: string

  constructor(block: XuexitongBlock, group: string, weeks: number[], startPeriod: number, endPeriod: number) {
    this.courseName = cleanField(block.name, 64)
    this.teacher = cleanField(block.teacher, 40)
    this.className = cleanField(group, 64)
    this.classroomName = cleanField(block.place, 64)
    this.xqj = block.dayOfWeek
    this.classSessions = startPeriod.toString() + '-' + endPeriod.toString()
    this.classWeek = weeks.join(',')
  }
}

function clock(hour: number, minute: number): string {
  return hour.toString().padStart(2, '0') + ':' + minute.toString().padStart(2, '0')
}

function sanitizeYear(raw: string, fallback: number): number {
  const safeFallback: number = Number.isInteger(fallback) && fallback >= 2000 && fallback <= 2099 ? fallback : 2026
  if (typeof raw !== 'string') return safeFallback
  const match: RegExpExecArray | null = /[0-9]{4}/.exec(raw)
  if (!match) return safeFallback
  const parsed: number = Number(match[0])
  return Number.isInteger(parsed) && parsed >= 2000 && parsed <= 2099 ? parsed : safeFallback
}

function mapSemesterCode(value: number): number {
  if (value === 1) return 3
  if (value === 2 || value === 12) return 12
  if (value === 3 || value === 16) return 16
  return 0
}

function sanitizeSemester(raw: string, fallback: number): number {
  const fallbackCode: number = mapSemesterCode(fallback) || 3
  if (typeof raw !== 'string') return fallbackCode
  const match: RegExpExecArray | null = /[0-9]+/.exec(raw)
  if (!match) return fallbackCode
  const mapped: number = mapSemesterCode(Number(match[0]))
  return mapped > 0 ? mapped : fallbackCode
}

function sanitizeMaxWeek(raw: number): number {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 1) return 0
  return Math.min(raw, MAX_WEEK)
}

function sanitizeFirstWeekDate(raw: number, maxWeek: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return 0
  let millis: number = Math.trunc(raw)
  if (millis > 0 && millis < 10000000000) millis *= 1000
  if (!Number.isSafeInteger(millis)) return 0
  const day: number = Math.floor((millis + CHINA_OFFSET) / DAY_MS)
  const minDay: number = Date.UTC(2000, 0, 1) / DAY_MS
  const maxEndDay: number = Date.UTC(2100, 0, 1) / DAY_MS
  const spanWeeks: number = maxWeek > 0 ? maxWeek : MAX_WEEK
  if (day < minDay || day + spanWeeks * 7 - 1 >= maxEndDay) return 0
  return millis
}

function buildLessonTimes(sectionTimes: XuexitongPeriodTime[]): string[] {
  if (!Array.isArray(sectionTimes) || sectionTimes.length === 0) return []
  const byPeriod: Map<number, string> = new Map<number, string>()
  let highest: number = 0
  for (const item of sectionTimes) {
    if (!item || !Number.isInteger(item.period) || item.period < 1 || item.period > MAX_PERIOD) continue
    if (!Number.isInteger(item.startHour) || item.startHour < 0 || item.startHour > 23) continue
    if (!Number.isInteger(item.startMinute) || item.startMinute < 0 || item.startMinute > 59) continue
    if (!Number.isInteger(item.endHour) || item.endHour < 0 || item.endHour > 23) continue
    if (!Number.isInteger(item.endMinute) || item.endMinute < 0 || item.endMinute > 59) continue
    const startMin: number = item.startHour * 60 + item.startMinute
    const endMin: number = item.endHour * 60 + item.endMinute
    if (endMin <= startMin) continue
    byPeriod.set(item.period, clock(item.startHour, item.startMinute) + '-' + clock(item.endHour, item.endMinute))
    if (item.period > highest) highest = item.period
  }
  const out: string[] = []
  for (let period: number = 1; period <= highest; period++) {
    out.push(byPeriod.get(period) ?? '')
  }
  return out
}

/** Feed the same validated timetable importer as the other provider. */
export class LearningTimetable {
  xnm: number
  xqm: number
  firstWeekDate: number
  maxWeek: number
  lessonTimeConfigArray: string[] = []
  kbList: LearningRow[] = []

  constructor(schedule: XuexitongFullSchedule, fallbackYear: number, fallbackSemester: number = 1) {
    const rows: LearningRow[] = []
    if (Array.isArray(schedule.blocks)) {
      for (const block of schedule.blocks) {
        if (!block) continue
        const name: string = cleanField(block.name, 64)
        const weeks: number[] = validWeeks(block.weeks)
        if (!name || weeks.length === 0) continue
        if (!Number.isInteger(block.dayOfWeek) || block.dayOfWeek < 1 || block.dayOfWeek > 7) continue
        if (!Number.isInteger(block.startPeriod) || block.startPeriod < 1 || block.startPeriod > MAX_PERIOD) continue
        const endPeriod: number = Number.isInteger(block.endPeriod) ?
          Math.min(MAX_PERIOD, Math.max(block.startPeriod, block.endPeriod)) : block.startPeriod
        rows.push(new LearningRow(block, schedule.className, weeks, block.startPeriod, endPeriod))
      }
    }
    if (rows.length === 0) throw new Error('XUEXITONG_EMPTY')
    this.xnm = sanitizeYear(schedule.schoolYear, fallbackYear)
    this.xqm = sanitizeSemester(schedule.semester, fallbackSemester)
    this.maxWeek = sanitizeMaxWeek(schedule.maxWeek)
    this.firstWeekDate = sanitizeFirstWeekDate(schedule.firstWeekDate, this.maxWeek)
    this.lessonTimeConfigArray = buildLessonTimes(schedule.sectionTimes)
    this.kbList = rows
  }
}
