# 郑州教务登录专项结论（2026-12-15）

基线：`dot/harmony-parity` @ `efdb857c0ad7251f08146b9872cee8bf4009b0ca`（本轮修复另见交接文档最终提交哈希）。
证据副本：`docs/harmony/evidence/academic-login/`（原始 `.qa/biz/` 的脱敏副本，不含真实账号、密码、Cookie、token）。

## 一句话结论

**上一阶段遗留的“额外验证”不是当前唯一根因。** 本轮先实测了网络（Windows 与模拟器都可达真实教务），随后发现 efdb857 中 `a524040` 新加的登录页 HTML 解析器把真实页面的 `<body style="background:#fafafa; display: none;">` 当成隐藏祖先，导致任何真实登录都在 `NISHI-PAGE-FORM` 早退、根本没有提交账号密码。修复该回归后，模拟器里的 App 已经走通「GET 登录页 200 → 解析 → 构造表单 → POST → 读取服务端 `#tips` → 显示『用户名或密码不正确』」的真实链路（使用虚构的错凭据）。**正确账号的登录成功以及登录后的数据仍然未验证：需要用户本人在 App 中输入真实学号密码。**

## 1. 问题根因与修复（本轮）

### 根因

- 真实登录页 `<body style="background:#fafafa; display: none;">`（页面脚本加载后再显示）是正常网页写法。
- `a524040` 的 `inspectLoginMarkup()` 用 `frame.hidden = parent.hidden || at.has('hidden') || /display\s*:\s*none/.test(style) || ...` 判断隐藏；`<body>` 自身被置为 `hidden=true`，其下 `<form>` 不会被收集、可见文本被跳过 → 返回 `normalForm:false, loginPage:false` → `authenticate()` 抛出 `NISHI-PAGE-FORM`「打开登录页失败：未确认是受支持的学校登录表单，没有提交账号或密码」→ 不发送 POST。
- 实测改动前：真实 HTML → `normalForm:false`；去掉 body 的 `display:none` → `normalForm:true`（csrftoken 69 字符，encryption "0"）。live harness 同样在 GET 后立刻 `NISHI-PAGE-FORM`，无 POST。这是 `a524040` 引入、会阻断所有真实用户的回归。

### 修复

`harmony/entry/src/main/ets/features/teaching/TeachingProtocol.ts`（`inspectLoginMarkup`）：

```ts
const documentRoot = tag === 'html' || tag === 'body';
frame.hidden = (parent?.hidden ?? false) || (!documentRoot && at.has('hidden')) ||
  (!documentRoot && /(?:^|;)\s*display\s*:\s*none(?:\s*!important)?\s*(?:;|$)/i.test(at.get('style') || '')) ||
  ['template','head'].includes(tag);
```

只对文档根 `<html>/<body>` 的内联 `display:none` 不再当作隐藏祖先；其它元素上的 `hidden`、`display:none`、`<template>/<head>` 语义保持不变。新增回归：
`harmony/tests/teaching/teaching-native-protocol.test.mjs` 的
「Real school page shape: document-root display:none does not hide the active login form; nested tips reads as bad credentials」
（真实页面形状，2 次请求，`getAll('mm')` 两次，结果 `BAD_CREDENTIALS`）。

### 关于上一阶段的“隐藏验证码文案误判”

本轮对真实页面（2026-12-15 抓取）重新验证：「验证码」只出现 2 次，均是 HTML/JS 注释（`<!-- 0-弹出验证码-->`、`//用户名密码 输错n次 需输入验证码`），另有 `display:none` 的二维码切换区里的「统一身份认证」。页面**没有 visible 的验证码 input / img / iframe，也没有 captcha/verifyCode/randcode 字段**。`inspectLoginMarkup` 忽略注释/模板/隐藏祖先（既有单测仍覆盖）——上一阶段的修复仍然有效，但**不是**本轮的新根因。当前真实页面是普通的账号密码表单：`mmsfjm=0` → `mm` 明文，`csrfToken`、`language=zh_CN`、`ydType=`、`yhm`，同名隐藏 `hidMm` 需要 `mm` 提交两次。RSA 公钥接口 `login_getPublicKey.html?time=<ms>` 实测 200 JSON（modulus 172 字符、exponent 4 字符），但 `mmsfjm=0` 时不调用。

## 2. 网络实测：Windows ↔ 教务，模拟器 ↔ 教务

