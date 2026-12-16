import { common } from '@kit.AbilityKit'
import { LengthMetrics } from '@kit.ArkUI'
import { IOSCourseDetail } from './IOSCourseDetail'
import { IOSCourseEditor } from './IOSCourseEditor'
import { saveStudyPdf } from '../study/StudyPdf'
import {
  IOS_MODE_LABELS, IOS_SCHEDULE_MODES, IOSTimetableMetrics, currentMinutes, displayWeekFilename,
  iosScheduleMetrics, weekCaption
} from './IOSScheduleVisual'
import { NoticeCenter } from '../study/NoticeCenter'
import { CourseChange } from '../study/LearningParser'
import {
  Course, DayPlan, ScheduleData, initialSchedule, browseWeek, teachingWeek, teachingDay, monthShift,
  weeklyPlan, weeklyReport, setPreferences, saveCourse, copyCourse, formatWeeks, todayISO
} from './ScheduleModel'
import {
  AGENDA_DAYS, ArrangeDraft, ArrangeSlot, NoticeSlot, YearTerm, agendaDays, alignWeekday,
  borderLabel, buildCourses, choiceWeeks, copyArrange, decodeNoticeSlot, firstArrangeSlot,
  matchingCourses, searchDate, shortDate, slot, draftConflicts, termChoices, termLabel, termOf, validDate
} from './ScheduleParity'
import { ScheduleAgenda, ScheduleCalendarMonth } from './ScheduleAgenda'
import { ScheduleWeek } from './ScheduleWeek'
import { ScheduleArrangePanel } from './ScheduleArrangePanel'
import { readSchedule, commitSchedule } from './ScheduleStore'
import { selectScheduleTerm } from './ScheduleTermStore'

@Component
export struct SchedulePage {
  onConnect: () => void = () => {}
  onOpenLearning: (() => void) | undefined = undefined
  onSyncTerm: ((year: number, term: number) => void) | undefined = undefined
  @StorageProp('nishiScheduleBack') @Watch('requestBack') backEvent: number = 0
  @StorageProp('nishiScheduleHomeDate') @Watch('homeIntent') homeDate: string = ''
  @StorageProp('nishiScheduleNoticeChange') @Watch('noticeIntent') pendingChange: string = ''
  @StorageProp('nishiScheduleNoteCourse') @Watch('noteIntent') noteCourse: string = ''
  @StorageProp('nishiScheduleToday') @Watch('todayIntent') todayEvent: number = 0
  @StorageProp('nishiScheduleRevision') @Watch('revisionChanged') revision: number = 0
  @StorageProp('nishiCourseNoteEditing') notesEditing: boolean = false
  @State private book: ScheduleData = initialSchedule()
  @State private loading: boolean = true
  @State private failed: boolean = false
  @State private busy: boolean = false
  @State private today: string = todayISO()
  @State private mode: string = '周课表'
  @State private selected: string = todayISO()
  @State private viewMonth: string = todayISO()
  @State private listRows: DayPlan[] = []
  @State private week: number = 1
  @State private weekRows: DayPlan[] = []
  @State private sheetOpen: boolean = false
  @State private sheetKind: string = ''
  @State private detail: Course = new Course()
  @State private query: string = ''
  @State private searchRows: Course[] = []
  @State private draft: ArrangeDraft = new ArrangeDraft()
  @State private arranging: boolean = false
  @State private problem: string = ''
  @State private parentWidth: number = 420
  @State private fontScale: number = 1
  @State private minute: number = currentMinutes(Date.now())
  @State private feedback: string = ''
  @State private canUndo: boolean = false
  private undoCourse: Course = new Course()
  private undoRevision: number = -1
  private feedbackTimer: number = -1
  private live: boolean = false
  private ticket: number = 0
  private timer: number = -1

  aboutToAppear(): void {
    this.live = true
    this.syncTextScale()
    this.load()
    this.timer = setInterval(() => {
      const day: string = todayISO()
      if (day !== this.today) {
        const followingToday: boolean = this.listRows.length > 0 && this.listRows[0].date === this.today
        this.today = day
        if (followingToday || this.mode === '日程') {
          const anchor: string = followingToday ? day : (this.listRows[0]?.date ?? day)
          this.listRows = agendaDays(this.book, anchor, AGENDA_DAYS, day)
        }
        this.weekRows = weeklyPlan(this.book, this.week, day)
      }
      this.minute = currentMinutes(Date.now())
      this.syncTextScale()
    }, 60000)
  }

  aboutToDisappear(): void {
    this.live = false
    this.ticket++
    if (this.timer >= 0) clearInterval(this.timer)
    this.timer = -1
    if (this.feedbackTimer >= 0) clearTimeout(this.feedbackTimer)
    this.feedbackTimer = -1
    AppStorage.setOrCreate<boolean>('nishiScheduleEditing', false)
    AppStorage.setOrCreate<boolean>('nishiScheduleArranging', false)
  }

  private async load(): Promise<void> {
    const generation: number = ++this.ticket
    try {
      const ctx: common.Context | undefined = this.getUIContext().getHostContext()
      if (!ctx) throw new Error('NO_CONTEXT')
      const current: ScheduleData = await readSchedule(ctx)
      if (!this.live || this.ticket !== generation) return
      this.book = current
      this.failed = false
      const target: string = AppStorage.get<string>('nishiScheduleHomeDate') ?? ''
      if (validDate(target)) {
        this.goList(target)
        AppStorage.setOrCreate<string>('nishiScheduleHomeDate', '')
      } else if (this.listRows.length === 0) {
        this.listRows = agendaDays(this.book, this.today, AGENDA_DAYS, this.today)
      } else if (this.mode === '日程') {
        this.listRows = agendaDays(this.book, this.listRows[0]?.date ?? this.today, AGENDA_DAYS, this.today)
      }
      this.setWeek(browseWeek(this.book, this.selected))
      this.loading = false
      this.noticeIntent()
      this.noteIntent()
    } catch {
      if (this.live && this.ticket === generation) {
        this.loading = false
        this.failed = true
      }
    }
  }

