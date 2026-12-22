// Pickup identity choices, official page allowlists, and the Cainiao loading card.
// No cookies, storage, or identity-code values are read or saved here.

export const IDENTITY_ENTRIES: string[] = ['sf', 'taobao', 'cainiao', 'pdd']

export const CAINIAO_PHASE_PROBE: string =
  "(function(){var h=document.documentElement;" +
  "if(h.getAttribute('data-nishi-official')==='1')return 'official';" +
  "if(h.getAttribute('data-nishi-card')==='ready')return 'ready';" +
  "return 'loading';})()"

export const IDENTITY_PAGE_TIMEOUT_MS: number = 35000
export const IDENTITY_CARD_TIMEOUT_MS: number = 35000

export class IdentityChoice {
  enabled: string[] = ['sf', 'taobao', 'cainiao', 'pdd']
  defaultEntry: string = ''
}

// A signed-in page can keep a visited card alive without sharing codes between
// Taobao and Cainiao. The credential timestamp changes on every account switch.
export class IdentityVisit {
  entry: string
  owner: number

  constructor(entry: string, owner: number) {
    this.entry = entry
    this.owner = owner
  }
}

export function identityVisits(previous: IdentityVisit[], enabled: string[], selected: string,
  owners: Record<string, number>): IdentityVisit[] {
  const next: IdentityVisit[] = []
  for (const entry of enabled) {
    const owner: number = owners[accountFor(entry)] ?? 0
    const retained: boolean = owner > 0 && previous.some((visit: IdentityVisit) =>
      visit.entry === entry && visit.owner === owner)
    if (entry === selected || retained) next.push(new IdentityVisit(entry, owner))
  }
  return next
}

// Measure the scroll viewport below the segmented control, excluding the
// app dock. Allow normal scrolling for short windows and scaled text.
export function identityPanelHeight(viewport: number, rows: number, scale: number): number {
  const heading: number = 48
  const picker: number = rows > 0 ? rows * (28 + 32 * Math.max(1, scale)) + (rows - 1) * 8 + 16 : 0
  const actions: number = 12 + 46 + 12 + 18 + 24
  return Math.max(236, Math.min(286, Math.floor(viewport - heading - picker - actions)))
}

export class PickupDestination {
  id: string = ''
  group: string = ''
  title: string = ''
  appName: string = ''
  appUrl: string = ''
  webUrl: string = ''
}

export class PickupLaunch {
  kind: string = ''
  url: string = ''
  notice: string = ''
}

export class IdentityLoadState {
  entry: string = 'sf'
  stage: string = ''
  error: string = ''
  cardPhase: string = 'loading'
  deadline: number = 0
  timeoutMs: number = IDENTITY_PAGE_TIMEOUT_MS

  showsPlaceholder(): boolean {
    return this.error === '' && this.stage !== ''
  }

  start(now: number): void {
    this.error = ''
    this.cardPhase = 'loading'
    this.setStage('page', now)
  }

  finishPage(url: string, now: number): void {
    if (this.stage !== 'page' || this.error !== '') return
    if (this.entry === 'cainiao' && isCainiaoIdentityPage(url)) {
      this.setStage('card', now)
      return
    }
    this.cardPhase = 'official'
    this.stage = ''
    this.deadline = 0
  }

  sample(phase: string, now: number): void {
    if (this.entry !== 'cainiao' || this.error !== '' || this.stage === 'page') return
    const next: string = phase === 'ready' || phase === 'official' ? phase : 'loading'
    if (next === this.cardPhase) return
    this.cardPhase = next
    if (next === 'loading') this.setStage('card', now)
    else {
      this.stage = ''
      this.deadline = 0
    }
  }

  fail(message: string): void {
    this.stage = ''
    this.deadline = 0
    this.cardPhase = 'loading'
    this.error = message
  }

  tick(now: number): boolean {
    if (this.stage === '' || this.deadline <= 0 || now < this.deadline) return false
    this.fail(this.stage === 'page' ? '页面加载超时，请稍后重试' : '获取菜鸟驿站身份码超时，请稍后重试')
    return true
  }

  private setStage(stage: string, now: number): void {
    this.stage = stage
    this.deadline = now + this.timeoutMs
  }
}

