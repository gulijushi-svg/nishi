import { demoWash, demoDetail } from './ServiceDemo'
import { scanServiceCode } from './ServiceNative'
import { CampusScanGate, ScanOutcome } from './ServiceScanGate'
import { serviceError, serviceGeneration, washClient, withCampusAccount } from './ServiceSession'
import { washDeviceInputParse } from './WaterWashClient'
import { fetchWashDetail, loadWashClocks, loadWashDevices, loadWashOrders, prepareReview, receiptFor, washCheckout, WashReview } from './WashOperations'
import { loadCashier } from './WashPayment'
import {
  WashAddon, WashAddonGroup, WashChoice, ReceiptLine, WashDetail, WashDevice, WashOrder, WashSku, WashSnapshot, WashTimeTier,
  addonCopies, changeChoice, groupSupplies, initialTimedPort, isTimed, moneyText, orderState, preserveTimedMinutes,
  reportedWashUsage, supplySku, timeTiers, washAddonSummary, washCategory, washTierKey
} from './ServiceParityModel'
import { ServiceLoginCard } from './ServiceLoginCard'
import { DeviceInputDialog } from './DeviceInputDialog'
import { IOSIconBadge } from '../../ui/ios/IOSVisuals'

@Component
export struct WashParity {
  @StorageProp('nishiWashConnected') @Watch('resetAccount') connected: boolean = false
  @StorageProp('nishiDemoMode') @Watch('resetAccount') demo: boolean = false
  @State private busy: boolean = false
  @State private scanning: boolean = false
  @State private paying: boolean = false
  @State private message: string = ''
  @State private recovery: string = ''
  private request: number = 0
  private orderPage: number = 0
  private alive: boolean = false
  private scanGate: CampusScanGate = new CampusScanGate()
  @State private snapshot: WashSnapshot | undefined = undefined
  @Prop @Watch('visibilityChanged') active: boolean = true
  @StorageLink('nishiServiceEditing') serviceEditing: boolean = false
  @StorageProp('nishiServiceBack') @Watch('formReturn') serviceBack: number = 0
  @State private orders: boolean = false
  @State private detailId: number = 0
  @State private orderId: string = ''
  @State private washSheetOpen: boolean = false
  @StorageProp('nishiFontScale') private textScale: number = 1
  @State private choices: WashChoice[] = []
  @State private simple: number[] = []
  @State private portId: number = 0
  @State private minutes: number = 0
  @State private reviewOpen: boolean = false
  @State private now: number = Date.now()
  private clock: number = -1
  private manual: CustomDialogController | undefined = undefined

  aboutToAppear(): void {
    this.alive = true
    this.scanGate.mount(this.active)
    this.resetAccount()
  }

  aboutToDisappear(): void {
    this.alive = false
    this.scanGate.destroy()
    this.scanning = false
    this.request++
    this.clearClock()
    if (this.manual !== undefined) {
      this.closeManual()
    }
    this.closeWashSheet()
  }

  private scanStamp(): string {
    return (this.demo ? 'D' : 'L') + ':' + (this.connected ? '1' : '0') + ':' + serviceGeneration('wash').toString()
  }

  private visibilityChanged(): void {
    if (this.paying) return
    if (this.active) {
      const outcome = this.scanGate.activate(this.scanStamp())
      this.scanning = this.scanGate.isBusy()
      this.updateClock()
      if (outcome.kind !== 'none') {
        this.consumeScanOutcome(outcome)
        return
      }
      if (this.scanGate.isScanning()) return
      if (this.snapshot && !this.washSheetOpen) this.refresh(true)
    } else {
      const preservingScan = this.scanGate.deactivate()
      this.clearClock()
      if (this.manual !== undefined) this.closeManual()
      if (preservingScan) return
      this.request++
      this.busy = false
      if (this.washSheetOpen) this.closeWashSheet()
    }
  }

  private clearClock(): void {
    if (this.clock !== -1) {
      clearInterval(this.clock)
      this.clock = -1
    }
  }

  private updateClock(): void {
    this.clearClock()
    this.now = Date.now()
    if (this.active && this.snapshot?.devices.some((device: WashDevice) => device.runningUntil > this.now) === true) {
      this.clock = setInterval(() => {
        this.now = Date.now()
        if (this.snapshot?.devices.some((device: WashDevice) => device.runningUntil > this.now) !== true) {
          this.clearClock()
        }
      }, 1000)
    }
  }

  private closeManual(): void {
    const controller = this.manual
    this.manual = undefined
    this.serviceEditing = false
    controller?.close()
  }

  private openManual(): void {
    if (this.manual !== undefined || this.snapshot === undefined || this.busy || this.scanning || this.paying) {
      return
    }
    this.serviceEditing = true
    this.manual = new CustomDialogController({
      builder: DeviceInputDialog({ kind: 'wash', onClose: () => this.closeManual(),
        onSubmit: (raw: string) => { this.closeManual(); this.resolveDevice(raw, true) } }),
      alignment: DialogAlignment.Bottom, customStyle: true, autoCancel: true,
      cancel: (): void => {
        this.manual = undefined
        this.serviceEditing = false
      }
    })
    this.manual.open()
  }

  private formReturn(): void {
    if (!this.active || this.reviewOpen || this.paying || (!this.washSheetOpen && this.manual === undefined)) return
    if (this.manual !== undefined) this.closeManual()
    else this.closeWashSheet()
    const revision = AppStorage.get<number>('nishiContinueTab') ?? 0
    AppStorage.setOrCreate<number>('nishiContinueTab', revision + 1)
  }

  private current(tick: number): boolean {
    return this.alive && tick === this.request && (this.active || this.paying) && (this.demo || this.connected)
  }

  private async resetAccount(): Promise<void> {
    this.request++
    this.scanGate.invalidate()
    this.scanning = false
    this.closeWashSheet()
    if (this.manual) this.closeManual()
    this.orders = false
    this.orderPage = 0
    this.message = ''
    this.busy = false
    this.recovery = ''
    this.paying = false
    this.snapshot = this.demo ? demoWash() : this.connected ? new WashSnapshot() : undefined
    if (this.active && this.alive && this.snapshot) this.refresh(true)
  }

