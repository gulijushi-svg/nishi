import { common } from '@kit.AbilityKit'
import {
  avatarClampOffset, avatarClampZoom, avatarCoverScale
} from './AvatarCrop'
import { pickProfilePhoto, readProfilePhotoSize, saveProfileAvatar } from './AvatarStore'

const VIEWPORT: number = 280

/** Pick a photo, then drag and zoom it inside a circular preview before saving. */
@Component
export struct AvatarEditor {
  @Prop ownerKey: string = 'guest'
  onBusy: (busy: boolean) => void = () => {}
  onCancel: () => void = () => {}
  onSaved: (fileName: string) => void = () => {}
  onRestore: () => void = () => {}
  @State private uri: string = ''
  @State private choosing: boolean = false
  @State private imageWidth: number = 0
  @State private imageHeight: number = 0
  @State private zoom: number = 1
  @State private offsetX: number = 0
  @State private offsetY: number = 0
  @State private problem: string = ''
  @State private saving: boolean = false
  private panX: number = 0
  private panY: number = 0
  private pinchZoom: number = 1

  private async choose(): Promise<void> {
    this.choosing = true
    this.onBusy(true)
    this.problem = ''
    try {
      const picked: string = await pickProfilePhoto()
      if (picked === '') {
        this.choosing = false
        return
      }
      const size: number[] = await readProfilePhotoSize(picked)
      this.uri = picked
      this.imageWidth = size[0]
      this.imageHeight = size[1]
      this.zoom = 1
      this.offsetX = 0
      this.offsetY = 0
    } catch {
      this.problem = '无法读取这张图片，请换一张再试'
    } finally {
      this.choosing = false
      this.onBusy(false)
    }
  }

  private displayScale(): number {
    return avatarCoverScale(this.imageWidth, this.imageHeight, VIEWPORT) * this.zoom
  }

  private applyOffset(nextX: number, nextY: number): void {
    const clamped: number[] = avatarClampOffset(this.imageWidth, this.imageHeight, VIEWPORT, this.zoom, nextX, nextY)
    this.offsetX = clamped[0]
    this.offsetY = clamped[1]
  }

  private async save(): Promise<void> {
    if (this.saving || this.uri === '') return
    const context: common.Context | undefined = this.getUIContext().getHostContext()
    if (context === undefined) {
      this.problem = '暂时无法保存头像'
      return
    }
    this.saving = true
    this.onBusy(true)
    this.problem = ''
    try {
      const fileName: string = await saveProfileAvatar(context, this.ownerKey, this.uri,
        VIEWPORT, this.zoom, this.offsetX, this.offsetY)
      this.onSaved(fileName)
    } catch {
      this.problem = '头像没有保存，原来的头像还在'
    } finally {
      this.saving = false
      this.onBusy(false)
    }
  }

  build() {
    Column({ space: 16 }) {
      Text('调整头像').fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.nishi_ios_ink'))
        .width('100%').textAlign(TextAlign.Center)
      if (this.uri === '') {
        Text(this.choosing ? '正在打开相册' : (this.problem === '' ? '从相册选择一张图片，或恢复默认头像。' : this.problem))
          .fontSize(15).fontColor($r('app.color.nishi_ios_secondary')).textAlign(TextAlign.Center).width('100%')
        Button('从相册选择', { type: ButtonType.Normal }).width('100%').height(44).fontSize(16)
          .backgroundColor($r('app.color.nishi_ios_accent')).fontColor(Color.White)
          .enabled(!this.choosing && !this.saving).onClick(() => { this.choose() })
        Button('恢复默认头像', { type: ButtonType.Normal }).width('100%').height(44).fontSize(16)
          .backgroundColor($r('app.color.nishi_ios_surface')).fontColor($r('app.color.nishi_ios_ink'))
          .enabled(!this.choosing && !this.saving).onClick(() => { this.onRestore() })
        Button('取消', { type: ButtonType.Normal }).width('100%').height(44).fontSize(16)
          .backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_ios_accent'))
          .enabled(!this.choosing && !this.saving).onClick(() => { this.onCancel() })
      } else {
        Stack() {
          Image(this.uri)
            .width(this.imageWidth * this.displayScale())
            .height(this.imageHeight * this.displayScale())
            .objectFit(ImageFit.Fill)
            .translate({ x: this.offsetX, y: this.offsetY })
          Column()
            .width(VIEWPORT).height(VIEWPORT).borderRadius(VIEWPORT / 2)
            .border({ width: 2, color: Color.White })
            .hitTestBehavior(HitTestMode.None)
        }
        .width(VIEWPORT).height(VIEWPORT).clip(true)
        .backgroundColor($r('app.color.nishi_ios_surface'))
        .gesture(GestureGroup(GestureMode.Parallel,
          PanGesture({ fingers: 1 })
            .onActionStart(() => { this.panX = this.offsetX; this.panY = this.offsetY })
            .onActionUpdate((event: GestureEvent) => {
              this.applyOffset(this.panX + event.offsetX, this.panY + event.offsetY)
            }),
          PinchGesture({ fingers: 2 })
            .onActionStart(() => { this.pinchZoom = this.zoom })
            .onActionUpdate((event: GestureEvent) => {
              this.zoom = avatarClampZoom(this.pinchZoom * event.scale)
              this.applyOffset(this.offsetX, this.offsetY)
            })
        ))
        Text('拖动或双指缩放，圆框里的部分会作为头像。').fontSize(13)
          .fontColor($r('app.color.nishi_ios_secondary')).width('100%').textAlign(TextAlign.Center)
        if (this.problem !== '') Text(this.problem).fontSize(13).fontColor($r('app.color.nishi_ios_red'))
          .width('100%').textAlign(TextAlign.Center)
        Row({ space: 12 }) {
          Button({ type: ButtonType.Normal }) {
            Text('取消').width('100%').fontSize(16).textAlign(TextAlign.Center)
              .fontColor($r('app.color.nishi_ios_ink'))
          }.layoutWeight(1).height(44)
            .backgroundColor($r('app.color.nishi_ios_surface'))
            .enabled(!this.saving).onClick(() => { if (!this.saving) this.onCancel() })
          Button({ type: ButtonType.Normal }) {
            Text('保存').width('100%').fontSize(16).textAlign(TextAlign.Center).fontColor(Color.White)
          }.layoutWeight(1).height(44)
            .backgroundColor($r('app.color.nishi_ios_accent'))
            .enabled(!this.saving && this.uri !== '').onClick(() => { this.save() })
        }.width('100%')
        Button('恢复默认头像', { type: ButtonType.Normal }).width('100%').height(44).fontSize(16)
          .backgroundColor(Color.Transparent).fontColor($r('app.color.nishi_ios_accent'))
          .enabled(!this.saving).onClick(() => { this.onRestore() })
      }
    }
    .width('100%').padding({ left: 20, right: 20, top: 12, bottom: 24 })
  }
}
