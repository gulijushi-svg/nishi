import { bundleManager, common, Want } from '@kit.AbilityKit'
import { window } from '@kit.ArkUI'
import { webview } from '@kit.ArkWeb'
import {
  IDENTITY_ENTRIES, IdentityChoice, PickupDestination, accountFor, choosePickupLaunch, destinationById,
  enabledRows, failedPickupLaunch, identityAppDestination, identityLabel, identityPanelHeight, IdentityVisit, identityVisits,
  identitySessionName, identityTitle, initialIdentityEntry, normalizeChoice, orderedEnabled,
  selectIdentityEntry, setEntryEnabled, tileStatus
} from './PickupIdentity'
import { clearIdentitySession, loadIdentityChoice, saveIdentityChoice } from './PickupIdentityStore'
import { PickupCodeCard } from './PickupCodeCard'
import { PickupAccounts } from './PickupAccounts'
import { PickupPackages } from './PickupPackages'
import { PickupPortal } from './PickupPortal'
import { PickupPlatformTile } from './pickup/PickupPlatformTile'
import { PickupIdentityPanel } from './pickup/PickupIdentityPanel'
import { PICKUP_PLATFORMS } from './pickup/PickupModels'
import { pickupSession } from './pickup/PickupSession'

@CustomDialog
struct PickupChoices {
  controller: CustomDialogController
  @Link choice: IdentityChoice
  @Link signed: string[]
  @Link demo: boolean
  change: (entry: string, enabled: boolean) => void = () => {}

  private checked(id: string): boolean {
    return this.choice.enabled.indexOf(id) >= 0
  }

  build() {
    Column({ space: 8 }) {
      Text('选择显示的平台').fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
      Text('勾选后，身份码页只显示这些取件平台。至少保留 1 个。' + (this.demo ? '更改仅在本次演示中生效。' : ''))
        .fontSize(14).fontColor($r('app.color.nishi_ios_secondary')).margin({ bottom: 6 })
      Scroll() {
        Column() {
          ForEach(IDENTITY_ENTRIES, (id: string) => {
            Row({ space: 12 }) {
              Checkbox({ name: 'identity-' + id, group: 'identity-' + id })
                .select(this.checked(id)).enabled(!this.checked(id) || this.choice.enabled.length > 1)
                .selectedColor($r('app.color.nishi_ios_accent'))
                .onChange((checked: boolean) => { if (checked !== this.checked(id)) this.change(id, checked) })
              Column({ space: 2 }) {
                Text(identityLabel(id)).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_ink'))
                Text(tileStatus(id, this.signed, this.demo, true)).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
              }.alignItems(HorizontalAlign.Start).layoutWeight(1)
                .onClick(() => this.change(id, !this.checked(id)))
            }.width('100%').constraintSize({ minHeight: 54 })
          }, (id: string) => id)
        }.width('100%')
      }.constraintSize({ maxHeight: '52%' }).width('100%')
      Row() {
        Blank()
        Button('完成', { type: ButtonType.Normal }).fontSize(16).fontWeight(600).height(44)
          .backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_ios_accent_ink'))
          .onClick(() => this.controller.close())
      }.width('100%')
    }.padding({ left: 22, right: 22, top: 22, bottom: 10 }).width('88%').constraintSize({ maxWidth: 440 })
      .backgroundColor($r('app.color.nishi_ios_card')).borderRadius(20).alignItems(HorizontalAlign.Start)
  }
}

@Component
export struct PickupPage {
  @Prop @Watch('activeChanged') active: boolean = true
  @StorageLink('nishiDemoMode') @Watch('demoChanged') demo: boolean = false
  @StorageProp('nishiFontScale') textScale: number = 1
  @State private widthVp: number = 330
  @State private topInset: number = 40
  @State private bottomInset: number = 20
  @State private showIdentity: boolean = false
  @State private choice: IdentityChoice = new IdentityChoice()
  @State private signed: string[] = []
  @State private relogin: string[] = []
  @State private selected: string = 'sf'
  @State private pasteOnly: boolean = false
  @State private notice: string = ''
  @State private failure: string = ''
  @State private opening: boolean = false
  @State private ready: boolean = false
  @State private accounts: boolean = false
  @State private account: string = 'taobao'
  @State private portal: string = ''
  @State private login: boolean = false

