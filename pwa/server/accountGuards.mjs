// Account/credential reference guards for session-bound async operations.
// Capture the exact reference before awaiting and re-check it before returning or
// mutating session state. This deliberately compares credential objects, not just
// session IDs, phone numbers or platform containers.

export class AccountChangedError extends Error {
  constructor(message = '账号已切换，请重新操作') {
    super(message)
    this.name = 'AccountChangedError'
    this.code = 'ACCOUNT_CHANGED'
    this.httpStatus = 409
  }
}

export function accountChanged() {
  return new AccountChangedError()
}

export function isAccountChangedError(err) {
  return err instanceof AccountChangedError || err?.name === 'AccountChangedError'
}

export function assertAccountUnchanged(condition) {
  if (!condition) throw accountChanged()
}

// Per-account mutation generations complement object-reference snapshots for
// nullable account slots (e.g. logout while a login started from signed-out
// state leaves both before/after references null). Revisions live only in a
// WeakMap and are never serialized into session files.
const accountRevisions = new WeakMap()

function revisionMap(session) {
  let map = accountRevisions.get(session)
  if (!map) {
    map = Object.create(null)
    accountRevisions.set(session, map)
  }
  return map
}

export function accountRevision(session, key) {
  if (!session || !key) return 0
  return Number(accountRevisions.get(session)?.[key] || 0)
}

export function bumpAccountRevision(session, key) {
  if (!session || !key) return 0
  const map = revisionMap(session)
  map[key] = Number(map[key] || 0) + 1
  return map[key]
}

function snapshotBoundAccount(session, key) {
  const ref = session?.[key] || null
  if (!ref) return { key, present: false, ref: null, jar: null, account: '' }
  return {
    key,
    present: true,
    ref,
    jar: ref.jar || null,
    account: String(ref.account ?? ''),
  }
}

export function isBoundAccountCurrent(session, snapshot) {
  const current = session?.[snapshot.key] || null
  if (!snapshot.present) return current === null
  return Boolean(current)
    && current === snapshot.ref
    && (current.jar || null) === snapshot.jar
    && String(current.account ?? '') === snapshot.account
}

export function assertBoundAccountCurrent(session, snapshot) {
  assertAccountUnchanged(isBoundAccountCurrent(session, snapshot))
}

export function snapshotTeaching(session) {
  return snapshotBoundAccount(session, 'teaching')
}

export function snapshotXuexitong(session) {
  return snapshotBoundAccount(session, 'xuexitong')
}

export function assertTeachingCurrent(session, snapshot) {
  assertBoundAccountCurrent(session, snapshot)
}

export function assertXuexitongCurrent(session, snapshot) {
  assertBoundAccountCurrent(session, snapshot)
}

// Taobao/Cainiao and PDD keep credentials inside a platform holder object. The
// holder can stay the same while `.cred` is replaced, so both references are
// captured and checked.
export function snapshotPickup(session, platform) {
  const holder = session?.pickup?.[platform] || null
  return {
    platform,
    holder,
    cred: holder?.cred || null,
    present: Boolean(holder),
  }
}

export function isPickupCurrent(session, snapshot) {
  const holder = session?.pickup?.[snapshot.platform] || null
  if (!snapshot.present) return holder === null
  return Boolean(holder)
    && holder === snapshot.holder
    && (holder.cred || null) === snapshot.cred
}

export function assertPickupCurrent(session, snapshot) {
  assertAccountUnchanged(isPickupCurrent(session, snapshot))
}

// PDD holds both the logged-in credential and an in-memory pending QR/verify
// state. Guard both references and let write/login routes operate on a deep copy
// so a stale completion can never overwrite the replacement state.
export function snapshotPdd(session) {
  const holder = session?.pickup?.pdd || null
  return {
    holder,
    present: Boolean(holder),
    cred: holder?.cred || null,
    pendingQr: holder?.pendingQr || null,
  }
}

export function isPddCurrent(session, snapshot) {
  const holder = session?.pickup?.pdd || null
  if (!snapshot.present) return holder === null
  return Boolean(holder)
    && holder === snapshot.holder
    && (holder.cred || null) === snapshot.cred
    && (holder.pendingQr || null) === snapshot.pendingQr
}

export function assertPddCurrent(session, snapshot) {
  assertAccountUnchanged(isPddCurrent(session, snapshot))
}

export function clonePddState(snapshot) {
  if (!snapshot?.present || !snapshot.holder || typeof snapshot.holder !== 'object') {
    return { cred: null, pendingQr: null }
  }
  try {
    return structuredClone(snapshot.holder)
  } catch {
    return JSON.parse(JSON.stringify(snapshot.holder))
  }
}

// SF stores each credential as a field on the same state object, and its client
// mutates those fields while working (cookie refresh / clearing failed channels).
// Snapshot the fields and run reads against a shallow copy, then merge only if
// the live SF state is still the same account/credentials.
const SF_AUTH_FIELDS = ['mimpCookieHeader', 'yjyToken', 'staticSeg', 'phone']

export function snapshotSf(session) {
  const holder = session?.pickup?.sf || null
  const fields = {}
  for (const key of SF_AUTH_FIELDS) fields[key] = String(holder?.[key] ?? '')
  return { holder, present: Boolean(holder), fields }
}

export function isSfCurrent(session, snapshot) {
  const holder = session?.pickup?.sf || null
  if (!snapshot.present) return holder === null
  if (!holder || holder !== snapshot.holder) return false
  return SF_AUTH_FIELDS.every(key => String(holder?.[key] ?? '') === snapshot.fields[key])
}

export function assertSfCurrent(session, snapshot) {
  assertAccountUnchanged(isSfCurrent(session, snapshot))
}

export function cloneSfState(snapshot) {
  return snapshot.present && snapshot.holder && typeof snapshot.holder === 'object'
    ? { ...snapshot.holder }
    : {}
}

export function mergeSfState(session, snapshot, working) {
  assertSfCurrent(session, snapshot)
  const holder = session.pickup.sf
  for (const key of SF_AUTH_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(working, key)) holder[key] = working[key]
    else delete holder[key]
  }
  return holder
}

// Water and wash sessions are whole-object tokens. Capture both the container
// and its current token so in-place token replacement is also detected.
export function snapshotServiceSession(session, key) {
  const ref = session?.[key] || null
  return { key, ref, present: Boolean(ref), token: ref?.token ?? null }
}

export function isServiceSessionCurrent(session, snapshot) {
  const current = session?.[snapshot.key] || null
  if (!snapshot.present) return current === null
  return Boolean(current)
    && current === snapshot.ref
    && (current.token ?? null) === snapshot.token
}

export function assertServiceSessionCurrent(session, snapshot) {
  assertAccountUnchanged(isServiceSessionCurrent(session, snapshot))
}

export function snapshotPocket(session) {
  const ref = session?.pocket || null
  return {
    ref,
    present: Boolean(ref),
    sessionRef: ref?.session || null,
    studentId: String(ref?.studentId ?? ''),
    pendingChallenge: ref?.pendingChallenge || null,
  }
}

export function isPocketCurrent(session, snapshot) {
  const current = session?.pocket || null
  if (!snapshot.present) return current === null
  return Boolean(current)
    && current === snapshot.ref
    && (current.session || null) === snapshot.sessionRef
    && String(current.studentId ?? '') === snapshot.studentId
    && (current.pendingChallenge || null) === snapshot.pendingChallenge
}

export function assertPocketCurrent(session, snapshot) {
  assertAccountUnchanged(isPocketCurrent(session, snapshot))
}
