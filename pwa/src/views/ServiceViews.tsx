import { useEffect, useMemo, useState } from 'preact/hooks'
import {
  Copy, Droplets, ExternalLink,
  Keyboard, Loader2, Power, QrCode, RefreshCw,
  Star, WashingMachine,
} from 'lucide-preact'
import { api } from '../api'
import { getWashPayLaunch, isWashExpiredStatus, isWashPaidStatus, washOrderStatusText } from '../washPay'
import { BottomSheet, SuccessContent } from '../components/BottomSheet'
import { IceCard, Segmented, StatusPillBar, SubHeader, maskPhone } from '../components/Primitives'
import type { AccountsSummary, AppState } from '../types'

// ==================== 1. 校园喝水（慧生活 798） ====================
export interface WaterDevice { id: string; name: string }
interface WaterStatus { link: number; gene: number; offline: boolean; disabled: boolean; available: boolean }

export function WaterPage({
  state,
  accounts,
  devices,
  runningSince,
  onDevicesChange,
  onRunningChange,
  onAccountsChange,
  onToggleStar,
  onOpenScanner,
  onBack,
  onToast,
}: {
  state: AppState
  accounts: AccountsSummary
  devices: WaterDevice[]
  runningSince: number
  onDevicesChange: (list: WaterDevice[]) => void
  onRunningChange: (ts: number) => void
  onAccountsChange: (acc: AccountsSummary) => void
  onToggleStar: (id: string) => void
  onOpenScanner: (onScan: (code: string) => void) => void
  onBack: () => void
  onToast: (msg: string, err?: boolean) => void
}) {
  const [selectedId, setSelectedId] = useState('')
  const [devStatus, setDevStatus] = useState<WaterStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [manualOpen, setManualOpen] = useState(false)
  const [manualCode, setManualCode] = useState('')
  const [elapsed, setElapsed] = useState(0)

  // 登录表单状态
  const [phone, setPhone] = useState('')
  const [captchaKey, setCaptchaKey] = useState(() => String(Date.now()))
  const [captchaUrl, setCaptchaUrl] = useState('')
  const [captchaText, setCaptchaText] = useState('')
  const [smsCode, setSmsCode] = useState('')
  const [smsSent, setSmsSent] = useState(false)

  const sortedDevices = useMemo(() => [...devices].sort((a, b) =>
    Number(b.id === state.starredWater) - Number(a.id === state.starredWater)), [devices, state.starredWater])
  const current = sortedDevices.find(d => d.id === selectedId) || sortedDevices[0] || null

  useEffect(() => {
    if (!runningSince) { setElapsed(0); return }
    const tick = () => setElapsed(Math.max(1, Math.floor((Date.now() - runningSince) / 1000)))
    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [runningSince])

  const loadCaptcha = async () => {
    const key = String(Date.now())
    setCaptchaKey(key)
    try {
      const res = await api<{ dataUrl: string }>(`/api/water/captcha?key=${encodeURIComponent(key)}`)
      setCaptchaUrl(res.dataUrl || '')
    } catch { /* silent */ }
  }

  const refreshDevices = async () => {
    setBusy(true)
    try {
      const res = await api<{ devices: WaterDevice[] }>('/api/water/devices')
      onDevicesChange(res.devices || [])
    } catch (err) {
      onToast(err instanceof Error ? err.message : '读取设备失败', true)
    } finally { setBusy(false) }
  }

  const probeStatus = async (id: string) => {
    if (!id) return
    setBusy(true)
    try {
      const res = await api<{ status: WaterStatus }>('/api/water/status', { id })
      setDevStatus(res.status)
    } catch (err) {
      onToast(err instanceof Error ? err.message : '状态查询失败', true)
    } finally { setBusy(false) }
  }

  useEffect(() => {
    if (accounts.water.connected) {
      if (!devices.length) refreshDevices()
    } else {
      loadCaptcha()
    }
  }, [accounts.water.connected])

  useEffect(() => {
    if (current?.id && accounts.water.connected) {
      setSelectedId(current.id)
      probeStatus(current.id)
    }
  }, [current?.id, accounts.water.connected])

  const bindCode = async (raw: string) => {
    if (!raw.trim()) return onToast('请输入设备编号或二维码内容', true)
    setBusy(true)
    try {
      const res = await api<{ id: string; devices: WaterDevice[] }>('/api/water/bind', { id: raw.trim() })
      onDevicesChange(res.devices || [])
      setSelectedId(res.id)
      setManualOpen(false)
      setManualCode('')
      onToast('饮水设备绑定成功')
      probeStatus(res.id)
    } catch (err) {
      onToast(err instanceof Error ? err.message : '绑定失败', true)
    } finally { setBusy(false) }
  }

  const startWater = async () => {
    if (runningSince) {
      onRunningChange(0)
      return onToast('已结束本次接水计时')
    }
    if (!current) return onToast('请先扫码或输码绑定饮水设备', true)
    setBusy(true)
    try {
      const res = await api<{ message?: string }>('/api/water/start', { id: current.id })
      onRunningChange(Date.now())
      onToast(res.message || '饮水设备已启动，请在机器上选温接水')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '启动失败', true)
    } finally { setBusy(false) }
  }

  const sendSms = async () => {
    if (!/^1\d{10}$/.test(phone.trim())) return onToast('请输入 11 位手机号', true)
    if (!captchaText.trim()) return onToast('请先输入右侧图形验证码', true)
    setBusy(true)
    try {
      await api('/api/water/sms', { phone: phone.trim(), captcha: captchaText.trim(), key: captchaKey })
      setSmsSent(true)
      onToast('短信验证码已发送')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '发送失败', true)
      loadCaptcha()
    } finally { setBusy(false) }
  }

  const loginWater = async (e: Event) => {
    e.preventDefault()
    if (!phone.trim() || !smsCode.trim()) return onToast('请输入手机号与短信验证码', true)
    setBusy(true)
    try {
      const res = await api<{ accounts: AccountsSummary; devices: WaterDevice[] }>('/api/water/login', {
        phone: phone.trim(), code: smsCode.trim(),
      })
      onAccountsChange(res.accounts)
      onDevicesChange(res.devices || [])
      onToast('慧生活 798 登录成功')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '登录失败', true)
    } finally { setBusy(false) }
  }

  const logout = async () => {
    const res = await api<{ accounts: AccountsSummary }>('/api/water/logout', {})
    onAccountsChange(res.accounts)
    onDevicesChange([])
    onRunningChange(0)
    onToast('已退出喝水账号')
  }

  const statusPill = runningSince
    ? { cls: 'ok', text: '● 接水中' }
    : !devStatus ? { cls: '', text: '待检测' }
      : devStatus.offline ? { cls: 'warn', text: '● 设备离线' }
        : devStatus.disabled ? { cls: 'warn', text: '● 暂停服务' }
          : devStatus.available ? { cls: 'ok', text: '● 空闲可用' }
            : { cls: 'warn', text: '● 正在使用' }

  const fmtTimer = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

  return (
    <div class="sub-view">
      <SubHeader title="校园喝水" onBack={onBack} />

      {accounts.water.connected && (
        <StatusPillBar
          connected={accounts.water.connected}
          label={accounts.water.connected ? `慧生活 798 · ${maskPhone(accounts.water.phone)}` : '未登录慧生活 798'}
          right={accounts.water.connected && (
            <button type="button" class="btn-text danger" onClick={logout}>退出</button>
          )}
        />
      )}

      {!accounts.water.connected ? (
        <form class="card service-form" onSubmit={loginWater} noValidate>
          <div class="service-heading">
            <span class="squircle lg tint-blue"><Droplets size={24} /></span>
            <div><strong>慧生活 798</strong><p>扫码绑定饮水机，查看设备状态并接水</p></div>
          </div>
          <div class="field">
            <label>手机号</label>
            <input type="tel" autoComplete="tel" value={phone} onInput={e => setPhone((e.target as HTMLInputElement).value)} placeholder="慧生活 798 绑定手机号" />
          </div>
          <div class="field">
            <label>图形验证码（点图片可刷新）</label>
            <div class="captcha-row">
              <input value={captchaText} onInput={e => setCaptchaText((e.target as HTMLInputElement).value)} placeholder="图形码" />
              <button type="button" class="captcha-img" onClick={loadCaptcha} title="点击刷新验证码">
                {captchaUrl ? <img src={captchaUrl} alt="验证码" /> : <span style={{ padding: '0 12px', fontSize: 12 }}>刷新</span>}
              </button>
            </div>
          </div>
          <div class="field">
            <label>短信验证码</label>
            <div class="captcha-row">
              <input inputMode="numeric" autoComplete="one-time-code" value={smsCode} onInput={e => setSmsCode((e.target as HTMLInputElement).value)} placeholder="6 位验证码" />
              <button type="button" class="btn soft sm" style={{ height: 44, flexShrink: 0 }} onClick={sendSms} disabled={busy}>
                {smsSent ? '重新获取' : '获取验证码'}
              </button>
            </div>
          </div>
          <button type="submit" class="btn primary full" disabled={busy}>
            {busy ? <><Loader2 size={17} class="spin" />正在登录…</> : '登录慧生活 798'}
          </button>
        </form>
      ) : (
        <>
          <IceCard>
            <div class="ice-row" style={{ alignItems: 'flex-start' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12.5, color: 'var(--ice-muted)', fontWeight: 600 }}>校园直饮水设备</div>
                <h2 class="ice-title" style={{ marginTop: 4 }}>{current ? current.name : '尚未绑定饮水设备'}</h2>
              </div>
              <span class={`ice-pill ${statusPill.cls}`}>{statusPill.text}</span>
            </div>

            {runningSince > 0 && (
              <>
                <div class="ice-divider" />
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: 13, color: 'var(--ice-muted)' }}>当前接水已持续</span>
                  <strong class="ice-big" style={{ fontSize: 30, margin: 0 }}>{fmtTimer(elapsed)}</strong>
                </div>
              </>
            )}

            <div class="ice-actions">
              <button type="button" class="ice-cta" onClick={startWater} disabled={busy || !current}>
                {busy ? <Loader2 size={18} class="spin" /> : <Power size={18} />}
                {runningSince ? `接水中 ${fmtTimer(elapsed)} · 结束计时` : '启动饮水设备'}
              </button>
              <button
                type="button"
                class="ice-round"
                onClick={() => (current ? probeStatus(current.id) : refreshDevices())}
                disabled={busy}
                aria-label="刷新设备状态"
              >
                <RefreshCw size={19} class={busy ? 'spin' : ''} />
              </button>
            </div>
          </IceCard>

          <div class="section-label">
            <span>我的设备</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" class="btn soft sm" onClick={() => onOpenScanner(bindCode)}>
                <QrCode size={14} />扫码
              </button>
              <button type="button" class="btn soft sm" onClick={() => setManualOpen(true)}>
                <Keyboard size={14} />输码
              </button>
            </div>
          </div>

          {sortedDevices.length ? (
            <div class="group-card">
              {sortedDevices.map(dev => {
                const active = current?.id === dev.id
                const starred = state.starredWater === dev.id
                return (
                  <div key={dev.id} class="group-row">
                    <span class={`squircle ${active ? 'ok' : ''}`}><Droplets size={18} /></span>
                    <button type="button" class="body" style={{ textAlign: 'left' }} onClick={() => setSelectedId(dev.id)}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                        <strong>{dev.name}</strong>
                        {active && <span class="pill-badge accent">当前</span>}
                      </div>
                      <small>编号尾号 {dev.id.slice(-6)}</small>
                    </button>
                    <button type="button" class={`star-btn ${starred ? 'on' : ''}`} onClick={() => onToggleStar(dev.id)} aria-label="设为常用">
                      <Star size={18} fill={starred ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                )
              })}
            </div>
          ) : (
            <div class="card empty-box">
              <Droplets size={28} />
              <span>点击右上角「扫码」扫描饮水机二维码即可绑定</span>
            </div>
          )}

          <BottomSheet open={manualOpen} title="输入饮水设备编号" onClose={() => setManualOpen(false)}>
            <div class="field">
              <label>设备编号或二维码链接</label>
              <input value={manualCode} onInput={e => setManualCode((e.target as HTMLInputElement).value)} placeholder="输入机器上的编号或粘贴扫码链接" />
            </div>
            <button type="button" class="btn primary full" disabled={busy} onClick={() => bindCode(manualCode)}>
              {busy ? '正在绑定…' : '确认绑定'}
            </button>
          </BottomSheet>
        </>
      )}
    </div>
  )
}

