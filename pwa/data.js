import { DEFAULT_PERIODS, dateKey, addDays, monday, weekday, defaultTerm, defaultTermStart, weekOf } from './calendar.js'
import { parseCourses } from './import.js'
import { normalizeGrade } from './grades.js'


export const TYPES = ['作业', '笔记', '考点']
export const STORAGE_KEY = 'nishi.pwa.v2:' + (typeof location !== 'undefined' ? location.pathname.replace(/[^/]*$/, '') : '/')
export const BACKUP = 'nishi-pwa/1'

// Old builds saved synced parcels alongside handwritten entries. Never restore
// account-bound pickup codes from storage or from a previous JSON backup.
export function localParcels(value) {
  if (!Array.isArray(value)) return []
  return value.filter(item => item && typeof item.code === 'string'
    && (item.source == null || item.source === 'local')
    && !String(item.id || '').startsWith('tb:') && !String(item.id || '').startsWith('sf:')
    && !String(item.id || '').startsWith('pdd:') && !item.rawMeta)
}

export function normalizeElectricity(value) {
  const account = typeof value?.account === 'string' ? value.account.trim() : ''
  const threshold = Number(value?.threshold)
  const rooms = Array.isArray(value?.rooms) ? value.rooms.filter(room =>
    typeof room?.roomName === 'string' && room.roomName.trim() &&
    Number.isFinite(room.remainingKwh) && Number.isFinite(room.usedKwh) &&
    typeof room.isPoweredOn === 'boolean') : []
  return {
    account,
    rooms,
    fetchedAt: rooms.length && Number.isFinite(value?.fetchedAt) ? value.fetchedAt : 0,
    threshold: threshold >= 5 && threshold <= 50 && threshold % 5 === 0 ? threshold : 15,
  }
}

export function emptyState() {
  return {
    ...defaultTerm(),
    periods: DEFAULT_PERIODS,
    courses: [],
    notes: [],
    grades: [],
    exams: [],
    notices: { tasks: [], changes: [], notices: [], syncedAt: 0 },
    electricity: { account: '', rooms: [], fetchedAt: 0, threshold: 15 },
    parcels: [],
    doneTaskKeys: [],
    starredWater: '',
    starredWash: [],
    studentName: '',
    teachingAccount: '',
    academicVault: {},
    showWeekend: true,
    demo: false,
    onboarded: false,
  }
}


// 示例使用相对日期，首次打开时可以直接体验今日课表和待办。
export function exampleState(today = dateKey()) {
  const state = emptyState()
  state.termStart = addDays(monday(today), -42)
  const lessons = [
    ['高等数学（上）', '明理楼 A-201', '陈立群'],
    ['大学英语（三）', '明理楼 B-305', '黄晓梅'],
    ['数据结构', '明科楼 713', '韦国强'],
    ['线性代数', '明理楼 A-203', '陈立群'],
    ['大学物理（下）', '明理楼 B-207', '蒙志远'],
    ['离散数学', '明理楼 A-305', '覃海燕'],
    ['中国传统文化', '图书馆报告厅', '梁文静'],
    ['程序设计基础实验', '明科楼 512', '韦国强'],
    ['大学体育（三）', '北校区田径场', '李振华'],
  ]
  const days = [[0,1,2], [3,7,6], [2,5,4], [7,6,8], [4,3,1], [0,2,8], [1,5,7]]
  const weeks = Array.from({length: 16}, (_, i) => i + 1)
  days.forEach((day, d) => {
    if (d >= 5 && d + 1 !== weekday(today)) return
    day.forEach((i, index) => {
      const [name, place, teacher] = lessons[i]
      const startPeriod = [1, 3, 7][index]
      state.courses.push({ name, place, teacher, campus: '东校区', dayOfWeek: d + 1,
        startPeriod, endPeriod: startPeriod + 1, weeks, sample: true })
    })
  })
  state.notes = [
    { kind: '作业', course: '数据结构', content: '完成第 4 章二叉树习题', due: today },
    { kind: '作业', course: '大学英语（三）', content: '提交 Unit 5 英语作文', due: addDays(today, 1) },
    { kind: '笔记', course: '高等数学（上）', content: '复习极限的定义与两种常用求法', due: '' },
  ].map(note => ({ ...note, done: false, sample: true }))
  state.grades = [
    ['高等数学（上）', '88', 5, 3.8], ['数据结构', '94', 4, 4.4],
    ['大学英语（三）', '82', 3, 3.2], ['大学体育（三）', '通过', 1, null],
  ].map(([title, grade, credit, gradePoint]) => ({ title, grade, credit, gradePoint, sample: true }))
  return { ...state, demo: true }
}


