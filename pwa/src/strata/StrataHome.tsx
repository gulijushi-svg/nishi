import { useMemo } from 'preact/hooks'
import { Bell, Check, ChevronRight, FlaskConical, Megaphone, Plus } from 'lucide-preact'
import { addDays, coursesOn, monday, weekday } from '../../calendar.js'
import { buildCourseColorMap, type CourseColor } from '../theme'
import { prettyDate, relativeDate, useHomeToday, type HomeProps } from '../useHomeToday'
import { examSyncLabel } from '../examSync'
import { useExamTimeline } from '../views/academic/examTimeline'
import { examColor, examFocus } from './examDisplay'
import { LiveUtilities, NextExam } from '../views/HomeView'
import type { AppState, CourseBlock } from '../types'
import { Band, Bedding } from './Band'
import { Landscape } from './Landscape'
import { dayStrata, toMinutes, type Stratum } from './geology'

const DAYS = '一二三四五六日'
const place = (c: CourseBlock) => c.place || '教室待定'

// 一小时内看倒计时，再远看钟点。
function Countdown({ layer }: { layer: Stratum }) {
  if (layer.phase === 'now' || layer.minutes < 60) {
    return <span class="st-big">{layer.minutes}<small>分钟{layer.phase === 'now' ? '后下课' : '后上课'}</small></span>
  }
  return <span class="st-big is-clock">{layer.start}</span>
}

function Surface({ layer, color, onClick }: { layer: Stratum; color?: CourseColor; onClick: () => void }) {
  const live = layer.phase === 'now'
  const { course } = layer
  return (
    <Band
      seed={`${course.name}${course.startPeriod}`}
      color={color}
      class={`is-surface ${live ? 'is-live' : ''}`}
      veined
      onClick={onClick}
    >
      {live && <span class="st-sediment" style={{ height: `${Math.max(6, layer.progress * 100)}%` }} aria-hidden="true"><Bedding seed="sediment" /></span>}
      <span class="st-lead">
        <span class="st-kicker">{live ? '正在上课' : '下一节'}</span>
        <Countdown layer={layer} />
      </span>
      <span class="st-detail">
        <span class="st-name">{course.name}</span>
        <span class="st-where">{place(course)}</span>
        <span class="st-when">{layer.start}–{layer.end}　第 {course.startPeriod}–{course.endPeriod} 节{course.teacher && `　${course.teacher}`}</span>
      </span>
    </Band>
  )
}

function ExamSurface({ focus, now, state, changes, layers, color, onOpen, onCourse }: {
  focus: NonNullable<ReturnType<typeof examFocus>>
  now: Date
  state: AppState
  changes: HomeProps['examChanges']
  layers: Stratum[]
  color: CourseColor
  onOpen: () => void
  onCourse: (course: CourseBlock) => void
}) {
  const { item, start, minutes } = focus
  const { ex, info, ongoing } = item
  const sync = examSyncLabel(state.examsSyncedAt, Boolean(changes?.failed), now)
  const change = changes?.notes.find(note => note.course === ex.course && note.kind === 'changed')
  const at = (clock: string) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, toMinutes(clock)).getTime()
  const active = layers.filter(l => l.phase !== 'past')
  const clashes = active.filter(l => {
    // A missing end time is not a confirmed two-hour conflict.
    return at(l.end) > start && (info.end !== null ? at(l.start) < info.end : at(l.start) <= start)
  })
  const shown = clashes.length ? clashes : active.slice(0, 1)

  return (
    <section class="st-section st-focus" aria-label="临考提醒">
      <Band seed={ex.course} color={color} class="is-surface st-exam-lead home-next-exam" veined onClick={onOpen}>
        <span class="st-lead">
          <span class="st-kicker">{ongoing ? '当前考试' : item.countdown}　·　{info.clock}{info.end === null && ' 开始'}</span>
          {ongoing
            ? <span class="st-big is-ongoing">{info.end === null ? '已开考' : '进行中'}</span>
            : <span class="st-big">{minutes}<small>分钟后开考</small></span>}
        </span>
        <span class="st-detail">
          <span class="st-name">{ex.course}</span>
          <span class="st-where">{item.place || '考场待公布'}　<span>座位 {item.seat || '待定'}</span></span>
          {sync && <span class="st-when">{sync}</span>}
          {change && <span class="st-change">{change.text}</span>}
        </span>
      </Band>
      {shown.map(({ course, start, end, phase }) => (
        <button key={course.name + start} type="button" class="st-concurrent" onClick={() => onCourse(course)}>
          <span>
            <small class={clashes.length ? 'is-clash' : ''}>{clashes.length ? '课表时间重叠' : phase === 'now' ? '正在上课' : '下一节课'}</small>
            <strong>{course.name}　<span>{start}–{end}</span></strong>
          </span>
          <span>{place(course)}</span>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      ))}
    </section>
  )
}