  @State private demoExpires: number = 0
  @State private revision: number = 0

  @State private visits: IdentityVisit[] = []
  @State private viewport: number = 492
  @State private privacyReady: boolean = false

  private alive: boolean = false
  private epoch: number = 0
  private privacyWanted: boolean = false
  private privacyTask: Promise<void> = Promise.resolve()
  private brightWanted: boolean = false
  private brightWindow: window.Window | undefined = undefined
  private previousBrightness: number = -1
  private brightnessTask: Promise<void> = Promise.resolve()
  private saveTask: Promise<void> = Promise.resolve()
  private demoTimer: number = -1
  private unsubscribe: (() => void) | undefined = undefined
  private ownedPrivacyWindow: window.Window | undefined = undefined
  private antiCtrl: webview.WebviewController = new webview.WebviewController()
  private dialog: CustomDialogController = new CustomDialogController({
    builder: PickupChoices({
      choice: $choice, signed: $signed, demo: $demo,
      change: (entry: string, enabled: boolean) => this.toggle(entry, enabled)
    }),
    alignment: DialogAlignment.Center, autoCancel: true, customStyle: true
  })

  aboutToAppear(): void {
    this.alive = true
    this.unsubscribe = pickupSession.subscribe(() => {
      if (this.alive && !this.demo) {
        this.syncAccountFlags()
        this.syncVisits()
      }
    })
    this.readInsets()
    this.restore()
  }

  private async readInsets(): Promise<void> {
    const ui = this.getUIContext()
    const context = ui.getHostContext()
    if (!context) return
    try {
      const host = await window.getLastWindow(context)
      if (!this.alive) return
      this.topInset = ui.px2vp(host.getWindowAvoidArea(window.AvoidAreaType.TYPE_SYSTEM).topRect.height)
      this.bottomInset = ui.px2vp(host.getWindowAvoidArea(window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR).bottomRect.height)
    } catch {
      // Keep conservative default insets until a window is available.
    }
  }

  aboutToDisappear(): void {
    this.alive = false
    this.epoch++
    this.endDemo()
    if (this.unsubscribe !== undefined) {
      this.unsubscribe()
      this.unsubscribe = undefined
    }
    pickupSession.antiContent.detach(this.antiCtrl)
    this.setBrightness(false)
    this.updatePrivacy(false)
  }

  private activeChanged(): void {
    if (!this.active) {
      this.endDemo()
      this.closeCover()
      this.setBrightness(false)
    } else {
      this.refreshAccounts()
      this.sample()
    }
    this.syncVisits()
  }

  private demoChanged(): void {
    this.closeCover()
    this.endDemo()
    this.ready = false
    this.syncVisits()
    this.notice = ''
    this.failure = ''
    this.pasteOnly = false
    this.restore()
  }

  private syncAccountFlags(): void {
    if (this.demo) {
      if (this.signed.length > 0) this.signed = []
      if (this.relogin.length > 0) this.relogin = []
      return
    }
    const nextSigned: string[] = pickupSession.signedPlatforms()
    if (nextSigned.join(',') !== this.signed.join(',')) {
      this.signed = nextSigned
    }
    const bad: string[] = []
    for (let i: number = 0; i < PICKUP_PLATFORMS.length; i++) {
      if (pickupSession.needsRelogin(PICKUP_PLATFORMS[i])) bad.push(PICKUP_PLATFORMS[i])
    }
    if (bad.join(',') !== this.relogin.join(',')) {
      this.relogin = bad
    }
  }

