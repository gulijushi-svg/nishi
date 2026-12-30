import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { encode as encodeQr } from 'uqr'
import {
  Barcode, Copy, Download, ExternalLink, Loader2, Maximize2,
  Package, QrCode, RefreshCw, ShieldCheck, Smartphone, X,
} from 'lucide-preact'
import { api } from '../../api'
import { encodeCode128Modules } from '../../../pickup.js'
import type { AccountsSummary } from '../../types'
import '../../styles/pdd-panel.css'

const PDD_QR_SCAN_DEEP_LINK = 'pinduoduo://com.xunmeng.pinduoduo/qr_scan.html?show_album_button=true'
const PDD_ID_CODE_DEEP_LINK = 'pinduoduo://com.xunmeng.pinduoduo/mdkd/package?tab=ID_CODE&entry_source=11'
const PDD_PACKAGE_DEEP_LINK = 'pinduoduo://com.xunmeng.pinduoduo/mdkd/package'
const PDD_H5_LOGIN = 'https://mobile.yangkeduo.com/login.html'
const PDD_H5_PERSONAL = 'https://mobile.yangkeduo.com/personal.html'
const PDD_WECHAT_URL = 'https://mdkd.pinduoduo.com/weixin/package'
const OFFICIAL_FALLBACK_URL = 'https://mobile.yangkeduo.com/login.html'
const AUTO_REFRESH_MIN_GAP_MS = 60_000

interface IdentityData {
  content: string
  expireAt: number
}

type QrPhase = 'loading' | 'qr' | 'expired' | 'verify-text' | 'verify-official' | 'connected'

function PddQrSvg({ value }: { value: string }) {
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
      class="pdd-qr-svg"
      width={240}
      height={240}
      viewBox={`0 0 ${n} ${n}`}
      shape-rendering="crispEdges"
      role="img"
      aria-label="拼多多登录二维码"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect width={n} height={n} fill="#fff" />
      <path d={rects.join('')} fill="#111" />
    </svg>
  )
}

