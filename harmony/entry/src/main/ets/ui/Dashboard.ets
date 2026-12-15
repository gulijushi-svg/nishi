import { common } from '@kit.AbilityKit'
import { readSchedule } from '../features/schedule/ScheduleStore'
import { readAcademics } from '../features/study/AcademicStore'
import { AcademicBook, findSet } from '../features/study/AcademicBook'
import { AcademicData, AcademicRecord, AcademicTerm, schoolTerm } from '../features/study/AcademicData'
import { AcademicTotals, academicTotals } from '../features/study/AcademicParser'
import { HomeDay, greeting, homeDate, homeDay, homeShortcutColumns } from './HomeModel'

/** Nishi Android 1.3.2 HomeScreen.kt: greeting, two-part agenda card, six shortcuts, PU. */
@Component
export struct Dashboard {
  @Prop @Watch('activeChanged') active: boolean = false
  @Prop pocketEnabled: boolean = false
  @Prop pocketSubtitle: string = '郑州师范学院 · 进入后填写 PU 口袋账号和密码'
  open: (section: string, date: string) => void = () => {}
  @StorageProp('nishiFontScale') deviceFontScale: number = 1
  @StorageProp('nishiHomeReset') @Watch('scrollToStart') reset: number = 0
  @StorageProp('nishiScheduleRevision') @Watch('refreshSchedule') scheduleRevision: number = 0
  @StorageProp('nishiAcademicRevision') @Watch('refreshAcademics') academicRevision: number = 0
  @StorageProp('nishiTeachingIdentity') @Watch('accountChanged') teachingIdentity: string = ''
  @StorageProp('nishiXuexitongIdentity') @Watch('accountChanged') noticeIdentity: string = ''
  @State private day: HomeDay = new HomeDay()
  @State private tick: number = Date.now()
  @State private unread: number = 0
  @State private exams: number = 0
  @State private gpa: string = ''
  @State private credits: string = ''
  @State private contentWidth: number = 320
  private scheduleRequest: number = 0
  private academicsRequest: number = 0
  private timer: number = -1
  private visible: boolean = false
  private scroller: Scroller = new Scroller()

  aboutToAppear(): void {
    this.visible = true
    this.activeChanged()
  }

  aboutToDisappear(): void {
    this.visible = false
    this.activeChanged()
  }

  private scrollToStart(): void {
    this.scroller.scrollEdge(Edge.Top)
  }

  private activeChanged(): void {
    this.scheduleRequest++
    this.academicsRequest++
    if (this.timer >= 0) {
      clearInterval(this.timer)
      this.timer = -1
    }
    if (!this.visible || !this.active) return
    this.refreshSchedule()
    this.refreshAcademics()
    this.timer = setInterval(() => this.refreshSchedule(), 30000)
  }

  private async refreshSchedule(): Promise<void> {
    if (!this.visible || !this.active) return
    const request = ++this.scheduleRequest
    const now = Date.now()
    this.tick = now
    try {
      const context: common.Context | undefined = this.getUIContext().getHostContext()
      if (!context) return
      const schedule = await readSchedule(context)
      if (request !== this.scheduleRequest) return
      this.day = homeDay(schedule, now)
    } catch {
      // A storage fault cannot be presented as a freed-up schedule.
      if (request === this.scheduleRequest) {
        const unavailable = new HomeDay()
        unavailable.title = '无法读取课表'
        this.day = unavailable
      }
    }
  }

  private accountChanged(): void {
    // Never display the previously signed-in account while the scoped cache reloads.
    this.exams = 0
    this.unread = 0
    this.gpa = ''
    this.credits = ''
    this.refreshAcademics()
  }

  private async refreshAcademics(): Promise<void> {
    if (!this.visible || !this.active) return
    const request = ++this.academicsRequest
    try {
      const context: common.Context | undefined = this.getUIContext().getHostContext()
      if (!context) return
      const book: AcademicBook = await readAcademics(context, this.teachingIdentity)
      const inbox: AcademicBook = await readAcademics(context, this.noticeIdentity)
      if (request !== this.academicsRequest) return
      const term: AcademicTerm = schoolTerm()
      const grades: AcademicData | undefined = findSet(book, 'grades', term)
      const examData: AcademicData | undefined = findSet(book, 'exams', term)
      const notices: AcademicData | undefined = findSet(inbox, 'notices', term)
      this.exams = examData ? examData.rows.length : 0
      this.unread = notices ? notices.rows.filter((row: AcademicRecord) => row.unread && !row.archived).length : 0
      if (!grades) {
        this.gpa = ''
        this.credits = ''
        return
      }
      const totals: AcademicTotals = academicTotals(grades.rows)
      this.gpa = totals.gpa === '—' ? '' : totals.gpa
      this.credits = totals.credits.toFixed(1)
    } catch {
      if (request === this.academicsRequest) {
        this.exams = 0
        this.unread = 0
        this.gpa = ''
        this.credits = ''
      }
    }
  }

