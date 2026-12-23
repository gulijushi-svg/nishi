// Rollout switch, shadow parity, nishi_primary, fallback and instant rollback tests
// across all HarmonyOS NishiLang domains. Synthetic fixtures only, no IO.
import { strict as assert } from 'node:assert'
import { after, beforeEach, test } from 'node:test'
import { root, useHostKits } from '../integration/host-kits.mjs'

const hooks = useHostKits({})
const { NishiRollout } = await import(new URL('core/NishiRollout.ts', root))
const {
  electricityAccountNormalize,
  electricityParse
} = await import(new URL('features/services/ElectricityClient.ts', root))
const {
  xuexitongCategoryLabel,
  xuexitongClassify,
  xuexitongExtractDeadline,
  xuexitongParseTime,
  xuexitongStripHtml
} = await import(new URL('features/study/XuexitongClient.ts', root))
const {
  extractWaybill,
  parsePickupNotification
} = await import(new URL('features/services/PickupParcel.ts', root))
const {
  PickupPlatformError,
  isCompleteWaybill,
  isSfWaybill,
  pickupPlatformLabel,
  usablePickupCode
} = await import(new URL('features/services/pickup/PickupModels.ts', root))
const {
  sfBuildLocalIdentityCode
} = await import(new URL('features/services/pickup/PickupSfClient.ts', root))
const {
  pddParseIdentity,
  pddParsePickup,
  pddSanitizeError
} = await import(new URL('features/services/pickup/PickupPddClient.ts', root))
const {
  POCKET_SCHOOL_NAME,
  PocketActivity,
  PocketError,
  filterPocketCreditCategories,
  pocketAcademicStudentId,
  pocketActivitiesOnDay,
  pocketCountdownText,
  pocketCreditLabel,
  pocketCreditTabs,
  pocketDigUsername,
  pocketEnsureOk,
  pocketExtractOauth,
  pocketIsPhone,
  pocketIsTrustedWebUrl,
  pocketMarkedDays,
  pocketMatchSchool,
  pocketMergeSchoolCodes,
  pocketParseActivities,
  pocketParseActivityDetail,
  pocketParseCreditCategories,
  pocketParseCreditOverview,
  pocketParseCreditRecordDetail,
  pocketParseCreditRecords,
  pocketParseLegacySchoolCodes,
  pocketParseSchoolList,
  pocketPlainText,
  pocketScan,
  pocketSharedActivity
} = await import(new URL('features/pocket/PocketProtocol.ts', root))
const { parseClassrooms } = await import(new URL('generated/NishiClassroom.ts', root))
hooks.deregister()

const ALL_DOMAINS = ['electricity', 'classroom', 'xuexitong', 'pickup', 'pocket', 'credit']
const INITIAL_MODES = ALL_DOMAINS.map((domain) => [domain, NishiRollout.modeOf(domain)])
const FIXED_AT = 1766000000123

function assertPayloadFreeStats(stats) {
  assert.deepEqual(
    Object.keys(stats).sort(),
    ['invocations', 'matches', 'mismatches', 'shadowErrors']
  )
  for (const key of Object.keys(stats)) {
    assert.equal(typeof stats[key], 'number')
  }
}

beforeEach(() => {
  NishiRollout.setAll('shadow')
  NishiRollout.resetStats()
})

after(() => {
  NishiRollout.setAll('nishi_primary')
  NishiRollout.resetStats()
})

