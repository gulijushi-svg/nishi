import { bundleManager, common, Want } from '@kit.AbilityKit'
import { window } from '@kit.ArkUI'
import { webview } from '@kit.ArkWeb'
import { IOSInlineNavigationBar, IOSStatusPill } from '../../../ui/ios/IOSVisuals'
import { clearIdentitySession } from '../PickupIdentityStore'
import {
  PddQuizOption, PddQuizQuestion, PickupCredential, PickupExpressDetail, PickupExpressItem,
  PickupPlatformError, PickupTrackPoint, TbAccountOption, parseCookieHeader, pickupDelay,
  pickupPlatformLabel
} from './PickupModels'
import { savePickupQrPng } from './PickupNativeWire'
import { cleanStationUserAgent, enablePickupWebCookies, pickupSession } from './PickupSession'

const PDD_QR_SCAN_URI: string = 'pinduoduo://com.xunmeng.pinduoduo/qr_scan.html?show_album_button=true'

function brandAccent(platform: string, dark: boolean): string {
  if (platform === 'pdd') return dark ? '#FF9D96' : '#B4231B'
  if (platform === 'taobao' || platform === 'cainiao') return dark ? '#FFB36F' : '#A94700'
  return dark ? '#8AB4F8' : '#00396F'
}

// ---------------------------------------------------------------------------
// 1. Pinduoduo native QR login modal (matches PddQrLoginDialog.kt)
// ---------------------------------------------------------------------------

@Component
export struct PddQrLoginModal {
  onSuccess: () => void = () => {}
  onClose: () => void = () => {}
  @State private qrContent: string = ''
  @State private hint: string = '正在生成二维码…'
  @State private busy: boolean = false
  @State private smsMode: boolean = false
  @State private smsCode: string = ''
  @State private quiz: PddQuizQuestion | undefined = undefined
  @State private quizOrder: number = 1
  @State private quizMsg: string = ''
  @State private selectedKeys: string[] = []
  @State private verifyUrl: string = ''
  @State private webReady: boolean = false
  private secretKey: string = ''
  private ticket: string = ''
  private vat: string = ''
  private salt: string = ''
  private alive: boolean = false
  private pollEpoch: number = 0
  private verifyPoll: number = -1
  private webCtrl: webview.WebviewController = new webview.WebviewController()
  private ownedWindow: window.Window | undefined = undefined

  aboutToAppear(): void {
    this.alive = true
    this.protect()
    this.startFlow()
  }

  aboutToDisappear(): void {
    this.alive = false
    this.pollEpoch++
    this.stopVerifyPoll()
    this.restorePrivacy()
  }

  private async protect(): Promise<void> {
    try {
      const ctx = this.getUIContext().getHostContext()
      if (ctx === undefined) return
      const host = await window.getLastWindow(ctx)
      if (!this.alive) return
      if (!host.getWindowProperties().isPrivacyMode) {
        await host.setWindowPrivacyMode(true)
        this.ownedWindow = host
      }
      if (!this.alive) await this.restorePrivacy()
    } catch { /* ignore */ }
  }

  private async restorePrivacy(): Promise<void> {
    const host = this.ownedWindow
    this.ownedWindow = undefined
    if (host !== undefined) {
      try { await host.setWindowPrivacyMode(false) } catch { /* ignore */ }
    }
  }

  private toast(msg: string): void {
    if (msg !== '' && this.alive) {
      this.getUIContext().getPromptAction().showToast({ message: msg })
    }
  }

  private stopVerifyPoll(): void {
    if (this.verifyPoll >= 0) clearInterval(this.verifyPoll)
    this.verifyPoll = -1
  }

  private async startFlow(): Promise<void> {
    const epoch: number = ++this.pollEpoch
    this.stopVerifyPoll()
    this.smsMode = false
    this.smsCode = ''
    this.quiz = undefined
    this.quizMsg = ''
    this.selectedKeys = []
    this.verifyUrl = ''
    this.qrContent = ''
    this.hint = '正在生成二维码…'
    this.busy = false

    try {
      while (this.alive && epoch === this.pollEpoch) {
        const qr = await pickupSession.pdd.genQr()
        if (!this.alive || epoch !== this.pollEpoch) return
        this.secretKey = qr.secretKey
        this.qrContent = qr.qrContent
        this.hint = '请用拼多多 App 扫码确认。仅在自己的设备上展示此码。'

        const tk: string = await this.pollQr(qr.secretKey, epoch)
        if (!this.alive || epoch !== this.pollEpoch) return
        if (tk === '') {
          this.qrContent = ''
          this.hint = '二维码已过期，正在刷新…'
          continue
        }
        this.ticket = tk
        this.qrContent = ''
        this.hint = '已确认，正在登录…'
        const auth = await pickupSession.pdd.authTicket(tk, qr.secretKey)
        if (!this.alive || epoch !== this.pollEpoch) return
        if (auth.status === 'ok' && auth.credential !== undefined) {
          await this.finishLogin(auth.credential)
          return
        }
        await this.handleVerify(auth.verifyAuthToken, epoch)
        return
      }
    } catch (err) {
      if (!this.alive || epoch !== this.pollEpoch) return
      const msg: string = err instanceof PickupPlatformError ? err.message : '扫码登录失败，请稍后重试'
      this.hint = msg
      this.qrContent = ''
    }
  }

