import { common } from '@kit.AbilityKit'
import { Course, ScheduleData, browseWeek, initialSchedule, setPreferences, todayISO } from '../../features/schedule/ScheduleModel'
import { commitSchedule, readSchedule } from '../../features/schedule/ScheduleStore'
import { YearTerm, termLabel, termOf } from '../../features/schedule/ScheduleParity'
import { iosDormLabel } from './IOSHomeModel'
import { IOSIconBadge, IOSLargeTitle, IOSSettingRow } from './IOSVisuals'

/** SwiftUI ProfileEntryView's root list; original subpages stay owned by ProfilePage. */
@Component
export struct IOSProfileHome {
  @Prop studentName: string = ''
  @Prop studentId: string = ''
  @Prop className: string = ''
  @Prop teachingConnected: boolean = false
  @Prop learningConnected: boolean = false
  @Prop pocketReady: boolean = false
  @Prop updateReady: boolean = false
  @Prop updating: boolean = false
  @Prop updateSummary: string = ''
  @StorageProp('nishiDemoMode') demo: boolean = false
  @StorageProp('nishiDemoCacheCleared') demoCleared: boolean = false
  @StorageProp('nishiPocketDisplayName') pocketName: string = ''
  @StorageProp('nishiXuexitongAccount') learningAccount: string = ''
  @StorageProp('nishiVersionCode') buildCode: number = 0
  @StorageProp('nishiElectricityRoom') roomName: string = ''
  @StorageProp('nishiElectricityRemaining') remaining: number = 0
  @StorageProp('nishiElectricityUpdatedAt') powerUpdated: number = 0
  changeTheme: (mode: string) => void = () => {}
  onDemo: (enabled: boolean) => void = () => {}
  clearCaches: () => void = () => {}
  @Prop theme: string = 'system'
  @StorageProp('nishiVersionName') bundleVersion: string = ''
  @StorageProp('nishiScheduleRevision') @Watch('refreshSchedule') revision: number = 0
  open: (target: string) => void = () => {}
  checkUpdate: () => void = () => {}
  @State private book: ScheduleData = initialSchedule()
  @State private reread: boolean = false
  @State private loaded: boolean = false
  @State private switching: boolean = false
  @State private scheduleStatus: string = ''
  private active: boolean = false
  private generation: number = 0

  aboutToAppear(): void {
    this.active = true
    this.refreshSchedule()
  }

  aboutToDisappear(): void {
    this.active = false
    this.generation++
  }

  private campusCaption(): string {
    if (this.demo) return this.demoCleared ? '电费、饮水与洗衣凭证' : '3号公寓 412 · 42.6 度'
    if (this.powerUpdated > 0 && this.roomName !== '') return iosDormLabel(this.roomName) + ' · ' + this.remaining.toFixed(1) + ' 度'
    return '电费、饮水与洗衣凭证'
  }

  private academicCaption(): string {
    if (this.demo) return '演示学籍与成绩快照'
    if (this.studentId !== '') return '学号 ' + this.studentId
    return this.teachingConnected ? '已保留会话' : '未登录正方教务'
  }

  private noticeCaption(): string {
    if (this.demo) return '演示课表与待办通知'
    if (this.learningAccount !== '') return '账号 ' + this.learningAccount
    return this.learningConnected ? '已登录学习通' : '未绑定学习通'
  }

  private pocketCaption(): string {
    if (this.demo) return '演示模式不连接 PU 口袋'
    return this.pocketName || '郑州师范学院 · 账号可改，再填密码'
  }

  private status(connected: boolean, text: string = '已连接'): string {
    return this.demo ? '演示' : (connected ? text : '未登录')
  }

  private displayName(): string {
    if (this.demo) return '演示同学'
    if (this.studentName.trim() !== '') return this.studentName.trim()
    if (this.studentId !== '') return '同学 ' + this.studentId.slice(-4)
    return '点击登录账号'
  }

