import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { ChevronLeft, ChevronRight, RefreshCw, Search } from 'lucide-preact'
import { api } from '../api'
import { BottomSheet } from '../components/BottomSheet'
import { Segmented } from '../components/Primitives'
import { PageCaption, type HubProps } from './Hub'
import { ActivityList, ListStatus } from './Lists'
import { usePages } from './navigation'
import type { PocketActivity } from './protocol'

const weekdays = ['一', '二', '三', '四', '五', '六', '日']
function chinaToday() {
  const day = new Date(Date.now() + 8 * 3600_000)
  return [day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()]
}

export function ActivityCalendar({ nav, onError, revision }: HubProps) {
  const [[year, month, day], setDate] = useState(chinaToday)
  const [filter, setFilter] = useState<'all' | 'mine'>('all')
  const monthKey = `${year}-${String(month).padStart(2, '0')}`
  const today = chinaToday()
  const list = usePages<PocketActivity>(`${monthKey}:${filter}:${revision}`, !nav.id && !nav.paste, async page => {
    const result = await api<{ activities: PocketActivity[]; more: boolean }>('/api/pocket/calendar',
      { year, month, mine: filter === 'mine', page })
    return { items: result.activities, more: result.more }
  }, onError, (a, b) => a.startTime.localeCompare(b.startTime))
  const byDay = useMemo(() => {
    const groups = new Map<number, PocketActivity[]>()
    for (const item of list.items) {
      if (!item.startTime.startsWith(monthKey + '-')) continue
      const d = Number(item.startTime.slice(8, 10))
      if (!groups.has(d)) groups.set(d, [])
      groups.get(d)!.push(item)
    }
    return groups
  }, [list.items, monthKey])
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7
  const shift = (delta: number) => {
    const monthStart = new Date(Date.UTC(year, month - 1 + delta, 1))
    const y = monthStart.getUTCFullYear(), m = monthStart.getUTCMonth() + 1
    setDate([y, m, today[0] === y && today[1] === m ? today[2] : 1])
  }
  const events = byDay.get(day) || []
  return (
    <>
      <Segmented options={[{ label: '全部活动', value: 'all' }, { label: '我的活动', value: 'mine' }]} value={filter} onChange={setFilter} />
      <div class="pocket-cal-wrap">
        <div class="pocket-cal-head">
          <button type="button" class="icon-circle" onClick={() => shift(-1)} aria-label="上个月"><ChevronLeft size={18} /></button>
          <strong>{year} 年 {month} 月</strong>
          <button type="button" class="icon-circle" onClick={() => shift(1)} aria-label="下个月"><ChevronRight size={18} /></button>
        </div>
        <div class="pocket-cal-wk">{weekdays.map(w => <span key={w}>{w}</span>)}</div>
        <div class="pocket-cal-grid">
          {Array.from({ length: days + lead }, (_, i) => {
            const d = i - lead + 1
            if (d <= 0) return <span key={i} />
            const count = byDay.get(d)?.length || 0
            const current = today[0] === year && today[1] === month && today[2] === d
            return (
              <button key={i} type="button" class={`pocket-cal-cell ${d === day ? 'sel' : ''} ${current ? 'today' : ''}`}
                onClick={() => setDate([year, month, d])} aria-pressed={d === day} aria-label={`${month}月${d}日，${count} 场活动`}>
                {d}{count > 0 && <i />}
              </button>
            )
          })}
        </div>
        <div class="pu-between">
          <button type="button" class="btn-text" onClick={() => setDate(chinaToday())}>回到今天</button>
          <button type="button" class="btn-text" disabled={list.busy} onClick={list.refresh}><RefreshCw size={14} />刷新本月</button>
        </div>
      </div>
      <div class="pu-between pu-caption"><h2>{month} 月 {day} 日</h2><small>{events.length} 场</small></div>
      <ActivityList items={events} open={nav.openActivity} />
      {!events.length && list.items.length > 0 && !list.error && !list.busy && <div class="pocket-empty">当天暂无活动，可选择带圆点的日期</div>}
      <ListStatus page={list} empty="本月暂无活动" />
    </>
  )
}

interface Message {
  id: string; title: string; kind: string; time: string; unread: boolean; content: string; activityId: number | null
}
export function Messages({ nav, onError }: HubProps) {
  const list = usePages<Message>('messages', !nav.id && !nav.paste, async page => {
    const res = await api<{ messages: Message[]; more: boolean; partial: boolean }>('/api/pocket/messages', { page })
    return { items: res.messages, more: res.more, partial: res.partial }
  }, onError, (a, b) => b.time.localeCompare(a.time))
  return (
    <>
      <PageCaption title="系统与校园通知" refresh={list.refresh} loading={list.busy} />
      <div class="pocket-list">
        {list.items.map(m => (
          <article key={m.id} class="pocket-msg-card">
            <div class="pac-head">
              <span class={`pu-tag ${m.kind === '系统' ? '' : 'good'}`}>{m.kind}{m.unread && ' · 未读'}</span>
              <small class="pocket-msg-time">{m.time}</small>
            </div>
            <strong class="pocket-msg-title">{m.title}</strong>
            {m.content && <p class="pocket-msg-body">{m.content}</p>}
            {m.activityId && <button type="button" class="btn-text pocket-msg-link" onClick={() => nav.openActivity(m.activityId!)}>
              查看关联活动 <ChevronRight size={13} />
            </button>}
          </article>
        ))}
      </div>
      <ListStatus page={list} empty="暂无消息" />
    </>
  )
}

