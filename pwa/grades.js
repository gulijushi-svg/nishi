const PASSED_GRADES = new Set(['优秀', '良好', '中等', '及格', '通过', '合格'])

function cleanGradeText(value) {
  return String(value ?? '').normalize('NFKC').replace(/\s+/g, '').trim()
}

export function numericScore(grade) {
  const cleaned = cleanGradeText(grade).replace(/分$/, '')
  if (!cleaned) return null
  const num = Number(cleaned)
  return Number.isFinite(num) ? num : null
}

function parseOptionalNumber(value) {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' && !value.trim()) return null
  const num = Number(String(value).normalize('NFKC').trim())
  return Number.isFinite(num) ? num : NaN
}

export function normalizeGrade(input) {
  if (!input || typeof input !== 'object') throw new Error('成绩记录格式异常')
  const title = typeof input.title === 'string' ? input.title.trim() : ''
  if (!title) throw new Error('请填写课程名称')
  const grade = String(input.grade ?? '').trim()
  if (!grade) throw new Error('请填写成绩')
  const credit = parseOptionalNumber(input.credit)
  if (credit === null || !Number.isFinite(credit) || credit < 0) {
    throw new Error('学分必须为非负数字')
  }
  const gradePoint = parseOptionalNumber(input.gradePoint)
  if (gradePoint !== null && (!Number.isFinite(gradePoint) || gradePoint < 0)) {
    throw new Error('绩点必须为非负数字或留空')
  }
  return { title, grade, credit, gradePoint }
}

export function isPassed(record) {
  const score = numericScore(record.grade)
  if (score !== null) return score >= 60
  return PASSED_GRADES.has(cleanGradeText(record.grade))
}

// 与 GradeModels.kt 对齐：按正学分加权；文字等级不计入均分；官方 0 绩点参与加权，缺失绩点不参与。
export function summarizeGrades(grades) {
  let credits = 0
  let scoreWeight = 0
  let scoreSum = 0
  let gpaWeight = 0
  let gpaSum = 0
  let passed = 0

  for (const record of grades) {
    const credit = Number(record.credit) || 0
    credits += credit
    const score = numericScore(record.grade)
    if (score !== null && credit > 0) {
      scoreWeight += credit
      scoreSum += credit * score
    }
    if (typeof record.gradePoint === 'number' && Number.isFinite(record.gradePoint) && credit > 0) {
      gpaWeight += credit
      gpaSum += credit * record.gradePoint
    }
    if (isPassed(record)) passed += 1
  }

  return {
    credits,
    average: scoreWeight > 0 ? scoreSum / scoreWeight : null,
    gpa: gpaWeight > 0 ? gpaSum / gpaWeight : null,
    passed,
  }
}