  private revisionChanged(): void {
    if (this.live && !this.busy) {
      this.canUndo = false
      this.load()
    }
  }

  private homeIntent(): void {
    if (!this.live || this.loading || this.arranging || !validDate(this.homeDate)) return
    const target: string = this.homeDate
    AppStorage.setOrCreate<string>('nishiScheduleHomeDate', '')
    this.goList(target)
  }

  private todayIntent(): void {
    if (!this.live || this.loading || this.arranging) return
    this.resetToday()
  }

  private noteIntent(): void {
    if (!this.live || this.loading || this.busy || this.arranging || this.sheetOpen) return
    const name: string = AppStorage.get<string>('nishiScheduleNoteCourse') ?? ''
    if (!name) return
    AppStorage.setOrCreate<string>('nishiScheduleNoteCourse', '')
    const course: Course | undefined = this.book.courses.find((c: Course) => c.name === name && !c.hidden) ??
      this.book.courses.find((c: Course) => c.name === name)
    if (course !== undefined) this.openDetails(course)
  }

  private noticeIntent(): void {
    if (!this.live || this.loading || this.busy || this.arranging) return
    const value: string = AppStorage.get<string>('nishiScheduleNoticeChange') ?? ''
    if (!value) return
    AppStorage.setOrCreate<string>('nishiScheduleNoticeChange', '')
    this.prefill(value)
  }

  private setWeek(number: number): void {
    this.week = Math.max(1, Math.min(this.book.termWeeks, number))
    if (this.mode === '周课表') this.selected = alignWeekday(this.book, this.week, this.selected)
    this.weekRows = weeklyPlan(this.book, this.week, this.today)
  }

  private goList(date: string): void {
    if (!validDate(date)) date = this.today
    this.mode = '日程'
    this.selected = date
    this.viewMonth = date
    this.listRows = agendaDays(this.book, date, AGENDA_DAYS, this.today)
  }

  private switchMode(mode: string): void {
    if (mode === this.mode || this.arranging || this.busy) return
    if (mode === '日程') {
      this.today = todayISO()
      this.goList(this.today)
    } else if (mode === '月历') {
      this.mode = mode
      this.viewMonth = this.selected
    } else if (mode === '周课表') {
      this.mode = mode
      this.setWeek(browseWeek(this.book, this.selected))
    }
  }

  private shift(by: number): void {
    if (this.mode === '周课表') {
      this.setWeek(this.week + by)
      return
    }
    const target: string = monthShift(this.viewMonth, by)
    if (this.mode === '日程') this.goList(target)
    else {
      this.viewMonth = target
      this.selected = target
    }
  }

  private resetToday(): void {
    this.today = todayISO()
    if (this.mode === '周课表') {
      this.selected = this.today
      this.setWeek(browseWeek(this.book, this.today))
    } else if (this.mode === '月历') {
      this.viewMonth = this.today
      this.selected = this.today
    } else {
      this.goList(this.today)
    }
  }

  private reportVisible(date: string): void {
    if (this.mode !== '日程') return
    this.selected = date
    const shown: string = this.viewMonth.slice(0, 7)
    const active: string = date.slice(0, 7)
    if (active === shown || active < shown || Number(date.slice(8)) >= 3) this.viewMonth = active + '-01'
  }

  private guard(): void {
    AppStorage.setOrCreate<boolean>('nishiScheduleEditing', this.arranging || this.sheetOpen)
    AppStorage.setOrCreate<boolean>('nishiScheduleArranging', this.arranging)
  }

  private courseNoteOpen(): boolean {
    return this.sheetOpen && this.sheetKind === 'detail' && this.notesEditing
  }

  private relayCourseNotesBack(): boolean {
    if (!this.courseNoteOpen()) return false
    const prior: number = AppStorage.get<number>('nishiCourseNoteBack') ?? 0
    AppStorage.setOrCreate<number>('nishiCourseNoteBack', prior + 1)
    return true
  }

  private requestDetailsDismiss(): void {
    if (this.busy || this.relayCourseNotesBack()) return
    this.closeSheet()
  }

  private handleOverlayDismiss(action: DismissSheetAction): void {
    if (this.busy || this.relayCourseNotesBack()) return
    action.dismiss()
  }

  private requestBack(): void {
    // When a detail owns the note editor, only that child may resolve the draft.
    // Keep the detail/tab in place even after the user discards the child draft.
    if (!this.live || this.busy || this.relayCourseNotesBack()) return
    if (this.arranging) this.endArrange()
    else if (this.sheetOpen) this.closeSheet()
    const next: number = (AppStorage.get<number>('nishiContinueTab') ?? 0) + 1
    AppStorage.setOrCreate<number>('nishiContinueTab', next)
  }

  private showSheet(kind: string): void {
    this.problem = ''
    this.sheetKind = kind
    this.sheetOpen = true
    this.guard()
  }

  private closeSheet(): void {
    this.sheetOpen = false
    this.guard()
  }

