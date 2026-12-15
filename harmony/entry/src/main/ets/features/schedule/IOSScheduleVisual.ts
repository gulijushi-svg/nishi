// Visual math for the pinned SwiftUI ScheduleRoot / WeekGrid / Agenda / Month.
import { Course, DayPlan, ScheduleData } from './ScheduleModel'

export const IOS_SCHEDULE_MODES: string[] = ['周课表', '日程', '月历']
export const IOS_MODE_LABELS: string[] = ['周表', '日程', '月历']
const HUES: number[] = [0, 25, 50, 85, 130, 165, 195, 225, 265, 300, 330, 355]

export class IOSCoursePaint {
  index: number = 0
  box: string = ''
  title: string = ''
  body: string = ''
  dot: string = ''
  border: string = ''
}

function hex(v: number): string {
  return Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')
}

function channel(offset: number, hue: number, saturation: number, brightness: number): string {
  const n: number = (offset + hue / 60) % 6
  return hex(brightness - brightness * saturation * Math.max(0, Math.min(n, 4 - n, 1)))
}

function hsv(h: number, s: number, v: number): string {
  return '#' + channel(5, h, s, v) + channel(3, h, s, v) + channel(1, h, s, v)
}

export function iosCoursePalette(index: number, dark: boolean): IOSCoursePaint {
  const color: IOSCoursePaint = new IOSCoursePaint()
  color.index = ((index % HUES.length) + HUES.length) % HUES.length
  const h: number = HUES[color.index]
  color.box = dark ? hsv(h, 0.36, 0.24) : hsv(h, 0.22, 0.96)
  color.title = dark ? hsv(h, 0.40, 0.94) : hsv(h, 0.68, 0.34)
  color.body = dark ? hsv(h, 0.28, 0.82) : hsv(h, 0.56, 0.40)
  color.dot = dark ? hsv(h, 0.68, 0.72) : hsv(h, 0.65, 0.52)
  color.border = '#4D' + color.dot.slice(1)
  return color
}

export function iosPaletteMap(courses: Course[], dark: boolean): Map<string, IOSCoursePaint> {
  const known: Map<string, Set<number>> = new Map<string, Set<number>>()
  for (const c of courses) {
    if (c.hidden) continue
    const weeks: Set<number> = known.get(c.name) ?? new Set<number>()
    c.weeks.forEach((week: number) => { weeks.add(week) })
    known.set(c.name, weeks)
  }
  const names: string[] = Array.from(known.keys()).sort()
  const allocations: Map<string, number> = new Map<string, number>()
  const output: Map<string, IOSCoursePaint> = new Map<string, IOSCoursePaint>()
  names.forEach((name: string, position: number) => {
    const chosen: Set<number> = new Set<number>()
    const mine: Set<number> = known.get(name) ?? new Set<number>()
    allocations.forEach((index: number, other: string) => {
      const theirs: Set<number> = known.get(other) ?? new Set<number>()
      if (Array.from(mine).some((wk: number) => theirs.has(wk))) chosen.add(index)
    })
    let index: number = 0
    while (chosen.has(index)) index++
    if (index >= HUES.length) index = position % HUES.length
    allocations.set(name, index)
    output.set(name, iosCoursePalette(index, dark))
  })
  return output
}

export class IOSTimetableMetrics {
  weekRail: number = 38
  row: number = 58
  editingRow: number = 64
  weekDate: number = 22
  weekDateWidth: number = 22
  weekDateFont: number = 11
  monthDate: number = 30
  monthDateWidth: number = 30
  monthFont: number = 15
  dayHeader: number = 50
  segment: number = 32
  toolbarInset: number = 20
  compactToolbar: boolean = false
}

export function iosScheduleMetrics(width: number, fontScale: number): IOSTimetableMetrics {
  const v: IOSTimetableMetrics = new IOSTimetableMetrics()
  const s: number = Number.isFinite(fontScale) ? Math.max(1, Math.min(3, fontScale)) : 1
  v.weekRail = Math.ceil(38 + (s - 1) * 18)
  v.row = Math.ceil(58 * s)
  v.editingRow = Math.ceil(64 * s)
  v.monthDate = Math.ceil(30 + (s - 1) * 13)
  const screen: number = Number.isFinite(width) ? Math.max(240, width) : 420
  const weekColumn: number = Math.floor((screen - 32 - v.weekRail) / 7)
  v.weekDate = Math.ceil(22 + (s - 1) * 11)
  v.weekDateWidth = Math.min(weekColumn, v.weekDate)
  v.weekDateFont = Math.min(11, Math.max(7, (v.weekDateWidth - 2) / (1.18 * s)))
  v.monthDateWidth = Math.max(20, Math.min(v.monthDate, Math.floor((screen - 84) / 7)))
  v.monthFont = Math.min(15, Math.max(9, (v.monthDateWidth - 2) / (1.18 * s)))
  v.dayHeader = Math.ceil(50 + (s - 1) * 24)
  v.segment = Math.ceil(32 + (s - 1) * 17)
  v.toolbarInset = width < 360 ? 12 : 20
  v.compactToolbar = width < 365 || s > 1.24
  return v
}

export function visualMD(iso: string): string {
  return Number(iso.slice(5, 7)).toString() + '/' + Number(iso.slice(8)).toString()
}

export function weekCaption(plan: DayPlan[], showWeekends: boolean): string {
  if (plan.length !== 7) return ''
  return visualMD(plan[0].date) + ' – ' + visualMD(plan[showWeekends ? 6 : 4].date)
}

export function displayWeekFilename(week: number): string {
  return '第 ' + week.toString() + ' 周课表'
}

export function currentMinutes(now: number): number {
  const ms: number = ((now + 8 * 3600000) % 86400000 + 86400000) % 86400000
  return Math.floor(ms / 60000)
}

export function indicatorOffset(book: ScheduleData, minute: number, row: number): number {
  const starts: number[] = book.starts
  const ends: number[] = book.ends
  if (!starts.length || starts.length !== ends.length || !Number.isFinite(row) || row <= 0 ||
    minute < starts[0] || minute > ends[ends.length - 1]) return -1
  for (let i: number = 0; i < starts.length; i++) {
    if (minute <= starts[i]) return i * row
    if (minute <= ends[i]) return (i + (minute - starts[i]) / Math.max(1, ends[i] - starts[i])) * row
  }
  return -1
}

export function visibleCourse(c: Course, query: string): boolean {
  const target: string = query.trim().toLowerCase()
  return target === '' || [c.name, c.teacher, c.place].some((field: string) => field.toLowerCase().includes(target))
}

export function selectedArrangeWeek(week: number, from: number, through: number, parity: number): boolean {
  return week >= from && week <= through && (parity === 0 || week % 2 === (parity === 1 ? 1 : 0))
}

export function iosDayRowKey(day: DayPlan): string {
  return day.date
}

export function iosDayRowFingerprint(day: DayPlan): string {
  return JSON.stringify(day.courses.map((c: Course) =>
    [c.id.toString(), c.name, c.first.toString(), c.last.toString(), c.place, c.teacher, c.source, c.className]))
}
