import { common } from '@kit.AbilityKit'
import {
  accountFor, identityLabel, identityTitle, identityLoadingMessage
} from '../PickupIdentity'
import { canRenderPickupCode, pickupSecondsLeft } from '../PickupCode'
import { PickupCodeCard } from '../PickupCodeCard'
import {
  PickupCredential, PickupIdentityCode, PickupPlatformError, stationRequirementInstruction, stationRequirementTitle
} from './PickupModels'
import { pickupSession } from './PickupSession'
import { InlineCainiaoCard, PickupLoadingPanel } from './InlineCainiaoCard'

/**
 * Mounted lazily for one (entry, credential generation) pair. A hidden panel
 * may finish a request but must never refresh itself or affect another panel.
 * No code or pixel data goes into preferences or the shared account session.
 */
@Component
export struct PickupIdentityPanel {
  @Prop entry: string = ''
  @Prop owner: number = 0
  @Prop @Watch('activityChanged') active: boolean = false
  @Prop panelHeight: number = 256
  onManage: () => void = () => {}
  onShowCainiao: () => void = () => {}
  onOpenFullWeb: () => void = () => {}
  onOpenApp: () => void = () => {}
  onUseNotification: () => void = () => {}
  onClearWeb: () => void = () => {}
  onBrightChange: (bright: boolean) => void = () => {}

  @State private code: PickupIdentityCode | undefined = undefined
  @State private loading: boolean = false
  @State private error: string = ''
  @State private requirement: string = ''
  @State private inline: boolean = false
  private alive: boolean = false
  private liveRefreshTimer: number = -1

  aboutToAppear(): void {
    this.alive = true
    this.activityChanged()
  }

  aboutToDisappear(): void {
    this.alive = false
    this.cancelExpiry()
    this.code = undefined
  }

  private credential(): PickupCredential | undefined {
    const account: string = accountFor(this.entry)
    const cred: PickupCredential | undefined = pickupSession.credentials[account]
    if (this.owner <= 0 || cred === undefined || cred.capturedAt !== this.owner ||
      !pickupSession.isSigned(account)) return undefined
    return cred
  }

  private activityChanged(): void {
    if (!this.alive || !this.active || this.owner <= 0) return
    if (this.credential() === undefined) {
      this.code = undefined
      this.inline = false
      this.cancelExpiry()
      return
    }
    if (this.code !== undefined && pickupSecondsLeft(this.code.expireAt, Date.now()) === 0) {
      this.code = undefined
    }
    if (this.code === undefined && !this.inline && this.error === '') this.fetchCode()
  }

  private cancelExpiry(): void {
    if (this.liveRefreshTimer >= 0) clearTimeout(this.liveRefreshTimer)
    this.liveRefreshTimer = -1
  }

  private expireAt(deadline: number): void {
    this.cancelExpiry()
    if (deadline <= 0) return
    this.liveRefreshTimer = setTimeout(() => {
      this.liveRefreshTimer = -1
      if (!this.alive || this.code?.expireAt !== deadline) return
      if (Date.now() < deadline) {
        this.expireAt(deadline)
        return
      }
      this.code = undefined
      if (this.active) this.fetchCode()
    }, Math.max(1, Math.min(2147483647, deadline - Date.now())))
  }

  private async requestCode(cred: PickupCredential): Promise<PickupIdentityCode> {
    if (this.entry === 'sf') {
      const code = await pickupSession.sf.fetchIdentityCode(cred)
      if (this.alive && this.credential() !== undefined && (cred.extra['staticSeg'] ?? '') === '') {
        const ctx: common.Context | undefined = this.getUIContext().getHostContext()
        const idx: number = code.content.indexOf('ACS')
        if (ctx !== undefined && idx >= 0) await pickupSession.rememberSfSegment(ctx, cred, code.content.slice(idx + 3))
      }
      return code
    }
    if (this.entry === 'taobao') return pickupSession.taobao.fetchIdentityCode(cred)
    if (this.entry === 'cainiao') return pickupSession.taobao.fetchCainiaoOutbound(cred)
    return pickupSession.pdd.fetchIdentityCode(cred)
  }

  private showFailure(message: string): void {
    // An unsuccessful manual refresh does not invalidate a still valid code.
    if (this.code !== undefined && pickupSecondsLeft(this.code.expireAt, Date.now()) === 0) {
      this.code = undefined
    }
    if (this.code !== undefined || this.inline) {
      if (this.active) {
        try { this.getUIContext().getPromptAction().showToast({ message: message }) } catch { /* page closed */ }
      }
    } else {
      this.error = message
    }
  }

