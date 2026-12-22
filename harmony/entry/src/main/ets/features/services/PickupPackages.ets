import { common } from '@kit.AbilityKit'
import { pasteboard } from '@kit.BasicServicesKit'
import { IOSStatusPill } from '../../ui/ios/IOSVisuals'
import {
  PARCEL_TABS, PickupParcel, demoParcels, extractWaybill, parsePickupNotification, updateParcels
} from './PickupParcel'
import { accessParcels } from './PickupParcelStore'
import {
  PICKUP_PLATFORMS, PickupCredential, PickupExpressDetail, PickupExpressItem, PickupGroupedParcels,
  PickupPlatformError, PickupStationGroup, groupExpressItems, isCompleteWaybill, isSfWaybill,
  pickupItemKey, pickupPlatformLabel, usablePickupCode
} from './pickup/PickupModels'
import { ExpressDetailSheetView } from './pickup/PickupDialogs'
import { pickupSession } from './pickup/PickupSession'

function titleOf(item: PickupParcel): string {
  return item.carrier || item.station || '本机取件'
}

function parcelTime(at: number): string {
  const d = new Date(at)
  return String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') +
    ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}

function statusPillLabel(status: string): string {
  if (status === 'WAIT_PICKUP') return '待取件'
  if (status === 'IN_TRANSIT') return '运输中'
  if (status === 'PICKED') return '已取出'
  if (status === 'TIMEOUT') return '超时'
  return '未知'
}

function remoteBrandColor(platform: string, dark: boolean): string {
  if (platform === 'pdd') return dark ? '#FF9D96' : '#B4231B'
  if (platform === 'taobao' || platform === 'cainiao') return dark ? '#FFB36F' : '#A94700'
  return dark ? '#8AB4F8' : '#00396F'
}

function stationAuthNotice(platform: string): string {
  return platform === 'taobao'
    ? '菜鸟需要本人确认，请到「身份码 → 菜鸟」查看'
    : '请在' + pickupPlatformLabel(platform) + '确认取件授权'
}

function makeTrackedItem(no: string, platform: string, code: string): PickupExpressItem {
  const item: PickupExpressItem = new PickupExpressItem()
  item.id = no
  item.platform = platform
  item.station = '跟踪单号'
  item.trackingNo = no
  item.pickupCode = code
  item.pickupCodeSource = platform
  item.status = 'WAIT_PICKUP'
  return item
}

const FALLBACK_ORDER: string[] = ['taobao', 'pdd', 'sf']

/** Full Android ExpressScreen.kt + ExpressViewModel.kt parity:
 * - Parallel streaming multi-platform sync + cross-platform pickup code backfill + tracked waybills
 * - 3-tier funnel waybill lookup + immediate upsert + SF phone suffix card + Cainiao fallback button
 * - Local pasted notification management deduplicated against synced items
 * - Real 识别设置 sheet with 跨平台补查 Toggle
 * - Reactive 3-segment tabs (reads this.tab and live counts directly, zero by-value @Builder primitives). */
@Component
export struct PickupPackages {
  @Prop @Watch('reset') demo: boolean = false
  @Prop @Watch('clearInput') pasteOnly: boolean = false
  @Prop @Watch('accountsChanged') signed: string[] = []
  @Prop relogin: string[] = []
  @StorageProp('nishiAppAppearance') private appearance: string = 'system'
  @StorageProp('nishiFontScale') private textScale: number = 1
  onAccounts: () => void = () => {}
  onIdentity: () => void = () => {}
  onDestination: (id: string) => void = () => {}
  onEndPaste: () => void = () => {}

  @State private widthVp: number = 335
  @State private tab: string = '待取件'
  @State private rows: PickupParcel[] = []
  @State private remoteItems: PickupExpressItem[] = []
  @State private pickedIds: string[] = []
  @State private deletedIds: string[] = []
  @State private crossLookup: boolean = false
  @State private optionsOpen: boolean = false
  @State private busy: boolean = false
  @State private syncLoading: boolean = false
  @State private problem: string = ''
  @State private partialError: string = ''

  @State private input: string = ''
  @State private searching: boolean = false
  @State private result: string = ''
  @State private searchCode: string = ''
  @State private searchCodePlatform: string = ''
  @State private searchSuggestLogin: boolean = false
  @State private unmatched: string = ''
  @State private needSuffixFor: string = ''
  @State private suffixInput: string = ''

  @State private detailOpen: boolean = false
  @State private detailItem: PickupExpressItem = new PickupExpressItem()
  @State private detailData: PickupExpressDetail | undefined = undefined
  @State private detailLoading: boolean = false
  @State private detailError: string = ''

  private editor: TextInputController = new TextInputController()
  private epoch: number = 0
  private syncEpoch: number = 0
  private detailEpoch: number = 0
  private lastRefreshAt: number = 0
  private lastSignedKey: string = ''
  private alive: boolean = false
  private detailCache: Map<string, PickupExpressDetail> = new Map<string, PickupExpressDetail>()

  aboutToAppear(): void {
    this.alive = true
    this.reset()
  }

  aboutToDisappear(): void {
    this.alive = false
    this.epoch++
    this.syncEpoch++
    this.detailEpoch++
    this.clearInput()
    this.rows = []
  }

  private accountsChanged(): void {
    if (!this.alive || this.demo) return
    const nextKey: string = this.signed.slice().sort().join(',')
    if (nextKey === this.lastSignedKey) return
    this.lastSignedKey = nextKey
    this.pickedIds = pickupSession.pickedIds.slice()
    this.deletedIds = pickupSession.deletedIds.slice()
    this.crossLookup = pickupSession.crossLookup
    this.lastRefreshAt = 0
    this.syncRemote(false)
  }

  private clearInput(): void {
    this.input = ''
    this.result = ''
    this.searchCode = ''
    this.searchCodePlatform = ''
    this.searchSuggestLogin = false
    this.unmatched = ''
    this.needSuffixFor = ''
    this.suffixInput = ''
  }

  private clearSearchOnly(): void {
    this.result = ''
    this.searchCode = ''
    this.searchCodePlatform = ''
    this.searchSuggestLogin = false
    this.unmatched = ''
    this.needSuffixFor = ''
    this.suffixInput = ''
  }

  private reset(): void {
    this.epoch++
    this.syncEpoch++
    this.busy = false
    this.syncLoading = false
    this.clearInput()
    this.tab = '待取件'
    this.problem = ''
    this.partialError = ''
    this.optionsOpen = false
    this.detailOpen = false
    this.detailCache = new Map<string, PickupExpressDetail>()
    if (this.demo) {
      this.rows = demoParcels(Date.now())
      this.remoteItems = []
      this.pickedIds = []
      this.deletedIds = []
      this.crossLookup = false
    } else {
      this.rows = []
      this.pickedIds = pickupSession.pickedIds.slice()
      this.deletedIds = pickupSession.deletedIds.slice()
      this.crossLookup = pickupSession.crossLookup
      this.lastSignedKey = this.signed.slice().sort().join(',')
      this.remoteItems = pickupSession.cachedItems.slice()
      this.update('load')
      this.syncRemote(true)
    }
  }

  private toast(message: string): void {
    if (message !== '' && this.alive) {
      this.getUIContext().getPromptAction().showToast({ message: message })
    }
  }

  private async update(action: string, item?: PickupParcel): Promise<void> {
    if (this.busy) return
    const ticket: number = this.epoch
    this.busy = true
    try {
      const context = this.getUIContext().getHostContext()
      if (!context) throw new Error('NO_CONTEXT')
      const changed = this.demo
        ? updateParcels(this.rows, Date.now(), action, item)
        : await accessParcels(context, action, item)
      if (ticket !== this.epoch) return
      this.problem = ''
      this.rows = changed.items
      if (changed.tab !== '') this.tab = changed.tab
      if (action === 'add') {
        this.clearInput()
        this.onEndPaste()
      }
      if (changed.message !== '') {
        this.toast(this.demo && action === 'add' ? '演示记录仅在本页有效' : changed.message)
      }
    } catch {
      if (ticket === this.epoch) this.problem = '无法读写本机取件码，请点刷新重试。'
    } finally {
      if (ticket === this.epoch) this.busy = false
    }
  }

