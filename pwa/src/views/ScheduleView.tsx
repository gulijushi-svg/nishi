import { useMemo, useRef, useState } from 'preact/hooks'
import { ChevronLeft, ChevronRight, Plus, RefreshCw, SlidersHorizontal } from 'lucide-preact'
import { addDays, courseGroups, coursesOn, dateKey, monday, weekOf, weekday } from '../../calendar.js'
import { currentWeek } from '../../data.js'
import { buildCourseColorMap } from '../theme'
import { useMinute } from '../useMinute'
import { BottomSheet } from '../components/BottomSheet'
import { Segmented } from '../components/Primitives'
import type { AppState, CourseBlock } from '../types'

const DAYS = '一二三四五六日'
const MONTH_EN = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const ROW_H = 54

function prettyShort(d: string) { return `${+d.slice(5, 7)}月${+d.slice(-2)}日` }

const courseWords = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
  : null

function WeekCourseName({ name }: { name: string }) {
  const match = name.match(/^([\u4e00-\u9fff]{4,8})(（.）)?$/u)
  if (!courseWords || !match) return <strong>{name}</strong>
  const words = Array.from(courseWords.segment(match[1]), item => item.segment)
  if (match[2]) words.push(match[2])
  if (words.length > 4 || words.some(w => w.length < 2 || w.length > 3)) return <strong>{name}</strong>
  return <strong class="word-wrap">{words.map((word, i) => i ? [<wbr />, word] : word)}</strong>
}

function compactPlace(place: string, tight: boolean, single: boolean) {
  const text = place.trim().replace(/\s+/g, ' ')
  const room = text.match(/[A-Z]?[-－]?\d{2,4}[A-Z]?(?=室?$)/i)?.[0]
  if (single && room) return room
  if (!tight) return text
  const short = text.replace(/楼\s*/g, ' ').trim()
  if (room && short.length > 9) return room
  return short.replace(/([a-z0-9])-(?=\d)/ig, '$1‑')
}

function nowLineOffset(periods: { start: string; end: string }[], now: Date): number | null {
  const m = now.getHours() * 60 + now.getMinutes()
  const toMin = (s: string) => { const [h, mm] = s.split(':').map(Number); return h * 60 + mm }
  for (let i = 0; i < periods.length; i++) {
    const a = toMin(periods[i].start)
    const b = toMin(periods[i].end)
    if (m >= a && m < b) return i * ROW_H + ((m - a) / Math.max(1, b - a)) * ROW_H
    if (i > 0 && m >= toMin(periods[i - 1].end) && m < a) return i * ROW_H
  }
  return null
}

