import {
  Course, DayPlan, ScheduleData, TimetableCell, dayColumn, initialSchedule, periodStart, periodEnd
} from './ScheduleModel'
import {
  ArrangeSlot, CN_DAYS, PERIODS, arrangementDrag, slot
} from './ScheduleParity'
import { IOSCoursePaint, IOSTimetableMetrics, indicatorOffset, iosPaletteMap, iosScheduleMetrics } from './IOSScheduleVisual'
import { IOSCourseResources, iosCourseResources } from './IOSCourseResources'

/** SwiftUI WeekGridView presentation with the existing timetable/drag callbacks. */
@Component
export struct ScheduleWeek {
  @Prop @Watch('recolor') book: ScheduleData = initialSchedule()
  @Prop plan: DayPlan[] = []
  @Prop focus: string = ''
  @Prop today: string = ''
  @Prop fontScale: number = 1
  @Prop parentWidth: number = 420
  @Prop nowMinutes: number = -1
  @Prop displayedCurrentWeek: boolean = false
  @Prop arranging: boolean = false
  @Prop drafts: ArrangeSlot[] = []
  @Prop active: number = 0
  @Prop clashing: number[] = []
  @Prop draftName: string = ''
  @Prop draftPlace: string = ''
  onCourse: (course: Course) => void = (_course: Course) => {}
  onSwipe: (delta: number) => void = (_delta: number) => {}
  onDraft: (index: number, value: ArrangeSlot) => void = (_index: number, _value: ArrangeSlot) => {}
  onActive: (index: number) => void = (_index: number) => {}
  @State private palette: Map<string, IOSCoursePaint> = new Map<string, IOSCoursePaint>()
  @State private gestureGhost: ArrangeSlot | undefined = undefined
  @State private gridWidth: number = 320
  private startDay: number = 1
  private startPeriod: number = 1
  private dragIndex: number = 0
  private dragMode: string = 'new'
  private base: ArrangeSlot = new ArrangeSlot()

  aboutToAppear(): void {
    this.recolor()
  }

  private recolor(): void {
    this.palette = iosPaletteMap(this.book.courses, false)
  }

  private ink(course: Course): IOSCourseResources {
    return iosCourseResources(this.palette.get(course.name)?.index ?? 0)
  }

  private metrics(): IOSTimetableMetrics {
    return iosScheduleMetrics(this.parentWidth, this.fontScale)
  }

  private rowHeight(): number {
    return this.arranging ? this.metrics().editingRow : this.metrics().row
  }

  private leftWidth(): number {
    return this.metrics().weekRail
  }

  private days(): DayPlan[] {
    // An editable draft can target a weekend from an official change notice;
    // keep that targeted column visible while leaving the browsing setting alone.
    const weekendDraft: boolean = this.arranging && this.drafts.some((value: ArrangeSlot) => value.day > 5)
    return this.book.showWeekends || weekendDraft ? this.plan : this.plan.slice(0, 5)
  }

  private markY(): number {
    if (this.arranging || !this.displayedCurrentWeek || this.nowMinutes < 0) return -1
    return indicatorOffset(this.book, this.nowMinutes, this.rowHeight())
  }

  private dotX(): number {
    const index: number = this.days().findIndex((day: DayPlan) => day.isToday)
    return index < 0 ? -8 : Math.max(0, index * this.gridWidth / this.days().length - 3.5)
  }

  private isActive(c: Course): boolean {
    return !this.arranging && this.displayedCurrentWeek && (this.plan[c.day - 1]?.isToday ?? false) &&
      this.nowMinutes >= this.book.starts[c.first - 1] && this.nowMinutes < this.book.ends[c.last - 1]
  }

  private periodCount(): number {
    if (!this.arranging) return Math.max(13, this.book.starts.length)
    let n: number = 8
    this.days().forEach((day: DayPlan) => {
      day.courses.forEach((c: Course) => { n = Math.max(n, c.last) })
    })
    this.drafts.forEach((s: ArrangeSlot) => { n = Math.max(n, s.last) })
    return n
  }

  private hitDay(x: number): number {
    const count: number = this.days().length
    return Math.max(1, Math.min(count, Math.floor(x * count / Math.max(1, this.gridWidth)) + 1))
  }

  private hitPeriod(y: number): number {
    return Math.max(1, Math.min(12, Math.floor(y / this.rowHeight()) + 1))
  }

  private hit(x: number, y: number): number {
    const day: number = this.hitDay(x)
    const row: number = this.hitPeriod(y)
    // The active ghost is on top, if drafts already overlap.
    const current: ArrangeSlot | undefined = this.drafts[this.active]
    if (current && current.day === day && row >= current.first && row <= current.last) return this.active
    return this.drafts.findIndex((s: ArrangeSlot) => s.day === day && row >= s.first && row <= s.last)
  }

