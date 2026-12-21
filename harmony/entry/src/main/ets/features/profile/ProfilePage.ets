import { common } from '@kit.AbilityKit'
import { TeachingLoginScreen } from './TeachingLoginScreen'
import { signOutTeaching } from '../teaching/TeachingActions'
import { ServicesPage } from '../services/ServicesPage'
import { clearElectricityCache } from '../services/ServiceSession'
import { SchedulePreferences } from '../schedule/SchedulePreferences'
import { Course, ScheduleData } from '../schedule/ScheduleModel'
import { readSchedule } from '../schedule/ScheduleStore'
import { AcademicData } from '../study/AcademicData'
import { AcademicBook, clearImports } from '../study/AcademicBook'
import { DEMO_OWNER, readAcademics, saveAcademics } from '../study/AcademicStore'
import { xuexitongSignOut } from '../study/XuexitongSession'
import { ParityPageTitle } from './ParitySettings'
import { saveAppearance } from './ProfilePreferences'
import { iosDormLabel } from '../../ui/ios/IOSHomeModel'
import { IOSProfileHome } from '../../ui/ios/IOSProfileHome'
import { IOSSettingRow } from '../../ui/ios/IOSVisuals'
import { ProfileAvatar } from './ProfileAvatar'
import { AvatarEditor } from './AvatarEditor'
import {
  clearProfileAvatar, loadProfileAvatar, profileAvatarOwner, profileAvatarUri
} from './AvatarStore'

/** The navigation stack and credential sheets follow ProfileEntryView.swift. */
@Component
export struct ProfilePage {
  @Prop @Watch('routeChanged') destination: string = ''
  @Prop active: boolean = true
  @StorageProp('nishiProfileBack') @Watch('goBack') backSignal: number = 0
  @StorageProp('nishiProfileOpen') @Watch('routeChanged') openSignal: number = 0
  @StorageProp('nishiProfileReselect') @Watch('returnHome') reselectSignal: number = 0
  @StorageProp('nishiSchedulePreferencesActive') schedulePreferencesActive: boolean = false
  @StorageProp('nishiTeachingConnected') teachingConnected: boolean = false
  @StorageProp('nishiScheduleRevision') @Watch('refreshSummary') scheduleRevision: number = 0
  @StorageProp('nishiAcademicRevision') @Watch('refreshSummary') academicRevision: number = 0
  @StorageProp('nishiLearningLogoutPending') learningPending: boolean = false
  @StorageProp('nishiXuexitongConnected') learningConnected: boolean = false
  @StorageProp('nishiXuexitongIdentity') @Watch('refreshSummary') learningOwner: string = ''
  @StorageProp('nishiXuexitongAccount') learningAccount: string = ''
  @StorageProp('nishiLearningName') learningName: string = ''
  @StorageProp('nishiLearningClass') learningClass: string = ''
  @StorageProp('nishiStudentName') studentName: string = ''
  @StorageProp('nishiStudentId') studentId: string = ''
  @StorageProp('nishiStudentMajor') studentMajor: string = ''
  @StorageProp('nishiStudentGrade') studentGrade: string = ''
  @StorageProp('nishiStudentDepartment') studentDepartment: string = ''
  @StorageProp('nishiStudentClass') studentClass: string = ''
  @StorageProp('nishiAppAppearance') theme: string = 'system'
  @StorageProp('nishiVersionName') versionName: string = ''
  @StorageProp('nishiTeachingIdentity') @Watch('refreshSummary') teachingOwner: string = ''
  @StorageProp('nishiTeachingLogoutPending') logoutPending: boolean = false
  @StorageProp('nishiDemoMode') demo: boolean = false
  @StorageProp('nishiDemoCacheCleared') demoCleared: boolean = false
  @StorageProp('nishiElectricityRoom') roomName: string = ''
  @StorageProp('nishiElectricityRemaining') remaining: number = 0
  @StorageProp('nishiElectricityUpdatedAt') powerUpdated: number = 0
  @StorageProp('nishiWaterConnected') waterConnected: boolean = false
  @StorageProp('nishiWashConnected') washConnected: boolean = false
  @StorageProp('nishiServiceEditing') @Watch('publishEditing') serviceEditing: boolean = false
  onWelcome: (() => void) | undefined = undefined
  onPocket: (() => void) | undefined = undefined
  onDemo: (enabled: boolean) => void = () => {}
  onUpdateCheck: (() => Promise<string>) | undefined = undefined
  @State private pages: string[] = ['home']
  @State private page: string = 'home'
  @State private scheduleSection: string = ''
  @State private status: string = ''
  @State private updateSummary: string = ''
  @State private checking: boolean = false
  @State @Watch('publishEditing') private busy: boolean = false
  @State private compact: boolean = false
  @State private courseCount: number = 0
  @State private termCount: number = 0
  @State private noticeCount: number = 0
  @State @Watch('syncSheet') private nativeForm: boolean = false
  @State @Watch('syncSheet') private avatarOpen: boolean = false
  @State @Watch('publishEditing') private avatarBusy: boolean = false
  @State private profileSheet: boolean = false
  @State private avatarFile: string = ''
  @State private avatarSource: string = ''
  private avatarTicket: number = 0
  @State private learningForm: boolean = false
  @State private nativeFormBusy: boolean = false
  @State private nativeFormPortal: boolean = false
  @State private nativeFormBack: number = 0
  private ticket: number = 0
  private summaryTicket: number = 0
  private alive: boolean = false
  private homeOffset: number = 0
  private scrollMounted: boolean = false
  private scrollController: Scroller = new Scroller()

