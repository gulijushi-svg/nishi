import { demoCampus, demoWater, demoWash, demoElectricity } from './ServiceDemo'
import {
  electricityAccount, electricityData, lookupElectricity, preferredElectricityRoomId, preferredWaterDevice,
  serviceActive, serviceGeneration, washClient, waterClient, withCampusAccount
} from './ServiceSession'
import { WaterWashError } from './WaterWashClient'
import {
  ElectricityRoom, ElectricitySnapshot, WashDevice, WashSnapshot, formatElectricityRoomTitle, resolveElectricityRoom,
  serviceTab
} from './ServiceParityModel'
import { ElectricityParity } from './ElectricityParity'
import { WashParity } from './WashParity'
import { WaterParity } from './WaterParity'
import { WaterDevice } from './WaterParityRead'
import { PickupPage } from './PickupPage'
import { IOSIconBadge, IOSInlineNavigationBar, IOSLargeTitle, IOSStatusPill } from '../../ui/ios/IOSVisuals'

/** SwiftUI ServicesEntryView order and visual structure. Detail components own all real service actions. */
@Component
export struct ServicesPage {
  @Prop @Watch('destinationChanged') destination: string = ''
  @Prop embedded: boolean = false
  @Prop @Watch('pageActive') active: boolean = true
  @StorageProp('nishiDemoMode') @Watch('modeChanged') demo: boolean = false
  @StorageProp('nishiDemoCacheCleared') @Watch('accountChanged') demoCleared: boolean = false
  @StorageProp('nishiCampusRevision') @Watch('accountChanged') revision: number = 0
  @StorageProp('nishiElectricityRoomId') @Watch('accountChanged') storedRoomId: string = ''
  @StorageProp('nishiWashConnected') washConnected: boolean = false
  @StorageProp('nishiWaterConnected') waterConnected: boolean = false
  @StorageProp('nishiPickupConnectedCount') private pickupConnected: number = 0
  @State private washSnapshot: WashSnapshot | undefined = undefined
  @State private electricitySnapshot: ElectricitySnapshot | undefined = undefined
  @State private selectedRoomId: string = ''
  @State private balance: string = ''
  @StorageProp('nishiServiceEditing') serviceEditing: boolean = false
  @StorageProp('nishiServiceBack') @Watch('requestBack') backSignal: number = 0
  @StorageProp('nishiServiceReset') @Watch('returnToHub') resetSignal: number = 0
  @StorageProp('nishiFontScale') textScale: number = 1
  @State private tab: string = ''
  @State private busy: boolean = false
  @State private problem: string = ''
  @State private water: WaterDevice[] = []
  @State private waterStatus: string = ''
  @State private visible: boolean = false
  private alive: boolean = false
  private request: number = 0
  private scroll: Scroller = new Scroller()

  aboutToAppear(): void {
    this.alive = true
    this.tab = this.destination === '' ? (this.embedded ? 'water' : '') : serviceTab(this.destination)
    this.publishNested()
    this.accountChanged()
  }

  aboutToDisappear(): void {
    this.alive = false
    this.request++
    AppStorage.setOrCreate<boolean>('nishiServiceNested', false)
  }

  private publishNested(): void {
    AppStorage.setOrCreate<boolean>('nishiServiceNested', this.alive && this.active && !this.embedded && this.tab !== '')
  }

  private pageActive(): void {
    this.publishNested()
    if (this.active && this.tab === '' && this.alive) this.refreshSummaries(false)
  }

  private modeChanged(): void {
    this.request++
    this.busy = false
    this.problem = ''
    this.water = []
    this.waterStatus = ''
    this.washSnapshot = undefined
    this.balance = ''
    this.accountChanged()
  }

  private accountChanged(): void {
    this.electricitySnapshot = this.demo ? (this.demoCleared ? undefined : demoElectricity()) : electricityData()
    this.selectedRoomId = this.demo ? demoCampus.electricityRoomId : preferredElectricityRoomId()
    if (!this.washConnected && !this.demo) {
      this.washSnapshot = undefined
      this.balance = ''
    }
    if (!this.waterConnected && !this.demo) { this.water = []; this.waterStatus = '' }
    if (!this.busy) this.pageActive()
  }

  private destinationChanged(): void {
    if (this.destination !== '') this.select(serviceTab(this.destination))
  }

  private requestBack(): void {
    if (!this.active || this.serviceEditing || this.embedded || this.tab === '') return
    this.select('')
  }

  private returnToHub(): void {
    if (!this.alive || !this.active || this.embedded || this.serviceEditing) return
    if (this.tab !== '') this.select('')
    else if ((this.scroll.currentOffset()?.yOffset ?? 0) > 0) this.scroll.scrollEdge(Edge.Top)
  }

