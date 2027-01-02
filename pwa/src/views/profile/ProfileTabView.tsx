import { useState } from 'preact/hooks'
import {
  Calendar, ChevronRight, Download, KeyRound, MessageSquare, Smartphone, Trash2, Upload,
} from 'lucide-preact'
import { dateKey, weekOf } from '../../../calendar.js'
import { useMinute } from '../../useMinute'
import { BrandLogo } from '../../components/BrandLogo'
import { BottomSheet } from '../../components/BottomSheet'
import { InterfaceSwitch } from '../../components/InterfaceSwitch'
import { palettesFor, type InterfaceId, type PaletteId, type ThemeMode } from '../../theme'
import type { AccountsSummary, AppState, SubRoute } from '../../types'
import '../../styles/profile-study.css'

export function ProfileTabView({
  state,
  accounts,
  palette,
  mode,
  ui = 'strata',
  onChangeInterface,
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
  ui?: InterfaceId
  onChangeInterface?: (ui: InterfaceId) => void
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
  const [confirmClear, setConfirmClear] = useState(false)
  const student = accounts.teaching?.student
  const teachingConnected = Boolean(accounts.teaching?.connected)
  const displayName = student?.name
    || state.studentName
    || (teachingConnected ? accounts.teaching?.account || '泥石同学' : state.demo ? '演示模式' : '未登录教务')
  const avatarText = (student?.name || state.studentName || '').slice(0, 1)
  const pickupAny = Boolean(accounts.pickup?.taobao?.connected || accounts.pickup?.sf?.connected || accounts.pickup?.pdd?.connected)
  const connectedCount = [
    teachingConnected,
    Boolean(accounts.xuexitong?.connected),
    Boolean(accounts.water?.connected),
    Boolean(accounts.wash?.connected),
    Boolean(accounts.pocket?.connected),
    pickupAny,
  ].filter(Boolean).length
  const palettes = palettesFor(ui)
  const palName = (palettes.find(p => p.id === palette) || palettes[0]).name
  const subTitle = teachingConnected
    ? [accounts.teaching?.account, student?.major || student?.className || '郑州师范学院'].filter(Boolean).join(' · ')
    : '登录教务，同步个人课表与成绩'
  const now = useMinute()
  const rawWeek = weekOf(state.termStart, dateKey(now))
  const weekText = rawWeek < 1 ? '未开学' : rawWeek > state.weekCount ? '已结课' : `第 ${rawWeek} 周`

  const strata = ui === 'strata'
  const serviceAccount = (
    <button type="button" class="group-row" onClick={() => onOpenSub('accounts')}>
      <span class="ps-row-icon accent"><KeyRound size={18} strokeWidth={1.8} /></span>
      <div class="body"><strong>服务账户</strong><small>管理教务、学习通和校园生活账号</small></div>
      <span class="row-val accent">{connectedCount}/6</span>
      <ChevronRight size={15} color="var(--ink-muted)" />
    </button>
  )
  const modes = (
    <div class="mode-pills ps-mode-pills" role="group" aria-label="显示模式">
      {([['light', '浅色'], ['dark', '深色'], ['system', '自动']] as const).map(([m, label]) => (
        <button key={m} type="button" class={mode === m ? 'on' : ''} aria-pressed={mode === m} onClick={() => onChangeMode(m)}>
          {label}
        </button>
      ))}
    </div>
  )

  return (
    <div class="tab-view profile-view profile-study-view">
      <header class="page-native-head">
        <h1 class="page-native-title">我的</h1>
      </header>

      <div class="page-native-body">
        <section class="profile-id-card" aria-label="个人信息">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, width: '100%' }}>
            {avatarText
              ? <div class="ps-avatar ready" aria-hidden="true">{avatarText}</div>
              : <div class="ps-avatar"><BrandLogo label="泥石" /></div>}
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong style={{ display: 'block', fontSize: 18, fontWeight: 600, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayName}</strong>
              <small style={{ display: 'block', fontSize: 12.5, color: 'var(--ink-mid)', marginTop: 3 }}>{subTitle}</small>
            </div>
            {teachingConnected && !strata && (
              <button type="button" class="btn soft sm" style={{ flex: 'none', whiteSpace: 'nowrap' }} onClick={() => onOpenSub('accounts')}>账户</button>
            )}
            {!teachingConnected && (
              <button type="button" class="btn primary sm" style={{ flex: 'none', whiteSpace: 'nowrap' }} onClick={onOpenTeachingLogin}>登录教务</button>
            )}
          </div>
          {strata ? (
            <div class="ps-id-stats">
              <span><strong>{weekText}</strong>共 {state.weekCount} 周</span>
              <span><strong>周{'日一二三四五六'[now.getDay()]}</strong>{now.getMonth() + 1} 月 {now.getDate()} 日</span>
            </div>
          ) : (
            <div class="ps-id-stats">
              <span><strong>{connectedCount}/6</strong>服务已连</span>
              <span><strong>{weekText}</strong>学期进度</span>
              <span><strong>{palName}</strong>当前主题</span>
            </div>
          )}
        </section>

        {strata ? (
          <div class="st-profile-shortcuts">
            <div class="group-card">{serviceAccount}</div>
            <section class="group-card" aria-label="主题外观">
              <button type="button" class="group-row st-appearance-link" onClick={() => onOpenSub('appearance')}>
                <span class="st-swatch" aria-hidden="true"><i /><i /><i /></span>
                <span class="body">
                  <strong>岩彩 · {palName}</strong>
                  <small>切换界面与配色<span class="sr-only">，主题详情</span></small>
                </span>
                <ChevronRight size={15} color="var(--ink-muted)" />
              </button>
              <div class="st-profile-mode"><strong>显示模式</strong>{modes}</div>
            </section>
          </div>
        ) : (
          <section class="palette-atelier" aria-label="主题外观">
            <InterfaceSwitch value={ui} onChange={onChangeInterface} />
            <div class="palette-atelier-head">
              <span>主题外观<em>{palName}</em></span>
              {modes}
            </div>
            <div class="palette-strip">
              {palettes.map(p => {
                const on = p.id === palette
                return (
                  <button key={p.id} type="button" class={`palette-chip ${on ? 'on' : ''}`} style={{ '--swatch': p.swatch }} aria-pressed={on} onClick={() => onChangePalette(p.id)}>
                    <i
                      class="ps-mini-swatch"
                      style={{
                        background: p.light['--recess'],
                        boxShadow: 'inset 0 0 0 1px var(--hairline)',
                      }}
                    >
                      <span class="ps-mini-card" style={{ background: p.light['--card-elev'] }} />
                      <span class="ps-mini-pill" style={{ background: p.swatch }} />
                      <span class="ps-mini-dot" style={{ background: p.dark['--recess'] }} />
                    </i>
                    <span>{p.name}</span>
                  </button>
                )
              })}
            </div>
            <div class="ps-atelier-foot">
              <span class="ps-atelier-hint">点色板立即换肤</span>
              <button type="button" class="btn-text" onClick={() => onOpenSub('appearance')}>
                主题详情<ChevronRight size={14} />
              </button>
            </div>
          </section>
        )}

        <div class="profile-sections">
          <section class="profile-section">
            <div class="group-label">课程与备份</div>
            <div class="group-card">
              <button type="button" class="group-row" onClick={onOpenTerm}>
                <span class="ps-row-icon accent"><Calendar size={18} strokeWidth={1.8} /></span>
                <div class="body"><strong>学期与作息</strong><small>开学 {state.termStart} · 共 {state.weekCount} 周 · 13 节作息</small></div>
                <ChevronRight size={15} color="var(--ink-muted)" />
              </button>
              <button type="button" class="group-row" onClick={onOpenImport}>
                <span class="ps-row-icon"><Upload size={18} strokeWidth={1.8} /></span>
                <div class="body"><strong>导入课表、成绩或备份</strong><small>支持正方教务和泥石的 JSON 文件</small></div>
                <ChevronRight size={15} color="var(--ink-muted)" />
              </button>
              <button type="button" class="group-row" onClick={onExportBackup}>
                <span class="ps-row-icon"><Download size={18} strokeWidth={1.8} /></span>
                <div class="body"><strong>导出本地备份</strong><small>含课表、笔记、成绩和本机保存的取件码</small></div>
                <ChevronRight size={15} color="var(--ink-muted)" />
              </button>
            </div>
          </section>

          <section class="profile-section">
            <div class="group-label">{strata ? '应用安装' : '校园服务与安装'}</div>
            <div class="group-card">
              {!strata && serviceAccount}
              <button type="button" class="group-row" onClick={onOpenInstall}>
                <span class="ps-row-icon"><Smartphone size={18} strokeWidth={1.8} /></span>
                <div class="body"><strong>安装到主屏幕</strong><small>全屏打开，离线也能查看课表</small></div>
                <ChevronRight size={15} color="var(--ink-muted)" />
              </button>
            </div>
          </section>

          <section class="profile-section span-2">
            <div class="group-label">支持</div>
            <div class="group-card">
              <button type="button" class="group-row" onClick={() => onOpenSub('feedback')}>
                <span class="ps-row-icon"><MessageSquare size={18} strokeWidth={1.8} /></span>
                <div class="body"><strong>问题反馈</strong><small>报告问题、提出建议和查看回复</small></div>
                {repliedCount > 0 && <span class="pill-badge ok">{repliedCount} 条新回复</span>}
                <ChevronRight size={15} color="var(--ink-muted)" />
              </button>
            </div>
          </section>
        </div>

        <section class="profile-danger" aria-label="数据管理">
          <div class="group-card">
            <button type="button" class="group-row" onClick={() => setConfirmClear(true)}>
              <span class="ps-row-icon danger"><Trash2 size={18} strokeWidth={1.8} /></span>
              <div class="body"><strong>清空本地所有数据</strong><small>清除本机课表、成绩与缓存设置，无法撤销</small></div>
            </button>
          </div>
        </section>

        <footer class="profile-foot-block">
          <p class="profile-foot">泥石 · 非官方校园应用</p>
          <div class="ps-footer-links">
            <a class="ps-footer-link" href="./admin">运营总览后台</a>
            <button type="button" class="ps-footer-link" style={{ background: 'transparent', border: 0, cursor: 'pointer' }} onClick={() => onOpenSub('accounts')}>
              账户与隐私
            </button>
          </div>
        </footer>
      </div>

      <BottomSheet open={confirmClear} title="清空本地所有数据？" onClose={() => setConfirmClear(false)}>
        <div class="ps-clear-body">
          <p>此操作只会重置这台设备上的泥石本地数据，不会退出或注销你的任何校园账号。</p>
          <ul class="ps-clear-list">
            <li>· 本地课表、作息设置与课程笔记</li>
            <li>· 手动录入的成绩、考试安排与缓存通知</li>
            <li>· 本机保存的取件码与个性化设置</li>
          </ul>
          <div class="ps-clear-actions">
            <button type="button" class="btn soft full" onClick={() => setConfirmClear(false)}>取消</button>
            <button
              type="button"
              class="btn danger full"
              onClick={() => {
                setConfirmClear(false)
                onClearAll()
              }}
            >
              确认清空
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  )
}
