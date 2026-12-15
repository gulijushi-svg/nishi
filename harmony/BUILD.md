# 泥石 · 鸿蒙测试版：构建与运行

这是原生 ArkTS / ArkUI 的 Stage 工程。**在 DevEco Studio 中打开 `harmony/`，不是整个 Android 仓库，也不是 `entry/`。** 默认产品和构建目标均为 `default` 配置，入口模块是 `entry`。兼容与目标 SDK 均为 HarmonyOS 5.0.0（API 12），支持手机、平板。

## Windows：先在模拟器启动

1. 安装[华为 DevEco Studio](https://developer.huawei.com/consumer/cn/deveco-studio/)，按首次启动向导配置 **HarmonyOS SDK**。需要能编译 API 12 的工具链和华为 Scan Kit；只有 OpenHarmony 类型声明或 Android Studio 不够。
2. 在欢迎页选择 **Open**，选中包含 `AppScope/` 和 `build-profile.json5` 的 `harmony/` 目录。等待工程同步完成。若提示缺少 SDK，按 IDE 提示补齐配套的 HarmonyOS SDK 和组件。
3. **Tools → Device Manager → Local Emulator → New Emulator**，选 Phone 或 Tablet，下载匹配的 HarmonyOS 5.0 及以上镜像，创建并启动。等模拟器进入桌面。
4. 顶部选择 **entry** 和刚启动的设备，点击 **▶ Run**。桌面应用名为 **泥石**（保留独立的鸿蒙测试包名）。模拟器无法验证全部扫码行为，扫码请再用真机检查。

参见华为[模拟器说明](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides/ide-run-emulator/)。

## 真机：仅在本机配置调试签名

1. 在自己的鸿蒙手机上开启开发者选项与 USB 调试，连接电脑，确认设备授权。在 DevEco Studio 中选中这台设备。
2. 打开 **File → Project Structure → Project → Signing Configs**，勾选 **Automatically generate signature**；若有 **Support HarmonyOS** 选项，一并勾选。在 IDE 按提示登录自己的华为开发者账号，并确认设备、证书和包名匹配。
3. 完成后点击 **Run**。若账号不能为此包名签名，使用自己有权限的测试包名，在本地副本修改 `AppScope/app.json5` 并重新生成调试签名。切换包名会创建新的应用数据空间。

[鸿蒙应用版本字段](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides-V5/app-configuration-file-V5)只接受数字和点，因此 AppScope 显示 1.3.2；OHPM 使用 1.3.2-test，鸿蒙测试版使用独立包名，桌面名称保持 Android 原版。仓库测试包名为 `com.fengkao.timetable.harmony`，不是正式 Android 包。**不提交** IDE 写入 `build-profile.json5` 的本地签名信息、证书、私钥、密码、路径或设备标识。请在独立本地工作副本配置签名。未签名 HAP 不能直接安装到真机；Android 签名不能替代鸿蒙签名。参见[华为调试说明](https://developer.huawei.com/consumer/cn/doc/harmonyos-faqs/app-debugging-faq-0005/)。

## 离线检查（不需要 DevEco Studio）

在未添加本地签名的源码副本中，使用 Node.js 22.18+（CI 固定 24.24.0）：

```sh
cd harmony
node scripts/check.mjs
```

脚本不安装依赖，会运行所有层级的 `tests/**/*.test.mjs`，临时文件写入系统临时目录，结束时清理。工程检查覆盖启动路由、相对引用、明暗资源、默认构建目标、权限及测试版隔离。为避免引入宿主依赖，提交的 JSON5 配置采用严格 JSON 子集。

这些检查**不能替代 ArkTS 编译、HAP 签名、模拟器或真机运行**。CI 不持有签名凭据，也不发布应用。

## Linux / macOS：命令行构建调试 HAP

安装华为官方 [Command Line Tools](https://developer.huawei.com/consumer/cn/download/command-line-tools-for-hmos) 和 `unzip`，按[命令行构建文档](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-Guides/ide-command-line-building-app/)配置配套 SDK、JDK、Node.js、`ohpm` 和 `hvigorw`。如果已配置 PATH，可省略首行。Command Line Tools 26.0.0 及以上建议搭配 JDK 21；只安装 npm 版 Hvigor 或公开 OpenHarmony 声明不能替代华为完整 SDK。

```sh
export COMMANDLINE_TOOL_DIR="/path/to/command-line-tools"
cd harmony
bash scripts/build.sh
```

如果出现 `00303217 Invalid value of 'DEVECO_SDK_HOME'`，先检查是否下载、解压了完整的官方工具包。SDK 通常为 `command-line-tools/sdk`，而不是 `bin` 或独立 npm 插件目录。指定 `COMMANDLINE_TOOL_DIR` 时，脚本会自动使用包内 SDK；如曾手动设置 `DEVECO_SDK_HOME`，请修正该值。

脚本在根目录和 `entry/` 依次执行 `ohpm install`，随后调用：

```sh
hvigorw assembleHap --mode module -p product=default -p module=entry@default -p buildMode=debug --no-daemon
```

产物路径为 `entry/build/default/outputs/default/*.hap`。脚本只检查包内容是否完整，**不验证签名**、不安装、不上传。首次同步可能需要访问官方依赖仓库。不要关闭 TLS 证书校验。

## 启动后核对

参见 [Android 1.3.2 原生验收清单](docs/NativeAcceptance.md)，按构建、安装、首次设置、桌面卡片和通知逐项验收。集成仓库不注册任何未接通官方功能的自定义 URL，不以打开浏览器替代原生操作。清单仅声明网络和系统代理提醒，不申请相机、位置、通讯录或广泛存储权限；系统[默认扫码界面](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-guides/scan-scanbarcode/)不要求应用另行申请相机权限。用户未开启课程笔记提醒前不会在首页请求发送通知。

## 可选：离线复核官方 Hvigor 配置结构

此检查独立于 Node 测试。准备 Python 3.11+、`jsonschema==4.26.0`，在工程外建空目录。用 npm 从华为官方仓库取得下列固定版本的包，或从可信的本地缓存复制相同的 `.tgz` 文件：

```sh
npm pack --ignore-scripts --registry=https://repo.harmonyos.com/npm/ --pack-destination /path/to/cache "@ohos/hvigor-ohos-plugin@5.2.2" "@ohos/hvigor-ohos-plugin@6.26.22" "@ohos/hvigor@6.26.22"
```

准备完缓存后，在 `harmony/` 执行，校验本身无需联网：

```sh
python3 scripts/check-hvigor-schemas.py /path/to/cache
```

脚本核对整个归档的 SHA-512，仅在内存读取 schema，不运行插件。两版官方构建插件分别验证根工程和 entry 的 `build-profile.json5`，Hvigor 6.26.22 验证 `hvigor/hvigor-config.json5`，共五项。这些 schema 不覆盖 AppScope、module 清单、ArkTS 类型或设备能力，仍需在 DevEco Studio 构建和运行。
