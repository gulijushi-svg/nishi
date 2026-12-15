import { common } from '@kit.AbilityKit'
import { preferences } from '@kit.ArkData'
import { ElectricityServiceDialog } from './ElectricityServiceDialog'
import { ElectricityRoom, ElectricitySnapshot, clampThreshold } from './ServiceParityModel'
import { IOSIconBadge, IOSStatusPill } from '../../ui/ios/IOSVisuals'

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
  @State private selectedRoom: number = 0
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
      return '尚未读取电费数据'
    }
    const time = new Date(date)
    return '更新于 ' + (time.getMonth() + 1).toString().padStart(2, '0') + '-' +
      time.getDate().toString().padStart(2, '0') + ' ' + time.getHours().toString().padStart(2, '0') +
      ':' + time.getMinutes().toString().padStart(2, '0')
  }

  private roomIndex(total: number): number { return this.selectedRoom < total ? this.selectedRoom : 0 }

  private room(): ElectricityRoom | undefined {
    const rooms: ElectricityRoom[] = this.snapshot?.rooms ?? []
    if (rooms.length === 0) return undefined
    return rooms[this.roomIndex(rooms.length)]
  }

  private powerStatus(room: ElectricityRoom): string {
    if (room.power === '供电' || room.power === '正常供电') return '供电'
    if (room.power === '断电') return '断电'
    return '供电状态未核实'
  }

  @Builder
  private hint(text: string) {
    Text(text).fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
  }

  @Builder
  private refreshButton() {
    Button({ type: ButtonType.Normal }) {
      Image($r('app.media.nishi_ios_refresh')).width(20).height(20)
        .fillColor($r('app.color.nishi_ios_secondary')).accessibilityLevel('no')
    }.width(44).height(44).borderRadius(11).padding(0).backgroundColor($r('app.color.nishi_ios_surface'))
      .accessibilityText('刷新余电，当前不可用').enabled(false)
  }

  @Builder
  private roomCard(room: ElectricityRoom) {
    Column({ space: 14 }) {
      Row({ space: 12 }) {
        IOSIconBadge({ icon: $r('app.media.nishi_ios_bolt'), tint: $r('app.color.nishi_ios_orange'),
          back: $r('app.color.nishi_ios_orange_soft'), badgeSize: 42 })
        Column({ space: 4 }) {
          Text(room.name).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
          this.hint('剩余电量')
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        IOSStatusPill({ text: this.powerStatus(room),
          tint: this.powerStatus(room) === '供电' ? $r('app.color.nishi_ios_green') :
            (this.powerStatus(room) === '断电' ? $r('app.color.nishi_ios_red') : $r('app.color.nishi_ios_secondary')),
          back: this.powerStatus(room) === '供电' ? $r('app.color.nishi_ios_green_soft') :
            (this.powerStatus(room) === '断电' ? $r('app.color.nishi_ios_red_soft') : $r('app.color.nishi_ios_surface')) })
      }.width('100%').alignItems(VerticalAlign.Top)
      Row({ space: 4 }) {
        Text(room.remaining.toFixed(2).replace(/\.?0+$/, '')).fontSize(48).fontWeight(700)
          .fontColor($r('app.color.nishi_ios_ink'))
        Text('度').fontSize(19).fontWeight(600).fontColor($r('app.color.nishi_ios_secondary'))
      }.alignItems(VerticalAlign.Bottom)
      Row({ space: 8 }) {
        Column({ space: 4 }) {
          Text('已用 ' + room.used.toString() + ' 度').fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
          this.hint(this.stamp())
          if (room.remaining < this.threshold) {
            IOSStatusPill({ text: '低电量', tint: $r('app.color.nishi_ios_orange'),
              back: $r('app.color.nishi_ios_orange_soft') })
          }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        this.refreshButton()
      }.width('100%')
    }.width('100%').alignItems(HorizontalAlign.Start).padding(18).borderRadius(20)
      .backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private roomPicker(rooms: ElectricityRoom[]) {
    Scroll() {
      Row({ space: 8 }) {
        ForEach(rooms, (room: ElectricityRoom, index: number) => {
          Button(room.name, { type: ButtonType.Normal }).fontSize(13).fontWeight(600)
            .constraintSize({ minHeight: 44 }).borderRadius(22).padding({ left: 12, right: 12 })
            .fontColor($r('app.color.nishi_ios_ink')).backgroundColor(this.roomIndex(rooms.length) === index ?
              $r('app.color.nishi_ios_surface') : $r('app.color.nishi_ios_card'))
            .accessibilityText(room.name + (this.roomIndex(rooms.length) === index ? '，已选中' : ''))
            .onClick(() => { this.selectedRoom = index })
        }, (room: ElectricityRoom, index: number): string => index + ':' + room.name)
      }
    }.width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
  }

  @Builder
  private emptyField(label: string, kind: InputType) {
    TextInput({ placeholder: label }).type(kind).fontSize(15).width('100%').constraintSize({ minHeight: 50 })
      .padding({ left: 14, right: 14 }).borderRadius(12).backgroundColor($r('app.color.nishi_ios_surface'))
      .placeholderColor($r('app.color.nishi_ios_secondary')).accessibilityDescription('当前不可输入').enabled(false)
  }

  @Builder
  private searchDisabled(label: string) {
    Button(label, { type: ButtonType.Normal }).fontSize(15).constraintSize({ minHeight: 44 })
      .borderRadius(11).fontColor($r('app.color.nishi_ios_secondary')).backgroundColor($r('app.color.nishi_ios_surface'))
      .accessibilityDescription('当前不可用').enabled(false)
  }

  @Builder
  private cardTitle(label: string) {
    Text(label).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
  }

  @Builder
  private unbound() {
    Column({ space: 8 }) {
      Text('绑定宿舍电费').fontSize(20).fontWeight(700).fontColor($r('app.color.nishi_ios_ink'))
      this.hint('当前鸿蒙版未接通完美校园，不会收集户号或绑定宿舍。接通后可搜索楼栋并选择房间。')
    }.width('100%').alignItems(HorizontalAlign.Start).padding(18).borderRadius(20)
      .backgroundColor($r('app.color.nishi_ios_card'))
    Column({ space: 8 }) {
      this.cardTitle('户号')
      this.emptyField('学号或电费户号', InputType.Number)
      this.hint('户号为 4–32 位数字。搜索楼栋可不填，绑定房间时必填。')
      this.searchDisabled('查询已绑定房间')
      Button('查看电费学号填写方式').fontSize(13).constraintSize({ minHeight: 44 })
        .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
        .onClick(() => this.open('account'))
    }.width('100%').alignItems(HorizontalAlign.Start).padding(18).borderRadius(20)
      .backgroundColor($r('app.color.nishi_ios_card'))
    Column({ space: 8 }) {
      this.cardTitle('楼栋搜索')
      this.emptyField('例如怡馨3号楼、西区三号楼', InputType.Normal)
      this.searchDisabled('搜索楼栋')
    }.width('100%').alignItems(HorizontalAlign.Start).padding(18).borderRadius(20)
      .backgroundColor($r('app.color.nishi_ios_card'))
    Column({ space: 10 }) {
      this.cardTitle('搜索结果')
      this.hint('当前无法读取楼栋列表。')
      Button('查看绑定方式').fontSize(13).constraintSize({ minHeight: 44 })
        .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
        .onClick(() => this.open('bind'))
    }.width('100%').alignItems(HorizontalAlign.Start).padding(18).borderRadius(20)
      .backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private thresholdCard() {
    Row({ space: 12 }) {
      IOSIconBadge({ icon: $r('app.media.nishi_ios_notice'), tint: $r('app.color.nishi_ios_orange'),
        back: $r('app.color.nishi_ios_orange_soft'), badgeSize: 34 })
      Column({ space: 4 }) {
        this.cardTitle('低电量提醒')
        this.hint('本机阈值 ' + this.threshold.toString() + ' 度 · 暂不发送通知')
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Button('设置', { type: ButtonType.Normal }).constraintSize({ minHeight: 44, minWidth: 60 })
        .fontSize(15).fontColor($r('app.color.nishi_ios_accent_ink')).borderRadius(12)
        .backgroundColor($r('app.color.nishi_ios_accent_soft')).onClick(() => this.open('threshold'))
    }.width('100%').padding(16).borderRadius(20).backgroundColor($r('app.color.nishi_ios_card'))
  }

  build() {
    Column({ space: 16 }) {
      if (this.room() === undefined) {
        this.unbound()
      } else {
        this.roomCard(this.room()!)
        if ((this.snapshot?.rooms.length ?? 0) > 1) this.roomPicker(this.snapshot!.rooms)
        Column({ space: 4 }) {
          Row({ space: 8 }) {
            this.cardTitle('楼栋搜索与更换宿舍')
            Blank().layoutWeight(1)
            Image($r('app.media.nishi_ios_arrow')).width(14).height(14).accessibilityLevel('no')
          }.width('100%')
          this.hint('当前版本暂不可更换；可查看原有绑定方式。')
        }.width('100%').alignItems(HorizontalAlign.Start).padding(18).borderRadius(20)
          .backgroundColor($r('app.color.nishi_ios_card')).focusable(true).accessibilityGroup(true)
          .onClick(() => this.open('bind'))
        Button('查看解绑状态').fontSize(13).constraintSize({ minHeight: 44 }).backgroundColor(Color.Transparent)
          .fontColor($r('app.color.nishi_ios_secondary')).onClick(() => { const room = this.room(); if (room) this.open('unbind', room.name) })
      }
      this.thresholdCard()
      if (this.snapshot?.offline === true) this.hint('当前网络读取失败，显示最近一次缓存。')
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
