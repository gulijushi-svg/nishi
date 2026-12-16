import { common } from '@kit.AbilityKit'
import {
  COURSE_NOTE_PHOTOS_LIMIT, StudyBook, StudyEntry, alarmText, copyEntry, courseNotes, photoRefs,
  quickCourseAlarm, setPhotoRefs, typeLabel
} from './StudyModel'
import { readStudyBook } from './StudyStore'
import { changeStudyEntry, StudyChange } from './StudyChanges'
import { localPhotoURI, pickStudyPhoto } from './StudyPhoto'
import { IOSIconBadge, IOSStatusPill } from '../../ui/ios/IOSVisuals'

/** SwiftUI CourseDetailSheet notes section + rich Harmony photo/reminder editor sheet. */
@Component
export struct CourseNotes {
  @Prop @Watch('courseChanged') courseName: string = ''
  @StorageProp('nishiCourseNoteBack') @Watch('requestDismiss') backSignal: number = 0
  @StorageProp('nishiStudyRevision') @Watch('reload') revision: number = 0
  @StorageProp('nishiDemoMode') @Watch('reload') demo: boolean = false
  @State private book: StudyBook = new StudyBook()
  @State private notes: StudyEntry[] = []
  @State private quickKind: string = 'note'
  @State private quickBody: string = ''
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
    this.quickBody = ''
    this.quickKind = 'note'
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
    if (old === undefined) {
      this.draft.kind = this.quickKind
      this.draft.body = this.quickBody.trim()
    }
    this.draft.course = this.courseName
    this.selectedUris = []
    this.retainedFiles = photoRefs(this.draft)
    this.listing = fromList
    this.wasEdited = old === undefined && this.draft.body !== ''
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
    if (this.demo || AppStorage.get<boolean>('nishiDemoMode')) {
      this.message = '退出离线演示后可添加照片'
      return
    }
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

  private quickAdd(): void {
    const trimmed: string = this.quickBody.trim()
    if (!this.ready || this.busy || this.courseName === '' || trimmed === '') return
    const entry: StudyEntry = new StudyEntry()
    entry.course = this.courseName
    entry.kind = this.quickKind
    entry.body = trimmed
    this.commit(entry, false, false, true)
  }

  private async commit(row: StudyEntry, deleting: boolean, fromEditor: boolean, clearQuick: boolean = false): Promise<void> {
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
      if (clearQuick) this.quickBody = ''
      if (fromEditor) {
        if (this.draft.id === 0) this.quickBody = ''
        this.closeEditor()
      }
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
      } else this.message = '未能保存，原有笔记未改动'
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

  private kindTint(kind: string): Resource {
    if (kind === 'focus') return $r('app.color.nishi_ios_orange')
    if (kind === 'task') return $r('app.color.nishi_ios_indigo')
    return $r('app.color.nishi_ios_accent_ink')
  }

  private kindBack(kind: string): Resource {
    if (kind === 'focus') return $r('app.color.nishi_ios_orange_soft')
    if (kind === 'task') return $r('app.color.nishi_ios_indigo_soft')
    return $r('app.color.nishi_ios_accent_soft')
  }

