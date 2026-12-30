import { useEffect, useRef, useState } from 'preact/hooks'
import {
  ChevronDown, ChevronUp, ExternalLink, KeyRound, Link2, LogOut,
  PackageCheck, RefreshCw, ShieldCheck, Smartphone, X,
} from 'lucide-preact'
import { api } from '../../api'
import { encodeCode128Modules, extractSfStaticSeg } from '../../../pickup.js'
import type { AccountsSummary } from '../../types'
import { maskPhone } from '../../components/Primitives'
import { GeetestCaptcha } from '../../components/GeetestCaptcha'
import type { GeetestValidate } from '../../components/GeetestCaptcha'
import '../../styles/sf-hub.css'

type SfAccount = { connected: boolean; phone?: string; mobile?: string; hasYjy?: boolean; hasMimp?: boolean }

function readSfAccount(accounts: AccountsSummary): SfAccount | undefined {
  return (accounts?.pickup as { sf?: SfAccount } | undefined)?.sf
}

function SfInlineBarcode({ value }: { value: string }) {
  const mods = encodeCode128Modules(value)
  if (!mods.length) return null
  const h = 72
  return (
    <svg
      class="pickup-barcode-svg"
      viewBox={`0 0 ${mods.length} ${h}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`条形码 ${value}`}
      style={{ width: '100%', maxWidth: 360, height: 84, display: 'block', margin: '10px auto', background: '#fff' }}
    >
      <rect width={mods.length} height={h} fill="#ffffff" />
      <g fill="#111827">
        {mods.map((bit, i) => (bit ? <rect key={i} x={i} y={0} width={1} height={h} /> : null))}
      </g>
    </svg>
  )
}

export function SfHub({
  accounts,
  session,
  sfSeg,
  onSaveSfSeg,
  onAccountsChange,
  onRefreshParcels,
  onToast,
}: {
  accounts: AccountsSummary
  session: AbortSignal
  sfSeg: string
  onSaveSfSeg: (seg: string) => void
  onAccountsChange: (acc: AccountsSummary) => void
  onRefreshParcels: () => Promise<void> | void
  onToast: (msg: string, err?: boolean) => void
}) {
  const sf = readSfAccount(accounts)
  const connected = Boolean(sf?.connected)
  const phoneLabel = sf?.phone || sf?.mobile || ''

  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [smsCooldownSec, setSmsCooldownSec] = useState(0)
  const [smsSending, setSmsSending] = useState(false)
  const [loggingIn, setLoggingIn] = useState(false)
  const [geetestOpen, setGeetestOpen] = useState(false)
  const [geetestKey, setGeetestKey] = useState(0)
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [segInput, setSegInput] = useState('')
  const segInputRef = useRef<HTMLInputElement>(null)
  const [yjyOpen, setYjyOpen] = useState(false)
  const [yjyToken, setYjyToken] = useState('')
  const [rawIdentityCode, setRawIdentityCode] = useState('')

  const mountedRef = useRef(true)
  const cooldownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const phoneRef = useRef(phone)
  phoneRef.current = phone

  const stopCooldown = () => {
    if (cooldownTimerRef.current !== null) {
      clearInterval(cooldownTimerRef.current)
      cooldownTimerRef.current = null
    }
  }

  const startCooldown = () => {
    stopCooldown()
    setSmsCooldownSec(60)
    cooldownTimerRef.current = setInterval(() => {
      setSmsCooldownSec(prev => {
        if (prev <= 1) {
          stopCooldown()
          return 0
        }
        return prev - 1
      })
    }, 1000)
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      stopCooldown()
    }
  }, [])

  useEffect(() => {
    if (!geetestOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGeetestOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [geetestOpen])

  const openGeetest = () => {
    const normalized = phone.trim()
    if (!/^1\d{10}$/.test(normalized)) {
      onToast('请输入 11 位中国大陆手机号', true)
      return
    }
    if (smsCooldownSec > 0 || smsSending) return
    setPhone(normalized)
    setGeetestKey(k => k + 1)
    setGeetestOpen(true)
  }

  const handleGeetestSuccess = async (captcha: GeetestValidate) => {
    if (smsSending) return
    const targetPhone = phoneRef.current.trim()
    setGeetestOpen(false)
    setSmsSending(true)
    try {
      await api('/api/pickup/sf/sms', { phone: targetPhone, captcha }, session)
      if (!mountedRef.current) return
      onToast('验证码已发送')
      startCooldown()
    } catch (err) {
      if (!mountedRef.current) return
      onToast(err instanceof Error ? err.message : '验证码发送失败，请稍后重试', true)
    } finally {
      if (mountedRef.current) setSmsSending(false)
    }
  }

  const handleLogin = async () => {
    const normalizedPhone = phone.trim()
    const normalizedCode = code.trim()
    if (!/^1\d{10}$/.test(normalizedPhone)) {
      onToast('请输入 11 位中国大陆手机号', true)
      return
    }
    if (!/^\d{4,8}$/.test(normalizedCode)) {
      onToast('请输入短信验证码', true)
      return
    }
    if (loggingIn) return
    setLoggingIn(true)
    try {
      const res = await api<{ ok: boolean; accounts: AccountsSummary; staticSeg?: string | null }>(
        '/api/pickup/sf/login',
        { phone: normalizedPhone, code: normalizedCode },
        session,
      )
      if (!mountedRef.current) return
      if (res.accounts) onAccountsChange(res.accounts)
      if (typeof res.staticSeg === 'string' && res.staticSeg.trim()) {
        onSaveSfSeg(res.staticSeg)
      }
      setCode('')
      onToast('顺丰登录成功')
      try {
        await onRefreshParcels()
      } catch {
        // Parcel refresh failures surface in their own panel; login already succeeded.
      }
    } catch (err) {
      if (mountedRef.current) onToast(err instanceof Error ? err.message : '顺丰登录失败', true)
    } finally {
      if (mountedRef.current) setLoggingIn(false)
    }
  }

  const handleRefreshParcels = async () => {
    if (busyAction) return
    setBusyAction('refresh')
    try {
      await onRefreshParcels()
      if (mountedRef.current) onToast('顺丰包裹已同步')
    } catch (err) {
      if (mountedRef.current) onToast(err instanceof Error ? err.message : '包裹同步失败', true)
    } finally {
      if (mountedRef.current) setBusyAction(null)
    }
  }

  const handleExtractIdentity = async (source: 'top' | 'seg') => {
    if (busyAction) return
    setRawIdentityCode('')
    if (source === 'top') setBusyAction('identity')
    else setBusyAction('identity-seg')
    try {
      const res = await api<{ ok: boolean; staticSeg?: string | null; content?: string; identityCode?: string }>('/api/pickup/sf/identity', {}, session)
      if (!mountedRef.current) return
      if (typeof res.staticSeg === 'string' && res.staticSeg.trim()) {
        setRawIdentityCode('')
        onSaveSfSeg(res.staticSeg)
        onToast('已更新顺丰离线身份码')
      } else {
        const raw = (res.identityCode || res.content || '').trim()
        if (raw) {
          setRawIdentityCode(raw)
          onToast('已获取顺丰在线身份码')
        } else {
          onToast('服务端未返回静态段，请稍后重试', true)
        }
      }
    } catch (err) {
      if (mountedRef.current) onToast(err instanceof Error ? err.message : '提取身份静态段失败', true)
    } finally {
      if (mountedRef.current) setBusyAction(null)
    }
  }

  const handleLogout = async () => {
    if (busyAction) return
    setBusyAction('logout')
    try {
      const res = await api<{ ok: boolean; accounts: AccountsSummary }>('/api/pickup/sf/logout', {}, session)
      if (!mountedRef.current) return
      setRawIdentityCode('')
      if (res.accounts) onAccountsChange(res.accounts)
      onToast(sfSeg ? '已退出顺丰登录（本机离线身份码保留，仍可亮码）' : '已退出顺丰登录')
    } catch (err) {
      if (mountedRef.current) onToast(err instanceof Error ? err.message : '退出失败，请重试', true)
    } finally {
      if (mountedRef.current) setBusyAction(null)
    }
  }

  const handleSaveSeg = () => {
    const seg = extractSfStaticSeg(segInput)
    if (!seg) {
      onToast('未识别到有效的 10 位静态段，请检查输入', true)
      return
    }
    onSaveSfSeg(seg)
    setSegInput('')
    onToast('离线身份码静态段已保存')
  }

  const handleYjyBind = async () => {
    const token = yjyToken.trim()
    if (!token) {
      onToast('请粘贴 YJY-Auth 凭证', true)
      return
    }
    if (busyAction) return
    setBusyAction('yjy')
    try {
      const res = await api<{ ok: boolean; accounts: AccountsSummary }>('/api/pickup/sf/yjy', { token }, session)
      if (!mountedRef.current) return
      if (res.accounts) onAccountsChange(res.accounts)
      setYjyToken('')
      onToast('驿收发已绑定')
      try {
        await onRefreshParcels()
      } catch {
        // Parcel refresh failures surface in their own panel.
      }
    } catch (err) {
      if (mountedRef.current) onToast(err instanceof Error ? err.message : '驿收发凭证验证失败', true)
    } finally {
      if (mountedRef.current) setBusyAction(null)
    }
  }

  const segConfigured = Boolean(extractSfStaticSeg(sfSeg) || sfSeg)

  return (
    <div class="sf-hub">
      {connected ? (
        <section class="sf-section sf-login-card sf-connected-card" aria-label="顺丰账号状态">
          <div class="sf-card-head">
            <span class="sf-icon-badge ok" aria-hidden="true">
              <PackageCheck size={20} />
            </span>
            <div class="sf-card-titles">
              <div class="sf-title-line">
                <strong>顺丰速运已连接</strong>
                {phoneLabel && <span class="sf-phone">· {maskPhone(phoneLabel)}</span>}
              </div>
              <p>校园待取件与在线身份码已同步，离线亮码可随时使用</p>
              {sf?.hasMimp === false && sf?.hasYjy && (
                <p class="sf-note" role="status">校园取件码通道已断开，可重新短信登录恢复</p>
              )}
            </div>
            {sf?.hasYjy && <span class="sf-badge">驿收发已绑</span>}
          </div>
          <div class="sf-action-row">
            <button
              type="button"
              class="btn soft"
              disabled={Boolean(busyAction)}
              onClick={handleRefreshParcels}
            >
              <RefreshCw size={15} class={busyAction === 'refresh' ? 'sf-spin' : undefined} />
              同步顺丰包裹
            </button>
            <button
              type="button"
              class="btn soft"
              disabled={Boolean(busyAction)}
              onClick={() => handleExtractIdentity('top')}
            >
              <KeyRound size={15} />
              更新身份静态段
            </button>
          </div>
          <div class="sf-danger-row">
            <button
              type="button"
              class="btn-text danger"
              disabled={Boolean(busyAction)}
              onClick={handleLogout}
            >
              <LogOut size={14} />
              解绑顺丰账号
            </button>
          </div>
        </section>
      ) : (
        <section class="sf-section sf-login-card" aria-label="顺丰登录">
          <div class="sf-card-head">
            <span class="sf-icon-badge" aria-hidden="true">
              <Smartphone size={20} />
            </span>
            <div class="sf-card-titles">
              <strong>顺丰校园包裹与身份码</strong>
              <p>短信验证码登录顺丰，自动同步校园待取件与离线身份码</p>
            </div>
          </div>
          <div class="field">
            <label for="sf-hub-phone">手机号</label>
            <input
              id="sf-hub-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={11}
              placeholder="顺丰绑定手机号"
              value={phone}
              onInput={e => setPhone((e.currentTarget as HTMLInputElement).value)}
            />
          </div>
          <div class="field">
            <label for="sf-hub-code">短信验证码</label>
            <div class="sf-sms-row">
              <input
                id="sf-hub-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
                placeholder="6 位验证码"
                value={code}
                onInput={e => setCode((e.currentTarget as HTMLInputElement).value)}
              />
              <button
                type="button"
                class="btn soft sf-sms-btn"
                disabled={smsCooldownSec > 0 || smsSending}
                onClick={openGeetest}
              >
                {smsCooldownSec > 0 ? `${smsCooldownSec}s 后重发` : smsSending ? '发送中…' : '获取验证码'}
              </button>
            </div>
          </div>
          <button
            type="button"
            class="btn primary full sf-login-submit"
            disabled={loggingIn}
            onClick={handleLogin}
          >
            {loggingIn ? '登录中…' : '登录顺丰'}
          </button>
        </section>
      )}

      <section class="sf-section sf-seg-section" aria-label="身份静态段设置">
        <div class="sf-section-head">
          <div>
            <strong>身份静态段设置</strong>
            <p>
              {segConfigured ? '已配置离线身份码' : '尚未配置离线身份码'}
              {segConfigured && (
                <button
                  type="button"
                  class="sf-seg-replace"
                  onClick={() => {
                    segInputRef.current?.focus()
                    segInputRef.current?.scrollIntoView?.({ block: 'nearest' })
                  }}
                >
                  · 重新生成/更换
                </button>
              )}
            </p>
          </div>
          {segConfigured && <span class="sf-badge subtle">离线可用</span>}
        </div>
        <div class="sf-sms-row">
          <input
            ref={segInputRef}
            type="text"
            aria-label="静态段输入"
            autoCapitalize="characters"
            autoComplete="off"
            spellcheck={false}
            placeholder="10 位静态段或含 ACS 的完整身份码"
            value={segInput}
            onInput={e => setSegInput((e.currentTarget as HTMLInputElement).value)}
          />
          <button type="button" class="btn soft sf-sms-btn" onClick={handleSaveSeg}>
            保存静态段
          </button>
        </div>
        {rawIdentityCode && (
          <div class="sf-raw-identity" style={{ marginTop: 10, padding: 10, background: '#fff', borderRadius: 12 }}>
            <SfInlineBarcode value={rawIdentityCode} />
            <strong class="pass-scan-text mono" style={{ display: 'block', textAlign: 'center' }}>{rawIdentityCode}</strong>
            <p class="sf-note" style={{ textAlign: 'center', margin: '6px 0 0' }}>
              {segConfigured ? '驿收发在线身份码（本机离线静态段保持不变）' : '驿收发在线身份码（静态段不可提取）'}
            </p>
          </div>
        )}
        <div class="sf-seg-foot">
          <span>静态段仅保存在本机，用于本地按秒计算离线身份码</span>
          {connected && (
            <button
              type="button"
              class="btn-text"
              disabled={Boolean(busyAction)}
              onClick={() => handleExtractIdentity('seg')}
            >
              从顺丰在线提取
            </button>
          )}
        </div>
      </section>

      <section class="sf-section sf-yjy-section" aria-label="驿收发凭证导入">
        <button
          type="button"
          class="sf-fold-toggle"
          aria-expanded={yjyOpen}
          aria-controls="sf-yjy-body"
          onClick={() => setYjyOpen(open => !open)}
        >
          <span>
            <Link2 size={16} aria-hidden="true" />
            驿收发凭证导入（查运单轨迹）
          </span>
          {yjyOpen ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
        </button>
        {yjyOpen && (
          <div class="sf-yjy-body" id="sf-yjy-body">
            <p class="sf-note">
              顺丰短信通道提供校园取件码与身份码；若有运单号列表与物流轨迹需求，可粘贴驿收发小程序的 YJY-Auth 凭证（加密存于服务端，随时可解绑）。
            </p>
            <div class="sf-sms-row">
              <input
                type="password"
                aria-label="YJY-Auth 凭证"
                autoComplete="off"
                spellcheck={false}
                placeholder="粘贴 YJY-Auth 凭证"
                value={yjyToken}
                onInput={e => setYjyToken((e.currentTarget as HTMLInputElement).value)}
              />
              <button
                type="button"
                class="btn soft sf-sms-btn"
                disabled={Boolean(busyAction) || !yjyToken.trim()}
                onClick={handleYjyBind}
              >
                验证并绑定
              </button>
            </div>
          </div>
        )}
      </section>

      <footer class="sf-official-footer">
        <a href="https://www.sf-express.com/" target="_blank" rel="noopener noreferrer">
          顺丰速运官网
          <ExternalLink size={13} aria-hidden="true" />
        </a>
        <span>微信搜索「顺丰速运+」小程序可查看完整包裹与身份码</span>
      </footer>

      {geetestOpen && (
        <div class="sf-gt-overlay" onClick={e => { if (e.target === e.currentTarget) setGeetestOpen(false) }}>
          <div class="sf-gt-modal" role="dialog" aria-modal="true" aria-label="安全验证">
            <div class="sf-gt-head">
              <strong>
                <ShieldCheck size={17} aria-hidden="true" />
                安全验证
              </strong>
              <button
                type="button"
                class="icon-circle"
                aria-label="关闭验证"
                onClick={() => setGeetestOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <GeetestCaptcha
              key={geetestKey}
              onSuccess={result => { void handleGeetestSuccess(result) }}
              onError={msg => onToast(msg, true)}
            />
            <p class="sf-gt-hint">请完成滑块验证后自动发送短信</p>
          </div>
        </div>
      )}
    </div>
  )
}
