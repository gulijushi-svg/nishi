import { demoCampus, demoElectricity } from './ServiceDemo'
import {
  ElectricityRoom, ElectricitySnapshot, electricityRoomId, formatElectricityRoomTitle, resolveElectricityRoom
} from './ServiceParityModel'
import { ElectricityArea, ElectricityZoneBuilding, electricityAccountNormalize, searchElectricity } from './ElectricityClient'
import {
  electricityAccount, electricityClient, electricityData, lookupElectricity, preferredElectricityRoomId,
  selectedElectricity, serviceError, serviceGeneration
} from './ServiceSession'
import { IOSIconBadge, IOSInlineNavigationBar, IOSStatusPill } from '../../ui/ios/IOSVisuals'

@Component
export struct ElectricityParity {
  @StorageProp('nishiDemoMode') @Watch('modeChanged') demo: boolean = false
  @StorageProp('nishiDemoCacheCleared') @Watch('syncSnapshot') demoCleared: boolean = false
  @Prop @Watch('visibilityChanged') active: boolean = true
  @StorageLink('nishiServiceEditing') serviceEditing: boolean = false
  @StorageProp('nishiServiceBack') @Watch('formReturn') serviceBack: number = 0
  @StorageProp('nishiCampusRevision') @Watch('syncSnapshot') revision: number = 0
  @StorageProp('nishiElectricityRoomId') @Watch('syncSnapshot') storedRoomId: string = ''
  @StorageProp('nishiStudentId') studentId: string = ''
  @State private snapshot: ElectricitySnapshot | undefined = undefined
  @State private selectedRoomId: string = ''
  @State private account: string = ''
  @State private query: string = ''
  @State private busy: boolean = false
  @State private message: string = ''
  @State private buildings: ElectricityZoneBuilding[] = []
  @State private building: ElectricityZoneBuilding = new ElectricityZoneBuilding()
  @State private floor: ElectricityArea = new ElectricityArea()
  @State private floors: ElectricityArea[] = []
  @State private rooms: ElectricityArea[] = []
  @State private sheet: boolean = false
  @State private level: number = 0
  private epoch: number = 0

  aboutToAppear(): void {
    this.account = this.demo ? '' : electricityAccount() || electricityAccountNormalize(this.studentId)
    this.syncSnapshot()
  }

  private modeChanged(): void {
    this.close()
    this.buildings = []
    this.floors = []
    this.rooms = []
    this.message = ''
    this.selectedRoomId = ''
    this.account = this.demo ? '' : electricityAccount() || electricityAccountNormalize(this.studentId)
    this.syncSnapshot()
  }

  private syncSnapshot(): void {
    if (this.demo) {
      this.snapshot = this.demoCleared ? undefined : demoElectricity()
      const preferred = this.selectedRoomId || demoCampus.electricityRoomId
      const resolved = resolveElectricityRoom(this.snapshot, preferred)
      this.selectedRoomId = resolved !== undefined ? electricityRoomId(resolved) : preferred
      return
    }
    this.snapshot = electricityData()
    if (!this.account) this.account = electricityAccount()
    const preferred = preferredElectricityRoomId() || this.selectedRoomId
    const resolved = resolveElectricityRoom(this.snapshot, preferred)
    this.selectedRoomId = resolved !== undefined ? electricityRoomId(resolved) : preferred
  }

  aboutToDisappear(): void {
    this.epoch++
    this.serviceEditing = false
  }

  private visibilityChanged(): void {
    if (!this.active) this.close()
  }

  private close(): void {
    this.epoch++
    this.busy = false
    this.sheet = false
    this.serviceEditing = false
    this.level = 0
    if (!this.demo) this.account = electricityAccount() || this.account
  }

  private formReturn(): void {
    if (!this.active || !this.sheet) return
    if (this.level === 2 || (this.level === 1 && this.room())) {
      this.epoch++
      this.busy = false
      this.message = ''
      this.level--
      return
    }
    this.close()
    const revision = AppStorage.get<number>('nishiContinueTab') ?? 0
    AppStorage.setOrCreate<number>('nishiContinueTab', revision + 1)
  }

