import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { lazy, Suspense } from 'preact/compat'
import { encode as encodeQr } from 'uqr'
import { Compass, Eye, EyeOff, Link2, Loader2, QrCode, ShieldCheck, X } from 'lucide-preact'
import { api } from '../api'
import { getPocketLocal, parsePocketQr } from '../directClients'
import { BottomSheet } from '../components/BottomSheet'
import { Segmented, SubHeader, maskPhone } from '../components/Primitives'
import { ActivitySheet } from '../pocket/ActivitySheet'
import { LinkEntry } from '../pocket/LinkControls'
import { Activities, Mine } from '../pocket/Hub'
import { ActivityCalendar, Messages, Tribes } from '../pocket/MorePages'
import { screenNames, usePocketNavigation } from '../pocket/navigation'
import type { PocketActivity } from '../pocket/protocol'
import type { AccountsSummary } from '../types'
import '../styles/pocket.css'

const CreditPage = lazy(() => import('../pocket/CreditPage'))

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
  const nav = usePocketNavigation(onBack)
  const [revision, setRevision] = useState(0)
  const profile = getPocketLocal()?.session
  const identity = profile?.uid || accounts.pocket?.userName || ''
  const [logoutOpen, setLogoutOpen] = useState(false)
  // 登录态
  const [acct, setAcct] = useState(accounts.teaching?.account || '')
  const [pwd, setPwd] = useState('')
  const [showPwd, setShowPwd] = useState(false)
  const [challenge, setChallenge] = useState<{ phone: string } | null>(null)
  const [smsCode, setSmsCode] = useState('')
  const [busy, setBusy] = useState(false)

  // 我的 PU 身份码弹层 & 工作人员扫码签到
  const [qrOpen, setQrOpen] = useState(false)
  const [qrTick, setQrTick] = useState(() => Math.floor(Date.now() / 1000))
  const [staffScan, setStaffScan] = useState<{ uid: string; name: string; list: PocketActivity[]; timestamp: number | null } | null>(null)

  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const lastScan = useRef({ key: '', time: 0 })
  const scanning = useRef(false)
  const latestAccounts = useRef(accounts)
  latestAccounts.current = accounts
  useEffect(() => {
    setStaffScan(null)
    setQrOpen(false)
    setLogoutOpen(false)
    lastScan.current = { key: '', time: 0 }
  }, [identity, connected, nav.id, nav.paste])

  const handleSessionExpired = useCallback(() => {
    if (!mountedRef.current) return
    setPwd('')
    setSmsCode('')
    setChallenge(null)
    onAccountsChange({ ...latestAccounts.current, pocket: { connected: false } })
  }, [onAccountsChange])

  const handlePocketError = useCallback((err: unknown, fallback: string) => {
    const status = (err as { status?: number } | null)?.status
    const msg = err instanceof Error ? err.message : ''
    if (status === 401 || /登录已过期|请先登录|登录已失效/.test(msg)) {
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
        onAccountsChange({ ...latestAccounts.current, pocket: res.accounts.pocket?.connected ? res.accounts.pocket : { connected: true } })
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
      onAccountsChange({ ...latestAccounts.current, pocket: res.accounts.pocket?.connected ? res.accounts.pocket : { connected: true } })
      onToast('PU 口袋验证通过')
    } catch (err) {
      if (mountedRef.current) handlePocketError(err, '验证失败')
    } finally { if (mountedRef.current) setBusy(false) }
  }

  const logout = async () => {
    if (busy) return
    setBusy(true)
    try {
      await api('/api/pocket/logout', {})
      if (!mountedRef.current) return
      handleSessionExpired()
      onToast('已退出 PU 口袋')
    } finally { if (mountedRef.current) setBusy(false) }
  }

  const expired = (ts: number | null) => ts != null && Math.abs(Math.floor(Date.now() / 1000) - ts) > 30
  const scanError = '身份码已过期，请让同学刷新后重新扫描'
  const handleScanQr = async (raw: string) => {
    const parsed = parsePocketQr(raw)
    if ((parsed.kind === 'activity' || parsed.kind === 'event') && parsed.activityId) {
      nav.openActivity(parsed.activityId)
      return
    }
    if (parsed.kind === 'user' && parsed.uid) {
      if (expired(parsed.timestamp)) return onToast(scanError, true)
      setBusy(true)
      try {
        const res = await api<{ activities: PocketActivity[] }>('/api/pocket/can-sign', {})
        if (!mountedRef.current) return
        if (!res.activities?.length) {
          onToast(`已识别 ${parsed.name || parsed.uid}，当前账号无可扫码签到的管理活动`, true)
        } else {
          setStaffScan({ timestamp: parsed.timestamp, uid: parsed.uid, name: parsed.name || `同学 ${parsed.uid}`, list: res.activities })
        }
      } catch (err) {
        if (mountedRef.current) handlePocketError(err, '获取可签到活动失败')
      } finally { if (mountedRef.current) setBusy(false) }
      return
    }
    onToast('未识别到 PU 口袋活动码或身份码', true)
  }

  const submitStaffSign = async (activityId: number, signOut: boolean) => {
    if (!staffScan || scanning.current) return
    if (expired(staffScan.timestamp)) {
      setStaffScan(null)
      return onToast(scanError, true)
    }
    const key = [activityId, staffScan.uid, signOut].join(':')
    if (lastScan.current.key === key && Date.now() - lastScan.current.time < 30_000) {
      return onToast('本次签到或签退刚刚已提交，请先核对记录', true)
    }
    scanning.current = true
    setBusy(true)
    try {
      const res = await api<{ message: string }>('/api/pocket/action', {
        id: activityId,
        event: signOut ? 'scanSignOut' : 'scanSignIn',
        mid: staffScan.uid,
      })
      if (!mountedRef.current) return
      lastScan.current = { key, time: Date.now() }
      onToast(res.message || (signOut ? '扫码签退成功' : '扫码签到成功'))
      setStaffScan(null)
    } catch (err) {
      if (mountedRef.current) {
        setStaffScan(null)
        if (/连接|暂时不可用|网络/.test(String(err))) onToast('结果未确认，请先核对签到记录，避免重复提交', true)
        else handlePocketError(err, '扫码签到失败')
      }
    } finally {
      scanning.current = false
      if (mountedRef.current) setBusy(false)
    }
  }

  const myQrContent = profile?.uid
    ? `xyhui://user/${profile.uid}/${qrTick}/${encodeURIComponent(profile.realname || profile.userName || '')}`
    : ''
  const scan = () => onOpenScanner(handleScanQr)
  const hub = { nav, onError: handlePocketError, revision }
  const root = nav.screen === 'feed' || nav.screen === 'mine'

  return (
    <div class="sub-view pocket-page">
      <SubHeader
        title={connected ? screenNames[nav.screen] : 'PU 口袋'}
        onBack={nav.back}
        right={(
          <div class="pocket-top-acts">
            <button type="button" class="icon-circle" onClick={nav.openPaste} aria-label="通过链接打开活动" title="粘贴链接">
              <Link2 size={19} />
            </button>
            {connected && (
              <button type="button" class="icon-circle" onClick={() => setQrOpen(true)} aria-label="我的 PU 身份码" title="我的 PU 身份码">
                <QrCode size={18} />
              </button>
            )}
          </div>
        )}
      />

      <div class="sub-pad pocket-sheet">
        {!connected && <LinkEntry nav={nav} pending={!!nav.id} />}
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
              <button type="button" class="btn-text pu-more" disabled={busy} onClick={() => {
                setChallenge(null); setPwd(''); setSmsCode('')
              }}>返回账号密码登录</button>
            </form>
          ) : (
            <form class="pocket-login-card" onSubmit={login} noValidate>
              <div class="pocket-login-hero">
                <span class="pocket-login-icon"><Compass size={25} /></span>
                <div><strong>登录 PU 口袋</strong><p>郑州师范学院 · 浏览器直连 PU 官方接口</p></div>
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
            {root && <Segmented
              value={nav.screen === 'mine' ? 'mine' : 'feed'}
              options={[{ value: 'feed', label: '第二课堂' }, { value: 'mine', label: '我的' }]}
              onChange={v => { if (v !== nav.screen) nav.openScreen(v) }}
            />}
            {nav.screen !== 'feed' && nav.paste && <LinkEntry nav={nav} pending={false} />}
            {nav.screen === 'mine' ? <Mine key={identity} {...hub} scan={scan}
              name={profile?.realname || accounts.pocket?.realname || profile?.userName || '同学'} logout={() => setLogoutOpen(true)} />
              : nav.screen === 'credits' ? (
                <Suspense fallback={<div class="pu-loading">正在打开学分认定…</div>}>
                  <CreditPage key={identity} {...hub} toast={onToast} />
                </Suspense>
              ) : nav.screen === 'calendar' ? <ActivityCalendar key={identity} {...hub} />
              : nav.screen === 'tribes' ? <Tribes key={identity} {...hub} toast={onToast} />
              : nav.screen === 'messages' ? <Messages key={identity} {...hub} />
              : <Activities key={identity + ':' + nav.screen} {...hub} scan={scan} />}
          </>
        )}
      </div>

      {connected && nav.id && (
        <ActivitySheet key={identity + ':' + nav.id} id={nav.id} nav={nav} onError={handlePocketError}
          onChanged={() => setRevision(v => v + 1)} toast={onToast} />
      )}

      <BottomSheet open={connected && logoutOpen} title="退出 PU 口袋" onClose={() => setLogoutOpen(false)} closeDisabled={busy}>
        <div class="pu-paste">
          <p>退出后需要重新登录 PU，其他校园服务不受影响。</p>
          <button type="button" class="btn danger full" onClick={() => void logout()} disabled={busy}>确认退出</button>
          <button type="button" class="btn soft full" onClick={() => setLogoutOpen(false)} disabled={busy}>取消</button>
        </div>
      </BottomSheet>

      {/* 工作人员扫码签到选活动弹层 */}
      <BottomSheet open={connected && Boolean(staffScan)} closeDisabled={busy} title={`为 ${staffScan?.name || ''} 扫码签到`} onClose={() => setStaffScan(null)}>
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
      {connected && qrOpen && (
        <div class="bright-pass-overlay pocket-bright-overlay" role="dialog" aria-modal="true" aria-label="我的 PU 身份二维码" onClick={() => setQrOpen(false)}>
          <div class="bright-pass-card" onClick={e => e.stopPropagation()}>
            <div class="bright-pass-top">
              <div>
                <strong>{profile?.realname || accounts.pocket?.realname || '我的 PU 身份码'}</strong>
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