  private async pollQr(secretKey: string, epoch: number): Promise<string> {
    while (this.alive && epoch === this.pollEpoch) {
      const check = await pickupSession.pdd.checkQr(secretKey)
      if (!this.alive || epoch !== this.pollEpoch) return ''
      if (check.status === 'ticket') return check.ticket
      if (check.status === 'expired') return ''
      await pickupDelay(3000)
    }
    return ''
  }

  private async handleVerify(vat: string, epoch: number): Promise<void> {
    this.vat = vat
    let type: number = -1
    try {
      const pre = await pickupSession.pdd.vcPreCk(vat)
      if (!this.alive || epoch !== this.pollEpoch) return
      this.salt = pre.salt
      type = await pickupSession.pdd.obtainCaptcha(vat, pre.salt)
    } catch { /* fall through to quiz / webview */ }
    if (!this.alive || epoch !== this.pollEpoch) return
    if (type >= 1 && type <= 3) {
      this.smsMode = true
      this.hint = '安全验证：验证码已发送到绑定手机号，请输入短信验证码'
      return
    }
    try {
      const q: PddQuizQuestion | undefined = await pickupSession.pdd.challengeCaptcha(vat, this.salt)
      if (!this.alive || epoch !== this.pollEpoch) return
      if (q !== undefined) {
        this.quiz = q
        this.quizOrder = 1
        this.quizMsg = ''
        this.selectedKeys = []
        this.hint = '安全验证：请选择正确答案'
        return
      }
    } catch { /* fall through to official verification webview */ }
    try {
      const again = await pickupSession.pdd.authTicket(this.ticket, this.secretKey)
      if (!this.alive || epoch !== this.pollEpoch) return
      if (again.status === 'ok' && again.credential !== undefined) {
        await this.finishLogin(again.credential)
        return
      }
      if (again.verifyAuthToken !== '') this.vat = again.verifyAuthToken
    } catch { /* keep vat */ }
    if (!this.alive || epoch !== this.pollEpoch) return
    this.hint = '请在下方拼多多官方页面完成安全验证'
    this.verifyUrl = pickupSession.pdd.verifyPageUrl(this.vat, this.secretKey, this.ticket)
    this.startVerifyPoll()
  }

  private startVerifyPoll(): void {
    this.stopVerifyPoll()
    this.verifyPoll = setInterval(() => {
      if (!this.alive || this.verifyUrl === '' || this.busy) return
      let header: string = ''
      try { header = webview.WebCookieManager.fetchCookieSync('https://mobile.yangkeduo.com/') } catch { return }
      const map: Record<string, string> = parseCookieHeader(header)
      const tok: string = map['PDDAccessToken'] ?? ''
      if (tok !== '') {
        this.stopVerifyPoll()
        const extra: Record<string, string> = {}
        if (map['pdd_user_id'] !== undefined) extra['pdd_user_id'] = map['pdd_user_id']
        if (map['pdd_user_uin'] !== undefined) extra['pdd_uin'] = map['pdd_user_uin']
        this.finishLogin(new PickupCredential('pdd', tok, extra, Date.now()))
      }
    }, 1200)
  }

  private async submitSms(): Promise<void> {
    if (this.busy || this.smsCode.trim() === '') return
    this.busy = true
    try {
      const ok: boolean = await pickupSession.pdd.userVerify(this.vat, this.salt, this.smsCode.trim())
      if (!this.alive) return
      if (!ok) {
        this.toast('验证码校验未通过，请重试')
        this.busy = false
        return
      }
      const auth = await pickupSession.pdd.authTicket(this.ticket, this.secretKey, this.vat, 1)
      if (!this.alive) return
      if (auth.status === 'ok' && auth.credential !== undefined) {
        await this.finishLogin(auth.credential)
        return
      }
      this.smsMode = false
      this.verifyUrl = pickupSession.pdd.verifyPageUrl(this.vat, this.secretKey, this.ticket)
      this.startVerifyPoll()
    } catch {
      this.toast('验证失败，请检查网络后重试')
    } finally {
      if (this.alive) this.busy = false
    }
  }