  private upsertRemoteItem(item: PickupExpressItem): void {
    const no: string = item.trackingNo.toUpperCase()
    const key: string = pickupItemKey(item)
    const next: PickupExpressItem[] = this.remoteItems.filter((existing: PickupExpressItem) => {
      if (no !== '' && existing.trackingNo.toUpperCase() === no) return false
      return pickupItemKey(existing) !== key
    })
    next.unshift(item)
    this.remoteItems = next
    pickupSession.cachedItems = next
  }

  private async syncRemote(force: boolean): Promise<void> {
    if (this.demo || !this.alive) return
    const now: number = Date.now()
    if (!force && now - this.lastRefreshAt < 30000) return
    this.lastRefreshAt = now
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx !== undefined) {
      await pickupSession.ensureLoaded(ctx)
    }
    const activePlatforms: string[] = []
    for (let i: number = 0; i < PICKUP_PLATFORMS.length; i++) {
      const p: string = PICKUP_PLATFORMS[i]
      if (pickupSession.isSigned(p)) activePlatforms.push(p)
    }
    this.pickedIds = pickupSession.pickedIds.slice()
    this.deletedIds = pickupSession.deletedIds.slice()
    this.crossLookup = pickupSession.crossLookup
    if (activePlatforms.length === 0) {
      this.remoteItems = []
      this.partialError = ''
      this.syncLoading = false
      return
    }
    const token: number = ++this.syncEpoch
    const silent: boolean = !force && this.remoteItems.length > 0
    this.syncLoading = !silent
    this.partialError = ''
    const byPlatform: Record<string, PickupExpressItem[]> = {}
    const unavailable: string[] = []
    const errors: string[] = []

    const publish = (): void => {
      if (!this.alive || token !== this.syncEpoch) return
      const merged: PickupExpressItem[] = []
      for (let i: number = 0; i < PICKUP_PLATFORMS.length; i++) {
        const list: PickupExpressItem[] | undefined = byPlatform[PICKUP_PLATFORMS[i]]
        if (list !== undefined) {
          for (let j: number = 0; j < list.length; j++) merged.push(list[j])
        }
      }
      this.remoteItems = merged
      pickupSession.cachedItems = merged
    }

    const tasks: Promise<void>[] = activePlatforms.map(async (p: string): Promise<void> => {
      const cred = pickupSession.credentials[p]
      if (cred === undefined) return
      try {
        let items: PickupExpressItem[] = []
        if (p === 'sf') items = await pickupSession.sf.fetchExpressList(cred)
        else if (p === 'taobao') items = await pickupSession.taobao.fetchExpressList(cred)
        else if (p === 'pdd') items = await pickupSession.pdd.fetchExpressList(cred)
        if (!this.alive || token !== this.syncEpoch) return
        if (p !== 'sf') pickupSession.markChecked(cred, true)
        byPlatform[p] = items
        publish()
      } catch (err) {
        if (!this.alive || token !== this.syncEpoch) return
        unavailable.push(p)
        if (err instanceof PickupPlatformError) {
          if (err.kind === 'need_relogin') {
            pickupSession.markChecked(cred, false)
            errors.push(pickupPlatformLabel(p) + '登录已失效，请重新登录')
          } else if (err.kind === 'need_activate') {
            errors.push(stationAuthNotice(p))
          } else if (err.kind === 'rate_limited') {
            errors.push(pickupPlatformLabel(p) + '请求过于频繁，请稍后刷新')
          } else {
            errors.push(pickupPlatformLabel(p) + '加载失败，请稍后重试')
          }
        } else {
          errors.push(pickupPlatformLabel(p) + '网络异常')
        }
      }
    })

    await Promise.all(tasks)
    if (!this.alive || token !== this.syncEpoch) return

    let combined: PickupExpressItem[] = []
    for (let i: number = 0; i < PICKUP_PLATFORMS.length; i++) {
      const list: PickupExpressItem[] | undefined = byPlatform[PICKUP_PLATFORMS[i]]
      if (list !== undefined) {
        for (let j: number = 0; j < list.length; j++) combined.push(list[j])
      }
    }

    // Backfill missing pickup codes from other signed-in platforms when enabled.
    if (this.crossLookup && ctx !== undefined) {
      combined = await this.backfillPickupCodes(ctx, combined, unavailable, errors, token)
      if (!this.alive || token !== this.syncEpoch) return
    }

    // Refresh tracked waybills owned by current sessions.
    if (ctx !== undefined) {
      const tracked: Record<string, string> = pickupSession.trackedForCurrentOwners()
      const trackedKeys: string[] = Object.keys(tracked)
      if (trackedKeys.length > 0) {
        const localPickedNos: string[] = this.localPickedTrackingNos()
        const presentByNo: Record<string, PickupExpressItem> = {}
        for (let i: number = 0; i < combined.length; i++) {
          const it: PickupExpressItem = combined[i]
          if (it.trackingNo !== '') presentByNo[it.trackingNo.toUpperCase()] = it
        }
        for (let i: number = 0; i < trackedKeys.length; i++) {
          const no: string = trackedKeys[i]
          const plat: string = tracked[no]
          if (this.deletedIds.indexOf(no) >= 0 || localPickedNos.indexOf(no) >= 0) {
            await pickupSession.stopTracking(ctx, no)
            continue
          }
          const existing: PickupExpressItem | undefined = presentByNo[no]
          if (existing !== undefined) {
            if (existing.status === 'PICKED' || existing.status === 'TIMEOUT') {
              await pickupSession.stopTracking(ctx, no)
            }
            continue
          }
          if (unavailable.indexOf(plat) >= 0 || !isCompleteWaybill(no)) continue
          const cred = pickupSession.credentials[plat]
          if (cred === undefined || (plat === 'sf' && (cred.extra['mimp'] === '1' || !isSfWaybill(no)))) continue
          try {
            let code: string = ''
            if (plat === 'taobao') code = await pickupSession.taobao.fetchPickupCode(cred, no)
            else if (plat === 'pdd') code = await pickupSession.pdd.fetchPickupCode(cred, no)
            else if (plat === 'sf') code = await pickupSession.sf.fetchPickupCode(cred, no)
            if (!this.alive || token !== this.syncEpoch) return
            if (usablePickupCode(code)) {
              combined.push(makeTrackedItem(no, plat, code))
            }
          } catch (err) {
            if (err instanceof PickupPlatformError) {
              if (err.kind === 'need_relogin') {
                unavailable.push(plat)
                pickupSession.markChecked(cred, false)
              } else if (err.kind === 'rate_limited' || err.kind === 'need_activate') {
                unavailable.push(plat)
              }
            }
          }
        }
      }
    }

