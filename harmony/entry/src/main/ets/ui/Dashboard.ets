import { common } from '@kit.AbilityKit'
import { commitSchedule, readSchedule } from '../features/schedule/ScheduleStore'
import { Course, ScheduleData, copyCourse, initialSchedule, saveCourse } from '../features/schedule/ScheduleModel'
import { IOSCourseDetail } from '../features/schedule/IOSCourseDetail'
import { readAcademics } from '../features/study/AcademicStore'
import { AcademicBook } from '../features/study/AcademicBook'
import { AcademicData, AcademicRecord } from '../features/study/AcademicData'
import { academicTotals } from '../features/study/AcademicParser'
import { CourseChange, Coursework, courseChanges, coursework } from '../features/study/LearningParser'
import { ElectricitySnapshot } from '../features/services/ServiceParityModel'
import { IOSHomeCourse, IOSHomeDay, iosDormLabel, iosShortDeadline, makeIOSHome } from './ios/IOSHomeModel'
import { IOSIconBadge, IOSLargeTitle, IOSSectionHeader, IOSStatusPill } from './ios/IOSVisuals'

const DOTS: Resource[] = [
  $r('app.color.nishi_ios_course_dot_0'), $r('app.color.nishi_ios_course_dot_1'), $r('app.color.nishi_ios_course_dot_2'),
  $r('app.color.nishi_ios_course_dot_3'), $r('app.color.nishi_ios_course_dot_4'), $r('app.color.nishi_ios_course_dot_5'),
  $r('app.color.nishi_ios_course_dot_6'), $r('app.color.nishi_ios_course_dot_7'), $r('app.color.nishi_ios_course_dot_8'),
  $r('app.color.nishi_ios_course_dot_9'), $r('app.color.nishi_ios_course_dot_10'), $r('app.color.nishi_ios_course_dot_11')
]
const TINTS: Resource[] = [
  $r('app.color.nishi_ios_course_tint_0'), $r('app.color.nishi_ios_course_tint_1'), $r('app.color.nishi_ios_course_tint_2'),
  $r('app.color.nishi_ios_course_tint_3'), $r('app.color.nishi_ios_course_tint_4'), $r('app.color.nishi_ios_course_tint_5'),
  $r('app.color.nishi_ios_course_tint_6'), $r('app.color.nishi_ios_course_tint_7'), $r('app.color.nishi_ios_course_tint_8'),
  $r('app.color.nishi_ios_course_tint_9'), $r('app.color.nishi_ios_course_tint_10'), $r('app.color.nishi_ios_course_tint_11')
]
const EDGES: Resource[] = [
  $r('app.color.nishi_ios_course_edge_0'), $r('app.color.nishi_ios_course_edge_1'), $r('app.color.nishi_ios_course_edge_2'),
  $r('app.color.nishi_ios_course_edge_3'), $r('app.color.nishi_ios_course_edge_4'), $r('app.color.nishi_ios_course_edge_5'),
  $r('app.color.nishi_ios_course_edge_6'), $r('app.color.nishi_ios_course_edge_7'), $r('app.color.nishi_ios_course_edge_8'),
  $r('app.color.nishi_ios_course_edge_9'), $r('app.color.nishi_ios_course_edge_10'), $r('app.color.nishi_ios_course_edge_11')
]

/** SwiftUI HomeView at 41eb0368: course focus, three metrics, classes and notice previews. */
@Component
export struct Dashboard {
  @Prop @Watch('activeChanged') active: boolean = false
  @Prop electricity: ElectricitySnapshot | undefined = undefined
  open: (section: string) => void = () => {}
  onUnread: (count: number) => void = () => {}
  @StorageProp('nishiFontScale') textScale: number = 1
  @StorageProp('nishiHomeReset') @Watch('scrollToStart') reset: number = 0
  @StorageProp('nishiScheduleRevision') @Watch('refreshSchedule') scheduleRevision: number = 0
  @StorageProp('nishiAcademicRevision') @Watch('refreshAcademics') academicRevision: number = 0
  @StorageProp('nishiTeachingIdentity') @Watch('accountChanged') teachingIdentity: string = ''
  @StorageProp('nishiXuexitongIdentity') @Watch('accountChanged') noticeIdentity: string = ''
  @StorageProp('nishiStudentId') studentId: string = ''
  @StorageProp('nishiHomeCourseBack') @Watch('closeCourse') courseBack: number = 0
  @StorageProp('nishiCourseNoteEditing') notesEditing: boolean = false
  @State private homeDay: IOSHomeDay = new IOSHomeDay()
  @State private book: ScheduleData = initialSchedule()
  @State private scheduleError: boolean = false
  @State private gpa: string = '--'
  @State private gradeTerm: string = '暂无成绩'
  @State private tasks: Coursework[] = []
  @State private change: CourseChange | undefined = undefined
  @State @Watch('publishCourseSheet') private opened: boolean = false
  @State private selected: Course = new Course()
  @State private detailBusy: boolean = false
  @State private detailError: string = ''
  @State private viewWidth: number = 400
  private visible: boolean = false
  private scheduleTicket: number = 0
  private academicTicket: number = 0
  private clock: number = -1
  private scroller: Scroller = new Scroller()

