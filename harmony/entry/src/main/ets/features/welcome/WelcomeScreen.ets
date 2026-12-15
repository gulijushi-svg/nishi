/** Port of Android v1.3.2 WelcomeScreen and shared SettingsComponents. State and verified
 * feature callbacks are injected; this screen never opens a connection or stores credentials.
 */
@Component
export struct WelcomeScreen {
  @Prop step: number = 0
  @Prop academicReady: boolean = false
  @Prop academicAvailable: boolean = false
  @Prop academicBusy: boolean = false
  @Prop academicFailed: boolean = false
  @Prop academicScheduleRead: boolean = false
  @Prop academicSummary: string = ''
  @Prop waterReady: boolean = false
  @Prop washReady: boolean = false
  @Prop learningReady: boolean = false
  @Prop learningExpired: boolean = false
  @Prop waterAvailable: boolean = false
  @Prop washAvailable: boolean = false
  @Prop learningAvailable: boolean = false
  @Prop showWeekend: boolean = true
  @Prop autoSync: boolean = false
  @Prop autoSyncAvailable: boolean = false
  @Prop preferencesAvailable: boolean = true
  @Prop termStart: string = ''
  @Prop termWeeks: number = 18
  @Prop saving: boolean = false
  @Prop error: string = ''
  onStepChange: (step: number) => void = (_step: number) => {}
  onFinish: () => void = () => {}
  onAcademic: () => void = () => {}
  onService: (key: string) => void = (_key: string) => {}
  onPreferences: (key: string) => void = (_key: string) => {}
  onSetShowWeekend: (value: boolean) => void = (_value: boolean) => {}
  onSetAutoSync: (value: boolean) => void = (_value: boolean) => {}

  private labels: string[] = ['欢迎', '教务', '服务', '偏好', '完成']
  private titles: string[] = ['欢迎使用泥石', '连接教务账户', '连接校园服务', '按你的习惯看课表', '设置好了']
  private subtitles: string[] = [
    '郑州师范学院校园生活，一处搞定',
    '使用郑州师范学院教务系统的学号和密码，自动同步课表和成绩。',
    '喝水、洗衣与学习通账户分别管理，选择你需要的服务。',
    '调整常用设置，之后也能在“我的”里修改。',
    '你的校园日常，准备就绪。'
  ]

  private safeStep(): number {
    return Number.isInteger(this.step) && this.step >= 0 && this.step <= 4 ? this.step : 0
  }

  private footerLabel(): string {
    if (this.safeStep() === 0) return '开始设置'
    if (this.safeStep() === 1 && !this.academicReady) {
      return this.academicBusy ? '正在同步课表…' :
        (this.academicFailed ? '稍后同步，继续设置' : '稍后登录，继续设置')
    }
    if (this.safeStep() === 4) return this.academicReady ? '开始使用' : '完成并去登录'
    return '下一步'
  }

  private advance(): void {
    if (this.saving || this.academicBusy) return
    const index: number = this.safeStep()
    if (index === 4) this.onFinish()
    else this.onStepChange(index + 1)
  }

  private syncLabel(): string {
    if (!this.autoSync) return '已关闭'
    return this.autoSyncAvailable && this.academicReady ? '已开启' : '等待登录'
  }

  @Builder
  private topBar() {
    Row() {
      if (this.safeStep() > 0) {
        Button({ type: ButtonType.Normal }) {
          Image($r('app.media.nishi_welcome_back')).width(24).height(24)
        }
        .width(44).height(44).backgroundColor(Color.Transparent)
        .accessibilityText('上一步')
        .enabled(!this.saving && !this.academicBusy)
        .onClick((): void => this.onStepChange(this.safeStep() - 1))
      } else {
        Blank().width(44).height(44)
      }
      Text('初次设置').fontSize(13).fontColor($r('app.color.nishi_welcome_mid')).layoutWeight(1)
      Text((this.safeStep() + 1).toString() + ' / 5').fontSize(12).fontColor($r('app.color.nishi_welcome_mid'))
    }
    .width('100%').height(48).padding({ left: 16, right: 16 })
  }

