import { useEffect, useMemo, useState } from 'preact/hooks'
import {
  Bell, BookOpen, CalendarClock, Check, CheckCircle2, ChevronLeft, ChevronRight, DoorOpen,
  ExternalLink, FileText, GraduationCap, Loader2, LogOut, Pencil, Plus, RefreshCw, Search,
  Sparkles, Trash2, Trophy, Upload,
} from 'lucide-preact'
import { api } from '../api'
import { isPassed, numericScore, summarizeGrades } from '../../grades.js'
import { currentWeek } from '../../data.js'
import { addDays, dateKey, weekday } from '../../calendar.js'
import { IceCard, Segmented, StatusPillBar, SubHeader, fmtClock, maskPhone } from '../components/Primitives'
import type {
  AccountsSummary, AppState, CourseNote, GradeRecord, NoticeChange, SubRoute,
} from '../types'

const DAYS = '一二三四五六日'

export function StudyTabView({
  state,
  accounts,
  onOpenSub,
  onAddNote,
  onEditNote,
  onToggleNote,
  onDeleteNote,
}: {
  state: AppState
  accounts: AccountsSummary
  onOpenSub: (sub: Exclude<SubRoute, null>) => void
  onAddNote: () => void
  onEditNote: (note: CourseNote, idx: number) => void
  onToggleNote: (idx: number) => void
  onDeleteNote: (idx: number) => void
}) {
  const [filter, setFilter] = useState<string>('全部')
  const gradeSum = useMemo(() => summarizeGrades(state.grades), [state.grades])
  const openTasks = state.notices.tasks.filter(t => !state.doneTaskKeys.includes(t.key))

  const visibleNotes = useMemo(() => state.notes
    .map((n, idx) => ({ n, idx }))
    .filter(({ n }) => filter === '全部' || n.kind === filter)
    .sort((a, b) => Number(a.n.done) - Number(b.n.done) || (a.n.due || '9').localeCompare(b.n.due || '9')), [state.notes, filter])

  const openNotes = state.notes.filter(n => !n.done && n.kind !== '笔记').length
  const totalOpen = openNotes + openTasks.length
  const today = dateKey()
  const dueLabel = (day: string) => day === today ? '今天截止'
    : day === addDays(today, 1) ? '明天截止' : `${+day.slice(5, 7)}月${+day.slice(8)}日截止`

  return (
    <div class="tab-view study-view">
      {/* 移动端：湖畔天光学业顶幅 */}
      <header class="tab-horizon study-horizon mobile-only">
        <div class="tab-horizon-bar">
          <div>
            <h1>学习中心</h1>
            <p class="tab-horizon-sub">{totalOpen ? `还有 ${totalOpen} 项待办（含学习通 ${openTasks.length} 项）` : state.notes.length ? '待办已清空' : '作业、考点与学业记录'}</p>
          </div>
          <button type="button" class="sky-btn" onClick={onAddNote}>
            <Plus size={15} />记一条
          </button>
        </div>
        <div class="study-horizon-metrics">
          <div class="study-h-stat">
            <span>平均绩点</span>
            <strong>{gradeSum.gpa !== null ? gradeSum.gpa.toFixed(2) : '--'}</strong>
          </div>
          <div class="study-h-stat sm">
            <span>已修学分</span>
            <strong>{gradeSum.credits.toFixed(1)}</strong>
          </div>
          <div class="study-h-stat sm">
            <span>未完成</span>
            <strong>{totalOpen}</strong>
          </div>
        </div>
      </header>

      <div class="horizon-sheet">
        <div class="study-desktop-head">
          <div>
            <h1>学习中心</h1>
            <div class="study-desktop-kpis">
              <div class="lead"><span>平均绩点</span><strong>{gradeSum.gpa !== null ? gradeSum.gpa.toFixed(2) : '--'}</strong></div>
              <div><span>已修学分</span><strong>{gradeSum.credits.toFixed(1)}</strong></div>
              <div><span>未完成待办</span><strong>{totalOpen}</strong></div>
            </div>
          </div>
          <button type="button" class="btn primary sm" onClick={onAddNote}>
            <Plus size={15} />记一条
          </button>
        </div>

        <div class="study-layout">
          <section class="study-tools-col">
            <div class="section-label" style={{ marginTop: 0 }}>
              <span>学业工具</span>
            </div>
            <div class="study-tools-strip">
              <button type="button" class="study-tool-cap" onClick={() => onOpenSub('grades')}>
                <span class="stc-left">
                  <span class="row-ico"><Trophy size={17} strokeWidth={1.8} /></span>
                  <strong>学业成绩</strong>
                </span>
                <span class="stc-val accent">{gradeSum.gpa !== null ? gradeSum.gpa.toFixed(2) : '查看'}</span>
              </button>

              <button type="button" class="study-tool-cap" onClick={() => onOpenSub('exams')}>
                <span class="stc-left">
                  <span class="row-ico"><CalendarClock size={17} strokeWidth={1.8} /></span>
                  <strong>考试安排</strong>
                </span>
                <span class="stc-val">{state.exams.length ? `${state.exams.length} 场` : '未公布'}</span>
              </button>

              <button type="button" class="study-tool-cap" onClick={() => onOpenSub('notices')}>
                <span class="stc-left">
                  <span class="row-ico"><Bell size={17} strokeWidth={1.8} /></span>
                  <strong>学习通</strong>
                </span>
                <span class="stc-val">{openTasks.length ? `${openTasks.length} 项` : (accounts.xuexitong.connected ? '已连' : '未连')}</span>
              </button>

              <button type="button" class="study-tool-cap" onClick={() => onOpenSub('classroom')}>
                <span class="stc-left">
                  <span class="row-ico"><DoorOpen size={17} strokeWidth={1.8} /></span>
                  <strong>空教室</strong>
                </span>
                <span class="stc-val">查询</span>
              </button>
            </div>
          </section>

          <section class="study-notes-col">
            <div class="section-label" style={{ marginTop: 0 }}>
              <span>作业与笔记</span>
              <small>{state.notes.length} 条记录</small>
            </div>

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

            {visibleNotes.length ? (
              <div class="group-card">
                {visibleNotes.map(({ n, idx }) => (
                  <div key={idx} class={`group-row study-note ${n.done ? 'done' : ''}`}>
                    <button type="button" class={`note-check ${n.done ? 'done' : ''}`} onClick={() => onToggleNote(idx)}
                      aria-pressed={n.done} aria-label={n.done ? '标为未完成' : '标为已完成'}>
                      <Check size={14} strokeWidth={2.8} />
                    </button>
                    <button type="button" class="body" onClick={() => onEditNote(n, idx)}>
                      <strong>{n.content}</strong>
                      <span class="note-meta">
                        <span class={`pill-badge ${n.kind === '作业' ? 'warn' : n.kind === '考点' ? 'danger' : 'accent'}`}>{n.kind}</span>
                        {n.course && <span class="note-course">{n.course}</span>}
                        {n.due && <span class={!n.done && n.due <= today ? 'note-due' : ''}>{dueLabel(n.due)}</span>}
                      </span>
                    </button>
                    <button type="button" class="icon-circle del-btn" onClick={() => onDeleteNote(idx)} aria-label="删除">
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div class="empty-box">
                <FileText size={24} />
                <span>{filter === '全部' ? '还没有作业或笔记' : `暂无${filter}记录`}</span>
                <button type="button" class="btn-text" onClick={onAddNote}><Plus size={15} />新增记录</button>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

export function GradesPage({
  state,
  accounts,
  onBack,
  onSyncGrades,
  onOpenImport,
  onAddGrade,
  onEditGrade,
  onDeleteGrade,
  onOpenTeachingLogin,
}: {
  state: AppState
  accounts: AccountsSummary
  onBack: () => void
  onSyncGrades: () => Promise<void>
  onOpenImport: () => void
  onAddGrade: () => void
  onEditGrade: (g: GradeRecord, idx: number) => void
  onDeleteGrade: (idx: number) => void
  onOpenTeachingLogin: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const sum = useMemo(() => summarizeGrades(state.grades), [state.grades])

  const filtered = useMemo(() => state.grades
    .map((g, idx) => ({ g, idx }))
    .filter(({ g }) => !query.trim() || g.title.toLowerCase().includes(query.trim().toLowerCase())), [state.grades, query])

  const sync = async () => {
    if (!accounts.teaching.connected) return onOpenTeachingLogin()
    setBusy(true)
    try { await onSyncGrades() } finally { setBusy(false) }
  }

  return (
    <div class="sub-view">
      <header class="tab-horizon grades-horizon">
        <div class="grades-top-bar">
          <button type="button" class="icon-circle" onClick={onBack} aria-label="返回">
            <ChevronLeft size={21} strokeWidth={2.2} />
          </button>
          <h1>学业成绩</h1>
          <div class="right-acts">
            <button type="button" class="icon-circle" onClick={onOpenImport} aria-label="导入 JSON"><Upload size={17} /></button>
            <button type="button" class="icon-circle" onClick={onAddGrade} aria-label="手动录入"><Plus size={19} /></button>
          </div>
        </div>

        <div class="grades-hero-top">
          <div class="grades-lead">
            <div class="grades-metric">
              <span>平均绩点</span>
              <strong>{sum.gpa !== null ? sum.gpa.toFixed(2) : '--'}</strong>
            </div>
            <div class="grades-metric secondary">
              <span>加权均分</span>
              <strong>{sum.average !== null ? sum.average.toFixed(1) : '--'}</strong>
            </div>
          </div>
          <button type="button" class="sky-btn" onClick={sync} disabled={busy}>
            {busy ? <Loader2 size={14} class="spin" /> : <RefreshCw size={14} />}
            {accounts.teaching.connected ? '同步成绩' : '登录同步'}
          </button>
        </div>

        <div class="grades-meta-row">
          <span>累计学分<em>{sum.credits.toFixed(1)}</em></span>
          <span>已通过<em>{sum.passed} / {state.grades.length}</em></span>
        </div>
      </header>

      <div class="horizon-sheet">
        {state.grades.length > 4 && (
          <div class="search-bar">
            <Search size={16} color="var(--ink-muted)" />
            <input
              type="search"
              placeholder="搜索课程名称…"
              value={query}
              onInput={e => setQuery((e.target as HTMLInputElement).value)}
            />
          </div>
        )}

        {filtered.length ? (
          <div class="group-card">
            {filtered.map(({ g, idx }) => {
              const num = numericScore(g.grade)
              const passed = isPassed(g)
              const pillCls = !passed ? 'fail' : (num === null ? 'ok' : (num < 85 ? 'warm' : ''))
              const pct = num !== null && num > 0 ? `${Math.min(100, Math.max(0, num))}%` : (passed ? '100%' : '0%')
              return (
                <button
                  key={idx}
                  type="button"
                  class="group-row grade-row"
                  onClick={() => onEditGrade(g, idx)}
                >
                  <span class="body" style={{ textAlign: 'left' }}>
                    <strong>{g.title}</strong>
                    <small>
                      学分 {g.credit}{g.gradePoint !== null ? ` · 绩点 ${g.gradePoint}` : ' · 等级制'}
                    </small>
                    <span class={`grade-bar ${pillCls}`} aria-hidden="true">
                      <i style={{ '--score-pct': pct }} />
                    </span>
                  </span>
                  <span class={`score-pill ${pillCls}`}>{g.grade}</span>
                  <ChevronRight size={15} color="var(--ink-muted)" />
                </button>
              )
            })}
          </div>
        ) : (
          <div class="empty-box">
            <Trophy size={26} />
            <span>{query ? '没有匹配的课程成绩' : '暂无成绩记录，可同步教务或手动录入'}</span>
          </div>
        )}
      </div>
    </div>
  )
}

export function ExamsPage({
  state,
  accounts,
  onBack,
  onSyncExams,
  onOpenTeachingLogin,
}: {
  state: AppState
  accounts: AccountsSummary
  onBack: () => void
  onSyncExams: () => Promise<void>
  onOpenTeachingLogin: () => void
}) {
  const [busy, setBusy] = useState(false)
  const sync = async () => {
    if (!accounts.teaching.connected) return onOpenTeachingLogin()
    setBusy(true)
    try { await onSyncExams() } finally { setBusy(false) }
  }

  return (
    <div class="sub-view">
      <SubHeader
        title="考试安排"
        onBack={onBack}
        right={
          <button type="button" class="icon-circle" onClick={sync} disabled={busy} aria-label="刷新考试">
            <RefreshCw size={18} class={busy ? 'spin' : ''} />
          </button>
        }
      />

      <StatusPillBar
        connected={accounts.teaching.connected}
        label={accounts.teaching.connected ? `郑州师范教务 · ${accounts.teaching.account}` : '未连接教务系统'}
        right={
          <button type="button" class="btn-text" onClick={sync} disabled={busy}>
            {accounts.teaching.connected ? '同步考场' : '去登录'}
          </button>
        }
      />

      <IceCard>
        <div class="ice-row">
          <span class="ice-badge-ico"><Sparkles size={22} /></span>
          <div style={{ flex: 1 }}>
            <h2 class="ice-title">{state.exams.length ? `共 ${state.exams.length} 场考试安排` : '暂无已发布的考试'}</h2>
            <p class="ice-sub">{state.exams[0]?.time || '教务发布考场与座位号后可一键同步'}</p>
          </div>
        </div>
        <div class="ice-actions">
          <button type="button" class="ice-cta" onClick={sync} disabled={busy}>
            {busy ? <Loader2 size={17} class="spin" /> : <RefreshCw size={17} />}
            {accounts.teaching.connected ? '从教务拉取最新考场' : '登录教务账号'}
          </button>
        </div>
      </IceCard>

      {state.exams.length ? (
        <div style={{ display: 'grid', gap: 10 }}>
          {state.exams.map((ex, i) => (
            <div key={i} class="card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <strong style={{ fontSize: 16 }}>{ex.course}</strong>
                {ex.seat && <span class="pill-badge accent">座位 {ex.seat}</span>}
              </div>
              <div style={{ marginTop: 8, fontSize: 13.5, color: 'var(--ink-mid)', display: 'grid', gap: 3 }}>
                <div>时间：{ex.time || '待定'}</div>
                <div>地点：{[ex.campus, ex.place].filter(Boolean).join(' · ') || '待教务公布'}</div>
                {ex.examName && <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{ex.examName}</div>}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div class="card empty-box">
          <CalendarClock size={28} />
          <span>当前学期尚未查询到考试安排</span>
        </div>
      )}
    </div>
  )
}

export function NoticesPage({
  state,
  accounts,
  onBack,
  onLoginXuexitong,
  onLogoutXuexitong,
  onRefreshNotices,
  onImportBackupSchedule,
  onToggleTaskDone,
  onApplyChange,
  onToast,
}: {
  state: AppState
  accounts: AccountsSummary
  onBack: () => void
  onLoginXuexitong: (account: string, password: string) => Promise<void>
  onLogoutXuexitong: () => Promise<void>
  onRefreshNotices: () => Promise<void>
  onImportBackupSchedule: () => Promise<void>
  onToggleTaskDone: (key: string) => void
  onApplyChange: (change: NoticeChange) => void
  onToast: (msg: string, err?: boolean) => void
}) {
  const [tab, setTab] = useState<'tasks' | 'changes' | 'raw'>('tasks')
  const [query, setQuery] = useState('')
  const [acct, setAcct] = useState('')
  const [pwd, setPwd] = useState('')
  const [busy, setBusy] = useState(false)

  const q = query.trim().toLowerCase()
  const tasks = useMemo(() => state.notices.tasks.filter(t =>
    !q || `${t.courseName} ${t.title} ${t.deadline}`.toLowerCase().includes(q)), [state.notices.tasks, q])
  const changes = useMemo(() => state.notices.changes.filter(c =>
    !q || `${c.courseName} ${c.excerpt} ${c.place}`.toLowerCase().includes(q)), [state.notices.changes, q])
  const notices = useMemo(() => state.notices.notices.filter(n =>
    !q || `${n.title} ${n.content} ${n.sender}`.toLowerCase().includes(q)), [state.notices.notices, q])

  const submitLogin = async (e: Event) => {
    e.preventDefault()
    if (!acct.trim() || !pwd) return onToast('请输入学习通手机号/学号与密码', true)
    setBusy(true)
    try {
      await onLoginXuexitong(acct.trim(), pwd)
      setPwd('')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '登录失败', true)
    } finally {
      setBusy(false)
    }
  }

  const refresh = async () => {
    setBusy(true)
    try { await onRefreshNotices() } catch (err) {
      onToast(err instanceof Error ? err.message : '同步失败', true)
    } finally { setBusy(false) }
  }

  const importBackup = async () => {
    setBusy(true)
    try { await onImportBackupSchedule() } catch (err) {
      onToast(err instanceof Error ? err.message : '导入失败', true)
    } finally { setBusy(false) }
  }

  return (
    <div class="sub-view">
      <SubHeader
        title="学习通通知"
        onBack={onBack}
        right={
          accounts.xuexitong.connected && (
            <button type="button" class="icon-circle" onClick={refresh} disabled={busy} aria-label="刷新通知">
              <RefreshCw size={18} class={busy ? 'spin' : ''} />
            </button>
          )
        }
      />

      {accounts.xuexitong.connected && (
        <StatusPillBar
          connected={accounts.xuexitong.connected}
          label={accounts.xuexitong.connected
            ? `学习通 · ${maskPhone(accounts.xuexitong.account)}${state.notices.syncedAt ? ` · ${fmtClock(state.notices.syncedAt)}` : ''}`
            : '未连接学习通'}
          right={accounts.xuexitong.connected && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
              <button type="button" class="btn-text" style={{ whiteSpace: 'nowrap' }} onClick={importBackup} disabled={busy}>导入课表</button>
              <button type="button" class="btn-text danger" onClick={onLogoutXuexitong} aria-label="退出学习通"><LogOut size={14} /></button>
            </div>
          )}
        />
      )}

      {!accounts.xuexitong.connected && (
        <form class="card service-form" onSubmit={submitLogin} noValidate>
          <div class="service-heading">
            <span class="squircle lg tint-teal"><GraduationCap size={24} /></span>
            <div><strong>超星学习通</strong><p>同步作业、考试提醒、调课通知与备用课表</p></div>
          </div>
          <div class="field">
            <label>手机号 / 学号</label>
            <input value={acct} onInput={e => setAcct((e.target as HTMLInputElement).value)} placeholder="学习通账号" />
          </div>
          <div class="field">
            <label>密码</label>
            <input type="password" value={pwd} onInput={e => setPwd((e.target as HTMLInputElement).value)} placeholder="请输入学习通密码" />
          </div>
          <button type="submit" class="btn primary full" disabled={busy}>
            {busy ? <><Loader2 size={16} class="spin" />正在同步通知…</> : '登录并同步通知'}
          </button>
        </form>
      )}

      <div class="search-bar">
        <Search size={16} color="var(--ink-muted)" />
        <input
          type="search"
          placeholder="搜索课程、作业、调课或通知正文…"
          value={query}
          onInput={e => setQuery((e.target as HTMLInputElement).value)}
        />
      </div>

      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'tasks', label: '待办', count: tasks.filter(t => !state.doneTaskKeys.includes(t.key)).length },
          { value: 'changes', label: '课表异动', count: changes.length },
          { value: 'raw', label: '通知原文', count: notices.length },
        ]}
      />

      {tab === 'tasks' && (
        tasks.length ? (
          <div style={{ display: 'grid', gap: 10 }}>
            {tasks.map(t => {
              const done = state.doneTaskKeys.includes(t.key)
              const todayStr = dateKey()
              const dueM = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t.deadline || '')
              const dueDay = dueM ? `${dueM[1]}-${dueM[2].padStart(2, '0')}-${dueM[3].padStart(2, '0')}` : ''
              const urgent = Boolean(!done && ((dueDay && dueDay <= todayStr) || t.reminderCount > 1))
              return (
                <div key={t.key} class="card notice-task-card" style={{ opacity: done ? 0.58 : 1 }}>
                  <div class="notice-task-head">
                    <div class="notice-task-tags">
                      <span class={`pill-badge ${t.kind === '考试' ? 'danger' : 'accent'}`}>{t.kind || '作业'}</span>
                      {t.reminderCount > 1 && <span class="pill-badge warn">催交 {t.reminderCount} 次</span>}
                    </div>
                    <button
                      type="button"
                      class={`btn sm ${done ? 'soft' : 'primary'}`}
                      style={{ flexShrink: 0, whiteSpace: 'nowrap', height: 32, padding: '0 11px' }}
                      onClick={() => onToggleTaskDone(t.key)}
                    >
                      <CheckCircle2 size={14} />{done ? '已完成' : '标记完成'}
                    </button>
                  </div>
                  {t.courseName && <div class="notice-task-course">{t.courseName}</div>}
                  <strong class="notice-task-title" style={{ textDecoration: done ? 'line-through' : 'none' }}>{t.title}</strong>
                  <div class="notice-task-foot">
                    <span class={urgent ? 'urgent' : ''}>
                      {t.deadline ? `截止：${t.deadline}` : t.timeText}
                    </span>
                    {t.url && (
                      <a href={t.url} target="_blank" rel="noopener noreferrer" class="btn-text" style={{ padding: '2px 0', whiteSpace: 'nowrap' }}>
                        原文 <ExternalLink size={12} />
                      </a>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        ) : <div class="card empty-box"><Bell size={28} /><span>暂无待办任务</span></div>
      )}

      {tab === 'changes' && (
        changes.length ? (
          <div style={{ display: 'grid', gap: 10 }}>
            {changes.map((c, i) => (
              <div key={`${c.noticeId}-${i}`} class="card">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <span class={`pill-badge ${c.kind === 'CANCEL' ? 'danger' : 'warn'}`}>{c.kindLabel}</span>
                    <strong>{c.courseName || '课表变动'}</strong>
                  </div>
                  <button type="button" class="btn primary sm" onClick={() => onApplyChange(c)}>
                    <Pencil size={13} />去改课表
                  </button>
                </div>
                <p style={{ margin: '8px 0 4px', fontSize: 13.5, color: 'var(--ink-mid)' }}>{c.excerpt}</p>
                <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                  {[c.toDay ? `周${DAYS[c.toDay - 1]}` : '', c.toStartPeriod ? `第 ${c.toStartPeriod}–${c.toEndPeriod || c.toStartPeriod} 节` : '', c.place, c.timeText].filter(Boolean).join(' · ')}
                </div>
              </div>
            ))}
          </div>
        ) : <div class="card empty-box"><Sparkles size={28} /><span>暂未识别到调课或停课异动</span></div>
      )}

      {tab === 'raw' && (
        notices.length ? (
          <div style={{ display: 'grid', gap: 10 }}>
            {notices.map(n => (
              <div key={n.id} class="card">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <strong style={{ fontSize: 14.5 }}>{n.title}</strong>
                  <span style={{ fontSize: 11.5, color: 'var(--ink-muted)', flexShrink: 0 }}>{n.timeText}</span>
                </div>
                <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--ink-mid)', whiteSpace: 'pre-wrap' }}>{n.content}</p>
                <div style={{ marginTop: 8, fontSize: 12, color: 'var(--ink-muted)', display: 'flex', justifyContent: 'space-between' }}>
                  <span>{n.sender}</span>
                  {n.attachmentUrl && (
                    <a href={n.attachmentUrl} target="_blank" rel="noopener noreferrer" class="btn-text" style={{ padding: 0 }}>
                      {n.attachmentName || '查看附件'} <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : <div class="card empty-box"><BookOpen size={28} /><span>暂无学习通原始通知</span></div>
      )}
    </div>
  )
}

interface ClassroomOption { id: string; name: string }
interface FreeRoom { id: string; name: string; seats: number; category: string; campusName: string }
interface RoomGroup { buildingName: string; count: number; rooms: FreeRoom[] }

export function ClassroomPage({
  state,
  accounts,
  onBack,
  onOpenTeachingLogin,
  onToast,
}: {
  state: AppState
  accounts: AccountsSummary
  onBack: () => void
  onOpenTeachingLogin: () => void
  onToast: (msg: string, err?: boolean) => void
}) {
  const [campuses, setCampuses] = useState<ClassroomOption[]>([
    { id: '', name: '全部校区' },
    { id: '2', name: '东校区' },
    { id: '1', name: '西校区' },
  ])
  const [campusId, setCampusId] = useState('')
  const [week, setWeek] = useState(() => currentWeek(state, dateKey()))
  const [day, setDay] = useState(() => weekday(dateKey()))
  const [periods, setPeriods] = useState<number[]>([1, 2])
  const [regularOnly, setRegularOnly] = useState(true)
  const [groups, setGroups] = useState<RoomGroup[]>([])
  const [searched, setSearched] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!accounts.teaching.connected) return
    api<{ campuses?: ClassroomOption[] }>('/api/teaching/classroom/meta', {})
      .then(res => {
        if (res.campuses?.length) {
          setCampuses([{ id: '', name: '全部校区' }, ...res.campuses])
        }
      })
      .catch(() => { /* keep default campuses */ })
  }, [accounts.teaching.connected])

  const togglePeriod = (p: number) => {
    setPeriods(prev => prev.includes(p) ? (prev.length > 1 ? prev.filter(x => x !== p) : prev) : [...prev, p].sort((a, b) => a - b))
  }

  const search = async () => {
    if (!accounts.teaching.connected) return onOpenTeachingLogin()
    setBusy(true)
    try {
      const res = await api<{ groups?: RoomGroup[] }>('/api/teaching/classroom/query', {
        campusId, week, weekday: day, periods, regularOnly,
      })
      setGroups(res.groups || [])
      setSearched(true)
    } catch (err) {
      onToast(err instanceof Error ? err.message : '查询失败', true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div class="sub-view">
      <SubHeader title="空教室查询" onBack={onBack} />

      {!accounts.teaching.connected ? (
        <IceCard>
          <div class="ice-row">
            <span class="ice-badge-ico"><DoorOpen size={22} /></span>
            <div>
              <h2 class="ice-title">登录后查询实时空教室</h2>
              <p class="ice-sub">直连郑州师范学院教务排课表，按教学楼和节次查找空闲自习室</p>
            </div>
          </div>
          <div class="ice-actions">
            <button type="button" class="ice-cta" onClick={onOpenTeachingLogin}>登录教务账号</button>
          </div>
        </IceCard>
      ) : (
        <>
          <div class="card" style={{ marginBottom: 14 }}>
            <div class="field-grid three">
              <div class="field" style={{ marginBottom: 0 }}>
                <label>校区</label>
                <select value={campusId} onChange={e => setCampusId((e.target as HTMLSelectElement).value)}>
                  {campuses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div class="field" style={{ marginBottom: 0 }}>
                <label>周次</label>
                <select value={week} onChange={e => setWeek(Number((e.target as HTMLSelectElement).value))}>
                  {Array.from({ length: state.weekCount }, (_, i) => i + 1).map(w => (
                    <option key={w} value={w}>第 {w} 周</option>
                  ))}
                </select>
              </div>
              <div class="field" style={{ marginBottom: 0 }}>
                <label>星期</label>
                <select value={day} onChange={e => setDay(Number((e.target as HTMLSelectElement).value))}>
                  {Array.from(DAYS).map((d, i) => <option key={i} value={i + 1}>星期{d}</option>)}
                </select>
              </div>
            </div>

            <div style={{ marginTop: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5, color: 'var(--ink-mid)' }}>
                <strong>选择空闲节次（可多选）</strong>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={regularOnly} onChange={e => setRegularOnly((e.target as HTMLInputElement).checked)} />
                  只看普通教室
                </label>
              </div>
              <div class="period-grid">
                {Array.from({ length: 13 }, (_, i) => i + 1).map(p => (
                  <button
                    key={p}
                    type="button"
                    class={`period-chip ${periods.includes(p) ? 'on' : ''}`}
                    onClick={() => togglePeriod(p)}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            <button type="button" class="btn primary full" style={{ marginTop: 14 }} onClick={search} disabled={busy}>
              {busy ? <><Loader2 size={16} class="spin" />正在查询教务…</> : `查询第 ${week} 周周${DAYS[day - 1]}空教室`}
            </button>
          </div>

          {searched && (
            groups.length ? (
              <div style={{ display: 'grid', gap: 12 }}>
                {groups.map(g => (
                  <div key={g.buildingName} class="card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong>{g.buildingName}</strong>
                      <span class="pill-badge ok">{g.count} 间空闲</span>
                    </div>
                    <div class="room-grid">
                      {g.rooms.map(r => (
                        <div key={r.id || r.name} class="room-chip">
                          <strong>{r.name}</strong>
                          <small>{[r.seats ? `${r.seats}座` : '', r.category].filter(Boolean).join(' · ') || '空闲'}</small>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div class="card empty-box">
                <DoorOpen size={28} />
                <span>所选时段没有查到空闲教室，试试换个节次或取消「只看普通教室」</span>
              </div>
            )
          )}
        </>
      )}
    </div>
  )
}
