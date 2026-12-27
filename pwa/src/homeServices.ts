// 首页「常用服务」顺序模型与本地持久化（纯函数，供组件与 Node 单测共用）
import type { SubRoute } from './types'

export type HomeServiceId = Exclude<SubRoute, null>

export const HOME_SERVICE_ORDER_KEY = 'nishi.pwa.homeServiceOrder'

export const DEFAULT_HOME_SERVICE_ORDER = [
  'electricity',
  'pickup',
  'water',
  'wash',
  'grades',
  'exams',
  'notices',
  'classroom',
  'pocket',
  'accounts',
] as const satisfies readonly HomeServiceId[]

export type DefaultHomeServiceId = (typeof DEFAULT_HOME_SERVICE_ORDER)[number]
export type OrderedHomeServiceId = DefaultHomeServiceId | HomeServiceId

const KNOWN_IDS = new Set<string>(DEFAULT_HOME_SERVICE_ORDER)

/** 过滤未知/重复项，并把缺失项按默认顺序补齐到末尾，保证数组长度恒为默认服务数 */
export function normalizeServiceOrder(input: unknown): HomeServiceId[] {
  const seen = new Set<string>()
  const result: HomeServiceId[] = []
  if (Array.isArray(input)) {
    for (const item of input) {
      if (typeof item === 'string' && KNOWN_IDS.has(item) && !seen.has(item)) {
        seen.add(item)
        result.push(item as HomeServiceId)
      }
    }
  }
  for (const id of DEFAULT_HOME_SERVICE_ORDER) {
    if (!seen.has(id)) {
      seen.add(id)
      result.push(id)
    }
  }
  return result
}

/** 将 id 对应项移动到目标索引（自动夹取到 [0, length-1]），返回新数组 */
export function moveService(order: readonly HomeServiceId[], id: HomeServiceId, targetIndex: number): HomeServiceId[] {
  const from = order.indexOf(id)
  if (from < 0) return [...order]
  const clamped = Math.max(0, Math.min(order.length - 1, Math.trunc(targetIndex)))
  if (from === clamped) return [...order]
  const next = [...order]
  next.splice(from, 1)
  next.splice(clamped, 0, id)
  return next
}

export function isDefaultServiceOrder(order: readonly HomeServiceId[]): boolean {
  return order.length === DEFAULT_HOME_SERVICE_ORDER.length
    && DEFAULT_HOME_SERVICE_ORDER.every((id, idx) => order[idx] === id)
}

export function readServiceOrder(storage?: Pick<Storage, 'getItem'> | null): HomeServiceId[] {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null)
    const raw = s?.getItem(HOME_SERVICE_ORDER_KEY)
    if (!raw) return [...DEFAULT_HOME_SERVICE_ORDER]
    return normalizeServiceOrder(JSON.parse(raw))
  } catch {
    return [...DEFAULT_HOME_SERVICE_ORDER]
  }
}

export function writeServiceOrder(
  order: readonly HomeServiceId[],
  storage?: Pick<Storage, 'setItem' | 'removeItem'> | null,
): void {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null)
    const normalized = normalizeServiceOrder(order)
    if (isDefaultServiceOrder(normalized)) s?.removeItem(HOME_SERVICE_ORDER_KEY)
    else s?.setItem(HOME_SERVICE_ORDER_KEY, JSON.stringify(normalized))
  } catch { /* 隐私模式或配额满时忽略 */ }
}

/** 根据指针坐标在等距槽位矩形表中查找目标槽位（内缩 12% 磁滞区防边界抖动） */
export function findSlotAtPoint(
  x: number,
  y: number,
  slots: ReadonlyArray<{ left: number; top: number; width: number; height: number }>,
): number {
  for (let i = 0; i < slots.length; i++) {
    const r = slots[i]
    if (!r || r.width <= 0 || r.height <= 0) continue
    const mx = r.width * 0.12
    const my = r.height * 0.12
    if (x >= r.left + mx && x <= r.left + r.width - mx && y >= r.top + my && y <= r.top + r.height - my) {
      return i
    }
  }
  return -1
}
