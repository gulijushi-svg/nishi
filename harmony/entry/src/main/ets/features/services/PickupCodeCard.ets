import { image } from '@kit.ImageKit'
import { generateBarcode, scanCore } from '@kit.ScanKit'
import { canRenderPickupCode, encodeCode128Modules, pickupCountdown, pickupSecondsLeft } from './PickupCode'

/** Keep valid pixels while the card is hidden. Never reuse them for a different identity. */
@Component
export struct PickupCodeCard {
  @Prop @Watch('resetFormat') title: string = ''
  @Prop @Watch('updateCode') content: string = ''
  @Prop @Watch('resetFormat') qr: boolean = false
  @Prop @Watch('resetFormat') preferBarcode: boolean = false
  @Prop @Watch('syncClock') expiresAt: number = 0
  @Prop @Watch('resetFormat') demo: boolean = false
  @Prop @Watch('syncClock') active: boolean = true
  @Prop refreshing: boolean = false
  @Prop panelHeight: number = 256
  onRefresh: () => void = () => {}
  onFullscreenChange: (open: boolean) => void = () => {}

  @State private useBarcode: boolean = false
  @State private fullscreen: boolean = false
  @State private seconds: number = 0
  @State private bars: image.PixelMap | undefined = undefined
  @State private failed: boolean = false
  @State private coverW: number = 360
  @State private coverH: number = 640
  private timer: number = -1
  private generation: number = 0
  private alive: boolean = false
  private encoding: boolean = false
  private barcodeChoice: boolean | undefined = undefined

  aboutToAppear(): void {
    this.alive = true
    this.resetFormat()
  }

  aboutToDisappear(): void {
    this.alive = false
    this.invalidate()
  }

  private resetFormat(): void {
    this.barcodeChoice = undefined
    this.updateCode()
  }

  private toggleFormat(): void {
    if (!this.active || !this.qr || !canRenderPickupCode(this.content, false)) return
    if (pickupSecondsLeft(this.expiresAt, Date.now()) === 0) {
      this.syncClock()
      return
    }
    this.useBarcode = !this.useBarcode
    this.barcodeChoice = this.useBarcode
    this.failed = false
    this.ensureBars()
  }

  private setFullscreen(open: boolean): void {
    if (this.fullscreen !== open) {
      this.fullscreen = open
      this.onFullscreenChange(open)
    }
  }

  private invalidate(): void {
    ++this.generation
    this.encoding = false
    this.setFullscreen(false)
    if (this.timer >= 0) clearTimeout(this.timer)
    this.timer = -1
    const previous: image.PixelMap | undefined = this.bars
    this.bars = undefined
    if (previous !== undefined) this.release(previous)
  }

  private async release(pixels: image.PixelMap): Promise<void> {
    try { await pixels.release() } catch { /* Already released by the system. */ }
  }

  private updateCode(): void {
    this.invalidate()
    this.useBarcode = !this.qr || ((this.barcodeChoice ?? this.preferBarcode) && canRenderPickupCode(this.content, false))
    this.failed = !canRenderPickupCode(this.content, !this.useBarcode)
    this.syncClock()
  }

  private syncClock(): void {
    if (this.timer >= 0) clearTimeout(this.timer)
    this.timer = -1
    if (!this.alive) return
    if (!this.active) {
      this.setFullscreen(false)
      if (pickupSecondsLeft(this.expiresAt, Date.now()) === 0) this.invalidate()
      return
    }
    this.tick()
    this.ensureBars()
  }

  private tick(): void {
    if (!this.alive || !this.active) return
    const now: number = Date.now()
    this.seconds = pickupSecondsLeft(this.expiresAt, now)
    if (this.seconds === 0) {
      this.invalidate()
    } else if (this.seconds > 0) {
      const next: number = this.expiresAt - now - (this.seconds - 1) * 1000
      this.timer = setTimeout(() => { this.tick() }, Math.max(1, next))
    }
  }

  private ensureBars(): void {
    if (!this.active || !this.alive || !this.useBarcode || this.failed || this.seconds === 0 ||
      this.encoding || this.bars !== undefined) return
    // A parent update may change several @Props synchronously. Encode only the final payload.
    const generation: number = this.generation
    this.encoding = true
    Promise.resolve().then(() => {
      if (generation !== this.generation) return
      if (!this.active || !this.useBarcode) {
        this.encoding = false
        return
      }
      this.encode(generation)
    })
  }

