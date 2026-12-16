import {
  Course, DAY_LABELS, ScheduleData, dayOfWeek, periodEnd, periodStart, teachingWeek, todayISO, weeklyPlan
} from '../features/schedule/ScheduleModel'

// iOS NextClassWidget parity projection. Only compact presentation data crosses
// into the launcher, never a full timetable record, teacher name, or credentials.
export class CardRow {
  period: string = ''
  time: string = ''
  timeRange: string = ''
  title: string = ''
  room: string = ''
  status: string = 'upcoming'
}

export class CardData {
  wide: boolean = false
  week: number = 0
  weekdayLabel: string = ''
  headerMeta: string = ''
  state: string = '泥石课表'
  kind: string = 'noData'
  tone: string = 'idle'
  isInProgress: boolean = false
  title: string = '打开 App 同步课表'
  detail: string = ''
  clock: string = ''
  endClock: string = ''
  timeRange: string = ''
  periodText: string = ''
  periodShort: string = '课表'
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

function periodTextOf(course: Course): string {
  return course.first === course.last ? '第' + course.first.toString() + '节' :
    '第' + course.first.toString() + '–' + course.last.toString() + '节'
}

function periodShortOf(course: Course): string {
  return course.first === course.last ? course.first.toString() :
    course.first.toString() + '-' + course.last.toString()
}

function setMeta(data: CardData, date: string, week: number, hasCourses: boolean, termStart: string): void {
  const weekday = dayOfWeek(date)
  data.week = week
  data.weekdayLabel = DAY_LABELS[weekday - 1]
  if (!hasCourses) {
    data.headerMeta = data.weekdayLabel
  } else if (week > 0) {
    data.headerMeta = '第' + week.toString() + '周 ' + data.weekdayLabel
  } else {
    data.headerMeta = (date < termStart ? '尚未开学 ' : '假期中 ') + data.weekdayLabel
  }
}

function setCourse(data: CardData, book: ScheduleData, course: Course): void {
  data.title = cleanTitle(course.name)
  data.detail = roomName(course.place)
  data.clock = periodStart(course.first, book)
  data.endClock = periodEnd(course.last, book)
  data.timeRange = data.clock + '–' + data.endClock
  data.periodText = periodTextOf(course)
  data.periodShort = periodShortOf(course)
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
    row.period = periodShortOf(course)
    row.time = periodStart(course.first, book)
    row.timeRange = row.time + '–' + periodEnd(course.last, book)
    row.title = cleanTitle(course.name)
    row.room = roomName(course.place)
    row.status = focus === i ? 'highlight' : (book.ends[course.last - 1] <= minute ? 'past' : 'upcoming')
    data.rows.push(row)
  }
}

export function failedCard(now: number, wide: boolean): CardPlan {
  const plan = new CardPlan()
  plan.data.wide = wide
  setMeta(plan.data, todayISO(now), 0, false, '')
  // A broken local snapshot must not reveal obsolete or stale course details.
  return plan
}

export function makeCard(book: ScheduleData, now: number, wide: boolean): CardPlan {
  const plan = new CardPlan()
  const data = plan.data
  data.wide = wide
  const date = todayISO(now)
  if (book.courses.length === 0) {
    setMeta(data, date, 0, false, book.termStart)
    return plan
  }

  const week = teachingWeek(book, date)
  setMeta(data, date, week, true, book.termStart)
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
    data.isInProgress = true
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
    data.state = minutes <= 20 ? '即将上课' : '下一节'
    data.kind = 'countdown'
    data.tone = minutes <= 20 ? 'soon' : 'next'
    data.isInProgress = false
    data.countdown = minutes > 99 ? '99+' :
      (minutes < 10 ? '0' : '') + minutes.toString()
    data.deadline = midnight + start * MINUTE_MS
    setCourse(data, book, course)
    rowsFor(data, book, list, minute, next)
    plan.refreshMinutes = Math.min(30, Math.max(5, minutes > 20 ? minutes - 20 : minutes))
    return plan
  }

  // iOS NextClassWidget parity: after today's classes finish (or on a free day), look ONLY
  // at tomorrow (+1 civil day). Never label a class on a later day as "明天" / "明日".
  const tomorrowDate = todayISO(now + DAY_MS)
  const tomorrowList = visible(book, tomorrowDate)
  if (tomorrowList.length > 0) {
    const first = tomorrowList[0]
    data.state = '明日'
    data.kind = 'tomorrow'
    data.tone = 'next'
    data.isInProgress = false
    setCourse(data, book, first)
    data.next = '明天 ' + data.clock + ' · ' + data.title
    if (list.length > 0) {
      data.heading = '今日课程'
      rowsFor(data, book, list, minute, -1)
    } else {
      data.heading = '明日课程'
      rowsFor(data, book, tomorrowList, -1, 0)
    }
  } else {
    data.next = ''
    data.periodShort = '无课'
    data.periodText = week > 0 ? '第 ' + week.toString() + ' 周' : (date < book.termStart ? '尚未开学' : '假期中')
    if (list.length > 0) {
      data.state = '课程已结束'
      data.kind = 'dayOver'
      data.tone = 'next'
      data.title = '今天课程已结束'
      data.subtitle = '辛苦啦！'
      data.heading = '今日课程'
      rowsFor(data, book, list, minute, -1)
    } else {
      const vacation = week === 0
      data.state = vacation ? '假期中' : '今日无课'
      data.kind = 'idle'
      data.tone = 'idle'
      data.title = vacation ? '假期中' : '好好休息'
      data.heading = vacation ? '假期中' : '今日课程'
      data.empty = vacation ? '暂无课程安排' : '今日无课'
      data.rest = vacation ? (date < book.termStart ? '尚未开学' : '下学期见') : '今天没有课程'
    }
  }
  const left = Math.ceil((DAY_MS - elapsed) / MINUTE_MS)
  plan.refreshMinutes = left <= 30 ? Math.max(5, left) : 0
  return plan
}
