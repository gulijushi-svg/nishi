import { AcademicData, AcademicRecord, AcademicTerm, SchoolFields, academicName, cleanString, dateString,
  field, firstMatch, hasTerm, plainText, schoolTerm, schoolText, sourceText, twoDigits, wireRows } from './AcademicData'
import { parseCampusTime, parseLearningPage } from './LearningParser'

export class AcademicTotals {
  credits: number = 0
  passed: number = 0
  average: string = '—'
  gpa: string = '—'
}

function numeric(raw: string, limit: number): string {
  const text: string = cleanString(raw).replace(/\s+/g, '').replace(/[%分]$/, '')
  if (!/^\d{1,3}(?:\.\d{1,6})?$/.test(text)) return ''
  const n: number = Number(text)
  return n <= limit ? n.toString() : ''
}

export function academicTotals(rows: AcademicRecord[]): AcademicTotals {
  const totals: AcademicTotals = new AcademicTotals()
  let gradeWeight: number = 0
  let pointWeight: number = 0
  let gradeSum: number = 0
  let pointSum: number = 0
  rows.forEach((item: AcademicRecord) => {
    const weight: number = Number(item.credit)
    const score: string = numeric(item.score === undefined ? item.grade : String(item.score), 100)
    if ((score !== '' && Number(score) >= 60) || ['优秀', '良好', '中等', '及格', '通过', '合格'].includes(item.grade)) {
      totals.passed++
    }
    if (!Number.isFinite(weight) || weight <= 0) return
    totals.credits += weight
    if (score !== '') {
      gradeSum += Number(score) * weight
      gradeWeight += weight
    }
    if (item.point !== '') {
      pointSum += Number(item.point) * weight
      pointWeight += weight
    }
  })
  totals.credits = Number(totals.credits.toFixed(4))
  if (gradeWeight > 0) totals.average = (Math.round((gradeSum / gradeWeight + 1e-10) * 100) / 100).toFixed(2)
  if (pointWeight > 0) totals.gpa = (Math.round((pointSum / pointWeight + 1e-10) * 100) / 100).toFixed(2)
  return totals
}

function fallbackPoints(data: AcademicData): void {
  if (data.rows.some((row: AcademicRecord): boolean => row.point !== '')) return
  data.rows.forEach((row: AcademicRecord) => {
    const score: string = numeric(row.grade, 100)
    if (score === '' || /等级制|五级制|两级制|等级考核/.test(row.category)) return
    const n: number = Number(score)
    row.point = n < 60 ? '0' : Number(((n - 50) / 10).toFixed(6)).toString()
    data.fallback = true
  })
}

function examDetails(row: AcademicRecord): void {
  const day: RegExpExecArray | null = /(\d{4})[年./-](\d{1,2})[月./-](\d{1,2})/.exec(row.time)
  if (!day) return
  row.date = dateString(Number(day[1]), Number(day[2]), Number(day[3]))
  const range: RegExpExecArray | null = /(\d{1,2}):(\d{2})(?:\s*[-~至—]\s*(\d{1,2}):(\d{2}))?/.exec(row.time)
  if (row.date === '' || !range) return
  const hour: number = Number(range[1])
  const minute: number = Number(range[2])
  if (hour > 23 || minute > 59) return
  let clock: string = twoDigits(hour) + ':' + twoDigits(minute)
  row.publishedAt = parseCampusTime(row.date + ' ' + clock)
  if (range[3] && Number(range[3]) < 24 && Number(range[4]) < 60) {
    clock += '–' + twoDigits(Number(range[3])) + ':' + range[4]
  }
  row.time = row.date + ' ' + clock
}