// ==================== 2. 校园自助洗衣（企鹅科技） ====================
export interface WashHomeData {
  user: { id: string; phone: string; balance: string }
  devices: { goodsId: number; goodsName: string; orgName: string; workStatus: number }[]
  orders: { id: string; orderNo: string; orderStatus: number; createTime: string; payPrice: string; machineName: string; machineFunctionName: string }[]
}
interface WashInspectData {
  detail: { goodsId: number; name: string; orgName: string; soldState: number }
  skus: { skuId: number; name: string; price: string; unit: string; feature: string; stockState: number }[]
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
  const [phone, setPhone] = useState('')
  const [smsCode, setSmsCode] = useState('')
  const [smsSent, setSmsSent] = useState(false)
  const [manualOpen, setManualOpen] = useState(false)
  const [manualInput, setManualInput] = useState('')
  const [inspected, setInspected] = useState<WashInspectData | null>(null)
  const [orderDone, setOrderDone] = useState<{ orderNo: string; prepayParam: string; label: string } | null>(null)

  const refreshHome = async () => {
    setBusy(true)
    try {
      const res = await api<WashHomeData>('/api/wash/home')
      onWashHomeChange(res)
    } catch (err) {
      onToast(err instanceof Error ? err.message : '读取洗衣信息失败', true)
    } finally { setBusy(false) }
  }

