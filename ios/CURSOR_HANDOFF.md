# Nishi iOS (SwiftUI) — Antigravity ↔ Cursor 协作分工说明

本目录（`ios/`）为泥石 Android `1.2.1`（`f1ddba3`）的纯原生 SwiftUI iOS 移植工程。为避免双方改同一文件产生冲突，目录严格划分如下。

## 1. 目录所有权（Strictly Disjoint Ownership）

| 目录 / 文件 | 归属 | 职责 |
| :--- | :--- | :--- |
| `ios/.gitignore`, `ios/project.yml`, `ios/CURSOR_HANDOFF.md`, `.github/workflows/ios-build.yml` | **Antigravity** | 工程生成（XcodeGen）、CI 编排与文档 |
| `ios/NishiCore/**` | **Antigravity** | 全部领域模型、加解密、解析器、URLSession API 客户端、Keychain/本地存储、DemoFixtures/DemoServices、SwiftPM 单测 |
| `ios/NishiApp/Resources/**`, `ios/NishiApp/DesignSystem/**`, `ios/NishiApp/App/**` | **Antigravity** | 应用壳、`AppEnvironment` 状态根、主题色板（`NishiTheme` / `NishiCoursePalette`）、通用组件 |
| `ios/NishiApp/Features/Home/**`, `ios/NishiApp/Features/Schedule/**` | **Antigravity** | 首页实时进度卡片 + 课表（周表/日程/月历/课程详情/笔记/自定义课程） |
| `ios/NishiAppUITests/**` | **Antigravity** | 模拟器自动截图 UI 测试 |
| `ios/NishiApp/Features/Auth/**` | **Cursor** | 欢迎引导页、学习通账号密码登录、教务系统登录（含 `WKWebView` 网页登录导入 Cookie） |
| `ios/NishiApp/Features/Learning/**` | **Cursor** | 学习 Tab：学期切换、成绩单/GPA/加权均分、课程分类统计图表、考试安排、教务公告、已选课程 |
| `ios/NishiApp/Features/Notices/**` | **Cursor** | 学习通三层通知中心：待办事项（作业/考试/标记完成）、课表异动提醒、全部通知（未读/归档/附件预览） |
| `ios/NishiApp/Features/Services/**` | **Cursor** | 校园服务 Tab：宿舍电费（查询/楼栋模糊搜索绑定）、校园饮水（验证码+短信登录/状态/扫码绑定/启停）、校园洗衣（常用设备/SKU/加购/订单/倒计时） |
| `ios/NishiApp/Features/Profile/**` | **Cursor** | 我的 Tab：学生信息、学期起始日与周数设置、节次作息时间编辑、外观模式、缓存清理、GitHub 版本更新检查 |
| `ios/NishiWidget/**` | **Cursor** | WidgetKit 桌面与锁屏小组件（读取 `NishiLocalStore.loadWidgetSnapshot()`） |

> **协作规则**：Cursor 请只在 `Features/Auth/`、`Features/Learning/`、`Features/Notices/`、`Features/Services/`、`Features/Profile/` 和 `NishiWidget/` 内开发与新增子文件；不要修改 `NishiCore/`、`DesignSystem/`、`App/`、`Features/Home/`、`Features/Schedule/` 或 `project.yml`。

---

## 2. Cursor 可直接调用的 `NishiCore` 冻结接口

所有界面通过 `@Environment(AppEnvironment.self) private var env` 访问状态与服务：

- **模式与状态**：
  - `env.isDemoMode`（`Bool`） / `env.enableDemoMode()` / `env.exitDemoMode()`
  - `env.settings`（`AppSettings`） / `env.localStore`（`NishiLocalStore`） / `env.keychain`（`KeychainStoring`）
  - `env.schedule`、`env.gradeSnapshots`、`env.notices`、`env.pendingTasks`、`env.changes`、`env.electricitySnapshot`
- **服务协议（Live 与 Demo 自动切换）**：
  - `env.xuexitongService`: `XuexitongServicing` (`login`, `fetchNotices`, `fetchFullSchedule`)
  - `env.academicService`: `AcademicServicing` (`login`, `seedSessionCookie`, `fetchGrades`, `fetchExams`, `fetchNotifications`, `fetchSelectedCourses`, `fetchAcademicOverview`)
  - `env.electricityService`: `ElectricityServicing` (`fetchRooms`, `roomDetail`, `zones`, `buildings`, `floors`, `rooms`, `bindRoom`)
  - `env.waterService`: `WaterServicing` (`fetchCaptcha`, `sendSmsCode`, `login`, `fetchDevices`, `bindDevice`, `deviceStatus`, `startDevice`)
  - `env.washService`: `WashServicing` (`sendSmsCode`, `login`, `validateSession`, `latestUsed`, `goodsDetails`, `goodsSkus`, `attachList`, `orderList`, `orderDetail`)
  - `env.updateChecker`: `UpdateChecking` (`fetchLatestRelease`)
- **UI 设计规范**：
  - 使用 `NishiTheme` 语义色（`.canvasBackground`, `.cardBackground`, `.signalGreen/Orange/Red/Indigo/Teal`）、`.nishiCard()` 修饰符，以及 `NishiIconBadge`、`NishiStatusPill`、`NishiSectionHeader`、`NishiStatTile`、`NishiEmptyState`。
  - 入口 View 名称保持与 `MainTabView` / `NishiApp` 一致：`AuthEntryView`、`LearningEntryView`、`NoticesEntryView`、`ServicesEntryView`、`ProfileEntryView`。

---

## 3. 给 Cursor 的开工提示词（直接复制即可）

> 我们在 `feat/ios-swiftui` 分支开发泥石（Nishi）纯原生 SwiftUI iOS 版。请先阅读 `ios/CURSOR_HANDOFF.md` 与 `ios/NishiCore/Sources/NishiCore/Networking/ServiceProtocols.swift`、`ios/NishiApp/App/AppEnvironment.swift` 和 `ios/NishiApp/DesignSystem/NishiTheme.swift`。
>
> **你的分工范围（严格只改以下目录，不要改动 `NishiCore/`、`DesignSystem/`、`App/`、`Features/Home/`、`Features/Schedule/`、`project.yml`）**：
> 1. `ios/NishiApp/Features/Auth/`（扩展 `AuthEntryView`：欢迎页、学习通登录、教务账号登录 + `WKWebView` 网页登录提取 Cookie 调用 `env.academicService.seedSessionCookie`）
> 2. `ios/NishiApp/Features/Learning/`（扩展 `LearningEntryView`：多学期切换、成绩列表、GPA/加权均分、考试安排、教务公告、已选课程）
> 3. `ios/NishiApp/Features/Notices/`（扩展 `NoticesEntryView`：待办事项完成状态、课表异动卡片、全部通知筛选与详情）
> 4. `ios/NishiApp/Features/Services/`（扩展 `ServicesEntryView`：宿舍电费绑定与楼栋搜索、校园饮水图形验证码+短信登录与启停、校园洗衣设备/套餐/订单列表）
> 5. `ios/NishiApp/Features/Profile/`（扩展 `ProfileEntryView`：学期开学日期与周数设置、13节作息时间编辑、外观切换、版本更新检查）
> 6. `ios/NishiWidget/`（完善 `NextClassWidget` 小组件样式）
>
> 所有功能都要兼容 `env.isDemoMode`（使用 `env.*Service` 即可自动走离线 `DemoServices`），Push 到 `feat/ios-*` 分支后 GitHub Actions macOS CI 会自动编译、跑截图测试并打包 `.ipa`。
