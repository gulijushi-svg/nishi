import { clampThreshold } from './ServiceParityModel'

@CustomDialog
export struct ElectricityServiceDialog {
  controller?: CustomDialogController
  kind: string = 'threshold'
  target: string = ''
  initialThreshold: number = 15
  onClose: () => void = () => {}
  onSave: (value: number) => Promise<boolean> = async (value: number): Promise<boolean> => { return false }
  @State private bindingMode: string = 'tree'
  @State private draft: number = 15
  @State private saving: boolean = false
  @State private error: string = ''

  aboutToAppear(): void {
    this.draft = this.initialThreshold
  }

  private async commit(): Promise<void> {
    if (this.saving) {
      return
    }
    this.saving = true
    if (await this.onSave(this.draft)) {
      this.onClose()
    } else {
      this.error = '无法保存阈值，请稍后重试。'
    }
    this.saving = false
  }

  @Builder
  private body(text: string) {
    Text(text).fontSize(13).lineHeight(19).fontColor($r('app.color.nishi_service_ink'))
  }

  @Builder
  private hint(text: string) {
    Text(text).fontSize(12).lineHeight(18).fontColor($r('app.color.nishi_service_gray'))
  }

  @Builder
  private link(text: string, usable: boolean, onTap: () => void) {
    Button(text, { type: ButtonType.Normal }).constraintSize({ minHeight: 48, minWidth: 48 })
      .padding({ left: 8, right: 8 }).fontSize(13).borderRadius(16)
      .fontColor($r('app.color.nishi_service_accent')).backgroundColor(Color.Transparent)
      .enabled(usable).onClick(onTap)
  }

  @Builder
  private outlined(label: string, input: InputType) {
    TextInput({ placeholder: label }).width('100%').type(input)
      .height(52).fontSize(14).borderRadius(10).border({ width: 1, color: $r('app.color.nishi_service_line') })
      .backgroundColor($r('app.color.nishi_service_card'))
      .placeholderColor($r('app.color.nishi_service_gray')).accessibilityText(label).enabled(false)
  }

  build() {
    Column({ space: 12 }) {
      Text(this.kind === 'threshold' ? '低电量提醒阈值' : (this.kind === 'account'
        ? '填写电费学号' : (this.kind === 'unbind' ? '解绑房间' : '绑定宿舍房间')))
        .fontSize(24).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_service_ink'))
      if (this.kind === 'threshold') {
        Text('剩余电量低于 ' + this.draft.toString() + ' 度时提醒')
          .fontSize(16).fontColor($r('app.color.nishi_service_ink'))
        Slider({ value: this.draft, min: 1, max: 100, step: 1 })
          .width('100%').onChange((value: number) => { this.draft = clampThreshold(value) })
          .accessibilityText('低电量提醒阈值')
        this.hint('默认 15 度，可设置为 1–100 度。')
        this.hint('仅保存阈值；当前版本未接通电表或低电量通知。')
        if (this.error !== '') {
          Text(this.error).fontSize(12).fontColor($r('app.color.nishi_service_danger'))
        }
        Row() {
          this.link('取消', !this.saving, () => this.onClose())
          this.link('保存', !this.saving, () => { this.commit() })
        }.width('100%').justifyContent(FlexAlign.End)
      } else if (this.kind === 'account') {
        this.hint('教务系统未登录时，电费查询需要单独填写学号。该学号只用于电费查询，不影响课表和成绩。')
        this.outlined('电费学号', InputType.NUMBER_PASSWORD)
        this.hint('当前版本未接通完美校园查询，不收集学号。')
        Row() {
          this.link('稍后', true, () => this.onClose())
          this.link('保存并查询', false, () => {})
        }.width('100%').justifyContent(FlexAlign.End)
      } else if (this.kind === 'unbind') {
        Text('确定解绑「' + this.target + '」吗？').fontSize(16).fontColor($r('app.color.nishi_service_ink'))
        this.hint('当前版本不支持解绑。')
        Row() {
          this.link('取消', true, () => this.onClose())
          this.link('解绑', false, () => {})
        }.width('100%').justifyContent(FlexAlign.End)
      } else {
        this.outlined('完美校园账号 / 学号（选填，绑定时使用）', InputType.Number)
        Row({ space: 6 }) {
          Button('按楼栋选择', { type: ButtonType.Normal }).constraintSize({ minHeight: 44 }).layoutWeight(1)
            .fontSize(13).fontColor($r('app.color.nishi_service_accent')).borderRadius(14)
            .backgroundColor(this.bindingMode === 'tree' ? $r('app.color.nishi_service_water_soft') : Color.Transparent)
            .onClick(() => { this.bindingMode = 'tree' })
          Button('按户号查找', { type: ButtonType.Normal }).constraintSize({ minHeight: 44 }).layoutWeight(1)
            .fontSize(13).fontColor($r('app.color.nishi_service_accent')).borderRadius(14)
            .backgroundColor(this.bindingMode === 'account' ? $r('app.color.nishi_service_water_soft') : Color.Transparent)
            .onClick(() => { this.bindingMode = 'account' })
        }.width('100%')
        if (this.bindingMode === 'account') {
          Row({ space: 8 }) {
            Column() { this.outlined('电表户号 / 房间号', InputType.Normal) }.layoutWeight(1)
            this.link('查询', false, () => {})
          }.width('100%')
        } else {
          this.outlined('搜索校区或楼栋（如 西区三号楼）', InputType.Normal)
          this.body('选择校区 / 公寓区')
          this.link('重新加载校区列表', false, () => {})
        }
        this.hint('当前版本不支持完美校园绑定，未提交房间信息。')
        Row() { this.link('取消', true, () => this.onClose()) }.width('100%').justifyContent(FlexAlign.End)
      }
    }.width('calc(100% - 48vp)').constraintSize({ maxWidth: 420 }).alignItems(HorizontalAlign.Start).padding(20).borderRadius(24)
    .border({ width: 1, color: $r('app.color.nishi_service_line') }).backgroundColor($r('app.color.nishi_service_card'))
  }

}
