import { AcademicData, AcademicTerm, schoolTerm } from '../../features/study/AcademicData'
import { AcademicTotals, academicTotals } from '../../features/study/AcademicParser'
import { IOSIconBadge, IOSLargeTitle, IOSSectionHeader, IOSStatusPill } from './IOSVisuals'
import { IOSGradeBar } from './IOSGradeTrend'

const SECTIONS: string[] = ['成绩', '考试', '公告', '已选']
const DESTINATIONS: string[] = ['grades', 'exams', 'news', 'selected']

/** Grouped read-only presentation for SwiftUI LearningEntryView. Callbacks belong to StudyPage. */
@Component
export struct IOSLearningHeader {
  @Prop term: AcademicTerm = schoolTerm()
  @Prop terms: AcademicTerm[] = []
  @Prop @Watch('updateTotals') data: AcademicData = new AcademicData()
  @Prop history: IOSGradeBar[] = []
  @State private totals: AcademicTotals = new AcademicTotals()
  @Prop selection: string = 'grades'
  @Prop unread: number = 0
  @Prop noticesActive: boolean = false
  @Prop syncing: boolean = false
  @Prop hasGrades: boolean = false
  @StorageProp('nishiFontScale') textScale: number = 1
  @State private visibleWidth: number = 400
  onSection: (name: string) => void = () => {}
  onTerm: (term: AcademicTerm) => void = () => {}
  onNotices: () => void = () => {}
  onLogin: () => void = () => {}
  onSync: () => void = () => {}
  onExport: () => void = () => {}
  onOverview: () => void = () => {}

  aboutToAppear(): void { this.updateTotals() }

  private updateTotals(): void { this.totals = academicTotals(this.data.rows) }

  private termLabel(term: AcademicTerm): string {
    return term.year + '-' + (term.year + 1) + ' · 第' + term.semester + '学期'
  }

  private termChoices(): SelectOption[] {
    return this.terms.map((term: AcademicTerm): SelectOption => ({ value: this.termLabel(term) }))
  }

  private termIndex(): number {
    return this.terms.findIndex((term: AcademicTerm): boolean =>
      term.year === this.term.year && term.semester === this.term.semester)
  }

  private stack(): boolean {
    return this.visibleWidth <= 270 || this.textScale >= 1.4
  }

  private gradeValue(metric: number): string {
    const stats: AcademicTotals = this.totals
    if (metric === 0) return stats.gpa === '—' ? '--' : stats.gpa
    if (metric === 1) return stats.average === '—' ? '--' : Number(stats.average).toFixed(1)
    if (metric === 2) return stats.credits.toFixed(1)
    return stats.passed.toString()
  }

  @Builder
  private actionIcon(icon: Resource, label: string, available: boolean, back: ResourceColor, action: () => void) {
    Button({ type: ButtonType.Circle }) {
      // Do not fillColor a stroke-only glyph: it floods the closed arc (refresh became a black disc).
      Image(icon).width(23).height(23).opacity(available ? 1 : 0.45).accessibilityLevel('no')
    }
    .width(44).height(44).backgroundColor(back).enabled(available).padding(0)
    .accessibilityText(label).onClick(() => action())
  }

  @Builder
  private learningToolbar() {
    Row({ space: 7 }) {
      this.actionIcon($r('app.media.nishi_ios_person'), '教务登录', true, $r('app.color.nishi_ios_card'), this.onLogin)
      Blank().layoutWeight(1)
      Row({ space: 0 }) {
        this.actionIcon($r('app.media.nishi_ios_export'), '导出成绩单', this.hasGrades && !this.syncing, Color.Transparent, this.onExport)
        if (this.syncing) {
          Stack() {
            LoadingProgress().width(21).height(21).color($r('app.color.nishi_ios_accent_ink'))
          }.width(44).height(44).accessibilityText('正在同步教务')
        } else {
          this.actionIcon($r('app.media.nishi_ios_refresh'), '同步教务', true, Color.Transparent, this.onSync)
        }
      }.height(44).padding({ left: 4, right: 4 }).borderRadius(22)
        .backgroundColor($r('app.color.nishi_ios_card'))
    }.width('100%')
  }