function PddBarcodeSvg({ value, className = 'pdd-barcode-svg' }: { value: string; className?: string }) {
  const mods: number[] = useMemo(() => {
    try { return encodeCode128Modules(value) || [] } catch { return [] }
  }, [value])
  if (!mods.length) return null
  const h = 84
  let d = ''
  let runStart = -1
  for (let i = 0; i <= mods.length; i++) {
    const on = i < mods.length && mods[i] === 1
    if (on && runStart < 0) runStart = i
    if (!on && runStart >= 0) {
      const w = i - runStart
      d += `M${runStart},0h${w}v${h}h-${w}z`
      runStart = -1
    }
  }
  return (
    <svg
      class={className}
      viewBox={`0 0 ${mods.length} ${h}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`条形码 ${value}`}
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect width={mods.length} height={h} fill="#fff" />
      <path d={d} fill="#111" />
    </svg>
  )
}

function triggerDownload(href: string, filename: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = filename
  a.rel = 'noopener'
  // JSDOM ignores the download attribute and would try to navigate (logging a jsdomError).
  if (/jsdom/i.test(navigator.userAgent || '')) {
    a.addEventListener('click', ev => ev.preventDefault(), { once: true })
  }
  document.body.appendChild(a)
  try { a.click() } finally { a.remove() }
}

function serializeQrSvg(svgEl: SVGSVGElement | null): string {
  if (!svgEl) return ''
  const clone = svgEl.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('width', '480')
  clone.setAttribute('height', '480')
  return new XMLSerializer().serializeToString(clone)
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const timer = window.setTimeout(() => reject(new Error('二维码图像加载超时')), 1800)
    img.onload = () => { window.clearTimeout(timer); resolve(img) }
    img.onerror = () => { window.clearTimeout(timer); reject(new Error('二维码图像加载失败')) }
    img.src = src
  })
}

// ==================== 1. PddLoginModal ====================

export function PddLoginModal({
  open,
  onClose,
  onConnected,
  onToast,
  pollIntervalMs = 3000,
}: {
  open: boolean
  onClose: () => void
  onConnected: (acc: AccountsSummary) => void
  onToast: (msg: string, err?: boolean) => void
  pollIntervalMs?: number
}) {
  const [phase, setPhase] = useState<QrPhase>('loading')
  const [qrContent, setQrContent] = useState('')
  const [createdAt, setCreatedAt] = useState(0)
  const [expireInSec, setExpireInSec] = useState(120)
  const [remainSec, setRemainSec] = useState(120)
  const [message, setMessage] = useState('')
  const [officialUrl, setOfficialUrl] = useState('')
  const [smsCode, setSmsCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [verifyFailed, setVerifyFailed] = useState(false)
  const [errorText, setErrorText] = useState('')

  const genRef = useRef(0)
  const completedRef = useRef(false)
  const mountedRef = useRef(true)
  const openRef = useRef(open)
  openRef.current = open
  const closeBtnRef = useRef<HTMLButtonElement>(null)
  const qrWrapRef = useRef<HTMLDivElement>(null)

  const cbRef = useRef({ onClose, onConnected, onToast })
  cbRef.current = { onClose, onConnected, onToast }

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const completeLogin = useCallback((accounts?: AccountsSummary, toastMsg?: string) => {
    if (completedRef.current) return
    completedRef.current = true
    genRef.current += 1
    if (accounts) cbRef.current.onConnected(accounts)
    if (toastMsg) cbRef.current.onToast(toastMsg)
    cbRef.current.onClose()
  }, [])

  const startQr = useCallback(async () => {
    const gen = ++genRef.current
    completedRef.current = false
    setBusy(true)
    setErrorText('')
    setMessage('')
    setOfficialUrl('')
    setSmsCode('')
    setVerifyFailed(false)
    setPhase('loading')
    try {
      const res = await api<{ qrContent?: string; createdAt?: number; expireInSec?: number }>(
        '/api/pickup/pdd/qr/start',
        {},
      )
      if (gen !== genRef.current || !mountedRef.current || !openRef.current) return
      const content = String(res.qrContent || '')
      if (!content) {
        setErrorText('未获取到登录二维码，请点击刷新重试')
        setPhase('expired')
        return
      }
      const created = Number(res.createdAt) > 0 ? Number(res.createdAt) : Date.now()
      const ttl = Number(res.expireInSec) > 0 ? Number(res.expireInSec) : 120
      setQrContent(content)
      setCreatedAt(created)
      setExpireInSec(ttl)
      setRemainSec(Math.max(0, Math.ceil((created + ttl * 1000 - Date.now()) / 1000)))
      setPhase('qr')
    } catch (err) {
      if (gen !== genRef.current || !mountedRef.current || !openRef.current) return
      setErrorText(err instanceof Error ? err.message : '二维码获取失败，请稍后重试')
      setPhase('expired')
    } finally {
      if (gen === genRef.current && mountedRef.current) setBusy(false)
    }
  }, [])

  // Reset state, lock body scroll, focus close button & bind Escape while open.
  useEffect(() => {
    if (!open) return
    completedRef.current = false
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeBtnRef.current?.focus()

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        cbRef.current.onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    startQr()

    return () => {
      genRef.current += 1
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, startQr])

  // Poll QR status only while phase === 'qr'; clear interval immediately otherwise.
  useEffect(() => {
    if (!open || phase !== 'qr') return
    const gen = genRef.current
    let stopped = false
    let inFlight = false

    const poll = async () => {
      if (stopped || inFlight || completedRef.current || !openRef.current || gen !== genRef.current) return
      inFlight = true
      try {
        const res = await api<{
          status?: string
          verifyKind?: string
          message?: string
          officialUrl?: string
          accounts?: AccountsSummary
        }>('/api/pickup/pdd/qr/poll', {})
        if (stopped || gen !== genRef.current || !mountedRef.current) return
        if (res.status === 'connected') {
          stopped = true
          window.clearInterval(timer)
          setPhase('connected')
          completeLogin(res.accounts, '拼多多已连接')
        } else if (res.status === 'expired') {
          stopped = true
          window.clearInterval(timer)
          setPhase('expired')
        } else if (res.status === 'verify') {
          stopped = true
          window.clearInterval(timer)
          setMessage(String(res.message || ''))
          if (res.verifyKind === 'text') {
            setPhase('verify-text')
          } else {
            setOfficialUrl(String(res.officialUrl || OFFICIAL_FALLBACK_URL))
            setVerifyFailed(false)
            setPhase('verify-official')
          }
        }
      } catch {
        // Transient poll network errors keep the QR screen alive; next tick retries.
      } finally {
        inFlight = false
      }
    }

    const timer = window.setInterval(poll, Math.max(20, pollIntervalMs))
    return () => {
      stopped = true
      window.clearInterval(timer)
    }
  }, [open, phase, pollIntervalMs, completeLogin])

  // QR countdown seconds remaining.
  useEffect(() => {
    if (!open || phase !== 'qr' || !createdAt) return
    const update = () => {
      setRemainSec(Math.max(0, Math.ceil((createdAt + expireInSec * 1000 - Date.now()) / 1000)))
    }
    update()
    const id = window.setInterval(update, 1000)
    return () => window.clearInterval(id)
  }, [open, phase, createdAt, expireInSec])

  const handleSaveQr = async () => {
    try {
      const svgEl = (qrWrapRef.current?.querySelector('svg.pdd-qr-svg') as SVGSVGElement | null) || null
      const svgText = serializeQrSvg(svgEl)
      if (!svgText) throw new Error('二维码尚未生成')

      let pngDataUrl = ''
      // JSDOM without the optional `canvas` package emits a jsdomError from getContext();
      // only attempt rasterization in real browser engines.
      if (!/jsdom/i.test(navigator.userAgent || '')) {
        try {
          const canvas = document.createElement('canvas')
          canvas.width = 480
          canvas.height = 480
          const ctx = canvas.getContext('2d')
          if (!ctx) throw new Error('Canvas 2D 不可用')
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, 480, 480)
          const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`)
          ctx.drawImage(img, 0, 0, 480, 480)
          pngDataUrl = canvas.toDataURL('image/png')
        } catch {
          pngDataUrl = ''
        }
      }

      if (pngDataUrl) {
        triggerDownload(pngDataUrl, 'nishi-pdd-login.png')
        cbRef.current.onToast('二维码图片已保存，请在拼多多 App 扫一扫中选择相册图片')
      } else {
        // Fallback to SVG download (also works on browsers blocking canvas export).
        let svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`
        let objectUrl = ''
        try {
          if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            objectUrl = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' }))
            svgUrl = objectUrl
          }
        } catch { /* use data URI */ }
        try {
          triggerDownload(svgUrl, 'nishi-pdd-login.svg')
        } finally {
          if (objectUrl) {
            try { URL.revokeObjectURL(objectUrl) } catch { /* ignore */ }
          }
        }
        cbRef.current.onToast('已下载二维码文件；如无法识别，请截屏后在拼多多 App 扫一扫中选择相册图片', true)
      }
    } catch {
      try {
        cbRef.current.onToast('保存失败，请直接截屏后在拼多多 App 扫一扫 → 相册中选择识别', true)
      } catch { /* never throw */ }
    }
  }

  const handleSmsSubmit = async () => {
    const code = smsCode.trim()
    if (!code || busy) return
    const gen = genRef.current
    setBusy(true)
    try {
      const res = await api<{ connected?: boolean; verifyKind?: string; officialUrl?: string; message?: string; accounts?: AccountsSummary }>(
        '/api/pickup/pdd/verify/sms',
        { code },
      )
      if (gen !== genRef.current || !mountedRef.current) return
      if (res.connected) {
        completeLogin(res.accounts)
      } else if (res.verifyKind === 'text') {
        setMessage(res.message || '需要继续完成短信验证，请输入验证码')
        setSmsCode('')
        setVerifyFailed(false)
        setPhase('verify-text')
      } else if (res.verifyKind === 'official') {
        setOfficialUrl(res.officialUrl || OFFICIAL_FALLBACK_URL)
        setMessage(res.message || '')
        setVerifyFailed(false)
        setPhase('verify-official')
      } else {
        cbRef.current.onToast('验证未通过，请检查验证码', true)
      }
    } catch (err) {
      if (gen !== genRef.current || !mountedRef.current) return
      cbRef.current.onToast(err instanceof Error ? err.message : '验证请求失败，请稍后重试', true)
    } finally {
      if (gen === genRef.current && mountedRef.current) setBusy(false)
    }
  }

  const handleOfficialFinish = async () => {
    if (busy) return
    const gen = genRef.current
    setBusy(true)
    try {
      const res = await api<{ connected?: boolean; accounts?: AccountsSummary }>(
        '/api/pickup/pdd/verify/finish',
        {},
      )
      if (gen !== genRef.current || !mountedRef.current) return
      if (res.connected && res.accounts) {
        completeLogin(res.accounts, '拼多多已连接')
      } else {
        setVerifyFailed(true)
        cbRef.current.onToast('尚未完成验证或二维码已过期，可重新扫码', true)
      }
    } catch (err) {
      if (gen !== genRef.current || !mountedRef.current) return
      setVerifyFailed(true)
      cbRef.current.onToast(err instanceof Error ? err.message : '尚未完成验证或二维码已过期，可重新扫码', true)
    } finally {
      if (gen === genRef.current && mountedRef.current) setBusy(false)
    }
  }

  if (!open) return null

  return (
    <div
      class="pdd-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="拼多多扫码登录"
      onClick={e => { if (e.target === e.currentTarget) cbRef.current.onClose() }}
    >
      <div class="pdd-modal-card" onClick={e => e.stopPropagation()}>
        <div class="pdd-modal-handle" aria-hidden="true" />
        <div class="pdd-modal-head">
          <h3>拼多多扫码登录</h3>
          <button
            type="button"
            ref={closeBtnRef}
            class="pdd-modal-close"
            aria-label="关闭登录"
            onClick={() => cbRef.current.onClose()}
          >
            <X size={18} />
          </button>
        </div>

        {phase === 'loading' && (
          <div class="pdd-loading-box">
            <Loader2 size={22} class="spin" />
            <span>正在生成拼多多登录二维码…</span>
          </div>
        )}

        {phase === 'qr' && qrContent && (
          <div class="pdd-qr-wrap">
            <div class="pdd-qr-surface" ref={qrWrapRef}>
              <PddQrSvg value={qrContent} />
            </div>
            <div class="pdd-qr-status">
              <strong>等待拼多多 App 扫码确认</strong>
              <span>二维码有效期剩余 {remainSec} 秒</span>
            </div>
            <div class="pdd-hint-box">
              同一台手机操作：点「保存二维码」，再打开拼多多 App → 扫一扫 → 相册选图识别（扫码登录不会挤掉拼多多 App 登录态）
            </div>
            <div class="pdd-modal-actions">
              <button type="button" class="btn soft full" onClick={handleSaveQr}>
                <Download size={16} />保存二维码
              </button>
            </div>
            <div class="pdd-modal-scan-link">
              <a class="btn-text" href={PDD_QR_SCAN_DEEP_LINK}>打开拼多多扫一扫</a>
            </div>
          </div>
        )}

        {phase === 'expired' && (
          <div class="pdd-qr-wrap">
            <div class="pdd-qr-status">
              <strong>二维码已过期</strong>
              <span>{errorText || '请刷新二维码后重新使用拼多多 App 扫码'}</span>
            </div>
            <div class="pdd-hint-box">
              扫码登录不会退出你手机上的拼多多 App；二维码约 2 分钟有效，过期后刷新即可。
            </div>
            <div class="pdd-modal-actions">
              <button type="button" class="btn primary full" disabled={busy} onClick={() => startQr()}>
                <RefreshCw size={16} class={busy ? 'spin' : ''} />刷新二维码
              </button>
            </div>
          </div>
        )}

        {phase === 'verify-text' && (
          <div>
            <p class="pdd-verify-msg">{message || '为保障账号安全，请输入短信验证码完成二次验证。'}</p>
            <input
              class="pdd-sms-input"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={8}
              placeholder="短信验证码"
              value={smsCode}
              onInput={e => setSmsCode((e.target as HTMLInputElement).value)}
            />
            <button
              type="button"
              class="btn primary full"
              disabled={busy || !smsCode.trim()}
              onClick={handleSmsSubmit}
            >
              {busy ? '验证中…' : '提交验证'}
            </button>
          </div>
        )}

        {phase === 'verify-official' && (
          <div>
            <p class="pdd-verify-msg">{message || '拼多多要求进行安全验证，请在新打开的官方页面完成验证后返回点击继续。'}</p>
            <div class="pdd-modal-actions">
              <a class="btn soft full" href={officialUrl || OFFICIAL_FALLBACK_URL} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={15} />打开官方验证页
              </a>
              <button type="button" class="btn primary full" disabled={busy} onClick={handleOfficialFinish}>
                {busy ? '正在确认…' : '我已完成验证，继续登录'}
              </button>
              {verifyFailed && (
                <button type="button" class="btn-text" style={{ justifySelf: 'center' }} onClick={() => startQr()}>
                  重新扫码
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ==================== 2. PddIdentityCard ====================

export function PddIdentityCard({
  connected,
  accountKey,
  onLoginClick,
  onToast,
}: {
  connected: boolean
  accountKey?: string
  onLoginClick: () => void
  onToast: (msg: string, err?: boolean) => void
}) {
  const [identity, setIdentity] = useState<IdentityData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const [bright, setBright] = useState(false)

  const reqIdRef = useRef(0)
  const lastAutoFetchRef = useRef(0)
  const mountedRef = useRef(true)
  const brightCloseRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const fetchIdentity = useCallback(async () => {
    const reqId = ++reqIdRef.current
    setLoading(true)
    setError('')
    try {
      const res = await api<{ identity?: { type?: string; content?: string; expireAt?: number } }>(
        '/api/pickup/pdd/identity',
      )
      if (reqId !== reqIdRef.current || !mountedRef.current) return
      const raw = res.identity
      const content = String(raw?.content || '')
      if (!content) {
        setError('暂未获取到身份码，请稍后点击刷新重试')
        return
      }
      const expireAt = Number(raw?.expireAt) > 0 ? Number(raw?.expireAt) : Date.now() + 600_000
      setIdentity({ content, expireAt })
      setNow(Date.now())
    } catch (err) {
      if (reqId !== reqIdRef.current || !mountedRef.current) return
      setError(err instanceof Error ? err.message : '获取身份码失败，请检查网络后重试')
    } finally {
      if (reqId === reqIdRef.current && mountedRef.current) setLoading(false)
    }
  }, [])

  // Fetch once per connected mount and refetch when the PDD account identity changes.
  useEffect(() => {
    reqIdRef.current += 1
    setIdentity(null)
    setError('')
    setBright(false)
    setLoading(false)
    lastAutoFetchRef.current = 0
    if (connected) fetchIdentity()
    return () => { reqIdRef.current += 1 }
  }, [connected, accountKey, fetchIdentity])

  const expired = Boolean(identity && identity.expireAt <= now)
  const remainingSec = identity ? Math.max(0, Math.ceil((identity.expireAt - now) / 1000)) : 0

  // 1s countdown interval; stops completely on expiry (no spin-loop fetching).
  useEffect(() => {
    if (!connected || !identity) return
    setNow(Date.now())
    const id = window.setInterval(() => {
      const t = Date.now()
      setNow(t)
      if (identity.expireAt <= t) window.clearInterval(id)
    }, 1000)
    return () => window.clearInterval(id)
  }, [connected, identity])

  // Auto-refresh once when returning to a visible tab with an expired code (>=60s gap).
  useEffect(() => {
    if (!connected) return
    const onVis = () => {
      if (document.visibilityState !== 'visible') return
      if (!identity || identity.expireAt > Date.now()) return
      const t = Date.now()
      if (t - lastAutoFetchRef.current < AUTO_REFRESH_MIN_GAP_MS) return
      lastAutoFetchRef.current = t
      fetchIdentity()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [connected, identity, fetchIdentity])

  // Fullscreen bright overlay: Escape, body scroll lock, focus management.
  useEffect(() => {
    if (!bright) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    brightCloseRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setBright(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [bright])

  if (!connected) {
    return (
      <div class="pdd-panel">
        <h3 class="pdd-panel-title"><QrCode size={17} />拼多多身份码</h3>
        <p class="pdd-panel-sub">
          拼多多身份码为短时动态条码（约 10 分钟有效），需登录后获取；也可直接打开拼多多 App 出示官方身份码。
        </p>
        <div class="pdd-modal-actions">
          <button type="button" class="btn primary full" onClick={onLoginClick}>
            <Smartphone size={16} />扫码登录多多驿站
          </button>
          <a class="btn soft full" href={PDD_ID_CODE_DEEP_LINK}>
            打开拼多多 App 身份码
          </a>
        </div>
        <a class="btn-text pdd-h5-fallback" href={PDD_H5_LOGIN} target="_blank" rel="noopener noreferrer">
          H5 网页登录<ExternalLink size={12} />
        </a>
      </div>
    )
  }

  const manualRefresh = () => {
    if (loading) return
    fetchIdentity()
  }

  return (
    <div class="pdd-panel">
      <div class="pdd-panel-head">
        <div class="pdd-panel-head-text">
          <span class="pdd-id-tag"><Barcode size={13} />多多驿站</span>
          <h3 class="pdd-panel-title">驿站取件身份条码</h3>
          <p class="pdd-panel-sub">将条码对准驿站高拍仪，一次取走名下包裹</p>
        </div>
      </div>

      {identity ? (
        <>
          <div class="pdd-scan-box">
            <PddBarcodeSvg value={identity.content} />
            <strong class="pass-scan-text mono pdd-scan-code">{identity.content}</strong>
          </div>
          <div class="pdd-id-status-row">
            {expired ? (
              <span class="pdd-id-countdown expired">已到期，点击刷新</span>
            ) : (
              <span>剩余有效时间 <strong class="pdd-id-countdown">{remainingSec}</strong> 秒</span>
            )}
            <span>Code 128</span>
          </div>
          {error && <p class="pdd-inline-error">{error}</p>}
          <div class="pdd-id-actions">
            <button type="button" class="btn soft" disabled={loading} onClick={manualRefresh}>
              <RefreshCw size={14} class={loading ? 'spin' : ''} />{expired ? '已到期，点击刷新' : '刷新'}
            </button>
            <button type="button" class="btn primary" disabled={expired || loading} onClick={() => setBright(true)}>
              <Maximize2 size={14} />全屏亮码
            </button>
          </div>
        </>
      ) : loading ? (
        <div class="pdd-loading-box">
          <Loader2 size={22} class="spin" />
          <span>正在获取拼多多身份码…</span>
        </div>
      ) : (
        <div>
          <p class="pdd-inline-error">{error || '身份码加载失败'}</p>
          <div class="pdd-id-actions">
            <button type="button" class="btn soft" disabled={loading} onClick={manualRefresh}>
              <RefreshCw size={14} />重试获取
            </button>
          </div>
        </div>
      )}

      {bright && identity && !expired && (
        <div class="pdd-bright-overlay" role="dialog" aria-modal="true" aria-label="拼多多全屏身份码">
          <div class="pdd-bright-top">
            <strong>多多驿站身份码</strong>
            <button
              type="button"
              ref={brightCloseRef}
              class="pdd-bright-close"
              aria-label="关闭全屏亮码"
              onClick={() => setBright(false)}
            >
              <X size={22} />
            </button>
          </div>
          <div class="pdd-bright-surface">
            <PddBarcodeSvg value={identity.content} />
            <strong class="pdd-bright-code">{identity.content}</strong>
          </div>
          <p class="pdd-bright-tip">请保持屏幕常亮，将条码对准驿站高拍仪扫描区域</p>
        </div>
      )}
    </div>
  )
}

// ==================== 3. PddAccountCard ====================

export function PddAccountCard({
  accounts,
  session,
  onAccountsChange,
  onSynced,
  onToast,
}: {
  accounts: AccountsSummary
  session: AbortSignal
  onAccountsChange: (a: AccountsSummary) => void
  onSynced: () => Promise<void> | void
  onToast: (m: string, e?: boolean) => void
}) {
  const [localOpen, setLocalOpen] = useState(false)
  const [syncBusy, setSyncBusy] = useState(false)
  const [logoutBusy, setLogoutBusy] = useState(false)
  const pdd = accounts?.pickup?.pdd
  const connected = Boolean(pdd?.connected)
  const userId = pdd?.userId || ''

  const handleSync = async () => {
    if (syncBusy) return
    setSyncBusy(true)
    try {
      await onSynced()
      onToast('多多驿站包裹已同步')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '同步失败，请稍后重试', true)
    } finally {
      setSyncBusy(false)
    }
  }

  const handleLogout = async () => {
    if (logoutBusy) return
    setLogoutBusy(true)
    try {
      const res = await api<{ accounts?: AccountsSummary }>(
        '/api/pickup/pdd/logout',
        {},
        session?.aborted ? undefined : session,
      )
      if (res.accounts) onAccountsChange(res.accounts)
      onToast('已解绑拼多多')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '解绑失败，请稍后重试', true)
    } finally {
      setLogoutBusy(false)
    }
  }

  if (connected) {
    return (
      <div class="pdd-panel">
        <div class="pdd-panel-head">
          <div class="pdd-panel-head-text">
            <h3 class="pdd-panel-title">
              <span class="pdd-status-dot" />多多驿站已连接{userId ? ` · ${userId}` : ''}
            </h3>
            <p class="pdd-panel-sub">可同步多多驿站包裹列表，并在驿站身份码页获取动态取件条码</p>
          </div>
        </div>
        <div class="pdd-account-actions">
          <button type="button" class="btn soft" disabled={syncBusy} onClick={handleSync}>
            <RefreshCw size={14} class={syncBusy ? 'spin' : ''} />{syncBusy ? '同步中…' : '同步多多驿站'}
          </button>
          <span class="pdd-account-spacer" />
          <button type="button" class="btn-text danger" disabled={logoutBusy} onClick={handleLogout}>
            {logoutBusy ? '解绑中…' : '解绑拼多多'}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div class="pdd-panel">
      <div class="pdd-panel-head">
        <div class="pdd-panel-head-text">
          <h3 class="pdd-panel-title"><Package size={16} />拼多多 / 多多驿站</h3>
          <p class="pdd-panel-sub">扫码登录不挤掉拼多多 App 登录态，连接后可同步驿站包裹与身份码</p>
        </div>
      </div>
      <div class="pdd-account-actions">
        <button type="button" class="btn soft" onClick={() => setLocalOpen(true)}>
          <QrCode size={15} />扫码登录拼多多
        </button>
      </div>
      <PddLoginModal
        open={localOpen}
        onClose={() => setLocalOpen(false)}
        onConnected={acc => { setLocalOpen(false); onAccountsChange(acc) }}
        onToast={onToast}
      />
    </div>
  )
}

// ==================== 4. PddOfficialLinks ====================

export function PddOfficialLinks() {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
  }, [])

  const copyWechat = async () => {
    let ok = false
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(PDD_WECHAT_URL)
        ok = true
      }
    } catch { ok = false }
    if (!ok) {
      try {
        const ta = document.createElement('textarea')
        ta.value = PDD_WECHAT_URL
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        ok = Boolean(document.execCommand?.('copy'))
        ta.remove()
      } catch { ok = false }
    }
    if (ok) {
      setCopied(true)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 2400)
    }
  }

  return (
    <div class="pdd-panel">
      <h3 class="pdd-panel-title"><ShieldCheck size={16} />拼多多官方入口</h3>
      <p class="pdd-panel-sub">不想扫码登录也可直接用官方 App / 网页查看驿站包裹与身份码</p>
      <div class="pdd-links-list">
        <a class="pdd-link-row" href={PDD_PACKAGE_DEEP_LINK}>
          <span>拼多多 App 包裹</span><Package size={15} />
        </a>
        <a class="pdd-link-row" href={PDD_ID_CODE_DEEP_LINK}>
          <span>App 身份码</span><Barcode size={15} />
        </a>
        <a class="pdd-link-row" href={PDD_H5_LOGIN} target="_blank" rel="noopener noreferrer">
          <span>网页登录</span><ExternalLink size={14} />
        </a>
        <a class="pdd-link-row" href={PDD_H5_PERSONAL} target="_blank" rel="noopener noreferrer">
          <span>个人中心</span><ExternalLink size={14} />
        </a>
      </div>
      <div class="pdd-wechat-box">
        <p class="pdd-wechat-hint">微信内查看：复制链接发到微信聊天后点击，或微信搜索「多多驿站」</p>
        <code class="pdd-wechat-url">{PDD_WECHAT_URL}</code>
        <div class="pdd-wechat-actions">
          <button type="button" class="btn soft sm" onClick={copyWechat}>
            <Copy size={13} />复制微信入口链接
          </button>
          {copied && <span class="pdd-copy-ok">已复制</span>}
        </div>
      </div>
    </div>
  )
}
