import { useMemo, useState } from 'preact/hooks'
import {
  Bell, BookOpen, CalendarClock, Check, ChevronRight, DoorOpen, FileText, Plus, Trophy,
} from 'lucide-preact'
import { summarizeGrades } from '../../../grades.js'
import { dateKey, diffDays } from '../../../calendar.js'
import { Segmented } from '../../components/Primitives'
import type { AccountsSummary, AppState, CourseNote, SubRoute } from '../../types'
import '../../styles/profile-study.css'

function relativeDueLabel(day: string, today: string): string {
  const diff = diffDays(today, day)
  if (diff < 0) return `已逾期 ${Math.abs(diff)} 天`
  if (diff === 0) return '今天截止'
  if (diff === 1) return '明天截止'
  return `${+day.slice(5, 7)}月${+day.slice(8)}日截止`
}

export function StudyTabView({
  state,
  accounts,
  onOpenSub,
  onAddNote,
  onEditNote,
  onToggleNote,
}: {
  state: AppState
  accounts: AccountsSummary
  onOpenSub: (sub: Exclude<SubRoute, null>) => void
  onAddNote: () => void
  onEditNote: (note: CourseNote, idx: number) => void
  onToggleNote: (idx: number) => void
}) {
  const [filter, setFilter] = useState<string>('全部')
  const gradeSum = useMemo(() => summarizeGrades(state.grades), [state.grades])
  const tasks = state.notices?.tasks || []
  const doneKeys = state.doneTaskKeys || []
  const openTasks = useMemo(() => tasks.filter(t => !doneKeys.includes(t.key)), [tasks, doneKeys])
  const topTasks = openTasks.slice(0, 3)
  const showTasksInFlow = filter === '全部' || filter === '作业'

  const visibleNotes = useMemo(() => state.notes
    .map((n, idx) => ({ n, idx }))
    .filter(({ n }) => filter === '全部' || n.kind === filter)
    .sort((a, b) => Number(a.n.done) - Number(b.n.done) || (a.n.due || '9').localeCompare(b.n.due || '9')), [state.notes, filter])

  const openNotes = state.notes.filter(n => !n.done && n.kind !== '笔记').length
  const totalOpen = openNotes + openTasks.length
  const today = dateKey()
  const dueLabel = (day: string) => relativeDueLabel(day, today)

  const upcomingExams = useMemo(() => {
    return state.exams.slice(0, 2).map(ex => {
      const m = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(ex.time || '')
      const day = m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : ''
      return { ex, day }
    })
  }, [state.exams])

  return (
    <div class="tab-view study-view profile-study-view">
      <header class="page-native-head">
        <div class="page-head-row">
          <div>
            <h1 class="page-native-title">学习中心</h1>
            <p class="page-native-sub">
              {totalOpen ? `还有 ${totalOpen} 项待办${openTasks.length ? `（含学习通 ${openTasks.length} 项）` : ''}` : state.notes.length ? '待办已清空' : '作业、考点与学业记录'}
            </p>
          </div>
          <button type="button" class="btn primary sm" onClick={onAddNote}>
            <Plus size={15} />记一条
          </button>
        </div>
      </header>

      <div class="page-native-body">
        <div class="kpi-strip study-summary" role="group" aria-label="学业概览">
          <button type="button" class="kpi-cell lead" style={{ textAlign: 'left', background: 'transparent' }} onClick={() => onOpenSub('grades')} aria-label="查看学业成绩">
            <span>平均绩点</span>
            <strong>{gradeSum.gpa !== null ? gradeSum.gpa.toFixed(2) : '--'}</strong>
            <span class="kpi-sub">{state.grades.length ? `${state.grades.length} 门成绩` : '暂无成绩'}</span>
          </button>
          <div class="kpi-cell">
            <span>已修学分</span>
            <strong>{gradeSum.credits.toFixed(1)}</strong>
            <span class="kpi-sub">通过 {gradeSum.passed} 门</span>
          </div>
          <div class={`kpi-cell ${totalOpen > 0 ? 'warn' : ''}`}>
            <span>未完成</span>
            <strong>{totalOpen}</strong>
            <span class="kpi-sub">学习通 {openTasks.length} · 笔记 {openNotes}</span>
          </div>
        </div>

        <div class="study-flow">
          <div class="study-flow-main">
            <section class="study-tasks-section" aria-label="待办与笔记">
              <div class="section-label" style={{ marginTop: 0 }}>
                <span>作业与待办</span>
                <small>{visibleNotes.length + (showTasksInFlow ? topTasks.length : 0)} 项显示中</small>
              </div>

              <div class="study-filter-bar">
                <Segmented
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { value: '全部', label: '全部', count: state.notes.length },
                    { value: '作业', label: '作业', count: state.notes.filter(n => n.kind === '作业').length },
                    { value: '笔记', label: '笔记', count: state.notes.filter(n => n.kind === '笔记').length },
                    { value: '考点', label: '考点', count: state.notes.filter(n => n.kind === '考点').length },
                  ]}
                />
              </div>

              {showTasksInFlow && topTasks.length > 0 && (
                <div class="study-xuexitong" aria-label="学习通待办">
                  <div class="study-panel-head">
                    <div class="study-panel-head-text">
                      <strong>学习通待办</strong>
                      <small>{openTasks.length > 3 ? `显示前 3 项，共 ${openTasks.length} 项未完成` : `${openTasks.length} 项未完成`}</small>
                    </div>
                    <span class="study-source-badge">学习通</span>
                  </div>
                  <div>
                    {topTasks.map(t => {
                      const overdue = Boolean(t.deadline && /\d{4}-\d{1,2}-\d{1,2}/.test(t.deadline) && t.deadline.slice(0, 10) < today)
                      return (
                        <button type="button" key={t.key} class="group-row study-xtt-row" onClick={() => onOpenSub('notices')}>
                          <span class="ps-row-icon accent" aria-hidden="true"><Bell size={16} strokeWidth={1.8} /></span>
                          <div class="body">
                            <strong class="study-xtt-title">{t.title || t.courseName || '学习通任务'}</strong>
                            <span class="study-xtt-meta">
                              {t.courseName && t.title && <span>{t.courseName}</span>}
                              <span>{t.kind || '任务'}</span>
                              {(t.deadline || t.timeText) && (
                                <span class={overdue ? 'study-xtt-due' : ''}>{t.deadline ? `截止 ${t.deadline}` : t.timeText}</span>
                              )}
                            </span>
                          </div>
                          <ChevronRight size={15} color="var(--ink-muted)" aria-hidden="true" />
                        </button>
                      )
                    })}
                  </div>
                  <button type="button" class="study-more-link" onClick={() => onOpenSub('notices')}>
                    前往学习通查看全部 {openTasks.length} 项待办
                  </button>
                </div>
              )}

              <div class="section-label" style={{ marginTop: showTasksInFlow && topTasks.length > 0 ? 14 : 0 }}>
                <span>我的作业与笔记</span>
                <small>{state.notes.length} 条记录</small>
              </div>

              {visibleNotes.length ? (
                <div class="group-card">
                  {visibleNotes.map(({ n, idx }) => {
                    const actionable = n.kind !== '笔记'
                    const isUrgent = !n.done && Boolean(n.due) && n.due <= today
                    return (
                      <div key={`${idx}-${n.content}`} class={`group-row study-note ${n.done ? 'done' : ''}`}>
                        {actionable ? (
                          <button
                            type="button"
                            class={`note-check ${n.done ? 'done' : ''}`}
                            onClick={() => onToggleNote(idx)}
                            aria-pressed={n.done}
                            aria-label={`${n.done ? '标为未完成' : '标为已完成'}：${n.content}`}
                          >
                            <Check size={14} strokeWidth={2.8} />
                          </button>
                        ) : (
                          <span class="ps-row-icon" aria-hidden="true"><FileText size={16} strokeWidth={1.8} /></span>
                        )}
                        <button type="button" class="body" onClick={() => onEditNote(n, idx)}>
                          <strong>{n.content}</strong>
                          <span class="note-meta">
                            <span class="study-note-kind">{n.kind}</span>
                            {n.course && (
                              <>
                                <span class="study-note-sep" aria-hidden="true">·</span>
                                <span class="note-course">{n.course}</span>
                              </>
                            )}
                            {n.due && (
                              <span class={`note-meta-date ${isUrgent ? 'study-note-due-urgent' : ''}`}>{dueLabel(n.due)}</span>
                            )}
                          </span>
                        </button>
                        <button
                          type="button"
                          class="icon-circle"
                          style={{ width: 30, height: 30, flex: 'none' }}
                          onClick={() => onEditNote(n, idx)}
                          aria-label={`编辑：${n.content}`}
                        >
                          <ChevronRight size={15} color="var(--ink-muted)" aria-hidden="true" />
                        </button>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div class="study-empty empty-box">
                  <FileText size={24} />
                  <span>{filter === '全部' ? '还没有本地作业或笔记' : `暂无${filter}记录`}</span>
                  <button type="button" class="btn-text" onClick={onAddNote}><Plus size={15} />记一条</button>
                </div>
              )}
            </section>
          </div>

          <aside class="study-flow-side" aria-label="学业工具与考试">
            <section class="study-tools-col">
              <div class="section-label" style={{ marginTop: 0 }}>
                <span>学业工具</span>
                <small>{accounts.xuexitong?.connected ? '学习通已连接' : '教务与校园服务'}</small>
              </div>
              <div class="study-tools-strip study-tools-grid">
                <button type="button" class="study-tool-cap" onClick={() => onOpenSub('grades')}>
                  <span class="study-tool-top">
                    <span class="ps-row-icon accent"><Trophy size={17} strokeWidth={1.8} /></span>
                  </span>
                  <span class="study-tool-label">学业成绩</span>
                </button>

                <button type="button" class="study-tool-cap" onClick={() => onOpenSub('exams')}>
                  <span class="study-tool-top">
                    <span class="ps-row-icon accent"><CalendarClock size={17} strokeWidth={1.8} /></span>
                    {state.exams.length > 0 && <span class="study-tool-badge">{state.exams.length} 场</span>}
                  </span>
                  <span class="study-tool-label">考试安排</span>
                </button>

                <button type="button" class="study-tool-cap" onClick={() => onOpenSub('notices')}>
                  <span class="study-tool-top">
                    <span class="ps-row-icon accent"><Bell size={17} strokeWidth={1.8} /></span>
                    {openTasks.length > 0 && <span class="study-tool-badge">{openTasks.length}</span>}
                  </span>
                  <span class="study-tool-label">学习通</span>
                </button>

                <button type="button" class="study-tool-cap" onClick={() => onOpenSub('classroom')}>
                  <span class="study-tool-top">
                    <span class="ps-row-icon accent"><DoorOpen size={17} strokeWidth={1.8} /></span>
                  </span>
                  <span class="study-tool-label">空教室</span>
                </button>
              </div>
            </section>

            <section class="study-exam-list" aria-label="近期考试">
              <div class="study-panel-head">
                <div class="study-panel-head-text">
                  <strong>近期考试</strong>
                  <small>{upcomingExams.length ? '最近 2 场' : '暂无安排'}</small>
                </div>
                <button type="button" class="btn-text" onClick={() => onOpenSub('exams')}>
                  全部<ChevronRight size={14} />
                </button>
              </div>
              {upcomingExams.length ? (
                <div>
                  {upcomingExams.map(({ ex, day }, i) => {
                    const left = day ? diffDays(today, day) : null
                    const leftText = left === null ? '' : left < 0 ? '已结束' : left === 0 ? '今天考试' : left === 1 ? '明天考试' : `${left} 天后`
                    return (
                      <button type="button" key={`${ex.course}-${i}`} class="group-row study-exam-row" onClick={() => onOpenSub('exams')}>
                        <div class="body">
                          <strong>{ex.course}</strong>
                          <span class="study-exam-time">{ex.time || '时间待定'}</span>
                          {(ex.place || ex.campus || ex.seat) && (
                            <small>{[ex.campus, ex.place, ex.seat && `座位 ${ex.seat}`].filter(Boolean).join(' · ')}</small>
                          )}
                        </div>
                        {leftText && <span class={left !== null && left >= 0 && left <= 1 ? 'study-note-due-urgent' : 'study-exam-time'} style={{ flexShrink: 0 }}>{leftText}</span>}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <button type="button" class="group-row" onClick={() => onOpenSub('exams')}>
                  <span class="ps-row-icon"><BookOpen size={16} /></span>
                  <div class="body"><small style={{ marginTop: 0 }}>同步教务后可在这里查看最近两场考试倒计时</small></div>
                  <ChevronRight size={15} color="var(--ink-muted)" />
                </button>
              )}
            </section>
          </aside>
        </div>
      </div>
    </div>
  )
}