export function identityLabel(entry: string): string {
  if (entry === 'taobao') return '淘宝'
  if (entry === 'cainiao') return '菜鸟'
  if (entry === 'pdd') return '拼多多'
  return '顺丰'
}

export function identityTitle(entry: string): string {
  if (entry === 'cainiao') return '菜鸟出库码'
  return identityLabel(entry) + '身份码'
}

export function identityLoadingMessage(entry: string): string {
  if (entry === 'cainiao') return '正在获取菜鸟驿站身份码'
  return '正在获取' + identityTitle(entry)
}

export function identityIdleSubtitle(entry: string): string {
  if (entry === 'cainiao') return '可用网页'
  return '未登录'
}

export function accountFor(entry: string): string {
  return entry === 'cainiao' ? 'taobao' : entry
}

// The SF campus site may require the user to continue in the official app.
export function pickupPortalUrl(entry: string, login: boolean): string {
  if (entry === 'sf') return 'https://mcs-mimp-web.sf-express.com/origin/a/mimp-member-right/campusZoneId'
  if (login && entry === 'taobao') return 'https://login.m.taobao.com/login.htm'
  if (login && entry === 'pdd') return 'https://mobile.yangkeduo.com/login.html'
  return identityOfficialPage(entry)
}

export function platformColumns(count: number, width: number, scale: number): number {
  return width >= (45 * scale + 14) * count + 8 * (count - 1) ? count : Math.min(2, count)
}

export function enabledRows(ids: string[], width: number, scale: number): string[][] {
  const columns: number = Math.max(1, platformColumns(ids.length, width, scale))
  const rows: string[][] = []
  for (let i: number = 0; i < ids.length; i += columns) rows.push(ids.slice(i, i + columns))
  return rows
}

export function identityOfficialPage(entry: string): string {
  if (entry === 'cainiao') return 'https://page.cainiao.com/cn-app-web/identity-code/index.html#/'
  if (entry === 'taobao') return 'https://pages-fast.m.taobao.com/wow/z/uniapp/1100410/last-mile-fe/m-end-identity-code/home'
  if (entry === 'pdd') return 'https://m.pinduoduo.net/mdkd/package?tab=ID_CODE'
  return ''
}

export function identityAppDestination(entry: string): string {
  if (entry === 'cainiao') return 'cainiao-code'
  if (entry === 'taobao') return 'taobao-code'
  if (entry === 'pdd') return 'pdd-code'
  return ''
}

export function identitySessionName(entry: string): string {
  if (entry === 'sf') return '顺丰'
  if (entry === 'cainiao' || entry === 'taobao') return '淘宝和菜鸟'
  if (entry === 'pdd') return '拼多多'
  return ''
}

export function identitySessionOrigins(entry: string): string[] {
  if (entry === 'sf') return ['https://mcs-mimp-web.sf-express.com']
  if (entry === 'cainiao' || entry === 'taobao') {
    return [
      'https://page.cainiao.com',
      'https://login.m.taobao.com',
      'https://login.taobao.com',
      'https://www.taobao.com',
      'https://m.taobao.com',
      'https://pages-fast.m.taobao.com',
      'https://www.cainiao.com'
    ]
  }
  if (entry === 'pdd') {
    return [
      'https://m.pinduoduo.net',
      'https://mobile.yangkeduo.com',
      'https://www.pinduoduo.com',
      'https://mobile.pinduoduo.com'
    ]
  }
  return []
}

// Only the presence of a platform-specific session is used for navigation.
// Anonymous analytics and servlet session markers do not imply a signed-in user.
export function hasAccountMarker(entry: string, names: string[]): boolean {
  if (entry === 'sf') return names.indexOf('_login_user_id_') >= 0
  if (entry === 'pdd') return names.indexOf('PDDAccessToken') >= 0
  if (accountFor(entry) === 'taobao') return names.indexOf('cookie2') >= 0 && names.indexOf('unb') >= 0
  return false
}

export function tileStatus(entry: string, signed: string[], demo: boolean, picker: boolean = false): string {
  if (demo) return '演示'
  if (signed.indexOf(accountFor(entry)) >= 0) {
    return entry === 'cainiao' && !picker ? '查出库码' : '已登录'
  }
  if (entry === 'cainiao' && picker) return '可用网页或淘宝登录'
  return identityIdleSubtitle(entry)
}

