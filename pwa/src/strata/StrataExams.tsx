import { useMemo } from 'preact/hooks'
import { ChevronDown, ChevronRight } from 'lucide-preact'
import { buildCourseColorMap, type CourseColor } from '../theme'
import type { CourseBlock } from '../types'
import type { ExamChangeNote, ExamChanges } from '../examSync'
import type { ExamSitting } from '../views/academic/examTimeline'
import { Bedding, pigment } from './Band'
import { Landscape } from './Landscape'
import { examColor, examFocus } from './examDisplay'
import { ridge } from './geology'
import './exams.css'

const hills = [0.96, 0.77, 0.54, 0.32].map((scale, i) =>
  ridge('exam' + i, [
    { x: 34, h: 17, w: 90 }, { x: 155, h: 42, w: 62 }, { x: 240, h: 68, w: 48 },
    { x: 333, h: 112, w: 58 }, { x: 399, h: 74, w: 54 },
  ], [0, 410], 146, scale),
)

function ExamHills() {
  return (
    <svg class="st-exam-hills" viewBox="0 0 400 146" preserveAspectRatio="none" aria-hidden="true">
      {hills.map(path => <path key={path} d={path + 'V150H0Z'} />)}
    </svg>
  )
}

function dateText({ info }: ExamSitting) {
  return info.start === null ? '日期待定' : `${info.month}月${info.day}日　${info.weekday}`
}

function examName({ ex }: ExamSitting) {
  return ex.examName && ex.examName !== ex.course ? ex.examName : ''
}

// Preserve campus-specific notes when a date or time cannot be parsed.
// A bare date or clock range already appears in the two labels above the course.
function timeNote({ ex, info }: ExamSitting) {
  const raw = String(ex.time || '').trim()
  if (!raw || (info.clock && info.start !== null)) return ''
  if (info.start !== null && /^[\d\s年./月号日-]+$/.test(raw)) return ''
  if (info.clock && /^[\d\s:：~～—–至-]+$/.test(raw)) return ''
  return /^(?:具体)?(?:日期|时间|考试时间)?待定$/.test(raw) ? '' : raw
}

// Some schools publish a full row and seat description instead of a short number.
const wideSeat = (seat: string) => !/^(?:[A-Za-z0-9-]{1,3}|.{0,2})$/.test(seat)

function ExamHead({ item, now, color }: { item: ExamSitting; now: Date; color: CourseColor }) {
  const focus = examFocus(item, now)
  const note = timeNote(item)
  const [from, to] = item.info.clock.split('–')
  const live = item.info.end === null ? '已开考，结束时间待定' : '考试进行中'
  const status = item.ongoing ? live : focus ? `${focus.minutes} 分钟后开考` : item.countdown || '下一场考试'
  return (
    <article
      class="st-band st-exam-head"
      style={pigment(color)}
      data-light={color.title !== '#ffffff'}
      aria-label={item.ongoing ? '当前考试' : item.days === null ? '考试日期待定' : '下一场考试'}
    >
      <Bedding seed={item.ex.course} />
      <ExamHills />
      <div class="st-exam-top">
        <strong>{status}</strong>
        <span>{dateText(item)}</span>
      </div>
      <div class="st-exam-title">
        <div class="st-exam-clock">
          {from ? <><strong>{from}</strong>{to && <span>– {to}</span>}</> : <strong class="is-tbd">时间待定</strong>}
        </div>
        <h2>{item.ex.course}</h2>
        {examName(item) && <p>{examName(item)}</p>}
        {note && <p>{note}</p>}
      </div>
      <div class="st-exam-location" data-wide-seat={wideSeat(item.seat)}>
        <span><small>考场</small><strong>{item.place || '待公布'}</strong></span>
        <span><small>座位</small><strong>{item.seat || '待定'}</strong></span>
      </div>
    </article>
  )
}

