/** Both the account picker and identity screen use the same selection treatment. */
@Component
export struct PickupPlatformTile {
  @Prop label: string = ''
  @Prop status: string = ''
  @Prop selected: boolean = false
  @Prop relogin: boolean = false
  @Prop disabled: boolean = false
  onSelect: () => void = () => {}

  build() {
    Button({ type: ButtonType.Normal }) {
      Column({ space: 3 }) {
        Text(this.label).fontSize(15).fontWeight(600).maxLines(1)
          .fontColor(this.selected ? Color.White : $r('app.color.nishi_ios_ink'))
        Text(this.status).fontSize(11).maxLines(1)
          .fontColor(this.selected ? '#F0F6FF' : (this.relogin ?
            $r('app.color.nishi_ios_red') : $r('app.color.nishi_ios_secondary')))
      }.width('100%').padding({ top: 10, bottom: 10 })
        .constraintSize({ minHeight: 60 }).justifyContent(FlexAlign.Center)
    }.width('100%').padding(0).borderRadius(14).focusable(true)
      .accessibilityGroup(true)
      .accessibilityText(this.label + '，' + this.status + (this.selected ? '，已选中' : ''))
      .backgroundColor(this.selected ? $r('app.color.nishi_ios_login_button') : $r('app.color.nishi_ios_card'))
      .enabled(!this.disabled).onClick(() => this.onSelect())
  }
}
