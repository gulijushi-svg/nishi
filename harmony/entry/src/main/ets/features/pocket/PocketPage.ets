import { IOSInlineNavigationBar, IOSSectionHeader } from '../../ui/ios/IOSVisuals'
import { PocketAccountSnapshot, PocketClient, PocketError, PocketSmsChallenge } from './PocketProtocol'
import { activatePocket, logoutPocket, newPocketClient, restorePocket } from './PocketNative'
import { PocketBoard } from './PocketBoard'

@Component
export struct PocketPage {
  onClose: () => void = () => {}
  @StorageProp('nishiStudentId') studentId: string = ''
  @StorageProp('nishiDemoMode') @Watch('modeChanged') demo: boolean = false
  @StorageProp('nishiPocketBack') @Watch('back') backSignal: number = 0
  @State private account: string = ''
  @State private password: string = ''
  @State private reveal: boolean = false
  @State private busy: boolean = false
  @State private message: string = ''
  @State private isError: boolean = false
  @State private status: PocketAccountSnapshot = new PocketAccountSnapshot()
  @State private sms: boolean = false
  @State private code: string = ''
  @State private active: boolean = false
  private challenge: PocketSmsChallenge = new PocketSmsChallenge()
  private client: PocketClient = newPocketClient()
  private alive: boolean = false

  aboutToAppear(): void {
    this.alive = true
    this.modeChanged()
  }

  private modeChanged(): void {
    this.cancelSms()
    this.password = ''
    this.reveal = false
    this.status = new PocketAccountSnapshot()
    this.account = this.demo ? '' : this.studentId
    this.active = this.demo
    this.busy = false
    if (!this.demo) this.restore()
  }

  aboutToDisappear(): void {
    this.alive = false
    this.password = ''
    this.code = ''
    AppStorage.setOrCreate<boolean>('nishiPocketNested', false)
  }

  private async restore(): Promise<void> {
    this.busy = true
    try {
      const client: PocketClient = await restorePocket()
      if (!this.alive || this.demo) return
      if (client.snapshot().loggedIn) {
        this.client = client
        this.status = client.snapshot()
      }
    } catch {
      if (this.alive) this.fail('暂时无法读取本机的 PU 口袋登录状态，请重新登录')
    } finally {
      if (this.alive) { this.active = true; this.busy = false }
    }
  }

  private fail(text: string): void {
    this.message = text
    this.isError = true
  }

  private canLogin(): boolean {
    return !this.busy && this.account.trim().length > 0 && this.password.length > 0
  }

  private back(): void {
    if (this.status.loggedIn || this.busy) return
    if (this.sms) this.cancelSms()
    else this.onClose()
  }

  private cancelSms(): void {
    this.sms = false
    this.code = ''
    this.challenge = new PocketSmsChallenge()
    this.client = newPocketClient()
    this.message = ''
    AppStorage.setOrCreate<boolean>('nishiPocketNested', false)
  }

  private masked(): string {
    const phone: string = this.challenge.phone
    return phone.length < 7 ? '绑定手机' : phone.slice(0, 3) + '****' + phone.slice(-4)
  }

  private async sendCode(): Promise<void> {
    if (this.demo || !this.sms || this.busy) return
    this.busy = true
    this.message = ''
    try {
      await this.client.sendVerifyCode(this.challenge.phone)
      if (this.alive) { this.message = '验证码已发送'; this.isError = false }
    } catch (error) {
      if (this.alive) this.fail(error instanceof PocketError ? error.message : '验证码发送失败，请稍后再试')
    } finally {
      if (this.alive) this.busy = false
    }
  }

  private async submitLogin(): Promise<void> {
    if (this.demo || this.busy || (this.sms ? this.code.length < 4 : !this.canLogin())) return
    this.busy = true
    this.message = ''
    AppStorage.setOrCreate<boolean>('nishiPocketNested', true)
    try {
      if (this.sms) {
        const c: PocketSmsChallenge = this.challenge
        await this.client.loginSms(c.phone, this.code, c.username, c.sid, this.account)
      } else {
        const next: PocketSmsChallenge | undefined = await this.client.login(this.account, this.password)
        if (!this.alive || this.demo) return
        if (next !== undefined) {
          this.challenge = next
          this.sms = true
          this.password = ''
          this.reveal = false
          return
        }
      }
      if (!this.alive || this.demo) return
      this.code = ''
      this.password = ''
      this.reveal = false
      this.sms = false
      this.challenge = new PocketSmsChallenge()
      await activatePocket(this.client)
      if (this.alive && !this.demo) this.status = this.client.snapshot()
    } catch (error) {
      if (!this.alive) return
      if (this.client.snapshot().loggedIn) this.client = newPocketClient()
      this.fail(error instanceof PocketError ? error.message : '登录失败，请稍后再试')
    } finally {
      if (this.alive) {
        this.busy = false
        AppStorage.setOrCreate<boolean>('nishiPocketNested', this.sms)
      }
    }
  }