test('NishiRollout defaults, payload-free stats, mismatch/error tracking, fallback, and instant rollback', () => {
  for (const [domain, mode] of INITIAL_MODES) {
    assert.equal(mode, 'nishi_primary', domain)
  }
  for (const domain of ALL_DOMAINS) {
    assert.equal(NishiRollout.modeOf(domain), 'shadow', domain)
    const s = NishiRollout.statsOf(domain)
    assertPayloadFreeStats(s)
    assert.deepEqual([s.invocations, s.matches, s.mismatches, s.shadowErrors], [0, 0, 0, 0])
  }

  // Synthetic mismatch in shadow mode: still returns native result, records mismatch only (no payload).
  const mismatchOut = NishiRollout.execute(
    'electricity',
    () => 'native-secret-2026001',
    () => 'generated-other',
    (a, b) => a === b
  )
  assert.equal(mismatchOut, 'native-secret-2026001')
  const afterMismatch = NishiRollout.statsOf('electricity')
  assertPayloadFreeStats(afterMismatch)
  assert.deepEqual(
    [afterMismatch.invocations, afterMismatch.matches, afterMismatch.mismatches, afterMismatch.shadowErrors],
    [1, 0, 1, 0]
  )
  assert.equal(JSON.stringify(afterMismatch).includes('2026001'), false)

  // Synthetic shadow throw: still returns native result and increments shadowErrors.
  const shadowErrOut = NishiRollout.execute(
    'electricity',
    () => 'native-ok',
    () => { throw new Error('synthetic shadow boom') },
    (a, b) => a === b
  )
  assert.equal(shadowErrOut, 'native-ok')
  const afterErr = NishiRollout.statsOf('electricity')
  assert.deepEqual(
    [afterErr.invocations, afterErr.matches, afterErr.mismatches, afterErr.shadowErrors],
    [2, 0, 1, 1]
  )

  // Synthetic throw in nishi_primary: falls back safely to native and increments shadowErrors.
  NishiRollout.setMode('electricity', 'nishi_primary')
  const fallbackOut = NishiRollout.execute(
    'electricity',
    () => 'native-fallback',
    () => { throw new Error('synthetic primary boom') },
    (a, b) => a === b
  )
  assert.equal(fallbackOut, 'native-fallback')
  assert.equal(NishiRollout.statsOf('electricity').shadowErrors, 2)

  // Instant rollback flips every domain to native_only and resets stats.
  NishiRollout.resetAll()
  for (const domain of ALL_DOMAINS) {
    assert.equal(NishiRollout.modeOf(domain), 'native_only', domain)
    const s = NishiRollout.statsOf(domain)
    assert.deepEqual([s.invocations, s.matches, s.mismatches, s.shadowErrors], [0, 0, 0, 0])
  }

  let genRan = false
  const nativeOnlyOut = NishiRollout.execute(
    'electricity',
    () => 'only-native',
    () => { genRan = true; return 'gen' },
    (a, b) => a === b
  )
  assert.equal(nativeOnlyOut, 'only-native')
  assert.equal(genRan, false)
  assert.equal(NishiRollout.statsOf('electricity').invocations, 0)
})

test('electricity domain parity across native_only, shadow, nishi_primary, and rollback', () => {
  const payloads = [
    JSON.stringify({
      body: JSON.stringify({
        roomlist: [
          {
            roomfullname: '东1-101',
            roomverify: 'v1',
            detaillist: [
              { businesstype: '0', devicename: '空调', use: '999', odd: '999', status: '1' },
              { businesstype: '0', devicename: '电表', use: '12.5', odd: '33.25', status: '1' }
            ]
          },
          {
            roomnum: 'B202',
            roomverify: 'v2',
            modlist: [{ businessType: '0', deviceName: '照明', todayUse: '2.5', remaining: '8', status: 0 }]
          }
        ]
      })
    }),
    JSON.stringify({ body: JSON.stringify({ roomlist: [] }) }),
    JSON.stringify({ existflag: '0' }),
    JSON.stringify({ message: '学号不存在', body: '' }),
    'not-json',
    JSON.stringify({ foo: 'bar' })
  ]
  const accounts = [' 2026001 ', '123', 'abc1234', '']

  const run = () => ({
    accounts: accounts.map(a => electricityAccountNormalize(a)),
    parsed: payloads.map(raw => {
      const r = electricityParse(raw, FIXED_AT)
      return {
        kind: r.kind,
        fetchedAt: r.snapshot?.fetchedAt ?? 0,
        rooms: (r.snapshot?.rooms ?? []).map(rm => ({
          roomName: rm.roomName,
          usedKwh: rm.usedKwh,
          remainingKwh: rm.remainingKwh,
          isPoweredOn: rm.isPoweredOn,
          roomVerify: rm.roomVerify
        }))
      }
    })
  })

  NishiRollout.setMode('electricity', 'native_only')
  const nativeOut = run()
  assert.equal(NishiRollout.statsOf('electricity').invocations, 0)

  NishiRollout.setMode('electricity', 'shadow')
  const shadowOut = run()
  assert.deepEqual(shadowOut, nativeOut)
  const stats = NishiRollout.statsOf('electricity')
  assertPayloadFreeStats(stats)
  assert.equal(stats.invocations, accounts.length + payloads.length)
  assert.equal(stats.matches, stats.invocations)
  assert.equal(stats.mismatches, 0)
  assert.equal(stats.shadowErrors, 0)

  NishiRollout.setMode('electricity', 'nishi_primary')
  const primaryOut = run()
  assert.deepEqual(primaryOut, nativeOut)
  assert.equal(NishiRollout.statsOf('electricity').shadowErrors, 0)

  NishiRollout.resetAll()
  assert.equal(NishiRollout.modeOf('electricity'), 'native_only')
  assert.deepEqual(run(), nativeOut)
})

