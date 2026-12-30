// 企鹅洗衣支付辅助：区分 H5 收银台链接与原生 SDK 订单串。
// appId=20000067 是支付宝内置 H5 网页容器，只认 url=；直接传 orderString= 会打开空白 WebView。
// App 支付串（alipay.trade.app.pay）必须放进同域 alipay-cashier.html，在支付宝 WebView 里调 AlipayJSBridge.tradePay。

export const WASH_ALIPAY_CASHIER_URL = 'https://app.nishiapp.app/alipay-cashier.html'

export function washOrderStatusText(status: number): string {
  if (status === 0) return '待支付'
  if (status === 1) return '已超时'
  if (status === 2) return '已支付'
  if (status === 3) return '已完成'
  if (status === 4) return '已取消'
  return `订单 ${status}`
}

export function isWashPaidStatus(status: number): boolean {
  return status === 2 || status === 3
}

export function isWashExpiredStatus(status: number): boolean {
  // 1 已超时与 4 已取消均为已关闭订单（与 Android 1..4 终态一致）。
  return status === 1 || status === 4
}

/** 从 orderStr 的 biz_content 中提取金额用于展示；绝不修改传给 tradePay 的原串。 */
export function extractWashOrderAmount(orderStr: string): string {
  try {
    const bizRaw = new URLSearchParams(orderStr).get('biz_content')
    if (!bizRaw) return ''
    const biz = JSON.parse(bizRaw)
    const total = biz?.total_amount
    return total === undefined || total === null ? '' : String(total)
  } catch {
    return ''
  }
}

function defaultCashierUrl(): string {
  try {
    if (typeof window !== 'undefined' && window.location?.protocol === 'https:') {
      return `${window.location.origin}/alipay-cashier.html`
    }
  } catch { /* ignore */ }
  return WASH_ALIPAY_CASHIER_URL
}

export function buildWashAlipayDeepLink(orderStr: string, amount?: string, cashierUrl?: string): string {
  const p = String(orderStr || '').trim()
  if (!p) return ''
  if (/^alipays:\/\//i.test(p)) return p
  if (/^https?:\/\//i.test(p)) {
    return `alipays://platformapi/startapp?appId=20000067&startMultApp=YES&url=${encodeURIComponent(p)}`
  }
  const cashier = (cashierUrl !== undefined ? cashierUrl : defaultCashierUrl()).split('#')[0].trim()
  if (!cashier || !/^https:\/\//i.test(cashier)) return ''
  // orderStr 放在 # 片段里：不会随 HTTP 请求发给服务器，URLSearchParams 编码也不会把原串里的 + / % 弄坏。
  const hash = new URLSearchParams()
  hash.set('orderStr', p)
  const amt = String(amount || extractWashOrderAmount(p) || '').trim()
  if (amt) hash.set('amount', amt)
  return `alipays://platformapi/startapp?appId=20000067&startMultApp=YES&url=${encodeURIComponent(`${cashier}#${hash.toString()}`)}`
}

export interface WashPayLaunch {
  kind: 'url' | 'orderString'
  /** H5 网页链接或 alipays scheme 可直接跳转；SDK 支付串必须走 tryScheme */
  directUrl: string
  /** alipays://platformapi/startapp?appId=20000067&url=... 唤起支付宝收银台 */
  tryScheme: string
  reliable: boolean
  amount: string
}

export function getWashPayLaunch(prepayParam: string): WashPayLaunch {
  const p = String(prepayParam || '').trim()
  const isHttp = /^https?:\/\//i.test(p)
  const isScheme = /^alipays:\/\//i.test(p)
  const tryScheme = buildWashAlipayDeepLink(p)
  return {
    kind: isHttp || isScheme ? 'url' : 'orderString',
    directUrl: isHttp || isScheme ? p : '',
    tryScheme: tryScheme || (isHttp || isScheme ? p : ''),
    reliable: Boolean(p && (isHttp || isScheme || tryScheme)),
    amount: isHttp || isScheme ? '' : extractWashOrderAmount(p),
  }
}