function schoolRow(item: SchoolFields, kind: string, index: number): AcademicRecord {
  const row: AcademicRecord = new AcademicRecord()
  row.key = kind + ':' + index.toString()
  row.title = field(item, ['kcmc', 'courseName', 'title', 'KCMC'])
  row.owner = field(item, ['jsxm', 'jsxx', 'teacher', 'JSXM'])
  row.credit = numeric(field(item, ['xf', 'credit', 'XF']), 100)
  const category: string = field(item, ['kclbmc', 'kklxmc', 'category', 'KCLBMC'])
  const nature: string = field(item, ['kcxzmc', 'kcxz', 'nature', 'KCXZMC'])
  row.category = [category, nature].filter((v: string): boolean => v !== '').join(' · ')
  switch (kind) {
    case 'grades':
      row.grade = field(item, ['cj', 'grade', 'CJ', 'score'])
      const explicitScore = numeric(field(item, ['score', 'CJ']), 100)
      if (numeric(row.grade, 100) === '' && explicitScore !== '') row.score = Number(explicitScore)
      row.point = numeric(field(item, ['jd', 'gradePoint', 'grade_point', 'JD']), 10)
      row.category = [row.category, field(item, ['ksxz', 'grade_nature', 'gradeNature', 'KSXZ'])]
        .filter((v: string): boolean => v !== '').join(' · ')
      row.detail = [field(item, ['kkbmmc', 'college', 'KKBMMC']), field(item, ['jxbmc', 'bjmc', 'className', 'class_name', 'JXBMC'])]
        .filter((v: string): boolean => v !== '').join(' · ')
      break
    case 'exams':
      row.time = field(item, ['kssj', 'time'])
      row.place = field(item, ['cdmc', 'place'])
      row.seat = field(item, ['zwh', 'seat'])
      row.category = field(item, ['ksmc', 'examName'])
      examDetails(row)
      break
    case 'news':
      row.title = field(item, ['xxbt', 'bt', 'title'])
      row.detail = plainText(schoolText(item, ['xxnr', 'content']))
      row.time = field(item, ['cjsj', 'time'])
      row.publishedAt = parseCampusTime(row.time)
      row.category = firstMatch(/^([^:：\n]{1,15})[:：]/, row.detail)
      if (row.title === '' && row.detail !== '') row.title = '教务消息'
      if (row.title !== '') row.key = row.time + ':' + row.title + ':' + row.detail
      row.unread = true
      break
    case 'selected':
    case 'blocks':
      row.time = field(item, ['sksj', 'time'])
      row.place = field(item, ['jxdd', 'place'])
      if (kind === 'blocks') {
        const capacity: string = field(item, ['jxbrl', 'capacity'])
        const taken: string = field(item, ['yxzrs', 'selected'])
        if (capacity !== '' || taken !== '') {
          row.detail = '已选 ' + (taken === '' ? '未公布' : taken) + ' / 容量 ' + (capacity === '' ? '未公布' : capacity)
        }
      }
      break
    default: throw new Error('UNKNOWN_KIND')
  }
  if (row.title === '') throw new Error('MISSING_TITLE')
  return row
}

function headerName(value: string): string {
  const text: string = cleanString(value).replace(/[\s:()【】*]/g, '').toLowerCase()
  if (['课程名称', '课程名', '课程', '科目名称', '名称', 'kcmc', 'coursename'].includes(text)) return 'kcmc'
  if (['学分', '课程学分', 'xf', 'credit'].includes(text)) return 'xf'
  if (['成绩', '课程成绩', '分数', '百分制成绩', 'cj', 'grade', 'score'].includes(text)) return 'cj'
  if (['绩点', '学分绩点', '课程绩点', 'jd', 'gradepoint'].includes(text)) return 'jd'
  if (['考试性质', '考核方式', '考试方式', '成绩性质', 'ksxz'].includes(text)) return 'ksxz'
  if (['性质', '课程性质', '课程属性', '必修/选修', '必修选修', 'kcxzmc'].includes(text)) return 'kcxzmc'
  if (['类别', '课程类别', '课程分类', '课程类型', 'kclbmc'].includes(text)) return 'kclbmc'
  if (['任课教师', '授课教师', '教师姓名', '教师', 'jsxm'].includes(text)) return 'jsxm'
  if (['教学班', '班级名称', '班级', 'jxbmc'].includes(text)) return 'jxbmc'
  if (['开课学院', '开课院系', '学院', 'kkbmmc'].includes(text)) return 'kkbmmc'
  return ''
}

