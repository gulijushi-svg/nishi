import { IOSIconBadge, IOSStatusPill } from '../../ui/ios/IOSVisuals'
import {
  PocketActivity, PocketCreditRecord, PocketStatusTone,
  pocketNonZero, pocketShortTime, pocketStatusTone
} from './PocketProtocol'

export function pocketToneInk(tone: PocketStatusTone): ResourceColor {
  if (tone === 'green') return $r('app.color.nishi_ios_green')
  if (tone === 'accent') return $r('app.color.nishi_ios_accent_ink')
  if (tone === 'orange') return $r('app.color.nishi_ios_orange')
  if (tone === 'tertiary') return $r('app.color.nishi_ios_tertiary')
  return $r('app.color.nishi_ios_indigo')
}

export function pocketToneSoft(tone: PocketStatusTone): ResourceColor {
  if (tone === 'green') return $r('app.color.nishi_ios_green_soft')
  if (tone === 'accent') return $r('app.color.nishi_ios_accent_soft')
  if (tone === 'orange') return $r('app.color.nishi_ios_orange_soft')
  if (tone === 'tertiary') return $r('app.color.nishi_ios_surface')
  return $r('app.color.nishi_ios_indigo_soft')
}

@Component
export struct PocketStatTile {
  @Prop title: string = ''
  @Prop value: string = '--'
  @Prop subtitle: string = ''
  @Prop icon: Resource = $r('app.media.nishi_ios_learning')
  @Prop tint: ResourceColor = $r('app.color.nishi_ios_indigo')
  @Prop back: ResourceColor = $r('app.color.nishi_ios_indigo_soft')

  build() {
    Column({ space: 6 }) {
      Row({ space: 6 }) {
        IOSIconBadge({ icon: this.icon, tint: this.tint, back: this.back, badgeSize: 24 })
        Text(this.title).fontSize(12).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_secondary'))
          .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      }.width('100%')
      Text(this.value || '--').fontSize(19).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
        .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      if (this.subtitle.length > 0) {
        Text(this.subtitle).fontSize(11).fontColor($r('app.color.nishi_ios_secondary'))
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      }
    }
    .width('100%').constraintSize({ minHeight: 96 }).padding(12).borderRadius(14)
    .backgroundColor($r('app.color.nishi_ios_card')).alignItems(HorizontalAlign.Start)
    .justifyContent(FlexAlign.Center)
  }
}

@Component
export struct PocketTodoTile {
  @Prop title: string = ''
  @Prop count: string = '--'
  @Prop icon: Resource = $r('app.media.nishi_ios_tasks')
  @Prop tint: ResourceColor = $r('app.color.nishi_ios_accent')
  @Prop back: ResourceColor = $r('app.color.nishi_ios_accent_soft')
  onTap: () => void = () => {}

  private hasPending(): boolean {
    const n: number = Number(this.count)
    return Number.isFinite(n) && n > 0
  }

  build() {
    Column({ space: 8 }) {
      Row() {
        IOSIconBadge({
          icon: this.icon,
          tint: this.hasPending() ? this.tint : $r('app.color.nishi_ios_tertiary'),
          back: this.hasPending() ? this.back : $r('app.color.nishi_ios_surface'),
          badgeSize: 26
        })
        Blank()
        Text(this.count || '--').fontSize(20).fontWeight(FontWeight.Bold)
          .fontColor(this.hasPending() ? this.tint : $r('app.color.nishi_ios_tertiary'))
      }.width('100%')
      Text(this.title).fontSize(12).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
    }
    .width('100%').constraintSize({ minHeight: 82 }).padding(12).borderRadius(14)
    .backgroundColor($r('app.color.nishi_ios_card')).alignItems(HorizontalAlign.Start)
    .focusable(true).accessibilityGroup(true)
    .accessibilityText(this.title + '，' + (this.count || '暂无'))
    .onClick(() => this.onTap())
  }
}

@Component
export struct PocketActionButton {
  @Prop label: string = ''
  @Prop active: boolean = true
  @Prop primary: boolean = false
  @Prop destructive: boolean = false
  @Prop fill: boolean = false
  @Prop accentColor: ResourceColor = $r('app.color.nishi_ios_accent')
  onTap: () => void = () => {}

