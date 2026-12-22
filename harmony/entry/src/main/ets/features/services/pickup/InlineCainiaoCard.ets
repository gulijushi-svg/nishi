import { common } from '@kit.AbilityKit'
import { util } from '@kit.ArkTS'
import { webview } from '@kit.ArkWeb'
import {
  CAINIAO_PHASE_PROBE, IdentityLoadState, allowsIdentityNavigation, cainiaoBootstrap,
  identityOfficialPage, isCainiaoIdentityPage, parseCainiaoCardPhase
} from '../PickupIdentity'
import { cleanStationUserAgent, enablePickupWebCookies, pickupSession, syncTaobaoCookiesToWeb } from './PickupSession'

const CAINIAO_URL: string = identityOfficialPage('cainiao')

// The native lookup and the official page share one placeholder and one footprint.
@Component
export struct PickupLoadingPanel {
  @Prop message: string = ''
  @Prop panelHeight: number = 256

  build() {
    Column({ space: 12 }) {
      LoadingProgress().width(28).height(28).color('#005FB8')
      Text(this.message).fontSize(14).fontWeight(500).fontColor('#646B78').textAlign(TextAlign.Center)
    }.width('100%').height(this.panelHeight).padding(20).justifyContent(FlexAlign.Center)
      .borderRadius(20).backgroundColor(Color.White)
  }
}

/** Only the phase of the official page crosses the web boundary. The barcode stays in ArkWeb. */
@Component
export struct InlineCainiaoCard {
  @Prop @Watch('activityChanged') active: boolean = true
  @Prop panelHeight: number = 256
  onRefreshNative: () => void = () => {}
  onOpenFullWeb: () => void = () => {}
  onOpenApp: () => void = () => {}
  onUseNotification: () => void = () => {}
  onClearWeb: () => void = () => {}
  onBrightChange: (bright: boolean) => void = () => {}

  @State private mounted: boolean = false
  @State private loading: boolean = true
  @State private loadError: string = ''
  @State private bright: boolean = false
  @State private official: boolean = false
  private controller: webview.WebviewController = new webview.WebviewController()
  private load: IdentityLoadState = new IdentityLoadState()
  private cardScript: string = ''
  private scriptUnavailable: boolean = false
  private injected: boolean = false
  private alive: boolean = false
  private webReady: boolean = false
  private probe: number = -1
  private deadline: number = -1
  private revision: number = 0

  aboutToAppear(): void {
    this.alive = true
    this.activityChanged()
  }

  aboutToDisappear(): void {
    this.alive = false
    this.pause()
    try { this.controller.stop() } catch { /* detached */ }
  }

  private pause(): void {
    this.revision++
    this.stopProbe()
    this.cancelDeadline()
    if (this.bright) {
      this.bright = false
      this.onBrightChange(false)
    }
  }

  private activityChanged(): void {
    if (!this.alive) return
    if (!this.active) {
      this.pause()
      return
    }
    if (!this.mounted) {
      enablePickupWebCookies()
      const tb = pickupSession.credentials['taobao']
      if (tb !== undefined) syncTaobaoCookiesToWeb(tb)
      this.load.entry = 'cainiao'
      this.load.start(Date.now())
      this.mounted = true
      this.readScript()
    } else if (this.load.stage !== '') {
      // A hidden page may have been suspended by the web engine.
      this.load.deadline = Date.now() + this.load.timeoutMs
    }
    this.publishLoad()
    if (this.onOfficialCard() && this.load.stage !== 'page') {
      if (this.injected) this.probeCard(this.revision)
      else this.injectCard()
    }
  }

  private async readScript(): Promise<void> {
    const context: common.Context | undefined = this.getUIContext().getHostContext()
    if (context === undefined) {
      this.scriptUnavailable = true
      return
    }
    try {
      const bytes: Uint8Array = await context.resourceManager.getRawFileContent('cainiao_card.js')
      if (!this.alive) return
      this.cardScript = util.TextDecoder.create('utf-8').decodeToString(bytes)
      this.scriptUnavailable = this.cardScript.trim() === ''
      if (this.load.stage === 'card') this.injectCard()
    } catch {
      this.scriptUnavailable = true
      if (this.alive && this.load.stage === 'card') this.showOfficial()
    }
  }

  private showOfficial(): void {
    this.load.sample('official', Date.now())
    this.publishLoad()
  }

  private cancelDeadline(): void {
    if (this.deadline >= 0) clearTimeout(this.deadline)
    this.deadline = -1
  }