  aboutToAppear(): void {
    this.alive = true
    this.routeChanged()
    this.refreshSummary()
    this.refreshAvatar()
  }

  aboutToDisappear(): void {
    this.alive = false
    this.ticket++
    this.summaryTicket++
    this.avatarTicket++
    AppStorage.setOrCreate<boolean>('nishiProfileNested', false)
    AppStorage.setOrCreate<boolean>('nishiProfileEditing', false)
  }

  private campusDetail(): boolean {
    return this.page === 'water' || this.page === 'wash' || this.page === 'electricity'
  }

  /** Page kept underneath a schedule or campus cover so that cover does not blank the previous screen. */
  private surfacePage(): string {
    if ((this.page === 'schedule' || this.campusDetail()) && this.pages.length > 1) {
      return this.pages[this.pages.length - 2]
    }
    return this.page === 'schedule' ? 'home' : this.page
  }

  private publishEditing(): void {
    AppStorage.setOrCreate<boolean>('nishiProfileEditing', this.alive &&
      (this.busy || this.nativeForm || this.avatarOpen || this.avatarBusy ||
        (this.campusDetail() && this.serviceEditing)))
  }

  /** One sheet host: two bindSheet calls on the same node close the first sheet immediately. */
  private syncSheet(): void {
    this.profileSheet = this.avatarOpen || this.nativeForm
    this.publishEditing()
  }

  private avatarOwner(): string {
    return profileAvatarOwner(this.demo, this.teachingOwner, this.learningOwner)
  }

  private async refreshAvatar(): Promise<void> {
    const ctx = this.getUIContext().getHostContext()
    if (!ctx || !this.alive) return
    const ticket: number = ++this.avatarTicket
    const owner: string = this.avatarOwner()
    if (owner === 'demo') {
      if (this.avatarFile !== '' && this.avatarFile.indexOf('nishi-avatar-demo') === 0) {
        this.avatarSource = profileAvatarUri(ctx, this.avatarFile)
      } else {
        this.avatarFile = ''
        this.avatarSource = ''
      }
      return
    }
    try {
      const fileName: string = await loadProfileAvatar(ctx, owner)
      if (!this.alive || ticket !== this.avatarTicket) return
      this.avatarFile = fileName
      this.avatarSource = fileName === '' ? '' : profileAvatarUri(ctx, fileName)
    } catch {
      if (this.alive && ticket === this.avatarTicket) {
        this.avatarFile = ''
        this.avatarSource = ''
      }
    }
  }

