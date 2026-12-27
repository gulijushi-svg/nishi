import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  BookOpen, Calendar, Home, RefreshCw, User, WifiOff,
} from 'lucide-preact'
import { HorizonRail } from './components/HorizonRail'
import { api, watchPickupSession } from './api'
import { usePickupParcels } from './usePickupParcels'
import { dateKey } from '../calendar.js'
import { BACKUP, STORAGE_KEY, currentWeek, emptyState, exampleState, localParcels, normalizeElectricity, teachingScheduleUpdate, withoutSamples } from '../data.js'
import { applyAppearance, buildCourseColorMap, loadAppearance, type PaletteId, type ThemeMode } from './theme'
import { BottomSheet } from './components/BottomSheet'
import { ToastPill } from './components/Primitives'
import { QrScanner } from './components/QrScanner'
import { WelcomeView } from './views/WelcomeView'
import { HomeView } from './views/HomeView'
import { ScheduleView } from './views/ScheduleView'
import { ClassroomPage, ExamsPage, GradesPage, NoticesPage, StudyTabView } from './views/AcademicViews'
import { ElectricityPage } from './views/ElectricityPage'
import { PickupPage } from './views/PickupPage'
import { PocketPage } from './views/PocketPage'
import {
  WashPage, WaterPage,
  type WashHomeData, type WaterDevice,
} from './views/ServiceViews'
import { AccountsPage, AppearancePage, FeedbackPage, ProfileTabView } from './views/ProfileViews'
import {
  AnnouncementSheetContent, CourseDetailSheetContent, CourseFormSheetContent, DemoSheetContent,
  GradeFormSheetContent, ImportSheetContent, InstallGuideSheetContent, NoteFormSheetContent,
  TeachingLoginSheetContent, TermFormSheetContent,
} from './views/CourseSheets'
import type {
  AccountsSummary, Announcement, AppState, CourseBlock, CourseNote, GradeRecord,
  NoticeChange, ParcelItem, RootTab, SubRoute, TeachingSchedule, TeachingTerm,
} from './types'

const EMPTY_ACCOUNTS: AccountsSummary = {
  teaching: { connected: false },
  xuexitong: { connected: false },
  water: { connected: false },
  wash: { connected: false },
  pocket: { connected: false },
  pickup: { taobao: { connected: false } },
}

const VALID_TABS: RootTab[] = ['home', 'schedule', 'study', 'profile']
const VALID_SUBS: Exclude<SubRoute, null>[] = [
  'water', 'wash', 'electricity', 'pickup', 'pocket',
  'classroom', 'grades', 'exams', 'notices', 'notes',
  'feedback', 'appearance', 'accounts',
]

function loadState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      const base = emptyState() as AppState
      return {
        ...base,
        ...parsed,
        notices: { ...base.notices, ...(parsed.notices || {}) },
        electricity: normalizeElectricity(parsed.electricity),
        doneTaskKeys: Array.isArray(parsed.doneTaskKeys) ? parsed.doneTaskKeys : [],
        parcels: localParcels(parsed.parcels),
        starredWash: Array.isArray(parsed.starredWash) ? parsed.starredWash : [],
        showWeekend: typeof parsed.showWeekend === 'boolean' ? parsed.showWeekend : true,
      }
    }
  } catch { /* fallback to fresh state */ }
  return emptyState() as AppState
}

