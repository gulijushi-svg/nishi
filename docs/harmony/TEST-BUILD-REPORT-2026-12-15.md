# 鸿蒙版接手轮：测试与构建报告（2026-12-15）

基线：`dot/harmony-parity`，接手时远端最新 `efdb857c0ad7251f08146b9872cee8bf4009b0ca`。最终提交哈希见 [HANDOVER.md](HANDOVER.md)。

## 1. 离线测试

运行方式（在 `harmony/` 下）：

```powershell
$env:TZ = 'Asia/Shanghai'; node scripts/check.mjs
$env:TZ = 'UTC';          node scripts/check.mjs
```

| 状态 | 时区 | 用例 | 通过 | 失败 | 结果文件（本地 .qa/logs，未入库） |
| --- | --- | ---: | ---: | ---: | --- |
| efdb857 刚 checkout | Asia/Shanghai | 290 | 289 | 1 | check-shanghai-efdb857.log |
| 修 CRLF 夹具后基线 | Asia/Shanghai | 290 | 290 | 0 | 同文件重跑 |
| 修 CRLF 夹具后基线 | UTC | 290 | 290 | 0 | check-utc-efdb857.log |
| 第一轮整合（新增 5 条回归） | Asia/Shanghai | 295 | 295 | 0 | check-shanghai-round4.log |
| 第一轮整合 | UTC | 295 | 295 | 0 | check-utc-round4.log |
| 本轮最终（累计新增 7 条回归） | Asia/Shanghai | 297 | 297 | 0 | check-shanghai-round5.log |
| 本轮最终 | UTC | 297 | 297 | 0 | check-utc-round5.log |
| 第二轮最终（+Xuexitong 协议层与 Welcome 引导重做） | Asia/Shanghai | 312 | 312 | 0 | check-shanghai-round6.log |
| 第二轮最终 | UTC | 312 | 312 | 0 | check-utc-round6.log |
| 第四批（+PU UI/状态栏/深色/居中标题） | Asia/Shanghai | 327 | 327 | 0 | check-shanghai-round7.log |
| 第四批 | UTC | 327 | 327 | 0 | check-utc-round7.log |
| 第五批（+学习通 UI 接线；深色中性 palette） | Asia/Shanghai | 350 | 350 | 0 | check-shanghai-round11.log |
| 第五批 | UTC | 350 | 350 | 0 | check-utc-round11.log |

- 首次 289/290 的失败：`harmony/tests/ui/ios-wash-detail.test.mjs` 的 `cut()` 用 `'\n  @Builder\n  private stepButton'` 字面量；本机 Windows 检出为 CRLF（`core.autocrlf=true`）找不到。已把该文件 `source()` 统一 `.replaceAll('\r\n','\n')`。这是测试夹具的 Windows 换行适配，不改业务断言。
- 新增 7 条：1 条真实学校登录页形状回归（teaching）、2 条 WelcomeScreen 登录绑定回归（welcome）、4 条 UI 屏保回归（screen-fidelity：首轮 2 + 二轮 2）。
- 第二轮（312）：新增 XuexitongClient 11 条合成协议测试 + XuexitongNoticeAdapter 2 条 + Welcome 3 页状态机相关 2 条净增。
- 运行中的 `node scripts/check.mjs` 截尾：`tests 312 / pass 312 / fail 0`（Shanghai 与 UTC 一致）。
- `node scripts/check.mjs` 跑全部 `tests/**/*.test.mjs`（26 个文件）。**这些只是宿主 Node 离线测试，不等于真机业务验收。**

## 2. 华为官方 SDK 构建

环境（本机）：DevEco Studio 26.0.1.450（build `DS-261.23567.138.36.2601450`），HarmonyOS SDK `sdk/default/openharmony/ets` API 26.0.1.130；工程 `compatibleSdkVersion` / `targetSdkVersion` = `5.0.0(12)`。

```powershell
$env:DEVECO_SDK_HOME = 'D:\harmony\DevEco Studio\sdk'
$env:JAVA_HOME = 'D:\harmony\DevEco Studio\jbr'
$env:PATH = 'D:\harmony\DevEco Studio\tools\hvigor\bin;D:\harmony\DevEco Studio\tools\ohpm\bin;D:\harmony\DevEco Studio\tools\node;' + $env:PATH
cd harmony
hvigorw.bat assembleHap --mode module -p product=default -p module=entry@default -p buildMode=debug --no-daemon
```

