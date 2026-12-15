# Nishi 鸿蒙版：页面与功能验收清单（2026-12-15 接手轮）

基线 `dot/harmony-parity` @ `efdb857`。本轮在 `docs/harmony/UI-PARITY-2026-12-15.md`（逐屏详细）与 `docs/harmony/ACADEMIC-LOGIN-2026-12-15.md`（教务专项）中用同样状态词。状态词只用：未实现 / 部分实现 / 已实现，待验证 / 离线测试通过 / 实际界面验收通过 / 真实业务验收通过 / 外部条件阻塞。同一项可有多个维度；同一格用 `；` 分开。未证实不写成通过。

## 1. 页面逐屏清单

| 页面 / 功能 | iOS 源与截图 | 鸿蒙实现 | 当前实现情况 | 已发现差异 / 本轮修复 | 离线测试 | 鸿蒙实际运行 | 真实业务验收 | 剩余 / 阻塞 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 首次启动 / 首次登录 | `ios/NishiApp/Features/Auth/AuthEntryView.swift:18-233`；iOS 截图缺（无 welcome 截图） | `features/welcome/WelcomeScreen.ets`（5 步）、`profile/TeachingLoginScreen.ets`、`teaching/NativeTeachingForm.ets` | 部分实现；离线测试通过；实际界面验收通过（step1 表单修复后实截） | 鸿蒙是 Android 式 5 步初设，不是 iOS 3 页引导（大结构差，未改）；**已修**：首启 step1 原是 disabled 假字段+「未接通」→ 内嵌真 `NativeTeachingForm`，实测虚构错凭据「用户名或密码不正确」 | 297/297；welcome 7/7 | step0→1→4→login→仅手动→首页 实点通过（`evidence/academic-login/t4-*`） | 错误凭据真实链路通过；正确账号成功=外部条件阻塞 | 3 页 iOS 引导未改；真实账号未验 |
| 免登录手动课表 | iOS 无直接入口（用 `-demo` 演示代替） | `pages/Index.ets:603-618` `manualScheduleChoice`、`WelcomeState.ts` | 已实现；离线测试通过；实际界面验收通过 | 空态首页/三视图实际截图（harmony-01..04-after） | 含在 297/297 | 手动模式空课表三视图实截；welcome→仅手动→首页实走 | 未验证（手动本地，无需外部） | 有课数据态未验 |
| 五个主 tab / 底部 dock | `ios/NishiApp/App/MainTabView.swift:11-42`；`ios-01..07` 七张 | `pages/Index.ets:296-334` `dock` | 已实现；实际界面验收通过（五 tab 实点） | 全部一致（五个 tab 顺序 首页/课表/学习/服务/我的） | 297/297 | `harmony-01..07-after` | 不适用 | — |
| 课表 · 周表 | `ScheduleRootView.swift:13-226`、`WeekGridView.swift`；`ios-02-schedule-week.png` | `features/schedule/SchedulePage.ets`、`ScheduleWeek.ets` | 已实现；实际界面验收通过（空态） | **已修 F2**：右上 ⋯ 实心黑盘→线框圆圈三点（去 fillColor + 圆环 fill=none）；加了`本周`、日期导航、节次列/网格 结构 OK | 297/297 | `harmony-02-schedule-week-after.jpeg` | 空态不涉及 | 有课数据/课块未验 |
| 课表 · 日程 | `AgendaListView.swift:4-142`；`ios-03-schedule-agenda.png` | `ScheduleAgenda.ets:125`、`SchedulePage.ets:889-894` | 已实现；实际界面验收通过（空态） | 同 F2 已修；结构/搜索框/空态一致 | 297/297 | `harmony-03-schedule-agenda-after.jpeg` | 空态不涉及 | 有课行/24h 时间未验 |
| 课表 · 月历 | `MonthCalendarView.swift:4-191`；`ios-04-schedule-month.png` | `ScheduleAgenda.ets:328`、`SchedulePage.ets:895-902` | 已实现；实际界面验收通过（空态） | 同 F2 已修；6×7 月格/蓝圈/空态一致 | 297/297 | `harmony-04-schedule-month-after.jpeg` | 空态不涉及 | 有课绿点未验 |
| 课程详情 | `CourseSheets.swift:4-144`；iOS 截图缺 | `IOSCourseDetail.ets`、`SchedulePage.ets:1075-1080` | 部分实现；待验证 | 无有课数据，未截图/未操作 | 已有离线测试 | 未截 | 未验证 | 缺有课数据（可手动加课后测） |
| 课程编辑 / 添加 | `CourseSheets.swift:146-239`；iOS 截图缺 | `SchedulePage.ets` addDialog/addCourseSheet、`ScheduleArrangePanel.ets` | 部分实现；待验证 | **已修（task-5）**：日程/月历「＋」无响应（bindContentCover 不呈现→改走 bindSheet，新 addCourseSheet/searchCourseSheet；8 字段全见，取消/关闭正常，harmony-44/45/46）；周表＋画布排课可进（harmony-42，大改版非 iOS sheet）；未测「保存」 | 297/297 | `harmony-44/45/46`、`harmony-42` | 未验证 | 保存未测；画布排课非 iOS sheet |
| 课表设置：学期/周次 | `TermAndPeriodViews.swift:5-91`；iOS 截图缺 | `SchedulePreferences.ets` | 部分实现；待验证 | 缺学年/学期 Picker、保存、推荐开学周一（结构差）；周次 sheet 可开（harmony-41） | 297/297 | `harmony-41` | 未验证 | 结构差未修 |
| 作息时间/上课时间 | `TermAndPeriodViews.swift:93-218`；iOS 截图缺 | `SchedulePreferences.ets` | 部分实现；待验证 | 鸿蒙纯展示列表，无每节编辑/恢复默认/保存；标题「上课时间」vs iOS「作息时间」 | 297/297 | `harmony-21` | 未验证 | 结构差未修 |
| 课程管理 | `ProfileEntryView.swift:705-805`；iOS 截图缺 | `SchedulePreferences.ets:363` | 部分实现；待验证 | 空态「暂无课程数据…」同；iOS List 结构未全等 | 297/297 | `harmony-22` | 未验证 | — |
| 学习主屏 | `LearningEntryView.swift:6-871`；`ios-05-learning.png` | `StudyPage.ets`、`IOSLearningHeader.ets`、`AcademicPanel.ets` | 部分实现；实际界面验收通过（主屏空态） | **已修 F3 refresh 黑圆**（去 fillColor+opacity+SVG fill=none）；**已修 task-5：IOSIconBadge colorFilter，badge 图标为彩色线框**（harmony-05-learning-r2）；未修：左上图标非 badge、term 胶囊变大白块、空态多「网页登录」按钮 | 297/297 | `harmony-05-learning-r2.jpeg` | 未验证（无学习通） | 3 项未修 |
| 学习二级（考试/公告/已选空态） | `LearningEntryView.swift:461-587`；iOS 截图缺 | `AcademicPanel.ets` | 部分实现；实际界面验收通过（空态，task-5 修后） | **已修 task-5**：三 tab 空态改 iOS 文案（没有考试安排/没有教务公告/没有已选课程 及副句），harmony-30/31/32-*-r2；其余二级结构未逐项核 | 297/297 | `harmony-30/31/32-*-r2` | 未验证 | 其余结构差未修 |
| 通知中心 / 详情 | `NoticesEntryView.swift`、`NoticeDetailView.swift`；iOS 截图缺 | `NoticeCenter.ets` | 部分实现；待验证 | 三 tab 在；空态「还没有连接学习通」与 iOS 不同；无数据源、无详情截图 | 297/297 | `harmony-33` | 未接通 | 学习通未实现 |
| 服务主屏 | `ServicesEntryView.swift:5-320`；`ios-06-services.png` | `ServicesPage.ets` | 部分实现；实际界面验收通过（空态，task-5 修后） | **已修 F3（task-5）**：校园洗衣图标被 fillColor 填成纯蓝方块 → colorFilter 后蓝色洗衣机线框（harmony-06-services-r2）；其余空态三卡结构一致 | 297/297 | `harmony-06-services-r2.jpeg` | 未验证 | 其余见 UI 台账 |
| 喝水 | `WaterControlView.swift`；iOS 截图缺 | `WaterParity.ets` | 部分实现；外部条件阻塞 | 「未接通喝水登录」文案；无图形/短信验证码、无设备启动；UI 按 iOS 结构 | 297/297 | `harmony-34` | 未接通 | 需实现 |
| 洗衣 | `WashServiceView.swift`；iOS 截图缺 | `WashParity.ets` | 部分实现；外部条件阻塞 | 「未接通洗衣登录，不会发送验证码」；无设备识别/下单/支付 | 297/297 | `harmony-35` | 未接通 | 需实现；真实扣费未授权不可做 |
| 电费 | `ElectricityBindView.swift`；iOS 截图缺 | `ElectricityParity.ets`、`ElectricityServiceDialog.ets` | 部分实现；待验证 | 「未接完美校园，不会收集户号」；阈值可存，未接电表/低电量提醒 | 297/297 | `harmony-36` | 未接通 | 需实现 |
| 我的 / 个人中心 | `ProfileEntryView.swift:4-814`；`ios-07-profile.png` | `IOSProfileHome.ets`、`ProfilePage.ets` | 已实现；实际界面验收通过（首屏空态，task-5 修后） | **已修 F3（task-5）**：设置行 icon 被 fillColor 填实成色块 → IOSIconBadge colorFilter + 「周表显示周末」colorFilter（harmony-07-profile-r2）；数据态差属 demo 正常；其它行结构一致 | 297/297 | `harmony-07-profile-r2.jpeg` | 未验证 | 非 IOSIconBadge 的个别 fillColor 残留（设置页） |
| 设置 / 关于 / 外观 | `ProfileEntryView.swift:458-…` | `ProfilePage.ets`、`ProfilePreferences.ets` | 部分实现；待验证 | 可开；未新截逐项 | 297/297 | — | 未验证 | — |
| PU 口袋 | Pocket 系列 SwiftUI 文件；iOS 截图缺 | `Dashboard.ets:454-466` 仅入口 | 未实现；外部条件阻塞 | 文案「当前版本暂不可用」 | — | harmony-01 | 未接通 | 无原生流程 |
| 桌面卡片 / 提醒 | `ios/NishiWidget/NextClassWidget.swift` | `widget/TimetableCard.ets`、`WidgetModel.ts`、`StudyReminders.ets` | 已实现，待验证（真机） | 本轮未真机放卡片 | 离线有 | 未验 | 未验 | 真机 Form Kit 未验 |
| 课表导出 PDF / 课程笔记 | `ScheduleRootView` 导出、`CourseSheets` 笔记 | `StudyPdf.ets`、`CourseNotes.ets` | 部分实现；待验证 | 本轮未实操（有离线测试） | 297/297 | — | 未验 | — |

## 2. 真实业务（按模块）

| 模块 | 本轮实际执行到哪一步 | 结论 |
| --- | --- | --- |
| 教务（郑州）真实登录 | 网络实测 Windows+模拟器；真实登录页 HTML 分析；虚构错凭据 App UI 实测（我的→教务系统→登录教务账户 & 首次引导 step1 两入口） | **真实业务验收通过仅限「错误凭据→用户名或密码不正确」**；正确账号成功=外部条件阻塞 |
| 教务 课表/成绩/学业、会话保存/重启/过期 | 代码审查 + 合成单测；无真实成功登录 | 未验证（外部条件阻塞） |
| 学习通、学习通通知、后台同步、PU、洗衣、电费、喝水 | 实际看到各处「未接通」提示；代码无 API | 未实现（不是本轮账号能解） |
| 手动课表 | 空态实截；离线测试；未做加/改/删完整实操（无数据） | 已实现；部分实际界面验收；真实业务未验 |
| 其他 | 见 UI-PARITY | — |

> 详细逐项证据（iOS 源码行号、截图文件名、差异、复测）见 `docs/harmony/UI-PARITY-2026-12-15.md` 与 `docs/harmony/ACADEMIC-LOGIN-2026-12-15.md`。