| 维度 | Windows 主机 | 鸿蒙模拟器（hdc shell / App RCP） |
| --- | --- | --- |
| DNS | A `218.28.195.166`；AAAA `2001:da8:5047:1255::6` | `ping` 解析 `218.28.195.166`；无 inet6 地址 |
| IPv4 | `curl -4` → `200 20027 218.28.195.166`，TLS verify 0 | 系统 openssl TLSv1.3 握手成功，HTTP/1.1 200 OK；App RCP `GET 200 size 20027` |
| IPv6 | `curl -6` 21 秒超时（实际不可用） | 无 inet6，RCP `sptIP6:0` |
| 代理 | 直连（无 proxy） | RCP `proxyType:none` |
| TLS | `ssl_verify_result=0` | RCP `securityLayerType:ssl-tls` 成功（系统信任链） |
| 时间 | 2026-12-15 | 同主机同时区 |

**结论：没有发现 Windows 可通、模拟器不可通的 DNS/TLS/代理差异。两边实际都走 IPv4 `218.28.195.166`。** 之前“网络调整后错误变成额外验证”的观察无法从本轮实测复现为活体验证；本轮真实原因是 §1 的解析回归。模拟器上的 App 实测（修复后、`hilog`）：`19:01:29 GET statusCode 200 size 20027` → `19:01:30 POST statusCode 200 size 163`，`dnsDur/tcpDur/tlsDur…`、`proxyType:none`、`securityLayerType:ssl-tls`。

## 3. 真实服务返回了什么（使用虚构错误凭据）

均为虚构学号 `2026999999` / 虚构密码（不是真实账号）：

1. `GET /jwglxt/xtgl/login_slogin.html` → 200，20027 字节；Set-Cookie 名 `JSESSIONID`（Path=/jwglxt; HttpOnly）、`route`。
2. 解析 csrftoken（69 字符）/`mmsfjm=0` 后 `POST /jwglxt/xtgl/login_slogin.html?time=<ms>`，form：`csrftoken=…&language=zh_CN&ydType=&yhm=…&mm=<pw>&mm=<pw>` → **200，20115 字节**，无 Location，仅 `rememberMe=deleteMe; Max-Age=0`。
3. 响应仍是登录页，`<p id="tips" class="bg_danger sl_danger"><span …></span>用户名或密码不正确，请重新输入！</p>`。
4. 协议分类 → **`BAD_CREDENTIALS`** → UI 显示「用户名或密码不正确」（与 iOS `AcademicClient.swift:89` 的文案相同），不写会话。

**App 内实机 UI 验证（修复后的 HAP，官方 SDK 构建并 `hdc install -r`）**：我的 → 教务系统 → 登录教务账户 → 学号/教务密码 → 点「登录教务并同步课表与成绩」→ 1.2s 内红字「用户名或密码不正确」。hilog 同时显示 GET 200/20027 → POST 200。截图：`docs/harmony/evidence/academic-login/ui-step5-afterlogin-6s.jpeg`；layout：`layout-after-login-click.json`。这证明网络、页面解析、提交字段与业务状态分类端到端成立，**不代表登录成功**。

## 4. 各类状态如何区分（判断依据与用户提示）

| 情况 | 协议判断依据（代码） | 用户提示（`teachingHelp` / `teachingDiagnosticHelp`） |
| --- | --- | --- |
| 网络超时 / 连接失败 | RCP 数字错误 → `NISHI-PAGE-TIMEOUT` / `-CONNECT` / `-DNS` / `-PROXY` / `-PERMISSION` / `-SDK` / `-TRANSPORT`；Web 同理 `NISHI-WEB-…` | 「等待学校响应超时」「当前设备无法与学校服务器建立连接」「当前设备无法解析郑州师范学院教务的域名」…（附 code） |
| 服务端异常 | HTTP 5xx / 429 → `NISHI-*-HTTP-5xx` / `-429`；`RESPONSE` 畸形 | 「学校服务器暂时不可用」「学校限制了请求频率，请稍后再试」「学校返回了无法读取的数据」 |
| 页面解析失败 | `normalForm=false` → `NISHI-PAGE-FORM`；`NISHI-LOGIN-PAGE_UNSUPPORTED` | 「未确认是受支持的学校登录表单，没有提交账号或密码」「教务登录形式已变化，直连没有提交账号或密码」 |
| 真实验证码 / 额外验证 | `inspectLoginMarkup` 的 `CAPTCHA` / `SSO` / `VERIFY` → `NISHI-PAGE-CAPTCHA` / `-SSO` / `-VERIFY`；`USER_CHALLENGE` | 「学校页面要求额外验证。请由你在学校官网完成」「学校要求统一身份认证…」「无法确认该页面的验证要求，已停止直连。请使用学校官网」 |
| 用户名或密码错误 | 响应 `#tips` 含「用户名或密码」→ `BAD_CREDENTIALS` | 「用户名或密码不正确」（本轮真实验证） |
| 登录成功但会话丢失 | 有会话但读接口返回 401/403、登录后重定向不符合约定、`SESSION_REQUIRED`/`SESSION_EXPIRED` → 「教务登录状态已失效，请重新登录」 | 未用真实账号验证；代码路径与单测存在 |
| 登录成功但业务数据获取失败 | 课表缺 xsxx / 学号不一致 → `OWNER_MISMATCH`；学期不一致 → `TERM_MISMATCH`/`TERM_CHANGED`；空课表 `SCHEDULE_INVALID` | 「无法确认教务会话与当前学号一致，原课表未修改」「教务返回的学期不一致，原课表未修改」「没有读到有效课表，原课表未修改」 |