  private async fetchCode(): Promise<void> {
    if (!this.alive || !this.active || this.loading) return
    const cred: PickupCredential | undefined = this.credential()
    if (cred === undefined) return
    this.loading = true
    this.error = ''
    this.requirement = ''
    try {
      const result: PickupIdentityCode = await this.requestCode(cred)
      if (!this.alive || this.credential() === undefined) return
      if (result.platform !== accountFor(this.entry) || !canRenderPickupCode(result.content, result.type === 'QR') ||
        pickupSecondsLeft(result.expireAt, Date.now()) === 0) {
        this.showFailure('身份码无效或已过期，请手动刷新')
        return
      }
      this.code = result
      this.inline = false
      this.expireAt(result.expireAt)
      if (this.entry !== 'sf') pickupSession.markChecked(cred, true)
    } catch (err) {
      if (!this.alive || this.credential() === undefined) return
      if (err instanceof PickupPlatformError && err.kind === 'need_relogin') {
        this.code = undefined
        this.inline = false
        this.cancelExpiry()
        pickupSession.markChecked(cred, false)
      } else if (err instanceof PickupPlatformError && err.kind === 'need_activate') {
        this.code = undefined
        this.cancelExpiry()
        this.requirement = err.requirement
        if (this.entry === 'cainiao') this.inline = true
        else this.error = stationRequirementInstruction(err.requirement, this.entry)
      } else if (err instanceof PickupPlatformError && err.kind === 'rate_limited') {
        this.showFailure('请求过于频繁，请稍后再试')
      } else if (err instanceof PickupPlatformError && err.kind === 'parse_failed') {
        this.showFailure('平台暂未提供可用的' + identityTitle(this.entry) + '，请稍后重试。')
      } else {
        this.showFailure('获取身份码失败，请检查网络后刷新')
      }
    } finally {
      if (this.alive) this.loading = false
    }
  }

  private helpText(): string {
    if (this.owner < 0) return '登录已失效，请重新登录'
    if (this.error !== '') return this.error
    if (accountFor(this.entry) === 'taobao') return '登录一次淘宝，就能使用淘宝身份码和菜鸟出库码。'
    return '登录后可在这里出示身份码，到站时点按放大。'
  }

  @Builder
  private fallback() {
    Column({ space: 12 }) {
      Column({ space: 12 }) {
        Stack() {
          Image($r('app.media.nishi_ios_qr')).width(28).height(28)
            .colorFilter($r('app.color.nishi_ios_accent_ink')).accessibilityLevel('no')
        }.width(52).height(52).borderRadius(16).backgroundColor($r('app.color.nishi_ios_accent_soft'))
        Text(this.requirement !== '' ? stationRequirementTitle(this.requirement, this.entry) : identityTitle(this.entry))
          .fontSize(18).fontWeight(600).fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center)
        Text(this.helpText()).fontSize(14).lineHeight(21)
          .fontColor($r('app.color.nishi_ios_secondary')).textAlign(TextAlign.Center)
      }.width('100%').constraintSize({ minHeight: this.panelHeight }).padding(24)
        .justifyContent(FlexAlign.Center).backgroundColor($r('app.color.nishi_ios_card')).borderRadius(20)
      Row({ space: 10 }) {
        if (this.entry === 'taobao' && this.owner > 0) {
          Button('查看菜鸟出库码', { type: ButtonType.Normal }).layoutWeight(1)
            .constraintSize({ minHeight: 46 }).borderRadius(14).fontSize(15).fontWeight(600)
            .backgroundColor($r('app.color.nishi_ios_accent_soft')).fontColor($r('app.color.nishi_ios_accent_ink'))
            .onClick(() => this.onShowCainiao())
        }
        Button(this.owner <= 0 ? '登录' + identityLabel(accountFor(this.entry)) : '重新获取',
          { type: ButtonType.Normal }).layoutWeight(1).constraintSize({ minHeight: 46 }).borderRadius(14)
          .backgroundColor($r('app.color.nishi_ios_login_button')).fontColor(Color.White)
          .fontSize(15).fontWeight(600)
          .onClick(() => {
            if (this.owner <= 0) this.onManage()
            else this.fetchCode()
          })
      }.width('100%')
      if (this.entry === 'cainiao' || (this.entry === 'taobao' && this.owner > 0)) {
        Row({ space: 12 }) {
          Text('在泥石内打开菜鸟网页').fontSize(14).fontWeight(500).fontColor($r('app.color.nishi_ios_accent_ink'))
            .constraintSize({ minHeight: 44 }).onClick(() => this.onOpenFullWeb())
          if (this.owner > 0) {
            Text('粘贴取件通知').fontSize(14).fontWeight(500).fontColor($r('app.color.nishi_ios_accent_ink'))
              .constraintSize({ minHeight: 44 }).onClick(() => this.onUseNotification())
          }
        }.width('100%').justifyContent(FlexAlign.Center)
      }
    }.width('100%')
  }

  build() {
    Column() {
      if (this.code !== undefined) {
        PickupCodeCard({
          title: identityTitle(this.entry), active: this.active, panelHeight: this.panelHeight,
          qr: this.code.type === 'QR', preferBarcode: true, refreshing: this.loading,
          content: this.code.content, expiresAt: this.code.expireAt,
          onRefresh: () => { this.fetchCode() },
          onFullscreenChange: (open: boolean) => this.onBrightChange(open)
        })
        if (this.entry === 'cainiao') {
          Text('在泥石内打开菜鸟网页').fontSize(14).fontWeight(500).fontColor($r('app.color.nishi_ios_accent_ink'))
            .constraintSize({ minHeight: 44 }).onClick(() => this.onOpenFullWeb())
        }
      } else if (this.inline) {
        InlineCainiaoCard({
          active: this.active, panelHeight: this.panelHeight,
          onRefreshNative: () => { this.fetchCode() },
          onOpenFullWeb: this.onOpenFullWeb, onOpenApp: this.onOpenApp,
          onUseNotification: this.onUseNotification, onClearWeb: this.onClearWeb,
          onBrightChange: this.onBrightChange
        })
      } else if (this.owner > 0 && this.error === '') {
        PickupLoadingPanel({ message: identityLoadingMessage(this.entry), panelHeight: this.panelHeight })
      } else {
        this.fallback()
      }
    }.width('100%')
  }
}
