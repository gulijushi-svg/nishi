import { common } from '@kit.AbilityKit'
import {
  COURSE_NOTE_PHOTOS_LIMIT, StudyBook, StudyEntry, alarmText, copyEntry, courseNotes, photoRefs,
  quickCourseAlarm, setPhotoRefs, typeLabel
} from './StudyModel'
import { readStudyBook } from './StudyStore'
import { changeStudyEntry, StudyChange } from './StudyChanges'
import { localPhotoURI, pickStudyPhoto } from './StudyPhoto'

/** Android notes belong to a course, not to the 学习 tab. */
@Component
export struct CourseNotes {
  @Prop @Watch('courseChanged') courseName: string = ''
  @StorageProp('nishiCourseNoteBack') @Watch('requestDismiss') backSignal: number = 0
  @StorageProp('nishiStudyRevision') @Watch('reload') revision: number = 0
  @State private book: StudyBook = new StudyBook()
  @State private notes: StudyEntry[] = []
  @State private draft: StudyEntry = new StudyEntry()
  @State private selectedUris: string[] = []
  @State private retainedFiles: string[] = []
  @State private open: boolean = false
  @State private listing: boolean = false
  @State private busy: boolean = false
  @State private ready: boolean = false
  @State private discard: boolean = false
  @State private deleting: boolean = false
  @State private wasEdited: boolean = false
  @State private message: string = ''
  @State private preview: string = ''
  private alive: boolean = false
  private ticket: number = 0

  aboutToAppear(): void {
    this.alive = true
    this.reload()
  }

  aboutToDisappear(): void {
    this.alive = false
    this.ticket++
    AppStorage.setOrCreate<boolean>('nishiCourseNoteEditing', false)
  }

  private courseChanged(): void {
    this.closeEditor()
    this.reload()
  }

  private async reload(): Promise<void> {
    if (!this.alive || this.busy) return
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    const ticket: number = ++this.ticket
    const name: string = this.courseName
    try {
      const loaded: StudyBook = await readStudyBook(ctx)
      if (!this.alive || ticket !== this.ticket || name !== this.courseName) return
      this.book = loaded
      this.notes = courseNotes(loaded, name)
      this.ready = true
    } catch {
      if (!this.alive || ticket !== this.ticket) return
      this.message = '课程笔记暂不可用，未改动旧记录'
      this.ready = false
    }
  }

  private enterEditor(old?: StudyEntry, fromList: boolean = false): void {
    if (!this.ready || this.busy || this.courseName === '') return
    this.draft = old === undefined ? new StudyEntry() : copyEntry(old)
    if (old === undefined) this.draft.kind = 'note'
    this.draft.course = this.courseName
    this.selectedUris = []
    this.retainedFiles = photoRefs(this.draft)
    this.listing = fromList
    this.wasEdited = false
    this.discard = false
    this.deleting = false
    this.preview = ''
    this.message = ''
    this.open = true
    AppStorage.setOrCreate<boolean>('nishiCourseNoteEditing', true)
  }

  private requestDismiss(): void {
    if (!this.open || this.busy) return
    if (this.preview !== '') { this.preview = ''; return }
    if (this.wasEdited) this.discard = true
    else this.closeEditor()
  }

  private closeEditor(): void {
    this.open = false
    this.listing = false
    this.discard = false
    this.deleting = false
    this.preview = ''
    this.wasEdited = false
    this.selectedUris = []
    this.retainedFiles = []
    AppStorage.setOrCreate<boolean>('nishiCourseNoteEditing', false)
  }

  private editKind(kind: string): void {
    const next: StudyEntry = copyEntry(this.draft)
    next.kind = kind
    if (kind !== 'task') next.due = ''
    this.draft = next
    this.wasEdited = true
  }

  private editBody(body: string): void {
    const next: StudyEntry = copyEntry(this.draft)
    next.body = body
    this.draft = next
    this.wasEdited = true
  }

  private setAlarm(time: number): void {
    const next: StudyEntry = copyEntry(this.draft)
    next.alarmAt = time
    if (time === 0) next.alarmId = -1
    else next.done = false
    this.draft = next
    this.wasEdited = true
  }

  private alarmPicker(): void {
    const now: number = Date.now()
    const initial: Date = new Date(this.draft.alarmAt > now ? this.draft.alarmAt : quickCourseAlarm(1, now))
    this.getUIContext().showDatePickerDialog({
      showTime: true, useMilitaryTime: true, start: new Date(now), end: new Date(2200, 11, 31), selected: initial,
      onDateAccept: (value: Date) => {
        if (this.alive && this.open && !this.busy) this.setAlarm(Math.floor(value.getTime() / 60000) * 60000)
      }
    })
  }

