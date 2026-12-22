import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { root, useHostKits } from '../integration/host-kits.mjs'

const ets = new URL('../../entry/src/main/ets/', import.meta.url)
const read = name => readFileSync(new URL(name, ets), 'utf8').replaceAll('\r\n', '\n')
const swift = name => readFileSync(new URL('../../../ios/NishiApp/Features/' + name, import.meta.url), 'utf8')

const hooks = useHostKits({
  '@kit.AbilityKit': { common: {} },
  '@kit.ArkData': { preferences: {} }
})
const { AcademicBook, findSet, importDigest, markNotice, replaceSet } =
  await import(new URL('features/study/AcademicBook.ets', root))
const { demoAcademics } = await import(new URL('features/study/DemoStudy.ets', root))
const { schoolTerm } = await import(new URL('features/study/AcademicData.ets', root))
hooks.deregister()

test('markNotice supports iOS read/unread toggle and archive/unarchive without breaking unread digest', () => {
  const time = Date.parse('2026-12-16T10:00:00+08:00')
  const term = schoolTerm(new Date(time))
  const initial = demoAcademics(time)
  const firstKey = findSet(initial, 'notices', term).rows[0].key
  assert.equal(importDigest(initial).unread, 3)

  const afterRead = markNotice(initial, 'notices', firstKey, 'read')
  assert.equal(findSet(afterRead, 'notices', term).rows.find(r => r.key === firstKey).unread, false)
  assert.equal(importDigest(afterRead).unread, 2)

  const afterUnread = markNotice(afterRead, 'notices', firstKey, 'unread')
  assert.equal(findSet(afterUnread, 'notices', term).rows.find(r => r.key === firstKey).unread, true)
  assert.equal(importDigest(afterUnread).unread, 3)

  const archived = markNotice(afterUnread, 'notices', firstKey, 'archive')
  assert.equal(findSet(archived, 'notices', term).rows.find(r => r.key === firstKey).archived, true)
  assert.equal(importDigest(archived).unread, 2)

  // Archived record marked unread must not inflate active unread digest.
  const archivedUnread = markNotice(archived, 'notices', firstKey, 'unread')
  assert.equal(importDigest(archivedUnread).unread, 2)

  const restored = markNotice(archivedUnread, 'notices', firstKey, 'restore')
  assert.equal(findSet(restored, 'notices', term).rows.find(r => r.key === firstKey).archived, false)
  assert.equal(findSet(restored, 'notices', term).rows.find(r => r.key === firstKey).unread, false)

  // Merge refresh preserves user read state without leaking other owners.
  const merged = replaceSet(afterRead, findSet(initial, 'notices', term), true)
  assert.equal(findSet(merged, 'notices', term).rows.find(r => r.key === firstKey).unread, false)
})

test('NoticeCenter pushes iOS NoticeDetailView, preserves list context and hardware Back, and keeps attachments safe', () => {
  const detailSwift = swift('Notices/NoticeDetailView.swift')
  const notice = read('features/study/NoticeCenter.ets')
  const index = read('pages/Index.ets')

  for (const label of ['通知详情', '正文', '这条通知没有正文。', '附件', '没有附件', '标为未读', '标为已读', '取消归档', '归档']) {
    assert.ok(detailSwift.includes(label), 'iOS reference missing: ' + label)
    assert.ok(notice.includes(label), 'Harmony NoticeCenter missing: ' + label)
  }

  // Opening detail does not destroy tab/filter/query (unlike the legacy expanded-card switch).
  const openRaw = notice.slice(notice.indexOf('private openRaw('), notice.indexOf('private closeDetail('))
  assert.match(openRaw, /this\.detailKey = key/)
  assert.match(openRaw, /if \(this\.detailFound && this\.detailRow\.unread\)/)
  assert.doesNotMatch(openRaw, /this\.tab =|this\.filter =|this\.query =/)

  // Dedicated NoticeDetail view with centered inline bar and reactive state fields.
  assert.match(notice, /if \(this\.detailKey !== ''\) \{\s*this\.noticeDetail\(\)/)
  assert.match(notice, /IOSInlineNavigationBar\(\{ title: '通知详情', backLabel: '返回学习通通知', onBack: \(\) => this\.closeDetail\(\) \}\)/)
  assert.match(notice, /this\.toggleRead\(this\.detailRow\)/)
  assert.match(notice, /this\.toggleArchive\(this\.detailRow\)/)
  assert.match(notice, /@StorageProp\('nishiNoticeDetailBack'\) @Watch\('closeDetail'\)/)

  // Hardware Back from NoticeDetail closes detail first before closing NoticeCenter.
  assert.match(index, /nishiNoticeDetailOpen[\s\S]{0,180}nishiNoticeDetailBack/)
  assert.ok(index.indexOf('nishiNoticeDetailOpen') < index.indexOf('if (this.tab === 2 && this.studyNotice)'),
    'detail Back must run before closing NoticeCenter')

  // Attachment safety: never load arbitrary attachment URLs or embed WebView in NoticeCenter.
  assert.doesNotMatch(notice, /Web\(|attachmentUrl|webview/i)
  assert.match(notice, /'在学习通查看附件'[\s\S]{0,360}this\.openLearning\(\)/)
})

test('CourseNotes adopts iOS CourseDetailSheet inline quick-add and pure iOS color palette', () => {
  const sheetSwift = swift('Schedule/CourseSheets.swift')
  const notes = read('features/study/CourseNotes.ets')

  for (const copy of ['暂无笔记，可在下方快速记录。', '记录作业、笔记或考点...', '添加']) {
    assert.ok(sheetSwift.includes(copy), 'iOS CourseSheets missing: ' + copy)
    assert.ok(notes.includes(copy), 'Harmony CourseNotes missing: ' + copy)
  }

  // No legacy Android color tokens remain in CourseNotes.
  assert.doesNotMatch(notes, /app\.color\.nishi_(?:bg|surface|surface_alt|text|muted|accent|accent_soft|action|on_action|danger|warning|line)\b/)
  assert.match(notes, /app\.color\.nishi_ios_card/)
  assert.match(notes, /app\.color\.nishi_ios_canvas/)
  assert.match(notes, /private quickAdd\(\): void/)
  assert.match(notes, /@StorageProp\('nishiDemoMode'\) @Watch\('reload'\)/)
  assert.match(notes, /AppStorage\.setOrCreate<boolean>\('nishiCourseNoteEditing', true\)/)
  assert.match(notes, /AppStorage\.setOrCreate<boolean>\('nishiCourseNoteEditing', false\)/)
})

test('R-001 first-run login header shows the Nishi app icon logo instead of the calendar placeholder', () => {
  const login = read('features/profile/TeachingLoginScreen.ets')
  const intro = login.slice(login.indexOf('private entryIntro()'), login.indexOf('private entryAlternatives()'))
  assert.match(intro, /Image\(\$r\('app\.media\.app_icon'\)\)/)
  assert.doesNotMatch(intro, /nishi_ios_calendar/)
})

test('Index.switchDemo wires campusModeChanged and restores teaching on demo exit', () => {
  const index = read('pages/Index.ets')
  const sw = index.slice(index.indexOf('private async switchDemo('), index.indexOf('private async finishWelcome('))
  assert.match(index, /import \{ campusModeChanged, restoreCampusServices \} from '\.\.\/features\/services\/ServiceSession'/)
  assert.match(sw, /resetDemoCampus\(\)\s+campusModeChanged\(enabled\)/)
  assert.match(sw, /restoreTeaching\(ctx\)\s+restoreXuexitong\(ctx\)/)
})
