import { CalendarCell, Course, DayPlan, ScheduleData, initialSchedule, monthGrid, periodStart, periodEnd, todayISO } from './ScheduleModel'
import { CN_DAYS, longWeekday, paletteForAgenda, shortDate, timeChinese } from './ScheduleParity'
import { lunar } from './ScheduleLunar'

@Component
export struct ScheduleAgendaCourse {
  @Prop course: Course = new Course()
  @Prop book: ScheduleData = initialSchedule()
  onPick: (course: Course) => void = (_course: Course) => {}

  private location(): string {
    return [this.course.campus, this.course.place].filter((s: string) => s.length > 0).join(' ')
  }

  build() {
    Row() {
      Blank()
        .width(5)
        .height(64)
        .borderRadius(4)
        .backgroundColor(paletteForAgenda(this.course.name).dot)
      Column({ space: 3 }) {
        Text(this.course.name)
          .width('100%')
          .fontSize(18)
          .lineHeight(23)
          .fontColor($r('app.color.nishi_sched_ink'))
          .maxLines(2)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        Row({ space: 4 }) {
          Image($r('app.media.nishi_sched_location'))
            .width(15)
            .height(15)
            .fillColor($r('app.color.nishi_sched_gray'))
            .accessibilityLevel('no')
          Text(this.location())
            .layoutWeight(1)
            .fontSize(13)
            .lineHeight(17)
            .fontColor($r('app.color.nishi_sched_gray'))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .width('100%')
      }
      .layoutWeight(1)
      .padding({ left: 18, right: 10 })
      .alignItems(HorizontalAlign.Start)
      Column({ space: 2 }) {
        Text(timeChinese(periodStart(this.course.first, this.book)))
          .fontSize(16)
          .lineHeight(22)
          .fontColor($r('app.color.nishi_sched_ink'))
          .maxLines(1)
        Text(timeChinese(periodEnd(this.course.last, this.book)))
          .fontSize(16)
          .lineHeight(22)
          .fontColor($r('app.color.nishi_sched_gray'))
          .maxLines(1)
      }
      .alignItems(HorizontalAlign.End)
    }
    .width('100%')
    .padding({ left: 48, right: 48, top: 11, bottom: 11 })
    .accessibilityGroup(true)
    .accessibilityText(this.course.name + '，' + this.location() + '，' +
      periodStart(this.course.first, this.book) + '至' + periodEnd(this.course.last, this.book))
    .onClick(() => this.onPick(this.course))
  }
}

@Component
export struct ScheduleAgenda {
  @Prop @Watch('resetList') days: DayPlan[] = []
  @Prop book: ScheduleData = initialSchedule()
  @Prop today: string = todayISO()
  onCourse: (value: Course) => void = (_value: Course) => {}
  onVisible: (date: string) => void = (_date: string) => {}
  private scroll: Scroller = new Scroller()

  private resetList(): void {
    this.scroll.scrollToIndex(0, false)
  }

