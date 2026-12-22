import {
  CalendarCell, Course, DayPlan, ScheduleData, initialSchedule, monthGrid, periodStart, periodEnd,
  teachingWeek, todayISO
} from './ScheduleModel'
import { CN_DAYS, longWeekday, shortDate } from './ScheduleParity'
import {
  IOSCoursePaint, IOSTimetableMetrics, iosDayRowKey, iosDayRowFingerprint, iosPaletteMap, iosScheduleMetrics, visibleCourse
} from './IOSScheduleVisual'
import { iosCourseResources } from './IOSCourseResources'

/** The date is the row ID, not a volatile render, query or book revision. */
export class IOSAgendaRows implements IDataSource {
  private items: DayPlan[] = []
  private listeners: DataChangeListener[] = []

  totalCount(): number {
    return this.items.length
  }

  getData(index: number): DayPlan {
    return this.items[index]
  }

  registerDataChangeListener(listener: DataChangeListener): void {
    if (!this.listeners.includes(listener)) this.listeners.push(listener)
  }

  unregisterDataChangeListener(listener: DataChangeListener): void {
    const index: number = this.listeners.indexOf(listener)
    if (index >= 0) this.listeners.splice(index, 1)
  }

  replace(next: DayPlan[], styleChanged: boolean): void {
    const before: DayPlan[] = this.items
    this.items = next
    const structuralChange: boolean = next.length !== before.length ||
      next.some((row: DayPlan, i: number) => row.date !== before[i].date)
    const previous: Map<string, DayPlan> = new Map<string, DayPlan>()
    if (structuralChange) {
      before.forEach((row: DayPlan) => { previous.set(row.date, row) })
      this.listeners.forEach((listener: DataChangeListener) => listener.onDataReloaded())
    }
    next.forEach((row: DayPlan, i: number) => {
      const old: DayPlan | undefined = structuralChange ? previous.get(row.date) : before[i]
      // A reload may reuse the old component for a date still in the list.
      if (old && (styleChanged || iosDayRowFingerprint(old) !== iosDayRowFingerprint(row))) {
        this.listeners.forEach((listener: DataChangeListener) => listener.onDataChange(i))
      }
    })
  }
}

@Component
export struct ScheduleAgendaCourse {
  @Prop course: Course = new Course()
  @Prop book: ScheduleData = initialSchedule()
  @Prop periodOnly: boolean = false
  @Prop paletteIndex: number = 0
  @Prop compact: boolean = false
  onPick: (course: Course) => void = (_course: Course) => {}

  private location(): string {
    return [this.course.place, this.course.teacher].filter((s: string) => s.length > 0).join(' · ')
  }

  private time(): string {
    return this.periodOnly ? '第 ' + this.course.first.toString() + '-' + this.course.last.toString() + ' 节' :
      periodStart(this.course.first, this.book) + '–' + periodEnd(this.course.last, this.book)
  }

  @Builder
  private information() {
    Column({ space: 2 }) {
      Text(this.course.name)
        .width('100%')
        .fontSize(17)
        .fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.nishi_ios_sched_ink'))
      if (this.location()) {
        Text(this.location())
          .width('100%')
          .fontSize(12)
          .fontColor($r('app.color.nishi_ios_sched_secondary'))
      }
      if (this.compact) {
        Text(this.time())
          .width('100%')
          .fontSize(12)
          .fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.nishi_ios_sched_secondary'))
          .margin({ top: 3 })
      }
    }
    .layoutWeight(1)
    .alignItems(HorizontalAlign.Start)
  }

  build() {
    Row({ space: 12 }) {
      Row()
        .width(4)
        .height(32)
        .borderRadius(3)
        .backgroundColor(iosCourseResources(this.paletteIndex).dot)
        .accessibilityLevel('no')
      this.information()
      if (!this.compact) {
        Text(this.time())
          .fontSize(12)
          .fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.nishi_ios_sched_secondary'))
          .maxLines(1)
      }
    }
    .width('100%')
    .constraintSize({ minHeight: 56 })
    .padding({ left: 14, right: 14, top: this.periodOnly ? 12 : 10, bottom: this.periodOnly ? 12 : 10 })
    .accessibilityGroup(true)
    .accessibilityText(this.course.name + '，' + this.location() + '，' + this.time())
    .onClick(() => this.onPick(this.course))
  }
}

