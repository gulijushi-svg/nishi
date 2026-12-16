import { Course, ScheduleData, copyCourse, saveCourse } from './ScheduleModel'
import { ArrangeDraft, choiceWeeks } from './ScheduleParity'

// The stored timetable lists individual weeks. Infer a range only when it is
// lossless, so editing a classroom cannot silently add missing occurrences.
export class CourseEditorDraft {
  name: string = ''
  place: string = ''
  teacher: string = ''
  day: number = 1
  first: number = 1
  last: number = 2
  from: number = 1
  through: number = 16
  parity: number = 0
}

function weekParity(weeks: number[]): number {
  if (weeks.length < 2 || !weeks.every((w: number) => w % 2 === weeks[0] % 2)) return 0
  return weeks[0] % 2 === 1 ? 1 : 2
}

export function courseDraft(book: ScheduleData, course: Course): CourseEditorDraft {
  const draft: CourseEditorDraft = new CourseEditorDraft()
  draft.through = Math.min(16, book.termWeeks)
  if (!course.id) return draft
  draft.name = course.name
  draft.place = course.place
  draft.teacher = course.teacher
  draft.day = course.day
  draft.first = course.first
  draft.last = course.last
  draft.from = course.fromWeek ?? course.weeks[0]
  draft.through = course.throughWeek ?? course.weeks[course.weeks.length - 1]
  draft.parity = course.parity ?? weekParity(course.weeks)
  return draft
}

export function editedWeeks(source: Course, draft: CourseEditorDraft): number[] {
  if (source.id && (source.fromWeek ?? source.weeks[0]) === draft.from &&
    (source.throughWeek ?? source.weeks[source.weeks.length - 1]) === draft.through) {
    if (draft.parity === (source.parity ?? weekParity(source.weeks))) return source.weeks.slice()
  }
  const range: ArrangeDraft = new ArrangeDraft()
  range.from = draft.from
  range.through = draft.through
  range.parity = draft.parity
  return choiceWeeks(range)
}

export function saveCustomCourse(book: ScheduleData, source: Course, draft: CourseEditorDraft): ScheduleData {
  if (source.source !== 'manual' || (source.id !== 0 &&
    !book.courses.some((row: Course) => row.id === source.id && row.source === 'manual'))) {
    throw new Error('只能编辑自定义课程')
  }
  const row: Course = copyCourse(source)
  row.name = draft.name.trim()
  row.place = draft.place.trim()
  row.teacher = draft.teacher.trim()
  row.day = draft.day
  row.first = draft.first
  row.last = draft.last
  row.fromWeek = draft.from
  row.throughWeek = draft.through
  row.parity = draft.parity
  row.weeks = editedWeeks(source, draft)
  if (!row.weeks.length) throw new Error('所选周次范围内没有符合条件的周，请调整单双周。')
  return saveCourse(book, row)
}
