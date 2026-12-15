/** Local settings primitives from the Android 1.3.2 pages: section caption,
 *  neutral grouped surface, blue leading icon, text and chevron. */
@Component
export struct ParitySettingsRow {
  @Prop title: string = ''
  @Prop subtitle: string = ''
  @Prop icon: Resource = $r('app.media.ni_study')
  @Prop divider: boolean = false
  @Prop available: boolean = true
  action: () => void = () => {}

  build() {
    Column() {
      Row({ space: 12 }) {
        Image(this.icon).width(21).height(21).fillColor($r('app.color.nishi_accent')).objectFit(ImageFit.Contain)
        Column({ space: 3 }) {
          Text(this.title).fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_text'))
          if (this.subtitle !== '') {
            Text(this.subtitle).fontSize(13).lineHeight(18).fontColor($r('app.color.nishi_muted'))
          }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        Text('›').fontSize(21).fontColor($r('app.color.nishi_muted'))
      }.width('100%').constraintSize({ minHeight: this.subtitle === '' ? 49 : 62 })
        .padding({ left: 14, right: 16, top: 8, bottom: 8 })
        .opacity(this.available ? 1 : 0.55)
        .onClick(() => { if (this.available) this.action() })
        .accessibilityGroup(true).accessibilityText(this.title + (this.subtitle === '' ? '' : '，' + this.subtitle))
      if (this.divider) {
        Divider().color($r('app.color.nishi_line')).margin({ left: 47, right: 14 })
      }
    }.width('100%')
  }
}

@Component
export struct ParityPageTitle {
  @Prop title: string = ''
  @Prop canBack: boolean = false
  back: () => void = () => {}

  build() {
    Row({ space: 6 }) {
      if (this.canBack) {
        Button('‹').width(42).height(45).borderRadius(12).fontSize(26)
          .backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_text'))
          .accessibilityText('返回').onClick(() => this.back())
      }
      Text(this.title).fontSize(this.canBack ? 21 : 28).fontWeight(FontWeight.Bold)
        .fontColor($r('app.color.nishi_text')).layoutWeight(1)
    }.width('100%').constraintSize({ minHeight: 42 }).alignItems(VerticalAlign.Center)
  }
}
