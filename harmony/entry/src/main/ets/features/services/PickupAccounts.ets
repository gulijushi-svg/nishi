import { common } from '@kit.AbilityKit'
import { IOSInlineNavigationBar } from '../../ui/ios/IOSVisuals'
import { identityLabel } from './PickupIdentity'
import { PickupPlatformTile } from './pickup/PickupPlatformTile'
import {
  PickupPlatformError, TbAccountOption, isValidChinaMobile, taobaoMobileSuffix
} from './pickup/PickupModels'
import { PddQrLoginModal, SfGeetestModal, TaobaoWebLoginModal } from './pickup/PickupDialogs'
import { pickupSession } from './pickup/PickupSession'

/** Full Android PickupAccountScreen.kt parity: SF SMS+Geetest+YJY, Taobao Web/SMS+multi-account, PDD QR.
 * Never pass @State/@Prop-derived primitives into @Builder parameters (keeps ArkUI reactive). */
@Component
export struct PickupAccounts {
  @Prop initial: string = 'taobao'
  @Prop shown: string = ''
  @Prop signed: string[] = []
  @Prop relogin: string[] = []
  @Prop demo: boolean = false
  onBack: () => void = () => {}
  onChoices: () => void = () => {}
  onShowCode: (id: string) => void = () => {}
  onStation: () => void = () => {}
  onRefresh: () => void = () => {}
  onLogout: (id: string) => void = () => {}

  @State private selected: string = 'taobao'
  @State private busy: boolean = false
  @State private tbError: string = ''
  @State private tbCheckOfficial: boolean = false
  @State private tbUseSms: boolean = false
  @State private tbPhone: string = ''
  @State private tbSmsCode: string = ''
  @State private tbSmsSentTo: string = ''
  @State private tbAccounts: TbAccountOption[] = []
  @State private tbWebUrl: string = ''
  @State private tbWebFullLogin: boolean = true
  @State private tbPresetCookies: string = ''

  @State private sfPhone: string = ''
  @State private sfSmsCode: string = ''
  @State private sfSmsSentTo: string = ''
  @State private sfShowPaste: boolean = false
  @State private sfPasteToken: string = ''
  @State private sfGeetestOpen: boolean = false

  @State private pddQrOpen: boolean = false

  private captchaPhone: string = ''
  private alive: boolean = false

  aboutToAppear(): void {
    this.alive = true
    this.selected = this.initial === 'sf' || this.initial === 'pdd' ? this.initial : 'taobao'
    const sfSaved: string = pickupSession.credentials['sf']?.extra['mobile'] ?? ''
    if (sfSaved !== '') this.sfPhone = sfSaved
  }

  aboutToDisappear(): void {
    this.alive = false
  }

  private toast(msg: string): void {
    if (msg !== '' && this.alive) {
      this.getUIContext().getPromptAction().showToast({ message: msg })
    }
  }

  private connected(id: string): boolean {
    return !this.demo && this.signed.indexOf(id) >= 0 && this.relogin.indexOf(id) < 0
  }

  private needRelogin(id: string): boolean {
    return !this.demo && this.relogin.indexOf(id) >= 0
  }

  private statusLabel(id: string): string {
    if (this.demo) return '演示'
    if (this.needRelogin(id)) return '需重登'
    return this.connected(id) ? '已登录' : '未登录'
  }

  private tbSuffix(): string {
    const mobile: string = pickupSession.credentials['taobao']?.extra['mobile'] ?? ''
    return taobaoMobileSuffix(mobile)
  }

  // ---------- Taobao flows ----------

  private openTaobaoWeb(): void {
    if (this.busy || this.demo) return
    pickupSession.taobao.discardPendingLogin()
    this.tbError = ''
    this.tbCheckOfficial = false
    this.tbSmsSentTo = ''
    this.tbAccounts = []
    this.tbPresetCookies = ''
    this.tbWebFullLogin = true
    this.tbWebUrl = 'https://login.m.taobao.com/login.htm'
  }

