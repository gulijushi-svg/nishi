/**
 * 学习通只读协议层（从 iOS NishiCore XuexitongClient 移植）。
 *
 * 端点与字段与 iOS `XuexitongClient.swift` / Android `XuexitongApi.kt` 一致：
 *   POST https://passport2.chaoxing.com/fanyalogin
 *   POST https://notice.chaoxing.com/pc/notice/getNoticeList
 *   POST https://kb.chaoxing.com/pc/curriculum/getMyLessons
 * 身份只放内存 cookie jar；密码只用 XuexitongCipher（原生 AES-128-CBC）后上送，
 * 本文件不打印、不保存任何凭据，也不把服务端原句当成可信 HTML。
 *
 * 所有网络访问都经注入的 XuexitongWire。纯逻辑（无 @kit 依赖），由
 * `harmony/tests/study/xuexitong-client.test.mjs` 用合成 wire 覆盖。
 */

import { NishiRollout } from '../../core/NishiRollout'
import {
  NoticeCategoryCases as NishiNoticeCategoryCases,
  categoryLabel as nishiCategoryLabel,
  classify as nishiClassify,
  extractDeadline as nishiExtractDeadline,
  parseTime as nishiParseTime,
  stripHtmlNotice as nishiStripHtmlNotice
} from '../../generated/NishiXuexitong'
import type { NoticeCategory as NishiNoticeCategory } from '../../generated/NishiXuexitong'

export const XUEXITONG_PASSPORT_ORIGIN: string = 'https://passport2.chaoxing.com'
export const XUEXITONG_NOTICE_ORIGIN: string = 'https://notice.chaoxing.com'
export const XUEXITONG_SCHEDULE_ORIGIN: string = 'https://kb.chaoxing.com'
export const XUEXITONG_LOGIN_PATH: string = '/fanyalogin'
export const XUEXITONG_NOTICE_PATH: string = '/pc/notice/getNoticeList'
export const XUEXITONG_SCHEDULE_PATH: string = '/pc/curriculum/getMyLessons'
export const XUEXITONG_NOTICE_REFERER: string = 'https://notice.chaoxing.com/pc/notice/myNotice'
export const XUEXITONG_SCHEDULE_REFERER: string = 'https://kb.chaoxing.com/pc/curriculum/index'
export const XUEXITONG_USER_AGENT: string =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
export const XUEXITONG_AES_KEY: string = 'u2oh6Vu^HWe4_AES'
export const XUEXITONG_MAX_BODY: number = 1500000

/** Error message codes (like teachingHelp in features/teaching). UI text is xuexitongHelp(). */
export const XUEXITONG_INVALID_INPUT: string = 'XUEXITONG_INVALID_INPUT'
export const XUEXITONG_NETWORK: string = 'XUEXITONG_NETWORK'
export const XUEXITONG_LOGIN_FAILED: string = 'XUEXITONG_LOGIN_FAILED'
export const XUEXITONG_CAPTCHA: string = 'XUEXITONG_CAPTCHA'
export const XUEXITONG_SESSION_EXPIRED: string = 'XUEXITONG_SESSION_EXPIRED'
export const XUEXITONG_RATE_LIMITED: string = 'XUEXITONG_RATE_LIMITED'
export const XUEXITONG_SERVICE: string = 'XUEXITONG_SERVICE'
export const XUEXITONG_RESPONSE: string = 'XUEXITONG_RESPONSE'

/** User-facing message for the classified error codes. Never includes account/password. */
export function xuexitongHelp(code: string): string {
  switch (code) {
    case 'XUEXITONG_EMPTY': return '已登录，但没有解析到课程。原课表已保留，请稍后再同步。'
    case 'XUEXITONG_SAVE': return '未能保存学习通课表，原课表已保留，请稍后重试。'
    case XUEXITONG_INVALID_INPUT: return '请输入学习通账号和密码'
    case XUEXITONG_NETWORK: return '连接学习通失败，请检查网络后重试'
    case XUEXITONG_LOGIN_FAILED: return '学习通账号或密码不正确'
    case XUEXITONG_CAPTCHA: return '学习通触发了安全验证，请稍后重试或先在官方 App 登录一次'
    case XUEXITONG_SESSION_EXPIRED: return '学习通登录已失效，请重新登录'
    case XUEXITONG_RATE_LIMITED: return '学习通访问频繁，请稍后再试'
    case XUEXITONG_SERVICE: return '学习通服务暂时不可用，请稍后重试'
    case XUEXITONG_RESPONSE: return '学习通返回了无法读取的数据，请稍后重试'
    default: return '学习通操作未完成，请稍后重试'
  }
}

/** Broad bucket useful for tests/telemetry; never includes raw response text. */
export function xuexitongFailureKind(code: string): string {
  switch (code) {
    case XUEXITONG_NETWORK: return 'network'
    case XUEXITONG_LOGIN_FAILED: return 'credentials'
    case XUEXITONG_CAPTCHA: return 'captcha'
    case XUEXITONG_SESSION_EXPIRED: return 'session-expired'
    case XUEXITONG_RATE_LIMITED:
    case XUEXITONG_SERVICE:
    case XUEXITONG_RESPONSE: return 'service'
    case XUEXITONG_INVALID_INPUT: return 'input'
    default: return 'unknown'
  }
}

export class XuexitongHttpRequest {
  method: string
  origin: string
  path: string
  body: string
  referer: string
  cookie: string

  constructor(method: string, origin: string, path: string, body: string = '', referer: string = '', cookie: string = '') {
    this.method = method
    this.origin = origin
    this.path = path
    this.body = body
    this.referer = referer
    this.cookie = cookie
  }

  url(): string { return this.origin + this.path }
}

