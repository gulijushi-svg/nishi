# Nishi 鸿蒙版交接

当前本地集成进度见 [2026-12-16 iOS 对照与验收记录](IOS-PARITY-2026-12-16.md)。包含本地构建、模拟器复测、双时区测试和剩余真机验收范围。下文保留前一轮的历史记录，包哈希和待办均以各轮时间为准。

## 2026-12-15 接手轮

> **第二轮已追加（2026-12-15 20:15）**：代码提交 `98c4ab53da5bf2a2ade7edd80576e9d6fec37674`（首次启动 iOS AuthEntryView 3页引导+登录页重做；学习通协议层）；本轮记录提交 `ee5f26d…`；详见 §11。后续文档头部更新提交以 `git log -1` 为准。

- 仓库：<https://github.com/gulijushi-svg/nishi>　分支：`dot/harmony-parity`　工程：`harmony/`
- 对照：Nishi iOS v1.3.2（`41eb036`，SwiftUI 源码 + iPhone Air 模拟器 7 张实际截图）
- **本轮起始提交**：`efdb857c0ad7251f08146b9872cee8bf4009b0ca`（用户指的最后已推送提交；本地工作树进场时为 `a4fc732`，`git fetch origin dot/harmony-parity` 后 fast-forward 4 个提交 `b294b03 → 76cb0bf → a524040 → efdb857`，到达它）
- **本轮代码提交**：`269dbd2fcfd606733f935e452dd27378555c078f` → `48883f05bc756f4d7cc90e1d7ce29dda1414d9e6`
- **本轮最终代码/验收提交**：`48883f05bc756f4d7cc90e1d7ce29dda1414d9e6`（本交接文档随后另提交；文档所在 HEAD 以 `git log -1` 为准）
- 工作树：干净（本轮提交后；`.qa/`、`.idea/`、`build/` 等按 .gitignore 不入库）

## 1. 本轮一句话结论

**郑州教务登录的主阻塞已经找到并修复**：`a524040` 的新登录页解析器把真实页的 `<body style="background:#fafafa; display:none;">` 误当隐藏祖先，真实登录必报 `NISHI-PAGE-FORM` 且不提交账号密码。修好后，在官方 SDK 构建、模拟器安装的 App 里，**用虚构错误凭据**完整走通「RCP GET 200/20027 → POST 200 → 服务端 tips → 界面『用户名或密码不正确』」，且「我的→教务系统」和「首次引导 step1」两个入口都实测。**正确账号登录成功与登录后数据仍缺真实账号，未验证（外部条件阻塞）**。UI 逐屏：取得 iOS 真截图 7 张，实截鸿蒙 45 张，修了三类图标缺陷 + 添课弹层 + 学习空态；仍有结构差未修，逐条见 [UI-PARITY-2026-12-15.md](UI-PARITY-2026-12-15.md)。

## 2. 本轮提交与文件

```
48883f0 Fix iOS badge tint rendering and schedule add/search sheets
269dbd2 Fix Harmony academic login regression and apply iOS screen fidelity fixes
efdb857 Align iOS laundry details and notice task groups on HarmonyOS  ← 起点
```

`git diff --shortstat efdb857..HEAD` = 100 files changed（含证据图片），10398 insertions, 57 deletions。

**代码改动（2 个提交）**

| 文件 | 改了什么 | 对应问题 |
| --- | --- | --- |
| `harmony/entry/src/main/ets/features/teaching/TeachingProtocol.ts` | `inspectLoginMarkup` 对 `<html>/<body>` 根不因内联 `display:none` 置 hidden（+6/−2） | a524040 回归：真实登录全报 NISHI-PAGE-FORM |
| `harmony/tests/teaching/teaching-native-protocol.test.mjs` | 真实学校页形状回归（+25） | 同上 |
| `harmony/entry/src/main/ets/features/welcome/WelcomeScreen.ets` | 首次引导教务步去掉 disabled `inactiveLoginField`/未接通文案，内嵌真 `NativeTeachingForm`；`academicWorking()` busy guard | 首次引导 step1 登录断链 |
| `harmony/tests/welcome/login-binding.test.mjs` | 2 条静态契约 | 同上 |
| `harmony/entry/src/main/ets/ui/Dashboard.ets` | metric 卡图标不再被 `viewWidth>=340` 隐藏（始终 `IOSIconBadge badgeSize:26`） | 首页三指标卡无图标 |
| `harmony/entry/src/main/ets/features/schedule/SchedulePage.ets` | 去 `sched_more`/`sched_add` fillColor；add/search 改 bindSheet（新 `addCourseSheet/searchCourseSheet`）；`formField` 改 Row 壳（8 字段全见） | 更多图标黑盘；日程/月历＋无响应；添加表单字段丢失 |
| `harmony/entry/src/main/ets/ui/ios/IOSLearningHeader.ets` | `actionIcon` 去 fillColor → opacity(available?1:0.45) | 学习 sync refresh 黑圆盘 |
| `harmony/entry/src/main/ets/ui/ios/IOSVisuals.ets` | `IOSIconBadge` `.fillColor(tint)` → `.colorFilter(tint)`（stroke SVG 逐笔着色，不再填实） | 17 处 badge 图标填实家族 |
| `harmony/entry/src/main/ets/ui/ios/IOSProfileHome.ets` | 「周表显示周末」icon fillColor→colorFilter | 同上 |
| `harmony/entry/src/main/ets/features/study/AcademicPanel.ets` | 考试/公告/已选空态改 iOS 文案与空态 | 学习二级空态结构差 |
| `harmony/entry/src/main/resources/{base,dark}/media/nishi_ios_refresh.svg`、`base/media/nishi_ios_sched_more.svg` | 给 stroke path 显式 `fill="none"`，防 fillColor 填底 | 同上图标问题 |
| `harmony/tests/ui/ios-screen-fidelity.test.mjs`（新，4 条）及 `ios-wash-detail.test.mjs` 的 CRLF 夹具修复 | 静态回归；Windows 换行 | 防回退 |
| `.gitignore` | 加 `.idea/`、`.qa/`（工作区 IDE/QA 不入库） | — |

