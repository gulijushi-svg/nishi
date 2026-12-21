import { bundleManager, common, Want } from '@kit.AbilityKit'
import { util } from '@kit.ArkTS'
import { webview } from '@kit.ArkWeb'
import {
  CAINIAO_PHASE_PROBE, IDENTITY_ENTRIES, IdentityChoice, IdentityLoadState, PickupDestination,
  allowsIdentityNavigation, cainiaoBootstrap, choosePickupLaunch, destinationById, failedPickupLaunch,
  identityAppDestination, identityIdleSubtitle, identityLabel, identityLoadingMessage, identityOfficialPage,
  identitySessionName, identityTitle, initialIdentityEntry, normalizeChoice,
  orderedEnabled, parseCainiaoCardPhase, pickupDestinationsInGroup, selectIdentityEntry, setEntryEnabled,
  tileStatus
} from './PickupIdentity'
import { clearIdentitySession, loadIdentityChoice, saveIdentityChoice } from './PickupIdentityStore'
import { IOSIconBadge, IOSStatusPill } from '../../ui/ios/IOSVisuals'

const MOBILE_AGENT: string =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
const SF_NOTE: string =
  '顺丰身份码需要在顺丰速运 App 或微信小程序里出示。鸿蒙版没有顺丰登录接口，也没有可嵌入的公开身份码网页，所以这里不能出示顺丰身份码。'

/** In-app express page. Packages keep the external shortcuts. Identity codes stay inside Nishi. */
@Component
export struct PickupPage {
  @Prop @Watch('activeChanged') active: boolean = true
  @StorageProp('nishiDemoMode') @Watch('demoChanged') demo: boolean = false
  @StorageProp('nishiAppAppearance') @Watch('appearanceChanged') appearance: string = 'system'
  @State private showIdentity: boolean = false
  @State private choice: IdentityChoice = new IdentityChoice()
  @State private selected: string = 'sf'
  @State private choiceOpen: boolean = false
  @State private loading: boolean = false
  @State private loadError: string = ''
  @State private cardPhase: string = 'loading'
  @State private webShown: boolean = false
  @State private notice: string = ''
  @State private failure: string = ''
  @State private opening: boolean = false
  @State private demoLoading: boolean = true
  @State private clearing: boolean = false
  @State private ready: boolean = false
  private load: IdentityLoadState = new IdentityLoadState()
  private controller: webview.WebviewController = new webview.WebviewController()
  private cardScript: string = ''
  private pendingUrl: string = ''
  private alive: boolean = false
  private webReady: boolean = false
  private epoch: number = 0
  private probe: number = -1
  private ticker: number = -1
  private demoTimer: number = -1

  aboutToAppear(): void {
    this.alive = true
    this.choice = normalizeChoice([], '')
    this.selected = initialIdentityEntry(this.choice)
    this.restore()
    this.readScript()
    this.ticker = setInterval(() => { this.onTick() }, 250)
  }

  aboutToDisappear(): void {
    this.alive = false
    this.epoch++
    this.stopProbe()
    if (this.ticker >= 0) clearInterval(this.ticker)
    if (this.demoTimer >= 0) clearTimeout(this.demoTimer)
    this.ticker = -1
    this.demoTimer = -1
  }

  private activeChanged(): void {
    if (this.active && this.showIdentity) this.syncSelected(false)
  }

  private demoChanged(): void {
    this.epoch++
    this.notice = ''
    this.failure = ''
    this.choiceOpen = false
    if (this.demo) {
      this.choice = normalizeChoice([], '')
      this.selected = 'sf'
      this.ready = true
      this.syncSelected(true)
      return
    }
    this.restore()
  }

  private appearanceChanged(): void {
    if (this.showIdentity && this.selected === 'cainiao' && this.webReady &&
      this.load.error === '' && this.load.stage !== 'page') {
      this.injectCard()
    }
  }

  private async restore(): Promise<void> {
    const token: number = ++this.epoch
    if (this.demo) {
      this.ready = true
      this.syncSelected(true)
      return
    }
    const context: common.Context | undefined = this.getUIContext().getHostContext()
    let loaded: IdentityChoice = normalizeChoice([], '')
    if (context !== undefined) {
      try {
        loaded = await loadIdentityChoice(context)
      } catch {
        loaded = normalizeChoice([], '')
      }
    }
    if (!this.alive || token !== this.epoch || this.demo) return
    this.choice = loaded
    this.selected = initialIdentityEntry(loaded)
    this.ready = true
    this.syncSelected(false)
  }

