import { activityId } from './links.ts'

// PU returns a mix of numbers, strings, nulls and objects for the same fields.
// Keep the boundary here so views never render upstream HTML or use it as an action.
type Row = Record<string, any>
const text = (value: unknown) => value == null || typeof value === 'object' ? '' : String(value).trim()
const on = (flag: unknown) => /^(1|true)$/i.test(text(flag))
const off = (flag: unknown) => /^(0|false)$/i.test(text(flag))
const rows = (value: unknown): Row[] => Array.isArray(value) ? value.filter(v => v && typeof v === 'object') : []

export function pocketList(res: any) {
  return rows(res?.data?.msgList ?? res?.data?.list ?? res?.data)
}

export function pageInfo(res: any, page: number, limit = 20) {
  const d = res?.data
  const count = Number(d?.pageInfo?.count ?? d?.count ?? d?.total)
  const pages = Number(d?.pageInfo?.total)
  const length = pocketList(res).length
  const more = length > 0 && (pages > 0 ? page < pages : count > 0 ? page * limit < count : length >= limit)
  return { more, total: Number.isSafeInteger(count) && count >= 0 ? count : undefined }
}

export function plainText(raw: unknown) {
  return text(raw).replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi, '')
    .replace(/<br\s*\/?>|<\/(?:p|li|div)>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&amp;/gi, '&')
    .replace(/\n{3,}/g, '\n\n').trim()
}

function media(raw: unknown) {
  const value = text(raw)
  if (!/^https?:\/\/img\.pocketuni\.net\//i.test(value) || value.includes('\\')) return ''
  try {
    const url = new URL(value)
    url.protocol = 'https:'
    url.pathname = url.pathname.replace(/^\/+/, '/')
    return url.href
  } catch { return '' }
}

function names(list: unknown, years = false) {
  if (!Array.isArray(list)) return ''
  return [...new Set(list.map(item => {
    const name = text(item?.name || item?.title || item)
    if (name === '全部') return ''
    if (/^\d+$/.test(name)) return years && /^20\d\d$/.test(name) ? name + '级' : ''
    return name
  }).filter(Boolean))].join('、')
}

export function pocketTime(raw: string) {
  // PU dates without an offset are always China Standard Time, even on a device abroad.
  const value = raw.trim().replace(' ', 'T')
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?$/i.test(value)) return 0
  return Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/i.test(value) ? value : value + '+08:00') || 0
}

function duration(start: string, end: string) {
  const from = pocketTime(start)
  const minutes = Math.floor((pocketTime(end) - from) / 60_000)
  if (!from || minutes <= 0) return ''
  return (minutes >= 60 ? Math.floor(minutes / 60) + '小时' : '') + (minutes % 60 ? minutes % 60 + '分钟' : '')
}

export function pocketActivity(a: Row) {
  return {
    id: activityId(a.id) ?? activityId(a.activityId) ?? 0,
    name: text(a.name || a.title) || '活动', address: text(a.address),
    startTime: text(a.startTime || a.startTimeText), endTime: text(a.endTime || a.endTimeText),
    statusName: text(a.statusName || a.status), credit: text(a.credit), puAmount: text(a.puAmount),
    joinUserCount: text(a.joinUserCount ?? a.joinCount), allowUserCount: text(a.allowUserCount ?? a.limitCount),
  }
}
export type PocketActivity = ReturnType<typeof pocketActivity>
export const activityRows = (res: unknown) => pocketList(res).map(pocketActivity).filter(a => a.id)

export function pocketNotices(res: unknown) {
  return pocketList(res).map(n => {
    const time = text(n.createdAt || n.createTime || n.ctime)
    const title = text(n.title) || '活动公告'
    return {
      id: text(n.id) || `${title}:${time}:${text(n.content)}`, title, time, content: plainText(n.content || n.desc),
      author: text(n.creater?.realname || n.creater?.name || n.creater) || text(n.realname),
    }
  })
}
export type PocketNotice = ReturnType<typeof pocketNotices>[number]

