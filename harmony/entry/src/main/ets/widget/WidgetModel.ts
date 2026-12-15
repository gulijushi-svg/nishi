import { Course, DAY_LABELS, DayPlan, ScheduleData, dayOfWeek, periodStart, teachingWeek, todayISO, weeklyPlan } from '../features/schedule/ScheduleModel'

// Android 1.3.2 WidgetData / WidgetText / WidgetRenderer. Only compact presentation
// data crosses into the launcher, never a timetable record or credentials.
export class CardRow {
  time: string = ''
  title: string = ''
  room: string = ''
  status: string = 'upcoming'
}

export class CardData {
  wide: boolean = false
  state: string = '课程表'
  kind: string = 'noData'
  tone: string = 'idle'
  title: string = '打开 App 同步课表'
  detail: string = ''
  clock: string = ''
  countdown: string = ''
  remaining: string = ''
  duration: number = 0
  deadline: number = 0
  progress: number = 0
  subtitle: string = ''
  rest: string = '登录后自动同步'
  next: string = ''
  heading: string = '今日课程'
  count: number = 0
  empty: string = '今天没有课程'
  rows: CardRow[] = []
}

export class CardPlan {
  data: CardData = new CardData()
  refreshMinutes: number = 0
}

export function formIdentifier(value: Object | undefined): string {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return ''
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  const id = value.toString()
  return /^[1-9][0-9]{0,18}$/.test(id) &&
    (id.length < 19 || id <= '9223372036854775807') ? id : ''
}

const MINUTE_MS: number = 60000
const DAY_MS: number = 86400000
const CHINA_MS: number = 28800000

export function roomName(raw: string): string {
  const compact = raw.replace(/（/g, '(').replace(/）/g, ')').replace(/　/g, ' ')
    .replace(/\([^()]*\)/g, '').replace(/[\s\-—–]/g, '')
    .replace(/第?([0-9]+)号?教学楼/g, '$1教')
    .replace(/楼(?=[A-Za-z0-9])/g, '').replace(/栋(?=[A-Za-z0-9])/g, '')
    .replace(/风雨球馆([0-9]+)楼/g, '球馆$1F').replace(/体育馆主馆/g, '体育馆')
    .replace(/实训室$/g, '实训').replace(/^(运动场|室外田径场|田径场)/g, '操场')
  return compact.trim().length > 0 ? compact : raw.trim()
}

export function cleanTitle(raw: string): string {
  const compact = raw.replace(/[（(【\[][^（）()【】\[\]]*[）)】\]]/g, '').trim()
  return compact.length > 0 ? compact : raw.trim()
}

function visible(book: ScheduleData, date: string): Course[] {
  const week = teachingWeek(book, date)
  if (week === 0) return []
  return weeklyPlan(book, week, date)[dayOfWeek(date) - 1].courses
}

function setCourse(data: CardData, book: ScheduleData, course: Course): void {
  data.title = cleanTitle(course.name)
  data.detail = roomName(course.place)
  data.clock = periodStart(course.first, book)
}

function rowsFor(data: CardData, book: ScheduleData, list: Course[], minute: number, focus: number): void {
  data.count = list.length
  if (!data.wide || list.length === 0) return
  const firstOpen = list.findIndex((course: Course) => book.ends[course.last - 1] > minute)
  const start = list.length <= 4 ? 0 :
    Math.min(Math.max(0, (firstOpen < 0 ? list.length - 1 : firstOpen) - 1), list.length - 4)
  for (let i = start; i < Math.min(list.length, start + 4); i++) {
    const course = list[i]
    const row = new CardRow()
    row.time = periodStart(course.first, book)
    row.title = cleanTitle(course.name)
    row.room = roomName(course.place)
    row.status = focus === i ? 'highlight' : (book.ends[course.last - 1] <= minute ? 'past' : 'upcoming')
    data.rows.push(row)
  }
}