  private async readScript(): Promise<void> {
    const context: common.Context | undefined = this.getUIContext().getHostContext()
    if (context === undefined) return
    try {
      const bytes: Uint8Array = await context.resourceManager.getRawFileContent('cainiao_card.js')
      this.cardScript = util.TextDecoder.create('utf-8').decodeToString(bytes)
    } catch {
      this.cardScript = ''
    }
  }

  private async persist(): Promise<void> {
    if (this.demo) return
    const context: common.Context | undefined = this.getUIContext().getHostContext()
    if (context === undefined) return
    try {
      await saveIdentityChoice(context, this.choice)
    } catch {
      this.notice = '显示平台暂时没有保存，本次仍会按当前选择展示。'
    }
  }

  private visibleEntries(): string[] {
    return orderedEnabled(this.choice)
  }

  private usesWeb(): boolean {
    return !this.demo && identityOfficialPage(this.selected) !== ''
  }

  private dark(): boolean {
    return this.appearance === 'dark'
  }

  private publishLoad(): void {
    this.loading = this.load.showsPlaceholder()
    this.loadError = this.load.error
    this.cardPhase = this.load.cardPhase
  }

  private syncSelected(restartDemo: boolean): void {
    this.notice = ''
    this.failure = ''
    this.stopProbe()
    if (this.demo) {
      this.webShown = false
      this.pendingUrl = ''
      if (restartDemo) this.armDemo()
      return
    }
    const page: string = identityOfficialPage(this.selected)
    this.load.entry = this.selected
    this.load.timeoutMs = 35000
    this.pendingUrl = page
    if (page === '' || !this.showIdentity) {
      this.webShown = false
      this.webReady = false
      this.load.error = ''
      this.load.stage = ''
      this.load.deadline = 0
      this.publishLoad()
      return
    }
    this.load.start(Date.now())
    this.publishLoad()
    this.webShown = true
    if (this.webReady) {
      try { this.controller.loadUrl(page) } catch { this.failLoad('网页暂时无法打开，请稍后重试') }
    }
  }

  private armDemo(): void {
    if (this.demoTimer >= 0) clearTimeout(this.demoTimer)
    this.demoLoading = true
    this.demoTimer = setTimeout(() => {
      this.demoTimer = -1
      if (this.alive && this.demo) this.demoLoading = false
    }, 700)
  }

  private onTick(): void {
    if (!this.alive || !this.showIdentity || !this.usesWeb()) return
    if (this.load.tick(Date.now())) {
      this.stopProbe()
      try { this.controller.stop() } catch { /* already stopped */ }
      this.publishLoad()
    }
  }

  private prepareWeb(): void {
    this.webReady = true
    try { this.controller.setCustomUserAgent(MOBILE_AGENT) } catch { /* default agent still loads the page */ }
    if (this.pendingUrl !== '') {
      try { this.controller.loadUrl(this.pendingUrl) } catch { this.failLoad('网页暂时无法打开，请稍后重试') }
    }
  }

  private pageBegan(url: string): void {
    if (!this.trackable(url)) return
    this.stopProbe()
    this.load.start(Date.now())
    this.publishLoad()
  }

  private pageEnded(url: string): void {
    if (!this.trackable(url)) return
    this.load.finishPage(url, Date.now())
    this.publishLoad()
    if (this.load.stage === 'card') this.injectCard()
  }

