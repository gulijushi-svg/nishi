# P0 郑州教务真实登录：业务与运行验证报告

- 报告人：biz-verify（task-1）
- 最后更新：2026-12-15 19:10 CST
- 仓库：`D:\harmony\nishi`，分支 `dot/harmony-parity`
- 基线：`efdb857c0ad7251f08146b9872cee8bf4009b0ca`（本地 == `origin/dot/harmony-parity`）
  - 任务初始写的是 a4fc732 并说 efdb857 不在本地对象库。执行中主代理 fetch 后 fast-forward 到 efdb857，新增 `b294b03`、`76cb0bf`、`a524040`、`efdb857`。本报告全部基于 efdb857；其中 `a524040 Distinguish live teaching challenges from inactive login markup` 重写了 `TeachingProtocol.ts` 的登录页 HTML 解析。
- 设备：HarmonyOS 模拟器，`hdc list targets` = `127.0.0.1:5555`，`uname -a` = `Linux localhost 5.10.210 ... x86_64 Toybox`，`param get const.ohos.apiversion` = 26，屏幕 1280x2832。App：`com.fengkao.timetable.harmony`，versionName 1.3.2，versionCode 55。
- 本代理写范围只改了两个源码文件（另有 `.qa/biz/**` 证据）：`harmony/entry/src/main/ets/features/teaching/TeachingProtocol.ts`、`harmony/tests/teaching/teaching-native-protocol.test.mjs`。未 commit / 未 push。
- 所有网络实测均只使用**人为虚构、非真实的学号**（`bizverify-probe-0001` / `2026999999`）与虚构密码；没有使用/保存任何真实账号、密码、Cookie 或 token。保存的 HTML 已把 csrftoken、JSESSIONID、route 全部替换为 `<redacted>`。

## 0. 一句话结论

- **已证实**：Windows 与模拟器都可达 `https://jwgl.zznu.edu.cn/jwglxt/xtgl/login_slogin.html`（模拟器侧还实测到 TLS1.3 + HTTP 200，App 的 RCP 日志也显示 GET 200 / 20027B）。两边实际都走 IPv4 `218.28.195.166`，无代理。
- **已证实**：真实页面是**普通账号密码登录表单**，当前**没有活体验证码**；`mmsfjm=0`，所以正常登录是 `mm` 明文（RSA 公钥接口存在且可用，但当前分支不调用）。页面 HTML 里"验证码"只出现在注释和隐藏区块，属于无效文案。
- **已证实并已修复**：efdb857 的 `a524040` 新解析器把真实页面的 `<body style="background:#fafafa; display: none;">` 当成 hidden 祖先，`inspectLoginMarkup` 永远返回 `normalForm=false` → 每次原生登录都在 `NISHI-PAGE-FORM` 直接失败，连密码都没提交。修复后真机 UI 完整走到服务器，并显示**「用户名或密码不正确」**（= BAD_CREDENTIALS）。
- **已证实（真实服务）**：用虚构错误凭据实测 POST 返回 HTTP 200 / 20115B，`<p id="tips">…用户名或密码不正确，请重新输入！</p>`，只下发 `rememberMe=deleteMe`。协议正确归类为 `BAD_CREDENTIALS`。
- **未证实 / 阻塞**：正确凭据的登录成功、登录后的课表/成绩/学业数据、会话持久化真机重启、过期重登。都缺一个真实可用的教务账号（以及可能的人机验证）；需要用户在 App 内亲自输入。**没有任何成功被伪造或声称。**
- **未实现（仅 UI 占位）**：学习通、学习通通知、后台定时同步、PU 口袋、洗衣登录/下单/支付、电费真实查询。

## 1. 网络实测：Windows ↔ 教务，模拟器 ↔ 教务

原始记录：`.qa/biz/win-network.txt`、`.qa/biz/emulator-network.txt`、`.qa/biz/hilog-ui-evidence.txt`（均为脱敏后）。

### 1.1 Windows 主机

