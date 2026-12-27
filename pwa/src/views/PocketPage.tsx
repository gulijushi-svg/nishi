import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { encode as encodeQr } from 'uqr'
import {
  Bell, Calendar, Check, ChevronDown, ChevronLeft, ChevronRight, Compass, ExternalLink, Eye, EyeOff,
  Loader2, LocateFixed, LogOut, MapPin, MessageSquare, QrCode, RefreshCw,
  ScanLine, Search, ShieldCheck, Star, Users, X,
} from 'lucide-preact'
import { api } from '../api'
import { parsePocketQr } from '../directClients'
import { BottomSheet } from '../components/BottomSheet'
import { Segmented, SubHeader, maskPhone } from '../components/Primitives'
import type { AccountsSummary } from '../types'
import '../styles/pocket.css'

interface PocketActivity {
  id: number; name: string; address: string; startTime: string; endTime: string
  statusName: string; credit: string; puAmount?: string; joinUserCount: string; allowUserCount: string
}
interface PocketDetail {
  id: number; name: string; address: string; startTime: string; endTime: string
  statusName: string; credit: string; puAmount?: string; joinUserCount?: string; allowUserCount?: string
  content: string; actionLabel: string; actionEvent: string; actionEnabled: boolean
  signInAddress: string; creatorName: string
  signRecord?: { signInTime: string; signOutTime: string; statusText: string }
  notices?: { id: number; title: string; content: string; time: string }[]
}
interface PocketTribe {
  id: number; name: string; category: string; memberCount: string; summary: string; joined?: boolean
}
interface PocketTribeDetail {
  id: number; name: string; category: string; memberCount: string; summary: string
  leader: string; joinStatus: number; joinStatusText: string
}
interface PocketMessage {
  id: string; kind: string; title: string; content: string; time: string; activityId: number | null
}
interface PrimaryAction { label: string; event: string; enabled: boolean; hint?: string }

const POCKET_KINDS = ['校园活动', '未开始', '进行中', '已结束', '已完结', '我的收藏', '待签到', '待签退', '待评价']
const PRIMARY_POCKET_KINDS = ['校园活动', '进行中', '待签到', '我的收藏']
const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']
const H5_ENTRIES = [
  ['学分认定', 'https://mobile.pocketuni.net/applyNew/#/'],
  ['活动案例', 'https://mobile.pocketuni.net/activity/#/event'],
  ['青年资讯', 'https://mobile.pocketuni.net/general/#/news/list'],
  ['问卷调查', 'https://mobile.pocketuni.net/applyNew/#/questionnaire'],
]

// directClients.ts '/api/pocket/action' 支持的 event 白名单与别名映射
const SUPPORTED_ACTION_EVENTS: Record<string, string> = {
  join: 'join', joinApply: 'join', applyJoin: 'join', signUp: 'join', signup: 'join',
  cancel: 'cancel', cancelJoin: 'cancel', quit: 'cancel',
  cancel_apply: 'cancelApply', cancelApply: 'cancelApply',
  collect: 'collect', cancelCollect: 'cancelCollect',
  signIn: 'signIn', signin: 'signIn', gpsSignIn: 'signIn', signInGps: 'signIn', sign: 'signIn',
  signOut: 'signOut', signout: 'signOut', gpsSignOut: 'signOut', signOutGps: 'signOut',
  evaluate: 'evaluate', comment: 'evaluate',
}

function normalizeActionEvent(raw: string): string {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  if (SUPPORTED_ACTION_EVENTS[trimmed]) return SUPPORTED_ACTION_EVENTS[trimmed]
  const lower = trimmed.toLowerCase()
  const hit = Object.keys(SUPPORTED_ACTION_EVENTS).find(k => k.toLowerCase() === lower)
  return hit ? SUPPORTED_ACTION_EVENTS[hit] : ''
}

function derivePrimaryAction(d: PocketDetail): PrimaryAction {
  const mapped = normalizeActionEvent(d.actionEvent)
  const hasSignIn = Boolean(d.signRecord?.signInTime)
  const hasSignOut = Boolean(d.signRecord?.signOutTime)

  if (mapped) {
    const enabled = d.actionEnabled !== false
    const defaultLabels: Record<string, string> = {
      join: '报名活动', cancel: '取消报名', cancelApply: '申请取消报名',
      signIn: '去签到', signOut: '去签退', evaluate: '评价活动',
      collect: '收藏活动', cancelCollect: '取消收藏',
    }
    const label = (d.actionLabel || '').trim() || defaultLabels[mapped] || '确定'
    return {
      label,
      event: mapped,
      enabled,
      ...(!enabled && label && label !== defaultLabels[mapped] ? { hint: label } : {}),
    }
  }

  if (d.actionEnabled === false && (d.actionLabel || '').trim()) {
    return { label: (d.actionLabel || '').trim(), event: '', enabled: false }
  }

  const blob = `${d.statusName || ''} ${d.actionLabel || ''} ${d.signRecord?.statusText || ''}`
  if (/评价/.test(blob) && !/未评价/.test(blob)) return { label: '评价活动', event: 'evaluate', enabled: true }
  if (/待评价/.test(blob)) return { label: '评价活动', event: 'evaluate', enabled: true }
  if (/签退/.test(blob) || (hasSignIn && !hasSignOut)) return { label: '去签退', event: 'signOut', enabled: true }
  if (/签到/.test(blob) || (d.signRecord?.statusText && !hasSignIn)) {
    return { label: '去签到', event: 'signIn', enabled: true }
  }
  if (/已报名|审核中|已签到|已签退|已结束|已完结/.test(blob)) {
    return { label: d.actionLabel && d.actionEnabled !== false ? d.actionLabel : '当前不可报名', event: '', enabled: false }
  }
  return { label: (d.actionLabel || '').trim() || '报名活动', event: 'join', enabled: d.actionEnabled !== false }
}

