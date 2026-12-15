import {
  Course, DayPlan, ScheduleData, TimetableCell, dayColumn, initialSchedule, periodStart, periodEnd
} from './ScheduleModel'
import {
  ArrangeSlot, CN_DAYS, PERIODS, CoursePaint, abbrWeekRoom, arrangementDrag, cleanCourseName,
  paletteForAgenda, paletteForWeek, slot
} from './ScheduleParity'

const ENGLISH: string[] = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

/** WeekBrowse.kt (seven columns, vertical scroll, horizontal week swipe) and
 * ScheduleGrid.kt (same timetable, editing-specific time/teacher and ghosts). */
@Component
export struct ScheduleWeek {
  @Prop @Watch('recolor') book: ScheduleData = initialSchedule()
  @Prop plan: DayPlan[] = []
  @Prop focus: string = ''
  @Prop today: string = ''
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
  @State private palette: Map<string, CoursePaint> = new Map<string, CoursePaint>()
  @State private gestureGhost: ArrangeSlot | undefined = undefined
  private gridWidth: number = 320
  private startDay: number = 1
  private startPeriod: number = 1
  private dragIndex: number = 0
  private dragMode: string = 'new'
  private base: ArrangeSlot = new ArrangeSlot()

  aboutToAppear(): void {
    this.recolor()
  }

  private recolor(): void {
    this.palette = paletteForWeek(this.book.courses)
  }

  private ink(course: Course): CoursePaint {
    return this.palette.get(course.name) ?? paletteForAgenda(course.name)
  }

  private rowHeight(): number {
    return this.arranging ? 64 : 50
  }

  private leftWidth(): number {
    return this.arranging ? 58 : 36
  }

  private days(): DayPlan[] {
    return this.arranging && !this.book.showWeekends ? this.plan.slice(0, 5) : this.plan
  }

  private periodCount(): number {
    if (!this.arranging) return 13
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
    Column({ space: this.arranging ? 1 : 0 }) {
      Text(day.date === this.today ? '今' : CN_DAYS[day.day - 1])
        .fontSize(this.arranging ? 11.44 : 12)
        .lineHeight(14)
        .fontWeight(day.date === this.focus || day.date === this.today ? FontWeight.Bold : FontWeight.Medium)
        .fontColor(!this.arranging && day.date === this.focus ? Color.White :
          (this.arranging && day.date === this.today ? '#D95F5F' :
            (day.date === this.today ? $r('app.color.nishi_sched_ink') : $r('app.color.nishi_sched_mid'))))
      Text(Number(day.date.slice(8)).toString())
        .fontSize(this.arranging ? 8.32 : 12)
        .lineHeight(this.arranging ? 10 : 14)
        .fontWeight(day.date === this.focus || day.date === this.today ? FontWeight.Bold : FontWeight.Medium)
        .fontColor(!this.arranging && day.date === this.focus ? Color.White :
          $r('app.color.nishi_sched_mid'))
      if (this.arranging) {
        Circle()
          .width(3)
          .height(3)
          .fill(day.date === this.today ? '#D95F5F' : $r('app.color.nishi_sched_gray'))
          .opacity(day.date === this.today ? 1 : 0.35)
      }
    }
    .layoutWeight(1)
    .justifyContent(FlexAlign.Center)
    .constraintSize({ minHeight: this.arranging ? 46 : 34 })
    .margin({ left: 1, right: 1 })
    .borderRadius(10)
    .backgroundColor(!this.arranging && day.date === this.focus ? $r('app.color.nishi_sched_brand') :
      (!this.arranging && day.date === this.today ? $r('app.color.nishi_sched_brand_soft') : Color.Transparent))
    .accessibilityText(day.date + '，' + CN_DAYS[day.day - 1] + (day.date === this.today ? '，今天' : ''))
  }