## 5. 已经证实 / 未证实

**已证实**：网络可达（Windows 与模拟器，IPv4/TLS1.3）；真实页面是正常账号密码表单、当前无活体验证码；`a524040` body display:none 回归及修复；错误凭据从 App UI 走到服务端并显示「用户名或密码不正确」（真实响应，非伪造）。

**未证实（外部条件阻塞，需用户）**：正确凭据的登录成功；登录后的课表、成绩、学业数据；会话保存/重启恢复/过期重登的真机实际结果。这些都有代码与离线单测，但不能写成通过。**请用户在已安装 App 的「我的 → 教务系统 → 登录教务账户」亲自输入真实学号和密码（不要发到聊天/文档）；若学校要求验证码或统一身份认证，按提示在学校官网由本人完成，我们不会绕过。**

## 6. 相关文件与证据索引

- 复现/证据：`docs/harmony/evidence/academic-login/report.md`（biz-verify 完整版，含全部数字、命令、脱敏 HTML 文件名）
- 真实页面分析：`win-login-analysis.txt`；网络：`win-network.txt` / `emulator-network.txt`；错误凭据：`live-wrong-credential-probe.txt`、`live-wrong-credential-response.html`；修复前后：`live-teaching-connection-before-fix.txt` / `live-teaching-connection-after-fix.txt`；RCP 日志：`hilog-ui-evidence.txt`；UI 截图：`ui-step1-profile.jpeg` → `ui-step5-afterlogin-6s.jpeg`。
- 修复：`harmony/entry/src/main/ets/features/teaching/TeachingProtocol.ts`；回归：`harmony/tests/teaching/teaching-native-protocol.test.mjs`（46/46 teaching；全量 291/291，双时区）。
- 相关设计：`harmony/entry/src/main/ets/features/teaching/TeachingActions.ets`（TeachingConnection/会话/AssetStore）、`TeachingNative.ets`（RCP）、`features/profile/TeachingLoginScreen.ets`、`NativeTeachingForm.ets`。

## 7. 三方登录实现对照（iOS / Android / 鸿蒙）

| 维度 | iOS `AcademicClient.login` | Android `GradeRepository.loginSessionOnly` | 鸿蒙 `TeachingConnection.authenticate` |
| --- | --- | --- | --- |
| 入口 | GET `xtgl/login_slogin.html` | 同 | 同 |
| csrf | 读 `csrftoken` input | 同 | `inspectLoginMarkup` 的 normal form 读 |
| 加密开关 | `mmsfjm == "0"` → 明文；否则公钥 | 同 | `evidence.encryption === '0'` → 明文；否则公钥 |
| 公钥 | `login_getPublicKey.html?time=<ms>`，Referer + XHR | 同 | `KEY?time=<now>` + XHR；`SchoolRsa` 用 cryptoFramework RSA PKCS1（SPKI DER） |
| 表单字段/顺序 | `csrftoken,language=zh_CN,ydType,yhm,mm`；有 `id="hidMm"` 时 `mm` 再追加一次 | 同 | 同（`evidence.duplicatePassword` 时 `&mm=` 追加） |
| POST | `login_slogin.html?time=<ms>`，Referer 登录页，非 XHR | 同 | 同 |
| 重定向 | URLSession 自动 + cookie delegate | OkHttp followRedirects | `autoRedirect:false`；只接受 POST 登录 301/302/303 且 Location 规范化为 `index_initMenu.html`；其它报 `NISHI-<stage>-REDIRECT` |
| Cookie | MemoryCookieStore，path 边界 | MemoryCookieJar | SchoolCookieJar：仅 `/` 或 `/jwglxt/...`，≤24 条，字符白名单，JSON 持久化到 AssetStore |
| 错凭据判定 | `#tips` 含「用户名或密码」→「用户名或密码不正确」 | 同 | 同；并区分 `ACCOUNT_LOCKED` / 挑战 / `REJECTED` |