  private async handleTaobaoWebCaptured(cookieHeader: string): Promise<void> {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    const full: boolean = this.tbWebFullLogin
    this.tbWebUrl = ''
    this.tbPresetCookies = ''
    if (ctx === undefined) return
    this.busy = true
    this.tbError = ''
    try {
      const cred = full
        ? await pickupSession.taobao.completeWebViewLogin(cookieHeader)
        : await pickupSession.taobao.completeRiskCheck(cookieHeader)
      await pickupSession.saveCredential(ctx, cred)
      this.tbSmsSentTo = ''
      this.tbSmsCode = ''
      this.tbAccounts = []
      this.tbUseSms = false
      this.toast('淘宝登录成功')
      this.onRefresh()
    } catch (err) {
      this.showTaobaoError(err as Error, '淘宝未确认网页登录，请在官方页面完成验证后重试')
    } finally {
      if (this.alive) this.busy = false
    }
  }

  private async sendTaobaoSms(): Promise<void> {
    if (this.busy || this.demo) return
    if (!isValidChinaMobile(this.tbPhone)) {
      this.toast('请输入 11 位手机号')
      return
    }
    this.busy = true
    this.tbSmsSentTo = ''
    this.tbError = ''
    this.tbCheckOfficial = false
    try {
      await pickupSession.taobao.sendSmsCode(this.tbPhone)
      this.tbSmsSentTo = this.tbPhone
      this.tbSmsCode = ''
      this.toast('验证码已发送')
    } catch (err) {
      this.showTaobaoError(err as Error, '未能发出短信，请尝试淘宝网页登录')
    } finally {
      if (this.alive) this.busy = false
    }
  }

  private async submitTaobaoSms(): Promise<void> {
    if (this.busy || this.demo) return
    if (this.tbPhone !== this.tbSmsSentTo || !/^\d{4}$/.test(this.tbSmsCode)) {
      this.toast('请先获取并填写 4 位验证码')
      return
    }
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    this.busy = true
    this.tbError = ''
    try {
      const r = await pickupSession.taobao.smsLogin(this.tbPhone, this.tbSmsCode)
      if (r.status === 'done' && r.credential !== undefined) {
        await pickupSession.saveCredential(ctx, r.credential)
        this.tbSmsSentTo = ''
        this.tbSmsCode = ''
        this.tbUseSms = false
        this.toast('淘宝登录成功')
        this.onRefresh()
      } else if (r.status === 'need_select') {
        this.tbAccounts = r.accounts
      } else if (r.status === 'risk_check' && r.riskUrl !== '') {
        this.tbPresetCookies = pickupSession.taobao.loginCookieHeader()
        this.tbWebFullLogin = false
        this.tbWebUrl = r.riskUrl
      }
    } catch (err) {
      this.showTaobaoError(err as Error, '未能完成短信登录，请使用淘宝网页登录')
    } finally {
      if (this.alive) this.busy = false
    }
  }

  private async selectTaobaoAccount(uniqId: string): Promise<void> {
    if (this.busy) return
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    this.busy = true
    this.tbError = ''
    try {
      const r = await pickupSession.taobao.selectAccount(uniqId)
      this.tbAccounts = []
      if (r.status === 'done' && r.credential !== undefined) {
        await pickupSession.saveCredential(ctx, r.credential)
        this.tbSmsSentTo = ''
        this.tbSmsCode = ''
        this.tbUseSms = false
        this.toast('淘宝登录成功')
        this.onRefresh()
      } else if (r.status === 'risk_check' && r.riskUrl !== '') {
        this.tbPresetCookies = pickupSession.taobao.loginCookieHeader()
        this.tbWebFullLogin = false
        this.tbWebUrl = r.riskUrl
      }
    } catch (err) {
      this.tbAccounts = []
      this.showTaobaoError(err as Error, '未能登录所选账号，请使用淘宝网页登录')
    } finally {
      if (this.alive) this.busy = false
    }
  }

  private showTaobaoError(err: Error, fallback: string): void {
    if (err instanceof PickupPlatformError) {
      this.tbCheckOfficial = err.kind === 'need_activate'
      this.tbError = err.message || fallback
    } else {
      this.tbCheckOfficial = false
      this.tbError = fallback
    }
  }

  // ---------- SF flows ----------

  private startSfCaptcha(): void {
    if (this.busy || this.demo) return
    if (!isValidChinaMobile(this.sfPhone)) {
      this.toast('请输入 11 位手机号')
      return
    }
    this.captchaPhone = this.sfPhone
    this.sfSmsSentTo = ''
    this.sfSmsCode = ''
    this.sfGeetestOpen = true
  }

