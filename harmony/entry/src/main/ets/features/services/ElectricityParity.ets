import { common } from '@kit.AbilityKit'
import { preferences } from '@kit.ArkData'
import { ElectricityServiceDialog } from './ElectricityServiceDialog'
import { ElectricityRoom, ElectricitySnapshot, clampThreshold } from './ServiceParityModel'

const FILE_NAME: string = 'nishi_electricity_preferences'
const THRESHOLD_KEY: string = 'low_electricity_threshold'

@Component
export struct ElectricityParity {
  // Only the existing electricity account flow can produce a bound snapshot.
  snapshot: ElectricitySnapshot | undefined = undefined
  @Prop @Watch('visibilityChanged') active: boolean = true
  @StorageLink('nishiServiceEditing') serviceEditing: boolean = false
  @StorageProp('nishiServiceBack') @Watch('formReturn') serviceBack: number = 0
  @State private dialog: string = ''
  @State private threshold: number = 15
  @State private saving: boolean = false
  private prefs: preferences.Preferences | undefined = undefined
  private epoch: number = 0
  private controller: CustomDialogController | undefined = undefined

  aboutToAppear(): void {
    this.loadThreshold()
  }

  aboutToDisappear(): void {
    this.epoch++
    this.close()
  }

  private visibilityChanged(): void {
    if (!this.active) {
      this.close()
    }
  }

  private loadThreshold(): void {
    try {
      const context: common.Context | undefined = this.getUIContext().getHostContext()
      if (context === undefined) {
        return
      }
      this.prefs = preferences.getPreferencesSync(context, { name: FILE_NAME })
      const previous = this.prefs.getSync(THRESHOLD_KEY, 15)
      if (typeof previous === 'number') {
        this.threshold = clampThreshold(previous)
      }
    } catch {
      this.prefs = undefined
    }
  }

  private open(mode: string, target: string = ''): void {
    if (this.saving || this.controller !== undefined) {
      return
    }
    this.dialog = mode
    this.serviceEditing = true
    this.controller = new CustomDialogController({
      builder: ElectricityServiceDialog({
        kind: mode, target: target, initialThreshold: this.threshold,
        onClose: (): void => this.close(),
        onSave: (value: number): Promise<boolean> => this.saveThreshold(value)
      }),
      cancel: (): void => {
        this.controller = undefined
        this.dialog = ''
        this.serviceEditing = false
      },
      alignment: DialogAlignment.Center, autoCancel: true, customStyle: true
    })
    this.controller.open()
  }

  private close(): void {
    const controller = this.controller
    this.controller = undefined
    this.dialog = ''
    this.serviceEditing = false
    controller?.close()
  }

  private formReturn(): void {
    if (!this.active || this.dialog === '' || this.saving) {
      return
    }
    this.close()
    const revision = AppStorage.get<number>('nishiContinueTab') ?? 0
    AppStorage.setOrCreate<number>('nishiContinueTab', revision + 1)
  }

  private async saveThreshold(value: number): Promise<boolean> {
    const file = this.prefs
    if (this.saving || this.dialog !== 'threshold' || file === undefined) {
      return false
    }
    const previous = this.threshold
    const next = clampThreshold(value)
    const tick = this.epoch
    this.saving = true
    try {
      file.putSync(THRESHOLD_KEY, next)
      await file.flush()
      if (tick === this.epoch) {
        this.threshold = next
        return true
      }
      return false
    } catch {
      try {
        file.putSync(THRESHOLD_KEY, previous)
      } catch {}
      return false
    } finally {
      this.saving = false
    }
  }

  private stamp(): string {
    const date = this.snapshot?.fetchedAt ?? 0
    if (date <= 0) {
      return '从完美校园读取'
    }
    const time = new Date(date)
    return '更新于 ' + (time.getMonth() + 1).toString().padStart(2, '0') + '-' +
      time.getDate().toString().padStart(2, '0') + ' ' + time.getHours().toString().padStart(2, '0') +
      ':' + time.getMinutes().toString().padStart(2, '0')
  }

  @Builder
  private body(text: string) {
    Text(text).fontSize(13).lineHeight(19).fontColor($r('app.color.nishi_service_ink'))
  }

