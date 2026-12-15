import { ProviderTransport } from '../../core/net/TransportModel'
import { ElectricityRoom, ElectricitySnapshot, WashDevice, WashSnapshot, serviceTab } from './ServiceParityModel'
import { ElectricityParity } from './ElectricityParity'
import { WashParity } from './WashParity'
import { WaterParity } from './WaterParity'
import { WaterDevice, loadWaterDevices } from './WaterParityRead'
import { IOSIconBadge, IOSLargeTitle, IOSStatusPill } from '../../ui/ios/IOSVisuals'

/** SwiftUI ServicesEntryView order and visual structure. Detail components own all real service actions. */
@Component
export struct ServicesPage {
  @Prop @Watch('destinationChanged') destination: string = ''
  @Prop embedded: boolean = false
  @Prop @Watch('pageActive') active: boolean = true
  @Prop @Watch('accountChanged') sessionEpoch: number = 0
  waterTransport: ProviderTransport | undefined = undefined
  washSnapshot: WashSnapshot | undefined = undefined
  electricitySnapshot: ElectricitySnapshot | undefined = undefined
  onRefresh: (() => Promise<void>) | undefined = undefined
  @StorageProp('nishiServiceEditing') serviceEditing: boolean = false
  @StorageProp('nishiServiceBack') @Watch('requestBack') backSignal: number = 0
  @StorageProp('nishiFontScale') textScale: number = 1
  @State private tab: string = ''
  @State private busy: boolean = false
  @State private problem: string = ''
  @State private water: WaterDevice[] = []
  @State private visible: boolean = false
  private alive: boolean = false
  private request: number = 0
  private scroll: Scroller = new Scroller()

  aboutToAppear(): void {
    this.alive = true
    this.tab = this.destination === '' ? (this.embedded ? 'water' : '') : serviceTab(this.destination)
    this.publishNested()
    this.pageActive()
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
    if (this.active && this.tab === '' && this.water.length === 0 && this.alive) this.refreshSummaries()
  }

  private accountChanged(): void {
    this.request++
    this.water = []
    this.busy = false
    this.problem = ''
    this.pageActive()
  }

  private destinationChanged(): void {
    if (this.destination !== '') this.select(serviceTab(this.destination))
  }

  private requestBack(): void {
    if (!this.active || this.serviceEditing || this.embedded || this.tab === '') return
    this.select('')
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
    this.scroll.scrollEdge(Edge.Top)
  }

  private async refreshSummaries(): Promise<void> {
    if (this.busy || !this.alive || !this.active || (this.waterTransport === undefined && this.onRefresh === undefined)) return
    const token = ++this.request
    const epoch = this.sessionEpoch
    this.busy = true
    this.problem = ''
    try {
      if (this.onRefresh !== undefined) await this.onRefresh()
      if (this.waterTransport !== undefined) {
        const rows = await loadWaterDevices(this.waterTransport)
        if (token === this.request && epoch === this.sessionEpoch && this.alive) this.water = rows
      }
    } catch {
      if (token === this.request && this.alive) {
        this.water = []
        this.problem = '校园服务暂时无法刷新，请稍后再试。'
      }
    } finally {
      if (token === this.request && this.alive) this.busy = false
    }
  }

  private title(id: string): string {
    if (id === 'electricity') return '宿舍电费'
    if (id === 'water') return '校园饮水'
    return '校园洗衣'
  }

  private room(): ElectricityRoom | undefined {
    return this.electricitySnapshot?.rooms[0]
  }

  private machine(): WashDevice | undefined {
    return this.washSnapshot?.devices[0]
  }

  private caption(id: string): string {
    if (id === 'electricity') return this.room() === undefined ? '搜索楼栋并绑定房间' :
      (this.electricitySnapshot?.offline === true ? '宿舍余电 · 缓存' : '宿舍余电')
    if (id === 'water') return this.water.length === 0 ? '短信登录后绑定饮水机' : '常用饮水设备'
    return this.machine() === undefined ? '短信登录后扫码洗衣' : '最近使用的洗衣机'
  }

  private primary(id: string): string {
    if (id === 'electricity') {
      const expected = this.room()?.name
      return expected === undefined ? '尚未绑定宿舍' :
        expected.trim().replace(/房间$/, '').split('_').filter((part: string) => part.trim().length > 0).join(' · ')
    }
    if (id === 'water') return this.water.length === 0 ? '尚未绑定饮水机' : this.water[0].name
    return this.machine()?.goodsName ?? '尚未登录洗衣账户'
  }

  private status(id: string): string {
    if (id === 'water') return this.water.length === 0 ? '去绑定' : '查看设备'
    if (id === 'electricity') {
      const room = this.room()
      if (room === undefined) return '去绑定'
      if (this.electricitySnapshot?.offline === true) return '缓存'
      return room.power === '供电' || room.power === '断电' ? room.power : '状态待刷新'
    }
    const device = this.machine()
    if (device === undefined) return '去登录'
    if (device.runningUntil > Date.now()) return '使用中'
    return device.workStatus === 10 ? '空闲' : '查看设备'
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
        tint: this.status(id) === '空闲' || this.status(id) === '供电' ? $r('app.color.nishi_ios_green') : ink,
        back: this.status(id) === '空闲' || this.status(id) === '供电' ? $r('app.color.nishi_ios_green_soft') :
          $r('app.color.nishi_ios_surface')
      })
    }
  }

  @Builder
  private hub() {
    Scroll(this.scroll) {
      Column({ space: 16 }) {
        Row() {
          Blank().layoutWeight(1)
          Stack() {
            if (this.busy) LoadingProgress().width(19).height(19)
            else Image($r('app.media.nishi_ios_refresh')).width(22).height(22).accessibilityLevel('no')
          }.width(45).height(45).borderRadius(23).backgroundColor($r('app.color.nishi_ios_card'))
            .enabled(!this.busy && (this.waterTransport !== undefined || this.onRefresh !== undefined))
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
        if (this.problem.length > 0) Text(this.problem).fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
      }.width('100%').constraintSize({ maxWidth: 650 }).alignItems(HorizontalAlign.Start)
        .padding({ left: 16, right: 16, top: 5, bottom: 28 })
    }.width('100%').height('100%').align(Alignment.Top).scrollBar(BarState.Off)
  }

  @Builder
  private detail() {
    Column() {
      if (!this.embedded) {
        Stack({ alignContent: Alignment.Center }) {
          Text(this.title(this.tab)).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
          Row() {
            Stack() {
              Image($r('app.media.nishi_ios_back')).width(21).height(21).accessibilityLevel('no')
            }.width(48).height(48).focusable(true).accessibilityText('返回校园服务')
              .onClick(() => this.backTapped())
            Blank().layoutWeight(1)
          }.width('100%')
        }.width('100%').padding({ left: 8, right: 8 })
      }
      Scroll() {
        Column() {
          if (this.tab === 'water') {
            WaterParity({ transport: this.waterTransport, sessionEpoch: this.sessionEpoch, active: this.active && this.visible })
          } else if (this.tab === 'wash') {
            WashParity({ snapshot: this.washSnapshot, active: this.active && this.visible })
          } else {
            ElectricityParity({ snapshot: this.electricitySnapshot, active: this.active && this.visible })
          }
        }.width('100%').constraintSize({ maxWidth: 650 }).alignItems(HorizontalAlign.Start)
          .padding({ left: 16, right: 16, top: 8, bottom: 28 })
      }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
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