三条实现同路径、同字段。鸿蒙额外在提交前用 `inspectLoginMarkup` 对页面证据做 fail-closed 的验证码/SSO/表单判断（a524040 新增，本轮修其 body display:none 误判）。

## 8. 会话、过期与登录后数据（只到代码审查 / 合成单测，未真机验证）

- 保存：登录成功 `performLogin` 写 `SecureTeachingSession`（`schema:1, state:'active', account, owner=sha256(account), password 仅记住时, jar=SchoolCookieJar.dump(), student`）到 **AssetStore** alias `nishi.zznu.direct-session.v1`，`DEVICE_FIRST_UNLOCKED` / `SYNC_TYPE.NEVER` / `OVERWRITE`。超 1024B 时只去掉 `jar` 重写，不降级明文。
- 重启恢复：`restoreTeaching` 读 AssetStore；`state:'clearing'` 的退出标记会续做本地清理；有 jar 时新建 `TeachingConnection` 并重新 `ownedSchedule(account, term.year, term.semester)` 验证「仍登录」，不是只信 cookie 存在。`SESSION_EXPIRED` 清 jar 保留 owner → UI「需要重新登录」。
- 过期：`readTeachingAcademic` / `syncTeaching` 遇 `SESSION_EXPIRED` / `OWNER_MISMATCH` → `markTeachingExpired` 清 connection + jar。
- 登录后：`ownedSchedule` POST `/jwglxt/kbcx/xskbcx_cxXsKb.html?gnmkdm=N2151`（`xnm=year&xqm=3|12|16`）解析 `kbList/xsxx`；缺 xsxx 时 GET `xsxxxggl/xsxxwh_cxCkDgxsxx.html?gnmkdm=N100801` 对学号 → 不一致 `OWNER_MISMATCH`，学期不符 `TERM_MISMATCH`；随后 `fetchWebGrades(feed, term)` 尝试成绩（失败不影响登录）。`academic()` 支持 GRADE1/GRADE2/EXAM/NEWS/SELECTED/OVERVIEW。
- **未真机验证**：正确密码的成功响应/成功重定向、`kbList` 实际形状、成绩接口、重启恢复、过期重登；均缺真实账号。单测（`teaching-native-actions.test.mjs` 12 项、`teaching-native-connectivity.test.mjs` 7 项等）全是合成 wire。

## 9. 其它业务在鸿蒙上的实现状态（只核查，未改）

| 业务 | 实际状态 |
| --- | --- |
| 学习通登录 | 未接通：`TeachingLoginScreen.ets:205`「当前鸿蒙版暂未接通学习通」；`ProfilePage.ets:504` `onService===undefined` →「当前版本暂未接通学习通登录」；无学习通 API client；`openOfficialLearning` 仅 openLink 官网，不带 cookie。 |
| 学习通通知 | 仅 UI 壳：`NoticeCenter.ets:20` `loadNotices?` 默认 undefined，`Index.ets` 两处引用（356-361、547-552）均未传 →「当前版本暂未接通学习通通知」；`nishiXuexitongConnected` 从未被写入。 |
| 后台定时同步 | 未实现：`ProfilePage.ets:423-424` 行 `available:false`「当前版本尚未启用后台定时同步」；无 background task 机制（只有 `reminderAgentManager` 做课程备注提醒）。 |
| PU 口袋 | 未实现：`ProfilePage.ets:392-393` 可用 false「当前版本暂不可用」；`Dashboard.ets:461-465` 同文案。 |
| 洗衣 | 只视图：`ServiceLoginCard.ets:55`「当前鸿蒙版未接通洗衣登录，不会发送验证码」；`WashParity.ets:272`「当前版本未接通设备识别、下单和支付」。 |
| 电费 | 未接通：`ElectricityParity.ets:236`「当前鸿蒙版未接通完美校园，不会收集户号或绑定宿舍」；`ElectricityServiceDialog.ets:71/82` 仅保存阈值。 |
| 喝水（附带） | `ServicesPage.waterTransport` optional 但 Index 未传 → 无 ProviderTransport；`ServiceLoginCard.ets:55` 同「未接通喝水登录」；`TransportModel.resolveTarget` 只允许 water 的 `/api/v1/ui/app/master`。 |