  private async submitQuiz(): Promise<void> {
    const q: PddQuizQuestion | undefined = this.quiz
    if (this.busy || q === undefined || this.selectedKeys.length === 0) return
    this.busy = true
    this.quizMsg = ''
    try {
      const code: number = await pickupSession.pdd.challengeVerify(
        this.vat, this.salt, q.questionId, this.selectedKeys, this.quizOrder
      )
      if (!this.alive) return
      if (code === 0) {
        const auth = await pickupSession.pdd.authTicket(this.ticket, this.secretKey, this.vat, 1)
        if (!this.alive) return
        if (auth.status === 'ok' && auth.credential !== undefined) {
          await this.finishLogin(auth.credential)
          return
        }
        this.quiz = undefined
        this.toast('验证通过但服务端仍要求验证，请重新扫码')
      } else if (code === 3002) {
        const next: PddQuizQuestion | undefined = await pickupSession.pdd.challengeCaptcha(this.vat, this.salt)
        if (!this.alive) return
        if (next !== undefined) {
          this.quiz = next
          this.quizOrder = this.quizOrder + 1
          this.selectedKeys = []
          this.quizMsg = '答案不正确，请再试一次'
        } else {
          this.quiz = undefined
          this.toast('验证异常，请关闭后重新扫码')
        }
      } else {
        this.quizMsg = '提交失败（code=' + code.toString() + '），请重试'
      }
    } catch {
      this.quizMsg = '提交失败，请检查网络后重试'
    } finally {
      if (this.alive) this.busy = false
    }
  }

