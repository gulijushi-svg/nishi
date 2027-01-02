import type { CourseColor } from '../theme'
import type { ExamSitting } from '../views/academic/examTimeline'
import { MINERAL_COURSE_COLORS } from './mineral'

const EXAM_LEAD_MINUTES = 60

// Only a published date and start time can replace the normal course countdown.
export function examFocus(item: ExamSitting | undefined, now: Date) {
  if (!item || item.info.start === null || !item.info.clock || item.endsAt <= now.getTime()) return null
  const minutes = Math.ceil((item.info.start - now.getTime()) / 60000)
  return minutes <= EXAM_LEAD_MINUTES ? { item, start: item.info.start, minutes: Math.max(0, minutes) } : null
}

export function examColor(course: string, colors: Map<string, CourseColor>) {
  const known = colors.get(course)
  if (known) return known
  // A course may only occur on the exam roll. Keep its pigment stable as earlier exams end.
  let index = 0
  for (const ch of course) index = (index * 31 + ch.charCodeAt(0)) % MINERAL_COURSE_COLORS.length
  return MINERAL_COURSE_COLORS[index]
}
