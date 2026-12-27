import { BrandLogo } from '../components/BrandLogo'
import { useState } from 'preact/hooks'
import {
  BookOpen, Calendar, Clock, Download, FlaskConical, Loader2, MapPin,
  Pencil, Plus, Share, Smartphone, Trash2, Upload, User,
} from 'lucide-preact'
import { formatWeeks, parseCourses, parseGrades, parseWeeks } from '../../import.js'
import { normalizeGrade } from '../../grades.js'
import { BACKUP, TYPES, normalizeNote, restore, validateTerm } from '../../data.js'
import type { CourseColor } from '../theme'
import type { Announcement, AppState, CourseBlock, CourseNote, GradeRecord } from '../types'

const DAYS = '一二三四五六日'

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
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 18 }}>
        <div
          style={{
            width: 52, height: 52, borderRadius: 16, flexShrink: 0,
            background: color.bg, color: color.title,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <BookOpen size={24} />
        </div>
        <div style={{ minWidth: 0 }}>
          <h3 style={{ margin: 0, fontSize: 19, fontWeight: 600 }}>{course.name}</h3>
          <p style={{ margin: '3px 0 0', fontSize: 13, color: 'var(--ink-mid)' }}>
            星期{DAYS[course.dayOfWeek - 1]} · 第 {course.startPeriod}–{course.endPeriod} 节{pStart ? ` (${pStart}–${pEnd})` : ''}
          </p>
        </div>
      </div>

      <div class="group-card" style={{ marginBottom: 16 }}>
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
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink-muted)', marginBottom: 8 }}>相关笔记与作业</div>
          <div class="group-card">
            {notes.map((n, i) => (
              <div key={i} class="group-row" style={{ padding: '10px 14px' }}>
                <span class="pill-badge accent">{n.kind}</span>
                <div class="body"><strong style={{ fontSize: 13.5, fontWeight: 500 }}>{n.content}</strong></div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <button type="button" class="btn soft" onClick={onAddNote}><Plus size={16} />记笔记</button>
        <button type="button" class="btn primary" onClick={onEdit}><Pencil size={15} />编辑课程</button>
      </div>
      <button type="button" class="btn danger full" style={{ marginTop: 10 }} onClick={onDelete}>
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
    <form onSubmit={submit} noValidate>
      {err && <p style={{ color: 'var(--danger)', fontSize: 13, marginTop: 0 }}>{err}</p>}
      <div class="field">
        <label>课程名称</label>
        <input value={name} onInput={e => setName((e.target as HTMLInputElement).value)} placeholder="如：数据结构" />
      </div>
      <div class="field-grid">
        <div class="field"><label>教室地点</label><input value={place} onInput={e => setPlace((e.target as HTMLInputElement).value)} placeholder="如：明科楼 713" /></div>
        <div class="field"><label>任课教师</label><input value={teacher} onInput={e => setTeacher((e.target as HTMLInputElement).value)} placeholder="选填" /></div>
      </div>
      <div class="field-grid three">
        <div class="field">
          <label>星期</label>
          <select value={dayOfWeek} onChange={e => setDayOfWeek(Number((e.target as HTMLSelectElement).value))}>
            {Array.from(DAYS).map((d, i) => <option key={i} value={i + 1}>星期{d}</option>)}
          </select>
        </div>
        <div class="field">
          <label>开始节</label>
          <select value={startPeriod} onChange={e => { const v = Number((e.target as HTMLSelectElement).value); setStartPeriod(v); if (endPeriod < v) setEndPeriod(v) }}>
            {Array.from({ length: 13 }, (_, i) => i + 1).map(p => <option key={p} value={p}>第 {p} 节</option>)}
          </select>
        </div>
        <div class="field">
          <label>结束节</label>
          <select value={endPeriod} onChange={e => setEndPeriod(Number((e.target as HTMLSelectElement).value))}>
            {Array.from({ length: 13 }, (_, i) => i + 1).map(p => <option key={p} value={p}>第 {p} 节</option>)}
          </select>
        </div>
      </div>
      <div class="field-grid">
        <div class="field"><label>周次（如 1-16、1-15(单)）</label><input value={weeksText} onInput={e => setWeeksText((e.target as HTMLInputElement).value)} /></div>
        <div class="field"><label>校区</label><input value={campus} onInput={e => setCampus((e.target as HTMLInputElement).value)} placeholder="东校区 / 西校区" /></div>
      </div>
      <button type="submit" class="btn primary full" style={{ marginTop: 6 }}>保存课程</button>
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
    <form onSubmit={submit} noValidate>
      {err && <p style={{ color: 'var(--danger)', fontSize: 13, marginTop: 0 }}>{err}</p>}
      <div class="field-grid">
        <div class="field">
          <label>类型</label>
          <select value={kind} onChange={e => setKind((e.target as HTMLSelectElement).value as CourseNote['kind'])}>
            {TYPES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div class="field">
          <label>截止日期（选填）</label>
          <input type="date" value={due} onInput={e => setDue((e.target as HTMLInputElement).value)} />
        </div>
      </div>
      <div class="field">
        <label>关联课程（选填）</label>
        <input list="course-list-dl" value={course} onInput={e => setCourse((e.target as HTMLInputElement).value)} placeholder="选择或输入课程名" />
        <datalist id="course-list-dl">
          {courseNames.map(c => <option key={c} value={c} />)}
        </datalist>
      </div>
      <div class="field">
        <label>内容</label>
        <textarea rows={3} value={content} onInput={e => setContent((e.target as HTMLTextAreaElement).value)} placeholder="记录作业要求、课堂重点或复习考点…" />
      </div>
      <button type="submit" class="btn primary full">保存记录</button>
      {onDelete && (
        <button type="button" class="btn danger full" style={{ marginTop: 10 }} onClick={onDelete}>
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
    <form onSubmit={submit} noValidate>
      {err && <p style={{ color: 'var(--danger)', fontSize: 13, marginTop: 0 }}>{err}</p>}
      <div class="field"><label>课程名称</label><input value={title} onInput={e => setTitle((e.target as HTMLInputElement).value)} placeholder="如：高等数学（上）" /></div>
      <div class="field-grid three">
        <div class="field"><label>成绩</label><input value={grade} onInput={e => setGrade((e.target as HTMLInputElement).value)} placeholder="92 或 优秀" /></div>
        <div class="field"><label>学分</label><input type="number" step="0.5" value={credit} onInput={e => setCredit((e.target as HTMLInputElement).value)} placeholder="4" /></div>
        <div class="field"><label>绩点(选填)</label><input type="number" step="0.1" value={gradePoint} onInput={e => setGradePoint((e.target as HTMLInputElement).value)} placeholder="4.2" /></div>
      </div>
      <button type="submit" class="btn primary full">保存成绩</button>
      {onDelete && (
        <button type="button" class="btn danger full" style={{ marginTop: 10 }} onClick={onDelete}>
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
    <form onSubmit={submit} noValidate>
      {err && <p style={{ color: 'var(--danger)', fontSize: 13, marginTop: 0 }}>{err}</p>}
      <div class="field-grid">
        <div class="field"><label>第一周周一日期</label><input type="date" value={termStart} onInput={e => setTermStart((e.target as HTMLInputElement).value)} /></div>
        <div class="field"><label>学期总周数 (1–30)</label><input type="number" min={1} max={30} value={weekCount} onInput={e => setWeekCount(Number((e.target as HTMLInputElement).value))} /></div>
      </div>
      <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink-mid)', margin: '10px 0 8px', display: 'flex', alignItems: 'center', gap: 6 }}>
        <Clock size={14} />13 节上课作息时间
      </div>
      <div style={{ display: 'grid', gap: 6, maxHeight: 240, overflowY: 'auto', paddingRight: 4, marginBottom: 14 }}>
        {periods.map((p, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: '52px 1fr 1fr', gap: 8, alignItems: 'center' }}>
            <span style={{ fontSize: 12.5, color: 'var(--ink-mid)' }}>第 {i + 1} 节</span>
            <input class="inp" style={{ padding: '7px 9px', fontSize: 13 }} value={p.start} onInput={e => updatePeriod(i, 'start', (e.target as HTMLInputElement).value)} />
            <input class="inp" style={{ padding: '7px 9px', fontSize: 13 }} value={p.end} onInput={e => updatePeriod(i, 'end', (e.target as HTMLInputElement).value)} />
          </div>
        ))}
      </div>
      <button type="submit" class="btn primary full">保存学期与作息</button>
    </form>
  )
}

export function ImportSheetContent({
  onImportCourses,
  onImportGrades,
  onRestoreBackup,
}: {
  onImportCourses: (courses: CourseBlock[]) => void
  onImportGrades: (grades: GradeRecord[]) => void
  onRestoreBackup: (next: AppState) => void
}) {
  const [text, setText] = useState('')
  const [err, setErr] = useState('')

  const handlePayload = (rawText: string) => {
    setErr('')
    try {
      const parsed = JSON.parse(rawText)
      if (parsed?.format === BACKUP) {
        const restored = restore(parsed) as AppState
        return onRestoreBackup(restored)
      }
      try {
        const courses = parseCourses(parsed) as CourseBlock[]
        return onImportCourses(courses)
      } catch {
        const grades = parseGrades(parsed) as GradeRecord[]
        return onImportGrades(grades)
      }
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : '无法识别该 JSON 内容，请确认是课表、成绩或泥石备份')
    }
  }

  const onFile = async (e: Event) => {
    const file = (e.target as HTMLInputElement).files?.[0]
    if (!file) return
    const content = await file.text()
    setText(content)
    handlePayload(content)
  }

  return (
    <div>
      <p style={{ margin: '0 0 12px', fontSize: 13.5, color: 'var(--ink-mid)' }}>
        自动识别泥石完整备份、泥石 courses JSON、新版正方教务 <code>kbList</code> 课表或成绩 JSON。
      </p>
      {err && <p style={{ color: 'var(--danger)', fontSize: 13 }}>{err}</p>}
      <label class="btn soft full" style={{ marginBottom: 12, cursor: 'pointer' }}>
        <Upload size={16} />选择本地 JSON 文件
        <input type="file" accept="application/json,.json,.txt" hidden onChange={onFile} />
      </label>
      <div class="field">
        <label>或直接粘贴 JSON 文本</label>
        <textarea rows={5} value={text} onInput={e => setText((e.target as HTMLTextAreaElement).value)} placeholder='{"kbList":[...]} 或 {"courses":[...]}' />
      </div>
      <button type="button" class="btn primary full" disabled={!text.trim()} onClick={() => handlePayload(text)}>
        解析并导入
      </button>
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
    <form onSubmit={submit} noValidate>
      <div class="service-heading">
        <BrandLogo label="泥石" />
        <div><strong>正方教务系统</strong><p>登录后同步个人课表，泥石不保存密码。</p></div>
      </div>
      {err && <p style={{ color: 'var(--danger)', fontSize: 13 }}>{err}</p>}
      <div class="field"><label>学号</label><input value={account} onInput={e => setAccount((e.target as HTMLInputElement).value)} placeholder="教务学号" /></div>
      <div class="field"><label>教务密码</label><input type="password" value={password} onInput={e => setPassword((e.target as HTMLInputElement).value)} placeholder="请输入密码" /></div>
      <button type="submit" class="btn ice full" disabled={busy}>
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
        <button type="button" class="btn ice full" style={{ marginBottom: 14 }} onClick={onNativeInstall}>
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
      <p style={{ marginTop: 12, fontSize: 12.5, color: 'var(--ink-muted)', textAlign: 'center' }}>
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
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
        <span class="squircle lg"><FlaskConical size={22} /></span>
        <div>
          <strong style={{ display: 'block', fontSize: 16 }}>当前处于示例体验数据</strong>
          <small style={{ color: 'var(--ink-mid)' }}>示例课表、作业与成绩仅作界面预览，登录后会自动替换为你的真实课表。</small>
        </div>
      </div>
      <div style={{ display: 'grid', gap: 10 }}>
        <button type="button" class="btn ice full" onClick={onLogin}>立即登录教务替换示例</button>
        <button type="button" class="btn soft full" onClick={onClearDemo}>仅清空示例数据</button>
      </div>
    </div>
  )
}

export function AnnouncementSheetContent({ ann }: { ann: Announcement }) {
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <span class={`pill-badge ${ann.level === 'warn' ? 'warn' : ann.level === 'info' ? 'accent' : 'ok'}`}>
          {ann.version || '泥石公告'}
        </span>
      </div>
      <h3 style={{ margin: '0 0 10px', fontSize: 18 }}>{ann.title}</h3>
      <p style={{ margin: 0, fontSize: 14.5, color: 'var(--ink-mid)', whiteSpace: 'pre-wrap', lineHeight: 1.68 }}>
        {ann.content || ann.summary}
      </p>
    </div>
  )
}
