// Parity tests comparing generated NishiPocket / NishiCredit against Harmony PocketProtocol.ts.
// Synthetic fixtures only, no network or live accounts.
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { root, useHostKits } from '../integration/host-kits.mjs'
const hooks = useHostKits({})
const {
  POCKET_SCHOOL_NAME, POCKET_USER_AGENT, POCKET_DEVICE, POCKET_LUT_BASE, POCKET_LEGACY_BASE,
  pocketIsPhone, pocketAcademicStudentId, pocketEnsureOk, pocketParseSchoolList,
  pocketParseLegacySchoolCodes, pocketMergeSchoolCodes, pocketMatchSchool,
  pocketExtractOauth, pocketDigUsername, pocketParseActivities, pocketParseActivityDetail,
  pocketPlainText, pocketCountdownText, pocketSharedActivity, pocketScan,
  pocketMarkedDays, pocketActivitiesOnDay,
  pocketCreditTabs, pocketCreditLabel, pocketParseCreditOverview,
  pocketParseCreditCategories, filterPocketCreditCategories,
  pocketParseCreditRecords, pocketParseCreditRecordDetail
} = await import(new URL('features/pocket/PocketProtocol.ts', root))
const {
  schoolName, userAgent, device, lutBase, legacyBase,
  isPhone, academicStudentId, isTrustedWebUrl, activityId, extractActivityId,
  classWebUrl, parsePocketQr, qrFresh, checkPocketBody,
  parseSchoolList, parseLegacySchoolCodes, mergeSchoolCodes, matchZhengzhouNormal,
  extractOauth, digUsername, parseActivities, parseActivityDetail,
  plainPocketText, countdownText, mergeMessages, parseNotices, parseMembers,
  parseSignRecord, parseTribeDetail, monthEpochRange, markedDaysInMonth, activitiesOnDay,
  PocketActivity
} = await import(new URL('generated/NishiPocket.ts', root))
const {
  isCreditApplyWebUrl, creditAuditorModuleCode, normalizeCreditUrl,
  parseCreditOverview, creditTabs, creditLabel,
  parseCreditCategories, filterCreditCategories,
  parseCreditRecords, parseCreditRecordDetail
} = await import(new URL('generated/NishiCredit.ts', root))
hooks.deregister()

test('constants, identity, schools, oauth and username digging match Harmony PocketProtocol', () => {
  assert.equal(schoolName, POCKET_SCHOOL_NAME)
  assert.equal(userAgent, POCKET_USER_AGENT)
  assert.equal(device, POCKET_DEVICE)
  assert.equal(lutBase, POCKET_LUT_BASE)
  assert.equal(legacyBase, POCKET_LEGACY_BASE)

  for (const raw of ['13800138000', '1380013800a', '1380013800', '23800138000', '']) {
    assert.equal(isPhone(raw), pocketIsPhone(raw), raw)
  }
  for (const [sched, teach] of [['2026001', 'teach'], ['13800138000', 'teach'], [undefined, ' 2026002 ']]) {
    assert.equal(academicStudentId(sched, teach), pocketAcademicStudentId(sched, teach))
  }

  const schoolsBody = JSON.stringify({ code: '0', data: { list: [{ id: '1001', name: POCKET_SCHOOL_NAME }, { id: '2', name: '别校' }, { id: '', name: 'bad' }] } })
  const codesBody = JSON.stringify([{ name: POCKET_SCHOOL_NAME, school: 'ZZNU' }])
  const hMerged = pocketMergeSchoolCodes(pocketParseSchoolList(schoolsBody), pocketParseLegacySchoolCodes(codesBody))
  const gMerged = mergeSchoolCodes(parseSchoolList(schoolsBody), parseLegacySchoolCodes(codesBody))
  assert.deepEqual(gMerged.map(s => ({ id: s.id, name: s.name, code: s.code })), hMerged.map(s => ({ id: s.id, name: s.name, code: s.code })))
  assert.equal(matchZhengzhouNormal(gMerged)?.id, pocketMatchSchool(hMerged)?.id)

  const oauthBody = JSON.stringify({ content: { oauth_token: 'tok', oauth_token_secret: 'sec' } })
  const hOauth = pocketExtractOauth(oauthBody)
  const gOauth = extractOauth(oauthBody)
  assert.deepEqual([gOauth?.token, gOauth?.secret], hOauth)

  for (const body of [
    JSON.stringify({ code: 0, data: { username: 'u1' } }),
    JSON.stringify({ code: 0, data: [{ userName: 'u2' }] }),
    'not-json',
  ]) {
    assert.equal(digUsername(body), pocketDigUsername(body), body)
  }
})

