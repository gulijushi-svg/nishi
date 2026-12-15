import { ProviderTransport } from '../../core/net/TransportModel'
import { WaterDevice, loadWaterDevices } from './WaterParityRead'
import { ServiceLoginCard } from './ServiceLoginCard'
import { DeviceInputDialog } from './DeviceInputDialog'
import { IOSIconBadge } from '../../ui/ios/IOSVisuals'

@Component
export struct WaterParity {
  transport: ProviderTransport | undefined = undefined
  @Prop @Watch('sessionChanged') sessionEpoch: number = 0
  @Prop @Watch('visibilityChanged') active: boolean = true
  @StorageLink('nishiServiceEditing') serviceEditing: boolean = false
  @StorageProp('nishiServiceBack') @Watch('formReturn') serviceBack: number = 0
  private manual: CustomDialogController | undefined = undefined
  @State private devices: WaterDevice[] = []
  @State private selectedId: string = ''
  @State private authorized: boolean = false
  @State private busy: boolean = false
  @State private failure: boolean = false
  @State private message: string = ''
  private epoch: number = 0

  aboutToAppear(): void {
    this.sessionChanged()
  }

  aboutToDisappear(): void {
    this.clear()
  }

  private closeManual(): void {
    const controller = this.manual
    this.manual = undefined
    this.serviceEditing = false
    controller?.close()
  }

  private formReturn(): void {
    if (!this.active || this.manual === undefined) {
      return
    }
    this.closeManual()
    const revision = AppStorage.get<number>('nishiContinueTab') ?? 0
    AppStorage.setOrCreate<number>('nishiContinueTab', revision + 1)
  }

  private openManual(): void {
    if (this.manual !== undefined || !this.authorized || this.busy) {
      return
    }
    this.serviceEditing = true
    this.manual = new CustomDialogController({
      builder: DeviceInputDialog({ kind: 'water', onClose: (): void => this.closeManual() }),
      alignment: DialogAlignment.Bottom, customStyle: true, autoCancel: true,
      cancel: (): void => {
        this.manual = undefined
        this.serviceEditing = false
      }
    })
    this.manual.open()
  }

  private clear(): void {
    if (this.manual !== undefined) {
      this.closeManual()
    }
    this.epoch++
    this.devices = []
    this.selectedId = ''
    this.authorized = false
    this.busy = false
    this.failure = false
    this.message = ''
  }

  private visibilityChanged(): void {
    if (this.active && !this.authorized && !this.busy) {
      this.sessionChanged()
    } else if (!this.active) {
      this.clear()
    }
  }

  private sessionChanged(): void {
    this.clear()
    if (this.active) {
      this.refresh()
    }
  }

  private async refresh(): Promise<void> {
    const source = this.transport
    if (!this.active || this.busy || source === undefined) {
      return
    }
    this.busy = true
    this.failure = false
    this.message = ''
    const tick = ++this.epoch
    try {
      const result: WaterDevice[] = await loadWaterDevices(source)
      if (this.epoch !== tick) {
        return
      }
      this.devices = result
      if (!result.some((item: WaterDevice) => item.id === this.selectedId)) {
        this.selectedId = result.length > 0 ? result[0].id : ''
      }
      this.authorized = true
    } catch (error) {
      if (this.epoch !== tick) {
        return
      }
      if ((error as Error)?.message === 'SESSION_EXPIRED') {
        this.clear()
        this.message = '喝水登录已过期，请重新登录'
      } else {
        this.failure = true
        this.message = '设备更新失败，请重试'
      }
    } finally {
      if (this.epoch === tick) {
        this.busy = false
      }
    }
  }

  private selectedName(): string {
    const device = this.devices.find((item: WaterDevice) => item.id === this.selectedId)
    return device === undefined ? '添加饮水设备' : device.name
  }