export class XuexitongHttpReply {
  status: number
  body: string
  cookies: string[]
  finalUrl: string

  constructor(status: number, body: string, cookies: string[] = [], finalUrl: string = '') {
    this.status = status
    this.body = body
    this.cookies = cookies
    this.finalUrl = finalUrl
  }
}

export interface XuexitongWire {
  send(request: XuexitongHttpRequest): Promise<XuexitongHttpReply>
}

/** Native AES: key and IV are both XUEXITONG_AES_KEY (AES-128-CBC/PKCS7), output Base64. */
export interface XuexitongCipher {
  encrypt(text: string): Promise<string>
}

export class XuexitongNotice {
  id: string = ''
  title: string = ''
  content: string = ''
  sender: string = ''
  timeText: string = ''
  timeMillis: number = 0
  serverUnread: boolean = true
  category: string = 'OTHER'
  deadline: string = ''
  attachmentName: string = ''
  attachmentUrl: string = ''
  attachmentKind: string = ''
  attachmentSize: string = ''
}

export class XuexitongLesson {
  lessonId: string = ''
  name: string = ''
  location: string = ''
  teacher: string = ''
  dayOfWeek: number = 1
  beginNumber: number = 1
  length: number = 1
  weeks: number[] = []
}

export class XuexitongPeriodTime {
  period: number = 1
  startHour: number = 0
  startMinute: number = 0
  endHour: number = 0
  endMinute: number = 0
}

export class XuexitongTimetable {
  schoolYear: string = ''
  semester: string = ''
  userName: string = ''
  className: string = ''
  firstWeekDate: number = 0
  currentWeek: number = 0
  maxWeek: number = 20
  sectionTimes: XuexitongPeriodTime[] = []
  lessons: XuexitongLesson[] = []
}

export class XuexitongBlock {
  name: string = ''
  place: string = ''
  teacher: string = ''
  dayOfWeek: number = 1
  startPeriod: number = 1
  endPeriod: number = 1
  weeks: number[] = []
  weeksText: string = ''
  lessonId: string = ''
}

export class XuexitongFullSchedule {
  schoolYear: string = ''
  semester: string = ''
  userName: string = ''
  className: string = ''
  firstWeekDate: number = 0
  currentWeek: number = 0
  maxWeek: number = 20
  sectionTimes: XuexitongPeriodTime[] = []
  blocks: XuexitongBlock[] = []
}

/** Same algorithm as iOS FormEncoding: only RFC3986 unreserved, uppercase hex. */
export function xuexitongFormEncode(fields: [string, string][]): string {
  const safe = /^[A-Za-z0-9\-._~]$/
  const encode = (value: string): string => {
    let out: string = ''
    const bytes: number[] = utf8Bytes(value)
    for (let i: number = 0; i < bytes.length; i++) {
      const ch: string = String.fromCharCode(bytes[i])
      if (safe.test(ch)) out += ch
      else out += '%' + (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16).toUpperCase()
    }
    return out
  }
  let out: string = ''
  for (let i: number = 0; i < fields.length; i++) {
    if (i > 0) out += '&'
    out += encode(fields[i][0]) + '=' + encode(fields[i][1])
  }
  return out
}

function utf8Bytes(text: string): number[] {
  const bytes: number[] = []
  for (let i: number = 0; i < text.length; i++) {
    let code: number = text.charCodeAt(i)
    if (code >= 0xD800 && code <= 0xDBFF && i + 1 < text.length) {
      const low: number = text.charCodeAt(i + 1)
      if (low >= 0xDC00 && low <= 0xDFFF) {
        code = 0x10000 + ((code - 0xD800) << 10) + (low - 0xDC00)
        i++
      }
    }
    if (code < 0x80) bytes.push(code)
    else if (code < 0x800) bytes.push(0xC0 | (code >> 6), 0x80 | (code & 0x3F))
    else if (code < 0x10000) bytes.push(0xE0 | (code >> 12), 0x80 | ((code >> 6) & 0x3F), 0x80 | (code & 0x3F))
    else bytes.push(0xF0 | (code >> 18), 0x80 | ((code >> 12) & 0x3F), 0x80 | ((code >> 6) & 0x3F), 0x80 | (code & 0x3F))
  }
  return bytes
}

export function xuexitongClean(value: unknown): string {
  if (value === undefined || value === null) return ''
  const text: string = String(value).trim()
  return text === 'null' ? '' : text
}

function intVal(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value)
  const n: number = Number(xuexitongClean(value))
  return Number.isFinite(n) ? Math.trunc(n) : 0
}

function obj(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value as unknown[] : []
}

function xuexitongCategoryFromNishi(category: NishiNoticeCategory): string {
  if (category === NishiNoticeCategoryCases.Homework) return 'HOMEWORK'
  if (category === NishiNoticeCategoryCases.Signin) return 'SIGNIN'
  if (category === NishiNoticeCategoryCases.Announcement) return 'ANNOUNCEMENT'
  return 'OTHER'
}

function xuexitongCategoryToNishi(category: string): NishiNoticeCategory {
  if (category === 'HOMEWORK') return NishiNoticeCategoryCases.Homework
  if (category === 'SIGNIN') return NishiNoticeCategoryCases.Signin
  if (category === 'ANNOUNCEMENT') return NishiNoticeCategoryCases.Announcement
  return NishiNoticeCategoryCases.Other
}