  useEffect(() => {
    if (accounts.wash.connected && !washHome) refreshHome()
  }, [accounts.wash.connected])

  const sendSms = async () => {
    if (!/^1\d{10}$/.test(phone.trim())) return onToast('请输入 11 位手机号', true)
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
    if (!phone.trim() || !smsCode.trim()) return onToast('请输入手机号与验证码', true)
    setBusy(true)
    try {
      const res = await api<{ accounts: AccountsSummary; data: WashHomeData | null }>('/api/wash/login', {
        phone: phone.trim(), code: smsCode.trim(),
      })
      onAccountsChange(res.accounts)
      if (res.data) onWashHomeChange(res.data)
      onToast('校园洗衣登录成功')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '登录失败', true)
    } finally { setBusy(false) }
  }

  const logout = async () => {
    const res = await api<{ accounts: AccountsSummary }>('/api/wash/logout', {})
    onAccountsChange(res.accounts)
    onWashHomeChange(null)
    onToast('已退出洗衣账号')
  }

  const inspect = async (input: string) => {
    if (!input.trim()) return onToast('请输入洗衣机编号或二维码链接', true)
    setBusy(true)
    try {
      const res = await api<WashInspectData>('/api/wash/inspect', { input: input.trim() })
      setManualOpen(false)
      setManualInput('')
      setOrderDone(null)
      setInspected(res)
    } catch (err) {
      onToast(err instanceof Error ? err.message : '未识别到设备', true)
    } finally { setBusy(false) }
  }

  const createOrder = async (skuId: number, label: string) => {
    if (!inspected) return
    setBusy(true)
    try {
      const res = await api<{ orderNo: string; prepayParam: string }>('/api/wash/order', {
        goodsId: inspected.detail.goodsId, skuId,
      })
      setOrderDone({ ...res, label })
      refreshHome()
    } catch (err) {
      onToast(err instanceof Error ? err.message : '下单失败', true)
    } finally { setBusy(false) }
  }

  const sortedDevices = useMemo(() => {
    const list = washHome?.devices || []
    return [...list].sort((a, b) =>
      Number(state.starredWash.includes(b.goodsId)) - Number(state.starredWash.includes(a.goodsId)))
  }, [washHome, state.starredWash])

  const freeCount = sortedDevices.filter(d => d.workStatus === 1).length

  return (
    <div class="sub-view">
      <SubHeader title="校园洗衣" onBack={onBack} />

      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'devices', label: '空机与扫码', count: freeCount || undefined },
          { value: 'orders', label: '历史订单', count: washHome?.orders?.length || undefined },
        ]}
      />

      {accounts.wash.connected && (
        <StatusPillBar
          connected={accounts.wash.connected}
          label={accounts.wash.connected
            ? `企鹅自助洗衣 · ${maskPhone(accounts.wash.phone)}`
            : '未登录校园洗衣'}
          right={accounts.wash.connected && (
            <button type="button" class="btn-text danger" onClick={logout}>退出</button>
          )}
        />
      )}

      {!accounts.wash.connected ? (
        <form class="card service-form" onSubmit={loginWash} noValidate>
          <div class="service-heading">
            <span class="squircle lg tint-indigo"><WashingMachine size={24} /></span>
            <div><strong>企鹅自助洗衣</strong><p>查看空闲设备，选择模式并使用支付宝付款</p></div>
          </div>
          <div class="field"><label>手机号</label><input type="tel" autoComplete="tel" value={phone} onInput={e => setPhone((e.target as HTMLInputElement).value)} placeholder="输入手机号" /></div>
          <div class="field">
            <label>短信验证码</label>
            <div class="captcha-row">
              <input inputMode="numeric" autoComplete="one-time-code" value={smsCode} onInput={e => setSmsCode((e.target as HTMLInputElement).value)} placeholder="验证码" />
              <button type="button" class="btn soft sm" style={{ height: 44, flexShrink: 0 }} onClick={sendSms} disabled={busy}>
                {smsSent ? '重发' : '获取验证码'}
              </button>
            </div>
          </div>
          <button type="submit" class="btn primary full" disabled={busy}>
            {busy ? <><Loader2 size={17} class="spin" />正在登录…</> : '登录校园洗衣'}
          </button>
        </form>
      ) : tab === 'devices' ? (
        <>
          <IceCard>
            <div class="ice-row" style={{ alignItems: 'flex-start' }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 12.5, color: 'var(--ice-muted)', fontWeight: 600 }}>常用设备与空闲状态</div>
                <div class="ice-big">{freeCount}<span style={{ fontSize: 22, fontWeight: 700, marginLeft: 6 }}>台空闲</span></div>
                <p class="ice-sub">最近使用 {sortedDevices.length} 台 · 扫码或输入编号即可下单</p>
              </div>
              <span class={`ice-pill ${freeCount > 0 ? 'ok' : ''}`}>{freeCount > 0 ? '有空闲' : '扫码即用'}</span>
            </div>
            <div class="ice-actions">
              <button type="button" class="ice-cta" onClick={() => onOpenScanner(inspect)}>
                <QrCode size={18} />扫码使用洗衣机
              </button>
              <button type="button" class="ice-round" onClick={() => setManualOpen(true)} aria-label="输入设备编号">
                <Keyboard size={19} />
              </button>
              <button type="button" class="ice-round" onClick={refreshHome} disabled={busy} aria-label="刷新状态">
                <RefreshCw size={18} class={busy ? 'spin' : ''} />
              </button>
            </div>
          </IceCard>

          <div class="section-label">
            <span>最近使用的洗衣机</span>
            <small>点星标置顶常用楼层</small>
          </div>

          {sortedDevices.length ? (
            <div class="group-card">
              {sortedDevices.map(dev => {
                const starred = state.starredWash.includes(dev.goodsId)
                const isFree = dev.workStatus === 1
                return (
                  <div key={dev.goodsId} class="group-row">
                    <span class={`squircle ${isFree ? 'ok' : 'warn'}`}><WashingMachine size={18} /></span>
                    <button type="button" class="body" style={{ textAlign: 'left' }} onClick={() => inspect(String(dev.goodsId))}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                        <strong>{dev.goodsName}</strong>
                        <span class={`pill-badge ${isFree ? 'ok' : 'warn'}`}>{isFree ? '空闲' : '运行中'}</span>
                      </div>
                      <small>{dev.orgName || `设备号 ${dev.goodsId}`}</small>
                    </button>
                    <button type="button" class={`star-btn ${starred ? 'on' : ''}`} onClick={() => onToggleStar(dev.goodsId)} aria-label="置顶常用">
                      <Star size={18} fill={starred ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                )
              })}
            </div>
          ) : (
            <div class="card empty-box">
              <WashingMachine size={28} />
              <span>暂无最近使用记录，直接点击「扫码使用洗衣机」</span>
            </div>
          )}
        </>
      ) : (
        washHome?.orders?.length ? (
          <div style={{ display: 'grid', gap: 10 }}>
            {washHome.orders.map(o => (
              <div key={o.id || o.orderNo} class="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong>{o.machineName || '自助洗衣'}</strong>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span class={`pill-badge ${o.orderStatus === 0 ? 'warn' : o.orderStatus >= 2 ? 'accent' : ''}`} style={o.orderStatus === 1 ? { opacity: 0.65 } : undefined}>
                      {washOrderStatusText(o.orderStatus)}
                    </span>
                    <span style={{ fontWeight: 600, color: 'var(--accent)' }}>¥{o.payPrice || '--'}</span>
                  </div>
                </div>
                <div style={{ marginTop: 6, fontSize: 13, color: 'var(--ink-mid)', display: 'flex', justifyContent: 'space-between' }}>
                  <span>{o.machineFunctionName || '洗护订单'}</span>
                  <span>{o.createTime}</span>
                </div>
              </div>
            ))}
          </div>
        ) : <div class="card empty-box"><WashingMachine size={28} /><span>暂无历史洗衣订单</span></div>
      )}

      <BottomSheet open={manualOpen} title="输入洗衣机编号" onClose={() => setManualOpen(false)}>
        <div class="field">
          <label>洗衣机编号或二维码链接</label>
          <input value={manualInput} onInput={e => setManualInput((e.target as HTMLInputElement).value)} placeholder="如设备 ID 或含 nqt= 的二维码链接" />
        </div>
        <button type="button" class="btn primary full" disabled={busy} onClick={() => inspect(manualInput)}>
          {busy ? '正在查询…' : '查询洗护模式'}
        </button>
      </BottomSheet>

      <BottomSheet
        open={Boolean(inspected)}
        title={orderDone ? '订单已创建' : (inspected?.detail.name || '选择洗护模式')}
        onClose={() => { setInspected(null); setOrderDone(null) }}
      >
        {orderDone ? (() => {
          const pay = getWashPayLaunch(orderDone.prepayParam)
          const tryOpenAlipay = () => {
            window.location.href = pay.tryScheme
            window.setTimeout(() => {
              if (!document.hidden) onToast('若未自动唤起支付宝，可直接在官方小程序/订单页付款', true)
            }, 2200)
          }
          const checkPaid = async () => {
            setBusy(true)
            try {
              const fresh = await api<WashHomeData>('/api/wash/home')
              onWashHomeChange(fresh)
              const found = (fresh.orders || []).find(o => o.orderNo === orderDone.orderNo)
              if (found && isWashPaidStatus(found.orderStatus)) {
                setInspected(null)
                setOrderDone(null)
                setTab('orders')
                onToast('支付成功！洗护订单已生效')
              } else if (found && isWashExpiredStatus(found.orderStatus)) {
                onToast('该订单已超时关闭，请重新下单', true)
              } else {
                onToast('暂未查到扣款到账，若刚付款请稍等几秒再刷新', true)
              }
            } catch (err) {
              onToast(err instanceof Error ? err.message : '刷新订单状态失败', true)
            } finally { setBusy(false) }
          }
          return (
            <div>
              <SuccessContent
                title="洗衣订单已生成"
                subtitle={`${orderDone.label} · 订单号 ${orderDone.orderNo}`}
                onDone={() => { setInspected(null); setOrderDone(null) }}
              />
              <div style={{ display: 'grid', gap: 10, marginTop: 12 }}>
                {pay.reliable && pay.directUrl ? (
                  <a href={pay.directUrl} class="btn ice full">
                    跳转支付宝收银台付款 <ExternalLink size={15} />
                  </a>
                ) : (
                  <>
                    {pay.tryScheme && (
                      <button type="button" class="btn ice full" onClick={tryOpenAlipay}>
                        尝试唤起支付宝付款 <ExternalLink size={15} />
                      </button>
                    )}
                    <div class="card" style={{ background: 'var(--surface-soft)', fontSize: 13, color: 'var(--ink-mid)', lineHeight: 1.65, padding: 14 }}>
                      <strong style={{ display: 'block', color: 'var(--ink)', marginBottom: 4 }}>未拉起支付宝？用官方入口 10 秒付完：</strong>
                      订单已挂在你手机号对应的企鹅洗衣账户下。在支付宝/微信搜索「<strong>企鹅洗衣</strong>」小程序（或打开企鹅洗衣官方 App）→ <strong>我的订单 → 待支付</strong>，即可一键付款（无需复制支付参数）。
                    </div>
                  </>
                )}
                <button type="button" class="btn primary full" onClick={checkPaid} disabled={busy}>
                  {busy ? <Loader2 size={16} class="spin" /> : <RefreshCw size={16} />}我已完成付款 · 刷新订单状态
                </button>
                <button
                  type="button"
                  class="btn soft full"
                  onClick={() => { navigator.clipboard?.writeText(orderDone.orderNo); onToast('订单号已复制') }}
                >
                  <Copy size={15} />复制订单号
                </button>
              </div>
            </div>
          )
        })()
        : inspected && (
          <div>
            <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--ink-mid)' }}>
              {inspected.detail.orgName || `设备编号 ${inspected.detail.goodsId}`}
            </p>
            <div style={{ display: 'grid', gap: 10 }}>
              {inspected.skus.map(s => (
                <button
                  key={s.skuId}
                  type="button"
                  class="card"
                  style={{ textAlign: 'left', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}
                  disabled={busy}
                  onClick={() => createOrder(s.skuId, `${inspected.detail.name} · ${s.name}`)}
                >
                  <div>
                    <strong style={{ display: 'block', fontSize: 15.5 }}>{s.name}</strong>
                    <small style={{ color: 'var(--ink-mid)' }}>{[s.feature, s.unit].filter(Boolean).join(' · ') || '点击立即下单'}</small>
                  </div>
                  <span class="score-pill">¥{s.price}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  )
}