  private async refresh(): Promise<void> {
    if (this.busy || this.demo) return
    const tick = ++this.epoch
    const target = this.sheet ? this.account : (electricityAccount() || this.account)
    this.message = ''
    this.busy = true
    try {
      const text = await lookupElectricity(target, this.selectedRoomId)
      if (tick !== this.epoch) return
      this.message = text
      this.syncSnapshot()
      if (this.sheet && this.room() && electricityAccount() === electricityAccountNormalize(target)) this.close()
    } catch (error) {
      if (tick === this.epoch) this.message = serviceError(error as Error)
    } finally {
      if (tick === this.epoch) this.busy = false
    }
  }

  private async search(): Promise<void> {
    if (this.busy || this.demo) return
    const tick = ++this.epoch
    this.message = ''
    this.busy = true
    this.buildings = []
    try {
      const data = await searchElectricity(electricityClient, this.account, this.query, () => tick === this.epoch)
      if (tick !== this.epoch) return
      this.buildings = data.buildings
      this.message = this.buildings.length === 0 ?
        (data.skippedZone ? '部分校区查询失败，没有匹配的楼栋' : '没有匹配的楼栋') :
        '找到 ' + this.buildings.length + ' 栋楼' + (data.skippedZone ? '，失败的校区已跳过' : '')
    } catch (error) {
      if (tick === this.epoch) this.message = serviceError(error as Error)
    } finally {
      if (tick === this.epoch) this.busy = false
    }
  }

  private openSelection(level: number): void {
    this.level = level
    this.serviceEditing = true
    this.sheet = true
    this.message = ''
  }

  private async loadOptions(level: number): Promise<void> {
    if (this.busy || this.demo) return
    const tick = ++this.epoch
    this.openSelection(level)
    this.busy = true
    const id = electricityAccountNormalize(this.account)
    const building = this.building.building
    try {
      if (level === 1) {
        this.floors = []
        const floors = await electricityClient.floors(id, building.id, building.command)
        if (tick !== this.epoch) return
        this.floors = floors
        if (floors.length === 0) this.message = '这栋楼没有返回楼层'
      } else {
        this.rooms = []
        const rooms = await electricityClient.rooms(id, this.floor.id, this.floor.command)
        if (tick !== this.epoch) return
        this.rooms = rooms
        if (rooms.length === 0) this.message = '这一层没有返回房间'
      }
    } catch (error) {
      if (tick === this.epoch) this.message = serviceError(error as Error)
    } finally { if (tick === this.epoch) this.busy = false }
  }

  private confirmRoom(room: ElectricityArea): void {
    if (this.busy || this.demo) return
    const account = electricityAccountNormalize(this.account)
    if (!account) { this.message = '请返回上一页填写 4–32 位数字户号'; return }
    const tick = this.epoch
    const generation = serviceGeneration('electricity')
    this.getUIContext().showAlertDialog({
      title: '绑定宿舍电费',
      message: this.building.zone.name + ' · ' + this.building.building.name + ' · ' + this.floor.name + ' · ' + room.name,
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: { value: '绑定', action: () => {
        if (this.active && !this.demo && tick === this.epoch && generation === serviceGeneration('electricity')) {
          this.bind(account, room)
        }
      } }
    })
  }

