import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import test from 'node:test'
import {
  avatarClampOffset, avatarClampZoom, avatarCoverScale, avatarCropRect, avatarFileName, avatarOwnerKey
} from '../../entry/src/main/ets/features/profile/AvatarCrop.ts'

const ets = new URL('../../entry/src/main/ets/', import.meta.url)
const read = name => readFileSync(new URL(name, ets), 'utf8')

test('avatar crop covers the circular viewport and stays inside the photo', () => {
  assert.equal(avatarCoverScale(400, 200, 100), 0.5)
  assert.equal(avatarClampZoom(0.2), 1)
  assert.equal(avatarClampZoom(9), 4)
  assert.deepEqual(avatarClampOffset(400, 200, 100, 1, 80, -40), [50, -0])
  const centered = avatarCropRect(400, 200, 100, 1, 0, 0)
  assert.equal(centered.size, 200)
  assert.equal(centered.x, 100)
  assert.equal(centered.y, 0)
  const shifted = avatarCropRect(400, 200, 100, 1, 50, 0)
  assert.equal(shifted.x, 0)
  assert.equal(shifted.y, 0)
  assert.equal(shifted.size, 200)
})

test('avatar files stay separated by demo, teaching, learning, and guest owners', () => {
  assert.equal(avatarOwnerKey(true, 't1', 'l1'), 'demo')
  assert.equal(avatarOwnerKey(false, 't1', 'l1'), 'teaching:t1')
  assert.equal(avatarOwnerKey(false, '', 'l1'), 'learning:l1')
  assert.equal(avatarOwnerKey(false, '', ''), 'guest')
  assert.equal(avatarFileName('teaching:t1'), 'nishi-avatar-teaching_t1.jpg')
  assert.equal(avatarFileName(''), 'nishi-avatar-guest.jpg')
})

test('profile home and account detail use the default illustration until a photo is saved', () => {
  const home = read('ui/ios/IOSProfileHome.ets')
  const page = read('features/profile/ProfilePage.ets')
  const avatar = read('features/profile/ProfileAvatar.ets')
  const editor = read('features/profile/AvatarEditor.ets')
  const store = read('features/profile/AvatarStore.ets')
  assert.equal(existsSync(new URL('../resources/base/media/nishi_default_avatar.jpg', ets)), true)
  assert.match(avatar, /app\.media\.nishi_default_avatar/)
  assert.match(home, /ProfileAvatar\(\{ source: this\.avatarSource/)
  assert.match(home, /onTap: \(\) => this\.onAvatar\(\)/)
  assert.match(home, /this\.open\('account'\)/)
  assert.doesNotMatch(home, /6554FF|monogram\(|slice\(0, 1\)/)
  assert.match(page, /ProfileAvatar\(\{ source: this\.avatarSource, avatarSize: 60/)
  assert.doesNotMatch(page, /6554FF|name\(\)\.slice\(0, 1\)/)
  assert.match(page, /AvatarEditor\(\{ ownerKey: this\.avatarOwner\(\)/)
  assert.equal([...page.matchAll(/\.bindSheet\(/g)].length, 1)
  assert.match(page, /this\.profileSheet = this\.avatarOpen \|\| this\.nativeForm/)
  assert.match(editor, /从相册选择/)
  assert.match(editor, /恢复默认头像/)
  assert.match(editor, /Text\('取消'\)/)
  assert.match(editor, /Text\('保存'\)/)
  assert.match(store, /PhotoViewPicker/)
  assert.doesNotMatch(store, /ohos\.permission\.(READ_IMAGEVIDEO|WRITE_IMAGEVIDEO|READ_MEDIA)/)
  assert.match(store, /ownerKey !== 'demo'/)
})

test('retapping a root tab keeps the mounted page and hidden tabs leave hit testing', () => {
  const index = read('pages/Index.ets')
  const profile = read('features/profile/ProfilePage.ets')
  const services = read('features/services/ServicesPage.ets')
  const study = read('features/study/StudyPage.ets')
  assert.doesNotMatch(index, /profileVersion\+\+|scheduleVersion\+\+|studyVersion\+\+|serviceVersion\+\+/)
  assert.match(index, /this\.bump\('nishiProfileReselect'\)/)
  assert.match(index, /this\.bump\('nishiProfileOpen'\)/)
  assert.match(index, /this\.bump\('nishiScheduleToday'\)/)
  assert.match(index, /this\.bump\('nishiStudyReselect'\)/)
  assert.match(index, /this\.bump\('nishiServiceReselect'\)/)
  assert.match(index, /this\.bump\('nishiServiceOpen'\)/)
  const mounted = [...index.matchAll(/\.visibility\(this\.tab === (\d) \? Visibility\.Visible : Visibility\.Hidden\)/g)]
  assert.deepEqual(mounted.map(match => Number(match[1])), [0, 1, 2, 3, 4])
  assert.match(profile, /nishiProfileReselect/)
  assert.match(profile, /private returnHome\(\)/)
  assert.match(profile, /scrollEdge\(Edge\.Top\)/)
  assert.match(services, /nishiServiceReselect/)
  assert.match(services, /private returnHub\(\)/)
  assert.match(study, /nishiStudyReselect/)
  assert.match(study, /private returnRoot\(\)/)
})
