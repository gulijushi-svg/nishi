import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  CheckCircle2, Droplets, Keyboard, Loader2, Power, QrCode,
  RefreshCw, ShieldCheck, Star, Zap,
} from 'lucide-preact'
import { api } from '../api'
import { BottomSheet } from '../components/BottomSheet'
import { SubHeader, maskPhone } from '../components/Primitives'
import type { AccountsSummary, AppState } from '../types'
import '../styles/water.css'

// ==================== 1. 校园喝水（慧生活 798） ====================
export interface WaterDevice { id: string; name: string }
interface WaterStatus { link: number; gene: number; offline: boolean; disabled: boolean; available: boolean }

const COOLDOWN_MS = 10_000
const FEEDBACK_MS = 2_500
const SMS_COOLDOWN_MS = 60_000

export function WaterPage({
  state,
  accounts,
  devices,
  onDevicesChange,
  onAccountsChange,
  onToggleStar,
  onOpenScanner,
  onBack,
  onToast,
}: {
  state: AppState
  accounts: AccountsSummary
  devices: WaterDevice[]
  onDevicesChange: (list: WaterDevice[]) => void
  onAccountsChange: (acc: AccountsSummary) => void
  onToggleStar: (id: string) => void
  onOpenScanner: (onScan: (code: string) => void) => void
  onBack: () => void
  onToast: (msg: string, err?: boolean) => void
}) {
  const [selectedId, setSelectedId] = useState('')
  const [devStatus, setDevStatus] = useState<WaterStatus | null>(null)
  const [statusFailed, setStatusFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [manualOpen, setManualOpen] = useState(false)
  const [manualCode, setManualCode] = useState('')
  const [justStarted, setJustStarted] = useState(false)
  const [cooldownUntil, setCooldownUntil] = useState(0)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [smsCooldownUntil, setSmsCooldownUntil] = useState(0)
  const [smsNowMs, setSmsNowMs] = useState(() => Date.now())

  // 登录表单状态
  const [phone, setPhone] = useState('')
  const [captchaKey, setCaptchaKey] = useState(() => String(Date.now()))
  const [captchaUrl, setCaptchaUrl] = useState('')
  const [captchaText, setCaptchaText] = useState('')
  const [smsCode, setSmsCode] = useState('')
  const [smsSent, setSmsSent] = useState(false)

  const startedTimerRef = useRef<number | null>(null)
  const cooldownTimerRef = useRef<number | null>(null)
  const smsCooldownTimerRef = useRef<number | null>(null)
  const mountedRef = useRef(true)
  const accountsRef = useRef(accounts)
  accountsRef.current = accounts
  const devicesRef = useRef(devices)
  devicesRef.current = devices
  const selectedIdRef = useRef(selectedId)
  selectedIdRef.current = selectedId
  const refreshInFlightRef = useRef<Promise<void> | null>(null)
  // 本地 401 退出后，忽略尚未收到服务端通知的旧 props 把 water.connected 翻回 true
  const localExpireRef = useRef(false)
  const localExpirePushRef = useRef(false)
  // 状态探测序号：只采纳当前选中设备的最新一次探测结果，丢弃乱序返回的旧响应
  const statusSeqRef = useRef(0)

  const clearStartTimers = () => {
    if (startedTimerRef.current !== null) {
      window.clearTimeout(startedTimerRef.current)
      startedTimerRef.current = null
    }
    if (cooldownTimerRef.current !== null) {
      window.clearInterval(cooldownTimerRef.current)
      cooldownTimerRef.current = null
    }
  }

  const resetStartFeedback = () => {
    clearStartTimers()
    setJustStarted(false)
    setCooldownUntil(0)
  }

  useEffect(() => () => {
    mountedRef.current = false
    clearStartTimers()
  }, [])

  const cooldownSec = cooldownUntil > nowMs ? Math.ceil((cooldownUntil - nowMs) / 1000) : 0
  const smsCooldownSec = smsCooldownUntil > smsNowMs ? Math.ceil((smsCooldownUntil - smsNowMs) / 1000) : 0

  // 60 秒短信重发倒计时（window.setInterval，随卸载或到期自动清理）
  useEffect(() => {
    if (!smsCooldownUntil) return
    const tick = () => {
      const t = Date.now()
      setSmsNowMs(t)
      if (t >= smsCooldownUntil && smsCooldownTimerRef.current !== null) {
        window.clearInterval(smsCooldownTimerRef.current)
        smsCooldownTimerRef.current = null
      }
    }
    tick()
    smsCooldownTimerRef.current = window.setInterval(tick, 250)
    return () => {
      if (smsCooldownTimerRef.current !== null) {
        window.clearInterval(smsCooldownTimerRef.current)
        smsCooldownTimerRef.current = null
      }
    }
  }, [smsCooldownUntil])

  // 10 秒防连点倒计时（到 0 自动清理 interval）
  useEffect(() => {
    if (!cooldownUntil) return
    const tick = () => {
      const t = Date.now()
      setNowMs(t)
      if (t >= cooldownUntil && cooldownTimerRef.current !== null) {
        window.clearInterval(cooldownTimerRef.current)
        cooldownTimerRef.current = null
      }
    }
    tick()
    cooldownTimerRef.current = window.setInterval(tick, 250)
    return () => {
      if (cooldownTimerRef.current !== null) {
        window.clearInterval(cooldownTimerRef.current)
        cooldownTimerRef.current = null
      }
    }
  }, [cooldownUntil])

  // 外部退出登录（accounts.water.connected 变 false）时立即清理正反馈与冷却
  useEffect(() => {
    if (!accounts.water.connected) {
      resetStartFeedback()
      setDevStatus(null)
      setStatusFailed(false)
      setManualOpen(false)
    }
  }, [accounts.water.connected])

  const sortedDevices = useMemo(() => [...devices].sort((a, b) =>
    Number(b.id === state.starredWater) - Number(a.id === state.starredWater)), [devices, state.starredWater])
  const current = sortedDevices.find(d => d.id === selectedId) || sortedDevices[0] || null

  const expireSession = (message: string) => {
    localExpireRef.current = true
    localExpirePushRef.current = false
    statusSeqRef.current += 1
    resetStartFeedback()
    setDevStatus(null)
    setStatusFailed(false)
    accountsRef.current = { ...accountsRef.current, water: { connected: false } }
    onAccountsChange(accountsRef.current)
    onDevicesChange([])
    onToast(message, true)
  }

  const loadCaptcha = async () => {
    const key = String(Date.now())
    setCaptchaKey(key)
    try {
      const res = await api<{ dataUrl: string }>(`/api/water/captcha?key=${encodeURIComponent(key)}`)
      setCaptchaUrl(res.dataUrl || '')
    } catch { /* silent */ }
  }

  const refreshDevices = (): Promise<void> => {
    if (refreshInFlightRef.current) return refreshInFlightRef.current
    const run = (async () => {
      setBusy(true)
      try {
        const res = await api<{ devices: WaterDevice[] }>('/api/water/devices')
        if (!mountedRef.current || localExpireRef.current || !accountsRef.current.water.connected) return
        onDevicesChange(res.devices || [])
      } catch (err) {
        if (!mountedRef.current) return
        if ((err as { status?: number })?.status === 401) {
          expireSession(err instanceof Error ? err.message : '喝水登录已过期，请重新登录')
          return
        }
        onToast(err instanceof Error ? err.message : '读取设备失败', true)
      } finally {
        refreshInFlightRef.current = null
        if (mountedRef.current) setBusy(false)
      }
    })()
    refreshInFlightRef.current = run
    return run
  }

  // 手动刷新：显示 busy 与失败 toast，401 时退出本地登录视图
  const probeStatus = async (id: string) => {
    if (!id) return
    const seq = ++statusSeqRef.current
    setBusy(true)
    try {
      const res = await api<{ status: WaterStatus }>('/api/water/status', { id })
      if (!mountedRef.current || seq !== statusSeqRef.current || selectedIdRef.current !== id || localExpireRef.current) return
      setDevStatus(res.status)
      setStatusFailed(false)
    } catch (err) {
      if (!mountedRef.current || localExpireRef.current) return
      if ((err as { status?: number })?.status === 401) {
        expireSession(err instanceof Error ? err.message : '喝水登录已过期，请重新登录')
        return
      }
      if (seq !== statusSeqRef.current || selectedIdRef.current !== id) return
      setStatusFailed(true)
      onToast(err instanceof Error ? err.message : '状态查询失败', true)
    } finally { if (mountedRef.current) setBusy(false) }
  }

  // 静默刷新：不置 busy、失败绝不弹「启动失败」，只把胶囊退回「待刷新」
  const probeStatusSilent = async (id: string) => {
    if (!id) return
    const seq = ++statusSeqRef.current
    try {
      const res = await api<{ status: WaterStatus }>('/api/water/status', { id })
      if (!mountedRef.current || seq !== statusSeqRef.current || selectedIdRef.current !== id || localExpireRef.current) return
      setDevStatus(res.status)
      setStatusFailed(false)
    } catch (err) {
      if (!mountedRef.current) return
      if ((err as { status?: number })?.status === 401) {
        localExpireRef.current = true
        localExpirePushRef.current = false
        statusSeqRef.current += 1
        resetStartFeedback()
        setDevStatus(null)
        accountsRef.current = { ...accountsRef.current, water: { connected: false } }
        onAccountsChange(accountsRef.current)
        onDevicesChange([])
        return
      }
      if (seq !== statusSeqRef.current || selectedIdRef.current !== id || localExpireRef.current) return
      setDevStatus(null)
      setStatusFailed(true)
    }
  }

  useEffect(() => {
    if (localExpireRef.current) {
      if (accounts.water.connected && !localExpirePushRef.current) {
        // 旧响应（如洗衣/PU 直连带回过期 accounts）试图把本地已退出的喝水会话翻回已连接时，立即驳回一次
        localExpirePushRef.current = true
        const next = { ...accountsRef.current, water: { connected: false } }
        accountsRef.current = next
        onAccountsChange(next)
      }
      return
    }
    if (accounts.water.connected) {
      if (!devicesRef.current.length) void refreshDevices()
    } else {
      loadCaptcha()
    }
  }, [accounts.water.connected])

  useEffect(() => {
    if (!accounts.water.connected || localExpireRef.current) return
    // 若 selectedId 尚未同步进 devices（父组件 props 更新途中），绝不回退覆盖刚选中的新设备
    if (selectedIdRef.current && !devicesRef.current.some(d => d.id === selectedIdRef.current)) return
    const targetId = selectedIdRef.current || current?.id
    if (!targetId) return
    if (selectedId !== targetId) {
      selectedIdRef.current = targetId
      setSelectedId(targetId)
    }
    void probeStatus(targetId)
  }, [current?.id, accounts.water.connected, devices])

  // 切换设备时清掉上一台机器的「已启动」正反馈，保留 10s 防连点冷却
  const selectDevice = (id: string) => {
    if (busy || justStarted || selectedId === id) return
    if (startedTimerRef.current !== null) {
      window.clearTimeout(startedTimerRef.current)
      startedTimerRef.current = null
    }
    selectedIdRef.current = id
    statusSeqRef.current += 1
    setJustStarted(false)
    setDevStatus(null)
    setStatusFailed(false)
    setSelectedId(id)
  }

  const bindCode = async (raw: string, fromScan = false) => {
    if (busy || justStarted) return
    if (!raw.trim()) return onToast('请输入设备编号或二维码内容', true)
    setBusy(true)
    try {
      const res = await api<{ id: string; devices?: WaterDevice[] | null; refreshFailed?: boolean }>('/api/water/bind', {
        id: raw.trim(), fromScan,
      })
      // 上游收藏列表可能有缓存延迟未包含刚绑定的 res.id；无论如何都必须保证列表含 res.id，
      // 否则 selectedId 找不到对应项会回退到 sortedDevices[0]（旧机器）导致误启动！
      const base = Array.isArray(res.devices) ? [...res.devices] : [...devicesRef.current]
      if (!base.some(d => d.id === res.id)) base.push({ id: res.id, name: '饮水设备' })
      selectedIdRef.current = res.id
      statusSeqRef.current += 1
      onDevicesChange(base)
      setSelectedId(res.id)
      if (startedTimerRef.current !== null) {
        window.clearTimeout(startedTimerRef.current)
        startedTimerRef.current = null
      }
      setJustStarted(false)
      setDevStatus(null)
      setStatusFailed(false)
      setManualOpen(false)
      setManualCode('')
      if (res.refreshFailed) onToast('设备已绑定，列表稍后刷新')
      else if (!Array.isArray(res.devices)) onToast('设备已绑定，列表更新失败，请刷新重试')
      else onToast('饮水设备绑定成功')
      void probeStatus(res.id)
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        expireSession(err instanceof Error ? err.message : '喝水登录已过期，请重新登录')
        return
      }
      onToast(err instanceof Error ? err.message : '绑定失败', true)
    } finally { if (mountedRef.current) setBusy(false) }
  }

  const startWater = async () => {
    if (!current) return onToast('请先扫码或输码绑定饮水设备', true)
    if (busy || justStarted || cooldownUntil > Date.now()) return
    const startedId = current.id
    setBusy(true)
    try {
      await api<{ message?: string }>('/api/water/start', { id: startedId })
      if (!mountedRef.current) return
      const until = Date.now() + COOLDOWN_MS
      setNowMs(Date.now())
      setJustStarted(true)
      setCooldownUntil(until)
      onToast('已发送启动指令，请在饮水机上选温接水')
      if (startedTimerRef.current !== null) window.clearTimeout(startedTimerRef.current)
      startedTimerRef.current = window.setTimeout(() => {
        startedTimerRef.current = null
        if (!mountedRef.current) return
        setJustStarted(false)
        void probeStatusSilent(startedId)
      }, FEEDBACK_MS)
    } catch (err) {
      if ((err as { status?: number })?.status === 401) {
        expireSession(err instanceof Error ? err.message : '喝水登录已过期，请重新登录')
        return
      }
      onToast(err instanceof Error ? err.message : '启动失败', true)
    } finally { if (mountedRef.current) setBusy(false) }
  }

  const sendSms = async () => {
    if (busy || smsCooldownUntil > Date.now()) return
    if (!/^1\d{10}$/.test(phone.trim())) return onToast('请输入 11 位手机号', true)
    if (!captchaText.trim()) return onToast('请先输入图形验证码', true)
    setBusy(true)
    try {
      await api('/api/water/sms', { phone: phone.trim(), captcha: captchaText.trim(), key: captchaKey })
      if (mountedRef.current) {
        const now = Date.now()
        setSmsNowMs(now)
        setSmsCooldownUntil(now + SMS_COOLDOWN_MS)
        setSmsSent(true)
        onToast('短信验证码已发送')
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : '发送失败', true)
      loadCaptcha()
    } finally { if (mountedRef.current) setBusy(false) }
  }

  const loginWater = async (e: Event) => {
    e.preventDefault()
    if (!phone.trim() || !smsCode.trim()) return onToast('请输入手机号与短信验证码', true)
    setBusy(true)
    try {
      const res = await api<{ accounts: AccountsSummary; devices?: WaterDevice[] | null; refreshFailed?: boolean }>('/api/water/login', {
        phone: phone.trim(), code: smsCode.trim(),
      })
      localExpireRef.current = false
      localExpirePushRef.current = false
      statusSeqRef.current += 1
      accountsRef.current = res.accounts
      onAccountsChange(res.accounts)
      if (Array.isArray(res.devices)) onDevicesChange(res.devices)
      else {
        onDevicesChange([])
        void refreshDevices()
      }
      onToast('慧生活 798 登录成功')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '登录失败', true)
      loadCaptcha()
    } finally { if (mountedRef.current) setBusy(false) }
  }

  const logout = async () => {
    statusSeqRef.current += 1
    resetStartFeedback()
    setBusy(true)
    try {
      const res = await api<{ accounts: AccountsSummary }>('/api/water/logout', {})
      localExpireRef.current = true
      localExpirePushRef.current = false
      setDevStatus(null)
      setStatusFailed(false)
      accountsRef.current = res.accounts
      onAccountsChange(res.accounts)
      onDevicesChange([])
      onToast('已退出喝水账号')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '退出失败', true)
    } finally { if (mountedRef.current) setBusy(false) }
  }

  const statusPill = justStarted
    ? { cls: 'ok', text: '● 已启动' }
    : statusFailed
      ? { cls: '', text: '待刷新' }
      : !devStatus ? { cls: '', text: '待检测' }
        : devStatus.offline ? { cls: 'warn', text: '● 设备离线' }
          : devStatus.disabled ? { cls: 'warn', text: '● 暂停服务' }
            : devStatus.available ? { cls: 'ok', text: '● 空闲可用' }
              : { cls: 'warn', text: '● 正在使用' }

  const startBlocked = busy || !current || justStarted || cooldownSec > 0
  const lockControls = busy || justStarted

  return (
    <div class="sub-view">
      <SubHeader title="校园喝水" onBack={onBack} />
      <div class="sub-pad water-page-body">
        {accounts.water.connected ? (
          <div class="water-acct-bar">
            <span class="water-acct-dot" aria-hidden="true" />
            <span class="water-acct-label">慧生活 798 · {maskPhone(accounts.water.phone)}</span>
            <button type="button" class="btn-text danger" onClick={logout} disabled={lockControls}>退出</button>
          </div>
        ) : null}

        {!accounts.water.connected ? (
          <form class="water-login-card" onSubmit={loginWater} noValidate>
            <div class="water-login-head">
              <span class="water-login-icon"><Droplets size={24} /></span>
              <div class="water-login-title">
                <h2>慧生活 798</h2>
                <p>登录后扫码绑定宿舍饮水机，查看实时状态并安全启动。</p>
              </div>
            </div>

            <div class="water-feature-list" aria-label="功能说明">
              <div class="water-feature"><QrCode size={16} /><span>扫码绑定，一键选机</span></div>
              <div class="water-feature"><Zap size={16} /><span>实时状态，防误连点</span></div>
              <div class="water-feature"><ShieldCheck size={16} /><span>本机选温，安全出水</span></div>
            </div>

            <div class="water-login-fields">
              <input
                class="water-input"
                type="tel"
                autoComplete="tel"
                aria-label="手机号"
                value={phone}
                onInput={e => setPhone((e.target as HTMLInputElement).value)}
                placeholder="慧生活 798 绑定手机号"
              />
              <div class="water-inline-row">
                <input
                  class="water-input"
                  aria-label="图形验证码"
                  value={captchaText}
                  onInput={e => setCaptchaText((e.target as HTMLInputElement).value)}
                  placeholder="图形验证码"
                />
                <button
                  type="button"
                  class="water-captcha-btn"
                  onClick={loadCaptcha}
                  disabled={busy}
                  title="点击刷新验证码"
                  aria-label="刷新图形验证码"
                >
                  {captchaUrl ? <img src={captchaUrl} alt="图形验证码" /> : <span>点图刷新</span>}
                </button>
              </div>
              <div class="water-inline-row">
                <input
                  class="water-input"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  aria-label="短信验证码"
                  value={smsCode}
                  onInput={e => setSmsCode((e.target as HTMLInputElement).value)}
                  placeholder="短信验证码"
                />
                <button type="button" class="btn soft water-sms-btn" onClick={sendSms} disabled={busy || smsCooldownSec > 0}>
                  {smsCooldownSec > 0 ? `${smsCooldownSec}s 后重发` : smsSent ? '重新获取' : '获取验证码'}
                </button>
              </div>
            </div>

            <button type="submit" class="btn primary full water-login-submit" disabled={busy}>
              {busy ? <><Loader2 size={17} class="spin" />正在处理…</> : '登录慧生活 798'}
            </button>
          </form>
        ) : (
          <>
            <section class={`water-hero ${justStarted ? 'is-started' : ''}`}>
              <div class="water-hero-top">
                <div class="water-hero-device">
                  <span class="water-hero-eyebrow">校园直饮水设备</span>
                  <strong class="water-hero-name">{current ? current.name : '尚未绑定饮水设备'}</strong>
                </div>
                <span class={`water-pill ${statusPill.cls}`}>{statusPill.text}</span>
              </div>

              <div class={`water-feedback ${justStarted ? 'show' : ''}`} role={justStarted ? 'status' : undefined} aria-live="polite">
                {justStarted && (
                  <div class="water-feedback-inner">
                    <CheckCircle2 size={22} class="water-feedback-icon" />
                    <strong>已启动，请在饮水机上选择水温并接水</strong>
                  </div>
                )}
              </div>

              <p class="water-honest-note">饮水机本地选温出水与结账，泥石不估算时长</p>

              <div class="water-hero-actions">
                <button
                  type="button"
                  class={`btn primary water-start-btn ${justStarted ? 'is-sent' : ''}`}
                  onClick={startWater}
                  disabled={startBlocked}
                >
                  {busy ? (
                    <><Loader2 size={18} class="spin" />正在发送指令…</>
                  ) : justStarted ? (
                    <><CheckCircle2 size={18} />已发送启动指令</>
                  ) : cooldownSec > 0 ? (
                    <><Power size={18} />{cooldownSec} 秒后可再次启动</>
                  ) : (
                    <><Power size={18} />启动饮水设备</>
                  )}
                </button>
                <button
                  type="button"
                  class="water-refresh-btn"
                  onClick={() => (current ? probeStatus(current.id) : refreshDevices())}
                  disabled={busy || justStarted}
                  aria-label="刷新设备状态"
                  title="刷新设备状态"
                >
                  <RefreshCw size={19} class={busy ? 'spin' : ''} />
                </button>
              </div>
            </section>

            <div class="section-label water-devices-label">
              <span>我的设备{sortedDevices.length ? `（${sortedDevices.length}）` : ''}</span>
              <div class="water-bind-actions">
                <button
                  type="button"
                  class="btn soft sm"
                  onClick={() => onOpenScanner(code => bindCode(code, true))}
                  disabled={lockControls}
                >
                  <QrCode size={14} />扫码
                </button>
                <button
                  type="button"
                  class="btn soft sm"
                  onClick={() => setManualOpen(true)}
                  disabled={lockControls}
                >
                  <Keyboard size={14} />输码
                </button>
              </div>
            </div>

            {sortedDevices.length ? (
              <div class="group-card water-device-group">
                {sortedDevices.map(dev => {
                  const active = current?.id === dev.id
                  const starred = state.starredWater === dev.id
                  return (
                    <div key={dev.id} class={`group-row water-device-row ${active ? 'is-active' : ''}`}>
                      <span class={`squircle ${active ? 'ok' : ''}`}><Droplets size={18} /></span>
                      <button
                        type="button"
                        class="body water-device-pick"
                        onClick={() => selectDevice(dev.id)}
                        disabled={lockControls}
                        aria-pressed={active}
                      >
                        <span class="water-device-title">
                          <strong>{dev.name}</strong>
                          {active && <span class="pill-badge accent">当前</span>}
                        </span>
                        <small>编号尾号 {dev.id.slice(-6)}</small>
                      </button>
                      <button
                        type="button"
                        class={`star-btn ${starred ? 'on' : ''}`}
                        onClick={() => onToggleStar(dev.id)}
                        aria-label={starred ? '取消常用设备' : '设为常用'}
                        aria-pressed={starred}
                      >
                        <Star size={18} fill={starred ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div class="water-empty">
                <Droplets size={24} />
                <p>还没有绑定饮水机</p>
                <span>点击「扫码」扫描机身二维码，或「输码」手动添加</span>
              </div>
            )}

            <BottomSheet open={manualOpen} title="输入饮水设备编号" onClose={() => setManualOpen(false)}>
              <div class="field">
                <label>设备编号或二维码链接</label>
                <input
                  value={manualCode}
                  onInput={e => setManualCode((e.target as HTMLInputElement).value)}
                  placeholder="输入机器上的编号或粘贴扫码链接"
                  aria-label="设备编号或二维码链接"
                />
              </div>
              <button
                type="button"
                class="btn primary full"
                disabled={busy || justStarted}
                onClick={() => bindCode(manualCode, false)}
              >
                {busy ? '正在绑定…' : '确认绑定'}
              </button>
            </BottomSheet>
          </>
        )}
      </div>
    </div>
  )
}
