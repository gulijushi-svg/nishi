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
