// 移植自 harmony PickupParcel.ts & PickupCode.ts：本地识别快递取件短信与生成 Code 128 条码。
const VERIFICATION = /验证码|校验码|验证如下|动态码|登录码|安全码|动态密码|一次性密码|OTP/i
const CARRIER_NAMES = [
  '顺丰速运', '圆通速递', '中通快递', '申通快递', '韵达快递', '百世快递', '极兔速递',
  '中国邮政', 'EMS', '京东物流', '菜鸟驿站', '丰巢', '德邦快递', '宅急送',
]
const CARRIER_MARKS = [
  '顺丰', '圆通', '中通', '申通', '韵达', '百世', '极兔', '邮政', 'EMS', '京东', '菜鸟', '丰巢', '德邦', '宅急送',
]

const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
]

function validWaybill(no) {
  return /^[A-Z0-9]{6,24}$/.test(no) && no.replace(/\D/g, '').length >= 6 && !/^(?:86)?1[3-9]\d{9}$/.test(no)
}

function explicitWaybill(text) {
  const labelled = /(?:运单号|快递单号|物流单号|单号)\s*[:：]?\s*([A-Z0-9]{6,24})(?![A-Z0-9*＊])/.exec(text)
  if (labelled && validWaybill(labelled[1])) return labelled[1]
  const prefixed = /(?:^|[^A-Z0-9*＊])((?:SF|YT|JT|JD|ZTO|STO|YD|EMS|DB|KK|DPK|TT|YUNDA|JDVA|JDV|JDX|77|78)[A-Z0-9]{8,18})(?![A-Z0-9*＊])/.exec(text)
  return prefixed && validWaybill(prefixed[1]) ? prefixed[1] : ''
}

const CALENDAR_DATE = /^(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12][0-9]|3[01])-(?:19|20)[0-9]{2}$/
const SEGMENTED_GLOBAL = /(?:^|[^A-Za-z0-9*＊-])(\d{1,3}-\d{1,3}-\d{2,6}|[A-Za-z]-?\d{1,3}-\d{2,6}|[A-Za-z]\d{1,2}-\d{1,3}-\d{2,6})(?![A-Za-z0-9*＊-])/g

function usableCode(code) {
  return code.length >= 3 && code.length <= 16 && /\d/.test(code)
    && /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(code)
    && !/[Xx]{2,}/.test(code) && !/^\d{9,}$/.test(code)
}

// Aligned with nishi-spec/pickup.nishi usablePickupCode: strict, no trim tolerance,
// rejects 9+ digit pure numbers and >=9-digit all-digit codes (8-digit pure numeric allowed by spec).
export function usablePickupCode(code) {
  if (typeof code !== 'string') return false
  if (code.length < 3 || code.length > 16 || /[\r\n]/.test(code)) return false
  if (!/\d/.test(code) || !/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(code)) return false
  if (/[Xx]{2,}/.test(code)) return false
  if (/^\d+$/.test(code) && code.length > 8) return false
  return true
}