export function normalizeChoice(enabled: string[], defaultEntry: string): IdentityChoice {
  const next: IdentityChoice = new IdentityChoice()
  const kept: string[] = []
  for (const id of IDENTITY_ENTRIES) {
    if (enabled.indexOf(id) >= 0 && kept.indexOf(id) < 0) kept.push(id)
  }
  next.enabled = kept.length === 0 ? IDENTITY_ENTRIES.slice() : kept
  next.defaultEntry = next.enabled.indexOf(defaultEntry) >= 0 ? defaultEntry : ''
  return next
}

export function orderedEnabled(choice: IdentityChoice): string[] {
  const safe: IdentityChoice = normalizeChoice(choice.enabled, choice.defaultEntry)
  const ordered: string[] = []
  for (const id of IDENTITY_ENTRIES) {
    if (safe.enabled.indexOf(id) >= 0) ordered.push(id)
  }
  return ordered
}

export function initialIdentityEntry(choice: IdentityChoice, signed: string[] = []): string {
  const safe: IdentityChoice = normalizeChoice(choice.enabled, choice.defaultEntry)
  if (safe.defaultEntry !== '') return safe.defaultEntry
  const ordered: string[] = orderedEnabled(safe)
  for (const entry of ordered) {
    if (signed.indexOf(accountFor(entry)) >= 0) return entry
  }
  return ordered.length > 0 ? ordered[0] : 'sf'
}

export function setEntryEnabled(choice: IdentityChoice, entry: string, enabled: boolean): IdentityChoice {
  const current: IdentityChoice = normalizeChoice(choice.enabled, choice.defaultEntry)
  if (IDENTITY_ENTRIES.indexOf(entry) < 0) return current
  if (!enabled && current.enabled.length <= 1) return current
  const nextEnabled: string[] = []
  for (const id of current.enabled) {
    if (enabled || id !== entry) nextEnabled.push(id)
  }
  if (enabled && nextEnabled.indexOf(entry) < 0) nextEnabled.push(entry)
  let nextDefault: string = current.defaultEntry
  if (nextDefault !== '' && nextEnabled.indexOf(nextDefault) < 0) {
    nextDefault = orderedEnabled(normalizeChoice(nextEnabled, ''))[0]
  }
  return normalizeChoice(nextEnabled, nextDefault)
}

export function selectIdentityEntry(choice: IdentityChoice, entry: string): IdentityChoice {
  const current: IdentityChoice = normalizeChoice(choice.enabled, choice.defaultEntry)
  const ordered: string[] = orderedEnabled(current)
  const target: string = current.enabled.indexOf(entry) >= 0 ? entry : (ordered.length > 0 ? ordered[0] : 'sf')
  return normalizeChoice(current.enabled, target)
}

export function encodeIdentityChoice(choice: IdentityChoice): string {
  const safe: IdentityChoice = normalizeChoice(choice.enabled, choice.defaultEntry)
  return orderedEnabled(safe).join(',') + '|' + safe.defaultEntry
}

export function decodeIdentityChoice(raw: string): IdentityChoice {
  if (raw === '') return normalizeChoice([], '')
  const parts: string[] = raw.split('|')
  const enabled: string[] = parts[0] === '' ? [] : parts[0].split(',')
  const fallback: string = parts.length > 1 ? parts[1] : ''
  return normalizeChoice(enabled, fallback)
}

export function parseCainiaoCardPhase(raw: string): string {
  let value: string = raw.trim()
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
    value = value.substring(1, value.length - 1)
  }
  if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
    value = value.substring(1, value.length - 1)
  }
  if (value === 'ready' || value === 'official') return value
  return 'loading'
}

export function cainiaoBootstrap(script: string, dark: boolean, inline: boolean = false): string {
  const options = (dark ? 'true' : 'false') + (inline ? ',true' : '')
  return script + '\nwindow.__nishiCainiaoCard && window.__nishiCainiaoCard(' + options + ');'
}

