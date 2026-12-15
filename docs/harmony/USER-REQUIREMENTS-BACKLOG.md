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
- **状态**：待实现（未改代码）。实现时同步确认另一个「课表已导入」成功页的同款 `nishi_ios_calendar` badge（TeachingLoginScreen.ets:182-183）是否也需要同改——用户只指了登录页主图标，先只按截图位置做，勿扩大。
- **验收**：重截「登录泥石」首屏，标题上方为 Nishi logo，其余布局不变；回归 297 测试。