  private backgroundTone(): ResourceColor {
    if (!this.primary) return $r('app.color.nishi_ios_card')
    if (!this.active) return $r('app.color.nishi_ios_surface')
    return this.destructive ? $r('app.color.nishi_ios_red') : this.accentColor
  }

  private foregroundTone(): ResourceColor {
    if (this.primary) return this.active ? Color.White : $r('app.color.nishi_ios_secondary')
    if (!this.active) return $r('app.color.nishi_ios_tertiary')
    return this.destructive ? $r('app.color.nishi_ios_red') : $r('app.color.nishi_ios_accent_ink')
  }

  build() {
    Button(this.label, { type: ButtonType.Normal })
      .fontSize(15).fontWeight(this.primary ? 600 : 500)
      .fontColor(this.foregroundTone())
      .backgroundColor(this.backgroundTone())
      .width(this.fill ? '100%' : 'auto')
      .constraintSize({ minHeight: 44 }).padding({ left: 14, right: 14 })
      .borderRadius(12).enabled(this.active)
      .onClick(() => { if (this.active) this.onTap() })
  }
}

@Component
export struct PocketActivityCard {
  @Prop item: PocketActivity = new PocketActivity()
  onSelect: () => void = () => {}

  private tone(): PocketStatusTone {
    return pocketStatusTone(this.item.statusName)
  }

  private capacityRatio(): number {
    const joined: number = Number(this.item.joinUserCount)
    const allowed: number = Number(this.item.allowUserCount)
    if (!Number.isFinite(joined) || !Number.isFinite(allowed) || allowed <= 0) return -1
    return Math.min(1, Math.max(0, joined / allowed))
  }

  private capacityTint(): ResourceColor {
    const ratio: number = this.capacityRatio()
    if (ratio >= 0.98) return $r('app.color.nishi_ios_red')
    if (ratio >= 0.8) return $r('app.color.nishi_ios_orange')
    return pocketToneInk(this.tone())
  }

  private headcount(): string {
    if (!this.item.joinUserCount) return ''
    if (!this.item.allowUserCount || Number(this.item.allowUserCount) <= 0) return this.item.joinUserCount + ' 人'
    return this.item.joinUserCount + '/' + this.item.allowUserCount + ' 人'
  }