  aboutToAppear(): void {
    this.visible = true
    this.refreshAcademics()
    this.activeChanged()
  }

  aboutToDisappear(): void {
    this.visible = false
    AppStorage.setOrCreate<boolean>('nishiHomeCourseSheet', false)
    this.academicTicket++
    this.activeChanged()
  }

  private scrollToStart(): void {
    this.scroller.scrollEdge(Edge.Top)
  }

  private activeChanged(): void {
    this.scheduleTicket++
    if (this.clock >= 0) clearInterval(this.clock)
    this.clock = -1
    if (!this.visible || !this.active) return
    this.refreshSchedule()
    this.refreshAcademics()
    this.clock = setInterval(() => {
      if (this.visible && this.active && !this.scheduleError) this.homeDay = makeIOSHome(this.book, Date.now())
    }, 60000)
  }

  private async refreshSchedule(): Promise<void> {
    if (!this.visible || !this.active) return
    const request = ++this.scheduleTicket
    try {
      const context: common.Context | undefined = this.getUIContext().getHostContext()
      if (!context) throw new Error('NO_CONTEXT')
      const schedule: ScheduleData = await readSchedule(context)
      if (request !== this.scheduleTicket) return
      this.book = schedule
      this.homeDay = makeIOSHome(schedule, Date.now())
      this.scheduleError = false
    } catch {
      if (request === this.scheduleTicket) {
        this.homeDay = new IOSHomeDay()
        this.scheduleError = true
      }
    }
  }

  private accountChanged(): void {
    this.gpa = '--'
    this.gradeTerm = '暂无成绩'
    this.tasks = []
    this.change = undefined
    this.onUnread(0)
    this.refreshAcademics()
  }

  private isCurrentRead(ticket: number, gradeOwner: string, noticeOwner: string): boolean {
    return this.visible && ticket === this.academicTicket &&
      gradeOwner === this.teachingIdentity && noticeOwner === this.noticeIdentity
  }

  private async readAcademicOwner(context: common.Context, owner: string): Promise<AcademicBook> {
    // Separate owners and failures. In particular, unbound is not the legacy cache.
    if (owner === '') return new AcademicBook()
    try { return await readAcademics(context, owner) } catch { return new AcademicBook() }
  }

  private async refreshAcademics(): Promise<void> {
    if (!this.visible) return
    const context: common.Context | undefined = this.getUIContext().getHostContext()
    if (!context) return
    const request = ++this.academicTicket
    const gradeOwner: string = this.teachingIdentity
    const noticeOwner: string = this.noticeIdentity
    const gradeRead: Promise<AcademicBook> = this.readAcademicOwner(context, gradeOwner)
    const noticeRead: Promise<AcademicBook> = this.readAcademicOwner(context, noticeOwner)
    const gradeBook: AcademicBook = await gradeRead
    const inbox: AcademicBook = await noticeRead
    if (!this.isCurrentRead(request, gradeOwner, noticeOwner)) return
    const grades: AcademicData[] = gradeBook.sets.filter((set: AcademicData) => set.kind === 'grades')
    const grade: AcademicData | undefined = grades.find((set: AcademicData) => set.rows.length > 0) ?? grades[0]
    if (grade !== undefined) {
      const gpa = academicTotals(grade.rows).gpa
      this.gpa = gpa === '—' ? '--' : gpa
      this.gradeTerm = (grade.year % 100).toString() + '-' + ((grade.year + 1) % 100).toString() +
        ' 第' + grade.semester + '学期'
    } else {
      this.gpa = '--'
      this.gradeTerm = '暂无成绩'
    }
    const notices: AcademicData | undefined = inbox.sets.find((set: AcademicData) => set.kind === 'notices')
    const rows: AcademicRecord[] = notices === undefined ? [] : notices.rows
    this.onUnread(rows.filter((row: AcademicRecord) => row.unread && !row.archived).length)
    const done: Set<string> = new Set<string>(inbox.doneTaskKeys)
    this.tasks = coursework(rows).filter((task: Coursework) => task.status !== '已截止' && !done.has(task.key))
    const changes: CourseChange[] = courseChanges(rows)
    this.change = changes.length > 0 ? changes[0] : undefined
  }