  private async manualFinishVerify(): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      const auth = await pickupSession.pdd.authTicket(this.ticket, this.secretKey, this.vat, 1)
      if (!this.alive) return
      if (auth.status === 'ok' && auth.credential !== undefined) {
        await this.finishLogin(auth.credential)
        return
      }
      this.toast('服务端仍要求验证（可能已过期），请关闭后重新扫码')
    } catch {
      this.toast('收尾失败，请检查网络后重试')
    } finally {
      if (this.alive) this.busy = false
    }
  }

  private async finishLogin(cred: PickupCredential): Promise<void> {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    this.pollEpoch++
    this.stopVerifyPoll()
    await pickupSession.saveCredential(ctx, cred)
    this.toast('拼多多登录成功')
    this.onSuccess()
  }

  private async saveQr(openPddScanner: boolean = false): Promise<void> {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined || this.qrContent === '') return
    const result: string = await savePickupQrPng(ctx, this.qrContent)
    if (result === 'saved') {
      if (openPddScanner) {
        const opened: boolean = await this.launchPddScanner(ctx)
        this.toast(opened ? '已保存登录码，请在拼多多扫一扫相册选择首张图片' : '已保存登录码，请打开拼多多 App 扫一扫相册识别')
      } else {
        this.toast('已保存登录码，使用后请删除')
      }
    } else if (result === 'failed') {
      this.toast('保存图片失败')
    }
  }

  private async launchPddScanner(ctx: common.Context): Promise<boolean> {
    try {
      if (!bundleManager.canOpenLink(PDD_QR_SCAN_URI)) return false
      const uiCtx: common.UIAbilityContext = ctx as common.UIAbilityContext
      const want: Want = {
        action: 'ohos.want.action.viewData',
        entities: ['entity.system.browsable'],
        uri: PDD_QR_SCAN_URI
      }
      await uiCtx.startAbility(want)
      return true
    } catch {
      return false
    }
  }

  private toggleQuizOption(key: string): void {
    const q: PddQuizQuestion | undefined = this.quiz
    if (q === undefined) return
    if (q.correctAnswerCnt <= 1) {
      this.selectedKeys = [key]
      return
    }
    const idx: number = this.selectedKeys.indexOf(key)
    const next: string[] = this.selectedKeys.slice()
    if (idx >= 0) next.splice(idx, 1)
    else if (next.length < q.correctAnswerCnt) next.push(key)
    this.selectedKeys = next
  }

  private allQuizImages(): boolean {
    const q: PddQuizQuestion | undefined = this.quiz
    if (q === undefined || q.options.length === 0) return false
    return q.options.every((opt: PddQuizOption) => opt.value.startsWith('https://'))
  }

  private quizRows(): PddQuizOption[][] {
    const q: PddQuizQuestion | undefined = this.quiz
    if (q === undefined) return []
    const rows: PddQuizOption[][] = []
    for (let i: number = 0; i < q.options.length; i += 3) {
      rows.push(q.options.slice(i, i + 3))
    }
    return rows
  }

  build() {
    Column() {
      Row() {
        Text('拼多多 · 扫码登录').fontSize(18).fontWeight(FontWeight.Bold)
          .fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
        Button('关闭', { type: ButtonType.Normal })
          .constraintSize({ minHeight: 40 }).padding({ left: 12, right: 12 })
          .fontSize(15).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
          .onClick(() => this.onClose())
      }.width('100%').padding({ left: 16, right: 8, top: 10, bottom: 8 })
      if (this.verifyUrl !== '') {
        Column({ space: 8 }) {
          Text(this.hint).fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
          Web({ src: this.verifyUrl, controller: this.webCtrl })
            .width('100%').layoutWeight(1).borderRadius(16).clip(true)
            .javaScriptAccess(true).domStorageAccess(true).fileAccess(false).geolocationAccess(false)
            .mixedMode(MixedMode.None)
            .onControllerAttached(() => { this.webReady = true })
            .onSslErrorEventReceive((event: OnSslErrorEventReceiveEvent) => { event.handler.handleCancel() })
          Button(this.busy ? '处理中…' : '已完成验证，继续登录', { type: ButtonType.Normal })
            .width('100%').constraintSize({ minHeight: 46 }).borderRadius(14)
            .fontSize(15).fontWeight(600).fontColor(Color.White)
            .backgroundColor($r('app.color.nishi_ios_login_button'))
            .enabled(!this.busy).onClick(() => { this.manualFinishVerify() })
        }.width('100%').layoutWeight(1).padding({ left: 16, right: 16, bottom: 16 })
      } else {
        Scroll() {
          Column({ space: 14 }) {
            Text(this.hint).fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
              .textAlign(TextAlign.Center).width('100%')
            if (!this.smsMode && this.quiz === undefined) {
              if (this.qrContent !== '') {
                Column() {
                  QRCode(this.qrContent).width(240).height(240)
                    .color(Color.Black).backgroundColor(Color.White)
                }.padding(16).backgroundColor(Color.White).borderRadius(20)
                  .shadow({ radius: 8, color: '#14000000', offsetY: 3 })
                Text('仅限本人扫码，请勿转发给他人。请选择本机保存，使用后请删除登录码。')
                  .fontSize(12).fontColor($r('app.color.nishi_ios_secondary')).textAlign(TextAlign.Center)
                Row({ space: 10 }) {
                  Button('保存并扫码', { type: ButtonType.Normal }).layoutWeight(1)
                    .constraintSize({ minHeight: 46 }).borderRadius(14)
                    .fontSize(15).fontWeight(600).fontColor(Color.White)
                    .backgroundColor($r('app.color.nishi_ios_login_button'))
                    .onClick(() => { this.saveQr(true) })
                  Button('刷新二维码', { type: ButtonType.Normal }).layoutWeight(1)
                    .constraintSize({ minHeight: 46 }).borderRadius(14)
                    .fontSize(15).fontWeight(FontWeight.Medium)
                    .fontColor($r('app.color.nishi_ios_accent_ink'))
                    .backgroundColor($r('app.color.nishi_ios_card'))
                    .border({ width: 1, color: $r('app.color.nishi_ios_line') })
                    .onClick(() => { this.startFlow() })
                }.width('100%')
              } else {
                Column({ space: 14 }) {
                  LoadingProgress().width(36).height(36).color($r('app.color.nishi_ios_accent'))
                  if (this.hint.indexOf('失败') >= 0 || this.hint.indexOf('初始化') >= 0) {
                    Button('重新生成二维码', { type: ButtonType.Normal })
                      .constraintSize({ minHeight: 44 }).borderRadius(14)
                      .fontColor(Color.White).backgroundColor($r('app.color.nishi_ios_login_button'))
                      .onClick(() => { this.startFlow() })
                  }
                }.padding(36).alignItems(HorizontalAlign.Center)
              }
            }
            if (this.smsMode) {
              TextInput({ text: this.smsCode, placeholder: '短信验证码' })
                .maxLength(6).type(InputType.Number).fontSize(16)
                .padding({ left: 14, right: 14 }).constraintSize({ minHeight: 50 })
                .backgroundColor($r('app.color.nishi_ios_card')).borderRadius(12)
                .border({ width: 1, color: $r('app.color.nishi_ios_strong_line') })
                .onChange((v: string) => { this.smsCode = v })
              Button(this.busy ? '验证中…' : '验证并登录', { type: ButtonType.Normal })
                .width('100%').constraintSize({ minHeight: 46 }).borderRadius(14)
                .fontSize(16).fontWeight(600).fontColor(Color.White)
                .backgroundColor($r('app.color.nishi_ios_login_button'))
                .enabled(!this.busy && this.smsCode.trim() !== '')
                .onClick(() => { this.submitSms() })
            }
            if (this.quiz !== undefined) {
              Column({ space: 10 }) {
                Text((this.quiz.desc || '请选择正确答案') +
                  (this.quiz.correctAnswerCnt > 1 ? '（需选 ' + this.quiz.correctAnswerCnt.toString() + ' 项）' : '（单选）'))
                  .fontSize(16).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
                if (this.quizMsg !== '') {
                  Text(this.quizMsg).fontSize(13).fontColor($r('app.color.nishi_ios_red'))
                }
                if (this.allQuizImages()) {
                  ForEach(this.quizRows(), (row: PddQuizOption[]) => {
                    Row({ space: 6 }) {
                      ForEach(row, (opt: PddQuizOption) => {
                        Stack({ alignContent: Alignment.TopEnd }) {
                          Image(opt.value).width('100%').aspectRatio(1).objectFit(ImageFit.Cover)
                            .borderRadius(8)
                          if (this.selectedKeys.indexOf(opt.key) >= 0) {
                            Text('✓').fontSize(12).fontWeight(FontWeight.Bold).fontColor(Color.White)
                              .width(22).height(22).textAlign(TextAlign.Center).borderRadius(11)
                              .backgroundColor($r('app.color.nishi_ios_accent')).margin(4)
                          }
                        }.layoutWeight(1).borderRadius(8)
                          .border({
                            width: this.selectedKeys.indexOf(opt.key) >= 0 ? 2 : 1,
                            color: this.selectedKeys.indexOf(opt.key) >= 0 ?
                              $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_line')
                          })
                          .onClick(() => { this.toggleQuizOption(opt.key) })
                      }, (opt: PddQuizOption) => opt.key + ':' + (this.selectedKeys.indexOf(opt.key) >= 0 ? '1' : '0'))
                    }.width('100%')
                  }, (row: PddQuizOption[]) => row.map((o: PddQuizOption) => o.key).join(','))
                } else {
                  ForEach(this.quiz.options, (opt: PddQuizOption) => {
                    Row({ space: 10 }) {
                      Text(this.selectedKeys.indexOf(opt.key) >= 0 ? '●' : '○')
                        .fontSize(16).fontColor(this.selectedKeys.indexOf(opt.key) >= 0 ?
                          $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_secondary'))
                      Text(opt.value).fontSize(15).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
                    }.width('100%').padding(12).borderRadius(10)
                      .backgroundColor($r('app.color.nishi_ios_card'))
                      .border({
                        width: 1,
                        color: this.selectedKeys.indexOf(opt.key) >= 0 ?
                          $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_line')
                      })
                      .onClick(() => { this.toggleQuizOption(opt.key) })
                  }, (opt: PddQuizOption) => opt.key + ':' + (this.selectedKeys.indexOf(opt.key) >= 0 ? '1' : '0'))
                }
                Button(this.busy ? '提交中…' : '提交答案', { type: ButtonType.Normal })
                  .width('100%').constraintSize({ minHeight: 46 }).borderRadius(14)
                  .fontSize(16).fontWeight(600).fontColor(Color.White)
                  .backgroundColor($r('app.color.nishi_ios_login_button'))
                  .enabled(!this.busy && this.selectedKeys.length > 0 &&
                    (this.quiz.correctAnswerCnt <= 1 || this.selectedKeys.length === this.quiz.correctAnswerCnt))
                  .onClick(() => { this.submitQuiz() })
              }.width('100%').alignItems(HorizontalAlign.Start)
            }
          }.width('100%').constraintSize({ maxWidth: 460 }).padding({ left: 20, right: 20, top: 16, bottom: 32 })
            .alignItems(HorizontalAlign.Center)
        }.width('100%').layoutWeight(1).align(Alignment.Top)
      }
    }.width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
  }
}

