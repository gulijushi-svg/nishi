import { common } from '@kit.AbilityKit'
import { IOSIconBadge, IOSSectionHeader, IOSStatusPill } from '../../ui/ios/IOSVisuals'
import { AcademicPortal } from '../schedule/AcademicPortal'
import { Course, DAY_LABELS, ScheduleData, formatWeeks, periodLabel, slotRange } from '../schedule/ScheduleModel'
import { YearTerm, termOf } from '../schedule/ScheduleParity'
import { cacheVerifiedWebGrade, readTeachingAcademic, syncTeachingHub, teachingHelp } from '../teaching/TeachingActions'
import { readSchedule } from '../schedule/ScheduleStore'
import { ParityPageTitle, ParitySettingsRow } from '../profile/ParitySettings'
import { AcademicData, AcademicRecord, AcademicTerm, hasTerm, schoolClock, schoolTerm } from './AcademicData'
import { AcademicBook, findSet } from './AcademicBook'
import { DEMO_OWNER, readAcademics } from './AcademicStore'
import { AcademicTotals, academicTotals } from './AcademicParser'
import { academicTitle, recentTerms, schoolStatusMessage, termCaption, termChip } from './ParityRoutes'
import { CategoryCredit, creditCategories } from './LearningSummary'
import { saveStudyPdf } from './StudyPdf'

/** Mirrors GradesActivity and the independent Android LearningPage routes.
 * There is no pasted-data/import-preview, local grade editor or academic switching toolbar. */
@Component
export struct AcademicPanel {
  @Prop @Watch('hubScopeChanged') destination: string = 'grades'
  @Prop iosEmbedded: boolean = false
  @Prop @Watch('hubTermChanged') iosTerm: string = ''
  @Prop @Watch('hubRefresh') iosRefresh: number = 0
  @Prop @Watch('hubExport') iosExport: number = 0
  @Prop @Watch('hubBack') iosBack: number = 0
  @BuilderParam iosHeader: () => void = this.emptyHub
  onHubBusy: (busy: boolean) => void = () => {}
  onHubPortal: (open: boolean) => void = () => {}
  @StorageProp('nishiAcademicRevision') @Watch('cacheChanged') academicRevision: number = 0
  @StorageProp('nishiStudyReset') @Watch('scrollToStart') resetSignal: number = 0
  @StorageProp('nishiTeachingConnected') @Watch('connectedChanged') realConnected: boolean = false
  @StorageProp('nishiTeachingIdentity') @Watch('connectedChanged') realOwner: string = ''
  onClose: () => void = () => {}
  onTeachingLogin: () => void = () => {}
  loadAcademic: ((kind: string, term: AcademicTerm) => Promise<AcademicData>) | undefined = undefined
  // Only the original provider can supply block data and perform a confirmed
  // write; an unsupported build never substitutes a new URL or background action.
  loadBlock: ((block: number, term: AcademicTerm) => Promise<AcademicData>) | undefined = undefined
  selectBlock: ((record: AcademicRecord, term: AcademicTerm) => Promise<string>) | undefined = undefined
  @State private term: AcademicTerm = schoolTerm()
  @State private terms: AcademicTerm[] = []
  @State @Watch('updateCategories') private snapshot: AcademicData = new AcademicData()
  @State private categories: CategoryCredit[] = []
  @State private gradeQuery: string = ''
  @State private temporary: boolean = false
  @State private exporting: boolean = false
  @State private scheduleExists: boolean = false
  @State private status: string = ''
  @State private failed: boolean = false
  @State @Watch('reportBusy') private busy: boolean = false
  @State @Watch('reportPortal') private portal: boolean = false
  @State private selectedBlock: number = 0
  @State private pendingBlock: AcademicRecord | undefined = undefined
  private loadedHub: string = ''
  private cacheTicket: number = 0
  private generation: number = 0
  private mounted: boolean = false
  private scrollController: Scroller = new Scroller()

  @Builder
  private emptyHub() { Blank().height(0) }

  private decodedHubTerm(): AcademicTerm | undefined {
    const parts: string[] = this.iosTerm.split(':')
    if (parts.length !== 2 || !/^\d{4}$/.test(parts[0]) || !/^[123]$/.test(parts[1])) return undefined
    const year: number = Number(parts[0])
    if (year < 1900 || year > 2200) return undefined
    return new AcademicTerm(year, Number(parts[1]))
  }

  private hubTermChanged(): void {
    if (!this.iosEmbedded || !this.mounted) return
    const next: AcademicTerm | undefined = this.decodedHubTerm()
    if (next !== undefined) this.changeTerm(next)
  }

  private hubScopeChanged(): void {
    if (!this.iosEmbedded || !this.mounted) return
    // These sections share one request for the selected term. Switching segments should
    // only project the appropriate cache, without cancelling its loading state or errors.
    if (this.loadAcademic === undefined && !this.temporary) {
      this.snapshot = new AcademicData()
      this.cacheChanged()
      return
    }
    this.connectedChanged()
  }

  private hubRefresh(): void {
    if (this.iosEmbedded && this.mounted) this.refreshTerm()
  }

  private hubExport(): void {
    if (this.iosEmbedded && this.mounted) this.saveVisibleGrades()
  }

  private hubBack(): void {
    if (this.iosEmbedded && this.portal) this.portal = false
  }

  private scrollToStart(): void {
    if (this.mounted && this.iosEmbedded && !this.portal && (this.scrollController.currentOffset()?.yOffset ?? 0) > 0) {
      this.scrollController.scrollEdge(Edge.Top)
    }
  }

  private reportBusy(): void {
    if (this.iosEmbedded && this.mounted) this.onHubBusy(this.busy)
  }

  private reportPortal(): void {
    if (this.iosEmbedded && this.mounted) this.onHubPortal(this.portal)
  }

  @StorageProp('nishiDemoMode') demo: boolean = false
  private schoolAccount(): string { return this.demo ? DEMO_OWNER : this.realOwner }
  private connected(): boolean { return !this.demo && this.realConnected }