| 探测 | 结果 |
| --- | --- |
| `Resolve-DnsName jwgl.zznu.edu.cn` | A = `218.28.195.166`（TTL 1271）；AAAA = `2001:da8:5047:1255::6`（TTL 348） |
| `Invoke-WebRequest https://jwgl.zznu.edu.cn/jwglxt/xtgl/login_slogin.html` | **200 OK，20027 字节**，`Content-Type: text/html;charset=UTF-8`，`Server: rums/b`，`X-Powered-By: Servlet/3.0 JSP/2.2 (ZFSOFT-SERVER ...)`；Set-Cookie 名：JSESSIONID、route（值已脱敏） |
| `curl.exe -4 ... -w '%{http_code} %{size_download} %{remote_ip} %{time_total} %{ssl_verify_result}'` | `200 20027 218.28.195.166 1.930883 0` |
| `curl.exe -6 ...` | 21 秒超时 `curl: (28) ... Could not connect to server`，http_code=000 → Windows 的 IPv6 路径实际不通，成功走的是 IPv4 |
| 代理 | 环境变量无 proxy；`netsh winhttp show proxy` = `Direct access (no proxy server).` |

### 1.2 模拟器内（hdc shell）

- `ifconfig`：`eth0 10.0.2.15/24`（默认路由 `0.0.0.0 → 10.0.2.2`）、`wlan0 192.168.76.9/24`、`lo 127.0.0.1`。**没有 inet6 地址**（ifconfig 输出无 inet6 行）。
- `/etc/resolv.conf`：`nameserver 114.114.114.114`、`nameserver 8.8.8.8`。
- `ping -c 1 -W 5 jwgl.zznu.edu.cn` → `Ping jwgl.zznu.edu.cn (218.28.195.166)`，0/1 收包（ICMP 被丢是常见；这只证明 DNS 解析成功）。
- 系统 openssl 3.0.9：`printf 'GET ... '/ | openssl s_client -connect jwgl.zznu.edu.cn:443 -servername jwgl.zznu.edu.cn -quiet` → **HTTP/1.1 200 OK**，Server 等响应头与 Windows 一致；证书 `subject=CN=*.zznu.edu.cn`、`issuer=Sectigo Public Server Authentication CA OV R36`、`TLSv1.3, Cipher is TLS_AES_256_GCM_SHA384`。
  - 注意：命令行 openssl 自带默认 CA 路径不存在，打印 `Verify return code: 19 (self-signed certificate in certificate chain)`——这是 *这个 openssl 命令行工具没有系统 CA 库*造成的，不代表系统网络栈验证失败。随后 App 的 RCP `NETSTACK_RCP` 日志显示 `securityLayerType:ssl-tls` 且请求 200 成功，证明系统信任链验证通过。
- 模拟器时间：`Tue Dec 15 18:58:32 CST 2026`，与主机一致。

### 1.3 App 内真实 RCP 请求日志（修复后，真机上点登录按钮）

`hdc shell hilog -x` 抓取，见 `.qa/biz/hilog-ui-evidence.txt`、完整 `.qa/biz/hilog-after-ui.txt`：

```
19:01:29.443 30924 ... C015c5/NETSTACK_RCP: id=0, httpVer:2, method:GET, size:20027, statusCode: 200. ... dnsDur:11.18, tcpDur:37.24, tlsDur:57.72, sndDur:3.12, rcvDur:249.02, totDur:372.08, ... sptIP6:0, proxyType:none, ... dstAddr:218.28.***.***, dstPort:443, ... securityLayerType:ssl-tls
19:01:30.055 30924 ... C015c5/NETSTACK_RCP: id=2, httpVer:2, method:POST, size:163, statusCode: 200. ... dnsDur:0.41, tcpDur:36.38, tlsDur:34.25, ... sptIP6:0, proxyType:none, ... dstPort:443, ... securityLayerType:ssl-tls
```

- 请求的 GET 响应字节数与 Windows 的 20027 **完全一致**；`sptIP6:0`、`proxyType:none` 说明 RCP 走 IPv4 直连且无代理。
- 这是修复后的 App（Lead 构建，HAP SHA-256 `684E4D24E4BE5C70D8523019893641EAC7DDFF716E1BDFD45DA72F0C2F292507`）里点了「登录教务并同步课表与成绩」之后产生。见 §5。