  private openDetails(course: Course): void {
    this.detail = course
    this.showSheet('detail')
  }

  private openDay(date: string): void {
    // Month selection is rendered inline as in MonthCalendarView.
    if (validDate(date)) this.selected = date
  }

  private openSearch(): void {
    this.query = ''
    this.searchRows = matchingCourses(this.book, '')
    this.showSheet('search')
  }

  private openAdd(): void {
    this.showSheet('add')
  }

  private openArrange(): void {
    if (this.busy || this.arranging || this.mode !== '周课表') return
    const suggestion: ArrangeDraft = new ArrangeDraft()
    const preferred: number = teachingDay(this.book, this.today)
    suggestion.slots = [firstArrangeSlot(this.book, !this.book.showWeekends && preferred > 5 ? 1 : preferred)]
    suggestion.through = this.book.termWeeks
    this.draft = suggestion
    this.arranging = true
    this.guard()
  }
  private endArrange(): void {
    this.arranging = false
    this.problem = ''
    this.draft = new ArrangeDraft()
    this.guard()
  }

  private prefill(value: string): void {
    const item: NoticeSlot | undefined = decodeNoticeSlot(value, this.book)
    if (!item) {
      this.getUIContext().getPromptAction().showToast({ message: '请核对调课通知与当前学期' })
      return
    }
    const current: number = teachingWeek(this.book, item.date)
    const draft: ArrangeDraft = new ArrangeDraft()
    draft.name = item.course
    draft.place = item.place
    draft.slots = [slot(teachingDay(this.book, item.date), item.start, item.end)]
    draft.from = current
    draft.through = current
    this.closeSheet()
    this.mode = '周课表'
    this.selected = item.date
    this.setWeek(current)
    this.draft = draft
    this.arranging = true
    this.guard()
  }

  private goAccount(): void {
    this.closeSheet()
    this.onConnect()
  }

  private syncSelectedTerm(year: number, term: number): void {
    if (this.onSyncTerm !== undefined) {
      this.closeSheet()
      this.onSyncTerm(year, term)
    } else {
      this.problem = '该学期尚无课表，请在「同步与数据」同步。'
    }
  }

  private async chooseTerm(year: number, term: number): Promise<void> {
    if (this.busy) return
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (!ctx) return
    this.busy = true
    try {
      const next: ScheduleData = await selectScheduleTerm(ctx, this.book, year, term)
      if (!this.live) return
      this.book = next
      this.canUndo = false
      if (this.mode === '周课表') this.setWeek(this.week)
      else this.resetToday()
      this.closeSheet()
    } catch (error) {
      if ((error as Error).message === 'TERM_NOT_CACHED') this.syncSelectedTerm(year, term)
      else this.problem = '未能切换学期，原课表未修改。'
    } finally {
      if (this.live) this.busy = false
    }
  }

  private async persistArrangement(next: ScheduleData): Promise<void> {
    if (this.busy) return
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (!ctx) return
    this.busy = true
    this.problem = ''
    try {
      const saved: ScheduleData = await commitSchedule(ctx, next)
      if (!this.live) return
      this.applyLocalSnapshot(saved)
      this.endArrange()
    } catch {
      if (this.live) this.problem = '未能保存，原课表未修改。'
    } finally {
      if (this.live) this.busy = false
    }
  }
  private syncTextScale(): void {
    const ctx: common.UIAbilityContext | undefined = this.getUIContext().getHostContext() as common.UIAbilityContext | undefined
    const value: number = ctx?.config?.fontSizeScale ?? 1
    this.fontScale = Number.isFinite(value) ? Math.max(1, Math.min(3, value)) : 1
  }

  private metrics(): IOSTimetableMetrics {
    return iosScheduleMetrics(this.parentWidth, this.fontScale)
  }

  private actualCurrentWeek(): boolean {
    return this.week === browseWeek(this.book, this.today)
  }

  private abbreviatedMode(mode: string): string {
    const index: number = IOS_SCHEDULE_MODES.indexOf(mode)
    return index >= 0 ? IOS_MODE_LABELS[index] : mode
  }

  private setFeedback(message: string, undo: boolean): void {
    this.feedback = message
    this.canUndo = undo
    if (this.feedbackTimer >= 0) clearTimeout(this.feedbackTimer)
    this.feedbackTimer = setTimeout(() => {
      if (this.live) {
        this.feedback = ''
        this.canUndo = false
      }
    }, undo ? 10000 : 3600)
  }

  private applyLocalSnapshot(next: ScheduleData): void {
    this.book = next
    const start: string = this.listRows[0]?.date ?? this.today
    this.listRows = agendaDays(next, start, AGENDA_DAYS, this.today)
    this.weekRows = weeklyPlan(next, this.week, this.today)
  }

  private async toggleCourseVisibility(proposal: Course, reverting: boolean = false): Promise<void> {
    if (this.busy || proposal.id <= 0 || this.courseNoteOpen()) return
    const match: Course | undefined = this.book.courses.find((c: Course) => c.id === proposal.id && c.name === proposal.name &&
      c.day === proposal.day && c.first === proposal.first && c.last === proposal.last && c.hidden === proposal.hidden)
    if (!match || (reverting && this.book.revision !== this.undoRevision)) {
      this.setFeedback('课表已更新，请在「已隐藏课程」核对。', false)
      return
    }
    const context: common.Context | undefined = this.getUIContext().getHostContext()
    if (!context) return
    this.busy = true
    try {
      const row: Course = copyCourse(match)
      row.hidden = !match.hidden
      const saved: ScheduleData = await commitSchedule(context, saveCourse(this.book, row))
      if (!this.live) return
      this.applyLocalSnapshot(saved)
      this.undoCourse = row
      this.undoRevision = saved.revision
      if (this.sheetKind === 'detail') this.closeSheet()
      this.setFeedback(row.hidden ? '已隐藏「' + row.name + '」' : '已恢复「' + row.name + '」', !reverting)
    } catch {
      if (this.live) {
        this.problem = '未能更新课程，原课表未修改。'
        this.setFeedback(this.problem, false)
      }
    } finally {
      if (this.live) this.busy = false
    }
  }

