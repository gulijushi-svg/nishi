import { common } from '@kit.AbilityKit'
import { ScheduleData } from '../schedule/ScheduleModel'
import { loginTeaching, teachingHelp } from './TeachingActions'

/** The standard native 教务账号登录 form. No background browser or synthetic success. */
@Component
export struct NativeTeachingForm {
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
    if (!this.usable() || this.busy) return
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    this.feedback = ''
    this.busy = true
    try {
      const schedule: ScheduleData = await loginTeaching(ctx, this.account, this.secret, this.remember)
      if (this.live) this.onSuccess(schedule)
    } catch (error) {
      if (this.live) this.feedback = teachingHelp(error instanceof Error ? error.message : 'UNAVAILABLE')
    } finally {
      this.secret = ''
      if (this.live) this.busy = false
    }
  }

  build() {
    Column({ space: 11 }) {
      Text('教务账号登录').fontSize(18).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_text'))
      Text('学号').fontSize(13).fontColor($r('app.color.nishi_muted'))
      TextInput({ text: this.account, placeholder: '请输入学号' }).type(InputType.Number).height(51).width('100%')
        .maxLength(48).fontSize(15).borderRadius(13).backgroundColor($r('app.color.nishi_surface_alt'))
        .placeholderColor($r('app.color.nishi_muted')).accessibilityText('学号').enabled(!this.busy && !this.logoutPending)
        .onChange((value: string) => { this.account = value })
      Text('密码').fontSize(13).fontColor($r('app.color.nishi_muted'))
      TextInput({ text: this.secret,
        placeholder: this.remembered && this.account.trim() === this.savedAccount ? '已保存密码，可直接登录' : '请输入密码' })
        .type(InputType.Password).height(51).width('100%').maxLength(192).fontSize(15).borderRadius(13)
        .backgroundColor($r('app.color.nishi_surface_alt')).placeholderColor($r('app.color.nishi_muted'))
        .accessibilityText('教务密码').enabled(!this.busy && !this.logoutPending).onChange((value: string) => { this.secret = value })
      Row({ space: 8 }) {
        Toggle({ type: ToggleType.Checkbox, isOn: this.remember }).enabled(!this.busy && !this.logoutPending)
          .accessibilityText('在本机记住密码').onChange((value: boolean) => { this.remember = value })
        Text('在本机记住密码').fontSize(13).fontColor($r('app.color.nishi_muted'))
      }.width('100%')
      Button(this.busy ? '正在登录并同步…' : '登录并同步课表').height(49).width('100%').fontSize(15).borderRadius(15)
        .backgroundColor($r('app.color.nishi_action')).fontColor($r('app.color.nishi_on_action'))
        .enabled(this.usable() && !this.busy).onClick(() => this.submitTeachingForm())
      if (this.logoutPending) {
        Text('上次退出尚未完成，请先在个人账户完成退出。')
          .width('100%').fontSize(13).lineHeight(19).fontColor($r('app.color.nishi_muted'))
      } else if (this.feedback !== '') {
        Text(this.feedback).width('100%').fontSize(13).lineHeight(19).fontColor($r('app.color.nishi_danger'))
      }
      Text(this.remember ? '密码加密保存在本机系统安全存储，不会上传到其他服务。' : '本次不会记住密码。')
        .fontSize(12).lineHeight(18).fontColor($r('app.color.nishi_muted'))
    }.width('100%').padding(15).alignItems(HorizontalAlign.Start).borderRadius(19)
      .backgroundColor($r('app.color.nishi_surface'))
  }
}
