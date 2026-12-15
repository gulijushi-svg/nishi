export class IOSGradePoint {
  year: number
  semester: number
  gpa: number

  constructor(year: number, semester: number, gpa: number) {
    this.year = year
    this.semester = semester
    this.gpa = gpa
  }
}

export class IOSGradeBar {
  id: string = ''
  label: string = ''
  value: string = ''
  height: number = 8
}

/** Mirrors LearningEntryView.gpaTrendCard: two or more verified terms, no synthetic points. */
export function iosGradeBars(points: IOSGradePoint[]): IOSGradeBar[] {
  const valid: IOSGradePoint[] = points.filter((p: IOSGradePoint): boolean =>
    Number.isInteger(p.year) && p.year >= 1900 && p.year <= 2200 &&
    [1, 2, 3].includes(p.semester) && Number.isFinite(p.gpa) && p.gpa >= 0)
    .sort((a: IOSGradePoint, b: IOSGradePoint): number => a.year - b.year || a.semester - b.semester)
  const unique: Map<string, IOSGradePoint> = new Map<string, IOSGradePoint>()
  valid.forEach((p: IOSGradePoint) => { unique.set(p.year + ':' + p.semester, p) })
  const order: IOSGradePoint[] = Array.from(unique.values())
  if (order.length < 2) return []
  const peak: number = order.reduce((max: number, p: IOSGradePoint): number => Math.max(max, p.gpa), 4)
  return order.map((p: IOSGradePoint): IOSGradeBar => {
    const bar: IOSGradeBar = new IOSGradeBar()
    bar.id = p.year + ':' + p.semester
    bar.label = p.year.toString().slice(-2) + '-' + p.semester
    bar.value = p.gpa.toFixed(2)
    bar.height = Math.max(8, 88 * p.gpa / peak)
    return bar
  })
}
