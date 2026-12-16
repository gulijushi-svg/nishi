import { common } from '@kit.AbilityKit'
import { Course, ScheduleData, deleteCourse, formatWeeks, initialSchedule, periodEnd, periodStart } from './ScheduleModel'
import { commitSchedule } from './ScheduleStore'
import { IOSCourseEditor } from './IOSCourseEditor'
import { CourseNotes } from '../study/CourseNotes'

/** Shared local course detail for the timetable and Home's two course tap areas. */
@Component
export struct IOSCourseDetail {
  @Prop course: Course = new Course()
  @Prop book: ScheduleData = initialSchedule()
  @Prop busy: boolean = false
  @Prop errorText: string = ''
  @StorageProp('nishiCourseNoteEditing') notesEditing: boolean = false
  @State private editing: boolean = false
  @State private deleting: boolean = false
  @State private failure: string = ''
  private live: boolean = false
  private revision: number = 0
  onClose: () => void = () => {}
  onHide: ((course: Course) => void) | undefined = undefined

  aboutToAppear(): void {
    this.revision = this.book.revision
    this.live = true
  }

  aboutToDisappear(): void {
    this.live = false
  }

  private canChange(): boolean {
    if (this.book.revision !== this.revision) {
      this.failure = '课表已更新，请重新打开课程详情。'
      return false
    }
    return this.live && !this.busy && !this.deleting && !this.notesEditing && this.course.source === 'manual'
  }

  private confirmDelete(): void {
    if (!this.canChange()) return
    this.getUIContext().showAlertDialog({
      title: '删除自定义课程？',
      message: this.course.name,
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: { value: '删除', fontColor: $r('app.color.nishi_ios_red'), action: () => { this.remove() } }
    })
  }

  private async remove(): Promise<void> {
    if (!this.canChange()) return
    this.deleting = true
    try {
      const ctx: common.Context | undefined = this.getUIContext().getHostContext()
      if (!ctx) throw new Error('NO_CONTEXT')
      await commitSchedule(ctx, deleteCourse(this.book, this.course.id))
      if (this.live) this.onClose()
    } catch {
      if (this.live) this.failure = '删除失败，请重新打开课程详情再试。'
    } finally {
      if (this.live) this.deleting = false
    }
  }

  private timeLabel(): string {
    return '第 ' + this.course.first.toString() + '–' + this.course.last.toString() + ' 节（' +
      periodStart(this.course.first, this.book) + ' – ' + periodEnd(this.course.last, this.book) + '）'
  }

  @Builder
  private info(label: string, value: () => string, divider: boolean) {
    Row({ space: 12 }) {
      Text(label)
        .fontSize(17)
        .fontColor($r('app.color.nishi_ios_sched_ink'))
        .constraintSize({ minWidth: 68 })
      Text(value())
        .layoutWeight(1)
        .fontSize(16)
        .fontColor($r('app.color.nishi_ios_sched_secondary'))
        .textAlign(TextAlign.End)
    }
    .width('100%')
    .constraintSize({ minHeight: 44 })
    .padding({ left: 16, right: 16, top: 8, bottom: 8 })
    if (divider) {
      Divider()
        .strokeWidth(0.5)
        .color($r('app.color.nishi_ios_sched_line'))
        .margin({ left: 16 })
    }
  }

  @Builder
  private section(title: string) {
    Text(title)
      .width('100%')
      .fontSize(13)
      .fontColor($r('app.color.nishi_ios_sched_secondary'))
      .padding({ left: 16, bottom: 6 })
  }

  @Builder
  private managementAction(title: string, tint: ResourceColor, action: () => void) {
    Text(title).width('100%').fontSize(17).fontColor(tint).constraintSize({ minHeight: 46 })
      .padding({ left: 16, right: 16, top: 10, bottom: 10 }).focusable(true)
      .enabled(!this.busy && !this.notesEditing).onClick(() => action())
  }

  @Builder
  private divider() {
    Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_sched_line')).margin({ left: 16 })
  }

  @Builder
  private details() {
    Column() {
      Stack({ alignContent: Alignment.Center }) {
        Text('课程详情')
          .fontSize(17)
          .fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.nishi_ios_sched_ink'))
          .accessibilityGroup(true)
        Row() {
          Blank().layoutWeight(1)
          Button('完成', { type: ButtonType.Normal })
            .fontSize(17)
            .fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.nishi_ios_sched_blue_ink'))
            .backgroundColor(Color.Transparent)
            .constraintSize({ minHeight: 44 })
            .enabled(!this.busy)
            .onClick(() => this.onClose())
        }.width('100%')
      }
      .width('100%')
      .padding({ left: 16, right: 16 })
      Scroll() {
        Column({ space: 16 }) {
          Column() {
            this.section('课程信息')
            Column() {
              this.info('课程名称', () => this.course.name, true)
              if (this.course.place) {
                this.info('上课地点', () => this.course.place, true)
              }
              if (this.course.teacher) {
                this.info('任课教师', () => this.course.teacher, true)
              }
              this.info('节次时间', () => this.timeLabel(), true)
              this.info('周次', () => formatWeeks(this.course.weeks) + '周', false)
            }
            .width('100%')
            .borderRadius(12)
            .backgroundColor($r('app.color.nishi_ios_sched_surface'))
          }
          .width('100%')
          Column() {
            this.section('课程笔记与作业')
            // Existing notebook owns images, reminders, mutations and navigation.
            CourseNotes({ courseName: this.course.name })
          }
          .width('100%')
          if (this.course.id > 0 && this.onHide !== undefined) {
            Column() {
              this.section('课程管理')
              Column() {
                if (this.course.source === 'manual') {
                  this.managementAction('编辑自定义课程', $r('app.color.nishi_ios_sched_blue_ink'),
                    () => { if (this.canChange()) this.editing = true })
                  this.divider()
                  this.managementAction('删除自定义课程', $r('app.color.nishi_ios_sched_red_ink'), () => this.confirmDelete())
                  this.divider()
                }
                this.managementAction(this.course.hidden ? '取消隐藏该课程' : '在课表中隐藏该课程',
                  this.course.hidden ? $r('app.color.nishi_ios_sched_blue_ink') : $r('app.color.nishi_ios_sched_red_ink'),
                  () => { if (!this.notesEditing && this.onHide !== undefined) this.onHide(this.course) })
              }.width('100%').borderRadius(12).backgroundColor($r('app.color.nishi_ios_sched_surface'))
            }.width('100%')
          }
          if (this.failure || this.errorText) {
            Text(this.failure || this.errorText).fontSize(13).fontColor($r('app.color.nishi_ios_sched_red_ink')).width('100%')
          }
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 12, bottom: 24 })
      }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
      .width('100%')
      .constraintSize({ maxHeight: '78%' })
      .align(Alignment.Top)
      .scrollBar(BarState.Auto)
    }
    .width('100%')
    .enabled(!this.deleting)
    .backgroundColor($r('app.color.nishi_ios_sched_canvas'))
  }

  build() {
    if (this.editing) {
      IOSCourseEditor({ book: this.book, course: this.course, onCancel: () => { this.editing = false },
        onSaved: () => this.onClose() })
    } else {
      this.details()
    }
  }
}
