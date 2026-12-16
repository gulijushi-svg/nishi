import { WashClient, WashOrder as ApiOrder, WashOrderDetail as ApiReceipt, WaterWashError, waterWashInvalid } from './WaterWashClient'
import { WashDevice, WashDetail, WashSku, WashAddon, WashChoice, WashTimeTier, WashOrder, WashSnapshot,
  ReceiptLine, isTimed, supplySku, supportsSupplies, groupSupplies, addonCopies, reviewWash, timeTiers,
  moneyText, washCategory } from './ServiceParityModel'

function assertCurrent(current: () => boolean): void {
  if (!current()) throw new Error('ACCOUNT_CHANGED')
}

function requireId(id: number): void {
  if (!Number.isSafeInteger(id) || id <= 0) throw waterWashInvalid('无效设备编号')
}

function supply(name: string, details: string, fallback: number, price: string, goods: string, sku: string): WashAddon {
  const item = new WashAddon()
  item.name = name.replace(/\s*\d+\s*份\s*$/, '').trim() || '洗护用品'
  item.description = name + ' ' + details
  item.copies = fallback
  item.price = price
  item.goodsId = goods
  item.skuId = sku
  return item
}

export async function fetchWashDetail(client: WashClient, token: string, id: number,
  current: () => boolean): Promise<WashDetail> {
  requireId(id)
  assertCurrent(current)
  const source = await client.goodsDetails(token, id)
  assertCurrent(current)
  if (source.goodsId !== id) throw waterWashInvalid('设备编号不一致，请核对机身后重新选择')
  const detail = new WashDetail()
  detail.goodsId = id
  detail.name = source.name
  detail.orgId = source.orgId
  detail.orgName = source.orgName
  detail.category = source.categoryCode
  const modes = await client.goodsSkus(token, id)
  assertCurrent(current)
  const ids = new Set<number>()
  for (const mode of modes) {
    if (mode.skuId <= 0 || !Number.isSafeInteger(mode.skuId)) continue
    if (ids.has(mode.skuId)) throw waterWashInvalid('套餐编号重复，请刷新设备')
    ids.add(mode.skuId)
    const sku = new WashSku()
    sku.id = mode.skuId
    sku.name = mode.name
    sku.price = mode.price
    sku.unit = mode.unit
    sku.attach = mode.attach
    sku.feature = mode.feature
    sku.scanAvailable = mode.scanAvailable
    sku.stockState = mode.stockState
    sku.tiers = mode.tiers.map(entry => {
      const tier = new WashTimeTier()
      tier.enabled = entry.enabled
      tier.time = entry.time
      tier.price = entry.price
      return tier
    })
    detail.modes.push(sku)
  }
  if (isTimed(detail)) return detail
  try {
    const extras = await client.attachList(token, id)
    assertCurrent(current)
    for (const extra of extras) {
      if (!extra.goodsId || !extra.skuId) continue
      detail.attached.push(supply(extra.name, extra.feature + ' ' + extra.description, extra.copies, extra.price,
        extra.goodsId, extra.skuId))
    }
  } catch (error) {
    if (error instanceof WaterWashError && error.kind === 'session') throw error
    assertCurrent(current)
  }
  if (!detail.attached.length) {
    for (const sku of detail.modes) {
      if (supplySku(sku)) detail.attached.push(supply(sku.name, sku.feature, 1, sku.price, String(id), String(sku.id)))
    }
  }
  return detail
}

export function washOrder(row: ApiOrder, receipt?: ApiReceipt): WashOrder {
  const order = new WashOrder()
  order.id = row.orderNo || row.id
  if (receipt && order.id !== receipt.orderNo && order.id !== receipt.id) throw waterWashInvalid('订单编号不一致，请刷新核对')
  order.state = receipt && receipt.orderStatus >= 0 ? receipt.orderStatus : row.orderStatus
  order.markPrice = receipt?.markPrice || row.markPrice
  order.payPrice = receipt?.payPrice || row.payPrice
  order.machine = receipt?.machineName || row.machineName
  order.mode = receipt?.machineFunctionName || row.machineFunctionName
  order.created = receipt?.createTime || row.createTime
  order.finish = receipt?.finishTime || receipt?.completeTime || ''
  order.minutes = row.markMinutes
  if (receipt) {
    order.lines = receipt.lineItems.map(item => {
      const line = new ReceiptLine()
      line.name = item.skuName || '项目'
      line.amount = item.realPrice
      line.goodsId = item.goodsId
      return line
    })
  }
  return order
}

