import { common } from '@kit.AbilityKit'
import { window } from '@kit.ArkUI'
import { util } from '@kit.ArkTS'
import { webview } from '@kit.ArkWeb'
import { IOSInlineNavigationBar } from '../../ui/ios/IOSVisuals'
import {
  CAINIAO_PHASE_PROBE, IdentityLoadState, allowsIdentityNavigation, cainiaoBootstrap, identityLabel,
  identityLoadingMessage, identityTitle, isCainiaoIdentityPage, parseCainiaoCardPhase, pickupPortalUrl
} from './PickupIdentity'
import { enablePickupWebCookies } from './pickup/PickupSession'

const PDD_DESKTOP_UA: string =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36'
const STATION_TAOBAO_URL: string =
  'https://pages-fast.m.taobao.com/wow/z/uniapp/1100333/last-mile-fe/m-end-school-tab/home'

// Keep all authentication, verification challenges and live codes in the provider's Web component.
@Component
export struct PickupPortal {
  @Prop entry: string = ''
  @Prop login: boolean = false
  @StorageProp('nishiAppAppearance') @Watch('appearanceChanged') appearance: string = 'system'
  onClose: () => void = () => {}
  onApp: (id: string) => void = () => {}
  onPaste: () => void = () => {}
  @State private loading: boolean = true
  @State private loadError: string = ''
  @State private notice: string = ''
  @State private isLogin: boolean = false
  @State private full: boolean = false
  @State private privacyReady: boolean = false
  @State private stationTab: string = 'cainiao'
  private load: IdentityLoadState = new IdentityLoadState()
  private controller: webview.WebviewController = new webview.WebviewController()
  private cardScript: string = ''
  private alive: boolean = false
  private webReady: boolean = false
  private probe: number = -1
  private ticker: number = -1
  private revision: number = 0
  private inFlight: boolean = false
  private ownedWindow: window.Window | undefined = undefined
  private defaultUserAgent: string = ''
  private mountedLogin: boolean = false

  aboutToAppear(): void {
    this.alive = true
    enablePickupWebCookies()
    this.isLogin = this.login
    this.mountedLogin = this.login
    this.load.entry = this.entry
    this.load.start(Date.now())
    this.publishLoad()
    this.protect()
    if (this.entry === 'cainiao') this.readScript()
    this.ticker = setInterval(() => { this.onTick() }, 250)
  }

  aboutToDisappear(): void {
    this.alive = false
    this.revision++
    this.stopProbe()
    if (this.ticker >= 0) clearInterval(this.ticker)
    if (this.webReady && this.defaultUserAgent !== '') {
      try { this.controller.setCustomUserAgent(this.defaultUserAgent) } catch { /* ignore */ }
    }
    try { this.controller.stop() } catch { /* Web component has already detached. */ }
    this.restorePrivacy()
  }

  private async protect(): Promise<void> {
    try {
      const context = this.getUIContext().getHostContext()
      if (context === undefined) {
        if (this.alive) this.notice = '系统未开启防截屏，请勿分享登录或取件页面。'
        return
      }
      const host = await window.getLastWindow(context)
      if (!this.alive) return
      if (!host.getWindowProperties().isPrivacyMode) {
        await host.setWindowPrivacyMode(true)
        this.ownedWindow = host
      }
      if (!this.alive) {
        await this.restorePrivacy()
      }
    } catch {
      if (this.alive) this.notice = '系统未开启防截屏，请勿分享登录或取件页面。'
    } finally {
      if (this.alive) {
        this.mountedLogin = this.isLogin
        this.privacyReady = true
      }
    }
  }

  private async restorePrivacy(): Promise<void> {
    const host = this.ownedWindow
    this.ownedWindow = undefined
    if (host !== undefined) {
      try { await host.setWindowPrivacyMode(false) } catch { /* The window may already be closed. */ }
    }
  }

  private appearanceChanged(): void {
    if (this.entry === 'cainiao' && this.webReady && !this.loading) this.injectCard()
  }

  private async readScript(): Promise<void> {
    const context: common.Context | undefined = this.getUIContext().getHostContext()
    if (context === undefined) return
    try {
      const bytes: Uint8Array = await context.resourceManager.getRawFileContent('cainiao_card.js')
      this.cardScript = util.TextDecoder.create('utf-8').decodeToString(bytes)
      if (this.alive && this.load.stage === 'card') this.injectCard()
    } catch {
      this.cardScript = ''
    }
  }


  private publishLoad(): void {
    this.loading = this.load.showsPlaceholder()
    this.loadError = this.load.error
  }

