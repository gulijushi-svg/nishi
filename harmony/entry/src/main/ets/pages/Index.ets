import { common } from '@kit.AbilityKit'
import { i18n } from '@kit.LocalizationKit'
import { noteIdFromRoute } from '../widget/LaunchModel'
import { StudyBook, StudyEntry } from '../features/study/StudyModel'
import { readStudyBook } from '../features/study/StudyStore'
import { refreshCards } from '../widget/WidgetStore'
import { ROOT_TABS, TabGuard, editorKey, tabAt } from '../ui/TabGuard'
import { Dashboard } from '../ui/Dashboard'
import { WelcomeScreen } from '../features/welcome/WelcomeScreen'
import { WelcomeState, changeSetupStep, completeSetup, resolveSetupEntry } from '../features/welcome/WelcomeState'
import { readSetup, saveSetup } from '../features/welcome/WelcomeStore'
import { ScheduleData, initialSchedule, setPreferences } from '../features/schedule/ScheduleModel'
import { commitSchedule, readSchedule } from '../features/schedule/ScheduleStore'
import { SchedulePreferences } from '../features/schedule/SchedulePreferences'
import { SchedulePage } from '../features/schedule/SchedulePage'
import { StudyPage } from '../features/study/StudyPage'
import { AcademicPanel } from '../features/study/AcademicPanel'
import { NoticeCenter } from '../features/study/NoticeCenter'
import { CourseChange } from '../features/study/LearningParser'
import { ServicesPage } from '../features/services/ServicesPage'
import { ProfilePage } from '../features/profile/ProfilePage'
import { TeachingLoginScreen } from '../features/profile/TeachingLoginScreen'

class ArrangeIntent {
  course: string
  date: string
  start: number
  end: number
  place: string

  constructor(change: CourseChange) {
    this.course = change.course
    this.date = change.date
    this.start = change.start
    this.end = change.end
    this.place = change.place
  }
}

/** MainScaffold.kt at 41eb0368: four lazy, retained tabs and one suspended navigation pill. */
@Entry
@Component
struct Index {
  @State private setup: WelcomeState = new WelcomeState()
  @State private setupReady: boolean = false
  @State private setupBusy: boolean = false
  @State private entryStage: string = 'checking'
  @StorageProp('nishiTeachingLoginPortal') teachingPortal: boolean = false
  @State private setupProblem: string = ''
  @State private preferenceEditor: string = ''
  @State private setupBook: ScheduleData = initialSchedule()
  @State private setupBookAvailable: boolean = false
  @State private tab: number = 0
  @State private inForeground: boolean = false
  @State private hasSchedule: boolean = false
  @State private hasStudy: boolean = false
  @State private hasProfile: boolean = false
  @State private home: string = ''
  @State private profileDestination: string = ''
  @State private scheduleVersion: number = 0
  @State private studyVersion: number = 0
  @State private profileVersion: number = 0
  @State private showNotices: boolean = false
  @State private dragged: number = -1
  @StorageProp('nishiTeachingConnected') @Watch('teachingChanged') teachingConnected: boolean = false
  @StorageProp('nishiScheduleRevision') @Watch('scheduleChanged') scheduleRevision: number = 0
  @StorageProp('nishiScheduleArranging') arranging: boolean = false
  @StorageProp('nishiLaunchRoute') @Watch('openLaunchRoute') launchRoute: string = ''
  @StorageProp('nishiContinueTab') @Watch('continueTabSwitch') continueRevision: number = 0
  private guard: TabGuard = new TabGuard()
  private entryTicket: number = 0
  private dockWidth: number = 0
  private dockLeft: number = 0
  private rtl: boolean = i18n.isRTL(i18n.System.getSystemLanguage())

  onPageShow(): void {
    this.inForeground = true
    if (!this.setupReady) this.loadSetup()
    else if (this.setup.completed) {
      if (this.entryStage === 'main') {
        this.openLaunchRoute()
        this.syncCards()
      }
    } else this.loadSetupBook()
  }

