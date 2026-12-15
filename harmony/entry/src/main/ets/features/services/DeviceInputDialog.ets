/** Android WaterControlScreen / WashHome manual dialog. No session on this port
 * is authorized to submit or resolve the identifier. Disabled fields never
 * collect credentials, QR contents, or IDs in this state. */
@CustomDialog
export struct DeviceInputDialog {
  controller?: CustomDialogController
  kind: string = 'water'
  onClose: () => void = () => {}

  build() {
    Column({ space: 12 }) {
      Text(this.kind === 'wash' ? '手动输入设备编号' : '输入设备编号')
        .fontSize(24).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_service_ink'))
      if (this.kind === 'wash') {
        Text('纯数字按设备编号查询。也可粘贴二维码链接或 NQT，纯数字令牌请加 NQT=。')
          .fontSize(12).lineHeight(18).fontColor($r('app.color.nishi_service_gray'))
      }
      TextInput({ placeholder: this.kind === 'wash' ? '设备编号 / NQT' : '设备编号或二维码内容' })
        .height(52).width('100%').padding({ left: 14, right: 14 }).fontSize(16).borderRadius(10)
        .border({ width: 1, color: $r('app.color.nishi_service_line') })
        .placeholderColor($r('app.color.nishi_service_gray'))
        .backgroundColor($r('app.color.nishi_service_card')).enabled(false)
      Text(this.kind === 'wash' ? '当前版本未接通设备识别。' : '当前版本未开放远程绑定。')
        .fontSize(12).lineHeight(18).fontColor($r('app.color.nishi_service_gray'))
      Row({ space: 6 }) {
        Button('取消', { type: ButtonType.Normal }).constraintSize({ minWidth: 48, minHeight: 48 })
          .padding({ left: 10, right: 10 }).borderRadius(16).fontSize(14)
          .fontColor($r('app.color.nishi_service_accent')).backgroundColor(Color.Transparent)
          .onClick(() => this.onClose())
        Button(this.kind === 'wash' ? '确定' : '绑定设备', { type: ButtonType.Normal })
          .constraintSize({ minWidth: 48, minHeight: 48 }).padding({ left: 10, right: 10 }).borderRadius(16)
          .fontSize(14).fontColor($r('app.color.nishi_service_accent')).backgroundColor(Color.Transparent)
          .enabled(false)
      }.width('100%').justifyContent(FlexAlign.End)
    }.width('calc(100% - 48vp)').constraintSize({ maxWidth: 420 }).alignItems(HorizontalAlign.Start)
    .padding(20).borderRadius(24).border({ width: 1, color: $r('app.color.nishi_service_line') })
    .backgroundColor($r('app.color.nishi_service_card'))
  }
}
