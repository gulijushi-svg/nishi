import { useEffect, useMemo, useState } from 'preact/hooks'
import { api } from './api'
import type { ExamChanges } from './examSync'
import { addDays, coursesOn, dateKey, nextCourse, weekOf } from '../calendar.js'
import { useMinute } from './useMinute'
import type { AccountsSummary, Announcement, AppState, CourseBlock, CourseNote, SubRoute } from './types'

const readKey = 'nishi.pwa.readAnnouncement'

export type HomeProps = {
  examChanges?: ExamChanges | null
  state: AppState
  accounts: AccountsSummary
  announcement: Announcement | null
  waterSummary: { deviceName: string }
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

export type HomeTodo = {
  id: string
  title: string
  meta: string
  dueDay: string
  dueText: string
  urgent: boolean
  reminder: number
} & ({ src: 'xxt'; key: string } | { src: 'note'; idx: number; note: CourseNote })

export const prettyDate = (d: string) => `${+d.slice(5, 7)}月${+d.slice(-2)}日`

export function relativeDate(d: string, today: string): string {
  return d === today ? '今天' : d === addDays(today, 1) ? '明天' : prettyDate(d)
}

function extractDueDay(raw: string): string {
  const m = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(raw || '')
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : ''
}

// 学习通作业与本地笔记合并成一份待办：紧急的在前，其余按截止日排序。
export function pendingTodos(state: AppState, today: string): HomeTodo[] {
  return [
    ...state.notices.tasks.filter(t => !state.doneTaskKeys.includes(t.key)).map((t): HomeTodo => {
      const d = extractDueDay(t.deadline)
      const hm = /\d{1,2}:\d{2}/.exec(t.deadline || '')?.[0] || ''
      return {
        id: `xxt:${t.key}`,
        src: 'xxt',
        key: t.key,
        title: t.title,
        meta: [t.kind || '作业', t.courseName].filter(Boolean).join(' · ') || '学习通',
        dueDay: d || '9',
        dueText: d
          ? (d < today ? '已逾期' : d === today ? `今天${hm ? ` ${hm}` : '截止'}` : `${relativeDate(d, today)}${hm ? ` ${hm}` : ''}`)
          : (t.deadline || t.timeText || ''),
        urgent: Boolean((d && d <= today) || t.reminderCount > 1),
        reminder: t.reminderCount || 0,
      }
    }),
    ...state.notes.map((n, idx) => ({ n, idx })).filter(({ n }) => !n.done && n.kind !== '笔记').map(({ n, idx }): HomeTodo => ({
      id: `note:${idx}`,
      src: 'note',
      idx,
      note: n,
      title: n.content,
      meta: n.course || n.kind,
      dueDay: n.due || '9',
      dueText: n.due ? (n.due < today ? '已逾期' : n.due === today ? '今天截止' : relativeDate(n.due, today)) : '',
      urgent: Boolean(n.due && n.due <= today),
      reminder: 0,
    })),
  ].sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.dueDay.localeCompare(b.dueDay))
}

export function weekLabel(state: AppState, date: string): string {
  const wk = weekOf(state.termStart, date)
  return wk < 1 ? '尚未开学' : wk > state.weekCount ? '学期已结束' : `第 ${wk} 周`
}

type Today = {
  date: string
  week: number | null
  sources: { teaching: string; xuexitong: string }
  courses: Omit<CourseBlock, 'campus'>[]
  tasks: Omit<AppState['notices']['tasks'][number], 'url'>[]
}

// Keep the complete local calendar, custom periods and manual edits authoritative.
// A partial response may fill a missing day, never replace the stored term.
function useToday(props: HomeProps, today: string) {
  const { state, accounts } = props
  const teaching = accounts.teaching.connected ? accounts.teaching.account : ''
  const xxt = accounts.xuexitong.connected ? accounts.xuexitong.account : ''
  const missing = !state.courses.length && !state.teachingTerm && Boolean(teaching)
  const scope = JSON.stringify([today, teaching, xxt, state.demo, state.notices.syncedAt])
  const [last, setLast] = useState<{ scope: string; value: Today } | null>(null)
  useEffect(() => {
    if (state.demo || (!missing && !xxt)) return
    const ac = new AbortController()
    // Give a pending full schedule sync a chance to finish first.
    const timer = window.setTimeout(() => {
      api<Today>('/api/campus/today', undefined, ac.signal).then(value => {
        if (!ac.signal.aborted && value.date === today) setLast({ scope, value })
      }).catch(() => { /* retain the offline view */ })
    }, missing ? 1500 : 0)
    return () => { window.clearTimeout(timer); ac.abort() }
  }, [scope, missing])

  return useMemo(() => {
    if (!last || last.scope !== scope) return state
    const { value } = last
    const useCourses = missing && value.sources.teaching === 'ok'
      && value.week === weekOf(state.termStart, today) && Array.isArray(value.courses)
    const useTasks = xxt && value.sources.xuexitong === 'ok' && Array.isArray(value.tasks)
    return {
      ...state,
      courses: useCourses ? value.courses.map(c => ({ ...c, campus: '' })) : state.courses,
      notices: useTasks ? { ...state.notices, tasks: value.tasks.map(t => ({ ...t, url: '' })) } : state.notices,
    }
  }, [last, scope, state, today, missing, xxt])
}

// 两套首页共用的当天数据与操作。
export function useHomeToday(props: HomeProps) {
  const { accounts, announcement, onOpenAnnouncement, onToggleNote, onToggleTaskDone } = props
  const now = useMinute()
  const today = dateKey(now)
  const state = useToday(props, today)
  const onSelectCourse = (course: CourseBlock) => {
    if (props.state.courses.includes(course)) props.onSelectCourse(course)
    else props.onOpenSchedule(today)
  }
  const hour = now.getHours()
  const nowMinutes = hour * 60 + now.getMinutes()
  const studentName = accounts.teaching?.student?.name || state.studentName
  const greeting = hour < 6 ? '夜深了' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好'
  const todayCourses = useMemo(() => coursesOn(state, today) as CourseBlock[], [state, today])
  const next = useMemo(() => nextCourse(state, now), [state, now])
  const todos = useMemo(() => pendingTodos(state, today), [state, today])

  const [checkingId, setCheckingId] = useState<string | null>(null)
  const completeTodo = (item: HomeTodo) => {
    const commit = () => {
      setCheckingId(null)
      if (item.src === 'xxt') onToggleTaskDone(item.key)
      else onToggleNote(item.idx)
    }
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduced) return commit()
    setCheckingId(item.id)
    window.setTimeout(commit, 180)
  }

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
  const unread = Boolean(announcement && read !== annKey)

  return {
    state, onSelectCourse, now, today, hour, nowMinutes, todayCourses, next, todos, checkingId, completeTodo, readAnnouncement,
    greet: `${greeting}${studentName ? `，${studentName.slice(0, 1)}同学` : ''}`,
    weekText: weekLabel(state, today),
    hasUnreadAnn: unread,
    showAnnBar: Boolean(announcement && (announcement.level === 'warn' || (unread && announcement.id !== 'welcome-pwa-v2'))),
  }
}
