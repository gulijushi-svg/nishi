import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { encode as encodeQr } from 'uqr'
import {
  Barcode, Check, ChevronLeft, ClipboardPaste, Copy, ExternalLink, KeyRound,
  Loader2, LogOut, MapPin, Maximize2, Package, Plus, QrCode, RefreshCw,
  Search, ShieldCheck, ShoppingBag, Sparkles, Store, Trash2, Truck, UserCheck, X,
} from 'lucide-preact'
import { api, isAccountSummary } from '../api'
import {
  buildSfIdentityCode, encodeCode128Modules, extractSfStaticSeg, extractWaybill,
  parsePickupSms, parsePickupSmsBatch, usablePickupCode,
} from '../../pickup.js'
import { BottomSheet } from '../components/BottomSheet'
import { Segmented, maskPhone } from '../components/Primitives'
import { SfHub } from './pickup/SfHub'
import { PddAccountCard, PddIdentityCard, PddLoginModal, PddOfficialLinks } from './pickup/PddPanel'
import { hasUsableCode, isSfWaybill, segmentsOf } from '../pickupGroups'
import type { AccountsSummary, ParcelItem } from '../types'
import type { usePickupParcels } from '../usePickupParcels'
import '../styles/pickup.css'

const SF_SEG_KEY = 'nishi.pwa.sfStaticSeg'

interface TaobaoAccountChoice {
  uniqId: string
  nick: string
  avatarUrl?: string
  mostFrequent?: boolean
  lastActiveTime?: string
}

type LoginResult =
  | { needsAccountSelect: true; accounts: TaobaoAccountChoice[] }
  | { needsAccountSelect?: false; accounts: AccountsSummary }

type BrightPass = { title: string; subtitle: string } & (
  | { type: 'sf' }
  | { type: 'qr' | 'barcode'; code: string }
)

interface IdentityPayload {
  kind: 'taobao' | 'cainiao' | 'sf'
  label: string
  type: 'qr' | 'barcode'
  content: string
  expireAt: number
}

interface ParcelDetailPayload {
  trackingNo: string
  statusDesc: string
  receiver: string
  courier: string
  tracks: { opName: string; opTime: string; description: string }[]
}

function QrSvg({ value, size = 204 }: { value: string; size?: number }) {
  const matrix = useMemo(() => {
    try { return encodeQr(value, { ecc: 'M', border: 2 }).data } catch { return null }
  }, [value])
  if (!matrix || !matrix.length) return null
  const n = matrix.length
  const rects: string[] = []
  for (let y = 0; y < n; y++) {
    const row = matrix[y]
    for (let x = 0; x < n; x++) {
      if (row[x]) rects.push(`M${x},${y}h1v1h-1z`)
    }
  }
  return (
    <svg
      class="pickup-qr-svg"
      width={size}
      height={size}
      viewBox={`0 0 ${n} ${n}`}
      shape-rendering="crispEdges"
      role="img"
      aria-label={`取件二维码 ${value.slice(0, 12)}`}
    >
      <rect width={n} height={n} fill="#ffffff" />
      <path d={rects.join('')} fill="#111827" />
    </svg>
  )
}

