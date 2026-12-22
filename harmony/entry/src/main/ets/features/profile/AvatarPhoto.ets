import { common } from '@kit.AbilityKit'
import { LengthMetricsUnit } from '@kit.ArkUI'
import { util } from '@kit.ArkTS'
import { fileIo } from '@kit.CoreFileKit'
import { image } from '@kit.ImageKit'
import { photoAccessHelper } from '@kit.MediaLibraryKit'
import { AvatarCrop, avatarOrientation } from './AvatarCrop'

const MAX_SAVED_BYTES: number = 1024 * 1024
const MAX_PREVIEW_EDGE: number = 2048

async function orient(pixels: image.PixelMap, value: number): Promise<void> {
  if (value === 2 || value === 7) await pixels.flip(true, false)
  if (value === 4 || value === 5) await pixels.flip(false, true)
  if (value === 3) await pixels.rotate(180)
  if (value === 5 || value === 6 || value === 7) await pixels.rotate(90)
  if (value === 8) await pixels.rotate(270)
}

export async function pickAvatar(): Promise<image.PixelMap | undefined> {
  const options = new photoAccessHelper.PhotoSelectOptions()
  options.MIMEType = photoAccessHelper.PhotoViewMIMETypes.IMAGE_TYPE
  options.maxSelectNumber = 1
  const result = await new photoAccessHelper.PhotoViewPicker().select(options)
  if (!result.photoUris.length) return undefined
  const uri = result.photoUris[0]
  if (!uri.startsWith('file://media/')) throw new Error('INVALID_IMAGE')
  const input = await fileIo.open(uri, fileIo.OpenMode.READ_ONLY)
  try {
    const bytes: number = (await fileIo.stat(input.fd)).size
    if (bytes <= 0 || bytes > 48 * 1024 * 1024) throw new Error('IMAGE_SIZE')
    const source = image.createImageSource(input.fd)
    try {
      const size = (await source.getImageInfo()).size
      if (size.width <= 0 || size.height <= 0 || size.width * size.height > 100000000) throw new Error('IMAGE_SIZE')
      const ratio: number = Math.min(1, MAX_PREVIEW_EDGE / Math.max(size.width, size.height))
      let orientation: number = 1
      try {
        orientation = avatarOrientation(await source.getImageProperty(image.PropertyKey.ORIENTATION))
      } catch { /* EXIF is optional. */ }
      const pixels = await source.createPixelMap({ editable: true, desiredSize: {
        width: Math.max(1, Math.round(size.width * ratio)), height: Math.max(1, Math.round(size.height * ratio))
      } })
      try {
        await orient(pixels, orientation)
        return pixels
      } catch (error) {
        await pixels.release()
        throw error as Error
      }
    } finally {
      await source.release()
    }
  } finally {
    await fileIo.close(input)
  }
}

/** Only a square raster leaves the editor. The source URI, EXIF and original are never stored. */
export async function encodeAvatar(pixels: image.PixelMap, crop: AvatarCrop): Promise<ArrayBuffer> {
  const edge = 448
  const canvas = new OffscreenCanvas(edge, edge, LengthMetricsUnit.PX)
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, edge, edge)
  ctx.drawImage(pixels, crop.x, crop.y, crop.side, crop.side, 0, 0, edge, edge)
  const square = ctx.getPixelMap(0, 0, edge, edge)
  try {
    const packer = image.createImagePacker()
    try {
      return await packer.packing(square, { format: 'image/jpeg', quality: 91 })
    } finally {
      await packer.release()
    }
  } finally {
    await square.release()
  }
}

function avatarPath(ctx: common.Context, owner: string): string {
  if (!/^(local|school-[a-f0-9]{64}|study-[a-f0-9]{32})$/.test(owner)) throw new Error('INVALID_OWNER')
  return ctx.filesDir + '/nishi-avatar-' + owner + '.jpg'
}

// A content-based image source also avoids stale ArkUI file cache entries on replacement.
function avatarSource(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data)
  if (bytes.length < 4 || bytes.length > MAX_SAVED_BYTES || bytes[0] !== 255 || bytes[1] !== 216 ||
    bytes[bytes.length - 2] !== 255 || bytes[bytes.length - 1] !== 217) throw new Error('INVALID_IMAGE')
  return 'data:image/jpeg;base64,' + new util.Base64Helper().encodeToStringSync(bytes)
}

export async function readAvatar(ctx: common.Context, owner: string): Promise<string> {
  if (owner === 'demo' || owner === '') return ''
  const path: string = avatarPath(ctx, owner)
  if (!await fileIo.access(path)) return ''
  const file = await fileIo.open(path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW)
  try {
    const length = (await fileIo.stat(file.fd)).size
    if (length <= 0 || length > MAX_SAVED_BYTES) return ''
    const buffer = new ArrayBuffer(length)
    if (await fileIo.read(file.fd, buffer) !== length) return ''
    return avatarSource(buffer)
  } finally {
    await fileIo.close(file)
  }
}

export async function saveAvatar(ctx: common.Context, owner: string, data: ArrayBuffer | undefined): Promise<string> {
  const source: string = data === undefined ? '' : avatarSource(data)
  if (owner === 'demo') return source
  const path = avatarPath(ctx, owner)
  if (data === undefined) {
    if (await fileIo.access(path)) await fileIo.unlink(path)
    return ''
  }
  const stage = path + '.tmp'
  try {
    const file = await fileIo.open(stage, fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.CREATE |
      fileIo.OpenMode.TRUNC | fileIo.OpenMode.NOFOLLOW)
    try {
      if (await fileIo.write(file.fd, data) !== data.byteLength) throw new Error('SHORT_WRITE')
      await fileIo.fsync(file.fd)
    } finally {
      await fileIo.close(file)
    }
    await fileIo.rename(stage, path)
    return source
  } catch {
    try { await fileIo.unlink(stage) } catch { /* No temporary file was created. */ }
    throw new Error('AVATAR_WRITE_FAILED')
  }
}