/** Bounded HTML -> plain text, same intent as iOS/Android NoticeFormat.stripHtml. */
export function xuexitongStripHtml(raw: string): string {
  return NishiRollout.execute<string>(
    'xuexitong',
    (): string => {
      if (raw.trim() === '') return ''
      let text: string = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p\s*>/gi, '\n')
        .replace(/<\/div\s*>/gi, '\n')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, '&')
      text = text.replace(/&#(\d+);/g, (_all: string, code: string): string => {
        const n: number = Number(code)
        return n > 0 && n <= 0x10FFFF ? String.fromCodePoint(n) : ''
      })
      return text.split('\n').map((row: string): string => row.trim()).join('\n')
        .replace(/\n{3,}/g, '\n\n').trim()
    },
    (): string => nishiStripHtmlNotice(raw),
    (a: string, b: string): boolean => a === b
  )
}

export function xuexitongClassify(title: string, content: string): string {
  return NishiRollout.execute<string>(
    'xuexitong',
    (): string => {
      const text: string = title + '\n' + content
      if (/签到|手势签到|位置签到|签到码|扫码签到/.test(text)) return 'SIGNIN'
      if (/作业|测验|测试|实验报告|提交|截止|习题|考试|小组任务/.test(text)) return 'HOMEWORK'
      if (/公告|通知|调课|停课|补课|讲座|活动|课程安排|课件|资料|附件|安装方法|学习资料/.test(text)) return 'ANNOUNCEMENT'
      return 'OTHER'
    },
    (): string => xuexitongCategoryFromNishi(nishiClassify(title, content)),
    (a: string, b: string): boolean => a === b
  )
}

export function xuexitongCategoryLabel(category: string): string {
  return NishiRollout.execute<string>(
    'xuexitong',
    (): string => {
      switch (category) {
        case 'HOMEWORK': return '作业'
        case 'SIGNIN': return '签到'
        case 'ANNOUNCEMENT': return '公告'
        default: return '通知'
      }
    },
    (): string => nishiCategoryLabel(xuexitongCategoryToNishi(category)),
    (a: string, b: string): boolean => a === b
  )
}

export function xuexitongExtractDeadline(title: string, content: string): string {
  return NishiRollout.execute<string>(
    'xuexitong',
    (): string => {
      const text: string = title + '\n' + content
      const patterns: RegExp[] = [
        /(?:截止|结束)时间[：:\s]*([^\n，。；;]{1,28})/,
        /截止(?:时间|日期)?[：:\s]*([^\n，。；;]{1,28})/,
        /(?:请)?于\s*([^\n，。；;]{1,24}?)\s*(?:前|之前)/,
        /([本今明后]?周[一二三四五六日天]\s*(?:\d{1,2}[:：]\d{2})?)/,
        /(\d{1,2}月\d{1,2}日(?:\s*\d{1,2}[:：]\d{2})?)/
      ]
      for (let i: number = 0; i < patterns.length; i++) {
        const m: RegExpExecArray | null = patterns[i].exec(text)
        if (m !== null) {
          const raw: string = m[1].replace(/^[ ：:，,。；;\t]+|[ ：:，,。；;\t]+$/g, '')
          if (raw !== '') return raw.slice(0, 28)
        }
      }
      return ''
    },
    (): string => nishiExtractDeadline(title, content) ?? '',
    (a: string, b: string): boolean => a === b
  )
}

