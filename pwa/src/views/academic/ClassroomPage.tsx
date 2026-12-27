import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { ChevronDown, DoorOpen, Loader2, Minus, Plus } from 'lucide-preact'
import { api } from '../../api'
import { currentWeek } from '../../../data.js'
import { dateKey, weekday } from '../../../calendar.js'
import { SubHeader } from '../../components/Primitives'
import type { AccountsSummary, AppState } from '../../types'
import '../../styles/notices-classroom.css'

const DAYS = '一二三四五六日'

const CAMPUSES = [
  { id: '', name: '全部校区' },
  { id: '2', name: '东校区' },
  { id: '1', name: '西校区' },
]

const ALL_PERIODS = Array.from({ length: 13 }, (_, i) => i + 1)

interface FreeRoom {
  id: string
  name: string
  seats: number
  category: string
  campusName: string
  buildingName?: string
}
interface RoomGroup {
  buildingName: string
  count: number
  rooms: FreeRoom[]
}

interface PeriodGroup {
  label: string
  items: number[]
  range: string
  columns: number
}

function parseStartHour(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const m = /(\d{1,2})[:：](\d{1,2})/.exec(value)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return h + min / 60
}

/**
 * Group periods into time-of-day bands derived from state.periods start times.
 * Bands: 早间 (<10:00), 上午 (10:00–12:59), 下午 (13:00–17:59), 晚间 (>=18:00).
 * Column counts are balanced so no single orphan tile wraps onto a last row.
 */
function buildPeriodGroups(periodsMeta: AppState['periods'] | undefined, maxPeriod: number): PeriodGroup[] {
  const total = periodsMeta?.length || maxPeriod || 13
  const bands: { label: string; items: number[] }[] = [
    { label: '早间', items: [] },
    { label: '上午', items: [] },
    { label: '下午', items: [] },
    { label: '晚间', items: [] },
  ]
  for (let p = 1; p <= total; p++) {
    const hour = parseStartHour(periodsMeta?.[p - 1]?.start)
    let idx = 1
    if (hour !== null) {
      idx = hour < 10 ? 0 : hour < 13 ? 1 : hour < 18 ? 2 : 3
    } else {
      idx = p <= 2 ? 0 : p <= 5 ? 1 : p <= 10 ? 2 : 3
    }
    bands[idx].items.push(p)
  }
  return bands
    .filter(b => b.items.length > 0)
    .map(b => {
      const first = b.items[0]
      const last = b.items[b.items.length - 1]
      const range = first === last ? `第${first}节` : `第${first}–${last}节`
      const rows = Math.ceil(b.items.length / 5)
      const columns = Math.ceil(b.items.length / rows)
      return { label: b.label, items: b.items, range, columns }
    })
}