test('envelope classification, share links, trusted web urls, QR and calendar match Harmony', () => {
  for (const [body, expectedKind] of [
    ['{"code":"0","data":{"x":1}}', 'ok'],
    ['{"code":"401","message":"Whatever"}', 'Auth'],
    ['{"code":"00001","message":"认证失败"}', 'Auth'],
    ['{"code":"1","message":"密码错误"}', 'Message'],
    ['{"code":"2"}', 'Message'],
    ['<html>502</html>', 'Transient'],
  ]) {
    let hKind = 'ok'
    let hMsg = ''
    try { pocketEnsureOk(body) } catch (e) { hKind = e.kind; hMsg = e.message }
    const g = checkPocketBody(body)
    if (expectedKind === 'ok') {
      assert.equal(hKind, 'ok')
      assert.equal(g.kind, 'ok')
    } else {
      assert.equal(g.kind, 'failed')
      assert.equal(g.error.kind, expectedKind)
      assert.equal(g.error.kind.toLowerCase(), hKind)
      assert.equal(g.error.message, hMsg)
    }
  }

  // Android strict 4-host rule
  assert.equal(isTrustedWebUrl('https://mobile.pocketuni.net/applyNew/#/'), true)
  assert.equal(isTrustedWebUrl('https://pocketuni.net/path'), true)
  assert.equal(isTrustedWebUrl('https://other.pocketuni.net/'), false)
  assert.equal(isTrustedWebUrl('https://class.pocketuni.net./'), false)
  assert.equal(classWebUrl('https://class.pocketuni.net/#/tribe', 't 1', '2040'), 'https://class.pocketuni.net/?token=t%201&sid=2040#/tribe')

  const ext = encodeURIComponent(JSON.stringify({ redirect_type: 'event', relation_id: '75' }))
  const encodedParam = Buffer.from(JSON.stringify({ url: 'https://h5.pocketuni.net/#/share/activityDetail?activityId=88' })).toString('base64url')
  for (const raw of [
    '分享 https://h5.pocketuni.net/#/share/activityDetail?activityId=75。',
    'nishi://pocket/activity/75',
    'xyhui://event/75/1720000000',
    'puapp://pocketuni.net/share?ExtPar=' + ext,
    'https://h5.pocketuni.net/share/activityDetail?a=b&activityId=75',
    'puapp://pocketuni.net/share?param=' + encodedParam,
    'https://h5.pocketuni.net.example.org/share/activityDetail?activityId=75',
    'nishi://pocket/activity/-1',
    'https://h5.pocketuni.net/other?activityId=75',
    'xyhui://user/75/1720000000',
    'xyhui://event/9007199254740992',
  ]) {
    assert.equal(extractActivityId(raw) ?? 0, pocketSharedActivity(raw), raw)
  }
  assert.equal(activityId('https://h5.pocketuni.net/share/activityDetail?activityId=75'), 75)

  const hUser = pocketScan('xyhui://user/42/1766000000/%E5%BC%A0%E4%B8%89')
  const gUser = parsePocketQr('xyhui://user/42/1766000000/%E5%BC%A0%E4%B8%89')
  assert.deepEqual([gUser.kind, gUser.uid, gUser.timestamp, gUser.name], [hUser.kind, hUser.uid, hUser.timestamp, hUser.name])
  assert.equal(qrFresh(gUser, 1766000020), true)
  assert.equal(qrFresh(gUser, 1766000040), false)

  const range = monthEpochRange(2028, 2)
  assert.equal(range.startSec, Date.parse('2028-02-01T00:00:00+08:00') / 1000)
  assert.equal(range.endSec, Date.parse('2028-02-29T23:59:59+08:00') / 1000)

  const calItems = [
    new PocketActivity(1, '早活动', '', '2026-09-08 09:00:00'),
    new PocketActivity(2, '晚活动', '', '2026-09-15 19:00:00'),
  ]
  assert.deepEqual(markedDaysInMonth(calItems, 2026, 9), Array.from(pocketMarkedDays(calItems, 2026, 9)).sort((a, b) => a - b))
  assert.deepEqual(activitiesOnDay(calItems, 2026, 9, 8).map(i => i.id), pocketActivitiesOnDay(calItems, 2026, 9, 8).map(i => i.id))
})