@Component
export struct ScheduleAgenda {
  @Prop @Watch('replaceRows') days: DayPlan[] = []
  @Prop @Watch('bookChanged') book: ScheduleData = initialSchedule()
  @Prop today: string = todayISO()
  @Prop compact: boolean = false
  onCourse: (value: Course) => void = (_value: Course) => {}
  onVisible: (date: string) => void = (_date: string) => {}
  @State private query: string = ''
  @State private empty: boolean = false
  @State private palette: Map<string, IOSCoursePaint> = new Map<string, IOSCoursePaint>()
  private list: IOSAgendaRows = new IOSAgendaRows()
  private scroll: Scroller = new Scroller()
  private anchor: string = ''

  aboutToAppear(): void {
    this.bookChanged()
  }

  private bookChanged(): void {
    this.palette = iosPaletteMap(this.book.courses, false)
    this.refresh(true)
  }

  private replaceRows(): void {
    this.refresh(false)
  }

  private refresh(styleChanged: boolean): void {
    const start: string = this.days.length ? this.days[0].date : ''
    const freshAnchor: boolean = start !== this.anchor
    this.anchor = start
    const keyword: string = this.query.trim()
    if (!keyword) {
      this.list.replace(this.days, styleChanged)
    } else {
      const matches: DayPlan[] = []
      this.days.forEach((day: DayPlan) => {
        const courses: Course[] = day.courses.filter((course: Course) => visibleCourse(course, keyword))
        if (courses.length === 0) return
        const row: DayPlan = new DayPlan()
        row.date = day.date
        row.day = day.day
        row.isToday = day.isToday
        row.courses = courses
        row.conflicts = day.conflicts
        matches.push(row)
      })
      this.list.replace(matches, styleChanged)
    }
    this.empty = !!keyword && this.list.totalCount() === 0
    if (freshAnchor) this.scroll.scrollToIndex(0, false)
  }

  private search(text: string): void {
    this.query = text
    this.refresh(false)
    this.scroll.scrollToIndex(0, false)
  }

  private weekText(day: DayPlan): string {
    const n: number = teachingWeek(this.book, day.date)
    return n ? '第 ' + n.toString() + ' 周' : '非教学周'
  }

  @Builder
  private searchField() {
    Row({ space: 8 }) {
      Image($r('app.media.nishi_ios_sched_search'))
        .width(18)
        .height(18)
        .fillColor($r('app.color.nishi_ios_sched_secondary'))
        .accessibilityLevel('no')
      TextInput({ text: this.query, placeholder: '搜索课程、地点或老师' })
        .padding(0)
        .layoutWeight(1)
        .constraintSize({ minHeight: 34 })
        .fontSize(17)
        .fontColor($r('app.color.nishi_ios_sched_ink'))
        .placeholderColor($r('app.color.nishi_ios_sched_tertiary'))
        .backgroundColor(Color.Transparent)
        .maxLength(40)
        .onChange((text: string) => this.search(text))
      if (this.query) {
        Button({ type: ButtonType.Circle }) {
          Image($r('app.media.nishi_ios_sched_clear'))
            .width(16)
            .height(16)
            .fillColor($r('app.color.nishi_ios_sched_secondary'))
        }
        .width(34)
        .height(36)
        .padding(0)
        .accessibilityText('清空搜索')
        .backgroundColor(Color.Transparent)
        .onClick(() => this.search(''))
      }
    }
    .width('100%')
    .padding({ left: 12, right: 8, top: 3, bottom: 3 })
    .borderRadius(12)
    .backgroundColor($r('app.color.nishi_ios_sched_surface'))
  }

  @Builder
  private dayGroup(day: DayPlan) {
    Column({ space: 8 }) {
      Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.SpaceBetween, alignItems: ItemAlign.Center }) {
        Row({ space: 6 }) {
          Text(shortDate(day.date) + ' ' + longWeekday(day.date))
            .fontSize(17)
            .fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.nishi_ios_sched_ink'))
        }
        if (day.date === this.today) {
          Text('今天')
            .fontSize(11)
            .fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.nishi_ios_sched_blue_ink'))
            .borderRadius(12)
            .backgroundColor($r('app.color.nishi_ios_sched_blue_soft'))
            .padding({ left: 8, right: 8, top: 4, bottom: 4 })
        }
        Text(this.weekText(day))
          .fontSize(12)
          .margin({ left: 4 })
          .fontColor($r('app.color.nishi_ios_sched_secondary'))
      }
      .width('100%')
      if (day.courses.length === 0) {
        Text('无安排课程')
          .width('100%')
          .fontSize(15)
          .fontColor($r('app.color.nishi_ios_sched_tertiary'))
          .padding(14)
          .borderRadius(14)
          .backgroundColor($r('app.color.nishi_ios_sched_surface'))
      } else {
        Column() {
          ForEach(day.courses, (course: Course, i: number) => {
            ScheduleAgendaCourse({
              course, book: this.book, compact: this.compact,
              paletteIndex: this.palette.get(course.name)?.index ?? 0,
              onPick: (value: Course) => this.onCourse(value)
            })
            if (i < day.courses.length - 1) {
              Divider()
                .strokeWidth(0.5)
                .color($r('app.color.nishi_ios_sched_line'))
                .margin({ left: 30 })
            }
          }, (c: Course) => this.book.revision + ':' + c.id.toString())
        }
        .width('100%')
        .backgroundColor($r('app.color.nishi_ios_sched_surface'))
        .borderRadius(14)
        .clip(true)
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .padding({ bottom: 12 })
  }

