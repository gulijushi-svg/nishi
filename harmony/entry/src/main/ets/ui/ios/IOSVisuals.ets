/** Grouped SwiftUI surface equivalents. HarmonyOS supplies fonts and safe areas. */
@Component
export struct IOSLargeTitle {
  @Prop title: string = ''

  build() {
    Text(this.title).fontSize(34).fontWeight(FontWeight.Bold)
      .fontColor($r('app.color.nishi_ios_ink')).width('100%')
      .accessibilityText(this.title)
  }
}

@Component
export struct IOSSectionHeader {
  @Prop title: string = ''
  @Prop accessory: string = ''
  @StorageProp('nishiFontScale') textScale: number = 1

  @Builder
  private start() {
    Text(this.title).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
      .accessibilityText(this.title)
  }

  @Builder
  private trailing() {
    Text(this.accessory).fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
  }

  build() {
    if (this.textScale >= 1.45) {
      Column({ space: 4 }) {
        this.start()
        if (this.accessory.length > 0) this.trailing()
      }.width('100%').alignItems(HorizontalAlign.Start)
    } else {
      Row({ space: 6 }) {
        this.start()
        Blank()
        if (this.accessory.length > 0) this.trailing()
      }.width('100%')
    }
  }
}

@Component
export struct IOSIconBadge {
  @Prop icon: Resource = $r('app.media.nishi_ios_calendar')
  @Prop back: ResourceColor = $r('app.color.nishi_ios_accent_soft')
  @Prop tint: ResourceColor = $r('app.color.nishi_ios_accent')
  @Prop badgeSize: number = 34

  build() {
    Stack() {
      // These glyphs are stroke outlines. Image.fillColor fills every closed outline into a
      // solid block; colorFilter recolours the existing stroke instead (applies to SVG strokes).
      Image(this.icon).width(this.badgeSize * 0.52).height(this.badgeSize * 0.52).colorFilter(this.tint)
    }
    .width(this.badgeSize).height(this.badgeSize).borderRadius(this.badgeSize * 0.28)
    .backgroundColor(this.back).accessibilityLevel('no')
  }
}

@Component
export struct IOSStatusPill {
  @Prop text: string = ''
  @Prop back: ResourceColor = $r('app.color.nishi_ios_accent_soft')
  @Prop tint: ResourceColor = $r('app.color.nishi_ios_accent_ink')

  build() {
    Text(this.text).fontSize(11).fontWeight(600).fontColor(this.tint)
      .padding({ left: 8, right: 8, top: 4, bottom: 4 })
      .borderRadius(12).backgroundColor(this.back)
  }
}

@Component
export struct IOSSettingRow {
  @Prop title: string = ''
  @Prop caption: string = ''
  @Prop status: string = ''
  @Prop icon: Resource = $r('app.media.nishi_ios_calendar')
  @Prop iconTint: ResourceColor = $r('app.color.nishi_ios_accent')
  @Prop iconBack: ResourceColor = $r('app.color.nishi_ios_accent_soft')
  @Prop badge: boolean = false
  @Prop destructive: boolean = false
  @Prop chevron: boolean = true
  @Prop interactive: boolean = true
  action: () => void = () => {}

  build() {
    Row({ space: 12 }) {
      IOSIconBadge({ icon: this.icon, tint: this.iconTint, back: this.iconBack, badgeSize: 30 })
      Column({ space: 2 }) {
        Text(this.title).fontSize(16).fontColor(this.destructive ? $r('app.color.nishi_ios_red') : $r('app.color.nishi_ios_ink'))
        if (this.caption.length > 0) {
          Text(this.caption).fontSize(11).minFontSize(10).maxFontSize(11).maxLines(this.badge ? 1 : 2)
            .textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('app.color.nishi_ios_secondary'))
        }
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      if (this.status.length > 0) {
        if (this.badge) {
          IOSStatusPill({ text: this.status, tint: this.status === '未登录' ? $r('app.color.nishi_ios_tertiary') :
            $r('app.color.nishi_ios_green'), back: this.status === '未登录' ? $r('app.color.nishi_ios_surface') :
            $r('app.color.nishi_ios_green_soft') })
        } else {
          Text(this.status).fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
        }
      }
      if (this.chevron) Image($r('app.media.nishi_ios_arrow')).width(13).height(13).accessibilityLevel('no')
    }
    .width('100%').constraintSize({ minHeight: 44 })
    .padding({ left: 15, right: 15, top: 5, bottom: 5 })
    .focusable(this.interactive).accessibilityGroup(true)
    .accessibilityText([this.title, this.caption, this.status].filter((label: string) => label.length > 0).join('，'))
    .onClick(() => { if (this.interactive) this.action() })
  }
}

/** Fixed compact SwiftUI-style navigation, separate from the scrolling page body. */
@Component
export struct IOSInlineNavigationBar {
  @Prop title: string = ''
  @Prop backLabel: string = '返回'
  @Prop showRefresh: boolean = false
  @Prop refreshing: boolean = false
  @Prop refreshReady: boolean = false
  @Prop refreshLabel: string = '刷新'
  onBack: () => void = () => {}
  onRefresh: () => void = () => {}

  build() {
    Stack({ alignContent: Alignment.Center }) {
      Text(this.title).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        .textAlign(TextAlign.Center).constraintSize({ maxWidth: '66%' })
        .padding({ top: 8, bottom: 8 }).accessibilityText(this.title)
      Row() {
        Button({ type: ButtonType.Circle }) {
          Image($r('app.media.nishi_ios_back')).width(21).height(21)
            .colorFilter($r('app.color.nishi_ios_accent_ink')).accessibilityLevel('no')
        }.width(44).height(44).padding(0).backgroundColor(Color.Transparent)
          .accessibilityText(this.backLabel).onClick(() => this.onBack())
        Blank().layoutWeight(1)
        if (this.showRefresh) {
          if (this.refreshing) {
            Stack() {
              LoadingProgress().width(21).height(21).color($r('app.color.nishi_ios_accent_ink'))
            }.width(44).height(44).accessibilityText('正在' + this.refreshLabel)
          } else {
            Button({ type: ButtonType.Circle }) {
              Image($r('app.media.nishi_ios_refresh')).width(20).height(20)
                .colorFilter(this.refreshReady ? $r('app.color.nishi_ios_accent_ink') : $r('app.color.nishi_ios_tertiary'))
                .accessibilityLevel('no')
            }.width(44).height(44).padding(0).backgroundColor(Color.Transparent)
              .accessibilityText(this.refreshLabel).enabled(this.refreshReady).onClick(() => this.onRefresh())
          }
        }
      }.width('100%').padding({ left: 5, right: 5 })
    }.width('100%').constraintSize({ minHeight: 44 }).backgroundColor($r('app.color.nishi_ios_canvas'))
  }
}
