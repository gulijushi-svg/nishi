import { common } from '@kit.AbilityKit'
import { noteIdFromRoute } from '../widget/LaunchModel'
import { StudyBook, StudyEntry } from '../features/study/StudyModel'
import { readStudyBook } from '../features/study/StudyStore'
import { refreshCards } from '../widget/WidgetStore'
import { ROOT_TABS, TabGuard, editorKey } from '../ui/TabGuard'
import { Dashboard } from '../ui/Dashboard'
import { WelcomeScreen } from '../features/welcome/WelcomeScreen'
import { WelcomeState, changeSetupStep, completeSetup, resolveSetupEntry, shouldRefreshSetupEntry, welcomeSkip, welcomeRestart, LOGIN_STEP } from '../features/welcome/WelcomeState'
import { readSetup, saveSetup } from '../features/welcome/WelcomeStore'
import { ScheduleData, initialSchedule, setPreferences } from '../features/schedule/ScheduleModel'
import { demoAcademics, demoNotebook } from '../features/study/DemoStudy'
import { setDemoAcademics } from '../features/study/AcademicStore'
import { setDemoNotebook } from '../features/study/StudyStore'
import { commitSchedule, readSchedule, setDemoSchedule } from '../features/schedule/ScheduleStore'
import { SchedulePreferences } from '../features/schedule/SchedulePreferences'
import { SchedulePage } from '../features/schedule/SchedulePage'
import { StudyPage } from '../features/study/StudyPage'
import { NoticeCenter } from '../features/study/NoticeCenter'
import { CourseChange } from '../features/study/LearningParser'
import { AcademicData } from '../features/study/AcademicData'
import { loadXuexitongSessionNotices, restoreXuexitong, suspendLearningRequests } from '../features/study/XuexitongSession'
import { ServicesPage } from '../features/services/ServicesPage'
import { ProfilePage } from '../features/profile/ProfilePage'
import { TeachingLoginScreen } from '../features/profile/TeachingLoginScreen'
import { PocketPage } from '../features/pocket/PocketPage'
import { restorePocket } from '../features/pocket/PocketNative'
import { resetDemoCampus } from '../features/services/ServiceDemo'
import { campusModeChanged, restoreCampusServices } from '../features/services/ServiceSession'
import { restoreTeaching } from '../features/teaching/TeachingActions'
import { checkHarmonyUpdate } from '../features/update/HarmonyUpdate'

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

/** MainTabView.swift: five retained tabs sharing the space above a single tab bar. */
@Entry
@Component
struct Index {
  @StorageLink('nishiDemoMode') demo: boolean = false
  @State private setup: WelcomeState = new WelcomeState()
  @State private setupReady: boolean = false
  @State private setupBusy: boolean = false
  @State private entryStage: string = 'checking'
  @StorageProp('nishiTeachingLoginPortal') teachingPortal: boolean = false
  @State private teachingLoginWorking: boolean = false
  @State private setupProblem: string = ''
  @State private preferenceEditor: string = ''
  @State private setupBook: ScheduleData = initialSchedule()
  @State private setupBookAvailable: boolean = false
  @State private tab: number = 0
  @State private inForeground: boolean = false
  @State private hasSchedule: boolean = false
  @State private hasStudy: boolean = false
  @State private hasServices: boolean = false
  @State private hasProfile: boolean = false
  @State private home: string = ''
  @State private profileDestination: string = ''
  @State private serviceDestination: string = ''
  @State private scheduleVersion: number = 0
  @State private studyVersion: number = 0
  @State private profileVersion: number = 0
  @State private serviceVersion: number = 0
  @State private pendingStudy: number = 0
  @State private unreadStudy: number = 0
  @State private studyNotice: boolean = false
  @State private pocketOpen: boolean = false
  @StorageProp('nishiStudyNested') studyNested: boolean = false
  @StorageProp('nishiTeachingConnected') @Watch('teachingChanged') teachingConnected: boolean = false
  @StorageProp('nishiXuexitongConnected') @Watch('xuexitongChanged') xuexitongConnected: boolean = false
  @StorageProp('nishiScheduleRevision') @Watch('scheduleChanged') scheduleRevision: number = 0
  @StorageProp('nishiScheduleArranging') arranging: boolean = false
  @StorageProp('nishiLaunchRoute') @Watch('openLaunchRoute') launchRoute: string = ''
  @StorageProp('nishiContinueTab') @Watch('continueTabSwitch') continueRevision: number = 0
  private guard: TabGuard = new TabGuard()
  private entryTicket: number = 0

