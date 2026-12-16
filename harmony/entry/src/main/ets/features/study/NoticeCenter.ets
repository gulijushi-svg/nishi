import { common } from '@kit.AbilityKit'
import { AcademicData, AcademicRecord, schoolClock, schoolTerm } from './AcademicData'
import { AcademicBook, findSet, markCoursework, markNotice, replaceSet } from './AcademicBook'
import { DEMO_OWNER, readAcademics, saveAcademics } from './AcademicStore'
import { CourseChange, Coursework, courseChanges, coursework } from './LearningParser'
import { matchesNotice } from './ParityRoutes'
import { XUEXITONG_SESSION_EXPIRED, xuexitongHelp } from './XuexitongClient'
import { IOSIconBadge, IOSInlineNavigationBar, IOSStatusPill } from '../../ui/ios/IOSVisuals'

/** SwiftUI NoticesEntryView + NoticeDetailView over the local, account-scoped notice model. */
@Component
export struct NoticeCenter {
  @StorageProp('nishiXuexitongIdentity') @Watch('reload') realOwner: string = ''
  @StorageProp('nishiXuexitongConnected') @Watch('reload') realConnected: boolean = false
  @StorageProp('nishiAcademicRevision') @Watch('revisionChanged') revision: number = 0
  @StorageProp('nishiNoticeDetailBack') @Watch('closeDetail') detailBackSignal: number = 0
  @StorageProp('nishiFontScale') private textScale: number = 1
  @StorageProp('nishiDemoMode') @Watch('reload') demo: boolean = false
  onClose: () => void = () => {}
  onConnect: () => void = () => {}
  onOpenLearning: (() => void) | undefined = undefined
  onApplyChange: ((change: CourseChange) => void) | undefined = undefined
  loadNotices: (() => Promise<AcademicData>) | undefined = undefined

  @State private book: AcademicBook = new AcademicBook()
  @State private tab: string = '待办'
  @State private filter: string = '全部'
  @State private query: string = ''
  @State @Watch('publishDetailOpen') private detailKey: string = ''
  @State private detailFound: boolean = false
  @State private detailRow: AcademicRecord = new AcademicRecord()
  @State private refreshing: boolean = false
  @State private message: string = ''
  @State private copied: AcademicData = new AcademicData()
  @State private activeRows: AcademicRecord[] = []
  private allTasks: Coursework[] = []
  private allChanges: CourseChange[] = []
  @State private noticeRows: AcademicRecord[] = []
  @State private todoRows: Coursework[] = []
  @State private changeRows: CourseChange[] = []
  @State private numberUnread: number = 0
  @State private goodReadCount: number = 0
  @State private shown: number = 40
  @State private tick: number = 0
  private scanner: number = -1
  private alive: boolean = false
  private serial: number = 0

  aboutToAppear(): void {
    this.alive = true
    this.reload()
    this.scanner = setInterval(() => { this.tick++; this.rebuild() }, 60000)
  }

  aboutToDisappear(): void {
    this.alive = false
    this.serial++
    if (this.scanner >= 0) clearInterval(this.scanner)
    AppStorage.setOrCreate<boolean>('nishiNoticeDetailOpen', false)
  }

  private owner(): string { return this.demo ? DEMO_OWNER : this.realOwner }
  private connected(): boolean { return !this.demo && this.realConnected }

  private async reload(): Promise<void> {
    const ticket: number = ++this.serial
    this.book = new AcademicBook()
    this.copied = new AcademicData()
    this.refreshing = false
    this.detailKey = ''
    this.detailFound = false
    this.message = ''
    this.rebuild()
    if (!this.alive || this.owner() === '') return
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    try {
      const cache: AcademicBook = await readAcademics(ctx, this.owner())
      if (!this.alive || ticket !== this.serial) return
      this.applyBook(cache)
    } catch {
      if (!this.alive || ticket !== this.serial) return
      this.message = '本地通知暂不可读，原有记录未改动'
    }
    // Connected + provider loader: opening the notice center performs one real refresh.
    if (this.alive && ticket === this.serial && this.connected() && this.loadNotices !== undefined && this.owner() !== '') {
      await this.refreshNotices()
    }
  }

