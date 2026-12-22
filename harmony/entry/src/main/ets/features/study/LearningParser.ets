import { AcademicRecord, SchoolFields, dateString, field, firstMatch, plainText, schoolClock,
  schoolText, sourceText, wireRows } from './AcademicData'

export class NoticePage {
  rows: AcademicRecord[] = []
  cursor: string = ''
}

export class Coursework {
  key: string = ''
  kind: string = ''
  title: string = ''
  course: string = ''
  deadline: number = 0
  estimated: boolean = false
  notSubmitted: boolean = false
  longWindow: boolean = false
  status: string = '未标截止时间'
  latest: AcademicRecord = new AcademicRecord()
  reminders: number = 0
}

export class CourseChange {
  original: AcademicRecord = new AcademicRecord()
  kind: string = '请核对课表'
  course: string = ''
  date: string = ''
  start: number = 0
  end: number = 0
  place: string = ''
}

// All portal times are China standard time, even if the handset is overseas.
export function parseCampusTime(raw: string, ref: number = Date.now(), asDeadline: boolean = false): number {
  const text: string = raw.trim().replace(/年|月|\//g, '-').replace(/日/g, '')
  const time: RegExpExecArray | null =
    /^(?:(\d{4})-)?(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(text)
  if (time === null) return 0
  if (!time[1] && ref <= 0) return 0
  let year: number = time[1] ? Number(time[1]) : new Date(ref + 28800000).getUTCFullYear()
  const month: number = Number(time[2])
  const day: number = Number(time[3])
  const hour: number = time[4] ? Number(time[4]) : 0
  const minute: number = time[5] ? Number(time[5]) : 0
  const second: number = time[6] ? Number(time[6]) : 0
  if (hour > 23 || minute > 59 || second > 59) return 0
  let ms: number = Date.UTC(year, month - 1, day, hour - 8, minute, second)
  if (!time[1]) {
    if (asDeadline && ms < ref - 60 * 86400000) year++
    if (!asDeadline && ms > ref + 30 * 86400000) year--
    ms = Date.UTC(year, month - 1, day, hour - 8, minute, second)
  }
  return dateString(year, month, day) === '' || ms <= 0 ? 0 : ms
}

function attachment(item: SchoolFields, row: AcademicRecord): void {
  let url: string = schoolText(item, ['attachmentUrl'])
  let kind: string = field(item, ['attachmentKind'])
  row.attachment = field(item, ['attachmentName'])
  let raw: Object = item['attachment']
  if (typeof raw === 'string' && raw !== '' && raw !== 'null') {
    try {
      raw = JSON.parse(raw) as Object
    } catch {
      // The message remains useful even if only the attachment is malformed.
      raw = ''
    }
  }
  if (Array.isArray(raw)) raw = (raw as Object[])[0]
  if (raw && typeof raw === 'object') {
    const info: SchoolFields = raw as SchoolFields
    const link: SchoolFields = info['att_web'] as SchoolFields
    const file: SchoolFields = info['att_clouddisk'] as SchoolFields
    if (link && typeof link === 'object') {
      kind = field(link, ['examOrWork'])
      url = schoolText(link, ['url'])
      row.attachment = field(link, ['title', 'atypeName'])
    } else if (file && typeof file === 'object') {
      kind = 'file'
      row.attachment = field(file, ['name'])
    }
  }
  const id: string = firstMatch(/[?&]taskrefId=([A-Za-z0-9_-]{1,128})(?:[&#]|$)/i, url.replace(/&amp;/g, '&'))
  if (kind === '' && id !== '' && /作业/.test(row.title)) kind = 'work'
  if (kind !== 'work' && kind !== 'exam') return
  row.taskKind = kind
  const name: string = assignmentName(row)
  if (id !== '') {
    row.group = kind + ':id:' + id
  } else if (name !== '' && row.course !== '') {
    row.group = kind + ':course:' + row.course + '\n' + name
  } else {
    row.group = kind + ':notice:' + row.key
  }
}

function assignmentName(row: AcademicRecord): string {
  const name: string = firstMatch(/^(?:作业名称|作业标题|考试名称|试卷名称)\s*[:：]\s*([^\n]+)/m, row.detail)
  return name === '' ? row.attachment : name
}

function parseMessage(item: SchoolFields, now: number): AcademicRecord {
  const row: AcademicRecord = new AcademicRecord()
  row.title = field(item, ['title'])
  row.detail = plainText(schoolText(item, ['content']))
  if (row.detail === '' && row.title === '') throw new Error('INVALID_NOTICE')
  row.owner = field(item, ['createrName', 'sender'])
  row.time = field(item, ['completeTime', 'timeText'])
  row.publishedAt = parseCampusTime(row.time, now)
  row.course = firstMatch(/^课程名称\s*[:：]\s*([^\n]+)/m, row.detail)
  if (row.course === '') row.course = firstMatch(/《([^》\n]{1,60})》/, row.title + '\n' + row.detail)
  const id: string = schoolText(item, ['idCode', 'uuid', 'id', 'noticeId', 'noticeid', 'notice_id', 'noticeID'])
  row.key = id === '' ? 'local:' + [row.title, row.time, row.owner, row.detail].join('\n') : 'id:' + id
  const isRead: string = schoolText(item, ['isread']).toLowerCase()
  row.unread = !['1', 'true'].includes(isRead)
  attachment(item, row)
  const text: string = row.title + '\n' + row.detail
  if (row.taskKind === 'work') row.category = '作业'
  else if (row.taskKind === 'exam') row.category = '考试'
  else if (/签到/.test(text)) row.category = '签到'
  else if (/调课|停课|补课|互调|课程调整|上课时间调整|调整到/.test(text)) row.category = '课表异动'
  else row.category = /公告/.test(text) ? '公告' : '通知'
  if (row.title === '') row.title = row.category
  return row
}

export function parseLearningPage(raw: string, now: number = Date.now()): NoticePage {
  const input: Object = JSON.parse(sourceText(raw)) as Object
  const page: NoticePage = new NoticePage()
  let items: SchoolFields[] = []
  if (Array.isArray(input)) {
    items = wireRows(input)
  } else {
    const envelope: SchoolFields = input as SchoolFields
    if (!envelope || typeof envelope !== 'object') throw new Error('INVALID_PAYLOAD')
    if (schoolText(envelope, ['status']) !== 'true') {
      if (/登录|失效|未授权/.test(schoolText(envelope, ['msg']))) throw new Error('SESSION_REQUIRED')
      throw new Error('SERVICE_ERROR')
    }
    const notices: SchoolFields = envelope['notices'] as SchoolFields
    if (!notices || typeof notices !== 'object') throw new Error('MISSING_NOTICES')
    items = wireRows(notices['list'])
    if (items.length > 0 && !['true', '1'].includes(schoolText(notices, ['lastPage']))) {
      page.cursor = schoolText(notices, ['lastGetId'])
      if (page.cursor !== '' && !/^[a-zA-Z0-9_.:-]{1,200}$/.test(page.cursor)) throw new Error('INVALID_CURSOR')
    }
  }
  const seen: Set<string> = new Set<string>()
  for (let i: number = 0; i < items.length; i++) {
    const row: AcademicRecord = parseMessage(items[i], now)
    if (seen.has(row.key)) continue
    page.rows.push(row)
    seen.add(row.key)
  }
  return page
}

function explicitDeadline(row: AcademicRecord): number {
  const end: string = firstMatch(/(?:结束时间|截止时间|截止日期)\s*[:：]\s*((?:\d{4}-)?\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?)/, row.detail)
  if (end !== '') return parseCampusTime(end, row.publishedAt, true)
  // Match a complete start timestamp first. The '-' inside e.g. 2026-10-01
  // must not be mistaken for the range separator and returned as its end.
  const range: string = firstMatch(/考试时间\s*[:：]\s*(?:\d{4}-)?\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:至|到|—|－|-)\s*((?:\d{4}-)?\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?)/, row.detail)
  return parseCampusTime(range, row.publishedAt, true)
}

function estimatedDeadline(row: AcademicRecord): number {
  if (row.publishedAt <= 0) return 0
  const left: RegExpExecArray | null =
    /还有\s*(?:(\d{1,3})\s*个?\s*小时)?\s*(?:(\d{1,2})\s*分(?:钟)?)?\s*就要结束/.exec(row.detail)
  if (!left) return 0
  const hours: number = left[1] ? Number(left[1]) : 0
  const minutes: number = left[2] ? Number(left[2]) : 0
  if ((hours === 0 && minutes === 0) || minutes > 59) return 0
  return row.publishedAt + (hours * 60 + minutes) * 60000
}

function taskRank(task: Coursework): number {
  if (task.status === '已截止') return 4
  if (task.deadline === 0) return 3
  if (task.status === '24 小时内截止') return 0
  return task.longWindow ? 2 : 1
}

// Never infer an assignment from a general message containing the word "作业".
export function coursework(rows: AcademicRecord[], now: number = Date.now()): Coursework[] {
  const groups: Map<string, AcademicRecord[]> = new Map<string, AcademicRecord[]>()
  rows.forEach((row: AcademicRecord) => {
    if (row.archived || row.group === '' || !['work', 'exam'].includes(row.taskKind)) return
    const group: AcademicRecord[] = groups.get(row.group) ?? []
    group.push(row)
    groups.set(row.group, group)
  })
  const tasks: Coursework[] = []
  groups.forEach((messages: AcademicRecord[], key: string) => {
    messages.sort((a: AcademicRecord, b: AcademicRecord): number => b.publishedAt - a.publishedAt)
    const task: Coursework = new Coursework()
    task.key = key
    task.latest = messages[0]
    task.reminders = messages.length
    task.kind = task.latest.taskKind
    for (let i: number = 0; i < messages.length; i++) {
      const item: AcademicRecord = messages[i]
      if (task.course === '') task.course = item.course
      if (task.title === '') task.title = assignmentName(item)
      if (task.deadline === 0) task.deadline = explicitDeadline(item)
      if (/仍未提交|未提交/.test(item.detail)) task.notSubmitted = true
    }
    if (task.title === '') task.title = task.latest.title
    for (let i: number = 0; i < messages.length && task.deadline === 0; i++) {
      task.deadline = estimatedDeadline(messages[i])
      task.estimated = task.deadline > 0
    }
    if (task.deadline > 0) {
      task.status = task.deadline < now ? '已截止' : (task.deadline - now <= 86400000 ? '24 小时内截止' : '开放中')
      task.longWindow = task.latest.publishedAt > 0 && task.deadline - task.latest.publishedAt > 30 * 86400000
    }
    tasks.push(task)
  })
  return tasks.sort((a: Coursework, b: Coursework): number =>
    taskRank(a) - taskRank(b) || a.deadline - b.deadline || b.latest.publishedAt - a.latest.publishedAt)
}

function changeDate(text: string, ref: number): string {
  if (ref <= 0) return ''
  const origin: Date = new Date(ref + 28800000)
  const date: RegExpExecArray | null = /(?:(\d{4})年)?(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/.exec(text)
  if (date) {
    const year: number = date[1] ? Number(date[1]) : origin.getUTCFullYear()
    const day: string = dateString(year, Number(date[2]), Number(date[3]))
    if (day === '') return ''
    if (!date[1] && parseCampusTime(day) < ref - 180 * 86400000) {
      return dateString(year + 1, Number(date[2]), Number(date[3]))
    }
    return day
  }
  if (/今天|今日/.test(text)) return schoolClock(ref).slice(0, 10)
  if (/明天|明日/.test(text)) return schoolClock(ref + 86400000).slice(0, 10)
  if (/后天/.test(text)) return schoolClock(ref + 172800000).slice(0, 10)
  const day: RegExpExecArray | null = /(本周|这周|下周|周|星期|礼拜)\s*([一二三四五六日天])/.exec(text)
  if (!day) return ''
  const from: number = (origin.getUTCDay() + 6) % 7
  const to: number = Math.min(6, '一二三四五六日天'.indexOf(day[2]))
  const diff: number = day[1] === '下周' ? to - from + 7 :
    (day[1] === '本周' || day[1] === '这周' ? to - from : (to - from + 7) % 7)
  return schoolClock(ref + diff * 86400000).slice(0, 10)
}

function readPeriods(raw: string): number[] {
  if (raw === '') return []
  if (/^\d{1,2}$/.test(raw) && Number(raw) <= 12 && Number(raw) > 0) return [Number(raw), Number(raw)]
  let parts: string[] = raw.split(/[.、,，-]/)
  if (parts.length === 1) parts = raw.split('')
  const nums: number[] = parts.map((part: string): number => Number(part))
  if (nums.some((n: number): boolean => n < 1 || n > 12 || !Number.isInteger(n))) return []
  for (let i: number = 1; i < nums.length; i++) {
    if (nums[i] <= nums[i - 1] || (raw.indexOf('-') < 0 && nums[i] !== nums[i - 1] + 1)) return []
  }
  return [nums[0], nums[nums.length - 1]]
}

export function courseChanges(rows: AcademicRecord[]): CourseChange[] {
  const changes: CourseChange[] = []
  rows.forEach((row: AcademicRecord) => {
    const text: string = row.title + '\n' + row.detail
    if (row.archived || !/调课|停课|补课|互调|课程调整|上课时间调整|调整到/.test(text)) return
    const change: CourseChange = new CourseChange()
    change.original = row
    change.course = row.course
    if (/互调|对调|互换/.test(text)) {
      change.kind = '互调'
    } else if (/停课|取消上课/.test(text)) {
      change.kind = '停课'
    } else {
      const target: string = firstMatch(/(?:调整到|调整至|调到|调至|改到|改为|改至|补课时间[:：])([^\n。；]{1,180})/, row.detail)
      const periods: number[] = readPeriods(firstMatch(/([0-9][0-9.、,，-]{0,24})\s*节/, target))
      const date: string = changeDate(target, row.publishedAt)
      if (date !== '' && periods.length === 2) {
        change.kind = '调课'
        change.date = date
        change.start = periods[0]
        change.end = periods[1]
        change.place = firstMatch(/(?:地点|教室)\s*(?:在|为|[:：])?\s*([^\s，。；,;]{2,30})/, target)
      }
    }
    changes.push(change)
  })
  return changes
}
