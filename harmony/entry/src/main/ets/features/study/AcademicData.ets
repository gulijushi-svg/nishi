// Sanitized academic projections only. No account, session, grade-page HTML, attachment
// URL, school identifier or network response is persisted in the notebook.
export type SchoolFields = Record<string, Object>

export class AcademicRecord {
  key: string = ''
  title: string = ''
  detail: string = ''
  category: string = ''
  course: string = ''
  owner: string = ''
  time: string = ''
  place: string = ''
  seat: string = ''
  date: string = ''
  credit: string = ''
  grade: string = ''
  score?: number
  point: string = ''
  attachment: string = ''
  taskKind: string = ''
  group: string = ''
  publishedAt: number = 0
  unread: boolean = false
  archived: boolean = false
}

export class AcademicData {
  kind: string = ''
  year: number = 0
  semester: number = 0
  received: number = 0
  fallback: boolean = false
  rows: AcademicRecord[] = []
}

export class AcademicTerm {
  year: number = 0
  semester: number = 0

  constructor(year: number, semester: number) {
    if (!Number.isInteger(year) || year < 1900 || year > 2200 || ![1, 2, 3].includes(semester)) {
      throw new Error('INVALID_TERM')
    }
    this.year = year
    this.semester = semester
  }
}

export function schoolTerm(now: Date = new Date()): AcademicTerm {
  const local: Date = new Date(now.getTime() + 28800000)
  const month: number = local.getUTCMonth() + 1
  const year: number = local.getUTCFullYear()
  if (month >= 9) return new AcademicTerm(year, 1)
  return new AcademicTerm(year - 1, month >= 3 ? 2 : 1)
}

export function academicName(kind: string): string {
  switch (kind) {
    case 'grades': return '教务成绩'
    case 'exams': return '考试信息'
    case 'news': return '教务消息'
    case 'selected': return '已选课程'
    case 'blocks': return '板块课'
    case 'overview': return '学业生涯'
    case 'notices': return '学习通通知'
    default: throw new Error('UNKNOWN_KIND')
  }
}

export function hasTerm(kind: string): boolean {
  return ['grades', 'exams', 'selected', 'blocks'].includes(kind)
}

export function cleanString(raw: string): string {
  return raw.normalize('NFKC').replace(/[\u200B\uFEFF]/g, '').replace(/\s+/g, ' ').trim()
}

export function plainText(raw: string): string {
  // Display only in ArkUI Text, never load a Web or follow links from a payload.
  return raw.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(?:p|div|li)>/gi, '\n').replace(/<[^>]{1,4096}>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&amp;/gi, '&')
    .replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

export function schoolText(row: SchoolFields, keys: string[]): string {
  for (let i: number = 0; i < keys.length; i++) {
    const value: Object = row[keys[i]]
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') continue
    const text: string = value.toString().trim()
    if (text !== '' && text.toLowerCase() !== 'null') return text
  }
  return ''
}

export function field(row: SchoolFields, keys: string[]): string {
  return cleanString(plainText(schoolText(row, keys)))
}

export function firstMatch(regex: RegExp, text: string): string {
  const match: RegExpExecArray | null = regex.exec(text)
  return match === null || match[1] === undefined ? '' : match[1].trim()
}

export function wireRows(value: Object): SchoolFields[] {
  if (!Array.isArray(value) || value.length > 1200) throw new Error('INVALID_ROWS')
  const rows: SchoolFields[] = value as SchoolFields[]
  for (let i: number = 0; i < rows.length; i++) {
    if (!rows[i] || typeof rows[i] !== 'object' || Array.isArray(rows[i])) throw new Error('INVALID_ROW')
  }
  return rows
}

export function sourceText(raw: string): string {
  if (raw.length > 1500000) throw new Error('PAYLOAD_TOO_BIG')
  const text: string = raw.trim()
  if (text === '') throw new Error('MISSING_DATA')
  if (!text.startsWith('{') && !text.startsWith('[') &&
    /login_slogin|<input[^>]{0,600}type=["']?password|请先登录|登录已失效/i.test(text.slice(0, 8000))) {
    throw new Error('SESSION_REQUIRED')
  }
  return text
}

export function twoDigits(value: number): string {
  return value < 10 ? '0' + value : value.toString()
}

export function dateString(year: number, month: number, day: number): string {
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return ''
  const check: Date = new Date(Date.UTC(year, month - 1, day))
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return ''
  return year.toString() + '-' + twoDigits(month) + '-' + twoDigits(day)
}

export function schoolClock(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return ''
  const date: Date = new Date(ms + 28800000)
  return dateString(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()) +
    ' ' + twoDigits(date.getUTCHours()) + ':' + twoDigits(date.getUTCMinutes())
}
