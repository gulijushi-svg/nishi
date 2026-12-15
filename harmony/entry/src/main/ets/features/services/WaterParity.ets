import { ProviderTransport } from '../../core/net/TransportModel'
import { WaterDevice, loadWaterDevices } from './WaterParityRead'
import { ServiceLoginCard } from './ServiceLoginCard'
import { DeviceInputDialog } from './DeviceInputDialog'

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
      alignment: DialogAlignment.Center, customStyle: true, autoCancel: true,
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
  private binding() {
    Row({ space: 8 }) {
      Button('扫码绑定').layoutWeight(1).constraintSize({ minHeight: 48 })
        .fontColor($r('app.color.nishi_service_on_action')).backgroundColor($r('app.color.nishi_service_water_ink')).enabled(false)
      Button('输入编号').layoutWeight(1).constraintSize({ minHeight: 48 })
        .backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_service_accent'))
        .border({ width: 1, color: $r('app.color.nishi_service_line') }).enabled(!this.busy)
        .onClick(() => this.openManual())
    }.width('100%')
  }

  @Builder
  private control() {
    Column({ space: 13 }) {
      Row({ space: 8 }) {
        Image($r('app.media.nishi_shell_water')).width(18).height(18).accessibilityLevel('no')
        Text('校园饮水').layoutWeight(1).fontSize(14).fontColor($r('app.color.nishi_service_water_mid'))
        Text(this.busy ? '处理中' : (this.failure ? '更新失败' : (this.selectedId === '' ? '待绑定' : '已选设备')))
          .fontSize(12).padding({ left: 8, right: 8, top: 4, bottom: 4 }).borderRadius(9)
          .fontColor($r('app.color.nishi_service_water_ink')).backgroundColor($r('app.color.nishi_service_water_chip'))
      }.width('100%')
      Text(this.selectedName()).fontSize(23).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_service_water_ink'))
      Text(this.selectedId === '' ? '扫描机身二维码，或输入设备编号' : '启动后，在饮水机上选择水温并接水')
        .fontSize(14).fontColor($r('app.color.nishi_service_water_mid'))
      Divider().color($r('app.color.nishi_service_water_rule'))
      if (this.selectedId === '') {
        this.binding()
      } else {
        Row({ space: 8 }) {
          Button('启动饮水设备').layoutWeight(1).constraintSize({ minHeight: 48 })
            .fontColor($r('app.color.nishi_service_on_action')).backgroundColor($r('app.color.nishi_service_brand')).enabled(false)
          Button('↻', { type: ButtonType.Circle }).width(48).height(48).fontSize(22)
            .fontColor($r('app.color.nishi_service_water_ink')).backgroundColor($r('app.color.nishi_service_water_soft'))
            .accessibilityText('刷新饮水设备').enabled(!this.busy).onClick(() => { this.refresh() })
        }.width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(25)
    .linearGradient({ direction: GradientDirection.Right, colors: [
      [$r('app.color.nishi_service_water_from'), 0], [$r('app.color.nishi_service_water_to'), 1]
    ] })
  }

  @Builder
  private myDevices() {
    Text('我的设备').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_service_ink'))
    Column() {
      ForEach(this.devices, (device: WaterDevice, index: number) => {
        if (index > 0) {
          Divider().color($r('app.color.nishi_service_line')).margin({ left: 14, right: 14 })
        }
        Row({ space: 12 }) {
          Stack() {
            Image($r('app.media.nishi_shell_water')).width(20).height(20).accessibilityLevel('no')
          }.width(36).height(36).borderRadius(10).backgroundColor($r('app.color.nishi_service_water_soft'))
          Column({ space: 3 }) {
            Text(device.name).fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_service_ink'))
            Text('设备编号 ' + device.id).fontSize(12).fontColor($r('app.color.nishi_service_gray'))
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
    }.width('100%').borderRadius(18).border({ width: 1, color: $r('app.color.nishi_service_campus_edge') })
    .backgroundColor($r('app.color.nishi_service_campus'))
    this.binding()
  }

  build() {
    Column({ space: 18 }) {
      if (!this.authorized) {
        ServiceLoginCard({ kind: 'water' })
      } else {
        this.control()
        if (this.devices.length > 0) {
          this.myDevices()
        }
        Text('当前版本未开放绑定和启动。')
          .fontSize(12).fontColor($r('app.color.nishi_service_gray'))
      }
      if (this.message !== '') {
        Column({ space: 6 }) {
          Text(this.message).fontSize(14).fontColor($r('app.color.nishi_service_ink'))
          if (this.failure && this.transport !== undefined) {
            Button('重试', { type: ButtonType.Normal }).constraintSize({ minHeight: 48 })
              .fontColor($r('app.color.nishi_service_accent')).backgroundColor(Color.Transparent)
              .enabled(!this.busy).onClick(() => { this.refresh() })
          }
        }.width('100%').alignItems(HorizontalAlign.Start).padding(16)
        .backgroundColor($r('app.color.nishi_service_card')).borderRadius(16)
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