  @Builder
  private bindRow(icon: Resource, title: string, subtitle: string, available: boolean, action: () => void) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 14 }) {
        Image(icon).width(24).height(24).fillColor($r('app.color.nishi_ios_accent_ink')).accessibilityLevel('no')
        Column({ space: 3 }) {
          Text(title).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
          Text(subtitle).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        if (available) Image($r('app.media.nishi_ios_arrow')).width(14).height(14).accessibilityLevel('no')
      }.width('100%').padding(16)
    }.width('100%').constraintSize({ minHeight: 53 }).borderRadius(18).padding(0)
      .backgroundColor($r('app.color.nishi_ios_card')).enabled(available)
      .accessibilityText(title + '，' + subtitle).onClick(() => { if (available) action() })
  }

  @Builder
  private binding() {
    Column({ space: 10 }) {
      this.bindRow($r('app.media.nishi_ios_qr'), '扫码绑定', '当前版本暂不支持扫码绑定', false, () => {})
      this.bindRow($r('app.media.nishi_ios_pencil'), '手动输入设备编号', '查看设备编号或二维码的填写方式',
        !this.busy, () => this.openManual())
    }.width('100%')
  }

  @Builder
  private control() {
    Column({ space: 18 }) {
      Row({ space: 14 }) {
        IOSIconBadge({ icon: $r('app.media.nishi_ios_water'), tint: $r('app.color.nishi_ios_accent_ink'),
          back: $r('app.color.nishi_ios_accent_soft'), badgeSize: 64 })
        Column({ space: 6 }) {
          Text('校园饮水机').fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
          Text(this.selectedName()).fontSize(22).fontWeight(700).fontColor($r('app.color.nishi_ios_ink'))
          if (this.selectedId !== '') {
            Text(this.busy ? '正在更新设备' : (this.failure ? '设备更新失败' : '设备状态未核实'))
              .fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
          }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      }.width('100%').alignItems(VerticalAlign.Top)
      if (this.selectedId === '') {
        Text('扫描机身二维码，或输入设备编号').fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
      } else {
        Row({ space: 10 }) {
          Button('启动饮水设备').layoutWeight(1).constraintSize({ minHeight: 48 }).borderRadius(12).fontSize(16)
            .fontColor($r('app.color.nishi_ios_secondary')).backgroundColor($r('app.color.nishi_ios_surface'))
            .accessibilityDescription('当前版本暂不支持启动').enabled(false)
          Button({ type: ButtonType.Normal }) {
            Image($r('app.media.nishi_ios_refresh')).width(22).height(22).fillColor($r('app.color.nishi_ios_accent_ink'))
          }.width(52).constraintSize({ minHeight: 48 }).borderRadius(12).padding(0)
            .backgroundColor($r('app.color.nishi_ios_accent_soft'))
            .accessibilityText('刷新饮水设备').enabled(!this.busy).onClick(() => { this.refresh() })
        }.width('100%')
        Text('启动后，在设备上选择水温并接水').fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
      }
    }.width('100%').alignItems(HorizontalAlign.Start).padding(20).borderRadius(24)
      .backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private myDevices() {
    Text('我的设备').fontSize(20).fontWeight(700).fontColor($r('app.color.nishi_ios_ink'))
    Column() {
      ForEach(this.devices, (device: WaterDevice, index: number) => {
        if (index > 0) {
          Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 62 })
        }
        Row({ space: 12 }) {
          IOSIconBadge({ icon: $r('app.media.nishi_ios_water'), tint: $r('app.color.nishi_ios_accent_ink'),
            back: $r('app.color.nishi_ios_accent_soft'), badgeSize: 36 })
          Column({ space: 3 }) {
            Text(device.name).fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_ink'))
            Text('设备编号 ' + device.id).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          Radio({ value: device.id, group: 'waterDevice' }).checked(this.selectedId === device.id)
            .width(24).height(24).hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
        }.width('100%').constraintSize({ minHeight: 60 })
        .padding({ left: 14, right: 14, top: 10, bottom: 10 })
        .accessibilityGroup(true)
        .accessibilityText(device.name + (this.selectedId === device.id ? '，已选设备' : ''))
        .onClick(() => {
          if (!this.busy) {
            this.selectedId = device.id
            this.message = ''
          }
        })
      }, (device: WaterDevice) => device.id + ':' + device.name)
    }.width('100%').borderRadius(18).backgroundColor($r('app.color.nishi_ios_card'))
  }

  build() {
    Column({ space: 18 }) {
      if (!this.authorized) {
        ServiceLoginCard({ kind: 'water' })
      } else {
        this.control()
        this.binding()
        if (this.devices.length > 0) {
          this.myDevices()
        }
        Text('当前版本未开放绑定和启动。')
          .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
      }
      if (this.message !== '') {
        Column({ space: 6 }) {
          Text(this.message).fontSize(14).fontColor($r('app.color.nishi_ios_ink'))
          if (this.failure && this.transport !== undefined) {
            Button('重试', { type: ButtonType.Normal }).constraintSize({ minHeight: 48 })
              .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
              .enabled(!this.busy).onClick(() => { this.refresh() })
          }
        }.width('100%').alignItems(HorizontalAlign.Start).padding(16)
        .backgroundColor($r('app.color.nishi_ios_card')).borderRadius(16)
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