/** Approximate iOS NoticeFormat.parseTime (Asia/Shanghai dates -> epoch milliseconds). */
export function xuexitongParseTime(raw: string, now: number = Date.now()): number {
  return NishiRollout.execute<number>(
    'xuexitong',
    (): number => {
      const text: string = raw.trim()
      if (text === '') return 0
      const normalized: string = text.replace(/\//g, '-').replace(/年|月/g, '-').replace(/日/g, '')
      const full: RegExpExecArray | null = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(normalized)
      if (full !== null) {
        const ms: number = Date.UTC(Number(full[1]), Number(full[2]) - 1, Number(full[3]),
          Number(full[4] ?? '0') - 8, Number(full[5] ?? '0'), Number(full[6] ?? '0'))
        return Number.isFinite(ms) && ms > 0 ? ms : 0
      }
      const short: RegExpExecArray | null = /^(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(normalized)
      if (short === null) return 0
      const current: Date = new Date(now + 28800000)
      let year: number = current.getUTCFullYear()
      let ms: number = Date.UTC(year, Number(short[1]) - 1, Number(short[2]), Number(short[3] ?? '0') - 8,
        Number(short[4] ?? '0'), Number(short[5] ?? '0'))
      if (ms > now + 30 * 86400000) {
        year--
        ms = Date.UTC(year, Number(short[1]) - 1, Number(short[2]), Number(short[3] ?? '0') - 8,
          Number(short[4] ?? '0'), Number(short[5] ?? '0'))
      }
      return Number.isFinite(ms) && ms > 0 ? ms : 0
    },
    (): number => nishiParseTime(raw, now),
    (a: number, b: number): boolean => a === b
  )
}

export function xuexitongParseWeeks(raw: string): number[] {
  if (raw.trim() === '') return []
  const out: Set<number> = new Set<number>()
  const parts: string[] = raw.split(/[,，;；]/)
  for (let i: number = 0; i < parts.length; i++) {
    const part: string = parts[i].trim()
    const range: RegExpExecArray | null = /^(\d+)\s*-\s*(\d+)$/.exec(part)
    if (range !== null) {
      const start: number = Number(range[1])
      const end: number = Number(range[2])
      if (start <= end && end - start < 200) for (let n: number = start; n <= end; n++) if (n > 0) out.add(n)
      continue
    }
    const nums: RegExpExecArray[] = []
    const numRx: RegExp = /\d+/g
    let mm: RegExpExecArray | null = numRx.exec(part)
    while (mm !== null) { nums.push(mm); mm = numRx.exec(part) }
    for (let j: number = 0; j < nums.length; j++) {
      const n: number = Number(nums[j][0])
      if (n > 0) out.add(n)
    }
  }
  return Array.from(out).sort((a: number, b: number): number => a - b)
}

export function xuexitongCompressWeeks(weeks: number[]): string {
  const values: number[] = Array.from(new Set<number>(weeks.filter((n: number): boolean => n > 0))).sort((a: number, b: number): number => a - b)
  if (values.length === 0) return ''
  const parts: string[] = []
  let start: number = values[0]
  let previous: number = values[0]
  for (let i: number = 1; i < values.length; i++) {
    if (values[i] === previous + 1) { previous = values[i]; continue }
    parts.push(start === previous ? String(start) : start + '-' + previous)
    start = values[i]; previous = values[i]
  }
  parts.push(start === previous ? String(start) : start + '-' + previous)
  return parts.join(',')
}

function parseLesson(item: Record<string, unknown>, fallbackWeek: number | undefined): XuexitongLesson {
  const lesson: XuexitongLesson = new XuexitongLesson()
  lesson.beginNumber = Math.max(1, intVal(item['beginNumber']))
  lesson.length = Math.max(1, intVal(item['length']))
  let weeks: number[] = xuexitongParseWeeks(xuexitongClean(item['weeks']))
  if (weeks.length === 0 && fallbackWeek !== undefined) weeks = [fallbackWeek]
  lesson.weeks = weeks
  lesson.lessonId = xuexitongClean(item['lessonId']) === '' ? xuexitongClean(item['id']) : xuexitongClean(item['lessonId'])
  lesson.name = xuexitongClean(item['name']) === '' ? xuexitongClean(item['courseName']) : xuexitongClean(item['name'])
  lesson.location = xuexitongClean(item['location'])
  lesson.teacher = xuexitongClean(item['teacherName'])
  const day: number = intVal(item['dayOfWeek'])
  lesson.dayOfWeek = day >= 1 && day <= 7 ? day : 1
  return lesson
}

function parseSectionTimes(curriculum: Record<string, unknown>): XuexitongPeriodTime[] {
  const list: unknown[] = arr(curriculum['lessonTimeConfigArray'])
  const out: XuexitongPeriodTime[] = []
  const rx: RegExp = /(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})/
  for (let i: number = 0; i < list.length; i++) {
    const m: RegExpExecArray | null = rx.exec(xuexitongClean(list[i]))
    if (m === null) continue
    const item: XuexitongPeriodTime = new XuexitongPeriodTime()
    item.period = i + 1
    item.startHour = Number(m[1]); item.startMinute = Number(m[2]); item.endHour = Number(m[3]); item.endMinute = Number(m[4])
    out.push(item)
  }
  return out
}

function isUnread(value: unknown): boolean {
  if (value === undefined || value === null) return true
  if (typeof value === 'boolean') return !value
  if (typeof value === 'number') return value === 0
  if (typeof value === 'string') return value === '0' || value.toLowerCase() === 'false'
  return true
}

function parseAttachment(raw: string): { name: string; url: string; kind: string; size: string } | undefined {
  if (raw === '' || raw === '[]' || raw === 'null') return undefined
  let parsed: unknown
  try { parsed = JSON.parse(raw) as unknown } catch { return undefined }
  let first: Record<string, unknown> | undefined
  if (Array.isArray(parsed)) first = obj(parsed[0])
  else first = obj(parsed)
  if (!first) return undefined
  const web: Record<string, unknown> | undefined = obj(first['att_web'])
  if (web) {
    return {
      name: xuexitongClean(web['title']) === '' ? xuexitongClean(web['atypeName']) : xuexitongClean(web['title']),
      url: xuexitongClean(web['url']),
      kind: xuexitongClean(web['examOrWork']) === '' ? 'work' : xuexitongClean(web['examOrWork']),
      size: ''
    }
  }
  const disk: Record<string, unknown> | undefined = obj(first['att_clouddisk'])
  if (disk) return { name: xuexitongClean(disk['name']), url: xuexitongClean(disk['downPath']), kind: 'file', size: xuexitongClean(disk['fileSize']) }
  return undefined
}

export function xuexitongParseNotice(item: Record<string, unknown>): XuexitongNotice {
  const out: XuexitongNotice = new XuexitongNotice()
  out.title = xuexitongStripHtml(xuexitongClean(item['title']))
  out.content = xuexitongStripHtml(xuexitongClean(item['content']))
  out.sender = xuexitongStripHtml(xuexitongClean(item['createrName']))
  out.timeText = xuexitongClean(item['completeTime'])
  const idKeys: string[] = ['idCode', 'uuid', 'id', 'noticeId', 'noticeid', 'notice_id', 'noticeID']
  for (let i: number = 0; i < idKeys.length; i++) {
    const candidate: string = xuexitongClean(item[idKeys[i]])
    if (candidate !== '') { out.id = candidate; break }
  }
  if (out.id === '') out.id = xuexitongSha256Prefix(out.title + '|' + out.timeText + '|' + out.sender)
  const attachment: { name: string; url: string; kind: string; size: string } | undefined = parseAttachment(xuexitongClean(item['attachment']))
  if (attachment) { out.attachmentName = attachment.name; out.attachmentUrl = attachment.url; out.attachmentKind = attachment.kind; out.attachmentSize = attachment.size }
  out.timeMillis = xuexitongParseTime(out.timeText)
  out.serverUnread = isUnread(item['isread'])
  out.category = xuexitongClassify(out.title, out.content)
  out.deadline = xuexitongExtractDeadline(out.title, out.content)
  return out
}

/** SHA-256 for the deterministic fallback notice id (same 32-hex prefix as iOS sha256Prefix). */
export function xuexitongSha256Prefix(text: string): string {
  const h: number[] = sha256(utf8Bytes(text))
  let hex: string = ''
  for (let i: number = 0; i < 8; i++) hex += (h[i] >>> 0).toString(16).padStart(8, '0')
  return hex.slice(0, 32)
}

function sha256(bytes: number[]): number[] {
  const K: number[] = [
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ]
  const H: number[] = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]
  const bitLen: number = bytes.length * 8
  const padded: number[] = bytes.slice()
  padded.push(0x80)
  while (padded.length % 64 !== 56) padded.push(0)
  const high: number = Math.floor(bitLen / 0x100000000)
  padded.push((high >>> 24) & 255, (high >>> 16) & 255, (high >>> 8) & 255, high & 255,
    (bitLen >>> 24) & 255, (bitLen >>> 16) & 255, (bitLen >>> 8) & 255, bitLen & 255)
  const w: number[] = new Array(64).fill(0) as number[]
  for (let off: number = 0; off < padded.length; off += 64) {
    for (let i: number = 0; i < 16; i++) w[i] = (padded[off + i * 4] << 24) | (padded[off + i * 4 + 1] << 16) | (padded[off + i * 4 + 2] << 8) | padded[off + i * 4 + 3]
    for (let i: number = 16; i < 64; i++) {
      const s0: number = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3)
      const s1: number = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let a: number = H[0], b: number = H[1], c: number = H[2], d: number = H[3], e: number = H[4], f: number = H[5], g: number = H[6], hh: number = H[7]
    for (let i: number = 0; i < 64; i++) {
      const S1: number = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))
      const ch: number = (e & f) ^ ((~e) & g)
      const temp1: number = (hh + S1 + ch + K[i] + w[i]) >>> 0
      const S0: number = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))
      const maj: number = (a & b) ^ (a & c) ^ (b & c)
      const temp2: number = (S0 + maj) >>> 0
      hh = g; g = f; f = e; e = (d + temp1) >>> 0; d = c; c = b; b = a; a = (temp1 + temp2) >>> 0
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + hh) >>> 0
  }
  return H
}

