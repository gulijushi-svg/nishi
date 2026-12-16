import { common } from '@kit.AbilityKit'
import { scanBarcode, scanCore } from '@kit.ScanKit'
import {
  IOSIconBadge, IOSInlineNavigationBar, IOSSectionHeader, IOSSettingRow, IOSStatusPill
} from '../../ui/ios/IOSVisuals'
import {
  POCKET_CREDIT, POCKET_MINE, POCKET_SERVICES,
  PocketAccountSnapshot, PocketActivity, PocketActivityDetail, PocketCalendarDate, PocketClient,
  PocketCreditAttachment, PocketCreditAuditStep, PocketCreditCategory, PocketCreditDetailField,
  PocketCreditFormEntry, PocketCreditModuleTab, PocketCreditOverview, PocketCreditRecord,
  PocketCreditRecordDetail, PocketEntry, PocketError, PocketScan, PocketScanSelectionResult,
  PocketStats, PocketTribe,
  filterPocketCreditCategories, mergePocketActivities, mergePocketCreditRecords, mergePocketEntries,
  pocketActivitiesOnDay, pocketCountdownText, pocketCreditLabel, pocketCreditTabs,
  pocketIsTrustedWebUrl, pocketMarkedDays, pocketMonthGrid, pocketMore, pocketNonZero,
  pocketScan, pocketServiceUrl, pocketShanghaiToday, pocketSharedActivity, pocketShiftMonth,
  pocketShortTime, pocketStatusTone, pocketTimeRange, reconcilePocketScanSelection
} from './PocketProtocol'
import { newPocketClient } from './PocketNative'
import {
  PocketActionButton, PocketActivityCard, PocketCreditRecordCard, PocketStatTile, PocketTodoTile,
  pocketToneInk, pocketToneSoft
} from './PocketCards'

class PocketInfoRow {
  label: string = ''
  value: string = ''
  constructor(label: string, value: string) { this.label = label; this.value = value }
}

@Component
export struct PocketBoard {
  client: PocketClient = newPocketClient()
  @Prop account: PocketAccountSnapshot = new PocketAccountSnapshot()
  onClose: () => void = () => {}
  onLogout: (reason: string) => void = () => {}
  @StorageProp('nishiPocketBack') @Watch('goBack') backSignal: number = 0
  @State private tab: number = 0
  @State private section: string = ''
  @State private subpage: string = ''
  @State private linkOpen: boolean = false
  @State private linkInput: string = ''
  @State private linkError: string = ''
  @State private detail: PocketActivityDetail = new PocketActivityDetail()
  @State private tribe: PocketTribe = new PocketTribe()
  @State private stats: PocketStats = new PocketStats()
  @State private activities: PocketActivity[] = []
  @State private entries: PocketEntry[] = []
  @State private info: PocketEntry[] = []
  @State private busy: boolean = false
  @State private refreshing: boolean = false
  @State private message: string = ''
  @State private failed: boolean = false
  @State private more: boolean = false
  @State private query: string = ''
  @State private keyword: string = ''
  @State private creditMode: string = 'home'
  @State private creditOverview: PocketCreditOverview = new PocketCreditOverview()
  @State private creditPuType: number = 0
  @State private creditCategories: PocketCreditCategory[] = []
  @State private creditQuery: string = ''
  @State private creditExpandedKeys: string[] = []
  @State private creditIndex: number = 0
  @State private creditRecords: PocketCreditRecord[] = []
  @State private creditMore: boolean = false
  @State private creditDetail: PocketCreditRecordDetail = new PocketCreditRecordDetail()
  @State private pendingDeleteCreditId: number = 0
  @State private pendingDeleteCreditName: string = ''
  @State private input: string = ''
  @State private event: string = ''
  @State private rating: number = 5
  @State private scan: PocketScan = new PocketScan()
  @State private selectedId: number = 0
  @State private signOut: boolean = false
  @State private scanConfirmId: number = 0
  @State private scanConfirmName: string = ''
  @State private scanConfirmMeta: string = ''
  @State private scanConfirmOut: boolean = false
  @State private calendarYear: number = 2026
  @State private calendarMonth: number = 1
  @State private day: number = 0
  @State private mineOnly: boolean = false
  @State private expandedMessageKey: string = ''
  @State private nowMillis: number = Date.now()
  @State private infoMore: boolean = false
  private lastSign: string = ''
  private page: number = 0
  private infoPage: number = 0
  private creditPage: number = 0
  private epoch: number = 0
  private alive: boolean = false
  private changed: boolean = false
  private scanSelectedExplicit: boolean = false
  private statsLoaded: boolean = false
  private hasRootSnapshot: boolean = false
  private savedHomeActivities: PocketActivity[] = []
  private savedHomeQuery: string = ''
  private savedHomeKeyword: string = ''
  private savedHomePage: number = 0
  private savedHomeMore: boolean = false
  private savedHomeLoaded: boolean = false
  private countdownTimer: number = -1

  aboutToAppear(): void {
    this.alive = true
    const today: PocketCalendarDate = pocketShanghaiToday(Date.now())
    this.calendarYear = today.year
    this.calendarMonth = today.month
    this.day = today.day
    this.load()
  }

  aboutToDisappear(): void {
    this.alive = false
    this.epoch++
    this.stopCountdown()
    AppStorage.setOrCreate<boolean>('nishiPocketNested', false)
  }

  private startCountdown(): void {
    this.stopCountdown()
    if (!this.alive || this.detail.id <= 0 || this.detail.endAtMillis <= 0) return
    this.nowMillis = Date.now()
    this.countdownTimer = setInterval(() => {
      if (!this.alive || this.detail.id <= 0) { this.stopCountdown(); return }
      this.nowMillis = Date.now()
    }, 1000)
  }

  private stopCountdown(): void {
    if (this.countdownTimer >= 0) clearInterval(this.countdownTimer)
    this.countdownTimer = -1
  }

  private atRoot(): boolean {
    return !this.section && !this.detail.id && !this.tribe.id && !this.event && !this.linkOpen && !this.subpage && !this.creditDetail.id
  }

  private title(): string {
    if (this.event) return this.eventTitle()
    if (this.linkOpen) return '通过链接打开活动'
    if (this.subpage) return this.subpage
    if (this.creditDetail.id > 0) return '申请详情'
    if (this.section === '学分认定' && this.creditMode === 'history') return '历史申请记录'
    if (this.tribe.id) return '部落详情'
    if (this.detail.id) return '活动详情'
    return this.section || 'PU 口袋'
  }

  private canShowTopRefresh(): boolean {
    if (this.atRoot() || this.event || this.linkOpen) return false
    return this.detail.id > 0 || this.section === '扫码签到' || this.section === '学分认定'
  }

  private publish(): void {
    AppStorage.setOrCreate<boolean>('nishiPocketNested', !this.atRoot())
  }

  private saveRootSnapshot(): void {
    this.savedHomeActivities = this.activities.slice()
    this.savedHomeQuery = this.query
    this.savedHomeKeyword = this.keyword
    this.savedHomePage = this.page
    this.savedHomeMore = this.more
    this.savedHomeLoaded = this.page > 0
    this.hasRootSnapshot = true
  }

  private restoreRootSnapshot(): void {
    if (!this.hasRootSnapshot) return
    this.activities = this.savedHomeActivities.slice()
    this.query = this.savedHomeQuery
    this.keyword = this.savedHomeKeyword
    this.page = this.savedHomePage
    this.more = this.savedHomeMore
  }

  private clearConfirmState(): void {
    this.event = ''
    this.input = ''
    this.rating = 5
    this.scanConfirmId = 0
    this.scanConfirmName = ''
    this.scanConfirmMeta = ''
    this.scanConfirmOut = false
    this.pendingDeleteCreditId = 0
    this.pendingDeleteCreditName = ''
  }

  private openLinkPrompt(): void {
    if (this.busy) return
    this.linkOpen = true
    this.linkInput = ''
    this.linkError = ''
    this.publish()
  }

  private switchTab(next: number): void {
    if (next === this.tab || this.section) return
    this.epoch++
    this.busy = false
    this.refreshing = false
    this.message = ''
    this.failed = false
    if (this.tab === 0) this.saveRootSnapshot()
    this.tab = next
    if (next === 0) {
      if (this.hasRootSnapshot) this.restoreRootSnapshot()
      if (!this.savedHomeLoaded) this.load()
    } else if (!this.statsLoaded || this.changed) {
      this.changed = false
      this.load()
    }
    this.publish()
  }

  private goBack(): void {
    if (this.busy && this.event) return
    this.epoch++
    this.busy = false
    this.refreshing = false
    this.message = ''
    this.failed = false
    if (this.event) {
      this.clearConfirmState()
    } else if (this.linkOpen) {
      this.linkOpen = false
      this.linkError = ''
    } else if (this.subpage) {
      this.subpage = ''
      this.info = []
      this.infoMore = false
    } else if (this.creditDetail.id > 0) {
      this.creditDetail = new PocketCreditRecordDetail()
    } else if (this.section === '学分认定' && this.creditMode === 'history') {
      this.creditMode = 'home'
      if (this.creditCategories.length === 0) this.load()
    } else if (this.detail.id || this.tribe.id) {
      this.stopCountdown()
      this.detail = new PocketActivityDetail()
      this.tribe = new PocketTribe()
      if (this.changed) {
        this.changed = false
        this.load()
      }
    } else if (this.section) {
      this.section = ''
      this.entries = []
      this.expandedMessageKey = ''
      this.creditMode = 'home'
      this.creditDetail = new PocketCreditRecordDetail()
      if (this.tab === 0) {
        if (this.hasRootSnapshot) {
          this.restoreRootSnapshot()
          if (this.changed) {
            this.changed = false
            this.load()
          }
        } else {
          this.load()
        }
      } else if (this.changed || !this.statsLoaded) {
        this.changed = false
        this.load()
      }
    } else {
      this.onClose()
    }
    this.publish()
  }

  private begin(): number {
    this.busy = true
    this.message = ''
    this.failed = false
    return ++this.epoch
  }

  private finish(token: number): void {
    if (this.epoch !== token || !this.alive) return
    this.busy = false
    this.refreshing = false
  }

  private failure(error: Error, token: number): void {
    if (token !== this.epoch || !this.alive) return
    if (error instanceof PocketError && error.isAuth) {
      this.onLogout('登录已过期，请重新输入密码')
      return
    }
    this.failed = true
    this.message = error instanceof PocketError ? error.message : '暂时无法完成，请稍后再试'
  }

