import {
  Course, DAY_LABELS, ScheduleData, browseWeek, dayOfWeek, periodEnd, periodLabel, periodStart, teachingWeek,
  todayISO, weeklyPlan
} from '../features/schedule/ScheduleModel'

/** Behavior reproduced from Android HomeSummary.kt and AgendaLogic.kt at 41eb0368. */
export class HomeLesson {
  date: string = ''
  name: string = ''
  detail: string = ''
}

export class HomeDay {
  title: string = '暂未添加课表'
  date: string = todayISO()
  week: number = 0
  current: HomeLesson | undefined = undefined
  next: HomeLesson | undefined = undefined
}

export function greeting(now: number): string {
  const hour = new Date(now + 8 * 3600000).getUTCHours()
  if (hour >= 5 && hour < 11) return '早上好'
  if (hour >= 11 && hour < 14) return '中午好'
  if (hour >= 14 && hour < 18) return '下午好'
  return '晚上好'
}

function chineseDate(date: string): string {
  return Number(date.slice(5, 7)).toString() + '月' + Number(date.slice(8, 10)).toString() + '日'
}

export function homeDate(date: string, week: number): string {
  const label = chineseDate(date) + ' · ' + DAY_LABELS[dayOfWeek(date) - 1]
  return week > 0 ? label + ' · 第 ' + week.toString() + ' 周' : label
}

export function homeDayTitle(count: number, hasTimetable: boolean, syncing: boolean): string {
  if (count > 0) return '今天有 ' + count.toString() + ' 堂课'
  if (hasTimetable) return '今天没有课'
  return syncing ? '正在同步课表' : '暂未添加课表'
}

export function homeShortcutColumns(width: number, fontScale: number): number {
  const scale = Math.max(1, fontScale)
  return scale >= 1.5 || width < 2 * (88 + 48 * scale) + 10 ? 1 : 2
}

function lesson(course: Course, date: string, today: string, tomorrow: string, book: ScheduleData): HomeLesson {
  const line = new HomeLesson()
  line.date = date
  line.name = course.name
  const when = date === today ? '今天' : (date === tomorrow ? '明天' : chineseDate(date))
  const valid = Number.isFinite(book.starts[course.first - 1]) && Number.isFinite(book.ends[course.last - 1])
  const time = valid ? periodStart(course.first, book) + '–' + periodEnd(course.last, book) :
    periodLabel(course).replace(/ /g, '')
  const place = course.place.trim()
  line.detail = when + ' · ' + time + (place.length === 0 ? '' : ' · ' + place)
  return line
}

function compareNext(a: Course, b: Course): number {
  return a.first - b.first || (a.name < b.name ? -1 : (a.name > b.name ? 1 : 0))
}

export function homeDay(book: ScheduleData, now: number, syncing: boolean = false): HomeDay {
  const view = new HomeDay()
  const today = todayISO(now)
  const tomorrow = todayISO(now + 86400000)
  view.date = today
  view.week = teachingWeek(book, today)
  view.title = homeDayTitle(0, book.courses.length > 0, syncing)
  if (book.courses.length === 0 || (view.week === 0 && today >= book.termStart)) return view

  const clock = Math.floor((now + 8 * 3600000) / 60000) % 1440
  for (let week = browseWeek(book, today); week <= book.termWeeks; week++) {
    const plan = weeklyPlan(book, week, today)
    for (const day of plan) {
      if (day.date < today || day.courses.length === 0) continue
      if (day.date === today) {
        view.title = homeDayTitle(day.courses.length, true, syncing)
        let current: Course | undefined = undefined
        for (const course of day.courses) {
          if (!(clock >= book.starts[course.first - 1] && clock < book.ends[course.last - 1])) continue
          if (!current || course.first < current.first ||
            (course.first === current.first && (course.last < current.last ||
              (course.last === current.last && course.name < current.name)))) {
            current = course
          }
        }
        if (current) view.current = lesson(current, today, today, tomorrow, book)
      }
      let next: Course | undefined = undefined
      for (const course of day.courses) {
        if (day.date === today && !(book.starts[course.first - 1] > clock)) continue
        if (!next || compareNext(course, next) < 0) next = course
      }
      if (next) {
        view.next = lesson(next, day.date, today, tomorrow, book)
        return view
      }
    }
  }
  return view
}