### 1.4 差异结论

| 维度 | Windows | 模拟器 | 是否可能阻塞 |
| --- | --- | --- | --- |
| DNS | A 218.28.195.166 / AAAA 2001:da8:5047:1255::6 | ping 显示解析到 218.28.195.166 | 否，同一 IPv4 目标 |
| IPv4 连通 | curl -4 200/20027 | openssl 200；RCP 200/20027 | 否 |
| IPv6 | curl -6 超时 | 接口无 inet6 | 否，双方最终走 IPv4 |
| 代理 | 无 | RCP log proxyType:none | 否 |
| TLS | ssl_verify_result=0 | RCP system TLS 成功 | 否 |
| 时间 | 2026-12-15 | 同时区同时刻 | 否 |

**结论：未发现"Windows 能通、模拟器不能通"的 UID/DNS/TLS/代理差异。此前怀疑的网络不通不成立；真正卡点是 §4 的页面解析 bug。**

## 2. 真实登录页解析（Windows 抓取，HTML 已脱敏）

文件：`.qa/biz/win-login-raw.html`（UTF-8 文本 18987 字符，HTTP 原字节 20027）；结构统计见 `.qa/biz/win-login-analysis.txt`。

- `<title>教学管理信息服务平台</title>`；`<h5>用户登录</h5>`；**只有 1 个 form**：
  `<form class="form-horizontal" role="form" action="/jwglxt/xtgl/login_slogin.html" method="post">`
- 25 个 `<input>`。**visible 的字段**只有：`name="yhm" id="yhm" type="text" placeholder="用户名"`，`name="mm" id="mm" type="text" placeholder="密码" onfocus="this.type='password'"`，以及 `button#dl`「登 录」。
- 同名的隐藏重复项：`<input type="password" name="mm" id="hidMm" style="display:none">`；另外有 2 个没有 name 的 `style=display:none` 防自动填充 input。
- 隐藏字段（选摘）：`csrftoken`（id=csrftoken，value 形如 `uuid,uuid`，**69 字符**）、`language=zh_CN`、`ydType`（空）、`mmsfjm=0`、`dlsfbxyzm=0`、`yzcskz=3`、`xxdm=12949` 等。`<p style="display: none;" id="tips" class="bg_danger sl_danger">` 是错误提示容器。
- **验证码检查**：没有任何 visible 的验证码 input / img / iframe；不含 captcha/verifyCode/randcode 字段（`dlsfbxyzm` 的名字虽含 yzm 子串，但它是 hidden 且不是验证码控件名）。`验证码` 全页只出现 2 次：
  1. 第 8543 字符 `<!-- 0-弹出验证码-->`（HTML 注释）；
  2. 第 16768 字符 `//用户名密码 输错n次 需输入验证码`（JS 注释）。
  另外隐藏二维码 tab `<div class="qcode" id="qcodepc" style="display:none;">` 里有 `<p>统一身份认证</p>`，不可见、也不是 SSO 跳转。
  → 「隐藏验证码文案」**在源码里仍存在，但仅是注释/隐藏区块文案，不是活体验证要求**。a524040 的 `inspectLoginMarkup` 会忽略注释/模板/隐藏祖先。
- `<body style="background:#fafafa; display: none;">`：页面加载前隐藏，加载后由脚本显示。**这正是触发 §4 bug 的地方。**

### RSA 公钥接口（实测）

`node .qa/biz/tools/probe-public-key.mjs`（先 GET 登录页拿 JSESSIONID、route，再带 XHR 头）→ `.qa/biz/public-key-probe.txt`：

- `GET /jwglxt/xtgl/login_getPublicKey.html?time=<ms>` → **200**，`application/json;charset=UTF-8`，207 字节，JSON 键只有 `modulus`（字符串，长度 172，base64）与 `exponent`（字符串，长度 4，base64）。
- 不带登录页 cookie 也返回 200/205 字节（同形 JSON，值不同）→ 不是必须带 cookie 才能拿公钥。
- 但当前登录页 **`mmsfjm=0`**，按 iOS `AcademicClient.login` / Android `GradeRepository.loginSessionOnly` / 鸿蒙 `TeachingConnection.authenticate` 的同款逻辑都**跳过公钥、直接发送明文 password 到 `mm`**。RSA 分支只有 fake 单测覆盖过（`teaching-native-protocol.test.mjs` 的 RSA branch 用例），真实服务当前不走。

