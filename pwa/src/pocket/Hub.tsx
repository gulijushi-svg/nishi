import { useEffect, useState } from 'preact/hooks'
import {
  Bell, CalendarDays, ChevronRight, ClipboardList, ExternalLink, GraduationCap, Link2, LogOut, RefreshCw,
  ScanLine, Search, Star, Users, X,
} from 'lucide-preact'
import { api } from '../api'
import { Segmented } from '../components/Primitives'
import { LinkEntry, looksLikeShare, parseShare } from './LinkControls'
import { ActivityList, ListStatus } from './Lists'
import { type OnError, type PocketNavigation, screenNames, usePages } from './navigation'
import type { PocketActivity } from './protocol'

const services = [
  ['活动案例', 'https://mobile.pocketuni.net/activity/#/event'],
  ['青年资讯', 'https://mobile.pocketuni.net/general/#/news/list'],
  ['问卷调查', 'https://mobile.pocketuni.net/applyNew/#/questionnaire'],
]
const myTabs = ['未开始', '进行中', '已结束', '已完结']
const routes = [
  { to: 'tribes', Icon: Users, title: '二课部落' },
  { to: 'calendar', Icon: CalendarDays, title: '活动日历' },
  { to: 'scan', Icon: ScanLine, title: '扫码签到' },
  { to: 'my', Icon: ClipboardList, title: '我的活动' },
  { to: 'messages', Icon: Bell, title: '消息' },
] as const
export type HubProps = {
  nav: PocketNavigation; onError: OnError; revision: number
}
interface Overview {
  activities: PocketActivity[]; more: boolean; total?: number
  stats: { credit: string; integrity: string; beans: string; signInTodo: number; signOutTodo: number; evaluateTodo: number }
}

export function PageCaption({ title, loading, refresh }: { title: string; loading: boolean; refresh: () => void }) {
  return (
    <div class="pu-between pu-caption">
      <h2>{title}</h2>
      <button type="button" class="btn-text" disabled={loading} onClick={refresh}>
        <RefreshCw size={14} class={loading ? 'spin' : ''} />刷新
      </button>
    </div>
  )
}

export function Activities({ nav, onError, revision, scan }: HubProps & { scan: () => void }) {
  const [query, setQuery] = useState('')
  const [title, setTitle] = useState('')
  const [tab, setTab] = useState(myTabs[0])
  const { screen } = nav
  const feed = screen === 'feed'
  const kind = feed ? '校园活动' : screen === 'my' ? tab : screenNames[screen]
  const list = usePages<PocketActivity>(JSON.stringify([kind, title, revision]), !nav.id && !nav.paste, async page => {
    const result = await api<Overview>('/api/pocket/overview', { kind, title, page, listOnly: true })
    return { items: result.activities, more: result.more, total: result.total }
  }, onError)
  const search = (value: string) => {
    const id = parseShare(value)
    if (id || looksLikeShare(value)) {
      setQuery('')
      if (id) nav.openActivity(id)
      else nav.openPaste()
      return
    }
    if (value.trim() === title) void list.refresh()
    else setTitle(value.trim())
  }
  return (
    <>
      {feed && (
        <>
          <LinkEntry nav={nav} pending={false} />
          <div class="pu-dock">
            {routes.map(({ to, Icon, title }) => (
              <button key={to} type="button" onClick={() => to === 'scan' ? scan() : nav.openScreen(to)}>
                <Icon />{title}
              </button>
            ))}
          </div>
          <div class="pu-services">
            <button type="button" onClick={() => nav.openScreen('credits')}>学分认定</button>
            {services.map(([name, href]) => (
              <a key={name} href={href} target="_blank" rel="noopener noreferrer">{name}<ExternalLink size={11} /></a>
            ))}
          </div>
          <form class="search-bar" onSubmit={e => { e.preventDefault(); search(query) }}>
            <Search size={16} />
            <input type="search" aria-label="搜索活动或粘贴链接" placeholder="搜索活动，或粘贴微信链接" autoComplete="off"
              value={query} onInput={e => setQuery(e.currentTarget.value)}
              onPaste={e => {
                const raw = e.clipboardData?.getData('text/plain')
                if (raw && looksLikeShare(raw)) { e.preventDefault(); search(raw) }
              }}
            />
            {(query || title) && <button class="icon-circle" type="button" aria-label="清空搜索" onClick={() => { setQuery(''); setTitle('') }}><X size={15} /></button>}
            <button type="submit" class="btn-text">搜索</button>
          </form>
        </>
      )}
      {screen === 'my' && <Segmented options={myTabs.map(value => ({ label: value, value }))} value={tab} onChange={setTab} />}
      <PageCaption title={title ? '搜索结果' : kind} loading={list.busy} refresh={list.refresh} />
      <ActivityList items={list.items} open={nav.openActivity} />
      <ListStatus page={list} empty={title ? '没有找到匹配的活动，试试其他关键词' : feed ? '暂无校园活动' : `「${kind}」暂无活动`} />
    </>
  )
}