  private async addPhoto(): Promise<void> {
    if (this.busy || this.retainedFiles.length + this.selectedUris.length >= COURSE_NOTE_PHOTOS_LIMIT) return
    const ticket: number = ++this.ticket
    this.busy = true
    this.message = ''
    try {
      const uri: string = await pickStudyPhoto()
      if (!this.alive || !this.open || ticket !== this.ticket || uri === '') return
      if (this.selectedUris.includes(uri)) return
      this.selectedUris = this.selectedUris.concat([uri])
      this.wasEdited = true
    } catch {
      if (this.alive && ticket === this.ticket) this.message = '图片读取失败，请重试'
    } finally {
      if (this.alive && ticket === this.ticket) this.busy = false
    }
  }

  private photoSource(file: string): string {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    return file.startsWith('file://media/') ? file : (ctx === undefined ? '' : localPhotoURI(ctx, file))
  }

  private removePhoto(file: string): void {
    this.retainedFiles = this.retainedFiles.filter((name: string): boolean => name !== file)
    this.selectedUris = this.selectedUris.filter((uri: string): boolean => uri !== file)
    this.wasEdited = true
  }

  private readyToSave(): boolean {
    return this.draft.body.trim() !== '' || this.retainedFiles.length + this.selectedUris.length > 0
  }

  private async commit(row: StudyEntry, deleting: boolean, fromEditor: boolean): Promise<void> {
    if (this.busy || !this.ready || row.course !== this.courseName || row.kind === 'grade') return
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    const ticket: number = ++this.ticket
    this.busy = true
    this.message = ''
    try {
      const draft: StudyEntry = copyEntry(row)
      if (fromEditor) setPhotoRefs(draft, this.retainedFiles)
      const staged: string[] = fromEditor && !deleting ? this.selectedUris : []
      const saved: StudyChange = await changeStudyEntry(ctx, this.book, draft, deleting, '', staged)
      if (!this.alive || ticket !== this.ticket) return
      this.book = saved.book
      this.notes = courseNotes(saved.book, this.courseName)
      this.message = saved.warning
      if (fromEditor) this.closeEditor()
    } catch (failure) {
      if (!this.alive || ticket !== this.ticket) return
      const code: string = failure instanceof Error ? failure.message : ''
      if (code === 'PHOTO_SAVE_FAILED') this.message = '图片保存失败，请重选较小的图片'
      else if (code === 'PHOTO_LIMIT') this.message = '可添加的图片已达上限'
      else if (code === 'NOTIFICATIONS_OFF') this.message = '系统通知未开启，允许通知或关闭提醒后再保存'
      else if (code === 'NOTE_LIMIT' || code === 'REMINDER_LIMIT' || code === 'REMINDER_UNAVAILABLE') {
        this.message = '系统提醒额度或权限受限，未保存。可关闭提醒后再试。'
      } else if (code === 'PAST_REMINDER') this.message = '请选择未来的提醒时间'
      else if (code === 'STALE_BOOK' || code === 'STALE_ENTRY') {
        this.message = '课程笔记已有更新，未覆盖原数据'
        this.busy = false
        this.reload()
      }
      else this.message = '未能保存，原有笔记未改动'
    } finally {
      if (this.alive && ticket === this.ticket) this.busy = false
    }
  }

  private toggleComplete(row: StudyEntry): void {
    const next: StudyEntry = copyEntry(row)
    next.done = !next.done
    if (next.done) next.alarmId = -1
    this.commit(next, false, false)
  }