  build() {
    List({ scroller: this.scroll }) {
      ListItem() {
        Column() {
          this.searchField()
        }
        .padding({ top: 16, bottom: 12 })
        .width('100%')
      }
      LazyForEach(this.list, (day: DayPlan) => {
        ListItem() {
          this.dayGroup(day)
        }
      }, (day: DayPlan) => iosDayRowKey(day))
      if (this.empty) {
        ListItem() {
          Text('没有匹配的课程')
            .fontSize(15).width('100%').padding(14)
            .fontColor($r('app.color.nishi_ios_sched_secondary'))
            .backgroundColor($r('app.color.nishi_ios_sched_surface'))
            .borderRadius(14)
        }
      }
      ListItem() {
        Row().height(16).width('100%')
      }
    }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
    .width('100%')
    .height('100%')
    .padding({ left: 16, right: 16 })
    .cachedCount(2)
    .scrollBar(BarState.Off)
    .onScrollIndex((start: number, _end: number, _center: number) => {
      const i: number = Math.max(0, start - 1)
      if (i < this.list.totalCount()) this.onVisible(this.list.getData(i).date)
    })
  }
}

@Component
export struct ScheduleCalendarMonth {
  @Prop @Watch('refresh') book: ScheduleData = initialSchedule()
  @Prop @Watch('refresh') anchor: string = todayISO()
  @Prop @Watch('refresh') selected: string = todayISO()
  @Prop today: string = todayISO()
  @Prop fontScale: number = 1
  @Prop parentWidth: number = 420
  onPick: (date: string) => void = (_date: string) => {}
  onShift: (delta: number) => void = (_delta: number) => {}
  onCourse: (value: Course) => void = (_value: Course) => {}
  @State private rows: CalendarCell[][] = []
  @State private currentCourses: Course[] = []
  @State private palette: Map<string, IOSCoursePaint> = new Map<string, IOSCoursePaint>()

  aboutToAppear(): void {
    this.refresh()
  }

  private refresh(): void {
    const days: CalendarCell[][] = monthGrid(this.book, this.anchor)
    this.rows = days
    this.palette = iosPaletteMap(this.book.courses, false)
    const courses: Course[] = []
    for (const row of days) {
      const cell: CalendarCell | undefined = row.find((d: CalendarCell) => d.date === this.selected)
      if (!cell) continue
      courses.push(...cell.courses)
      break
    }
    this.currentCourses = courses
  }

  private metrics(): IOSTimetableMetrics {
    return iosScheduleMetrics(this.parentWidth, this.fontScale)
  }

  private summary(): string {
    const week: number = teachingWeek(this.book, this.selected)
    return (week ? '第 ' + week.toString() + ' 周' : '非教学周') + ' · ' + this.currentCourses.length.toString() + ' 节'
  }

  @Builder
  private day(item: CalendarCell) {
    if (item.date === '') {
      Blank().layoutWeight(1).height(this.metrics().monthDate + 8)
    } else {
      Column({ space: 3 }) {
        Text(Number(item.date.slice(8)).toString())
          .fontSize(this.metrics().monthFont)
          .width(this.metrics().monthDateWidth)
          .height(this.metrics().monthDate)
          .textAlign(TextAlign.Center)
          .fontWeight(item.date === this.selected || item.date === this.today ? FontWeight.Bold : FontWeight.Normal)
          .fontColor(item.date === this.selected ? Color.White :
            (item.date === this.today ? $r('app.color.nishi_ios_sched_blue_ink') : $r('app.color.nishi_ios_sched_ink')))
          .borderRadius(this.metrics().monthDate / 2)
          .backgroundColor(item.date === this.selected ? $r('app.color.nishi_ios_sched_blue_filled') : Color.Transparent)
        Circle()
          .width(5)
          .height(5)
          .fill(item.courses.length === 0 ? Color.Transparent :
            (item.date === this.selected ? $r('app.color.nishi_ios_sched_blue_ink') : $r('app.color.nishi_ios_sched_calendar_dot')))
      }
      .layoutWeight(1)
      .constraintSize({ minHeight: this.metrics().monthDate + 8 })
      .accessibilityGroup(true)
      .accessibilityText(item.date + '，' + longWeekday(item.date) + '，' +
        item.courses.length.toString() + '个时段' + (item.date === this.selected ? '，已选中' : ''))
      .onClick(() => this.onPick(item.date))
    }
  }

