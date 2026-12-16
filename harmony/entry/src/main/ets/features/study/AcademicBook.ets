import { AcademicData, AcademicRecord, AcademicTerm, academicName, hasTerm } from './AcademicData'

export class AcademicBook {
  schema: number = 1
  revision: number = 0
  sets: AcademicData[] = []
  doneTaskKeys: string[] = []
}

export function sameSet(a: AcademicData, b: AcademicData): boolean {
  return a.kind === b.kind && a.year === b.year && a.semester === b.semester
}

export function findSet(book: AcademicBook, kind: string, term: AcademicTerm): AcademicData | undefined {
  return book.sets.find((s: AcademicData): boolean =>
    s.kind === kind && (!hasTerm(kind) || (s.year === term.year && s.semester === term.semester)))
}

function verifyRecord(row: AcademicRecord): void {
  if (!row || typeof row !== 'object' || !Number.isSafeInteger(row.publishedAt) || row.publishedAt < 0 ||
    typeof row.archived !== 'boolean' || typeof row.unread !== 'boolean') throw new Error('INVALID_RECORD')
  const strings: string[] = [row.key, row.title, row.detail, row.category, row.course, row.owner,
    row.time, row.place, row.seat, row.date, row.credit, row.grade, row.point, row.attachment,
    row.taskKind, row.group]
  if (strings.some((value: string): boolean => typeof value !== 'string') || row.key === '' || row.title === '') {
    throw new Error('INVALID_RECORD')
  }
  if (row.score !== undefined && (!Number.isFinite(row.score) || row.score < 0 || row.score > 100)) throw new Error('INVALID_SCORE')
  if (row.credit !== '' && !/^\d{1,3}(?:\.\d{1,6})?$/.test(row.credit)) throw new Error('INVALID_CREDIT')
  if (row.point !== '' && !/^\d{1,2}(?:\.\d{1,6})?$/.test(row.point)) throw new Error('INVALID_POINT')
}

function verifySet(set: AcademicData): void {
  if (!set || typeof set !== 'object' || !Number.isSafeInteger(set.received) || set.received <= 0 ||
    typeof set.fallback !== 'boolean' || !Array.isArray(set.rows) || set.rows.length > 2400) throw new Error('INVALID_SET')
  academicName(set.kind)
  if (hasTerm(set.kind)) {
    if (!Number.isInteger(set.year) || set.year < 1900 || set.year > 2200 ||
      ![1, 2, 3].includes(set.semester)) throw new Error('INVALID_TERM')
  } else if (set.year !== 0 || set.semester !== 0) {
    throw new Error('INVALID_TERM')
  }
  const seen: Set<string> = new Set<string>()
  set.rows.forEach((row: AcademicRecord) => {
    verifyRecord(row)
    if (seen.has(row.key)) throw new Error('DUPLICATE_RECORD')
    seen.add(row.key)
  })
}

export function decodeAcademics(raw: string): AcademicBook {
  if (raw === '') return new AcademicBook()
  const saved: AcademicBook = JSON.parse(raw) as AcademicBook
  if (!saved || saved.schema !== 1 || !Number.isSafeInteger(saved.revision) ||
    saved.revision < 0 || !Array.isArray(saved.sets) || saved.sets.length > 256) throw new Error('INVALID_ACADEMICS')
  if (saved.doneTaskKeys === undefined) saved.doneTaskKeys = []
  if (!Array.isArray(saved.doneTaskKeys) || saved.doneTaskKeys.length > 2400 ||
    saved.doneTaskKeys.some((key: string): boolean => typeof key !== 'string' || key === '' || key.length > 512) ||
    new Set<string>(saved.doneTaskKeys).size !== saved.doneTaskKeys.length) throw new Error('INVALID_COMPLETION')
  const unique: Set<string> = new Set<string>()
  saved.sets.forEach((set: AcademicData) => {
    verifySet(set)
    const key: string = set.kind + ':' + set.year + ':' + set.semester
    if (unique.has(key)) throw new Error('DUPLICATE_SET')
    unique.add(key)
  })
  return saved
}

export function encodeAcademics(book: AcademicBook): string {
  const raw: string = JSON.stringify(book)
  if (raw.length > 4000000) throw new Error('ACADEMICS_FULL')
  decodeAcademics(raw)
  return raw
}

