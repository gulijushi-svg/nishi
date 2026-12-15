import { ProviderTransport } from '../../core/net/TransportModel'
import { ElectricitySnapshot, WashSnapshot, serviceTab } from './ServiceParityModel'
import { ElectricityParity } from './ElectricityParity'
import { WashParity } from './WashParity'
import { WaterParity } from './WaterParity'

let lastServiceSubtab: string = 'water'

@Component
export struct ServicesPage {
  @Prop @Watch('destinationChanged') destination: string = ''
  @Prop embedded: boolean = false
  @Prop active: boolean = true
  @Prop sessionEpoch: number = 0
  // View dependencies correspond to existing provider sessions. They are not
  // populated by the default application without real, authorized integrations.
  waterTransport: ProviderTransport | undefined = undefined
  washSnapshot: WashSnapshot | undefined = undefined
  electricitySnapshot: ElectricitySnapshot | undefined = undefined
  @State private tab: string = 'water'
  @State private visible: boolean = false
  @StorageProp('nishiServiceEditing') serviceEditing: boolean = false
  private scroll: Scroller = new Scroller()

  aboutToAppear(): void {
    this.tab = this.destination === '' ? lastServiceSubtab : serviceTab(this.destination)
    if (!this.embedded) {
      lastServiceSubtab = this.tab
    }
  }

  private destinationChanged(): void {
    if (this.destination !== '') {
      this.select(serviceTab(this.destination))
    }
  }

  private select(next: string): void {
    if (next === this.tab || this.serviceEditing) {
      return
    }
    this.tab = next
    if (!this.embedded) {
      lastServiceSubtab = next
    }
    if (this.visible) {
      this.scroll.scrollEdge(Edge.Top)
    }
  }

  @Builder
  private switcher(title: string, id: string, icon: Resource) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 6 }) {
        Image(icon).width(18).height(18).accessibilityLevel('no')
        Text(title).fontSize(15).fontWeight(FontWeight.Medium)
          .fontColor(this.tab === id ? $r('app.color.nishi_service_ink') : $r('app.color.nishi_service_gray'))
      }.width('100%').justifyContent(FlexAlign.Center)
    }.layoutWeight(1).height(44).borderRadius(19)
    .backgroundColor(this.tab === id ? $r('app.color.nishi_service_card') : Color.Transparent)
    .accessibilityText(title + (this.tab === id ? '，已选择' : ''))
    .enabled(!this.serviceEditing).onClick(() => this.select(id))
  }

  build() {
    Column() {
      if (!this.embedded) {
        Text('校园服务').fontSize(34).fontWeight(FontWeight.Bold).letterSpacing(0.3)
          .fontColor($r('app.color.nishi_service_ink'))
          .padding({ left: 20, right: 20, top: 4, bottom: 4 })
        Row({ space: 3 }) {
          this.switcher('喝水', 'water', $r('app.media.nishi_shell_water'))
          this.switcher('洗衣', 'wash', $r('app.media.nishi_shell_wash'))
          this.switcher('电费', 'electricity', $r('app.media.nishi_shell_energy'))
        }.padding(3).borderRadius(22).backgroundColor($r('app.color.nishi_service_chip'))
        .margin({ left: 20, right: 20, top: 16, bottom: 10 })
      }
      Scroll(this.scroll) {
        Column() {
          if (this.tab === 'water') {
            WaterParity({ transport: this.waterTransport, sessionEpoch: this.sessionEpoch, active: this.active && this.visible })
          } else if (this.tab === 'wash') {
            WashParity({ snapshot: this.washSnapshot, active: this.active && this.visible })
          } else {
            ElectricityParity({ snapshot: this.electricitySnapshot, active: this.active && this.visible })
          }
        }.width('100%').alignItems(HorizontalAlign.Start)
        .padding({ left: 20, right: 20, top: 10, bottom: 20 })
      }.width('100%').layoutWeight(1).scrollBar(BarState.Auto)
    }.width('100%').height('100%').alignItems(HorizontalAlign.Start)
    .backgroundColor(this.embedded ? Color.Transparent : $r('app.color.nishi_service_page'))
    .onVisibleAreaChange([0, 1], (visible: boolean, ratio: number) => {
      this.visible = visible || ratio > 0
    })
  }
}