export function pocketMembers(res: unknown) {
  return pocketList(res).map(m => {
    const name = text(m.realname || m.name) || '同学'
    const meta = [text(m.class), text(m.major || m.college)].filter(Boolean).join(' · ')
    return {
      id: text(m.uid || m.id) || `${name}:${meta}`, name, meta, level: text(m.level), sign: text(m.signName),
    }
  })
}
export type PocketMember = ReturnType<typeof pocketMembers>[number]

export function pocketSignRecord(d: Row = {}) {
  const mark = (prefix: 'signIn' | 'signOut', label: string) => {
    const incoming = prefix === 'signIn'
    const time = text(d[prefix + 'Time'] || (incoming ? d.inTime : d.outTime))
    const flag = incoming ? d.isSignIn : d.isSignOut
    return {
      label, done: flag == null ? !!time : on(flag), time,
      address: text(d[prefix + 'Address']), remark: text(d[prefix + 'Remark']),
    }
  }
  const start = mark('signIn', '签到')
  const end = mark('signOut', '签退')
  const midways = on(d.isMidSign) ? rows(d.midSignList).map(m => ({
    label: text(m.name || m.title || m.remark) || '中途签到', done: true,
    time: text(m.createdAt || m.time), address: text(m.address), remark: '',
  })) : []
  return {
    signInTime: start.time, signOutTime: end.time, statusText: text(d.statusName || d.msg),
    marks: [start, ...midways, end],
    multi: on(d.multiSign) ? `${text(d.multiSignOkCount) || '0'} / ${text(d.multiSignCount) || '0'}` : '',
  }
}
export type PocketRecord = ReturnType<typeof pocketSignRecord>

const actionAliases: Record<string, string> = {
  join: 'join', joinapply: 'join', applyjoin: 'join', signup: 'join',
  cancel: 'cancel', canceljoin: 'cancel', quit: 'cancel',
  cancel_apply: 'cancelApply', cancelapply: 'cancelApply',
  signin: 'signIn', gpssignin: 'signIn', signingps: 'signIn', sign: 'signIn',
  signout: 'signOut', gpssignout: 'signOut', signoutgps: 'signOut',
  evaluate: 'evaluate', comment: 'evaluate', collect: 'collect', cancelcollect: 'cancelCollect',
}
const labels: Record<string, string> = {
  join: '报名活动', cancel: '取消报名', cancelApply: '申请取消报名',
  signIn: '去签到', signOut: '去签退', evaluate: '评价活动',
}
function eventFor(btn: Row) {
  const key = text(btn.event).toLowerCase()
  return Object.hasOwn(actionAliases, key) ? actionAliases[key] : ''
}
function available(btn: Row) {
  return !on(btn.disable) && !on(btn.disabled) && !off(btn.enable) && !off(btn.enabled)
}

// Only an explicit event grants an action. Never turn a status string into a write.
function buttons(d: Row) {
  const raw = d.buttonInfo ?? d.buttonList
  const list = rows(raw && !Array.isArray(raw) ? Object.values(raw) : raw)
  const collector = list.find(b => ['collect', 'cancelCollect'].includes(eventFor(b)))
  const btn = list.find(b => !['collect', 'cancelCollect'].includes(eventFor(b)))
  const state = d.userStatus || {}
  const joined = on(state.hasJoin)
  const fallback = joined ? ({ 1: '已报名 · 审核中', 3: '已报名 · 签到流程中' } as Record<number, string>)[Number(d.joinStatus?.joinStatus)]
    || (on(state.hasSignOut) ? '已报名 · 已签退' : on(state.hasSignIn) ? '已报名 · 已签到' : '已报名') : ''
  const join = !btn && !joined && eventFor(d.joinInfo || {}) === 'join' ? d.joinInfo : null
  const event = btn ? eventFor(btn) : join ? 'join' : ''
  return {
    actionLabel: text(btn?.name) || fallback || text(d.actionLabel) || labels[event] || '暂不可操作',
    actionEvent: event, actionEnabled: !!event && available(btn || join || {}) && !off(d.actionEnabled) && !(event === 'join' && joined),
    collected: collector ? eventFor(collector) === 'cancelCollect' : on(state.hasCollect ?? d.collected),
    collectEnabled: !collector || available(collector),
    joined, signedIn: on(state.hasSignIn), signedOut: on(state.hasSignOut),
  }
}

