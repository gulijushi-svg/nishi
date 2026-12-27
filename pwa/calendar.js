// 与原生端对齐的郑州师范学院 13 节作息时间表。
export const DEFAULT_PERIODS = [
  { start: '08:10', end: '08:55' },
  { start: '09:05', end: '09:50' },
  { start: '10:10', end: '10:55' },
  { start: '11:05', end: '11:50' },
  { start: '12:20', end: '13:05' },
  { start: '13:05', end: '13:50' },
  { start: '14:10', end: '14:55' },
  { start: '15:05', end: '15:50' },
  { start: '16:10', end: '16:55' },
  { start: '17:05', end: '17:50' },
  { start: '18:30', end: '19:15' },
  { start: '19:25', end: '20:10' },
  { start: '20:20', end: '21:05' },
]

const DAY_MS = 86_400_000

const pad2 = n => String(n).padStart(2, '0')

export function dateKey(date = new Date()) {
  if (typeof date === 'string') return date
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function parseUtc(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

export function addDays(dateStr, days) {
  const dt = new Date(parseUtc(dateStr) + days * DAY_MS)
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`
}

export function diffDays(fromStr, toStr) {
  return Math.round((parseUtc(toStr) - parseUtc(fromStr)) / DAY_MS)
}

export function weekday(dateStr) {
  return new Date(parseUtc(dateStr)).getUTCDay() || 7
}

export function monday(dateStr) {
  return addDays(dateStr, 1 - weekday(dateStr))
}

function nextOrSameMonday(dateStr) {
  const w = weekday(dateStr)
  return w === 1 ? dateStr : addDays(dateStr, 8 - w)
}

// 与 TermCalculator.kt 对齐：1–2 月仍属于上学年秋季学期。
export function calendarTerm(today = dateKey()) {
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  if (month >= 9) return { xnm: year, term: 1 }
  return { xnm: year - 1, term: month >= 3 ? 2 : 1 }
}

export function defaultTermStart({ xnm, term }) {
  const anchor = term === 3 ? `${xnm + 1}-06-01` : term === 2 ? `${xnm + 1}-02-23` : `${xnm}-09-07`
  return nextOrSameMonday(anchor)
}

export function defaultTerm(today = dateKey()) {
  return { termStart: defaultTermStart(calendarTerm(today)), weekCount: 18 }
}

// 不夹取范围，便于界面区分「尚未开学」(< 1) 与「学期已结束」(> weekCount)。
export function weekOf(termStart, dateStr) {
  return Math.floor(diffDays(termStart, dateStr) / 7) + 1
}

export function coursesOn(state, dateStr) {
  const week = weekOf(state.termStart, dateStr)
  if (week < 1 || week > state.weekCount) return []
  const day = weekday(dateStr)
  return state.courses
    .filter(c => c.dayOfWeek === day && c.weeks.includes(week))
    .sort((a, b) =>
      a.startPeriod - b.startPeriod
      || a.endPeriod - b.endPeriod
      || a.name.localeCompare(b.name, 'zh-CN'))
}

// coursesOn 返回按开始节次排序的列表，交叠的连续区间共用一格。
export function courseGroups(sortedCourses) {
  const groups = []
  for (const course of sortedCourses) {
    const last = groups.at(-1)
    if (!last || course.startPeriod > last.endPeriod) {
      groups.push({ startPeriod: course.startPeriod, endPeriod: course.endPeriod, items: [course] })
    } else {
      last.endPeriod = Math.max(last.endPeriod, course.endPeriod)
      last.items.push(course)
    }
  }
  return groups
}

function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

// 上课时刻包含在内，下课时刻不包含，与原生端 currentHomeCourse 保持一致。
export function nextCourse(state, now = new Date()) {
  if (!state.courses.length || !state.periods?.length) return null
  const today = dateKey(now)
  const nowMin = now.getHours() * 60 + now.getMinutes()

  const todayList = coursesOn(state, today)
  for (const course of todayList) {
    const first = state.periods[course.startPeriod - 1]
    const last = state.periods[course.endPeriod - 1]
    if (!first || !last) continue
    const startMin = toMinutes(first.start)
    const endMin = toMinutes(last.end)
    if (nowMin >= startMin && nowMin < endMin) {
      return { course, date: today, status: 'active', minutes: endMin - nowMin }
    }
  }
  for (const course of todayList) {
    const first = state.periods[course.startPeriod - 1]
    if (!first) continue
    const startMin = toMinutes(first.start)
    if (startMin > nowMin) {
      return { course, date: today, status: 'upcoming', minutes: startMin - nowMin }
    }
  }

  const termEnd = addDays(state.termStart, state.weekCount * 7 - 1)
  if (today >= termEnd) return null

  const scanStart = today < state.termStart ? state.termStart : addDays(today, 1)
  const maxDays = diffDays(scanStart, termEnd)
  for (let offset = 0; offset <= maxDays; offset++) {
    const date = addDays(scanStart, offset)
    const list = coursesOn(state, date)
    if (!list.length) continue
    const course = list[0]
    const first = state.periods[course.startPeriod - 1]
    if (!first) continue
    const startMin = toMinutes(first.start)
    const minutes = diffDays(today, date) * 1440 + startMin - nowMin
    return { course, date, status: 'upcoming', minutes }
  }
  return null
}
