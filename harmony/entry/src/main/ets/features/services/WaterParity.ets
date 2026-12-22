import { WaterDevice } from './WaterParityRead'
import { DeviceIdParser, WaterDeviceStatus, WaterWashError } from './WaterWashClient'
import { addDemoWater, demoCampus, demoWater } from './ServiceDemo'
import { readCampusRecord, saveCampusRecord, scanServiceCode } from './ServiceNative'
import { CampusScanGate, ScanOutcome } from './ServiceScanGate'
import { preferredWaterDevice, selectWaterDevice, serviceError, serviceGeneration, waterClient, withCampusAccount } from './ServiceSession'
import { waterControl, waterState } from './WaterControl'
import { ServiceLoginCard } from './ServiceLoginCard'
import { DeviceInputDialog } from './DeviceInputDialog'
import { IOSIconBadge } from '../../ui/ios/IOSVisuals'

@Component
export struct WaterParity {
  @StorageProp('nishiDemoMode') @Watch('sessionChanged') demo: boolean = false
  @StorageProp('nishiWaterConnected') @Watch('sessionChanged') connected: boolean = false
  @Prop @Watch('visibilityChanged') active: boolean = true
  @StorageLink('nishiServiceEditing') serviceEditing: boolean = false
  @StorageProp('nishiServiceBack') @Watch('formReturn') serviceBack: number = 0
  private manual: CustomDialogController | undefined = undefined
  @State private devices: WaterDevice[] = []
  @State private selectedId: string = ''
  @State private statuses: Map<string, WaterDeviceStatus> = new Map<string, WaterDeviceStatus>()
  @State private busy: boolean = false
  @State private scanning: boolean = false
  @State private failure: boolean = false
  @State private message: string = ''
  @State private remaining: number = 0
  private epoch: number = 0
  private clock: number = -1
  private alive: boolean = false
  private scanGate: CampusScanGate = new CampusScanGate()

  aboutToAppear(): void {
    this.alive = true
    this.scanGate.mount(this.active)
    this.sessionChanged()
  }

  aboutToDisappear(): void {
    this.alive = false
    this.scanGate.destroy()
    this.scanning = false
    this.clear()
  }

  private scanStamp(): string {
    return (this.demo ? 'D' : 'L') + ':' + (this.connected ? '1' : '0') + ':' + serviceGeneration('water').toString()
  }

  private current(tick: number): boolean {
    return this.alive && this.active && tick === this.epoch && (this.demo || this.connected)
  }

  private closeManual(): void {
    const controller = this.manual
    this.manual = undefined
    this.serviceEditing = false
    controller?.close()
  }

  private formReturn(): void {
    if (!this.active || !this.manual) return
    this.closeManual()
    AppStorage.setOrCreate<number>('nishiContinueTab', (AppStorage.get<number>('nishiContinueTab') ?? 0) + 1)
  }

  private openManual(): void {
    if (this.manual || this.busy || this.scanning || !this.active) return
    this.serviceEditing = true
    this.manual = new CustomDialogController({
      builder: DeviceInputDialog({ kind: 'water', onClose: () => this.closeManual(),
        onSubmit: (raw: string) => { this.closeManual(); this.bindDevice(raw) } }),
      alignment: DialogAlignment.Bottom, customStyle: true, autoCancel: true,
      cancel: () => { this.manual = undefined; this.serviceEditing = false }
    })
    this.manual.open()
  }

  private stopClock(): void {
    if (this.clock >= 0) clearInterval(this.clock)
    this.clock = -1
  }

  private countdown(): void {
    this.stopClock()
    this.remaining = this.demo ? Math.max(0, Math.ceil((demoCampus.until - Date.now()) / 1000)) : waterControl.seconds()
    if (this.remaining === 0) return
    this.clock = setInterval(() => {
      this.remaining = this.demo ? Math.max(0, Math.ceil((demoCampus.until - Date.now()) / 1000)) : waterControl.seconds()
      if (this.remaining === 0) {
        this.stopClock()
        if (this.active && !this.busy && !this.scanning) this.refresh(true)
      }
    }, 500)
  }

  private clear(): void {
    if (this.manual) this.closeManual()
    this.stopClock()
    this.scanGate.invalidate()
    this.scanning = false
    this.epoch++
    this.devices = []
    this.statuses = new Map<string, WaterDeviceStatus>()
    this.selectedId = ''
    this.busy = false
    this.failure = false
    this.message = ''
  }

  private visibilityChanged(): void {
    if (!this.active) {
      const preservingScan = this.scanGate.deactivate()
      this.stopClock()
      if (this.manual) this.closeManual()
      if (!preservingScan) {
        this.epoch++
        this.busy = false
      }
    } else if (this.alive) {
      const outcome = this.scanGate.activate(this.scanStamp())
      this.scanning = this.scanGate.isBusy()
      if (outcome.kind !== 'none') {
        this.consumeScanOutcome(outcome)
        return
      }
      if (this.scanGate.isScanning()) return
      this.refresh()
    }
  }