  @Builder
  private stepBar() {
    Row({ space: 6 }) {
      ForEach(this.labels, (label: string, index: number) => {
        Column({ space: 8 }) {
          Blank().width('100%').height(3).borderRadius(2)
            .backgroundColor(index === this.safeStep() ? $r('app.color.nishi_welcome_brand') : $r('app.color.nishi_welcome_line'))
          Text(label).width('100%').textAlign(TextAlign.Center).maxLines(1).fontSize(12)
            .fontWeight(index === this.safeStep() ? FontWeight.Medium : FontWeight.Regular)
            .fontColor(index === this.safeStep() ? $r('app.color.nishi_welcome_accent') : $r('app.color.nishi_welcome_mid'))
        }
        .layoutWeight(1).accessibilityGroup(true)
        .accessibilityText(label + (index === this.safeStep() ? '，当前步骤' : ''))
      }, (label: string): string => label)
    }
    .width('100%').padding({ left: 24, right: 24, top: 8, bottom: 8 })
  }

  @Builder
  private title(index: number, center: boolean) {
    Column({ space: 10 }) {
      Row({ space: 12 }) {
        Text(this.titles[index]).layoutWeight(1).textAlign(center ? TextAlign.Center : TextAlign.Start)
          .fontSize(center ? 28 : 27).lineHeight(center ? 36 : 34).fontWeight(FontWeight.Bold)
          .fontColor($r('app.color.nishi_welcome_ink')).accessibilityLevel('yes')
        if (index === 2) {
          Text('可选').fontSize(12).fontColor($r('app.color.nishi_welcome_accent'))
            .backgroundColor($r('app.color.nishi_welcome_soft')).borderRadius(20)
            .padding({ left: 10, right: 10, top: 5, bottom: 5 })
        }
      }
      .width('100%')
      Text(index === 4 && !this.academicReady ?
        '偏好已保存，接下来登录教务账户即可查看课程。' : this.subtitles[index])
        .width('100%').textAlign(center ? TextAlign.Center : TextAlign.Start).fontSize(14).lineHeight(22)
        .fontColor($r('app.color.nishi_welcome_mid'))
    }
    .width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  private feature(name: string, detail: string, icon: Resource) {
    Row({ space: 14 }) {
      Image(icon).width(22).height(22).accessibilityLevel('no')
      Text(name).fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_welcome_ink'))
      Text(detail).layoutWeight(1).fontSize(13).lineHeight(20).fontColor($r('app.color.nishi_welcome_mid'))
    }
    .width('100%').padding({ left: 18, right: 18, top: 14, bottom: 14 })
  }

  @Builder
  private intro() {
    Image($r('app.media.nishi_welcome_logo')).width(128).height(128).objectFit(ImageFit.Contain)
      .accessibilityText('泥石 App 图标')
    this.title(0, true)
    Column() {
      this.feature('课程', '学习通同步与课表', $r('app.media.nishi_welcome_calendar'))
      this.feature('喝水', '绑定常用饮水设备', $r('app.media.nishi_welcome_water'))
      this.feature('洗衣', '扫码查看洗衣机与订单', $r('app.media.nishi_welcome_wash'))
    }
    .width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_welcome_card'))
  }

  @Builder
  private hint(text: string) {
    Text(text).width('100%').padding({ left: 4, right: 4 }).fontSize(12).lineHeight(18)
      .fontColor($r('app.color.nishi_welcome_hint'))
  }

  @Builder
  private inactiveLoginField(label: string, placeholder: string, password: boolean) {
    Stack({ alignContent: Alignment.End }) {
      TextInput({ placeholder })
        .enabled(false).height(52).width('100%').fontSize(15)
        .type(password ? InputType.Password : InputType.Number)
        .backgroundColor(Color.Transparent).placeholderColor($r('app.color.nishi_welcome_hint'))
        .border({ width: 1, color: $r('app.color.nishi_welcome_line') }).borderRadius(6)
        .accessibilityText(label)
      if (password) {
        Image($r('app.media.nishi_welcome_eye')).width(20).height(20).margin({ right: 14 })
          .accessibilityLevel('no')
      }
    }
    .width('100%')
  }

  @Builder
  private teaching() {
    if (this.academicReady) {
      Column({ space: 10 }) {
        Image($r('app.media.nishi_welcome_check')).width(36).height(36)
        Text(this.academicScheduleRead ? '已读取课表' : '教务账户已设置')
          .fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_welcome_ink'))
        if (this.academicSummary.length > 0) {
          Text(this.academicSummary).fontSize(14).fontColor($r('app.color.nishi_welcome_mid'))
        }
        Text('可在“我的 → 同步与数据”中更新课表。').fontSize(12).lineHeight(18)
          .fontColor($r('app.color.nishi_welcome_mid'))
      }
      .alignItems(HorizontalAlign.Start).padding(20).width('100%').borderRadius(24)
      .backgroundColor($r('app.color.nishi_welcome_card'))
    } else {
      Column({ space: 12 }) {
        Text('教务账号登录').fontSize(18).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_welcome_ink'))
        // These controls are read-only until the Android-equivalent login form is connected.
        this.inactiveLoginField('学号', '请输入学号', false)
        this.inactiveLoginField('密码', '请输入密码', true)
        Row({ space: 8 }) {
          Checkbox({ name: 'nishiRememberPassword', group: 'nishiTeaching' }).select(false).enabled(false)
          Text('在本机记住密码').fontSize(13).fontColor($r('app.color.nishi_welcome_mid'))
        }
        .width('100%').height(48).accessibilityGroup(true)
        Button(this.academicBusy ? '正在登录并同步…' :
          (this.academicFailed ? '重试登录并同步' : '登录并导入课表与成绩'))
          .width('100%').constraintSize({ minHeight: 48, maxHeight: 70 }).borderRadius(24)
          .backgroundColor($r('app.color.nishi_welcome_brand')).fontColor(Color.White).fontSize(15)
          .fontWeight(FontWeight.Medium).enabled(this.academicAvailable && !this.academicBusy)
          .onClick((): void => this.onAcademic())
        Text(this.academicAvailable ? '密码仅用于本次登录，不会保存。后台自动更新需要记住密码。' :
          '当前鸿蒙预览未接通教务账号登录。')
          .fontSize(12).lineHeight(18).fontColor($r('app.color.nishi_welcome_mid'))
      }
      .width('100%').padding(20).alignItems(HorizontalAlign.Start).borderRadius(24)
      .backgroundColor($r('app.color.nishi_welcome_card'))
      this.hint('也可以先完成设置，之后再登录教务或导入学习通课表。')
    }
  }

  @Builder
  private rule() {
    Divider().height(0.5).color($r('app.color.nishi_welcome_line')).margin({ left: 52 })
  }

  @Builder
  private account(key: string, name: string, info: string, icon: Resource, ready: boolean, available: boolean) {
    Row({ space: 12 }) {
      Image(icon).width(26).height(26).accessibilityLevel('no')
      Column({ space: 4 }) {
        Text(name).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_welcome_ink'))
        Text(info).fontSize(13).lineHeight(20).fontColor($r('app.color.nishi_welcome_mid'))
      }
      .layoutWeight(1).alignItems(HorizontalAlign.Start)
      if (ready) {
        Image($r('app.media.nishi_welcome_check')).width(22).height(22).accessibilityText('已登录')
      } else {
        Text('登录').fontSize(14).fontWeight(FontWeight.Medium)
          .fontColor(available ? $r('app.color.nishi_welcome_accent') : $r('app.color.nishi_welcome_hint'))
      }
    }
    .width('100%').padding(16).enabled(available && !ready)
    .accessibilityGroup(true).accessibilityText(name + '，' + (ready ? '已登录' : (available ? '登录' : '暂未接通')))
    .onClick((): void => this.onService(key))
  }

  @Builder
  private services() {
    Column() {
      this.account('water', '喝水账户', '慧生活798 · 连接饮水设备',
        $r('app.media.nishi_welcome_water'), this.waterReady, this.waterAvailable)
      this.rule()
      this.account('wash', '洗衣账户', '手机号验证码 · 扫码洗衣',
        $r('app.media.nishi_welcome_wash'), this.washReady, this.washAvailable)
      this.rule()
      this.account('xuexitong', '学习通账户', this.learningExpired ? '登录已过期，请重新登录' : '可导入课表 · 汇总作业与通知',
        $r('app.media.nishi_welcome_notice'), this.learningReady && !this.learningExpired, this.learningAvailable)
    }
    .width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_welcome_card'))
  }

  @Builder
  private toggleRow(title: string, subtitle: string, icon: Resource, selected: boolean, enabled: boolean,
    changed: (value: boolean) => void) {
    Row({ space: 12 }) {
      Image(icon).width(24).height(24).accessibilityLevel('no')
      Column({ space: 3 }) {
        Text(title).fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_welcome_ink'))
        Text(subtitle).fontSize(12).lineHeight(17).fontColor($r('app.color.nishi_welcome_mid'))
      }
      .layoutWeight(1).alignItems(HorizontalAlign.Start)
      Toggle({ type: ToggleType.Switch, isOn: selected })
        .selectedColor($r('app.color.nishi_welcome_brand')).switchPointColor(Color.White)
        .enabled(enabled).accessibilityText(title)
        .onChange(changed)
    }
    .width('100%').constraintSize({ minHeight: 72 }).padding({ left: 16, right: 16, top: 10, bottom: 10 })
  }

  @Builder
  private editRow(key: string, name: string, info: string, value: string, icon: Resource) {
    Row({ space: 12 }) {
      Image(icon).width(24).height(24).accessibilityLevel('no')
      Column({ space: 3 }) {
        Text(name).fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_welcome_ink'))
        if (info.length > 0) {
          Text(info).fontSize(12).lineHeight(17).fontColor($r('app.color.nishi_welcome_hint'))
        }
      }
      .layoutWeight(1).alignItems(HorizontalAlign.Start)
      if (value.length > 0) Text(value).fontSize(12).fontColor($r('app.color.nishi_welcome_mid'))
      Image($r('app.media.nishi_welcome_right')).width(20).height(20).accessibilityLevel('no')
    }
    .width('100%').constraintSize({ minHeight: info.length > 0 ? 72 : 56 })
    .padding({ left: 16, right: 16, top: 10, bottom: 10 })
    .enabled(this.preferencesAvailable)
    .accessibilityGroup(true).accessibilityText(name + '，' + (value.length > 0 ? value : info))
    .onClick((): void => this.onPreferences(key))
  }

  @Builder
  private section(title: string) {
    Text(title).width('100%').fontSize(13).fontColor($r('app.color.nishi_welcome_hint'))
      .padding({ left: 4, top: 4, bottom: 8 })
  }

  @Builder
  private preferences() {
    Column() {
      this.toggleRow('显示周末', '显示周六、周日', $r('app.media.nishi_welcome_calendar'), this.showWeekend,
        this.preferencesAvailable, (value: boolean): void => this.onSetShowWeekend(value))
      this.rule()
      this.toggleRow('自动更新课程表', '每 6 小时后台自动同步', $r('app.media.nishi_welcome_sync'), this.autoSync,
        this.autoSyncAvailable, (value: boolean): void => this.onSetAutoSync(value))
    }
    .width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_welcome_card'))
    Column() {
      this.section('学期与作息')
      Column() {
        this.editRow('date', '第一周第一天', '', this.termStart, $r('app.media.nishi_welcome_date'))
        this.rule()
        this.editRow('weeks', '学期周数', '', this.termWeeks.toString() + ' 周', $r('app.media.nishi_welcome_calendar'))
        this.rule()
        this.editRow('periods', '上课时间', '查看并调整每一节课的时间', '', $r('app.media.nishi_welcome_clock'))
      }
      .width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_welcome_card'))
    }
    .width('100%')
    this.hint(!this.autoSync ? '已关闭自动更新，仍可在“我的 → 同步与数据”手动同步。' :
      (this.autoSyncAvailable && this.academicReady ? '已开启后台自动更新，可在“我的 → 同步与数据”中调整。' :
        '自动更新需要教务账户和已保存的密码。登录时勾选“记住密码”后生效。'))
  }

  @Builder
  private status(title: string, value: string, ready: boolean) {
    Row({ space: 12 }) {
      Text(title).layoutWeight(1).fontSize(14).fontColor($r('app.color.nishi_welcome_ink'))
      Text(value).fontSize(13).fontColor(ready ? $r('app.color.nishi_welcome_accent') : $r('app.color.nishi_welcome_mid'))
    }
    .width('100%').padding(16)
  }

  @Builder
  private ready() {
    Stack({ alignContent: Alignment.BottomEnd }) {
      Stack() {
        Image($r('app.media.nishi_welcome_logo')).width(64).height(64).objectFit(ImageFit.Contain)
      }
      .width(80).height(80)
      Image($r('app.media.nishi_welcome_check')).width(24).height(24).padding(1).borderRadius(12)
        .backgroundColor($r('app.color.nishi_welcome_card')).accessibilityText('设置完成')
    }
    .margin({ top: 8, bottom: 8 })
    Column() {
      this.section('账户连接')
      Column() {
        this.status('教务账户', this.academicReady ? '已设置' : '稍后登录', this.academicReady)
        this.status('喝水账户', this.waterReady ? '已登录' : '稍后登录', this.waterReady)
        this.status('洗衣账户', this.washReady ? '已登录' : '稍后登录', this.washReady)
        this.status('学习通账户', this.learningExpired ? '需重新登录' : (this.learningReady ? '已登录' : '稍后登录'),
          this.learningReady && !this.learningExpired)
      }
      .width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_welcome_card'))
    }
    .width('100%')
    Column() {
      this.section('课表偏好')
      Column() {
        this.status('显示周末', this.showWeekend ? '开启' : '关闭', false)
        this.status('自动更新', this.syncLabel(), false)
        this.status('学期周数', this.termWeeks.toString() + ' 周', false)
      }
      .width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_welcome_card'))
    }
    .width('100%')
    this.hint('喝水和洗衣服务可在对应页面扫码或管理设备；学习通通知可在课程页卡片中查看。')
  }

  @Builder
  private controls() {
    Column({ space: 9 }) {
      if (this.error.length > 0) {
        Text(this.error).width('100%').fontSize(12).lineHeight(18).fontColor($r('app.color.nishi_welcome_danger'))
      }
      Button({ type: ButtonType.Normal }) {
        Row({ space: 10 }) {
          if (this.saving) {
            LoadingProgress().width(20).height(20).color(Color.White).accessibilityText('正在保存')
          } else {
            Text(this.footerLabel()).fontSize(this.safeStep() === 1 && !this.academicReady ? 15 : 16)
              .fontWeight(this.safeStep() === 1 && !this.academicReady ? FontWeight.Regular : FontWeight.Medium)
              .fontColor(this.safeStep() === 1 && !this.academicReady ? $r('app.color.nishi_welcome_accent') : Color.White)
            if (this.safeStep() !== 1 || this.academicReady) {
              Image($r('app.media.nishi_welcome_next')).width(18).height(18).accessibilityLevel('no')
            }
          }
        }
      }
      .width('100%').constraintSize({ minHeight: 52 }).borderRadius(16)
      .backgroundColor(this.safeStep() === 1 && !this.academicReady ? Color.Transparent : $r('app.color.nishi_welcome_brand'))
      .border({ width: this.safeStep() === 1 && !this.academicReady ? 1 : 0, color: $r('app.color.nishi_welcome_accent') })
      .enabled(!this.saving && !this.academicBusy)
      .onClick((): void => this.advance())
      if (this.safeStep() === 2 || this.safeStep() === 4) {
        Text(this.safeStep() === 2 ? '可跳过，之后也能添加' : '之后可在“我的”中修改设置')
          .width('100%').textAlign(TextAlign.Center).fontSize(12).fontColor($r('app.color.nishi_welcome_mid'))
      }
    }
    .width('100%').padding({ left: 20, right: 20, top: 8, bottom: 16 })
  }

  build() {
    Column() {
      this.topBar()
      this.stepBar()
      Scroll() {
        Column({ space: 20 }) {
          if (this.safeStep() === 0) {
            this.intro()
          } else {
            this.title(this.safeStep(), false)
            if (this.safeStep() === 1) this.teaching()
            else if (this.safeStep() === 2) this.services()
            else if (this.safeStep() === 3) this.preferences()
            else this.ready()
          }
        }
        .width('100%').padding({ left: 24, right: 24, top: 24, bottom: 24 })
      }
      .layoutWeight(1).width('100%').scrollBar(BarState.Off)
      .align(this.safeStep() === 0 ? Alignment.Center : Alignment.Top)
      this.controls()
    }
    .width('100%').height('100%').backgroundColor($r('app.color.nishi_welcome_canvas'))
  }
}
