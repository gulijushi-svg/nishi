import { image } from '@kit.ImageKit'
import { AvatarCrop, avatarCrop, moveAvatar } from './AvatarCrop'
import { encodeAvatar, pickAvatar } from './AvatarPhoto'

@Component
export struct ProfileAvatar {
  @Prop source: string = ''
  @Prop diameter: number = 58
  onEdit: () => void = () => {}

  build() {
    Button({ type: ButtonType.Normal }) {
      Stack({ alignContent: Alignment.BottomEnd }) {
        Image(this.source || $r('app.media.nishi_profile_avatar'))
          .alt($r('app.media.nishi_profile_avatar')).width(this.diameter).height(this.diameter)
          .objectFit(ImageFit.Cover).borderRadius(this.diameter / 2).clip(true).draggable(false)
        Stack() {
          Image($r('app.media.nishi_ios_pencil')).width(12).height(12)
            .colorFilter($r('app.color.nishi_ios_accent_ink')).draggable(false)
        }.width(21).height(21).borderRadius(11).backgroundColor($r('app.color.nishi_ios_card'))
          .border({ width: 1, color: $r('app.color.nishi_ios_line'), radius: 11 })
      }.width(this.diameter).height(this.diameter)
    }.width(this.diameter).height(this.diameter).padding(0).backgroundColor(Color.Transparent)
      .accessibilityGroup(true).accessibilityText('更换头像').onClick(() => this.onEdit())
  }
}

@Component
export struct ProfileAvatarEditor {
  @Prop source: string = ''
  @Prop demo: boolean = false
  onCancel: () => void = () => {}
  onCommit: (data: ArrayBuffer | undefined) => Promise<void> = async () => {}
  onBusy: (busy: boolean) => void = () => {}
  @State private pixels: image.PixelMap | undefined = undefined
  @State private crop: AvatarCrop = new AvatarCrop(0, 0, 1)
  @State private zoom: number = 1
  @State private frame: number = 240
  @State private busy: boolean = false
  @State private error: string = ''
  private alive: boolean = false
  private pixelWidth: number = 1
  private pixelHeight: number = 1
  private startCrop: AvatarCrop = new AvatarCrop(0, 0, 1)
  private startZoom: number = 1

  aboutToAppear(): void {
    this.alive = true
  }

  aboutToDisappear(): void {
    this.alive = false
    this.release(this.pixels)
  }

  private async release(pixels: image.PixelMap | undefined): Promise<void> {
    if (pixels !== undefined) {
      try { await pixels.release() } catch { /* Already released. */ }
    }
  }

  private working(busy: boolean): void {
    this.busy = busy
    this.onBusy(busy)
    if (busy) this.error = ''
  }

  private async choose(): Promise<void> {
    if (this.busy) return
    this.working(true)
    let selected: image.PixelMap | undefined = undefined
    try {
      selected = await pickAvatar()
      if (selected === undefined || !this.alive) return
      const size = (await selected.getImageInfo()).size
      if (!this.alive) return
      const old = this.pixels
      this.pixelWidth = size.width
      this.pixelHeight = size.height
      this.resetCrop()
      this.pixels = selected
      selected = undefined
      this.release(old)
    } catch (error) {
      if (this.alive) this.error = error instanceof Error && error.message === 'IMAGE_SIZE' ?
        '图片过大，请选择一张较小的照片。' : '无法读取这张图片，请重新选择。'
    } finally {
      this.release(selected)
      if (this.alive) this.working(false)
    }
  }

  private resetCrop(): void {
    this.zoom = 1
    this.crop = avatarCrop(this.pixelWidth, this.pixelHeight)
  }

  private zoomTo(value: number): void {
    if (this.busy || !Number.isFinite(value)) return
    this.zoom = Math.min(4, Math.max(1, value))
    this.crop = avatarCrop(this.pixelWidth, this.pixelHeight, this.zoom,
      this.crop.x + this.crop.side / 2, this.crop.y + this.crop.side / 2)
  }

  private async commit(reset: boolean): Promise<void> {
    if (!this.alive || this.busy || (!reset && !this.pixels)) return
    this.working(true)
    try {
      const data = !reset && this.pixels !== undefined ? await encodeAvatar(this.pixels, this.crop) : undefined
      if (this.alive) await this.onCommit(data)
    } catch {
      if (this.alive) this.error = '未能保存，原头像已保留。请重试。'
    } finally {
      if (this.alive) this.working(false)
    }
  }

  private confirmReset(): void {
    this.getUIContext().showAlertDialog({
      title: '恢复默认头像？',
      message: '会移除当前自定义头像，相册中的原图会保留。',
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: { value: '恢复默认', action: () => { this.commit(true) } }
    })
  }