// Bulk SMS paste helper: splits on line breaks and parses up to 30 non-OTP pickup messages.
export function parsePickupSmsBatch(raw, now = Date.now()) {
  const text = String(raw ?? '').slice(0, 20_000)
  if (!text.trim() || VERIFICATION.test(text) && !text.includes('\n')) return []
  const out = []
  const seen = new Set()
  for (const line of text.split(/[\r\n]+/).map(s => s.trim()).filter(Boolean).slice(0, 200)) {
    const item = parsePickupSms(line, now)
    if (!item) continue
    const key = `${item.code}|${item.station}|${item.trackingNo}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
    if (out.length >= 30) break
  }
  return out
}

export function parsePickupSms(raw, now = Date.now()) {
  const input = String(raw ?? '').trim()
  if (!input || input.length > 600 || VERIFICATION.test(input)) return null
  const text = input.replace(/[\r\n]/g, ' ').replace(/[－—–]/g, '-')
  const carrierIdx = CARRIER_MARKS.findIndex(mark => text.includes(mark))
  const carrier = carrierIdx >= 0 ? CARRIER_NAMES[carrierIdx] : ''
  const namedStation = text.match(/菜鸟驿站|快递驿站|妈妈驿站|丰巢智能柜|多多驿站/)
  const labelledStation = text.match(/(?:站点[:：]|取件点[:：]|已到达?|送至|【)([\u4e00-\u9fa5]{2,12}(?:驿站|快递点|代收点|便利店|智能柜))/)
  const station = namedStation ? namedStation[0] : (labelledStation ? labelledStation[1] : '')
  const parcelCtx = Boolean(carrier || station || /快递|包裹/.test(text))

  let code = ''
  const guided = text.match(/(?:取件码|提货码|凭码|出货码|取货码|取件密码)[\s:：为是【（(「“#]{0,6}([0-9A-Za-z][0-9A-Za-z-]{2,11})(?![0-9A-Za-z*＊-])/)
  if (guided) code = guided[1]
  else {
    const byCode = text.match(/凭\s*([0-9A-Za-z][0-9A-Za-z-]{2,11})\s*(?:取件|提货|取货)/)
    if (byCode) code = byCode[1]
    else if (parcelCtx) {
      code = Array.from(text.matchAll(SEGMENTED_GLOBAL), m => m[1]).find(c => !CALENDAR_DATE.test(c)) || ''
    }
  }
  if (!usableCode(code)) return null
  const trackingNo = explicitWaybill(text.toUpperCase())
  if (trackingNo === code.toUpperCase()) return null
  return { code, carrier: carrier || '快递', station, trackingNo, receivedAt: now, status: '待取件' }
}

export function extractWaybill(raw) {
  const u = String(raw ?? '').trim().toUpperCase()
  const fromMsg = explicitWaybill(u)
  if (fromMsg) return fromMsg
  if (validWaybill(u)) return u
  const generic = /(?:^|[^A-Z0-9*＊])([A-Z0-9]{10,20})(?![A-Z0-9*＊])/.exec(u)
  return generic && validWaybill(generic[1]) ? generic[1] : ''
}

export function extractSfStaticSeg(raw) {
  const s = String(raw ?? '').trim().toUpperCase()
  if (!s) return ''
  const acsIdx = s.indexOf('ACS')
  const cand = acsIdx >= 0 ? s.slice(acsIdx + 3, acsIdx + 13) : s
  return /^[0-9A-Z]{10}$/.test(cand) ? cand : ''
}

export function buildSfIdentityCode(unixSec, staticSeg) {
  const seg = extractSfStaticSeg(staticSeg)
  if (!seg) return ''
  return `${Math.floor(unixSec) - 1640010000}ACS${seg}`
}

export function encodeCode128Modules(content, quiet = 10) {
  if (!content || content.length > 80 || !/^[\x20-\x7e]+$/.test(content)) return []
  const codes = [104] // Code B
  for (let i = 0; i < content.length; i++) codes.push(content.charCodeAt(i) - 32)
  let checksum = codes[0]
  for (let i = 1; i < codes.length; i++) checksum = (checksum + i * codes[i]) % 103
  codes.push(checksum, 106)
  const mods = Array(quiet).fill(0)
  for (const c of codes) {
    const pat = CODE128_PATTERNS[c]
    for (let i = 0; i < pat.length; i++) {
      const bit = i % 2 === 0 ? 1 : 0
      const w = Number(pat[i])
      for (let k = 0; k < w; k++) mods.push(bit)
    }
  }
  for (let i = 0; i < quiet; i++) mods.push(0)
  return mods
}

export function renderCode128Svg(content) {
  const mods = encodeCode128Modules(content)
  if (!mods.length) return ''
  let bars = ''
  for (let i = 0; i < mods.length; i++) {
    if (mods[i]) bars += `<rect x="${i}" y="0" width="1" height="56"/>`
  }
  return `<svg class="barcode" viewBox="0 0 ${mods.length} 56" preserveAspectRatio="none" role="img" aria-label="条码 ${content}"><rect width="${mods.length}" height="56" fill="#fff"/><g fill="#111">${bars}</g></svg>`
}