| 构建 | 结果 | HAP SHA-256 | HAP 字节 |
| --- | --- | --- | ---: |
| efdb857 基线 | BUILD SUCCESSFUL in 27 s 757 ms（33 tasks, 19 executed） | 4C8CFA4D6C54ED8618890AB9C5FF9531BD6BEEC596D22BF7D2C22F433028395B | 4,118,658 |
| 教务解析修复后（biz-verify 验证的构建） | BUILD SUCCESSFUL in 7 s 173 ms | 684E4D24E4BE5C70D8523019893641EAC7DDFF716E1BDFD45DA72F0C2F292507 | 4,118,972 |
| 第一轮整合（UI 修复 + WelcomeScreen 修复） | BUILD SUCCESSFUL | 8F5EE9A20F46EFC2D960B544F6116C59D5406C3F37467BB2761D14367346CA67 | 4,112,642 |
| 本轮最终（+ task-5：colorFilter 图标/添课 sheet/学习空态） | BUILD SUCCESSFUL in 1 s 499 ms（增量） | 53FBC3E8B9246F195C735A2A8B09342E9B10597EDE9F07067DBDE75A267580F8 | 4,129,667 |
| 第二轮最终（+ 首启 iOS 3页引导 + Xuexitong 协议层） | BUILD SUCCESSFUL in 8 s 142 ms | 6B0BDEBD44484960A6B598CC4E9CE953142051A631F379BF62047B1DD508B331 | 4,044,538 |
| 第四批（+PU UI/task9 协议/深色/居中标题） | BUILD SUCCESSFUL in 6 s 467 ms | 740894B01060BAA64874495D0408DCE24F414B4D5CDF53B3978E03AD504A1F5B | 4,131,345 |
| 第五批（+学习通 UI 接线 + 饮水/洗衣协议 + palette） | BUILD SUCCESSFUL in 1 s 522 ms | CF1EE9C5D093A1DE086E4B712AA4B552E729F99C9F67CB54A2FC92274749F663 | 4,290,303 |

最终产物：`harmony/entry/build/default/outputs/default/entry-default-unsigned.hap`（上面最后一行 SHA-256；已 `hdc install -r` 成功并冷启动）
- **签名状态：未签名**（`build-profile.json5` 的 `signingConfigs` 为空；证书/私钥/签名配置未写入仓库）。
- 警告（非失败）：`No signingConfig found for product default`；`oh-package.json5` 版本号非 SemVer；`fill` API 高版本提示。

## 3. 模拟器安装与运行

- 设备：本机 HarmonyOS Emulator（`const.product.model=emulator`；`const.product.software.version=emulator 7.0.0.130(SP8DEVC00E999R4P11)`；API 26；phone；1280×2832 像素；`hdc list targets` 127.0.0.1:5555）。
- 安装：`hdc install -r <hap>` → `install bundle successfully.`（多次，数据保留）；`bm dump` 显示 versionName 1.3.2 / versionCode 55。
- 冷启动：`hdc shell aa force-stop com.fengkao.timetable.harmony` → `hdc shell aa start -a EntryAbility -b com.fengkao.timetable.harmony` → 成功；截图 `.qa/lead-efdb857.jpeg`、`.qa/lead-round3.jpeg`。
- 本轮最终 HAP 已安装并冷启动成功。`hdc install` 对未签名 HAP 在模拟器可装；**真机签名安装未做**，真机未验。
- 模拟器为共享单人设备，本轮多次重装/重起。截屏证据：`docs/harmony/evidence/harmony/`（53 张，含修复前/后/r2 复截、harmony-50..57 首启）与 `docs/harmony/evidence/academic-login/`。

## 4. 记录边界

- 离线测试通过、官方 SDK 构建成功、模拟器安装运行成功是三条独立证据；均不能替代真实账号/真实设备业务验收。
- 本轮未做真机（仅模拟器）；未配置真机签名；未做真实扣费/设备启动类操作。
- 本轮真实业务只到「郑州教务 + 虚构错误凭据 → 服务器真实返回『用户名或密码不正确』」。正确账号成功登录等仍是 `外部条件阻塞`。


