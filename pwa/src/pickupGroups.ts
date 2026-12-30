import { usablePickupCode } from '../pickup.js'
import type { ParcelItem } from './types'

export function hasUsableCode(p: Pick<ParcelItem, 'code' | 'trackingNo'>): boolean {
  return usablePickupCode(p.code) && p.code.toUpperCase() !== String(p.trackingNo || '').toUpperCase()
}

// Mirrors Android WaybillNumbers.isSf: uppercase SF prefix followed by 12-15 digits, full match.
export function isSfWaybill(no: string): boolean {
  return /^SF[0-9]{12,15}$/.test(no)
}

export function dedupeParcels(items: ParcelItem[]): ParcelItem[] {
  const map = new Map<string, ParcelItem>()
  for (const item of items) {
    const no = String(item.trackingNo || '').trim().toUpperCase()
    // Merge remote items sharing a waybill across platforms; local SMS entries stay distinct.
    const k = no && item.source !== 'local' ? no : `u:${item.id || ''}:${item.code}:${item.receivedAt}`
    const prev = map.get(k)
    if (!prev) { map.set(k, item); continue }
    const itemUsable = hasUsableCode(item)
    const prevUsable = hasUsableCode(prev)
    const main = itemUsable && !prevUsable
      ? item
      : prevUsable
        ? prev
        : (prev.status === '待取件' ? prev : item)
    const other = main === prev ? item : prev
    const code = hasUsableCode(main) ? main.code : (hasUsableCode(other) ? other.code : (main.code || other.code))
    // A real pickup code on a pending item must not be buried into 已签收 by a conflicting copy.
    const status = hasUsableCode(main) && main.status === '待取件'
      ? '待取件'
      : (prev.status === '已签收' || item.status === '已签收' ? '已签收' : '待取件')
    // Never borrow another platform's rawMeta (stationId / shippingId) for main.source detail lookups.
    const rawMeta = main.rawMeta || (main.source === other.source ? other.rawMeta : undefined)
    map.set(k, {
      ...other,
      ...main,
      id: main.id,
      source: main.source,
      code,
      status,
      transit: status === '已签收' ? false : Boolean(main.transit && !main.code),
      station: main.station || other.station,
      receivedAt: (prev.receivedAt && item.receivedAt) ? Math.min(prev.receivedAt, item.receivedAt) : (item.receivedAt || prev.receivedAt),
      rawMeta,
    })
  }
  return [...map.values()]
}

export function segmentsOf(items: ParcelItem[]) {
  const pending: ParcelItem[] = []
  const transit: ParcelItem[] = []
  const done: ParcelItem[] = []
  for (const p of items) {
    if (p.status === '已签收') done.push(p)
    else if (p.transit) transit.push(p)
    else pending.push(p)
  }
  return { pending, transit, done }
}

export function groupByStation(items: ParcelItem[]): { station: string; items: ParcelItem[] }[] {
  const groups = new Map<string, ParcelItem[]>()
  for (const p of items) {
    const key = (p.station || '').trim() || '未知驿站'
    const arr = groups.get(key)
    if (arr) arr.push(p)
    else groups.set(key, [p])
  }
  return [...groups.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'zh-CN'))
    .map(([station, list]) => ({ station, items: list }))
}
