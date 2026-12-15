import { IOSIconBadge, IOSInlineNavigationBar, IOSSectionHeader } from '../../ui/ios/IOSVisuals'

/** iOS PocketScreens.swift PocketHomeView (293-470) / PocketLoginView (473-568) /
 * PocketActivityHome (570-720) / PocketMineHome (722-905) — HarmonyOS UI replica.
 * No Pocket network protocol is connected in this build: login never sends or invents a session. */
@Component
export struct PocketPage {
  onClose: () => void = () => {}
  @StorageProp('nishiStudentId') studentId: string = ''
  @State private account: string = ''
  @State private password: string = ''
  @State private reveal: boolean = false
  @State private busy: boolean = false
  @State private message: string = ''
  @State private isError: boolean = false
  @State private loggedIn: boolean = false
  @State private tab: number = 0
  /** QA-only preview switch for the logged-in skeleton; never set from the real entry. */
  @Prop previewSignedIn: boolean = false

  aboutToAppear(): void {
    this.account = this.studentId
    if (this.previewSignedIn) this.loggedIn = true
  }

  private canLogin(): boolean {
    return !this.busy && this.account.trim().length > 0 && this.password.length > 0
  }

  private submitLogin(): void {
    if (!this.canLogin()) return
    // No PocketSocket/protocol exists in this build yet. Do not fake success or send credentials.
    this.busy = true
    this.message = '当前鸿蒙版尚未接通 PU 口袋登录服务，未发送请求。'
    this.isError = true
    this.busy = false
  }

  @Builder
  private loginView() {
    Scroll() {
      Column({ space: 12 }) {
        Column() {
          Row() {
            Text('学校').fontSize(17).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
            Text('郑州师范学院').fontSize(17).fontColor($r('app.color.nishi_ios_secondary'))
          }.width('100%').constraintSize({ minHeight: 44 })
          Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
          TextInput({ text: this.account, placeholder: '学号或手机号' })
            .width('100%').constraintSize({ minHeight: 44 }).fontSize(17).maxLength(64)
            .fontColor($r('app.color.nishi_ios_ink')).placeholderColor($r('app.color.nishi_ios_secondary'))
            .backgroundColor(Color.Transparent).borderRadius(0).padding({ left: 0, right: 0 })
            .enabled(!this.busy).accessibilityText('学号或手机号')
            .onChange((value: string) => { this.account = value })
        }.width('100%').padding({ left: 16, right: 16, top: 4, bottom: 4 }).borderRadius(16)
          .backgroundColor($r('app.color.nishi_ios_card'))
        Text('学校固定为郑州师范学院。学号默认是教务学号，可以改成 PU 口袋账号，再填密码。')
          .width('100%').fontSize(13).lineHeight(18).fontColor($r('app.color.nishi_ios_secondary'))
          .padding({ left: 16, right: 16 })

        Column({ space: 6 }) {
          Row({ space: 8 }) {
            TextInput({ text: this.password, placeholder: 'PU 口袋密码' })
              .type(this.reveal ? InputType.Normal : InputType.Password).showPasswordIcon(false)
              .layoutWeight(1).constraintSize({ minHeight: 44 }).fontSize(17).maxLength(128)
              .fontColor($r('app.color.nishi_ios_ink')).placeholderColor($r('app.color.nishi_ios_secondary'))
              .backgroundColor(Color.Transparent).accessibilityText('PU 口袋密码')
              .onChange((value: string) => { this.password = value })
            Button(this.reveal ? '隐藏' : '显示', { type: ButtonType.Normal })
              .fontSize(14).fontColor($r('app.color.nishi_ios_accent_ink'))
              .backgroundColor(Color.Transparent).constraintSize({ minHeight: 44 })
              .accessibilityText(this.reveal ? '隐藏密码' : '显示密码')
              .onClick(() => { this.reveal = !this.reveal })
          }.width('100%')
          Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
          Button({ type: ButtonType.Normal }) {
            Text(this.busy ? '登录中…' : '登录').fontSize(17).fontWeight(600).fontColor(Color.White)
              .width('100%').textAlign(TextAlign.Center).padding({ top: 10, bottom: 10 })
          }.width('100%').constraintSize({ minHeight: 44 }).borderRadius(10)
            .backgroundColor(this.canLogin() ? $r('app.color.nishi_ios_login_button') : $r('app.color.nishi_ios_surface'))
            .enabled(this.canLogin()).accessibilityText('登录').onClick(() => this.submitLogin())
        }.width('100%').padding({ left: 16, right: 16, top: 8, bottom: 8 }).borderRadius(16)
          .backgroundColor($r('app.color.nishi_ios_card'))
        Text('密码只用本机钥匙串保存，不会上传到泥石的服务器。')
          .width('100%').fontSize(13).lineHeight(18).fontColor($r('app.color.nishi_ios_secondary'))
          .padding({ left: 16, right: 16 })

        if (this.message.length > 0) {
          Text(this.message).width('100%').fontSize(13).fontColor(this.isError ?
            $r('app.color.nishi_ios_red') : $r('app.color.nishi_ios_green'))
            .padding(12).borderRadius(12).backgroundColor(this.isError ?
              $r('app.color.nishi_ios_red_soft') : $r('app.color.nishi_ios_green_soft'))
        }
      }.width('100%').constraintSize({ maxWidth: 650 }).alignItems(HorizontalAlign.Start)
        .padding({ left: 16, right: 16, top: 8, bottom: 24 })
    }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
  }

