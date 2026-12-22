import { CardRow } from './WidgetModel'

const cardStorage: LocalStorage = new LocalStorage()

/** Native Form Kit card aligned with iOS NextClassWidget presentation. */
@Entry(cardStorage)
@Component
struct TimetableCard {
  @LocalStorageProp('wide') wide: boolean = false
  @LocalStorageProp('week') week: number = 0
  @LocalStorageProp('weekdayLabel') weekdayLabel: string = ''
  @LocalStorageProp('headerMeta') headerMeta: string = ''
  @LocalStorageProp('state') state: string = '泥石课表'
  @LocalStorageProp('kind') kind: string = 'noData'
  @LocalStorageProp('tone') tone: string = 'idle'
  @LocalStorageProp('isInProgress') isInProgress: boolean = false
  @LocalStorageProp('title') title: string = '打开 App 同步课表'
  @LocalStorageProp('detail') detail: string = ''
  @LocalStorageProp('clock') clock: string = ''
  @LocalStorageProp('endClock') endClock: string = ''
  @LocalStorageProp('timeRange') timeRange: string = ''
  @LocalStorageProp('periodText') periodText: string = ''
  @LocalStorageProp('periodShort') periodShort: string = '课表'
  @LocalStorageProp('countdown') countdown: string = ''
  @LocalStorageProp('remaining') remaining: string = ''
  @LocalStorageProp('deadline') deadline: number = 0
  @LocalStorageProp('progress') progress: number = 0
  @LocalStorageProp('subtitle') subtitle: string = ''
  @LocalStorageProp('rest') rest: string = '登录后自动同步'
  @LocalStorageProp('next') next: string = ''
  @LocalStorageProp('heading') heading: string = '今日课程'
  @LocalStorageProp('count') count: number = 0
  @LocalStorageProp('empty') empty: string = '今天没有课程'
  @LocalStorageProp('rows') rows: CardRow[] = []
  private clockController: TextTimerController = new TextTimerController()

  private strong(): Resource {
    if (this.tone === 'next') return $r('app.color.w_orange')
    if (this.tone === 'soon') return $r('app.color.w_blue')
    if (this.tone === 'active') return $r('app.color.w_green')
    if (this.tone === 'done') return $r('app.color.w_purple')
    return $r('app.color.w_gray')
  }

  private badge(): Resource {
    if (this.tone === 'next') return $r('app.color.w_orange_badge')
    if (this.tone === 'soon') return $r('app.color.w_blue_badge')
    if (this.tone === 'active') return $r('app.color.w_green_badge')
    if (this.tone === 'done') return $r('app.color.w_purple_badge')
    return $r('app.color.w_gray_badge')
  }

  private soft(): Resource {
    if (this.tone === 'next') return $r('app.color.w_orange_soft')
    if (this.tone === 'soon') return $r('app.color.w_blue_soft')
    return $r('app.color.w_green_soft')
  }

  private dot(index: number): Resource {
    if (index === 0) return $r('app.color.w_dot0')
    if (index === 1) return $r('app.color.w_dot1')
    if (index === 2) return $r('app.color.w_dot2')
    return $r('app.color.w_dot3')
  }

  private timerCount(): number {
    // Use the absolute provider deadline, not the time when a hidden card last ran.
    const left: number = this.deadline - Date.now()
    return left > 0 && left < 59 * 60000 ? left + 59999 : 0
  }

  private scheduleLine(): string {
    if (this.timeRange.length > 0 && this.periodText.length > 0) {
      return this.timeRange + '  ' + this.periodText
    }
    return this.timeRange.length > 0 ? this.timeRange : this.periodText
  }

  @Builder
  private remainingValue() {
    if (this.timerCount() > 0) {
      TextTimer({ isCountDown: true, count: this.timerCount(), controller: this.clockController })
        .format('mm').fontSize(this.wide ? 18 : 21).fontWeight(FontWeight.Bold).fontColor(this.strong())
        .onAppear((): void => this.clockController.start())
    } else {
      Text(this.remaining).fontSize(this.wide ? 18 : 21).fontWeight(FontWeight.Bold).fontColor(this.strong())
        .minFontSize(14).maxFontSize(this.wide ? 18 : 21).maxLines(1)
    }
  }