export function pocketDetail(d: Row, requestedId: number) {
  const b = d?.baseInfo || d
  if (!b || typeof b !== 'object' || (!b.name && !b.title && !b.id && !d.id)) throw new Error('没有找到这场活动，可能已下架或无权查看')
  const a = pocketActivity(b)
  const id = a.id || activityId(d.id) || requestedId
  if (id !== requestedId) throw new Error('活动编号不一致，请重新打开链接')
  const description = plainText(b.description)
  const content = plainText(b.content)
  const logo = media(b.logo || b.cover)
  const images = Array.from((text(b.description) + text(b.content)).matchAll(/<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi), m => media(m[1]))
  const place = text(b.signInAddress || b.signPlace)
  const schedule = [names(b.allowCollege), names(b.allowYear, true), names(b.allowTribe)].filter(Boolean)
  return {
    ...a, id, ...buttons(d), content: description.length >= content.length ? description : content,
    images: [...new Set([logo, ...images].filter(Boolean))],
    ruleName: text(d.joinStatus?.ruleName), needAudit: Number(b.joinType) === 2,
    joinStartTime: text(b.joinStartTime), joinEndTime: text(b.joinEndTime), joinScope: schedule.join(' · '),
    duration: duration(a.startTime, a.endTime), levelName: text(b.levelName), categoryName: text(b.categoryName),
    creatorName: text(b.creatorName || b.sponsor || b.szDetail?.sponsor),
    contact: [text(b.contact), /\d/.test(text(b.contactPhone)) ? text(b.contactPhone) : ''].filter(Boolean).join(' · '),
    signInAddress: place, signRadius: place && Number(b.signRadius) > 0 ? Number(b.signRadius) : 0,
    signOutAddress: text(b.signOutAddress), signStartTime: text(b.signStartTime), signOutStartTime: text(b.signOutStartTime),
    signInUserCount: text(b.signInUserCount), signOutUserCount: text(b.signOutUserCount),
    signTypeName: Number(b.signType) === 1 ? '扫码签到' : Number(b.signType) === 2 ? '定位签到' : text(b.signTypeName),
    signOutRule: on(b.needSignOut) ? '需要签退' : off(b.needSignOut) ? '无需签退' : '',
    newsTitle: text(d.newsInfo?.title), newsContent: plainText(d.newsInfo?.content),
    averageStar: Number(d.evaluateInfo?.averageStar) > 0 ? text(d.evaluateInfo.averageStar) : '',
  }
}
export type PocketDetail = ReturnType<typeof pocketDetail>

export function activityAction(d: PocketDetail, now: number) {
  const disabled = (label: string) => ({ event: '', label, enabled: false })
  if (d.actionEvent === 'join') {
    const start = pocketTime(d.joinStartTime)
    const end = pocketTime(d.joinEndTime)
    if (now < start) return disabled('报名未开始')
    if (end && now >= end) return disabled('报名已结束')
    if (+d.allowUserCount > 0 && +d.joinUserCount >= +d.allowUserCount) return disabled('名额已满')
  }
  return { event: d.actionEvent, label: d.actionLabel, enabled: d.actionEnabled }
}

export function activityClock(d: PocketDetail, now: number) {
  const times = [
    ...(!d.joined ? [['距报名开始', d.joinStartTime], ['距报名截止', d.joinEndTime]] : []),
    ['距活动开始', d.startTime], ['距活动结束', d.endTime],
  ]
  for (const [label, time] of times) {
    const remaining = Math.ceil((pocketTime(time) - now) / 1000)
    if (remaining <= 0) continue
    const days = Math.floor(remaining / 86400)
    const clock = [Math.floor(remaining / 3600) % 24, Math.floor(remaining / 60) % 60, remaining % 60]
      .map(value => String(value).padStart(2, '0')).join(':')
    return { label, value: (days ? days + '天 ' : '') + clock }
  }
  return null
}
