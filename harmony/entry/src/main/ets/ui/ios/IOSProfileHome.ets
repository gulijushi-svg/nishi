import { common } from '@kit.AbilityKit'
import { Course, ScheduleData, initialSchedule, setPreferences, teachingWeek, todayISO } from '../../features/schedule/ScheduleModel'
import { commitSchedule, readSchedule } from '../../features/schedule/ScheduleStore'
import { YearTerm, termLabel, termOf } from '../../features/schedule/ScheduleParity'
import { IOSLargeTitle, IOSSettingRow } from './IOSVisuals'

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

  private displayName(): string {
    if (this.studentName.trim() !== '') return this.studentName.trim()
    if (this.studentId !== '') return '同学 ' + this.studentId.slice(-4)
    return '点击登录账号'
  }

  private profileSubtitle(): string {
    const parts: string[] = [this.className.trim(), this.studentId.trim()].filter((value: string): boolean => value !== '')
    if (parts.length > 0) return parts.join(' · ')
    return this.teachingConnected || this.learningConnected ? '已登录 · 查看学籍与绑定信息' : '登录教务系统或学习通同步课表'
  }

  private weekStatus(): string {
    const week: number = teachingWeek(this.book, todayISO())
    return week > 0 ? '第 ' + week + '/' + this.book.termWeeks + ' 周' : ''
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
      .width('100%').padding({ left: 14, top: 12, bottom: 1 })
  }

  @Builder
  private profileCard() {
    Row({ space: 14 }) {
      Stack() {
        if (this.studentName.trim() !== '') {
          Text(this.studentName.trim().slice(0, 1)).fontSize(29).fontWeight(600).fontColor(Color.White)
        } else {
          Image($r('app.media.nishi_ios_person_selected')).width(29).height(29).fillColor(Color.White)
        }
      }.width(58).height(58).borderRadius(29)
        .linearGradient({ direction: GradientDirection.RightBottom, colors: [['#A4B1FF', 0], ['#555DF2', 1]] })
        .accessibilityLevel('no')
      Column({ space: 4 }) {
        Text(this.displayName()).fontSize(20).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        Text(this.profileSubtitle()).fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Image($r('app.media.nishi_ios_arrow')).width(14).height(14).accessibilityLevel('no')
    }.width('100%').constraintSize({ minHeight: 81 }).padding({ left: 15, right: 15, top: 12, bottom: 12 })
      .borderRadius(19).backgroundColor($r('app.color.nishi_ios_card')).focusable(true)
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
      IOSSettingRow({ title: '作息时间表', caption: 'ZZNU 1–13 节上课时段', status: this.book.starts.length.toString() + ' 节',
        icon: $r('app.media.ni_clock'), iconTint: $r('app.color.nishi_ios_indigo'),
        iconBack: $r('app.color.nishi_ios_indigo_soft'), action: () => this.open('schedule:periods') })
      this.footerDivider()
      Row({ space: 12 }) {
        Image($r('app.media.nishi_ios_calendar')).width(22).height(22).margin({ left: 4, right: 4 })
          .colorFilter($r('app.color.nishi_ios_teal')).accessibilityLevel('no')
        Text('周表显示周末').fontSize(17).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
        Toggle({ type: ToggleType.Switch, isOn: this.book.showWeekends }).selectedColor($r('app.color.nishi_ios_green'))
          .enabled(this.loaded && !this.switching).accessibilityText('周表显示周末')
          .onChange((value: boolean) => this.toggleWeekend(value))
      }.width('100%').constraintSize({ minHeight: 52 }).padding({ left: 14, right: 14 })
      this.footerDivider()
      IOSSettingRow({ title: '课程管理', caption: this.courseStatus(), icon: $r('app.media.nishi_ios_learning'),
        iconTint: $r('app.color.nishi_ios_orange'), iconBack: $r('app.color.nishi_ios_orange_soft'),
        action: () => this.open('schedule:courses') })
    }.width('100%').borderRadius(17).backgroundColor($r('app.color.nishi_ios_card'))
    if (this.scheduleStatus !== '') {
      Text(this.scheduleStatus).fontSize(13).fontColor($r('app.color.nishi_ios_red')).padding({ left: 14 })
    }
  }

  @Builder
  private accountGroup() {
    this.caption('账号与服务')
    Column() {
      IOSSettingRow({ title: '教务系统', caption: this.teachingConnected ? '已连接正方教务' : '未登录正方教务',
        status: this.teachingConnected ? '已连接' : '未登录', icon: $r('app.media.ni_study'),
        action: () => this.open('teaching') })
      this.footerDivider()
      IOSSettingRow({ title: '学习通', caption: this.learningConnected ? '已登录学习通' : '未绑定学习通',
        status: this.learningConnected ? '已连接' : '未登录', icon: $r('app.media.nishi_ios_tasks'),
        iconTint: $r('app.color.nishi_ios_teal'), iconBack: $r('app.color.nishi_ios_teal_soft'),
        action: () => this.open('xuexitong') })
      this.footerDivider()
      IOSSettingRow({ title: 'PU 口袋', caption: this.pocketReady ? '郑州师范学院' : '当前版本暂不可用',
        icon: $r('app.media.nishi_ios_pocket'), chevron: this.pocketReady, interactive: this.pocketReady,
        iconTint: $r('app.color.nishi_ios_green'), iconBack: $r('app.color.nishi_ios_green_soft'),
        action: () => this.open('pocket') })
      this.footerDivider()
      IOSSettingRow({ title: '宿舍与校园服务', caption: '电费、饮水与洗衣凭证', icon: $r('app.media.nishi_ios_bolt'),
        iconTint: $r('app.color.nishi_ios_orange'), iconBack: $r('app.color.nishi_ios_orange_soft'),
        action: () => this.open('services') })
    }.width('100%').borderRadius(17).backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private aboutGroup() {
    this.caption('关于泥石')
    Column() {
      IOSSettingRow({ title: '版本', status: this.bundleVersion !== '' ? this.bundleVersion : '—', icon: $r('app.media.nishi_ios_file'),
        interactive: false, chevron: false, iconTint: $r('app.color.nishi_ios_secondary'),
        iconBack: $r('app.color.nishi_ios_surface') })
      this.footerDivider()
      IOSSettingRow({ title: '检查 GitHub 更新', icon: $r('app.media.nishi_ios_refresh'),
        caption: this.updateReady ? '' : '当前版本暂不可用', chevron: this.updateReady,
        interactive: this.updateReady, action: () => this.checkUpdate() })
      this.footerDivider()
      IOSSettingRow({ title: '关于与许可', icon: $r('app.media.nishi_ios_file'), action: () => this.open('about') })
    }.width('100%').borderRadius(17).backgroundColor($r('app.color.nishi_ios_card'))
  }

  build() {
    Column({ space: 9 }) {
      IOSLargeTitle({ title: '我的' }).margin({ bottom: 3 })
      this.profileCard()
      this.scheduleGroup()
      this.accountGroup()
      this.caption('外观与数据')
      Column() {
        IOSSettingRow({ title: '外观模式', status: this.theme === 'light' ? '浅色' :
          this.theme === 'dark' ? '深色' : '跟随系统', icon: $r('app.media.nishi_ios_services'),
          iconTint: $r('app.color.nishi_ios_indigo'), iconBack: $r('app.color.nishi_ios_indigo_soft'),
          action: () => this.open('app') })
        this.footerDivider()
        IOSSettingRow({ title: '同步与数据', icon: $r('app.media.nishi_ios_refresh'), action: () => this.open('sync') })
      }.width('100%').borderRadius(17).backgroundColor($r('app.color.nishi_ios_card'))
      this.aboutGroup()
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
