// Pure local learning model. No session identifiers, web portal or transport dependency.
export class StudyEntry {
  id: number = 0
  kind: string = 'task'
  course: string = ''
  body: string = ''
  due: string = ''
  done: boolean = false
  term: string = ''
  grade: string = ''
  credit: string = ''
  point: string = ''
  editedAt: number = 0
  // New, optional-in-storage fields. Older records load without an alarm or image.
  alarmAt: number = 0
  alarmId: number = -1
  photo: string = ''
  photos: string[] = []
}

export class StudyBook {
  storageScope?: number
  schema: number = 1
  revision: number = 0
  nextId: number = 1
  nickname: string = ''
  hideCompleted: boolean = false
  entries: StudyEntry[] = []
}

export class StudyCounts {
  openTasks: number = 0
  doneTasks: number = 0
  overdue: number = 0
  dueToday: number = 0
  noteCount: number = 0
  gradeCount: number = 0
  nextTask: string = ''
}

export class GradeSummary {
  totalCredits: number = 0
  count: number = 0
  passed: number = 0
  weightedScore: string = '—'
  weightedPoint: string = '—'
}

function pad(value: number): string {
  return value < 10 ? '0' + value.toString() : value.toString()
}

export function localDay(offset: number = 0, now: Date = new Date()): string {
  // Advance the calendar date, not a fixed 24-hour interval.
  const d: Date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12)
  return d.getFullYear().toString() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
}

export function validDay(value: string): boolean {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return false
  const y: number = Number(value.slice(0, 4))
  const m: number = Number(value.slice(5, 7))
  const d: number = Number(value.slice(8, 10))
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return false
  const date: Date = new Date(y, m - 1, d, 12)
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d
}

export function dayLabel(due: string, today: string): string {
  if (due === '') return '未设截止日'
  if (due === today) return '今天截止'
  const date: string = due.slice(0, 4) === today.slice(0, 4) ? due.slice(5) : due
  return due < today ? date + ' 已逾期' : date + ' 截止'
}

export function typeLabel(kind: string): string {
  if (kind === 'task') return '作业'
  if (kind === 'focus') return '考点'
  if (kind === 'grade') return '成绩'
  return '笔记'
}

export function copyEntry(entry: StudyEntry): StudyEntry {
  const row: StudyEntry = new StudyEntry()
  row.id = entry.id
  row.kind = entry.kind
  row.course = entry.course
  row.body = entry.body
  row.due = entry.due
  row.done = entry.done
  row.term = entry.term
  row.grade = entry.grade
  row.credit = entry.credit
  row.point = entry.point
  row.editedAt = entry.editedAt
  row.alarmAt = entry.alarmAt ?? 0
  row.alarmId = entry.alarmId ?? -1
  setPhotoRefs(row, photoRefs(entry))
  return row
}

function decimal(value: string, maximum: number): boolean {
  return /^[0-9]{1,3}(\.[0-9]{1,2})?$/.test(value) && Number(value) <= maximum
}

function labelGrade(value: string): boolean {
  return ['优秀', '良好', '中等', '及格', '不及格', '通过', '未通过', '不通过', '合格', '不合格'].includes(value)
}

export function validPhotoName(name: string): boolean {
  return /^nishi-note-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.jpg$/i.test(name)
}

export const COURSE_NOTE_PHOTOS_LIMIT: number = 12

export function photoRefs(row: StudyEntry): string[] {
  const files: string[] = (row.photos ?? []).slice()
  if (row.photo !== undefined && row.photo !== '' && !files.includes(row.photo)) files.unshift(row.photo)
  return files
}

export function setPhotoRefs(row: StudyEntry, files: string[]): void {
  row.photos = files.slice()
  row.photo = row.photos.length ? row.photos[0] : ''
}

export function courseNotes(book: StudyBook, name: string): StudyEntry[] {
  if (name === '') return []
  return book.entries.filter((row: StudyEntry): boolean => row.course === name && row.kind !== 'grade')
    .sort((a: StudyEntry, b: StudyEntry): number =>
      Number(a.done || a.alarmAt === 0) - Number(b.done || b.alarmAt === 0) ||
      (a.alarmAt || Number.MAX_SAFE_INTEGER) - (b.alarmAt || Number.MAX_SAFE_INTEGER) ||
      b.editedAt - a.editedAt)
}

