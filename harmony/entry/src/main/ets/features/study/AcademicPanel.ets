import { common } from '@kit.AbilityKit'
import { AcademicPortal } from '../schedule/AcademicPortal'
import { Course, ScheduleData, periodLabel } from '../schedule/ScheduleModel'
import { readSchedule } from '../schedule/ScheduleStore'
import { ParityPageTitle, ParitySettingsRow } from '../profile/ParitySettings'
import { AcademicData, AcademicRecord, AcademicTerm, hasTerm, schoolClock, schoolTerm } from './AcademicData'
import { AcademicBook, findSet, replaceSet } from './AcademicBook'
import { readAcademics, saveAcademics } from './AcademicStore'
import { AcademicTotals, academicTotals } from './AcademicParser'
import { academicTitle, recentTerms, schoolStatusMessage, termCaption, termChip } from './ParityRoutes'
import { saveStudyPdf } from './StudyPdf'

/** Mirrors GradesActivity and the independent Android LearningPage routes.
 * There is no pasted-data/import-preview, local grade editor or academic switching toolbar. */
@Component
export struct AcademicPanel {
  @Prop destination: string = 'grades'
  @StorageProp('nishiTeachingConnected') @Watch('connectedChanged') connected: boolean = false
  @StorageProp('nishiTeachingIdentity') @Watch('connectedChanged') schoolAccount: string = ''
  onClose: () => void = () => {}
  onTeachingLogin: () => void = () => {}
  loadAcademic: ((kind: string, term: AcademicTerm) => Promise<AcademicData>) | undefined = undefined
  // Only the original provider can supply block data and perform a confirmed
  // write; an unsupported build never substitutes a new URL or background action.
  loadBlock: ((block: number, term: AcademicTerm) => Promise<AcademicData>) | undefined = undefined
  selectBlock: ((record: AcademicRecord, term: AcademicTerm) => Promise<string>) | undefined = undefined
  @State private term: AcademicTerm = schoolTerm()
  @State private terms: AcademicTerm[] = []
  @State private snapshot: AcademicData = new AcademicData()
  @State private scheduleExists: boolean = false
  @State private status: string = ''
  @State private failed: boolean = false
  @State private busy: boolean = false
  @State private portal: boolean = false
  @State private selectedBlock: number = 0
  @State private pendingBlock: AcademicRecord | undefined = undefined
  private generation: number = 0
  private mounted: boolean = false
  private scrollController: Scroller = new Scroller()

  aboutToAppear(): void {
    this.mounted = true
    this.initialize()
  }

  aboutToDisappear(): void {
    this.mounted = false
    this.generation++
  }

