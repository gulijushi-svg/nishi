import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  Check, Copy, ExternalLink, Keyboard, Loader2, QrCode, RefreshCw,
  Star, WashingMachine,
} from 'lucide-preact'
import { api } from '../api'
import { getWashPayLaunch, isWashExpiredStatus, isWashPaidStatus, washOrderStatusText } from '../washPay'
import { BottomSheet } from '../components/BottomSheet'
import { Segmented, SubHeader, maskPhone } from '../components/Primitives'
import {
  getPendingWashTrade, getWashSession, isTimedWashCategory, isWashDeviceFree, supportsWashAddons,
} from '../directClients'
import type { AccountsSummary, AppState } from '../types'
import '../styles/wash.css'

// ==================== 2. 校园自助洗衣（企鹅科技） ====================
interface WashOrderItem {
  id: string
  orderNo: string
  orderStatus: number
  createTime: string
  payPrice: string
  machineName: string
  machineFunctionName: string
}
export interface WashHomeData {
  user: { id: string; phone: string; balance: string }
  devices: { goodsId: number; goodsName: string; orgName: string; workStatus: number }[]
  orders: WashOrderItem[]
  orderHasMore?: boolean
  ordersError?: string | null
  ordersLoaded?: boolean
}
interface PendingWashRecord {
  id: string
  phoneKey?: string
  device?: string | number
  references: string[]
  createdAt?: number | string
  stage?: string
}
interface PendingWashState {
  record: PendingWashRecord | null
  unavailable: boolean
  canConfirmMissing: boolean
  rows: WashOrderItem[]
  matched: WashOrderItem[]
}

interface WashTimeTier { minutes: number; price: string; enabled: boolean }
interface WashSkuItem {
  skuId: number
  name: string
  price: string
  unit: string
  feature: string
  stockState: number | null
  portAvailable?: boolean
  timeTiers?: WashTimeTier[]
  isAddon?: boolean
  attach?: number
}
interface WashOfficialAddon {
  goodsId: string
  skuId: string
  name: string
  price: string
  feature: string
  description: string
  copies: number
  copyCount: number
}
interface WashInspectData {
  detail: {
    goodsId: number
    name: string
    orgName: string
    soldState: number
    categoryCode?: string
    orgId?: string
  }
  skus: WashSkuItem[]
  addons?: WashOfficialAddon[]
}

function isSkuAvailable(s: WashSkuItem): boolean {
  if (s.portAvailable === false) return false
  if (s.stockState !== null && s.stockState !== undefined && Number(s.stockState) !== 1) return false
  return true
}

function lowestEnabledTier(tiers: WashTimeTier[]): WashTimeTier | undefined {
  const enabled = tiers.filter(t => t.enabled)
  return [...enabled].sort((a, b) => a.minutes - b.minutes)[0]
}

function formatMoney(v: string): string {
  const text = String(v || '').trim()
  if (!text) return '--'
  const n = Number(text)
  return Number.isFinite(n) ? String(n) : text
}

function categoryLabel(code?: string): string {
  const c = String(code || '00')
  if (c === '02') return '烘干机'
  if (c === '03') return '吹风机'
  if (c === '01') return '洗鞋机'
  return '洗衣机'
}

