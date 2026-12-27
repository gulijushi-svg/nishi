import { useMemo, useState } from 'preact/hooks'
import { Loader2, Plus, RefreshCw, Search, Trash2, Trophy, Upload } from 'lucide-preact'
import { isPassed, numericScore, summarizeGrades } from '../../../grades.js'
import { SubHeader } from '../../components/Primitives'
import type { AccountsSummary, AppState, GradeRecord } from '../../types'
import '../../styles/grades-exams.css'

type BandKey = 'all' | 'excellent' | 'good' | 'medium' | 'pass' | 'fail' | 'letter'

const BANDS: { key: BandKey; label: string; cls: string }[] = [
  { key: 'all', label: '全部', cls: '' },
  { key: 'excellent', label: '优秀', cls: 'band-excellent' },
  { key: 'good', label: '良好', cls: 'band-good' },
  { key: 'medium', label: '中等', cls: 'band-medium' },
  { key: 'pass', label: '及格', cls: 'band-pass' },
  { key: 'fail', label: '不及格', cls: 'band-fail' },
  { key: 'letter', label: '等级制', cls: 'band-letter' },
]

function bandOf(g: GradeRecord): Exclude<BandKey, 'all'> {
  const num = numericScore(g.grade)
  if (num === null) return 'letter'
  if (num >= 90) return 'excellent'
  if (num >= 80) return 'good'
  if (num >= 70) return 'medium'
  if (num >= 60) return 'pass'
  return 'fail'
}

