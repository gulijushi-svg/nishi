import { IOSIconBadge } from '../../ui/ios/IOSVisuals'
import {
  WelcomePagerEffect, clampWelcomePage, resolveWelcomeContinue, resolveWelcomeSwipe
} from './WelcomeState'

/** iOS AuthEntryView.swift three-page welcome, replicated for HarmonyOS.
 * Page 0: calendar.badge.clock / 课表与上课进度; page 1: graduationcap.fill / 成绩、考试与待办;
 * page 2: bolt.fill / 水电、洗衣与取件. Supports horizontal left/right swipe via Swiper,
 * staying in sync with progress dots, primary 继续/开始使用 button, and host back navigation.
 * The account form lives on the next state (step 3): TeachingLoginScreen firstRun. */
@Component
export struct WelcomeScreen {
  @Prop @Watch('syncExternalPage') page: number = 0
  onContinue: () => void = () => {}
  onPrevious: (() => void) | undefined = undefined
  onSkip: () => void = () => {}
  @State private activePage: number = 0
  private swiperController: SwiperController = new SwiperController()

  private titles: string[] = ['课表与上课进度', '成绩、考试与待办', '水电、洗衣与取件']
  private messages: string[] = [
    '周课表、今日进度和桌面小组件放在一起。打开泥石就能看到下一节课在哪一间教室。',
    '按学期查看绩点、加权均分和成绩单，并收纳学习通作业、考试和课表异动。',
    '绑定宿舍电费，用图形验证码登录饮水机，查看洗衣机套餐和订单，并打开快递取件码。'
  ]
  private icons: Resource[] = [$r('app.media.nishi_ios_calendar'), $r('app.media.nishi_ios_learning'), $r('app.media.nishi_ios_bolt')]
  private tints: ResourceColor[] = [$r('app.color.nishi_ios_accent'), $r('app.color.nishi_ios_indigo'), $r('app.color.nishi_ios_orange')]
  private backs: ResourceColor[] = [$r('app.color.nishi_ios_accent_soft'), $r('app.color.nishi_ios_indigo_soft'), $r('app.color.nishi_ios_orange_soft')]

  aboutToAppear(): void {
    this.activePage = clampWelcomePage(this.page)
  }

  private syncExternalPage(): void {
    const incoming: number = clampWelcomePage(this.page)
    if (incoming !== this.activePage) {
      this.activePage = incoming
      this.swiperController.changeIndex(incoming, true)
    }
  }

  private current(): number {
    return clampWelcomePage(this.activePage)
  }

  private primaryLabel(): string {
    return this.current() === 2 ? '开始使用' : '继续'
  }

  private applyEffect(effect: WelcomePagerEffect, animateSwiper: boolean): void {
    const target: number = clampWelcomePage(effect.page)
    if (target !== this.activePage) {
      this.activePage = target
      if (animateSwiper) this.swiperController.changeIndex(target, true)
    }
    if (effect.action === 'continue') this.onContinue()
    else if (effect.action === 'previous' && this.onPrevious !== undefined) this.onPrevious()
    else if (effect.action === 'skip') this.onSkip()
  }

  private handlePageChanged(index: number): void {
    const effect: WelcomePagerEffect = resolveWelcomeSwipe(this.activePage, index, this.page)
    this.applyEffect(effect, false)
  }

  private selectPage(index: number): void {
    const effect: WelcomePagerEffect = resolveWelcomeSwipe(this.activePage, index, this.page)
    this.applyEffect(effect, true)
  }

  private handleContinue(): void {
    const effect: WelcomePagerEffect = resolveWelcomeContinue(this.activePage, this.page)
    this.applyEffect(effect, true)
  }

  @Builder
  private pageDots() {
    Row({ space: 8 }) {
      ForEach([0, 1, 2], (item: number) => {
        Circle().width(item === this.current() ? 8 : 7).height(item === this.current() ? 8 : 7)
          .fill(item === this.current() ? $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_tertiary'))
          .accessibilityLevel('no')
          .onClick(() => this.selectPage(item))
      }, (item: number): string => item.toString() + ':' + (item === this.current() ? '1' : '0'))
    }.justifyContent(FlexAlign.Center).accessibilityText('第 ' + (this.current() + 1) + ' 页，共 3 页')
  }

  build() {
    Column() {
      Text('欢迎').fontSize(34).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
        .width('100%').padding({ left: 24, right: 24, top: 16 })

      Swiper(this.swiperController) {
        ForEach([0, 1, 2], (idx: number) => {
          Column() {
            Blank().layoutWeight(1)
            Column({ space: 22 }) {
              IOSIconBadge({
                icon: this.icons[idx],
                tint: this.tints[idx],
                back: this.backs[idx],
                badgeSize: 84
              })
              Column({ space: 8 }) {
                Text(this.titles[idx]).fontSize(22).fontWeight(FontWeight.Bold)
                  .fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center).width('100%')
                Text(this.messages[idx]).fontSize(17).lineHeight(24).textAlign(TextAlign.Center)
                  .fontColor($r('app.color.nishi_ios_secondary')).width('100%').padding({ left: 12, right: 12 })
              }.width('100%')
            }.width('100%').padding({ left: 28, right: 28 }).alignItems(HorizontalAlign.Center)
            Blank().layoutWeight(1)
          }.width('100%').height('100%')
        }, (idx: number): string => idx.toString())
      }
      .index(this.activePage)
      .loop(false)
      .autoPlay(false)
      .indicator(false)
      .disableSwipe(false)
      .duration(240)
      .width('100%')
      .layoutWeight(1)
      .onChange((index: number) => this.handlePageChanged(index))

      Column() { this.pageDots() }.width('100%').padding({ top: 8, bottom: 20 })

      Column({ space: 10 }) {
        Button({ type: ButtonType.Normal }) {
          Text(this.primaryLabel()).fontSize(17).fontWeight(FontWeight.Medium).fontColor(Color.White)
            .width('100%').textAlign(TextAlign.Center).padding({ top: 12, bottom: 12 })
        }.width('100%').constraintSize({ minHeight: 50 }).borderRadius(12)
          .backgroundColor($r('app.color.nishi_ios_accent')).onClick(() => this.handleContinue())
        Button({ type: ButtonType.Normal }) {
          Text('跳过引导').fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
            .width('100%').textAlign(TextAlign.Center)
        }.width('100%').constraintSize({ minHeight: 44 }).backgroundColor(Color.Transparent).onClick(() => this.onSkip())
      }.width('100%').padding({ left: 24, right: 24, bottom: 28 })
    }
    .width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
  }
}