  @Builder
  private notices() {
    Row({ space: 12 }) {
      IOSIconBadge({ icon: $r('app.media.nishi_ios_notice'), tint: $r('app.color.nishi_ios_orange'),
        back: $r('app.color.nishi_ios_orange_soft') })
      Column({ space: 3 }) {
        Text('通知与待办').fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        Text('学习通作业、考试和课表异动').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      if (this.unread > 0) IOSStatusPill({ text: this.unread + ' 未读',
        tint: $r('app.color.nishi_ios_red'), back: $r('app.color.nishi_ios_red_soft') })
      if (this.noticesActive) Image($r('app.media.nishi_ios_arrow')).width(13).height(13).accessibilityLevel('no')
    }.width('100%').constraintSize({ minHeight: 66 }).padding(14).borderRadius(16)
      .backgroundColor($r('app.color.nishi_ios_card')).focusable(this.noticesActive).accessibilityGroup(true)
      .onClick(() => { if (this.noticesActive) this.onNotices() })
  }

  @Builder
  private schoolHeader() {
    Row({ space: 10 }) {
      IOSSectionHeader({ title: '教务学业' }).layoutWeight(1)
      Select(this.termChoices()).selected(this.termIndex()).value(this.termLabel(this.term)).font({ size: 13, weight: 500 })
        .fontColor($r('app.color.nishi_ios_ink')).backgroundColor($r('app.color.nishi_ios_card'))
        .borderRadius(20).constraintSize({ minHeight: 46 }).accessibilityText('切换学期，' + this.termLabel(this.term))
        .onSelect((index: number) => { if (index >= 0 && index < this.terms.length) this.onTerm(this.terms[index]) })
    }.width('100%')
  }

  @Builder
  private stat(metric: number, title: string, subtitle: string, icon: Resource, tint: ResourceColor, back: ResourceColor) {
    Column({ space: 8 }) {
      Row({ space: 6 }) {
        IOSIconBadge({ icon: icon, tint: tint, back: back, badgeSize: 26 })
        Text(title).fontSize(12).fontWeight(500).fontColor($r('app.color.nishi_ios_secondary')).layoutWeight(1)
      }.width('100%')
      Text(this.gradeValue(metric)).fontSize(20).fontWeight(700).fontColor($r('app.color.nishi_ios_ink'))
      Text(subtitle).fontSize(11).fontColor($r('app.color.nishi_ios_secondary'))
    }
    .constraintSize({ minHeight: 120 }).width(this.stack() ? '100%' : 'auto')
    .layoutWeight(this.stack() ? 0 : 1).padding(12).borderRadius(15)
    .backgroundColor($r('app.color.nishi_ios_card')).alignItems(HorizontalAlign.Start).accessibilityGroup(true)
  }

  @Builder
  private statsFirst() {
    this.stat(0, '平均绩点', '学分加权', $r('app.media.nishi_ios_learning'),
      $r('app.color.nishi_ios_indigo'), $r('app.color.nishi_ios_indigo_soft'))
    this.stat(1, '加权均分', '百分制', $r('app.media.nishi_ios_file'),
      $r('app.color.nishi_ios_accent_ink'), $r('app.color.nishi_ios_accent_soft'))
  }

  @Builder
  private statsSecond() {
    this.stat(2, '总学分', this.data.rows.length + ' 门课程', $r('app.media.nishi_ios_change'),
      $r('app.color.nishi_ios_teal'), $r('app.color.nishi_ios_teal_soft'))
    this.stat(3, '通过门数', '共 ' + this.data.rows.length + ' 门', $r('app.media.nishi_ios_tasks'),
      $r('app.color.nishi_ios_green'), $r('app.color.nishi_ios_green_soft'))
  }

  @Builder
  private segments() {
    Stack({ alignContent: Alignment.Center }) {
      Row().width('100%').height(this.stack() ? 42 : 32).borderRadius(10)
        .backgroundColor($r('app.color.nishi_ios_surface')).accessibilityLevel('no')
      Row({ space: 2 }) {
        ForEach(SECTIONS, (title: string, index: number) => {
          Button({ type: ButtonType.Normal }) {
            Text(title).fontSize(13).fontWeight(this.selection === DESTINATIONS[index] ? 600 : 400)
              .fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center)
              .width('100%').constraintSize({ minHeight: this.stack() ? 38 : 28 }).borderRadius(8)
              .backgroundColor(this.selection === DESTINATIONS[index] ? $r('app.color.nishi_ios_card') : Color.Transparent)
          }.layoutWeight(1).constraintSize({ minHeight: 44 }).padding(0).backgroundColor(Color.Transparent)
            .accessibilityText(title + (this.selection === DESTINATIONS[index] ? '，已选中' : ''))
            .onClick(() => this.onSection(DESTINATIONS[index]))
        }, (label: string): string => label)
      }.width('100%').padding({ left: 2, right: 2 })
    }.width('100%')
  }