  private profileSubtitle(): string {
    if (this.demo) return '离线演示模式 · 点击查看学籍详情'
    const parts: string[] = [this.className.trim(), this.studentId.trim()].filter((value: string): boolean => value !== '')
    if (parts.length > 0) return parts.join(' · ')
    return this.teachingConnected || this.learningConnected ? '已登录 · 查看学籍与绑定信息' : '登录教务系统或学习通同步课表'
  }

  private weekStatus(): string {
    // ProfileEntryView uses clampWeek(weekOf), which stays on week 1 before term and the last week after it.
    const weeks: number = Math.max(1, this.book.termWeeks)
    try {
      const week: number = browseWeek(this.book, todayISO())
      const shown: number = Math.min(weeks, Math.max(1, week))
      return '第 ' + shown.toString() + '/' + weeks.toString() + ' 周'
    } catch {
      return ''
    }
  }

  private signedIn(): boolean {
    return this.demo || this.studentName.trim() !== '' || this.studentId !== '' ||
      this.teachingConnected || this.learningConnected
  }

  private monogram(): string {
    if (this.demo) return '演'
    const name: string = this.studentName.trim()
    if (name !== '') return name.slice(0, 1)
    if (this.studentId !== '') return '同'
    return ''
  }

  private courseStatus(): string {
    const custom: number = this.book.courses.filter((row: Course): boolean => row.source === 'manual').length
    const hidden: number = this.book.courses.filter((row: Course): boolean => row.hidden).length
    return custom + hidden > 0 ? '自建 ' + custom + ' 门 · 已隐藏 ' + hidden + ' 门' : '添加自建课程或恢复隐藏课程'
  }

  private termStatus(): string {
    if (!this.loaded) return '尚未读取学期'
    const term: YearTerm = termOf(this.book)
    return termLabel(term, false)
  }

  private async refreshSchedule(): Promise<void> {
    if (!this.active || this.switching) {
      // A durable commit announces the revision before its promise resumes.
      if (this.switching) this.reread = true
      return
    }
    const context: common.Context | undefined = this.getUIContext().getHostContext()
    if (context === undefined) return
    const ticket: number = ++this.generation
    try {
      const latest: ScheduleData = await readSchedule(context)
      if (!this.active || ticket !== this.generation) return
      this.book = latest
      this.loaded = true
    } catch {
      if (this.active && ticket === this.generation) {
        this.loaded = false
        this.scheduleStatus = '无法读取本机课表，未更改原有设置'
      }
    }
  }

  private async toggleWeekend(value: boolean): Promise<void> {
    if (!this.active || !this.loaded || this.switching || this.book.showWeekends === value) return
    const context: common.Context | undefined = this.getUIContext().getHostContext()
    if (context === undefined) return
    this.switching = true
    this.generation++
    this.scheduleStatus = ''
    try {
      const latest: ScheduleData = await readSchedule(context)
      const next: ScheduleData = setPreferences(latest, latest.starts, latest.ends, value, latest.reminderLead)
      const saved: ScheduleData = await commitSchedule(context, next)
      if (this.active) this.book = saved
    } catch {
      if (this.active) this.scheduleStatus = '未能保存周末显示设置，请重试'
    } finally {
      this.switching = false
      if (this.reread || this.scheduleStatus !== '') {
        this.reread = false
        this.refreshSchedule()
      }
    }
  }

