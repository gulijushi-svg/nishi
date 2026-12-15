import { common } from '@kit.AbilityKit'
import { AcademicData, AcademicRecord } from './AcademicData'
import { AcademicBook } from './AcademicBook'
import { readAcademics } from './AcademicStore'
import { validDay } from './StudyModel'

export class ExamSummary {
  date: string = ''
  title: string = ''
  time: string = ''
  place: string = ''
}

// The agenda requests a date range itself. Include previously imported exams
// for historical navigation, but never assign an undated exam to today.
export async function readUpcomingExams(context: common.Context, owner: string = ''): Promise<ExamSummary[]> {
  const book: AcademicBook = await readAcademics(context, owner)
  const result: ExamSummary[] = []
  const seen: Set<string> = new Set<string>()
  book.sets.forEach((data: AcademicData) => {
    if (data.kind !== 'exams') return
    data.rows.forEach((row: AcademicRecord) => {
      if (!validDay(row.date)) return
      const key: string = [row.date, row.title, row.time, row.place].join('\n')
      if (seen.has(key)) return
      seen.add(key)
      const entry: ExamSummary = new ExamSummary()
      entry.date = row.date
      entry.time = row.time.startsWith(row.date + ' ') ? row.time.slice(11) : ''
      entry.title = row.title
      entry.place = row.place
      result.push(entry)
    })
  })
  return result.sort((a: ExamSummary, b: ExamSummary): number => (a.date + a.time).localeCompare(b.date + b.time))
}