class XuexitongUrl {
  scheme: string = ''
  host: string = ''
  path: string = '/'
}

/** Small URL parser (ArkTS has no global URL); only what the cookie matcher needs. */
function parseXuexitongUrl(value: string): XuexitongUrl | undefined {
  const m: RegExpExecArray | null = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^\/?#]+)([^?#]*)/.exec(value)
  if (m === null) return undefined
  const out: XuexitongUrl = new XuexitongUrl()
  out.scheme = m[1].toLowerCase()
  let host: string = m[2]
  const at: number = host.lastIndexOf('@')
  if (at >= 0) host = host.slice(at + 1)
  host = host.replace(/:\d+$/, '').toLowerCase()
  out.host = host
  out.path = m[3] === '' ? '/' : m[3]
  if (!out.path.startsWith('/')) out.path = '/' + out.path
  return out
}

export function xuexitongHostOfUrl(value: string): string {
  const u: XuexitongUrl | undefined = parseXuexitongUrl(value)
  return u === undefined ? '' : u.host
}

/**
 * The equivalent of iOS XuexitongClient.readPayload: HTTP errors here are classified
 * rather than treated as an expired session. 429/5xx remain a service failure.
 */
export function readXuexitongPayload(body: string, status: number, finalUrl: string, service: string): Record<string, unknown> {
  if (status === 401) throw new Error(XUEXITONG_SESSION_EXPIRED)
  if (status === 429) throw new Error(XUEXITONG_RATE_LIMITED)
  if (!Number.isInteger(status) || status < 200 || status > 299) throw new Error(XUEXITONG_SERVICE)
  const host: string = xuexitongHostOfUrl(finalUrl)
  if (host.indexOf('passport') >= 0) throw new Error(XUEXITONG_SESSION_EXPIRED)
  if (body.length > XUEXITONG_MAX_BODY) throw new Error(XUEXITONG_RESPONSE)
  const text: string = body.trim()
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) return parsed as Record<string, unknown>
  } catch { /* fall through to the HTML/noise classification below */ }
  if (text.startsWith('<')) {
    if (text.indexOf('登录') >= 0 || /fanyalogin/i.test(text)) throw new Error(XUEXITONG_SESSION_EXPIRED)
    throw new Error(XUEXITONG_RESPONSE)
  }
  throw new Error(XUEXITONG_RESPONSE)
}

/** Cross-subdomain cookie jar for chaoxing hosts (iOS MemoryCookieStore subset). */
export class XuexitongCookie {
  name: string = ''
  value: string = ''
  domain: string = ''
  path: string = '/'
  expiresAt: number = 0
  hostOnly: boolean = true
  secure: boolean = false
  httpOnly: boolean = false
}

function domainMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith('.' + domain)
}

export class XuexitongCookieJar {
  private cookies: XuexitongCookie[] = []

  constructor(serialized: string = '') {
    if (serialized !== '') this.load(serialized)
  }

  private matches(cookie: XuexitongCookie, host: string, path: string, https: boolean): boolean {
    if (cookie.secure && !https) return false
    const scoped: string = cookie.domain.toLowerCase()
    const hostOk: boolean = cookie.hostOnly ? host === scoped : domainMatches(host, scoped)
    const pathOk: boolean = path === cookie.path || path.startsWith(cookie.path.endsWith('/') ? cookie.path : cookie.path + '/')
    return hostOk && pathOk
  }

