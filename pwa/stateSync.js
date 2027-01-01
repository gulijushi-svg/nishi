// Merge whole-state writes between browser tabs. Each tab remembers the
// snapshot it last loaded or wrote. Unchanged fields follow the latest stored
// value; locally changed fields win over an unchanged remote value; if both
// tabs changed the same field differently the caller must ask the user.

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

export function cloneValue(value) {
  if (value === undefined) return undefined
  try { return structuredClone(value) } catch { return JSON.parse(JSON.stringify(value)) }
}

export function sameValue(a, b) {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((item, index) => sameValue(item, b[index]))
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = key => Object.keys(key).filter(name => key[name] !== undefined)
    const aKeys = keys(a)
    const bKeys = keys(b)
    if (aKeys.length !== bKeys.length) return false
    return aKeys.every(key => bKeys.includes(key) && sameValue(a[key], b[key]))
  }
  return false
}

const FIELD_LABELS = {
  courses: '课程',
  grades: '成绩',
  notes: '笔记',
  exams: '考试安排',
  examsSyncedAt: '考试同步时间',
  termStart: '开学日期',
  weekCount: '学期周数',
  periods: '上课作息',
  teachingTerm: '教务学期',
  teachingAccount: '教务账号',
  academicVault: '手工记录',
  electricity: '电费记录',
  notices: '学习通通知',
  parcels: '快递记录',
  doneTaskKeys: '待办勾选',
  starredWater: '饮水收藏',
  starredWash: '洗衣收藏',
  studentName: '学生姓名',
  showWeekend: '周末显示',
  demo: '演示状态',
  onboarded: '引导状态',
}

export function fieldLabel(key) {
  return FIELD_LABELS[key] || key
}

// `choices` maps a conflicting top-level field to 'local' or 'remote'. Fields
// without a choice are reported in `conflicts` and keep the local value in the
// tentative merged object so callers can show the conflict before writing.
export function mergeStateWrite(base, local, remote, choices = {}) {
  const baseState = isRecord(base) ? base : {}
  const localState = isRecord(local) ? local : {}
  const remoteState = isRecord(remote) ? remote : {}
  const keys = new Set([
    ...Object.keys(baseState), ...Object.keys(localState), ...Object.keys(remoteState),
  ])
  const merged = {}
  const conflicts = []
  // The timestamp belongs to the exam list. A background response based on
  // an older cache must not overwrite another tab's completed refresh.
  if (keys.has('examsSyncedAt')) {
    const source = sameValue(remoteState.exams, baseState.exams)
      && remoteState.examsSyncedAt === baseState.examsSyncedAt ? localState : remoteState
    merged.exams = source.exams
    merged.examsSyncedAt = source.examsSyncedAt
    keys.delete('exams')
    keys.delete('examsSyncedAt')
  }
  for (const key of keys) {
    const baseValue = baseState[key]
    const localValue = localState[key]
    const remoteValue = remoteState[key]
    const localChanged = !sameValue(localValue, baseValue)
    const remoteChanged = !sameValue(remoteValue, baseValue)
    let chosen
    if (!localChanged) {
      chosen = remoteValue
    } else if (!remoteChanged || sameValue(localValue, remoteValue)) {
      chosen = localValue
    } else if (choices[key] === 'remote') {
      chosen = remoteValue
    } else if (choices[key] === 'local') {
      chosen = localValue
    } else {
      conflicts.push(key)
      chosen = localValue
    }
    if (chosen !== undefined) merged[key] = chosen
  }
  return { merged, conflicts }
}
