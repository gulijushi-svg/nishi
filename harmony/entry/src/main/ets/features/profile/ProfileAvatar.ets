/** Circular profile photo. The default illustration is used until the user saves a photo. */
@Component
export struct ProfileAvatar {
  @Prop source: string = ''
  @Prop avatarSize: number = 58
  onTap: () => void = () => {}

  build() {
    Button({ type: ButtonType.Normal }) {
      if (this.source !== '') {
        Image(this.source).width(this.avatarSize).height(this.avatarSize).objectFit(ImageFit.Cover)
      } else {
        Image($r('app.media.nishi_default_avatar')).width(this.avatarSize).height(this.avatarSize)
          .objectFit(ImageFit.Cover)
      }
    }
    .width(this.avatarSize).height(this.avatarSize).padding(0)
    .constraintSize({ minWidth: this.avatarSize, minHeight: this.avatarSize })
    .borderRadius(this.avatarSize / 2).clip(true)
    .backgroundColor(Color.Transparent)
    .accessibilityText('头像，点击更换')
    .onClick(() => { this.onTap() })
  }
}