  private async restoreAvatar(): Promise<void> {
    const ctx = this.getUIContext().getHostContext()
    if (!ctx) return
    const owner: string = this.avatarOwner()
    try {
      if (owner !== 'demo') await clearProfileAvatar(ctx, owner)
      this.avatarFile = ''
      this.avatarSource = ''
      this.avatarOpen = false
    } catch {
      this.status = '未能恢复默认头像'
    }
  }

  private avatarSaved(fileName: string): void {
    const ctx = this.getUIContext().getHostContext()
    this.avatarFile = fileName
    this.avatarSource = ctx && fileName !== '' ? profileAvatarUri(ctx, fileName) : ''
    this.avatarOpen = false
  }

  private returnHome(): void {
    if (!this.alive) return
    if (this.nativeForm || this.avatarOpen || this.avatarBusy) return
    this.pages = ['home']
    this.page = 'home'
    this.status = ''
    this.compact = false
    this.homeOffset = 0
    AppStorage.setOrCreate<boolean>('nishiProfileNested', false)
    if (this.scrollMounted) this.scrollController.scrollEdge(Edge.Top)
  }

  private async refreshSummary(): Promise<void> {
    this.refreshAvatar()
    if (!this.alive) return
    const ctx = this.getUIContext().getHostContext()
    if (!ctx) return
    const ticket = ++this.summaryTicket
    const academics = this.demo ? DEMO_OWNER : this.teachingOwner
    const notices = this.demo ? DEMO_OWNER : this.learningOwner
    try {
      const schedule: ScheduleData = await readSchedule(ctx)
      const book = await readAcademics(ctx, academics)
      const learning = notices === academics ? book : await readAcademics(ctx, notices)
      if (!this.alive || ticket !== this.summaryTicket) return
      this.courseCount = schedule.courses.filter((row: Course) => row.source !== 'manual').length
      this.termCount = book.sets.filter((data: AcademicData) => data.kind === 'grades').length
      this.noticeCount = learning.sets.find((data: AcademicData) => data.kind === 'notices')?.rows.length ?? 0
    } catch {
      if (this.alive && ticket === this.summaryTicket) this.status = '未能读取本地数据，原有记录已保留'
    }
  }

  private routeChanged(): void {
    this.pages = ['home']
    this.page = 'home'
    AppStorage.setOrCreate<boolean>('nishiProfileNested', false)
    if (this.destination !== '' && this.destination !== 'home') this.go(this.destination)
  }

  private go(next: string): void {
    if (next === this.page || this.busy) return
    if (this.page === 'home' && this.scrollMounted) this.homeOffset = this.scrollController.currentOffset()?.yOffset ?? 0
    this.getUIContext().animateTo({ duration: 280, curve: Curve.FastOutSlowIn }, () => {
      this.pages = this.pages.concat([next])
      this.page = next
      this.status = ''
      this.compact = false
    })
    AppStorage.setOrCreate<boolean>('nishiProfileNested', true)
    if (this.scrollMounted) this.scrollController.scrollEdge(Edge.Top)
  }

  private goBack(): void {
    if (this.busy) return
    if (this.avatarOpen) {
      if (!this.avatarBusy) this.avatarOpen = false
      return
    }
    if (this.nativeForm) {
      if (this.nativeFormBusy) return
      if (this.nativeFormPortal) this.nativeFormBack++
      else this.nativeForm = false
      return
    }
    if (this.campusDetail() && this.serviceEditing) {
      AppStorage.setOrCreate<number>('nishiServiceBack', (AppStorage.get<number>('nishiServiceBack') ?? 0) + 1)
      return
    }
    if (this.page === 'schedule' && this.schedulePreferencesActive) {
      const previous = AppStorage.get<number>('nishiSchedulePreferenceBack') ?? 0
      AppStorage.setOrCreate<number>('nishiSchedulePreferenceBack', previous + 1)
      return
    }
    this.pop()
  }

  private pop(): void {
    this.getUIContext().animateTo({ duration: 280, curve: Curve.FastOutSlowIn }, () => {
      if (this.pages.length > 1) this.pages = this.pages.slice(0, -1)
      this.page = this.pages[this.pages.length - 1]
      this.status = ''
      AppStorage.setOrCreate<boolean>('nishiProfileNested', this.page !== 'home')
    })
    this.publishEditing()
    if (this.page === 'home') {
      setTimeout(() => {
        if (this.alive && this.active && this.page === 'home') {
          this.scrollController.scrollTo({ xOffset: 0, yOffset: this.homeOffset, animation: false })
        }
      }, 0)
    }
  }