  private sessionChanged(): void {
    this.clear()
    if (this.active && this.alive && (this.connected || this.demo)) this.refresh()
  }

  private async refresh(single: boolean = false): Promise<void> {
    if (!this.current(this.epoch) || this.busy || this.scanning) return
    const tick = ++this.epoch
    this.busy = true
    this.failure = false
    this.message = ''
    try {
      if (this.demo) {
        this.devices = demoWater()
        this.selectedId = demoCampus.selected
        return
      }
      const last = await readCampusRecord('waterAttempt')
      if (!this.current(tick)) return
      waterControl.restore(Number(last))
      if (!single || !this.selectedId) {
        const devices = await withCampusAccount('water', (token: string) => waterClient.fetchDevices(token))
        if (!this.current(tick)) return
        this.devices = devices.map(item => new WaterDevice(item.id, item.name))
        const preferred = this.selectedId || preferredWaterDevice()
        this.selectedId = this.devices.some((row: WaterDevice): boolean => row.id === preferred) ?
          preferred : (this.devices[0]?.id ?? '')
      }
      const statuses = single ? new Map<string, WaterDeviceStatus>(this.statuses) : new Map<string, WaterDeviceStatus>()
      for (const device of this.devices) {
        if (single && device.id !== this.selectedId) continue
        if (!this.current(tick)) return
        try {
          const status = await withCampusAccount('water', (token: string) => waterClient.deviceStatus(token, device.id))
          statuses.set(device.id, status)
        } catch (error) {
          statuses.delete(device.id)
          if (single || (error instanceof WaterWashError && error.kind === 'session')) {
            if (this.current(tick)) this.statuses = statuses
            throw error as Error
          }
        }
      }
      if (this.current(tick)) this.statuses = statuses
    } catch (error) {
      if (this.current(tick)) { this.failure = true; this.message = serviceError(error as Error) }
    } finally {
      if (this.current(tick)) { this.busy = false; this.countdown() }
    }
  }

  private consumeScanOutcome(outcome: ScanOutcome): void {
    this.scanning = false
    if (!this.alive || !this.active || (!this.demo && !this.connected)) return
    if (outcome.kind === 'code') {
      this.bindDevice(outcome.value)
    } else if (outcome.kind === 'error') {
      this.message = '未读取到二维码，可以手动输入设备编号'
      this.countdown()
    } else if (outcome.kind === 'cancelled') {
      this.countdown()
    }
  }