**文档 / 证据（同提交）**：`docs/harmony/` 下
- [ACCEPTANCE-LEDGER-2026-12-15.md](ACCEPTANCE-LEDGER-2026-12-15.md) — 页面与功能验收清单（用户要求的状态词）
- [ACADEMIC-LOGIN-2026-12-15.md](ACADEMIC-LOGIN-2026-12-15.md) — 郑州教务登录专项（根因/修复/网络/真实响应/状态区分/待用户）
- [UI-PARITY-2026-12-15.md](UI-PARITY-2026-12-15.md) — iOS↔鸿蒙逐屏对照台账（7 主屏+17 二级屏；每页源码行号/截图/差异/修复/复测/状态）
- [REAL-BUSINESS-ACCEPTANCE-2026-12-15.md](REAL-BUSINESS-ACCEPTANCE-2026-12-15.md) — 真实功能验收（按模块实际到哪一步）
- [TEST-BUILD-REPORT-2026-12-15.md](TEST-BUILD-REPORT-2026-12-15.md) — 双时区测试、官方 SDK 构建、安装/运行
- `docs/harmony/evidence/` — `ios/` 7 张 iOS 实际截图 + manifest；`harmony/` 45 张鸿蒙实截 + INDEX；`academic-login/` 脱敏网络/HTML/截图/hilog 证据

## 3. 测试 / 构建 / 安装（三条独立证据）

- 离线：`cd harmony && node scripts/check.mjs`，`TZ=Asia/Shanghai` **297/297**；`TZ=UTC` **297/297**。基线 efdb857 为 290（先 289/290 是 CRLF 夹具，已修至 290/290）。
- 官方 SDK：DevEco Studio 26.0.1.450（DS-261.23567.138.36.2601450）、HarmonyOS SDK API 26.0.1.130、compatible/target SDK 5.0.0(12)；`hvigorw.bat assembleHap --mode module -p product=default -p module=entry@default -p buildMode=debug --no-daemon` → `BUILD SUCCESSFUL`。
- 最终 HAP：`harmony/entry/build/default/outputs/default/entry-default-unsigned.hap`，**4,129,667 字节，SHA-256 `53FBC3E8B9246F195C735A2A8B09342E9B10597EDE9F07067DBDE75A267580F8`，未签名**（signingConfigs 空，未写证书）。
- 模拟器：HarmonyOS Emulator，127.0.0.1:5555，API 26 / emulator 7.0.0.130，1280×2832；`hdc install -r` → `install bundle successfully.`，`aa force-stop/start` 冷启动成功，app v1.3.2 (55)。**未做真机签名/真机验证。**
- 更早中间 HAP 哈希见 TEST-BUILD-REPORT 表（684E…、8F5E…）。

## 4. 郑州教务登录专项（先看这个）

详见 [ACADEMIC-LOGIN-2026-12-15.md](ACADEMIC-LOGIN-2026-12-15.md)。要点：

