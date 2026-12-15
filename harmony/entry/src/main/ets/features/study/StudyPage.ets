import { common } from '@kit.AbilityKit'
import { AcademicPanel } from './AcademicPanel'
import { AcademicData, AcademicTerm, schoolTerm } from './AcademicData'
import { AcademicBook, findSet } from './AcademicBook'
import { readAcademics } from './AcademicStore'
import { learningDestination, recentTerms } from './ParityRoutes'
import { IOSSettingRow } from '../../ui/ios/IOSVisuals'
import { academicTotals } from './AcademicParser'
import { IOSGradeBar, IOSGradePoint, iosGradeBars } from '../../ui/ios/IOSGradeTrend'
import { IOSLearningHeader } from '../../ui/ios/IOSLearningHeader'

/** Native SwiftUI-era Learning navigation, retaining AcademicPanel's exact data/export ownership. */
@Component
export struct StudyPage {
  @Prop @Watch('routeChanged') destination: string = ''
  @Prop unread: number = 0
  @StorageProp('nishiTeachingIdentity') @Watch('ownerChanged') owner: string = ''
  @StorageProp('nishiAcademicRevision') @Watch('readCachedGrades') revision: number = 0
  @StorageProp('nishiStudyBack') @Watch('backRoute') backSignal: number = 0
  onTeachingLogin: () => void = () => {}
  onNotices: (() => void) | undefined = undefined
  loadAcademic: ((scope: string, term: AcademicTerm) => Promise<AcademicData>) | undefined = undefined
  @State private alternatePage: string = ''
  @State private primary: string = 'grades'
  @State private selectedTerm: AcademicTerm = schoolTerm()
  @State private terms: AcademicTerm[] = recentTerms(schoolTerm(), schoolTerm(), [])
  @State private grades: AcademicData = new AcademicData()
  @State private gradeHistory: IOSGradeBar[] = []
  @State private syncing: boolean = false
  @State private webOpen: boolean = false
  @State private syncRequest: number = 0
  @State private exportRequest: number = 0
  @State private closeWeb: number = 0
  private active: boolean = false
  private generation: number = 0

  aboutToAppear(): void {
    this.active = true
    this.routeChanged()
    this.readCachedGrades()
  }

  aboutToDisappear(): void {
    this.active = false
    this.generation++
    AppStorage.setOrCreate<boolean>('nishiStudyNested', false)
  }

  private routeChanged(): void {
    const route: string = learningDestination(this.destination)
    if (['grades', 'exams', 'news', 'selected'].includes(route)) {
      this.alternatePage = ''
      this.primary = route
    } else this.alternatePage = route
    this.publishNested()
  }

  private publishNested(): void {
    if (this.active) AppStorage.setOrCreate<boolean>('nishiStudyNested', this.alternatePage !== '' || this.webOpen)
  }

  private backRoute(): void {
    if (this.webOpen) this.closeWeb++
    else {
      this.alternatePage = ''
      this.publishNested()
    }
  }

  private ownerChanged(): void {
    this.grades = new AcademicData()
    this.gradeHistory = []
    this.readCachedGrades()
  }

  private chooseTerm(value: AcademicTerm): void {
    if (this.selectedTerm.year === value.year && this.selectedTerm.semester === value.semester) return
    this.selectedTerm = value
    this.grades = new AcademicData()
    this.readCachedGrades()
  }

  private async readCachedGrades(): Promise<void> {
    if (!this.active) return
    const request: number = ++this.generation
    const owner: string = this.owner
    const term: AcademicTerm = this.selectedTerm
    const context: common.Context | undefined = this.getUIContext().getHostContext()
    if (context === undefined || owner === '') {
      this.grades = new AcademicData()
      this.gradeHistory = []
      this.terms = recentTerms(schoolTerm(), term, [])
      return
    }
    try {
      const data: AcademicBook = await readAcademics(context, owner)
      if (!this.active || request !== this.generation || owner !== this.owner) return
      this.terms = recentTerms(schoolTerm(), term, data.sets.filter((entry: AcademicData): boolean => entry.kind === 'grades')
        .map((entry: AcademicData): AcademicTerm => new AcademicTerm(entry.year, entry.semester)))
      this.grades = findSet(data, 'grades', term) ?? new AcademicData()
      this.gradeHistory = iosGradeBars(data.sets.filter((entry: AcademicData): boolean => entry.kind === 'grades' && entry.rows.length > 0)
        .map((entry: AcademicData): IOSGradePoint => new IOSGradePoint(entry.year, entry.semester, Number(academicTotals(entry.rows).gpa))))
    } catch {
      if (this.active && request === this.generation && owner === this.owner) {
        this.grades = new AcademicData()
        this.gradeHistory = []
        this.terms = recentTerms(schoolTerm(), term, [])
      }
    }
  }

  private switchSection(value: string): void {
    if (!['grades', 'exams', 'news', 'selected'].includes(value)) return
    this.primary = value
  }

  private showAlternate(value: string): void {
    this.alternatePage = value
    this.publishNested()
  }

  @Builder
  private hubHeader() {
    IOSLearningHeader({ term: this.selectedTerm, terms: this.terms, data: this.grades, history: this.gradeHistory,
      selection: this.primary, unread: this.unread, noticesActive: this.onNotices !== undefined,
      syncing: this.syncing, hasGrades: this.grades.rows.length > 0,
      onLogin: this.onTeachingLogin, onOverview: () => this.showAlternate('overview'), onTerm: (term: AcademicTerm) => this.chooseTerm(term),
      onSection: (value: string) => this.switchSection(value),
      onNotices: () => { if (this.onNotices !== undefined) this.onNotices() },
      onSync: () => { this.syncRequest++ },
      onExport: () => { if (this.primary === 'grades') this.exportRequest++; else this.showAlternate('export') } })
  }

  @Builder
  private retainedTools() {
    if (this.primary === 'grades') {
      Column() {
        IOSSettingRow({ title: '学业生涯', icon: $r('app.media.nishi_ios_learning'), action: () => this.showAlternate('overview') })
        Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 52 })
        IOSSettingRow({ title: '导出 PDF', icon: $r('app.media.nishi_ios_file'), action: () => this.showAlternate('export') })
      }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    } else if (this.primary === 'selected') {
      IOSSettingRow({ title: '板块课', icon: $r('app.media.nishi_ios_calendar'), action: () => this.showAlternate('blocks') })
        .borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    }
  }

  build() {
    Column() {
      if (this.alternatePage !== '') {
        AcademicPanel({ destination: this.alternatePage, onClose: () => this.showAlternate(''),
          onTeachingLogin: this.onTeachingLogin, loadAcademic: this.loadAcademic })
      } else {
        AcademicPanel({ destination: this.primary, iosEmbedded: true,
          iosTerm: this.selectedTerm.year + ':' + this.selectedTerm.semester,
          iosRefresh: this.syncRequest, iosExport: this.exportRequest, iosBack: this.closeWeb,
          iosHeader: (): void => { this.hubHeader() },
          iosFooter: (): void => { this.retainedTools() },
          onTeachingLogin: this.onTeachingLogin, loadAcademic: this.loadAcademic,
          onHubBusy: (busy: boolean) => { this.syncing = busy },
          onHubPortal: (open: boolean) => { this.webOpen = open; this.publishNested() },
          onClose: () => this.showAlternate('') })
      }
    }.width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
  }
}