  private async setWeekends(): Promise<void> {
    if (this.busy) return
    const context: common.Context | undefined = this.getUIContext().getHostContext()
    if (!context) return
    this.busy = true
    try {
      const next: ScheduleData = setPreferences(this.book, this.book.starts, this.book.ends,
        !this.book.showWeekends, this.book.reminderLead)
      const saved: ScheduleData = await commitSchedule(context, next)
      if (this.live) this.applyLocalSnapshot(saved)
    } catch {
      if (this.live) this.setFeedback('未能更新周末显示', false)
    } finally {
      if (this.live) this.busy = false
    }
  }

  private async exportWeek(): Promise<void> {
    if (this.busy || this.loading || this.failed || this.weekRows.length !== 7) return
    const context: common.Context | undefined = this.getUIContext().getHostContext()
    if (!context) return
    this.busy = true
    try {
      const days: DayPlan[] = this.book.showWeekends ? this.weekRows : this.weekRows.slice(0, 5)
      const saved: boolean = await saveStudyPdf(context, displayWeekFilename(this.week),
        termLabel(termOf(this.book), false) + ' · ' + weekCaption(this.weekRows, this.book.showWeekends),
        weeklyReport(this.book, days))
      if (this.live && saved) this.setFeedback('已保存本周课表 PDF', false)
    } catch {
      if (this.live) this.setFeedback('导出未完成，请重试', false)
    } finally {
      if (this.live) this.busy = false
    }
  }

  private draftSlot(index: number, change: ArrangeSlot): void {
    if (!this.arranging || this.busy || index < 0 || index >= this.draft.slots.length) return
    const next: ArrangeDraft = copyArrange(this.draft)
    next.slots[index] = change
    next.active = index
    this.draft = next
  }

  private saveArrange(): void {
    if (!this.draft.name.trim() || choiceWeeks(this.draft).length === 0) return
    try {
      let next: ScheduleData = this.book
      for (const c of buildCourses(this.draft)) next = saveCourse(next, c)
      this.persistArrangement(next)
    } catch (error) {
      this.problem = (error as Error).message
    }
  }

  private clashes(): number[] {
    if (!this.arranging) return []
    const current: number[] = []
    this.draft.slots.forEach((_s: ArrangeSlot, i: number) => {
      if (draftConflicts(this.book, this.draft, i).length) current.push(i)
    })
    return current
  }

  private allWeeks(): number[] {
    const result: number[] = []
    for (let i: number = 1; i <= this.book.termWeeks; i++) result.push(i)
    return result
  }

  @Builder
  private iconButton(icon: Resource, title: string, foreground: ResourceColor, action: () => void,
    enabled: () => boolean) {
    Button({ type: ButtonType.Circle }) {
      Image(icon).width(24).height(24).fillColor(foreground).accessibilityLevel('no')
    }
    .width(48)
    .height(48)
    .padding(0)
    .backgroundColor(Color.Transparent)
    .opacity(enabled() ? 1 : 0.4)
    .enabled(enabled())
    .accessibilityText(title)
    .onClick(() => action())
  }

  @Builder
  private textButton(content: () => string, action: () => void, enabled: () => boolean) {
    Button(content(), { type: ButtonType.Normal })
      .fontSize(13)
      .fontWeight(FontWeight.Medium)
      .fontColor($r('app.color.nishi_ios_sched_blue_ink'))
      .height(42)
      .padding({ left: 16, right: 16 })
      .borderRadius(12)
      .backgroundColor(Color.Transparent)
      .opacity(enabled() ? 1 : 0.45)
      .enabled(enabled())
      .onClick(() => action())
  }

  @Builder
  private extraTools() {
    Menu() {
      MenuItem({ content: '通知' })
        .onClick(() => this.showSheet('notices'))
      MenuItem({ content: '搜索课程' })
        .onClick(() => this.openSearch())
      MenuItem({ content: '学期与周次' })
        .onClick(() => this.showSheet('week'))
      if (this.mode !== '周课表' || !this.actualCurrentWeek()) {
        MenuItem({ content: this.mode === '周课表' ? '回到本周' : '今天' })
          .onClick(() => this.resetToday())
      }
      if (this.mode === '周课表') {
        MenuItem({ content: '画布排课' }).onClick(() => this.openArrange())
      }
    }
  }

  @Builder
  private actionMenu() {
    Menu() {
      MenuItem({ content: this.book.showWeekends ? '隐藏周末列' : '显示周末列' })
        .onClick(() => this.setWeekends())
      MenuItem({ content: this.book.courses.some((c: Course) => c.hidden) ?
        '已隐藏课程（' + this.book.courses.filter((c: Course) => c.hidden).length.toString() + '）' : '已隐藏课程' })
        .onClick(() => this.showSheet('hidden'))
      MenuItem({ content: '导出本周课表 PDF' })
        .onClick(() => this.exportWeek())
    }
  }

