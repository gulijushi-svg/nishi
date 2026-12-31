import type { ParcelItem } from './types'

// Privacy invariant: ONLY non-sensitive tracking keys + timestamps are stored here.
// Remote parcel payloads, pickup codes, stations and tracking results never touch localStorage.
export const PICKUP_OVERRIDES_KEY = 'nishi.pwa.pickup.overrides.v1'
const MAX_KEYS_PER_BUCKET = 300

export interface PickupOverrideMap {
  picked: Record<string, number>
  deleted: Record<string, number>
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function defaultStorage(): StorageLike | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null } catch { return null }
}

export function parcelKey(item: Pick<ParcelItem, 'trackingNo' | 'code'>): string {
  const no = String(item.trackingNo || '').trim().toUpperCase()
  if (no) return no
  return item.code ? `CODE:${item.code}` : ''
}

function sanitizeBucket(input: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (!input || typeof input !== 'object') return out
  for (const [k, ts] of Object.entries(input as Record<string, unknown>)) {
    if (typeof k === 'string' && k && k.length <= 40 && typeof ts === 'number' && Number.isFinite(ts)) out[k] = ts
  }
  return out
}

function capBucket(bucket: Record<string, number>): Record<string, number> {
  const keys = Object.keys(bucket)
  if (keys.length <= MAX_KEYS_PER_BUCKET) return bucket
  keys.sort((a, b) => bucket[a] - bucket[b])
  const next = { ...bucket }
  for (const k of keys.slice(0, keys.length - MAX_KEYS_PER_BUCKET)) delete next[k]
  return next
}

export function readAllOverrides(storage: StorageLike | null = defaultStorage()): Record<string, PickupOverrideMap> {
  if (!storage) return {}
  try {
    const raw = storage.getItem(PICKUP_OVERRIDES_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    const src = parsed?.accounts && typeof parsed.accounts === 'object' ? parsed.accounts : {}
    const out: Record<string, PickupOverrideMap> = {}
    for (const [acct, v] of Object.entries(src)) {
      const map = v as Partial<PickupOverrideMap>
      out[acct] = { picked: sanitizeBucket(map?.picked), deleted: sanitizeBucket(map?.deleted) }
    }
    return out
  } catch { return {} }
}

export function readPickupOverrides(accountKey = 'default', storage: StorageLike | null = defaultStorage()): PickupOverrideMap {
  const all = readAllOverrides(storage)
  return all[accountKey] || { picked: {}, deleted: {} }
}

export function applyPickupOverrides(items: ParcelItem[], overrides: PickupOverrideMap): ParcelItem[] {
  const out: ParcelItem[] = []
  for (const item of items) {
    // Only remote parcels use local overrides; local manual entries persist status in AppState.
    if (!item.source || item.source === 'local') { out.push(item); continue }
    const key = parcelKey(item)
    if (!key || overrides.deleted[key]) continue
    if (overrides.picked[key] && item.status === '待取件') out.push({ ...item, status: '已签收' })
    else out.push(item)
  }
  return out
}

// action: 'pick' | 'restore' | 'delete' | 'undelete' | 'reset'
export function updatePickupOverride(
  target: Pick<ParcelItem, 'trackingNo' | 'code' | 'source'>,
  action: 'pick' | 'restore' | 'delete' | 'undelete' | 'reset',
  accountKey = 'default',
  storage: StorageLike | null = defaultStorage(),
): PickupOverrideMap {
  const current = readPickupOverrides(accountKey, storage)
  const key = parcelKey(target)
  if (key) {
    if (action === 'pick') { current.picked[key] = Date.now(); delete current.deleted[key] }
    if (action === 'restore') { delete current.picked[key] }
    if (action === 'delete') { current.deleted[key] = Date.now(); delete current.picked[key] }
    if (action === 'undelete') { delete current.deleted[key] }
    if (action === 'reset') { delete current.picked[key]; delete current.deleted[key] }
    current.picked = capBucket(current.picked)
    current.deleted = capBucket(current.deleted)
    if (storage) {
      try {
        const all = readAllOverrides(storage)
        all[accountKey] = current
        // Keep at most 20 account buckets (accountKey is opaque summary key, not a secret).
        const names = Object.keys(all)
        if (names.length > 20) for (const n of names.slice(0, names.length - 20)) delete all[n]
        storage.setItem(PICKUP_OVERRIDES_KEY, JSON.stringify({ v: 1, accounts: all }))
      } catch { /* quota unavailable */ }
    }
  }
  return current
}
