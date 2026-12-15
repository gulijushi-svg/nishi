import {
  WashAddonGroup, WashChoice, WashDetail, WashDevice, WashOrder, WashSku, WashSnapshot, WashTimeTier,
  changeChoice, groupSupplies, isTimed, moneyText, orderState, reportedWashUsage, reviewWash,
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
    this.serviceEditing = false
  }

  private visibilityChanged(): void {
    if (this.active) {
      this.updateClock()
    } else {
      this.clearClock()
      if (this.manual !== undefined) {
        this.closeManual()
      }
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
    if (!this.active || (this.detailId <= 0 && this.manual === undefined)) {
      return
    }
    if (this.manual !== undefined) {
      this.closeManual()
    } else {
      this.closeDetail()
    }
    const revision = AppStorage.get<number>('nishiContinueTab') ?? 0
    AppStorage.setOrCreate<number>('nishiContinueTab', revision + 1)
  }

  private openDetail(goodsId: number): void {
    if (this.snapshot?.detail?.goodsId !== goodsId) {
      return
    }
    this.detailId = goodsId
    this.choices = []
    this.simple = []
    this.portId = 0
    this.minutes = 0
    this.serviceEditing = true
  }

  private closeDetail(): void {
    this.detailId = 0
    this.reviewOpen = false
    this.choices = []
    this.simple = []
    this.portId = 0
    this.minutes = 0
    this.serviceEditing = false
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
    if (this.reviewOpen) {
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
    Text(label).fontSize(12).fontColor($r('app.color.nishi_service_gray')).lineHeight(18)
  }

  @Builder
  private title(label: string, size: number) {
    Text(label).fontSize(size).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_service_ink'))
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
            Text('￥' + (item.payPrice || item.markPrice || '--')).fontSize(14).fontColor($r('app.color.nishi_ios_ink'))
          }.width('100%')
        }.width('100%').padding(16).borderRadius(18).alignItems(HorizontalAlign.Start)
        .backgroundColor($r('app.color.nishi_ios_card'))
      }, (item: WashOrder) => item.id + ':' + item.state.toString() + ':' + item.payPrice)
      if (this.snapshot?.orderHasMore === true) {
        Button('加载更多').width('100%').height(48).enabled(false)
      }
    }
  }
  @Builder
  private addButton(group: WashAddonGroup, amount: string) {
    Button(amount === 'minus' ? '−' : '＋', { type: ButtonType.Circle }).width(44).height(44).fontSize(18)
      .fontColor($r('app.color.nishi_service_wash_ink')).backgroundColor($r('app.color.nishi_service_wash_soft'))
      .accessibilityText((amount === 'minus' ? '减少' : '增加') + group.name + '份数')
      .enabled(this.choice(group).checked && (amount === 'minus' ? this.choice(group).index > 0 :
        this.choice(group).index + 1 < group.variants.length)).onClick(() => this.alter(group, amount))
  }

  @Builder
  private officialAddon(group: WashAddonGroup) {
    Row({ space: 8 }) {
      Checkbox({ name: group.name, group: 'official-wash-addon' }).select(this.choice(group).checked)
        .accessibilityText('选择' + group.name).onChange(() => this.alter(group, 'toggle'))
      Column({ space: 5 }) {
        Text(group.name).fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_service_ink'))
        Text(group.variants[this.choice(group).index].description || '官方洗护用品')
          .fontSize(11).fontColor($r('app.color.nishi_service_gray'))
        Row({ space: 4 }) {
          Text('￥' + (group.variants[this.choice(group).index].price || '--'))
            .fontSize(14).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_service_ink')).layoutWeight(1)
          this.addButton(group, 'minus')
          Text((this.choice(group).index + 1).toString()).fontSize(14).textAlign(TextAlign.Center)
            .fontColor($r('app.color.nishi_service_ink')).width(22)
          this.addButton(group, 'plus')
        }.width('100%')
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
    }.width('100%').padding({ left: 12, right: 12, top: 10, bottom: 10 }).borderRadius(16)
    .backgroundColor(this.choice(group).checked ? $r('app.color.nishi_service_wash_soft') : $r('app.color.nishi_service_card'))
  }

  @Builder
  private fallbackAddon(sku: WashSku) {
    Row({ space: 8 }) {
      Checkbox({ name: sku.id.toString(), group: 'fallback-wash-addon' }).select(this.simple.includes(sku.id))
        .accessibilityText('选择' + sku.name).onChange(() => this.toggle(sku.id))
      Column({ space: 4 }) {
        Text(sku.name || '洗涤用品').fontSize(14).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.nishi_service_ink'))
        this.note(sku.feature || '可选加购')
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Text('￥' + (sku.price || '--')).fontSize(14).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_service_ink'))
    }.width('100%').padding(12).borderRadius(16).backgroundColor($r('app.color.nishi_service_card'))
  }

  @Builder
  private skuCard(detail: WashDetail, sku: WashSku) {
    Row({ space: 10 }) {
      Column({ space: 4 }) {
        Text(sku.name || '洗衣模式').fontSize(16).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.nishi_service_ink'))
        this.note(sku.feature || sku.unit)
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Text('￥' + (sku.price || '--')).fontSize(16).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_service_ink'))
      Text('›').fontSize(18).fontColor($r('app.color.nishi_service_gray')).accessibilityLevel('no')
    }.width('100%').constraintSize({ minHeight: 60 }).padding(16).borderRadius(16)
    .backgroundColor($r('app.color.nishi_service_card')).accessibilityGroup(true)
    .onClick(() => this.review(detail, sku, 0))
  }

  @Builder
  private tierList(detail: WashDetail, port: WashSku) {
    ForEach(timeTiers(port), (tier: WashTimeTier) => {
      Button({ type: ButtonType.Normal }) {
        Row({ space: 10 }) {
          Text(tier.time.toString() + ' 分钟').fontSize(16).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.nishi_service_ink')).layoutWeight(1)
          Text('￥' + tier.price).fontSize(16).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.nishi_service_wash_ink'))
        }.width('100%')
      }.width('100%').constraintSize({ minHeight: 48 }).padding(12).borderRadius(14)
      .backgroundColor(this.minutes === tier.time ? $r('app.color.nishi_service_wash_soft') : $r('app.color.nishi_service_card'))
      .onClick(() => { this.minutes = tier.time })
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
        .fontSize(14).fontColor($r('app.color.nishi_service_gray'))
    } else {
      Row() {
        Text('选择出风口').fontSize(18).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_service_ink')).layoutWeight(1)
        Text(this.availablePorts(detail) > 0 ? this.availablePorts(detail).toString() + '/' +
          detail.modes.filter((sku: WashSku) => sku.tiers.length > 0).length.toString() + ' 空闲' : '全部使用中')
          .fontSize(13).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_service_wash_ink'))
      }.width('100%')
      Row({ space: 10 }) {
        ForEach(detail.modes.filter((sku: WashSku) => sku.tiers.length > 0), (mode: WashSku) => {
          Button({ type: ButtonType.Normal }) {
            Column({ space: 2 }) {
              Text(mode.name || '出风口').fontSize(15).fontWeight(FontWeight.Medium)
                .fontColor($r('app.color.nishi_service_ink'))
              Text(mode.stockState === 1 && mode.scanAvailable ? '空闲' : '使用中')
                .fontSize(11).fontColor($r('app.color.nishi_service_gray'))
            }.width('100%').padding({ top: 14, bottom: 14 })
          }.layoutWeight(1).constraintSize({ minHeight: 60 }).borderRadius(16)
          .enabled(mode.stockState === 1 && mode.scanAvailable)
          .border({ width: this.portId === mode.id ? 1.5 : 0, color: $r('app.color.nishi_service_wash_action') })
          .backgroundColor(this.portId === mode.id ? $r('app.color.nishi_service_wash_soft') : $r('app.color.nishi_service_card'))
          .onClick(() => {
            this.portId = mode.id
            this.minutes = 0
          })
        }, (mode: WashSku) => mode.id.toString())
      }.width('100%')
      Text('选择' + washCategory(detail.category) + '时间').fontSize(18).fontWeight(FontWeight.Bold)
        .fontColor($r('app.color.nishi_service_ink'))
      if (this.availablePorts(detail) === 0) {
        Text('这台' + washCategory(detail.category) + '的出风口目前都在使用中，请稍后点右上角刷新查看')
          .fontSize(14).fontColor($r('app.color.nishi_service_gray'))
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
        .backgroundColor($r('app.color.nishi_service_wash_action')).enabled(this.tierPrice(detail) !== '')
        .onClick(() => {
          const port = this.port(detail)
          if (port !== undefined && this.tierPrice(detail) !== '') {
            this.review(detail, port, this.minutes)
          }
        })
      this.note('付款成功后由胖乖自动启动所选出风口，不需要在机器上再点开始。')
    }
  }

  @Builder
  private modes(detail: WashDetail) {
    if (groupSupplies(detail.attached).length > 0) {
      this.title('选配洗涤用品', 18)
      ForEach(groupSupplies(detail.attached), (group: WashAddonGroup) => {
        this.officialAddon(group)
      }, (group: WashAddonGroup) => group.name)
    } else if (detail.modes.some((sku: WashSku) => supplySku(sku))) {
      this.title('选配洗涤用品', 18)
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
    this.note('支付完成后，请按洗衣机面板提示放置衣物并启动。')
  }

  @Builder
  private detail(detail: WashDetail) {
    Row({ space: 8 }) {
      Button('‹', { type: ButtonType.Circle }).width(48).height(48).fontSize(27)
        .fontColor($r('app.color.nishi_service_ink')).backgroundColor(Color.Transparent)
        .accessibilityText('返回设备列表').onClick(() => this.closeDetail())
      Text(washCategory(detail.category) + '详情').fontSize(24).fontWeight(FontWeight.Bold)
        .fontColor($r('app.color.nishi_service_ink')).layoutWeight(1)
      Button('↻', { type: ButtonType.Circle }).width(48).height(48).fontSize(22)
        .fontColor($r('app.color.nishi_service_ink')).backgroundColor(Color.Transparent)
        .accessibilityText('刷新设备状态').enabled(false)
    }.width('100%')
    Row({ space: 14 }) {
      this.symbol(56)
      Column({ space: 4 }) {
        this.title(detail.name || washCategory(detail.category) + ' ' + detail.goodsId, 20)
        this.note(detail.orgName || '校园洗衣房')
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
    }.width('100%').padding(20).borderRadius(24).backgroundColor($r('app.color.nishi_service_card'))
    if (isTimed(detail)) {
      this.timed(detail)
    } else {
      this.modes(detail)
    }
  }

  build() {
    Column({ space: 16 }) {
      if (this.snapshot === undefined) {
        ServiceLoginCard({ kind: 'wash' })
      } else if (this.detailId > 0 && this.snapshot.detail?.goodsId === this.detailId) {
        this.detail(this.snapshot.detail!)
      } else {
        Row({ space: 8 }) {
          this.switcher('附近设备', false)
          this.switcher('历史订单', true)
        }.width('100%')
        if (this.orders) {
          this.history()
        } else {
          this.home()
        }
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