function Layer({ layer, color, preview, onClick }: { layer: Stratum; color?: CourseColor; preview?: boolean; onClick: () => void }) {
  const { course } = layer
  const past = !preview && layer.phase === 'past'
  return (
    <Band
      seed={`${course.name}${course.startPeriod}`}
      color={color}
      class={past ? 'is-past' : 'is-layer'}
      label={`${layer.start} ${course.name}，${place(course)}${past ? '，已下课' : ''}`}
      onClick={onClick}
    >
      <span class="st-time">{layer.start}</span>
      <span class="st-copy"><strong>{course.name}</strong>{!past && <small>{place(course)}</small>}</span>
      <span class="st-end">{past ? '已下课' : layer.end}</span>
    </Band>
  )
}

function WeekCores({ state, today, colors, onOpen }: {
  state: AppState
  today: string
  colors: Map<string, CourseColor>
  onOpen: (date: string) => void
}) {
  const first = monday(today)
  const open = toMinutes(state.periods[0].start)
  const span = toMinutes(state.periods[state.periods.length - 1].end) - open
  return (
    <section class="st-week" aria-label="这一周">
      <h2 class="st-h2">这一周</h2>
      <div class="st-cores">
        {Array.from({ length: 7 }, (_, i) => addDays(first, i)).map((date, i) => {
          const list = coursesOn(state, date) as CourseBlock[]
          return (
            <button
              key={date}
              type="button"
              class={`st-core ${date === today ? 'is-today' : ''}`}
              aria-label={`周${DAYS[i]} ${prettyDate(date)}，${list.length} 节课`}
              onClick={() => onOpen(date)}
            >
              <span class="st-core-body">
                {dayStrata(list, state.periods, 0).map(l => (
                  <i key={`${l.start}${l.course.name}`} style={{
                    top: `${(toMinutes(l.start) - open) / span * 100}%`,
                    height: `${(toMinutes(l.end) - toMinutes(l.start)) / span * 100}%`,
                    background: colors.get(l.course.name)?.bg,
                  }} />
                ))}
              </span>
              <strong>{DAYS[i]}</strong>
              <small>{+date.slice(-2)}</small>
            </button>
          )
        })}
      </div>
    </section>
  )
}