  @Builder
  private courseNoteRow(row: StudyEntry) {
    Row({ space: 8 }) {
      Button(row.done ? '✓' : '○').height(43).width(42).fontSize(16).borderRadius(22)
        .backgroundColor($r('app.color.nishi_surface_alt')).fontColor($r('app.color.nishi_accent'))
        .accessibilityText(row.done ? '取消完成' : '标记完成').onClick(() => this.toggleComplete(row))
      Column({ space: 4 }) {
        Text(typeLabel(row.kind) + (row.alarmAt > 0 ? '  ·  ' + alarmText(row.alarmAt).slice(5) : ''))
          .fontSize(11).fontColor($r('app.color.nishi_accent'))
        Text(row.body.trim() === '' ? photoRefs(row).length + ' 张图片' : row.body)
          .fontSize(14).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('app.color.nishi_text'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start).padding({ top: 4, bottom: 4 })
        .onClick(() => this.enterEditor(row))
      if (photoRefs(row).length > 0) {
        Image(this.photoSource(photoRefs(row)[0])).width(36).height(36).borderRadius(7).objectFit(ImageFit.Cover)
          .onClick(() => this.enterEditor(row))
      }
    }.width('100%').padding({ left: 4, right: 9, top: 4, bottom: 4 })
      .borderRadius(12).backgroundColor($r('app.color.nishi_surface'))
  }

  @Builder
  private noteKind(kind: string) {
    Button(typeLabel(kind)).height(43).layoutWeight(1).fontSize(13).borderRadius(12)
      .backgroundColor(this.draft.kind === kind ? $r('app.color.nishi_accent_soft') : Color.Transparent)
      .fontColor(this.draft.kind === kind ? $r('app.color.nishi_accent') : $r('app.color.nishi_muted'))
      .onClick(() => this.editKind(kind))
  }

  @Builder
  private noteImage(file: string) {
    Stack({ alignContent: Alignment.TopEnd }) {
      Image(this.photoSource(file)).width(72).height(72).borderRadius(12).objectFit(ImageFit.Cover)
        .accessibilityText('笔记图片').onClick(() => { this.preview = file })
      Button('×').height(34).width(34).fontSize(14).borderRadius(17).accessibilityText('移除图片')
        .backgroundColor($r('app.color.nishi_surface')).fontColor($r('app.color.nishi_text')).onClick(() => this.removePhoto(file))
    }.width(76).height(77)
  }

  @Builder
  private alarmShortcut(label: string, choice: number) {
    Button(label).height(40).fontSize(12).borderRadius(17)
      .backgroundColor($r('app.color.nishi_surface_alt')).fontColor($r('app.color.nishi_muted'))
      .onClick(() => { if (choice === -1) this.alarmPicker(); else this.setAlarm(quickCourseAlarm(choice)) })
  }

  @Builder
  private noteEditor() {
    Scroll() {
      Column({ space: 11 }) {
        if (this.preview !== '') {
          Button('关闭图片').height(44).fontSize(14).onClick(() => { this.preview = '' })
          Image(this.photoSource(this.preview)).width('100%').height(430).objectFit(ImageFit.Contain)
        } else if (this.listing) {
          Row() {
            Text('课程笔记').fontSize(17).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_text')).layoutWeight(1)
            Button('记一条').height(42).fontSize(13).onClick(() => { this.listing = false })
          }.width('100%')
          ForEach(this.notes, (row: StudyEntry) => { this.courseNoteRow(row) },
            (row: StudyEntry): string => row.id + ':' + row.editedAt)
        } else {
          Row({ space: 10 }) {
            Image($r('app.media.ni_notes')).width(34).height(34).padding(7)
              .borderRadius(10).backgroundColor($r('app.color.nishi_accent_soft'))
            Column({ space: 3 }) {
              Text(this.draft.id === 0 ? '记一条' : '编辑').fontSize(17).fontWeight(FontWeight.Bold)
                .fontColor($r('app.color.nishi_text'))
              Text(this.courseName).fontSize(12).fontColor($r('app.color.nishi_muted'))
            }.layoutWeight(1).alignItems(HorizontalAlign.Start)
            if (this.draft.id > 0) {
              Button('删除').height(41).fontSize(13).backgroundColor(Color.Transparent)
                .fontColor($r('app.color.nishi_danger')).onClick(() => { this.deleting = true })
            }
            Button('×').width(43).height(43).fontSize(19).accessibilityText('关闭笔记编辑')
              .backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_muted')).onClick(() => this.requestDismiss())
          }.width('100%')
          Row({ space: 3 }) { this.noteKind('task'); this.noteKind('note'); this.noteKind('focus') }
            .width('100%').padding(3).borderRadius(13).backgroundColor($r('app.color.nishi_surface_alt'))
          TextArea({ text: this.draft.body, placeholder: '例如：第三章习题 1-8 题，周四交' })
            .height(126).fontSize(15).maxLength(2000).backgroundColor($r('app.color.nishi_surface'))
            .fontColor($r('app.color.nishi_text')).placeholderColor($r('app.color.nishi_muted'))
            .accessibilityText('内容').onChange((value: string) => this.editBody(value))
          Scroll() {
            Row({ space: 7 }) {
              ForEach(this.retainedFiles.concat(this.selectedUris), (file: string) => { this.noteImage(file) },
                (file: string): string => file)
              if (this.retainedFiles.length + this.selectedUris.length < COURSE_NOTE_PHOTOS_LIMIT) {
                Button('＋ 图片').height(70).width(76).fontSize(13).borderRadius(12)
                  .backgroundColor($r('app.color.nishi_surface_alt')).fontColor($r('app.color.nishi_muted'))
                  .onClick(() => this.addPhoto())
              }
            }
          }.width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
          Row({ space: 8 }) {
            Image($r('app.media.ni_bell')).width(16).height(16)
            Text(this.draft.alarmAt > 0 ? '提醒：' + alarmText(this.draft.alarmAt) : '不提醒')
              .fontSize(13).fontColor($r('app.color.nishi_text')).layoutWeight(1)
            Button(this.draft.alarmAt > 0 ? '关闭' : '加提醒').height(43).fontSize(13).borderRadius(20)
              .backgroundColor($r('app.color.nishi_surface')).fontColor($r('app.color.nishi_text'))
              .onClick(() => this.setAlarm(this.draft.alarmAt > 0 ? 0 : quickCourseAlarm(1)))
          }.width('100%').padding({ left: 10, right: 8, top: 2, bottom: 2 })
            .borderRadius(12).backgroundColor($r('app.color.nishi_surface_alt'))
          if (this.draft.alarmAt > 0) {
            Scroll() {
              Row({ space: 5 }) {
                this.alarmShortcut('今晚 20:00', 0)
                this.alarmShortcut('明天 8:00', 1)
                this.alarmShortcut('后天 8:00', 2)
                this.alarmShortcut('本周末', 3)
                this.alarmShortcut('自定义…', -1)
              }
            }.width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
            Text('到点会发一条系统通知').fontSize(11).fontColor($r('app.color.nishi_muted'))
          }
          if (this.discard || this.deleting) {
            Text(this.deleting ? '删除这条笔记？' : '放弃未保存的内容？')
              .fontSize(14).fontColor($r('app.color.nishi_danger'))
            Row({ space: 8 }) {
              Button('取消').height(44).layoutWeight(1).onClick(() => { this.discard = false; this.deleting = false })
              Button(this.deleting ? '确认删除' : '放弃').height(44).layoutWeight(1)
                .onClick(() => { if (this.deleting) this.commit(this.draft, true, true); else this.closeEditor() })
            }.width('100%')
          }
          if (this.message !== '') {
            Text(this.message).fontSize(13).lineHeight(19).fontColor($r('app.color.nishi_danger'))
          }
          Button(this.busy ? '正在处理…' : this.readyToSave() ? '保存' : '写点内容或加张图')
            .width('100%').height(47).fontSize(15).borderRadius(14).enabled(!this.busy && this.readyToSave())
            .backgroundColor($r('app.color.nishi_action')).fontColor($r('app.color.nishi_on_action'))
            .onClick(() => this.commit(this.draft, false, true))
        }
      }.width('100%').padding({ left: 16, right: 16, top: 12, bottom: 22 }).alignItems(HorizontalAlign.Start)
        .enabled(!this.busy)
    }.width('100%').height('100%').scrollBar(BarState.Off).backgroundColor($r('app.color.nishi_bg'))
  }

  build() {
    Column({ space: 8 }) {
      Row({ space: 8 }) {
        Text('课程笔记').fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_text'))
        if (this.notes.length > 0) {
          Text(this.notes.filter((row: StudyEntry): boolean => !row.done).length + '/' + this.notes.length)
            .fontSize(11).fontColor($r('app.color.nishi_muted'))
        }
        Blank()
        Button('添加').height(42).fontSize(13).borderRadius(21).enabled(this.ready)
          .backgroundColor($r('app.color.nishi_action')).fontColor($r('app.color.nishi_on_action'))
          .onClick(() => this.enterEditor(undefined, this.notes.length > 4))
      }.width('100%')
      if (this.notes.length === 0 && this.ready) {
        Text('还没有记录。可以记作业、课堂笔记或考点，也能贴图片、加提醒。')
          .fontSize(13).lineHeight(19).fontColor($r('app.color.nishi_muted'))
      }
      ForEach(this.notes.slice(0, 4), (row: StudyEntry) => { this.courseNoteRow(row) },
        (row: StudyEntry): string => row.id + ':' + row.editedAt)
      if (this.notes.length > 4) {
        Text('还有 ' + (this.notes.length - 4) + ' 条，点「添加」进入列表查看')
          .fontSize(11).fontColor($r('app.color.nishi_muted'))
      }
      if (!this.open && this.message !== '') {
        Text(this.message).fontSize(12).lineHeight(18).fontColor($r('app.color.nishi_warning'))
      }
    }.width('100%').padding(13).alignItems(HorizontalAlign.Start).borderRadius(19)
      .backgroundColor($r('app.color.nishi_surface_alt')).border({ width: 1, color: $r('app.color.nishi_line') })
      .bindSheet(this.open, this.noteEditor(), {
        height: SheetSize.LARGE, showClose: false, dragBar: true,
        backgroundColor: $r('app.color.nishi_bg'),
        onWillDismiss: (action: DismissSheetAction) => {
          if (this.busy) return
          if (this.wasEdited) this.discard = true
          else { this.closeEditor(); action.dismiss() }
        }
      })
  }
}