## 3. 错误凭据走真实服务（真实响应，不是伪造）

工具：`.qa/biz/tools/real-login-probe.mjs`（直接 fetch 流程）与 `.qa/biz/tools/live-teaching-connection.mjs`（调用真实 `TeachingConnection.authenticate` 的 TypeScript 源，用 fetch wire 代替 RCP）。**两次账号均为虚构、非真实凭据**：direct probe 用 `bizverify-probe-0001`，live TeachingConnection 用纯数字 `2026999999`，密码为虚构串。

输出：`.qa/biz/live-wrong-credential-probe.txt`、`.qa/biz/live-wrong-credential-response.html`（已脱敏）、`.qa/biz/live-teaching-connection-after-fix.txt`。

| 步骤 | 实测结果 |
| --- | --- |
| GET login_slogin.html | 200，20027 字节；Set-Cookie 名 `JSESSIONID`（Path=/jwglxt; HttpOnly）、`route`（Path=/） |
| 读 csrftoken / mmsfjm | 存在，csrf 值 69 字符；mmsfjm = "0"（未加引号的 `value= 0`） |
| POST login_slogin.html?time=<ms>（form: csrftoken=…&language=zh_CN&ydType=&yhm=2026999999&mm=<pw>&mm=<pw>） | **200，20115 字节**，无 Location；Set-Cookie 只有 `rememberMe=deleteMe; Path=/jwglxt; Max-Age=0; ...` |
| 响应正文 | 仍是登录页（含 `<h5>用户登录</h5>` 和原登录表单）。`<p id="tips" class="bg_danger sl_danger"><span class="glyphicon glyphicon-minus-sign"></span>用户名或密码不正确，请重新输入！</p>` |
| 协议分类结果 | **`BAD_CREDENTIALS`** → 界面 `teachingHelp` → 「用户名或密码不正确」 |

- 该响应没有 302 跳转、没有发新的 JSESSIONID 登录态；符合"凭据错误，未登录"。
- 服务端没有返回"验证码/锁定"等其它文案。
- 修复前同一 live harness 在 **GET 后即抛 `NISHI-PAGE-FORM`**，没有发 POST（`.qa/biz/live-teaching-connection-before-fix.txt`）；修复后走完上面整条链（`.qa/biz/live-teaching-connection-after-fix.txt`）。

## 4. 发现并修复的阻塞 BUG（efdb857 / a524040 引入）

**根因链**

1. 真实页面整个内容包在 `<body style="background:#fafafa; display: none;">` 里（页面脚本加载后把 body 显示出来，普通网页常见做法）。
2. a524040 的 `inspectLoginMarkup()` 中
   `frame.hidden = (parent?.hidden ?? false) || at.has('hidden') || /(?:^|;)\s*display\s*:\s*none.../.test(at.get('style')) || ...`
   会把 `<body>` 自己置为 `hidden=true`，所有子节点继承 `parent.hidden` → `<form>` 因 `if (tag === 'form' && !frame.hidden)` 不被收集；visible 文本也全被跳过。
3. `inspectLoginMarkup` 于是返回 `{normalForm:false, loginPage:false, cause:''}` → `authenticate()` 执行
   `if (!evidence.normalForm) throw new Error(diagnostic('PAGE','FORM'))` → **`NISHI-PAGE-FORM`**「打开登录页失败：未确认是受支持的学校登录表单，没有提交账号或密码」。
4. 实测（改动前，`node .qa/biz/tools/debug-inspect.mjs`）：真实 HTML → `normalForm:false, loginPage:false, csrfLen:0, encryption:""`；把 body 的 display:none 去掉 → `normalForm:true, loginPage:true, csrfLen:69, encryption:"0", duplicatePassword:true`。live harness 同样：修复前 `NISHI-PAGE-FORM`，无 POST；修复后 GET→POST→BAD_CREDENTIALS。
5. 影响：efdb857 的全新构建中，任何真实用户点「登录教务并同步课表与成绩」都会先得到这一条错误，**协议正确也不会走到提交**（a524040 之前 a4fc732 的老解析器实测可 GET→POST→BAD_CREDENTIALS，见 `.qa/biz/old-parser-probe.txt`，所以是回归）。