  @Builder
  private overview() {
    Column({ space: 5 }) {
      Row({ space: 8 }) {
        Text('学业概览').fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
        Image($r('app.media.nishi_ios_arrow')).width(13).height(13).accessibilityLevel('no')
      }.width('100%')
      Text('本学期 ' + this.data.rows.length + ' 门 · ' + this.totals.credits.toFixed(1) + ' 学分')
        .fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
      Text('已通过 ' + this.totals.passed + ' 门').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
    }.alignItems(HorizontalAlign.Start).width('100%').padding(14).borderRadius(16)
      .backgroundColor($r('app.color.nishi_ios_card')).focusable(true).accessibilityGroup(true)
      .onClick(() => this.onOverview())
  }

  @Builder
  private gradeBar(bar: IOSGradeBar, overflow: boolean) {
    Column({ space: 6 }) {
      Text(bar.value).fontSize(11).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
      Blank().width('100%').height(bar.height).borderRadius(6).backgroundColor($r('app.color.nishi_ios_indigo'))
      Text(bar.label).fontSize(11).fontColor($r('app.color.nishi_ios_secondary'))
    }.width(overflow ? 62 : 'auto').layoutWeight(overflow ? 0 : 1).accessibilityGroup(true)
      .accessibilityText(bar.label + ' 学期，平均绩点 ' + bar.value)
  }

  @Builder
  private trend() {
    Column({ space: 12 }) {
      Text('历年绩点趋势').fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
      if (this.history.length > 5 || this.stack()) {
        Scroll() {
          Row({ space: 10 }) {
            ForEach(this.history, (bar: IOSGradeBar) => { this.gradeBar(bar, true) }, (bar: IOSGradeBar): string => bar.id)
          }.alignItems(VerticalAlign.Bottom).constraintSize({ minHeight: 128 })
        }.width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Auto)
      } else {
        Row({ space: 10 }) {
          ForEach(this.history, (bar: IOSGradeBar) => { this.gradeBar(bar, false) }, (bar: IOSGradeBar): string => bar.id)
        }.width('100%').alignItems(VerticalAlign.Bottom).constraintSize({ minHeight: 128 })
      }
    }.alignItems(HorizontalAlign.Start).width('100%').padding(14).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
  }

  build() {
    Column({ space: 15 }) {
      this.learningToolbar()
      IOSLargeTitle({ title: '学习' })
      this.notices()
      this.schoolHeader()
      if (this.data.kind === 'grades' && this.data.rows.length > 0 &&
        this.data.year === this.term.year && this.data.semester === this.term.semester) {
        if (this.stack()) {
          Column({ space: 10 }) { this.statsFirst(); this.statsSecond() }.width('100%')
        } else {
          Row({ space: 10 }) { this.statsFirst() }.width('100%')
          Row({ space: 10 }) { this.statsSecond() }.width('100%')
        }
      }
      this.segments()
      if (this.selection === 'grades' && this.hasGrades) {
        this.overview()
        if (this.history.length >= 2) this.trend()
      }
    }.width('100%').onAreaChange((_earlier: Area, area: Area) => {
      const width = Number(area.width)
      if (width > 0 && width !== this.visibleWidth) this.visibleWidth = width
    })
  }
}
