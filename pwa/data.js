import { DEFAULT_PERIODS, dateKey, addDays, monday, weekday, defaultTerm, defaultTermStart, weekOf } from './calendar.js'
import { parseCourses } from './import.js'
import { normalizeGrade } from './grades.js'
import { normalizeAcademicVault } from './server/academicState.mjs'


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
  const termStart = validDate(schedule.termStart) ? monday(schedule.termStart)
    : reportedWeek ? addDays(monday(today), -7 * (reportedWeek - 1))
      : sameTerm ? state.termStart : defaultTermStart(schedule)
  const baseWeeks = validWeek(schedule.weekCount) ? schedule.weekCount : sameTerm ? state.weekCount : 18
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
  const { kind, content, course, due, done } = input
  if (!TYPES.includes(kind) || typeof content !== 'string' || !content.trim() ||
      typeof course !== 'string' || typeof done !== 'boolean' || (due !== '' && !validDate(due))) {
    throw new Error('请检查笔记内容、类型和日期')
  }
  return { kind, content: content.trim(), course: course.trim(), due, done }
}


// 导入时只选取已知字段。完整备份保留原有顺序和同一门课的独立记录。
export function restore(raw) {
  if (raw?.format !== BACKUP || !['courses','notes','grades','periods'].every(k => Array.isArray(raw[k]))) {
    throw new Error('请选择由泥石网页版导出的 JSON 备份')
  }
  const { termStart, weekCount } = raw
  const state = {
    termStart, weekCount, periods: raw.periods.map(({ start, end }) => ({ start, end })),
    ...(validTeachingTerm(raw.teachingTerm) && { teachingTerm: { xnm: raw.teachingTerm.xnm, term: raw.teachingTerm.term } }),
    courses: raw.courses.map(c => {
      const blocks = parseCourses({ courses: [c] })
      if (blocks.length !== 1) throw new Error('备份中的课程格式异常')
      const block = blocks[0]
      return c?.source === 'teaching' || c?.source === 'manual'
        ? { ...block, source: c.source }
        : block
    }),
    notes: raw.notes.map(normalizeNote),
    grades: raw.grades.map(g => {
      const grade = normalizeGrade(g)
      return g?.source === 'teaching' || g?.source === 'manual'
        ? { ...grade, source: g.source }
        : grade
    }),
    exams: Array.isArray(raw.exams) ? raw.exams : [],
    notices: raw.notices && typeof raw.notices === 'object'
      ? raw.notices : { tasks: [], changes: [], notices: [], syncedAt: 0 },
    electricity: normalizeElectricity(raw.electricity),
    parcels: localParcels(raw.parcels),
    doneTaskKeys: Array.isArray(raw.doneTaskKeys) ? raw.doneTaskKeys.filter(k => typeof k === 'string') : [],
    starredWater: typeof raw.starredWater === 'string' ? raw.starredWater : '',
    starredWash: Array.isArray(raw.starredWash) ? raw.starredWash : [],
    studentName: typeof raw.studentName === 'string' ? raw.studentName : '',
    teachingAccount: typeof raw.teachingAccount === 'string' ? raw.teachingAccount.trim() : '',
    academicVault: normalizeAcademicVault(raw.academicVault),
    showWeekend: typeof raw.showWeekend === 'boolean' ? raw.showWeekend : true,
    demo: false,
    onboarded: true,
  }
  validateTerm(state)
  return state
}


export function currentWeek(state, today = dateKey()) {
  return Math.max(1, Math.min(state.weekCount, weekOf(state.termStart, today)))
}