test('xuexitong domain parity across native_only, shadow, nishi_primary, and rollback', () => {
  const ref = Date.parse('2026-10-22T20:00:00+08:00')
  const htmls = [
    '',
    '<p>课程名称：软件工程</p><p>作业名称：第三章<br>请于本周五前提交</p>',
    '<div>a&nbsp;b &lt;c&gt; &amp; &#65;<script>alert(1)</script></div>'
  ]
  const pairs = [
    ['作业:《软件工程》第三章', '结束时间：2026-11-01 23:00'],
    ['签到通知', '请打开学习通完成手势签到'],
    ['《软件工程》调课通知', '下周三的课程调整到本周六'],
    ['普通消息', '请同学们互相转告']
  ]
  const cats = ['HOMEWORK', 'SIGNIN', 'ANNOUNCEMENT', 'OTHER']
  const times = ['', '2026-10-22 17:15:24', '2026/10/22 17:15', '10-21 12:12', '10月21日 12:12', '12-25 10:00']

  const run = () => ({
    htmls: htmls.map(h => xuexitongStripHtml(h)),
    classes: pairs.map(([t, c]) => xuexitongClassify(t, c)),
    labels: cats.map(c => xuexitongCategoryLabel(c)),
    deadlines: pairs.map(([t, c]) => xuexitongExtractDeadline(t, c)),
    times: times.map(t => xuexitongParseTime(t, ref))
  })

  NishiRollout.setMode('xuexitong', 'native_only')
  const nativeOut = run()

  NishiRollout.setMode('xuexitong', 'shadow')
  const shadowOut = run()
  assert.deepEqual(shadowOut, nativeOut)
  const stats = NishiRollout.statsOf('xuexitong')
  assertPayloadFreeStats(stats)
  assert.ok(stats.invocations > 0)
  assert.equal(stats.matches, stats.invocations)
  assert.equal(stats.mismatches, 0)
  assert.equal(stats.shadowErrors, 0)

  NishiRollout.setMode('xuexitong', 'nishi_primary')
  const primaryOut = run()
  assert.deepEqual(primaryOut, nativeOut)
  // Android canonical rule activates under nishi_primary: date-only string returns 0.
  assert.equal(xuexitongParseTime('2026-10-22', ref), 0)

  NishiRollout.resetAll()
  assert.equal(NishiRollout.modeOf('xuexitong'), 'native_only')
  assert.ok(xuexitongParseTime('2026-10-22', ref) > 0)
})

