/** The same compact, bounded control is used for week counts and course ranges. */
@Component
export struct IOSScheduleStepper {
  @Prop label: string = ''
  @Prop value: number = 1
  @Prop minimum: number = 1
  @Prop maximum: number = 30
  onValue: (value: number) => void = () => {}

  @Builder
  private adjustment(delta: number) {
    Button(delta < 0 ? '−' : '+', { type: ButtonType.Normal })
      .width(47).height(34).padding(0).fontSize(21).fontWeight(500)
      .backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_ios_ink'))
      .enabled(delta < 0 ? this.value > this.minimum : this.value < this.maximum)
      .accessibilityText(this.label + (delta < 0 ? '，减少' : '，增加'))
      .onClick(() => this.onValue(Math.max(this.minimum, Math.min(this.maximum, this.value + delta))))
  }

  build() {
    Row({ space: 8 }) {
      Text(this.label).layoutWeight(1).fontSize(17).fontColor($r('app.color.nishi_ios_ink'))
      Row() {
        this.adjustment(-1)
        Divider().vertical(true).height(19).strokeWidth(1).color($r('app.color.nishi_ios_strong_line'))
        this.adjustment(1)
      }.backgroundColor($r('app.color.nishi_ios_surface')).borderRadius(8)
    }.width('100%').constraintSize({ minHeight: 48 }).padding({ left: 16, right: 16, top: 6, bottom: 6 })
  }
}
