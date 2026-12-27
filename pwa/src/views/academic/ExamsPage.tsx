import { useMemo, useState } from 'preact/hooks'
import { CalendarClock, ChevronDown, Clock, Loader2, LogIn, MapPin, RefreshCw } from 'lucide-preact'
import { SubHeader } from '../../components/Primitives'
import type { AccountsSummary, AppState, ExamItem } from '../../types'
import '../../styles/grades-exams.css'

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
      || s.match(/(?<![\d/-])(\d{1,2})\s*[-/.]\s*(\d{1,2})(?![\d-])/)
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

function dayDiff(from: number, to: number): number {
  const a = new Date(from)
  const b = new Date(to)
  a.setHours(0, 0, 0, 0)
  b.setHours(0, 0, 0, 0)
  return Math.round((b.getTime() - a.getTime()) / (24 * 60 * 60 * 1000))
}

export function ExamsPage({
  state,
  accounts,
  onBack,
  onSyncExams,
  onOpenTeachingLogin,
}: {
  state: AppState
  accounts: AccountsSummary
  onBack: () => void
  onSyncExams: () => Promise<void>
  onOpenTeachingLogin: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [pastOpen, setPastOpen] = useState(false)

  const { upcoming, past } = useMemo(() => {
    const now = Date.now()
    const parsed = state.exams.map((ex, idx) => ({ ex, idx, info: parseExamDetail(ex.time) }))
    const up = parsed
      .filter(item => {
        if (item.info.start === null) return true
        const end = item.info.end ?? (item.info.start + TWO_HOURS_MS)
        return end >= now
      })
      .sort((a, b) => {
        if (a.info.start === null) return 1
        if (b.info.start === null) return -1
        return a.info.start - b.info.start || a.idx - b.idx
      })
    const done = parsed
      .filter(item => {
        if (item.info.start === null) return false
        const end = item.info.end ?? (item.info.start + TWO_HOURS_MS)
        return end < now
      })
      .sort((a, b) => (b.info.start as number) - (a.info.start as number) || a.idx - b.idx)
    return { upcoming: up, past: done }
  }, [state.exams])

  const now = Date.now()
  const nextExam = upcoming[0]
  const nextInfo = nextExam?.info

  const sync = async () => {
    if (busy) return
    if (!accounts.teaching.connected) {
      onOpenTeachingLogin()
      return
    }
    setBusy(true)
    try { await onSyncExams() } finally { setBusy(false) }
  }

  const renderTicket = (item: { ex: ExamItem; idx: number; info: ExamTimeInfo }, isPast: boolean) => {
    const { ex, idx, info } = item
    const place = [ex.campus, ex.place].filter(Boolean).join(' · ')
    const seatRaw = String(ex.seat ?? '').trim()
    const seatValue = seatRaw ? seatRaw.replace(/^座位\s*/, '') : '待定'
    const isSoon = !isPast && info.start !== null && dayDiff(now, info.start) <= 1

    let statusLabel = '待定'
    let statusCls = ''
    if (isPast) {
      statusLabel = '已结束'
      statusCls = 'past'
    } else if (info.start !== null) {
      const end = info.end ?? (info.start + TWO_HOURS_MS)
      if (info.start <= now && now <= end) {
        statusLabel = '进行中'
        statusCls = 'ongoing'
      } else {
        statusLabel = '未开始'
        statusCls = 'upcoming'
      }
    }

    const weekdayLabel = info.weekday

    return (
      <article key={`${idx}-${ex.course}`} class={`exam-ticket ${isPast ? 'past' : ''}`}>
        <div class="exam-ticket-main">
          <div class={`exam-date-block ${isSoon ? 'is-soon' : ''}`}>
            {info.month !== null && info.day !== null ? (
              <>
                <span class="exam-date-month">{info.month}月</span>
                <strong class="exam-date-day">{info.day}</strong>
                <span class="exam-date-weekday">{info.weekday}</span>
              </>
            ) : (
              <CalendarClock size={22} color="var(--ink-muted)" />
            )}
          </div>

          <div class="exam-ticket-info">
            <strong class="exam-ticket-course">{ex.course}</strong>
            {ex.examName && <span class="exam-ticket-name">{ex.examName}</span>}
            <div class="exam-ticket-line exam-ticket-time">
              <Clock size={13} />
              <span>
                {info.clock
                  ? `${info.clock}${weekdayLabel ? ` · ${weekdayLabel}` : ''}`
                  : (ex.time || '时间待定')}
              </span>
            </div>
            <div class="exam-ticket-line">
              <MapPin size={13} />
              <span>{place || '地点待教务公布'}</span>
            </div>
          </div>

          <div class="exam-seat-block">
            <span class="exam-seat-label">座位</span>
            <span class={`exam-seat-value ${seatRaw ? '' : 'is-tbd'}`}>{seatValue}</span>
          </div>
        </div>

        <div class="exam-ticket-stub">
          <span class="exam-ticket-campus">{ex.campus || place || '校区待定'}</span>
          <span class={`exam-status-chip ${statusCls}`}>{statusLabel}</span>
        </div>
      </article>
    )
  }

  return (
    <div class="sub-view">
      <SubHeader
        title="考试安排"
        onBack={onBack}
        right={
          accounts.teaching.connected ? (
            <button
              type="button"
              class="icon-circle"
              onClick={sync}
              disabled={busy}
              aria-label="同步考试"
            >
              <RefreshCw size={18} class={busy ? 'spin' : ''} />
            </button>
          ) : undefined
        }
      />

      <div class="sub-pad">
        {nextExam ? (
          <section class="exam-hero" aria-label="下一场考试倒计时">
            <div class="exam-hero-top">
              <div>
                <div class="exam-hero-eyebrow">距下一场考试</div>
                {nextInfo && nextInfo.start !== null ? (
                  nextInfo.start <= now || dayDiff(now, nextInfo.start) <= 0 ? (
                    <div class="exam-countdown"><span class="exam-cd-today">今天考试</span></div>
                  ) : (
                    <div class="exam-countdown">
                      <span class="exam-cd-text">距下一场 <strong>{dayDiff(now, nextInfo.start)}</strong> 天</span>
                    </div>
                  )
                ) : (
                  <div class="exam-countdown"><span class="exam-cd-text">时间待确认</span></div>
                )}
              </div>
              {nextInfo && nextInfo.start !== null && (
                <span class="exam-hero-days-badge">
                  {nextInfo.month}月{nextInfo.day}日 · {nextInfo.weekday}
                </span>
              )}
            </div>

            <h2 class="exam-hero-course">{nextExam.ex.course}</h2>
            {nextExam.ex.examName && <div class="exam-hero-exam-name">{nextExam.ex.examName}</div>}
            <div class="exam-hero-meta">
              <div class="exam-hero-meta-row">
                <Clock size={14} />
                <span>{nextInfo?.clock ? `${nextInfo.month}月${nextInfo.day}日 ${nextInfo.clock}` : (nextExam.ex.time || '时间待定')}</span>
              </div>
              <div class="exam-hero-meta-row">
                <MapPin size={14} />
                <span>{[nextExam.ex.campus, nextExam.ex.place].filter(Boolean).join(' · ') || '地点待教务公布'}</span>
                {nextExam.ex.seat && <span> · 座位 {nextExam.ex.seat}</span>}
              </div>
            </div>

            <div class="exam-hero-foot">
              <span class="exam-hero-account">
                {accounts.teaching.connected
                  ? `教务已连接 · ${accounts.teaching.account || '已同步账号'}`
                  : '未连接教务 · 同步可获取最新考场与座位'}
              </span>
              {accounts.teaching.connected && upcoming.length > 1 && (
                <span class="exam-hero-account">另有 {upcoming.length - 1} 场待考</span>
              )}
            </div>
          </section>
        ) : (
          <section class="exam-hero" aria-label="考试状态">
            <div class="exam-hero-empty">
              <span class="exam-hero-empty-ico"><CalendarClock size={24} /></span>
              <div>
                <h2>{state.exams.length ? '近期暂无未结束的考试' : '暂无已发布的考试安排'}</h2>
                <p>{state.exams.length ? '已结束的考试已折叠在下方，可展开查看。' : '教务发布考试时间、考场与座位号后可同步查看。'}</p>
              </div>
            </div>
            <div class="exam-hero-foot">
              <span class="exam-hero-account">
                {accounts.teaching.connected
                  ? `教务已连接 · ${accounts.teaching.account || '已同步账号'}`
                  : '未连接教务系统'}
              </span>
            </div>
          </section>
        )}

        {!accounts.teaching.connected && (
          <div style={{ marginBottom: 18 }}>
            <button
              type="button"
              class="btn primary full exam-hero-login"
              onClick={onOpenTeachingLogin}
              disabled={busy}
            >
              <LogIn size={16} />
              登录教务同步考试
            </button>
          </div>
        )}

        {upcoming.length > 0 && (
          <section aria-label="未结束考试">
            <div class="exam-section-head">
              <h2>{nextExam ? '考试票夹' : '时间待定'}</h2>
              <span>共 {upcoming.length} 场</span>
            </div>
            <div class="exam-ticket-list">
              {upcoming.map(item => renderTicket(item, false))}
            </div>
          </section>
        )}

        {past.length > 0 && (
          <section class="exam-past-section" aria-label="已结束考试">
            <button
              type="button"
              class="exam-past-toggle"
              aria-expanded={pastOpen}
              onClick={() => setPastOpen(v => !v)}
            >
              <span>已结束 {past.length} 场</span>
              <ChevronDown size={16} class="chev" />
            </button>
            <div class={`fold-wrap ${pastOpen ? 'open' : ''}`}>
              <div class="fold-inner">
                <div class="exam-ticket-list exam-past-list">
                  {past.map(item => renderTicket(item, true))}
                </div>
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