  private connectedChanged(): void {
    if (!this.mounted) return
    this.snapshot = new AcademicData()
    this.portal = false
    this.pendingBlock = undefined
    this.busy = false
    this.initialize()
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
        if (this.mounted && this.generation === ticket) this.scheduleExists = schedule.courses.length > 0
        return
      }
      if (this.destination === 'blocks') return
      const cache: AcademicBook = await readAcademics(ctx, this.schoolAccount)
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
    if (this.mounted && ticket === this.generation && this.connected && this.loadAcademic !== undefined) this.refreshTerm()
  }

  private sameTerm(other: AcademicTerm): boolean {
    return this.term.year === other.year && this.term.semester === other.semester
  }

  private changeTerm(next: AcademicTerm): void {
    if (this.sameTerm(next)) return
    this.term = next
    this.snapshot = new AcademicData()
    this.pendingBlock = undefined
    this.busy = false
    this.initialize()
    this.scrollController.scrollEdge(Edge.Top)
  }

  private async refreshTerm(): Promise<void> {
    if (this.busy) return
    if (!this.connected || this.loadAcademic === undefined) {
      this.status = this.loadAcademic === undefined ? '当前版本暂不支持教务直连，可使用教务网页登录读取' :
        '请先登录教务系统'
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
      const result: AcademicData = await this.loadAcademic(scope, term)
      await this.acceptResult(result, scope, term, ticket)
    } catch (error) {
      if (!this.mounted || this.generation !== ticket) return
      this.failed = true
      this.status = error instanceof Error ? schoolStatusMessage(error) : '读取失败，请稍后重试'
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
    // Until a verified account is supplied by the authorized provider, never
    // make an unrelated login's grades appear under a previous user’s cache.
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (!['grades', 'exams'].includes(scope) || this.schoolAccount === '' || ctx === undefined) return
    const identity: string = this.schoolAccount
    const existing: AcademicBook = await readAcademics(ctx, identity)
    if (!this.mounted || this.generation !== ticket || identity !== this.schoolAccount) return
    await saveAcademics(ctx, replaceSet(existing, data), identity)
  }

  private portalResult(data: AcademicData): void {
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
    // The ephemeral fallback itself cannot prove it used the shared native
    // identity. Display the response for this visit without writing another account's cache.
    this.snapshot = data
    this.failed = false
    this.status = ''
  }

  private async loadChosenBlock(block: number): Promise<void> {
    if (this.busy || !this.connected || this.loadBlock === undefined) return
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
    if (row === undefined || this.selectBlock === undefined || !this.connected || this.busy) return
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

  private async savePdf(scheduleReport: boolean): Promise<void> {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined || this.busy) return
    this.busy = true
    this.failed = false
    this.status = ''
    const ticket: number = ++this.generation
    try {
      const rows: string[] = []
      let title: string = '泥石-课程表'
      if (scheduleReport) {
        const schedule: ScheduleData = await readSchedule(ctx)
        schedule.courses.forEach((course: Course) => {
          rows.push('周' + course.day + '  ' + periodLabel(course) + '  ' + course.name)
          rows.push('    ' + course.teacher + '  ' + course.place)
        })
        if (rows.length === 0) throw new Error('EMPTY_SCHEDULE')
      } else {
        title = '泥石-学业成绩'
        const existing: AcademicBook = await readAcademics(ctx, this.schoolAccount)
        let data: AcademicData | undefined = findSet(existing, 'grades', this.term)
        if (data === undefined && this.connected && this.loadAcademic !== undefined) {
          data = await this.loadAcademic('grades', this.term)
        }
        if (data === undefined || data.kind !== 'grades' || data.year !== this.term.year || data.semester !== this.term.semester) {
          throw new Error('EMPTY_GRADES')
        }
        const totals: AcademicTotals = academicTotals(data.rows)
        rows.push('GPA ' + totals.gpa + '    学分 ' + totals.credits.toFixed(1))
        data.rows.forEach((row: AcademicRecord) => {
          rows.push(row.title + '    ' + (row.grade || '—') + '    绩点 ' + (row.point || '—'))
          rows.push('    ' + row.owner + '    ' + (row.credit === '' ? '' : row.credit + ' 学分'))
        })
      }
      if (!this.mounted || this.generation !== ticket) return
      const ok: boolean = await saveStudyPdf(ctx, title, termCaption(this.term), rows)
      if (this.mounted && this.generation === ticket && ok) this.status = '已保存 PDF'
    } catch (failure) {
      if (!this.mounted || this.generation !== ticket) return
      const code: string = failure instanceof Error ? failure.message : ''
      this.failed = true
      this.status = code === 'EMPTY_GRADES' ? '尚未读取教务成绩，请先登录并获取成绩。' : 'PDF 未保存，请稍后重试。'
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
          this.snapshot.rows.length + ' 门课 · ' + (this.connected ? '更新于 ' + schoolClock(this.snapshot.received) : '本学期记录'))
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
    }.width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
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

  @Builder
  private gradesContent() {
    this.gradeTermHeader()
    this.panelStatus()
    if (this.snapshot.kind === 'grades') {
      Column({ space: 8 }) {
        Row({ space: 8 }) { this.gradeStat('加权均分'); this.gradeStat('平均绩点') }.width('100%')
        Row({ space: 8 }) { this.gradeStat('总学分'); this.gradeStat('通过') }.width('100%')
      }.width('100%').padding(14).borderRadius(22).backgroundColor($r('app.color.nishi_focus'))
    }
    if (this.snapshot.rows.length > 0) {
      Text('课程成绩').fontSize(18).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_text')).margin({ top: 5 })
      ForEach(this.snapshot.rows, (row: AcademicRecord) => {
        this.schoolGrade(row)
      }, (row: AcademicRecord): string => this.term.year + ':' + this.term.semester + ':' + this.snapshot.received + ':' + row.key)
      Text(this.snapshot.fallback ?
        '教务未提供完整绩点，当前按（百分制成绩 − 50）÷ 10 回算；60 分为 1.0，低于 60 分为 0。等级制成绩不回算。' :
        '均分按课程学分加权；绩点优先采用教务官方值，缺失值不参与统计。')
        .fontSize(12).lineHeight(18).fontColor($r('app.color.nishi_muted'))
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
            .enabled(!this.busy && this.connected && this.loadBlock !== undefined).onClick(() => this.loadChosenBlock(block))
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
    } else if (this.connected && this.loadAcademic === undefined && this.snapshot.rows.length === 0) {
      this.panelText('当前版本暂不支持从已登录会话读取' + academicTitle(this.destination))
    } else if (!this.connected && this.snapshot.rows.length === 0) {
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
          onClose: () => { this.portal = false }, onAcademicResponse: (data: AcademicData) => this.portalResult(data) })
      } else if (this.destination === 'grades') {
        Refresh({ refreshing: this.busy }) {
          Scroll(this.scrollController) {
            Column({ space: 12 }) {
              ParityPageTitle({ title: '成绩', canBack: true, back: this.onClose })
              this.gradesContent()
            }.width('100%').constraintSize({ maxWidth: 680 }).alignItems(HorizontalAlign.Start)
              .padding({ left: 18, right: 18, top: 8, bottom: 28 })
          }.layoutWeight(1).width('100%')
        }.width('100%').layoutWeight(1).onRefreshing(() => this.refreshTerm())
      } else {
        Scroll(this.scrollController) {
          Column({ space: 12 }) {
            ParityPageTitle({ title: academicTitle(this.destination), canBack: true, back: this.onClose })
            this.academicToolsContent()
          }.width('100%').constraintSize({ maxWidth: 680 }).alignItems(HorizontalAlign.Start)
            .padding({ left: 16, right: 16, top: 8, bottom: 20 })
        }.width('100%').layoutWeight(1)
      }
    }.width('100%').height('100%').backgroundColor($r('app.color.nishi_bg'))
  }
}
