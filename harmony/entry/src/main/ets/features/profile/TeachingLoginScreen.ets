import { common } from '@kit.AbilityKit'
import { importTeachingWebSchedule, teachingHelp } from '../teaching/TeachingActions'
import { NativeTeachingForm } from '../teaching/NativeTeachingForm'
import { AcademicPortal } from '../schedule/AcademicPortal'
import { ScheduleData } from '../schedule/ScheduleModel'
import { YearTerm, termLabel, termOf } from '../schedule/ScheduleParity'
import { readSchedule } from '../schedule/ScheduleStore'
import { IOSIconBadge } from '../../ui/ios/IOSVisuals'
import { xuexitongHelp } from '../study/XuexitongClient'
import { xuexitongSignIn } from '../study/XuexitongSession'

/** SwiftUI AuthEntryView or its Profile/Learning credential sheet at v1.3.2. */
@Component
export struct TeachingLoginScreen {
  @Prop firstRun: boolean = true
  @Prop learningOnly: boolean = false
  @Prop @Watch('closeWeb') modalBack: number = 0
  onDone: () => void = () => {}
  onDemo: () => void = () => {}
  onSkip: () => void = () => {}
  onClose: () => void = () => {}
  onManual: (() => void) | undefined = undefined
  onActivity: (busy: boolean) => void = () => {}
  onPortal: (open: boolean) => void = () => {}
  @StorageProp('nishiTeachingLogoutPending') private logoutPending: boolean = false
  @StorageProp('nishiTeachingLoginBack') @Watch('closeWeb') backSignal: number = 0
  @State @Watch('portalChanged') private web: boolean = false
  @State @Watch('publishActivity') private busy: boolean = false
  @State @Watch('publishActivity') private nativeBusy: boolean = false
  @State private learningSelected: boolean = true
  @State private xxtAccount: string = ''
  @State private xxtPassword: string = ''
  @State @Watch('publishActivity') private xxtBusy: boolean = false
  @State private feedback: string = ''
  @State private saved: boolean = false
  @State private year: number = 2026
  @State private term: number = 1
  private serial: number = 0
  private live: boolean = false

  aboutToAppear(): void {
    this.live = true
    this.xxtAccount = AppStorage.get<string>('nishiXuexitongAccount') ?? ''
    this.portalChanged()
  }

  aboutToDisappear(): void {
    this.live = false
    this.serial++
    if (this.firstRun) AppStorage.setOrCreate<boolean>('nishiTeachingLoginPortal', false)
    this.onPortal(false)
    this.onActivity(false)
  }

  private portalChanged(): void {
    const shown: boolean = this.live && this.web
    if (this.firstRun) AppStorage.setOrCreate<boolean>('nishiTeachingLoginPortal', shown)
    this.onPortal(shown)
  }

  private publishActivity(): void {
    this.onActivity(this.live && this.working())
  }

  private working(): boolean {
    return this.busy || this.nativeBusy || this.xxtBusy
  }

  /** Real Xuexitong login through the protocol layer — no fake success. */
  private async submitXuexitong(): Promise<void> {
    if (this.working() || this.logoutPending) return
    const ticket: number = ++this.serial
    this.xxtBusy = true
    this.feedback = ''
    try {
      const ctx = this.getUIContext().getHostContext()
      if (!ctx) throw new Error('NO_CONTEXT')
      const noticesSaved = await xuexitongSignIn(this.xxtAccount, this.xxtPassword, ctx)
      if (!this.live || this.serial !== ticket) return
      const persistent = AppStorage.get<boolean>('nishiLearningPersistent') !== false
      if (!persistent || !noticesSaved) {
        const warning = persistent ? '通知暂未更新，请在通知页刷新' :
          (noticesSaved ? '本次登录仅在当前运行期间有效' : '通知暂未更新，重启后需重新登录')
        this.getUIContext().getPromptAction().showToast({ message: '课表已同步，' + warning })
      }
      this.xxtPassword = ''
      this.onDone()
    } catch (error) {
      if (this.live && this.serial === ticket) {
        const code: string = error instanceof Error ? error.message : ''
        this.feedback = xuexitongHelp(code)
      }
    } finally {
      if (this.live && this.serial === ticket) this.xxtBusy = false
    }
  }

