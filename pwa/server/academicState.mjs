// Front-end academic state isolation helpers.
//
// Remote teaching records (`source: 'teaching'`) belong to the current teaching
// account and are refreshed from the server. Hand-edited / imported records
// (`source: 'manual'`, or legacy unmarked records) are account-scoped in a
// persistent vault: switching accounts hides them without deleting them, and
// switching back restores them. A failed refresh never clears visible caches.

/** @typedef {import('../src/types').AppState} AppState */
/** @typedef {NonNullable<AppState['academicVault']>} Vault */

export const SYNCED_SOURCE = 'teaching'
export const MANUAL_SOURCE = 'manual'
const LOCAL_ACCOUNT = '__local__'

const cleanAccount = value => (typeof value === 'string' ? value.trim() : '')

export function accountKey(account) {
  const normalized = cleanAccount(account)
  return normalized || LOCAL_ACCOUNT
}

function cloneJson(value) {
  try { return structuredClone(value) } catch { return JSON.parse(JSON.stringify(value)) }
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function isSyncedRecord(record) {
  return isRecord(record) && record.source === SYNCED_SOURCE && record.sample !== true
}

// Unmarked legacy entries are treated as user-owned so upgrades never lose
// manual edits. Demo `sample` entries are excluded from the vault.
export function isManualRecord(record) {
  return isRecord(record) && record.sample !== true && record.source !== SYNCED_SOURCE
}

export function markManual(record) {
  if (!isRecord(record)) return record
  return { ...record, source: MANUAL_SOURCE }
}

export function markSynced(record) {
  if (!isRecord(record)) return record
  return { ...record, source: SYNCED_SOURCE }
}

// Keep the provenance of manual records without upgrading legacy rows into
// explicit manual rows. Legacy unmarked rows must remain eligible for
// deduplication when they later meet an identical synced copy, even after they
// have travelled through the per-account vault during an account switch.
function keepManualProvenance(record) {
  if (!isRecord(record)) return record
  if (record.source === MANUAL_SOURCE) return { ...record, source: MANUAL_SOURCE }
  const { source, ...rest } = record
  return rest
}

export function normalizeAcademicVault(raw) {
  const source = isRecord(raw) ? raw : {}
  /** @type {Vault} */
  const out = {}
  for (const [key, value] of Object.entries(source)) {
    if (!key || key.length > 120 || !isRecord(value)) continue
    out[key] = {
      courses: Array.isArray(value.courses) ? value.courses.filter(isManualRecord).map(keepManualProvenance) : [],
      grades: Array.isArray(value.grades) ? value.grades.filter(isManualRecord).map(keepManualProvenance) : [],
    }
  }
  return out
}

// Merge a restored backup's vault into the vault already on this device. A
// new privacy-safe backup has no vault, so `incoming` is empty and this
// preserves the other accounts' local manual records. An account that already
// exists on this device always keeps its local entry, whether the backup's
// entry is empty (a legacy export) or has records; only accounts the device
// does not know yet are added from the backup.
export function mergeAcademicVaults(localVault, incomingVault) {
  const local = normalizeAcademicVault(localVault)
  const merged = { ...local }
  for (const [account, entry] of Object.entries(normalizeAcademicVault(incomingVault))) {
    if (!Object.hasOwn(local, account)) merged[account] = entry
  }
  return merged
}

export function manualRecordsFor(vault, account) {
  const normalized = normalizeAcademicVault(vault)
  const entry = normalized[accountKey(account)] || { courses: [], grades: [] }
  return {
    courses: entry.courses.map(cloneJson),
    grades: entry.grades.map(cloneJson),
  }
}

// Store only the current account's manual records. Synced server snapshots are
// deliberately excluded so they cannot resurrect under another account later.
export function stashManualRecords(vault, account, state) {
  const next = normalizeAcademicVault(vault)
  const key = accountKey(account)
  const courses = Array.isArray(state?.courses) ? state.courses.filter(isManualRecord).map(keepManualProvenance) : []
  const grades = Array.isArray(state?.grades) ? state.grades.filter(isManualRecord).map(keepManualProvenance) : []
  next[key] = {
    courses: cloneJson(courses),
    grades: cloneJson(grades),
  }
  return next
}

// Determine which teaching account owns the currently visible local cache.
// Explicit markers win. Legacy unmarked snapshots only fall back to the local
// electricity account when they actually contain teaching-derived evidence
// (term metadata, exams or `source:'teaching'` rows); otherwise offline manual
// courses/grades are adopted by the first account instead of being hidden.
export function inferPreviousTeachingAccount(state, connectedAccount = '') {
  const base = isRecord(state) ? state : {}
  const explicit = cleanAccount(base.teachingAccount)
  if (explicit) return explicit
  const teachingEvidence = Boolean(base.teachingTerm)
    || (Array.isArray(base.exams) && base.exams.length > 0)
    || Boolean(cleanAccount(base.studentName))
    || (Array.isArray(base.courses) && base.courses.some(isSyncedRecord))
    || (Array.isArray(base.grades) && base.grades.some(isSyncedRecord))
  if (teachingEvidence) {
    const electricityAccount = cleanAccount(base.electricity?.account)
    if (electricityAccount) return electricityAccount
  }
  return cleanAccount(connectedAccount)
}

function recordFingerprint(record) {
  if (!isRecord(record)) return ''
  const normalized = {}
  for (const key of Object.keys(record).sort()) {
    if (key === 'source' || key === 'sample') continue
    let value = record[key]
    if (key === 'weeks' && Array.isArray(value)) {
      value = [...new Set(value.map(Number).filter(Number.isFinite))].sort((a, b) => a - b)
    }
    normalized[key] = value
  }
  return JSON.stringify(normalized)
}

// Replace only the synced portion of a collection with a successful server
// result, keeping every manual entry in place (and never partial-failing here:
// callers only pass a fully validated incoming list).
//
// Legacy records had no source marker. An unmarked record that is identical to
// an incoming synced record is an old copy of the same remote row: deduplicate
// it instead of preserving it as manual, otherwise upgrading users would see a
// duplicated course and doubled grade credits. Explicitly manual rows and
// different lessons with the same name are always preserved.
export function mergeSyncedWithManual(existing, incoming) {
  const incomingRecords = Array.isArray(incoming)
    ? incoming.filter(record => isRecord(record) && record.sample !== true)
    : []
  const incomingKeys = new Set(incomingRecords.map(recordFingerprint))
  const manual = Array.isArray(existing)
    ? existing
      .filter(isManualRecord)
      .filter(record => !(record.source == null && incomingKeys.has(recordFingerprint(record))))
      .map(keepManualProvenance)
    : []
  const synced = incomingRecords.map(markSynced)
  return [...manual, ...synced]
}

// Gate an async teaching response by both the request generation (captures
// login/logout/clear/restore) and the current account identity. A late response
// from account A must never overwrite account B.
/** @param {{ requestEpoch?: number, currentEpoch?: number, requestAccount?: string, currentAccount?: string, connected?: boolean }} [options] */
export function canApplyTeachingResponse({
  requestEpoch,
  currentEpoch,
  requestAccount = '',
  currentAccount = '',
  connected = true,
} = {}) {
  return Boolean(connected)
    && requestEpoch === currentEpoch
    && cleanAccount(requestAccount) === cleanAccount(currentAccount)
}

// Export only the currently visible account state. Per-account vaults hold
// other users' manual records and account identifiers and must never be
// included in a backup file.
export function backupStateForExport(state) {
  const next = { ...(isRecord(state) ? state : {}) }
  delete next.academicVault
  return next
}

// Exam cache transition: only a complete successful array response may replace
// the cached list. Failed / missing / partial responses leave all cached exams
// untouched; an explicit successful empty array intentionally clears them.
/**
 * @returns {{changed: boolean, state: AppState}}
 * @param {AppState} state
 * @param {{success?: boolean, exams?: AppState['exams'], complete?: boolean, partial?: boolean}} [result]
 */
export function applyExamSyncResult(state, { success = true, exams, complete, partial } = {}) {
  if (!success || !Array.isArray(exams) || partial === true || complete === false) {
    return { changed: false, state }
  }
  return {
    changed: true,
    state: { ...state, exams: cloneJson(exams) },
  }
}

function effectiveWeekCount(courses, baseWeekCount) {
  const maxWeek = (Array.isArray(courses) ? courses : []).reduce(
    (max, course) => Math.max(max, ...(Array.isArray(course?.weeks) ? course.weeks : [])),
    0,
  )
  return Math.min(30, Math.max(Number(baseWeekCount) || 18, maxWeek))
}

// Compute the complete teaching-account switch transition. Callers apply the
// returned fields to state. `incomingCourses`/`incomingGrades` are used only
// when a sync for the target account has already succeeded.
/**
 * @param {{state?: AppState, fromAccount?: string, toAccount?: string, incomingCourses?: AppState['courses'] | null,
 *   incomingGrades?: AppState['grades'] | null, studentName?: string}} [options]
 * @returns {Pick<AppState, 'courses' | 'grades' | 'exams' | 'studentName' | 'electricity' | 'teachingTerm' | 'weekCount'>
 *   & {accountChanged: boolean, vault: Vault, academicVault: Vault, teachingAccount: string}}
 */
export function applyTeachingAccountSwitch({
  state,
  fromAccount = '',
  toAccount = '',
  incomingCourses = null,
  incomingGrades = null,
  studentName = '',
} = {}) {
  const base = isRecord(state) ? state : {}
  const from = cleanAccount(fromAccount) || inferPreviousTeachingAccount(base, '')
  const to = cleanAccount(toAccount)
  const accountChanged = Boolean(from) && from !== to

  let vault = normalizeAcademicVault(base.academicVault)
  if (accountChanged) {
    // Preserve the old account's manual records and hide all of its visible data.
    vault = stashManualRecords(vault, from, base)
  } else {
    // First login / same-account refresh: adopt existing manual records for `to`.
    vault = stashManualRecords(vault, to, base)
  }

  const targetManual = manualRecordsFor(vault, to)
  let courses
  let grades
  if (accountChanged) {
    courses = targetManual.courses
    grades = targetManual.grades
  } else {
    courses = Array.isArray(base.courses) ? base.courses : targetManual.courses
    grades = Array.isArray(base.grades) ? base.grades : targetManual.grades
  }
  if (Array.isArray(incomingCourses)) courses = mergeSyncedWithManual(courses, incomingCourses)
  if (Array.isArray(incomingGrades)) grades = mergeSyncedWithManual(grades, incomingGrades)

  const threshold = Number(base.electricity?.threshold)
  const electricityBelongsToTarget = !accountChanged && (base.electricity?.account || '') === to
  const electricity = accountChanged || (to && !electricityBelongsToTarget)
    ? {
        ...(isRecord(base.electricity) ? base.electricity : {}),
        account: to,
        rooms: [],
        fetchedAt: 0,
        threshold: Number.isFinite(threshold) && threshold >= 5 && threshold <= 50 ? threshold : 15,
      }
    : (isRecord(base.electricity) ? base.electricity : { account: to, rooms: [], fetchedAt: 0, threshold: 15 })

  return {
    accountChanged,
    vault,
    academicVault: vault,
    courses,
    grades,
    exams: accountChanged ? [] : (Array.isArray(base.exams) ? base.exams : []),
    studentName: accountChanged ? (studentName || '') : (studentName || base.studentName || ''),
    teachingAccount: to,
    electricity,
    teachingTerm: accountChanged ? undefined : base.teachingTerm,
    weekCount: effectiveWeekCount(courses, base.weekCount),
  }
}
