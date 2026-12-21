/** Square crop math for the profile photo editor. Coordinates are image pixels. */

export class AvatarCropRect {
  x: number = 0
  y: number = 0
  size: number = 0
}

export function avatarCoverScale(imageWidth: number, imageHeight: number, viewport: number): number {
  if (imageWidth <= 0 || imageHeight <= 0 || viewport <= 0) return 1
  return Math.max(viewport / imageWidth, viewport / imageHeight)
}

export function avatarClampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1
  return Math.min(4, Math.max(1, zoom))
}

export function avatarClampOffset(imageWidth: number, imageHeight: number, viewport: number,
  zoom: number, offsetX: number, offsetY: number): number[] {
  const scale: number = avatarCoverScale(imageWidth, imageHeight, viewport) * avatarClampZoom(zoom)
  const displayWidth: number = imageWidth * scale
  const displayHeight: number = imageHeight * scale
  const maxX: number = Math.max(0, (displayWidth - viewport) / 2)
  const maxY: number = Math.max(0, (displayHeight - viewport) / 2)
  const x: number = Math.min(maxX, Math.max(-maxX, Number.isFinite(offsetX) ? offsetX : 0))
  const y: number = Math.min(maxY, Math.max(-maxY, Number.isFinite(offsetY) ? offsetY : 0))
  return [x, y]
}

export function avatarCropRect(imageWidth: number, imageHeight: number, viewport: number,
  zoom: number, offsetX: number, offsetY: number): AvatarCropRect {
  const rect: AvatarCropRect = new AvatarCropRect()
  if (imageWidth <= 0 || imageHeight <= 0 || viewport <= 0) return rect
  const safeZoom: number = avatarClampZoom(zoom)
  const clamped: number[] = avatarClampOffset(imageWidth, imageHeight, viewport, safeZoom, offsetX, offsetY)
  const scale: number = avatarCoverScale(imageWidth, imageHeight, viewport) * safeZoom
  const left: number = (viewport - imageWidth * scale) / 2 + clamped[0]
  const top: number = (viewport - imageHeight * scale) / 2 + clamped[1]
  let size: number = Math.round(viewport / scale)
  size = Math.max(1, Math.min(size, imageWidth, imageHeight))
  let x: number = Math.round((0 - left) / scale)
  let y: number = Math.round((0 - top) / scale)
  x = Math.min(Math.max(0, x), imageWidth - size)
  y = Math.min(Math.max(0, y), imageHeight - size)
  rect.x = x
  rect.y = y
  rect.size = size
  return rect
}

export function avatarOwnerKey(demo: boolean, teachingOwner: string, learningOwner: string): string {
  if (demo) return 'demo'
  const teaching: string = teachingOwner.trim()
  if (teaching !== '') return 'teaching:' + teaching
  const learning: string = learningOwner.trim()
  if (learning !== '') return 'learning:' + learning
  return 'guest'
}

export function avatarFileName(ownerKey: string): string {
  let safe: string = ''
  for (let i = 0; i < ownerKey.length && safe.length < 48; i++) {
    const code: number = ownerKey.charCodeAt(i)
    const ok: boolean = (code >= 48 && code <= 57) || (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) || code === 45 || code === 95
    safe += ok ? ownerKey.charAt(i) : '_'
  }
  if (safe === '') safe = 'guest'
  return 'nishi-avatar-' + safe + '.jpg'
}
