# task-7 学习通原生登录协议层移植（biz-verify）

- 时间：2026-12-15 19:45–20:10 CST
- 基线：`3856f4f Record user requirement: use Nishi logo on the login screen`（`dot/harmony-parity`）
- 写范围：`harmony/entry/src/main/ets/features/study/**`、`harmony/tests/study/**`、`.qa/biz/**`
- 未 commit / 未 push；未改 `TeachingLoginScreen.ets`、`pages/Index.ets`、UI。
- **没有使用真实学习通账号，也没有向学习通发起任何登录/通知/课表 HTTP 请求。所有单测都是合成 XuexitongWire。**
  仅做了非敏感 DNS 解析（`xuexitong-dns.txt`：三个域名 CNAME → aichaoxing.com 的 IP；不代表接口可达或可用）。

## 1. 新增文件

| 文件 | 行数 | 作用 |
| --- | ---: | --- |
| `harmony/entry/src/main/ets/features/study/XuexitongClient.ts` | 809 | 纯逻辑协议层：端点常量、请求/回复模型、cookie jar、登录、通知、课表、全学期合并、错误分类、`xuexitongHelp` |
| `harmony/entry/src/main/ets/features/study/XuexitongNative.ets` | 100 | ArkTS 原生适配：`XuexitongHttps implements XuexitongWire`（rcp、system TLS、autoRedirect）、`XuexitongAes implements XuexitongCipher`（cryptoFramework AES128|CBC|PKCS7，key==iv） |
| `harmony/tests/study/xuexitong-client.test.mjs` | 225 | 11 条合成单测，见 §4 |
| `harmony/entry/src/main/ets/features/study/XuexitongNoticeAdapter.ets` | 69 | 可选接入 adapter：`XuexitongNotice -> AcademicData/AcademicRecord`（NoticeCenter.loadNotices 可用） |
| `harmony/tests/study/xuexitong-notice-adapter.test.mjs` | 39 | 2 条 adapter 合成单测 |

## 2. 与 iOS/Android 的同端点、同字段、同解析

读的参考：`ios/NishiCore/Sources/NishiCore/Networking/XuexitongClient.swift`、`XuexitongModels.swift`、`XuexitongReliabilityTests.swift`、`Crypto/NishiCrypto.swift`（XuexitongCrypto）、`Parsers/NoticeParsers.swift`、`ios/NishiApp/Features/Auth/FeatureStore.swift`（syncXuexitong）；`app/.../xuexitong/XuexitongApi.kt`、`XuexitongRepository.kt`、`XuexitongCrypto.kt`、`XuexitongCookieJar.kt`。

