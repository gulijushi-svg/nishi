import { common } from '@kit.AbilityKit'
import { LengthMetrics } from '@kit.ArkUI'
import { CourseNotes } from '../study/CourseNotes'
import { NoticeCenter } from '../study/NoticeCenter'
import { CourseChange } from '../study/LearningParser'
import {
  Course, DayPlan, ScheduleData, initialSchedule, browseWeek, teachingWeek, teachingDay, monthShift,
  weeklyPlan, saveCourse, copyCourse, formatWeeks, periodStart, periodEnd, todayISO
} from './ScheduleModel'
import {
  MODES, CN_MONTHS, CN_DAYS, ArrangeDraft, ArrangeSlot, NoticeSlot, YearTerm, agendaDays, alignWeekday,
  borderLabel, buildCourses, choiceWeeks, cleanCourseName, copyArrange, decodeNoticeSlot, firstArrangeSlot, isoAfter, longWeekday,
  matchingCourses, paletteForAgenda, searchDate, shortDate, slot, draftConflicts, termChoices, termLabel, termOf, validDate, weekDateRange
} from './ScheduleParity'
import { ScheduleAgenda, ScheduleAgendaCourse, ScheduleCalendarMonth } from './ScheduleAgenda'
import { ScheduleWeek } from './ScheduleWeek'
import { ScheduleArrangePanel } from './ScheduleArrangePanel'
import { lunar } from './ScheduleLunar'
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
  @State private book: ScheduleData = initialSchedule()
  @State private loading: boolean = true
  @State private failed: boolean = false
  @State private busy: boolean = false
  @State private today: string = todayISO()
  @State private mode: string = '日程'
  @State private selected: string = todayISO()
  @State private viewMonth: string = todayISO()
  @State private listRows: DayPlan[] = []
  @State private week: number = 1
  @State private weekRows: DayPlan[] = []
  @State private sheetOpen: boolean = false
  @State private sheetKind: string = ''
  @State private dialogOpen: boolean = false
  @State private dialogKind: string = ''
  @State private detail: Course = new Course()
  @State private dayShown: string = ''
  @State private dayRows: Course[] = []
  @State private query: string = ''
  @State private searchRows: Course[] = []
  @State private draft: ArrangeDraft = new ArrangeDraft()
  @State private arranging: boolean = false
  @State private formName: string = ''
  @State private formPlace: string = ''
  @State private formTeacher: string = ''
  @State private formDay: string = ''
  @State private formFirst: string = '1'
  @State private formLast: string = '2'
  @State private formFrom: string = '1'
  @State private formThrough: string = '18'
  @State private problem: string = ''
  private live: boolean = false
  private ticket: number = 0
  private timer: number = -1

  aboutToAppear(): void {
    this.live = true
    this.load()
    this.timer = setInterval(() => {
      const day: string = todayISO()
      if (day !== this.today) this.today = day
    }, 60000)
  }

  aboutToDisappear(): void {
    this.live = false
    this.ticket++
    if (this.timer >= 0) clearInterval(this.timer)
    this.timer = -1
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
        this.goList(this.selected)
      } else if (this.mode === '日程') {
        this.listRows = agendaDays(this.book, this.listRows[0]?.date ?? this.selected)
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
    if (this.live && !this.busy && this.book.revision !== this.revision) this.load()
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
    if (!this.live || this.loading || this.busy || this.arranging || this.dialogOpen || this.sheetOpen) return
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
    this.listRows = agendaDays(this.book, date)
  }

  private switchMode(mode: string): void {
    if (mode === this.mode || this.arranging || this.busy) return
    if (mode === '日程') {
      this.goList(this.selected)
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
    AppStorage.setOrCreate<boolean>('nishiScheduleEditing', this.arranging || this.sheetOpen || this.dialogOpen)
    AppStorage.setOrCreate<boolean>('nishiScheduleArranging', this.arranging)
  }

  private requestBack(): void {
    if (!this.live || this.busy) return
    if (this.arranging) this.endArrange()
    else if (this.dialogOpen) this.closeDialog()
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

  private showDialog(kind: string): void {
    this.problem = ''
    this.dialogKind = kind
    this.dialogOpen = true
    this.guard()
  }

  private closeDialog(): void {
    this.dialogOpen = false
    this.guard()
  }

  private openDetails(course: Course): void {
    this.detail = course
    this.showSheet('detail')
  }

  private openDay(date: string): void {
    this.selected = date
    this.dayShown = date
    const number: number = teachingWeek(this.book, date)
    this.dayRows = number > 0 ? weeklyPlan(this.book, number, this.today)[teachingDay(this.book, date) - 1].courses : []
    this.showSheet('day')
  }

  private openSearch(): void {
    this.query = ''
    this.searchRows = matchingCourses(this.book, '')
    this.showDialog('search')
  }

  private openAdd(): void {
    if (this.mode === '周课表') {
      const suggestion: ArrangeDraft = new ArrangeDraft()
      const preferred: number = teachingDay(this.book, this.today)
      suggestion.slots = [firstArrangeSlot(this.book, !this.book.showWeekends && preferred > 5 ? 1 : preferred)]
      suggestion.through = this.book.termWeeks
      this.draft = suggestion
      this.arranging = true
      this.guard()
      return
    }
    this.formName = ''
    this.formPlace = ''
    this.formTeacher = ''
    this.formDay = teachingDay(this.book, this.selected).toString()
    this.formFirst = '1'
    this.formLast = '2'
    this.formFrom = '1'
    this.formThrough = this.book.termWeeks.toString()
    this.showDialog('add')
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
      this.resetToday()
      this.closeSheet()
    } catch (error) {
      if ((error as Error).message === 'TERM_NOT_CACHED') this.syncSelectedTerm(year, term)
      else this.problem = '未能切换学期，原课表未修改。'
    } finally {
      if (this.live) this.busy = false
    }
  }

  private async persist(next: ScheduleData, action: string, target: string = ''): Promise<void> {
    if (this.busy) return
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (!ctx) return
    this.busy = true
    this.problem = ''
    try {
      const saved: ScheduleData = await commitSchedule(ctx, next)
      if (!this.live) return
      this.book = saved
      if (action === 'add') {
        this.goList(target)
        this.closeDialog()
      } else if (action === 'arrange') {
        this.endArrange()
        this.setWeek(this.week)
      } else {
        this.closeSheet()
        if (this.mode === '日程') this.listRows = agendaDays(this.book, this.listRows[0]?.date ?? this.selected)
        else if (this.mode === '周课表') this.setWeek(this.week)
      }
    } catch {
      if (this.live) this.problem = '未能保存，原课表未修改。'
    } finally {
      if (this.live) this.busy = false
    }
  }

  private hideCurrent(): void {
    const id: number = this.detail.id
    if (id < 1) return
    try {
      const c: Course = copyCourse(this.detail)
      c.hidden = true
      this.persist(saveCourse(this.book, c), 'hide')
    } catch (error) {
      this.problem = (error as Error).message
    }
  }

  private saveForm(): void {
    if (!this.formName.trim()) return
    try {
      const c: Course = new Course()
      c.name = this.formName
      c.place = this.formPlace
      c.teacher = this.formTeacher
      c.day = this.bounds(this.formDay, 1, 7)
      c.first = this.bounds(this.formFirst, 1, 13)
      c.last = this.bounds(this.formLast, c.first, 13)
      const firstWeek: number = this.bounds(this.formFrom, 1, this.book.termWeeks)
      const last: number = this.bounds(this.formThrough, firstWeek, this.book.termWeeks)
      for (let w: number = firstWeek; w <= last; w++) c.weeks.push(w)
      this.persist(saveCourse(this.book, c), 'add', isoAfter(this.book.termStart, (firstWeek - 1) * 7 + c.day - 1))
    } catch (error) {
      this.problem = (error as Error).message
    }
  }

  private bounds(raw: string, lower: number, upper: number): number {
    return Math.max(lower, Math.min(Number(raw), upper))
  }

  private draftSlot(index: number, change: ArrangeSlot): void {
    if (!this.arranging || index < 0 || index >= this.draft.slots.length) return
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
      this.persist(next, 'arrange')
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
      .fontColor($r('app.color.nishi_sched_on_soft'))
      .height(42)
      .padding({ left: 16, right: 16 })
      .borderRadius(12)
      .backgroundColor(Color.Transparent)
      .opacity(enabled() ? 1 : 0.45)
      .enabled(enabled())
      .onClick(() => action())
  }

  @Builder
  private top() {
    if (this.mode === '周课表') {
      Row() {
        this.iconButton($r('app.media.nishi_sched_left'), '上一周', $r('app.color.nishi_sched_ink'),
          () => this.shift(-1), () => this.week > 1 && !this.busy)
        Text('第 ' + this.week.toString() + ' 周')
          .fontSize(22)
          .lineHeight(28)
          .fontWeight(FontWeight.Bold)
          .fontColor($r('app.color.nishi_sched_ink'))
          .layoutWeight(1)
          .padding({ top: 4, bottom: 4 })
          .textAlign(TextAlign.Center)
          .maxLines(1)
          .accessibilityText('第 ' + this.week.toString() + ' 周，选择周次')
          .onClick(() => { if (!this.arranging) this.showSheet('week') })
        this.iconButton($r('app.media.nishi_sched_right'), '下一周', $r('app.color.nishi_sched_ink'),
          () => this.shift(1), () => this.week < this.book.termWeeks && !this.busy)
      }
      .width('100%')
      .padding({ left: 4, right: 4 })
      Text(weekDateRange(this.book, this.week))
        .width('100%')
        .fontSize(15)
        .lineHeight(22)
        .fontColor($r('app.color.nishi_sched_gray'))
        .textAlign(TextAlign.Center)
        .padding({ bottom: 2 })
    } else {
      Row() {
        this.iconButton($r('app.media.nishi_sched_left'), '上个月', $r('app.color.nishi_sched_ink'), () => this.shift(-1), () => true)
        Column({ space: 1 }) {
          Text(this.viewMonth.slice(0, 4) + '年')
            .fontSize(12)
            .lineHeight(18)
            .fontColor($r('app.color.nishi_sched_gray'))
          Text(CN_MONTHS[Number(this.viewMonth.slice(5, 7)) - 1])
            .fontSize(28)
            .lineHeight(34)
            .fontWeight(FontWeight.Bold)
            .fontColor($r('app.color.nishi_sched_ink'))
        }
        .alignItems(HorizontalAlign.Start)
        .padding({ left: 2, right: 2 })
        this.iconButton($r('app.media.nishi_sched_right'), '下个月', $r('app.color.nishi_sched_ink'), () => this.shift(1), () => true)
        Blank().layoutWeight(1)
        this.iconButton($r('app.media.nishi_sched_search'), '搜索课程', $r('app.color.nishi_sched_brand_ink'),
          () => this.openSearch(), () => !this.loading && !this.failed)
        this.iconButton($r('app.media.nishi_sched_add'), '添加课程', $r('app.color.nishi_sched_brand_ink'),
          () => this.openAdd(), () => !this.loading && !this.failed)
      }
      .width('100%')
      .padding({ left: 4, right: 8, top: 5 })
    }
    Row() {
      this.textButton(() => this.mode === '周课表' ? '本周' : '今天', () => this.resetToday(), () => !this.busy)
      if (this.mode === '周课表') {
        this.iconButton($r('app.media.nishi_sched_bell'), '通知', $r('app.color.nishi_sched_brand_ink'),
          () => this.showSheet('notices'), () => !this.arranging)
        this.iconButton($r('app.media.nishi_sched_add'), '新增', $r('app.color.nishi_sched_brand_ink'),
          () => this.openAdd(), () => !this.arranging && !this.loading && !this.failed)
      }
      Blank().layoutWeight(1)
      ForEach(MODES, (title: string) => {
        Text(title)
          .fontSize(13)
          .lineHeight(24)
          .fontWeight(title === this.mode ? FontWeight.Medium : FontWeight.Normal)
          .fontColor(title === this.mode ? $r('app.color.nishi_sched_on_soft') : $r('app.color.nishi_sched_mid'))
          .backgroundColor(title === this.mode ? $r('app.color.nishi_sched_brand_soft') : Color.Transparent)
          .margin({ left: 4 })
          .padding({ left: 12, right: 12, top: 6, bottom: 6 })
          .borderRadius(12)
          .maxLines(1)
          .accessibilityText(title + (title === this.mode ? '，已选中' : ''))
          .onClick(() => this.switchMode(title))
      }, (title: string) => title)
    }
    .width('100%')
    .padding({ left: 8, right: 8, top: 2, bottom: 2 })
  }

  @Builder
  private arrangeHeader() {
    Row({ space: 8 }) {
      Circle().width(7).height(7).fill($r('app.color.nishi_sched_mark'))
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
        .backgroundColor('#33FFFFFF')
        .borderRadius(9)
        .padding({ left: 10, right: 10, top: 5, bottom: 5 })
        .onClick(() => { if (!this.busy) this.endArrange() })
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 9, bottom: 9 })
    .backgroundColor($r('app.color.nishi_sched_brand'))
  }

  @Builder
  private pageContents() {
    this.top()
    if (this.loading || this.failed) {
      Column({ space: 6 }) {
        Text(this.loading ? '正在读取课表…' : '课表暂时无法读取')
          .fontSize(13)
          .fontColor($r('app.color.nishi_sched_gray'))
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
            onCourse: (c: Course) => this.openDetails(c), onVisible: (d: string) => this.reportVisible(d)
          })
        } else if (this.mode === '月历') {
          ScheduleCalendarMonth({
            book: this.book, anchor: this.viewMonth, selected: this.selected, today: this.today,
            onPick: (date: string) => this.openDay(date)
          })
        } else {
          ScheduleWeek({
            book: this.book, plan: this.weekRows, focus: this.selected, today: this.today,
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
          book: this.book, draft: this.draft, busy: this.busy, problem: this.problem,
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
      .fontColor(selected() ? $r('app.color.nishi_sched_chip_text_on') : $r('app.color.nishi_sched_chip_text'))
      .backgroundColor(selected() ? $r('app.color.nishi_sched_chip_on') : $r('app.color.nishi_sched_chip'))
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
        .fontColor($r('app.color.nishi_sched_ink'))
        .width('100%')
      Text('学期')
        .fontSize(14)
        .fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.nishi_sched_ink'))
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
          .fontColor($r('app.color.nishi_sched_ink'))
          .layoutWeight(1)
        this.textButton(() => '回到本周', () => { this.resetToday(); this.closeSheet() }, () => !this.busy)
      }
      .width('100%')
      .margin({ top: 10 })
      if (teachingWeek(this.book, this.today) === 0) {
        Text(borderLabel(this.book, this.today, 0))
          .fontSize(12)
          .fontColor($r('app.color.nishi_sched_gray'))
      }
      if (this.problem) {
        Text(this.problem).fontSize(13).fontColor($r('app.color.nishi_sched_danger'))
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
  private detailLine(image: Resource, title: string, value: string) {
    Row({ space: 10 }) {
      Image(image).width(17).height(17).fillColor($r('app.color.nishi_sched_gray')).accessibilityLevel('no')
      Text(title).width(34).fontSize(13).fontColor($r('app.color.nishi_sched_gray'))
      Text(value)
        .layoutWeight(1)
        .fontSize(13)
        .lineHeight(18)
        .fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.nishi_sched_ink'))
    }
    .width('100%')
    .padding({ top: 6, bottom: 6 })
  }

  private monogram(): string {
    const first: string = this.detail.name.trim().charAt(0)
    return /[\u4e00-\u9fa5a-zA-Z]/.test(first) ? first.toUpperCase() : '课'
  }

  private courseIcon(): Resource | undefined {
    const name: string = cleanCourseName(this.detail.name).replace(/[《》〈〉<>\s]/g, '')
    if (/数学|高数|微积分|代数|几何|微分方程/.test(name)) return $r('app.media.nishi_sched_calculate')
    if (/统计|概率论|计量经济|数据分析/.test(name)) return $r('app.media.nishi_sched_stats')
    if (/物理|生物|化学|药学/.test(name)) return $r('app.media.nishi_sched_science')
    if (/程序设计|编程|数据结构|算法|软件|Python|Java|C语言|C\+\+|前端|后端/.test(name)) {
      return $r('app.media.nishi_sched_code')
    }
    if (/计算机|嵌入式|单片机/.test(name)) return $r('app.media.nishi_sched_computer')
    if (/思想政治|马克思|毛泽东|形势与政策|思想道德|法学|法律/.test(name)) return $r('app.media.nishi_sched_policy')
    if (/英语|外语|日语|俄语|法语|翻译/.test(name)) return $r('app.media.nishi_sched_translate')
    if (/音乐|声乐|乐理|钢琴/.test(name)) return $r('app.media.nishi_sched_music')
    if (/体育|田径|篮球|足球|游泳|瑜伽|羽毛球/.test(name)) return $r('app.media.nishi_sched_fitness')
    return undefined
  }

  @Builder
  private courseSheet() {
    Column() {
      Row({ space: 14 }) {
        Stack({ alignContent: Alignment.Center }) {
          if (this.courseIcon() !== undefined) {
            Image(this.courseIcon() ?? $r('app.media.nishi_sched_school'))
              .width(30)
              .height(30)
              .fillColor(paletteForAgenda(this.detail.name).title)
              .accessibilityLevel('no')
          } else {
            Text(this.monogram())
              .fontSize(23)
              .lineHeight(23)
              .fontWeight(FontWeight.Bold)
              .fontColor(paletteForAgenda(this.detail.name).title)
          }
        }
        .width(58)
        .height(58)
        .backgroundColor(paletteForAgenda(this.detail.name).container)
        .borderRadius(17)
        .border({ width: 1, color: '#47' + paletteForAgenda(this.detail.name).title.slice(1) })
        Column({ space: 3 }) {
          Text(this.detail.name)
            .width('100%')
            .fontSize(19)
            .lineHeight(25)
            .fontWeight(FontWeight.Bold)
            .fontColor($r('app.color.nishi_sched_ink'))
            .maxLines(2)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text((this.detail.teacher || '教师待定') + ' · ' + (this.detail.place || '教室待定'))
            .fontSize(13)
            .lineHeight(18)
            .fontColor($r('app.color.nishi_sched_mid'))
            .width('100%')
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .layoutWeight(1)
        .alignItems(HorizontalAlign.Start)
      }
      .width('100%')
      .margin({ bottom: 16 })
      this.detailLine($r('app.media.nishi_sched_clock'), '时间', '周' + CN_DAYS[this.detail.day - 1] + ' ' +
        periodStart(this.detail.first, this.book) + ' – ' + periodEnd(this.detail.last, this.book) + '（' +
        this.detail.first.toString() + '-' + this.detail.last.toString() + '节）')
      this.detailLine($r('app.media.nishi_sched_note'), '周次', formatWeeks(this.detail.weeks) + '周')
      this.detailLine($r('app.media.nishi_sched_location'), '地点', this.detail.place || '—')
      this.detailLine($r('app.media.nishi_sched_person'), '教师', this.detail.teacher || '—')
      this.detailLine($r('app.media.nishi_sched_campus'), '校区', this.detail.campus || '—')
      this.detailLine($r('app.media.nishi_sched_school'), '教学班', this.detail.className || '—')
      if (!this.detail.hidden && this.detail.id > 0) {
        this.textButton(() => '隐藏这门课', () => this.hideCurrent(), () => !this.busy)
      }
      if (this.problem) {
        Text(this.problem).fontSize(13).fontColor($r('app.color.nishi_sched_danger'))
      }
      Blank().height(18)
      CourseNotes({ courseName: this.detail.name })
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .padding({ left: 20, right: 20, bottom: 28 })
  }

  @Builder
  private daySheet() {
    Column() {
      Text(longWeekday(this.dayShown) + ' ' + shortDate(this.dayShown))
        .fontSize(22)
        .lineHeight(28)
        .fontWeight(FontWeight.Bold)
        .fontColor($r('app.color.nishi_sched_ink'))
      Text(lunar.text(this.dayShown, true))
        .fontSize(14)
        .fontColor($r('app.color.nishi_sched_gray'))
      Blank().height(12)
      if (this.dayRows.length === 0) {
        Text('这一天没有课程')
          .fontSize(14)
          .fontColor($r('app.color.nishi_sched_gray'))
          .padding({ top: 20, bottom: 20 })
      } else {
        ForEach(this.dayRows, (c: Course, i: number) => {
          ScheduleAgendaCourse({ course: c, book: this.book, onPick: (course: Course) => this.openDetails(course) })
          if (i < this.dayRows.length - 1) {
            Divider().color($r('app.color.nishi_sched_line'))
          }
        }, (c: Course) => c.id.toString())
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .padding({ left: 20, right: 20, bottom: 28 })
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
    } else {
      Scroll() {
        Column() {
          if (this.sheetKind === 'week') {
            this.weekSheet()
          } else if (this.sheetKind === 'detail') {
            this.courseSheet()
          } else if (this.sheetKind === 'day') {
            this.daySheet()
          }
        }
        .width('100%')
      }
      .width('100%')
      .scrollBar(BarState.Auto)
    }
  }

  @Builder
  private formField(title: string, value: () => string, max: number, numeric: boolean, update: (text: string) => void) {
    Column({ space: 2 }) {
      Text(title)
        .fontSize(numeric ? 11 : 12)
        .fontColor($r('app.color.nishi_sched_gray'))
        .width('100%')
      TextInput({ text: value(), placeholder: title })
        .fontSize(14)
        .height(40)
        .type(numeric ? InputType.Number : InputType.Normal)
        .maxLength(max)
        .fontColor($r('app.color.nishi_sched_ink'))
        .placeholderColor($r('app.color.nishi_sched_gray'))
        .backgroundColor(Color.Transparent)
        .border({ width: 1, color: $r('app.color.nishi_sched_gray') })
        .borderRadius(5)
        .onChange((text: string) => update(numeric ? text.replace(/\D/g, '').slice(0, 2) : text))
    }
    .width('100%')
    .layoutWeight(1)
  }

  @Builder
  private searchDialog() {
    TextInput({ text: this.query, placeholder: '课程、教师或教室' })
      .fontSize(14)
      .height(52)
      .maxLength(40)
      .fontColor($r('app.color.nishi_sched_ink'))
      .placeholderColor($r('app.color.nishi_sched_gray'))
      .backgroundColor(Color.Transparent)
      .border({ width: 1, color: $r('app.color.nishi_sched_gray') })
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
            .fontColor($r('app.color.nishi_sched_gray'))
            .padding({ top: 12, bottom: 12 })
        }
      } else {
        ForEach(this.searchRows, (c: Course) => {
          ListItem() {
            Column({ space: 3 }) {
              Text(c.name)
                .fontSize(14)
                .fontWeight(FontWeight.Medium)
                .fontColor($r('app.color.nishi_sched_ink'))
              Text([c.teacher, c.place, formatWeeks(c.weeks) + '周'].filter((raw: string) => raw !== '').join(' · '))
                .fontSize(12)
                .fontColor($r('app.color.nishi_sched_gray'))
            }
            .width('100%')
            .alignItems(HorizontalAlign.Start)
            .padding({ top: 12, bottom: 12 })
            .onClick(() => {
              const target: string = searchDate(this.book, c, this.today)
              this.closeDialog()
              if (target) this.goList(target)
              else if (this.mode !== '日程') this.goList(this.selected)
              this.openDetails(c)
            })
          }
        }, (c: Course) => c.id.toString())
      }
    }
    .height(360)
    .constraintSize({ maxHeight: '48%' })
    .width('100%')
    .scrollBar(BarState.Auto)
  }

  @Builder
  private addDialog() {
    Scroll() {
      Column({ space: 8 }) {
        Column() {
          this.formField('课程名', () => this.formName, 40, false, (s: string) => { this.formName = s })
        }
        .width('100%')
        Column() {
          this.formField('教室', () => this.formPlace, 50, false, (s: string) => { this.formPlace = s })
        }
        .width('100%')
        Column() {
          this.formField('教师', () => this.formTeacher, 30, false, (s: string) => { this.formTeacher = s })
        }
        .width('100%')
        Row({ space: 6 }) {
          this.formField('星期', () => this.formDay, 2, true, (s: string) => { this.formDay = s })
          this.formField('开始节', () => this.formFirst, 2, true, (s: string) => { this.formFirst = s })
          this.formField('结束节', () => this.formLast, 2, true, (s: string) => { this.formLast = s })
        }
        .width('100%')
        Row({ space: 8 }) {
          this.formField('开始周', () => this.formFrom, 2, true, (s: string) => { this.formFrom = s })
          this.formField('结束周', () => this.formThrough, 2, true, (s: string) => { this.formThrough = s })
        }
        .width('100%')
        Text('星期用 1–7 表示周一至周日。')
          .width('100%')
          .fontSize(12)
          .fontColor($r('app.color.nishi_sched_gray'))
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
    .constraintSize({ maxHeight: '58%' })
    .scrollBar(BarState.Auto)
  }

  @Builder
  private dialogContents() {
    Stack({ alignContent: Alignment.Center }) {
      Row()
        .width('100%')
        .height('100%')
        .backgroundColor('#52000000')
        .onClick(() => { if (!this.busy) this.closeDialog() })
      Column({ space: 10 }) {
        Text(this.dialogKind === 'search' ? '搜索课程' : '添加课程')
          .fontSize(22)
          .lineHeight(28)
          .fontWeight(FontWeight.Bold)
          .fontColor($r('app.color.nishi_sched_ink'))
          .width('100%')
        if (this.dialogKind === 'search') {
          this.searchDialog()
        } else {
          this.addDialog()
        }
        if (this.problem) {
          Text(this.problem).fontSize(12).fontColor($r('app.color.nishi_sched_danger')).width('100%')
        }
        Row() {
          Blank().layoutWeight(1)
          this.textButton(() => this.dialogKind === 'search' ? '关闭' : '取消', () => this.closeDialog(), () => !this.busy)
          if (this.dialogKind === 'add') {
            this.textButton(() => '保存', () => this.saveForm(), () => !this.busy && this.formName.trim().length > 0)
          }
        }
        .width('100%')
      }
      .width('85%')
      .constraintSize({ maxWidth: 420 })
      .borderRadius(28)
      .padding(24)
      .backgroundColor($r('app.color.nishi_sched_sheet'))
    }
    .width('100%')
    .height('100%')
  }

  build() {
    Column() {
      this.pageContents()
    }
    .width('100%')
    .height('100%')
    .alignItems(HorizontalAlign.Start)
    .linearGradient({
      angle: 180,
      colors: [
        [$r('app.color.nishi_sched_top'), 0],
        [$r('app.color.nishi_sched_canvas'), 0.44],
        [$r('app.color.nishi_sched_canvas'), 1]
      ]
    })
    .bindSheet(this.sheetOpen, this.sheetContents(), {
      height: this.sheetKind === 'notices' ? SheetSize.LARGE : SheetSize.FIT_CONTENT,
      backgroundColor: $r('app.color.nishi_sched_sheet'),
      maskColor: '#52000000',
      showClose: false,
      dragBar: true,
      onDisappear: () => { this.sheetOpen = false; this.guard() }
    })
    .bindContentCover(this.dialogOpen, this.dialogContents(), {
      modalTransition: ModalTransition.ALPHA,
      backgroundColor: Color.Transparent,
      onDisappear: () => { this.dialogOpen = false; this.guard() }
    })
  }
}
