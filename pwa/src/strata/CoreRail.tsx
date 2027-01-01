// 桌面端左栏：今天从早到晚的一根岩芯，纵轴是真实时间，底部基岩是导航。
import { useMemo } from 'preact/hooks'
import { BookOpen, Calendar, Home, KeyRound, Moon, Palette, Sun, User } from 'lucide-preact'
import { coursesOn, dateKey, weekday } from '../../calendar.js'
import { BrandLogo } from '../components/BrandLogo'
import { buildCourseColorMap } from '../theme'
import type { AppState, CourseBlock, RootTab, SubRoute } from '../types'
import { prettyDate, weekLabel } from '../useHomeToday'
import { useMinute } from '../useMinute'
import { Band, Bedding } from './Band'
import { dayStrata, toMinutes } from './geology'

const TABS = [['home', '首页', Home], ['schedule', '日程', Calendar], ['study', '学习', BookOpen], ['profile', '我的', User]] as const

export function CoreRail({ state, tab, sub, isDark, onOpenTab, onOpenSub, onSelectCourse, onOpenSchedule, onToggleTheme }: {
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
  const colors = useMemo(() => buildCourseColorMap(state.courses, 'strata'), [state.courses])
  const layers = dayStrata(coursesOn(state, today) as CourseBlock[], state.periods, nowMinutes)

  const from = Math.floor(toMinutes(state.periods[0].start) / 60) * 60
  const to = Math.ceil(toMinutes(state.periods[state.periods.length - 1].end) / 60) * 60
  const at = (min: number) => `${(min - from) / (to - from) * 100}%`
  const hours = Array.from({ length: Math.floor((to - from) / 120) + 1 }, (_, i) => from / 60 + i * 2)
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`

  return (
    <aside class="st-rail" aria-label="主导航与今日岩芯">
      <div class="st-rail-top">
        <BrandLogo label="泥石" />
        <div><strong>泥石</strong><small>{prettyDate(today)}　周{'一二三四五六日'[weekday(today) - 1]}　{weekLabel(state, today)}</small></div>
        <button type="button" class="st-tool is-icon" onClick={onToggleTheme} aria-label="切换深浅色">{isDark ? <Sun size={17} /> : <Moon size={17} />}</button>
      </div>

      <div class="st-drill">
        <div class="st-depth" aria-hidden="true">
          {hours.map(h => <span key={h} style={{ top: at(h * 60) }}>{h}</span>)}
        </div>
        <div class="st-drill-core">
          {layers.length === 0 && (
            <button type="button" class="st-drill-rest" onClick={() => onOpenSchedule(today)}>{state.courses.length ? '今天没有课' : '还没有课表'}</button>
          )}
          {layers.map(l => (
            <div
              key={`${l.start}${l.course.name}`}
              class={`st-slab is-${l.phase}`}
              style={{ top: at(toMinutes(l.start)), height: `calc(${at(from + toMinutes(l.end) - toMinutes(l.start))} + 1px)` }}
            >
              <Band
                seed={`${l.course.name}${l.course.startPeriod}`}
                color={colors.get(l.course.name)}
                label={`${l.start} 至 ${l.end}，${l.course.name}${l.course.place ? `，${l.course.place}` : ''}`}
                onClick={() => onSelectCourse(l.course)}
              >
                <strong>{l.course.name}</strong>
                <small>{[l.start, l.course.place].filter(Boolean).join('　')}</small>
              </Band>
            </div>
          ))}
        </div>
        {nowMinutes >= from && nowMinutes <= to && (
          <div class="st-now" style={{ top: at(nowMinutes) }} aria-hidden="true"><span>{clock}</span></div>
        )}
      </div>

      <nav class="st-bedrock" aria-label="页面切换">
        <Bedding seed="bedrock-rail" />
        {TABS.map(([id, label, Icon]) => {
          const on = !sub && tab === id
          return (
            <button key={id} type="button" class={on ? 'on' : ''} aria-current={on ? 'page' : undefined} onClick={() => onOpenTab(id)}>
              <Icon size={19} strokeWidth={1.9} /><span>{label}</span>
            </button>
          )
        })}
        <button type="button" class={`is-minor ${sub === 'appearance' ? 'on' : ''}`} onClick={() => onOpenSub('appearance')}><Palette size={16} /><span>外观</span></button>
        <button type="button" class={`is-minor ${sub === 'accounts' ? 'on' : ''}`} onClick={() => onOpenSub('accounts')}><KeyRound size={16} /><span>账户</span></button>
      </nav>
    </aside>
  )
}
