import { common } from '@kit.AbilityKit'
import { AcademicPanel } from './AcademicPanel'
import { AcademicData, AcademicTerm } from './AcademicData'
import { ParityPageTitle, ParitySettingsRow } from '../profile/ParitySettings'
import { learningDestination } from './ParityRoutes'
import { readSchedule } from '../schedule/ScheduleStore'
import { ScheduleData } from '../schedule/ScheduleModel'

@Component
export struct StudyPage {
  @Prop @Watch('routeChanged') destination: string = ''
  @StorageProp('nishiTeachingConnected') @Watch('loadSchedulePresence') connected: boolean = false
  @StorageProp('nishiScheduleRevision') @Watch('loadSchedulePresence') revision: number = 0
  @StorageProp('nishiStudyBack') @Watch('backRoute') backSignal: number = 0
  onTeachingLogin: () => void = () => {}
  loadAcademic: ((scope: string, term: AcademicTerm) => Promise<AcademicData>) | undefined = undefined
  @State @Watch('pageChanged') private page: string = ''
  @State private scheduleExists: boolean = false
  private alive: boolean = false
  private generation: number = 0

  aboutToAppear(): void {
    this.alive = true
    this.routeChanged()
    this.loadSchedulePresence()
  }

  aboutToDisappear(): void {
    this.alive = false
    this.generation++
    AppStorage.setOrCreate<boolean>('nishiStudyNested', false)
  }

  private routeChanged(): void {
    this.page = learningDestination(this.destination)
  }

  private pageChanged(): void {
    if (this.alive) AppStorage.setOrCreate<boolean>('nishiStudyNested', this.page !== '')
  }

  private backRoute(): void {
    if (this.page !== '') this.page = ''
  }

  private async loadSchedulePresence(): Promise<void> {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    const ticket: number = ++this.generation
    try {
      const schedule: ScheduleData = await readSchedule(ctx)
      if (this.alive && ticket === this.generation) this.scheduleExists = schedule.courses.length > 0
    } catch {
      if (this.alive && ticket === this.generation) this.scheduleExists = false
    }
  }

  @Builder
  private gradeEntry() {
    Row({ space: 13 }) {
      Row() {
        Image($r('app.media.ni_grades')).width(24).height(24).fillColor($r('app.color.nishi_focus_text'))
      }.justifyContent(FlexAlign.Center).width(45).height(45).borderRadius(23)
        .backgroundColor($r('app.color.nishi_focus_line'))
      Column({ space: 4 }) {
        Text('成绩查询').fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_focus_text'))
        Text('绩点、学分与加权均分').fontSize(12).fontColor($r('app.color.nishi_focus_muted'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Text('›').fontSize(23).fontColor($r('app.color.nishi_focus_text'))
    }.width('100%').constraintSize({ minHeight: 78 }).padding(16).borderRadius(22)
      .backgroundColor($r('app.color.nishi_focus')).accessibilityGroup(true)
      .accessibilityText('成绩查询，绩点、学分与加权均分')
      .onClick(() => { this.page = 'grades' })
  }

  @Builder
  private groupCaption(label: string) {
    Text(label).fontSize(13).fontColor($r('app.color.nishi_muted'))
      .padding({ left: 4, top: 4 }).width('100%')
  }

  @Builder
  private academicGroups() {
    this.groupCaption('学业信息')
    Column() {
      ParitySettingsRow({ title: '学业生涯', subtitle: 'GPA、学分与通过课程',
        icon: $r('app.media.ni_study'), divider: true, action: () => { this.page = 'overview' } })
      ParitySettingsRow({ title: '考试信息', subtitle: '考试时间、地点、座位号',
        icon: $r('app.media.ni_calendar'), divider: true, action: () => { this.page = 'exams' } })
      ParitySettingsRow({ title: '通知消息', subtitle: '停补换课与教务通知',
        icon: $r('app.media.ni_bell'), action: () => { this.page = 'news' } })
    }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_surface'))

    this.groupCaption('选课')
    Column() {
      ParitySettingsRow({ title: '已选课程', subtitle: '查看已选课程',
        icon: $r('app.media.ni_tasks'), divider: true, action: () => { this.page = 'selected' } })
      ParitySettingsRow({ title: '板块课', subtitle: '板块 1 / 2 / 3 与选课',
        icon: $r('app.media.ni_study'), action: () => { this.page = 'blocks' } })
    }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_surface'))

    this.groupCaption('导出')
    Column() {
      ParitySettingsRow({ title: '导出 PDF', subtitle: '课程表与学业成绩单',
        icon: $r('app.media.ni_notes'), action: () => { this.page = 'export' } })
    }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_surface'))
    Text('所有页面共用当前教务登录会话；选课结果以教务系统为准。')
      .fontSize(12).lineHeight(18).fontColor($r('app.color.nishi_muted')).padding({ left: 4, right: 4 })
  }

  @Builder
  private teachingRequired() {
    this.groupCaption('学习工具')
    Column({ space: 8 }) {
      Text('请先在“我的 → 校园服务账户 → 教务系统账户”登录教务系统。登录后课表、成绩、考试、通知和选课信息都使用同一个会话。')
        .fontSize(13).lineHeight(20).fontColor($r('app.color.nishi_muted')).width('100%')
      Button('前往教务登录').height(45).fontSize(14).fontColor($r('app.color.nishi_accent'))
        .backgroundColor($r('app.color.nishi_accent_soft')).onClick(() => this.onTeachingLogin())
    }.width('100%').padding(15).alignItems(HorizontalAlign.Start)
      .borderRadius(16).backgroundColor($r('app.color.nishi_surface'))
  }

  build() {
    Column() {
      if (this.page !== '') {
        AcademicPanel({ destination: this.page, onClose: () => { this.page = '' },
          onTeachingLogin: this.onTeachingLogin, loadAcademic: this.loadAcademic })
      } else {
        Scroll() {
          Column({ space: 10 }) {
            ParityPageTitle({ title: '学习' })
            this.gradeEntry()
            if (this.connected || this.scheduleExists) { this.academicGroups() }
            else { this.teachingRequired() }
          }.width('100%').constraintSize({ maxWidth: 680 }).alignItems(HorizontalAlign.Start)
            .padding({ left: 16, right: 16, bottom: 20, top: 8 })
        }.width('100%').layoutWeight(1).scrollBar(BarState.Off)
      }
    }.width('100%').height('100%').backgroundColor($r('app.color.nishi_bg'))
  }
}
