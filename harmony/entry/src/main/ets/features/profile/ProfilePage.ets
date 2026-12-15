import { common } from '@kit.AbilityKit'
import { AcademicPortal } from '../schedule/AcademicPortal'
import { TeachingLoginScreen } from './TeachingLoginScreen'
import { importTeachingWebSchedule, signOutTeaching, syncTeaching, teachingHelp } from '../teaching/TeachingActions'
import { ServiceLoginCard } from '../services/ServiceLoginCard'
import { SchedulePreferences } from '../schedule/SchedulePreferences'
import { Course, ScheduleData } from '../schedule/ScheduleModel'
import { readSchedule } from '../schedule/ScheduleStore'
import { YearTerm, termOf } from '../schedule/ScheduleParity'
import { ParityPageTitle, ParitySettingsRow } from './ParitySettings'
import { saveAppearance } from './ProfilePreferences'
import { IOSProfileHome } from '../../ui/ios/IOSProfileHome'

/** Same hierarchy as Android ProfileScreen/ProfileNavigation; no custom profile
 * database, nickname, study dashboard, widget switch, or importer catalogue. */
@Component
export struct ProfilePage {
  @Prop @Watch('routeChanged') destination: string = ''
  @StorageProp('nishiProfileBack') @Watch('goBack') backSignal: number = 0
  @StorageProp('nishiSchedulePreferencesActive') schedulePreferencesActive: boolean = false
  @StorageProp('nishiTeachingConnected') teachingConnected: boolean = false
  @StorageProp('nishiScheduleRevision') @Watch('refreshProviderPresence') scheduleRevision: number = 0
  @StorageProp('nishiXuexitongConnected') learningConnected: boolean = false
  @StorageProp('nishiStudentName') studentName: string = ''
  @StorageProp('nishiStudentId') studentId: string = ''
  @StorageProp('nishiStudentMajor') studentMajor: string = ''
  @StorageProp('nishiStudentGrade') studentGrade: string = ''
  @StorageProp('nishiStudentDepartment') studentDepartment: string = ''
  @StorageProp('nishiStudentClass') studentClass: string = ''
  onService: ((target: string) => void) | undefined = undefined
  onTeachingLogin: (() => void) | undefined = undefined
  onSync: (() => Promise<void>) | undefined = undefined
  onLearningImport: (() => Promise<void>) | undefined = undefined
  onLogout: (() => Promise<void>) | undefined = undefined
  onWelcome: (() => void) | undefined = undefined
  onPocket: (() => void) | undefined = undefined
  onUpdateCheck: (() => Promise<string>) | undefined = undefined
  @State private pages: string[] = ['home']
  @State private page: string = 'home'
  @State private scheduleSection: string = ''
  @State private status: string = ''
  @State private busy: boolean = false
  @State private hasProviderSchedule: boolean = false
  @State private showWeb: boolean = false
  @State private confirmLearning: boolean = false
  @State private confirmLeave: boolean = false
  @State private themeChoices: boolean = false
  @StorageProp('nishiAppAppearance') private theme: string = 'system'
  @StorageProp('nishiVersionName') private versionName: string = ''
  @StorageProp('nishiTeachingIdentity') private teachingOwner: string = ''
  @StorageProp('nishiTeachingLogoutPending') private logoutPending: boolean = false
  @StorageProp('nishiTeachingRemembered') private remembered: boolean = false
  @State private nativeForm: boolean = false
  @State private nativeFormBusy: boolean = false
  @State private nativeFormPortal: boolean = false
  @State private nativeFormBack: number = 0
  @State private year: number = 2026
  @State private term: number = 1
  private ticket: number = 0
  private presenceTicket: number = 0
  private alive: boolean = false
  private scrollController: Scroller = new Scroller()

  aboutToAppear(): void {
    this.alive = true
    this.routeChanged()
    this.refreshProviderPresence()
  }

