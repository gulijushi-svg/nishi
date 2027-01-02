import { useEffect, useRef, useState } from 'preact/hooks'
import { Check, LocateFixed, Star } from 'lucide-preact'
import { api } from '../api'
import { ListStatus } from './Lists'
import { usePages, type Batch, type OnError, type Panel } from './navigation'
import type { PocketDetail, PocketMember, PocketNotice, PocketRecord } from './protocol'

type ReadProps = { id: number; onError: OnError }
export function ActivityPeople({ id, onError }: ReadProps) {
  const list = usePages<PocketMember>(String(id), true,
    page => api<Batch<PocketMember>>('/api/pocket/members', { id, page }), onError)
  return (
    <>
      <div class="pu-between pu-note">
        <span>{list.total != null ? `共 ${list.total} 人` : `已加载 ${list.items.length} 人`}</span>
        <button class="btn-text" type="button" onClick={list.refresh} disabled={list.busy}>刷新</button>
      </div>
      <div class="pocket-list">
        {list.items.map(m => (
          <div key={m.id} class="pu-member">
            <span aria-hidden="true">{m.name.slice(0, 1)}</span>
            <div><strong>{m.name}</strong>{m.meta && <small>{m.meta}</small>}</div>
            <small>{[m.level, m.sign].filter(Boolean).join(' · ')}</small>
          </div>
        ))}
      </div>
      <ListStatus page={list} empty="暂时没有可查看的成员" />
    </>
  )
}

export function ActivityNotices({ id, onError }: ReadProps) {
  const list = usePages<PocketNotice>(String(id), true,
    page => api<Batch<PocketNotice>>('/api/pocket/notices', { id, page }), onError)
  return (
    <>
      <div class="pu-between pu-note">
        <span>{list.total != null ? `共 ${list.total} 条` : '全部公告'}</span>
        <button class="btn-text" type="button" onClick={list.refresh} disabled={list.busy}>刷新</button>
      </div>
      {list.items.map(n => (
        <article key={n.id} class="pu-block">
          <strong>{n.title}</strong>
          <small>{[n.author, n.time].filter(Boolean).join(' · ')}</small>
          <p>{n.content}</p>
        </article>
      ))}
      <ListStatus page={list} empty="这场活动还没有公告" />
    </>
  )
}

export function ActivityRecord({ id, onError }: ReadProps) {
  const [record, setRecord] = useState<PocketRecord | null>(null)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let alive = true
    setError('')
    setRecord(null)
    api<{record: PocketRecord}>('/api/pocket/sign-record', { id }).then(r => {
      if (alive) setRecord(r.record)
    }).catch(err => {
      if (alive && !onError(err, '签到记录读取失败')) setError(err.message || '签到记录读取失败')
    })
    return () => { alive = false }
  }, [id, version])
  return (
    <>
      <div class="pu-between pu-note">
        <span role="status">{error || record?.statusText || (record ? '我的签到记录' : '读取中…')}</span>
        <button type="button" class="btn-text" disabled={!error && !record} onClick={() => setVersion(v => v + 1)}>刷新</button>
      </div>
      {record?.marks.map((mark, i) => (
        <div key={i} class="pu-block">
          <div class="pu-between">
            <strong>{mark.label}</strong>
            <span class={`pu-tag ${mark.done ? 'good' : ''}`}>{mark.done && <Check size={13} />}{mark.done ? '已完成' : '暂无记录'}</span>
          </div>
          {mark.time && <small>{mark.time}</small>}
          {mark.address && <p>{mark.address}</p>}
          {mark.remark && <p>{mark.remark}</p>}
        </div>
      ))}
      {record?.multi && <div class="pu-block pu-between"><strong>多次签到</strong><b>{record.multi}</b></div>}
    </>
  )
}

type FormProps = {
  panel: Panel; detail: PocketDetail; busy: boolean; back: () => void
  submit: (event: string, input?: string, star?: number) => void
}
export function ActivityForm({ panel, detail, busy, submit, back }: FormProps) {
  const [input, setInput] = useState('')
  const [star, setStar] = useState(5)
  const [locating, setLocating] = useState(false)
  const [hint, setHint] = useState('')
  const generation = useRef(0)
  useEffect(() => () => { generation.current++ }, [])
  const locate = () => {
    if (!navigator.geolocation) return setHint('当前浏览器不支持定位，请手动填写地点。')
    const request = ++generation.current
    setLocating(true)
    navigator.geolocation.getCurrentPosition(pos => {
      if (request !== generation.current) return
      setInput(`${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`)
      setLocating(false)
      setHint('浏览器提供的是经纬度。请核对后提交，也可改填现场地点。')
    }, () => {
      if (request !== generation.current) return
      setLocating(false)
      setHint('没有获取到定位，请手动填写现场地点。')
    }, { timeout: 7000, enableHighAccuracy: true })
  }

  if (panel === 'signIn' || panel === 'signOut') {
    const label = panel === 'signOut' ? '签退' : '签到'
    const place = panel === 'signOut' ? detail.signOutAddress : detail.signInAddress
    return (
      <div class="pu-paste">
        {place && <p>活动指定地点为{place}</p>}
        <div class="field pds-gps-field">
          <label for="pocket-gps">{label}地点</label>
          <div class="captcha-row">
            <input id="pocket-gps" value={input} onInput={e => {
              generation.current++; setLocating(false); setInput(e.currentTarget.value)
            }} placeholder="请填写实际所在地点" />
            <button type="button" class="btn soft" onClick={locate} disabled={locating || busy}>
              <LocateFixed size={15} />{locating ? '定位中' : '定位'}
            </button>
          </div>
        </div>
        <p role="status">{hint || '定位会将坐标填入上方。确认后，输入框中的内容将提交给 PU。'}</p>
        <button type="button" class="btn primary full" disabled={busy || locating || !input.trim()} onClick={() => submit(panel, input.trim())}>确认{label}</button>
      </div>
    )
  }
  if (panel === 'evaluate') return (
    <div class="pu-paste">
      <div class="pds-stars">
        {[1, 2, 3, 4, 5].map(n => (
          <button key={n} type="button" class={n <= star ? 'on' : ''} onClick={() => setStar(n)} aria-pressed={star === n} aria-label={`${n} 星`}>
            <Star size={23} fill={n <= star ? 'currentColor' : 'none'} />
          </button>
        ))}
        <span>{star} 星</span>
      </div>
      <textarea aria-label="活动评价内容" rows={4} value={input} onInput={e => setInput(e.currentTarget.value)} placeholder="写下活动感受或收获（选填）" />
      <button type="button" class="btn primary full" disabled={busy} onClick={() => submit(panel, input.trim(), star)}>提交评价</button>
    </div>
  )
  const apply = panel === 'cancelApply'
  return (
    <div class="pu-paste">
      <strong>确定要{apply ? '申请' : ''}取消报名吗？</strong>
      {detail.ruleName && <p>{detail.ruleName}</p>}
      {apply && <textarea aria-label="取消原因" rows={3} value={input} onInput={e => setInput(e.currentTarget.value)} placeholder="请填写取消原因" />}
      <button type="button" class="btn danger full" disabled={busy || (apply && !input.trim())} onClick={() => submit(panel, input.trim())}>{apply ? '提交取消申请' : '确认取消报名'}</button>
      <button type="button" class="btn soft full" disabled={busy} onClick={back}>再想想</button>
    </div>
  )
}