  private open(target: string): void {
    if (target === '粘贴链接') {
      this.openLinkPrompt()
      return
    }
    if (target === '活动案例' || target === '青年资讯' || target === '问卷调查') {
      this.openOfficial(target)
      return
    }
    if (!this.section && this.tab === 0 && target !== '') this.saveRootSnapshot()
    const nextSection: string = target === '我的活动' ? POCKET_MINE[0] : target === '消息通知' ? '消息' : target
    this.section = nextSection
    this.linkOpen = false
    this.linkError = ''
    this.entries = []
    this.activities = []
    this.query = ''
    this.keyword = ''
    this.expandedMessageKey = ''
    this.clearConfirmState()
    if (nextSection === '活动日历') {
      const now: number = Date.now()
      this.nowMillis = now
      const today: PocketCalendarDate = pocketShanghaiToday(now)
      this.calendarYear = today.year
      this.calendarMonth = today.month
      this.day = today.day
      this.mineOnly = false
    } else {
      this.day = 0
    }
    if (nextSection === '扫码签到') {
      this.scan = new PocketScan()
      this.selectedId = 0
      this.scanSelectedExplicit = false
      this.signOut = false
    }
    if (nextSection === '学分认定') {
      this.creditMode = 'home'
      this.creditPuType = 0
      this.creditQuery = ''
      this.creditExpandedKeys = []
      this.creditIndex = 0
      this.creditRecords = []
      this.creditMore = false
      this.creditDetail = new PocketCreditRecordDetail()
      this.creditPage = 0
    }
    this.page = 0
    this.more = false
    this.publish()
    this.load()
  }

  private async openOfficial(target: string): Promise<void> {
    const context = this.getUIContext().getHostContext() as common.UIAbilityContext | undefined
    const url: string = pocketServiceUrl(target)
    if (!context || !url) return
    try { await context.openLink(url, { appLinkingOnly: false }) } catch {
      if (this.alive) { this.failed = true; this.message = '无法打开 PU 口袋网页，请稍后再试' }
    }
  }

  private async openExternalUrl(url: string): Promise<void> {
    if (!url || (!url.startsWith('https://') && !url.startsWith('http://'))) return
    const context = this.getUIContext().getHostContext() as common.UIAbilityContext | undefined
    if (!context) return
    try { await context.openLink(url, { appLinkingOnly: false }) } catch {
      if (this.alive) { this.failed = true; this.message = '无法打开网页链接，请稍后再试' }
    }
  }

  private search(): void {
    if (this.busy) return
    this.keyword = this.query.trim()
    this.entries = []
    this.activities = []
    this.page = 0
    this.more = false
    this.load()
  }

  private handleQueryInput(value: string): void {
    const hadKeyword: boolean = this.keyword.length > 0
    this.query = value
    if (hadKeyword && value.trim().length === 0 && !this.busy) {
      this.keyword = ''
      this.entries = []
      this.activities = []
      this.page = 0
      this.more = false
      this.load()
    }
  }

  private selectedScanActivity(): PocketActivity | undefined {
    if (this.selectedId <= 0) return undefined
    return this.activities.find((item: PocketActivity) => item.id === this.selectedId)
  }

  private selectScanActivity(id: number): void {
    this.selectedId = id
    this.scanSelectedExplicit = true
    this.message = ''
    this.failed = false
  }

  private async load(append: boolean = false): Promise<void> {
    const token: number = this.begin()
    const section: string = this.section
    const page: number = append ? this.page + 1 : 1
    try {
      if (!section && this.tab === 1) {
        const stats = await this.client.stats()
        if (this.epoch === token) {
          this.stats = stats
          this.statsLoaded = true
        }
      } else if (section === '活动日历') {
        const activities = await this.client.monthActivities(this.calendarYear, this.calendarMonth, this.mineOnly)
        if (this.epoch === token) this.activities = mergePocketActivities([], activities)
      } else if (section === '学分认定') {
        if (this.creditMode === 'history') {
          const nextPage: number = append ? this.creditPage + 1 : 1
          const batch = await this.client.creditRecords(this.creditIndex + 1, nextPage)
          if (this.epoch !== token) return
          const before: number = append ? this.creditRecords.length : 0
          this.creditRecords = mergePocketCreditRecords(append ? this.creditRecords : [], batch.items)
          this.creditPage = Math.max(batch.page, nextPage)
          this.creditMore = batch.total > 0 ? this.creditPage < batch.total :
            this.creditRecords.length > before && pocketMore(batch, this.creditRecords.length, 10)
        } else {
          let overview: PocketCreditOverview = this.creditOverview
          if (this.refreshing || (!overview.realname && !overview.username)) {
            try {
              overview = await this.client.creditOverview()
            } catch (e) {
              if (e instanceof PocketError && e.isAuth) throw e
            }
          }
          const tabs: PocketCreditModuleTab[] = pocketCreditTabs(overview)
          const validType: number = tabs.some((t: PocketCreditModuleTab) => t.code === this.creditPuType) ? this.creditPuType : 0
          const categories = await this.client.creditCategories(validType)
          if (this.epoch !== token) return
          this.creditOverview = overview
          this.creditPuType = validType
          this.creditCategories = categories
        }
      } else if (section === '消息' || section === '二课部落') {
        const entries = await this.client.entries(section, page, 0, this.keyword)
        if (this.epoch !== token) return
        const before = append ? this.entries.length : 0
        this.entries = mergePocketEntries(append ? this.entries : [], entries.items)
        this.more = section === '消息' ? entries.total > page :
          this.entries.length > before && pocketMore(entries, this.entries.length, 20)
      } else {
        const items = await this.client.activityList(section || '校园活动', page, this.keyword)
        if (this.epoch !== token) return
        const before = append ? this.activities.length : 0
        this.activities = mergePocketActivities(append ? this.activities : [], items.items)
        this.more = section !== '扫码签到' && this.activities.length > before && pocketMore(items, this.activities.length)
        if (!section && this.tab === 0) this.saveRootSnapshot()
        if (section === '扫码签到') {
          const reconciled: PocketScanSelectionResult = reconcilePocketScanSelection(
            this.selectedId, this.activities, this.scanSelectedExplicit
          )
          this.selectedId = reconciled.selectedId
          if (reconciled.invalidated) {
            if (this.event === 'scan') this.clearConfirmState()
            this.failed = true
            this.message = '原选中的代签活动已不在可代签列表中，请重新选择活动'
          }
        }
      }
      if (this.epoch === token) this.page = page
    } catch (error) {
      this.failure(error as Error, token)
    } finally {
      this.finish(token)
    }
  }

  private async showDetail(id: number, isTribe: boolean = false, fromLink: boolean = false): Promise<void> {
    if (this.busy) return
    const token = this.begin()
    try {
      if (isTribe) {
        const tribe = await this.client.tribe(id)
        if (token !== this.epoch) return
        this.tribe = tribe
      } else {
        const detail = await this.client.activity(id)
        if (token !== this.epoch) return
        if (fromLink) {
          this.linkOpen = false
          this.linkError = ''
        }
        this.detail = detail
        this.startCountdown()
      }
      this.publish()
    } catch (error) {
      if (fromLink && token === this.epoch && this.alive) {
        if (error instanceof PocketError && error.isAuth) {
          this.onLogout('登录已过期，请重新输入密码')
        } else {
          this.linkError = error instanceof PocketError ? error.message : '活动没有打开，请稍后重试'
        }
      } else {
        this.failure(error as Error, token)
      }
    } finally { this.finish(token) }
  }

  private async openCreditDetail(recordId: number, formId: number): Promise<void> {
    if (this.busy) return
    const token: number = this.begin()
    try {
      const detail = await this.client.creditRecordDetail(recordId, formId)
      if (token !== this.epoch) return
      this.creditDetail = detail
      this.publish()
    } catch (error) {
      this.failure(error as Error, token)
    } finally { this.finish(token) }
  }

  private openCreditHistory(): void {
    if (this.busy) return
    this.creditMode = 'history'
    this.creditRecords = []
    this.creditPage = 0
    this.creditMore = false
    this.creditDetail = new PocketCreditRecordDetail()
    this.publish()
    this.load()
  }

  private toggleCreditExpand(key: string): void {
    if (this.creditExpandedKeys.includes(key)) {
      this.creditExpandedKeys = this.creditExpandedKeys.filter((item: string) => item !== key)
    } else {
      this.creditExpandedKeys = this.creditExpandedKeys.concat([key])
    }
  }

  private async showInfo(section: string, append: boolean = false): Promise<void> {
    if (this.busy) return
    const page: number = append ? this.infoPage + 1 : 1
    const token = this.begin()
    this.subpage = section
    if (!append) { this.info = []; this.infoMore = false }
    this.publish()
    try {
      const entries = await this.client.entries(section, page, this.detail.id)
      if (token !== this.epoch) return
      const before = this.info.length
      this.info = mergePocketEntries(this.info, entries.items)
      this.infoMore = this.info.length > before && pocketMore(entries, this.info.length)
      this.infoPage = page
    } catch (error) {
      this.failure(error as Error, token)
    } finally { this.finish(token) }
  }

  private trigger(event: string): void {
    if (this.busy || !event) return
    this.message = ''
    this.failed = false
    if (event === 'scan') {
      const target: PocketActivity | undefined = this.selectedScanActivity()
      if (!this.scan.uid) {
        this.failed = true
        this.message = '请先扫描同学的 PU 口袋二维码'
        return
      }
      if (target === undefined) {
        this.failed = true
        this.message = '请先选择要代签的活动'
        return
      }
      this.scanConfirmId = target.id
      this.scanConfirmName = target.name
      this.scanConfirmMeta = [pocketShortTime(target.startTime), target.address]
        .filter((s: string) => s.length > 0).join(' · ')
      this.scanConfirmOut = this.signOut
      this.event = 'scan'
      this.publish()
      return
    }
    this.input = ''
    this.rating = 5
    this.event = event
    this.publish()
  }

  private triggerDeleteCredit(record: PocketCreditRecord): void {
    if (this.busy || record.id <= 0) return
    this.message = ''
    this.failed = false
    this.pendingDeleteCreditId = record.id
    this.pendingDeleteCreditName = record.name || '该条申请'
    this.event = 'deleteCredit'
    this.publish()
  }

  private async submit(): Promise<void> {
    if (this.busy || !this.event) return
    const token = this.begin()
    try {
      let result = ''
      if (this.event === 'deleteCredit') {
        const targetId: number = this.pendingDeleteCreditId
        await this.client.deleteCreditRecord(targetId)
        if (token !== this.epoch) return
        this.creditRecords = this.creditRecords.filter((r: PocketCreditRecord) => r.id !== targetId)
        if (this.creditDetail.id === targetId) this.creditDetail = new PocketCreditRecordDetail()
        this.clearConfirmState()
        this.finish(token)
        this.message = '已删除申请记录'
        this.publish()
        return
      } else if (this.tribe.id > 0) {
        await this.client.changeTribe(this.tribe.id, this.event)
        result = '操作成功'
      } else if (this.event === 'scan') {
        if (this.scanConfirmId <= 0 || this.selectedId !== this.scanConfirmId ||
          !this.activities.some((a: PocketActivity) => a.id === this.scanConfirmId)) {
          this.clearConfirmState()
          this.failed = true
          this.message = '所选代签活动已变动，请重新确认后再提交'
          this.publish()
          return
        }
        const key = this.scanConfirmId + ':' + this.scan.uid + ':' + this.scanConfirmOut
        if (this.lastSign === key) {
          this.clearConfirmState()
          this.message = '这位同学当前环节刚刚已经提交过'
          this.publish()
          return
        }
        result = await this.client.scanSign(this.scanConfirmId, this.scan, this.scanConfirmOut)
        this.lastSign = key
        this.scan = new PocketScan()
      } else {
        result = await this.client.perform(this.detail.id, this.event, this.input, this.rating)
      }
      if (token !== this.epoch) return
      this.clearConfirmState()
      this.changed = true
      this.finish(token)
      if (this.tribe.id) await this.showDetail(this.tribe.id, true)
      else if (this.detail.id) await this.showDetail(this.detail.id)
      if (this.alive && !this.message && (this.detail.id || this.tribe.id || this.section === '扫码签到')) this.message = result
      this.publish()
    } catch (error) {
      this.failure(error as Error, token)
    } finally { this.finish(token) }
  }