  private async refresh(devices: boolean, more: boolean = false): Promise<void> {
    if (!this.current(this.request) || !this.snapshot || this.busy || this.scanning || this.paying || this.washSheetOpen) return
    if (more && !this.snapshot.orderHasMore) return
    const tick = ++this.request
    const page = more ? this.orderPage + 1 : 1
    this.busy = true
    this.message = ''
    try {
      if (this.demo) {
        this.snapshot = demoWash()
        this.orderPage = 1
        this.updateClock()
        return
      }
      if (devices) {
        try {
          const machines = await withCampusAccount('wash', (token: string) => loadWashDevices(washClient, token))
          if (this.current(tick) && this.snapshot) this.snapshot.devices = machines
        } catch (error) {
          if (!this.current(tick)) return
          this.message = serviceError(error as Error)
        }
      }
      if (!this.current(tick) || !this.snapshot) return
      const existing = this.snapshot
      const next = await withCampusAccount('wash', (token: string) => loadWashOrders(washClient, token, existing, page))
      if (!this.current(tick)) return
      this.snapshot = next
      this.orderPage = page
      if (page === 1) this.recovery = ''
      if (devices) {
        this.busy = false
        try {
          const machines = await withCampusAccount('wash', (token: string) =>
            loadWashClocks(washClient, token, next, (): boolean => this.current(tick)))
          if (this.current(tick) && this.snapshot) {
            this.snapshot.devices = machines
            this.updateClock()
          }
        } catch { /* A missing detail must not discard the verified device or order list. */ }
      }
    } catch (error) {
      if (this.current(tick) && this.snapshot) {
        this.snapshot.ordersOutdated = true
        this.message = serviceError(error as Error)
      }
    } finally {
      if (this.current(tick)) this.busy = false
    }
  }

  private consumeScanOutcome(outcome: ScanOutcome): void {
    this.scanning = false
    if (!this.alive || !this.active || this.paying || this.washSheetOpen || (!this.demo && !this.connected)) return
    if (outcome.kind === 'code') {
      this.resolveDevice(outcome.value, false)
    } else if (outcome.kind === 'error') {
      this.message = '未读取到二维码，可以手动输入设备编号'
    }
  }

  private async scan(): Promise<void> {
    if (!this.active || this.busy || this.scanning || this.paying || this.washSheetOpen) return
    const stamp = this.scanStamp()
    const token = this.scanGate.begin(stamp)
    if (token === 0) return
    this.scanning = true
    this.message = ''
    let outcome: ScanOutcome
    try {
      const raw = await scanServiceCode(this.getUIContext().getHostContext())
      outcome = raw !== '' ? new ScanOutcome('code', raw) : new ScanOutcome('error')
    } catch (error) {
      const reason = (error as Error)?.message ?? ''
      if (reason === 'SCAN_IN_PROGRESS') {
        this.scanGate.settle(token, this.scanStamp(), new ScanOutcome('none'))
        this.scanning = this.scanGate.isBusy()
        return
      }
      outcome = reason === 'SCAN_CANCELLED' ? new ScanOutcome('cancelled') : new ScanOutcome('error')
    }
    const delivered = this.scanGate.settle(token, this.scanStamp(), outcome)
    this.scanning = this.scanGate.isBusy()
    if (delivered.kind !== 'none') this.consumeScanOutcome(delivered)
  }

  private async resolveDevice(raw: string, manual: boolean): Promise<void> {
    if (this.busy || this.scanning || this.paying || !this.current(this.request)) return
    const input = raw.length <= 2048 ? washDeviceInputParse(raw, manual) : undefined
    if (!input) { this.message = '无效设备二维码或编号'; return }
    if (input.kind === 'device') {
      this.openDetail(input.deviceId)
      return
    }
    if (this.demo) { this.openDetail(this.snapshot?.devices[0]?.goodsId ?? 0); return }
    const tick = ++this.request
    this.busy = true
    try {
      const found = await withCampusAccount('wash', (token: string) => washClient.goodsScan(token, input.token))
      if (!this.current(tick)) return
      const id = Number(found.id)
      if (!Number.isSafeInteger(id) || id <= 0) { this.message = '无效设备二维码'; return }
      this.busy = false
      this.openDetail(id)
    } catch (error) {
      if (this.current(tick)) this.message = serviceError(error as Error)
    } finally {
      if (this.current(tick)) this.busy = false
    }
  }

  private async openDetail(goodsId: number, reload: boolean = false): Promise<void> {
    if (!this.current(this.request) || this.paying || this.busy || this.scanning || !this.snapshot || goodsId <= 0 ||
      (this.washSheetOpen && !reload) || this.manual) return
    const tick = ++this.request
    this.message = ''
    this.busy = true
    this.detailId = goodsId
    this.choices = []
    this.simple = []
    this.portId = 0
    this.minutes = 0
    this.snapshot.detail = undefined
    this.serviceEditing = true
    this.washSheetOpen = true
    try {
      let detail: WashDetail
      if (this.demo) {
        const device = this.snapshot.devices.find((entry: WashDevice) => entry.goodsId === goodsId)
        if (!device) {
          this.message = '演示设备编号为 101、102 和 103'
          return
        }
        detail = demoDetail(device)
      } else {
        detail = await withCampusAccount('wash', (token: string) =>
          fetchWashDetail(washClient, token, goodsId, (): boolean => this.current(tick)))
      }
      if (!this.current(tick) || !this.snapshot || this.detailId !== goodsId || detail.goodsId !== goodsId) return
      this.snapshot.detail = detail
      const port = initialTimedPort(detail)
      this.portId = port !== undefined ? port.id : 0
      this.minutes = 0
    } catch (error) {
      if (this.current(tick)) this.message = serviceError(error as Error)
    } finally {
      if (this.current(tick)) this.busy = false
    }
  }