  private begin(x: number, y: number): void {
    this.startDay = this.hitDay(x)
    this.startPeriod = this.hitPeriod(y)
    const idx: number = this.hit(x, y)
    this.dragIndex = idx >= 0 ? idx : this.active
    if (idx < 0) {
      this.dragMode = 'new'
      this.base = slot(this.startDay, this.startPeriod, Math.min(12, this.startPeriod + 1))
    } else {
      this.base = this.drafts[idx]
      const top: number = (this.base.first - 1) * this.rowHeight()
      const end: number = this.base.last * this.rowHeight()
      this.dragMode = y <= top + 14 ? 'top' : (y >= end - 14 ? 'bottom' : 'move')
    }
  }

  private pan(event: GestureEvent, start: boolean): void {
    if (!this.arranging || !event.fingerList || !event.fingerList.length) return
    const x: number = event.fingerList[0].localX
    const y: number = event.fingerList[0].localY
    if (start) this.begin(x - event.offsetX, y - event.offsetY)
    this.gestureGhost = arrangementDrag(this.base, this.hitDay(x), this.hitPeriod(y), this.startDay,
      this.startPeriod, this.dragMode, this.days().length)
  }

  private picked(day: number, period: number): void {
    const idx: number = this.drafts.findIndex((d: ArrangeSlot) =>
      d.day === day && d.first <= period && period <= d.last)
    if (idx >= 0) {
      this.onActive(idx)
    } else if (period <= 12) {
      this.onDraft(this.active, slot(day, period, Math.min(12, period + 1)))
    }
  }

  private ghost(index: number): ArrangeSlot {
    return index === this.dragIndex && this.gestureGhost !== undefined ? this.gestureGhost : this.drafts[index]
  }

  @Builder
  private weekday(day: DayPlan) {
    Column({ space: 2 }) {
      Text(CN_DAYS[day.day - 1])
        .fontSize(11)
        .fontWeight(FontWeight.Medium)
        .fontColor(day.isToday && this.displayedCurrentWeek ?
          $r('app.color.nishi_ios_sched_blue_ink') : $r('app.color.nishi_ios_sched_secondary'))
      Text(Number(day.date.slice(8)).toString())
        .fontSize(this.metrics().weekDateFont)
        .fontWeight(day.isToday && this.displayedCurrentWeek ? FontWeight.Bold : FontWeight.Medium)
        .fontColor(day.isToday && this.displayedCurrentWeek ?
          Color.White : $r('app.color.nishi_ios_sched_secondary'))
        .width(this.metrics().weekDateWidth)
        .height(this.metrics().weekDate)
        .borderRadius(this.metrics().weekDate / 2)
        .textAlign(TextAlign.Center)
        .backgroundColor(day.isToday && this.displayedCurrentWeek ?
          $r('app.color.nishi_ios_sched_blue_filled') : Color.Transparent)
    }
    .layoutWeight(1)
    .constraintSize({ minHeight: Math.max(38, this.metrics().dayHeader - 12) })
    .justifyContent(FlexAlign.Center)
    .accessibilityGroup(true)
    .accessibilityText(day.date + '，' + CN_DAYS[day.day - 1] + (day.isToday ? '，今天' : ''))
  }

  @Builder
  private courseText(course: Course) {
    Text(course.name)
      .fontSize(this.gridWidth / this.days().length < 48 ? 10 : 11)
      .fontColor(this.ink(course).title)
      .fontWeight(FontWeight.Medium)
      .textAlign(TextAlign.Start)
      .width('100%')
      .maxLines(course.last > course.first ? 4 : 2)
      .textOverflow({ overflow: TextOverflow.Ellipsis })
    if (course.place) {
      Text(course.place)
        .fontSize(9.5)
        .fontColor(this.ink(course).body)
        .width('100%')
        .maxLines(Math.max(2, Math.ceil(this.fontScale * 2)))
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }
    if (this.arranging && course.teacher) {
      Text(course.teacher).fontSize(9).width('100%').fontColor(this.ink(course).body).maxLines(2)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }
  }