export function WashPage({
  state,
  accounts,
  washHome,
  onWashHomeChange,
  onAccountsChange,
  onToggleStar,
  onOpenScanner,
  onBack,
  onToast,
}: {
  state: AppState
  accounts: AccountsSummary
  washHome: WashHomeData | null
  onWashHomeChange: (d: WashHomeData | null) => void
  onAccountsChange: (acc: AccountsSummary) => void
  onToggleStar: (goodsId: number) => void
  onOpenScanner: (onScan: (code: string) => void) => void
  onBack: () => void
  onToast: (msg: string, err?: boolean) => void
}) {
  const [tab, setTab] = useState<'devices' | 'orders'>('devices')
  const [busy, setBusy] = useState(false)
  const [orderBusy, setOrderBusy] = useState(false)
  const [phone, setPhone] = useState('')
  const [smsCode, setSmsCode] = useState('')
  const [smsSent, setSmsSent] = useState(false)
  const [formError, setFormError] = useState('')
  const [manualOpen, setManualOpen] = useState(false)
  const [manualInput, setManualInput] = useState('')
  const [inspected, setInspected] = useState<WashInspectData | null>(null)
  const [selectedSkuId, setSelectedSkuId] = useState<number | null>(null)
  const [selectedMinutes, setSelectedMinutes] = useState<number | null>(null)
  // 有价加购默认一律不勾选，必须由用户主动点选（与安卓一致）
  const [selectedAddonKeys, setSelectedAddonKeys] = useState<string[]>([])
  const [addonQuantityIdx, setAddonQuantityIdx] = useState<Record<string, number>>({})
  const [selectedAddonSkuIds, setSelectedAddonSkuIds] = useState<number[]>([])
  const [orderDone, setOrderDone] = useState<{
    orderNo: string
    orderId?: string
    prepayParam: string
    label: string
    amount?: string
  } | null>(null)
  const [unpaidBusyId, setUnpaidBusyId] = useState('')
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null)
  const [orderNotice, setOrderNotice] = useState('')
  const [orderIncomplete, setOrderIncomplete] = useState<{ no: string; id: string } | null>(null)
  const [extraOrders, setExtraOrders] = useState<WashOrderItem[]>([])
  const [orderPage, setOrderPage] = useState(1)
  const [extraHasMore, setExtraHasMore] = useState<boolean | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [pendingInfo, setPendingInfo] = useState<PendingWashState | null>(null)
  const [pendingBusy, setPendingBusy] = useState(false)
  const [confirmReleasePending, setConfirmReleasePending] = useState(false)
  const awaitingReturnRef = useRef(false)
  const orderBusyRef = useRef(false)
  const inspectSeqRef = useRef(0)
  const pendingSeqRef = useRef(0)
  const accountsRef = useRef(accounts)
  accountsRef.current = accounts

  // 登录失效时同步把 accounts.wash.connected 复位并清空 washHome，避免卡在死锁界面。
  const handleWashError = (err: unknown, fallback: string): boolean => {
    const e = err as { status?: number; message?: string; washToken?: string } | null
    const msg = e?.message || fallback
    if (e?.status === 401) {
      // 旧会话请求的迟到 401 不应把刚重新登录的新会话在界面上踢下线。
      const currentToken = getWashSession()?.token
      if (e?.washToken && currentToken && e.washToken !== currentToken) {
        onToast(msg, true)
        return true
      }
      if (accountsRef.current.wash.connected || (accountsRef.current.wash as { phone?: string } | undefined)?.phone) {
        onAccountsChange({ ...accountsRef.current, wash: { connected: false } })
      }
      onWashHomeChange(null)
      inspectSeqRef.current += 1
      setInspected(null)
      setOrderDone(null)
      setPendingInfo(null)
    }
    onToast(msg, true)
    return true
  }

  const refreshHome = async () => {
    setBusy(true)
    try {
      const res = await api<WashHomeData>('/api/wash/home')
      onWashHomeChange(res)
    } catch (err) {
      handleWashError(err, '读取洗衣信息失败')
    } finally { setBusy(false) }
  }

  const refreshHomeQuiet = async () => {
    try {
      const res = await api<WashHomeData>('/api/wash/home')
      onWashHomeChange(res)
    } catch { /* 后台刷新失败不覆盖当前提示 */ }
  }

  const refreshPending = async (): Promise<PendingWashState | null> => {
    const seq = ++pendingSeqRef.current
    if (!accountsRef.current.wash.connected) {
      const empty: PendingWashState = { record: null, unavailable: false, canConfirmMissing: false, rows: [], matched: [] }
      if (seq === pendingSeqRef.current) setPendingInfo(empty)
      return empty
    }
    try {
      const res = await api<{
        rows?: WashOrderItem[]
        matched?: WashOrderItem[]
        canConfirmMissing?: boolean
        unavailable?: boolean
      }>('/api/wash/reconcile', {})
      const local = getPendingWashTrade()
      const localRecord = (local.record as PendingWashRecord | null) || null
      const unavailable = Boolean(res?.unavailable || local.unavailable)
      const next: PendingWashState = {
        record: localRecord,
        unavailable,
        canConfirmMissing: Boolean(!unavailable && res?.canConfirmMissing && localRecord),
        rows: Array.isArray(res?.rows) ? res.rows : [],
        matched: Array.isArray(res?.matched) ? res.matched : [],
      }
      if (seq === pendingSeqRef.current) setPendingInfo(next)
      return next
    } catch (err) {
      const local = getPendingWashTrade()
      if ((err as { status?: number })?.status === 401) handleWashError(err, '请先登录校园洗衣账号')
      const fallback: PendingWashState = {
        record: (local.record as PendingWashRecord | null) || null,
        unavailable: true,
        canConfirmMissing: false,
        rows: [],
        matched: [],
      }
      if (seq === pendingSeqRef.current) setPendingInfo(fallback)
      return fallback
    }
  }

  useEffect(() => {
    if (accounts.wash.connected && !washHome) refreshHome()
  }, [accounts.wash.connected])

  useEffect(() => {
    setConfirmReleasePending(false)
    if (accounts.wash.connected) void refreshPending()
    else setPendingInfo({ record: null, unavailable: false, canConfirmMissing: false, rows: [], matched: [] })
  }, [accounts.wash.connected, accounts.wash.phone])

  useEffect(() => {
    setExtraOrders([])
    setOrderPage(1)
    setExtraHasMore(null)
  }, [washHome])

  const sendSms = async () => {
    if (!/^1\d{10}$/.test(phone.trim())) {
      setFormError('请输入 11 位手机号')
      return
    }
    setFormError('')
    setBusy(true)
    try {
      await api('/api/wash/sms', { phone: phone.trim() })
      setSmsSent(true)
      onToast('验证码已发送')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '发送失败', true)
    } finally { setBusy(false) }
  }

  const loginWash = async (e: Event) => {
    e.preventDefault()
    if (!/^1\d{10}$/.test(phone.trim())) {
      setFormError('请输入 11 位手机号')
      return
    }
    if (!smsCode.trim()) {
      setFormError('请输入短信验证码')
      return
    }
    setFormError('')
    setBusy(true)
    try {
      const res = await api<{ accounts: AccountsSummary; data: WashHomeData | null }>('/api/wash/login', {
        phone: phone.trim(), code: smsCode.trim(),
      })
      if (res.accounts) onAccountsChange({ ...res.accounts, wash: { ...res.accounts.wash, connected: true, phone: res.accounts.wash?.phone || phone.trim() } })
      else onAccountsChange({ ...accounts, wash: { connected: true, phone: phone.trim() } })
      if (res.data) onWashHomeChange(res.data)
      onToast('校园洗衣登录成功')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '登录失败', true)
    } finally { setBusy(false) }
  }

  const logout = async () => {
    try {
      const res = await api<{ accounts: AccountsSummary }>('/api/wash/logout', {})
      onAccountsChange(res.accounts || { ...accounts, wash: { connected: false } })
    } catch {
      onAccountsChange({ ...accounts, wash: { connected: false } })
    }
    onWashHomeChange(null)
    onToast('已退出洗衣账号')
  }

  const resetSkuSelection = () => {
    setSelectedSkuId(null)
    setSelectedMinutes(null)
    setSelectedAddonKeys([])
    setAddonQuantityIdx({})
    setSelectedAddonSkuIds([])
  }

  const paymentBlocked = Boolean(pendingInfo?.record || pendingInfo?.unavailable)

  const inspect = async (input: string) => {
    if (!input.trim()) return onToast('请输入洗衣机编号或二维码链接', true)
    if (paymentBlocked || getPendingWashTrade().record || getPendingWashTrade().unavailable) {
      setTab('orders')
      onToast('请先核对上一笔待确认洗衣订单，勿重复下单', true)
      return
    }
    const seq = ++inspectSeqRef.current
    setOrderNotice('')
    setBusy(true)
    try {
      const res = await api<WashInspectData>('/api/wash/inspect', { input: input.trim() })
      if (seq !== inspectSeqRef.current) return
      setManualOpen(false)
      setManualInput('')
      setOrderDone(null)
      resetSkuSelection()
      setInspected(res)
    } catch (err) {
      if (seq === inspectSeqRef.current) handleWashError(err, '未识别到设备')
    } finally {
      if (seq === inspectSeqRef.current) setBusy(false)
    }
  }

  const mainSkus = useMemo(
    () => (inspected?.skus || []).filter(s => !s.isAddon),
    [inspected],
  )
  const addonSkus = useMemo(
    () => (inspected?.skus || []).filter(s => s.isAddon),
    [inspected],
  )
  const selectedSku = useMemo(
    () => mainSkus.find(s => s.skuId === selectedSkuId) || null,
    [mainSkus, selectedSkuId],
  )

  const selectSku = (s: WashSkuItem) => {
    if (!isSkuAvailable(s) || busy || orderBusy) return
    setSelectedSkuId(s.skuId)
    const tiers = s.timeTiers || []
    const timed = tiers.length > 0 || isTimedWashCategory(inspected?.detail.categoryCode)
    if (timed) {
      setSelectedMinutes(prev => (
        prev !== null && tiers.some(t => t.minutes === prev && t.enabled) ? prev : null
      ))
    } else {
      setSelectedMinutes(null)
    }
  }

  const categoryCode = inspected?.detail.categoryCode
  const selectedTiers = selectedSku?.timeTiers || []
  const skuNeedsTier = Boolean(selectedSku) && (selectedTiers.length > 0 || isTimedWashCategory(categoryCode))
  const selectedTier = selectedSku && skuNeedsTier
    ? selectedTiers.find(t => t.minutes === selectedMinutes && t.enabled)
    : undefined
  const canConfirmOrder = Boolean(
    selectedSku && selectedSku.skuId > 0 && isSkuAvailable(selectedSku) && (!skuNeedsTier || selectedTier),
  )

  // 官方加购（attachList/v3）：按名称分组，组内按份数 copyCount 升序，对应 1份/2份 档位
  const officialAddonGroups = useMemo(() => {
    const map = new Map<string, WashOfficialAddon[]>()
    for (const a of inspected?.addons || []) {
      const arr = map.get(a.name) || []
      arr.push(a)
      map.set(a.name, arr)
    }
    return [...map.entries()]
      .map(([name, variants]) => ({
        name,
        variants: [...variants].sort((a, b) => a.copyCount - b.copyCount),
      }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  }, [inspected])
  const fallbackSkuAddons = useMemo(
    () => addonSkus.filter(s => isSkuAvailable(s) && s.skuId !== selectedSkuId),
    [addonSkus, selectedSkuId],
  )
  const addonsSupportedForSku = Boolean(selectedSku && !skuNeedsTier && supportsWashAddons(selectedSku))
  const showAddonSection = officialAddonGroups.length > 0 || fallbackSkuAddons.length > 0

  const chosenOfficialAddons = addonsSupportedForSku
    ? selectedAddonKeys.map((name) => {
      const group = officialAddonGroups.find(g => g.name === name)
      if (!group || !group.variants.length) return null
      const idx = Math.min(Math.max(0, addonQuantityIdx[name] ?? 0), group.variants.length - 1)
      return group.variants[idx]
    }).filter((a): a is WashOfficialAddon => Boolean(a))
    : []
  const chosenSkuAddons = addonsSupportedForSku
    ? fallbackSkuAddons.filter(a => selectedAddonSkuIds.includes(a.skuId))
    : []
  const addonExtra = [...chosenOfficialAddons.map(a => a.price), ...chosenSkuAddons.map(a => a.price)]
    .reduce((sum, p) => sum + (Number(p) || 0), 0)

  const basePrice = selectedSku
    ? (selectedTier ? Number(selectedTier.price) : (skuNeedsTier ? null : Number(selectedSku.price)))
    : null
  const confirmPrice = basePrice !== null && Number.isFinite(basePrice)
    ? String(Math.round((basePrice + addonExtra) * 100) / 100)
    : null

  const toggleOfficialAddon = (name: string) => {
    if (!addonsSupportedForSku || orderBusy) return
    setSelectedAddonKeys(prev => prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name])
  }
  const stepOfficialAddon = (name: string, delta: number, max: number) => {
    if (!addonsSupportedForSku || orderBusy) return
    setAddonQuantityIdx(prev => ({ ...prev, [name]: Math.min(max, Math.max(0, (prev[name] ?? 0) + delta)) }))
  }
  const toggleSkuAddon = (skuId: number) => {
    if (!addonsSupportedForSku || orderBusy) return
    setSelectedAddonSkuIds(prev => prev.includes(skuId) ? prev.filter(id => id !== skuId) : [...prev, skuId])
  }

  const createOrder = async () => {
    if (orderBusyRef.current || busy || paymentBlocked || orderBusy) return
    if (paymentBlocked || getPendingWashTrade().record || getPendingWashTrade().unavailable) {
      onToast('请先核对上一笔待确认洗衣订单，勿重复下单', true)
      return
    }
    if (!inspected || !selectedSku || !canConfirmOrder) return
    orderBusyRef.current = true
    const sku = selectedSku
    const goodsId = inspected.detail.goodsId
    setOrderBusy(true)
    setBusy(true)
    try {
      const minutes = skuNeedsTier && selectedTier ? selectedTier.minutes : undefined
      const addonLabels = [
        ...chosenOfficialAddons.map(a => `${a.name}×${a.copyCount}份`),
        ...chosenSkuAddons.map(a => a.name),
      ]
      const res = await api<{ orderNo: string; orderId?: string; prepayParam: string }>('/api/wash/order', {
        goodsId,
        skuId: sku.skuId,
        skuName: sku.name,
        ...(minutes ? { minutes } : {}),
        categoryCode: categoryCode || '00',
        orgId: inspected.detail.orgId || '',
        ...(chosenSkuAddons.length ? { addonSkuIds: chosenSkuAddons.map(a => a.skuId) } : {}),
        ...(chosenOfficialAddons.length ? { officialAddonSkuIds: chosenOfficialAddons.map(a => a.skuId) } : {}),
      })
      awaitingReturnRef.current = false
      setOrderDone({
        ...res,
        label: [
          `${sku.name}${minutes ? ` · ${minutes} 分钟` : ''}`,
          ...(addonLabels.length ? [`加购：${addonLabels.join('、')}`] : []),
        ].join(' · '),
        amount: confirmPrice || undefined,
      })
      await Promise.all([refreshHomeQuiet(), refreshPending()])
    } catch (err) {
      const e = err as {
        code?: number
        message?: string
        data?: { incompleteOrderNo?: unknown; incompleteOrderId?: unknown }
        orderCreated?: boolean
        orderNo?: string
      }
      const code = e?.code
      const errMsg = e?.message || '下单失败'
      if (code === 2128) {
        const incompleteNo = String(e.data?.incompleteOrderNo || e.data?.incompleteOrderId || '').trim()
        const incompleteId = String(e.data?.incompleteOrderId || '').trim()
        setOrderIncomplete({ no: incompleteNo, id: incompleteId })
        setOrderNotice(
          incompleteNo
            ? `你有一笔待支付的洗衣订单（单号 ${incompleteNo}）还没处理，请在下方完成付款或取消后再下单。`
            : (errMsg || '你有一笔待支付的洗衣订单还没处理，请在下方完成付款或取消后再下单。'),
        )
        setInspected(null)
        setOrderDone(null)
        setTab('orders')
        await refreshHomeQuiet()
        void refreshPending()
        onToast(errMsg, true)
      } else {
        const pendingNow = await refreshPending()
        await refreshHomeQuiet()
        const createdNo = String(e?.orderNo || '').trim()
        if (pendingNow?.record || pendingNow?.unavailable || e?.orderCreated || createdNo) {
          setTab('orders')
          setInspected(null)
          setOrderDone(null)
          setOrderNotice(
            e?.orderCreated || createdNo
              ? `订单${createdNo ? ` ${createdNo}` : ''}已创建，但支付参数获取失败（${errMsg}）。请先在下方完成付款或取消订单，切勿重复下单。`
              : `下单或支付结果未确认，请先核对历史订单，勿重复下单（${errMsg}）`,
          )
          onToast(
            e?.orderCreated || createdNo
              ? `订单已创建但获取支付参数失败${createdNo ? `（${createdNo}）` : ''}，请到历史订单核对`
              : errMsg || '下单结果未确认，请先核对历史订单',
            true,
          )
        } else if ((err as { status?: number })?.status === 401) {
          handleWashError(err, '下单失败')
        } else {
          // 未生成待核对账本的前置校验失败（如 SKU 已失效）：保持 SKU 弹层可用，给出明确原因且不显示幽灵拦截横幅。
          const msg = errMsg || '下单失败，请刷新后重试'
          setOrderNotice(msg)
          onToast(msg, true)
        }
      }
    } finally {
      orderBusyRef.current = false
      setOrderBusy(false)
      setBusy(false)
    }
  }

  const payExistingOrder = async (o: WashHomeData['orders'][number]) => {
    if (unpaidBusyId || busy) return
    const idKey = o.id || o.orderNo
    setUnpaidBusyId(idKey)
    try {
      const res = await api<{ orderNo: string; prepayParam: string }>('/api/wash/prepay', { orderNo: o.orderNo || o.id })
      awaitingReturnRef.current = false
      setOrderDone({
        ...res,
        label: `${o.machineName || '洗护订单'}${o.machineFunctionName ? ` · ${o.machineFunctionName}` : ''}`,
        amount: o.payPrice || undefined,
      })
      void refreshPending()
    } catch (err) {
      handleWashError(err, '获取支付参数失败')
    } finally {
      setUnpaidBusyId('')
    }
  }

  const cancelExistingOrder = async (o: WashHomeData['orders'][number]) => {
    const idKey = o.id || o.orderNo
    if (confirmCancelId !== idKey) {
      setConfirmCancelId(idKey)
      window.setTimeout(() => setConfirmCancelId(cur => (cur === idKey ? null : cur)), 4000)
      return
    }
    setConfirmCancelId(null)
    if (unpaidBusyId || busy) return
    setUnpaidBusyId(idKey)
    try {
      await api('/api/wash/cancel', { orderId: o.id || o.orderNo })
      onToast('订单已取消')
      await refreshHome()
      await refreshPending()
    } catch (err) {
      handleWashError(err, '取消订单失败')
    } finally {
      setUnpaidBusyId('')
    }
  }

  const closeInspect = () => {
    if (orderBusyRef.current) return
    inspectSeqRef.current += 1
    setInspected(null)
    setOrderDone(null)
    awaitingReturnRef.current = false
    resetSkuSelection()
  }

  const loadMoreOrders = async () => {
    if (loadingMore || busy) return
    const hasMore = extraHasMore ?? (washHome?.orderHasMore ?? ((washHome?.orders?.length || 0) >= 20))
    if (!hasMore) return
    setLoadingMore(true)
    try {
      const nextPage = orderPage + 1
      const res = await api<{ orders?: WashOrderItem[]; orderHasMore?: boolean }>('/api/wash/orders', { page: nextPage })
      const items = Array.isArray(res.orders) ? res.orders : []
      setExtraOrders(prev => {
        const seen = new Set(prev.map(o => o.id || o.orderNo))
        const merged = [...prev]
        for (const o of items) {
          const key = o.id || o.orderNo
          if (seen.has(key)) continue
          seen.add(key)
          merged.push(o)
        }
        return merged
      })
      setOrderPage(nextPage)
      setExtraHasMore(Boolean(res.orderHasMore) && items.length > 0)
    } catch (err) {
      handleWashError(err, '加载更多订单失败')
    } finally {
      setLoadingMore(false)
    }
  }

  const pendingRowForRef = (refs: string[]): WashOrderItem | undefined => {
    for (const ref of refs) {
      const hit = pendingInfo?.rows.find(r => r.id === ref || r.orderNo === ref)
      if (hit) return hit
    }
    return undefined
  }

  const pendingRecord = pendingInfo?.record || null
  const pendingRefs = (pendingRecord?.references || []).map(String).filter(Boolean)
  const pendingMatchedRow = pendingRecord ? pendingRowForRef(pendingRefs) : undefined
  const pendingOrderNo = String(pendingMatchedRow?.orderNo || pendingRefs[0] || '').trim()
  const pendingCancelKey = 'pending-cancel:' + String(pendingMatchedRow?.id || pendingMatchedRow?.orderNo || pendingOrderNo || '')
  const showUnreadableRelease = Boolean(pendingInfo?.unavailable && (!pendingRecord || !pendingInfo?.canConfirmMissing))
  const showPendingPayCancel = Boolean(pendingMatchedRow && Number(pendingMatchedRow.orderStatus) === 0)

  const payPendingOrder = async () => {
    if (unpaidBusyId || busy || pendingBusy) return
    const matchedRow = pendingMatchedRow
    if (!matchedRow) {
      onToast('暂未在最近订单中找到该订单，请先点击「刷新核对」或在「历史订单」中核对', true)
      return
    }
    const orderNo = String(matchedRow.orderNo || matchedRow.id || '').trim()
    if (!orderNo) {
      onToast('暂未在最近订单中找到该订单，请先点击「刷新核对」或在「历史订单」中核对', true)
      return
    }
    setUnpaidBusyId(`pending:${orderNo}`)
    try {
      const res = await api<{ orderNo: string; prepayParam: string }>('/api/wash/prepay', { orderNo })
      awaitingReturnRef.current = false
      setOrderDone({
        ...res,
        orderNo: res.orderNo || orderNo,
        label: `${matchedRow.machineName || '洗护订单'}${matchedRow.machineFunctionName ? ` · ${matchedRow.machineFunctionName}` : ''}`,
        amount: matchedRow.payPrice || undefined,
      })
      void refreshPending()
    } catch (err) {
      handleWashError(err, '获取支付参数失败')
    } finally {
      setUnpaidBusyId('')
    }
  }

  const cancelPendingOrder = async () => {
    const matchedRow = pendingMatchedRow
    if (!matchedRow || Number(matchedRow.orderStatus) !== 0) {
      onToast('订单状态已变化或暂未匹配到订单，请先点击「刷新核对」', true)
      return
    }
    const orderId = String(matchedRow.id || matchedRow.orderNo || '').trim()
    const key = pendingCancelKey
    if (!orderId) return onToast('暂未查到对应订单号，请先刷新核对', true)
    if (confirmCancelId !== key) {
      setConfirmCancelId(key)
      window.setTimeout(() => setConfirmCancelId(cur => (cur === key ? null : cur)), 4000)
      return
    }
    setConfirmCancelId(null)
    if (unpaidBusyId || busy) return
    setUnpaidBusyId(key)
    try {
      await api('/api/wash/cancel', { orderId })
      onToast('订单已取消')
      await refreshHomeQuiet()
      await refreshPending()
    } catch (err) {
      handleWashError(err, '取消订单失败')
    } finally {
      setUnpaidBusyId('')
    }
  }

  const releaseMissingPending = async () => {
    const record = pendingInfo?.record
    if (!record || !pendingInfo?.canConfirmMissing || pendingBusy) return
    if (!confirmReleasePending) {
      setConfirmReleasePending(true)
      return
    }
    setConfirmReleasePending(false)
    setPendingBusy(true)
    try {
      const res = await api<{ released?: boolean }>('/api/wash/release-pending', { confirm: true, expectedId: record.id })
      onToast(res.released ? '已解除待核对下单限制' : '仍未确认订单已清空，请继续核对历史订单', !res.released)
      await refreshPending()
    } catch (err) {
      handleWashError(err, '解除待核对记录失败')
      await refreshPending()
    } finally {
      setPendingBusy(false)
    }
  }

  const releaseUnreadablePending = async () => {
    if (pendingBusy) return
    if (!confirmReleasePending) {
      setConfirmReleasePending(true)
      return
    }
    setConfirmReleasePending(false)
    setPendingBusy(true)
    try {
      const res = await api<{ released?: boolean }>('/api/wash/release-pending', { confirm: true, clearUnreadable: true })
      onToast(res.released ? '已解除异常待核对记录，可恢复下单' : '上游仍存在未完结订单或核对未通过，暂不解除', !res.released)
      await refreshPending()
      await refreshHomeQuiet()
    } catch (err) {
      handleWashError(err, '解除待核对记录失败')
      await refreshPending()
    } finally {
      setPendingBusy(false)
    }
  }

  // 用户从支付宝收银台返回（页面重新可见）时，自动刷新一次订单状态
  useEffect(() => {
    if (!orderDone) return
    let cooldown = false
    const onVis = () => {
      if (document.visibilityState !== 'visible' || !awaitingReturnRef.current || cooldown) return
      cooldown = true
      window.setTimeout(() => { cooldown = false }, 3000)
      api<WashHomeData>('/api/wash/home').then((fresh) => {
        onWashHomeChange(fresh)
        const found = (fresh.orders || []).find(o =>
          o.orderNo === orderDone.orderNo || o.id === orderDone.orderNo || (orderDone.orderId && o.id === orderDone.orderId))
        if (found && isWashPaidStatus(found.orderStatus)) {
          awaitingReturnRef.current = false
          closeInspect()
          setTab('orders')
          onToast('支付成功！洗护订单已生效')
          void refreshPending()
        } else if (found && isWashExpiredStatus(Number(found.orderStatus))) {
          awaitingReturnRef.current = false
          closeInspect()
          setTab('orders')
          onToast('该订单已超时关闭或已取消，可重新下单', true)
          void refreshPending()
        }
      }).catch(() => { /* 静默，用户仍可手动点刷新 */ })
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [orderDone])

  const sortedDevices = useMemo(() => {
    const list = washHome?.devices || []
    return [...list].sort((a, b) =>
      Number(state.starredWash.includes(b.goodsId)) - Number(state.starredWash.includes(a.goodsId)))
  }, [washHome, state.starredWash])

  const freeCount = sortedDevices.filter(d => isWashDeviceFree(d.workStatus)).length

  const allOrders = useMemo(() => {
    const seen = new Set<string>()
    const out: WashOrderItem[] = []
    for (const o of [...(washHome?.orders || []), ...extraOrders]) {
      const key = o.id || o.orderNo
      if (key && seen.has(key)) continue
      if (key) seen.add(key)
      out.push(o)
    }
    return out
  }, [washHome, extraOrders])
  const hasMoreOrders = extraHasMore ?? (washHome?.orderHasMore ?? ((washHome?.orders?.length || 0) >= 20))
  return (
    <div class="sub-view wash-page">
      <SubHeader title="校园洗衣" onBack={onBack} />
      <div class="sub-pad wash-body">
        {!accounts.wash.connected ? (
          <section class="wash-login-card">
            <div class="wash-login-head">
              <span class="wash-login-icon"><WashingMachine size={27} strokeWidth={2.1} /></span>
              <div>
                <strong>企鹅自助洗衣</strong>
                <p>查看空闲设备，扫码选模式后用支付宝安全付款</p>
              </div>
            </div>
            <form class="wash-login-form" onSubmit={loginWash} noValidate>
              <input
                class="wash-input"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                aria-label="手机号"
                value={phone}
                onInput={e => { setPhone((e.target as HTMLInputElement).value); if (formError) setFormError('') }}
                placeholder="输入手机号"
              />
              <div class="wash-code-field">
                <input
                  class="wash-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  aria-label="短信验证码"
                  value={smsCode}
                  onInput={e => { setSmsCode((e.target as HTMLInputElement).value); if (formError) setFormError('') }}
                  placeholder="短信验证码"
                />
                <button type="button" class="btn soft sm wash-sms-btn" onClick={sendSms} disabled={busy}>
                  获取验证码
                </button>
              </div>
              {formError && <p class="wash-inline-error" role="alert">{formError}</p>}
              <button type="submit" class="btn primary full wash-pay-btn" disabled={busy}>
                {busy ? <><Loader2 size={17} class="spin" />正在登录…</> : '登录校园洗衣'}
              </button>
            </form>
            <p class="wash-login-note">登录状态只保存在这台手机上，泥石服务器不会保存你的洗衣密码或 token。</p>
          </section>
        ) : (
          <>
            <div class="wash-connected-row">
              <span class="wash-connected-left">
                <span class="dot ok" />
                企鹅自助洗衣{accounts.wash.phone || washHome?.user?.phone ? ` · ${maskPhone(accounts.wash.phone || washHome?.user?.phone)}` : ' · 已连接'}
              </span>
              <button type="button" class="btn-text danger" onClick={logout}>退出</button>
            </div>

            {(paymentBlocked || pendingRecord) && (
              <section class="wash-pending-banner" role="alert" aria-label="待核对订单">
                <div class="wash-pending-head">
                  <strong>
                    {showUnreadableRelease
                      ? '无法读取待核对记录，已暂停下单。请先核对历史订单。'
                      : pendingRecord
                        ? `待核对订单 · ${pendingOrderNo || '编号未返回'}${pendingRecord.device ? ` · 设备 ${pendingRecord.device}` : ''}`
                        : '无法安全读取待核对记录，已暂停下单'}
                  </strong>
                  <p>下单已暂停，请先核对订单与支付记录，避免重复付款</p>
                </div>
                <div class="wash-pending-actions">
                  <button
                    type="button"
                    class="btn soft sm"
                    disabled={pendingBusy || busy}
                    onClick={async () => {
                      setPendingBusy(true)
                      const before = Boolean(getPendingWashTrade().record)
                      await refreshPending()
                      const after = Boolean(getPendingWashTrade().record)
                      setPendingBusy(false)
                      if (before && !after) onToast('订单状态已核对')
                      else onToast('已刷新订单核对结果')
                    }}
                  >
                    {pendingBusy ? '核对中…' : '刷新核对'}
                  </button>
                  {showPendingPayCancel && (
                    <>
                      <button
                        type="button"
                        class="btn primary sm"
                        disabled={Boolean(unpaidBusyId) || busy || pendingBusy}
                        onClick={payPendingOrder}
                      >
                        {unpaidBusyId.startsWith('pending:') ? <Loader2 size={14} class="spin" /> : null}去支付
                      </button>
                      <button
                        type="button"
                        class="btn soft sm"
                        disabled={Boolean(unpaidBusyId) || busy || pendingBusy}
                        onClick={cancelPendingOrder}
                      >
                        {confirmCancelId === pendingCancelKey ? '确认取消' : '取消订单'}
                      </button>
                    </>
                  )}
                  {pendingRecord && !showUnreadableRelease && pendingInfo?.canConfirmMissing && (
                    <button
                      type="button"
                      class="btn soft sm"
                      disabled={pendingBusy || busy}
                      onClick={releaseMissingPending}
                    >
                      {confirmReleasePending ? '确认未生成订单' : '已核对，未生成订单'}
                    </button>
                  )}
                  {showUnreadableRelease && (
                    <button
                      type="button"
                      class="btn soft sm"
                      disabled={pendingBusy || busy}
                      onClick={releaseUnreadablePending}
                    >
                      {confirmReleasePending ? '确认解除异常记录' : '读取记录异常，已在官方渠道核对'}
                    </button>
                  )}
                </div>
                {confirmReleasePending && showUnreadableRelease ? (
                  <p class="wash-pending-note">再次点击将请求清除本机异常记录；系统会先实时核对上游订单均已完结（无待支付订单）后才会解除限制，不会取消或退款任何订单。</p>
                ) : confirmReleasePending ? (
                  <p class="wash-pending-note">解除仅清除本机核对提醒，不会取消或退款任何订单；请确认上游确实未生成待支付订单。</p>
                ) : null}
              </section>
            )}

            <Segmented
              value={tab}
              onChange={v => {
                setTab(v)
                if (v !== 'orders') {
                  setOrderNotice('')
                  setOrderIncomplete(null)
                }
              }}
              options={[
                { value: 'devices', label: '空机与扫码', count: freeCount },
                { value: 'orders', label: '历史订单', count: allOrders.length || washHome?.orders?.length || undefined },
              ]}
            />

            {tab === 'devices' ? (
              <>
                <section class="wash-free-hero">
                  <div class="wash-hero-top">
                    <div>
                      <p class="wash-hero-eyebrow">附近与常用洗护设备</p>
                      <div class="wash-hero-count">
                        <span class="wash-hero-num">{freeCount}</span>
                        <span class="wash-hero-unit">台空闲</span>
                      </div>
                      <p class="wash-hero-sub">常用 {sortedDevices.length} 台设备 · 空闲机扫码即用</p>
                    </div>
                    <span class="wash-hero-badge"><WashingMachine size={23} strokeWidth={2} /></span>
                  </div>
                  <div class="wash-hero-actions">
                    <button type="button" class="btn primary wash-hero-cta" onClick={() => onOpenScanner(inspect)} disabled={busy}>
                      <QrCode size={18} />扫码使用洗衣机
                    </button>
                    <button type="button" class="wash-hero-icon" onClick={() => setManualOpen(true)} aria-label="输入设备编号" title="输入设备编号">
                      <Keyboard size={20} />
                    </button>
                    <button type="button" class="wash-hero-icon" onClick={refreshHome} disabled={busy} aria-label="刷新状态" title="刷新状态">
                      <RefreshCw size={19} class={busy ? 'spin' : ''} />
                    </button>
                  </div>
                </section>

                <div class="wash-section-head">
                  <strong>常用与最近使用</strong>
                  <span>{sortedDevices.length ? '星标设备置顶' : '按机身编号或扫码使用'}</span>
                </div>

                {sortedDevices.length ? (
                  <div class="group-card">
                    {sortedDevices.map(dev => {
                      const starred = state.starredWash.includes(dev.goodsId)
                      const isFree = isWashDeviceFree(dev.workStatus)
                      return (
                        <div key={dev.goodsId} class="group-row">
                          <button type="button" class="wash-device-main" onClick={() => inspect(String(dev.goodsId))}>
                            <span class={`wash-device-status ${isFree ? 'free' : 'busy'}`}>
                              <span class="wash-status-dot" />{isFree ? '空闲' : '使用中'}
                            </span>
                            <span class="body">
                              <strong class="wash-device-name">{dev.goodsName}</strong>
                              <small>{dev.orgName || `设备号 ${dev.goodsId}`}</small>
                            </span>
                          </button>
                          <button
                            type="button"
                            class={`star-btn ${starred ? 'on' : ''}`}
                            onClick={() => onToggleStar(dev.goodsId)}
                            aria-label="置顶常用"
                            aria-pressed={starred}
                          >
                            <Star size={18} fill={starred ? 'currentColor' : 'none'} />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <div class="wash-empty-tonal">
                    <WashingMachine size={28} />
                    <span>暂无最近使用记录，点击「扫码使用洗衣机」或右侧键盘图标输入编号</span>
                  </div>
                )}
              </>
            ) : (
              <>
                <div class="wash-section-head wash-orders-head">
                  <strong>历史订单</strong>
                  <button type="button" class="btn soft sm" onClick={refreshHome} disabled={busy} aria-label="刷新订单">
                    {busy ? '刷新中…' : '刷新订单'}
                  </button>
                </div>
                {orderNotice && <div class="wash-inline-error wash-order-notice" role="alert">{orderNotice}</div>}
                {washHome?.ordersError && (
                  <div class="wash-inline-error wash-order-notice" role="alert">
                    订单列表暂未同步成功（{washHome.ordersError}），当前列表可能不是最新，请点击「刷新订单」重试。
                  </div>
                )}
                {allOrders.length ? (
                  <div class="wash-orders">
                    {allOrders.map(o => {
                      const highlighted = Boolean(orderIncomplete && (
                        (orderIncomplete.no && (o.orderNo === orderIncomplete.no || o.id === orderIncomplete.no))
                        || (orderIncomplete.id && o.id === orderIncomplete.id)
                      ))
                      return (
                        <article key={o.id || o.orderNo} class={`wash-order-card ${highlighted ? 'wash-order-highlight' : ''}`}>
                          <div class="wash-order-top">
                            <span class="wash-order-machine">
                              {o.machineName || '自助洗护'}
                              {highlighted && <small class="wash-order-flag">待处理订单</small>}
                            </span>
                            <span class="wash-order-price">¥{o.payPrice || '--'}</span>
                          </div>
                          <div class="wash-order-bottom">
                            <span>{o.machineFunctionName || '洗护订单'} · {o.createTime} · {o.orderNo || o.id}</span>
                            <span class={`wash-order-status ${o.orderStatus === 0 ? 'unpaid' : ''}`}>{washOrderStatusText(o.orderStatus)}</span>
                          </div>
                          {o.orderStatus === 0 && (
                            <div class="wash-order-unpaid-actions">
                              <button
                                type="button"
                                class="btn primary sm"
                                disabled={Boolean(unpaidBusyId) || busy}
                                onClick={() => payExistingOrder(o)}
                              >
                                {unpaidBusyId === (o.id || o.orderNo) ? <Loader2 size={14} class="spin" /> : null}去支付
                              </button>
                              <button
                                type="button"
                                class="btn soft sm"
                                disabled={Boolean(unpaidBusyId) || busy}
                                onClick={() => cancelExistingOrder(o)}
                              >
                                {confirmCancelId === (o.id || o.orderNo) ? '确认取消' : '取消订单'}
                              </button>
                            </div>
                          )}
                        </article>
                      )
                    })}
                  </div>
                ) : <div class="wash-empty-tonal"><WashingMachine size={28} /><span>{washHome?.ordersError ? '订单列表暂未同步成功，请点击「刷新订单」重试，勿重复下单' : '暂无历史洗衣订单'}</span></div>}
                {hasMoreOrders && (
                  <div class="wash-load-more">
                    <button type="button" class="btn soft full" onClick={loadMoreOrders} disabled={loadingMore || busy}>
                      {loadingMore ? '加载中…' : '加载更多'}
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>

      <BottomSheet open={manualOpen} title="输入设备编号" onClose={() => setManualOpen(false)}>
        <div class="field">
          <label>洗衣机编号或二维码链接</label>
          <input value={manualInput} onInput={e => setManualInput((e.target as HTMLInputElement).value)} placeholder="如设备编号或含 nqt= 的二维码链接" />
        </div>
        <button type="button" class="btn primary full wash-pay-btn" disabled={busy} onClick={() => inspect(manualInput)}>
          {busy ? '正在查询…' : '查询洗护模式'}
        </button>
      </BottomSheet>

      <BottomSheet
        open={Boolean(inspected || orderDone)}
        title={orderDone ? '支付宝付款' : (inspected?.detail.name || '选择洗护模式')}
        onClose={closeInspect}
        closeDisabled={orderBusy}
      >
        {orderDone ? (() => {
          const pay = getWashPayLaunch(orderDone.prepayParam)
          const alipayHref = pay.directUrl || pay.tryScheme
          const checkPaid = async () => {
            setBusy(true)
            try {
              const fresh = await api<WashHomeData>('/api/wash/home')
              onWashHomeChange(fresh)
              const found = (fresh.orders || []).find(o =>
                o.orderNo === orderDone.orderNo || o.id === orderDone.orderNo || (orderDone.orderId && o.id === orderDone.orderId))
              if (found && isWashPaidStatus(found.orderStatus)) {
                closeInspect()
                setTab('orders')
                onToast('支付成功！洗护订单已生效')
                void refreshPending()
              } else if (found && isWashExpiredStatus(Number(found.orderStatus))) {
                closeInspect()
                setTab('orders')
                onToast('该订单已超时关闭或已取消，可重新下单', true)
                void refreshPending()
              } else if (fresh.ordersError) {
                onToast('订单列表暂未同步成功，请稍后点击刷新重试，勿重复付款', true)
              } else {
                onToast('暂未查到扣款到账，若刚付款请稍等几秒再刷新；也可稍后在「历史订单 → 待支付」继续付款', true)
              }
            } catch (err) {
              handleWashError(err, '刷新订单状态失败')
            } finally { setBusy(false) }
          }
          return (
            <div class="wash-sheet-body">
              <div class="wash-pay-summary">
                <span class="wash-pay-check"><Check size={20} strokeWidth={2.8} /></span>
                <div>
                  <strong>{orderDone.amount ? `应付 ¥${formatMoney(orderDone.amount)} · 等待支付宝付款` : '订单已生成，等待支付宝付款'}</strong>
                  <p>{orderDone.label}</p>
                  <p>订单号 {orderDone.orderNo}</p>
                </div>
              </div>
              <div class="wash-pay-actions">
                {alipayHref ? (
                  <a
                    href={alipayHref}
                    class="btn primary full wash-pay-btn"
                    onClick={() => { awaitingReturnRef.current = true }}
                  >
                    打开支付宝付款 <ExternalLink size={15} />
                  </a>
                ) : (
                  <div class="wash-inline-error">支付参数无效，请关闭后在「历史订单 → 待支付」重试</div>
                )}
                <button type="button" class="btn soft full wash-pay-btn" onClick={checkPaid} disabled={busy}>
                  {busy ? <Loader2 size={16} class="spin" /> : <RefreshCw size={16} />}我已完成付款 · 刷新订单状态
                </button>
                <button
                  type="button"
                  class="btn soft full wash-pay-btn"
                  onClick={() => { navigator.clipboard?.writeText(orderDone.orderNo); onToast('订单号已复制') }}
                >
                  <Copy size={15} />复制订单号
                </button>
                <div class="wash-pay-guide">
                  <strong>只用支付宝付款。</strong>点上方按钮会打开支付宝收银台；付款或取消后回到泥石校园，本页会自动刷新订单状态。<br />
                  若支付宝未自动弹起收银台，可在支付宝内重新点击一次，或打开「企鹅洗衣/胖乖生活」小程序 → <strong>我的订单 → 待支付</strong> 找到该订单付款；也可以在泥石「历史订单」里继续支付或取消。
                </div>
              </div>
            </div>
          )
        })()
          : inspected && (
            <div class="wash-sheet-body">
              <div class="wash-device-meta">
                <strong>{categoryLabel(inspected.detail.categoryCode)} · {inspected.detail.name}</strong>
                <span>{inspected.detail.orgName || `设备号 ${inspected.detail.goodsId}`}</span>
              </div>

              {mainSkus.length ? (
                <div class="wash-sku-list" role="group" aria-label="洗护模式">
                  {mainSkus.map(s => {
                    const available = isSkuAvailable(s)
                    const tiers = s.timeTiers || []
                    const timedSku = tiers.length > 0 || isTimedWashCategory(categoryCode)
                    const startTier = timedSku ? lowestEnabledTier(tiers) : undefined
                    const active = selectedSkuId === s.skuId
                    return (
                      <button
                        key={s.skuId}
                        type="button"
                        class="wash-sku-option"
                        aria-pressed={active}
                        disabled={!available || orderBusy}
                        onClick={() => selectSku(s)}
                      >
                        <span class="wash-sku-copy">
                          <span class="wash-sku-name">{s.name}</span>
                          <span class="wash-sku-desc">
                            {[s.feature, s.unit].filter(Boolean).join(' · ') || (timedSku ? '按时长计费' : '单次洗护')}
                          </span>
                        </span>
                        {available ? (
                          <span class="wash-sku-price">
                            {startTier ? `¥${formatMoney(startTier.price)} 起` : `¥${formatMoney(s.price)}`}
                          </span>
                        ) : (
                          <span class="wash-sku-price">使用中</span>
                        )}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <div class="wash-empty-tonal"><span>暂未获取到可选洗护模式，请刷新或换一台设备试试</span></div>
              )}

              {showAddonSection && selectedSku && (
                <div class="wash-addons">
                  <p class="wash-addons-title">选配洗涤用品（默认不勾选，随主机一起结算）</p>
                  {!addonsSupportedForSku ? (
                    <p class="wash-addons-note">
                      当前所选为按时长计费或桶自洁/单脱水模式，不附带洗涤用品；选择普通洗衣模式即可选购。
                    </p>
                  ) : (
                    <>
                      {officialAddonGroups.length > 0 ? officialAddonGroups.map((g) => {
                        const checked = selectedAddonKeys.includes(g.name)
                        const maxIdx = Math.max(0, g.variants.length - 1)
                        const idx = Math.min(maxIdx, Math.max(0, addonQuantityIdx[g.name] ?? 0))
                        const current = g.variants[idx]
                        return (
                          <div key={g.name} class={`wash-addon-card ${checked ? 'checked' : ''}`}>
                            <button
                              type="button"
                              class="wash-addon-check"
                              role="checkbox"
                              aria-checked={checked}
                              aria-label={g.name}
                              disabled={orderBusy}
                              onClick={() => toggleOfficialAddon(g.name)}
                            >
                              <span class="wash-addon-box">{checked ? <Check size={13} strokeWidth={3} /> : null}</span>
                              <span class="wash-addon-copy">
                                <strong>{g.name}</strong>
                                <small>{current.description || `${current.copyCount}份`}{current.feature ? ` · ${current.feature}` : ''}</small>
                              </span>
                              <span class="wash-addon-price">¥{formatMoney(current.price)}</span>
                            </button>
                            {g.variants.length > 1 && (
                              <div class="wash-addon-stepper" aria-label={`${g.name}份数`}>
                                <button
                                  type="button"
                                  class="wash-addon-step"
                                  aria-label={`减少${g.name}份数`}
                                  disabled={!checked || idx <= 0 || orderBusy}
                                  onClick={() => stepOfficialAddon(g.name, -1, maxIdx)}
                                >−</button>
                                <span class="wash-addon-count">{current.copyCount} 份</span>
                                <button
                                  type="button"
                                  class="wash-addon-step"
                                  aria-label={`增加${g.name}份数`}
                                  disabled={!checked || idx >= maxIdx || orderBusy}
                                  onClick={() => stepOfficialAddon(g.name, 1, maxIdx)}
                                >+</button>
                              </div>
                            )}
                          </div>
                        )
                      }) : fallbackSkuAddons.map((a) => {
                        const checked = selectedAddonSkuIds.includes(a.skuId)
                        return (
                          <div key={a.skuId} class={`wash-addon-card ${checked ? 'checked' : ''}`}>
                            <button
                              type="button"
                              class="wash-addon-check"
                              role="checkbox"
                              aria-checked={checked}
                              aria-label={a.name}
                              disabled={orderBusy}
                              onClick={() => toggleSkuAddon(a.skuId)}
                            >
                              <span class="wash-addon-box">{checked ? <Check size={13} strokeWidth={3} /> : null}</span>
                              <span class="wash-addon-copy">
                                <strong>{a.name}</strong>
                                <small>{a.feature || a.unit || '洗护用品'}</small>
                              </span>
                              <span class="wash-addon-price">¥{formatMoney(a.price)}</span>
                            </button>
                          </div>
                        )
                      })}
                    </>
                  )}
                </div>
              )}

              {selectedSku && skuNeedsTier && (
                <div class="wash-tiers-box">
                  <p class="wash-tiers-label">选择使用时长</p>
                  {selectedTiers.length ? (
                    <div class="wash-tier-grid" role="group" aria-label="使用时长">
                      {selectedTiers.map(t => (
                        <button
                          key={t.minutes}
                          type="button"
                          class="wash-tier-chip"
                          aria-pressed={selectedMinutes === t.minutes}
                          disabled={!t.enabled || orderBusy}
                          onClick={() => setSelectedMinutes(t.minutes)}
                        >
                          <span class="wash-tier-min">{t.minutes} 分钟</span>
                          <span class="wash-tier-price">¥{formatMoney(t.price)}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p class="wash-inline-error">该设备暂未返回可用时长档，请换一台设备</p>
                  )}
                </div>
              )}

              {paymentBlocked && (
                <div class="wash-inline-error" role="alert">下单已暂停：请先核对历史待确认订单，避免重复下单。</div>
              )}
              {orderNotice && <div class="wash-inline-error wash-order-notice" role="alert">{orderNotice}</div>}

              <div class="wash-sheet-footer">
                <div class="wash-footer-summary">
                  <div class="wash-footer-price">{confirmPrice !== null ? `¥${formatMoney(confirmPrice)}` : '--'}</div>
                  <div class="wash-footer-label">
                    {selectedSku
                      ? [
                          `${selectedSku.name}${selectedTier ? ` · ${selectedTier.minutes} 分钟` : skuNeedsTier ? ' · 请选择时长' : ''}`,
                          ...(chosenOfficialAddons.map(a => `${a.name}×${a.copyCount}`)),
                          ...(chosenSkuAddons.map(a => a.name)),
                        ].join(' + ')
                      : '先选择一项洗护模式'}
                  </div>
                </div>
                <button
                  type="button"
                  class="btn primary full wash-footer-cta"
                  disabled={!canConfirmOrder || busy || orderBusy || paymentBlocked}
                  onClick={createOrder}
                >
                  {orderBusy ? <Loader2 size={17} class="spin" /> : null}
                  {orderBusy ? '下单中…' : '确认下单'}
                </button>
              </div>
            </div>
          )}
      </BottomSheet>
    </div>
  )
}