export function ScheduleView({
  state,
  week,
  onWeekChange,
  onToggleWeekend,
  onSelectCourse,
  onAddAt,
  onSyncSchedule,
  onOpenTerm,
}: {
  state: AppState
  week: number
  onWeekChange: (w: number) => void
  onToggleWeekend: () => void
  onSelectCourse: (c: CourseBlock, idx: number) => void
  onAddAt: (dayOfWeek: number, startPeriod: number) => void
  onSyncSchedule: () => Promise<void>
  onOpenTerm: () => void
}) {
  const [mode, setMode] = useState<'week' | 'agenda' | 'month'>('week')
  const now = useMinute()
  const today = dateKey(now)
  const [syncing, setSyncing] = useState(false)
  const [conflict, setConflict] = useState<CourseBlock[]>([])
  const sync = async () => {
    if (syncing) return
    setSyncing(true)
    try { await onSyncSchedule() } finally { setSyncing(false) }
  }
  const [selectedDay, setSelectedDay] = useState(today)
  const [monthCursor, setMonthCursor] = useState(() => ({ year: +today.slice(0, 4), month: +today.slice(5, 7) }))

  const swipeStart = useRef<Touch | null>(null)
  const colorMap = useMemo(() => buildCourseColorMap(state.courses), [state.courses])

  const weekStart = addDays(state.termStart, (week - 1) * 7)
  const weekEnd = addDays(weekStart, 6)
  const dayCount = state.showWeekend ? 7 : 5
  const isCurrent = week === weekOf(state.termStart, today)
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const visibleDates = weekDays.slice(0, dayCount)
  const emptyWeek = weekDays.every(d => !coursesOn(state, d).length)
  const selectDate = (date: string) => {
    setSelectedDay(date)
    setMonthCursor({ year: +date.slice(0, 4), month: +date.slice(5, 7) })
    onWeekChange(currentWeek(state, date))
  }
  const nowPx = nowLineOffset(state.periods, now)
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`

  const onTouchStart = (e: TouchEvent) => { swipeStart.current = e.touches.length === 1 ? e.touches[0] : null }
  const onTouchEnd = (e: TouchEvent) => {
    if (swipeStart.current === null) return
    const { clientX, clientY } = swipeStart.current
    swipeStart.current = null
    const dx = e.changedTouches[0].clientX - clientX
    if (Math.abs(dx) < 55 || Math.abs(dx) < Math.abs(e.changedTouches[0].clientY - clientY)) return
    if (dx < 0 && week < state.weekCount) onWeekChange(week + 1)
    if (dx > 0 && week > 1) onWeekChange(week - 1)
  }

  const monthDays = useMemo(() => {
    const first = `${monthCursor.year}-${String(monthCursor.month).padStart(2, '0')}-01`
    const start = monday(first)
    return Array.from({ length: 42 }, (_, i) => {
      const d = addDays(start, i)
      return {
        date: d,
        inMonth: +d.slice(5, 7) === monthCursor.month,
        count: coursesOn(state, d).length,
      }
    })
  }, [monthCursor, state])

  const shiftMonth = (delta: number) => {
    selectDate(dateKey(new Date(monthCursor.year, monthCursor.month - 1 + delta, 1)))
  }

  const isMonth = mode === 'month'
  const changePeriod = (delta: number) => isMonth ? shiftMonth(delta) : onWeekChange(week + delta)
  const showToday = isMonth ? selectedDay !== today : !isCurrent && week !== currentWeek(state, today)

  const modeToolbar = (
    <div class="sched-toolbar">
      <div style={{ flex: 1, minWidth: 0 }}>
        <Segmented
          value={mode}
          onChange={value => {
            if (value === 'month' && weekOf(state.termStart, selectedDay) !== week) {
              selectDate(isCurrent ? today : weekStart)
            }
            setMode(value)
          }}
          options={[
            { value: 'week', label: '周课表' },
            { value: 'agenda', label: '日程' },
            { value: 'month', label: '月历' },
          ]}
        />
      </div>
      {mode === 'week' && (
        <button type="button" class="day-toggle" aria-label={state.showWeekend ? '隐藏周末，切换到 5 天' : '显示周末，切换到 7 天'} onClick={onToggleWeekend}>
          {state.showWeekend ? '7 天' : '5 天'}
        </button>
      )}
    </div>
  )

  return (
    <div class="tab-view schedule">
      {/* 移动端：钟楼尖顶湖畔天光顶幅 */}
      <header class="tab-horizon sched-horizon mobile-only">
        <div class="sched-top-bar">
          <div class="wk-nav">
            <h1 aria-live="polite">{isMonth ? `${monthCursor.month} 月` : `第 ${week} 周`}</h1>
            <button type="button" class="icon-circle" disabled={!isMonth && week <= 1}
              onClick={() => changePeriod(-1)} aria-label={isMonth ? '上个月' : '上一周'}><ChevronLeft size={18} /></button>
            <button type="button" class="icon-circle" disabled={!isMonth && week >= state.weekCount}
              onClick={() => changePeriod(1)} aria-label={isMonth ? '下个月' : '下一周'}><ChevronRight size={18} /></button>
            <span class="wk-range">
              {isMonth ? `${monthCursor.year} 年` : `${prettyShort(weekStart)} – ${prettyShort(weekEnd)}`}
              {showToday && <button type="button" class="sky-reset" onClick={() => selectDate(today)}>{isMonth ? '今天' : '本周'}</button>}
            </span>
          </div>
          <div class="sched-actions">
            <button type="button" class="icon-circle" onClick={sync} disabled={syncing} aria-label="同步教务课表"><RefreshCw size={16} class={syncing ? 'spin' : ''} /></button>
            <button type="button" class="icon-circle" onClick={onOpenTerm} aria-label="学期与作息"><SlidersHorizontal size={16} /></button>
            <button type="button" class="icon-circle add-sky" onClick={() => onAddAt(weekday(isMonth ? selectedDay : today), 1)} aria-label="添加课程"><Plus size={18} /></button>
          </div>
        </div>
      </header>

      <div class="horizon-sheet sheet-tight">
        {/* 桌面端：单行三段顶栏 */}
        <div class="sched-desktop-bar">
          <div class="wk-nav">
            <h1>{isMonth ? `${monthCursor.month} 月` : `第 ${week} 周`}</h1>
            <button type="button" class="icon-circle" disabled={!isMonth && week <= 1}
              onClick={() => changePeriod(-1)} aria-label={isMonth ? '上个月' : '上一周'}><ChevronLeft size={18} /></button>
            <button type="button" class="icon-circle" disabled={!isMonth && week >= state.weekCount}
              onClick={() => changePeriod(1)} aria-label={isMonth ? '下个月' : '下一周'}><ChevronRight size={18} /></button>
            <span class="wk-range">
              {isMonth ? `${monthCursor.year} 年` : `${prettyShort(weekStart)} – ${prettyShort(weekEnd)}`}
              {showToday && <button type="button" class="btn-text" onClick={() => selectDate(today)}>{isMonth ? '今天' : '本周'}</button>}
            </span>
          </div>
          {modeToolbar}
          <div class="sched-actions">
            <button type="button" class="icon-circle" onClick={sync} disabled={syncing} aria-label="同步教务课表"><RefreshCw size={17} class={syncing ? 'spin' : ''} /></button>
            <button type="button" class="icon-circle" onClick={onOpenTerm} aria-label="学期与作息"><SlidersHorizontal size={17} /></button>
            <button type="button" class="icon-circle add-desk" onClick={() => onAddAt(weekday(isMonth ? selectedDay : today), 1)} aria-label="添加课程"><Plus size={18} /></button>
          </div>
        </div>

        <div class="sched-mobile-toolbar">{modeToolbar}</div>

        {mode === 'week' && (
          <div class="wk-wrap" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} onTouchCancel={() => { swipeStart.current = null }}>
            <div class="wk-head" style={{ gridTemplateColumns: `var(--gutter) repeat(${dayCount}, minmax(0, 1fr))` }}>
              <div class="wk-corner">
                <strong>{+weekStart.slice(5, 7)}</strong>
                <span>{MONTH_EN[+weekStart.slice(5, 7) - 1]}</span>
              </div>
              {visibleDates.map((d, i) => {
                const isToday = d === today
                return (
                  <div key={d} class={`wk-day ${isToday ? 'today' : ''} ${i >= 5 ? 'weekend' : ''}`}>
                    <div class="wk-day-pill">
                      <strong>{isToday ? '今' : DAYS[i]}</strong>
                      <span>{+d.slice(-2)}</span>
                    </div>
                  </div>
                )
              })}
            </div>

            <div class="wk-body" style={{ gridTemplateColumns: `var(--gutter) repeat(${dayCount}, minmax(0, 1fr))` }}>
              <div class="wk-gutter">
                {state.periods.map((p, i) => (
                  <div key={i} class="wk-period">
                    <strong>{i + 1}</strong>
                    <span>{p.start}</span>
                  </div>
                ))}
              </div>

              {visibleDates.map((d, dayIdx) => {
                const list = coursesOn(state, d) as CourseBlock[]
                const isToday = d === today
                return (
                  <div key={d} class={`wk-col ${isToday ? 'today' : ''}`}>
                    {state.periods.map((_, pIdx) => (
                      <button
                        key={pIdx}
                        type="button"
                        class="wk-cell"
                        disabled={list.some(c => c.startPeriod <= pIdx + 1 && c.endPeriod >= pIdx + 1)}
                        aria-label={`周${DAYS[dayIdx]}第${pIdx + 1}节添加课程`}
                        onClick={() => onAddAt(dayIdx + 1, pIdx + 1)}
                      />
                    ))}
                    {courseGroups(list).map(({ items, startPeriod, endPeriod }, ci) => {
                      const c: CourseBlock = items[0]
                      const clash = items.length > 1
                      const pal = colorMap.get(c.name) || {
                        bg: '#dbeafe', title: '#1e3a8a', body: '#1e40af', dot: '#2563eb',
                        darkBg: '#1c2c46', darkTitle: '#dbeafe',
                      }
                      const top = (startPeriod - 1) * ROW_H + 2
                      const height = (endPeriod - startPeriod + 1) * ROW_H - 4
                      const current = isToday && clock >= state.periods[startPeriod - 1]?.start && clock < state.periods[endPeriod - 1]?.end
                      const description = items.map((item: CourseBlock) => [item.name, item.place].filter(Boolean).join(' · ')).join(' / ')
                      return (
                        <button
                          key={`${c.name}-${ci}`}
                          type="button"
                          class={`wk-card ${clash ? 'conflict' : ''} ${startPeriod === endPeriod ? 'single' : ''} ${current ? 'current' : ''}`}
                          aria-label={`${clash ? '课程冲突，' : ''}${description}，周${DAYS[dayIdx]}第${startPeriod}至${endPeriod}节`}
                          title={description}
                          style={{
                            top,
                            height,
                            '--card-fill': pal.bg,
                            '--card-text': pal.title,
                            '--card-accent': pal.dot,
                            '--card-dark-bg': pal.darkBg || '#1c2c46',
                            '--card-dark-text': pal.darkTitle || '#dbeafe',
                          }}
                          onClick={() => clash ? setConflict(items) : onSelectCourse(c, state.courses.indexOf(c))}
                        >
                          <WeekCourseName name={c.name} />
                          {clash ? <span>冲突 ×{items.length}</span> : c.place && (
                            <span>{compactPlace(c.place, state.showWeekend, startPeriod === endPeriod)}</span>
                          )}
                        </button>
                      )
                    })}
                    {isToday && nowPx !== null && <div class="now-line" style={{ top: `${nowPx}px` }} />}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        <BottomSheet open={conflict.length > 0} title="课程时间冲突" onClose={() => setConflict([])}>
          {conflict.map((course, i) => (
            <button type="button" key={i} class="agenda-row" onClick={() => {
              setConflict([])
              onSelectCourse(course, state.courses.indexOf(course))
            }}>
              <span class="agenda-bar" style={{ background: colorMap.get(course.name)?.dot }} />
              <span class="body"><strong>{course.name}</strong>
                <small>第 {course.startPeriod}–{course.endPeriod} 节 · {course.place || '未填教室'}</small>
              </span>
              <ChevronRight size={18} />
            </button>
          ))}
        </BottomSheet>

        {mode === 'agenda' && (
          <div>
            {emptyWeek && <div class="empty-box">本周没有课程安排</div>}
            {!emptyWeek && weekDays.map((d, i) => {
              const list = coursesOn(state, d) as CourseBlock[]
              if (!list.length && d !== today) return null
              return (
                <div key={d}>
                  <div class={`agenda-day-head ${d === today ? 'today' : ''}`}>
                    <strong>星期{DAYS[i]} · {prettyShort(d)}</strong>
                    <span>{d === today ? '今天' : `第 ${weekOf(state.termStart, d)} 周`}</span>
                  </div>
                  {list.length ? list.map((c, ci) => {
                    const pal = colorMap.get(c.name)
                    return (
                      <button
                        key={ci}
                        type="button"
                        class="agenda-row"
                        onClick={() => onSelectCourse(c, state.courses.indexOf(c))}
                      >
                        <span class="agenda-bar" style={{ background: pal?.dot || 'var(--accent)' }} />
                        <span class="body">
                          <strong>{c.name}</strong>
                          <small>{[c.place, c.teacher].filter(Boolean).join(' · ') || `第 ${c.startPeriod}–${c.endPeriod} 节`}</small>
                        </span>
                        <span class="agenda-time">
                          {state.periods[c.startPeriod - 1]?.start}
                          <small>{state.periods[c.endPeriod - 1]?.end}</small>
                        </span>
                      </button>
                    )
                  }) : (
                    <p style={{ color: 'var(--ink-muted)', fontSize: 13.5, padding: '12px 2px' }}>今天没有课程安排</p>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {mode === 'month' && (
          <div style={{ display: 'grid', gap: 16 }}>
            <div class="month-grid">
              {Array.from(DAYS).map(ch => <div key={ch} class="month-wd">{ch}</div>)}
              {monthDays.map(cell => (
                <button
                  key={cell.date}
                  type="button"
                  class={`month-cell ${cell.inMonth ? '' : 'dim'} ${cell.date === today ? 'today' : ''} ${cell.date === selectedDay ? 'selected' : ''}`}
                  aria-label={`${prettyShort(cell.date)}，${cell.count} 堂课`}
                  aria-pressed={cell.date === selectedDay}
                  onClick={() => selectDate(cell.date)}
                >
                  <span>{+cell.date.slice(-2)}</span>
                  <span class="month-dots">
                    {Array.from({ length: Math.min(3, cell.count) }, (_, k) => <i key={k} />)}
                  </span>
                </button>
              ))}
            </div>

            <div>
              <div class="agenda-day-head today">
                <strong>{prettyShort(selectedDay)} · 周{DAYS[weekday(selectedDay) - 1]}</strong>
                <span>{coursesOn(state, selectedDay).length} 堂课</span>
              </div>
              {(coursesOn(state, selectedDay) as CourseBlock[]).map((c, ci) => {
                const pal = colorMap.get(c.name)
                return (
                  <button key={ci} type="button" class="agenda-row" onClick={() => onSelectCourse(c, state.courses.indexOf(c))}>
                    <span class="agenda-bar" style={{ background: pal?.dot || 'var(--accent)' }} />
                    <span class="body"><strong>{c.name}</strong><small>{[c.place, c.teacher].filter(Boolean).join(' · ')}</small></span>
                    <span class="agenda-time">{state.periods[c.startPeriod - 1]?.start}<small>{state.periods[c.endPeriod - 1]?.end}</small></span>
                  </button>
                )
              })}
              {!coursesOn(state, selectedDay).length && <p class="empty-box" style={{ padding: '18px 0' }}>这一天没有课程安排</p>}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