function PocketQrSvg({ value, size = 224 }: { value: string; size?: number }) {
  const matrix = useMemo(() => {
    try { return encodeQr(value, { ecc: 'M', border: 2 }).data } catch { return null }
  }, [value])
  if (!matrix?.length) return null
  const n = matrix.length
  const d: string[] = []
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (matrix[y][x]) d.push(`M${x},${y}h1v1h-1z`)
    }
  }
  return (
    <svg width={size} height={size} viewBox={`0 0 ${n} ${n}`} shape-rendering="crispEdges" role="img" aria-label="PU 口袋身份二维码" style={{ display: 'block', borderRadius: 8 }}>
      <rect width={n} height={n} fill="#ffffff" />
      <path d={d.join('')} fill="#111827" />
    </svg>
  )
}

export function PocketPage({
  accounts,
  onAccountsChange,
  onOpenScanner,
  onBack,
  onToast,
}: {
  accounts: AccountsSummary
  onAccountsChange: (acc: AccountsSummary) => void
  onOpenScanner: (onScan: (code: string) => void) => void
  onBack: () => void
  onToast: (msg: string, err?: boolean) => void
}) {
  const connected = accounts.pocket?.connected === true
  const [section, setSection] = useState<'activities' | 'calendar' | 'tribes' | 'messages'>('activities')

  // 登录态
  const [acct, setAcct] = useState(accounts.teaching?.account || '')
  const [pwd, setPwd] = useState('')
  const [showPwd, setShowPwd] = useState(false)
  const [challenge, setChallenge] = useState<{ phone: string } | null>(null)
  const [smsCode, setSmsCode] = useState('')
  const [busy, setBusy] = useState(false)

  // 统计与档案
  const [profile, setProfile] = useState({ uid: '', realname: accounts.pocket?.realname || '', userName: accounts.pocket?.userName || '' })
  const [stats, setStats] = useState({ credit: '--', integrity: '--', beans: '--', signInTodo: 0, signOutTodo: 0, evaluateTodo: 0 })

  // 活动
  const [kind, setKind] = useState('校园活动')
  const [moreFilters, setMoreFilters] = useState(false)
  const [query, setQuery] = useState('')
  const [activities, setActivities] = useState<PocketActivity[]>([])
  const [detail, setDetail] = useState<PocketDetail | null>(null)
  const [gpsAddr, setGpsAddr] = useState('')
  const [evalStar, setEvalStar] = useState(5)
  const [evalText, setEvalText] = useState('')
  const [chosenAction, setChosenAction] = useState<string | null>(null)

  // 活动日历
  const now = useMemo(() => new Date(), [])
  const [calYear, setCalYear] = useState(now.getFullYear())
  const [calMonth, setCalMonth] = useState(now.getMonth() + 1)
  const [calDay, setCalDay] = useState(now.getDate())
  const [calItems, setCalItems] = useState<PocketActivity[]>([])
  const [calLoading, setCalLoading] = useState(false)

  // 部落
  const [tribeQuery, setTribeQuery] = useState('')
  const [tribes, setTribes] = useState<PocketTribe[]>([])
  const [tribeLoading, setTribeLoading] = useState(false)
  const [tribeDetail, setTribeDetail] = useState<PocketTribeDetail | null>(null)

  // 消息
  const [messages, setMessages] = useState<PocketMessage[]>([])
  const [msgLoading, setMsgLoading] = useState(false)

  // 我的 PU 身份码弹层 & 工作人员扫码签到
  const [qrOpen, setQrOpen] = useState(false)
  const [qrTick, setQrTick] = useState(() => Math.floor(Date.now() / 1000))
  const [staffScan, setStaffScan] = useState<{ uid: string; name: string; list: PocketActivity[] } | null>(null)

  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const handleSessionExpired = useCallback(() => {
    if (!mountedRef.current) return
    setDetail(null)
    setActivities([])
    setCalItems([])
    setTribes([])
    setTribeDetail(null)
    setMessages([])
    setStaffScan(null)
    setQrOpen(false)
    setPwd('')
    setSmsCode('')
    setChallenge(null)
    setProfile(prev => ({ ...prev, uid: '' }))
    onAccountsChange({ ...accounts, pocket: { connected: false } })
  }, [accounts, onAccountsChange])

  const handlePocketError = useCallback((err: unknown, fallback: string) => {
    const status = (err as { status?: number } | null)?.status
    const msg = err instanceof Error ? err.message : ''
    if (status === 401 || /已过期|请先登录|登录已失效/.test(msg)) {
      handleSessionExpired()
      onToast(msg || 'PU 口袋登录已失效，请重新登录', true)
      return true
    }
    onToast(msg || fallback, true)
    return false
  }, [handleSessionExpired, onToast])

  useEffect(() => {
    if (!qrOpen) return
    setQrTick(Math.floor(Date.now() / 1000))
    const t = window.setInterval(() => setQrTick(Math.floor(Date.now() / 1000)), 15_000)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setQrOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => {
      window.clearInterval(t)
      window.removeEventListener('keydown', onKey)
    }
  }, [qrOpen])

  const loadOverview = async (k = kind, q = query) => {
    setBusy(true)
    try {
      const res = await api<{
        profile?: typeof profile
        stats: typeof stats
        activities: PocketActivity[]
      }>('/api/pocket/overview', { kind: k, title: q.trim(), page: 1 })
      if (!mountedRef.current) return
      if (res.profile) setProfile(res.profile)
      if (res.stats) setStats(res.stats)
      setActivities(res.activities || [])
    } catch (err) {
      if (!mountedRef.current) return
      handlePocketError(err, '读取活动失败')
    } finally { if (mountedRef.current) setBusy(false) }
  }

  const loadCalendar = async (y = calYear, m = calMonth) => {
    setCalLoading(true)
    try {
      const res = await api<{ activities: PocketActivity[] }>('/api/pocket/calendar', { year: y, month: m })
      if (mountedRef.current) setCalItems(res.activities || [])
    } catch (err) {
      if (mountedRef.current) handlePocketError(err, '加载活动日历失败')
    } finally { if (mountedRef.current) setCalLoading(false) }
  }

  const loadTribes = async (q = tribeQuery) => {
    setTribeLoading(true)
    try {
      const res = await api<{ tribes: PocketTribe[] }>('/api/pocket/tribes', { title: q.trim(), page: 1 })
      if (mountedRef.current) setTribes(res.tribes || [])
    } catch (err) {
      if (mountedRef.current) handlePocketError(err, '读取部落失败')
    } finally { if (mountedRef.current) setTribeLoading(false) }
  }

  const loadMessages = async () => {
    setMsgLoading(true)
    try {
      const res = await api<{ messages: PocketMessage[] }>('/api/pocket/messages', { page: 1 })
      if (mountedRef.current) setMessages(res.messages || [])
    } catch (err) {
      if (mountedRef.current) handlePocketError(err, '读取消息失败')
    } finally { if (mountedRef.current) setMsgLoading(false) }
  }

  useEffect(() => {
    if (!connected) return
    if (section === 'activities') loadOverview()
    else if (section === 'calendar') loadCalendar()
    else if (section === 'tribes' && !tribes.length) loadTribes()
    else if (section === 'messages' && !messages.length) loadMessages()
  }, [connected, section, kind])

  useEffect(() => {
    if (connected && section === 'calendar') loadCalendar(calYear, calMonth)
  }, [calYear, calMonth])

  const login = async (e: Event) => {
    e.preventDefault()
    if (!acct.trim() || !pwd) return onToast('请输入 PU 口袋学号/手机号与密码', true)
    setBusy(true)
    try {
      const res = await api<{ needsSms?: boolean; challenge?: { phone: string }; accounts?: AccountsSummary }>('/api/pocket/login', {
        account: acct.trim(), password: pwd,
      })
      if (!mountedRef.current) return
      if (res.needsSms && res.challenge) {
        setChallenge(res.challenge)
        onToast('需要短信二次验证')
      } else if (res.accounts) {
        onAccountsChange({ ...res.accounts, pocket: res.accounts.pocket?.connected ? res.accounts.pocket : { connected: true } })
        setPwd('')
        onToast('PU 口袋登录成功')
      }
    } catch (err) {
      if (mountedRef.current) handlePocketError(err, '登录失败')
    } finally { if (mountedRef.current) setBusy(false) }
  }

  const sendSms = async () => {
    setBusy(true)
    try {
      await api('/api/pocket/sms-send', { phone: challenge?.phone })
      if (mountedRef.current) onToast('验证短信已发送')
    } catch (err) {
      if (mountedRef.current) handlePocketError(err, '发送失败')
    } finally { if (mountedRef.current) setBusy(false) }
  }

  const verifySms = async (e: Event) => {
    e.preventDefault()
    if (!smsCode.trim()) return onToast('请输入短信验证码', true)
    setBusy(true)
    try {
      const res = await api<{ accounts: AccountsSummary }>('/api/pocket/sms-login', { code: smsCode.trim() })
      if (!mountedRef.current) return
      setChallenge(null)
      setSmsCode('')
      setPwd('')
      onAccountsChange({ ...res.accounts, pocket: res.accounts.pocket?.connected ? res.accounts.pocket : { connected: true } })
      onToast('PU 口袋验证通过')
    } catch (err) {
      if (mountedRef.current) handlePocketError(err, '验证失败')
    } finally { if (mountedRef.current) setBusy(false) }
  }

  const logout = async () => {
    try {
      await api('/api/pocket/logout', {})
    } catch { /* 即使上游登出失败，本地也清理会话 */ }
    if (!mountedRef.current) return
    onAccountsChange({ ...accounts, pocket: { connected: false } })
    setActivities([])
    setTribes([])
    setMessages([])
    setCalItems([])
    setDetail(null)
    setProfile(prev => ({ ...prev, uid: '' }))
    onToast('已退出 PU 口袋')
  }

  const openDetail = async (id: number) => {
    setBusy(true)
    setChosenAction(null)
    setEvalStar(5)
    setEvalText('')
    try {
      const res = await api<{ detail: PocketDetail }>('/api/pocket/activity', { id })
      if (!mountedRef.current) return
      setDetail(res.detail)
      setGpsAddr(res.detail.signInAddress || res.detail.address || '郑州师范学院东校区')
    } catch (err) {
      if (mountedRef.current) handlePocketError(err, '读取活动详情失败')
    } finally { if (mountedRef.current) setBusy(false) }
  }

  const locateCampus = () => {
    if (!navigator.geolocation) return onToast('当前浏览器不支持定位，请手动填写签到地点', true)
    navigator.geolocation.getCurrentPosition(
      pos => {
        setGpsAddr(`郑州师范学院 (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`)
        onToast('已获取当前定位坐标')
      },
      () => onToast('定位权限未开启，已保留默认校区地点', true),
      { timeout: 6000 },
    )
  }

  const doAction = async (event: string, extraInput?: string) => {
    if (!detail || !event) return
    setBusy(true)
    try {
      const res = await api<{ message: string }>('/api/pocket/action', {
        id: detail.id,
        event,
        input: event === 'evaluate' ? evalText.trim() : (extraInput ?? gpsAddr),
        star: evalStar,
      })
      if (!mountedRef.current) return
      onToast(res.message || '操作成功')
      setChosenAction(null)
      setEvalText('')
      await openDetail(detail.id)
      loadOverview()
    } catch (err) {
      if (mountedRef.current) handlePocketError(err, '操作失败')
    } finally { if (mountedRef.current) setBusy(false) }
  }

  const handleScanQr = async (raw: string) => {
    const parsed = parsePocketQr(raw)
    if ((parsed.kind === 'activity' || parsed.kind === 'event') && parsed.activityId) {
      openDetail(parsed.activityId)
      return
    }
    if (parsed.kind === 'user' && parsed.uid) {
      setBusy(true)
      try {
        const res = await api<{ activities: PocketActivity[] }>('/api/pocket/can-sign', {})
        if (!mountedRef.current) return
        if (!res.activities?.length) {
          onToast(`已识别 ${parsed.name || parsed.uid}，当前账号无可扫码签到的管理活动`, true)
        } else {
          setStaffScan({ uid: parsed.uid, name: parsed.name || `同学 ${parsed.uid}`, list: res.activities })
        }
      } catch (err) {
        if (mountedRef.current) handlePocketError(err, '获取可签到活动失败')
      } finally { if (mountedRef.current) setBusy(false) }
      return
    }
    onToast('未识别到 PU 口袋活动码或身份码', true)
  }

  const submitStaffSign = async (activityId: number, signOut: boolean) => {
    if (!staffScan) return
    setBusy(true)
    try {
      const res = await api<{ message: string }>('/api/pocket/action', {
        id: activityId,
        event: signOut ? 'scanSignOut' : 'scanSignIn',
        mid: staffScan.uid,
      })
      if (!mountedRef.current) return
      onToast(res.message || (signOut ? '扫码签退成功' : '扫码签到成功'))
      setStaffScan(null)
    } catch (err) {
      if (mountedRef.current) handlePocketError(err, '扫码签到失败')
    } finally { if (mountedRef.current) setBusy(false) }
  }

  const openTribe = async (id: number) => {
    setBusy(true)
    try {
      const res = await api<{ tribe: PocketTribeDetail }>('/api/pocket/tribe-detail', { id })
      if (mountedRef.current) setTribeDetail(res.tribe)
    } catch (err) {
      if (mountedRef.current) handlePocketError(err, '读取部落详情失败')
    } finally { if (mountedRef.current) setBusy(false) }
  }

  const doTribeAction = async (event: 'join' | 'cancel' | 'exit') => {
    if (!tribeDetail) return
    setBusy(true)
    try {
      const res = await api<{ message: string }>('/api/pocket/tribe-action', { id: tribeDetail.id, event })
      if (!mountedRef.current) return
      onToast(res.message)
      await openTribe(tribeDetail.id)
      loadTribes()
    } catch (err) {
      if (mountedRef.current) handlePocketError(err, '操作失败')
    } finally { if (mountedRef.current) setBusy(false) }
  }

  // 月历计算
  const calGrid = useMemo(() => {
    const first = new Date(calYear, calMonth - 1, 1)
    const offset = (first.getDay() + 6) % 7
    const daysInMonth = new Date(calYear, calMonth, 0).getDate()
    const cells: (number | null)[] = Array(offset).fill(null)
    for (let d = 1; d <= daysInMonth; d++) cells.push(d)
    return cells
  }, [calYear, calMonth])

  const markedDays = useMemo(() => {
    const prefix = `${calYear}-${String(calMonth).padStart(2, '0')}-`
    const set = new Set<number>()
    for (const a of calItems) {
      if (a.startTime.startsWith(prefix)) {
        const d = Number(a.startTime.slice(8, 10))
        if (d >= 1 && d <= 31) set.add(d)
      }
    }
    return set
  }, [calItems, calYear, calMonth])

  const dayKeyStr = `${calYear}-${String(calMonth).padStart(2, '0')}-${String(calDay).padStart(2, '0')}`
  const dayActivities = useMemo(() => calItems.filter(a => a.startTime.startsWith(dayKeyStr)), [calItems, dayKeyStr])

  const shiftMonth = (delta: number) => {
    let m = calMonth + delta
    let y = calYear
    if (m < 1) { m = 12; y -= 1 }
    else if (m > 12) { m = 1; y += 1 }
    setCalYear(y)
    setCalMonth(m)
    setCalDay(1)
  }

  const myQrContent = profile.uid
    ? `xyhui://user/${profile.uid}/${qrTick}/${encodeURIComponent(profile.realname || profile.userName || '')}`
    : ''

  const totalTodos = stats.signInTodo + stats.signOutTodo + stats.evaluateTodo

  // 详情页智能单主按钮 + 次级操作
  const primary = detail ? derivePrimaryAction(detail) : null
  const activeEvent = chosenAction || (primary?.event ?? '')
  const activeLabel = chosenAction === 'signIn' ? '定位签到'
    : chosenAction === 'signOut' ? '定位签退'
      : chosenAction === 'evaluate' ? '提交活动评价'
        : (primary?.label || '确定')
  const activeEnabled = chosenAction ? true : (primary?.enabled ?? false)
  const showGps = activeEvent === 'signIn' || activeEvent === 'signOut'
  const showEval = activeEvent === 'evaluate'

  const secondaryActions: { key: string; label: string; onClick: () => void }[] = []
  if (detail && primary) {
    if (primary.event !== 'cancel' && (primary.event === 'join' || /已报名|审核中|待签到/.test(detail.statusName || ''))) {
      secondaryActions.push({ key: 'cancel', label: '取消报名', onClick: () => void doAction('cancel') })
    }
    if (activeEvent !== 'signIn' && (chosenAction === 'signIn' || (!detail.signRecord?.signInTime && /已报名|签到/.test(`${detail.statusName || ''} ${detail.signRecord?.statusText || ''}`)))) {
      secondaryActions.push({
        key: 'signIn', label: '定位签到',
        onClick: () => setChosenAction('signIn'),
      })
    }
    if (activeEvent !== 'signOut' && !detail.signRecord?.signOutTime && (detail.signRecord?.signInTime || /待签退/.test(detail.statusName || ''))) {
      secondaryActions.push({
        key: 'signOut', label: '定位签退',
        onClick: () => setChosenAction('signOut'),
      })
    }
    if (activeEvent !== 'evaluate' || chosenAction === 'evaluate') {
      secondaryActions.push({
        key: 'evaluate', label: activeEvent === 'evaluate' && chosenAction ? '取消评价' : '评价',
        onClick: () => setChosenAction(activeEvent === 'evaluate' ? null : 'evaluate'),
      })
    }
    secondaryActions.push({
      key: 'collect', label: '收藏活动',
      onClick: () => void doAction('collect'),
    })
  }

  const visiblePrimaryKinds = moreFilters || !PRIMARY_POCKET_KINDS.includes(kind)
    ? POCKET_KINDS
    : PRIMARY_POCKET_KINDS

  return (
    <div class="sub-view pocket-page">
      <SubHeader
        title="PU 口袋"
        onBack={onBack}
        right={connected && (
          <div class="pocket-top-acts">
            <button type="button" class="icon-circle" onClick={() => setQrOpen(true)} aria-label="我的 PU 身份码" title="我的 PU 身份码">
              <QrCode size={17} />
            </button>
            <button type="button" class="icon-circle" onClick={() => onOpenScanner(handleScanQr)} aria-label="扫一扫" title="扫活动码 / 签到码">
              <ScanLine size={17} />
            </button>
            <button type="button" class="icon-circle" onClick={() => void logout()} aria-label="退出 PU 口袋" title="退出登录">
              <LogOut size={16} />
            </button>
          </div>
        )}
      />

      <div class="sub-pad pocket-sheet">
        {connected && (
          <section class="pocket-summary-card">
            <div class="pocket-kpis">
              <div class="kpi-cell lead"><span>二课学分</span><strong>{stats.credit}</strong></div>
              <div class="kpi-cell"><span>诚信值</span><strong>{stats.integrity}</strong></div>
              <div class="kpi-cell"><span>PU 豆</span><strong>{stats.beans}</strong></div>
            </div>
            <div class="pocket-todo-chips">
              <button type="button" class={stats.signInTodo ? 'hot' : ''} onClick={() => { setSection('activities'); setKind('待签到') }}>
                待签到 <em>{stats.signInTodo}</em>
              </button>
              <button type="button" class={stats.signOutTodo ? 'hot' : ''} onClick={() => { setSection('activities'); setKind('待签退') }}>
                待签退 <em>{stats.signOutTodo}</em>
              </button>
              <button type="button" class={stats.evaluateTodo ? 'hot' : ''} onClick={() => { setSection('activities'); setKind('待评价') }}>
                待评价 <em>{stats.evaluateTodo}</em>
              </button>
            </div>
          </section>
        )}
        {!connected ? (
          challenge ? (
            <form class="pocket-login-card" onSubmit={verifySms} noValidate>
              <div class="pocket-login-hero">
                <span class="pocket-login-icon"><ShieldCheck size={24} /></span>
                <div><strong>手机短信二次验证</strong><p>向 {maskPhone(challenge.phone)} 发送验证码完成安全确认</p></div>
              </div>
              <div class="field">
                <label for="pocket-sms-code">短信验证码</label>
                <div class="captcha-row">
                  <input id="pocket-sms-code" inputMode="numeric" autoComplete="one-time-code" value={smsCode} onInput={e => setSmsCode((e.target as HTMLInputElement).value)} placeholder="输入验证码" />
                  <button type="button" class="btn soft" style={{ height: 46 }} onClick={() => void sendSms()} disabled={busy}>发送</button>
                </div>
              </div>
              <button type="submit" class="btn primary full" disabled={busy}>
                {busy ? <><Loader2 size={17} class="spin" />正在验证…</> : '完成验证登录'}
              </button>
            </form>
          ) : (
            <form class="pocket-login-card" onSubmit={login} noValidate>
              <div class="pocket-login-hero">
                <span class="pocket-login-icon"><Compass size={25} /></span>
                <div><strong>登录 PU 口袋</strong><p>浏览器直连官方接口，会话仅保存在本机</p></div>
              </div>
              <div class="field">
                <label for="pocket-account">学号 / 手机号</label>
                <input id="pocket-account" value={acct} onInput={e => setAcct((e.target as HTMLInputElement).value)} placeholder="PU 口袋学号或手机号" autoComplete="username" />
              </div>
              <div class="field">
                <label for="pocket-pwd">密码</label>
                <div class="pwd-field">
                  <input id="pocket-pwd" type={showPwd ? 'text' : 'password'} value={pwd} onInput={e => setPwd((e.target as HTMLInputElement).value)} placeholder="请输入密码" autoComplete="current-password" />
                  <button type="button" class="icon-circle" onClick={() => setShowPwd(v => !v)} aria-label={showPwd ? '隐藏密码' : '显示密码'}>
                    {showPwd ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
              <button type="submit" class="btn primary full" disabled={busy}>
                {busy ? <><Loader2 size={17} class="spin" />正在登录…</> : '登录 PU 口袋'}
              </button>
            </form>
          )
        ) : (
          <>
            <Segmented
              value={section}
              onChange={setSection}
              options={[
                { value: 'activities', label: '活动', count: totalTodos || undefined },
                { value: 'calendar', label: '日历' },
                { value: 'tribes', label: '部落' },
                { value: 'messages', label: '消息' },
              ]}
            />

            {/* ==================== 1. 活动 ==================== */}
            {section === 'activities' && (
              <>
                <form class="search-bar" onSubmit={e => { e.preventDefault(); setKind('校园活动'); void loadOverview('校园活动', query) }}>
                  <Search size={16} color="var(--ink-muted)" />
                  <input
                    type="search"
                    placeholder="搜索郑州师范二课活动名称，回车查询…"
                    value={query}
                    onInput={e => setQuery((e.target as HTMLInputElement).value)}
                  />
                </form>

                <div class="pocket-filter-rail" aria-label="活动筛选">
                  {visiblePrimaryKinds.map(k => (
                    <button
                      key={k}
                      type="button"
                      class={`pocket-pill ${kind === k ? 'on' : ''}`}
                      aria-pressed={kind === k}
                      onClick={() => setKind(k)}
                    >
                      {k === '校园活动' ? '全部' : k}
                    </button>
                  ))}
                  <button
                    type="button"
                    class="pocket-pill pocket-pill-more"
                    aria-expanded={moreFilters}
                    onClick={() => setMoreFilters(v => !v)}
                  >
                    {moreFilters ? '收起' : '更多筛选'} <ChevronDown size={13} style={{ transform: moreFilters ? 'rotate(180deg)' : undefined }} />
                  </button>
                </div>

                {busy && !activities.length ? (
                  <div class="pocket-skel-stack">
                    <div class="skel" style={{ height: 92 }} />
                    <div class="skel" style={{ height: 92 }} />
                  </div>
                ) : activities.length ? (
                  <div class="pocket-list">
                    {activities.map(a => (
                      <button key={a.id} type="button" class="pocket-act-item" onClick={() => void openDetail(a.id)}>
                        <div class="pac-head">
                          <strong>{a.name}</strong>
                          {a.credit && <span class="pill-badge ok">{a.credit} 学分</span>}
                        </div>
                        <div class="pac-meta">
                          <span>{a.startTime}{a.endTime ? ` – ${a.endTime}` : ''}</span>
                          <span>{[a.address, a.statusName, a.allowUserCount ? `已报 ${a.joinUserCount}/${a.allowUserCount}` : ''].filter(Boolean).join(' · ')}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div class="pocket-empty"><Compass size={26} /><span>「{kind}」暂无活动</span></div>
                )}
              </>
            )}

            {/* ==================== 2. 活动日历 ==================== */}
            {section === 'calendar' && (
              <div class="pocket-cal-wrap">
                <div class="pocket-cal-head">
                  <button type="button" class="icon-circle" onClick={() => shiftMonth(-1)} aria-label="上个月"><ChevronLeft size={18} /></button>
                  <strong>{calYear} 年 {calMonth} 月</strong>
                  <button type="button" class="icon-circle" onClick={() => shiftMonth(1)} aria-label="下个月"><ChevronRight size={18} /></button>
                </div>
                <div class="pocket-cal-wk">
                  {WEEKDAYS.map(w => <span key={w}>{w}</span>)}
                </div>
                <div class="pocket-cal-grid">
                  {calGrid.map((d, i) => d === null ? <span key={`e-${i}`} /> : (
                    <button
                      key={d}
                      type="button"
                      class={`pocket-cal-cell ${d === calDay ? 'sel' : ''} ${markedDays.has(d) ? 'has' : ''}`}
                      onClick={() => setCalDay(d)}
                    >
                      <span>{d}</span>
                      {markedDays.has(d) && <i />}
                    </button>
                  ))}
                </div>

                <div class="section-label">
                  <span>{calMonth}月{calDay}日活动</span>
                  <small>{calLoading ? '加载中…' : `${dayActivities.length} 场`}</small>
                </div>
                {dayActivities.length ? (
                  <div class="pocket-list">
                    {dayActivities.map(a => (
                      <button key={a.id} type="button" class="pocket-act-item" onClick={() => void openDetail(a.id)}>
                        <div class="pac-head">
                          <strong>{a.name}</strong>
                          {a.credit && <span class="pill-badge ok">{a.credit} 学分</span>}
                        </div>
                        <div class="pac-meta">
                          <span>{a.startTime}</span>
                          <span>{[a.address, a.statusName].filter(Boolean).join(' · ')}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div class="pocket-empty"><Calendar size={24} /><span>当天暂无二课活动，点选带圆点日期查看</span></div>
                )}
              </div>
            )}

            {/* ==================== 3. 二课部落 ==================== */}
            {section === 'tribes' && (
              <>
                <form class="search-bar" onSubmit={e => { e.preventDefault(); void loadTribes(tribeQuery) }}>
                  <Search size={16} color="var(--ink-muted)" />
                  <input
                    type="search"
                    placeholder="搜索郑州师范社团 / 二课部落…"
                    value={tribeQuery}
                    onInput={e => setTribeQuery((e.target as HTMLInputElement).value)}
                  />
                </form>
                {tribeLoading && !tribes.length ? (
                  <div class="skel" style={{ height: 96 }} />
                ) : tribes.length ? (
                  <div class="pocket-list">
                    {tribes.map(t => (
                      <button key={t.id} type="button" class="pocket-act-item" onClick={() => void openTribe(t.id)}>
                        <div class="pac-head">
                          <strong>{t.name}</strong>
                          {t.joined ? <span class="pill-badge ok">已加入</span> : t.category ? <span class="pill-badge">{t.category}</span> : null}
                        </div>
                        <div class="pac-meta">
                          <span>{t.memberCount ? `${t.memberCount} 名成员` : '校园部落'}</span>
                          {t.summary && <span class="pac-clamp">{t.summary}</span>}
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div class="pocket-empty"><Users size={26} /><span>暂无部落数据，可输入关键词搜索</span></div>
                )}
              </>
            )}

            {/* ==================== 4. 消息与官方 H5 ==================== */}
            {section === 'messages' && (
              <>
                <div class="pocket-msg-bar">
                  <span>系统提醒与校园通知</span>
                  <button type="button" class="btn-text" onClick={() => void loadMessages()} disabled={msgLoading}>
                    <RefreshCw size={13} class={msgLoading ? 'spin' : ''} />刷新
                  </button>
                </div>
                {msgLoading && !messages.length ? (
                  <div class="skel" style={{ height: 86 }} />
                ) : messages.length ? (
                  <div class="pocket-list">
                    {messages.map(m => (
                      <div key={m.id} class="pocket-msg-card">
                        <div class="pac-head">
                          <span class={`pill-badge ${m.kind === '系统' ? 'accent' : ''}`}>{m.kind}</span>
                          <small class="pocket-msg-time">{m.time}</small>
                        </div>
                        <strong class="pocket-msg-title">{m.title}</strong>
                        {m.content && <p class="pocket-msg-body">{m.content}</p>}
                        {m.activityId && (
                          <button type="button" class="btn-text pocket-msg-link" onClick={() => void openDetail(m.activityId!)}>
                            查看关联活动 <ChevronRight size={13} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div class="pocket-empty"><MessageSquare size={24} /><span>暂无新消息</span></div>
                )}

                <div class="section-label"><span>官方二课扩展页面</span></div>
                <div class="pocket-h5-grid">
                  {H5_ENTRIES.map(([name, href]) => (
                    <a key={name} href={href} target="_blank" rel="noopener noreferrer" class="pocket-h5-chip">
                      <span>{name}</span><ExternalLink size={12} />
                    </a>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>

      {/* 活动详情与智能单主按钮弹层 */}
      <BottomSheet open={Boolean(detail)} title={detail?.name || '活动详情'} onClose={() => { setDetail(null); setChosenAction(null) }}>
        {detail && primary && (
          <div class="pocket-detail-sheet">
            <div class="pds-badges">
              {detail.credit && <span class="pill-badge ok">{detail.credit} 学分</span>}
              {detail.puAmount && Number(detail.puAmount) > 0 && <span class="pill-badge">{detail.puAmount} PU豆</span>}
              {detail.statusName && <span class="pill-badge accent">{detail.statusName}</span>}
              {detail.creatorName && <span class="pill-badge">{detail.creatorName}</span>}
            </div>
            <div class="pds-meta">
              <div>时间：{detail.startTime} – {detail.endTime}</div>
              <div>地点：{detail.address || '见活动通知'}</div>
              {detail.allowUserCount && <div>名额：已报 {detail.joinUserCount || 0} / {detail.allowUserCount}</div>}
            </div>

            {(detail.signRecord?.signInTime || detail.signRecord?.signOutTime || detail.signRecord?.statusText) && (
              <div class="pds-sign-box">
                <strong><Check size={14} />签到记录</strong>
                <div>
                  {detail.signRecord.signInTime && <span>签到：{detail.signRecord.signInTime}</span>}
                  {detail.signRecord.signOutTime && <span>签退：{detail.signRecord.signOutTime}</span>}
                  {detail.signRecord.statusText && <span>{detail.signRecord.statusText}</span>}
                </div>
              </div>
            )}

            {detail.content && (
              <p class="pds-desc">{detail.content.slice(0, 420)}</p>
            )}

            {detail.notices && detail.notices.length > 0 && (
              <div class="pds-notices">
                <span class="pds-sub-label"><Bell size={12} />活动公告（{detail.notices.length}）</span>
                {detail.notices.slice(0, 3).map(n => (
                  <div key={n.id} class="pds-notice-item">
                    <strong>{n.title}</strong>
                    {n.content && <p>{n.content}</p>}
                  </div>
                ))}
              </div>
            )}

            {showGps && (
              <div class="field pds-gps-field">
                <label for="pocket-gps">签到 / 签退地点</label>
                <div class="captcha-row">
                  <input id="pocket-gps" value={gpsAddr} onInput={e => setGpsAddr((e.target as HTMLInputElement).value)} placeholder="如：郑州师范学院东校区" />
                  <button type="button" class="btn soft" style={{ height: 46 }} onClick={locateCampus} title="获取当前位置">
                    <LocateFixed size={15} />定位
                  </button>
                </div>
              </div>
            )}

            {primary.hint && !primary.enabled && <p class="pds-state-hint">{primary.hint}</p>}

            {showEval && (
              <div class="pds-eval-box">
                <div class="pds-stars">
                  {[1, 2, 3, 4, 5].map(n => (
                    <button key={n} type="button" class={n <= evalStar ? 'on' : ''} onClick={() => setEvalStar(n)} aria-label={`${n} 星`}>
                      <Star size={20} fill={n <= evalStar ? 'currentColor' : 'none'} />
                    </button>
                  ))}
                  <span>{evalStar} 星</span>
                </div>
                <textarea
                  aria-label="活动评价内容"
                  rows={2}
                  value={evalText}
                  onInput={e => setEvalText((e.target as HTMLTextAreaElement).value)}
                  placeholder="写一句活动感受或收获（选填）…"
                />
              </div>
            )}

            {secondaryActions.length > 0 && (
              <div class="pds-secondary-row">
                {secondaryActions.map(item => (
                  <button key={item.key} type="button" class={item.key === 'evaluate' || item.key === 'collect' ? 'btn-text' : 'btn soft sm'} disabled={busy} onClick={item.onClick}>
                    {item.key === 'evaluate' && <Star size={13} />}
                    {item.label}
                  </button>
                ))}
              </div>
            )}

            <div class="pds-primary-row">
              <button
                type="button"
                class="btn primary full"
                disabled={busy || !activeEnabled || !activeEvent}
                onClick={() => void doAction(activeEvent)}
              >
                {busy ? <Loader2 size={17} class="spin" /> : null}
                {activeLabel}
              </button>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* 部落详情弹层 */}
      <BottomSheet open={Boolean(tribeDetail)} title={tribeDetail?.name || '部落详情'} onClose={() => setTribeDetail(null)}>
        {tribeDetail && (
          <div class="pocket-tribe-sheet">
            <div class="pds-badges">
              {tribeDetail.category && <span class="pill-badge">{tribeDetail.category}</span>}
              <span class="pill-badge accent">{tribeDetail.joinStatusText}</span>
              {tribeDetail.memberCount && <span class="pill-badge">{tribeDetail.memberCount} 成员</span>}
            </div>
            {tribeDetail.leader && <div class="pocket-tribe-leader">负责人：{tribeDetail.leader}</div>}
            <p class="pds-desc">{tribeDetail.summary || '暂无部落简介'}</p>
            {tribeDetail.joinStatus !== 1 ? (
              <button type="button" class="btn primary full" disabled={busy} onClick={() => void doTribeAction('join')}>申请加入</button>
            ) : (
              <button type="button" class="btn danger full" disabled={busy} onClick={() => void doTribeAction('exit')}>退出部落</button>
            )}
            <div class="pds-secondary-row">
              <button type="button" class="btn-text" disabled={busy} onClick={() => void doTribeAction('cancel')}>取消加入申请</button>
              {tribeDetail.joinStatus !== 1 && <button type="button" class="btn-text danger" disabled={busy} onClick={() => void doTribeAction('exit')}>退出部落</button>}
            </div>
          </div>
        )}
      </BottomSheet>

      {/* 工作人员扫码签到选活动弹层 */}
      <BottomSheet open={Boolean(staffScan)} title={`为 ${staffScan?.name || ''} 扫码签到`} onClose={() => setStaffScan(null)}>
        {staffScan && (
          <div class="pocket-staff-list">
            {staffScan.list.map(a => (
              <div key={a.id} class="pocket-staff-item">
                <strong>{a.name}</strong>
                <div class="pocket-staff-acts">
                  <button type="button" class="btn soft sm" disabled={busy} onClick={() => void submitStaffSign(a.id, false)}>确认签到</button>
                  <button type="button" class="btn soft sm" disabled={busy} onClick={() => void submitStaffSign(a.id, true)}>确认签退</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </BottomSheet>

      {/* 我的 PU 动态身份码亮屏弹窗（扫码表面白底黑码 + 15 秒刷新进度条） */}
      {qrOpen && (
        <div class="bright-pass-overlay pocket-bright-overlay" role="dialog" aria-modal="true" aria-label="我的 PU 身份二维码" onClick={() => setQrOpen(false)}>
          <div class="bright-pass-card" onClick={e => e.stopPropagation()}>
            <div class="bright-pass-top">
              <div>
                <strong>{profile.realname || accounts.pocket?.realname || '我的 PU 身份码'}</strong>
                <span>郑州师范学院 · 每 15 秒自动刷新时间戳</span>
              </div>
              <button type="button" class="bright-pass-close" onClick={() => setQrOpen(false)} aria-label="关闭">
                <X size={20} />
              </button>
            </div>
            <div class="bright-pass-code">
              {myQrContent ? <PocketQrSvg value={myQrContent} size={236} /> : <span class="pocket-qr-wait">正在同步用户信息…</span>}
            </div>
            <div class="pocket-qr-progress" aria-hidden="true">
              <div key={qrTick} class="pocket-qr-progress-bar" />
            </div>
            <p class="bright-pass-tip">15 秒内有效 · 向工作人员出示即可完成扫码签到 / 签退</p>
          </div>
        </div>
      )}
    </div>
  )
}
