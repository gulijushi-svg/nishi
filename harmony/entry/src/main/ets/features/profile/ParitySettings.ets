/** Local settings primitives from the Android 1.3.2 pages: section caption,
 * neutral grouped surface and a disclosure only when the row has an action. */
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
        Image(this.icon).width(21).height(21).objectFit(ImageFit.Contain)
          .fillColor(this.available ? $r('app.color.nishi_accent') : $r('app.color.nishi_muted'))
        Column({ space: 3 }) {
          Text(this.title).fontSize(15).fontWeight(FontWeight.Medium)
            .fontColor(this.available ? $r('app.color.nishi_text') : $r('app.color.nishi_muted'))
          if (this.subtitle !== '') {
            Text(this.subtitle).fontSize(13).fontColor($r('app.color.nishi_muted'))
          }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        if (this.available) {
          Text('›').fontSize(21).fontColor($r('app.color.nishi_muted')).accessibilityLevel('no')
        }
      }.width('100%').constraintSize({ minHeight: this.subtitle === '' ? 49 : 62 })
        .padding({ left: 14, right: 16, top: 8, bottom: 8 })
        .enabled(this.available)
        .onClick(() => { if (this.available) this.action() })
        .accessibilityGroup(true).accessibilityLevel('yes')
        .accessibilityText(this.title + (this.available ? '' : '，当前不可用') +
          (this.subtitle === '' ? '' : '，' + this.subtitle))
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