function ExamRow({ item, color }: { item: ExamSitting; color?: CourseColor }) {
  const { ex, info, place, seat } = item
  const time = info.clock || '时间待定'
  const status = info.end === null ? '已开考' : '进行中'
  const note = timeNote(item)
  return (
    <article
      class={color ? 'st-band st-exam-row' : 'st-exam-row is-past'}
      data-wide-seat={wideSeat(seat)}
      style={color && pigment(color)}
    >
      {color && <Bedding seed={ex.course + ex.time} />}
      <div class="st-exam-day">
        {info.start !== null
          ? <><strong>{info.month}月{info.day}日</strong><small>{info.weekday}</small></>
          : <strong>日期待定</strong>}
      </div>
      <div class="st-exam-info">
        <h3>{ex.course}</h3>
        {examName(item) && <small>{examName(item)}</small>}
        <strong>{item.ongoing && status + ' · '}{time}</strong>
        {note && <small>{note}</small>}
        <small>{place || '考场待公布'}</small>
      </div>
      <div class="st-exam-seat"><small>座位</small><strong>{seat || '待定'}</strong></div>
    </article>
  )
}

function SyncStatus({ label, notes = [], course }: { label: string; notes?: ExamChangeNote[]; course?: string }) {
  if (!label && !notes.length) return null
  // Keep the next room and seat above the fold when a whole exam roll changes.
  const primary = notes.length === 1 ? notes[0]
    : notes.find(n => n.course === course && n.kind === 'changed')
      || notes.find(n => n.course === course && n.kind === 'added')
  const others = notes.filter(n => n !== primary)
  return (
    <div class="exam-sync-status">
      <div role="status">
        {label && <span>{label}</span>}
        {primary && <ul><li>{primary.text}</li></ul>}
      </div>
      {others.length > 0 && (
        <details class="st-exam-changes">
          <summary>{primary ? '另有 ' : ''}{others.length} 条考试变更<ChevronDown size={16} /></summary>
          <ul>{others.map((note, i) => <li key={i}>{note.text}</li>)}</ul>
        </details>
      )}
    </div>
  )
}

export function StrataExams({ courses, upcoming, past, now, syncLabel, changes, connected, onLogin }: {
  courses: CourseBlock[]
  upcoming: ExamSitting[]
  past: ExamSitting[]
  now: Date
  syncLabel: string
  changes?: ExamChanges | null
  connected: boolean
  onLogin: () => void
}) {
  const colors = useMemo(() => buildCourseColorMap(courses, 'strata'), [courses])
  const [first, ...remaining] = upcoming
  return (
    <div class="st-exams">
      <section class="st-exam-status" aria-label="考试同步">
        <div>
          <strong>{first ? `未结束 ${upcoming.length} 场` : '考试记录'}</strong>
          {connected
            ? <span>教务已连接</span>
            : <button type="button" onClick={onLogin}>登录教务同步考试<ChevronRight size={15} /></button>}
        </div>
        <SyncStatus label={syncLabel} notes={changes?.notes} course={first?.ex.course} />
      </section>
      {first ? (
        <section class="st-exam-stack" aria-label="未结束考试">
          <ExamHead item={first} now={now} color={examColor(first.ex.course, colors)} />
          {remaining.map(item => (
            <ExamRow key={item.idx} item={item} color={examColor(item.ex.course, colors)} />
          ))}
          <div class="st-exam-foot"><Bedding seed="exam-base" /></div>
        </section>
      ) : (
        <section class="st-exam-rest">
          <h2>{past.length ? '考试都结束了' : '暂无考试安排'}</h2>
          <p>{past.length ? '可以在下方回看已结束的考试。' : '教务发布后，可同步时间、考场和座位。'}</p>
          <div class="st-exam-panorama"><Landscape id="exams" /></div>
        </section>
      )}
      {past.length > 0 && (
        <details class="st-exam-past">
          <summary>已结束 {past.length} 场<ChevronDown size={17} /></summary>
          {past.map(item => <ExamRow key={item.idx} item={item} />)}
        </details>
      )}
    </div>
  )
}
