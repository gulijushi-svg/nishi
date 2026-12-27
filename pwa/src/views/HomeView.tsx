import { BrandLogo } from '../components/BrandLogo'
import { useMemo, useState } from 'preact/hooks'
import {
  ArrowRight, Bell, CalendarClock, Check, ChevronDown, ChevronRight, ChevronUp,
  Clock3, Compass, DoorOpen, Droplets, FlaskConical, GraduationCap, MapPin, Megaphone, Package,
  Plus, Sun, Trophy, WashingMachine, Zap,
} from 'lucide-preact'
import { addDays, coursesOn, dateKey, nextCourse, weekOf, weekday } from '../../calendar.js'
import { summarizeGrades } from '../../grades.js'
import { useMinute } from '../useMinute'
import { buildCourseColorMap } from '../theme'
import { SunArc, clampDayRatio, findCourseAtMinute, fmtMinutes } from '../components/SunArc'
import type { AccountsSummary, Announcement, AppState, CourseBlock, CourseNote, SubRoute } from '../types'
import '../styles/home.css'

const DAYS = '一二三四五六日'
const pretty = (d: string) => `${+d.slice(5, 7)}月${+d.slice(-2)}日`
const fmtMin = (secs: number) => `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`
const readKey = 'nishi.pwa.readAnnouncement'