  aboutToDisappear(): void {
    this.alive = false
    this.ticket++
    this.presenceTicket++
    this.publishNested(false)
    AppStorage.setOrCreate<boolean>('nishiProfileEditing', false)
  }

  private publishNested(value: boolean): void {
    AppStorage.setOrCreate<boolean>('nishiProfileNested', value)
  }

  private async refreshProviderPresence(): Promise<void> {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    const ticket: number = ++this.presenceTicket
    if (!this.alive || ctx === undefined) return
    try {
      const schedule: ScheduleData = await readSchedule(ctx)
      if (this.alive && this.presenceTicket === ticket) {
        this.hasProviderSchedule = schedule.courses.some((course: Course): boolean =>
          course.source === 'teaching' || course.source === 'learning')
      }
    } catch {
      if (this.alive && this.presenceTicket === ticket) this.hasProviderSchedule = false
    }
  }

  private routeChanged(): void {
    const next: string = this.destination
    if (next === '' || next === 'home') {
      this.pages = ['home']; this.page = 'home'; this.publishNested(false)
      return
    }
    if (['teaching', 'xuexitong', 'water', 'wash', 'pocket'].includes(next)) this.pages = ['home', 'services']
    else this.pages = ['home']
    this.go(next)
  }

  private go(next: string): void {
    if (next === this.page || this.busy) return
    this.pages = this.pages.concat([next])
    this.page = next
    this.status = ''
    this.nativeForm = false
    this.confirmLearning = false
    this.confirmLeave = false
    this.themeChoices = false
    this.publishNested(true)
    try { this.scrollController.scrollEdge(Edge.Top) } catch { /* detached page */ }
  }

  private goBack(): void {
    if (this.busy && !this.showWeb) return
    if (this.showWeb) { this.closePortal(); return }
    if (this.nativeForm) {
      if (this.nativeFormBusy) return
      if (this.nativeFormPortal) this.nativeFormBack++
      else this.nativeForm = false
      return
    }
    if (this.page === 'schedule' && this.schedulePreferencesActive) {
      const previous: number = AppStorage.get<number>('nishiSchedulePreferenceBack') ?? 0
      AppStorage.setOrCreate<number>('nishiSchedulePreferenceBack', previous + 1)
      return
    }
    this.pop();
  }

  private pop(): void {
    if (this.confirmLearning || this.confirmLeave || this.themeChoices) {
      this.confirmLearning = false; this.confirmLeave = false; this.themeChoices = false
      return
    }
    if (this.pages.length > 1) this.pages = this.pages.slice(0, -1)
    this.page = this.pages[this.pages.length - 1]
    this.status = ''
    this.publishNested(this.page !== 'home')
  }

  private title(): string {
    switch (this.page) {
      case 'account': return '个人账户'
      case 'personal': return '个人信息'
      case 'teaching': return '教务系统账户'
      case 'services': return '校园服务账户'
      case 'sync': return '同步与数据'
      case 'teaching_sync': return '教务同步设置'
      case 'schedule': return '课程表设置'
      case 'water': return '喝水账户'
      case 'wash': return '洗衣账户'
      case 'xuexitong': return '学习通账户'
      case 'pocket': return 'PU 口袋'
      case 'app': return '应用设置'
      case 'advanced': return '高级设置'
      case 'about': return '关于'
      case 'licenses': return '开源许可'
      case 'insights': return '课程表洞察'
      default: return '我的'
    }
  }

  private name(): string {
    return this.studentName || this.studentId || '当前用户'
  }

  private masked(id: string): string {
    if (id === '') return '未设置'
    if (id.length <= 4) return '••••'
    return id.slice(0, 2) + '••••' + id.slice(-2)
  }

