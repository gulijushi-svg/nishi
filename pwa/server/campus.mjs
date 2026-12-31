import {
  DEFAULT_PERIODS,
  addDays,
  calendarTerm,
  coursesOn,
  defaultTerm,
  defaultTermStart,
  diffDays,
  weekOf,
  weekday,
} from '../calendar.js'
import { CookieJar } from './sessions.mjs'

export const TODAY_UPSTREAM_TIMEOUT_MS = 3000
export const PICKUP_IDENTITY_PROVIDERS = Object.freeze(['cainiao', 'pdd'])

const BEIJING_OFFSET_MS = 8 * 3600 * 1000
const MAX_TERM_WEEKS = 30

function text(value, maxLength) {
  if (typeof value === 'string') return value.trim().slice(0, maxLength)
  if (typeof value === 'number' && Number.isFinite(value)) return String(value).slice(0, maxLength)
  return ''
}

function finiteInteger(value) {
  const n = Number(value)
  return Number.isInteger(n) ? n : null
}

// Beijing date/minute does not depend on the host process timezone.
export function beijingClock(nowMs = Date.now()) {
  const shifted = new Date(nowMs + BEIJING_OFFSET_MS)
  return {
    date: shifted.toISOString().slice(0, 10),
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
    weekday: shifted.getUTCDay() || 7,
  }
}

function normalizeCourse(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const name = text(raw.name, 200)
  if (!name) return null
  const dayOfWeek = finiteInteger(raw.dayOfWeek)
  const startPeriod = finiteInteger(raw.startPeriod)
  const endPeriod = finiteInteger(raw.endPeriod)
  if (dayOfWeek === null || dayOfWeek < 1 || dayOfWeek > 7) return null
  if (startPeriod === null || startPeriod < 1 || startPeriod > DEFAULT_PERIODS.length) return null
  if (endPeriod === null || endPeriod < startPeriod || endPeriod > DEFAULT_PERIODS.length) return null
  const weeks = [...new Set((Array.isArray(raw.weeks) ? raw.weeks : [])
    .map(finiteInteger)
    .filter(w => w !== null && w >= 1 && w <= 30))]
    .sort((a, b) => a - b)
  return {
    name,
    place: text(raw.place, 200),
    teacher: text(raw.teacher, 120),
    startPeriod,
    endPeriod,
    dayOfWeek,
    weeks,
  }
}

function courseView(course) {
  return {
    name: course.name,
    place: course.place,
    teacher: course.teacher,
    startPeriod: course.startPeriod,
    endPeriod: course.endPeriod,
    dayOfWeek: course.dayOfWeek,
    weeks: [...course.weeks],
  }
}

function normalizeSchedule(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.courses)) return null
  const courses = raw.courses.map(normalizeCourse).filter(Boolean)
  // Only an explicit empty courses list is a valid empty timetable. A non-empty
  // upstream list whose rows are all unrecognizable is a parse failure.
  if (raw.courses.length > 0 && courses.length === 0) return null
  return {
    xnm: finiteInteger(raw.xnm),
    term: finiteInteger(raw.term),
    courses,
  }
}

function resolveTerm(schedule, date) {
  let xnm = schedule?.xnm
  let term = schedule?.term
  if (xnm === null || xnm < 2000 || xnm > 2099 || ![1, 2, 3].includes(term)) {
    const fallback = calendarTerm(date)
    xnm = fallback.xnm
    term = fallback.term
  }
  // The calendar default is 18 weeks, but an explicit course can be scheduled
  // beyond it (e.g. week 19+). Keep the term open through the highest week that
  // actually appears in the returned schedule, bounded by the weeks whitelist.
  const defaultWeeks = defaultTerm(date).weekCount
  const maxCourseWeek = (schedule?.courses || [])
    .reduce((max, course) => course.weeks.reduce((m, w) => Math.max(m, w), max), 0)
  const weekCount = Math.min(MAX_TERM_WEEKS, Math.max(defaultWeeks, maxCourseWeek))
  return {
    xnm,
    term,
    termStart: defaultTermStart({ xnm, term }),
    weekCount,
  }
}

function toMinutes(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number)
  return h * 60 + m
}