  private async refreshAccounts(forceVerify: boolean = false): Promise<void> {
    if (this.demo) {
      this.syncAccountFlags()
      return
    }
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx !== undefined) await pickupSession.ensureLoaded(ctx)
    if (!this.alive || this.demo) return
    this.syncAccountFlags()
    if (forceVerify) pickupSession.verifyAll(true)
    this.syncVisits()
  }

  private async restore(): Promise<void> {
    const token: number = ++this.epoch
    let loaded = normalizeChoice([], '')
    const context = this.getUIContext().getHostContext()
    if (!this.demo && context !== undefined) {
      try { loaded = await loadIdentityChoice(context) } catch { /* Use the four default platforms. */ }
      try { await pickupSession.ensureLoaded(context) } catch { /* Keep empty state. */ }
    }
    if (!this.alive || token !== this.epoch) return
    this.syncAccountFlags()
    this.choice = loaded
    this.selected = initialIdentityEntry(loaded, this.signed)
    this.ready = true
    this.sample()
    if (!this.demo) {
      pickupSession.verifyAll(false)
      this.syncVisits()
    }
  }

  private persist(): void {
    if (this.demo) return
    const context: common.Context | undefined = this.getUIContext().getHostContext()
    if (context === undefined) return
    const choice = this.choice
    this.saveTask = this.saveTask.then(async () => {
      if (choice !== this.choice) return
      try {
        await saveIdentityChoice(context, choice)
      } catch {
        this.toast('显示平台暂时没有保存，本次仍会按当前选择展示。')
      }
    })
  }

  private visibleEntries(): string[] {
    return orderedEnabled(this.choice)
  }

  private isEntrySigned(entry: string): boolean {
    const acct: string = accountFor(entry)
    return !this.demo && this.signed.indexOf(acct) >= 0 && this.relogin.indexOf(acct) < 0
  }

  private isEntryRelogin(entry: string): boolean {
    return !this.demo && this.relogin.indexOf(accountFor(entry)) >= 0
  }

  private tileSubtitle(entry: string): string {
    if (this.demo) return '演示'
    if (this.isEntryRelogin(entry)) return '需重登'
    if (entry === 'cainiao' && this.isEntrySigned(entry)) return '共用淘宝'
    return tileStatus(entry, this.signed, this.demo)
  }

  private panelHeight(): number {
    const ids: string[] = this.visibleEntries()
    const rows: number = ids.length > 1 ? enabledRows(ids, this.widthVp, this.textScale).length : 0
    return identityPanelHeight(this.viewport, rows, this.textScale)
  }

  private panelActive(entry: string): boolean {
    return this.selected === entry && this.active && this.showIdentity && this.privacyReady &&
      !this.accounts && this.portal === ''
  }

  private syncVisits(): void {
    this.updatePrivacy(this.alive && this.active && this.showIdentity && !this.demo)
    if (!this.ready || this.demo || !this.alive) {
      this.visits = []
      return
    }
    const owners: Record<string, number> = {}
    for (const account of PICKUP_PLATFORMS) {
      const cred = pickupSession.credentials[account]
      if (cred !== undefined && pickupSession.isSigned(account)) owners[account] = cred.capturedAt
      else if (pickupSession.needsRelogin(account)) owners[account] = -1
    }
    const selected: string = this.active && this.showIdentity ? this.selected : ''
    this.visits = identityVisits(this.visits, this.visibleEntries(), selected, owners)
  }

  private endDemo(): void {
    if (this.demoTimer >= 0) clearTimeout(this.demoTimer)
    this.demoTimer = -1
    this.demoExpires = 0
  }

  private sample(): void {
    this.endDemo()
    if (!this.demo || !this.showIdentity || !this.active || !this.alive) return
    this.revision++
    this.demoExpires = Date.now() + 60000
    this.demoTimer = setTimeout(() => this.sample(), 60000)
  }

  // Keep a single owner across platform switches. Serialize transitions so
  // an earlier open cannot re-enable protection after the page is gone.
  private updatePrivacy(enable: boolean): void {
    if (this.privacyWanted === enable) return
    this.privacyWanted = enable
    this.privacyReady = false
    const context = enable ? this.getUIContext().getHostContext() : undefined
    this.privacyTask = this.privacyTask.then(async () => {
      if (this.privacyWanted !== enable) return
      try {
        if (enable) {
          if (context === undefined) throw new Error('window unavailable')
          const host = await window.getLastWindow(context)
          if (!this.alive || !this.privacyWanted) return
          if (!host.getWindowProperties().isPrivacyMode) {
            await host.setWindowPrivacyMode(true)
            this.ownedPrivacyWindow = host
          }
        } else if (this.ownedPrivacyWindow !== undefined) {
          await this.ownedPrivacyWindow.setWindowPrivacyMode(false)
          this.ownedPrivacyWindow = undefined
        }
      } catch {
        if (enable && this.alive && this.privacyWanted) this.toast('系统未开启防截屏，请勿分享取件页面。')
      } finally {
        if (enable && this.alive && this.privacyWanted) this.privacyReady = true
      }
    })
  }

  private setBrightness(bright: boolean): void {
    if (this.brightWanted === bright) return
    this.brightWanted = bright
    const context = bright ? this.getUIContext().getHostContext() : undefined
    this.brightnessTask = this.brightnessTask.then(async () => {
      if (bright !== this.brightWanted) return
      try {
        if (bright && context !== undefined) {
          if (this.brightWindow !== undefined) return
          const host = await window.getLastWindow(context)
          if (!this.alive || !this.brightWanted) return
          this.previousBrightness = host.getWindowProperties().brightness
          await host.setWindowBrightness(1)
          this.brightWindow = host
        } else if (this.brightWindow !== undefined) {
          await this.brightWindow.setWindowBrightness(this.previousBrightness)
          this.brightWindow = undefined
        }
      } catch { /* Keep the system brightness if the window is unavailable. */ }
    })
  }

  private choose(entry: string): void {
    if (this.choice.enabled.indexOf(entry) < 0) {
      if (entry === 'cainiao') this.openPortal(entry, false)
      return
    }
    if (this.selected !== entry) {
      this.selected = entry
      this.notice = ''
      this.failure = ''
      this.sample()
    }
    if (this.choice.defaultEntry !== entry) {
      this.choice = selectIdentityEntry(this.choice, entry)
      this.persist()
    }
    this.syncVisits()
  }

  private toggle(entry: string, enabled: boolean): void {
    const next = setEntryEnabled(this.choice, entry, enabled)
    this.choice = next
    if (next.enabled.indexOf(this.selected) < 0) {
      this.selected = initialIdentityEntry(next, this.signed)
      this.sample()
    }
    this.syncVisits()
    this.persist()
  }

  private tab(identity: boolean, paste: boolean = false): void {
    if (this.showIdentity === identity && this.pasteOnly === paste) return
    this.showIdentity = identity
    this.pasteOnly = paste
    this.notice = ''
    this.failure = ''
    this.sample()
    this.syncVisits()
  }

  private manage(entry: string): void {
    this.account = accountFor(entry)
    this.accounts = true
  }

  private openPortal(entry: string, login: boolean): void {
    if (this.demo || !this.active) return
    this.login = login
    this.portal = entry
  }

  private closePortal(): void {
    this.portal = ''
    this.refreshAccounts(false)
  }

  private closeCover(): void {
    this.accounts = false
    if (this.portal !== '') this.closePortal()
    const newly: string = pickupSession.lastAddedPlatform
    if (newly !== '' && !this.demo) {
      pickupSession.lastAddedPlatform = ''
      const enabled: string[] = this.visibleEntries()
      let target: string = ''
      for (let i: number = 0; i < enabled.length; i++) {
        if (accountFor(enabled[i]) === newly) {
          target = enabled[i]
          break
        }
      }
      if (target !== '' && target !== this.selected) {
        this.choose(target)
      }
    }
  }

  private confirmClear(id: string): void {
    if (this.demo) return
    const name = identitySessionName(id)
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    this.getUIContext().showAlertDialog({
      title: '退出' + name + '账号？',
      message: '清除泥石内' + name + '的网页登录信息。其他平台和本机取件记录不受影响。',
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: {
        value: '退出账号',
        action: async () => {
          if (ctx !== undefined) await pickupSession.logout(ctx, id)
          this.syncAccountFlags()
          this.syncVisits()
        }
      }
    })
  }

  private toast(message: string): void {
    if (message !== '' && this.alive) this.getUIContext().getPromptAction().showToast({ message: message })
  }

  private async destination(id: string): Promise<void> {
    if (this.demo || this.opening) return
    const item = destinationById(id)
    if (item !== undefined) {
      await this.openDestination(item)
      this.toast(this.failure || this.notice)
    }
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
  private identityCard() {
    if (this.demo && this.demoExpires > 0) {
      PickupCodeCard({
        title: identityTitle(this.selected), active: this.active && this.showIdentity && !this.accounts,
        panelHeight: this.panelHeight(), qr: this.selected === 'taobao', preferBarcode: true,
        content: 'DEMO-' + this.selected.toUpperCase() + '-NOT-VALID-' + this.revision.toString(),
        demo: true, expiresAt: this.demoExpires, onRefresh: () => this.sample()
      })
    } else if (!this.demo) {
      ForEach(this.visits, (visit: IdentityVisit) => {
        PickupIdentityPanel({
          entry: visit.entry, owner: visit.owner, active: this.panelActive(visit.entry),
          panelHeight: this.panelHeight(),
          onManage: () => this.manage(visit.entry),
          onShowCainiao: () => this.choose('cainiao'),
          onOpenFullWeb: () => this.openPortal('cainiao', false),
          onOpenApp: () => this.destination('cainiao-code'),
          onUseNotification: () => this.tab(false, true),
          onClearWeb: () => { clearIdentitySession('cainiao') },
          onBrightChange: (bright: boolean) => {
            if (!bright || this.panelActive(visit.entry)) this.setBrightness(bright)
          }
        })
          .visibility(this.panelActive(visit.entry) ? Visibility.Visible : Visibility.None)
          .hitTestBehavior(this.panelActive(visit.entry) ? HitTestMode.Default : HitTestMode.None)
          .accessibilityLevel(this.panelActive(visit.entry) ? 'auto' : 'no-hide-descendants')
      }, (visit: IdentityVisit) => visit.entry + ':' + visit.owner.toString())
    }
  }

  @Builder
  private pickerActions() {
    Row({ space: 4 }) {
      Text('选择取件平台').layoutWeight(1).fontSize(15).fontWeight(600).maxLines(1)
        .minFontSize(12).maxFontSize(15).fontColor($r('app.color.nishi_ios_ink'))
      Row({ space: 4 }) {
        Image($r('app.media.nishi_sched_list')).width(16).height(16).accessibilityLevel('no')
          .colorFilter($r('app.color.nishi_ios_accent_ink'))
        if (this.widthVp >= 304 * this.textScale) {
          Text('显示平台').fontSize(13).fontWeight(500).fontColor($r('app.color.nishi_ios_accent_ink'))
        }
      }.constraintSize({ minHeight: 44, minWidth: 44 }).justifyContent(FlexAlign.Center)
        .padding({ left: 6, right: 6 }).focusable(true).accessibilityGroup(true).accessibilityText('显示平台')
        .onClick((): void => { this.dialog.open() })
      Row({ space: 4 }) {
        Image($r('app.media.nishi_ios_person')).width(16).height(16).accessibilityLevel('no')
          .colorFilter($r('app.color.nishi_ios_accent_ink'))
        if (this.widthVp >= 304 * this.textScale) {
          Text('管理账号').fontSize(13).fontWeight(500).fontColor($r('app.color.nishi_ios_accent_ink'))
        }
      }.constraintSize({ minHeight: 44, minWidth: 44 }).justifyContent(FlexAlign.Center)
        .padding({ left: 6 }).focusable(true).accessibilityGroup(true).accessibilityText('管理账号')
        .onClick(() => this.manage(this.selected))
    }.width('100%').constraintSize({ minHeight: 48 })
  }

  @Builder
  private identityPage() {
    Scroll() {
      Column() {
        this.pickerActions()
        if (this.visibleEntries().length > 1) {
          Column({ space: 8 }) {
            ForEach(enabledRows(this.visibleEntries(), this.widthVp, this.textScale), (row: string[]) => {
              Row({ space: 8 }) {
                ForEach(row, (id: string) => {
                  PickupPlatformTile({
                    label: identityLabel(id), status: this.tileSubtitle(id), selected: id === this.selected,
                    relogin: this.isEntryRelogin(id), onSelect: () => this.choose(id)
                  }).layoutWeight(1)
                }, (id: string) => id)
              }.width('100%')
            }, (row: string[]) => row.join(','))
          }.width('100%').margin({ bottom: 16 })
        }
        this.identityCard()
      }.width('100%').padding({ bottom: 24 })
    }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
      .visibility(this.showIdentity ? Visibility.Visible : Visibility.None)
      .accessibilityLevel(this.showIdentity ? 'auto' : 'no-hide-descendants')
      .onAreaChange((_old: Area, area: Area) => {
        const height: number = Number(area.height)
        if (height > 0) this.viewport = height
      })
  }

  @Builder
  private cover() {
    Stack() {
      if (this.accounts) {
        PickupAccounts({
          initial: this.account,
          shown: this.visibleEntries().map((id: string) => identityLabel(id)).join('、'),
          signed: this.signed,
          relogin: this.relogin,
          demo: this.demo,
          onBack: () => this.closeCover(),
          onChoices: (): void => { this.dialog.open() },
          onShowCode: (id: string) => {
            pickupSession.lastAddedPlatform = ''
            if (this.choice.enabled.indexOf(id) < 0) {
              this.choice = setEntryEnabled(this.choice, id, true)
            }
            this.accounts = false
            this.showIdentity = true
            this.pasteOnly = false
            this.choose(id)
            this.sample()
          },
          onStation: () => this.openPortal('cainiao', false),
          onRefresh: () => { this.refreshAccounts(true) },
          onLogout: (id: string) => this.confirmClear(id)
        }).visibility(this.portal === '' ? Visibility.Visible : Visibility.Hidden)
      }
      if (this.portal !== '') {
        PickupPortal({
          entry: this.portal,
          login: this.login,
          onClose: () => this.closePortal(),
          onApp: (id: string) => this.destination(identityAppDestination(id)),
          onPaste: () => { this.closeCover(); this.tab(false, true) }
        })
      }
    }.width('100%').height('100%').padding({ top: this.topInset, bottom: this.bottomInset })
      .backgroundColor($r('app.color.nishi_ios_canvas'))
  }

  build() {
    Stack() {
      // Hidden 1x1 Web host generating PDD anti-content on a real https://mdkd.pinduoduo.com origin
      // via synthetic local WebResourceResponse (zero network traffic, real document.cookie/localStorage).
      if (!this.demo) {
        Web({ src: 'https://mdkd.pinduoduo.com/weixin/package', controller: this.antiCtrl })
          .width(1).height(1).opacity(0).hitTestBehavior(HitTestMode.None)
          .javaScriptAccess(true).domStorageAccess(true).fileAccess(false).geolocationAccess(false)
          .mixedMode(MixedMode.None)
          .onInterceptRequest((event: OnInterceptRequestEvent) => {
            const resp: WebResourceResponse = new WebResourceResponse()
            const reqUrl: string = event.request.getRequestUrl()
            const ok: boolean = reqUrl === 'https://mdkd.pinduoduo.com/weixin/package' ||
              reqUrl.startsWith('https://mdkd.pinduoduo.com/weixin/package?')
            resp.setResponseEncoding('utf-8')
            resp.setResponseMimeType('text/html')
            resp.setResponseData(ok ? '<!DOCTYPE html><html><head></head><body></body></html>' : '')
            resp.setResponseCode(ok ? 200 : 403)
            resp.setReasonMessage(ok ? 'OK' : 'Blocked')
            resp.setResponseIsReady(true)
            return resp
          })
          .onControllerAttached(() => {
            const ctx: common.Context | undefined = this.getUIContext().getHostContext()
            if (ctx !== undefined) pickupSession.antiContent.attach(this.antiCtrl, ctx)
          })
          .onPageEnd((event: OnPageEndEvent) => {
            pickupSession.antiContent.markPageReady(event.url)
          })
      }

      Column() {
        Column() {
          Row() {
            Row({ space: 6 }) {
              Image($r('app.media.nishi_ios_parcel')).width(19).height(19)
                .colorFilter(!this.showIdentity ? $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_secondary'))
              Text('包裹').fontSize(15)
                .fontWeight(!this.showIdentity ? FontWeight.Bold : FontWeight.Medium)
                .fontColor(!this.showIdentity ? $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_secondary'))
            }
            .layoutWeight(1).constraintSize({ minHeight: 43 }).justifyContent(FlexAlign.Center)
            .borderRadius(10)
            .backgroundColor(!this.showIdentity ? $r('app.color.nishi_ios_card') : Color.Transparent)
            .onClick(() => { this.tab(false) })

            Row({ space: 6 }) {
              Image($r('app.media.nishi_ios_qr')).width(19).height(19)
                .colorFilter(this.showIdentity ? $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_secondary'))
              Text('身份码').fontSize(15)
                .fontWeight(this.showIdentity ? FontWeight.Bold : FontWeight.Medium)
                .fontColor(this.showIdentity ? $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_secondary'))
            }
            .layoutWeight(1).constraintSize({ minHeight: 43 }).justifyContent(FlexAlign.Center)
            .borderRadius(10)
            .backgroundColor(this.showIdentity ? $r('app.color.nishi_ios_card') : Color.Transparent)
            .onClick(() => { this.tab(true) })
          }
          .width('100%').padding(3).margin({ bottom: 8 }).borderRadius(12)
          .backgroundColor($r('app.color.nishi_ios_surface'))

          if (!this.ready) {
            LoadingProgress().width(36).height(36).margin(32)
          } else {
            if (this.showIdentity || this.visits.length > 0) this.identityPage()
            if (!this.showIdentity) {
              PickupPackages({
                demo: this.demo,
                signed: this.signed,
                relogin: this.relogin,
                onAccounts: () => this.manage('taobao'),
                onIdentity: () => this.tab(true),
                onDestination: (id: string) => this.destination(id),
                pasteOnly: this.pasteOnly,
                onEndPaste: () => { this.pasteOnly = false }
              })
            }
          }
        }.width('100%').constraintSize({ maxWidth: 650 }).height('100%')
          .onAreaChange((_old: Area, area: Area) => { this.widthVp = Number(area.width) })
      }
      .width('100%').height('100%').padding({ left: 16, right: 16, top: 8 })
      .backgroundColor($r('app.color.nishi_ios_canvas'))
      .bindContentCover(this.accounts || this.portal !== '', this.cover(), {
        modalTransition: ModalTransition.DEFAULT,
        backgroundColor: $r('app.color.nishi_ios_canvas'),
        onWillDismiss: (action: DismissContentCoverAction) => {
          if (this.accounts && this.portal !== '') this.closePortal()
          else { this.closeCover(); action.dismiss() }
        },
        onDisappear: () => this.closeCover()
      })
    }.width('100%').height('100%')
  }
}
