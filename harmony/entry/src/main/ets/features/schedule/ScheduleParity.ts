// Port of Android 1.3.2 AgendaLogic.kt, WeekBrowse.kt and Colors.kt.
// No native services: browser-free unit tests use this same presentation logic.
import {
  Course, ScheduleData, DayPlan, DAY_LABELS, dayOfWeek,
  periodStart, periodEnd, weekStartISO, weekDisplayStartISO, teachingDateFor, teachingWeek, weeklyPlan
} from './ScheduleModel'

export const MODES: string[] = ['日程', '月历', '周课表']
export const CN_MONTHS: string[] = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月']
export const CN_DAYS: string[] = ['一', '二', '三', '四', '五', '六', '日']
export const PERIODS: number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]
export const AGENDA_DAYS: number = 14
const HUES: number[] = [0, 25, 50, 85, 130, 165, 195, 225, 265, 300, 330, 355]
const LIGHT: number[] = [0.39, 0.32, 0.26, 0.25, 0.27, 0.26, 0.29, 0.40, 0.42, 0.36, 0.38, 0.39]
const DAY: number = 86400000
const MAX_DAYS: number = 1096

export function isoAfter(date: string, delta: number): string {
  const instant: number = Date.parse(date + 'T00:00:00Z')
  if (!Number.isFinite(instant)) return ''
  return new Date(instant + delta * DAY).toISOString().slice(0, 10)
}

export function validDate(date: string): boolean {
  return /^20\d\d-\d\d-\d\d$/.test(date) && isoAfter(date, 0) === date
}

export function longWeekday(date: string): string {
  return '星期' + CN_DAYS[dayOfWeek(date) - 1]
}

export function shortDate(date: string): string {
  return Number(date.slice(5, 7)).toString() + '月' + Number(date.slice(8)).toString() + '日'
}

export function weekDateRange(book: ScheduleData, week: number): string {
  const first: string = weekDisplayStartISO(book, week)
  return shortDate(first) + '—' + shortDate(isoAfter(first, 6))
}

export function alignWeekday(book: ScheduleData, week: number, focus: string): string {
  return teachingDateFor(book, week, dayOfWeek(focus))
}

export function timeChinese(value: string): string {
  if (!/^\d\d:\d\d$/.test(value)) return value
  const hour: number = Number(value.slice(0, 2))
  const prefix: string = hour < 6 ? '凌晨' : (hour < 12 ? '上午' : (hour < 18 ? '下午' : '晚上'))
  return prefix + ' ' + (hour % 12 || 12).toString() + value.slice(2)
}

export function lunarLabel(month: number, day: number, full: boolean): string {
  if (month < 1 || month > 12 || day < 1 || day > 30) return ''
  const names: string[] = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
  let label: string = ''
  if (day <= 10) label = '初' + names[day - 1]
  else if (day < 20) label = '十' + names[day - 11]
  else if (day === 20) label = '二十'
  else if (day < 30) label = '廿' + names[day - 21]
  else label = '三十'
  return full ? CN_MONTHS[month - 1] + label : (day === 1 ? CN_MONTHS[month - 1] : label)
}

export function borderLabel(book: ScheduleData, date: string, week: number): string {
  return date < book.termStart ? '本学期尚未开始' : (week === 0 ?
    '本学期已结束（共 ' + book.termWeeks.toString() + ' 周）' : '')
}

export function cleanCourseName(value: string): string {
  const clean: string = value.replace(/[（(【\[][^（）()【】\[\]]*[）)】\]]/g, '').trim()
  return clean || value.trim()
}

export function abbrWeekRoom(raw: string): string {
  const s: string = raw.replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/　/g, ' ')
    .replace(/\([^()]*\)/g, '').replace(/[\s\-—–]/g, '').replace(/第?(\d+)号?教学楼/g, '$1教')
    .replace(/楼(?=[A-Za-z0-9])/g, '').replace(/栋(?=[A-Za-z0-9])/g, '')
    .replace(/风雨球馆(\d+)楼/g, '球馆$1F').replace(/体育馆主馆/g, '体育馆')
    .replace(/实训室$/, '实训').replace(/^(运动场|室外田径场|田径场)/, '操场')
  return s.trim() || raw.trim()
}

export function classLabel(c: Course): string {
  return DAY_LABELS[c.day - 1] + ' ' + c.first.toString() + (c.last !== c.first ? '-' + c.last.toString() : '') + '节'
}