  @Builder
  private block(group: TimetableCell) {
    if (group.courses.length > 0 && group.first <= this.periodCount()) {
      Column({ space: 2 }) {
        if (group.courses.length === 1) {
          this.courseText(group.courses[0])
        } else {
          Text('冲突')
            .fontSize(9)
            .fontWeight(FontWeight.Bold)
            .fontColor($r('app.color.nishi_ios_sched_red_ink'))
          ForEach(group.courses, (c: Course) => {
            Text(c.name)
              .width('100%')
              .fontSize(11)
              .fontWeight(FontWeight.Medium)
              .maxLines(2)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .fontColor(this.ink(c).title)
              .onClick(() => { if (!this.arranging) this.onCourse(c) })
          }, (c: Course) => c.id.toString())
        }
      }
      .position({ x: 0, y: (group.first - 1) * this.rowHeight() + 2 })
      .height((Math.min(this.periodCount(), group.last) - group.first + 1) * this.rowHeight() - 4)
      .width('100%')
      .alignItems(HorizontalAlign.Start)
      .padding({ left: 3, right: 3, top: 4, bottom: 4 })
      .borderRadius(8)
      .border({
        width: group.courses.length > 1 ? 1 : (this.isActive(group.courses[0]) ? 1.5 : 0.5),
        color: group.courses.length > 1 ? $r('app.color.nishi_ios_sched_red') :
          (this.isActive(group.courses[0]) ? $r('app.color.nishi_ios_sched_blue') : this.ink(group.courses[0]).border)
      })
      .backgroundColor(this.ink(group.courses[0]).box)
      .clip(true)
      .accessibilityText(group.courses.length === 1 ? group.courses[0].name + '，' + group.courses[0].place :
        '冲突，' + group.courses.map((c: Course) => c.name).join('、'))
      .onClick(() => { if (!this.arranging && group.courses.length === 1) this.onCourse(group.courses[0]) })
      .hitTestBehavior(this.arranging ? HitTestMode.None : HitTestMode.Default)
    }
  }

  @Builder
  private draftCard(index: number) {
    Column({ space: 2 }) {
      Text(this.draftName.trim() || '新建课程')
        .fontSize(11)
        .fontWeight(FontWeight.Medium)
        .fontColor(this.clashing.includes(index) ? $r('app.color.nishi_ios_sched_red_ink') : $r('app.color.nishi_ios_sched_blue_ink'))
        .width('100%')
        .maxLines(Math.max(3, Math.ceil(this.fontScale * 3)))
        .textOverflow({ overflow: TextOverflow.Ellipsis })
      Text('周' + CN_DAYS[this.ghost(index).day - 1] + ' ' +
        this.ghost(index).first.toString() + '-' + this.ghost(index).last.toString())
        .fontSize(9.5)
        .fontColor($r('app.color.nishi_ios_sched_blue_ink'))
        .width('100%')
      if (this.draftPlace) {
        Text(this.draftPlace).fontSize(9).fontColor($r('app.color.nishi_ios_sched_blue_ink')).width('100%').maxLines(2)
      }
    }
    .width('100%')
    .height((this.ghost(index).last - this.ghost(index).first + 1) * this.rowHeight() - 4)
    .position({ x: 0, y: (this.ghost(index).first - 1) * this.rowHeight() + 2 })
    .padding(4)
    .borderRadius(8)
    .border({ width: this.active === index ? 2 : 1, color: this.clashing.includes(index) ?
      $r('app.color.nishi_ios_sched_red') : $r('app.color.nishi_ios_sched_blue') })
    .backgroundColor($r('app.color.nishi_ios_sched_blue_soft'))
    .hitTestBehavior(HitTestMode.None)
  }

  @Builder
  private column(day: DayPlan) {
    Stack({ alignContent: Alignment.TopStart }) {
      Column() {
        ForEach(PERIODS.slice(0, this.periodCount()), (n: number) => {
          Stack({ alignContent: Alignment.Center }) {
            Row().height(0.5).width('100%').backgroundColor($r('app.color.nishi_ios_sched_thin_line'))
          }
          .height(this.rowHeight())
          .width('100%')
          .onClick(() => { if (this.arranging) this.picked(day.day, n) })
          .accessibilityText('周' + CN_DAYS[day.day - 1] + '第 ' + n.toString() + ' 节')
          .accessibilityLevel(this.arranging ? 'yes' : 'no')
        }, (n: number) => n.toString())
      }
      .width('100%')
      .border({ width: { left: day.day === 1 ? 0 : 0.5 }, color: $r('app.color.nishi_ios_sched_thin_line') })
      Stack({ alignContent: Alignment.TopStart }) {
        ForEach(dayColumn(day), (cell: TimetableCell) => {
          this.block(cell)
        }, (cell: TimetableCell) => day.date + ':' + cell.first.toString() + ':' + this.book.revision.toString())
        if (this.arranging) {
          ForEach(this.drafts, (_slot: ArrangeSlot, i: number) => {
            if (this.ghost(i).day === day.day) {
              this.draftCard(i)
            }
          }, (_slot: ArrangeSlot, i: number) => i.toString())
        }
      }
      .width('100%')
      .height(this.rowHeight() * this.periodCount())
      .padding({ left: 2, right: 2 })
      .hitTestBehavior(this.arranging ? HitTestMode.None : HitTestMode.Default)
    }
    .layoutWeight(1)
    .height(this.rowHeight() * this.periodCount())
  }

