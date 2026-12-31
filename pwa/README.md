# 泥石 PWA（郑州师范学院）

泥石把课表、作业、成绩和校园服务放在一起。前端使用 Vite、Preact 和 TypeScript，Node.js 同源服务提供校园接口和运营后台。

[查看手机与桌面截图](./previews/README.md) · [查看原版 Logo](./src/nishi-logo.png)

- 首次打开可以登录教务、体验演示或离线导入。首页可以直接看下一节课、今天的安排和近期待办。
- 日程支持周课表、日程列表和月历，周课表可切换五天或七天。点开有冲突的时段可以逐门查看。
- 界面使用泥石原生 Logo，优先使用本机的苹方简体，提供五套配色和浅色、深色、跟随系统三种外观选项。
- 校园服务包括正方教务、学习通、宿舍电费、慧生活 798、企鹅洗衣、PU 口袋和快递取件。扫码可使用摄像头、相册或手动输入。
- 快递页支持手动存码、粘贴短信识码和同步菜鸟、拼多多、顺丰包裹。身份码页只提供菜鸟驿站和拼多多，点条码即可全屏，过期自动更新。顺丰登录仅用于包裹和轨迹。
- 登录教务、恢复会话时会自动同步考试，打开空白考试页时会重试。同步失败保留上次成功的结果。首页的今日数据只用于临时展示，不会用单日数据覆盖完整课表。
- 运营后台位于 `/admin`，提供匿名访问统计、上游连通性检查、公告管理和反馈回复。

## 各上游线路架构（境外云服务器部署说明）

- **教务系统**：服务端直连（已适配学期末教务首页默认预选下学期导致课表为空的问题：自动按北京时间校历当前学期优先拉取，并回退首页学期与相邻学期；`term=3` 对应 `xqm=16`）。登录接口 `/api/teaching/login` 同步返回 `schedule` 与 `scheduleError`，前端在「已登录但本地无课表」时会自动补拉。
- **企鹅洗衣、PU 口袋**：由浏览器直接跨域调用官方接口（`src/directClients.ts`），token 仅保存在用户本机 `localStorage`，不依赖服务器出口 IP；`index.html` 的 CSP `connect-src` 已精确放行这两个官方域名。
- **宿舍电费**由手机请求同源的 `/api/electricity/*`，Azure 后端通过 HTTPS 调用腾讯云广州的事件函数，再由函数通过 `jmData` 协议查询完美校园。手机无需配置线路，个人电脑无需开机。
- 查询可手动输入学号。绑定或更换房间需要登录对应教务账号并确认选择。查询失败时页面保留上次成功的读数和更新时间。Service Worker 不缓存 API 响应。
- **快递**通过同源接口请求。服务端加密保存登录态。同步包裹和动态身份码只在当前页面内存中展示，退出会清除。手动保存的取件码可离线使用并随本地备份导出。

## 本地开发、构建与运行

开发和测试使用 Node.js 24，测试直接加载 TypeScript。用模拟数据测试快递流程，无需真实账号、验证码或云端密钥。

```bash
cd pwa
npm ci
npx tsc --noEmit
npm test         # 单元测试、页面交互、服务端集成和云函数测试
npm run build    # 构建生产静态包到 dist/（自动生成带哈希预缓存的 sw.js）
npm run build:electricity
npm start        # 启动零依赖同源服务：http://127.0.0.1:4173/ ，后台：http://127.0.0.1:4173/admin
```

[PWA 检查](../.github/workflows/pwa-check.yml)在相关提交和拉取请求上运行安装、类型检查、测试及两项构建，不会自动部署。

## 宿舍电费的云端部署