// ---------------------------------------------------------------------------
// 2. SF Geetest v4 modal (matches CaptchaActivity.kt)
// ---------------------------------------------------------------------------

class SfCaptchaJsBridge {
  private handler: (payload: string) => void

  constructor(handler: (payload: string) => void) {
    this.handler = handler
  }

  postMessage(payload: string): void {
    this.handler(payload)
  }
}

@Component
export struct SfGeetestModal {
  onResult: (json: string) => void = () => {}
  onClose: () => void = () => {}
  private ctrl: webview.WebviewController = new webview.WebviewController()
  private bridge: SfCaptchaJsBridge = new SfCaptchaJsBridge((payload: string) => {
    this.onResult(payload)
  })
  private ownedWindow: window.Window | undefined = undefined
  private alive: boolean = false

  aboutToAppear(): void {
    this.alive = true
    this.protect()
  }

  aboutToDisappear(): void {
    this.alive = false
    this.restorePrivacy()
  }

  private async protect(): Promise<void> {
    try {
      const ctx = this.getUIContext().getHostContext()
      if (ctx === undefined) return
      const host = await window.getLastWindow(ctx)
      if (!this.alive) return
      if (!host.getWindowProperties().isPrivacyMode) {
        await host.setWindowPrivacyMode(true)
        this.ownedWindow = host
      }
      if (!this.alive) await this.restorePrivacy()
    } catch { /* ignore */ }
  }