  private async handleSfCaptcha(payload: string): Promise<void> {
    this.sfGeetestOpen = false
    const phone: string = this.captchaPhone
    this.captchaPhone = ''
    if (!isValidChinaMobile(phone) || this.busy) return
    try {
      const parsed = JSON.parse(payload) as Record<string, string>
      const lot: string = parsed['lot_number'] ?? ''
      const out: string = parsed['captcha_output'] ?? ''
      const pass: string = parsed['pass_token'] ?? ''
      const gen: string = parsed['gen_time'] ?? ''
      if (lot === '' || out === '' || pass === '' || gen === '') {
        this.toast('验证未通过，请重试')
        return
      }
      this.busy = true
      await pickupSession.sf.sendValidCode(phone, {
        'lot_number': lot,
        'captcha_output': out,
        'pass_token': pass,
        'gen_time': gen
      })
      this.sfSmsSentTo = phone
      this.toast('验证码已发送')
    } catch {
      this.toast('发送失败，请检查网络后重试')
    } finally {
      if (this.alive) this.busy = false
    }
  }

  private async submitSfSms(): Promise<void> {
    if (this.busy || this.demo) return
    if (this.sfPhone !== this.sfSmsSentTo || this.sfSmsCode.trim() === '') {
      this.toast('请先获取验证码')
      return
    }
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    this.busy = true
    try {
      const cred = await pickupSession.sf.loginByMobile(this.sfPhone, this.sfSmsCode.trim())
      await pickupSession.saveCredential(ctx, cred)
      this.sfSmsSentTo = ''
      this.sfSmsCode = ''
      this.toast('顺丰登录成功')
      this.onRefresh()
    } catch {
      this.toast('登录失败，请核对登录信息后重试')
    } finally {
      if (this.alive) this.busy = false
    }
  }

  private async saveSfToken(): Promise<void> {
    const clean: string = this.sfPasteToken.trim()
    if (clean === '') {
      this.toast('请粘贴 YJY-Auth token')
      return
    }
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    this.busy = true
    try {
      const cred = pickupSession.sf.loginWithToken(clean)
      await pickupSession.saveCredential(ctx, cred)
      this.sfPasteToken = ''
      this.sfShowPaste = false
      this.toast('顺丰凭据已保存')
      this.onRefresh()
    } catch {
      this.toast('保存失败，请稍后重试')
    } finally {
      if (this.alive) this.busy = false
    }
  }

  @Builder
  private platformCard(id: string) {
    PickupPlatformTile({
      label: identityLabel(id), status: this.statusLabel(id), selected: this.selected === id,
      relogin: this.needRelogin(id), disabled: this.busy, onSelect: () => {
        if (this.selected !== id && !this.busy) {
          this.selected = id
          this.tbError = ''
        }
      }
    }).layoutWeight(1)
  }