- **网络无差异**：Windows 与模拟器均 IPv4 直连 `218.28.195.166` 200/20027；模拟器 TLS1.3；RCP hilog `GET 200 size 20027 → POST 200 size 163, sptIP6:0 proxyType:none securityLayerType:ssl-tls`。
- **真实页面是普通账号密码表单，当前无活体验证码**：`mmsfjm=0` 明文 `mm`×2 + csrftoken/language/ydType/yhm；「验证码」只在注释/隐藏区（上一轮修复仍有效，非本轮根因）；RSA 公钥接口可用但不走。
- **本轮根因**：a524040 的 `inspectLoginMarkup` 把真实 `body style="... display:none;"` 判 hidden → normalForm=false → `NISHI-PAGE-FORM`（修复前无 POST）→已修，新回归 1 条。
- **真实业务**：虚构错凭据 POST→200/20115→`#tips`「用户名或密码不正确，请重新输入！」→`BAD_CREDENTIALS`→UI「用户名或密码不正确」。两个入口（我的→教务系统；首次引导 step1）都实机实测并 hilog 佐证。
- **未证实（需用户）**：正确账号登录成功、登录后课表/成绩/学业、会话保存/重启恢复/过期重登。**请用户本人在 App「我的→教务系统→登录教务账户」或首次引导 step1 输入真实学号密码（勿发任何聊天/文档）**；若遇验证码/SSO，按 `NISHI-PAGE-CAPTCHA`/`SSO` 提示由本人官网完成，不绕。
- 状态区分见专项表（网络/服务端/解析/验证码/凭据错/会话失/数据失败，各有 code + 用户文案）。

## 5. UI 逐屏对照结论（摘要）

- 已获取 iOS v1.3.2 实际截图：GitHub Actions run 49466141799 artifact `ios-simulator-screenshots`（16844913637，iPhone Air 1260×2736，`-demo` 演示数据），7 张（01-home、02-week、03-agenda、04-month、05-learning、06-services、07-profile）。只有这 7 张；二级页无 iOS 实际截图（台账逐条写「缺失」，按 SwiftUI 源码对照）。
- 鸿蒙实截：45 张（空态手动课表、7 主屏修复前/after/r2、17 二级屏/弹层：学期设置、上课时间、课程管理、教务账户、学习考试公告已选、通知中心、水饮/洗衣/电费、课表菜单/周次 sheet/画布排课/添课 sheet/搜索）。
- **本轮修复并复截**：F1 首页指标卡图标消失；F2 课表更多/加号黑盘；F3 学习刷新黑盘；task-5 IOSIconBadge 17 处 fillColor 填实（改 colorFilter）；日程/月历＋无响应（改 bindSheet，8 字段全）；学习考试/公告/已选空态文案。
- **仍存在的差异（未修）**：首次启动 iOS 3 页引导 vs 鸿蒙 5 步初设；学期设置缺学年/学期 Picker/保存；上课时间仅展示不可编辑；学习 term 胶囊 vs 大白块；学习空态多「使用教务网页登录读取」按钮；个别图标非 SF 原样；有课数据态（课程详情/编辑/隐藏/绩点/月历绿点）无数据未验；深色/大字体/横屏未做；通知中心空态文案；课表菜单比 iOS 多 3 项；部分 badge 外的 fillColor 残留。
- 完整每条逐屏状态、差异原文与截图路径见 [UI-PARITY-2026-12-15.md](UI-PARITY-2026-12-15.md)（含 §5 未完成、§6 第二轮）。

## 6. 真实功能验收状态（不要混）

| 模块 | 状态（本轮实际） |
| --- | --- |
| 郑州教务登录 | 错误凭据真实链路通过（真实响应）；正确账号成功 = **外部条件阻塞**（缺用户账号） |
| 教务课表/成绩/学业/会话 | 代码+单测存在，**未用真实成功登录验证** → 外部条件阻塞 |
| 手动课表 | 已实现 · 离线测试通过 · 实际界面验收（空态）；加/改/删完整实操未验 |
| 课表三视图/切换 | 已实现 · 实际界面验收通过（空态）· 有课数据态待验证 |
| 学习主屏/二级 | 部分实现 · 实际界面验收通过（空态）· 未接真实学习通 |
| 学习通登录 / 通知 / 后台同步 / PU / 洗衣 / 电费 / 喝水 | **未实现**（只有 UI 状态与未接通文案，无 API client）——非账号阻塞 |
| 桌面卡片/提醒 | 已实现待真机验证 |
| 其他 | 见验收清单 |

## 7. 剩余任务与阻塞（下一步直接可做）