## 10. 本轮后续（task-4）：首次引导「教务」步登录断链

- 问题：efdb857 `WelcomeScreen.ets:196-211` 的首次引导 step1「教务」仍是 disabled 的 inactiveLoginField，文案「当前鸿蒙预览未接通教务账号登录。」；`Index.ets:512` 的 WelcomeScreen 调用没传 `academicAvailable/academicBusy/academicFailed/onAcademic`。与已恢复的「我的→教务系统」登录不一致。
- 修复（`harmony/entry/src/main/ets/features/welcome/WelcomeScreen.ets`）：删除 `inactiveLoginField` 与未接通文案；`teaching()` 的 `!academicReady` 分支改为内嵌 `NativeTeachingForm`（`onActivity` → 本地 `@State loginBusy`；`onSuccess` → `this.onStepChange(2)`），与 `TeachingLoginScreen.firstRun` 共用同一个真表单 / 真 `loginTeaching` 通路；`academicWorking() = academicBusy || loginBusy`，用于 topBar / `advance()` / footer 的 busy guard。没有改 `Index.ets`（无需）；不写 `nishiTeachingConnected`，成功只由 `loginTeaching` 的 `archiveFields` 驱动 `@StorageProp academicReady` 回传。
- 回归：新增 `harmony/tests/welcome/login-binding.test.mjs` 两条静态契约（嵌入 NativeTeachingForm、无 inactive 文案/无假登录态、busy guard 两处、onSuccess→onStepChange(2)）。welcome tests 7/7。
- 模拟器复核（HAP SHA-256 `8F5EE9A2...7346CA67`）：我的→外观模式→「欢迎与初次设置」→ step0 →「开始设置」→ step1 显示真实 `NativeTeachingForm`（`nishi-teaching-account`/`nishi-teaching-secret` enabled=true，无「未接通」）；虚构 `2026999999` + 虚构密码 → 1.2s 内红字「用户名或密码不正确」，hilog `NETSTACK_RCP` GET 200 size 20027 → POST 200。截图 `t4-welcome-step1.jpeg`、`t4-welcome-step1-afterlogin-6s.jpeg`；记录 `.qa/biz/task4-ui-verification.md`。验完已走完 step4 并「仅手动使用课表」回首页。
- 证据索引（相对本文件）：`evidence/academic-login/report.md`（biz-verify 完整版）；`evidence/academic-login/win-login-analysis.txt`；`evidence/academic-login/hilog-ui-evidence.txt`；`evidence/academic-login/ui-step5-afterlogin-6s.jpeg`。

## 11. task-4 模拟器验证结果（2026-12-15 19:18–19:24）

- **已实测通过**：我的 → 上滑 → 外观模式 → 「欢迎与初次设置」→ step0 → 开始设置 → step1「连接教务账户」：layout 可见 `nishi-teaching-account`(学号, enabled=true)、`nishi-teaching-secret`(教务密码, enabled=true)、「教务账号登录」「登录教务并同步课表与成绩」「在本机记住密码」「稍后登录，继续设置」，全部 layout 无「未接通」。
- 填虚构学号 2026999999 + 虚构密码 → 点「登录教务并同步课表与成绩」→ 1.2s 内红字「用户名或密码不正确」；hilog 同期 `NETSTACK_RCP GET size=20027 statusCode=200` → `POST size=163 statusCode=200`（`sptIP6:0 proxyType:none securityLayerType:ssl-tls`）。截图：`evidence/academic-login/t4-welcome-step1.jpeg`、`t4-welcome-step1-afterlogin-6s.jpeg`；记录 `task4-ui-verification.md`；hilog `t4-hilog-after-ui.txt`。
- 收尾：点「稍后登录，继续设置」→ step4 →「完成并去登录」→ 登录泥石页 →「仅手动使用课表」→ 首页；App 已回到 main 状态。
- 插曲（记录在案）：安全键盘/屏幕自动熄灭时 `snapshot_display` 可能全黑（系统窗口遮罩，不是 App 崩溃）；按 BACK 收键盘、`power-shell timeout -o` 临时延长后复测 OK，已恢复 timeout。
- 结论：首次引导 step1 的登录断链已修复并实机验证（错误凭据分支）。正确账号成功仍未验证（需用户）。