  aboutToAppear(): void {
    this.mounted = true
    if (this.iosEmbedded) {
      const next: AcademicTerm | undefined = this.decodedHubTerm()
      if (next !== undefined) this.term = next
    }
    this.initialize()
  }

  aboutToDisappear(): void {
    this.mounted = false
    this.generation++
  }

  private connectedChanged(): void {
    if (!this.mounted) return
    this.loadedHub = ''
    this.gradeQuery = ''
    this.snapshot = new AcademicData()
    this.temporary = false
    this.portal = false
    this.pendingBlock = undefined
    this.busy = false
    this.initialize()
  }

  private async cacheChanged(): Promise<void> {
    if (!this.mounted || !this.iosEmbedded || this.temporary) return
    const owner = this.schoolAccount()
    const term = this.term
    const scope = this.destination
    const ticket = ++this.cacheTicket
    const ctx = this.getUIContext().getHostContext()
    if (!ctx || !owner) return
    try {
      const book = await readAcademics(ctx, owner)
      if (ticket !== this.cacheTicket || !this.mounted || this.schoolAccount() !== owner ||
        !this.sameTerm(term) || scope !== this.destination || this.temporary) return
      this.snapshot = findSet(book, scope, term) ?? new AcademicData()
    } catch { /* Keep the last complete view if a disk read fails. */ }
  }

  private async initialize(): Promise<void> {
    const ticket: number = ++this.generation
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    this.status = ''
    this.failed = false
    this.terms = recentTerms(schoolTerm(), this.term, [])
    if (ctx === undefined) return
    try {
      if (this.destination === 'export') {
        const schedule: ScheduleData = await readSchedule(ctx)
        if (this.mounted && this.generation === ticket) this.scheduleExists = schedule.courses.some((row: Course): boolean => !row.hidden)
        return
      }
      if (this.destination === 'blocks') return
      const cache: AcademicBook = await readAcademics(ctx, this.schoolAccount())
      if (!this.mounted || ticket !== this.generation) return
      this.terms = recentTerms(schoolTerm(), this.term,
        cache.sets.filter((data: AcademicData): boolean => data.kind === 'grades')
          .map((data: AcademicData): AcademicTerm => new AcademicTerm(data.year, data.semester)))
      this.snapshot = findSet(cache, this.destination, this.term) ?? new AcademicData()
    } catch {
      if (!this.mounted || ticket !== this.generation) return
      this.failed = true
      this.status = '无法读取本地缓存，未改动原有记录'
    }
    if (!this.mounted || ticket !== this.generation) return
    if (!this.connected()) { this.loadedHub = ''; return }
    if (this.iosEmbedded && this.loadAcademic === undefined) {
      const key = this.schoolAccount() + ':' + this.term.year + ':' + this.term.semester
      if (this.loadedHub === key) return
      this.loadedHub = key
    }
    this.refreshTerm(false)
  }

  private sameTerm(other: AcademicTerm): boolean {
    return this.term.year === other.year && this.term.semester === other.semester
  }

  private changeTerm(next: AcademicTerm): void {
    if (this.sameTerm(next)) return
    this.term = next
    this.gradeQuery = ''
    this.temporary = false
    this.snapshot = new AcademicData()
    this.pendingBlock = undefined
    this.busy = false
    this.initialize()
    this.scrollController.scrollEdge(Edge.Top)
  }

  private async refreshTerm(manual: boolean = true): Promise<void> {
    if (this.demo) { this.initialize(); return }
    if (this.busy) return
    if (!this.connected()) {
      this.status = '请先登录教务系统'
      this.failed = true
      return
    }
    const ticket: number = ++this.generation
    const term: AcademicTerm = this.term
    const scope: string = this.destination
    this.busy = true
    this.failed = false
    this.status = ''
    try {
      const ctx: common.Context | undefined = this.getUIContext().getHostContext()
      if (ctx === undefined) throw new Error('SESSION_REQUIRED')
      if (this.iosEmbedded && this.loadAcademic === undefined) {
        const owner = this.schoolAccount()
        const failed = await syncTeachingHub(ctx, term, manual, (): boolean =>
          this.mounted && this.connected() && this.schoolAccount() === owner && this.sameTerm(term))
        if (!this.mounted || this.generation !== ticket) return
        this.temporary = false
        await this.cacheChanged()
        if (this.mounted && this.generation === ticket && failed.length > 0 && (manual || this.snapshot.rows.length === 0)) {
          this.failed = true
          this.status = failed.join('、') + '暂时无法更新，请稍后重试'
        }
        return
      }
      const result: AcademicData = this.loadAcademic === undefined ? await readTeachingAcademic(ctx, scope, term) :
        await this.loadAcademic(scope, term)
      await this.acceptResult(result, scope, term, ticket)
    } catch (error) {
      if (!this.mounted || this.generation !== ticket) return
      this.failed = true
      this.status = error instanceof Error ? teachingHelp(error.message) : '读取失败，请稍后重试'
    } finally {
      if (this.mounted && this.generation === ticket) this.busy = false
    }
  }

  private async acceptResult(data: AcademicData, scope: string, term: AcademicTerm, ticket: number): Promise<void> {
    if (data.kind !== scope || (hasTerm(scope) && (data.year !== term.year || data.semester !== term.semester))) {
      throw new Error('TERM_MISMATCH')
    }
    if (!this.mounted || this.generation !== ticket) return
    this.snapshot = data
    this.temporary = false
  }