// Import is explicitly previewed and committed per data type and semester. Never
// mix an old account's notifications into a new one without the user's opt-in.
export function replaceSet(book: AcademicBook, data: AcademicData, merge: boolean = false): AcademicBook {
  verifySet(data)
  const old: AcademicData | undefined = book.sets.find((s: AcademicData): boolean => sameSet(s, data))
  const next: AcademicBook = new AcademicBook()
  next.revision = book.revision + 1
  next.doneTaskKeys = (book.doneTaskKeys ?? []).slice()
  next.sets = book.sets.filter((s: AcademicData): boolean => !sameSet(s, data))
  const fresh: AcademicData = JSON.parse(JSON.stringify(data)) as AcademicData
  if (merge && old !== undefined && ['notices', 'news'].includes(fresh.kind)) {
    const byKey: Map<string, AcademicRecord> = new Map<string, AcademicRecord>()
    old.rows.forEach((row: AcademicRecord) => byKey.set(row.key, row))
    fresh.rows.forEach((row: AcademicRecord) => {
      const previous: AcademicRecord | undefined = byKey.get(row.key)
      if (previous === undefined) return
      row.archived = previous.archived
      row.unread = row.unread && previous.unread
      byKey.delete(row.key)
    })
    byKey.forEach((row: AcademicRecord) => { fresh.rows.push(row) })
    if (fresh.rows.length > 2400) throw new Error('ACADEMICS_FULL')
  }
  if (fresh.kind === 'notices' || fresh.kind === 'news') {
    fresh.rows.sort((a: AcademicRecord, b: AcademicRecord): number => b.publishedAt - a.publishedAt)
  }
  next.sets.unshift(fresh)
  return next
}

export function clearSet(book: AcademicBook, set: AcademicData): AcademicBook {
  const next: AcademicBook = new AcademicBook()
  next.revision = book.revision + 1
  next.doneTaskKeys = (book.doneTaskKeys ?? []).slice()
  next.sets = book.sets.filter((s: AcademicData): boolean => !sameSet(s, set))
  if (next.sets.length === book.sets.length) throw new Error('STALE_SET')
  return next
}

export function markNotice(book: AcademicBook, kind: string, key: string, action: string): AcademicBook {
  if (kind !== 'notices' && kind !== 'news') throw new Error('INVALID_KIND')
  if (!['read', 'unread', 'archive', 'restore', 'readAll', 'archiveRead'].includes(action)) throw new Error('INVALID_ACTION')
  const next: AcademicBook = JSON.parse(JSON.stringify(book)) as AcademicBook
  const set: AcademicData | undefined = next.sets.find((data: AcademicData): boolean => data.kind === kind)
  if (set === undefined) throw new Error('STALE_SET')
  let updated: boolean = false
  set.rows.forEach((row: AcademicRecord) => {
    if (action === 'archiveRead' && (row.archived || row.unread)) return
    if (action !== 'readAll' && action !== 'archiveRead' && row.key !== key) return
    if (action === 'archive' || action === 'archiveRead') row.archived = true
    if (action === 'restore') row.archived = false
    if (action === 'unread') row.unread = true
    else row.unread = false
    updated = true
  })
  if (!updated) throw new Error('NO_RECORD')
  next.revision++
  return next
}

export function markCoursework(book: AcademicBook, key: string, done: boolean): AcademicBook {
  if (typeof key !== 'string' || key === '' || key.length > 512) throw new Error('INVALID_COMPLETION')
  const next: AcademicBook = JSON.parse(JSON.stringify(book)) as AcademicBook
  const known: string[] = next.doneTaskKeys ?? []
  next.doneTaskKeys = known.filter((entry: string): boolean => entry !== key)
  if (done) next.doneTaskKeys.push(key)
  if (next.doneTaskKeys.length > 2400) throw new Error('ACADEMICS_FULL')
  next.revision++
  return next
}

export class ImportDigest {
  noticeCount: number = 0
  unread: number = 0
  gradeCount: number = 0
  examCount: number = 0
  totalSets: number = 0
  lastImported: number = 0
}

export function importDigest(book: AcademicBook): ImportDigest {
  const digest: ImportDigest = new ImportDigest()
  digest.totalSets = book.sets.length
  book.sets.forEach((set: AcademicData) => {
    digest.lastImported = Math.max(digest.lastImported, set.received)
    if (set.kind === 'grades') digest.gradeCount += set.rows.length
    if (set.kind === 'exams') digest.examCount += set.rows.length
    if (set.kind === 'notices' || set.kind === 'news') {
      set.rows.forEach((row: AcademicRecord) => {
        if (row.archived) return
        digest.noticeCount++
        if (row.unread) digest.unread++
      })
    }
  })
  return digest
}

// Clear imported datasets only. Never mutate schedules, local notes, images,
// manual grades or system reminders when changing the academic account.
export function clearImports(book: AcademicBook): AcademicBook {
  const next: AcademicBook = new AcademicBook()
  next.revision = book.revision + 1
  return next
}

/** One durable revision for the whole response. Preserve unrelated terms and local read flags. */
export function mergeSchoolResults(book: AcademicBook, results: AcademicData[]): AcademicBook {
  if (results.length === 0) throw new Error('EMPTY_RESPONSE')
  let next: AcademicBook = book
  for (const incoming of results) {
    if (!['grades', 'exams', 'news', 'selected', 'overview'].includes(incoming.kind)) throw new Error('UNKNOWN_KIND')
    next = replaceSet(next, incoming)
  }
  next.revision = book.revision + 1
  next.sets.sort((a: AcademicData, b: AcademicData): number => {
    if (a.kind === 'grades' && b.kind === 'grades') return b.year * 3 + b.semester - a.year * 3 - a.semester
    if (a.kind === 'grades') return -1
    if (b.kind === 'grades') return 1
    return 0
  })
  return next
}