function BarcodeSvg({ value, tall = false }: { value: string; tall?: boolean }) {
  const mods = useMemo(() => encodeCode128Modules(value), [value])
  if (!mods.length) return null
  const h = tall ? 84 : 62
  return (
    <svg
      class={`pickup-barcode-svg ${tall ? 'tall' : ''}`}
      viewBox={`0 0 ${mods.length} ${h}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`条形码 ${value}`}
    >
      <rect width={mods.length} height={h} fill="#ffffff" />
      <g fill="#111827">
        {mods.map((bit, i) => (bit ? <rect key={i} x={i} y={0} width={1} height={h} /> : null))}
      </g>
    </svg>
  )
}

function fmtArrival(ts: number) {
  if (!ts) return ''
  const d = new Date(ts)
  const now = new Date()
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return sameDay ? `今天 ${hm}` : `${d.getMonth() + 1}/${d.getDate()} ${hm}`
}

function itemCanTrack(p: ParcelItem) {
  if (p.source === 'sf' || p.source === 'pdd') return true
  return Boolean(p.rawMeta?.stationId)
}

function carrierTone(carrier: string, source?: string): 'amber' | 'blue' | 'teal' {
  if (carrier.includes('顺丰')) return 'blue'
  if (source === 'taobao' || carrier.includes('菜鸟')) return 'amber'
  return 'teal'
}

export function PickupPage({
  pickup,
  accounts,
  onAccountsChange,
  onAddParcel,
  onToggleParcel,
  onDeleteParcel,
  onOpenScanner,
  onBack,
  onToast,
}: {
  pickup: ReturnType<typeof usePickupParcels>
  accounts: AccountsSummary
  onAccountsChange: (acc: AccountsSummary) => void
  onAddParcel: (item: ParcelItem) => void
  onToggleParcel: (item: ParcelItem) => void
  onDeleteParcel: (item: ParcelItem) => void
  onOpenScanner: (onScan: (code: string) => void) => void
  onBack: () => void
  onToast: (msg: string, err?: boolean) => void
}) {
  const tbConnected = Boolean(accounts.pickup?.taobao?.connected)
  const sfConnected = Boolean(accounts.pickup?.sf?.connected)
  const pddConnected = Boolean(accounts.pickup?.pdd?.connected)
  const anyConnected = tbConnected || sfConnected || pddConnected
  const { session, parcels } = pickup
  const pickupErrorRef = useRef(pickup.error || '')
  pickupErrorRef.current = pickup.error || ''
  const [section, setSection] = useState<'packages' | 'identity'>('packages')
  const [statusTab, setStatusTab] = useState<'待取件' | '运输中' | '已签收'>('待取件')
  const [quickInput, setQuickInput] = useState('')
  const [expandedKey, setExpandedKey] = useState<string | null>(null)
  const [codeFormat, setCodeFormat] = useState<'barcode' | 'qr'>('barcode')
  const [brightPass, setBrightPass] = useState<BrightPass | null>(null)

  // 远端同步与详情
  const [searching, setSearching] = useState(false)
  const syncing = pickup.syncing || searching
  const [detailSheet, setDetailSheet] = useState<{ item: ParcelItem; loading: boolean; data: ParcelDetailPayload | null; err: string } | null>(null)

  // 手动添码弹层
  const [manualOpen, setManualOpen] = useState(false)
  const [manualCode, setManualCode] = useState('')
  const [manualStation, setManualStation] = useState('东校区菜鸟驿站')
  const [manualCarrier, setManualCarrier] = useState('菜鸟驿站')
  const [manualWaybill, setManualWaybill] = useState('')

  // 账号弹层（淘宝短信登录 / 多账号选择 / Cookie 兜底 / 顺丰 / 拼多多）
  const [acctOpen, setAcctOpen] = useState(false)
  const [acctPlatform, setAcctPlatform] = useState<'taobao' | 'sf' | 'pdd'>('taobao')
  const [switchingTb, setSwitchingTb] = useState(false)
  const [pddLoginOpen, setPddLoginOpen] = useState(false)
  const [stationFilter, setStationFilter] = useState<string | null>(null)
  const [batchOpen, setBatchOpen] = useState(false)
  const [batchText, setBatchText] = useState('')
  const [tbPhone, setTbPhone] = useState('')
  const [tbSms, setTbSms] = useState('')
  const [tbSmsSent, setTbSmsSent] = useState(false)
  const [tbChoices, setTbChoices] = useState<TaobaoAccountChoice[]>([])
  const [cookieMode, setCookieMode] = useState(false)
  const [rawCookie, setRawCookie] = useState('')
  const [authBusy, setAuthBusy] = useState(false)

  // 身份码状态（菜鸟出库码 / 淘宝身份码 / 顺丰离线动态码 / 多多驿站出库码）
  const [idKind, setIdKind] = useState<'cainiao' | 'taobao' | 'sf' | 'pdd'>('cainiao')
  const [idData, setIdData] = useState<IdentityPayload | null>(null)
  const [idLoading, setIdLoading] = useState(false)
  const [idError, setIdError] = useState('')
  const identityRequest = useRef(0)
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000))
  const [sfSeg, setSfSeg] = useState(() => {
    try { return localStorage.getItem(SF_SEG_KEY) || '' } catch { return '' }
  })
  const [sfInput, setSfInput] = useState('')

  // Clear account-bound UI before the next paint, including open sheets and codes.
  useLayoutEffect(() => {
    setIdLoading(false)
    setQuickInput('')
    setDetailSheet(null)
    setExpandedKey(null)
    setBrightPass(prev => prev?.type === 'sf' ? prev : null)
    setAcctOpen(false)
    setTbPhone('')
    setTbSms('')
    setTbSmsSent(false)
    setTbChoices([])
    setRawCookie('')
    setCookieMode(false)
    setSearching(false)
    setAcctPlatform('taobao')
    setSwitchingTb(false)
    setPddLoginOpen(false)
    setStationFilter(null)
    setBatchOpen(false)
    setBatchText('')
  }, [session])

  // 手机后台会暂停定时器，恢复时立即重新读取系统时间（顺丰每秒一码）。
  useEffect(() => {
    if (section !== 'identity' && brightPass?.type !== 'sf') return
    const tick = () => setNowSec(Math.floor(Date.now() / 1000))
    tick()
    const t = window.setInterval(tick, 1000)
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('pageshow', tick)
    return () => {
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', tick)
      window.removeEventListener('pageshow', tick)
    }
  }, [section, brightPass?.type])

  // 全屏亮码：纯白高亮背景 + 屏幕常亮（Screen Wake Lock）+ Esc 退出
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null)
  useEffect(() => {
    if (!brightPass) return
    const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } }
    let cancelled = false
    const acquire = async () => {
      try {
        if (!nav.wakeLock || document.visibilityState === 'hidden') return
        const lock = await nav.wakeLock.request('screen')
        if (cancelled) { await lock.release().catch(() => {}); return }
        wakeLockRef.current = lock
      } catch { /* unsupported or denied */ }
    }
    const release = () => {
      const l = wakeLockRef.current
      wakeLockRef.current = null
      if (l) l.release().catch(() => {})
    }
    const onVis = () => {
      if (document.visibilityState === 'hidden') release()
      else acquire()
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setBrightPass(null) }
    void acquire()
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('keydown', onKey)
    return () => {
      cancelled = true
      release()
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('keydown', onKey)
    }
  }, [Boolean(brightPass)])

  const sfLiveCode = useMemo(() => (sfSeg ? buildSfIdentityCode(nowSec, sfSeg) : ''), [sfSeg, nowSec])
  const brightCode = brightPass?.type === 'sf' ? sfLiveCode : brightPass?.code

  const liveSmsPreview = useMemo(() => {
    if (!quickInput.trim()) return null
    return parsePickupSms(quickInput) as ParcelItem | null
  }, [quickInput])

  const segments = useMemo(() => segmentsOf(parcels), [parcels])
  const pending = segments.pending
  const done = segments.done
  const transit = segments.transit
  const activeList = statusTab === '待取件' ? pending : statusTab === '运输中' ? transit : done
  const visible = useMemo(
    () => (stationFilter ? activeList.filter(p => (p.station || '').trim() === stationFilter) : activeList),
    [activeList, stationFilter],
  )
  const switchStatusTab = (next: '待取件' | '运输中' | '已签收') => {
    setStatusTab(next)
    setStationFilter(null)
  }

  const stationSummary = useMemo(() => {
    const counts = new Map<string, number>()
    for (const p of pending) {
      const st = p.station || p.carrier || '待取包裹'
      counts.set(st, (counts.get(st) || 0) + 1)
    }
    return [...counts.entries()].slice(0, 3)
  }, [pending])

  const failedPlatformsOf = (res: unknown): string[] =>
    res && typeof res === 'object' && Array.isArray((res as { failedPlatforms?: unknown }).failedPlatforms)
      ? (res as { failedPlatforms: string[] }).failedPlatforms
      : []

  const syncTaobaoPackages = async () => {
    if (syncing) return
    const res = await pickup.sync()
    if (session.aborted || failedPlatformsOf(res).length) return
    const count = typeof res === 'number' ? res : (res && typeof res.count === 'number' ? res.count : undefined)
    if (count !== undefined) {
      onToast(`已同步 ${count} 条淘宝包裹` + (sfConnected || pddConnected ? '（含顺丰/多多同步）' : ''))
    } else if (pickupErrorRef.current) {
      onToast(pickupErrorRef.current, true)
    }
  }

  // Manual refresh entry for SfHub / PddAccountCard: they own the success/error toast,
  // so a failed sync must reject with the hook's error message instead of resolving silently.
  const syncConnectedParcels = async () => {
    const res = await pickup.sync()
    if (session.aborted) return
    // Let Preact flush the state written by the failed sync before reading pickup.error.
    if (pickupErrorRef.current !== undefined) await new Promise<void>(r => window.setTimeout(r, 0))
    if (session.aborted) return
    const err = pickupErrorRef.current
    if (res === undefined || failedPlatformsOf(res).length) {
      throw new Error(err || '包裹同步失败')
    }
  }

  const fetchIdentity = async (kind: 'cainiao' | 'taobao') => {
    if (!tbConnected) { setIdData(null); setIdError(''); return }
    const request = ++identityRequest.current
    const active = () => !session.aborted && request === identityRequest.current
    setIdLoading(true)
    setIdError('')
    try {
      const res = await api<{ identity: IdentityPayload }>(`/api/pickup/taobao/identity?kind=${kind}`, undefined, session)
      if (active()) setIdData(res.identity)
    } catch (err) {
      if (!active()) return
      setIdData(null)
      setIdError(err instanceof Error ? err.message : '获取身份码失败')
    } finally { if (active()) setIdLoading(false) }
  }

  useLayoutEffect(() => {
    setIdData(null)
    setIdError('')
    if (section === 'identity' && (idKind === 'cainiao' || idKind === 'taobao') && tbConnected) {
      fetchIdentity(idKind)
    }
    return () => { identityRequest.current++ }
  }, [section, idKind, session])

  const handleQuickSubmit = async (e?: Event) => {
    e?.preventDefault()
    const raw = quickInput.trim()
    if (!raw) return
    const parsed = parsePickupSms(raw) as ParcelItem | null
    if (parsed) {
      const localItem: ParcelItem = { ...parsed, source: 'local' }
      onAddParcel(localItem)
      if (localItem.trackingNo) pickup.applyLocalAction(localItem, 'reset')
      setQuickInput('')
      setStatusTab('待取件')
      setExpandedKey(`${parsed.code}-${parsed.receivedAt}`)
      return onToast(`已识别取件码 ${parsed.code}`)
    }
    const no = extractWaybill(raw)
    if (no) {
      const endpoints: string[] = []
      if (tbConnected) endpoints.push('/api/pickup/taobao/search')
      if (sfConnected && isSfWaybill(no)) endpoints.push('/api/pickup/sf/search')
      if (pddConnected) endpoints.push('/api/pickup/pdd/search')
      if (endpoints.length) {
        if (syncing) return
        setSearching(true)
        try {
          const settled = await Promise.allSettled(
            endpoints.map(ep => api<{ item: ParcelItem | null }>(ep, { trackingNo: no }, session)),
          )
          if (session.aborted) return
          const found = settled
            .map(r => (r.status === 'fulfilled' ? r.value.item : null))
            .filter((x): x is ParcelItem => Boolean(x))
            .sort((a, b) => Number(hasUsableCode(b)) - Number(hasUsableCode(a)))[0]
          if (found) {
            const src = endpoints.length && found.source ? found.source : (tbConnected ? 'taobao' : found.source)
            pickup.upsert({ ...found, source: src as ParcelItem['source'] })
            setQuickInput('')
            setStatusTab(found.status || '待取件')
            return onToast(found.code ? `已查到取件码 ${found.code}` : `已查到运单 ${no}，取件码待入库`)
          }
          const errReason = settled.find(r => r.status === 'rejected') as PromiseRejectedResult | undefined
          onToast(
            errReason ? String(errReason.reason?.message || '运单查询失败') : `未在已连接驿站查到运单 ${no}，可点「手动添码」记录`,
            Boolean(errReason),
          )
        } finally { if (!session.aborted) setSearching(false) }
        return
      }
      setManualWaybill(no)
      setManualOpen(true)
      return onToast('已提取运单号，补填取件码即可保存（或登录淘宝/顺丰/拼多多自动反查）')
    }
    onToast('未识别到取件码或完整运单号（登录验证码短信已自动过滤）', true)
  }

  const pasteFromClipboard = async () => {
    try {
      const txt = await navigator.clipboard?.readText()
      if (!txt?.trim()) return onToast('剪贴板为空，可长按输入框粘贴', true)
      setQuickInput(txt.trim())
      const parsed = parsePickupSms(txt.trim()) as ParcelItem | null
      if (parsed) onToast(`检测到取件码 ${parsed.code}，点「添加」即可存码`)
    } catch {
      onToast('浏览器未授予剪贴板权限，请长按输入框直接粘贴', true)
    }
  }

  const saveManual = (e: Event) => {
    e.preventDefault()
    const code = manualCode.trim()
    if (!code || code.length > 24 || /\s/.test(code)) return onToast('请输入有效的取件码（不含空格，24 位以内）', true)
    const item: ParcelItem = {
      source: 'local',
      code,
      station: manualStation.trim() || '校园驿站',
      carrier: manualCarrier.trim() || '快递',
      trackingNo: manualWaybill.trim().toUpperCase(),
      receivedAt: Date.now(),
      status: '待取件',
    }
    onAddParcel(item)
    if (item.trackingNo) pickup.applyLocalAction(item, 'reset')
    setManualOpen(false)
    setManualCode('')
    setManualWaybill('')
    setStatusTab('待取件')
    onToast(`已添加取件码 ${code}`)
  }

  const openDetail = async (item: ParcelItem) => {
    if (!item.trackingNo) return onToast('校园取件码记录不含完整运单号，可使用驿站官方入口查看')
    setDetailSheet({ item, loading: true, data: null, err: '' })
    try {
      let res: { detail: ParcelDetailPayload }
      if (item.source === 'sf') {
        res = await api<{ detail: ParcelDetailPayload }>('/api/pickup/sf/detail', { trackingNo: item.trackingNo }, session)
      } else if (item.source === 'pdd') {
        res = await api<{ detail: ParcelDetailPayload }>('/api/pickup/pdd/detail', {
          trackingNo: item.trackingNo,
          shippingId: item.rawMeta?.shippingId || item.rawMeta?.cpCode || '',
          orderSn: item.rawMeta?.orderSn || '',
        }, session)
      } else {
        if (!tbConnected || !item.rawMeta?.stationId) {
          setDetailSheet(prev => prev ? { ...prev, loading: false, err: '该包裹暂无远端轨迹入口，可登录淘宝同步后重试' } : prev)
          return
        }
        res = await api<{ detail: ParcelDetailPayload }>('/api/pickup/taobao/detail', {
          trackingNo: item.trackingNo,
          stationId: item.rawMeta.stationId,
          stationType: item.rawMeta.stationType,
          cpCode: item.rawMeta.cpCode,
        }, session)
      }
      if (!session.aborted) setDetailSheet(prev => prev?.item === item ? { item, loading: false, data: res.detail, err: '' } : prev)
    } catch (err) {
      if (!session.aborted) setDetailSheet(prev => prev?.item === item ? { item, loading: false, data: null, err: err instanceof Error ? err.message : '加载轨迹失败' } : prev)
    }
  }

  // 身份码到期或从后台恢复时自动补拉（菜鸟 / 淘宝身份码 3 分钟、出库码 2 分钟有效期）
  useEffect(() => {
    if (section !== 'identity' || (idKind !== 'cainiao' && idKind !== 'taobao') || !tbConnected || !idData) return
    if (!idData.expireAt) return
    const wait = Math.max(1000, idData.expireAt - Date.now() + 1500)
    const t = window.setTimeout(() => { if (!document.hidden) fetchIdentity(idKind) }, wait)
    return () => window.clearTimeout(t)
  }, [section, idKind, tbConnected, idData?.expireAt])

  useEffect(() => {
    if (section !== 'identity' || (idKind !== 'cainiao' && idKind !== 'taobao') || !tbConnected) return
    const onVis = () => {
      if (document.visibilityState !== 'visible') return
      if (!idData || !idData.expireAt || idData.expireAt - Date.now() < 20_000) fetchIdentity(idKind)
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [section, idKind, tbConnected, Boolean(idData)])

  // ---- 淘宝短信登录流程 ----
  const finishLogin = (result: LoginResult) => {
    if (result.needsAccountSelect) {
      const choices = result.accounts
      if (!Array.isArray(choices) || !choices.length || choices.some(c => typeof c?.uniqId !== 'string' || !c.uniqId.trim())) {
        throw new Error('未能获取淘宝账号列表，请重新登录')
      }
      setTbChoices(choices)
      setTbSms('')
      return onToast('检测到该手机号绑定多个淘宝账号，请选择一个')
    }
    if (!isAccountSummary(result.accounts) || result.accounts.pickup?.taobao?.connected !== true) {
      throw new Error('未确认淘宝账号已连接，请重新登录')
    }
    onAccountsChange(result.accounts)
    onToast('淘宝 / 菜鸟驿站已连接')
  }

  const sendTaobaoSms = async () => {
    if (!/^1\d{10}$/.test(tbPhone.trim())) return onToast('请输入 11 位中国大陆手机号', true)
    setAuthBusy(true)
    try {
      await api('/api/pickup/taobao/sms', { phone: tbPhone.trim() })
      setTbSmsSent(true)
      setTbChoices([])
      onToast('已发送 4 位淘宝登录验证码')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '发码失败', true)
    } finally { setAuthBusy(false) }
  }

  const submitTaobaoLogin = async (e: Event) => {
    e.preventDefault()
    if (!/^\d{4}$/.test(tbSms.trim())) return onToast('请输入收到的 4 位数字验证码', true)
    setAuthBusy(true)
    try {
      finishLogin(await api<LoginResult>('/api/pickup/taobao/login', { code: tbSms.trim() }))
    } catch (err) {
      onToast(err instanceof Error ? err.message : '登录失败', true)
    } finally { setAuthBusy(false) }
  }

  const pickTaobaoAccount = async (uniqId: string) => {
    setAuthBusy(true)
    try {
      finishLogin(await api<LoginResult>('/api/pickup/taobao/select', { uniqId }))
    } catch (err) {
      onToast(err instanceof Error ? err.message : '切换账号失败', true)
    } finally { setAuthBusy(false) }
  }

  const importTaobaoCookie = async (e: Event) => {
    e.preventDefault()
    if (!rawCookie.trim()) return onToast('请先粘贴包含 cookie2 与 unb 的淘宝 Cookie', true)
    setAuthBusy(true)
    try {
      finishLogin(await api<LoginResult>('/api/pickup/taobao/cookie', { cookie: rawCookie.trim() }))
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Cookie 校验未通过', true)
    } finally { setAuthBusy(false) }
  }

  const logoutTaobao = async () => {
    setAuthBusy(true)
    try {
      const res = await api<{ accounts: AccountsSummary }>('/api/pickup/taobao/logout', {})
      onAccountsChange(res.accounts)
      onToast('已退出淘宝/菜鸟账号')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '退出失败', true)
    } finally { setAuthBusy(false) }
  }

  const saveSfSeg = (raw: string) => {
    const seg = extractSfStaticSeg(raw)
    if (!seg) return onToast('请输入 10 位顺丰静态段，或直接粘贴/扫描顺丰身份码（含 ACS）', true)
    try { localStorage.setItem(SF_SEG_KEY, seg) } catch { /* ignore */ }
    setSfSeg(seg)
    setSfInput('')
    onToast('顺丰动态身份码已配置，支持完全离线实时生成')
  }

  const clearSfSeg = () => {
    try { localStorage.removeItem(SF_SEG_KEY) } catch { /* ignore */ }
    setSfSeg('')
    onToast('已移除顺丰身份码配置')
  }

  // SfHub 通过此回调直接缓存 10 位静态段（SfHub 自己会弹 toast，这里静默保存）
  const persistSfSeg = (raw: string) => {
    const seg = extractSfStaticSeg(raw)
    if (!seg) return
    try { localStorage.setItem(SF_SEG_KEY, seg) } catch { /* ignore */ }
    setSfSeg(seg)
  }

  const refreshSfSegOnline = async () => {
    try {
      const res = await api<{ staticSeg?: string | null; content?: string; identityCode?: string }>('/api/pickup/sf/identity', {})
      if (res.staticSeg) {
        persistSfSeg(res.staticSeg)
        onToast('已在线更新顺丰离线身份码')
      } else {
        const raw = (res.identityCode || res.content || '').trim()
        if (raw) {
          setBrightPass({ title: '顺丰身份码', subtitle: '驿收发在线身份码', type: 'barcode', code: raw })
        } else onToast('未获取到顺丰身份码，请稍后重试', true)
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : '在线获取顺丰身份码失败', true)
    }
  }

  const importBatchSms = () => {
    const items = parsePickupSmsBatch(batchText) as ParcelItem[]
    if (!items.length) return onToast('未识别到有效取件短信（登录验证码短信已自动过滤）', true)
    for (const item of items) {
      const localItem: ParcelItem = { ...item, source: 'local' }
      onAddParcel(localItem)
      if (localItem.trackingNo) pickup.applyLocalAction(localItem, 'reset')
    }
    setBatchOpen(false)
    setBatchText('')
    setStatusTab('待取件')
    onToast(`已批量存入 ${items.length} 条取件码`)
  }

  const remainSec = idData?.expireAt ? Math.max(0, Math.floor((idData.expireAt - nowSec * 1000) / 1000)) : 0
  const totalSec = idData?.kind === 'taobao' ? 180 : 120
  const remainPct = Math.min(100, Math.max(0, (remainSec / totalSec) * 100))

  return (
    <div class="sub-view pickup-page">
      {/* 原生数据优先页头（去掉重复校景图，把空间还给包裹票根与身份码） */}
      <header class="sub-header pickup-header">
        <button type="button" class="icon-circle" onClick={onBack} aria-label="返回">
          <ChevronLeft size={23} strokeWidth={2.2} />
        </button>
        <h1>快递取件</h1>
        <div class="sub-right">
          <button type="button" class={`pickup-acct-pill ${anyConnected ? 'on' : ''}`} onClick={() => { setAcctOpen(true); setSwitchingTb(false) }}>
            <i />{tbConnected
              ? (accounts.pickup?.taobao?.nick || maskPhone(accounts.pickup?.taobao?.mobile) || '已连菜鸟')
              : sfConnected ? '顺丰已连' : pddConnected ? '多多已连' : '绑定账号'}
          </button>
        </div>
      </header>

      <div class="sub-pad pickup-sheet">
        {/* 有包裹或已连账号时才展示紧凑票据摘要条，未绑定空态零冗余占位 */}
        {(pending.length > 0 || anyConnected) && (
          <section class="pickup-summary-bar">
            <div>
              <span class="pickup-hero-label">待取包裹</span>
              <div class="pickup-hero-num">
                <strong>{pending.length}</strong>
                <span>件</span>
              </div>
            </div>
            <div class="pickup-summary-right">
              {stationSummary.length > 0 && (
                <div class="pickup-station-chips">
                  {stationSummary.map(([st, cnt]) => (
                    <button
                      key={st}
                      type="button"
                      class={`pickup-st-chip ${stationFilter === st ? 'active' : ''}`}
                      aria-pressed={stationFilter === st}
                      onClick={() => setStationFilter(stationFilter === st ? null : st)}
                    >
                      <MapPin size={11} />{st} · {cnt}
                    </button>
                  ))}
                </div>
              )}
              {anyConnected && (
                <button type="button" class="btn soft sm" onClick={syncTaobaoPackages} disabled={syncing}>
                  <RefreshCw size={14} class={syncing ? 'spin' : ''} />同步驿站
                </button>
              )}
            </div>
          </section>
        )}

        {/* 主切换：包裹 / 身份码 */}
        <Segmented
          value={section}
          onChange={setSection}
          options={[
            { value: 'packages', label: '包裹取件', count: pending.length || undefined },
            { value: 'identity', label: '驿站身份码' },
          ]}
        />

        {section === 'packages' ? (
          <>
            {/* 一体化智能录入/查单胶囊（去除开发味示例芯片，只留真实高频操作） */}
            <form class="pickup-omni" onSubmit={handleQuickSubmit}>
              <div class="pickup-omni-row">
                <Search size={16} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
                <input
                  value={quickInput}
                  onInput={e => setQuickInput((e.target as HTMLInputElement).value)}
                  placeholder="粘贴取件短信，或输单号查菜鸟/顺丰/多多"
                />
                {quickInput ? (
                  <button type="submit" class="pickup-omni-go" disabled={syncing}>
                    {syncing ? <Loader2 size={14} class="spin" /> : liveSmsPreview ? '存码' : '查询'}
                  </button>
                ) : (
                  <button type="button" class="pickup-omni-scan" onClick={() => onOpenScanner(code => setQuickInput(code))} aria-label="扫码录单">
                    <QrCode size={17} />
                  </button>
                )}
              </div>

              {liveSmsPreview && (
                <div class="pickup-live-preview">
                  <Sparkles size={14} />
                  <span>识别到 <strong>{liveSmsPreview.code}</strong> · {liveSmsPreview.station || liveSmsPreview.carrier}</span>
                  <button type="submit">加入待取</button>
                </div>
              )}

              <div class="pickup-quick-bar">
                <button type="button" onClick={pasteFromClipboard}><ClipboardPaste size={13} />粘贴短信</button>
                <button type="button" onClick={() => setBatchOpen(true)}><ClipboardPaste size={13} />批量识别</button>
                <button type="button" onClick={() => setManualOpen(true)}><Plus size={13} />手动添码</button>
              </div>
            </form>

            {anyConnected && pickup.error && (
              <div class="id-error-box" role="alert">
                <p>同步包裹失败 · {pickup.error}</p>
                <button type="button" class="btn soft sm" onClick={syncTaobaoPackages} disabled={syncing}>重新同步</button>
              </div>
            )}

            {/* 有记录时才展示 待取件 / 运输中 / 已签收 二级筛选，避免空态重复堆叠 */}
            {parcels.length > 0 && (
              <div class="pickup-subtabs">
                <button type="button" class={statusTab === '待取件' ? 'active' : ''} onClick={() => switchStatusTab('待取件')}>
                  待取件 <em>{pending.length}</em>
                </button>
                <button type="button" class={statusTab === '运输中' ? 'active' : ''} onClick={() => switchStatusTab('运输中')}>
                  运输中 <em>{transit.length}</em>
                </button>
                <button type="button" class={statusTab === '已签收' ? 'active' : ''} onClick={() => switchStatusTab('已签收')}>
                  已签收 <em>{done.length}</em>
                </button>
              </div>
            )}

            {visible.length ? (
              <div class="parcel-list">
                {visible.map((p, idx) => {
                  const key = p.id || `${p.code}-${p.receivedAt}-${idx}`
                  const expanded = expandedKey === key
                  const tone = carrierTone(p.carrier, p.source)
                  return (
                    <article key={key} class={`parcel-ticket tone-${tone} ${p.status === '已签收' ? 'is-done' : ''}`}>
                      <div class="ticket-main">
                        <div class="ticket-meta">
                          <span class={`ticket-badge tone-${tone}`}>{p.carrier}</span>
                          {p.station && <span class="ticket-station"><MapPin size={11} />{p.station}</span>}
                          {p.receivedAt > 0 && <span class="ticket-time">{fmtArrival(p.receivedAt)}</span>}
                        </div>

                        <div class="ticket-code-row">
                          <button
                            type="button"
                            class="ticket-code-btn selectable"
                            onClick={() => { navigator.clipboard?.writeText(p.code || p.trackingNo); onToast(`已复制 ${p.code || p.trackingNo}`) }}
                          >
                            {p.code || '待入库 / 无取件码'}
                          </button>
                          {p.code && hasUsableCode(p) && (
                            <button
                              type="button"
                              class={`ticket-pass-toggle ${expanded ? 'open' : ''}`}
                              onClick={() => setExpandedKey(expanded ? null : key)}
                            >
                              <Barcode size={14} />{expanded ? '收起' : '条码预览'}
                            </button>
                          )}
                        </div>

                        {(p.trackingNo || p.stationAddress) && (
                          <div class="ticket-sub">
                            {p.trackingNo && <span class="selectable">单号 {p.trackingNo}</span>}
                            {p.stationAddress && <span>{p.stationAddress}</span>}
                          </div>
                        )}
                      </div>

                      {expanded && p.code && hasUsableCode(p) && (
                        <div class="ticket-pass-box">
                          <div class="pass-scan-surface">
                            {codeFormat === 'barcode' ? <BarcodeSvg value={p.code} /> : <QrSvg value={p.code} size={172} />}
                            <strong class="pass-scan-text">{p.code}</strong>
                          </div>
                          <div class="pass-switch-row">
                            <button type="button" class={codeFormat === 'barcode' ? 'on' : ''} onClick={() => setCodeFormat('barcode')}>
                              <Barcode size={13} />条形码
                            </button>
                            <button type="button" class={codeFormat === 'qr' ? 'on' : ''} onClick={() => setCodeFormat('qr')}>
                              <QrCode size={13} />二维码
                            </button>
                            <button
                              type="button"
                              onClick={() => setBrightPass({
                                title: p.station || p.carrier,
                                subtitle: p.trackingNo ? `运单 ${p.trackingNo}` : '请对准驿站高拍仪或扫码枪',
                                code: p.code,
                                type: codeFormat,
                              })}
                            >
                              <Maximize2 size={13} />全屏亮码
                            </button>
                          </div>
                        </div>
                      )}

                      <div class="ticket-foot">
                        <button
                          type="button"
                          class="ticket-act"
                          onClick={() => { navigator.clipboard?.writeText(p.code || p.trackingNo); onToast(`已复制 ${p.code || p.trackingNo}`) }}
                        >
                          <Copy size={13} />复制
                        </button>
                        {p.trackingNo && (itemCanTrack(p)) && (
                          <button type="button" class="ticket-act" onClick={() => openDetail(p)}>
                            <Truck size={13} />轨迹
                          </button>
                        )}
                        {p.status === '待取件' ? (
                          <>
                            {p.transit && <span class="ticket-done-state">运输中</span>}
                            <button type="button" class="ticket-act ticket-mark" onClick={() => onToggleParcel(p)}>
                              <Check size={13} />标记已取
                            </button>
                            {p.code && hasUsableCode(p) && (
                              <button
                                type="button"
                                class="ticket-act primary"
                                onClick={() => setBrightPass({
                                  title: p.station || p.carrier,
                                  subtitle: p.trackingNo ? `运单 ${p.trackingNo}` : '请对准驿站高拍仪或扫码枪',
                                  code: p.code!,
                                  type: codeFormat,
                                })}
                              >
                                <QrCode size={14} />亮码取件
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                            <span class="ticket-done-state">{p.statusText === '已超时/退回' ? '超时' : '已取出'}</span>
                            <button type="button" class="ticket-act" onClick={() => onToggleParcel(p)}>恢复待取</button>
                          </>
                        )}
                        <button type="button" class="ticket-del" onClick={() => onDeleteParcel(p)} aria-label="删除包裹">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            ) : (
              <div class="pickup-empty-card">
                <div class="pickup-empty-ico"><Package size={24} /></div>
                <strong>{pickup.syncing ? '正在同步驿站包裹…' : pickup.error ? '暂无本地记录'
                  : statusTab === '待取件' ? '当前没有待取包裹' : statusTab === '运输中' ? '暂无运输中包裹' : '还没有已签收记录'}</strong>
                <p>
                  {statusTab === '待取件'
                    ? (anyConnected ? '点击「同步驿站」拉取最新包裹，或直接粘贴取件短信离线存码。' : '支持绑定淘宝/菜鸟、顺丰或拼多多（多多驿站），也可直接粘贴取件短信离线存码。')
                    : statusTab === '运输中'
                      ? '正在运输途中的包裹会显示在这里，到达驿站后自动转入待取件。'
                      : '取出包裹后点击卡片上的「标记已取」，记录会归档到这里，重新同步也不会重复出现。'}
                </p>
                {statusTab === '待取件' && !anyConnected && (
                  <div class="pickup-empty-acts">
                    <button type="button" class="btn primary sm" onClick={() => setAcctOpen(true)}>
                      <UserCheck size={14} />连接快递账号
                    </button>
                  </div>
                )}
              </div>
            )}

            <div class="section-label"><span>官方驿站直达</span><small>微信/官方 App 为准</small></div>
            <div class="pickup-links">
              {([
                ['菜鸟出库码 H5', 'https://page.cainiao.com/cn-app-web/identity-code/index.html#/', Store],
                ['淘宝身份码 H5', 'https://pages-fast.m.taobao.com/wow/z/uniapp/1011717/last-mile-fe/end-collect-platform/identity-code', ShoppingBag],
                ['顺丰速运官网', 'https://www.sf-express.com/', Truck],
              ] as const).map(([name, href, LinkIcon]) => (
                <a key={name} href={href} target="_blank" rel="noopener noreferrer" class="pickup-link-chip">
                  <LinkIcon size={15} strokeWidth={1.8} class="pl-ico" aria-hidden="true" />
                  <span>{name}</span>
                  <ExternalLink size={11} />
                </a>
              ))}
            </div>
            <PddOfficialLinks />
          </>
        ) : (
          /* ==================== 驿站身份码 Tab ==================== */
          <div class="identity-zone">
            <div class="id-platform-row is-four">
              {([
                ['cainiao', '菜鸟出库码', '条形码'],
                ['taobao', '淘宝身份码', '二维码'],
                ['sf', '顺丰身份码', '离线动态'],
                ['pdd', '多多出库码', '多多驿站'],
              ] as const).map(([k, label, sub]) => (
                <button
                  key={k}
                  type="button"
                  class={`id-plat-btn ${idKind === k ? 'active' : ''}`}
                  onClick={() => setIdKind(k)}
                >
                  <strong>{label}</strong>
                  <span>{sub}</span>
                </button>
              ))}
            </div>

            {idKind === 'sf' ? (
              <>
                {sfSeg ? (
                  <div class="id-pass-card">
                    <div class="id-pass-head">
                      <div>
                        <span class="id-pass-tag sf">顺丰速运 · 本地实时动态码</span>
                        <strong>对准驿站/丰巢扫描枪出库</strong>
                      </div>
                      <button type="button" class="btn-text danger" onClick={clearSfSeg}>解绑</button>
                    </div>
                    <div class="pass-scan-surface lg">
                      <BarcodeSvg value={sfLiveCode} tall />
                      <strong class="pass-scan-text mono">{sfLiveCode}</strong>
                    </div>
                    <div class="id-pass-foot">
                      <span><ShieldCheck size={14} />按秒自动更新 · 断网可用</span>
                      <button
                        type="button"
                        class="btn soft sm"
                        onClick={() => setBrightPass({
                          title: '顺丰动态身份码',
                          subtitle: '本地实时生成 · 请对准高拍仪',
                          type: 'sf',
                        })}
                      >
                        <Maximize2 size={14} />全屏亮码
                      </button>
                    </div>
                    {sfConnected && (
                      <div class="id-online-row">
                        <button type="button" class="btn-text" onClick={refreshSfSegOnline}>在线刷新顺丰身份码</button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div class="id-setup-card">
                    <div class="id-setup-head">
                      <Barcode size={20} />
                      <div>
                        <strong>配置顺丰离线动态身份码</strong>
                        <p>顺丰身份码静态段永久有效。登录顺丰自动提取，或粘贴顺丰身份码（含 <code>ACS</code>）/ 10 位静态段，之后离线每秒自动生成新码。</p>
                      </div>
                    </div>
                    {sfConnected && (
                      <button type="button" class="btn soft full" style={{ marginBottom: 10 }} onClick={refreshSfSegOnline}>
                        从已登录顺丰在线提取身份码
                      </button>
                    )}
                    <div class="field" style={{ marginBottom: 10 }}>
                      <input
                        class="sf-seg-input"
                        value={sfInput}
                        onInput={e => setSfInput((e.target as HTMLInputElement).value)}
                        placeholder="粘贴完整顺丰身份码（如 150610521ACS…）或 10 位静态段"
                      />
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" class="btn primary" style={{ flex: 1 }} onClick={() => saveSfSeg(sfInput)}>
                        保存并生成动态码
                      </button>
                      <button type="button" class="btn soft" onClick={() => onOpenScanner(v => saveSfSeg(v))}>
                        <QrCode size={16} />扫码录入
                      </button>
                    </div>
                    <button type="button" class="btn-text" style={{ marginTop: 8 }} onClick={() => { setAcctOpen(true); setAcctPlatform('sf') }}>
                      登录顺丰账号自动提取静态段
                    </button>
                  </div>
                )}
              </>
            ) : idKind === 'pdd' ? (
              <PddIdentityCard
                connected={pddConnected}
                accountKey={`${accounts.pickup?.pdd?.userId || ''}:${accounts.pickup?.pdd?.nickname || ''}`}
                onLoginClick={() => setPddLoginOpen(true)}
                onToast={onToast}
              />
            ) : !tbConnected ? (
              <div class="id-setup-card">
                <div class="id-setup-head">
                  <QrCode size={20} />
                  <div>
                    <strong>登录淘宝后自动出码</strong>
                    <p>使用手机 4 位短信验证码登录同一淘宝账号，即可直出「菜鸟驿站出库条码」与「淘宝取件二维码」，并自动同步全部待取包裹。</p>
                  </div>
                </div>
                <button type="button" class="btn primary full" onClick={() => setAcctOpen(true)}>
                  <UserCheck size={16} />手机号短信登录淘宝 / 菜鸟
                </button>
              </div>
            ) : (
              <div class="id-pass-card">
                <div class="id-pass-head">
                  <div>
                    <span class="id-pass-tag">{idKind === 'cainiao' ? '菜鸟驿站出库码' : '淘宝取件身份码'}</span>
                    <strong>{idKind === 'cainiao' ? '出库仪扫此条码一次取走全部包裹' : '菜鸟/淘宝扫码核验身份'}</strong>
                  </div>
                  <button type="button" class="icon-circle" onClick={() => fetchIdentity(idKind)} disabled={idLoading} aria-label="刷新身份码">
                    <RefreshCw size={17} class={idLoading ? 'spin' : ''} />
                  </button>
                </div>

                {idLoading && !idData ? (
                  <div class="pass-scan-surface lg loading">
                    <Loader2 size={24} class="spin" />
                    <span>正在向官方获取动态身份码…</span>
                  </div>
                ) : idError ? (
                  <div class="id-error-box">
                    <p>{idError}</p>
                    <button type="button" class="btn soft sm" onClick={() => fetchIdentity(idKind)}>重试获取</button>
                  </div>
                ) : idData ? (
                  <>
                    <div class="pass-scan-surface lg">
                      {idData.type === 'qr' ? <QrSvg value={idData.content} size={212} /> : <BarcodeSvg value={idData.content} tall />}
                      <strong class="pass-scan-text mono">{idData.content}</strong>
                    </div>
                    <div class="id-ttl-bar"><i style={{ transform: `scaleX(${(remainPct / 100).toFixed(3)})` }} /></div>
                    <div class="id-pass-foot">
                      <span>{remainSec > 0 ? `有效倒计时 ${remainSec} 秒` : '已到期，请点击刷新'}</span>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button type="button" class="btn soft sm" onClick={() => fetchIdentity(idKind)} disabled={idLoading}>
                          <RefreshCw size={13} />刷新
                        </button>
                        <button
                          type="button"
                          class="btn primary sm"
                          onClick={() => setBrightPass({
                            title: idData.label,
                            subtitle: '请调高屏幕亮度对准驿站高拍仪',
                            code: idData.content,
                            type: idData.type,
                          })}
                        >
                          <Maximize2 size={13} />全屏亮码
                        </button>
                      </div>
                    </div>
                  </>
                ) : null}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 手动添码弹层 */}
      <BottomSheet open={manualOpen} title="手动添加取件码" onClose={() => setManualOpen(false)}>
        <form onSubmit={saveManual} noValidate>
          <div class="field">
            <label>取件码 *</label>
            <input value={manualCode} onInput={e => setManualCode((e.target as HTMLInputElement).value)} placeholder="如 12-3-4088 或 A-204" autoFocus />
          </div>
          <div class="field-grid">
            <div class="field">
              <label>驿站 / 货架地点</label>
              <input value={manualStation} onInput={e => setManualStation((e.target as HTMLInputElement).value)} placeholder="如 东校区菜鸟驿站" />
            </div>
            <div class="field">
              <label>快递公司</label>
              <input value={manualCarrier} onInput={e => setManualCarrier((e.target as HTMLInputElement).value)} placeholder="中通 / 顺丰 / 圆通…" />
            </div>
          </div>
          <div class="field">
            <label>运单号（选填）</label>
            <input value={manualWaybill} onInput={e => setManualWaybill((e.target as HTMLInputElement).value)} placeholder="可选，用于对照核对" />
          </div>
          <button type="submit" class="btn primary full">保存到待取列表</button>
        </form>
      </BottomSheet>

      {/* 批量短信识别弹层 */}
      <BottomSheet open={batchOpen} title="批量识别取件短信" onClose={() => setBatchOpen(false)}>
        <p style={{ margin: '0 0 10px', fontSize: 13, color: 'var(--ink-mid)', lineHeight: 1.6 }}>
          一次粘贴多条取件短信（按换行分隔），自动过滤登录验证码短信，最多识别 30 条，仅保存在本机。
        </p>
        <div class="field">
          <textarea rows={6} value={batchText} onInput={e => setBatchText((e.target as HTMLTextAreaElement).value)} placeholder="粘贴多条取件短信，每条一行…" />
        </div>
        <button type="submit" class="btn primary full" disabled={!batchText.trim()} onClick={importBatchSms}>
          识别并加入待取列表
        </button>
      </BottomSheet>

      {/* 淘宝 / 菜鸟 / 顺丰 / 拼多多账号管理弹层 */}
      <BottomSheet
        open={acctOpen}
        title={acctPlatform === 'taobao' ? '淘宝 / 菜鸟账号' : acctPlatform === 'sf' ? '顺丰速运账号' : '拼多多（多多驿站）'}
        onClose={() => { setAcctOpen(false); setSwitchingTb(false) }}
      >
        <div class="acct-plat-tabs" role="tablist" aria-label="快递平台">
          {([
            ['taobao', '淘宝 / 菜鸟'],
            ['sf', '顺丰'],
            ['pdd', '拼多多'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={acctPlatform === key}
              class={`acct-plat-tab ${acctPlatform === key ? 'active' : ''}`}
              onClick={() => setAcctPlatform(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {acctPlatform === 'sf' ? (
          <SfHub
            accounts={accounts}
            session={session}
            sfSeg={sfSeg}
            onSaveSfSeg={persistSfSeg}
            onAccountsChange={onAccountsChange}
            onRefreshParcels={syncConnectedParcels}
            onToast={onToast}
          />
        ) : acctPlatform === 'pdd' ? (
          <PddAccountCard
            accounts={accounts}
            session={session}
            onAccountsChange={acc => { onAccountsChange(acc) }}
            onSynced={syncConnectedParcels}
            onToast={onToast}
          />
        ) : tbConnected && !switchingTb ? (
          <div class="pickup-acct-connected">
            <div class="pac-row">
              <span class="pac-dot" />
              <div style={{ flex: 1 }}>
                <strong>淘宝 / 菜鸟驿站已连接</strong>
                <small>{accounts.pickup?.taobao?.nick || maskPhone(accounts.pickup?.taobao?.mobile) || '会话有效'} · 会话加密保存于服务端</small>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 14 }}>
              <button type="button" class="btn primary" disabled={syncing || authBusy} onClick={() => { setAcctOpen(false); syncTaobaoPackages() }}>
                <RefreshCw size={15} />立即同步包裹
              </button>
              <button type="button" class="btn danger" disabled={authBusy} onClick={() => { logoutTaobao(); setSwitchingTb(false) }}>
                <LogOut size={15} />退出账号
              </button>
            </div>
            <div style={{ marginTop: 10, textAlign: 'center' }}>
              <button type="button" class="btn-text" disabled={authBusy} onClick={() => { setSwitchingTb(true); setTbSms(''); setTbChoices([]) }}>
                切换淘宝账号（登录新账号替换当前）
              </button>
            </div>
          </div>
        ) : tbChoices.length > 0 ? (
          <div>
            <p style={{ margin: '0 0 12px', fontSize: 13.5, color: 'var(--ink-mid)' }}>
              该手机号绑定了多个淘宝账号，请选择要用于取件的账号：
            </p>
            <div class="group-card">
              {tbChoices.map((c, index) => (
                <button key={c.uniqId} type="button" class="group-row" disabled={authBusy} onClick={() => pickTaobaoAccount(c.uniqId)}>
                  <div class="body">
                    <strong>{c.nick || `淘宝账号 ${index + 1}`} {c.mostFrequent && <span class="pill-badge ok" style={{ marginLeft: 6 }}>常用</span>}</strong>
                    {c.lastActiveTime && <small>最近活跃 {c.lastActiveTime}</small>}
                  </div>
                  <span class="btn soft sm">选择</span>
                </button>
              ))}
            </div>
            <button type="button" class="btn-text" disabled={authBusy} onClick={() => setTbChoices([])}>返回手机号短信登录</button>
          </div>
        ) : (
          <div>
            <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--ink-mid)', lineHeight: 1.6 }}>
              支持用 <strong>淘宝手机号 4 位短信验证码</strong> 直连菜鸟驿站，自动同步待取包裹取件码并实时生成出库条码 / 身份二维码。泥石仅加密保存登录态，不保存密码。
            </p>
            {!cookieMode ? (
              <form onSubmit={submitTaobaoLogin} noValidate>
                <div class="field">
                  <label>淘宝绑定手机号</label>
                  <input type="tel" autoComplete="tel" value={tbPhone} onInput={e => setTbPhone((e.target as HTMLInputElement).value)} placeholder="11 位手机号" />
                </div>
                <div class="field">
                  <label>4 位短信验证码</label>
                  <div class="captcha-row">
                    <input inputMode="numeric" autoComplete="one-time-code" value={tbSms} onInput={e => setTbSms((e.target as HTMLInputElement).value)} placeholder="4 位数字码" />
                    <button type="button" class="btn soft sm" style={{ height: 44, flexShrink: 0 }} onClick={sendTaobaoSms} disabled={authBusy}>
                      {tbSmsSent ? '重新发送' : '获取验证码'}
                    </button>
                  </div>
                </div>
                <button type="submit" class="btn primary full" disabled={authBusy || !tbSms.trim()}>
                  {authBusy ? <><Loader2 size={16} class="spin" />正在验证…</> : '登录并同步菜鸟包裹'}
                </button>
                <div style={{ textAlign: 'center', marginTop: 12 }}>
                  <button type="button" class="btn-text" onClick={() => setCookieMode(true)}>
                    <KeyRound size={13} />遇到风控？改用淘宝 Cookie 导入
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={importTaobaoCookie} noValidate>
                <div class="field">
                  <label>粘贴淘宝网页登录 Cookie（需含 cookie2 与 unb）</label>
                  <textarea
                    rows={4}
                    value={rawCookie}
                    onInput={e => setRawCookie((e.target as HTMLTextAreaElement).value)}
                    placeholder="cookie2=...; unb=...; _m_h5_tk=..."
                  />
                </div>
                <button type="submit" class="btn primary full" disabled={authBusy || !rawCookie.trim()}>
                  {authBusy ? <><Loader2 size={16} class="spin" />正在校验…</> : '验证并连接账号'}
                </button>
                <div style={{ textAlign: 'center', marginTop: 10 }}>
                  <button type="button" class="btn-text" onClick={() => setCookieMode(false)}>返回手机号短信登录</button>
                </div>
              </form>
            )}
          </div>
        )}
        {switchingTb && (
          <div style={{ marginTop: 8 }}>
            <button type="button" class="btn-text" onClick={() => setSwitchingTb(false)}>返回当前账号</button>
          </div>
        )}
      </BottomSheet>

      <PddLoginModal
        open={pddLoginOpen}
        onClose={() => setPddLoginOpen(false)}
        onConnected={acc => { onAccountsChange(acc) }}
        onToast={onToast}
      />
      <BottomSheet
        open={Boolean(detailSheet)}
        title={detailSheet?.item.station || '包裹物流轨迹'}
        onClose={() => setDetailSheet(null)}
      >
        {detailSheet && (
          detailSheet.loading ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '28px 0', color: 'var(--ink-mid)' }}>
              <Loader2 size={18} class="spin" />正在拉取驿站轨迹…
            </div>
          ) : detailSheet.err ? (
            <p style={{ color: 'var(--danger)', fontSize: 13.5 }}>{detailSheet.err}</p>
          ) : detailSheet.data ? (
            <div class="track-sheet">
              <div class="track-head">
                <strong>{detailSheet.data.courier}</strong>
                <span>{detailSheet.data.trackingNo}</span>
                {detailSheet.data.statusDesc && <em>{detailSheet.data.statusDesc}</em>}
              </div>
              <div class="track-timeline">
                {detailSheet.data.tracks.map((t, i) => (
                  <div key={i} class={`track-node ${i === 0 ? 'latest' : ''}`}>
                    <i />
                    <div>
                      <strong>{t.opName || '物流更新'}</strong>
                      {t.description && <p>{t.description}</p>}
                      {t.opTime && <small>{t.opTime}</small>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null
        )}
      </BottomSheet>

      {/* 全屏高亮度扫码展示层 */}
      {brightPass && brightCode && (
          <div class="bright-pass-overlay" role="dialog" aria-modal="true" aria-label={brightPass.title}>
          <div class="bright-pass-card">
            <div class="bright-pass-top">
              <div>
                <strong>{brightPass.title}</strong>
                <span>{brightPass.subtitle}</span>
              </div>
              <button type="button" class="bright-pass-close" onClick={() => setBrightPass(null)} aria-label="关闭全屏亮码">
                <X size={20} />
              </button>
            </div>
            <div class="bright-pass-code">
              {brightPass.type === 'qr' ? <QrSvg value={brightCode} size={248} /> : <BarcodeSvg value={brightCode} tall />}
            </div>
            <div class="bright-pass-val selectable">{brightCode}</div>
            <p class="bright-pass-tip">请适当调高手机亮度，对准驿站高拍仪或扫码枪</p>
          </div>
        </div>
      )}
    </div>
  )
}
