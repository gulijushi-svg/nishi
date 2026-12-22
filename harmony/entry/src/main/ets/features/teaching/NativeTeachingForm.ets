import { common } from '@kit.AbilityKit'
import { ScheduleData } from '../schedule/ScheduleModel'
import { loginTeaching, teachingHelp } from './TeachingActions'

/** The standard native 教务账号登录 form. No background browser or synthetic success. */
@Component
export struct NativeTeachingForm {
  @Prop webBusy: boolean = false
  onWeb: (() => void) | undefined = undefined
  onActivity: (active: boolean) => void = () => {}
  onSuccess: (schedule: ScheduleData) => void = (_schedule: ScheduleData): void => {}
  @StorageProp('nishiTeachingRemembered') remembered: boolean = false
  @StorageProp('nishiTeachingLogoutPending') @Watch('redactOnLogout') private logoutPending: boolean = false
  @StorageProp('nishiStudentId') savedAccount: string = ''
  @State private account: string = ''
  @State private secret: string = ''
  @State private remember: boolean = true
  @State private busy: boolean = false
  @State private feedback: string = ''
  private live: boolean = false

  aboutToAppear(): void {
    this.live = true
    if (this.savedAccount !== '') this.account = this.savedAccount
  }

  aboutToDisappear(): void {
    this.live = false
    this.secret = ''
    this.onActivity(false)
  }

  private redactOnLogout(): void {
    if (!this.logoutPending) return
    this.account = ''
    this.secret = ''
    this.feedback = ''
  }

  private usable(): boolean {
    return !this.logoutPending && this.account.trim() !== '' && (this.secret !== '' || this.remembered && this.account.trim() === this.savedAccount)
  }

  private async submitTeachingForm(): Promise<void> {
    if (!this.usable() || this.busy || this.webBusy) return
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    this.feedback = ''
    this.busy = true
    this.onActivity(true)
    try {
      const schedule: ScheduleData = await loginTeaching(ctx, this.account, this.secret, this.remember)
      if (this.live) this.onSuccess(schedule)
    } catch (error) {
      if (this.live) this.feedback = teachingHelp(error instanceof Error ? error.message : 'UNAVAILABLE')
    } finally {
      this.secret = ''
      if (this.live) {
        this.busy = false
        this.onActivity(false)
      }
    }
  }

  private canEdit(): boolean { return !this.busy && !this.webBusy && !this.logoutPending }

  @Builder
  private fields() {
    TextInput({ text: this.account, placeholder: '学号' }).type(InputType.Number).enterKeyType(EnterKeyType.Next)
      .width('100%').constraintSize({ minHeight: 44 }).maxLength(48)
      .fontSize(17).fontColor($r('app.color.nishi_ios_ink')).borderRadius(8).id('nishi-teaching-account')
      .backgroundColor($r('app.color.nishi_ios_card')).border({ width: 0.5, color: $r('app.color.nishi_ios_strong_line') })
      .placeholderColor($r('app.color.nishi_ios_secondary')).accessibilityText('学号').enabled(this.canEdit())
      .onChange((value: string) => { this.account = value })
      .onSubmit(() => { this.getUIContext().getFocusController().requestFocus('nishi-teaching-secret') })
    TextInput({ text: this.secret,
      placeholder: this.remembered && this.account.trim() === this.savedAccount ? '教务密码 · 已在本机保存' : '教务密码' })
      .type(InputType.Password).showPasswordIcon(true).enterKeyType(EnterKeyType.Go)
      .width('100%').constraintSize({ minHeight: 44 }).maxLength(192)
      .fontSize(17).fontColor($r('app.color.nishi_ios_ink')).borderRadius(8).id('nishi-teaching-secret')
      .backgroundColor($r('app.color.nishi_ios_card')).border({ width: 0.5, color: $r('app.color.nishi_ios_strong_line') })
      .placeholderColor($r('app.color.nishi_ios_secondary')).accessibilityText('教务密码').enabled(this.canEdit())
      .onChange((value: string) => { this.secret = value }).onSubmit(() => this.submitTeachingForm())
  }

  @Builder
  private busyOrError() {
    if (this.logoutPending || this.feedback !== '') {
      Text(this.logoutPending ? '上次退出尚未完成，请先在个人账户完成退出。' : this.feedback)
        .width('100%').fontSize(13).fontColor(this.logoutPending ?
          $r('app.color.nishi_ios_secondary') : $r('app.color.nishi_ios_red'))
        .backgroundColor(this.logoutPending ? $r('app.color.nishi_ios_card') : $r('app.color.nishi_ios_red_soft'))
        .padding(12).borderRadius(12).accessibilityDescription('登录状态')
    }
  }

  build() {
    Column({ space: 12 }) {
      this.fields()
      Text('需要验证码或密码登录失败时，改用网页登录并导入教务课表。网页导入不会登录原生教务账户。')
        .width('100%').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
      this.busyOrError()
      Button({ type: ButtonType.Normal }) {
        Row({ space: 8 }) {
          if (this.busy) {
            LoadingProgress().width(18).height(18).color(Color.White).accessibilityLevel('no')
          }
          Text(this.busy ? '正在登录并同步…' : '登录教务并同步课表与成绩')
            .fontSize(16).fontWeight(600).textAlign(TextAlign.Center).fontColor(this.canEdit() && !this.usable() ?
              $r('app.color.nishi_ios_secondary') : Color.White)
        }.width('100%').justifyContent(FlexAlign.Center).padding({ top: 9, bottom: 9 })
      }.width('100%').constraintSize({ minHeight: 44 }).borderRadius(10)
        .backgroundColor(this.usable() ? $r('app.color.nishi_ios_login_button') : $r('app.color.nishi_ios_surface'))
        .enabled(this.usable() && this.canEdit()).onClick(() => this.submitTeachingForm())
      if (this.onWeb !== undefined) {
        Button({ type: ButtonType.Normal }) {
          Text(this.webBusy ? '正在打开教务网页…' : '网页登录并导入课表')
            .fontSize(16).fontWeight(600).textAlign(TextAlign.Center).fontColor($r('app.color.nishi_ios_accent_ink'))
            .width('100%').padding({ top: 9, bottom: 9 })
        }.width('100%').constraintSize({ minHeight: 44 }).borderRadius(10)
          .backgroundColor($r('app.color.nishi_ios_accent_soft')).enabled(this.canEdit())
          .onClick(() => { if (this.onWeb !== undefined) this.onWeb() })
      }
      Row({ space: 8 }) {
        Column({ space: 2 }) {
          Text('在本机记住密码').fontSize(14).fontColor($r('app.color.nishi_ios_ink'))
          Text(this.remember ? '仅保存在系统安全存储中' : '本次不会记住密码')
            .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
        }.alignItems(HorizontalAlign.Start).layoutWeight(1)
        Toggle({ type: ToggleType.Switch, isOn: this.remember }).selectedColor($r('app.color.nishi_ios_green'))
          .constraintSize({ minWidth: 48, minHeight: 44 }).enabled(this.canEdit())
          .accessibilityText('在本机记住密码').onChange((value: boolean) => { this.remember = value })
      }.width('100%').constraintSize({ minHeight: 44 })
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
