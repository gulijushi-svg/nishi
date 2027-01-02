import { useState } from 'preact/hooks'
import { CalendarClock, ChevronDown, Clock, LogIn, MapPin, RefreshCw } from 'lucide-preact'
import { SubHeader } from '../../components/Primitives'
import type { AccountsSummary, AppState } from '../../types'
import { useMinute } from '../../useMinute'
import { examSyncLabel, type ExamChanges } from '../../examSync'
import { StrataExams } from '../../strata/StrataExams'
import type { InterfaceId } from '../../theme'
import { useExamTimeline } from './examTimeline'
import '../../styles/grades-exams.css'

export { parseExamDetail, parseExamStart, type ExamTimeInfo } from './examTimeline'

export function ExamsPage({
  ui,
  state,
  accounts,
  examChanges,
  onBack,
  onSyncExams,
  onOpenTeachingLogin,
}: {
  ui?: InterfaceId
  state: AppState
  accounts: AccountsSummary
  examChanges?: ExamChanges | null
  onBack: () => void
  onSyncExams: () => Promise<void>
  onOpenTeachingLogin: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [pastOpen, setPastOpen] = useState(false)

  const now = useMinute()
  const { upcoming, past } = useExamTimeline(state.exams, now)
  const syncLabel = examSyncLabel(state.examsSyncedAt, Boolean(examChanges?.failed), now, state.exams.length > 0)
  const nextExam = upcoming[0]

  const sync = async () => {
    if (busy) return
    if (!accounts.teaching.connected) {
      onOpenTeachingLogin()
      return
    }
    setBusy(true)
    try { await onSyncExams() } finally { setBusy(false) }
  }

  const header = (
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
  )
  if (ui === 'strata') {
    return (
      <div class="sub-view">
        {header}
        <StrataExams
          courses={state.courses}
          upcoming={upcoming}
          past={past}
          now={now}
          syncLabel={syncLabel}
          changes={examChanges}
          connected={accounts.teaching.connected}
          onLogin={onOpenTeachingLogin}
        />
      </div>
    )
  }

  const renderTicket = (item: (typeof upcoming)[number], isPast: boolean) => {
    const { ex, idx, info, days, place, seat } = item
    const isSoon = !isPast && days !== null && days <= 1

    let statusLabel = '待定'
    let statusCls = ''
    if (isPast) {
      statusLabel = '已结束'
      statusCls = 'past'
    } else if (days !== null) {
      if (item.ongoing) {
        statusLabel = '进行中'
        statusCls = 'ongoing'
      } else if (info.clock || days > 0) {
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
            <span class={`exam-seat-value ${seat ? '' : 'is-tbd'}`}>{seat || '待定'}</span>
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
      {header}
      <div class="sub-pad">
        {nextExam ? (
          <section class="exam-hero" aria-label={nextExam.ongoing ? '当前考试' : nextExam.days === null ? '考试日期待定' : '下一场考试倒计时'}>
            <div class="exam-hero-top">
              <div>
                <div class="exam-hero-eyebrow">
                  {nextExam.ongoing ? '当前考试' : nextExam.days === null ? '考试安排' : nextExam.days > 1 ? '距下一场考试' : '下一场考试'}
                </div>
                <div class="exam-countdown">
                  {nextExam.days === null ? (
                    <span class="exam-cd-text">日期待定</span>
                  ) : nextExam.days > 1 ? (
                    <span class="exam-cd-text"><strong>{nextExam.days}</strong> 天</span>
                  ) : (
                    <span class="exam-cd-today">{nextExam.countdown}</span>
                  )}
                </div>
              </div>
              {nextExam.days !== null && (
                <span class="exam-hero-days-badge">
                  {nextExam.info.month}月{nextExam.info.day}日 · {nextExam.info.weekday}
                </span>
              )}
            </div>

            <h2 class="exam-hero-course">{nextExam.ex.course}</h2>
            {nextExam.ex.examName && <div class="exam-hero-exam-name">{nextExam.ex.examName}</div>}
            <div class="exam-hero-meta">
              <div class="exam-hero-meta-row">
                <Clock size={14} />
                <span>{nextExam.info.clock || nextExam.time}</span>
              </div>
              <div class="exam-hero-meta-row">
                <MapPin size={14} />
                <span>{nextExam.location || '地点待教务公布'}</span>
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

        {syncLabel && (
          <section class="exam-sync-status" role="status">
            <span>{syncLabel}</span>
            {!!examChanges?.notes.length && (
              <ul>{examChanges.notes.map((note, i) => <li key={i}>{note.text}</li>)}</ul>
            )}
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