  build() {
    Row({ space: 10 }) {
      Blank().width(3.5).height(64).borderRadius(2).backgroundColor(pocketToneInk(this.tone()))
        .accessibilityLevel('no')
      Column({ space: 7 }) {
        Row({ space: 6 }) {
          if (this.item.statusName.length > 0) {
            IOSStatusPill({
              text: this.item.statusName,
              tint: pocketToneInk(this.tone()),
              back: pocketToneSoft(this.tone())
            })
          }
          if (pocketNonZero(this.item.credit)) {
            IOSStatusPill({
              text: '+' + this.item.credit + ' 学时',
              tint: $r('app.color.nishi_ios_indigo'),
              back: $r('app.color.nishi_ios_indigo_soft')
            })
          }
          if (pocketNonZero(this.item.puAmount)) {
            IOSStatusPill({
              text: '+' + this.item.puAmount + ' 银豆',
              tint: $r('app.color.nishi_ios_orange'),
              back: $r('app.color.nishi_ios_orange_soft')
            })
          }
          Blank()
          Image($r('app.media.nishi_ios_arrow')).width(13).height(13).accessibilityLevel('no')
        }.width('100%')

        Text(this.item.name).fontSize(16).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
          .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')

        if (this.item.startTime.length > 0) {
          Text(pocketShortTime(this.item.startTime)).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        if (this.item.address.length > 0) {
          Text(this.item.address).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        if (this.headcount().length > 0) {
          Row({ space: 8 }) {
            if (this.capacityRatio() >= 0) {
              Progress({ value: this.capacityRatio() * 100, total: 100, type: ProgressType.Linear })
                .color(this.capacityTint()).layoutWeight(1)
            }
            Text(this.headcount()).fontSize(11).fontWeight(FontWeight.Medium)
              .fontColor(this.capacityRatio() >= 0.8 ? this.capacityTint() : $r('app.color.nishi_ios_tertiary'))
          }.width('100%')
        }
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
    }
    .width('100%').alignItems(VerticalAlign.Top).padding(14).borderRadius(16)
    .backgroundColor($r('app.color.nishi_ios_card'))
    .focusable(true).accessibilityGroup(true)
    .onClick(() => this.onSelect())
  }
}

@Component
export struct PocketCreditRecordCard {
  @Prop record: PocketCreditRecord = new PocketCreditRecord()
  @Prop statusLabel: string = '待审核'
  @Prop creditLabel: string = '素拓学分'
  @Prop allowsManage: boolean = false
  @Prop busy: boolean = false
  onOpen: () => void = () => {}
  onDelete: () => void = () => {}

  private pillInk(): ResourceColor {
    if (this.statusLabel === '已通过') return $r('app.color.nishi_ios_green')
    if (this.statusLabel === '已驳回') return $r('app.color.nishi_ios_red')
    return $r('app.color.nishi_ios_orange')
  }

  private pillBack(): ResourceColor {
    if (this.statusLabel === '已通过') return $r('app.color.nishi_ios_green_soft')
    if (this.statusLabel === '已驳回') return $r('app.color.nishi_ios_red_soft')
    return $r('app.color.nishi_ios_orange_soft')
  }

  build() {
    Column({ space: 10 }) {
      Row({ space: 8 }) {
        Text(this.record.belongPath.length > 0 ? '归属于：' + this.record.belongPath : '学分认定')
          .fontSize(12).fontColor($r('app.color.nishi_ios_secondary')).maxLines(2)
          .textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
        IOSStatusPill({ text: this.statusLabel, tint: this.pillInk(), back: this.pillBack() })
      }.width('100%').alignItems(VerticalAlign.Top)

      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))

      Column({ space: 6 }) {
        Text(this.record.name.length > 0 ? this.record.name : '未命名申请')
          .fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink')).width('100%')
        if (this.record.createdAt.length > 0) {
          Text('申请时间：' + this.record.createdAt).fontSize(12).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
        }
        if (this.record.auditor.length > 0) {
          Text('审核人：' + this.record.auditor).fontSize(12).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
        }
        if (this.record.auditor2.length > 0) {
          Text('终审人：' + this.record.auditor2).fontSize(12).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
        }
        if (this.statusLabel === '已驳回' && this.record.rejectReason.length > 0) {
          Text('驳回理由：' + this.record.rejectReason).fontSize(12).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.nishi_ios_red')).width('100%')
        }
        Column({ space: 4 }) {
          Text(this.creditLabel + '：' + (this.record.credit.length > 0 ? this.record.credit : '0'))
            .fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.nishi_ios_ink')).width('100%')
          if (this.record.isVolunteerMinutes) {
            Text('志愿服务时长：' + this.record.volunteerMinutes + '（分钟）')
              .fontSize(13).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
          } else if (this.record.semesterName.length > 0) {
            Text('实践或获奖时间：' + this.record.semesterName)
              .fontSize(13).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
          }
        }
        .width('100%').padding(10).borderRadius(10).backgroundColor($r('app.color.nishi_ios_surface'))
      }.width('100%').alignItems(HorizontalAlign.Start).onClick(() => this.onOpen())

      if (this.record.limitNote.length > 0 || this.allowsManage) {
        Row({ space: 8 }) {
          if (this.record.limitNote.length > 0) {
            Text('注：' + this.record.limitNote).fontSize(11).fontColor($r('app.color.nishi_ios_secondary')).layoutWeight(1)
          } else {
            Blank()
          }
          if (this.allowsManage) {
            Button('删除', { type: ButtonType.Normal }).fontSize(13).fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.nishi_ios_orange')).backgroundColor(Color.Transparent)
              .border({ width: 1, color: $r('app.color.nishi_ios_orange') }).borderRadius(8)
              .height(34).padding({ left: 14, right: 14 }).enabled(!this.busy)
              .onClick(() => this.onDelete())
          }
        }.width('100%')
      }
    }
    .width('100%').alignItems(HorizontalAlign.Start).padding(14).borderRadius(16)
    .backgroundColor($r('app.color.nishi_ios_card'))
  }
}