export function receiptFor(order: WashOrder, receipt: ApiReceipt): WashOrder {
  const row = new ApiOrder()
  row.orderNo = order.id
  row.orderStatus = order.state
  row.markPrice = order.markPrice
  row.payPrice = order.payPrice
  row.machineName = order.machine
  row.machineFunctionName = order.mode
  row.createTime = order.created
  row.markMinutes = order.minutes
  return washOrder(row, receipt)
}

export async function loadWashDevices(client: WashClient, token: string): Promise<WashDevice[]> {
  const list = await client.latestUsed(token)
  const devices: WashDevice[] = []
  const seen = new Set<number>()
  for (const item of list) {
    if (seen.has(item.goodsId) || !Number.isSafeInteger(item.goodsId) || item.goodsId <= 0) continue
    seen.add(item.goodsId)
    const device = new WashDevice()
    device.goodsId = item.goodsId
    device.goodsName = item.goodsName
    device.orgName = item.orgName
    device.workStatus = item.workStatus
    devices.push(device)
  }
  return devices
}

export async function loadWashOrders(client: WashClient, token: string, existing: WashSnapshot,
  page: number): Promise<WashSnapshot> {
  const history = await client.orderList(token, page, 20)
  const snapshot = new WashSnapshot()
  snapshot.devices = existing.devices
  if (page > 1) snapshot.orders = existing.orders.slice()
  const seen = new Set<string>(snapshot.orders.map(order => order.id))
  let added = 0
  for (const item of history.items) {
    const order = washOrder(item)
    if (order.id && seen.has(order.id)) continue
    if (order.id) seen.add(order.id)
    snapshot.orders.push(order)
    added++
  }
  snapshot.orderHasMore = history.items.length >= 20 && added > 0
  return snapshot
}

/** Provider's local wall clock is always Asia/Shanghai. */
export function washMillis(input: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(input.trim())
  if (!match) return 0
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), Number(match[6] ?? '0'))
  const canonical = match[1] + '-' + match[2] + '-' + match[3] + 'T' + match[4] + ':' + match[5] + ':' + (match[6] ?? '00')
  return new Date(ms).toISOString().slice(0, 19) === canonical ? ms - 28800000 : 0
}

export async function loadWashClocks(client: WashClient, token: string, snapshot: WashSnapshot,
  current: () => boolean): Promise<WashDevice[]> {
  const machines = snapshot.devices.map(item => {
    const device = new WashDevice()
    device.goodsId = item.goodsId
    device.goodsName = item.goodsName
    device.orgName = item.orgName
    device.workStatus = item.workStatus
    return device
  })
  if (machines.length === 0) return machines
  for (const order of snapshot.orders.slice(0, 8)) {
    if (!order.id) continue
    assertCurrent(current)
    try {
      const record = await client.orderDetail(token, order.id)
      assertCurrent(current)
      const end = washMillis(record.completeTime)
      if (end <= Date.now()) continue
      const goods = record.lineItems[0]?.goodsId
      const machine = machines.find(item => item.goodsId === goods)
      if (!machine || machine.runningUntil >= end) continue
      machine.runningUntil = end
      const start = washMillis(record.createTime) || end
      machine.totalSeconds = Math.max(1, Math.floor((end - start) / 1000))
    } catch (error) {
      if (error instanceof WaterWashError && error.kind === 'session') throw error
      assertCurrent(current)
    }
  }
  return machines
}

class TradeItem {
  goodsId: string
  skuId: string
  amount: string
  num: string
  soldType: string = '1'

  constructor(goodsId: string, skuId: string, amount: number, units: number) {
    this.goodsId = goodsId
    this.skuId = skuId
    this.amount = String(amount)
    this.num = String(units)
  }
}

class Promotion {
  assetId: string = '0'
  oldPromotionId: string = '3482'
  orgId: string
  promotionId: string = '0'
  promotionType: string = '4'
  constructor(id: number) { this.orgId = String(id) }
}