  onPageHide(): void {
    this.inForeground = false
    this.dragged = -1
  }

  private scheduleChanged(): void {
    if (!this.setupReady) return
    if (this.setup.completed) {
      if (this.entryStage === 'main') this.verifyEntry(false)
    } else this.loadSetupBook()
  }

  private syncCards(): void {
    const context: common.Context | undefined = this.getUIContext().getHostContext()
    if (context) refreshCards(context)
  }

  private currentKey(): string {
    return editorKey(this.tab, this.showNotices && this.tab === 0 ? 'notices' : this.home)
  }

  private isEditing(): boolean {
    const key = this.currentKey()
    return key.length > 0 && AppStorage.get<boolean>(key + 'Editing') === true
  }

  private requestClose(): void {
    const key = this.currentKey()
    if (key.length === 0) return
    AppStorage.setOrCreate<number>(key + 'Back', (AppStorage.get<number>(key + 'Back') ?? 0) + 1)
  }

  onBackPress(): boolean {
    if (!this.setupReady || this.setupBusy) return true
    if (!this.setup.completed) {
      if (this.preferenceEditor.length > 0) {
        const previous = AppStorage.get<number>('nishiSchedulePreferenceBack') ?? 0
        AppStorage.setOrCreate<number>('nishiSchedulePreferenceBack', previous + 1)
        return true
      }
      if (this.setup.step <= 0) return false
      this.changeWelcomeStep(this.setup.step - 1)
      return true
    }
    if (this.entryStage === 'login') {
      if (this.teachingPortal) {
        const previous = AppStorage.get<number>('nishiTeachingLoginBack') ?? 0
        AppStorage.setOrCreate<number>('nishiTeachingLoginBack', previous + 1)
        return true
      }
      return false
    }
    if (this.entryStage !== 'main') return true
    this.guard.clear()
    if (this.isEditing() ||
      (this.tab === 2 && AppStorage.get<boolean>('nishiStudyNested') === true) ||
      (this.tab === 3 && AppStorage.get<boolean>('nishiProfileNested') === true)) {
      this.requestClose()
      return true
    }
    if (this.showNotices && this.tab === 0) {
      this.showNotices = false
      return true
    }
    if (this.tab === 0 && this.home.length > 0) {
      this.home = ''
      return true
    }
    if (this.tab !== 0) {
      this.commitTab(0, false)
      return true
    }
    return false
  }

  private selectTab(next: number): void {
    if (!this.guard.maySwitch(this.tab, next, this.isEditing())) {
      this.requestClose()
      return
    }
    this.commitTab(next, true)
  }

  private commitTab(next: number, resetCurrent: boolean): void {
    this.guard.clear()
    this.dragged = -1
    if (resetCurrent && this.tab === next) {
      if (next === 0) {
        this.home = ''
        this.showNotices = false
        const revision = AppStorage.get<number>('nishiHomeReset') ?? 0
        AppStorage.setOrCreate<number>('nishiHomeReset', revision + 1)
      } else if (next === 1) {
        this.scheduleVersion++
      } else if (next === 2) {
        this.studyVersion++
      } else if (next === 3) {
        this.profileDestination = ''
        this.profileVersion++
      }
    }
    if (next === 1) this.hasSchedule = true
    if (next === 2) this.hasStudy = true
    if (next === 3) this.hasProfile = true
    this.tab = next
  }

  private continueTabSwitch(): void {
    const current = this.tab
    const target = this.guard.consume(current)
    if (target < 0) return
    setTimeout(() => {
      if (this.inForeground && this.tab === current && !this.isEditing()) this.commitTab(target, true)
    }, 0)
  }

