# 鸿蒙版 iOS 对照与验收记录 · 2026-12-16

当前进度保存在 `dot/harmony-parity` 的本地工作区，包含未提交和新增的文件。界面和业务按仓库 iOS 版核对。主屏可参考 [iPhone Air 的 7 张截图](evidence/ios/)，二级页按 SwiftUI 源码核对。底栏采用用户提供的平铺样式，保留系统安全区。样例数据会随日期和当前时刻变化。

## 已验证的本地构建

使用 DevEco Studio 的 Hvigor 和 SDK 26，兼容 API 12。以下是本轮集成检查点，文件保存在本地忽略目录 `.qa/resume/`。两个包均未签名，未发布。

| 模式 | 文件 | 字节 | SHA-256 |
| --- | --- | ---: | --- |
| Debug | Nishi-Harmony-checkpoint-debug-unsigned.hap | 9,182,393 | `5287E7CD219890663A01FA949182601C3DFD0C935D99608579BA9B22FB8C0FE6` |
| Release | Nishi-Harmony-checkpoint-release-unsigned.hap | 9,553,583 | `3D2B40D4165A8CBE553FCD5D35B5BB2102A811FD63A139F4D7834FD4C9297E88` |

- `node harmony/scripts/check.mjs` 在 Asia/Shanghai 和 UTC 下分别通过 396/396。覆盖本地业务逻辑、平台替身、UI 接线和静态约束。日志是 `handoff-cn.log`、`handoff-utc.log`。
- Release 包含支付宝 SDK 的 arm64-v8a 原生库 libblueshield 和 libutdid_native。模拟器 Debug 包排除这两项，真实支付在创建订单前受平台能力和构建模式限制。
- 本轮使用 1280 × 2832 的 Mate 90 Pro 模拟器。使用 HDC 覆盖安装，等旧进程退出再启动。未清空模拟器应用数据。

## 模拟器覆盖

下表文件名对应 `.qa/resume/` 下的原始 JPEG 和缩略 PNG。共用同一台模拟器，截图中的日期、上课进度和待办数量按当时的中国标准时间计算。

| 流程 | 观察结果 | 本地截图名 |
| --- | --- | --- |
| 底栏与首页 | 共用 49 vp 高度，移除重复底部预留。非演示空课表和演示有课状态均可启动 | weekclick-start、gradehub-demo、barServices |
| 周表、日程与月历 | 周表课程块点击可打开当前课程，课名不再过早截断。日程可进入详情，月历显示当日课表和课程圆点 | weekclick、weekclicked、demo-agenda、demo-agenda-detail、demo-month |
| 自定义课程 | 临时课设为周三第 1–2 节、第 2 至 16 周仅单周。重启后起止周和单双周正确。切双周并延至第 3 节，第 15 周移除、第 14 周显示。删除确认后再冷启动，测试课已清理 | qa-weekinput、qa-reopen、qa-edit-after、qa-afteredit、qa-delete-confirm、qa-removed-start |
| 学期与作息 | 18 周改 19 周，第 1 节 08:10 改 08:11，重启后均保留，已恢复原值 | qa-restart-19、qa-time-restarted、qa-restore-18 |
| 学习 | 演示本学期 7 门、绩点 3.97、19.5 学分，前一学期 5 门、3.85、15 学分。考试、公告、已选按分段展示，课程和教师可检索 | gradehub-learn、learn-previous、exams-current、news-current、selected-final |
| 通知与待办 | 未读数、待完成与已截止分组、完成操作。到期项随时间归组 | learn-tasks、doneGrouped |
| 个人与登录 | 教务、学习通和 PU 口袋入口，个人页、宿舍服务及电费入口 | profTop、profServices、profileElectric、pufirst |
| 离线校园服务 | 水设备手动添加、演示状态，洗衣套餐、确认和演示订单详情 | waterAdded、waterDemoRun、washSheetA、washReviewA、washAfterDemo、washReceipt |

## 同步与本地数据

- 教务同步汇总多学期成绩、考试、公告、已选与学业概览，单项失败保留相应缓存。退出只清理教务来源的课表。不同学习通账户使用独立通知记录。
- 学习通课表先落地，通知暂时不可用时保留已导入课表。连接记录分块保存在系统 Asset Store，设备解锁后可读，关闭跨设备同步，不存登录密码。受保护记录通过正常读取确认后才标记为已连接。缺块、过期、切换账号、存储失败、退出中断和演示切换有离线回归。
- 演示课表、学习数据和宿舍设备独立于个人数据，演示时不写真实桌面卡片。时间线上的演示信息不作为真实学校业务证据。

## 验收边界

尚未做真机签名安装、真实账号登录与重启、真实通知和档案、PU 活动、实地扫码、设备启停、短信、真实订单或支付。实际商户、设备与账号流程需要用户本人在授权环境验证。学习通会话的分块与恢复以本地替身验证，仍需设备上正常登录后复核。系统状态栏、字体、授权弹窗、选择器和分享方式存在平台差异。当前记录不能证明全量界面和业务已逐项一致。