  private async restorePrivacy(): Promise<void> {
    const host = this.ownedWindow
    this.ownedWindow = undefined
    if (host !== undefined) {
      try { await host.setWindowPrivacyMode(false) } catch { /* ignore */ }
    }
  }

  build() {
    Stack() {
      Column().width('100%').height('100%').backgroundColor('#88000000').onClick(() => this.onClose())
      Column({ space: 8 }) {
        Row() {
          Text('安全验证').fontSize(17).fontWeight(FontWeight.Bold).fontColor('#1C1B1F').layoutWeight(1)
          Text('关闭').fontSize(14).fontColor('#174B8E').padding({ left: 10, right: 4, top: 4, bottom: 4 })
            .onClick(() => this.onClose())
        }.width('100%')
        Text('完成验证后将自动向该手机号发送短信验证码').fontSize(12).fontColor('#5A5A5F').width('100%')
        Web({ src: $rawfile('sf_geetest.html'), controller: this.ctrl })
          .width('100%').height(320).backgroundColor(Color.White).borderRadius(10).clip(true)
          .javaScriptAccess(true).domStorageAccess(true).fileAccess(false).geolocationAccess(false)
          .mixedMode(MixedMode.None)
          .javaScriptProxy({
            object: this.bridge,
            name: 'AndroidCaptcha',
            methodList: ['postMessage'],
            controller: this.ctrl
          })
          .onSslErrorEventReceive((event: OnSslErrorEventReceiveEvent) => { event.handler.handleCancel() })
      }.width('90%').constraintSize({ maxWidth: 420 }).padding(16).borderRadius(16)
        .backgroundColor(Color.White)
    }.width('100%').height('100%')
  }
}

// ---------------------------------------------------------------------------
// 3. Taobao WebView auto-capture login modal (matches WebViewLoginDialog.kt)
// ---------------------------------------------------------------------------

@Component
export struct TaobaoWebLoginModal {
  @Prop loginUrl: string = 'https://login.m.taobao.com/login.htm'
  @Prop fullLogin: boolean = true
  @Prop presetCookies: string = ''
  onCaptured: (cookieHeader: string) => void = () => {}
  onClose: () => void = () => {}
  @State private notice: string = '请核对收件账号。登录完成后会自动返回泥石。'
  private ctrl: webview.WebviewController = new webview.WebviewController()
  private pollTimer: number = -1
  private alive: boolean = false
  private delivered: boolean = false
  private initialUnb: string = ''
  private leftVerification: boolean = false
  private ownedWindow: window.Window | undefined = undefined

  aboutToAppear(): void {
    this.alive = true
    enablePickupWebCookies()
    if (this.fullLogin && this.presetCookies === '') {
      // Clear stale Taobao web cookies so "切换淘宝账号" doesn't auto-capture the old account.
      clearIdentitySession('taobao')
    }
    this.protect()
    this.applyPreset()
    this.pollTimer = setInterval(() => { this.checkCookies() }, 1200)
  }

  aboutToDisappear(): void {
    this.alive = false
    if (this.pollTimer >= 0) clearInterval(this.pollTimer)
    this.pollTimer = -1
    this.restorePrivacy()
  }

  private async protect(): Promise<void> {
    try {
      const ctx = this.getUIContext().getHostContext()
      if (ctx === undefined) return
      const host = await window.getLastWindow(ctx)
      if (!this.alive) return
      if (!host.getWindowProperties().isPrivacyMode) {
        await host.setWindowPrivacyMode(true)
        this.ownedWindow = host
      }
      if (!this.alive) await this.restorePrivacy()
    } catch { /* ignore */ }
  }

  private async restorePrivacy(): Promise<void> {
    const host = this.ownedWindow
    this.ownedWindow = undefined
    if (host !== undefined) {
      try { await host.setWindowPrivacyMode(false) } catch { /* ignore */ }
    }
  }