1. 在 `pwa/` 运行 `npm ci` 和 `npm run build:electricity`，将 `deploy/out/nishi-electricity.zip` 上传到已有的 `nishi-electricity` 函数。ZIP 根目录包含独立的 `index.js`，已打包 `server/services.mjs` 中的电费客户端。修改协议解析或函数入口后需要重新打包并更新函数。
2. 腾讯云 SCF 使用广州、`default` 命名空间、Node.js 24.11 事件函数、入口 `index.main_handler`、128 MB 内存和 18 秒超时。使用默认流量的公网 HTTPS 函数 URL，关闭参数兼容和 CORS。无需运行角色、日志投递或预置并发。平台允许请求进入函数，函数在访问校园服务前校验 `X-Nishi-Token`，未授权的 POST 返回 401。
3. 首次配置时在 Azure 生成 32 字节的随机值并编码为十六进制令牌。将令牌字符串本身按 UTF-8 计算 SHA-256（不含换行），把 64 位十六进制摘要存入 SCF 环境变量 `NISHI_ELEC_TOKEN_SHA256`。原始令牌和函数 HTTPS 地址只存于 Azure 的 `/etc/nishi-pwa-electricity.env`（`root:root`，权限 `0600`），分别使用下面环境变量表中的两个名字。不要写入前端、Git、命令历史或日志。更新代码时保留已有配置。
4. 在 `/etc/systemd/system/nishi-pwa.service.d/electricity.conf` 加载环境文件。

   ```ini
   [Service]
   EnvironmentFile=/etc/nishi-pwa-electricity.env
   ```

   发布时保留 `.data/` 和运行所需的 `package.json`、`import.js`、`calendar.js`、`grades.js`，备份并替换 `server/` 和 `dist/`。运行 `sudo systemctl daemon-reload && sudo systemctl restart nishi-pwa`。
5. 在运营后台检查电费连通性，或向 `https://app.nishiapp.app/api/electricity/zones` 发送内容类型为 `application/json`、正文为 `{}` 的 POST 请求。应返回非空的校区列表。使用本人学号核对电量即可，联调时不要提交真实的房间绑定。

每次查电量、逐级加载目录、绑定、绑定后刷新或后台电费探活都会调用函数。鉴权在函数内执行，未经授权的调用也可能产生费用。按实际用量结算，详见[腾讯云 SCF 定价](https://cloud.tencent.com/document/product/583/12281)。腾讯云控制台提示默认公网地址仅供测试，长期运营建议配置[自定义域名](https://cloud.tencent.com/document/product/583/110861)，更换后只需更新 Azure 端的地址并重启服务。

## 腾讯云北京 2核2G Ubuntu + `nishiapp.app`（Cloudflare Tunnel 免备案部署）

1. **安装 Node.js 22 并构建生产静态资源**
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt-get install -y nodejs
   cd /opt/nishi/pwa && npm ci && npm run build
   ```
2. **启用 systemd 守护进程**
   ```bash
   sudo cp /opt/nishi/pwa/deploy/nishi-pwa.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now nishi-pwa
   sudo journalctl -u nishi-pwa -n 20   # 查看自动生成的管理员令牌
   ```
3. **接入 Cloudflare Tunnel 绑定 `https://nishiapp.app`**
   - 将 `nishiapp.app` 托管到 Cloudflare DNS，在服务器安装 `cloudflared` 并创建隧道。
   - 参考 `deploy/cloudflared-config.yml.example`（保留 `protocol: http2`）配置路由到 `http://127.0.0.1:4173`，启动后即可免备案通过 `https://nishiapp.app` 安装 PWA。

> 若使用已备案国内域名或香港服务器直连，可直接将 `deploy/Caddyfile` 交给 Caddy，自动申请与续期 HTTPS 证书。

## 环境变量

| 变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `HOST` / `PORT` | `127.0.0.1` / `4173` | 监听地址与端口 |
| `NISHI_DATA_DIR` | `pwa/.data` | 加密会话、公告、反馈与匿名统计存储目录 |
| `NISHI_ADMIN_TOKEN` | 自动生成到 `.data/admin.token` | `/admin` 运营后台管理员令牌 |
| `NISHI_SESSION_SECRET` | 自动生成到 `.data/master.key` | 会话文件 AES-256-GCM 加密主密钥 |
| `NISHI_SECURE_COOKIE` | 自动按 HTTPS 识别 | 设为 `1` 强制 `Secure` Cookie |
| `NISHI_MAX_SESSIONS` | `5000` | 最大并发持久会话数 |
| `NISHI_RATE_LIMIT` | `180` | 单 IP 每分钟最大 API 请求数 |
| `NISHI_ELEC_FUNCTION_URL` | 空 | Azure 后端使用的 HTTPS 函数地址，留空时由后端直接请求校园服务 |
| `NISHI_ELEC_FUNCTION_TOKEN` | 空 | Azure 端的电费调用令牌，设置函数地址时必须配置 |
| `NISHI_ELEC_TOKEN_SHA256` | 空 | 仅在云函数端配置的令牌摘要，缺失或格式错误时函数拒绝处理 |