export function withoutSamples(state) {
  if (!state.demo) return state
  const result = { ...state, demo: false }
  for (const key of ['courses', 'notes', 'grades']) {
    result[key] = state[key].filter(item => !item.sample)
  }
  return result
}


export function validDate(text) {
  return typeof text === 'string' && /^(19|20|21)\d\d-\d\d-\d\d$/.test(text)
    && Number.isFinite(Date.parse(text)) && addDays(text, 0) === text
}

function validTeachingTerm(value) {
  return Number.isInteger(value?.xnm) && value.xnm >= 2000 && value.xnm <= 2099 && [1, 2, 3].includes(value.term)
}

// 登录与手动同步共用。没有有效课表时保留本地课程、周次和学期设置。
export function teachingScheduleUpdate(state, schedule, scheduleError = '', today = dateKey()) {
  if (scheduleError || !schedule?.courses?.length || !validTeachingTerm(schedule)) {
    return { error: scheduleError || '未读取到有效课表，请重试或切换学期', patch: null, week: null }
  }
  const { xnm, term, courses } = schedule
  const sameTerm = state.teachingTerm?.xnm === xnm && state.teachingTerm.term === term
  const validWeek = n => Number.isInteger(n) && n >= 1 && n <= 30
  const reportedWeek = validWeek(schedule.currentWeek) ? schedule.currentWeek : 0
  // For a same-term sync the server's estimated calendar and length never
  // replace the user's own Monday and length (flags with termMetadataEstimated);
  // courses meeting in a later week still extend the term below. Responses
  // without the flag carry an explicit calendar, or none at all, and keep the
  // previous behavior for first imports and term switches. `keepLocal` only
  // matters when the server actually supplies valid values.
  const explicitStart = validDate(schedule.termStart) ? monday(schedule.termStart) : ''
  const keepLocal = sameTerm && schedule.termMetadataEstimated === true
  const termStart = explicitStart && !keepLocal ? explicitStart
    : reportedWeek ? addDays(monday(today), -7 * (reportedWeek - 1))
      : sameTerm ? state.termStart : defaultTermStart(schedule)
  const baseWeeks = validWeek(schedule.weekCount) && !keepLocal ? schedule.weekCount
    : sameTerm ? state.weekCount : 18
  const weekCount = courses.reduce((max, c) => Math.max(max, ...c.weeks), Math.max(reportedWeek, baseWeeks))
  const patch = { courses, teachingTerm: { xnm, term }, termStart, weekCount }
  return { error: '', patch, week: currentWeek(patch, today) }
}


export function validateTerm({ termStart, weekCount, periods, courses }) {
  if (!validDate(termStart) || weekday(termStart) !== 1) throw new Error('请选择第一周的周一')
  if (!Number.isInteger(weekCount) || weekCount < 1 || weekCount > 30) throw new Error('学期长度应为 1 到 30 周')
  if (courses.some(c => c.weeks.some(w => w > weekCount))) throw new Error('有课程超出学期范围，请先调整课程周次或增加学期周数')
  if (!Array.isArray(periods) || periods.length !== DEFAULT_PERIODS.length) throw new Error('请填写完整的 13 节作息')
  let last = ''
  for (const [i, period] of periods.entries()) {
    const time = /^([01]\d|2[0-3]):[0-5]\d$/
    if (!time.test(period?.start) || !time.test(period?.end) || period.start < last || period.end <= period.start) {
      throw new Error(`请检查第${i + 1}节的起止时间，各节不能重叠`)
    }
    last = period.end
  }
}


export function normalizeNote(input) {
  if (!input || typeof input !== 'object') throw new Error('请检查笔记内容、类型和日期')
  const { kind, content, course, due, done } = input
  if (!TYPES.includes(kind) || typeof content !== 'string' || !content.trim() ||
      typeof course !== 'string' || typeof done !== 'boolean' || (due !== '' && !validDate(due))) {
    throw new Error('请检查笔记内容、类型和日期')
  }
  return { kind, content: content.trim(), course: course.trim(), due, done }
}


const list = value => Array.isArray(value) ? value : []
const text = value => typeof value === 'string' ? value : ''
const validKey = value => Boolean(text(value).trim())

// Optional older snapshots can be missing entire sections or individual
// fields. Views should always see arrays and renderable, scalar values.
export function normalizeExams(value) {
  return list(value).filter(ex => validKey(ex?.course)).map(ex => ({
    course: ex.course.trim(),
    time: text(ex.time),
    place: text(ex.place),
    campus: text(ex.campus),
    seat: Number.isFinite(ex.seat) ? String(ex.seat) : text(ex.seat),
    examName: text(ex.examName),
  }))
}