  @Builder
  private courseNoteRow(row: StudyEntry) {
    Row({ space: 6 }) {
      Button({ type: ButtonType.Circle }) {
        Stack() {
          if (row.done) Text('✓').fontSize(13).fontWeight(700).fontColor(Color.White)
        }.width(22).height(22).borderRadius(11).border({ width: 1.5,
          color: row.done ? $r('app.color.nishi_ios_green') : $r('app.color.nishi_ios_tertiary') })
          .backgroundColor(row.done ? $r('app.color.nishi_ios_green') : Color.Transparent)
      }.width(42).height(42).padding(0).backgroundColor(Color.Transparent)
        .accessibilityText(row.done ? '取消完成' : '标记完成')
        .enabled(!this.busy).onClick(() => this.toggleComplete(row))
      Column({ space: 5 }) {
        Row({ space: 6 }) {
          IOSStatusPill({ text: typeLabel(row.kind), tint: this.kindTint(row.kind), back: this.kindBack(row.kind) })
          if (row.alarmAt > 0) {
            Text(alarmText(row.alarmAt).slice(5)).fontSize(11).fontColor($r('app.color.nishi_ios_orange'))
          }
          if (photoRefs(row).length > 0) {
            Text(photoRefs(row).length + ' 张图').fontSize(11).fontColor($r('app.color.nishi_ios_secondary'))
          }
        }
        Text(row.body.trim() === '' ? photoRefs(row).length + ' 张图片' : row.body)
          .fontSize(15).lineHeight(21).maxLines(3).textOverflow({ overflow: TextOverflow.Ellipsis })
          .fontColor(row.done ? $r('app.color.nishi_ios_secondary') : $r('app.color.nishi_ios_ink'))
          .decoration({ type: row.done ? TextDecorationType.LineThrough : TextDecorationType.None })
      }.layoutWeight(1).alignItems(HorizontalAlign.Start).padding({ top: 4, bottom: 4 })
        .onClick(() => this.enterEditor(row))
      if (photoRefs(row).length > 0) {
        Image(this.photoSource(photoRefs(row)[0])).width(36).height(36).borderRadius(8).objectFit(ImageFit.Cover)
          .onClick(() => this.enterEditor(row))
      }
      Image($r('app.media.nishi_ios_arrow')).width(12).height(12).accessibilityLevel('no')
    }.width('100%').alignItems(VerticalAlign.Top).padding({ left: 6, right: 14, top: 8, bottom: 8 })
  }

