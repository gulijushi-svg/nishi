import { Course, ScheduleData, periodEnd, periodStart, teachingWeek,
  todayISO, weeklyPlan } from '../../features/schedule/ScheduleModel'
import { termOf } from '../../features/schedule/ScheduleParity'

export class IOSHomeCourse {
  course: Course = new Course()
  start: string = ''
  end: string = ''
  minutes: number = 0
  progress: number = 0
  active: boolean = false
  tint: number = 0
}

export class IOSHomeDay {
  term: string = ''
  today: IOSHomeCourse[] = []
  focus?: IOSHomeCourse
  tomorrow?: IOSHomeCourse
}

/** NishiTheme paletteMap: reserve distinct hues only for course weeks that overlap. */
export function iosCourseHues(courses: Course[]): Map<string, number> {
  const weeks: Map<string, number> = new Map<string, number>()
  for (const row of courses) {
    if (row.hidden) continue
    let mask: number = weeks.get(row.name) ?? 0
    for (const week of row.weeks) if (week > 0 && week <= 30) mask |= 1 << (week - 1)
    weeks.set(row.name, mask)
  }
  const names: string[] = Array.from(weeks.keys()).sort()
  const assignment: Map<string, number> = new Map<string, number>()
  const occupancy: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  for (let index = 0; index < names.length; index++) {
    const name: string = names[index]
    const active: number = weeks.get(name) ?? 0
    let hue = occupancy.findIndex((value: number): boolean => (value & active) === 0)
    if (hue < 0) hue = index % occupancy.length
    assignment.set(name, hue)
    occupancy[hue] |= active
  }
  return assignment
}

function rowsOn(book: ScheduleData, date: string, week: number): Course[] {
  if (week === 0) return []
  const plan = weeklyPlan(book, week, date)
  for (const day of plan) if (day.date === date) return day.courses
  return []
}

function homeRow(book: ScheduleData, row: Course, colors: Map<string, number>): IOSHomeCourse {
  const result = new IOSHomeCourse()
  result.course = row
  result.start = periodStart(row.first, book)
  result.end = periodEnd(row.last, book)
  result.tint = colors.get(row.name) ?? 0
  return result
}

/** Same day-only focus and tomorrow-only fallback as the SwiftUI HomeView. */
export function makeIOSHome(book: ScheduleData, now: number): IOSHomeDay {
  const view = new IOSHomeDay()
  const today = todayISO(now)
  const tomorrow = todayISO(now + 86400000)
  const week = teachingWeek(book, today)
  const term = termOf(book)
  const phase = week > 0 ? '第 ' + week.toString() + ' 周' :
    (today < book.termStart ? '尚未开学' : '学期已结束')
  view.term = term.year + '-' + (term.year + 1) + '学年 第' + term.term + '学期 · ' + phase
  const colors = iosCourseHues(book.courses)
  const minute = Math.floor((now + 28800000) / 60000) % 1440
  const todayRows = rowsOn(book, today, week)
  for (const row of todayRows) {
    const result = homeRow(book, row, colors)
    view.today.push(result)
    if (view.focus !== undefined) continue
    const start = book.starts[row.first - 1]
    const end = book.ends[row.last - 1]
    if (!Number.isFinite(start) || !Number.isFinite(end) || minute >= end) continue
    result.active = minute >= start
    result.minutes = result.active ? Math.max(1, end - minute) : start - minute
    if (result.active) result.progress = Math.min(1, Math.max(0, (minute - start) / Math.max(1, end - start)))
    view.focus = result
  }
  const next = rowsOn(book, tomorrow, teachingWeek(book, tomorrow))
  if (next.length > 0) view.tomorrow = homeRow(book, next[0], colors)
  return view
}

export function iosDormLabel(raw: string): string {
  const name = raw.trim()
  const parts = name.split(/[_·•]/).map((value: string): string => value.trim())
    .filter((value: string): boolean => value.length > 0)
  if (parts.length <= 1) return name.length > 2 && name.endsWith('房间') ? name.slice(0, -2) + '室' : name
  const retained: string[] = []
  parts.forEach((value: string, index: number): void => {
    if ((index === 0 && value.endsWith('校区')) || (parts.length >= 3 && /^\d+层$/.test(value))) return
    retained.push(value.length > 2 && value.endsWith('房间') ? value.slice(0, -2) : value)
  })
  return (retained.length === 0 ? parts : retained).join(' · ')
}

export function iosShortDeadline(ms: number): string {
  const d = new Date(ms + 28800000)
  const h = d.getUTCHours()
  const m = d.getUTCMinutes()
  return (d.getUTCMonth() + 1) + '月' + d.getUTCDate() + '日 ' +
    (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m
}
