# 构建泥石

面向需要自行构建的开发者。使用说明与功能截图见 [README.md](README.md)。鸿蒙工程见 [harmony/BUILD.md](harmony/BUILD.md)。

## 环境

- JDK 17
- Android SDK Platform 36、Build-Tools 36.0.0、Platform-Tools
- Gradle 8.14.3，使用仓库内的 wrapper

在 Android Studio 中打开项目，或设置 JAVA_HOME 并创建本机 local.properties，将 sdk.dir 指向 Android SDK。SDK、JDK 的路径由你的安装位置决定，不需要开发者原来的目录。

## 构建

~~~powershell
.\gradlew.bat testDebugUnitTest
.\gradlew.bat :app:assembleDebug
.\gradlew.bat assembleRelease
~~~

Debug 产物位于 app/build/outputs/apk/debug/。Release 位于 app/build/outputs/apk/release/，默认只包含 arm64-v8a。项目不再内嵌 Python 运行时，构建机不需要 Python。

## 服务配置和签名

将 water.properties.example 复制为 water.properties，可覆盖项目内置的慧生活798默认网关与客户端标识。缺失覆盖文件时仍可构建，并使用内置默认配置；真实配置文件不进入版本管理。

将 keystore.properties.example 复制为 keystore.properties，填写自己的签名密钥路径和凭据。没有签名密钥时生成未签名 Release 包；发布可安装包需要正式签名。密钥库、密码和本机配置不得提交。

## PR 试装包

Android PR 构建中的 `nishi-qa-apk` 使用独立包名 `com.fengkao.timetable.testrepo`，可与正式版并存。它以调试密钥签名，仅用于试装和测试，不能覆盖正式版。不同 PR 构建若使用不同调试证书，安装前可能需要卸载旧 QA 包；不要为此卸载正式版。QA 会联网，演示请用下文的离线演示包。

iOS PR 构建在 GitHub Actions 的 macOS runner 上运行模拟器测试，并输出两个**未签名** IPA：轻量侧载版（仅主 App）与完整构建（含小组件）。IPA 生成成功不代表能直接在 iPhone 上安装；需要按所选的分发方式签名和配置设备。在无需小组件时，优先用轻量侧载版做安装验证。

## 离线演示与截图

~~~powershell
.\gradlew.bat :app:assembleDemo
adb install -r app/build/outputs/apk/demo/app-demo.apk
adb shell am start -n com.fengkao.timetable.demo/com.fengkao.timetable.demo.DemoActivity --es screen profile
~~~

演示包拥有独立 applicationId（com.fengkao.timetable.demo），使用生产界面与虚构数据，移除了联网权限。安装后从桌面打开「泥石 · 演示」即可免登录进入首页。点「喝水」可试用选择设备、输入编号绑定和模拟启动。

通过 ADB 启动时，screen 可选 welcome、login、water、water-login、wash、wash-login、electricity、learning、grades、profile、express-sample。重新选择页面前先结束演示 Activity 或停止演示包，避免旧页面状态保留。

截图显示示例数据，只用于介绍功能。演示包不要作为正式服务安装包发布。

## 快递取件专项测试

运行 `./gradlew :app:assemblePickup` 生成 `app/build/outputs/apk/pickup/app-pickup.apk`。桌面名称「泥石·快递测试」，包名 `com.fengkao.timetable.pickupqa`，使用本机调试证书签名，能与正式版和通用 QA 包共存。打开后直达快递页，左上角返回可进入普通首次设置。此包会联网，直接复用实际快递服务，不包含演示账号。不要作为正式版发布。

### 云端构建与验证

1. 在 GitHub Actions 中打开 `Android Build & Unit Tests`，选择测试分支，勾选 `pickup`，将 `pickup_ui_run` 留空。任务运行 Debug、QA、Pickup 单元测试，检查包名、证书、启动入口、架构和演示数据隔离，另做 QA 及未签名 Release 构建检查。
2. 下载 `nishi-pickup-apk`，解压得到 APK 和 SHA-256 校验文件。本次云端使用独立包名 `com.fengkao.timetable.pickupqa.inline`，桌面名为「泥石·菜鸟内测」。它可以与正式版、「泥石·驿站测试」、「泥石·快递云测」和本机快递测试包共存，账号和权限各自独立。不同构建可能使用不同的临时证书，签名冲突仅涉及相同包名的旧测试包。卸载会清除该包的数据。
3. 要在云端复验界面，在同一工作流选择测试分支，将上次构建的数字运行编号填入 `pickup_ui_run`，取消勾选 `pickup`。如需复测上一版「泥石·驿站测试」与「泥石·菜鸟内测」的数据隔离，可在 `previous_pickup_run` 填入仍有 Nishi-1.3.2-Station-Test.apk 产物的驿站测试构建编号。此任务使用已构建的 APK，校验文件后和正式版 v1.3.2 一同安装到一次性 Android 11 和 Android 15 模拟器。离线演示包仅保留 3 天，过期后需要先重新运行第 1 步。
4. 仅需复查未登录网页时，填入同一 APK 的构建编号并勾选 `pickup_web_only`。这条路径只安装快递专项 APK，检查菜鸟出库码、淘宝驿站和淘宝网页登录三个公开入口。日志仅记录控件类别，不提交任何网页表单，不生成截图。
5. 在 `pickup-ui-results-api30` 和 `pickup-ui-results-api35` 查看合成数据截图。云端不传入真实手机号、登录凭据或签名密钥。实际测试包会以未登录状态在泥石内打开菜鸟公开页，仅记录页面是否显示登录控件，不填写任何信息或保存网页截图。合成条码解码通过仅说明显示内容与样本一致，真实出码及取件仍取决于平台授权和驿站核验。

如需验证界面，可以运行 `./gradlew :app:assembleDemo`，安装演示包后以 `--es screen express-sample` 启动 `DemoActivity`。可追加 --ez unbound true 查看菜鸟待认证状态。三个平台的包裹及四个入口的码都是本地虚构样本，无法取件。正式版和快递专项包不包含此入口。运行 `./gradlew :app:testPickupUnitTest` 可检查登录、账号切换、短信识别、查询与码值刷新。

## Widget 适配

2×2、4×2 是启动器网格规格，实际外形取决于桌面行列与屏幕比例。当前实现按屏幕方向选择宿主宽高；Android 12 及以上对异常偏高的格子限制卡片高度，标准桌面上的正常缩放继续保留。Android 8–11 使用宿主原始尺寸。

## HarmonyOS

用 DevEco Studio 打开 `harmony/`，不要打开仓库根目录。主机侧检查：

```powershell
node harmony/scripts/check.mjs
```

未签名 HAP 不能直接安装到普通真机。签名材料、证书和本机 SDK 路径不得提交。

## 验证边界

单元测试使用本地模拟服务验证协议与状态处理。模拟器截图不证明真实短信、支付、洗衣设备或现场启动成功；发布前应在支持的现场设备上进行相应验证。
