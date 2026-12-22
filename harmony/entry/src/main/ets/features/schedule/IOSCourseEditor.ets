import { common } from '@kit.AbilityKit'
import { Course, DAY_LABELS, ScheduleData, initialSchedule } from './ScheduleModel'
import { commitSchedule } from './ScheduleStore'
import { CourseEditorDraft, courseDraft, saveCustomCourse } from './CourseEditorModel'
import { IOSScheduleStepper } from './IOSScheduleStepper'

/** CourseEditorSheet is shared by the three schedule modes, Home and Profile. */
@Component
export struct IOSCourseEditor {
  @Prop book: ScheduleData = initialSchedule()
  @Prop course: Course = new Course()
  onCancel: () => void = () => {}
  onSaved: (book: ScheduleData) => void = () => {}
  @State private draft: CourseEditorDraft = new CourseEditorDraft()
  @State private busy: boolean = false
  @State private problem: string = ''
  private revision: number = 0
  private live: boolean = false

  aboutToAppear(): void {
    this.live = true
    this.revision = this.book.revision
    this.draft = courseDraft(this.book, this.course)
  }

  aboutToDisappear(): void {
    this.live = false
  }

  private async save(): Promise<void> {
    if (this.busy || !this.draft.name.trim()) return
    if (this.revision !== this.book.revision) {
      this.problem = '课表已更新，请重新打开编辑。'
      return
    }
    let candidate: ScheduleData
    try {
      candidate = saveCustomCourse(this.book, this.course, this.draft)
    } catch (error) {
      this.problem = (error as Error).message
      return
    }
    this.busy = true
    try {
      const context: common.Context | undefined = this.getUIContext().getHostContext()
      if (!context) throw new Error('NO_CONTEXT')
      const saved: ScheduleData = await commitSchedule(context, candidate)
      if (this.live) this.onSaved(saved)
    } catch {
      if (this.live) this.problem = '未能保存，请重新打开课表再试。'
    } finally {
      if (this.live) this.busy = false
    }
  }

  private maxWeek(): number {
    return Math.max(this.book.termWeeks, this.course.throughWeek ?? this.course.weeks[this.course.weeks.length - 1] ?? 1)
  }

  private weekdays(): SelectOption[] {
    return DAY_LABELS.map((name: string): SelectOption => ({ value: name }))
  }

  @Builder
  private header() {
    Row() {
      Button('取消', { type: ButtonType.Normal }).height(44).fontSize(17).padding(0)
        .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
        .onClick(() => this.onCancel())
      Text(this.course.id > 0 ? '编辑自定义课程' : '添加自定义课程')
        .layoutWeight(1).textAlign(TextAlign.Center).fontSize(17).fontWeight(600)
        .fontColor($r('app.color.nishi_ios_ink'))
      Button('保存', { type: ButtonType.Normal }).height(44).fontSize(17).fontWeight(600).padding(0)
        .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
        .enabled(this.draft.name.trim().length > 0).onClick(() => this.save())
    }.width('100%').padding({ left: 16, right: 16 })
  }

  @Builder
  private heading(title: string) {
    Text(title).width('100%').fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
      .padding({ left: 16, bottom: 7 })
  }

