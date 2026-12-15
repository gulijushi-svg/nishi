import { ScheduleData, initialSchedule } from './ScheduleModel'
import {
  ArrangeDraft, ArrangeSlot, CN_DAYS, arrangeFree, arrangeSpan, choiceWeeks, copyArrange, draftConflicts
} from './ScheduleParity'

@Component
export struct ScheduleArrangePanel {
  @Prop book: ScheduleData = initialSchedule()
  @Prop draft: ArrangeDraft = new ArrangeDraft()
  @Prop busy: boolean = false
  @Prop problem: string = ''
  onChange: (next: ArrangeDraft) => void = (_next: ArrangeDraft) => {}
  onCancel: () => void = () => {}
  onSave: () => void = () => {}
  @State private choosing: boolean = false

  private current(): ArrangeSlot {
    return this.draft.slots[this.draft.active] ?? new ArrangeSlot()
  }

  private title(s: ArrangeSlot): string {
    return '周' + CN_DAYS[s.day - 1] + ' ' + s.first.toString() +
      (s.first === s.last ? '' : '-' + s.last.toString()) + '节'
  }

  private conflict(): string {
    let message: string = ''
    this.draft.slots.some((_v: ArrangeSlot, index: number) => {
      const names: string[] = draftConflicts(this.book, this.draft, index)
      if (!names.length) return false
      message = names[0]
      return true
    })
    return message
  }

  private valid(): boolean {
    return this.draft.name.trim().length > 0 && choiceWeeks(this.draft).length > 0
  }

  private add(): void {
    if (this.draft.slots.length >= 4 || this.busy) return
    const next: ArrangeDraft = copyArrange(this.draft)
    const current: ArrangeSlot = this.current()
    next.slots.push(arrangeFree(this.book, this.draft, current.day, current.last - current.first + 1, -1))
    next.active = next.slots.length - 1
    this.onChange(next)
  }

  private pick(index: number, remove: boolean): void {
    if (this.busy) return
    const next: ArrangeDraft = copyArrange(this.draft)
    if (remove && next.slots.length > 1) {
      next.slots.splice(index, 1)
      next.active = 0
    } else {
      next.active = index
    }
    this.onChange(next)
  }

  private findFree(): void {
    if (this.busy) return
    const current: ArrangeSlot = this.current()
    const next: ArrangeDraft = copyArrange(this.draft)
    next.slots[next.active] = arrangeFree(this.book, this.draft, current.day, current.last - current.first + 1, next.active)
    this.onChange(next)
  }

  private setText(kind: string, value: string): void {
    const next: ArrangeDraft = copyArrange(this.draft)
    if (kind === 'name') next.name = value
    else if (kind === 'room') next.place = value
    else next.teacher = value
    this.onChange(next)
  }

  private selectParity(value: number): void {
    const next: ArrangeDraft = copyArrange(this.draft)
    next.parity = value
    if (value === 0) {
      next.from = 1
      next.through = this.book.termWeeks
      next.anchor = 0
    }
    this.onChange(next)
  }

  private selectWeek(value: number): void {
    const next: ArrangeDraft = copyArrange(this.draft)
    if (next.anchor === 0) {
      next.anchor = value
      next.from = value
      next.through = value
    } else {
      next.from = Math.min(next.anchor, value)
      next.through = Math.max(next.anchor, value)
    }
    this.onChange(next)
  }

  private weekRows(): number[][] {
    const result: number[][] = []
    for (let row: number = 0; row < Math.ceil(this.book.termWeeks / 8); row++) {
      const chunk: number[] = []
      for (let n: number = 1; n <= 8; n++) {
        const week: number = row * 8 + n
        chunk.push(week <= this.book.termWeeks ? week : -n)
      }
      result.push(chunk)
    }
    return result
  }

  @Builder
  private field(title: string, value: () => string, which: string, max: number) {
    TextInput({ text: value(), placeholder: title })
      .fontSize(12)
      .fontColor($r('app.color.nishi_sched_ink'))
      .placeholderColor($r('app.color.nishi_sched_gray'))
      .backgroundColor($r('app.color.nishi_sched_field'))
      .border({ width: 1, color: $r('app.color.nishi_sched_glass_edge') })
      .borderRadius(11)
      .height(38)
      .maxLength(max)
      .layoutWeight(1)
      .onChange((text: string) => this.setText(which, text))
  }