  private publishLoad(): void {
    this.loading = this.load.showsPlaceholder()
    this.loadError = this.load.error
    this.official = this.load.cardPhase === 'official'
    this.cancelDeadline()
    if (this.active && this.alive && this.load.deadline > 0) {
      this.deadline = setTimeout(() => {
        this.deadline = -1
        if (!this.active || !this.alive) return
        if (this.load.tick(Date.now())) {
          this.stopProbe()
          try { this.controller.stop() } catch { /* already stopped */ }
        }
        this.publishLoad()
      }, Math.max(1, this.load.deadline - Date.now()))
    }
  }

  private reloadPage(): void {
    if (!this.active || !this.webReady) return
    this.revision++
    this.injected = false
    this.stopProbe()
    this.load.start(Date.now())
    this.publishLoad()
    try {
      this.controller.loadUrl(CAINIAO_URL)
    } catch {
      this.failLoad('网页暂时无法打开，请稍后重试')
    }
  }

  private pageBegan(url: string): void {
    if (!this.trackable(url)) return
    this.revision++
    this.injected = false
    this.stopProbe()
    this.load.start(Date.now())
    this.publishLoad()
  }

  private pageEnded(url: string): void {
    if (!this.trackable(url) || this.load.error !== '') return
    this.load.finishPage(url, Date.now())
    this.publishLoad()
    if (this.load.stage === 'card') this.injectCard()
  }

  private trackable(url: string): boolean {
    if (!this.alive || url === '' || url === 'about:blank') return false
    return allowsIdentityNavigation(url, 'cainiao')
  }

