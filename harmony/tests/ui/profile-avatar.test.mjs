import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { root, useHostKits } from '../integration/host-kits.mjs'
import { avatarCrop, avatarOrientation, avatarOwner, moveAvatar } from '../../entry/src/main/ets/features/profile/AvatarCrop.ts'

const school = 'a'.repeat(64)
const learning = 'b'.repeat(32)
const first = Uint8Array.of(255, 216, 12, 255, 217).buffer
const second = Uint8Array.of(255, 216, 34, 255, 217).buffer
const ctx = { filesDir: '/private' }

test('avatar owner follows the displayed account and never accepts a raw id or filename', () => {
  assert.equal(avatarOwner(school, learning, true), 'demo')
  assert.equal(avatarOwner(school, learning, false), 'school-' + school)
  assert.equal(avatarOwner('', learning, false), 'study-' + learning)
  assert.equal(avatarOwner('', '', false), 'local')
  for (const id of ['account', '../inside', '34567890', 'a'.repeat(65), 'a'.repeat(64) + '/']) {
    assert.equal(avatarOwner(id, learning, false), '')
    assert.equal(avatarOwner('', id, false), '')
  }
})

test('the circular frame and saved square have the same centered, zoomed and panned source region', () => {
  const crop = avatarCrop(1200, 800)
  assert.deepEqual({ ...crop }, { x: 200, y: 0, side: 800 })
  assert.deepEqual({ ...moveAvatar(crop, 1200, 800, 200, 50, 50) }, { x: 0, y: 0, side: 800 })
  const zoom = avatarCrop(800, 1200, 2)
  assert.deepEqual({ ...zoom }, { x: 200, y: 400, side: 400 })
  assert.deepEqual({ ...moveAvatar(zoom, 800, 1200, 200, -50, 110) }, { x: 300, y: 180, side: 400 })
  assert.deepEqual({ ...avatarCrop(800, 1200, 3, 510, 320) }, { x: 377, y: 187, side: 267 })
})

test('dragging past the edges never exposes empty pixels, including odd sizes and panoramas', () => {
  for (const [w, h] of [[301, 301], [401, 953], [2027, 603], [1, 2048], [2, 1]]) {
    for (const scale of [0, 1, 1.8, 3.99, 4, 10, NaN]) {
      const initial = avatarCrop(w, h, scale)
      for (const delta of [-10000, -153.2, 0, 580, 20000]) {
        const region = moveAvatar(initial, w, h, 244, delta, -delta)
        assert.equal(region.side, initial.side)
        assert.ok(Number.isInteger(region.x) && Number.isInteger(region.y))
        assert.ok(region.side >= 1 && region.x >= 0 && region.y >= 0)
        assert.ok(region.x + region.side <= w && region.y + region.side <= h)
      }
    }
  }
})

test('EXIF orientation is recognized in ImageKit numeric and named forms', () => {
  const names = ['Top-left', 'Top-right', 'Bottom-right', 'Bottom-left', 'Left-top', 'Right-top', 'Right-bottom', 'Left-bottom']
  for (const [i, label] of names.entries()) {
    assert.equal(avatarOrientation(label), i + 1)
    assert.equal(avatarOrientation(String(i + 1)), i + 1)
  }
  assert.equal(avatarOrientation(''), 1)
  assert.equal(avatarOrientation('Right, unknown'), 1)
})

const files = new Map()
const state = { shortWrite: false, renameFailure: false, acquired: 0, closed: 0, picked: [], size: 100, orientation: 'Right-top' }
const fileIo = {
  OpenMode: { READ_ONLY: 0, WRITE_ONLY: 1, NOFOLLOW: 2, CREATE: 4, TRUNC: 8 },
  access: async name => files.has(name),
  open: async (name, mode) => {
    state.acquired++
    if (mode & 8) files.set(name, new ArrayBuffer(0))
    return { fd: name }
  },
  close: async () => { state.closed++ },
  stat: async fd => ({ size: files.get(fd)?.byteLength ?? state.size }),
  write: async (fd, data) => { files.set(fd, data); return state.shortWrite ? data.byteLength - 1 : data.byteLength },
  read: async (fd, bytes) => { new Uint8Array(bytes).set(new Uint8Array(files.get(fd))); return bytes.byteLength },
  fsync: async () => {},
  rename: async (src, to) => {
    if (state.renameFailure) throw new Error('no space')
    files.set(to, files.get(src))
    files.delete(src)
  },
  unlink: async path => { files.delete(path) }
}
const calls = []
const photoAccessHelper = {
  PhotoSelectOptions: class {},
  PhotoViewMIMETypes: { IMAGE_TYPE: 'image' },
  PhotoViewPicker: class {
    async select(options) {
      assert.equal(options.maxSelectNumber, 1)
      assert.equal(options.MIMEType, 'image')
      return { photoUris: state.picked }
    }
  }
}
const image = {
  PropertyKey: { ORIENTATION: 'Orientation' },
  createImageSource: () => ({
    getImageInfo: async () => ({ size: { width: 4096, height: 2048 } }),
    getImageProperty: async () => state.orientation,
    createPixelMap: async opts => {
      calls.push(opts.desiredSize)
      return { rotate: async angle => calls.push(angle), flip: async (h, v) => calls.push([h, v]) }
    },
    release: async () => calls.push('release')
  })
}
const hooks = useHostKits({
  '@kit.AbilityKit': { common: {} }, '@kit.ArkUI': { LengthMetricsUnit: {} },
  '@kit.ArkTS': { util: { Base64Helper: class { encodeToStringSync(bytes) { return Buffer.from(bytes).toString('base64') } } } },
  '@kit.CoreFileKit': { fileIo }, '@kit.ImageKit': { image }, '@kit.MediaLibraryKit': { photoAccessHelper }
})
const { pickAvatar, readAvatar, saveAvatar } = await import(new URL('features/profile/AvatarPhoto.ets', root))
hooks.deregister()

