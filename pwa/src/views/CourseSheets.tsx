import type { CSSProperties } from 'preact'
import { BrandLogo } from '../components/BrandLogo'
import { useEffect, useRef, useState } from 'preact/hooks'
import {
  BookOpen, Calendar, ChevronDown, Clock, Download, Eye, EyeOff, FlaskConical, Loader2, MapPin,
  Pencil, Plus, Share, Smartphone, Trash2, Upload, User,
} from 'lucide-preact'
import { ImportRowsError, formatWeeks, parseImportPayload, parseWeeks } from '../../import.js'
import { normalizeGrade } from '../../grades.js'
import { BACKUP, TYPES, normalizeNote, restore, validateTerm } from '../../data.js'
import { Segmented } from '../components/Primitives'
import type { CourseColor } from '../theme'
import type { Announcement, AppState, CourseBlock, CourseNote, GradeRecord } from '../types'
import '../styles/course-sheets.css'

const DAYS = '一二三四五六日'
const WEEKDAY_CHIPS = ['一', '二', '三', '四', '五', '六', '日']
const PERIOD_OPTIONS = Array.from({ length: 13 }, (_, i) => i + 1)

export function CourseDetailSheetContent({
  course,
  color,
  periods,
  notes,
  onAddNote,
  onEdit,
  onDelete,
}: {
  course: CourseBlock
  color: CourseColor
  periods: { start: string; end: string }[]
  notes: CourseNote[]
  onAddNote: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const pStart = periods[course.startPeriod - 1]?.start || ''
  const pEnd = periods[course.endPeriod - 1]?.end || ''
  const paletteVars = {
    '--course-bg': color.bg,
    '--course-ink': color.title,
    '--course-dark-bg': color.darkBg || color.bg,
    '--course-dark-ink': color.darkTitle || color.title,
    '--course-dot': color.dot,
    '--course-dark-dot': color.darkDot || color.dot,
  } as CSSProperties

  return (
    <div class="cs-detail-sheet" style={paletteVars}>
      <div class="cs-detail-hero">
        <div class="cs-detail-icon">
          <BookOpen size={24} />
        </div>
        <div class="cs-detail-title-wrap">
          <h3 class="cs-detail-title">{course.name}</h3>
          <p class="cs-detail-sub">
            星期{DAYS[course.dayOfWeek - 1]} · 第 {course.startPeriod}–{course.endPeriod} 节{pStart ? ` (${pStart}–${pEnd})` : ''}
          </p>
        </div>
      </div>

      <div class="group-card cs-detail-group">
        <div class="group-row">
          <MapPin size={17} color="var(--accent)" />
          <div class="body"><small>教室与校区</small><strong>{[course.campus, course.place].filter(Boolean).join(' · ') || '未填写'}</strong></div>
        </div>
        <div class="group-row">
          <User size={17} color="var(--accent)" />
          <div class="body"><small>任课教师</small><strong>{course.teacher || '未填写'}</strong></div>
        </div>
        <div class="group-row">
          <Calendar size={17} color="var(--accent)" />
          <div class="body"><small>上课周次</small><strong>第 {formatWeeks(course.weeks)} 周</strong></div>
        </div>
      </div>

      {notes.length > 0 && (
        <div class="cs-detail-notes">
          <div class="cs-field-caption">相关笔记与作业</div>
          <div class="group-card">
            {notes.map((n, i) => (
              <div key={i} class="group-row cs-note-row">
                <span class="pill-badge accent">{n.kind}</span>
                <div class="body"><strong class="cs-note-text">{n.content}</strong></div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div class="cs-detail-actions">
        <button type="button" class="btn soft" onClick={onAddNote}><Plus size={16} />记笔记</button>
        <button type="button" class="btn primary" onClick={onEdit}><Pencil size={15} />编辑课程</button>
      </div>
      <button type="button" class="btn danger full cs-detail-delete" onClick={onDelete}>
        <Trash2 size={15} />删除该节次课程
      </button>
    </div>
  )
}

export function CourseFormSheetContent({
  initial,
  weekCount,
  onSave,
}: {
  initial: Partial<CourseBlock>
  weekCount: number
  onSave: (block: CourseBlock) => void
}) {
  const [name, setName] = useState(initial.name || '')
  const [place, setPlace] = useState(initial.place || '')
  const [teacher, setTeacher] = useState(initial.teacher || '')
  const [campus, setCampus] = useState(initial.campus || '东校区')
  const [dayOfWeek, setDayOfWeek] = useState(initial.dayOfWeek || 1)
  const [startPeriod, setStartPeriod] = useState(initial.startPeriod || 1)
  const [endPeriod, setEndPeriod] = useState(initial.endPeriod || Math.min(13, (initial.startPeriod || 1) + 1))
  const [weeksText, setWeeksText] = useState(initial.weeks?.length ? formatWeeks(initial.weeks) : `1-${Math.min(16, weekCount)}`)
  const [err, setErr] = useState('')

  const safeWeekCount = Math.max(1, Number(weekCount) || 16)
  const allWeeks = Array.from({ length: safeWeekCount }, (_, i) => i + 1)
  const presets = [
    { label: '全学期', weeks: allWeeks },
    { label: '单周', weeks: allWeeks.filter(w => w % 2 === 1) },
    { label: '双周', weeks: allWeeks.filter(w => w % 2 === 0) },
  ]
  const currentWeeks = parseWeeks(weeksText, safeWeekCount) as number[]
  const isSameWeeks = (target: number[]) => target.length === currentWeeks.length && target.every((w, i) => w === currentWeeks[i])

  const submit = (e: Event) => {
    e.preventDefault()
    const weeks = parseWeeks(weeksText, weekCount)
    if (!name.trim()) return setErr('请填写课程名称')
    if (endPeriod < startPeriod) return setErr('结束节次不能小于开始节次')
    if (!weeks.length) return setErr('请输入有效周次，例如 1-16 或 1-15(单)')
    onSave({
      name: name.trim(),
      place: place.trim(),
      teacher: teacher.trim(),
      campus: campus.trim(),
      dayOfWeek,
      startPeriod,
      endPeriod,
      weeks,
    })
  }

  return (
    <form class="cs-form" onSubmit={submit} noValidate>
      {err && <p class="cs-error" role="alert">{err}</p>}
      <div class="field">
        <input class="cs-course-name-input" aria-label="课程名称" value={name} onInput={e => setName((e.target as HTMLInputElement).value)} placeholder="课程名称，如：数据结构" />
      </div>

      <div class="cs-picker-block">
        <div class="cs-field-caption">星期</div>
        <div class="cs-weekday-row" role="group" aria-label="星期">
          {WEEKDAY_CHIPS.map((d, i) => (
            <button
              key={d}
              type="button"
              class={`cs-day-chip ${dayOfWeek === i + 1 ? 'on' : ''}`}
              aria-label={`星期${d}`}
              aria-pressed={dayOfWeek === i + 1}
              onClick={() => setDayOfWeek(i + 1)}
            >
              {d}
            </button>
          ))}
        </div>
      </div>

      <div class="cs-picker-block">
        <div class="cs-period-bar">
          <span class="cs-period-prefix">第</span>
          <select
            aria-label="开始节"
            value={startPeriod}
            onChange={e => {
              const v = Number((e.target as HTMLSelectElement).value)
              setStartPeriod(v)
              if (endPeriod < v) setEndPeriod(v)
            }}
          >
            {PERIOD_OPTIONS.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
          <span class="cs-period-suffix">节</span>
          <span class="cs-period-to">至</span>
          <span class="cs-period-prefix">第</span>
          <select
            aria-label="结束节"
            value={endPeriod}
            onChange={e => {
              const v = Number((e.target as HTMLSelectElement).value)
              setEndPeriod(Math.max(startPeriod, v))
            }}
          >
            {PERIOD_OPTIONS.map(p => <option key={p} value={p} disabled={p < startPeriod}>{p}</option>)}
          </select>
          <span class="cs-period-suffix">节</span>
        </div>
      </div>

      <div class="field-grid">
        <div class="field"><label>教室地点</label><input value={place} onInput={e => setPlace((e.target as HTMLInputElement).value)} placeholder="如：明科楼 713" /></div>
        <div class="field"><label>任课教师</label><input value={teacher} onInput={e => setTeacher((e.target as HTMLInputElement).value)} placeholder="选填" /></div>
      </div>

      <div class="cs-picker-block">
        <div class="cs-field-caption">周次</div>
        <div class="cs-preset-row">
          {presets.map(p => (
            <button
              key={p.label}
              type="button"
              class={`cs-preset-chip ${isSameWeeks(p.weeks) ? 'on' : ''}`}
              onClick={() => setWeeksText(formatWeeks(p.weeks))}
            >
              {p.label}
            </button>
          ))}
          <span class="cs-weeks-hint">{currentWeeks.length ? `共 ${currentWeeks.length} 周` : '自定义'}</span>
        </div>
        <input
          class="cs-weeks-input"
          aria-label="周次"
          value={weeksText}
          onInput={e => setWeeksText((e.target as HTMLInputElement).value)}
          placeholder="如 1-16、1-15(单)，可直接修改"
        />
      </div>

      <div class="cs-campus-row">
        <div class="field cs-campus-field">
          <label>校区</label>
          <input value={campus} onInput={e => setCampus((e.target as HTMLInputElement).value)} placeholder="东校区 / 西校区" />
        </div>
        <div class="cs-campus-chips">
          {['东校区', '西校区'].map(c => (
            <button key={c} type="button" class={`cs-preset-chip ${campus === c ? 'on' : ''}`} onClick={() => setCampus(c)}>{c}</button>
          ))}
        </div>
      </div>

      <button type="submit" class="btn primary full cs-submit">保存课程</button>
    </form>
  )
}

export function NoteFormSheetContent({
  initial,
  courseNames,
  onSave,
  onDelete,
}: {
  initial?: Partial<CourseNote>
  courseNames: string[]
  onSave: (note: CourseNote) => void
  onDelete?: () => void
}) {
  const [kind, setKind] = useState<CourseNote['kind']>(initial?.kind || '作业')
  const [course, setCourse] = useState(initial?.course || '')
  const [due, setDue] = useState(initial?.due || '')
  const [content, setContent] = useState(initial?.content || '')
  const [err, setErr] = useState('')

  const submit = (e: Event) => {
    e.preventDefault()
    try {
      const normalized = normalizeNote({ kind, course, due, content, done: Boolean(initial?.done) }) as CourseNote
      onSave(normalized)
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : '请检查输入')
    }
  }

  return (
    <form class="cs-form" onSubmit={submit} noValidate>
      {err && <p class="cs-error" role="alert">{err}</p>}
      <div class="cs-picker-block">
        <div class="cs-field-caption">类型</div>
        <Segmented
          options={TYPES.map(t => ({ value: t, label: t }))}
          value={kind}
          onChange={v => setKind(v as CourseNote['kind'])}
        />
      </div>
      <div class="field">
        <label>截止日期（选填）</label>
        <input type="date" value={due} onInput={e => setDue((e.target as HTMLInputElement).value)} />
      </div>
      <div class="field">
        <label>关联课程（选填）</label>
        <input value={course} onInput={e => setCourse((e.target as HTMLInputElement).value)} placeholder="选择下方课程或输入课程名" />
      </div>
      {courseNames.length > 0 && (
        <div class="cs-course-suggest">
          {courseNames.slice(0, 6).map(c => (
            <button key={c} type="button" class={`cs-preset-chip ${course === c ? 'on' : ''}`} onClick={() => setCourse(c)}>{c}</button>
          ))}
        </div>
      )}
      <div class="field">
        <label>内容</label>
        <textarea rows={3} value={content} onInput={e => setContent((e.target as HTMLTextAreaElement).value)} placeholder="记录作业要求、课堂重点或复习考点…" />
      </div>
      <button type="submit" class="btn primary full cs-submit">保存记录</button>
      {onDelete && (
        <button type="button" class="btn danger full cs-delete-secondary" onClick={onDelete}>
          <Trash2 size={15} />删除该条记录
        </button>
      )}
    </form>
  )
}

export function GradeFormSheetContent({
  initial,
  onSave,
  onDelete,
}: {
  initial?: Partial<GradeRecord>
  onSave: (g: GradeRecord) => void
  onDelete?: () => void
}) {
  const [title, setTitle] = useState(initial?.title || '')
  const [grade, setGrade] = useState(initial?.grade || '')
  const [credit, setCredit] = useState(initial?.credit !== undefined ? String(initial.credit) : '')
  const [gradePoint, setGradePoint] = useState(initial?.gradePoint !== null && initial?.gradePoint !== undefined ? String(initial.gradePoint) : '')
  const [err, setErr] = useState('')

  const submit = (e: Event) => {
    e.preventDefault()
    try {
      const normalized = normalizeGrade({ title, grade, credit, gradePoint }) as GradeRecord
      onSave(normalized)
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : '请检查输入')
    }
  }

  return (
    <form class="cs-form" onSubmit={submit} noValidate>
      {err && <p class="cs-error" role="alert">{err}</p>}
      <div class="field"><label>课程名称</label><input value={title} onInput={e => setTitle((e.target as HTMLInputElement).value)} placeholder="如：高等数学（上）" /></div>
      <div class="field-grid three">
        <div class="field"><label>成绩</label><input value={grade} onInput={e => setGrade((e.target as HTMLInputElement).value)} placeholder="92 或 优秀" /></div>
        <div class="field"><label>学分</label><input type="number" step="0.5" value={credit} onInput={e => setCredit((e.target as HTMLInputElement).value)} placeholder="4" /></div>
        <div class="field"><label>绩点(选填)</label><input type="number" step="0.1" value={gradePoint} onInput={e => setGradePoint((e.target as HTMLInputElement).value)} placeholder="4.2" /></div>
      </div>
      <button type="submit" class="btn primary full cs-submit">保存成绩</button>
      {onDelete && (
        <button type="button" class="btn danger full cs-delete-secondary" onClick={onDelete}>
          <Trash2 size={15} />删除该条成绩
        </button>
      )}
    </form>
  )
}

export function TermFormSheetContent({
  state,
  onSave,
}: {
  state: AppState
  onSave: (termStart: string, weekCount: number, periods: { start: string; end: string }[]) => void
}) {
  const [termStart, setTermStart] = useState(state.termStart)
  const [weekCount, setWeekCount] = useState(state.weekCount)
  const [periods, setPeriods] = useState(() => state.periods.map(p => ({ ...p })))
  const [editTimes, setEditTimes] = useState(false)
  const [err, setErr] = useState('')

  const updatePeriod = (idx: number, field: 'start' | 'end', val: string) => {
    setPeriods(prev => prev.map((p, i) => i === idx ? { ...p, [field]: val } : p))
  }

  const submit = (e: Event) => {
    e.preventDefault()
    try {
      validateTerm({ termStart, weekCount, periods, courses: state.courses })
      onSave(termStart, weekCount, periods)
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : '学期设置无效')
    }
  }

  return (
    <form class="cs-form" onSubmit={submit} noValidate>
      {err && <p class="cs-error" role="alert">{err}</p>}
      <div class="field-grid">
        <div class="field"><label>第一周周一日期</label><input type="date" value={termStart} onInput={e => setTermStart((e.target as HTMLInputElement).value)} /></div>
        <div class="field"><label>学期总周数 (1–30)</label><input type="number" min={1} max={30} value={weekCount} onInput={e => setWeekCount(Number((e.target as HTMLInputElement).value))} /></div>
      </div>
      <div class="cs-term-head">
        <span class="cs-field-caption"><Clock size={14} />13 节上课作息</span>
        <button type="button" class="btn-text" aria-expanded={editTimes} onClick={() => setEditTimes(v => !v)}>
          {editTimes ? '完成调整' : '调整节次时间'} <ChevronDown size={14} style={{ transform: editTimes ? 'rotate(180deg)' : undefined }} />
        </button>
      </div>
      {!editTimes ? (
        <div class="cs-periods-grid" aria-label="13 节作息时间表">
          {periods.map((p, i) => (
            <div key={i} class="cs-period-cell">
              <span>第 {i + 1} 节</span>
              <strong>{p.start}–{p.end}</strong>
            </div>
          ))}
        </div>
      ) : (
        <div class="cs-periods-edit" aria-label="调整 13 节作息">
          {periods.map((p, i) => (
            <div key={i} class="cs-period-edit-row">
              <span>第 {i + 1} 节</span>
              <input type="time" aria-label={`第 ${i + 1} 节开始时间`} value={p.start} onInput={e => updatePeriod(i, 'start', (e.target as HTMLInputElement).value)} />
              <span class="cs-period-dash">–</span>
              <input type="time" aria-label={`第 ${i + 1} 节结束时间`} value={p.end} onInput={e => updatePeriod(i, 'end', (e.target as HTMLInputElement).value)} />
            </div>
          ))}
        </div>
      )}
      <button type="submit" class="btn primary full cs-submit">保存学期与作息</button>
    </form>
  )
}

type PendingImport =
  | { kind: 'backup'; value: AppState }
  | { kind: 'courses'; value: CourseBlock[] }
  | { kind: 'grades'; value: GradeRecord[] }

export function ImportSheetContent({
  current,
  checkBackupOwner,
  onImportCourses,
  onImportGrades,
  onRestoreBackup,
}: {
  current?: AppState
  checkBackupOwner?: (next: AppState) => void
  onImportCourses: (courses: CourseBlock[]) => void
  onImportGrades: (grades: GradeRecord[]) => void
  onRestoreBackup: (next: AppState) => void
}) {
  const [text, setText] = useState('')
  const [pasteOpen, setPasteOpen] = useState(false)
  const [err, setErr] = useState('')
  const [pending, setPending] = useState<PendingImport | null>(null)
  const [problems, setProblems] = useState<ImportRowsError | null>(null)
  const readId = useRef(0)
  useEffect(() => () => { readId.current++ }, [])

  const commit = (item: PendingImport) => {
    try {
      if (item.kind === 'backup') onRestoreBackup(item.value)
      else if (item.kind === 'courses') onImportCourses(item.value)
      else onImportGrades(item.value)
    } catch (error) {
      setPending(null)
      setErr(error instanceof Error ? error.message : '导入失败，请重试')
    }
  }

  const handlePayload = (rawText: string) => {
    readId.current++
    setErr('')
    setProblems(null)
    try {
      const parsed = JSON.parse(rawText)
      let item: PendingImport
      if (parsed?.format === BACKUP) {
        const restored = restore(parsed) as AppState
        checkBackupOwner?.(restored)
        item = { kind: 'backup', value: restored }
      } else if (typeof parsed?.format === 'string' && parsed.format.startsWith('nishi-pwa/')) {
        throw new Error('暂不支持此版本的泥石备份，请更新应用后再试。')
      } else {
        // Strict, container-based classification: a course list is never
        // retried as grades (and vice versa) by matching error text.
        const target = parseImportPayload(parsed)
        item = target.kind === 'courses'
          ? { kind: 'courses', value: target.courses as CourseBlock[] }
          : { kind: 'grades', value: target.grades as GradeRecord[] }
      }
      const replaces = current && (item.kind === 'backup'
        ? current.onboarded
        : current[item.kind].some(row => !row.sample))
      if (replaces) setPending(item)
      else commit(item)
    } catch (e2) {
      // Invalid rows of a recognised course/grade list are listed below with
      // their original row numbers; nothing is replaced.
      if (e2 instanceof ImportRowsError) {
        setPending(null)
        setProblems(e2)
        return
      }
      setErr(e2 instanceof SyntaxError ? 'JSON 格式有误，请检查文件是否完整。'
        : e2 instanceof Error ? e2.message : '无法识别该 JSON 内容，请确认是课表、成绩或泥石备份')
    }
  }

  const onFile = async (e: Event) => {
    const input = e.target as HTMLInputElement
    const file = input.files?.[0]
    if (!file) return
    input.value = ''
    const id = ++readId.current
    try {
      const content = await file.text()
      if (readId.current !== id) return
      handlePayload(content)
    } catch {
      if (readId.current === id) setErr('文件读取失败，请重新选择。')
    }
  }

  if (pending) {
    const summary = pending.kind === 'backup'
      ? `备份包含 ${pending.value.courses.length} 条课程、${pending.value.grades.length} 条成绩和 ${pending.value.notes.length} 条笔记。恢复后会覆盖当前本地数据。`
      : `将用 ${pending.value.length} 条新记录替换当前全部${pending.kind === 'courses' ? '课程' : '成绩'}，其他数据保留。`
    return (
      <div class="cs-import">
        <p class="cs-import-lead" role="status">{summary}</p>
        <button type="button" class="btn soft full" onClick={() => setPending(null)}>取消</button>
        <button type="button" class="btn danger full cs-submit" onClick={() => commit(pending)}>确认替换</button>
      </div>
    )
  }

  return (
    <div class="cs-import">
      <p class="cs-import-lead">
        自动识别泥石完整备份、泥石 courses JSON、新版正方教务 <code>kbList</code> 课表或成绩 JSON。
      </p>
      {err && <p class="cs-error" role="alert">{err}</p>}
      {problems && (
        <div class="cs-import-problems" role="alert">
          <p class="cs-error">
            {problems.message}
          </p>
          <ul>
            {problems.problems.slice(0, 50).map((p: { index: number; reason: string }) => <li key={p.index}>第 {p.index} 条：{p.reason}</li>)}
            {problems.problems.length > 50 && <li>…另有 {problems.problems.length - 50} 条无效</li>}
          </ul>
        </div>
      )}
      <label class="import-drop-card">
        <span class="cs-drop-icon"><Upload size={22} /></span>
        <strong>选择课表 / 成绩 / 备份 JSON</strong>
        <small>自动识别内容，替换已有记录前会请你确认</small>
        <input type="file" accept=".json,application/json" hidden onChange={onFile} />
      </label>

      <div class="cs-import-paste-bar">
        <button type="button" class="btn-text" aria-expanded={pasteOpen} onClick={() => setPasteOpen(v => !v)}>
          粘贴 JSON 文本 <ChevronDown size={14} style={{ transform: pasteOpen ? 'rotate(180deg)' : undefined }} />
        </button>
      </div>

      {pasteOpen && (
        <div class="cs-import-paste-box">
          <div class="field">
            <label for="cs-import-json">JSON 文本</label>
            <textarea id="cs-import-json" rows={5} value={text} onInput={e => setText((e.target as HTMLTextAreaElement).value)} placeholder='{"kbList":[...]} 或 {"courses":[...]}' />
          </div>
          <button type="button" class="btn primary full cs-submit" disabled={!text.trim()} onClick={() => handlePayload(text)}>
            解析并导入
          </button>
        </div>
      )}
    </div>
  )
}

export function TeachingLoginSheetContent({
  onLogin,
}: {
  onLogin: (account: string, password: string) => Promise<void>
}) {
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [showPwd, setShowPwd] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const submit = async (e: Event) => {
    e.preventDefault()
    if (!account.trim() || !password) return setErr('请输入学号与教务密码')
    setErr('')
    setBusy(true)
    try {
      await onLogin(account.trim(), password)
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : '登录失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form class="cs-form cs-teaching-login" onSubmit={submit} noValidate>
      <div class="cs-login-hero">
        <span class="cs-login-icon"><BrandLogo label="泥石" /></span>
        <div><strong>正方教务系统</strong><p>登录后同步个人课表，泥石不保存密码。</p></div>
      </div>
      {err && <p class="cs-error" role="alert">{err}</p>}
      <div class="field"><label>学号</label><input value={account} onInput={e => setAccount((e.target as HTMLInputElement).value)} placeholder="教务学号" autoComplete="username" /></div>
      <div class="field">
        <label>教务密码</label>
        <div class="pwd-field">
          <input type={showPwd ? 'text' : 'password'} value={password} onInput={e => setPassword((e.target as HTMLInputElement).value)} placeholder="请输入密码" autoComplete="current-password" />
          <button type="button" class="icon-circle" onClick={() => setShowPwd(v => !v)} aria-label={showPwd ? '隐藏密码' : '显示密码'}>
            {showPwd ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
      </div>
      <button type="submit" class="btn primary full cs-submit" disabled={busy}>
        {busy ? <><Loader2 size={17} class="spin" />正在登录并同步课表…</> : '登录并同步课表'}
      </button>
    </form>
  )
}

export function InstallGuideSheetContent({
  canNativeInstall,
  onNativeInstall,
}: {
  canNativeInstall: boolean
  onNativeInstall: () => void
}) {
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent)
  return (
    <div>
      {canNativeInstall && (
        <button type="button" class="btn primary full cs-install-btn" onClick={onNativeInstall}>
          <Download size={17} />一键安装到桌面
        </button>
      )}
      <div class="group-card">
        <div class="group-row">
          <span class="squircle"><Share size={18} /></span>
          <div class="body">
            <strong>{isIos ? 'iPhone / iPad（Safari）推荐步骤' : 'iPhone / iPad 安装方式'}</strong>
            <small>用 Safari 打开泥石 → 点底部中间「分享」图标 → 向上滑动选「添加到主屏幕」</small>
          </div>
        </div>
        <div class="group-row">
          <span class="squircle ok"><Smartphone size={18} /></span>
          <div class="body">
            <strong>Android（Chrome / Edge / 夸克）</strong>
            <small>点浏览器右上角菜单 → 选择「安装应用」或「添加到主屏幕」，即可全屏无地址栏启动</small>
          </div>
        </div>
      </div>
      <p class="cs-install-foot">
        安装后课表、成绩与取件码均支持完全离线秒开
      </p>
    </div>
  )
}

export function DemoSheetContent({
  onLogin,
  onClearDemo,
}: {
  onLogin: () => void
  onClearDemo: () => void
}) {
  return (
    <div>
      <div class="cs-demo-head">
        <span class="squircle lg"><FlaskConical size={22} /></span>
        <div>
          <strong class="cs-demo-title">当前处于示例体验数据</strong>
          <small class="cs-demo-sub">示例课表、作业与成绩仅作界面预览，登录后会自动替换为你的真实课表。</small>
        </div>
      </div>
      <div class="cs-demo-actions">
        <button type="button" class="btn primary full" onClick={onLogin}>立即登录教务替换示例</button>
        <button type="button" class="btn soft full" onClick={onClearDemo}>仅清空示例数据</button>
      </div>
    </div>
  )
}

export function AnnouncementSheetContent({ ann }: { ann: Announcement }) {
  return (
    <div>
      <div class="cs-ann-badge-row">
        <span class={`pill-badge ${ann.level === 'warn' ? 'warn' : ann.level === 'info' ? 'accent' : 'ok'}`}>
          {ann.version || '泥石公告'}
        </span>
      </div>
      <h3 class="cs-ann-title">{ann.title}</h3>
      <p class="cs-ann-body">
        {ann.content || ann.summary}
      </p>
    </div>
  )
}
