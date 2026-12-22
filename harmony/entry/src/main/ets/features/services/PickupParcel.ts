// Android PickupCodes, WaybillNumbers and SmsCodeExtractor equivalents for explicit paste only.
export const PARCEL_TABS: string[] = ['待取件', '运输中', '已签收']
const DAY_MS: number = 86400000
const VERIFICATION = /验证码|校验码|验证如下|动态码|登录码|安全码|动态密码|一次性密码|OTP/i
const CARRIER_NAMES: string[] = [
  '顺丰速运', '圆通速递', '中通快递', '申通快递', '韵达快递', '百世快递', '极兔速递',
  '中国邮政', 'EMS', '京东物流', '菜鸟驿站', '丰巢', '德邦快递', '宅急送'
]
const CARRIER_MARKS: string[] = [
  '顺丰', '圆通', '中通', '申通', '韵达', '百世', '极兔', '邮政', 'EMS', '京东', '菜鸟', '丰巢', '德邦', '宅急送'
]

export class PickupParcel {
  code: string = ''
  carrier: string = ''
  station: string = ''
  trackingNo: string = ''
  receivedAt: number = 0
  status: string = '待取件'
}

function validWaybill(no: string): boolean {
  return /^[A-Z0-9]{6,24}$/.test(no) && no.replace(/\D/g, '').length >= 6 && !/^(?:86)?1[3-9]\d{9}$/.test(no)
}

function firstWaybill(text: string, pattern: RegExp): string {
  let match = pattern.exec(text)
  while (match !== null) {
    if (validWaybill(match[1])) return match[1]
    match = pattern.exec(text)
  }
  return ''
}

// A free-form number can be searched manually, but never save it from a notification.
function explicitWaybill(text: string): string {
  const labelled = firstWaybill(text, /(?:运单号|快递单号|物流单号|单号)\s*[:：]?\s*([A-Z0-9]{6,24})(?![A-Z0-9*＊])/g)
  if (labelled !== '') return labelled
  return firstWaybill(text,
    /(?:^|[^A-Z0-9*＊])((?:SF|YT|JT|JD|ZTO|STO|YD|EMS|DB|KK|DPK|TT|YUNDA|JDVA|JDV|JDX|77|78)[A-Z0-9]{8,18})(?![A-Z0-9*＊])/g)
}

export function extractWaybill(raw: string): string {
  if (raw.length > 2000 || VERIFICATION.test(raw)) return ''
  const text = raw.trim().toUpperCase()
  const no = explicitWaybill(text)
  if (no !== '') return no
  return validWaybill(text) ? text : firstWaybill(text, /(?:^|[^A-Z0-9*＊])([A-Z0-9]{10,20})(?![A-Z0-9*＊])/g)
}