  @Builder
  private quickKindTab(kind: string) {
    Button({ type: ButtonType.Normal }) {
      Text(typeLabel(kind)).fontSize(13).fontWeight(this.quickKind === kind ? 600 : 400)
        .fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center).width('100%')
        .constraintSize({ minHeight: 28 }).borderRadius(7)
        .backgroundColor(this.quickKind === kind ? $r('app.color.nishi_ios_card') : Color.Transparent)
    }.layoutWeight(1).constraintSize({ minHeight: 32 }).padding(0).backgroundColor(Color.Transparent)
      .accessibilityText(typeLabel(kind) + (this.quickKind === kind ? '，已选中' : ''))
      .onClick(() => { this.quickKind = kind })
  }

  @Builder
  private noteKind(kind: string) {
    Button({ type: ButtonType.Normal }) {
      Text(typeLabel(kind)).fontSize(13).fontWeight(this.draft.kind === kind ? 600 : 400)
        .fontColor($r('app.color.nishi_ios_ink')).textAlign(TextAlign.Center).width('100%')
        .constraintSize({ minHeight: 30 }).borderRadius(8)
        .backgroundColor(this.draft.kind === kind ? $r('app.color.nishi_ios_card') : Color.Transparent)
    }.layoutWeight(1).constraintSize({ minHeight: 34 }).padding(0).backgroundColor(Color.Transparent)
      .onClick(() => this.editKind(kind))
  }

  @Builder
  private noteImage(file: string) {
    Stack({ alignContent: Alignment.TopEnd }) {
      Image(this.photoSource(file)).width(72).height(72).borderRadius(12).objectFit(ImageFit.Cover)
        .accessibilityText('笔记图片').onClick(() => { this.preview = file })
      Button('×').height(28).width(28).fontSize(14).borderRadius(14).accessibilityText('移除图片')
        .backgroundColor($r('app.color.nishi_ios_card')).fontColor($r('app.color.nishi_ios_ink'))
        .onClick(() => this.removePhoto(file))
    }.width(76).height(76)
  }

  @Builder
  private alarmShortcut(label: string, choice: number) {
    Button(label).height(36).fontSize(12).borderRadius(18)
      .backgroundColor($r('app.color.nishi_ios_surface')).fontColor($r('app.color.nishi_ios_ink'))
      .onClick(() => { if (choice === -1) this.alarmPicker(); else this.setAlarm(quickCourseAlarm(choice)) })
  }

  @Builder
  private noteEditor() {
    Column() {
      Stack({ alignContent: Alignment.Center }) {
        Text(this.preview !== '' ? '查看图片' : this.listing ? '全部课程笔记' : this.draft.id === 0 ? '新建笔记' : '编辑笔记')
          .fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
        Row() {
          Button(this.preview !== '' ? '返回' : '取消', { type: ButtonType.Normal })
            .fontSize(16).fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
            .constraintSize({ minHeight: 44 }).enabled(!this.busy).onClick(() => this.requestDismiss())
          Blank().layoutWeight(1)
          if (this.listing && this.preview === '') {
            Button('记一条', { type: ButtonType.Normal })
              .fontSize(16).fontWeight(600).fontColor($r('app.color.nishi_ios_accent_ink'))
              .backgroundColor(Color.Transparent).constraintSize({ minHeight: 44 })
              .onClick(() => { this.listing = false })
          } else if (this.preview === '' && this.draft.id > 0) {
            Button('删除', { type: ButtonType.Normal })
              .fontSize(16).fontColor($r('app.color.nishi_ios_red'))
              .backgroundColor(Color.Transparent).constraintSize({ minHeight: 44 })
              .enabled(!this.busy).onClick(() => { this.deleting = true })
          }
        }.width('100%')
      }.width('100%').padding({ left: 16, right: 16, top: 4, bottom: 4 })
        .backgroundColor($r('app.color.nishi_ios_canvas'))

      Scroll() {
        Column({ space: 14 }) {
          if (this.preview !== '') {
            Image(this.photoSource(this.preview)).width('100%').height(430).objectFit(ImageFit.Contain)
              .borderRadius(12).backgroundColor($r('app.color.nishi_ios_card'))
          } else if (this.listing) {
            Column() {
              ForEach(this.notes, (row: StudyEntry, index: number) => {
                this.courseNoteRow(row)
                if (index < this.notes.length - 1) {
                  Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 54 })
                }
              }, (row: StudyEntry): string => row.id + ':' + row.editedAt + ':' + (row.done ? '1' : '0') + ':' + this.book.revision)
            }.width('100%').borderRadius(12).backgroundColor($r('app.color.nishi_ios_card'))
          } else {
            Row({ space: 10 }) {
              IOSIconBadge({ icon: $r('app.media.nishi_ios_pencil'), tint: $r('app.color.nishi_ios_accent'),
                back: $r('app.color.nishi_ios_accent_soft'), badgeSize: 34 })
              Column({ space: 2 }) {
                Text(this.courseName).fontSize(16).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
                Text('课程笔记、作业与提醒').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
              }.layoutWeight(1).alignItems(HorizontalAlign.Start)
            }.width('100%').padding(14).borderRadius(12).backgroundColor($r('app.color.nishi_ios_card'))

            Column({ space: 10 }) {
              Row({ space: 2 }) { this.noteKind('task'); this.noteKind('note'); this.noteKind('focus') }
                .width('100%').padding(2).borderRadius(10).backgroundColor($r('app.color.nishi_ios_surface'))
              TextArea({ text: this.draft.body, placeholder: '记录作业、笔记或考点...' })
                .height(126).fontSize(15).maxLength(2000).backgroundColor($r('app.color.nishi_ios_surface'))
                .borderRadius(10).fontColor($r('app.color.nishi_ios_ink'))
                .placeholderColor($r('app.color.nishi_ios_secondary'))
                .accessibilityText('内容').onChange((value: string) => this.editBody(value))
            }.width('100%').padding(14).borderRadius(12).backgroundColor($r('app.color.nishi_ios_card'))

            Column({ space: 10 }) {
              Text('图片附件').fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
              Scroll() {
                Row({ space: 8 }) {
                  ForEach(this.retainedFiles.concat(this.selectedUris), (file: string) => { this.noteImage(file) },
                    (file: string): string => file)
                  if (this.retainedFiles.length + this.selectedUris.length < COURSE_NOTE_PHOTOS_LIMIT) {
                    Button('＋ 图片').height(72).width(76).fontSize(13).borderRadius(12)
                      .backgroundColor($r('app.color.nishi_ios_surface')).fontColor($r('app.color.nishi_ios_accent_ink'))
                      .onClick(() => this.addPhoto())
                  }
                }
              }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
            }.width('100%').padding(14).alignItems(HorizontalAlign.Start)
              .borderRadius(12).backgroundColor($r('app.color.nishi_ios_card'))

            Column({ space: 10 }) {
              Row({ space: 8 }) {
                Text(this.draft.alarmAt > 0 ? '提醒：' + alarmText(this.draft.alarmAt) : '不提醒')
                  .fontSize(15).fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
                Button(this.draft.alarmAt > 0 ? '关闭提醒' : '添加提醒').height(36).fontSize(13).borderRadius(18)
                  .backgroundColor($r('app.color.nishi_ios_accent_soft')).fontColor($r('app.color.nishi_ios_accent_ink'))
                  .onClick(() => this.setAlarm(this.draft.alarmAt > 0 ? 0 : quickCourseAlarm(1)))
              }.width('100%')
              if (this.draft.alarmAt > 0) {
                Scroll() {
                  Row({ space: 6 }) {
                    this.alarmShortcut('今晚 20:00', 0)
                    this.alarmShortcut('明天 8:00', 1)
                    this.alarmShortcut('后天 8:00', 2)
                    this.alarmShortcut('本周末', 3)
                    this.alarmShortcut('自定义…', -1)
                  }
                }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
                Text('到点会发一条系统通知').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
              }
            }.width('100%').padding(14).alignItems(HorizontalAlign.Start)
              .borderRadius(12).backgroundColor($r('app.color.nishi_ios_card'))

            if (this.discard || this.deleting) {
              Column({ space: 10 }) {
                Text(this.deleting ? '删除这条笔记？' : '放弃未保存的内容？')
                  .fontSize(14).fontWeight(600).fontColor($r('app.color.nishi_ios_red'))
                Row({ space: 10 }) {
                  Button('取消').height(42).layoutWeight(1).borderRadius(10)
                    .backgroundColor($r('app.color.nishi_ios_surface')).fontColor($r('app.color.nishi_ios_ink'))
                    .onClick(() => { this.discard = false; this.deleting = false })
                  Button(this.deleting ? '确认删除' : '放弃').height(42).layoutWeight(1).borderRadius(10)
                    .backgroundColor($r('app.color.nishi_ios_red_soft')).fontColor($r('app.color.nishi_ios_red'))
                    .onClick(() => { if (this.deleting) this.commit(this.draft, true, true); else this.closeEditor() })
                }.width('100%')
              }.width('100%').padding(14).alignItems(HorizontalAlign.Start)
                .borderRadius(12).backgroundColor($r('app.color.nishi_ios_card'))
            }
            if (this.message !== '') {
              Text(this.message).fontSize(13).lineHeight(19).fontColor($r('app.color.nishi_ios_red'))
                .width('100%').padding(10).borderRadius(12).backgroundColor($r('app.color.nishi_ios_red_soft'))
            }
            Button(this.busy ? '正在处理…' : this.readyToSave() ? '保存' : '写点内容或加张图')
              .width('100%').height(46).fontSize(16).fontWeight(600).borderRadius(12)
              .enabled(!this.busy && this.readyToSave())
              .backgroundColor(this.readyToSave() ? $r('app.color.nishi_ios_login_button') : $r('app.color.nishi_ios_surface'))
              .fontColor(this.readyToSave() ? Color.White : $r('app.color.nishi_ios_secondary'))
              .onClick(() => this.commit(this.draft, false, true))
          }
        }.width('100%').padding({ left: 16, right: 16, top: 8, bottom: 26 }).alignItems(HorizontalAlign.Start)
          .enabled(!this.busy)
      }
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true }).width('100%').layoutWeight(1).scrollBar(BarState.Off)
    }.width('100%').height('100%').backgroundColor($r('app.color.nishi_ios_canvas'))
  }

  build() {
    Column() {
      if (this.notes.length === 0 && this.ready) {
        Text('暂无笔记，可在下方快速记录。')
          .fontSize(15).fontColor($r('app.color.nishi_ios_secondary'))
          .width('100%').padding({ left: 16, right: 16, top: 14, bottom: 14 })
      } else {
        ForEach(this.notes.slice(0, 4), (row: StudyEntry, index: number) => {
          this.courseNoteRow(row)
          if (index < Math.min(this.notes.length, 4) - 1) {
            Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 54 })
          }
        }, (row: StudyEntry): string => row.id + ':' + row.editedAt + ':' + (row.done ? '1' : '0') + ':' + this.book.revision)
        if (this.notes.length > 4) {
          Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 16 })
          Row() {
            Text('查看全部 ' + this.notes.length + ' 条笔记').fontSize(15).fontColor($r('app.color.nishi_ios_accent_ink')).layoutWeight(1)
            Image($r('app.media.nishi_ios_arrow')).width(12).height(12).accessibilityLevel('no')
          }.width('100%').constraintSize({ minHeight: 44 }).padding({ left: 16, right: 16 })
            .onClick(() => this.enterEditor(undefined, true))
        }
      }
      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 16 })
      Column() {
        Row({ space: 2 }) {
          this.quickKindTab('task')
          this.quickKindTab('note')
          this.quickKindTab('focus')
        }.width('100%').padding(2).borderRadius(9).backgroundColor($r('app.color.nishi_ios_surface'))
      }.width('100%').padding({ left: 16, right: 16, top: 10, bottom: 6 })
      Row({ space: 8 }) {
        TextInput({ text: this.quickBody, placeholder: '记录作业、笔记或考点...' })
          .layoutWeight(1).constraintSize({ minHeight: 40 }).fontSize(15).maxLength(2000)
          .backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_ios_ink'))
          .placeholderColor($r('app.color.nishi_ios_secondary')).accessibilityText('快速记录课程笔记')
          .enabled(this.ready && !this.busy)
          .onChange((value: string) => { this.quickBody = value })
          .onSubmit(() => this.quickAdd())
        Button('添加', { type: ButtonType.Normal })
          .constraintSize({ minHeight: 40 }).fontSize(15).fontWeight(600).backgroundColor(Color.Transparent)
          .fontColor(this.quickBody.trim() !== '' && this.ready && !this.busy ?
            $r('app.color.nishi_ios_accent_ink') : $r('app.color.nishi_ios_tertiary'))
          .enabled(this.ready && !this.busy && this.quickBody.trim() !== '')
          .onClick(() => this.quickAdd())
      }.width('100%').padding({ left: 16, right: 12, bottom: 6 })
      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line')).margin({ left: 16 })
      Row() {
        Text('添加图片或提醒…').fontSize(14).fontColor($r('app.color.nishi_ios_accent_ink')).layoutWeight(1)
        Image($r('app.media.nishi_ios_arrow')).width(12).height(12).accessibilityLevel('no')
      }.width('100%').constraintSize({ minHeight: 42 }).padding({ left: 16, right: 16 })
        .enabled(this.ready && !this.busy).onClick(() => this.enterEditor(undefined, false))
      if (!this.open && this.message !== '') {
        Text(this.message).fontSize(12).lineHeight(18).fontColor($r('app.color.nishi_ios_orange'))
          .width('100%').padding({ left: 16, right: 16, bottom: 10 })
      }
    }.width('100%').alignItems(HorizontalAlign.Start).borderRadius(12)
      .backgroundColor($r('app.color.nishi_ios_card'))
      .bindSheet(this.open, this.noteEditor(), {
        height: SheetSize.LARGE, showClose: false, dragBar: true,
        backgroundColor: $r('app.color.nishi_ios_canvas'),
        onWillDismiss: (action: DismissSheetAction) => {
          if (this.busy) return
          if (this.wasEdited) this.discard = true
          else { this.closeEditor(); action.dismiss() }
        }
      })
  }
}
