// 钟楼天光进度轴（Sun-Arc Scrubber）：在 08:10–21:05 间可视化今日课程段与当前时刻，支持滑扫预演全天日程。
import type { CourseBlock } from '../types'

const DAY_START = 8 * 60 + 10   // 08:10
const DAY_END = 21 * 60 + 5     // 21:05
const DAY_SPAN = DAY_END - DAY_START

export function toMinutes(hhmm?: string): number {
  if (!hhmm) return DAY_START
  const [h, m] = hhmm.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

export function fmtMinutes(m: number): string {
  const clamped = Math.max(DAY_START, Math.min(DAY_END, Math.round(m)))
  const hh = Math.floor(clamped / 60)
  const mm = clamped % 60
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

export function clampDayRatio(minutes: number): number {
  return Math.max(0, Math.min(1, (minutes - DAY_START) / DAY_SPAN))
}

export function findCourseAtMinute(
  courses: CourseBlock[],
  periods: { start: string; end: string }[],
  minutes: number,
): { active: CourseBlock | null; next: CourseBlock | null } {
  const sorted = [...courses].sort((a, b) => a.startPeriod - b.startPeriod)
  let active: CourseBlock | null = null
  let next: CourseBlock | null = null
  for (const c of sorted) {
    const s = toMinutes(periods[c.startPeriod - 1]?.start)
    const e = toMinutes(periods[c.endPeriod - 1]?.end)
    if (minutes >= s && minutes <= e) { active = c; break }
    if (!next && s > minutes) next = c
  }
  return { active, next }
}

export function SunArc({
  courses,
  periods,
  nowMinutes,
  scrubMinutes,
  allEnded = false,
  onScrub,
  onReset,
}: {
  courses: CourseBlock[]
  periods: { start: string; end: string }[]
  nowMinutes: number
  scrubMinutes: number | null
  allEnded?: boolean
  onScrub: (minutes: number) => void
  onReset: () => void
}) {
  const displayMin = scrubMinutes ?? nowMinutes
  const ratio = clampDayRatio(displayMin)
  const liveRatio = clampDayRatio(nowMinutes)
  const scrubbing = scrubMinutes !== null

  const segments = courses.map((c, idx) => {
    const s = clampDayRatio(toMinutes(periods[c.startPeriod - 1]?.start))
    const e = clampDayRatio(toMinutes(periods[c.endPeriod - 1]?.end))
    return { idx, left: s * 100, width: Math.max(2.5, (e - s) * 100), name: c.name }
  })

  return (
    <div class={`sun-arc ${scrubbing ? 'scrubbing' : ''}`}>
      <div class="sun-arc-head">
        <span>早</span>
        <span class="sun-arc-mid">
          {scrubbing ? (
            <>
              预演 {fmtMinutes(displayMin)}
              <button type="button" class="sun-reset" onClick={onReset}>回到此刻</button>
            </>
          ) : allEnded ? (
            '今日课程已结束 · 滑动回顾'
          ) : (
            `今日进度 · ${fmtMinutes(nowMinutes)}`
          )}
        </span>
        <span>晚</span>
      </div>
      <div class="sun-arc-track-wrap">
        <div class="sun-arc-rail" aria-hidden="true">
          <span class="sun-arc-elapsed" style={{ width: `${ratio * 100}%` }} />
          {segments.map(seg => (
            <span key={seg.idx} class="sun-arc-seg" style={{ left: `${seg.left}%`, width: `${seg.width}%` }} />
          ))}
          {scrubbing && <span class="sun-arc-live-pin" style={{ left: `${liveRatio * 100}%` }} />}
          <span class="sun-arc-beacon" style={{ left: `${ratio * 100}%` }} />
        </div>
        <input
          type="range"
          class="sun-arc-input"
          min={DAY_START}
          max={DAY_END}
          step={5}
          value={Math.max(DAY_START, Math.min(DAY_END, Math.round(displayMin)))}
          aria-label="滑动预览今日各时段课程与校园天光"
          aria-valuetext={fmtMinutes(displayMin)}
          onInput={e => onScrub(Number((e.target as HTMLInputElement).value))}
        />
      </div>
    </div>
  )
}