  private trackable(url: string): boolean {
    if (!this.alive || url === '' || url === 'about:blank') return false
    if (!allowsIdentityNavigation(url, this.selected)) {
      this.notice = '已阻止离开' + identityLabel(this.selected) + '官方页面'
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
    if (allowsIdentityNavigation(url, this.selected)) return false
    this.notice = '已阻止离开' + identityLabel(this.selected) + '官方页面'
    return true
  }

  private failLoad(message: string): void {
    this.stopProbe()
    this.load.fail(message)
    this.publishLoad()
  }

  private injectCard(): void {
    if (this.cardScript === '' || !this.webReady) return
    try {
      this.controller.runJavaScript(cainiaoBootstrap(this.cardScript, this.dark()))
    } catch {
      return
    }
    this.startProbe()
  }

  private startProbe(): void {
    this.stopProbe()
    this.probe = setInterval(() => { this.probeCard() }, 180)
  }

  private stopProbe(): void {
    if (this.probe >= 0) clearInterval(this.probe)
    this.probe = -1
  }

  private async probeCard(): Promise<void> {
    // Keep probing after the barcode is ready. A later refresh back to loading starts a new card timeout.
    if (!this.alive || this.selected !== 'cainiao' || this.load.stage === 'page' || this.load.error !== '') return
    let raw: string = ''
    try {
      raw = await this.controller.runJavaScript(CAINIAO_PHASE_PROBE)
    } catch {
      return
    }
    if (!this.alive || this.selected !== 'cainiao' || this.load.stage === 'page' || this.load.error !== '') return
    this.load.sample(parseCainiaoCardPhase(raw), Date.now())
    this.publishLoad()
  }

  private refreshCurrent(): void {
    if (this.clearing) return
    if (this.demo) {
      this.armDemo()
      return
    }
    const page: string = identityOfficialPage(this.selected)
    if (page === '' || !this.webReady) {
      this.syncSelected(false)
      return
    }
    this.load.start(Date.now())
    this.publishLoad()
    try {
      const current: string = this.controller.getUrl()
      if (allowsIdentityNavigation(current, this.selected)) this.controller.refresh()
      else this.controller.loadUrl(page)
    } catch {
      this.failLoad('网页暂时无法打开，请稍后重试')
    }
  }

  private reloadWeb(): void {
    this.notice = ''
    this.syncSelected(false)
  }

  private choose(entry: string): void {
    if (entry === this.selected || this.clearing) return
    this.choice = selectIdentityEntry(this.choice, entry)
    this.selected = initialIdentityEntry(this.choice)
    this.syncSelected(true)
    this.persist()
  }

  private toggle(entry: string, enabled: boolean): void {
    const next: IdentityChoice = setEntryEnabled(this.choice, entry, enabled)
    this.choice = next
    if (next.enabled.indexOf(this.selected) < 0) {
      this.selected = initialIdentityEntry(next)
      this.syncSelected(true)
    }
    this.persist()
  }

  private openIdentityTab(): void {
    this.showIdentity = true
    this.failure = ''
    this.syncSelected(true)
  }

  private openPackagesTab(): void {
    this.showIdentity = false
    this.choiceOpen = false
    this.failure = ''
    this.webShown = false
    this.webReady = false
    this.stopProbe()
  }

  private confirmClear(): void {
    const name: string = identitySessionName(this.selected)
    if (name === '' || this.clearing || this.demo) return
    this.getUIContext().showAlertDialog({
      title: '切换' + name + '账号？',
      message: '将清除泥石内' + name + '的网页登录并重新打开取件页。其他平台的登录不受影响。',
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: { value: '清除并重新登录', action: () => { this.clearLogin() } }
    })
  }

  private clearLogin(): void {
    if (this.clearing) return
    this.clearing = true
    this.stopProbe()
    try { this.controller.stop() } catch { /* no page was open */ }
    clearIdentitySession(this.selected)
    this.clearing = false
    this.syncSelected(false)
  }

  private async openCurrentApp(): Promise<void> {
    const id: string = identityAppDestination(this.selected)
    const item: PickupDestination | undefined = destinationById(id)
    if (item !== undefined) await this.openDestination(item)
  }

  private async openDestination(item: PickupDestination): Promise<void> {
    if (this.opening) return
    this.opening = true
    this.notice = ''
    this.failure = ''
    const context: common.UIAbilityContext | undefined =
      this.getUIContext().getHostContext() as common.UIAbilityContext | undefined
    if (context === undefined) {
      this.failure = failedPickupLaunch(item.title).notice
      this.opening = false
      return
    }
    const launch = choosePickupLaunch(item, this.canOpen(item.appUrl))
    if (launch.url === '') {
      this.failure = launch.notice
      this.opening = false
      return
    }
    const opened: boolean = await this.openUri(context, launch.url)
    if (opened) {
      this.notice = launch.notice
    } else if (launch.kind === 'app' && item.webUrl !== '') {
      const fallback: boolean = await this.openUri(context, item.webUrl)
      this.notice = fallback ? '已通过浏览器打开淘宝页面。' : ''
      if (!fallback) this.failure = failedPickupLaunch(item.title).notice
    } else {
      this.failure = failedPickupLaunch(item.title).notice
    }
    this.opening = false
  }

  private canOpen(url: string): boolean {
    try { return bundleManager.canOpenLink(url) } catch { return false }
  }

  private async openUri(context: common.UIAbilityContext, url: string): Promise<boolean> {
    const want: Want = {
      action: 'ohos.want.action.viewData',
      entities: ['entity.system.browsable'],
      uri: url
    }
    try {
      await context.startAbility(want)
      return true
    } catch {
      return false
    }
  }

  @Builder
  private pageTab(title: string, selected: boolean, action: () => void) {
    Row({ space: 6 }) {
      Image(selected || title === '身份码' ? $r('app.media.nishi_ios_qr') : $r('app.media.nishi_ios_parcel'))
        .width(16).height(16).colorFilter(selected ? $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_secondary'))
      Text(title).fontSize(15).fontWeight(selected ? FontWeight.Bold : FontWeight.Medium)
        .fontColor(selected ? $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_secondary'))
    }
    .layoutWeight(1).constraintSize({ minHeight: 40 }).justifyContent(FlexAlign.Center)
    .borderRadius(10).backgroundColor(selected ? $r('app.color.nishi_ios_card') : Color.Transparent)
    .onClick(action)
  }

  @Builder
  private picker() {
    Row() {
      this.pageTab('包裹', !this.showIdentity, () => { this.openPackagesTab() })
      this.pageTab('身份码', this.showIdentity, () => { this.openIdentityTab() })
    }
    .width('100%').padding(3).borderRadius(12).backgroundColor($r('app.color.nishi_ios_surface'))
  }

  @Builder
  private destinationRow(item: PickupDestination, tint: ResourceColor, back: ResourceColor) {
    Row({ space: 12 }) {
      IOSIconBadge({
        icon: item.group === '取件码' ? $r('app.media.nishi_ios_qr') : $r('app.media.nishi_ios_parcel'),
        tint: tint, back: back, badgeSize: 34
      })
      Column({ space: 2 }) {
        Text(item.title).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_ink'))
        Text(item.webUrl === '' ? '打开' + item.appName : '打开' + item.appName + '，无法打开时用浏览器')
          .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Image($r('app.media.nishi_ios_arrow')).width(13).height(13).accessibilityLevel('no')
    }
    .width('100%').constraintSize({ minHeight: 60 }).padding({ left: 16, right: 16, top: 12, bottom: 12 })
    .enabled(!this.opening)
    .onClick(() => { this.openDestination(item) })
  }

  @Builder
  private destinationGroup(group: string, tint: ResourceColor, back: ResourceColor) {
    Column({ space: 10 }) {
      Text(group).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_ink')).width('100%')
      Column() {
        ForEach(pickupDestinationsInGroup(group), (item: PickupDestination, index: number) => {
          if (index > 0) Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 62 })
          this.destinationRow(item, tint, back)
        }, (item: PickupDestination) => item.id)
      }.width('100%').borderRadius(20).backgroundColor($r('app.color.nishi_ios_card'))
        .clip(true)
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private packagesPage() {
    Scroll() {
      Column({ space: 16 }) {
        Column({ space: 6 }) {
          Text('取件码和快递列表').fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
          Text('打开拼多多、菜鸟或淘宝查看。泥石不读取、也不保存包裹信息。')
            .fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
        }.width('100%').alignItems(HorizontalAlign.Start).padding(18).borderRadius(20)
          .backgroundColor($r('app.color.nishi_ios_card'))
        if (this.notice !== '') Text(this.notice).fontSize(14).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
        if (this.failure !== '') Text(this.failure).fontSize(14).fontColor($r('app.color.nishi_ios_red')).width('100%')
        this.destinationGroup('取件码', $r('app.color.nishi_ios_indigo'), $r('app.color.nishi_ios_indigo_soft'))
        this.destinationGroup('快递列表', $r('app.color.nishi_ios_orange'), $r('app.color.nishi_ios_orange_soft'))
      }.width('100%').constraintSize({ maxWidth: 650 }).alignItems(HorizontalAlign.Start).padding({ bottom: 28 })
    }.layoutWeight(1).edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).scrollBar(BarState.Off).align(Alignment.Top)
  }

  @Builder
  private platformTile(entry: string) {
    Column({ space: 3 }) {
      Text(identityLabel(entry)).fontSize(15).fontWeight(FontWeight.Medium)
        .fontColor(entry === this.selected ? $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_ink'))
      Text(tileStatus(entry, entry === this.selected, this.demo, this.cardPhase)).fontSize(11)
        .fontColor(entry === this.selected ? $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_secondary'))
    }
    .layoutWeight(1).constraintSize({ minHeight: 58 }).justifyContent(FlexAlign.Center)
    .borderRadius(14)
    .backgroundColor(entry === this.selected ? $r('app.color.nishi_ios_accent_soft') : $r('app.color.nishi_ios_card'))
    .border({ width: 1, color: entry === this.selected ? $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_line') })
    .onClick(() => { this.choose(entry) })
  }

  @Builder
  private loadingPane(message: string) {
    Column({ space: 16 }) {
      LoadingProgress().width(36).height(36).color($r('app.color.nishi_ios_accent'))
      Text(message).fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
        .textAlign(TextAlign.Center)
    }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private identityCard() {
    Column() {
      if (this.demo) {
        if (this.demoLoading) {
          this.loadingPane(identityLoadingMessage(this.selected))
        } else {
          Column({ space: 12 }) {
            Image($r('app.media.nishi_ios_qr')).width(36).height(36).colorFilter($r('app.color.nishi_ios_accent'))
            Text(identityTitle(this.selected)).fontSize(20).fontWeight(FontWeight.Bold)
              .fontColor($r('app.color.nishi_ios_ink'))
            Text('DEMO-' + this.selected.toUpperCase() + '-NOT-VALID').fontSize(16).fontWeight(FontWeight.Bold)
              .fontColor($r('app.color.nishi_ios_ink'))
            Text('离线演示样例，不能用于取件。').fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
              .textAlign(TextAlign.Center)
          }.width('100%').height('100%').justifyContent(FlexAlign.Center).padding(24)
        }
      } else if (identityOfficialPage(this.selected) === '') {
        Column({ space: 12 }) {
          Image($r('app.media.nishi_ios_qr')).width(36).height(36).colorFilter($r('app.color.nishi_ios_accent'))
          Text(identityTitle(this.selected)).fontSize(20).fontWeight(FontWeight.Bold)
            .fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center)
          Text(SF_NOTE).fontSize(14).fontColor($r('app.color.nishi_ios_secondary')).textAlign(TextAlign.Center)
        }.width('100%').height('100%').justifyContent(FlexAlign.Center).padding(24)
      } else if (this.clearing) {
        this.loadingPane('正在清除网页登录')
      } else {
        Stack() {
          if (this.webShown) {
            Web({ src: 'about:blank', controller: this.controller })
              .width('100%').height('100%')
              .opacity(this.loading || this.loadError !== '' ? 0 : 1)
              .backgroundColor($r('app.color.nishi_ios_card'))
              .javaScriptAccess(true).domStorageAccess(true).fileAccess(false).geolocationAccess(false)
              .onlineImageAccess(true).imageAccess(true).mixedMode(MixedMode.None)
              .onControllerAttached(() => { this.prepareWeb() })
              .onLoadIntercept((event: OnLoadInterceptEvent) => this.intercept(event.data))
              .onPageBegin((event: OnPageBeginEvent) => { this.pageBegan(event.url) })
              .onPageEnd((event: OnPageEndEvent) => { this.pageEnded(event.url) })
              .onErrorReceive((event: OnErrorReceiveEvent) => {
                if (!event.request.isMainFrame() || event.error.getErrorCode() === -3 || !this.loading) return
                this.failLoad('网页加载失败，请检查网络后重试')
              })
          }
          if (this.loading) this.loadingPane(identityLoadingMessage(this.selected))
          if (this.loadError !== '') {
            Column({ space: 12 }) {
              Text(this.loadError).fontSize(15).fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center)
              Button('重新加载', { type: ButtonType.Normal }).height(44).fontSize(16)
                .backgroundColor($r('app.color.nishi_ios_accent')).fontColor(Color.White)
                .onClick(() => { this.reloadWeb() })
            }.width('100%').height('100%').justifyContent(FlexAlign.Center).padding(24)
              .backgroundColor($r('app.color.nishi_ios_card'))
          }
        }.width('100%').height('100%')
      }
    }
    .width('100%').layoutWeight(1).constraintSize({ minHeight: 280 }).borderRadius(20).clip(true)
    .backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private identityPage() {
    Column({ space: 12 }) {
      Row() {
        Text('选择取件平台').fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
        Blank().layoutWeight(1)
        if (!this.demo && identitySessionName(this.selected) !== '') {
          Text('切换账号').fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_accent'))
            .constraintSize({ minHeight: 44 }).padding({ left: 8, right: 8 })
            .enabled(!this.clearing).onClick(() => { this.confirmClear() })
        }
        Text('显示平台').fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_accent'))
          .constraintSize({ minHeight: 44 }).padding({ left: 8 }).onClick(() => { this.choiceOpen = true })
      }.width('100%')
      if (this.visibleEntries().length > 1) {
        Row({ space: 8 }) {
          ForEach(this.visibleEntries(), (entry: string) => {
            this.platformTile(entry)
          }, (entry: string) => entry)
        }.width('100%')
      }
      this.identityCard()
      if (this.demo || identityOfficialPage(this.selected) !== '') {
        Row({ space: 10 }) {
          Button('刷新', { type: ButtonType.Normal }).layoutWeight(1).height(44).fontSize(16)
            .backgroundColor($r('app.color.nishi_ios_surface')).fontColor($r('app.color.nishi_ios_ink'))
            .enabled(!this.clearing).onClick(() => { this.refreshCurrent() })
          if (identityAppDestination(this.selected) !== '') {
            Button('打开' + identityLabel(this.selected), { type: ButtonType.Normal }).layoutWeight(1).height(44)
              .fontSize(16).backgroundColor($r('app.color.nishi_ios_accent')).fontColor(Color.White)
              .enabled(!this.opening).onClick(() => { this.openCurrentApp() })
          }
        }.width('100%')
      }
      if (this.notice !== '') Text(this.notice).fontSize(13).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
      Text('身份码由官方页面实时出示。泥石不保存码值。').fontSize(12)
        .fontColor($r('app.color.nishi_ios_tertiary')).width('100%').textAlign(TextAlign.Center)
    }.width('100%').layoutWeight(1).alignItems(HorizontalAlign.Start)
  }

  @Builder
  private choiceSheet() {
    Column({ space: 8 }) {
      Text('选择显示的平台').fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
        .width('100%').textAlign(TextAlign.Center).padding({ top: 8 })
      Text(this.demo ? '勾选后，身份码页只显示这些取件平台。至少保留 1 个。更改仅在本次演示中生效。' :
        '勾选后，身份码页只显示这些取件平台。至少保留 1 个。选择会保存在本机。')
        .fontSize(14).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
      ForEach(IDENTITY_ENTRIES, (entry: string) => {
        Row({ space: 12 }) {
          Checkbox({ name: 'identity-' + entry, group: 'identity-' + entry })
            .select(this.choice.enabled.indexOf(entry) >= 0)
            .enabled(!(this.choice.enabled.indexOf(entry) >= 0 && this.choice.enabled.length === 1))
            .selectedColor($r('app.color.nishi_ios_accent'))
            .onChange((checked: boolean) => { this.toggle(entry, checked) })
          Column({ space: 2 }) {
            Text(identityLabel(entry)).fontSize(16).fontColor($r('app.color.nishi_ios_ink'))
            Text(entry === 'cainiao' ? '可用网页或淘宝登录' : identityIdleSubtitle(entry))
              .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
          }.alignItems(HorizontalAlign.Start).layoutWeight(1)
        }.width('100%').constraintSize({ minHeight: 52 })
      }, (entry: string) => entry)
      Button('完成', { type: ButtonType.Normal }).width('100%').height(44).fontSize(16).fontWeight(FontWeight.Medium)
        .backgroundColor($r('app.color.nishi_ios_accent')).fontColor(Color.White).margin({ top: 8 })
        .onClick(() => { this.choiceOpen = false })
    }.width('100%').padding({ left: 20, right: 20, bottom: 24 }).alignItems(HorizontalAlign.Start)
  }

  build() {
    Column({ space: 12 }) {
      this.picker()
      if (!this.ready) {
        this.loadingPane('正在读取已保存的平台')
      } else if (this.showIdentity) {
        this.identityPage()
      } else {
        this.packagesPage()
      }
    }
    .width('100%').height('100%').alignItems(HorizontalAlign.Start)
    .padding({ left: 16, right: 16, top: 8 })
    .backgroundColor($r('app.color.nishi_ios_canvas'))
    .bindSheet(this.choiceOpen, this.choiceSheet(), {
      height: SheetSize.MEDIUM, dragBar: true, showClose: false,
      backgroundColor: $r('app.color.nishi_ios_canvas'),
      onDisappear: () => { this.choiceOpen = false }
    })
  }
}