  private async portalResult(data: AcademicData, provenStudent: string): Promise<void> {
    this.portal = false
    this.busy = false
    const ticket: number = ++this.generation
    const term: AcademicTerm = this.term
    if (data.kind !== 'grades' || data.year !== term.year || data.semester !== term.semester) {
      this.status = '教务返回的学期与所选学期不同，未替换原记录'
      this.failed = true
      return
    }
    if (!this.mounted || this.generation !== ticket) return
    this.snapshot = data
    this.temporary = true
    this.failed = false
    this.status = ''
    const localStudent: string = AppStorage.get<string>('nishiStudentId') ?? ''
    const owner: string = this.schoolAccount()
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    // Account proof must come from the same grade response, not from Web login
    // titles or an identity entered in a separate local form.
    if (provenStudent === '' || localStudent !== provenStudent || owner === '' || ctx === undefined) return
    try {
      const saved: boolean = await cacheVerifiedWebGrade(ctx, data, owner, provenStudent)
      if (this.mounted && this.generation === ticket && saved) this.temporary = false
    } catch {
      if (this.mounted && this.generation === ticket) this.status = '成绩未能写入本地缓存，仍可在本页导出'
    }
  }

  private async loadChosenBlock(block: number): Promise<void> {
    if (this.busy || !this.connected() || this.loadBlock === undefined) return
    const ticket: number = ++this.generation
    const term: AcademicTerm = this.term
    this.selectedBlock = block
    this.snapshot = new AcademicData()
    this.busy = true
    this.failed = false
    this.status = ''
    try {
      await this.acceptResult(await this.loadBlock(block, term), 'blocks', term, ticket)
    } catch (error) {
      if (!this.mounted || this.generation !== ticket) return
      this.failed = true
      this.status = error instanceof Error ? schoolStatusMessage(error) : '读取板块课失败'
    } finally {
      if (this.mounted && this.generation === ticket) this.busy = false
    }
  }

  private async submitBlock(): Promise<void> {
    const row: AcademicRecord | undefined = this.pendingBlock
    if (row === undefined || this.selectBlock === undefined || !this.connected() || this.busy) return
    this.pendingBlock = undefined
    this.busy = true
    this.failed = false
    this.status = ''
    const ticket: number = ++this.generation
    try {
      const message: string = await this.selectBlock(row, this.term)
      if (!this.mounted || ticket !== this.generation) return
      this.status = message
    } catch {
      if (!this.mounted || ticket !== this.generation) return
      this.failed = true
      this.status = '未确认选课结果，请先到教务系统核对，不要重复提交。'
    } finally {
      if (this.mounted && ticket === this.generation) this.busy = false
    }
  }

  private reportRows(snapshot: AcademicData): string[] {
    const totals: AcademicTotals = academicTotals(snapshot.rows)
    const rows: string[] = ['GPA ' + totals.gpa + '    学分 ' + totals.credits.toFixed(1)]
    snapshot.rows.forEach((row: AcademicRecord) => {
      rows.push(row.title + '    ' + (row.grade || '—') + '    绩点 ' + (row.point || '—'))
      const details: string = [row.owner, row.credit === '' ? '' : row.credit + ' 学分']
        .filter((part: string): boolean => part !== '').join('  ')
      if (details !== '') rows.push('    ' + details)
    })
    return rows
  }

