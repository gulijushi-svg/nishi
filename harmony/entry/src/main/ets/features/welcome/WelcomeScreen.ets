import { IOSIconBadge } from '../../ui/ios/IOSVisuals'

/** iOS AuthEntryView.swift (v1.3.2) three-page welcome, replicated for HarmonyOS.
 * Page 0: calendar.badge.clock / 课表与上课进度; page 1: graduationcap.fill / 成绩、考试与待办;
 * page 2: bolt.fill / 水电与校园洗衣. Bottom: 继续 (or 开始使用 on last page) + 跳过引导.
 * The account form lives on the next state (step 3): TeachingLoginScreen firstRun. */
@Component
export struct WelcomeScreen {
  @Prop page: number = 0
  onContinue: () => void = () => {}
  onSkip: () => void = () => {}

  private titles: string[] = ['课表与上课进度', '成绩、考试与待办', '水电与校园洗衣']
  private messages: string[] = [
    '周课表、今日进度和桌面小组件放在一起。打开泥石就能看到下一节课在哪一间教室。',
    '按学期查看绩点、加权均分和成绩单，并收纳学习通作业、考试和课表异动。',
    '绑定宿舍电费，用图形验证码登录饮水机，并查看洗衣机套餐和订单。'
  ]
  private icons: Resource[] = [$r('app.media.nishi_ios_calendar'), $r('app.media.nishi_ios_learning'), $r('app.media.nishi_ios_bolt')]
  private tints: ResourceColor[] = [$r('app.color.nishi_ios_accent'), $r('app.color.nishi_ios_indigo'), $r('app.color.nishi_ios_orange')]
  private backs: ResourceColor[] = [$r('app.color.nishi_ios_accent_soft'), $r('app.color.nishi_ios_indigo_soft'), $r('app.color.nishi_ios_orange_soft')]

  private current(): number {
    return Number.isInteger(this.page) && this.page >= 0 && this.page < 3 ? this.page : 0
  }

  private primaryLabel(): string {
    return this.current() === 2 ? '开始使用' : '继续'
  }

  @Builder
  private pageDots() {
    Row({ space: 8 }) {
      ForEach([0, 1, 2], (item: number) => {
        Circle().width(item === this.current() ? 8 : 7).height(item === this.current() ? 8 : 7)
          .fill(item === this.current() ? $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_tertiary'))
          .accessibilityLevel('no')
      }, (item: number): string => item.toString())
    }.justifyContent(FlexAlign.Center).accessibilityText('第 ' + (this.current() + 1) + ' 页，共 3 页')
  }

  build() {
    Column() {
      Text('欢迎').fontSize(34).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
        .width('100%').padding({ left: 24, right: 24, top: 16 })

      Column() {
        Blank().layoutWeight(1)
        Column({ space: 22 }) {
          IOSIconBadge({ icon: this.icons[this.current()], tint: this.tints[this.current()],
            back: this.backs[this.current()], badgeSize: 84 })
          Column({ space: 8 }) {
            Text(this.titles[this.current()]).fontSize(22).fontWeight(FontWeight.Bold)
              .fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center).width('100%')
            Text(this.messages[this.current()]).fontSize(17).lineHeight(24).textAlign(TextAlign.Center)
              .fontColor($r('app.color.nishi_ios_secondary')).width('100%').padding({ left: 12, right: 12 })
          }.width('100%')
        }.width('100%').padding({ left: 28, right: 28 }).alignItems(HorizontalAlign.Center)

        Column() { this.pageDots() }.width('100%').margin({ top: 20 })
        Blank().layoutWeight(2)
      }.width('100%').layoutWeight(1)

      Column({ space: 10 }) {
        Button({ type: ButtonType.Normal }) {
          Text(this.primaryLabel()).fontSize(17).fontWeight(FontWeight.Medium).fontColor(Color.White)
            .width('100%').textAlign(TextAlign.Center).padding({ top: 12, bottom: 12 })
        }.width('100%').constraintSize({ minHeight: 50 }).borderRadius(12)
          .backgroundColor($r('app.color.nishi_ios_accent')).onClick(() => this.onContinue())
        Button({ type: ButtonType.Normal }) {
          Text('跳过引导').fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
            .width('100%').textAlign(TextAlign.Center)
        }.width('100%').constraintSize({ minHeight: 44 }).backgroundColor(Color.Transparent).onClick(() => this.onSkip())
      }.width('100%').padding({ left: 24, right: 24, bottom: 28 })
    }
    .width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
  }
}