  private applyPreset(): void {
    if (this.presetCookies === '') return
    const pairs: string[] = this.presetCookies.split(';')
    for (let i: number = 0; i < pairs.length; i++) {
      const kv: string = pairs[i].trim()
      if (kv.indexOf('=') <= 0) continue
      const attrs: string = kv + '; Domain=.taobao.com; Path=/; Secure; SameSite=None'
      try { webview.WebCookieManager.configCookieSync('https://www.taobao.com/', attrs) } catch { /* ignore */ }
      try { webview.WebCookieManager.configCookieSync('https://login.m.taobao.com/', attrs) } catch { /* ignore */ }
    }
    try {
      const initMap = parseCookieHeader(webview.WebCookieManager.fetchCookieSync('https://www.taobao.com/'))
      this.initialUnb = initMap['unb'] ?? ''
    } catch { /* ignore */ }
  }

  private isAllowed(url: string): boolean {
    if (url === '' || url === 'about:blank') return true
    const m = url.match(/^https:\/\/([^\/?#:@]+)(?::443)?(?:[\/?#]|$)/i)
    if (m === null || m[1] === undefined) return false
    const host: string = m[1].toLowerCase()
    return host === 'taobao.com' || host.endsWith('.taobao.com') ||
      host === 'tmall.com' || host.endsWith('.tmall.com') ||
      host === 'alipay.com' || host.endsWith('.alipay.com')
  }

  private checkCookies(): void {
    if (!this.alive || this.delivered) return
    let header: string = ''
    try { header = webview.WebCookieManager.fetchCookieSync('https://www.taobao.com/') } catch { header = '' }
    let loginHeader: string = ''
    try { loginHeader = webview.WebCookieManager.fetchCookieSync('https://login.m.taobao.com/') } catch { loginHeader = '' }
    const combined: string = [loginHeader, header].filter((s: string) => s !== '').join('; ')
    const map: Record<string, string> = parseCookieHeader(combined)
    const unb: string = map['unb'] ?? ''
    const c2: string = map['cookie2'] ?? ''
    if (unb !== '' && c2 !== '' && (this.fullLogin || unb !== this.initialUnb || this.leftVerification)) {
      this.delivered = true
      if (this.pollTimer >= 0) clearInterval(this.pollTimer)
      try { webview.WebCookieManager.saveCookieAsync().catch(() => {}) } catch { /* ignore */ }
      this.onCaptured(combined)
    }
  }

  build() {
    Column() {
      IOSInlineNavigationBar({
        title: this.fullLogin ? '淘宝网页登录' : '淘宝安全验证',
        backLabel: '关闭',
        onBack: () => this.onClose(),
        showRefresh: true,
        refreshReady: true,
        onRefresh: () => { try { this.ctrl.refresh() } catch { /* ignore */ } }
      })
      Text(this.notice).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
        .padding({ left: 16, right: 16, top: 4, bottom: 8 }).width('100%')
      Web({ src: this.loginUrl, controller: this.ctrl })
        .width('100%').layoutWeight(1).backgroundColor(Color.White)
        .javaScriptAccess(true).domStorageAccess(true).fileAccess(false).geolocationAccess(false)
        .mixedMode(MixedMode.None).cacheMode(CacheMode.Online)
        .onControllerAttached(() => {
          enablePickupWebCookies()
          try {
            const cleaned: string = cleanStationUserAgent(this.ctrl.getUserAgent())
            if (cleaned !== '') this.ctrl.setCustomUserAgent(cleaned)
          } catch { /* keep default UA */ }
        })
        .onLoadIntercept((event: OnLoadInterceptEvent) => {
          const req: WebResourceRequest = event.data
          if (!req.isMainFrame()) return false
          if (this.isAllowed(req.getRequestUrl())) return false
          this.notice = '已阻止跳转到非淘宝官方页面'
          return true
        })
        .onPageEnd((event: OnPageEndEvent) => {
          const u: string = event.url
          this.leftVerification = u.indexOf('login.m.taobao.com') < 0 && u.indexOf('/iv/') < 0
          this.checkCookies()
        })
        .onSslErrorEventReceive((event: OnSslErrorEventReceiveEvent) => {
          event.handler.handleCancel()
          this.notice = '无法验证官方页面安全连接'
        })
    }.width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
  }
}

// ---------------------------------------------------------------------------
// 4. Express Detail & Logistics Timeline Sheet (matches ExpressDetailSheet)
// ---------------------------------------------------------------------------

@Component
export struct ExpressDetailSheetView {
  @Prop item: PickupExpressItem = new PickupExpressItem()
  @Prop detail: PickupExpressDetail | undefined = undefined
  @Prop loading: boolean = false
  @Prop error: string = ''
  @StorageProp('nishiAppAppearance') appearance: string = 'system'
  onCopy: (val: string) => void = () => {}
  onRetry: () => void = () => {}

  private accent(): string {
    return brandAccent(this.item.platform, this.appearance === 'dark')
  }

  private metaLine(): string {
    const d: PickupExpressDetail | undefined = this.detail
    if (d === undefined) return ''
    const parts: string[] = []
    if (d.courier !== '') parts.push('快递 ' + d.courier)
    if (d.fromTo !== '') parts.push(d.fromTo)
    if (d.sender !== '') parts.push('寄 ' + d.sender)
    if (d.receiver !== '') parts.push('收 ' + d.receiver)
    return parts.join('  ·  ')
  }

  build() {
    Scroll() {
      Column({ space: 12 }) {
        Row({ space: 10 }) {
          if ((this.detail?.goodsImage ?? this.item.imageUrl) !== '') {
            Image(this.detail?.goodsImage || this.item.imageUrl).width(48).height(48)
              .borderRadius(10).objectFit(ImageFit.Cover)
          } else {
            Text(pickupPlatformLabel(this.item.platform).slice(0, 1))
              .fontSize(20).fontWeight(FontWeight.Bold).fontColor(this.accent())
              .width(48).height(48).textAlign(TextAlign.Center).borderRadius(10)
              .backgroundColor($r('app.color.nishi_ios_surface'))
          }
          Column({ space: 3 }) {
            Text(this.detail?.goodsName || this.item.summary || this.item.station || '包裹详情')
              .fontSize(15).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
              .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            if (this.item.trackingNo !== '') {
              Text(this.item.trackingNo).fontFamily('monospace').fontSize(12)
                .fontColor($r('app.color.nishi_ios_secondary'))
                .onClick(() => this.onCopy(this.item.trackingNo))
            }
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          if (this.detail !== undefined && this.detail.statusDesc !== '') {
            IOSStatusPill({
              text: this.detail.statusDesc,
              tint: this.accent(),
              back: $r('app.color.nishi_ios_surface')
            })
          }
        }.width('100%')

        if (this.metaLine() !== '') {
          Text(this.metaLine()).fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
            .width('100%').maxLines(2)
        }
        Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))

        if (this.loading) {
          Column({ space: 12 }) {
            ForEach([0, 1, 2, 3], (i: number) => {
              Row().width('100%').height(16).borderRadius(4).backgroundColor($r('app.color.nishi_ios_surface'))
            }, (i: number) => i.toString())
          }.width('100%')
        } else if (this.detail !== undefined && this.detail.tracks.length > 0) {
          Column() {
            ForEach(this.detail.tracks, (t: PickupTrackPoint, idx: number) => {
              Row({ space: 10 }) {
                Column() {
                  Circle().width(9).height(9)
                    .fill(idx === 0 ? $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_line'))
                  if (idx < (this.detail?.tracks.length ?? 0) - 1) {
                    Column().width(2).height(44).backgroundColor($r('app.color.nishi_ios_line'))
                  }
                }.width(12).alignItems(HorizontalAlign.Center)
                Column({ space: 3 }) {
                  Row({ space: 8 }) {
                    Text(t.opName || '物流更新').fontSize(13)
                      .fontWeight(idx === 0 ? FontWeight.Bold : FontWeight.Normal)
                      .fontColor(idx === 0 ? $r('app.color.nishi_ios_ink') : $r('app.color.nishi_ios_secondary'))
                      .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                    if (t.opTime !== '') {
                      Text(t.opTime).fontSize(11).fontColor($r('app.color.nishi_ios_secondary'))
                    }
                  }.width('100%')
                  if (t.description !== '') {
                    Text(t.description).fontSize(12).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
                  }
                }.layoutWeight(1).alignItems(HorizontalAlign.Start).padding({ bottom: 12 })
              }.width('100%').alignItems(VerticalAlign.Top)
            }, (t: PickupTrackPoint, idx: number) => idx.toString() + ':' + t.opTime)
          }.width('100%')
        } else {
          Column({ space: 10 }) {
            Text(this.error || '暂无物流详情').fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
            Button('重试', { type: ButtonType.Normal }).constraintSize({ minHeight: 40 })
              .borderRadius(12).fontSize(14).fontColor($r('app.color.nishi_ios_accent_ink'))
              .backgroundColor(Color.Transparent)
              .border({ width: 1, color: $r('app.color.nishi_ios_line') })
              .onClick(() => this.onRetry())
          }.width('100%').padding({ top: 16, bottom: 16 })
        }
      }.width('100%').padding({ left: 20, right: 20, top: 8, bottom: 32 }).alignItems(HorizontalAlign.Start)
    }.width('100%').constraintSize({ maxHeight: '72%' }).scrollBar(BarState.Off)
  }
}