  private async revisionChanged(): Promise<void> {
    if (this.refreshing || !this.alive || this.owner() === '') return
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    const ticket: number = ++this.serial
    try {
      const cache: AcademicBook = await readAcademics(ctx, this.owner())
      if (!this.alive || ticket !== this.serial) return
      this.applyBook(cache)
    } catch {
      if (this.alive && ticket === this.serial) this.message = '本地通知暂不可读，未改动已有记录'
    }
  }

  private applyBook(cache: AcademicBook): void {
    this.book = cache
    this.copied = findSet(cache, 'notices', schoolTerm()) ?? new AcademicData()
    this.rebuild()
  }

  private category(row: AcademicRecord): string {
    // Server categories are already mapped by LearningParser; attachment alone
    // is never used to turn a plain alert into a submit/attendance action.
    if (/签到/.test(row.category)) return '签到'
    if (/作业|测验|考试/.test(row.category)) return '作业/测验'
    if (/课程公告|公告/.test(row.category)) return '课程公告'
    return row.category
  }

  private publishDetailOpen(): void {
    AppStorage.setOrCreate<boolean>('nishiNoticeDetailOpen', this.alive && this.detailKey !== '')
  }

  private syncDetail(): void {
    if (this.detailKey === '') {
      this.detailFound = false
      this.detailRow = new AcademicRecord()
      return
    }
    const found: AcademicRecord | undefined = this.copied.rows.find((item: AcademicRecord): boolean => item.key === this.detailKey)
    if (found === undefined) {
      this.detailFound = false
      this.detailRow = new AcademicRecord()
      return
    }
    this.detailFound = true
    this.detailRow = found
  }

  private rebuild(): void {
    this.activeRows = this.copied.rows.filter((row: AcademicRecord): boolean => !row.archived)
    this.numberUnread = this.activeRows.filter((row: AcademicRecord): boolean => row.unread).length
    this.goodReadCount = this.activeRows.length - this.numberUnread
    this.allTasks = coursework(this.activeRows)
    this.allChanges = courseChanges(this.activeRows)
    this.project()
    this.syncDetail()
  }

  private project(): void {
    this.todoRows = this.allTasks
      .filter((row: Coursework): boolean => matchesNotice([row.title, row.course, row.status, row.latest.detail], this.query))
      .sort((a: Coursework, b: Coursework): number => Number(this.done(a.key)) - Number(this.done(b.key)))
    this.changeRows = this.allChanges.filter((row: CourseChange): boolean =>
      matchesNotice([row.kind, row.course, row.date, row.place, row.original.title, row.original.detail], this.query))
    this.noticeRows = this.copied.rows.filter((row: AcademicRecord): boolean => {
      if ((this.filter === '归档') !== row.archived) return false
      if (this.filter === '未读' && !row.unread) return false
      if (!['全部', '归档', '未读'].includes(this.filter) && this.category(row) !== this.filter) return false
      return matchesNotice([row.title, row.detail, row.course, row.owner, row.category, row.attachment], this.query)
    })
  }

  private done(key: string): boolean {
    return (this.book.doneTaskKeys ?? []).includes(key)
  }

  private async updateLocal(key: string, action: string): Promise<void> {
    if (this.refreshing || this.owner() === '') return
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    const owner: string = this.owner()
    const ticket: number = ++this.serial
    this.refreshing = true
    this.message = ''
    try {
      const next: AcademicBook = action === 'complete' || action === 'reopen' ?
        markCoursework(this.book, key, action === 'complete') : markNotice(this.book, 'notices', key, action)
      const stored: AcademicBook = await saveAcademics(ctx, next, owner)
      if (this.alive && ticket === this.serial && owner === this.owner()) this.applyBook(stored)
    } catch {
      if (this.alive && ticket === this.serial) this.message = '未能更新本地通知，请稍后重试'
    } finally {
      if (this.alive && ticket === this.serial) this.refreshing = false
    }
  }

  private toggleArchive(row: AcademicRecord): void {
    this.updateLocal(row.key, row.archived ? 'restore' : 'archive')
  }

  private toggleRead(row: AcademicRecord): void {
    this.updateLocal(row.key, row.unread ? 'read' : 'unread')
  }