  /** Return the Cookie request-header for an origin URL. Path-specific cookies first. */
  header(url: string, now: number = Date.now()): string {
    const parsed: XuexitongUrl | undefined = parseXuexitongUrl(url)
    if (parsed === undefined) return ''
    const host: string = parsed.host
    const path: string = parsed.path
    const https: boolean = parsed.scheme === 'https'
    const allowed: XuexitongCookie[] = this.cookies.filter((c: XuexitongCookie): boolean =>
      (c.expiresAt === 0 || c.expiresAt > now) && this.matches(c, host, path, https))
    allowed.sort((a: XuexitongCookie, b: XuexitongCookie): number => b.path.length - a.path.length)
    const seen: Set<string> = new Set<string>()
    let out: string = ''
    for (let i: number = 0; i < allowed.length; i++) {
      if (seen.has(allowed[i].name)) continue
      seen.add(allowed[i].name)
      if (out !== '') out += '; '
      out += allowed[i].name + '=' + allowed[i].value
    }
    return out.length > 8192 ? '' : out
  }

  /** Absorb Set-Cookie lines after a response from url. Tolerant (skips malformed lines). */
  absorb(lines: string[], url: string, now: number = Date.now()): void {
    const parsed: XuexitongUrl | undefined = parseXuexitongUrl(url)
    if (parsed === undefined) return
    const host: string = parsed.host
    const https: boolean = parsed.scheme === 'https'
    const requestPath: string = parsed.path
    for (let i: number = 0; i < Math.min(lines.length, 64); i++) {
      const line: string = lines[i]
      if (line.length > 4096 || /[\r\n\0]/.test(line)) continue
      const fields: string[] = line.split(';')
      const first: string = fields.shift() || ''
      const eq: number = first.indexOf('=')
      if (eq <= 0) continue
      const name: string = first.slice(0, eq).trim()
      const value: string = first.slice(eq + 1).trim()
      if (!/^[^\s=;,]{1,80}$/.test(name)) continue
      let domain: string = host
      let declaredDomain: boolean = false
      let path: string = ''
      let maxAge: number | undefined
      let expiresAt: number = 0
      let secure: boolean = false
      let httpOnly: boolean = false
      for (let j: number = 0; j < fields.length; j++) {
        const part: string = fields[j].trim()
        const cut: number = part.indexOf('=')
        const key: string = (cut < 0 ? part : part.slice(0, cut)).trim().toLowerCase()
        const val: string = cut < 0 ? '' : part.slice(cut + 1).trim()
        if (key === 'domain' && val !== '') { domain = val.replace(/^\./, '').toLowerCase(); declaredDomain = true }
        else if (key === 'path' && val.startsWith('/')) path = val
        else if (key === 'max-age' && /^-?\d{1,10}$/.test(val)) maxAge = Number(val)
        else if (key === 'expires') { const t: number = Date.parse(val); if (Number.isFinite(t)) expiresAt = t }
        else if (key === 'secure') secure = true
        else if (key === 'httponly') httpOnly = true
      }
      if (domain === '' || !domainMatches(host, domain)) continue
      if (domain !== host && domain.indexOf('.') < 0) continue
      if (path === '') path = requestPath.slice(0, requestPath.lastIndexOf('/')) || '/'
      if (maxAge !== undefined) expiresAt = maxAge <= 0 ? now - 1 : now + maxAge * 1000
      if (secure && !https) continue
      const kept: XuexitongCookie[] = this.cookies.filter((c: XuexitongCookie): boolean =>
        !(c.name === name && c.domain.toLowerCase() === domain && c.path === path))
      this.cookies = kept
      if (value === '' || value.toLowerCase() === 'deleteme' || (expiresAt !== 0 && expiresAt <= now)) continue
      const cookie: XuexitongCookie = new XuexitongCookie()
      cookie.name = name; cookie.value = value; cookie.domain = domain; cookie.path = path
      cookie.expiresAt = expiresAt; cookie.hostOnly = !declaredDomain; cookie.secure = secure; cookie.httpOnly = httpOnly
      this.cookies.push(cookie)
      if (this.cookies.length > 200) this.cookies.shift()
    }
  }

  dump(now: number = Date.now()): string {
    return JSON.stringify(this.cookies.filter((c: XuexitongCookie): boolean => c.expiresAt === 0 || c.expiresAt > now))
  }

  load(serialized: string): void {
    if (serialized === '') { this.cookies = []; return }
    let parsed: unknown
    try { parsed = JSON.parse(serialized) as unknown } catch { throw new Error('XUEXITONG_INVALID_COOKIES') }
    if (!Array.isArray(parsed) || parsed.length > 200) throw new Error('XUEXITONG_INVALID_COOKIES')
    const next: XuexitongCookie[] = []
    for (let i: number = 0; i < parsed.length; i++) {
      const row: Record<string, unknown> | undefined = obj(parsed[i])
      if (!row || typeof row['name'] !== 'string' || typeof row['value'] !== 'string' ||
        typeof row['domain'] !== 'string' || typeof row['path'] !== 'string' ||
        !Number.isFinite(Number(row['expiresAt']))) throw new Error('XUEXITONG_INVALID_COOKIES')
      const c: XuexitongCookie = new XuexitongCookie()
      c.name = row['name'] as string; c.value = row['value'] as string; c.domain = row['domain'] as string; c.path = row['path'] as string
      c.expiresAt = Number(row['expiresAt']); c.hostOnly = row['hostOnly'] !== false; c.secure = row['secure'] === true; c.httpOnly = row['httpOnly'] === true
      next.push(c)
    }
    this.cookies = next
  }

  clear(): void { this.cookies = [] }
}

/** The read-only Xuexitong protocol client. No UI or storage code is imported here. */
export class XuexitongClient {
  private wire: XuexitongWire
  private cipher: XuexitongCipher
  private jar: XuexitongCookieJar
  private now: () => number

