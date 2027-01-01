import type { ComponentChildren } from 'preact'
import { BrandLogo } from '../components/BrandLogo'
import { useRef, useState } from 'preact/hooks'
import { ArrowRight, Eye, EyeOff, FileUp, Loader2, LockKeyhole, Moon, Play, RefreshCw, ShieldCheck, Sun, UserRound } from 'lucide-preact'
import '../styles/welcome.css'

export function WelcomeView({
  onLogin, onEnterDemo, onOpenImport, onToggleTheme, offline, onUpdate, storageNotice, art,
}: {
  offline: boolean
  onUpdate?: () => void
  storageNotice?: ComponentChildren
  art?: ComponentChildren
  onLogin: (account: string, password: string) => Promise<void>
  onEnterDemo: () => void
  onOpenImport: () => void
  onToggleTheme: () => void
}) {
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [showPwd, setShowPwd] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const accountInput = useRef<HTMLInputElement>(null)
  const passwordInput = useRef<HTMLInputElement>(null)

  const submit = async (e: Event) => {
    e.preventDefault()
    if (busy) return
    if (!account.trim() || !password) {
      setError(!account.trim() ? '请输入你的教务学号' : '请输入教务密码')
      const field = !account.trim() ? accountInput : passwordInput
      field.current?.focus()
      return
    }
    setError('')
    setBusy(true)
    try {
      await onLogin(account.trim(), password)
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main class="welcome">
      <div class="welcome-art" aria-hidden="true">{art}</div>
      {onUpdate && <button type="button" class="welcome-update" onClick={onUpdate} disabled={busy}>
        <RefreshCw size={15} />立即更新
      </button>}
      <button class="theme-switch" type="button" aria-label="切换深浅色" onClick={onToggleTheme}>
        <Sun size={19} class="light-icon" /><Moon size={19} class="dark-icon" />
      </button>
      <section class="welcome-panel">
        <div class="welcome-inner">
          <header class="welcome-brand">
            <span class="welcome-mark-wrap"><BrandLogo label="泥石" /></span>
            <div>
              <h1>欢迎使用<span>泥石</span></h1>
              <p class="welcome-sub" role="status">{offline ? '已离线，可体验演示或导入课表' : '使用郑州师范学院教务账号登录'}</p>
            </div>
          </header>
          {storageNotice}
          <form onSubmit={submit} noValidate onInput={() => setError('')}>
            <label for="login-account">学号</label>
            <div class="sign-field">
              <UserRound size={19} />
              <input id="login-account" ref={accountInput} name="account" type="text" autoComplete="username"
                autoCapitalize="none" enterKeyHint="next" placeholder="请输入教务学号" required readOnly={busy}
                value={account} onInput={e => setAccount(e.currentTarget.value)} />
            </div>
            <label for="login-password">教务密码</label>
            <div class="sign-field">
              <LockKeyhole size={18} />
              <input id="login-password" ref={passwordInput} name="password" type={showPwd ? 'text' : 'password'}
                autoComplete="current-password" enterKeyHint="go" placeholder="请输入教务密码" required readOnly={busy}
                value={password} onInput={e => setPassword(e.currentTarget.value)} />
              <button type="button" class="icon-circle" onClick={() => setShowPwd(v => !v)} aria-label={showPwd ? '隐藏密码' : '显示密码'}>
                {showPwd ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            </div>
            {error && <p class="sign-error" role="alert">{error}</p>}
            <button type="submit" class="btn primary full sign-submit" disabled={busy || offline}>
              {busy ? <><Loader2 size={18} class="spin" />正在验证账号并同步课表…</> : offline ? '联网后登录' : <>登录并同步课表<ArrowRight size={18} /></>}
            </button>
          </form>
          <div class="welcome-div">其他方式</div>
          <div class="welcome-alternatives">
            <button type="button" disabled={busy} onClick={onEnterDemo}><Play size={16} strokeWidth={1.9} />体验演示</button>
            <button type="button" disabled={busy} onClick={onOpenImport}><FileUp size={16} strokeWidth={1.9} />离线导入</button>
          </div>
          <footer class="welcome-foot">
            <p><ShieldCheck size={15} />密码仅用于教务认证，泥石不会保存密码</p>
            <p>泥石为独立开发的非官方校园应用</p>
          </footer>
        </div>
      </section>
    </main>
  )
}