export function javaHash(name: string): number {
  let hash: number = 0
  for (let i: number = 0; i < name.length; i++) hash = (Math.imul(31, hash) + name.charCodeAt(i)) | 0
  return hash
}

export function courseColorIndex(name: string): number {
  return ((javaHash(name) % HUES.length) + HUES.length) % HUES.length
}

function channel(val: number): string {
  return Math.round(Math.max(0, Math.min(1, val)) * 255).toString(16).padStart(2, '0')
}

function hsl(hue: number, saturation: number, lightness: number): string {
  const amplitude: number = saturation * Math.min(lightness, 1 - lightness)
  return '#' + tone(0, hue, lightness, amplitude) + tone(8, hue, lightness, amplitude) + tone(4, hue, lightness, amplitude)
}

function tone(offset: number, hue: number, lightness: number, amplitude: number): string {
  const k: number = (offset + hue / 30) % 12
  return channel(lightness - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
}

export class CoursePaint {
  container: string = ''
  title: string = ''
  body: string = ''
  dot: string = ''
}

function paintAt(index: number): CoursePaint {
  const out: CoursePaint = new CoursePaint()
  const hue: number = HUES[index]
  out.container = hsl(hue, 0.68, 0.90)
  out.title = hsl(hue, 0.52, LIGHT[index] - 0.03)
  out.body = hsl(hue, 0.46, LIGHT[index])
  out.dot = hsl(hue, 0.52, 0.36)
  return out
}

export function paletteForAgenda(name: string): CoursePaint {
  return paintAt(courseColorIndex(name))
}

export function paletteForWeek(courses: Course[]): Map<string, CoursePaint> {
  const union: Map<string, Set<number>> = new Map<string, Set<number>>()
  for (const c of courses) {
    const prior: Set<number> = union.get(c.name) ?? new Set<number>()
    c.weeks.forEach((week: number) => { prior.add(week) })
    union.set(c.name, prior)
  }
  const names: string[] = Array.from(union.keys()).sort()
  const chosen: Map<string, number> = new Map<string, number>()
  const result: Map<string, CoursePaint> = new Map<string, CoursePaint>()
  for (let n: number = 0; n < names.length; n++) {
    const name: string = names[n]
    const weeks: Set<number> = union.get(name) ?? new Set<number>()
    const used: Set<number> = new Set<number>()
    chosen.forEach((value: number, other: string) => {
      const otherWeeks: Set<number> = union.get(other) ?? new Set<number>()
      weeks.forEach((week: number) => { if (otherWeeks.has(week)) used.add(value) })
    })
    let index: number = 0
    while (index < HUES.length && used.has(index)) index++
    if (index >= HUES.length) index = n % HUES.length
    chosen.set(name, index)
    result.set(name, paintAt(index))
  }
  return result
}

/** iOS AgendaListView window: 14 consecutive civil days starting at anchor; never fabricates week 1 on vacation. */
export function agendaDays(book: ScheduleData, anchor: string, span: number = AGENDA_DAYS, today: string = anchor): DayPlan[] {
  if (!validDate(anchor)) return []
  const count: number = Math.max(1, Math.min(MAX_DAYS, Math.trunc(span)))
  const days: DayPlan[] = []
  let week: number = -1
  let plan: DayPlan[] = []
  for (let i: number = 0; i < count; i++) {
    const date: string = isoAfter(anchor, i)
    const current: number = teachingWeek(book, date)
    const wd: number = dayOfWeek(date)
    const item: DayPlan = new DayPlan()
    item.date = date
    item.day = wd
    item.isToday = date === today
    if (current > 0) {
      if (current !== week) {
        plan = weeklyPlan(book, current, today)
        week = current
      }
      const source: DayPlan = plan[wd - 1]
      item.courses = source.courses.slice().sort(courseOrder)
      item.conflicts = source.conflicts.slice()
    }
    days.push(item)
  }
  return days
}

function courseOrder(a: Course, b: Course): number {
  return a.first - b.first || a.last - b.last || (a.name < b.name ? -1 : (a.name > b.name ? 1 : 0))
}

function identity(c: Course): string {
  return [c.name, c.teacher, c.place, c.day.toString(), c.first.toString()].join('\n')
}

export function matchingCourses(book: ScheduleData, query: string): Course[] {
  const used: Set<string> = new Set<string>()
  const hits: Course[] = []
  const keyword: string = query.trim().toLowerCase()
  for (const c of book.courses) {
    const key: string = identity(c)
    if (used.has(key) || ![c.name, c.teacher, c.place].some((value: string) => value.toLowerCase().includes(keyword))) continue
    used.add(key)
    hits.push(c)
    if (hits.length >= 50) break
  }
  return hits
}

export function searchDate(book: ScheduleData, course: Course, today: string): string {
  let prior: string = ''
  for (let week: number = 1; week <= book.termWeeks; week++) {
    const plan: DayPlan[] = weeklyPlan(book, week, today)
    const weekStart: string = weekStartISO(book, week)
    for (let offset: number = 0; offset < 7; offset++) {
      const date: string = isoAfter(weekStart, offset)
      const day: DayPlan = plan[dayOfWeek(date) - 1]
      if (day.courses.some((c: Course) => c.id === course.id)) {
        if (date >= today) return date
        if (!prior) prior = date
      }
    }
  }
  return prior
}

export class YearTerm {
  year: number = 2026
  term: number = 1
}

export function calendarTerm(date: string): YearTerm {
  const value: YearTerm = new YearTerm()
  value.year = Number(date.slice(0, 4))
  const month: number = Number(date.slice(5, 7))
  if (month < 9) {
    value.year--
    value.term = month >= 3 ? 2 : 1
  }
  return value
}

export function termOf(book: ScheduleData): YearTerm {
  const value: YearTerm = new YearTerm()
  const month: number = Number(book.termStart.slice(5, 7))
  value.year = book.academicYear || Number(book.termStart.slice(0, 4)) - (month >= 8 ? 0 : 1)
  value.term = book.semester || (month >= 8 ? 1 : (month >= 6 ? 3 : 2))
  return value
}

export function termLabel(term: YearTerm, shorter: boolean): string {
  return term.year.toString() + '-' + (shorter ? (term.year + 1).toString().slice(-2) : (term.year + 1).toString() + '学年') +
    ' 第' + term.term.toString() + '学期'
}

export function termChoices(term: YearTerm): YearTerm[] {
  const out: YearTerm[] = []
  for (let year: number = Math.max(2000, term.year - 1); year <= Math.min(2099, term.year + 1); year++) {
    for (let n: number = 1; n <= 2; n++) {
      const v: YearTerm = new YearTerm()
      v.year = year
      v.term = n
      out.push(v)
    }
  }
  return out
}

export class ArrangeSlot {
  day: number = 1
  first: number = 1
  last: number = 2
}

export class ArrangeDraft {
  name: string = ''
  place: string = ''
  teacher: string = ''
  slots: ArrangeSlot[] = []
  active: number = 0
  from: number = 1
  through: number = 18
  parity: number = 0
  anchor: number = 0
}

export function slot(day: number, first: number, last: number): ArrangeSlot {
  const out: ArrangeSlot = new ArrangeSlot()
  out.day = day
  out.first = first
  out.last = last
  return out
}

export function copyArrange(source: ArrangeDraft): ArrangeDraft {
  const out: ArrangeDraft = new ArrangeDraft()
  out.name = source.name
  out.place = source.place
  out.teacher = source.teacher
  out.slots = source.slots.map((s: ArrangeSlot) => slot(s.day, s.first, s.last))
  out.active = source.active
  out.from = source.from
  out.through = source.through
  out.parity = source.parity
  out.anchor = source.anchor
  return out
}

export function choiceWeeks(draft: ArrangeDraft): number[] {
  const weeks: number[] = []
  for (let w: number = draft.from; w <= draft.through; w++) {
    if (draft.parity === 0 || w % 2 === (draft.parity === 1 ? 1 : 0)) weeks.push(w)
  }
  return weeks
}

function dayOrder(preferred: number): number[] {
  return Array.from(new Set<number>([preferred, 1, 3, 5, 2, 4, 6, 7]))
}

function overlaps(a: ArrangeSlot, day: number, first: number, last: number): boolean {
  return a.day === day && a.first <= last && first <= a.last
}

export function firstArrangeSlot(book: ScheduleData, preferred: number): ArrangeSlot {
  for (const day of dayOrder(preferred)) {
    for (let n: number = 1; n <= 11; n += 2) {
      const s: ArrangeSlot = slot(day, n, n + 1)
      if (!book.courses.some((c: Course) => overlaps(s, c.day, c.first, c.last))) return s
    }
  }
  return slot(preferred, 1, 2)
}

export function draftConflicts(book: ScheduleData, draft: ArrangeDraft, index: number): string[] {
  const result: Set<string> = new Set<string>()
  const current: ArrangeSlot | undefined = draft.slots[index]
  if (!current) return []
  for (const week of choiceWeeks(draft)) {
    const day: DayPlan = weeklyPlan(book, week, book.termStart)[current.day - 1]
    day.courses.forEach((c: Course) => {
      if (c.name !== draft.name.trim() && overlaps(current, c.day, c.first, c.last)) result.add(c.name)
    })
  }
  return Array.from(result)
}

export function arrangeFree(book: ScheduleData, draft: ArrangeDraft, preferred: number, length: number, skip: number): ArrangeSlot {
  const busy: boolean[][] = []
  for (let day: number = 0; day <= 7; day++) busy.push(new Array<boolean>(13).fill(false))
  for (const week of choiceWeeks(draft)) {
    for (const day of weeklyPlan(book, week, book.termStart)) {
      for (const c of day.courses) {
        if (c.name === draft.name.trim()) continue
        for (let n: number = c.first; n <= Math.min(12, c.last); n++) busy[c.day][n] = true
      }
    }
  }
  draft.slots.forEach((s: ArrangeSlot, index: number) => {
    if (index === skip) return
    for (let n: number = s.first; n <= Math.min(12, s.last); n++) busy[s.day][n] = true
  })
  for (const day of dayOrder(preferred)) {
    for (let n: number = 1; n <= 12 - length + 1; n++) {
      if (!busy[day].slice(n, n + length).includes(true)) return slot(day, n, n + length - 1)
    }
  }
  return slot(preferred, 1, length)
}

export function buildCourses(draft: ArrangeDraft): Course[] {
  return draft.slots.map((s: ArrangeSlot) => {
    const course: Course = new Course()
    course.name = draft.name.trim()
    course.place = draft.place.trim()
    course.teacher = draft.teacher.trim()
    course.day = s.day
    course.first = s.first
    course.last = s.last
    course.weeks = choiceWeeks(draft)
    return course
  })
}

export function arrangeSpan(book: ScheduleData, current: ArrangeSlot): string {
  return DAY_LABELS[current.day - 1] + ' · 第 ' + current.first.toString() + '-' + current.last.toString() +
    ' 节 (' + periodStart(current.first, book) + '-' + periodEnd(current.last, book) + ')'
}

export function arrangementDrag(base: ArrangeSlot, day: number, n: number, pickDay: number, pickPeriod: number,
                                mode: string, maxDays: number): ArrangeSlot {
  const bound: (value: number, lo: number, hi: number) => number =
    (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi))
  const target: number = bound(n, 1, 12)
  const distance: number = target - pickPeriod
  if (mode === 'new') return slot(pickDay, Math.min(target, pickPeriod), Math.max(target, pickPeriod))
  if (mode === 'top') return slot(base.day, bound(base.first + distance, 1, base.last), base.last)
  if (mode === 'bottom') return slot(base.day, base.first, bound(base.last + distance, base.first, 12))
  const size: number = base.last - base.first
  const start: number = bound(base.first + distance, 1, 12 - size)
  return slot(bound(base.day + day - pickDay, 1, maxDays), start, start + size)
}

export class NoticeSlot {
  course: string = ''
  date: string = ''
  start: number = 0
  end: number = 0
  place: string = ''
}

export function decodeNoticeSlot(text: string, book: ScheduleData): NoticeSlot | undefined {
  if (!text || text.length > 240000) return undefined
  try {
    const raw: NoticeSlot = JSON.parse(text) as NoticeSlot
    if (typeof raw.course !== 'string' || !raw.course.trim() || raw.course.length > 64 ||
      typeof raw.place !== 'string' || raw.place.length > 64 || !validDate(raw.date) ||
      teachingWeek(book, raw.date) === 0 || !Number.isInteger(raw.start) || !Number.isInteger(raw.end) ||
      raw.start < 1 || raw.end < raw.start || raw.end > 12) return undefined
    const out: NoticeSlot = new NoticeSlot()
    out.course = raw.course.trim()
    out.place = raw.place.trim()
    out.date = raw.date
    out.start = raw.start
    out.end = raw.end
    return out
  } catch {
    return undefined
  }
}