function compactDeviceLabel(raw: string): string {
  const s = String(raw || '').trim()
  if (!s || s.length <= 6) return s
  const m = /^([^从第东南西北（(]{2,6}(?:[一二三四五六七八九十\d]+[楼层]|大厅|宿舍))/.exec(s)
  if (m) return m[1]
  return `${s.slice(0, 5)}…`
}

type HomeProps = {
  state: AppState
  accounts: AccountsSummary
  announcement: Announcement | null
  waterSummary: { activeSec: number; deviceName: string }
  washSummary: { freeCount: number | null }
  onOpenSchedule: (date: string) => void
  onSelectCourse: (c: CourseBlock) => void
  onAddNote: () => void
  onEditNote: (n: CourseNote, idx: number) => void
  onToggleNote: (idx: number) => void
  onToggleTaskDone: (key: string) => void
  onStudy: () => void
  onOpenSub: (sub: Exclude<SubRoute, null>) => void
  onOpenAnnouncement: (ann: Announcement) => void
  onOpenDemoSheet: () => void
}

function LiveUtilities({ state, accounts, waterSummary, washSummary, onOpenSub }: HomeProps) {
  const [expanded, setExpanded] = useState(false)
  const gradeSum = useMemo(() => summarizeGrades(state.grades), [state.grades])
  const room = state.electricity.rooms[0]
  const low = Boolean(room && room.remainingKwh < (state.electricity.threshold ?? 15))
  const parcels = state.parcels.filter(p => p.status === '待取件')
  const tasks = state.notices.tasks.filter(t => !state.doneTaskKeys.includes(t.key))

  const rawLinks = [
    {
      id: 'electricity' as const, Icon: Zap, name: '宿舍电费', tone: 'amber',
      val: room ? `${room.remainingKwh.toFixed(1)} 度` : '查询余电', title: '',
      live: Boolean(room), low, priority: low ? 10 : room ? 6 : 2,
    },
    {
      id: 'grades' as const, Icon: Trophy, name: '学业成绩', tone: 'indigo',
      val: gradeSum.gpa !== null ? `GPA ${gradeSum.gpa.toFixed(2)}` : '绩点学分', title: '',
      live: gradeSum.gpa !== null, low: false, priority: gradeSum.gpa !== null ? 7 : 1,
    },
    {
      id: 'pickup' as const, Icon: Package, name: '快递取件', tone: 'amber',
      val: parcels.length ? `${parcels.length} 件待取` : (accounts.pickup?.taobao?.connected ? '菜鸟已连' : '取件 · 亮码'), title: '',
      live: parcels.length > 0 || Boolean(accounts.pickup?.taobao?.connected), low: false, priority: parcels.length > 0 ? 9 : 3,
    },
    {
      id: 'water' as const, Icon: Droplets, name: '校园喝水', tone: 'blue',
      val: waterSummary.activeSec ? fmtMin(waterSummary.activeSec) : compactDeviceLabel(waterSummary.deviceName) || (accounts.water.connected ? '选择设备' : '扫码接水'),
      title: waterSummary.deviceName,
      live: Boolean(waterSummary.activeSec), low: false, priority: waterSummary.activeSec ? 11 : 2,
    },
    {
      id: 'wash' as const, Icon: WashingMachine, name: '自助洗衣', tone: 'indigo',
      val: washSummary.freeCount !== null ? `${washSummary.freeCount} 台空闲` : '扫码洗衣', title: '',
      live: washSummary.freeCount !== null && washSummary.freeCount > 0, low: false, priority: washSummary.freeCount ? 8 : 2,
    },
    {
      id: 'classroom' as const, Icon: DoorOpen, name: '空教室', tone: 'teal',
      val: '自习室查询', title: '', live: false, low: false, priority: 4,
    },
    {
      id: 'notices' as const, Icon: GraduationCap, name: '学习通', tone: 'teal',
      val: tasks.length ? `${tasks.length} 项待办` : state.notices.changes.length ? `${state.notices.changes.length} 条调课` : '作业通知', title: '',
      live: tasks.length > 0 || state.notices.changes.length > 0, low: false, priority: tasks.length > 0 ? 8 : 1,
    },
    {
      id: 'exams' as const, Icon: CalendarClock, name: '考试安排', tone: 'rose',
      val: state.exams.length ? `${state.exams.length} 场考试` : '考场座位', title: '',
      live: state.exams.length > 0, low: false, priority: state.exams.length > 0 ? 7 : 1,
    },
    {
      id: 'pocket' as const, Icon: Compass, name: 'PU 口袋', tone: 'blue',
      val: accounts.pocket.connected ? '活动签到' : '第二课堂', title: '',
      live: accounts.pocket.connected, low: false, priority: 0,
    },
  ]
  const links = [...rawLinks].sort((a, b) => b.priority - a.priority)

  return (
    <section class="util-section">
      <div class="util-head">
        <h2>校园服务</h2>
        <div class="util-head-actions">
          <button type="button" class="util-toggle" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
            {expanded ? <>收起<ChevronUp size={14} /></> : <>全部 ({links.length})<ChevronDown size={14} /></>}
          </button>
          <button type="button" class="ledger-link" onClick={() => onOpenSub('accounts')}>
            账户<ChevronRight size={14} />
          </button>
        </div>
      </div>
      <div class={`util-rail-wrap ${expanded ? 'is-expanded' : ''}`}>
        <div class={`util-rail ${expanded ? 'expanded' : ''}`}>
          {links.map(({ id, Icon, name, tone, val, title, live, low: isLow }) => (
            <button key={id} type="button" title={title || undefined} onClick={() => onOpenSub(id)} class={`util-cap ${live ? 'is-live' : ''} ${isLow ? 'is-low' : ''}`}>
              <span class="util-cap-top">
                <span class={`util-ico tone-${tone}`}><Icon size={14} strokeWidth={2} /></span>
                <span class="util-cap-name">{name}</span>
                {(live || isLow) && <i class="util-live-dot" />}
              </span>
              <span class="util-cap-val">{val}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}

export function HomeView(props: HomeProps) {
  const { state, accounts, announcement, onOpenSchedule, onSelectCourse, onOpenAnnouncement, onOpenDemoSheet } = props
  const now = useMinute()
  const today = dateKey(now)
  const hour = now.getHours()
  const nowMinutes = hour * 60 + now.getMinutes()
  const greet = hour < 6 ? '夜深了' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好'
  const studentName = accounts.teaching?.student?.name || state.studentName
  const wk = weekOf(state.termStart, today)
  const weekText = wk < 1 ? '尚未开学' : wk > state.weekCount ? '学期已结束' : `第 ${wk} 周`
  const todayCourses = useMemo(() => coursesOn(state, today) as CourseBlock[], [state, today])
  const tomorrow = useMemo(() => addDays(today, 1), [today])
  const tomorrowCourses = useMemo(() => coursesOn(state, tomorrow) as CourseBlock[], [state, tomorrow])
  const colors = useMemo(() => buildCourseColorMap(state.courses), [state.courses])
  const next = useMemo(() => nextCourse(state, now), [state, now])
  const active = next?.status === 'active'
  const start = (c: CourseBlock) => state.periods[c.startPeriod - 1]?.start
  const end = (c: CourseBlock) => state.periods[c.endPeriod - 1]?.end
  const dateLabel = (d: string) => d === today ? '今天' : d === addDays(today, 1) ? '明天' : pretty(d)

  // 钟楼天光轴滑扫预演状态
  const [scrubMin, setScrubMin] = useState<number | null>(null)
  const preview = useMemo(() => {
    if (scrubMin === null) return null
    return findCourseAtMinute(todayCourses, state.periods, scrubMin)
  }, [scrubMin, todayCourses, state.periods])

  const dayRatio = clampDayRatio(scrubMin ?? nowMinutes)
  // 随天光比例温和调节校景亮度（清晨微亮 -> 正午清晰 -> 黄昏与晚间渐沉）
  const dayBrightness = Number((1.02 - Math.abs(dayRatio - 0.36) * 0.42).toFixed(2))

  const [read, setRead] = useState(() => {
    try { return localStorage.getItem(readKey) } catch { return null }
  })
  const annKey = announcement && `${announcement.id}:${announcement.createdAt}`
  const readAnnouncement = () => {
    if (!announcement || !annKey) return
    setRead(annKey)
    try { localStorage.setItem(readKey, annKey) } catch { /* ignore */ }
    onOpenAnnouncement(announcement)
  }

  const pendingNotes = state.notes
    .map((n, idx) => ({ n, idx }))
    .filter(({ n }) => !n.done && n.kind !== '笔记')
  const pendingXxt = state.notices.tasks
    .filter(t => !state.doneTaskKeys.includes(t.key))

  const extractDueDay = (raw: string) => {
    const m = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(raw || '')
    if (!m) return ''
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  }

  type UnifiedTodo =
    | { id: string; src: 'xxt'; key: string; title: string; meta: string; dueDay: string; dueText: string; urgent: boolean; reminder: number }
    | { id: string; src: 'note'; idx: number; note: CourseNote; title: string; meta: string; dueDay: string; dueText: string; urgent: boolean; reminder: number }

  const pendingAll: UnifiedTodo[] = [
    ...pendingXxt.map(t => {
      const d = extractDueDay(t.deadline)
      const hm = /\d{1,2}:\d{2}/.exec(t.deadline || '')?.[0] || ''
      const dueText = d ? (d < today ? '已逾期' : d === today ? `今天 ${hm}`.trim() : `${dateLabel(d)}${hm ? ` ${hm}` : ''}`) : (t.deadline || t.timeText || '')
      return {
        id: `xxt:${t.key}`,
        src: 'xxt' as const,
        key: t.key,
        title: t.title,
        meta: [t.kind || '作业', t.courseName].filter(Boolean).join(' · ') || '学习通',
        dueDay: d || '9',
        dueText,
        urgent: Boolean((d && d <= today) || t.reminderCount > 1),
        reminder: t.reminderCount || 0,
      }
    }),
    ...pendingNotes.map(({ n, idx }) => ({
      id: `note:${idx}`,
      src: 'note' as const,
      idx,
      note: n,
      title: n.content,
      meta: n.course || n.kind,
      dueDay: n.due || '9',
      dueText: n.due ? (n.due < today ? '已逾期' : dateLabel(n.due)) : '',
      urgent: Boolean(n.due && n.due <= today),
      reminder: 0,
    })),
  ].sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.dueDay.localeCompare(b.dueDay))

  const clock = `${String(hour).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`

  const shownCourse = scrubMin !== null ? (preview?.active || preview?.next || null) : (next?.course || null)

  return (
    <div class="tab-view home-view">
      {/* 移动端 Layer 0：全出血湖畔天光画布 */}
      <header class="home-horizon" style={{ '--day-brightness': String(dayBrightness) }}>
        <div class="horizon-top">
          <div class="horizon-id">
            <span class="horizon-logo-ring"><BrandLogo label="泥石" /></span>
            <div class="horizon-brand-meta">
              <strong>{greet}{studentName && `，${studentName.slice(0, 1)}同学`}</strong>
              <span>{pretty(today)} 周{DAYS[weekday(today) - 1]} · {weekText}</span>
            </div>
          </div>
          <div class="horizon-tools">
            {state.demo && (
              <button type="button" class="sky-chip" onClick={onOpenDemoSheet}>
                <FlaskConical size={13} />演示
              </button>
            )}
            {announcement && (
              <button type="button" class="sky-icon-btn" onClick={readAnnouncement} aria-label={`公告：${announcement.title}`}>
                <Bell size={16} />{read !== annKey && <i />}
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          class="sky-telemetry"
          onClick={() => shownCourse ? onSelectCourse(shownCourse) : onOpenSchedule(today)}
        >
          {scrubMin !== null ? (
            <>
              <span class="sky-kicker preview">
                <i />{preview?.active ? `预演 ${fmtMinutes(scrubMin)} · 上课中` : preview?.next ? `预演 ${fmtMinutes(scrubMin)} · 空档` : `预演 ${fmtMinutes(scrubMin)} · 今日已结课`}
              </span>
              <div class="sky-time-row">
                <span class="sky-clock">{preview?.active ? start(preview.active) : fmtMinutes(scrubMin)}</span>
                {preview?.active?.place && <span class="sky-room-badge"><MapPin size={12} />{preview.active.place}</span>}
              </div>
              <strong class="sky-course-name">
                {preview?.active ? preview.active.name : preview?.next ? `下节 · ${preview.next.name}` : '此时段无课程安排'}
              </strong>
              <span class="sky-sub">
                {preview?.active
                  ? `${start(preview.active)}–${end(preview.active)} · 第 ${preview.active.startPeriod}–${preview.active.endPeriod} 节`
                  : preview?.next
                    ? `将在 ${start(preview.next)} 开始 · ${preview.next.place || '查看课表'}`
                    : '松开或点「回到此刻」恢复实时状态'}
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
              <div class="sky-time-row">
                <span class="sky-clock">{active && next ? `${next.minutes} 分` : next ? start(next.course) : clock}</span>
                {next?.course.place && <span class="sky-room-badge"><MapPin size={12} />{next.course.place}</span>}
              </div>
              <strong class="sky-course-name" title={next?.course.name}>
                {next?.course.name || (state.courses.length ? '接下来没有课' : '还没有课表')}
              </strong>
              <span class="sky-sub">
                {next ? (
                  <><Clock3 size={13} />{start(next.course)} – {end(next.course)} · 第 {next.course.startPeriod}–{next.course.endPeriod} 节</>
                ) : (
                  <>{state.courses.length ? '查看本学期课表' : '同步或添加课程'}<ArrowRight size={13} /></>
                )}
              </span>
            </>
          )}
        </button>

        <SunArc
          courses={todayCourses}
          periods={state.periods}
          nowMinutes={nowMinutes}
          scrubMinutes={scrubMin}
          onScrub={setScrubMin}
          onReset={() => setScrubMin(null)}
        />
      </header>

      {/* Layer 1：连续上升建筑纸页（零白卡盒，细线账本 + 实时数据胶囊） */}
      <div class="horizon-sheet home-sheet-body">
        <div class="desktop-home-bar">
          <div>
            <h1>{greet}{studentName && `，${studentName.slice(0, 1)}同学`}</h1>
            <p>今日 {todayCourses.length} 节课 · {pendingAll.length ? `${pendingAll.length} 项待办` : '暂无待办'}</p>
          </div>
          <div class="desktop-home-tools">
            {state.demo && (
              <button type="button" class="btn soft sm" onClick={onOpenDemoSheet}>
                <FlaskConical size={14} />演示模式
              </button>
            )}
            {announcement && (
              <button type="button" class="icon-circle" onClick={readAnnouncement} aria-label={`公告：${announcement.title}`}>
                <Bell size={18} />
              </button>
            )}
          </div>
        </div>

        {announcement && (announcement.level === 'warn' || (read !== annKey && announcement.id !== 'welcome-pwa-v2')) && (
          <button type="button" class={`home-ann-bar ${announcement.level}`} onClick={readAnnouncement}>
            <Megaphone size={16} /><span>{announcement.title}</span><ChevronRight size={15} />
          </button>
        )}

        <LiveUtilities {...props} />

        <div class="home-ledger-grid">
          <section class="ledger-section today-sec">
            <div class="ledger-head">
              <h2>今日行程 <span>{todayCourses.length} 课</span></h2>
              <button type="button" class="ledger-link" onClick={() => onOpenSchedule(today)}>
                周课表<ChevronRight size={14} />
              </button>
            </div>
            {todayCourses.map((course, index) => {
              const s = start(course)
              const e = end(course)
              const isPast = clock >= e
              const isLive = clock >= s && clock < e
              return (
                <button
                  type="button"
                  class={`today-row ${isPast ? 'is-past' : ''} ${isLive ? 'is-active' : ''}`}
                  style={{ '--row-dot': colors.get(course.name)?.dot }}
                  key={index}
                  onClick={() => onSelectCourse(course)}
                >
                  <span class="today-time">{s}<small>{e}</small></span>
                  <span class="today-copy">
                    <strong>{course.name}</strong>
                    <small>{[course.place, course.teacher].filter(Boolean).join(' · ') || `第 ${course.startPeriod}–${course.endPeriod} 节`}</small>
                  </span>
                  {isPast ? <span class="today-state">已下课</span>
                    : isLive ? <span class="today-state live">上课中</span>
                    : <ChevronRight size={15} color="var(--ink-muted)" />}
                </button>
              )
            })}
            {!todayCourses.length && (
              <div class="home-free-wrap">
                <div class="home-calm-card">
                  <span class="calm-ico"><Sun size={18} /></span>
                  <div class="calm-copy">
                    <strong>{state.courses.length ? '今天没有课程安排' : '还没有导入本学期课表'}</strong>
                    <small>{state.courses.length ? (tomorrowCourses.length ? `明天周${DAYS[weekday(tomorrow) - 1]}有 ${tomorrowCourses.length} 节课，已为你提前预览` : '享受轻松自由的一天') : '前往周课表登录教务一键同步'}</small>
                  </div>
                </div>
                {tomorrowCourses.length > 0 && (
                  <div class="tomorrow-preview">
                    <div class="tomorrow-label">明日预告 · 周{DAYS[weekday(tomorrow) - 1]}</div>
                    {tomorrowCourses.slice(0, 3).map((course, index) => (
                      <button
                        type="button"
                        class="today-row is-preview"
                        style={{ '--row-dot': colors.get(course.name)?.dot }}
                        key={`tmr-${index}`}
                        onClick={() => onSelectCourse(course)}
                      >
                        <span class="today-time">{start(course)}<small>{end(course)}</small></span>
                        <span class="today-copy">
                          <strong>{course.name}</strong>
                          <small>{[course.place, course.teacher].filter(Boolean).join(' · ') || `第 ${course.startPeriod}–${course.endPeriod} 节`}</small>
                        </span>
                        <ChevronRight size={15} color="var(--ink-muted)" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          <section class="ledger-section todo-sec">
            <div class="ledger-head">
              <h2>近期待办 <span>{pendingAll.length}</span></h2>
              <button type="button" class="ledger-link" onClick={pendingXxt.length && !pendingNotes.length ? () => props.onOpenSub('notices') : props.onStudy}>
                {pendingXxt.length && !pendingNotes.length ? '学习通' : '全部记录'}<ChevronRight size={14} />
              </button>
            </div>
            {pendingAll.slice(0, 5).map(item => (
              <div class="home-todo" key={item.id}>
                <button
                  type="button"
                  class="note-check"
                  aria-label={`完成：${item.title}`}
                  onClick={() => item.src === 'xxt' ? props.onToggleTaskDone(item.key) : props.onToggleNote(item.idx)}
                >
                  <Check size={14} strokeWidth={2.6} />
                </button>
                <button
                  type="button"
                  class="todo-main"
                  onClick={() => item.src === 'xxt' ? props.onOpenSub('notices') : props.onEditNote(item.note, item.idx)}
                >
                  <strong>{item.title}</strong>
                  <small>
                    {item.src === 'xxt' && <em class="todo-src-tag">学习通</em>}
                    {item.reminder > 1 && <em class="todo-src-tag warn">催交 {item.reminder} 次</em>}
                    {item.meta}
                  </small>
                </button>
                {item.dueText && <span class={`due-tag ${item.urgent ? 'urgent' : ''}`}>{item.dueText}</span>}
              </div>
            ))}
            {pendingAll.length > 5 && (
              <button type="button" class="todo-more-btn" onClick={() => props.onOpenSub('notices')}>
                还有 {pendingAll.length - 5} 项待办，查看全部<ChevronRight size={14} />
              </button>
            )}
            {!pendingAll.length && (
              <div class="home-calm-card compact">
                <span class="calm-ico ok"><Check size={16} /></span>
                <div class="calm-copy">
                  <strong>暂无待办事项</strong>
                  <small>作业、考点或备忘随时记一笔</small>
                </div>
                <button type="button" class="calm-cta" onClick={props.onAddNote}>
                  <Plus size={14} />记一条
                </button>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
