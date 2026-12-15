/** Native iOS layout for WaterControlView/WashServiceView when campus sign-in is unavailable.
 * These disabled views never accept a phone number or codes or emulate a signed-in account. */
@Component
export struct ServiceLoginCard {
  @Prop kind: string = 'water'
  @Prop showHeading: boolean = true
  @StorageProp('nishiFontScale') private textScale: number = 1
  @State private availableWidth: number = 360

  private narrow(): boolean { return this.availableWidth < 264 || this.textScale >= 1.4 }

  @Builder
  private field(label: string, inputType: InputType) {
    TextInput({ placeholder: label }).type(inputType).width('100%').constraintSize({ minHeight: 52 })
      .padding({ left: 14, right: 14 }).fontSize(16).borderRadius(12)
      .backgroundColor($r('app.color.nishi_ios_surface')).placeholderColor($r('app.color.nishi_ios_secondary'))
      .accessibilityText(label + '，当前不可输入').enabled(false)
  }

  @Builder
  private unavailableCode(action: string, imageSlot: boolean) {
    Button({ type: ButtonType.Normal }) {
      Text(action).fontSize(13).fontWeight(600).width('100%').textAlign(TextAlign.Center)
        .fontColor($r('app.color.nishi_ios_secondary')).padding({ left: 6, right: 6, top: 6, bottom: 6 })
    }.width(this.narrow() ? '100%' : 112).constraintSize({ minHeight: 52 }).borderRadius(12).padding(0)
      .backgroundColor(imageSlot ? $r('app.color.nishi_ios_surface') : Color.Transparent)
      .accessibilityText(action + '，当前不可用').enabled(false)
  }

  @Builder
  private codeLine(label: string, action: string, inputType: InputType, imageSlot: boolean) {
    if (this.narrow()) {
      Column({ space: 6 }) {
        this.field(label, inputType)
        this.unavailableCode(action, imageSlot)
      }.width('100%')
    } else {
      Row({ space: 10 }) {
        Column() { this.field(label, inputType) }.layoutWeight(1)
        this.unavailableCode(action, imageSlot)
      }.width('100%')
    }
  }

  build() {
    Column({ space: 16 }) {
      if (this.showHeading) {
        Column({ space: 6 }) {
          Text(this.kind === 'wash' ? '登录洗衣账户' : '登录喝水账户')
            .fontSize(22).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
          Text(this.kind === 'wash' ? '使用手机号和短信验证码登录，扫码即可查看洗衣机与订单' : '首次使用完成登录，之后即可直接接水')
            .fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
        }.width('100%').alignItems(HorizontalAlign.Start)
      }
      Text(this.kind === 'wash' ? '当前鸿蒙版未接通洗衣登录，不会发送验证码。' : '当前鸿蒙版未接通喝水登录，不会发送验证码。')
        .width('100%').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
      this.field('手机号', InputType.PhoneNumber)
      if (this.kind === 'water') this.codeLine('图形验证码', '获取图形码', InputType.Normal, true)
      this.codeLine('短信验证码', '发送验证码', InputType.Number, false)
      Button({ type: ButtonType.Normal }) {
        Text(this.kind === 'wash' ? '登录洗衣账户' : '登录喝水账户')
          .width('100%').fontSize(16).fontWeight(600).textAlign(TextAlign.Center)
          .fontColor($r('app.color.nishi_ios_secondary')).padding({ top: 9, bottom: 9 })
      }.width('100%').constraintSize({ minHeight: 49 }).borderRadius(12)
        .backgroundColor($r('app.color.nishi_ios_surface')).accessibilityDescription('当前不可登录').enabled(false)
    }.alignItems(HorizontalAlign.Start).width('100%').padding(20)
      .borderRadius(22).backgroundColor($r('app.color.nishi_ios_card'))
      .onAreaChange((_before: Area, after: Area) => {
        const width: number = Number(after.width) - 40
        if (width > 0 && width !== this.availableWidth) this.availableWidth = width
      })
  }
}