  private async openOrder(order: WashOrder): Promise<void> {
    if (this.washSheetOpen || this.manual || this.busy || this.scanning || this.paying || !this.canReadOrder(order)) return
    this.orderId = order.id
    this.serviceEditing = true
    this.washSheetOpen = true
    this.message = ''
    if (this.demo) return
    const tick = ++this.request
    this.busy = true
    try {
      const receipt = await withCampusAccount('wash', (token: string) => washClient.orderDetail(token, order.id))
      if (!this.current(tick) || this.orderId !== order.id || !this.snapshot || !this.canReadOrder(order)) return
      const updated = receiptFor(order, receipt)
      this.snapshot.orders = this.snapshot.orders.map(row => row.id === order.id ? updated : row)
    } catch (error) {
      if (this.current(tick)) this.message = '订单明细暂时不可用，已保留订单列表信息'
    } finally {
      if (this.current(tick)) this.busy = false
    }
  }

  private canReadOrder(order: WashOrder): boolean {
    const book: WashSnapshot | undefined = this.snapshot
    return this.active && book !== undefined && !book.ordersOutdated && order.id.trim() !== '' &&
      book.orders.filter((row: WashOrder): boolean => row.id === order.id).length === 1
  }

  private currentOrder(): WashOrder | undefined {
    const order = this.snapshot?.orders.find((row: WashOrder): boolean => row.id === this.orderId)
    return order !== undefined && this.canReadOrder(order) ? order : undefined
  }

  private currentDetail(): WashDetail | undefined {
    const detail = this.snapshot?.detail
    return detail !== undefined && this.detailId > 0 && detail.goodsId === this.detailId ? detail : undefined
  }

  private closeWashSheet(): void {
    if (this.washSheetOpen) {
      this.request++
      this.busy = false
    }
    this.washSheetOpen = false
    this.orderId = ''
    this.detailId = 0
    this.reviewOpen = false
    this.choices = []
    this.simple = []
    this.portId = 0
    this.minutes = 0
    if (this.manual === undefined) this.serviceEditing = false
  }

  private displayedPrice(raw: string): string {
    const price: string = moneyText(raw)
    return price === '--' ? '未返回' : price + ' 元'
  }

  private choice(group: WashAddonGroup): WashChoice {
    return this.choices.find((row: WashChoice) => row.group === group.name) ?? new WashChoice(group.name, false, 0)
  }

  private alter(group: WashAddonGroup, action: string): void {
    const next = changeChoice(this.choice(group), group.variants.length, action)
    this.choices = this.choices.filter((item: WashChoice) => item.group !== group.name).concat([next])
  }

  private toggle(id: number): void {
    this.simple = this.simple.includes(id) ? this.simple.filter((value: number) => value !== id) :
      this.simple.concat([id])
  }

  private review(detail: WashDetail, mode: WashSku, minutes: number): void {
    if (this.reviewOpen || this.paying || this.busy || !this.washSheetOpen || this.currentDetail() !== detail) return
    let review: WashReview
    try { review = prepareReview(detail, mode, minutes, this.choices, this.simple) }
    catch (error) { this.message = serviceError(error as Error); return }
    const ticket = this.request
    const generation = serviceGeneration('wash')
    this.reviewOpen = true
    this.getUIContext().showAlertDialog({
      title: '核对设备与订单',
      message: review.summary,
      autoCancel: false,
      primaryButton: { value: '返回修改', action: () => { this.reviewOpen = false } },
      secondaryButton: { value: '确认下单并去支付', action: () => {
        if (this.reviewOpen && this.current(ticket) && this.detailId === review.goodsId &&
          generation === serviceGeneration('wash')) this.confirm(review)
        this.reviewOpen = false
      } },
      cancel: () => { this.reviewOpen = false }
    })
  }

  private async confirm(review: WashReview): Promise<void> {
    if (this.paying || this.busy || !this.reviewOpen || !this.washSheetOpen || this.detailId !== review.goodsId) return
    if (this.demo) {
      this.closeWashSheet()
      this.message = '演示模式已选中套餐，不会发起真实支付'
      return
    }
    if (this.recovery !== '') {
      this.closeWashSheet()
      this.orders = true
      this.refresh(false)
      return
    }
    const tick = ++this.request
    const generation = serviceGeneration('wash')
    const current = (): boolean => this.current(tick) && this.detailId === review.goodsId && this.washSheetOpen &&
      serviceGeneration('wash') === generation && !AppStorage.get<boolean>('nishiDemoMode')
    this.paying = true
    this.message = ''
    try {
      const cashier = await loadCashier()
      if (!current() || !this.active) return
      const result = await withCampusAccount('wash', (token: string) =>
        washCheckout.confirm(washClient, token, review, cashier, current))
      if (!current()) return
      if (result.state === 'unavailable') { this.message = result.message; return }
      this.paying = false
      this.closeWashSheet()
      this.orders = result.state === 'history'
      if (this.orders) this.recovery = result.message
      this.getUIContext().getPromptAction().showToast({ message: result.message, duration: 5000 })
      if (this.active) await this.refresh(!this.orders)
      if (this.alive && generation === serviceGeneration('wash')) this.message = result.message
    } catch (error) {
      if (current()) this.message = serviceError(error as Error)
    } finally {
      if (this.request === tick) this.paying = false
    }
  }

  private port(detail: WashDetail): WashSku | undefined {
    return detail.modes.find((sku: WashSku) => sku.id === this.portId && sku.stockState === 1 && sku.scanAvailable)
  }

