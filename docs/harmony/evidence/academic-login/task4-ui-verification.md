# task-4 模拟器 UI 验证记录（biz-verify）

- 时间：2026-12-15 19:18–19:24 CST
- 构建：Lead 官方 SDK 构建并安装的 HAP，SHA-256 8F5EE9A20F46EFC2D960B544F6116C59D5406C3F37467BB2761D14367346CA67，4,112,642 bytes（含 WelcomeScreen 修复 + ui 最终改动）。
- 设备：127.0.0.1:5555；`com.fengkao.timetable.harmony` pid 15191（19:18:04 起）；屏幕 1280x2832。
- 凭据全部虚构：学号 `2026999999`，密码一串虚构的 18 字符（未写入任何文档）；未使用真实账号。

## 路径（全部实际点击/实测）

1. `aa start -a EntryAbility -b com.fengkao.timetable.harmony` → 首页（`t4-app-start.jpeg`）。
2. 底部「我的」→ 上滑两次 → 「外观模式」行（`t4-app-detail.jpeg`）→ 「欢迎与初次设置」行（`t4-app-detail-layout.json`）→ `reopenWelcome` 到第 0 步。
   - 此时为「初次设置 1/5」，底部「开始设置」（`t4-welcome-step0-layout.json`）。
3. 点「开始设置」→ **step1「连接教务账户」，2/5**，截图 `t4-welcome-step1.jpeg`（sha256 3e0c942744e146b8f5c65fbb306c6c9191901df5f9726014a9785e89a81f01bb），layout `t4-welcome-step1-layout.json`：
   - 可见「教务账号登录」标题、`TextInput id=nishi-teaching-account hint=学号 enabled=true`、`TextInput id=nishi-teaching-secret hint=教务密码 enabled=true`、「登录教务并同步课表与成绩」、「在本机记住密码」及开关、底部「稍后登录，继续设置」。
   - layout 所有 text 中 **没有「未接通」**，没有 inactiveLoginField 的 `.enabled(false)` 文本输入；可输入真实表单（不是 disabled）。
4. `uitest uiInput inputText` 填 学号=2026999999、教务密码=虚构 18 字符 → dump 确认 account text 长度 10、secret 显示 18 个 `*`；随后 `uitest uiInput keyEvent Back` 收起安全键盘（安全键盘弹出期间 hdc snapshot 会黑，layout 中有「安全键盘」窗口；这是系统键盘遮罩，不是 App 黑屏）。
5. 点「登录教务并同步课表与成绩」→ 1.2s 内（`t4-welcome-step1-afterlogin-1s.jpeg`）及 6s 后（`t4-welcome-step1-afterlogin-6s.jpeg`，两份 sha256 同为 279fa44601a7aab7224b722d00a3fde700c829aebe152d6423cd858ca6f172e4）显示红字 **「用户名或密码不正确」**；账户框保留 2026999999，密码框已清空（secret finally 清掉）。layout `t4-welcome-step1-afterlogin-layout.json` 中 text 有「用户名或密码不正确」。
6. hilog（`t4-hilog-after-ui.txt`）该次点击：
   - `19:22:49.592 ... NETSTACK_RCP: id=0, httpVer:2, method:GET, size:20027, statusCode: 200 ... sptIP6:0, proxyType:none ... securityLayerType:ssl-tls`
   - `19:22:50.107 ... NETSTACK_RCP: id=2, httpVer:2, method:POST, size:163, statusCode: 200 ... sptIP6:0, proxyType:none ... securityLayerType:ssl-tls`
   - 说明：从 welcome step1 的 `NativeTeachingForm` 真正发出 GET→POST 到教务并拿到响应，不是只显示本地文案。
7. 收尾：点底部「稍后登录，继续设置」→ step2 →（下一步）step3 →（下一步）step4 →「完成并去登录」→ `setup.completed=true`、entryStage=login「登录泥石」全屏（`t4-after-finish.jpeg`）；再点「仅手动使用课表」→ `finishWelcome(true)` → 回到 首页（`t4-after-manual-home.jpeg`）。app 回到可用的 main 状态，不再停留在未完成的 setUp。已恢复 `power-shell timeout -r`；未改其它设置。
8. 设备已释放给 ui-parity（未再有操作）。

## 结论

- step1 修复生效：真实 NativeTeachingForm 表单可输入、可提交，无「未接通」文案；虚构错凭据 → 服务端真实返回 → 页面「用户名或密码不正确」。与 task-1 在「我的→教务系统→登录教务账户」中的表现一致。
- 仍未验证：正确账号的成功登录/登录后数据（需用户本人）。
- 插曲：过程中模拟器屏幕自动熄灭导致两次截图全黑/点击无效（与安全键盘无关）；已用 `power-shell timeout -o 600000` 临时延长，验完 `power-shell timeout -r` 恢复。安全键盘显示时 hdc snapshot_display 可能全黑，按 BACK 收起后即可正常截图（layout 用 uitest dumpLayout 始终正常）。

## 关键文件（.qa/biz/）

`t4-welcome-step0.jpeg`（未单独存，layout 在）、`t4-welcome-step1.jpeg`、`t4-welcome-step1-account-typed.jpeg`、`t4-welcome-step1-secret-typed.jpeg`、`t4-welcome-step1-kbdhide.jpeg`、`t4-welcome-step1-afterlogin-1s.jpeg`、`t4-welcome-step1-afterlogin-6s.jpeg`、`t4-after-finish.jpeg`、`t4-after-manual-home.jpeg`；对应 layouts：`t4-welcome-step1-layout.json`、`t4-welcome-step1-afterlogin-layout.json`、`t4-welcome-step4-layout.json`、`t4-after-finish-layout.json`、`t4-after-manual-layout.json`；hilog：`t4-hilog-after-ui.txt`。