  @Builder
  private chip(value: () => string, on: () => boolean, action: () => void) {
    Text(value())
      .fontSize(11)
      .lineHeight(14)
      .fontWeight(FontWeight.Medium)
      .fontColor(on() ? Color.White : $r('app.color.nishi_sched_mid'))
      .backgroundColor(on() ? $r('app.color.nishi_sched_brand') : $r('app.color.nishi_sched_control'))
      .borderRadius(8)
      .padding({ left: 9, right: 9, top: 5, bottom: 5 })
      .onClick(() => action())
  }

  @Builder
  private selectedSlots() {
    Row({ space: 6 }) {
      ForEach(this.draft.slots, (s: ArrangeSlot, i: number) => {
        Row({ space: 3 }) {
          Text(this.title(s))
            .fontSize(11)
            .fontWeight(FontWeight.Medium)
            .fontColor(i === this.draft.active ? Color.White : $r('app.color.nishi_sched_mid'))
            .onClick(() => this.pick(i, false))
          Image($r('app.media.nishi_sched_close'))
            .width(16)
            .height(16)
            .padding(2)
            .fillColor(i === this.draft.active ? Color.White : $r('app.color.nishi_sched_gray'))
            .accessibilityText('移除 ' + this.title(s))
            .onClick(() => this.pick(i, true))
        }
        .height(26)
        .borderRadius(8)
        .padding({ left: 8, right: 3 })
        .backgroundColor(i === this.draft.active ? $r('app.color.nishi_sched_brand') : $r('app.color.nishi_sched_control'))
      }, (_s: ArrangeSlot, i: number) => i.toString())
    }
    .width('100%')
  }

  @Builder
  private chosenWeeks() {
    Scroll() {
      Column({ space: 5 }) {
        ForEach(this.weekRows(), (row: number[], idx: number) => {
          Row({ space: 5 }) {
            ForEach(row, (n: number) => {
              if (n < 0) {
                Blank().layoutWeight(1).height(26)
              } else {
                Text(n.toString())
                  .layoutWeight(1)
                  .height(26)
                  .fontSize(11)
                  .fontWeight(FontWeight.Bold)
                  .textAlign(TextAlign.Center)
                  .fontColor(n >= this.draft.from && n <= this.draft.through ? Color.White : $r('app.color.nishi_sched_gray'))
                  .backgroundColor(n >= this.draft.from && n <= this.draft.through ?
                    $r('app.color.nishi_sched_brand') : $r('app.color.nishi_sched_control'))
                  .borderRadius(7)
                  .onClick(() => this.selectWeek(n))
              }
            }, (n: number) => n.toString())
          }
          .width('100%')
        }, (_row: number[], idx: number) => idx.toString())
      }
      .width('100%')
    }
    .width('100%')
    .constraintSize({ maxHeight: 96 })
  }