  private async renderCode128Fallback(content: string): Promise<image.PixelMap | undefined> {
    const modules: number[] = encodeCode128Modules(content, 10)
    if (modules.length === 0) return undefined
    const scale: number = 2
    const w: number = modules.length * scale
    const h: number = 4
    const buf: ArrayBuffer = new ArrayBuffer(w * h * 4)
    const rgba: Uint8Array = new Uint8Array(buf)
    for (let y: number = 0; y < h; y++) {
      const rowOffset: number = y * w * 4
      for (let m: number = 0; m < modules.length; m++) {
        const shade: number = modules[m] === 1 ? 0 : 255
        for (let s: number = 0; s < scale; s++) {
          const idx: number = rowOffset + (m * scale + s) * 4
          rgba[idx] = shade
          rgba[idx + 1] = shade
          rgba[idx + 2] = shade
          rgba[idx + 3] = 255
        }
      }
    }
    return await image.createPixelMap(buf, {
      size: { width: w, height: h },
      pixelFormat: image.PixelMapFormat.RGBA_8888,
      editable: false
    })
  }

  private async encode(generation: number): Promise<void> {
    const content: string = this.content
    let result: image.PixelMap | undefined = undefined
    try {
      result = await generateBarcode.createBarcode(content, {
        scanType: scanCore.ScanType.CODE128_CODE, width: 1200, height: 360, margin: 10
      })
    } catch {
      if (generation !== this.generation) return
      try {
        result = await this.renderCode128Fallback(content)
      } catch {
        result = undefined
      }
    }
    if (generation !== this.generation) {
      if (result !== undefined) this.release(result)
      return
    }
    this.encoding = false
    if (pickupSecondsLeft(this.expiresAt, Date.now()) === 0) {
      if (result !== undefined) this.release(result)
      this.syncClock()
      return
    }
    if (result === undefined) {
      if (this.useBarcode) this.failed = true
      return
    }
    this.bars = result
  }

  private expand(): void {
    if (!this.alive || !this.active || this.failed || (this.useBarcode && this.bars === undefined)) return
    if (pickupSecondsLeft(this.expiresAt, Date.now()) === 0) {
      this.syncClock()
      return
    }
    this.setFullscreen(true)
  }

  private panelSize(): number {
    return Math.min(286, Math.max(236, this.panelHeight))
  }

  private barHeight(): number {
    return Math.min(104, Math.max(92, this.panelHeight - 156))
  }

  private coverLength(): number {
    const available: number = this.coverH > this.coverW ? this.coverH - (this.demo ? 186 : 150) : this.coverW - 48
    return Math.max(96, Math.min(760, available))
  }

  private coverBarHeight(): number {
    const available: number = this.coverH > this.coverW ? this.coverW - 48 : this.coverH - (this.demo ? 186 : 150)
    return Math.max(36, Math.min(180, available * 0.58, available - 46))
  }

  private qrSize(large: boolean): number {
    if (!large) return this.panelSize() - 132
    return Math.max(48, Math.min(460, this.coverW - 64, this.coverH - (this.demo ? 232 : 196)))
  }

  @Builder
  private codeImage(large: boolean) {
    if (this.seconds === 0 || this.failed) {
      Text(this.seconds === 0 ? '身份码已过期，请刷新' : '无法显示身份码，请刷新')
        .fontSize(15).fontColor('#46464F').textAlign(TextAlign.Center)
    } else if (this.useBarcode && this.bars === undefined) {
      LoadingProgress().width(28).height(28).color('#005FB8')
    } else {
      Column({ space: large ? 12 : 0 }) {
        Stack() {
          if (this.useBarcode && this.bars !== undefined) {
            Image(this.bars)
              .width(large ? this.coverLength() : '100%')
              .height(large ? this.coverBarHeight() : this.barHeight())
              .objectFit(ImageFit.Fill).interpolation(ImageInterpolation.None).syncLoad(true)
              .draggable(false).copyOption(CopyOptions.None)
              .accessibilityText(this.title + '条形码')
          } else {
            QRCode(this.content).width(this.qrSize(large)).constraintSize({ maxWidth: '100%' }).aspectRatio(1)
              .color(Color.Black).backgroundColor(Color.White).accessibilityText(this.title + '二维码')
          }
        }.width('100%').layoutWeight(large ? 0 : 1).alignContent(Alignment.Center)
        Text(this.content).fontFamily('monospace').fontFeature('"tnum"')
          .fontSize(large ? 22 : 17).minFontSize(large ? 13 : 11).maxFontSize(large ? 22 : 17)
          .letterSpacing(large && this.useBarcode ? 1.25 : 0.4)
          .fontWeight(600).fontColor('#1A1B23').wordBreak(WordBreak.BREAK_ALL)
          .width('100%').height(large ? 32 : 24).maxLines(this.content.length > 32 ? 2 : 1)
          .textAlign(TextAlign.Center).textOverflow({ overflow: TextOverflow.Ellipsis }).copyOption(CopyOptions.None)
      }.width(large && this.useBarcode ? this.coverLength() : '100%')
        .height(large ? undefined : '100%').alignItems(HorizontalAlign.Center)
        .rotate({ angle: large && this.useBarcode && this.coverH > this.coverW ? 90 : 0 })
    }
  }

