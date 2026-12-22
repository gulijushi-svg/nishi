import { common } from '@kit.AbilityKit'
import { commitSchedule, readSchedule } from '../features/schedule/ScheduleStore'
import { Course, ScheduleData, copyCourse, initialSchedule, saveCourse, todayISO } from '../features/schedule/ScheduleModel'
import { IOSCourseDetail } from '../features/schedule/IOSCourseDetail'
import { DEMO_OWNER, readAcademics } from '../features/study/AcademicStore'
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
  onPending: (count: number) => void = () => {}
  onUnread: (count: number) => void = () => {}
  @StorageProp('nishiFontScale') textScale: number = 1
  @StorageProp('nishiHomeReset') @Watch('scrollToStart') reset: number = 0
  @StorageProp('nishiScheduleRevision') @Watch('refreshSchedule') scheduleRevision: number = 0
  @StorageProp('nishiAcademicRevision') @Watch('refreshAcademics') academicRevision: number = 0
  @StorageProp('nishiTeachingIdentity') @Watch('accountChanged') realTeachingIdentity: string = ''
  @StorageProp('nishiXuexitongIdentity') @Watch('accountChanged') realNoticeIdentity: string = ''
  @StorageProp('nishiDemoMode') @Watch('demoChanged') demo: boolean = false
  @StorageProp('nishiDemoCacheCleared') @Watch('demoCacheChanged') demoCleared: boolean = false
  @StorageProp('nishiStudentId') studentId: string = ''
  @StorageProp('nishiPocketDisplayName') pocketName: string = ''
  @StorageProp('nishiElectricityRemaining') remaining: number = 0
  @StorageProp('nishiElectricityUpdatedAt') powerUpdated: number = 0
  @StorageProp('nishiElectricityRoom') roomName: string = ''
  @StorageProp('nishiHomeCourseBack') @Watch('closeCourse') courseBack: number = 0
  @StorageProp('nishiCourseNoteEditing') notesEditing: boolean = false
  @State private homeDay: IOSHomeDay = new IOSHomeDay()
  @State private book: ScheduleData = initialSchedule()
  @State private scheduleError: boolean = false
  @State private clockKey: string = ''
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
  private lastDayKey: string = ''
  private noticeRows: AcademicRecord[] = []
  private doneTaskKeys: string[] = []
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

  private clearClock(): void {
    if (this.clock >= 0) clearTimeout(this.clock)
    this.clock = -1
  }

  private recomputeTasks(now: number): void {
    const done: Set<string> = new Set<string>(this.doneTaskKeys)
    this.tasks = coursework(this.noticeRows, now).filter((task: Coursework) => task.status !== '已截止' && !done.has(task.key))
    this.onPending(this.tasks.length)
  }

  private applyClockTick(now: number = Date.now()): void {
    const dayKey: string = todayISO(now)
    const minuteKey: number = Math.floor(now / 60000)
    this.lastDayKey = dayKey
    this.clockKey = dayKey + ':' + minuteKey.toString()
    if (!this.scheduleError) this.homeDay = makeIOSHome(this.book, now)
    if (this.noticeRows.length > 0 || this.tasks.length > 0) this.recomputeTasks(now)
    this.syncSelectedCourse()
  }

  private scheduleNextTick(): void {
    this.clearClock()
    if (!this.visible || !this.active) return
    const now: number = Date.now()
    const delay: number = Math.max(250, 60000 - (now % 60000) + 150)
    this.clock = setTimeout(() => {
      this.clock = -1
      if (!this.visible || !this.active) return
      this.applyClockTick(Date.now())
      this.scheduleNextTick()
    }, delay)
  }

  private syncSelectedCourse(): void {
    if (!this.opened || this.selected.id === 0) return
    const latest: Course | undefined = this.selected.id > 0 ?
      this.book.courses.find((item: Course) => item.id === this.selected.id) :
      this.homeDay.today.find((item: IOSHomeCourse) => item.course.id === this.selected.id)?.course
    if (latest !== undefined) this.selected = copyCourse(latest)
  }

  private demoChanged(): void {
    this.opened = false
    this.detailError = ''
    this.book = initialSchedule()
    this.homeDay = new IOSHomeDay()
    this.scheduleError = false
    this.accountChanged()
    this.refreshSchedule()
  }

  private demoCacheChanged(): void {
    if (!this.demo) return
    this.refreshSchedule()
    this.refreshAcademics()
  }

  private activeChanged(): void {
    this.scheduleTicket++
    this.clearClock()
    if (!this.visible || !this.active) return
    this.refreshSchedule()
    this.refreshAcademics()
    this.scheduleNextTick()
  }

  private async refreshSchedule(): Promise<void> {
    if (!this.visible || !this.active) return
    const request = ++this.scheduleTicket
    try {
      const context: common.Context | undefined = this.getUIContext().getHostContext()
      if (!context) throw new Error('NO_CONTEXT')
      const schedule: ScheduleData = await readSchedule(context)
      if (request !== this.scheduleTicket) return
      const now: number = Date.now()
      this.book = schedule
      this.lastDayKey = todayISO(now)
      this.clockKey = this.lastDayKey + ':' + Math.floor(now / 60000).toString()
      this.homeDay = makeIOSHome(schedule, now)
      this.scheduleError = false
      this.syncSelectedCourse()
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
    this.noticeRows = []
    this.doneTaskKeys = []
    this.change = undefined
    this.onUnread(0)
    this.onPending(0)
    this.refreshAcademics()
  }

  private teachingIdentity(): string { return this.demo ? DEMO_OWNER : this.realTeachingIdentity }
  private noticeIdentity(): string { return this.demo ? DEMO_OWNER : this.realNoticeIdentity }

  private isCurrentRead(ticket: number, gradeOwner: string, noticeOwner: string): boolean {
    return this.visible && ticket === this.academicTicket &&
      gradeOwner === this.teachingIdentity() && noticeOwner === this.noticeIdentity()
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
    const gradeOwner: string = this.teachingIdentity()
    const noticeOwner: string = this.noticeIdentity()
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
    const rows: AcademicRecord[] = notices === undefined ? [] : notices.rows.filter((row: AcademicRecord): boolean => !row.archived)
    this.onUnread(rows.filter((row: AcademicRecord) => row.unread && !row.archived).length)
    const doneKeys: string[] = Array.isArray(inbox.doneTaskKeys) ? inbox.doneTaskKeys.slice() : []
    this.noticeRows = rows
    this.doneTaskKeys = doneKeys
    const done: Set<string> = new Set<string>(doneKeys)
    this.tasks = coursework(rows, Date.now()).filter((task: Coursework) => task.status !== '已截止' && !done.has(task.key))
    this.onPending(this.tasks.length)
    const changes: CourseChange[] = courseChanges(rows)
    this.change = changes.length > 0 ? changes[0] : undefined
  }

  private publishCourseSheet(): void {
    AppStorage.setOrCreate<boolean>('nishiHomeCourseSheet', this.visible && this.opened)
  }

  private openCourse(row: IOSHomeCourse): void {
    if (!this.visible || !this.active || this.detailBusy) return
    this.selected = this.resolveCourse(row.course)
    this.detailError = ''
    this.opened = true
  }

  private resolveCourse(course: Course): Course {
    if (course.id > 0) {
      const fresh: Course | undefined = this.book.courses.find((item: Course) => item.id === course.id)
      return copyCourse(fresh ?? course)
    }
    const current: IOSHomeCourse | undefined = this.homeDay.today.find((item: IOSHomeCourse) => item.course.id === course.id)
    return copyCourse(current !== undefined ? current.course : course)
  }

  private openTodayCourse(index: number, courseId: number): void {
    const byIndex: IOSHomeCourse | undefined = index >= 0 && index < this.homeDay.today.length ? this.homeDay.today[index] : undefined
    const target: IOSHomeCourse | undefined = byIndex !== undefined && byIndex.course.id === courseId ?
      byIndex : this.homeDay.today.find((item: IOSHomeCourse) => item.course.id === courseId)
    if (target !== undefined) this.openCourse(target)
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
      const now: number = Date.now()
      this.book = await commitSchedule(context, saveCourse(current, next))
      this.lastDayKey = todayISO(now)
      this.clockKey = this.lastDayKey + ':' + Math.floor(now / 60000).toString()
      this.homeDay = makeIOSHome(this.book, now)
      this.opened = false
    } catch {
      this.detailError = '未能隐藏课程，请稍后重试'
    } finally {
      this.detailBusy = false
    }
  }

  private powerValue(): string {
    if (this.demo) return this.demoCleared ? '--' : '42.6 度'
    if (this.powerUpdated > 0 && Number.isFinite(this.remaining)) return this.remaining.toFixed(1) + ' 度'
    const room = this.electricity?.rooms[0]
    return room !== undefined && Number.isFinite(room.remaining) ? room.remaining.toFixed(1) + ' 度' : '--'
  }

  private roomLabel(): string {
    if (this.demo) return this.demoCleared ? '未绑定' : '3号公寓 412'
    if (this.powerUpdated > 0 && this.roomName !== '') return iosDormLabel(this.roomName)
    const room = this.electricity?.rooms[0]
    return room === undefined ? '未绑定' : (iosDormLabel(room.name) || '未绑定')
  }

  private stacked(): boolean {
    return this.textScale >= 1.29 || this.viewWidth < 310
  }

  private todayCourseKey(value: IOSHomeCourse, index: number): string {
    return [
      this.book.revision,
      this.scheduleRevision,
      this.lastDayKey,
      index,
      this.homeDay.today.length,
      this.stacked() ? '1' : '0',
      value.course.id,
      value.course.name,
      value.course.place,
      value.course.teacher,
      value.course.first,
      value.course.last,
      value.course.weeks.join(','),
      value.course.source,
      value.start,
      value.end,
      value.tint
    ].join('|')
  }

  private taskPreviewKey(value: Coursework, index: number): string {
    return [
      this.academicRevision,
      this.clockKey,
      index,
      Math.min(this.tasks.length, 2),
      this.change !== undefined ? '1' : '0',
      this.stacked() ? '1' : '0',
      value.key,
      value.kind,
      value.title,
      value.course,
      value.deadline,
      value.estimated ? '1' : '0',
      value.status
    ].join('|')
  }

  @Builder
  private focusMetadata() {
    if (this.homeDay.focus !== undefined) {
        if (this.homeDay.focus.course.place.length > 0) {
        Row({ space: 3 }) {
          Image($r('app.media.nishi_ios_map')).width(14).height(14)
            .colorFilter($r('app.color.nishi_ios_secondary')).accessibilityLevel('no')
          Text(this.homeDay.focus.course.place).fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
        }
      }
      if (this.homeDay.focus.course.teacher.length > 0) {
        Row({ space: 4 }) {
          Image($r('app.media.nishi_ios_person')).width(14).height(14)
            .colorFilter($r('app.color.nishi_ios_secondary')).accessibilityLevel('no')
          Text(this.homeDay.focus.course.teacher).fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
        }
      }
      Text('第 ' + this.homeDay.focus.course.first + '–' + this.homeDay.focus.course.last + ' 节')
        .fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
    }
  }

  @Builder
  private focusClassStatus() {
    if (this.homeDay.focus !== undefined) {
      IOSStatusPill({
        text: this.homeDay.focus.active ? '正在上课 · 剩 ' + this.homeDay.focus.minutes + ' 分钟' :
          '下一节课 · ' + this.homeDay.focus.minutes + ' 分钟后',
        back: this.homeDay.focus.active ? $r('app.color.nishi_ios_green_soft') : $r('app.color.nishi_ios_accent_soft'),
        tint: this.homeDay.focus.active ? $r('app.color.nishi_ios_green') : $r('app.color.nishi_ios_accent_ink')
      })
    }
  }

  @Builder
  private focusClassTime() {
    if (this.homeDay.focus !== undefined) {
      Text(this.homeDay.focus.start + '–' + this.homeDay.focus.end).fontSize(15).fontWeight(600)
        .fontColor($r('app.color.nishi_ios_secondary'))
    }
  }

  @Builder
  private focus() {
    if (this.homeDay.focus !== undefined && !this.scheduleError) {
      Column({ space: 12 }) {
        if (this.stacked() || this.viewWidth < 330) {
          Column({ space: 6 }) {
            this.focusClassStatus()
            this.focusClassTime()
          }.width('100%').alignItems(HorizontalAlign.Start)
        } else {
          Row({ space: 8 }) {
            this.focusClassStatus()
            Blank()
            this.focusClassTime()
          }.width('100%')
        }
        Text(this.homeDay.focus.course.name).width('100%').fontSize(22).fontWeight(FontWeight.Bold)
          .fontColor($r('app.color.nishi_ios_ink'))
        if (this.stacked() || this.homeDay.focus.course.place.length + this.homeDay.focus.course.teacher.length > 15) {
          Column({ space: 6 }) { this.focusMetadata() }.alignItems(HorizontalAlign.Start)
        } else {
          Row({ space: 12 }) { this.focusMetadata() }.width('100%')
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
        if (id === 'notices') {
          IOSIconBadge({
            icon: icon,
            tint: this.tasks.length > 0 ? $r('app.color.nishi_ios_red') : $r('app.color.nishi_ios_green'),
            back: this.tasks.length > 0 ? $r('app.color.nishi_ios_red_soft') : $r('app.color.nishi_ios_green_soft'),
            badgeSize: 26
          })
        } else {
          IOSIconBadge({ icon: icon, tint: tint, back: back, badgeSize: 26 })
        }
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
    .constraintSize({ minHeight: 120 }).layoutWeight(this.stacked() ? 0 : 1).justifyContent(FlexAlign.Center).alignItems(HorizontalAlign.Start)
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
      $r('app.color.nishi_ios_green'), $r('app.color.nishi_ios_green_soft'))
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
                Column({ space: 3 }) {
                  Text(value.course.name).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
                  if (value.course.place.length > 0 || value.course.teacher.length > 0) {
                    Text([value.course.place, value.course.teacher].filter((text: string) => text.length > 0).join(' · '))
                      .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
                  }
                }.width('100%').alignItems(HorizontalAlign.Start)
                Column({ space: 2 }) {
                  Text(value.start + '–' + value.end).fontSize(12).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_ink'))
                  Text('第' + value.course.first + '-' + value.course.last + '节')
                    .fontSize(11).fontColor($r('app.color.nishi_ios_secondary'))
                }.alignItems(HorizontalAlign.Start)
              }.layoutWeight(1).alignItems(HorizontalAlign.Start)
            } else {
              Column({ space: 3 }) {
                Text(value.course.name).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
                if (value.course.place.length > 0 || value.course.teacher.length > 0) {
                  Text([value.course.place, value.course.teacher].filter((text: string) => text.length > 0).join(' · '))
                    .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
                }
              }.layoutWeight(1).alignItems(HorizontalAlign.Start)
              Column({ space: 2 }) {
                Text(value.start + '–' + value.end).fontSize(12).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_ink'))
                Text('第' + value.course.first + '-' + value.course.last + '节')
                  .fontSize(11).fontColor($r('app.color.nishi_ios_secondary'))
              }.alignItems(HorizontalAlign.End)
            }
          }
          .width('100%').constraintSize({ minHeight: 48 })
          .padding({ left: 14, right: 14, top: 12, bottom: 12 })
          .focusable(true).accessibilityGroup(true).accessibilityDescription('查看课程详情')
          .onClick(() => this.openTodayCourse(index, value.course.id))
          if (index < this.homeDay.today.length - 1) {
            Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 30 })
          }
        }, (value: IOSHomeCourse, index: number) => this.todayCourseKey(value, index))
      }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    }.width('100%')
  }

  @Builder
  private notices() {
    Column({ space: 10 }) {
      IOSSectionHeader({ title: '动态与待办', accessory: '查看全部 ›' })
      Column() {
        ForEach(this.tasks.slice(0, 2), (value: Coursework, index: number) => {
          Row({ space: 12 }) {
            IOSIconBadge({
              icon: value.kind === 'exam' ? $r('app.media.nishi_ios_file') : $r('app.media.nishi_ios_tasks'),
              tint: value.status === '24 小时内截止' ? $r('app.color.nishi_ios_red') : $r('app.color.nishi_ios_accent'),
              back: value.status === '24 小时内截止' ? $r('app.color.nishi_ios_red_soft') : $r('app.color.nishi_ios_accent_soft')
            })
            Column({ space: 3 }) {
              Text(value.title).fontSize(15).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
                .maxLines(this.stacked() ? 4 : 2).textOverflow({ overflow: TextOverflow.Ellipsis })
              if (value.course.length > 0) Text(value.course).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
              if (value.deadline > 0) {
                Text((value.estimated ? '预计截止 ' : '截止 ') + iosShortDeadline(value.deadline))
                  .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
              }
              if (this.stacked()) {
                IOSStatusPill({
                  text: value.status === '24 小时内截止' ? '即将截止' : (value.kind === 'exam' ? '考试' : '作业'),
                  back: value.status === '24 小时内截止' ? $r('app.color.nishi_ios_red_soft') : $r('app.color.nishi_ios_accent_soft'),
                  tint: value.status === '24 小时内截止' ? $r('app.color.nishi_ios_red') : $r('app.color.nishi_ios_accent_ink')
                })
              }
            }.layoutWeight(1).alignItems(HorizontalAlign.Start)
            if (!this.stacked()) {
              IOSStatusPill({
                text: value.status === '24 小时内截止' ? '即将截止' : (value.kind === 'exam' ? '考试' : '作业'),
                back: value.status === '24 小时内截止' ? $r('app.color.nishi_ios_red_soft') : $r('app.color.nishi_ios_accent_soft'),
                tint: value.status === '24 小时内截止' ? $r('app.color.nishi_ios_red') : $r('app.color.nishi_ios_accent_ink')
              })
            }
          }.width('100%').padding({ left: 14, right: 14, top: 12, bottom: 12 })
          if (index < Math.min(this.tasks.length, 2) - 1 || this.change !== undefined) {
            Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 58 })
          }
        }, (value: Coursework, index: number) => this.taskPreviewKey(value, index))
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
    if (this.demo) return '演示模式不连接 PU 口袋'
    const who: string = this.pocketName.trim()
    if (who.length > 0) return who + ' · 活动、部落和消息'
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
        if (this.homeDay.term.length > 0) {
          IOSSectionHeader({ title: this.homeDay.term, accessory: this.demo ? '离线演示' : '' })
        }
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
      .padding({ left: 16, right: 16, top: 48, bottom: 16 })
      .onAreaChange((_old: Area, area: Area) => {
        const width = Number(area.width) - 32
        if (width > 0 && width !== this.viewWidth) this.viewWidth = width
      })
    }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').height('100%').align(Alignment.Top).scrollBar(BarState.Off)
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