  private async scan(): Promise<void> {
    if (this.busy || this.scanning || !this.active) return
    const stamp = this.scanStamp()
    const token = this.scanGate.begin(stamp)
    if (token === 0) return
    this.scanning = true
    this.message = ''
    let outcome: ScanOutcome
    try {
      const input = await scanServiceCode(this.getUIContext().getHostContext())
      outcome = input !== '' ? new ScanOutcome('code', input) : new ScanOutcome('error')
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

  private async bindDevice(raw: string): Promise<void> {
    if (this.busy || this.scanning || !this.current(this.epoch)) return
    const id = DeviceIdParser.normalize(raw)
    if (!id || raw.length > 2048 || /[\s\x00-\x1f]/.test(id)) {
      this.message = '无效设备编号'
      return
    }
    const tick = ++this.epoch
    this.busy = true
    this.failure = false
    try {
      if (this.demo) {
        addDemoWater(id)
        this.devices = demoWater()
        this.selectedId = id
        this.message = '演示设备已绑定'
        return
      }
      await withCampusAccount('water', (token: string) => waterClient.bindDevice(token, raw))
      if (!this.current(tick)) return
      this.busy = false
      await this.refresh()
      if (this.current(tick + 1) && !this.failure) this.message = '设备已绑定'
    } catch (error) {
      if (this.current(tick)) this.message = serviceError(error as Error)
    } finally {
      if (this.current(tick)) this.busy = false
    }
  }

  private selectedName(): string {
    return this.devices.find((item: WaterDevice) => item.id === this.selectedId)?.name ?? '添加饮水设备'
  }

  private statusLine(id: string): string {
    if (this.demo) return '可取水'
    return waterState(this.statuses.get(id))
  }

  private canStart(): boolean {
    if (this.busy || this.scanning || !this.selectedId || this.remaining > 0 || !this.active) return false
    const status = this.statuses.get(this.selectedId)
    return this.demo || !status || (!status.offline && !status.disabled)
  }

  private async start(): Promise<void> {
    if (!this.canStart()) return
    const tick = ++this.epoch
    const id = this.selectedId
    this.failure = false
    this.message = ''
    if (this.demo) {
      demoCampus.until = Date.now() + 10000
      this.message = '演示启动成功，未启动实际设备'
      this.countdown()
      return
    }
    const generation = serviceGeneration('water')
    const current = (): boolean => this.current(tick) && id === this.selectedId &&
      serviceGeneration('water') === generation && !AppStorage.get<boolean>('nishiDemoMode')
    this.busy = true
    try {
      await withCampusAccount('water', (token: string) => waterControl.start(waterClient, token, id, current,
        (at: number) => saveCampusRecord('waterAttempt', String(at)), (status: WaterDeviceStatus) => {
          const statuses = new Map<string, WaterDeviceStatus>(this.statuses)
          statuses.set(id, status)
          this.statuses = statuses
        }))
      if (!current()) return
      this.message = '设备已启动，请在饮水机上选择水温并接水'
      selectWaterDevice(id).catch(() => {})
    } catch (error) {
      if (!current()) return
      this.failure = true
      this.message = error instanceof WaterWashError && error.kind === 'network' ?
        '启动结果未确认，请先查看设备状态，避免重复启动' : serviceError(error as Error)
    } finally {
      if (this.current(tick)) { this.busy = false; this.countdown() }
    }
  }

  @Builder
  private bindRow(icon: Resource, title: string, subtitle: string, action: () => void) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 14 }) {
        Image(icon).width(24).height(24).colorFilter($r('app.color.nishi_ios_accent_ink')).accessibilityLevel('no')
        Column({ space: 3 }) {
          Text(title).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
          Text(subtitle).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        Image($r('app.media.nishi_ios_arrow')).width(14).height(14).accessibilityLevel('no')
      }.width('100%').padding(16)
    }.width('100%').constraintSize({ minHeight: 53 }).borderRadius(18).padding(0)
      .backgroundColor($r('app.color.nishi_ios_card')).enabled(!this.busy && !this.scanning)
      .accessibilityText(title + '，' + subtitle).onClick(() => { if (!this.busy && !this.scanning) action() })
  }

  @Builder
  private binding() {
    Column({ space: 10 }) {
      this.bindRow($r('app.media.nishi_ios_qr'), '扫码绑定', '扫描饮水机二维码', () => { this.scan() })
      this.bindRow($r('app.media.nishi_ios_pencil'), '手动输入设备编号', '输入编号或粘贴二维码内容',
        () => this.openManual())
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
            Text(this.busy ? '正在更新设备' : this.statusLine(this.selectedId))
              .fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
          }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      }.width('100%').alignItems(VerticalAlign.Top)
      if (this.selectedId === '') {
        Text('扫描机身二维码，或输入设备编号').fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
      } else {
        Row({ space: 10 }) {
          Button(this.remaining > 0 ? '已发送启动指令 ' + this.remaining + 's' : '启动饮水设备').layoutWeight(1).constraintSize({ minHeight: 48 }).borderRadius(12).fontSize(16)
            .fontColor(Color.White).backgroundColor($r('app.color.nishi_ios_accent'))
            .enabled(this.canStart()).onClick(() => { this.start() })
          Button({ type: ButtonType.Normal }) {
            Image($r('app.media.nishi_ios_refresh')).width(22).height(22).colorFilter($r('app.color.nishi_ios_accent_ink'))
          }.width(52).constraintSize({ minHeight: 48 }).borderRadius(12).padding(0)
            .backgroundColor($r('app.color.nishi_ios_accent_soft'))
            .accessibilityText('刷新饮水设备').enabled(!this.busy && !this.scanning).onClick(() => { this.refresh(true) })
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
            Text(this.statusLine(device.id)).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          Radio({ value: device.id, group: 'waterDevice' }).checked(this.selectedId === device.id)
            .width(24).height(24).hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
        }.width('100%').constraintSize({ minHeight: 60 })
        .padding({ left: 14, right: 14, top: 10, bottom: 10 })
        .accessibilityGroup(true)
        .accessibilityText(device.name + (this.selectedId === device.id ? '，已选设备' : ''))
        .onClick(() => {
          if (!this.busy && !this.scanning) {
            this.selectedId = device.id
            if (this.demo) demoCampus.selected = device.id
            else selectWaterDevice(device.id).catch(() => {})
            this.message = ''
          }
        })
      }, (device: WaterDevice) => device.id + ':' + device.name + ':' + (this.selectedId === device.id ? '1' : '0') + ':' +
        this.statusLine(device.id))
    }.width('100%').borderRadius(18).backgroundColor($r('app.color.nishi_ios_card'))
  }

  build() {
    Column({ space: 18 }) {
      if (!this.demo && !this.connected) {
        ServiceLoginCard({ kind: 'water' })
      } else {
        this.control()
        this.binding()
        if (this.devices.length > 0) {
          this.myDevices()
        }
        if (!this.demo) ServiceLoginCard({ kind: 'water', showHeading: false })
      }
      if (this.message !== '') {
        Column({ space: 6 }) {
          Text(this.message).fontSize(14).fontColor($r('app.color.nishi_ios_ink'))
          if (this.failure && this.connected) {
            Button('重试', { type: ButtonType.Normal }).constraintSize({ minHeight: 48 })
              .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
              .enabled(!this.busy && !this.scanning).onClick(() => { this.refresh() })
          }
        }.width('100%').alignItems(HorizontalAlign.Start).padding(16)
        .backgroundColor($r('app.color.nishi_ios_card')).borderRadius(16)
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