function parseGradeTable(table: string): SchoolFields[] | undefined {
  const lines: RegExp = /<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi
  const fields: string[] = []
  const spans: number[] = []
  const output: SchoolFields[] = []
  let ready: boolean = false
  let headers: boolean = false
  let line: RegExpExecArray | null = lines.exec(table)
  let lineIndex: number = 0
  while (line !== null) {
    const cell: RegExp = /<t([dh])\b([^>]*)>([\s\S]*?)<\/t[dh]\s*>/gi
    let match: RegExpExecArray | null = cell.exec(line[1])
    const current: SchoolFields = {}
    let col: number = 0
    let head: boolean = /<th\b/i.test(line[1])
    while (match !== null) {
      const data: string = cleanString(plainText(match[3]))
      const fieldName: string = headerName(data)
      if (!ready && lineIndex < 6 && fieldName !== '') head = true
      if (head) {
        while (col < spans.length && spans[col] > lineIndex) col++
      }
      const width: number = Math.max(1, Math.min(50, Number(firstMatch(/colspan\s*=\s*["']?(\d{1,3})/i, match[2]))))
      const height: number = Math.max(1, Math.min(50, Number(firstMatch(/rowspan\s*=\s*["']?(\d{1,3})/i, match[2]))))
      if (col + width > 160) throw new Error('TABLE_TOO_WIDE')
      if (head) {
        for (let c: number = col; c < col + width; c++) {
          fields[c] = fieldName
          spans[c] = lineIndex + height
        }
        headers = true
      } else if (ready && fields[col] !== undefined && fields[col] !== '') {
        current[fields[col]] = data
      }
      col += width
      match = cell.exec(line[1])
    }
    if (head) ready = headers && fields.includes('kcmc') && fields.includes('cj')
    if (!head && ready) {
      const title: string = field(current, ['kcmc'])
      if (title !== '' && !['合计', '总计', '平均', '加权平均', '学分合计', '绩点合计', '课程名称', '课程名'].includes(title)) {
        output.push(current)
      }
    }
    lineIndex++
    if (lineIndex > 1206) throw new Error('TABLE_TOO_LONG')
    line = lines.exec(table)
  }
  return ready ? output : undefined
}

function htmlGrades(text: string): SchoolFields[] {
  const table: RegExp = /<table\b[^>]*>([\s\S]*?)<\/table\s*>/gi
  let match: RegExpExecArray | null = table.exec(text)
  let best: SchoolFields[] | undefined = undefined
  while (match !== null) {
    const rows: SchoolFields[] | undefined = parseGradeTable(match[1])
    if (rows !== undefined && (best === undefined || rows.length > best.length)) best = rows
    match = table.exec(text)
  }
  if (best === undefined) throw new Error('NO_GRADE_TABLE')
  return best
}

function parseOverview(raw: string): AcademicRecord[] {
  const text: string = cleanString(plainText(raw))
  const labels: string[] = ['平均学分绩点', '要求学分', '获得学分', '已通过课程', '未通过课程']
  const values: string[] = [
    firstMatch(/(?:GPA|平均学分绩点)[^0-9]{0,20}(\d+(?:\.\d+)?)/i, text),
    firstMatch(/要求学分[^0-9]{0,10}(\d+(?:\.\d+)?)/, text),
    firstMatch(/获得学分[^0-9]{0,10}(\d+(?:\.\d+)?)/, text),
    firstMatch(/(?:^|[^未])通过\s*(\d+)\s*门/, text),
    firstMatch(/未通过\s*(\d+)\s*门/, text)
  ]
  const rows: AcademicRecord[] = []
  for (let i: number = 0; i < labels.length; i++) {
    if (values[i] === '') continue
    const row: AcademicRecord = new AcademicRecord()
    row.title = labels[i]
    row.key = labels[i]
    row.detail = values[i]
    rows.push(row)
  }
  if (rows.length === 0) throw new Error('NO_OVERVIEW')
  return rows
}

function envelopeRows(text: string, snapshot: AcademicData, bulk: boolean = false): SchoolFields[] {
  if (snapshot.kind === 'grades' && text.startsWith('<')) return htmlGrades(text)
  const input: Object = JSON.parse(text) as Object
  if (Array.isArray(input)) return wireRows(input)
  if (!input || typeof input !== 'object') throw new Error('INVALID_ENVELOPE')
  const envelope: SchoolFields = input as SchoolFields
  if (schoolText(envelope, ['success', 'status']) === 'false') throw new Error('SERVICE_ERROR')
  let payload: Object = envelope['data']
  if (typeof payload === 'string') payload = JSON.parse(payload) as Object
  const inner: SchoolFields = (payload && typeof payload === 'object' && !Array.isArray(payload)) ?
    payload as SchoolFields : envelope
  if (!bulk && hasTerm(snapshot.kind)) {
    const year: string = field(envelope, ['xnm', 'year']) || field(inner, ['xnm', 'year'])
    const term: string = field(envelope, ['xqm']) || field(inner, ['xqm'])
    const semester: string = field(envelope, ['term']) || field(inner, ['term'])
    if (year !== '') snapshot.year = Number(year)
    if (term !== '') {
      if (!['3', '12', '16', '1', '2'].includes(term)) throw new Error('INVALID_TERM')
      snapshot.semester = term === '16' ? 3 : (['12', '2'].includes(term) ? 2 : 1)
    } else if (semester !== '') {
      snapshot.semester = Number(semester)
    }
    const checked: AcademicTerm = new AcademicTerm(snapshot.year, snapshot.semester)
    snapshot.year = checked.year
    snapshot.semester = checked.semester
  }
  if (Array.isArray(payload)) return wireRows(payload)
  const keys: string[] = snapshot.kind === 'blocks' ? ['tmpList', 'items', 'rows', 'records'] : ['items', 'rows', 'records', 'data']
  for (let i: number = 0; i < keys.length; i++) {
    const list: Object = inner[keys[i]]
    if (Array.isArray(list)) return wireRows(list)
  }
  throw new Error('MISSING_ITEMS')
}

export function parseAcademic(raw: string, kind: string, term: AcademicTerm = schoolTerm(), now: number = Date.now()): AcademicData {
  academicName(kind)
  const text: string = sourceText(raw)
  const data: AcademicData = new AcademicData()
  data.kind = kind
  data.received = now
  if (hasTerm(kind)) {
    data.year = term.year
    data.semester = term.semester
  }
  if (kind === 'notices') {
    data.rows = parseLearningPage(text, now).rows
  } else if (kind === 'overview') {
    data.rows = parseOverview(text)
  } else {
    const items: SchoolFields[] = envelopeRows(text, data)
    const seen: Set<string> = new Set<string>()
    items.forEach((item: SchoolFields, i: number) => {
      const row: AcademicRecord = schoolRow(item, kind, i)
      if (seen.has(row.key)) return
      seen.add(row.key)
      data.rows.push(row)
    })
    if (kind === 'grades') fallbackPoints(data)
    if (kind === 'exams') {
      data.rows.sort((a: AcademicRecord, b: AcademicRecord): number => {
        if (a.date === b.date) return a.time.localeCompare(b.time)
        if (a.date === '') return 1
        if (b.date === '') return -1
        return a.date < b.date ? -1 : 1
      })
    }
  }
  return data
}

function gradeTermValue(item: SchoolFields, fallback: AcademicTerm): AcademicTerm {
  const yearText = field(item, ['xnm', 'XNM', 'xnmmc', 'XNMMC', 'year'])
  const match = /(?:^|\D)(\d{4})(?:\D|$)/.exec(yearText)
  const year = match ? Number(match[1]) : fallback.year
  const code = field(item, ['xqm', 'XQM', 'term'])
  const label = field(item, ['xqmmc', 'XQMMC'])
  let semester = fallback.semester
  if (code !== '') {
    if (!['1', '2', '3', '12', '16'].includes(code)) throw new Error('INVALID_TERM')
    semester = code === '16' ? 3 : code === '12' || code === '2' ? 2 : 1
  } else if (/^[123]$/.test(label)) semester = Number(label)
  return new AcademicTerm(year, semester)
}

function checkGradeOwner(item: SchoolFields, expected: string): void {
  if (!expected) return
  const id = field(item, ['xh', 'XH', 'xh_id', 'XH_ID'])
  if (id && id !== expected) throw new Error('OWNER_MISMATCH')
  const student = item['xsxx']
  if (student && typeof student === 'object' && !Array.isArray(student)) {
    const claimed = field(student as SchoolFields, ['xh', 'XH', 'xh_id', 'XH_ID'])
    if (claimed && claimed !== expected) throw new Error('OWNER_MISMATCH')
  }
}

/** One response can contain several terms, including the summer term. Never merge their GPAs. */
export function parseGradeHistory(raw: string, preferred: AcademicTerm, expected: string,
  now: number = Date.now()): AcademicData[] {
  const text = sourceText(raw)
  if (!text.startsWith('{')) throw new Error('INVALID_ENVELOPE')
  const root = JSON.parse(text) as SchoolFields
  checkGradeOwner(root, expected)
  let fallback = gradeTermValue(root, preferred)
  let nested: Object = root['data']
  if (typeof nested === 'string') nested = JSON.parse(nested) as Object
  if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
    const payload = nested as SchoolFields
    checkGradeOwner(payload, expected)
    fallback = gradeTermValue(root, gradeTermValue(payload, fallback))
  }
  const temp = new AcademicData()
  temp.kind = 'grades'
  const rows = envelopeRows(text, temp, true)
  const sets = new Map<number, AcademicData>()
  for (const item of rows) {
    checkGradeOwner(item, expected)
    if (!field(item, ['kcmc', 'courseName', 'title', 'KCMC'])) continue
    const term = gradeTermValue(item, fallback)
    const key = term.year * 3 + term.semester
    let group = sets.get(key)
    if (!group) {
      group = new AcademicData()
      group.year = term.year
      group.semester = term.semester
      group.received = now
      group.kind = 'grades'
      sets.set(key, group)
    }
    group.rows.push(schoolRow(item, 'grades', group.rows.length))
  }
  const result = Array.from(sets.values()).sort((a: AcademicData, b: AcademicData): number =>
    b.year * 3 + b.semester - a.year * 3 - a.semester)
  result.forEach((entry: AcademicData) => fallbackPoints(entry))
  return result
}
