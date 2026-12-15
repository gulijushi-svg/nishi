import { common } from '@kit.AbilityKit'
import { AcademicPortal } from '../schedule/AcademicPortal'
import { ScheduleData } from '../schedule/ScheduleModel'
import { YearTerm, termLabel, termOf } from '../schedule/ScheduleParity'
import { readSchedule } from '../schedule/ScheduleStore'
import { replaceAcademicSchedule } from '../schedule/ScheduleTermStore'

/** Same standalone Android LoginScreen route after the setup wizard. */
@Component
export struct TeachingLoginScreen {
  onDone: () => void = () => {}
  // The original screen offers this via 欢迎与初次设置, not a new skip button.
  onSkip: () => void = () => {}
  @StorageProp('nishiTeachingLoginBack') @Watch('closeWeb') backSignal: number = 0
  @State @Watch('portalChanged') private web: boolean = false
  @State private busy: boolean = false
  @State private feedback: string = ''
  @State private saved: boolean = false
  @State private year: number = 2026
  @State private term: number = 1
  private serial: number = 0
  private live: boolean = false

  aboutToAppear(): void {
    this.live = true
    this.portalChanged()
  }

  aboutToDisappear(): void {
    this.live = false
    this.serial++
    AppStorage.setOrCreate<boolean>('nishiTeachingLoginPortal', false)
  }

  private portalChanged(): void {
    AppStorage.setOrCreate<boolean>('nishiTeachingLoginPortal', this.live && this.web)
  }

