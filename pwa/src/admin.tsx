import { BrandLogo } from './components/BrandLogo'
import { render } from 'preact'
import { useCallback, useEffect, useState } from 'preact/hooks'
import {
  Activity, CheckCircle2, ChevronLeft, Globe, Loader2, LogOut, Megaphone,
  MessageSquare, Moon, Radio, RefreshCw, Send, Server, ShieldCheck, Sun,
  Trash2, Users,
} from 'lucide-preact'
import './styles/app.css'
import { applyAppearance, loadAppearance } from './theme'

const TOKEN_KEY = 'nishi.admin.token'

interface ProbeItem { name: string; url: string; ok: boolean; status: number; latencyMs: number; error?: string }
interface Overview {
  version: string
  dau: number
  wau: number
  mau: number
  sessions: { total: number; teaching: number; xuexitong: number; services: number }
  requests24h: number
  errorRate: number
  openTickets: number
  totalTickets: number
  activeAnnouncements: number
  trend: { date: string; count: number }[]
  platforms: Record<string, number>
  lastProbe?: { ts: number; items: ProbeItem[] } | null
  announcements: { id: string; title: string; summary: string; content: string; level: string; active: boolean }[]
  feedback: {
    id: string; category: string; contact: string; status: string
    messages: { role: 'user' | 'admin'; text: string; ts: number }[]
  }[]
}

function TrendChart({ trend }: { trend: { date: string; count: number }[] }) {
  if (!trend?.length) return <p style={{ color: 'var(--ink-muted)', fontSize: 13 }}>暂无活跃数据</p>
  const w = 860
  const h = 210
  const padL = 34
  const padR = 18
  const padT = 18
  const padB = 28
  const max = Math.max(4, ...trend.map(t => t.count))
  const stepX = (w - padL - padR) / Math.max(1, trend.length - 1)
  const pts = trend.map((t, i) => ({
    x: padL + i * stepX,
    y: padT + (1 - t.count / max) * (h - padT - padB),
    ...t,
  }))
  const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const area = `${line} L${pts[pts.length - 1].x.toFixed(1)},${h - padB} L${pts[0].x.toFixed(1)},${h - padB} Z`
  const ticks = [0, Math.round(max / 2), max]

  return (
    <svg style={{ width: '100%', height: 'auto', display: 'block' }} viewBox={`0 0 ${w} ${h}`} role="img" aria-label="14日匿名活跃趋势">
      <defs>
        <linearGradient id="adm-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.38" />
          <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      {ticks.map(v => {
        const y = padT + (1 - v / max) * (h - padT - padB)
        return (
          <g key={v}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="currentColor" stroke-opacity="0.1" />
            <text x={padL - 7} y={y + 4} text-anchor="end" font-size="11" fill="currentColor" opacity="0.5">{v}</text>
          </g>
        )
      })}
      <path d={area} fill="url(#adm-grad)" />
      <path d={line} fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" />
      {pts.map(p => (
        <circle key={p.date} cx={p.x} cy={p.y} r="4" fill="var(--accent)">
          <title>{p.date}: {p.count}</title>
        </circle>
      ))}
      {pts.filter((_, i) => i === 0 || i === pts.length - 1 || (i % 3 === 0 && i < pts.length - 2)).map(p => (
        <text key={p.date} x={p.x} y={h - 6} text-anchor="middle" font-size="11" fill="currentColor" opacity="0.55">{p.date}</text>
      ))}
    </svg>
  )
}

