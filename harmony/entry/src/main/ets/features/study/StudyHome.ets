import { common } from '@kit.AbilityKit'
import { StudyBook, StudyCounts, countStudy } from './StudyModel'
import { readStudyBook } from './StudyStore'

export class StudySummary {
  openTasks: number = 0
  nextTask: string = ''
  noteCount: number = 0
  nickname: string = ''
}

export async function readStudyHome(context: common.Context): Promise<StudySummary> {
  const book: StudyBook = await readStudyBook(context)
  const counts: StudyCounts = countStudy(book)
  const summary: StudySummary = new StudySummary()
  summary.nickname = book.nickname
  summary.openTasks = counts.openTasks
  summary.nextTask = counts.nextTask
  summary.noteCount = counts.noteCount
  return summary
}
