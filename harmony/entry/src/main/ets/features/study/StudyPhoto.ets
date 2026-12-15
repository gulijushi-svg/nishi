import { common } from '@kit.AbilityKit'
import { util } from '@kit.ArkTS'
import { fileIo, fileUri } from '@kit.CoreFileKit'
import { image } from '@kit.ImageKit'
import { photoAccessHelper } from '@kit.MediaLibraryKit'
import { validPhotoName } from './StudyModel'

// System photo picker grants scoped access to just the chosen image.
// Do not persist the source URI or request broad album/media permissions.
export async function pickStudyPhoto(): Promise<string> {
  const options: photoAccessHelper.PhotoSelectOptions = new photoAccessHelper.PhotoSelectOptions()
  options.MIMEType = photoAccessHelper.PhotoViewMIMETypes.IMAGE_TYPE
  options.maxSelectNumber = 1
  const result: photoAccessHelper.PhotoSelectResult = await new photoAccessHelper.PhotoViewPicker().select(options)
  if (result.photoUris.length === 0) return ''
  const uri: string = result.photoUris[0]
  if (!uri.startsWith('file://media/')) throw new Error('INVALID_PHOTO')
  return uri
}

export function localPhotoURI(context: common.Context, file: string): string {
  if (!validPhotoName(file)) return ''
  return fileUri.getUriFromPath(context.filesDir + '/' + file)
}

async function encodePhoto(uri: string): Promise<ArrayBuffer> {
  if (!uri.startsWith('file://media/')) throw new Error('INVALID_PHOTO')
  const input: fileIo.File = await fileIo.open(uri, fileIo.OpenMode.READ_ONLY)
  try {
    const size: number = (await fileIo.stat(input.fd)).size
    if (size <= 0 || size > 32 * 1024 * 1024) throw new Error('PHOTO_TOO_LARGE')
    const source: image.ImageSource = image.createImageSource(input.fd)
    try {
      const size: image.Size = (await source.getImageInfo()).size
      if (size.width <= 0 || size.height <= 0 || size.width * size.height > 64000000) throw new Error('PHOTO_TOO_LARGE')
      const ratio: number = Math.min(1, 1280 / Math.max(size.width, size.height))
      const desired: image.Size = { width: Math.max(1, Math.round(size.width * ratio)),
        height: Math.max(1, Math.round(size.height * ratio)) }
      const pixels: image.PixelMap = await source.createPixelMap({ desiredSize: desired })
      try {
        const packer: image.ImagePacker = image.createImagePacker()
        try {
          // PixelMap → JPEG, not the original EXIF/GPS-bearing file.
          return await packer.packing(pixels, { format: 'image/jpeg', quality: 82 })
        } finally {
          await packer.release()
        }
      } finally {
        await pixels.release()
      }
    } finally {
      await source.release()
    }
  } finally {
    await fileIo.close(input)
  }
}

export async function removeStudyPhoto(ctx: common.Context, file: string): Promise<boolean> {
  if (!validPhotoName(file)) return false
  try {
    await fileIo.unlink(ctx.filesDir + '/' + file)
    return true
  } catch {
    return false
  }
}

export async function writeStudyPhoto(ctx: common.Context, uri: string): Promise<string> {
  const bytes: ArrayBuffer = await encodePhoto(uri)
  if (bytes.byteLength === 0 || bytes.byteLength > 12 * 1024 * 1024) throw new Error('INVALID_PHOTO')
  const name: string = 'nishi-note-' + util.generateRandomUUID(true) + '.jpg'
  if (!validPhotoName(name)) throw new Error('INVALID_PHOTO')
  const dest: fileIo.File = await fileIo.open(ctx.filesDir + '/' + name,
    fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.NOFOLLOW)
  try {
    try {
      if ((await fileIo.write(dest.fd, bytes)) !== bytes.byteLength) throw new Error('SHORT_WRITE')
      await fileIo.fsync(dest.fd)
    } finally {
      await fileIo.close(dest)
    }
  } catch {
    await removeStudyPhoto(ctx, name)
    throw new Error('PHOTO_SAVE_FAILED')
  }
  return name
}