interface Tribe {
  id: number; name: string; college: string; activityCount: string; memberCount: string; summary: string
  joined?: boolean; category: string
}
interface TribeDetail extends Tribe {
  leader: string; joinStatus: 'member' | 'pending' | 'new'; joinStatusText: string
}
const tribeActions = {
  member: ['exit', '退出部落'], pending: ['cancel', '取消申请'], new: ['join', '申请加入'],
}
type TribeProps = HubProps & { toast: (message: string, error?: boolean) => void }
export function Tribes({ nav, onError, toast }: TribeProps) {
  const [draft, setDraft] = useState('')
  const [title, setTitle] = useState('')
  const [id, setId] = useState(0)
  const [detail, setDetail] = useState<TribeDetail | null>(null)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const current = useRef(0)
  const list = usePages<Tribe>(JSON.stringify([title]), !nav.paste, async page => {
    const res = await api<{ tribes: Tribe[]; more: boolean }>('/api/pocket/tribes', { title, page })
    return { items: res.tribes, more: res.more }
  }, onError)
  const close = () => {
    current.current++
    setId(0)
    setDetail(null)
    setConfirm(false)
  }
  useEffect(() => () => { current.current++ }, [])
  useEffect(() => { if (nav.id || nav.paste) close() }, [nav.id, nav.paste])
  const load = async (id: number, afterWrite = false) => {
    const request = ++current.current
    setId(id); setDetail(null); setError(''); setConfirm(false)
    try {
      const res = await api<{ tribe: TribeDetail }>('/api/pocket/tribe-detail', { id })
      if (request === current.current) setDetail(res.tribe)
    } catch (err) {
      if (request !== current.current || onError(err, '读取部落失败')) return
      setError(afterWrite ? '已提交，请先刷新部落状态。' : '暂无部落详情，请刷新再试。')
    }
  }
  const submit = async () => {
    if (!detail || busy || error) return
    if (!confirm) { setConfirm(true); return }
    const request = current.current
    setBusy(true)
    try {
      const event = tribeActions[detail.joinStatus][0]
      const result = await api<{ message: string }>('/api/pocket/tribe-action', { id, event })
      if (current.current !== request) return
      toast(result.message)
      void list.refresh()
      await load(id, true)
    } catch (err) {
      if (request === current.current && !onError(err, '提交失败')) {
        setConfirm(false)
        setError('请先刷新部落状态，避免重复提交。')
      }
    } finally { setBusy(false) }
  }
  return (
    <>
      <form class="search-bar" onSubmit={e => {
        e.preventDefault()
        if (draft.trim() === title) void list.refresh()
        else setTitle(draft.trim())
      }}>
        <Search size={16} />
        <input type="search" value={draft} onInput={e => setDraft(e.currentTarget.value)} aria-label="搜索部落" placeholder="搜索社团或二课部落" />
        <button type="submit" class="btn-text">搜索</button>
      </form>
      <PageCaption title={title ? '搜索结果' : '校园部落'} refresh={list.refresh} loading={list.busy} />
      <div class="pocket-list">
        {list.items.map(t => (
          <button key={t.id} type="button" class="pocket-act-item" onClick={() => void load(t.id)}>
            <div class="pac-head"><strong>{t.name}</strong>{t.joined && <span class="pu-tag good">已加入</span>}</div>
            <div class="pac-meta">
              {[t.college, t.category, t.memberCount && `${t.memberCount} 名成员`, t.activityCount && `${t.activityCount} 场活动`].filter(Boolean).join(' · ')}
              {t.summary && <span class="pac-clamp">{t.summary}</span>}
            </div>
          </button>
        ))}
      </div>
      <ListStatus page={list} empty="没有找到部落，试试其他关键词" />
      <BottomSheet open={!!id} title={detail?.name || '部落详情'} onClose={close} closeDisabled={busy}>
        {error ? <div class="pocket-empty" role="alert"><span>{error}</span>
          <button class="btn-text" onClick={() => void load(id)}>刷新部落详情</button></div>
          : detail ? (
            <div class="pu-paste">
              <div class="pu-tags">
                <span class="pu-tag good">{detail.joinStatusText}</span>
                {detail.category && <span class="pu-tag">{detail.category}</span>}
                {detail.memberCount && <span class="pu-tag">{detail.memberCount} 名成员</span>}
              </div>
              <small>{[detail.college, detail.leader && '负责人 ' + detail.leader].filter(Boolean).join(' · ')}</small>
              <p>{detail.summary || '暂无部落简介'}</p>
              <button type="button" class={`btn full ${detail.joinStatus === 'new' ? 'primary' : 'danger'}`} disabled={busy} onClick={submit}>
                {confirm ? '确认' : ''}{tribeActions[detail.joinStatus][1]}
              </button>
              {confirm ? <button type="button" class="btn soft full" disabled={busy} onClick={() => setConfirm(false)}>再想想</button>
                : <button type="button" class="btn-text" onClick={() => void load(id)}>刷新部落详情</button>}
            </div>
          ) : <div class="pu-loading">正在读取部落…</div>}
      </BottomSheet>
    </>
  )
}
