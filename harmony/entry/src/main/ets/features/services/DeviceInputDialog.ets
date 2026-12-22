@CustomDialog
export struct DeviceInputDialog {
  controller?: CustomDialogController
  kind: string = 'water'
  onClose: () => void = () => {}
  onSubmit: (value: string) => void = () => {}
  @State private input: string = ''

  @Builder
  private header() {
    Stack({ alignContent: Alignment.Center }) {
      Text('手动输入').fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        .constraintSize({ maxWidth: '65%' }).textAlign(TextAlign.Center).padding({ top: 8, bottom: 8 })
      Row() {
        Button('关闭', { type: ButtonType.Normal }).constraintSize({ minWidth: 52, minHeight: 44 })
          .fontSize(15).backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_ios_accent_ink'))
          .onClick(() => this.onClose())
        Blank().layoutWeight(1)
      }.width('100%').padding({ left: 4, right: 4 })
    }.width('100%').constraintSize({ minHeight: 44 })
  }

  build() {
    Column({ space: 4 }) {
      Blank().width(34).height(5).borderRadius(3).margin({ top: 8 })
        .backgroundColor($r('app.color.nishi_ios_strong_line')).accessibilityLevel('no')
      this.header()
      Column({ space: 16 }) {
        Text(this.kind === 'wash' ? '纯数字按设备编号查询。也可粘贴二维码链接或 NQT，纯数字令牌请加 NQT=。' :
          '输入饮水机上的设备编号，或粘贴二维码里的内容。')
          .fontSize(15).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
        TextInput({ text: this.input, placeholder: this.kind === 'wash' ? '设备编号 / NQT' : '设备编号或二维码内容' })
          .width('100%').constraintSize({ minHeight: 52 }).padding({ left: 14, right: 14 }).fontSize(16).borderRadius(12)
          .placeholderColor($r('app.color.nishi_ios_secondary')).backgroundColor($r('app.color.nishi_ios_surface'))
          .fontColor($r('app.color.nishi_ios_ink')).maxLength(2048).onChange((value: string) => { this.input = value })
        Button(this.kind === 'wash' ? '查看设备' : '绑定设备', { type: ButtonType.Normal })
          .width('100%').constraintSize({ minHeight: 49 }).fontSize(16).fontWeight(600).borderRadius(12)
          .fontColor(Color.White).backgroundColor($r('app.color.nishi_ios_accent'))
          .enabled(this.input.trim() !== '').onClick(() => this.onSubmit(this.input.trim()))
      }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 20, right: 20, top: 12, bottom: 28 })
    }.width('100%').constraintSize({ maxWidth: 540 }).borderRadius({ topLeft: 24, topRight: 24 })
      .backgroundColor($r('app.color.nishi_ios_canvas'))
  }
}