  @Builder
  private titleToolbar() {
    Stack({ alignContent: Alignment.Center }) {
      Text('课表')
        .fontSize(17)
        .fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.nishi_ios_sched_ink'))
        .textAlign(TextAlign.Center)
      Row() {
        if (this.mode === '周课表' && !this.actualCurrentWeek() && !this.metrics().compactToolbar && !this.loading) {
          Text('回到本周')
            .fontSize(15)
            .fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.nishi_ios_sched_blue_ink'))
            .padding({ top: 12, bottom: 12 })
            .onClick(() => this.resetToday())
        }
        Blank().layoutWeight(1)
        Row() {
          Button({ type: ButtonType.Circle }) {
            Image($r('app.media.nishi_ios_sched_more'))
              .width(23)
              .height(23)
          }
          .width(this.metrics().compactToolbar ? 42 : 50)
          .height(44)
          .padding(0)
          .backgroundColor(Color.Transparent)
          .accessibilityText('课表选项')
          .enabled(!this.busy && !this.loading && !this.failed && !this.arranging)
          .bindMenu(this.actionMenu())
          .accessibilityDescription('长按打开搜索、学期与周次等更多工具')
          .bindContextMenu(this.extraTools(), ResponseType.LongPress)
          Button({ type: ButtonType.Circle }) {
            Image($r('app.media.nishi_ios_sched_add'))
              .width(23)
              .height(23)
          }
          .width(this.metrics().compactToolbar ? 42 : 50)
          .height(44)
          .padding(0)
          .backgroundColor(Color.Transparent)
          .accessibilityText('添加课程')
          .enabled(!this.busy && !this.loading && !this.failed && !this.arranging)
          .onClick(() => this.openAdd())
        }
        .backgroundColor($r('app.color.nishi_ios_sched_control'))
        .border({ width: 0.5, color: $r('app.color.nishi_ios_sched_control_rim') })
        .borderRadius(24)
        .shadow({ radius: 14, color: $r('app.color.nishi_ios_sched_shadow'), offsetX: 0, offsetY: 5 })
      }
      .width('100%')
    }
    .width('100%')
    .constraintSize({ minHeight: 44 })
    .padding({ left: this.metrics().toolbarInset, right: this.metrics().toolbarInset })
  }

  @Builder
  private segmentTabs() {
    Column() {
      Row() {
        ForEach(IOS_SCHEDULE_MODES, (mode: string) => {
          Text(this.abbreviatedMode(mode))
            .layoutWeight(1)
            .constraintSize({ minHeight: this.metrics().segment - 4 })
            .padding({ top: 4, bottom: 4 })
            .fontSize(13)
            .fontWeight(mode === this.mode ? FontWeight.Medium : FontWeight.Normal)
            .fontColor($r('app.color.nishi_ios_sched_ink'))
            .textAlign(TextAlign.Center)
            .backgroundColor(mode === this.mode ? $r('app.color.nishi_ios_sched_selected') : Color.Transparent)
            .borderRadius(this.metrics().segment / 2)
            .accessibilityText(this.abbreviatedMode(mode) + (mode === this.mode ? '，已选中' : ''))
            .onClick(() => this.switchMode(mode))
        }, (mode: string) => mode)
      }
      .width('100%')
      .padding(2)
      .borderRadius(this.metrics().segment / 2)
      .backgroundColor($r('app.color.nishi_ios_sched_segment'))
    }
    .width('100%')
    .padding({ left: 16, right: 16 })
  }

  @Builder
  private arrow(delta: number) {
    Button({ type: ButtonType.Circle }) {
      Image(delta < 0 ? $r('app.media.nishi_ios_sched_left') : $r('app.media.nishi_ios_sched_right'))
        .width(17).height(17).fillColor($r('app.color.nishi_ios_sched_blue'))
    }
    .width(32)
    .height(36)
    .padding(0)
    .backgroundColor(Color.Transparent)
    .enabled(!this.busy && this.week + delta >= 1 && this.week + delta <= this.book.termWeeks)
    .opacity(this.week + delta >= 1 && this.week + delta <= this.book.termWeeks ? 1 : 0.3)
    .accessibilityText(delta < 0 ? '上一周' : '下一周')
    .onClick(() => this.shift(delta))
  }

  @Builder
  private weekTitleRow() {
    Text('第 ' + this.week.toString() + ' 周')
      .fontSize(15)
      .fontWeight(FontWeight.Medium)
      .fontColor($r('app.color.nishi_ios_sched_ink'))
    if (this.actualCurrentWeek()) {
      Text('本周')
        .fontSize(11)
        .fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.nishi_ios_sched_blue_ink'))
        .backgroundColor($r('app.color.nishi_ios_sched_blue_soft'))
        .borderRadius(12)
        .padding({ left: 8, right: 8, top: 4, bottom: 4 })
    }
  }

  @Builder
  private weekDateText() {
    Text(weekCaption(this.weekRows, this.book.showWeekends))
      .fontSize(12)
      .fontColor($r('app.color.nishi_ios_sched_secondary'))
      .textAlign(TextAlign.Center)
  }

  @Builder
  private weekMenu() {
    Menu() {
      ForEach(this.allWeeks(), (week: number) => {
        MenuItem({ content: '第 ' + week.toString() + ' 周' +
          (week === browseWeek(this.book, this.today) ? '（本周）' : '') })
          .onClick(() => this.setWeek(week))
      }, (week: number) => week.toString())
    }
  }

