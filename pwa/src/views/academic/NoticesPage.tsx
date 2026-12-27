import { useMemo, useState } from 'preact/hooks'
import {
  Bell, Check, ChevronDown, ExternalLink, Eye, EyeOff, GraduationCap,
  Loader2, Pencil, RefreshCw, Upload,
} from 'lucide-preact'
import { SubHeader, fmtClock, maskPhone } from '../../components/Primitives'
import type { AccountsSummary, AppState, NoticeChange, NoticeTask } from '../../types'
import '../../styles/notices-classroom.css'

const DAYS = '一二三四五六日'
const WEEKDAY_MAP: Record<string, number> = {
  日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6,
}

function makeLocalDate(y: number, m: number, d: number, hh: number, mm: number): number | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || hh < 0 || hh > 23 || mm < 0 || mm > 59) return null
  const dt = new Date(y, m - 1, d, hh, mm, 0, 0)
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null
  return dt.getTime()
}

/**
 * Parse Chinese/ISO-ish deadline strings into local epoch ms.
 * Supports YYYY-MM-DD HH:mm, YYYY/MM/DD HH:mm, M月D日 (nearest year),
 * 今天 / 明天 / 后天 and 周X / 星期X. Returns null when unparseable.
 */
export function parseDeadlineMs(text?: string, now: Date = new Date()): number | null {
  if (!text) return null
  const s = String(text).trim()
  if (!s) return null

  const clock = /(\d{1,2})\s*[:：时]\s*(\d{1,2})/.exec(s)
  const hh = clock ? Number(clock[1]) : 23
  const mm = clock ? Number(clock[2]) : 59
  if (hh > 23 || mm > 59) return null

  const full = /(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/.exec(s)
  if (full) return makeLocalDate(Number(full[1]), Number(full[2]), Number(full[3]), hh, mm)

  const cn = /(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/.exec(s)
  if (cn) {
    const m = Number(cn[1])
    const d = Number(cn[2])
    const candidates = [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1]
      .map(y => makeLocalDate(y, m, d, hh, mm))
      .filter((v): v is number => v !== null)
    if (!candidates.length) return null
    candidates.sort((a, b) => Math.abs(a - now.getTime()) - Math.abs(b - now.getTime()))
    return candidates[0]
  }

  const rel = /(今天|今日|明天|明日|后天)/.exec(s)
  if (rel) {
    const offset = rel[1] === '今天' || rel[1] === '今日' ? 0 : rel[1] === '明天' || rel[1] === '明日' ? 1 : 2
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
    return makeLocalDate(base.getFullYear(), base.getMonth() + 1, base.getDate(), hh, mm)
  }

  const wk = /(?:周|星期)([一二三四五六日天])/.exec(s)
  if (wk) {
    const target = WEEKDAY_MAP[wk[1]]
    if (target !== undefined) {
      const delta = (target - now.getDay() + 7) % 7
      const base = new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta)
      return makeLocalDate(base.getFullYear(), base.getMonth() + 1, base.getDate(), hh, mm)
    }
  }
  return null
}

type DeadlineTone = 'overdue' | 'today' | 'normal'

function describeDeadline(t: NoticeTask, done: boolean, now: number): { label: string; tone: DeadlineTone } {
  const ms = parseDeadlineMs(t.deadline || t.timeText, new Date(now))
  if (ms === null) {
    const raw = t.deadline || t.timeText
    return { label: raw ? `截止：${raw}` : '截止时间待定', tone: 'normal' }
  }
  const dt = new Date(ms)
  const n = new Date(now)
  const dayStart = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime()
  const dueStart = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime()
  const dayDiff = Math.round((dueStart - dayStart) / 86_400_000)
  const hm = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`
  const hasClock = /(\d{1,2})[:：时](\d{1,2})/.test(`${t.deadline} ${t.timeText}`)
  const clock = hasClock ? ` ${hm}` : ''

  if (!done) {
    if (dayDiff < 0 || ms < now) {
      return { label: `已逾期 · ${dt.getMonth() + 1}月${dt.getDate()}日${clock}截止`, tone: 'overdue' }
    }
    if (dayDiff === 0) return { label: `今天截止${clock}`, tone: 'today' }
  }
  return { label: `${dt.getMonth() + 1}月${dt.getDate()}日${clock}截止`, tone: 'normal' }
}

function sortByDeadline(list: NoticeTask[]): NoticeTask[] {
  return [...list].sort((a, b) => {
    const ta = parseDeadlineMs(a.deadline || a.timeText)
    const tb = parseDeadlineMs(b.deadline || b.timeText)
    if (ta === null && tb === null) return 0
    if (ta === null) return 1
    if (tb === null) return -1
    return ta - tb
  })
}

type FilterKey = 'all' | 'open' | 'done'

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
  const [filter, setFilter] = useState<FilterKey>('all')
  const [doneOpen, setDoneOpen] = useState(false)
  const [acct, setAcct] = useState('')
  const [pwd, setPwd] = useState('')
  const [showPwd, setShowPwd] = useState(false)
  const [busy, setBusy] = useState(false)

  const connected = accounts.xuexitong.connected
  const doneKeys = state.doneTaskKeys

  const { openTasks, doneTasks } = useMemo(() => {
    const all = state.notices.tasks || []
    const open = all.filter(t => !doneKeys.includes(t.key))
    const done = all.filter(t => doneKeys.includes(t.key))
    return { openTasks: sortByDeadline(open), doneTasks: sortByDeadline(done) }
  }, [state.notices.tasks, doneKeys])

  const changes = state.notices.changes || []
  const notices = state.notices.notices || []
  const applicableChanges = changes.filter(c => c.kind === 'MOVE' || c.kind === 'SWAP' || c.kind === 'CANCEL')

  const submitLogin = async (e: Event) => {
    e.preventDefault()
    if (!acct.trim() || !pwd) {
      onToast('请输入学习通手机号/学号与密码', true)
      return
    }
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

  const handleLogout = async () => {
    setBusy(true)
    try {
      await onLogoutXuexitong()
    } catch (err) {
      onToast(err instanceof Error ? err.message : '退出失败', true)
    } finally {
      setBusy(false)
    }
  }

  const refresh = async () => {
    setBusy(true)
    try {
      await onRefreshNotices()
    } catch (err) {
      onToast(err instanceof Error ? err.message : '同步失败', true)
    } finally {
      setBusy(false)
    }
  }

  const importBackup = async () => {
    setBusy(true)
    try {
      await onImportBackupSchedule()
      onToast('已导入学习通备用课表')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '导入失败', true)
    } finally {
      setBusy(false)
    }
  }

  const renderTask = (t: NoticeTask, done: boolean) => {
    const now = Date.now()
    const dl = describeDeadline(t, done, now)
    return (
      <div key={t.key} class="notice-task-card">
        <div class="xxt-task-main">
          <div class="notice-task-course">
            {t.courseName && <span>{t.courseName}</span>}
            {t.kind && t.kind !== '作业' && <span class="xxt-tag-soft">{t.kind}</span>}
            {t.reminderCount > 1 && <span class="xxt-tag-soft warn">催交 {t.reminderCount} 次</span>}
          </div>
          <strong class={`notice-task-title ${done ? 'is-done' : ''}`}>{t.title}</strong>
          <div class="notice-task-foot">
            <span class={dl.tone === 'overdue' ? 'is-overdue' : dl.tone === 'today' ? 'is-today' : 'is-normal'}>
              {dl.label}
            </span>
          </div>
        </div>
        <div class="xxt-task-side">
          {t.url && (
            <a href={t.url} target="_blank" rel="noopener noreferrer" class="xxt-open-link" aria-label="打开学习通原文">
              <ExternalLink size={15} />
            </a>
          )}
          <button
            type="button"
            class={`notice-check-btn ${done ? 'done' : ''}`}
            aria-label={done ? '标为未完成' : '标记完成'}
            aria-pressed={done}
            onClick={() => onToggleTaskDone(t.key)}
          >
            <Check size={16} strokeWidth={2.6} />
          </button>
        </div>
      </div>
    )
  }

  const syncClock = state.notices.syncedAt ? fmtClock(state.notices.syncedAt) : ''

  return (
    <div class="sub-view">
      <SubHeader
        title="学习通通知"
        onBack={onBack}
        right={connected ? (
          <button type="button" class="icon-circle" onClick={refresh} disabled={busy} aria-label="同步学习通通知">
            <RefreshCw size={18} class={busy ? 'spin' : ''} />
          </button>
        ) : undefined}
      />

      <div class="sub-pad">
        {!connected ? (
          <form class="xxt-login-card" onSubmit={submitLogin} noValidate>
            <div class="xxt-login-hero">
              <span class="xxt-login-icon"><GraduationCap size={25} /></span>
              <div>
                <h2 class="xxt-login-title">学习通通知</h2>
                <p class="xxt-login-sub">同步课程作业截止时间与调课通知</p>
              </div>
            </div>
            <input
              class="xxt-login-input"
              type="text"
              value={acct}
              autocomplete="username"
              aria-label="学习通账号"
              placeholder="手机号 / 学号"
              onInput={e => setAcct((e.target as HTMLInputElement).value)}
            />
            <div class="pwd-field">
              <input
                type={showPwd ? 'text' : 'password'}
                value={pwd}
                autocomplete="current-password"
                aria-label="学习通密码"
                placeholder="学习通密码"
                onInput={e => setPwd((e.target as HTMLInputElement).value)}
              />
              <button
                type="button"
                class="icon-circle"
                aria-label={showPwd ? '隐藏密码' : '显示密码'}
                aria-pressed={showPwd}
                onClick={() => setShowPwd(v => !v)}
              >
                {showPwd ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <button type="submit" class="btn primary full" disabled={busy}>
              {busy ? <><Loader2 size={16} class="spin" />正在登录并同步…</> : '登录并同步通知'}
            </button>
          </form>
        ) : (
          <>
            <div class="xxt-topbar">
              <div class="xxt-acct">
                <span class="xxt-acct-dot" />
                <span class="xxt-acct-label">
                  已连接 {maskPhone(accounts.xuexitong.account)}{syncClock ? ` · ${syncClock} 同步` : ''}
                </span>
                <button type="button" class="xxt-logout-btn" onClick={handleLogout} disabled={busy}>退出</button>
              </div>
              <div class="xxt-top-actions">
                <button type="button" class="btn soft sm" onClick={importBackup} disabled={busy}>
                  <Upload size={14} />导入学习通课表
                </button>
              </div>
            </div>

            <div class="xxt-filter-row" role="group" aria-label="任务筛选">
              {([
                { key: 'all', label: '全部', count: state.notices.tasks.length },
                { key: 'open', label: '未完成', count: openTasks.length },
                { key: 'done', label: '已完成', count: doneTasks.length },
              ] as { key: FilterKey; label: string; count: number }[]).map(opt => (
                <button
                  key={opt.key}
                  type="button"
                  class="xxt-filter-chip"
                  aria-pressed={filter === opt.key}
                  onClick={() => setFilter(opt.key)}
                >
                  {opt.label}<span class="xxt-chip-count">{opt.count}</span>
                </button>
              ))}
            </div>

            {filter === 'done' ? (
              doneTasks.length ? (
                <div class="xxt-task-group">{doneTasks.map(t => renderTask(t, true))}</div>
              ) : (
                <div class="xxt-quiet-empty"><Bell size={24} /><span>还没有已完成的课程任务</span></div>
              )
            ) : (
              <>
                {openTasks.length ? (
                  <div class="xxt-task-group">{openTasks.map(t => renderTask(t, false))}</div>
                ) : (
                  <div class="xxt-quiet-empty">
                    <Bell size={24} />
                    <span>{doneTasks.length ? '待办都已清零，放松一下' : '暂无课程作业待办'}</span>
                  </div>
                )}

                {filter === 'all' && doneTasks.length > 0 && (
                  <>
                    <button
                      type="button"
                      class="xxt-fold-toggle"
                      aria-expanded={doneOpen}
                      onClick={() => setDoneOpen(v => !v)}
                    >
                      <span>已完成 {doneTasks.length} 项</span>
                      <ChevronDown size={16} />
                    </button>
                    <div class={`fold-wrap xxt-fold-wrap ${doneOpen ? 'open' : ''}`} aria-hidden={!doneOpen}>
                      <div class="fold-inner">
                        <div class="xxt-task-group xxt-done-group">
                          {doneTasks.map(t => renderTask(t, true))}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </>
            )}

            {applicableChanges.length > 0 && (
              <section class="xxt-section">
                <div class="xxt-section-head">
                  <h2>课表异动</h2>
                  <span>{applicableChanges.length} 条待处理</span>
                </div>
                <div class="xxt-flat-list">
                  {applicableChanges.map((c, i) => (
                    <div key={`${c.noticeId}-${i}`} class="xxt-change-row">
                      <div class="xxt-change-top">
                        <div class="xxt-change-course">
                          <span class={`pill-badge ${c.kind === 'CANCEL' ? 'danger' : 'warn'}`}>{c.kindLabel}</span>
                          <span>{c.courseName || '课表变动'}</span>
                        </div>
                        <button type="button" class="xxt-change-apply" onClick={() => onApplyChange(c)}>
                          <Pencil size={12} />应用到课表
                        </button>
                      </div>
                      {c.excerpt && <p class="xxt-change-excerpt">{c.excerpt}</p>}
                      <div class="xxt-change-meta">
                        {[
                          c.toDay ? `周${DAYS[c.toDay - 1]}` : '',
                          c.toStartPeriod ? `第 ${c.toStartPeriod}–${c.toEndPeriod || c.toStartPeriod} 节` : '',
                          c.place,
                          c.timeText,
                        ].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {notices.length > 0 && (
              <section class="xxt-section">
                <div class="xxt-section-head">
                  <h2>通知原文</h2>
                  <span>{notices.length} 条</span>
                </div>
                <div class="xxt-flat-list">
                  {notices.map(n => (
                    <article key={n.id} class="xxt-notice-row">
                      <div class="xxt-notice-head">
                        <strong class="xxt-notice-title">{n.title}</strong>
                        <span class="xxt-notice-time">{n.timeText}</span>
                      </div>
                      {n.content && <p class="xxt-notice-body">{n.content}</p>}
                      <div class="xxt-notice-foot">
                        <span>{n.sender}</span>
                        {n.attachmentUrl && (
                          <a href={n.attachmentUrl} target="_blank" rel="noopener noreferrer" class="xxt-attach-link">
                            {n.attachmentName || '查看附件'} <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  )
}