  private shortcutSubtitle(id: string): string {
    if (id === 'grades') return this.gpa.length === 0 ? '查看绩点与学分' : '绩点 · ' + this.credits + ' 学分'
    if (id === 'exams') return this.exams > 0 ? this.exams.toString() + ' 场安排' : '查看考试安排'
    if (id === 'water') return '登录后查看饮水机'
    if (id === 'wash') return '登录后查看洗衣机'
    if (id === 'electricity') return '查看宿舍电量'
    return this.unread > 0 ? this.unread.toString() + ' 条未读通知' : '作业与通知'
  }

  @Builder
  private calendarCard() {
    Stack({ alignContent: Alignment.TopEnd }) {
      Image($r('app.media.nishi_shell_ripple'))
        .width(80).height(90).accessibilityLevel('no')
      Column({ space: 12 }) {
        Column({ space: 8 }) {
          Row({ space: 12 }) {
            Stack() {
              Image($r('app.media.nishi_shell_calendar_hero'))
                .width(23).height(23).accessibilityLevel('no')
            }
            .width(42).height(42).borderRadius(14)
            .backgroundColor($r('app.color.nishi_shell_hero_tile'))
            Text(this.day.title)
              .fontSize(22).lineHeight('29fp').fontWeight(FontWeight.Bold)
              .fontColor($r('app.color.nishi_shell_hero_ink')).layoutWeight(1)
            Image($r('app.media.nishi_shell_arrow_hero'))
              .width(24).height(24).accessibilityLevel('no')
          }
          .width('100%')
          if (this.day.current !== undefined) {
            Column({ space: 3 }) {
              Text('正在上课 · ' + this.day.current.name)
                .fontSize(16).fontWeight(600).fontColor($r('app.color.nishi_shell_hero_ink'))
              Text(this.day.current.detail)
                .fontSize(13).fontColor($r('app.color.nishi_shell_hero_muted'))
            }
            .width('100%').alignItems(HorizontalAlign.Start)
          }
        }
        .width('100%').constraintSize({ minHeight: 48 }).justifyContent(FlexAlign.Center)
        .alignItems(HorizontalAlign.Start).focusable(true)
        .accessibilityGroup(true)
        .accessibilityText('查看今天的日程，' + this.day.title +
          (this.day.current ? '，正在上课 · ' + this.day.current.name + '，' + this.day.current.detail : ''))
        .onClick(() => this.open('agenda', this.day.date))

        if (this.day.next !== undefined) {
          Divider().color($r('app.color.nishi_shell_hero_rule'))
          Column({ space: 3 }) {
            Text('下节课 · ' + this.day.next.name)
              .fontSize(15).fontWeight(600).fontColor($r('app.color.nishi_shell_hero_ink'))
            Text(this.day.next.detail).fontSize(13).fontColor($r('app.color.nishi_shell_hero_muted'))
          }
          .width('100%').constraintSize({ minHeight: 48 })
          .alignItems(HorizontalAlign.Start).justifyContent(FlexAlign.Center)
          .focusable(true).accessibilityGroup(true)
          .accessibilityText('查看下节课的日程，' + this.day.next.name + '，' + this.day.next.detail)
          .onClick(() => {
            if (this.day.next !== undefined) this.open('agenda', this.day.next.date)
          })
        }
      }
      .width('100%').padding(16).alignItems(HorizontalAlign.Start)
    }
    .width('100%').borderRadius(25).clip(true)
    .linearGradient({ direction: GradientDirection.Right, colors: [
      [$r('app.color.nishi_shell_hero_from'), 0], [$r('app.color.nishi_shell_hero_to'), 1]
    ] })
  }