  private async openPortal(): Promise<void> {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined || this.busy || this.logoutPending) return
    this.busy = true
    this.status = ''
    const ticket: number = ++this.ticket
    try {
      const schedule: ScheduleData = await readSchedule(ctx)
      if (!this.alive || ticket !== this.ticket) return
      const selected: YearTerm = termOf(schedule)
      this.year = selected.year
      this.term = selected.term
      this.showWeb = true
    } catch {
      if (this.alive && ticket === this.ticket) this.status = '暂时无法读取所选学期，请稍后重试'
    } finally {
      if (this.alive && ticket === this.ticket) this.busy = false
    }
  }

  private closePortal(): void {
    this.ticket++
    this.showWeb = false
    this.busy = false
    AppStorage.setOrCreate<boolean>('nishiProfileEditing', false)
  }

  private async inPortalResult(raw: string, year: number, term: number): Promise<void> {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined || !this.showWeb || this.busy) return
    this.busy = true
    const ticket: number = ++this.ticket
    try {
      await importTeachingWebSchedule(ctx, raw, year, term)
      if (!this.alive || this.ticket !== ticket) return
      this.showWeb = false
      this.status = '本机课表已从教务网页导入，不会登录原生教务账户'
    } catch (error) {
      if (!this.alive || this.ticket !== ticket) return
      this.showWeb = false
      this.status = error instanceof Error && error.message === 'WEB_OWNER_MISMATCH' ?
        teachingHelp(error.message) : '教务课表无法读取，原课表未改动'
    } finally {
      if (this.alive && this.ticket === ticket) this.busy = false
    }
  }

  private async applyTheme(theme: string): Promise<void> {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined || this.busy) return
    const ticket: number = ++this.ticket
    this.busy = true
    try {
      await saveAppearance(ctx, theme)
      if (!this.alive || ticket !== this.ticket) return
      this.themeChoices = false
    } catch {
      if (this.alive && ticket === this.ticket) this.status = '外观设置未保存'
    } finally {
      if (this.alive && ticket === this.ticket) this.busy = false
    }
  }

  private async logoutProfile(): Promise<void> {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined || this.busy || !this.confirmLeave) return
    const ticket: number = ++this.ticket
    this.confirmLeave = false
    this.busy = true
    try {
      await signOutTeaching(ctx)
      if (this.onLogout !== undefined) await this.onLogout()
      if (this.alive && ticket === this.ticket) {
        this.pop()
        this.status = '已退出当前用户'
      }
    } catch {
      if (this.alive && ticket === this.ticket) this.status = '退出未完成，请稍后重试'
    } finally {
      if (this.alive && ticket === this.ticket) this.busy = false
    }
  }

  private async execute(kind: string): Promise<void> {
    if (this.busy) return
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    const task: (() => Promise<void>) | undefined = kind === 'sync' ?
      this.onSync : kind === 'learning' ? this.onLearningImport : undefined
    if (kind !== 'sync' && task === undefined) return
    const ticket: number = ++this.ticket
    this.confirmLearning = false
    this.confirmLeave = false
    this.busy = true
    try {
      if (task !== undefined) await task()
      else await syncTeaching(ctx)
      if (!this.alive || ticket !== this.ticket) return
      this.status = '课表已更新'
    } catch (error) {
      if (this.alive && ticket === this.ticket) this.status = error instanceof Error ?
        teachingHelp(error.message) : '同步失败，原课表未改动'
    } finally {
      if (this.alive && ticket === this.ticket) this.busy = false
    }
  }

  private async checkUpdate(): Promise<void> {
    if (this.busy || this.onUpdateCheck === undefined) return
    this.busy = true
    const ticket: number = ++this.ticket
    try {
      const result: string = await this.onUpdateCheck()
      if (this.alive && ticket === this.ticket) this.status = result
    } catch {
      if (this.alive && ticket === this.ticket) this.status = '暂时无法检查更新'
    } finally {
      if (this.alive && ticket === this.ticket) this.busy = false
    }
  }

  @Builder
  private section(label: string) {
    Text(label).fontSize(13).fontColor($r('app.color.nishi_muted')).width('100%').padding({ left: 4, top: 4 })
  }

  @Builder
  private hint(text: string) {
    Text(text).width('100%').fontSize(13).lineHeight(20)
      .fontColor($r('app.color.nishi_muted')).padding({ left: 4, right: 4 })
  }

  @Builder
  private avatar(large: boolean) {
    Text(this.name().slice(0, 1)).width(large ? 67 : 47).height(large ? 67 : 47)
      .fontSize(large ? 29 : 21).fontWeight(FontWeight.Bold).textAlign(TextAlign.Center)
      .fontColor($r('app.color.nishi_on_action')).backgroundColor($r('app.color.nishi_action')).borderRadius(40)
  }

  @Builder
  private profileRow(title: string, value: string) {
    Row({ space: 8 }) {
      Text(title).fontSize(14).fontColor($r('app.color.nishi_text')).layoutWeight(1)
      Text(value || '—').fontSize(13).fontColor($r('app.color.nishi_muted'))
    }.width('100%').constraintSize({ minHeight: 47 }).padding({ left: 15, right: 15 })
  }

  private openProfileHome(target: string): void {
    if (target === 'pocket' && this.onPocket !== undefined) {
      this.onPocket()
      return
    }
    if (target === 'schedule:term' || target === 'schedule:periods' || target === 'schedule:courses') {
      this.scheduleSection = target === 'schedule:term' ? 'termSettings' :
        target === 'schedule:periods' ? 'periodSettings' : 'courseList'
      this.go('schedule')
    } else {
      this.scheduleSection = ''
      this.go(target)
    }
  }

  @Builder
  private profileHome() {
    IOSProfileHome({ studentName: this.studentName, studentId: this.studentId, className: this.studentClass,
      teachingConnected: this.teachingConnected, learningConnected: this.learningConnected,
      pocketReady: true, updateReady: this.onUpdateCheck !== undefined && !this.busy, theme: this.theme,
      open: (target: string) => this.openProfileHome(target), checkUpdate: () => { this.checkUpdate() } })
  }

  @Builder
  private accountDetail() {
    Column({ space: 9 }) {
      this.avatar(true)
      Text(this.name()).fontSize(21).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_text'))
      Text('学号 ' + (this.studentId || '暂无信息')).fontSize(13).fontColor($r('app.color.nishi_muted'))
    }.width('100%').padding(8)
    Column() {
      ParitySettingsRow({ title: '个人信息', icon: $r('app.media.ni_profile'), divider: true, action: () => this.go('personal') })
      ParitySettingsRow({ title: '学习通账户', icon: $r('app.media.ni_bell'), action: () => this.go('xuexitong') })
    }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_surface'))
    Button('退出当前用户').width('100%').height(47).fontSize(14).borderRadius(13)
      .backgroundColor($r('app.color.nishi_surface')).fontColor($r('app.color.nishi_danger'))
      .enabled((this.logoutPending || this.onLogout !== undefined || this.hasProviderSchedule ||
        this.teachingConnected || this.learningConnected) && !this.busy).onClick(() => { this.confirmLeave = true })
    if (this.confirmLeave) {
      this.hint('退出当前用户？')
      Row({ space: 8 }) {
        Button('取消').height(44).layoutWeight(1).onClick(() => { this.confirmLeave = false })
        Button('退出').height(44).layoutWeight(1).onClick(() => this.logoutProfile())
      }.width('100%')
    }
  }

  @Builder
  private personalDetail() {
    Column() {
      this.profileRow('姓名', this.studentName)
      this.profileRow('学号', this.studentId)
      this.profileRow('专业', this.studentMajor)
      this.profileRow('年级', this.studentGrade)
      this.profileRow('学院', this.studentDepartment)
      this.profileRow('班级', this.studentClass)
    }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_surface'))
    this.hint(this.studentId === '' ? '暂无学生信息，完成学习通同步后会自动显示' : '本页仅展示当前学生身份')
  }

  @Builder
  private serviceList() {
    Column() {
      ParitySettingsRow({ title: '教务系统账户', subtitle: this.teachingConnected ? '已登录' : '未设置',
        icon: $r('app.media.ni_study'), divider: true, action: () => this.go('teaching') })
      ParitySettingsRow({ title: '喝水账户', icon: $r('app.media.ni_water'), divider: true, action: () => this.go('water') })
      ParitySettingsRow({ title: '洗衣账户', icon: $r('app.media.ni_wash'), divider: true, action: () => this.go('wash') })
      ParitySettingsRow({ title: '学习通账户', subtitle: this.learningConnected ? '已登录' : '未设置',
        icon: $r('app.media.ni_bell'), divider: true, action: () => this.go('xuexitong') })
      ParitySettingsRow({ title: 'PU 口袋', icon: $r('app.media.ni_ticket'), subtitle: '郑州师范学院',
        divider: true, action: () => this.openProfileHome('pocket') })
    }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_surface'))
    this.hint('分别管理教务、校园喝水、洗衣、学习通与 PU 口袋账户。')
  }

  @Builder
  private teachingDetail() {
    Column() {
      this.profileRow('账号', this.masked(this.studentId))
      this.profileRow('账户状态', this.logoutPending ? '待完成退出' : this.teachingConnected ? '已登录' :
        this.teachingOwner !== '' ? '需要重新登录' :
        this.hasProviderSchedule ? '已有本机课表 · 未登录' : '未设置')
      this.profileRow('同步凭据', this.remembered ? '已在本机安全保存' : '未保存密码')
      ParitySettingsRow({ title: this.teachingConnected || this.teachingOwner !== '' ? '重新登录' : '登录教务账户',
        icon: $r('app.media.ni_study'), divider: true, available: !this.logoutPending && !this.busy, action: () => {
          if (this.onTeachingLogin !== undefined) this.onTeachingLogin()
          else { this.nativeForm = true; this.status = '' }
        } })
      ParitySettingsRow({ title: '使用教务网页登录导入', icon: $r('app.media.ni_study'),
        available: !this.busy && !this.logoutPending, action: () => this.openPortal() })
    }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_surface'))
    this.hint('课表、成绩、考试和通知共用原生教务会话。网页导入只更新本机课表，不登录原生账户。')
  }

  @Builder
  private syncDetail() {
    Column() {
      this.profileRow('当前状态', this.busy ? '正在同步' : (this.teachingConnected ? '已连接教务' : '未连接教务'))
      ParitySettingsRow({ title: '立即同步', icon: $r('app.media.ni_clock'), divider: true,
        available: (this.teachingConnected || this.onSync !== undefined) && !this.busy, action: () => this.execute('sync') })
      ParitySettingsRow({ title: '自动更新课程表', subtitle: '当前版本尚未启用后台定时同步',
        icon: $r('app.media.ni_clock'), divider: true, available: false })
      ParitySettingsRow({ title: '从学习通导入课表', subtitle: '替换本地课表',
        icon: $r('app.media.ni_study'), divider: true, available: !this.busy && this.onLearningImport !== undefined,
        action: () => { this.confirmLearning = true } })
      ParitySettingsRow({ title: '从教务网页导入课表', icon: $r('app.media.ni_study'), available: !this.busy && !this.logoutPending,
        divider: true, action: () => this.openPortal() })
      ParitySettingsRow({ title: '课表同步设置', icon: $r('app.media.ni_calendar'), divider: true, action: () => this.go('teaching_sync') })
      ParitySettingsRow({ title: '课程表洞察', subtitle: '课程异动 · 课表统计',
        icon: $r('app.media.ni_calendar'), action: () => this.go('insights') })
    }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_surface'))
    if (this.confirmLearning) {
      this.hint('用学习通课表覆盖本地课表？当前课表会被覆盖，无法恢复。')
      Row({ space: 8 }) {
        Button('取消').height(43).layoutWeight(1).onClick(() => { this.confirmLearning = false })
        Button('确认导入').height(43).layoutWeight(1).onClick(() => this.execute('learning'))
      }.width('100%')
    }
  }

  @Builder
  private appearanceChoice(mode: string, label: string) {
    Row({ space: 4 }) {
      Radio({ value: mode, group: 'nishiAppearance' }).checked(this.theme === mode)
        .width(46).height(46).enabled(!this.busy).accessibilityText(label)
        .onChange((selected: boolean) => { if (selected && !this.busy) this.applyTheme(mode) })
      Text(label).fontSize(14).fontWeight(this.theme === mode ? FontWeight.Bold : FontWeight.Medium)
        .fontColor(this.theme === mode ? $r('app.color.nishi_accent') : $r('app.color.nishi_text'))
        .layoutWeight(1).accessibilityLevel('no')
    }.width('100%').constraintSize({ minHeight: 48 }).borderRadius(12).enabled(!this.busy)
      .onClick(() => { if (!this.busy && this.theme !== mode) this.applyTheme(mode) })
      .backgroundColor(this.theme === mode ? $r('app.color.nishi_accent_soft') : $r('app.color.nishi_surface'))
  }

  @Builder
  private appDetail() {
    Column() {
      ParitySettingsRow({ title: '外观', subtitle: this.theme === 'dark' ? '深色' : this.theme === 'light' ? '浅色' : '跟随系统',
        divider: true, icon: $r('app.media.ni_services'), action: () => { this.themeChoices = !this.themeChoices } })
      if (this.themeChoices) {
        Column({ space: 6 }) {
          this.appearanceChoice('system', '跟随系统')
          this.appearanceChoice('light', '浅色')
          this.appearanceChoice('dark', '深色')
        }.width('100%').padding(10)
      }
      ParitySettingsRow({ title: '欢迎与初次设置', subtitle: '账户连接、课表偏好', divider: true,
        icon: $r('app.media.ni_profile'), available: this.onWelcome !== undefined, action: () => {
          if (this.onWelcome !== undefined) this.onWelcome()
        } })
      ParitySettingsRow({ title: '高级设置', icon: $r('app.media.ni_services'), action: () => this.go('advanced') })
    }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_surface'))
  }

  @Builder
  private subdividedContent() {
    if (this.page === 'account') { this.accountDetail() }
    else if (this.page === 'personal') { this.personalDetail() }
    else if (this.page === 'services') { this.serviceList() }
    else if (this.page === 'teaching') { this.teachingDetail() }
    else if (this.page === 'sync') { this.syncDetail() }
    else if (this.page === 'app') { this.appDetail() }
    else if (this.page === 'teaching_sync') {
      Column() {
        this.profileRow('学习通账号', this.learningConnected ? '已连接' : '未设置')
        this.profileRow('手动同步来源', this.teachingConnected ? '教务直连' : '登录教务后使用直连')
        this.profileRow('备用导入方式', '教务网页导入')
        this.profileRow('教务系统地址', 'jwgl.zznu.edu.cn')
      }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_surface'))
      this.hint('当前学校适配引擎固定连接郑州师范学院教务系统。')
    } else if (this.page === 'water' || this.page === 'wash') {
      ServiceLoginCard({ kind: this.page, showHeading: false })
    } else if (this.page === 'xuexitong' || this.page === 'pocket') {
      Column() {
        this.profileRow('账户状态', this.page === 'xuexitong' && this.learningConnected ? '已登录' : '未设置')
        if (this.onService !== undefined) {
          ParitySettingsRow({ title: '登录' + this.title(), icon: $r('app.media.ni_profile'), action: () => {
            if (this.onService !== undefined) this.onService(this.page)
          } })
        }
      }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_surface'))
      if (this.onService === undefined) this.hint('当前版本暂未接通' + this.title() + '登录。')
    } else if (this.page === 'advanced') {
      Column() {
        ParitySettingsRow({ title: '教务连接设置', subtitle: '地址与数据来源', icon: $r('app.media.ni_study'),
          action: () => this.go('teaching_sync') })
      }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_surface'))
      this.hint('连接设置与同步与数据使用同一份配置')
    } else if (this.page === 'about') {
      Column({ space: 8 }) {
        Image($r('app.media.app_icon')).width(70).height(70).borderRadius(18)
          .accessibilityText('泥石图标')
        Text('泥石').fontSize(22).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_text'))
        Text(this.versionName === '' ? '版本信息暂不可用' : '版本 ' + this.versionName).fontSize(13).fontColor($r('app.color.nishi_muted'))
      }.width('100%').padding(10)
      Column() {
        ParitySettingsRow({ title: '检查更新', icon: $r('app.media.ni_clock'), divider: true,
          available: this.onUpdateCheck !== undefined, action: () => this.checkUpdate() })
        ParitySettingsRow({ title: '开源许可', icon: $r('app.media.ni_notes'), action: () => this.go('licenses') })
      }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_surface'))
      this.hint('泥石为非官方应用。课表数据来自新版正方教务系统，服务数据以官方平台为准。')
    } else if (this.page === 'licenses') {
      Text($r('app.string.nishi_mit_license')).fontSize(12).lineHeight(19).fontColor($r('app.color.nishi_muted'))
        .copyOption(CopyOptions.InApp)
    } else {
      this.hint('当前版本暂无课程表洞察数据')
    }
  }

  @Builder
  private teachingSheet() {
    TeachingLoginScreen({ firstRun: false, modalBack: this.nativeFormBack,
      onDone: () => { this.nativeForm = false; this.status = '教务数据已更新' },
      onClose: () => { if (!this.nativeFormBusy) this.nativeForm = false },
      onPortal: (open: boolean) => { this.nativeFormPortal = open },
      onActivity: (active: boolean) => { this.nativeFormBusy = active } })
  }

  build() {
    Column() {
      if (this.showWeb) {
        AcademicPortal({ scope: 'schedule', year: this.year, semester: this.term, onClose: () => this.closePortal(),
          onScheduleResponse: (raw: string, year: number, term: number) => this.inPortalResult(raw, year, term) })
      } else if (this.page === 'schedule') {
        SchedulePreferences({ initialSection: this.scheduleSection, onBack: () => this.pop() })
      } else {
        Scroll(this.scrollController) {
          Column({ space: 10 }) {
            if (this.page === 'home') {
              this.profileHome()
            } else {
              ParityPageTitle({ title: this.title(), canBack: true, back: () => this.goBack() })
              this.subdividedContent()
            }
            if (this.status !== '') this.hint(this.status)
          }.width('100%').constraintSize({ maxWidth: 680 }).alignItems(HorizontalAlign.Start)
            .padding({ left: 16, right: 16, top: this.page === 'home' ? 44 : 8, bottom: 22 })
        }.width('100%').layoutWeight(1).scrollBar(BarState.Off)
      }
    }.width('100%').height('100%').backgroundColor(this.page === 'home' ? $r('app.color.nishi_ios_canvas') : $r('app.color.nishi_bg'))
      .bindSheet(this.nativeForm, this.teachingSheet(), {
        height: SheetSize.LARGE, backgroundColor: $r('app.color.nishi_ios_canvas'), dragBar: true, showClose: false,
        shouldDismiss: (action: SheetDismiss) => {
          if (this.nativeFormBusy) return
          if (this.nativeFormPortal) this.nativeFormBack++
          else action.dismiss()
        },
        onDisappear: () => { this.nativeForm = false; this.nativeFormPortal = false; this.nativeFormBusy = false }
      })
  }
}