  aboutToAppear(): void {
    restorePocket().catch(() => {})
    restoreCampusServices()
  }

  onPageShow(): void {
    this.inForeground = true
    const context: common.Context | undefined = this.getUIContext().getHostContext()
    if (context && !this.demo) {
      restoreTeaching(context)
      restoreXuexitong(context)
    }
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
  }

  private scheduleChanged(): void {
    if (!this.setupReady) return
    if (this.setup.completed) {
      if (this.entryStage === 'main') this.verifyEntry(false)
    } else this.loadSetupBook()
  }

  private syncCards(): void {
    if (this.demo) return
    const context: common.Context | undefined = this.getUIContext().getHostContext()
    if (context) refreshCards(context)
  }

  private currentKey(): string {
    return editorKey(this.tab, AppStorage.get<boolean>('nishiHomeCourseSheet') === true)
  }

  private isEditing(): boolean {
    const key = this.currentKey()
    return key.length > 0 && AppStorage.get<boolean>(key + 'Editing') === true
  }

  private requestClose(): void {
    const key = this.currentKey()
    if (key.length === 0) return
    const signal: string = key === 'nishiCourseNote' ? 'nishiHomeCourseBack' : key + 'Back'
    AppStorage.setOrCreate<number>(signal, (AppStorage.get<number>(signal) ?? 0) + 1)
  }