test('activities, activity detail, countdown, notices, members, sign record, tribe and messages match Harmony', () => {
  const actBody = JSON.stringify({
    code: '0',
    data: {
      pageInfo: { count: 3, page: 2, total: 9 },
      list: [
        { id: 0, activityId: 12, name: '活动A', address: 'A', startTime: '2026-10-01 09:00:00', endTime: '2026-10-01 11:00:00', statusName: '报名中', credit: '1', puAmount: '2', joinUserCount: '3', allowUserCount: '20' },
        { id: 0, activityId: 0, name: 'bad' },
        { id: 13, name: '' },
      ],
    },
  })
  const hActs = pocketParseActivities(actBody)
  const gActs = parseActivities(actBody)
  assert.deepEqual([gActs.count, gActs.page, gActs.total], [hActs.count, hActs.page, hActs.total])
  assert.deepEqual(gActs.items.map(i => [i.id, i.name]), hActs.items.map(i => [i.id, i.name]))

  const detailBody = JSON.stringify({
    code: '0',
    data: {
      baseInfo: {
        id: 66, name: '志愿服务', logo: 'https://img.pocketuni.net//a.png',
        description: '<p>介绍</p><img src="https://img.pocketuni.net//a.png"><img src="https://img.pocketuni.net//b.jpg">',
        contact: '团委老师', contactPhone: '0371-12345678', puAmount: '0.00',
        allowCollege: [{ name: '全部' }, { name: '信息科学与技术学院' }],
        allowYear: [2024, '2025'], allowTribe: [{ title: '青年志愿者协会' }],
        startTime: '2026-10-01 09:00:00', endTime: '2026-10-01 11:30:00',
        signType: 2, signPlace: '教学楼', signRadius: 50, needSignOut: true,
        joinStartTime: '2026-09-29 08:00:00', joinEndTime: '2026-10-01 08:00:00',
        joinUserCount: 4, allowUserCount: 4,
      },
      joinInfo: { event: 'join' },
      evaluateInfo: { averageStar: '4.8' },
    },
  })
  const now = Date.parse('2026-09-30T01:00:00Z')
  const hDet = pocketParseActivityDetail(detailBody, now)
  const gDet = parseActivityDetail(detailBody, now)
  assert.ok(gDet)
  for (const field of [
    'id', 'name', 'content', 'logoUrl', 'contact', 'puAmount', 'averageStar', 'joinScope',
    'duration', 'actionLabel', 'actionEvent', 'actionEnabled', 'signInAddress', 'signTypeName', 'signOutRule', 'endAtMillis',
  ]) {
    assert.equal(gDet[field], hDet[field], field)
  }
  assert.deepEqual(gDet.pictures, hDet.pictures)
  assert.equal(plainPocketText('<p>a</p><br>b'), pocketPlainText('<p>a</p><br>b'))
  assert.equal(
    countdownText(Date.parse('2026-10-02T10:05:09+08:00'), Date.parse('2026-10-01T09:00:00+08:00')),
    pocketCountdownText(Date.parse('2026-10-02T10:05:09+08:00'), Date.parse('2026-10-01T09:00:00+08:00'))
  )

  const notices = parseNotices(JSON.stringify({ code: 0, data: { list: [{ id: 7, creater: { realname: '作者' }, content: '<p>公告内容</p>' }] } }))
  assert.equal(notices.items[0].author, '作者')
  assert.equal(notices.items[0].content, '公告内容')
  const members = parseMembers(JSON.stringify({ code: 0, data: { list: [{ uid: 6, realname: '同学', class: '一班', signName: '已签到' }] } }))
  assert.equal(members.items[0].meta, '一班')
  const sign = parseSignRecord(JSON.stringify({ code: 0, data: { isSignIn: 1, isSignOut: 0, isMidSign: true, midSignList: [{ name: '中途' }], multiSign: 1, multiSignOkCount: 2, multiSignCount: 3 } }))
  assert.equal(sign.marks[0].done, true)
  assert.equal(sign.midways[0].title, '中途')
  assert.equal(sign.multiDone, '2')
  const tribe = parseTribeDetail(JSON.stringify({ code: 0, data: { id: 2, name: '读书会', intro: '<p>读书</p>' } }), JSON.stringify({ code: 0, data: { id: 5 } }))
  assert.equal(tribe.pending, true)
  const feedRes = mergeMessages(
    JSON.stringify({ code: 0, data: { list: [{ code: '2', createdAt: '2026-01-01', isRead: 1 }] } }),
    JSON.stringify({ code: 0, data: { msgList: [{ id: 12, title: '公告', updatedAt: '2026-01-02', shortX: '<p>内容</p>', isRead: 1 }] } })
  )
  assert.equal(feedRes.kind, 'ok')
  // Android serverRead maps to !isUnread in Harmony/iOS
  assert.equal(!feedRes.feed.items[0].serverRead, true)
})