  @Builder
  private shortcut(id: string, title: string, icon: Resource) {
    Column({ space: 7 }) {
      Row({ space: 8 }) {
        Stack() {
          Image(icon).width(18).height(18).accessibilityLevel('no')
        }
        .width(32).height(32).borderRadius(10)
        .backgroundColor($r('app.color.nishi_shell_selected'))
        Text(title).fontSize(15).fontWeight(600).fontColor($r('app.color.nishi_shell_ink')).layoutWeight(1)
        Image($r('app.media.nishi_shell_arrow')).width(16).height(16).accessibilityLevel('no')
      }
      .width('100%')
      Column({ space: 2 }) {
        if (id === 'grades' && this.gpa.length > 0) {
          Text(this.gpa).fontSize(20).fontWeight(600).fontColor($r('app.color.nishi_shell_ink'))
        }
        Text(this.shortcutSubtitle(id)).fontSize(13).fontColor($r('app.color.nishi_shell_muted'))
          .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .width('100%').alignItems(HorizontalAlign.Start)
    }
    .width('100%').constraintSize({ minHeight: 108 }).padding(12)
    .alignItems(HorizontalAlign.Start).borderRadius(18)
    .border({ width: 1, color: $r('app.color.nishi_shell_edge') })
    .backgroundColor($r('app.color.nishi_shell_card'))
    .focusable(true).accessibilityGroup(true)
    .accessibilityText(title + '，' + (id === 'grades' && this.gpa.length > 0 ? this.gpa + '，' : '') +
      this.shortcutSubtitle(id))
    .onClick(() => this.open(id, ''))
  }

  @Builder
  private shortcuts() {
    Column({ space: 10 }) {
      Text('快捷入口').fontSize(18).fontWeight(600).fontColor($r('app.color.nishi_shell_ink'))
      GridRow({ columns: homeShortcutColumns(this.contentWidth, this.deviceFontScale), gutter: { x: 10, y: 10 } }) {
        GridCol() { this.shortcut('grades', '成绩', $r('app.media.nishi_shell_grade')) }
        GridCol() { this.shortcut('exams', '考试', $r('app.media.nishi_shell_exam')) }
        GridCol() { this.shortcut('water', '喝水', $r('app.media.nishi_shell_water')) }
        GridCol() { this.shortcut('wash', '洗衣', $r('app.media.nishi_shell_wash')) }
        GridCol() { this.shortcut('electricity', '电费', $r('app.media.nishi_shell_energy')) }
        GridCol() { this.shortcut('notices', '学习通', $r('app.media.nishi_shell_notice')) }
      }.width('100%').alignItems(ItemAlign.Stretch)
    }
    .width('100%').alignItems(HorizontalAlign.Start)
    .onAreaChange((_previous: Area, next: Area) => {
      const width: number = Number(next.width)
      if (width > 0 && width !== this.contentWidth) this.contentWidth = width
    })
  }

  @Builder
  private pocketRow() {
    Row({ space: 12 }) {
      Stack() {
        Image($r('app.media.nishi_shell_pocket')).width(22).height(22).accessibilityLevel('no')
      }
      .width(40).height(40).borderRadius(12).backgroundColor($r('app.color.nishi_shell_pocket_tile'))
      Column({ space: 2 }) {
        Text('PU 口袋').fontSize(16).fontWeight(600).fontColor($r('app.color.nishi_shell_ink'))
        Text(this.pocketSubtitle).fontSize(13).fontColor($r('app.color.nishi_shell_muted'))
          .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .layoutWeight(1).alignItems(HorizontalAlign.Start)
      Image($r('app.media.nishi_shell_arrow')).width(24).height(24).accessibilityLevel('no')
    }
    .width('100%').constraintSize({ minHeight: 72 })
    .padding({ left: 14, right: 14, top: 14, bottom: 14 })
    .borderRadius(18).border({ width: 1, color: $r('app.color.nishi_shell_edge') })
    .backgroundColor($r('app.color.nishi_shell_card'))
    .focusable(this.pocketEnabled).accessibilityGroup(true)
    .accessibilityText('PU 口袋，' + (this.pocketEnabled ? this.pocketSubtitle : '此版本尚不可用'))
    .enabled(this.pocketEnabled)
    .onClick(() => { if (this.pocketEnabled) this.open('pocket', '') })
  }

  build() {
    Scroll(this.scroller) {
      Column({ space: 20 }) {
        Column({ space: 5 }) {
          Text(greeting(this.tick)).fontSize(30).lineHeight('37fp').fontWeight(FontWeight.Bold)
            .fontColor($r('app.color.nishi_shell_ink'))
          Text(homeDate(this.day.date, this.day.week)).fontSize(14).fontColor($r('app.color.nishi_shell_muted'))
        }
        .width('100%').alignItems(HorizontalAlign.Start)
        this.calendarCard()
        this.shortcuts()
        this.pocketRow()
      }
      .width('100%').constraintSize({ maxWidth: 600 }).alignItems(HorizontalAlign.Start)
      .padding({ left: 20, right: 20, top: 20, bottom: 96 })
    }
    .width('100%').height('100%').align(Alignment.Top).scrollBar(BarState.Off)
    .linearGradient({ direction: GradientDirection.Bottom, colors: [
      [$r('app.color.nishi_shell_campus_top'), 0], [$r('app.color.nishi_shell_campus_tail'), 0.42],
      [$r('app.color.nishi_shell_campus_tail'), 1]
    ] })
  }
}
