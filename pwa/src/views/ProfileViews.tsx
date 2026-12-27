import { BrandLogo } from '../components/BrandLogo'
import type { ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import {
  Activity, Bell, Calendar, Check, ChevronLeft, ChevronRight, Compass, Download, Droplets,
  GraduationCap, KeyRound, Loader2, LogOut, MessageSquare, Package, Send,
  Smartphone, Trash2, Upload, WashingMachine,
} from 'lucide-preact'
import { api } from '../api'
import { PALETTES, type PaletteId, type ThemeMode } from '../theme'
import { Segmented, SubHeader, fmtClock, maskPhone } from '../components/Primitives'
import type { AccountsSummary, AppState, FeedbackTicket, SubRoute } from '../types'

export function ProfileTabView({
  state,
  accounts,
  palette,
  mode,
  repliedCount,
  onChangePalette,
  onChangeMode,
  onOpenSub,
  onOpenTeachingLogin,
  onOpenTerm,
  onOpenImport,
  onExportBackup,
  onOpenInstall,
  onClearAll,
}: {
  state: AppState
  accounts: AccountsSummary
  palette: PaletteId
  mode: ThemeMode
  repliedCount: number
  onChangePalette: (p: PaletteId) => void
  onChangeMode: (m: ThemeMode) => void
  onOpenSub: (sub: Exclude<SubRoute, null>) => void
  onOpenTeachingLogin: () => void
  onOpenTerm: () => void
  onOpenImport: () => void
  onExportBackup: () => void
  onOpenInstall: () => void
  onClearAll: () => void
}) {
  const student = accounts.teaching.student
  const displayName = student?.name || state.studentName || (accounts.teaching.connected ? accounts.teaching.account || '泥石同学' : state.demo ? '演示模式' : '未登录教务')
  const avatarText = (student?.name || state.studentName || '').slice(0, 1)
  const connectedCount = [
    accounts.teaching.connected,
    accounts.xuexitong.connected,
    accounts.water.connected,
    accounts.wash.connected,
    accounts.pocket.connected,
  ].filter(Boolean).length
  const palName = PALETTES.find(p => p.id === palette)?.name || '经典深蓝'
  const subTitle = accounts.teaching.connected
    ? [accounts.teaching.account, student?.major || student?.className || '郑州师范学院'].filter(Boolean).join(' · ')
    : '登录教务，同步个人课表'

  return (
    <div class="tab-view profile-view">
      {/* 移动端：湖畔小黄车天光顶幅 */}
      <header class="tab-horizon profile-horizon mobile-only">
        <div class="profile-sky-id">
          {avatarText ? <div class="avatar-circle">{avatarText}</div> : <BrandLogo label="泥石" />}
          <div style={{ flex: 1, minWidth: 0 }}>
            <strong>{displayName}</strong>
            <small>{subTitle}</small>
          </div>
          <button type="button" class="sky-btn" onClick={accounts.teaching.connected ? () => onOpenSub('accounts') : onOpenTeachingLogin}>
            {accounts.teaching.connected ? '账户' : '登录'}
          </button>
        </div>
      </header>

      <div class="horizon-sheet">
        <div class="profile-desktop-id">
          {avatarText ? <div class="avatar-circle">{avatarText}</div> : <BrandLogo label="泥石" />}
          <div style={{ flex: 1, minWidth: 0 }}>
            <strong>{displayName}</strong>
            <small>{subTitle}</small>
          </div>
          <button type="button" class="btn primary sm" onClick={accounts.teaching.connected ? () => onOpenSub('accounts') : onOpenTeachingLogin}>
            {accounts.teaching.connected ? '账户' : '登录'}
          </button>
        </div>

        {/* 实时湖畔主题工坊（点按直接换色，上方校景天光同步变化） */}
        <section class="palette-atelier">
          <div class="palette-atelier-head">
            <span>主题天光 · {palName}</span>
            <div class="mode-pills" role="group" aria-label="显示模式">
              {([['light', '浅色'], ['dark', '深色'], ['system', '自动']] as const).map(([m, label]) => (
                <button key={m} type="button" class={mode === m ? 'on' : ''} aria-pressed={mode === m} onClick={() => onChangeMode(m)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div class="palette-strip">
            {PALETTES.map(p => {
              const on = p.id === palette
              const c1 = p.id === 'obsidian' ? '#d8f4f8' : p.light['--accent-soft']
              const c3 = p.id === 'obsidian' ? '#0d1217' : p.dark['--recess']
              return (
                <button key={p.id} type="button" class={`palette-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onChangePalette(p.id)}>
                  <i style={{ background: `linear-gradient(122deg, ${c1} 0 42%, ${p.swatch} 42% 72%, ${c3} 72% 100%)` }} />
                  <span>{p.name.slice(0, 2)}</span>
                </button>
              )
            })}
          </div>
        </section>

        <div class="profile-sections">
          <section class="profile-section">
            <div class="group-label">课程与备份</div>
            <div class="group-card">
              <button type="button" class="group-row" onClick={onOpenTerm}>
                <span class="row-ico"><Calendar size={18} strokeWidth={1.8} /></span>
                <div class="body"><strong>学期与作息</strong><small>开学 {state.termStart} · 共 {state.weekCount} 周 · 13 节作息</small></div>
                <ChevronRight size={15} color="var(--ink-muted)" />
              </button>
              <button type="button" class="group-row" onClick={onOpenImport}>
                <span class="row-ico"><Upload size={18} strokeWidth={1.8} /></span>
                <div class="body"><strong>导入课表、成绩或备份</strong><small>支持正方教务和泥石的 JSON 文件</small></div>
                <ChevronRight size={15} color="var(--ink-muted)" />
              </button>
              <button type="button" class="group-row" onClick={onExportBackup}>
                <span class="row-ico"><Download size={18} strokeWidth={1.8} /></span>
                <div class="body"><strong>导出本地备份</strong><small>含课表、笔记、成绩和本机保存的取件码</small></div>
                <ChevronRight size={15} color="var(--ink-muted)" />
              </button>
            </div>
          </section>

          <section class="profile-section">
            <div class="group-label">校园服务与安装</div>
            <div class="group-card">
              <button type="button" class="group-row" onClick={() => onOpenSub('accounts')}>
                <span class="row-ico"><KeyRound size={18} strokeWidth={1.8} /></span>
                <div class="body"><strong>服务账户</strong><small>管理教务和校园服务登录</small></div>
                <span class="row-val accent">{connectedCount}/5</span>
                <ChevronRight size={15} color="var(--ink-muted)" />
              </button>
              <button type="button" class="group-row" onClick={onOpenInstall}>
                <span class="row-ico"><Smartphone size={18} strokeWidth={1.8} /></span>
                <div class="body"><strong>安装到主屏幕</strong><small>全屏打开，离线也能查看课表</small></div>
                <ChevronRight size={15} color="var(--ink-muted)" />
              </button>
            </div>
          </section>

          <section class="profile-section span-2">
            <div class="group-label">支持与管理</div>
            <div class="group-card">
              <button type="button" class="group-row" onClick={() => onOpenSub('feedback')}>
                <span class="row-ico"><MessageSquare size={18} strokeWidth={1.8} /></span>
                <div class="body"><strong>问题反馈</strong><small>报告问题、提出建议和查看回复</small></div>
                {repliedCount > 0 && <span class="pill-badge ok">{repliedCount} 条新回复</span>}
                <ChevronRight size={15} color="var(--ink-muted)" />
              </button>
              <a class="group-row" href="./admin">
                <span class="row-ico"><Activity size={18} strokeWidth={1.8} /></span>
                <div class="body"><strong>运营总览后台</strong><small>查看使用统计，管理公告与反馈</small></div>
                <ChevronRight size={15} color="var(--ink-muted)" />
              </a>
            </div>
          </section>
        </div>

        <section class="profile-danger">
          <button type="button" class="group-row" onClick={onClearAll}>
            <span class="row-ico danger"><Trash2 size={18} strokeWidth={1.8} /></span>
            <div class="body"><strong>清空本地所有数据</strong><small>清除本机课表、成绩与缓存设置，无法撤销</small></div>
          </button>
        </section>
        <p class="profile-foot">泥石 · 非官方校园应用</p>
      </div>
    </div>
  )
}

export function AppearancePage({
  palette,
  mode,
  onChangePalette,
  onChangeMode,
  onBack,
}: {
  palette: PaletteId
  mode: ThemeMode
  onChangePalette: (p: PaletteId) => void
  onChangeMode: (m: ThemeMode) => void
  onBack: () => void
}) {
  const cur = PALETTES.find(p => p.id === palette) || PALETTES[0]
  return (
    <div class="sub-view">
      <header class="tab-horizon" style={{ '--horizon-pos': '64% 44%' }}>
        <div class="grades-top-bar" style={{ marginBottom: 14 }}>
          <button type="button" class="icon-circle" onClick={onBack} aria-label="返回">
            <ChevronLeft size={21} strokeWidth={2.2} />
          </button>
          <h1>外观与主题</h1>
          <span style={{ width: 36 }} />
        </div>
        <h2 style={{ margin: 0, fontSize: 24, fontWeight: 600, color: '#fff' }}>{cur.name}</h2>
        <p class="tab-horizon-sub">{cur.desc}</p>
      </header>

      <div class="horizon-sheet">
        <div class="group-label" style={{ marginTop: 0 }}>显示模式</div>
        <Segmented
          value={mode}
          onChange={onChangeMode}
          options={[
            { value: 'light', label: '浅色' },
            { value: 'dark', label: '深色' },
            { value: 'system', label: '自动' },
          ]}
        />

        <div class="group-label">主题配色</div>
        <div class="swatch-grid">
          {PALETTES.map(p => {
            const on = p.id === palette
            const c1 = p.id === 'obsidian' ? '#d8f4f8' : p.light['--accent-soft']
            const c3 = p.id === 'obsidian' ? '#0d1217' : p.dark['--recess']
            return (
              <button key={p.id} type="button" class={`swatch-card ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onChangePalette(p.id)}>
                <span
                  class="swatch-sample"
                  style={{
                    background: `linear-gradient(118deg, ${c1} 0 44%, ${p.swatch} 44% 72%, ${c3} 72% 100%)`,
                  }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <strong style={{ display: 'block', fontSize: 14.5 }}>{p.name}</strong>
                  <small style={{ color: 'var(--ink-mid)', fontSize: 12 }}>{p.desc}</small>
                </div>
                {on && <span class="swatch-selected"><Check size={14} strokeWidth={3} /></span>}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export function AccountsPage({
  accounts,
  onOpenTeachingLogin,
  onOpenSub,
  onLogoutService,
  onBack,
}: {
  accounts: AccountsSummary
  onOpenTeachingLogin: () => void
  onOpenSub: (sub: Exclude<SubRoute, null>) => void
  onLogoutService: (service: 'teaching' | 'xuexitong' | 'water' | 'wash' | 'pocket' | 'pickup') => Promise<void>
  onBack: () => void
}) {
  const rows: {
    key: 'teaching' | 'xuexitong' | 'water' | 'wash' | 'pocket' | 'pickup'
    name: string
    connected: boolean
    detail: string
    icon: ComponentChildren
    onConnect: () => void
  }[] = [
    {
      key: 'teaching',
      name: '正方教务系统',
      connected: accounts.teaching.connected,
      detail: accounts.teaching.connected ? `${accounts.teaching.account} · ${accounts.teaching.student?.name || '已认证'}` : '同步课表、成绩、考试与空教室',
      icon: <GraduationCap size={18} />,
      onConnect: onOpenTeachingLogin,
    },
    {
      key: 'xuexitong',
      name: '超星学习通',
      connected: accounts.xuexitong.connected,
      detail: accounts.xuexitong.connected ? `${accounts.xuexitong.account} · 通知已连通` : '作业截止提醒、调课提取与备用课表',
      icon: <Bell size={18} />,
      onConnect: () => onOpenSub('notices'),
    },
    {
      key: 'water',
      name: '慧生活 798 喝水',
      connected: accounts.water.connected,
      detail: accounts.water.connected ? maskPhone(accounts.water.phone) : '扫码绑定与一键启动直饮水机',
      icon: <Droplets size={18} />,
      onConnect: () => onOpenSub('water'),
    },
    {
      key: 'wash',
      name: '企鹅自助洗衣',
      connected: accounts.wash.connected,
      detail: accounts.wash.connected ? maskPhone(accounts.wash.phone) : '常用空机状态与扫码下单',
      icon: <WashingMachine size={18} />,
      onConnect: () => onOpenSub('wash'),
    },
    {
      key: 'pocket',
      name: 'PU 口袋第二课堂',
      connected: accounts.pocket.connected,
      detail: accounts.pocket.connected ? (accounts.pocket.realname || accounts.pocket.studentId || '已连接') : '二课学分、活动报名与定位签到',
      icon: <Compass size={18} />,
      onConnect: () => onOpenSub('pocket'),
    },
    {
      key: 'pickup',
      name: '淘宝 / 菜鸟快递',
      connected: Boolean(accounts.pickup?.taobao?.connected),
      detail: accounts.pickup?.taobao?.connected
        ? (accounts.pickup.taobao.nick || maskPhone(accounts.pickup.taobao.mobile) || '已连接菜鸟驿站')
        : '同步待取包裹、菜鸟出库条码与淘宝身份码',
      icon: <Package size={18} />,
      onConnect: () => onOpenSub('pickup'),
    },
  ]

  return (
    <div class="sub-view">
      <SubHeader title="校园服务账户" onBack={onBack} />
      <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--ink-mid)' }}>
        各项服务需分别登录。泥石加密保存会话，不保存密码。
      </p>
      <div class="group-card">
        {rows.map(r => (
          <div key={r.key} class="group-row">
            <span class={`row-ico ${r.connected ? 'accent' : ''}`}>{r.icon}</span>
            <div class="body">
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                <strong>{r.name}</strong>
                {r.connected && <span class="pill-badge ok">已连接</span>}
              </div>
              <small>{r.detail}</small>
            </div>
            {r.connected ? (
              <button type="button" class="btn-text danger" onClick={() => onLogoutService(r.key)}>
                <LogOut size={15} />退出
              </button>
            ) : (
              <button type="button" class="btn soft sm" onClick={r.onConnect}>去连接</button>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

export function FeedbackPage({
  onBack,
  onToast,
}: {
  onBack: () => void
  onToast: (msg: string, err?: boolean) => void
}) {
  const [items, setItems] = useState<FeedbackTicket[]>([])
  const [category, setCategory] = useState('功能建议')
  const [contact, setContact] = useState('')
  const [text, setText] = useState('')
  const [replies, setReplies] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  const load = async () => {
    try {
      const res = await api<{ items: FeedbackTicket[] }>('/api/feedback')
      setItems(res.items || [])
    } catch { /* ignore when offline */ }
  }

  useEffect(() => { load() }, [])

  const submit = async (e: Event) => {
    e.preventDefault()
    if (!text.trim()) return onToast('请先写下你的反馈内容', true)
    setBusy(true)
    try {
      const res = await api<{ items: FeedbackTicket[] }>('/api/feedback', {
        category, contact: contact.trim(), message: text.trim(),
      })
      setItems(res.items || [])
      setText('')
      onToast('反馈已提交，管理员回复后会在此显示')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '提交失败', true)
    } finally { setBusy(false) }
  }

  const sendReply = async (id: string) => {
    const msg = (replies[id] || '').trim()
    if (!msg) return
    setBusy(true)
    try {
      const res = await api<{ items: FeedbackTicket[] }>('/api/feedback/reply', { id, text: msg })
      setItems(res.items || [])
      setReplies(r => ({ ...r, [id]: '' }))
      onToast('已发送补充说明')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '发送失败', true)
    } finally { setBusy(false) }
  }

  return (
    <div class="sub-view">
      <SubHeader title="问题反馈" onBack={onBack} />

      <form class="card" style={{ marginBottom: 16 }} onSubmit={submit} noValidate>
        <strong style={{ display: 'block', fontSize: 16, marginBottom: 12 }}>提交新工单</strong>
        <div class="field-grid">
          <div class="field">
            <label>反馈类型</label>
            <select value={category} onChange={e => setCategory((e.target as HTMLSelectElement).value)}>
              <option value="功能建议">功能建议</option>
              <option value="Bug 反馈">Bug 反馈</option>
              <option value="接口适配">教务/服务适配</option>
              <option value="其他">其他</option>
            </select>
          </div>
          <div class="field">
            <label>联系方式（选填）</label>
            <input value={contact} onInput={e => setContact((e.target as HTMLInputElement).value)} placeholder="QQ / 微信 / 邮箱" />
          </div>
        </div>
        <div class="field">
          <label>详细说明</label>
          <textarea rows={3} value={text} onInput={e => setText((e.target as HTMLTextAreaElement).value)} placeholder="描述你遇到的问题或想要的新功能…" />
        </div>
        <button type="submit" class="btn primary full" disabled={busy}>
          {busy ? <Loader2 size={16} class="spin" /> : <Send size={15} />}提交反馈
        </button>
      </form>

      <div class="section-label"><span>我的反馈记录</span><small>{items.length} 条</small></div>
      {items.length ? (
        <div style={{ display: 'grid', gap: 10 }}>
          {items.map(t => (
            <div key={t.id} class="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <strong>[{t.category}] #{t.id.slice(-6)}</strong>
                <span class={`pill-badge ${t.status === 'replied' ? 'ok' : t.status === 'open' ? 'warn' : ''}`}>
                  {t.status === 'replied' ? '已回复' : t.status === 'open' ? '待处理' : '已关闭'}
                </span>
              </div>
              {t.messages.map((m, i) => (
                <div key={i} class={`chat-msg ${m.role === 'admin' ? 'admin' : ''}`}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--ink-muted)', marginBottom: 3 }}>
                    <strong>{m.role === 'admin' ? '开发者回复' : '我'}</strong>
                    <span>{fmtClock(m.ts)}</span>
                  </div>
                  {m.text}
                </div>
              ))}
              {t.status !== 'closed' && (
                <div class="captcha-row" style={{ marginTop: 10 }}>
                  <input
                    class="inp"
                    placeholder="继续补充说明…"
                    value={replies[t.id] || ''}
                    onInput={e => setReplies(r => ({ ...r, [t.id]: (e.target as HTMLInputElement).value }))}
                  />
                  <button type="button" class="btn soft sm" style={{ height: 42, flexShrink: 0 }} onClick={() => sendReply(t.id)} disabled={busy}>发送</button>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div class="card empty-box"><MessageSquare size={28} /><span>暂无历史反馈记录</span></div>
      )}
    </div>
  )
}