  private async beginWeb(): Promise<void> {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined || this.working() || this.logoutPending) return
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
    if (this.working()) return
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
      const next: ScheduleData = await importTeachingWebSchedule(ctx, payload, year, term)
      if (!this.live || this.serial !== ticket) return
      this.saved = true
      this.feedback = '已从网页导入 ' + next.courses.length + ' 个课程格子，学期：' + termLabel(termOf(next), false) + '。这不会登录原生教务账户。'
    } catch (error) {
      if (this.live && this.serial === ticket) this.feedback = error instanceof Error && error.message === 'WEB_OWNER_MISMATCH' ?
        teachingHelp(error.message) : '未能读取课表，请确认教务已登录，已有数据未改动'
    } finally {
      if (this.live && this.serial === ticket) {
        this.web = false
        this.busy = false
      }
    }
  }

  @Builder
  private navTitle() {
    Row({ space: 4 }) {
      if (!this.firstRun) {
        Button({ type: ButtonType.Normal }) {
          Text('关闭').fontSize(15).fontColor($r('app.color.nishi_ios_accent_ink')).textAlign(TextAlign.Start)
        }.constraintSize({ minWidth: 58, minHeight: 44 }).backgroundColor(Color.Transparent).padding(5)
          .enabled(!this.working()).onClick(() => this.onClose())
      } else Blank().width(58)
      Text(this.learningOnly ? '同步学习通' : (this.firstRun ? '登录泥石' : '教务登录'))
        .fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center).layoutWeight(1)
      Blank().width(58)
    }.width('100%').constraintSize({ minHeight: 44 }).padding({ left: 11, right: 11 })
      .backgroundColor($r('app.color.nishi_ios_canvas'))
  }

  @Builder
  private loginMode(label: string, learning: boolean) {
    Button({ type: ButtonType.Normal }) {
      Text(label).fontSize(14).fontWeight(this.learningSelected === learning ? 600 : 400)
        .fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center).width('100%').padding(6)
    }.layoutWeight(1).constraintSize({ minHeight: 30 }).borderRadius(8).padding(0)
      .backgroundColor(this.learningSelected === learning ? $r('app.color.nishi_ios_card') : Color.Transparent)
      .accessibilityText(label + (this.learningSelected === learning ? '，已选中' : ''))
      .enabled(!this.working()).onClick(() => { this.learningSelected = learning })
  }

  @Builder
  private entryIntro() {
    Column({ space: 8 }) {
      Image($r('app.media.app_icon')).width(64).height(64).borderRadius(16).accessibilityText('泥石')
      Text('泥石').fontSize(34).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
        .textAlign(TextAlign.Center)
      Text('第三方课表与校园生活助手（非学校官方）').fontSize(15)
        .fontColor($r('app.color.nishi_ios_secondary')).textAlign(TextAlign.Center)
    }.width('100%').padding({ top: 12 })
    Row({ space: 2 }) {
      this.loginMode('学习通', true)
      this.loginMode('教务系统', false)
    }.width('100%').padding(3).borderRadius(10).backgroundColor($r('app.color.nishi_ios_surface'))
      .margin({ top: 2 })
  }

  @Builder
  private entryAlternatives() {
    Button('免登录体验离线演示模式').width('100%').constraintSize({ minHeight: 44 })
      .fontSize(16).fontWeight(500).borderRadius(12).backgroundColor($r('app.color.nishi_ios_accent_soft'))
      .fontColor($r('app.color.nishi_ios_accent_ink')).enabled(!this.working()).onClick(() => this.onDemo())
    Button({ type: ButtonType.Normal }) {
      Text('再看一遍引导').fontSize(13).fontColor($r('app.color.nishi_ios_secondary')).textAlign(TextAlign.Center)
    }.width('100%').constraintSize({ minHeight: 44 }).backgroundColor(Color.Transparent)
      .enabled(!this.working()).onClick(() => this.onSkip())
    if (this.onManual !== undefined) {
      Button({ type: ButtonType.Normal }) {
        Text('仅手动使用课表').width('100%').textAlign(TextAlign.Center)
          .fontSize(16).fontColor($r('app.color.nishi_ios_accent_ink')).padding(8)
      }.width('100%').constraintSize({ minHeight: 44 }).borderRadius(10)
        .backgroundColor($r('app.color.nishi_ios_accent_soft')).enabled(!this.working())
        .onClick(() => { if (this.onManual !== undefined) this.onManual() })
      Text('无需登录即可手动加课，之后可在「我的」登录教务。')
        .width('100%').fontSize(12).textAlign(TextAlign.Center).fontColor($r('app.color.nishi_ios_secondary'))
    }
  }

  /** AuthEntryView.loginScreen 学习通 branch wired to the real XuexitongClient protocol. */
  @Builder
  private xuexitongForm() {
    Column({ space: 12 }) {
      TextInput({ text: this.xxtAccount, placeholder: '学习通手机号 / 账号' })
        .width('100%').constraintSize({ minHeight: 44 }).maxLength(64).fontSize(17)
        .fontColor($r('app.color.nishi_ios_ink')).placeholderColor($r('app.color.nishi_ios_secondary'))
        .backgroundColor($r('app.color.nishi_ios_card')).borderRadius(8)
        .border({ width: 0.5, color: $r('app.color.nishi_ios_strong_line') })
        .accessibilityText('学习通手机号 / 账号').enabled(!this.working())
        .onChange((value: string) => { this.xxtAccount = value })
      TextInput({ text: this.xxtPassword, placeholder: '密码' }).type(InputType.Password).showPasswordIcon(true)
        .width('100%').constraintSize({ minHeight: 44 }).maxLength(64).fontSize(17)
        .fontColor($r('app.color.nishi_ios_ink')).placeholderColor($r('app.color.nishi_ios_secondary'))
        .backgroundColor($r('app.color.nishi_ios_card')).borderRadius(8)
        .border({ width: 0.5, color: $r('app.color.nishi_ios_strong_line') })
        .accessibilityText('密码').enabled(!this.working())
        .onChange((value: string) => { this.xxtPassword = value })
        .onSubmit(() => {
          if (this.xxtAccount.trim() !== '' && this.xxtPassword !== '') this.submitXuexitong()
        })
      Button({ type: ButtonType.Normal }) {
        Text(this.xxtBusy ? '正在登录…' : '登录学习通并同步课表').fontSize(16).fontWeight(600)
          .fontColor(this.xxtAccount.trim() !== '' && this.xxtPassword !== '' ? Color.White : $r('app.color.nishi_ios_secondary'))
          .width('100%').textAlign(TextAlign.Center).padding({ top: 9, bottom: 9 })
      }.width('100%').constraintSize({ minHeight: 44 }).borderRadius(10)
        .backgroundColor(this.xxtAccount.trim() !== '' && this.xxtPassword !== '' ?
          $r('app.color.nishi_ios_login_button') : $r('app.color.nishi_ios_surface'))
        .enabled(!this.working() && this.xxtAccount.trim() !== '' && this.xxtPassword !== '')
        .onClick(() => this.submitXuexitong())
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private credentialContent() {
    NativeTeachingForm({ webBusy: this.busy, onWeb: () => this.beginWeb(),
      onActivity: (active: boolean) => { this.nativeBusy = active },
      onSuccess: (_schedule: ScheduleData) => this.onDone() })
  }

  @Builder
  private importedContent() {
    Column({ space: 12 }) {
      IOSIconBadge({ icon: $r('app.media.nishi_ios_calendar'), tint: $r('app.color.nishi_ios_green'),
        back: $r('app.color.nishi_ios_green_soft'), badgeSize: 54 })
      Text('课表已导入').fontSize(22).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
      Text(this.feedback).width('100%').fontSize(14).textAlign(TextAlign.Center).fontColor($r('app.color.nishi_ios_secondary'))
      Button('完成').width('100%').constraintSize({ minHeight: 44 }).fontSize(16).borderRadius(10)
        .fontColor(Color.White).backgroundColor($r('app.color.nishi_ios_login_button')).onClick(() => this.onDone())
    }.width('100%').padding(14).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private webPortal() {
    AcademicPortal({ scope: 'schedule', year: this.year, semester: this.term,
      onClose: () => this.closeWeb(),
      onScheduleResponse: (payload: string, year: number, term: number) => this.acceptSchedule(payload, year, term) })
  }

  @Builder
  private webSheet() {
    // iOS AcademicCredentialForm presents the web import with .sheet, not an instant replacement.
    Column() {
      this.webPortal()
    }.width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
  }

  /** Profile already hosts this screen in a sheet; a nested bindSheet does not present. */
  private webCover(): TransitionEffect {
    return TransitionEffect.asymmetric(
      TransitionEffect.move(TransitionEdge.END).combine(TransitionEffect.OPACITY),
      TransitionEffect.move(TransitionEdge.END).combine(TransitionEffect.OPACITY)
    ).animation({ duration: 280, curve: Curve.FastOutSlowIn })
  }

  build() {
    Stack() {
      Column() {
        this.navTitle()
        Scroll() {
          Column({ space: this.firstRun ? 22 : 12 }) {
            if (this.saved) this.importedContent()
            else {
              if (this.firstRun) this.entryIntro()
              if ((this.firstRun && this.learningSelected) || this.learningOnly) this.xuexitongForm()
              else this.credentialContent()
              if (this.feedback !== '') {
                Text(this.feedback).width('100%').fontSize(13).fontColor($r('app.color.nishi_ios_red'))
                  .padding(12).borderRadius(12).backgroundColor($r('app.color.nishi_ios_red_soft'))
              }
            }
            if (this.firstRun) this.entryAlternatives()
          }.width('100%').constraintSize({ maxWidth: 500 }).alignItems(HorizontalAlign.Start)
            .padding({ left: this.firstRun ? 24 : 20, right: this.firstRun ? 24 : 20, top: this.firstRun ? 6 : 20, bottom: 32 })
        }
        .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Auto)
      }.width('100%').height('100%')
      if (!this.firstRun && this.web) {
        Column() {
          this.webPortal()
        }.width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
          .transition(this.webCover())
      }
    }.width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
      .bindSheet(this.firstRun && this.web, this.webSheet(), {
        height: SheetSize.LARGE, backgroundColor: $r('app.color.nishi_ios_canvas'), dragBar: true, showClose: false,
        shouldDismiss: (action: SheetDismiss) => {
          if (this.working()) return
          action.dismiss()
        },
        onDisappear: () => { if (this.firstRun) this.web = false }
      })
  }
}
