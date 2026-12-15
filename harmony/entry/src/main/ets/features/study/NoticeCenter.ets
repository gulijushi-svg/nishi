import { common } from '@kit.AbilityKit'
import { AcademicData, AcademicRecord, schoolClock, schoolTerm } from './AcademicData'
import { AcademicBook, findSet, markCoursework, markNotice, replaceSet } from './AcademicBook'
import { readAcademics, saveAcademics } from './AcademicStore'
import { CourseChange, Coursework, courseChanges, coursework } from './LearningParser'
import { matchesNotice } from './ParityRoutes'

/** Android NoticeCenterSheet, not 教务「通知消息」 and not a standalone task app. */
@Component
export struct NoticeCenter {
  @StorageProp('nishiXuexitongIdentity') @Watch('reload') owner: string = ''
  @StorageProp('nishiXuexitongConnected') @Watch('reload') connected: boolean = false
  @StorageProp('nishiAcademicRevision') @Watch('revisionChanged') revision: number = 0
  onClose: () => void = () => {}
  onConnect: () => void = () => {}
  onOpenLearning: (() => void) | undefined = undefined
  onApplyChange: ((change: CourseChange) => void) | undefined = undefined
  loadNotices: (() => Promise<AcademicData>) | undefined = undefined

  @State private book: AcademicBook = new AcademicBook()
  @State private tab: string = '待办'
  @State private filter: string = '全部'
  @State private query: string = ''
  @State private expanded: string = ''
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
  }

  private async reload(): Promise<void> {
    const ticket: number = ++this.serial
    this.book = new AcademicBook()
    this.copied = new AcademicData()
    this.refreshing = false
    this.expanded = ''
    this.message = ''
    this.rebuild()
    if (!this.alive || this.owner === '') return
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    try {
      const cache: AcademicBook = await readAcademics(ctx, this.owner)
      if (!this.alive || ticket !== this.serial) return
      this.applyBook(cache)
    } catch {
      if (!this.alive || ticket !== this.serial) return
      this.message = '本地通知暂不可读，原有记录未改动'
    }
  }

  private async revisionChanged(): Promise<void> {
    if (this.refreshing || !this.alive || this.owner === '' || this.book.revision === this.revision) return
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    const ticket: number = ++this.serial
    try {
      const cache: AcademicBook = await readAcademics(ctx, this.owner)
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

  private rebuild(): void {
    this.activeRows = this.copied.rows.filter((row: AcademicRecord): boolean => !row.archived)
    this.numberUnread = this.activeRows.filter((row: AcademicRecord): boolean => row.unread).length
    this.goodReadCount = this.activeRows.length - this.numberUnread
    this.allTasks = coursework(this.activeRows)
    this.allChanges = courseChanges(this.activeRows)
    this.project()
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
    if (this.refreshing || this.owner === '') return
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    const owner: string = this.owner
    const ticket: number = ++this.serial
    this.refreshing = true
    this.message = ''
    try {
      const next: AcademicBook = action === 'complete' || action === 'reopen' ?
        markCoursework(this.book, key, action === 'complete') : markNotice(this.book, 'notices', key, action)
      const stored: AcademicBook = await saveAcademics(ctx, next, owner)
      if (this.alive && ticket === this.serial && owner === this.owner) this.applyBook(stored)
    } catch {
      if (this.alive && ticket === this.serial) this.message = '未能更新本地通知，请稍后重试'
    } finally {
      if (this.alive && ticket === this.serial) this.refreshing = false
    }
  }

  private async refreshNotices(): Promise<void> {
    if (this.refreshing || !this.connected || this.loadNotices === undefined || this.owner === '') return
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    const owner: string = this.owner
    const ticket: number = ++this.serial
    this.refreshing = true
    this.message = ''
    try {
      const data: AcademicData = await this.loadNotices()
      if (data.kind !== 'notices') throw new Error('WRONG_NOTICE_KIND')
      if (!this.alive || ticket !== this.serial || owner !== this.owner) return
      const cache: AcademicBook = await readAcademics(ctx, owner)
      if (!this.alive || ticket !== this.serial || owner !== this.owner) return
      const next: AcademicBook = await saveAcademics(ctx, replaceSet(cache, data, true), owner)
      if (this.alive && ticket === this.serial && owner === this.owner) this.applyBook(next)
    } catch (failure) {
      if (this.alive && ticket === this.serial) {
        const code: string = failure instanceof Error ? failure.message : ''
        this.message = code === 'SESSION_CHANGED' || code === 'SESSION_REQUIRED' ? '学习通登录已失效，请重新连接' :
          '暂时无法刷新通知，原有通知仍可查看'
      }
    } finally {
      if (this.alive && ticket === this.serial) this.refreshing = false
    }
  }

  private openRaw(key: string): void {
    if (this.expanded === key && this.tab === '通知原文') {
      this.expanded = ''
      return
    }
    this.tab = '通知原文'
    this.filter = '全部'
    this.query = ''
    this.expanded = key
    this.shown = Math.max(this.shown, this.activeRows.findIndex((row: AcademicRecord): boolean => row.key === key) + 1)
    this.project()
    const row: AcademicRecord | undefined = this.noticeRows.find((item: AcademicRecord): boolean => item.key === key)
    if (row !== undefined && row.unread) this.updateLocal(key, 'read')
  }

  private async openLearning(): Promise<void> {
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

  @Builder
  private smallAction(label: string, action: () => void) {
    Button(label).height(43).fontSize(12).borderRadius(22).fontWeight(FontWeight.Medium)
      .backgroundColor($r('app.color.nishi_accent_soft')).fontColor($r('app.color.nishi_accent'))
      .enabled(!this.refreshing).onClick(action)
  }

  @Builder
  private noticeTab(label: string) {
    Button(label + (label === '通知原文' && this.activeRows.length > 0 ? ' ' + this.activeRows.length :
      label === '课表异动' && this.changeRows.length > 0 ? ' ' + this.changeRows.length : ''))
      .height(42).layoutWeight(1).fontSize(12).borderRadius(10)
      .backgroundColor(this.tab === label ? $r('app.color.nishi_accent_soft') : Color.Transparent)
      .fontColor(this.tab === label ? $r('app.color.nishi_accent') : $r('app.color.nishi_muted'))
      .onClick(() => { this.tab = label; this.shown = 40; this.project() })
  }

  @Builder
  private taskCard(row: Coursework) {
    Column({ space: 6 }) {
      Row() {
        Text('●  ' + row.course).fontSize(12).fontColor($r('app.color.nishi_muted')).layoutWeight(1)
        Text(this.done(row.key) ? '已完成' : row.status).fontSize(12).fontColor($r('app.color.nishi_accent'))
      }.width('100%')
      Text(row.title).fontSize(16).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_text'))
      Row() {
        Text(row.deadline > 0 ? (row.estimated ? '约 ' : '') + schoolClock(row.deadline).slice(5) : '未注明截止')
          .fontSize(12).fontColor($r('app.color.nishi_muted')).layoutWeight(1)
        this.smallAction(this.done(row.key) ? '取消完成' : '标记完成',
          () => this.updateLocal(row.key, this.done(row.key) ? 'reopen' : 'complete'))
      }.width('100%')
    }.width('100%').padding({ left: 13, right: 13, top: 10, bottom: 7 }).alignItems(HorizontalAlign.Start)
      .backgroundColor($r('app.color.nishi_surface')).borderRadius(15)
      .border({ width: 1, color: $r('app.color.nishi_line') }).onClick(() => this.openRaw(row.latest.key))
  }

  @Builder
  private noticeChangeCard(row: CourseChange) {
    Column({ space: 7 }) {
      Text(row.kind).fontSize(12).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_accent'))
      Text(row.course).fontSize(16).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_text'))
      if (row.date !== '' && row.start > 0) {
        Text(row.date + '  第' + row.start + '-' + row.end + '节  ' + row.place)
          .fontSize(13).fontColor($r('app.color.nishi_muted'))
      }
      Text(row.original.detail).fontSize(13).lineHeight(19).maxLines(3).textOverflow({ overflow: TextOverflow.Ellipsis })
        .fontColor($r('app.color.nishi_muted'))
      Row({ space: 8 }) {
        this.smallAction('查看原文', () => this.openRaw(row.original.key))
        if (this.onApplyChange !== undefined && row.date !== '' && row.start > 0 && row.end >= row.start) {
          this.smallAction('改课表', () => { if (this.onApplyChange !== undefined) this.onApplyChange(row) })
        }
      }
    }.width('100%').padding(13).alignItems(HorizontalAlign.Start)
      .backgroundColor($r('app.color.nishi_surface')).borderRadius(15)
      .border({ width: 1, color: $r('app.color.nishi_line') })
  }

  @Builder
  private rawNotice(row: AcademicRecord) {
    Column({ space: 7 }) {
      Row({ space: 8 }) {
        Text((row.unread ? '● ' : '') + (row.course || row.category)).fontSize(12)
          .fontColor(row.unread ? $r('app.color.nishi_accent') : $r('app.color.nishi_muted')).layoutWeight(1)
        Text(row.time || schoolClock(row.publishedAt)).fontSize(11).fontColor($r('app.color.nishi_muted'))
      }.width('100%')
      Text(row.title).fontSize(15).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_text'))
      if (this.expanded === row.key) {
        Text(row.detail).fontSize(14).lineHeight(20).fontColor($r('app.color.nishi_text')).copyOption(CopyOptions.InApp)
        if (row.attachment !== '') {
          Text(row.attachment).fontSize(12).fontColor($r('app.color.nishi_muted'))
        }
        Row({ space: 8 }) {
          if (row.unread) { this.smallAction('已读', () => this.updateLocal(row.key, 'read')) }
          this.smallAction(row.archived ? '取消归档' : '归档', () => this.updateLocal(row.key, row.archived ? 'restore' : 'archive'))
          this.smallAction('打开学习通', () => this.openLearning())
        }
      } else if (row.detail !== '') {
        Text(row.detail).fontSize(13).lineHeight(18).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
          .fontColor($r('app.color.nishi_muted'))
      }
    }.width('100%').padding(13).alignItems(HorizontalAlign.Start)
      .backgroundColor($r('app.color.nishi_surface')).borderRadius(15)
      .border({ width: 1, color: $r('app.color.nishi_line') })
      .onClick(() => {
        if (this.expanded === row.key) { this.expanded = ''; return }
        this.expanded = row.key
        if (row.unread) this.updateLocal(row.key, 'read')
      })
  }

  @Builder
  private empty(title: string, hint: string) {
    Column({ space: 7 }) {
      Text(title).fontSize(16).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_text'))
      Text(hint).fontSize(13).lineHeight(20).fontColor($r('app.color.nishi_muted')).textAlign(TextAlign.Center)
    }.width('100%').padding({ left: 16, right: 16, top: 28, bottom: 22 })
  }

  @Builder
  private noticeContent() {
    if (!this.connected && this.copied.kind === '') {
      this.empty('还没有连接学习通', '连接后在这里查看待办、课表异动与通知原文。')
      Button('连接学习通').width('100%').height(46).fontSize(14).borderRadius(15)
        .fontColor($r('app.color.nishi_on_action')).backgroundColor($r('app.color.nishi_action'))
        .onClick(() => this.onConnect())
    } else if (this.tab === '待办') {
      if (this.todoRows.length === 0) { this.empty('没有待办', '作业和测验会按课程归并在这里。') }
      ForEach(this.todoRows.slice(0, this.shown), (row: Coursework) => {
        this.taskCard(row)
      }, (row: Coursework): string => row.key + ':' + this.book.revision + ':' + this.tick)
      if (this.todoRows.length > 0) {
        Text('已合并同一份作业的多条提醒 · 截止时间来自学习通原文')
          .fontSize(11).lineHeight(17).fontColor($r('app.color.nishi_muted'))
      }
    } else if (this.tab === '课表异动') {
      if (this.changeRows.length === 0) { this.empty('没有课表异动', '调课、停课、补课类公告会汇总到这里。') }
      ForEach(this.changeRows.slice(0, this.shown), (row: CourseChange) => {
        this.noticeChangeCard(row)
      }, (row: CourseChange): string => row.original.key)
    } else {
      Scroll() {
        Row({ space: 6 }) {
          ForEach(['全部', '未读', '作业/测验', '签到', '课程公告', '归档'], (label: string) => {
            Button(label).height(40).fontSize(12).borderRadius(20)
              .backgroundColor(this.filter === label ? $r('app.color.nishi_accent_soft') : $r('app.color.nishi_surface'))
              .fontColor(this.filter === label ? $r('app.color.nishi_accent') : $r('app.color.nishi_muted'))
              .onClick(() => { this.filter = label; this.shown = 40; this.expanded = ''; this.project() })
          }, (label: string): string => label)
        }
      }.width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
      if (this.noticeRows.length === 0) { this.empty('没有匹配的通知', '试试切换筛选或搜索课程、作业和关键字。') }
      ForEach(this.noticeRows.slice(0, this.shown), (row: AcademicRecord) => {
        this.rawNotice(row)
      }, (row: AcademicRecord): string => row.key + ':' + this.book.revision)
      if (this.goodReadCount > 0 && this.filter !== '归档') {
        this.smallAction('归档全部已读', () => this.updateLocal('', 'archiveRead'))
      }
      Text('已读与归档仅保存在本机 · 通知内容来自学习通通知中心')
        .fontSize(11).lineHeight(17).fontColor($r('app.color.nishi_muted'))
    }
    if ((this.tab === '待办' ? this.todoRows.length : this.tab === '课表异动' ? this.changeRows.length :
      this.noticeRows.length) > this.shown) {
      this.smallAction('显示更多', () => { this.shown += 40 })
    }
  }

  build() {
    Column({ space: 8 }) {
      Row({ space: 5 }) {
        Text('通知中心').fontSize(18).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_text')).layoutWeight(1)
        if (this.numberUnread > 0) {
          Text(this.numberUnread.toString()).fontSize(11).fontWeight(FontWeight.Bold)
            .padding({ left: 5, right: 5, top: 3, bottom: 3 }).borderRadius(12)
            .backgroundColor($r('app.color.nishi_action')).fontColor($r('app.color.nishi_on_action'))
        }
        if (this.connected) {
          Button(this.refreshing ? '抓取中…' : this.age() + ' ↻').height(40).fontSize(11).borderRadius(10)
            .backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_muted'))
            .enabled(!this.refreshing && this.loadNotices !== undefined).onClick(() => this.refreshNotices())
        }
        if (this.numberUnread > 0) { this.smallAction('全部已读', () => this.updateLocal('', 'readAll')) }
        Button('×').height(40).width(42).fontSize(20).borderRadius(20).accessibilityText('关闭通知中心')
          .backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_muted')).onClick(() => this.onClose())
      }.width('100%')
      TextInput({ text: this.query, placeholder: '搜索课程、作业或关键字' }).height(43).fontSize(13)
        .backgroundColor($r('app.color.nishi_surface')).fontColor($r('app.color.nishi_text'))
        .placeholderColor($r('app.color.nishi_muted')).onChange((query: string) => {
          this.query = query; this.shown = 40; this.project()
        })
      Row() {
        this.noticeTab('待办')
        this.noticeTab('课表异动')
        this.noticeTab('通知原文')
      }.width('100%').padding(3).borderRadius(12).backgroundColor($r('app.color.nishi_surface'))
      if (this.message !== '') {
        Text(this.message).fontSize(12).lineHeight(18).fontColor($r('app.color.nishi_warning'))
      }
      Scroll() {
        Column({ space: 9 }) {
          this.noticeContent()
        }.width('100%').alignItems(HorizontalAlign.Start).padding({ bottom: 12 })
      }.layoutWeight(1).width('100%').scrollBar(BarState.Off)
    }.width('100%').height('100%').padding({ left: 15, right: 15, top: 9, bottom: 8 })
      .backgroundColor($r('app.color.nishi_bg'))
  }
}