  private backTapped(): void {
    if (this.serviceEditing) {
      AppStorage.setOrCreate<number>('nishiServiceBack', (AppStorage.get<number>('nishiServiceBack') ?? 0) + 1)
    } else {
      this.requestBack()
    }
  }

  private select(next: string): void {
    if (next === this.tab || this.serviceEditing) return
    this.tab = next
    this.publishNested()
    if (next === '') this.pageActive()
  }

  private async refreshSummaries(manual: boolean = true): Promise<void> {
    if (this.busy || !this.alive || !this.active) return
    if (this.demo) {
      this.electricitySnapshot = this.demoCleared ? undefined : demoElectricity()
      this.selectedRoomId = demoCampus.electricityRoomId
      this.water = demoWater()
      this.waterStatus = '可用'
      this.washSnapshot = demoWash()
      this.balance = '28.50'
      this.problem = ''
      return
    }
    const tick = ++this.request
    const isCurrent = (): boolean => this.alive && tick === this.request && !this.demo
    this.busy = true
    this.problem = ''
    const issues: string[] = []
    try {
      if (manual && electricityAccount()) {
        try {
          await lookupElectricity(electricityAccount(), preferredElectricityRoomId())
          if (isCurrent()) {
            this.electricitySnapshot = electricityData()
            this.selectedRoomId = preferredElectricityRoomId()
          }
        } catch (error) {
          if ((error as Error)?.message !== 'ACCOUNT_CHANGED' && (error as Error)?.message !== 'DEMO_MODE') {
            issues.push('电费')
          }
        }
      }
      if (!isCurrent()) return
      if (serviceActive('water')) {
        const waterGen = serviceGeneration('water')
        try {
          const devices = await withCampusAccount('water', (token: string) => waterClient.fetchDevices(token))
          if (isCurrent() && serviceGeneration('water') === waterGen) {
            this.water = devices.map(device => new WaterDevice(device.id, device.name))
            this.waterStatus = '待刷新'
            const selected = this.preferredDevice()
            if (selected) {
              const status = await withCampusAccount('water', (token: string) => waterClient.deviceStatus(token, selected.id))
              if (isCurrent() && serviceGeneration('water') === waterGen) {
                this.waterStatus = status.available ? '可用' : status.offline ? '离线' : status.disabled ? '停用' : '使用中'
              }
            }
          }
        } catch (error) {
          if ((error as Error)?.message !== 'ACCOUNT_CHANGED' && (error as Error)?.message !== 'DEMO_MODE') {
            issues.push('喝水')
          }
        }
      }
      if (!isCurrent()) return
      if (serviceActive('wash')) {
        const washGen = serviceGeneration('wash')
        try {
          let nextBalance = ''
          try {
            const user = await withCampusAccount('wash', (token: string) => washClient.validateSession(token))
            if (isCurrent() && serviceGeneration('wash') === washGen) nextBalance = user.balance
          } catch (error) {
            if ((error as Error)?.message === 'ACCOUNT_CHANGED' || (error as Error)?.message === 'DEMO_MODE' ||
              (error instanceof WaterWashError && error.kind === 'session')) {
              throw error as Error
            }
          }
          if (isCurrent() && serviceGeneration('wash') === washGen) {
            const devices = await withCampusAccount('wash', (token: string) => washClient.latestUsed(token))
            if (isCurrent() && serviceGeneration('wash') === washGen) {
              this.balance = nextBalance
              const snapshot = new WashSnapshot()
              snapshot.devices = devices.map(device => {
                const item = new WashDevice()
                item.goodsId = device.goodsId
                item.goodsName = device.goodsName
                item.workStatus = device.workStatus
                return item
              })
              this.washSnapshot = snapshot
            }
          }
        } catch (error) {
          if ((error as Error)?.message !== 'ACCOUNT_CHANGED' && (error as Error)?.message !== 'DEMO_MODE') {
            issues.push('洗衣')
          }
        }
      }
    } finally {
      if (this.alive && tick === this.request) {
        this.busy = false
        if (!this.demo) {
          this.problem = issues.length ? issues.join('、') + '暂时无法刷新，请稍后再试。' : ''
        }
      }
    }
  }

  private preferredDevice(): WaterDevice | undefined {
    const id = this.demo ? demoCampus.selected : preferredWaterDevice()
    return this.water.find((row: WaterDevice): boolean => row.id === id) ?? this.water[0]
  }

  private title(id: string): string {
    if (id === 'electricity') return '宿舍电费'
    if (id === 'water') return '校园饮水'
    return '校园洗衣'
  }

  private room(): ElectricityRoom | undefined {
    return resolveElectricityRoom(this.electricitySnapshot, this.selectedRoomId)
  }