  @Builder
  private hint(text: string) {
    Text(text).fontSize(12).lineHeight(18).fontColor($r('app.color.nishi_service_gray'))
  }

  @Builder
  private link(text: string, usable: boolean, onTap: () => void) {
    Button(text, { type: ButtonType.Normal }).constraintSize({ minHeight: 48, minWidth: 48 })
      .padding({ left: 8, right: 8 }).fontSize(13).borderRadius(16)
      .fontColor($r('app.color.nishi_service_accent')).backgroundColor(Color.Transparent)
      .enabled(usable).onClick(onTap)
  }

  @Builder
  private roomCard(room: ElectricityRoom) {
    Column({ space: 4 }) {
      Row() {
        Text(room.name).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_service_ink')).layoutWeight(1)
        this.link('解绑', true, () => {
          this.open('unbind', room.name)
        })
      }.width('100%')
      if (room.remaining < this.threshold) {
        Text('低电量').fontSize(12).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_service_warning'))
      }
      Row({ space: 4 }) {
        Text(room.remaining.toFixed(2).replace(new RegExp('\\.?0+$'), '')).fontSize(38).fontWeight(FontWeight.Bold)
          .fontColor(room.remaining < this.threshold ? $r('app.color.nishi_service_warning') : $r('app.color.nishi_service_accent'))
        this.hint('度')
      }.alignItems(VerticalAlign.Bottom)
      Row() {
        Text('已用 ' + room.used.toString() + ' 度').fontSize(12).layoutWeight(1)
          .fontColor($r('app.color.nishi_service_gray'))
        this.hint(room.power)
      }.width('100%')
    }.width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(20)
    .backgroundColor($r('app.color.nishi_service_card'))
  }

  @Builder
  private thresholdCard() {
    Row({ space: 12 }) {
      Image($r('app.media.nishi_shell_notice')).width(22).height(22).accessibilityLevel('no')
      Column({ space: 4 }) {
        Text('低电量提醒').fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_service_ink'))
        Text('阈值 ' + this.threshold.toString() + ' 度 · 每天最多一次').fontSize(12)
          .fontColor($r('app.color.nishi_service_gray'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Button('设置', { type: ButtonType.Normal }).constraintSize({ minHeight: 44, minWidth: 68 })
        .fontSize(14).fontColor($r('app.color.nishi_service_accent')).borderRadius(18)
        .backgroundColor(Color.Transparent).border({ width: 1, color: $r('app.color.nishi_service_line') })
        .onClick(() => this.open('threshold'))
    }.width('100%').padding(16).borderRadius(20).backgroundColor($r('app.color.nishi_service_card'))
  }

  build() {
    Column({ space: 12 }) {
      Row() {
        Column({ space: 4 }) {
          Text('宿舍剩余电量').fontSize(24).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_service_ink'))
          Text(this.stamp()).fontSize(12).fontColor($r('app.color.nishi_service_gray'))
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        this.link('绑定房间', true, () => this.open('bind'))
        Button('↻', { type: ButtonType.Circle }).width(48).height(48).fontSize(22)
          .fontColor($r('app.color.nishi_service_accent')).backgroundColor(Color.Transparent)
          .accessibilityText('刷新电费').enabled(false)
      }.width('100%')
      if (this.snapshot === undefined) {
        Column({ space: 10 }) {
          this.body('教务系统未登录，请单独填写电费学号，或直接点击右上角「绑定房间」按楼栋查询')
          this.link('重新查询', false, () => {})
        }.width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(16)
        .backgroundColor($r('app.color.nishi_service_card'))
        Button('填写电费学号').width('100%').constraintSize({ minHeight: 44 })
          .fontColor($r('app.color.nishi_service_on_action')).backgroundColor($r('app.color.nishi_service_brand'))
          .onClick(() => this.open('account'))
      } else {
        ForEach(this.snapshot.rooms, (room: ElectricityRoom) => {
          this.roomCard(room)
        }, (room: ElectricityRoom) => room.name + ':' + room.remaining + ':' + room.used + ':' + room.power)
      }
      this.thresholdCard()
      if (this.snapshot?.offline === true) {
        this.hint('当前网络读取失败，显示最近一次缓存。')
      } else {
        this.hint('每天最多发送一次低电量提醒，可在系统设置中关闭通知。当前版本尚未接通。')
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
