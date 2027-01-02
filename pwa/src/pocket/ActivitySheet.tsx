import { useEffect, useRef, useState } from 'preact/hooks'
import { Bell, ChevronLeft, Clock3, Flag, ListChecks, Loader2, RefreshCw, Share2, Star, Users } from 'lucide-preact'
import { api } from '../api'
import { BottomSheet } from '../components/BottomSheet'
import { ActivityForm, ActivityNotices, ActivityPeople, ActivityRecord } from './ActivityPanels'
import { ShareActivity } from './LinkControls'
import { shortRange } from './Lists'
import { type OnError, type Panel, type PocketNavigation, panelNames } from './navigation'
import { activityAction, activityClock, type PocketDetail } from './protocol'

function Facts({ title, rows }: { title: string; rows: string[][] }) {
  const visible = rows.filter(([, value]) => value)
  if (!visible.length) return null
  return (
    <section class="pu-block">
      <h3>{title}</h3>
      <dl class="pu-facts">
        {visible.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
      </dl>
    </section>
  )
}

type SheetProps = {
  id: number; nav: PocketNavigation; onError: OnError; onChanged: () => void
  toast: (message: string, error?: boolean) => void
}
type OverviewProps = {
  d: PocketDetail; busy: boolean; open: (panel: Panel) => void
  submit: (event: string) => void; refresh: () => void
}

function Overview({ d, busy, open, submit, refresh }: OverviewProps) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const timer = window.setInterval(tick, 1000)
    document.addEventListener('visibilitychange', tick)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
  }, [])
  const action = activityAction(d, now)
  const clock = activityClock(d, now)
  const sign = d.actionEvent === 'signOut' || (d.signedIn && !d.signedOut) ? 'signOut' : 'signIn'
  const canSign = ['signIn', 'signOut'].includes(d.actionEvent)
    ? d.actionEnabled : d.joined && !d.signedOut && d.signTypeName !== '扫码签到'
  const primary = () => {
    if (action.event === 'join') submit('join')
    else if (action.enabled && Object.hasOwn(panelNames, action.event)) open(action.event as Panel)
  }
  const facts = [
    ['活动时间', shortRange(d.startTime, d.endTime)], ['报名时间', shortRange(d.joinStartTime, d.joinEndTime)],
    ['活动时长', d.duration], ['活动地点', d.address], ['报名范围', d.joinScope],
  ]
  const capacity = +d.allowUserCount > 0 ? `${d.joinUserCount || '0'}/${d.allowUserCount}` : d.joinUserCount || '—'
  return (
    <div class="pocket-detail-sheet">
      <div class="pu-tags">
        {[d.statusName, d.levelName, d.categoryName, d.needAudit ? '需审核' : ''].filter(Boolean).map((tag, i) => (
          <span key={i} class={`pu-tag ${i === 0 ? 'good' : ''}`}>{tag}</span>
        ))}
        <button type="button" class="btn-text pu-share" onClick={() => open('share')}><Share2 size={15} />分享</button>
      </div>
      {clock && <div class="pu-clock"><Clock3 size={17} /><span>{clock.label}</span><b>{clock.value}</b></div>}
      <div class="pu-metrics">
        <div><small>实践学时</small><strong>{d.credit || '—'}</strong></div>
        <div><small>报名人数</small><strong>{capacity}</strong></div>
        <div><small>PU 银豆</small><strong>{d.puAmount || '0'}</strong></div>
      </div>
      <div class="pu-dock detail">
        <button type="button" onClick={() => open('notices')}><Bell />活动公告</button>
        <button type="button" onClick={() => open(sign)} disabled={!canSign} title={canSign ? undefined : '请按活动要求完成报名与签到'}>
          <Flag />{sign === 'signOut' ? '现场签退' : '现场签到'}
        </button>
        <button type="button" onClick={() => open('record')}><ListChecks />签到记录</button>
        <button type="button" onClick={() => open('members')}><Users />全部成员</button>
      </div>
      <Facts title="时间与地点" rows={facts} />
      <Facts title="签到与规则" rows={[
        ['签到方式', d.signTypeName], ['签到开始', d.signStartTime],
        ['签到地点', d.signInAddress + (d.signRadius ? `（${d.signRadius} 米内）` : '')],
        ['签退开始', d.signOutStartTime], ['签退地点', d.signOutAddress],
        ['签退要求', d.signOutRule], ['取消规则', d.ruleName],
        ['现场人数', d.signInUserCount || d.signOutUserCount ? `签到 ${d.signInUserCount || 0} · 签退 ${d.signOutUserCount || 0}` : ''],
      ]} />
      {(d.newsTitle || d.newsContent) && (
        <article class="pu-block">
          <div class="pu-between"><h3>最新公告</h3><button type="button" class="btn-text" onClick={() => open('notices')}>查看全部</button></div>
          <strong>{d.newsTitle}</strong>
          <p>{d.newsContent}</p>
        </article>
      )}
      {(d.content || !!d.images.length) && (
        <section class="pu-block">
          <h3>活动简介</h3>
          {d.content && <p>{d.content}</p>}
          {d.images.map((src, i) => <img key={src} src={src} alt={`活动配图 ${i + 1}`} loading="lazy" referrerPolicy="no-referrer" onError={e => { e.currentTarget.hidden = true }} />)}
        </section>
      )}
      <Facts title="主办信息" rows={[
        ['主办方', d.creatorName], ['联系人', d.contact], ['活动评分', d.averageStar ? d.averageStar + ' 星' : ''],
      ]} />
      <div class="pu-between pu-detail-tools">
        <button type="button" class="btn-text" disabled={busy} onClick={refresh}><RefreshCw size={14} />刷新详情</button>
        {action.event !== 'evaluate' && <button type="button" class="btn-text" disabled={busy} onClick={() => open('evaluate')}>评价</button>}
      </div>
      <div class="pu-actionbar">
        <button type="button" class="btn soft" disabled={busy || !d.collectEnabled} aria-pressed={d.collected}
          onClick={() => submit(d.collected ? 'cancelCollect' : 'collect')}>
          <Star size={16} fill={d.collected ? 'currentColor' : 'none'} />{d.collected ? '取消收藏' : '收藏活动'}
        </button>
        <button type="button" class="btn primary" disabled={busy || !action.enabled} onClick={primary}>
          {busy && <Loader2 class="spin" size={15} />}{action.label}
        </button>
      </div>
    </div>
  )
}

