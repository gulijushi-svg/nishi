import { common } from '@kit.AbilityKit'
import {
  Course, ScheduleData, browseWeek, copyCourse, defaultStart, deleteCourse, formatWeeks, initialSchedule,
  saveCourse, setPreferences, setTerm, slotText, teachingWeek, todayISO
} from './ScheduleModel'
import { CN_DAYS, PERIODS, YearTerm, termOf } from './ScheduleParity'
import { commitSchedule, readSchedule } from './ScheduleStore'
import { selectScheduleTerm } from './ScheduleTermStore'
import { IOSScheduleStepper } from './IOSScheduleStepper'
import { IOSCourseEditor } from './IOSCourseEditor'
import { IOSInlineNavigationBar } from '../../ui/ios/IOSVisuals'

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
  @State private message: string = ''
  @State private year: number = 0
  @State private semester: number = 1
  @State private startDate: string = ''
  @State private weeks: number = 18
  @State private starts: number[] = []
  @State private ends: number[] = []
  @State private invalid: string = ''
  @State private courseOpen: boolean = false
  @State private selectedCourse: Course = new Course()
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
        this.go(this.initialSection === 'termSettings' ? 'term' :
          this.initialSection === 'periodSettings' ? 'periods' : 'courses')
      } else if (!this.opened && ['date', 'weeks', 'periods'].includes(this.initialSection)) {
        this.opened = true
        this.go(this.initialSection === 'periods' ? 'periods' : 'term')
        if (this.initialSection === 'date') {
          setTimeout(() => { if (this.live) this.pickDate() }, 0)
        }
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
    if (this.section === 'periods') return '作息时间'
    if (this.section === 'courses') return '课程管理'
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
    this.message = ''
    this.invalid = ''
    if (section === 'term') {
      const identity: YearTerm = termOf(this.book)
      this.year = identity.year
      this.semester = identity.term
      this.startDate = this.book.termStart
      this.weeks = this.book.termWeeks
    } else if (section === 'periods') {
      this.starts = this.book.starts.slice()
      this.ends = this.book.ends.slice()
    }
    this.section = section
    this.scroller.scrollEdge(Edge.Top)
  }

  private leave(): void {
    if (this.section !== 'home' && this.initialSection === '') this.go('home')
    else this.onBack()
  }

  private back(): void {
    if (!this.live || this.busy) return
    if (this.courseOpen) this.closeCourse()
    else this.leave()
  }

  private firstYear(): number {
    return Math.max(2000, termOf(this.book).year - 2)
  }

  private yearLabel(year: number): string {
    return year.toString() + '-' + (year + 1).toString()
  }

  private yearOptions(): SelectOption[] {
    const choices: SelectOption[] = []
    const last: number = Math.min(2099, termOf(this.book).year + 1)
    for (let y: number = this.firstYear(); y <= last; y++) {
      choices.push({ value: this.yearLabel(y) })
    }
    return choices
  }

  private weekPreview(): string {
    const draft: ScheduleData = new ScheduleData()
    draft.termStart = this.startDate
    draft.termWeeks = this.weeks
    return '第 ' + browseWeek(draft, todayISO()).toString() + ' 周'
  }

  private pickDate(): void {
    const parts: string[] = this.startDate.split('-')
    CalendarPickerDialog.show({
      selected: new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])),
      backgroundColor: $r('app.color.nishi_ios_card'),
      onAccept: (date: Date) => {
        if (!this.live) return
        const iso: string = date.getFullYear().toString() + '-' +
          (date.getMonth() + 1).toString().padStart(2, '0') + '-' + date.getDate().toString().padStart(2, '0')
        if (!iso.startsWith('20')) {
          this.message = '学期应在 2000 至 2099 年之间'
          return
        }
        this.startDate = iso
        this.message = ''
      }
    })
  }

  private pickTime(n: number, isStart: boolean): void {
    const minutes: number = isStart ? this.starts[n - 1] : this.ends[n - 1]
    const selected = new Date()
    selected.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0)
    this.getUIContext().showTimePickerDialog({
      selected: selected,
      useMilitaryTime: true,
      backgroundColor: $r('app.color.nishi_ios_card'),
      onAccept: (time: TimePickerResult) => {
        if (!this.live) return
        const value: number = time.hour * 60 + time.minute
        if (isStart) this.starts[n - 1] = value
        else this.ends[n - 1] = value
        this.message = ''
        this.invalid = ''
        try {
          setPreferences(this.book, this.starts, this.ends, this.book.showWeekends, this.book.reminderLead)
        } catch (error) {
          this.invalid = (error as Error).message
        }
      }
    })
  }

  private async persist(next: ScheduleData, close: boolean = false): Promise<void> {
    if (this.busy || this.loading || this.failed) return
    this.busy = true
    this.message = ''
    try {
      const context: common.Context | undefined = this.getUIContext().getHostContext()
      if (!context) throw new Error('NO_CONTEXT')
      const value: ScheduleData = this.section === 'term' ?
        await selectScheduleTerm(context, this.book, this.year, this.semester,
          { start: next.termStart, weeks: next.termWeeks }) :
        await commitSchedule(context, next)
      if (!this.live) return
      this.book = value
      if (close) this.leave()
    } catch {
      if (this.live) this.message = '未能保存，原课表未修改。请重新打开设置后再试。'
    } finally {
      if (this.live) this.busy = false
    }
  }

  private saveEditor(): void {
    if (this.invalid) return
    try {
      if (this.section === 'term') {
        this.persist(setTerm(this.book, this.startDate, this.weeks), true)
      } else if (this.section === 'periods') {
        this.persist(setPreferences(this.book, this.starts, this.ends, this.book.showWeekends, this.book.reminderLead), true)
      }
    } catch (error) {
      this.message = (error as Error).message
    }
  }

  private restoreDefaults(): void {
    const defaults: ScheduleData = new ScheduleData()
    this.starts = defaults.starts
    this.ends = defaults.ends
    this.invalid = ''
    this.persist(setPreferences(this.book, this.starts, this.ends, this.book.showWeekends, this.book.reminderLead))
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
    return this.book.courses.filter((c: Course) => manual ? c.source === 'manual' : c.hidden)
  }

  private editCourse(course: Course): void {
    this.selectedCourse = course
    this.message = ''
    this.courseOpen = true
    AppStorage.setOrCreate<boolean>('nishiProfileEditing', true)
  }

  private closeCourse(): void {
    this.courseOpen = false
    AppStorage.setOrCreate<boolean>('nishiProfileEditing', false)
  }

  private chooseDelete(course: Course): void {
    this.getUIContext().showAlertDialog({
      title: '删除自定义课程？',
      message: course.name,
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: {
        value: '删除',
        fontColor: $r('app.color.nishi_ios_red'),
        action: () => { if (this.live && !this.busy) this.persist(deleteCourse(this.book, course.id)) }
      }
    })
  }
  @Builder
  private divider(indent: number) {
    Divider()
      .strokeWidth(0.5)
      .color($r('app.color.nishi_ios_line'))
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
  private heading(value: string) {
    Text(value).width('100%').fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
      .padding({ left: 16, bottom: 7 })
  }

  @Builder
  private header() {
    Stack({ alignContent: Alignment.End }) {
      IOSInlineNavigationBar({ title: this.title(), backLabel: '返回', onBack: () => this.back() })
      if (!this.loading && !this.failed && (this.section === 'term' || this.section === 'periods')) {
        Button('保存', { type: ButtonType.Normal })
          .height(44).fontSize(17).fontWeight(600).padding({ left: 16, right: 16 })
          .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
          .enabled(!this.busy && !this.invalid)
          .onClick(() => this.saveEditor())
      } else if (!this.loading && !this.failed && this.section === 'courses') {
        Button({ type: ButtonType.Circle }) {
          Image($r('app.media.nishi_ios_sched_add')).width(23).height(23).accessibilityLevel('no')
        }.width(44).height(44).margin({ right: 5 }).padding(0).backgroundColor(Color.Transparent)
          .enabled(!this.busy).accessibilityText('添加自定义课程').onClick(() => this.editCourse(new Course()))
      }
    }.width('100%')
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
  private label(value: string) {
    Text(value).fontSize(17).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
  }

  @Builder
  private pickerButton(value: () => string, name: string, action: () => void) {
    Button(value(), { type: ButtonType.Normal })
      .fontSize(17).fontWeight(400).fontColor($r('app.color.nishi_ios_ink'))
      .backgroundColor($r('app.color.nishi_ios_surface')).borderRadius(8)
      .constraintSize({ minHeight: 34 }).padding({ left: 11, right: 11 })
      .accessibilityText(name + '，' + value()).onClick(() => action())
  }

  @Builder
  private formAction(title: string, action: () => void) {
    Text(title).width('100%').fontSize(17).fontColor($r('app.color.nishi_ios_accent_ink'))
      .constraintSize({ minHeight: 46 }).padding({ left: 16, right: 16, top: 10, bottom: 10 })
      .focusable(true).onClick(() => action())
  }

  @Builder
  private termSettings() {
    Column() {
      this.heading('学期')
      Column() {
        Row() {
          this.label('学年')
          Select(this.yearOptions()).selected(this.year - this.firstYear()).value(this.yearLabel(this.year))
            .font({ size: 17, weight: 400 }).fontColor($r('app.color.nishi_ios_secondary'))
            .backgroundColor(Color.Transparent).accessibilityText('学年，' + this.yearLabel(this.year))
            .onSelect((index: number) => {
              this.year = this.firstYear() + index
              this.message = ''
            })
        }.width('100%').constraintSize({ minHeight: 46 }).padding({ left: 16, right: 4 })
        this.divider(16)
        Row() {
          this.label('学期')
          Select([{ value: '第 1 学期' }, { value: '第 2 学期' }, { value: '第 3 学期' }])
            .selected(this.semester - 1).value('第 ' + this.semester.toString() + ' 学期')
            .font({ size: 17, weight: 400 }).fontColor($r('app.color.nishi_ios_secondary'))
            .backgroundColor(Color.Transparent).accessibilityText('第 ' + this.semester.toString() + ' 学期')
            .onSelect((index: number) => {
              this.semester = index + 1
              this.message = ''
            })
        }.width('100%').constraintSize({ minHeight: 46 }).padding({ left: 16, right: 4 })
      }.width('100%').borderRadius(12).backgroundColor($r('app.color.nishi_ios_card'))
    }.width('100%')
    Column() {
      this.heading('开学与周数')
      Column() {
        Row() {
          this.label('开学日期')
          this.pickerButton(() => this.startDate, '开学日期', () => this.pickDate())
        }.width('100%').constraintSize({ minHeight: 48 }).padding({ left: 16, right: 16, top: 6, bottom: 6 })
        this.divider(16)
        IOSScheduleStepper({ label: '学期周数 ' + this.weeks.toString(), value: this.weeks,
          onValue: (value: number) => { this.weeks = value; this.message = '' } })
        this.divider(16)
        Row() {
          this.label('今天所在周')
          Text(this.weekPreview()).fontSize(17).fontColor($r('app.color.nishi_ios_secondary'))
        }.width('100%').constraintSize({ minHeight: 46 }).padding({ left: 16, right: 16 })
        this.divider(16)
        this.formAction('填入该学期推荐开学周一', () => {
          this.startDate = defaultStart(this.year, this.semester)
          this.message = ''
        })
      }.width('100%').borderRadius(12).backgroundColor($r('app.color.nishi_ios_card'))
    }.width('100%')
    Text('第 1 周从开学日期当天算起。推荐日期是该学期常见开学日所在的周一，保存后课表和小组件会一起更新。')
      .width('100%').fontSize(13).lineHeight(19).fontColor($r('app.color.nishi_ios_secondary'))
      .padding(16).borderRadius(12).backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private clockRow(n: number, isStart: boolean) {
    Row() {
      this.label(isStart ? '开始' : '结束')
      this.pickerButton(() => slotText(isStart ? this.starts[n - 1] : this.ends[n - 1]),
        '第 ' + n.toString() + ' 节' + (isStart ? '开始' : '结束'), () => this.pickTime(n, isStart))
    }.width('100%').constraintSize({ minHeight: 48 }).padding({ left: 16, right: 16, top: 6, bottom: 6 })
  }

  @Builder
  private periodSettings() {
    Column() {
      this.formAction('恢复默认作息', () => this.restoreDefaults())
    }.width('100%').borderRadius(12).backgroundColor($r('app.color.nishi_ios_card'))
    ForEach(PERIODS, (n: number) => {
      Column() {
        this.heading('第 ' + n.toString() + ' 节')
        Column() {
          this.clockRow(n, true)
          this.divider(16)
          this.clockRow(n, false)
        }.width('100%').borderRadius(12).backgroundColor($r('app.color.nishi_ios_card'))
      }.width('100%')
    }, (n: number) => n.toString())
  }
  private courseSummary(c: Course, manual: boolean): string {
    const prefix: string = !manual && c.source === 'manual' ? '自建 · ' : ''
    const timing: string = '周' + CN_DAYS[c.day - 1] + ' 第 ' + c.first + '–' + c.last + ' 节'
    return prefix + timing + (manual ? ' · ' + formatWeeks(c.weeks) + '周' + (c.place ? ' · ' + c.place : '') : '')
  }

  @Builder
  private courseSection(manual: boolean) {
    Column() {
      this.heading((manual ? '自定义课程（' : '已隐藏课程（') + this.courseList(manual).length.toString() + '）')
      Column() {
        if (this.courseList(manual).length === 0) {
          Text(manual ? '暂无自定义课程，点击右上角 + 可添加。' : '当前没有隐藏任何课表课程。')
            .fontSize(15).fontColor($r('app.color.nishi_ios_secondary')).width('100%').padding(16)
        } else {
          ForEach(this.courseList(manual), (c: Course, index: number) => {
            if (index > 0) this.divider(16)
            Row({ space: 8 }) {
              Column({ space: 3 }) {
                Text(c.name).fontSize(17).fontWeight(500).fontColor($r('app.color.nishi_ios_ink'))
                Text(this.courseSummary(c, manual)).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
              }.layoutWeight(1).alignItems(HorizontalAlign.Start).focusable(manual).accessibilityGroup(true)
                .accessibilityDescription(manual ? '编辑自定义课程' : '')
                .onClick(() => { if (manual) this.editCourse(c) })
              if (manual) {
                this.textButton('删除', $r('app.color.nishi_ios_red'), () => this.chooseDelete(c))
              } else {
                this.textButton('恢复', $r('app.color.nishi_ios_accent_ink'), () => this.toggleCourseVisibility(c))
              }
            }.width('100%').padding({ left: 16, right: 4, top: 8, bottom: 8 })
          }, (c: Course) => c.id.toString() + '-' + this.book.revision.toString())
          if (!manual) {
            this.divider(16)
            this.formAction('全部恢复显示', () => this.allVisible())
          }
        }
      }.width('100%').borderRadius(12).backgroundColor($r('app.color.nishi_ios_card'))
    }.width('100%')
  }

  @Builder
  private manageCourses() {
    this.courseSection(true)
    this.courseSection(false)
  }

  @Builder
  private editorSheet() {
    IOSCourseEditor({ book: this.book, course: this.selectedCourse,
      onCancel: () => this.closeCourse(),
      onSaved: (updated: ScheduleData) => {
        this.book = updated
        this.closeCourse()
      }
    })
  }
  build() {
    Column() {
      this.header()
      if (this.invalid || this.message) {
        Text(this.invalid || this.message).width('100%').fontSize(14).fontColor($r('app.color.nishi_ios_red'))
          .padding({ left: 20, right: 20, top: 8, bottom: 8 })
      }
      Scroll(this.scroller) {
        Column({ space: 22 }) {
          if (this.loading || this.failed) {
            this.footer(() => this.loading ? '正在读取课表…' : '课表暂时无法读取')
            if (this.failed) {
              this.textButton('重试', $r('app.color.nishi_ios_accent_ink'), () => this.reload())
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
        }
        .width('100%')
        .enabled(!this.busy)
        .alignItems(HorizontalAlign.Start)
        .padding({ left: 16, right: 16, top: 16, bottom: 34 })
      }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
      .width('100%')
      .layoutWeight(1)
      .align(Alignment.Top)
    }
    .width('100%')
    .height('100%')
    .justifyContent(FlexAlign.Start)
    .backgroundColor($r('app.color.nishi_ios_canvas'))
    .bindSheet(this.courseOpen, this.editorSheet(), {
      height: SheetSize.LARGE,
      showClose: false,
      dragBar: true,
      backgroundColor: $r('app.color.nishi_ios_canvas'),
      onDisappear: () => this.closeCourse()
    })
  }
}