  private intercept(request: WebResourceRequest): boolean {
    const url: string = request.getRequestUrl()
    if (url === '' || url === 'about:blank') return false
    if (!request.isMainFrame()) {
      return !(url.startsWith('https:') || url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:'))
    }
    return !allowsIdentityNavigation(url, 'cainiao')
  }

  private failLoad(message: string): void {
    this.stopProbe()
    this.load.fail(message)
    this.publishLoad()
  }

  private onOfficialCard(): boolean {
    if (!this.alive || !this.webReady || this.load.error !== '') return false
    try { return isCainiaoIdentityPage(this.controller.getUrl()) } catch { return false }
  }

  private async injectCard(): Promise<void> {
    if (!this.active || !this.onOfficialCard()) return
    if (this.scriptUnavailable) {
      this.showOfficial()
      return
    }
    if (this.cardScript === '') return
    const revision: number = this.revision
    try {
      // Use a white scan surface in both appearance modes, as on the native card.
      await this.controller.runJavaScript(cainiaoBootstrap(this.cardScript, false, true))
    } catch {
      if (revision === this.revision && this.alive) this.showOfficial()
      return
    }
    if (!this.active || !this.onOfficialCard() || revision !== this.revision) return
    this.injected = true
    this.stopProbe()
    this.probeCard(revision)
  }

  private stopProbe(): void {
    if (this.probe >= 0) clearTimeout(this.probe)
    this.probe = -1
  }

  private async probeCard(revision: number): Promise<void> {
    if (!this.active || !this.onOfficialCard() || this.load.stage === 'page') return
    try {
      const raw: string = await this.controller.runJavaScript(CAINIAO_PHASE_PROBE)
      if (this.active && this.onOfficialCard() && revision === this.revision) {
        this.load.sample(parseCainiaoCardPhase(raw), Date.now())
        this.publishLoad()
      }
    } catch {
      // The load deadline handles stalled navigation.
    }
    if (!this.active || revision !== this.revision || !this.onOfficialCard()) return
    this.stopProbe()
    this.probe = setTimeout(() => { this.probeCard(revision) }, this.loading ? 180 : 1500)
  }

  private toggleBright(): void {
    this.bright = !this.bright
    this.onBrightChange(this.bright)
  }

  private clearAndReload(): void {
    this.onClearWeb()
    this.reloadPage()
  }

  @Builder
  private webContent() {
    Web({ src: CAINIAO_URL, controller: this.controller })
      .width('100%').height('100%')
      .opacity(this.loading || this.loadError !== '' ? 0 : 1)
      .hitTestBehavior(this.loading || this.loadError !== '' || !this.active ? HitTestMode.None : HitTestMode.Default)
      .backgroundColor(Color.White)
      .javaScriptAccess(true).domStorageAccess(true).fileAccess(false).geolocationAccess(false)
      .multiWindowAccess(false).allowWindowOpenMethod(false).mixedMode(MixedMode.None)
      .cacheMode(CacheMode.Online)
      .onControllerAttached(() => {
        this.webReady = true
        enablePickupWebCookies()
        try {
          const cleaned: string = cleanStationUserAgent(this.controller.getUserAgent())
          if (cleaned !== '') this.controller.setCustomUserAgent(cleaned)
        } catch { /* keep default UA */ }
        this.load.start(Date.now())
        this.publishLoad()
      })
      .onLoadIntercept((event: OnLoadInterceptEvent) => this.intercept(event.data))
      .onOverrideUrlLoading((request: WebResourceRequest) => this.intercept(request))
      .onPageBegin((event: OnPageBeginEvent) => { this.pageBegan(event.url) })
      .onPageEnd((event: OnPageEndEvent) => { this.pageEnded(event.url) })
      .onSslErrorEventReceive((event: OnSslErrorEventReceiveEvent) => {
        event.handler.handleCancel()
        this.failLoad('无法验证官方页面的安全连接，请稍后重试')
      })
      .onErrorReceive((event: OnErrorReceiveEvent) => {
        if (!event.request.isMainFrame() || event.error.getErrorCode() === -3 || !this.loading) return
        this.failLoad('网页加载失败，请检查网络后重试')
      })
  }

  @Builder
  private controls() {
    Row({ space: 10 }) {
      Button(this.bright ? '恢复亮度' : '提高亮度', { type: ButtonType.Normal }).layoutWeight(1)
        .constraintSize({ minHeight: 46 }).borderRadius(14).fontSize(15).fontWeight(600)
        .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor($r('app.color.nishi_ios_accent_soft'))
        .enabled(this.active && !this.loading && this.loadError === '')
        .onClick(() => { this.toggleBright() })
      Button('刷新出库码', { type: ButtonType.Normal }).layoutWeight(1)
        .constraintSize({ minHeight: 46 }).borderRadius(14).fontSize(15).fontWeight(600)
        .fontColor(Color.White).backgroundColor($r('app.color.nishi_ios_login_button'))
        .enabled(this.active && !this.loading)
        .onClick(() => { this.reloadPage() })
    }.width('100%')
    Row() {
      Blank().width(44)
      Text('仅供本人取件，请勿转发').layoutWeight(1).textAlign(TextAlign.Center)
        .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
      Row({ space: 3 }) {
        Text('更多').fontSize(13).fontWeight(500).fontColor($r('app.color.nishi_ios_accent_ink'))
        Image($r('app.media.nishi_ios_arrow')).width(13).height(13).accessibilityLevel('no')
          .colorFilter($r('app.color.nishi_ios_accent_ink')).rotate({ angle: 90 })
      }.constraintSize({ minWidth: 44, minHeight: 44 }).focusable(true).justifyContent(FlexAlign.End)
        .accessibilityGroup(true).accessibilityText('更多')
        .bindMenu([
          { value: '重新查询出库码', action: () => { this.onRefreshNative() } },
          { value: '在完整网页中查看', action: () => { this.onOpenFullWeb() } },
          { value: '打开菜鸟 App', action: () => { this.onOpenApp() } },
          { value: '粘贴取件通知', action: () => { this.onUseNotification() } },
          { value: '清除网页登录并重试', action: () => { this.clearAndReload() } }
        ])
    }.width('100%').margin({ top: -12 })
  }

  build() {
    Column({ space: 12 }) {
      Stack() {
        if (this.mounted) {
          this.webContent()
        }
        if (this.loading) {
          PickupLoadingPanel({ message: '正在获取菜鸟驿站身份码', panelHeight: this.panelHeight })
        } else if (this.loadError !== '') {
          Column({ space: 12 }) {
            Text(this.loadError).fontSize(14).fontColor('#46464F').textAlign(TextAlign.Center)
            Button('在完整网页中查看', { type: ButtonType.Normal }).constraintSize({ minHeight: 44 })
              .borderRadius(12).padding({ left: 18, right: 18 }).fontSize(14).fontWeight(600)
              .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor($r('app.color.nishi_ios_accent_soft'))
              .onClick(() => this.onOpenFullWeb())
          }.width('100%').height('100%').padding(24).justifyContent(FlexAlign.Center).backgroundColor(Color.White)
        }
      }.width('100%').height(this.official ? Math.max(360, this.panelHeight) : this.panelHeight)
        .borderRadius(20).clip(true).backgroundColor(Color.White)
      if (!this.loading) this.controls()
    }.width('100%')
  }
}