  onBackPress(): boolean {
    if (!this.setupReady || this.setupBusy) return true
    if (this.entryStage === 'login' || (!this.setup.completed && this.setup.step === LOGIN_STEP)) {
      if (this.teachingLoginWorking) return true
      if (this.teachingPortal) {
        const previous = AppStorage.get<number>('nishiTeachingLoginBack') ?? 0
        AppStorage.setOrCreate<number>('nishiTeachingLoginBack', previous + 1)
        return true
      }
    }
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
      return false
    }
    if (this.entryStage !== 'main') return true
    if (this.pocketOpen) {
      if (this.backInPocket()) return true
      this.pocketOpen = false
      return true
    }
    this.guard.clear()
    if (((this.tab === 2 && this.studyNotice) || (this.tab === 0 && this.home === 'notices')) &&
      AppStorage.get<boolean>('nishiNoticeDetailOpen') === true) {
      AppStorage.setOrCreate<number>('nishiNoticeDetailBack', (AppStorage.get<number>('nishiNoticeDetailBack') ?? 0) + 1)
      return true
    }
    if (this.tab === 2 && this.studyNotice) {
      this.studyNotice = false
      return true
    }
    if (this.tab === 2 && AppStorage.get<boolean>('nishiStudyNested') === true) {
      AppStorage.setOrCreate<number>('nishiStudyBack', (AppStorage.get<number>('nishiStudyBack') ?? 0) + 1)
      return true
    }
    if (this.isEditing() ||
      (this.tab === 0 && AppStorage.get<boolean>('nishiHomeCourseSheet') === true) ||
      (this.tab === 3 && AppStorage.get<boolean>('nishiServiceNested') === true) ||
      (this.tab === 4 && AppStorage.get<boolean>('nishiProfileNested') === true)) {
      this.requestClose()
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

  private backInPocket(): boolean {
    if (!AppStorage.get<boolean>('nishiPocketNested')) return false
    AppStorage.setOrCreate<number>('nishiPocketBack', (AppStorage.get<number>('nishiPocketBack') ?? 0) + 1)
    return true
  }

  private bump(signal: string): void {
    AppStorage.setOrCreate<number>(signal, (AppStorage.get<number>(signal) ?? 0) + 1)
  }

  private commitTab(next: number, resetCurrent: boolean): void {
    this.guard.clear()
    if (resetCurrent && this.tab === next) {
      if (next === 0) {
        this.home = ''
        AppStorage.setOrCreate<boolean>('nishiNoticeDetailOpen', false)
        this.bump('nishiHomeReset')
      } else if (next === 1) {
        this.bump('nishiScheduleToday')
      } else if (next === 2) {
        this.studyNotice = false
        AppStorage.setOrCreate<boolean>('nishiNoticeDetailOpen', false)
        this.bump('nishiStudyReselect')
      } else if (next === 3) {
        this.serviceDestination = ''
        this.bump('nishiServiceReselect')
      } else if (next === 4) {
        this.profileDestination = ''
        this.bump('nishiProfileReselect')
      }
    }
    if (next === 1) this.hasSchedule = true
    if (next === 2) this.hasStudy = true
    if (next === 3) this.hasServices = true
    if (next === 4) this.hasProfile = true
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

  private openHome(section: string): void {
    if (!this.inForeground || this.tab !== 0 || this.isEditing()) return
    if (section === 'learning') this.commitTab(2, false)
    else if (section === 'services') {
      this.serviceDestination = ''
      this.bump('nishiServiceReselect')
      this.commitTab(3, false)
    } else if (section === 'notices') this.home = 'notices'
    else if (section === 'pocket') this.pocketOpen = true
  }

  private openProfile(section: string): void {
    if (this.isEditing()) return
    if (this.demo) {
      this.getUIContext().getPromptAction().showToast({ message: '退出离线演示后可连接个人账号' })
      return
    }
    this.studyNotice = false
    this.home = ''
    this.profileDestination = section
    this.bump('nishiProfileOpen')
    this.commitTab(4, false)
  }

  private applyNoticeChange(change: CourseChange): void {
    if (this.isEditing() || change.course.length === 0 || change.date.length === 0 ||
      change.start < 1 || change.end < change.start) return
    // Pass only a proposed slot, never original message text or an automatic save.
    AppStorage.setOrCreate<string>('nishiScheduleNoticeChange', JSON.stringify(new ArrangeIntent(change)))
    this.studyNotice = false
    this.home = ''
    this.commitTab(1, false)
  }

  private openLaunchRoute(): void {
    if (this.demo || !this.inForeground || !this.setupReady || !this.setup.completed ||
      this.entryStage !== 'main' || this.launchRoute.length === 0) return
    setTimeout(() => {
      if (this.demo || !this.inForeground || !this.setupReady || !this.setup.completed ||
      this.entryStage !== 'main' || this.launchRoute.length === 0) return
      const route: string = this.launchRoute
      AppStorage.setOrCreate<string>('nishiLaunchRoute', '')
      if (this.isEditing()) return
      if (route === 'schedule') {
        const now = AppStorage.get<number>('nishiScheduleToday') ?? 0
        AppStorage.setOrCreate<number>('nishiScheduleToday', now + 1)
        this.commitTab(1, false)
      } else if (route === 'laundry') {
        this.serviceDestination = 'wash'
        this.bump('nishiServiceOpen')
        this.commitTab(3, false)
      } else if (route.startsWith('courseNote:')) {
        this.openCourseNote(noteIdFromRoute(route))
      } else if (route === 'notices') {
        this.home = 'notices'
        this.commitTab(0, false)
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
    return (this.tab === 1 && this.arranging) || (this.tab === 0 && this.home !== '') ||
      (this.tab === 2 && (this.studyNotice || this.studyNested))
  }

  /** System hierarchy push: enter from the trailing edge and leave back along it. */
  private hierarchySlide(): TransitionEffect {
    return TransitionEffect.asymmetric(
      TransitionEffect.move(TransitionEdge.END).combine(TransitionEffect.OPACITY),
      TransitionEffect.move(TransitionEdge.END).combine(TransitionEffect.OPACITY)
    ).animation({ duration: 280, curve: Curve.FastOutSlowIn })
  }

  /** Non-hierarchy stage changes fade instead of appearing or disappearing at once. */
  private pageFade(): TransitionEffect {
    return TransitionEffect.OPACITY.animation({ duration: 250, curve: Curve.EaseOut })
  }

  @Builder
  private dockTab(index: number, icon: Resource) {
    Stack({ alignContent: Alignment.TopEnd }) {
      Column({ space: 1 }) {
        Image(icon).width(28).height(27).objectFit(ImageFit.Contain)
          .fillColor(this.tab === index ? $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_nav_inactive'))
          .accessibilityLevel('no')
        Text(ROOT_TABS[index]).fontSize(10).fontWeight(500)
          .fontColor(this.tab === index ? $r('app.color.nishi_ios_accent') : $r('app.color.nishi_ios_nav_inactive'))
          .maxLines(1)
      }
      .width('100%').constraintSize({ minHeight: 49 }).justifyContent(FlexAlign.End).padding({ bottom: 1 })
      if (index === 2 && this.unreadStudy > 0) {
        Text(this.unreadStudy > 99 ? '99+' : this.unreadStudy.toString())
          .fontSize(10).fontWeight(600).fontColor($r('app.color.nishi_ios_nav_badge_ink'))
          .textAlign(TextAlign.Center).constraintSize({ minWidth: 17, minHeight: 17 })
          .padding({ left: 2, right: 2 }).borderRadius(12)
          .backgroundColor($r('app.color.nishi_ios_notice'))
          .margin({ right: '17%', top: 1 }).accessibilityLevel('no')
      }
    }.layoutWeight(1).focusable(true).accessibilityGroup(true)
      .accessibilityText(ROOT_TABS[index] + (this.tab === index ? '，已选中' : '') +
        (index === 2 && this.unreadStudy > 0 ? '，' + this.unreadStudy.toString() + ' 条未读' : ''))
      .onClick(() => this.selectTab(index))
  }

  @Builder
  private dock() {
    Row() {
      this.dockTab(0, $r('app.media.nishi_ios_home_selected'))
      this.dockTab(1, $r('app.media.nishi_ios_calendar_selected'))
      this.dockTab(2, $r('app.media.nishi_ios_learning_selected'))
      this.dockTab(3, $r('app.media.nishi_ios_services_selected'))
      this.dockTab(4, $r('app.media.nishi_ios_person_selected'))
    }
    // The window already excludes the system gesture area.
    .width('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
  }

  private async openOfficialLearning(): Promise<void> {
    if (this.demo) return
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

  private async xuexitongNotices(): Promise<AcademicData> {
    return await loadXuexitongSessionNotices(2)
  }

  @Builder
  private homeView() {
    Stack() {
      Dashboard({ active: this.tab === 0 && this.inForeground && this.home === '',
        open: (section: string) => this.openHome(section),
        onPending: (count: number) => { this.pendingStudy = count },
        onUnread: (count: number) => { this.unreadStudy = count } })
        .opacity(this.home === '' ? 1 : 0)
        .animation({ duration: 220, curve: Curve.EaseOut })
        .hitTestBehavior(this.home === '' ? HitTestMode.Default : HitTestMode.None)
      if (this.home === 'notices') {
        NoticeCenter({
          onClose: () => { this.home = '' },
          onConnect: () => this.openProfile('xuexitong'),
          onOpenLearning: () => { this.openOfficialLearning() },
          onApplyChange: (change: CourseChange) => this.applyNoticeChange(change),
          loadNotices: () => this.xuexitongNotices()
        })
          .transition(TransitionEffect.asymmetric(
            TransitionEffect.move(TransitionEdge.END).combine(TransitionEffect.OPACITY),
            TransitionEffect.move(TransitionEdge.END).combine(TransitionEffect.OPACITY)
          ).animation({ duration: 280, curve: Curve.FastOutSlowIn }))
      }
    }
    .width('100%').height('100%')
    .opacity(this.tab === 0 ? 1 : 0)
    .animation({ duration: 220, curve: Curve.EaseOut })
    .visibility(this.tab === 0 ? Visibility.Visible : Visibility.Hidden)
    .hitTestBehavior(this.tab === 0 ? HitTestMode.Default : HitTestMode.None)
    .accessibilityLevel(this.tab === 0 ? 'auto' : 'no-hide-descendants')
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
    if (shouldRefreshSetupEntry(this.setupReady, this.setup.completed, this.entryStage, this.providerConnected())) {
      this.verifyEntry(false)
    }
  }

  private xuexitongChanged(): void {
    this.teachingChanged()
  }

  /** A verified 教务 session or a verified 学习通 session both satisfy the login gate. */
  private providerConnected(): boolean {
    return this.teachingConnected || this.xuexitongConnected
  }

  /** Welcome completion admits a verified session, a real cache, or explicit manual use. */
  private async verifyEntry(wait: boolean): Promise<void> {
    if (this.demo || !this.setup.completed) return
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
      this.entryStage = resolveSetupEntry(this.setup, this.providerConnected(), saved.courses.length)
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

  /** iOS AuthEntryView "跳过引导": welcomeCompleted = true, i.e. the login page (step 3). */
  private async skipWelcome(): Promise<void> {
    if (this.setupBusy || !this.setupReady || this.setup.completed) return
    try {
      await this.persistSetup(welcomeSkip(this.setup))
    } catch {
      // Keep the current welcome page when the write fails.
    }
  }

  /** iOS AuthEntryView "再看一遍引导": back to welcome page 1 without any account state. */
  private async restartWelcome(): Promise<void> {
    if (this.setupBusy) return
    try {
      await this.persistSetup(welcomeRestart())
    } catch {
      // Keep the login page when the write fails.
    }
  }

  private async switchDemo(enabled: boolean): Promise<void> {
    if (this.demo === enabled || this.setupBusy || this.teachingLoginWorking || this.isEditing()) return
    if (enabled && !this.setup.completed && !await this.persistSetup(completeSetup(this.setup, false))) return
    this.entryTicket++
    this.guard.clear()
    this.home = ''
    this.profileDestination = ''
    this.serviceDestination = ''
    this.studyNotice = false
    AppStorage.setOrCreate<boolean>('nishiNoticeDetailOpen', false)
    this.pocketOpen = false
    AppStorage.setOrCreate<boolean>('nishiDemoCacheCleared', false)
    this.hasProfile = false
    this.hasSchedule = false
    this.hasServices = false
    this.hasStudy = false
    this.unreadStudy = 0
    this.pendingStudy = 0
    this.tab = 0
    suspendLearningRequests()
    resetDemoCampus()
    campusModeChanged(enabled)
    setDemoAcademics(enabled ? demoAcademics() : undefined)
    setDemoNotebook(enabled ? demoNotebook() : undefined)
    setDemoSchedule(enabled)
    this.demo = enabled
    if (enabled) this.entryStage = 'main'
    else {
      const ctx = this.getUIContext().getHostContext()
      if (ctx) {
        restoreTeaching(ctx)
        restoreXuexitong(ctx)
      }
      this.verifyEntry(true)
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
    // Separate ifs so the outgoing page can finish its transition while the next one enters.
    Stack() {
      if (this.preferenceEditor.length === 0 && this.setup.step !== LOGIN_STEP) {
        // SwiftUI AuthEntryView.welcomeScreen: three pages then "开始使用".
        WelcomeScreen({ page: this.setup.step,
          onContinue: () => { this.changeWelcomeStep(this.setup.step + 1) },
          onPrevious: () => { this.changeWelcomeStep(this.setup.step - 1) },
          onSkip: () => { this.skipWelcome() } })
          .transition(this.pageFade())
      }
      if (this.preferenceEditor.length === 0 && this.setup.step === LOGIN_STEP) {
        // SwiftUI AuthEntryView.loginScreen: the same login page the app shows from "我的".
        TeachingLoginScreen({ firstRun: true,
          onDone: () => { this.finishWelcome(false) },
          onSkip: () => { this.restartWelcome() },
          onManual: () => { this.finishWelcome(true) },
          onDemo: () => { this.switchDemo(true) },
          onActivity: (active: boolean) => { this.teachingLoginWorking = active } })
          .transition(this.hierarchySlide())
      }
      if (this.preferenceEditor.length > 0) {
        SchedulePreferences({ initialSection: this.preferenceEditor, onBack: () => this.closeSetupPreference() })
          .width('100%').height('100%')
          .transition(this.hierarchySlide())
      }
    }.width('100%').height('100%')
  }

  @Builder
  private tabContent() {
    Stack() {
      this.homeView()
      if (this.hasSchedule) {
        Column() {
          ForEach([this.scheduleVersion], (_value: number) => {
            SchedulePage({ onConnect: () => this.openProfile('xuexitong'),
              onOpenLearning: () => { this.openOfficialLearning() } })
          },
            (version: number): string => version.toString())
        }
        .width('100%').height('100%')
        .opacity(this.tab === 1 ? 1 : 0)
        .animation({ duration: 220, curve: Curve.EaseOut })
        .visibility(this.tab === 1 ? Visibility.Visible : Visibility.Hidden)
        .hitTestBehavior(this.tab === 1 ? HitTestMode.Default : HitTestMode.None)
        .accessibilityLevel(this.tab === 1 ? 'auto' : 'no-hide-descendants')
      }
      if (this.hasStudy) {
        Stack() {
          Column() {
            ForEach([this.studyVersion], (_value: number) => {
              StudyPage({ pending: this.pendingStudy, unread: this.unreadStudy, onTeachingLogin: () => this.openProfile('teaching'),
                onNotices: () => { this.studyNotice = true } })
            }, (version: number): string => version.toString())
          }.width('100%').height('100%')
            .opacity(this.studyNotice ? 0 : 1)
            .animation({ duration: 220, curve: Curve.EaseOut })
            .hitTestBehavior(this.studyNotice ? HitTestMode.None : HitTestMode.Default)
          if (this.studyNotice) {
            NoticeCenter({
              onClose: () => { this.studyNotice = false },
              onConnect: () => this.openProfile('xuexitong'),
              onOpenLearning: () => { this.openOfficialLearning() },
              onApplyChange: (change: CourseChange) => this.applyNoticeChange(change),
              loadNotices: () => this.xuexitongNotices()
            })
              .transition(TransitionEffect.asymmetric(
                TransitionEffect.move(TransitionEdge.END).combine(TransitionEffect.OPACITY),
                TransitionEffect.move(TransitionEdge.END).combine(TransitionEffect.OPACITY)
              ).animation({ duration: 280, curve: Curve.FastOutSlowIn }))
          }
        }.width('100%').height('100%')
        .opacity(this.tab === 2 ? 1 : 0)
        .animation({ duration: 220, curve: Curve.EaseOut })
        .visibility(this.tab === 2 ? Visibility.Visible : Visibility.Hidden)
        .hitTestBehavior(this.tab === 2 ? HitTestMode.Default : HitTestMode.None)
        .accessibilityLevel(this.tab === 2 ? 'auto' : 'no-hide-descendants')
      }
      if (this.hasServices) {
        Column() {
          ForEach([this.serviceVersion], (_value: number) => {
            ServicesPage({ destination: this.serviceDestination, active: this.tab === 3 && this.inForeground })
          }, (version: number): string => version.toString())
        }
        .width('100%').height('100%')
        .opacity(this.tab === 3 ? 1 : 0)
        .animation({ duration: 220, curve: Curve.EaseOut })
        .visibility(this.tab === 3 ? Visibility.Visible : Visibility.Hidden)
        .hitTestBehavior(this.tab === 3 ? HitTestMode.Default : HitTestMode.None)
        .accessibilityLevel(this.tab === 3 ? 'auto' : 'no-hide-descendants')
      }
      if (this.hasProfile) {
        Column() {
          ForEach([this.profileVersion], (_value: number) => {
            ProfilePage({ destination: this.profileDestination, onWelcome: () => { this.reopenWelcome() },
              onPocket: () => { this.pocketOpen = true },
              onDemo: (enabled: boolean) => { this.switchDemo(enabled) },
              active: this.tab === 4 && this.inForeground,
              onUpdateCheck: () => checkHarmonyUpdate(AppStorage.get<string>('nishiVersionName') ?? '') })
          }, (version: number): string => version.toString())
        }
        .width('100%').height('100%')
        .opacity(this.tab === 4 ? 1 : 0)
        .animation({ duration: 220, curve: Curve.EaseOut })
        .visibility(this.tab === 4 ? Visibility.Visible : Visibility.Hidden)
        .hitTestBehavior(this.tab === 4 ? HitTestMode.Default : HitTestMode.None)
        .accessibilityLevel(this.tab === 4 ? 'auto' : 'no-hide-descendants')
      }
    }.width('100%').layoutWeight(1)
  }

  @Builder
  private shell() {
    Column() {
      this.tabContent()
      if (!this.hiddenDock()) this.dock()
    }
    .width('100%').height('100%')
    .backgroundColor($r('app.color.nishi_ios_canvas'))
  }

  @Builder
  private initialWait(entry: boolean) {
    Column({ space: 16 }) {
      if (this.setupBusy || this.setupProblem.length === 0) {
        LoadingProgress().width(38).height(38).color($r('app.color.nishi_ios_accent_ink'))
      } else {
        Text(this.setupProblem).fontSize(15).fontColor($r('app.color.nishi_ios_ink'))
        Button('重试').constraintSize({ minHeight: 48 }).onClick(() => {
          if (entry) this.verifyEntry(true)
          else this.loadSetup()
        })
      }
    }
    .width('100%').height('100%').justifyContent(FlexAlign.Center)
    .backgroundColor($r('app.color.nishi_ios_canvas'))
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
        .fontColor($r('app.color.nishi_ios_accent_ink')).enabled(!this.setupBusy && (!this.setup.completed || this.entryStage === 'login' || this.entryStage === 'failed'))
        .accessibilityText('仅手动使用课表，稍后在我的页面登录教务')
        .onClick(() => { this.finishWelcome(true) })
      Text('无需登录即可手动加课，之后可在「我的」登录教务。')
        .fontSize(12).textAlign(TextAlign.Center).fontColor($r('app.color.nishi_ios_secondary'))
    }
    .width('100%').padding({ left: 16, right: 16, bottom: 9 }).backgroundColor($r('app.color.nishi_ios_canvas'))
  }

  pageTransition() {
    PageTransitionEnter({ type: RouteType.None, duration: 250, curve: Curve.EaseOut }).opacity(0)
    PageTransitionExit({ type: RouteType.None, duration: 200, curve: Curve.EaseIn }).opacity(0)
  }

  build() {
    if (!this.setupReady) {
      Column() {
        this.initialWait(false)
      }.width('100%').height('100%').transition(this.pageFade())
    } else if (!this.setup.completed) {
      Column() {
        Column() {
          this.welcomeView()
        }.width('100%').layoutWeight(1)
      }.width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
        .transition(TransitionEffect.OPACITY.animation({ duration: 250, curve: Curve.EaseOut }))
    } else if (this.entryStage === 'login') {
      TeachingLoginScreen({
        onDone: () => { this.verifyEntry(true) },
        onSkip: () => { this.reopenWelcome() },
        onManual: () => { this.finishWelcome(true) },
        onDemo: () => { this.switchDemo(true) },
        onActivity: (active: boolean) => { this.teachingLoginWorking = active }
      })
        .transition(TransitionEffect.asymmetric(
          TransitionEffect.move(TransitionEdge.END).combine(TransitionEffect.OPACITY),
          TransitionEffect.move(TransitionEdge.END).combine(TransitionEffect.OPACITY)
        ).animation({ duration: 280, curve: Curve.FastOutSlowIn }))
    } else if (this.entryStage === 'main') {
      Stack() {
        Column() {
          ForEach([this.demo], (_demo: boolean) => {
            this.shell()
          }, (mode: boolean): string => mode ? 'demo' : 'live')
        }
        .width('100%').height('100%')
        .hitTestBehavior(this.pocketOpen ? HitTestMode.None : HitTestMode.Default)
        .accessibilityLevel(this.pocketOpen ? 'no-hide-descendants' : 'auto')
        if (this.pocketOpen) {
          PocketPage({ onClose: () => { this.pocketOpen = false } })
            .width('100%').height('100%')
            .transition(this.hierarchySlide())
        }
      }.width('100%').height('100%')
        .transition(TransitionEffect.OPACITY.animation({ duration: 250, curve: Curve.EaseOut }))
    } else {
      Column() {
        Column() {
          this.initialWait(true)
        }.width('100%').layoutWeight(1)
        if (this.entryStage === 'failed') this.manualScheduleChoice()
      }.width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
        .transition(this.pageFade())
    }
  }
}