function nextClass(book: ScheduleData, data: CardData, now: number, showLater: boolean): void {
  let cachedWeek: number = 0
  let cachedDays: DayPlan[] = []
  for (let delta = 1; delta <= 7; delta++) {
    const date = todayISO(now + delta * DAY_MS)
    const week = teachingWeek(book, date)
    if (week <= 0) continue
    if (week !== cachedWeek) {
      cachedDays = weeklyPlan(book, week, date)
      cachedWeek = week
    }
    const list = cachedDays[dayOfWeek(date) - 1].courses
    if (list.length === 0) continue
    const name = delta === 1 ? '明天' : (delta === 2 ? '后天' : DAY_LABELS[dayOfWeek(date) - 1])
    data.next = name + ' ' + periodStart(list[0].first, book) + ' · ' + cleanTitle(list[0].name)
    if (showLater) {
      data.heading = '明日课程'
      rowsFor(data, book, list, -1, -1)
    }
    return
  }
}

export function failedCard(_now: number, wide: boolean): CardPlan {
  const plan = new CardPlan()
  plan.data.wide = wide
  // A broken local snapshot must not reveal obsolete or stale course details.
  return plan
}

export function makeCard(book: ScheduleData, now: number, wide: boolean): CardPlan {
  const plan = new CardPlan()
  const data = plan.data
  data.wide = wide
  if (book.courses.length === 0) return plan

  const date = todayISO(now)
  const elapsed = ((now + CHINA_MS) % DAY_MS + DAY_MS) % DAY_MS
  const midnight = now - elapsed
  const minute = elapsed / MINUTE_MS
  const list = visible(book, date)
  const current = list.findIndex((course: Course) => book.starts[course.first - 1] <= minute &&
    book.ends[course.last - 1] > minute)
  const next = list.findIndex((course: Course) => book.starts[course.first - 1] > minute)
  data.rest = ''

  if (current >= 0) {
    const course = list[current]
    data.state = '正在上课'
    data.kind = 'active'
    data.tone = 'active'
    setCourse(data, book, course)
    const finish = book.ends[course.last - 1]
    const start = book.starts[course.first - 1]
    data.deadline = midnight + finish * MINUTE_MS
    data.duration = Math.max(1, finish - start)
    data.remaining = Math.ceil(finish - minute).toString()
    data.progress = Math.min(99, Math.max(2, Math.floor((minute - start) * 100 / data.duration)))
    rowsFor(data, book, list, minute, current)
    plan.refreshMinutes = Math.max(5, Math.min(30, Math.ceil(finish - minute)))
    return plan
  }

  if (next >= 0) {
    const course = list[next]
    const start = book.starts[course.first - 1]
    const minutes = Math.ceil(start - minute)
    if (minutes > 20 && next > 0) {
      data.state = '已下课'
      data.kind = 'gap'
      data.tone = 'done'
      setCourse(data, book, list[next - 1])
      rowsFor(data, book, list, minute, next - 1)
      plan.refreshMinutes = Math.min(30, Math.max(5, minutes - 20))
    } else {
      data.state = minutes <= 20 ? '即将上课' : '下一节课'
      data.kind = 'countdown'
      data.tone = minutes <= 20 ? 'soon' : 'next'
      data.countdown = minutes > 99 ? '99+' :
        (minutes < 10 ? '0' : '') + minutes.toString()
      data.deadline = midnight + start * MINUTE_MS
      setCourse(data, book, course)
      rowsFor(data, book, list, minute, next)
      plan.refreshMinutes = Math.min(30, Math.max(5, minutes > 20 ? minutes - 20 : minutes))
    }
    return plan
  }

  if (list.length > 0) {
    data.state = '课程已结束'
    data.kind = 'dayOver'
    data.tone = 'next'
    data.title = '今天课程已结束'
    data.subtitle = '辛苦啦！'
    rowsFor(data, book, list, minute, -1)
    nextClass(book, data, now, false)
  } else {
    const vacation = teachingWeek(book, date) === 0
    data.state = vacation ? '假期中' : '今天无课'
    data.kind = 'idle'
    data.title = vacation ? '假期中' : '今天没有课程'
    data.heading = vacation ? '假期中' : '今日课程'
    data.empty = vacation ? '暂无课程安排' : '今天没有课程'
    nextClass(book, data, now, true)
    data.rest = vacation && data.next.length === 0 ? '下学期见' : '好好休息一下吧'
  }
  const left = Math.ceil((DAY_MS - elapsed) / MINUTE_MS)
  plan.refreshMinutes = left <= 30 ? Math.max(5, left) : 0
  return plan
}
