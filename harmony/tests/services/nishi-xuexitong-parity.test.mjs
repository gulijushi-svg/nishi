// Handwritten parity contracts for generated NishiXuexitong module. Synthetic data only, no IO.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { root, useHostKits } from '../integration/host-kits.mjs'
const hooks = useHostKits({})
const {
  xuexitongCategoryLabel,
  xuexitongClassify,
  xuexitongExtractDeadline,
  xuexitongParseTime,
  xuexitongStripHtml,
} = await import(new URL('features/study/XuexitongClient.ts', root))
const {
  ChangeKindCases,
  NoticeCategoryCases,
  SubmitStateCases,
  TaskKindCases,
  TaskStatusCases,
  XuexitongNotice,
  buildChanges,
  buildTasks,
  categoryLabel,
  classify,
  cleanContent,
  cleanTitle,
  extractDeadline,
  fetchAge,
  matchCourseName,
  mergeNotices,
  parseTime,
  relativeTime,
  senderLabel,
  shortCourse,
  shortPlace,
  statusOf,
  stripHtmlNotice,
  taskKindLabel,
} = await import(new URL('generated/NishiXuexitong.ts', root))
hooks.deregister()

const FIXED_NOW = Date.parse('2026-10-23T15:45:00+08:00')

const categoryToLegacy = new Map([
  [NoticeCategoryCases.Homework, 'HOMEWORK'],
  [NoticeCategoryCases.Signin, 'SIGNIN'],
  [NoticeCategoryCases.Announcement, 'ANNOUNCEMENT'],
  [NoticeCategoryCases.Other, 'OTHER'],
])

function loadSyntheticCorpus() {
  const url = new URL('../../../app/src/test/resources/xuexitong-notices.json', import.meta.url)
  const raw = JSON.parse(readFileSync(url, 'utf8'))
  return raw.map(item => {
    const title = item.title ?? ''
    const content = item.content ?? ''
    const timeText = item.timeText ?? ''
    return new XuexitongNotice(
      item.id ?? '',
      title,
      content,
      item.sender ?? '',
      timeText,
      parseTime(timeText, FIXED_NOW),
      true,
      classify(title, content),
      item.deadline ?? undefined,
      item.attachmentName ?? '',
      item.attachmentUrl ?? '',
      item.attachmentKind ?? '',
      item.attachmentSize ?? '',
    )
  })
}

test('generated Xuexitong format helpers match XuexitongClient on synthetic vectors', () => {
  for (const [genCat, legacyCat] of categoryToLegacy) {
    assert.equal(categoryLabel(genCat), xuexitongCategoryLabel(legacyCat))
  }
  assert.deepEqual([taskKindLabel(TaskKindCases.Homework), taskKindLabel(TaskKindCases.Exam)], ['作业', '考试'])

  const htmlSamples = [
    '',
    '   ',
    '<p>课程名称：软件工程</p><p>作业名称：第三章<br>请于本周五前提交</p>',
    '课程名称：软件工程\r作业名称：第四章作业',
    '<div>a&nbsp;b &lt;c&gt; &quot;q&quot; &#39;s&#39; &apos;t&apos; &amp; &#65;<script>alert(1)</script></div>',
  ]
  for (const raw of htmlSamples) {
    assert.equal(stripHtmlNotice(raw), xuexitongStripHtml(raw), raw)
  }

  const classifyCases = [
    ['作业:《软件工程》第三章', '结束时间：2026-11-01 23:00'],
    ['签到通知', '请打开学习通完成手势签到'],
    ['《软件工程》调课通知', '下周三的课程调整到本周六'],
    ['课程教学使用的 OpenGauss 安装方法', '详见附件，请同学们按建议方法安装'],
    ['普通消息', '请同学们互相转告'],
  ]
  for (const [title, content] of classifyCases) {
    assert.equal(categoryToLegacy.get(classify(title, content)), xuexitongClassify(title, content), title)
    assert.equal(extractDeadline(title, content) ?? '', xuexitongExtractDeadline(title, content), title)
  }

  const ref = parseTime('2026-10-22 20:00:00', 0)
  for (const raw of [
    '',
    '2026-10-22 17:15:24',
    '2026-10-22 17:15',
    '2026/10/22 17:15:24',
    '2026/10/22 17:15',
    '10-21 12:12',
    '10/21 12:12',
    '10月21日 12:12',
    '12-25 10:00',
  ]) {
    assert.equal(parseTime(raw, ref), xuexitongParseTime(raw, ref), raw)
  }
  // Android reference rule: date-only strings fail LocalDateTime.parse and return 0.
  assert.equal(parseTime('2026-10-22', ref), 0)
  assert.equal(parseTime('10-21', ref), 0)
  assert.equal(parseTime('2026-02-29 12:00', ref), 0)
})

