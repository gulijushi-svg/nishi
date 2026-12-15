import { AcademicData, AcademicRecord } from './AcademicData'
import { XuexitongClient, XuexitongNotice, xuexitongCategoryLabel } from './XuexitongClient'

/**
 * Optional bridge from the new XuexitongClient protocol to the existing NoticeCenter
 * model (AcademicData / AcademicRecord). Pure data shaping: no network, no storage.
 *
 * The existing NoticeCenter.loadNotices hook expects AcademicData with rows that
 * LearningParser's coursework()/courseChanges() understand. This module provides
 * the missing adapter only; wiring it in pages/Index.ets remains a UI-hook task.
 */

function firstMatch(regex: RegExp, text: string): string {
  const match: RegExpExecArray | null = regex.exec(text)
  return match === null || match[1] === undefined ? '' : match[1].trim()
}

function taskRefId(url: string): string {
  return firstMatch(/[?&]taskrefId=([A-Za-z0-9_-]{1,128})(?:[&#]|$)/i, url.replace(/&amp;/g, '&'))
}

function assignmentName(row: AcademicRecord): string {
  const name: string = firstMatch(/^(?:作业名称|作业标题|考试名称|试卷名称)\s*[:：]\s*([^\n]+)/m, row.detail)
  return name === '' ? row.attachment : name
}

/** Mirrors LearningParser.parseMessage's field mapping closely enough for NoticeCenter. */
export function xuexitongNoticeRecord(notice: XuexitongNotice): AcademicRecord {
  const row: AcademicRecord = new AcademicRecord()
  row.title = notice.title !== '' ? notice.title : xuexitongCategoryLabel(notice.category)
  row.detail = notice.content
  row.owner = notice.sender
  row.time = notice.timeText
  row.publishedAt = notice.timeMillis
  row.unread = notice.serverUnread
  row.category = xuexitongCategoryLabel(notice.category)
  row.key = notice.id === '' ? 'xuexitong:' + row.title : 'id:' + notice.id
  row.course = firstMatch(/^课程名称\s*[:：]\s*([^\n]+)/m, row.detail)
  if (row.course === '') row.course = firstMatch(/《([^》\n]{1,60})》/, row.title + '\n' + row.detail)
  row.attachment = notice.attachmentName
  const ref: string = taskRefId(notice.attachmentUrl)
  let kind: string = notice.attachmentKind
  if (kind === '' && ref !== '' && /作业/.test(notice.title)) kind = 'work'
  if (kind === 'work' || kind === 'exam') {
    row.taskKind = kind
    const name: string = assignmentName(row)
    if (ref !== '') row.group = kind + ':id:' + ref
    else if (name !== '' && row.course !== '') row.group = kind + ':course:' + row.course + '\n' + name
    else row.group = kind + ':notice:' + row.key
  }
  return row
}

/** For `NoticeCenter.loadNotices: () => Promise<AcademicData>`. */
export function xuexitongNoticeData(notices: XuexitongNotice[], received: number = Date.now()): AcademicData {
  const data: AcademicData = new AcademicData()
  data.kind = 'notices'
  data.year = 0
  data.semester = 0
  data.received = received
  data.fallback = false
  const seen: Set<string> = new Set<string>()
  for (let i: number = 0; i < notices.length; i++) {
    const row: AcademicRecord = xuexitongNoticeRecord(notices[i])
    if (seen.has(row.key)) continue
    seen.add(row.key)
    data.rows.push(row)
  }
  data.rows.sort((a: AcademicRecord, b: AcademicRecord): number => b.publishedAt - a.publishedAt)
  return data
}

/** One-call convenience for a future hook; does not itself touch AppStorage. */
export async function loadXuexitongNotices(client: XuexitongClient, maxPages: number = 2): Promise<AcademicData> {
  return xuexitongNoticeData(await client.fetchNotices(maxPages))
}
