import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  BookOpen, Calendar, Home, RefreshCw, User, WifiOff,
} from 'lucide-preact'
import { HorizonRail } from './components/HorizonRail'
import { api, watchPickupSession } from './api'
import { watchAppUpdates, type AppUpdate } from './serviceWorkerUpdate'
import { isWashDeviceFree, withLocalServiceAccounts } from './directClients'
import { usePickupParcels } from './usePickupParcels'
import { dateKey } from '../calendar.js'
import { BACKUP, currentWeek, emptyState, exampleState, normalizeExams, teachingScheduleUpdate, withoutSamples } from '../data.js'
import { fieldLabel } from '../stateSync.js'
import { useStateSync } from './useStateSync'
import { describeExamChanges, shouldAutoSyncExams, type ExamChanges } from './examSync'
import {
  applyExamSyncResult,
  applyTeachingAccountSwitch,
  backupStateForExport,
  canApplyTeachingResponse,
  inferPreviousTeachingAccount,
  markManual,
  markSynced,
  mergeAcademicVaults,
  mergeSyncedWithManual,
  stashManualRecords,
} from '../academicState.js'
import { applyAppearance, buildCourseColorMap, loadAppearance, type PaletteId, type ThemeMode, type InterfaceId } from './theme'
import * as StrataViews from './strata'
import { BottomSheet } from './components/BottomSheet'
import { ToastPill } from './components/Primitives'
import { QrScanner } from './components/QrScanner'
import { WelcomeView } from './views/WelcomeView'
import { HomeView } from './views/HomeView'
import { ScheduleView } from './views/ScheduleView'
import { ClassroomPage, ExamsPage, GradesPage, NoticesPage, StudyTabView } from './views/AcademicViews'
import { ElectricityPage } from './views/ElectricityPage'
import { PickupPage } from './views/PickupPage'
import { activityId, pocketHash, pocketRoute } from './pocket/links'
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
type TeachingSchedulePatch = NonNullable<ReturnType<typeof teachingScheduleUpdate>['patch']>

// Term length covers the courses actually kept, including manual ones that
// meet later than the base length.
function weekCountFor(courses: CourseBlock[], base: number): number {
  const maxWeek = courses.reduce((max, c) => Math.max(max, ...(c.weeks || [])), base)
  return Math.min(30, Math.max(base, maxWeek))
}

// Apply a schedule result (startup, manual sync or login) to saved state. The
// termStart/teachingTerm come from the patch; its weekCount is the base length
// recomputed against the courses that are actually kept.
function scheduleState(prev: AppState, patch: TeachingSchedulePatch, incoming: CourseBlock[], studentName?: string): AppState {
  const courses = mergeSyncedWithManual(prev.courses, incoming)
  return {
    ...(withoutSamples(prev) as AppState),
    ...patch,
    courses,
    weekCount: weekCountFor(courses, patch.weekCount),
    studentName: studentName || prev.studentName,
  }
}
const VALID_SUBS: Exclude<SubRoute, null>[] = [
  'water', 'wash', 'electricity', 'pickup', 'pocket',
  'classroom', 'grades', 'exams', 'notices', 'notes',
  'feedback', 'appearance', 'accounts',
]

function StorageNotice({ protectedCache, onSave }: { protectedCache: boolean; onSave: () => void }) {
  const [confirm, setConfirm] = useState(false)
  return (
    <div class="status-bar storage-notice" role="alert">
      {!protectedCache ? (
        <>
          <span>本次修改未保存。请检查浏览器存储空间或导出备份。</span>
          <button type="button" class="btn-text" onClick={onSave}>重试保存</button>
        </>
      ) : confirm ? (
        <>
          <span>将用当前内容覆盖原缓存。无法读取的记录会丢失。</span>
          <button type="button" class="btn-text" onClick={() => setConfirm(false)}>取消</button>
          <button type="button" class="btn-text" onClick={onSave}>确认覆盖</button>
        </>
      ) : (
        <>
          <span>部分本地数据无法读取。已保留原缓存，暂停自动保存。</span>
          <button type="button" class="btn-text" onClick={() => setConfirm(true)}>恢复保存</button>
        </>
      )}
    </div>
  )
}

function WriteConflictNotice({ keys, onChoose }: { keys: string[]; onChoose: (choice: 'local' | 'remote') => void }) {
  return (
    <div class="status-bar storage-conflict" role="alert">
      <span>另一页面同时修改了：{keys.map(fieldLabel).join('、')}。请选择保留哪一版。</span>
      <button type="button" class="btn-text" onClick={() => onChoose('local')}>保留本页</button>
      <button type="button" class="btn-text" onClick={() => onChoose('remote')}>采用另一页</button>
    </div>
  )
}

