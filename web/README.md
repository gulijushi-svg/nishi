# 泥石网页版

给郑州师范学院同学在 iPhone 上使用的课表 PWA。课表从学习通导入，协议与 Android 版「从学习通导入课表」相同：登录 `passport2.chaoxing.com`，再按周读取 `kb.chaoxing.com` 的课表并合并。上课时间用学习通返回的节次表，学期第一周用 `firstWeekDate`。导入后每人得到一条不可猜测的日历订阅链接，可添加到苹果日历；也可以另外下载一份 `.ics`。

成绩和考试仍在教务系统，这次登录不会去教务。喝水、洗衣仍走各自的校园服务接口。

Android 应用不经过这个网页服务。

## 免费部署

不需要购买服务器或 Cloudflare 付费套餐。页面和接口可以放在同一个 Workers 免费项目里，地址本身就是 HTTPS。也可以把页面放到 GitHub Pages，接口继续用 Workers。

Cloudflare 免费额度会调整，以控制台当时显示的为准。编写这份说明时，Workers 免费计划大约每天 10 万次请求，KV 大约每天 10 万次读取、1,000 次写入、1 GB 存储。一次导入是少数几次写入；苹果日历拉取订阅主要是读取。一个年级日常使用落在免费额度里。

### 1. 准备

- 一个免费的 Cloudflare 账号
- 本机 Node.js 20 或更新版本
- 不需要教务账号密码。同学自己在网页里登录，密码不会写入仓库或服务器

### 2. 登录并创建存储

在 `web/worker` 目录执行：

```bash
npx --yes wrangler login
npx --yes wrangler kv namespace create NISHI
```

把打印出来的 `id` 填进 `wrangler.toml`，并取消 `[[kv_namespaces]]` 那三行的注释。没有这块免费 KV，课表订阅无法在重启后保留。

生成会话密钥。密钥只放在 Cloudflare，不要写进文件或聊天记录：

```bash
openssl rand -base64 32
npx --yes wrangler secret put SESSION_SECRET
```

提示时粘贴刚才的随机字符串。

### 3. 部署

```bash
cd web/worker
npm run deploy
```

完成后会得到类似 `https://nishi.<账号>.workers.dev` 的地址。现有下载站是 [https://nishiapp.app](https://nishiapp.app)（仓库 `gulijushi-svg/gulijushi-svg.github.io`）。网页版放在 [https://nishiapp.app/app/](https://nishiapp.app/app/)。把 Worker 地址写进该目录的 `config.js`：

```js
window.NISHI_API_BASE = "https://nishi.<账号>.workers.dev";
```

GitHub Pages 不能代替这个接口。不填地址时，打开网页不会把学号和密码发出去。

`web/pwa/config.js` 里的 `NISHI_API_BASE` 保持空字符串。空字符串表示页面和接口在同一个域名。

### 4. 可选：页面放在 GitHub Pages

仓库需要是公开仓库，GitHub Pages 才免费提供 HTTPS。

1. 部署好 Worker。
2. 把 `web/pwa/config.js` 改成：

   ```js
   window.NISHI_API_BASE = "https://nishi.<账号>.workers.dev";
   ```

3. 仓库 Settings → Pages → Build and deployment 选 GitHub Actions，或把 `web/pwa` 目录发布到 `gh-pages` 分支的站点根目录。项目站点的地址会像 `https://<用户名>.github.io/nishi/`。页面里的路径是相对的，可以放在子目录。
4. 若要限制谁能调用接口，在 Worker 变量 `ALLOWED_ORIGINS` 里填 Pages 的源，例如 `https://<用户名>.github.io`。不填则允许任意网页携带登录结果调用你的接口；接口本身不做开放代理，只会访问郑州师范学院教务。

### 5. 添加到主屏幕

1. 用 Safari 打开上面的 HTTPS 地址。不要用微信内置浏览器。
2. 点底部分享按钮。
3. 选择「添加到主屏幕」。
4. 之后从主屏幕图标进入，名称是「泥石」。

Chrome 或 Edge 可以使用浏览器自己的「安装应用」。

### 6. 订阅苹果日历

1. 在网页里输入学习通账号（手机号）和密码，点「登录并导入课表」。
2. 打开「日历」。
3. 复制订阅链接，或点「用苹果日历打开」。
4. 在系统日历里选择「添加日历订阅」并保留该链接。

订阅链接形如 `webcal://<你的域名>/calendar/<43位token>.ics`。token 是随机的，不要发到班级群，也不要截图发给别人。知道链接的人可以看到课程、教师和教室，看不到学号。

调课后回到泥石点「同步课表」。苹果日历按自己的节奏重新拉取，通常数小时，不是立刻。下载的 `.ics` 只是当时那一份，不会随后更新。

退出登录不会删掉订阅。本机仍保留已导入的课表。

## 本地预览

真实教务：

```bash
cd web/worker
npm run dev
```

打开 `http://127.0.0.1:8787`。本地是 HTTP，只能下载 `.ics`，不能在 iPhone 上订阅。订阅必须用上面的 HTTPS 地址。

不连学校、只用虚构课表检查界面：

```bash
cd web/worker
npm run demo
```

终端会打印演示学号和只在本地替身里有效的密码。那不是真实教务账号。

运行测试：

```bash
cd web/worker
npm test
```

## 安全

- 不要把学号、密码、`SESSION_SECRET` 或 `.dev.vars` 提交到仓库。
- 密码只出现在这一次登录请求里，用来换取教务 Cookie。Cookie 放在加密的会话令牌中，课表存储里没有密码。
- 浏览器只保存会话令牌、课表和订阅链接。
- 接口固定访问 `https://jwgl.zznu.edu.cn/jwglxt/`，不能被用来转发任意网址。
- 登录失败次数在每台 Worker 实例上有限制。教务要求验证码时，网页会提示稍后再试；Android 版的网页登录导入仍可作为备用。
- 当前学校登录页的 `mmsfjm` 为 `0` 时，密码按教务自己的协议在 HTTPS 里明文提交。这个行为与 Android 版一致。学校若改回公钥加密，服务会改用同一套 RSA PKCS#1 加密。

## 协议来源

登录、课表和成绩没有重新设计接口，对应 Android 代码：

- `GradeRepository.loginAndFetch`：`xtgl/login_slogin.html`、`xtgl/login_getPublicKey.html`、`kbcx/xskbcx_cxXsKb.html?gnmkdm=N2151`、`cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005`
- `WebScheduleParser`：解析 `kbList`
- `GradeParser.parse`：解析成绩 JSON
- `TermCalculator` 与 `defaultPeriodTimes`：学期周次和作息

作息默认是郑州师范学院的 13 节时间。日历事件使用 `Asia/Shanghai`。

## 若学校暂时拒绝 Cloudflare 的出口地址

把同一份 `web/worker` 放到任何能访问教务、并且能提供 HTTPS 的免费函数或反代后面即可。本地 `npm run dev` 只适合自己检查。同学的 iPhone 订阅日历时，链接必须是公网 HTTPS。