export function quickCourseAlarm(choice: number, now: number = Date.now()): number {
  const target: Date = new Date(now)
  if (choice === 1 || choice === 2) {
    target.setDate(target.getDate() + choice)
    target.setHours(8, 0, 0, 0)
  } else {
    target.setHours(20, 0, 0, 0)
    if (choice === 3) {
      target.setDate(target.getDate() + (7 - target.getDay()) % 7)
      if (target.getTime() <= now) target.setDate(target.getDate() + 7)
    } else if (target.getTime() <= now) {
      target.setDate(target.getDate() + 1)
    }
  }
  return target.getTime()
}

export function alarmText(at: number): string {
  if (at === 0) return ''
  const date: Date = new Date(at)
  return localDay(0, date) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
}

// Calendar reminders use the handset's local time, unlike UTC+8 portal stamps.
export function parseAlarm(value: string): number {
  const text: string = value.trim()
  if (text === '') return 0
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text) || !validDay(text.slice(0, 10))) {
    throw new Error('INVALID_ALARM')
  }
  const date: Date = new Date(Number(text.slice(0, 4)), Number(text.slice(5, 7)) - 1, Number(text.slice(8, 10)),
    Number(text.slice(11, 13)), Number(text.slice(14, 16)))
  if (alarmText(date.getTime()) !== text || date.getTime() <= 0) throw new Error('INVALID_ALARM')
  return date.getTime()
}

export function validateEntry(row: StudyEntry): string {
  if (typeof row.photo !== 'string' || !Array.isArray(row.photos)) return '图片无效'
  const photos: string[] = photoRefs(row)
  if (photos.length > COURSE_NOTE_PHOTOS_LIMIT || new Set<string>(photos).size !== photos.length ||
    photos.some((name: string): boolean => typeof name !== 'string' || !validPhotoName(name))) return '图片无效'
  if (!Number.isSafeInteger(row.alarmAt) || row.alarmAt < 0 || row.alarmAt > 7300000000000 ||
    !Number.isSafeInteger(row.alarmId) || row.alarmId < -1 || (row.alarmAt === 0 && row.alarmId !== -1)) return '提醒数据无效'
  if (row.kind === 'grade' && row.alarmAt !== 0) return '该记录不能设置提醒'
  if (row.done && row.alarmId >= 0) return '已完成的笔记不能包含有效提醒'
  if (row.kind === 'grade' && row.photo !== '') return '成绩不支持图片'
  if (!['task', 'note', 'focus', 'grade'].includes(row.kind)) return '请选择有效类型'
  if (row.course.trim().length > 60) return '课程名不能超过 60 字'
  if (row.kind === 'grade') {
    if (row.course.trim() === '') return '请填写课程名'
    if (row.term.trim().length > 24) return '学期不能超过 24 字'
    if (!decimal(row.grade.trim(), 100) && !labelGrade(row.grade.trim())) {
      return '请填写 0–100 分或等级，如优秀、良好、通过'
    }
    if (!decimal(row.credit.trim(), 100)) return '请填写 0–100 的学分，最多两位小数'
    if (row.point.trim() !== '' && !decimal(row.point.trim(), 10)) return '请填写 0–10 的绩点，或留空'
    if (row.body !== '' || row.due !== '' || row.done) return '成绩记录含有不匹配的内容'
  } else {
    if (row.body.trim() === '' && photos.length === 0) return '请填写' + typeLabel(row.kind) + '内容'
    if (row.body.length > 2000) return '内容不能超过 2,000 字'
    if (row.due !== '' && !validDay(row.due)) return '日期格式为 YYYY-MM-DD，请检查年月日'
    if (row.kind !== 'task' && row.due !== '') return '笔记不能包含作业截止日期'
    if (row.term !== '' || row.grade !== '' || row.credit !== '' || row.point !== '') return '笔记含有不匹配的成绩'
  }
  return ''
}

