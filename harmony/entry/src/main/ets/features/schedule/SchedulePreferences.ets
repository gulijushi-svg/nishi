import { common } from '@kit.AbilityKit'
import {
  Course, ScheduleData, copyCourse, deleteCourse, formatWeeks, initialSchedule, parseClock,
  periodStart, periodEnd, saveCourse, setPreferences, setTerm, teachingWeek, todayISO
} from './ScheduleModel'
import { CN_DAYS, PERIODS, termLabel, termOf } from './ScheduleParity'
import { commitSchedule, readSchedule } from './ScheduleStore'

@Component
export struct SchedulePreferences {
  @Prop initialSection: string = ''
  onBack: () => void = () => {}
  @StorageProp('nishiSchedulePreferenceBack') @Watch('back') backSignal: number = 0
  @State private section: string = 'home'
  @State private book: ScheduleData = initialSchedule()
  @State private loading: boolean = true
  @State private failed: boolean = false
  @State private busy: boolean = false
  @State private editor: string = ''
  @State private dialogOpen: boolean = false
  @State private message: string = ''
  @State private weeks: string = ''
  @State private starts: string[] = []
  @State private ends: string[] = []
  @State private deleting: Course = new Course()
  private live: boolean = false
  private opened: boolean = false
  private scroller: Scroller = new Scroller()

  aboutToAppear(): void {
    this.live = true
    AppStorage.setOrCreate<boolean>('nishiSchedulePreferencesActive', true)
    this.reload()
  }

  aboutToDisappear(): void {
    this.live = false
    AppStorage.setOrCreate<boolean>('nishiSchedulePreferencesActive', false)
    AppStorage.setOrCreate<boolean>('nishiProfileEditing', false)
  }

  private async reload(): Promise<void> {
    const context: common.Context | undefined = this.getUIContext().getHostContext()
    this.loading = true
    try {
      if (!context) throw new Error('NO_CONTEXT')
      const book: ScheduleData = await readSchedule(context)
      if (!this.live) return
      this.book = book
      this.failed = false
      this.loading = false
      if (!this.opened && ['termSettings', 'periodSettings', 'courseList'].includes(this.initialSection)) {
        this.opened = true
        this.section = this.initialSection === 'termSettings' ? 'term' :
          this.initialSection === 'periodSettings' ? 'periods' : 'courses'
      } else if (!this.opened && ['date', 'weeks', 'periods'].includes(this.initialSection)) {
        this.opened = true
        this.section = this.initialSection === 'periods' ? 'periods' : 'term'
        // Wait for the host node of the API12 dialog to be attached.
        setTimeout(() => { if (this.live) this.openEditor(this.initialSection) }, 0)
      }
    } catch {
      if (this.live) {
        this.failed = true
        this.loading = false
      }
    }
  }

  private title(): string {
    if (this.section === 'term') return '学期设置'
    if (this.section === 'periods') return '上课时间'
    if (this.section === 'courses') return '管理已添加课程'
    return '课程表设置'
  }

  private weekText(): string {
    const today: string = todayISO()
    const week: number = teachingWeek(this.book, today)
    const length: string = this.book.termWeeks.toString()
    if (week !== 0) return '当前第 ' + week.toString() + ' 周 · 共 ' + length + ' 周'
    return (today < this.book.termStart ? '本学期尚未开始' : '本学期已结束') + ' · 共 ' + length + ' 周'
  }

  private go(section: string): void {
    this.section = section
    this.message = ''
    this.scroller.scrollEdge(Edge.Top)
  }

  private back(): void {
    if (!this.live || this.busy) return
    if (this.dialogOpen) {
      this.closeDialog()
    } else if (this.section !== 'home' && this.initialSection === '') {
      this.go('home')
    } else {
      this.onBack()
    }
  }

  private closeDialog(): void {
    this.dialogOpen = false
    this.message = ''
    AppStorage.setOrCreate<boolean>('nishiProfileEditing', false)
    if (this.initialSection !== '') this.onBack()
  }