  private async bind(account: string, room: ElectricityArea): Promise<void> {
    const number = room.id > 0 ? room.id : Number(room.name.replace(/\D/g, ''))
    if (number <= 0) { this.message = '这个房间没有可用的房间号'; return }
    if (this.busy || this.demo) return
    const tick = ++this.epoch
    const generation = serviceGeneration('electricity')
    this.busy = true
    this.message = ''
    try {
      const result = await electricityClient.bindRoom(account, this.building.zone.id, this.building.building.id,
        this.floor.id, number, this.floor.command)
      if (tick !== this.epoch || generation !== serviceGeneration('electricity')) return
      if (result.kind !== 'success') {
        this.message = result.kind === 'failed' ? '绑定失败，请检查房间信息' : '未确认绑定结果，请先查询已绑定房间'
        return
      }
      const preferred = room.roomVerify.trim() !== '' ? room.roomVerify.trim() : result.roomName
      const text = await lookupElectricity(account, preferred)
      if (tick !== this.epoch) return
      this.syncSnapshot()
      this.message = '已绑定 ' + result.roomName + '。' + text
      this.close()
    } catch {
      if (tick === this.epoch) this.message = '未确认最新电表信息，请先查询已绑定房间'
    } finally { if (tick === this.epoch) this.busy = false }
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

  private room(): ElectricityRoom | undefined {
    return resolveElectricityRoom(this.snapshot, this.selectedRoomId)
  }

  private isRoomSelected(room: ElectricityRoom): boolean {
    const current = this.room()
    return current !== undefined && electricityRoomId(current) === electricityRoomId(room)
  }

  private selectRoom(room: ElectricityRoom): void {
    const id = electricityRoomId(room)
    this.selectedRoomId = id
    if (this.demo) demoCampus.electricityRoomId = id
    else selectedElectricity(room)
  }

  private powerStatus(room: ElectricityRoom): string {
    if (room.power === '供电' || room.power === '正常供电') return '供电'
    if (room.power === '断电') return '断电'
    return '供电状态未核实'
  }

  @Builder
  private refreshButton() {
    Button({ type: ButtonType.Normal }) {
      Image($r('app.media.nishi_ios_refresh')).width(20).height(20)
        .accessibilityLevel('no')
    }.width(44).height(44).borderRadius(11).padding(0).backgroundColor($r('app.color.nishi_ios_surface'))
      .accessibilityText('刷新余电').enabled(!this.busy && !this.demo).onClick(() => { this.refresh() })
  }

  @Builder
  private roomCard() {
    if (this.room() !== undefined) {
      Column({ space: 14 }) {
        Row({ space: 12 }) {
          IOSIconBadge({ icon: $r('app.media.nishi_ios_bolt'), tint: $r('app.color.nishi_ios_orange'),
            back: $r('app.color.nishi_ios_orange_soft'), badgeSize: 42 })
          Column({ space: 4 }) {
            Text(formatElectricityRoomTitle(this.room()!.name)).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
            Text('剩余电量').fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          IOSStatusPill({ text: this.powerStatus(this.room()!),
            tint: this.powerStatus(this.room()!) === '供电' ? $r('app.color.nishi_ios_green') :
              (this.powerStatus(this.room()!) === '断电' ? $r('app.color.nishi_ios_red') : $r('app.color.nishi_ios_secondary')),
            back: this.powerStatus(this.room()!) === '供电' ? $r('app.color.nishi_ios_green_soft') :
              (this.powerStatus(this.room()!) === '断电' ? $r('app.color.nishi_ios_red_soft') : $r('app.color.nishi_ios_surface')) })
        }.width('100%').alignItems(VerticalAlign.Top)
        Row({ space: 4 }) {
          Text(this.room()!.remaining.toFixed(2).replace(/\.?0+$/, '')).fontSize(48).fontWeight(700)
            .fontColor($r('app.color.nishi_ios_ink'))
          Text('度').fontSize(19).fontWeight(600).fontColor($r('app.color.nishi_ios_secondary'))
        }.alignItems(VerticalAlign.Bottom)
        Row({ space: 8 }) {
          Column({ space: 4 }) {
            Text('已用 ' + this.room()!.used.toString() + ' 度').fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
            Text(this.stamp()).fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          this.refreshButton()
        }.width('100%')
      }.width('100%').alignItems(HorizontalAlign.Start).padding(18).borderRadius(20)
        .backgroundColor($r('app.color.nishi_ios_card'))
    }
  }

  @Builder
  private roomPicker() {
    Scroll() {
      Row({ space: 8 }) {
        ForEach(this.snapshot?.rooms ?? [], (room: ElectricityRoom) => {
          Button(formatElectricityRoomTitle(room.name), { type: ButtonType.Normal }).fontSize(13).fontWeight(600)
            .constraintSize({ minHeight: 44 }).borderRadius(22).padding({ left: 12, right: 12 })
            .fontColor(this.isRoomSelected(room) ? $r('app.color.nishi_ios_ink') : $r('app.color.nishi_ios_secondary'))
            .backgroundColor(this.isRoomSelected(room) ? $r('app.color.nishi_ios_surface') : $r('app.color.nishi_ios_card'))
            .accessibilityText(formatElectricityRoomTitle(room.name) + (this.isRoomSelected(room) ? '，已选中' : ''))
            .onClick(() => { this.selectRoom(room) })
        }, (room: ElectricityRoom): string => electricityRoomId(room) + ':' + room.name + ':' +
          (this.isRoomSelected(room) ? '1' : '0'))
      }
    }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
  }

  @Builder
  private cardTitle(label: string) {
    Text(label).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
  }

  @Builder
  private unbound() {
    Column({ space: 8 }) {
      Text('绑定宿舍电费').fontSize(20).fontWeight(700).fontColor($r('app.color.nishi_ios_ink'))
      Text('搜索楼栋并选择房间。绑定后，这里会改成余电卡片。').fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
    }.width('100%').alignItems(HorizontalAlign.Start).padding(18).borderRadius(20)
      .backgroundColor($r('app.color.nishi_ios_card'))
    this.bindForm()
  }

  @Builder
  private bindForm() {
    if (this.message !== '') Text(this.message).fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
    Column({ space: 8 }) {
      this.cardTitle('户号')
      TextInput({ placeholder: '学号或电费户号', text: this.account }).type(InputType.Number).maxLength(32)
        .fontSize(16).fontColor($r('app.color.nishi_ios_ink')).width('100%').constraintSize({ minHeight: 50 })
        .padding({ left: 14, right: 14 }).borderRadius(12).backgroundColor($r('app.color.nishi_ios_surface'))
        .placeholderColor($r('app.color.nishi_ios_secondary')).enabled(!this.busy && !this.demo)
        .onChange((value: string) => { this.account = value.replace(/\D/g, '') })
      Text('户号为 4–32 位数字。搜索楼栋可以不填，绑定房间时必填。').fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
      Button(this.busy ? '正在查询' : '查询已绑定房间', { type: ButtonType.Normal })
        .constraintSize({ minHeight: 40 }).fontSize(16).borderRadius(10).fontColor($r('app.color.nishi_ios_accent_ink'))
        .backgroundColor($r('app.color.nishi_ios_accent_soft')).enabled(!this.busy && !this.demo)
        .onClick(() => { this.refresh() })
    }.width('100%').alignItems(HorizontalAlign.Start).padding(18).borderRadius(20)
      .backgroundColor($r('app.color.nishi_ios_card'))
    Column({ space: 8 }) {
      this.cardTitle('楼栋搜索')
      TextInput({ placeholder: '例如怡馨3号楼、西区三号楼', text: this.query }).maxLength(64)
        .fontSize(16).fontColor($r('app.color.nishi_ios_ink')).width('100%').constraintSize({ minHeight: 50 })
        .padding({ left: 14, right: 14 }).borderRadius(12).backgroundColor($r('app.color.nishi_ios_surface'))
        .placeholderColor($r('app.color.nishi_ios_secondary')).enabled(!this.busy && !this.demo).enterKeyType(EnterKeyType.Search)
        .onChange((value: string) => { this.query = value }).onSubmit(() => { this.search() })
      Button(this.busy ? '正在搜索' : '搜索楼栋', { type: ButtonType.Normal }).fontSize(16)
        .constraintSize({ minHeight: 40 }).borderRadius(10).fontColor(Color.White)
        .backgroundColor($r('app.color.nishi_ios_accent')).enabled(!this.busy && !this.demo).onClick(() => { this.search() })
    }.width('100%').alignItems(HorizontalAlign.Start).padding(18).borderRadius(20)
      .backgroundColor($r('app.color.nishi_ios_card'))
    Column({ space: 10 }) {
      Text(this.buildings.length ? '匹配楼栋 ' + this.buildings.length : '搜索结果')
        .fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
      if (!this.buildings.length) {
        Text('输入楼栋关键字后搜索。留空则列出当前校区的楼栋。').fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
      }
      ForEach(this.buildings, (item: ElectricityZoneBuilding) => {
        Row() {
          Column({ space: 3 }) {
            Text(item.building.name).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
            Text(item.zone.name).fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
          }.alignItems(HorizontalAlign.Start).layoutWeight(1)
          Image($r('app.media.nishi_ios_arrow')).width(14).height(14).accessibilityLevel('no')
        }.width('100%').constraintSize({ minHeight: 52 }).enabled(!this.busy && !this.demo)
          .onClick(() => { this.building = item; this.loadOptions(1) })
      }, (item: ElectricityZoneBuilding) => item.zone.id + '-' + item.building.id + '-' + item.building.command)
    }.width('100%').alignItems(HorizontalAlign.Start).padding(18).borderRadius(20)
      .backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private picker() {
    Column() {
      IOSInlineNavigationBar({ title: this.level === 0 ? '更换宿舍' : this.building.building.name,
        backLabel: '返回', onBack: () => this.formReturn() })
      Scroll() {
        Column({ space: 16 }) {
          if (this.level === 0) this.bindForm()
          else {
            Text(this.level === 1 ? this.building.zone.name : this.floor.name)
              .fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
            if (this.message) Text(this.message).fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
            if (this.busy) LoadingProgress().width(26).height(26)
            Column() {
              ForEach(this.level === 1 ? this.floors : this.rooms, (item: ElectricityArea) => {
                Row() {
                  Text(item.name).fontSize(17).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
                  if (this.level === 1) Image($r('app.media.nishi_ios_arrow')).width(14).height(14)
                  else Text('绑定').fontSize(15).fontWeight(600).fontColor($r('app.color.nishi_ios_accent_ink'))
                }.width('100%').padding(14).enabled(!this.busy && !this.demo).onClick(() => {
                  if (this.level === 1) { this.floor = item; this.loadOptions(2) }
                  else this.confirmRoom(item)
                })
                Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
              }, (item: ElectricityArea) => this.level + ':' + item.id + ':' + item.name + ':' + item.command + ':' + item.roomVerify)
            }.width('100%').borderRadius(18).backgroundColor($r('app.color.nishi_ios_card'))
          }
        }.width('100%').padding(16).alignItems(HorizontalAlign.Start)
      }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').layoutWeight(1).align(Alignment.Top)
    }.width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
  }

  build() {
    Column({ space: 16 }) {
      if (this.demo) Text('演示模式').fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
      if (this.room() === undefined) {
        this.unbound()
      } else {
        this.roomCard()
        if ((this.snapshot?.rooms.length ?? 0) > 1) this.roomPicker()
        Row() {
          Column({ space: 4 }) {
            Text('楼栋搜索与更换宿舍').fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
            Text('已绑定的宿舍留在上面，换绑从这里进入').fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          Image($r('app.media.nishi_ios_arrow')).width(14).height(14).accessibilityLevel('no')
        }.width('100%').padding(18).borderRadius(20).backgroundColor($r('app.color.nishi_ios_card'))
          .focusable(true).accessibilityGroup(true).enabled(!this.busy && !this.demo).onClick(() => this.openSelection(0))
        if (this.message && !this.sheet) Text(this.message).fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
        if (this.snapshot?.offline === true) {
          Text('当前网络读取失败，显示最近一次缓存。').fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
        }
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
      .bindSheet(this.sheet, this.picker(), { height: SheetSize.LARGE, showClose: false,
        backgroundColor: $r('app.color.nishi_ios_canvas'), onDisappear: () => this.close() })
  }
}