  private machine(): WashDevice | undefined {
    return this.washSnapshot?.devices[0]
  }

  private caption(id: string): string {
    if (id === 'electricity') return this.room() === undefined ? '搜索楼栋并绑定房间' :
      (this.electricitySnapshot?.offline === true ? '宿舍余电 · 缓存' : '宿舍余电')
    if (id === 'water') return this.water.length === 0 ? '短信登录后绑定饮水机' : '常用饮水设备'
    if (this.balance !== '') return '余额 ' + this.balance + ' 元'
    return this.machine() === undefined ? '短信登录后扫码洗衣' : '最近使用的洗衣机'
  }

  private primary(id: string): string {
    if (id === 'electricity') {
      const expected = this.room()?.name
      return expected === undefined ? '尚未绑定宿舍' : formatElectricityRoomTitle(expected)
    }
    if (id === 'water') return this.preferredDevice()?.name ?? '尚未绑定饮水机'
    return this.machine()?.goodsName ?? (this.washConnected ? '暂无最近使用的洗衣机' : '尚未登录洗衣账户')
  }

  private status(id: string): string {
    if (id === 'water') return this.water.length === 0 ? '去绑定' : this.waterStatus
    if (id === 'electricity') {
      const room = this.room()
      if (room === undefined) return '去绑定'
      if (this.electricitySnapshot?.offline === true) return '缓存'
      if (room.power === '供电' || room.power === '正常供电') return '供电'
      return room.power === '断电' ? '断电' : '状态待刷新'
    }
    const device = this.machine()
    if (device === undefined) return this.washConnected ? '查看设备' : '去登录'
    if (device.runningUntil > Date.now()) return '使用中'
    return device.workStatus === 10 ? '空闲' : '使用中'
  }

  private remaining(id: string): string {
    if (id !== 'electricity') return ''
    const room = this.room()
    return room === undefined || !Number.isFinite(room.remaining) ? '' : room.remaining.toFixed(1) + ' 度'
  }

