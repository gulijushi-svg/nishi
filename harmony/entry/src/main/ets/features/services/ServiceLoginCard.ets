import { util } from '@kit.ArkTS'
import {
  clearCampusSmsBinding, loginCampus, logoutCampus, sendCampusSms, serviceError, smsRemaining, verifiedSmsPhone,
  waterClient
} from './ServiceSession'

@Component
export struct ServiceLoginCard {
  @Prop @Watch('reset') kind: string = 'water'
  @Prop showHeading: boolean = true
  @StorageProp('nishiDemoMode') @Watch('reset') demo: boolean = false
  @StorageProp('nishiFontScale') private textScale: number = 1
  @StorageProp('nishiWaterConnected') private waterConnected: boolean = false
  @StorageProp('nishiWashConnected') private washConnected: boolean = false
  @State private availableWidth: number = 360
  @State private phone: string = ''
  @State private captcha: string = ''
  @State private captchaKey: string = ''
  @State private imageData: string = ''
  @State private sms: string = ''
  @State private smsPhone: string = ''
  @State private seconds: number = 0
  @State private busy: boolean = false
  @State private message: string = ''
  private timer: number = -1
  private epoch: number = 0

  aboutToAppear(): void { this.reset() }
  aboutToDisappear(): void {
    this.epoch++
    clearInterval(this.timer)
    this.phone = ''
    this.sms = ''
    this.smsPhone = ''
    this.clearCaptcha()
  }

  private reset(): void {
    this.epoch++
    this.phone = ''
    this.sms = ''
    this.smsPhone = ''
    this.clearCaptcha()
    this.message = ''
    this.busy = false
    this.countdown()
  }

  private clearCaptcha(): void {
    this.captcha = ''
    this.captchaKey = ''
    this.imageData = ''
  }

  private countdown(): void {
    clearInterval(this.timer)
    this.seconds = smsRemaining(this.kind)
    if (!this.seconds) return
    this.timer = setInterval(() => {
      this.seconds = smsRemaining(this.kind)
      if (!this.seconds) clearInterval(this.timer)
    }, 1000)
  }

  private narrow(): boolean { return this.availableWidth < 264 || this.textScale >= 1.4 }
  private phoneOK(): boolean { return /^1\d{10}$/.test(this.phone) }
  private canSend(image: boolean): boolean {
    return this.phoneOK() && !this.busy && (image || (this.seconds === 0 &&
      (this.kind === 'wash' || (this.captchaKey !== '' && this.captcha.trim() !== ''))))
  }

  private async perform(action: string): Promise<void> {
    if (this.busy || this.demo) return
    if (action === 'login' && this.kind === 'water' && this.smsPhone !== this.phone) {
      this.message = '请先获取短信验证码'
      return
    }
    const tick = ++this.epoch
    const target = this.phone
    this.busy = true
    this.message = ''
    try {
      if (action === 'captcha') {
        this.clearCaptcha()
        const key = util.generateRandomUUID().replace(/-/g, '').substring(0, 10).toUpperCase()
        const data = await waterClient.fetchCaptcha(key)
        if (tick === this.epoch && this.phone === target && !this.demo) {
          this.captchaKey = key
          this.imageData = data
        }
      } else if (action === 'sms') {
        await sendCampusSms(this.kind, target, this.captcha.trim(), this.captchaKey)
        if (tick === this.epoch && !this.demo) {
          this.clearCaptcha()
          this.countdown()
          if (this.phone !== target) {
            if (this.kind === 'water') {
              this.smsPhone = ''
              this.message = '手机号已更改，请重新获取验证码'
            }
          } else {
            if (this.kind === 'water') this.smsPhone = verifiedSmsPhone('water') || target
            this.message = this.kind === 'water' ? '短信已发送，请查收' : '短信已发送'
          }
        }
      } else if (action === 'logout') {
        await logoutCampus(this.kind)
        if (tick === this.epoch) this.reset()
      } else {
        await loginCampus(this.kind, target, this.sms.trim(), () => tick === this.epoch && !this.demo && this.phone === target)
        if (tick === this.epoch) this.reset()
      }
    } catch (error) {
      if (tick === this.epoch) {
        if (action === 'sms') {
          this.clearCaptcha()
          this.countdown()
        }
        this.message = serviceError(error as Error)
      }
    } finally {
      if (tick === this.epoch) this.busy = false
    }
  }

