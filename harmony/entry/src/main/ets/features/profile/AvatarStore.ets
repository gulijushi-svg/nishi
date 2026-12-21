import { common } from '@kit.AbilityKit'
import { fileIo, fileUri } from '@kit.CoreFileKit'
import { image } from '@kit.ImageKit'
import { photoAccessHelper } from '@kit.MediaLibraryKit'
import { preferences } from '@kit.ArkData'
import { AvatarCropRect, avatarCropRect, avatarFileName, avatarOwnerKey } from './AvatarCrop'

const PREFS: string = 'nishi_profile_avatar'
const MAX_EDGE: number = 1600
const OUTPUT_EDGE: number = 512

export function profileAvatarOwner(demo: boolean, teachingOwner: string, learningOwner: string): string {
  return avatarOwnerKey(demo, teachingOwner, learningOwner)
}

export function profileAvatarUri(context: common.Context, fileName: string): string {
  if (fileName === '' || fileName.indexOf('/') >= 0 || fileName.indexOf('\\') >= 0) return ''
  const path: string = context.filesDir + '/' + fileName
  try {
    if (!fileIo.accessSync(path)) return ''
  } catch {
    return ''
  }
  return fileUri.getUriFromPath(path)
}

export async function loadProfileAvatar(context: common.Context, ownerKey: string): Promise<string> {
  if (ownerKey === 'demo') return ''
  const file: preferences.Preferences = await preferences.getPreferences(context, { name: PREFS })
  const stored: preferences.ValueType = await file.get(ownerKey, '')
  if (typeof stored !== 'string' || stored === '') return ''
  return profileAvatarUri(context, stored) === '' ? '' : stored
}

export async function clearProfileAvatar(context: common.Context, ownerKey: string): Promise<void> {
  if (ownerKey === 'demo') return
  const file: preferences.Preferences = await preferences.getPreferences(context, { name: PREFS })
  const stored: preferences.ValueType = await file.get(ownerKey, '')
  await file.delete(ownerKey)
  await file.flush()
  if (typeof stored === 'string' && stored !== '') {
    try { await fileIo.unlink(context.filesDir + '/' + stored) } catch { /* already gone */ }
  }
}

/** System picker grants access to the chosen image only. The source URI is not saved. */
export async function pickProfilePhoto(): Promise<string> {
  const options: photoAccessHelper.PhotoSelectOptions = new photoAccessHelper.PhotoSelectOptions()
  options.MIMEType = photoAccessHelper.PhotoViewMIMETypes.IMAGE_TYPE
  options.maxSelectNumber = 1
  const result: photoAccessHelper.PhotoSelectResult = await new photoAccessHelper.PhotoViewPicker().select(options)
  if (result.photoUris.length === 0) return ''
  const uri: string = result.photoUris[0]
  if (!uri.startsWith('file://media/')) throw new Error('INVALID_PHOTO')
  return uri
}

export async function readProfilePhotoSize(uri: string): Promise<number[]> {
  if (!uri.startsWith('file://media/') && !uri.startsWith('file://')) throw new Error('INVALID_PHOTO')
  const input: fileIo.File = await fileIo.open(uri, fileIo.OpenMode.READ_ONLY)
  try {
    const source: image.ImageSource = image.createImageSource(input.fd)
    try {
      const info: image.ImageInfo = await source.getImageInfo()
      if (info.size.width <= 0 || info.size.height <= 0) throw new Error('INVALID_PHOTO')
      return [info.size.width, info.size.height]
    } finally {
      source.release()
    }
  } finally {
    await fileIo.close(input)
  }
}

async function writeAtomically(context: common.Context, fileName: string, bytes: ArrayBuffer): Promise<void> {
  const destPath: string = context.filesDir + '/' + fileName
  const tempPath: string = destPath + '.tmp'
  const dest: fileIo.File = await fileIo.open(tempPath,
    fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.TRUNC | fileIo.OpenMode.NOFOLLOW)
  try {
    if ((await fileIo.write(dest.fd, bytes)) !== bytes.byteLength) throw new Error('SHORT_WRITE')
    await fileIo.fsync(dest.fd)
  } finally {
    await fileIo.close(dest)
  }
  try {
    await fileIo.rename(tempPath, destPath)
  } catch (error) {
    try { await fileIo.unlink(tempPath) } catch { /* temp cleanup */ }
    throw new Error('AVATAR_SAVE_FAILED')
  }
}

export async function saveProfileAvatar(context: common.Context, ownerKey: string, uri: string,
  viewport: number, zoom: number, offsetX: number, offsetY: number): Promise<string> {
  const input: fileIo.File = await fileIo.open(uri, fileIo.OpenMode.READ_ONLY)
  let pixels: image.PixelMap | undefined = undefined
  try {
    const source: image.ImageSource = image.createImageSource(input.fd)
    try {
      const info: image.ImageInfo = await source.getImageInfo()
      const width: number = info.size.width
      const height: number = info.size.height
      if (width <= 0 || height <= 0 || width * height > 64000000) throw new Error('PHOTO_TOO_LARGE')
      const ratio: number = Math.min(1, MAX_EDGE / Math.max(width, height))
      const desired: image.Size = {
        width: Math.max(1, Math.round(width * ratio)),
        height: Math.max(1, Math.round(height * ratio))
      }
      pixels = await source.createPixelMap({ desiredSize: desired })
    } finally {
      source.release()
    }
    const scaled: image.ImageInfo = await pixels.getImageInfo()
    const rect: AvatarCropRect = avatarCropRect(scaled.size.width, scaled.size.height, viewport, zoom, offsetX, offsetY)
    if (rect.size <= 0) throw new Error('INVALID_PHOTO')
    await pixels.crop({ x: rect.x, y: rect.y, size: { width: rect.size, height: rect.size } })
    const cropped: image.ImageInfo = await pixels.getImageInfo()
    const edge: number = Math.max(1, Math.min(OUTPUT_EDGE, cropped.size.width, cropped.size.height))
    await pixels.scale(edge / cropped.size.width, edge / cropped.size.height)
    const packer: image.ImagePacker = image.createImagePacker()
    let bytes: ArrayBuffer
    try {
      bytes = await packer.packing(pixels, { format: 'image/jpeg', quality: 86 })
    } finally {
      await packer.release()
    }
    if (bytes.byteLength <= 0 || bytes.byteLength > 2 * 1024 * 1024) throw new Error('INVALID_PHOTO')
    const fileName: string = avatarFileName(ownerKey)
    await writeAtomically(context, fileName, bytes)
    if (ownerKey !== 'demo') {
      const prefs: preferences.Preferences = await preferences.getPreferences(context, { name: PREFS })
      const previous: preferences.ValueType = await prefs.get(ownerKey, '')
      try {
        await prefs.put(ownerKey, fileName)
        await prefs.flush()
      } catch (error) {
        if (typeof previous === 'string') await prefs.put(ownerKey, previous)
        else await prefs.delete(ownerKey)
        await prefs.flush()
        throw new Error('AVATAR_SAVE_FAILED')
      }
    }
    return fileName
  } finally {
    if (pixels !== undefined) await pixels.release()
    await fileIo.close(input)
  }
}