  private async saveVisibleGrades(): Promise<void> {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined || this.exporting || this.busy) return
    this.exporting = true
    const term: AcademicTerm = this.term
    const owner: string = this.schoolAccount()
    const ticket: number = this.generation
    try {
      const data: AcademicData | undefined = this.destination === 'grades' ? this.snapshot :
        findSet(await readAcademics(ctx, owner), 'grades', term)
      if (!data || !data.rows.length || data.kind !== 'grades' || data.year !== term.year || data.semester !== term.semester ||
        !this.mounted || this.generation !== ticket || this.schoolAccount() !== owner || !this.sameTerm(term)) return
      const okay: boolean = await saveStudyPdf(ctx, '泥石 · 学业成绩', termCaption(term), this.reportRows(data),
        (): boolean => this.mounted && this.generation === ticket && this.schoolAccount() === owner && this.sameTerm(term))
      if (this.mounted && this.generation === ticket && okay) this.status = '已保存 PDF'
    } catch {
      if (this.mounted) this.status = 'PDF 未保存，请稍后重试'
    } finally {
      if (this.mounted) this.exporting = false
    }
  }

  private async savePdf(scheduleReport: boolean): Promise<void> {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined || this.busy) return
    this.busy = true
    this.failed = false
    this.status = ''
    const ticket: number = ++this.generation
    const owner: string = this.schoolAccount()
    const scheduleRevision: number = AppStorage.get<number>('nishiScheduleRevision') ?? 0
    try {
      let rows: string[] = []
      let title: string = '泥石 · 课程表'
      let actual: AcademicTerm = this.term
      if (scheduleReport) {
        const schedule: ScheduleData = await readSchedule(ctx)
        const shown: Course[] = schedule.courses.filter((course: Course): boolean => !course.hidden)
        if (shown.length === 0) throw new Error('EMPTY_SCHEDULE')
        const liveTerm: YearTerm = termOf(schedule)
        actual = new AcademicTerm(liveTerm.year, liveTerm.term)
        shown.sort((a: Course, b: Course): number => a.day - b.day || a.first - b.first)
        shown.forEach((course: Course) => {
          rows.push(DAY_LABELS[course.day - 1] + '  ' + periodLabel(course) + '  ' + slotRange(course, schedule) + '  ' + course.name)
          const line: string = [course.teacher, course.place, '周次 ' + formatWeeks(course.weeks)]
            .filter((part: string): boolean => part !== '').join('  ')
          rows.push('    ' + line)
        })
      } else {
        title = '泥石 · 学业成绩'
        const existing: AcademicBook = await readAcademics(ctx, this.schoolAccount())
        let data: AcademicData | undefined = findSet(existing, 'grades', this.term)
        if (data === undefined && this.connected()) {
          data = this.loadAcademic === undefined ? await readTeachingAcademic(ctx, 'grades', this.term) :
            await this.loadAcademic('grades', this.term)
        }
        if (data === undefined || data.kind !== 'grades' || data.year !== this.term.year ||
          data.semester !== this.term.semester || data.rows.length === 0) throw new Error('EMPTY_GRADES')
        rows = this.reportRows(data)
      }
      if (!this.mounted || this.generation !== ticket) return
      const ok: boolean = await saveStudyPdf(ctx, title, termCaption(actual), rows,
        (): boolean => this.mounted && this.generation === ticket && this.schoolAccount() === owner &&
          (!scheduleReport || (AppStorage.get<number>('nishiScheduleRevision') ?? 0) === scheduleRevision))
      if (this.mounted && this.generation === ticket && ok) this.status = '已保存 PDF'
    } catch (failure) {
      if (!this.mounted || this.generation !== ticket) return
      const code: string = failure instanceof Error ? failure.message : ''
      this.failed = true
      this.status = code === 'EMPTY_GRADES' ? '尚未读取可导出的教务成绩，请先获取成绩。' :
        code === 'EMPTY_SCHEDULE' ? '当前学期没有可导出的课程。' : 'PDF 未保存，请稍后重试。'
    } finally {
      if (this.mounted && this.generation === ticket) this.busy = false
    }
  }

  private gradeMetric(key: string): string {
    const totals: AcademicTotals = academicTotals(this.snapshot.rows)
    if (key === '加权均分') return totals.average
    if (key === '平均绩点') return totals.gpa
    if (key === '总学分') return totals.credits.toFixed(1)
    return totals.passed + '/' + this.snapshot.rows.length
  }

  private overviewValue(title: string, decimals: number = 0): string {
    const entry: AcademicRecord | undefined = this.snapshot.rows.find((row: AcademicRecord): boolean => row.title === title)
    return entry === undefined || entry.detail === '' ? '--' : Number(entry.detail).toFixed(decimals)
  }

  private gradeScoreColor(row: AcademicRecord): Resource {
    const value: string = row.grade
    if (value !== '' && /^\d+(?:\.\d+)?$/.test(value)) {
      const numeric: number = Number(value)
      if (numeric < 60) return $r('app.color.nishi_danger')
      return numeric < 85 ? $r('app.color.nishi_warning') : $r('app.color.nishi_accent')
    }
    if (/不及格|不通过/.test(value)) return $r('app.color.nishi_danger')
    if (/优秀|良好/.test(value)) return $r('app.color.nishi_accent')
    return /及格|通过/.test(value) ? $r('app.color.nishi_warning') : $r('app.color.nishi_muted')
  }

  @Builder
  private panelStatus() {
    if (this.busy) {
      Progress({ value: 0, total: 100, type: ProgressType.Linear }).width('100%').style({ enableScanEffect: true })
      Text('正在读取' + academicTitle(this.destination) + '…').fontSize(13).fontColor($r('app.color.nishi_muted'))
    }
    if (this.status !== '') {
      Text(this.status).fontSize(13).lineHeight(20)
        .fontColor(this.failed ? $r('app.color.nishi_danger') : $r('app.color.nishi_muted'))
    }
  }

  @Builder
  private gradeTermHeader() {
    Row({ space: 10 }) {
      Column({ space: 5 }) {
        Text(termCaption(this.term)).fontSize(19).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_text'))
        Text(this.busy ? '正在读取教务成绩…' : this.snapshot.kind === '' ? '尚未读取这个学期' :
          this.snapshot.rows.length + ' 门课 · ' + (this.temporary ? '本次网页记录' :
            this.connected() ? '更新于 ' + schoolClock(this.snapshot.received) : '本地缓存'))
          .fontSize(13).fontColor($r('app.color.nishi_muted'))
      }.alignItems(HorizontalAlign.Start).layoutWeight(1)
      Button('↻').width(44).height(46).fontSize(23).borderRadius(22)
        .backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_accent'))
        .accessibilityText('刷新成绩').enabled(!this.busy).onClick(() => this.refreshTerm())
    }.width('100%')
    Scroll() {
      Row({ space: 8 }) {
        ForEach(this.terms, (term: AcademicTerm) => {
          Button(termChip(term)).height(41).fontSize(13).borderRadius(13)
            .backgroundColor(this.sameTerm(term) ? $r('app.color.nishi_accent_soft') : $r('app.color.nishi_surface'))
            .fontColor(this.sameTerm(term) ? $r('app.color.nishi_accent') : $r('app.color.nishi_muted'))
            .onClick(() => this.changeTerm(term))
        }, (term: AcademicTerm): string => term.year + ':' + term.semester)
      }
    }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
  }

  @Builder
  private gradeStat(label: string) {
    Column({ space: 3 }) {
      Text(label).fontSize(13).fontColor($r('app.color.nishi_focus_muted'))
      Text(this.gradeMetric(label)).fontSize(24).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_focus_text'))
    }.alignItems(HorizontalAlign.Start).layoutWeight(1).padding({ left: 12, right: 12, top: 8, bottom: 8 })
      .borderRadius(12).backgroundColor($r('app.color.nishi_focus_line')).accessibilityGroup(true)
  }

  @Builder
  private schoolGrade(row: AcademicRecord) {
    Row({ space: 12 }) {
      Column({ space: 4 }) {
        Text(row.title).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_text'))
        Text([row.category, row.credit === '' ? '' : Number(row.credit).toFixed(1) + ' 学分',
          row.point === '' ? '' : '绩点 ' + Number(row.point).toFixed(2), row.owner]
          .filter((value: string): boolean => value !== '').join(' · '))
          .fontSize(13).lineHeight(19).fontColor($r('app.color.nishi_muted'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Text(row.grade || '未公布').fontSize(18).fontWeight(FontWeight.Bold).fontColor(this.gradeScoreColor(row))
        .padding({ left: 10, right: 10, top: 6, bottom: 6 }).borderRadius(12)
        .backgroundColor($r('app.color.nishi_surface_alt'))
    }.width('100%').padding({ left: 14, right: 14, top: 12, bottom: 12 })
      .backgroundColor($r('app.color.nishi_surface')).borderRadius(18)
      .border({ width: 1, color: $r('app.color.nishi_line') })
  }

  private matchingGrades(): AcademicRecord[] {
    if (this.gradeQuery.trim() === '') return this.snapshot.rows
    const query: string = this.gradeQuery.trim().normalize('NFKC').toLowerCase()
    return this.snapshot.rows.filter((row: AcademicRecord): boolean =>
      [row.title, row.owner].some((value: string): boolean => value.normalize('NFKC').toLowerCase().includes(query)))
  }

  private iosGradeInk(row: AcademicRecord): ResourceColor {
    if (/^\d+(?:\.\d+)?$/.test(row.grade)) {
      const numeric: number = Number(row.grade)
      if (numeric >= 90) return $r('app.color.nishi_ios_green')
      if (numeric >= 80) return $r('app.color.nishi_ios_accent_ink')
      if (numeric >= 60) return $r('app.color.nishi_ios_orange')
      return $r('app.color.nishi_ios_red')
    }
    return /^(优秀|良好|通过|及格)$/.test(row.grade) ? $r('app.color.nishi_ios_green') : $r('app.color.nishi_ios_accent_ink')
  }

  @Builder
  private iosGradeRow(row: AcademicRecord) {
    Row({ space: 12 }) {
      Column({ space: 4 }) {
        Text(row.title).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        Text([row.category, row.credit === '' ? '' : Number(row.credit).toFixed(1) + ' 学分', row.owner]
          .filter((item: string): boolean => item.length > 0).join(' · '))
          .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Column({ space: 4 }) {
        Text(row.grade || '未公布').fontSize(17).fontWeight(700).fontColor(this.iosGradeInk(row))
        if (row.point !== '') Text('绩点 ' + Number(row.point).toFixed(2)).fontSize(11).fontColor($r('app.color.nishi_ios_secondary'))
      }.alignItems(HorizontalAlign.End)
    }.width('100%').padding({ left: 16, right: 16, top: 11, bottom: 11 }).accessibilityGroup(true)
  }

  private updateCategories(): void {
    this.categories = this.snapshot.kind === 'grades' ? creditCategories(this.snapshot.rows) : []
  }

  private chartTint(index: number): ResourceColor {
    const colors: Resource[] = [$r('app.color.nishi_ios_indigo'), $r('app.color.nishi_ios_accent'),
      $r('app.color.nishi_ios_teal'), $r('app.color.nishi_ios_orange'), $r('app.color.nishi_ios_green')]
    return colors[index % colors.length]
  }

  @Builder
  private categoryChart() {
    if (this.categories.length > 0) {
      IOSSectionHeader({ title: '学分构成', accessory: '按课程类别' })
      Column({ space: 13 }) {
        ForEach(this.categories, (row: CategoryCredit, index: number) => {
          Column({ space: 6 }) {
            Row({ space: 8 }) {
              Circle().width(9).height(9).fill(this.chartTint(index))
              Text(row.name).layoutWeight(1).fontSize(15).fontWeight(500).fontColor($r('app.color.nishi_ios_ink'))
              Text(row.count + ' 门 · ' + row.credits.toFixed(1) + ' 学分').fontSize(12)
                .fontColor($r('app.color.nishi_ios_secondary'))
            }.width('100%')
            Progress({ value: row.credits, total: Math.max(0.1, this.categories[0].credits), type: ProgressType.Linear })
              .width('100%').style({ strokeWidth: 8 }).color(this.chartTint(index)).backgroundColor($r('app.color.nishi_ios_surface'))
          }.width('100%').accessibilityGroup(true)
        }, (row: CategoryCredit, index: number): string => index + ':' + row.name + ':' + row.count + ':' + row.credits)
      }.width('100%').padding(14).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    }
  }

  @Builder
  private iosGradeList() {
    IOSSectionHeader({ title: '成绩单', accessory: this.matchingGrades().length + ' 门' })
    TextInput({ text: this.gradeQuery, placeholder: '搜索课程或老师' }).type(InputType.Normal).maxLength(100)
      .fontSize(15).fontColor($r('app.color.nishi_ios_ink')).placeholderColor($r('app.color.nishi_ios_secondary'))
      .width('100%').constraintSize({ minHeight: 44 }).borderRadius(12)
      .backgroundColor($r('app.color.nishi_ios_surface')).accessibilityText('搜索课程或老师')
      .onChange((text: string) => { this.gradeQuery = text })
    if (this.matchingGrades().length === 0) {
      Text('没有匹配「' + this.gradeQuery.trim() + '」的课程').width('100%').fontSize(14)
        .fontColor($r('app.color.nishi_ios_secondary')).padding(14).borderRadius(16)
        .backgroundColor($r('app.color.nishi_ios_card'))
    } else {
      Column() {
        ForEach(this.matchingGrades(), (row: AcademicRecord, index: number) => {
          this.iosGradeRow(row)
          if (index < this.matchingGrades().length - 1) Divider().color($r('app.color.nishi_ios_line')).strokeWidth(0.5).margin({ left: 16 })
        }, (row: AcademicRecord, index: number): string => this.term.year + ':' + this.term.semester + ':' + this.snapshot.received + ':' + this.matchingGrades().length + ':' + index + ':' + row.key)
      }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    }
  }

  @Builder
  private iosGradeEmpty() {
    Column({ space: 10 }) {
      IOSIconBadge({ icon: $r('app.media.nishi_ios_learning'), tint: $r('app.color.nishi_ios_indigo'),
        back: $r('app.color.nishi_ios_indigo_soft'), badgeSize: 42 })
      Text('这一学期还没有成绩').fontSize(18).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
      Text(this.demo ? '选择有演示成绩的学期即可查看。' : '登录教务系统后可以拉取成绩单、绩点和加权均分。')
        .fontSize(14).fontColor($r('app.color.nishi_ios_secondary')).textAlign(TextAlign.Center)
      if (!this.demo) Button('登录教务系统').width('100%').constraintSize({ minHeight: 44 }).fontSize(15).borderRadius(10)
        .backgroundColor($r('app.color.nishi_ios_login_button')).fontColor(Color.White).onClick(() => this.onTeachingLogin())
      if (!this.demo && !this.iosEmbedded) Button('使用教务网页登录读取').width('100%').constraintSize({ minHeight: 44 }).fontSize(14).borderRadius(10)
        .backgroundColor($r('app.color.nishi_ios_accent_soft')).fontColor($r('app.color.nishi_ios_accent_ink'))
        .onClick(() => { this.portal = true; this.status = '' })
    }.width('100%').padding(16).borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
  }

  @Builder
  private gradesContent() {
    if (!this.iosEmbedded) this.gradeTermHeader()
    this.panelStatus()
    if (this.snapshot.kind === 'grades') {
      if (this.temporary) {
        Text('本次网页成绩无法确认属于当前教务账户。仅在本页展示，可以导出，离开后不保存。')
          .fontSize(13).lineHeight(19).fontColor($r('app.color.nishi_muted'))
      }
      if (this.snapshot.rows.length > 0 && (!this.iosEmbedded || this.temporary)) {
        Button(this.exporting ? '正在导出…' : '导出成绩 PDF').width('100%').height(45).fontSize(14)
          .backgroundColor($r('app.color.nishi_accent_soft')).fontColor($r('app.color.nishi_accent'))
          .enabled(!this.exporting && !this.busy).onClick(() => this.saveVisibleGrades())
      }
      if (!this.iosEmbedded) {
        Column({ space: 8 }) {
          Row({ space: 8 }) { this.gradeStat('加权均分'); this.gradeStat('平均绩点') }.width('100%')
          Row({ space: 8 }) { this.gradeStat('总学分'); this.gradeStat('通过') }.width('100%')
        }.width('100%').padding(14).borderRadius(22).backgroundColor($r('app.color.nishi_focus'))
      }
    }
    if (this.snapshot.rows.length > 0) {
      if (this.iosEmbedded) {
        this.iosGradeList()
        this.categoryChart()
      } else {
        Text('课程成绩').fontSize(18).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_text')).margin({ top: 5 })
        ForEach(this.snapshot.rows, (row: AcademicRecord) => {
          this.schoolGrade(row)
        }, (row: AcademicRecord): string => this.term.year + ':' + this.term.semester + ':' + this.snapshot.received + ':' + row.key)
      }
      if (!this.iosEmbedded) Text(this.snapshot.fallback ?
        '教务未提供完整绩点，当前按（百分制成绩 − 50）÷ 10 回算；60 分为 1.0，低于 60 分为 0。等级制成绩不回算。' :
        '均分按课程学分加权；绩点优先采用教务官方值，缺失值不参与统计。')
        .fontSize(12).lineHeight(18).fontColor($r('app.color.nishi_muted'))
    } else if (!this.busy && this.iosEmbedded) {
      this.iosGradeEmpty()
    } else if (!this.busy) {
      Column({ space: 10 }) {
        Text(this.snapshot.kind === '' ? '暂无本地成绩缓存' : '本学期暂无成绩')
          .fontSize(18).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_text'))
        Text(this.snapshot.kind === '' ? '登录教务系统后可读取成绩，也可以通过网页登录导入。' :
          '成绩公布后，可以点右上角刷新。').fontSize(14).lineHeight(21).fontColor($r('app.color.nishi_muted'))
        Button('使用教务网页登录读取').height(48).width('100%').fontSize(14).borderRadius(15)
          .backgroundColor($r('app.color.nishi_accent_soft')).fontColor($r('app.color.nishi_accent'))
          .onClick(() => { this.portal = true; this.status = '' })
      }.width('100%').padding(18).alignItems(HorizontalAlign.Start).borderRadius(20)
        .border({ width: 1, color: $r('app.color.nishi_line') }).backgroundColor($r('app.color.nishi_surface'))
    }
  }

  @Builder
  private panelText(text: string) {
    Text(text).width('100%').fontSize(13).lineHeight(20).fontColor($r('app.color.nishi_muted'))
  }

  @Builder
  private metricRow(label: string, value: string) {
    Row({ space: 10 }) {
      Text(label).fontSize(14).fontColor($r('app.color.nishi_text')).layoutWeight(1)
      Text(value).fontSize(14).fontColor($r('app.color.nishi_muted'))
    }.width('100%').constraintSize({ minHeight: 45 }).padding({ left: 16, right: 16 })
  }

  @Builder
  private academicRow(row: AcademicRecord) {
    Column({ space: 5 }) {
      Text(row.title).fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_text'))
      if (this.destination === 'exams') {
        Text([row.time, row.place, row.seat].filter((s: string): boolean => s !== '').join('  '))
          .fontSize(13).lineHeight(19).fontColor($r('app.color.nishi_muted'))
        Text([row.category, row.owner, row.credit === '' ? '' : row.credit + ' 学分']
          .filter((s: string): boolean => s !== '').join(' · ')).fontSize(12).fontColor($r('app.color.nishi_muted'))
      } else if (this.destination === 'news') {
        Text(row.detail).fontSize(13).lineHeight(19).fontColor($r('app.color.nishi_muted'))
        Text(row.time).fontSize(12).fontColor($r('app.color.nishi_muted'))
      } else {
        Text([row.owner, row.credit === '' ? '' : row.credit + ' 学分', row.place,
          this.destination === 'blocks' ? row.time : '', this.destination === 'blocks' ? row.detail : '']
          .filter((s: string): boolean => s !== '').join(' · '))
          .fontSize(12).lineHeight(18).fontColor($r('app.color.nishi_muted'))
        if (this.destination === 'blocks' && this.selectBlock !== undefined) {
          Button('选课').height(43).fontSize(13).borderRadius(14).enabled(!this.busy)
            .backgroundColor($r('app.color.nishi_accent_soft')).fontColor($r('app.color.nishi_accent'))
            .onClick(() => { this.pendingBlock = row })
        }
      }
    }.width('100%').padding({ left: 16, right: 16, top: 11, bottom: 11 }).alignItems(HorizontalAlign.Start)
  }

  @Builder
  private examLabel(icon: Resource, title: string) {
    Row({ space: 4 }) {
      Image(icon).width(14).height(14).colorFilter($r('app.color.nishi_ios_secondary')).accessibilityLevel('no')
      Text(title).fontSize(12).fontColor($r('app.color.nishi_ios_secondary')).flexShrink(1)
    }.flexShrink(1)
  }

  @Builder
  private examCard(row: AcademicRecord) {
    Column({ space: 8 }) {
      Row({ space: 8 }) {
        Text(row.title).layoutWeight(1).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        if (row.category) IOSStatusPill({ text: row.category, tint: $r('app.color.nishi_ios_indigo'),
          back: $r('app.color.nishi_ios_indigo_soft') })
      }.width('100%')
      if (row.time) this.examLabel($r('app.media.nishi_ios_upcoming'), row.time)
      if (row.place || row.seat) {
        Row({ space: 12 }) {
          if (row.place) this.examLabel($r('app.media.nishi_ios_map'), row.place)
          if (row.seat) this.examLabel($r('app.media.nishi_ios_seat'), '座位 ' + row.seat)
        }.width('100%')
      }
      if (row.owner || row.credit) {
        Row({ space: 12 }) {
          if (row.owner) this.examLabel($r('app.media.nishi_ios_person'), row.owner)
          if (row.credit) Text(row.credit + ' 学分').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
        }.width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start).padding(14).borderRadius(16)
      .backgroundColor($r('app.color.nishi_ios_card')).accessibilityGroup(true)
  }

  @Builder
  private bulletinCard(row: AcademicRecord) {
    Column({ space: 6 }) {
      Row({ space: 8 }) {
        if (row.category) IOSStatusPill({ text: row.category, tint: $r('app.color.nishi_ios_orange'),
          back: $r('app.color.nishi_ios_orange_soft') })
        Blank()
        Text(row.time).fontSize(11).fontColor($r('app.color.nishi_ios_secondary')).flexShrink(1)
      }.width('100%')
      Text(row.title).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
      if (row.detail) Text(row.detail).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
    }.width('100%').alignItems(HorizontalAlign.Start).padding(14).borderRadius(16)
      .backgroundColor($r('app.color.nishi_ios_card')).accessibilityGroup(true)
  }

  @Builder
  private selectedCourse(row: AcademicRecord) {
    Column({ space: 4 }) {
      Row({ space: 8 }) {
        Text(row.title).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
        if (row.credit) Text(row.credit + ' 学分').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
      }.width('100%')
      Text([row.category, row.owner, row.time, row.place].filter((item: string): boolean => item !== '').join(' · '))
        .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
    }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 14, right: 14, top: 12, bottom: 12 })
      .accessibilityGroup(true)
  }

  @Builder
  private iosAcademicSection() {
    if (this.destination === 'selected') {
      Column() {
        ForEach(this.snapshot.rows, (row: AcademicRecord, index: number) => {
          this.selectedCourse(row)
          if (index < this.snapshot.rows.length - 1) {
            Divider().color($r('app.color.nishi_ios_line')).strokeWidth(0.5).margin({ left: 14 })
          }
        }, (row: AcademicRecord): string => this.destination + ':' + this.snapshot.received + ':' + row.key)
      }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_ios_card'))
    } else {
      Column({ space: 10 }) {
        ForEach(this.snapshot.rows, (row: AcademicRecord) => {
          if (this.destination === 'exams') this.examCard(row)
          else this.bulletinCard(row)
        }, (row: AcademicRecord): string => this.destination + ':' + this.snapshot.received + ':' + row.key)
      }.width('100%')
    }
  }

  private iosToolEmpty(): boolean {
    return this.iosEmbedded && this.snapshot.rows.length === 0 && !this.failed &&
      (this.destination === 'exams' || this.destination === 'news' || this.destination === 'selected')
  }

  private iosToolEmptyTitle(): string {
    if (this.busy) {
      if (this.destination === 'exams') return '正在读取考试安排'
      if (this.destination === 'news') return '正在读取教务公告'
      return '正在读取已选课程'
    }
    if (this.destination === 'exams') return '没有考试安排'
    if (this.destination === 'news') return '没有教务公告'
    return '没有已选课程'
  }

  private iosToolEmptyMessage(): string {
    if (this.destination === 'exams') return '切换学期或登录教务后可以重新同步。'
    if (this.destination === 'news') return '教务通知、调课和考场安排会出现在这里。'
    return '登录教务后可以查看这一学期的选课结果。'
  }

  private iosToolEmptyIcon(): Resource {
    if (this.destination === 'exams') return $r('app.media.nishi_ios_file')
    if (this.destination === 'news') return $r('app.media.nishi_ios_notice')
    return $r('app.media.nishi_ios_learning')
  }

  @Builder
  private iosToolEmptyState() {
    Column({ space: 10 }) {
      Image(this.iosToolEmptyIcon()).width(36).height(36).opacity(0.55).accessibilityLevel('no')
      Text(this.iosToolEmptyTitle()).fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
      Text(this.iosToolEmptyMessage()).fontSize(14).fontColor($r('app.color.nishi_ios_secondary')).textAlign(TextAlign.Center)
    }.width('100%').padding({ top: 24, bottom: 24, left: 20, right: 20 }).borderRadius(16)
      .backgroundColor($r('app.color.nishi_ios_card')).alignItems(HorizontalAlign.Center)
  }

  @Builder
  private academicToolsContent() {
    this.panelStatus()
    if (this.destination === 'export') {
      Column() {
        ParitySettingsRow({ title: '课程表 PDF', subtitle: '保存到下载/泥石',
          icon: $r('app.media.ni_calendar'), available: this.scheduleExists && !this.busy, divider: true,
          action: () => this.savePdf(true) })
        ParitySettingsRow({ title: '学业成绩 PDF', subtitle: '保存到下载/泥石',
          icon: $r('app.media.ni_notes'), available: !this.busy, action: () => this.savePdf(false) })
      }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_surface'))
    } else if (this.destination === 'blocks') {
      this.panelText('选择板块')
      Row({ space: 8 }) {
        ForEach([1, 2, 3], (block: number) => {
          Button('板块 ' + block).height(47).layoutWeight(1).fontSize(13).borderRadius(13)
            .backgroundColor(this.selectedBlock === block ? $r('app.color.nishi_accent_soft') : $r('app.color.nishi_surface'))
            .fontColor($r('app.color.nishi_accent'))
            .enabled(!this.busy && this.connected() && this.loadBlock !== undefined).onClick(() => this.loadChosenBlock(block))
        }, (block: number): string => block.toString())
      }.width('100%')
      if (this.loadBlock === undefined) {
        this.panelText('当前版本暂不支持读取板块课或选课')
      } else if (!this.busy && this.snapshot.rows.length === 0) {
        this.panelText('选择板块后读取可选课程；当前可能不在选课时间。')
      }
      if (this.snapshot.rows.length > 0) {
        Column() {
          ForEach(this.snapshot.rows.slice(0, 30), (row: AcademicRecord) => {
            this.academicRow(row)
          }, (row: AcademicRecord): string => this.snapshot.received + ':' + row.key)
        }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_surface'))
      }
      if (this.pendingBlock !== undefined) {
        Column({ space: 8 }) {
          Text('确认选课').fontSize(18).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_text'))
          this.panelText(this.pendingBlock.title + '  ' + this.pendingBlock.owner)
          this.panelText('提交后将直接写入教务系统，如需退选请到教务系统操作。')
          Row({ space: 10 }) {
            Button('取消').height(45).layoutWeight(1).onClick(() => { this.pendingBlock = undefined })
            Button('确认选课').height(45).layoutWeight(1).onClick(() => this.submitBlock())
          }
        }.width('100%').padding(15).borderRadius(16).backgroundColor($r('app.color.nishi_surface'))
      }
    } else if (this.iosToolEmpty()) {
      // SwiftUI LearningEntryView's exams/bulletins/courses sections show a NishiEmptyState
      // (doc.text / megaphone / books.vertical) with a section-specific message, not a login prompt.
      this.iosToolEmptyState()
    } else if (this.iosEmbedded) {
      if (this.snapshot.kind === this.destination && this.snapshot.rows.length > 0) this.iosAcademicSection()
    } else if (!this.connected() && this.snapshot.rows.length === 0) {
      this.panelText('请先在“我的 → 校园服务账户 → 教务系统账户”登录教务系统。')
      Button('前往教务登录').height(45).fontSize(14)
        .backgroundColor($r('app.color.nishi_accent_soft')).fontColor($r('app.color.nishi_accent'))
        .onClick(() => this.onTeachingLogin())
    } else if (this.destination === 'overview' && this.snapshot.rows.length > 0) {
      this.panelText('学业生涯概览')
      Column() {
        this.metricRow('GPA', this.overviewValue('平均学分绩点', 2))
        this.metricRow('要求学分', this.overviewValue('要求学分', 1))
        this.metricRow('获得学分', this.overviewValue('获得学分', 1))
        this.metricRow('通过 / 未通过', this.overviewValue('已通过课程') + ' / ' + this.overviewValue('未通过课程'))
      }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_surface'))
      this.panelText('统计来自教务学业生涯页面；如果学校页面改版，部分字段可能显示 --。')
    } else if (this.snapshot.rows.length > 0) {
      this.panelText(this.destination === 'exams' ? '考试安排' : academicTitle(this.destination))
      Column() {
        ForEach(this.destination === 'news' ? this.snapshot.rows.slice(0, 20) : this.snapshot.rows, (row: AcademicRecord) => {
          this.academicRow(row)
        }, (row: AcademicRecord): string => this.snapshot.received + ':' + row.key)
      }.width('100%').borderRadius(16).backgroundColor($r('app.color.nishi_surface'))
    } else if (!this.busy && !this.failed) {
      this.panelText(this.destination === 'overview' ? '还没有读取到学业生涯数据' :
        '还没有' + (this.destination === 'exams' ? '考试安排' : academicTitle(this.destination)))
    }
  }

  build() {
    Column() {
      if (this.portal) {
        AcademicPortal({ scope: 'grades', year: this.term.year, semester: this.term.semester,
          onClose: () => { this.portal = false },
          onGradeResponse: (data: AcademicData, student: string) => this.portalResult(data, student) })
      } else if (this.iosEmbedded) {
        Refresh({ refreshing: this.busy }) {
          Scroll(this.scrollController) {
            Column({ space: 13 }) {
              this.iosHeader()
              if (this.destination === 'grades') this.gradesContent()
              else this.academicToolsContent()
            }.width('100%').constraintSize({ maxWidth: 680 }).alignItems(HorizontalAlign.Start)
              .padding({ left: 16, right: 16, top: 10, bottom: 28 })
          }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).layoutWeight(1).width('100%').scrollBar(BarState.Off)
        }.width('100%').layoutWeight(1).onRefreshing(() => this.refreshTerm())
      } else if (this.destination === 'grades') {
        Refresh({ refreshing: this.busy }) {
          Scroll(this.scrollController) {
            Column({ space: 12 }) {
              ParityPageTitle({ title: '成绩', canBack: true, back: this.onClose })
              this.gradesContent()
            }.width('100%').constraintSize({ maxWidth: 680 }).alignItems(HorizontalAlign.Start)
              .padding({ left: 18, right: 18, top: 8, bottom: 28 })
          }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).layoutWeight(1).width('100%')
        }.width('100%').layoutWeight(1).onRefreshing(() => this.refreshTerm())
      } else {
        Scroll(this.scrollController) {
          Column({ space: 12 }) {
            ParityPageTitle({ title: academicTitle(this.destination), canBack: true, back: this.onClose })
            this.academicToolsContent()
          }.width('100%').constraintSize({ maxWidth: 680 }).alignItems(HorizontalAlign.Start)
            .padding({ left: 16, right: 16, top: 8, bottom: 20 })
        }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').layoutWeight(1)
      }
    }.width('100%').height('100%')
      .backgroundColor(this.iosEmbedded ? $r('app.color.nishi_ios_canvas') : $r('app.color.nishi_bg'))
  }
}