| 项 | iOS（源） | Harmony 实现 |
| --- | --- | --- |
| 登录 | `POST https://passport2.chaoxing.com/fanyalogin` | `XuexitongClient.login` 同 |
| 登录表单字段/顺序 | `fid=-1, uname=<enc>, password=<enc>, refer=https%3A%2F%2Fi.chaoxing.com, t=true, forbidotherlogin=0, validate=, doubleFactorLogin=0, independentId=0`，form-urlencoded（`FormEncoding` 仅 unreserved） | `xuexitongFormEncode` 同序同值；`refer` 的百分号会被再编码成 `%253A…`（与 Swift FormEncoding/Android FormBody 一致），单测锁死完整 body |
| 登录字段加密 | `XuexitongCrypto.encrypt`: AES-128-CBC/PKCS7, key==iv==`u2oh6Vu^HWe4_AES`, Base64 | `XuexitongAes.encrypt`：`createSymKeyGenerator('AES128').convertKey` → `createCipher('AES128|CBC|PKCS7')` → `IvParamsSpec algName:'IvParamsSpec'` → Base64；单测静态断言这些 API 名/key 16 字节。Node crypto 参考向量：`2026999999` → `CG8Ncx++Onf2LKeneXJ1Nw==`（仅测试算法预期，不含真实账号） |
| 登录结果 | 2xx → JSON；`status==true` 成功；`status==false` 的 `msg2`；非 JSON 且 `<` 开头 → “安全验证” | 2xx → JSON；只 `status===true` 才 resolve；`msg2` 含 验证码/安全验证/人机验证/滑块 → `XUEXITONG_CAPTCHA`；否则 `XUEXITONG_LOGIN_FAILED`；HTML 响应 → `XUEXITONG_CAPTCHA`；非 JSON → `XUEXITONG_RESPONSE` |
| 通知 | `POST notice.chaoxing.com/pc/notice/getNoticeList`，Referer `.../pc/notice/myNotice`；15 个字段（type/notice_type/lastValue/sort/folderUUID/kw/startTime/endTime/gKw/gName/year/tag/fidsCode/filterSenderPuids/filterTags） | `fetchNotices(maxPages=2)` 逐字段同序；`lastValue=[lastGetId]` 翻页；`lastPage||next空||list空||visited next` 停；按 id 去重 |
| 通知解析 | `parseNotice`: `idCode,uuid,id,noticeId,noticeid,notice_id,noticeID` 首个；无则 `sha256Prefix(title|timeText|sender)`；`stripHtml`；`timeMillis`；`isread`（bool/number/string）；`category`；`deadline`；`attachment`att_web/att_clouddisk | 同：`xuexitongParseNotice`；SHA-256 前缀已用 Node crypto 对 `abc`/空串验证；`xuexitongStripHtml/Classify/ExtractDeadline/ParseTime/ParseWeeks/CompressWeeks` 独立导出，单测覆盖 |
| 课表 | `POST kb.chaoxing.com/pc/curriculum/getMyLessons`，Referer `.../pc/curriculum/index`；只有 week 非 nil 时才传 `week`；`result==1`；`data.curriculum`/`lessonArray`；`schoolYear/semester/userName/className(class_name 回退)/firstWeekDate(firstWeekDateReal)/currentWeek(realCurrentWeek)/maxWeek(默认20)/lessonTimeConfigArray 正则/lesson weeks/day/begin/length/name 回退` | `fetchSchedule(week?)` 同；`parseSectionTimes` 同（跳过不匹配项，period 用原 index+1）；`parseLesson` 同；单测覆盖 |
| 全学期 | `fullSchedule`：初始无 week；1...min(max(1,maxWeek),30)；`week==currentWeek` 复用 initial 不发请求；连续 4 个空周 break；按 `lessonId|name|day|begin|length|place|teacher` 合并 weeks 并加当前 week；按 day/start/id 排序 | `fetchFullSchedule()` 同（不返回 `CachedSchedule`，返回本文件的 `XuexitongFullSchedule` / `XuexitongBlock`，字段同；接入时再映射） |
| Cookie | `MemoryCookieStore`: domain（. 前缀通配）/hostOnly/path 边界/secure/expires/max-age/deleteMe/dump/load；`RedirectCookieDelegate` 处理每跳 | `XuexitongCookieJar.dispose`: 同语义（`header(url, now)`, `absorb(setCookies, url, now)`, `dump`, `load`, `clear`）；单测覆盖跨子域 `.chaoxing.com`、host-only、path、HttpOnly/Secure、过期/删除/dump重载 |
| 错误分类 | `readPayload`: 401→session expired；429→rate？iOS 将 429 → server “访问频繁”；5xx → server 明确不是过期；200 `<html>登录`→session expired；200 `维护`→server | 同：`XUEXITONG_SESSION_EXPIRED` / `XUEXITONG_RATE_LIMITED` / `XUEXITONG_SERVICE` / `XUEXITONG_RESPONSE`；`xuexitongFailureKind`、`xuexitongHelp` 给 UI 用 |

**明确未移植（保留差异，不声称 parity）**
- iOS `NoticeExtract`/`NoticeMerge`/`TaskItem` 的任务归并、`CourseChanges` 提取；本次只做 protocol layer，未做学习通 UI 视图模型。
- iOS 的 `URLSession` 重定向回调 `RedirectCookieDelegate` 会把每一跳的 `Set-Cookie` 写回并在下一跳带上 cookie；Harmony 的 `XuexitongHttps` 用 `rcp autoRedirect:true`，当前只能从最终 `response.headers/cookies` 吸收 cookie，**未验证**是否能捕获重定向中间节点 cookie（登录接口正常 JSON 200 不涉及；要真实验证）。`effectiveUrl` 被用作 `finalUrl` 以保留 “host 含 passport → session expired” 判断。
- iOS `MemoryCookieStore` 的完整属性（sameSite 等）未做；本 jar 200 上限、不做跨进程的 AssetStore 持久化（当前只在内存；`dump/load` 可由未来 storage 接入）。
- `XuexitongNative.ets` 只做了静态 syntax strip 检查；**没有在 SDK/模拟器构建运行过**（不占模拟器；需 lead 下一轮官方构建编译）。`cryptoFramework` 的 API 名是按 SDK d.ts 写的，未真机过。

## 3. 错误分类码（可给未来 UI `xuexitongHelp`）

`XUEXITONG_INVALID_INPUT` / `XUEXITONG_NETWORK` / `XUEXITONG_LOGIN_FAILED` / `XUEXITONG_CAPTCHA` / `XUEXITONG_SESSION_EXPIRED` / `XUEXITONG_RATE_LIMITED` / `XUEXITONG_SERVICE` / `XUEXITONG_RESPONSE`。
- 网络：wire 抛出（除已分类 Error）→ `XUEXITONG_NETWORK`。
- 密码：JSON `status:false` 且 msg 无验证码 → `XUEXITONG_LOGIN_FAILED`。
- 验证码：登录响应 `<html...安全验证>` 或 msg2 含验证码 → `XUEXITONG_CAPTCHA`。
- 会话过期：HTTP 401、200 HTML 含登录/fanyalogin、finalUrl host 含 passport → `XUEXITONG_SESSION_EXPIRED`。
- **不会把 429/5xx 当会话过期**（`XuexitongReliabilityTests.swift` 的回归语义已在 `readPayload` 单测里复现）。

## 4. 测试