function parseHashRoute(): { tab: RootTab; sub: SubRoute } {
  const h = (typeof location !== 'undefined' ? location.hash.replace(/^#/, '') : '').trim()
  if (h === 'notes') return { tab: 'study', sub: null }
  if (VALID_TABS.includes(h as RootTab)) return { tab: h as RootTab, sub: null }
  if (VALID_SUBS.includes(h as Exclude<SubRoute, null>)) {
    const parent: RootTab = ['grades', 'exams', 'notices', 'classroom', 'notes'].includes(h)
      ? 'study'
      : ['feedback', 'appearance', 'accounts'].includes(h) ? 'profile' : 'home'
    const origin = history.state?.rootTab
    return { tab: VALID_TABS.includes(origin) ? origin : parent, sub: h as Exclude<SubRoute, null> }
  }
  return { tab: 'home', sub: null }
}

type ModalState =
  | null
  | { type: 'courseDetail'; course: CourseBlock; idx: number }
  | { type: 'courseForm'; initial: Partial<CourseBlock>; editIdx: number | null }
  | { type: 'noteForm'; initial?: Partial<CourseNote>; editIdx: number | null }
  | { type: 'gradeForm'; initial?: Partial<GradeRecord>; editIdx: number | null }
  | { type: 'termForm' }
  | { type: 'import' }
  | { type: 'teachingLogin' }
  | { type: 'installGuide' }
  | { type: 'demo' }
  | { type: 'announcement'; ann: Announcement }

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
}

export function App() {
  const [state, setState] = useState<AppState>(loadState)
  const [accounts, setAccounts] = useState<AccountsSummary>(EMPTY_ACCOUNTS)
  const pickup = usePickupParcels(state.parcels, state.onboarded ? accounts.pickup : undefined)
  const homeState = useMemo(() => ({ ...state, parcels: pickup.parcels }), [state, pickup.parcels])
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [repliedCount, setRepliedCount] = useState(0)

  const initialRoute = useMemo(parseHashRoute, [])
  const [tab, setTab] = useState<RootTab>(initialRoute.tab)
  const [sub, setSub] = useState<SubRoute>(initialRoute.sub)
  const [week, setWeek] = useState<number>(() => currentWeek(state, dateKey()))

  // 外观配色（同步解析深浅色，确保桌面天光栏与欢迎页图标状态实时一致）
  const [appearance, setAppearance] = useState(loadAppearance)
  const [resolvedDark, setResolvedDark] = useState(() => {
    if (appearance.mode === 'dark') return true
    if (appearance.mode === 'light') return false
    return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  })

  // 服务实时共享态（供首页 Bento 卡片与服务页实时联动）
  const [waterDevices, setWaterDevices] = useState<WaterDevice[]>([])
  const [waterRunningSince, setWaterRunningSince] = useState(0)
  const [waterTick, setWaterTick] = useState(0)
  const [washHome, setWashHome] = useState<WashHomeData | null>(null)

  // 弹窗、扫码、Toast 与 PWA 状态
  const [modal, setModal] = useState<ModalState>(null)
  const [scanner, setScanner] = useState<{ title: string; onResult: (code: string) => void } | null>(null)
  const [toast, setToast] = useState<{ msg: string; err: boolean }>({ msg: '', err: false })
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine)
  const [swUpdate, setSwUpdate] = useState<ServiceWorker | null>(null)
  const installPromptRef = useRef<BeforeInstallPromptEvent | null>(null)
  const [canInstall, setCanInstall] = useState(false)
  const toastTimerRef = useRef<number>(0)

  const showToast = useCallback((msg: string, err = false) => {
    setToast({ msg, err })
    window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => setToast(t => ({ ...t, msg: '' })), 2800)
  }, [])

  // 持久化本地状态
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)) } catch { /* quota */ }
  }, [state])

  useEffect(() => watchPickupSession(next => {
    setAccounts(prev => ({ ...prev, pickup: next }))
    setToast(t => t.msg ? { ...t, msg: '' } : t)
  }), [])

  // 应用 5 套泥石主题与系统深浅监听
  useLayoutEffect(() => {
    setResolvedDark(applyAppearance(appearance.palette, appearance.mode))
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    const onSys = () => setResolvedDark(applyAppearance(appearance.palette, appearance.mode))
    mq?.addEventListener?.('change', onSys)
    return () => mq?.removeEventListener?.('change', onSys)
  }, [appearance])

  // 喝水计时器刷新首页 Bento
  useEffect(() => {
    if (!waterRunningSince) { setWaterTick(0); return }
    const tick = () => setWaterTick(Math.max(1, Math.floor((Date.now() - waterRunningSince) / 1000)))
    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [waterRunningSince])

  const returnScroll = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (returnScroll.current === null) return
    window.scrollTo(0, returnScroll.current)
    returnScroll.current = null
  }, [tab, sub])

  // 网络状态、安装提示、Hash 返回键支持与 Service Worker 更新
  useEffect(() => {
    const onOnline = () => setOffline(false)
    const onOffline = () => setOffline(true)
    const onHash = () => {
      const r = parseHashRoute()
      returnScroll.current = history.state?.scrollY || 0
      setModal(null)
      setScanner(null)
      setTab(r.tab)
      setSub(r.sub)
      setToast(t => t.msg ? { ...t, msg: '' } : t)
    }
    const onInstallPrompt = (e: Event) => {
      e.preventDefault()
      installPromptRef.current = e as BeforeInstallPromptEvent
      setCanInstall(true)
    }
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    const restore = history.scrollRestoration
    history.scrollRestoration = 'manual'
    window.addEventListener('popstate', onHash)
    window.addEventListener('hashchange', onHash)
    window.addEventListener('beforeinstallprompt', onInstallPrompt)

    const sw = navigator.serviceWorker
    let controlled = Boolean(sw?.controller)
    const onControllerChange = () => {
      // 首次接管时保留输入，只在已有版本升级后刷新。
      if (controlled) location.reload()
      controlled = true
    }
    if (sw && import.meta.env.PROD) {
      sw.register('./sw.js').then(reg => {
        if (reg.waiting) setSwUpdate(reg.waiting)
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing
          if (!nw) return
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && sw.controller) setSwUpdate(nw)
          })
        })
      }).catch(() => { /* dev mode without sw.js */ })
      sw.addEventListener('controllerchange', onControllerChange)
    }

    return () => {
      sw?.removeEventListener('controllerchange', onControllerChange)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      history.scrollRestoration = restore
      window.removeEventListener('popstate', onHash)
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('beforeinstallprompt', onInstallPrompt)
    }
  }, [])

  // 同源后端引导握手
  useEffect(() => {
    api<{ accounts?: AccountsSummary; announcements?: Announcement[]; repliedCount?: number }>('/api/bootstrap')
      .then(res => {
        if (res.accounts) {
          setAccounts(res.accounts)
          if (res.accounts.teaching.connected) {
            setState(prev => ({
              ...prev,
              onboarded: true,
              studentName: res.accounts?.teaching.student?.name || prev.studentName,
            }))
            // 已登录但本地无真实课表（上次同步失败/换设备/清缓存）时自动补拉本学期课表
            if (state.courses.length === 0 || state.courses.every(c => c.sample) || state.demo) {
              api<TeachingSchedule>('/api/teaching/schedule', {})
                .then(sch => {
                  if (!sch.courses?.length) return
                  const upd = teachingScheduleUpdate(withoutSamples(state) as AppState, sch, '')
                  if (!upd.patch) return
                  setState(prev => {
                    const untouched = prev.courses === state.courses || prev.courses.length === 0 || prev.courses.every(c => c.sample)
                    return untouched ? { ...prev, ...upd.patch!, studentName: sch.student?.name || prev.studentName } : prev
                  })
                  if (upd.week !== null) setWeek(upd.week)
                })
                .catch(() => { /* 保留本地离线数据 */ })
            }
          }
          if (res.accounts.water.connected) {
            api<{ devices: WaterDevice[] }>('/api/water/devices').then(r => setWaterDevices(r.devices || [])).catch(() => {})
          }
          if (res.accounts.wash.connected) {
            api<WashHomeData>('/api/wash/home').then(setWashHome).catch(() => {})
          }
        }
        if (res.announcements) setAnnouncements(res.announcements)
        if (typeof res.repliedCount === 'number') setRepliedCount(res.repliedCount)
      })
      .catch(() => { /* 离线启动完全可用 */ })
  }, [])

  // 15 分钟静默教务保活
  useEffect(() => {
    if (!accounts.teaching.connected) return
    const id = window.setInterval(() => {
      api<{ alive?: boolean; accounts?: AccountsSummary }>('/api/teaching/keepalive', {})
        .then(res => { if (res.accounts) setAccounts(res.accounts) })
        .catch(() => {})
    }, 15 * 60 * 1000)
    return () => window.clearInterval(id)
  }, [accounts.teaching.connected])

  // 导航辅助
  const openTab = (next: RootTab) => {
    returnScroll.current = null
    setTab(next)
    setSub(null)
    setToast(t => t.msg ? { ...t, msg: '' } : t)
    history.replaceState(null, '', `#${next}`)
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  }
  const openSub = (next: Exclude<SubRoute, null>) => {
    if (next === sub) return
    history.replaceState({ ...history.state, scrollY: window.scrollY }, '', `#${sub || tab}`)
    setSub(next)
    setToast(t => t.msg ? { ...t, msg: '' } : t)
    history.pushState({ rootTab: tab }, '', `#${next}`)
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  }
  const goBack = () => {
    if (history.state?.rootTab) history.back()
    else openTab(tab)
  }

  // 教务登录与同步动作
  const handleTeachingLogin = async (account: string, password: string) => {
    const res = await api<{
      accounts: AccountsSummary
      schedule?: TeachingSchedule | null
      scheduleError?: string
    }>('/api/teaching/login', { account, password })
    setAccounts(res.accounts)
    const upd = teachingScheduleUpdate(withoutSamples(state) as AppState, res.schedule || null, res.scheduleError || '')
    setState(prev => {
      const clean = withoutSamples(prev) as AppState
      return {
        ...clean,
        ...(upd.patch || {}),
        onboarded: true,
        studentName: res.schedule?.student?.name || res.accounts.teaching.student?.name || clean.studentName,
        electricity: clean.electricity.account === account ? clean.electricity
          : { ...clean.electricity, account, rooms: [], fetchedAt: 0 },
      }
    })
    if (upd.week !== null) setWeek(upd.week)
    setModal(null)
    if (upd.patch) showToast(`已同步 ${upd.patch.courses.length} 条课程`)
    else if (res.scheduleError) showToast(res.scheduleError, true)
    else showToast('教务账号登录成功')
  }

  const handleSyncSchedule = async (term?: TeachingTerm) => {
    if (!accounts.teaching.connected) {
      setModal({ type: 'teachingLogin' })
      return
    }
    try {
      const res = await api<{
        courses?: CourseBlock[]; xnm?: number; term?: number
        student?: { name?: string }; accounts?: AccountsSummary; scheduleError?: string
      }>('/api/teaching/schedule', term ? { xnm: term.xnm, term: term.term } : {})
      if (res.accounts) setAccounts(res.accounts)
      const schedule = res.courses && res.xnm && res.term
        ? { xnm: res.xnm, term: res.term, courses: res.courses } as TeachingSchedule
        : null
      const upd = teachingScheduleUpdate(
        withoutSamples(state) as AppState,
        schedule,
        res.scheduleError || (!schedule ? '未读取到有效课表，请稍后重试' : ''),
      )
      if (!upd.patch) {
        showToast(upd.error || '未读取到有效课表，请稍后重试', true)
        return
      }
      setState(prev => ({
        ...(withoutSamples(prev) as AppState),
        ...upd.patch!,
        studentName: res.student?.name || prev.studentName,
      }))
      if (upd.week !== null) setWeek(upd.week)
      showToast(`已同步 ${upd.patch.courses.length} 条课程`)
    } catch (err) {
      showToast(err instanceof Error ? err.message : '课表同步失败', true)
    }
  }

  const handleSyncGrades = async () => {
    const res = await api<{ grades: GradeRecord[] }>('/api/teaching/grades', {})
    setState(prev => ({ ...(withoutSamples(prev) as AppState), grades: res.grades || [] }))
    showToast(`已同步 ${res.grades?.length || 0} 条成绩`)
  }

  const handleSyncExams = async () => {
    const res = await api<{ exams: AppState['exams'] }>('/api/teaching/exams', {})
    setState(prev => ({ ...prev, exams: res.exams || [] }))
    showToast(`已同步 ${res.exams?.length || 0} 场考试安排`)
  }

  // 学习通动作
  const handleLoginXuexitong = async (account: string, password: string) => {
    const res = await api<{
      accounts: AccountsSummary
      notices?: { tasks: AppState['notices']['tasks']; changes: NoticeChange[]; notices: AppState['notices']['notices'] } | null
    }>('/api/xuexitong/login', { account, password })
    setAccounts(res.accounts)
    if (res.notices) {
      setState(prev => ({ ...prev, notices: { ...res.notices!, syncedAt: Date.now() } }))
    }
    showToast('学习通已连接并同步通知')
  }

  const handleRefreshNotices = async () => {
    const res = await api<{ tasks: AppState['notices']['tasks']; changes: NoticeChange[]; notices: AppState['notices']['notices'] }>('/api/xuexitong/notices', { maxPages: 2 })
    setState(prev => ({ ...prev, notices: { tasks: res.tasks || [], changes: res.changes || [], notices: res.notices || [], syncedAt: Date.now() } }))
    showToast(`已同步 ${res.tasks?.length || 0} 项待办与 ${res.changes?.length || 0} 条异动`)
  }

  const handleImportXxtSchedule = async () => {
    const res = await api<{ courses: CourseBlock[] }>('/api/xuexitong/schedule', {})
    if (!res.courses?.length) return showToast('未读取到学习通课程', true)
    setState(prev => ({ ...(withoutSamples(prev) as AppState), courses: res.courses }))
    showToast(`已导入学习通 ${res.courses.length} 条课程`)
  }

  const handleLogoutService = async (service: 'teaching' | 'xuexitong' | 'water' | 'wash' | 'pocket' | 'pickup') => {
    try {
      const endpoint = service === 'pickup' ? '/api/pickup/taobao/logout' : `/api/${service}/logout`
      const res = await api<{ accounts: AccountsSummary }>(endpoint, {})
      setAccounts(res.accounts)
      if (service === 'water') { setWaterDevices([]); setWaterRunningSince(0) }
      if (service === 'wash') setWashHome(null)
      showToast('已退出登录')
    } catch (err) {
      showToast(err instanceof Error ? err.message : '退出失败', true)
    }
  }

  const exportBackup = () => {
    const blob = new Blob([JSON.stringify({ format: BACKUP, ...state }, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `nishi-backup-${dateKey()}.json`
    a.click()
    URL.revokeObjectURL(url)
    showToast('已导出泥石本地备份 JSON')
  }

  const toggleNote = (idx: number) => setState(prev => ({
    ...prev,
    notes: prev.notes.map((n, i) => i === idx ? { ...n, done: !n.done } : n),
  }))
  const changeParcel = (item: ParcelItem, remove = false) => {
    const update = (items: ParcelItem[]) => remove
      ? items.filter(p => p !== item)
      : items.map((p): ParcelItem => p === item
        ? { ...p, status: p.status === '待取件' ? '已签收' : '待取件' } : p)
    if (item.source === 'taobao') pickup.update(update)
    else setState(prev => ({ ...prev, parcels: update(prev.parcels) }))
    if (remove) showToast('已删除取件记录')
  }
  const colorMap = useMemo(() => buildCourseColorMap(state.courses), [state.courses])
  const courseNames = useMemo(() => [...new Set(state.courses.map(c => c.name))], [state.courses])

  // 首次欢迎全屏登录态
  if (!state.onboarded) {
    return (
      <>
        <WelcomeView
          onLogin={handleTeachingLogin}
          offline={offline}
          onUpdate={swUpdate ? () => swUpdate.postMessage('activate') : undefined}
          onToggleTheme={() => setAppearance(a => ({ ...a, mode: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' }))}
          onEnterDemo={() => {
            const demo = { ...(exampleState() as AppState), onboarded: true }
            setState(demo)
            setWeek(currentWeek(demo, dateKey()))
            window.scrollTo(0, 0)
          }}
          onOpenImport={() => setModal({ type: 'import' })}
        />
        <BottomSheet open={modal?.type === 'import'} title="离线导入课表或备份" onClose={() => setModal(null)}>
          <ImportSheetContent
            onImportCourses={courses => {
              setState(prev => ({ ...(withoutSamples(prev) as AppState), courses, onboarded: true }))
              setModal(null)
              showToast(`已导入 ${courses.length} 条课程`)
            }}
            onImportGrades={grades => {
              setState(prev => ({ ...(withoutSamples(prev) as AppState), grades, onboarded: true }))
              setModal(null)
              showToast(`已导入 ${grades.length} 条成绩`)
            }}
            onRestoreBackup={next => {
              setState(next)
              setWeek(currentWeek(next, dateKey()))
              setModal(null)
              showToast('已恢复泥石完整备份')
            }}
          />
        </BottomSheet>
        <ToastPill message={toast.msg} error={toast.err} />
      </>
    )
  }

  const starredWaterDev = waterDevices.find(d => d.id === state.starredWater) || waterDevices[0]
  const washFreeCount = washHome ? washHome.devices.filter(d => d.workStatus === 1).length : null

  return (
    <div class="app-shell">
      {/* 桌面端全景固定湖畔天光画布 */}
      <HorizonRail
        state={state}
        tab={tab}
        sub={sub}
        isDark={resolvedDark}
        onOpenTab={openTab}
        onOpenSub={openSub}
        onSelectCourse={course => setModal({ type: 'courseDetail', course, idx: state.courses.indexOf(course) })}
        onOpenSchedule={date => {
          setWeek(currentWeek(state, date))
          openTab('schedule')
        }}
        onToggleTheme={() => setAppearance(a => ({ ...a, mode: resolvedDark ? 'light' : 'dark' }))}
      />

      {/* 主内容舞台（移动端全出血竖向叠层；桌面端右侧重叠上升工作台） */}
      <main class={`stage ${sub ? 'no-dock' : 'stage-' + tab}`}>
        {offline && (
          <div class="status-bar" style={{ margin: '12px 18px 0' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, color: 'var(--warn)', fontWeight: 500 }}>
              <WifiOff size={15} />已离线，可查看本地课表、成绩和取件码
            </span>
          </div>
        )}
        {swUpdate && (
          <div class="status-bar" style={{ margin: '12px 18px 0' }}>
            <span style={{ fontWeight: 500 }}>发现泥石新版本，刷新即可生效</span>
            <button type="button" class="btn primary sm" onClick={() => swUpdate.postMessage('activate')}>
              <RefreshCw size={13} />立即更新
            </button>
          </div>
        )}

        {sub === null && tab === 'home' && (
          <HomeView
            state={homeState}
            accounts={accounts}
            announcement={announcements[0] || null}
            waterSummary={{ activeSec: waterTick, deviceName: starredWaterDev?.name || '' }}
            washSummary={{ freeCount: washFreeCount }}
            onOpenSchedule={date => {
              setWeek(currentWeek(state, date))
              openTab('schedule')
            }}
            onStudy={() => openTab('study')}
            onSelectCourse={course => setModal({ type: 'courseDetail', course, idx: state.courses.indexOf(course) })}
            onAddNote={() => setModal({ type: 'noteForm', editIdx: null })}
            onEditNote={(n, idx) => setModal({ type: 'noteForm', initial: n, editIdx: idx })}
            onToggleNote={toggleNote}
            onToggleTaskDone={key => setState(prev => ({
              ...prev,
              doneTaskKeys: prev.doneTaskKeys.includes(key)
                ? prev.doneTaskKeys.filter(k => k !== key)
                : [...prev.doneTaskKeys, key],
            }))}
            onOpenSub={openSub}
            onOpenAnnouncement={ann => setModal({ type: 'announcement', ann })}
            onOpenDemoSheet={() => setModal({ type: 'demo' })}
          />
        )}

        {sub === null && tab === 'schedule' && (
          <ScheduleView
            state={state}
            week={week}
            onWeekChange={setWeek}
            onToggleWeekend={() => setState(p => ({ ...p, showWeekend: !p.showWeekend }))}
            onSelectCourse={(course, idx) => setModal({ type: 'courseDetail', course, idx })}
            onAddAt={(dayOfWeek, startPeriod) => setModal({ type: 'courseForm', initial: { dayOfWeek, startPeriod }, editIdx: null })}
            onSyncSchedule={handleSyncSchedule}
            onOpenTerm={() => setModal({ type: 'termForm' })}
          />
        )}

        {sub === null && tab === 'study' && (
          <StudyTabView
            state={state}
            accounts={accounts}
            onOpenSub={openSub}
            onAddNote={() => setModal({ type: 'noteForm', editIdx: null })}
            onEditNote={(n, idx) => setModal({ type: 'noteForm', initial: n, editIdx: idx })}
            onToggleNote={toggleNote}
          />
        )}

        {sub === null && tab === 'profile' && (
          <ProfileTabView
            state={state}
            accounts={accounts}
            palette={appearance.palette}
            mode={appearance.mode}
            repliedCount={repliedCount}
            onChangePalette={(palette: PaletteId) => setAppearance(a => ({ ...a, palette }))}
            onChangeMode={(mode: ThemeMode) => setAppearance(a => ({ ...a, mode }))}
            onOpenSub={openSub}
            onOpenTeachingLogin={() => setModal({ type: 'teachingLogin' })}
            onOpenTerm={() => setModal({ type: 'termForm' })}
            onOpenImport={() => setModal({ type: 'import' })}
            onExportBackup={exportBackup}
            onOpenInstall={() => setModal({ type: 'installGuide' })}
            onClearAll={() => {
              if (!window.confirm('确定清空本地所有课表、成绩、笔记和设置吗？')) return
              const fresh = emptyState() as AppState
              setState(fresh)
              setWeek(currentWeek(fresh, dateKey()))
              showToast('已清空本地数据')
            }}
          />
        )}

        {sub === 'grades' && (
          <GradesPage
            state={state}
            accounts={accounts}
            onBack={goBack}
            onSyncGrades={handleSyncGrades}
            onOpenImport={() => setModal({ type: 'import' })}
            onAddGrade={() => setModal({ type: 'gradeForm', editIdx: null })}
            onEditGrade={(g, idx) => setModal({ type: 'gradeForm', initial: g, editIdx: idx })}
            onDeleteGrade={idx => {
              setState(prev => ({ ...prev, grades: prev.grades.filter((_, i) => i !== idx) }))
              showToast('已删除该条成绩')
            }}
            onOpenTeachingLogin={() => setModal({ type: 'teachingLogin' })}
          />
        )}

        {sub === 'exams' && (
          <div class="sub-pad">
            <ExamsPage
              state={state}
              accounts={accounts}
              onBack={goBack}
              onSyncExams={handleSyncExams}
              onOpenTeachingLogin={() => setModal({ type: 'teachingLogin' })}
            />
          </div>
        )}

        {sub === 'notices' && (
          <div class="sub-pad">
            <NoticesPage
              state={state}
              accounts={accounts}
              onBack={goBack}
              onLoginXuexitong={handleLoginXuexitong}
              onLogoutXuexitong={() => handleLogoutService('xuexitong')}
              onRefreshNotices={handleRefreshNotices}
              onImportBackupSchedule={handleImportXxtSchedule}
              onToggleTaskDone={key => setState(prev => ({
                ...prev,
                doneTaskKeys: prev.doneTaskKeys.includes(key)
                  ? prev.doneTaskKeys.filter(k => k !== key)
                  : [...prev.doneTaskKeys, key],
              }))}
              onApplyChange={ch => setModal({
                type: 'courseForm',
                initial: {
                  name: ch.courseName,
                  dayOfWeek: ch.toDay || 1,
                  startPeriod: ch.toStartPeriod || 1,
                  endPeriod: ch.toEndPeriod || ch.toStartPeriod || 2,
                  place: ch.place,
                },
                editIdx: null,
              })}
              onToast={showToast}
            />
          </div>
        )}

        {sub === 'classroom' && (
          <div class="sub-pad">
            <ClassroomPage
              state={state}
              accounts={accounts}
              onBack={goBack}
              onOpenTeachingLogin={() => setModal({ type: 'teachingLogin' })}
              onToast={showToast}
            />
          </div>
        )}

        {sub === 'water' && (
          <div class="sub-pad">
            <WaterPage
              state={state}
              accounts={accounts}
              devices={waterDevices}
              runningSince={waterRunningSince}
              onDevicesChange={setWaterDevices}
              onRunningChange={setWaterRunningSince}
              onAccountsChange={setAccounts}
              onToggleStar={id => setState(prev => ({ ...prev, starredWater: prev.starredWater === id ? '' : id }))}
              onOpenScanner={onScan => setScanner({ title: '扫描饮水机二维码', onResult: onScan })}
              onBack={goBack}
              onToast={showToast}
            />
          </div>
        )}

        {sub === 'wash' && (
          <div class="sub-pad">
            <WashPage
              state={state}
              accounts={accounts}
              washHome={washHome}
              onWashHomeChange={setWashHome}
              onAccountsChange={setAccounts}
              onToggleStar={id => setState(prev => ({
                ...prev,
                starredWash: prev.starredWash.includes(id)
                  ? prev.starredWash.filter(x => x !== id)
                  : [id, ...prev.starredWash],
              }))}
              onOpenScanner={onScan => setScanner({ title: '扫描洗衣机二维码', onResult: onScan })}
              onBack={goBack}
              onToast={showToast}
            />
          </div>
        )}

        {sub === 'electricity' && (
          <ElectricityPage
            state={state}
            accounts={accounts}
            onOpenTeachingLogin={() => setModal({ type: 'teachingLogin' })}
            onUpdateElectricity={patch => setState(prev => ({ ...prev, electricity: { ...prev.electricity, ...patch } }))}
            onBack={goBack}
            onToast={showToast}
          />
        )}

        {sub === 'pocket' && (
          <PocketPage
            accounts={accounts}
            onAccountsChange={setAccounts}
            onOpenScanner={onResult => setScanner({ title: '扫描 PU 活动码或学生身份码', onResult })}
            onBack={goBack}
            onToast={showToast}
          />
        )}

        {sub === 'pickup' && (
          <PickupPage
            pickup={pickup}
            accounts={accounts}
            onAccountsChange={setAccounts}
            onAddParcel={(item: ParcelItem) => setState(prev => ({ ...prev, parcels: [item, ...prev.parcels] }))}
            onToggleParcel={changeParcel}
            onDeleteParcel={item => changeParcel(item, true)}
            onOpenScanner={onResult => setScanner({ title: '扫描快递单号或身份码', onResult })}
            onBack={goBack}
            onToast={showToast}
          />
        )}

        {sub === 'appearance' && (
          <AppearancePage
            palette={appearance.palette}
            mode={appearance.mode}
            onChangePalette={(palette: PaletteId) => setAppearance(a => ({ ...a, palette }))}
            onChangeMode={(mode: ThemeMode) => setAppearance(a => ({ ...a, mode }))}
            onBack={goBack}
          />
        )}

        {sub === 'accounts' && (
          <div class="sub-pad">
            <AccountsPage
              accounts={accounts}
              onOpenTeachingLogin={() => setModal({ type: 'teachingLogin' })}
              onOpenSub={openSub}
              onLogoutService={handleLogoutService}
              onBack={goBack}
            />
          </div>
        )}

        {sub === 'feedback' && (
          <div class="sub-pad">
            <FeedbackPage onBack={goBack} onToast={showToast} />
          </div>
        )}
      </main>

      {/* 移动端悬浮胶囊毛玻璃底部 Tab 栏（二级页平滑收起） */}
      <div class={`dock-wrap ${sub ? 'hidden' : ''}`}>
        <nav class="dock" aria-label="底部导航">
          {([
            ['home', '首页', Home],
            ['schedule', '日程', Calendar],
            ['study', '学习', BookOpen],
            ['profile', '我的', User],
          ] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              class={`dock-tab ${tab === id ? 'active' : ''}`}
              aria-current={tab === id ? 'page' : undefined}
              onClick={() => openTab(id)}
            >
              <span class="dock-ico-pill">
                <Icon size={19} strokeWidth={tab === id ? 2.25 : 1.85} />
              </span>
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </div>

      {/* 全局可拖拽毛玻璃底部 Sheet 路由 */}
      <BottomSheet
        open={Boolean(modal)}
        title={
          modal?.type === 'courseDetail' ? '课程详情'
            : modal?.type === 'courseForm' ? (modal.editIdx !== null ? '编辑课程' : '添加课程')
              : modal?.type === 'noteForm' ? (modal.editIdx !== null ? '编辑记录' : '新增作业 / 笔记')
                : modal?.type === 'gradeForm' ? (modal.editIdx !== null ? '编辑成绩' : '录入成绩')
                  : modal?.type === 'termForm' ? '学期与作息设置'
                    : modal?.type === 'import' ? '导入课表、成绩或备份'
                      : modal?.type === 'teachingLogin' ? '登录郑州师范学院教务'
                        : modal?.type === 'installGuide' ? '安装到主屏幕'
                          : modal?.type === 'demo' ? '演示数据说明'
                            : modal?.type === 'announcement' ? '公告详情' : ''
        }
        onClose={() => setModal(null)}
      >
        {modal?.type === 'courseDetail' && (
          <CourseDetailSheetContent
            course={modal.course}
            color={colorMap.get(modal.course.name) || { bg: '#dbeafe', title: '#1e3a8a', body: '#1e40af', dot: '#2563eb' }}
            periods={state.periods}
            notes={state.notes.filter(n => n.course === modal.course.name)}
            onAddNote={() => setModal({ type: 'noteForm', initial: { course: modal.course.name, kind: '作业' }, editIdx: null })}
            onEdit={() => setModal({ type: 'courseForm', initial: modal.course, editIdx: modal.idx })}
            onDelete={() => {
              const delIdx = modal.idx
              setState(prev => ({ ...prev, courses: prev.courses.filter((_, i) => i !== delIdx) }))
              setModal(null)
              showToast('已删除课程')
            }}
          />
        )}

        {modal?.type === 'courseForm' && (
          <CourseFormSheetContent
            initial={modal.initial}
            weekCount={state.weekCount}
            onSave={block => {
              const editIdx = modal.editIdx
              setState(prev => {
                const base = withoutSamples(prev) as AppState
                const courses = editIdx !== null && editIdx < base.courses.length
                  ? base.courses.map((c, i) => i === editIdx ? block : c)
                  : [...base.courses, block]
                return { ...base, courses }
              })
              setModal(null)
              showToast(editIdx !== null ? '课程已更新' : '已添加到课表')
            }}
          />
        )}

        {modal?.type === 'noteForm' && (
          <NoteFormSheetContent
            initial={modal.initial}
            courseNames={courseNames}
            onSave={note => {
              const editIdx = modal.editIdx
              setState(prev => {
                const base = withoutSamples(prev) as AppState
                const notes = editIdx !== null && editIdx < base.notes.length
                  ? base.notes.map((n, i) => i === editIdx ? note : n)
                  : [note, ...base.notes]
                return { ...base, notes }
              })
              setModal(null)
              showToast(editIdx !== null ? '记录已更新' : '已保存记录')
            }}
            onDelete={modal.editIdx !== null ? () => {
              const delIdx = modal.editIdx!
              setState(prev => ({ ...prev, notes: prev.notes.filter((_, i) => i !== delIdx) }))
              setModal(null)
              showToast('已删除记录')
            } : undefined}
          />
        )}

        {modal?.type === 'gradeForm' && (
          <GradeFormSheetContent
            initial={modal.initial}
            onSave={g => {
              const editIdx = modal.editIdx
              setState(prev => {
                const base = withoutSamples(prev) as AppState
                const grades = editIdx !== null && editIdx < base.grades.length
                  ? base.grades.map((x, i) => i === editIdx ? g : x)
                  : [g, ...base.grades]
                return { ...base, grades }
              })
              setModal(null)
              showToast(editIdx !== null ? '成绩已更新' : '已添加成绩')
            }}
            onDelete={modal.editIdx !== null ? () => {
              const delIdx = modal.editIdx!
              setState(prev => ({ ...prev, grades: prev.grades.filter((_, i) => i !== delIdx) }))
              setModal(null)
              showToast('已删除该条成绩')
            } : undefined}
          />
        )}

        {modal?.type === 'termForm' && (
          <TermFormSheetContent
            state={state}
            onSave={(termStart, weekCount, periods) => {
              setState(prev => ({ ...prev, termStart, weekCount, periods }))
              setWeek(currentWeek({ termStart, weekCount }, dateKey()))
              setModal(null)
              showToast('学期与作息已保存')
            }}
          />
        )}

        {modal?.type === 'import' && (
          <ImportSheetContent
            onImportCourses={courses => {
              setState(prev => ({ ...(withoutSamples(prev) as AppState), courses }))
              setModal(null)
              showToast(`已导入 ${courses.length} 条课程`)
            }}
            onImportGrades={grades => {
              setState(prev => ({ ...(withoutSamples(prev) as AppState), grades }))
              setModal(null)
              showToast(`已导入 ${grades.length} 条成绩`)
            }}
            onRestoreBackup={next => {
              setState(next)
              setWeek(currentWeek(next, dateKey()))
              setModal(null)
              showToast('已恢复泥石完整备份')
            }}
          />
        )}

        {modal?.type === 'teachingLogin' && <TeachingLoginSheetContent onLogin={handleTeachingLogin} />}

        {modal?.type === 'installGuide' && (
          <InstallGuideSheetContent
            canNativeInstall={canInstall}
            onNativeInstall={async () => {
              const ev = installPromptRef.current
              if (!ev) return
              await ev.prompt()
              installPromptRef.current = null
              setCanInstall(false)
              setModal(null)
            }}
          />
        )}

        {modal?.type === 'demo' && (
          <DemoSheetContent
            onLogin={() => setModal({ type: 'teachingLogin' })}
            onClearDemo={() => {
              setState(prev => withoutSamples(prev) as AppState)
              setModal(null)
              showToast('已清除示例数据')
            }}
          />
        )}

        {modal?.type === 'announcement' && <AnnouncementSheetContent ann={modal.ann} />}
      </BottomSheet>

      {/* 全屏摄像头 + 相册 jsQR 扫码器 */}
      {scanner && (
        <QrScanner
          title={scanner.title}
          onResult={code => {
            const cb = scanner.onResult
            setScanner(null)
            cb(code)
          }}
          onManual={() => setScanner(null)}
          onClose={() => setScanner(null)}
        />
      )}

      <ToastPill message={toast.msg} error={toast.err} />
    </div>
  )
}