  private applyUserAgent(): void {
    if (!this.webReady) return
    const desktop: boolean = this.entry === 'pdd' && this.isLogin
    try {
      if (desktop) {
        this.controller.setCustomUserAgent(PDD_DESKTOP_UA)
      } else if (this.defaultUserAgent !== '') {
        this.controller.setCustomUserAgent(this.defaultUserAgent)
      }
    } catch { /* Keep the provider's mobile sign-in UI. */ }
  }

  private loadPage(): void {
    if (!this.webReady) return
    this.stopProbe()
    this.load.start(Date.now())
    this.publishLoad()
    this.applyUserAgent()
    try {
      const targetUrl: string = (this.entry === 'cainiao' && !this.isLogin && this.stationTab === 'taobao')
        ? STATION_TAOBAO_URL
        : pickupPortalUrl(this.entry, this.isLogin)
      this.controller.loadUrl(targetUrl)
    } catch {
      this.failLoad('网页暂时无法打开，请稍后重试')
    }
  }

  private onTick(): void {
    if (this.alive && this.load.tick(Date.now())) {
      this.stopProbe()
      try { this.controller.stop() } catch { /* already stopped */ }
      this.publishLoad()
    }
  }

  private prepareWeb(): void {
    this.webReady = true
    try {
      this.defaultUserAgent = this.controller.getUserAgent()
    } catch {
      this.defaultUserAgent = ''
    }
    this.applyUserAgent()
    this.load.start(Date.now())
    if (this.isLogin !== this.mountedLogin) {
      this.loadPage()
    }
  }

  private pageBegan(url: string): void {
    if (!this.trackable(url)) return
    this.revision++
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
    if (!allowsIdentityNavigation(url, this.entry)) {
      this.notice = '已阻止离开' + identityLabel(this.entry) + '官方页面'
      return false
    }
    return true
  }

