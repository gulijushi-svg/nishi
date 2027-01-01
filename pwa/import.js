import { DEFAULT_PERIODS } from './calendar.js'
import { normalizeGrade } from './grades.js'

const MAX_PERIOD = DEFAULT_PERIODS.length
const MAX_WEEK = 30

function firstString(obj, keys) {
  if (!obj || typeof obj !== 'object') return ''
  for (const key of keys) {
    const val = obj[key]
    if (val === null || val === undefined) continue
    const text = String(val).trim()
    if (text && text.toLowerCase() !== 'null') return text
  }
  return ''
}

function parseDay(rawDay, rawLabel) {
  const num = Number(rawDay)
  if (Number.isInteger(num) && num >= 1 && num <= 7) return num
  const text = String(rawLabel ?? rawDay ?? '')
  const map = '一二三四五六日天'
  for (const ch of text) {
    const idx = map.indexOf(ch)
    if (idx >= 0) return idx >= 6 ? 7 : idx + 1
  }
  return null
}

// 支持 "1-16周" / "1-16周(单)" / "2-16周(双)" / "{第1-16周}" / "1-8,11-16" / 数组。
export function parseWeeks(raw, maxWeek = MAX_WEEK) {
  if (Array.isArray(raw)) {
    const set = new Set()
    for (const item of raw) {
      const w = Number(item)
      if (!Number.isInteger(w) || w < 1 || w > maxWeek) return []
      set.add(w)
    }
    return [...set].sort((a, b) => a - b)
  }
  const text = String(raw ?? '').replace(/[{第}]/g, '').trim()
  if (!text) return []
  const set = new Set()
  for (const rawPart of text.split(/[,，;；]/)) {
    const part = rawPart.trim()
    if (!part) continue
    const odd = /\(单周?\)|（单周?）|单周?$/.test(part)
    const even = /\(双周?\)|（双周?）|双周?$/.test(part)
    const nums = (part.match(/\d+/g) || []).map(Number)
    if (!nums.length) continue
    const start = Math.max(1, Math.min(maxWeek, nums[0]))
    const end = Math.max(start, Math.min(maxWeek, nums[1] ?? start))
    for (let w = start; w <= end; w++) {
      if (odd && w % 2 === 0) continue
      if (even && w % 2 === 1) continue
      set.add(w)
    }
  }
  return [...set].sort((a, b) => a - b)
}

export function formatWeeks(weeks) {
  const list = [...new Set(weeks)].filter(w => Number.isInteger(w)).sort((a, b) => a - b)
  if (!list.length) return ''
  const parts = []
  let i = 0
  while (i < list.length) {
    let j = i
    while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++
    if (j - i >= 2) {
      parts.push(`${list[i]}-${list[j]}`)
      i = j + 1
      continue
    }
    let k = i
    while (k + 1 < list.length && list[k + 1] === list[k] + 2) k++
    if (k - i >= 2) {
      const tag = list[i] % 2 === 1 ? '(单)' : '(双)'
      parts.push(`${list[i]}-${list[k]}${tag}`)
      i = k + 1
      continue
    }
    if (j > i) {
      parts.push(`${list[i]}-${list[j]}`)
      i = j + 1
    } else {
      parts.push(String(list[i]))
      i += 1
    }
  }
  return parts.join(', ')
}

// 支持 "1-2" / "3-4,6-7" / "0102" / "第1-2节" → [[start, end], ...]
export function parseSections(raw, maxPeriod = MAX_PERIOD) {
  const textAll = String(raw ?? '').trim()
  if (!textAll) return []
  const out = []
  for (const rawPart of textAll.split(/[,，;；]/)) {
    const part = rawPart.trim().replace(/节$/, '').trim()
    if (!part) continue
    if (part.includes('-') || part.includes('–') || part.includes('~')) {
      const nums = (part.match(/\d+/g) || []).map(Number)
      if (nums.length >= 2) {
        const a = Math.max(1, Math.min(maxPeriod, nums[0]))
        const b = Math.max(a, Math.min(maxPeriod, nums[1]))
        out.push([a, b])
      }
      continue
    }
    const digits = part.replace(/\D/g, '')
    if (!digits) continue
    if (digits.length >= 2 && digits.length % 2 === 0 && digits.startsWith('0')) {
      const nums = digits.match(/\d{2}/g).map(Number)
      for (let i = 0; i + 1 < nums.length; i += 2) {
        const a = Math.max(1, Math.min(maxPeriod, nums[i]))
        const b = Math.max(a, Math.min(maxPeriod, nums[i + 1]))
        out.push([a, b])
      }
    } else {
      const n = Math.max(1, Math.min(maxPeriod, Number(digits)))
      out.push([n, n])
    }
  }
  return out
}