test('generated Android-canonical display helpers and mergeNotices', () => {
  assert.equal(relativeTime(0, FIXED_NOW), '')
  assert.equal(relativeTime(FIXED_NOW - 30_000, FIXED_NOW), '刚刚')
  assert.equal(relativeTime(FIXED_NOW - 10 * 60_000, FIXED_NOW), '10分钟前')
  assert.equal(relativeTime(FIXED_NOW - 2 * 3_600_000, FIXED_NOW), '2小时前')
  assert.equal(relativeTime(FIXED_NOW - 25 * 3_600_000, FIXED_NOW), '昨天 14:45')
  assert.equal(relativeTime(FIXED_NOW - 3 * 86_400_000, FIXED_NOW), '3天前')
  assert.equal(relativeTime(FIXED_NOW - 10 * 86_400_000, FIXED_NOW), '10月13日')
  assert.equal(relativeTime(FIXED_NOW + 3_600_000, FIXED_NOW), '10月23日 16:45')

  assert.equal(fetchAge(0, FIXED_NOW), '尚未抓取')
  assert.equal(fetchAge(FIXED_NOW - 30_000, FIXED_NOW), '刚刚抓取')
  assert.equal(fetchAge(FIXED_NOW - 5 * 60_000, FIXED_NOW), '5分钟前抓取')
  assert.equal(fetchAge(FIXED_NOW - 3 * 3_600_000, FIXED_NOW), '3小时前抓取')
  assert.equal(fetchAge(FIXED_NOW - 25 * 3_600_000, FIXED_NOW), '昨天抓取')

  assert.equal(cleanTitle('【作业】第一章', NoticeCategoryCases.Homework), '第一章')
  assert.equal(cleanTitle('作业:《数据库原理》第一章作业', NoticeCategoryCases.Homework), '《数据库原理》第一章作业')
  assert.equal(cleanTitle('作业：', NoticeCategoryCases.Homework), '作业：')
  assert.equal(senderLabel('学习通知'), '')
  assert.equal(senderLabel('张老师'), '张老师')
  assert.equal(senderLabel('李明'), '李明老师')
  assert.equal(senderLabel('2026001'), '')
  assert.equal(shortPlace('明科楼713（软件室2）'), '明科楼713')
  assert.equal(shortCourse('WEB应用开发技术（2026春）'), 'WEB应用开发技术')
  assert.equal(shortCourse('高等数学 - 2026春'), '高等数学')
  assert.equal(
    cleanContent(
      '课程名称：数据库原理\n作业名称：第一章作业\n开始时间：2026-10-21 12:08\n结束时间：2026-10-25 23:00',
      '作业:《数据库原理》第一章作业',
      '第一章作业',
    ),
    '2026-10-21 12:08 → 2026-10-25 23:00',
  )
  assert.equal(
    matchCourseName('软件工程实验', '请按时提交', ['软件工程（卓越班）', '计算机网络']),
    '软件工程',
  )

  const a = new XuexitongNotice('a', 'a', '', '', '', 100, false)
  const b = new XuexitongNotice('b', 'b', '', '', '', 200, true)
  const c = new XuexitongNotice('c', 'c', '', '', '', 400, true)
  const base = mergeNotices([b, a], [], new Set(), true)
  assert.deepEqual(base.notices.map(n => n.id), ['b', 'a'])
  assert.equal(base.newUnread.length, 0)
  assert.equal(base.unreadCount, 1)

  const next = mergeNotices([c, b, a], [b, a], new Set(['b']), false)
  assert.deepEqual(next.newUnread.map(n => n.id), ['c'])
  assert.equal(next.unreadCount, 1)

  const arch = mergeNotices([c], [], new Set(), false, 200, new Set(['c']))
  assert.equal(arch.newUnread.length, 0)
  assert.equal(arch.unreadCount, 0)
})

