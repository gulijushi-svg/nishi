# Nishi (泥石) — English Project Guide & AI Agent Handoff README

> **Language note**: User-facing Chinese documentation is in [README.md](README.md). This English README is the **authoritative engineering guide and live status ledger** designed for AI coding agents and developers improving this repository.

---

## Mandatory AI Agent Update Protocol

**Every AI agent that modifies code, configuration, infrastructure, tests, or documentation in this repository MUST update this file before finishing its turn.**

1. **Read before editing**: Always inspect [Current Project Status](#1-current-project-status), [Upstream Campus Routing](#4-upstream-campus-service-routing), [Engineering Guardrails](#7-engineering-guardrails--pitfalls), and the top entries of the [AI Change Log](#9-ai-change-log-newest-first) before making changes.
2. **Update the Live Status Header & Matrix**: After every change, update:
   - The `Last Updated`, `Branch / HEAD`, `Working Tree`, and `Updated By` metadata at the top of [Section 1](#1-current-project-status).
   - Every affected row in the **Component Status Matrix** (`Status`, `Latest Verified State`, `Deployment State`, `Known Gaps`).
   - [Section 5 (Live Production & Deployment Snapshot)](#5-live-production--deployment-snapshot-pwa) if any deployed service, route, domain, cloud function, or server setting changed.
3. **Append to the AI Change Log**: Add a new entry at the **top** of [Section 9](#9-ai-change-log-newest-first) (newest first) using the exact template provided there. Every entry must clearly record:
   - What changed (scope and key files)
   - What was actually verified (exact commands and pass/fail counts) and what was **not** verified
   - Deployment status (`Local only`, `Committed`, `Deployed to <target>`, or `Not deployed`)
   - Remaining gaps or recommended next steps
4. **Strict truthfulness & privacy**:
   - Treat workspace files as authoritative if they differ from older notes; reconcile stale entries in this file immediately.
   - Never claim a test, build, or deployment passed unless you executed and observed it.
   - Never record secrets, tokens, private keys, server credentials, real student IDs, real dorm readings, or personal account data in this file or in Git.

---

## 1. Current Project Status

- **Last Updated** `2026-12-31 19:00 (UTC+8)`
- **Branch / HEAD** `chore/per-workspace-env` — NishiLang removed entirely from this branch (compiler, specs, rollout layer and generated files deleted; native parsers restored to hand-written implementations). `origin/main` (`f42c630`) already contains zero NishiLang files and all Android 1.3.5 native hardening. A separate local branch `hotfix/high-risk-min` (`b79aee6`) holds the superseded interim minimal hotfix.
- **Working Tree** Clean for tracked files after committing NishiLang removal + `README.en.md`. Untracked local files under `tools/` (`zznu_empty_classroom_probe.py` and probe output) remain untracked and untouched; the untracked NishiLang draft guides `GUIDE_BEGINNER.md` and `GUIDE_FROM_C.md` were deleted along with `tools/nishilang/`. `.oil-ui/` and `pwa/dist/` remain ignored.
- **Updated By** Claude Code (Orca session handoff)

### Component Status Matrix

| Component | Path | Version / Target | Status | Latest Verified State | Deployment State | Known Gaps |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Android App** | `app/` | `1.3.3` (`versionCode = 56`), `com.fengkao.timetable`, API 26–36 | Stable / Active | NishiLang rollout removed; `./gradlew.bat :app:testDebugUnitTest --no-daemon --rerun-tasks` (uncached): **BUILD SUCCESSFUL**, 441 tests (0 failures, 0 errors, 1 skipped), 61 XML suites (2026-12-31) | Tracked on `main` (1.3.5 native) / `chore/per-workspace-env` | `VERSIONING.md`: next release starts at `versionCode = 57` |
| **iOS App** | `ios/` | `1.3.3` (`56`), Swift 5.9, iOS 17+ (`NishiCore` + `NishiApp` + `NishiWidget`) | Stable / Active | NishiLang rollout removed on `chore/per-workspace-env` (reverted to pre-rollout Swift parsers via verified revert commit `bc98762`); not run locally (no Swift toolchain on Windows), macOS CI dispatched | Tracked; macOS CI builds unsigned & sideload IPAs | Unsigned IPAs require user signing; see `ios/CURSOR_HANDOFF.md` for area ownership |
| **HarmonyOS App** | `harmony/` | `1.3.2` (`60`), `nishi.harmon.zznu`, ArkTS / ArkUI API 12 | Active | `node harmony/scripts/check.mjs`: **513/513 passed** after NishiLang test removal (2026-12-31) | Tracked | Version behind Android/iOS (`1.3.2` vs `1.3.3`); unsigned HAP cannot install on regular devices directly |
| **NishiLang (`nishic`)** | Removed | None (deleted 2026-12-31) | **Removed** | Native parsers reverted to hand-written Kotlin/Swift/ArkTS; Harmony host checks 513/513 PASS; PWA 266/266 PASS | Not tracked on `main`; removed from `chore/per-workspace-env` | None — deliberately retired as unnecessary AI-generated scope |
| **PWA Frontend & Node Server** | `pwa/`, `tests/pwa/` | `v2.0.0` / UI v7 + 洗衣加购/支付宝收银 + **全量洗衣/快递/喝水审计修复（对齐 Android 1.3.5 洗单核对、三分区快递、喝水安全启动锁）**, Vite 6, Preact 10, Node server | Live (deployed on Azure; pushed to `origin/chore/per-workspace-env` and PWA-only merge on `origin/main`) | `npx tsc --noEmit` (0 errors), `node --test ../tests/pwa/*.test.mjs` **266/266 passed** (0 failed, 0 skipped), `npm run build` and `npm run build:electricity` pass. Real Edge Chromium CDP E2E (`.oil-ui/parity-qa/e2e-audit-wave1.mjs`, all `userapi.qiekj.com` calls mocked via CDP Fetch, external requests aborted) passed 7 scenarios: `workStatus` free count, timed tier selection + Alipay bridge deep link, journal reconcile release on paid, `ordersError` instead of fake empty list, untimed SKU official 消毒液 addon (`¥5`, addon `goodsId 88` + `copyCount`), water manual bind `fromScan:false`, PDD `IN_TRANSIT` in `运输中` and `TIMEOUT` labeled `超时` in `已签收`, cancel order → `orderStatus=4` auto-releases journal and clears pay/cancel banner. Screenshots visually inspected. Earlier interim minimal hotfix on `hotfix/high-risk-min` passed **176/176** tests and 4 CDP scenarios (`.oil-ui/parity-qa/e2e-hotfix-min.mjs`). | Azure serves full parity build backend `server/` + `pickup.js` + `dist/` (`main-Dwaoiv6L.js`, `main-CqFk-Qit.css`, `theme-BNVJTgNd.js`, `theme-Ch1Xrf6Y.css`) deployed 2026-12-30 07:40 UTC. `nishi-pwa` restarted (`MainPID` 45963, `ActiveEnterTimestamp` `Wed 2026-12-30 07:40:25 UTC`, `active`, 0 journal error lines). Live HTTPS `/`, hashed JS/CSS, `sw.js` (`v5-my9tplqh`), `alipay-cashier.html`/`.js` match local build byte-for-byte (`index.html` sha256 `f41d11a6…838b9c`). `.data/` intact, `/etc/nishi-pwa-electricity.env` `root:root 600`. Backup `/opt/nishi/pwa-backups/pre-audit-parity-20261230-074016`. Live read-only `POST /api/electricity/zones` returned HTTP 200 with 3 campuses. | Wash tier contracts implemented on this branch follow Android 1.3.5 (`origin/main` commits `622c000`/`06b0713`/`b2bd876` WashPendingReconcile/Store semantics) even though the checked-out Kotlin sources on `chore/per-workspace-env` are 1.3.3 — Android app binaries were not rebuilt. Real-device Alipay `tradePay` popup, live SF Geetest+SMS / YJY, live PDD QR / `54002` and real water machine checkout still require user on-device verification. |
| **PWA Electricity Cloud Function** | `pwa/deploy/electricity-fc-function.mjs`, `pwa/deploy/build-electricity.mjs` | Tencent SCF Guangzhou, Node.js 24.11, 128 MB | Live and tracked locally | ZIP tests passed (`build:electricity` clean of `ilife798.com`). Live `POST /api/electricity/zones` (`{}`) returned HTTP 200 with 3 campuses (`西校区`, `主分区`, `东校区`) after the `nishi-pwa` restart on 2026-12-27. | Existing `nishi-electricity` SCF function remains in use (not re-uploaded; SCF handler unchanged). Locally rebuilt ZIP only verified by tests. | Uses the default HTTPS Function URL. See section 8 for the proposed migration. |
| **PWA CI** | `.github/workflows/pwa-check.yml` | Ubuntu and Node.js 24 | Hosted CI green on `chore/per-workspace-env` | Ran all five shell steps against a clean `git archive` locally (166/166 tests), **and** GitHub-hosted run [`52114358168`](https://github.com/gulijushi-svg/nishi/actions/runs/52114358168) (`verify`, `ubuntu-latest`, Node 24) succeeded on `46843be` (`npm ci`, `npx tsc --noEmit`, `npm test`, `npm run build`, `npm run build:electricity` all pass). | Runs on relevant pushes, pull requests and manual dispatch. Read-only checkout, no deployment. | `main` branch has not received this branch's commits via push/PR yet. |
| **Orca Workspace Recipe** | `orca.yaml`, `scripts/orca-vm/` | Local Windows Orca runtime + Android SDK bootstrap | Active | Last commits on `chore/per-workspace-env` (`788d5da`) | Tracked on `chore/per-workspace-env` | Branch not yet merged into `main` |

---

## 2. Project Overview

**Nishi (泥石)** is an unofficial, student-built campus life aggregator for **Zhengzhou Normal University (郑州师范学院, ZZNU)**. It combines academic schedule, grades, exams, empty classroom queries, Chaoxing Xuexitong (学习通) notifications/todos, course notes, campus drinking water (慧生活 798), self-service laundry (企鹅洗衣), dorm electricity (完美校园), PU Pocket (PU 口袋) second-classroom activities, and express parcel tracking / pickup identity codes.

This monorepo houses **four client platforms**:

1. **Android (`app/`)** — Kotlin, Jetpack Compose, Material 3, DataStore, WorkManager, AlarmManager, home widgets. Release APK targets `arm64-v8a` only; Debug includes `arm64-v8a` + `x86_64`. Includes offline `demo`, `qa`, and `pickup` build variants.
2. **iOS (`ios/`)** — Pure SwiftUI + `NishiCore` SwiftPM package + `NishiWidget` WidgetKit extension, generated via XcodeGen (`ios/project.yml`).
3. **HarmonyOS (`harmony/`)** — Native ArkTS / ArkUI project (must be opened in DevEco Studio at `harmony/`, **not** repo root).
4. **Web PWA (`pwa/`)** — Modern Vite + Preact + TypeScript + Lucide + jsQR mobile/desktop responsive PWA with 5 native-matched color palettes, offline Service Worker precaching (`sw.js`), a zero-runtime-dependency Node.js same-origin API + static server (`pwa/server/`), an operations dashboard (`/admin`), and a bundled domestic cloud function for dorm electricity.

---

## 3. Repository Layout

```text
nishi/
├── README.md                        # User-facing Chinese README (screenshots & feature guide)
├── README.en.md                     # THIS FILE — English AI handoff guide & live status ledger
├── AGENTS.md                        # Points AI contributors to the required status updates
├── BUILD.md                         # Android / iOS / HarmonyOS build & QA variant instructions
├── VERSIONING.md                    # SemVer, versionCode, build variants, and GitHub Release rules
├── orca.yaml                        # Local disposable Orca workspace environment recipe
├── .github/workflows/               # Android, iOS, HarmonyOS, PWA, releases and Gitee mirror
│
├── app/                             # Android app (Kotlin / Jetpack Compose / Material 3)
│   ├── build.gradle.kts             # Version 1.3.3 (56), build types: debug/release/demo/qa/pickup
│   └── src/
│       ├── main/java/com/fengkao/timetable/
│       │   ├── data/                # Campus API clients, repos, local encrypted storage
│       │   ├── notify/              # AlarmManager reminders for course notes
│       │   ├── ui/                  # Compose screens, themes, navigation
│       │   └── widget/              # 2x2 and 4x2 home screen widgets
│       ├── demo/                    # Offline demo variant (no INTERNET permission, synthetic fixtures)
│       └── test/                    # JVM unit tests
│
├── ios/                             # Native SwiftUI iOS project
│   ├── project.yml                  # XcodeGen spec (1.3.3 / 56; NishiApp, NishiAppSideload, NishiWidget)
│   ├── CURSOR_HANDOFF.md            # Historical directory ownership split for parallel iOS work
│   ├── NishiCore/                   # SwiftPM core package (models, parsers, tests)
│   ├── NishiApp/                    # SwiftUI app shell, design system, features
│   ├── NishiWidget/                 # WidgetKit extension
│   └── Vendor/                      # AlipaySDK.xcframework & bundle
│
├── harmony/                         # Native HarmonyOS ArkTS / ArkUI project (open THIS dir in DevEco)
│   ├── README.md, BUILD.md, PARITY.md
│   ├── entry/src/main/ets/          # ArkTS source
│   ├── scripts/check.mjs            # Host-side test runner (513 tests)
│   └── tests/                       # Host tests
│
├── tools/                           # Only untracked local scripts exist here now
│   ├── zznu_empty_classroom_probe.py    # [UNTRACKED] Local academic empty-classroom API probe script
│   └── zznu_empty_classroom_out/        # [GITIGNORED] Private raw probe data
│
├── pwa/                             # Production PWA, Node server and SCF deployer
│   ├── package.json                 # Scripts: dev, build, build:electricity, start, test
│   ├── vite.config.ts               # Preact + custom nishiSwManifestPlugin (generates dist/sw.js)
│   ├── index.html, admin.html       # Entry HTMLs (strict CSP in index.html)
│   ├── calendar.js, data.js, grades.js, import.js, pickup.js  # Shared pure JS domain modules
│   ├── src/
│   │   ├── App.tsx, admin.tsx, api.ts, theme.ts, types.ts, washPay.ts
│   │   ├── usePickupParcels.ts       # In-memory multi-platform parcels + coalesced sync + override merge
│   │   ├── pickupOverrides.ts        # Local-only mark-picked/delete overrides (hashed buckets, no parcel data)
│   │   ├── pickupGroups.ts           # Cross-platform grouping, search and code backfill helpers
│   │   ├── homeServices.ts           # Pure home-service order model, validation & localStorage persistence
│   │   ├── useServiceReorder.ts      # Pointer/touch long-press drag, FLIP, ghost drop & keyboard reorder hook
│   │   ├── directClients.ts         # Browser-direct CORS clients for Wash & PU Pocket
│   │   ├── components/              # BrandLogo, BottomSheet, Primitives, QrScanner, GeetestCaptcha
│   │   ├── views/                   # Top-level pages + academic/, pickup/ (SfHub, PddPanel), profile/ subviews
│   │   └── styles/                  # app.css, home.css, water.css, wash.css, pickup.css, sf-hub.css, pdd-panel.css, etc.
│   ├── server/                      # Zero-dependency Node.js same-origin server
│   │   ├── index.mjs                # HTTP router, static serving, /api/*, /api/admin/*, rate limit
│   │   ├── sessions.mjs             # CookieJar & session summary
│   │   ├── store.mjs                # AES-256-GCM persistent sessions (incl. SF/PDD creds), announcements, tickets
│   │   ├── teaching.mjs             # Zhengfang academic portal client + term fallback
│   │   ├── pickup.mjs               # Taobao and Cainiao sessions, parcels and identity codes
│   │   ├── sf.mjs                   # SF MIMP SMS login + staticSeg + ACS barcode + YJY tracking client
│   │   ├── pdd.mjs                  # PDD QR login, 54002 verification, dual-source pull & order detail client
│   │   ├── pddAnti.mjs              # PDD anti-content signer (node:vm) + vendor/pdd/module_*.js
│   │   ├── xuexitong.mjs            # Chaoxing Xuexitong notices & fallback schedule
│   │   └── services.mjs             # ElectricityClient (shared with SCF), Water safe-start, Wash, Pocket clients
│   ├── deploy/
│   │   ├── electricity-fc-function.mjs  # SCF/FC event handler (`main_handler` & `handler`)
│   │   ├── build-electricity.mjs        # Bundles standalone CJS `index.js` into `deploy/out/nishi-electricity.zip`
│   │   ├── nishi-pwa.service            # systemd unit template
│   │   ├── Caddyfile                    # Optional reverse proxy template
│   │   ├── cloudflared-config.yml.example
│   │   └── upstream-relay-server.mjs    # Optional domestic HTTP relay (allowlisted 3 hosts)
│   └── .data/                       # [GITIGNORED] Runtime encrypted sessions, admin.token, master.key
│
├── tests/pwa/                       # 27 Node test files (166 tests): unit, API routes, SCF ZIP and Preact/JSDOM UI suites
├── docs/                            # Release notes, screenshots, HarmonyOS acceptance evidence
└── scripts/                         # Release prep & local Orca VM workspace scripts
```

---

## 4. Upstream Campus Service Routing

Understanding how each campus upstream is accessed — especially in the **overseas-hosted PWA** — is critical so future edits do not break connectivity or leak credentials.

| Upstream Service | Endpoint / Protocol | Native Apps (Android / iOS / Harmony) | PWA (`https://app.nishiapp.app`) | Security & Auth Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Zhengfang Academic Portal (教务)** | `https://jwgl.zznu.edu.cn/jwglxt/` | Direct HTTPS from device + WebView import fallback | **Server-direct** via `pwa/server/teaching.mjs` (`/api/teaching/*`) | Automatically prioritizes current Beijing-time academic term and falls back to portal default & adjacent terms (`term=3` -> `xqm=16`). `/api/teaching/login` returns `schedule` + `scheduleError`. |
| **Xuexitong (学习通)** | Chaoxing mobile/web APIs | Direct HTTPS from device | **Server-direct** via `pwa/server/xuexitong.mjs` (`/api/xuexitong/*`) | Read-only notice aggregation (todos, schedule changes, raw notices) + fallback schedule import. |
| **Drinking Water (慧生活 798)** | `https://i.ilife798.com/api/v1` | Direct HTTPS (`water.properties` optional override; Android `startFromWidget` semantics) | **Server-direct** via `pwa/server/services.mjs` (`/api/water/*`, safe-start in `startDeviceSafe`) | Graphic captcha + SMS login; bind, status precheck, safe start. Pre-checks status, records `lastControlAttempt` on `session.water` (+ persists) before sending, falls back `ptype=91 → 21` ONLY on `{-82, -88, -20}` (never on timeout/network, which returns 502 `启动结果未确认`), enforces a 10s anti-repeat cooldown (429 `retryAfterSec`) and maps `-87` to HTTP 400 (not 401). UI shows `已启动` for 2.5s + 10s cooldown button, then silently refreshes status — NO endless `mm:ss` duration timer. `startDeviceSafe(sessionWater, id, onPersistAttempt, isSessionActive)` uses a non-enumerable in-memory `startInFlight` flag (never persisted, cleared in `finally`) to reject concurrent starts with HTTP 429, and after precheck re-checks `isSessionActive()` before writing `lastControlAttempt` or sending `/dev/start` (stale/logged-out session → HTTP 409). Water routes infer 401/session clearing ONLY from structured flags (`sessionExpired`/`httpStatus===401`/`WaterSessionExpired`), never message text; `bindCode` always includes the bound `res.id` in the list passed up and coalesces device refreshes. |
| **Self-Service Laundry (企鹅洗衣)** | `https://userapi.qiekj.com` | Direct HTTPS + Alipay SDK | **Browser-direct CORS** (`pwa/src/directClients.ts`) | Overseas server IPs are blocked by upstream WAF. Browser calls official API directly from the user's domestic network; token stays in `localStorage` only. Allowed by `pwa/index.html` CSP `connect-src`. `workStatus` 10 (and 1) treated as idle/free; timed SKU tiers (`perPrice` from `extAttr`) use a two-step `确认下单` flow; `/trade/create` returns `orderId`/`tradeNo`, prePay uses `payType: '13'` (Alipay ONLY); session-expiry errors reset local wash login state. Wash addons follow Android parity: `washInspect` also calls `/goods/attachList/v3` (non-blocking fallback `[]`) plus `skus` `isAddon` items; selection defaults to **unchecked**; only untimed SKUs where `supportsWashAddons` (`attach != 0 || (!桶自洁 && !单脱水)`) append addons to `items` (SKU addons: `{goodsId: machineGoodsId, skuId, amount:'1', num:'1', soldType:'1'}`; `attachList` official addons: `{goodsId: addon.goodsId, skuId: addon.skuId, amount: String(copyCount), num:'1', soldType:'1'}` with `copyCount` parsed from `description` `N份`). `washOrder` re-fetches `/goods/normal/skus` and `/goods/attachList/v3` to validate requested addon IDs (never trusts client-supplied item arrays). Re-pay of existing unpaid orders uses `/api/wash/prepay` → `/pay/unify/prePay` with `againFlag: '1'` (no new `/trade/create`); cancel uses `/api/wash/cancel` → `/order/cancel` with `orderId` after an inline two-tap `确认取消`. Upstream `code = 2128` maps to a friendly message pointing to `历史订单` and switches tab to `orders`. **Alipay launch**: `appId=20000067` is Alipay's H5 WebView container which only accepts `url=`. Passing `orderString=` opens a blank white WebView. `washPay.ts` builds `alipays://platformapi/startapp?appId=20000067&startMultApp=YES&url=<encoded https://<origin>/alipay-cashier.html#orderStr=...&amount=...>`; `pwa/public/alipay-cashier.html` + `pwa/public/alipay-cashier.js` (external JS file so strict CSP never blocks it) reads `orderStr` from `location.hash` (never sent over HTTP, never re-encoded) and calls `window.AlipayJSBridge.call('tradePay', { orderStr }, cb)` (`9000` → `popWindow` after 600ms; `6001` → cancelled with explicit user-tap retry; never auto-pops a loop). `WashPage` auto-refreshes `/api/wash/home` on `visibilitychange` return. Wash token is NEVER placed in the bridge URL. **Pending-trade journal & reconcile (Android 1.3.5 parity)** — `directClients.ts` keeps a per-account localStorage journal `nishi.wash.pendingTrade.v1.<phoneKey>` (legacy `nishi.wash.pendingTrade.v1` migrated to its owning account key and never blocks other accounts; never persisted to server). Before `/trade/create`, `reserveWashTrade` writes a reservation and verifies persistence (blocking order creation if localStorage write fails); explicit upstream `code != 0` business rejections (e.g. `2128`) release the reservation immediately, while uncertain network/5xx failures keep it. Official addons fail closed BEFORE `/trade/create`: when official addons were requested, `attachList/v3` failure aborts (only non-official SKU addons are lenient) and missing official SKU aborts — never silently drops paid addons. `orderStatus` `1..4` (`1` 已超时, `2` 已支付, `3` 已完成, `4` 已取消) are terminal (`washOrderStatusText(4)='已取消'`, `isWashExpiredStatus` true for 1 and 4). Reconcile matches `references` in page-1 `/order/list`, probes `/order/detail` (`orderId`) for ALL references when unmatched, classifies `RESOLVED | MATCHED_PENDING | UNMATCHED`, and only auto-releases on `RESOLVED`. `/api/wash/reconcile` and `/api/wash/release-pending` (run client-side in `handleDirectServiceApi` via browser `fetch` to `userapi.qiekj.com`, NOT on the Node server) expose `outcome`/`canConfirmMissing`/`unavailable`. Banner pay/cancel buttons render ONLY when a row strictly matching `record.references` is on page 1 with `orderStatus === 0` (never falls back to an unrelated pending order). Session expiry follows `looksAuthError` (HTTP 401/403, `code=2`/`401`, or non-excluded login/token/auth/expiry message) and clears localStorage wash token only when `getWashSession().token === token`. **Wash routes are browser-direct**: `/api/wash/*` never hits the Node server in production (handled by `isDirectServicePath` in `api.ts` -> `handleDirectServiceApi`). |
| **PU Pocket (PU 口袋)** | `https://apis.pocketuni.net/` | Direct HTTPS + scoped official H5 WebView (`*.pocketuni.net`) | **Browser-direct CORS** (`pwa/src/directClients.ts`) | Same overseas-IP WAF reason as laundry. Token stays in `localStorage` only. Allowed by `pwa/index.html` CSP `connect-src`. |
| **Dorm Electricity (完美校园)** | `xqh5.17wanxiao.com` (`jmData` protocol) | Direct HTTPS from device | **Azure Backend → Tencent Cloud SCF (Guangzhou) → 完美校园** | Mobile calls same-origin `/api/electricity/*`. Azure sends authenticated POST (`X-Nishi-Token`) to Tencent Cloud SCF `nishi-electricity`. SCF verifies SHA-256 digest (`NISHI_ELEC_TOKEN_SHA256`) using `timingSafeEqual` before calling upstream. Queries allow manual student ID; `/api/electricity/bind` enforces active `session.teaching` matching the student ID. |
| **Express Pickup (快递取件)** | Taobao/Cainiao, SF (`mcs-mimp-web.sf-express.com`, `ant.yshoufa.com`), PDD (`mobile.yangkeduo.com/proxy/api`) | Native accounts, parcel lists and identity codes | Same-origin `/api/pickup/taobao/*`, `/api/pickup/sf/*` and `/api/pickup/pdd/*` (server-direct clients `pickup.mjs`, `sf.mjs`, `pdd.mjs`) | Taobao: SMS login, account switching, station sync, waybill lookup, tracking & identity codes; batch SMS paste supported in UI. SF: inline Geetest v4 (`d6ee898c223af2b2374447d5af25d51b`, `product: 'bind'`, loaded in main document — never iframe — allowed by `index.html` CSP `*.geetest.com`) → MIMP SMS login → `staticSeg` + offline per-second rotating ACS barcode + `queryStudentWaittingWaybill` + optional YJY token for tracking. PDD: **QR-code login ONLY** (`uqr` SVG rendered from server QR URL, `node:vm` `anti-content` via `pddAnti.mjs` + `vendor/pdd/module_*.js`, 3s polling, `54002` secondary verification via `/api/pickup/pdd/verify/sms` & `/verify/finish` or official URL fallback — never SMS login, which kicks the PDD App offline). Never send real SMS or log in with real accounts in automated tests. **Pickup tab & dedupe invariants**: `segmentsOf` maps `已签收` → 已签收, `transit === true` → 运输中, else 待取件; `UNKNOWN` (PDD) and non-`wait_out_warehouse` YJY (`SfAdapter.mapExpress` UNKNOWN mapping, unless missing `state` with a real pickup code) carry `transit: true`; `TIMEOUT` shows label `超时` inside 已签收. SF `fetchPackages` attaches NON-ENUMERABLE `failedSources` and `channelStatus` to its returned array; `/api/pickup/sf/packages` spreads `items` and forwards `failedSources`/`channelStatus` so `usePickupParcels` preserves cached MIMP/YJY items on transient partial failure (unless that channel's auth failed / credentials were cleared). SF YJY 401 errors carry `fromYjy: true` and clear ONLY `yjyToken`. `PickupPage` local re-add uses override action `'reset'` (clears both `picked` and `deleted`), `dedupeParcels` keeps a usable-code pending main out of 已签收 when merged with a signed copy, and `upsert` writes PDD/SF items into `extras` (never overwriting usable codes with codeless hits). Pickup 401 responses include `accounts: sessionSummary(session)` and `api.ts` updates the cached accounts and notifies `watchPickupSession` listeners without wiping other platforms. |

### PWA Storage, Caching & Security Invariants

- **Server sessions**: Encrypted at rest with AES-256-GCM in `pwa/.data/` (`NISHI_SESSION_SECRET` / `.data/master.key`), bound to `HttpOnly; SameSite=Lax; Path=/api` cookie `nishi_sid` (`Secure` on HTTPS or `NISHI_SECURE_COOKIE=1`).
- **Admin dashboard (`/admin`)**: Authenticated via `Authorization: Bearer <token>` or `X-Admin-Token` (`NISHI_ADMIN_TOKEN` / `.data/admin.token`, constant-time check). Provides anonymous usage overview, upstream probes (electricity probe fetches real campus zones), announcements, and multi-turn feedback ticket replies.
- **Rate limiting**: Default `180` API requests/min/IP (`NISHI_RATE_LIMIT`), body cap `256 KB` (`4 KB` on SCF function).
- **Service Worker (`dist/sw.js`)**: Auto-generated at build time by `nishiSwManifestPlugin` in `pwa/vite.config.ts` with version prefix `v5-<timestamp>` and hashed precache list. **Never caches `/api/*` or `/admin`**; navigation requests to `/alipay-cashier.html` bypass the `index.html` fallback so the Alipay bridge page always loads its own HTML (and its external `alipay-cashier.js` must be present in `dist/`).
- **Pickup privacy** Keep synced parcels (Taobao, SF, PDD `extras`) and waybill results out of persistent `AppState.parcels`, `localStorage` and exported JSON backups. On load and restore, `localParcels` filters old remote records. `usePickupParcels` preserves `extras` when Taobao is unlinked (SF/PDD-only mode works) and coalesces concurrent extra syncs. Local mark-picked/delete overrides live only in `localStorage` key `nishi.pwa.pickup.overrides.v1` under FNV-1a-hashed bucket keys (`b<hex>`) containing ONLY `{ picked: { KEY: ts }, deleted: { KEY: ts } }` where `KEY` is uppercase tracking number or `CODE:<code>` — never station names, addresses or user IDs; buckets across all connected platforms are merged by max timestamp so linking Taobao later never loses PDD/SF marks. PDD `pendingQr` (`secretKey`/`ticket`) stays server-side only (note `qrContent` URL legitimately embeds `secret_key=` as part of the QR image, never log it); PDD cookies (`cred.cookies`) persist encrypted in `.data/` and survive server restarts (in-flight `pendingQr` does not — after restart poll returns `expired`). The UI discards outstanding reads and visible account codes after logout or account change. An opaque storage marker updates other tabs. The independent SF configuration stays on this device until unlinked. Never log `adminToken` (startup log prints only the `.data/admin.token` path), tokens, cookies or SMS codes.
- **Home service order** The 10 services (`electricity`, `pickup`, `water`, `wash`, `grades`, `exams`, `notices`, `classroom`, `pocket`, `accounts`) live in one flat `.util-board` grid in `HomeView.tsx` (`LiveUtilities`). Mobile collapsed view shows items 1–4; expanded view shows all 10 in a 4-column grid; desktop (`>=960px`) shows the first 9 in a 3×3 matrix. Custom order is stored only under localStorage key `nishi.pwa.homeServiceOrder` (default order removes the key; `normalizeServiceOrder` sanitizes unknown/duplicate ids and appends new services). Desktop 3×3 visibility is `nth-child(n+10) { display: none }` — do not render a separate second DOM tree for top services or FLIP/drag references will break.
- **Hosting** Production uses Azure and Tencent SCF without a personal computer, local tunnel or relay.

---

## 5. Live Production & Deployment Snapshot (PWA)

- **Public PWA URL**: `https://app.nishiapp.app` (Admin: `https://app.nishiapp.app/admin`)
- **Live release (latest, 2026-12-30 15:40 UTC+8)** Full parity audit build (`chore/per-workspace-env` local parity commit on `48ef412`) deployed to Azure `/opt/nishi/pwa` (`server/{index,sessions,sf,pdd,pickup,services}.mjs`, root `pickup.js`, `dist/`) with rollback backup `/opt/nishi/pwa-backups/pre-audit-parity-20261230-074016`. `nishi-pwa` restarted: `ActiveEnterTimestamp` `Wed 2026-12-30 07:40:25 UTC`, `MainPID` 45963, `active`, 0 journal errors. Live HTTPS byte-identical to local build: `index.html` sha256 `f41d11a651ba91aa7b64aeb8bb4dd7eeb7783f57fe2d6ecca2067b1b23883b9c` (`main-Dwaoiv6L.js` sha256 prefix `d233a03e9b7ea420`, `main-CqFk-Qit.css` prefix `2923a8a2b1385198`), `sw.js` version `v5-my9tplqh`. `.data/` files intact (`master.key`/`admin.token` sha256 unchanged, `sessions.enc` valid and `root:root 600`), `/etc/nishi-pwa-electricity.env` `root:root 600`. Live `POST /api/electricity/zones` HTTP 200 (3 campuses).
- **Previous live release (2026-12-30 interim minimal hotfix, superseded same day)** Branch `hotfix/high-risk-min` (`b79aee6`, base `48ef412` + minimal hotfix `main-CRVDYvpA.js`) was deployed at `2026-12-29 16:03:20 UTC` with backup `/opt/nishi/pwa-backups/pre-audit-parity-20261229-160304` after user initially chose minimal scope, then superseded by the full parity build above when user said `你现在可以做之前没做的了`.
- **Previous live release (2026-12-29)** Frontend-only `dist/` update from the local wash fix commit on `chore/per-workspace-env` was atomically swapped into `/opt/nishi/pwa/dist` on Azure (backup `/opt/nishi/pwa-backups/pre-wash-fix-20261229-142201`, previous hashed bundles preserved in `assets/`). Live verified by SHA-256 over HTTPS: `index.html` `50fda674644145fe061fb7dff6e4141c0672c35c372d76061d9b6e969da8067e` (`main-CgcTR_Rn.js`, `main-C-1favVs.css`), `sw.js` (`v5-` bypass for `/alipay-cashier.html`), `alipay-cashier.html` `825a7f3232fe3d0453a3ecd24008467cb486eb56678ab8d7fe7a8bcbf9c0575a`, `alipay-cashier.js` `4fc33912a2e9a8c10fb0001c7c4f650add6e74656997ba43f88f1c7e39c85cb1` — all HTTP 200. `nishi-pwa` was **not** restarted (`MainPID` 23555, `ActiveEnterTimestamp` `Sun 2026-12-27 13:12:14 UTC` unchanged). Live `POST /api/electricity/zones` (`{}`) returned HTTP 200 with 3 campuses.
- **Previous live release** On 2026-12-27 the pickup SF/PDD parity + water safe-start + campus craft build (`63d5455`, identical to clean-archive `bfafdbc` frontend dist — `index.html` sha256 `bf7903d06ff779ee89d2c146e70f6e96ad4f83a3e46a535938ece293dbf45e8a`, main script `main-DbrxdVHD.js` sha256 `c2354aed174ddd994ed2c1a9c5bb70d4768903498827524e21134dd6ad885f03`, main CSS `main-CWQca_9F.css` sha256 `a55f8686dd55d0da07e155cfc11793544283d242f7cd495e4ca529be7061930e`, `theme-BNVJTgNd.js`, `theme-Ch1Xrf6Y.css`, Service Worker `v5-my5v707e` sha256 `d8dce4e85d9829ee771d1b6e436a43bc6e37259e913207e3da827cd4f32034c3`) was deployed to Azure `/opt/nishi/pwa` from a clean `git archive` build. Backend `server/` (including new `sf.mjs`, `pdd.mjs`, `pddAnti.mjs`, `vendor/pdd/`, plus updated `index.mjs`, `services.mjs`, `sessions.mjs`, `store.mjs`), root `pickup.js` and `data.js` were also deployed, and `systemd` unit `nishi-pwa` was restarted twice (`ActiveEnterTimestamp` `Sun 2026-12-27 08:47:44 UTC` → `13:11:07 UTC` → `Sun 2026-12-27 13:12:14 UTC` for the final log-redaction upload; `systemctl is-active` = `active`, journal clean, no errors, admin token no longer logged). Earlier hashed main/theme bundles (`main-40kh1Cl3.js`, `main-CE4PvINH.js`, etc.) remain in `assets/` so pages opened before the update keep working.
- **Rollback backups** On Azure: pre-wash-fix `dist/` backup at `/opt/nishi/pwa-backups/pre-wash-fix-20261229-142201` (`chmod 700`, rollback = restore that `dist/` into `/opt/nishi/pwa/dist` — no service restart required); pre-parity full snapshot (previous `dist/`, `server/`, `pickup.js`, `data.js`, `package.json`) at `/opt/nishi/pwa-backups/pre-parity-20261227-131107-bfafdbc` (`chmod 700`); pre-reorder snapshot at `/opt/nishi/pwa-backups/pre-reorder-20261227-112435-400a905/`; earlier v7 snapshots at `/opt/nishi/pwa-backups/pre-v7ui-20261227-105116/` and `/opt/nishi/pwa-backups/pre-v7ui-20261227-105457/`; pre-v7 v6.3 snapshot at `/opt/nishi/pwa-backups/pre-pickup-20261227-1720-de2ef71/`.
- **Runtime scope** Frontend `dist/` is from the 2026-12-29 wash fix; backend `server/`, `pickup.js`, `data.js` remain from `63d5455` and `nishi-pwa` was not restarted for this frontend-only wash fix. `.data/` (`sessions.enc`, `master.key`, `admin.token`) and `/etc/nishi-pwa-electricity.env` were untouched. (On 2026-12-27 `63d5455` backend + `dist/` were deployed and restarted; `ActiveEnterTimestamp` remains `Sun 2026-12-27 13:12:14 UTC`.) The Tencent SCF electricity function was not re-uploaded because electricity code was unchanged.
- **Domain**: `nishiapp.app` — DNS hosted on Name.com, registered until **`2027-11-27`**.
- **App Origin Server (Azure)**:
  - Runs `systemd` unit `nishi-pwa` (enabled on boot) serving `/opt/nishi/pwa` (`HOST=127.0.0.1`, `PORT=4173`).
  - Electricity secrets live **only** on Azure in `/etc/nishi-pwa-electricity.env` (`root:root`, `0600`) loaded via systemd drop-in `/etc/systemd/system/nishi-pwa.service.d/electricity.conf`:
    - `NISHI_ELEC_FUNCTION_URL`
    - `NISHI_ELEC_FUNCTION_TOKEN`
  - **Deployment checklist for Azure updates**:
    1. Run `cd pwa && npm ci && npx tsc --noEmit && npm test && npm run build && npm run build:electricity`.
    2. If `pwa/server/services.mjs` (electricity logic) or `pwa/deploy/electricity-fc-function.mjs` changed, also run `npm run build:electricity` and upload `pwa/deploy/out/nishi-electricity.zip` to Tencent Cloud SCF `nishi-electricity`.
    3. Compare the live hashes with the expected release and preserve `.data/` and `/etc/nishi-pwa-electricity.env`. For frontend changes, back up and atomically replace `dist/` and verify HTTP responses. For backend changes, back up the affected runtime modules and restart `nishi-pwa` after updating them. Reload systemd only if unit files changed.
    4. Verify `POST https://app.nishiapp.app/api/electricity/zones` (`Content-Type: application/json`, body `{}`) returns a non-empty campus list, and confirm static asset hashes match `dist/` with no function URL/token exposed in frontend bundles.
- **Electricity Cloud Function (Tencent Cloud SCF)**:
  - Region: Guangzhou (`ap-guangzhou`), namespace `default`, function `nishi-electricity`.
  - Runtime: Node.js 24.11 event function, handler `index.main_handler`, 128 MB RAM, 18s timeout, pay-as-you-go (no package, no provisioned concurrency, no log delivery, no extra execution role).
  - Env var on SCF: `NISHI_ELEC_TOKEN_SHA256` (64-char hex SHA-256 of the raw UTF-8 token without trailing newline).
  - Trigger: Default public HTTPS Function URL (parameter compatibility off, CORS off). Note: Tencent docs state Function URLs persist permanently, but default domains are marked test-only without SLA; `.app` cannot obtain mainland China ICP filing for a custom SCF domain.

---

## 6. Build, Test & Verification Commands

### PWA (`pwa/`) — Use Node.js 24 for development, tests and CI

```bash
cd pwa
npm ci                      # Install dev/build dependencies (server itself has zero runtime deps)
npx tsc --noEmit            # TypeScript type check
npm test                    # Includes Preact DOM scenarios (pickup, sheet, home-services reorder), API tests and SCF ZIP checks
npm run build               # Build production dist/ + hashed precache dist/sw.js
npm run build:electricity   # Bundle standalone deploy/out/nishi-electricity.zip (SCF/FC)
npm start                   # Serve http://127.0.0.1:4173/ and /admin
npm run dev                 # Vite dev server on :5173 (proxies /api -> :4173)
```

[The PWA workflow](.github/workflows/pwa-check.yml) runs the first five commands. The tests import TypeScript directly with Node and bundle the app in memory with esbuild for jsdom. Test fixtures replace every network response in the UI tests. The development-only override for `vite-prerender-plugin@0.5.15` selects a patched `node-html-parser` dependency. Recheck the override when updating the Vite preset.

### HarmonyOS (`harmony/`)

```bash
TZ=Asia/Shanghai node harmony/scripts/check.mjs     # Host test suite (513 tests)
TZ=UTC node harmony/scripts/check.mjs               # Verify timezone stability
```

### Android (`app/`) — Requires JDK 17 + Android SDK 36 (Build Tools 36.0.0)

```powershell
.\gradlew.bat :app:testDebugUnitTest                # JVM unit tests
.\gradlew.bat :app:lintDebug                        # Android Lint
.\gradlew.bat :app:assembleDebug                    # Debug APK (arm64-v8a + x86_64)
.\gradlew.bat :app:assembleDemo                     # Offline Demo APK (no network permission)
.\gradlew.bat :app:assemblePickup                   # Dedicated pickup QA APK
.\gradlew.bat :app:testPickupUnitTest               # Pickup unit test suite
.\gradlew.bat :app:assembleRelease                  # Release APK (arm64-v8a; unsigned unless keystore.properties exists)
```

### iOS (`ios/`) — Requires macOS + Xcode + Swift 5.9+ (iOS 17+)

```bash
cd ios/NishiCore
swift test
swift build -Xswiftc -warnings-as-errors -Xswiftc -strict-concurrency=complete
swift test  -Xswiftc -warnings-as-errors -Xswiftc -strict-concurrency=complete
# Generate Xcode project from ios/project.yml via XcodeGen (`xcodegen generate`)
```

---

## 7. Engineering Guardrails & Pitfalls

1. **NishiLang is retired — do not reintroduce it**: NishiLang (`tools/nishilang/`, `nishi-spec/`, `NishiRollout` wrappers and all generated `Nishi*` files) was removed because there was no real cross-platform compiler requirement driving it. All platform parsers are hand-written per platform. Keep it off `main` and do not revive it on `chore/per-workspace-env`.
2. **Do not break PWA overseas-IP routing**:
   - Do not route Wash (`userapi.qiekj.com`) or PU Pocket (`apis.pocketuni.net`) back through an overseas server without domestic egress; keep `pwa/src/directClients.ts` and the `connect-src` CSP allowlist in `pwa/index.html` aligned.
   - Do not remove `X-Nishi-Token` / `NISHI_ELEC_TOKEN_SHA256` verification or expose the SCF URL/token to the browser.
   - Always run `npm run build:electricity` and re-upload `nishi-electricity.zip` after editing `ElectricityClient` in `pwa/server/services.mjs` or `pwa/deploy/electricity-fc-function.mjs`.
3. **Never touch real user bindings / write operations in live tests**: When testing against production campus services, stay strictly read-only (e.g., campus zone list or read-only room query). Do not submit real dorm room re-binds, course enrollments, laundry orders, or water starts without explicit user instruction.
4. **Preserve local work and privacy.** Inspect `git status` before editing. Never run a blanket clean or add private probe dumps, `.oil-ui/`, `.data/`, test credentials from real accounts, or generated `dist/` and `deploy/out/` artifacts to Git.
5. **Follow `VERSIONING.md` for releases**: Always update `versionCode` and `versionName` in the same commit; never reuse a published `versionCode` or move a published git tag; keep `demo`/`qa`/`pickup` `applicationIdSuffix` isolated from `com.fengkao.timetable`.
6. **Check `ios/CURSOR_HANDOFF.md`** if coordinating parallel work inside `ios/`.
7. **Never commit secrets or personal artifacts**: `.data/`, `local.properties`, `keystore.properties`, `water.properties`, `*.jks`, `.env*`, real student IDs, tokens, or real-account screenshots with personal dorm/electricity balances.

---

## 8. Known Gaps & Recommended Improvement Backlog

1. **Validate the first hosted PWA check.**
   - Local verification is complete. After an authorized push, check the first Ubuntu workflow run. A push also invokes the repository's Gitee mirror. A local commit does not publish either copy.
2. **Eliminate Tencent Cloud SCF test-domain SLA caveat (`Medium Priority`)**:
   - Currently Azure calls SCF via the default public HTTPS Function URL (no SLA). When scaling to wider campus adoption, replace the Function URL call in Azure (`pwa/server/services.mjs`) with signed Tencent Cloud SCF `Invoke` API requests using a least-privilege CAM sub-account (`scf:Invoke` on `nishi-electricity` only) — avoiding both the default-domain caveat and any need to purchase/ICP-file a mainland domain.
3. **Reconcile branches & platform versions (`Low–Medium Priority`)**:
   - Merge or clean up `chore/per-workspace-env` vs. `main`; align HarmonyOS (`1.3.2 (60)`) with Android/iOS (`1.3.3 (56)`).
4. **PWA Feature Parity (`Backlog`)**:
   - Explore Web Push or optional notice reminders, richer empty-classroom filters, and smoother laundry Alipay handoff UX on iOS/Android browsers.
   - Validate real-account SF (Geetest + SMS → MIMP/YJY live parcels & tracks) and PDD (App QR scan + `54002` secondary verification + live dual-source parcels) flows on `https://app.nishiapp.app` with the user's own accounts, and verify physical water machine start/checkout behavior in person.

---

## 9. AI Change Log (Newest First)

> **Template for future AI agents — copy this block to the top of this section on EVERY change:**
>
> ```markdown
> ### YYYY-MM-DD HH:MM (UTC+8) — <Agent / Model Name>
> - **Branch / Base Commit**: `<branch>` @ `<sha>` (`clean` | `dirty`)
> - **Scope**: `<subsystem(s) and key files changed>`
> - **Changes**:
>   - <concise bullet of what changed and why>
> - **Verification**:
>   - `<command>` — PASS/FAIL (`<counts/summary>`)
>   - Not run: `<explicitly list skipped suites or live checks>`
> - **Deployment Status**: `Local only` | `Committed (<sha>)` | `Deployed to <target>` | `Not deployed`
> - **Remaining Issues / Next Steps**:
>   - <open risks, follow-ups, or "None">
> ```

### 2026-12-31 19:00 (UTC+8) — Claude Code (Added GitHub Actions production PWA deployment workflow for multi-agent use)
- **Branch / Base Commit**: `main` and `chore/per-workspace-env` (workflow file required on default branch `main` for `workflow_dispatch` + `gh workflow run deploy-pwa.yml`).
- **Scope**: One-click / CLI-triggered serialized production PWA deployment from GitHub Actions so any agent with repository write access can deploy safely without holding a local SSH key or running local scripts.
- **Changes**:
  - Added `.github/workflows/deploy-pwa.yml` (`workflow_dispatch`, optional `branch_to_deploy` and emergency `skip_tests` input). Serialized via concurrency group `deploy-pwa-production` with `cancel-in-progress: false` so simultaneous agent dispatches queue instead of overlapping. Runs electricity freeze guard vs `origin/main` (`FETCH_HEAD`), `npm ci`, `tsc --noEmit`, `npm test`, `npm run build` (production bundle only; SCF electricity package NOT built/uploaded), packs complete backend (`server/` including `store.mjs`, `teaching.mjs`, `xuexitong.mjs`, `pddAnti.mjs`, `server/vendor/` plus root `pickup.js`, `import.js`, `calendar.js`, `grades.js`, `data.js`, `package.json`) and `dist/`.
  - Added `scripts/deploy-pwa-remote.sh` (runs as root via SSH stdin): strict known_hosts verification (`StrictHostKeyChecking=yes`), pre-switch electricity byte-equality check against live production, isolated smoke test on port 4199 with temp `NISHI_DATA_DIR` before touching production, atomic `server/` directory swap, full backup to `/opt/nishi/pwa-backups/gha-*`, automatic rollback + restart on any post-switch failure, `master.key`/`admin.token` sha256 + `/etc/nishi-pwa-electricity.env` (`root:root 600`) integrity checks, live HTTPS byte-match of `index.html` + main JS/CSS, and live read-only `/api/electricity/zones` `items` non-empty check. Never touches `.data/`.
  - Created a **dedicated** ED25519 keypair `nishi-github-actions-deploy` (separate from the maintainer's personal `~/.ssh/nishi_azure_rsa`), appended its public key to `azureuser` `authorized_keys` on `20.196.64.163` (existing key left intact), and stored 4 GitHub repository Actions secrets via `gh secret set` (encrypted at rest, private key never printed or committed): `PWA_DEPLOY_SSH_KEY`, `PWA_DEPLOY_HOST`, `PWA_DEPLOY_USER`, `PWA_DEPLOY_KNOWN_HOSTS`. Temporary local private key files were deleted. Repo visibility is PUBLIC, so no secrets are stored in code and dispatch requires GitHub write access.
- **Verification**:
  - `bash -n scripts/deploy-pwa-remote.sh` — PASS; Python `yaml.safe_load` on `deploy-pwa.yml` — PASS.
  - Live end-to-end dispatch of `deploy-pwa.yml` on GitHub Actions verified: run `52952477021` (deploying `main` `e116a4c`) PASS (~80s total, all 7 remote steps green, live HTTPS 200, assets `main-Dwaoiv6L.js` unchanged, electricity zones OK, backup `/opt/nishi/pwa-backups/gha-20261231-110107-e116a4c`). First two attempts exposed and fixed a malformed known_hosts secret and a smoke-dir cleanup race; production was never touched during either failed attempt.
  - Not run: electricity SCF upload (prohibited), live user logins/transactions. No Azure production change from the local commit itself; the test dispatch deploys the pushed branch PWA code.
- **Deployment Status**: GitHub Secrets configured; workflow committed for `main` and `chore/per-workspace-env`. Live PWA deployment test via Actions recorded below after run completes.
- **Remaining Issues / Next Steps**:
  - Any agent on any machine can now deploy `main` or `chore` (or a tested feature branch) via:
    `gh workflow run deploy-pwa.yml --ref main -f branch_to_deploy=main`
    then watch with `gh run watch <run-id> --exit-status`.

### 2026-12-31 03:15 (UTC+8, updated 03:45) — Claude Code (Removed NishiLang entirely from `chore/per-workspace-env`)
- **Branch / Base Commit**: `chore/per-workspace-env` @ `eb0c4f8` (+ this commit); `origin/main` stays at `f42c630` (already zero NishiLang files).
- **Scope**: Complete removal of NishiLang (`tools/nishilang/`, `nishi-spec/`, `NishiRollout` wrappers, generated parsers and contract/parity tests) per user decision — the DSL had no real user need and was pure AI-generated scope. 149 files changed, net ~44,600 lines deleted.
- **Changes**:
  - Deleted tracked `tools/nishilang/` (compiler, spec docs, VS Code grammar, snapshots, tests) and `nishi-spec/` (`*.nishi` + `*.nishi.test`), plus two untracked NishiLang draft guides inside `tools/nishilang/` (`GUIDE_BEGINNER.md`, `GUIDE_FROM_C.md`). Left unrelated untracked `tools/zznu_empty_classroom_probe.py` and probe outputs untouched.
  - Applied verified native revert `bc98762` (`git apply` clean, zero conflicts) to restore hand-written Kotlin/Swift/ArkTS parsers and remove `NishiRollout`, all `*/generated/Nishi*` files, and parity/contract tests across Android, iOS, and HarmonyOS. Verified that `chore` had **zero non-NishiRollout native source edits** since branching from `origin/main`, so nothing else on native platforms was lost. `main` itself was already NishiLang-free and kept Android 1.3.5 native hardening, so `main` needs no commit.
  - Updated `.gitattributes` (removed nishi-spec/nishilang/generated eol rules) and cleaned all NishiLang build commands, directory-tree entries, roadmap items, and guardrails from this guide (rule 1 now forbids reintroducing NishiLang).
- **Verification**:
  - `./gradlew.bat :app:testDebugUnitTest --no-daemon --rerun-tasks` (all 26 tasks executed, build cache bypassed) — **BUILD SUCCESSFUL**, 441 tests, 0 failures, 0 errors, 1 skipped (61 suites).
  - `node harmony/scripts/check.mjs` (Asia/Shanghai and TZ=UTC) — PASS (513/513 each).
  - `npm test` in `pwa/` — PASS (266/266). `npx tsc --noEmit` — PASS (0 errors).
  - `.oil-ui/check-electricity-untouched.py` — PASS: PWA server electricity code, `/api/electricity/*` routes, and `pwa/deploy/` 100% byte-identical; Tencent SCF `nishi-electricity` untouched. Native Kotlin/ArkTS electricity wrappers only had the `NishiRollout` dispatch wrapper removed (calling the original unchanged hand-written `native` parser bodies). Live Azure PWA deployment was not touched.
  - Not run locally: Swift/iOS tests (no Swift toolchain on Windows — dispatched macOS `ios-build.yml` via `workflow_dispatch` on `chore`), Android Lint/APK builds (`android-build.yml` dispatched via `workflow_dispatch` on `chore`). Historical changelog entries below mentioning NishiLang remain unedited as historical record.
- **Deployment Status**: Pushed to `origin/chore/per-workspace-env`; `origin/main` unchanged (already NishiLang-free); live Azure production unchanged.
- **Remaining Issues / Next Steps**:
  - Update (03:45 UTC+8): Remote CI on `e829d07` verified — HarmonyOS Host Checks `52891926269` PASS, Android Build & Unit Tests `52891916616` PASS, Mirror to Gitee `52891911601` PASS, and iOS Build & Test `52891920924` PASS (NishiCore SwiftPM tests + UI screenshot tests + sideload/full IPA packaging all succeeded). On the first iOS attempt `CainiaoCardScriptTests.testReadyHidesSpinnerAndLoginRestoresOfficialPage` hit a 10s WebView timeout (`ios/NishiApp` had zero changes in this commit, and an earlier `main` run `51075539150` also failed); rerunning only the failed job passed with no code changes.

### 2026-12-31 02:45 (UTC+8) — Claude Code (Pushed chore + PWA-only main merge; fixed CI-only PICKUP-06 timeout)
- **Branch / Base Commit**: `chore/per-workspace-env` @ `6866fcf` (+ this commit); PWA-only merge on `main` @ `0ba9969`
- **Scope**: Git push (`chore/per-workspace-env` and a PWA-only merge to `main` with zero NishiLang files and native Android/iOS/Harmony sources untouched), plus a test-harness timeout fix in `tests/pwa/pickup-ui.test.mjs`.
- **Changes**:
  - Pushed `chore/per-workspace-env` (`5daab4b..6866fcf`) to GitHub and Gitee mirror (via GitHub workflow). Created a separate `main` worktree and applied only `git diff origin/main origin/chore/per-workspace-env -- pwa tests/pwa` (`40` PWA/test files, including new `pwa/public/alipay-cashier.html`/`.js`) plus a `README.en.md` entry preserving `main`'s NishiLang-exclusion and Android 1.3.5 native notes; verified zero NishiLang files (`nishi-spec/`, `tools/nishilang/`, `*/generated/`, `NishiRollout.*`) in `origin/main` tree. Pushed `main` (`d681ce5..0ba9969`).
  - Fixed GitHub-hosted Linux CI failure `PICKUP-06` (`tests/pwa/pickup-ui.test.mjs`, runs `52887986352` on `chore` and `52888195094` on `main`): the PDD QR login modal polls at `pollIntervalMs = 3000`, but `mount()`'s `wait` helper capped at 200 iterations × `delay(10)`. On Windows each 10ms timer tick rounds up to ~15.6ms (~3.1s total, barely clearing the 3s poll), whereas on Linux CI 200 ticks finished in 2.0s and timed out before the first poll fired (only `/api/bootstrap` and `/api/pickup/pdd/qr/start` had run). Replaced iteration-count cap with a wall-clock deadline of 6s (poll every 10ms), preserving all assertions (no stale-session double sync, error toast on failed manual PDD sync, success toast on success). Test-only change: no production code, electricity code, or deployed bundle changed.
- **Verification**:
  - `node --test --test-name-pattern="PICKUP-06: PDD connect" ../tests/pwa/pickup-ui.test.mjs` — PASS before fix locally (3434ms, confirming it relied on Windows timer coarsening to exceed the 2s cap) and after fix.
  - `npm test` (`node --test ../tests/pwa/*.test.mjs` from `pwa/`) — PASS (266/266, 0 failed, 0 skipped, ~13.7s).
  - `npx tsc --noEmit` — PASS (0 errors).
  - Remote GitHub Actions on `6866fcf` / `0ba9969` before this fix: `Mirror to Gitee` PASS on both branches; `PWA checks` FAIL on both solely due to `PICKUP-06`; `Android Build & Unit Tests` on `main` (`52888195180`) running at time of writing.
  - Not run: native Android/iOS/Harmony builds locally, live user-account logins, real SMS, real wash/water/payment transactions. Electricity code (`services.mjs` electricity functions, `/api/electricity/*` routes, `pwa/deploy/`, Tencent SCF `nishi-electricity`) untouched.
- **Deployment Status**: `origin/chore/per-workspace-env` and `origin/main` updated on GitHub; live Azure production already runs the identical `dist/` bundle (`main-Dwaoiv6L.js`) from the 2026-12-30 07:40 UTC deployment and was not redeployed for this test-only fix.
- **Remaining Issues / Next Steps**:
  - Confirm new GitHub Actions `PWA checks` runs pass on both `chore/per-workspace-env` and `main` and check `Android Build & Unit Tests` result on `main`.

### 2026-12-30 15:40 (UTC+8) — Claude Code
- **Branch / Base Commit**: `chore/per-workspace-env` @ base `48ef412` (local commit on top; also local branch `hotfix/high-risk-min` `b79aee6` created earlier for the interim minimal hotfix — NOT pushed to GitHub in this turn)
- **Scope**: Full wash (`洗衣`) / express pickup (`快递`) / drinking water (`喝水`) parity audit against Android ground truth (`origin/main` 1.3.5 for wash journal reconciliation; 1.3.3/1.3.5 for pickup & water), two waves of parallel fixes, adversarial code review with independent verifiers, and production deployment to Azure `https://app.nishiapp.app`. Electricity (`电费`) was strictly frozen throughout.
- **Changes** (main groups; exact per-file list in commit):
  - **Wash**: Android 1.3.5 `WashPendingReconcile` / `WashTradeJournal` parity — per-account journal keys (`pending.<account>` local equivalent), legacy-key migration, unreadable-journal 2-tap recovery (`clearUnreadable` + live all-terminal order check), terminal statuses `1..4` (`4` = `已取消`), all-reference `/order/detail` probing with `RESOLVED/MATCHED_PENDING/UNMATCHED` outcomes, release on explicit server business rejection vs keep on uncertain network failure, pre-reserve fail-closed official addon validation (never silently drop paid addons, propagate attachList 401), Android `looksAuthError` rules (no false 401 on `优惠券/支付链接/订单 已过期/失效`), stale-401 token protection. UI: banner pay/cancel only on exact matched `orderStatus === 0` row (canonical cancel key), `checkPaid` handles status 1/4, `ordersError` instead of fake empty state. `BottomSheet` touch/drag & `closeDisabled` close-rollback fixes so a refused close never leaves the sheet stuck `closing` (`pointer-events: none`).
  - **Water**: non-enumerable in-memory `startInFlight` lock (429 on concurrent start), post-precheck `isSessionActive` re-check (409 before sending `/dev/start` on logout/switch), water-only 401 detection (never clears `session.water` on business errors), `bindCode` includes newly bound `res.id` and never falls back to old machine, coalesced `refreshDevices` on login `devices: null`.
  - **Pickup**: PDD dual-source `pick_code` check, SF relogin stale `staticSeg` cleared, YJY vs MIMP 401 isolation (`fromYjy` clears only `yjyToken`), SF partial-failure `failedSources`/`channelStatus` metadata + preservation of healthy-channel items in UI + `hasMimp` status + YJY raw barcode visibility in `SfHub`, `IN_TRANSIT`/`UNKNOWN`/YJY non-wait mapping to 运输中 and `TIMEOUT` label `超时`, session-scoped extras & local SMS dedupe, SMS `CALENDAR_DATE` guard so date strings like `12-30-2026` aren't read as pickup codes, PDD `54002` reverify + fresh `vat` token, Cainiao outbound code guards, Taobao station-list fallback in `searchWaybill` and ParseFailed-only swallowing, cross-source dedupe + SF prefix gate, `'reset'` local override action on manual/SMS add, cross-source codeless `upsert` no longer evicting `extras` usable codes, error-aware sync toasts and removal of stale post-connect `pickup.sync()` calls, `nishi:service-accounts` event syncing water/wash 401 state into React `App.tsx` accounts, `.ticket-act` `white-space: nowrap` button label wrapping fix.
  - **Electricity**: zero changes (`ElectricityClient`, `unwrapJsonLayers`, `parseAreas`, `parseElectricityRooms`, `/api/electricity/*`, `pwa/deploy/*`, SCF function all byte-identical to `48ef412` — verified programmatically before and after deploy).
- **Verification**:
  - `cd pwa && npx tsc --noEmit` — PASS (0 errors).
  - `cd pwa && node --test ../tests/pwa/*.test.mjs` — PASS (**266/266**, 0 failed, 0 skipped). (Interim minimal hotfix `hotfix/high-risk-min` separately passed 176/176.)
  - `npm run build` and `npm run build:electricity` — PASS (local ZIP build only; SCF not uploaded because electricity unchanged).
  - Real Edge Chromium CDP E2E (`.oil-ui/parity-qa/e2e-audit-wave1.mjs`, 7/7 scenarios PASS) on full build and `.oil-ui/parity-qa/e2e-hotfix-min.mjs` (4/4 PASS) on interim hotfix; all external upstream calls mocked/aborted, screenshots inspected. Two test-script assumptions caught & fixed during verification (seeded legacy key phoneKey / `untimedOnly` leftover / reconcile-before-mock-order timing — confirming no fallback-to-other-order button render).
  - Live Azure checks after deploy: `systemctl is-active nishi-pwa` = `active`, `ActiveEnterTimestamp` changed from `Tue 2026-12-29 16:03:20 UTC` to `Wed 2026-12-30 07:40:25 UTC`, 0 new journal error/exception lines; live `/`, `main-Dwaoiv6L.js`, `main-CqFk-Qit.css`, `theme-BNVJTgNd.js`, `theme-Ch1Xrf6Y.css`, `sw.js`, `alipay-cashier.html`/`.js` all HTTP 200 and byte-identical to local `dist/`; `.data/` intact; `/etc/nishi-pwa-electricity.env` `root:root 600`; `POST /api/electricity/zones` HTTP 200 (3 campuses) and `POST /api/electricity/buildings` HTTP 200.
  - Not run: Android/iOS/Harmony/NishiLang test suites (Android Kotlin sources on this branch remain 1.3.3 and unmodified; only PWA wash logic was aligned to `origin/main` 1.3.5). Real SMS sending, real account login, real wash order placement/payment/cancel, real water machine start, real SF/PDD/Taobao login were NOT executed (prohibited in automated tests).
- **Deployment Status**: `Deployed to Azure https://app.nishiapp.app (2026-12-30 07:40 UTC, backup /opt/nishi/pwa-backups/pre-audit-parity-20261230-074016)` + `Committed locally on chore/per-workspace-env`. Not pushed to GitHub (`main` not touched, no remote CI run triggered).
- **Remaining Issues / Next Steps**:
  - User on-device confirmation on a phone browser (refresh once so `sw.js` updates to `v5-my9tplqh` and `main-Dwaoiv6L.js`): wash addon selection + Alipay cashier popup, pending-order pay/cancel flow, SF/PDD parcel sync and tabs, water bind + start.
  - Push to GitHub / merge to `main` only when the user asks.

### 2026-12-29 22:22 (UTC+8) — Claude Code
- **Branch / Base Commit**: `chore/per-workspace-env` @ base `5daab4b` (local commit on top; not pushed to GitHub in this turn — user did not ask for a push)
- **Scope**: Fix user report `洗衣服务没有选购功能，然后拉起付款后，跳转到支付宝就是一个白板`. Files changed: `pwa/src/directClients.ts`, `pwa/src/washPay.ts`, `pwa/src/views/WashPage.tsx`, `pwa/src/styles/wash.css`, `pwa/vite.config.ts`, `pwa/public/alipay-cashier.html` (new), `pwa/public/alipay-cashier.js` (new), `tests/pwa/direct-clients.test.mjs`, `tests/pwa/wash-craft.test.mjs`, `README.en.md`. Server code (`pwa/server/index.mjs` etc.) and NishiLang files untouched; 3 untracked `tools/` files left untouched.
- **Changes**:
  - Root cause of Alipay white screen: `alipays://platformapi/startapp?appId=20000067` is Alipay's H5 WebView container and only takes `url=`, but `washPay.ts` sent `orderString=<SDK orderStr>`, so Alipay opened an empty WebView with no URL. Fixed by hosting `alipay-cashier.html` + external `alipay-cashier.js` on the PWA origin and deep-linking `appId=20000067&startMultApp=YES&url=<encoded bridge URL>#orderStr=...&amount=...`. Bridge calls official `AlipayJSBridge.call('tradePay', { orderStr })` with the untouched `orderStr` passed in `#` hash, closes via `popWindow` on `9000`, shows retry (user tap only) + close on `6001`/error, and shows a non-white status card / honest fallback message if not inside Alipay (never an infinite white screen). SW navigation handler bypasses `/alipay-cashier.html`.
  - Root cause of missing 选购: `washInspect` never called Android's `/goods/attachList/v3` and rendered `skus` `isAddon` items as non-clickable chips, never adding them to `/trade/create` `items`. Added Android-parity `选配洗涤用品`: official `attachList/v3` groups (name group, `copyCount` from `description` `N份`, sorted variants, `-`/`+` 份数 stepper) and `skus` addon fallback when `attachList` is empty, strictly default-unchecked, only for untimed SKUs passing `supportsWashAddons` (`attach != 0 || (!桶自洁 && !单脱水)`), with live total price and order label. `washOrder` validates requested addon IDs by re-querying upstream `skus` + `attachList` and appends exact Android item shapes (ignores addons on timed / non-supporting SKUs). No location/nearby-store feature added; payment is Alipay-only (`payType: '13'`).
  - Added unpaid-order management for stuck `orderStatus === 0` orders in `历史订单`: `去支付` (`/api/wash/prepay` → `prePay` `againFlag: '1'`, opens pay sheet even when `inspected` is null) and two-tap `取消订单`/`确认取消` (`/api/wash/cancel` → `/order/cancel` `orderId`). `washReq` attaches numeric `code` to errors; `code === 2128` shows a clear prompt to handle the pending order in `历史订单` and switches tab to `orders`. `WashPage` auto-refreshes order status on `visibilitychange` after user returns from Alipay.
- **Verification**:
  - `cd pwa && npx tsc --noEmit` — PASS (0 errors)
  - `cd pwa && npm test` — PASS (**171/171**, 0 failed, 0 skipped; added 5 new tests: bridge URL round-trip byte-for-byte preservation of `orderStr` containing `+` and `%2B`, `alipay-cashier.html` + `.js` execution in JSDOM for `6001`/`9000`/missing-orderStr branches, server-side addon validation + `桶自洁` exclusion + `/api/wash/prepay` + `/api/wash/cancel` payloads, UI addon default-unchecked + stepper price + exact 3-item `items` + `url=` deep link, timed SKU excludes addons, unpaid order re-pay & two-tap cancel without new `/trade/create`). One real UI bug (`BottomSheet open={Boolean(inspected)}` prevented `去支付` sheet from opening from the History tab) was caught by the new test and fixed.
  - `npm run build` — PASS (produces `main-CgcTR_Rn.js`, `main-C-1favVs.css`, copies `alipay-cashier.html` and `alipay-cashier.js` to `dist/`, `sw.js` includes `/alipay-cashier.html` bypass)
  - `npm run build:electricity` — PASS (`deploy/out/nishi-electricity.zip` built and ignored by git; SCF not re-uploaded because electricity code unchanged)
  - Real Edge Chromium CDP E2E (`node .oil-ui/wash-qa/e2e-wash.mjs`, local server serving `dist/`, all `userapi.qiekj.com` requests intercepted via CDP Fetch — zero external upstream requests) — PASS, screenshots inspected (`wash-03-addons-selected.png`, `wash-04-new-order-pay.png`, `wash-05-bridge-page-no-jsbridge.png`). One bridge-page bug (`未检测到支付宝环境` fallback never fired because the polling helper returned early before starting its timeout loop) and a CSS selector mismatch on the back link (`a.back` vs `class="soft"`) were caught visually/in E2E and fixed.
  - Live Azure HTTPS checks after deployment: `/alipay-cashier.html`, `/alipay-cashier.js`, `/`, `/sw.js`, new `main-CgcTR_Rn.js` / `main-C-1favVs.css` and old `main-DbrxdVHD.js` all HTTP 200; live SHA-256 of `index.html`, `alipay-cashier.html`, `alipay-cashier.js` match local build byte-for-byte; `POST /api/electricity/zones` (`{}`) returns HTTP 200 with 3 campuses; `systemctl is-active nishi-pwa` = `active`, `MainPID` unchanged (23555).
  - Not run: Android/iOS/Harmony/NishiLang test suites (no files in those subsystems touched); real SMS login, real `/trade/create` order placement, real Alipay payment (`tradePay` inside the physical Alipay App WebView) or real `/order/cancel` against production accounts (strictly prohibited in automated verification). Real-device Alipay cashier popup and upstream live `attachList/v3` response on the user's account still need the user's on-device confirmation.
- **Deployment Status**: `Committed (local on chore/per-workspace-env)` + `Deployed to Azure /opt/nishi/pwa/dist (2026-12-29 14:22 UTC swap, backup /opt/nishi/pwa-backups/pre-wash-fix-20261229-142201, nishi-pwa NOT restarted)`. Not pushed to GitHub in this turn.
- **Remaining Issues / Next Steps**:
  - User should on a phone browser open `https://app.nishiapp.app` (refresh once so new `sw.js` takes over) → 校园洗衣 → choose a normal wash mode → tick 消毒液/洗衣液 and set 份数 → `确认下单` → `打开支付宝付款`, confirm the real Alipay cashier pops up (instead of the white page), then pay or cancel and return to confirm order status refreshes; check `历史订单` to clear any previously stuck `待支付` orders via `去支付` or `取消订单`.
  - Push `chore/per-workspace-env` / merge to `main` only if the user asks.

### 2026-12-27 21:21 (UTC+8) — Claude Code (Git push + GitHub-hosted CI verification)
- **Branch / Base Commit**: `chore/per-workspace-env` @ `46843be` (clean for tracked files before this doc-only commit; `origin/chore/per-workspace-env` updated to `46843be` and then to this doc commit so remote CI matches the branch tip)
- **Scope**: Push `chore/per-workspace-env` to GitHub per user request (`push 到 GitHub 吧`) and verify the resulting GitHub-hosted workflows. Documentation-only edit to `README.en.md`; no application code changed.
- **Changes**:
  - Pushed fast-forward `788d5da..46843be` on `chore/per-workspace-env` (10 commits: `d9c00a8`..`46843be`, including local commits `400a905`, `3fa4c5f`, `9463b77`, `63d5455`, `46843be`). No force-push.
  - Did **not** push or merge local `main` (`c0618ab`, ahead 11 / behind 16 vs `origin/main`) — left untouched to avoid unintended merge/conflict actions.
- **Verification**:
  - `git push origin chore/per-workspace-env` — PASS (`788d5da..46843be`), remote ref verified at `46843be5871d7fff08dde991b27c34936c92b94a` via `git ls-remote` and GitHub API.
  - GitHub-hosted **PWA checks** run [`52114358168`](https://github.com/gulijushi-svg/nishi/actions/runs/52114358168) (`headSha` `46843be`, `ubuntu-latest`, Node 24): **completed / success** — `npm ci`, `npx tsc --noEmit`, `npm test`, `npm run build`, `npm run build:electricity` all succeeded (verified via `gh run view --json ...`).
  - **Mirror to Gitee** run [`52114358085`](https://github.com/gulijushi-svg/nishi/actions/runs/52114358085) (triggered automatically on push of any branch): **completed / success** — Gitee mirror updated to include the pushed commits.
  - **Not run**: native Android/iOS/HarmonyOS suites (workflows did not trigger for PWA-only paths; not re-run locally); live campus account operations; new Azure deployment (none needed — production already runs the exact `dist/`, `server/`, `pickup.js`, `data.js` of `63d5455`, and `46843be` changed only `README.en.md`).
- **Deployment Status**: `Committed and pushed to origin/chore/per-workspace-env` (`46843be` plus this doc-only README commit). Azure production remains at `63d5455` runtime state (unaffected by README commits); Tencent SCF untouched.
- **Remaining Issues / Next Steps**:
  - Optional: open a PR or merge `chore/per-workspace-env` into `main` when desired (local `main` diverged from `origin/main`; reconcile intentionally rather than force-pushing).
  - Verify real-account SF/PDD flows and physical water machine behavior (see previous entry).

### 2026-12-27 21:20 (UTC+8) — Claude Code (Orca session handoff, 11-agent workflow swarm + Lead integration)
- **Branch / Base Commit**: `chore/per-workspace-env` @ `63d5455` (clean for tracked files after this README commit; 3 pre-existing untracked files under `tools/` untouched)
- **Scope**: Water safe-start UX & server semantics; Android pickup parity for SF Express and PDD (多多驿站) plus cross-platform parcel management; craft/detail elevation ("冲 10 分") across Wash, Grades, Exams, Notices, Classroom, Electricity, Pocket, CourseSheets and Profile subpages. Orchestrated via an 11-agent `Workflow` swarm (parallel implementation across disjoint modules) followed by Lead integration, bug fixes, tests, real-browser E2E/QA, local commits and Azure deployment per explicit user authorization (`审计完直接并行改，做完测试后上线`).
- **Changes** (grouped by subsystem; full path list in local commit `63d5455`, 70 files):
  - **Water (`pwa/server/services.mjs` Water section, `pwa/src/views/WaterPage.tsx`, `pwa/src/views/HomeView.tsx`, `pwa/src/api.ts`, `pwa/src/styles/water.css`, `tests/pwa/water.test.mjs`, `tests/pwa/water-ui.test.mjs`)**: Removed the endless `当前接水已持续 mm:ss` timer, `结束计时` button and home-tile running timer (upstream status API cannot detect machine checkout/payment). Replaced with 2.5s `已启动` feedback, a 10s anti-repeat cooldown, and a silent `/api/water/status` refresh at 2.5s whose failure never surfaces as `启动失败`. Server `startDeviceSafe` mirrors Android `startFromWidget`: status precheck (offline/disabled blocks before `/dev/start`), records `lastControlAttempt` on `session.water` and persists it before sending, `ptype=91 → ptype=21` fallback ONLY on codes `{-82, -88, -20}` (network/timeout returns 502 `启动结果未确认，请先查看设备状态，避免重复启动`, never auto-retried), 429 cooldown with `retryAfterSec`, and `-87` mapped to HTTP 400 (`WaterSessionExpired` stays 401). Status route no longer wipes session on non-auth errors.
  - **SF Express parity (`pwa/server/sf.mjs` new, `pwa/pickup.js`, `pwa/data.js`, `pwa/server/index.mjs`, `pwa/server/sessions.mjs`, `pwa/server/store.mjs`, `pwa/src/views/pickup/SfHub.tsx` new, `pwa/src/components/GeetestCaptcha.tsx` new, `pwa/src/views/PickupPage.tsx`, `pwa/src/api.ts`, `pwa/index.html` CSP, `pwa/src/styles/sf-hub.css`, `tests/pwa/sf-server.test.mjs`, `tests/pwa/sf-ui.test.mjs`)**: Server-direct MIMP SMS (`sendValidCode` / `loginByMobile` requiring session cookies `sessionId`/`JSESSIONID`/`_login_user_id_`/`_login_mobile_`) → `staticSeg` extraction → offline per-second rotating ACS barcode + `queryStudentWaittingWaybill` station parcels; optional YJY token import (`ant.yshoufa.com`) for waybill tracking (`/api/pickup/sf/{sms,login,identity,yjy,logout,packages,search,detail}`). Geetest v4 renders inline in the main document (not an iframe, so the Service Worker never intercepts it) and calls `getValidate()` inside `onSuccess`. CSP updated for `*.geetest.com` (`script-src`, `connect-src`, `img-src`, `style-src`, `frame-src`).
  - **PDD parity (`pwa/server/pdd.mjs` new, `pwa/server/pddAnti.mjs` new, `pwa/server/vendor/pdd/module_{8oxB,fbeZ}.js` new, `pwa/src/views/pickup/PddPanel.tsx` new, `pwa/src/styles/pdd-panel.css` new, `tests/pwa/pickup-pdd.test.mjs`, `tests/pwa/pdd-ui.test.mjs`)**: QR-code login only (`/api/cupid/query_qr_code`, `uqr` SVG rendering, 3s poll via server-held `pendingQr` with `secretKey`/`ticket` never sent to client), `54002` secondary verification (`/api/pickup/pdd/verify/sms` + `/verify/finish`) or official URL fallback. SMS login intentionally omitted because it forces the PDD mobile App offline. `anti-content` computed with `node:vm` over vendored PDD webpack modules. Dual-source parcel pull (`express_trackbox/list` + `station/package`) on a serialized rate-limited queue (`minGapMs: 600`, `pageDelayMs: 2200`, `sourceDelayMs: 1500`), PDD Code128 pickup identity (`/api/pickup/pdd/identity`), official App/H5 deep links, and tracking detail search. PDD cookies (`cred.cookies`) persist encrypted in `.data/` across restarts (`persistCookieMapForState`).
  - **Cross-platform parcel state, overrides & UI (`pwa/src/usePickupParcels.ts`, `pwa/src/pickupOverrides.ts` new, `pwa/src/pickupGroups.ts` new, `pwa/src/views/PickupPage.tsx`, `pwa/src/styles/pickup.css`, `tests/pwa/pickup-overrides.test.mjs`, `tests/pwa/pickup-routes.test.mjs`, `tests/pwa/pickup-secondary-only.test.mjs` new)**: Lead fixes after swarm review — (a) `sync()` no longer clears `extras` when Taobao is unlinked (SF/PDD-only accounts work), with regression test `pickup-secondary-only.test.mjs`; (b) coalesced `syncExtras` with live `flagsRef` flags prevents duplicate pulls and stale-closure races; (c) overrides (`picked`/`deleted` timestamps keyed by uppercase tracking number or `CODE:<code>`) are stored per-platform in FNV-1a-hashed localStorage buckets under `nishi.pwa.pickup.overrides.v1` and merged by max timestamp across all connected platforms so linking Taobao after PDD never hides prior marks; (d) remote SF/PDD/Taobao parcels never enter `AppState.parcels`, `localStorage` or JSON backups. Added cross-platform search, code backfill, batch SMS paste parsing, Taobao account switching, pure-white (`rgb(255,255,255)`) bright-pass overlay with Wake Lock, Esc close and live refresh.
  - **Wash & campus craft polish**: `pwa/src/directClients.ts` (`isWashDeviceFree` treats `workStatus` 10 and 1 as free; timed category codes `02`/`03` SKU tiers from `extAttr.perPrice`; `/trade/create` reads `orderId || tradeNo`; prePay `payType: '13'` Alipay), `pwa/src/views/WashPage.tsx` (two-step `确认下单` before `/trade/create` — SKU tap never places an order directly; Alipay-first payment sheet; session-expiry local reset), `pwa/src/styles/wash.css`, `tests/pwa/wash-craft.test.mjs`. Grades GPA hero + band filters, Exams countdown hero + ticket cards (removed redundant bottom empty-state note), Notices unauth card + deadline parsing, Classroom debounced auto-query (`pwa/src/views/academic/{GradesPage,ExamsPage,NoticesPage,ClassroomPage,StudyTabView}.tsx`, `AcademicViews.tsx`, `grades-exams.css`, `notices-classroom.css` + tests `grades-exams-ui`, `notices-classroom-ui`), `ElectricityPage.tsx`, `PocketPage.tsx`, `CourseSheets.tsx`, `ProfileViews.tsx`, `ProfileTabView.tsx` (connected count includes SF/PDD-only accounts; `profile-study.css` `.profile-id-card` forced `flex-direction: column` to fix severe side-by-side text squish from `app.css`), `AccountsPage.tsx`, `AppearancePage.tsx`, `FeedbackPage.tsx` and stylesheets (`app.css` dark `.mode-pills button.on` contrast fix, `theme.ts`, `types.ts`, `ProfileTabView` icon-circle lint fix, hairline `.pickup-summary-bar` instead of filled card wall, `.ticket-act` press feedback with reduced-motion override). Also `pwa/server/index.mjs` startup log no longer prints `adminToken` plaintext.
- **Verification**:
  - Local dev (`pwa/`, Windows Node `v24.22.0`): `npx tsc --noEmit` 0 errors; `npm test` **166/166 pass (0 fail, 0 skipped)**; `npm run build` and `npm run build:electricity` PASS (SCF zip checked free of `ilife798.com`); `npm audit` reported **0 vulnerabilities**.
  - Clean `git archive` CI (`/tmp/nishi-ci-archive-pCjtvD`, `TZ=UTC`, Node `v24.22.0`) of pre-amend commit `bfafdbc`: `npm ci`, `npx tsc --noEmit`, `npm test` (**166/166 pass**), `npm run build`, `npm run build:electricity`, `npm audit` (0 vulnerabilities) all PASS. Sole post-archive change: amending into `63d5455` to redact the `adminToken` startup log line in `pwa/server/index.mjs` — re-ran `node --test ../tests/pwa/server.test.mjs` (**5/5 pass**), `node --check` PASS, and deployed this exact `index.mjs` to Azure.
  - Real Chromium CDP E2E (`.oil-ui/parity-qa/e2e-parity.mjs`, in-memory upstream mock server + CDP `Fetch` interception with CORS preflight handling + `window.initGeetest4` stub; **zero external network requests, zero real SMS, zero real machine starts/orders**): 7/7 groups PASS — water 2.5s `● 已启动` / `已发送启动指令` → silent status restore (`statusDelta: 2`) to `● 空闲可用` with `10s` cooldown button and zero `mm:ss`, offline precheck triggers 0 `/dev/start` calls; wash `2 台空闲` (`workStatus` 10 & 1 free of 3), SKU tap leaves `washTradeCount = 0`, `确认下单` makes exactly 1 trade, Alipay button first `.btn.primary` in `.sheet-body`; pickup SF inline Geetest (`captchaId` verified, 0 iframes) → SMS → login (`staticSeg` ACS barcode) → `顺丰已连` pill, PDD QR modal SVG → mock confirm → connected, remote PDD parcel merged without parcel data/codes/stations in `localStorage`, override map stores only tracking key, bright-pass overlay `rgb(255, 255, 255)` with barcode SVG.
  - Visual & motion QA: full-page screenshots reviewed via Read; fixed Profile ID card layout squish (verified `profile-fixed-mobile.png` and on live site) and Exams duplicate empty note (verified `exams-tickets-mobile.png`). `oil-ui/scripts/shoot.mjs` recheck reported `lint: []`, `issues: []`; `oil-motion-effect/scripts/motion_check.mjs` exited 0 with `issues: []` (`✗ = 0`).
  - Live Azure deployment & HTTPS verification: backup created at `/opt/nishi/pwa-backups/pre-parity-20261227-131107-bfafdbc` (`0700`); `dist/`, `server/` (with staging precheck importing `server/index.mjs` after including `import.js`/`calendar.js`/`grades.js`), `pickup.js`, `data.js` copied; `nishi-pwa` restarted (`ActiveEnterTimestamp` `13:11:07 UTC`, then `13:12:14 UTC` after uploading log-redacted `index.mjs`), `is-active` = `active`, `journalctl` clean (no token printed). Sessions `83 → 83` intact. `/api/bootstrap` 200; anonymous `/api/pickup/{taobao,sf,pdd}/packages` and `/api/water/start` all 401; `POST /api/electricity/zones` (`{}`) 200 with 3 campuses (`西校区`, `主分区`, `东校区`). Public `index.html`, `main-DbrxdVHD.js`, `main-CWQca_9F.css` sha256 match the clean-archive build; `theme-*.js`/`theme-*.css` and all 12 `sw.js` precache URLs return 200; previous bundle `main-40kh1Cl3.js` still 200. Live Chromium smoke (`verify-live-parity.mjs`) on `https://app.nishiapp.app` with real Service Worker (including reload through SW) passed: new water card renders, pickup account sheet shows 3 tabs (`淘宝 / 菜鸟`, `顺丰`, `拼多多`), fixed Profile ID card renders properly.
  - **Not run**: GitHub-hosted CI (no push performed); real SMS sending, real Geetest challenge with a human slider, real SF MIMP/YJY login and live SF parcel/track pulls (no real phone account used); real PDD App QR scan confirmation, real `54002` secondary verification and live PDD parcel/order-detail pulls; starting a physical water dispenser or verifying billing cutoff on the machine itself; real laundry order creation and Alipay payment; physical iPhone/Android device haptics/Wake Lock checks; native Android/iOS/HarmonyOS test suites; Tencent SCF redeployment (SCF handler unchanged).
- **Deployment Status**: `Deployed to https://app.nishiapp.app (Azure dist/, server/, pickup.js, data.js from commit 63d5455; nishi-pwa restarted, ActiveEnterTimestamp 2026-12-27 13:12:14 UTC; 83 sessions preserved; SCF unchanged)` and committed locally on `chore/per-workspace-env` (`63d5455` code commit, plus this README commit). No Git push, no GitHub CI run.
- **Remaining Issues / Next Steps**:
  - With the user's own accounts (never in automated tests or logs), verify live SF Geetest+SMS login and PDD App QR scan (+ possible `54002` verification) and confirm parcels/tracking/identity codes render correctly.
  - At a real water dispenser, verify that a 2.5s `已启动` + 10s cooldown + status precheck flow matches physical machine behavior and prevents accidental duplicate starts.
  - PDD dual-source full pull intentionally paces upstream calls (~8–15s on full sync) to avoid risk control; UI shows sync progress.
  - Push to GitHub only when authorized and confirm the hosted Ubuntu PWA workflow run.

### 2026-12-27 19:28 (UTC+8) — Claude Code (Orca session handoff)
- **Branch / Base Commit**: `chore/per-workspace-env` @ `400a905` (clean for tracked files; 3 pre-existing untracked files under `tools/` untouched)
- **Scope**: Home expandable service drag-to-reorder (`pwa/src/homeServices.ts`, `pwa/src/useServiceReorder.ts`, `pwa/src/views/HomeView.tsx`, `pwa/src/styles/home.css`, `pwa/src/styles/app.css`, `tests/pwa/home-services.test.mjs`, `README.en.md`).
- **Changes**:
  - **Unified order model & persistence**: All 10 home services (added `accounts` alongside the existing 9) are defined in `homeServices.ts` with `DEFAULT_HOME_SERVICE_ORDER` matching the previous live default (mobile top 4 = 宿舍电费/快递取件/校园喝水/自助洗衣). `normalizeServiceOrder` drops unknown/duplicate entries and appends missing defaults; custom order persists under `localStorage` key `nishi.pwa.homeServiceOrder` (default removes the key; cross-tab `storage` sync). Works under `prefers-reduced-motion` and storage quota failures.
  - **Single flat sortable grid**: Replaced the split `.util-primary-row` + `.fold-wrap` DOM structure with one `.util-board` grid so dragged DOM nodes and FLIP references never unmount across row boundaries. Collapsed mobile shows children 1–4 (children 5–10 `display: none`); expanded mobile shows all 10 in a uniform 4-column grid with `长按拖动排序` hint and a `恢复默认` button (shown only when order differs from default). Desktop 3×3 panel renders the first 9 ordered items via `:nth-child(n+10)` and inherits the same custom order; desktop `.util-drag-ghost` matches the horizontal list anatomy.
  - **Pointer / touch / keyboard interaction (`useServiceReorder.ts`)**: Mouse drag starts after 8px movement; touch requires a 280ms long press (moving >8px before 280ms cancels cleanly so vertical page scrolling is never hijacked; active touch drag blocks touchmove via non-passive listener). A fixed-position `.util-drag-ghost` follows the pointer at `scale(1.06)` (`cubic-bezier(0.22,1,0.36,1)`), source slot stays in grid with `opacity: 0.32`, and siblings FLIP-animate via WAAPI (`offsetLeft`/`offsetTop` layout slots immune to transform drift, 12% slot hysteresis). Hit testing reads the latest `orderRef.current` each move so diagonal multi-row drags stay consistent. Drop animates ghost to landing rect (180ms) and suppresses the trailing synthetic click (260ms) only when pointer moved or order changed — stationary long-press release still opens the service normally. Keyboard: `Space` grab (`aria-pressed`), Arrow keys move by column count, `Enter`/`Space` drop, `Escape` restores snapshot; focus is restored to the grabbed tile after reorder and read via `aria-live` polite status.
- **Verification**:
  - Clean `git archive` of `400a905` on Windows Node `v24.22.0` with `TZ=UTC`: `npm ci`, `npx tsc --noEmit`, `npm test` (**70/70** pass, 0 skipped; 8 new tests in `tests/pwa/home-services.test.mjs`: 4 pure-function + 4 jsdom UI tests), `npm run build`, `npm run build:electricity`, `npm audit` (**0 vulnerabilities**) — all PASS.
  - Local real Chromium E2E (`.oil-ui/service-reorder/e2e.mjs`, `Input.dispatchMouseEvent` & `Input.dispatchTouchEvent` over CDP with `Network.setBypassServiceWorker` so the PWA SW does not intercept test seed routes): 9/9 scenarios PASS — initial 4-tile row, mouse drag to top with mid-flight ghost & localStorage persistence & no accidental route, normal click opens service, reset restores default & clears key, touch swipe cancels long-press, touch 280ms long-press drag reorders and drops without opening, stationary long-press release opens via browser click, keyboard Space+2×ArrowUp+Space, reduced-motion drag, desktop 1440×900 3×3 drag. `oil-ui/scripts/shoot.mjs` on local default / expanded / expanded-dark / desktop-dark reported `lint=[]` and `issues=[]` (fixed a 3.71:1 low-contrast sort hint and keyboard outline clipping `z-index` found during screenshot review). `oil-motion-effect/scripts/motion_check.mjs` mobile (`390×844`) and desktop (`1440×900`) reported `issues: []`.
  - Live Azure deployment & HTTPS verification: public 15/15 files match clean-archive `dist/` SHA-256 byte-for-byte; `/sw.js` version `v5-my5rg0gc` with all 12 precache URLs HTTP 200; previous `main-CE4PvINH.js` HTTP 200; `POST /api/electricity/zones` HTTP 200 with 3 campuses; anonymous `GET /api/pickup/taobao/packages` returns 401. Headless Chromium against live `https://app.nishiapp.app` (with SW active) passed real mouse drag (`空教室` → slot 0) → collapse (top-4 = `空教室/宿舍电费/快递取件/校园喝水`) → `Page.reload` persistence. Live `shoot.mjs` on demo home (`page-demo.png` & `page-expanded.png`) and desktop reported `lint=[]` and `issues=[]`. `nishi-pwa` `ActiveEnterTimestamp` stayed `Sun 2026-12-27 08:47:44 UTC` (backend never restarted, `.data/` sessions and electricity env untouched).
  - **Not run**: GitHub-hosted CI (no push performed), physical iPhone/iPad touch long-press and haptics test (vibration call guarded with try/catch), real campus account actions (only read-only public APIs and demo state touched), native Android/iOS/HarmonyOS suites, SCF re-upload (SCF code unchanged; electricity ZIP built only as CI check).
- **Deployment Status**: `Deployed to https://app.nishiapp.app (Azure static dist atomic swap from clean archive of 400a905)` and committed locally (`400a905`, plus this README commit). Backend and Tencent SCF untouched; service not restarted; no Git push.
- **Remaining Issues / Next Steps**:
  - Verify on physical iPhone Safari/PWA that 280ms long press and context-menu suppression feel natural on the user's own device.
  - Push to GitHub only when authorized and confirm the hosted Ubuntu PWA workflow run.

### 2026-12-27 18:55 (UTC+8) — Kimi (Orca / DSH)
- **Branch / Base Commit**: `chore/per-workspace-env` @ `9463b77` (clean for tracked files; 3 pre-existing untracked files under `tools/` untouched)
- **Scope**: PWA v7「编辑式湖畔天光」visual & motion elevation (`pwa/src/` views, components, stylesheets and `theme.ts`; new `tests/pwa/bottom-sheet.test.mjs`, updated `tests/pwa/pickup-ui.test.mjs`, `README.en.md`).
- **Changes**:
  - **Home hierarchy & services**: Mobile leads with next-class telemetry on the lake canvas, a fixed 4-item high-frequency service row (电费/快递/喝水/洗衣) and one-click `全部服务` expansion revealing 6 more services in an identical-anatomy 3×2 grid. Urgent todos sit above schedule. Today's ended classes fold into a single continuous ledger card with a `明日预告` section inside the same card (no double-card nesting). On desktop (`>=960px`), the right workspace now leads with schedule/tomorrow + todos above a single integrated 3×3 service matrix panel (9 floating Bento cards removed), with non-duplicated greeting bar and hairline-free rail navigation.
  - **Schedule readability & 5/7 control**: Replaced the ambiguous single `7 天` button with an explicit `5 天 / 7 天` segmented control. 7-day overview chunks course names by `Intl.Segmenter` words split into 2–3 character tokens with `<wbr/>` and `word-break: keep-all` (`overflow-wrap: normal`) to eliminate single-character orphan lines and mid-word breaks. In 7-day mode rooms use compact single-line numbers/venue tags (`报告厅`, `田径场`); in 5-day mode building and room wrap at explicit spaces with non-breaking hyphens (`明理楼 / A‑201`, `图书馆 / 报告厅`). Grid frame now sits inside symmetric 16px page margins with complete rounded border (no right-edge bleed to x=390); period gutter spacing widened to 6px. Desktop root tabs including Profile now share the same full right-edge anchor (removed 820px cap on Profile).
  - **Electricity instrument**: Rebuilt 20-segment gauge with visible unlit tracks (`color-mix` ink), outer amber outline notch and an inline amber `提醒 N 度` label with tick placed directly under the threshold segment (no checkbox-like icon). Desktop `.sub-pad` centers on the stage axis to align card center with the centered sub-header title. Idle `--.--` uses monospace numerals. Dark cards separate purely by tonal `--card-elev: #162135` elevation (zero inset border shadows, keeping `boxedGroups` lint at 0).
  - **Pickup actions & icons**: Fixed inverted action hierarchy — blue primary button on pending tickets is now `亮码取件` (one tap opens fullscreen bright pass), `标记已取` is a secondary soft action, and `已取出` only appears as a status label on completed items. Inline code-side toggle renamed `条码预览` so it never duplicates `亮码`. Official shortcut links use monochrome Lucide icons instead of four colored dots.
  - **BottomSheet paired transitions & origin**: Replaced one-way CSS keyframes with `@starting-style` enter transitions and `.is-closing` exit transitions (`transform` + backdrop `background-color`, never parent `opacity`, eliminating cross-fade text ghosting). Exit completion is driven by `sheet-panel` `transitionend` with a 4s safety net (correct under slowed playback). Escape, close button, backdrop tap and swipe-down all animate out; programmatic `open=false` (e.g. logout, cross-tab clear) still unmounts immediately. Reduced-motion closes immediately with zero transitions. Added origin-offset variables from the trigger card rect for desktop open direction.
  - **Page & first-entry motion**: Replaced full-screen opacity-fade keyframes (`linear` in CDP source) with transform-only `@starting-style` transitions (`translateX`/`translateY` with `cubic-bezier`). Welcome first entry runs a 420ms non-linear staggered entrance (brand, fields, CTA, alternatives, footer with 20–80ms delays so no empty-panel frames appear). Verified `prefers-reduced-motion` moving items = 0.
  - **Other refinements**: Reactive dark-mode icon state via `resolvedDark` in `App.tsx`/`HorizonRail.tsx`; `Segmented` shows `0` counts; note deletion moved inside edit sheet (`CourseSheets.tsx`); full palette names (`经典深蓝` etc.) match header subtitle and removed double focus rings; Profile dark list groups have no extra outer ring; focus-visible ring on `.sky-telemetry` uses matching rounded halo.
  - **Tests**: Added 3 `BottomSheet` unit tests (Escape exit transition + `transitionend` unmount, programmatic `open=false` immediate unmount, reduced-motion instant close) and 1 pickup ticket hierarchy test (`亮码取件` primary opens fullscreen pass, `标记已取` secondary moves item to `已签收` tab with `已取出` label). Updated the pickup primary-action selector test to `.ticket-mark` and inline preview selector to `条码预览`.
- **Verification**:
  - Clean `git archive` of `9463b77` on Windows Node `v24.22.0` with `TZ=UTC` ran exact PWA CI steps: `npm ci` PASS (129 packages), `npx tsc --noEmit` PASS, `npm test` PASS (**62/62**, 0 skipped), `npm run build` PASS, `npm run build:electricity` PASS, `npm audit` PASS (0 vulnerabilities incl. production-only).
  - `oil-ui/scripts/shoot.mjs` on `shots8` (32+ mobile/desktop screenshots across light/dark, idle/live electricity, expanded services, 5/7-day timetable, demo tickets): lint **0**, issues **0**, horizontal overflow **0**, audit CLS **0.0000**, Tab focus issues **0**. Final 5-day wrap and last two polish items re-verified by browser screenshot (`finalchk`, `darklint2` lint `[]`).
  - `oil-motion-effect/scripts/motion_check.mjs` mobile (`390×844`) and desktop (`1440×900`): issues **0**, first-entry `load.count = 11` (~420ms), sheet open and Escape close both non-linear `CSSTransition` pairs with non-zero exit animations, reduced-motion `moving = []`.
  - `ego-browser` normal-speed real click checks on local production build: mobile 390×844 and desktop 1440×900 demo entry, service expansion, course detail open (panel `transform` identity, opaque `rgb(15,22,36)` background), Escape `is-closing` observed and clean removal, todo check persistence across reload, 5/7 segment switching, desktop rail card click, zero horizontal overflow. Frame-by-frame `requestAnimationFrame` trace confirmed continuous monotonic displacement from frame 1 (mobile settle ~270ms, close ~202ms).
  - Live Azure deployment & HTTPS verification: 15/15 public files match clean-archive `dist/` SHA-256 byte-for-byte; `/sw.js` HTTP 200 `Cache-Control: no-cache`, version `v5-my5qdy1g`, precached assets/icons/manifest all HTTP 200; old `main-D4EjlB9l.js` HTTP 200; `GET /` and `/admin` 200; `/api/bootstrap` 200; anonymous `/api/pickup/taobao/packages` 401; `POST /api/electricity/zones` HTTP 200 `ok:true` with 3 items (`西校区`, `主分区`, `东校区`). Live `shoot.mjs` on `https://app.nishiapp.app` (mobile & desktop demo home) reported 0 lint and 0 issues; live `--audit` reported CLS 0.0000, Tab 30 steps, 0 focus issues. `nishi-pwa` `ActiveEnterTimestamp` unchanged (`Sun 2026-12-27 08:47:44 UTC`).
  - Independent visual QA (fresh subagent per `oil-ui` reviewer manual): initial review **7/10** → after fixing hierarchy/gauge/word-wrap/motion pairing **8/10** → after fixing right-edge bleed, electricity alignment/notch label, matrix dividers, pickup button semantics **9/10**; final 2 minor items (duplicate inline `亮码` label and period gutter spacing) subsequently fixed and screenshot-verified by lead (not re-scored by reviewer). Normal-speed hand-feel was measured via ego-browser rAF trace, not reviewer video playback.
  - **Not run**: GitHub-hosted CI (no push performed), real Taobao SMS login or real campus write operations, physical iPhone/Safari standalone PWA or camera scanner test, Android/iOS/HarmonyOS native suites, SCF re-upload (SCF/backend logic unchanged).
- **Deployment Status**: `Deployed to https://app.nishiapp.app (Azure static dist atomic swap from clean archive of 9463b77)` and committed locally (`3fa4c5f`, `9463b77`, plus this README commit). Backend and Tencent SCF untouched; service not restarted; no Git push.
- **Remaining Issues / Next Steps**:
  - Push to GitHub only when authorized and confirm the hosted Ubuntu PWA workflow run.
  - Existing Tencent SCF default Function URL SLA caveat remains unchanged (Section 8).

### 2026-12-27 17:23 (UTC+8) — OpenAI Codex
- **Branch / Base Commit** `chore/per-workspace-env` @ `788d5da` (dirty)
- **Scope** `pwa/`, `tests/pwa/`, `.github/workflows/pwa-check.yml`, ignore files, `README.md`, `README.en.md` and `AGENTS.md`.
- **Changes**
  - Captured the existing PWA, deployment source and tests in `d9c00a8`. Added CI, a date-stable semester fixture and 12 browser UI regression cases in `de2ef71`. CI has read-only repository permissions and no deployment steps.
  - Fixed the account-list handling in `src/api.ts` and `src/views/PickupPage.tsx`. A chosen or restored login now starts a single sync. Failed syncs offer a retry. Fullscreen SF barcodes read the live value and refresh when the page resumes.
  - Separated synced parcels from manual records in `src/usePickupParcels.ts`, `src/App.tsx` and `data.js`. Single waybill lookups update one entry. Both logout paths clear the active list and close sensitive overlays. Old storage and backups no longer restore synced records.
  - Linked the English handoff from the Chinese README and added the mandatory update rule to the root agent instructions.
- **Verification**
  - `node --test --test-reporter=spec tests/pwa/pickup-ui.test.mjs` reproduced four failures against the original UI. The expanded suite passed **12/12** after the fixes.
  - `cd pwa && npm ci && npx tsc --noEmit && npm test && npm run build && npm run build:electricity` passed against an export of the Git tree on Windows with Node 24.22.0 and UTC. **58/58** tests passed with no skips. `npm audit` reported zero vulnerabilities after the development dependency update. Vite dev transforms and prebundling passed.
  - Chromium at 390×844 with local fixtures confirmed that selecting an account triggered exactly one sync, logging out in a second tab dismissed the fullscreen code, and the fullscreen SF bars and digits updated together. No horizontal overflow.
  - Public HTTPS checks matched all 15 static SHA-256 digests, all 12 precache URLs, `/`, `/admin` and the previous main bundle. Fresh bootstrap returned 200, anonymous package access returned 401 and the electricity zones endpoint returned 200 with three campuses.
  - **Not run** GitHub-hosted CI, live Taobao SMS or personal account operations, physical iPhone or scanner checks, or native platform suites.
- **Deployment Status** Committed locally and deployed the frontend to [app.nishiapp.app](https://app.nishiapp.app/). No Git push, backend restart, SCF deployment or cloud configuration changes.
- **Remaining Issues / Next Steps**
  - Confirm hosted CI after the next authorized push. The existing SCF default URL remains in use.

### 2026-12-27 16:48 (UTC+8) — Antigravity (Gemini)
- **Branch / Base Commit**: `chore/per-workspace-env` @ `788d5da` (`dirty`)
- **Scope**: PWA v6.3 functional parity & real-device iOS polish (`pwa/server/pickup.mjs`, `pwa/server/index.mjs`, `pwa/server/sessions.mjs`, `pwa/server/store.mjs`, `pwa/pickup.js`, `pwa/src/directClients.ts`, `pwa/src/views/PickupPage.tsx`, `pwa/src/styles/pickup.css`, `pwa/src/views/PocketPage.tsx`, `pwa/src/styles/pocket.css`, `pwa/src/views/HomeView.tsx`, `pwa/src/views/AcademicViews.tsx`, `pwa/src/views/ProfileViews.tsx`, `pwa/src/views/ServiceViews.tsx`, `pwa/src/App.tsx`, `pwa/src/types.ts`, `pwa/src/styles/app.css`, `pwa/src/styles/home.css`, `pwa/src/styles/electricity.css`, `pwa/src/styles/welcome.css`, `tests/pwa/pickup.test.mjs`, `tests/pwa/direct-clients.test.mjs`, `README.en.md`).
- **Changes**:
  - **Real iPhone standalone PWA bug fixes & tactile UI upgrade**: Replaced indirect `--sat` CSS var with direct `max(env(safe-area-inset-top, 0px), var(--safe-top-min, 0px))` + iOS standalone fallback (fixes status-bar overlap on iPhone Home); locked `.util-cap` width/overflow and compacted long dorm water-device names (fixes text spilling outside capsule); upgraded flat gray bottom bar & cards into a floating frosted-glass pill dock, soft elevated cards with semantic icon accents, visible disabled button pills, and warm free-day tomorrow-schedule preview + quick-add todo card; fixed `prefers-reduced-motion: reduce` per `oil-motion-effect`.
  - **Xuexitong todo sync & Notices UI fix**: Merged uncompleted Xuexitong tasks (`state.notices.tasks`) into Home「近期待办」and Study KPIs with inline check-off and reminder badges; fixed「标记完成」button wrapping into split characters via global `white-space: nowrap; flex-shrink: 0;` and cleaner card hierarchy; masked phone numbers in Notices status bar.
  - **Full Express Pickup Hub (backend + frontend)**: Added zero-dep `pwa/server/pickup.mjs` porting Taobao/Cainiao H5 4-digit SMS login (with multi-account selection & Cookie import fallback), MTOP MD5 signing + two-step `_m_h5_tk` refresh, multi-station package sync (`XY`/`YZ`/`XN`), waybill search, logistics timeline, Taobao QR identity (`uqr`), Cainiao outbound Code 128 barcode, and SF Express offline dynamic barcode (`{unixSec - 1640010000}ACS{staticSeg}`); rebuilt `PickupPage.tsx` with boarding-pass tickets, omni SMS/waybill/scan/manual entry, and fullscreen bright-pass modal; persisted Taobao sessions in encrypted `sessions.enc` and added to `AccountsPage`.
  - **Full PU Pocket Second-Classroom Hub**: Expanded `directClients.ts` and rebuilt `PocketPage.tsx` with live todo counts (`待签到`/`待签退`/`待评价`), month activity calendar, campus tribes (`二课部落` browse/join/cancel/exit), messages feed + official H5 entries, GPS geolocation fill, 1–5 star activity evaluation, activity sign records & notices, live 15s-refreshing personal PU identity QR (`uqr`), and QR scanning for activity open / staff scan sign-in.
  - Deployed fresh `dist/`, `server/`, and `pickup.js` atomically to Azure (`systemd: nishi-pwa`, backup at `/opt/nishi/pwa-backups/pre-v63-20261227-1645`).
- **Verification**:
  - `cd pwa && npx tsc --noEmit` — **PASS**
  - `cd pwa && npm run build` — **PASS** (`sw.js` `v5-my5ltedr`)
  - `cd pwa && npm test` — **PASS** (`46/46`, including full mocked Taobao/Cainiao pickup E2E + persistence and expanded PU Pocket client tests)
  - `motion_check.mjs --audit` (`390×844`) — **PASS** (`0` engineering errors, `0` warnings)
  - Live `https://app.nishiapp.app` verification — **PASS** (key SHA-256 matched, `sw.js` `v5-my5ltedr` `no-cache`, `12/12` precache assets `HTTP 200`, `/api/bootstrap` pickup schema live, `POST /api/electricity/zones` `HTTP 200` with `3` campuses, live `shoot.mjs` mobile/desktop **0 issues / 0 lint**)
  - Not run: real Taobao SMS login with personal phone number, real PU Pocket account write operations, Android/iOS/HarmonyOS native suites.
- **Deployment Status**: `Deployed to https://app.nishiapp.app (Azure systemd: nishi-pwa)` (rollback backup at `/opt/nishi/pwa-backups/pre-v63-20261227-1645`).
- **Remaining Issues / Next Steps**:
  - Commit untracked `pwa/` and `tests/pwa/` cleanly and wire CI.
  - Optionally migrate SCF electricity invocation from default Function URL to Tencent Cloud SCF Invoke API (`tc3-hmac-sha256`).

### 2026-12-27 16:12 (UTC+8) — Antigravity (Gemini)
- **Branch / Base Commit**: `chore/per-workspace-env` @ `788d5da` (`dirty`)
- **Scope**: Production Azure deployment of PWA v6「湖畔天光 · 空间叠层」+ authentic ZZNU Library × Swan Lake campus artwork (`pwa/dist/` -> Azure `/opt/nishi/pwa/dist/`) + `README.en.md` status update.
- **Changes**:
  - Verified all 6 backend modules in `/opt/nishi/pwa/server/*.mjs` were already byte-for-byte identical to local `pwa/server/*.mjs`; left `.data/`, `server/`, `deploy/`, root runtime `.js` files, `package.json`, and `/etc/nishi-pwa-electricity.env` untouched.
  - Backed up previous production `/opt/nishi/pwa/dist` to `/opt/nishi/pwa-backups/dist-pre-v6-20261227-1608`, atomically deployed fresh `pwa/dist/` (`15` files, `sw.js` `v5-my5kaq5b`, `assets/campus-TJLJucpe.webp`), and restarted `systemd: nishi-pwa` (`active`).
  - Updated `README.en.md` Section 1 and Section 9 to reflect live production deployment.
- **Verification**:
  - Remote vs. local `dist/` SHA-256 verification — **PASS** (`15/15` files byte-identical)
  - `GET https://app.nishiapp.app/sw.js` — **PASS** (`HTTP 200`, `Cache-Control: no-cache`, version `v5-my5kaq5b`, `12/12` precached assets `HTTP 200`)
  - `GET https://app.nishiapp.app/admin` — **PASS** (`HTTP 200`)
  - `POST https://app.nishiapp.app/api/electricity/zones` (`{}`) — **PASS** (`HTTP 200`, `ok: true`, `3` campuses: 西校区 / 主分区 / 东校区)
  - Live `shoot.mjs` against `https://app.nishiapp.app/` (mobile `390×844` Welcome + Home, desktop `1440×900` Home) + visual inspection of live Home screenshot — **PASS** (`0` console errors, `0` failed requests, `0` horizontal overflow, `0` lint warnings)
  - Not run: real student account login / room binding write operations (read-only verification only).
- **Deployment Status**: `Deployed to https://app.nishiapp.app (Azure systemd: nishi-pwa)` (rollback snapshot kept at `/opt/nishi/pwa-backups/dist-pre-v6-20261227-1608`).
- **Remaining Issues / Next Steps**:
  - Commit untracked `pwa/` and `tests/pwa/` cleanly and wire CI.
  - Optionally migrate SCF electricity invocation from default Function URL to Tencent Cloud SCF Invoke API (`tc3-hmac-sha256`) before wide campus rollout.

### 2026-12-27 16:05 (UTC+8) — Antigravity (Gemini)
- **Branch / Base Commit**: `chore/per-workspace-env` @ `788d5da` (`dirty`)
- **Scope**: Authentic ZZNU campus artwork replacement & framing alignment (`pwa/src/campus.webp`, `pwa/src/styles/welcome.css`, `pwa/src/styles/home.css`, `pwa/src/styles/app.css`, `pwa/src/styles/electricity.css`, `pwa/src/views/ProfileViews.tsx`, `pwa/previews/README.md`, `README.en.md`).
- **Changes**:
  - Replaced the earlier generic AI campus illustration (`pwa/src/campus.webp`, `340.5 KB`) with an authentic **Zhengzhou Normal University Library × Swan Lake (郑州师范学院图书馆与天鹅湖)** sunny watercolor-gouache illustration (`1024×1024`, converted via FFmpeg to `258.9 KB` WebP).
  - Sourced real ZZNU reference photos from `zznu.edu.cn` and Wikimedia Commons; faithfully restyled the CC BY-SA 4.0 lakeside photograph (`File:Library_of_Zhengzhou_Normal_University_20181123.jpg`) via `gemini-nano-banana-3` while preserving the real Library's fluted cream-white tower, 3-column dark window bays, terracotta flank & curved circular podium, Swan Lake notched embankments, wooded islet, and white swans, with clean saturated sky in the upper-left for UI telemetry legibility.
  - Tuned `background-position`, `--horizon-pos`, and `--rail-pos` across Welcome, Home, Schedule, Study, Grades, Profile, Appearance, and Electricity (both mobile `390×844` and desktop `1440×900`) so every view frames either the full ZZNU Library crown or serene Swan Lake without roof clipping or mid-tower bisection.
  - Updated `pwa/previews/README.md` with honest CC BY-SA 4.0 reference attribution and stylization notes.
- **Verification**:
  - `cd pwa && npx tsc --noEmit` — **PASS**
  - `cd pwa && npm run build` — **PASS**
  - `cd pwa && npm test` — **PASS** (`44/44`)
  - `shoot.mjs` across 9 mobile (`390×844`) + 6 desktop (`1440×900`) screens + 7 targeted post-crop-tune re-captures — **PASS** (`0` console errors, `0` horizontal overflow, `0` lint warnings)
  - Independent visual QA on all 15 review-pack WebPs + 7 post-tune WebPs — **PASS** (all framing and light/dark text contrast verified)
  - Not run: live Azure production deployment, Android/iOS/HarmonyOS suites (untouched in this turn).
- **Deployment Status**: `Local only` (`pwa/dist/` rebuilt and verified locally; **not yet deployed** to Azure `https://app.nishiapp.app`).
- **Remaining Issues / Next Steps**:
  - Deploy `pwa/dist/` (v6 redesign + authentic ZZNU campus artwork) to Azure `nishi-pwa` once user confirms.
  - Commit untracked `pwa/` and `tests/pwa/` cleanly and wire CI.

### 2026-12-27 15:44 (UTC+8) — Antigravity (Gemini)
- **Branch / Base Commit**: `chore/per-workspace-env` @ `788d5da` (`dirty`)
- **Scope**: Bold architectural PWA UI redesign **v6「湖畔天光 · 空间叠层」** (`pwa/src/components/SunArc.tsx`, `pwa/src/components/HorizonRail.tsx`, `pwa/src/theme.ts`, `pwa/src/styles/app.css`, `pwa/src/styles/home.css`, `pwa/src/styles/welcome.css`, `pwa/src/styles/electricity.css`, `pwa/src/App.tsx`, `pwa/src/views/HomeView.tsx`, `pwa/src/views/ScheduleView.tsx`, `pwa/src/views/AcademicViews.tsx`, `pwa/src/views/ProfileViews.tsx`, `pwa/src/views/ElectricityPage.tsx`) + `README.en.md` status update.
- **Changes**:
  - Ran `oil-ui` independent 3-director concept generation & independent gatekeeper review to break completely away from the old gray-canvas white-card / blue-banner / 3×3 icon-grid template.
  - Built **2-Plane Spatial Horizon + Continuous Rising Architectural Sheet**: full-bleed edge-to-edge `campus.webp` top horizon (mobile) and panoramic sticky left horizon rail (`HorizonRail.tsx`, desktop `>=960px`) paired with a single overlapping continuous tinted paper/obsidian sheet structured strictly by `1px` hairlines and recessed live-telemetry capsules.
  - Added interactive **Lakeside Sun-Arc Scrubber (`SunArc.tsx`)** along the lower horizon (`08:10–21:05`) showing today's scheduled class segments and letting users scrub across the campus day to preview classes/gaps and shift sky brightness.
  - Rebuilt Schedule (mineral course blocks with `3px` left accent spine + live dot indicator), Study (mobile horizon KPIs + desktop 2-column workspace with GPA/credits/pending header), Grades (full-bleed horizon cap + clean bottom hairline score-proportion bars), Electricity (thermal-reactive horizon cap + 20-segment fuel gauge + active-fill threshold slider with scale), Profile (yellow-bicycle horizon + live embedded 5-palette Horizon Atelier), and flush edge-to-edge mobile bottom dock with top accent indicator.
  - Resolved all 5 issues, 3 polish suggestions, and `invisibleFocus` from the independent redesign visual review (`8/10` -> polished) and `--audit` pass.
- **Verification**:
  - `cd pwa && npx tsc --noEmit` — **PASS**
  - `cd pwa && npm run build` — **PASS** (`dist/` + `sw.js` built in `1.29s`)
  - `cd pwa && npm test` — **PASS** (`44/44`)
  - `shoot.mjs` v6 final capture across 14 mobile (`390×844`) + 6 desktop (`1440×900`) screens — **PASS** (`0` console errors, `0` horizontal overflow, `0` lint warnings)
  - `shoot.mjs --audit` — **PASS** (`CLS 0.0000`, `Tab 29 steps`, `0` focus warnings)
  - Independent redesign visual review + post-polish visual verification on review-pack WebPs — **PASS**
  - Not run: normal-speed motion video recording, live Azure production deployment, Android/iOS native suites.
- **Deployment Status**: `Local only` (v6 `pwa/dist/` built and verified locally; **not yet deployed** to Azure `https://app.nishiapp.app`).
- **Remaining Issues / Next Steps**:
  - Deploy updated `pwa/dist/` to Azure `nishi-pwa` once user approves the new v6 visuals (backend & SCF electricity function unchanged).
  - Commit untracked `pwa/` and `tests/pwa/` cleanly and wire CI.

### 2026-12-27 15:17 (UTC+8) — Antigravity (Gemini)
- **Branch / Base Commit**: `chore/per-workspace-env` @ `788d5da` (`dirty`)
- **Scope**: Full PWA UI/UX visual overhaul (`pwa/src/theme.ts`, `pwa/src/styles/app.css`, `pwa/src/styles/home.css`, `pwa/src/styles/welcome.css`, `pwa/src/styles/electricity.css`, `pwa/src/components/Primitives.tsx`, `pwa/src/App.tsx`, `pwa/src/views/HomeView.tsx`, `pwa/src/views/ScheduleView.tsx`, `pwa/src/views/AcademicViews.tsx`, `pwa/src/views/ProfileViews.tsx`, `pwa/src/views/ElectricityPage.tsx`) + `README.en.md` status update.
- **Changes**:
  - Replaced border-heavy boxed cards and 9-color icon-bubble grids across Home, Study, Profile, and Accounts with calm tonal surface layering (`--bg` < `--bg-top` < `--surface-solid` < `--surface-2`) and restrained monochrome icons.
  - Calibrated all 5 native Nishi palettes in dark mode so `IceCard` (Grades, Electricity, Appearance) and Schedule course tiles use high-legibility dark surfaces instead of blinding pale tints or muddy olive/brown; added twilight scrims to Welcome & Home campus photography.
  - Rebalanced mobile `390×844` Home so Hero + Today's Schedule + all 3 rows of Campus Services fit cleanly above the floating dock; widened mobile Schedule edge-to-edge with all typography `>= 11px`, single-row desktop Schedule header, and non-overlapping current-time line.
  - Replaced Study's faux 2×2 KPI tiles with honest compact academic tool rows and a 2-column desktop workspace; flattened Grades hero into bottom-aligned editorial metrics (`400` tabular numerals); removed Electricity's redundant empty banner, aligned form radii (`12px`), and styled custom range slider; constrained desktop Profile width, removed pinned admin link from desktop sidebar, and isolated destructive clear-data action.
  - Fixed all 8 items + 2 copy trims surfaced by independent `oil-ui` visual review (dark `--bg-top` contrast, desktop schedule grid row, `.now-line` z-index, mobile dock clearance, hero chevron backing, grades baseline alignment, seamless gradient theme swatches with Obsidian ice-cyan, and light-mode `--danger` contrast `> 5:1`).
- **Verification**:
  - `cd pwa && npx tsc --noEmit` — **PASS**
  - `cd pwa && npm run build` — **PASS** (`dist/` + `sw.js` rebuilt in `1.29s`)
  - `cd pwa && npm test` — **PASS** (`44/44`)
  - `shoot.mjs` real-browser capture & lint across 14 mobile (`390×844`) + 6 desktop (`1440×900`) screens — **PASS** (`0` console errors, `0` horizontal overflow, `0` lint warnings; `--audit`: CLS `0.0000`, Tab focus `0` issues)
  - Real-browser interactive check — **PASS** (edited existing demo note, verified toast above dock and persistence after reload)
  - Independent isolated visual review + final 9/9 visual verification pass on review-pack WebPs — **PASS**
  - Not run: Android Gradle, iOS SwiftPM, live production Azure deployment/probe, normal-speed video motion recording (existing CSS transitions & `prefers-reduced-motion` preserved).
- **Deployment Status**: `Local only` (new `pwa/dist/` built and verified locally; **not yet deployed** to Azure `https://app.nishiapp.app`).
- **Remaining Issues / Next Steps**:
  - Deploy updated `pwa/dist/` (and unchanged `pwa/server/`) to Azure `nishi-pwa` to make the UI overhaul live on `https://app.nishiapp.app` (no SCF electricity zip re-upload needed since server/SCF logic was untouched).
  - Optional minor polish: active left-track fill on Electricity range slider; commit untracked `pwa/` and `tests/pwa/` cleanly.

### 2026-12-27 14:26 (UTC+8) — Antigravity (Gemini)
- **Branch / Base Commit**: `chore/per-workspace-env` @ `788d5da` (`dirty` — untracked `pwa/`, `tests/pwa/`, `tools/nishilang/GUIDE_*.md`, `tools/zznu_empty_classroom_probe*`, `README.en.md`)
- **Scope**: Created `README.en.md` (English AI onboarding guide, live architecture/deployment reference, and mandatory status-tracking protocol).
- **Changes**:
  - Documented all 4 client platforms (Android `1.3.3 (56)`, iOS `1.3.3 (56)`, HarmonyOS `1.3.2 (60)`, PWA `v2.0.0`), `NishiLang` (`nishic`), and Orca workspace setup from authoritative workspace files.
  - Recorded the live PWA production topology (`https://app.nishiapp.app` on Azure + Tencent Cloud SCF Guangzhou `nishi-electricity` function + browser-direct CORS for Wash & PU Pocket) without exposing secrets or personal data.
  - Established the mandatory AI update protocol requiring every subsequent AI edit to refresh Section 1 status metadata, affected rows/deployment notes, and prepend an entry to this log.
- **Verification**:
  - `cd pwa && npm test` — **PASS** (`44/44`)
  - `cd pwa && npx tsc --noEmit` — **PASS**
  - `node tools/nishilang/bin/nishic.mjs check --frozen` — **PASS** (`6 modules, 36 files, 0 written`)
  - `node harmony/scripts/check.mjs` — **PASS** (`592/592`)
  - Not run: Android Gradle build/tests, iOS SwiftPM/Xcode tests, live production HTTP probe (unchanged since prior deployment).
- **Deployment Status**: `Local only` (documentation file only; no production code or server state modified; prior PWA + SCF deployment remains live at `https://app.nishiapp.app`).
- **Remaining Issues / Next Steps**:
  - Commit untracked `pwa/` and `tests/pwa/` cleanly after excluding/cleaning `tools/zznu_empty_classroom_out/` raw dumps, and add a PWA GitHub Actions workflow.
  - Optionally add a lightweight root `AGENTS.md` pointing to `README.en.md` so AI tools that auto-load `AGENTS.md` enforce the update protocol automatically.