function unwrapJson(input) {
  if (typeof input === 'string') {
    try {
      return JSON.parse(input)
    } catch {
      throw new Error('JSON 格式有误，请检查括号与引号是否完整')
    }
  }
  return input
}

function findArrayByKeys(obj, keys, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 5) return null
  if (typeof obj.data === 'string') {
    try {
      const nested = JSON.parse(obj.data)
      const found = findArrayByKeys(nested, keys, depth + 1)
      if (found) return found
    } catch { /* ignore non-JSON data string */ }
  }
  for (const key of keys) {
    if (Array.isArray(obj[key])) return obj[key]
  }
  for (const value of Object.values(obj)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item && typeof item === 'object') {
          const found = findArrayByKeys(item, keys, depth + 1)
          if (found) return found
        }
      }
    } else if (value && typeof value === 'object') {
      const found = findArrayByKeys(value, keys, depth + 1)
      if (found) return found
    }
  }
  return null
}

function normalizeNishiCourse(item) {
  if (!item || typeof item !== 'object') return null
  const name = typeof item.name === 'string' ? item.name.trim() : ''
  const dayOfWeek = Number(item.dayOfWeek)
  const startPeriod = Number(item.startPeriod)
  const endPeriod = Number(item.endPeriod)
  const weeks = Array.isArray(item.weeks)
    ? parseWeeks(item.weeks)
    : parseWeeks(item.weeksText ?? item.weeks)
  if (!name || !Number.isInteger(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > 7) return null
  if (!Number.isInteger(startPeriod) || !Number.isInteger(endPeriod)
      || startPeriod < 1 || endPeriod < startPeriod || endPeriod > MAX_PERIOD) return null
  if (!weeks.length) return null
  return {
    name,
    place: String(item.place ?? '').trim(),
    teacher: String(item.teacher ?? '').trim(),
    campus: String(item.campus ?? '').trim(),
    dayOfWeek,
    startPeriod,
    endPeriod,
    weeks,
  }
}

function parseZhengfangItem(item) {
  if (!item || typeof item !== 'object') return []
  const name = firstString(item, ['kcmc', 'kcm', 'courseName'])
  if (!name) return []
  const dayOfWeek = parseDay(item.xqj, item.xqjmc)
  if (!dayOfWeek) return []
  const sections = parseSections(firstString(item, ['jcs', 'jc', 'classSessions']))
  if (!sections.length) return []
  const weekText = firstString(item, ['zcd', 'kkzc', 'zc', 'classWeek'])
  const weeks = weekText ? parseWeeks(weekText) : Array.from({ length: 16 }, (_, i) => i + 1)
  if (!weeks.length) return []
  const place = firstString(item, ['cdmc', 'classroomName', 'jxcd'])
  const teacher = firstString(item, ['xm', 'jsxm', 'teacher'])
  const campus = firstString(item, ['xqmc', 'campus'])
  return sections.map(([startPeriod, endPeriod]) => ({
    name, place, teacher, campus, dayOfWeek, startPeriod, endPeriod, weeks,
  }))
}

function mergeCourses(blocks) {
  const merged = new Map()
  for (const block of blocks) {
    const key = [
      block.name, block.dayOfWeek, block.startPeriod,
      block.endPeriod, block.place, block.teacher,
    ].join('|')
    const prev = merged.get(key)
    if (!prev) {
      merged.set(key, { ...block, weeks: [...block.weeks] })
    } else {
      const weeks = [...new Set([...prev.weeks, ...block.weeks])].sort((a, b) => a - b)
      merged.set(key, { ...prev, campus: prev.campus || block.campus, weeks })
    }
  }
  return [...merged.values()].sort((a, b) =>
    a.dayOfWeek - b.dayOfWeek || a.startPeriod - b.startPeriod || a.name.localeCompare(b.name, 'zh-CN'))
}

// Strict parsing for the import UI. The payload is classified by its container
// (never by matching error text): a bare array, a nested `data` object
// (including its JSON string), or an object with one of the known list fields.
// Nothing is skipped or coerced before validation: every invalid row is
// reported with its original 1-based row number so the user can fix it.
function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

// Classify by the container, or the fields used for actual lessons and marks
// in bare arrays. Course names are shared between both Zhengfang formats.
function classifyImport(raw) {
  let source = raw
  for (let depth = 0; depth < 12; depth++) {
    if (Array.isArray(source)) {
      const first = source.find(isPlainObject)
      if (!first) break
      const has = keys => keys.some(key => Object.hasOwn(first, key))
      if (has(['dayOfWeek', 'startPeriod', 'endPeriod'])) return { format: 'courses', list: source }
      if (has(['xqj', 'xqjmc', 'jcs', 'jc', 'classSessions'])) return { format: 'kbList', list: source }
      if (has(['title', 'grade', 'cj', 'CJ', 'score', 'credit', 'xf', 'XF', 'gradePoint', 'jd', 'JD', 'grade_point'])) {
        return { format: 'grades', list: source }
      }
      break
    }
    if (!isPlainObject(source)) break
    const courseKey = ['courses', 'kbList', 'kbxx', 'tmp_list'].find(key => Array.isArray(source[key]))
    const gradeKey = ['grades', 'records', 'items', 'list'].find(key => Array.isArray(source[key]))
    if (courseKey && gradeKey) throw new Error('同一文件里同时包含课程和成绩，请分别导出后再导入。')
    if (courseKey) return { format: courseKey === 'courses' ? 'courses' : 'kbList', list: source[courseKey] }
    if (gradeKey) return { format: 'grades', list: source[gradeKey] }
    source = unwrapJson(source.data)
  }
  throw new Error('无法识别课表（courses、kbList）或成绩（grades、records、items），请检查导出的 JSON。')
}

// Strict single-row imports are atomic: every row must be valid. Instead of
// silently skipping or coercing bad rows (and then replacing the user's records
// with the remainder), report how many rows failed, their original row numbers
// and why.
export class ImportRowsError extends Error {
  constructor(kind, total, problems) {
    super(`导入的${kind}共 ${total} 条，其中 ${problems.length} 条无效。请修正后再导入，原记录已保留。`)
    this.name = 'ImportRowsError'
    this.kind = kind
    this.total = total
    this.invalid = problems.length
    this.rows = problems.map(p => p.index)
    this.problems = problems
  }
}

// Integer text accepted by strict UI imports: a number or a decimal string.
function intText(value, min, max) {
  if (typeof value === 'number') return Number.isInteger(value) && value >= min && value <= max
  return typeof value === 'string' && /^\d+$/.test(value.trim()) && Number(value) >= min && Number(value) <= max
}

function textProblem(value, label) {
  if (value === undefined || value === null || typeof value === 'string') return ''
  if (typeof value === 'number' && Number.isFinite(value)) return ''
  return `${label}格式异常`
}

function courseWeeksProblem(item) {
  const { weeks, weeksText } = item
  if (weeks === undefined || weeks === null || weeks === '') {
    if (weeksText === undefined || weeksText === null || weeksText === '') return '缺少上课周次'
    if (typeof weeksText !== 'string') return '周次格式异常'
    return parseWeeks(weeksText).length ? '' : `周次应为 1-${MAX_WEEK} 的整数或有效周次文本`
  }
  if (Array.isArray(weeks)) {
    if (!weeks.length) return '缺少上课周次'
    if (!weeks.every(week => intText(week, 1, MAX_WEEK))) return `周次应为 1-${MAX_WEEK} 的整数`
  } else if (typeof weeks === 'string' || typeof weeks === 'number' && intText(weeks, 1, MAX_WEEK)) {
    if (!parseWeeks(weeks).length) return `周次应为 1-${MAX_WEEK} 的整数或有效周次文本`
  } else {
    return '周次格式异常'
  }
  // A legacy weeksText next to a valid weeks list is kept as written; one
  // that is present but unreadable is reported instead of silently ignored.
  if (weeksText !== undefined && weeksText !== null && weeksText !== '') {
    if (typeof weeksText !== 'string') return '周次格式异常'
    if (!parseWeeks(weeksText).length) return `周次应为 1-${MAX_WEEK} 的整数或有效周次文本`
  }
  return ''
}

export function invalidNishiCourse(item) {
  if (!isPlainObject(item)) return '不是课程对象'
  if (typeof item.name !== 'string' || !item.name.trim()) return '缺少课程名称'
  if (!intText(item.dayOfWeek, 1, 7)) return '星期应为 1-7 的整数'
  if (!intText(item.startPeriod, 1, MAX_PERIOD)) return `开始节次应为 1-${MAX_PERIOD} 的整数`
  if (!intText(item.endPeriod, 1, MAX_PERIOD)) return `结束节次应为 1-${MAX_PERIOD} 的整数`
  if (Number(item.endPeriod) < Number(item.startPeriod)) return '结束节次不能早于开始节次'
  return textProblem(item.place, '教室') || textProblem(item.teacher, '教师') || textProblem(item.campus, '校区')
    || courseWeeksProblem(item)
}

function invalidZhengfangItem(item) {
  if (!isPlainObject(item)) return '不是课程对象'
  if (textProblem(item.kcmc, '课程名称') || textProblem(item.kcm, '课程名称') || textProblem(item.courseName, '课程名称')) {
    return '课程名称格式异常'
  }
  if (!firstString(item, ['kcmc', 'kcm', 'courseName'])) return '缺少课程名称'
  // xqj is 1-7 (or a number text, or 一…日); xqjmc carries labels such as "星期三".
  if (textProblem(item.xqj, '星期') || textProblem(item.xqjmc, '星期')) return '星期格式异常'
  const rawDay = item.xqj
  if (rawDay !== undefined && rawDay !== null && rawDay !== '') {
    const day = Number(rawDay)
    const label = typeof rawDay === 'string' && /^\s*(?:星期|周)?[一二三四五六日天]\s*$/.test(rawDay)
    if (!label && !(Number.isInteger(day) && day >= 1 && day <= 7)) return '星期应为 1-7'
  } else if (!parseDay(undefined, item.xqjmc)) return '星期应为 1-7'
  const sectionKeys = ['jcs', 'jc', 'classSessions']
  if (sectionKeys.map(key => textProblem(item[key], '节次')).find(Boolean)) return '节次格式异常'
  const jcs = firstString(item, sectionKeys)
  if (!jcs) return `缺少节次（应为 1-${MAX_PERIOD}）`
  if (!parseSections(jcs).length) return `节次应为 1-${MAX_PERIOD}`
  const weekKeys = ['zcd', 'kkzc', 'zc', 'classWeek']
  if (weekKeys.map(key => textProblem(item[key], '周次')).find(Boolean)) return '周次格式异常'
  const weekText = firstString(item, weekKeys)
  if (weekText && !parseWeeks(weekText).length) return `周次应为 1-${MAX_WEEK} 的整数或有效周次文本`
  return [['cdmc', '教室'], ['classroomName', '教室'], ['jxcd', '教室'], ['xm', '教师'], ['jsxm', '教师'],
    ['teacher', '教师'], ['xqmc', '校区'], ['campus', '校区']]
    .map(([key, label]) => textProblem(item[key], label)).find(Boolean) || ''
}

function isBlankText(value) {
  return value === null || value === undefined || (typeof value === 'string' && !value.trim())
}

// Optional numeric grade fields: blank, null or a finite non-negative number
// (or a numeric string) are valid. Zhengfang exports also use markers such as
// "-" for a missing value; those stay accepted for the legacy field names.
function numericFieldProblem(value, label, allowMarker) {
  if (isBlankText(value)) return ''
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? '' : `${label}必须为非负数字`
  if (typeof value !== 'string') return `${label}必须为非负数字`
  const text = value.normalize('NFKC').trim()
  if (Number.isFinite(Number(text)) && Number(text) >= 0) return ''
  if (allowMarker && /^[-—–]+$/.test(text)) return ''
  return `${label}必须为非负数字`
}

// Use the same aliases as parseGrades, but never coerce an object into a score.
function invalidGrade(item) {
  if (!isPlainObject(item)) return '不是成绩对象'
  const titles = ['title', 'kcmc', 'courseName', 'KCMC']
  const scores = ['grade', 'cj', 'CJ', 'score']
  if (titles.some(key => item[key] != null && typeof item[key] !== 'string')) return '课程名称格式异常'
  if (!firstString(item, titles)) return '缺少课程名称'
  if (scores.some(key => textProblem(item[key], '成绩'))) return '成绩格式异常'
  if (!firstString(item, scores)) return '缺少成绩'
  const legacy = !('title' in item || 'grade' in item)
  for (const key of ['credit', 'xf', 'XF', 'gradePoint', 'jd', 'grade_point', 'JD']) {
    const label = ['credit', 'xf', 'XF'].includes(key) ? '学分' : '绩点'
    const reason = numericFieldProblem(item[key], label, legacy)
    if (reason) return reason
  }
  return ''
}

// Only interactive imports use strict validation. The campus response parsers
// below still support partial upstream records and the original aliases.
export function parseImportPayload(input) {
  const { format, list } = classifyImport(unwrapJson(input))
  const grades = format === 'grades'
  const kind = grades ? '成绩' : '课程'
  if (!list.length) throw new Error(`导入的${kind}列表为空，原记录已保留。`)
  const invalid = grades ? invalidGrade : format === 'courses' ? invalidNishiCourse : invalidZhengfangItem
  const problems = []
  list.forEach((row, i) => {
    const reason = invalid(row)
    if (reason) problems.push({ index: i + 1, reason })
  })
  if (problems.length) throw new ImportRowsError(kind, list.length, problems)
  if (grades) return { kind: 'grades', courses: [], grades: parseGrades(list) }
  return { kind: 'courses', courses: parseCourses({ [format]: list }), grades: [] }
}

// 支持泥石 courses JSON 与新版正方教务 kbList JSON。
export function parseCourses(input) {
  const raw = unwrapJson(input)
  if (!raw || typeof raw !== 'object') throw new Error('请提供泥石 courses 或正方教务 kbList JSON')

  const nishiList = Array.isArray(raw)
    ? (raw.some(x => x && typeof x === 'object' && 'dayOfWeek' in x) ? raw : null)
    : findArrayByKeys(raw, ['courses'])

  if (nishiList) {
    const parsed = []
    for (const item of nishiList) {
      const block = normalizeNishiCourse(item)
      if (block) parsed.push(block)
    }
    if (!parsed.length) throw new Error('未识别到有效课程，请检查 courses 字段')
    return nishiList.length === 1 ? parsed : mergeCourses(parsed)
  }

  const kbList = Array.isArray(raw)
    ? raw
    : findArrayByKeys(raw, ['kbList', 'kbxx', 'tmp_list'])

  if (kbList) {
    const blocks = kbList.flatMap(parseZhengfangItem)
    if (!blocks.length) throw new Error('未在 kbList 中识别到有效课程')
    return mergeCourses(blocks)
  }

  throw new Error('未识别到 courses 或 kbList 字段，请检查导出的 JSON')
}

// 支持泥石 grades / records JSON 与正方教务成绩 items JSON。
export function parseGrades(input) {
  const raw = unwrapJson(input)
  if (!raw || typeof raw !== 'object') throw new Error('请提供泥石或正方教务导出的成绩 JSON')

  const list = Array.isArray(raw)
    ? raw
    : findArrayByKeys(raw, ['grades', 'records', 'items', 'list'])

  if (!list) throw new Error('未识别到 grades、records 或 items 字段')

  const seen = new Set()
  const out = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const title = firstString(item, ['title', 'kcmc', 'courseName', 'KCMC'])
    const grade = firstString(item, ['grade', 'cj', 'CJ', 'score'])
    if (!title || !grade) continue
    const creditText = firstString(item, ['credit', 'xf', 'XF'])
    const gpText = firstString(item, ['gradePoint', 'jd', 'grade_point', 'JD'])
    const creditNum = creditText ? Number(creditText.normalize('NFKC')) : 0
    const gpNum = gpText ? Number(gpText.normalize('NFKC')) : null
    const normalized = normalizeGrade({
      title,
      grade,
      credit: Number.isFinite(creditNum) && creditNum >= 0 ? creditNum : 0,
      gradePoint: gpNum !== null && Number.isFinite(gpNum) && gpNum >= 0 ? gpNum : null,
    })
    const sig = `${normalized.title}|${normalized.grade}|${normalized.credit}|${normalized.gradePoint ?? ''}`
    if (!seen.has(sig)) {
      seen.add(sig)
      out.push(normalized)
    }
  }
  if (!out.length) throw new Error('未识别到有效成绩记录')
  return out
}