  private openLink(text: string, fromLink: boolean = false): void {
    const id = pocketSharedActivity(text)
    if (id > 0) {
      this.linkError = ''
      this.showDetail(id, false, fromLink)
    } else if (fromLink) {
      this.linkError = '未识别到有效的 PU 活动链接'
    } else {
      this.message = '未识别到有效的 PU 活动链接'
      this.failed = true
    }
  }

  private async startScan(): Promise<void> {
    if (this.busy) return
    const token = this.begin()
    try {
      const context = this.getUIContext().getHostContext()
      if (!context) throw new Error('PU_CONTEXT')
      const result = await scanBarcode.startScanForResult(context, { scanTypes: [scanCore.ScanType.QR_CODE], enableAlbum: false })
      if (token !== this.epoch) return
      this.scan = pocketScan(result.originalValue)
      this.finish(token)
      if (!this.scan.uid && this.scan.activityId <= 0 && !this.scan.url) {
        this.failed = true
        this.message = '未识别到有效的 PU 二维码'
      } else {
        this.failed = false
        this.message = '已识别二维码'
      }
    } catch {
      if (this.epoch === token) { this.failed = true; this.message = '未完成扫码，请重试' }
    } finally { this.finish(token) }
  }

  private moveMonth(delta: number): void {
    if (this.busy) return
    const now: number = Date.now()
    this.nowMillis = now
    const today: PocketCalendarDate = pocketShanghaiToday(now)
    const next: PocketCalendarDate = pocketShiftMonth(this.calendarYear, this.calendarMonth, delta, today)
    this.calendarYear = next.year
    this.calendarMonth = next.month
    this.day = next.day
    this.activities = []
    this.load()
  }

  private jumpToday(): void {
    if (this.busy) return
    const now: number = Date.now()
    this.nowMillis = now
    const today: PocketCalendarDate = pocketShanghaiToday(now)
    const monthChanged: boolean = today.year !== this.calendarYear || today.month !== this.calendarMonth
    this.calendarYear = today.year
    this.calendarMonth = today.month
    this.day = today.day
    if (monthChanged) {
      this.activities = []
      this.load()
    }
  }

  private visibleActivities(): PocketActivity[] {
    if (this.section === '活动日历') {
      return pocketActivitiesOnDay(this.activities, this.calendarYear, this.calendarMonth, this.day)
    }
    return this.activities
  }

  private displayName(): string {
    return this.account.realname || this.account.userName || 'PU 同学'
  }

  private monogram(): string {
    const name: string = this.displayName().trim()
    return name.length > 0 ? name.slice(0, 1) : 'PU'
  }

  private eventTitle(): string {
    if (this.event === 'deleteCredit') return '确认删除申请'
    if (this.event === 'scan') return this.scanConfirmOut ? '确认代签 · 签退' : '确认代签 · 签到'
    if (this.event === 'signIn') return '现场签到'
    if (this.event === 'signOut') return '现场签退'
    return this.actionLabel()
  }

  private actionLabel(): string {
    if (this.event === 'deleteCredit') return '删除'
    if (this.tribe.id) return this.tribe.action
    if (this.event === 'collect') return '收藏'
    if (this.event === 'cancelCollect') return '取消收藏'
    if (this.event === 'scan') return this.scanConfirmOut ? '签退' : '签到'
    if (this.event === 'signIn') return '签到'
    if (this.event === 'signOut') return '签退'
    if (this.event === 'cancel') return '取消报名'
    if (this.event === 'cancel_apply') return '取消申请'
    if (this.event === 'evaluate') return '提交评价'
    return this.detail.actionLabel || '确定'
  }

