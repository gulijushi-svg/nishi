// 企鹅洗衣支付辅助：区分 H5 收银台链接与原生 SDK 订单串，避免把 App 支付串拼成错误的 url= 链接。

export function washOrderStatusText(status: number): string {
  if (status === 0) return '待支付'
  if (status === 1) return '已超时'
  if (status === 2) return '已支付'
  if (status === 3) return '已完成'
  return '处理中'
}

export function isWashPaidStatus(status: number): boolean {
  return status === 2 || status === 3
}

export function isWashExpiredStatus(status: number): boolean {
  return status === 1
}

export interface WashPayLaunch {
  kind: 'url' | 'orderString'
  /** 仅在 kind === 'url' 时可直接作为网页链接跳转 */
  directUrl: string
  /** 仅作尽力尝试的 alipays scheme（不保证所有机型/版本支持） */
  tryScheme: string
  reliable: boolean
}

export function getWashPayLaunch(prepayParam: string): WashPayLaunch {
  const p = String(prepayParam || '').trim()
  const isHttp = /^https?:\/\//i.test(p)
  return {
    kind: isHttp ? 'url' : 'orderString',
    directUrl: isHttp ? p : '',
    tryScheme: p ? `alipays://platformapi/startapp?appId=20000067&orderString=${encodeURIComponent(p)}` : '',
    reliable: isHttp,
  }
}