test('picker cancellation, untrusted URIs and oversized files cannot overwrite a photo or leak a handle', async () => {
  assert.equal(await pickAvatar(), undefined)
  state.picked = ['https://invalid.example/test.jpg']
  await assert.rejects(pickAvatar, /INVALID_IMAGE/)
  assert.equal(state.acquired, 0)
  state.picked = ['file://media/Photo/1']
  state.size = 49 * 1024 * 1024
  await assert.rejects(pickAvatar, /IMAGE_SIZE/)
  state.size = 100
  await pickAvatar()
  assert.deepEqual(calls, [{ width: 2048, height: 1024 }, 90, 'release'])
  assert.equal(state.acquired, state.closed)
  assert.equal(files.size, 0)
})

test('only cropped JPEGs persist, each account is separate, and demo never writes to disk', async () => {
  const a = avatarOwner(school, '', false)
  const b = avatarOwner('', learning, false)
  assert.equal(await readAvatar(ctx, a), '')
  const saved = await saveAvatar(ctx, a, first)
  assert.match(saved, /^data:image\/jpeg;base64,/)
  assert.equal(await readAvatar(ctx, a), saved)
  assert.equal(await readAvatar(ctx, b), '')
  assert.equal(await readAvatar(ctx, 'local'), '')
  assert.equal(await saveAvatar(ctx, 'demo', first), saved)
  assert.equal(await readAvatar(ctx, 'demo'), '')
  assert.equal(files.size, 1)
  await assert.rejects(saveAvatar(ctx, '../notes', second), /INVALID_OWNER/)
  await assert.rejects(saveAvatar(ctx, b, new ArrayBuffer(2)), /INVALID_IMAGE/)
  assert.equal(files.size, 1)
  const updated = await saveAvatar(ctx, a, second)
  assert.notEqual(updated, saved)
  assert.equal(await readAvatar(ctx, a), updated)
  assert.equal(await saveAvatar(ctx, a, undefined), '')
  assert.equal(await readAvatar(ctx, a), '')
  assert.equal(files.size, 0)
  assert.equal(state.acquired, state.closed)
})

test('short writes and failed renames leave the original file intact with no staged image', async () => {
  const previous = await saveAvatar(ctx, 'local', first)
  for (const error of ['shortWrite', 'renameFailure']) {
    state[error] = true
    await assert.rejects(saveAvatar(ctx, 'local', second), /AVATAR_WRITE_FAILED/)
    state[error] = false
    assert.equal(files.size, 1)
    assert.equal(await readAvatar(ctx, 'local'), previous)
  }
  assert.equal(state.acquired, state.closed)
})

test('profile and account detail share the same editable local image without a surname fallback', () => {
  for (const file of ['ui/ios/IOSProfileHome.ets', 'features/profile/ProfilePage.ets']) {
    const source = readFileSync(new URL(file, root), 'utf8')
    assert.match(source, /ProfileAvatar\(\{ source: this\.avatar,/)
    assert.doesNotMatch(source, /monogram|\.slice\(0, 1\)|#6554FF/)
  }
  const asset = readFileSync(new URL('../resources/base/media/nishi_profile_avatar.webp', root))
  assert.equal(asset.toString('ascii', 8, 12), 'WEBP')
  const manifest = readFileSync(new URL('../module.json5', root), 'utf8')
  assert.doesNotMatch(manifest, /ohos\.permission\.(READ|WRITE)_(IMAGEVIDEO|MEDIA)/)
})