  private title(): string {
    switch (this.page) {
      case 'account': return '学籍与账号'
      case 'teaching': return '教务系统'
      case 'services': return '宿舍与校园服务'
      case 'water': return '喝水'
      case 'wash': return '洗衣'
      case 'electricity': return '宿舍电费'
      case 'xuexitong': return '学习通'
      case 'about': return '关于泥石'
      case 'licenses': return '开源许可'
      default: return '我的'
    }
  }

  private openProfileHome(target: string): void {
    if (target === 'pocket' && this.onPocket !== undefined) {
      this.onPocket()
      return
    }
    if (target.startsWith('schedule:')) {
      this.scheduleSection = target === 'schedule:term' ? 'termSettings' :
        target === 'schedule:periods' ? 'periodSettings' : 'courseList'
      this.go('schedule')
    } else {
      this.go(target)
    }
  }

  private presentLogin(learning: boolean): void {
    if (this.demo || this.busy || this.nativeForm) return
    this.status = ''
    this.learningForm = learning
    this.nativeForm = true
  }

  private async applyTheme(mode: string): Promise<void> {
    const ctx = this.getUIContext().getHostContext()
    if (!ctx || this.busy || mode === this.theme) return
    this.busy = true
    try {
      await saveAppearance(ctx, mode)
    } catch {
      if (this.alive) this.status = '外观设置未保存'
    } finally {
      this.busy = false
    }
  }

  private async checkUpdate(): Promise<void> {
    if (this.busy || this.checking || this.onUpdateCheck === undefined) return
    this.checking = true
    const ticket = ++this.ticket
    try {
      const result = this.demo ? '离线演示模式，退出后可检查更新' : await this.onUpdateCheck()
      if (this.alive && ticket === this.ticket) this.updateSummary = result
    } catch {
      if (this.alive && ticket === this.ticket) this.updateSummary = '暂时无法检查更新'
    } finally {
      this.checking = false
    }
  }

  private confirm(kind: string): void {
    const clear = kind === 'cache'
    const academic = kind === 'teaching'
    this.getUIContext().showAlertDialog({
      title: clear ? '清除本地缓存' : (academic ? '退出教务系统' : '退出学习通'),
      message: clear ? '课表和学期设置会保留。' : (academic ? '会清除本机保存的教务会话与成绩缓存。' :
        '会清除本机学习通课表和通知。自定义课程仍会保留。'),
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: { value: clear ? '清除' : '退出', fontColor: $r('app.color.nishi_ios_red'),
        action: () => { this.perform(kind) } }
    })
  }

  private async clearCache(ctx: common.Context): Promise<void> {
    const owners: string[] = this.demo ? [DEMO_OWNER] :
      (this.teachingOwner === this.learningOwner ? [this.teachingOwner] : [this.teachingOwner, this.learningOwner])
    for (const owner of owners) {
      if (owner === '') continue
      const old: AcademicBook = await readAcademics(ctx, owner)
      await saveAcademics(ctx, clearImports(old), owner)
    }
    if (!this.demo) clearElectricityCache()
    else AppStorage.setOrCreate<boolean>('nishiDemoCacheCleared', true)
    const revision = AppStorage.get<number>('nishiAcademicRevision') ?? 0
    AppStorage.setOrCreate<number>('nishiAcademicRevision', revision + 1)
  }

  private async perform(kind: string): Promise<void> {
    const ctx = this.getUIContext().getHostContext()
    if (!ctx || !this.alive || this.busy || (this.demo && kind !== 'cache')) return
    this.busy = true
    try {
      if (kind === 'cache') await this.clearCache(ctx)
      else if (kind === 'teaching') await signOutTeaching(ctx)
      else await xuexitongSignOut(ctx)
      if (!this.alive) return
      if (kind !== 'cache') this.pop()
      this.status = kind === 'cache' ? '已清除成绩、通知、异动和电费缓存' :
        (kind === 'teaching' ? '已退出教务系统' : '已退出学习通账号')
      this.refreshSummary()
    } catch {
      if (this.alive) this.status = '操作未完成，请稍后重试'
    } finally {
      this.busy = false
    }
  }