  @Builder
  private header() {
    Row() {
      Text(Number(this.plan[0].date.slice(5, 7)).toString() + '月')
        .fontSize(11)
        .fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.nishi_ios_sched_tertiary'))
        .width(this.leftWidth())
        .maxLines(1)
        .textAlign(TextAlign.Center)
      ForEach(this.days(), (day: DayPlan) => {
        this.weekday(day)
      }, (day: DayPlan) => day.date + ':' + (day.isToday ? '1' : '0') + ':' + (this.displayedCurrentWeek ? '1' : '0'))
    }
    .width('100%')
    .constraintSize({ minHeight: this.metrics().dayHeader })
    .padding({ left: 8, right: 8, top: 6, bottom: 6 })
    .backgroundColor($r('app.color.nishi_ios_sched_surface'))
    Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_sched_line'))
  }

  @Builder
  private currentLine() {
    if (this.markY() >= 0) {
      Row()
        .width('100%')
        .height(1.5)
        .opacity(0.85)
        .position({ x: 0, y: this.markY() })
        .backgroundColor($r('app.color.nishi_ios_sched_red'))
        .accessibilityLevel('no')
        .hitTestBehavior(HitTestMode.None)
      if (this.dotX() >= 0) {
        Circle().width(7).height(7)
          .fill($r('app.color.nishi_ios_sched_red'))
          .position({ x: this.dotX(), y: this.markY() - 3.5 })
          .accessibilityLevel('no')
          .hitTestBehavior(HitTestMode.None)
      }
    }
  }

  @Builder
  private periodRows() {
    Row() {
      Column() {
        ForEach(PERIODS.slice(0, this.periodCount()), (n: number) => {
          Column({ space: 1 }) {
            Text(n.toString()).fontSize(11).fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.nishi_ios_sched_secondary'))
            Text(periodStart(n, this.book)).fontSize(8.5).fontColor($r('app.color.nishi_ios_sched_tertiary'))
            Text(periodEnd(n, this.book)).fontSize(8).fontColor($r('app.color.nishi_ios_sched_tertiary')).opacity(0.75)
          }
          .height(this.rowHeight())
          .width('100%')
          .justifyContent(FlexAlign.Center)
        }, (n: number) => n.toString())
      }
      .width(this.leftWidth())
      Stack({ alignContent: Alignment.TopStart }) {
        Row() {
          ForEach(this.days(), (day: DayPlan) => {
            this.column(day)
          }, (day: DayPlan) => day.date + ':' + this.book.revision.toString())
        }
        .width('100%')
        .height(this.rowHeight() * this.periodCount())
        this.currentLine()
      }
      .height(this.rowHeight() * this.periodCount())
      .layoutWeight(1)
      .onAreaChange((_old: Area, area: Area) => {
        const measured: number = Number(area.width)
        if (Number.isFinite(measured) && measured > 0 && Math.abs(this.gridWidth - measured) > 0.5) this.gridWidth = measured
      })
      .onGestureJudgeBegin((_info: GestureInfo, _event: BaseGestureEvent) =>
        this.arranging ? GestureJudgeResult.CONTINUE : GestureJudgeResult.REJECT)
      .gesture(
        PanGesture({ direction: PanDirection.All, distance: 6 })
          .onActionStart((event: GestureEvent) => { if (this.arranging) this.pan(event, true) })
          .onActionUpdate((event: GestureEvent) => { if (this.arranging) this.pan(event, false) })
          .onActionEnd(() => {
            const value: ArrangeSlot | undefined = this.gestureGhost
            this.gestureGhost = undefined
            if (this.arranging && value) this.onDraft(this.dragIndex, value)
          })
          .onActionCancel(() => { this.gestureGhost = undefined })
      )
    }
    .width('100%')
    .padding({ left: 8, right: 8 })
  }

  build() {
    Column() {
      if (this.plan.length === 7) {
        this.header()
        Scroll() {
          Column() {
            this.periodRows()
            if (!this.arranging) {
              Blank().height(16)
            }
          }
          .width('100%')
        }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
        .width('100%')
        .layoutWeight(1)
        .align(Alignment.Top)
        .scrollBar(BarState.Off)
        .parallelGesture(
          PanGesture({ direction: PanDirection.Horizontal, distance: 36 })
            .onActionEnd((event: GestureEvent) => {
              const dx: number = Math.abs(event.offsetX)
              if (!this.arranging && dx > 50 && dx > Math.abs(event.offsetY) * 1.4) this.onSwipe(event.offsetX < 0 ? 1 : -1)
            })
        )
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.nishi_ios_sched_canvas'))
  }
}
