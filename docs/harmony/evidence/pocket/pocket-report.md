# task-9 PU 口袋 Pocket 协议层移植报告（biz-verify）

- 时间：2026-12-15 20:25–20:50 CST
- 基线：`3856f4f`（本地 dot/harmony-parity）；写范围：`harmony/entry/src/main/ets/features/pocket/PocketProtocol.ts`、`harmony/tests/pocket/**`、`.qa/biz/**`
- **未 commit；未发任何真实 HTTP；未使用真实账号。全部为合成 PocketWire 单测。**
- 读的参考：`ios/NishiCore/Sources/NishiCore/Networking/PocketClient.swift`（304–970 + helpers）、`PocketProtocol.swift`（1–500、1087–1150）、`PocketCreditProtocol.swift`（只核对范围，未移植）、`ios/NishiApp/Features/Pocket/*`；Android `data/pocket/PocketApi.kt`、`PocketProtocol.kt`（1–640）、`PocketRepository.kt`。

## 1. 新增文件

| 文件 | 行数 | 内容 |
| --- | ---: | --- |
| `harmony/entry/src/main/ets/features/pocket/PocketProtocol.ts` | 784 | 纯 TS 协议层（无 @kit 依赖）：身份/模型、错误分类、X-Sign 纯 AES、PocketClient(login/loginSms/sendVerifyCode/activities/activity)、内存 session store |
| `harmony/tests/pocket/pocket-protocol.test.mjs` | 164 | 10 条合成单测 → **10/10 pass** |

（同目录 `PocketPage.ets` 是 task-8 UI 的文件，本 task 未改/未碰；本文件与它没有 import 关系。）
未新增 UI .ets、未改 Index / Dashboard / Profile。

## 2. 已实现（与 iOS/Android 同端点、同字段、同解析）

### 常量 / 身份
- `POCKET_SCHOOL_NAME='郑州师范学院'`、`POCKET_USER_AGENT='client:Android version:7.1.39 Product:Pixel 6 OsVersion:12'`、`POCKET_DEVICE='app'`、`POCKET_LUT_BASE='https://apis.pocketuni.net/'`、`POCKET_LEGACY_BASE='https://pocketuni.net'`。
- `pocketIsPhone`（11位且首位1且全数字）、`pocketAcademicStudentId`（学习通手机号学号时让位教务账号）。
- **原版没有 Cookie**：登录成功 `data.token` 作为 `Authorization: Bearer <lutToken>:<goId>`，配合每次请求重新生成的 `X-Sign`。本实现同 iOS：无 cookie jar。

### 协议流程（PocketClient）
1. **学校解析** `resolveSchool()`：`GET https://apis.pocketuni.net/uc/school/list`（仅 User-Agent，无 X-Sign/Authorization）→ `pocketParseSchoolList`（`data.list[].id/name`，非空才要）→ 附带 `GET https://pocketuni.net/index.php?app=api&mod=Sitelist&act=getSchools`（`pocketParseLegacySchoolCodes` 支持数组或 `{content}`/`{data:{list}}`）→ `pocketMergeSchoolCodes`（code 只由 legacy codes 填）→ `pocketMatchSchool` 名字精确等于郑州师范学院；找不到 → 「学校列表里没有郑州师范学院，暂时无法登录」。
2. **login(account,password)**：
   - trim 校验『请填写 PU 口袋账号』『请输入 PU 口袋密码』。
   - 非手机号：`pocketLoginBody` = `{userName,password,sid,device}`（JSON）→ `POST /uc/user/login`。
   - 手机号：先 `POST /uc/active/phone` `{phone,sid}` → `pocketDigUsername`（data 对象或数组第1个的 `username|userName|user_name`）→ `pocketLoginBody` 手机版 = `{sid,device,phone,userName:resolved,password}`。
   - 请求头同 `lutRequest`：`User-Agent`、`Content-Type: application/json`、每次新 `X-Sign`；`Authorization: Bearer <lutToken>:<goId>` 仅 token 非空时（登录前不用带）。`uc/user/login` 后 `pocketApplyLogin`。
   - `pocketApplyLogin`：`data.mobileLogin.needCheck`（bool 或 '1'）→ 返回 `PocketSmsChallenge{phone,username,sid}` 且**不**写 token；否则写 `lutToken=data.token`、`goId=data.sid||schoolGoId`、`oldUserInfo.oauth_token/oauth_token_secret`、`baseUserInfo.{avatar.url,realname,id→uid,username→userName}`，缺失回退 `oldUserInfo.user_info.{uid,user_name,username}`；uid 空 →「登录成功但没有返回用户信息」；goId 空/0 →「登录成功但没有学校编号」。
   - 成功后 `fillLegacyOauth`：oauth token 空则 `POST https://pocketuni.net/index.php?app=api&mod=Sitelist&act=login`，头加 `X-Sign`，form `email/password/client=1`，`pocketExtractOauth` 正则出 token/secret（失败忽略）。
   - 成功 `storeRecord`（session/studentId/password 仅内存 + 可注入 store）；`snapshot()`→ loggedIn/studentId/realname/userName；`session().ready()` 与 iOS 同（lutToken/uid/schoolGoId/goId≠0）。
