import { AcademicData, AcademicRecord, AcademicTerm, SchoolFields, hasTerm, schoolText } from './AcademicData'
import { parseAcademic, parseGradeHistory } from './AcademicParser'
import { NoticePage, parseLearningPage } from './LearningParser'

// A provider may service these fixed READ queries only in an explicitly authorized
// first-party session. No Cookie, password or arbitrary URL flows through ArkUI.
export class AcademicQuery {
  origin: string = 'https://jwgl.zznu.edu.cn'
  path: string = ''
  method: string = 'POST'
  form: string = ''
}

export interface AcademicFeed {
  read(query: AcademicQuery): Promise<string>
  active(): boolean
}

export function academicQuery(kind: string, year: number, semester: number, cursor: string = ''): AcademicQuery {
  const selected: AcademicTerm = new AcademicTerm(year, semester)
  const xqm: string = selected.semester === 1 ? '3' : (selected.semester === 2 ? '12' : '16')
  const req: AcademicQuery = new AcademicQuery()
  const paging: string = '_search=false&nd=' + Date.now().toString() + '&queryModel.currentPage=1&time=0'
  switch (kind) {
    case 'grades':
    case 'gradesBackup':
    case 'exams':
      if (kind === 'exams') {
        req.path = '/jwglxt/kwgl/kscx_cxXsksxxIndex.html?doType=query&gnmkdm=N358105'
      } else {
        const page: string = kind === 'grades' ? 'cjcx_cxXsgrcj' : 'cjcx_cxDgXscj'
        req.path = '/jwglxt/cjcx/' + page + '.html?doType=query&gnmkdm=N305005'
      }
      req.form = 'xnm=' + selected.year + '&xqm=' + xqm + '&' + paging +
        '&queryModel.showCount=100&queryModel.sortName=&queryModel.sortOrder=asc'
      break
    case 'news':
      req.path = '/jwglxt/xtgl/index_cxDbsy.html?doType=query'
      req.form = 'sfyy=0&flag=1&' + paging +
        '&queryModel.showCount=1000&queryModel.sortName=cjsj&queryModel.sortOrder=desc'
      break
    case 'selected':
      req.path = '/jwglxt/xsxk/zzxkyzb_cxZzxkYzbChoosedDisplay.html?gnmkdm=N253512'
      req.form = 'xkxnm=' + selected.year + '&xkxqm=' + xqm
      break
    case 'overview':
      req.path = '/jwglxt/xsxy/xsxyqk_cxXsxyqkIndex.html?gnmkdm=N105515&layout=default'
      req.method = 'GET'
      break
    case 'notices':
      if (cursor !== '' && !/^[A-Za-z0-9_.:-]{1,200}$/.test(cursor)) throw new Error('INVALID_CURSOR')
      req.origin = 'https://notice.chaoxing.com'
      req.path = '/pc/notice/getNoticeList'
      req.form = 'type=0&notice_type=0&lastValue=' + encodeURIComponent(cursor) +
        '&sort=0&folderUUID=&kw=&startTime=&endTime=&gKw=&gName=&year=&tag=&fidsCode=&filterSenderPuids=&filterTags='
      break
    default: throw new Error('UNSUPPORTED_QUERY')
  }
  return req
}

async function readPage(feed: AcademicFeed, query: AcademicQuery): Promise<string> {
  if (!feed.active()) throw new Error('SESSION_CHANGED')
  const raw: string = await feed.read(query)
  if (!feed.active()) throw new Error('SESSION_CHANGED')
  return raw
}

export async function fetchAcademic(feed: AcademicFeed, kind: string, term: AcademicTerm): Promise<AcademicData> {
  if (kind !== 'notices') {
    const raw: string = await readPage(feed, academicQuery(kind, term.year, term.semester))
    const data: AcademicData = parseAcademic(raw, kind, term)
    if (hasTerm(kind) && (data.year !== term.year || data.semester !== term.semester)) throw new Error('TERM_MISMATCH')
    return data
  }
  const data: AcademicData = new AcademicData()
  data.kind = 'notices'
  data.received = Date.now()
  const seen: Set<string> = new Set<string>()
  const visited: Set<string> = new Set<string>()
  let cursor: string = ''
  for (let i: number = 0; i < 2; i++) {
    const raw: string = await readPage(feed, academicQuery('notices', term.year, term.semester, cursor))
    const page: NoticePage = parseLearningPage(raw, data.received)
    page.rows.forEach((row: AcademicRecord) => {
      if (seen.has(row.key)) return
      seen.add(row.key)
      data.rows.push(row)
    })
    if (page.cursor === '' || visited.has(page.cursor) || page.rows.length === 0) break
    cursor = page.cursor
    visited.add(cursor)
  }
  return data
}

export class WebGradeResult {
  data: AcademicData = new AcademicData()
  verifiedStudent: string = ''
}

