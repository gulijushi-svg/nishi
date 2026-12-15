# 原生验收：对照 Android 1.3.2

Android 唯一基线：[`v1.3.2` / `41eb036`](https://github.com/gulijushi-svg/nishi/tree/v1.3.2)。以这个版本的 release 实物和源码为准，README 旧图只作辅助；例如旧初次设置截图写 30 分钟，但这个版本的 `SyncScheduler.PERIOD_LABEL` 为 6 小时。

## 1. 确认跑的是这个改动

1. 在 DevEco Studio **Open** 选包含 `AppScope/app.json5`、`build-profile.json5` 和 `hvigorfile.ts` 的工程根目录。IDE 首次同步后，确认有 Huawei HarmonyOS SDK，不是只有 OpenHarmony SDK 或独立 npm Hvigor。
2. 记录 DevEco Studio Build 版本、SDK 编译版本、设备系统版本、分辨率/字体比例与 Git 提交。先在模拟器运行 `entry`，随后用独立 QA 真机调试。应用桌面名应是「泥石」；测试 bundle 是 `com.fengkao.timetable.harmony`。
3. 构建输出要看到 `BUILD SUCCESSFUL`，记录 HAP 文件与 SHA-256。实机只用本机的调试签名，不把证书、密码或签名配置发进仓库。编译、安装和运行是三项，不可用离线检查替代任何一项。
4. 应用数据与签名隔离。初次设置需要一个新的 QA 安装；不要清除已使用的真实账户或课表。记录 Build 窗口开头的第一条源文件报错及行号，分享日志前去掉本机路径和敏感信息。

## 2. 五步初次设置

- 浅色和深色、正常字体和放大字体分别验证。每步都截上部页眉、完整表单和底部 CTA，不用带账号密码的截图。对照 `WelcomeScreen.kt`、`SettingsComponents.kt` 和 `docs/screenshots/welcome*.png`；同一逻辑宽度比较内容顺序、字号层级、间距与触控，不比较系统状态栏图标。
- **欢迎**：顶部「初次设置」与 1 / 5、五段进度条、居中原版泥石图标、课程/喝水/洗衣三行、底部「开始设置」。
- **教务**：保持原用户名、密码、记住密码、登录并导入与「稍后登录，继续设置」。真实账号连接尚未接通时不得接受输入、弹通知或发请求；验证能返回和暂缓。已同步的本地课表不代表账号已登录。
- **服务**：只有喝水、洗衣、学习通三项，标注可选。点未连接的服务不会假登录、假发短信、主动开相机或支付。
- **偏好**：显示周末、自动更新、第一周第一天、学期周数、上课时间。显示周末、日历和课时编辑确认后回跳同一步；自动更新必须说明缺真实认证/后台接入，请勿当作已运行。
- **完成**：核对真实账户状态与已保存偏好，验证关闭重开能恢复未完成步骤且完成后不回到第一步。不能进入未实现的仿制登录页或标记已登录。

## 3. 原课表卡片

在鸿蒙真机桌面添加「下一节课」(2×2) 和「下一节课 · 今日概览」(2 行 × 4 列)。这是 Form Kit 显示，Previewer 单独跑应用并不能验证系统传入数据：

| 用一个独立 QA 课表构造状态 | Android 比对点 |
| --- | --- |
| 首次打开、无数据 | 「课程表」「打开 App 同步课表」；不能显示示例用户/课或旧用户名 |
| 明天有课/今天没有课、学期外 | 正确区分「今天无课」「假期中」，茶杯与下一次课程；宽版仍呈现标题、开始时刻、课名和教室 |
| 距开课超过 20 分钟、20 分钟以内 | 橙色「下一节课」/蓝色「即将上课」，大数字、课名独占一行，教室单独一行 |
| 上课中 | 绿色「正在上课」，剩余分钟、进度环、教室，横版高亮对应课程 |
| 下课后且距离下一课大于 20 分钟 | 紫色「已下课」，取刚结束的课名，不预报错课 |
| 今天课程结束 | 暖色「课程已结束」「辛苦啦！」，历史行可辨识并保留今日列表 |
| 长课名、重叠、移动/删除、隐藏、夜间、系统大号字 | 时间列对齐，行数不超过 4，先牺牲教室缩写而非时间；隐藏课程、教师、账号和凭据从不出现在卡片数据里 |

用虚构名称和时间做数据，不改真实设备的时间、账户、通知规则。放一节在当前时间后几分钟，并留在桌面观察本地计时；切后台、锁屏一段时间后回桌面再次核对。系统 Form Kit 的后台定时刷新不能当成 Android 分钟闹钟：最短的定时周期为 30 分钟、一次性后续刷新至少 5 分钟且受配额与可见性限制；[官方说明](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides-v5/arkts-ui-widget-update-by-time-V5/)。这并不证明显示计时会按照预期重绘，重进、跨分钟和归零后的变化都要在真机上验收。

记录打开卡片时应用已运行和未运行两种情况。目标至少能进课表，不触发任何支付、报名、设备控制或授权弹窗。原 Android 卡内课程行可点进课程详情；直达精确详情未经真机验证时不能标记完成。第三张 Android「喝水 · 2×2」需要真实绑定及受确认的启动接口；预览不注册伪卡，不发实际启动请求。

## 4. 可安全记录的设备证据

连接的 QA 设备在 DevEco Studio 用截屏按钮，也可按[华为官方方法](https://developer.huawei.com/consumer/cn/doc/doccenter-deveco-studio/ide-hmos-screenshot)在干净画面运行：

```sh
hdc shell snapshot_display -f /data/local/tmp/nishi-qa-cards.jpeg
hdc file recv /data/local/tmp/nishi-qa-cards.jpeg ./nishi-qa-cards.jpeg
```

保留本次构建号、图片名（如 welcome-1-dark、preferences-large、compact-soon、wide-active）和未通过项。ArkTS 公开 API 的宿主检查、Hvigor schema、离线业务测试以及本地模型截图都不等于真实 HarmonyOS SDK 编译、设备安装或系统渲染。

云端官方 npm Hvigor 6.26.22 曾进入构建前检查，但停于 `00303217 Invalid value of 'DEVECO_SDK_HOME'`；此现象不意味着用户电脑上同样缺 SDK。无完整官方 SDK 的运行不产出或签名 HAP。