  private openHome(section: string, date: string): void {
    if (!this.inForeground || this.tab !== 0 || this.isEditing()) return
    if (section === 'agenda') {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        AppStorage.setOrCreate<string>('nishiScheduleHomeDate', date)
        this.commitTab(1, false)
      }
      return
    }
    if (section === 'notices') {
      this.showNotices = true
    } else if (['grades', 'exams', 'water', 'wash', 'electricity'].includes(section)) {
      this.home = section
    }
  }

  private openProfile(section: string): void {
    if (this.isEditing()) return
    this.showNotices = false
    this.profileDestination = section
    this.profileVersion++
    this.commitTab(3, false)
  }

  private applyNoticeChange(change: CourseChange): void {
    if (this.isEditing() || change.course.length === 0 || change.date.length === 0 ||
      change.start < 1 || change.end < change.start) return
    // Pass only a proposed slot, never original message text or an automatic save.
    AppStorage.setOrCreate<string>('nishiScheduleNoticeChange', JSON.stringify(new ArrangeIntent(change)))
    this.showNotices = false
    this.commitTab(1, false)
  }

  private openLaunchRoute(): void {
    if (!this.inForeground || !this.setupReady || !this.setup.completed ||
      this.entryStage !== 'main' || this.launchRoute.length === 0) return
    setTimeout(() => {
      if (!this.inForeground || !this.setupReady || !this.setup.completed ||
      this.entryStage !== 'main' || this.launchRoute.length === 0) return
      const route: string = this.launchRoute
      AppStorage.setOrCreate<string>('nishiLaunchRoute', '')
      if (this.isEditing()) return
      if (route === 'schedule') {
        const now = AppStorage.get<number>('nishiScheduleToday') ?? 0
        AppStorage.setOrCreate<number>('nishiScheduleToday', now + 1)
        this.commitTab(1, false)
      } else if (route === 'laundry') {
        this.home = 'wash'
        this.commitTab(0, false)
      } else if (route.startsWith('courseNote:')) {
        this.openCourseNote(noteIdFromRoute(route))
      } else if (route === 'notices') {
        this.home = ''
        this.commitTab(0, false)
        this.showNotices = true
      }
    }, 0)
  }

  private async openCourseNote(id: number): Promise<void> {
    if (id <= 0) return
    const tab = this.tab
    const section = this.home
    let course: string = ''
    try {
      const context: common.Context | undefined = this.getUIContext().getHostContext()
      if (context) {
        const book: StudyBook = await readStudyBook(context)
        const entry: StudyEntry | undefined = book.entries.find((row: StudyEntry) => row.id === id && row.kind !== 'grade')
        if (entry) course = entry.course.trim()
      }
    } catch {
      // A deleted/invalid note falls back to the schedule, not a new task page.
    }
    if (!this.inForeground || !this.setup.completed || this.tab !== tab || this.home !== section || this.isEditing()) return
    if (course.length > 0) AppStorage.setOrCreate<string>('nishiScheduleNoteCourse', course)
    this.commitTab(1, false)
  }

  private hiddenDock(): boolean {
    return (this.tab === 1 && this.arranging) ||
      (this.tab === 0 && this.home === 'grades')
  }

  private dockHighlight(): number {
    return this.dragged >= 0 ? this.dragged : this.tab
  }

  private updateDrag(event: GestureEvent): void {
    if (event.fingerList.length === 0) return
    this.dragged = tabAt(event.fingerList[0].globalX - this.dockLeft - 4, this.dockWidth - 8, this.rtl)
  }

  private serviceTitle(): string {
    return this.home === 'water' ? '喝水' : (this.home === 'wash' ? '洗衣' : '电费')
  }

  @Builder
  private dockTab(index: number, normal: Resource, selected: Resource) {
    Column({ space: 3 }) {
      Image(this.dockHighlight() === index ? selected : normal)
        .width(22).height(22).accessibilityLevel('no')
      Text(ROOT_TABS[index])
        .fontSize(12).fontWeight(FontWeight.Medium)
        .fontColor(this.dockHighlight() === index ? $r('app.color.nishi_shell_selected_ink') : $r('app.color.nishi_shell_muted'))
        .maxLines(1)
    }
    .layoutWeight(1).constraintSize({ minHeight: 56 }).justifyContent(FlexAlign.Center)
    .padding({ top: 7, bottom: 7 }).borderRadius(100)
    .backgroundColor(this.dockHighlight() === index ? $r('app.color.nishi_shell_selected') : Color.Transparent)
    .focusable(true).accessibilityGroup(true)
    .accessibilityText(ROOT_TABS[index] + (this.tab === index ? '，已选中' : ''))
    .onClick(() => this.selectTab(index))
  }

  @Builder
  private dock() {
    Column() {
      Row() {
        this.dockTab(0, $r('app.media.nishi_shell_home'), $r('app.media.nishi_shell_home_selected'))
        this.dockTab(1, $r('app.media.nishi_shell_calendar'), $r('app.media.nishi_shell_calendar_selected'))
        this.dockTab(2, $r('app.media.nishi_shell_study'), $r('app.media.nishi_shell_study_selected'))
        this.dockTab(3, $r('app.media.nishi_shell_profile'), $r('app.media.nishi_shell_profile_selected'))
      }
      .direction(this.rtl ? Direction.Rtl : Direction.Ltr)
      .width('100%').padding(4).borderRadius(100)
      .backgroundColor($r('app.color.nishi_shell_card'))
      .border({ width: 1, color: $r('app.color.nishi_shell_edge') })
      .onAreaChange((_old: Area, value: Area) => {
        this.dockWidth = Number(value.width)
        this.dockLeft = Number(value.globalPosition.x)
      })
      .gesture(PanGesture({ direction: PanDirection.Horizontal, distance: 5, fingers: 1 })
        .onActionStart((event: GestureEvent) => this.updateDrag(event))
        .onActionUpdate((event: GestureEvent) => this.updateDrag(event))
        .onActionEnd(() => {
          const next = this.dragged
          this.dragged = -1
          if (next >= 0) this.selectTab(next)
        })
        .onActionCancel(() => { this.dragged = -1 }))
    }
    .width('100%').padding({ left: 20, right: 20, bottom: 10 })
  }

  private async openOfficialLearning(): Promise<void> {
    try {
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext | undefined
      if (!context) throw new Error('NO_CONTEXT')
      // Unchanged Android XuexitongLauncher fallback. A registered app link may
      // open the official app; no cookies, credentials or notice details are sent.
      await context.openLink('https://notice.chaoxing.com/pc/notice/myNotice', { appLinkingOnly: false })
    } catch {
      this.getUIContext().getPromptAction().showToast({ message: '未能打开学习通' })
    }
  }

  @Builder
  private noticeSheet() {
    NoticeCenter({
      onClose: () => { this.showNotices = false },
      onConnect: () => this.openProfile('xuexitong'),
      onOpenLearning: () => { this.openOfficialLearning() },
      onApplyChange: (change: CourseChange) => this.applyNoticeChange(change)
    })
  }

  @Builder
  private homeView() {
    Stack() {
      Dashboard({ active: this.tab === 0 && this.inForeground && this.home === '',
        open: (section: string, date: string) => this.openHome(section, date) })
        .visibility(this.home === '' ? Visibility.Visible : Visibility.None)
      if (this.home === 'water' || this.home === 'wash' || this.home === 'electricity') {
        Column() {
          Row() {
            Stack() {
              Image($r('app.media.nishi_shell_back')).width(24).height(24).accessibilityLevel('no')
            }
            .width(48).height(48).focusable(true).accessibilityText('返回首页')
            .onClick(() => this.onBackPress())
            Text(this.serviceTitle()).fontSize(25).fontWeight(FontWeight.Bold)
              .fontColor($r('app.color.nishi_shell_ink'))
          }
          .width('100%').padding({ left: 8, top: 6, right: 20 })
          Column() {
            ServicesPage({ destination: this.home, embedded: true })
          }.layoutWeight(1).width('100%')
        }
        .width('100%').height('100%').padding({ bottom: 80 })
        .linearGradient({ direction: GradientDirection.Bottom, colors: [
          [this.home === 'water' ? $r('app.color.nishi_shell_campus_top') : $r('app.color.nishi_shell_page'), 0],
          [this.home === 'water' ? $r('app.color.nishi_shell_campus_tail') : $r('app.color.nishi_shell_page'), 0.42],
          [this.home === 'water' ? $r('app.color.nishi_shell_campus_tail') : $r('app.color.nishi_shell_page'), 1]
        ] })
      } else if (this.home === 'grades' || this.home === 'exams') {
        Column() {
          AcademicPanel({ destination: this.home, onClose: () => { this.home = '' },
            onTeachingLogin: () => this.openProfile('teaching') })
        }
        .width('100%').height('100%').padding({ bottom: this.home === 'exams' ? 80 : 0 })
      }
    }
    .width('100%').height('100%')
    .visibility(this.tab === 0 ? Visibility.Visible : Visibility.None)
  }

  private async loadSetup(): Promise<void> {
    if (this.setupBusy) return
    this.setupBusy = true
    this.setupProblem = ''
    try {
      const context: common.Context | undefined = this.getUIContext().getHostContext()
      if (!context) throw new Error('NO_CONTEXT')
      this.setup = await readSetup(context)
      this.setupReady = true
      if (this.setup.completed) this.verifyEntry(true)
      else this.loadSetupBook()
    } catch {
      this.setupProblem = '无法读取初次设置，请重试'
    } finally {
      this.setupBusy = false
    }
  }

  private teachingChanged(): void {
    if (this.setupReady && this.setup.completed && this.entryStage === 'main') this.verifyEntry(false)
  }

  /** MainActivity.kt root gating: only an authenticated session or a real cache can enter. */
  private async verifyEntry(wait: boolean): Promise<void> {
    if (!this.setup.completed) return
    const ticket = ++this.entryTicket
    if (wait) this.entryStage = 'checking'
    this.setupProblem = ''
    try {
      const context: common.Context | undefined = this.getUIContext().getHostContext()
      if (!context) throw new Error('NO_CONTEXT')
      const saved: ScheduleData = await readSchedule(context)
      if (ticket !== this.entryTicket || !this.setup.completed) return
      this.setupBook = saved
      this.setupBookAvailable = true
      this.entryStage = resolveSetupEntry(this.setup, this.teachingConnected, saved.courses.length)
      if (this.entryStage === 'main') {
        this.syncCards()
        this.openLaunchRoute()
      }
    } catch {
      if (ticket !== this.entryTicket || !this.setup.completed) return
      this.entryStage = this.setup.manualSchedule ? 'main' : 'failed'
      if (this.entryStage === 'main') this.openLaunchRoute()
      else this.setupProblem = '无法读取本机课表，请重试'
    }
  }

  private async loadSetupBook(): Promise<void> {
    try {
      const context: common.Context | undefined = this.getUIContext().getHostContext()
      if (!context) throw new Error('NO_CONTEXT')
      this.setupBook = await readSchedule(context)
      this.setupBookAvailable = true
    } catch {
      this.setupBookAvailable = false
    }
  }

  private async persistSetup(next: WelcomeState): Promise<boolean> {
    if (this.setupBusy) return false
    this.setupBusy = true
    this.setupProblem = ''
    try {
      const context: common.Context | undefined = this.getUIContext().getHostContext()
      if (!context) throw new Error('NO_CONTEXT')
      await saveSetup(context, next)
      this.setup = next
      return true
    } catch {
      this.setupProblem = '设置保存失败，请重试'
      return false
    } finally {
      this.setupBusy = false
    }
  }

  private async changeWelcomeStep(step: number): Promise<void> {
    if (this.setupBusy || !this.setupReady || this.setup.completed || Math.abs(step - this.setup.step) !== 1) return
    try {
      await this.persistSetup(changeSetupStep(this.setup, step))
    } catch {
      // Never move to an invalid or non-adjacent stage.
    }
  }

  private async finishWelcome(manualSchedule: boolean = false): Promise<void> {
    if (this.setupBusy || !this.setupReady || (this.setup.completed && !manualSchedule)) return
    try {
      if (!await this.persistSetup(completeSetup(this.setup, manualSchedule))) return
      this.home = ''
      this.commitTab(0, false)
      this.verifyEntry(true)
    } catch {
      // The actual Finish button can only invoke stage 4.
    }
  }

  private async reopenWelcome(): Promise<void> {
    if (this.isEditing() || !this.setup.completed || this.setupBusy) return
    if (await this.persistSetup(new WelcomeState())) {
      this.entryTicket++
      this.entryStage = 'checking'
      this.showNotices = false
      this.home = ''
      this.loadSetupBook()
    } else if (this.setupProblem.length > 0) {
      this.getUIContext().getPromptAction().showToast({ message: this.setupProblem })
    }
  }

  private openSetupPreference(section: string): void {
    if (this.setupBusy || !this.setupBookAvailable || this.setup.completed) return
    if (section === 'date' || section === 'weeks' || section === 'periods') this.preferenceEditor = section
  }

  private closeSetupPreference(): void {
    this.preferenceEditor = ''
    this.loadSetupBook()
  }

  private async saveWeekendPreference(value: boolean): Promise<void> {
    if (this.setupBusy || !this.setupBookAvailable || this.setup.completed || value === this.setupBook.showWeekends) return
    this.setupBusy = true
    this.setupProblem = ''
    try {
      const context: common.Context | undefined = this.getUIContext().getHostContext()
      if (!context) throw new Error('NO_CONTEXT')
      const book: ScheduleData = await readSchedule(context)
      const next: ScheduleData = setPreferences(book, book.starts, book.ends, value, book.reminderLead)
      this.setupBook = await commitSchedule(context, next)
    } catch {
      this.setupProblem = '设置保存失败，请重试'
    } finally {
      this.setupBusy = false
    }
  }

  @Builder
  private welcomeView() {
    if (this.preferenceEditor.length > 0) {
      SchedulePreferences({ initialSection: this.preferenceEditor, onBack: () => this.closeSetupPreference() })
    } else {
      WelcomeScreen({ step: this.setup.step, saving: this.setupBusy, error: this.setupProblem,
        academicReady: this.teachingConnected, academicScheduleRead: this.setupBook.courses.length > 0,
        termStart: this.setupBook.termStart, termWeeks: this.setupBook.termWeeks, showWeekend: this.setupBook.showWeekends,
        preferencesAvailable: this.setupBookAvailable, onPreferences: (section: string) => this.openSetupPreference(section),
        onSetShowWeekend: (value: boolean) => { this.saveWeekendPreference(value) },
        onStepChange: (step: number) => { this.changeWelcomeStep(step) },
        onFinish: () => { this.finishWelcome() } })
    }
  }

  @Builder
  private shell() {
    Stack({ alignContent: Alignment.Bottom }) {
      this.homeView()
      if (this.hasSchedule) {
        Column() {
          ForEach([this.scheduleVersion], (_value: number) => {
            SchedulePage({ onConnect: () => this.openProfile('xuexitong'),
              onOpenLearning: () => { this.openOfficialLearning() } })
          },
            (version: number): string => version.toString())
        }
        .width('100%').height('100%').padding({ bottom: this.arranging ? 0 : 80 })
        .visibility(this.tab === 1 ? Visibility.Visible : Visibility.None)
      }
      if (this.hasStudy) {
        Column() {
          ForEach([this.studyVersion], (_value: number) => {
            StudyPage({ onTeachingLogin: () => this.openProfile('teaching') })
          }, (version: number): string => version.toString())
        }
        .width('100%').height('100%').padding({ bottom: 80 })
        .visibility(this.tab === 2 ? Visibility.Visible : Visibility.None)
      }
      if (this.hasProfile) {
        Column() {
          ForEach([this.profileVersion], (_value: number) => {
            ProfilePage({ destination: this.profileDestination, onWelcome: () => { this.reopenWelcome() } })
          }, (version: number): string => version.toString())
        }
        .width('100%').height('100%').padding({ bottom: 80 })
        .visibility(this.tab === 3 ? Visibility.Visible : Visibility.None)
      }
      if (!this.hiddenDock()) this.dock()
    }
    .width('100%').height('100%')
    .backgroundColor($r('app.color.nishi_shell_page'))
    .bindSheet(this.showNotices, this.noticeSheet(), {
      backgroundColor: $r('app.color.nishi_shell_sheet'), height: SheetSize.LARGE, dragBar: true, showClose: false,
      onDisappear: () => { this.showNotices = false }
    })
  }

  @Builder
  private initialWait(entry: boolean) {
    Column({ space: 16 }) {
      if (this.setupBusy || this.setupProblem.length === 0) {
        LoadingProgress().width(38).height(38).color($r('app.color.nishi_shell_selected_ink'))
      } else {
        Text(this.setupProblem).fontSize(15).fontColor($r('app.color.nishi_shell_ink'))
        Button('重试').constraintSize({ minHeight: 48 }).onClick(() => {
          if (entry) this.verifyEntry(true)
          else this.loadSetup()
        })
      }
    }
    .width('100%').height('100%').justifyContent(FlexAlign.Center)
    .backgroundColor($r('app.color.nishi_shell_page'))
  }

  @Builder
  private manualScheduleChoice() {
    Column({ space: 3 }) {
      if (this.setup.completed && this.setupProblem.length > 0) {
        Text(this.setupProblem).fontSize(13).fontColor($r('app.color.nishi_danger'))
      }
      Button('仅手动使用课表').type(ButtonType.Normal)
        .fontSize(15).fontWeight(600).constraintSize({ minHeight: 48 })
        .width('100%').borderRadius(12).backgroundColor(Color.Transparent)
        .fontColor($r('app.color.nishi_shell_selected_ink')).enabled(!this.setupBusy && (!this.setup.completed || this.entryStage === 'login' || this.entryStage === 'failed'))
        .accessibilityText('仅手动使用课表，稍后在我的页面登录教务')
        .onClick(() => { this.finishWelcome(true) })
      Text('无需登录即可手动加课，之后可在「我的」登录教务。')
        .fontSize(12).textAlign(TextAlign.Center).fontColor($r('app.color.nishi_shell_muted'))
    }
    .width('100%').padding({ left: 16, right: 16, bottom: 9 }).backgroundColor($r('app.color.nishi_shell_page'))
  }

  build() {
    if (!this.setupReady) {
      this.initialWait(false)
    } else if (!this.setup.completed) {
      Column() {
        Column() {
          this.welcomeView()
        }.width('100%').layoutWeight(1)
        if (this.setup.step === 4 && !this.teachingConnected) this.manualScheduleChoice()
      }.width('100%').height('100%').backgroundColor($r('app.color.nishi_shell_page'))
    } else if (this.entryStage === 'login') {
      Column() {
        Column() {
          TeachingLoginScreen({
            onDone: () => { this.verifyEntry(true) },
            onSkip: () => { this.reopenWelcome() }
          })
        }.width('100%').layoutWeight(1)
        if (!this.teachingPortal) this.manualScheduleChoice()
      }.width('100%').height('100%').backgroundColor($r('app.color.nishi_shell_page'))
    } else if (this.entryStage === 'main') {
      this.shell()
    } else {
      Column() {
        Column() {
          this.initialWait(true)
        }.width('100%').layoutWeight(1)
        if (this.entryStage === 'failed') this.manualScheduleChoice()
      }.width('100%').height('100%').backgroundColor($r('app.color.nishi_shell_page'))
    }
  }
}
