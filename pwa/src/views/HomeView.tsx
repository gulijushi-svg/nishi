import { useMemo, useState } from 'preact/hooks'
import {
  ArrowRight, Bell, CalendarClock, Check, ChevronDown, ChevronRight, ChevronUp,
  Clock3, Compass, DoorOpen, Droplets, FlaskConical, GraduationCap, KeyRound, MapPin, Megaphone, Package,
  Plus, Sun, Trophy, WashingMachine, Zap,
} from 'lucide-preact'
import { addDays, coursesOn, weekday } from '../../calendar.js'
import { summarizeGrades } from '../../grades.js'
import { prettyDate as pretty, relativeDate, useHomeToday, type HomeProps } from '../useHomeToday'
import { useServiceReorder } from '../useServiceReorder'
import type { HomeServiceId } from '../homeServices'
import { buildCourseColorMap } from '../theme'
import { SunArc, clampDayRatio, findCourseAtMinute, fmtMinutes } from '../components/SunArc'
import type { AppState, CourseBlock } from '../types'
import { examSyncLabel, type ExamChanges } from '../examSync'
import { useExamTimeline, type ExamSitting } from './academic/examTimeline'
import '../styles/home.css'

const DAYS = '一二三四五六日'

function compactDeviceLabel(raw: string): string {
  const s = String(raw || '').trim()
  if (!s || s.length <= 5) return s
  const m = /^([^从第东南西北（(]{2,5}(?:[一二三四五六七八九十\d]+[楼层]|大厅|宿舍))/.exec(s)
  if (m) return m[1]
  return `${s.slice(0, 4)}…`
}

type UtilitiesProps = Pick<HomeProps, 'state' | 'accounts' | 'waterSummary' | 'washSummary' | 'onOpenSub'>

export function LiveUtilities({ state, accounts, waterSummary, washSummary, onOpenSub }: UtilitiesProps) {
  const [expanded, setExpanded] = useState(false)
  const gradeSum = useMemo(() => summarizeGrades(state.grades), [state.grades])
  const room = state.electricity.rooms[0]
  const low = Boolean(room && room.remainingKwh < (state.electricity.threshold ?? 15))
  const parcels = state.parcels.filter(p => p.status === '待取件')
  const tasks = state.notices.tasks.filter(t => !state.doneTaskKeys.includes(t.key))

  type UtilLink = {
    id: HomeServiceId
    Icon: typeof Zap
    name: string
    tone: string
    val: string
    title: string
    live: boolean
    low: boolean
  }

  const linkMap = useMemo<Record<string, UtilLink>>(() => {
    const connectedCount = [
      accounts.teaching.connected,
      accounts.xuexitong.connected,
      accounts.water.connected,
      accounts.wash.connected,
      accounts.pocket.connected,
      Boolean(accounts.pickup?.taobao?.connected),
    ].filter(Boolean).length
    return {
      electricity: {
        id: 'electricity', Icon: Zap, name: '宿舍电费', tone: 'amber',
        val: room ? `${room.remainingKwh.toFixed(1)} 度` : '查余电', title: '',
        live: Boolean(room), low,
      },
      pickup: {
        id: 'pickup', Icon: Package, name: '快递取件', tone: 'amber',
        val: parcels.length ? `${parcels.length} 件待取` : ((accounts.pickup?.taobao?.connected || accounts.pickup?.sf?.connected || accounts.pickup?.pdd?.connected) ? '驿站已连' : '取件亮码'), title: '',
        live: parcels.length > 0 || Boolean(accounts.pickup?.taobao?.connected || accounts.pickup?.sf?.connected || accounts.pickup?.pdd?.connected), low: false,
      },
      water: {
        id: 'water', Icon: Droplets, name: '校园喝水', tone: 'blue',
        val: compactDeviceLabel(waterSummary.deviceName) || (accounts.water.connected ? '选设备' : '扫码接水'),
        title: waterSummary.deviceName, live: Boolean(waterSummary.deviceName && accounts.water.connected), low: false,
      },
      wash: {
        id: 'wash', Icon: WashingMachine, name: '自助洗衣', tone: 'indigo',
        val: washSummary.freeCount !== null ? `${washSummary.freeCount} 台空闲` : '扫码洗衣', title: '',
        live: washSummary.freeCount !== null && washSummary.freeCount > 0, low: false,
      },
      grades: {
        id: 'grades', Icon: Trophy, name: '学业成绩', tone: 'indigo',
        val: gradeSum.gpa !== null ? `GPA ${gradeSum.gpa.toFixed(2)}` : '绩点学分', title: '',
        live: gradeSum.gpa !== null, low: false,
      },
      exams: {
        id: 'exams', Icon: CalendarClock, name: '考试安排', tone: 'rose',
        val: state.exams.length ? `${state.exams.length} 场考试` : '考场座位', title: '',
        live: state.exams.length > 0, low: false,
      },
      notices: {
        id: 'notices', Icon: GraduationCap, name: '学习通', tone: 'teal',
        val: tasks.length ? `${tasks.length} 项待办` : state.notices.changes.length ? `${state.notices.changes.length} 条调课` : '作业通知', title: '',
        live: tasks.length > 0 || state.notices.changes.length > 0, low: false,
      },
      classroom: {
        id: 'classroom', Icon: DoorOpen, name: '空教室', tone: 'teal',
        val: '自习查询', title: '', live: false, low: false,
      },
      pocket: {
        id: 'pocket', Icon: Compass, name: 'PU 口袋', tone: 'blue',
        val: accounts.pocket.connected ? '活动签到' : '第二课堂', title: '',
        live: accounts.pocket.connected, low: false,
      },
      accounts: {
        id: 'accounts', Icon: KeyRound, name: '服务账户', tone: 'indigo',
        val: `已连 ${connectedCount}/6`, title: '',
        live: connectedCount > 0, low: false,
      },
    }
  }, [
    room, low, parcels.length, accounts.pickup?.taobao?.connected, accounts.pickup?.sf?.connected, accounts.pickup?.pdd?.connected, waterSummary.deviceName,
    accounts.water.connected, washSummary.freeCount, gradeSum.gpa, state.exams.length, tasks.length, state.notices.changes.length,
    accounts.pocket.connected, accounts.teaching.connected, accounts.xuexitong.connected, accounts.wash.connected,
  ])

  const reorder = useServiceReorder()
  // 全部 10 项常驻同一网格 DOM（保证拖拽/FLIP 全程原节点不重建），收起时由 CSS 隐藏第 5 项及以后
  const orderedLinks = reorder.order.map(id => linkMap[id]).filter(Boolean)

  const renderTile = ({ id, Icon, name, tone, val, title, live, low: isLow }: UtilLink, index: number) => {
    const isDragging = reorder.dragId === id
    const isKbdGrab = reorder.kbdGrabId === id
    return (
      <button
        key={id}
        type="button"
        data-service-id={id}
        title={title || `${name}（长按拖动可调整常用顺序）`}
        aria-label={`${name}，${val}。长按拖动调整顺序；键盘空格抓取后用方向键移动，回车打开`}
        aria-pressed={isKbdGrab || undefined}
        style={{ '--util-index': index } as Record<string, string | number>}
        onPointerDown={e => reorder.onTilePointerDown(id, e)}
        onClickCapture={e => reorder.onTileClickCapture(id, e)}
        onClick={() => onOpenSub(id)}
        onKeyDown={e => reorder.onTileKeyDown(id, name, e)}
        onBlur={e => reorder.onTileBlur(id, e)}
        class={`util-cap ${live ? 'is-live' : ''} ${isLow ? 'is-low' : ''} ${id === 'accounts' ? 'util-accounts-tile' : ''} ${isDragging ? 'is-drag-source' : ''} ${isKbdGrab ? 'is-kbd-grab' : ''} ${index >= 4 ? 'is-extra-tile' : ''}`}
      >
        <span class="util-cap-head">
          <span class={`util-ico tone-${tone}`}><Icon size={17} strokeWidth={1.9} /></span>
          <span class="util-cap-name">{name}</span>
        </span>
        <span class="util-cap-val">{val}</span>
      </button>
    )
  }

  return (
    <section class="util-section">
      <div class="util-head">
        <div class="util-head-left">
          <h2>常用服务</h2>
          {expanded && <span class="util-sort-hint">长按拖动排序</span>}
        </div>
        <div class="util-head-actions">
          {expanded && !reorder.isDefault && (
            <button type="button" class="util-reset" onClick={reorder.resetOrder}>恢复默认</button>
          )}
          <button type="button" class="util-toggle" aria-controls="home-utilities" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
            {expanded ? <>收起<ChevronUp size={15} /></> : <>全部服务<ChevronDown size={15} /></>}
          </button>
        </div>
      </div>

      {/* 展开和收起不重建服务按钮，拖拽和键盘换位使用同一份顺序。 */}
      <div id="home-utilities" ref={reorder.boardRef} class={`util-board ${expanded ? 'is-expanded' : ''} ${reorder.dragId ? 'is-reordering' : ''}`} role="group" aria-label="常用服务列表">
        {orderedLinks.map((item, idx) => renderTile(item, idx))}
      </div>
      <span class="sr-only" role="status" aria-live="polite">{reorder.announcement}</span>
    </section>
  )
}

export function NextExam({ first, state, now, onOpen, changes }: {
  first: ExamSitting | undefined
  state: AppState; now: Date; onOpen: () => void; changes?: ExamChanges | null
}) {
  if (!first || first.info.start === null) return null
  const { ex, info, countdown, ongoing, days, location } = first
  const label = examSyncLabel(state.examsSyncedAt, Boolean(changes?.failed), now)
  const change = changes?.notes.find(note => note.course === ex.course && note.kind === 'changed')
  return (
    <button type="button" class={`home-next-exam ${days !== null && days <= 1 ? 'is-near' : ''}`} onClick={onOpen}>
      <span class="home-exam-date">{info.month}月<strong>{info.day}</strong></span>
      <span class="home-exam-copy">
        <span class="home-exam-label">{ongoing ? '考试进行中' : '下一场考试'} · <span>{info.weekday} {info.clock || '时间待定'}</span></span>
        <strong>{ex.course}</strong>
        {location && <span class="home-exam-place">{location}</span>}
      </span>
      {label && <span class="home-exam-stamp">{label}</span>}
      {change && <span class="home-exam-change">{change.text}</span>}
      {!ongoing && <span class="home-exam-countdown">{countdown}</span>}
      <ChevronRight size={16} color="var(--ink-muted)" aria-hidden="true" />
    </button>
  )
}

export function HomeView(props: HomeProps) {
  const { announcement, onOpenSchedule, onOpenDemoSheet } = props
  const {
    state, onSelectCourse, now, today, hour, nowMinutes, todayCourses, next, todos: pendingAll, checkingId, completeTodo, readAnnouncement,
    greet, weekText, hasUnreadAnn, showAnnBar,
  } = useHomeToday(props)
  const { upcoming } = useExamTimeline(state.exams, now)
  const tomorrow = useMemo(() => addDays(today, 1), [today])
  const tomorrowCourses = useMemo(() => coursesOn(state, tomorrow) as CourseBlock[], [state, tomorrow])
  const colors = useMemo(() => buildCourseColorMap(state.courses), [state.courses])
  const active = next?.status === 'active'
  const start = (c: CourseBlock) => state.periods[c.startPeriod - 1]?.start
  const end = (c: CourseBlock) => state.periods[c.endPeriod - 1]?.end
  const dateLabel = (d: string) => relativeDate(d, today)

  const [showPast, setShowPast] = useState(false)

  // 天光轴滑扫预演状态
  const [scrubMin, setScrubMin] = useState<number | null>(null)
  const preview = useMemo(() => {
    if (scrubMin === null) return null
    return findCourseAtMinute(todayCourses, state.periods, scrubMin)
  }, [scrubMin, todayCourses, state.periods])

  const dayRatio = clampDayRatio(scrubMin ?? nowMinutes)
  const dayBrightness = Number((1.02 - Math.abs(dayRatio - 0.36) * 0.40).toFixed(2))

  const onlyXuexitong = pendingAll.length > 0 && pendingAll.every(item => item.src === 'xxt')

  const clock = `${String(hour).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const upcomingCourses = todayCourses.filter(c => clock < (end(c) || ''))
  const pastCourses = todayCourses.filter(c => clock >= (end(c) || ''))
  const allTodayEnded = todayCourses.length > 0 && upcomingCourses.length === 0
  const hasUrgentTodos = pendingAll.some(item => item.urgent)
  const prioritizeTodos = hasUrgentTodos && upcomingCourses.length === 0

  const shownCourse = scrubMin !== null ? (preview?.active || preview?.next || null) : (next?.course || null)

  const renderCourseRow = (course: CourseBlock, key: string, opts?: { isPast?: boolean; isLive?: boolean; isPreview?: boolean }) => {
    const pal = colors.get(course.name)
    return (
      <button
        type="button"
        class={`today-row ${opts?.isPast ? 'is-past' : ''} ${opts?.isLive ? 'is-active' : ''} ${opts?.isPreview ? 'is-preview' : ''}`}
        style={{ '--row-dot': pal?.dot, '--row-dark-dot': pal?.darkDot || pal?.dot }}
        key={key}
        onClick={() => onSelectCourse(course)}
      >
        <span class="today-time">{start(course)}<small>{end(course)}</small></span>
        <span class="today-copy">
          <strong>{course.name}</strong>
          <small>{[course.place, course.teacher].filter(Boolean).join(' · ') || `第 ${course.startPeriod}–${course.endPeriod} 节`}</small>
        </span>
        {opts?.isPast ? <span class="today-state">已下课</span>
          : opts?.isLive ? <span class="today-state live">上课中</span>
          : <ChevronRight size={15} color="var(--ink-muted)" />}
      </button>
    )
  }

  const todaySection = (
    <section class="ledger-section today-sec" key="today-sec">
      <div class="ledger-head">
        <h2>今日行程 <span>{todayCourses.length} 课</span></h2>
        <button type="button" class="ledger-link" onClick={() => onOpenSchedule(today)}>
          周课表<ChevronRight size={14} />
        </button>
      </div>

      {todayCourses.length > 0 ? (
        <div class="ledger-card">
          {upcomingCourses.map((course, idx) => {
            const s = start(course)
            const e = end(course)
            const isLive = clock >= s && clock < e
            return renderCourseRow(course, `up-${idx}`, { isLive })
          })}

          {pastCourses.length > 0 && (
            <div class={`past-fold ${upcomingCourses.length > 0 ? 'has-above' : ''}`}>
              <button
                type="button"
                class="past-fold-btn"
                aria-expanded={showPast}
                onClick={() => setShowPast(v => !v)}
              >
                <span>
                  {allTodayEnded
                    ? `今日 ${pastCourses.length} 节课已全部结束`
                    : `已下课 · ${pastCourses.length} 节`}
                </span>
                <em>
                  {showPast ? '收起' : '展开'}
                  {showPast ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </em>
              </button>
              <div class={`fold-wrap ${showPast ? 'open' : ''}`} aria-hidden={!showPast}>
                <div class="fold-inner">
                  <div class="past-fold-list">
                    {pastCourses.map((course, idx) => renderCourseRow(course, `past-${idx}`, { isPast: true }))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {allTodayEnded && tomorrowCourses.length > 0 && (
            <div class="tomorrow-inline">
              <div class="tomorrow-label">明日预告 · 周{DAYS[weekday(tomorrow) - 1]}</div>
              <div class="tomorrow-inline-list">
                {tomorrowCourses.slice(0, 3).map((course, idx) => renderCourseRow(course, `tmr-after-${idx}`, { isPreview: true }))}
              </div>
            </div>
          )}
        </div>
      ) : (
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
              <div class="ledger-card">
                {tomorrowCourses.slice(0, 3).map((course, idx) => renderCourseRow(course, `tmr-${idx}`, { isPreview: true }))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )

  const todoSection = (
    <section class={`ledger-section todo-sec ${prioritizeTodos ? 'is-priority' : ''}`} key="todo-sec">
      <div class="ledger-head">
        <h2>
          {prioritizeTodos ? '今日待办' : '近期待办'}
          <span>{pendingAll.length}</span>
        </h2>
        <button type="button" class="ledger-link" onClick={onlyXuexitong ? () => props.onOpenSub('notices') : props.onStudy}>
          {onlyXuexitong ? '学习通' : '全部记录'}<ChevronRight size={14} />
        </button>
      </div>

      {pendingAll.length > 0 ? (
        <div class="ledger-card">
          {pendingAll.slice(0, 5).map(item => {
            const checked = checkingId === item.id
            return (
              <div class={`home-todo ${checked ? 'is-checking' : ''}`} key={item.id}>
                <button
                  type="button"
                  class={`note-check ${checked ? 'done' : ''}`}
                  aria-label={`完成：${item.title}`}
                  onClick={() => completeTodo(item)}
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
            )
          })}
          {pendingAll.length > 5 && (
            <button type="button" class="todo-more-btn" onClick={() => props.onOpenSub('notices')}>
              还有 {pendingAll.length - 5} 项待办，查看全部<ChevronRight size={14} />
            </button>
          )}
        </div>
      ) : (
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
  )

  return (
    <div class="tab-view home-view">
      {/* 移动端 Layer 0：专属郑州师范湖畔水彩天光画布（精简高度，下一节课与教室作主角） */}
      <header class="home-horizon" style={{ '--day-brightness': String(dayBrightness) }}>
        <div class="horizon-top">
          <div class="horizon-brand-meta">
            <strong>{greet}</strong>
            <span>{pretty(today)} 周{DAYS[weekday(today) - 1]} · {weekText}</span>
          </div>
          <div class="horizon-tools">
            {state.demo && (
              <button type="button" class="sky-chip" onClick={onOpenDemoSheet}>
                <FlaskConical size={13} />演示
              </button>
            )}
            {announcement && (
              <button type="button" class="sky-icon-btn" onClick={readAnnouncement} aria-label={`公告：${announcement.title}`}>
                <Bell size={16} />{hasUnreadAnn && <i />}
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
              <strong class="sky-course-name">
                {preview?.active ? preview.active.name : preview?.next ? `下节 · ${preview.next.name}` : '此时段无课程安排'}
              </strong>
              <div class="sky-time-row">
                <span class="sky-clock">{preview?.active ? start(preview.active) : fmtMinutes(scrubMin)}</span>
                {preview?.active?.place && <span class="sky-room-badge"><MapPin size={12} />{preview.active.place}</span>}
              </div>
              <span class="sky-sub">
                {preview?.active
                  ? `第 ${preview.active.startPeriod}–${preview.active.endPeriod} 节 · ${end(preview.active)} 下课`
                  : preview?.next
                    ? `${start(preview.next)} 上课 · ${preview.next.place || '查看课表'}`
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
              <strong class="sky-course-name" title={next?.course.name}>
                {next?.course.name || (state.courses.length ? '接下来没有课' : '还没有课表')}
              </strong>
              <div class="sky-time-row">
                <span class="sky-clock">{active && next ? `${next.minutes} 分` : next ? start(next.course) : clock}</span>
                {next?.course.place && <span class="sky-room-badge"><MapPin size={12} />{next.course.place}</span>}
              </div>
              <span class="sky-sub">
                {next ? (
                  <><Clock3 size={12.5} />第 {next.course.startPeriod}–{next.course.endPeriod} 节 · {end(next.course)} 下课</>
                ) : (
                  <>{state.courses.length ? '查看本学期课表' : '同步或添加课程'}<ArrowRight size={13} /></>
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
      </header>

      {/* Layer 1：连续上升建筑纸页 */}
      <div class="horizon-sheet home-sheet-body">
        <div class="desktop-home-bar">
          <div>
            <h1>{greet}</h1>
          </div>
          <div class="desktop-home-tools">
            {state.demo && (
              <button type="button" class="btn soft sm" onClick={onOpenDemoSheet}>
                <FlaskConical size={14} />演示模式
              </button>
            )}
            {announcement && (
              <button type="button" class="icon-circle bell-desk" onClick={readAnnouncement} aria-label={`公告：${announcement.title}`}>
                <Bell size={18} />{hasUnreadAnn && <i class="bell-dot" />}
              </button>
            )}
          </div>
        </div>

        {announcement && showAnnBar && (
          <button type="button" class={`home-ann-bar ${announcement.level}`} onClick={readAnnouncement}>
            <Megaphone size={16} /><span>{announcement.title}</span><ChevronRight size={15} />
          </button>
        )}

        <NextExam first={upcoming[0]} state={state} changes={props.examChanges} now={now} onOpen={() => props.onOpenSub('exams')} />
        <LiveUtilities {...props} state={state} />

        <div class={`home-ledger-grid ${prioritizeTodos ? 'todos-first' : ''}`}>
          {prioritizeTodos ? [todoSection, todaySection] : [todaySection, todoSection]}
        </div>
      </div>
    </div>
  )
}