  @Builder
  private divider() {
    Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 16 })
  }

  @Builder
  private formField(title: string, value: () => string, max: number, update: (s: string) => void) {
    TextInput({ text: value(), placeholder: title }).width('100%').height(46)
      .fontSize(17).maxLength(max).fontColor($r('app.color.nishi_ios_ink'))
      .padding({ left: 16, right: 16 }).placeholderColor($r('app.color.nishi_ios_tertiary'))
      .backgroundColor(Color.Transparent).accessibilityText(title)
      .onChange((text: string) => { update(text); this.problem = '' })
  }

  @Builder
  private basicInfo() {
    Column() {
      this.heading('基本信息')
      Column() {
        this.formField('课程名称（必填）', () => this.draft.name, 64, (s: string) => { this.draft.name = s })
        this.divider()
        this.formField('上课地点', () => this.draft.place, 64, (s: string) => { this.draft.place = s })
        this.divider()
        this.formField('任课教师', () => this.draft.teacher, 40, (s: string) => { this.draft.teacher = s })
      }.width('100%').borderRadius(12).backgroundColor($r('app.color.nishi_ios_card'))
    }.width('100%')
  }

  @Builder
  private timing() {
    Column() {
      this.heading('时间安排')
      Column() {
        Row() {
          Text('星期').layoutWeight(1).fontSize(17).fontColor($r('app.color.nishi_ios_ink'))
          Select(this.weekdays()).selected(this.draft.day - 1).value(DAY_LABELS[this.draft.day - 1])
            .font({ size: 17, weight: 400 }).fontColor($r('app.color.nishi_ios_secondary'))
            .backgroundColor(Color.Transparent).accessibilityText('星期，' + DAY_LABELS[this.draft.day - 1])
            .onSelect((index: number) => { this.draft.day = index + 1; this.problem = '' })
        }.width('100%').constraintSize({ minHeight: 46 }).padding({ left: 16, right: 4 })
        this.divider()
        IOSScheduleStepper({ label: '开始第 ' + this.draft.first + ' 节', value: this.draft.first, maximum: 13,
          onValue: (n: number) => {
            this.draft.first = n
            this.draft.last = Math.max(n, this.draft.last)
            this.problem = ''
          } })
        this.divider()
        IOSScheduleStepper({ label: '结束第 ' + this.draft.last + ' 节', value: this.draft.last,
          minimum: this.draft.first, maximum: 13, onValue: (n: number) => { this.draft.last = n; this.problem = '' } })
        this.divider()
        IOSScheduleStepper({ label: '起始第 ' + this.draft.from + ' 周', value: this.draft.from, maximum: this.maxWeek(),
          onValue: (n: number) => {
            this.draft.from = n
            this.draft.through = Math.max(n, this.draft.through)
            this.problem = ''
          } })
        this.divider()
        IOSScheduleStepper({ label: '结束第 ' + this.draft.through + ' 周', value: this.draft.through,
          minimum: this.draft.from, maximum: this.maxWeek(),
          onValue: (n: number) => { this.draft.through = n; this.problem = '' } })
        this.divider()
        Row() {
          ForEach(['全部周', '仅单周', '仅双周'], (text: string, index: number) => {
            Button(text, { type: ButtonType.Normal }).layoutWeight(1).fontSize(14).height(30).padding(0).borderRadius(7)
              .fontWeight(this.draft.parity === index ? 600 : 400).fontColor($r('app.color.nishi_ios_ink'))
              .backgroundColor(this.draft.parity === index ? $r('app.color.nishi_ios_sched_selected') : Color.Transparent)
              .accessibilityText(text + (this.draft.parity === index ? '，已选' : ''))
              .onClick(() => { this.draft.parity = index; this.problem = '' })
          }, (text: string) => text)
        }.padding(2).borderRadius(9).backgroundColor($r('app.color.nishi_ios_sched_segment'))
          .margin({ left: 16, right: 16, top: 8, bottom: 8 })
      }.width('100%').borderRadius(12).backgroundColor($r('app.color.nishi_ios_card'))
    }.width('100%')
  }

  build() {
    Column() {
      this.header()
      if (this.problem) {
        Text(this.problem).width('100%').fontSize(14).fontColor($r('app.color.nishi_ios_red'))
          .padding({ left: 16, right: 16, bottom: 8 })
      }
      Scroll() {
        Column({ space: 22 }) {
          this.basicInfo()
          this.timing()
        }.width('100%').padding({ left: 16, right: 16, top: 16, bottom: 34 })
      }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').layoutWeight(1).align(Alignment.Top)
    }.width('100%').height('100%').enabled(!this.busy).backgroundColor($r('app.color.nishi_ios_canvas'))
  }
}