  @Builder
  private dayGroup(day: DayPlan) {
    Column() {
      Row() {
        Text(longWeekday(day.date) + ' ' + shortDate(day.date))
          .layoutWeight(1)
          .fontSize(19)
          .lineHeight(25)
          .fontWeight(FontWeight.Bold)
          .fontColor(day.date === this.today ? $r('app.color.nishi_sched_brand_ink') : $r('app.color.nishi_sched_ink'))
        Text(lunar.text(day.date, true))
          .fontSize(14)
          .fontColor($r('app.color.nishi_sched_gray'))
      }
      .width('100%')
      .padding({ left: 48, right: 48, top: 8, bottom: 8 })
      if (day.courses.length === 0) {
        Text('没有课程')
          .width('100%')
          .padding({ left: 52, bottom: 18 })
          .fontSize(13)
          .lineHeight(19)
          .fontColor($r('app.color.nishi_sched_gray'))
          .opacity(0.7)
      } else {
        ForEach(day.courses, (c: Course, i: number) => {
          ScheduleAgendaCourse({course: c, book: this.book, onPick: (course: Course) => this.onCourse(course)})
          if (i < day.courses.length - 1) {
            Divider()
              .color($r('app.color.nishi_sched_line'))
              .opacity(0.75)
              .margin({ left: 80, right: 48 })
          }
        }, (c: Course) => c.id.toString())
        Blank().height(24)
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  build() {
    List({ scroller: this.scroll }) {
      ForEach(this.days, (day: DayPlan) => {
        ListItem() {
          this.dayGroup(day)
        }
      }, (day: DayPlan) => day.date + ':' + this.book.revision.toString())
      ListItem() {
        Row().height(112).width('100%')
      }
    }
    .onScrollIndex((start: number, _end: number, _center: number) => {
      const item: DayPlan | undefined = this.days[start]
      if (item) this.onVisible(item.date)
    })
    .scrollBar(BarState.Off)
    .width('100%')
    .height('100%')
  }
}

@Component
export struct ScheduleCalendarMonth {
  @Prop @Watch('refresh') book: ScheduleData = initialSchedule()
  @Prop @Watch('refresh') anchor: string = todayISO()
  @Prop selected: string = todayISO()
  @Prop today: string = todayISO()
  onPick: (date: string) => void = (_date: string) => {}
  @State private rows: CalendarCell[][] = []

  aboutToAppear(): void {
    this.refresh()
  }

  private refresh(): void {
    this.rows = monthGrid(this.book, this.anchor)
  }

  @Builder
  private day(item: CalendarCell) {
    if (item.date === '') {
      Blank().layoutWeight(1).height(80)
    } else {
      Column({ space: 3 }) {
        Text(Number(item.date.slice(8)).toString())
          .fontSize(20)
          .lineHeight(25)
          .fontWeight(item.date === this.selected || item.date === this.today ? FontWeight.Bold : FontWeight.Normal)
          .fontColor(item.date === this.selected ? Color.White : $r('app.color.nishi_sched_ink'))
        Text(lunar.text(item.date))
          .fontSize(11)
          .lineHeight(14)
          .fontColor(item.date === this.selected ? '#D9FFFFFF' : $r('app.color.nishi_sched_gray'))
          .maxLines(1)
        Row({ space: 3 }) {
          ForEach(item.courses.slice(0, 4), (c: Course) => {
            Circle()
              .width(5)
              .height(5)
              .fill(item.date === this.selected ? Color.White : paletteForAgenda(c.name).dot)
          }, (c: Course) => c.id.toString())
        }
        .margin({ top: 2 })
      }
      .layoutWeight(1)
      .height(76)
      .padding({ top: 5 })
      .margin(2)
      .borderRadius(18)
      .backgroundColor(item.date === this.selected ? $r('app.color.nishi_sched_brand') :
        (item.date === this.today ? $r('app.color.nishi_sched_brand_soft') : Color.Transparent))
      .accessibilityGroup(true)
      .accessibilityText(item.date + '，' + longWeekday(item.date) + '，' + item.courses.length.toString() + '个时段')
      .onClick(() => this.onPick(item.date))
    }
  }

  build() {
    Scroll() {
      Column() {
        Row() {
          ForEach(CN_DAYS, (d: string) => {
            Text(d)
              .fontSize(17)
              .fontColor($r('app.color.nishi_sched_gray'))
              .layoutWeight(1)
              .textAlign(TextAlign.Center)
          }, (d: string) => d)
        }
        .width('100%')
        .padding({ top: 8, bottom: 8 })
        ForEach(this.rows, (cells: CalendarCell[], row: number) => {
          Row() {
            ForEach(cells, (item: CalendarCell, col: number) => {
              this.day(item)
            }, (item: CalendarCell, col: number) => item.date + ':' + col.toString())
          }
          .width('100%')
          .height(80)
        }, (cells: CalendarCell[], row: number) => this.anchor.slice(0, 7) + ':' + row.toString())
        Blank().height(112)
      }
      .width('100%')
      .padding({ left: 48, right: 48, top: 8 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.Top)
    .scrollBar(BarState.Off)
  }
}