function validId(n: number): boolean {
  return Number.isSafeInteger(n) && n > 0 && n < Number.MAX_SAFE_INTEGER
}

function checkRow(row: StudyEntry): boolean {
  if (!row || typeof row !== 'object' || !validId(row.id) || !validId(row.editedAt)) return false
  if (typeof row.done !== 'boolean' || typeof row.kind !== 'string' || typeof row.course !== 'string' ||
    typeof row.body !== 'string' || typeof row.due !== 'string' || typeof row.term !== 'string' ||
    typeof row.grade !== 'string' || typeof row.credit !== 'string' || typeof row.point !== 'string') return false
  if (row.photo === null || row.alarmAt === null || row.alarmId === null ||
    (row.photos !== undefined && !Array.isArray(row.photos))) return false
  return validateEntry(copyEntry(row)) === ''
}

// Reject unrecognised/corrupt data. Never silently overwrite an unreadable notebook with an empty one.
export function decodeBook(raw: string): StudyBook {
  const book: StudyBook = new StudyBook()
  if (raw === '') return book
  const parsed: StudyBook = JSON.parse(raw) as StudyBook
  if (!parsed || parsed.schema !== 1 || !validId(parsed.nextId) || !Number.isSafeInteger(parsed.revision) ||
    parsed.revision < 0 || parsed.revision >= Number.MAX_SAFE_INTEGER || typeof parsed.nickname !== 'string' ||
    parsed.nickname.length > 24 || typeof parsed.hideCompleted !== 'boolean' || !Array.isArray(parsed.entries)) {
    throw new Error('INVALID_NOTEBOOK')
  }
  book.nickname = parsed.nickname
  book.revision = parsed.revision
  book.nextId = parsed.nextId
  book.hideCompleted = parsed.hideCompleted
  const seen: Set<number> = new Set<number>()
  for (let i: number = 0; i < parsed.entries.length; i++) {
    const row: StudyEntry = parsed.entries[i]
    if (!checkRow(row) || row.id >= parsed.nextId || seen.has(row.id)) throw new Error('INVALID_NOTEBOOK')
    seen.add(row.id)
    book.entries.push(copyEntry(row))
  }
  return book
}

export function encodeBook(book: StudyBook): string {
  const encoded: string = JSON.stringify(book)
  // UTF-8 never exceeds 3 bytes per UTF-16 code unit; keep enough margin for Preferences.
  if (encoded.length > 4000000) throw new Error('NOTEBOOK_FULL')
  decodeBook(encoded)
  return encoded
}

function cloneBook(source: StudyBook): StudyBook {
  const book: StudyBook = new StudyBook()
  book.storageScope = source.storageScope
  book.nickname = source.nickname
  book.hideCompleted = source.hideCompleted
  book.revision = source.revision + 1
  book.nextId = source.nextId
  // Entries are immutable snapshots; edits below always allocate a fresh StudyEntry.
  book.entries = source.entries.slice()
  return book
}

export function saveProfile(source: StudyBook, nickname: string, hideCompleted: boolean): StudyBook {
  if (nickname.trim().length > 24) throw new Error('INVALID_NICKNAME')
  const book: StudyBook = cloneBook(source)
  book.nickname = nickname.trim()
  book.hideCompleted = hideCompleted
  return book
}

export function saveEntry(source: StudyBook, input: StudyEntry, now: number = Date.now()): StudyBook {
  const row: StudyEntry = copyEntry(input)
  row.course = row.course.trim()
  // Preserve indentation, line breaks and spacing in lecture notes.
  row.due = row.due.trim()
  row.term = row.term.trim()
  row.grade = row.grade.trim()
  row.credit = row.credit.trim()
  row.point = row.point.trim()
  if (!validId(now) || validateEntry(row) !== '') throw new Error('INVALID_ENTRY')
  if (row.kind === 'grade' && source.entries.some((r: StudyEntry): boolean =>
    r.kind === 'grade' && r.id !== row.id && r.term === row.term && r.course === row.course)) {
    throw new Error('DUPLICATE_GRADE')
  }
  const book: StudyBook = cloneBook(source)
  if (row.id === 0) {
    row.id = source.nextId
    book.nextId++
    row.editedAt = now
    book.entries.push(row)
  } else {
    const at: number = source.entries.findIndex((r: StudyEntry): boolean => r.id === row.id)
    if (at < 0 || source.entries[at].editedAt !== row.editedAt) throw new Error('STALE_ENTRY')
    row.editedAt = Math.max(now, row.editedAt + 1)
    book.entries[at] = row
  }
  return book
}