function gradeResponse(raw: string, term: AcademicTerm): WebGradeResult {
  const result: WebGradeResult = new WebGradeResult()
  result.data = parseAcademic(raw, 'grades', term)
  if (result.data.year !== term.year || result.data.semester !== term.semester) throw new Error('TERM_MISMATCH')
  try {
    if (!raw.trim().startsWith('{')) return result
    const root: SchoolFields = JSON.parse(raw) as SchoolFields
    let nested: Object = root['data']
    if (typeof nested === 'string') nested = JSON.parse(nested) as Object
    let own: Object = root['xsxx']
    if (!own && typeof nested === 'object' && nested !== null && !Array.isArray(nested)) own = (nested as SchoolFields)['xsxx']
    if (!own || typeof own !== 'object' || Array.isArray(own)) return result
    const number: string = schoolText(own as SchoolFields, ['XH_ID', 'XH', 'xh', 'xh_id'])
    if (/^[A-Za-z0-9._-]{4,48}$/.test(number)) result.verifiedStudent = number
  } catch {
    // A verified grade response can lack a provable owner. It remains temporary.
  }
  return result
}

/** The original GradeWebImportActivity tries these two fixed paths, in order.
 * A changed/expired session and a mismatched term must never trigger a retry. */
export async function fetchWebGradeEvidence(feed: AcademicFeed, term: AcademicTerm): Promise<WebGradeResult> {
  try {
    return gradeResponse(await readPage(feed, academicQuery('grades', term.year, term.semester)), term)
  } catch (failure) {
    const code: string = failure instanceof Error ? failure.message : 'GRADE_QUERY_FAILED'
    if (!feed.active() || ['SESSION_CHANGED', 'SESSION_REQUIRED', 'SESSION_EXPIRED', 'TERM_MISMATCH', 'RATE_LIMITED'].includes(code)) {
      throw new Error(code)
    }
  }
  return gradeResponse(await readPage(feed, academicQuery('gradesBackup', term.year, term.semester)), term)
}

export async function fetchWebGrades(feed: AcademicFeed, term: AcademicTerm): Promise<AcademicData> {
  return (await fetchWebGradeEvidence(feed, term)).data
}

function cannotRetryGrade(code: string): boolean {
  return ['SESSION_CHANGED', 'SESSION_REQUIRED', 'SESSION_EXPIRED', 'OWNER_MISMATCH', 'RATE_LIMITED'].includes(code)
}

export async function fetchGradeHistory(feed: AcademicFeed, preferred: AcademicTerm, account: string): Promise<AcademicData[]> {
  for (const kind of ['grades', 'gradesBackup']) {
    const request = academicQuery(kind, preferred.year, preferred.semester)
    request.form = 'xnm=&xqm=&_search=false&nd=' + Date.now() +
      '&queryModel.showCount=500&queryModel.currentPage=1&queryModel.sortName=&queryModel.sortOrder=asc&time=0'
    try {
      const response = await readPage(feed, request)
      const groups = parseGradeHistory(response, preferred, account)
      if (groups.length > 0) return groups
    } catch (error) {
      const code = error instanceof Error ? error.message : 'GRADE_QUERY_FAILED'
      if (!feed.active() || cannotRetryGrade(code)) throw new Error(code)
    }
  }
  // As in AcademicClient.fetchAllGrades, fall back to the previous four regular terms.
  let cursor = preferred
  let failure: string = ''
  const result: AcademicData[] = []
  for (let i: number = 0; i < 4; i++) {
    try {
      const evidence = await fetchWebGradeEvidence(feed, cursor)
      if (evidence.verifiedStudent !== '' && evidence.verifiedStudent !== account) throw new Error('OWNER_MISMATCH')
      if (i === 0 || evidence.data.rows.length > 0) result.push(evidence.data)
    } catch (error) {
      const code = error instanceof Error ? error.message : 'GRADE_QUERY_FAILED'
      if (!feed.active() || cannotRetryGrade(code)) throw new Error(code)
      if (!failure) failure = code
    }
    if (cursor.year === 1900 && cursor.semester === 1) break
    cursor = cursor.semester > 1 ? new AcademicTerm(cursor.year, cursor.semester - 1) :
      new AcademicTerm(cursor.year - 1, 2)
  }
  if (result.length === 0) throw new Error(failure || 'GRADE_QUERY_FAILED')
  return result
}

export class LearningResult {
  results: AcademicData[] = []
  failed: string[] = []
}

/** SwiftUI LearningEntryView reloads all four tabs, even when the grades tab is selected. */
export async function fetchLearning(feed: AcademicFeed, term: AcademicTerm, account: string,
  bulk: boolean): Promise<LearningResult> {
  const result = new LearningResult()
  const scopes: string[] = ['grades', 'exams', 'news', 'selected', 'overview']
  const labels: string[] = ['成绩', '考试', '公告', '已选课程', '学业概览']
  for (let index: number = 0; index < scopes.length; index++) {
    if (!feed.active()) throw new Error('SESSION_CHANGED')
    const kind = scopes[index]
    try {
      if (kind === 'grades') {
        if (bulk) {
          const grades = await fetchGradeHistory(feed, term, account)
          result.results = result.results.concat(grades)
        } else {
          const record = await fetchWebGradeEvidence(feed, term)
          if (record.verifiedStudent && record.verifiedStudent !== account) throw new Error('OWNER_MISMATCH')
          result.results.push(record.data)
        }
      } else {
        result.results.push(await fetchAcademic(feed, kind, term))
      }
    } catch (error) {
      const code = error instanceof Error ? error.message : 'UNAVAILABLE'
      if (!feed.active() || cannotRetryGrade(code)) throw new Error(code)
      if (kind !== 'overview') result.failed.push(labels[index])
    }
  }
  return result
}