  @Builder
  private switcher(label: string, orders: boolean) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 7 }) {
        Image(orders ? $r('app.media.nishi_ios_file') : $r('app.media.nishi_ios_wash'))
          .width(18).height(18).colorFilter(this.orders === orders ? $r('app.color.nishi_ios_accent_ink') :
            $r('app.color.nishi_ios_secondary')).accessibilityLevel('no')
        Text(label).fontSize(15).fontWeight(this.orders === orders ? 600 : 400)
          .fontColor(this.orders === orders ? $r('app.color.nishi_ios_accent_ink') : $r('app.color.nishi_ios_secondary'))
          .textAlign(TextAlign.Center)
      }.width('100%').justifyContent(FlexAlign.Center).padding({ left: 6, right: 6, top: 10, bottom: 10 })
    }.layoutWeight(1).constraintSize({ minHeight: 46 }).padding(0).borderRadius(16)
      .backgroundColor(this.orders === orders ? $r('app.color.nishi_ios_accent_soft') : $r('app.color.nishi_ios_card'))
      .accessibilityText(label + (this.orders === orders ? '，已选择' : ''))
      .onClick(() => { this.orders = orders })
  }

  @Builder
  private symbol(size: number) {
    IOSIconBadge({ icon: $r('app.media.nishi_ios_wash'), tint: $r('app.color.nishi_ios_accent_ink'),
      back: $r('app.color.nishi_ios_accent_soft'), badgeSize: size })
  }

  @Builder
  private device(row: WashDevice) {
    Row({ space: 14 }) {
      this.symbol(50)
      Column({ space: 3 }) {
        Text(row.goodsName || '洗衣机 ' + row.goodsId).fontSize(16).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.nishi_ios_ink'))
        Text(row.orgName || '校园洗衣房').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
        if (row.runningUntil > this.now && row.totalSeconds > 0) {
          Progress({ value: Math.max(0, Math.min(row.totalSeconds, (row.runningUntil - this.now) / 1000)),
            total: row.totalSeconds, type: ProgressType.Linear }).width('100%').height(5)
            .color($r('app.color.nishi_ios_accent_ink'))
        }
      }.alignItems(HorizontalAlign.Start).layoutWeight(1)
      Text(reportedWashUsage(row, this.now)).fontSize(14).fontWeight(FontWeight.Medium)
        .fontColor(row.runningUntil > this.now || row.workStatus === 10 ? $r('app.color.nishi_ios_accent_ink') :
          $r('app.color.nishi_ios_secondary'))
      if (row.goodsId > 0) {
        Image($r('app.media.nishi_ios_arrow')).width(14).height(14).accessibilityLevel('no')
      }
    }.width('100%').constraintSize({ minHeight: 76 }).padding(16).borderRadius(20)
    .backgroundColor($r('app.color.nishi_ios_card')).accessibilityGroup(true)
    .enabled(!this.busy && !this.scanning && !this.paying && row.goodsId > 0).onClick(() => this.openDetail(row.goodsId))
  }

  @Builder
  private home() {
    Column({ space: 16 }) {
      Row({ space: 14 }) {
        this.symbol(64)
        Column({ space: 6 }) {
          Text('自助洗衣').fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
          Text(this.snapshot?.devices[0]?.orgName || '扫码或选择常用洗衣机')
            .fontSize(19).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
        }.alignItems(HorizontalAlign.Start).layoutWeight(1)
      }.width('100%').alignItems(VerticalAlign.Top)
      Button({ type: ButtonType.Normal }) {
        Row({ space: 8 }) {
          Image($r('app.media.nishi_ios_qr')).width(19).height(19)
            .colorFilter(Color.White).accessibilityLevel('no')
          Text('扫码使用洗衣机').fontSize(16).fontWeight(600).fontColor(Color.White)
        }.width('100%').padding({ top: 8, bottom: 8 }).justifyContent(FlexAlign.Center)
      }.width('100%').constraintSize({ minHeight: 49 }).borderRadius(12).padding(0)
        .backgroundColor($r('app.color.nishi_ios_accent')).enabled(!this.busy && !this.scanning && !this.paying)
        .onClick(() => { this.scan() })
      Button('手动输入设备编号或二维码', { type: ButtonType.Normal }).width('100%').constraintSize({ minHeight: 44 })
        .fontSize(13).fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
        .enabled(!this.busy && !this.scanning && !this.paying).onClick(() => this.openManual())
      if (this.demo) Text('演示设备编号 101、102、103').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
    }.width('100%').padding(20).borderRadius(24).alignItems(HorizontalAlign.Start)
    .backgroundColor($r('app.color.nishi_ios_card'))
    Row() {
      Text('最近使用').fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
      Button('刷新').height(48).fontSize(13).fontColor($r('app.color.nishi_ios_accent_ink'))
        .backgroundColor(Color.Transparent).enabled(!this.busy && !this.scanning).onClick(() => { this.refresh(true) })
    }.width('100%')
    if ((this.snapshot?.devices.length ?? 0) === 0) {
      Column({ space: 6 }) {
        Text('还没有最近使用的洗衣机').fontSize(17).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
        Text('扫码或手动输入设备编号后，可在这里查看最近使用的洗衣机。')
          .fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
      }.width('100%').padding(18).borderRadius(20).alignItems(HorizontalAlign.Start)
      .backgroundColor($r('app.color.nishi_ios_card'))
    } else {
      ForEach(this.snapshot?.devices ?? [], (row: WashDevice) => {
        this.device(row)
      }, (row: WashDevice) => row.goodsId.toString() + ':' + row.goodsName + ':' + row.orgName + ':' +
        row.workStatus.toString() + ':' + row.runningUntil.toString())
    }
  }

  @Builder
  private history() {
    Row() {
      Text('历史订单').fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
      Button('刷新订单').height(48).fontSize(13).fontColor($r('app.color.nishi_ios_accent_ink'))
        .backgroundColor(Color.Transparent).enabled(!this.busy && !this.scanning).onClick(() => { this.refresh(false) })
    }.width('100%')
    if (this.snapshot?.ordersOutdated === true) {
      Text('暂时无法核对最新订单。请刷新订单，勿重复下单。').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
    }
    if ((this.snapshot?.orders.length ?? 0) === 0) {
      Column({ space: 6 }) {
        Text('暂未查到洗衣订单').fontSize(17).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
        Text('订单可能延迟显示。刚提交过订单时，请先刷新核对，勿重复下单。')
          .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
      }.width('100%').padding(18).borderRadius(20).alignItems(HorizontalAlign.Start)
      .backgroundColor($r('app.color.nishi_ios_card'))
    } else {
      ForEach(this.snapshot?.orders ?? [], (item: WashOrder) => {
        Column({ space: 8 }) {
          Row() {
            Text(item.created).fontSize(12).fontColor($r('app.color.nishi_ios_secondary')).layoutWeight(1)
            Text(orderState(item.state)).fontSize(12).fontWeight(FontWeight.Medium)
              .fontColor(item.state === 0 ? $r('app.color.nishi_ios_orange') : $r('app.color.nishi_ios_accent_ink'))
          }.width('100%')
          Text(item.machine || '自助洗衣').fontSize(17).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
          Row() {
            Text(item.mode || '自助洗衣').fontSize(13).fontColor($r('app.color.nishi_ios_secondary')).layoutWeight(1)
            Text(moneyText(item.payPrice) !== '--' ? '实付 ' + this.displayedPrice(item.payPrice) :
              (moneyText(item.markPrice) !== '--' ? '标价 ' + this.displayedPrice(item.markPrice) : '金额未返回'))
              .fontSize(14).fontColor($r('app.color.nishi_ios_ink'))
            if (this.canReadOrder(item)) Image($r('app.media.nishi_ios_arrow')).width(14).height(14).accessibilityLevel('no')
          }.width('100%')
        }.width('100%').padding(16).borderRadius(18).alignItems(HorizontalAlign.Start)
        .backgroundColor($r('app.color.nishi_ios_card')).focusable(this.canReadOrder(item))
        .accessibilityGroup(true).onClick(() => this.openOrder(item))
      }, (item: WashOrder) => item.id + ':' + item.state.toString() + ':' + item.payPrice + ':' + item.markPrice + ':' +
        item.lines.length.toString())
      if (this.snapshot?.orderHasMore === true) {
        Button('加载更多').width('100%').height(48).enabled(!this.busy && !this.scanning).onClick(() => { this.refresh(false, true) })
      }
    }
  }
  private nextAddonIndex(group: WashAddonGroup, direction: string): number {
    if (group.variants.length === 0) return -1
    const choice: WashChoice = this.choice(group)
    if (!choice.checked) return direction === 'plus' ? 0 : -1
    const current: number = addonCopies(group.variants[this.shownAddonIndex(group)])
    if (direction === 'plus') return group.variants.findIndex((item: WashAddon): boolean => addonCopies(item) > current)
    for (let i: number = group.variants.length - 1; i >= 0; i--) {
      if (addonCopies(group.variants[i]) < current) return i
    }
    return -1
  }

  private stepOfficial(group: WashAddonGroup, direction: string): void {
    const choice: WashChoice = this.choice(group)
    if (group.variants.length === 0) return
    const next: number = this.nextAddonIndex(group, direction)
    if (next < 0 && (direction === 'plus' || !choice.checked)) return
    if (choice.checked && next >= 0 && next - choice.index === (direction === 'plus' ? 1 : -1)) {
      this.alter(group, direction)
      return
    }
    this.choices = this.choices.filter((row: WashChoice) => row.group !== group.name)
      .concat([new WashChoice(group.name, next >= 0, Math.max(next, 0))])
  }

  private shownAddonIndex(group: WashAddonGroup): number {
    return Math.min(group.variants.length - 1, Math.max(0, this.choice(group).index))
  }

  @Builder
  private quantity(group: WashAddonGroup) {
    Row() {
      Button('−', { type: ButtonType.Circle }).width(44).height(44).fontSize(18).fontWeight(600).padding(0)
        .fontColor(!this.busy && !this.paying && this.choice(group).checked ? $r('app.color.nishi_ios_ink') :
          $r('app.color.nishi_ios_secondary'))
        .backgroundColor(Color.Transparent).accessibilityText('减少' + group.name + '份数')
        .enabled(!this.busy && !this.paying && this.choice(group).checked)
        .onClick(() => { if (!this.busy && !this.paying) this.stepOfficial(group, 'minus') })
      Text((this.choice(group).checked ? addonCopies(group.variants[this.shownAddonIndex(group)]) : 0).toString())
        .constraintSize({ minWidth: 24 }).fontSize(16).fontWeight(600).textAlign(TextAlign.Center)
        .fontColor($r('app.color.nishi_ios_ink'))
      Button('＋', { type: ButtonType.Circle }).width(44).height(44).fontSize(18).fontWeight(600).padding(0)
        .fontColor(!this.busy && !this.paying && this.nextAddonIndex(group, 'plus') >= 0 ? $r('app.color.nishi_ios_ink') :
          $r('app.color.nishi_ios_secondary'))
        .backgroundColor(Color.Transparent).accessibilityText('增加' + group.name + '份数')
        .enabled(!this.busy && !this.paying && this.nextAddonIndex(group, 'plus') >= 0)
        .onClick(() => { if (!this.busy && !this.paying) this.stepOfficial(group, 'plus') })
    }.borderRadius(22).backgroundColor($r('app.color.nishi_ios_surface'))
  }

  @Builder
  private addonLabels(group: WashAddonGroup) {
    Column({ space: 4 }) {
      Text(group.name).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
      Text(this.choice(group).checked ? addonCopies(group.variants[this.shownAddonIndex(group)]) + '份' : '不加购')
        .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
    }.layoutWeight(1).alignItems(HorizontalAlign.Start)
    Text(this.displayedPrice(group.variants[this.shownAddonIndex(group)].price)).fontSize(15).fontWeight(700)
      .fontColor($r('app.color.nishi_ios_ink'))
  }

  @Builder
  private officialAddon(group: WashAddonGroup) {
    Column({ space: 8 }) {
      if (this.textScale >= 1.4) {
        Row({ space: 10 }) { this.addonLabels(group) }.width('100%')
        this.quantity(group)
      } else {
        Row({ space: 10 }) {
          this.addonLabels(group)
          this.quantity(group)
        }.width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start).padding(14).borderRadius(16)
      .backgroundColor(this.choice(group).checked ? $r('app.color.nishi_ios_accent_soft') : $r('app.color.nishi_ios_card'))
      .border({ width: this.choice(group).checked ? 1 : 0.5,
        color: this.choice(group).checked ? $r('app.color.nishi_ios_accent_ink') : $r('app.color.nishi_ios_line') })
  }

  @Builder
  private fallbackAddon(sku: WashSku) {
    Row({ space: 10 }) {
      Column({ space: 4 }) {
        Text(sku.name || '洗涤用品').fontSize(16).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        Text(this.simple.includes(sku.id) ? '已选' : '不加购').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Text(this.displayedPrice(sku.price)).fontSize(15).fontWeight(700).fontColor($r('app.color.nishi_ios_ink'))
      Row() {
        Button('−', { type: ButtonType.Circle }).width(44).height(44).fontSize(18).fontWeight(600).padding(0)
          .fontColor(!this.busy && !this.paying && this.simple.includes(sku.id) ? $r('app.color.nishi_ios_ink') :
            $r('app.color.nishi_ios_secondary'))
          .backgroundColor(Color.Transparent).accessibilityText('取消' + sku.name)
          .enabled(!this.busy && !this.paying && this.simple.includes(sku.id))
          .onClick(() => { if (!this.busy && !this.paying && this.simple.includes(sku.id)) this.toggle(sku.id) })
        Text(this.simple.includes(sku.id) ? '1' : '0')
          .constraintSize({ minWidth: 24 }).fontSize(16).fontWeight(600).textAlign(TextAlign.Center)
          .fontColor($r('app.color.nishi_ios_ink'))
        Button('＋', { type: ButtonType.Circle }).width(44).height(44).fontSize(18).fontWeight(600).padding(0)
          .fontColor(!this.busy && !this.paying && !this.simple.includes(sku.id) ? $r('app.color.nishi_ios_ink') :
            $r('app.color.nishi_ios_secondary'))
          .backgroundColor(Color.Transparent).accessibilityText('添加' + sku.name)
          .enabled(!this.busy && !this.paying && !this.simple.includes(sku.id))
          .onClick(() => { if (!this.busy && !this.paying && !this.simple.includes(sku.id)) this.toggle(sku.id) })
      }.borderRadius(22).backgroundColor($r('app.color.nishi_ios_surface'))
    }.width('100%').padding(14).borderRadius(16).backgroundColor(this.simple.includes(sku.id) ?
      $r('app.color.nishi_ios_accent_soft') : $r('app.color.nishi_ios_card'))
      .border({ width: this.simple.includes(sku.id) ? 1 : 0.5,
        color: this.simple.includes(sku.id) ? $r('app.color.nishi_ios_accent_ink') : $r('app.color.nishi_ios_line') })
  }

  @Builder
  private skuCard(sku: WashSku) {
    Row({ space: 12 }) {
      Column({ space: 4 }) {
        Text(sku.name || '洗衣模式').fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        if (sku.feature !== '' || sku.unit !== '') {
          Text([sku.feature, sku.unit].filter((value: string): boolean => value !== '').join(' · '))
            .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
        }
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Text(this.displayedPrice(sku.price)).fontSize(20).fontWeight(700).fontColor($r('app.color.nishi_ios_accent_ink'))
    }.width('100%').constraintSize({ minHeight: 60 }).padding(16).borderRadius(18)
      .backgroundColor($r('app.color.nishi_ios_card')).accessibilityGroup(true).focusable(true)
      .enabled(!this.busy && !this.paying && sku.stockState === 1 && sku.scanAvailable)
      .onClick(() => {
        const detail = this.currentDetail()
        if (detail !== undefined) this.review(detail, sku, 0)
      })
  }

  private availablePorts(detail: WashDetail): number {
    return detail.modes.filter((sku: WashSku) => sku.tiers.length > 0 && sku.stockState === 1 && sku.scanAvailable).length
  }

  private tierPrice(detail: WashDetail): string {
    const port = this.port(detail)
    if (port === undefined) {
      return ''
    }
    return timeTiers(port).find((tier: WashTimeTier) => tier.time === this.minutes)?.price ?? ''
  }

  @Builder
  private timed() {
    if (this.currentDetail() !== undefined) {
      if (!this.currentDetail()!.modes.some((sku: WashSku) => sku.tiers.length > 0)) {
        Text('这台' + washCategory(this.currentDetail()!.category) + '没有返回可用时长。页面上的单价不能直接付款，否则设备不会启动。')
          .fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
      } else {
        Row() {
          Text('选择出风口').fontSize(18).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
          Text(this.availablePorts(this.currentDetail()!) > 0 ? this.availablePorts(this.currentDetail()!).toString() + '/' +
            this.currentDetail()!.modes.filter((sku: WashSku) => sku.tiers.length > 0).length.toString() + ' 空闲' : '全部使用中')
            .fontSize(13).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_accent_ink'))
        }.width('100%')
        Row({ space: 10 }) {
          ForEach(this.currentDetail()!.modes.filter((sku: WashSku) => sku.tiers.length > 0), (mode: WashSku) => {
            Button({ type: ButtonType.Normal }) {
              Column({ space: 2 }) {
                Text(mode.name || '出风口').fontSize(15).fontWeight(FontWeight.Medium)
                  .fontColor($r('app.color.nishi_ios_ink'))
                Text(mode.stockState === 1 && mode.scanAvailable ? '空闲' : '使用中')
                  .fontSize(11).fontColor($r('app.color.nishi_ios_secondary'))
              }.width('100%').padding({ top: 14, bottom: 14 })
            }.layoutWeight(1).constraintSize({ minHeight: 60 }).borderRadius(16)
            .enabled(!this.busy && !this.paying && mode.stockState === 1 && mode.scanAvailable)
            .border({ width: this.portId === mode.id ? 1.5 : 0.5,
              color: this.portId === mode.id ? $r('app.color.nishi_ios_accent_ink') : $r('app.color.nishi_ios_line') })
            .backgroundColor(this.portId === mode.id ? $r('app.color.nishi_ios_accent_soft') : $r('app.color.nishi_ios_card'))
            .accessibilityText((mode.name || '出风口') + '，' + (mode.stockState === 1 && mode.scanAvailable ? '空闲' : '使用中') +
              (this.portId === mode.id ? '，已选中' : ''))
            .onClick(() => {
              if (this.busy || this.paying || mode.stockState !== 1 || !mode.scanAvailable) return
              this.portId = mode.id
              this.minutes = preserveTimedMinutes(mode, this.minutes)
            })
          }, (mode: WashSku) => mode.id.toString() + ':' + mode.name + ':' + mode.stockState.toString() + ':' +
            (mode.scanAvailable ? '1' : '0') + ':' + (this.portId === mode.id ? '1' : '0'))
        }.width('100%')
        Text('选择' + washCategory(this.currentDetail()!.category) + '时间').fontSize(18).fontWeight(FontWeight.Bold)
          .fontColor($r('app.color.nishi_ios_ink'))
        if (this.availablePorts(this.currentDetail()!) === 0) {
          Text('这台' + washCategory(this.currentDetail()!.category) + '的出风口目前都在使用中，请稍后点右上角刷新查看')
            .fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
        } else if (this.port(this.currentDetail()!) === undefined) {
          Text('请选择一个空闲的出风口').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
        } else if (timeTiers(this.port(this.currentDetail()!)!).length === 0) {
          Text('这个出风口暂时没有可买的时长').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
        } else {
          ForEach(timeTiers(this.port(this.currentDetail()!)!), (tier: WashTimeTier) => {
            Button({ type: ButtonType.Normal }) {
              Row({ space: 10 }) {
                Text(tier.time.toString() + ' 分钟').fontSize(16).fontWeight(FontWeight.Medium)
                  .fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
                Text(this.displayedPrice(tier.price)).fontSize(16).fontWeight(FontWeight.Medium)
                  .fontColor($r('app.color.nishi_ios_accent_ink'))
              }.width('100%')
            }.width('100%').constraintSize({ minHeight: 48 }).padding(12).borderRadius(14)
            .enabled(!this.busy && !this.paying)
            .border({ width: this.minutes === tier.time ? 1.5 : 0.5,
              color: this.minutes === tier.time ? $r('app.color.nishi_ios_accent_ink') : $r('app.color.nishi_ios_line') })
            .backgroundColor(this.minutes === tier.time ? $r('app.color.nishi_ios_accent_soft') : $r('app.color.nishi_ios_card'))
            .accessibilityText(tier.time + ' 分钟，' + this.displayedPrice(tier.price) +
              (this.minutes === tier.time ? '，已选中' : ''))
            .onClick(() => { if (!this.busy && !this.paying) this.minutes = tier.time })
          }, (tier: WashTimeTier) => washTierKey(this.portId, tier, this.minutes === tier.time))
        }
        Button(this.availablePorts(this.currentDetail()!) === 0 ? '暂无可用出风口' :
          (this.tierPrice(this.currentDetail()!) === '' ? '请选择时长' :
            '核对订单 · ¥' + moneyText(this.tierPrice(this.currentDetail()!))), { type: ButtonType.Normal })
          .width('100%').height(52).borderRadius(16).fontColor($r('app.color.nishi_service_on_action'))
          .backgroundColor($r('app.color.nishi_ios_accent_ink'))
          .enabled(this.tierPrice(this.currentDetail()!) !== '' && !this.paying && !this.busy)
          .onClick(() => {
            const detail = this.currentDetail()
            if (detail === undefined) return
            const port = this.port(detail)
            if (port !== undefined && this.tierPrice(detail) !== '') {
              this.review(detail, port, this.minutes)
            }
          })
        Text('请核对设备、出风口与时长，支付后设备会自动启动。').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
      }
    }
  }

  @Builder
  private modes() {
    if (this.currentDetail() !== undefined) {
      if (groupSupplies(this.currentDetail()!.attached).length > 0) {
        Text('洗护用品').fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
        ForEach(groupSupplies(this.currentDetail()!.attached), (group: WashAddonGroup) => {
          this.officialAddon(group)
        }, (group: WashAddonGroup) => group.name + ':' + group.variants.map((v: WashAddon) =>
          v.skuId + '@' + addonCopies(v).toString() + '@' + v.price).join(','))
      } else if (this.currentDetail()!.modes.some((sku: WashSku) => supplySku(sku))) {
        Text('洗护用品').fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
        ForEach(this.currentDetail()!.modes.filter((sku: WashSku) => supplySku(sku)), (sku: WashSku) => {
          this.fallbackAddon(sku)
        }, (sku: WashSku) => sku.id.toString() + ':' + sku.name + ':' + sku.price)
      } else {
        Text('当前洗衣房接口未返回消毒液 / 洗衣液加购项').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
      }
      if (washAddonSummary(groupSupplies(this.currentDetail()!.attached), this.choices, this.currentDetail()!.modes, this.simple) !== '') {
        Text(washAddonSummary(groupSupplies(this.currentDetail()!.attached), this.choices, this.currentDetail()!.modes, this.simple))
          .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
      }
      Text('选择洗衣模式').fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
      if (this.currentDetail()!.modes.every((sku: WashSku) => supplySku(sku))) {
        Text('该设备暂未配置可用的洗衣模式').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
      } else {
        ForEach(this.currentDetail()!.modes.filter((sku: WashSku) => !supplySku(sku)), (sku: WashSku) => {
          this.skuCard(sku)
        }, (sku: WashSku) => sku.id.toString() + ':' + sku.name + ':' + sku.price + ':' + sku.stockState.toString() + ':' +
          (sku.scanAvailable ? '1' : '0'))
      }
      Text('选择套餐后核对订单，实付以支付宝为准。').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
    }
  }

  @Builder
  private sheetTitle() {
    Stack({ alignContent: Alignment.Center }) {
      Text(this.orderId !== '' ? '订单详情' :
        (this.currentDetail() !== undefined ? washCategory(this.currentDetail()!.category) + '详情' : '设备详情'))
        .fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        .constraintSize({ maxWidth: '66%' }).textAlign(TextAlign.Center).padding({ top: 7, bottom: 7 })
      Row() {
        if (this.orderId === '') {
          Button('关闭', { type: ButtonType.Normal }).constraintSize({ minWidth: 54, minHeight: 44 })
            .fontSize(15).fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
            .enabled(!this.reviewOpen && !this.paying).onClick(() => this.closeWashSheet())
        }
        Blank().layoutWeight(1)
        if (this.orderId !== '') {
          Button('完成', { type: ButtonType.Normal }).constraintSize({ minWidth: 54, minHeight: 44 })
            .fontSize(15).fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
            .onClick(() => this.closeWashSheet())
        } else {
          Button('刷新', { type: ButtonType.Normal }).constraintSize({ minWidth: 54, minHeight: 44 })
            .fontSize(15).fontColor($r('app.color.nishi_ios_secondary')).backgroundColor(Color.Transparent)
            .accessibilityText('刷新设备状态').enabled(!this.paying && !this.busy && !this.reviewOpen)
            .onClick(() => { this.openDetail(this.detailId, true) })
        }
      }.width('100%').padding({ left: 7, right: 7 })
    }.width('100%').constraintSize({ minHeight: 44 })
  }

  @Builder
  private detail() {
    if (this.currentDetail() !== undefined) {
      Column({ space: 8 }) {
        Text(this.currentDetail()!.name || washCategory(this.currentDetail()!.category) + ' ' + this.currentDetail()!.goodsId)
          .fontSize(22).fontWeight(700).fontColor($r('app.color.nishi_ios_ink'))
        if (this.currentDetail()!.orgName !== '') {
          Text(this.currentDetail()!.orgName).fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
        }
      }.width('100%').alignItems(HorizontalAlign.Start).padding(18).borderRadius(20)
        .backgroundColor($r('app.color.nishi_ios_card'))
      if (isTimed(this.currentDetail()!)) this.timed()
      else this.modes()
    }
  }

  @Builder
  private receiptRow(label: string, value: string) {
    Row({ space: 12 }) {
      Text(label).fontSize(16).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
      Text(value.trim() === '' ? '未返回' : value).fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
        .textAlign(TextAlign.End).constraintSize({ maxWidth: '66%' })
    }.width('100%').constraintSize({ minHeight: 44 }).padding({ left: 16, right: 16, top: 6, bottom: 6 })
      .accessibilityGroup(true)
  }

  @Builder
  private receiptLine() {
    Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 16 })
  }

  @Builder
  private receipt(order: WashOrder) {
    Text('订单').fontSize(13).fontColor($r('app.color.nishi_ios_secondary')).padding({ left: 14 })
    Column() {
      this.receiptRow('设备', order.machine)
      this.receiptLine()
      this.receiptRow('套餐', order.mode)
      this.receiptLine()
      this.receiptRow('下单', order.created)
      this.receiptLine()
      this.receiptRow('实付', this.displayedPrice(order.payPrice))
      if (moneyText(order.markPrice) !== '--' && moneyText(order.payPrice) === '--') {
        this.receiptLine()
        this.receiptRow('标价', this.displayedPrice(order.markPrice))
      }
      this.receiptLine()
      if (order.finish !== '') this.receiptRow('完成', order.finish)
      if (order.minutes > 0) this.receiptRow('时长', order.minutes + ' 分钟')
      this.receiptRow('状态', orderState(order.state))
    }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    if (order.lines.length > 0) {
      Text('明细').fontSize(17).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
      Column() {
        ForEach(order.lines, (line: ReceiptLine) => {
          this.receiptRow(line.name, this.displayedPrice(line.amount))
        }, (line: ReceiptLine, index: number) => index + ':' + line.name + ':' + line.amount)
      }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    }
  }

  @Builder
  private washSheet() {
    Column() {
      this.sheetTitle()
      Scroll() {
        Column({ space: 16 }) {
          if (this.message) Text(this.message).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
          if (this.paying) Text('正在核对订单，请勿重复下单').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
          if (this.busy) {
            LoadingProgress().width(32).height(32).color($r('app.color.nishi_ios_accent'))
          } else if (this.orderId !== '' && this.currentOrder() !== undefined) this.receipt(this.currentOrder()!)
          else if (this.detailId > 0 && this.currentDetail() !== undefined) this.detail()
          else {
            Text(this.orderId !== '' ? '当前无法核对这笔订单的最新状态' : '没有读到这台设备')
              .width('100%').fontSize(16).fontColor($r('app.color.nishi_ios_secondary')).padding(18)
              .borderRadius(18).backgroundColor($r('app.color.nishi_ios_card'))
          }
        }.width('100%').constraintSize({ maxWidth: 640 }).alignItems(HorizontalAlign.Start)
          .padding({ left: 16, right: 16, top: 8, bottom: 24 })
      }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').layoutWeight(1).align(Alignment.Top)
    }.width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
  }

  build() {
    Column({ space: 16 }) {
      if (!this.demo && !this.connected) {
        ServiceLoginCard({ kind: 'wash' })
      } else {
        Row({ space: 8 }) {
          this.switcher('附近设备', false)
          this.switcher('历史订单', true)
        }.width('100%')
        if (this.recovery) Text(this.recovery).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
        if (this.message && !this.washSheetOpen && this.message !== this.recovery) {
          Text(this.message).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
        }
        if (this.busy && !this.washSheetOpen) LoadingProgress().width(28).height(28)
        if (this.orders) this.history()
        else this.home()
        if (!this.demo) ServiceLoginCard({ kind: 'wash', showHeading: false })
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
      .bindSheet(this.washSheetOpen, this.washSheet(), {
        height: SheetSize.LARGE, backgroundColor: $r('app.color.nishi_ios_canvas'), dragBar: true, showClose: false,
        shouldDismiss: (action: SheetDismiss) => { if (!this.reviewOpen && !this.paying) action.dismiss() },
        onDisappear: () => this.closeWashSheet()
      })
  }
}
