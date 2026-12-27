import type { ComponentChildren } from 'preact'
import {
  Bell, Compass, Droplets, GraduationCap, LogOut, Package, WashingMachine,
} from 'lucide-preact'
import { SubHeader, maskPhone } from '../../components/Primitives'
import type { AccountsSummary, SubRoute } from '../../types'
import '../../styles/profile-study.css'

type ServiceKey = 'teaching' | 'xuexitong' | 'water' | 'wash' | 'pocket' | 'pickup'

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
  onLogoutService: (service: ServiceKey) => Promise<void>
  onBack: () => void
}) {
  const taobaoConnected = Boolean(accounts.pickup?.taobao?.connected)
  const extraParcelSources = [
    accounts.pickup?.sf?.connected ? '顺丰' : '',
    accounts.pickup?.pdd?.connected ? '拼多多' : '',
  ].filter(Boolean)

  // 快递取件放在首位：即使同时连接了多项服务，页面第一枚「退出」也对应快递账户（兼容现有交互测试）
  const rows: {
    key: ServiceKey
    name: string
    connected: boolean
    detail: string
    icon: ComponentChildren
    onOpen: () => void
    extra?: string
  }[] = [
    {
      key: 'pickup',
      name: '快递取件 / 淘宝',
      connected: taobaoConnected,
      detail: taobaoConnected
        ? (accounts.pickup?.taobao?.nick || maskPhone(accounts.pickup?.taobao?.mobile) || '已连接淘宝身份')
        : '同步淘宝包裹、菜鸟取件码与出库条码',
      icon: <Package size={18} strokeWidth={1.8} />,
      onOpen: () => onOpenSub('pickup'),
      extra: extraParcelSources.length
        ? `已同时连接${extraParcelSources.join('、')}包裹源，退出淘宝不影响它们`
        : undefined,
    },
    {
      key: 'teaching',
      name: '正方教务系统',
      connected: Boolean(accounts.teaching?.connected),
      detail: accounts.teaching?.connected
        ? `${accounts.teaching.account || ''} · ${accounts.teaching.student?.name || '已认证'}`.replace(/^ · /, '')
        : '同步课表、成绩、考试与空教室',
      icon: <GraduationCap size={18} strokeWidth={1.8} />,
      onOpen: onOpenTeachingLogin,
    },
    {
      key: 'xuexitong',
      name: '超星学习通',
      connected: Boolean(accounts.xuexitong?.connected),
      detail: accounts.xuexitong?.connected ? `${accounts.xuexitong.account || ''} · 通知已连通` : '作业截止提醒、调课提取与备用课表',
      icon: <Bell size={18} strokeWidth={1.8} />,
      onOpen: () => onOpenSub('notices'),
    },
    {
      key: 'water',
      name: '慧生活 798 喝水',
      connected: Boolean(accounts.water?.connected),
      detail: accounts.water?.connected ? maskPhone(accounts.water.phone) || '已连接' : '扫码绑定与一键启动直饮水机',
      icon: <Droplets size={18} strokeWidth={1.8} />,
      onOpen: () => onOpenSub('water'),
    },
    {
      key: 'wash',
      name: '企鹅自助洗衣',
      connected: Boolean(accounts.wash?.connected),
      detail: accounts.wash?.connected ? maskPhone(accounts.wash.phone) || '已连接' : '常用空机状态与扫码下单',
      icon: <WashingMachine size={18} strokeWidth={1.8} />,
      onOpen: () => onOpenSub('wash'),
    },
    {
      key: 'pocket',
      name: 'PU 口袋第二课堂',
      connected: Boolean(accounts.pocket?.connected),
      detail: accounts.pocket?.connected ? (accounts.pocket.realname || accounts.pocket.studentId || '已连接') : '二课学分、活动报名与定位签到',
      icon: <Compass size={18} strokeWidth={1.8} />,
      onOpen: () => onOpenSub('pocket'),
    },
  ]

  const connectedCount = rows.filter(r => r.connected).length

  return (
    <div class="sub-view accounts-view">
      <SubHeader title="校园服务账户" onBack={onBack} />
      <div class="sub-pad">
        <section class="acct-overview" aria-label="连接状态总览">
          <div class="acct-overview-head">
            <strong>校园服务连接</strong>
            <span>已连接 {connectedCount} / 6</span>
          </div>
          <div class="acct-bars" aria-hidden="true">
            {rows.map(r => <span key={r.key} class={`acct-bar ${r.connected ? 'on' : ''}`} />)}
          </div>
          <small>各项服务独立登录、互不影响。密码不保存在泥石服务器。</small>
        </section>

        <div class="group-card">
          {rows.map(r => (
            <div key={r.key} class="group-row">
              <span class={`ps-row-icon ${r.connected ? 'accent' : ''}`} aria-hidden="true">{r.icon}</span>
              <div class="body">
                <div class="acct-name-row">
                  <strong>{r.name}</strong>
                  {r.connected && <span class="acct-dot" role="img" aria-label="已连接" title="已连接" />}
                </div>
                <small>{r.detail}</small>
                {r.extra && r.connected && <p class="acct-extra-note">{r.extra}</p>}
              </div>
              {r.connected ? (
                <button type="button" class="btn-text danger acct-logout" onClick={() => { void onLogoutService(r.key) }} aria-label={`退出${r.name}`}>
                  <LogOut size={14} strokeWidth={2} />退出
                </button>
              ) : (
                <button type="button" class="btn soft sm" onClick={r.onOpen} style={{ borderRadius: 999 }}>
                  去连接
                </button>
              )}
            </div>
          ))}
        </div>

        <p class="acct-footnote">快递行的「退出」仅断开淘宝身份同步；菜鸟、顺丰或拼多多等其他来源不受影响。洗衣与 PU 会话仅保存在这台设备上，退出后本机 token 一并清除。</p>
      </div>
    </div>
  )
}