// Mirrors calendar.js nextCourse() semantics using explicit Beijing date/minute
// instead of the host timezone's local Date getters.
export function nextCourseForState(state, clock) {
  if (!state.courses.length || !state.periods?.length) return null
  const { date: today, minutes: nowMin } = clock

  const todayList = coursesOn(state, today)
  for (const course of todayList) {
    const first = state.periods[course.startPeriod - 1]
    const last = state.periods[course.endPeriod - 1]
    if (!first || !last) continue
    const startMin = toMinutes(first.start)
    const endMin = toMinutes(last.end)
    if (nowMin >= startMin && nowMin < endMin) {
      return { course: courseView(course), date: today, status: 'active', minutes: endMin - nowMin }
    }
  }
  for (const course of todayList) {
    const first = state.periods[course.startPeriod - 1]
    if (!first) continue
    const startMin = toMinutes(first.start)
    if (startMin > nowMin) {
      return { course: courseView(course), date: today, status: 'upcoming', minutes: startMin - nowMin }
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
    return { course: courseView(course), date, status: 'upcoming', minutes }
  }
  return null
}

const TASK_TEXT_LIMITS = {
  key: 160,
  kind: 40,
  courseName: 160,
  title: 300,
  deadline: 80,
  timeText: 80,
}

function normalizeTasks(tasks) {
  if (!Array.isArray(tasks)) return []
  return tasks
    .filter(task => task && typeof task === 'object' && !Array.isArray(task))
    .map(task => {
      const view = {
        key: text(task.key, TASK_TEXT_LIMITS.key),
        kind: text(task.kind, TASK_TEXT_LIMITS.kind),
        courseName: text(task.courseName, TASK_TEXT_LIMITS.courseName),
        title: text(task.title, TASK_TEXT_LIMITS.title),
        deadline: text(task.deadline, TASK_TEXT_LIMITS.deadline),
        notSubmitted: Boolean(task.notSubmitted),
        reminderCount: (() => {
          const n = Number(task.reminderCount)
          return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0
        })(),
      }
      const timeText = text(task.timeText, TASK_TEXT_LIMITS.timeText)
      if (timeText) view.timeText = timeText
      return view
    })
}

// Build the public home payload from already-fetched source results. No raw
// upstream objects are spread into the response: every nested field is whitelisted.
export function buildTodayView({
  nowMs = Date.now(),
  schedule = null,
  notices = null,
  sources = { teaching: 'disconnected', xuexitong: 'disconnected' },
} = {}) {
  const clock = beijingClock(nowMs)
  const effectiveSources = {
    teaching: sources.teaching === 'ok' ? 'ok' : (sources.teaching === 'error' ? 'error' : 'disconnected'),
    xuexitong: sources.xuexitong === 'ok' ? 'ok' : (sources.xuexitong === 'error' ? 'error' : 'disconnected'),
  }

  let week = null
  let courses = []
  let next = null
  if (effectiveSources.teaching === 'ok') {
    const normalized = normalizeSchedule(schedule)
    if (!normalized) {
      effectiveSources.teaching = 'error'
    } else {
      const term = resolveTerm(normalized, clock.date)
      const state = {
        termStart: term.termStart,
        weekCount: term.weekCount,
        periods: DEFAULT_PERIODS,
        courses: normalized.courses,
      }
      week = weekOf(state.termStart, clock.date)
      courses = coursesOn(state, clock.date).map(courseView)
      next = nextCourseForState(state, clock)
    }
  }

  let tasks = []
  if (effectiveSources.xuexitong === 'ok') {
    if (!notices || typeof notices !== 'object' || Array.isArray(notices) || !Array.isArray(notices.tasks)) {
      effectiveSources.xuexitong = 'error'
    } else {
      tasks = normalizeTasks(notices.tasks)
    }
  }

  return {
    ok: true,
    date: clock.date,
    week,
    courses,
    next,
    tasks,
    sources: effectiveSources,
  }
}

export function withTimeout(promise, timeoutMs, label = 'upstream', onTimeout = null) {
  let timer = null
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      if (typeof onTimeout === 'function') {
        try { onTimeout() } catch { /* best-effort abort */ }
      }
      const err = new Error(`${label} timed out`)
      err.code = 'UPSTREAM_TIMEOUT'
      reject(err)
    }, timeoutMs)
  })
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => {
    if (timer) clearTimeout(timer)
    timer = null
  })
}

// Wrap a fetch implementation so a timed-out home read also aborts its
// underlying network request instead of leaving it running in the background.
export function createAbortableFetch(fetchImpl, signal) {
  return (url, init = {}) => {
    const combined = init.signal ? AbortSignal.any([init.signal, signal]) : signal
    return fetchImpl(url, { ...init, signal: combined })
  }
}

// Read-only home calls use a copy of the session cookie jar so a timed-out or
// late upstream response cannot mutate the live session in the background.
export function cloneCookieJar(jar) {
  const copy = new CookieJar()
  if (Array.isArray(jar?.cookies)) copy.cookies = jar.cookies.map(c => ({ ...c }))
  return copy
}

// Strictly one provider query parameter, one of the two supported platforms.
export function parseIdentityProvider(searchParams) {
  const values = searchParams.getAll('provider')
  if (values.length !== 1) return null
  const provider = values[0]
  return PICKUP_IDENTITY_PROVIDERS.includes(provider) ? provider : null
}

export function normalizePickupIdentity(raw, provider, nowMs = Date.now()) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  if (raw.kind !== provider || raw.type !== 'barcode') return null
  if (typeof raw.content !== 'string') return null
  const content = raw.content.trim()
  if (!content || content.length > 4096) return null
  if (/[\u0000-\u001f\u007f]/.test(content)) return null
  if (typeof raw.expireAt !== 'number' || !Number.isFinite(raw.expireAt)) return null
  if (raw.expireAt <= nowMs) return null
  return { kind: provider, type: 'barcode', content, expireAt: raw.expireAt }
}

// Export small pure helpers for repo-level tests.
export const __testables = { normalizeSchedule, normalizeTasks, resolveTerm, courseView, weekday }
