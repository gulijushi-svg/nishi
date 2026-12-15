// Domain equivalents of Android Nishi 1.3.2 (41eb0368). No provider calls.
export function serviceTab(raw: string): string {
  return raw === 'wash' || raw === 'electricity' ? raw : 'water'
}

export class WashInput {
  kind: string
  value: string
  constructor(kind: string, value: string) {
    this.kind = kind
    this.value = value
  }
}

// Corresponds to data/wash/WashTrade.kt. Raw scan text is not saved or logged.
export function parseWashInput(raw: string, manual: boolean): WashInput | undefined {
  const input = raw.trim()
  if (input === '' || input.length > 2048) return undefined
  if (manual && /^[0-9]+$/.test(input)) {
    const numeric = Number(input)
    return numeric > 0 && numeric <= 2147483647 ? new WashInput('device', numeric.toString()) : undefined
  }
  const parameter = /(?:^|[?&#])NQT=([^&#]*)/gi
  const first = parameter.exec(input)
  let token = input
  if (first) {
    if (parameter.exec(input)) return undefined
    try {
      // decodeURIComponent keeps a literal plus, as Android's parser does.
      token = decodeURIComponent(first[1])
    } catch {
      return undefined
    }
  } else if (input.includes('://') || input.includes('?') || input.includes('#')) {
    return undefined
  }
  return token !== '' && !/[\x00-\x1f\x7f-\x9f\s\ufffd]/.test(token)
    ? new WashInput('scan', token) : undefined
}

export function validStudentId(raw: string): boolean {
  return /^[0-9]{4,32}$/.test(raw)
}

export function clampThreshold(n: number, fallback: number = 15): number {
  if (!Number.isFinite(n)) return fallback
  return Math.min(100, Math.max(1, Math.round(n)))
}

export class ElectricityRoom {
  name: string = ''
  remaining: number = 0
  used: number = 0
  power: string = ''
  verify: string = ''
}

export class ElectricitySnapshot {
  rooms: ElectricityRoom[] = []
  fetchedAt: number = 0
  offline: boolean = false
}

export class AreaOption {
  id: number = 0
  label: string = ''
}

export class WashDevice {
  goodsId: number = 0
  goodsName: string = ''
  orgName: string = ''
  workStatus: number = 0
  runningUntil: number = 0
  totalSeconds: number = 0
}

export class WashAddon {
  name: string = ''
  description: string = ''
  price: string = ''
  copies: number = 1
  skuId: string = ''
  goodsId: string = ''
}

export class WashAddonGroup {
  name: string
  variants: WashAddon[]
  constructor(name: string, variants: WashAddon[]) {
    this.name = name
    this.variants = variants
  }
}

export class WashChoice {
  group: string
  checked: boolean
  index: number
  constructor(group: string, checked: boolean, index: number) {
    this.group = group
    this.checked = checked
    this.index = index
  }
}

export class WashTimeTier {
  time: number = 0
  price: string = ''
  enabled: boolean = false
}

export class WashSku {
  id: number = 0
  name: string = ''
  feature: string = ''
  unit: string = ''
  price: string = ''
  attach: number = 0
  stockState: number = 1
  scanAvailable: boolean = true
  tiers: WashTimeTier[] = []
}

export class WashDetail {
  goodsId: number = 0
  name: string = ''
  orgName: string = ''
  category: string = '00'
  modes: WashSku[] = []
  attached: WashAddon[] = []
}

export class WashOrder {
  id: string = ''
  created: string = ''
  state: number = -1
  machine: string = ''
  mode: string = ''
  payPrice: string = ''
  markPrice: string = ''
}

export class WashSnapshot {
  devices: WashDevice[] = []
  orders: WashOrder[] = []
  detail: WashDetail | undefined = undefined
  ordersOutdated: boolean = false
  orderHasMore: boolean = false
}

export function orderState(code: number): string {
  if (code === 0) return '待支付'
  if (code === 1) return '已超时'
  if (code === 2) return '已支付'
  if (code === 3) return '已完成'
  return '状态待核对'
}

export function washCategory(code: string): string {
  if (code === '01' || code === '1') return '洗鞋机'
  if (code === '02' || code === '2') return '烘干机'
  if (code === '03' || code === '3') return '吹风机'
  return '洗衣机'
}

export function isTimed(detail: WashDetail): boolean {
  return ['2', '3', '02', '03'].includes(detail.category) ||
    detail.modes.some(item => item.tiers.length > 0)
}

export function supplySku(mode: WashSku): boolean {
  return /消毒|洗衣液|洗衣粉|柔顺|除菌|护理/.test(mode.name + ' ' + mode.feature + ' ' + mode.unit)
}

export function supportsSupplies(mode: WashSku): boolean {
  return mode.attach !== 0 || (mode.name.trim() !== '' && !/桶自洁|单脱水/.test(mode.name))
}

export function addonCopies(addon: WashAddon): number {
  const match = /(\d+)\s*份/.exec(addon.description)
  if (match) {
    const count = Number(match[1])
    if (Number.isInteger(count) && count > 0 && count <= 2147483647) return count
  }
  return Math.max(1, Number.isInteger(addon.copies) ? addon.copies : 1)
}

export function groupSupplies(rows: WashAddon[]): WashAddonGroup[] {
  const groups: WashAddonGroup[] = []
  for (const row of rows) {
    if (row.name.trim() === '' || row.goodsId === '' || row.skuId === '') continue
    let group = groups.find(item => item.name === row.name)
    if (group === undefined) {
      group = new WashAddonGroup(row.name, [])
      groups.push(group)
    }
    if (!group.variants.some(item => item.goodsId === row.goodsId && item.skuId === row.skuId)) {
      group.variants.push(row)
    }
  }
  for (const group of groups) group.variants.sort((a, b) => addonCopies(a) - addonCopies(b))
  return groups.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
}

export function changeChoice(choice: WashChoice, count: number, action: string): WashChoice {
  if (count < 1 || !Number.isInteger(count)) return new WashChoice(choice.group, false, 0)
  const index = Math.max(0, Math.min(count - 1, choice.index))
  if (action === 'toggle') return new WashChoice(choice.group, !choice.checked, index)
  if (!choice.checked) return new WashChoice(choice.group, false, index)
  const shift = action === 'plus' ? 1 : action === 'minus' ? -1 : 0
  return new WashChoice(choice.group, true, Math.max(0, Math.min(count - 1, index + shift)))
}

export function timeTiers(mode: WashSku): WashTimeTier[] {
  if (mode.stockState !== 1 || !mode.scanAvailable) return []
  return mode.tiers.filter(item => item.enabled && Number.isInteger(item.time) && item.time > 0 &&
    moneyText(item.price) !== '--').sort((a, b) => b.time - a.time)
}

export function moneyText(raw: string): string {
  const text = raw.trim()
  if (!/^[0-9]{1,6}(\.[0-9]+)?$/.test(text)) return '--'
  const parts = text.split('.')
  const whole = Number(parts[0]).toString()
  const decimals = (parts[1] ?? '').replace(/0+$/, '')
  return decimals.length === 0 ? whole : whole + '.' + decimals
}

// Reproduce WashScreen's actual review lines. No standalone cost estimate or
// default selection. The timed mode uses the tier amount, not the outer unit price.
export function reviewWash(detail: WashDetail, mode: WashSku, minutes: number,
  choices: WashChoice[], simple: number[]): string {
  if (!detail.modes.includes(mode) || supplySku(mode) || detail.goodsId < 1 || isTimed(detail) !== (minutes > 0)) return ''
  const price = minutes > 0 ? timeTiers(mode).find(item => item.time === minutes)?.price ?? '' : mode.price
  if (moneyText(price) === '--') return ''
  const lines = [(detail.name || washCategory(detail.category)) + ' · ID ' + detail.goodsId]
  if (detail.orgName) lines.push(detail.orgName)
  lines.push((mode.name || '套餐 ' + mode.id) + (minutes > 0 ? ' · ' + minutes + ' 分钟' : '') +
    ' · ¥' + moneyText(price))
  if (minutes <= 0 && supportsSupplies(mode)) {
    const groups = groupSupplies(detail.attached)
    if (groups.length > 0) {
      for (const group of groups) {
        const choice = choices.find(item => item.group === group.name && item.checked)
        if (choice !== undefined) {
          const variant = group.variants[choice.index]
          if (!variant || moneyText(variant.price) === '--') return ''
          lines.push('+ ' + group.name + ' × ' + addonCopies(variant) + ' · ¥' + moneyText(variant.price))
        }
      }
    } else {
      for (const mode of detail.modes) {
        if (supplySku(mode) && simple.includes(mode.id)) {
          if (moneyText(mode.price) === '--') return ''
          lines.push('+ ' + mode.name + ' · ¥' + moneyText(mode.price))
        }
      }
    }
  } else if (minutes <= 0 && (choices.some(item => item.checked) || simple.length > 0)) {
    lines.push('此模式不含已选洗护用品')
  }
  lines.push('', '以上为标价，实付以支付宝为准。')
  return lines.join('\n')
}

export function reportedWashUsage(device: WashDevice, now: number): string {
  if (device.runningUntil > now && device.totalSeconds > 0) {
    const seconds = Math.ceil((device.runningUntil - now) / 1000)
    return Math.floor(seconds / 60).toString() + ':' + (seconds % 60).toString().padStart(2, '0')
  }
  return device.workStatus === 10 && device.runningUntil <= 0 ? '空闲' : '使用中'
}