test('generated buildTasks and buildChanges match Android 13-notice synthetic corpus', () => {
  const notices = loadSyntheticCorpus()
  assert.equal(notices.length, 13)

  const tasks = buildTasks(notices, FIXED_NOW)
  assert.equal(tasks.length, 6)
  const openHomework = tasks.filter(
    t => t.kind === TaskKindCases.Homework
      && (t.status === TaskStatusCases.Open || t.status === TaskStatusCases.Urgent)
      && !t.longWindow,
  )
  assert.deepEqual(
    openHomework.map(t => t.title),
    ['第一章作业', '上机实验作业2', '第五章作业', '第二章作业'],
  )
  assert.equal(openHomework[0].reminderCount, 2)
  assert.equal(openHomework[0].deadlineEstimated, false)
  assert.equal(openHomework[0].submitState, SubmitStateCases.Unknown)

  const longExams = tasks.filter(t => t.longWindow && t.status !== TaskStatusCases.Closed)
  assert.deepEqual(longExams.map(t => t.title).sort(), ['安全与急救', '实验室安全'])

  const changes = buildChanges(notices, FIXED_NOW)
  assert.equal(changes.length, 5)
  assert.equal(changes.filter(c => c.applicable).length, 2)
  assert.equal(changes.filter(c => c.kind === ChangeKindCases.Swap).length, 1)
  assert.equal(changes.filter(c => c.kind === ChangeKindCases.Cancel).length, 1)
  assert.equal(changes.filter(c => c.kind === ChangeKindCases.SyncHint).length, 1)

  const byId = new Map(changes.map(c => [c.noticeId, c]))
  const db = byId.get('SYN-CH-001')
  assert.equal(db.kind, ChangeKindCases.Move)
  assert.equal(db.courseName, '数据库原理')
  assert.equal(db.toDate, '2026-09-23')
  assert.deepEqual([db.toStartPeriod, db.toEndPeriod], [3, 5])
  assert.deepEqual([db.fromStartPeriod, db.fromEndPeriod], [6, 8])
  assert.equal(db.place, '示例楼A101')
  assert.equal(db.applicable, true)

  const se = byId.get('SYN-CH-002')
  assert.equal(se.kind, ChangeKindCases.Move)
  assert.equal(se.courseName, '软件工程')
  assert.equal(se.toDate, '2026-10-17')
  assert.deepEqual([se.toStartPeriod, se.toEndPeriod], [3, 5])
  assert.equal(se.place, '示例楼B203')
  assert.equal(se.applicable, true)

  assert.equal(byId.get('SYN-CH-003').applicable, false)
  assert.equal(byId.get('SYN-CH-004').applicable, false)
  assert.equal(byId.get('SYN-CH-005').applicable, false)

  // Status boundaries and Android period 1..12 rule.
  assert.equal(statusOf(undefined, FIXED_NOW), TaskStatusCases.Undated)
  assert.equal(statusOf(FIXED_NOW - 1, FIXED_NOW), TaskStatusCases.Closed)
  assert.equal(statusOf(FIXED_NOW + 86_400_000, FIXED_NOW), TaskStatusCases.Urgent)
  assert.equal(statusOf(FIXED_NOW + 86_400_001, FIXED_NOW), TaskStatusCases.Open)

  const p13 = new XuexitongNotice('CH-13', '《编译原理》调课通知', '原课程调整到明天13节', '', '', FIXED_NOW)
  const p13Res = buildChanges([p13], FIXED_NOW)[0]
  assert.deepEqual([p13Res.toStartPeriod, p13Res.toEndPeriod], [1, 3])
})