  private openEditor(kind: string): void {
    if (this.loading || this.failed || this.busy) return
    if (kind === 'date') {
      const parts: string[] = this.book.termStart.split('-')
      CalendarPickerDialog.show({
        selected: new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])),
        backgroundColor: $r('app.color.nishi_sched_section'),
        onAccept: (date: Date) => {
          const iso: string = date.getFullYear().toString() + '-' +
            (date.getMonth() + 1).toString().padStart(2, '0') + '-' + date.getDate().toString().padStart(2, '0')
          try {
            this.persist(setTerm(this.book, iso, this.book.termWeeks), this.initialSection !== '')
          } catch (error) {
            this.message = (error as Error).message
          }
        },
        onCancel: () => { if (this.initialSection !== '') this.onBack() }
      })
      return
    }
    this.editor = kind
    this.message = ''
    this.dialogOpen = true
    AppStorage.setOrCreate<boolean>('nishiProfileEditing', true)
    if (kind === 'weeks') this.weeks = this.book.termWeeks.toString()
    else if (kind === 'periods') {
      this.starts = PERIODS.map((n: number) => periodStart(n, this.book))
      this.ends = PERIODS.map((n: number) => periodEnd(n, this.book))
    }
  }

  private async persist(next: ScheduleData, close: boolean): Promise<void> {
    if (this.busy || this.loading || this.failed) return
    this.busy = true
    this.message = ''
    try {
      const context: common.Context | undefined = this.getUIContext().getHostContext()
      if (!context) throw new Error('NO_CONTEXT')
      const value: ScheduleData = await commitSchedule(context, next)
      if (!this.live) return
      this.book = value
      if (close) this.closeDialog()
    } catch {
      if (this.live) this.message = '未能保存，原课表未修改。'
    } finally {
      if (this.live) this.busy = false
    }
  }

  private saveEditor(): void {
    try {
      if (this.editor === 'weeks') {
        const n: number = Number(this.weeks)
        if (!Number.isInteger(n) || n < 4 || n > 30) throw new Error('请输入 4–30 的整数')
        this.persist(setTerm(this.book, this.book.termStart, n), true)
      } else if (this.editor === 'periods') {
        const parsedStarts: number[] = this.starts.map((text: string) => parseClock(text))
        const parsedEnds: number[] = this.ends.map((text: string) => parseClock(text))
        this.persist(setPreferences(this.book, parsedStarts, parsedEnds, this.book.showWeekends, this.book.reminderLead), true)
      } else if (this.editor === 'delete') {
        this.persist(deleteCourse(this.book, this.deleting.id), true)
      }
    } catch (error) {
      this.message = (error as Error).message
    }
  }

  private showWeekend(value: boolean): void {
    this.persist(setPreferences(this.book, this.book.starts, this.book.ends, value, this.book.reminderLead), false)
  }

  private toggleCourseVisibility(course: Course): void {
    try {
      const copy: Course = copyCourse(course)
      copy.hidden = !copy.hidden
      this.persist(saveCourse(this.book, copy), false)
    } catch (error) {
      this.message = (error as Error).message
    }
  }

  private allVisible(): void {
    try {
      let next: ScheduleData = this.book
      for (const c of this.book.courses) {
        if (!c.hidden) continue
        const row: Course = copyCourse(c)
        row.hidden = false
        next = saveCourse(next, row)
      }
      this.persist(next, false)
    } catch (error) {
      this.message = (error as Error).message
    }
  }

  private courseList(manual: boolean): Course[] {
    return this.book.courses.filter((c: Course) => (c.source === 'manual') === manual)
      .sort((a: Course, b: Course) => a.day - b.day || a.first - b.first)
  }

  private chooseDelete(course: Course): void {
    this.deleting = course
    this.openEditor('delete')
  }

  @Builder
  private divider(indent: number) {
    Divider()
      .strokeWidth(0.5)
      .color($r('app.color.nishi_sched_line'))
      .margin({ left: indent })
  }

  @Builder
  private textButton(content: string, color: ResourceColor, action: () => void) {
    Button(content, { type: ButtonType.Normal })
      .fontSize(13)
      .fontColor(color)
      .backgroundColor(Color.Transparent)
      .constraintSize({ minHeight: 42 })
      .enabled(!this.busy)
      .borderRadius(12)
      .onClick(() => action())
  }

  @Builder
  private footer(text: () => string) {
    Text(text())
      .width('100%')
      .fontSize(12)
      .lineHeight(18)
      .fontColor($r('app.color.nishi_sched_gray'))
      .padding({ left: 4, right: 4 })
  }

  @Builder
  private settingRow(title: string, icon: Resource, subtitle: () => string, trail: () => string, action: () => void) {
    Row({ space: 12 }) {
      Image(icon).width(24).height(24).fillColor($r('app.color.nishi_sched_brand_ink')).accessibilityLevel('no')
      Column({ space: 3 }) {
        Text(title)
          .width('100%')
          .fontSize(15)
          .lineHeight(20)
          .fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.nishi_sched_ink'))
        if (subtitle()) {
          Text(subtitle())
            .fontSize(12)
            .lineHeight(17)
            .fontColor($r('app.color.nishi_sched_gray'))
            .width('100%')
        }
      }
      .layoutWeight(1)
      .alignItems(HorizontalAlign.Start)
      if (trail()) {
        Text(trail()).fontSize(12).fontColor($r('app.color.nishi_sched_gray'))
      }
      Image($r('app.media.nishi_sched_right'))
        .width(20)
        .height(20)
        .fillColor($r('app.color.nishi_sched_gray'))
        .accessibilityLevel('no')
    }
    .width('100%')
    .constraintSize({ minHeight: subtitle() ? 72 : 56 })
    .padding({ left: 16, right: 16, top: 10, bottom: 10 })
    .enabled(!this.busy)
    .onClick(() => action())
  }

  @Builder
  private settingValue(title: string, value: () => string) {
    Row({ space: 12 }) {
      Text(title).fontSize(14).fontColor($r('app.color.nishi_sched_mid')).layoutWeight(2)
      Text(value() || '暂无信息').fontSize(13).fontColor($r('app.color.nishi_sched_gray')).layoutWeight(3)
    }
    .width('100%')
    .padding(16)
  }

  @Builder
  private header() {
    Row() {
      Button({ type: ButtonType.Circle }) {
        Image($r('app.media.nishi_sched_back'))
          .width(24)
          .height(24)
          .fillColor($r('app.color.nishi_sched_ink'))
          .accessibilityLevel('no')
      }
      .width(48)
      .height(48)
      .backgroundColor(Color.Transparent)
      .padding(0)
      .accessibilityText('返回')
      .onClick(() => this.back())
      Text(this.title())
        .layoutWeight(1)
        .fontSize(22)
        .lineHeight(28)
        .fontWeight(FontWeight.Bold)
        .fontColor($r('app.color.nishi_sched_ink'))
    }
    .width('100%')
    .constraintSize({ minHeight: 48 })
  }

  @Builder
  private rootSettings() {
    Column() {
      this.settingRow('学期设置', $r('app.media.nishi_sched_calendar'), () => this.weekText(), () => '', () => this.go('term'))
      this.divider(52)
      this.settingRow('上课时间', $r('app.media.nishi_sched_clock'), () => '', () => '', () => this.go('periods'))
      this.divider(52)
      Row({ space: 12 }) {
        Image($r('app.media.nishi_sched_calendar'))
          .width(24)
          .height(24)
          .fillColor($r('app.color.nishi_sched_brand_ink'))
          .accessibilityLevel('no')
        Column({ space: 3 }) {
          Text('显示周末')
            .fontSize(15)
            .lineHeight(20)
            .fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.nishi_sched_ink'))
            .width('100%')
          Text('在课程表中显示周六 / 周日')
            .fontSize(12)
            .lineHeight(17)
            .fontColor($r('app.color.nishi_sched_gray'))
            .width('100%')
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
        Toggle({ type: ToggleType.Switch, isOn: this.book.showWeekends })
          .selectedColor($r('app.color.nishi_sched_brand'))
          .width(52)
          .height(32)
          .enabled(!this.busy)
          .accessibilityText('显示周末')
          .onChange((on: boolean) => { if (on !== this.book.showWeekends) this.showWeekend(on) })
      }
      .width('100%')
      .constraintSize({ minHeight: 72 })
      .padding({ left: 16, right: 16, top: 10, bottom: 10 })
    }
    .width('100%')
    .borderRadius(16)
    .backgroundColor($r('app.color.nishi_sched_section'))
    Column() {
      this.settingRow('管理已添加课程', $r('app.media.nishi_sched_list'), () => '', () => '', () => this.go('courses'))
    }
    .width('100%')
    .borderRadius(16)
    .backgroundColor($r('app.color.nishi_sched_section'))
  }

  @Builder
  private termSettings() {
    Column() {
      this.settingValue('当前学期', () => termLabel(termOf(this.book), false))
      this.settingRow('第一周第一天', $r('app.media.nishi_sched_calendar'), () => '', () => this.book.termStart,
        () => this.openEditor('date'))
      this.divider(52)
      this.settingRow('学期周数', $r('app.media.nishi_sched_calendar'), () => '', () => this.book.termWeeks.toString() + ' 周',
        () => this.openEditor('weeks'))
    }
    .width('100%')
    .borderRadius(16)
    .backgroundColor($r('app.color.nishi_sched_section'))
    this.footer(() => this.weekText())
  }

  @Builder
  private periodSettings() {
    Column() {
      ForEach(PERIODS, (n: number) => {
        this.settingValue('第 ' + n.toString() + ' 节', () => periodStart(n, this.book) + ' – ' + periodEnd(n, this.book))
      }, (n: number) => n.toString())
      this.settingRow('编辑上课时间', $r('app.media.nishi_sched_edit'), () => '', () => '', () => this.openEditor('periods'))
    }
    .width('100%')
    .borderRadius(16)
    .backgroundColor($r('app.color.nishi_sched_section'))
  }

  @Builder
  private courseSection(manual: boolean) {
    Text((manual ? '手动添加' : '教务课程') + ' · ' + this.courseList(manual).length.toString() + ' 项')
      .width('100%')
      .fontSize(13)
      .fontColor($r('app.color.nishi_sched_gray'))
      .padding({ top: 4, left: 4 })
    Column() {
      ForEach(this.courseList(manual), (c: Course) => {
        Row({ space: 6 }) {
          Column({ space: 3 }) {
            Text(c.name)
              .fontSize(14)
              .fontColor(c.hidden && !manual ? $r('app.color.nishi_sched_gray') : $r('app.color.nishi_sched_ink'))
              .decoration({ type: c.hidden && !manual ? TextDecorationType.LineThrough : TextDecorationType.None })
            Text((manual ? '' : '周' + CN_DAYS[c.day - 1] + ' ') + '第' + c.first.toString() + '-' + c.last.toString() +
              '节 · ' + (manual ? '' : ((c.place || '待定') + ' · ' + (c.teacher || '—') + ' · ')) + formatWeeks(c.weeks) + '周')
              .fontSize(11)
              .lineHeight(16)
              .fontColor($r('app.color.nishi_sched_gray'))
          }
          .layoutWeight(1)
          .alignItems(HorizontalAlign.Start)
          if (manual) {
            this.textButton('删除', $r('app.color.nishi_sched_danger'), () => this.chooseDelete(c))
          } else {
            this.textButton(c.hidden ? '显示' : '隐藏', $r('app.color.nishi_sched_brand_ink'), () => this.toggleCourseVisibility(c))
          }
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 10, bottom: 10 })
      }, (c: Course) => c.id.toString() + ':' + (c.hidden ? 'H' : 'S'))
    }
    .width('100%')
    .borderRadius(16)
    .backgroundColor($r('app.color.nishi_sched_section'))
  }

  @Builder
  private manageCourses() {
    this.footer(() => '教务课程隐藏仅影响本地显示，不影响同步数据')
    if (this.book.courses.some((c: Course) => c.hidden)) {
      this.textButton('恢复全部隐藏课程', $r('app.color.nishi_sched_brand_ink'), () => this.allVisible())
    }
    if (this.book.courses.length === 0) {
      this.footer(() => '暂无课程数据，可先同步或在首页添加课程')
    }
    if (this.courseList(false).length > 0) {
      this.courseSection(false)
    }
    if (this.courseList(true).length > 0) {
      this.courseSection(true)
    }
  }

  @Builder
  private editClock(index: number, isStart: boolean) {
    TextInput({ text: isStart ? this.starts[index - 1] : this.ends[index - 1], placeholder: '08:00' })
      .fontSize(12)
      .height(42)
      .layoutWeight(1)
      .constraintSize({ maxWidth: 86 })
      .maxLength(5)
      .fontColor($r('app.color.nishi_sched_ink'))
      .backgroundColor(Color.Transparent)
      .border({ width: 1, color: $r('app.color.nishi_sched_gray') })
      .borderRadius(5)
      .accessibilityText('第 ' + index.toString() + ' 节' + (isStart ? '开始' : '结束') + '时间')
      .onChange((value: string) => {
        if (isStart) this.starts[index - 1] = value
        else this.ends[index - 1] = value
        this.message = ''
      })
  }

  @Builder
  private editorContents() {
    Stack({ alignContent: Alignment.Center }) {
      Row().width('100%').height('100%').backgroundColor('#52000000')
        .onClick(() => { if (!this.busy) this.closeDialog() })
      Column({ space: 10 }) {
        Text(this.editor === 'weeks' ? '学期周数' : (this.editor === 'periods' ? '作息时间' : '删除手动课程？'))
          .width('100%')
          .fontSize(22)
          .lineHeight(28)
          .fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.nishi_sched_ink'))
        if (this.editor === 'weeks') {
          TextInput({ text: this.weeks, placeholder: '4–30 周' })
            .type(InputType.Number)
            .maxLength(2)
            .fontSize(14)
            .height(50)
            .fontColor($r('app.color.nishi_sched_ink'))
            .backgroundColor(Color.Transparent)
            .border({ width: 1, color: $r('app.color.nishi_sched_gray') })
            .borderRadius(5)
            .onChange((value: string) => { this.weeks = value; this.message = '' })
        } else if (this.editor === 'periods') {
          Scroll() {
            Column({ space: 8 }) {
              ForEach(PERIODS, (n: number) => {
                Row({ space: 8 }) {
                  Text('第' + n.toString() + '节')
                    .fontSize(13)
                    .width(46)
                    .fontColor($r('app.color.nishi_sched_mid'))
                  this.editClock(n, true)
                  Text('–').fontSize(13).fontColor($r('app.color.nishi_sched_gray'))
                  this.editClock(n, false)
                }
                .width('100%')
              }, (n: number) => n.toString())
            }
            .width('100%')
          }
          .width('100%')
          .constraintSize({ maxHeight: '56%' })
          .scrollBar(BarState.Auto)
        } else {
          Text(this.deleting.name).fontSize(14).width('100%').fontColor($r('app.color.nishi_sched_ink'))
        }
        if (this.message) {
          Text(this.message).fontSize(12).width('100%').fontColor($r('app.color.nishi_sched_danger'))
        }
        Row() {
          Blank().layoutWeight(1)
          this.textButton('取消', $r('app.color.nishi_sched_brand_ink'), () => this.closeDialog())
          this.textButton(this.editor === 'delete' ? '删除' : '保存',
            this.editor === 'delete' ? $r('app.color.nishi_sched_danger') : $r('app.color.nishi_sched_brand_ink'),
            () => this.saveEditor())
        }
        .width('100%')
      }
      .width('85%')
      .constraintSize({ maxWidth: 420 })
      .padding(24)
      .borderRadius(20)
      .backgroundColor($r('app.color.nishi_sched_section'))
    }
    .width('100%')
    .height('100%')
  }

  build() {
    Scroll(this.scroller) {
      Column({ space: 16 }) {
        this.header()
        if (this.loading || this.failed) {
          this.footer(() => this.loading ? '正在读取课表…' : '课表暂时无法读取')
          if (this.failed) {
            this.textButton('重试', $r('app.color.nishi_sched_brand_ink'), () => this.reload())
          }
        } else if (this.section === 'term') {
          this.termSettings()
        } else if (this.section === 'periods') {
          this.periodSettings()
        } else if (this.section === 'courses') {
          this.manageCourses()
        } else {
          this.rootSettings()
        }
        if (this.message && !this.dialogOpen) {
          Text(this.message).fontSize(12).lineHeight(18).fontColor($r('app.color.nishi_sched_danger'))
        }
        Blank().height(112)
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
      .padding({ left: 16, right: 16, top: 16 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.Top)
    .backgroundColor($r('app.color.nishi_sched_pane'))
    .bindContentCover(this.dialogOpen, this.editorContents(), {
      modalTransition: ModalTransition.ALPHA,
      backgroundColor: Color.Transparent,
      onDisappear: () => {
        this.dialogOpen = false
        AppStorage.setOrCreate<boolean>('nishiProfileEditing', false)
      }
    })
  }
}