  constructor(wire: XuexitongWire, cipher: XuexitongCipher, jar: XuexitongCookieJar = new XuexitongCookieJar(),
    now: () => number = (): number => Date.now()) {
    this.wire = wire
    this.cipher = cipher
    this.jar = jar
    this.now = now
  }

  cookies(): string { return this.jar.dump(this.now()) }
  seedCookies(serialized: string): void { this.jar.load(serialized) }
  cookieHeader(url: string): string { return this.jar.header(url, this.now()) }

  private async request(method: string, origin: string, path: string, body: string = '', referer: string = ''): Promise<XuexitongHttpReply> {
    const url: string = origin + path
    const req: XuexitongHttpRequest = new XuexitongHttpRequest(method, origin, path, body, referer, this.jar.header(url, this.now()))
    let reply: XuexitongHttpReply
    try {
      reply = await this.wire.send(req)
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('XUEXITONG_')) throw error
      throw new Error(XUEXITONG_NETWORK)
    }
    if (reply === undefined || reply === null || !Number.isInteger(reply.status)) throw new Error(XUEXITONG_NETWORK)
    if (reply.body.length > XUEXITONG_MAX_BODY) throw new Error(XUEXITONG_RESPONSE)
    if (reply.cookies !== undefined && reply.cookies.length > 0) this.jar.absorb(reply.cookies, url, this.now())
    return reply
  }

  /** Login with the original fanyalogin form. Success is ONLY the server's JSON status=true. */
  async login(account: string, password: string): Promise<void> {
    const name: string = account.trim()
    if (name === '' || password === '' || name.length > 128 || password.length > 256) throw new Error(XUEXITONG_INVALID_INPUT)
    let encryptedAccount: string
    let encryptedPassword: string
    try {
      encryptedAccount = await this.cipher.encrypt(name)
      encryptedPassword = await this.cipher.encrypt(password)
    } catch {
      throw new Error(XUEXITONG_RESPONSE)
    }
    const body: string = xuexitongFormEncode([
      ['fid', '-1'], ['uname', encryptedAccount], ['password', encryptedPassword],
      ['refer', 'https%3A%2F%2Fi.chaoxing.com'], ['t', 'true'], ['forbidotherlogin', '0'],
      ['validate', ''], ['doubleFactorLogin', '0'], ['independentId', '0']
    ])
    const reply: XuexitongHttpReply = await this.request('POST', XUEXITONG_PASSPORT_ORIGIN, XUEXITONG_LOGIN_PATH, body)
    if (reply.status < 200 || reply.status > 299) throw new Error(XUEXITONG_SERVICE)
    const text: string = reply.body.trim()
    let json: Record<string, unknown> | undefined
    try { json = obj(JSON.parse(text)) } catch { json = undefined }
    if (!json) {
      if (text.startsWith('<')) throw new Error(XUEXITONG_CAPTCHA)
      throw new Error(XUEXITONG_RESPONSE)
    }
    const ok: boolean = json['status'] === true
    if (ok) return
    const msg: string = xuexitongClean(json['msg2'])
    if (/验证码|安全验证|人机验证|滑块/.test(msg)) throw new Error(XUEXITONG_CAPTCHA)
    throw new Error(XUEXITONG_LOGIN_FAILED)
  }

  async fetchNotices(maxPages: number = 2): Promise<XuexitongNotice[]> {
    const result: XuexitongNotice[] = []
    let lastId: string = ''
    let page: number = 0
    const limit: number = Math.max(1, Math.floor(maxPages))
    const visited: Set<string> = new Set<string>()
    while (page < limit) {
      const form: string = xuexitongFormEncode([
        ['type', '0'], ['notice_type', '0'], ['lastValue', lastId], ['sort', '0'],
        ['folderUUID', ''], ['kw', ''], ['startTime', ''], ['endTime', ''], ['gKw', ''], ['gName', ''],
        ['year', ''], ['tag', ''], ['fidsCode', ''], ['filterSenderPuids', ''], ['filterTags', '']
      ])
      const reply: XuexitongHttpReply = await this.request('POST', XUEXITONG_NOTICE_ORIGIN, XUEXITONG_NOTICE_PATH, form, XUEXITONG_NOTICE_REFERER)
      const json: Record<string, unknown> = readXuexitongPayload(reply.body, reply.status, reply.finalUrl, '学习通通知')
      if (json['status'] !== true) {
        const msg: string = xuexitongClean(json['msg'])
        if (/登录|失效|未授权/.test(msg)) throw new Error(XUEXITONG_SESSION_EXPIRED)
        throw new Error(XUEXITONG_SERVICE)
      }
      const noticesObj: Record<string, unknown> | undefined = obj(json['notices'])
      const listRaw: unknown = noticesObj ? noticesObj['list'] : undefined
      if (!noticesObj || !Array.isArray(listRaw)) throw new Error(XUEXITONG_RESPONSE)
      const list: unknown[] = listRaw as unknown[]
      for (let i: number = 0; i < list.length; i++) {
        const item: Record<string, unknown> | undefined = obj(list[i])
        if (item) result.push(xuexitongParseNotice(item))
      }
      const next: string = xuexitongClean(noticesObj['lastGetId'])
      const lastPage: boolean = noticesObj['lastPage'] === true
      page++
      if (lastPage || next === '' || list.length === 0 || visited.has(next)) break
      visited.add(next)
      lastId = next
    }
    const seen: Set<string> = new Set<string>()
    const out: XuexitongNotice[] = []
    for (let i: number = 0; i < result.length; i++) {
      if (!seen.has(result[i].id)) { seen.add(result[i].id); out.push(result[i]) }
    }
    return out
  }

  async fetchSchedule(week?: number): Promise<XuexitongTimetable> {
    const fields: [string, string][] = []
    if (week !== undefined) fields.push(['week', String(week)])
    const reply: XuexitongHttpReply = await this.request('POST', XUEXITONG_SCHEDULE_ORIGIN, XUEXITONG_SCHEDULE_PATH,
      xuexitongFormEncode(fields), XUEXITONG_SCHEDULE_REFERER)
    const json: Record<string, unknown> = readXuexitongPayload(reply.body, reply.status, reply.finalUrl, '学习通课表')
    if (intVal(json['result']) !== 1) {
      const msg: string = xuexitongClean(json['msg'])
      if (/登录|失效|未授权/.test(msg)) throw new Error(XUEXITONG_SESSION_EXPIRED)
      throw new Error(XUEXITONG_SERVICE)
    }
    const data: Record<string, unknown> | undefined = obj(json['data'])
    if (!data) throw new Error(XUEXITONG_RESPONSE)
    const curriculum: Record<string, unknown> = obj(data['curriculum']) ?? {}
    const lessonArray: unknown = data['lessonArray']
    if (!Array.isArray(lessonArray)) throw new Error(XUEXITONG_RESPONSE)
    const timetable: XuexitongTimetable = new XuexitongTimetable()
    timetable.schoolYear = xuexitongClean(curriculum['schoolYear'])
    timetable.semester = xuexitongClean(curriculum['semester'])
    timetable.userName = xuexitongClean(curriculum['userName'])
    timetable.className = xuexitongClean(curriculum['className']) === '' ? xuexitongClean(curriculum['class_name']) : xuexitongClean(curriculum['className'])
    timetable.firstWeekDate = intVal(curriculum['firstWeekDate']) > 0 ? intVal(curriculum['firstWeekDate']) : intVal(curriculum['firstWeekDateReal'])
    timetable.currentWeek = intVal(curriculum['realCurrentWeek']) > 0 ? intVal(curriculum['realCurrentWeek']) : intVal(curriculum['currentWeek'])
    timetable.maxWeek = intVal(curriculum['maxWeek']) > 0 ? intVal(curriculum['maxWeek']) : 20
    timetable.sectionTimes = parseSectionTimes(curriculum)
    const lessons: XuexitongLesson[] = []
    for (let i: number = 0; i < lessonArray.length; i++) {
      const item: Record<string, unknown> | undefined = obj(lessonArray[i])
      if (!item) continue
      const lesson: XuexitongLesson = parseLesson(item, week)
      if (lesson.name !== '') lessons.push(lesson)
    }
    timetable.lessons = lessons
    return timetable
  }

  /** Follow iOS fullSchedule: query every week by maxWeek, merge by lesson identity. */
  async fetchFullSchedule(): Promise<XuexitongFullSchedule> {
    const initial: XuexitongTimetable = await this.fetchSchedule()
    const maxWeek: number = Math.min(Math.max(1, initial.maxWeek), 30)
    const collected: Map<string, { lesson: XuexitongLesson; weeks: Set<number> }> = new Map<string, { lesson: XuexitongLesson; weeks: Set<number> }>()
    let emptyWeeks: number = 0
    for (let week: number = 1; week <= maxWeek; week++) {
      const timetable: XuexitongTimetable = week === initial.currentWeek ? initial : await this.fetchSchedule(week)
      if (timetable.lessons.length === 0) {
        emptyWeeks++
        if (emptyWeeks === 4) break
        continue
      }
      emptyWeeks = 0
      for (let i: number = 0; i < timetable.lessons.length; i++) {
        const lesson: XuexitongLesson = timetable.lessons[i]
        const key: string = [lesson.lessonId, lesson.name, String(lesson.dayOfWeek), String(lesson.beginNumber), String(lesson.length), lesson.location, lesson.teacher].join('|')
        let entry = collected.get(key)
        if (entry === undefined) { entry = { lesson: lesson, weeks: new Set<number>() }; collected.set(key, entry) }
        for (let j: number = 0; j < lesson.weeks.length; j++) if (lesson.weeks[j] > 0) entry.weeks.add(lesson.weeks[j])
        entry.weeks.add(week)
      }
    }
    const blocks: XuexitongBlock[] = []
    collected.forEach((entry: { lesson: XuexitongLesson; weeks: Set<number> }) => {
      const weeks: number[] = Array.from(entry.weeks).filter((n: number): boolean => n > 0).sort((a: number, b: number): number => a - b)
      const block: XuexitongBlock = new XuexitongBlock()
      block.name = entry.lesson.name; block.place = entry.lesson.location; block.teacher = entry.lesson.teacher
      block.dayOfWeek = entry.lesson.dayOfWeek; block.startPeriod = entry.lesson.beginNumber
      block.endPeriod = entry.lesson.beginNumber + entry.lesson.length - 1
      block.weeks = weeks; block.weeksText = xuexitongCompressWeeks(weeks); block.lessonId = entry.lesson.lessonId
      blocks.push(block)
    })
    blocks.sort((a: XuexitongBlock, b: XuexitongBlock): number => {
      if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek
      if (a.startPeriod !== b.startPeriod) return a.startPeriod - b.startPeriod
      return a.lessonId < b.lessonId ? -1 : (a.lessonId > b.lessonId ? 1 : 0)
    })
    const result: XuexitongFullSchedule = new XuexitongFullSchedule()
    result.schoolYear = initial.schoolYear; result.semester = initial.semester; result.userName = initial.userName
    result.className = initial.className; result.firstWeekDate = initial.firstWeekDate; result.currentWeek = initial.currentWeek
    result.maxWeek = maxWeek; result.sectionTimes = initial.sectionTimes; result.blocks = blocks
    return result
  }
}