**修复**（`TeachingProtocol.ts` 第 454 行附近）

```ts
const documentRoot = tag === 'html' || tag === 'body';
frame.hidden = (parent?.hidden ?? false) || (!documentRoot && at.has('hidden')) ||
  (!documentRoot && /(?:^|;)\s*display\s*:\s*none(?:\s*!important)?\s*(?:;|$)/i.test(at.get('style') || '')) ||
  ['template','head'].includes(tag);
```

- 仅对文档根 `<html>/<body>` 的内联 display:none 不再当作隐藏祖先（真实站点就是这种"页面未就绪先隐藏整体、脚本再显示"的写法）；其它元素上的 `hidden` 属性、`display:none`、`<template>/<head>` 的隐藏语义原样保留（单测覆盖）。
- 回归测试：`harmony/tests/teaching/teaching-native-protocol.test.mjs` 新增
  `Real school page shape: document-root display:none does not hide the active login form; nested tips reads as bad credentials`
  —— 用真实页面形状（body display:none、h5 用户登录、csrftoken 逗号值、hidMm 隐藏重复 mm、span 嵌套的 tips）验证 `authenticate` 发 2 个请求且得到 `BAD_CREDENTIALS`、`getAll('mm')` 两条。
- 测试：`cd harmony && node --test <5 个 teaching test 文件>` → **46/46 pass**；`node scripts/check.mjs` → **291/291 pass，0 fail**（本机时区）。
- 改动后文件 SHA-256：`TeachingProtocol.ts` `1529DE1D1DD97BDDF05461FCE3A93716212358FD61D6499AAA8541CE30667E5B`；测试文件 `5F84E744E8CC62DB2C38446441D360F3E78CB3E162BA6F831B4E3089A892A1F4`。

**其它代码核对（相同/差异）**

| 维度 | iOS `AcademicClient.login` | Android `GradeRepository.loginSessionOnly` | Harmony `TeachingConnection.authenticate` |
| --- | --- | --- | --- |
| 入口 | GET `xtgl/login_slogin.html` | 同 | 同 |
| csrf | 读 `csrftoken` input | 同 | 经 `inspectLoginMarkup` 的 normal form 读 |
| 加密开关 | `mmsfjm == "0"` → 明文，否则公钥 | 同 | `evidence.encryption === '0'` → 明文，否则公钥 |
| 公钥 | `login_getPublicKey.html?time=<ms>`，Referer + XHR | 同 | `KEY?time=<now>`，XHR → `SchoolRsa`（cryptoFramework RSA PKCS1，SPKI DER）|
| 表单 | csrftoken, language=zh_CN, ydType=, yhm, mm；有 `id="hidMm"` 时再追加一次 mm | 同 | 同（`evidence.duplicatePassword` → 追加 `&mm=`）|
| POST | `login_slogin.html?time=<ms>`，Referer 登录页，非 XHR | 同 | 同 |
| 重定向 | URLSession 自动（有 RedirectCookieDelegate） | OkHttp followRedirects | `autoRedirect:false`；仅 POST 登录的 301/302/303 且 Location 必须规范化为 `/jwglxt/xtgl/index_initMenu.html` 才继续；其它报 `NISHI-*-REDIRECT` / `SESSION_EXPIRED` |
| Cookie | MemoryCookieStore 按 path 边界 | MemoryCookieJar | `SchoolCookieJar`：path `/` 或 `/jwglxt/...`，≤24 条，值字符白名单，持久化到 AssetStore |
| 错凭据 | tip「用户名或密码」→「用户名或密码不正确」 | 同 | `inspectLoginMarkup.tip` 含「用户名或密码」→ `BAD_CREDENTIALS` |
| 响应缺失/失败 | 抛 server 文案 | 返回 Failure 文案 | 分类为 `NISHI-<stage>-<cause>`（DNS/TLS/TIMEOUT/HTTP-... 等，不含敏感原文）|