function hostOf(raw: string): string {
  if (raw.indexOf('\\') >= 0) return ''
  for (let i: number = 0; i < raw.length; i++) {
    const code: number = raw.charCodeAt(i)
    if (code < 32 || code === 127) return ''
  }
  const matched = raw.match(/^https:\/\/([^\/?#:@]+)(?::443)?(?:[\/?#]|$)/i)
  if (matched === null || matched[1] === undefined) return ''
  const host: string = matched[1].toLowerCase()
  if (host.indexOf('.') < 0 || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return ''
  return host
}

function hostMatches(host: string, suffixes: string[]): boolean {
  for (const suffix of suffixes) {
    if (host === suffix || host.endsWith('.' + suffix)) return true
  }
  return false
}

export function allowsIdentityNavigation(raw: string, entry: string): boolean {
  const host: string = hostOf(raw)
  if (host === '') return false
  if (entry === 'sf') return hostMatches(host, ['sf-express.com'])
  if (entry === 'cainiao' || entry === 'taobao') {
    return hostMatches(host, ['taobao.com', 'tmall.com', 'cainiao.com', 'alibaba.com', 'alipay.com'])
  }
  if (entry === 'pdd') {
    return hostMatches(host, ['pinduoduo.com', 'pinduoduo.net', 'yangkeduo.com'])
  }
  return false
}

export function isCainiaoIdentityPage(raw: string): boolean {
  if (hostOf(raw) !== 'page.cainiao.com') return false
  const path: string = raw.split('#')[0].split('?')[0]
  return path === 'https://page.cainiao.com/cn-app-web/identity-code/index.html'
}

function destination(id: string, group: string, title: string, appName: string, appUrl: string, webUrl: string): PickupDestination {
  const item: PickupDestination = new PickupDestination()
  item.id = id
  item.group = group
  item.title = title
  item.appName = appName
  item.appUrl = appUrl
  item.webUrl = webUrl
  return item
}

export function pickupDestinations(): PickupDestination[] {
  return [
    destination('pdd-code', '取件码', '拼多多取件码', '拼多多',
      'pinduoduo://com.xunmeng.pinduoduo/mdkd/package?tab=ID_CODE&entry_source=11', ''),
    destination('cainiao-code', '取件码', '菜鸟取件码', '菜鸟',
      'cainiao://desktop/station_code', ''),
    destination('taobao-code', '取件码', '淘宝取件码', '淘宝',
      'taobao://m.taobao.com/tbopen/index.html?h5Url=https%3A%2F%2Fpages-fast.m.taobao.com%2Fwow%2Fz%2Funiapp%2F1100410%2Flast-mile-fe%2Fm-end-identity-code%2Fhome',
      'https://pages-fast.m.taobao.com/wow/z/uniapp/1100410/last-mile-fe/m-end-identity-code/home'),
    destination('pdd-list', '快递列表', '拼多多', '拼多多',
      'pinduoduo://com.xunmeng.pinduoduo/mdkd/package', ''),
    destination('taobao-list', '快递列表', '淘宝', '淘宝',
      'taobao://m.taobao.com/tbopen/index.html?h5Url=https%3A%2F%2Fpages-fast.m.taobao.com%2Fwow%2Fz%2Funiapp%2F1100333%2Flast-mile-fe%2Fm-end-school-tab%2Fhome',
      'https://pages-fast.m.taobao.com/wow/z/uniapp/1100333/last-mile-fe/m-end-school-tab/home')
  ]
}

export function pickupDestinationsInGroup(group: string): PickupDestination[] {
  const items: PickupDestination[] = []
  for (const item of pickupDestinations()) {
    if (item.group === group) items.push(item)
  }
  return items
}

export function destinationById(id: string): PickupDestination | undefined {
  for (const item of pickupDestinations()) {
    if (item.id === id) return item
  }
  return undefined
}

export function choosePickupLaunch(item: PickupDestination, appAvailable: boolean): PickupLaunch {
  const launch: PickupLaunch = new PickupLaunch()
  if (appAvailable) {
    launch.kind = 'app'
    launch.url = item.appUrl
    return launch
  }
  if (item.webUrl !== '') {
    launch.kind = 'web'
    launch.url = item.webUrl
    launch.notice = '已通过浏览器打开淘宝页面。'
    return launch
  }
  launch.kind = 'unavailable'
  launch.notice = '请先安装' + item.appName + '，再打开' + item.title + '。'
  return launch
}

export function failedPickupLaunch(title: string): PickupLaunch {
  const launch: PickupLaunch = new PickupLaunch()
  launch.kind = 'failed'
  launch.notice = '未能打开「' + title + '」，请稍后重试。'
  return launch
}