  private async refreshNotices(): Promise<void> {
    if (this.refreshing || !this.connected() || this.loadNotices === undefined || this.owner() === '') return
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    const owner: string = this.owner()
    const ticket: number = ++this.serial
    this.refreshing = true
    this.message = ''
    try {
      const data: AcademicData = await this.loadNotices()
      if (data.kind !== 'notices') throw new Error('WRONG_NOTICE_KIND')
      if (!this.alive || ticket !== this.serial || owner !== this.owner()) return
      const cache: AcademicBook = await readAcademics(ctx, owner)
      if (!this.alive || ticket !== this.serial || owner !== this.owner()) return
      const next: AcademicBook = await saveAcademics(ctx, replaceSet(cache, data, true), owner)
      if (this.alive && ticket === this.serial && owner === this.owner()) this.applyBook(next)
    } catch (failure) {
      if (this.alive && ticket === this.serial) {
        const code: string = failure instanceof Error ? failure.message : ''
        this.message = code === 'SESSION_CHANGED' || code === 'SESSION_REQUIRED' || code === XUEXITONG_SESSION_EXPIRED ?
          '学习通登录已失效，请重新连接' :
          code.startsWith('XUEXITONG_') ? xuexitongHelp(code) : '暂时无法刷新通知，原有通知仍可查看'
      }
    } finally {
      if (this.alive && ticket === this.serial) this.refreshing = false
    }
  }

  /** Push iOS-style NoticeDetailView while preserving current tab, filter, and search state. */
  private openRaw(key: string): void {
    if (key === '') return
    this.message = ''
    this.detailKey = key
    this.syncDetail()
    if (this.detailFound && this.detailRow.unread) {
      this.updateLocal(key, 'read')
    }
  }

  private closeDetail(): void {
    if (this.detailKey === '') return
    this.message = ''
    this.detailKey = ''
    this.detailFound = false
    this.detailRow = new AcademicRecord()
  }

  private async openLearning(): Promise<void> {
    if (this.demo) { this.message = '离线演示模式下无法打开学习通'; return }
    if (this.onOpenLearning !== undefined) { this.onOpenLearning(); return }
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    try {
      // Exact official fallback used by Android's XuexitongLauncher.
      await (ctx as common.UIAbilityContext).openLink('https://notice.chaoxing.com/pc/notice/myNotice')
    } catch {
      if (this.alive) this.message = '暂时无法打开学习通'
    }
  }

  private age(): string {
    if (this.tick >= 0 && this.copied.received > 0) {
      const mins: number = Math.max(0, Math.floor((Date.now() - this.copied.received) / 60000))
      if (mins < 1) return '刚刚刷新'
      if (mins < 60) return mins + '分钟前刷新'
      if (mins < 1440) return Math.floor(mins / 60) + '小时前刷新'
      return Math.floor(mins / 1440) + '天前刷新'
    }
    return '刷新'
  }

  private changeTint(kind: string): Resource {
    if (kind === '停课') return $r('app.color.nishi_ios_red')
    if (kind === '互调') return $r('app.color.nishi_ios_indigo')
    if (kind === '调课') return $r('app.color.nishi_ios_orange')
    return $r('app.color.nishi_ios_teal')
  }

  private changeBack(kind: string): Resource {
    if (kind === '停课') return $r('app.color.nishi_ios_red_soft')
    if (kind === '互调') return $r('app.color.nishi_ios_indigo_soft')
    if (kind === '调课') return $r('app.color.nishi_ios_orange_soft')
    return $r('app.color.nishi_ios_teal_soft')
  }

  private changeSummary(row: CourseChange): string {
    const parts: string[] = []
    if (row.date !== '') parts.push(row.date)
    if (row.start > 0 && row.end >= row.start) parts.push('第' + row.start + '–' + row.end + '节')
    if (row.place !== '') parts.push(row.place)
    return parts.join(' · ')
  }

  private attachmentMeta(row: AcademicRecord): string {
    const parts: string[] = []
    if (row.taskKind === 'work') parts.push('作业')
    else if (row.taskKind === 'exam') parts.push('考试')
    if (row.course !== '') parts.push(row.course)
    parts.push('请在学习通官方页面查看附件')
    return parts.join(' · ')
  }

  @Builder
  private smallAction(label: string, action: () => void) {
    Button(label).constraintSize({ minHeight: 40 }).fontSize(13).borderRadius(12).fontWeight(600)
      .backgroundColor($r('app.color.nishi_ios_accent_soft')).fontColor($r('app.color.nishi_ios_accent_ink'))
      .enabled(!this.refreshing).onClick(action)
  }

