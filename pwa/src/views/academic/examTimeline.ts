import { useMemo } from 'preact/hooks'
import type { ExamItem } from '../../types'
import { dateKey, diffDays } from '../../../calendar.js'

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const TWO_HOURS_MS = 2 * 60 * 60 * 1000

export interface ExamTimeInfo {
  start: number | null
  end: number | null
  month: number | null
  day: number | null
  weekday: string
  clock: string
}

function safeLocalDate(y: number, m: number, d: number, hh: number, mm: number): number | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || hh < 0 || hh > 23 || mm < 0 || mm > 59) return null
  try {
    const dt = new Date(y, m - 1, d, hh, mm, 0, 0)
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null
    return dt.getTime()
  } catch {
    return null
  }
}

function formatClockRange(text: string): { first: string; second: string; firstMin: number; secondMin: number | null } | null {
  try {
    const matches = [...String(text || '').matchAll(/(\d{1,2})\s*[:：]\s*(\d{2})/g)]
    if (!matches.length) return null
    const h1 = Number(matches[0][1])
    const m1 = Number(matches[0][2])
    if (h1 > 23 || m1 > 59) return null
    const first = `${String(h1).padStart(2, '0')}:${String(m1).padStart(2, '0')}`
    const firstMin = h1 * 60 + m1
    if (matches.length < 2) return { first, second: '', firstMin, secondMin: null }
    const h2 = Number(matches[1][1])
    const m2 = Number(matches[1][2])
    if (h2 > 23 || m2 > 59) return { first, second: '', firstMin, secondMin: null }
    return {
      first,
      second: `${String(h2).padStart(2, '0')}:${String(m2).padStart(2, '0')}`,
      firstMin,
      secondMin: h2 * 60 + m2,
    }
  } catch {
    return null
  }
}

export function parseExamDetail(text: string, now: Date = new Date()): ExamTimeInfo {
  const fallback: ExamTimeInfo = { start: null, end: null, month: null, day: null, weekday: '', clock: '' }
  try {
    const s = String(text || '').trim()
    if (!s) return fallback
    const clockInfo = formatClockRange(s)

    // 1) Full date: 2026-12-30 / 2026.12.30 / 2026/12/30 / 2026年12月30日
    const full = s.match(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*(?:日|号)?/)
    if (full) {
      const y = Number(full[1])
      const m = Number(full[2])
      const d = Number(full[3])
      const hh = clockInfo ? Math.floor(clockInfo.firstMin / 60) : 0
      const mm = clockInfo ? clockInfo.firstMin % 60 : 0
      const start = safeLocalDate(y, m, d, hh, mm)
      if (start === null) return { ...fallback, clock: clockInfo ? rangeText(clockInfo) : '' }
      let end: number | null = null
      if (clockInfo && clockInfo.secondMin !== null) {
        const eh = Math.floor(clockInfo.secondMin / 60)
        const em = clockInfo.secondMin % 60
        end = safeLocalDate(y, m, d, eh, em)
        if (end !== null && end < start) end += 24 * 60 * 60 * 1000
      }
      const dt = new Date(start)
      return {
        start,
        end,
        month: m,
        day: d,
        weekday: WEEKDAYS[dt.getDay()],
        clock: clockInfo ? rangeText(clockInfo) : '',
      }
    }

    // 2) Month-day without year: 12-30 / 12.30 / 12月30日
    const short = s.match(/(?<!\d)(\d{1,2})\s*月\s*(\d{1,2})\s*(?:日|号)?/)
      || s.match(/(?<![\d/:：-])(\d{1,2})\s*[-/.]\s*(\d{1,2})(?![\d:：-])/)
    if (short) {
      const m = Number(short[1])
      const d = Number(short[2])
      const hh = clockInfo ? Math.floor(clockInfo.firstMin / 60) : 0
      const mm = clockInfo ? clockInfo.firstMin % 60 : 0
      let baseYear = now.getFullYear()
      let start = safeLocalDate(baseYear, m, d, hh, mm)
      if (start === null) return { ...fallback, clock: clockInfo ? rangeText(clockInfo) : '' }
      // Pick the year in [nowYear-1, nowYear, nowYear+1] closest to `now` for academic year crossover (Dec <-> Jan).
      for (const y of [baseYear - 1, baseYear + 1]) {
        const cand = safeLocalDate(y, m, d, hh, mm)
        if (cand !== null && Math.abs(cand - now.getTime()) < Math.abs(start - now.getTime())) {
          start = cand
          baseYear = y
        }
      }
      let end: number | null = null
      if (clockInfo && clockInfo.secondMin !== null) {
        end = safeLocalDate(baseYear, m, d, Math.floor(clockInfo.secondMin / 60), clockInfo.secondMin % 60)
        if (end !== null && end < start) end += 24 * 60 * 60 * 1000
      }
      const dt = new Date(start)
      return {
        start,
        end,
        month: m,
        day: d,
        weekday: WEEKDAYS[dt.getDay()],
        clock: clockInfo ? rangeText(clockInfo) : '',
      }
    }

    // 3) Time-only string (e.g. "08:00~10:00") without any date: return null for start to avoid guessing a day.
    return { ...fallback, clock: clockInfo ? rangeText(clockInfo) : '' }
  } catch {
    return fallback
  }
}