  @Builder
  private monthArrow(delta: number) {
    Button({ type: ButtonType.Circle }) {
      Image(delta < 0 ? $r('app.media.nishi_ios_sched_left') : $r('app.media.nishi_ios_sched_right'))
        .width(20)
        .height(20)
        .fillColor($r('app.color.nishi_ios_sched_blue'))
    }
    .width(42)
    .height(42)
    .backgroundColor(Color.Transparent)
    .padding(0)
    .accessibilityText(delta < 0 ? '上个月' : '下个月')
    .onClick(() => this.onShift(delta))
  }

  build() {
    Scroll() {
      Column({ space: 14 }) {
        Row() {
          this.monthArrow(-1)
          Text(this.anchor.slice(0, 4) + '年 ' + Number(this.anchor.slice(5, 7)).toString() + '月')
            .fontSize(17)
            .fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.nishi_ios_sched_ink'))
            .textAlign(TextAlign.Center)
            .layoutWeight(1)
          this.monthArrow(1)
        }
        .width('100%')
        .padding({ left: 0, right: 0, top: 7 })
        Column({ space: 6 }) {
          Row({ space: 4 }) {
            ForEach(CN_DAYS, (d: string) => {
              Text(d)
                .fontSize(11)
                .fontWeight(FontWeight.Medium)
                .fontColor($r('app.color.nishi_ios_sched_secondary'))
                .layoutWeight(1)
                .textAlign(TextAlign.Center)
            }, (d: string) => d)
          }
          .width('100%')
          .padding({ bottom: 4 })
          ForEach(this.rows, (cells: CalendarCell[], row: number) => {
            Row({ space: 4 }) {
              ForEach(cells, (item: CalendarCell, col: number) => {
                this.day(item)
              }, (item: CalendarCell, col: number) => item.date + ':' + col.toString())
            }
            .width('100%')
          }, (_cells: CalendarCell[], row: number) => this.anchor.slice(0, 7) + ':' + this.book.revision + ':' + row.toString())
        }
        .width('100%')
        .padding({ left: 14, right: 14, top: 14, bottom: 12 })
        .borderRadius(16)
        .backgroundColor($r('app.color.nishi_ios_sched_surface'))
        Column({ space: 8 }) {
          Row({ space: 10 }) {
            Text(shortDate(this.selected) + ' ' + longWeekday(this.selected))
              .fontSize(17).fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.nishi_ios_sched_ink')).layoutWeight(1)
            Text(this.summary())
              .fontSize(14)
              .fontColor($r('app.color.nishi_ios_sched_secondary'))
          }.width('100%')
          if (this.currentCourses.length === 0) {
            Column({ space: 4 }) {
              Text('当日无课程')
                .fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_sched_ink'))
              Text('可以自由安排自习或休息。')
                .fontSize(13).fontColor($r('app.color.nishi_ios_sched_secondary'))
            }
            .width('100%')
            .padding(16)
            .borderRadius(16)
            .backgroundColor($r('app.color.nishi_ios_sched_surface'))
          } else {
            Column() {
              ForEach(this.currentCourses, (course: Course, i: number) => {
                ScheduleAgendaCourse({
                  course, book: this.book, compact: this.metrics().compactToolbar && this.fontScale > 1.3,
                  periodOnly: true, paletteIndex: this.palette.get(course.name)?.index ?? 0,
                  onPick: (value: Course) => this.onCourse(value)
                })
                if (i < this.currentCourses.length - 1) {
                  Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_sched_line')).margin({ left: 30 })
                }
              }, (c: Course) => this.book.revision + ':' + c.id.toString())
            }
            .width('100%')
            .borderRadius(16)
            .clip(true)
            .backgroundColor($r('app.color.nishi_ios_sched_surface'))
          }
        }.width('100%')
        Blank().height(16)
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 8 })
    }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
    .width('100%')
    .height('100%')
    .align(Alignment.Top)
    .scrollBar(BarState.Off)
  }
}
