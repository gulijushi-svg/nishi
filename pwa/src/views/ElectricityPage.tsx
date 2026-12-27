import { useState } from 'preact/hooks'
import { AlertCircle, Building2, ChevronRight, ExternalLink, Loader2, RefreshCw, Zap } from 'lucide-preact'
import { api } from '../api'
import { BottomSheet, SuccessContent } from '../components/BottomSheet'
import { SubHeader, fmtClock } from '../components/Primitives'
import type { AccountsSummary, AppState, ElectricityRoom } from '../types'
import '../styles/electricity.css'

type Area = { id: number; name: string; command: string }
type Reading = { kind: 'success' | 'notBound'; rooms: ElectricityRoom[]; fetchedAt: number }
const levels = ['校区', '宿舍楼', '楼层', '房间']
const officialPage = 'https://xqh5.17wanxiao.com/userwaterelecmini/index.html'

export function ElectricityPage({
  state, accounts, onUpdateElectricity, onOpenTeachingLogin, onBack, onToast,
}: {
  state: AppState
  accounts: AccountsSummary
  onUpdateElectricity: (patch: Partial<AppState['electricity']>) => void
  onOpenTeachingLogin: () => void
  onBack: () => void
  onToast: (msg: string, err?: boolean) => void
}) {
  const saved = state.electricity
  const [input, setInput] = useState<string | null>(null)
  const account = input ?? (accounts.teaching.account || saved.account)
  const clean = account.trim()
  const rooms = clean === saved.account ? saved.rooms : []
  const [busy, setBusy] = useState<'query' | 'area' | 'bind' | ''>('')
  const [error, setError] = useState('')
  const [notBound, setNotBound] = useState(false)
  const [manageOpen, setManageOpen] = useState(() => saved.rooms.length === 0 && !saved.account.trim())
  const [open, setOpen] = useState(false)
  const [path, setPath] = useState<Area[]>([])
  const [options, setOptions] = useState<Area[]>([])
  const [areaError, setAreaError] = useState('')
  const [bound, setBound] = useState('')
  const step = path.length
  const selected = path.map(i => i.name).join(' · ')

  const primaryRoom = rooms[0]
  const isAnyLow = Boolean(primaryRoom && (!primaryRoom.isPoweredOn || primaryRoom.remainingKwh < saved.threshold))
  const sliderPct = `${((saved.threshold - 5) / 45) * 100}%`

  const query = async (afterBind = false) => {
    setError('')
    setNotBound(false)
    if (!/^\d{4,32}$/.test(clean)) {
      setError('请输入 4 至 32 位数字学号。')
      return
    }
    if (!afterBind) setBusy('query')
    try {
      const data = await api<Reading>('/api/electricity/rooms', { account: clean })
      if (data.kind === 'notBound' && data.rooms?.length === 0) {
        onUpdateElectricity({ account: clean, rooms: [], fetchedAt: 0 })
        setNotBound(true)
        return
      }
      if (data.kind !== 'success' || !data.rooms?.length || !data.rooms.every(room =>
        room?.roomName && Number.isFinite(room.remainingKwh) && Number.isFinite(room.usedKwh))) {
        throw new Error('电量数据不完整，请稍后重试。')
      }
      onUpdateElectricity({ account: clean, rooms: data.rooms, fetchedAt: data.fetchedAt || Date.now() })
      if (!afterBind) onToast('电量已更新')
    } catch (err) {
      setError(err instanceof Error ? err.message : '电量查询失败，请稍后再试。')
    } finally {
      if (!afterBind) setBusy('')
    }
  }

  const loadLevel = async (nextPath: Area[]) => {
    setPath(nextPath)
    setOptions([])
    setAreaError('')
    if (nextPath.length === 4) return
    const [zone, building, floor] = nextPath
    const [action, params] = floor ? ['room-list', { floorId: floor.id, command: floor.command }]
      : building ? ['floors', { buildId: building.id, command: building.command }]
      : zone ? ['buildings', { zoneId: zone.id }] : ['zones', {}]
    setBusy('area')
    try {
      const res = await api<{ items: Area[] }>('/api/electricity/' + action, { account: clean, ...params })
      setOptions(res.items)
      if (!res.items.length) setAreaError('这里暂时没有可选的' + levels[nextPath.length] + '。')
    } catch (err) {
      setAreaError(err instanceof Error ? err.message : '获取宿舍列表失败。')
    } finally { setBusy('') }
  }

  const openBinding = () => {
    if (!accounts.teaching.connected) {
      setInput(null)
      return onOpenTeachingLogin()
    }
    if (clean !== accounts.teaching.account) {
      setError('绑定时需使用当前教务账号，请核对学号。')
      return
    }
    setBound('')
    setOpen(true)
    void loadLevel([])
  }

  const confirmBinding = async () => {
    const [zone, building, floor, room] = path
    if (busy || !room) return
    setAreaError('')
    setBusy('bind')
    try {
      const data = await api<{ roomName: string }>('/api/electricity/bind', {
        account: clean, zoneId: zone.id, buildId: building.id, floorId: floor.id,
        roomNum: room.id, command: building.command,
      })
      onUpdateElectricity({ account: clean, rooms: [], fetchedAt: 0 })
      await query(true)
      setBound(data.roomName || room.name)
    } catch (err) {
      setAreaError(err instanceof Error ? err.message : '未能确认绑定结果，请先查询电量核对房间。')
    } finally { setBusy('') }
  }

  const gaugeScale = Math.max(100, saved.threshold * 4)
  const notchIdx = Math.min(19, Math.max(0, Math.round((saved.threshold / gaugeScale) * 20) - 1))
  const notchPct = Math.min(80, Math.max(20, (saved.threshold / gaugeScale) * 100))
  const scaleLegend = (
    <div class="fuel-scale" aria-hidden="true">
      <span class="fuel-end">0</span>
      <span class="fuel-notch-pos" style={{ left: `${notchPct}%` }}>提醒 {saved.threshold} 度</span>
      <span class="fuel-end">{gaugeScale} 度</span>
    </div>
  )

  return (
    <div class="sub-view electricity">
      <SubHeader
        title="宿舍电费"
        onBack={onBack}
        right={
          <a href={officialPage} target="_blank" rel="noopener noreferrer" class="elec-ext-link">
            完美校园<ExternalLink size={13} />
          </a>
        }
      />

      <div class="sub-pad">
        <section class={`elec-meter-card ${isAnyLow ? 'is-low' : ''}`}>
          {rooms.length > 0 ? rooms.map((room, i) => {
            const low = room.remainingKwh < saved.threshold
            const filled = Math.min(20, Math.max(1, Math.round((room.remainingKwh / gaugeScale) * 20)))
            return (
              <div key={i} class="meter-readout" style={i > 0 ? { marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--hairline)' } : undefined}>
                <div class="meter-room-row">
                  <span class="meter-label">{room.roomName.replaceAll('_', ' · ')}</span>
                  <span class={`pill-badge ${!room.isPoweredOn || low ? 'danger' : 'ok'}`}>
                    {!room.isPoweredOn ? '已断电' : low ? '电量偏低' : '正常供电'}
                  </span>
                </div>
                <div class="meter-big" aria-label={`剩余电量 ${room.remainingKwh} 度`}>
                  {room.remainingKwh.toFixed(2)}<span>度</span>
                </div>
                <div class="meter-used">累计已用 {room.usedKwh.toFixed(1)} 度</div>
                <div class="fuel-gauge" aria-hidden="true">
                  {Array.from({ length: 20 }, (_, idx) => (
                    <span key={idx} class={`fuel-seg ${idx < filled ? 'on' : ''} ${idx === notchIdx ? 'notch' : ''}`} />
                  ))}
                </div>
                {scaleLegend}
                <div class="meter-foot">
                  <span>{saved.fetchedAt ? '更新于 ' + fmtClock(saved.fetchedAt) : '本地记录'}</span>
                  <button type="button" class="btn-text" onClick={() => query()} disabled={!!busy}>
                    {busy === 'query' ? <Loader2 class="spin" size={14} /> : <RefreshCw size={14} />}
                    刷新电量
                  </button>
                </div>
              </div>
            )
          }) : (
            <div class="meter-readout is-idle">
              <div class="meter-room-row">
                <span class="meter-label"><Zap size={14} />宿舍余电仪表</span>
                <span class="pill-badge">待查询</span>
              </div>
              <div class="meter-big muted" aria-label="暂无电量读数">--.--<span>度</span></div>
              <div class="fuel-gauge" aria-hidden="true">
                {Array.from({ length: 20 }, (_, idx) => (
                  <span key={idx} class={`fuel-seg ${idx === notchIdx ? 'notch' : ''}`} />
                ))}
              </div>
              {scaleLegend}
              <p class="meter-empty-copy">输入学号查询实时余电与供电状态</p>
            </div>
          )}
        </section>

        {(saved.rooms.length > 0 || saved.account.trim()) ? (
          <div class="meter-manage-bar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '0 4px', marginBottom: manageOpen ? 8 : 12 }}>
            <button
              type="button"
              class="btn-text"
              style={{ paddingLeft: 0, color: 'var(--ink-mid)' }}
              aria-expanded={manageOpen}
              aria-controls="meter-manage-panel"
              onClick={() => setManageOpen(v => !v)}
            >
              管理绑定宿舍 <ChevronRight size={14} style={{ transform: manageOpen ? 'rotate(90deg)' : undefined }} />
            </button>
            {saved.account && <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>学号 {saved.account.slice(0, -4).replace(/\d/g, '*')}{saved.account.slice(-4)}</span>}
          </div>
        ) : null}
        {manageOpen && (
          <form id="meter-manage-panel" class="card meter-form" onSubmit={e => { e.preventDefault(); if (!busy) void query() }}>
            <div class="field">
              <label for="meter-account">查询学号</label>
              <div class="captcha-row">
                <input id="meter-account" value={account} inputMode="numeric" maxLength={32}
                  disabled={!!busy} autoComplete="off" enterKeyHint="search" placeholder="输入你的学号"
                  onInput={e => { setInput(e.currentTarget.value); setError(''); setNotBound(false) }} />
                <button type="submit" class="btn primary" disabled={!!busy}>
                  {busy === 'query' ? '查询中…' : '查询电量'}
                </button>
              </div>
            </div>
            {notBound && <p class="meter-hint" role="status">该学号还没有绑定宿舍，请先选择房间。</p>}
            <button type="button" class="btn soft full" onClick={openBinding} disabled={!!busy}>
              <Building2 size={16} />
              {!accounts.teaching.connected ? '登录教务后绑定宿舍' : rooms.length ? '更换绑定房间' : '按校区和楼栋绑定宿舍'}
            </button>
          </form>
        )}
        {error && <div class="meter-message" style={{ marginBottom: 12 }} role="alert">
          <AlertCircle size={17} />
          <div>{error}
            {!!rooms.length && <small>上方保留了上次查询的读数。</small>}
          </div>
        </div>}

        <div class="card meter-threshold">
          <label for="meter-threshold">低电量提醒</label>
          <span class="pill-badge danger">低于 {saved.threshold} 度标红</span>
          <input id="meter-threshold" type="range" min={5} max={50} step={5} value={saved.threshold}
            style={{ '--fill': sliderPct }}
            aria-valuetext={saved.threshold + ' 度'}
            onInput={e => onUpdateElectricity({ threshold: Number(e.currentTarget.value) })} />
          <div class="meter-scale" aria-hidden="true"><span>5 度</span><span>25 度</span><span>50 度</span></div>
        </div>
      </div>

      <BottomSheet open={open} title={bound ? '绑定完成' : step === 4 ? '确认绑定房间' : `选择${levels[step]}（${step + 1}/4）`}
        onClose={() => { if (busy !== 'bind') setOpen(false) }}>
        {bound ? (
          <SuccessContent title="宿舍绑定成功" onDone={() => setOpen(false)}
            subtitle={error || notBound ? `已关联 ${bound}，电量暂未更新，请稍后刷新。` : `已关联 ${bound}，电量已更新。`} />
        ) : (
          <div class="meter-binding">
            {step > 0 && <p class="meter-hint">{selected}</p>}
            {areaError && <div role="alert" class="meter-message">{areaError}</div>}
            {busy === 'area' ? (
              <div class="empty-box" role="status"><Loader2 size={24} class="spin" />正在读取列表…</div>
            ) : step === 4 ? (
              <>
                <p class="meter-hint">此操作会更新学号 {clean} 在完美校园绑定的房间。</p>
                <button type="button" class="btn primary full" disabled={!!busy} onClick={confirmBinding}>
                  {busy === 'bind' ? '正在绑定…' : '确认绑定'}
                </button>
              </>
            ) : areaError ? (
              <button type="button" class="btn soft full" onClick={() => loadLevel(path)}>重新加载</button>
            ) : (
              <div class="group-card">
                {options.map(item => (
                  <button key={item.id + '-' + item.command} type="button" class="group-row"
                    onClick={() => loadLevel([...path, item])}>
                    <div class="body"><strong>{item.name}</strong></div><ChevronRight size={16} />
                  </button>
                ))}
              </div>
            )}
            {step > 0 && <button type="button" class="btn soft full" disabled={!!busy}
              onClick={() => loadLevel(path.slice(0, -1))}>返回上一步</button>}
          </div>
        )}
      </BottomSheet>
    </div>
  )
}