export function normalizeNotices(value) {
  const strings = (row, fields) => Object.fromEntries(fields.map(key => [key, text(row[key])]))
  const integer = n => Number.isInteger(n) ? n : null
  return {
    tasks: list(value?.tasks).filter(t => validKey(t?.key)).map(t => ({
      ...strings(t, ['key', 'kind', 'courseName', 'title', 'deadline', 'timeText', 'url']),
      notSubmitted: t.notSubmitted === true,
      reminderCount: integer(t.reminderCount) ?? 1,
    })),
    changes: list(value?.changes).filter(c => validKey(c?.noticeId)).map(c => ({
      ...strings(c, ['noticeId', 'kind', 'kindLabel', 'courseName', 'place', 'excerpt', 'timeText']),
      toDay: integer(c.toDay), toStartPeriod: integer(c.toStartPeriod), toEndPeriod: integer(c.toEndPeriod),
    })),
    notices: list(value?.notices).filter(n => validKey(n?.id)).map(n => ({
      ...strings(n, ['id', 'title', 'content', 'sender', 'timeText', 'category', 'deadline',
        'attachmentName', 'attachmentUrl', 'attachmentKind']),
      unread: n.unread === true,
    })),
    syncedAt: Number.isFinite(value?.syncedAt) ? value.syncedAt : 0,
  }
}

function normalizeCourse(item) {
  const blocks = parseCourses({ courses: [item] })
  if (blocks.length !== 1) throw new Error('备份中的课程格式异常')
  return blocks[0]
}

// Hidden vault rows must only contain the scalar values the app writes.
// Lenient parsers would otherwise turn booleans, arrays or objects into
// apparently valid courses and grades. Missing optional fields and legacy
// unmarked rows stay valid; deleted fields may be null/undefined.
const absent = value => value === undefined || value === null
const scalar = value => absent(value) || typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))
const intRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max

function intText(value, min, max) {
  if (typeof value === 'number') return intRange(value, min, max)
  return typeof value === 'string' && /^\d+$/.test(value.trim()) && intRange(Number(value), min, max)
}

function strictVaultCourse(row) {
  if (typeof row.name !== 'string' || !row.name.trim() ||
      !intText(row.dayOfWeek, 1, 7) ||
      !intText(row.startPeriod, 1, DEFAULT_PERIODS.length) ||
      !intText(row.endPeriod, 1, DEFAULT_PERIODS.length) ||
      !['place', 'teacher', 'campus', 'weeksText'].every(key => scalar(row[key]))) {
    throw new Error('备份中的课程格式异常')
  }
  const { weeks } = row
  if (Array.isArray(weeks)) {
    if (!weeks.every(week => intText(week, 1, 30))) throw new Error('备份中的课程格式异常')
  } else if (!scalar(weeks)) {
    throw new Error('备份中的课程格式异常')
  }
}

function strictVaultGrade(row) {
  if (typeof row.title !== 'string' || !row.title.trim() ||
      // normalizeGrade would stringify a boolean or array ("true", "2");
      // numeric scores and numeric/blank text remain supported.
      !scalar(row.grade) ||
      !['credit', 'gradePoint'].every(key => scalar(row[key]))) {
    throw new Error('成绩记录格式异常')
  }
}

const VAULT_DAMAGED = '备份中其他账号的本地记录已损坏，为避免覆盖本机保存的手工课表和成绩，本次未导入。'

// Validates one raw vault row for its collection before it is parsed.
const vaultChecks = { courses: strictVaultCourse, grades: strictVaultGrade }
function checkVaultRow(row, field) {
  if (!row || typeof row !== 'object' || Array.isArray(row) ||
      row.sample === true || (row.source !== undefined && row.source !== 'manual')) {
    throw new Error(VAULT_DAMAGED)
  }
  vaultChecks[field](row)
}

// Single pass over the raw hidden vault. An explicit import is atomic: any
// damaged entry or row throws before a state change. Startup salvages valid
// rows and reports damage so the original storage entry is not overwritten.
// The message never includes an account key.
function readVault(raw, onDamage) {
  const reject = () => {
    if (!onDamage) throw new Error(VAULT_DAMAGED)
    onDamage()
  }
  if (raw === undefined) return {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    reject()
    return {}
  }
  const kept = []
  for (const [account, entry] of Object.entries(raw)) {
    if (!account || account.length > 120 || !entry || typeof entry !== 'object' || Array.isArray(entry)) {
      reject()
      continue
    }
    const parsed = { courses: [], grades: [] }
    for (const field of ['courses', 'grades']) {
      const items = entry[field]
      if (!Array.isArray(items)) {
        reject()
        continue
      }
      for (const item of items) {
        try {
          checkVaultRow(item, field)
          const row = (field === 'courses' ? normalizeCourse : normalizeGrade)(item)
          if (item.source === 'manual') row.source = 'manual'
          parsed[field].push(row)
        } catch { reject() }
      }
    }
    kept.push([account, parsed])
  }
  return Object.fromEntries(kept)
}