function parseHashRoute(): { tab: RootTab; sub: SubRoute } {
  const hash = typeof location !== 'undefined' ? location.hash : ''
  const incoming = typeof location !== 'undefined' && !hash && activityId(new URLSearchParams(location.search).get('puActivityId'))
  const h = incoming || pocketRoute(hash) ? 'pocket' : hash.replace(/^#/, '').trim()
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
  const [modal, setModal] = useState<ModalState>(null)
  const teachingEpochRef = useRef(0)
  const examsInFlightRef = useRef<{ account: string; promise: Promise<void> } | null>(null)
  const [examChanges, setExamChanges] = useState<ExamChanges | null>(null)
  const lastExamAttempt = useRef({ at: 0, failed: false })
  const scheduleRequest = useRef(0)
  const invalidateTeachingRequests = useCallback(() => {
    scheduleRequest.current++
    lastExamAttempt.current = { at: 0, failed: false }
    setExamChanges(null)
    teachingEpochRef.current += 1
    examsInFlightRef.current = null
  }, [])

  const {
    state, stateRef, setState, replaceState, blocked, protectedCache, saveFailed,
    writeConflicts, saveState, resolveWriteConflicts,
  } = useStateSync(invalidateTeachingRequests, modal !== null)
  const [accounts, setAccounts] = useState<AccountsSummary>(() => withLocalServiceAccounts({ ...EMPTY_ACCOUNTS }))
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
  const Strata = appearance.ui === 'strata' ? StrataViews : undefined
  const changeInterface = (ui: InterfaceId) => setAppearance(a => ({ ...a, ui }))
  // Remember explicit theme links once. Later choices must survive reloads.
  useEffect(() => {
    const url = new URL(location.href)
    if (!url.searchParams.has('ui') && !url.searchParams.has('puActivityId')) return
    const id = activityId(url.searchParams.get('puActivityId'))
    if (!url.hash && id) url.hash = pocketHash(id)
    url.searchParams.delete('puActivityId')
    url.searchParams.delete('ui')
    history.replaceState(history.state, '', url)
  }, [])
  const [resolvedDark, setResolvedDark] = useState(() => {
    if (appearance.mode === 'dark') return true
    if (appearance.mode === 'light') return false
    return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  })

  // 服务实时共享态（供首页 Bento 卡片与服务页实时联动）
  const [waterDevices, setWaterDevices] = useState<WaterDevice[]>([])
  const [washHome, setWashHome] = useState<WashHomeData | null>(null)

  // 弹窗、扫码、Toast 与 PWA 状态
  const [scanner, setScanner] = useState<{ title: string; onResult: (code: string) => void } | null>(null)
  const [toast, setToast] = useState<{ msg: string; err: boolean }>({ msg: '', err: false })
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine)
  const [swUpdate, setSwUpdate] = useState<AppUpdate | null>(null)
  const installPromptRef = useRef<BeforeInstallPromptEvent | null>(null)
  const [canInstall, setCanInstall] = useState(false)
  const toastTimerRef = useRef<number>(0)
  const accountsRef = useRef(accounts)
  const showToast = useCallback((msg: string, err = false) => {
    setToast({ msg, err })
    window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => setToast(t => ({ ...t, msg: '' })), 2800)
  }, [])

  useEffect(() => { accountsRef.current = accounts }, [accounts])
  const teachingRequestIsCurrent = useCallback((epoch: number, account: string) => {
    const current = accountsRef.current.teaching
    return canApplyTeachingResponse({
      requestEpoch: epoch, currentEpoch: teachingEpochRef.current,
      requestAccount: account, currentAccount: current.account || '', connected: current.connected,
    })
  }, [])

  // 考试自动同步：只有当前教务账号仍有效且未切换时，结果才允许覆盖本地考试缓存。
  // 失败只提示并保留上次成功缓存；账号切换/退出通过 teachingEpochRef 作废旧请求。
  const syncExamsFor = useCallback(async (account: string, opts: { auto?: boolean } = {}) => {
    const expectedAccount = account || ''
    const inFlight = examsInFlightRef.current
    if (inFlight && inFlight.account === expectedAccount) return inFlight.promise
    const epoch = teachingEpochRef.current
    const initial = stateRef.current
    const sameOwner = initial.teachingAccount === expectedAccount
    const previous = sameOwner ? initial.exams : []
    const previousAt = sameOwner ? initial.examsSyncedAt || 0 : 0
    lastExamAttempt.current = { at: Date.now(), failed: false }
    const runPromise = (async () => {
      try {
        const res = await api<{ exams?: AppState['exams']; complete?: boolean; partial?: boolean }>('/api/teaching/exams', { expectedAccount })
        if (!teachingRequestIsCurrent(epoch, expectedAccount)) return
        const exams = normalizeExams(res.exams)
        if (!Array.isArray(res.exams) || exams.length !== res.exams.length || res.complete === false || res.partial) {
          throw new Error('考试安排返回不完整，请稍后重试')
        }
        const at = Date.now()
        const notes = describeExamChanges(previous, exams, new Date(at))
        lastExamAttempt.current = { at, failed: false }
        setState(prev => {
          if (prev.teachingAccount !== expectedAccount || (prev.examsSyncedAt || 0) !== previousAt) return prev
          return { ...applyExamSyncResult(prev, { success: true, exams }).state, examsSyncedAt: at }
        })
        setExamChanges({ account: expectedAccount, at, notes })
        if (!opts.auto) showToast(`已同步 ${exams.length} 场考试安排`)
      } catch (err) {
        if (!teachingRequestIsCurrent(epoch, expectedAccount)) return
        const message = err instanceof Error ? err.message : '考试安排同步失败，请稍后重试'
        lastExamAttempt.current = { at: Date.now(), failed: true }
        setExamChanges({ account: expectedAccount, at: previousAt, notes: [], failed: true })
        const hasCache = stateRef.current.exams.length > 0
        // Failure is deliberately a no-op on state.exams so cached exams survive.
        setState(prev => applyExamSyncResult(prev, { success: false }).state)
        showToast(hasCache ? `${message}（已保留上次考试缓存）` : message, true)
      }
    })()
    examsInFlightRef.current = { account: expectedAccount, promise: runPromise }
    void runPromise.finally(() => {
      if (examsInFlightRef.current?.promise === runPromise) examsInFlightRef.current = null
    })
    return runPromise
  }, [showToast, teachingRequestIsCurrent])

  // Re-evaluate a schedule against the latest saved term settings when the
  // response arrives. A slow startup request must not roll back a calendar
  // edit made while it was in flight.
  const applyScheduleResult = useCallback((schedule: TeachingSchedule | null, scheduleError = '') => {
    const incoming = schedule ? (schedule.courses || []).map(markSynced) : []
    const compute = (state: AppState) => teachingScheduleUpdate(
      withoutSamples(state) as AppState,
      schedule ? { ...schedule, courses: incoming } : null,
      scheduleError,
    )
    const check = compute(stateRef.current)
    if (!check.patch) return check
    setState(prev => {
      const upd = compute(prev)
      return upd.patch ? scheduleState(prev, upd.patch, incoming, schedule?.student?.name) : prev
    })
    if (check.week !== null) setWeek(check.week)
    return check
  }, [])

  const storageNotice = (
    <>
      {(protectedCache || saveFailed) && (
        <StorageNotice protectedCache={protectedCache} onSave={saveState} />
      )}
      {writeConflicts.length > 0 && (
        <WriteConflictNotice keys={writeConflicts} onChoose={resolveWriteConflicts} />
      )}
    </>
  )

  useEffect(() => watchPickupSession(next => {
    setAccounts(prev => ({ ...prev, pickup: next }))
    setToast(t => t.msg ? { ...t, msg: '' } : t)
  }), [])

  // 喝水/洗衣等直连服务会话变更或 401 后同步刷新 React 账号状态（避免 UI 仍显示已连接）
  useEffect(() => {
    const onServiceAccounts = (e: Event) => {
      const detail = (e as CustomEvent<Partial<AccountsSummary>>).detail
      if (!detail || typeof detail !== 'object') return
      setAccounts(prev => ({ ...prev, ...detail }))
    }
    window.addEventListener('nishi:service-accounts', onServiceAccounts)
    return () => window.removeEventListener('nishi:service-accounts', onServiceAccounts)
  }, [])

  // 应用 5 套泥石主题与系统深浅监听
  useLayoutEffect(() => {
    setResolvedDark(applyAppearance(appearance.palette, appearance.mode, appearance.ui))
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    const onSys = () => setResolvedDark(applyAppearance(appearance.palette, appearance.mode, appearance.ui))
    mq?.addEventListener?.('change', onSys)
    return () => mq?.removeEventListener?.('change', onSys)
  }, [appearance])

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
    const stopUpdates = sw && import.meta.env.PROD ? watchAppUpdates(sw, setSwUpdate) : undefined

    return () => {
      stopUpdates?.()
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      history.scrollRestoration = restore
      window.removeEventListener('popstate', onHash)
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('beforeinstallprompt', onInstallPrompt)
    }
  }, [])

  // Foreground recovery only observes the existing session. It never submits
  // credentials. Checking the session first also detects a switch in another tab.
  const bootstrapInFlight = useRef(false)
  const needsBootstrap = useRef(true)
  const recoverTeaching = useCallback((source: 'launch' | 'online' | 'resume' | 'detail') => {
    const launch = source === 'launch'
    if (blocked || bootstrapInFlight.current || examsInFlightRef.current) return
    if (!launch) {
      const active = stateRef.current
      if (navigator.onLine === false || active.demo) return
      if (!needsBootstrap.current && (!active.onboarded || !accountsRef.current.teaching.connected)) return
      const last = lastExamAttempt.current
      const stamp = needsBootstrap.current ? undefined : stateRef.current.examsSyncedAt
      if (!shouldAutoSyncExams(stamp, last.at, last.failed)) return
    }
    bootstrapInFlight.current = true
    const bootEpoch = teachingEpochRef.current
    api<{ accounts?: AccountsSummary; announcements?: Announcement[]; repliedCount?: number }>('/api/bootstrap')
      .then(res => {
        if (res.accounts && teachingEpochRef.current === bootEpoch) {
          const previous = accountsRef.current.teaching
          const teaching = res.accounts.teaching
          needsBootstrap.current = false
          if (previous.connected && (!teaching.connected || previous.account !== teaching.account)) {
            invalidateTeachingRequests()
          }
          // No need to reinitialise courses or other services for a routine refresh.
          if (!launch && previous.connected && teaching.connected && previous.account === teaching.account) {
            void syncExamsFor(teaching.account || '', { auto: true })
            return
          }
          const serverAccount = res.accounts.teaching.connected ? (res.accounts.teaching.account || '') : ''
          const cachedAccount = inferPreviousTeachingAccount(stateRef.current, '')
          const bootStudentName = res.accounts.teaching.student?.name || ''
          const bootTransition = applyTeachingAccountSwitch({
            state: stateRef.current,
            fromAccount: cachedAccount,
            toAccount: serverAccount,
            studentName: bootStudentName,
          })
          const cacheAccountChanged = bootTransition.accountChanged
          accountsRef.current = res.accounts
          setAccounts(res.accounts)
          if (res.accounts.teaching.connected) {
            const epoch = teachingEpochRef.current
            const bootAccount = res.accounts.teaching.account || ''
            setState(prev => {
              const clean = { ...(withoutSamples(prev) as AppState) }
              const transition = applyTeachingAccountSwitch({
                state: clean,
                fromAccount: cachedAccount,
                toAccount: bootAccount,
                studentName: bootStudentName,
              })
              return {
                ...clean,
                onboarded: true,
                studentName: transition.studentName,
                teachingAccount: transition.teachingAccount,
                academicVault: transition.vault,
                courses: transition.courses,
                weekCount: transition.weekCount,
                grades: transition.grades,
                exams: transition.exams,
                examsSyncedAt: transition.accountChanged ? 0 : clean.examsSyncedAt,
                electricity: transition.electricity,
                ...(transition.accountChanged ? { teachingTerm: undefined } : {}),
              }
            })
            const scheduleBase = {
              ...(withoutSamples(stateRef.current) as AppState),
              ...bootTransition,
            }
            if (bootTransition.accountChanged) delete scheduleBase.teachingTerm
            // 已登录但本地无真实课表（上次同步失败/换设备/清缓存）时自动补拉本学期课表
            if (cacheAccountChanged
              || scheduleBase.courses.length === 0
              || scheduleBase.courses.every(c => c.sample)
              || scheduleBase.demo) {
              const request = ++scheduleRequest.current
              api<TeachingSchedule>('/api/teaching/schedule', {})
                .then(sch => {
                  if (request !== scheduleRequest.current || !teachingRequestIsCurrent(epoch, bootAccount)) return
                  applyScheduleResult(sch, '')
                })
                .catch(() => { /* 保留本地离线数据 */ })
            }
            // 已连接教务时自动同步考试安排，不再依赖用户手动点“同步”。
            void syncExamsFor(res.accounts.teaching.account || '', { auto: true })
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
      .catch(() => {
        if (teachingEpochRef.current !== bootEpoch || launch) return
        lastExamAttempt.current = { at: Date.now(), failed: true }
        const cached = stateRef.current
        if (cached.exams.length) {
          setExamChanges({ account: cached.teachingAccount || '', at: cached.examsSyncedAt || 0, notes: [], failed: true })
        }
      })
      .finally(() => { bootstrapInFlight.current = false })
  }, [blocked, syncExamsFor, teachingRequestIsCurrent, applyScheduleResult, invalidateTeachingRequests])

  useEffect(() => {
    recoverTeaching('launch')
    const resume = () => { if (!document.hidden) recoverTeaching('resume') }
    const online = () => recoverTeaching('online')
    window.addEventListener('online', online)
    window.addEventListener('focus', resume)
    window.addEventListener('pageshow', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('focus', resume)
      window.removeEventListener('pageshow', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [recoverTeaching])

  useEffect(() => {
    if (sub === 'exams') recoverTeaching('detail')
  }, [sub, recoverTeaching])

  // 15 分钟静默教务保活
  useEffect(() => {
    if (blocked || !state.onboarded || state.demo || !accounts.teaching.connected) return
    const account = accounts.teaching.account || ''
    const id = window.setInterval(() => {
      const epoch = teachingEpochRef.current
      api<{ alive?: boolean; accounts?: AccountsSummary }>('/api/teaching/keepalive', {})
        .then(res => {
          if (!teachingRequestIsCurrent(epoch, account)) return
          const next = res.alive === false ? { connected: false } : res.accounts?.teaching
          if (!next || (next.connected && next.account !== account)) return
          if (!next.connected) invalidateTeachingRequests()
          accountsRef.current = { ...accountsRef.current, teaching: next }
          setAccounts(prev => ({ ...prev, teaching: next }))
        })
        .catch(() => {})
    }, 15 * 60 * 1000)
    return () => window.clearInterval(id)
  }, [blocked, state.onboarded, state.demo, accounts.teaching.connected, accounts.teaching.account, teachingRequestIsCurrent, invalidateTeachingRequests])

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
    const previousAccount = inferPreviousTeachingAccount(
      stateRef.current,
      accountsRef.current.teaching.connected ? (accountsRef.current.teaching.account || '') : '',
    )
    const res = await api<{
      accounts: AccountsSummary
      schedule?: TeachingSchedule | null
      scheduleError?: string
    }>('/api/teaching/login', { account, password })
    const nextAccount = res.accounts.teaching.account || ''
    const incomingName = res.schedule?.student?.name || res.accounts.teaching.student?.name || ''
    const incomingCourses = !res.scheduleError && res.schedule?.courses?.length
      ? res.schedule.courses
      : null
    invalidateTeachingRequests()
    accountsRef.current = res.accounts
    setAccounts(res.accounts)
    const base = withoutSamples(stateRef.current) as AppState
    const transitionInput = {
      state: base,
      fromAccount: previousAccount,
      toAccount: nextAccount,
      incomingCourses,
      studentName: incomingName,
    }
    const baseTransition = applyTeachingAccountSwitch(transitionInput)
    const scheduleBase = { ...base, ...baseTransition }
    if (baseTransition.accountChanged) delete scheduleBase.teachingTerm
    const markedSchedule = res.schedule
      ? { ...res.schedule, courses: (res.schedule.courses || []).map(markSynced) }
      : null
    const upd = teachingScheduleUpdate(scheduleBase, markedSchedule, res.scheduleError || '')
    setState(prev => {
      const clean = { ...(withoutSamples(prev) as AppState) }
      const transition = applyTeachingAccountSwitch({ ...transitionInput, state: clean })
      const next: AppState = {
        ...clean,
        onboarded: true,
        teachingAccount: nextAccount,
        academicVault: transition.vault,
        courses: transition.courses,
        grades: transition.grades,
        exams: transition.exams,
        examsSyncedAt: transition.accountChanged ? 0 : clean.examsSyncedAt,
        studentName: incomingName || transition.studentName,
        electricity: transition.electricity,
        weekCount: transition.weekCount,
      }
      if (transition.accountChanged) delete next.teachingTerm
      if (upd.patch) {
        next.teachingTerm = upd.patch.teachingTerm
        next.termStart = upd.patch.termStart
        // The saved courses come from this transition, so length is based on them.
        next.weekCount = weekCountFor(transition.courses, upd.patch.weekCount)
      }
      return next
    })
    if (upd.week !== null) setWeek(upd.week)
    setModal(null)
    if (upd.patch) showToast(`已同步 ${baseTransition.courses.length} 条课程`)
    else if (res.scheduleError) showToast(res.scheduleError, true)
    else showToast('教务账号登录成功')
    void syncExamsFor(nextAccount, { auto: true })
  }

  const handleSyncSchedule = async (term?: TeachingTerm) => {
    if (!accounts.teaching.connected) {
      setModal({ type: 'teachingLogin' })
      return
    }
    const request = ++scheduleRequest.current
    const epoch = teachingEpochRef.current
    const account = accounts.teaching.account || ''
    try {
      const res = await api<Partial<TeachingSchedule> & {
        accounts?: AccountsSummary; scheduleError?: string
      }>('/api/teaching/schedule', term ? { xnm: term.xnm, term: term.term } : {})
      if (request !== scheduleRequest.current || !teachingRequestIsCurrent(epoch, account)) return
      if (res.accounts) {
        if (!res.accounts.teaching.connected || res.accounts.teaching.account !== account) {
          throw new Error('教务账号已变更，请刷新后重试')
        }
        accountsRef.current = res.accounts
        setAccounts(res.accounts)
      }
      const schedule = res.courses && res.xnm && res.term
        ? { ...res, xnm: res.xnm, term: res.term, courses: res.courses }
        : null
      const incoming = schedule ? schedule.courses.map(markSynced) : null
      const upd = applyScheduleResult(schedule, res.scheduleError || (!schedule ? '未读取到有效课表，请稍后重试' : ''))
      if (!upd.patch) {
        showToast(upd.error || '未读取到有效课表，请稍后重试', true)
        return
      }
      showToast(`已同步 ${mergeSyncedWithManual(stateRef.current.courses, incoming).length} 条课程`)
    } catch (err) {
      if (request !== scheduleRequest.current || !teachingRequestIsCurrent(epoch, account)) return
      showToast(err instanceof Error ? err.message : '课表同步失败', true)
    }
  }

  const handleSyncGrades = async () => {
    if (!accountsRef.current.teaching.connected) {
      setModal({ type: 'teachingLogin' })
      return
    }
    const epoch = teachingEpochRef.current
    const account = accountsRef.current.teaching.account || ''
    try {
      const res = await api<{ grades?: GradeRecord[]; complete?: boolean; partial?: boolean }>('/api/teaching/grades', {})
      if (!teachingRequestIsCurrent(epoch, account)) return
      if (!Array.isArray(res.grades) || res.complete === false || res.partial ||
          res.grades.some(g => typeof g?.title !== 'string' || !g.title.trim() || !String(g.grade ?? '').trim())) {
        throw new Error('成绩数据返回格式异常，请稍后重试')
      }
      const incoming = (res.grades as GradeRecord[]).map(markSynced)
      setState(prev => ({
        ...(withoutSamples(prev) as AppState),
        grades: mergeSyncedWithManual(prev.grades, incoming),
      }))
      showToast(`已同步 ${mergeSyncedWithManual(stateRef.current.grades, incoming).length} 条成绩`)
    } catch (err) {
      if (!teachingRequestIsCurrent(epoch, account)) return
      const message = err instanceof Error ? err.message : '成绩同步失败，请稍后重试'
      const hasCache = stateRef.current.grades.length > 0
      showToast(hasCache ? `${message}（已保留上次成绩缓存）` : message, true)
    }
  }

  const handleSyncExams = async () => {
    if (!accountsRef.current.teaching.connected) {
      setModal({ type: 'teachingLogin' })
      return
    }
    await syncExamsFor(accountsRef.current.teaching.account || '')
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
    const manualCourses = res.courses.map(markManual)
    setState(prev => ({ ...(withoutSamples(prev) as AppState), courses: manualCourses }))
    showToast(`已导入学习通 ${manualCourses.length} 条课程`)
  }

  const handleLogoutService = async (service: 'teaching' | 'xuexitong' | 'water' | 'wash' | 'pocket' | 'pickup') => {
    try {
      const endpoint = service === 'pickup' ? '/api/pickup/taobao/logout' : `/api/${service}/logout`
      const res = await api<{ accounts: AccountsSummary }>(endpoint, {})
      if (service === 'teaching') invalidateTeachingRequests()
      accountsRef.current = res.accounts
      setAccounts(res.accounts)
      if (service === 'water') setWaterDevices([])
      if (service === 'wash') setWashHome(null)
      showToast('已退出登录')
    } catch (err) {
      showToast(err instanceof Error ? err.message : '退出失败', true)
    }
  }

  const exportBackup = () => {
    // Only the current account's visible state is exported. Other accounts'
    // vaulted manual records (and their account identifiers) must never leak
    // into a backup file.
    const backupState = backupStateForExport(state)
    const blob = new Blob([JSON.stringify({ format: BACKUP, ...backupState }, null, 2)], { type: 'application/json' })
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
    const isLocal = !item.source || item.source === 'local'
    if (isLocal) {
      setState(prev => ({ ...prev, parcels: update(prev.parcels) }))
    } else {
      // Persist only a code-free local override (keyed by trackingNo / pickup code)
      // so refresh / re-sync never resurrects a taken or deleted remote parcel.
      const action = remove ? 'delete' : item.status === '待取件' ? 'pick' : 'restore'
      pickup.applyLocalAction(item, action)
      pickup.update(update)
    }
    if (remove) showToast('已删除取件记录')
  }
  const colorMap = useMemo(() => buildCourseColorMap(state.courses, appearance.ui), [state.courses, appearance.ui])
  const courseNames = useMemo(() => [...new Set(state.courses.map(c => c.name))], [state.courses])

  const visibleExamChanges = examChanges && examChanges.account === state.teachingAccount
    && examChanges.at === (state.examsSyncedAt || 0) ? examChanges : null

  const checkBackupOwner = (next: AppState) => {
    const live = accountsRef.current.teaching
    const owner = live.connected ? live.account?.trim() : ''
    if (owner && next.teachingAccount && owner !== next.teachingAccount) {
      throw new Error('备份所属教务账号与当前登录账号不同，请先切换到对应账号再恢复。')
    }
    return owner
  }
  const importSheet = modal?.type === 'import' && (
    <ImportSheetContent
      current={state}
      checkBackupOwner={checkBackupOwner}
      onImportCourses={courses => {
        const manualCourses = courses.map(markManual)
        setState(prev => ({
          ...(withoutSamples(prev) as AppState),
          courses: manualCourses,
          weekCount: manualCourses.reduce((max, course) => Math.max(max, ...course.weeks), prev.weekCount),
          onboarded: true,
        }))
        setModal(null)
        showToast(`已导入 ${manualCourses.length} 条课程`)
      }}
      onImportGrades={grades => {
        const manualGrades = grades.map(markManual)
        setState(prev => ({ ...(withoutSamples(prev) as AppState), grades: manualGrades, onboarded: true }))
        setModal(null)
        showToast(`已导入 ${manualGrades.length} 条成绩`)
      }}
      onRestoreBackup={next => {
        const connectedAccount = checkBackupOwner(next)
        const owner = next.teachingAccount || connectedAccount || ''
        invalidateTeachingRequests()
        replaceState(prev => {
          const previous = inferPreviousTeachingAccount(prev)
          let vault = mergeAcademicVaults(prev.academicVault, next.academicVault)
          if (previous && owner && previous !== owner) {
            vault = stashManualRecords(vault, previous, prev)
          }
          return { ...next, teachingAccount: owner, academicVault: vault }
        })
        setWeek(currentWeek(next, dateKey()))
        setModal(null)
        showToast('已恢复泥石完整备份')
      }}
    />
  )

  // 首次欢迎全屏登录态
  if (blocked) {
    return (
      <main class="stage">
        <div class="status-bar storage-notice" role="alert">
          <span>其他页面已清空、恢复数据或切换账号。本页已暂停保存，请重新加载。</span>
          <button type="button" class="btn-text" onClick={() => location.reload()}>重新加载</button>
        </div>
      </main>
    )
  }

  // An invitation may open in a fresh WeChat webview. PU has its own account.
  if (!state.onboarded && sub !== 'pocket') {
    return (
      <>
        <WelcomeView
          art={Strata && <Strata.Landscape id="welcome" />}
          onLogin={handleTeachingLogin}
          storageNotice={storageNotice}
          offline={offline}
          onUpdate={swUpdate?.apply}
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
          {importSheet}
        </BottomSheet>
        <ToastPill message={toast.msg} error={toast.err} />
      </>
    )
  }

  const starredWaterDev = waterDevices.find(d => d.id === state.starredWater) || waterDevices[0]
  const washFreeCount = washHome ? washHome.devices.filter(d => isWashDeviceFree(Number(d.workStatus))).length : null

  const Rail = Strata?.CoreRail ?? HorizonRail
  const HomeTab = Strata?.StrataHome ?? HomeView

  return (
    <div class="app-shell">
      <Rail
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
        {storageNotice}
        {offline && (
          <div class="status-bar" style={{ margin: '12px 18px 0' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, color: 'var(--warn)', fontWeight: 500 }}>
              <WifiOff size={15} />已离线，可查看本地课表、成绩和取件码
            </span>
          </div>
        )}
        {swUpdate && (
          <div class="status-bar" style={{ margin: '12px 18px 0' }}>
            <span style={{ fontWeight: 500 }}>有新版本，请先保存正在编辑的内容</span>
            <button type="button" class="btn primary sm" onClick={swUpdate.apply}>
              <RefreshCw size={13} />立即更新
            </button>
          </div>
        )}

        {sub === null && tab === 'home' && (
          <HomeTab
            examChanges={visibleExamChanges}
            state={homeState}
            accounts={accounts}
            announcement={announcements[0] || null}
            waterSummary={{ deviceName: starredWaterDev?.name || '' }}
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
            ui={appearance.ui}
            onChangeInterface={changeInterface}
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
              invalidateTeachingRequests()
              needsBootstrap.current = false
              const fresh = emptyState() as AppState
              replaceState(fresh)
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
          <ExamsPage
            ui={appearance.ui}
            examChanges={visibleExamChanges}
            state={state}
            accounts={accounts}
            onBack={goBack}
            onSyncExams={handleSyncExams}
            onOpenTeachingLogin={() => setModal({ type: 'teachingLogin' })}
          />
        )}

        {sub === 'notices' && (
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
        )}

        {sub === 'classroom' && (
          <ClassroomPage
            state={state}
            accounts={accounts}
            onBack={goBack}
            onOpenTeachingLogin={() => setModal({ type: 'teachingLogin' })}
            onToast={showToast}
          />
        )}

        {sub === 'water' && (
          <WaterPage
            state={state}
            accounts={accounts}
            devices={waterDevices}
            onDevicesChange={setWaterDevices}
            onAccountsChange={setAccounts}
            onToggleStar={id => setState(prev => ({ ...prev, starredWater: prev.starredWater === id ? '' : id }))}
            onOpenScanner={onScan => setScanner({ title: '扫描饮水机二维码', onResult: onScan })}
            onBack={goBack}
            onToast={showToast}
          />
        )}

        {sub === 'wash' && (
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
            ui={appearance.ui}
            onChangeInterface={changeInterface}
            palette={appearance.palette}
            mode={appearance.mode}
            onChangePalette={(palette: PaletteId) => setAppearance(a => ({ ...a, palette }))}
            onChangeMode={(mode: ThemeMode) => setAppearance(a => ({ ...a, mode }))}
            onBack={goBack}
          />
        )}

        {sub === 'accounts' && (
          <AccountsPage
            accounts={accounts}
            onOpenTeachingLogin={() => setModal({ type: 'teachingLogin' })}
            onOpenSub={openSub}
            onLogoutService={handleLogoutService}
            onBack={goBack}
          />
        )}

        {sub === 'feedback' && (
          <FeedbackPage onBack={goBack} onToast={showToast} />
        )}
      </main>

      {/* 移动端悬浮胶囊毛玻璃底部 Tab 栏（二级页平滑收起） */}
      <div class={`dock-wrap ${sub ? 'hidden' : ''}`}>
        <nav class="dock" aria-label="底部导航">
          {Strata && <Strata.Bedding seed="bedrock" />}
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
              const manualBlock = markManual(block)
              setState(prev => {
                const base = withoutSamples(prev) as AppState
                const courses = editIdx !== null && editIdx < base.courses.length
                  ? base.courses.map((c, i) => i === editIdx ? manualBlock : c)
                  : [...base.courses, manualBlock]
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
              const manualGrade = markManual(g)
              setState(prev => {
                const base = withoutSamples(prev) as AppState
                const grades = editIdx !== null && editIdx < base.grades.length
                  ? base.grades.map((x, i) => i === editIdx ? manualGrade : x)
                  : [manualGrade, ...base.grades]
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

        {importSheet}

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