export function GradesPage({
  state,
  accounts,
  onBack,
  onSyncGrades,
  onOpenImport,
  onAddGrade,
  onEditGrade,
  onDeleteGrade,
  onOpenTeachingLogin,
}: {
  state: AppState
  accounts: AccountsSummary
  onBack: () => void
  onSyncGrades: () => Promise<void>
  onOpenImport: () => void
  onAddGrade: () => void
  onEditGrade: (g: GradeRecord, idx: number) => void
  onDeleteGrade: (idx: number) => void
  onOpenTeachingLogin: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [band, setBand] = useState<BandKey>('all')
  const sum = useMemo(() => summarizeGrades(state.grades), [state.grades])

  const counts = useMemo(() => {
    const map: Record<Exclude<BandKey, 'all'>, number> = {
      excellent: 0, good: 0, medium: 0, pass: 0, fail: 0, letter: 0,
    }
    for (const g of state.grades) map[bandOf(g)] += 1
    return map
  }, [state.grades])

  const nonZeroBands = useMemo(
    () => BANDS.filter(b => b.key !== 'all' && counts[b.key as Exclude<BandKey, 'all'>] > 0),
    [counts],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return state.grades
      .map((g, idx) => ({ g, idx }))
      .filter(({ g }) => {
        if (band !== 'all' && bandOf(g) !== band) return false
        if (q && !String(g.title || '').toLowerCase().includes(q)) return false
        return true
      })
  }, [state.grades, query, band])

  const sync = async () => {
    if (busy) return
    if (!accounts.teaching.connected) {
      onOpenTeachingLogin()
      return
    }
    setBusy(true)
    try { await onSyncGrades() } finally { setBusy(false) }
  }

  const total = state.grades.length
  const toggleBand = (key: BandKey) => setBand(prev => (prev === key ? 'all' : key))

  return (
    <div class="sub-view">
      <SubHeader
        title="成绩档案"
        onBack={onBack}
        right={
          <>
            <button type="button" class="icon-circle" onClick={onOpenImport} aria-label="导入 JSON"><Upload size={17} /></button>
            <button type="button" class="icon-circle" onClick={onAddGrade} aria-label="手动录入"><Plus size={19} /></button>
          </>
        }
      />

      <div class="sub-pad">
        <section class="grades-hero" aria-label="成绩概览">
          <div class="grades-hero-main">
            <div class="grades-gpa-block">
              <span class="grades-gpa-label">平均绩点</span>
              <strong class="grades-gpa-value">{sum.gpa !== null ? sum.gpa.toFixed(2) : '--'}</strong>
              <span class="grades-passed-line">已通过课程 {sum.passed} / {total} 门</span>
            </div>
            <div class="grades-substats">
              <div class="grades-substat">
                <span>加权平均分</span>
                <strong>{sum.average !== null ? sum.average.toFixed(1) : '--'}</strong>
              </div>
              <div class="grades-substat">
                <span>累计学分</span>
                <strong>{Number(sum.credits || 0).toFixed(1)}</strong>
              </div>
              <div class="grades-substat">
                <span>课程门数</span>
                <strong>{total}</strong>
              </div>
            </div>
          </div>

          {total > 0 && (
            <div class="grades-band-section">
              <div class="grades-band-head">
                <span class="grades-band-title">成绩分布</span>
                <span class="grades-band-hint">{band === 'all' ? '点选分段筛选课程' : '再次点击取消筛选'}</span>
              </div>
              <div class="grade-band-bar" role="group" aria-label="成绩分布比例条">
                {nonZeroBands.map(b => {
                  const n = counts[b.key as Exclude<BandKey, 'all'>]
                  const active = band === b.key
                  return (
                    <button
                      key={b.key}
                      type="button"
                      class={`grade-band-seg ${b.cls} ${band !== 'all' && !active ? 'dimmed' : ''}`}
                      style={{ flexGrow: n, flexBasis: 0 }}
                      title={`${b.label} ${n} 门`}
                      aria-label={`筛选${b.label}成绩（${n} 门）`}
                      aria-pressed={active}
                      onClick={() => toggleBand(b.key)}
                    />
                  )
                })}
              </div>
              <div class="grade-band-chips" role="group" aria-label="按分数段筛选">
                {BANDS.map(b => {
                  const n = b.key === 'all' ? total : counts[b.key as Exclude<BandKey, 'all'>]
                  const active = band === b.key
                  return (
                    <button
                      key={b.key}
                      type="button"
                      class={`grade-band-chip ${b.cls} ${active ? 'active' : ''}`}
                      aria-pressed={active}
                      onClick={() => setBand(b.key)}
                    >
                      {b.cls && <span class="chip-dot" aria-hidden="true" />}
                      <span>{b.label}</span>
                      <span class="chip-count">{n}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div class="grades-hero-foot">
            <span class="grades-source-note">
              {accounts.teaching.connected ? '教务已连接 · 可同步最新成绩' : '未连接教务 · 可手动录入或导入 JSON'}
            </span>
            <div class="grades-hero-actions">
              <button type="button" class="btn soft ge-btn" onClick={onAddGrade}>录入成绩</button>
              <button
                type="button"
                class={`btn ${accounts.teaching.connected ? 'primary' : 'soft'} ge-btn`}
                onClick={sync}
                disabled={busy}
              >
                {busy ? <Loader2 size={14} class="spin" /> : <RefreshCw size={14} />}
                {accounts.teaching.connected ? '同步成绩' : '登录同步'}
              </button>
            </div>
          </div>
        </section>

        {state.grades.length > 0 && (
          <div class="search-bar grades-search">
            <Search size={16} color="var(--ink-muted)" />
            <input
              type="search"
              placeholder="搜索课程名称…"
              aria-label="搜索课程名称"
              value={query}
              onInput={e => setQuery((e.target as HTMLInputElement).value)}
            />
          </div>
        )}

        {filtered.length ? (
          <div class="group-card grades-ledger">
            {filtered.map(({ g, idx }) => {
              const num = numericScore(g.grade)
              const passed = isPassed(g)
              const hasGp = g.gradePoint !== null && g.gradePoint !== undefined && Number.isFinite(g.gradePoint)
              const gpText = hasGp
                ? `绩点 ${g.gradePoint} · 学分绩点 ${(Number(g.credit) * Number(g.gradePoint)).toFixed(1)}`
                : (num === null ? '等级制' : '绩点 --')
              return (
                <div class="grade-ledger-row" key={`${idx}-${g.title}`}>
                  <button
                    type="button"
                    class="group-row grade-row"
                    onClick={() => onEditGrade(g, idx)}
                  >
                    <span class="grade-row-body">
                      <strong>{g.title}</strong>
                      <small>学分 {g.credit} · {gpText}</small>
                    </span>
                    <span class="grade-row-right">
                      <span class={`score-pill ${passed ? '' : 'fail'}`}>{g.grade}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    class="grade-del-btn"
                    aria-label={`删除成绩：${g.title}`}
                    title="删除该成绩"
                    onClick={() => onDeleteGrade(idx)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              )
            })}
          </div>
        ) : (
          <div class="grades-empty">
            <Trophy size={26} />
            <span>{query || band !== 'all' ? '没有符合条件的课程成绩' : '暂无成绩记录，可同步教务或手动录入'}</span>
          </div>
        )}
      </div>
    </div>
  )
}
