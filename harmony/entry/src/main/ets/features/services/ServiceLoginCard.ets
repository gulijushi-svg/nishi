@Component
export struct ServiceLoginCard {
  @Prop kind: string = 'water'
  @Prop showHeading: boolean = true

  @Builder
  private field(label: string, inputType: InputType) {
    TextInput({ placeholder: label })
      .type(inputType)
      .height(56)
      .width('100%')
      .padding({ left: 14, right: 14 })
      .fontSize(16)
      .borderRadius(10)
      .border({ width: 1, color: $r('app.color.nishi_service_line') })
      .backgroundColor($r('app.color.nishi_service_card'))
      .placeholderColor($r('app.color.nishi_service_gray'))
      .accessibilityText(label)
      .enabled(false)
  }

  @Builder
  private codeLine(label: string, action: string, inputType: InputType) {
    Row({ space: 8 }) {
      Column() { this.field(label, inputType) }.layoutWeight(1)
      Button(action, { type: ButtonType.Normal })
        .width(112).height(56).borderRadius(12).fontSize(12)
        .fontColor($r('app.color.nishi_service_accent')).backgroundColor(Color.Transparent)
        .enabled(false)
    }.width('100%')
  }

  build() {
    Column({ space: 12 }) {
      if (this.showHeading) {
        Column({ space: 6 }) {
          Text(this.kind === 'wash' ? '登录洗衣账户' : '登录喝水账户')
            .fontSize(21).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_service_ink'))
          Text(this.kind === 'wash' ? '使用手机号与短信验证码登录，首次登录会自动注册。' : '首次使用完成登录，之后即可直接接水')
            .fontSize(12).fontColor($r('app.color.nishi_service_gray'))
        }.width('100%').alignItems(HorizontalAlign.Start).padding({ bottom: 10 })
      }
      this.field('手机号', InputType.PhoneNumber)
      if (this.kind === 'water') {
        this.codeLine('图形验证码', '获取图形码', InputType.Normal)
      }
      this.codeLine('短信验证码', this.kind === 'wash' ? '获取验证码' : '发送验证码', InputType.Number)
      Button(this.kind === 'wash' ? '登录洗衣账户' : '登录喝水账户', { type: ButtonType.Normal })
        .width('100%').height(52).borderRadius(16).margin({ top: 10 })
        .fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_service_on_action'))
        .backgroundColor(this.kind === 'wash' ? $r('app.color.nishi_service_wash_action') : $r('app.color.nishi_service_brand'))
        .enabled(false)
      Text(this.kind === 'wash' ? '洗衣服务暂未开放，当前版本不发送验证码。' : '喝水服务暂未开放，配置完成后即可登录')
        .fontSize(12).fontColor($r('app.color.nishi_service_gray'))
    }.alignItems(HorizontalAlign.Start).width('100%').padding(20)
    .borderRadius(24).backgroundColor($r('app.color.nishi_service_card'))
  }
}