  @Builder
  private profileHome() {
    IOSProfileHome({ studentName: this.studentName || this.learningName, studentId: this.studentId,
      className: this.studentClass || this.learningClass, teachingConnected: this.teachingConnected || this.teachingOwner !== '',
      learningConnected: this.learningConnected, pocketReady: true, theme: this.theme,
      avatarSource: this.avatarSource, onAvatar: () => { this.avatarOpen = true },
      open: (target: string) => this.openProfileHome(target),
      updateReady: this.onUpdateCheck !== undefined && !this.checking, updating: this.checking, updateSummary: this.updateSummary,
      checkUpdate: () => { this.checkUpdate() }, clearCaches: () => this.confirm('cache'),
      changeTheme: (mode: string) => { this.applyTheme(mode) }, onDemo: this.onDemo })
  }

  @Builder
  private section(label: string) {
    Text(label).fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
      .width('100%').padding({ left: 16, top: 16 })
  }

  @Builder
  private hint(text: string) {
    Text(text).width('100%').fontSize(14).lineHeight(21)
      .fontColor($r('app.color.nishi_ios_secondary')).padding({ left: 16, right: 16 })
  }

  @Builder
  private divider() {
    Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 16 })
  }

  @Builder
  private profileRow(title: string, value: () => string) {
    Row({ space: 12 }) {
      Text(title).fontSize(16).fontColor($r('app.color.nishi_ios_ink'))
      Text(value()).fontSize(16).fontColor($r('app.color.nishi_ios_secondary')).layoutWeight(1).textAlign(TextAlign.End)
    }.width('100%').constraintSize({ minHeight: 44 }).padding({ left: 16, right: 16, top: 6, bottom: 6 })
  }

  @Builder
  private actionRow(title: string, action: () => void, destructive: boolean = false) {
    Button({ type: ButtonType.Normal }) {
      Text(title).width('100%').fontSize(16).fontColor(destructive ? $r('app.color.nishi_ios_red') :
        $r('app.color.nishi_ios_accent')).textAlign(TextAlign.Start)
    }.width('100%').constraintSize({ minHeight: 44 }).backgroundColor(Color.Transparent)
      .padding({ left: 16, right: 16, top: 6, bottom: 6 }).enabled(!this.busy).onClick(() => action())
  }

  private name(): string {
    if (this.demo) return '演示同学'
    return this.studentName || this.learningName || '未登录'
  }

  @Builder
  private accountDetail() {
    Row({ space: 14 }) {
      ProfileAvatar({ source: this.avatarSource, avatarSize: 60, onTap: () => { this.avatarOpen = true } })
      Column({ space: 4 }) {
        Text(this.name()).fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
        Text(this.demo ? '离线演示账号' : this.studentClass || this.learningClass || '尚未同步班级信息')
          .fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
    }.width('100%').padding(16).borderRadius(11).backgroundColor($r('app.color.nishi_ios_card'))
    this.section('学籍信息')
    Column() {
      if (!this.demo && this.studentId !== '') this.profileRow('学号', () => this.studentId)
      if (!this.demo && this.studentDepartment !== '') this.profileRow('学院', () => this.studentDepartment)
      if (!this.demo && this.studentMajor !== '') this.profileRow('专业', () => this.studentMajor)
      if (!this.demo && this.studentGrade !== '') this.profileRow('年级', () => this.studentGrade)
      if (!this.demo && (this.studentClass || this.learningClass)) this.profileRow('班级', () => this.studentClass || this.learningClass)
      if (this.demo || (this.studentId === '' && this.studentDepartment === '')) {
        Column() { this.hint('登录教务系统后会自动导入学籍与专业班级信息。') }.padding({ top: 12, bottom: 12 })
      }
    }.width('100%').borderRadius(11).backgroundColor($r('app.color.nishi_ios_card'))
    this.section('快捷同步')
    Column() {
      if (this.demo) {
        this.actionRow('退出演示模式', () => this.onDemo(false))
      } else {
        this.actionRow('登录或同步教务系统', () => this.presentLogin(false))
        this.divider()
        this.actionRow('同步学习通课表与待办', () => this.presentLogin(true))
      }
    }.width('100%').borderRadius(11).backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private serviceList() {
    this.section('服务绑定与详情')
    Column() {
      IOSSettingRow({ title: '宿舍电费', caption: this.demo && !this.demoCleared ? '3号公寓 412 · 剩 42.6 度' :
        !this.demo && this.powerUpdated > 0 ? iosDormLabel(this.roomName) + ' · 剩 ' + this.remaining.toFixed(1) + ' 度' :
        '点击搜索楼栋并绑定寝室', icon: $r('app.media.nishi_ios_bolt'), iconTint: $r('app.color.nishi_ios_orange'),
        iconBack: $r('app.color.nishi_ios_orange_soft'), action: () => this.go('electricity') })
      this.divider()
      IOSSettingRow({ title: '校园饮水', caption: this.demo ? '离线演示' : this.waterConnected ? '已绑定饮水手机号' : '未绑定饮水手机号',
        icon: $r('app.media.nishi_ios_water'), iconTint: $r('app.color.nishi_ios_teal'),
        iconBack: $r('app.color.nishi_ios_teal_soft'), action: () => this.go('water') })
      this.divider()
      IOSSettingRow({ title: '校园洗衣', caption: this.demo ? '离线演示' : this.washConnected ? '已绑定海狸洗衣手机号' : '未绑定海狸洗衣手机号',
        icon: $r('app.media.nishi_ios_wash'), action: () => this.go('wash') })
    }.width('100%').borderRadius(11).backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private providerDetail(learning: boolean) {
    this.section('连接状态')
    Column() {
      this.profileRow('状态', () => this.demo ? '演示模式' : learning ? (this.learningPending ? '待完成退出' : this.learningConnected ? '已连接' : this.learningOwner ? '需要重新连接' : '未登录') :
        this.logoutPending ? '待完成退出' : this.teachingConnected ? '已登录' : this.teachingOwner !== '' ? '需要重新登录' : '未登录')
      if (learning) {
        if (!this.demo && this.learningAccount !== '') {
          this.divider()
          this.profileRow('绑定手机号', () => this.learningAccount)
        }
        this.divider()
        this.profileRow('通知与待办数', () => this.noticeCount + ' 条')
      } else {
        if (!this.demo && this.studentId !== '') {
          this.divider()
          this.profileRow('教务学号', () => this.studentId)
        }
        this.divider()
        this.profileRow('课表课程数', () => this.courseCount + ' 门')
        this.divider()
        this.profileRow('成绩学期数', () => this.termCount + ' 个学期')
      }
    }.width('100%').borderRadius(11).backgroundColor($r('app.color.nishi_ios_card'))
    Column() {
      if (this.demo) {
        Column() {
          this.hint(learning ? '当前处于离线演示模式，退出后可绑定个人学习通账号。' : '当前处于离线演示模式，退出后可登录教务系统。')
        }.padding({ top: 12, bottom: 12 })
      } else {
        if (learning ? !this.learningPending : !this.logoutPending) {
          this.actionRow(learning ? '同步学习通课表与通知' : '登录或重新同步教务', () => this.presentLogin(learning))
        }
        if (learning ? this.learningConnected || this.learningOwner !== '' : this.teachingConnected || this.teachingOwner !== '' || this.logoutPending) {
          this.divider()
          this.actionRow(learning ? '退出学习通' : '退出教务系统', () => this.confirm(learning ? 'learning' : 'teaching'), true)
        }
      }
    }.width('100%').margin({ top: 24 }).borderRadius(11).backgroundColor($r('app.color.nishi_ios_card'))
    if (!learning && !this.demo) this.hint('支持正方教务系统密码登录或快速重连，会自动同步课表、学籍与多学期成绩。')
  }

  @Builder
  private detail() {
    if (this.surfacePage() === 'account') this.accountDetail()
    else if (this.surfacePage() === 'services') this.serviceList()
    else if (this.surfacePage() === 'teaching') this.providerDetail(false)
    else if (this.surfacePage() === 'xuexitong') this.providerDetail(true)
    else if (this.surfacePage() === 'about') {
      Column({ space: 8 }) {
        Image($r('app.media.app_icon')).width(70).height(70).borderRadius(18).accessibilityText('泥石图标')
        Text('泥石').fontSize(22).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
        Text(this.versionName).fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
      }.width('100%').padding(10)
      Column() {
        if (!this.demo && this.onWelcome !== undefined) {
          this.actionRow('再看一遍引导', () => { if (this.onWelcome !== undefined) this.onWelcome() })
          this.divider()
        }
        this.actionRow('开源许可', () => this.go('licenses'))
      }.width('100%').borderRadius(11).backgroundColor($r('app.color.nishi_ios_card'))
      this.hint('泥石为非官方应用。课表数据来自新版正方教务系统，服务数据以官方平台为准。')
    } else if (this.surfacePage() === 'licenses') {
      Text($r('app.string.nishi_mit_license')).fontSize(12).lineHeight(19).fontColor($r('app.color.nishi_ios_secondary'))
        .copyOption(CopyOptions.InApp)
      Text('支付宝支付 SDK（@cashier_alipay/cashiersdk）隐私说明\nhttps://opendocs.alipay.com/common/02kiq3')
        .fontSize(13).fontColor($r('app.color.nishi_ios_secondary')).copyOption(CopyOptions.InApp)
    }
  }

  @Builder
  private avatarSheet() {
    AvatarEditor({ ownerKey: this.avatarOwner(),
      onBusy: (busy: boolean) => { this.avatarBusy = busy },
      onCancel: () => { if (!this.avatarBusy) this.avatarOpen = false },
      onSaved: (fileName: string) => this.avatarSaved(fileName),
      onRestore: () => { this.restoreAvatar() } })
  }

  @Builder
  private profileSheetBody() {
    if (this.avatarOpen) {
      this.avatarSheet()
    } else {
      this.teachingSheet()
    }
  }

  @Builder
  private teachingSheet() {
    TeachingLoginScreen({ firstRun: false, modalBack: this.nativeFormBack, learningOnly: this.learningForm,
      onDone: () => {
        this.nativeForm = false
        this.status = this.learningForm ? '学习通课表已同步' : '教务课表、学籍与成绩已更新'
        this.refreshSummary()
      },
      onClose: () => { if (!this.nativeFormBusy) this.nativeForm = false },
      onPortal: (open: boolean) => { this.nativeFormPortal = open },
      onActivity: (active: boolean) => { this.nativeFormBusy = active } })
  }

  /** System hierarchy push: enter from the trailing edge and leave back along it. */
  private hierarchySlide(): TransitionEffect {
    return TransitionEffect.asymmetric(
      TransitionEffect.move(TransitionEdge.END).combine(TransitionEffect.OPACITY),
      TransitionEffect.move(TransitionEdge.END).combine(TransitionEffect.OPACITY)
    ).animation({ duration: 280, curve: Curve.FastOutSlowIn })
  }

  build() {
    Stack() {
      Column() {
        Stack({ alignContent: Alignment.Top }) {
          Column() {
            Text('我的').width('100%').height(44).textAlign(TextAlign.Center).fontSize(17).fontWeight(600)
              .fontColor($r('app.color.nishi_ios_ink')).opacity(this.compact ? 1 : 0)
              .animation({ duration: 180, curve: Curve.EaseOut })
              .accessibilityLevel(this.compact ? 'yes' : 'no')
            if (this.compact) Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
          }.width('100%').height(44).backgroundColor($r('app.color.nishi_ios_canvas'))
            .opacity(this.surfacePage() === 'home' ? 1 : 0)
            .animation({ duration: 220, curve: Curve.EaseOut })
            .hitTestBehavior(this.surfacePage() === 'home' ? HitTestMode.Default : HitTestMode.None)
            .accessibilityLevel(this.surfacePage() === 'home' ? 'auto' : 'no-hide-descendants')
          if (this.page !== 'home' && this.page !== 'schedule') {
            ParityPageTitle({ title: this.title(), canBack: true, back: () => this.goBack() })
              .transition(this.hierarchySlide())
          }
        }.width('100%')
        Stack() {
          Scroll(this.scrollController) {
            Column() {
            if (this.surfacePage() === 'home') {
              Column({ space: 8 }) {
                this.profileHome()
                if (this.status !== '') this.hint(this.status)
              }.width('100%').constraintSize({ maxWidth: 680 }).alignItems(HorizontalAlign.Start)
                .padding({ left: 16, right: 16, bottom: 26 })
                .transition(TransitionEffect.asymmetric(
                  TransitionEffect.move(TransitionEdge.START).combine(TransitionEffect.OPACITY),
                  TransitionEffect.move(TransitionEdge.START).combine(TransitionEffect.OPACITY)
                ).animation({ duration: 280, curve: Curve.FastOutSlowIn }))
            } else {
              Column({ space: 8 }) {
                this.detail()
                if (this.status !== '') this.hint(this.status)
              }.width('100%').constraintSize({ maxWidth: 680 }).alignItems(HorizontalAlign.Start)
                .padding({ left: 16, right: 16, top: 10, bottom: 26 })
                .transition(TransitionEffect.asymmetric(
                  TransitionEffect.move(TransitionEdge.END).combine(TransitionEffect.OPACITY),
                  TransitionEffect.move(TransitionEdge.END).combine(TransitionEffect.OPACITY)
                ).animation({ duration: 280, curve: Curve.FastOutSlowIn }))
            }
            }.width('100%')
          }
          .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').height('100%').align(Alignment.Top).scrollBar(BarState.Off)
            .opacity(this.campusDetail() ? 0 : 1)
            .animation({ duration: 280, curve: Curve.FastOutSlowIn })
            .hitTestBehavior(this.campusDetail() ? HitTestMode.None : HitTestMode.Default)
            .onAppear(() => { this.scrollMounted = true }).onDisAppear(() => { this.scrollMounted = false })
            .onDidScroll(() => {
              if (this.page === 'home') this.compact = (this.scrollController.currentOffset()?.yOffset ?? 0) >= 34
            })
          if (this.campusDetail()) {
            Column() {
              ServicesPage({ destination: this.page, embedded: true, active: this.active })
            }.width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
              .transition(this.hierarchySlide())
          }
        }.width('100%').layoutWeight(1)
      }
      .width('100%').height('100%')
      .opacity(this.page === 'schedule' ? 0 : 1)
      .animation({ duration: 280, curve: Curve.FastOutSlowIn })
      .hitTestBehavior(this.page === 'schedule' ? HitTestMode.None : HitTestMode.Default)
      .accessibilityLevel(this.page === 'schedule' ? 'no-hide-descendants' : 'auto')
      if (this.page === 'schedule') {
        SchedulePreferences({ initialSection: this.scheduleSection, onBack: () => this.pop() })
          .width('100%').height('100%')
          .transition(TransitionEffect.asymmetric(
            TransitionEffect.move(TransitionEdge.END).combine(TransitionEffect.OPACITY),
            TransitionEffect.move(TransitionEdge.END).combine(TransitionEffect.OPACITY)
          ).animation({ duration: 280, curve: Curve.FastOutSlowIn }))
      }
    }.width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
      .bindSheet(this.profileSheet, this.profileSheetBody(), {
        height: SheetSize.LARGE, backgroundColor: $r('app.color.nishi_ios_canvas'), dragBar: true, showClose: false,
        shouldDismiss: (action: SheetDismiss) => {
          if (this.avatarOpen) {
            if (!this.avatarBusy) action.dismiss()
            return
          }
          if (this.nativeFormBusy) return
          if (this.nativeFormPortal) this.nativeFormBack++
          else action.dismiss()
        },
        onDisappear: () => {
          if (this.avatarOpen) {
            if (!this.avatarBusy) this.avatarOpen = false
            return
          }
          this.nativeForm = false
          this.nativeFormPortal = false
          this.nativeFormBusy = false
        }
      })
  }
}
