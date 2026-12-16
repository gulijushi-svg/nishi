# 用户追加需求记录（待办）

> 来源：用户在 2026-12-15 接手轮交付后的直接指示。先记录，不改代码。

## R-001　登录页主图标换成 Nishi logo（待做）

- **用户原话**：发来「登录泥石」页面截图（标题下是蓝色日历图标），说「这里换成nishi logo，这个需求你先记下来」。
- **位置**：首次登录「登录泥石」页（`TeachingLoginScreen.ets` 的 `entryIntro()`，约 138–146 行）：
  `IOSIconBadge({ icon: $r('app.media.nishi_ios_calendar'), tint: …, back: …, badgeSize: 64 })`
  —— 截图里标题「泥石」上方那个 64 badge 的蓝底日历图标。
- **要求**：把该主图标换成 Nishi（泥石）的 logo，不再用日历 glyph。
- **候选资源**：`harmony/entry/src/main/resources/base/media/nishi_welcome_logo.png`（272,863B，欢迎页已有 logo）、`harmony/AppScope/resources/base/media/app_icon.png`（50,830B 应用图标）、`ios/NishiApp/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png`。
- **用户截图**：`docs/harmony/evidence/user-requirements/2026-12-15-login-logo.png`
- **状态**：已实现（2026-12-16 Neon 集成轮）：`TeachingLoginScreen.ets` 的 `entryIntro()` 已将 64vp 日历 badge 替换为 `Image($r('app.media.app_icon')).width(64).height(64).borderRadius(16)`，未改动 `importedContent()`。已通过 `ios-notice-detail-notes.test.mjs` 与 Release/Debug ArkTS 编译；因本轮遵守不清空模拟器数据约束，待全新安装首启时复截确认。
- **验收**：重截「登录泥石」首屏，标题上方为 Nishi logo，其余布局不变；回归 297 测试。

## 2026-12-15 20:30–21:00 追加反馈（用户逐条截图）

| 编号 | 用户反馈 | 处理 |
| --- | --- | --- |
| R-002 | 顶部状态栏与内容区颜色割裂（状态栏白、canvas 灰） | 已修：`EntryAbility.syncSystemBarColors`，浅 #F2F2F7 / 深 #000000，随外观切换；图 harmony-77、70 |
| R-003 | 深色模式配色不适配、丑蓝 | 第一批：dark sched_more/add/export/pencil/qr 修复 + 逐页深色图 70–76/80–83；第二批（21:00）：`dark/nishi_ui.json`、`nishi_service.json`、`nishi_welcome_colors.json`、`schedule_color.json`、`color.json` 由蓝灰旧调色板换成 iOS system dark 中性色（#000/#1C1C1E/#2C2C2E/#F5F5FA/#6CB3FF…）；已跑 palette 对比度测试通过 |
| R-004 | 导航标题要像 iOS 居中，不是左对齐大标题；修后「我的」卡片被标题栏压住 | 已修：IOSInlineNavigationBar 覆盖 16 Profile+3 学习二级+2 AcademicPortal+4 SchedulePreferences；IOSLargeTitle 独立占位；图 90–95 |
| R-005 | PU 口袋还显示「当前版本暂不可用」 | 已改为可点入口 + iOS 登录页/第二课堂我的骨架（仍提示尚未接通，因 protocol 未接）；协议层 PocketProtocol.ts 已合成单测；待接 UI |
| R-006 | 服务（喝水/洗衣/电费）、学习通 UI、后台同步等其他服务还没开通 | 学习通 UI 接线（task-12）、电费+饮水洗衣协议层（task-10/11 已交付）、后台同步/学期作息（task-13）已排入 |
| R-007 | 液态玻璃做不了就算了，做成用户发的简单平铺 tab bar 那样 | 用户已放宽液态玻璃要求；底部 dock 要改为 iOS 真实截图里的平铺整条栏（非浮动胶囊），首页按 `2026-12-15-ios-home-real.jpeg` 对齐；待做 |
| R-008 | 要求按用户 iOS 真实首页截图从头到尾复刻 | 截图归档 `docs/harmony/evidence/user-requirements/2026-12-15-ios-home-real.jpeg`；平铺 tab bar + 首页数据态布局列入下一项 |
