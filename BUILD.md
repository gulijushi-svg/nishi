# 构建泥石

面向需要自行构建的开发者。使用说明与功能截图见 [README.md](README.md)。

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

在 GitHub Actions 的 Android Build & Unit Tests 中手动选中 pickup，可运行三种构建类型的单元测试并下载 nishi-pickup-apk。云端包使用独立包名 com.fengkao.timetable.pickupqa.cloud 和临时调试证书，桌面名「泥石·快递云测」。可以与正式版和本机快递测试包共存。不同云端任务的证书可能不同，请勿用它覆盖正式版。

如需验证界面，可以运行 `./gradlew :app:assembleDemo`，安装演示包后以 `--es screen express-sample` 启动 `DemoActivity`。可追加 --ez unbound true 查看菜鸟待认证状态。三个平台的包裹及四个入口的码都是本地虚构样本，无法取件。正式版和快递专项包不包含此入口。运行 `./gradlew :app:testPickupUnitTest` 可检查登录、账号切换、短信识别、查询与码值刷新。

## Widget 适配

2×2、4×2 是启动器网格规格，实际外形取决于桌面行列与屏幕比例。当前实现按屏幕方向选择宿主宽高；Android 12 及以上对异常偏高的格子限制卡片高度，标准桌面上的正常缩放继续保留。Android 8–11 使用宿主原始尺寸。

## 验证边界

单元测试使用本地模拟服务验证协议与状态处理。模拟器截图不证明真实短信、支付、洗衣设备或现场启动成功；发布前应在支持的现场设备上进行相应验证。