Harmony 另有比两边更严的 `inspectLoginMarkup`（隐藏模板、评论区、验证码字段 → `NISHI-PAGE-CAPTCHA`/`SSO`/`VERIFY`/`FORM` 等），这是 a524040 新增的；本次修的是它对 body display:none 的误判。

## 5. 真机（模拟器）UI 验证（修复后）

Lead 在 19:00 左右用官方 SDK 构建并 `hdc install -r` 了新 HAP（SHA-256 `684E4D24E4BE5C70D8523019893641EAC7DDFF716E1BDFD45DA72F0C2F292507`，启动进程 pid 30924）。全流程手工 UI + `uitest dumpLayout` 取值，截图均在 `.qa/biz/`：

1. `ui-step1-profile.jpeg`：「我的」→ 账号与服务 →「教务系统」行 → `ui-step2-teaching.jpeg`「教务系统账户」→「登录教务账户」→ `ui-step3-login-sheet.jpeg`「教务登录」sheet（学号/教务密码/登录教务并同步课表与成绩/网页登录并导入课表）。
2. 用 `uitest uiInput inputText 640 466 2026999999` 填学号、`... 640 664 <虚构密码>` 填教务密码（`ui-step4-account-typed.jpeg`；因输入控件是 `InputType.Number`，只能输入十进制学号；确认 account text="2026999999"、secret 非空 18 字符）。**以下均为虚构值**。
3. 点「登录教务并同步课表与成绩」 → 1.2s 后 `ui-step5-afterlogin-1s.jpeg`、6s 后 `ui-step5-afterlogin-6s.jpeg` 显示红色：
   **「用户名或密码不正确」**；layout dump `.qa/biz/layout-after-login-click.json` 也含该 text（node: `用户名或密码不正确`）。
4. 该次点击期间 hilog：上面 §1.3 的 GET→200/20027、POST→200；以及 `19:01:28.885 Asset ... NotFound`（读本机安全存储无旧会话，符合尚未登录）。见 `.qa/biz/hilog-ui-evidence.txt`。
5. 验证完已点「关闭」+ Back 回到「我的」页面（`ui-final-state-after-test.jpeg` / `.qa/biz/layout-final.json`），未留下密码。（`secret` 字段在提交 finally 已清空；失败路径 `performLogin` 在 authenticate 抛错前不会写 AssetStore。）

**判定**：修复后的 App 已走通 真实 RCP GET 登录页 → 解析 → 构造表单 → POST → 解析服务端 tips → 显示「用户名或密码不正确」。这证明网络可达、页面解析、请求字段与协议分类端到端成立；不代表登录成功。

## 6. 会话持久化 / 过期重登 / 登录后业务：代码审查与未验证项

阅读 `TeachingActions.ets`、`TeachingNative.ets`、`TeachingProtocol.ts`，结合既有单测（`teaching-native-actions.test.mjs` 12 项、`teaching-native-connectivity.test.mjs` 7 项等）记录**设计**，尚未用真实账号验证：