test('pickup domain parity across native_only, shadow, nishi_primary, and rollback', () => {
  const now = 1850000000000
  const waybills = ['SF1234567890123', 'YT123456789012', '13800138000', '12345']
  const codes = ['0123', 'A-12-0304', '123456789', '***', '']
  const messages = [
    '【菜鸟驿站】张三 13900001111，圆通运单号yt123456789012，取件码为【5－1－1088】',
    '您的包裹已到妈妈驿站，请凭 A-12-0345 取件',
    '验证码123456，取件码 1111'
  ]
  const pddErrors = [
    ['手机号 13800138000 发码过频', '40012'],
    ['操作过于频繁，请稍后再试', '54001']
  ]
  const pddPickups = [
    { status_type: 400, pick_code: '取件码：A-05-0432' },
    { status_type: 500, pick_code: '1111' },
    { status_type: 200, status_type_desc: '待签收' }
  ]
  const validPddIdentity = { identification_code: 'DD-SAMPLE-01', expire_mills: 603000 }
  const invalidPddIdentity = { identification_code: 'DD-****-01', expire_mills: 603000 }

  const run = () => {
    let invalidThrew = false
    try {
      pddParseIdentity(invalidPddIdentity, now)
    } catch (err) {
      invalidThrew = err instanceof PickupPlatformError && err.kind === 'parse_failed'
    }
    const id = pddParseIdentity(validPddIdentity, now)
    return {
      complete: waybills.map(w => isCompleteWaybill(w)),
      sf: waybills.map(w => isSfWaybill(w)),
      usable: codes.map(c => usablePickupCode(c)),
      labels: ['sf', 'taobao', 'pdd'].map(p => pickupPlatformLabel(p)),
      waybillExtract: messages.map(m => extractWaybill(m)),
      notif: messages.map(m => {
        const p = parsePickupNotification(m, now)
        return p === undefined ? null : {
          code: p.code, carrier: p.carrier, station: p.station,
          trackingNo: p.trackingNo, receivedAt: p.receivedAt, status: p.status
        }
      }),
      sfId: sfBuildLocalIdentityCode(1640010000 + 150610521, '2853414300'),
      pddErr: pddErrors.map(([m, c]) => pddSanitizeError(m, c)),
      pddId: { platform: id.platform, type: id.type, content: id.content, expireAt: id.expireAt },
      invalidThrew,
      pddPickups: pddPickups.map(p => {
        const parsed = pddParsePickup(p)
        return { status: parsed.status, code: parsed.code }
      })
    }
  }

  NishiRollout.setMode('pickup', 'native_only')
  const nativeOut = run()
  assert.equal(nativeOut.invalidThrew, true)

  NishiRollout.setMode('pickup', 'shadow')
  const shadowOut = run()
  assert.deepEqual(shadowOut, nativeOut)
  const stats = NishiRollout.statsOf('pickup')
  assertPayloadFreeStats(stats)
  assert.ok(stats.invocations > 0)
  assert.equal(stats.matches, stats.invocations)
  assert.equal(stats.mismatches, 0)
  assert.equal(stats.shadowErrors, 0)

  NishiRollout.setMode('pickup', 'nishi_primary')
  const primaryOut = run()
  assert.deepEqual(primaryOut, nativeOut)
  assert.equal(NishiRollout.statsOf('pickup').shadowErrors, 0)

  NishiRollout.resetAll()
  assert.equal(NishiRollout.modeOf('pickup'), 'native_only')
  assert.deepEqual(run(), nativeOut)
})