  @Builder
  private weekHeader() {
    Column() {
      Row() {
        this.arrow(-1)
        Column({ space: 3 }) {
          if (this.metrics().compactToolbar) {
            Row({ space: 6 }) {
              this.weekTitleRow()
            }
            .justifyContent(FlexAlign.Center)
            this.weekDateText()
          } else {
            Row({ space: 6 }) {
              this.weekTitleRow()
              this.weekDateText()
            }
            .justifyContent(FlexAlign.Center)
          }
        }
        .layoutWeight(1)
        .padding({ top: 3, bottom: 3, left: 4, right: 4 })
        .accessibilityText('第 ' + this.week.toString() + ' 周，选择周次')
        .enabled(!this.arranging)
        .bindMenu(this.weekMenu())
        this.arrow(1)
      }
      .width('100%')
      .constraintSize({ minHeight: 40 })
      .padding({ left: 10, right: 10, top: 2, bottom: 2 })
      .backgroundColor($r('app.color.nishi_ios_sched_surface'))
      .borderRadius(12)
    }
    .width('100%')
    .padding({ left: 16, right: 16 })
  }

  @Builder
  private top() {
    Column({ space: 10 }) {
      this.titleToolbar()
      this.segmentTabs()
      if (this.mode === '周课表' && !this.loading && !this.failed) {
        this.weekHeader()
      }
    }
    .width('100%')
    .padding({ top: 4, bottom: this.mode === '周课表' ? 10 : 0 })
  }

  @Builder
  private feedbackBanner() {
    if (this.feedback) {
      Row({ space: 8 }) {
        Text(this.feedback)
          .fontSize(13)
          .fontColor($r('app.color.nishi_ios_sched_ink'))
          .layoutWeight(1)
        if (this.canUndo) {
          Button('撤销', { type: ButtonType.Normal })
            .constraintSize({ minHeight: 36 })
            .fontSize(14)
            .fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.nishi_ios_sched_blue_ink'))
            .backgroundColor(Color.Transparent)
            .onClick(() => this.toggleCourseVisibility(this.undoCourse, true))
        }
      }
      .width('100%')
      .padding({ left: 14, right: 12, top: 4, bottom: 4 })
      .margin({ bottom: 8 })
      .borderRadius(12)
      .backgroundColor($r('app.color.nishi_ios_sched_surface'))
    }
  }