  @Builder
  private courseText(course: Course) {
    Text(this.arranging ? course.name : cleanCourseName(course.name))
      .fontSize(this.arranging ? 10.4 : 12)
      .lineHeight(this.arranging ? 12 : 14)
      .fontColor(this.ink(course).title)
      .fontWeight(FontWeight.Bold)
      .textAlign(this.arranging ? TextAlign.Center : TextAlign.Start)
      .width('100%')
      .maxLines(Math.min(5, course.last - course.first + (course.place && course.last > course.first ? 2 : 3)))
      .textOverflow({ overflow: TextOverflow.Ellipsis })
    if (!this.arranging && course.place && course.last > course.first) {
      Text(abbrWeekRoom(course.place))
        .fontSize(9)
        .lineHeight(11)
        .fontColor(this.ink(course).body)
        .width('100%')
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }
    if (this.arranging && (course.teacher || course.place)) {
      Blank().layoutWeight(1)
      Column({ space: 2 }) {
        if (course.teacher) {
          Text(course.teacher).fontSize(9).fontColor(this.ink(course).body).maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        if (course.place) {
          Text(course.place).fontSize(8.5).fontColor(this.ink(course).body).maxLines(2)
            .textAlign(TextAlign.Center).textOverflow({ overflow: TextOverflow.Ellipsis })
        }
      }
      .width('100%')
      .padding({ top: 2, bottom: 2 })
      .backgroundColor('#63FFFFFF')
    }
  }

  @Builder
  private block(group: TimetableCell) {
    if (group.courses.length > 0 && group.first <= this.periodCount()) {
      Column({ space: 1 }) {
        if (group.courses.length === 1) {
          this.courseText(group.courses[0])
        } else {
          Text('冲突')
            .fontSize(9)
            .fontWeight(FontWeight.Bold)
            .fontColor($r('app.color.nishi_sched_danger'))
          ForEach(group.courses, (c: Course) => {
            Text(cleanCourseName(c.name))
              .width('100%')
              .fontSize(11)
              .fontWeight(FontWeight.Bold)
              .lineHeight(13)
              .maxLines(2)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .fontColor(this.ink(c).title)
              .onClick(() => { if (!this.arranging) this.onCourse(c) })
          }, (c: Course) => c.id.toString())
        }
      }
      .position({ x: 0, y: (group.first - 1) * this.rowHeight() + (this.arranging ? 2 : 1) })
      .height((Math.min(this.periodCount(), group.last) - group.first + 1) * this.rowHeight() - (this.arranging ? 4 : 2))
      .width('100%')
      .alignItems(HorizontalAlign.Start)
      .padding({ left: 3, right: 3, top: 2, bottom: 2 })
      .borderRadius(this.arranging ? 6 : 6)
      .border({ width: group.courses.length > 1 ? 1 : 0, color: $r('app.color.nishi_sched_danger') })
      .backgroundColor(this.ink(group.courses[0]).container)
      .clip(true)
      .accessibilityText(group.courses.length === 1 ? group.courses[0].name : '冲突，' +
        group.courses.map((c: Course) => c.name).join('、'))
      .onClick(() => { if (!this.arranging && group.courses.length === 1) this.onCourse(group.courses[0]) })
      .hitTestBehavior(this.arranging ? HitTestMode.None : HitTestMode.Default)
    }
  }

  @Builder
  private draftCard(index: number) {
    Column({ space: 2 }) {
      Text(this.draftName.trim() || '新建课程')
        .fontSize(10)
        .fontWeight(FontWeight.Bold)
        .fontColor(this.clashing.includes(index) ? $r('app.color.nishi_sched_danger') : $r('app.color.nishi_sched_brand_ink'))
        .width('100%')
        .maxLines(3)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
      Text('周' + CN_DAYS[this.ghost(index).day - 1] + ' ' +
        this.ghost(index).first.toString() + '-' + this.ghost(index).last.toString())
        .fontSize(8)
        .fontColor($r('app.color.nishi_sched_brand_ink'))
        .width('100%')
      if (this.draftPlace) {
        Text(this.draftPlace).fontSize(8).fontColor($r('app.color.nishi_sched_brand_ink')).width('100%').maxLines(1)
      }
    }
    .width('100%')
    .height((this.ghost(index).last - this.ghost(index).first + 1) * this.rowHeight() - 4)
    .position({ x: 0, y: (this.ghost(index).first - 1) * this.rowHeight() + 2 })
    .padding(4)
    .borderRadius(6)
    .border({ width: this.active === index ? 2 : 1, color: this.clashing.includes(index) ?
      $r('app.color.nishi_sched_danger') : $r('app.color.nishi_sched_brand') })
    .backgroundColor($r('app.color.nishi_sched_ghost'))
    .hitTestBehavior(HitTestMode.None)
  }

  @Builder
  private column(day: DayPlan) {
    Stack({ alignContent: Alignment.TopStart }) {
      Column() {
        ForEach(PERIODS.slice(0, this.periodCount()), (n: number) => {
          Blank()
            .height(this.rowHeight())
            .width('100%')
            .border({ width: { bottom: 1 }, color: $r('app.color.nishi_sched_line') })
            .onClick(() => { if (this.arranging) this.picked(day.day, n) })
            .accessibilityText('周' + CN_DAYS[day.day - 1] + '第 ' + n.toString() + ' 节')
            .accessibilityLevel(this.arranging ? 'yes' : 'no')
        }, (n: number) => n.toString())
      }
      .width('100%')
      .border({ width: { left: 1, top: 1 }, color: $r('app.color.nishi_sched_line') })
      .backgroundColor(!this.arranging && day.date === this.focus ? $r('app.color.nishi_sched_week_focus') : Color.Transparent)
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
      .padding({ left: 1, right: 1 })
      .hitTestBehavior(HitTestMode.Transparent)
    }
    .layoutWeight(1)
    .height(this.rowHeight() * this.periodCount())
  }

  build() {
    Scroll() {
      Column() {
        if (this.plan.length === 7) {
          Column() {
            Row() {
              if (this.arranging) {
                Column() {
                  Text(Number(this.plan[0].date.slice(5, 7)).toString())
                    .fontSize(20)
                    .lineHeight(21)
                    .fontWeight(FontWeight.Bold)
                    .fontColor($r('app.color.nishi_sched_brand_ink'))
                  Text(ENGLISH[Number(this.plan[0].date.slice(5, 7)) - 1])
                    .fontSize(8)
                    .lineHeight(10)
                    .letterSpacing(1)
                    .fontColor($r('app.color.nishi_sched_brand_ink'))
                }
                .width(this.leftWidth())
              } else {
                Blank().width(this.leftWidth()).height(36)
              }
              ForEach(this.days(), (day: DayPlan) => {
                this.weekday(day)
              }, (day: DayPlan) => day.date)
            }
            .width('100%')
            .padding({ bottom: this.arranging ? 0 : 4 })
            Row() {
              Column() {
                ForEach(PERIODS.slice(0, this.periodCount()), (n: number) => {
                  Column({ space: this.arranging ? 1 : 5 }) {
                    Text(n.toString())
                      .fontSize(this.arranging ? 15 : 13)
                      .fontWeight(FontWeight.Bold)
                      .fontColor($r('app.color.nishi_sched_ink'))
                    Text(periodStart(n, this.book))
                      .fontSize(this.arranging ? 9 : 8)
                      .fontColor($r('app.color.nishi_sched_gray'))
                    if (this.arranging) {
                      Text(periodEnd(n, this.book)).fontSize(9).fontColor($r('app.color.nishi_sched_gray'))
                    }
                  }
                  .height(this.rowHeight())
                  .width('100%')
                  .justifyContent(FlexAlign.Center)
                }, (n: number) => n.toString())
              }
              .width(this.leftWidth())
              Row() {
                ForEach(this.days(), (day: DayPlan) => {
                  this.column(day)
                }, (day: DayPlan) => day.date + ':' + this.book.revision.toString())
              }
              .height(this.rowHeight() * this.periodCount())
              .layoutWeight(1)
              .onAreaChange((_old: Area, area: Area) => { this.gridWidth = Number(area.width) })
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
                  .onActionCancel(() => { this.gestureGhost = undefined }),
                GestureMask.IgnoreInternal
              )
            }
            .width('100%')
          }
          .width('100%')
          .borderRadius(this.arranging ? 18 : 0)
          .border({ width: this.arranging ? 1 : 0, color: $r('app.color.nishi_sched_edge') })
          .clip(true)
          .backgroundColor($r('app.color.nishi_sched_card'))
          .margin({ left: this.arranging ? 10 : 0, right: this.arranging ? 10 : 0 })
        }
        if (!this.arranging) {
          Blank().height(112)
        }
      }
      .width('100%')
    }
    .width('100%')
    .height('100%')
    .align(Alignment.Top)
    .scrollBar(BarState.Off)
    .parallelGesture(
      PanGesture({ direction: PanDirection.Horizontal, distance: 18 })
        .onActionEnd((event: GestureEvent) => {
          if (!this.arranging && Math.abs(event.offsetX) >= 36) this.onSwipe(event.offsetX < 0 ? 1 : -1)
        })
    )
  }
}