test('credit recognition overview, categories, records and detail match Harmony PocketProtocol', () => {
  assert.equal(isCreditApplyWebUrl('https://mobile.pocketuni.net/applyNew/#/form?formId=101'), true)
  assert.equal(isCreditApplyWebUrl('https://mobile.pocketuni.net/applyNew/#/questionnaire'), false)
  assert.equal(creditAuditorModuleCode(3), 401)
  assert.equal(normalizeCreditUrl('pu/2026/a.jpg'), 'https://img.pocketuni.net/pu/2026/a.jpg')

  const infoBody = JSON.stringify({ code: '0', data: { creditName: '素拓学分', laborCreditName: '劳动学分', laborNameShort: '劳动', realname: '张三', username: '2026001' } })
  const modBody = JSON.stringify({ code: '0', data: { list: [{ short: 'labor', status: 1 }, { short: 'young_marx', status: 1 }] } })
  const hOv = pocketParseCreditOverview(infoBody, modBody)
  const gOv = parseCreditOverview(infoBody, modBody)
  assert.deepEqual(creditTabs(gOv).map(t => [t.code, t.title]), pocketCreditTabs(hOv).map(t => [t.code, t.title]))
  for (const t of [0, 1, 2, 3]) {
    assert.equal(creditLabel(gOv, t), pocketCreditLabel(hOv, t))
  }

  const catsBody = JSON.stringify({
    code: '0',
    data: {
      list: [
        { id: 1, name: '竞赛成果类', formList: [{ id: 101, name: '学科竞赛获奖', title: '国家级/省级' }] },
        { id: 2, name: '技能培训类', children: [{ id: 21, name: '学生工作', formList: [{ id: 102, name: '团学履历' }] }] },
      ],
    },
  })
  const hCats = pocketParseCreditCategories(catsBody)
  const gCats = parseCreditCategories(catsBody)
  assert.equal(gCats.length, hCats.length)
  assert.equal(filterCreditCategories(gCats, '团学')[0].children[0].forms[0].id, filterPocketCreditCategories(hCats, '团学')[0].children[0].forms[0].id)
  assert.equal(filterCreditCategories(gCats, '不存在').length, filterPocketCreditCategories(hCats, '不存在').length)

  const recBody = JSON.stringify({
    code: '0',
    data: {
      pageInfo: { count: 1, page: 1, total: 1 },
      list: [{
        id: 5001, formId: 101, name: '省赛一等奖', categoryName: '竞赛成果类', formName: '学科竞赛获奖',
        puType: 0, createdAt: '2026-11-01 10:00:00', auditor: '张老师', deleteReason: '缺少盖章',
        credit: '5', semName: '2026-2027第一学期', limitStr: '每学期限一次',
      }],
    },
  })
  const hRec = pocketParseCreditRecords(recBody)
  const gRec = parseCreditRecords(recBody)
  assert.equal(gRec.items[0].belongPath, hRec.items[0].belongPath)
  assert.equal(gRec.items[0].rejectReason, hRec.items[0].rejectReason)

  const detailBody = JSON.stringify({
    code: '0',
    data: {
      id: 5001, formId: 101, status: -1, name: '省赛一等奖', categoryName: '竞赛成果类', formName: '学科竞赛获奖',
      createdAt: '2026-11-01 10:00:00', semName: '2026-2027第一学期',
      formOpt: [
        { id: 1, type: 3, name: '获奖等级', value: '省级一等奖', credit: '5', attachInfo: [{ id: 9, name: '证书.pdf' }] },
        { id: 2, type: 6, name: '获奖日期', value: '', timeRange: [Date.parse('2026-10-15T00:00:00+08:00') / 1000] },
      ],
      auditList: [{ stepName: '初审', auditorName: '张老师', statusName: '已驳回', reason: '缺少盖章' }],
    },
  })
  const hDet = pocketParseCreditRecordDetail(detailBody)
  const gDet = parseCreditRecordDetail(detailBody)
  assert.ok(gDet)
  assert.equal(gDet.status, 'Rejected')
  assert.equal(gDet.belongPath, hDet.belongPath)
  assert.equal(gDet.fields[0].valueText, hDet.fields[0].valueText)
  assert.equal(gDet.fields[0].attachments[0].name, hDet.fields[0].attachments[0].name)
  assert.equal(gDet.fields[1].valueText, hDet.fields[1].valueText)
  assert.equal(gDet.auditSteps[0].auditorName, hDet.auditSteps[0].auditorName)
  assert.equal(gDet.auditSteps[0].reason, hDet.auditSteps[0].reason)
})
