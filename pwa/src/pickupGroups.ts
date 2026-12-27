import { usablePickupCode } from '../pickup.js'
import type { ParcelItem } from './types'

export function hasUsableCode(p: Pick<ParcelItem, 'code' | 'trackingNo'>): boolean {
  return usablePickupCode(p.code) && p.code.toUpperCase() !== String(p.trackingNo || '').toUpperCase()
}

export function dedupeParcels(items: ParcelItem[]): ParcelItem[] {
  const map = new Map<string, ParcelItem>()
  for (const item of items) {
    const no = String(item.trackingNo || '').trim().toUpperCase()
    // Prefer merging items that share a waybill within the same platform; local SMS entries stay distinct.
    const k = no && item.source !== 'local' ? `${item.source || 'x'}:${no}` : `u:${item.id || ''}:${item.code}:${item.receivedAt}`
    const prev = map.get(k)
    if (!prev) { map.set(k, item); continue }
    const code = hasUsableCode(item) && (!hasUsableCode(prev) || prev.source === 'local') ? item.code : prev.code
    const status = prev.status === '已签收' || item.status === '已签收' ? '已签收' : '待取件'
    map.set(k, {
      ...prev,
      ...item,
      code,
      status,
      transit: status === '已签收' ? false : Boolean(prev.transit && item.transit),
      station: item.station || prev.station,
      receivedAt: (prev.receivedAt && item.receivedAt) ? Math.min(prev.receivedAt, item.receivedAt) : (item.receivedAt || prev.receivedAt),
      rawMeta: item.rawMeta || prev.rawMeta,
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