// Top-level records. Startup may salvage valid rows and reports damage so the
// original storage entry is not overwritten; explicit restore throws.
function readRecords(raw, onDamage) {
  const records = (items, normalize) => {
    if (items !== undefined && !Array.isArray(items)) {
      if (!onDamage) throw new Error('备份中的记录格式异常')
      onDamage()
    }
    const rows = []
    for (const item of list(items)) {
      try {
        const row = normalize(item)
        if (normalize !== normalizeNote && (item.source === 'manual' || item.source === 'teaching')) {
          row.source = item.source
        }
        if (onDamage && item.sample === true) row.sample = true
        rows.push(row)
      } catch (error) {
        if (!onDamage) throw error
        onDamage()
      }
    }
    return rows
  }
  return {
    courses: records(raw.courses, normalizeCourse),
    grades: records(raw.grades, normalizeGrade),
    notes: records(raw.notes, normalizeNote),
    academicVault: readVault(raw.academicVault, onDamage),
    ...(validTeachingTerm(raw.teachingTerm) && { teachingTerm: { xnm: raw.teachingTerm.xnm, term: raw.teachingTerm.term } }),
    exams: normalizeExams(raw.exams),
    notices: normalizeNotices(raw.notices),
    electricity: normalizeElectricity(raw.electricity),
    parcels: localParcels(raw.parcels),
    doneTaskKeys: Array.isArray(raw.doneTaskKeys) ? raw.doneTaskKeys.filter(k => typeof k === 'string') : [],
    starredWater: typeof raw.starredWater === 'string' ? raw.starredWater : '',
    starredWash: list(raw.starredWash).filter(Number.isFinite),
    studentName: typeof raw.studentName === 'string' ? raw.studentName : '',
    teachingAccount: typeof raw.teachingAccount === 'string' ? raw.teachingAccount.trim() : '',
    showWeekend: typeof raw.showWeekend === 'boolean' ? raw.showWeekend : true,
  }
}

function readPeriods(value) {
  return list(value).map(p => ({ start: text(p?.start), end: text(p?.end) }))
}

export function readStoredState(raw, onDamage = () => {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('本地缓存格式异常')
  const base = emptyState()
  const data = readRecords(raw, onDamage)
  const lostRows = (saved, recovered) => saved !== undefined &&
    (!Array.isArray(saved) || saved.length !== recovered.length)
  if (raw.notices !== undefined &&
      (!raw.notices || typeof raw.notices !== 'object' || Array.isArray(raw.notices))) onDamage()
  if (lostRows(raw.exams, data.exams) ||
      ['tasks', 'changes', 'notices'].some(key => lostRows(raw.notices?.[key], data.notices[key]))) {
    onDamage()
  }
  const termStart = validDate(raw.termStart) && weekday(raw.termStart) === 1 ? raw.termStart : base.termStart
  const count = Number.isInteger(raw.weekCount) && raw.weekCount >= 1 && raw.weekCount <= 30
    ? raw.weekCount : base.weekCount
  if ((raw.termStart !== undefined && termStart !== raw.termStart) ||
      (raw.weekCount !== undefined && count !== raw.weekCount)) onDamage()
  const weekCount = data.courses.reduce((max, c) => Math.max(max, ...c.weeks), count)
  let periods = base.periods
  if (raw.periods !== undefined) {
    try {
      const saved = readPeriods(raw.periods)
      validateTerm({ termStart, weekCount, periods: saved, courses: data.courses })
      periods = saved
    } catch { onDamage() }
  }
  return {
    ...data, termStart, weekCount, periods,
    demo: raw.demo === true,
    onboarded: raw.onboarded === true,
  }
}

// 导入时只选取已知字段。完整备份保留原有顺序和同一门课的独立记录。
export function restore(raw) {
  if (raw?.format !== BACKUP || !['courses','notes','grades','periods'].every(k => Array.isArray(raw[k]))) {
    throw new Error('请选择由泥石网页版导出的 JSON 备份')
  }
  const state = {
    ...readRecords(raw),
    termStart: raw.termStart, weekCount: raw.weekCount, periods: readPeriods(raw.periods),
    demo: false,
    onboarded: true,
  }
  validateTerm(state)
  return state
}


export function currentWeek(state, today = dateKey()) {
  return Math.max(1, Math.min(state.weekCount, weekOf(state.termStart, today)))
}