  @Builder
  private countdownValue() {
    if (this.timerCount() > 0) {
      TextTimer({ isCountDown: true, count: this.timerCount(), controller: this.clockController })
        .format('mm').fontSize(this.wide ? 28 : 32).fontWeight(FontWeight.Bold)
        .fontColor(this.tone === 'soon' ? $r('app.color.w_blue_num') : this.strong())
        .onAppear((): void => this.clockController.start())
    } else {
      Text(this.countdown).fontSize(this.wide ? 28 : 32).fontWeight(FontWeight.Bold)
        .fontColor(this.tone === 'soon' ? $r('app.color.w_blue_num') : this.strong())
        .minFontSize(14).maxFontSize(this.wide ? 28 : 32).maxLines(1)
    }
  }

  @Builder
  private inClass() {
    Row({ space: 5 }) {
      Column({ space: 1 }) {
        Text('还剩').fontSize(9).fontColor($r('app.color.w_text3'))
        Row({ space: 3 }) {
          this.remainingValue()
          Text('分钟').fontSize(10).fontColor($r('app.color.w_text3'))
        }
        .alignItems(VerticalAlign.Bottom)
      }
      .layoutWeight(1)
      .alignItems(HorizontalAlign.Start)
      Stack() {
        Progress({ value: this.progress, total: 100, type: ProgressType.Ring })
          .width(this.wide ? 31 : 38).height(this.wide ? 31 : 38)
          .color(this.strong()).backgroundColor(this.badge()).style({ strokeWidth: 4 })
        Image($r('app.media.i_book_w'))
          .width(13).height(13).fillColor(this.strong())
      }
      .accessibilityLevel('no')
    }
    .padding({ top: 4, bottom: 4, left: 7, right: 7 })
    .borderRadius(10).backgroundColor(this.soft()).width('100%')
  }