    if (!this.alive || token !== this.syncEpoch) return
    this.remoteItems = combined
    pickupSession.cachedItems = combined
    this.pickedIds = pickupSession.pickedIds.slice()
    this.deletedIds = pickupSession.deletedIds.slice()
    this.syncLoading = false
    this.partialError = errors.join('；')
  }

  private async backfillPickupCodes(
    ctx: common.Context,
    items: PickupExpressItem[],
    unavailable: string[],
    errors: string[],
    token: number
  ): Promise<PickupExpressItem[]> {
    const localPicked: string[] = this.localPickedTrackingNos()
    const out: PickupExpressItem[] = []
    for (let i: number = 0; i < items.length; i++) {
      const item: PickupExpressItem = items[i]
      const no: string = item.trackingNo.toUpperCase()
      if (item.status !== 'WAIT_PICKUP' || usablePickupCode(item.pickupCode) || !isCompleteWaybill(no) ||
        this.deletedIds.indexOf(no) >= 0 || localPicked.indexOf(no) >= 0) {
        out.push(item)
        continue
      }
      const recorded: string = pickupSession.pickupChannels[no] ?? ''
      const candidates: string[] = []
      if (recorded !== '' && recorded !== item.platform && unavailable.indexOf(recorded) < 0 &&
        pickupSession.isSigned(recorded)) {
        candidates.push(recorded)
      }
      for (let j: number = 0; j < FALLBACK_ORDER.length; j++) {
        const p: string = FALLBACK_ORDER[j]
        if (p !== item.platform && p !== recorded && unavailable.indexOf(p) < 0 && pickupSession.isSigned(p)) {
          candidates.push(p)
        }
      }
      for (let j: number = 0; j < candidates.length; j++) {
        if (!this.alive || token !== this.syncEpoch) return out
        const plat: string = candidates[j]
        const cred = pickupSession.credentials[plat]
        if (cred === undefined) continue
        if (plat === 'sf' && (!isSfWaybill(no) || cred.extra['mimp'] === '1')) continue
        try {
          let code: string = ''
          if (plat === 'taobao') code = await pickupSession.taobao.fetchPickupCode(cred, no)
          else if (plat === 'pdd') code = await pickupSession.pdd.fetchPickupCode(cred, no)
          else if (plat === 'sf') code = await pickupSession.sf.fetchPickupCode(cred, no)
          if (usablePickupCode(code)) {
            item.pickupCode = code
            item.pickupCodeSource = plat
            await pickupSession.savePickupChannel(ctx, no, plat)
            break
          }
        } catch (err) {
          if (err instanceof PickupPlatformError) {
            if (err.kind === 'need_relogin') {
              unavailable.push(plat)
              pickupSession.markChecked(cred, false)
              errors.push(pickupPlatformLabel(plat) + '登录已失效，请重新登录')
            } else if (err.kind === 'need_activate') {
              unavailable.push(plat)
              errors.push(stationAuthNotice(plat))
            } else if (err.kind === 'rate_limited') {
              unavailable.push(plat)
              errors.push(pickupPlatformLabel(plat) + '请求过于频繁，请稍后刷新')
            }
          }
        }
      }
      out.push(item)
    }
    return out
  }

  private refreshAll(): void {
    this.update('refresh')
    if (!this.demo) this.syncRemote(true)
  }

  private localPickedTrackingNos(): string[] {
    const out: string[] = []
    for (let i: number = 0; i < this.rows.length; i++) {
      const row: PickupParcel = this.rows[i]
      if (row.status === '已签收' && row.trackingNo !== '') {
        out.push(row.trackingNo.toUpperCase())
      }
    }
    return out
  }

  private mergedPickedKeys(): string[] {
    const out: string[] = this.pickedIds.slice()
    const localNos: string[] = this.localPickedTrackingNos()
    for (let i: number = 0; i < this.remoteItems.length; i++) {
      const item: PickupExpressItem = this.remoteItems[i]
      if (item.trackingNo !== '' && localNos.indexOf(item.trackingNo.toUpperCase()) >= 0) {
        const key: string = pickupItemKey(item)
        if (out.indexOf(key) < 0) out.push(key)
      }
    }
    return out
  }

  private grouped(): PickupGroupedParcels {
    return groupExpressItems(this.remoteItems, this.mergedPickedKeys(), this.deletedIds)
  }

  private remoteGroupsForTab(label: string): PickupStationGroup[] {
    const g: PickupGroupedParcels = this.grouped()
    if (label === '待取件') return g.waitGroups
    if (label === '运输中') return g.transitGroups
    return g.pickedGroups
  }

  private localRowsForTab(label: string): PickupParcel[] {
    const g: PickupGroupedParcels = this.grouped()
    const activeNos: string[] = []
    const activeCodePairs: string[] = []
    for (let i: number = 0; i < g.waitGroups.length; i++) {
      const items: PickupExpressItem[] = g.waitGroups[i].items
      for (let j: number = 0; j < items.length; j++) {
        const it: PickupExpressItem = items[j]
        if (usablePickupCode(it.pickupCode)) {
          if (it.trackingNo !== '') activeNos.push(it.trackingNo.toUpperCase())
          activeCodePairs.push(it.pickupCode + '|' + it.station)
        }
      }
    }
    const closedNos: string[] = []
    for (let i: number = 0; i < g.pickedGroups.length; i++) {
      const items: PickupExpressItem[] = g.pickedGroups[i].items
      for (let j: number = 0; j < items.length; j++) {
        if (items[j].trackingNo !== '') closedNos.push(items[j].trackingNo.toUpperCase())
      }
    }
    return this.rows.filter((item: PickupParcel) => {
      if (item.status !== label) return false
      if (item.trackingNo !== '') {
        const no: string = item.trackingNo.toUpperCase()
        if (activeNos.indexOf(no) >= 0 || closedNos.indexOf(no) >= 0 || this.deletedIds.indexOf(no) >= 0) {
          return false
        }
      } else if (activeCodePairs.indexOf(item.code + '|' + item.station) >= 0) {
        return false
      }
      return true
    })
  }

  private tabCount(label: string): number {
    let total: number = this.localRowsForTab(label).length
    const groups: PickupStationGroup[] = this.remoteGroupsForTab(label)
    for (let i: number = 0; i < groups.length; i++) total += groups[i].items.length
    return total
  }

  private async copy(value: string): Promise<void> {
    const ticket: number = this.epoch
    try {
      const clip = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, value)
      const props = clip.getProperty()
      props.shareOption = pasteboard.ShareOption.LOCALDEVICE
      clip.setProperty(props)
      await pasteboard.getSystemPasteboard().setData(clip)
      if (ticket === this.epoch) this.toast('已复制')
    } catch {
      if (ticket === this.epoch) this.toast('未能复制，请重试')
    }
  }

  private async toggleCrossLookup(enabled: boolean): Promise<void> {
    this.crossLookup = enabled
    if (this.demo) return
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx !== undefined) {
      await pickupSession.setCrossLookup(ctx, enabled)
      this.syncRemote(true)
    }
  }

  private removeLocal(item: PickupParcel): void {
    const ticket: number = this.epoch
    this.getUIContext().showAlertDialog({
      title: '删除本机取件码',
      message: item.status === '待取件' ? '确认删除取件码 ' + item.code + '？' : '确认从本机删除此包裹记录？',
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: {
        value: '删除',
        action: () => { if (ticket === this.epoch) this.update('delete', item) }
      }
    })
  }

  private removeRemote(item: PickupExpressItem): void {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    this.getUIContext().showAlertDialog({
      title: '删除包裹',
      message: item.trackingNo !== '' ? '确认删除运单 ' + item.trackingNo + '？重新查询该单号可恢复。' : '确认从列表中删除此包裹？',
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: {
        value: '删除',
        action: async () => {
          if (ctx === undefined) return
          const key: string = pickupItemKey(item)
          await pickupSession.deleteItem(ctx, key)
          if (item.trackingNo !== '') {
            await pickupSession.deleteItem(ctx, item.trackingNo.toUpperCase())
            await pickupSession.stopTracking(ctx, item.trackingNo)
          }
          this.deletedIds = pickupSession.deletedIds.slice()
          this.toast('已删除')
        }
      }
    })
  }

  private async markRemotePicked(item: PickupExpressItem): Promise<void> {
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (ctx === undefined) return
    await pickupSession.markItemPicked(ctx, pickupItemKey(item))
    if (item.trackingNo !== '') {
      await pickupSession.stopTracking(ctx, item.trackingNo)
    }
    this.pickedIds = pickupSession.pickedIds.slice()
    this.toast('已移入已签收')
  }

  private confirm(item: PickupParcel): void {
    const ticket: number = this.epoch
    let message: string = item.code
    if (item.carrier !== '') message += '\n' + item.carrier
    if (item.station !== '' && item.station !== item.carrier) {
      message += (item.carrier !== '' ? ' · ' : '\n') + item.station
    }
    if (item.trackingNo !== '') message += '\n运单号 ' + item.trackingNo
    this.getUIContext().showAlertDialog({
      title: '加入本机待取件？',
      message: message + (this.demo ? '\n\n演示记录仅在本页有效。' : '\n\n仅在本机保留识别结果，最多 7 天。不会保存原文或联网查询。'),
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: {
        value: '确认添加',
        action: () => { if (ticket === this.epoch) this.update('add', item) }
      }
    })
  }

  private async submit(): Promise<void> {
    if (this.busy || this.searching || this.input.trim() === '') return
    this.editor.stopEditing()
    const item = parsePickupNotification(this.input, Date.now())
    if (item !== undefined) {
      this.confirm(item)
      return
    }
    if (this.pasteOnly) {
      this.toast('未识别出完整取件码，请粘贴包含取件码的通知')
      return
    }
    const no: string = extractWaybill(this.input)
    if (no === '') {
      this.clearSearchOnly()
      this.result = '未识别到有效运单号，请检查后重试'
      return
    }
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    if (!this.demo && ctx !== undefined) {
      await pickupSession.unmarkDeleted(ctx, no)
      this.deletedIds = pickupSession.deletedIds.slice()
    }
    this.clearSearchOnly()
    this.input = no
    this.unmatched = no

    // Tier 0: instant hit from synced remote items or local pasted records
    const remoteMatch: PickupExpressItem | undefined =
      this.remoteItems.find((row: PickupExpressItem) => row.trackingNo.toUpperCase() === no)
    const localMatch: PickupParcel | undefined =
      this.rows.find((row: PickupParcel) => row.trackingNo.toUpperCase() === no)
    const remoteClosed: boolean = remoteMatch !== undefined &&
      (remoteMatch.status === 'PICKED' || remoteMatch.status === 'TIMEOUT' ||
        this.mergedPickedKeys().indexOf(pickupItemKey(remoteMatch)) >= 0)
    if (remoteClosed || (localMatch !== undefined && localMatch.status === '已签收')) {
      this.result = '该包裹已签收或已过期'
      this.unmatched = ''
      return
    }
    if (remoteMatch !== undefined && usablePickupCode(remoteMatch.pickupCode)) {
      const plat: string = remoteMatch.pickupCodeSource || remoteMatch.platform
      this.searchCode = remoteMatch.pickupCode
      this.searchCodePlatform = pickupPlatformLabel(plat)
      this.result = '已从本地列表命中（' + (remoteMatch.station || pickupPlatformLabel(plat)) + '）'
      this.unmatched = ''
      return
    }
    if (localMatch !== undefined && localMatch.code !== '') {
      this.searchCode = localMatch.code
      this.searchCodePlatform = titleOf(localMatch)
      this.result = '已从本机识别（' + (localMatch.station || titleOf(localMatch)) + '）'
      this.unmatched = ''
      return
    }

    if (this.demo) {
      this.result = '演示包裹中没有这个单号。'
      return
    }

    // Tier 1: parallel multi-platform lookup
    this.searching = true
    const sfWaybill: boolean = isSfWaybill(no)
    const sfCred = sfWaybill && pickupSession.isSigned('sf') ? pickupSession.credentials['sf'] : undefined
    const campusSf: boolean = sfCred !== undefined && sfCred.extra['mimp'] === '1'
    const tbCred = pickupSession.isSigned('taobao') ? pickupSession.credentials['taobao'] : undefined
    const pddCred = pickupSession.isSigned('pdd') ? pickupSession.credentials['pdd'] : undefined

    const checked: string[] = []
    const unlogged: string[] = []
    const failures: Record<string, string> = {}
    if (sfWaybill && sfCred === undefined) unlogged.push('顺丰')
    if (tbCred === undefined) unlogged.push('淘宝')
    if (pddCred === undefined) unlogged.push('拼多多')

    let sfCode: string = ''
    const tbBox: PickupExpressItem[] = []
    let pddCode: string = ''

    const handleLookupErr = (platform: string, cred: PickupCredential, err: Object): void => {
      const label: string = pickupPlatformLabel(platform)
      if (err instanceof PickupPlatformError) {
        if (err.kind === 'need_relogin') {
          pickupSession.markChecked(cred, false)
          failures[platform] = label + '登录失效，请重新登录'
        } else if (err.kind === 'need_activate') {
          failures[platform] = stationAuthNotice(platform)
        } else if (err.kind === 'rate_limited') {
          failures[platform] = label + '请求过于频繁，请稍后重试'
        } else {
          failures[platform] = label + '查询失败，请稍后重试'
        }
      } else {
        failures[platform] = label + '查询失败，请稍后重试'
      }
    }

    try {
      const jobs: Promise<void>[] = []
      if (sfCred !== undefined && !campusSf) {
        jobs.push((async (): Promise<void> => {
          try {
            const res: string = await pickupSession.sf.fetchPickupCode(sfCred, no)
            checked.push('顺丰')
            if (usablePickupCode(res)) sfCode = res
          } catch (err) {
            handleLookupErr('sf', sfCred, err as Object)
          }
        })())
      }
      if (tbCred !== undefined) {
        jobs.push((async (): Promise<void> => {
          try {
            const res: PickupExpressItem | undefined = await pickupSession.taobao.lookupWaybill(tbCred, no, false)
            checked.push('淘宝')
            if (res !== undefined && res.trackingNo.toUpperCase() === no) tbBox.push(res)
          } catch (err) {
            handleLookupErr('taobao', tbCred, err as Object)
          }
        })())
      }
      if (pddCred !== undefined) {
        jobs.push((async (): Promise<void> => {
          try {
            const res: string = await pickupSession.pdd.fetchPickupCode(pddCred, no)
            checked.push('拼多多')
            if (usablePickupCode(res)) pddCode = res
          } catch (err) {
            handleLookupErr('pdd', pddCred, err as Object)
          }
        })())
      }
      await Promise.all(jobs)
      if (!this.alive) return

      const tbItem: PickupExpressItem | undefined = tbBox.length > 0 ? tbBox[0] : undefined
      const tbClosed: boolean = tbItem !== undefined && (tbItem.status === 'PICKED' || tbItem.status === 'TIMEOUT')
      const tbCode: string = tbItem !== undefined && tbItem.status === 'WAIT_PICKUP' && usablePickupCode(tbItem.pickupCode)
        ? tbItem.pickupCode : ''
      const bestPlat: string = tbClosed ? '' : (sfCode !== '' ? 'sf' : (tbCode !== '' ? 'taobao' : (pddCode !== '' ? 'pdd' : '')))
      const bestCode: string = bestPlat === 'sf' ? sfCode : (bestPlat === 'taobao' ? tbCode : (bestPlat === 'pdd' ? pddCode : ''))

      if (bestPlat !== '' && bestCode !== '') {
        if (ctx !== undefined) await pickupSession.addTracked(ctx, no, bestPlat)
        const upserted: PickupExpressItem = (bestPlat === 'taobao' && tbItem !== undefined)
          ? tbItem
          : makeTrackedItem(no, bestPlat, bestCode)
        this.upsertRemoteItem(upserted)
        this.searchCode = bestCode
        this.searchCodePlatform = pickupPlatformLabel(bestPlat)
        this.result = '来自' + pickupPlatformLabel(bestPlat) + ' · 已加入下方列表'
        this.input = ''
        this.unmatched = ''
        return
      }

      if (tbItem !== undefined) {
        if (ctx !== undefined) {
          if (tbClosed) await pickupSession.stopTracking(ctx, no)
          else await pickupSession.addTracked(ctx, no, 'taobao')
        }
        this.upsertRemoteItem(tbItem)
        const st: string = tbItem.station || '菜鸟驿站'
        if (tbItem.status === 'PICKED') {
          this.result = '菜鸟/淘宝显示该包裹已签收（' + st + '），已同步到列表'
          this.unmatched = ''
        } else if (tbItem.status === 'TIMEOUT') {
          this.result = '菜鸟/淘宝显示该包裹已过期'
          this.unmatched = ''
        } else if (tbItem.status === 'WAIT_PICKUP') {
          this.result = '菜鸟/淘宝显示已入库（' + st + '）但接口未返回取件码，可打开菜鸟 App 查看'
        } else {
          this.result = '菜鸟/淘宝显示运输中（' + st + '），已加入跟踪'
        }
        return
      }

      // Tier 2: SF YJY-Auth suffix verification prompt
      if (sfCred !== undefined && !campusSf && failures['sf'] === undefined) {
        this.needSuffixFor = no
        this.result = '顺丰列表未命中，可输入收件手机后 4 位验证查询'
        return
      }

      const messages: string[] = []
      if (checked.length > 0) {
        const unique: string[] = []
        for (let i: number = 0; i < checked.length; i++) {
          if (unique.indexOf(checked[i]) < 0) unique.push(checked[i])
        }
        messages.push(unique.join('、') + '未返回该单的取件码')
      }
      if (campusSf) messages.push('顺丰校园账号仅提供待取列表，请在「待取件」中查看')
      const fKeys: string[] = Object.keys(failures)
      for (let i: number = 0; i < fKeys.length; i++) messages.push(failures[fKeys[i]])
      if (unlogged.length > 0) messages.push('未登录：' + unlogged.join('、'))
      this.result = messages.length > 0 ? messages.join('\n') : '未查到取件码'
      this.searchSuggestLogin = unlogged.length > 0 || fKeys.some((k: string) => pickupSession.needsRelogin(k))
    } finally {
      if (this.alive) this.searching = false
    }
  }

  private async submitSuffix(): Promise<void> {
    if (this.searching || this.suffixInput.length !== 4 || this.needSuffixFor === '') return
    const sfCred = pickupSession.credentials['sf']
    if (sfCred === undefined) return
    const no: string = this.needSuffixFor
    const ctx: common.Context | undefined = this.getUIContext().getHostContext()
    this.searching = true
    try {
      const code: string = await pickupSession.sf.fetchPickupCodeWithSuffix(sfCred, no, this.suffixInput)
      if (!this.alive) return
      if (usablePickupCode(code)) {
        if (ctx !== undefined) await pickupSession.addTracked(ctx, no, 'sf')
        this.upsertRemoteItem(makeTrackedItem(no, 'sf', code))
        this.searchCode = code
        this.searchCodePlatform = '顺丰'
        this.needSuffixFor = ''
        this.suffixInput = ''
        this.input = ''
        this.unmatched = ''
        this.result = '来自顺丰 · 已加入下方列表'
      } else {
        this.result = '未查到取件码，请核对尾号、运单号和取件状态'
      }
    } catch {
      if (this.alive) this.toast('查询失败，请稍后重试')
    } finally {
      if (this.alive) this.searching = false
    }
  }

  private async copyAndOpenCainiao(): Promise<void> {
    const no: string = this.unmatched
    if (no === '') return
    await this.copy(no)
    this.onDestination('cainiao-code')
  }

  private async pasteFromClipboard(): Promise<void> {
    try {
      const data: pasteboard.PasteData = await pasteboard.getSystemPasteboard().getData()
      const text: string = (data.getPrimaryText() ?? '').trim()
      if (!this.alive) return
      if (text === '') {
        this.toast('剪贴板为空，请先复制取件短信或运单号')
        return
      }
      this.input = text
      this.clearSearchOnly()
      const parsed = parsePickupNotification(text, Date.now())
      if (parsed !== undefined) {
        this.confirm(parsed)
      } else if (!this.pasteOnly && extractWaybill(text) !== '') {
        this.submit()
      }
    } catch {
      if (this.alive) this.toast('未能读取剪贴板，请长按输入框手动粘贴')
    }
  }

  private async openDetail(item: PickupExpressItem): Promise<void> {
    this.detailItem = item
    this.detailOpen = true
    this.detailError = ''
    const key: string = pickupItemKey(item)
    const cached: PickupExpressDetail | undefined = this.detailCache.get(key)
    if (cached !== undefined) {
      this.detailData = cached
      this.detailLoading = false
      return
    }
    this.detailData = undefined
    this.detailLoading = true
    const token: number = ++this.detailEpoch
    try {
      const cred = pickupSession.credentials[item.platform]
      if (cred === undefined) {
        this.detailError = '请先登录' + pickupPlatformLabel(item.platform) + '账号'
        return
      }
      let detail: PickupExpressDetail | undefined = undefined
      if (item.platform === 'taobao') detail = await pickupSession.taobao.fetchDetail(cred, item)
      else if (item.platform === 'pdd') detail = await pickupSession.pdd.fetchDetail(cred, item)
      else if (item.platform === 'sf') detail = await pickupSession.sf.fetchDetail(cred, item)
      if (!this.alive || token !== this.detailEpoch) return
      if (detail !== undefined) {
        this.detailCache.set(key, detail)
        this.detailData = detail
      } else {
        this.detailError = '暂无物流详情'
      }
    } catch {
      if (this.alive && token === this.detailEpoch) this.detailError = '获取物流详情失败，请重试'
    } finally {
      if (this.alive && token === this.detailEpoch) this.detailLoading = false
    }
  }

  private isCode(): boolean {
    return parsePickupNotification(this.input, Date.now()) !== undefined
  }

  private compact(): boolean {
    return this.widthVp < 325 || this.textScale > 1.15
  }

  private accountLabel(): string {
    if (this.demo) return '离线演示'
    if (this.signed.length === 0) return this.compact() ? '本机' : '本机取件码'
    return this.compact() ? '已连 ' + this.signed.length + ' 个' : '已连接 ' + this.signed.length + ' 个平台'
  }

  @Builder
  private remoteRow(item: PickupExpressItem) {
    Column({ space: 8 }) {
      Row({ space: 10 }) {
        if (item.imageUrl !== '') {
          Image(item.imageUrl).width(46).height(46).borderRadius(10).objectFit(ImageFit.Cover)
        } else {
          Text(pickupPlatformLabel(item.platform).slice(0, 1))
            .fontSize(20).fontWeight(FontWeight.Bold)
            .fontColor(remoteBrandColor(item.platform, this.appearance === 'dark'))
            .textAlign(TextAlign.Center).width(46).height(46).borderRadius(11)
            .backgroundColor($r('app.color.nishi_ios_surface'))
        }
        Column({ space: 3 }) {
          Row({ space: 6 }) {
            Text(item.trackingNo || (pickupPlatformLabel(item.platform) + '包裹'))
              .fontFamily('monospace').fontSize(14).fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
              .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            IOSStatusPill({
              text: statusPillLabel(item.status),
              tint: item.status === 'WAIT_PICKUP' || item.status === 'IN_TRANSIT'
                ? $r('app.color.nishi_ios_accent_ink') : $r('app.color.nishi_ios_secondary'),
              back: item.status === 'WAIT_PICKUP' || item.status === 'IN_TRANSIT'
                ? $r('app.color.nishi_ios_accent_soft') : $r('app.color.nishi_ios_surface')
            })
          }.width('100%')
          if (item.summary !== '') {
            Text(item.summary).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
              .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          }
        }.alignItems(HorizontalAlign.Start).layoutWeight(1)
      }.width('100%')
      if (item.status === 'WAIT_PICKUP' && item.pickupCode !== '' && (this.compact() || item.pickupCode.length > 11)) {
        Text(item.pickupCode).fontSize(23).fontWeight(FontWeight.Bold).fontFamily('monospace').fontFeature('"tnum"')
          .fontColor($r('app.color.nishi_ios_accent_ink')).width('100%')
          .onClick(() => { this.copy(item.pickupCode) })
      }
      Row({ space: 6 }) {
        Column({ space: 3 }) {
          if (item.status === 'WAIT_PICKUP' && item.pickupCode !== '' && !this.compact() && item.pickupCode.length <= 11) {
            Text(item.pickupCode).fontSize(23).fontWeight(FontWeight.Bold).fontFamily('monospace').fontFeature('"tnum"')
              .fontColor($r('app.color.nishi_ios_accent_ink'))
              .onClick(() => { this.copy(item.pickupCode) })
          }
          if (item.arrivedAt > 0 || item.pickupCodeSource !== '') {
            Text([
              item.arrivedAt > 0 ? '入仓 ' + parcelTime(item.arrivedAt) : '',
              item.pickupCodeSource !== '' ? '来自' + pickupPlatformLabel(item.pickupCodeSource) : ''
            ].filter((s: string) => s !== '').join(' · '))
              .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
          }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        if (item.status !== 'PICKED' && item.status !== 'TIMEOUT') {
          Button('已取出', { type: ButtonType.Normal }).constraintSize({ minHeight: 40 }).fontSize(13)
            .borderRadius(12).fontWeight(600).fontColor($r('app.color.nishi_ios_accent_ink'))
            .backgroundColor($r('app.color.nishi_ios_accent_soft'))
            .onClick(() => { this.markRemotePicked(item) })
        }
      }.width('100%')
    }.width('100%').alignItems(HorizontalAlign.Start).padding(14).borderRadius(16)
      .backgroundColor($r('app.color.nishi_ios_card'))
      .onClick(() => { this.openDetail(item) })
      .gesture(LongPressGesture().onAction(() => { this.removeRemote(item) }))
  }

  @Builder
  private parcelRow(item: PickupParcel) {
    Column({ space: 8 }) {
      Row({ space: 10 }) {
        Text(titleOf(item).slice(0, 1)).fontSize(20).fontWeight(FontWeight.Bold)
          .fontColor($r('app.color.nishi_ios_accent_ink')).textAlign(TextAlign.Center)
          .width(46).height(46).borderRadius(11).backgroundColor($r('app.color.nishi_ios_accent_soft'))
        Column({ space: 3 }) {
          Text(titleOf(item)).fontSize(15).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
          if (item.station !== '' && item.station !== titleOf(item)) {
            Text(item.station).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
          }
        }.alignItems(HorizontalAlign.Start).layoutWeight(1)
        IOSStatusPill({
          text: item.status,
          tint: item.status === '已签收' ? $r('app.color.nishi_ios_green') : $r('app.color.nishi_ios_accent_ink'),
          back: item.status === '已签收' ? $r('app.color.nishi_ios_green_soft') : $r('app.color.nishi_ios_accent_soft')
        })
      }.width('100%')
      if (item.trackingNo !== '') {
        Text('运单号 ' + item.trackingNo).fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
          .onClick(() => { this.copy(item.trackingNo) })
      }
      if (item.status === '待取件' && (this.compact() || item.code.length > 10)) {
        Text(item.code).fontSize(23).fontWeight(FontWeight.Bold).fontFamily('monospace')
          .fontColor($r('app.color.nishi_ios_accent_ink')).onClick(() => { this.copy(item.code) })
      }
      Row({ space: 6 }) {
        Column({ space: 3 }) {
          if (item.status === '待取件' && !this.compact() && item.code.length <= 10) {
            Text(item.code).fontSize(23).fontWeight(FontWeight.Bold).fontFamily('monospace')
              .fontColor($r('app.color.nishi_ios_accent_ink')).onClick(() => { this.copy(item.code) })
          }
          Text(parcelTime(item.receivedAt)).fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        if (item.status !== '已签收') {
          Button('已取出', { type: ButtonType.Normal }).constraintSize({ minHeight: 40 }).fontSize(13)
            .borderRadius(12).fontWeight(600).fontColor($r('app.color.nishi_ios_accent_ink'))
            .backgroundColor($r('app.color.nishi_ios_accent_soft')).enabled(!this.busy)
            .onClick(() => { this.update('pick', item) })
        }
        Button({ type: ButtonType.Normal }) {
          Image($r('app.media.nishi_ios_trash')).width(18).height(18).colorFilter($r('app.color.nishi_ios_secondary'))
        }.width(40).height(40).padding(0).backgroundColor(Color.Transparent).accessibilityText('删除')
          .enabled(!this.busy).onClick(() => { this.removeLocal(item) })
      }.width('100%')
    }.width('100%').alignItems(HorizontalAlign.Start).padding(14).borderRadius(16)
      .backgroundColor($r('app.color.nishi_ios_card')).onClick(() => {
        if (item.status === '待取件') this.copy(item.code)
      }).gesture(LongPressGesture().onAction(() => { this.removeLocal(item) }))
  }

  @Builder
  private optionsSheet() {
    Column({ space: 14 }) {
      Text('取件码识别').fontSize(19).fontWeight(FontWeight.Bold)
        .fontColor($r('app.color.nishi_ios_ink')).width('100%')
      Text('长按输入框粘贴取件通知，核对后再添加。识别结果仅在本机加密保存，最多 7 天，不保存原文。' +
        (this.demo ? '演示记录不会保存。' : ''))
        .fontSize(14).lineHeight(21).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
      Button('粘贴取件通知', { type: ButtonType.Normal }).width('100%').constraintSize({ minHeight: 44 })
        .borderRadius(12).fontSize(15).fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
        .border({ width: 1, radius: 12, color: $r('app.color.nishi_ios_strong_line') })
        .onClick(() => {
          this.optionsOpen = false
          this.getUIContext().getFocusController().requestFocus('nishi-pickup-input')
        })
      Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
      Row({ space: 12 }) {
        Text('跨平台补查').fontSize(16).fontWeight(FontWeight.Bold)
          .fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
        Toggle({ type: ToggleType.Switch, isOn: this.crossLookup })
          .selectedColor($r('app.color.nishi_ios_accent'))
          .enabled(!this.demo)
          .onChange((isOn: boolean) => { this.toggleCrossLookup(isOn) })
      }.width('100%')
      Text('开启后，待取件包裹缺少取件码时，会将运单号发给其他已登录的快递平台查询。')
        .fontSize(13).lineHeight(20).fontColor($r('app.color.nishi_ios_secondary')).width('100%')
      Button('完成', { type: ButtonType.Normal }).width('100%').constraintSize({ minHeight: 46 })
        .borderRadius(14).fontSize(15).fontWeight(600).fontColor(Color.White)
        .backgroundColor($r('app.color.nishi_ios_login_button'))
        .onClick(() => { this.optionsOpen = false })
    }.width('100%').padding({ left: 20, right: 20, top: 8, bottom: 28 }).alignItems(HorizontalAlign.Start)
  }

  @Builder
  private detailSheet() {
    ExpressDetailSheetView({
      item: this.detailItem,
      detail: this.detailData,
      loading: this.detailLoading,
      error: this.detailError,
      onCopy: (val: string) => { this.copy(val) },
      onRetry: () => {
        this.detailCache.delete(pickupItemKey(this.detailItem))
        this.openDetail(this.detailItem)
      }
    })
  }

  build() {
    Column() {
      // Toolbar (no by-value @Builder)
      Row() {
        Text(this.accountLabel()).fontSize(13)
          .fontColor($r('app.color.nishi_ios_secondary')).layoutWeight(1).maxLines(1)
        Text('识别设置').fontSize(14).fontWeight(600).fontColor($r('app.color.nishi_ios_accent_ink'))
          .constraintSize({ minHeight: 44 }).padding({ left: 8, right: 8 })
          .onClick(() => { this.optionsOpen = true })
          .bindSheet(this.optionsOpen, this.optionsSheet(), {
            showClose: true,
            dragBar: true,
            detents: [SheetSize.FIT_CONTENT],
            backgroundColor: $r('app.color.nishi_ios_card'),
            onDisappear: () => { this.optionsOpen = false }
          })
        Text('账号').fontSize(14).fontWeight(600).fontColor($r('app.color.nishi_ios_accent_ink'))
          .constraintSize({ minHeight: 44 }).padding({ left: 8, right: 8 }).onClick(() => { this.onAccounts() })
        Button({ type: ButtonType.Normal }) {
          if (this.busy || this.syncLoading) {
            LoadingProgress().width(18).height(18).color($r('app.color.nishi_ios_accent'))
          } else {
            Image($r('app.media.nishi_ios_refresh')).width(20).height(20).colorFilter($r('app.color.nishi_ios_secondary'))
          }
        }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).accessibilityText('刷新快递')
          .enabled(!this.busy && !this.syncLoading).onClick(() => { this.refreshAll() })
      }.width('100%')

      Scroll() {
        Column({ space: 10 }) {
          // Search / paste notification card
          Column({ space: 8 }) {
            Row({ space: 10 }) {
              TextInput({
                text: this.input,
                controller: this.editor,
                placeholder: this.pasteOnly ? '取件通知' : (this.compact() ? '单号或短信' : '运单号或取件短信')
              })
                .id('nishi-pickup-input').layoutWeight(1).constraintSize({ minHeight: 50 })
                .defaultFocus(this.pasteOnly).fontSize(15).fontColor($r('app.color.nishi_ios_ink'))
                .placeholderColor($r('app.color.nishi_ios_secondary')).backgroundColor(Color.Transparent)
                .padding({ left: 12, right: 8 }).border({ width: 1, color: $r('app.color.nishi_ios_strong_line'), radius: 12 })
                .cancelButton({ style: CancelButtonStyle.INPUT }).enterKeyType(EnterKeyType.Search)
                .onSubmit(() => { this.submit() }).onChange((value: string) => {
                  this.input = value
                  this.result = ''
                  this.searchCode = ''
                  this.searchCodePlatform = ''
                  this.searchSuggestLogin = false
                  this.unmatched = ''
                })
              Button({ type: ButtonType.Normal }) {
                Row({ space: 4 }) {
                  if (this.searching) {
                    LoadingProgress().width(16).height(16).color(Color.White)
                  } else if (!this.isCode() && !this.pasteOnly) {
                    Image($r('app.media.nishi_ios_sched_search')).width(17).height(17)
                      .colorFilter(this.input.trim() === '' ? $r('app.color.nishi_ios_secondary') : Color.White)
                  }
                  Text(this.isCode() || this.pasteOnly ? '添加' : '查询').fontSize(14).fontWeight(600)
                    .fontColor(this.input.trim() === '' ? $r('app.color.nishi_ios_secondary') : Color.White)
                }
              }.padding({ left: 14, right: 14 }).constraintSize({ minHeight: 44 }).borderRadius(12)
                .backgroundColor(this.input.trim() === '' ? $r('app.color.nishi_ios_surface') : $r('app.color.nishi_ios_login_button'))
                .enabled(!this.busy && !this.searching && this.input.trim() !== '').onClick(() => { this.submit() })
            }.width('100%')
            Row({ space: 8 }) {
              Text(this.isCode() ? (this.demo ? '已识别取件码，演示模式不会保存。' : '已识别取件码，确认后仅保存在本机') :
                (this.pasteOnly ? '点右侧按钮一键粘贴含取件码的通知，无需短信权限。' : '点右侧按钮可一键粘贴取件短信或单号。查件仅发送运单号给已登录平台。'))
                .fontSize(12).fontColor($r('app.color.nishi_ios_secondary')).layoutWeight(1)
              PasteButton({ icon: PasteIconStyle.LINES, text: PasteDescription.PASTE, buttonType: ButtonType.Normal })
                .fontSize(12).iconSize(14).borderRadius(10)
                .padding({ left: 10, right: 10, top: 6, bottom: 6 })
                .fontColor($r('app.color.nishi_ios_accent_ink'))
                .iconColor($r('app.color.nishi_ios_accent_ink'))
                .backgroundColor($r('app.color.nishi_ios_surface'))
                .onClick((_event: ClickEvent, result: PasteButtonOnClickResult) => {
                  if (result === PasteButtonOnClickResult.SUCCESS) {
                    this.pasteFromClipboard()
                  }
                })
            }.width('100%').alignItems(VerticalAlign.Center)
            if (this.pasteOnly) {
              Text('返回单号查询').fontSize(14).fontWeight(600).fontColor($r('app.color.nishi_ios_accent_ink'))
                .padding({ top: 4, bottom: 4 }).onClick(() => { this.onEndPaste() })
            }
            if (!this.pasteOnly && (this.searchCode !== '' || this.result !== '')) {
              Divider().strokeWidth(0.5).color($r('app.color.nishi_ios_line'))
              Row() {
                Text('查询结果').fontSize(12).fontWeight(FontWeight.Medium)
                  .fontColor($r('app.color.nishi_ios_secondary')).layoutWeight(1)
                Button({ type: ButtonType.Normal }) {
                  Text('×').fontSize(18).fontColor($r('app.color.nishi_ios_secondary'))
                }.width(30).height(30).padding(0).backgroundColor(Color.Transparent)
                  .accessibilityText('关闭查询结果').onClick(() => { this.clearSearchOnly() })
              }.width('100%')
              if (this.searchCode !== '') {
                Column({ space: 4 }) {
                  Text('取件码（' + this.searchCodePlatform + '）· 点击复制')
                    .fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
                  Text(this.searchCode).fontSize(30).fontWeight(FontWeight.Bold).fontFamily('monospace').fontFeature('"tnum"')
                    .fontColor($r('app.color.nishi_ios_accent'))
                }.width('100%').padding(12).borderRadius(12).alignItems(HorizontalAlign.Start)
                  .backgroundColor($r('app.color.nishi_ios_surface'))
                  .onClick(() => { this.copy(this.searchCode) })
              }
              if (this.result !== '') {
                Text(this.result).fontSize(13).lineHeight(19).fontColor($r('app.color.nishi_ios_ink'))
              }
              if (this.searchCode === '' && this.unmatched !== '' && !this.demo) {
                Row({ space: 8 }) {
                  Button('复制单号并打开菜鸟查件', { type: ButtonType.Normal })
                    .constraintSize({ minHeight: 38 }).padding({ left: 12, right: 12 })
                    .borderRadius(10).fontSize(12).fontWeight(FontWeight.Medium)
                    .fontColor($r('app.color.nishi_ios_accent_ink')).backgroundColor(Color.Transparent)
                    .border({ width: 1, radius: 10, color: $r('app.color.nishi_ios_strong_line') })
                    .onClick(() => { this.copyAndOpenCainiao() })
                  if (this.searchSuggestLogin) {
                    Text('登录更多平台').fontSize(12).fontWeight(600)
                      .fontColor($r('app.color.nishi_ios_accent_ink'))
                      .padding({ left: 6, right: 6, top: 8, bottom: 8 })
                      .onClick(() => { this.onAccounts() })
                  }
                }.width('100%')
              } else if (this.searchSuggestLogin && this.searchCode === '') {
                Text('登录更多平台').fontSize(13).fontWeight(600)
                  .fontColor($r('app.color.nishi_ios_accent_ink'))
                  .padding({ top: 2, bottom: 2 }).onClick(() => { this.onAccounts() })
              }
            }
          }.width('100%').padding(14).borderRadius(16).alignItems(HorizontalAlign.Start)
            .backgroundColor($r('app.color.nishi_ios_card'))

          if (this.needSuffixFor !== '') {
            Column({ space: 8 }) {
              Row() {
                Text('验证顺丰收件手机后 4 位查询 ' + this.needSuffixFor).fontSize(13)
                  .fontColor($r('app.color.nishi_ios_ink')).layoutWeight(1)
                Button({ type: ButtonType.Normal }) {
                  Text('×').fontSize(18).fontColor($r('app.color.nishi_ios_secondary'))
                }.width(30).height(30).padding(0).backgroundColor(Color.Transparent)
                  .accessibilityText('收回').onClick(() => {
                    this.needSuffixFor = ''
                    this.suffixInput = ''
                  })
              }.width('100%')
              Row({ space: 8 }) {
                TextInput({ text: this.suffixInput, placeholder: '手机后 4 位' })
                  .type(InputType.Number).maxLength(4).layoutWeight(1)
                  .constraintSize({ minHeight: 44 }).padding({ left: 12, right: 12 }).borderRadius(10)
                  .backgroundColor($r('app.color.nishi_ios_surface'))
                  .onChange((v: string) => { this.suffixInput = v.replace(/\D/g, '').slice(0, 4) })
                Button('验证查询', { type: ButtonType.Normal }).constraintSize({ minHeight: 44 })
                  .borderRadius(10).fontSize(14).fontWeight(600).fontColor(Color.White)
                  .backgroundColor($r('app.color.nishi_ios_login_button'))
                  .enabled(this.suffixInput.length === 4 && !this.searching)
                  .onClick(() => { this.submitSuffix() })
              }.width('100%')
            }.width('100%').padding(14).borderRadius(16).backgroundColor($r('app.color.nishi_ios_accent_soft'))
          }

          if (this.partialError !== '') {
            Row({ space: 8 }) {
              Text(this.partialError).fontSize(12).fontColor($r('app.color.nishi_ios_red')).layoutWeight(1)
              if (this.partialError.indexOf('重新登录') >= 0) {
                Text('去登录').fontSize(13).fontWeight(600).fontColor($r('app.color.nishi_ios_accent_ink'))
                  .onClick(() => { this.onAccounts() })
              }
            }.width('100%').padding({ left: 12, right: 12, top: 8, bottom: 8 }).borderRadius(12)
              .backgroundColor($r('app.color.nishi_ios_red_soft'))
          }

          // Reactive 3-segment tabs (reads this.tab and this.tabCount directly inside ForEach)
          Row({ space: 3 }) {
            ForEach(PARCEL_TABS, (label: string) => {
              Row({ space: 4 }) {
                Text(label).fontSize(13)
                  .fontWeight(this.tab === label ? FontWeight.Bold : FontWeight.Normal)
                  .fontColor(this.tab === label ? $r('app.color.nishi_ios_ink') : $r('app.color.nishi_ios_secondary'))
                if (this.tabCount(label) > 0) {
                  Text(this.tabCount(label).toString()).fontSize(11).fontWeight(600)
                    .fontColor(this.tab === label ? $r('app.color.nishi_ios_accent_ink') : $r('app.color.nishi_ios_secondary'))
                }
              }.layoutWeight(1).justifyContent(FlexAlign.Center).constraintSize({ minHeight: 38 })
                .borderRadius(9)
                .backgroundColor(this.tab === label ? $r('app.color.nishi_ios_card') : Color.Transparent)
                .focusable(true).onClick(() => { this.tab = label })
            }, (label: string) => label + ':' + (this.tab === label ? '1' : '0') + ':' + this.tabCount(label).toString())
          }.width('100%').padding(3).borderRadius(12).backgroundColor($r('app.color.nishi_ios_surface'))

          if (this.problem !== '') {
            Text(this.problem).fontSize(14).fontColor($r('app.color.nishi_ios_red'))
          }

          // Local pasted pickup codes
          if (this.localRowsForTab(this.tab).length > 0) {
            Row({ space: 6 }) {
              Image($r('app.media.nishi_sched_location')).width(18).height(18)
                .colorFilter($r('app.color.nishi_ios_accent_ink'))
              Text(this.demo ? '演示包裹' : '本机取件码').fontSize(16).fontWeight(600)
                .fontColor($r('app.color.nishi_ios_ink'))
              Text(this.demo ? '仅供演示' : '最多保留 7 天').fontSize(12)
                .fontColor($r('app.color.nishi_ios_secondary'))
            }.width('100%').margin({ top: 6 })
            ForEach(this.localRowsForTab(this.tab), (item: PickupParcel) => {
              this.parcelRow(item)
            }, (item: PickupParcel) => item.receivedAt.toString() + '-' + item.status)
          }

          // Synced platform station groups
          ForEach(this.remoteGroupsForTab(this.tab), (group: PickupStationGroup) => {
            Column({ space: 8 }) {
              Row({ space: 6 }) {
                Image($r('app.media.nishi_sched_location')).width(18).height(18)
                  .colorFilter($r('app.color.nishi_ios_accent_ink'))
                Text(group.stationName).fontSize(16).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
              }.width('100%').margin({ top: 8 })
              ForEach(group.items, (item: PickupExpressItem) => {
                this.remoteRow(item)
              }, (item: PickupExpressItem) => pickupItemKey(item) + ':' + item.status + ':' + item.pickupCode)
            }.width('100%')
          }, (group: PickupStationGroup) => this.tab + ':' + group.stationName + ':' + group.items.length.toString())

          if (this.localRowsForTab(this.tab).length === 0 && this.remoteGroupsForTab(this.tab).length === 0) {
            if (this.syncLoading) {
              Column() {
                LoadingProgress().width(32).height(32).color($r('app.color.nishi_ios_accent'))
              }.width('100%').padding(32).alignItems(HorizontalAlign.Center)
            } else if (!this.busy && this.problem === '') {
              Column({ space: 8 }) {
                Image($r('app.media.nishi_ios_parcel')).width(44).height(44)
                  .colorFilter($r('app.color.nishi_ios_accent_ink')).margin({ bottom: 6 }).accessibilityLevel('no')
                Text('暂无' + this.tab + '包裹').fontSize(17).fontWeight(600).fontColor($r('app.color.nishi_ios_ink'))
                if (!this.demo && this.signed.length === 0) {
                  Text(this.tab === '待取件' ? '登录快递账号同步包裹，或粘贴取件短信直接添加。' : '登录快递账号后可查看包裹进度。')
                    .textAlign(TextAlign.Center).fontSize(14).fontColor($r('app.color.nishi_ios_secondary'))
                  Button('登录快递账号', { type: ButtonType.Normal })
                    .constraintSize({ minHeight: 44 }).borderRadius(14).padding({ left: 20, right: 20 })
                    .fontSize(15).fontWeight(600).fontColor(Color.White)
                    .backgroundColor($r('app.color.nishi_ios_login_button'))
                    .margin({ top: 8 }).onClick(() => { this.onAccounts() })
                }
              }.width('100%').padding({ top: 26, bottom: 24, left: 8, right: 8 })
            }
          }
        }.width('100%').constraintSize({ maxWidth: 650 }).padding({ bottom: 28 })
      }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
    }.width('100%').layoutWeight(1).onAreaChange((_before: Area, after: Area) => {
      if (Number(after.width) > 0) this.widthVp = Number(after.width)
    }).bindSheet(this.detailOpen, this.detailSheet(), {
      showClose: true,
      dragBar: true,
      detents: [SheetSize.MEDIUM, SheetSize.LARGE],
      backgroundColor: $r('app.color.nishi_ios_card'),
      onDisappear: () => { this.detailOpen = false }
    })
  }
}
