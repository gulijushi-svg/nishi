// 桌面端左侧全景固定湖畔天光画布（>=960px）：常驻实时课程遥测、钟楼天光进度轴与毛玻璃导航。
import { useMemo, useState } from 'preact/hooks'
import {
  ArrowRight, BookOpen, Calendar, Clock3, Home, KeyRound, MapPin, Moon, Palette, Sun, User,
} from 'lucide-preact'
import { addDays, coursesOn, dateKey, nextCourse, weekOf, weekday } from '../../calendar.js'
import { useMinute } from '../useMinute'
import { BrandLogo } from './BrandLogo'
import { SunArc, findCourseAtMinute, fmtMinutes } from './SunArc'
import type { AppState, CourseBlock, RootTab, SubRoute } from '../types'

const DAYS = '一二三四五六日'
const pretty = (d: string) => `${+d.slice(5, 7)}月${+d.slice(-2)}日`

export function HorizonRail({
  state,
  tab,
  sub,
  isDark,
  onOpenTab,
  onOpenSub,
  onSelectCourse,
  onOpenSchedule,
  onToggleTheme,
}: {
  state: AppState
  tab: RootTab
  sub: SubRoute
  isDark: boolean
  onOpenTab: (t: RootTab) => void
  onOpenSub: (s: Exclude<SubRoute, null>) => void
  onSelectCourse: (c: CourseBlock) => void
  onOpenSchedule: (date: string) => void
  onToggleTheme: () => void
}) {
  const now = useMinute()
  const today = dateKey(now)
  const nowMinutes = now.getHours() * 60 + now.getMinutes()
  const wk = weekOf(state.termStart, today)
  const weekText = wk < 1 ? '尚未开学' : wk > state.weekCount ? '学期已结束' : `第 ${wk} 周`
  const todayCourses = useMemo(() => coursesOn(state, today) as CourseBlock[], [state, today])
  const next = useMemo(() => nextCourse(state, now), [state, now])
  const active = next?.status === 'active'
  const start = (c: CourseBlock) => state.periods[c.startPeriod - 1]?.start
  const end = (c: CourseBlock) => state.periods[c.endPeriod - 1]?.end
  const dateLabel = (d: string) => d === today ? '今天' : d === addDays(today, 1) ? '明天' : pretty(d)
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const allTodayEnded = todayCourses.length > 0 && todayCourses.every(c => clock >= (end(c) || ''))

  const [scrubMin, setScrubMin] = useState<number | null>(null)
  const preview = useMemo(() => {
    if (scrubMin === null) return null
    return findCourseAtMinute(todayCourses, state.periods, scrubMin)
  }, [scrubMin, todayCourses, state.periods])

  const shownCourse = scrubMin !== null ? (preview?.active || preview?.next || null) : (next?.course || null)

  return (
    <aside class="horizon-rail" data-tab={tab} aria-label="主导航与实时天光">
      <div class="rail-top">
        <div class="rail-brand">
          <BrandLogo label="泥石" />
          <div>
            <span>泥石</span>
            <small>{pretty(today)} 周{DAYS[weekday(today) - 1]} · {weekText}</small>
          </div>
        </div>
        <button type="button" class="sky-icon-btn" onClick={onToggleTheme} aria-label="切换深浅色">
          {isDark ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </div>

      <div class="rail-telemetry-wrap">
        <button
          type="button"
          class="sky-telemetry"
          onClick={() => shownCourse ? onSelectCourse(shownCourse) : onOpenSchedule(today)}
        >
          {scrubMin !== null ? (
            <>
              <span class="sky-kicker preview">
                <i />{preview?.active ? `预演 ${fmtMinutes(scrubMin)} · 上课中` : preview?.next ? `预演 ${fmtMinutes(scrubMin)} · 空档` : `预演 ${fmtMinutes(scrubMin)} · 已结课`}
              </span>
              <strong class="sky-course-name">
                {preview?.active ? preview.active.name : preview?.next ? `下节 · ${preview.next.name}` : '此时段无课'}
              </strong>
              <div class="sky-time-row">
                <span class="sky-clock">{preview?.active ? start(preview.active) : fmtMinutes(scrubMin)}</span>
                {preview?.active?.place && <span class="sky-room-badge"><MapPin size={12} />{preview.active.place}</span>}
              </div>
              <span class="sky-sub">
                {preview?.active
                  ? `第 ${preview.active.startPeriod}–${preview.active.endPeriod} 节 · ${end(preview.active)} 下课`
                  : preview?.next ? `${start(preview.next)} 上课 · ${preview.next.place || '查看课表'}` : '点击「回到此刻」恢复'}
              </span>
            </>
          ) : (
            <>
              <span class="sky-kicker">
                <i />
                {active ? '正在上课 · 距离下课'
                  : next ? (next.minutes < 60 ? `${next.minutes} 分钟后上课` : `下一节 · ${dateLabel(next.date)} 周${DAYS[weekday(next.date) - 1]}`)
                  : '今日课程安排'}
              </span>
              <strong class="sky-course-name" title={next?.course.name}>
                {next?.course.name || (state.courses.length ? '接下来没有课' : '还没有课表')}
              </strong>
              <div class="sky-time-row">
                <span class="sky-clock">{active && next ? `${next.minutes} 分` : next ? start(next.course) : clock}</span>
                {next?.course.place && <span class="sky-room-badge"><MapPin size={12} />{next.course.place}</span>}
              </div>
              <span class="sky-sub">
                {next ? (
                  <><Clock3 size={13} />第 {next.course.startPeriod}–{next.course.endPeriod} 节 · {end(next.course)} 下课</>
                ) : (
                  <>{state.courses.length ? '查看周课表' : '同步或添加课程'}<ArrowRight size={13} /></>
                )}
              </span>
            </>
          )}
        </button>

        {todayCourses.length > 0 && (
          <SunArc
            courses={todayCourses}
            periods={state.periods}
            nowMinutes={nowMinutes}
            scrubMinutes={scrubMin}
            allEnded={allTodayEnded}
            onScrub={setScrubMin}
            onReset={() => setScrubMin(null)}
          />
        )}
      </div>

      <nav class="rail-nav-box" aria-label="页面切换">
        {([
          ['home', '首页', Home],
          ['schedule', '日程', Calendar],
          ['study', '学习', BookOpen],
          ['profile', '我的', User],
        ] as const).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            class={`rail-btn ${!sub && tab === id ? 'active' : ''}`}
            aria-current={!sub && tab === id ? 'page' : undefined}
            onClick={() => openTabSafe(onOpenTab, id)}
          >
            <Icon size={17} strokeWidth={1.9} /><span>{label}</span>
          </button>
        ))}

        <div class="rail-foot-row">
          <button type="button" class={`rail-btn ${sub === 'appearance' ? 'active' : ''}`} onClick={() => onOpenSub('appearance')}>
            <Palette size={15} /><span>主题</span>
          </button>
          <button type="button" class={`rail-btn ${sub === 'accounts' ? 'active' : ''}`} onClick={() => onOpenSub('accounts')}>
            <KeyRound size={15} /><span>账户</span>
          </button>
        </div>
      </nav>
    </aside>
  )
}

function openTabSafe(fn: (t: RootTab) => void, id: RootTab) {
  fn(id)
}