  private async beginWeb(): Promise<void> {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined || this.busy) return
    const ticket: number = ++this.serial
    this.busy = true
    this.feedback = ''
    try {
      const schedule: ScheduleData = await readSchedule(ctx)
      if (!this.live || this.serial !== ticket) return
      const active: YearTerm = termOf(schedule)
      this.year = active.year
      this.term = active.term
      this.web = true
    } catch {
      if (this.live && this.serial === ticket) this.feedback = '暂时无法读取当前学期'
    } finally {
      if (this.live && this.serial === ticket) this.busy = false
    }
  }

  private closeWeb(): void {
    if (this.busy) return
    this.serial++
    this.web = false
  }

  private async acceptSchedule(payload: string, year: number, term: number): Promise<void> {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined || this.busy || !this.web) return
    const ticket: number = ++this.serial
    this.busy = true
    this.feedback = ''
    try {
      const next: ScheduleData = await replaceAcademicSchedule(ctx, payload, year, term, 'teaching')
      if (!this.live || this.serial !== ticket) return
      this.saved = true
      this.feedback = '已识别 ' + next.courses.length + ' 个课程格子，学期：' + termLabel(termOf(next), false) + '。'
    } catch {
      if (this.live && this.serial === ticket) this.feedback = '未能读取课表，请确认教务已登录，已有数据未改动'
    } finally {
      if (this.live && this.serial === ticket) {
        this.web = false
        this.busy = false
      }
    }
  }

  @Builder
  private loginField(label: string, placeholder: string, type: InputType) {
    Column({ space: 5 }) {
      Text(label).fontSize(13).fontColor($r('app.color.nishi_muted'))
      TextInput({ placeholder: placeholder })
        .type(type).height(52).width('100%').fontSize(15).borderRadius(13)
        .backgroundColor($r('app.color.nishi_surface_alt'))
        .placeholderColor($r('app.color.nishi_muted')).enabled(false).accessibilityText(label)
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private offlineLearningForm() {
    Column({ space: 12 }) {
      this.loginField('手机号', '请输入学习通手机号', InputType.PhoneNumber)
      this.loginField('密码', '请输入学习通密码', InputType.Password)
      Button('使用学习通登录').width('100%').height(47).fontSize(15).borderRadius(14)
        .backgroundColor($r('app.color.nishi_surface_alt')).fontColor($r('app.color.nishi_muted')).enabled(false)
      Text('当前版本暂未接通学习通登录。').fontSize(12).fontColor($r('app.color.nishi_muted'))
    }.width('100%').padding(15).alignItems(HorizontalAlign.Start).borderRadius(18)
      .backgroundColor($r('app.color.nishi_surface'))
  }

  @Builder
  private loginContents() {
    Column({ space: 7 }) {
      Row() {
        Image($r('app.media.ni_calendar')).width(30).height(30)
      }.width(64).height(64).borderRadius(32).justifyContent(FlexAlign.Center)
        .backgroundColor($r('app.color.nishi_accent_soft'))
      Text('泥石').fontSize(28).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_text')).margin({ top: 6 })
      Text('登录郑州师范学院教务系统，自动同步课表和成绩')
        .fontSize(13).lineHeight(19).fontColor($r('app.color.nishi_muted'))
    }.width('100%').alignItems(HorizontalAlign.Start).margin({ bottom: 8 })
    Column({ space: 12 }) {
      Text('教务账号登录').fontSize(18).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_text'))
      this.loginField('学号', '请输入学号', InputType.Number)
      this.loginField('密码', '请输入密码', InputType.Password)
      Row({ space: 7 }) {
        Toggle({ type: ToggleType.Checkbox, isOn: true }).enabled(false)
        Text('在本机记住密码').fontSize(13).fontColor($r('app.color.nishi_muted'))
      }.width('100%')
      Button('登录并同步课表').height(49).width('100%').fontSize(15).borderRadius(15)
        .backgroundColor($r('app.color.nishi_surface_alt')).fontColor($r('app.color.nishi_muted')).enabled(false)
      Text('当前版本暂未接通教务直连，请使用下方教务网页。')
        .fontSize(12).lineHeight(18).fontColor($r('app.color.nishi_muted'))
    }.width('100%').padding(15).alignItems(HorizontalAlign.Start).borderRadius(19)
      .backgroundColor($r('app.color.nishi_surface'))
    Button('使用教务网页登录导入').width('100%').height(49).fontSize(14).borderRadius(16)
      .fontColor($r('app.color.nishi_accent')).backgroundColor($r('app.color.nishi_surface'))
      .border({ width: 1, color: $r('app.color.nishi_line') }).enabled(!this.busy).onClick(() => this.beginWeb())
    Text('其他登录方式').width('100%').fontSize(12).textAlign(TextAlign.Center)
      .fontColor($r('app.color.nishi_muted')).padding({ top: 6 })
    this.offlineLearningForm()
    Button('欢迎与初次设置').width('100%').height(44).fontSize(13).backgroundColor(Color.Transparent)
      .fontColor($r('app.color.nishi_muted')).enabled(!this.busy).onClick(() => this.onSkip())
  }

  build() {
    Column() {
      if (this.web) {
        AcademicPortal({ scope: 'schedule', year: this.year, semester: this.term,
          onClose: () => this.closeWeb(), onScheduleResponse: (payload: string, year: number, term: number) => this.acceptSchedule(payload, year, term) })
      } else {
        Scroll() {
          Column({ space: 12 }) {
            if (this.saved) {
              Text('课表导入成功').fontSize(21).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_text'))
              Text(this.feedback).width('100%').fontSize(14).lineHeight(20).fontColor($r('app.color.nishi_muted'))
              Button('完成').height(48).width('100%').fontSize(15).onClick(() => this.onDone())
            } else {
              this.loginContents()
              if (this.feedback !== '') {
                Text(this.feedback).width('100%').fontSize(13).lineHeight(19).fontColor($r('app.color.nishi_danger'))
              }
            }
          }.width('100%').constraintSize({ maxWidth: 580 }).alignItems(HorizontalAlign.Start)
            .padding({ left: 25, right: 25, top: 53, bottom: 18 })
        }.width('100%').layoutWeight(1).scrollBar(BarState.Off)
      }
    }.width('100%').height('100%').backgroundColor($r('app.color.nishi_bg'))
  }
}
