import { AcademicData, AcademicTerm, schoolTerm } from '../../features/study/AcademicData'
import { AcademicTotals, academicTotals } from '../../features/study/AcademicParser'
import { IOSIconBadge, IOSSectionHeader, IOSStatusPill } from './IOSVisuals'

const SECTIONS: string[] = ['成绩', '考试', '公告', '已选']
const DESTINATIONS: string[] = ['grades', 'exams', 'news', 'selected']

/** Grouped read-only presentation for SwiftUI LearningEntryView. Callbacks belong to StudyPage. */
@Component
export struct IOSLearningHeader {
  @Prop term: AcademicTerm = schoolTerm()
  @Prop terms: AcademicTerm[] = []
  @Prop data: AcademicData = new AcademicData()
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
    const stats: AcademicTotals = academicTotals(this.data.rows)
    if (metric === 0) return stats.gpa === '—' ? '--' : stats.gpa
    if (metric === 1) return stats.average === '—' ? '--' : Number(stats.average).toFixed(1)
    if (metric === 2) return stats.credits.toFixed(1)
    return stats.passed.toString()
  }

  @Builder
  private actionIcon(icon: Resource, label: string, available: boolean, action: () => void) {
    Button({ type: ButtonType.Circle }) {
      Image(icon).width(20).height(20).fillColor(available ?
        $r('app.color.nishi_ios_accent_ink') : $r('app.color.nishi_ios_tertiary')).accessibilityLevel('no')
    }
    .width(46).height(46).backgroundColor($r('app.color.nishi_ios_card')).enabled(available)
    .accessibilityText(label).onClick(action)
  }

  @Builder
  private learningToolbar() {
    Row({ space: 7 }) {
      this.actionIcon($r('app.media.nishi_ios_person'), '教务登录', true, this.onLogin)
      Text('学习').fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        .layoutWeight(1).textAlign(TextAlign.Center)
      this.actionIcon($r('app.media.nishi_ios_file'), '导出成绩单', this.hasGrades && !this.syncing, this.onExport)
      if (this.syncing) {
        Stack() {
          LoadingProgress().width(21).height(21).color($r('app.color.nishi_ios_accent_ink'))
        }.width(46).height(46).accessibilityText('正在同步教务')
      } else {
        this.actionIcon($r('app.media.nishi_ios_refresh'), '同步教务', true, this.onSync)
      }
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
    Column({ space: 5 }) {
      IOSIconBadge({ icon: icon, tint: tint, back: back, badgeSize: 26 })
      Text(title).fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
      Text(this.gradeValue(metric)).fontSize(23).fontWeight(700).fontColor($r('app.color.nishi_ios_ink'))
      Text(subtitle).fontSize(11).fontColor($r('app.color.nishi_ios_secondary'))
    }
    .constraintSize({ minHeight: 103 }).width(this.stack() ? '100%' : 'auto')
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
    Row({ space: 2 }) {
      ForEach(SECTIONS, (title: string, index: number) => {
        Button(title).type(ButtonType.Normal).fontSize(13).fontWeight(this.selection === DESTINATIONS[index] ? 600 : 400)
          .fontColor($r('app.color.nishi_ios_ink')).backgroundColor(this.selection === DESTINATIONS[index] ?
            $r('app.color.nishi_ios_card') : Color.Transparent).borderRadius(8).layoutWeight(1)
          .constraintSize({ minHeight: 45 }).padding({ left: 2, right: 2 })
          .accessibilityText(title + (this.selection === DESTINATIONS[index] ? '，已选中' : ''))
          .onClick(() => this.onSection(DESTINATIONS[index]))
      }, (label: string): string => label)
    }.width('100%').padding(3).borderRadius(10).backgroundColor($r('app.color.nishi_ios_surface'))
  }

  build() {
    Column({ space: 15 }) {
      this.learningToolbar()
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
    }.width('100%').onAreaChange((_earlier: Area, area: Area) => {
      const width = Number(area.width)
      if (width > 0 && width !== this.visibleWidth) this.visibleWidth = width
    })
  }
}