  private intercept(request: WebResourceRequest): boolean {
    const url: string = request.getRequestUrl()
    if (url === '' || url === 'about:blank') return false
    if (!request.isMainFrame()) {
      return !(url.startsWith('https:') || url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:'))
    }
    if (allowsIdentityNavigation(url, this.entry)) return false
    this.notice = '已阻止离开' + identityLabel(this.entry) + '官方页面'
    return true
  }

  private failLoad(message: string): void {
    this.stopProbe()
    this.load.fail(message)
    this.publishLoad()
  }


  private onOfficialCard(): boolean {
    if (!this.alive || this.entry !== 'cainiao' || !this.webReady || this.load.error !== '') return false
    try { return isCainiaoIdentityPage(this.controller.getUrl()) } catch { return false }
  }

  private async injectCard(): Promise<void> {
    if (this.cardScript === '' || !this.onOfficialCard()) return
    const revision: number = this.revision
    try {
      await this.controller.runJavaScript(cainiaoBootstrap(this.cardScript, this.appearance === 'dark'))
    } catch {
      if (revision === this.revision && this.alive) this.load.sample('official', Date.now())
      this.publishLoad()
      return
    }
    if (!this.onOfficialCard() || revision !== this.revision) return
    this.stopProbe()
    this.probe = setInterval(() => { this.probeCard() }, 250)
  }

  private stopProbe(): void {
    if (this.probe >= 0) clearInterval(this.probe)
    this.probe = -1
  }

  private async probeCard(): Promise<void> {
    if (this.inFlight || !this.onOfficialCard() || this.load.stage === 'page') return
    const revision: number = this.revision
    this.inFlight = true
    try {
      const raw = await this.controller.runJavaScript(CAINIAO_PHASE_PROBE)
      if (this.onOfficialCard() && revision === this.revision) {
        this.load.sample(parseCainiaoCardPhase(raw), Date.now())
        this.publishLoad()
      }
    } catch {
      // The page timeout handles a stalled navigation.
    } finally {
      this.inFlight = false
    }
  }

  private caption(): string {
    if (!this.isLogin) return identityTitle(this.entry)
    return this.entry === 'pdd' ? '拼多多 · 扫码登录' : '登录' + identityLabel(this.entry)
  }

  @Builder
  private action(title: string, primary: boolean, run: () => void) {
    Button(title, { type: ButtonType.Normal }).layoutWeight(1).constraintSize({ minHeight: 46 }).borderRadius(14)
      .fontSize(15).fontWeight(FontWeight.Medium)
      .backgroundColor(primary ? $r('app.color.nishi_ios_login_button') : $r('app.color.nishi_ios_surface'))
      .fontColor(primary ? Color.White : $r('app.color.nishi_ios_accent_ink')).onClick(run)
  }

  build() {
    Column() {
      if (!this.full) {
        IOSInlineNavigationBar({ title: this.caption(), backLabel: '返回', onBack: () => this.onClose(),
          showRefresh: true, refreshReady: this.webReady && !this.loading, refreshing: this.loading,
          refreshLabel: '刷新页面', onRefresh: () => this.loadPage() })
        if (this.entry === 'cainiao' && !this.isLogin) {
          Column({ space: 6 }) {
            Row({ space: 4 }) {
              Text('菜鸟出库码').layoutWeight(1).textAlign(TextAlign.Center).fontSize(14)
                .fontWeight(this.stationTab === 'cainiao' ? FontWeight.Bold : FontWeight.Medium)
                .fontColor(this.stationTab === 'cainiao' ? $r('app.color.nishi_ios_accent_ink') : $r('app.color.nishi_ios_secondary'))
                .padding({ top: 9, bottom: 9 }).borderRadius(9)
                .backgroundColor(this.stationTab === 'cainiao' ? $r('app.color.nishi_ios_card') : Color.Transparent)
                .onClick(() => {
                  if (this.stationTab !== 'cainiao') {
                    this.stationTab = 'cainiao'
                    this.loadPage()
                  }
                })
              Text('淘宝驿站').layoutWeight(1).textAlign(TextAlign.Center).fontSize(14)
                .fontWeight(this.stationTab === 'taobao' ? FontWeight.Bold : FontWeight.Medium)
                .fontColor(this.stationTab === 'taobao' ? $r('app.color.nishi_ios_accent_ink') : $r('app.color.nishi_ios_secondary'))
                .padding({ top: 9, bottom: 9 }).borderRadius(9)
                .backgroundColor(this.stationTab === 'taobao' ? $r('app.color.nishi_ios_card') : Color.Transparent)
                .onClick(() => {
                  if (this.stationTab !== 'taobao') {
                    this.stationTab = 'taobao'
                    this.loadPage()
                  }
                })
            }.width('100%').padding(3).borderRadius(12).backgroundColor($r('app.color.nishi_ios_surface'))
            if (this.stationTab === 'taobao') {
              Text('在取件页找「手机号管理」，按提示核对本人收件号。')
                .fontSize(12).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
            }
          }.width('100%').margin({ bottom: 8 })
        }
      }
      Stack() {
        if (this.privacyReady) {
          Web({ src: pickupPortalUrl(this.entry, this.mountedLogin), controller: this.controller })
            .width('100%').height('100%')
            .opacity(this.loading || this.loadError !== '' ? 0 : 1)
            .backgroundColor(Color.White)
            .javaScriptAccess(true).domStorageAccess(true).fileAccess(false).geolocationAccess(false)
            .multiWindowAccess(false).allowWindowOpenMethod(false).mixedMode(MixedMode.None)
            .cacheMode(CacheMode.Online)
            .onControllerAttached(() => { this.prepareWeb() })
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
        if (this.loading || this.loadError !== '') {
          Column({ space: 16 }) {
            if (this.loading) {
              LoadingProgress().width(36).height(36).color($r('app.color.nishi_ios_accent'))
              Text(this.isLogin ? '正在打开' + identityLabel(this.entry) + '登录页' : identityLoadingMessage(this.entry))
                .fontSize(19).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center)
            } else {
              Text(this.loadError).fontSize(15).fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center)
              Button('重新加载').onClick(() => this.loadPage())
            }
          }.width('100%').height('100%').padding(20).justifyContent(FlexAlign.Center)
            .backgroundColor($r('app.color.nishi_ios_card'))
        }
      }.width('100%').layoutWeight(1).borderRadius(this.full ? 0 : 20).clip(true)
      if (this.full) {
        Button('退出全屏').margin(8).onClick(() => { this.full = false })
      } else {
        Text(this.notice || (this.isLogin ? '请在官方页面完成验证，仅限本人操作。' : '仅供本人取件，请勿转发'))
          .fontSize(12).fontColor($r('app.color.nishi_ios_secondary')).textAlign(TextAlign.Center).margin(8)
        Row({ space: 10 }) {
          if (this.isLogin) {
            this.action('返回账号', false, () => this.onClose())
            this.action('查看身份码', true, () => {
              this.isLogin = false
              this.notice = ''
              this.loadPage()
            })
          } else {
            this.action('全屏出示', false, () => { this.full = true })
            if (this.entry === 'sf') {
              this.action('粘贴取件通知', true, () => this.onPaste())
            } else {
              this.action('打开' + identityLabel(this.entry), true, () => this.onApp(this.entry))
            }
          }
        }.width('100%').padding({ bottom: 12 })
      }
    }.width('100%').height('100%').padding({ left: this.full ? 0 : 12, right: this.full ? 0 : 12 })
      .backgroundColor($r('app.color.nishi_ios_canvas'))
  }
}