function AdminApp() {
  const [dark, setDark] = useState(() => {
    const pref = loadAppearance()
    return applyAppearance(pref.palette, pref.mode, pref.ui)
  })
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY) || '')
  const [tokenInput, setTokenInput] = useState('')
  const [gateErr, setGateErr] = useState('')
  const [data, setData] = useState<Overview | null>(null)
  const [busy, setBusy] = useState(false)
  const [probing, setProbing] = useState(false)
  const [toast, setToast] = useState('')

  // 公告与回复表单
  const [annTitle, setAnnTitle] = useState('')
  const [annLevel, setAnnLevel] = useState<'success' | 'info' | 'warn'>('success')
  const [annSummary, setAnnSummary] = useState('')
  const [annContent, setAnnContent] = useState('')
  const [replies, setReplies] = useState<Record<string, string>>({})

  const notify = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(t => t === msg ? '' : t), 2600)
  }, [])

  const adminApi = useCallback(async <T = Record<string, unknown>>(
    path: string,
    opts: { method?: string; body?: unknown; overrideToken?: string } = {},
  ): Promise<T> => {
    const tk = opts.overrideToken ?? token
    const res = await fetch(path, {
      method: opts.method || (opts.body ? 'POST' : 'GET'),
      headers: {
        Authorization: `Bearer ${tk}`,
        ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    })
    const json = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }))
    if (res.status === 401) {
      sessionStorage.removeItem(TOKEN_KEY)
      setToken('')
      setData(null)
      setGateErr('管理员令牌无效，请核对 NISHI_ADMIN_TOKEN 或 .data/admin.token')
      throw new Error('管理员令牌无效')
    }
    if (!res.ok || json.ok === false) throw new Error(json.error || '请求失败')
    return json as T
  }, [token])

  const loadOverview = useCallback(async (overrideToken?: string) => {
    const tk = overrideToken ?? token
    if (!tk) return
    setBusy(true)
    try {
      const ov = await adminApi<Overview>('./api/admin/overview', { overrideToken: tk })
      setData(ov)
      setGateErr('')
    } catch (err) {
      if (tk) notify(err instanceof Error ? err.message : '读取失败')
    } finally { setBusy(false) }
  }, [adminApi, notify, token])

  useEffect(() => {
    if (token) loadOverview()
  }, [token, loadOverview])

  const toggleTheme = () => {
    const pref = loadAppearance()
    const nextMode = dark ? 'light' : 'dark'
    setDark(applyAppearance(pref.palette, nextMode, pref.ui))
  }

  const submitGate = async (e: Event) => {
    e.preventDefault()
    const clean = tokenInput.trim()
    if (!clean) return
    sessionStorage.setItem(TOKEN_KEY, clean)
    setToken(clean)
    await loadOverview(clean)
  }

  const runProbe = async () => {
    setProbing(true)
    try {
      const res = await adminApi<{ probe: Overview['lastProbe'] }>('./api/admin/probe', { method: 'POST', body: {} })
      setData(prev => prev ? { ...prev, lastProbe: res.probe } : prev)
      notify('6 个校园上游接口探测完成')
    } catch (err) {
      notify(err instanceof Error ? err.message : '探测失败')
    } finally { setProbing(false) }
  }

  const publishAnn = async (e: Event) => {
    e.preventDefault()
    if (!annTitle.trim()) return notify('请填写公告标题')
    try {
      await adminApi('./api/admin/announcements', {
        body: { title: annTitle.trim(), summary: annSummary.trim(), content: annContent.trim(), level: annLevel, active: true },
      })
      setAnnTitle(''); setAnnSummary(''); setAnnContent('')
      notify('公告已发布到学生端首页')
      loadOverview()
    } catch (err) { notify(err instanceof Error ? err.message : '发布失败') }
  }

  const toggleAnn = async (a: Overview['announcements'][0]) => {
    await adminApi('./api/admin/announcements', { body: { ...a, active: !a.active } })
    notify(a.active ? '公告已停用' : '公告已启用')
    loadOverview()
  }

  const deleteAnn = async (id: string) => {
    await adminApi(`./api/admin/announcements?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
    notify('公告已删除')
    loadOverview()
  }

  const replyTicket = async (id: string, close = false) => {
    const text = (replies[id] || '').trim()
    if (!close && !text) return notify('请输入回复内容')
    await adminApi('./api/admin/feedback/reply', { body: { id, text, close } })
    setReplies(r => ({ ...r, [id]: '' }))
    notify(close ? '工单已关闭' : '已回复同学工单')
    loadOverview()
  }

  const platEntries = Object.entries(data?.platforms || {})
  const platTotal = platEntries.reduce((s, [, n]) => s + n, 0) || 1
  const probeItems = data?.lastProbe?.items || []

  return (
    <div style={{ minHeight: '100dvh' }}>
      <header class="sub-header" style={{ margin: 0, maxWidth: 'none', padding: '12px 20px' }}>
        <a class="icon-circle" href="./" aria-label="返回泥石" title="返回泥石">
          <ChevronLeft size={23} strokeWidth={2.2} />
        </a>
        <h1 style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <BrandLogo />
          泥石 · 运营总览
        </h1>
        <div class="sub-right">
          <button type="button" class="icon-circle" onClick={toggleTheme} aria-label="切换明暗主题">
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          {token && (
            <button
              type="button"
              class="icon-circle"
              onClick={() => { sessionStorage.removeItem(TOKEN_KEY); setToken(''); setData(null) }}
              aria-label="退出管理"
            >
              <LogOut size={18} />
            </button>
          )}
        </div>
      </header>

      <main style={{ width: 'min(960px, 100%)', margin: '0 auto', padding: '22px 18px 64px', display: 'grid', gap: 16 }}>
        {!token || !data ? (
          <section class="card tab-view" style={{ maxWidth: 440, width: '100%', margin: '10vh auto 0', padding: 24 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
              <span class="squircle lg"><ShieldCheck size={22} /></span>
              <div>
                <h2 style={{ margin: 0, fontSize: 20 }}>管理员身份验证</h2>
                <small style={{ color: 'var(--ink-mid)' }}>输入服务端 NISHI_ADMIN_TOKEN 或 .data/admin.token</small>
              </div>
            </div>
            {gateErr && <p style={{ color: 'var(--danger)', fontSize: 13 }}>{gateErr}</p>}
            <form onSubmit={submitGate} noValidate>
              <div class="field">
                <label>管理员令牌</label>
                <input
                  type="password"
                  value={tokenInput}
                  onInput={e => setTokenInput((e.target as HTMLInputElement).value)}
                  placeholder="粘贴令牌以解锁运营总览"
                />
              </div>
              <button type="submit" class="btn ice full" disabled={busy || !tokenInput.trim()}>
                {busy ? <><Loader2 size={16} class="spin" />正在验证…</> : '进入运营总览'}
              </button>
            </form>
          </section>
        ) : (
          <div class="tab-view" style={{ display: 'grid', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 28, fontWeight: 600, letterSpacing: '-0.02em' }}>运营总览</h2>
                <p style={{ margin: '5px 0 0', fontSize: 13.5, color: 'var(--ink-mid)' }}>
                  实时掌握匿名日活、有效加密会话、学校上游健康与同学反馈（{data.version}）
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" class="btn primary sm" onClick={runProbe} disabled={probing}>
                  {probing ? <Loader2 size={14} class="spin" /> : <Radio size={14} />}探测学校上游
                </button>
                <button type="button" class="btn soft sm" onClick={() => loadOverview().then(() => notify('数据已刷新'))} disabled={busy}>
                  <RefreshCw size={14} class={busy ? 'spin' : ''} />刷新
                </button>
              </div>
            </div>

            {/* 4 宫格 KPI 指标 */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
              <div class="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, color: 'var(--ink-mid)' }}>
                  <span>今日匿名活跃 (DAU)</span><span class="squircle"><Activity size={16} /></span>
                </div>
                <div style={{ fontSize: 32, fontWeight: 600, margin: '10px 0 4px', fontVariantNumeric: 'tabular-nums' }}>{data.dau}</div>
                <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>7 日 {data.wau} · 30 日 {data.mau}</div>
              </div>

              <div class="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, color: 'var(--ink-mid)' }}>
                  <span>在线有效会话</span><span class="squircle ok"><Users size={16} /></span>
                </div>
                <div style={{ fontSize: 32, fontWeight: 600, margin: '10px 0 4px', fontVariantNumeric: 'tabular-nums' }}>{data.sessions.total}</div>
                <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                  教务 {data.sessions.teaching} · 学习通 {data.sessions.xuexitong} · 服务 {data.sessions.services}
                </div>
              </div>

              <div class="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, color: 'var(--ink-mid)' }}>
                  <span>24h 接口请求</span><span class="squircle warn"><Server size={16} /></span>
                </div>
                <div style={{ fontSize: 32, fontWeight: 600, margin: '10px 0 4px', fontVariantNumeric: 'tabular-nums' }}>{data.requests24h}</div>
                <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>错误率 {data.errorRate}%</div>
              </div>

              <div class="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, color: 'var(--ink-mid)' }}>
                  <span>待处理工单 / 公告</span><span class="squircle danger"><MessageSquare size={16} /></span>
                </div>
                <div style={{ fontSize: 32, fontWeight: 600, margin: '10px 0 4px', fontVariantNumeric: 'tabular-nums' }}>
                  {data.openTickets} / {data.activeAnnouncements}
                </div>
                <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>累计工单 {data.totalTickets}</div>
              </div>
            </div>

            {/* 14日趋势 */}
            <section class="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div>
                  <strong style={{ fontSize: 16 }}>客户端活跃趋势</strong>
                  <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>仅按匿名会话哈希按日去重聚合，不采集个人身份</div>
                </div>
                <span class="pill-badge accent">近 14 天</span>
              </div>
              <TrendChart trend={data.trend} />
            </section>

            {/* 平台分布 + 上游探测 */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
              <section class="card">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                  <Globe size={17} color="var(--accent)" />
                  <strong style={{ fontSize: 16 }}>设备平台分布</strong>
                </div>
                {platEntries.length ? (
                  <div style={{ display: 'grid', gap: 10 }}>
                    {platEntries.map(([name, count]) => {
                      const pct = Math.round((count / platTotal) * 100)
                      return (
                        <div key={name}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                            <strong>{name}</strong><span style={{ color: 'var(--ink-mid)' }}>{count} ({pct}%)</span>
                          </div>
                          <div style={{ height: 7, borderRadius: 999, background: 'var(--surface-2)', overflow: 'hidden', marginTop: 5 }}>
                            <div style={{ width: `${pct}%`, height: '100%', background: 'var(--accent)', borderRadius: 999 }} />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : <p style={{ color: 'var(--ink-muted)', fontSize: 13 }}>暂无平台记录</p>}
              </section>

              <section class="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <strong style={{ fontSize: 16 }}>校园上游接口健康</strong>
                  <button type="button" class="btn-text" onClick={runProbe} disabled={probing}>
                    {probing ? '探测中…' : '立即探测'}
                  </button>
                </div>
                {probeItems.length ? (
                  <div style={{ display: 'grid', gap: 8 }}>
                    {probeItems.map(it => (
                      <div key={it.name} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '9px 12px', borderRadius: 12, background: 'var(--surface-2)' }}>
                        <div style={{ minWidth: 0 }}>
                          <strong style={{ display: 'block', fontSize: 13.5 }}>{it.name}</strong>
                          <small style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{it.url.replace(/^https?:\/\//, '')}</small>
                        </div>
                        <span class={`pill-badge ${it.ok ? 'ok' : 'danger'}`}>
                          {it.ok ? `${it.status} · ${it.latencyMs}ms` : (it.error || `HTTP ${it.status}`)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : <p style={{ color: 'var(--ink-muted)', fontSize: 13 }}>点击右上角「立即探测」检测 6 个校园上游接口延迟</p>}
              </section>
            </div>

            {/* 公告管理 */}
            <section class="card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <Megaphone size={17} color="var(--accent)" />
                <strong style={{ fontSize: 16 }}>首页公告管理</strong>
              </div>
              <form onSubmit={publishAnn} noValidate style={{ marginBottom: 14 }}>
                <div class="field-grid">
                  <div class="field">
                    <label>标题</label>
                    <input value={annTitle} onInput={e => setAnnTitle((e.target as HTMLInputElement).value)} placeholder="如：泥石 PWA v2 已上线" />
                  </div>
                  <div class="field">
                    <label>样式级别</label>
                    <select value={annLevel} onChange={e => setAnnLevel((e.target as HTMLSelectElement).value as 'success' | 'info' | 'warn')}>
                      <option value="success">绿色（更新 / 利好）</option>
                      <option value="info">蓝色（常规通知）</option>
                      <option value="warn">橙色（维护 / 提醒）</option>
                    </select>
                  </div>
                </div>
                <div class="field">
                  <label>首页卡片摘要</label>
                  <input value={annSummary} onInput={e => setAnnSummary((e.target as HTMLInputElement).value)} placeholder="一句话摘要，显示在学生端首页横幅" />
                </div>
                <div class="field">
                  <label>正文详情</label>
                  <textarea rows={2} value={annContent} onInput={e => setAnnContent((e.target as HTMLTextAreaElement).value)} placeholder="点击横幅后弹窗展示的完整说明" />
                </div>
                <button type="submit" class="btn primary sm"><CheckCircle2 size={14} />发布公告</button>
              </form>

              <div class="group-card">
                {data.announcements.map(a => (
                  <div key={a.id} class="group-row">
                    <div class="body">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                        <strong>{a.title}</strong>
                        <span class={`pill-badge ${a.active ? 'ok' : ''}`}>{a.active ? '生效中' : '已停用'}</span>
                      </div>
                      <small>{a.summary || a.content}</small>
                    </div>
                    <button type="button" class="btn soft sm" onClick={() => toggleAnn(a)}>{a.active ? '停用' : '启用'}</button>
                    <button type="button" class="icon-circle" onClick={() => deleteAnn(a.id)} aria-label="删除"><Trash2 size={15} color="var(--danger)" /></button>
                  </div>
                ))}
                {!data.announcements.length && <div class="empty-box" style={{ padding: 20 }}>暂无公告</div>}
              </div>
            </section>

            {/* 用户反馈工单 */}
            <section class="card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <MessageSquare size={17} color="var(--accent)" />
                <strong style={{ fontSize: 16 }}>用户反馈工单</strong>
              </div>
              {data.feedback.length ? (
                <div style={{ display: 'grid', gap: 10 }}>
                  {data.feedback.map(f => (
                    <div key={f.id} style={{ padding: 14, borderRadius: 16, background: 'var(--surface-2)', border: '1px solid var(--rim)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <strong>[{f.category}] {f.id}</strong>
                        <span class={`pill-badge ${f.status === 'open' ? 'warn' : f.status === 'replied' ? 'ok' : ''}`}>
                          {f.status === 'open' ? '待处理' : f.status === 'replied' ? '已回复' : '已关闭'}
                        </span>
                      </div>
                      {f.contact && <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginBottom: 6 }}>联系方式：{f.contact}</div>}
                      {f.messages.map((m, i) => (
                        <div key={i} class={`chat-msg ${m.role === 'admin' ? 'admin' : ''}`} style={{ background: 'var(--surface-solid)' }}>
                          <strong>{m.role === 'admin' ? '管理员' : '同学'}：</strong>{m.text}
                        </div>
                      ))}
                      <div class="captcha-row" style={{ marginTop: 10 }}>
                        <input
                          class="inp"
                          placeholder="输入回复内容…"
                          value={replies[f.id] || ''}
                          onInput={e => setReplies(r => ({ ...r, [f.id]: (e.target as HTMLInputElement).value }))}
                        />
                        <button type="button" class="btn primary sm" style={{ height: 42, flexShrink: 0 }} onClick={() => replyTicket(f.id)}>
                          <Send size={13} />回复
                        </button>
                        <button type="button" class="btn soft sm" style={{ height: 42, flexShrink: 0 }} onClick={() => replyTicket(f.id, true)}>
                          关闭
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : <p style={{ color: 'var(--ink-muted)', fontSize: 13 }}>暂无用户反馈工单</p>}
            </section>
          </div>
        )}
      </main>

      <div class={`island-toast ${toast ? 'show' : ''}`} role="status">{toast}</div>
    </div>
  )
}

render(<AdminApp />, document.getElementById('app')!)