---

## Neon 四路并行接力验收（2026-12-16 14:10–14:42）

本轮由 Antigravity（Gemini 4 Neon XHigh）4 路互斥并行（`schedule` / `campus` / `home` / `integration`）在既有工作区接力完成并合流，保留既有检查点包不覆盖，所有改动均留在本地工作区（未提交、未推送、未发布）。

### 1. 本轮最终未签名构建（`.qa/resume/`）

使用 DevEco Studio Hvigor + SDK 26（兼容 API 12），双模式均 `BUILD SUCCESSFUL`，未签名：

| 模式 | 文件 | 字节 | SHA-256 | 原生库（`.so`） |
| --- | --- | ---: | --- | --- |
| Release | `Nishi-Neon-release-unsigned.hap` | 9,919,279 | `2591D3764B9007481C3ADFC248E3A074E660E6DA1B7755FFBCFFCD3492C49428` | `libs/arm64-v8a/libblueshield.so`, `libs/arm64-v8a/libutdid_native.so` |
| Debug | `Nishi-Neon-debug-unsigned.hap` | 10,058,775 | `ABA776FF8AE61538E7A990CA437CEEEBBB52F45F5511F1D75166A389E09E1DA7` | 无（模拟器调试包按配置排除 arm64 原生库） |

- 离线全量测试 `node harmony/scripts/check.mjs`：`TZ=Asia/Shanghai` **436/436 通过**，`TZ=UTC` **436/436 通过**（较上轮基线 396 新增 40 条行为与回归测试；日志见 `.qa/resume/neon-cn.log`、`neon-utc.log`）。
- `git -c core.safecrlf=false diff --check` 通过（0 格式/冲突问题）。

### 2. 本轮合流的核心改动（对照 iOS 源码）

- **课表锚点、14 天日程、学习通缺节与桌面卡片（`schedule`）**：
  - `ScheduleModel.teachingDay` 改用真实 ISO 星期，分离 7 天计周锚点（`weekStartISO`）与周一对齐展示锚点（`weekDisplayStartISO`），新增 `teachingDateFor` / `dayPlanForDate`，同步更新 `IOSHomeModel.rowsOn` 与 `dashboard.test.mjs`，覆盖非周一开学与跨月/跨时区边界。
  - `ScheduleParity.agendaDays` 改为对照 iOS `AgendaListView` 默认从今天起 14 天（`AGENDA_DAYS = 14`），保留主页/搜索指定日期跳转与休假/空日处理。
  - `LearningTimetable` 与 `ScheduleTermModel` 去除遇缺节即 `break` 的逻辑，按原节号覆盖、缺失沿用现有作息、异常元数据不丢弃有效课表。
  - `WidgetModel` 与 `TimetableCard` 对照 `NextClassWidget.swift`：今日有剩余课时显示「正在上课」或下一节；明日无课不再向后扫描或把后天课程标成「明天」；补齐周次/节次/起止时间并修复 ArkUI V1 `@Builder` 刷新。
- **宿舍校园服务（`campus`）**：
  - 新增 `ServiceScanGate.ts`，`WaterParity` / `WashParity` / `ServiceNative` 区分 ScanKit 临时后台遮挡与离页/退登/切演示，单飞扫码且结果至多消费一次。
  - `ServiceLoginCard` / `ServiceSession` 绑定饮水短信成功发送时的手机号，改号强制重发并保留 60s 冷却与并发防重；洗衣遵循 iOS 流程。
  - `WashParity` 定时设备初始不预选最长档位，切换端口仅保留新口可用时长，`ForEach` 键覆盖端口/时长/价格/选中态，清除按值传参 `@Builder`。
  - `ServiceSession` 退出改为先删 AssetStore 再广播断开，失败可重试；过期与跨演示/跨账号请求防误清退；导出 `campusModeChanged(enabled)` 并已接入 `Index.switchDemo`。
  - `ElectricityParity` / `ServicesPage` 改为按稳定房间 ID（`roomVerify || roomName`）跟踪选中房间与摘要，演示/真实缓存隔离，清除缓存保留绑定户号与房间 ID。
- **首页、PU 口袋与欢迎页（`home`）**：
  - `Dashboard` 按分钟边界对齐刷新倒计时、上课状态与待办到期，消除 `@Builder` 按值传参旧值，点击今日课程始终解析最新课表对象，保持 49vp 共用平铺底栏。
  - `PocketBoard` / `PocketCards` / `PocketProtocol` 粘贴分享链接改为非破坏性弹层并保存/恢复主列表快照（返回不再空白）；抽取 `@Prop` 驱动 `@Component` 卡片与按钮（修复 ArkTS `PocketActionButton.active` 属性名冲突）；扫码确认显式展示代签活动、操作环节与代签同学且刷新不静默切换目标；补齐活动详情倒计时/指标/规则、日历全量与我的切换/今天跳转、学分认定树/记录/详情等可离线实现的 iOS 结构。
  - `WelcomeScreen` 新增 API 12 `Swiper` 左右滑动手势，与分页点、继续/开始使用、跳过引导和 `Index.ets` 的 `onPrevious` 持久化严格同步。