test('pocket and credit domains parity across native_only, shadow, nishi_primary, and rollback', () => {
  const schoolsBody = JSON.stringify({
    code: '0',
    data: { list: [{ id: '1001', name: POCKET_SCHOOL_NAME }, { id: '2', name: '别校' }] }
  })
  const codesBody = JSON.stringify([{ name: POCKET_SCHOOL_NAME, school: 'ZZNU' }])
  const oauthBody = JSON.stringify({ content: { oauth_token: 'tok', oauth_token_secret: 'sec' } })
  const userBody = JSON.stringify({ code: 0, data: { username: 'u1' } })
  const actBody = JSON.stringify({
    code: '0',
    data: {
      pageInfo: { count: 1, page: 1, total: 1 },
      list: [{ id: 12, name: '活动A', address: 'A', startTime: '2026-10-01 09:00:00', endTime: '2026-10-01 11:00:00' }]
    }
  })
  const detailBody = JSON.stringify({
    code: '0',
    data: {
      baseInfo: {
        id: 66, name: '志愿服务', logo: 'https://img.pocketuni.net//a.png',
        description: '<p>介绍</p><img src="https://img.pocketuni.net//b.jpg">',
        contact: '团委老师', contactPhone: '0371-12345678', puAmount: '0.00',
        startTime: '2026-10-01 09:00:00', endTime: '2026-10-01 11:30:00',
        signType: 2, signPlace: '教学楼', signRadius: 50, needSignOut: true,
        joinStartTime: '2026-09-29 08:00:00', joinEndTime: '2026-10-01 08:00:00',
        joinUserCount: 4, allowUserCount: 4
      },
      joinInfo: { event: 'join' },
      evaluateInfo: { averageStar: '4.8' }
    }
  })
  const now = Date.parse('2026-09-30T01:00:00Z')
  const calItem = new PocketActivity()
  calItem.id = 1; calItem.name = '早活动'; calItem.startTime = '2026-09-08 09:00:00'

  const infoBody = JSON.stringify({
    code: '0',
    data: { creditName: '素拓学分', laborCreditName: '劳动学分', laborNameShort: '劳动', realname: '张三', username: '2026001' }
  })
  const modBody = JSON.stringify({
    code: '0',
    data: { list: [{ short: 'labor', status: 1 }, { short: 'young_marx', status: 1 }] }
  })
  const catsBody = JSON.stringify({
    code: '0',
    data: {
      list: [
        { id: 1, name: '竞赛成果类', formList: [{ id: 101, name: '学科竞赛获奖', title: '省级' }] },
        { id: 2, name: '技能培训类', children: [{ id: 21, name: '学生工作', formList: [{ id: 102, name: '团学履历' }] }] }
      ]
    }
  })
  const recBody = JSON.stringify({
    code: '0',
    data: {
      pageInfo: { count: 1, page: 1, total: 1 },
      list: [{
        id: 5001, formId: 101, name: '省赛一等奖', categoryName: '竞赛成果类', formName: '学科竞赛获奖',
        puType: 0, createdAt: '2026-11-01 10:00:00', auditor: '张老师', deleteReason: '缺少盖章',
        credit: '5', semName: '2026-2027第一学期', limitStr: '每学期限一次'
      }]
    }
  })
  const creditDetailBody = JSON.stringify({
    code: '0',
    data: {
      id: 5001, formId: 101, status: -1, name: '省赛一等奖', categoryName: '竞赛成果类', formName: '学科竞赛获奖',
      createdAt: '2026-11-01 10:00:00', semName: '2026-2027第一学期',
      formOpt: [
        { id: 1, type: 3, name: '获奖等级', value: '省级一等奖', credit: '5', attachInfo: [{ id: 9, name: '证书.pdf' }] },
        { id: 2, type: 6, name: '获奖日期', value: '', timeRange: [Date.parse('2026-10-15T00:00:00+08:00') / 1000] }
      ],
      auditList: [{ stepName: '初审', auditorName: '张老师', statusName: '已驳回', reason: '缺少盖章' }]
    }
  })

  const runPocket = () => {
    let authKind = ''
    try {
      pocketEnsureOk('{"code":"401","message":"Please Login"}')
    } catch (err) {
      if (err instanceof PocketError) authKind = err.kind
    }
    const mergedSchools = pocketMergeSchoolCodes(pocketParseSchoolList(schoolsBody), pocketParseLegacySchoolCodes(codesBody))
    const detail = pocketParseActivityDetail(detailBody, now)
    const scan = pocketScan('xyhui://user/42/1766000000/%E5%BC%A0%E4%B8%89')
    return {
      isPhone: [pocketIsPhone('13800138000'), pocketIsPhone('2026001')],
      sid: pocketAcademicStudentId('13800138000', ' 2026002 '),
      authKind,
      matchedId: pocketMatchSchool(mergedSchools)?.id ?? '',
      oauth: pocketExtractOauth(oauthBody),
      username: pocketDigUsername(userBody),
      acts: pocketParseActivities(actBody).items.map(a => [a.id, a.name]),
      plain: pocketPlainText('<p>a</p><br>b'),
      countdown: pocketCountdownText(Date.parse('2026-10-02T10:05:09+08:00'), Date.parse('2026-10-01T09:00:00+08:00')),
      detail: { id: detail.id, actionLabel: detail.actionLabel, duration: detail.duration, pics: detail.pictures },
      trusted: [pocketIsTrustedWebUrl('https://mobile.pocketuni.net/applyNew/#/'), pocketIsTrustedWebUrl('https://example.invalid/')],
      scan: [scan.kind, scan.uid, scan.timestamp, scan.name],
      shared: pocketSharedActivity('分享 https://h5.pocketuni.net/#/share/activityDetail?activityId=75。'),
      marked: Array.from(pocketMarkedDays([calItem], 2026, 9)),
      onDay: pocketActivitiesOnDay([calItem], 2026, 9, 8).map(a => a.id)
    }
  }

  const runCredit = () => {
    const ov = pocketParseCreditOverview(infoBody, modBody)
    const cats = pocketParseCreditCategories(catsBody)
    const filtered = filterPocketCreditCategories(cats, '团学')
    const recs = pocketParseCreditRecords(recBody)
    const det = pocketParseCreditRecordDetail(creditDetailBody)
    return {
      tabs: pocketCreditTabs(ov).map(t => [t.code, t.title]),
      labels: [0, 1, 2, 3].map(t => pocketCreditLabel(ov, t)),
      catCount: cats.length,
      filteredId: filtered[0].children[0].forms[0].id,
      recPath: recs.items[0].belongPath,
      detStatus: [det.statusCode, det.statusLabel, det.belongPath, det.fields[0].valueText, det.auditSteps[0].auditorName]
    }
  }

  NishiRollout.setAll('native_only')
  const nativePocket = runPocket()
  const nativeCredit = runCredit()

  NishiRollout.setAll('shadow')
  assert.deepEqual(runPocket(), nativePocket)
  assert.deepEqual(runCredit(), nativeCredit)

  for (const domain of ['pocket', 'credit']) {
    const stats = NishiRollout.statsOf(domain)
    assertPayloadFreeStats(stats)
    assert.ok(stats.invocations > 0, domain)
    assert.equal(stats.matches, stats.invocations, domain)
    assert.equal(stats.mismatches, 0, domain)
    assert.equal(stats.shadowErrors, 0, domain)
  }

  NishiRollout.setAll('nishi_primary')
  assert.deepEqual(runPocket(), nativePocket)
  assert.deepEqual(runCredit(), nativeCredit)
  // Strict Android 4-host trusted URL rule activates under nishi_primary.
  assert.equal(pocketIsTrustedWebUrl('https://other.pocketuni.net/'), false)
  assert.equal(pocketIsTrustedWebUrl('https://class.pocketuni.net./'), false)

  NishiRollout.resetAll()
  assert.equal(NishiRollout.modeOf('pocket'), 'native_only')
  assert.equal(NishiRollout.modeOf('credit'), 'native_only')
  assert.equal(pocketIsTrustedWebUrl('https://other.pocketuni.net/'), true)
})

test('classroom domain rollout supports shadow, nishi_primary, and rollback via NishiClassroom', () => {
  const payload = JSON.stringify({
    items: [{ cdbh: 'A101', cdmc: '明科楼101', lh: '04', lhmc: '明科楼', lch: '1', zws: '60', cdlbmc: '多媒体' }]
  })
  const run = () => NishiRollout.execute(
    'classroom',
    () => parseClassrooms(payload).map(r => r.code),
    () => parseClassrooms(payload).map(r => r.code),
    (a, b) => a.length === b.length && a.every((v, i) => v === b[i])
  )

  NishiRollout.setMode('classroom', 'shadow')
  assert.deepEqual(run(), ['A101'])
  const s = NishiRollout.statsOf('classroom')
  assertPayloadFreeStats(s)
  assert.deepEqual([s.invocations, s.matches, s.mismatches, s.shadowErrors], [1, 1, 0, 0])

  NishiRollout.setMode('classroom', 'nishi_primary')
  assert.deepEqual(run(), ['A101'])

  NishiRollout.resetAll()
  assert.equal(NishiRollout.modeOf('classroom'), 'native_only')
})