- **保存**：`performLogin` 成功后 `SecureTeachingSession {schema:1,state:'active',account,owner=sha256(...),password(仅 remember 时保存),jar=SchoolCookieJar.dump(),student}` → `persistSecureTeaching` → **AssetStore alias `nishi.zznu.direct-session.v1`**，`DEVICE_FIRST_UNLOCKED`、`SYNC_TYPE.NEVER`、`OVERWRITE`。>1024B 时 `safeVault` 只去 `jar` 重写，不降级明文。
- **重启恢复**：`restoreTeaching` 读 AssetStore；`state:'clearing'` 的退出标记会续做本地清理；有 jar 则新建 `TeachingConnection` 并重新 `ownedSchedule(account, term.year, term.semester)` 作为“仍登录”的验证（不是只信 cookie 存在）；`SESSION_EXPIRED` 时清掉 jar 但保留 owner，让 UI 显示“需要重新登录”。
- **过期**：`readTeachingAcademic` / `syncTeaching` 收到 `SESSION_EXPIRED` / `OWNER_MISMATCH` → `markTeachingExpired` 清 connection、清 jar（`writeVault`）；UI 走“重新登录”。单测覆盖了过期、换账号、登出期间的读回填等。
- **登录后数据**：`ownedSchedule` POST `/jwglxt/kbcx/xskbcx_cxXsKb.html?gnmkdm=N2151`（`xnm=year&xqm=3|12|16`）→ 解析 `kbList`/`xsxx`，缺 xsxx 再 GET `xsxxxggl/xsxxwh_cxCkDgxsxx.html?gnmkdm=N100801` 核对学号与账号一致，否则 `OWNER_MISMATCH`；学期不一致 `TERM_MISMATCH`。之后 `fetchWebGrades(feed, term)` 尝试取成绩（失败不影响登录）。另有 `academic()` 支持 GRADE1/GRADE2/EXAM/NEWS/SELECTED/OVERVIEW。
- **未真机验证**（需要用户）：正确密码的 302/200 成功响应长什么样、`index_initMenu` 跳转是否如预期、`kbList` 的真实字段形状、成绩接口返回、重启后恢复是否真过、会话过期后重登 UX。**这些不能写成通过**。单测都是用合成 wire，不等于真实。

**需要用户做什么**：在已安装的 App「我的 → 教务系统 → 登录教务账户」里，亲手输入自己的真实学号和密码点登录即可（不要把密码发给任何聊天/文档）。若学校页要求验证码或统一身份认证，按 App 的提示由您自己在学校官网完成；协议会把该状态归为 `USER_CHALLENGE` / `NISHI-PAGE-CAPTCHA` / `NISHI-PAGE-SSO` 并停止提交，**我们不会绕过**。目前卡在：没有真实可用的账号/授权，无法判断下一屏是成功课表还是额外验证。

## 7. 其它业务在鸿蒙上的真实实现状态（只核查，未改代码）

| 业务 | 实际状态（代码证据） | 待验证/缺口 |
| --- | --- | --- |
| 学习通登录 | **未接通**。`TeachingLoginScreen.ets:205` 切到学习通显示「当前鸿蒙版暂未接通学习通。请选择教务系统登录，或仅使用手动课表。」；`ProfilePage.ets:504` `onService===undefined` →「当前版本暂未接通学习通登录」；全仓找不到学习通 API client。`openOfficialLearning` 只 `openLink('https://notice.chaoxing.com/pc/notice/myNotice')` 打开外部官网，不传 cookie。 | 原生登录/课表导入/作业通知全未实现；需要产品决定是否补。 |
| 学习通通知 | **仅 UI 壳**。`NoticeCenter.ets:20` `loadNotices?: ()=>Promise<AcademicData>` 默认 undefined，`Index.ets` 两处 `NoticeCenter({...})`（356-361、547-552）都没传 `loadNotices` → `:391` 显示「当前版本暂未接通学习通通知。」；`connected` 来自从不被写入的 `nishiXuexitongConnected`。 | 无数据来源；要真实学习通会话才有内容。 |
| 后台定时同步 | **未实现**。`ProfilePage.ets:423-424`「自动更新课程表」`available:false` 副标题「当前版本尚未启用后台定时同步」；`WelcomeScreen` 的 `autoSyncAvailable` 未从 `Index` 传（默认 false）；没有任何 background task/WorkScheduler 代码（只有 `reminderAgentManager` 用于课程备注提醒）。 | 只有手动「立即同步」；`syncTeaching` 依赖已登录 connection。 |
| PU 口袋 | **未实现**。`ProfilePage.ets:392-393` 行 `available:false`「当前版本暂不可用」；`Dashboard.ets:461-465` 同文案；`iOSProfileHome.ets:190` 仅 `pocketReady`(默认 false) 显示。 | 无原生流程。 |
| 洗衣 | **未接通登录/交易**。`ServiceLoginCard.ets:55`「当前鸿蒙版未接通洗衣登录，不会发送验证码。」；`WashParity.ets:272`「当前版本未接通设备识别、下单和支付。」；设备/订单/套餐都是纯视图状态示例（无上游调用）。 | 短信登录、扫码/设备解析、真实订单、支付宝支付、防重单均未实现。 |
| 电费 | **未接通**。`ElectricityParity.ets:236`「当前鸿蒙版未接通完美校园，不会收集户号或绑定宿舍。」；`ElectricityServiceDialog.ets:71/82` 仅保存阈值、未接电表/提醒。 | 真实电表查询、楼栋户号、绑定、低电量提醒未实现。 |
| 喝水（附带） | `ServicesPage.waterTransport` 可选但 `Index` 没传 → 无 ProviderTransport；`ServiceLoginCard.ets:55` 同「未接通喝水登录」；`TransportModel.resolveTarget` 只允许 water 的 `/api/v1/ui/app/master` 一个端点（契约测试用）。 | 图形/短信验证码、登录、真实设备接口未接。 |

