# 泥石鸿蒙版内测构建

当前已内测的应用基线为 **`nishi.harmon.zznu` · 1.3.2 (55)**。应用名为「泥石」，版本字段以 [AppScope/app.json5](AppScope/app.json5) 为准。OHPM 的 `1.3.2-test` 用于工程依赖管理。相同版本号的本地重编包也需单独核验。

界面和功能以仓库 [iOS 版 Nishi](../ios/) 为准。可查看 [iOS 对照与模拟器记录](../docs/harmony/IOS-PARITY-2026-12-16.md) 和 [设备验收清单](docs/NativeAcceptance.md)。记录中的早期未签名 HAP 仅用于复现相应检查点。

## 打开工程

1. 在 [DevEco Studio](https://developer.huawei.com/consumer/cn/deveco-studio/) 选择 **Open**，打开仓库中的 `harmony/` 目录。该目录包含 `AppScope/`、`entry/` 和 `hvigorfile.ts`。
2. 安装官方 HarmonyOS SDK 和配套的 Hvigor、OHPM、Node.js、JDK。已验证的编译环境为 SDK 26，工程兼容和目标版本为 HarmonyOS 5.0.0（API 12），支持手机和平板。工程使用 ArkTS、ArkUI 和 Stage 模型。
3. 等待工程同步。首次同步需要取得 [entry 的依赖](entry/oh-package.json5)，包括支付宝收银 SDK。保留仓库的 TLS 证书校验。若出现 `00303217`，检查 `DEVECO_SDK_HOME` 是否指向官方工具包内完整的 `sdk` 目录。
4. 在 **Tools → Device Manager** 启动隔离的 HarmonyOS 测试模拟器。产品与目标均选 `default`，模块选 `entry`，使用 **Run** 启动 Debug。核对应用名、首次引导或原有主页。覆盖安装后等旧进程结束，再检查冷启动。

## 源码检查与本地签名隔离

在仓库根目录使用 Node.js 22.18 及以上版本运行离线测试。建议分别设置 `TZ=Asia/Shanghai` 和 `TZ=UTC` 各执行一次，检查跨日和跨学期行为。

```sh
node harmony/scripts/check.mjs
```

脚本遍历 `harmony/tests/**/*.test.mjs`，使用本地测试数据与平台替身。设备安装、系统组件渲染和真实业务各自验收。

**Git 索引中的项目配置必须无签名。** DevEco 可能把本机签名设置写入 `harmony/build-profile.json5`。[工程检查](tests/project.test.mjs) 会忽略工作区的本地签名设置，再比对其余项目配置与 Git 索引。无 Git 的源码副本只接受无签名配置。该检查用于源码管理，无法验证产物的数字签名。

- 在有权限的本机副本中，通过 **File → Project Structure → Project → Signing Configs** 管理真机调试签名。使用已授权的测试设备，确认应用标识、开发者和设备匹配。未签名 HAP 不能直接安装到普通真机。
- 不提交 DevEco 本机配置、证书、私钥、签名材料、密码、设备标识或本地绝对路径。暂存时仅选择需要提交的源码和文档。不在聊天、截图、构建日志或 CI 产物中分享签名配置。
- 应用市场内测通过获授权的渠道安装。开发调试签名与内测分发签名可能不同。遇到签名不匹配时保留原安装和数据，改用独立测试环境核对。

## 构建与留存

在配置好官方 [Command Line Tools](https://developer.huawei.com/consumer/cn/download/command-line-tools-for-hmos) 的终端中，进入 `harmony/`。首次手动同步时在该目录及 `entry/` 各运行一次 `ohpm install`。在该工程目录中分别执行需要的构建命令。

```sh
hvigorw assembleHap --mode module -p product=default -p module=entry@default -p buildMode=debug --no-daemon
```

确认 `BUILD SUCCESSFUL`，将本次 `entry/build/default/outputs/default/*.hap` 单独留存并记录 SHA-256。Debug 和 Release 可能写到同一路径，**先保存上一次产物，再切换构建模式**。

```sh
hvigorw assembleHap --mode module -p product=default -p module=entry@default -p buildMode=release --no-daemon
```

Windows 可使用 DevEco Studio 自带的 `hvigorw.bat`。Linux 或 macOS 也可在仓库根目录运行 `bash harmony/scripts/build.sh`，该脚本需要 `unzip`，会同步依赖、构建 Debug HAP 并检查压缩包结构。生成供分发的 APP 时，使用 DevEco 的 **Build App(s)** 或对应官方打包流程，选择同一产品和 Release 模式。构建完成后分别记录 APP 和 entry HAP 的来源及摘要。

## 离线复核内测包

使用 Python 3 在仓库根目录执行。把示例中的文件名换成同一次构建的本地文件路径。

```sh
python -B harmony/scripts/inspect-beta.py --app 文件.app --hap 文件.hap
```

[脚本](scripts/inspect-beta.py) 只读本地文件，**只核验内容，不验签**。可单独提供 `--app` 或 `--hap`，或加 `--json` 生成结构化报告。两者都提供时，它比较 APP 内嵌 entry HAP 与独立 HAP 的文件内容，忽略 `pack.info` 和 `.pages.info`。退出码 `0` 表示所执行的内容检查通过，`1` 表示对比发现差异，`2` 表示参数或读取、结构检查出错。包名、版本、权限及目标渠道仍需人工核对。实际签名应通过官方验签或分发流程另行确认。

| 核对项 | 内测基线 |
| --- | --- |
| 应用与模块 | `nishi.harmon.zznu`，`1.3.2`，`55`，`entry`，手机与平板 |
| 构建模式 | 内测候选包核对 `release`、`debug=false`。模拟器 Debug 另行留档 |
| 支付依赖 | Release 核对 `arm64-v8a` 的 `libblueshield.so` 和 `libutdid_native.so`。模拟器 Debug 排除这两项。Debug、非 ARM64 及演示模式禁用真实支付 |
| 权限 | [应用清单](entry/src/main/module.json5) 直接声明 2 项，当前内测包合并依赖后共 5 项，见下表 |

| 最终权限 | 核对范围 |
| --- | --- |
| `ohos.permission.INTERNET` | 应用直接声明，网络访问 |
| `ohos.permission.PUBLISH_AGENT_REMINDER` | 应用直接声明，系统代理提醒 |
| `ohos.permission.GET_NETWORK_INFO` | 合并后增加，网络状态 |
| `ohos.permission.PRIVACY_WINDOW` | 合并后增加，隐私窗口 |
| `ohos.permission.STORE_PERSISTENT_DATA` | 合并后增加，持久化数据 |

如权限或原生库与预期不同，先核对依赖版本、构建模式和最终合并清单。权限声明无法表明用户已授权某项业务。未经本人明确授权，不发送短信、不操作校园设备、不开单、不支付。

## 更新渠道

「我的 → 关于泥石 → 检查 GitHub 更新」读取公开 GitHub Release 元数据，按版本和鸿蒙发布资源给出提示。它不会自动安装，也不查询应用市场内测资格。**应用市场内测的可用版本、安装和升级结果，以该渠道的实际记录为准。** 登录、成绩、扫码、设备控制和支付请按[真机验收项](docs/NativeAcceptance.md#真机分项验收)分别确认。