1. **【需用户】真实教务账号登录成功路径**：用户打开已装 App（或重新 install 最终 HAP）→ 我的→教务系统→登录教务账户→输入真实学号密码。成功应 `nishiTeachingConnected=true` 并能看到课表/成绩；随后验证：杀进程冷启动恢复、等 JSESSIONID 过期或退出后「重新登录」、`ownedSchedule` 数据/`fetchWebGrades`。若页面是验证码/SSO，记录 `USER_CHALLENGE` 提示并停止，不绕。需要用户做的只有“本人输入”；不要泄密。
2. **【需实现】学习通原生登录**（iOS `XuexitongClient.swift`）、学习通通知数据源、后台定时同步（WorkScheduler）、PU 原生流程（Pocket 系列）、洗衣（短信登录/设备解析/下单/支付/设备 startup）、电费（完美校园查询/绑定/提醒）、喝水（验证码登录/设备启动）——均未接通，需按 iOS SwiftUI/Android 源码补。
3. **【UI 未修】** 上面 §5 的差异：首次引导 3 页 vs 5 步、学期设置/上课时间、学习二级空态之外的结构差、有课数据态。可在 `UI-PARITY` §5 逐条勾。
4. **【未验】** 真机签名安装、真机 Form Kit 桌面卡片、深色/大字体/横屏、实际扣费/设备启动（需用户明确授权）。
5. 复跑命令：`cd harmony; $env:TZ='Asia/Shanghai'; node scripts/check.mjs`（应 297）；`hvigorw.bat assembleHap ...`；`hdc install -r <hap>`；截图 `hdc shell snapshot_display -f /data/local/tmp/x.jpeg` + `hdc file recv`。（本机工具路径见 TEST-BUILD-REPORT §2。）

## 8. 远端同步

`git push origin dot/harmony-parity` 已成功（`efdb857..269dbd2`，之后 `269dbd2..48883f0`）。GitHub API 确认 `refs/heads/dot/harmony-parity` 指向 `48883f05bc756f4d7cc90e1d7ce29dda1414d9e6`。**工作树 clean，本地与 origin 一致。**（本交接文档若单独追加提交，以 `git log -1` 为准。）

## 9. 子代理与留档

本轮用了 2 个 persistent 子代理（同一工作树、互斥写范围、任务在 shared task board）：
- `biz-verify`（task-1 / task-4）：教务链路、TeachingProtocol 修复、WelcomeScreen 首次引导修复、专项证据；`.qa/biz/report.md`、`task4-ui-verification.md`。
- `ui-parity`（task-2 / task-5）：iOS 截图取得、逐屏台账、图标/弹层/空态修复；`.qa/ui/screen-ledger.md`、`screens/`。
- Lead：基线核验、task-3、测试/构建/安装、整合提交、docs 与验收台账。
`.qa/` 是本地完整工作底稿（被 gitignore），入库的脱敏副本在 `docs/harmony/evidence/`。

## 10. 交付后用户追加需求（待办）

- **R-001 登录页主图标换成 Nishi logo**：用户 2026-12-15 截图「登录泥石」页（标题下蓝色日历图标）要求换成 nishi logo，并说先记下来。详见 `docs/harmony/USER-REQUIREMENTS-BACKLOG.md`；截图 `docs/harmony/evidence/user-requirements/2026-12-15-login-logo.png`。**未实现**。

## 11. 第二轮追加（2026-12-15 20:15，起点 3856f4f → `98c4ab53da5bf2a2ade7edd80576e9d6fec37674`）

- **首次启动已按 iOS `AuthEntryView` 重做**：3 页 welcome（`课表与上课进度` / `成绩、考试与待办` / `水电与校园洗衣`，原字、84 `IOSIconBadge`、分页点、继续→开始使用、跳过引导）→ 登录泥石页（默认学习通、学习通/教务系统 segmented、再看一遍引导、保留仅手动使用课表入口）。状态：已实现·已通过离线测试·已通过实际界面对照（按 SwiftUI 源码；iOS 无首启实际截图）。实截 `harmony-50..57`。残差：SF symbol 近似、无横向滑动、无原「免登录体验离线演示模式」、学习通表单占位 disabled、NativeTeachingForm 多 remember 行。
- **学习通协议层已移植**（`XuexitongClient.ts` 809 行 + `XuexitongNative.ets` 100 + `XuexitongNoticeAdapter.ets` 69 + 13 条合成单测）：同 iOS/Android 端点字段与解析、CookieJar、错误分类。状态：已实现（协议层）·已通过离线测试；**未接 UI、未发真实学习通请求、未通过真实业务验收**。接线 diff 在 `docs/harmony/evidence/xuexitong/xuexitong-index-diff.md`。
- 本轮验证：**312/312**（Shanghai & UTC）；官方 SDK BUILD SUCCESSFUL；HAP `6B0BDEBD44484960A6B598CC4E9CE953142051A631F379BF62047B1DD508B331`（4,044,538B，未签名）已 install + 冷启动。文档/截图已刷新（`UI-PARITY` §7、`TEST-BUILD-REPORT`、`ACCEPTANCE-LEDGER` §3、`evidence/xuexitong/`）。
- 仍未做：TermAndPeriodViews 学期设置/作息时间；学习通 UI 接线/session store/课表映射；其他未接通模块（后台同步/PU/洗衣/电费/喝水）；R-001 登录 logo 仍按用户“先记下”未做。