3. **短信挑战**：`loginSms(phone,code,username,sid,account,password)` → body 精确 `{device:'app',type:8,sid,userName,phone,code}`；再次 challenge→「需要再次短信验证」；成功可 fillLegacyOauth（若 account/password 非空）并 store。`sendVerifyCode(phone)` → `POST uc/active/verification/code {phone,codeType:0}`。`login` 返回 challenge 时存 `pendingSchool` 供 `loginSms` 复用。
4. **activities(page,title='')**：已登录（`session.ready()` else auth「登录已过期，请重新输入密码」）→ `POST apis/activity/list` `{page,limit:20}`，title 非空才加 `title` → `pocketParseActivities`：`data.list[]`→`PocketActivity{id,name,address,startTime,endTime,statusName,credit,puAmount,joinUserCount,allowUserCount}`（id=0 尝试 activityId，仍0丢弃；name空→'活动'）；`pageInfo.count/page/total` → `PocketPage`。
5. **activity(id)**：`POST apis/activity/info {id}` → `pocketParseActivityDetail` **核心子集**：id/name/address/times/status/credit/content(description vs content 取长、pocketPlainText)、actionLabel/actionEvent/actionEnabled（buttonInfo 支持数组或以 '0','1' 键的对象；collect/cancelCollect 识别；hasJoin/是否已签到、joinInfo.event=='join'→我要报名/报名未开始）、collected、ruleName、counts、needAudit、categoryName、levelName、signOutAddress、puAmount、signStart/OutTime、pictures=[] 等。`pocketButtonList`、`pocketFlag` 同源。

### 错误分类（PocketError）
- `PocketError.kind: 'message' | 'auth' | 'transient'`（`isAuth`/`isTransient` getter），`pocketFailureKind`；`pocketEnsureOk(body)`：
  - 非 JSON → `transient`『PU 口袋返回了无法识别的数据』
  - `code === '0'` → 成功 return
  - `code=401|message 含 登录已过期|(code=00001且message含认证)` → `auth`
  - 否则 `message`：`message||msg||请求失败（code）||PU 口袋暂时不可用`；401/Please Login →『登录已过期，请重新输入密码』
- `call()`：空 body：status401→auth，否则 transient『PU 口袋没有返回数据（status）』；status≥500 且非 JSON→transient『PU 口袋服务暂时不可用（status）』；wire throw→transient『网络不可用，请稍后再试』。
- `PocketClient.activities/activity` 未实现 iOS `authed()` 的自动重登重试：会话过期直接抛 auth，需 UI 重新输入密码（未做自动重试）。

### X-Sign（纯 TS，可离线算）
- 密钥：`POCKET_SIGN_KEY` = iOS `PocketSign.key` / Android `PocketSign.KEY` 16 bytes。
- 明文精确：`{"echo":"<echo>","client":"android","timestamp":"<epochSeconds>"}`（`pocketSignPlaintext`）。
- `pocketXSignWithIv(epoch,echo,iv[16])`：AES-128-CBC/PKCS7，`iv || ciphertext` 的 Base64（与 iOS `PocketSign.xSign`/Android 同）。内部为自写 AES-128（S-box、key expansion、CBC），**用 Node crypto 独立参考值断言一致**（iv=1..16, echo=echo, epoch=1766000000 的完整 Base64）；不是手写替代加密——是原算法纯 TS 复刻以便 Harmony 无环境也能调用。
- `PocketSigner` 接口：`fresh(): Promise<string>`。**真实随机 IV/echo/epoch 的 signer 未接到 cryptoFramework**（`PocketSign.fresh` 的随机 IV/UUID/Date.now 需在 native 层实现；本 task 没写 native .ets，task-8 可提供一个 16 随机字节 + echo 的实现调用 `pocketXSignWithIv`）。单测用假 signer 只验证请求带 X-Sign。
- 注意 `pocketText(boolean)` 采用 iOS 的 "1"/"0"；`pocketFlag` 接受 bool/1/'true'。