  @Builder
  private field(label: string, inputType: InputType) {
    TextInput({ placeholder: label, text: inputType === InputType.PhoneNumber ? this.phone :
      (inputType === InputType.Normal ? this.captcha : this.sms) })
      .type(inputType).width('100%').constraintSize({ minHeight: 52 }).maxLength(inputType === InputType.PhoneNumber ? 11 : 8)
      .padding({ left: 14, right: 14 }).fontSize(16).borderRadius(12).fontColor($r('app.color.nishi_ios_ink'))
      .backgroundColor($r('app.color.nishi_ios_surface')).placeholderColor($r('app.color.nishi_ios_secondary'))
      .accessibilityText(label).enabled(!this.busy).onChange((value: string) => {
        if (inputType === InputType.PhoneNumber) {
          const next = value.replace(/\D/g, '')
          if (next !== this.phone) {
            this.phone = next
            this.sms = ''
            this.smsPhone = ''
            this.clearCaptcha()
            if (this.kind === 'water') clearCampusSmsBinding('water')
          }
        } else if (inputType === InputType.Normal) this.captcha = value
        else this.sms = value.replace(/\D/g, '')
      })
  }

  @Builder
  private codeButton(action: string, image: boolean) {
    Button({ type: ButtonType.Normal }) {
      if (image && this.imageData !== '') {
        Image(this.imageData).width(112).height(52).objectFit(ImageFit.Contain)
      } else {
        Text(image && !this.phoneOK() ? '先填手机号' : (!image && this.seconds > 0 ? this.seconds + 's 后重发' : action))
          .fontSize(image ? 12 : 15).fontWeight(600).width('100%').textAlign(TextAlign.Center)
          .fontColor(image ? $r('app.color.nishi_ios_secondary') : $r('app.color.nishi_ios_accent_ink'))
      }
    }.width(this.narrow() ? '100%' : 112).constraintSize({ minHeight: 52 }).borderRadius(12).padding(0)
      .backgroundColor(image ? $r('app.color.nishi_ios_surface') : Color.Transparent)
      .accessibilityText(image && this.imageData !== '' ? '刷新图形验证码' : action).enabled(this.canSend(image))
      .onClick(() => { this.perform(image ? 'captcha' : 'sms') })
  }

  @Builder
  private codeLine(label: string, action: string, inputType: InputType, image: boolean) {
    if (this.narrow()) {
      Column({ space: 6 }) {
        this.field(label, inputType)
        this.codeButton(action, image)
      }.width('100%')
    } else {
      Row({ space: 10 }) {
        Column() { this.field(label, inputType) }.layoutWeight(1)
        this.codeButton(action, image)
      }.width('100%')
    }
  }

  build() {
    Column({ space: 16 }) {
      if (this.demo) {
        Text('演示模式下无需登录').fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
      } else if (this.kind === 'wash' ? this.washConnected : this.waterConnected) {
        Text(this.kind === 'wash' ? '洗衣账户已登录' : '喝水账户已登录').fontSize(17).fontColor($r('app.color.nishi_ios_ink'))
        Button('退出登录').fontColor($r('app.color.nishi_ios_red')).backgroundColor(Color.Transparent)
          .enabled(!this.busy).onClick(() => { this.perform('logout') })
      } else {
        if (this.showHeading) {
          Column({ space: 6 }) {
            Text(this.kind === 'wash' ? '登录洗衣账户' : '登录喝水账户')
              .fontSize(22).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
            Text(this.kind === 'wash' ? '使用手机号和短信验证码登录，扫码即可查看洗衣机与订单' : '首次使用完成登录，之后即可直接接水')
              .fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
          }.width('100%').alignItems(HorizontalAlign.Start)
        }
        this.field('手机号', InputType.PhoneNumber)
        if (this.kind === 'water') this.codeLine('图形验证码', '获取图形码', InputType.Normal, true)
        this.codeLine('短信验证码', '发送验证码', InputType.Number, false)
        Button(this.busy ? '请稍候' : (this.kind === 'wash' ? '登录洗衣账户' : '登录喝水账户'), { type: ButtonType.Normal })
          .width('100%').constraintSize({ minHeight: 49 }).borderRadius(12).fontSize(16).fontWeight(600)
          .fontColor(Color.White).backgroundColor($r('app.color.nishi_ios_accent'))
          .enabled(!this.busy && this.phoneOK() && this.sms.length >= 4).onClick(() => { this.perform('login') })
        if (this.kind === 'water') {
          Text('登录信息加密保存在本机').fontSize(12).fontColor($r('app.color.nishi_ios_tertiary'))
        }
      }
      if (this.message !== '') Text(this.message).fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
    }.alignItems(HorizontalAlign.Start).width('100%').padding(20)
      .borderRadius(22).backgroundColor($r('app.color.nishi_ios_card'))
      .onAreaChange((_before: Area, after: Area) => {
        const width: number = Number(after.width) - 40
        if (width > 0 && width !== this.availableWidth) this.availableWidth = width
      })
  }
}
