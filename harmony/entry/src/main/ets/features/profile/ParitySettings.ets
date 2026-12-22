/** Local settings primitives from the Android 1.3.2 pages: section caption,
 * neutral grouped surface and a disclosure only when the row has an action. */
import { IOSInlineNavigationBar } from '../../ui/ios/IOSVisuals'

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
    // SwiftUI subpages use navigationBarTitleDisplayMode(.inline): small 17pt title
    // centred in the bar with only the back chevron at the left (never a big left title).
    if (this.canBack) {
      IOSInlineNavigationBar({ title: this.title, backLabel: '返回', onBack: () => this.back() })
    } else {
      Text(this.title).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        .textAlign(TextAlign.Center).width('100%').padding({ top: 8, bottom: 8 })
    }
  }
}