function rangeText(info: { first: string; second: string }): string {
  return info.second ? `${info.first}–${info.second}` : info.first
}

export function parseExamStart(text: string, now: Date = new Date()): number | null {
  try {
    return parseExamDetail(text, now).start
  } catch {
    return null
  }
}

export function examEnd({ start, end, clock }: ExamTimeInfo): number {
  if (start === null) return Infinity
  if (end !== null) return end
  if (clock) return start + TWO_HOURS_MS
  // With only a date, keep the sitting visible until the next calendar day.
  const day = new Date(start)
  return day.setHours(24, 0, 0, 0)
}

export function useExamTimeline(exams: ExamItem[], current: Date) {
  return useMemo(() => {
    const now = current.getTime()
    const today = dateKey(current)
    // Older backups may contain incomplete rows. Leave the stored list untouched.
    const valid = exams.filter(ex => typeof ex?.course === 'string' && ex.course.trim())
    const parsed = valid.map((ex, idx) => {
      const info = parseExamDetail(ex.time, current)
      const days = info.start === null ? null : diffDays(today, dateKey(new Date(info.start)))
      const endsAt = examEnd(info)
      const ongoing = Boolean(info.clock) && info.start !== null && info.start <= now && now < endsAt
      const countdown = ongoing ? '进行中' : days === null || days < 0 ? ''
        : days === 0 ? '今天考试' : days === 1 ? '明天考试' : `${days} 天后`
      // A date without a published time must not hide a scheduled exam that day.
      // Undated entries have an infinite end and stay behind all dated exams.
      const sortTime = info.clock && info.start !== null ? info.start : endsAt - 1
      const seat = String(ex.seat ?? '').trim().replace(/^座位(?:号)?\s*[:：]?\s*/, '')
      const place = [ex.campus, ex.place].filter(Boolean).join(' · ')
      const location = [place, seat && `座位 ${seat}`].filter(Boolean).join(' · ')
      const time = info.start !== null && info.clock
        ? `${info.month}月${info.day}日 ${info.weekday} ${info.clock}`
        : ex.time || '时间待定'
      return { ex, idx, info, endsAt, days, ongoing, countdown, sortTime, seat, place, location, time }
    })
    const upcoming = parsed.filter(x => x.endsAt > now)
      .sort((a, b) => a.sortTime - b.sortTime || a.idx - b.idx)
    const past = parsed.filter(x => x.endsAt <= now)
      .sort((a, b) => (b.info.start ?? 0) - (a.info.start ?? 0) || a.idx - b.idx)
    return { upcoming, past }
  }, [exams, current])
}

export type ExamSitting = ReturnType<typeof useExamTimeline>['upcoming'][number]