function extractCode(text: string, parcelContext: boolean): string {
  const guided = text.match(/(?:取件码|提货码|凭码|出货码|取货码|取件密码)[\s:：为是【（(「“#]{0,6}([0-9A-Za-z][0-9A-Za-z-]{2,11})(?![0-9A-Za-z*＊-])/)
  if (guided) return guided[1]
  const byCode = text.match(/凭\s*([0-9A-Za-z][0-9A-Za-z-]{2,11})\s*(?:取件|提货|取货)/)
  if (byCode) return byCode[1]
  if (!parcelContext) return ''
  const segmented = /(?:^|[^A-Za-z0-9*＊-])(\d{1,3}-\d{1,3}-\d{2,6}|[A-Za-z]-?\d{1,3}-\d{2,6}|[A-Za-z]\d{1,2}-\d{1,3}-\d{2,6})(?![A-Za-z0-9*＊-])/g
  let match = segmented.exec(text)
  while (match !== null) {
    if (!/^(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12][0-9]|3[01])-(?:19|20)[0-9]{2}$/.test(match[1])) return match[1]
    match = segmented.exec(text)
  }
  return ''
}

function usable(code: string): boolean {
  return code.length >= 3 && code.length <= 16 && /\d/.test(code) &&
    /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(code) && !/[Xx]{2,}/.test(code) && !/^\d{9,}$/.test(code)
}

export function parsePickupNotification(raw: string, now: number): PickupParcel | undefined {
  if (raw.length > 500 || VERIFICATION.test(raw)) return undefined
  const text = raw.replace(/[\r\n]/g, ' ').replace(/[－—–]/g, '-')
  const item = new PickupParcel()
  const carrierIndex = CARRIER_MARKS.findIndex((name: string) => text.includes(name))
  if (carrierIndex >= 0) item.carrier = CARRIER_NAMES[carrierIndex]
  const named = text.match(/菜鸟驿站|快递驿站|妈妈驿站|丰巢智能柜|多多驿站/)
  const labelled = text.match(/(?:站点[:：]|取件点[:：]|已到达?|送至|【)([\u4e00-\u9fa5]{2,12}(?:驿站|快递点|代收点|便利店|智能柜))/)
  item.station = named ? named[0] : (labelled ? labelled[1] : '')
  item.code = extractCode(text, item.carrier !== '' || item.station !== '' || /快递|包裹/.test(text))
  if (!usable(item.code)) return undefined
  item.trackingNo = explicitWaybill(text.toUpperCase())
  if (item.trackingNo === item.code.toUpperCase()) return undefined
  item.receivedAt = now
  return item
}

function sameParcel(a: PickupParcel, b: PickupParcel): boolean {
  if (a.trackingNo !== '' && b.trackingNo !== '') return a.trackingNo === b.trackingNo
  return a.code === b.code && a.station === b.station &&
    Math.floor(a.receivedAt / DAY_MS) === Math.floor(b.receivedAt / DAY_MS)
}

export class ParcelUpdate {
  items: PickupParcel[] = []
  message: string = ''
  tab: string = ''
}

// Only user-approved codes can enter the book. Marked and active items have the same retention period.
export function updateParcels(items: PickupParcel[], now: number, action: string, target?: PickupParcel): ParcelUpdate {
  const next = new ParcelUpdate()
  next.items = items.filter((item: PickupParcel) => item.receivedAt <= now && item.receivedAt >= now - 7 * DAY_MS)
    .sort((a: PickupParcel, b: PickupParcel) => b.receivedAt - a.receivedAt).slice(0, 100)
  if (!target) return next
  const index = next.items.findIndex((item: PickupParcel) => sameParcel(item, target))
  if (action === 'add') {
    if (index >= 0) {
      next.tab = next.items[index].status
      next.message = next.tab === '已签收' ? '此取件码已标记为已取出' : '列表中已存在该包裹'
    } else if (usable(target.code) && target.receivedAt <= now && target.receivedAt >= now - 7 * DAY_MS) {
      next.items.unshift(target)
      next.items = next.items.slice(0, 100)
      next.tab = '待取件'
      next.message = '已加入本机待取件'
    }
  } else if (index >= 0 && action === 'delete') {
    next.items.splice(index, 1)
    next.message = '已删除本机记录'
  } else if (index >= 0 && action === 'pick') {
    const before = next.items[index]
    const done = new PickupParcel()
    done.receivedAt = before.receivedAt
    done.carrier = before.carrier
    done.station = before.station
    done.trackingNo = before.trackingNo
    done.status = '已签收'
    done.code = before.code
    next.items[index] = done
    next.message = '已移入已签收'
  }
  return next
}

export function demoParcels(now: number): PickupParcel[] {
  const carriers = ['顺丰', '淘宝', '拼多多']
  return carriers.map((name: string, index: number): PickupParcel => {
    const item = new PickupParcel()
    item.status = PARCEL_TABS[index]
    item.code = index === 0 ? 'A-12-0345' : ''
    item.station = '演示校区 · 东门驿站'
    item.carrier = name
    item.receivedAt = now - index * 3600000
    item.trackingNo = 'DEMO1000000' + (2 - index)
    return item
  })
}