  @Builder
  private footerDivider() {
    Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 55 })
  }

  @Builder
  private caption(value: string) {
    Text(value).fontSize(13).fontWeight(500).fontColor($r('app.color.nishi_ios_secondary'))
      .width('100%').padding({ left: 16, top: 24, bottom: 1 })
  }

  @Builder
  private profileMark() {
    if (this.monogram() !== '') {
      Text(this.monogram()).fontSize(29).fontWeight(600).fontColor(Color.White)
    } else {
      Image($r('app.media.nishi_ios_person_selected')).width(29).height(29).fillColor(Color.White)
    }
  }

  @Builder
  private profileCard() {
    Row({ space: 14 }) {
      if (this.signedIn()) {
        Stack() { this.profileMark() }.width(58).height(58).borderRadius(29)
          .linearGradient({ direction: GradientDirection.RightBottom, colors: [['#2086FF', 0], ['#6554FF', 1]] })
          .accessibilityLevel('no')
      } else {
        Stack() { this.profileMark() }.width(58).height(58).borderRadius(29)
          .backgroundColor($r('app.color.nishi_ios_tertiary'))
          .accessibilityLevel('no')
      }
      Column({ space: 4 }) {
        Text(this.displayName()).fontSize(20).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        Text(this.profileSubtitle()).fontSize(14).minFontSize(11).maxFontSize(14).maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('app.color.nishi_ios_secondary'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Image($r('app.media.nishi_ios_arrow')).width(14).height(14).accessibilityLevel('no')
    }.width('100%').constraintSize({ minHeight: 81 }).padding({ left: 15, right: 15, top: 12, bottom: 12 })
      .borderRadius(11).backgroundColor($r('app.color.nishi_ios_card')).focusable(true)
      .accessibilityGroup(true).accessibilityText(this.displayName() + '，' + this.profileSubtitle())
      .onClick(() => this.open('account'))
  }

  @Builder
  private scheduleGroup() {
    this.caption('课表与作息')
    Column() {
      IOSSettingRow({ title: '学期与周次', caption: this.termStatus(), status: this.weekStatus(),
        icon: $r('app.media.nishi_ios_calendar'), action: () => this.open('schedule:term') })
      this.footerDivider()
      IOSSettingRow({ title: '作息时间表', caption: 'ZZNU 1–13 节上课时段', status: Math.max(13, this.book.starts.length).toString() + ' 节',
        icon: $r('app.media.ni_clock'), iconTint: $r('app.color.nishi_ios_indigo'),
        iconBack: $r('app.color.nishi_ios_indigo_soft'), action: () => this.open('schedule:periods') })
      this.footerDivider()
      Row({ space: 12 }) {
        IOSIconBadge({ icon: $r('app.media.nishi_ios_timeline'), tint: $r('app.color.nishi_ios_teal'),
          back: $r('app.color.nishi_ios_teal_soft'), badgeSize: 30 })
        Text('周表显示周末').fontSize(16).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
        Toggle({ type: ToggleType.Switch, isOn: this.book.showWeekends }).selectedColor('#34C759').width(51).height(31)
          .enabled(this.loaded && !this.switching).accessibilityText('周表显示周末')
          .onChange((value: boolean) => this.toggleWeekend(value))
      }.width('100%').constraintSize({ minHeight: 44 }).padding({ left: 15, right: 15 })
      this.footerDivider()
      IOSSettingRow({ title: '课程管理', caption: this.courseStatus(), icon: $r('app.media.nishi_ios_services'),
        iconTint: $r('app.color.nishi_ios_orange'), iconBack: $r('app.color.nishi_ios_orange_soft'),
        action: () => this.open('schedule:courses') })
    }.width('100%').borderRadius(11).backgroundColor($r('app.color.nishi_ios_card'))
    if (this.scheduleStatus !== '') {
      Text(this.scheduleStatus).fontSize(13).fontColor($r('app.color.nishi_ios_red')).padding({ left: 14 })
    }
  }

  @Builder
  private accountGroup() {
    this.caption('账号与服务')
    Column() {
      IOSSettingRow({ title: '教务系统', caption: this.academicCaption(), badge: true,
        status: this.status(this.teachingConnected), icon: $r('app.media.nishi_ios_university'),
        action: () => this.open('teaching') })
      this.footerDivider()
      IOSSettingRow({ title: '学习通', caption: this.noticeCaption(), badge: true,
        status: this.status(this.learningConnected), icon: $r('app.media.nishi_ios_book'),
        iconTint: $r('app.color.nishi_ios_teal'), iconBack: $r('app.color.nishi_ios_teal_soft'),
        action: () => this.open('xuexitong') })
      this.footerDivider()
      IOSSettingRow({ title: 'PU 口袋', caption: this.pocketCaption(), badge: true,
        icon: $r('app.media.nishi_ios_pocket'), chevron: this.pocketReady, interactive: this.pocketReady,
        status: this.status(this.pocketName !== '', '已登录'), action: () => this.open('pocket'),
        iconTint: $r('app.color.nishi_ios_green'), iconBack: $r('app.color.nishi_ios_green_soft') })
      this.footerDivider()
      IOSSettingRow({ title: '宿舍与校园服务', caption: this.campusCaption(), icon: $r('app.media.nishi_ios_bolt'),
        iconTint: $r('app.color.nishi_ios_orange'), iconBack: $r('app.color.nishi_ios_orange_soft'),
        action: () => this.open('services') })
    }.width('100%').borderRadius(11).backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private preferences() {
    this.caption('外观与数据')
    Column() {
      Row({ space: 12 }) {
        IOSIconBadge({ icon: $r('app.media.nishi_ios_appearance'), tint: $r('app.color.nishi_ios_indigo'),
          back: $r('app.color.nishi_ios_indigo_soft'), badgeSize: 30 })
        Text('外观模式').fontSize(16).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
        Select([{ value: '跟随系统' }, { value: '浅色' }, { value: '深色' }])
          .selected(this.theme === 'dark' ? 2 : this.theme === 'light' ? 1 : 0)
          .value(this.theme === 'dark' ? '深色' : this.theme === 'light' ? '浅色' : '跟随系统')
          .font({ size: 16 }).fontColor($r('app.color.nishi_ios_accent')).backgroundColor(Color.Transparent)
          .accessibilityText('外观模式')
          .onSelect((index: number) => this.changeTheme(index === 2 ? 'dark' : index === 1 ? 'light' : 'system'))
      }.width('100%').constraintSize({ minHeight: 44 }).padding({ left: 15, right: 5 })
      this.footerDivider()
      Row({ space: 12 }) {
        IOSIconBadge({ icon: $r('app.media.nishi_ios_sparkles'), tint: $r('app.color.nishi_ios_indigo'),
          back: $r('app.color.nishi_ios_indigo_soft'), badgeSize: 30 })
        Column({ space: 2 }) {
          Text('离线演示模式').fontSize(16).fontColor($r('app.color.nishi_ios_ink'))
          Text(this.demo ? '正在使用示例课表、成绩与电费数据' : '免登录预览完整界面')
            .fontSize(11).fontColor($r('app.color.nishi_ios_secondary'))
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        Toggle({ type: ToggleType.Switch, isOn: this.demo }).selectedColor('#34C759').width(51).height(31)
          .accessibilityText('离线演示模式').onChange((enabled: boolean) => this.onDemo(enabled))
      }.width('100%').constraintSize({ minHeight: 44 }).padding({ left: 15, right: 15, top: 5, bottom: 5 })
      this.footerDivider()
      IOSSettingRow({ title: '清除本地缓存', caption: this.demo ? '仅清空本次演示缓存' : '保留课表、学期设置与登录状态',
        destructive: true, chevron: false, icon: $r('app.media.nishi_ios_trash'), iconTint: $r('app.color.nishi_ios_red'),
        iconBack: $r('app.color.nishi_ios_red_soft'), action: () => this.clearCaches() })
    }.width('100%').borderRadius(11).backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private aboutGroup() {
    this.caption('关于泥石')
    Column() {
      IOSSettingRow({ title: '版本', status: this.bundleVersion !== '' ? this.bundleVersion +
        (this.buildCode > 0 ? ' (' + this.buildCode + ')' : '') : '—', icon: $r('app.media.nishi_ios_info'),
        chevron: false, action: () => this.open('about'), iconTint: $r('app.color.nishi_ios_secondary'),
        iconBack: $r('app.color.nishi_ios_surface') })
      this.footerDivider()
      IOSSettingRow({ title: this.updating ? '正在检查更新...' : '检查 GitHub 更新', icon: $r('app.media.nishi_ios_refresh'),
        caption: this.updateSummary, chevron: false, interactive: this.updateReady, action: () => this.checkUpdate() })
    }.width('100%').borderRadius(11).backgroundColor($r('app.color.nishi_ios_card'))
  }

  build() {
    Column({ space: 6 }) {
      IOSLargeTitle({ title: '我的' }).margin({ bottom: 6 })
      this.profileCard()
      this.scheduleGroup()
      this.accountGroup()
      this.preferences()
      this.aboutGroup()
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
