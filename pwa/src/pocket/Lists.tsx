import { CalendarDays, ChevronRight, Loader2, MapPin, RefreshCw } from 'lucide-preact'
import type { PocketActivity } from './protocol'

interface PageStatus {
  items: unknown[]; more?: boolean; partial?: boolean; error: string; busy: boolean
  moreItems: () => void; refresh: () => void
}

export function ListStatus({ page, empty }: { page: PageStatus; empty: string }) {
  if (page.busy) return <div class="pu-loading" role="status"><Loader2 class="spin" size={17} />正在加载…</div>
  if (page.error) return (
    <div class="pocket-empty" role="alert">
      <span>{page.error}</span>
      <button type="button" class="btn-text" onClick={page.moreItems}><RefreshCw size={14} />重新加载</button>
    </div>
  )
  return (
    <>
      {page.partial && <p class="pu-note">部分消息暂时无法读取，稍后可刷新。</p>}
      {!page.items.length ? <div class="pocket-empty"><CalendarDays size={24} />{empty}</div>
        : page.more && <button type="button" class="btn-text pu-more" onClick={page.moreItems}>加载更多</button>}
    </>
  )
}

export function shortRange(start: string, end: string) {
  const brief = (s: string) => s.replace('T', ' ').replace(/(\d\d:\d\d):00$/, '$1')
  const a = brief(start), b = brief(end)
  if (!a || !b) return a || b
  if (a.slice(0, 10) === b.slice(0, 10)) return a + ' – ' + b.slice(11)
  const unit = (value: string) => value.replace(/-/g, '\u2011').replace(' ', '\u00a0')
  return unit(a) + ' – ' + unit(b)
}

export function ActivityList({ items, open }: { items: PocketActivity[]; open: (id: number) => void }) {
  if (!items.length) return null
  return (
    <div class="pocket-list">
      {items.map(a => {
        const time = shortRange(a.startTime, a.endTime)
        const count = +a.allowUserCount > 0 ? `已报 ${a.joinUserCount || 0}/${a.allowUserCount}`
          : a.joinUserCount ? `${a.joinUserCount} 人报名` : ''
        return (
          <button key={a.id} type="button" class="pocket-act-item" onClick={() => open(a.id)}>
            <div class="pac-head"><strong>{a.name}</strong><ChevronRight size={16} /></div>
            <div class="pac-meta">
              {time && <span><CalendarDays size={14} />{time}</span>}
              {a.address && <span><MapPin size={14} />{a.address}</span>}
            </div>
            <div class="pu-tags">
              {a.statusName && <span class="pu-tag">{a.statusName}</span>}
              {a.credit && +a.credit !== 0 && <span class="pu-tag good">{a.credit} 学时</span>}
              {+a.puAmount > 0 && <span class="pu-tag ochre">{a.puAmount} 银豆</span>}
              {count && <small>{count}</small>}
            </div>
          </button>
        )
      })}
    </div>
  )
}