**待验证清单（建议按此顺序，均需后续有实现/授权）**：
1. 用户真实账号：在 App 内登录 → 成功文案「教务数据已更新」→ 看课表/成绩是否读取（`ownedSchedule`、`fetchWebGrades`）；之后杀进程重开验证 `restoreTeaching`。
2. 若返回验证码/SSO：确认 UI 的 `USER_CHALLENGE` 提示是否出现；记录现象，不绕。
3. 会话过期重登：等 JSESSIONID 过期或手工退出 → 看 `SESSION_EXPIRED` → 重登。
4. 学习通：实现原生登录后才谈验证（现无实现）。
5. 通知/后台同步/PU/洗衣/电费：皆需先实现，当前只能验证“未接通”文案与不收集用户输入。
6. 提醒类（`reminderAgentManager`）与桌面卡片真实触发需真机；不属于本轮。

## 8. 未解决 / 阻塞 / 下一步

- **阻塞（需要用户）**：没有真实教务账号来试成功分支；也未见活体验证码。以上已完成到“真实服务器返回 用户名或密码不正确 的真实业务状态”。请用户用真实账号在 App 内试；或授权后由我们记录后续。
- **已发现但不在我写范围、未修**：
  - `harmony/entry/src/main/ets/features/welcome/WelcomeScreen.ets:196-211` 首次引导「教务」步的登录表单仍是 `inactiveLoginField`（disabled）+ 文案「当前鸿蒙预览未接通教务账号登录。」；`Index.ets:512` 调用 `WelcomeScreen` 时**没有传** `academicAvailable/academicBusy/academicFailed/onAcademic/autoSync/autoSyncAvailable/learning*` 等，所有默认 false。→ 首次引导仍然像“未接通登录”，与已恢复的「我的→教务系统→登录教务账户」入口不一致。建议主代理让 task-2/对应 owner 接上 `TeachingLoginScreen`/`NativeTeachingForm` 或至少更正文案；**不是本代理写范围，未改**。
  - `a524040` 解析器的其它边界（如 `<html>` / `<body>` 之外的大 wrapper display:none；此处不是实际页面）未改。
- **下一步（不依赖外部）**：等 Lead 把本轮改动提交；可用 `git diff` 复核仅两文件。后续有真实账号，可直接复跑 `.qa/biz/tools/live-teaching-connection.mjs` 看是否 `authenticate` resolve/`ownedSchedule` 成功（该脚本用真实 protocol + fetch；账户/密码需替换为真实，不建议存盘）。
- 本报告所有数字/路径均可复现：`.qa/biz/tools/` 下脚本 + 上述文本/截图。

## 9. 改动文件清单（本代理）

| 文件 | 变更 |
| --- | --- |
| `harmony/entry/src/main/ets/features/teaching/TeachingProtocol.ts` | `inspectLoginMarkup` 对 `html`/`body` 根元素不因内联 `display:none` 置 hidden（+6/−2 行） |
| `harmony/tests/teaching/teaching-native-protocol.test.mjs` | 新增 1 条真实页面形状回归测试（+25 行；46 tests in teaching suite pass） |
| `.qa/biz/**` | 新增证据、探针脚本、截图、本报告（未跟踪，不进提交可用） |

未改任何 UI 样式文件；未改 `features/welcome/**`、`Index.ets`、`features/services/**` 等非范围文件；未 git commit/push。