## 3. 测试（10/10 pass）

`cd harmony && node --test tests/pocket/pocket-protocol.test.mjs` → **10 tests / 10 pass / 0 fail**（`.qa/biz/task9-pocket-test-output.txt`）。
`cd harmony && node scripts/check.mjs` → **326 tests / 326 pass / 0 fail**（`.qa/biz/task9-full-check-output.txt`）。

覆盖：identity/body字段(学生+手机)；X-Sign与 Node crypto 完整一致；pocketEnsureOk 的 message/auth/transient及文案；学校列表/legacy codes/匹配；login success 全链（school→legacy code→login→保存 snapshot→后续 activities 的 Bearer TOK:77 + 新 X-Sign）；phone login 的 uc/active/phone→userName 解析；SMS challenge→loginSms 精确 body→成功；登录失败/401/网络/空输入分类且不写假 session；activities pageInfo/list 和零 id 过滤+activity detail action；MemoryStore 纯内存 roundtrip/logout。

**未做/限制**：
- 未接 UI：未改 `PocketPage.ets`/Index/Dashboard/Profile；task-8 的 PocketPage 仍写 `No Pocket network protocol is connected in this build` 占位（我未去改）。UI 要接须 new `PocketClient(new RcpWire, signer, store)`：wire 发送 `PocketHttpRequest` → `PocketHttpReply(status,body)`，并发 `X-Sign`。
- **未写 native RCP/Signer**：`PocketWire` 仅接口（无 HTTP 实现）；没有真正的 `PocketSigner`（`pocketXSignWithIv` 可用，但随机 IV/UUID 的 fresh 生成未封装）。
- 未移植：`loginSms` 后的自动重登；`authed` 的过期重试；notices/members/signRecord/perform/myActivities/todo/collects/tribes/tribe/joinTribe/cancelTribe/exitTribe/messages/stats/monthActivities/canSign/scanSign/webSession/entries；**PocketCreditProtocol 全部**（creditOverview/Categories/Records/RecordDetail/Form/upload/submit/delete/searchUsers/附件上传）。
- `pocketParseActivityDetail` 只做核心；`pocketDetailFacts` 的 creatorName/logoUrl/pictures/signTypeName/signOutRule/newsTitle/newsContent/averageStar/joinScope/signInAddress 半径等未全量移植（默认空，不是伪造）。
- 无真实账号，**不得声称真实 PU 登录/业务通过**。

## 4. 与 Android 实现差异小注

- Android `PocketApi` `PocketSign.xSign` 同样 key/IV 前置/`echo` UUID（`UUID.randomUUID().toString()` 带连字符）— 本实现不解释 echo，调用者传什么写什么。
- Android `PocketIdentity.isPhone` 同；Android login 的 `state` 不保存 password 在 block 里 same.
- Android `pocketErrorText` 与 Swift 同（401 message→Chinese）。采用 iOS 一致版。
- Android 的 `login` 先 `session.schoolGoId.toLongOrNull()`，iOS resolve School id Int64 guard；我用 Number.isFinite 防 NaN，行为同（非数字 → message）。
- 未做 Android 独有的 sign 传输差异？无。

## 5. 下一步（给 lead/task-8 的建议）

1. PocketPage.ets 登录按钮：`new PocketClient(new PocketRcpWire(), pocketSigner(), new MemoryPocketSessionStore())`；`await client.login(account,password)`；若返回 `PocketSmsChallenge` 转短信码页；成功只依据返回 undefined + snapshot().loggedIn；失败 `error.message` 显示 + `error.kind`.
2. 写 `PocketRcpWire implements PocketWire`（用 `@kit.RemoteCommunicationKit`，User-Agent 等由 PocketProtocol 生成 headers；不要自动加未在 headers 的 Cookie）。写 `PocketSigner.fresh()`：`cryptoFramework.createRandom().generateRandom(16)` → `pocketXSignWithIv(Math.floor(Date.now()/1000), <uuid lowercase>, iv)`（uuid echo 需要 random uuid; Harmony util.generateRandomUUID 可用）。本 task 未写。
3. `activities(page,title)` / `activity(id)` 可接 PocketPage（已有 UI 是 previewSignedIn 骨架）；其余接口等后续轮次。
4. 不要 set `nishiPocketReady` 之类假标志；只有 login resolve 后才算登录。