  build() {
    Column({ space: 7 }) {
      Blank()
        .width(38)
        .height(4)
        .borderRadius(2)
        .backgroundColor($r('app.color.nishi_sched_gray'))
        .opacity(0.28)
      Row({ space: 8 }) {
        Text(arrangeSpan(this.book, this.current()))
          .fontSize(11.5)
          .lineHeight(15)
          .fontWeight(FontWeight.Bold)
          .fontColor($r('app.color.nishi_sched_brand_ink'))
          .backgroundColor($r('app.color.nishi_sched_ghost'))
          .padding({ left: 9, right: 9, top: 6, bottom: 6 })
          .borderRadius(10)
          .layoutWeight(1)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        Row({ space: 3 }) {
          Image($r('app.media.nishi_sched_add')).width(13).height(13).fillColor($r('app.color.nishi_sched_brand_ink'))
          Text('加时段').fontSize(11.5).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_sched_brand_ink'))
        }
        .padding({ left: 9, right: 9, top: 6, bottom: 6 })
        .borderRadius(10)
        .backgroundColor($r('app.color.nishi_sched_ghost'))
        .opacity(this.draft.slots.length < 4 ? 1 : 0.45)
        .enabled(this.draft.slots.length < 4)
        .onClick(() => this.add())
      }
      .width('100%')
      if (this.draft.slots.length > 1) {
        this.selectedSlots()
      }
      if (this.conflict()) {
        Row({ space: 4 }) {
          Text('⚠ 与《' + this.conflict() + '》时间重叠')
            .fontSize(11)
            .lineHeight(15)
            .fontColor($r('app.color.nishi_sched_warning_text'))
            .layoutWeight(1)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text('一键找空位')
            .fontSize(11)
            .lineHeight(15)
            .fontWeight(FontWeight.Bold)
            .fontColor($r('app.color.nishi_sched_warning_text'))
            .onClick(() => this.findFree())
        }
        .width('100%')
        .padding({ left: 9, right: 9, top: 6, bottom: 6 })
        .backgroundColor($r('app.color.nishi_sched_warning_bg'))
        .border({ width: 1, color: $r('app.color.nishi_sched_warning_line') })
        .borderRadius(10)
      }
      Row() {
        this.field('课程名称 *', () => this.draft.name, 'name', 24)
      }
      .width('100%')
      Row({ space: 6 }) {
        this.field('教室', () => this.draft.place, 'room', 20)
        this.field('教师', () => this.draft.teacher, 'teacher', 12)
      }
      .width('100%')
      Row({ space: 6 }) {
        this.chip(() => '1-' + this.book.termWeeks.toString() + '周', () => this.draft.parity === 0 &&
          this.draft.from === 1 && this.draft.through === this.book.termWeeks, () => this.selectParity(0))
        this.chip(() => '单周', () => this.draft.parity === 1, () => this.selectParity(1))
        this.chip(() => '双周', () => this.draft.parity === 2, () => this.selectParity(2))
        Blank().layoutWeight(1)
        Text('第 ' + this.draft.from.toString() +
          (this.draft.from === this.draft.through ? '' : '-' + this.draft.through.toString()) + ' 周')
          .fontSize(11)
          .lineHeight(14)
          .fontColor($r('app.color.nishi_sched_gray'))
          .padding({ left: 6, right: 6, top: 4, bottom: 4 })
          .onClick(() => { this.choosing = !this.choosing })
      }
      .width('100%')
      if (this.choosing) {
        this.chosenWeeks()
      }
      if (this.problem) {
        Text(this.problem)
          .fontSize(12)
          .fontColor($r('app.color.nishi_sched_danger'))
          .width('100%')
      }
      Row({ space: 8 }) {
        Text('取消')
          .fontSize(12.5)
          .lineHeight(17)
          .fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.nishi_sched_mid'))
          .borderRadius(12)
          .backgroundColor($r('app.color.nishi_sched_control'))
          .padding({ left: 16, right: 16, top: 10, bottom: 10 })
          .onClick(() => { if (!this.busy) this.onCancel() })
        Row({ space: 5 }) {
          Image($r('app.media.nishi_sched_tick'))
            .width(14)
            .height(14)
            .fillColor(this.valid() ? Color.White : $r('app.color.nishi_sched_gray'))
          Text(this.valid() ? '排入课表 (' + this.draft.slots.map((s: ArrangeSlot) => this.title(s)).join('、') + ')' :
            '请先填写课程名称')
            .fontSize(12.5)
            .lineHeight(17)
            .fontWeight(FontWeight.Bold)
            .fontColor(this.valid() ? Color.White : $r('app.color.nishi_sched_gray'))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .layoutWeight(1)
        .justifyContent(FlexAlign.Center)
        .padding({ top: 10, bottom: 10, left: 4, right: 4 })
        .borderRadius(12)
        .backgroundColor(this.valid() ? $r('app.color.nishi_sched_brand') : $r('app.color.nishi_sched_control'))
        .enabled(this.valid() && !this.busy)
        .onClick(() => this.onSave())
      }
      .width('100%')
    }
    .width('100%')
    .padding({ left: 14, right: 14, top: 8, bottom: 10 })
    .borderRadius({ topLeft: 28, topRight: 28 })
    .border({ width: 1, color: $r('app.color.nishi_sched_glass_edge') })
    .backgroundColor($r('app.color.nishi_sched_sheet'))
  }
}
