# .qa/ui/screens 索引

全部 1280×2832（HarmonyOS Emulator）。hash 为 sha256 前 16 位。详见 `../screen-ledger.md`。

| 文件 | 内容 | sha256/16 |
| --- | --- | --- |
| harmony-01-home.jpeg / harmony-01-home-after.jpeg | 首页 空态 / F1 修复后 | 5fde1494266ce99b / baf4151a94511e9c |
| harmony-02-schedule-week.jpeg / -after | 课表-周表 / F2 修复后 | c14301ff19bc3730 / c85f7224a71a52b7 |
| harmony-03-schedule-agenda.jpeg / -after | 课表-日程 / after | 837b0c3f01b37d1d / 18f3f41d395861b0 |
| harmony-04-schedule-month.jpeg / -after | 课表-月历 / after | 71daf0676eb355ae / eb81912a9101ad55 |
| harmony-05-learning.jpeg / -after | 学习 空态 / F2 修复后 | 21ec8280cc011f31 / 04be6f7f2e1729c4 |
| harmony-06-services.jpeg / -after | 服务 / after | 5a91dad4697bfd9e / d2d68c3ca5878426 |
| harmony-07-profile.jpeg / -after | 我的 首屏 / after | fec26cad608d8c8e / a23c16e699ababc8 |
| harmony-07b-profile-scroll.jpeg | 我的 滚动后 | daa27146a11d2ce1 |
| harmony-20-schedule-prefs-term.jpeg | 学期设置 | 76ea5171e4971e40 |
| harmony-21-schedule-prefs-period.jpeg | 上课时间 | c6bd1be07a7534e0 |
| harmony-22-course-manage.jpeg | 管理已添加课程 | 25c1537e75075705 |
| harmony-23-teaching-account.jpeg | 教务系统账户 | 4b36380cdb8297d9 |
| harmony-30-learning-exams.jpeg | 学习→考试 | 70124d204b935af3 |
| harmony-31-learning-notices.jpeg | 学习→公告 | 1bd1d1b49c4b4e6e |
| harmony-32-learning-selected.jpeg | 学习→已选 | 41ae8f51c04308bf |
| harmony-33-notice-center.jpeg | 学习通通知 | f0e10152dbb5b181 |
| harmony-34-services-water.jpeg | 喝水 | 4f07b5b58986cfdd |
| harmony-35-services-wash.jpeg | 洗衣 | 2f532cfc22f91057 |
| harmony-36-electricity-bind.jpeg | 宿舍电费 | 27488019520cd1bd |
| harmony-40-schedule-menu.jpeg | 课表 ⋯ 菜单 | 641803dd3c9b6273 |
| harmony-41-week-sheet.jpeg | 周次/学期 sheet | 00e3060242176dd9 |
| harmony-42-arrange-mode.jpeg | 画布排课 | d01866a9c196791e |
| harmony-43-add-course-attempt-no-dialog.jpeg | 日程 + 点击后（弹层未出现） | 684532480b3d6076 |

iOS 参考截图在 `../ios-screenshots/`（ios-01…07，1260×2736，来自 run 49466141799 artifact，见 manifest.json）。
`../work/` 为修前放大 crop、坐标 grid 等过程图，非交付截图。

## 第2轮（task-5）新增

| 文件 | 内容 |
| --- | --- |
| harmony-01-home-r2.jpeg … harmony-07-profile-r2.jpeg | 7 主屏，IOSIconBadge colorFilter 修复后（含 profile 周末图标） |
| harmony-30-learning-exams-r2.jpeg / -31-learning-notices-r2 / -32-learning-selected-r2 | 学习二级空态（iOS 文案） |
| harmony-44-add-course-sheet-agenda.jpeg | 日程 → ＋ → 添加课程 sheet（8 字段全） |
| harmony-45-add-course-sheet-month.jpeg | 月历 → ＋ → 添加课程 sheet |
| harmony-46-search-sheet.jpeg | ⋯ → 搜索课程 → 搜索 sheet |

## 第3轮（task-6）新增

| 文件 | 内容 |
| --- | --- |
| harmony-50-welcome-page1.jpeg | 首次启动 3 页引导 page1 课表与上课进度（bm clean 后） |
| harmony-51-welcome-page2.jpeg | page2 成绩、考试与待办 |
| harmony-52-welcome-page3.jpeg | page3 水电与校园洗衣（开始使用） |
| harmony-53-login-learning.jpeg | 登录泥石 登录页，默认 学习通 |
| harmony-54-login-academic.jpeg | 点 教务系统 tab 后的凭证表单 |
| harmony-55-welcome-restart.jpeg | 「再看一遍引导」→ 回 welcome page1 |
| harmony-56-login-via-skip.jpeg | 首屏「跳过引导」→ 直接登录页 |
| harmony-57-manual-after-login-page.jpeg | 登录页→教务系统→滚到底→「仅手动使用课表」→ 首页（completed manual） |

## 第4轮（task-8）新增 — PU 口袋

| 文件 | 内容 |
| --- | --- |
| harmony-60-home-pu-entry.jpeg | 首页 PU 口袋入口：新副标题 + chevron（可点） |
| harmony-61-pocket-login.jpeg | PocketPage 未登录 PocketLoginView |
| harmony-62-pocket-login-filled.jpeg | 填账号/密码 + 显示密码态 |
| harmony-63-pocket-login-unconnected.jpeg | 点登录→「尚未接通 PU 口袋登录服务，未发送请求」 |
| harmony-64-dark-pocket-login.jpeg | 深色 PU 登录 |

## 深色审计 / 导航标题 新增

| 文件 | 内容 |
| --- | --- |
| harmony-70-dark-home.jpeg | 深色首页（状态栏 #000） |
| harmony-71-dark-schedule-week.jpeg … 73-dark-schedule-month.jpeg | 深色课表三视图（sched_add/more 深色变体修复后） |
| harmony-74-dark-learning.jpeg | 深色学习（export 白） |
| harmony-75-dark-services.jpeg | 深色服务 |
| harmony-76-dark-profile.jpeg | 深色我的 |
| harmony-77-light-after-statusbar-fix.jpeg | 浅色状态栏 #F2F2F7 与 canvas 同色 |
| harmony-80-dark-welcome-page1.jpeg … 82-dark-welcome-page3.jpeg | 深色欢迎 3 页 |
| harmony-83-dark-login-learning.jpeg | 深色登录页（学习通） |
| harmony-90-inline-term-settings.jpeg | 学期设置：居中 inline 标题 |
| harmony-91-inline-teaching-account.jpeg | 教务系统账户：居中 inline 标题（无遮挡） |
| harmony-92-inline-profile-fixed.jpeg | 我的：居中标题独立 44 高，卡片完整不被遮 |
| harmony-93/94/95-inline-home/learning/services.jpeg | 主顶「泥石/学习/校园服务」居中检查 |



