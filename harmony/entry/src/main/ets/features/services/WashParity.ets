import {
  WashAddon, WashAddonGroup, WashChoice, WashDetail, WashDevice, WashOrder, WashSku, WashSnapshot, WashTimeTier,
  addonCopies, changeChoice, groupSupplies, isTimed, moneyText, orderState, reportedWashUsage, reviewWash,
  supplySku, timeTiers, washCategory
} from './ServiceParityModel'
import { ServiceLoginCard } from './ServiceLoginCard'
import { DeviceInputDialog } from './DeviceInputDialog'
import { IOSIconBadge } from '../../ui/ios/IOSVisuals'

@Component
export struct WashParity {
  snapshot: WashSnapshot | undefined = undefined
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
    this.updateClock()
  }

  aboutToDisappear(): void {
    this.clearClock()
    if (this.manual !== undefined) {
      this.closeManual()
    }
    this.closeWashSheet()
  }

  private visibilityChanged(): void {
    if (this.active) {
      this.updateClock()
    } else {
      this.clearClock()
      if (this.manual !== undefined) this.closeManual()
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
    if (this.manual !== undefined || this.snapshot === undefined) {
      return
    }
    this.serviceEditing = true
    this.manual = new CustomDialogController({
      builder: DeviceInputDialog({ kind: 'wash', onClose: (): void => this.closeManual() }),
      alignment: DialogAlignment.Bottom, customStyle: true, autoCancel: true,
      cancel: (): void => {
        this.manual = undefined
        this.serviceEditing = false
      }
    })
    this.manual.open()
  }

  private formReturn(): void {
    if (!this.active || this.reviewOpen || (!this.washSheetOpen && this.manual === undefined)) return
    if (this.manual !== undefined) this.closeManual()
    else this.closeWashSheet()
    const revision = AppStorage.get<number>('nishiContinueTab') ?? 0
    AppStorage.setOrCreate<number>('nishiContinueTab', revision + 1)
  }

  private openDetail(goodsId: number): void {
    if (this.washSheetOpen || this.manual !== undefined || this.snapshot?.detail?.goodsId !== goodsId) return
    this.detailId = goodsId
    this.choices = []
    this.simple = []
    this.portId = 0
    this.minutes = 0
    this.serviceEditing = true
    this.washSheetOpen = true
  }

  private openOrder(order: WashOrder): void {
    if (this.washSheetOpen || this.manual !== undefined || !this.canReadOrder(order)) return
    this.orderId = order.id
    this.serviceEditing = true
    this.washSheetOpen = true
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
    if (this.reviewOpen || !this.washSheetOpen || this.currentDetail() !== detail) {
      return
    }
    const summary = reviewWash(detail, mode, minutes, this.choices, this.simple)
    if (summary === '') {
      this.getUIContext().getPromptAction().showToast({ message: '套餐价格不完整，暂无法核对' })
      return
    }
    this.reviewOpen = true
    this.getUIContext().showAlertDialog({
      title: '核对设备与订单',
      message: summary + '\n\n当前版本未开放下单和支付宝支付。',
      autoCancel: false,
      primaryButton: { value: '返回修改', action: () => { this.reviewOpen = false } },
      secondaryButton: { value: '确认下单并去支付', enabled: false, action: () => {} },
      cancel: () => { this.reviewOpen = false }
    })
  }

  private port(detail: WashDetail): WashSku | undefined {
    return detail.modes.find((sku: WashSku) => sku.id === this.portId && sku.stockState === 1 && sku.scanAvailable)
  }

  @Builder
  private note(label: string) {
    Text(label).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
  }

  @Builder
  private title(label: string, size: number) {
    Text(label).fontSize(size).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
  }

  @Builder
  private switcher(label: string, orders: boolean) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 7 }) {
        Image(orders ? $r('app.media.nishi_ios_file') : $r('app.media.nishi_ios_wash'))
          .width(18).height(18).fillColor(this.orders === orders ? $r('app.color.nishi_ios_accent_ink') :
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
        this.note(row.orgName || '校园洗衣房')
        if (row.runningUntil > this.now && row.totalSeconds > 0) {
          Progress({ value: Math.max(0, Math.min(row.totalSeconds, (row.runningUntil - this.now) / 1000)),
            total: row.totalSeconds, type: ProgressType.Linear }).width('100%').height(5)
            .color($r('app.color.nishi_ios_accent_ink'))
        }
      }.alignItems(HorizontalAlign.Start).layoutWeight(1)
      Text(reportedWashUsage(row, this.now)).fontSize(14).fontWeight(FontWeight.Medium)
        .fontColor(row.runningUntil > this.now || row.workStatus === 10 ? $r('app.color.nishi_ios_accent_ink') :
          $r('app.color.nishi_ios_secondary'))
      if (this.snapshot?.detail?.goodsId === row.goodsId) {
        Image($r('app.media.nishi_ios_arrow')).width(14).height(14).accessibilityLevel('no')
      }
    }.width('100%').constraintSize({ minHeight: 76 }).padding(16).borderRadius(20)
    .backgroundColor($r('app.color.nishi_ios_card')).accessibilityGroup(true)
    .enabled(this.snapshot?.detail?.goodsId === row.goodsId).onClick(() => this.openDetail(row.goodsId))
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
            .fillColor($r('app.color.nishi_ios_secondary')).accessibilityLevel('no')
          Text('扫码使用洗衣机').fontSize(16).fontWeight(600).fontColor($r('app.color.nishi_ios_secondary'))
        }.width('100%').padding({ top: 8, bottom: 8 }).justifyContent(FlexAlign.Center)
      }.width('100%').constraintSize({ minHeight: 49 }).borderRadius(12).padding(0)
        .backgroundColor($r('app.color.nishi_ios_surface')).accessibilityDescription('当前不可扫码').enabled(false)
      Button('手动输入设备编号或二维码', { type: ButtonType.Normal }).width('100%').constraintSize({ minHeight: 44 })
        .fontSize(13).fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
        .onClick(() => this.openManual())
      Text('当前版本未接通设备识别、下单和支付。').fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
    }.width('100%').padding(20).borderRadius(24).alignItems(HorizontalAlign.Start)
    .backgroundColor($r('app.color.nishi_ios_card'))
    Row() {
      Text('最近使用').fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
      Button('刷新').height(48).fontSize(13).fontColor($r('app.color.nishi_ios_accent_ink'))
        .backgroundColor(Color.Transparent).enabled(false)
    }.width('100%')
    if ((this.snapshot?.devices.length ?? 0) === 0) {
      Column({ space: 6 }) {
        this.title('还没有最近使用的洗衣机', 17)
        Text('连接设备识别后，此处会显示最近使用的洗衣机。')
          .fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
      }.width('100%').padding(18).borderRadius(20).alignItems(HorizontalAlign.Start)
      .backgroundColor($r('app.color.nishi_ios_card'))
    } else {
      ForEach(this.snapshot?.devices ?? [], (row: WashDevice) => {
        this.device(row)
      }, (row: WashDevice) => row.goodsId.toString() + ':' + row.workStatus.toString() + ':' + row.runningUntil.toString())
    }
  }

  @Builder
  private history() {
    Row() {
      Text('历史订单').fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
      Button('刷新订单').height(48).fontSize(13).fontColor($r('app.color.nishi_ios_accent_ink'))
        .backgroundColor(Color.Transparent).enabled(false)
    }.width('100%')
    if (this.snapshot?.ordersOutdated === true) {
      this.note('暂时无法核对最新订单。请刷新订单，勿重复下单。')
    }
    if ((this.snapshot?.orders.length ?? 0) === 0) {
      Column({ space: 6 }) {
        this.title('暂未查到洗衣订单', 17)
        this.note('订单可能延迟显示。刚提交过订单时，请先刷新核对，勿重复下单。')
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
          this.title(item.machine || '自助洗衣', 17)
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
      }, (item: WashOrder) => item.id + ':' + item.state.toString() + ':' + item.payPrice)
      if (this.snapshot?.orderHasMore === true) {
        Button('加载更多').width('100%').height(48).enabled(false)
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
  private stepButton(label: string, hint: string, available: boolean, action: () => void) {
    Button(label, { type: ButtonType.Circle }).width(44).height(44).fontSize(18).fontWeight(600).padding(0)
      .fontColor(available ? $r('app.color.nishi_ios_ink') : $r('app.color.nishi_ios_secondary'))
      .backgroundColor(Color.Transparent).accessibilityText(hint).enabled(available).onClick(() => action())
  }

  @Builder
  private quantity(group: WashAddonGroup) {
    Row() {
      this.stepButton('−', '减少' + group.name + '份数', this.choice(group).checked, () => this.stepOfficial(group, 'minus'))
      Text((this.choice(group).checked ? addonCopies(group.variants[this.shownAddonIndex(group)]) : 0).toString())
        .constraintSize({ minWidth: 24 }).fontSize(16).fontWeight(600).textAlign(TextAlign.Center)
        .fontColor($r('app.color.nishi_ios_ink'))
      this.stepButton('＋', '增加' + group.name + '份数',
        this.nextAddonIndex(group, 'plus') >= 0, () => this.stepOfficial(group, 'plus'))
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
        this.note(this.simple.includes(sku.id) ? '已选' : '不加购')
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Text(this.displayedPrice(sku.price)).fontSize(15).fontWeight(700).fontColor($r('app.color.nishi_ios_ink'))
      Row() {
        this.stepButton('−', '取消' + sku.name, this.simple.includes(sku.id), () => this.toggle(sku.id))
        this.stepButton('＋', '添加' + sku.name, !this.simple.includes(sku.id), () => this.toggle(sku.id))
      }.borderRadius(22).backgroundColor($r('app.color.nishi_ios_surface'))
    }.width('100%').padding(14).borderRadius(16).backgroundColor(this.simple.includes(sku.id) ?
      $r('app.color.nishi_ios_accent_soft') : $r('app.color.nishi_ios_card'))
  }

  @Builder
  private skuCard(detail: WashDetail, sku: WashSku) {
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
      .onClick(() => this.review(detail, sku, 0))
  }

  @Builder
  private tierList(detail: WashDetail, port: WashSku) {
    ForEach(timeTiers(port), (tier: WashTimeTier) => {
      Button({ type: ButtonType.Normal }) {
        Row({ space: 10 }) {
          Text(tier.time.toString() + ' 分钟').fontSize(16).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
          Text(this.displayedPrice(tier.price)).fontSize(16).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.nishi_ios_accent_ink'))
        }.width('100%')
      }.width('100%').constraintSize({ minHeight: 48 }).padding(12).borderRadius(14)
      .backgroundColor(this.minutes === tier.time ? $r('app.color.nishi_ios_accent_soft') : $r('app.color.nishi_ios_card'))
      .accessibilityText(tier.time + ' 分钟，' + this.displayedPrice(tier.price) +
        (this.minutes === tier.time ? '，已选中' : '')).onClick(() => { this.minutes = tier.time })
    }, (tier: WashTimeTier) => tier.time.toString())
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
  private timed(detail: WashDetail) {
    if (!detail.modes.some((sku: WashSku) => sku.tiers.length > 0)) {
      Text('这台' + washCategory(detail.category) + '没有返回可用时长。页面上的单价不能直接付款，否则设备不会启动。')
        .fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
    } else {
      Row() {
        Text('选择出风口').fontSize(18).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
        Text(this.availablePorts(detail) > 0 ? this.availablePorts(detail).toString() + '/' +
          detail.modes.filter((sku: WashSku) => sku.tiers.length > 0).length.toString() + ' 空闲' : '全部使用中')
          .fontSize(13).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_accent_ink'))
      }.width('100%')
      Row({ space: 10 }) {
        ForEach(detail.modes.filter((sku: WashSku) => sku.tiers.length > 0), (mode: WashSku) => {
          Button({ type: ButtonType.Normal }) {
            Column({ space: 2 }) {
              Text(mode.name || '出风口').fontSize(15).fontWeight(FontWeight.Medium)
                .fontColor($r('app.color.nishi_ios_ink'))
              Text(mode.stockState === 1 && mode.scanAvailable ? '空闲' : '使用中')
                .fontSize(11).fontColor($r('app.color.nishi_ios_secondary'))
            }.width('100%').padding({ top: 14, bottom: 14 })
          }.layoutWeight(1).constraintSize({ minHeight: 60 }).borderRadius(16)
          .enabled(mode.stockState === 1 && mode.scanAvailable)
          .border({ width: this.portId === mode.id ? 1.5 : 0, color: $r('app.color.nishi_ios_accent_ink') })
          .backgroundColor(this.portId === mode.id ? $r('app.color.nishi_ios_accent_soft') : $r('app.color.nishi_ios_card'))
          .onClick(() => {
            this.portId = mode.id
            this.minutes = 0
          })
        }, (mode: WashSku) => mode.id.toString())
      }.width('100%')
      Text('选择' + washCategory(detail.category) + '时间').fontSize(18).fontWeight(FontWeight.Bold)
        .fontColor($r('app.color.nishi_ios_ink'))
      if (this.availablePorts(detail) === 0) {
        Text('这台' + washCategory(detail.category) + '的出风口目前都在使用中，请稍后点右上角刷新查看')
          .fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
      } else if (this.port(detail) === undefined) {
        this.note('请选择一个空闲的出风口')
      } else if (timeTiers(this.port(detail)!).length === 0) {
        this.note('这个出风口暂时没有可买的时长')
      } else {
        this.tierList(detail, this.port(detail)!)
      }
      Button(this.availablePorts(detail) === 0 ? '暂无可用出风口' : (this.tierPrice(detail) === ''
        ? '请选择时长' : '核对订单 · ¥' + moneyText(this.tierPrice(detail))), { type: ButtonType.Normal })
        .width('100%').height(52).borderRadius(16).fontColor($r('app.color.nishi_service_on_action'))
        .backgroundColor($r('app.color.nishi_ios_accent_ink')).enabled(this.tierPrice(detail) !== '')
        .onClick(() => {
          const port = this.port(detail)
          if (port !== undefined && this.tierPrice(detail) !== '') {
            this.review(detail, port, this.minutes)
          }
        })
      this.note('这里只能核对所选时长与标价，当前版本不能下单、支付或启动设备。')
    }
  }

  @Builder
  private modes(detail: WashDetail) {
    if (groupSupplies(detail.attached).length > 0) {
      this.title('洗护用品', 20)
      ForEach(groupSupplies(detail.attached), (group: WashAddonGroup) => {
        this.officialAddon(group)
      }, (group: WashAddonGroup) => group.name)
    } else if (detail.modes.some((sku: WashSku) => supplySku(sku))) {
      this.title('洗护用品', 20)
      ForEach(detail.modes.filter((sku: WashSku) => supplySku(sku)), (sku: WashSku) => {
        this.fallbackAddon(sku)
      }, (sku: WashSku) => sku.id.toString())
    } else {
      this.note('当前洗衣房接口未返回消毒液 / 洗衣液加购项')
    }
    this.title('选择洗衣模式', 20)
    if (detail.modes.every((sku: WashSku) => supplySku(sku))) {
      this.note('该设备暂未配置可用的洗衣模式')
    } else {
      ForEach(detail.modes.filter((sku: WashSku) => !supplySku(sku)), (sku: WashSku) => {
        this.skuCard(detail, sku)
      }, (sku: WashSku) => sku.id.toString())
    }
    this.note('当前版本仅核对套餐与标价，不会下单、支付或启动设备。')
  }

  @Builder
  private sheetTitle(label: string, order: boolean) {
    Stack({ alignContent: Alignment.Center }) {
      Text(label).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        .constraintSize({ maxWidth: '66%' }).textAlign(TextAlign.Center).padding({ top: 7, bottom: 7 })
      Row() {
        if (!order) {
          Button('关闭', { type: ButtonType.Normal }).constraintSize({ minWidth: 54, minHeight: 44 })
            .fontSize(15).fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
            .enabled(!this.reviewOpen).onClick(() => this.closeWashSheet())
        }
        Blank().layoutWeight(1)
        if (order) {
          Button('完成', { type: ButtonType.Normal }).constraintSize({ minWidth: 54, minHeight: 44 })
            .fontSize(15).fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
            .onClick(() => this.closeWashSheet())
        } else {
          Button('刷新', { type: ButtonType.Normal }).constraintSize({ minWidth: 54, minHeight: 44 })
            .fontSize(15).fontColor($r('app.color.nishi_ios_secondary')).backgroundColor(Color.Transparent)
            .accessibilityText('刷新设备状态，当前不可用').enabled(false)
        }
      }.width('100%').padding({ left: 7, right: 7 })
    }.width('100%').constraintSize({ minHeight: 44 })
  }

  @Builder
  private detail(detail: WashDetail) {
    Column({ space: 8 }) {
      Text(detail.name || washCategory(detail.category) + ' ' + detail.goodsId)
        .fontSize(22).fontWeight(700).fontColor($r('app.color.nishi_ios_ink'))
      if (detail.orgName !== '') Text(detail.orgName).fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
    }.width('100%').alignItems(HorizontalAlign.Start).padding(18).borderRadius(20)
      .backgroundColor($r('app.color.nishi_ios_card'))
    if (isTimed(detail)) this.timed(detail)
    else this.modes(detail)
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
      this.receiptRow('状态', orderState(order.state))
    }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    Text('仅展示订单列表已返回的资料，未读取到明细、完成时间或时长。')
      .width('100%').fontSize(12).fontColor($r('app.color.nishi_ios_secondary')).padding({ left: 14, right: 14 })
  }

  @Builder
  private washSheet() {
    Column() {
      this.sheetTitle(this.orderId !== '' ? '订单详情' :
        (this.currentDetail() !== undefined ? washCategory(this.currentDetail()!.category) + '详情' : '设备详情'),
        this.orderId !== '')
      Scroll() {
        Column({ space: 16 }) {
          if (this.orderId !== '' && this.currentOrder() !== undefined) this.receipt(this.currentOrder()!)
          else if (this.detailId > 0 && this.currentDetail() !== undefined) this.detail(this.currentDetail()!)
          else {
            Text(this.orderId !== '' ? '当前无法核对这笔订单的最新状态' : '没有读到这台设备')
              .width('100%').fontSize(16).fontColor($r('app.color.nishi_ios_secondary')).padding(18)
              .borderRadius(18).backgroundColor($r('app.color.nishi_ios_card'))
          }
        }.width('100%').constraintSize({ maxWidth: 640 }).alignItems(HorizontalAlign.Start)
          .padding({ left: 16, right: 16, top: 8, bottom: 24 })
      }.width('100%').layoutWeight(1).align(Alignment.Top)
    }.width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
  }

  build() {
    Column({ space: 16 }) {
      if (this.snapshot === undefined) {
        ServiceLoginCard({ kind: 'wash' })
      } else {
        Row({ space: 8 }) {
          this.switcher('附近设备', false)
          this.switcher('历史订单', true)
        }.width('100%')
        if (this.orders) this.history()
        else this.home()
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
      .bindSheet(this.washSheetOpen, this.washSheet(), {
        height: SheetSize.LARGE, backgroundColor: $r('app.color.nishi_ios_canvas'), dragBar: true, showClose: false,
        shouldDismiss: (action: SheetDismiss) => { if (!this.reviewOpen) action.dismiss() },
        onDisappear: () => this.closeWashSheet()
      })
  }
}