export function StrataHome(props: HomeProps) {
  const { announcement, onOpenSchedule } = props
  const {
    state, onSelectCourse, now, today, nowMinutes, todayCourses, next, todos, checkingId, completeTodo, readAnnouncement,
    greet, weekText, hasUnreadAnn, showAnnBar,
  } = useHomeToday(props)
  const colors = useMemo(() => buildCourseColorMap(state.courses, 'strata'), [state.courses])

  const { upcoming: exams } = useExamTimeline(state.exams, now)
  const focus = examFocus(exams[0], now)
  const layers = dayStrata(todayCourses, state.periods, nowMinutes)
  const surface = layers[0] && layers[0].phase !== 'past' ? layers[0] : null
  const buried = surface ? layers.slice(1) : layers
  // 今天已经没有课：露出山水，下面铺下一个有课的日子。
  const nextDay = !surface && next ? next.date : null
  const nextLayers = nextDay ? dayStrata(coursesOn(state, nextDay) as CourseBlock[], state.periods, 0) : []

  const upcoming = nextDay ? `下一节在${relativeDate(nextDay, today)}　周${DAYS[weekday(nextDay) - 1]}` : '接下来没有课'
  const rest = !state.courses.length ? { title: '还没有课表', note: '去课表页同步教务，或手动添加课程' }
    : layers.length ? { title: '今天的课上完了', note: upcoming }
    : { title: '今天没有课', note: upcoming }

  return (
    <div class="tab-view st-home">
      <header class="st-head">
        <div>
          <h1>{greet}</h1>
          <p>{prettyDate(today)}　周{DAYS[weekday(today) - 1]}　{weekText}</p>
        </div>
        <div class="st-tools">
          {state.demo && (
            <button type="button" class="st-tool" onClick={props.onOpenDemoSheet}><FlaskConical size={15} />演示</button>
          )}
          {announcement && (
            <button type="button" class="st-tool is-icon" onClick={readAnnouncement} aria-label={`公告：${announcement.title}`}>
              <Bell size={18} />{hasUnreadAnn && <i />}
            </button>
          )}
        </div>
      </header>

      {announcement && showAnnBar && (
        <button type="button" class={`st-ann ${announcement.level}`} onClick={readAnnouncement}>
          <Megaphone size={16} /><span>{announcement.title}</span><ChevronRight size={15} />
        </button>
      )}

      {focus ? (
        <ExamSurface
          focus={focus}
          now={now}
          state={state}
          changes={props.examChanges}
          layers={layers}
          color={examColor(focus.item.ex.course, colors)}
          onOpen={() => props.onOpenSub('exams')}
          onCourse={onSelectCourse}
        />
      ) : (
        <>
          <section class="st-section" aria-label="今日课程">
            {surface
              ? <Surface layer={surface} color={colors.get(surface.course.name)} onClick={() => onSelectCourse(surface.course)} />
              : (
                <button type="button" class="st-rest" onClick={() => onOpenSchedule(nextDay || today)}>
                  <Landscape id="home" />
                  <span class="st-rest-copy"><strong>{rest.title}</strong><small>{rest.note}</small></span>
                </button>
              )}
            {nextLayers.map(l => (
              <Layer key={`next${l.start}${l.course.name}`} layer={l} preview color={colors.get(l.course.name)} onClick={() => onSelectCourse(l.course)} />
            ))}
            {buried.map(l => (
              <Layer key={`${l.start}${l.course.name}`} layer={l} color={colors.get(l.course.name)} onClick={() => onSelectCourse(l.course)} />
            ))}
          </section>

          <NextExam first={exams[0]} state={state} changes={props.examChanges} now={now} onOpen={() => props.onOpenSub('exams')} />
        </>
      )}
      <LiveUtilities {...props} state={state} />

      <div class="st-columns">
        <section class="st-todos" aria-label="待办">
          <div class="st-row-head">
            <h2 class="st-h2">待办{todos.length > 0 && <span>{todos.length}</span>}</h2>
            <button type="button" class="st-link" onClick={props.onAddNote}><Plus size={15} />记一条</button>
          </div>
          {todos.length === 0 && <p class="st-quiet">都做完了。</p>}
          {todos.slice(0, 5).map(item => {
            const checked = checkingId === item.id
            return (
              <div class={`st-todo ${checked ? 'is-checking' : ''} ${item.urgent ? 'is-urgent' : ''}`} key={item.id}>
                <button type="button" class={`note-check ${checked ? 'done' : ''}`} aria-label={`完成：${item.title}`} onClick={() => completeTodo(item)}>
                  <Check size={14} strokeWidth={2.8} />
                </button>
                <button type="button" class="st-todo-main" onClick={() => item.src === 'xxt' ? props.onOpenSub('notices') : props.onEditNote(item.note, item.idx)}>
                  <strong>{item.title}</strong>
                  <small>{item.src === 'xxt' && '学习通　'}{item.reminder > 1 && `催交 ${item.reminder} 次　`}{item.meta}</small>
                </button>
                {item.dueText && <span class="st-due">{item.dueText}</span>}
              </div>
            )
          })}
          {todos.length > 5 && (
            <button type="button" class="st-link st-more" onClick={props.onStudy}>还有 {todos.length - 5} 项<ChevronRight size={15} /></button>
          )}
        </section>
        <WeekCores state={state} today={today} colors={colors} onOpen={onOpenSchedule} />
      </div>
    </div>
  )
}