- **通知详情、iOS 课程笔记、个人页与集成（`integration`）**：
  - `NoticeCenter` + `AcademicBook` 实现独立 iOS 风格「通知详情」页（标题/正文/安全附件卡/标为未读与已读/归档与取消归档/打开学习通），硬件返回键优先退出详情并保留原列表 Tab/筛选/搜索；不落盘也不加载任意附件外链。
  - `CourseNotes` 按 `CourseSheets.swift` 切换为纯 `nishi_ios_*` 色彩与圆角分组卡片，加入内联分段类型切换（作业/笔记/考点）与快速输入添加，保留图片、提醒和未保存退出拦截。
  - `TeachingLoginScreen` 落实用户需求 **R-001**，将首次登录页主图标替换为 Nishi 应用图标（`app_icon`）。
  - `Index.ets` / `ProfilePage.ets` / `IOSLearningHeader.ets` / `AcademicPanel.ets` 完成 `campusModeChanged`、`WelcomeScreen.onPrevious`、退出演示时 `restoreTeaching` 恢复及 ArkUI V1 导出按钮/搜索分割线响应修复。

### 3. Mate 90 Pro 模拟器实测覆盖（`.qa/resume/neon-01..20.{jpeg,png}`）

覆盖安装 `Nishi-Neon-debug-unsigned.hap` 至 `127.0.0.1:5555`（未清应用数据、未执行真实登录/短信/扫码/下单/支付），按路径逐项实测并留图：

| 流程 | 实测结果 | 截图前缀 |
| --- | --- | --- |
| 非演示冷启动 | 正常启动至第 15 周空课表首页，49vp 平铺底栏无多余缝隙，待办显示「暂无待办」 | `neon-01-home-live` |
| 演示首页与实时倒计时 | 演示态第 7 周正在上课卡片自动从「剩 19 分钟 (82.7%)」跳至「剩 18 分钟 (83.6%)」，三指标卡与今日 3 节课正常 | `neon-02-home-demo` |
| 课程详情与 iOS 课程笔记 | 演示课程详情纯 iOS 分组卡片，已完成笔记绿勾+删除线、作业/笔记/考点内联分段、快速输入框与「添加图片或提醒…」均渲染无溢出 | `neon-03-course-detail-notes` |
| 课表三视图 | 周表课块清晰；日程按今天起顺排展示（12月16日今天起）；月历高亮当日并列课程 | `neon-04-schedule-week`、`neon-05-schedule-agenda`、`neon-06-schedule-month` |
| 学习与独立通知详情 | 学习页 3.97 绩点与 3 未读入口；进入通知点击待办推入独立「通知详情」（正文+安全附件卡+标为未读/归档）；点击「标为未读」即时切换「未读」红标与「标为已读」；系统返回键退回「学习通通知」原「待办」Tab 而非退出通知中心；「通知」Tab 6 条分组列表正常 | `neon-07-learning-demo`、`neon-08-notice-list`、`neon-09-notice-detail`、`neon-10-notice-back`、`neon-11-notice-inbox` |
| 校园服务与双入口 | 服务 Tab（电费 42.6 度 / 饮水 / 洗衣）与「我的→宿舍与校园服务」双入口均正常进入子页；演示洗衣设备详情可选套餐 | `neon-12-services-hub` ~ `neon-16-services-wash-timed`、`neon-17-profile-demo`、`neon-18-profile-services` |
| PU 口袋与退出演示恢复 | 「我的→PU 口袋」正确显示郑州师范学院与离线演示拦截提示；关闭离线演示开关后恢复至原非演示空课表首页，真实状态零污染 | `neon-19-pocket-entry`、`neon-20-home-restored` |

### 4. 仍受外部条件限制 / 未验证范围

- **未做真机签名安装与真机运行**：所有 HAP 均未签名；真机 Form Kit 桌面卡片渲染与支付宝 `arm64-v8a` 真实调起未在真机验证。
- **未做真实账号与真实外部业务验收**：正方教务真实成功登录、学习通真实登录/拉取通知与 AssetStore 分块真机重启恢复、PU 口袋真实账号登录/活动列表/签到签退、电费完美校园实查、饮水/洗衣短信验证码登录/ScanKit 实地扫码/设备启停/真实订单与支付宝支付均需用户本人在授权环境下完成。
- **首次引导与 R-001 登录页真机/清数据首启截图**：本轮按约束未清空模拟器应用数据，欢迎页 `Swiper` 手势与 R-001 登录页 Nishi Logo 已通过离线单测与 ArkTS 编译，尚未在全新安装环境首启复截。
- 离线检查（436/436）与模拟器离线演示验证不代表真实业务或真机全量一致。