  private publishCourseSheet(): void {
    AppStorage.setOrCreate<boolean>('nishiHomeCourseSheet', this.visible && this.opened)
  }

  private openCourse(row: IOSHomeCourse): void {
    if (!this.visible || !this.active || this.detailBusy) return
    this.selected = row.course
    this.detailError = ''
    this.opened = true
  }

  private closeCourse(): void {
    if (!this.opened || this.detailBusy) return
    if (this.notesEditing) {
      const prior = AppStorage.get<number>('nishiCourseNoteBack') ?? 0
      AppStorage.setOrCreate<number>('nishiCourseNoteBack', prior + 1)
      return
    }
    this.opened = false
  }

  private async hideCourse(value: Course): Promise<void> {
    if (value.id <= 0 || this.detailBusy || this.notesEditing) return
    this.detailBusy = true
    this.detailError = ''
    try {
      const context: common.Context | undefined = this.getUIContext().getHostContext()
      if (!context) throw new Error('NO_CONTEXT')
      const current = await readSchedule(context)
      const saved = current.courses.find((item: Course) => item.id === value.id)
      if (saved === undefined) throw new Error('NOT_FOUND')
      const next = copyCourse(saved)
      next.hidden = true
      this.book = await commitSchedule(context, saveCourse(current, next))
      this.homeDay = makeIOSHome(this.book, Date.now())
      this.opened = false
    } catch {
      this.detailError = '未能隐藏课程，请稍后重试'
    } finally {
      this.detailBusy = false
    }
  }

  private powerValue(): string {
    const room = this.electricity?.rooms[0]
    return room !== undefined && Number.isFinite(room.remaining) ? room.remaining.toFixed(1) + ' 度' : '--'
  }

  private roomLabel(): string {
    const room = this.electricity?.rooms[0]
    return room === undefined ? '未绑定' : (iosDormLabel(room.name) || '未绑定')
  }

  private stacked(): boolean {
    return this.textScale >= 1.29 || this.viewWidth < 310
  }

  @Builder
  private metadata(value: IOSHomeCourse) {
    if (value.course.place.length > 0) {
      Row({ space: 3 }) {
        Image($r('app.media.nishi_ios_map')).width(14).height(14).accessibilityLevel('no')
        Text(value.course.place).fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
      }
    }
    if (value.course.teacher.length > 0) {
      Row({ space: 4 }) {
        Image($r('app.media.nishi_ios_person')).width(14).height(14)
          .fillColor($r('app.color.nishi_ios_secondary')).accessibilityLevel('no')
        Text(value.course.teacher).fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
      }
    }
    Text('第 ' + value.course.first + '–' + value.course.last + ' 节')
      .fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
  }

  @Builder
  private classStatus(value: IOSHomeCourse) {
    IOSStatusPill({
      text: value.active ? '正在上课 · 剩 ' + value.minutes + ' 分钟' : '下一节课 · ' + value.minutes + ' 分钟后',
      back: value.active ? $r('app.color.nishi_ios_green_soft') : $r('app.color.nishi_ios_accent_soft'),
      tint: value.active ? $r('app.color.nishi_ios_green') : $r('app.color.nishi_ios_accent_ink')
    })
  }

  @Builder
  private classTime(value: IOSHomeCourse) {
    Text(value.start + '–' + value.end).fontSize(15).fontWeight(600)
      .fontColor($r('app.color.nishi_ios_secondary'))
  }