  @Builder
  private segment() {
    Row({ space: 2 }) {
      ForEach([0, 1], (item: number) => {
        Button({ type: ButtonType.Normal }) {
          Text(item === 0 ? '第二课堂' : '我的').fontSize(13).fontWeight(item === this.tab ? 600 : 400)
            .fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center).width('100%').padding(5)
        }.layoutWeight(1).constraintSize({ minHeight: 32 }).borderRadius(8).padding(0)
          .backgroundColor(item === this.tab ? $r('app.color.nishi_ios_card') : Color.Transparent)
          .accessibilityText((item === 0 ? '第二课堂' : '我的') + (item === this.tab ? '，已选中' : ''))
          .onClick(() => this.switchTab(item))
      }, (item: number): string => item.toString() + ':' + (item === this.tab ? '1' : '0'))
    }.width('100%').padding(2).borderRadius(10).backgroundColor($r('app.color.nishi_ios_surface'))
  }

  @Builder
  private dockItem(title: string, icon: Resource, tint: ResourceColor, back: ResourceColor) {
    Column({ space: 6 }) {
      IOSIconBadge({ icon: icon, tint: tint, back: back, badgeSize: 38 })
      Text(title).fontSize(11).fontWeight(500).fontColor($r('app.color.nishi_ios_ink')).maxLines(1)
    }.layoutWeight(1).alignItems(HorizontalAlign.Center).onClick(() => this.open(title))
  }

  @Builder
  private quickDock() {
    Row({ space: 4 }) {
      this.dockItem('二课部落', $r('app.media.nishi_ios_person'), $r('app.color.nishi_ios_indigo'), $r('app.color.nishi_ios_indigo_soft'))
      this.dockItem('活动日历', $r('app.media.nishi_ios_calendar'), $r('app.color.nishi_ios_accent'), $r('app.color.nishi_ios_accent_soft'))
      this.dockItem('扫码签到', $r('app.media.nishi_ios_qr'), $r('app.color.nishi_ios_green'), $r('app.color.nishi_ios_green_soft'))
      this.dockItem('我的活动', $r('app.media.nishi_ios_tasks'), $r('app.color.nishi_ios_orange'), $r('app.color.nishi_ios_orange_soft'))
      this.dockItem('消息', $r('app.media.nishi_ios_notice'), $r('app.color.nishi_ios_red'), $r('app.color.nishi_ios_red_soft'))
    }.width('100%').padding({ top: 12, bottom: 12, left: 6, right: 6 }).borderRadius(18)
      .backgroundColor($r('app.color.nishi_ios_card'))
    Scroll() {
      Row({ space: 8 }) {
        ForEach(['粘贴链接'].concat(POCKET_SERVICES), (title: string) => {
          Text(title).fontSize(12).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
            .padding({ left: 12, right: 12, top: 8, bottom: 8 }).borderRadius(20)
            .backgroundColor($r('app.color.nishi_ios_card')).onClick(() => this.open(title))
        }, (title: string) => title)
      }
    }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
  }

  @Builder
  private mineHome() {
    Row({ space: 14 }) {
      Text(this.monogram()).width(52).height(52).fontSize(20).fontWeight(700).textAlign(TextAlign.Center)
        .fontColor(Color.White).backgroundColor($r('app.color.nishi_ios_accent')).borderRadius(26)
      Column({ space: 3 }) {
        Text(this.displayName()).fontSize(20).fontWeight(700).fontColor($r('app.color.nishi_ios_ink'))
        Text([
          '郑州师范学院',
          this.account.studentId || this.account.userName
        ].filter((s: string) => s.length > 0).join(' · '))
          .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
    }.width('100%').padding(14).borderRadius(18).backgroundColor($r('app.color.nishi_ios_card'))

    Row({ space: 10 }) {
      Column() {
        PocketStatTile({
          title: '实践学时', value: this.stats.credit || '--', subtitle: '第二课堂',
          icon: $r('app.media.nishi_ios_learning'), tint: $r('app.color.nishi_ios_indigo'),
          back: $r('app.color.nishi_ios_indigo_soft')
        })
      }.layoutWeight(1)
      Column() {
        PocketStatTile({
          title: '诚信度', value: this.stats.integrity || '--', subtitle: '当前评级',
          icon: $r('app.media.nishi_ios_award'), tint: $r('app.color.nishi_ios_teal'),
          back: $r('app.color.nishi_ios_teal_soft')
        })
      }.layoutWeight(1)
      Column() {
        PocketStatTile({
          title: 'PU 银豆', value: this.stats.beans || '--', subtitle: '账户余额',
          icon: $r('app.media.nishi_ios_sparkles'), tint: $r('app.color.nishi_ios_orange'),
          back: $r('app.color.nishi_ios_orange_soft')
        })
      }.layoutWeight(1)
    }.width('100%')

    IOSSectionHeader({ title: '待办事项' })
    Row({ space: 10 }) {
      Column() {
        PocketTodoTile({
          title: '待签到', count: this.stats.todos[0] ?? '--',
          icon: $r('app.media.nishi_ios_map'), tint: $r('app.color.nishi_ios_green'),
          back: $r('app.color.nishi_ios_green_soft'), onTap: () => this.open('待签到')
        })
      }.layoutWeight(1)
      Column() {
        PocketTodoTile({
          title: '待签退', count: this.stats.todos[1] ?? '--',
          icon: $r('app.media.nishi_ios_upcoming'), tint: $r('app.color.nishi_ios_orange'),
          back: $r('app.color.nishi_ios_orange_soft'), onTap: () => this.open('待签退')
        })
      }.layoutWeight(1)
      Column() {
        PocketTodoTile({
          title: '待评价', count: this.stats.todos[2] ?? '--',
          icon: $r('app.media.nishi_ios_tasks'), tint: $r('app.color.nishi_ios_accent'),
          back: $r('app.color.nishi_ios_accent_soft'), onTap: () => this.open('待评价')
        })
      }.layoutWeight(1)
    }.width('100%')

    IOSSectionHeader({ title: '我的活动' })
    Column() {
      IOSSettingRow({ title: '未开始', icon: $r('app.media.nishi_ios_upcoming'), iconTint: $r('app.color.nishi_ios_accent'),
        iconBack: $r('app.color.nishi_ios_accent_soft'), action: () => this.open('未开始') })
      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 56 })
      IOSSettingRow({ title: '进行中', icon: $r('app.media.nishi_ios_bolt'), iconTint: $r('app.color.nishi_ios_green'),
        iconBack: $r('app.color.nishi_ios_green_soft'), action: () => this.open('进行中') })
      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 56 })
      IOSSettingRow({ title: '待审核', icon: $r('app.media.nishi_ios_timeline'), iconTint: $r('app.color.nishi_ios_orange'),
        iconBack: $r('app.color.nishi_ios_orange_soft'), action: () => this.open('待审核') })
      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 56 })
      IOSSettingRow({ title: '已结束', icon: $r('app.media.nishi_ios_tasks'), iconTint: $r('app.color.nishi_ios_teal'),
        iconBack: $r('app.color.nishi_ios_teal_soft'), action: () => this.open('已结束') })
      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 56 })
      IOSSettingRow({ title: '已完结', icon: $r('app.media.nishi_ios_award'), iconTint: $r('app.color.nishi_ios_indigo'),
        iconBack: $r('app.color.nishi_ios_indigo_soft'), action: () => this.open('已完结') })
      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 56 })
      IOSSettingRow({ title: '我的收藏', icon: $r('app.media.nishi_ios_sparkles'), iconTint: $r('app.color.nishi_ios_orange'),
        iconBack: $r('app.color.nishi_ios_orange_soft'), action: () => this.open('我的收藏') })
    }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))

    IOSSectionHeader({ title: '第二课堂与服务' })
    Column() {
      IOSSettingRow({ title: '二课部落', icon: $r('app.media.nishi_ios_person'), iconTint: $r('app.color.nishi_ios_indigo'),
        iconBack: $r('app.color.nishi_ios_indigo_soft'), action: () => this.open('二课部落') })
      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 56 })
      IOSSettingRow({ title: '活动日历', icon: $r('app.media.nishi_ios_calendar'), iconTint: $r('app.color.nishi_ios_accent'),
        iconBack: $r('app.color.nishi_ios_accent_soft'), action: () => this.open('活动日历') })
      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 56 })
      IOSSettingRow({ title: '扫码签到', icon: $r('app.media.nishi_ios_qr'), iconTint: $r('app.color.nishi_ios_green'),
        iconBack: $r('app.color.nishi_ios_green_soft'), action: () => this.open('扫码签到') })
      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 56 })
      IOSSettingRow({ title: '消息通知', icon: $r('app.media.nishi_ios_notice'), iconTint: $r('app.color.nishi_ios_red'),
        iconBack: $r('app.color.nishi_ios_red_soft'), action: () => this.open('消息通知') })
      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 56 })
      IOSSettingRow({ title: '学分认定', icon: $r('app.media.nishi_ios_award'), iconTint: $r('app.color.nishi_ios_indigo'),
        iconBack: $r('app.color.nishi_ios_indigo_soft'), action: () => this.open('学分认定') })
      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 56 })
      IOSSettingRow({ title: '活动案例', icon: $r('app.media.nishi_ios_sparkles'), iconTint: $r('app.color.nishi_ios_orange'),
        iconBack: $r('app.color.nishi_ios_orange_soft'), action: () => this.open('活动案例') })
      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 56 })
      IOSSettingRow({ title: '青年资讯', icon: $r('app.media.nishi_ios_file'), iconTint: $r('app.color.nishi_ios_accent'),
        iconBack: $r('app.color.nishi_ios_accent_soft'), action: () => this.open('青年资讯') })
      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 56 })
      IOSSettingRow({ title: '问卷调查', icon: $r('app.media.nishi_ios_tasks'), iconTint: $r('app.color.nishi_ios_teal'),
        iconBack: $r('app.color.nishi_ios_teal_soft'), action: () => this.open('问卷调查') })
    }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private entryListView() {
    if (!this.busy && !this.failed && (this.subpage ? this.info.length : this.entries.length) === 0) {
      Column({ space: 8 }) {
        Text(this.section === '消息' ? '没有消息' : (this.section === '二课部落' ? '没有部落' : '暂无记录'))
          .fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        Text(this.section === '消息' ? '系统通知和校内通知会显示在这里' :
          (this.section === '二课部落' ? '换个关键词，或下拉重试' : '暂时没有更多内容'))
          .fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
      }.width('100%').padding(24).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    } else {
      ForEach(this.subpage ? this.info : this.entries, (entry: PocketEntry) => {
        Column({ space: 6 }) {
          Row({ space: 8 }) {
            Text(entry.title).fontSize(16).fontWeight(600).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
            if (entry.unread) {
              IOSStatusPill({
                text: '未读',
                tint: $r('app.color.nishi_ios_orange'),
                back: $r('app.color.nishi_ios_orange_soft')
              })
            } else if (this.subpage === '签到记录' && entry.subtitle.length > 0) {
              IOSStatusPill({
                text: entry.subtitle,
                tint: entry.subtitle === '已完成' ? $r('app.color.nishi_ios_indigo') : $r('app.color.nishi_ios_tertiary'),
                back: entry.subtitle === '已完成' ? $r('app.color.nishi_ios_indigo_soft') : $r('app.color.nishi_ios_surface')
              })
            }
            if (this.section === '二课部落' && !this.subpage) {
              Image($r('app.media.nishi_ios_arrow')).width(13).height(13).accessibilityLevel('no')
            }
          }.width('100%')
          if (entry.subtitle.length > 0 && this.subpage !== '签到记录' && this.section !== '消息') {
            Text(entry.subtitle).fontSize(13).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
          }
          if (entry.content.length > 0) {
            Text(entry.content).fontSize(14).lineHeight(21)
              .fontColor(this.section === '消息' ? $r('app.color.nishi_ios_secondary') : $r('app.color.nishi_ios_ink'))
              .maxLines(this.section === '消息' && this.expandedMessageKey !== entry.key ? 3 : 200)
              .textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
          }
          if (entry.time.length > 0) {
            Text(this.section === '消息' && entry.subtitle.length > 0 ? entry.subtitle + ' · ' + entry.time : entry.time)
              .fontSize(12).fontColor($r('app.color.nishi_ios_tertiary')).width('100%')
          }
        }
        .width('100%').alignItems(HorizontalAlign.Start).padding(14).borderRadius(16)
        .backgroundColor($r('app.color.nishi_ios_card'))
        .onClick(() => {
          if (this.section === '二课部落' && !this.subpage) this.showDetail(entry.id, true)
          else if (this.section === '消息' && !this.subpage) {
            this.expandedMessageKey = this.expandedMessageKey === entry.key ? '' : entry.key
          }
        })
      }, (entry: PocketEntry): string =>
        entry.key + '|' + entry.title + '|' + entry.subtitle + '|' + entry.time + '|' + entry.content + '|' +
        (entry.unread ? '1' : '0') + '|' + (this.expandedMessageKey === entry.key ? '1' : '0') + '|' + this.subpage)
      if (this.subpage === '签到记录') {
        Text('签到数据由主办方设定。未记录时间表示该环节尚未完成。')
          .fontSize(12).fontColor($r('app.color.nishi_ios_tertiary')).padding({ left: 4, right: 4 })
      }
    }
  }

  @Builder
  private linkPromptView() {
    Column({ space: 12 }) {
      TextInput({ text: this.linkInput, placeholder: '粘贴 PU 活动链接或微信/QQ 分享文案' }).maxLength(4096)
        .fontColor($r('app.color.nishi_ios_ink')).placeholderColor($r('app.color.nishi_ios_secondary'))
        .backgroundColor($r('app.color.nishi_ios_surface')).borderRadius(10)
        .onChange((value: string) => { this.linkInput = value; this.linkError = '' })
        .onSubmit(() => this.openLink(this.linkInput, true))
      Text('支持 h5.pocketuni.net、puapp://、nishi:// 或包含活动链接的整段分享文字。')
        .fontSize(13).lineHeight(19).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
      if (this.linkError.length > 0) {
        Text(this.linkError).fontSize(13).fontColor($r('app.color.nishi_ios_red'))
          .width('100%').padding(10).borderRadius(10).backgroundColor($r('app.color.nishi_ios_red_soft'))
      }
      Row({ space: 10 }) {
        Column() {
          PocketActionButton({ label: '取消', active: !this.busy, fill: true, onTap: () => this.goBack() })
        }.layoutWeight(1)
        Column() {
          PocketActionButton({
            label: '打开',
            primary: true,
            fill: true,
            active: this.linkInput.trim().length > 0 && !this.busy,
            onTap: () => this.openLink(this.linkInput, true)
          })
        }.layoutWeight(1)
      }.width('100%')
    }.width('100%').padding(16).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private searchField() {
    Row({ space: 8 }) {
      TextInput({ text: this.query, placeholder: this.section === '二课部落' ? '搜索部落名称' : '搜索活动名称' })
        .layoutWeight(1).constraintSize({ minHeight: 40 }).fontSize(15).maxLength(80)
        .fontColor($r('app.color.nishi_ios_ink')).placeholderColor($r('app.color.nishi_ios_secondary'))
        .backgroundColor($r('app.color.nishi_ios_card')).borderRadius(10).enterKeyType(EnterKeyType.Search)
        .onChange((value: string) => this.handleQueryInput(value))
        .onSubmit(() => this.search())
      PocketActionButton({ label: '搜索', active: !this.busy, onTap: () => this.search() })
    }.width('100%')
  }

  @Builder
  private activityHome() {
    if (!this.section) {
      this.searchField()
      this.quickDock()
      IOSSectionHeader({
        title: this.keyword ? '搜索结果' : '校园活动',
        accessory: this.activities.length > 0 ? this.activities.length.toString() + ' 场' : ''
      })
    } else if (POCKET_MINE.includes(this.section)) {
      Scroll() {
        Row({ space: 8 }) {
          ForEach(POCKET_MINE, (name: string) => {
            Button(name, { type: ButtonType.Normal }).height(34).fontSize(14).fontWeight(600)
              .padding({ left: 14, right: 14 }).borderRadius(17)
              .backgroundColor(this.section === name ? $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_card'))
              .fontColor(this.section === name ? Color.White : $r('app.color.nishi_ios_ink'))
              .onClick(() => { if (this.section !== name) this.open(name) })
          }, (name: string) => name + ':' + (this.section === name ? '1' : '0'))
        }
      }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
    }

    if (!this.busy && !this.failed && this.visibleActivities().length === 0) {
      Column({ space: 10 }) {
        Image($r('app.media.nishi_ios_calendar')).width(36).height(36).opacity(0.55).accessibilityLevel('no')
        Text(this.section === '活动日历' ? '这一天没有活动' : (this.section ? '这里是空的' : '暂无活动'))
          .fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        Text(this.section === '活动日历' ? '换一天，或切换到全部。' :
          (this.section ? '暂时没有内容' : '换个关键词搜索，或下拉刷新。'))
          .fontSize(13).lineHeight(19).fontColor($r('app.color.nishi_ios_secondary'))
      }.width('100%').padding(24).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    } else {
      ForEach(this.visibleActivities(), (item: PocketActivity) => {
        PocketActivityCard({ item: item, onSelect: () => this.showDetail(item.id) })
      }, (item: PocketActivity): string =>
        [item.id, item.name, item.statusName, item.startTime, item.address, item.credit,
          item.puAmount, item.joinUserCount, item.allowUserCount].join('|'))
    }
  }

  @Builder
  private calendarView() {
    Row({ space: 2 }) {
      ForEach([0, 1], (mode: number) => {
        Button({ type: ButtonType.Normal }) {
          Text(mode === 0 ? '全部' : '我的').fontSize(13)
            .fontWeight((mode === 1) === this.mineOnly ? 600 : 400)
            .fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center).width('100%').padding(5)
        }.layoutWeight(1).constraintSize({ minHeight: 32 }).borderRadius(8).padding(0)
          .backgroundColor((mode === 1) === this.mineOnly ? $r('app.color.nishi_ios_card') : Color.Transparent)
          .onClick(() => {
            const next: boolean = mode === 1
            if (next !== this.mineOnly) { this.mineOnly = next; this.activities = []; this.load() }
          })
      }, (mode: number) => mode.toString() + ':' + ((mode === 1) === this.mineOnly ? '1' : '0'))
    }.width('100%').padding(2).borderRadius(10).backgroundColor($r('app.color.nishi_ios_surface'))

    Column({ space: 10 }) {
      Row({ space: 6 }) {
        PocketActionButton({ label: '上月', active: !this.busy, onTap: () => this.moveMonth(-1) })
        Blank()
        Text(this.calendarYear.toString() + '年' + this.calendarMonth.toString() + '月')
          .fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        Blank()
        Button('今天', { type: ButtonType.Normal }).fontSize(14).fontWeight(500)
          .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
          .height(36).padding({ left: 8, right: 8 }).enabled(!this.busy).onClick(() => this.jumpToday())
        PocketActionButton({ label: '下月', active: !this.busy, onTap: () => this.moveMonth(1) })
      }.width('100%')

      Row() {
        ForEach(['一', '二', '三', '四', '五', '六', '日'], (label: string) => {
          Text(label).layoutWeight(1).textAlign(TextAlign.Center).fontSize(12).fontWeight(600)
            .fontColor($r('app.color.nishi_ios_secondary'))
        }, (label: string) => label)
      }.width('100%')

      Flex({ wrap: FlexWrap.Wrap }) {
        ForEach(pocketMonthGrid(this.calendarYear, this.calendarMonth), (cellDay: number, idx: number) => {
          Column({ space: 3 }) {
            Text(cellDay > 0 ? cellDay.toString() : '')
              .fontSize(14)
              .fontWeight(cellDay > 0 && (cellDay === this.day || this.isCalendarToday(cellDay)) ? FontWeight.Bold : FontWeight.Normal)
              .fontColor(cellDay > 0 && cellDay === this.day ? Color.White :
                (this.isCalendarToday(cellDay) ? $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_ink')))
              .width(28).height(28).textAlign(TextAlign.Center).borderRadius(14)
              .backgroundColor(cellDay > 0 && cellDay === this.day ? $r('app.color.nishi_ios_accent') : Color.Transparent)
            Row().width(5).height(5).borderRadius(3)
              .backgroundColor(cellDay > 0 && cellDay === this.day ? $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_green'))
              .opacity(cellDay > 0 && pocketMarkedDays(this.activities, this.calendarYear, this.calendarMonth).has(cellDay) ? 1 : 0)
          }.width('14.28%').height(42).justifyContent(FlexAlign.Center).alignItems(HorizontalAlign.Center)
            .onClick(() => { if (cellDay > 0) this.day = this.day === cellDay ? 0 : cellDay })
        }, (cellDay: number, idx: number): string =>
          [this.calendarYear, this.calendarMonth, idx, cellDay,
            cellDay === this.day ? '1' : '0',
            this.isCalendarToday(cellDay) ? '1' : '0',
            cellDay > 0 && pocketMarkedDays(this.activities, this.calendarYear, this.calendarMonth).has(cellDay) ? '1' : '0'
          ].join(':'))
      }.width('100%')

      Row() {
        Text(this.day > 0 ?
          (this.calendarMonth.toString() + '月' + this.day.toString() + '日 · ' + this.visibleActivities().length.toString() + ' 场') :
          ('整月活动 · ' + this.activities.length.toString() + ' 场'))
          .fontSize(13).fontColor($r('app.color.nishi_ios_secondary')).layoutWeight(1)
        if (this.day > 0) {
          Button('查看整月', { type: ButtonType.Normal }).fontSize(13)
            .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
            .height(30).onClick(() => { this.day = 0 })
        }
      }.width('100%')
    }.width('100%').padding(12).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
  }

  private isCalendarToday(cellDay: number): boolean {
    if (cellDay <= 0) return false
    const today: PocketCalendarDate = pocketShanghaiToday(this.nowMillis)
    return today.year === this.calendarYear && today.month === this.calendarMonth && today.day === cellDay
  }

  @Builder
  private scanView() {
    Column({ space: 10 }) {
      Text('扫同学的 PU 口袋二维码，签到员可以帮对方签到或签退。')
        .fontSize(14).lineHeight(20).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
      Row({ space: 10 }) {
        Column() {
          PocketActionButton({
            label: this.scan.uid || this.scan.raw ? '再扫一次' : '开始扫码',
            primary: true,
            fill: true,
            active: !this.busy,
            onTap: () => this.startScan()
          })
        }.layoutWeight(1)
        PocketActionButton({
          label: '刷新活动',
          active: !this.busy,
          onTap: () => this.load()
        })
      }.width('100%')
    }.width('100%').padding(14).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))

    if (this.scan.raw.length > 0) {
      IOSSectionHeader({ title: '识别结果' })
      Column({ space: 10 }) {
        Text(this.scan.raw).fontSize(12).fontColor($r('app.color.nishi_ios_tertiary')).width('100%')
        if (this.scan.kind === 'user' && this.scan.uid.length > 0) {
          Text((this.scan.name || '同学') + ' · UID ' + this.scan.uid)
            .fontSize(16).fontWeight(600).fontColor($r('app.color.nishi_ios_ink')).width('100%')
          if (!this.activities.length) {
            Text('当前账号没有可代签的活动。').fontSize(14).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
          } else {
            Text(this.selectedScanActivity() !== undefined ?
              '已选活动：' + (this.selectedScanActivity()?.name ?? '') :
              '请选择要代签的活动')
              .fontSize(13).fontWeight(FontWeight.Medium)
              .fontColor(this.selectedScanActivity() !== undefined ? $r('app.color.nishi_ios_accent_ink') : $r('app.color.nishi_ios_orange'))
              .width('100%')
            ForEach(this.activities, (item: PocketActivity) => {
              Button({ type: ButtonType.Normal }) {
                Row({ space: 8 }) {
                  Text(this.selectedId === item.id ? '✓' : '○').fontSize(15).fontWeight(FontWeight.Bold)
                    .fontColor(this.selectedId === item.id ? $r('app.color.nishi_ios_accent_ink') : $r('app.color.nishi_ios_tertiary'))
                  Column({ space: 2 }) {
                    Text(item.name).fontSize(15).fontWeight(this.selectedId === item.id ? 600 : 400)
                      .fontColor($r('app.color.nishi_ios_ink')).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
                    if (item.startTime.length > 0 || item.address.length > 0) {
                      Text([pocketShortTime(item.startTime), item.address].filter((s: string) => s.length > 0).join(' · '))
                        .fontSize(12).fontColor($r('app.color.nishi_ios_secondary')).maxLines(1)
                    }
                  }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                }.width('100%').padding({ left: 12, right: 12, top: 10, bottom: 10 })
              }
              .width('100%').borderRadius(12)
              .backgroundColor(this.selectedId === item.id ? $r('app.color.nishi_ios_accent_soft') : $r('app.color.nishi_ios_surface'))
              .enabled(!this.busy)
              .onClick(() => this.selectScanActivity(item.id))
            }, (item: PocketActivity): string =>
              item.id.toString() + '|' + item.name + '|' + item.startTime + '|' + (this.selectedId === item.id ? '1' : '0'))

            Row({ space: 2 }) {
              ForEach([0, 1], (stage: number) => {
                Button({ type: ButtonType.Normal }) {
                  Text(stage === 0 ? '签到' : '签退').fontSize(14)
                    .fontWeight((stage === 1) === this.signOut ? 600 : 400)
                    .fontColor((stage === 1) === this.signOut ? $r('app.color.nishi_ios_ink') : $r('app.color.nishi_ios_secondary'))
                    .textAlign(TextAlign.Center).width('100%').padding(8)
                }.layoutWeight(1).borderRadius(8).padding(0)
                  .backgroundColor((stage === 1) === this.signOut ? $r('app.color.nishi_ios_card') : Color.Transparent)
                  .onClick(() => { this.signOut = stage === 1 })
              }, (stage: number) => stage.toString() + ':' + ((stage === 1) === this.signOut ? '1' : '0'))
            }.width('100%').padding(2).borderRadius(10).backgroundColor($r('app.color.nishi_ios_surface'))

            PocketActionButton({
              label: this.signOut ? '确认签退' : '确认签到',
              primary: true,
              fill: true,
              accentColor: this.signOut ? $r('app.color.nishi_ios_orange') : $r('app.color.nishi_ios_green'),
              active: !this.busy && this.selectedScanActivity() !== undefined && this.scan.uid.length > 0,
              onTap: () => this.trigger('scan')
            })
          }
        }
        if (this.scan.activityId > 0) {
          PocketActionButton({
            label: '打开活动',
            primary: true,
            fill: true,
            active: !this.busy,
            onTap: () => this.showDetail(this.scan.activityId)
          })
        } else if (this.scan.kind === 'url' && this.scan.url.length > 0) {
          PocketActionButton({
            label: pocketIsTrustedWebUrl(this.scan.url) ? '在浏览器中打开 PU 页面' : '在浏览器中打开链接',
            fill: true,
            active: !this.busy,
            onTap: () => this.openExternalUrl(this.scan.url)
          })
        }
      }.width('100%').alignItems(HorizontalAlign.Start).padding(14).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    }
  }

  private detailScheduleRows(): PocketInfoRow[] {
    const out: PocketInfoRow[] = []
    const actTime: string = pocketTimeRange(this.detail.startTime, this.detail.endTime)
    if (actTime) out.push(new PocketInfoRow('活动时间', actTime))
    const joinTime: string = pocketTimeRange(this.detail.joinStartTime, this.detail.joinEndTime)
    if (joinTime) out.push(new PocketInfoRow('报名时间', joinTime))
    if (this.detail.duration) out.push(new PocketInfoRow('活动时长', this.detail.duration))
    if (this.detail.address) out.push(new PocketInfoRow('活动地点', this.detail.address))
    if (this.detail.joinScope) out.push(new PocketInfoRow('报名范围', this.detail.joinScope))
    return out
  }

  private detailSignRows(): PocketInfoRow[] {
    const out: PocketInfoRow[] = []
    if (this.detail.signTypeName) out.push(new PocketInfoRow('签到方式', this.detail.signTypeName))
    if (this.detail.signStartTime) out.push(new PocketInfoRow('签到开始', pocketShortTime(this.detail.signStartTime)))
    if (this.detail.signInAddress) out.push(new PocketInfoRow('签到地点', this.detail.signInAddress))
    if (this.detail.signOutStartTime) out.push(new PocketInfoRow('签退开始', pocketShortTime(this.detail.signOutStartTime)))
    if (this.detail.signOutAddress) out.push(new PocketInfoRow('签退地点', this.detail.signOutAddress))
    if (this.detail.signOutRule) out.push(new PocketInfoRow('签退要求', this.detail.signOutRule))
    if (this.detail.ruleName) out.push(new PocketInfoRow('取消规则', this.detail.ruleName))
    return out
  }

  private detailOrganizerRows(): PocketInfoRow[] {
    const out: PocketInfoRow[] = []
    if (this.detail.creatorName) out.push(new PocketInfoRow('主办方', this.detail.creatorName))
    if (this.detail.contact) out.push(new PocketInfoRow('联系人', this.detail.contact))
    return out
  }

  private detailJoinValue(): string {
    if (!this.detail.joinUserCount && !this.detail.allowUserCount) return '--'
    if (!this.detail.allowUserCount || Number(this.detail.allowUserCount) <= 0) return this.detail.joinUserCount
    return (this.detail.joinUserCount || '0') + '/' + this.detail.allowUserCount
  }

  private detailSignSubtitle(): string {
    if (!this.detail.signInUserCount) return '当前人数'
    return '已签 ' + this.detail.signInUserCount + ' · 退 ' + (this.detail.signOutUserCount || '0')
  }

  @Builder
  private detailActionTile(title: string, icon: Resource, tint: ResourceColor, back: ResourceColor, action: () => void) {
    Column({ space: 6 }) {
      IOSIconBadge({ icon: icon, tint: tint, back: back, badgeSize: 36 })
      Text(title).fontSize(11).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_ink')).maxLines(1)
    }.layoutWeight(1).alignItems(HorizontalAlign.Center).onClick(() => action())
  }

  @Builder
  private detailView() {
    Column({ space: 10 }) {
      Text(this.detail.name).fontSize(20).fontWeight(700).fontColor($r('app.color.nishi_ios_ink')).width('100%')
      Scroll() {
        Row({ space: 6 }) {
          if (this.detail.statusName.length > 0) {
            IOSStatusPill({
              text: this.detail.statusName,
              tint: pocketToneInk(pocketStatusTone(this.detail.statusName)),
              back: pocketToneSoft(pocketStatusTone(this.detail.statusName))
            })
          }
          if (this.detail.needAudit) {
            IOSStatusPill({ text: '需审核', tint: $r('app.color.nishi_ios_orange'), back: $r('app.color.nishi_ios_orange_soft') })
          }
          if (this.detail.levelName.length > 0) {
            IOSStatusPill({ text: this.detail.levelName, tint: $r('app.color.nishi_ios_indigo'), back: $r('app.color.nishi_ios_indigo_soft') })
          }
          if (this.detail.categoryName.length > 0) {
            IOSStatusPill({ text: this.detail.categoryName, tint: $r('app.color.nishi_ios_teal'), back: $r('app.color.nishi_ios_teal_soft') })
          }
        }
      }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
    }
    .width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(18)
    .backgroundColor($r('app.color.nishi_ios_card'))

    if (this.detail.endAtMillis > 0) {
      Row({ space: 10 }) {
        IOSIconBadge({
          icon: $r('app.media.nishi_ios_upcoming'),
          tint: this.nowMillis >= this.detail.endAtMillis ? $r('app.color.nishi_ios_tertiary') : $r('app.color.nishi_ios_indigo'),
          back: this.nowMillis >= this.detail.endAtMillis ? $r('app.color.nishi_ios_surface') : $r('app.color.nishi_ios_indigo_soft'),
          badgeSize: 30
        })
        Text(this.nowMillis >= this.detail.endAtMillis ? '活动状态' : '距离活动结束')
          .fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_secondary'))
        Blank()
        Text(pocketCountdownText(this.detail.endAtMillis, this.nowMillis))
          .fontSize(16).fontWeight(FontWeight.Bold)
          .fontColor(this.nowMillis >= this.detail.endAtMillis ? $r('app.color.nishi_ios_tertiary') : $r('app.color.nishi_ios_indigo'))
      }.width('100%').padding({ left: 14, right: 14, top: 11, bottom: 11 }).borderRadius(16)
        .backgroundColor($r('app.color.nishi_ios_card'))
    }

    Row({ space: 10 }) {
      Column() {
        PocketStatTile({
          title: '实践学时', value: this.detail.credit || '--', subtitle: this.detail.duration || '二课学时',
          icon: $r('app.media.nishi_ios_learning'), tint: $r('app.color.nishi_ios_indigo'),
          back: $r('app.color.nishi_ios_indigo_soft')
        })
      }.layoutWeight(1)
      Column() {
        PocketStatTile({
          title: '报名人数', value: this.detailJoinValue(), subtitle: this.detailSignSubtitle(),
          icon: $r('app.media.nishi_ios_person'), tint: $r('app.color.nishi_ios_accent'),
          back: $r('app.color.nishi_ios_accent_soft')
        })
      }.layoutWeight(1)
      Column() {
        PocketStatTile({
          title: pocketNonZero(this.detail.puAmount) ? 'PU 银豆' : (this.detail.averageStar ? '活动评分' : 'PU 银豆'),
          value: pocketNonZero(this.detail.puAmount) ? this.detail.puAmount : (this.detail.averageStar ? this.detail.averageStar + ' ★' : '0'),
          subtitle: pocketNonZero(this.detail.puAmount) ? '完成可获' : (this.detail.averageStar ? '综合评分' : '暂无奖励'),
          icon: $r('app.media.nishi_ios_sparkles'), tint: $r('app.color.nishi_ios_orange'),
          back: $r('app.color.nishi_ios_orange_soft')
        })
      }.layoutWeight(1)
    }.width('100%')

    Row({ space: 4 }) {
      this.detailActionTile('活动公告', $r('app.media.nishi_ios_notice'), $r('app.color.nishi_ios_accent'),
        $r('app.color.nishi_ios_accent_soft'), () => this.showInfo('活动公告'))
      this.detailActionTile('现场签到', $r('app.media.nishi_ios_map'), $r('app.color.nishi_ios_green'),
        $r('app.color.nishi_ios_green_soft'), () => this.trigger('signIn'))
      this.detailActionTile('签到记录', $r('app.media.nishi_ios_tasks'), $r('app.color.nishi_ios_indigo'),
        $r('app.color.nishi_ios_indigo_soft'), () => this.showInfo('签到记录'))
      this.detailActionTile('全部成员', $r('app.media.nishi_ios_person'), $r('app.color.nishi_ios_orange'),
        $r('app.color.nishi_ios_orange_soft'), () => this.showInfo('活动成员'))
    }.width('100%').padding({ top: 12, bottom: 12, left: 6, right: 6 }).borderRadius(16)
      .backgroundColor($r('app.color.nishi_ios_card'))

    if (this.detailScheduleRows().length > 0) {
      IOSSectionHeader({ title: '时间与地点' })
      Column({ space: 10 }) {
        ForEach(this.detailScheduleRows(), (row: PocketInfoRow, idx: number) => {
          if (idx > 0) Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
          Row({ space: 10 }) {
            Text(row.label).fontSize(14).fontColor($r('app.color.nishi_ios_secondary')).width(68)
            Text(row.value).fontSize(14).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
          }.width('100%').alignItems(VerticalAlign.Top)
        }, (row: PocketInfoRow, idx: number) => 'sched:' + idx.toString() + ':' + row.label + ':' + row.value)
      }.width('100%').padding(14).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    }

    if (this.detailSignRows().length > 0) {
      IOSSectionHeader({ title: '签到与规则' })
      Column({ space: 10 }) {
        ForEach(this.detailSignRows(), (row: PocketInfoRow, idx: number) => {
          if (idx > 0) Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
          Row({ space: 10 }) {
            Text(row.label).fontSize(14).fontColor($r('app.color.nishi_ios_secondary')).width(68)
            Text(row.value).fontSize(14).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
          }.width('100%').alignItems(VerticalAlign.Top)
        }, (row: PocketInfoRow, idx: number) => 'sign:' + idx.toString() + ':' + row.label + ':' + row.value)
      }.width('100%').padding(14).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    }

    if (this.detail.newsTitle.length > 0 || this.detail.newsContent.length > 0) {
      IOSSectionHeader({ title: '最新公告' })
      Column({ space: 4 }) {
        if (this.detail.newsTitle.length > 0) {
          Text(this.detail.newsTitle).fontSize(15).fontWeight(600).fontColor($r('app.color.nishi_ios_ink')).width('100%')
        }
        if (this.detail.newsContent.length > 0) {
          Text(this.detail.newsContent).fontSize(14).lineHeight(21).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
        }
      }.width('100%').alignItems(HorizontalAlign.Start).padding(14).borderRadius(16)
        .backgroundColor($r('app.color.nishi_ios_card'))
    }

    if (this.detail.content.length > 0) {
      IOSSectionHeader({ title: '活动简介' })
      Text(this.detail.content).fontSize(15).lineHeight(24).fontColor($r('app.color.nishi_ios_ink'))
        .width('100%').padding(14).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    }

    if (this.detailOrganizerRows().length > 0) {
      IOSSectionHeader({ title: '主办信息' })
      Column({ space: 10 }) {
        ForEach(this.detailOrganizerRows(), (row: PocketInfoRow, idx: number) => {
          if (idx > 0) Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
          Row({ space: 10 }) {
            Text(row.label).fontSize(14).fontColor($r('app.color.nishi_ios_secondary')).width(68)
            Text(row.value).fontSize(14).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
          }.width('100%').alignItems(VerticalAlign.Top)
        }, (row: PocketInfoRow, idx: number) => 'org:' + idx.toString() + ':' + row.label + ':' + row.value)
      }.width('100%').padding(14).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    }
  }

  @Builder
  private detailStickyBar() {
    Column() {
      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
      Row({ space: 10 }) {
        Button({ type: ButtonType.Normal }) {
          Text(this.detail.collected ? '已藏' : '收藏').fontSize(14).fontWeight(600)
            .fontColor(this.detail.collected ? $r('app.color.nishi_ios_orange') : $r('app.color.nishi_ios_secondary'))
        }.width(72).height(46).borderRadius(12)
          .backgroundColor(this.detail.collected ? $r('app.color.nishi_ios_orange_soft') : $r('app.color.nishi_ios_surface'))
          .enabled(!this.busy)
          .onClick(() => this.trigger(this.detail.collected ? 'cancelCollect' : 'collect'))
        Column() {
          PocketActionButton({
            label: this.detail.actionLabel || '暂不可操作',
            primary: true,
            fill: true,
            destructive: this.detail.actionEvent === 'cancel' || this.detail.actionEvent === 'cancel_apply',
            accentColor: this.detail.actionEvent === 'signIn' || this.detail.actionEvent === 'signOut' ?
              $r('app.color.nishi_ios_green') : $r('app.color.nishi_ios_accent'),
            active: this.detail.actionEnabled && !this.busy,
            onTap: () => this.trigger(this.detail.actionEvent)
          })
        }.layoutWeight(1)
      }.width('100%').padding({ left: 16, right: 16, top: 10, bottom: 10 })
        .backgroundColor($r('app.color.nishi_ios_card'))
    }.width('100%')
  }

  private filteredCreditCategories(): PocketCreditCategory[] {
    return filterPocketCreditCategories(this.creditCategories, this.creditQuery)
  }

  private isCreditExpanded(key: string): boolean {
    return this.creditQuery.trim().length > 0 || this.creditExpandedKeys.includes(key)
  }

  @Builder
  private creditHomeView() {
    Row({ space: 12 }) {
      IOSIconBadge({
        icon: $r('app.media.nishi_ios_file'),
        tint: $r('app.color.nishi_ios_nav_badge_ink'),
        back: $r('app.color.nishi_ios_orange_soft'),
        badgeSize: 40
      })
      Column({ space: 3 }) {
        Text('历史申请记录').fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_nav_badge_ink'))
        Text('查看待审核、已通过与已驳回申请').fontSize(12).fontColor($r('app.color.nishi_ios_nav_badge_ink')).opacity(0.88)
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Text('›').fontSize(22).fontColor($r('app.color.nishi_ios_nav_badge_ink')).accessibilityLevel('no')
    }
    .width('100%').padding({ left: 16, right: 16, top: 14, bottom: 14 }).borderRadius(16)
    .backgroundColor($r('app.color.nishi_ios_orange'))
    .onClick(() => this.openCreditHistory())

    PocketActionButton({
      label: '申请学分认定（打开官方网页）',
      fill: true,
      active: !this.busy,
      onTap: () => this.openOfficial('学分认定')
    })

    if (pocketCreditTabs(this.creditOverview).length > 1) {
      Row({ space: 2 }) {
        ForEach(pocketCreditTabs(this.creditOverview), (tab: PocketCreditModuleTab) => {
          Button({ type: ButtonType.Normal }) {
            Text(tab.title).fontSize(13).fontWeight(tab.code === this.creditPuType ? 600 : 400)
              .fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center).width('100%').padding(5)
          }.layoutWeight(1).constraintSize({ minHeight: 32 }).borderRadius(8).padding(0)
            .backgroundColor(tab.code === this.creditPuType ? $r('app.color.nishi_ios_card') : Color.Transparent)
            .onClick(() => {
              if (tab.code !== this.creditPuType) {
                this.creditPuType = tab.code
                this.creditCategories = []
                this.load()
              }
            })
        }, (tab: PocketCreditModuleTab) => tab.code.toString() + ':' + (tab.code === this.creditPuType ? '1' : '0'))
      }.width('100%').padding(2).borderRadius(10).backgroundColor($r('app.color.nishi_ios_surface'))
    }

    TextInput({ text: this.creditQuery, placeholder: '请输入比赛、论文等关键词' })
      .width('100%').constraintSize({ minHeight: 40 }).fontSize(15).maxLength(60)
      .fontColor($r('app.color.nishi_ios_ink')).placeholderColor($r('app.color.nishi_ios_secondary'))
      .backgroundColor($r('app.color.nishi_ios_card')).borderRadius(10)
      .onChange((value: string) => { this.creditQuery = value })

    IOSSectionHeader({
      title: this.creditPuType === 2 ? '创新创业申请' : '申请加分',
      accessory: this.filteredCreditCategories().length > 0 ? this.filteredCreditCategories().length.toString() + ' 类' : ''
    })

    if (!this.busy && this.filteredCreditCategories().length === 0) {
      Column({ space: 8 }) {
        Text(this.creditQuery.trim().length > 0 ? '没有找到匹配项目' : '暂无可申请项目')
          .fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        Text(this.creditQuery.trim().length > 0 ? '试试换个关键词，例如「团学」「荣誉」「竞赛」。' : '下拉刷新重试，或直接打开上方网页申请。')
          .fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
      }.width('100%').padding(20).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    } else {
      ForEach(this.filteredCreditCategories(), (category: PocketCreditCategory) => {
        Column() {
          Row({ space: 8 }) {
            Text(category.name).fontSize(16).fontWeight(600).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
            Text(this.isCreditExpanded('c:' + category.id.toString()) ? '▾' : '›')
              .fontSize(16).fontColor($r('app.color.nishi_ios_tertiary'))
          }.width('100%').padding({ left: 16, right: 16, top: 14, bottom: 14 })
            .onClick(() => this.toggleCreditExpand('c:' + category.id.toString()))

          if (this.isCreditExpanded('c:' + category.id.toString())) {
            Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 16 })
            ForEach(category.children, (child: PocketCreditCategory) => {
              Column() {
                Row({ space: 8 }) {
                  Text(child.name).fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_secondary')).layoutWeight(1)
                  Text(this.isCreditExpanded('s:' + child.id.toString()) ? '▾' : '›')
                    .fontSize(14).fontColor($r('app.color.nishi_ios_tertiary'))
                }.width('100%').padding({ left: 16, right: 16, top: 10, bottom: 10 })
                  .backgroundColor($r('app.color.nishi_ios_surface'))
                  .onClick(() => this.toggleCreditExpand('s:' + child.id.toString()))
                if (this.isCreditExpanded('s:' + child.id.toString())) {
                  ForEach(child.forms, (entry: PocketCreditFormEntry, idx: number) => {
                    if (idx > 0) Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 24 })
                    Row({ space: 10 }) {
                      Column({ space: 2 }) {
                        Text(entry.name).fontSize(14).fontColor($r('app.color.nishi_ios_ink')).width('100%')
                        if (entry.subtitle.length > 0) {
                          Text(entry.subtitle).fontSize(12).fontColor($r('app.color.nishi_ios_secondary')).maxLines(2).width('100%')
                        }
                      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                      IOSStatusPill({ text: '去申请', tint: $r('app.color.nishi_ios_orange'), back: $r('app.color.nishi_ios_orange_soft') })
                    }.width('100%').padding({ left: 24, right: 16, top: 12, bottom: 12 })
                      .onClick(() => this.openOfficial('学分认定'))
                  }, (entry: PocketCreditFormEntry) => 'cf:' + entry.id.toString() + ':' + entry.name)
                }
              }.width('100%')
            }, (child: PocketCreditCategory) => 'sc:' + child.id.toString() + ':' +
              (this.isCreditExpanded('s:' + child.id.toString()) ? '1' : '0') + ':' + child.forms.length.toString())

            ForEach(category.forms, (entry: PocketCreditFormEntry, idx: number) => {
              if (idx > 0 || category.children.length > 0) {
                Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 16 })
              }
              Row({ space: 10 }) {
                Column({ space: 2 }) {
                  Text(entry.name).fontSize(14).fontColor($r('app.color.nishi_ios_ink')).width('100%')
                  if (entry.subtitle.length > 0) {
                    Text(entry.subtitle).fontSize(12).fontColor($r('app.color.nishi_ios_secondary')).maxLines(2).width('100%')
                  }
                }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                IOSStatusPill({ text: '去申请', tint: $r('app.color.nishi_ios_orange'), back: $r('app.color.nishi_ios_orange_soft') })
              }.width('100%').padding({ left: 16, right: 16, top: 12, bottom: 12 })
                .onClick(() => this.openOfficial('学分认定'))
            }, (entry: PocketCreditFormEntry) => 'f:' + entry.id.toString() + ':' + entry.name)
          }
        }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
      }, (category: PocketCreditCategory) =>
        'cat:' + category.id.toString() + ':' + (this.isCreditExpanded('c:' + category.id.toString()) ? '1' : '0') +
        ':' + this.creditQuery.trim() + ':' + category.forms.length.toString() + ':' + category.children.length.toString())
    }
  }

  @Builder
  private creditHistoryView() {
    Row({ space: 2 }) {
      ForEach(POCKET_CREDIT, (name: string, i: number) => {
        Button({ type: ButtonType.Normal }) {
          Text(name).fontSize(13).fontWeight(i === this.creditIndex ? 600 : 400)
            .fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center).width('100%').padding(5)
        }.layoutWeight(1).constraintSize({ minHeight: 32 }).borderRadius(8).padding(0)
          .backgroundColor(i === this.creditIndex ? $r('app.color.nishi_ios_card') : Color.Transparent)
          .onClick(() => {
            if (i !== this.creditIndex) {
              this.creditIndex = i
              this.creditRecords = []
              this.creditPage = 0
              this.creditMore = false
              this.load()
            }
          })
      }, (name: string, i: number) => name + ':' + (i === this.creditIndex ? '1' : '0'))
    }.width('100%').padding(2).borderRadius(10).backgroundColor($r('app.color.nishi_ios_surface'))

    if (!this.busy && !this.failed && this.creditRecords.length === 0) {
      Column({ space: 8 }) {
        Text('暂无' + (POCKET_CREDIT[this.creditIndex] ?? '') + '记录')
          .fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        Text('提交新的学分认定申请后，可在这里实时跟踪审核状态。')
          .fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
      }.width('100%').padding(24).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    } else {
      ForEach(this.creditRecords, (rec: PocketCreditRecord) => {
        PocketCreditRecordCard({
          record: rec,
          statusLabel: POCKET_CREDIT[this.creditIndex] ?? '待审核',
          creditLabel: pocketCreditLabel(this.creditOverview, rec.puType),
          allowsManage: this.creditIndex !== 1,
          busy: this.busy,
          onOpen: () => this.openCreditDetail(rec.id, rec.formId),
          onDelete: () => this.triggerDeleteCredit(rec)
        })
      }, (rec: PocketCreditRecord) =>
        [rec.id, rec.name, rec.credit, rec.rejectReason, this.creditIndex, this.busy ? '1' : '0'].join('|'))
      if (this.creditMore) {
        PocketActionButton({ label: '加载更多', fill: true, active: !this.busy, onTap: () => this.load(true) })
      } else if (this.creditRecords.length > 0) {
        Text('没有更多了').fontSize(12).fontColor($r('app.color.nishi_ios_tertiary')).width('100%').textAlign(TextAlign.Center)
      }
    }
  }

  @Builder
  private creditDetailView() {
    Column({ space: 8 }) {
      Row({ space: 8 }) {
        Text(this.creditDetail.name).fontSize(19).fontWeight(700).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
        IOSStatusPill({
          text: this.creditDetail.statusLabel,
          tint: this.creditDetail.statusCode === 2 ? $r('app.color.nishi_ios_green') :
            (this.creditDetail.statusCode === 3 ? $r('app.color.nishi_ios_red') : $r('app.color.nishi_ios_orange')),
          back: this.creditDetail.statusCode === 2 ? $r('app.color.nishi_ios_green_soft') :
            (this.creditDetail.statusCode === 3 ? $r('app.color.nishi_ios_red_soft') : $r('app.color.nishi_ios_orange_soft'))
        })
      }.width('100%').alignItems(VerticalAlign.Top)
      if (this.creditDetail.belongPath.length > 0) {
        Text('归属于：' + this.creditDetail.belongPath).fontSize(13).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
      }
      if (this.creditDetail.createdAt.length > 0) {
        Text('申请时间：' + this.creditDetail.createdAt).fontSize(13).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
      }
      if (this.creditDetail.semesterValue.length > 0) {
        Text(this.creditDetail.semesterLabel + '：' + this.creditDetail.semesterValue)
          .fontSize(13).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
      }
      if (this.creditDetail.ymName.length > 0) {
        Text('青马班：' + this.creditDetail.ymName).fontSize(13).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(16)
      .backgroundColor($r('app.color.nishi_ios_card'))

    if (this.creditDetail.fields.length > 0) {
      IOSSectionHeader({ title: '申请内容' })
      Column({ space: 10 }) {
        ForEach(this.creditDetail.fields, (field: PocketCreditDetailField, idx: number) => {
          if (idx > 0) Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
          Column({ space: 4 }) {
            Text(field.title).fontSize(13).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
            if (field.valueText.length > 0) {
              Text(field.valueText).fontSize(15).fontColor($r('app.color.nishi_ios_ink')).width('100%')
            }
            if (field.attachments.length > 0) {
              Text('附件：' + field.attachments.map((a: PocketCreditAttachment): string => a.name).join('、'))
                .fontSize(12).fontColor($r('app.color.nishi_ios_accent_ink')).width('100%')
            }
          }.width('100%').alignItems(HorizontalAlign.Start)
        }, (field: PocketCreditDetailField) => field.id + ':' + field.valueText)
      }.width('100%').padding(14).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    }

    if (this.creditDetail.auditSteps.length > 0) {
      IOSSectionHeader({ title: '审核进度' })
      Column({ space: 10 }) {
        ForEach(this.creditDetail.auditSteps, (step: PocketCreditAuditStep, idx: number) => {
          if (idx > 0) Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
          Column({ space: 4 }) {
            Row({ space: 8 }) {
              Text(step.stepName || step.auditorName || '审核环节').fontSize(15).fontWeight(600)
                .fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
              if (step.statusName.length > 0) {
                Text(step.statusName).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
              }
            }.width('100%')
            if (step.auditorName.length > 0 && step.stepName.length > 0) {
              Text('审核人：' + step.auditorName).fontSize(13).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
            }
            if (step.time.length > 0) {
              Text(step.time).fontSize(12).fontColor($r('app.color.nishi_ios_tertiary')).width('100%')
            }
            if (step.reason.length > 0) {
              Text('备注：' + step.reason).fontSize(13).fontColor($r('app.color.nishi_ios_red')).width('100%')
            }
          }.width('100%').alignItems(HorizontalAlign.Start)
        }, (step: PocketCreditAuditStep) => step.id + ':' + step.statusName + ':' + step.reason)
      }.width('100%').padding(14).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    }
  }

  @Builder
  private tribeDetailView() {
    Column({ space: 10 }) {
      Text(this.tribe.name).fontSize(21).fontWeight(700).fontColor($r('app.color.nishi_ios_ink')).width('100%')
      if (this.tribe.meta.length > 0) {
        Text(this.tribe.meta).fontSize(14).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
      }
      if (this.tribe.intro.length > 0) {
        Text(this.tribe.intro).fontSize(15).lineHeight(23).fontColor($r('app.color.nishi_ios_ink')).width('100%')
      }
      PocketActionButton({
        label: this.tribe.action || '申请加入',
        primary: true,
        fill: true,
        destructive: this.tribe.action === '退出部落',
        active: !this.busy && this.tribe.action.length > 0,
        onTap: () => this.trigger(this.tribe.action)
      })
    }.width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(16)
      .backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private confirmView() {
    Column({ space: 12 }) {
      IOSSectionHeader({ title: this.eventTitle() })

      if (this.event === 'scan') {
        Column({ space: 10 }) {
          Row({ space: 10 }) {
            Text('代签活动').fontSize(14).fontColor($r('app.color.nishi_ios_secondary')).width(68)
            Column({ space: 2 }) {
              Text(this.scanConfirmName || '未选择活动').fontSize(15).fontWeight(600)
                .fontColor($r('app.color.nishi_ios_ink')).width('100%')
              if (this.scanConfirmMeta.length > 0) {
                Text(this.scanConfirmMeta).fontSize(12).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
              }
            }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          }.width('100%').alignItems(VerticalAlign.Top)
          Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
          Row({ space: 10 }) {
            Text('操作环节').fontSize(14).fontColor($r('app.color.nishi_ios_secondary')).width(68)
            IOSStatusPill({
              text: this.scanConfirmOut ? '签退' : '签到',
              tint: this.scanConfirmOut ? $r('app.color.nishi_ios_orange') : $r('app.color.nishi_ios_green'),
              back: this.scanConfirmOut ? $r('app.color.nishi_ios_orange_soft') : $r('app.color.nishi_ios_green_soft')
            })
          }.width('100%')
          Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
          Row({ space: 10 }) {
            Text('代签同学').fontSize(14).fontColor($r('app.color.nishi_ios_secondary')).width(68)
            Text((this.scan.name || '同学') + ' · UID ' + this.scan.uid)
              .fontSize(15).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
          }.width('100%')
        }.width('100%').padding(12).borderRadius(12).backgroundColor($r('app.color.nishi_ios_surface'))
      } else if (this.event === 'deleteCredit') {
        Text('确定删除「' + this.pendingDeleteCreditName + '」？删除后将无法找回该条申请数据。')
          .fontSize(14).lineHeight(20).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
      } else {
        Text(this.tribe.name || this.detail.name)
          .fontSize(15).fontWeight(600).fontColor($r('app.color.nishi_ios_ink')).width('100%')
      }

      if (this.event === 'signIn' || this.event === 'signOut') {
        Row({ space: 2 }) {
          ForEach(['signIn', 'signOut'], (kind: string) => {
            Button({ type: ButtonType.Normal }) {
              Text(kind === 'signIn' ? '签到' : '签退').fontSize(13)
                .fontWeight(this.event === kind ? 600 : 400)
                .fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center).width('100%').padding(6)
            }.layoutWeight(1).borderRadius(8).padding(0)
              .backgroundColor(this.event === kind ? $r('app.color.nishi_ios_card') : Color.Transparent)
              .onClick(() => { this.event = kind })
          }, (kind: string) => kind + ':' + (this.event === kind ? '1' : '0'))
        }.width('100%').padding(2).borderRadius(10).backgroundColor($r('app.color.nishi_ios_surface'))
      }

      if (this.event === 'evaluate') {
        Row({ space: 10 }) {
          Rating({ rating: this.rating }).stars(5).stepSize(1).onChange((value: number) => { this.rating = value })
          Text(this.rating.toString() + ' 星').fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
        }.width('100%')
      }

      if (this.event === 'cancel_apply' || this.event === 'signIn' || this.event === 'signOut' || this.event === 'evaluate') {
        TextArea({
          text: this.input,
          placeholder: this.event === 'cancel_apply' ? '请输入取消原因' :
            (this.event === 'evaluate' ? '请输入评价内容' : '请填写签到地点（服务器只保存这段文字）')
        }).height(100).maxLength(500)
          .backgroundColor($r('app.color.nishi_ios_surface')).fontColor($r('app.color.nishi_ios_ink'))
          .borderRadius(10).onChange((text: string) => { this.input = text })
      }

      Row({ space: 10 }) {
        Column() {
          PocketActionButton({ label: '取消', fill: true, active: !this.busy, onTap: () => this.goBack() })
        }.layoutWeight(1)
        Column() {
          PocketActionButton({
            label: '确认' + this.actionLabel(),
            primary: true,
            fill: true,
            destructive: this.event === 'cancel' || this.event === 'cancel_apply' || this.event === 'deleteCredit' || this.event === '退出部落',
            accentColor: this.event === 'signIn' || (this.event === 'scan' && !this.scanConfirmOut) ?
              $r('app.color.nishi_ios_green') : $r('app.color.nishi_ios_accent'),
            active: !this.busy &&
              (this.event !== 'signIn' && this.event !== 'signOut' ? true : this.input.trim().length > 0) &&
              (this.event !== 'scan' ? true : (this.scanConfirmId > 0 && this.selectedId === this.scanConfirmId && this.scan.uid.length > 0)),
            onTap: () => this.submit()
          })
        }.layoutWeight(1)
      }.width('100%')
    }.width('100%').padding(16).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private pageBody() {
    if (this.event) this.confirmView()
    else if (this.linkOpen) this.linkPromptView()
    else if (this.subpage) {
      this.entryListView()
      if (this.infoMore) {
        PocketActionButton({ label: '加载更多', fill: true, active: !this.busy, onTap: () => this.showInfo(this.subpage, true) })
      }
    } else if (this.creditDetail.id > 0) this.creditDetailView()
    else if (this.detail.id) this.detailView()
    else if (this.tribe.id) this.tribeDetailView()
    else if (!this.section && this.tab === 1) this.mineHome()
    else if (this.section === '扫码签到') this.scanView()
    else if (this.section === '学分认定') {
      if (this.creditMode === 'history') this.creditHistoryView()
      else this.creditHomeView()
    } else {
      if (this.section === '消息' || this.section === '二课部落') {
        if (this.section === '二课部落') this.searchField()
        this.entryListView()
      } else {
        if (this.section === '活动日历') this.calendarView()
        this.activityHome()
      }
      if (this.more) {
        PocketActionButton({
          label: !this.section ? '加载更多活动' : '加载更多',
          fill: true,
          active: !this.busy,
          onTap: () => this.load(true)
        })
      }
    }
  }

  private refresh(): void {
    if (this.busy || this.event || this.linkOpen) return
    this.refreshing = true
    if (this.subpage) this.showInfo(this.subpage)
    else if (this.creditDetail.id > 0) this.openCreditDetail(this.creditDetail.id, this.creditDetail.formId)
    else if (this.detail.id) this.showDetail(this.detail.id)
    else if (this.tribe.id) this.showDetail(this.tribe.id, true)
    else this.load()
  }

  build() {
    Column() {
      Stack({ alignContent: Alignment.End }) {
        IOSInlineNavigationBar({
          title: this.title(),
          backLabel: '返回',
          showRefresh: this.canShowTopRefresh(),
          refreshing: this.busy,
          refreshReady: !this.busy,
          onBack: () => this.goBack(),
          onRefresh: () => this.refresh()
        })
        if (this.atRoot()) {
          Row() {
            Button('链接').fontSize(15).fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
              .accessibilityText('通过链接打开活动').padding(6).height(44).onClick(() => this.openLinkPrompt())
            Button('退出').fontSize(15).fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
              .padding(6).height(44).onClick(() => this.onLogout(''))
          }.padding({ right: 10 })
        }
      }.width('100%')
      if (this.atRoot()) {
        Column() { this.segment() }.width('100%').padding({ left: 16, right: 16, top: 8, bottom: 8 })
      }
      if (this.message) {
        Text(this.message).width('100%').fontSize(14).lineHeight(20).padding(12)
          .fontColor(this.failed ? $r('app.color.nishi_ios_red') : $r('app.color.nishi_ios_green'))
          .backgroundColor(this.failed ? $r('app.color.nishi_ios_red_soft') : $r('app.color.nishi_ios_green_soft'))
      }
      if (this.busy && !this.refreshing) LoadingProgress().width(26).height(26)
      Refresh({ refreshing: this.refreshing }) {
        Scroll() {
          Column({ space: 14 }) {
            this.pageBody()
          }.width('100%').constraintSize({ maxWidth: 650 }).alignItems(HorizontalAlign.Start)
            .padding({ left: 16, right: 16, top: 6, bottom: 24 })
        }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').height('100%').align(Alignment.Top).scrollBar(BarState.Off)
      }.width('100%').layoutWeight(1).onRefreshing(() => this.refresh())
      if (this.detail.id > 0 && !this.event && !this.linkOpen && !this.subpage) {
        this.detailStickyBar()
      }
    }.width('100%').layoutWeight(1).backgroundColor($r('app.color.nishi_ios_canvas'))
  }
}