export function ActivitySheet({ id, nav, onError, onChanged, toast }: SheetProps) {
  const [detail, setDetail] = useState<PocketDetail | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const current = useRef(0)
  const sending = useRef(false)
  const panel = nav.panel
  const latestPanel = useRef(panel)
  latestPanel.current = panel

  const load = async (afterWrite = false) => {
    const request = ++current.current
    setError('')
    setBusy(true)
    try {
      const result = await api<{ detail: PocketDetail }>('/api/pocket/activity', { id, summaryOnly: true })
      if (request === current.current) setDetail(result.detail)
    } catch (err) {
      if (request !== current.current || onError(err, '读取活动详情失败')) return
      setError(afterWrite ? '已提交，状态尚未刷新。请刷新核对，避免重复操作。' :
        err instanceof Error ? err.message : '读取活动详情失败')
    } finally {
      if (request === current.current) setBusy(false)
    }
  }
  useEffect(() => {
    void load()
    return () => { current.current++ }
  }, [id])

  const submit = async (event: string, input = '', star = 5) => {
    if (busy || sending.current || !detail || error) return
    const action = activityAction(detail, Date.now())
    if (['join', 'cancel', 'cancelApply'].includes(event) && (!action.enabled || action.event !== event)) {
      toast('活动状态已变，请先刷新详情', true)
      return
    }
    const request = current.current
    sending.current = true
    setBusy(true)
    try {
      const result = await api<{ message: string }>('/api/pocket/action', { id, event, input, star })
      if (request !== current.current) return
      toast(result.message || '操作成功')
      if (panel !== 'overview' && latestPanel.current === panel) nav.back()
      onChanged()
      await load(true)
    } catch (err) {
      if (request === current.current && !onError(err, '操作失败') && /连接|暂时不可用|网络|JSON/.test(String(err))) {
        setError('提交结果未确认，请先刷新核对状态，避免重复操作。')
      }
    } finally {
      sending.current = false
      if (request === current.current) setBusy(false)
    }
  }
  const overview = panel === 'overview'
  return (
    <BottomSheet open title={overview ? detail?.name || '活动详情' : panelNames[panel]} onClose={nav.back} closeDisabled={sending.current}>
      {!overview && <button type="button" class="btn-text pu-return" onClick={nav.back} disabled={busy}><ChevronLeft size={16} />返回活动详情</button>}
      {error ? (
        <div class="pocket-empty" role="alert">
          <strong>暂时无法显示活动</strong><span>{error}</span>
          <button type="button" class="btn soft" onClick={() => void load()}><RefreshCw size={14} />刷新详情</button>
        </div>
      ) : !detail ? <div class="pu-loading" role="status"><Loader2 size={17} class="spin" />正在打开活动…</div>
        : overview ? <Overview d={detail} busy={busy} submit={submit} refresh={() => void load()} open={nav.openPanel} />
        : (
          <div class="pu-subpanel">
            {panel !== 'share' && <p class="pu-panel-title">{detail.name}</p>}
            {panel === 'share' ? <ShareActivity id={id} name={detail.name} />
              : panel === 'notices' ? <ActivityNotices id={id} onError={onError} />
              : panel === 'members' ? <ActivityPeople id={id} onError={onError} />
              : panel === 'record' ? <ActivityRecord id={id} onError={onError} />
              : <ActivityForm key={panel} detail={detail} panel={panel} busy={busy} submit={submit} back={nav.back} />}
          </div>
        )}
    </BottomSheet>
  )
}