  build() {
    Stack() {
      Column() {
        IOSInlineNavigationBar({ title: '快递账号', backLabel: '返回快递', onBack: () => this.onBack() })
        Scroll() {
          Column({ space: 16 }) {
            Row({ space: 12 }) {
              Column({ space: 5 }) {
                Text('身份码显示平台').fontSize(16).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
                Text(this.demo ? '演示中无法登录快递账号' : this.shown)
                  .fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
              }.layoutWeight(1).alignItems(HorizontalAlign.Start)
              if (!this.demo) {
                Text('调整').fontSize(14).fontWeight(500).fontColor($r('app.color.nishi_ios_accent_ink'))
                Image($r('app.media.nishi_ios_arrow')).width(12).height(12).accessibilityLevel('no')
              }
            }.width('100%').padding({ left: 16, right: 16, top: 14, bottom: 14 })
              .borderRadius(18).backgroundColor($r('app.color.nishi_ios_card'))
              .accessibilityGroup(true).focusable(!this.demo).enabled(!this.demo && !this.busy)
              .onClick(() => this.onChoices())

            // Three platform selector tabs (reads this.selected / this.signed / this.relogin reactively)
            Row({ space: 8 }) {
              this.platformCard('sf')
              this.platformCard('taobao')
              this.platformCard('pdd')
            }.width('100%')

            // Active platform login panel
            Column({ space: 12 }) {
              if (this.selected === 'pdd') {
                Text('拼多多（多多驿站）· 扫码登录').fontSize(17).fontWeight(600)
                  .fontColor($r('app.color.nishi_ios_ink'))
                Text('在自己的另一台设备上展示二维码，用拼多多 App 扫码确认。请勿向他人发送登录二维码。')
                  .fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
                if (this.connected('pdd')) {
                  Text('拼多多已登录').fontSize(14).fontColor($r('app.color.nishi_ios_green'))
                  Button('查看拼多多身份码', { type: ButtonType.Normal }).width('100%')
                    .constraintSize({ minHeight: 46 }).borderRadius(14).fontSize(16).fontWeight(600)
                    .fontColor(Color.White).backgroundColor($r('app.color.nishi_ios_login_button'))
                    .onClick(() => this.onShowCode('pdd'))
                }
                Button('扫码登录', { type: ButtonType.Normal }).width('100%')
                  .constraintSize({ minHeight: 46 }).borderRadius(14).fontSize(16).fontWeight(600)
                  .fontColor(this.connected('pdd') ? $r('app.color.nishi_ios_accent_ink') : Color.White)
                  .backgroundColor(this.connected('pdd') ? Color.Transparent : $r('app.color.nishi_ios_login_button'))
                  .border({ width: this.connected('pdd') ? 1 : 0, color: $r('app.color.nishi_ios_strong_line') })
                  .enabled(!this.demo && !this.busy).onClick(() => { this.pddQrOpen = true })
                if (this.connected('pdd') || this.needRelogin('pdd')) {
                  Button('退出当前账号', { type: ButtonType.Normal }).width('100%').constraintSize({ minHeight: 44 })
                    .fontSize(15).fontColor($r('app.color.nishi_ios_red')).backgroundColor(Color.Transparent)
                    .onClick(() => this.onLogout('pdd'))
                }
              } else if (this.selected === 'sf') {
                Text('顺丰 · 短信验证码登录').fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
                Text('完成滑块验证后接收短信，可查看校园待取件和身份码。')
                  .fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
                if (this.connected('sf')) {
                  Button('查看顺丰身份码', { type: ButtonType.Normal }).width('100%')
                    .constraintSize({ minHeight: 46 }).borderRadius(14).fontSize(16).fontWeight(600)
                    .fontColor(Color.White).backgroundColor($r('app.color.nishi_ios_login_button'))
                    .onClick(() => this.onShowCode('sf'))
                }
                TextInput({ text: this.sfPhone, placeholder: '手机号' })
                  .type(InputType.PhoneNumber).maxLength(11).enabled(!this.busy && !this.demo)
                  .constraintSize({ minHeight: 48 }).padding({ left: 12, right: 12 }).borderRadius(12)
                  .backgroundColor($r('app.color.nishi_ios_surface'))
                  .onChange((v: string) => {
                    this.sfPhone = v.replace(/\D/g, '').slice(0, 11)
                    this.sfSmsCode = ''
                  })
                Row({ space: 8 }) {
                  TextInput({ text: this.sfSmsCode, placeholder: '验证码' })
                    .type(InputType.Number).maxLength(8).layoutWeight(1).enabled(!this.busy && !this.demo)
                    .constraintSize({ minHeight: 48 }).padding({ left: 12, right: 12 }).borderRadius(12)
                    .backgroundColor($r('app.color.nishi_ios_surface'))
                    .onChange((v: string) => { this.sfSmsCode = v.trim() })
                  Button('获取验证码', { type: ButtonType.Normal })
                    .constraintSize({ minHeight: 48 }).borderRadius(12).padding({ left: 14, right: 14 })
                    .fontSize(14).fontWeight(600).fontColor(Color.White)
                    .backgroundColor($r('app.color.nishi_ios_login_button'))
                    .enabled(!this.busy && !this.demo).onClick(() => { this.startSfCaptcha() })
                }.width('100%')
                Button(this.busy ? '处理中…' : '登录', { type: ButtonType.Normal }).width('100%')
                  .constraintSize({ minHeight: 46 }).borderRadius(14).fontSize(16).fontWeight(600)
                  .fontColor(Color.White).backgroundColor($r('app.color.nishi_ios_login_button'))
                  .enabled(!this.busy && !this.demo && isValidChinaMobile(this.sfPhone) &&
                    this.sfPhone === this.sfSmsSentTo && this.sfSmsCode.trim() !== '')
                  .onClick(() => { this.submitSfSms() })
                Text(this.sfShowPaste ? '收起粘贴登录' : '其他登录方式')
                  .fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_accent_ink'))
                  .padding({ top: 4, bottom: 4 }).onClick(() => { this.sfShowPaste = !this.sfShowPaste })
                if (this.sfShowPaste) {
                  TextInput({ text: this.sfPasteToken, placeholder: 'YJY-Auth' })
                    .type(InputType.Password).constraintSize({ minHeight: 48 })
                    .padding({ left: 12, right: 12 }).borderRadius(12)
                    .backgroundColor($r('app.color.nishi_ios_surface'))
                    .onChange((v: string) => { this.sfPasteToken = v })
                  Button('保存', { type: ButtonType.Normal }).width('100%')
                    .constraintSize({ minHeight: 44 }).borderRadius(12).fontSize(15).fontWeight(600)
                    .fontColor(Color.White).backgroundColor($r('app.color.nishi_ios_login_button'))
                    .enabled(!this.busy && !this.demo).onClick(() => { this.saveSfToken() })
                }
                if (this.connected('sf') || this.needRelogin('sf')) {
                  Button('退出当前账号', { type: ButtonType.Normal }).width('100%').constraintSize({ minHeight: 44 })
                    .fontSize(15).fontColor($r('app.color.nishi_ios_red')).backgroundColor(Color.Transparent)
                    .onClick(() => this.onLogout('sf'))
                }
              } else {
                // Taobao & Cainiao panel
                Text('淘宝与菜鸟驿站').fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
                if (this.connected('taobao')) {
                  Text('淘宝已登录' + (this.tbSuffix() !== '' ? '（尾号 ' + this.tbSuffix() + '）' : '') +
                    '，菜鸟共用这个账号。')
                    .fontSize(14).lineHeight(21).fontColor($r('app.color.nishi_ios_secondary'))
                  Row({ space: 10 }) {
                    Button('淘宝身份码', { type: ButtonType.Normal }).layoutWeight(1)
                      .constraintSize({ minHeight: 46 }).borderRadius(14).fontSize(15).fontWeight(600)
                      .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor($r('app.color.nishi_ios_accent_soft'))
                      .enabled(!this.busy).onClick(() => this.onShowCode('taobao'))
                    Button('菜鸟出库码', { type: ButtonType.Normal }).layoutWeight(1)
                      .constraintSize({ minHeight: 46 }).borderRadius(14).fontSize(15).fontWeight(600)
                      .fontColor(Color.White).backgroundColor($r('app.color.nishi_ios_login_button'))
                      .enabled(!this.busy).onClick(() => this.onShowCode('cainiao'))
                  }.width('100%')
                  Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
                  Row({ space: 8 }) {
                    Column({ space: 4 }) {
                      Text('菜鸟官方网页').fontSize(15).fontWeight(500).fontColor($r('app.color.nishi_ios_ink'))
                      Text('开通出库码或核对收件手机号').fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
                    }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                    Image($r('app.media.nishi_ios_arrow')).width(13).height(13).accessibilityLevel('no')
                  }.width('100%').constraintSize({ minHeight: 48 }).accessibilityGroup(true).focusable(true)
                    .enabled(!this.busy).onClick(() => this.onStation())
                  Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
                  Row({ space: 8 }) {
                    Button('切换淘宝账号', { type: ButtonType.Normal }).layoutWeight(1)
                      .constraintSize({ minHeight: 44 }).borderRadius(12).fontSize(14).fontWeight(500)
                      .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
                      .enabled(!this.busy).onClick(() => { this.openTaobaoWeb() })
                    Button('退出当前账号', { type: ButtonType.Normal }).layoutWeight(1)
                      .constraintSize({ minHeight: 44 }).borderRadius(12).fontSize(14).fontWeight(500)
                      .fontColor($r('app.color.nishi_ios_red')).backgroundColor(Color.Transparent)
                      .enabled(!this.busy).onClick(() => this.onLogout('taobao'))
                  }.width('100%')
                } else {
                  Text(this.needRelogin('taobao') ? '淘宝登录已失效，请重新登录收件账号。' :
                    '登录收件用的淘宝账号，即可查看淘宝身份码和菜鸟出库码。')
                    .fontSize(14).fontColor(this.needRelogin('taobao') ?
                      $r('app.color.nishi_ios_red') : $r('app.color.nishi_ios_secondary'))
                  Text('用热点时，一键登录可能显示开热点的号码。号码不对请在淘宝页面换一种方式登录。')
                    .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
                  Button('使用淘宝网页登录', { type: ButtonType.Normal }).width('100%')
                    .constraintSize({ minHeight: 46 }).borderRadius(14).fontSize(16).fontWeight(600)
                    .fontColor(Color.White).backgroundColor($r('app.color.nishi_ios_login_button'))
                    .enabled(!this.busy && !this.demo).onClick(() => { this.openTaobaoWeb() })
                  Text(this.tbUseSms ? '收起短信登录' : '使用短信验证码登录')
                    .fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_accent_ink'))
                    .padding({ top: 4, bottom: 4 }).onClick(() => {
                      this.tbUseSms = !this.tbUseSms
                      this.tbSmsCode = ''
                    })
                  if (this.tbUseSms) {
                    TextInput({ text: this.tbPhone, placeholder: '手机号' })
                      .type(InputType.PhoneNumber).maxLength(16).enabled(!this.busy && !this.demo)
                      .constraintSize({ minHeight: 48 }).padding({ left: 12, right: 12 }).borderRadius(12)
                      .backgroundColor($r('app.color.nishi_ios_surface'))
                      .onChange((v: string) => {
                        this.tbPhone = v.replace(/\D/g, '').slice(0, 16)
                        this.tbSmsCode = ''
                      })
                    if (this.tbSmsSentTo !== '') {
                      Text(this.tbSmsSentTo === this.tbPhone
                        ? '验证码已发至尾号 ' + taobaoMobileSuffix(this.tbSmsSentTo) + '，请填写最新的 4 位验证码'
                        : '手机号已更改，请重新获取验证码')
                        .fontSize(12)
                        .fontColor(this.tbSmsSentTo === this.tbPhone ?
                          $r('app.color.nishi_ios_secondary') : $r('app.color.nishi_ios_red'))
                    }
                    Row({ space: 8 }) {
                      TextInput({ text: this.tbSmsCode, placeholder: '4 位验证码' })
                        .type(InputType.Password).maxLength(4).layoutWeight(1).enabled(!this.busy && !this.demo)
                        .constraintSize({ minHeight: 48 }).padding({ left: 12, right: 12 }).borderRadius(12)
                        .backgroundColor($r('app.color.nishi_ios_surface'))
                        .onChange((v: string) => { this.tbSmsCode = v.trim() })
                      Button('获取验证码', { type: ButtonType.Normal })
                        .constraintSize({ minHeight: 48 }).borderRadius(12).padding({ left: 14, right: 14 })
                        .fontSize(14).fontWeight(600).fontColor(Color.White)
                        .backgroundColor($r('app.color.nishi_ios_login_button'))
                        .enabled(!this.busy && !this.demo).onClick(() => { this.sendTaobaoSms() })
                    }.width('100%')
                    Button(this.busy ? '处理中…' : '短信登录', { type: ButtonType.Normal }).width('100%')
                      .constraintSize({ minHeight: 46 }).borderRadius(14).fontSize(16).fontWeight(600)
                      .fontColor(Color.White).backgroundColor($r('app.color.nishi_ios_login_button'))
                      .enabled(!this.busy && !this.demo && isValidChinaMobile(this.tbPhone) &&
                        this.tbPhone === this.tbSmsSentTo && /^\d{4}$/.test(this.tbSmsCode))
                      .onClick(() => { this.submitTaobaoSms() })
                  }
                }
                if (this.tbError !== '') {
                  Text(this.tbError).fontSize(13).fontColor($r('app.color.nishi_ios_red'))
                  if (this.tbCheckOfficial && !this.connected('taobao')) {
                    Button('在泥石内打开菜鸟网页', { type: ButtonType.Normal }).width('100%')
                      .constraintSize({ minHeight: 44 }).borderRadius(12).fontSize(14)
                      .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
                      .border({ width: 1, color: $r('app.color.nishi_ios_strong_line') })
                      .onClick(() => this.onStation())
                  }
                }
                if (this.needRelogin('taobao')) {
                  Button('退出当前账号', { type: ButtonType.Normal }).width('100%').constraintSize({ minHeight: 44 })
                    .fontSize(15).fontColor($r('app.color.nishi_ios_red')).backgroundColor(Color.Transparent)
                    .onClick(() => this.onLogout('taobao'))
                }
              }
            }.alignItems(HorizontalAlign.Start).width('100%').padding(16).borderRadius(18)
              .backgroundColor($r('app.color.nishi_ios_card'))

            if (!this.demo && (this.signed.length > 0 || this.relogin.length > 0)) {
              Button('刷新登录状态', { type: ButtonType.Normal }).width('100%')
                .constraintSize({ minHeight: 46 }).borderRadius(14).fontSize(15).fontWeight(FontWeight.Medium)
                .border({ width: 1, radius: 14, color: $r('app.color.nishi_ios_strong_line') })
                .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
                .enabled(!this.busy).onClick(() => this.onRefresh())
            }
          }.width('100%').constraintSize({ maxWidth: 650 }).padding({ left: 16, right: 16, top: 12, bottom: 32 })
        }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Auto)
      }.width('100%').height('100%').padding({ top: 4 }).backgroundColor($r('app.color.nishi_ios_canvas'))

      // Taobao multi-account picker overlay
      if (this.tbAccounts.length > 0) {
        Stack() {
          Column().width('100%').height('100%').backgroundColor('#88000000')
            .onClick(() => {
              pickupSession.taobao.discardPendingLogin()
              this.tbAccounts = []
            })
          Column({ space: 10 }) {
            Text('选择淘宝账号').fontSize(18).fontWeight(FontWeight.Bold)
              .fontColor($r('app.color.nishi_ios_ink')).width('100%').textAlign(TextAlign.Center)
            Text('该手机号绑定了多个账号，请选择要登录的账号')
              .fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
            ForEach(this.tbAccounts, (acc: TbAccountOption) => {
              Row({ space: 10 }) {
                Text(acc.nick || '淘宝账号').fontSize(15).fontWeight(FontWeight.Medium)
                  .fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
                if (acc.mostFrequent) {
                  Text('登录次数最多').fontSize(12).fontColor($r('app.color.nishi_ios_accent_ink'))
                } else if (acc.lastActiveTime !== '') {
                  Text('最近活跃 ' + acc.lastActiveTime).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
                }
              }.width('100%').padding({ top: 12, bottom: 12, left: 8, right: 8 }).borderRadius(10)
                .backgroundColor($r('app.color.nishi_ios_surface'))
                .onClick(() => { this.selectTaobaoAccount(acc.uniqId) })
            }, (acc: TbAccountOption) => acc.uniqId)
            Button('取消', { type: ButtonType.Normal }).width('100%').constraintSize({ minHeight: 44 })
              .backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_ios_accent_ink'))
              .onClick(() => {
                pickupSession.taobao.discardPendingLogin()
                this.tbAccounts = []
              })
          }.width('88%').constraintSize({ maxWidth: 420 }).padding(20).borderRadius(20)
            .backgroundColor($r('app.color.nishi_ios_card'))
        }.width('100%').height('100%')
      }

      if (this.sfGeetestOpen) {
        SfGeetestModal({
          onResult: (json: string) => { this.handleSfCaptcha(json) },
          onClose: () => {
            this.sfGeetestOpen = false
            this.captchaPhone = ''
          }
        })
      }

      if (this.tbWebUrl !== '') {
        TaobaoWebLoginModal({
          loginUrl: this.tbWebUrl,
          fullLogin: this.tbWebFullLogin,
          presetCookies: this.tbPresetCookies,
          onCaptured: (cookieHeader: string) => { this.handleTaobaoWebCaptured(cookieHeader) },
          onClose: () => {
            pickupSession.taobao.discardPendingLogin()
            this.tbWebUrl = ''
            this.tbPresetCookies = ''
          }
        })
      }

      if (this.pddQrOpen) {
        PddQrLoginModal({
          onSuccess: () => {
            this.pddQrOpen = false
            this.onRefresh()
          },
          onClose: () => { this.pddQrOpen = false }
        })
      }
    }.width('100%').height('100%')
  }
}