  @Builder
  private focus() {
    if (this.homeDay.focus !== undefined && !this.scheduleError) {
      Column({ space: 12 }) {
        if (this.stacked() || this.viewWidth < 330) {
          Column({ space: 6 }) {
            this.classStatus(this.homeDay.focus)
            this.classTime(this.homeDay.focus)
          }.width('100%').alignItems(HorizontalAlign.Start)
        } else {
          Row({ space: 8 }) {
            this.classStatus(this.homeDay.focus)
            Blank()
            this.classTime(this.homeDay.focus)
          }.width('100%')
        }
        Text(this.homeDay.focus.course.name).width('100%').fontSize(22).fontWeight(FontWeight.Bold)
          .fontColor($r('app.color.nishi_ios_ink'))
        if (this.stacked() || this.homeDay.focus.course.place.length + this.homeDay.focus.course.teacher.length > 15) {
          Column({ space: 6 }) { this.metadata(this.homeDay.focus) }.alignItems(HorizontalAlign.Start)
        } else {
          Row({ space: 12 }) { this.metadata(this.homeDay.focus) }.width('100%')
        }
        if (this.homeDay.focus.active) {
          Progress({ value: this.homeDay.focus.progress * 100, total: 100, type: ProgressType.Linear })
            .width('100%').style({ strokeWidth: 4 }).color(DOTS[this.homeDay.focus.tint])
        }
      }
      .width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(18)
      .backgroundColor($r('app.color.nishi_ios_card'))
      .linearGradient({ direction: GradientDirection.RightBottom, colors: [
        [TINTS[this.homeDay.focus.tint], 0], [Color.Transparent, 1]
      ] })
      .border({ width: 0.75, color: EDGES[this.homeDay.focus.tint] })
      .focusable(true).accessibilityGroup(true).accessibilityDescription('查看课程详情')
      .onClick(() => { if (this.homeDay.focus !== undefined) this.openCourse(this.homeDay.focus) })
    } else {
      Column({ space: 8 }) {
        IOSStatusPill({ text: this.scheduleError ? '课表读取失败' : (this.homeDay.today.length === 0 ? '今日无课' : '今日课程已结束'),
          back: $r('app.color.nishi_ios_teal_soft'), tint: $r('app.color.nishi_ios_teal') })
        if (this.homeDay.tomorrow !== undefined && !this.scheduleError) {
          Text('明日第一节：' + this.homeDay.tomorrow.course.name)
            .fontSize(20).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
          Text([this.homeDay.tomorrow.start, this.homeDay.tomorrow.course.place,
            '第' + this.homeDay.tomorrow.course.first + '-' + this.homeDay.tomorrow.course.last + '节']
            .filter((text: string) => text.length > 0).join(' · '))
            .fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
        } else {
          Text(this.scheduleError ? '暂时无法读取本机课程' : '好好休息，明天继续')
            .fontSize(20).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
          Text(this.scheduleError ? '打开「课表」可重试读取。' : '点下方「课表」可查看本周全部课程安排。')
            .fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
        }
      }
      .width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(18)
      .backgroundColor($r('app.color.nishi_ios_card')).accessibilityGroup(true)
    }
  }