  private async logout(reason: string): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      await logoutPocket(this.client)
      if (!this.alive) return
      this.cancelSms()
      this.account = this.status.studentId || this.studentId
      this.status = new PocketAccountSnapshot()
      if (reason) this.fail(reason)
    } catch {
      if (this.alive) this.fail('无法清除本机的 PU 口袋登录状态，请重试')
    } finally {
      if (this.alive) this.busy = false
    }
  }

  @Builder
  private smsForm() {
    IOSSectionHeader({ title: '短信验证' })
    Column({ space: 4 }) {
      Text('验证码将发到 ' + this.masked()).width('100%').fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
      TextInput({ text: this.code, placeholder: '短信验证码' }).type(InputType.Number).maxLength(10)
        .fontSize(17).fontColor($r('app.color.nishi_ios_ink')).placeholderColor($r('app.color.nishi_ios_secondary'))
        .backgroundColor(Color.Transparent).padding(0).enabled(!this.busy)
        .onChange((value: string) => { this.code = value })
      Button('发送验证码').backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_ios_accent_ink'))
        .enabled(!this.busy).onClick(() => this.sendCode())
      Button('验证并登录').backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_ios_accent_ink'))
        .enabled(!this.busy && this.code.length >= 4).onClick(() => this.submitLogin())
      Button('返回账号密码登录').backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_ios_accent_ink'))
        .enabled(!this.busy).onClick(() => this.cancelSms())
    }.width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(16)
      .backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private loginView() {
    Scroll() {
      Column({ space: 12 }) {
        Column() {
          Row() {
            Text('学校').fontSize(17).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
            Text('郑州师范学院').fontSize(17).fontColor($r('app.color.nishi_ios_secondary'))
          }.width('100%').constraintSize({ minHeight: 44 })
          Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
          TextInput({ text: this.account, placeholder: '学号或手机号' })
            .width('100%').constraintSize({ minHeight: 44 }).fontSize(17).maxLength(64)
            .fontColor($r('app.color.nishi_ios_ink')).placeholderColor($r('app.color.nishi_ios_secondary'))
            .backgroundColor(Color.Transparent).borderRadius(0).padding({ left: 0, right: 0 })
            .enabled(!this.demo && !this.busy && !this.sms).accessibilityText('学号或手机号')
            .onChange((value: string) => { this.account = value })
        }.width('100%').padding({ left: 16, right: 16, top: 4, bottom: 4 }).borderRadius(16)
          .backgroundColor($r('app.color.nishi_ios_card'))
        Text('学校固定为郑州师范学院。学号默认是教务学号，可以改成 PU 口袋账号，再填密码。')
          .width('100%').fontSize(13).lineHeight(18).fontColor($r('app.color.nishi_ios_secondary'))
          .padding({ left: 16, right: 16 })

        if (this.demo) {
          Column({ space: 8 }) {
            Text('离线演示').fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
            Text('演示模式不连接 PU 口袋').fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
          }.width('100%').padding(24).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
        } else if (this.sms) this.smsForm()
        else {
          Column({ space: 6 }) {
            Row({ space: 8 }) {
              TextInput({ text: this.password, placeholder: 'PU 口袋密码' })
                .type(this.reveal ? InputType.Normal : InputType.Password).showPasswordIcon(false)
                .layoutWeight(1).constraintSize({ minHeight: 44 }).fontSize(17).maxLength(128)
                .fontColor($r('app.color.nishi_ios_ink')).placeholderColor($r('app.color.nishi_ios_secondary'))
                .backgroundColor(Color.Transparent).accessibilityText('PU 口袋密码')
                .enabled(!this.busy).onSubmit(() => this.submitLogin())
                .onChange((value: string) => { this.password = value })
              Button(this.reveal ? '隐藏' : '显示', { type: ButtonType.Normal })
                .fontSize(14).fontColor($r('app.color.nishi_ios_accent_ink'))
                .backgroundColor(Color.Transparent).constraintSize({ minHeight: 44 })
                .accessibilityText(this.reveal ? '隐藏密码' : '显示密码')
                .onClick(() => { this.reveal = !this.reveal })
            }.width('100%')
            Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
            Button({ type: ButtonType.Normal }) {
              Text(this.busy ? '登录中…' : '登录').fontSize(17).fontWeight(600).fontColor(this.canLogin() ? Color.White : $r('app.color.nishi_ios_secondary'))
                .width('100%').textAlign(TextAlign.Center).padding({ top: 10, bottom: 10 })
            }.width('100%').constraintSize({ minHeight: 44 }).borderRadius(10)
              .backgroundColor(this.canLogin() ? $r('app.color.nishi_ios_login_button') : $r('app.color.nishi_ios_surface'))
              .enabled(this.canLogin()).accessibilityText('登录').onClick(() => this.submitLogin())
          }.width('100%').padding({ left: 16, right: 16, top: 8, bottom: 8 }).borderRadius(16)
            .backgroundColor($r('app.color.nishi_ios_card'))
          Text('仅在本机安全存储中保存登录状态。密码只用于登录 PU 口袋。')
            .width('100%').fontSize(13).lineHeight(18).fontColor($r('app.color.nishi_ios_secondary'))
            .padding({ left: 16, right: 16 })
        }
        if (!this.demo && this.message.length > 0) {
          Text(this.message).width('100%').fontSize(13).fontColor(this.isError ?
            $r('app.color.nishi_ios_red') : $r('app.color.nishi_ios_green'))
            .padding(12).borderRadius(12).backgroundColor(this.isError ?
              $r('app.color.nishi_ios_red_soft') : $r('app.color.nishi_ios_green_soft'))
        }
      }.width('100%').constraintSize({ maxWidth: 650 }).alignItems(HorizontalAlign.Start)
        .padding({ left: 16, right: 16, top: 8, bottom: 24 })
    }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
  }

  build() {
    Column() {
      if (!this.demo && this.status.loggedIn) {
        if (this.message.length > 0) {
          Text(this.message).fontSize(13).fontColor($r('app.color.nishi_ios_red')).padding(10)
        }
        PocketBoard({ client: this.client, account: this.status, onClose: this.onClose,
          onLogout: (reason: string) => this.logout(reason) })
      } else {
        IOSInlineNavigationBar({ title: 'PU 口袋', backLabel: '返回', onBack: () => this.back() })
        if (this.active) this.loginView()
        else LoadingProgress().width(28).height(28)
      }
    }.width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
  }
}
