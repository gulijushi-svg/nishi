import { AcademicData, AcademicRecord, AcademicTerm } from './AcademicData'

/** Match LearningEntryView's default term. A manual choice, including an empty term, always wins. */
export function preferredGradeTerm(sets: AcademicData[], current: AcademicTerm): AcademicTerm {
  let latest: AcademicData | undefined = undefined
  for (const entry of sets) {
    if (entry.kind !== 'grades' || entry.rows.length === 0) continue
    if (entry.year === current.year && entry.semester === current.semester) return current
    if (!latest || entry.year * 3 + entry.semester > latest.year * 3 + latest.semester) latest = entry
  }
  return latest ? new AcademicTerm(latest.year, latest.semester) : current
}

export class StudyPlan {
  headline: string = ''
  detail: string = ''
}

function overviewMetric(rows: AcademicRecord[], key: string, digits: number): string {
  const value = rows.find((row: AcademicRecord): boolean => row.title === key)?.detail.trim()
  if (!value || !/^\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value))) return '--'
  return Number(value).toFixed(digits)
}

export function studyPlan(summary?: AcademicData): StudyPlan {
  const plan = new StudyPlan()
  if (!summary || summary.kind !== 'overview' || !summary.rows.length) return plan
  const gpa = overviewMetric(summary.rows, '平均学分绩点', 2)
  const earned = overviewMetric(summary.rows, '获得学分', 1)
  const required = overviewMetric(summary.rows, '要求学分', 1)
  const passed = overviewMetric(summary.rows, '已通过课程', 0)
  const failed = overviewMetric(summary.rows, '未通过课程', 0)
  plan.headline = '方案绩点 ' + gpa + ' · 已获 ' + earned + ' / ' + required + ' 学分'
  if (passed !== '--') plan.detail = '已通过 ' + passed + ' 门' + (failed !== '--' ? ' · 未通过 ' + failed + ' 门' : '')
  return plan
}

export class CategoryCredit {
  name: string
  count: number = 0
  credits: number = 0
  constructor(name: string) { this.name = name }
}

export function creditCategories(rows: AcademicRecord[]): CategoryCredit[] {
  const categories = new Map<string, CategoryCredit>()
  for (const row of rows) {
    const label = row.category.trim() || '未分类'
    const entry = categories.get(label) ?? new CategoryCredit(label)
    entry.count++
    const credit = Number(row.credit)
    if (Number.isFinite(credit) && credit > 0) entry.credits += credit
    categories.set(label, entry)
  }
  return Array.from(categories.values()).sort((a: CategoryCredit, b: CategoryCredit): number => b.credits - a.credits)
}