export function ClassroomPage({
  state,
  accounts,
  onBack,
  onOpenTeachingLogin,
  onToast,
}: {
  state: AppState
  accounts: AccountsSummary
  onBack: () => void
  onOpenTeachingLogin: () => void
  onToast: (msg: string, err?: boolean) => void
}) {
  const connected = accounts.teaching.connected
  const weekCount = Math.max(1, Number(state.weekCount) || 1)
  const [campusId, setCampusId] = useState('')
  const [week, setWeek] = useState(() => {
    const w = Number(currentWeek(state, dateKey())) || 1
    return Math.max(1, Math.min(weekCount, w))
  })
  const [weekPickerOpen, setWeekPickerOpen] = useState(false)
  const [day, setDay] = useState(() => weekday(dateKey()))
  const [periods, setPeriods] = useState<number[]>([1, 2])
  const [regularOnly, setRegularOnly] = useState(true)
  const [groups, setGroups] = useState<RoomGroup[]>([])
  const [searched, setSearched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [buildingFilter, setBuildingFilter] = useState('')
  const [minSeats60, setMinSeats60] = useState(false)

  const requestSeq = useRef(0)
  const firstRunRef = useRef(true)
  const immediateRef = useRef(false)
  const periodsKey = periods.join(',')
  const periodGroups = useMemo(() => buildPeriodGroups(state.periods, 13), [state.periods])

  const runQuery = async (override?: Partial<{ campusId: string; week: number; day: number; periods: number[]; regularOnly: boolean }>) => {
    if (!connected) return
    const seq = ++requestSeq.current
    const body = {
      campusId: override?.campusId ?? campusId,
      week: override?.week ?? week,
      weekday: override?.day ?? day,
      periods: override?.periods ?? periods,
      regularOnly: override?.regularOnly ?? regularOnly,
    }
    setBusy(true)
    try {
      const res = await api<{ groups?: RoomGroup[] }>('/api/teaching/classroom/query', body)
      if (seq !== requestSeq.current) return
      const nextGroups = res.groups || []
      setGroups(nextGroups)
      setSearched(true)
      setBuildingFilter(prev => (prev && nextGroups.some(g => g.buildingName === prev) ? prev : ''))
    } catch (err) {
      if (seq !== requestSeq.current) return
      onToast(err instanceof Error ? err.message : '查询失败', true)
    } finally {
      if (seq === requestSeq.current) setBusy(false)
    }
  }

  useEffect(() => {
    if (!connected) {
      requestSeq.current++
      return
    }
    // Invalidate in-flight responses immediately when filters change (not 350ms later).
    requestSeq.current++
    if (firstRunRef.current || immediateRef.current) {
      firstRunRef.current = false
      immediateRef.current = false
      void runQuery()
      return
    }
    const timer = setTimeout(() => { void runQuery() }, 350)
    return () => clearTimeout(timer)
  }, [connected, campusId, week, day, periodsKey, regularOnly])

  useEffect(() => () => {
    requestSeq.current++
  }, [])

  const togglePeriod = (p: number) => {
    setPeriods(prev => {
      if (prev.includes(p)) return prev.length > 1 ? prev.filter(x => x !== p) : prev
      return [...prev, p].sort((a, b) => a - b)
    })
  }

  const expandAllDay = () => {
    const all = (periodGroups.length ? periodGroups.flatMap(g => g.items) : ALL_PERIODS).slice().sort((a, b) => a - b)
    if (periodsKey === all.join(',')) {
      void runQuery({ periods: all })
      return
    }
    immediateRef.current = true
    setPeriods(all)
  }

  const clearRegularOnly = () => {
    if (!regularOnly) {
      void runQuery({ regularOnly: false })
      return
    }
    immediateRef.current = true
    setRegularOnly(false)
  }

  const buildingNames = useMemo(
    () => groups.map(g => g.buildingName).filter(Boolean),
    [groups],
  )

  const visibleGroups = useMemo(() => groups
    .filter(g => !buildingFilter || g.buildingName === buildingFilter)
    .map(g => {
      const rooms = g.rooms.filter(r => !minSeats60 || (Number(r.seats) || 0) >= 60)
      return { ...g, rooms, count: rooms.length }
    })
    .filter(g => g.rooms.length > 0), [groups, buildingFilter, minSeats60])

  const totalVisible = visibleGroups.reduce((sum, g) => sum + g.rooms.length, 0)

  return (
    <div class="sub-view">
      <SubHeader title="空教室查询" onBack={onBack} />

      <div class="sub-pad">
        {!connected ? (
          <div class="classroom-login-card">
            <div class="classroom-login-hero">
              <span class="classroom-login-icon"><DoorOpen size={25} /></span>
              <div>
                <h2 class="xxt-login-title">查询实时空教室</h2>
                <p class="xxt-login-sub">连接教务排课数据，按校区、周次与节次找到可自习的空位</p>
              </div>
            </div>
            <button type="button" class="btn primary full" onClick={onOpenTeachingLogin}>
              登录教务查询空教室
            </button>
          </div>
        ) : (
          <>
            <div class="classroom-filters">
              <div class="classroom-field">
                <div class="classroom-field-head"><span class="classroom-label">校区</span></div>
                <div class="classroom-campus-row" role="group" aria-label="校区">
                  {CAMPUSES.map(c => (
                    <button
                      key={c.id}
                      type="button"
                      class={`classroom-campus-chip ${campusId === c.id ? 'on' : ''}`}
                      aria-pressed={campusId === c.id}
                      onClick={() => setCampusId(c.id)}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>

              <div class="classroom-field">
                <div class="classroom-field-head"><span class="classroom-label">星期</span></div>
                <div class="classroom-day-row" role="group" aria-label="星期">
                  {Array.from(DAYS).map((d, i) => {
                    const v = i + 1
                    return (
                      <button
                        key={d}
                        type="button"
                        class={`day-chip ${day === v ? 'on' : ''}`}
                        aria-pressed={day === v}
                        aria-label={`星期${d}`}
                        onClick={() => setDay(v)}
                      >
                        {d}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div class="classroom-field">
                <div class="classroom-field-head">
                  <span class="classroom-label">周次</span>
                  <div class="classroom-week-stepper">
                    <button
                      type="button"
                      class="classroom-week-step-btn"
                      aria-label="上一周"
                      disabled={week <= 1}
                      onClick={() => setWeek(w => Math.max(1, w - 1))}
                    >
                      <Minus size={15} />
                    </button>
                    <button
                      type="button"
                      class="classroom-week-pill"
                      aria-expanded={weekPickerOpen}
                      aria-label={`选择周次，当前第 ${week} 周`}
                      onClick={() => setWeekPickerOpen(v => !v)}
                    >
                      第 {week} 周 <ChevronDown size={13} />
                    </button>
                    <button
                      type="button"
                      class="classroom-week-step-btn"
                      aria-label="下一周"
                      disabled={week >= weekCount}
                      onClick={() => setWeek(w => Math.min(weekCount, w + 1))}
                    >
                      <Plus size={15} />
                    </button>
                  </div>
                </div>
                <div class={`fold-wrap ${weekPickerOpen ? 'open' : ''}`} aria-hidden={!weekPickerOpen}>
                  <div class="fold-inner">
                    <div class="classroom-week-grid" role="group" aria-label="周次列表">
                      {Array.from({ length: weekCount }, (_, i) => i + 1).map(w => (
                        <button
                          key={w}
                          type="button"
                          class={`classroom-week-chip ${week === w ? 'on' : ''}`}
                          aria-pressed={week === w}
                          onClick={() => { setWeek(w); setWeekPickerOpen(false) }}
                        >
                          {w}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div class="classroom-field">
                <div class="classroom-field-head">
                  <span class="classroom-label">节次</span>
                  <div class="ui-switch-label">
                    <span onClick={() => setRegularOnly(v => !v)}>只看普通教室</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={regularOnly}
                      aria-label="只看普通教室"
                      class="ui-switch"
                      onClick={() => setRegularOnly(v => !v)}
                    />
                  </div>
                </div>
                <div class="classroom-period-groups">
                  {periodGroups.map(g => (
                    <div key={g.label} class="classroom-period-band">
                      <div class="classroom-band-head">
                        <span class="classroom-band-title">{g.label}</span>
                        <span class="classroom-band-range">{g.range}</span>
                      </div>
                      <div
                        class="period-grid"
                        style={{ gridTemplateColumns: `repeat(${g.columns}, minmax(0, 1fr))` }}
                      >
                        {g.items.map(p => (
                          <button
                            key={p}
                            type="button"
                            class={`period-chip ${periods.includes(p) ? 'on' : ''}`}
                            aria-pressed={periods.includes(p)}
                            onClick={() => togglePeriod(p)}
                          >
                            {p}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div class="classroom-busy-line" role="status" aria-live="polite">
              {busy && <><Loader2 size={13} class="spin" /><span>正在同步教务空教室…</span></>}
            </div>

            {searched && (
              totalVisible > 0 ? (
                <div class="classroom-summary-card">
                  <div class="classroom-summary-top">
                    <p class="classroom-summary-count">共 <strong>{totalVisible}</strong> 间空教室</p>
                    <span class="classroom-summary-sub">第 {week} 周 · 周{DAYS[day - 1]}</span>
                  </div>

                  <div class="classroom-quick-row" aria-label="结果筛选">
                    <button
                      type="button"
                      class="classroom-quick-chip"
                      aria-pressed={minSeats60}
                      onClick={() => setMinSeats60(v => !v)}
                    >
                      座位 ≥ 60
                    </button>
                    {buildingNames.length > 0 && (
                      <button
                        type="button"
                        class="classroom-quick-chip"
                        aria-pressed={buildingFilter === ''}
                        onClick={() => setBuildingFilter('')}
                      >
                        全部楼栋
                      </button>
                    )}
                    {buildingNames.map(name => (
                      <button
                        key={name}
                        type="button"
                        class="classroom-quick-chip"
                        aria-pressed={buildingFilter === name}
                        onClick={() => setBuildingFilter(prev => (prev === name ? '' : name))}
                      >
                        {name}
                      </button>
                    ))}
                  </div>

                  {visibleGroups.map(g => (
                    <div key={g.buildingName} class="classroom-building-group">
                      <div class="classroom-building-head">
                        <span class="classroom-building-name">{g.buildingName}</span>
                        <span class="classroom-building-count">{g.rooms.length} 间</span>
                      </div>
                      <div class="room-grid">
                        {g.rooms.map(r => (
                          <div key={r.id || r.name} class="room-chip">
                            <strong>{r.name}</strong>
                            <small>{[r.seats ? `${r.seats}座` : '', r.category].filter(Boolean).join(' · ') || '空闲'}</small>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : groups.length > 0 ? (
                <div class="classroom-empty-state">
                  <span class="classroom-empty-icon"><DoorOpen size={23} /></span>
                  <div class="classroom-empty-title">当前筛选条件下没有匹配教室</div>
                  <p class="classroom-empty-sub">可以放宽座位数或楼栋条件查看全部 {groups.reduce((s, g) => s + g.rooms.length, 0)} 间教室</p>
                  <div class="classroom-empty-actions">
                    <button type="button" class="btn soft" onClick={() => { setMinSeats60(false); setBuildingFilter('') }}>
                      清除结果筛选
                    </button>
                  </div>
                </div>
              ) : (
                <div class="classroom-empty-state">
                  <span class="classroom-empty-icon"><DoorOpen size={23} /></span>
                  <div class="classroom-empty-title">所选时段暂无空教室</div>
                  <p class="classroom-empty-sub">试试扩大到全天节次，或取消只看普通教室</p>
                  <div class="classroom-empty-actions">
                    <button type="button" class="btn soft" onClick={expandAllDay}>扩大到全天节次</button>
                    {regularOnly && (
                      <button type="button" class="btn soft" onClick={clearRegularOnly}>取消只看普通教室</button>
                    )}
                  </div>
                </div>
              )
            )}
          </>
        )}
      </div>
    </div>
  )
}