  @Builder
  private lead() {
    Column({ space: 4 }) {
      Row({ space: 4 }) {
        Text(this.state)
          .padding({ left: 7, right: 7, top: 2, bottom: 2 })
          .fontSize(this.wide ? 9 : 10).fontWeight(FontWeight.Medium).fontColor(this.strong())
          .backgroundColor(this.badge()).borderRadius(20).maxLines(1)
        if (this.headerMeta.length > 0) {
          Text(this.headerMeta)
            .layoutWeight(1).textAlign(TextAlign.End)
            .fontSize(this.wide ? 9 : 10).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.w_text3')).maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)
      if (this.kind === 'countdown') {
        Row({ space: 4 }) {
          this.countdownValue()
          Text('分钟后').fontSize(11).fontColor($r('app.color.w_text3')).margin({ bottom: 3 })
        }
        .alignItems(VerticalAlign.Bottom)
      }
      if (this.kind === 'idle') {
        Image($r('app.media.i_cafe_green')).width(this.wide ? 25 : 30).height(this.wide ? 25 : 30)
          .accessibilityLevel('no')
      }
      Text(this.title)
        .width('100%').fontSize(this.wide ? 15 : 16).fontWeight(FontWeight.Bold).fontColor($r('app.color.w_text'))
        .minFontSize(this.wide ? 11 : 12).maxFontSize(this.wide ? 15 : 16)
        .maxLines(this.kind === 'noData' || this.kind === 'tomorrow' ? 2 : 1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
      if (this.detail.length > 0) {
        Text(this.detail).width('100%').minFontSize(9).maxFontSize(11).maxLines(1)
          .fontColor($r('app.color.w_text2')).textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      if (this.scheduleLine().length > 0) {
        Text(this.scheduleLine()).width('100%').minFontSize(8).maxFontSize(11).maxLines(1)
          .fontWeight(FontWeight.Medium).fontColor($r('app.color.w_text2'))
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      if (this.subtitle.length > 0) {
        Row({ space: 3 }) {
          Text(this.subtitle).fontSize(11).fontColor($r('app.color.w_text2')).maxLines(1)
          Image($r('app.media.i_celebrate')).width(17).height(17).accessibilityLevel('no')
        }
      }
      if (this.rest.length > 0) {
        Text(this.rest).minFontSize(9).maxFontSize(12).maxLines(1)
          .fontColor($r('app.color.w_text2')).textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      if (this.kind === 'active') {
        this.inClass()
      }
      if (this.next.length > 0 && this.kind !== 'tomorrow') {
        Text(this.next).width('100%').minFontSize(8).maxFontSize(11).maxLines(1)
          .fontColor($r('app.color.w_text2')).textOverflow({ overflow: TextOverflow.Ellipsis })
          .padding({ left: 5, right: 5, top: 4, bottom: 4 }).backgroundColor($r('app.color.w_gray_soft'))
          .borderRadius(8)
      }
    }
    .height('100%').layoutWeight(this.wide ? 43 : 100).alignItems(HorizontalAlign.Start)
    .accessibilityGroup(true)
    .accessibilityText(this.headerMeta + '，' + this.state + '，' + this.title + '，' + this.detail + '，' + this.scheduleLine())
  }

  @Builder
  private timelineRow(row: CardRow, index: number) {
    Row({ space: 3 }) {
      Stack() {
        if (row.status === 'highlight') {
          Circle().width(15).height(15).fill(this.strong())
          Image($r('app.media.i_play_w')).width(9).height(9)
        } else if (row.status === 'past') {
          Text('✓').fontSize(10).fontColor($r('app.color.w_check_gray')).textAlign(TextAlign.Center)
            .width(13).height(13).border({ width: 1.2, color: $r('app.color.w_check_gray') }).borderRadius(7)
        } else {
          Circle().width(6).height(6).fill(this.dot(index))
        }
      }
      .width(16).accessibilityLevel('no')
      Text(row.time)
        .width(34).minFontSize(9).maxFontSize(11).maxLines(1)
        .fontColor(row.status === 'highlight' ? this.strong() : $r('app.color.w_text2'))
      Text(row.title)
        .layoutWeight(1).minFontSize(10).maxFontSize(13).maxLines(1)
        .fontColor(row.status === 'highlight' ? this.strong() : $r('app.color.w_text'))
        .textOverflow({ overflow: TextOverflow.Ellipsis })
      if (row.room.length > 0) {
        Text(row.room).constraintSize({ maxWidth: 42 }).minFontSize(8).maxFontSize(10).maxLines(1)
          .fontColor($r('app.color.w_text3')).textOverflow({ overflow: TextOverflow.Ellipsis })
      }
    }
    .width('100%').layoutWeight(1).padding({ left: 3, right: 3 })
    .backgroundColor(row.status === 'highlight' ? this.soft() : Color.Transparent)
    .borderRadius(8).accessibilityGroup(true)
    .accessibilityText((row.period ? '第' + row.period + '节，' : '') + (row.timeRange || row.time) + '，' + row.title + '，' + row.room)
  }

  @Builder
  private timeline() {
    Column({ space: 2 }) {
      Row({ space: 2 }) {
        Text(this.heading).layoutWeight(1).minFontSize(10).maxFontSize(13).maxLines(1)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.kind === 'dayOver' ? $r('app.color.w_orange') : $r('app.color.w_text2'))
        Text(this.count.toString() + ' 节').fontSize(10).fontColor($r('app.color.w_text3')).maxLines(1)
      }
      .width('100%')
      if (this.rows.length > 0) {
        ForEach(this.rows, (row: CardRow, index: number) => {
          this.timelineRow(row, index)
        }, (row: CardRow, index: number): string => index.toString() + '|' + row.period + '|' + row.time + '|' +
          row.title + '|' + row.room + '|' + row.status)
      } else {
        Text(this.empty).fontSize(11).fontColor($r('app.color.w_text3')).margin({ top: 6 })
      }
    }
    .height('100%').layoutWeight(57).alignItems(HorizontalAlign.Start)
  }

  build() {
    Row({ space: 7 }) {
      this.lead()
      if (this.wide) {
        Divider().vertical(true).height('100%').width(1).color($r('app.color.w_divider'))
        this.timeline()
      }
    }
    .height('100%').width('100%').padding({ left: 12, right: 12, top: 10, bottom: 9 })
    .backgroundColor($r('app.color.w_card'))
    .onClick(() => {
      postCardAction(this, { action: 'router', abilityName: 'EntryAbility', params: { nishiRoute: 'schedule' } })
    })
  }
}