  @Builder
  private arrangeHeader() {
    Row({ space: 8 }) {
      Circle().width(7).height(7).fill($r('app.color.nishi_ios_sched_green'))
      Text('画布排课模式 · 点空白格或拖色块')
        .layoutWeight(1)
        .fontSize(12)
        .lineHeight(16)
        .fontWeight(FontWeight.Medium)
        .fontColor(Color.White)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
      Text('完成 / 退出')
        .fontSize(11.5)
        .lineHeight(15)
        .fontWeight(FontWeight.Medium)
        .fontColor(Color.White)
        .backgroundColor('#26000000')
        .borderRadius(9)
        .padding({ left: 10, right: 10, top: 5, bottom: 5 })
        .onClick(() => { if (!this.busy) this.endArrange() })
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 9, bottom: 9 })
    .backgroundColor($r('app.color.nishi_ios_sched_blue_filled'))
  }

  @Builder
  private pageContents() {
    this.top()
    Column() { this.feedbackBanner() }
      .width('100%')
      .padding({ left: 16, right: 16 })
    if (this.loading || this.failed) {
      Column({ space: 6 }) {
        Text(this.loading ? '正在读取课表…' : '课表暂时无法读取')
          .fontSize(13)
          .fontColor($r('app.color.nishi_ios_sched_secondary'))
        if (this.failed) {
          this.textButton(() => '重试', () => this.load(), () => !this.loading)
        }
      }
      .layoutWeight(1)
      .width('100%')
      .padding(20)
      .alignItems(HorizontalAlign.Start)
    } else {
      if (this.arranging) {
        this.arrangeHeader()
      }
      Stack({ alignContent: Alignment.Top }) {
        if (this.mode === '日程') {
          ScheduleAgenda({
            days: this.listRows, book: this.book, today: this.today,
            compact: this.metrics().compactToolbar && this.fontScale > 1.3,
            onCourse: (c: Course) => this.openDetails(c), onVisible: (d: string) => this.reportVisible(d)
          })
        } else if (this.mode === '月历') {
          ScheduleCalendarMonth({
            book: this.book, anchor: this.viewMonth, selected: this.selected, today: this.today,
            fontScale: this.fontScale, parentWidth: this.parentWidth,
            onPick: (date: string) => this.openDay(date),
            onShift: (delta: number) => this.shift(delta),
            onCourse: (course: Course) => this.openDetails(course)
          })
        } else {
          ScheduleWeek({
            book: this.book, plan: this.weekRows, focus: this.selected, today: this.today,
            parentWidth: this.parentWidth, fontScale: this.fontScale, nowMinutes: this.minute,
            displayedCurrentWeek: this.actualCurrentWeek(),
            arranging: this.arranging, drafts: this.draft.slots, active: this.draft.active,
            clashing: this.clashes(), draftName: this.draft.name, draftPlace: this.draft.place,
            onCourse: (c: Course) => this.openDetails(c),
            onSwipe: (delta: number) => this.shift(delta),
            onDraft: (index: number, chosen: ArrangeSlot) => this.draftSlot(index, chosen),
            onActive: (index: number) => { this.draft.active = index }
          })
        }
      }
      .width('100%')
      .layoutWeight(1)
      if (this.arranging) {
        ScheduleArrangePanel({
          book: this.book, draft: this.draft, busy: this.busy, problem: this.problem, fontScale: this.fontScale,
          onChange: (next: ArrangeDraft) => {
            this.draft = next
            this.problem = ''
          },
          onCancel: () => this.endArrange(),
          onSave: () => this.saveArrange()
        })
      }
    }
  }

  @Builder
  private choiceChip(content: () => string, selected: () => boolean, action: () => void, minWidth: number) {
    Text(content())
      .fontSize(14)
      .lineHeight(20)
      .fontWeight(FontWeight.Medium)
      .fontColor(selected() ? $r('app.color.nishi_ios_sched_blue_ink') : $r('app.color.nishi_ios_sched_ink'))
      .backgroundColor(selected() ? $r('app.color.nishi_ios_sched_blue_soft') : $r('app.color.nishi_ios_sched_segment'))
      .borderRadius(12)
      .constraintSize({ minWidth: minWidth, minHeight: 32 })
      .textAlign(TextAlign.Center)
      .padding({ left: 12, right: 12, top: 6, bottom: 6 })
      .onClick(() => { if (!this.busy) action() })
  }

  @Builder
  private weekSheet() {
    Column({ space: 8 }) {
      Text(termLabel(termOf(this.book), false))
        .fontSize(18)
        .lineHeight(24)
        .fontWeight(FontWeight.Bold)
        .fontColor($r('app.color.nishi_ios_sched_ink'))
        .width('100%')
      Text('学期')
        .fontSize(14)
        .fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.nishi_ios_sched_ink'))
        .width('100%')
      Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.Start, space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } }) {
        ForEach(termChoices(termOf(this.book)), (t: YearTerm) => {
          this.choiceChip(() => termLabel(t, true), () => t.year === termOf(this.book).year && t.term === termOf(this.book).term,
            () => this.chooseTerm(t.year, t.term), 128)
        }, (t: YearTerm) => t.year.toString() + '-' + t.term.toString())
      }
      .width('100%')
      Row() {
        Text('周次')
          .fontSize(14)
          .fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.nishi_ios_sched_ink'))
          .layoutWeight(1)
        this.textButton(() => '回到本周', () => { this.resetToday(); this.closeSheet() }, () => !this.busy)
      }
      .width('100%')
      .margin({ top: 10 })
      if (teachingWeek(this.book, this.today) === 0) {
        Text(borderLabel(this.book, this.today, 0))
          .fontSize(12)
          .fontColor($r('app.color.nishi_ios_sched_secondary'))
      }
      if (this.problem) {
        Text(this.problem).fontSize(13).fontColor($r('app.color.nishi_ios_sched_red_ink'))
      }
      Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.Start, space: { main: LengthMetrics.vp(8), cross: LengthMetrics.vp(8) } }) {
        ForEach(this.allWeeks(), (w: number) => {
          this.choiceChip(() => teachingWeek(this.book, this.today) === w ? '本周(' + w.toString() + ')' : w.toString(),
            () => this.week === w, () => { this.setWeek(w); this.closeSheet() }, 40)
        }, (w: number) => w.toString())
      }
      .width('100%')
    }
    .alignItems(HorizontalAlign.Start)
    .padding({ left: 20, right: 20, bottom: 28 })
    .width('100%')
  }

  @Builder
  private hiddenCoursesSheet() {
    Column() {
      Stack({ alignContent: Alignment.Center }) {
        Text('已隐藏课程').fontSize(17).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.nishi_ios_sched_ink'))
        Row() {
          Blank().layoutWeight(1)
          this.textButton(() => '完成', () => this.closeSheet(), () => !this.busy)
        }
        .width('100%')
      }
      .width('100%')
      .padding({ left: 16, right: 12 })
      Scroll() {
        Column() {
          if (!this.book.courses.some((c: Course) => c.hidden)) {
            Text('暂无隐藏课程')
              .fontSize(15)
              .width('100%')
              .padding(16)
              .backgroundColor($r('app.color.nishi_ios_sched_surface'))
              .fontColor($r('app.color.nishi_ios_sched_secondary'))
              .borderRadius(14)
          } else {
            Column() {
              ForEach(this.book.courses.filter((c: Course) => c.hidden), (course: Course, i: number) => {
                Row({ space: 10 }) {
                  Column({ space: 3 }) {
                    Text(course.name).fontSize(16).fontWeight(FontWeight.Medium)
                      .fontColor($r('app.color.nishi_ios_sched_ink'))
                    Text((course.place ? course.place + ' · ' : '') + '第 ' + course.first.toString() + '-' +
                      course.last.toString() + ' 节 · ' + formatWeeks(course.weeks) + '周')
                      .fontSize(12).fontColor($r('app.color.nishi_ios_sched_secondary'))
                  }
                  .layoutWeight(1)
                  .alignItems(HorizontalAlign.Start)
                  this.textButton(() => '恢复', () => this.toggleCourseVisibility(course), () => !this.busy)
                }
                .width('100%')
                .padding({ left: 14, right: 4, top: 5, bottom: 5 })
                if (i < this.book.courses.filter((c: Course) => c.hidden).length - 1) {
                  Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_sched_line')).margin({ left: 14 })
                }
              }, (c: Course) => c.id.toString())
            }
            .width('100%')
            .borderRadius(14)
            .clip(true)
            .backgroundColor($r('app.color.nishi_ios_sched_surface'))
          }
          if (this.feedback) {
            this.feedbackBanner()
          }
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 12, bottom: 24 })
      }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
      .width('100%')
      .constraintSize({ maxHeight: '78%' })
      .align(Alignment.Top)
    }
    .width('100%')
    .backgroundColor($r('app.color.nishi_ios_sched_canvas'))
  }

  @Builder
  private sheetContents() {
    if (this.sheetKind === 'notices') {
      NoticeCenter({
        onClose: () => this.closeSheet(),
        onConnect: () => this.goAccount(),
        onOpenLearning: this.onOpenLearning,
        onApplyChange: (change: CourseChange) => this.prefill(JSON.stringify(change))
      })
    } else if (this.sheetKind === 'detail') {
      IOSCourseDetail({
        course: this.detail, book: this.book, busy: this.busy, errorText: this.problem,
        onClose: () => this.requestDetailsDismiss(),
        onHide: (course: Course) => this.toggleCourseVisibility(course)
      })
    } else if (this.sheetKind === 'hidden') {
      this.hiddenCoursesSheet()
    } else if (this.sheetKind === 'add') {
      this.addCourseSheet()
    } else if (this.sheetKind === 'search') {
      this.searchCourseSheet()
    } else {
      Scroll() {
        Column() {
          if (this.sheetKind === 'week') {
            this.weekSheet()
          }
        }
        .width('100%')
      }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
      .width('100%')
      .scrollBar(BarState.Auto)
    }
  }

  @Builder
  private searchDialog() {
    TextInput({ text: this.query, placeholder: '课程、教师或教室' })
      .fontSize(14)
      .constraintSize({ minHeight: Math.ceil(52 + (this.fontScale - 1) * 18) })
      .maxLength(40)
      .fontColor($r('app.color.nishi_ios_sched_ink'))
      .placeholderColor($r('app.color.nishi_ios_sched_secondary'))
      .backgroundColor(Color.Transparent)
      .border({ width: 1, color: $r('app.color.nishi_ios_sched_secondary') })
      .borderRadius(5)
      .onChange((value: string) => {
        this.query = value
        this.searchRows = matchingCourses(this.book, value)
      })
    List() {
      if (this.searchRows.length === 0) {
        ListItem() {
          Text('没有匹配的课程')
            .fontSize(14)
            .fontColor($r('app.color.nishi_ios_sched_secondary'))
            .padding({ top: 12, bottom: 12 })
        }
      } else {
        ForEach(this.searchRows, (c: Course) => {
          ListItem() {
            Column({ space: 3 }) {
              Text(c.name)
                .fontSize(14)
                .fontWeight(FontWeight.Medium)
                .fontColor($r('app.color.nishi_ios_sched_ink'))
              Text([c.teacher, c.place, formatWeeks(c.weeks) + '周'].filter((raw: string) => raw !== '').join(' · '))
                .fontSize(12)
                .fontColor($r('app.color.nishi_ios_sched_secondary'))
            }
            .width('100%')
            .alignItems(HorizontalAlign.Start)
            .padding({ top: 12, bottom: 12 })
            .onClick(() => {
              const target: string = searchDate(this.book, c, this.today)
              if (target) this.goList(target)
              else if (this.mode !== '日程') this.goList(this.selected)
              this.openDetails(c)
            })
          }
        }, (c: Course) => c.id.toString())
      }
    }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
    .height(360)
    .constraintSize({ maxHeight: '48%' })
    .width('100%')
    .scrollBar(BarState.Auto)
  }

  @Builder
  private addCourseSheet() {
    IOSCourseEditor({
      book: this.book,
      onCancel: () => this.closeSheet(),
      onSaved: (book: ScheduleData) => {
        this.applyLocalSnapshot(book)
        this.closeSheet()
      }
    })
  }
  @Builder
  private searchCourseSheet() {
    // Same bindContentCover → bindSheet workaround as addCourseSheet.
    Column({ space: 10 }) {
      Text('搜索课程').fontSize(22).lineHeight(28).fontWeight(FontWeight.Bold)
        .fontColor($r('app.color.nishi_ios_sched_ink')).width('100%')
      this.searchDialog()
      Row() {
        Blank().layoutWeight(1)
        this.textButton(() => '关闭', () => this.closeSheet(), () => !this.busy)
      }
      .width('100%')
    }
    .width('100%').padding({ left: 20, right: 20, top: 12, bottom: 24 }).alignItems(HorizontalAlign.Start)
  }

  build() {
    Column() {
      this.pageContents()
    }
    .width('100%')
    .height('100%')
    .alignItems(HorizontalAlign.Start)
    .backgroundColor($r('app.color.nishi_ios_sched_canvas'))
    .onAreaChange((_old: Area, next: Area) => {
      const width: number = Number(next.width)
      if (width > 0 && Math.abs(width - this.parentWidth) > 0.5) this.parentWidth = width
      this.syncTextScale()
    })
    .bindSheet(this.sheetOpen, this.sheetContents(), {
      height: this.sheetKind === 'notices' || this.sheetKind === 'detail' || this.sheetKind === 'add' ||
        this.sheetKind === 'search' ? SheetSize.LARGE : SheetSize.FIT_CONTENT,
      backgroundColor: $r('app.color.nishi_ios_sched_canvas'),
      maskColor: '#52000000',
      showClose: false,
      dragBar: true,
      onWillDismiss: (action: DismissSheetAction) => this.handleOverlayDismiss(action),
      onDisappear: () => { this.sheetOpen = false; this.guard() }
    })
  }
}