  @Builder
  private noticeTab(state: string, label: string) {
    Button({ type: ButtonType.Normal }) {
      Text(label).width('100%').constraintSize({ minHeight: this.textScale >= 1.4 ? 38 : 28 }).borderRadius(8).fontSize(13)
        .fontWeight(this.tab === state ? 600 : 400).fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center)
        .backgroundColor(this.tab === state ? $r('app.color.nishi_ios_card') : Color.Transparent)
    }.layoutWeight(1).constraintSize({ minHeight: this.textScale >= 1.4 ? 52 : 44 }).backgroundColor(Color.Transparent).padding(0)
      .accessibilityText(label + (this.tab === state ? '，已选中' : ''))
      .onClick(() => { this.tab = state; this.shown = 40; this.project() })
  }

  @Builder
  private noticeSegments() {
    Stack({ alignContent: Alignment.Center }) {
      Row().width('100%').height(this.textScale >= 1.4 ? 42 : 32).borderRadius(10)
        .backgroundColor($r('app.color.nishi_ios_surface')).accessibilityLevel('no')
      Row({ space: 2 }) {
        this.noticeTab('待办', '待办')
        this.noticeTab('课表异动', '异动')
        this.noticeTab('通知原文', '通知')
      }.width('100%').padding({ left: 2, right: 2 })
    }.width('100%')
  }

  private taskPhase(row: Coursework): string {
    if (this.done(row.key)) return '已完成'
    return row.status === '已截止' ? '已截止' : '待完成'
  }

  private taskRows(phase: string): Coursework[] {
    return this.todoRows.slice(0, this.shown).filter((row: Coursework): boolean => this.taskPhase(row) === phase)
  }

  @Builder
  private taskTags(row: Coursework) {
    IOSStatusPill({ text: row.kind === 'exam' ? '考试' : '作业',
      tint: $r('app.color.nishi_ios_accent_ink'), back: $r('app.color.nishi_ios_accent_soft') })
    if (row.status === '24 小时内截止' && !this.done(row.key)) {
      IOSStatusPill({ text: '即将截止', tint: $r('app.color.nishi_ios_red'), back: $r('app.color.nishi_ios_red_soft') })
    }
    if (row.notSubmitted && !this.done(row.key)) {
      IOSStatusPill({ text: '未提交', tint: $r('app.color.nishi_ios_orange'), back: $r('app.color.nishi_ios_orange_soft') })
    }
  }

  @Builder
  private taskToggle(row: Coursework) {
    Button({ type: ButtonType.Circle }) {
      Stack() {
        if (this.done(row.key)) Text('✓').fontSize(14).fontWeight(700).fontColor(Color.White)
      }.width(23).height(23).borderRadius(12).border({ width: 1.5,
        color: this.done(row.key) ? $r('app.color.nishi_ios_green') : $r('app.color.nishi_ios_secondary') })
        .backgroundColor(this.done(row.key) ? $r('app.color.nishi_ios_green') : Color.Transparent)
    }.width(44).height(44).padding(0).backgroundColor(Color.Transparent)
      .accessibilityText(this.done(row.key) ? '标为未完成' : '标为已完成')
      .enabled(!this.refreshing && this.owner() !== '')
      .onClick(() => this.updateLocal(row.key, this.done(row.key) ? 'reopen' : 'complete'))
  }

  @Builder
  private taskCard(row: Coursework) {
    Row({ space: 5 }) {
      this.taskToggle(row)
      Row({ space: 10 }) {
        Column({ space: 6 }) {
          if (this.textScale >= 1.4) {
            Column({ space: 4 }) { this.taskTags(row) }.alignItems(HorizontalAlign.Start)
          } else {
            Row({ space: 6 }) { this.taskTags(row) }
          }
          Text(row.title).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
            .decoration({ type: this.done(row.key) ? TextDecorationType.LineThrough : TextDecorationType.None })
          Text(row.course || '未注明课程').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
          Text(row.deadline > 0 ? (row.estimated ? '约 ' : '') + schoolClock(row.deadline).slice(5) : '未注明截止')
            .fontSize(11).fontColor($r('app.color.nishi_ios_secondary'))
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        Image($r('app.media.nishi_ios_arrow')).width(14).height(14).accessibilityLevel('no')
      }.layoutWeight(1).focusable(true).accessibilityGroup(true).accessibilityDescription('查看通知详情')
        .onClick(() => this.openRaw(row.latest.key))
    }.width('100%').alignItems(VerticalAlign.Top).padding({ left: 8, right: 16, top: 9, bottom: 9 })
  }

  @Builder
  private taskGroup(label: string) {
    if (this.taskRows(label).length > 0) {
      Text(label + ' ' + this.taskRows(label).length).fontSize(13).fontColor($r('app.color.nishi_ios_secondary')).padding({ left: 14 })
      Column() {
        ForEach(this.taskRows(label), (row: Coursework, index: number) => {
          this.taskCard(row)
          if (index < this.taskRows(label).length - 1) Divider().strokeWidth(0.5)
            .color($r('app.color.nishi_ios_line')).margin({ left: 57 })
        }, (row: Coursework): string => row.key + ':' + this.book.revision + ':' + (this.done(row.key) ? '1' : '0') + ':' + this.tick)
      }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    }
  }

  @Builder
  private noticeChangeCard(row: CourseChange) {
    Column({ space: 7 }) {
      Row({ space: 6 }) {
        IOSStatusPill({ text: row.kind, tint: this.changeTint(row.kind), back: this.changeBack(row.kind) })
        if (row.date !== '' && row.start > 0 && row.end >= row.start) {
          IOSStatusPill({ text: '含目标节次', tint: $r('app.color.nishi_ios_teal'), back: $r('app.color.nishi_ios_teal_soft') })
        }
        Blank().layoutWeight(1)
        Text(row.original.time || schoolClock(row.original.publishedAt))
          .fontSize(11).fontColor($r('app.color.nishi_ios_secondary'))
      }.width('100%')
      Row({ space: 8 }) {
        Column({ space: 5 }) {
          Text(row.course || '未识别课程').fontSize(16).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
          if (this.changeSummary(row) !== '') {
            Text(this.changeSummary(row)).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
          }
          if (row.original.detail !== '') {
            Text(row.original.detail).fontSize(13).lineHeight(19).maxLines(3).textOverflow({ overflow: TextOverflow.Ellipsis })
              .fontColor($r('app.color.nishi_ios_secondary'))
          }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        Image($r('app.media.nishi_ios_arrow')).width(14).height(14).accessibilityLevel('no')
      }.width('100%').onClick(() => this.openRaw(row.original.key))
      Row({ space: 8 }) {
        this.smallAction('查看原文', () => this.openRaw(row.original.key))
        if (this.onApplyChange !== undefined && row.date !== '' && row.start > 0 && row.end >= row.start) {
          this.smallAction('改课表', () => { if (this.onApplyChange !== undefined) this.onApplyChange(row) })
        }
      }
    }.width('100%').padding(14).alignItems(HorizontalAlign.Start)
      .backgroundColor($r('app.color.nishi_ios_card')).borderRadius(16)
  }

  @Builder
  private rawNotice(row: AcademicRecord) {
    Row({ space: 10 }) {
      Column({ space: 6 }) {
        Row({ space: 6 }) {
          if (row.unread && !row.archived) {
            Row().width(8).height(8).borderRadius(4).backgroundColor($r('app.color.nishi_ios_red')).accessibilityLevel('no')
          }
          IOSStatusPill({ text: row.category || this.category(row) || '通知',
            tint: $r('app.color.nishi_ios_accent_ink'), back: $r('app.color.nishi_ios_accent_soft') })
          Blank().layoutWeight(1)
          Text(row.time || schoolClock(row.publishedAt)).fontSize(11).fontColor($r('app.color.nishi_ios_secondary'))
        }.width('100%')
        Text(row.title).fontSize(15).fontWeight(600)
          .fontColor(row.unread && !row.archived ? $r('app.color.nishi_ios_ink') : $r('app.color.nishi_ios_secondary'))
        if (row.detail !== '') {
          Text(row.detail).fontSize(13).lineHeight(18).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
            .fontColor($r('app.color.nishi_ios_secondary'))
        }
        if (row.owner !== '' || row.attachment !== '') {
          Row({ space: 8 }) {
            if (row.owner !== '') {
              Text(row.owner).fontSize(11).fontColor($r('app.color.nishi_ios_tertiary'))
            }
            if (row.attachment !== '') {
              Text('附件：' + row.attachment).fontSize(11).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                .fontColor($r('app.color.nishi_ios_tertiary')).layoutWeight(1)
            }
          }.width('100%')
        }
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Image($r('app.media.nishi_ios_arrow')).width(14).height(14).accessibilityLevel('no')
    }.width('100%').padding({ left: 16, right: 14, top: 12, bottom: 12 })
      .focusable(true).accessibilityGroup(true).accessibilityDescription('查看通知详情')
      .onClick(() => this.openRaw(row.key))
  }

  @Builder
  private noticeDetail() {
    Column() {
      IOSInlineNavigationBar({ title: '通知详情', backLabel: '返回学习通通知', onBack: () => this.closeDetail() })
      Scroll() {
        Column({ space: 14 }) {
          if (this.message !== '') {
            Text(this.message).fontSize(13).fontColor($r('app.color.nishi_ios_orange'))
              .width('100%').padding(10).borderRadius(12).backgroundColor($r('app.color.nishi_ios_orange_soft'))
          }
          if (!this.detailFound) {
            this.empty('通知不可用', '这条通知已不在当前缓存中。', $r('app.media.nishi_ios_notice'))
            Button('返回通知列表').width('100%').constraintSize({ minHeight: 44 }).fontSize(15).borderRadius(12)
              .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor($r('app.color.nishi_ios_accent_soft'))
              .onClick(() => this.closeDetail())
          } else {
            Column({ space: 8 }) {
              Row({ space: 6 }) {
                IOSStatusPill({ text: this.detailRow.category || '通知',
                  tint: $r('app.color.nishi_ios_accent_ink'), back: $r('app.color.nishi_ios_accent_soft') })
                if (this.detailRow.unread && !this.detailRow.archived) {
                  IOSStatusPill({ text: '未读', tint: $r('app.color.nishi_ios_red'), back: $r('app.color.nishi_ios_red_soft') })
                }
                if (this.detailRow.archived) {
                  IOSStatusPill({ text: '已归档', tint: $r('app.color.nishi_ios_indigo'), back: $r('app.color.nishi_ios_indigo_soft') })
                }
              }
              Text(this.detailRow.title).fontSize(20).fontWeight(FontWeight.Bold)
                .fontColor($r('app.color.nishi_ios_ink')).copyOption(CopyOptions.InApp)
              if (this.detailRow.owner !== '' || this.detailRow.time !== '' || this.detailRow.publishedAt > 0) {
                Row({ space: 10 }) {
                  if (this.detailRow.owner !== '') {
                    Text(this.detailRow.owner).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
                  }
                  if (this.detailRow.time !== '' || this.detailRow.publishedAt > 0) {
                    Text(this.detailRow.time || schoolClock(this.detailRow.publishedAt))
                      .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
                  }
                }
              }
            }.width('100%').padding(16).alignItems(HorizontalAlign.Start)
              .borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))

            Column({ space: 8 }) {
              Text('正文').fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
              Text(this.detailRow.detail !== '' ? this.detailRow.detail : '这条通知没有正文。')
                .fontSize(16).lineHeight(24).fontColor($r('app.color.nishi_ios_ink'))
                .copyOption(CopyOptions.InApp).width('100%')
            }.width('100%').padding(16).alignItems(HorizontalAlign.Start)
              .borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))

            Column({ space: 10 }) {
              Text('附件').fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
              if (this.detailRow.attachment === '') {
                Text('没有附件').fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
              } else {
                Row({ space: 12 }) {
                  IOSIconBadge({
                    icon: this.detailRow.taskKind === 'work' ? $r('app.media.nishi_ios_pencil') : $r('app.media.nishi_ios_file'),
                    tint: $r('app.color.nishi_ios_indigo'), back: $r('app.color.nishi_ios_indigo_soft'), badgeSize: 34
                  })
                  Column({ space: 3 }) {
                    Text(this.detailRow.attachment).fontSize(15).fontWeight(600)
                      .fontColor($r('app.color.nishi_ios_ink')).copyOption(CopyOptions.InApp)
                    Text(this.attachmentMeta(this.detailRow)).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
                  }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                }.width('100%')
                Button('在学习通查看附件').width('100%').constraintSize({ minHeight: 42 }).fontSize(14).fontWeight(600)
                  .borderRadius(12).backgroundColor($r('app.color.nishi_ios_accent_soft'))
                  .fontColor($r('app.color.nishi_ios_accent_ink')).onClick(() => this.openLearning())
              }
            }.width('100%').padding(16).alignItems(HorizontalAlign.Start)
              .borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))

            Row({ space: 10 }) {
              Button(this.detailRow.unread ? '标为已读' : '标为未读')
                .layoutWeight(1).constraintSize({ minHeight: 44 }).fontSize(14).fontWeight(600).borderRadius(12)
                .backgroundColor($r('app.color.nishi_ios_card')).fontColor($r('app.color.nishi_ios_accent_ink'))
                .enabled(!this.refreshing && this.owner() !== '')
                .onClick(() => this.toggleRead(this.detailRow))
              Button(this.detailRow.archived ? '取消归档' : '归档')
                .layoutWeight(1).constraintSize({ minHeight: 44 }).fontSize(14).fontWeight(600).borderRadius(12)
                .backgroundColor($r('app.color.nishi_ios_card')).fontColor($r('app.color.nishi_ios_indigo'))
                .enabled(!this.refreshing && this.owner() !== '')
                .onClick(() => this.toggleArchive(this.detailRow))
            }.width('100%')

            Button('打开学习通').width('100%').constraintSize({ minHeight: 44 }).fontSize(14).fontWeight(600).borderRadius(12)
              .backgroundColor($r('app.color.nishi_ios_surface')).fontColor($r('app.color.nishi_ios_ink'))
              .onClick(() => this.openLearning())
          }
        }.width('100%').constraintSize({ maxWidth: 650 }).alignItems(HorizontalAlign.Start)
          .padding({ left: 16, right: 16, top: 8, bottom: 28 })
      }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).layoutWeight(1).width('100%').align(Alignment.Top).scrollBar(BarState.Off)
    }.width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
  }

  @Builder
  private empty(title: string, hint: string, icon: Resource) {
    Column({ space: 8 }) {
      IOSIconBadge({ icon: icon, tint: $r('app.color.nishi_ios_accent_ink'),
        back: $r('app.color.nishi_ios_accent_soft'), badgeSize: 42 })
      Text(title).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        .textAlign(TextAlign.Center)
      Text(hint).fontSize(14).fontColor($r('app.color.nishi_ios_secondary')).textAlign(TextAlign.Center)
    }.width('100%').padding({ left: 16, right: 16, top: 18, bottom: 18 })
      .borderRadius(16).backgroundColor($r('app.color.nishi_ios_card')).accessibilityGroup(true)
  }

  @Builder
  private noticeContent() {
    if (!this.demo && !this.connected() && this.copied.kind === '') {
      this.empty('还没有连接学习通', this.loadNotices === undefined ? '当前版本暂未接通学习通通知。' :
        '连接后可查看待办、课表异动与通知。', $r('app.media.nishi_ios_notice'))
      Button(this.loadNotices === undefined ? '查看学习通账户' : '连接学习通').width('100%')
        .constraintSize({ minHeight: 44 }).fontSize(15).borderRadius(10)
        .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor($r('app.color.nishi_ios_accent_soft'))
        .onClick(() => this.onConnect())
    } else if (this.tab === '待办') {
      if (this.todoRows.length === 0) { this.empty('没有待办', '作业和考试提醒会从学习通通知里整理到这里。', $r('app.media.nishi_ios_tasks')) }
      this.taskGroup('待完成')
      this.taskGroup('已完成')
      this.taskGroup('已截止')
      if (this.todoRows.length > 0) {
        Text('已合并同一份作业的多条提醒 · 截止时间来自学习通原文')
          .fontSize(11).lineHeight(17).fontColor($r('app.color.nishi_ios_secondary'))
      }
    } else if (this.tab === '课表异动') {
      if (this.changeRows.length === 0) { this.empty('没有课表异动', '调课、停课和补课通知会整理成卡片。', $r('app.media.nishi_ios_change')) }
      ForEach(this.changeRows.slice(0, this.shown), (row: CourseChange) => {
        this.noticeChangeCard(row)
      }, (row: CourseChange): string => row.original.key + ':' + this.book.revision)
    } else {
      Scroll() {
        Row({ space: 6 }) {
          ForEach(['全部', '未读', '归档', '作业/测验', '签到', '课程公告'], (label: string) => {
            Button(label).height(36).fontSize(12).borderRadius(18)
              .backgroundColor(this.filter === label ? $r('app.color.nishi_ios_accent_soft') : $r('app.color.nishi_ios_card'))
              .fontColor(this.filter === label ? $r('app.color.nishi_ios_accent_ink') : $r('app.color.nishi_ios_secondary'))
              .onClick(() => { this.filter = label; this.shown = 40; this.project() })
          }, (label: string): string => label)
        }
      }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
      if (this.noticeRows.length === 0) {
        this.empty('没有匹配的通知', '换一个筛选，或下拉同步学习通通知。', $r('app.media.nishi_ios_notice'))
      } else {
        Text('通知 ' + this.noticeRows.length).fontSize(13).fontColor($r('app.color.nishi_ios_secondary')).padding({ left: 14 })
        Column() {
          ForEach(this.noticeRows.slice(0, this.shown), (row: AcademicRecord, index: number) => {
            this.rawNotice(row)
            if (index < Math.min(this.noticeRows.length, this.shown) - 1) {
              Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 16 })
            }
          }, (row: AcademicRecord): string => row.key + ':' + this.book.revision + ':' + (row.unread ? 'u' : 'r') + ':' + (row.archived ? 'a' : 'n'))
        }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
      }
      if (this.goodReadCount > 0 && this.filter !== '归档') {
        this.smallAction('归档全部已读', () => this.updateLocal('', 'archiveRead'))
      }
      Text('已读与归档仅保存在本机 · 通知内容来自学习通通知中心')
        .fontSize(11).lineHeight(17).fontColor($r('app.color.nishi_ios_secondary'))
    }
    if ((this.tab === '待办' ? this.todoRows.length : this.tab === '课表异动' ? this.changeRows.length :
      this.noticeRows.length) > this.shown) {
      this.smallAction('显示更多', () => { this.shown += 40 })
    }
  }

  @Builder
  private inboxTools() {
    if (this.numberUnread > 0 || this.copied.received > 0) {
      Row({ space: 8 }) {
        if (this.numberUnread > 0) {
          IOSStatusPill({ text: this.numberUnread + ' 未读', tint: $r('app.color.nishi_ios_red'),
            back: $r('app.color.nishi_ios_red_soft') })
        }
        if (this.copied.received > 0) Text(this.age()).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
        Blank().layoutWeight(1)
        if (this.numberUnread > 0) this.smallAction('全部已读', () => this.updateLocal('', 'readAll'))
      }.width('100%')
    }
  }

  build() {
    if (this.detailKey !== '') {
      this.noticeDetail()
    } else {
      Column() {
        IOSInlineNavigationBar({ title: '学习通通知', backLabel: '返回上一页',
          showRefresh: true, refreshing: this.refreshing, refreshReady: this.connected() && this.loadNotices !== undefined,
          refreshLabel: '刷新通知', onBack: () => this.onClose(), onRefresh: () => this.refreshNotices() })
        Scroll() {
          Column({ space: 12 }) {
            this.noticeSegments()
            this.inboxTools()
            if (this.demo || this.connected() || this.copied.kind !== '') {
              TextInput({ text: this.query, placeholder: '搜索课程、作业或关键字' })
                .width('100%').constraintSize({ minHeight: 44 }).fontSize(14).borderRadius(12)
                .backgroundColor($r('app.color.nishi_ios_card')).fontColor($r('app.color.nishi_ios_ink'))
                .placeholderColor($r('app.color.nishi_ios_secondary')).accessibilityText('搜索学习通通知')
                .onChange((query: string) => { this.query = query; this.shown = 40; this.project() })
            }
            if (!this.demo && !this.connected() && this.owner() !== '' && this.copied.kind !== '') {
              Button('学习通未连接，查看缓存或重新登录').width('100%').constraintSize({ minHeight: 44 }).fontSize(14)
                .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor($r('app.color.nishi_ios_accent_soft'))
                .onClick(() => this.onConnect())
            }
            if (this.message !== '') {
              Text(this.message).fontSize(13).fontColor($r('app.color.nishi_ios_orange'))
                .width('100%').padding(10).borderRadius(12).backgroundColor($r('app.color.nishi_ios_orange_soft'))
            }
            this.noticeContent()
          }.width('100%').constraintSize({ maxWidth: 650 }).alignItems(HorizontalAlign.Start)
            .padding({ left: 16, right: 16, top: 8, bottom: 24 })
        }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).layoutWeight(1).width('100%').align(Alignment.Top).scrollBar(BarState.Off)
      }.width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
    }
  }
}