export class WashReview {
  summary: string = ''
  promotions: string = ''
  items: string = ''
  goodsId: number = 0
  paid: string = ''
}

/** Freeze exactly the server-provided selection displayed in the confirmation dialog. */
export function prepareReview(detail: WashDetail, mode: WashSku, minutes: number, choices: WashChoice[],
  simple: number[]): WashReview {
  const review = new WashReview()
  requireId(detail.goodsId)
  requireId(mode.id)
  if (mode.stockState !== 1 || !mode.scanAvailable || supplySku(mode) || !detail.modes.includes(mode) ||
    isTimed(detail) !== (minutes > 0) || (minutes > 0 && timeTiers(mode).filter(t => t.time === minutes).length !== 1)) {
    throw waterWashInvalid('所选套餐或时长不可用，请刷新后再试')
  }
  const summary = reviewWash(detail, mode, minutes, choices, simple)
  if (!summary) throw waterWashInvalid('套餐价格不完整，暂无法核对')
  const timed = minutes > 0
  const quantity = timed ? minutes : 1
  const items: TradeItem[] = [new TradeItem(String(detail.goodsId), String(mode.id), quantity, quantity)]
  if (!timed && supportsSupplies(mode)) {
    const offers = groupSupplies(detail.attached)
    for (const offer of offers) {
      const choice = choices.find(row => row.checked && row.group === offer.name)
      if (!choice) continue
      const variant = offer.variants[choice.index]
      if (!variant || moneyText(variant.price) === '--') throw waterWashInvalid('洗护用品信息不完整')
      items.push(new TradeItem(variant.goodsId, variant.skuId, addonCopies(variant), 1))
    }
    if (!offers.length) {
      for (const item of detail.modes) {
        if (supplySku(item) && simple.includes(item.id)) items.push(new TradeItem(String(detail.goodsId), String(item.id), 1, 1))
      }
    }
  }
  review.summary = summary
  review.promotions = timed ? '[]' : JSON.stringify([new Promotion(detail.orgId)])
  review.items = JSON.stringify(items)
  review.goodsId = detail.goodsId
  review.paid = timed ? '支付成功。' + washCategory(detail.category) + '会在到账后自动启动' +
    (mode.name ? '，请使用' + mode.name : '') + '，约 ' + minutes + ' 分钟' : '支付成功，请按洗衣机面板提示开始洗衣'
  return review
}

export interface WashCashier {
  pay: (order: string) => Promise<string>
}

export class CheckoutResult {
  state: string
  message: string

  constructor(state: string, message: string) {
    this.state = state
    this.message = message
  }
}

const RECONCILE = '，请先核对历史订单，勿重复下单。'

export class WashCheckout {
  private paying: boolean = false

  async confirm(client: WashClient, token: string, review: WashReview, cashier: WashCashier | undefined,
    current: () => boolean): Promise<CheckoutResult> {
    if (this.paying) throw waterWashInvalid('正在核对订单，请勿重复下单')
    if (!cashier) return new CheckoutResult('unavailable', '本机暂时无法使用支付宝，未创建订单')
    if (!token || !review.items || !review.summary || review.goodsId < 1) throw waterWashInvalid('请重新选择设备与套餐')
    assertCurrent(current)
    this.paying = true
    try {
      const number = await client.createOrder(token, review.promotions, review.items)
      assertCurrent(current)
      if (!number) return new CheckoutResult('history', '下单结果未确认' + RECONCILE)
      const param = await client.preparePayment(token, number)
      assertCurrent(current)
      if (!param.trim()) return new CheckoutResult('history', '订单已创建，暂时无法付款' + RECONCILE)
      const status = await cashier.pay(param)
      assertCurrent(current)
      if (status === '9000') return new CheckoutResult('paid', review.paid)
      return new CheckoutResult('history', (status === '6001' ? '已取消支付' : '支付结果未确认') + RECONCILE)
    } catch (error) {
      if (error instanceof WaterWashError && error.kind === 'session') throw error
      assertCurrent(current)
      return new CheckoutResult('history', '下单或支付结果未确认' + RECONCILE)
    } finally {
      this.paying = false
    }
  }
}

export const washCheckout = new WashCheckout()