`cd harmony && node --test tests/study/xuexitong-client.test.mjs tests/study/xuexitong-notice-adapter.test.mjs` → **13 tests / 13 pass / 0 fail**（11 client + 2 adapter；输出 `.qa/biz/task7-xxt-test-output.txt`）。
`cd harmony && node scripts/check.mjs` 最新（task-6 收尾之后）：**312 tests / 312 pass / 0 fail**（`.qa/biz/task7-full-check-output.txt`）。此前 task-6 改写 welcome 中途曾 309/308/1 fail（`tests/welcome/login-binding.test.mjs:12`，与 task-7 无关）已随 task-6 修复消失。

覆盖：
1. login endpoint/字段顺序/加密后不出现明文、fake cipher 调用精确
2. form encoding RFC3986 unreserved/upper hex（含中文）
3. login failed/empty msg/captcha(json)/captcha(html)/network/invalid input/non-JSON 各自分类，不 echo creds；failureKind
4. `readXuexitongPayload`: 429 / 502 / 200维护 → service；401 / 200登录 / passport finalUrl → session-expired；JSON 保留
5. CookieJar cross-subdomain Domain / hostOnly / path boundary / Secure / expiry / Max-Age=0 / deleteMe / dump-load / invalid
6. login cookie -> 下一请求 Cookie 头带 route
7. fetchNotices 15 字段顺序、lastValue=cursor 翻页、去重、strip/时间/分类
8. 附件 att_web、deadline、fallback sha256 id、session/结构错误
9. fetchSchedule body（week=2 才有）、curriculum 解析、sectionTimes、周次解析/回退、bad result
10. native adaptor statics（AES128|CBC|PKCS7 / autoRedirect / UA / no console）
11. fetchFullSchedule 周次合并 + currentWeek 复用 + 空周 break + 排序

未真实验证（必须如实）：真实学习通账号登录成功；真实 notice/schedule 响应；真实 `XuexitongAes` 在 cryptoFramework 上是否算出与 Node 参考向量相同的值；真实 RCP 的 cookie/redirect 行为。**无任何“真实学习通登录通过”的声明。**

## 5. 接入评估（adapter 已落盘；UI hook 未做，留给 lead / 下一轮）

现有鸿蒙：`NoticeCenter.ets` 的 `loadNotices?: () => Promise<AcademicData>` 已存在但 `Index.ets` 的 `NoticeCenter({...})` 两处（356-361、547-552）均未传；`nishiXuexitongConnected`/`nishiXuexitongIdentity` 也从未被写；`StudyPage` 的 `loadAcademic?` 同。故**现在没有任何学习通数据源接入**（仍显示「当前版本暂未接通学习通通知」）。
建议的 UI 接入（不属本 task 的写范围，未改）：
1. 新建 `XuexitongSessionStore`（建议 AssetStore alias `nishi.xuexitong.session.v1`，字段 account/cookies only；不要存密码明文；iOS keychain只存手机号，cookie 存 `AppEnvironment`）。`XuexitongClient.cookies()/seedCookies()` 可序列化 jar。
2. `Index.ets` 传入 `loadNotices: async () => xuexitongNoticesToAcademicData(await client.fetchNotices(2))`；需要在某处创建并保持 `XuexitongClient(new XuexitongHttps(), new XuexitongAes(), jar)`，并把 `nishiXuexitongConnected=true` 仅当 `login` resolve。
3. **已落盘** `XuexitongNoticeAdapter.ets`（69 行，2 条测试）：`xuexitongNoticeRecord(notice): AcademicRecord`、`xuexitongNoticeData(notices, received): AcademicData`、`loadXuexitongNotices(client, maxPages)`。映射：key=`id:`+id、title（空→类别词）、detail=content、owner=sender、time=timeText、publishedAt=timeMillis、unread=serverUnread、category 中文（HOMEWORK→作业等，供 NoticeCenter.category() 识别）、course（课程名称/《》）、attachment、taskKind/group（`taskrefId` → `work:id:...`，否则 course/notice）。**UI 尚未调用它**；具体 Index 建议 diff 见 `.qa/biz/xuexitong-index-diff.md`。
4. `StudyPage`/`StudyStore` 的课表接入还缺：`XuexitongFullSchedule` → `ScheduleData/Course`（weeks→weeks，startPeriod→first, endPeriod→last，teacher/place），再 `commitSchedule`。未做。
5. 登录 UI/账号输入：`TeachingLoginScreen.ets` 禁止本 task 改动（ui-parity 正在 task-6）。应把 `TeachingLoginScreen` 的「学习通」tab 接到 `XuexitongClient.login`，替代当前「当前鸿蒙版暂未接通学习通」占位文案 —— 需要 lead 协调。

## 6. DNS 非敏感探测

`Resolve-DnsName passport2.chaoxing.com / notice.chaoxing.com / kb.chaoxing.com`：均有 CNAME，A 记录为 `45.113.20.*` 段（aichaoxing.com）。只证明 DNS 可解析，**不代表**网络可达/证书/接口可用（未发起 HTTP）。
