<p align="center">
  <img src="app/src/main/res/drawable-nodpi/ic_app_logo.png" alt="泥石图标" width="96">
</p>

<h1 align="center">泥石</h1>

<p align="center"><strong>校园大小事，泥石搞定。</strong></p>

泥石是一款面向郑州师范学院学生的校园生活聚合应用，可以查看课程表、查询学业成绩与绩点、汇总学习通通知与待办、给课程记笔记，也可以启动校园饮水设备、扫码使用校园自助洗衣机并查询宿舍电费。仓库包含 Android、iOS、HarmonyOS 和 [PWA 网页版](pwa/README.md)源码。

[打开网页版](https://app.nishiapp.app/) · [English engineering guide and AI change log](README.en.md)

> **非官方声明**　泥石是学生个人开发的第三方客户端，与郑州师范学院、正方教务、超星学习通、慧生活 798、洗衣/电费服务提供方及 PU 口袋均无隶属或合作关系。各服务的数据以官方系统为准。选课等写操作会直接提交到教务系统，请自行确认。原生客户端在本机加密保存账号密码。网页版通过泥石服务器处理教务、淘宝等服务的登录请求，服务器加密保存会话。详情见[网页版各服务的连接方式](pwa/README.md)。

| 首页 | 周课表 | 学习 |
| :---: | :---: | :---: |
| <img src="docs/screenshots/home.png" width="240" alt="首页：下一节课与校园快捷入口"> | <img src="docs/screenshots/schedule.png" width="240" alt="周课表：一周七天对齐"> | <img src="docs/screenshots/learning.png" width="240" alt="学习：成绩查询与教务工具"> |

下面的界面图都来自离线 Demo，在 1080×2400 的 Android 模拟器上逐页打开，使用虚构数据，深色模式。不是真实用户设备截图。

## 界面

| 首页 | 日程 | 月历 | 周课表 |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/home.png" width="180" alt="首页"> | <img src="docs/screenshots/agenda.png" width="180" alt="日程"> | <img src="docs/screenshots/month.png" width="180" alt="月历"> | <img src="docs/screenshots/week.png" width="180" alt="周课表"> |

| 喝水 | 洗衣 | 电费 | 成绩 |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/water.png" width="180" alt="喝水"> | <img src="docs/screenshots/wash.png" width="180" alt="洗衣"> | <img src="docs/screenshots/electricity.png" width="180" alt="电费"> | <img src="docs/screenshots/grades.png" width="180" alt="成绩"> |

| 学习 | 我的 | 通知待办 | 课表异动 |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/learning.png" width="180" alt="学习"> | <img src="docs/screenshots/profile.png" width="180" alt="我的"> | <img src="docs/screenshots/notice-center.png" width="180" alt="通知待办"> | <img src="docs/screenshots/notice-change.png" width="180" alt="课表异动"> |

| 通知原文 | 课程详情 | 记一条笔记 | 提醒日期 |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/notice-raw.png" width="180" alt="通知原文"> | <img src="docs/screenshots/course-detail.png" width="180" alt="课程详情"> | <img src="docs/screenshots/course-notes.png" width="180" alt="记一条笔记"> | <img src="docs/screenshots/note-remind.png" width="180" alt="提醒日期"> |

| 画布排课 | 搜索课程 | 选择周次 | 课程表设置 |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/add-course.png" width="180" alt="画布排课"> | <img src="docs/screenshots/course-search.png" width="180" alt="搜索课程"> | <img src="docs/screenshots/week-selection.png" width="180" alt="选择周次"> | <img src="docs/screenshots/schedule-settings.png" width="180" alt="课程表设置"> |

| 学期设置 | 上课时间 | 已添加课程 | 同步与数据 |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/term-settings.png" width="180" alt="学期设置"> | <img src="docs/screenshots/period-settings.png" width="180" alt="上课时间"> | <img src="docs/screenshots/course-management.png" width="180" alt="已添加课程"> | <img src="docs/screenshots/sync-settings.png" width="180" alt="同步与数据"> |

| 校园服务账户 | 应用设置 | 关于 | 教务登录 |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/service-accounts.png" width="180" alt="校园服务账户"> | <img src="docs/screenshots/app-settings.png" width="180" alt="应用设置"> | <img src="docs/screenshots/about.png" width="180" alt="关于"> | <img src="docs/screenshots/login.png" width="180" alt="教务登录"> |

| 欢迎 | 课表偏好 | 即将上课 | 正在上课 | 今天无课 |
| :---: | :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/welcome.png" width="180" alt="欢迎"> | <img src="docs/screenshots/welcome-preferences.png" width="180" alt="课表偏好"> | <img src="docs/screenshots/widget-soon.png" width="180" alt="即将上课的桌面组件"> | <img src="docs/screenshots/widget-active.png" width="180" alt="正在上课的桌面组件"> | <img src="docs/screenshots/widget-idle.png" width="180" alt="今天无课的桌面组件"> |


## 功能

- **自动更新的课程表**：默认登录教务账号后自动同步课程表。显示课程时间、教师、教室及下一节课倒计时。
- **学业成绩**：底部「学习」页提供成绩查询，复用已登录的教务会话，读取当前学期成绩、学分和绩点；没有成绩时显示诚实的空状态。密码不保存，成绩数据只保存在本机。
- **教务学习工具**：「学习」页提供学业生涯、考试信息、通知消息、已选课程、板块课与 PDF 导出；不再提供个人信息工具。教务账户入口位于「我的 → 校园服务账户」。
- **宿舍电费**：「服务」页与喝水、洗衣并列，使用初始化登录时保存的教务学号查询房间余额与用电量，支持缓存和低电提醒，不要求重复绑定学号。
- **快递取件（iOS）**　「服务」和「我的 → 宿舍与校园服务」可以打开拼多多、菜鸟和淘宝的取件页，以及拼多多、淘宝的快递列表。两个淘宝入口在 App 无法打开时会尝试网页，泥石不读取包裹数据。
- **快递取件**（Android）：首页「快递」与喝水、洗衣、电费并列。登录后按待取件、运输中、已签收汇总顺丰、淘宝菜鸟和拼多多的包裹，可以按单号查询、标记已取出，也可以直接粘贴取件短信。到站可切到「身份码」出示条码或二维码。凭据只加密保存在本机。
- **PU 口袋**：首页最下方进入第二课堂。学校固定为郑州师范学院，默认预填教务学号（登录时可改为实际 PU 口袋账号），只需再填 PU 口袋密码。提供活动详情与倒计时、报名、定位文字签到、活动日历、签到员扫码、部落、消息，以及学分认定/活动案例/青年资讯/问卷调查等官方网页（仅限 `https://*.pocketuni.net` 携带会话桥接）。不包含校园生活。Android 可打开活动分享链接；iOS 从分享页「立即打开」（`puapp://`）进入对应活动。
- **学习通通知中心**：登录学习通后自动抓取作业、签到与课程公告，归并成待办、课表异动与通知原文三页，支持后台提醒、关键字搜索与归档。
- **课程笔记**：在课程详情里记作业、课堂笔记与考点，支持图片和定时提醒，到点发系统通知。
- **手动添加课程**：直接在课表网格上点选与拖拽排课，不用逐项填表单。
- **饮水设备**：一键式，零广告的启动饮水机。
- **洗衣服务**：手机号验证码登录、扫码查看洗衣机、选择洗衣模式、支付宝支付与历史订单，整合自 `Night-stars-1/wash`。
- **桌面组件**：提供 2×2 的「下一节课」和 4×2 的「下一节课 · 今日概览」，根据上课、课间、课程结束和无课状态切换显示。

| 深色周课表 |
| :---: |
| <img src="docs/screenshots/schedule-dark.png" width="240" alt="深色模式下的周课表"> |

## 使用

Android 运行环境为 8.0（API 26）及以上。当前 Release 构建仅包含 `arm64-v8a`，适用于 64 位 ARM 设备。iOS 与 HarmonyOS 工程分别位于 `ios/` 与 `harmony/`，构建说明见 [BUILD.md](BUILD.md) 与 [harmony/BUILD.md](harmony/BUILD.md)。

### 初次设置与课表同步

1. 打开应用，按「欢迎 → 教务 → 服务 → 偏好 → 完成」进行初次设置。
2. 使用学号和教务密码登录，等待首次课表获取完成。
3. 核对「第一周第一天」、学期周数和上课时间，再按需要开启周末显示。
4. 在「我的 → 同步与数据」查看同步状态、手动同步或打开「课程表洞察」。

开启自动更新需要在教务登录时勾选「记住密码并自动更新课表」。后台任务按 6 小时间隔调度，实际执行时间受网络和系统后台限制影响。

| 欢迎与设置流程 | 课表偏好 | 同步与数据 |
| :---: | :---: | :---: |
| <img src="docs/screenshots/welcome.png" width="240" alt="欢迎页面与五步初次设置"> | <img src="docs/screenshots/welcome-preferences.png" width="240" alt="周末显示、自动更新及学期作息设置"> | <img src="docs/screenshots/sync-settings.png" width="240" alt="同步状态、立即同步与课表洞察入口"> |

默认课表来源是教务直连：登录郑州师范学院教务账号后自动读取课表与成绩；学习通保留为备用登录方式。

登录页和「我的 → 同步与数据」保留「使用教务网页登录导入」作为备用。网页导入基于 `IMSX3D/Classy` 的 WebView 思路：直接打开郑州师范学院教务登录页，用户完成登录后，在已登录的 Cookie 会话中请求个人课表 `kbList`，不需要维护学校列表。

学习通账号密码使用 Android Keystore 管理密钥，通过 AES-GCM 加密保存在本机；网页导入只保留网页 Cookie，不保存教务密码。

### 服务与账户

教务、学习通、喝水、洗衣和快递使用各自的账户，需要分别登录。教务、学习通与快递账户可在初次设置或「我的 → 校园服务账户」中管理。

| 服务 | 登录与绑定 | 使用方式 |
| --- | --- | --- |
| 喝水 | 手机号、图形验证码和短信验证码；扫码或输入设备编号绑定 | 选中默认设备，点击「启动饮水设备」，随后在饮水机上选择水温并接水 |
| 洗衣 | 手机号与短信验证码；扫码或从最近使用的设备进入 | 选择洗衣模式并完成支付宝支付，随后按洗衣机面板提示操作 |
| 电费 | 复用初始化登录保存的教务学号 | 查看房间剩余电量、已用电量与供电状态；低电时可收到本地通知 |
| 快递（iOS） | 打开对应 App，无需在泥石内登录 | 拼多多、菜鸟、淘宝取件页，以及拼多多、淘宝快递列表 |
| 快递（Android） | 淘宝、拼多多、顺丰分别登录 | 查看包裹、取件码和身份码，按需开启短信和通知识别 |
| PU 口袋 | 学校固定为郑州师范学院，默认预填教务学号（可改）与 PU 口袋密码，支持短信验证 | 首页最下方进入第二课堂：活动详情与倒计时、报名、定位签到、活动日历、签到员扫码、公告、成员、部落、消息与官方 H5 网页。不含校园生活。Android 分享链接、iOS 分享页「立即打开」进入对应活动 |

扫码需要相机权限。设备控制依赖当前适配的校园服务和设备协议；电费接口是否可用取决于学校当前服务。

### 快递取件（Android）

- **按包裹取件**　进入「快递 → 包裹 → 账号」登录本人账号。平台返回完整取件码时，待取件卡片会显示码值。点按复制，取件后点「已取出」。顺丰校园账号仅提供待取列表，部分包裹没有运单号。
- **在本机识别**　把含取件码的短信或通知粘进输入框，点「添加」并确认即可，无需授权读取短信。也可在「识别设置」开启近 3 天的短信扫描或指定快递应用的通知识别。结果最多保留 7 天、100 条，不保存原文。长按可删除记录。
- **查询单号**　手动查件时只把识别出的运单号发送给相应的已登录平台。「跨平台补查」默认关闭，开启后才会将待取件中缺码的单号自动交给其他已登录平台查询。平台隐藏的码无法单靠单号还原。
- **到站出示身份码**　在「身份码」选顺丰、淘宝、菜鸟或拼多多。淘宝和菜鸟共用淘宝登录，优先使用官方网页登录。使用热点时，请核对一键登录显示的手机号。淘宝身份码支持二维码和条形码切换，菜鸟出库码单独查询。到站后按驿站提示选择，点按放大。出示真实身份码时会开启防截屏保护。请勿向他人发送身份码或登录二维码。
- **首次使用菜鸟**　从「快递 → 身份码 → 菜鸟」进入。可直接在泥石内打开[菜鸟官方网页](https://page.cainiao.com/cn-app-web/identity-code/index.html#/)，也可点「登录淘宝 → 使用淘宝网页登录」，登录后点「查看菜鸟出库码」。淘宝身份码查不到档案时，菜鸟出库码仍可单独查询。
- **需要本人确认时**　如果刚选了菜鸟，平台要求认证或认证标记无法确定，泥石会打开内置官方网页。确认账号后，有码可直接出示，网页要求开通时由本人操作。需要核对[收件手机号](https://page.cainiao.com/mcn/guoguo-act/binding.html)时可切到「淘宝驿站」查看。点「返回并查码」会重新查询，关闭网页不会被视为绑定成功。网页不自动唤起外部应用。确需官方客户端时，在「其他方式」手动选择。
- **官网登录状态**　支持网页环境隔离的系统 WebView 可以沿用本次通过验证的淘宝网页登录。它与外部浏览器的登录相互独立。若网页要求再次登录，请核对收件账号。点「其他方式 → 清除网页登录并重试」可重置这个网页环境。Android 9 及以上使用旧版 WebView 时，兼容窗口关闭后会重置网页登录。在内置菜鸟页切换网页账号不会自动替换泥石的快递账号。
- **暂时不绑定**　可以将本人收到的通知粘贴到「包裹」页，查看单件取件码。

### 学习通课表与通知

学习通账户与喝水、洗衣账户相互独立，可在初次设置的「服务」步骤或「我的 → 校园服务账户」中登录。登录后会在登录页自动导入学习通中的课程表，也可在「我的 → 同步与数据 → 从学习通导入课表」手动刷新。登录使用学习通手机号与密码；若平时只用短信登录，需要先在官方 App 设置密码。

- **首页卡片**：默认展示最新未读通知；距下一节课 30 分钟内自动切换到课程模式，也可上下滑动或点右上角胶囊切换。两种视图行高一致，切换时版面不跳动。
- **待办**：同一份作业被重复提醒多次只占一张卡，标出提醒次数并显示最近一次时间；作业与考试分别按截止时间倒计时。
- **课表异动**：调课、互调、停课与「另行通知」类公告分四类呈现。写明「改到哪天第几节」的公告可直接点「改课表」，进入时新时间与新教室已预填在课表网格上。
- **通知原文**：可按未读、作业/测验、签到、课程公告筛选，也可用关键字搜索；点击通知原地展开全文、截止时间与学习通跳转入口，支持归档。
- **后台提醒**：默认每 30 分钟检查一次新通知，首次登录只建立基线，不会为历史未读批量推送。Android 13 及以上会在登录后请求通知权限。
- **本地已读**：「全部已读」与归档只覆盖本机显示，不回写学习通服务端，避免影响官方 App 的未读状态。
- **数据范围**：只读取通知中心（作业、考试、教师与学校通知，课程公告会混在其中）；私信（IM）没有可用接口，不包含在内。

| 待办 | 课表异动 | 通知原文 |
| :---: | :---: | :---: |
| <img src="docs/screenshots/notice-center.png" width="240" alt="按作业归并后的待办列表与倒计时"> | <img src="docs/screenshots/notice-change.png" width="240" alt="调课公告的原定与新安排对比"> | <img src="docs/screenshots/notice-raw.png" width="240" alt="可按分类筛选与搜索的通知原文列表"> |

学习通密码和 Cookie 使用 Android Keystore 加密保存在本机；网络请求只读取通知列表，不执行签到或提交作业。

### 课程笔记

在课程表点任意一门课进入课程详情，即可在下方「课程笔记」里记作业、课堂笔记与考点。

- **三种类型**：同一条笔记可标为作业、笔记或考点，用颜色区分，列表按提醒时间与更新时间排序。
- **文字与图片**：可以写正文，也可以从相册插图；图片会复制到应用私有目录，原图被删也不影响。
- **查看与编辑分离**：点列表项先进入只读查看页，图片能正常查看；需要修改时再点编辑。
- **提醒**：可选「今晚 20:00」「明天 8:00」「后天 8:00」「本周末」等快捷时间，也可自定义日期与时间。到点发一条系统通知，点通知直接回到该课程详情。

| 课程详情与笔记 | 笔记编辑 | 自定义提醒 |
| :---: | :---: | :---: |
| <img src="docs/screenshots/course-detail.png" width="240" alt="课程详情页与课程笔记入口"> | <img src="docs/screenshots/course-notes.png" width="240" alt="按作业、笔记、考点分类的笔记编辑页"> | <img src="docs/screenshots/note-remind.png" width="240" alt="自定义提醒日期与时间选择"> |

笔记提醒使用精确闹钟实现；未授予精确闹钟权限时自动退化为非精确闹钟，不会静默失败。笔记与图片只保存在本机，不会上传。

### 手动添加课程

点课程表右上角「＋ → 添加课程」进入画布排课模式，直接在网格上排课，不再逐项填表单。

- 点空白格就地生成半透明草稿块，之后拖动可按涂抹范围调整节次。
- 拖草稿块上沿或下沿可拉长缩短，拖主体可换天换节。
- 只有网格里点不出来的内容才留在底部表单：课程名、教室、教师与周次预设。
- 与已有课程撞时间时草稿块转红并提示，可一键跳到最近的空位。
- 排课模式下底部导航栏自动淡出，把空间让给表单。

| 画布排课 | 排入后的课表 |
| :---: | :---: |
| <img src="docs/screenshots/add-course.png" width="240" alt="在课程表网格上点选与拖拽排课"> | <img src="docs/screenshots/schedule.png" width="240" alt="新建课程写入后的周课表"> |

### 桌面组件

长按桌面空白处，在系统组件列表中找到泥石，添加「下一节课」或「下一节课 · 今日概览」。组件读取本地课表，点击课程可进入应用查看详情。

| 即将上课 | 正在上课 | 今天无课 |
| :---: | :---: | :---: |
| <img src="docs/screenshots/widget-soon.png" width="240" alt="两种尺寸组件的上课倒计时"> | <img src="docs/screenshots/widget-active.png" width="240" alt="两种尺寸组件的上课剩余时间"> | <img src="docs/screenshots/widget-idle.png" width="240" alt="无课状态与明日课程概览"> |

[查看组件的完整状态示例](docs/screenshots/widget-states.png)，包括课间、下一节课、今日课程结束及长课程名显示。

## 从源码构建

### 环境要求

以下命令在 Windows PowerShell 中执行，工作目录为项目根目录。

| 项目 | 要求 |
| --- | --- |
| JDK | 17，配置 `JAVA_HOME`，或使用 Android Studio 的 Gradle JDK 设置 |
| Android SDK | Android SDK Platform 36、Build Tools 36.0.0、Platform Tools |
| Gradle | 使用仓库内 Wrapper，版本为 8.14.3 |

用 Android Studio 打开项目并配置 SDK 路径，或在本机 `local.properties` 中设置 `sdk.dir`。首次构建需要下载 Gradle 和 Android 依赖。

### 构建与安装

```powershell
# 构建调试包
.\gradlew.bat :app:assembleDebug

# 通过 ADB 安装到已连接的设备或模拟器
adb install -r .\app\build\outputs\apk\debug\app-debug.apk
```

Debug 构建包含 `arm64-v8a` 和 `x86_64`。应用包名为 `com.fengkao.timetable`。

### 离线演示

项目提供独立的 Demo 构建，使用示例课程、饮水设备和洗衣机展示界面，无需真实账户。Demo 清单移除了网络权限，不能执行实际同步、饮水启动或洗衣支付。

```powershell
.\gradlew.bat :app:assembleDemo
adb install -r .\app\build\outputs\apk\demo\app-demo.apk
adb shell am start -S -n com.fengkao.timetable.demo/com.fengkao.timetable.demo.DemoActivity
```

演示入口支持通过 `screen` 参数选择页面，例如：

```powershell
# 查看饮水页面
adb shell am start -S -n com.fengkao.timetable.demo/com.fengkao.timetable.demo.DemoActivity --es screen water

# 查看洗衣页面
adb shell am start -S -n com.fengkao.timetable.demo/com.fengkao.timetable.demo.DemoActivity --es screen wash

# 查看初次设置中的偏好页面（步骤从 0 开始）
adb shell am start -S -n com.fengkao.timetable.demo/com.fengkao.timetable.demo.DemoActivity --es screen welcome --ei step 3
```

### 饮水服务配置

```powershell
Copy-Item .\water.properties.example .\water.properties
```

项目已内置与 life-798 客户端一致的慧生活798默认配置；如需覆盖，再复制 `water.properties.example` 为 `water.properties`：

```properties
API_GATEWAY=https://i.ilife798.com/api/v1
API_CID=drinkwaterapp123456789
```

`API_GATEWAY` 必须是有效的 HTTPS 网关，`API_CID` 为该服务对应的客户端标识。Demo 仍使用独立的演示状态，不访问真实喝水服务。

### Release 签名

```powershell
Copy-Item .\keystore.properties.example .\keystore.properties
```

将自己的密钥库放到本机，在 `keystore.properties` 中设置 `storeFile`、`storePassword`、`keyAlias` 和 `keyPassword`，然后构建：

```powershell
.\gradlew.bat :app:assembleRelease
```

输出位于 `app/build/outputs/apk/release/`。未配置有效密钥库时生成未签名 APK，需要签名后才能安装。实际服务配置、签名凭据及密钥库均不应提交到仓库。

### 测试

```powershell
.\gradlew.bat :app:testDebugUnitTest
```

现有单元测试覆盖学期与周次计算、课表缓存、初次设置进度、校园服务接口、学习通通知解析与待办归并、组件尺寸计算等逻辑。

## 项目结构

```text
app/src/main/
├── java/com/fengkao/timetable/
│   ├── data/       课表同步、学习通通知抓取、本地存储与校园服务接口
│   ├── notify/     课程笔记的精确闹钟提醒
│   ├── ui/         课程、笔记、学习通通知、喝水、洗衣、设置及统计界面
│   └── widget/     桌面组件与状态更新
└── res/            Android 资源与组件布局
app/src/demo/       离线演示入口与示例数据
app/src/test/       单元测试
ios/                SwiftUI iOS 工程
harmony/            ArkTS / ArkUI 鸿蒙工程
docs/screenshots/   界面截图
docs/harmony/       鸿蒙对照与验收记录
gradle/             Wrapper 与依赖版本配置
scripts/            构建辅助脚本
```

界面使用 Kotlin、Jetpack Compose 和 Material 3；本地设置使用 DataStore，后台同步使用 WorkManager，笔记提醒使用 AlarmManager，课表默认从教务直连同步，教务网页导入使用 WebView。

## 许可证

本项目采用 [MIT License](LICENSE)。其他依赖的许可信息可在应用「我的 → 关于 → 开源许可」中查看。

## 致谢

感谢 [OpenAI Codex](https://openai.com/codex/) 协助改进首页、校园服务和成绩界面，优化底部标签切换，并构建和验证免登录 Demo。