export function removeEntry(source: StudyBook, row: StudyEntry): StudyBook {
  const at: number = source.entries.findIndex((r: StudyEntry): boolean => r.id === row.id)
  if (at < 0 || source.entries[at].editedAt !== row.editedAt) throw new Error('STALE_ENTRY')
  const book: StudyBook = cloneBook(source)
  book.entries.splice(at, 1)
  return book
}

function compareRows(a: StudyEntry, b: StudyEntry): number {
  if (a.kind === 'task' && b.kind === 'task') {
    if (a.done !== b.done) return a.done ? 1 : -1
    if (!a.done && a.due !== b.due) {
      if (a.due === '') return 1
      if (b.due === '') return -1
      return a.due < b.due ? -1 : 1
    }
  }
  return b.editedAt - a.editedAt || b.id - a.id
}

export function visibleEntries(book: StudyBook, tab: string, query: string, hideDone: boolean): StudyEntry[] {
  const q: string = query.trim().toLowerCase()
  return book.entries.filter((r: StudyEntry): boolean => {
    if (tab === 'tasks' && (r.kind !== 'task' || (hideDone && r.done))) return false
    if (tab === 'notes' && r.kind !== 'note' && r.kind !== 'focus') return false
    if (tab === 'grades' && r.kind !== 'grade') return false
    return q === '' || (r.course + ' ' + r.body + ' ' + r.term + ' ' + typeLabel(r.kind)).toLowerCase().includes(q)
  }).sort(compareRows)
}

export function countStudy(book: StudyBook, today: string = localDay()): StudyCounts {
  const count: StudyCounts = new StudyCounts()
  let next: StudyEntry | undefined = undefined
  for (let i: number = 0; i < book.entries.length; i++) {
    const row: StudyEntry = book.entries[i]
    if (row.kind === 'task') {
      if (row.done) {
        count.doneTasks++
      } else {
        count.openTasks++
        if (row.due === today) count.dueToday++
        if (row.due !== '' && row.due < today) count.overdue++
        if (next === undefined || compareRows(row, next) < 0) next = row
      }
    } else if (row.kind === 'grade') {
      count.gradeCount++
    } else {
      count.noteCount++
    }
  }
  if (next !== undefined) {
    const prefix: string = next.course === '' ? '' : next.course + ' · '
    count.nextTask = prefix + next.body.trim().split('\n')[0].trim()
  }
  return count
}

// Match Android GradeSnapshot: credit-weighted numeric grades and entered official points
// have independent denominators. Zero is a real grade, a missing point is not zero.
export function summarizeGrades(rows: StudyEntry[]): GradeSummary {
  const result: GradeSummary = new GradeSummary()
  let total: number = 0
  let sumScore: number = 0
  let sumPoint: number = 0
  let scored: number = 0
  let graded: number = 0
  for (let i: number = 0; i < rows.length; i++) {
    const row: StudyEntry = rows[i]
    if (row.kind !== 'grade') continue
    result.count++
    const credit: number = Math.round(Number(row.credit) * 100)
    total += credit
    if (decimal(row.grade, 100)) {
      scored += credit
      sumScore += Math.round(Number(row.grade) * 100) * credit
      if (Number(row.grade) >= 60) result.passed++
    } else if (['优秀', '良好', '中等', '及格', '通过', '合格'].includes(row.grade)) {
      result.passed++
    }
    if (row.point !== '') {
      graded += credit
      sumPoint += Math.round(Number(row.point) * 100) * credit
    }
  }
  result.totalCredits = total / 100
  if (scored > 0) result.weightedScore = (Math.round(sumScore / scored) / 100).toFixed(2)
  if (graded > 0) result.weightedPoint = (Math.round(sumPoint / graded) / 100).toFixed(2)
  return result
}