  @Builder
  private demoNotice() {
    Text('离线演示样例，不能用于取件。').fontSize(12).fontWeight(FontWeight.Medium)
      .fontColor('#914500').backgroundColor('#FFF1DC').borderRadius(6).height(18)
      .padding({ left: 8, right: 8 }).minFontSize(10).maxFontSize(12).maxLines(1)
      .textAlign(TextAlign.Center)
  }

  @Builder
  private cover() {
    Column({ space: 12 }) {
      Text(this.title).height(26).fontSize(18).fontWeight(600).fontColor(Color.Black)
      Stack() {
        if (this.active) {
          this.codeImage(true)
        }
      }.width('100%').layoutWeight(1).alignContent(Alignment.Center)
      if (this.demo) {
        this.demoNotice()
      }
      Text('点按任意处退出').height(20).fontSize(13).fontColor('#646B78')
    }.width('100%').height('100%').padding({ left: 24, right: 24, top: 40, bottom: 28 })
      .backgroundColor(Color.White).onClick(() => { this.setFullscreen(false) })
      .onAreaChange((_old: Area, area: Area) => {
        const w: number = Number(area.width)
        const h: number = Number(area.height)
        if (w > 0) this.coverW = w
        if (h > 0) this.coverH = h
      })
  }

  build() {
    Column({ space: 12 }) {
      Column() {
        Row({ space: 8 }) {
          Text(this.title).layoutWeight(1).fontSize(17).fontWeight(600).fontColor('#1A1B23')
            .minFontSize(13).maxFontSize(17).maxLines(1)
          if (this.seconds > 0 && !this.failed) {
            Text(pickupCountdown(this.seconds)).fontFeature('"tnum"')
              .fontSize(12).fontWeight(600).fontColor('#005FB8')
              .height(26).padding({ left: 10, right: 10 }).borderRadius(13).backgroundColor('#EAF3FF')
          }
        }.width('100%').height(26)
        Stack() {
          if (this.active) {
            this.codeImage(false)
          }
        }.width('100%').layoutWeight(1).alignContent(Alignment.Center)
        Row() {
          if (this.demo) {
            this.demoNotice()
          } else if (this.seconds !== 0 && !this.failed && (!this.useBarcode || this.bars !== undefined)) {
            Text(this.useBarcode ? '点按条码放大' : '点按二维码放大').fontSize(12).fontColor('#646B78')
          }
        }.width('100%').height(18).margin({ top: 8 }).justifyContent(FlexAlign.Center)
      }.width('100%').height(this.panelSize()).padding({ left: 16, right: 16, top: 18, bottom: 18 })
        .backgroundColor(Color.White).borderRadius(20)
        .onClick(() => { this.expand() })
        .bindContentCover(this.fullscreen, this.cover(), {
          modalTransition: ModalTransition.ALPHA, backgroundColor: Color.White,
          onDisappear: () => { this.setFullscreen(false) }
        })
      Row({ space: 10 }) {
        if (this.qr && canRenderPickupCode(this.content, false)) {
          Button(this.useBarcode ? '显示二维码' : '显示条形码', { type: ButtonType.Normal })
            .layoutWeight(1).constraintSize({ minHeight: 46 }).borderRadius(14)
            .fontSize(15).fontWeight(600).fontColor($r('app.color.nishi_ios_accent_ink'))
            .backgroundColor($r('app.color.nishi_ios_accent_soft'))
            .enabled(this.active && this.seconds !== 0)
            .onClick(() => { this.toggleFormat() })
        }
        Button(this.refreshing ? '刷新中…' : (this.title.endsWith('出库码') ? '刷新出库码' : '刷新身份码'),
          { type: ButtonType.Normal })
          .layoutWeight(1).constraintSize({ minHeight: 46 }).borderRadius(14)
          .fontSize(15).fontWeight(600).fontColor(Color.White)
          .backgroundColor($r('app.color.nishi_ios_login_button')).enabled(this.active && !this.refreshing)
          .onClick(() => { this.onRefresh() })
      }.width('100%')
      Text('仅供本人取件，请勿转发').fontSize(12).fontColor($r('app.color.nishi_ios_secondary'))
    }.width('100%')
  }
}