  @Builder
  private serviceCard(id: string, icon: Resource, ink: ResourceColor, back: ResourceColor) {
    Column({ space: 12 }) {
      Row({ space: 12 }) {
        IOSIconBadge({ icon: icon, tint: ink, back: back, badgeSize: 42 })
        Column({ space: 2 }) {
          Text(this.title(id)).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
          Text(this.caption(id)).fontSize(12).fontColor($r('app.color.nishi_ios_secondary')).maxLines(2)
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        Image($r('app.media.nishi_ios_arrow')).width(13).height(13).accessibilityLevel('no')
      }.width('100%')
      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
      if (this.textScale >= 1.4) {
        Column({ space: 6 }) {
          Text(this.primary(id)).fontSize(15).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
          this.serviceValue(id, ink)
        }.width('100%').alignItems(HorizontalAlign.Start)
      } else {
        Row({ space: 8 }) {
          Text(this.primary(id)).fontSize(15).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
            .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          this.serviceValue(id, ink)
        }.width('100%').constraintSize({ minHeight: 34 })
      }
    }.width('100%').constraintSize({ minHeight: 124 }).alignItems(HorizontalAlign.Start)
      .padding(18).borderRadius(20).backgroundColor($r('app.color.nishi_ios_card'))
      .focusable(true).accessibilityGroup(true)
      .accessibilityText([this.title(id), this.caption(id), this.primary(id), this.remaining(id), this.status(id)]
        .filter((text: string) => text.length > 0).join('，'))
      .onClick(() => this.select(id))
  }

  @Builder
  private serviceValue(id: string, ink: ResourceColor) {
    Row({ space: 8 }) {
      if (this.remaining(id).length > 0) Text(this.remaining(id)).fontSize(17).fontWeight(FontWeight.Bold).fontColor(ink)
      IOSStatusPill({
        text: this.status(id),
        tint: ['空闲', '供电', '可用'].includes(this.status(id)) ? $r('app.color.nishi_ios_green') :
          (this.status(id) === '断电' ? $r('app.color.nishi_ios_red') : ink),
        back: ['空闲', '供电', '可用'].includes(this.status(id)) ? $r('app.color.nishi_ios_green_soft') :
          (this.status(id) === '断电' ? $r('app.color.nishi_ios_red_soft') : $r('app.color.nishi_ios_surface'))
      })
    }
  }

  @Builder
  private hub() {
    Scroll(this.scroll) {
      Column({ space: 16 }) {
        Row() {
          Blank().layoutWeight(1)
          Row() {
            if (this.demo) Text('演示').fontSize(12).fontWeight(600).fontColor($r('app.color.nishi_ios_indigo'))
              .padding({ left: 14, right: 6 })
          Stack() {
            if (this.busy) LoadingProgress().width(19).height(19)
            else Image($r('app.media.nishi_ios_refresh')).width(22).height(22).accessibilityLevel('no')
          }.width(45).height(45)
          }.borderRadius(23).backgroundColor($r('app.color.nishi_ios_card'))
            .enabled(!this.busy)
            .accessibilityText(this.busy ? '正在刷新校园服务' : '刷新校园服务')
            .onClick(() => { this.refreshSummaries() })
        }.width('100%')
        IOSLargeTitle({ title: '校园服务' })
        this.serviceCard('electricity', $r('app.media.nishi_ios_bolt'), $r('app.color.nishi_ios_orange'),
          $r('app.color.nishi_ios_orange_soft'))
        this.serviceCard('water', $r('app.media.nishi_ios_water'), $r('app.color.nishi_ios_teal'),
          $r('app.color.nishi_ios_teal_soft'))
        this.serviceCard('wash', $r('app.media.nishi_ios_wash'), $r('app.color.nishi_ios_accent'),
          $r('app.color.nishi_ios_accent_soft'))
        this.pickupCard()
        if (this.problem.length > 0) Text(this.problem).fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
      }.width('100%').constraintSize({ maxWidth: 650 }).alignItems(HorizontalAlign.Start)
        .padding({ left: 16, right: 16, top: 5, bottom: 28 })
    }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').height('100%').align(Alignment.Top).scrollBar(BarState.Off)
  }

  @Builder
  private pickupCard() {
    Column({ space: 12 }) {
      Row({ space: 12 }) {
        IOSIconBadge({ icon: $r('app.media.nishi_ios_parcel'), tint: $r('app.color.nishi_ios_indigo'),
          back: $r('app.color.nishi_ios_indigo_soft'), badgeSize: 42 })
        Column({ space: 2 }) {
          Text('快递取件').fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
          Text('顺丰、淘宝、菜鸟、拼多多').fontSize(12).fontColor($r('app.color.nishi_ios_secondary')).maxLines(2)
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        Image($r('app.media.nishi_ios_arrow')).width(13).height(13).accessibilityLevel('no')
      }.width('100%')
      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
      Row({ space: 8 }) {
        Text(this.pickupConnected > 0 ? '已连接 ' + this.pickupConnected.toString() + ' 个平台' : '包裹动态与身份码')
          .fontSize(15).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
          .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        IOSStatusPill({ text: '去取件', tint: $r('app.color.nishi_ios_indigo'),
          back: $r('app.color.nishi_ios_indigo_soft') })
      }.width('100%').constraintSize({ minHeight: 34 })
    }.width('100%').constraintSize({ minHeight: 124 }).alignItems(HorizontalAlign.Start)
      .padding(18).borderRadius(20).backgroundColor($r('app.color.nishi_ios_card'))
      .focusable(true).accessibilityGroup(true).accessibilityText('快递取件，顺丰、淘宝、菜鸟、拼多多，包裹动态与身份码，去取件')
      .onClick(() => this.select('pickup'))
  }

  /** The pushed screen uses the original iOS destination, not the longer hub card name. */
  private detailTitle(): string {
    if (this.tab === 'water') return '喝水'
    if (this.tab === 'wash') return '洗衣'
    if (this.tab === 'pickup') return '快递'
    return '宿舍电费'
  }

  @Builder
  private detail() {
    Column() {
      if (!this.embedded) {
        IOSInlineNavigationBar({ title: this.detailTitle(), backLabel: '返回校园服务',
          onBack: () => this.backTapped() })
      }
      if (this.tab === 'pickup') {
        PickupPage({ active: this.active && this.visible }).width('100%').layoutWeight(1)
      } else {
        Scroll() {
          Column() {
            if (this.tab === 'water') {
              WaterParity({ active: this.active && this.visible })
            } else if (this.tab === 'wash') {
              WashParity({ active: this.active && this.visible })
            } else {
              ElectricityParity({ active: this.active && this.visible })
            }
          }.width('100%').constraintSize({ maxWidth: 650 }).alignItems(HorizontalAlign.Start)
            .padding({ left: 16, right: 16, top: 8, bottom: 28 })
        }
        .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').layoutWeight(1)
        .align(Alignment.Top).scrollBar(BarState.Off)
      }
    }.width('100%').height('100%')
  }

  build() {
    Column() {
      if (this.tab === '') this.hub()
      else this.detail()
    }.width('100%').height('100%')
      .backgroundColor(this.embedded ? Color.Transparent : $r('app.color.nishi_ios_canvas'))
      .onVisibleAreaChange([0, 1], (visible: boolean, ratio: number) => { this.visible = visible || ratio > 0 })
  }
}
