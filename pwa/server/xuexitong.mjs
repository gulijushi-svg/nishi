import crypto from 'node:crypto'
import { CookieJar, extractSetCookies } from './sessions.mjs'
import { parseWeeks } from '../import.js'

const PASSPORT_ORIGIN = 'https://passport2.chaoxing.com'
const NOTICE_ORIGIN = 'https://notice.chaoxing.com'
const SCHEDULE_ORIGIN = 'https://kb.chaoxing.com'
const AES_KEY = Buffer.from('u2oh6Vu^HWe4_AES', 'utf8')
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'

export function xuexitongEncrypt(text) {
  const cipher = crypto.createCipheriv('aes-128-cbc', AES_KEY, AES_KEY)
  return Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]).toString('base64')
}

export function stripHtml(raw) {
  if (!raw || !String(raw).trim()) return ''
  return String(raw)
    .replace(/\r\n?/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div)>/gi, '\n')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code)
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''
    })
    .split('\n').map(line => line.trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function classifyNotice(title, content) {
  const text = `${title}\n${content}`
  if (/签到|手势签到|位置签到|签到码|扫码签到/.test(text)) return 'SIGNIN'
  if (/作业|测验|测试|实验报告|提交|截止|习题|考试|小组任务/.test(text)) return 'HOMEWORK'
  if (/公告|通知|调课|停课|补课|讲座|活动|课程安排|课件|资料|附件/.test(text)) return 'ANNOUNCEMENT'
  return 'OTHER'
}

export function extractDeadline(title, content) {
  const text = `${title}\n${content}`
  const patterns = [
    /(?:截止|结束)时间[：:\s]*([^\n，。；;]{1,28})/,
    /截止(?:时间|日期)?[：:\s]*([^\n，。；;]{1,28})/,
    /(?:请)?于\s*([^\n，。；;]{1,24}?)\s*(?:前|之前)/,
    /([本今明后]?周[一二三四五六日天]\s*(?:\d{1,2}[:：]\d{2})?)/,
    /(\d{1,2}月\d{1,2}日(?:\s*\d{1,2}[:：]\d{2})?)/,
  ]
  for (const re of patterns) {
    const m = re.exec(text)
    if (m?.[1]) {
      const clean = m[1].replace(/^[ ：:，,。；;\t]+|[ ：:，,。；;\t]+$/g, '')
      if (clean) return clean.slice(0, 28)
    }
  }
  return ''
}

function parseAttachment(raw) {
  if (!raw || raw === '[]' || raw === 'null') return null
  let parsed
  try { parsed = typeof raw === 'string' ? JSON.parse(raw) : raw } catch { return null }
  const first = Array.isArray(parsed) ? parsed[0] : parsed
  if (!first || typeof first !== 'object') return null
  if (first.att_web) {
    return {
      name: String(first.att_web.title || first.att_web.atypeName || '').trim(),
      url: String(first.att_web.url || '').trim(),
      kind: String(first.att_web.examOrWork || 'work').trim(),
    }
  }
  if (first.att_clouddisk) {
    return {
      name: String(first.att_clouddisk.name || '').trim(),
      url: String(first.att_clouddisk.downPath || '').trim(),
      kind: 'file',
    }
  }
  return null
}

export function parseNotice(item) {
  const title = stripHtml(item.title)
  const content = stripHtml(item.content)
  const sender = stripHtml(item.createrName)
  const timeText = String(item.completeTime ?? '').trim()
  const id = String(
    item.idCode || item.uuid || item.id || item.noticeId || item.noticeid || item.notice_id || '',
  ).trim() || crypto.createHash('sha256').update(`${title}|${timeText}|${sender}`).digest('hex').slice(0, 32)
  const attachment = parseAttachment(item.attachment)
  const unread = item.isread === undefined || item.isread === null || item.isread === 0 || item.isread === '0' || item.isread === false
  return {
    id,
    title,
    content,
    sender,
    timeText,
    unread,
    category: classifyNotice(title, content),
    deadline: extractDeadline(title, content),
    attachmentName: attachment?.name || '',
    attachmentUrl: attachment?.url || '',
    attachmentKind: attachment?.kind || '',
  }
}

// 归并同 taskrefId 的重复催交提醒为一条待办，并抽取课表异动（调课/互调/停课/另行通知）。
export function summarizeNotices(notices) {
  const taskMap = new Map()
  const changes = []

  for (const n of notices) {
    if (n.attachmentKind === 'work' || n.attachmentKind === 'exam') {
      const refMatch = /taskrefId=([^&#]+)/.exec(n.attachmentUrl)
      const key = refMatch ? `${n.attachmentKind}:${refMatch[1]}` : `${n.attachmentKind}:${n.id}`
      const course = /^课程名称\s*[:：]\s*(.+)$/m.exec(n.content)?.[1]?.trim() || n.sender
      const taskTitle = /^(?:作业名称|作业标题|考试名称|试卷名称)\s*[:：]\s*(.+)$/m.exec(n.content)?.[1]?.trim()
        || n.attachmentName || n.title
      const notSubmitted = /仍未提交|尚未提交|未提交/.test(n.content)
      const prev = taskMap.get(key)
      if (!prev) {
        taskMap.set(key, {
          key,
          kind: n.attachmentKind === 'exam' ? '考试' : '作业',
          courseName: course,
          title: taskTitle,
          deadline: n.deadline,
          notSubmitted,
          reminderCount: 1,
          timeText: n.timeText,
          url: n.attachmentUrl,
        })
      } else {
        prev.reminderCount += 1
        if (!prev.deadline && n.deadline) prev.deadline = n.deadline
        if (notSubmitted) prev.notSubmitted = true
      }
    }

    const full = `${n.title}\n${n.content}`
    if (/调课|互调|停课|补课|改到|调整至|教室变更|另行通知/.test(full)) {
      const kind = /互调/.test(full) ? 'SWAP'
        : /停课/.test(full) && !/调到|改到|调整至|补课/.test(full) ? 'CANCEL'
        : /调到|改到|调整至|补课|教室变更/.test(full) ? 'MOVE'
        : 'SYNC_HINT'
      const courseName = /^课程名称\s*[:：]\s*(.+)$/m.exec(n.content)?.[1]?.trim() || n.title.slice(0, 24)
      const periodMatch = /(?:调到|改到|调整至|改为)[^\n。；]{0,20}?第?\s*(\d{1,2})(?:\s*[-–到至]\s*(\d{1,2}))?\s*节/.exec(full)
      const dayMatch = /(?:调到|改到|调整至|改为)[^\n。；]{0,16}?(?:星期|周)([一二三四五六日天])/.exec(full)
      const placeMatch = /(?:地点|教室)[：:\s为]*([^\n，。；;]{2,24})/.exec(full)
      const dayMap = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 }
      const toDay = dayMatch ? dayMap[dayMatch[1]] : null
      const toStart = periodMatch ? Number(periodMatch[1]) : null
      const toEnd = periodMatch ? Number(periodMatch[2] || periodMatch[1]) : null
      changes.push({
        noticeId: n.id,
        kind,
        kindLabel: { MOVE: '调课', SWAP: '互调', CANCEL: '停课', SYNC_HINT: '课表提醒' }[kind],
        courseName,
        toDay,
        toStartPeriod: toStart,
        toEndPeriod: toEnd,
        place: placeMatch?.[1]?.trim() || '',
        excerpt: (n.content || n.title).replace(/\s+/g, ' ').slice(0, 100),
        timeText: n.timeText,
      })
    }
  }

  return {
    tasks: [...taskMap.values()],
    changes,
    notices,
  }
}

export class XuexitongClient {
  constructor(fetchImpl = fetch, jar = new CookieJar()) {
    this.fetch = fetchImpl
    this.jar = jar
  }

  async post(origin, path, fields, referer = '') {
    const url = origin + path
    const headers = {
      'User-Agent': UA,
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      Accept: 'application/json, text/plain, */*',
    }
    const cookie = this.jar.header(url)
    if (cookie) headers.Cookie = cookie
    if (referer) headers.Referer = referer
    let res
    try {
      res = await this.fetch(url, {
        method: 'POST',
        headers,
        body: new URLSearchParams(fields).toString(),
        signal: AbortSignal.timeout(20_000),
      })
    } catch {
      throw new Error('连接学习通失败，请检查网络后重试')
    }
    this.jar.absorb(extractSetCookies(res.headers), url)
    const text = await res.text()
    return { status: res.status, text, finalUrl: res.url || url }
  }

  async login(account, password) {
    const user = String(account ?? '').trim()
    const pass = String(password ?? '')
    if (!user || !pass) throw new Error('请输入学习通手机号和密码')

    const res = await this.post(PASSPORT_ORIGIN, '/fanyalogin', [
      ['fid', '-1'],
      ['uname', xuexitongEncrypt(user)],
      ['password', xuexitongEncrypt(pass)],
      ['refer', 'https%3A%2F%2Fi.chaoxing.com'],
      ['t', 'true'],
      ['forbidotherlogin', '0'],
      ['validate', ''],
      ['doubleFactorLogin', '0'],
      ['independentId', '0'],
    ])
    if (res.status < 200 || res.status >= 300) throw new Error('学习通服务暂时不可用')
    let json
    try { json = JSON.parse(res.text) } catch {
      if (res.text.trim().startsWith('<')) throw new Error('学习通触发了安全验证，请先在官方 App 登录一次')
      throw new Error('学习通返回数据异常')
    }
    if (json?.status === true) return { account: user }
    const msg = String(json?.msg2 || '')
    if (/验证码|安全验证|滑块|人机/.test(msg)) throw new Error('学习通触发了安全验证，请先在官方 App 登录一次')
    throw new Error(msg || '学习通账号或密码不正确')
  }

  async fetchNotices(maxPages = 2) {
    const all = []
    let lastId = ''
    const visited = new Set()
    for (let page = 0; page < Math.max(1, Math.min(5, maxPages)); page++) {
      const res = await this.post(NOTICE_ORIGIN, '/pc/notice/getNoticeList', [
        ['type', '0'], ['notice_type', '0'], ['lastValue', lastId], ['sort', '0'],
        ['folderUUID', ''], ['kw', ''], ['startTime', ''], ['endTime', ''],
        ['gKw', ''], ['gName', ''], ['year', ''], ['tag', ''],
        ['fidsCode', ''], ['filterSenderPuids', ''], ['filterTags', ''],
      ], `${NOTICE_ORIGIN}/pc/notice/myNotice`)
      if (res.status === 401 || res.finalUrl.includes('passport')) throw new Error('学习通登录已失效，请重新登录')
      if (res.status === 429) throw new Error('学习通访问频繁，请稍后再试')
      let json
      try { json = JSON.parse(res.text) } catch { throw new Error('学习通登录已失效，请重新登录') }
      if (json?.status !== true) {
        if (/登录|失效|未授权/.test(String(json?.msg || ''))) throw new Error('学习通登录已失效，请重新登录')
        throw new Error('读取学习通通知失败')
      }
      const list = Array.isArray(json?.notices?.list) ? json.notices.list : []
      for (const item of list) all.push(parseNotice(item))
      const next = String(json?.notices?.lastGetId || '').trim()
      if (json?.notices?.lastPage === true || !next || !list.length || visited.has(next)) break
      visited.add(next)
      lastId = next
    }
    const dedup = [...new Map(all.map(n => [n.id, n])).values()]
    return summarizeNotices(dedup)
  }

  async fetchWeekSchedule(week) {
    const fields = week !== undefined ? [['week', String(week)]] : []
    const res = await this.post(SCHEDULE_ORIGIN, '/pc/curriculum/getMyLessons', fields, `${SCHEDULE_ORIGIN}/pc/curriculum/index`)
    if (res.status === 401 || res.finalUrl.includes('passport')) throw new Error('学习通登录已失效，请重新登录')
    let json
    try { json = JSON.parse(res.text) } catch { throw new Error('学习通课表接口返回异常') }
    if (Number(json?.result) !== 1) throw new Error('学习通课表读取失败，请重新登录')
    const data = json?.data || {}
    const curriculum = data.curriculum || {}
    const lessons = Array.isArray(data.lessonArray) ? data.lessonArray : []
    return {
      maxWeek: Math.min(30, Math.max(1, Number(curriculum.maxWeek) || 18)),
      currentWeek: Number(curriculum.realCurrentWeek || curriculum.currentWeek) || 1,
      lessons,
    }
  }

  async fetchFullSchedule() {
    const initial = await this.fetchWeekSchedule()
    const collected = new Map()
    let emptyWeeks = 0
    for (let wk = 1; wk <= initial.maxWeek; wk++) {
      const page = wk === initial.currentWeek ? initial : await this.fetchWeekSchedule(wk)
      if (!page.lessons.length) {
        emptyWeeks += 1
        if (emptyWeeks >= 4) break
        continue
      }
      emptyWeeks = 0
      for (const item of page.lessons) {
        const name = String(item?.name || item?.courseName || '').trim()
        if (!name) continue
        const dayOfWeek = Math.max(1, Math.min(7, Number(item?.dayOfWeek) || 1))
        const startPeriod = Math.max(1, Math.min(13, Number(item?.beginNumber) || 1))
        const len = Math.max(1, Number(item?.length) || 1)
        const endPeriod = Math.min(13, startPeriod + len - 1)
        const place = String(item?.location || '').trim()
        const teacher = String(item?.teacherName || '').trim()
        const weeks = parseWeeks(String(item?.weeks || ''))
        const key = `${name}|${dayOfWeek}|${startPeriod}|${endPeriod}|${place}|${teacher}`
        const prev = collected.get(key) || { name, place, teacher, campus: '', dayOfWeek, startPeriod, endPeriod, weeks: new Set() }
        for (const w of weeks) prev.weeks.add(w)
        prev.weeks.add(wk)
        collected.set(key, prev)
      }
    }
    const courses = [...collected.values()]
      .map(c => ({ ...c, weeks: [...c.weeks].filter(w => w >= 1 && w <= 30).sort((a, b) => a - b) }))
      .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startPeriod - b.startPeriod)
    if (!courses.length) throw new Error('已登录学习通，但未解析到课程')
    return { courses, maxWeek: initial.maxWeek }
  }
}