  @Builder
  private segment() {
    Row({ space: 2 }) {
      ForEach([0, 1], (item: number) => {
        Button({ type: ButtonType.Normal }) {
          Text(item === 0 ? '第二课堂' : '我的').fontSize(13).fontWeight(item === this.tab ? 600 : 400)
            .fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center).width('100%').padding(5)
        }.layoutWeight(1).constraintSize({ minHeight: 32 }).borderRadius(8).padding(0)
          .backgroundColor(item === this.tab ? $r('app.color.nishi_ios_card') : Color.Transparent)
          .accessibilityText((item === 0 ? '第二课堂' : '我的') + (item === this.tab ? '，已选中' : ''))
          .onClick(() => { this.tab = item })
      }, (item: number): string => item.toString())
    }.width('100%').padding(2).borderRadius(10).backgroundColor($r('app.color.nishi_ios_surface'))
  }

  @Builder
  private dockItem(title: string, icon: Resource, tint: ResourceColor, back: ResourceColor) {
    Column({ space: 6 }) {
      IOSIconBadge({ icon: icon, tint: tint, back: back, badgeSize: 38 })
      Text(title).fontSize(11).fontWeight(500).fontColor($r('app.color.nishi_ios_ink')).maxLines(1)
    }.layoutWeight(1).alignItems(HorizontalAlign.Center)
  }

  @Builder
  private activityHome() {
    Scroll() {
      Column({ space: 14 }) {
        TextInput({ placeholder: '搜索活动名称' }).width('100%').constraintSize({ minHeight: 40 }).fontSize(15)
          .fontColor($r('app.color.nishi_ios_ink')).placeholderColor($r('app.color.nishi_ios_secondary'))
          .backgroundColor($r('app.color.nishi_ios_card')).borderRadius(10).accessibilityText('搜索活动名称')
        Row({ space: 4 }) {
          this.dockItem('二课部落', $r('app.media.nishi_ios_person'), $r('app.color.nishi_ios_indigo'), $r('app.color.nishi_ios_indigo_soft'))
          this.dockItem('活动日历', $r('app.media.nishi_ios_calendar'), $r('app.color.nishi_ios_accent'), $r('app.color.nishi_ios_accent_soft'))
          this.dockItem('扫码签到', $r('app.media.nishi_ios_qr'), $r('app.color.nishi_ios_green'), $r('app.color.nishi_ios_green_soft'))
          this.dockItem('我的活动', $r('app.media.nishi_ios_tasks'), $r('app.color.nishi_ios_orange'), $r('app.color.nishi_ios_orange_soft'))
          this.dockItem('消息', $r('app.media.nishi_ios_notice'), $r('app.color.nishi_ios_red'), $r('app.color.nishi_ios_red_soft'))
        }.width('100%').padding({ top: 12, bottom: 12, left: 6, right: 6 }).borderRadius(18)
          .backgroundColor($r('app.color.nishi_ios_card'))
        Row({ space: 8 }) {
          Text('粘贴链接').fontSize(12).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
            .padding({ left: 12, right: 12, top: 8, bottom: 8 }).borderRadius(20)
            .backgroundColor($r('app.color.nishi_ios_card'))
        }.width('100%')
        IOSSectionHeader({ title: '校园活动' })
        Column({ space: 10 }) {
          Image($r('app.media.nishi_ios_calendar')).width(36).height(36).opacity(0.55).accessibilityLevel('no')
          Text('暂无活动').fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
          Text('换个关键词搜索，或下拉刷新。').fontSize(14).fontColor($r('app.color.nishi_ios_secondary')).textAlign(TextAlign.Center)
        }.width('100%').padding({ top: 24, bottom: 24, left: 20, right: 20 }).borderRadius(16)
          .backgroundColor($r('app.color.nishi_ios_card')).alignItems(HorizontalAlign.Center)
      }.width('100%').constraintSize({ maxWidth: 650 }).alignItems(HorizontalAlign.Start)
        .padding({ left: 16, right: 16, top: 6, bottom: 24 })
    }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
  }

  @Builder
  private statTile(title: string, value: string, subtitle: string) {
    Column({ space: 6 }) {
      Text(title).fontSize(12).fontWeight(500).fontColor($r('app.color.nishi_ios_secondary'))
      Text(value).fontSize(20).fontWeight(700).fontColor($r('app.color.nishi_ios_ink'))
      Text(subtitle).fontSize(11).fontColor($r('app.color.nishi_ios_secondary'))
    }.layoutWeight(1).constraintSize({ minHeight: 92 }).padding(12).borderRadius(14)
      .backgroundColor($r('app.color.nishi_ios_card')).alignItems(HorizontalAlign.Start)
  }

  @Builder
  private mineRow(title: string) {
    Row() {
      Text(title).fontSize(17).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
      Text('›').fontSize(21).fontColor($r('app.color.nishi_ios_secondary')).accessibilityLevel('no')
    }.width('100%').constraintSize({ minHeight: 48 }).padding({ left: 14, right: 14 })
  }

  @Builder
  private mineHome() {
    Scroll() {
      Column({ space: 14 }) {
        Row({ space: 14 }) {
          Text('PU').width(52).height(52).fontSize(18).fontWeight(700).textAlign(TextAlign.Center)
            .fontColor(Color.White).backgroundColor($r('app.color.nishi_ios_accent')).borderRadius(26)
          Column({ space: 3 }) {
            Text('PU 同学').fontSize(20).fontWeight(700).fontColor($r('app.color.nishi_ios_ink'))
            Text(this.studentId.length > 0 ? '郑州师范学院 · ' + this.studentId : '郑州师范学院')
              .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        }.width('100%').padding(14).borderRadius(18).backgroundColor($r('app.color.nishi_ios_card'))
        Row({ space: 10 }) {
          this.statTile('实践学时', '--', '第二课堂')
          this.statTile('诚信度', '--', '当前评级')
          this.statTile('PU 银豆', '--', '账户余额')
        }.width('100%')
        IOSSectionHeader({ title: '待办事项' })
        Row({ space: 10 }) {
          this.statTile('待签到', '0', '')
          this.statTile('待签退', '0', '')
          this.statTile('待评价', '0', '')
        }.width('100%')
        IOSSectionHeader({ title: '我的活动' })
        Column() {
          this.mineRow('未开始'); this.mineRow('进行中'); this.mineRow('待审核')
          this.mineRow('已结束'); this.mineRow('已完结'); this.mineRow('我的收藏')
        }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
        IOSSectionHeader({ title: '第二课堂与服务' })
        Column() {
          this.mineRow('二课部落'); this.mineRow('活动日历'); this.mineRow('扫码签到'); this.mineRow('消息通知')
        }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
      }.width('100%').constraintSize({ maxWidth: 650 }).alignItems(HorizontalAlign.Start)
        .padding({ left: 16, right: 16, top: 6, bottom: 24 })
    }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
  }

  build() {
    Column() {
      IOSInlineNavigationBar({ title: 'PU 口袋', backLabel: '返回', onBack: () => this.onClose() })
      if (this.loggedIn) {
        Column() {
          this.segment()
          if (this.tab === 0) this.activityHome()
          else this.mineHome()
        }.width('100%').layoutWeight(1).padding({ left: 16, right: 16, top: 8 })
      } else {
        this.loginView()
      }
    }.width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
  }
}