  @Builder
  private metric(id: string, title: string, icon: Resource, tint: ResourceColor, back: ResourceColor) {
    Column({ space: 8 }) {
      Row({ space: 6 }) {
        // NishiStatTile always shows its icon badge when the heading fits (it does at 360vp).
        IOSIconBadge({ icon: icon, tint: tint, back: back, badgeSize: 26 })
        Text(title).fontSize(12).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_secondary'))
          .layoutWeight(1)
      }.width('100%')
      Text(id === 'learning' ? this.gpa : (id === 'services' ? this.powerValue() : this.tasks.length.toString()))
        .fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
      Text(id === 'learning' ? this.gradeTerm : (id === 'services' ? this.roomLabel() :
        (this.tasks.length > 0 ? '学习通待办' : '暂无待办')))
        .fontSize(11).fontColor($r('app.color.nishi_ios_secondary')).maxLines(this.stacked() ? 3 : 1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }
    .constraintSize({ minHeight: 120 }).layoutWeight(1).alignItems(HorizontalAlign.Start)
    .width(this.stacked() ? '100%' : 'auto').padding(12).borderRadius(16)
    .backgroundColor($r('app.color.nishi_ios_card'))
    .focusable(true).accessibilityGroup(true).onClick(() => this.open(id))
  }

  @Builder
  private metricItems() {
    this.metric('learning', '平均绩点', $r('app.media.nishi_ios_learning'),
      $r('app.color.nishi_ios_indigo'), $r('app.color.nishi_ios_indigo_soft'))
    this.metric('services', '宿舍余电', $r('app.media.nishi_ios_bolt'),
      $r('app.color.nishi_ios_orange'), $r('app.color.nishi_ios_orange_soft'))
    this.metric('notices', '待办提醒', $r('app.media.nishi_ios_tasks'),
      $r('app.color.nishi_ios_red'), $r('app.color.nishi_ios_red_soft'))
  }

  @Builder
  private courseText(value: IOSHomeCourse) {
    Column({ space: 3 }) {
      Text(value.course.name).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
      if (value.course.place.length > 0 || value.course.teacher.length > 0) {
        Text([value.course.place, value.course.teacher].filter((text: string) => text.length > 0).join(' · '))
          .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
      }
    }.layoutWeight(1).alignItems(HorizontalAlign.Start)
  }

  @Builder
  private period(value: IOSHomeCourse) {
    Column({ space: 2 }) {
      Text(value.start + '–' + value.end).fontSize(12).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_ink'))
      Text('第' + value.course.first + '-' + value.course.last + '节')
        .fontSize(11).fontColor($r('app.color.nishi_ios_secondary'))
    }.alignItems(this.stacked() ? HorizontalAlign.Start : HorizontalAlign.End)
  }

  @Builder
  private todayCourses() {
    Column({ space: 10 }) {
      IOSSectionHeader({ title: '今日课程', accessory: this.homeDay.today.length.toString() + ' 节' })
      Column() {
        ForEach(this.homeDay.today, (value: IOSHomeCourse, index: number) => {
          Row({ space: 12 }) {
            Blank().width(4).height(34).borderRadius(3).backgroundColor(DOTS[value.tint]).accessibilityLevel('no')
            if (this.stacked()) {
              Column({ space: 6 }) {
                this.courseText(value)
                this.period(value)
              }.layoutWeight(1).alignItems(HorizontalAlign.Start)
            } else {
              this.courseText(value)
              this.period(value)
            }
          }
          .width('100%').constraintSize({ minHeight: 48 })
          .padding({ left: 14, right: 14, top: 12, bottom: 12 })
          .focusable(true).accessibilityGroup(true).accessibilityDescription('查看课程详情')
          .onClick(() => this.openCourse(value))
          if (index < this.homeDay.today.length - 1) {
            Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 30 })
          }
        }, (value: IOSHomeCourse) => value.course.id.toString() + ':' + value.start + ':' + value.course.name)
      }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    }.width('100%')
  }

  @Builder
  private taskPreview(value: Coursework) {
    Row({ space: 12 }) {
      IOSIconBadge({ icon: value.kind === 'exam' ? $r('app.media.nishi_ios_file') : $r('app.media.nishi_ios_tasks'),
        tint: value.status === '24 小时内截止' ? $r('app.color.nishi_ios_red') : $r('app.color.nishi_ios_accent'),
        back: value.status === '24 小时内截止' ? $r('app.color.nishi_ios_red_soft') : $r('app.color.nishi_ios_accent_soft') })
      Column({ space: 3 }) {
        Text(value.title).fontSize(15).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
          .maxLines(this.stacked() ? 4 : 2).textOverflow({ overflow: TextOverflow.Ellipsis })
        if (value.course.length > 0) Text(value.course).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
        if (value.deadline > 0) {
          Text((value.estimated ? '预计截止 ' : '截止 ') + iosShortDeadline(value.deadline))
            .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
        }
        if (this.stacked()) this.taskStatus(value)
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      if (!this.stacked()) this.taskStatus(value)
    }.width('100%').padding({ left: 14, right: 14, top: 12, bottom: 12 })
  }

  @Builder
  private taskStatus(value: Coursework) {
    IOSStatusPill({ text: value.status === '24 小时内截止' ? '即将截止' : (value.kind === 'exam' ? '考试' : '作业'),
      back: value.status === '24 小时内截止' ? $r('app.color.nishi_ios_red_soft') : $r('app.color.nishi_ios_accent_soft'),
      tint: value.status === '24 小时内截止' ? $r('app.color.nishi_ios_red') : $r('app.color.nishi_ios_accent_ink') })
  }

  @Builder
  private notices() {
    Column({ space: 10 }) {
      IOSSectionHeader({ title: '动态与待办', accessory: '查看全部 ›' })
      Column() {
        ForEach(this.tasks.slice(0, 2), (value: Coursework, index: number) => {
          this.taskPreview(value)
          if (index < Math.min(this.tasks.length, 2) - 1 || this.change !== undefined) {
            Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 58 })
          }
        }, (value: Coursework) => value.key)
        if (this.change !== undefined) {
          Row({ space: 12 }) {
            IOSIconBadge({ icon: $r('app.media.nishi_ios_change'), tint: $r('app.color.nishi_ios_orange'),
              back: $r('app.color.nishi_ios_orange_soft') })
            Column({ space: 3 }) {
              Text('课表异动 · ' + this.change.course).fontSize(15).fontWeight(600)
                .fontColor($r('app.color.nishi_ios_ink')).maxLines(2)
              Text(this.change.original.detail || this.change.kind).fontSize(12)
                .fontColor($r('app.color.nishi_ios_secondary')).maxLines(2)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          }.width('100%').padding({ left: 14, right: 14, top: 12, bottom: 12 })
        }
      }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    }.width('100%').focusable(true).accessibilityDescription('查看全部动态与待办')
      .onClick(() => this.open('notices'))
  }

  private pocketSubtitle(): string {
    return this.studentId.trim().length > 0 ? '郑州师范学院 · 学号已准备好，可以改成 PU 账号' :
      '郑州师范学院 · 进入后填写账号和密码'
  }

  @Builder
  private pocket() {
    // iOS HomeView.pocketEntry (118-145): real navigation entry into PocketHomeView.
    Row({ space: 12 }) {
      IOSIconBadge({ icon: $r('app.media.nishi_ios_pocket'), tint: $r('app.color.nishi_ios_green'),
        back: $r('app.color.nishi_ios_green_soft') })
      Column({ space: 3 }) {
        Text('PU 口袋').fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        Text(this.pocketSubtitle()).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Image($r('app.media.nishi_ios_arrow')).width(13).height(13).accessibilityLevel('no')
    }.width('100%').padding(14).borderRadius(16)
      .backgroundColor($r('app.color.nishi_ios_card'))
      .focusable(true).accessibilityGroup(true).accessibilityText('PU 口袋，' + this.pocketSubtitle())
      .onClick(() => this.open('pocket'))
  }

  @Builder
  private courseSheet() {
    IOSCourseDetail({ course: this.selected, book: this.book, busy: this.detailBusy, errorText: this.detailError,
      onClose: () => this.closeCourse(), onHide: (course: Course) => { this.hideCourse(course) } })
  }

  build() {
    Scroll(this.scroller) {
      Column({ space: 16 }) {
        IOSLargeTitle({ title: '泥石' })
        if (this.homeDay.term.length > 0) IOSSectionHeader({ title: this.homeDay.term })
        this.focus()
        if (this.stacked()) {
          Column({ space: 10 }) { this.metricItems() }.width('100%')
        } else {
          Row({ space: 10 }) { this.metricItems() }.width('100%')
        }
        if (this.homeDay.today.length > 0) this.todayCourses()
        if (this.tasks.length > 0 || this.change !== undefined) this.notices()
        this.pocket()
      }
      .width('100%').constraintSize({ maxWidth: 650 }).alignItems(HorizontalAlign.Start)
      .padding({ left: 16, right: 16, top: 48, bottom: 84 })
      .onAreaChange((_old: Area, area: Area) => {
        const width = Number(area.width) - 32
        if (width > 0 && width !== this.viewWidth) this.viewWidth = width
      })
    }.width('100%').height('100%').align(Alignment.Top).scrollBar(BarState.Off)
      .backgroundColor($r('app.color.nishi_ios_canvas'))
      .bindSheet(this.opened, this.courseSheet(), {
        height: SheetSize.LARGE, dragBar: true, showClose: false, backgroundColor: $r('app.color.nishi_ios_canvas'),
        shouldDismiss: (action: SheetDismiss) => {
          if (this.detailBusy) return
          if (this.notesEditing) this.closeCourse()
          else action.dismiss()
        },
        onDisappear: () => { this.opened = false }
      })
  }
}