  @Builder
  private cropArea() {
    Stack() {
      Stack() {
        if (this.pixels !== undefined) {
          Image(this.pixels).width('100%').height('100%').objectFit(ImageFit.Fill).draggable(false)
            .scale({ x: this.pixelWidth / this.crop.side, y: this.pixelHeight / this.crop.side })
        }
      }.width('100%').height('100%')
        .translate({ x: (this.pixelWidth / 2 - this.crop.x) * this.frame / this.crop.side - this.frame / 2,
          y: (this.pixelHeight / 2 - this.crop.y) * this.frame / this.crop.side - this.frame / 2 })
    }.width('100%').constraintSize({ maxWidth: 244 }).aspectRatio(1)
      .borderRadius(200).clip(true).backgroundColor(Color.White).enabled(!this.busy)
      .accessibilityText('拖动照片调整头像位置')
      .onAreaChange((_old: Area, area: Area) => {
        if (Number(area.width) > 0) this.frame = Number(area.width)
      })
      .gesture(GestureGroup(GestureMode.Exclusive,
        PinchGesture().onActionStart(() => { this.startZoom = this.zoom })
          .onActionUpdate((e: GestureEvent) => { this.zoomTo(this.startZoom * e.scale) }),
        PanGesture({ direction: PanDirection.All, distance: 2 })
          .onActionStart(() => { this.startCrop = this.crop })
          .onActionUpdate((e: GestureEvent) => {
            this.crop = moveAvatar(this.startCrop, this.pixelWidth, this.pixelHeight, this.frame, e.offsetX, e.offsetY)
          })
      ))
    Text('拖动照片调整位置，双指缩放').fontSize(13).fontColor($r('app.color.nishi_ios_secondary'))
    Row({ space: 8 }) {
      Slider({ value: this.zoom, min: 1, max: 4, step: 0.01 }).layoutWeight(1)
        .selectedColor($r('app.color.nishi_ios_accent')).accessibilityText('缩放头像')
        .enabled(!this.busy).onChange((value: number) => { this.zoomTo(value) })
      Button('重置', { type: ButtonType.Normal }).height(44).fontSize(14).fontWeight(500)
        .backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_ios_accent_ink'))
        .enabled(!this.busy).onClick(() => { this.resetCrop() })
    }.width('100%')
  }

  build() {
    Column({ space: 14 }) {
      Row() {
        Button('取消', { type: ButtonType.Normal }).width(62).height(44).padding(0).fontSize(16)
          .backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_ios_accent_ink'))
          .enabled(!this.busy).onClick(() => this.onCancel())
        Text(this.pixels === undefined ? '个人头像' : '调整头像').layoutWeight(1)
          .fontSize(17).fontWeight(600).textAlign(TextAlign.Center).fontColor($r('app.color.nishi_ios_ink'))
        if (this.busy) {
          Row() {
            LoadingProgress().width(22).height(22).color($r('app.color.nishi_ios_accent'))
          }.width(62).justifyContent(FlexAlign.Center)
        } else if (this.pixels !== undefined) {
          Button('保存', { type: ButtonType.Normal }).width(62).height(44).padding(0).fontSize(16).fontWeight(600)
            .backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_ios_accent_ink'))
            .onClick(() => { this.commit(false) })
        } else {
          Blank().width(62)
        }
      }.width('100%')
      if (this.pixels === undefined) {
        Image(this.source || $r('app.media.nishi_profile_avatar')).alt($r('app.media.nishi_profile_avatar'))
          .width(144).height(144).objectFit(ImageFit.Cover).borderRadius(72).clip(true).draggable(false)
        Text(this.demo ? '更改仅在本次演示中生效' : '头像仅保存在本机')
          .fontSize(13).fontColor($r('app.color.nishi_ios_secondary')).margin({ bottom: 6 })
      } else {
        this.cropArea()
      }
      if (this.error !== '') {
        Text(this.error).fontSize(14).fontColor($r('app.color.nishi_ios_red')).textAlign(TextAlign.Center)
      }
      Button(this.pixels === undefined ? '从相册选择' : '重新选择照片', { type: ButtonType.Normal })
        .width('100%').constraintSize({ minHeight: 48 }).borderRadius(14).fontSize(16).fontWeight(600)
        .backgroundColor(this.pixels === undefined ? $r('app.color.nishi_ios_login_button') : $r('app.color.nishi_ios_accent_soft'))
        .fontColor(this.pixels === undefined ? Color.White : $r('app.color.nishi_ios_accent_ink'))
        .enabled(!this.busy).onClick(() => { this.choose() })
      if (this.source !== '' && this.pixels === undefined) {
        Button('恢复默认头像', { type: ButtonType.Normal }).width('100%').height(44).fontSize(16)
          .backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_ios_accent_ink'))
          .enabled(!this.busy).onClick(() => { this.confirmReset() })
      }
    }.width('100%').constraintSize({ maxWidth: 460 }).padding({ left: 22, right: 22, top: 10, bottom: 28 })
  }
}