type MineProps = HubProps & { name: string; scan: () => void; logout: () => void }
export function Mine({ nav, onError, name, scan, logout, revision }: MineProps) {
  const [stats, setStats] = useState<Overview['stats'] | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let alive = true
    setBusy(true)
    api<Overview>('/api/pocket/overview', { statsOnly: true }).then(r => {
      if (alive) setStats(r.stats)
    }).catch(err => { if (alive) onError(err, '读取个人数据失败') })
      .finally(() => { if (alive) setBusy(false) })
    return () => { alive = false }
  }, [refresh, revision])
  const todos = [
    ['signIn', stats?.signInTodo], ['signOut', stats?.signOutTodo], ['evaluate', stats?.evaluateTodo],
  ] as const
  const menu = [
    routes[3], { to: 'favorites', Icon: Star, title: '我的收藏' } as const,
    { to: 'credits', Icon: GraduationCap, title: '学分认定' } as const,
    routes[1], routes[2], routes[0], { ...routes[4], title: '消息通知' },
  ]
  return (
    <>
      <section class="pocket-summary-card">
        <div class="pu-member">
          <span aria-hidden="true">{name.slice(0, 1)}</span>
          <div><strong>{name}</strong><small>郑州师范学院</small></div>
          <button type="button" class="icon-circle" aria-label="刷新个人数据" disabled={busy} onClick={() => setRefresh(v => v + 1)}>
            <RefreshCw size={17} class={busy ? 'spin' : ''} />
          </button>
        </div>
        <div class="pu-metrics">
          <div><small>实践学时</small><strong>{stats?.credit || '—'}</strong></div>
          <div><small>诚信度</small><strong>{stats?.integrity || '—'}</strong></div>
          <div><small>PU 银豆</small><strong>{stats?.beans || '—'}</strong></div>
        </div>
        <div class="pocket-todo-chips">
          {todos.map(([key, count]) => (
            <button key={key} type="button" class={count ? 'hot' : ''} onClick={() => nav.openScreen(key)}>
              {screenNames[key]}<em>{count ?? '—'}</em>
            </button>
          ))}
        </div>
      </section>
      <div class="pocket-list pu-menu">
        {menu.map(({ to, Icon, title }) => (
          <button key={to} type="button" onClick={() => to === 'scan' ? scan() : nav.openScreen(to)}>
            <Icon size={19} /><span>{title}</span><ChevronRight size={16} />
          </button>
        ))}
        <button type="button" onClick={nav.openPaste}><Link2 size={19} /><span>通过链接打开活动</span><ChevronRight size={16} /></button>
      </div>
      <p class="pu-note">微信里可直接打开泥石活动链接。收到 PU 原站链接时，复制后回到「第二课堂」点「粘贴打开」。系统分享菜单中有「泥石」时也可以直接选择。</p>
      <button type="button" class="btn soft full" onClick={logout}><LogOut size={16} />退出 PU 口袋</button>
    </>
  )
}
